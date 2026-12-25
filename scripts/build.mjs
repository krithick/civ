// Compile to readable ES modules, one per source file, and copy the page. Three.js is the only bundled file.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
execFileSync('npx', ['tsc', '-p', 'tsconfig.json'], { stdio: 'inherit' });
rmSync('dist/lab', { recursive: true, force: true });
mkdirSync('dist/vendor', { recursive: true });
execFileSync('npx', ['esbuild', 'three', '--bundle', '--format=esm', '--minify', '--outfile=dist/vendor/three.js', '--legal-comments=inline', '--log-level=warning'].map(a => (a === 'three' ? 'node_modules/three/build/three.module.js' : a)), { stdio: 'inherit' });
for (const f of ['index.html', 'style.css']) cpSync(`web/${f}`, `dist/${f}`);
cpSync('NOTICE.md', 'dist/licences.txt'); // the terms of the map data travel with the page
