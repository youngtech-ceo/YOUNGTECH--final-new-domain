$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$SellbirdDir = Join-Path $Root "sellbird"
$VenvDir = Join-Path $SellbirdDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Host "[1/3] Creating Python virtual environment in sellbird\.venv..." -ForegroundColor Cyan
    python -m venv $VenvDir
}

Write-Host "[2/3] Checking Sellbird Python dependencies..." -ForegroundColor Cyan
& $VenvPython -c "import fastapi, uvicorn, yaml, dotenv, aiosqlite, aiosmtplib, pydantic, pytz, httpx, bs4" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "      Installing dependencies from requirements.txt..." -ForegroundColor Cyan
    & $VenvPython -m pip install -r (Join-Path $SellbirdDir "requirements.txt")
}

$EnvFile = Join-Path $SellbirdDir ".env"
$EnvExample = Join-Path $SellbirdDir ".env.example"
if (-not (Test-Path $EnvFile) -and (Test-Path $EnvExample)) {
    Copy-Item $EnvExample $EnvFile
    Write-Host "[!] Created sellbird\.env from .env.example - configure your Gmail/SMTP and Verifier keys in the Admin Panel or sellbird\.env." -ForegroundColor Yellow
}

Write-Host "[3/3] Starting Young Tech Sellbird Outreach Bridge..." -ForegroundColor Green
& $VenvPython (Join-Path $SellbirdDir "outreach_bridge.py")
