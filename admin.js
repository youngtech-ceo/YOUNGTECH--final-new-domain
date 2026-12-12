// Using Firebase global compat scripts loaded via HTML
const firebaseConfig = {
  apiKey: "AIzaSyCUwsvNGxWj98aMkuzFHXwBRl91xLbacwY",
  authDomain: "yt-web-58043.firebaseapp.com",
  databaseURL: "https://yt-web-58043-default-rtdb.firebaseio.com",
  projectId: "yt-web-58043",
  storageBucket: "yt-web-58043.firebasestorage.app",
  messagingSenderId: "32116509565",
  appId: "1:32116509565:web:143feab9e000dcabf81a14",
  measurementId: "G-Z6VT7XHZPD"
};

firebase.initializeApp(firebaseConfig);
const database = firebase.database();

// Authorized MFA Credentials
const AUTHORIZED_EMAIL = "rithishv1303@gmail.com";
const AUTH_HASH = "0d2ad5f2caadc01314a936b238fbcfd25d1d63bb1dd4806fb142e02142fff7d6"; // SHA-256 of Rithish@1303

// SHA-256 helper
async function sha256(message) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
}

document.addEventListener('DOMContentLoaded', () => {
    if (window.lucide) {
        window.lucide.createIcons();
    }

    const authOverlay = document.getElementById('admin-auth-overlay');
    const adminDashboard = document.getElementById('admin-dashboard');
    const authError = document.getElementById('admin-auth-error');
    
    // Credentials Controls
    const credentialsForm = document.getElementById('admin-credentials-form');
    const emailInput = document.getElementById('admin-email');
    const passwordInput = document.getElementById('admin-password');
    const loginBtn = document.getElementById('request-otp-btn'); // Reuses the ID for style/lucide compatibility

    // Check if session is already authenticated
    const savedToken = sessionStorage.getItem('admin_token');
    const savedTime = sessionStorage.getItem('admin_timestamp');
    const now = Date.now();
    const isSessionValid = savedToken === AUTH_HASH && savedTime && (now - parseInt(savedTime) < 2 * 60 * 60 * 1000); // 2 hours

    if (isSessionValid) {
        revealDashboard();
    } else {
        if (credentialsForm) {
            credentialsForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await handleAdminLogin();
            });
        }
    }

    async function handleAdminLogin() {
        if (!emailInput || !passwordInput || !loginBtn) return;
        
        const enteredEmail = emailInput.value.trim().toLowerCase();
        const enteredPasscode = passwordInput.value;
        const enteredHash = await sha256(enteredPasscode);

        if (authError) authError.style.display = 'none';

        // 1. Credentials matching check
        if (enteredEmail !== AUTHORIZED_EMAIL || enteredHash !== AUTH_HASH) {
            if (authError) {
                authError.textContent = "Access Denied: Invalid email or security passcode.";
                authError.style.color = "#ef4444";
                authError.style.display = "block";
                
                // Shake feedback
                passwordInput.style.borderColor = "#ef4444";
                passwordInput.style.transform = "translateX(5px)";
                setTimeout(() => passwordInput.style.transform = "translateX(-5px)", 80);
                setTimeout(() => passwordInput.style.transform = "translateX(5px)", 160);
                setTimeout(() => passwordInput.style.transform = "translateX(0)", 240);
            }
            return;
        }

        // Credentials matched successfully! Proceed with login
        loginBtn.disabled = true;
        const origText = loginBtn.innerHTML;
        loginBtn.innerHTML = 'Logging in securely... <i data-lucide="loader" class="spin"></i>';
        if (window.lucide) window.lucide.createIcons();

        try {
            // Silently authenticate with Firebase Auth for Server-Side Database Protection
            try {
                if (window.firebase && firebase.auth) {
                    await firebase.auth().signInWithEmailAndPassword(enteredEmail, enteredPasscode);
                    console.log("Firebase Auth established successfully.");
                }
            } catch (authError) {
                console.warn("Firebase Auth login bypassed. Ensure auth provider is enabled in Firebase console: ", authError.message);
                // Gracefully continue so dashboard bindings still work locally
            }

            // Save active session token
            sessionStorage.setItem('admin_token', AUTH_HASH);
            sessionStorage.setItem('admin_timestamp', Date.now().toString());

            // Reveal dashboard
            revealDashboard();

        } catch (error) {
            console.error("Login verification error: ", error);
            if (authError) {
                authError.textContent = `Error completing secure login: ${error.message}`;
                authError.style.color = "#ef4444";
                authError.style.display = "block";
            }
        } finally {
            loginBtn.disabled = false;
            loginBtn.innerHTML = origText;
            if (window.lucide) window.lucide.createIcons();
        }
    }

    function revealDashboard() {
        if (authOverlay) authOverlay.style.display = 'none';
        if (adminDashboard) adminDashboard.style.display = 'grid';
        
        // Initialize dashboard and Firebase bindings ONLY after authentication
        initDashboardBindings();
    }

    function initDashboardBindings() {
        // References
        const messagesRef = database.ref('contacts');
        const subscribersRef = database.ref('subscribers');
        const callbacksRef = database.ref('callbacks');
        const bookingsRef = database.ref('bookings');
        const ordersRef = database.ref('orders');

        // DOM Elements
        const messagesBody = document.getElementById('messages-body');
        const subscribersBody = document.getElementById('subscribers-body');
        const callbacksBody = document.getElementById('callbacks-body');
        const bookingsBody = document.getElementById('bookings-body');
        const emailAllBtn = document.getElementById('email-all-btn');
        const ordersBody = document.getElementById('orders-body');
        const orderFormContainer = document.getElementById('order-form-container');
        const orderForm = document.getElementById('order-form');
        const addOrderBtn = document.getElementById('add-order-btn');
        const cancelOrderBtn = document.getElementById('cancel-order-btn');

        // Load Messages
        messagesRef.on('value', (snapshot) => {
            messagesBody.innerHTML = '';
            if (snapshot.exists()) {
                const data = snapshot.val();
                Object.keys(data).reverse().forEach(key => {
                    const msg = data[key];
                    if (!msg) return; // Fault-tolerance for empty array slots
                    
                    const safeDate = new Date(msg.timestamp || Date.now()).toLocaleDateString();
                    const safeName = msg.name || 'Anonymous';
                    const safeEmail = msg.email || '-';
                    const safeInt = msg.interest || 'General';
                    const safeMsg = msg.message || '-';

                    messagesBody.innerHTML += `
                        <tr>
                            <td>${safeDate}</td>
                            <td>${safeName}</td>
                            <td><a href="mailto:${safeEmail}" style="color:var(--primary)">${safeEmail}</a></td>
                            <td>${safeInt}</td>
                            <td>${safeMsg}</td>
                            <td><button class="btn-danger delete-msg" data-id="${key}">Delete</button></td>
                        </tr>
                    `;
                });

                // Delete message listener
                document.querySelectorAll('.delete-msg').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if(confirm('Delete this message?')) {
                            database.ref('contacts/' + e.target.getAttribute('data-id')).remove();
                        }
                    });
                });
            } else {
                messagesBody.innerHTML = '<tr><td colspan="6">No messages found.</td></tr>';
            }
        }, (error) => {
            messagesBody.innerHTML = `<tr><td colspan="6" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Messages Error:", error);
        });

        // Load Subscribers
        subscribersRef.on('value', (snapshot) => {
            subscribersBody.innerHTML = '';
            let emails = [];
            if (snapshot.exists()) {
                const data = snapshot.val();
                Object.keys(data).reverse().forEach(key => {
                    const sub = data[key];
                    if (!sub) return;

                    const safeEmail = sub.email || '-';
                    if (safeEmail !== '-') emails.push(safeEmail);
                    
                    const safeDate = new Date(sub.timestamp || Date.now()).toLocaleDateString();
                    
                    subscribersBody.innerHTML += `
                        <tr>
                            <td>${safeDate}</td>
                            <td>${safeEmail}</td>
                            <td><button class="btn-danger delete-sub" data-id="${key}">Delete</button></td>
                        </tr>
                    `;
                });

                // Set Email All link
                if (emailAllBtn) {
                    emailAllBtn.href = `mailto:?bcc=${emails.join(',')}&subject=Updates from Young Technology`;
                }

                // Delete sub listener
                document.querySelectorAll('.delete-sub').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if(confirm('Delete this subscriber?')) {
                            database.ref('subscribers/' + e.target.getAttribute('data-id')).remove();
                        }
                    });
                });
            } else {
                subscribersBody.innerHTML = '<tr><td colspan="3">No subscribers found.</td></tr>';
                if (emailAllBtn) emailAllBtn.href = '#';
            }
        }, (error) => {
            subscribersBody.innerHTML = `<tr><td colspan="3" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Subscribers Error:", error);
        });

        // Load Callbacks
        callbacksRef.on('value', (snapshot) => {
            if (!callbacksBody) return;
            callbacksBody.innerHTML = '';
            if (snapshot.exists()) {
                const data = snapshot.val();
                Object.keys(data).reverse().forEach(key => {
                    const cb = data[key];
                    if (!cb) return;

                    const safeDate = new Date(cb.timestamp || Date.now()).toLocaleString('en-IN');
                    const safePhone = cb.phone || '-';

                    callbacksBody.innerHTML += `
                        <tr>
                            <td>${safeDate}</td>
                            <td><a href="tel:${safePhone}" style="color:var(--primary); font-weight:700;">${safePhone}</a></td>
                            <td><button class="btn-danger delete-callback" data-id="${key}">Delete</button></td>
                        </tr>
                    `;
                });

                // Delete callback listener
                document.querySelectorAll('.delete-callback').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if (confirm('Delete this callback request?')) {
                            database.ref('callbacks/' + e.target.getAttribute('data-id')).remove();
                        }
                    });
                });
            } else {
                callbacksBody.innerHTML = '<tr><td colspan="3" style="text-align:center; padding: 2rem;">No callback requests found.</td></tr>';
            }
        }, (error) => {
            callbacksBody.innerHTML = `<tr><td colspan="3" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Callbacks Error:", error);
        });

        // Load Bookings
        bookingsRef.on('value', (snapshot) => {
            if (!bookingsBody) return;
            bookingsBody.innerHTML = '';
            if (snapshot.exists()) {
                const data = snapshot.val();
                Object.keys(data).reverse().forEach(key => {
                    const b = data[key];
                    if (!b) return;

                    const safeTimestamp = new Date(b.timestamp || Date.now()).toLocaleString('en-IN');
                    const safeDate = b.date || '-';
                    const safeTime = b.time || '-';
                    const safeEmail = b.email || '-';

                    bookingsBody.innerHTML += `
                        <tr>
                            <td>${safeTimestamp}</td>
                            <td><strong>${safeDate}</strong></td>
                            <td><span style="background:var(--badge-bg); color:var(--primary); padding:0.25rem 0.5rem; border-radius:4px; font-weight:600;">${safeTime}</span></td>
                            <td><a href="mailto:${safeEmail}" style="color:var(--primary)">${safeEmail}</a></td>
                            <td><button class="btn-danger delete-booking" data-id="${key}">Delete</button></td>
                        </tr>
                    `;
                });

                // Delete booking listener
                document.querySelectorAll('.delete-booking').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if (confirm('Delete this booking?')) {
                            database.ref('bookings/' + e.target.getAttribute('data-id')).remove();
                        }
                    });
                });
            } else {
                bookingsBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 2rem;">No consultation bookings found.</td></tr>';
            }
        }, (error) => {
            bookingsBody.innerHTML = `<tr><td colspan="5" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Bookings Error:", error);
        });

        // --- Projects CRUD Logic ---
        const projectsRef = database.ref('projects');
        const projectsBody = document.getElementById('projects-body');
        const projectFormContainer = document.getElementById('project-form-container');
        const projectForm = document.getElementById('project-form');
        const addProjectBtn = document.getElementById('add-project-btn');
        const cancelProjectBtn = document.getElementById('cancel-project-btn');

        if (addProjectBtn) {
            addProjectBtn.addEventListener('click', () => {
                projectForm.reset();
                document.getElementById('project-id').value = '';
                document.getElementById('project-form-title').innerText = 'Add New Project';
                projectFormContainer.style.display = 'block';
            });
        }

        if (cancelProjectBtn) {
            cancelProjectBtn.addEventListener('click', () => {
                projectFormContainer.style.display = 'none';
                projectForm.reset();
            });
        }

        if (projectForm) {
            projectForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const id = document.getElementById('project-id').value;
                const projectData = {
                    title: document.getElementById('project-title').value,
                    icon: document.getElementById('project-icon').value,
                    category: document.getElementById('project-category').value,
                    techStack: document.getElementById('project-techstack').value,
                    results: document.getElementById('project-results').value,
                    img: document.getElementById('project-img').value,
                    url: document.getElementById('project-url').value,
                    desc: document.getElementById('project-desc').value,
                    timestamp: Date.now()
                };

                if (id) {
                    projectsRef.child(id).update(projectData);
                } else {
                    projectsRef.push().set(projectData);
                }
                
                projectFormContainer.style.display = 'none';
                projectForm.reset();
            });
        }

        projectsRef.on('value', (snapshot) => {
            if (!projectsBody) return;
            projectsBody.innerHTML = '';
            if (snapshot.exists()) {
                const data = snapshot.val();
                let htmlStr = '';
                Object.keys(data).reverse().forEach(key => {
                    const proj = data[key];
                    if (!proj) return;
                    
                    const catText = proj.category ? proj.category.toUpperCase() : 'WEB';
                    
                    htmlStr += `
                        <tr>
                            <td><img src="${proj.img || '1.JPG'}" alt="${proj.title}" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px;"></td>
                            <td>
                                <strong style="color: var(--text-main); font-size: 1.05rem;">${proj.title}</strong>
                                <span style="background:var(--primary); color:#fff; font-size:0.7rem; font-weight:700; padding:0.15rem 0.4rem; border-radius:4px; margin-left:0.5rem; display:inline-block; line-height:1.2;">${catText}</span><br>
                                <span style="font-size: 0.85rem; color: var(--text-muted);">${proj.desc}</span><br>
                                <span style="font-size: 0.8rem; font-weight:600; color: var(--accent);">Stack: ${proj.techStack || '-'}</span> | 
                                <span style="font-size: 0.8rem; font-weight:600; color: #10b981;">Outcome: ${proj.results || '-'}</span>
                            </td>
                            <td>
                                <div style="display:flex; align-items:center; gap:0.5rem;" title="${proj.icon}">
                                    <i data-lucide="${proj.icon}" style="width:20px; height:20px;"></i>
                                </div>
                            </td>
                            <td>
                                <button class="edit-proj" data-id="${key}" style="background: var(--primary); color: white; padding: 0.4rem 0.8rem; border-radius: 6px; font-size: 0.8rem; margin-right: 0.5rem; border:none; cursor:pointer;"
                                    data-title="${proj.title}" data-icon="${proj.icon}" data-category="${proj.category || 'web'}" data-techstack="${proj.techStack || ''}" data-results="${proj.results || ''}" data-img="${proj.img || ''}" data-url="${proj.url || ''}" data-desc="${proj.desc || ''}">Edit</button>
                                <button class="btn-danger delete-proj" data-id="${key}">Delete</button>
                            </td>
                        </tr>
                    `;
                });
                projectsBody.innerHTML = htmlStr;
                
                // Re-render dynamically injected icons
                if(window.lucide) {
                    window.lucide.createIcons();
                }

                // Bind Edit events
                document.querySelectorAll('.edit-proj').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        const id = e.target.getAttribute('data-id');
                        document.getElementById('project-id').value = id;
                        document.getElementById('project-title').value = e.target.getAttribute('data-title');
                        document.getElementById('project-icon').value = e.target.getAttribute('data-icon');
                        document.getElementById('project-category').value = e.target.getAttribute('data-category');
                        document.getElementById('project-techstack').value = e.target.getAttribute('data-techstack');
                        document.getElementById('project-results').value = e.target.getAttribute('data-results');
                        document.getElementById('project-img').value = e.target.getAttribute('data-img');
                        document.getElementById('project-url').value = e.target.getAttribute('data-url');
                        document.getElementById('project-desc').value = e.target.getAttribute('data-desc');
                        document.getElementById('project-form-title').innerText = 'Edit Project';
                        projectFormContainer.style.display = 'block';
                        document.getElementById('projects').scrollIntoView({ behavior: 'smooth' });
                    });
                });

                // Bind Delete events
                document.querySelectorAll('.delete-proj').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if(confirm('Are you absolutely sure you want to delete this project?')) {
                            projectsRef.child(e.target.getAttribute('data-id')).remove();
                        }
                    });
                });
            } else {
                projectsBody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding: 2rem;">No projects found in database. Add your first project above!</td></tr>';
            }
        }, (error) => {
            projectsBody.innerHTML = `<tr><td colspan="4" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Projects Error:", error);
        });

        // Helper to generate unique Order ID
        function generateOrderId() {
            const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
            let result = 'YT-';
            for (let i = 0; i < 6; i++) {
                result += chars.charAt(Math.floor(Math.random() * chars.length));
            }
            return result;
        }

        // --- Project Tracking Orders CRUD Logic ---
        if (addOrderBtn) {
            addOrderBtn.addEventListener('click', () => {
                orderForm.reset();
                document.getElementById('order-db-id').value = '';
                document.getElementById('order-progress-label').innerText = '50';
                document.getElementById('order-form-title').innerText = 'Add New Tracking Order';
                orderFormContainer.style.display = 'block';
            });
        }

        if (cancelOrderBtn) {
            cancelOrderBtn.addEventListener('click', () => {
                orderFormContainer.style.display = 'none';
                orderForm.reset();
            });
        }

        if (orderForm) {
            orderForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const dbId = document.getElementById('order-db-id').value;
                
                const customerName = document.getElementById('order-customer-name').value.trim();
                const customerEmail = document.getElementById('order-customer-email').value.trim();
                const customerMobile = document.getElementById('order-customer-mobile').value.trim();
                const projectName = document.getElementById('order-project-name').value.trim();
                const projectType = document.getElementById('order-project-type').value;
                const milestoneStage = parseInt(document.getElementById('order-milestone-stage').value);
                const startDate = document.getElementById('order-start-date').value;
                const targetDate = document.getElementById('order-target-date').value;
                const progressPercent = parseInt(document.getElementById('order-progress-percent').value);
                const updateDesc = document.getElementById('order-update-desc').value.trim();
                
                let orderId = '';
                
                if (dbId) {
                    try {
                        const snap = await ordersRef.child(dbId).once('value');
                        if (snap.exists()) {
                            orderId = snap.val().orderId;
                        }
                    } catch (err) {
                        console.error("Error reading order ID:", err);
                    }
                }
                
                if (!orderId) {
                    let isUnique = false;
                    let attempts = 0;
                    while (!isUnique && attempts < 10) {
                        orderId = generateOrderId();
                        try {
                            const snap = await ordersRef.orderByChild('orderId').equalTo(orderId).once('value');
                            if (!snap.exists()) {
                                isUnique = true;
                            }
                        } catch (err) {
                            isUnique = true;
                        }
                        attempts++;
                    }
                }
                
                const orderData = {
                    orderId: orderId,
                    customerName: customerName,
                    customerEmail: customerEmail,
                    customerMobile: customerMobile,
                    projectName: projectName,
                    projectType: projectType,
                    milestoneStage: milestoneStage,
                    startDate: startDate,
                    targetDate: targetDate,
                    progressPercent: progressPercent,
                    updateDesc: updateDesc,
                    lastUpdated: Date.now()
                };

                try {
                    if (dbId) {
                        await ordersRef.child(dbId).update(orderData);
                        alert(`Order updated successfully!`);
                    } else {
                        const newRef = ordersRef.push();
                        await newRef.set(orderData);
                        alert(`New Order Created!\nOrder ID: ${orderId}\nGive this ID to the customer to track their project.`);
                    }
                    orderFormContainer.style.display = 'none';
                    orderForm.reset();
                } catch (err) {
                    console.error("Firebase Error saving order:", err);
                    alert("Error saving order: " + err.message);
                }
            });
        }

        ordersRef.on('value', (snapshot) => {
            if (!ordersBody) return;
            ordersBody.innerHTML = '';
            if (snapshot.exists()) {
                const data = snapshot.val();
                let htmlStr = '';
                Object.keys(data).reverse().forEach(key => {
                    const order = data[key];
                    if (!order) return;
                    
                    let typeLabel = 'Web Dev';
                    let typeBadgeClass = 'rgba(99, 102, 241, 0.15)';
                    let typeColor = 'var(--primary)';
                    if (order.projectType === 'app') {
                        typeLabel = 'Mobile App';
                        typeBadgeClass = 'rgba(168, 85, 247, 0.15)';
                        typeColor = 'var(--secondary)';
                    } else if (order.projectType === 'realtime') {
                        typeLabel = 'Realtime IoT';
                        typeBadgeClass = 'rgba(6, 182, 212, 0.15)';
                        typeColor = 'var(--accent)';
                    }

                    const milestoneLabels = {
                        1: "1. Requirement & Design",
                        2: "2. Frontend Prototype & Design Draft",
                        3: "3. Core Development",
                        4: "4. Quality Testing",
                        5: "5. Ready for Deployment",
                        6: "6. Completed & Handover"
                    };
                    const milestoneText = milestoneLabels[order.milestoneStage] || '1. Requirements & Design';

                    htmlStr += `
                        <tr>
                            <td>
                                <strong style="color: var(--primary); font-size: 1.1rem; font-family: var(--font-heading);">${order.orderId}</strong>
                            </td>
                            <td>
                                <strong style="color: var(--text-main);">${order.customerName}</strong><br>
                                <span style="font-size: 0.85rem; color: var(--text-muted);">${order.customerEmail}</span><br>
                                <span style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted);">${order.customerMobile}</span>
                            </td>
                            <td>
                                <strong style="color: var(--text-main);">${order.projectName}</strong><br>
                                <span style="background:${typeBadgeClass}; color:${typeColor}; font-size:0.75rem; font-weight:700; padding:0.15rem 0.4rem; border-radius:4px; display:inline-block; margin-top:0.25rem;">${typeLabel}</span>
                            </td>
                            <td>
                                <span style="font-size: 0.88rem; font-weight: 600; color: var(--text-main);">${milestoneText}</span><br>
                                <div style="display: flex; align-items: center; gap: 0.5rem; margin-top: 0.25rem;">
                                    <div style="flex: 1; min-width: 100px; height: 6px; background: rgba(255,255,255,0.08); border-radius: 3px; overflow: hidden;">
                                        <div style="width: ${order.progressPercent}%; height: 100%; background: linear-gradient(90deg, var(--primary), var(--secondary));"></div>
                                    </div>
                                    <span style="font-size: 0.8rem; font-weight: 700; color: #10b981;">${order.progressPercent}%</span>
                                </div>
                                <span style="font-size: 0.8rem; color: var(--text-muted); display: block; margin-top: 0.25rem; font-style: italic;">Update: "${order.updateDesc.substring(0, 45)}${order.updateDesc.length > 45 ? '...' : ''}"</span>
                            </td>
                            <td>
                                <button class="edit-order btn-primary" data-id="${key}" style="padding: 0.4rem 0.8rem; border-radius: 6px; font-size: 0.8rem; margin-right: 0.5rem; cursor:pointer; background: var(--primary); border:none;"
                                    data-orderid="${order.orderId}"
                                    data-name="${order.customerName}" 
                                    data-email="${order.customerEmail}" 
                                    data-mobile="${order.customerMobile}" 
                                    data-project="${order.projectName}" 
                                    data-type="${order.projectType}" 
                                    data-milestone="${order.milestoneStage}" 
                                    data-start="${order.startDate}" 
                                    data-target="${order.targetDate}" 
                                    data-progress="${order.progressPercent}" 
                                    data-desc="${order.updateDesc}">Edit</button>
                                <button class="btn-danger delete-order" data-id="${key}">Delete</button>
                            </td>
                        </tr>
                    `;
                });
                ordersBody.innerHTML = htmlStr;

                // Bind Edit Order Click Events
                document.querySelectorAll('.edit-order').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        const id = e.target.getAttribute('data-id');
                        document.getElementById('order-db-id').value = id;
                        document.getElementById('order-customer-name').value = e.target.getAttribute('data-name');
                        document.getElementById('order-customer-email').value = e.target.getAttribute('data-email');
                        document.getElementById('order-customer-mobile').value = e.target.getAttribute('data-mobile');
                        document.getElementById('order-project-name').value = e.target.getAttribute('data-project');
                        document.getElementById('order-project-type').value = e.target.getAttribute('data-type');
                        document.getElementById('order-milestone-stage').value = e.target.getAttribute('data-milestone');
                        document.getElementById('order-start-date').value = e.target.getAttribute('data-start');
                        document.getElementById('order-target-date').value = e.target.getAttribute('data-target');
                        
                        const progress = e.target.getAttribute('data-progress');
                        document.getElementById('order-progress-percent').value = progress;
                        document.getElementById('order-progress-label').innerText = progress;
                        
                        document.getElementById('order-update-desc').value = e.target.getAttribute('data-desc');
                        
                        document.getElementById('order-form-title').innerText = 'Edit Tracking Order';
                        orderFormContainer.style.display = 'block';
                        document.getElementById('orders').scrollIntoView({ behavior: 'smooth' });
                    });
                });

                // Bind Delete Order Click Events
                document.querySelectorAll('.delete-order').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if(confirm('Are you absolutely sure you want to delete this project tracking order?')) {
                            ordersRef.child(e.target.getAttribute('data-id')).remove();
                        }
                    });
                });
            } else {
                ordersBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 2rem;">No tracking orders found. Click "Add Order" to create one.</td></tr>';
            }
        }, (error) => {
            ordersBody.innerHTML = `<tr><td colspan="5" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Orders Error:", error);
        });

        // --- Blog Posts CRUD Logic ---
        const blogsRef = database.ref('posts');
        const blogsBody = document.getElementById('blogs-body');
        const blogFormContainer = document.getElementById('blog-form-container');
        const blogForm = document.getElementById('blog-form');
        const addBlogBtn = document.getElementById('add-blog-btn');
        const cancelBlogBtn = document.getElementById('cancel-blog-btn');

        if (addBlogBtn) {
            addBlogBtn.addEventListener('click', () => {
                blogForm.reset();
                document.getElementById('blog-id').value = '';
                document.getElementById('blog-form-title').innerText = 'Add New Blog Post';
                document.getElementById('blog-author').value = 'Rithish V'; // default
                blogFormContainer.style.display = 'block';
            });
        }

        if (cancelBlogBtn) {
            cancelBlogBtn.addEventListener('click', () => {
                blogFormContainer.style.display = 'none';
                blogForm.reset();
            });
        }

        if (blogForm) {
            blogForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const id = document.getElementById('blog-id').value;
                
                // Format the current date nicely
                const options = { year: 'numeric', month: 'long', day: 'numeric' };
                const formattedDate = new Date().toLocaleDateString('en-US', options);

                const blogData = {
                    title: document.getElementById('blog-title').value.trim(),
                    category: document.getElementById('blog-category').value,
                    author: document.getElementById('blog-author').value.trim(),
                    readTime: document.getElementById('blog-read-time').value.trim(),
                    coverImg: document.getElementById('blog-img').value.trim(),
                    tags: document.getElementById('blog-tags').value.trim(),
                    summary: document.getElementById('blog-summary').value.trim(),
                    content: document.getElementById('blog-content').value.trim(),
                    date: formattedDate,
                    timestamp: Date.now()
                };

                if (id) {
                    // Update existing post
                    blogsRef.child(id).update(blogData)
                        .then(() => {
                            alert('Blog post updated successfully!');
                            blogFormContainer.style.display = 'none';
                            blogForm.reset();
                        })
                        .catch(err => alert('Error updating blog post: ' + err.message));
                } else {
                    // Create new post
                    blogsRef.push().set(blogData)
                        .then(() => {
                            alert('Blog post published successfully!');
                            blogFormContainer.style.display = 'none';
                            blogForm.reset();
                        })
                        .catch(err => alert('Error publishing blog post: ' + err.message));
                }
            });
        }

        blogsRef.on('value', (snapshot) => {
            if (!blogsBody) return;
            blogsBody.innerHTML = '';
            if (snapshot.exists()) {
                const data = snapshot.val();
                let htmlStr = '';
                Object.keys(data).reverse().forEach(key => {
                    const post = data[key];
                    if (!post) return;
                    
                    htmlStr += `
                        <tr>
                            <td><img src="${post.coverImg || '1.JPG'}" alt="${post.title}" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px;"></td>
                            <td>
                                <strong style="color: var(--text-main); font-size: 1.05rem;">${post.title}</strong>
                                <span style="background:var(--primary); color:#fff; font-size:0.7rem; font-weight:700; padding:0.15rem 0.4rem; border-radius:4px; margin-left:0.5rem; display:inline-block; line-height:1.2;">${post.category || 'Tech'}</span><br>
                                <span style="font-size: 0.85rem; color: var(--text-muted);">${post.summary ? post.summary.substring(0, 80) + (post.summary.length > 80 ? '...' : '') : ''}</span>
                            </td>
                            <td>
                                <span style="font-size: 0.88rem; font-weight:600; color: var(--text-main);">${post.author || 'Rithish V'}</span><br>
                                <span style="font-size: 0.8rem; color: var(--text-muted);">${post.date || ''}</span>
                            </td>
                            <td>
                                <button class="edit-blog btn-primary" data-id="${key}" style="padding: 0.4rem 0.8rem; border-radius: 6px; font-size: 0.8rem; margin-right: 0.5rem; cursor:pointer; background: var(--primary); border:none;"
                                    data-title="${post.title || ''}" 
                                    data-category="${post.category || ''}" 
                                    data-author="${post.author || ''}" 
                                    data-readtime="${post.readTime || ''}" 
                                    data-img="${post.coverImg || ''}" 
                                    data-tags="${post.tags || ''}"
                                    data-summary="${post.summary || ''}"
                                    data-content="${post.content || ''}">Edit</button>
                                <button class="btn-danger delete-blog" data-id="${key}">Delete</button>
                            </td>
                        </tr>
                    `;
                });
                blogsBody.innerHTML = htmlStr;

                // Bind Edit Blog Click Events
                document.querySelectorAll('.edit-blog').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        const id = e.target.getAttribute('data-id');
                        document.getElementById('blog-id').value = id;
                        document.getElementById('blog-title').value = e.target.getAttribute('data-title');
                        document.getElementById('blog-category').value = e.target.getAttribute('data-category');
                        document.getElementById('blog-author').value = e.target.getAttribute('data-author');
                        document.getElementById('blog-read-time').value = e.target.getAttribute('data-readtime');
                        document.getElementById('blog-img').value = e.target.getAttribute('data-img');
                        document.getElementById('blog-tags').value = e.target.getAttribute('data-tags');
                        document.getElementById('blog-summary').value = e.target.getAttribute('data-summary');
                        document.getElementById('blog-content').value = e.target.getAttribute('data-content');
                        
                        document.getElementById('blog-form-title').innerText = 'Edit Blog Post';
                        blogFormContainer.style.display = 'block';
                        document.getElementById('blogs').scrollIntoView({ behavior: 'smooth' });
                    });
                });

                // Bind Delete Blog Click Events
                document.querySelectorAll('.delete-blog').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        if(confirm('Are you absolutely sure you want to delete this blog post?')) {
                            blogsRef.child(e.target.getAttribute('data-id')).remove()
                                .then(() => alert('Blog post deleted.'))
                                .catch(err => alert('Error: ' + err.message));
                        }
                    });
                });
            } else {
                blogsBody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding: 2rem;">No blog posts found. Click "Add Post" to write one.</td></tr>';
            }
        }, (error) => {
            blogsBody.innerHTML = `<tr><td colspan="4" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Blogs Error:", error);
        });

        // --- Project Materials CRUD Logic ---
        const materialsRef = database.ref('materials');
        const materialsBody = document.getElementById('materials-body');
        const materialFormContainer = document.getElementById('material-form-container');
        const materialForm = document.getElementById('material-form');
        const addMaterialBtn = document.getElementById('add-material-btn');
        const cancelMaterialBtn = document.getElementById('cancel-material-btn');
        const addComponentRowBtn = document.getElementById('add-component-row-btn');
        const componentsRowsContainer = document.getElementById('components-rows-container');

        // Dynamic Component Row Builder helper
        function createComponentRow(name = '', qty = '', buyUrl = '') {
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.gap = '0.5rem';
            row.style.alignItems = 'center';
            row.className = 'component-row';
            row.innerHTML = `
                <input type="text" class="comp-name" required placeholder="Component Name (e.g. Arduino Uno)" value="${name}" style="flex: 2; padding: 0.6rem; border-radius: 8px; border: 1px solid var(--border-color); color: #000 !important; background-color: #fff !important;">
                <input type="text" class="comp-qty" required placeholder="Qty" value="${qty}" style="flex: 0.5; padding: 0.6rem; border-radius: 8px; border: 1px solid var(--border-color); color: #000 !important; background-color: #fff !important;">
                <input type="url" class="comp-url" placeholder="Buy URL (e.g. https://...)" value="${buyUrl}" style="flex: 2; padding: 0.6rem; border-radius: 8px; border: 1px solid var(--border-color); color: #000 !important; background-color: #fff !important;">
                <button type="button" class="btn-danger remove-comp-row-btn" style="padding: 0.6rem; border-radius: 8px; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; background: rgba(239, 68, 68, 0.1); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.2); transition: all 0.2s;">
                    <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                </button>
            `;
            componentsRowsContainer.appendChild(row);
            if (window.lucide) {
                window.lucide.createIcons();
            }

            // Bind delete action for the row
            row.querySelector('.remove-comp-row-btn').addEventListener('click', () => {
                row.remove();
            });
        }

        if (addComponentRowBtn) {
            addComponentRowBtn.addEventListener('click', () => {
                createComponentRow();
            });
        }

        if (addMaterialBtn) {
            addMaterialBtn.addEventListener('click', () => {
                materialForm.reset();
                document.getElementById('material-id').value = '';
                componentsRowsContainer.innerHTML = '';
                // Add one default empty row
                createComponentRow();
                document.getElementById('material-form-title').innerText = 'Add New Project Material';
                materialFormContainer.style.display = 'block';
            });
        }

        if (cancelMaterialBtn) {
            cancelMaterialBtn.addEventListener('click', () => {
                materialFormContainer.style.display = 'none';
                materialForm.reset();
                componentsRowsContainer.innerHTML = '';
            });
        }

        if (materialForm) {
            materialForm.addEventListener('submit', (e) => {
                e.preventDefault();
                const id = document.getElementById('material-id').value;

                // Parse components
                const components = [];
                const rows = componentsRowsContainer.querySelectorAll('.component-row');
                rows.forEach(row => {
                    const name = row.querySelector('.comp-name').value.trim();
                    const qty = row.querySelector('.comp-qty').value.trim();
                    const buyUrl = row.querySelector('.comp-url').value.trim();
                    if (name && qty) {
                        components.push({ name, qty, buyUrl });
                    }
                });

                const materialData = {
                    title: document.getElementById('material-title').value.trim(),
                    category: document.getElementById('material-category').value,
                    youtube: document.getElementById('material-youtube').value.trim(),
                    img: document.getElementById('material-img').value.trim(),
                    circuitImg: document.getElementById('material-circuit-img').value.trim(),
                    buildImg: document.getElementById('material-build-img').value.trim(),
                    codeLink: document.getElementById('material-code-link').value.trim(),
                    librariesLink: document.getElementById('material-libraries-link').value.trim(),
                    summary: document.getElementById('material-summary').value.trim(),
                    instructions: document.getElementById('material-instructions').value.trim(),
                    components: components,
                    timestamp: Date.now()
                };

                if (id) {
                    materialsRef.child(id).update(materialData)
                        .then(() => {
                            alert('Project material updated successfully!');
                            materialFormContainer.style.display = 'none';
                            materialForm.reset();
                            componentsRowsContainer.innerHTML = '';
                        })
                        .catch(err => alert('Error updating material: ' + err.message));
                } else {
                    materialsRef.push().set(materialData)
                        .then(() => {
                            alert('Project material published successfully!');
                            materialFormContainer.style.display = 'none';
                            materialForm.reset();
                            componentsRowsContainer.innerHTML = '';
                        })
                        .catch(err => alert('Error publishing material: ' + err.message));
                }
            });
        }

        let materialsCache = {};

        materialsRef.on('value', (snapshot) => {
            if (!materialsBody) return;
            materialsBody.innerHTML = '';
            if (snapshot.exists()) {
                const data = snapshot.val();
                materialsCache = data;
                let htmlStr = '';
                Object.keys(data).reverse().forEach(key => {
                    const item = data[key];
                    if (!item) return;

                    const compCount = item.components ? item.components.length : 0;
                    const safeImg = item.img || '1.JPG';

                    htmlStr += `
                        <tr>
                            <td><img src="${safeImg}" alt="${item.title}" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px;"></td>
                            <td>
                                <strong style="color: var(--text-main); font-size: 1.05rem;">${item.title}</strong>
                                <span style="background:var(--primary); color:#fff; font-size:0.7rem; font-weight:700; padding:0.15rem 0.4rem; border-radius:4px; margin-left:0.5rem; display:inline-block; line-height:1.2;">${item.category || 'Arduino'}</span><br>
                                <span style="font-size: 0.85rem; color: var(--text-muted);">${item.summary ? item.summary.substring(0, 80) + (item.summary.length > 80 ? '...' : '') : ''}</span>
                            </td>
                            <td>
                                <span style="font-size: 0.88rem; font-weight:600; color: var(--text-main);">${compCount} items</span>
                            </td>
                            <td>
                                <button class="edit-material btn-primary" data-id="${key}" style="padding: 0.4rem 0.8rem; border-radius: 6px; font-size: 0.8rem; margin-right: 0.5rem; cursor:pointer; background: var(--primary); border:none;">Edit</button>
                                <button class="btn-danger delete-material" data-id="${key}">Delete</button>
                            </td>
                        </tr>
                    `;
                });
                materialsBody.innerHTML = htmlStr;

                // Bind Edit Click Events
                document.querySelectorAll('.edit-material').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        const id = e.currentTarget.getAttribute('data-id');
                        const item = materialsCache[id];
                        if (!item) return;

                        document.getElementById('material-id').value = id;
                        document.getElementById('material-title').value = item.title || '';
                        document.getElementById('material-category').value = item.category || 'Arduino';
                        document.getElementById('material-youtube').value = item.youtube || '';
                        document.getElementById('material-img').value = item.img || '';
                        document.getElementById('material-circuit-img').value = item.circuitImg || '';
                        document.getElementById('material-build-img').value = item.buildImg || '';
                        document.getElementById('material-code-link').value = item.codeLink || '';
                        document.getElementById('material-libraries-link').value = item.librariesLink || '';
                        document.getElementById('material-summary').value = item.summary || '';
                        document.getElementById('material-instructions').value = item.instructions || '';

                        // Rebuild component rows
                        componentsRowsContainer.innerHTML = '';
                        if (item.components && item.components.length > 0) {
                            item.components.forEach(comp => {
                                createComponentRow(comp.name, comp.qty, comp.buyUrl);
                            });
                        } else {
                            createComponentRow();
                        }

                        document.getElementById('material-form-title').innerText = 'Edit Project Material';
                        materialFormContainer.style.display = 'block';
                        document.getElementById('materials').scrollIntoView({ behavior: 'smooth' });
                    });
                });

                // Bind Delete Click Events
                document.querySelectorAll('.delete-material').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        const id = e.currentTarget.getAttribute('data-id');
                        if (confirm('Are you absolutely sure you want to delete this project material?')) {
                            materialsRef.child(id).remove()
                                .then(() => alert('Project material deleted.'))
                                .catch(err => alert('Error: ' + err.message));
                        }
                    });
                });
            } else {
                materialsBody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding: 2rem;">No materials found. Click "Add Project" to write one.</td></tr>';
            }
        }, (error) => {
            materialsBody.innerHTML = `<tr><td colspan="4" style="color:#ef4444; font-weight:bold; padding: 2rem;">Firebase Error: ${error.message}</td></tr>`;
            console.error("Firebase Materials Error:", error);
        });

        // --- Automated Client Outreach (Sellbird Bridge) ---
        const outreachSection = document.getElementById('outreach');
        const bridgeUrlInput = document.getElementById('outreach-bridge-url');
        const bridgeTokenInput = document.getElementById('outreach-bridge-token');
        const connectBtn = document.getElementById('outreach-connect-btn');
        const startOutreachBtn = document.getElementById('outreach-start-btn');
        const stopOutreachBtn = document.getElementById('outreach-stop-btn');
        const discoverBtn = document.getElementById('outreach-discover-btn');
        const gmailAuthBtn = document.getElementById('outreach-gmail-btn');
        const statusBadge = document.getElementById('outreach-status-badge');
        const setupAlerts = document.getElementById('outreach-setup-alerts');
        const clientsBody = document.getElementById('outreach-clients-body');
        const emailsBody = document.getElementById('outreach-emails-body');
        const logsBox = document.getElementById('outreach-logs-box');
        const outreachConfigForm = document.getElementById('outreach-config-form');
        const outreachEnvForm = document.getElementById('outreach-env-form');

        let outreachPollTimer = null;

        function escapeHtml(val) {
            return String(val ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        function getBridgeBase() {
            const raw = (bridgeUrlInput?.value || localStorage.getItem('sellbird_bridge_url') || 'http://127.0.0.1:5556').trim();
            return raw.replace(/\/+$/, '');
        }

        function getBridgeToken() {
            return (bridgeTokenInput?.value || localStorage.getItem('sellbird_bridge_token') || '').trim();
        }

        if (bridgeUrlInput) {
            bridgeUrlInput.value = localStorage.getItem('sellbird_bridge_url') || 'http://127.0.0.1:5556';
        }
        if (bridgeTokenInput) {
            bridgeTokenInput.value = localStorage.getItem('sellbird_bridge_token') || '';
        }

        async function outreachFetch(path, options = {}) {
            const token = getBridgeToken();
            if (!token) {
                throw new Error('Enter your Sellbird Bridge Token and click Connect.');
            }
            const headers = Object.assign({
                'Authorization': `Bearer ${token}`,
            }, options.headers || {});
            if (options.body && !headers['Content-Type']) {
                headers['Content-Type'] = 'application/json';
            }
            let res;
            try {
                res = await fetch(`${getBridgeBase()}${path}`, {
                    ...options,
                    headers,
                });
            } catch (netErr) {
                throw new Error(`Cannot reach bridge at ${getBridgeBase()}. Run start-outreach.bat / start-outreach.ps1 on your PC, or open http://127.0.0.1:5556/admin.html.`);
            }
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.detail || data.message || `HTTP ${res.status}`);
            }
            return data;
        }

        function setOutreachBadge(label, color, bg) {
            if (!statusBadge) return;
            statusBadge.textContent = label;
            statusBadge.style.color = color;
            statusBadge.style.background = bg;
        }

        async function refreshOutreachStatus() {
            if (!outreachSection) return;
            try {
                const st = await outreachFetch('/api/outreach/status');
                const counts = st.counts || {};
                document.getElementById('outreach-stat-companies').textContent = counts.companies ?? 0;
                document.getElementById('outreach-stat-prospects').textContent = counts.prospects ?? 0;
                document.getElementById('outreach-stat-verified').textContent = counts.verified_prospects ?? 0;
                document.getElementById('outreach-stat-sent-today').textContent = `${counts.sent_today ?? 0} / ${counts.daily_limit ?? 50}`;
                document.getElementById('outreach-stat-total-sent').textContent = `${counts.sent_outbox ?? 0} / ${(counts.pending_outbox ?? 0) + (counts.approved_outbox ?? 0)}`;

                if (st.running) {
                    setOutreachBadge(`Running (PID ${st.pid})`, '#10b981', 'rgba(16, 185, 129, 0.14)');
                    if (startOutreachBtn) startOutreachBtn.disabled = true;
                    if (stopOutreachBtn) stopOutreachBtn.disabled = false;
                } else {
                    setOutreachBadge('Stopped', '#f59e0b', 'rgba(245, 158, 11, 0.14)');
                    if (startOutreachBtn) startOutreachBtn.disabled = false;
                    if (stopOutreachBtn) stopOutreachBtn.disabled = true;
                }

                if (setupAlerts) {
                    const issues = st.setup_issues || [];
                    const modeText = st.autopilot ? 'Autopilot ON (auto-send)' : 'Manual Approval';
                    const discText = st.discovery_running ? ' • Discovery active now...' : '';
                    if (issues.length === 0) {
                        setupAlerts.innerHTML = `<span style="color:#10b981; font-weight:700;">Ready:</span> Mail (${escapeHtml(st.email_provider)}), AI (${escapeHtml(st.brain_provider)}), and Verifier connected. Mode: <strong>${escapeHtml(modeText)}</strong>${escapeHtml(discText)}`;
                    } else {
                        setupAlerts.innerHTML = `<strong style="color:#f59e0b;">Setup checklist:</strong><ul style="margin:0.4rem 0 0 1.2rem;">${issues.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`;
                    }
                }
                return true;
            } catch (err) {
                setOutreachBadge('Bridge Disconnected', '#ef4444', 'rgba(239, 68, 68, 0.14)');
                if (startOutreachBtn) startOutreachBtn.disabled = false;
                if (stopOutreachBtn) stopOutreachBtn.disabled = true;
                if (setupAlerts) {
                    setupAlerts.innerHTML = `<span style="color:#ef4444; font-weight:600;">${escapeHtml(err.message)}</span> — Start the bridge via <code>start-outreach.ps1</code> or <code>python sellbird/outreach_bridge.py</code>.`;
                }
                return false;
            }
        }

        async function refreshOutreachClients() {
            if (!clientsBody) return;
            try {
                const data = await outreachFetch('/api/outreach/clients');
                const rows = data.prospects || [];
                if (rows.length === 0) {
                    const companiesCount = (data.companies || []).length;
                    clientsBody.innerHTML = `<tr><td colspan="5">${companiesCount} companies discovered so far; no individual contacts extracted yet. Click <strong>Start</strong> or <strong>Find Clients Now</strong>.</td></tr>`;
                    return;
                }
                clientsBody.innerHTML = rows.map(p => {
                    const fullName = `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'Unknown';
                    const companyName = p.company_name || '-';
                    const domain = p.company_domain || '';
                    const verStatus = p.email_status || 'guess';
                    const verColor = verStatus === 'verified' ? '#10b981' : (verStatus === 'risky' ? '#f59e0b' : '#94a3b8');
                    return `
                        <tr>
                            <td><strong>${escapeHtml(fullName)}</strong><br><span style="font-size:0.8rem; color:var(--text-muted);">${escapeHtml(p.title || '')}</span></td>
                            <td>${escapeHtml(companyName)}<br><span style="font-size:0.8rem; color:var(--text-muted);">${escapeHtml(domain)}</span></td>
                            <td>${p.email ? `<a href="mailto:${escapeHtml(p.email)}" style="color:var(--primary);">${escapeHtml(p.email)}</a>` : '-'}</td>
                            <td><span style="color:${verColor}; font-weight:700; text-transform:uppercase; font-size:0.78rem;">${escapeHtml(verStatus)}</span></td>
                            <td><span style="font-size:0.85rem; font-weight:600;">${escapeHtml(p.status || 'new')}</span></td>
                        </tr>
                    `;
                }).join('');
            } catch (_) {
                // Status alert already informs the user if bridge is offline
            }
        }

        async function refreshOutreachEmails() {
            if (!emailsBody) return;
            try {
                const data = await outreachFetch('/api/outreach/emails');
                const rows = data.emails || [];
                if (rows.length === 0) {
                    emailsBody.innerHTML = '<tr><td colspan="5">No emails queued or sent yet.</td></tr>';
                    return;
                }
                emailsBody.innerHTML = rows.map(item => {
                    const st = item.status || 'pending_review';
                    const stColor = st === 'sent' ? '#10b981' : (st === 'failed' || st === 'rejected' ? '#ef4444' : '#6366f1');
                    const ts = item.sent_at || item.send_at || item.created_at || '';
                    const actions = st === 'pending_review'
                        ? `<button type="button" class="btn-primary outreach-approve-btn" data-id="${escapeHtml(item.id)}" style="padding:0.3rem 0.65rem; border-radius:6px; border:none; cursor:pointer; font-size:0.78rem; margin-right:0.35rem;">Approve</button><button type="button" class="btn-danger outreach-reject-btn" data-id="${escapeHtml(item.id)}" style="padding:0.3rem 0.65rem; font-size:0.78rem;">Reject</button>`
                        : (item.error ? `<span style="color:#ef4444; font-size:0.78rem;">${escapeHtml(item.error)}</span>` : '-');
                    return `
                        <tr>
                            <td>${escapeHtml(item.to_email || '-')}</td>
                            <td><strong>${escapeHtml(item.subject || '(no subject)')}</strong></td>
                            <td><span style="color:${stColor}; font-weight:700; text-transform:uppercase; font-size:0.78rem;">${escapeHtml(st)}</span></td>
                            <td style="font-size:0.82rem; color:var(--text-muted);">${escapeHtml(ts)}</td>
                            <td>${actions}</td>
                        </tr>
                    `;
                }).join('');

                emailsBody.querySelectorAll('.outreach-approve-btn').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        await outreachFetch(`/api/outreach/outbox/${encodeURIComponent(btn.dataset.id)}/approve`, { method: 'POST' });
                        refreshOutreachAll();
                    });
                });
                emailsBody.querySelectorAll('.outreach-reject-btn').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        await outreachFetch(`/api/outreach/outbox/${encodeURIComponent(btn.dataset.id)}/reject`, { method: 'POST' });
                        refreshOutreachAll();
                    });
                });
            } catch (_) {}
        }

        async function refreshOutreachLogs() {
            if (!logsBox) return;
            try {
                const data = await outreachFetch('/api/outreach/logs');
                const lines = data.lines || [];
                logsBox.textContent = lines.length ? lines.join('\n') : 'No log entries yet. Press Start to begin.';
                logsBox.scrollTop = logsBox.scrollHeight;
            } catch (_) {}
        }

        async function loadOutreachConfig() {
            if (!outreachConfigForm) return;
            try {
                const cfg = await outreachFetch('/api/outreach/config');
                document.getElementById('outreach-cfg-name').value = cfg.persona?.name || '';
                document.getElementById('outreach-cfg-email').value = cfg.persona?.email || '';
                document.getElementById('outreach-cfg-company').value = cfg.persona?.company || '';
                document.getElementById('outreach-cfg-booking').value = cfg.product?.booking_url || '';
                document.getElementById('outreach-cfg-desc').value = cfg.product?.description || '';
                document.getElementById('outreach-cfg-industries').value = (cfg.icp?.industries || []).join(', ');
                document.getElementById('outreach-cfg-titles').value = (cfg.icp?.titles || []).join(', ');
                document.getElementById('outreach-cfg-geography').value = (cfg.icp?.geography || []).join(', ');
                document.getElementById('outreach-cfg-provider').value = cfg.email?.provider || 'gmail';
                document.getElementById('outreach-cfg-limit').value = cfg.email?.max_daily_sends || 50;
                document.getElementById('outreach-cfg-mode').value = cfg.email?.require_approval ? 'approval' : 'autopilot';
                document.getElementById('outreach-cfg-brain').value = cfg.brain?.provider || 'gemini';
                document.getElementById('outreach-cfg-model').value = cfg.brain?.model || 'gemini-2.5-flash';
            } catch (_) {}
            try {
                const envSt = await outreachFetch('/api/outreach/env-status');
                const k = envSt.keys || {};
                document.getElementById('outreach-env-gemini').value = k.GEMINI_API_KEY || '';
                document.getElementById('outreach-env-gmail-id').value = k.GMAIL_CLIENT_ID || '';
                document.getElementById('outreach-env-gmail-secret').value = k.GMAIL_CLIENT_SECRET || '';
                document.getElementById('outreach-env-smtp-host').value = k.SMTP_HOST || '';
                document.getElementById('outreach-env-smtp-port').value = k.SMTP_PORT || '587';
                document.getElementById('outreach-env-smtp-user').value = k.SMTP_USERNAME || '';
                document.getElementById('outreach-env-smtp-pass').value = k.SMTP_PASSWORD || '';
                document.getElementById('outreach-env-reoon').value = k.REOON_API_KEY || '';
                document.getElementById('outreach-env-hunter').value = k.HUNTER_API_KEY || '';
            } catch (_) {}
        }

        async function refreshOutreachAll() {
            const ok = await refreshOutreachStatus();
            if (ok) {
                await Promise.all([
                    refreshOutreachClients(),
                    refreshOutreachEmails(),
                    refreshOutreachLogs(),
                ]);
            }
        }

        function startOutreachPolling() {
            if (outreachPollTimer) clearInterval(outreachPollTimer);
            refreshOutreachAll();
            loadOutreachConfig();
            outreachPollTimer = setInterval(refreshOutreachAll, 5000);
        }

        function stopOutreachPolling() {
            if (outreachPollTimer) {
                clearInterval(outreachPollTimer);
                outreachPollTimer = null;
            }
        }

        if (connectBtn) {
            connectBtn.addEventListener('click', () => {
                localStorage.setItem('sellbird_bridge_url', getBridgeBase());
                localStorage.setItem('sellbird_bridge_token', getBridgeToken());
                refreshOutreachAll();
                loadOutreachConfig();
            });
        }

        if (startOutreachBtn) {
            startOutreachBtn.addEventListener('click', async () => {
                startOutreachBtn.disabled = true;
                try {
                    const modeVal = document.getElementById('outreach-cfg-mode')?.value || 'autopilot';
                    const res = await outreachFetch('/api/outreach/start', {
                        method: 'POST',
                        body: JSON.stringify({
                            autopilot: modeVal === 'autopilot',
                            auto_discover: true,
                        }),
                    });
                    if (res.warnings && res.warnings.length) {
                        alert('Outreach started with notices:\n- ' + res.warnings.join('\n- '));
                    }
                    await refreshOutreachAll();
                } catch (err) {
                    alert('Could not start outreach: ' + err.message);
                    startOutreachBtn.disabled = false;
                }
            });
        }

        if (stopOutreachBtn) {
            stopOutreachBtn.addEventListener('click', async () => {
                stopOutreachBtn.disabled = true;
                try {
                    await outreachFetch('/api/outreach/stop', { method: 'POST' });
                    await refreshOutreachAll();
                } catch (err) {
                    alert('Could not stop outreach: ' + err.message);
                    stopOutreachBtn.disabled = false;
                }
            });
        }

        if (discoverBtn) {
            discoverBtn.addEventListener('click', async () => {
                try {
                    await outreachFetch('/api/outreach/discover', {
                        method: 'POST',
                        body: JSON.stringify({ provider: 'osm', limit: 50 }),
                    });
                    alert('Client discovery started in the background! Results will appear shortly.');
                    refreshOutreachAll();
                } catch (err) {
                    alert('Discovery error: ' + err.message);
                }
            });
        }

        if (gmailAuthBtn) {
            gmailAuthBtn.addEventListener('click', async () => {
                try {
                    const res = await outreachFetch('/api/outreach/gmail-auth', { method: 'POST' });
                    alert(res.message || 'Gmail OAuth flow launched.');
                } catch (err) {
                    alert('Gmail OAuth error: ' + err.message);
                }
            });
        }

        if (outreachConfigForm) {
            outreachConfigForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const splitCsv = (val) => val.split(',').map(s => s.trim()).filter(Boolean);
                try {
                    await outreachFetch('/api/outreach/config', {
                        method: 'POST',
                        body: JSON.stringify({
                            persona: {
                                name: document.getElementById('outreach-cfg-name').value.trim(),
                                email: document.getElementById('outreach-cfg-email').value.trim(),
                                company: document.getElementById('outreach-cfg-company').value.trim(),
                            },
                            product: {
                                booking_url: document.getElementById('outreach-cfg-booking').value.trim(),
                                description: document.getElementById('outreach-cfg-desc').value.trim(),
                            },
                            icp: {
                                industries: splitCsv(document.getElementById('outreach-cfg-industries').value),
                                titles: splitCsv(document.getElementById('outreach-cfg-titles').value),
                                geography: splitCsv(document.getElementById('outreach-cfg-geography').value),
                            },
                            email: {
                                provider: document.getElementById('outreach-cfg-provider').value,
                                max_daily_sends: parseInt(document.getElementById('outreach-cfg-limit').value, 10) || 50,
                                require_approval: document.getElementById('outreach-cfg-mode').value === 'approval',
                            },
                            brain: {
                                provider: document.getElementById('outreach-cfg-brain').value,
                                model: document.getElementById('outreach-cfg-model').value.trim(),
                            },
                        }),
                    });
                    alert('Sellbird campaign & mail configuration saved!');
                    refreshOutreachStatus();
                } catch (err) {
                    alert('Error saving configuration: ' + err.message);
                }
            });
        }

        if (outreachEnvForm) {
            outreachEnvForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const smtpHost = document.getElementById('outreach-env-smtp-host').value.trim();
                const smtpPort = document.getElementById('outreach-env-smtp-port').value.trim();
                const smtpUser = document.getElementById('outreach-env-smtp-user').value.trim();
                const smtpPass = document.getElementById('outreach-env-smtp-pass').value.trim();
                try {
                    const res = await outreachFetch('/api/outreach/env', {
                        method: 'POST',
                        body: JSON.stringify({
                            GEMINI_API_KEY: document.getElementById('outreach-env-gemini').value.trim(),
                            GMAIL_CLIENT_ID: document.getElementById('outreach-env-gmail-id').value.trim(),
                            GMAIL_CLIENT_SECRET: document.getElementById('outreach-env-gmail-secret').value.trim(),
                            SMTP_HOST: smtpHost,
                            SMTP_PORT: smtpPort,
                            SMTP_USERNAME: smtpUser,
                            SMTP_PASSWORD: smtpPass,
                            IMAP_HOST: smtpHost === 'smtp.gmail.com' ? 'imap.gmail.com' : '',
                            IMAP_PORT: smtpHost === 'smtp.gmail.com' ? '993' : '',
                            IMAP_USERNAME: smtpUser,
                            IMAP_PASSWORD: smtpPass,
                            REOON_API_KEY: document.getElementById('outreach-env-reoon').value.trim(),
                            HUNTER_API_KEY: document.getElementById('outreach-env-hunter').value.trim(),
                        }),
                    });
                    alert('Saved credentials (' + (res.updated?.length ? res.updated.join(', ') : 'no changes') + ').');
                    refreshOutreachStatus();
                } catch (err) {
                    alert('Error saving credentials: ' + err.message);
                }
            });
        }

        document.querySelectorAll('.outreach-subtab').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-subtab');
                document.querySelectorAll('.outreach-subtab').forEach(b => {
                    b.classList.remove('btn-primary');
                    b.classList.add('btn-outline');
                });
                btn.classList.remove('btn-outline');
                btn.classList.add('btn-primary');
                document.querySelectorAll('.outreach-subpanel').forEach(panel => {
                    panel.style.display = panel.id === `outreach-panel-${target}` ? 'block' : 'none';
                });
            });
        });

        // --- Admin Navigation Tabs Logic ---
        const tabs = document.querySelectorAll('.admin-sidebar a[href^="#"]');
        const sections = document.querySelectorAll('.admin-card');
        
        sections.forEach(s => {
            if(s.id !== 'messages') s.style.display = 'none';
        });

        tabs.forEach(tab => {
            tab.addEventListener('click', (e) => {
                e.preventDefault();
                
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                
                const targetId = tab.getAttribute('href').substring(1);
                sections.forEach(s => {
                    if(s.id === targetId) {
                        s.style.display = 'block';
                    } else {
                        s.style.display = 'none';
                    }
                });

                if (targetId === 'outreach') {
                    startOutreachPolling();
                } else {
                    stopOutreachPolling();
                }
            });
        });
    }

    // ==========================================
    // SECURITY CONTROL: Anti-Inspection & DevTools Block
    // ==========================================
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
        if (e.key === 'F12' || e.keyCode === 123) {
            e.preventDefault();
        }
        if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i' || e.key === 'J' || e.key === 'j' || e.key === 'C' || e.key === 'c')) {
            e.preventDefault();
        }
        if (e.ctrlKey && (e.key === 'U' || e.key === 'u')) {
            e.preventDefault();
        }
    });

    // Active anti-debugger loop to freeze inspector
    setInterval(function() {
        try {
            (function debuggerProtection(i) {
                if (('' + i / i).length !== 1 || i % 20 === 0) {
                    (function() {}
                    .constructor('debugger')());
                } else {
                    (function() {}
                    .constructor('debugger')());
                }
                debuggerProtection(++i);
            })(0);
        } catch (e) {}
    }, 100);
});
