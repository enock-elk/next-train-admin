/**
 * Standalone operator PWA boot.
 * The commuter app hides Dev Hub behind a 5-tap. This app opens the same
 * Google + authenticator gate immediately, then loads the current admin island.
 */
import { bootFirebase } from './lib/firebase-boot.js';
import { initAdminBridge, isVerifiedOperatorSession } from './lib/admin-bridge.js';
import { bindHistoryBackNavigation, closeSmoothModal } from './lib/ui.js';
import { repairMojibake } from './lib/utils.js';
import { ROUTES } from './lib/config.js';
import { loadAllSchedules } from './lib/logic.js';
import { $currentRouteId, $userRegion } from './store.js';
import { registerSW } from 'virtual:pwa-register';
import './lib/admin-chrome.js';
import './lib/attachments.js';
import './lib/alerts-feed.js';
import './lib/alerts-channel.js';
import './lib/link-preview.js';

window.repairMojibake = repairMojibake;

function setStatus(text) {
    const el = document.getElementById('ops-status');
    if (el) el.textContent = text;
}

function showHubButton(on) {
    document.getElementById('ops-open-hub')?.classList.toggle('hidden', !on);
}

function defaultRouteId() {
    const preferred = 'pta-pien';
    if (ROUTES?.[preferred]) return preferred;
    return Object.keys(ROUTES || {}).find((id) => ROUTES[id]?.isActive !== false) || '';
}

async function primeSchedules() {
    try {
        $userRegion.set(localStorage.getItem('userRegion') || 'GP');
    } catch {
        $userRegion.set('GP');
    }
    if (!$currentRouteId.get()) $currentRouteId.set(defaultRouteId());
    try { await loadAllSchedules(); } catch (e) { console.warn('Schedule preload failed', e); }
}

function recoverCancelledSignIn() {
    const btn = document.getElementById('admin-login-btn');
    const spinner = document.getElementById('admin-login-spinner');
    if (!btn?.disabled) return;
    if (window.firebaseAuth?.currentUser) return;
    btn.disabled = false;
    spinner?.classList.add('hidden');
}

function watchHubClose() {
    const dev = document.getElementById('dev-modal');
    if (!dev || dev.dataset.opsWatch === '1') return;
    dev.dataset.opsWatch = '1';
    const observer = new MutationObserver(() => {
        const open = !dev.classList.contains('hidden');
        if (open) {
            setStatus('Dev Hub is open.');
            showHubButton(false);
            return;
        }
        if (window.__ntAdminAuthed) {
            setStatus('Signed in. Open Dev Hub to continue.');
            showHubButton(true);
            document.getElementById('login-modal')?.classList.add('hidden');
        }
    });
    observer.observe(dev, { attributes: true, attributeFilter: ['class'] });
}

async function openOperatorGate() {
    if (typeof window.ntOpenOperatorSignIn === 'function') {
        await window.ntOpenOperatorSignIn();
    }
}

async function boot() {
    setStatus('Starting operator services…');
    registerSW({ immediate: true });
    bindHistoryBackNavigation();
    watchHubClose();

    document.getElementById('ops-open-hub')?.addEventListener('click', () => {
        openOperatorGate();
    });

    // Closing the Google window can leave the sheet spinning if the popup
    // promise never settles. A cancelled sign-in must be tappable again.
    window.addEventListener('focus', () => {
        window.setTimeout(recoverCancelledSignIn, 700);
    });

    await bootFirebase();
    initAdminBridge();

    window.firebaseOnAuthStateChanged?.(window.firebaseAuth, async (user) => {
        if (!user) {
            setStatus('Sign in with an operator Google account.');
            showHubButton(false);
            document.getElementById('login-modal')?.classList.remove('hidden');
            document.getElementById('dev-modal')?.classList.add('hidden');
            return;
        }
        const verified = await isVerifiedOperatorSession(user);
        if (!verified) return;
        setStatus('Operator session ready.');
        primeSchedules();
    });

    const returning = new URLSearchParams(location.search).get('ntAuth') === 'operator';
    if (!returning) await openOperatorGate();

    // A signed-in operator who closes Dev Hub can open it again from the home card.
    const user = window.firebaseAuth?.currentUser;
    if (user && await isVerifiedOperatorSession(user)) {
        document.getElementById('login-modal')?.classList.add('hidden');
        setStatus('Signed in. Open Dev Hub to continue.');
        showHubButton(true);
    } else if (!document.getElementById('login-modal')?.classList.contains('hidden')) {
        setStatus('Sign in with an operator Google account.');
    }
}

boot().catch((error) => {
    console.error(error);
    setStatus('Operator console failed to start. Refresh and try again.');
    closeSmoothModal?.('login-modal');
});
