// The dashboard only READS study data. Its one write is a label (PLAN.md §12): src/data/flags.ts sets
// dashboardFlags/<runId> plus one write-once dashboardFlagHistory/<runId>/<entryId> entry, in one multi-path update().
// The rules let anyone create rows under virle/ (headsets write without signing in), so nothing on the server stops a
// buggy dashboard from writing there: this test does. It scans every non-test source file under src/ and fails on
//   - any Firebase write API outside src/data/flags.ts, and in it anything but update + serverTimestamp + push;
//   - push(ref, value) (push may only generate a key), more than one update(), or an update() whose paths don't
//     come from flagPaths() (which only builds dashboardFlags/… and dashboardFlagHistory/… paths);
//   - set / remove / runTransaction / onDisconnect / setWithPriority / setPriority anywhere;
//   - any raw HTTP call.
// flags.test.ts checks the same at runtime with a mocked SDK; database.rules.json enforces it on the server.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../test/fixtures.ts';

/** Write APIs of the modular `firebase/database` SDK, plus the write-only value helpers. */
const WRITE_APIS = ['set', 'update', 'push', 'remove', 'runTransaction', 'setWithPriority', 'setPriority', 'onDisconnect', 'serverTimestamp', 'increment'];

/** The one file allowed to write, and the only write APIs it may import. */
const FLAGS_FILE = 'src/data/flags.ts';
const FLAGS_WRITE_APIS = new Set(['update', 'serverTimestamp', 'push']);

/** Firebase entry points the app may import. Anything else (firestore, storage, functions, compat, the root package) is refused. */
const ALLOWED_FIREBASE_MODULES = new Set(['firebase/app', 'firebase/auth', 'firebase/database']);

/** The one file allowed to contain the database URL (the web config, read by initializeApp). */
const CONFIG_FILE = 'src/firebaseConfig.ts';

function sourceFiles(dir: string): string[] {
  return readdirSync(ROOT + dir).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(ROOT + rel).isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name) && !rel.startsWith('src/test/') ? [rel] : [];
  });
}

const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** Returns one message per problem found in `src` (empty = read-only). The self-test below feeds it samples. */
function writeProblems(src: string, file = 'sample.ts'): string[] {
  const code = stripComments(src);
  const problems: string[] = [];

  // Static imports and re-exports: import { a, b as c } from 'x' / import * as ns from 'x' / export { a } from 'x' / export * from 'x'
  const staticRe = /\b(import|export)\s+(?:type\s+)?([^;]*?)\s*\bfrom\s*['"]([^'"]+)['"]/g;
  for (const m of code.matchAll(staticRe)) {
    const [, kind, clause, mod] = m;
    if (!isFirebase(mod)) continue;
    if (!ALLOWED_FIREBASE_MODULES.has(mod)) {
      problems.push(`${file}: ${kind}s from '${mod}' (only ${[...ALLOWED_FIREBASE_MODULES].join(', ')} are allowed)`);
      continue;
    }
    if (mod !== 'firebase/database') continue;
    if (/\*/.test(clause)) problems.push(`${file}: namespace ${kind} from 'firebase/database' (import names one by one so write APIs can be checked)`);
    const braces = clause.match(/\{([\s\S]*)\}/);
    const outside = clause.replace(/\{[\s\S]*\}/, '').replace(/[,\s]/g, '');
    if (outside && outside !== '*' && !/^\*as\w+$/.test(outside)) problems.push(`${file}: default ${kind} from 'firebase/database'`);
    for (const spec of braces ? braces[1].split(',') : []) {
      const name = spec.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
      const allowed = file === FLAGS_FILE && kind === 'import' && FLAGS_WRITE_APIS.has(name);
      if (WRITE_APIS.includes(name) && !allowed) problems.push(`${file}: ${kind}s write API \`${name}\` from 'firebase/database'`);
    }
  }
  // Side-effect imports, dynamic imports and require() of Firebase modules other than the allowed ones; any dynamic
  // import or require of firebase/database (its names can't be checked).
  for (const m of code.matchAll(/\b(?:import\s*\(\s*|require\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) {
    const mod = m[1];
    if (!isFirebase(mod)) continue;
    if (!ALLOWED_FIREBASE_MODULES.has(mod)) problems.push(`${file}: loads '${mod}'`);
    else if (mod === 'firebase/database') problems.push(`${file}: loads 'firebase/database' dynamically (use a static named import)`);
  }
  // Compat-style writes through a reference, e.g. ref.set(…), db.ref('x').push(…), ref.onDisconnect().
  for (const m of code.matchAll(/\.\s*(setWithPriority|setPriority|runTransaction|onDisconnect)\s*\(/g)) {
    problems.push(`${file}: calls .${m[1]}(…)`);
  }
  // Raw HTTP: the REST API (PUT/POST/PATCH/DELETE …/virle/x.json) or anything else that could send data.
  for (const m of code.matchAll(/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\s*\(/g)) {
    problems.push(`${file}: uses ${m[1]} (the app talks to the database only through the read-only SDK calls)`);
  }
  for (const m of code.matchAll(/\bmethod\s*:\s*['"`](PUT|POST|PATCH|DELETE)['"`]/gi)) problems.push(`${file}: HTTP ${m[1].toUpperCase()}`);
  if (file !== CONFIG_FILE && /firebaseio\.com|firebasedatabase\.app/.test(code)) {
    problems.push(`${file}: contains a database URL (only ${CONFIG_FILE} may)`);
  }
  if (file === FLAGS_FILE) problems.push(...flagsFileProblems(code, file));
  return problems;
}

/** Top-level arguments of the call whose "(" is at `open` (strings and nested brackets skipped). */
function callArgs(code: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote = '';
  let start = open + 1;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      depth--;
      if (depth === 0) {
        const last = code.slice(start, i).trim();
        if (last || args.length) args.push(last);
        return args;
      }
    } else if (c === ',' && depth === 1) {
      args.push(code.slice(start, i).trim());
      start = i + 1;
    }
  }
  return args;
}

/** Bare calls `name(` (not `.name(` or `xname(`), with their top-level arguments. */
function calls(code: string, name: string): string[][] {
  return [...code.matchAll(new RegExp(`(?<![\\w.$])${name}\\s*\\(`, 'g'))].map((m) => callArgs(code, m.index + m[0].length - 1));
}

const FLAG_PREFIXES = ['${FLAGS_PATH}/', '${FLAG_HISTORY_PATH}/'];

/** The limits on the one writing file (see the header). `code` has comments stripped. */
function flagsFileProblems(code: string, file = FLAGS_FILE): string[] {
  const problems: string[] = [];
  if (!/export const FLAGS_PATH = 'dashboardFlags';/.test(code)) problems.push(`${file}: FLAGS_PATH must be 'dashboardFlags'`);
  if (!/export const FLAG_HISTORY_PATH = 'dashboardFlagHistory';/.test(code)) problems.push(`${file}: FLAG_HISTORY_PATH must be 'dashboardFlagHistory'`);
  for (const args of calls(code, 'push')) {
    if (args.length !== 1) problems.push(`${file}: push() with ${args.length} arguments (only push(ref) to generate a key)`);
  }
  const updates = calls(code, 'update');
  if (updates.length !== 1) problems.push(`${file}: ${updates.length} update() calls (exactly one: the flag + history write)`);
  for (const args of updates) {
    const ok = args.length === 2 && /^ref\(\s*db\s*\)$/.test(args[0]) && /^\{\s*\[flagPath\]\s*:\s*value\s*,\s*\[historyPath\]\s*:\s*value\s*\}$/.test(args[1]);
    if (!ok) problems.push(`${file}: update(${args.join(', ')}) must be update(ref(db), { [flagPath]: value, [historyPath]: value })`);
  }
  if (updates.length && !/const \[flagPath, historyPath\] = flagPaths\(/.test(code)) problems.push(`${file}: the update() paths must come from flagPaths()`);
  // Every path built in this file starts with one of the two flag nodes.
  for (const m of code.matchAll(/`([^`]*)`/g)) {
    if (/\//.test(m[1]) && !FLAG_PREFIXES.some((p) => m[1].startsWith(p))) problems.push(`${file}: path \`${m[1]}\` is not under dashboardFlags/ or dashboardFlagHistory/`);
  }
  for (const args of calls(code, 'ref')) {
    const path = args[1];
    if (path !== undefined && !['FLAGS_PATH', 'FLAG_HISTORY_PATH'].includes(path) && !FLAG_PREFIXES.some((p) => path.startsWith(`\`${p}`))) {
      problems.push(`${file}: ref(…, ${path}) is not under dashboardFlags/ or dashboardFlagHistory/`);
    }
  }
  if (/['"`][^'"`]*\bvirle\b/i.test(code)) problems.push(`${file}: mentions a virle path`);
  return problems;
}

function isFirebase(mod: string): boolean {
  return mod === 'firebase' || mod.startsWith('firebase/') || mod.startsWith('@firebase/');
}

describe('read-only guarantee', () => {
  const files = sourceFiles('src');

  it('finds the app sources (sanity)', () => {
    expect(files).toContain('src/data/firebaseSource.ts');
    expect(files).toContain(CONFIG_FILE);
    expect(files.some((f) => f.endsWith('.test.ts'))).toBe(false);
  });

  it('no file under src/ imports or calls a database write API or makes a raw HTTP request', () => {
    const problems = files.flatMap((f) => writeProblems(readFileSync(ROOT + f, 'utf8'), f));
    expect(problems).toEqual([]);
  });

  const dbImports = (f: string) => {
    const src = stripComments(readFileSync(ROOT + f, 'utf8'));
    return [...src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]firebase\/database['"]/g)]
      .flatMap((m) => m[1].split(',').map((s) => s.trim()).filter((s) => s && !s.startsWith('type ')));
  };

  it('outside flags.ts the database is read only with ref + onValue (plus getDatabase)', () => {
    expect(new Set(files.filter((f) => f !== FLAGS_FILE).flatMap(dbImports))).toEqual(new Set(['getDatabase', 'onValue', 'ref']));
  });

  it('flags.ts imports exactly onValue, ref, update, serverTimestamp and push', () => {
    expect(files).toContain(FLAGS_FILE);
    expect(new Set(dbImports(FLAGS_FILE))).toEqual(new Set(['onValue', 'ref', 'update', 'serverTimestamp', 'push']));
  });
});

describe('writeProblems catches writes (self-test)', () => {
  it.each([
    [`import { ref, set } from 'firebase/database';`, 'write API `set`'],
    [`import { ref, update as u } from "firebase/database";`, 'write API `update`'],
    [`import {\n  onValue,\n  push,\n} from 'firebase/database';`, 'write API `push`'],
    [`import { remove } from 'firebase/database'`, 'write API `remove`'],
    [`import { runTransaction } from 'firebase/database'`, 'write API `runTransaction`'],
    [`import { setWithPriority } from 'firebase/database'`, 'write API `setWithPriority`'],
    [`import { onDisconnect } from 'firebase/database'`, 'write API `onDisconnect`'],
    [`export { set } from 'firebase/database'`, 'write API `set`'],
    [`import * as rtdb from 'firebase/database';`, 'namespace import'],
    [`export * from 'firebase/database';`, 'namespace export'],
    [`const m = await import('firebase/database');`, 'dynamically'],
    [`import firebase from 'firebase/compat/app';`, "from 'firebase/compat/app'"],
    [`import { getFirestore } from 'firebase/firestore';`, "from 'firebase/firestore'"],
    [`import { set } from '@firebase/database';`, "from '@firebase/database'"],
    [`db.ref('virle/x').onDisconnect().remove();`, '.onDisconnect('],
    [`await fetch(url + '/virle/x.json', { method: 'PUT', body });`, 'uses fetch'],
    [`const x = new XMLHttpRequest();`, 'uses XMLHttpRequest'],
    [`navigator.sendBeacon(u, d);`, 'uses sendBeacon'],
    [`req({ method: "patch" })`, 'HTTP PATCH'],
    [`const u = 'https://virle-vr-database-default-rtdb.firebaseio.com/virle.json';`, 'database URL'],
    [`import { serverTimestamp } from 'firebase/database';`, 'write API `serverTimestamp`'],
    [`import { increment } from 'firebase/database';`, 'write API `increment`'],
  ])('%s', (src, expected) => {
    const problems = writeProblems(src);
    expect(problems.join('\n')).toContain(expected);
  });

  const GOOD_FLAGS = readFileSync(ROOT + FLAGS_FILE, 'utf8');
  it('the real flags.ts passes', () => {
    expect(writeProblems(GOOD_FLAGS, FLAGS_FILE)).toEqual([]);
  });

  it.each<[string, (src: string) => string, string]>([
    ['imports set', (s) => s.replace('import { onValue,', 'import { set, onValue,'), 'write API `set`'],
    ['imports remove', (s) => s.replace('import { onValue,', 'import { remove, onValue,'), 'write API `remove`'],
    ['imports runTransaction', (s) => s.replace('import { onValue,', 'import { runTransaction, onValue,'), 'write API `runTransaction`'],
    ['imports onDisconnect', (s) => s.replace('import { onValue,', 'import { onDisconnect, onValue,'), 'write API `onDisconnect`'],
    ['re-exports update', (s) => `${s}\nexport { update } from 'firebase/database';`, 'exports write API `update`'],
    ['push with a value', (s) => s.replace(/push\(ref\(db, (`[^`]*`)\)\)/, 'push(ref(db, $1), { devTrial: true })'), 'push() with 2 arguments'],
    ['a second update()', (s) => `${s}\nexport const x = (db: Database) => update(ref(db), { [flagPath]: value, [historyPath]: value });`, '2 update() calls'],
    ['update on a sub-path', (s) => s.replace('update(ref(db), {', 'update(ref(db, FLAGS_PATH), {'), 'must be update(ref(db)'],
    ['update with an extra key', (s) => s.replace('[historyPath]: value }', "[historyPath]: value, ['virle/runs/x']: null }"), 'must be update(ref(db)'],
    ['FLAGS_PATH changed', (s) => s.replace("FLAGS_PATH = 'dashboardFlags'", "FLAGS_PATH = 'virle'"), "FLAGS_PATH must be 'dashboardFlags'"],
    ['path outside the flag nodes', (s) => s.replace('`${FLAGS_PATH}/${runId}`', '`${DATA}/${runId}`'), 'is not under dashboardFlags/'],
    ['literal path outside the flag nodes', (s) => s.replace('`${FLAG_HISTORY_PATH}/${runId}/${entryId}`', '`dashboardFlags2/${runId}/${entryId}`'), 'is not under dashboardFlags/'],
    ['ref to another node', (s) => `${s}\nexport const r = (db: Database) => ref(db, 'virle/runs');`, 'mentions a virle path'],
    ['ref to a computed node', (s) => `${s}\nexport const r = (db: Database, p: string) => ref(db, p);`, 'ref(…, p) is not under'],
  ])('flags.ts: %s is refused', (_, mutate, expected) => {
    const src = mutate(GOOD_FLAGS);
    expect(src).not.toBe(GOOD_FLAGS);
    expect(writeProblems(src, FLAGS_FILE).join('\n')).toContain(expected);
  });

  it('update / push / serverTimestamp are refused in any other file', () => {
    const src = `import { update, push, serverTimestamp } from 'firebase/database';`;
    expect(writeProblems(src, 'src/data/other.ts')).toHaveLength(3);
  });

  it.each([
    `import { onValue, ref, type Database } from 'firebase/database';`,
    `import { getDatabase, type Database } from 'firebase/database';`,
    `import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';`,
    `// we never call set() here\nconst m = new Map(); m.set('a', 1); arr.push(2);`,
    `const f = await import('./firebase.ts');`,
  ])('allows: %s', (src) => {
    expect(writeProblems(src)).toEqual([]);
  });
});
