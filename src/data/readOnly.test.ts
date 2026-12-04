// The dashboard only ever READS the database. The rules let anyone create rows under virle/ (headsets write
// without signing in), so nothing on the server stops a buggy dashboard from writing: this test does.
// It scans every non-test source file under src/ and fails on any Firebase write API or any raw HTTP call.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../test/fixtures.ts';

/** Write APIs of the modular `firebase/database` SDK. */
const WRITE_APIS = ['set', 'update', 'push', 'remove', 'runTransaction', 'setWithPriority', 'setPriority', 'onDisconnect'];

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
      if (WRITE_APIS.includes(name)) problems.push(`${file}: ${kind}s write API \`${name}\` from 'firebase/database'`);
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

  it('the database is read only with ref + onValue (plus getDatabase)', () => {
    const names = files.flatMap((f) => {
      const src = stripComments(readFileSync(ROOT + f, 'utf8'));
      return [...src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]firebase\/database['"]/g)]
        .flatMap((m) => m[1].split(',').map((s) => s.trim()).filter((s) => s && !s.startsWith('type ')));
    });
    expect(new Set(names)).toEqual(new Set(['getDatabase', 'onValue', 'ref']));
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
  ])('%s', (src, expected) => {
    const problems = writeProblems(src);
    expect(problems.join('\n')).toContain(expected);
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
