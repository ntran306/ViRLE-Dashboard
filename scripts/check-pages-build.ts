// Checks dist/ after `npm run build:pages` (CI runs it before uploading to GitHub Pages):
//   - index.html and 404.html (SPA fallback for deep links) exist and are identical,
//   - every asset URL in index.html is under the Pages base /ViRLE-Dashboard/,
//   - the bundle uses the Firebase source and contains no fixture code or session data.
// Exits 1 with a list of problems. Usage: tsx scripts/check-pages-build.ts [distDir]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const BASE = '/ViRLE-Dashboard/';
const dist = resolve(process.argv[2] ?? 'dist');
const problems: string[] = [];

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
const all = files(dist);
const rel = (f: string) => relative(dist, f).replaceAll('\\', '/');
const text = (f: string) => readFileSync(f, 'utf8');

// 1. SPA fallback
const index = text(join(dist, 'index.html'));
let fallback = '';
try { fallback = text(join(dist, '404.html')); } catch { problems.push('404.html missing (deep links would 404)'); }
if (fallback && fallback !== index) problems.push('404.html differs from index.html');

// 2. Base path
for (const m of index.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
  const url = m[1];
  if (/^(https?:)?\/\//.test(url)) continue;
  if (!url.startsWith(BASE)) problems.push(`index.html: ${url} is not under ${BASE}`);
}

// 3. Firebase source, no fixtures
const js = all.filter((f) => f.endsWith('.js'));
const bundle = js.map(text).join('\n');
if (!bundle.includes('virle-vr-database')) problems.push('bundle has no Firebase config (expected the Firebase source)');
if (!bundle.includes('.info/connected')) problems.push('bundle has no Firebase data source (.info/connected listener)');
if (bundle.includes('fixtures/')) problems.push('bundle mentions fixtures/ (fixture source was bundled)');
for (const f of all) {
  const name = rel(f);
  if (/synthetic|cases|export|fixture/i.test(name)) problems.push(`${name}: looks like a fixture file`);
  if (!/\.(js|css|html|json|svg|txt|map)$/.test(name)) continue;
  // Run ids look like 20261110T150000Z_c001 (fixtures and real headset data alike): none may ship.
  const id = text(f).match(/\b20\d{6}T\d{6}Z_\w+/);
  if (id) problems.push(`${name}: contains a run id (${id[0]}): session data in the build`);
}

const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
console.log(`${rel(dist) || 'dist'}: ${all.length} files, JS ${kb(js.reduce((s, f) => s + statSync(f).size, 0))}`);
if (problems.length) {
  console.error(`GitHub Pages build check failed:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log('GitHub Pages build check passed: 404.html fallback, base ' + BASE + ', Firebase source, no fixture data.');
