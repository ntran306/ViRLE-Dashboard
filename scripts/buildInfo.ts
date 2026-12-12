// Build-time version strings (C5), used by vite.config.ts `define` and tested in src/version.test.ts.
//   dashboard version  "<package.json version>+<short git SHA> <build date, UTC YYYY-MM-DD>"  e.g. 0.3.0+de838d8 2026-12-11
//   rules version      the `Version: YYYY-MM-DD` header line of DATA_RULES.md
// Without git (a source zip, no .git) the SHA part is "unknown": 0.3.0+unknown 2026-12-11.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function shortSha(cwd: string): string {
  try {
    const sha = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return /^[0-9a-f]{7,40}$/.test(sha) ? sha : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function appVersion(pkgVersion: string, sha: string, built: Date): string {
  return `${pkgVersion}+${sha} ${built.toISOString().slice(0, 10)}`;
}

/** The `Version: YYYY-MM-DD` line of DATA_RULES.md (the first one, i.e. the newest), or "unknown". */
export function rulesVersionOf(markdown: string): string {
  return /^Version:\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(markdown)?.[1] ?? 'unknown';
}

export function buildInfo(root: string, now: Date = new Date()): { appVersion: string; rulesVersion: string } {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  let rules = '';
  try { rules = readFileSync(join(root, 'DATA_RULES.md'), 'utf8'); } catch { /* no rules file: "unknown" */ }
  return { appVersion: appVersion(pkg.version, shortSha(root), now), rulesVersion: rulesVersionOf(rules) };
}
