// The dashboard only READS study data. Its only writes are its own records, each feature by one file:
//   src/data/flags.ts           dashboardFlags/<runId>  + write-once dashboardFlagHistory/<runId>/<entryId>  (PLAN.md §12)
//   src/data/statusOverrides.ts dashboardStatus/<runId> + write-once dashboardStatusHistory/<runId>/<entryId>
//   src/data/notes.ts           write-once dashboard/notes/<runId>/<noteId>                                   (D2)
//   src/data/frozen.ts          write-once dashboard/frozen/<YYYY-MM-DD>_<pushId>                             (C5)
//   src/data/surveys.ts         write-once dashboard/surveys/<datasetId> (alone, or + dashboard/surveyActive/
//                               <instrument> + write-once dashboard/surveyActiveHistory/<instrument>/<entryId>) (D4)
//   src/data/summary.ts         dashboard/summary/latest + write-once dashboard/summaryHistory/<pushId>         (D5)
//   src/data/labels.ts          dashboard/labelDefs/<labelId> + write-once dashboard/labelDefHistory/<labelId>/<entryId>,
//                               or dashboard/sessionLabels/<runId>/<labelId> + write-once
//                               dashboard/sessionLabelHistory/<runId>/<entryId>                               (PLAN §14)
// each write one root update(). The rules let anyone create rows under virle/ (headsets write without signing in),
// so nothing on the server stops a buggy dashboard from writing there: this test does. It scans every non-test
// source file under src/ and fails on
//   - any Firebase write API outside those files, and in them anything but update + serverTimestamp + push;
//   - push(ref, value) (push may only generate a key), an update() call other than the ones listed for that file,
//     or an update() whose paths don't come from that file's paths function (which only builds paths under its own
//     nodes);
//   - set / remove / runTransaction / onDisconnect / setWithPriority / setPriority anywhere;
//   - any raw HTTP call, except in src/data/labApi.ts: that file talks to the tutor on the lab laptop, only at
//     http://127.0.0.1:8769/api/local/, holds no Firebase import and no storage call (PLAN §16.4).
// flags.test.ts, statusOverrides.test.ts, notes.test.ts, frozen.test.ts, surveys.test.ts and labels.test.ts check the same at
// runtime with a mocked SDK; database.rules.json enforces it on the server.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../test/fixtures.ts';

/** Write APIs of the modular `firebase/database` SDK, plus the write-only value helpers. */
const WRITE_APIS = ['set', 'update', 'push', 'remove', 'runTransaction', 'setWithPriority', 'setPriority', 'onDisconnect', 'serverTimestamp', 'increment'];

/** Every path the dashboard may write starts with one of these. */
const ALLOWED_PREFIXES = [
  'dashboardFlags/', 'dashboardFlagHistory/', 'dashboardStatus/', 'dashboardStatusHistory/',
  'dashboard/notes/', 'dashboard/frozen/', 'dashboard/surveys/', 'dashboard/surveyActive/', 'dashboard/surveyActiveHistory/',
  'dashboard/summary/', 'dashboard/summaryHistory/',
  'dashboard/labelDefs/', 'dashboard/labelDefHistory/', 'dashboard/sessionLabels/', 'dashboard/sessionLabelHistory/',
];

/** One allowed update(): the function that builds its paths, and [path variable, value variable] per path, in order. */
interface WriterUpdate { pathsFn: string; entries: [string, string][] }
/** The files allowed to write, what each writes, and the only write APIs they may import. */
interface Writer {
  file: string;
  /** [constant name, node]: the nodes the file writes under. */
  nodes: [string, string][];
  /** Exactly these update() calls, each once. */
  updates: WriterUpdate[];
}
const recordAndHistory = (pathsFn: string, recordVar: string): WriterUpdate[] => [{ pathsFn, entries: [[recordVar, 'value'], ['historyPath', 'value']] }];
const WRITERS: Writer[] = [
  { file: 'src/data/flags.ts', nodes: [['FLAGS_PATH', 'dashboardFlags'], ['FLAG_HISTORY_PATH', 'dashboardFlagHistory']], updates: recordAndHistory('flagPaths', 'flagPath') },
  { file: 'src/data/statusOverrides.ts', nodes: [['STATUS_PATH', 'dashboardStatus'], ['STATUS_HISTORY_PATH', 'dashboardStatusHistory']], updates: recordAndHistory('statusPaths', 'statusPath') },
  { file: 'src/data/notes.ts', nodes: [['NOTES_PATH', 'dashboard/notes']], updates: [{ pathsFn: 'notePaths', entries: [['notePath', 'value']] }] },
  { file: 'src/data/frozen.ts', nodes: [['FROZEN_PATH', 'dashboard/frozen']], updates: [{ pathsFn: 'frozenPaths', entries: [['frozenPath', 'value']] }] },
  {
    file: 'src/data/surveys.ts',
    nodes: [['SURVEYS_PATH', 'dashboard/surveys'], ['SURVEY_ACTIVE_PATH', 'dashboard/surveyActive'], ['SURVEY_ACTIVE_HISTORY_PATH', 'dashboard/surveyActiveHistory']],
    updates: [
      { pathsFn: 'uploadPaths', entries: [['datasetPath', 'value'], ['activePath', 'pointer'], ['historyPath', 'pointer']] },
      { pathsFn: 'datasetPaths', entries: [['datasetPath', 'value']] },
      { pathsFn: 'activePaths', entries: [['activePath', 'pointer'], ['historyPath', 'pointer']] },
    ],
  },
  { file: 'src/data/summary.ts', nodes: [['SUMMARY_PATH', 'dashboard/summary'], ['SUMMARY_HISTORY_PATH', 'dashboard/summaryHistory']], updates: recordAndHistory('summaryPaths', 'latestPath') },
  {
    file: 'src/data/labels.ts',
    nodes: [
      ['LABEL_DEFS_PATH', 'dashboard/labelDefs'], ['LABEL_DEF_HISTORY_PATH', 'dashboard/labelDefHistory'],
      ['SESSION_LABELS_PATH', 'dashboard/sessionLabels'], ['SESSION_LABEL_HISTORY_PATH', 'dashboard/sessionLabelHistory'],
    ],
    updates: [
      { pathsFn: 'labelDefPaths', entries: [['defPath', 'value'], ['historyPath', 'value']] },
      { pathsFn: 'assignPaths', entries: [['assignPath', 'value'], ['historyPath', 'entry']] },
    ],
  },
];
const WRITER_FILES = WRITERS.map((w) => w.file);
const FLAGS_FILE = WRITERS[0].file;
const STATUS_FILE = WRITERS[1].file;
const NEW_WRITERS = WRITERS.slice(2);
const WRITER_WRITE_APIS = new Set(['update', 'serverTimestamp', 'push']);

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

/** The one file allowed to make HTTP requests, and the only address it may contain. */
const LAB_FILE = 'src/data/labApi.ts';
const LAB_URL = 'http://127.0.0.1:8769';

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
      const allowed = WRITER_FILES.includes(file) && kind === 'import' && WRITER_WRITE_APIS.has(name);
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
  if (file === LAB_FILE) return [...problems, ...labFileProblems(code)];
  if (/\btypeof fetch\b|[=(,:?]\s*fetch\s*[,;)}\n]|\b(?:window|globalThis|self)\s*\.\s*fetch\b/.test(code)) problems.push(`${file}: refers to fetch`);
  if (/127\.0\.0\.1|localhost/.test(code)) problems.push(`${file}: contains a local address (only ${LAB_FILE} may)`);
  // Raw HTTP: the REST API (PUT/POST/PATCH/DELETE …/virle/x.json) or anything else that could send data.
  for (const m of code.matchAll(/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\s*\(/g)) {
    problems.push(`${file}: uses ${m[1]} (the app talks to the database only through the read-only SDK calls)`);
  }
  for (const m of code.matchAll(/\bmethod\s*:\s*['"`](PUT|POST|PATCH|DELETE)['"`]/gi)) problems.push(`${file}: HTTP ${m[1].toUpperCase()}`);
  if (file !== CONFIG_FILE && /firebaseio\.com|firebasedatabase\.app/.test(code)) {
    problems.push(`${file}: contains a database URL (only ${CONFIG_FILE} may)`);
  }
  const writer = WRITERS.find((w) => w.file === file);
  if (writer) problems.push(...writerFileProblems(code, writer));
  return problems;
}

/** The limits on the laptop client (see the header). `code` has comments stripped. */
function labFileProblems(code: string): string[] {
  const problems: string[] = [];
  const urls = [...code.matchAll(/https?:\/\/[^'"`\s]*/g)].map((m) => m[0]);
  if (urls.length !== 1 || urls[0] !== LAB_URL) problems.push(`${LAB_FILE}: URLs ${JSON.stringify(urls)} (exactly ${LAB_URL})`);
  const sends = calls(code, 'fetchFn');
  if (sends.length !== 1 || !sends[0][0].startsWith('`${base}/api/local/')) problems.push(`${LAB_FILE}: requests must be one fetchFn(\`\${base}/api/local/…\`)`);
  if (/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/.test(code)) problems.push(`${LAB_FILE}: another kind of request`);
  if (/firebase|from\s*['"]/i.test(code)) problems.push(`${LAB_FILE}: imports something`);
  if (/localStorage|sessionStorage|indexedDB|console\./.test(code)) problems.push(`${LAB_FILE}: stores or logs`);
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

/** The limits on a writing file (see the header). `code` has comments stripped. */
function writerFileProblems(code: string, w: Writer): string[] {
  const { file } = w;
  const problems: string[] = [];
  const consts = w.nodes.map(([name]) => name);
  const prefixes = consts.map((name) => `\${${name}}/`);
  const under = w.nodes.map(([, node]) => `${node}/`).join(' or ');
  for (const [name, node] of w.nodes) {
    if (!ALLOWED_PREFIXES.includes(`${node}/`)) problems.push(`${file}: ${node}/ is not an allowed prefix`);
    if (!new RegExp(`export const ${name} = '${node}';`).test(code)) problems.push(`${file}: ${name} must be '${node}'`);
  }
  for (const args of calls(code, 'push')) {
    if (args.length !== 1) problems.push(`${file}: push() with ${args.length} arguments (only push(ref) to generate a key)`);
  }
  const updates = calls(code, 'update');
  const n = w.updates.length;
  if (updates.length !== n) problems.push(`${file}: ${updates.length} update() calls (exactly ${n}: ${w.updates.map((u) => u.pathsFn).join(', ')})`);
  const shape = (u: WriterUpdate) => `{ ${u.entries.map(([p, v]) => `[${p}]: ${v}`).join(', ')} }`;
  const matches = (u: WriterUpdate, obj: string) =>
    new RegExp(`^\\{\\s*${u.entries.map(([p, v]) => `\\[${p}\\]\\s*:\\s*${v}`).join('\\s*,\\s*')}\\s*\\}$`).test(obj);
  const used = new Set<WriterUpdate>();
  for (const args of updates) {
    const u = args.length === 2 && /^ref\(\s*db\s*\)$/.test(args[0]) ? w.updates.find((x) => !used.has(x) && matches(x, args[1])) : undefined;
    if (u) used.add(u);
    else problems.push(`${file}: update(${args.join(', ')}) must be ${w.updates.map((x) => `update(ref(db), ${shape(x)})`).join(' or ')}`);
  }
  for (const u of w.updates) {
    if (updates.length && !code.includes(`const [${u.entries.map(([p]) => p).join(', ')}] = ${u.pathsFn}(`)) problems.push(`${file}: the update() paths must come from ${u.pathsFn}()`);
  }
  // Every path built in this file starts with one of its two nodes.
  for (const m of code.matchAll(/`([^`]*)`/g)) {
    if (/\//.test(m[1]) && !prefixes.some((p) => m[1].startsWith(p))) problems.push(`${file}: path \`${m[1]}\` is not under ${under}`);
  }
  for (const args of calls(code, 'ref')) {
    const path = args[1];
    if (path !== undefined && !consts.includes(path) && !prefixes.some((p) => path.startsWith(`\`${p}`))) {
      problems.push(`${file}: ref(…, ${path}) is not under ${under}`);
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

  it('only the laptop client makes requests, and only to the laptop', () => {
    const src = readFileSync(ROOT + LAB_FILE, 'utf8');
    expect(writeProblems(src, LAB_FILE)).toEqual([]);
    expect(writeProblems(src, 'src/other.ts').join()).toContain('refers to fetch');
    for (const [from, to, expected] of [
      [LAB_URL, 'https://example.com', 'URLs'],
      ['await fetchFn(`${base}/api/local/', 'await fetchFn(`${base}/', 'requests must be'],
      ['return {\n    status:', 'fetch(path);\n  return {\n    status:', 'another kind'],
      ["type Dict =", "import { ref } from 'firebase/database';\ntype Dict =", 'imports something'],
      ['stop.abort();', 'sessionStorage.setItem(path, method);', 'stores or logs'],
    ]) {
      const bad = src.replaceAll('\r\n', '\n').replaceAll(from, to);
      expect(writeProblems(bad, LAB_FILE).join(), expected).toContain(expected);
    }
  });

  const dbImports = (f: string) => {
    const src = stripComments(readFileSync(ROOT + f, 'utf8'));
    return [...src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]firebase\/database['"]/g)]
      .flatMap((m) => m[1].split(',').map((s) => s.trim()).filter((s) => s && !s.startsWith('type ')));
  };

  it('outside the writer files the database is read only with ref + onValue (plus getDatabase), and get in one file', () => {
    expect(new Set(files.filter((f) => !WRITER_FILES.includes(f)).flatMap(dbImports))).toEqual(new Set(['getDatabase', 'onValue', 'ref', 'get']));
    // get() (a one-shot read) only for the on-demand v3 event log and participant index (PLAN §15.3 #3).
    expect(files.filter((f) => dbImports(f).includes('get'))).toEqual(['src/data/eventsFirebase.ts']);
  });

  it.each(WRITER_FILES)('%s imports exactly onValue, ref, update, serverTimestamp and push', (file) => {
    expect(files).toContain(file);
    expect(new Set(dbImports(file))).toEqual(new Set(['onValue', 'ref', 'update', 'serverTimestamp', 'push']));
  });

  it('exactly seven files write, and only under the fifteen allowed prefixes', () => {
    expect(WRITER_FILES).toEqual(['src/data/flags.ts', 'src/data/statusOverrides.ts', 'src/data/notes.ts', 'src/data/frozen.ts', 'src/data/surveys.ts', 'src/data/summary.ts', 'src/data/labels.ts']);
    expect(ALLOWED_PREFIXES).toHaveLength(15);
    expect(WRITERS.flatMap((w) => w.nodes.map(([, n]) => `${n}/`))).toEqual(ALLOWED_PREFIXES);
    // Nothing under virle/, and the new nodes only under dashboard/.
    for (const p of ALLOWED_PREFIXES) expect(p.startsWith('virle')).toBe(false);
    for (const w of NEW_WRITERS) for (const [, n] of w.nodes) expect(n.startsWith('dashboard/')).toBe(true);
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

  const GOOD_STATUS = readFileSync(ROOT + STATUS_FILE, 'utf8');
  it('the real statusOverrides.ts passes', () => {
    expect(writeProblems(GOOD_STATUS, STATUS_FILE)).toEqual([]);
  });

  it.each<[string, (src: string) => string, string]>([
    ['imports set', (s) => s.replace('import { onValue,', 'import { set, onValue,'), 'write API `set`'],
    ['imports remove', (s) => s.replace('import { onValue,', 'import { remove, onValue,'), 'write API `remove`'],
    ['re-exports update', (s) => `${s}\nexport { update } from 'firebase/database';`, 'exports write API `update`'],
    ['push with a value', (s) => s.replace(/push\(ref\(db, (`[^`]*`)\)\)/, 'push(ref(db, $1), { status: "completed" })'), 'push() with 2 arguments'],
    ['a second update()', (s) => `${s}\nexport const x = (db: Database) => update(ref(db), { [statusPath]: value, [historyPath]: value });`, '2 update() calls'],
    ['update on a sub-path', (s) => s.replace('update(ref(db), {', 'update(ref(db, STATUS_PATH), {'), 'must be update(ref(db)'],
    ['update with an extra key', (s) => s.replace('[historyPath]: value }', "[historyPath]: value, ['virle/runs/x']: null }"), 'must be update(ref(db)'],
    ['update with a delete of the override', (s) => s.replace('{ [statusPath]: value,', '{ [statusPath]: null,'), 'must be update(ref(db)'],
    ['update paths not from statusPaths()', (s) => s.replace('= statusPaths(runId, entryId)', '= flagPaths(runId, entryId)'), 'must come from statusPaths()'],
    ['STATUS_PATH changed', (s) => s.replace("STATUS_PATH = 'dashboardStatus'", "STATUS_PATH = 'virle'"), "STATUS_PATH must be 'dashboardStatus'"],
    ['STATUS_HISTORY_PATH changed', (s) => s.replace("STATUS_HISTORY_PATH = 'dashboardStatusHistory'", "STATUS_HISTORY_PATH = 'dashboardFlagHistory'"), "STATUS_HISTORY_PATH must be 'dashboardStatusHistory'"],
    ['path outside the status nodes', (s) => s.replace('`${STATUS_PATH}/${runId}`', '`${DATA}/${runId}`'), 'is not under dashboardStatus/'],
    ['path under the flag nodes', (s) => s.replace('`${STATUS_PATH}/${runId}`', '`dashboardFlags/${runId}`'), 'is not under dashboardStatus/'],
    ['ref to another node', (s) => `${s}\nexport const r = (db: Database) => ref(db, 'virle/runs');`, 'mentions a virle path'],
    ['ref to a computed node', (s) => `${s}\nexport const r = (db: Database, p: string) => ref(db, p);`, 'ref(…, p) is not under'],
  ])('statusOverrides.ts: %s is refused', (_, mutate, expected) => {
    const src = mutate(GOOD_STATUS);
    expect(src).not.toBe(GOOD_STATUS);
    expect(writeProblems(src, STATUS_FILE).join('\n')).toContain(expected);
  });

  describe.each(NEW_WRITERS)('$file', (w) => {
    const GOOD = readFileSync(ROOT + w.file, 'utf8');
    const [firstConst, firstNode] = w.nodes[0];
    it('the real file passes', () => {
      expect(writeProblems(GOOD, w.file)).toEqual([]);
    });
    it.each<[string, (src: string) => string, string]>([
      ['imports set', (s) => s.replace('import { onValue,', 'import { set, onValue,'), 'write API `set`'],
      ['imports remove', (s) => s.replace('import { onValue,', 'import { remove, onValue,'), 'write API `remove`'],
      ['imports runTransaction', (s) => s.replace('import { onValue,', 'import { runTransaction, onValue,'), 'write API `runTransaction`'],
      ['re-exports update', (s) => `${s}\nexport { update } from 'firebase/database';`, 'exports write API `update`'],
      ['push with a value', (s) => s.replace(/push\(ref\(db, ([^)]*)\)\)/, 'push(ref(db, $1), { text: "x" })'), 'push() with 2 arguments'],
      ['an extra update()', (s) => `${s}\nexport const x = (db: Database, value: unknown) => update(ref(db), { [${w.updates[0].entries[0][0]}]: value });`, 'update() calls'],
      ['update on a sub-path', (s) => s.replace('update(ref(db), {', `update(ref(db, ${firstConst}), {`), 'must be update(ref(db)'],
      ['update with an extra key', (s) => s.replace(/(await update\(ref\(db\), \{[^}]*?)( \}\))/, "$1, ['virle/runs/x']: null$2"), 'must be update(ref(db)'],
      ['update with a delete', (s) => s.replace(/(await update\(ref\(db\), \{ \[\w+\]: )\w+/, '$1null'), 'must be update(ref(db)'],
      ['update paths not from the paths function', (s) => s.replace(` = ${w.updates[0].pathsFn}(`, ' = flagPaths('), `must come from ${w.updates[0].pathsFn}()`],
      ['node constant changed', (s) => s.replace(`${firstConst} = '${firstNode}'`, `${firstConst} = 'virle'`), `${firstConst} must be '${firstNode}'`],
      ['path outside its nodes', (s) => s.replace(`\`\${${firstConst}}/`, '`${DATA}/'), `is not under ${firstNode}/`],
      ['path under the flag nodes', (s) => s.replace(`\`\${${firstConst}}/`, '`dashboardFlags/'), `is not under ${firstNode}/`],
      ['ref to another node', (s) => `${s}\nexport const r = (db: Database) => ref(db, 'virle/runs');`, 'mentions a virle path'],
      ['ref to a computed node', (s) => `${s}\nexport const r = (db: Database, p: string) => ref(db, p);`, 'ref(…, p) is not under'],
    ])('%s is refused', (_, mutate, expected) => {
      const src = mutate(GOOD);
      expect(src).not.toBe(GOOD);
      expect(writeProblems(src, w.file).join('\n')).toContain(expected);
    });
  });

  describe('src/data/labels.ts (PLAN §14)', () => {
    const LABELS_FILE = 'src/data/labels.ts';
    const GOOD = readFileSync(ROOT + LABELS_FILE, 'utf8');
    it.each<[string, (src: string) => string, string]>([
      ['the assignment update deletes the assignment', (s) => s.replace('{ [assignPath]: value,', '{ [assignPath]: null,'), 'must be update(ref(db)'],
      ['the def update deletes the def', (s) => s.replace('{ [defPath]: value,', '{ [defPath]: null,'), 'must be update(ref(db)'],
      ['the assignment history gets the bare record', (s) => s.replace('[historyPath]: entry }', '[historyPath]: value }'), 'must be update(ref(db)'],
      ['assignment paths not from assignPaths()', (s) => s.replace('= assignPaths(runId, labelId, entryId)', '= labelDefPaths(labelId, entryId)'), 'must come from assignPaths()'],
      ['a path under the notes node', (s) => s.replace('`${SESSION_LABELS_PATH}/${runId}/${labelId}`', '`dashboard/notes/${runId}/${labelId}`'), 'is not under dashboard/labelDefs/'],
      ['SESSION_LABELS_PATH moved to virle', (s) => s.replace("SESSION_LABELS_PATH = 'dashboard/sessionLabels'", "SESSION_LABELS_PATH = 'virle/runs'"), "SESSION_LABELS_PATH must be 'dashboard/sessionLabels'"],
      ['a third update()', (s) => `${s}\nexport const x = (db: Database, value: unknown) => update(ref(db), { [defPath]: value, [historyPath]: value });`, '3 update() calls'],
    ])('%s is refused', (_, mutate, expected) => {
      const src = mutate(GOOD);
      expect(src).not.toBe(GOOD);
      expect(writeProblems(src, LABELS_FILE).join('\n')).toContain(expected);
    });
  });

  it('a file that is not listed may not write, even under an allowed prefix', () => {
    const src = `import { ref, update, type Database } from 'firebase/database';\nexport const w = (db: Database) => update(ref(db), { 'dashboard/notes/x/y': 1 });`;
    expect(writeProblems(src, 'src/data/notes2.ts').join('\n')).toContain('write API `update`');
  });

  it('a third file may not write, even under an allowed prefix', () => {
    const src = `import { ref, update, type Database } from 'firebase/database';\nexport const w = (db: Database) => update(ref(db), { 'dashboardStatus/x': 1 });`;
    expect(writeProblems(src, 'src/data/statusOverrides2.ts').join('\n')).toContain('write API `update`');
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
