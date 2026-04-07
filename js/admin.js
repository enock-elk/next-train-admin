/**
 * METRORAIL NEXT TRAIN - STANDALONE ADMIN TOOLS (V7.00.01 - Guardian Enterprise)
 * --------------------------------------------
 * Dedicated Command Center Logic. 
 * Completely decoupled from Commuter App rendering engines.
 * * Modules:
 * 1. Live Telemetry Bridge (Cloudflare Path B)
 * 2. Service Alerts Manager
 * 3. Exceptions Manager (Deep Scan + Banned/Special Types)
 * 4. Maintenance Mode Toggle
 * 5. Special Event Route Manager
 * 6. System Health / Diagnostics Scanner
 * 7. Nuclear Cache Wipe (Killswitch)
 */

// Establish global context for config.js compatibility
window.currentRegion = localStorage.getItem('userRegion') || 'GP';

const Admin = {
    
    // --- 0.1 GLOBAL AUTH KEY HELPER ---
    getAuthKey: async () => {
        if (window.firebaseAuth && window.firebaseAuth.currentUser) {
            try {
                return await window.firebaseGetIdToken(window.firebaseAuth.currentUser, true);
            } catch(e) {
                console.warn("🛡️ Guardian: Failed to securely fetch ID Token", e);
                return null;
            }
        }
        return null;
    },

    currentUser: null,
    telemetryInterval: null,
    liveDatabase: null, // Holds the raw DB payload for admin diagnostics

    // --- 0.2 ISOLATED DATABASE FETCH ---
    // Grabs the live database securely to populate the Exclusions/Diagnostics panels
    fetchLiveDatabase: async () => {
        const secret = await Admin.getAuthKey();
        if (!secret) return;
        
        try {
            const endpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
            // Derive the exact JSON path from config.js REGIONS map
            let dbPath = 'schedules.json'; 
            if (typeof REGIONS !== 'undefined' && REGIONS[window.currentRegion]) {
                dbPath = REGIONS[window.currentRegion].dbNode;
                // Ensure .json suffix for Firebase REST API
                if (!dbPath.endsWith('.json')) dbPath += '.json';
            }

            console.log(`🛡️ Admin: Fetching Live Database Node [${dbPath}]`);
            const res = await fetch(`${endpoint}${dbPath}?auth=${secret}`);
            if (res.ok) {
                let db = await res.json();
                // Smart Merge Protocol (Bypass regional nesting if present)
                if (window.currentRegion === 'GP' && db.gauteng) db = { ...db, ...db.gauteng };
                else if (window.currentRegion === 'WC' && db.westerncape) db = { ...db, ...db.westerncape };
                else if (window.currentRegion === 'GP' && db.schedules && !db.gauteng) db = { ...db, ...db.schedules };
                
                Admin.liveDatabase = db;
                console.log("🛡️ Admin: Live Database Synchronized.");
            }
        } catch (e) {
            console.error("🛡️ Admin: Failed to fetch live database.", e);
        }
    },

    // --- 0.3 TELEMETRY REFRESH ENGINE ---
    refreshTelemetry: async () => {
        const stat5m = document.getElementById('stat-5m');
        const stat30m = document.getElementById('stat-30m');
        const statToday = document.getElementById('stat-today');
        const statAllTime = document.getElementById('stat-alltime');
        const statErrors = document.getElementById('stat-errors');
        const syncEl = document.getElementById('telemetry-last-sync');
        
        const secret = await Admin.getAuthKey();
        if (!secret) return;

        [stat5m, stat30m, statToday, statAllTime, statErrors].forEach(el => {
            if (el && !el.classList.contains('animate-pulse')) el.classList.add('animate-pulse');
        });

        const CLOUDFLARE_WORKER_URL = 'https://nexttrain-telemetry.enock.workers.dev/';
        
        try {
            const res = await fetch(CLOUDFLARE_WORKER_URL, {
                headers: { 'Authorization': `Bearer ${secret}` }
            });
            
            if (res.ok) {
                const data = await res.json();
                
                if(stat5m) stat5m.textContent = data.active5m !== undefined ? data.active5m : '--';
                if(stat30m) stat30m.textContent = data.active30m !== undefined ? data.active30m : '--';
                if(statToday) statToday.textContent = data.todayUsers !== undefined ? data.todayUsers : '--';
                if(statAllTime) statAllTime.textContent = data.allTimeUsers !== undefined ? data.allTimeUsers : '--';
                if(statErrors) statErrors.textContent = data.todayErrors !== undefined ? data.todayErrors : '--';
                
                if (syncEl) {
                    syncEl.classList.remove('hidden');
                    const now = new Date();
                    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
                    syncEl.textContent = `synced: ${timeStr}`;
                }

                [stat5m, stat30m, statToday, statAllTime, statErrors].forEach(el => {
                    if(el) el.classList.remove('animate-pulse');
                });
            } else {
                throw new Error("Worker returned status: " + res.status);
            }
        } catch(e) {
            console.warn("🛡️ Telemetry Fetch Failed:", e.message);
            if(stat5m && stat5m.textContent === '--') stat5m.textContent = "Wait";
            if(stat30m && stat30m.textContent === '--') stat30m.textContent = "Wait";
            if(statToday && statToday.textContent === '--') statToday.textContent = "Wait";
            if(statAllTime && statAllTime.textContent === '--') statAllTime.textContent = "Wait";
            if(statErrors && statErrors.textContent === '--') statErrors.textContent = "Wait";

            [stat5m, stat30m, statToday, statAllTime, statErrors].forEach(el => {
                if(el) el.classList.remove('animate-pulse');
            });
        }
    },

    // --- 1. INITIALIZATION ---
    init: () => {
        window.addEventListener('firebase-auth-ready', () => {
            Admin.setupAuthListener();
            Admin.setupLoginAccess();
        });
        if (window.firebaseAuth) {
            Admin.setupAuthListener();
            Admin.setupLoginAccess();
        }
    },

    // --- 2. AUTH LISTENER (STANDALONE ARCHITECTURE) ---
    setupAuthListener: () => {
        if (typeof window.firebaseOnAuthStateChanged !== 'function') return;

        window.firebaseOnAuthStateChanged(window.firebaseAuth, async (user) => {
            const loginModal = document.getElementById('login-modal');
            const devModal = document.getElementById('dev-modal');
            const signoutContainer = document.getElementById('admin-signout-container');
            
            if (user) {
                console.log("🛡️ Guardian: Admin Authenticated.");
                Admin.currentUser = user;
                
                // Flip the UI State
                if (loginModal) loginModal.classList.add('hidden');
                if (devModal) devModal.classList.remove('hidden');

                // Pull the DB and mount modules
                await Admin.fetchLiveDatabase();
                Admin.renderAdminModules();
                
                if (signoutContainer) {
                    signoutContainer.innerHTML = `
                        <div class="mt-0">
                            <button id="admin-signout-btn" class="px-4 py-2 bg-gray-700 hover:bg-red-900/40 text-red-400 font-bold rounded-lg shadow-sm transition-colors text-xs border border-gray-600 hover:border-red-800 focus:outline-none">
                                SECURE SIGN OUT
                            </button>
                        </div>
                    `;
                    document.getElementById('admin-signout-btn').addEventListener('click', () => {
                        window.firebaseSignOut(window.firebaseAuth).then(() => {
                            if (typeof showToast === 'function') showToast("Signed out successfully.", "success");
                        });
                    });
                }
            } else {
                console.log("🛡️ Guardian: Admin Logged Out. Awaiting credentials.");
                Admin.currentUser = null;
                
                // Terminate background polling
                if (Admin.telemetryInterval) {
                    clearInterval(Admin.telemetryInterval);
                    Admin.telemetryInterval = null;
                }

                // Revert UI State
                if (devModal) devModal.classList.add('hidden');
                if (loginModal) loginModal.classList.remove('hidden');
                if (signoutContainer) signoutContainer.innerHTML = '';
            }
        });
    },

    // --- 2.5 ENTERPRISE LOGIN ACCESS ---
    setupLoginAccess: () => {
        const emailInput = document.getElementById('admin-email');
        const passInput = document.getElementById('admin-password');
        const loginBtn = document.getElementById('admin-login-btn');
        const spinner = document.getElementById('admin-login-spinner');

        if (passInput && loginBtn) {
            passInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') loginBtn.click();
            });
        }

        if (loginBtn) {
            loginBtn.addEventListener('click', () => {
                const email = emailInput.value.trim();
                const password = passInput.value;

                if (!email || !password) {
                    if (typeof showToast === 'function') showToast("Enter email and password", "error");
                    return;
                }

                if (spinner) spinner.classList.remove('hidden');
                loginBtn.disabled = true;

                window.firebaseSignIn(window.firebaseAuth, email, password)
                    .then(() => {
                        passInput.value = ''; 
                        if (typeof showToast === 'function') showToast(`Authentication Successful`, "success");
                    })
                    .catch((error) => {
                        if (typeof showToast === 'function') showToast("Authentication Failed", "error");
                        console.error("🛡️ Guardian Login Error:", error);
                    })
                    .finally(() => {
                        if (spinner) spinner.classList.add('hidden');
                        loginBtn.disabled = false;
                    });
            });
        }
    },

    // --- 2.9 LIVE TELEMETRY SETUP ---
    setupTelemetry: () => {
        const telPanel = document.getElementById('telemetry-panel');
        if (!telPanel) return;

        if (telPanel.dataset.adminLoaded === "true") {
            if (!Admin.telemetryInterval) {
                Admin.telemetryInterval = setInterval(Admin.refreshTelemetry, 10000);
            }
            Admin.refreshTelemetry();
            return;
        }
        telPanel.dataset.adminLoaded = "true";

        Admin.refreshTelemetry();
        if (Admin.telemetryInterval) clearInterval(Admin.telemetryInterval);
        Admin.telemetryInterval = setInterval(Admin.refreshTelemetry, 10000);
    },

    // --- HELPER: RENDER ALL DYNAMIC MODULES ---
    renderAdminModules: () => {
        Admin.setupTelemetry();
        Admin.setupServiceAlertsManager();
        Admin.setupExclusionManager();
        Admin.setupMaintenanceManager();
        Admin.setupSpecialEventManager(); 
        Admin.setupDiagnosticsManager(); 
        Admin.setupNuclearManager(); 
    },

    // --- 4. SERVICE ALERTS MANAGER ---
    setupServiceAlertsManager: () => {
        const alertPanel = document.getElementById('alert-panel');
        if (!alertPanel) return;
        
        if (alertPanel.dataset.adminLoaded === "true") return;
        alertPanel.dataset.adminLoaded = "true";

        alertPanel.className = "bg-gray-800 rounded-xl shadow-md border border-gray-700 p-6 mb-4 relative overflow-hidden transition-all duration-300";

        alertPanel.innerHTML = `
            <button id="alert-header-btn" class="w-full text-left text-sm font-bold text-gray-400 uppercase tracking-wider flex items-center justify-between focus:outline-none">
                <span class="flex items-center"><span class="mr-3 text-lg">📢</span> Service Alerts Manager</span>
                <svg id="alert-chevron" class="w-5 h-5 transform transition-transform -rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
            </button>
            
            <div id="alert-body" class="hidden mt-6 space-y-5">
                <div>
                    <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Target Region</label>
                    <select id="alert-region" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none">
                        <option value="GP">Gauteng</option>
                        <option value="WC">Western Cape</option>
                    </select>
                </div>

                <div>
                    <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Target Route</label>
                    <select id="alert-target" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none"></select>
                </div>

                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Severity</label>
                        <select id="alert-severity" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none">
                            <option value="info" selected>🔵 Info (General)</option>
                            <option value="warning">🟡 Warning (Delays)</option>
                            <option value="critical">🔴 Critical (Suspended)</option>
                        </select>
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Sign-off Name</label>
                        <input type="text" id="alert-signoff" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none" placeholder="e.g. Next Train Ops" value="Next Train Ops">
                    </div>
                </div>

                <div class="flex items-center justify-between bg-blue-900/20 p-4 rounded-xl border border-blue-800 shadow-inner">
                    <div>
                        <span class="font-bold text-blue-300 text-sm">Force Popup Alert</span>
                        <p class="text-[11px] text-blue-400 mt-0.5">Auto-opens modal on commuter screens</p>
                    </div>
                    <div class="relative inline-block w-12 mr-2 align-middle select-none transition duration-200 ease-in">
                        <input type="checkbox" id="alert-force-popup" class="toggle-checkbox absolute block w-6 h-6 rounded-full bg-white border-4 border-gray-400 appearance-none cursor-pointer outline-none"/>
                        <label for="alert-force-popup" class="toggle-label block overflow-hidden h-6 rounded-full bg-gray-600 cursor-pointer"></label>
                    </div>
                </div>

                <div>
                    <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Message Content</label>
                    <textarea id="alert-msg" rows="4" class="w-full p-4 rounded-xl bg-gray-900 border border-gray-600 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none resize-none shadow-inner" placeholder="e.g. Delays of 45min due to cable theft..."></textarea>
                </div>

                <div>
                    <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Expiry Time</label>
                    <input type="datetime-local" id="alert-duration-custom" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none shadow-inner">
                </div>

                <div class="flex gap-3 pt-4 border-t border-gray-700">
                     <button id="alert-send-btn" class="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 rounded-xl shadow-lg transition-colors text-sm uppercase tracking-wide focus:outline-none">
                        Post Alert
                    </button>
                    <button id="alert-clear-btn" class="flex-1 bg-gray-700 hover:bg-red-900/40 text-red-400 border border-gray-600 hover:border-red-800 font-bold py-3.5 rounded-xl shadow-sm transition-colors text-sm uppercase tracking-wide focus:outline-none">
                        Archive & Clear
                    </button>
                </div>
            </div>
        `;

        const header = document.getElementById('alert-header-btn');
        const body = document.getElementById('alert-body');
        const chevron = document.getElementById('alert-chevron');
        const regionSelect = document.getElementById('alert-region');
        const alertTarget = document.getElementById('alert-target');
        const dateInput = document.getElementById('alert-duration-custom');
        const alertMsg = document.getElementById('alert-msg');
        const sendBtn = document.getElementById('alert-send-btn');
        const clearBtn = document.getElementById('alert-clear-btn');
        const severitySelect = document.getElementById('alert-severity');
        const signoffInput = document.getElementById('alert-signoff');
        const forcePopupToggle = document.getElementById('alert-force-popup');

        header.onclick = () => {
            body.classList.toggle('hidden');
            if (body.classList.contains('hidden')) {
                chevron.classList.add('-rotate-90');
                header.classList.remove('mb-4');
            } else {
                chevron.classList.remove('-rotate-90');
                header.classList.add('mb-4');
            }
        };

        async function fetchCurrentAlert(target) {
            try {
                const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
                const res = await fetch(`${dynamicEndpoint}notices/${target}.json?t=${Date.now()}`);
                const data = await res.json();
                
                if (data && data.message) {
                    let cleanedMsg = data.message;
                    cleanedMsg = cleanedMsg.replace(/(<br\s*\/?>\s*){1,2}<span[^>]*>.*?<\/span>\s*$/i, '');
                    cleanedMsg = cleanedMsg.replace(/<span[^>]*>.*?<\/span>\s*$/i, '');
                    cleanedMsg = cleanedMsg.replace(/<br\s*\/?>/gi, "\n").replace(/<b>/gi, "*").replace(/<\/b>/gi, "*");
                    
                    alertMsg.value = cleanedMsg.trim();
                    
                    if(data.expiresAt && dateInput) {
                        const expiryDate = new Date(data.expiresAt);
                        expiryDate.setMinutes(expiryDate.getMinutes() - expiryDate.getTimezoneOffset()); 
                        dateInput.value = expiryDate.toISOString().slice(0, 16);
                    }
                    if (severitySelect && data.severity) severitySelect.value = data.severity;
                    else if (severitySelect) severitySelect.value = 'info';

                    if (data.authorName) signoffInput.value = data.authorName;
                    else signoffInput.value = "Next Train Ops";

                    if (data.forcePopup !== undefined) forcePopupToggle.checked = data.forcePopup;
                    else forcePopupToggle.checked = (data.severity === 'critical');

                    sendBtn.textContent = "Update Alert"; 
                } else {
                    alertMsg.value = "";
                    if(severitySelect) severitySelect.value = 'info';
                    signoffInput.value = "Next Train Ops";
                    forcePopupToggle.checked = false;
                    sendBtn.textContent = "Post Alert";
                }
            } catch (e) { console.log("No active alert."); }
        }

        regionSelect.value = window.currentRegion;

        function populateTargets() {
            alertTarget.innerHTML = '';
            const reg = regionSelect.value;
            const globalOpt = document.createElement('option');
            globalOpt.value = `all_${reg}`;
            globalOpt.textContent = `🌐 Global Alert (${reg === 'GP' ? 'Gauteng' : 'Western Cape'})`;
            globalOpt.style.fontWeight = 'bold';
            alertTarget.appendChild(globalOpt);

            if (typeof ROUTES !== 'undefined') {
                Object.values(ROUTES).forEach(r => {
                    if (r.isActive && r.region === reg) {
                        const opt = document.createElement('option');
                        opt.value = r.id;
                        opt.textContent = `📍 ${r.name}`;
                        alertTarget.appendChild(opt);
                    }
                });
            }
            fetchCurrentAlert(alertTarget.value);
        }

        regionSelect.addEventListener('change', populateTargets);
        alertTarget.addEventListener('change', () => fetchCurrentAlert(alertTarget.value));
        populateTargets();

        const now = new Date();
        now.setHours(23, 59, 59, 999);
        now.setMinutes(now.getMinutes() - now.getTimezoneOffset()); 
        if(dateInput) dateInput.value = now.toISOString().slice(0, 16);

        sendBtn.onclick = async () => {
            let msg = alertMsg.value.trim();
            const target = alertTarget.value;
            const severity = severitySelect.value;
            const signoff = signoffInput.value.trim() || "Next Train Ops";
            const isForcePopup = forcePopupToggle.checked;
            
            const secret = await Admin.getAuthKey();
            
            if (!msg) { if (typeof showToast === 'function') showToast("Message required!", "error"); return; }
            if (!secret) { if (typeof showToast === 'function') showToast("Authentication required!", "error"); return; }

            msg = msg.replace(/\n/g, "<br>").replace(/\*(.*?)\*/g, "<b>$1</b>");
            msg += `<br><br><span class="opacity-75 text-[10px] uppercase font-bold tracking-wider">— ${signoff}</span>`;

            let expiresAtVal = dateInput && dateInput.value ? new Date(dateInput.value).getTime() : Date.now() + (2 * 3600 * 1000);

            const payload = {
                id: Date.now().toString(), 
                message: msg,
                authorName: signoff,
                forcePopup: isForcePopup,
                postedAt: Date.now(),
                expiresAt: expiresAtVal,
                severity: severity
            };

            const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
            const url = `${dynamicEndpoint}notices/${target}.json?auth=${secret}`;

            try {
                sendBtn.textContent = "Posting...";
                sendBtn.disabled = true;
                const res = await fetch(url, { method: 'PUT', body: JSON.stringify(payload) });
                if (res.ok) {
                    if (typeof showToast === 'function') showToast("Alert Posted!", "success");
                } else {
                    if (typeof showToast === 'function') showToast("Failed. Check Session.", "error");
                }
            } catch (e) { if (typeof showToast === 'function') showToast("Error: " + e.message, "error"); } 
            finally { sendBtn.textContent = "Update Alert"; sendBtn.disabled = false; }
        };

        clearBtn.onclick = async () => {
            const target = alertTarget.value;
            const secret = await Admin.getAuthKey();
            if (!secret) return;
            if(!confirm(`Delete alert for: ${target}?`)) return;

            const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
            const url = `${dynamicEndpoint}notices/${target}.json?auth=${secret}`;
            
            try {
                const fetchRes = await fetch(`${dynamicEndpoint}notices/${target}.json`);
                if (fetchRes.ok) {
                    const alertData = await fetchRes.json();
                    if (alertData && alertData.id) {
                        alertData.archivedAt = Date.now();
                        alertData.clearedFrom = target;
                        const archiveUrl = `${dynamicEndpoint}notices_archive/${alertData.id}_${Date.now()}.json?auth=${secret}`;
                        await fetch(archiveUrl, { method: 'PUT', body: JSON.stringify(alertData) });
                    }
                }

                const res = await fetch(url, { method: 'DELETE' });
                if (res.ok) {
                    if (typeof showToast === 'function') showToast("Cleared & Archived!", "info");
                    alertMsg.value = "";
                    signoffInput.value = "Next Train Ops";
                    forcePopupToggle.checked = false;
                    sendBtn.textContent = "Post Alert";
                }
            } catch (e) { if (typeof showToast === 'function') showToast(e.message, "error"); }
        };
    },

    // --- 5. EXCLUSION MANAGER ---
    setupExclusionManager: () => {
        const alertPanel = document.getElementById('alert-panel');
        if (!alertPanel || !alertPanel.parentNode) return;

        let exclPanel = document.getElementById('exclusion-panel');
        if (!exclPanel) {
            exclPanel = document.createElement('div');
            exclPanel.id = 'exclusion-panel';
            alertPanel.parentNode.appendChild(exclPanel);
        }

        if (exclPanel.dataset.adminLoaded === "true") return;
        exclPanel.dataset.adminLoaded = "true";

        exclPanel.className = "bg-gray-800 rounded-xl shadow-md border border-gray-700 p-6 mb-4 relative overflow-hidden transition-all duration-300";

        exclPanel.innerHTML = `
            <button id="excl-header-btn" class="w-full text-left text-sm font-bold text-gray-400 uppercase tracking-wider flex items-center justify-between focus:outline-none">
                <span class="flex items-center"><span class="mr-3 text-lg">⛔</span> Schedule Exceptions</span>
                <svg id="excl-chevron" class="w-5 h-5 transform transition-transform -rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
            </button>
            
            <div id="excl-body" class="hidden mt-6 space-y-4">
                <div class="flex space-x-3">
                    <select id="excl-route" class="w-2/3 h-12 px-3 bg-gray-900 border border-gray-600 rounded-xl text-sm text-white outline-none focus:ring-2 focus:ring-blue-500">
                        <option value="">Select Route...</option>
                    </select>
                    <select id="excl-direction" class="w-1/3 h-12 px-3 bg-gray-900 border border-gray-600 rounded-xl text-sm text-white outline-none focus:ring-2 focus:ring-blue-500">
                        <option value="A">To Dest A</option>
                        <option value="B">To Dest B</option>
                    </select>
                </div>

                <div class="flex space-x-3">
                    <select id="excl-schedule-type" class="w-2/3 h-12 px-3 bg-gray-900 border border-gray-600 rounded-xl text-sm text-white outline-none focus:ring-2 focus:ring-blue-500">
                        <option value="weekday">Weekday Schedule</option>
                        <option value="saturday">Saturday Schedule</option>
                        <option value="sunday">Sunday Schedule</option>
                    </select>
                    <button id="excl-load-trains-btn" class="w-1/3 bg-blue-900/30 border border-blue-800 text-blue-400 font-bold rounded-xl text-sm hover:bg-blue-800 transition-colors focus:outline-none">Load Trains</button>
                </div>

                <div id="excl-train-picker" class="hidden border border-gray-700 rounded-xl p-3 bg-gray-900/50 shadow-inner">
                    <p class="text-[11px] text-gray-500 uppercase font-bold mb-2">Select Trains:</p>
                    <div id="excl-train-grid" class="grid grid-cols-4 gap-2 text-sm max-h-48 overflow-y-auto custom-scrollbar"></div>
                </div>

                <input id="excl-train-manual" type="text" placeholder="Or type manually (e.g. 4401)" class="w-full h-12 px-4 bg-gray-900 border border-gray-600 rounded-xl text-sm text-white outline-none focus:ring-2 focus:ring-blue-500 hidden">
                
                <div class="flex justify-between items-center bg-gray-900 p-3 rounded-xl border border-gray-700 shadow-inner">
                    <span class="text-[11px] font-bold text-gray-400 uppercase tracking-wider mr-2">Apply To:</span>
                    <div class="flex space-x-2" id="excl-days-container"></div>
                </div>

                <div class="flex space-x-3 mt-3 mb-3">
                    <label class="flex-1 flex items-center justify-center p-3 bg-red-900/20 border border-red-800 rounded-xl cursor-pointer hover:bg-red-900/40 transition-colors shadow-inner">
                        <input type="radio" name="excl-type" value="banned" checked class="form-radio h-4 w-4 text-red-500 bg-gray-900 border-gray-600 focus:ring-0">
                        <span class="text-[11px] font-bold text-red-400 ml-2 uppercase tracking-wide">Ban Train</span>
                    </label>
                    <label class="flex-1 flex items-center justify-center p-3 bg-green-900/20 border border-green-800 rounded-xl cursor-pointer hover:bg-green-900/40 transition-colors shadow-inner">
                        <input type="radio" name="excl-type" value="special" class="form-radio h-4 w-4 text-green-500 bg-gray-900 border-gray-600 focus:ring-0">
                        <span class="text-[11px] font-bold text-green-400 ml-2 uppercase tracking-wide">Mark Special</span>
                    </label>
                </div>

                <input id="excl-reason" type="text" placeholder="Reason (e.g. Testing, Easter)" class="w-full h-12 px-4 bg-gray-900 border border-gray-600 rounded-xl text-sm text-white outline-none focus:ring-2 focus:ring-blue-500 shadow-inner">
                
                <button id="excl-save-btn" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3.5 px-4 rounded-xl shadow-lg transition-colors text-sm uppercase tracking-wide focus:outline-none">
                    Apply Exceptions
                </button>

                <div class="pt-4 border-t border-gray-700">
                    <p class="text-[11px] text-gray-500 uppercase font-bold mb-3">Active Exceptions:</p>
                    <div id="excl-list" class="space-y-2 max-h-48 overflow-y-auto pr-2 custom-scrollbar"></div>
                </div>
            </div>
        `;

        const header = document.getElementById('excl-header-btn');
        const body = document.getElementById('excl-body');
        const chevron = document.getElementById('excl-chevron');
        const routeSelect = document.getElementById('excl-route');
        const dirSelect = document.getElementById('excl-direction');
        const schedTypeSelect = document.getElementById('excl-schedule-type');
        const loadTrainsBtn = document.getElementById('excl-load-trains-btn');
        const trainGrid = document.getElementById('excl-train-grid');
        const pickerContainer = document.getElementById('excl-train-picker');
        const saveBtn = document.getElementById('excl-save-btn');
        const listDiv = document.getElementById('excl-list');
        const daysContainer = document.getElementById('excl-days-container');

        header.onclick = () => {
            body.classList.toggle('hidden');
            if (body.classList.contains('hidden')) {
                chevron.classList.add('-rotate-90');
                header.classList.remove('mb-4');
            } else {
                chevron.classList.remove('-rotate-90');
                header.classList.add('mb-4');
            }
        };

        if (typeof ROUTES !== 'undefined') {
            Object.values(ROUTES).forEach(r => {
                if (r.isActive && r.region === window.currentRegion) {
                    const opt = document.createElement('option');
                    opt.value = r.id;
                    opt.textContent = r.name;
                    routeSelect.appendChild(opt);
                }
            });
        }

        routeSelect.addEventListener('change', () => {
            const rId = routeSelect.value;
            if (rId && ROUTES[rId]) {
                const r = ROUTES[rId];
                dirSelect.options[0].textContent = `To ${r.destA.replace(' STATION','')}`;
                dirSelect.options[1].textContent = `To ${r.destB.replace(' STATION','')}`;
                fetchExclusions();
            } else {
                dirSelect.options[0].textContent = "To Dest A";
                dirSelect.options[1].textContent = "To Dest B";
            }
        });

        const days = ['S','M','T','W','T','F','S'];
        days.forEach((d, idx) => {
            const label = document.createElement('label');
            label.className = "flex flex-col items-center cursor-pointer";
            label.innerHTML = `
                <input type="checkbox" value="${idx}" class="form-checkbox h-4 w-4 text-blue-500 bg-gray-800 border-gray-600 rounded mb-1.5 focus:ring-0">
                <span class="text-[10px] font-bold text-gray-400">${d}</span>
            `;
            daysContainer.appendChild(label);
        });
        
        function getSelectedDays() { return Array.from(daysContainer.querySelectorAll('input:checked')).map(cb => parseInt(cb.value)); }

        loadTrainsBtn.onclick = async () => {
            const rId = routeSelect.value;
            const type = schedTypeSelect.value;
            const dir = dirSelect.value;

            if (!rId) { if (typeof showToast === 'function') showToast("Select a route first", "error"); return; }
            const route = ROUTES[rId];
            if (!route) return;

            let sheetKey = null;
            if (type === 'weekday') sheetKey = (dir === 'A') ? route.sheetKeys.weekday_to_a : route.sheetKeys.weekday_to_b;
            else if (type === 'saturday') sheetKey = (dir === 'A') ? route.sheetKeys.saturday_to_a : route.sheetKeys.saturday_to_b;
            else if (type === 'sunday') sheetKey = (dir === 'A') ? route.sheetKeys.saturday_to_a : route.sheetKeys.saturday_to_b;
            
            // Decoupled DB fetch
            if (!Admin.liveDatabase) {
                await Admin.fetchLiveDatabase();
            }

            const rawData = Admin.liveDatabase ? Admin.liveDatabase[sheetKey] : null;
            if (!rawData) {
                if (typeof showToast === 'function') showToast(`No data found for ${type}`, "error");
                return;
            }

            let trainNumbersSet = new Set();
            try {
                rawData.forEach(row => {
                    Object.keys(row).forEach(k => {
                        if (k.match(/^\d{4}[a-zA-Z]*$/)) trainNumbersSet.add(k);
                    });
                });
            } catch(e) {}
            
            let trainNumbers = Array.from(trainNumbersSet).sort();

            trainGrid.innerHTML = '';
            if (trainNumbers.length === 0) {
                trainGrid.innerHTML = '<div class="col-span-4 text-gray-500">No trains found.</div>';
            } else {
                trainNumbers.forEach(tNum => {
                    const div = document.createElement('div');
                    div.className = "flex items-center space-x-2 p-1.5 hover:bg-gray-800 rounded-lg cursor-pointer border border-transparent hover:border-gray-700 transition-colors";
                    div.onclick = (e) => {
                        if (e.target.tagName !== 'INPUT') {
                            const cb = div.querySelector('input');
                            cb.checked = !cb.checked;
                        }
                    };
                    div.innerHTML = `
                        <input type="checkbox" value="${tNum}" class="rounded text-blue-500 bg-gray-900 border-gray-600 focus:ring-0 w-4 h-4 cursor-pointer">
                        <span class="font-mono font-bold text-gray-300 text-xs">${tNum}</span>
                    `;
                    trainGrid.appendChild(div);
                });
            }
            pickerContainer.classList.remove('hidden');
        };

        async function fetchExclusions() {
            const rId = routeSelect.value;
            listDiv.innerHTML = '<div class="text-sm text-gray-500 italic">Loading...</div>';
            try {
                const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
                const res = await fetch(`${dynamicEndpoint}exclusions/${rId}.json?t=${Date.now()}`);
                const data = await res.json();
                listDiv.innerHTML = '';
                if (!data) {
                    listDiv.innerHTML = '<div class="text-sm text-gray-500 italic pl-1">No active exceptions.</div>';
                    return;
                }
                Object.keys(data).forEach(trainNum => {
                    const item = data[trainNum];
                    const dayLabels = item.days.map(d => days[d]).join('');
                    
                    const isSpecial = item.type === 'special';
                    const badgeHtml = isSpecial 
                        ? '<span class="bg-green-900/50 text-green-400 border border-green-800 px-1.5 rounded text-[10px] font-black tracking-widest mr-2">SPL</span>'
                        : '<span class="bg-red-900/50 text-red-400 border border-red-800 px-1.5 rounded text-[10px] font-black tracking-widest mr-2">BAN</span>';

                    const row = document.createElement('div');
                    row.className = "flex justify-between items-center bg-gray-900 p-3 rounded-xl text-sm border border-gray-700 mt-2 shadow-inner";
                    row.innerHTML = `
                        <div>
                            <div class="flex items-center mb-1">
                                ${badgeHtml}
                                <span class="font-bold font-mono ${isSpecial ? 'text-green-400' : 'text-red-400'}">#${trainNum}</span>
                                <span class="text-gray-600 mx-2">|</span>
                                <span class="text-gray-400 font-mono tracking-widest text-[11px]">[${dayLabels}]</span>
                            </div>
                            <div class="text-[11px] text-gray-500 mt-1">${item.reason || 'No reason specified'}</div>
                        </div>
                        <button class="text-gray-500 hover:text-white hover:bg-red-600 border border-transparent hover:border-red-500 rounded-lg px-3 py-1.5 transition-colors font-bold text-xs shadow-sm" onclick="Admin.deleteExclusion('${rId}', '${trainNum}')">Remove</button>
                    `;
                    listDiv.appendChild(row);
                });
            } catch(e) {
                listDiv.innerHTML = `<div class="text-sm text-red-500">Error loading list.</div>`;
            }
        }

        saveBtn.onclick = async () => {
            const rId = routeSelect.value;
            const reason = document.getElementById('excl-reason').value.trim() || "Service Adjustment";
            const selectedDays = getSelectedDays();
            const typeSelect = document.querySelector('input[name="excl-type"]:checked');
            const exceptionType = typeSelect ? typeSelect.value : 'banned';
            
            const secret = await Admin.getAuthKey(); 
            
            const selectedTrains = Array.from(trainGrid.querySelectorAll('input:checked')).map(cb => cb.value);
            const manualTrain = document.getElementById('excl-train-manual').value.trim();
            if (manualTrain) selectedTrains.push(manualTrain);

            if (selectedTrains.length === 0 || selectedDays.length === 0) {
                if (typeof showToast === 'function') showToast("Select trains and days.", "error");
                return;
            }
            if (!secret) return;

            const updates = {};
            selectedTrains.forEach(tNum => {
                updates[`${tNum}`] = {
                    days: selectedDays,
                    reason: reason,
                    type: exceptionType,
                    updatedAt: Date.now()
                };
            });

            try {
                saveBtn.textContent = `Applying...`;
                saveBtn.disabled = true;
                const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
                
                const promises = selectedTrains.map(tNum => {
                    const url = `${dynamicEndpoint}exclusions/${rId}/${tNum}.json?auth=${secret}`;
                    return fetch(url, { method: 'PUT', body: JSON.stringify(updates[tNum]) });
                });
                await Promise.all(promises);
                if (typeof showToast === 'function') showToast(`Updated ${selectedTrains.length} exceptions!`, "success");
                
                trainGrid.querySelectorAll('input').forEach(cb => cb.checked = false);
                document.getElementById('excl-train-manual').value = '';
                fetchExclusions();
            } catch (e) {
                if (typeof showToast === 'function') showToast("Network Error: " + e.message, "error");
            } finally {
                saveBtn.textContent = "Apply Exceptions";
                saveBtn.disabled = false;
            }
        };

        Admin.deleteExclusion = async function(rId, trainNum) {
            if(!confirm(`Remove exception for Train #${trainNum}?`)) return;
            const secret = await Admin.getAuthKey(); 
            if (!secret) return;
            const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
            const url = `${dynamicEndpoint}exclusions/${rId}/${trainNum}.json?auth=${secret}`;
            try {
                const res = await fetch(url, { method: 'DELETE' });
                if (res.ok) {
                    if (typeof showToast === 'function') showToast("Exception removed.", "success");
                    fetchExclusions();
                }
            } catch(e) {}
        };
    },

    // --- 6. SPECIAL EVENT MANAGER ---
    setupSpecialEventManager: () => {
        const alertPanel = document.getElementById('alert-panel');
        if (!alertPanel || !alertPanel.parentNode) return;
        
        let eventPanel = document.getElementById('event-panel');
        if (!eventPanel) {
            eventPanel = document.createElement('div');
            eventPanel.id = 'event-panel';
            alertPanel.parentNode.appendChild(eventPanel);
        }

        if (eventPanel.dataset.loaded === "true") return;
        eventPanel.dataset.loaded = "true";

        eventPanel.className = "bg-gray-800 rounded-xl shadow-md border border-gray-700 p-6 mb-4 relative overflow-hidden transition-all duration-300";

        eventPanel.innerHTML = `
            <button id="event-header-btn" class="w-full text-left text-sm font-bold text-gray-400 uppercase tracking-wider flex items-center justify-between focus:outline-none">
                <span class="flex items-center"><span class="mr-3 text-lg">⭐</span> Special Event Route</span>
                <svg id="event-chevron" class="w-5 h-5 transform transition-transform -rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
            </button>

            <div id="event-body" class="hidden mt-6 space-y-5">
                <div class="flex items-center justify-between bg-yellow-900/20 p-4 rounded-xl border border-yellow-800 shadow-inner">
                    <div>
                        <span class="font-bold text-yellow-500 text-sm">Enable Event Route</span>
                        <p class="text-[11px] text-yellow-600 mt-0.5">Injects routing payload to commuter menus</p>
                    </div>
                    <div class="relative inline-block w-12 mr-2 align-middle select-none transition duration-200 ease-in">
                        <input type="checkbox" id="event-toggle" class="toggle-checkbox absolute block w-6 h-6 rounded-full bg-white border-4 border-gray-400 appearance-none cursor-pointer outline-none"/>
                        <label for="event-toggle" class="toggle-label block overflow-hidden h-6 rounded-full bg-gray-600 cursor-pointer"></label>
                    </div>
                </div>
                
                <div>
                    <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Event Name</label>
                    <input type="text" id="event-name" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500 shadow-inner" placeholder="e.g., Loftus Rugby Special">
                </div>
                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Destination A</label>
                        <input type="text" id="event-dest-a" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500 shadow-inner" placeholder="e.g., PRETORIA STATION">
                    </div>
                    <div>
                        <label class="block text-[11px] font-bold text-gray-400 uppercase mb-1.5">Destination B</label>
                        <input type="text" id="event-dest-b" class="w-full h-12 px-4 rounded-xl bg-gray-900 border border-gray-600 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500 shadow-inner" placeholder="e.g., LOFTUS STATION">
                    </div>
                </div>
                
                <div class="pt-4 border-t border-gray-700">
                    <button id="event-save-btn" class="w-full bg-yellow-600 hover:bg-yellow-700 text-gray-900 hover:text-gray-900 font-black py-3.5 rounded-xl shadow-lg transition-colors text-sm uppercase tracking-wide focus:outline-none">
                        Publish Event
                    </button>
                </div>
            </div>
        `;

        const header = document.getElementById('event-header-btn');
        const body = document.getElementById('event-body');
        const chevron = document.getElementById('event-chevron');
        const toggle = document.getElementById('event-toggle');
        const nameInput = document.getElementById('event-name');
        const destAInput = document.getElementById('event-dest-a');
        const destBInput = document.getElementById('event-dest-b');
        const saveBtn = document.getElementById('event-save-btn');

        header.onclick = () => {
            body.classList.toggle('hidden');
            if (body.classList.contains('hidden')) {
                chevron.classList.add('-rotate-90');
                header.classList.remove('mb-4');
            } else {
                chevron.classList.remove('-rotate-90');
                header.classList.add('mb-4');
            }
        };

        if (typeof ROUTES !== 'undefined' && ROUTES['special_event']) {
            const ev = ROUTES['special_event'];
            toggle.checked = ev.isActive;
            nameInput.value = ev.name !== "Special Event Route" ? ev.name : "";
            destAInput.value = ev.destA !== "EVENT A STATION" ? ev.destA : "";
            destBInput.value = ev.destB !== "EVENT B STATION" ? ev.destB : "";
        }

        saveBtn.onclick = async () => {
            const secret = await Admin.getAuthKey();
            if (!secret) return;
            
            const payload = {
                isActive: toggle.checked,
                name: nameInput.value.trim() || "Special Event Route",
                destA: destAInput.value.trim().toUpperCase() || "EVENT A STATION",
                destB: destBInput.value.trim().toUpperCase() || "EVENT B STATION"
            };

            saveBtn.textContent = "Publishing...";
            saveBtn.disabled = true;

            try {
                const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
                const res = await fetch(`${dynamicEndpoint}config/special_event.json?auth=${secret}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload)
                });
                if (res.ok) {
                    if (typeof showToast === 'function') showToast("Special Event Updated!", "success");
                }
            } catch(e) {
                if (typeof showToast === 'function') showToast("Network Error", "error");
            } finally {
                saveBtn.textContent = "Publish Event";
                saveBtn.disabled = false;
            }
        };
    },

    // --- 7. SYSTEM HEALTH / DIAGNOSTICS SCANNER ---
    setupDiagnosticsManager: () => {
        const alertPanel = document.getElementById('alert-panel');
        if (!alertPanel || !alertPanel.parentNode) return;

        let diagPanel = document.getElementById('diag-panel');
        if (!diagPanel) {
            diagPanel = document.createElement('div');
            diagPanel.id = 'diag-panel';
            alertPanel.parentNode.appendChild(diagPanel);
        }

        if (diagPanel.dataset.loaded === "true") return;
        diagPanel.dataset.loaded = "true";

        diagPanel.className = "bg-gray-800 rounded-xl shadow-md border border-gray-700 p-6 mb-4 relative overflow-hidden transition-all duration-300";

        diagPanel.innerHTML = `
            <button id="diag-header-btn" class="w-full text-left text-sm font-bold text-gray-400 uppercase tracking-wider flex items-center justify-between focus:outline-none">
                <span class="flex items-center"><span class="mr-3 text-lg">🩺</span> System Health Diagnostics</span>
                <svg id="diag-chevron" class="w-5 h-5 transform transition-transform -rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
            </button>

            <div id="diag-body" class="hidden mt-6 space-y-5">
                <div class="bg-indigo-900/20 p-4 rounded-xl border border-indigo-800 shadow-inner">
                    <p class="text-[11px] text-indigo-300 font-medium leading-snug">Scans the live database node to verify if all configured routes have intact, structured JSON schedules.</p>
                </div>
                <button id="diag-run-btn" class="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3.5 rounded-xl shadow-lg transition-colors text-sm uppercase tracking-wide focus:outline-none">
                    Run Network Scan
                </button>
                <div id="diag-results" class="space-y-2 max-h-64 overflow-y-auto custom-scrollbar"></div>
            </div>
        `;

        const header = document.getElementById('diag-header-btn');
        const body = document.getElementById('diag-body');
        const chevron = document.getElementById('diag-chevron');
        const runBtn = document.getElementById('diag-run-btn');
        const resultsDiv = document.getElementById('diag-results');

        header.onclick = () => {
            body.classList.toggle('hidden');
            if (body.classList.contains('hidden')) {
                chevron.classList.add('-rotate-90');
                header.classList.remove('mb-4');
            } else {
                chevron.classList.remove('-rotate-90');
                header.classList.add('mb-4');
            }
        };

        runBtn.onclick = async () => {
            resultsDiv.innerHTML = '<div class="text-sm text-gray-500 text-center py-6 flex flex-col items-center"><svg class="animate-spin h-6 w-6 text-indigo-500 mb-3" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>Scanning live database endpoints...</div>';
            
            // Decoupled DB fetch
            if (!Admin.liveDatabase) await Admin.fetchLiveDatabase();

            setTimeout(() => {
                if (!Admin.liveDatabase) {
                    resultsDiv.innerHTML = '<div class="text-sm text-red-400 font-bold bg-red-900/30 p-4 rounded-xl border border-red-800">Error: Live database payload is missing or blocked.</div>';
                    return;
                }

                let html = '';
                let healthyCount = 0;
                let brokenCount = 0;
                let totalRoutes = 0;

                if (typeof ROUTES !== 'undefined') {
                    Object.values(ROUTES).forEach(route => {
                        if (!route.isActive || route.id === 'special_event') return;
                        
                        totalRoutes++;
                        let routeHealthy = true;
                        let missingSheets = [];

                        if (route.sheetKeys) {
                            Object.entries(route.sheetKeys).forEach(([dayDir, key]) => {
                                if (!Admin.liveDatabase[key] || !Array.isArray(Admin.liveDatabase[key]) || Admin.liveDatabase[key].length === 0) {
                                    routeHealthy = false;
                                    missingSheets.push(dayDir);
                                }
                            });
                        } else {
                            routeHealthy = false;
                            missingSheets.push("Configuration Error");
                        }

                        if (routeHealthy) {
                            healthyCount++;
                            html += `
                                <div class="flex justify-between items-center bg-green-900/20 p-3.5 rounded-xl border border-green-800 mt-2 shadow-inner">
                                    <span class="font-bold text-green-400 text-sm">${route.name}</span>
                                    <span class="bg-green-600/80 text-white px-2.5 py-1 rounded-lg shadow-sm text-[10px] uppercase tracking-wider font-bold">Online</span>
                                </div>
                            `;
                        } else {
                            brokenCount++;
                            html += `
                                <div class="flex flex-col bg-red-900/20 p-3.5 rounded-xl border border-red-800 mt-2 shadow-inner">
                                    <div class="flex justify-between items-center mb-2">
                                        <span class="font-bold text-red-400 text-sm">${route.name}</span>
                                        <span class="bg-red-600/80 text-white px-2.5 py-1 rounded-lg shadow-sm text-[10px] uppercase tracking-wider font-bold">Missing Data</span>
                                    </div>
                                    <div class="text-[11px] text-red-300 font-mono bg-red-900/50 p-2 rounded-lg border border-red-800/50">Failed Nodes: ${missingSheets.join(', ')}</div>
                                </div>
                            `;
                        }
                    });
                }

                const summary = `
                    <div class="flex justify-between bg-gray-900/50 p-4 rounded-2xl mb-5 border border-gray-700 shadow-inner">
                        <div class="text-center flex-1 border-r border-gray-700"><span class="block text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Active</span><span class="text-2xl font-black text-gray-200 leading-none">${totalRoutes}</span></div>
                        <div class="text-center flex-1 border-r border-gray-700"><span class="block text-[10px] text-green-500 uppercase font-bold tracking-widest mb-1">Healthy</span><span class="text-2xl font-black text-green-400 leading-none">${healthyCount}</span></div>
                        <div class="text-center flex-1"><span class="block text-[10px] text-red-500 uppercase font-bold tracking-widest mb-1">Errors</span><span class="text-2xl font-black text-red-400 leading-none">${brokenCount}</span></div>
                    </div>
                `;

                resultsDiv.innerHTML = summary + html;
            }, 600); 
        };
    },

    // --- 8. MAINTENANCE MODE MANAGER ---
    setupMaintenanceManager: () => {
        const exclusionPanel = document.getElementById('exclusion-panel');
        if (!exclusionPanel || !exclusionPanel.parentNode) return;

        let maintPanel = document.getElementById('maint-panel');
        if (!maintPanel) {
            maintPanel = document.createElement('div');
            maintPanel.id = 'maint-panel';
            exclusionPanel.parentNode.appendChild(maintPanel);
        }

        if (maintPanel.dataset.loaded === "true") return;
        maintPanel.dataset.loaded = "true";

        maintPanel.className = "bg-gray-800 rounded-xl shadow-md border border-gray-700 p-6 mb-4 relative overflow-hidden transition-all duration-300";

        maintPanel.innerHTML = `
            <button id="maint-header-btn" class="w-full text-left text-sm font-bold text-gray-400 uppercase tracking-wider flex items-center justify-between focus:outline-none">
                <span class="flex items-center"><span class="mr-3 text-lg">🛠️</span> System Controls</span>
                <svg id="maint-chevron" class="w-5 h-5 transform transition-transform -rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
            </button>
            
            <div id="maint-body" class="hidden mt-6">
                <div class="bg-orange-900/20 p-4 rounded-xl border border-orange-800 shadow-inner">
                    <div class="flex items-center justify-between">
                        <div>
                            <span class="font-bold text-orange-400 text-sm">Maintenance Mode</span>
                            <p class="text-[11px] text-orange-500 mt-0.5">Shows yellow warning banner to online users.</p>
                        </div>
                        <div class="relative inline-block w-12 mr-2 align-middle select-none transition duration-200 ease-in">
                            <input type="checkbox" name="toggle" id="maint-toggle" class="toggle-checkbox absolute block w-6 h-6 rounded-full bg-white border-4 border-gray-400 appearance-none cursor-pointer outline-none"/>
                            <label for="maint-toggle" class="toggle-label block overflow-hidden h-6 rounded-full bg-gray-600 cursor-pointer"></label>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const header = document.getElementById('maint-header-btn');
        const body = document.getElementById('maint-body');
        const chevron = document.getElementById('maint-chevron');
        const toggle = document.getElementById('maint-toggle');

        header.onclick = () => {
            body.classList.toggle('hidden');
            if (body.classList.contains('hidden')) {
                chevron.classList.add('-rotate-90');
                header.classList.remove('mb-4');
            } else {
                chevron.classList.remove('-rotate-90');
                header.classList.add('mb-4');
            }
        };
        
        async function checkStatus() {
            try {
                const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
                const res = await fetch(`${dynamicEndpoint}config/maintenance.json`);
                const isActive = await res.json();
                toggle.checked = !!isActive;
            } catch(e) {}
        }
        checkStatus();

        toggle.addEventListener('change', async () => {
            const secret = await Admin.getAuthKey(); 
            if (!secret) {
                if (typeof showToast === 'function') showToast("Authentication required.", "error");
                toggle.checked = !toggle.checked;
                return;
            }

            const newState = toggle.checked;
            try {
                const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
                const res = await fetch(`${dynamicEndpoint}config/maintenance.json?auth=${secret}`, {
                    method: 'PUT',
                    body: JSON.stringify(newState)
                });
                if(res.ok) {
                    if (typeof showToast === 'function') showToast(`Maintenance Mode: ${newState ? "ON" : "OFF"}`, newState ? "warning" : "success");
                }
            } catch(e) {
                toggle.checked = !toggle.checked; 
            }
        });
    },

    // --- 9. NUCLEAR CACHE WIPE (GUARDIAN KILLSWITCH) ---
    setupNuclearManager: () => {
        const alertPanel = document.getElementById('alert-panel');
        if (!alertPanel || !alertPanel.parentNode) return;

        let nukePanel = document.getElementById('nuke-panel');
        if (!nukePanel) {
            nukePanel = document.createElement('div');
            nukePanel.id = 'nuke-panel';
            alertPanel.parentNode.appendChild(nukePanel);
        }

        if (nukePanel.dataset.loaded === "true") return;
        nukePanel.dataset.loaded = "true";

        nukePanel.className = "bg-red-900/20 rounded-xl shadow-md border border-red-800 p-6 mb-4 relative overflow-hidden transition-all duration-300";

        nukePanel.innerHTML = `
            <button id="nuke-header-btn" class="w-full text-left text-sm font-bold text-red-500 uppercase tracking-wider flex items-center justify-between focus:outline-none">
                <span class="flex items-center"><span class="mr-3 text-lg">☢️</span> Nuclear Cache Wipe</span>
                <svg id="nuke-chevron" class="w-5 h-5 transform transition-transform -rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>
            </button>
            <div id="nuke-body" class="hidden mt-6 space-y-4">
                <div class="bg-red-900/50 p-4 rounded-xl border border-red-700 shadow-inner">
                    <p class="text-[12px] text-red-200 font-bold leading-snug mb-2">WARNING: This instantly forces ALL users globally to wipe their caches and hard-reload on next boot.</p>
                    <p class="text-[11px] text-red-400">Use only for catastrophic data corruption to force an update immediately.</p>
                </div>
                <button id="nuke-fire-btn" class="w-full bg-red-600 hover:bg-red-700 text-white font-black py-4 rounded-xl shadow-lg transition-colors text-sm uppercase tracking-wider focus:outline-none">
                    FIRE KILLSWITCH
                </button>
            </div>
        `;

        const header = document.getElementById('nuke-header-btn');
        const body = document.getElementById('nuke-body');
        const chevron = document.getElementById('nuke-chevron');
        const fireBtn = document.getElementById('nuke-fire-btn');

        header.onclick = () => {
            body.classList.toggle('hidden');
            if (body.classList.contains('hidden')) {
                chevron.classList.add('-rotate-90');
                header.classList.remove('mb-4');
            } else {
                chevron.classList.remove('-rotate-90');
                header.classList.add('mb-4');
            }
        };

        fireBtn.onclick = async () => {
            const secret = await Admin.getAuthKey(); 
            if (!secret) return;
            
            const p1 = prompt("Type 'NUKE' to confirm mass cache wipe:");
            if (p1 !== 'NUKE') return;
            
            fireBtn.textContent = "FIRING...";
            fireBtn.disabled = true;

            try {
                const dynamicEndpoint = typeof DYNAMIC_BASE_URL !== 'undefined' ? DYNAMIC_BASE_URL : 'https://metrorail-next-train-default-rtdb.firebaseio.com/';
                const url = `${dynamicEndpoint}config/killswitch.json?auth=${secret}`;
                const payload = { timestamp: Date.now(), triggeredBy: Admin.currentUser ? Admin.currentUser.email : 'Admin' };
                
                const res = await fetch(url, { method: 'PUT', body: JSON.stringify(payload) });
                if (res.ok) {
                    if (typeof showToast === 'function') showToast("Nuclear Wipe Triggered Globally!", "success", 5000);
                }
            } catch(e) {
                if (typeof showToast === 'function') showToast("Network Error", "error");
            } finally {
                fireBtn.textContent = "FIRE KILLSWITCH";
                fireBtn.disabled = false;
            }
        };
    }
};

document.addEventListener('DOMContentLoaded', () => {
    Admin.init();
});