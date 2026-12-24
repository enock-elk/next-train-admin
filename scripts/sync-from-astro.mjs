/**
 * Copy the current operator runtime out of next-train-astro.
 *
 * Usage:
 *   node scripts/sync-from-astro.mjs /path/to/next-train-astro
 *
 * The admin PWA keeps its own shell. This script refreshes the shared
 * modules, classic admin.js, and the assets Dev Hub reads.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const astroRoot = resolve(process.argv[2] || process.env.NEXT_TRAIN_ASTRO || '');

if (!astroRoot || !existsSync(join(astroRoot, 'public/js/admin.js'))) {
    console.error('Pass the next-train-astro checkout path.');
    process.exit(1);
}

const libFiles = [
    'account.js', 'ad-range.js', 'admin-bridge.js', 'admin-changelog.js', 'admin-chrome.js',
    'admin-island.js', 'alert-image-cache.js', 'alert-poll.js', 'alert-signoff.js',
    'alerts-channel.js', 'alerts-feed.js', 'analytics.js', 'app-update.js', 'attachments.js',
    'auth-providers.js', 'auth-return.js', 'auto-locate.js', 'background-ticker.js',
    'community-champions.js', 'community-notices.js', 'community-photo.js', 'community-policy.js',
    'community-presence.js', 'community.js', 'config.js', 'content-safety-core.js',
    'content-safety.js', 'data-saver.js', 'deeplink.js', 'delay-reports.js', 'display-name.js',
    'disruption-zones.js', 'features.js', 'feedback-contact.js', 'feedback-diag-line.js',
    'feedback-quote.js', 'festive-notice.js', 'firebase-boot.js', 'geo-watch.js', 'gif-play.js',
    'google-sign-in.js', 'gps-freshness.js', 'grid-column-edit.js', 'grid-order.js',
    'holiday-approvals.js', 'holiday-notice.js', 'hub.js', 'inbox-reactions.js',
    'inbox-receipts.js', 'inbox-replies.js', 'keyboard-thread.js', 'link-preview.js',
    'live-board-paint.js', 'live-board-ui.js', 'live-board.js', 'live-train-follow.js',
    'log-scrub.js', 'logic.js', 'map-overrides.js', 'map-tab.js', 'map-viewer.js',
    'motion-fusion.js', 'notice-toast.js', 'operator-badge.js', 'operator-brief.js',
    'operator-speech.js', 'permissions.js', 'picture-preview.js', 'pinch-math.js',
    'planner-core.js', 'planner-telemetry.js', 'planner-ui.js', 'prefs.js', 'push-notify.js',
    'rail-tracks.js', 'recovery.js', 'region-presence-client.js', 'reply-knowledge.js',
    'reply-suggest.js', 'rich-text.js', 'ride-pings.js', 'rider-marks.js', 'route-fares.js',
    'route-sheets.js', 'rtdb-auth.js', 'rtdb-rate.js', 'saturday-service.js', 'save-image.js',
    'schedule-override.js', 'schedule-qa.js', 'schedule-revision.js', 'schedule-sheet-list.js',
    'seo-routes.js', 'session-stability.js', 'share-chips.js', 'share-links.js',
    'station-pins.js', 'text-assist.js', 'timetable-grid.js', 'train-ghosts.js',
    'transfer-card.js', 'trust.js', 'ui.js', 'utils.js', 'zone-distance-audit.js',
];

function copyFile(from, to) {
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
}

mkdirSync(join(root, 'src/lib'), { recursive: true });
for (const name of libFiles) {
    const from = join(astroRoot, 'src/lib', name);
    if (!existsSync(from)) {
        console.error('Missing', from);
        process.exit(1);
    }
    copyFile(from, join(root, 'src/lib', name));
}

copyFile(join(astroRoot, 'src/store.js'), join(root, 'src/store.js'));
copyFile(join(astroRoot, 'src/styles/appearance.css'), join(root, 'src/styles/appearance.css'));
copyFile(join(astroRoot, 'workers/nexttrain-telemetry/chart-math.js'), join(root, 'workers/nexttrain-telemetry/chart-math.js'));
copyFile(join(astroRoot, 'tailwind.config.mjs'), join(root, 'tailwind.config.mjs'));

const publicCopies = [
    ['public/js/admin.js', 'public/js/admin.js'],
    ['public/js/html2canvas.min.js', 'public/js/html2canvas.min.js'],
    ['public/app-version.json', 'public/app-version.json'],
    ['public/icons', 'public/icons'],
    ['public/images/alerts', 'public/images/alerts'],
    ['public/images/schedules', 'public/images/schedules'],
    ['public/data/full-database.json', 'public/data/full-database.json'],
    ['public/tracks', 'public/tracks'],
];

for (const [fromRel, toRel] of publicCopies) {
    const from = join(astroRoot, fromRel);
    const to = join(root, toRel);
    if (!existsSync(from)) {
        console.error('Missing', from);
        process.exit(1);
    }
    rmSync(to, { recursive: true, force: true });
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { recursive: true });
}

const version = JSON.parse(readFileSync(join(root, 'public/app-version.json'), 'utf8')).version;
const pkgPath = join(root, 'package.json');
if (existsSync(pkgPath)) {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    pkg.version = String(version || '').replace(/^V/, '').replace(/_/g, '.');
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}

// GitHub Pages serves this app under /next-train-admin/, so root-absolute
// asset URLs in the classic admin script must follow the app base.
const adminPath = join(root, 'public/js/admin.js');
let admin = readFileSync(adminPath, 'utf8');
admin = admin.replaceAll(
    "script.src = '/js/html2canvas.min.js';",
    "script.src = (typeof window.withBase === 'function' ? window.withBase('/js/html2canvas.min.js') : '/js/html2canvas.min.js');",
);
admin = admin.replaceAll(
    'fetch(`/images/alerts/manifest.json?t=${Date.now()}`)',
    "fetch(`${typeof window.withBase === 'function' ? window.withBase('/images/alerts/manifest.json') : '/images/alerts/manifest.json'}?t=${Date.now()}`)",
);
admin = admin.replaceAll(
    'fetch(`/images/schedules/manifest.json?t=${Date.now()}`)',
    "fetch(`${typeof window.withBase === 'function' ? window.withBase('/images/schedules/manifest.json') : '/images/schedules/manifest.json'}?t=${Date.now()}`)",
);
writeFileSync(adminPath, admin);

let commit = '';
try {
    const { execSync } = await import('node:child_process');
    commit = execSync('git rev-parse HEAD', { cwd: astroRoot, encoding: 'utf8' }).trim();
} catch { /* checkout may be a plain folder */ }

writeFileSync(join(root, 'SYNCED_FROM.json'), JSON.stringify({
    source: 'enock-elk/next-train-astro',
    branch: 'main',
    commit,
    appVersion: version,
    syncedAt: new Date().toISOString(),
}, null, 2) + '\n');

console.log(`Synced admin runtime ${version} from ${astroRoot}`);
