"""Admin Panel Bridge for Sellbird — connects Young Tech's Admin Dashboard
to Sellbird's autonomous client discovery and Gmail/SMTP outreach engine.

Run:
    python outreach_bridge.py

Then open http://127.0.0.1:5556/admin.html (or connect from your hosted
admin panel using the Bridge URL and the token printed on startup).
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import os
import secrets
import shutil
import signal
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

import aiosqlite
import uvicorn
import yaml
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

SELLBIRD_ROOT = Path(__file__).resolve().parent
SITE_ROOT = SELLBIRD_ROOT.parent
if str(SELLBIRD_ROOT) not in sys.path:
    sys.path.insert(0, str(SELLBIRD_ROOT))

from sellbird import storage  # noqa: E402
from sellbird.config import (  # noqa: E402
    ConfigError,
    _find_config_file,
    load_config,
    load_env,
    set_require_approval,
)
from sellbird.main import _needs_setup  # noqa: E402
from sellbird.paths import PROJECT_ROOT  # noqa: E402
from sellbird.pidfile import LOCK_FILE, loop_lock_held, pid_alive  # noqa: E402
from sellbird.state import StateManager  # noqa: E402
from sellbird.textio import read_user_text  # noqa: E402

DATA_DIR = PROJECT_ROOT / "data"
DB_PATH = DATA_DIR / "sellbird.db"
ENV_FILE = PROJECT_ROOT / ".env"
LOCAL_CONFIG_FILE = PROJECT_ROOT / "sellbird.local.yaml"
BASE_CONFIG_FILE = PROJECT_ROOT / "sellbird.yaml"
PID_FILE = DATA_DIR / "sellbird.pid"
LOG_FILE = DATA_DIR / "sellbird.log"
BRIDGE_TOKEN_FILE = DATA_DIR / "bridge-token"

BRIDGE_HOST = os.getenv("OUTREACH_BRIDGE_HOST", "127.0.0.1")
BRIDGE_PORT = int(os.getenv("OUTREACH_BRIDGE_PORT", "5556"))

logger = logging.getLogger("sellbird.outreach_bridge")
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)

_sellbird_process: subprocess.Popen | None = None
_sellbird_started_at: datetime | None = None
_discovery_task: asyncio.Task | None = None
_discovery_report: dict[str, Any] | None = None

_bearer = HTTPBearer(auto_error=False)


def _load_or_create_bridge_token() -> str:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if BRIDGE_TOKEN_FILE.is_file():
        token = BRIDGE_TOKEN_FILE.read_text(encoding="utf-8").strip()
        if len(token) >= 24:
            return token
    token = secrets.token_urlsafe(32)
    BRIDGE_TOKEN_FILE.write_text(token + "\n", encoding="utf-8")
    try:
        BRIDGE_TOKEN_FILE.chmod(0o600)
    except OSError:
        pass
    return token


BRIDGE_TOKEN = _load_or_create_bridge_token()


def _require_token(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> str:
    if creds is None or not creds.credentials:
        raise HTTPException(status_code=401, detail="Missing Authorization Bearer token")
    if not hmac.compare_digest(creds.credentials.strip(), BRIDGE_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid bridge token")
    return creds.credentials


def _resolve_config_path() -> Path:
    try:
        return Path(_find_config_file())
    except Exception:
        return LOCAL_CONFIG_FILE if LOCAL_CONFIG_FILE.exists() else BASE_CONFIG_FILE


def _read_env_dict() -> dict[str, str]:
    out: dict[str, str] = {}
    if ENV_FILE.is_file():
        for line in read_user_text(ENV_FILE).splitlines():
            s = line.strip()
            if s and not s.startswith("#") and "=" in s:
                k, _, v = s.partition("=")
                out[k.strip()] = v.strip()
    return out


def _has_env(*keys: str) -> bool:
    env_vars = _read_env_dict()
    return all((env_vars.get(k, "") or os.getenv(k, "")).strip() for k in keys)


def _check_sellbird_pid() -> int | None:
    global _sellbird_process
    if _sellbird_process and _sellbird_process.poll() is None:
        return _sellbird_process.pid
    if PID_FILE.is_file():
        try:
            pid = int(PID_FILE.read_text(encoding="utf-8").strip())
        except (OSError, ValueError):
            pid = None
        if pid is not None and pid_alive(pid) and loop_lock_held(LOCK_FILE):
            return pid
        try:
            PID_FILE.unlink(missing_ok=True)
        except OSError:
            pass
    return None


def _find_cli(name: str) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    local_bin = Path.home() / ".local" / "bin" / name
    if local_bin.is_file():
        return str(local_bin)
    if os.name == "nt":
        for ext in (".exe", ".cmd", ".bat"):
            candidate = Path.home() / ".local" / "bin" / f"{name}{ext}"
            if candidate.is_file():
                return str(candidate)
    return None


async def _query_db(sql: str, params: tuple = ()) -> list[dict[str, Any]]:
    if not DB_PATH.exists():
        return []
    try:
        async with storage.connect(str(DB_PATH)) as db:
            db.row_factory = aiosqlite.Row
            async with db.execute(sql, params) as cursor:
                rows = await cursor.fetchall()
                return [dict(r) for r in rows]
    except Exception as exc:
        logger.warning("query_db failed: %s", exc)
        return []


async def _scalar(sql: str, params: tuple = ()) -> int:
    rows = await _query_db(sql, params)
    if not rows:
        return 0
    return int(next(iter(rows[0].values())) or 0)


def _build_allowed_origins() -> list[str]:
    extra = os.getenv("OUTREACH_ALLOWED_ORIGINS", "")
    origins = [o.strip() for o in extra.split(",") if o.strip()]
    origins.append("null")
    return origins


app = FastAPI(title="Young Tech Sellbird Outreach Bridge", docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_build_allowed_origins(),
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
        r"|^https://([a-z0-9-]+\.)?youngtech\.gobi\.in$"
        r"|^https://[a-z0-9-]+\.vercel\.app$"
    ),
    allow_credentials=False,
    allow_private_network=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


def _setup_diagnostics() -> dict[str, Any]:
    issues: list[str] = []
    cfg_path = _resolve_config_path()
    try:
        cfg = load_config(str(cfg_path))
        email_provider = cfg.channels.email.provider
        brain_provider = cfg.brain.provider
        autopilot = not cfg.channels.email.require_approval
        daily_limit = cfg.channels.email.max_daily_sends
    except Exception as exc:
        issues.append(f"Config error in {cfg_path.name}: {exc}")
        email_provider = "gmail"
        brain_provider = "claude"
        autopilot = False
        daily_limit = 50

    env_exists = ENV_FILE.is_file()
    if not env_exists:
        issues.append("Missing sellbird/.env (copy sellbird/.env.example to sellbird/.env and add your keys)")

    if brain_provider == "gemini":
        brain_ok = _has_env("GEMINI_API_KEY") or _has_env("GOOGLE_API_KEY")
        if not brain_ok:
            issues.append(
                "Add GEMINI_API_KEY in Campaign & Mail Settings (get a free key at https://aistudio.google.com/apikey)"
            )
    else:
        brain_cli = _find_cli(brain_provider)
        brain_ok = bool(brain_cli)
        if not brain_ok:
            issues.append(
                f"AI CLI '{brain_provider}' not found on PATH. Switch AI Brain to Gemini (with GEMINI_API_KEY) or install Claude/Codex CLI."
            )

    if email_provider == "gmail":
        gmail_oauth = _has_env("GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET")
        gmail_token = (DATA_DIR / "gmail_token.json").is_file()
        email_ready = gmail_oauth and gmail_token
        if not gmail_oauth:
            issues.append("Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in sellbird/.env")
        elif not gmail_token:
            issues.append("Gmail not authorized yet — click 'Connect Gmail OAuth' or run `python -m sellbird gmail auth`")
    elif email_provider == "smtp":
        email_ready = _has_env("SMTP_HOST", "SMTP_USERNAME", "SMTP_PASSWORD")
        if not email_ready:
            issues.append("Set SMTP_HOST, SMTP_USERNAME, and SMTP_PASSWORD in sellbird/.env")
    elif email_provider == "microsoft":
        email_ready = _has_env("M365_CLIENT_ID") and (DATA_DIR / "m365_token.json").is_file()
        if not email_ready:
            issues.append("Set M365_CLIENT_ID in sellbird/.env and run `python -m sellbird microsoft auth`")
    else:
        email_ready = _has_env("INSTANTLY_API_KEY")
        if not email_ready:
            issues.append("Set INSTANTLY_API_KEY in sellbird/.env")

    verifier_ready = _has_env("REOON_API_KEY") or _has_env("ZEROBOUNCE_API_KEY") or _has_env("HUNTER_API_KEY")
    if not verifier_ready:
        issues.append(
            "Add REOON_API_KEY, ZEROBOUNCE_API_KEY, or HUNTER_API_KEY in sellbird/.env (Sellbird only sends to verified addresses)"
        )

    if _needs_setup() and not issues:
        issues.append("Complete company setup in sellbird.local.yaml")

    return {
        "email_provider": email_provider,
        "brain_provider": brain_provider,
        "brain_cli_installed": brain_ok,
        "email_ready": email_ready,
        "verifier_ready": verifier_ready,
        "autopilot": autopilot,
        "daily_limit": daily_limit,
        "setup_ready": len(issues) == 0,
        "setup_issues": issues,
        "config_file": cfg_path.name,
    }


@app.get("/api/outreach/health")
async def health():
    return {"ok": True, "service": "youngtech-sellbird-bridge"}


@app.get("/api/outreach/status", dependencies=[Depends(_require_token)])
async def get_status():
    load_dotenv(str(ENV_FILE), override=True)
    state = StateManager()
    await state.init_db()

    pid = _check_sellbird_pid()
    paused = await state.get_setting("sending_paused") or ""
    diag = _setup_diagnostics()

    counts = {
        "companies": await _scalar("SELECT COUNT(*) FROM companies"),
        "prospects": await _scalar("SELECT COUNT(*) FROM prospects"),
        "verified_prospects": await _scalar(
            "SELECT COUNT(*) FROM prospects WHERE COALESCE(email_status, '') IN ('verified', 'risky')"
        ),
        "pending_outbox": await _scalar("SELECT COUNT(*) FROM outbox WHERE status = 'pending_review'"),
        "approved_outbox": await _scalar("SELECT COUNT(*) FROM outbox WHERE status IN ('approved', 'sending')"),
        "sent_outbox": await _scalar("SELECT COUNT(*) FROM outbox WHERE status = 'sent'"),
        "failed_outbox": await _scalar("SELECT COUNT(*) FROM outbox WHERE status IN ('failed', 'rejected', 'cancelled')"),
        "sent_today": await _scalar(
            "SELECT COUNT(*) FROM outbox WHERE status = 'sent' AND date(sent_at) = date('now')"
        ),
        "daily_limit": diag["daily_limit"],
    }

    return {
        "running": pid is not None,
        "pid": pid,
        "started_at": _sellbird_started_at.isoformat() if _sellbird_started_at else None,
        "sending_paused": paused,
        "discovery_running": bool(_discovery_task and not _discovery_task.done()),
        "discovery_report": _discovery_report,
        "counts": counts,
        **diag,
    }


async def _kickoff_discovery_if_needed(force: bool = False, provider: str = "osm", limit: int = 50):
    global _discovery_task, _discovery_report
    if _discovery_task and not _discovery_task.done():
        return False

    state = StateManager()
    await state.init_db()
    if not force:
        writable = await _scalar(
            "SELECT COUNT(*) FROM prospects WHERE status = 'new' AND COALESCE(email_status, '') IN ('verified', 'risky')"
        )
        if writable > 0:
            return False

    from sellbird.collectors.discover import PROVIDERS, build_queries
    from sellbird.pipeline import run_prospecting

    config = load_config(str(_resolve_config_path()))
    if provider not in PROVIDERS:
        provider = "osm"
    queries = build_queries(config, limit=limit)
    await state.set_setting("discovery_paused", "")

    async def _run():
        global _discovery_report
        try:
            result = await run_prospecting(state, config, provider, queries, max_spend=1.0)
            _discovery_report = {
                **(result.discover or {}),
                "profiled_companies": result.profiled_companies,
                "profile_observations": result.profile_observations,
                "errors": result.errors,
            }
        except Exception as exc:
            logger.exception("Discovery failed")
            _discovery_report = {"errors": [str(exc)], "stopped": "failed"}

    _discovery_report = None
    _discovery_task = asyncio.create_task(_run())
    return True


@app.post("/api/outreach/start", dependencies=[Depends(_require_token)])
async def start_outreach(request: Request):
    global _sellbird_process, _sellbird_started_at
    load_dotenv(str(ENV_FILE), override=True)

    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}

    autopilot = bool(body.get("autopilot", True))
    auto_discover = bool(body.get("auto_discover", True))

    cfg_path = _resolve_config_path()
    try:
        set_require_approval(not autopilot, cfg_path)
    except ConfigError as exc:
        raise HTTPException(status_code=409, detail=str(exc))

    state = StateManager()
    await state.init_db()
    await state.set_setting("sending_paused", "")
    await state.set_setting("discovery_paused", "")

    diag = _setup_diagnostics()
    if _needs_setup():
        raise HTTPException(
            status_code=400,
            detail="Sellbird needs setup first: " + ("; ".join(diag["setup_issues"]) or "configure sellbird/.env and sellbird.local.yaml"),
        )

    existing_pid = _check_sellbird_pid()
    if existing_pid:
        return {
            "success": True,
            "already_running": True,
            "pid": existing_pid,
            "autopilot": autopilot,
            "warnings": diag["setup_issues"],
        }

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    local_bin = Path.home() / ".local" / "bin"
    if local_bin.is_dir():
        env["PATH"] = str(local_bin) + os.pathsep + env.get("PATH", "")

    log_handle = open(LOG_FILE, "a", encoding="utf-8")
    try:
        _sellbird_process = subprocess.Popen(
            [sys.executable, "-m", "sellbird", "run"],
            cwd=str(PROJECT_ROOT),
            stdin=subprocess.DEVNULL,
            stdout=log_handle,
            stderr=log_handle,
            start_new_session=True,
            env=env,
        )
    finally:
        log_handle.close()

    _sellbird_started_at = datetime.now()
    discovery_started = False
    if auto_discover:
        discovery_started = await _kickoff_discovery_if_needed(force=False)

    return {
        "success": True,
        "running": True,
        "pid": _sellbird_process.pid,
        "autopilot": autopilot,
        "discovery_started": discovery_started,
        "warnings": diag["setup_issues"],
    }


@app.post("/api/outreach/stop", dependencies=[Depends(_require_token)])
async def stop_outreach():
    global _sellbird_process, _sellbird_started_at

    state = StateManager()
    await state.init_db()
    await state.set_setting("sending_paused", "stopped from admin panel")
    await state.set_setting("discovery_paused", "stopped from admin panel")

    if _discovery_task and not _discovery_task.done():
        _discovery_task.cancel()

    pid = _check_sellbird_pid()
    if not pid:
        return {"success": True, "running": False, "message": "Stopped sending & discovery (loop was not running)."}

    own = _sellbird_process if _sellbird_process and _sellbird_process.pid == pid else None

    def alive() -> bool:
        return own.poll() is None if own is not None else pid_alive(pid)

    try:
        os.kill(pid, signal.SIGTERM)
        for _ in range(10):
            if not alive():
                break
            await asyncio.sleep(0.5)
        if alive():
            os.kill(pid, getattr(signal, "SIGKILL", signal.SIGTERM))
            await asyncio.sleep(0.5)
    except OSError as exc:
        logger.warning("Signal error stopping pid %s: %s", pid, exc)

    if alive():
        raise HTTPException(status_code=500, detail=f"Could not stop Sellbird process (pid {pid}).")

    _sellbird_process = None
    _sellbird_started_at = None
    PID_FILE.unlink(missing_ok=True)
    return {"success": True, "running": False}


@app.post("/api/outreach/discover", dependencies=[Depends(_require_token)])
async def trigger_discover(request: Request):
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}
    provider = str(body.get("provider") or "osm")
    limit = max(5, min(int(body.get("limit") or 50), 200))
    started = await _kickoff_discovery_if_needed(force=True, provider=provider, limit=limit)
    if not started:
        return JSONResponse({"success": False, "message": "Discovery is already running."}, status_code=409)
    return {"success": True, "provider": provider, "limit": limit}


@app.get("/api/outreach/clients", dependencies=[Depends(_require_token)])
async def list_clients():
    prospects = await _query_db(
        """
        SELECT p.id, p.first_name, p.last_name, p.email, p.email_status, p.title,
               p.status, p.score, p.source, p.created_at,
               COALESCE(c.name, p.company) AS company_name,
               c.domain AS company_domain, c.website AS company_website,
               c.industry AS company_industry, c.location AS company_location
        FROM prospects p
        LEFT JOIN companies c ON c.id = p.company_id
        ORDER BY p.created_at DESC
        LIMIT 100
        """
    )
    companies = await _query_db(
        """
        SELECT id, name, domain, website, industry, location, source, created_at
        FROM companies
        ORDER BY created_at DESC
        LIMIT 100
        """
    )
    return {"prospects": prospects, "companies": companies}


@app.get("/api/outreach/emails", dependencies=[Depends(_require_token)])
async def list_emails():
    rows = await _query_db(
        """
        SELECT id, to_email, subject, status, step, kind, provider,
               send_at, sent_at, error, created_at
        FROM outbox
        ORDER BY COALESCE(sent_at, updated_at, created_at) DESC
        LIMIT 100
        """
    )
    return {"emails": rows}


@app.post("/api/outreach/outbox/{item_id}/approve", dependencies=[Depends(_require_token)])
async def approve_email(item_id: str):
    state = StateManager()
    await state.init_db()
    ok = await state.approve_outbox_item(item_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Outbox item not pending approval")
    return {"success": True}


@app.post("/api/outreach/outbox/{item_id}/reject", dependencies=[Depends(_require_token)])
async def reject_email(item_id: str):
    state = StateManager()
    await state.init_db()
    ok = await state.reject_outbox_item(item_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Outbox item not pending approval")
    return {"success": True}


@app.get("/api/outreach/logs", dependencies=[Depends(_require_token)])
async def get_logs():
    if not LOG_FILE.is_file():
        return {"lines": []}
    try:
        with open(LOG_FILE, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            f.seek(max(0, size - 65536))
            text = f.read().decode("utf-8", errors="replace")
        return {"lines": text.strip().splitlines()[-120:]}
    except OSError:
        return {"lines": []}


@app.get("/api/outreach/config", dependencies=[Depends(_require_token)])
async def get_outreach_config():
    cfg_path = _resolve_config_path()
    data = yaml.safe_load(read_user_text(cfg_path)) or {}
    persona = data.get("persona") or {}
    product = data.get("product") or {}
    offer = product.get("offer") or {}
    icp = data.get("icp") or {}
    email_cfg = (data.get("channels") or {}).get("email") or {}
    brain_cfg = data.get("brain") or {}
    usage_cfg = data.get("usage") or {}
    return {
        "file": cfg_path.name,
        "brain": {
            "provider": brain_cfg.get("provider", "gemini"),
            "model": brain_cfg.get("model", "gemini-2.5-flash"),
        },
        "persona": {
            "name": persona.get("name", ""),
            "company": persona.get("company", ""),
            "role": persona.get("role", ""),
            "email": persona.get("email", ""),
        },
        "product": {
            "name": product.get("name", ""),
            "description": product.get("description", ""),
            "booking_url": offer.get("booking_url", ""),
        },
        "icp": {
            "industries": icp.get("industries") or [],
            "titles": icp.get("titles") or [],
            "geography": icp.get("geography") or [],
            "company_size": icp.get("company_size", ""),
        },
        "email": {
            "provider": email_cfg.get("provider", "gmail"),
            "max_daily_sends": email_cfg.get("max_daily_sends", 50),
            "require_approval": bool(email_cfg.get("require_approval", False)),
        },
        "heartbeat_interval_minutes": usage_cfg.get("heartbeat_interval_minutes", 15),
    }


@app.post("/api/outreach/config", dependencies=[Depends(_require_token)])
async def update_outreach_config(request: Request):
    body = await request.json()
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Expected JSON object")

    target_path = LOCAL_CONFIG_FILE if LOCAL_CONFIG_FILE.exists() else BASE_CONFIG_FILE
    data = yaml.safe_load(read_user_text(target_path)) or {}

    persona = data.setdefault("persona", {})
    if isinstance(body.get("persona"), dict):
        for k in ("name", "company", "role", "email"):
            if k in body["persona"]:
                persona[k] = str(body["persona"][k]).strip()

    product = data.setdefault("product", {})
    if isinstance(body.get("product"), dict):
        for k in ("name", "description"):
            if k in body["product"]:
                product[k] = str(body["product"][k]).strip()
        if "booking_url" in body["product"]:
            product.setdefault("offer", {})["booking_url"] = str(body["product"]["booking_url"]).strip()

    icp = data.setdefault("icp", {})
    if isinstance(body.get("icp"), dict):
        for list_key in ("industries", "titles", "geography"):
            val = body["icp"].get(list_key)
            if isinstance(val, list):
                icp[list_key] = [str(x).strip() for x in val if str(x).strip()]
        if "company_size" in body["icp"]:
            icp["company_size"] = str(body["icp"]["company_size"]).strip()

    email_cfg = data.setdefault("channels", {}).setdefault("email", {})
    if isinstance(body.get("email"), dict):
        if body["email"].get("provider") in ("gmail", "smtp", "microsoft", "instantly"):
            email_cfg["provider"] = body["email"]["provider"]
        if "max_daily_sends" in body["email"]:
            email_cfg["max_daily_sends"] = max(1, min(int(body["email"]["max_daily_sends"]), 500))
        if "require_approval" in body["email"]:
            email_cfg["require_approval"] = bool(body["email"]["require_approval"])

    if isinstance(body.get("brain"), dict):
        brain_cfg = data.setdefault("brain", {})
        if body["brain"].get("provider") in ("gemini", "claude", "codex"):
            brain_cfg["provider"] = body["brain"]["provider"]
        if "model" in body["brain"]:
            brain_cfg["model"] = str(body["brain"]["model"]).strip()

    if "heartbeat_interval_minutes" in body:
        data.setdefault("usage", {})["heartbeat_interval_minutes"] = max(
            1, min(int(body["heartbeat_interval_minutes"]), 120)
        )

    rendered = yaml.safe_dump(data, sort_keys=False, allow_unicode=True)
    LOCAL_CONFIG_FILE.write_text(rendered, encoding="utf-8")

    try:
        load_config(str(LOCAL_CONFIG_FILE))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid configuration: {exc}")

    return {"success": True, "file": LOCAL_CONFIG_FILE.name}


@app.post("/api/outreach/gmail-auth", dependencies=[Depends(_require_token)])
async def trigger_gmail_auth():
    if not _has_env("GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET"):
        raise HTTPException(
            status_code=400,
            detail="Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET first (save them in Campaign & Mail Settings below or in sellbird/.env).",
        )
    subprocess.Popen(
        [sys.executable, "-m", "sellbird", "gmail", "auth"],
        cwd=str(PROJECT_ROOT),
    )
    return {
        "success": True,
        "message": "Opened Gmail OAuth sign-in flow. Complete login in your browser window.",
    }


_ALLOWED_ENV_KEYS = (
    "GEMINI_API_KEY",
    "GMAIL_CLIENT_ID",
    "GMAIL_CLIENT_SECRET",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USERNAME",
    "SMTP_PASSWORD",
    "IMAP_HOST",
    "IMAP_PORT",
    "IMAP_USERNAME",
    "IMAP_PASSWORD",
    "REOON_API_KEY",
    "ZEROBOUNCE_API_KEY",
    "HUNTER_API_KEY",
)


@app.get("/api/outreach/env-status", dependencies=[Depends(_require_token)])
async def get_env_status():
    from sellbird.dashboard import _mask_key

    env_vars = _read_env_dict()
    masked = {}
    for k in _ALLOWED_ENV_KEYS:
        val = (env_vars.get(k, "") or os.getenv(k, "")).strip()
        if k in ("SMTP_HOST", "SMTP_PORT", "SMTP_USERNAME", "IMAP_HOST", "IMAP_PORT", "IMAP_USERNAME"):
            masked[k] = val
        else:
            masked[k] = _mask_key(val) if val else ""
    return {
        "env_exists": ENV_FILE.is_file(),
        "keys": masked,
    }


@app.post("/api/outreach/env", dependencies=[Depends(_require_token)])
async def save_env_keys(request: Request):
    from sellbird.dashboard import _write_env_file

    body = await request.json()
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Expected JSON object")

    updates = {}
    for key in _ALLOWED_ENV_KEYS:
        if key in body and body[key] is not None:
            val = str(body[key]).strip()
            # Skip unchanged masked placeholders (e.g. "abcd****wxyz")
            if val and "****" not in val:
                updates[key] = val

    if not updates:
        return {"success": True, "updated": []}

    if not ENV_FILE.exists() and (PROJECT_ROOT / ".env.example").is_file():
        ENV_FILE.write_text((PROJECT_ROOT / ".env.example").read_text(encoding="utf-8"), encoding="utf-8")

    _write_env_file(updates)
    return {"success": True, "updated": sorted(updates.keys())}


# Serve only safe public website assets from SITE_ROOT so http://127.0.0.1:5556/admin.html
# works directly without exposing sellbird/.env, sellbird/data/, or .git/.
_BLOCKED_PREFIXES = ("sellbird/", ".git/", ".env", ".gitignore", ".htaccess", "vercel.json", "_headers")


@app.get("/{path:path}")
async def serve_public_site(path: str):
    rel = (path or "admin.html").lstrip("/")
    if not rel:
        rel = "admin.html"
    norm = rel.lower()
    if any(norm == p.rstrip("/") or norm.startswith(p) for p in _BLOCKED_PREFIXES) or ".." in norm:
        raise HTTPException(status_code=404, detail="Not found")
    candidate = (SITE_ROOT / rel).resolve()
    try:
        candidate.relative_to(SITE_ROOT.resolve())
    except ValueError:
        raise HTTPException(status_code=404, detail="Not found")
    if not candidate.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(candidate)


if __name__ == "__main__":
    print("\n" + "=" * 64)
    print("  Young Tech x Sellbird Outreach Bridge")
    print("=" * 64)
    print(f"  Admin Panel URL : http://{BRIDGE_HOST}:{BRIDGE_PORT}/admin.html")
    print(f"  Bridge API URL  : http://{BRIDGE_HOST}:{BRIDGE_PORT}")
    print(f"  Bridge Token    : {BRIDGE_TOKEN}")
    print(f"  Token file      : {BRIDGE_TOKEN_FILE}")
    print("=" * 64 + "\n")
    uvicorn.run(app, host=BRIDGE_HOST, port=BRIDGE_PORT, log_level="info")
