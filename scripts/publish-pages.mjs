/**
 * Copy the Pages build to the repository root so GitHub Pages, which still
 * publishes this repo from main /, can serve the operator PWA.
 */
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
if (!existsSync(join(dist, 'index.html'))) {
    console.error('Run the Pages build first.');
    process.exit(1);
}

const keep = new Set([
    '.git', '.github', '.gitignore', '.nojekyll', 'LICENSE', 'README.md',
    'SYNCED_FROM.json', 'astro.config.mjs', 'package.json', 'package-lock.json',
    'tailwind.config.mjs', 'tsconfig.json', 'src', 'public', 'scripts', 'workers',
    'dist', 'node_modules',
]);

for (const name of readdirSync(root)) {
    if (keep.has(name)) continue;
    rmSync(join(root, name), { recursive: true, force: true });
}

for (const name of readdirSync(dist)) {
    cpSync(join(dist, name), join(root, name), { recursive: true });
}

console.log('Published dist/ to the repository root for GitHub Pages.');
