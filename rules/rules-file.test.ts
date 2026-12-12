// database.rules.json = the rules the user published on 2026-12-12 (rules/published-2026-12-12.rules.json): the first
// test below keeps the two byte-identical, so any later rules change starts from what is live. The rest documents how
// that file was built from the earlier published rules:
// database.rules.json = the rules the user published on 2026-12-10 (rules/published-2026-12-10.rules.json: the
// 2026-12-04 baseline plus the flag nodes, PLAN.md §12) plus
//   - two new nodes, dashboardStatus and dashboardStatusHistory (the status override, overall status only);
//     rules/base-2026-12-11.rules.json is main's file with them (published-2026-12-10 + the status nodes, unpublished);
//   - one new node, dashboard/ (notes, frozen datasets, surveys, the active survey per instrument + its history);
//   - one new optional child, `reason`, in the flag record (dashboardFlags/$runId and dashboardFlagHistory/$runId/$entryId);
//   - D5 viewer accounts: one new node, dashboardViewers/ (console only; a signed-in user may read only their own entry),
//     and two new children of dashboard/, summary/latest and write-once summaryHistory/<pushId>, the only paths a viewer
//     can read; rules/base-2026-12-11-wp4.rules.json is main's file before them (the status + WP4 batch, unpublished).
// Every other rule — root, dashboardReaders, the rest of the flag rules, the status nodes, modules, virle — must stay
// byte-identical, so headsets, labels and status overrides behave exactly as before. All of it is one publish.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(resolve(import.meta.dirname, name), 'utf8').replace(/\r\n/g, '\n');
const CURRENT = read('../database.rules.json');
const PUBLISHED_1212 = read('published-2026-12-12.rules.json');
const PUBLISHED = read('published-2026-12-10.rules.json');
const PUBLISHED_1204 = read('published-2026-12-04.rules.json');
const BASE = read('base-2026-12-11.rules.json');
const BASE_WP4 = read('base-2026-12-11-wp4.rules.json');
const FLAG_NODES = ['dashboardFlags', 'dashboardFlagHistory'];
const NEW_NODES = ['dashboardStatus', 'dashboardStatusHistory', 'dashboard', 'dashboardViewers'];
const DASHBOARD_CHILDREN = ['.read', 'summary', 'summaryHistory', 'notes', 'frozen', 'surveys', 'surveyActive', 'surveyActiveHistory'];
const REASONS = ['dev_trial', 'pilot', 'withdrew', 'duplicate'];
const REASON_RULE = `{ ".validate": "newData.isString() && (${REASONS.map((r) => `newData.val() == '${r}'`).join(' || ')}) && newData.parent().child('devTrial').val() == true" }`;

type Rules = { rules: Record<string, unknown> };
type Node = Record<string, unknown>;

/** A deep copy of a flag node without its `reason` children. */
function withoutReason(node: unknown): unknown {
  if (!node || typeof node !== 'object') return node;
  return Object.fromEntries(Object.entries(node as Node).filter(([k]) => k !== 'reason').map(([k, v]) => [k, withoutReason(v)]));
}

/** Every [path, rule] pair of `.write` (or `.read`) under `node`. */
function rulesOf(node: unknown, kind: '.write' | '.read', path = ''): [string, string][] {
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node as Node).flatMap(([k, v]) =>
    k === kind ? [[path, String(v)] as [string, string]] : rulesOf(v, kind, `${path}/${k}`));
}

describe('database.rules.json', () => {
  const cur = JSON.parse(CURRENT) as Rules;
  const pub = JSON.parse(PUBLISHED) as Rules;
  const pub1204 = JSON.parse(PUBLISHED_1204) as Rules;
  const isReader = (pub.rules.virle as Record<string, string>)['.read'];
  const isViewer = "auth != null && auth.token.email_verified == true && root.child('dashboardViewers').child(auth.token.email.toLowerCase().replace('.', ',')).val() == true";
  const READER_OR_VIEWER = `(${isReader}) || (${isViewer})`;

  it('is byte-identical to the rules published on 2026-12-12 (what is live)', () => {
    expect(CURRENT).toBe(PUBLISHED_1212);
  });

  it('has the published top-level keys plus only the four new nodes, in place', () => {
    expect(Object.keys(cur)).toEqual(['rules']);
    expect(Object.keys(cur.rules).filter((k) => !NEW_NODES.includes(k))).toEqual(Object.keys(pub.rules));
    expect(Object.keys(cur.rules).filter((k) => NEW_NODES.includes(k))).toEqual(NEW_NODES);
  });

  it.each(['.read', '.write', 'dashboardReaders', 'modules', 'virle'])(
    'rules.%s is identical to the rules published on 2026-12-10', (key) => {
      expect(key in pub.rules).toBe(true);
      expect(JSON.stringify(cur.rules[key])).toBe(JSON.stringify(pub.rules[key]));
    },
  );

  it.each(FLAG_NODES)('rules.%s is identical to 2026-12-10 once the new `reason` child is taken out', (key) => {
    expect(JSON.stringify(withoutReason(cur.rules[key]))).toBe(JSON.stringify(pub.rules[key]));
    expect(JSON.stringify(cur.rules[key])).not.toBe(JSON.stringify(pub.rules[key]));
  });

  it.each(['.read', '.write', 'dashboardReaders', 'modules', 'virle'])('rules.%s is still identical to the 2026-12-04 rules', (key) => {
    expect(JSON.stringify(cur.rules[key])).toBe(JSON.stringify(pub1204.rules[key]));
  });

  it('the 2026-12-10 baseline is the 2026-12-04 file plus the two flag nodes', () => {
    expect(Object.keys(pub.rules).filter((k) => !FLAG_NODES.includes(k))).toEqual(Object.keys(pub1204.rules));
  });

  it('is byte-identical to the status base (base-2026-12-11) once dashboard/, dashboardViewers/ and the two `reason` lines are cut out', () => {
    const lines = CURRENT.split('\n');
    const start = lines.indexOf('    "dashboard": {');
    const end = lines.indexOf('    "modules": {');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(Object.keys(JSON.parse(`{${lines.slice(start, end).join('\n').replace(/,\s*$/, '')}}`))).toEqual(['dashboard', 'dashboardViewers']);
    const kept = [...lines.slice(0, start), ...lines.slice(end)].filter((l) => !l.trimStart().startsWith('"reason":'));
    expect(kept.length).toBe(lines.length - (end - start) - 2);
    expect(kept.join('\n')).toBe(BASE);
  });

  it('is byte-identical to main\'s rules (base-2026-12-11-wp4) once the D5 viewer additions are cut out', () => {
    const lines = CURRENT.split('\n');
    // dashboard/summary + dashboard/summaryHistory: right after dashboard/.read, before notes.
    const s0 = lines.indexOf('      "summary": {');
    const s1 = lines.indexOf('      "notes": {');
    // dashboardViewers: right after dashboard/, before modules.
    const v0 = lines.indexOf('    "dashboardViewers": {');
    const v1 = lines.indexOf('    "modules": {');
    expect(0 < s0 && s0 < s1 && s1 < v0 && v0 < v1).toBe(true);
    expect(lines[s0 - 1]).toBe(`      ".read": "${isReader}",`);
    expect(Object.keys(JSON.parse(`{${lines.slice(s0, s1).join('\n').replace(/,\s*$/, '')}}`))).toEqual(['summary', 'summaryHistory']);
    expect(Object.keys(JSON.parse(`{${lines.slice(v0, v1).join('\n').replace(/,\s*$/, '')}}`))).toEqual(['dashboardViewers']);
    const kept = [...lines.slice(0, s0), ...lines.slice(s1, v0), ...lines.slice(v1)];
    expect(kept.join('\n')).toBe(BASE_WP4);
  });

  it('every node of main\'s rules is unchanged (deep-equal), dashboard/ only gains summary + summaryHistory', () => {
    const base = JSON.parse(BASE_WP4) as Rules;
    expect(Object.keys(cur.rules).filter((k) => k !== 'dashboardViewers')).toEqual(Object.keys(base.rules));
    for (const k of Object.keys(base.rules)) {
      if (k === 'dashboard') continue;
      expect(JSON.stringify(cur.rules[k])).toBe(JSON.stringify(base.rules[k]));
    }
    const { summary: _s, summaryHistory: _h, ...rest } = cur.rules.dashboard as Node;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(base.rules.dashboard));
  });

  it('the base is byte-identical to the 2026-12-10 file once the two status nodes are cut out', () => {
    const lines = BASE.split('\n');
    const start = lines.indexOf('    "dashboardStatus": {');
    const end = lines.indexOf('    "modules": {');
    expect(Object.keys(JSON.parse(`{${lines.slice(start, end).join('\n').replace(/,\s*$/, '')}}`))).toEqual(['dashboardStatus', 'dashboardStatusHistory']);
    expect([...lines.slice(0, start), ...lines.slice(end)].join('\n')).toBe(PUBLISHED);
  });

  it('the status nodes are identical to the base (owned by the status override work)', () => {
    const base = JSON.parse(BASE) as Rules;
    for (const k of ['dashboardStatus', 'dashboardStatusHistory']) expect(JSON.stringify(cur.rules[k])).toBe(JSON.stringify(base.rules[k]));
  });

  it('is byte-identical to the 2026-12-10 file once the new nodes and the two `reason` lines are cut out', () => {
    const lines = CURRENT.split('\n');
    const start = lines.indexOf('    "dashboardStatus": {');
    const end = lines.indexOf('    "modules": {');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const cut = lines.slice(start, end).join('\n');
    // The cut-out text is exactly the three new nodes and nothing else.
    expect(Object.keys(JSON.parse(`{${cut.replace(/,\s*$/, '')}}`))).toEqual(NEW_NODES);
    const kept = [...lines.slice(0, start), ...lines.slice(end)];
    // The `reason` lines: exactly two, one per flag node, each followed by the unchanged "$other" line.
    const reasonLines = kept.map((l, i) => [l, i] as const).filter(([l]) => l.trimStart().startsWith('"reason":'));
    expect(reasonLines.map(([l]) => l.trim())).toEqual([`"reason": ${REASON_RULE},`, `"reason": ${REASON_RULE},`]);
    for (const [, i] of reasonLines) expect(kept[i + 1].trim()).toBe('"$other": { ".validate": false }');
    expect(kept.filter((l) => !l.trimStart().startsWith('"reason":')).join('\n')).toBe(PUBLISHED);
  });

  it('`reason` is the same optional enum in the flag and its history, and needs devTrial: true', () => {
    const flag = (cur.rules.dashboardFlags as Record<string, Node>).$runId;
    const hist = (cur.rules.dashboardFlagHistory as Record<string, Record<string, Node>>).$runId.$entryId;
    expect(flag.reason).toEqual(JSON.parse(REASON_RULE));
    expect(hist.reason).toEqual(flag.reason);
    // Optional: the required children are unchanged.
    expect(flag['.validate']).toMatch(/^newData\.hasChildren\(\['devTrial', 'by', 'atMs'\]\)/);
  });

  it('status writes require a reader, an existing run and non-null data; history is write-once', () => {
    const status = cur.rules.dashboardStatus as Record<string, Node>;
    const hist = cur.rules.dashboardStatusHistory as Record<string, Record<string, Node>>;
    const runExists = "root.child('virle').child('runs').child($runId).exists()";
    expect(status['.read']).toBe(isReader);
    expect(hist['.read']).toBe(isReader);
    expect(status.$runId['.write']).toBe(`${isReader} && newData.exists() && ${runExists}`);
    expect(hist.$runId.$entryId['.write']).toBe(`${isReader} && !data.exists() && newData.exists() && ${runExists}`);
    const { '.write': _w, ...statusValidate } = status.$runId;
    const { '.write': _h, ...histValidate } = hist.$runId.$entryId;
    expect(histValidate).toEqual(statusValidate);
    // Overall session status only: there is no modules child, so $other denies any modules key.
    expect(Object.keys(statusValidate)).toEqual(['.validate', 'status', 'by', 'atMs', 'note', 'cleared', '$other']);
    expect(statusValidate.$other).toEqual({ '.validate': false });
    // Same author / time / note checks as the flag record.
    const flag = (pub.rules.dashboardFlags as Record<string, Node>).$runId;
    for (const k of ['by', 'atMs', 'note', '$other']) expect(statusValidate[k]).toEqual(flag[k]);
    expect(statusValidate['.validate']).toContain(
      "((newData.child('cleared').val() == true && !newData.hasChild('status')) || (newData.child('cleared').val() != true && newData.hasChild('status')))",
    );
    expect(JSON.stringify(status)).not.toContain('modules');
    expect(JSON.stringify(hist)).not.toContain('modules');
  });

  describe('dashboard/', () => {
    const dash = cur.rules.dashboard as Record<string, Node>;
    const flag = (pub.rules.dashboardFlags as Record<string, Node>).$runId;
    const writes = rulesOf(dash, '.write');

    it('is read by readers (the virle/.read expression); only summary + summaryHistory add a .read, for readers or viewers', () => {
      expect(Object.keys(dash)).toEqual(DASHBOARD_CHILDREN);
      expect(dash['.read']).toBe(isReader);
      expect(rulesOf(dash, '.read')).toEqual([['', isReader], ['/summary', READER_OR_VIEWER], ['/summaryHistory', READER_OR_VIEWER]]);
    });

    it('grants writes only on the record level (never on dashboard/ or a whole feature node), always to a reader, never a delete', () => {
      expect(writes.map(([p]) => p)).toEqual([
        '/summary/latest', '/summaryHistory/$entryId', '/notes/$runId/$noteId', '/frozen/$id', '/surveys/$datasetId', '/surveyActive/$instrument', '/surveyActiveHistory/$instrument/$entryId',
      ]);
      for (const [, w] of writes) {
        expect(w.startsWith(`${isReader} && `)).toBe(true);
        expect(w).toContain('newData.exists()');
      }
    });

    it('everything but the active-survey pointer and the latest summary is write-once', () => {
      for (const [p, w] of writes) expect(w.includes('!data.exists()')).toBe(p !== '/surveyActive/$instrument' && p !== '/summary/latest');
    });

    it('a note needs an existing run, like a flag', () => {
      expect(writes.find(([p]) => p === '/notes/$runId/$noteId')?.[1]).toBe(`${isReader} && !data.exists() && newData.exists() && root.child('virle').child('runs').child($runId).exists()`);
    });

    it('every record checks the author and server time like the flag record and refuses unknown keys', () => {
      const records: Node[] = [
        (dash.summary as Record<string, Node>).latest,
        (dash.summaryHistory as Record<string, Node>).$entryId,
        (dash.notes as Record<string, Record<string, Node>>).$runId.$noteId,
        (dash.frozen as Record<string, Node>).$id,
        (dash.surveys as Record<string, Node>).$datasetId,
        (dash.surveyActive as Record<string, Node>).$instrument,
        (dash.surveyActiveHistory as Record<string, Record<string, Node>>).$instrument.$entryId,
      ];
      for (const r of records) {
        expect(r.by).toEqual(flag.by);
        expect(r.atMs).toEqual(flag.atMs);
        expect(r.$other).toEqual({ '.validate': false });
        expect(r['.validate']).toContain("newData.child('by').val() == auth.token.email && newData.child('atMs').val() == now");
      }
    });

    it('limits: note text ≤ 1000, frozen CSV ≤ 2,000,000 characters, ≤ 60 survey columns (c00–c59), cells ≤ 40 characters', () => {
      const note = (dash.notes as Record<string, Record<string, Node>>).$runId.$noteId;
      expect(JSON.stringify(note.text)).toContain('newData.val().length <= 1000');
      const frozen = (dash.frozen as Record<string, Node>).$id;
      expect(JSON.stringify(frozen.analysisCsv)).toContain('newData.val().length <= 2000000');
      const ds = (dash.surveys as Record<string, Node>).$datasetId;
      expect(JSON.stringify(ds.columns)).toContain('$key.matches(/^c[0-5][0-9]$/)');
      expect(JSON.stringify(ds.rows)).toContain('newData.val().length <= 40');
    });

    it('the active pointer and its history share one shape', () => {
      const active = (dash.surveyActive as Record<string, Node>).$instrument;
      const hist = (dash.surveyActiveHistory as Record<string, Record<string, Node>>).$instrument.$entryId;
      const { '.write': _a, '.validate': va, ...restA } = active;
      const { '.write': _b, '.validate': vb, ...restB } = hist;
      expect(restB).toEqual(restA);
      expect(String(vb)).toBe(`$entryId.matches(/^[-A-Za-z0-9_]{20}$/) && ${String(va).replace("newData.parent().parent().child('surveys')", "newData.parent().parent().parent().child('surveys')")}`);
    });
  });

  describe('D5 viewers', () => {
    const dash = cur.rules.dashboard as Record<string, Node>;
    const latest = (dash.summary as Record<string, Node>).latest;
    const hist = (dash.summaryHistory as Record<string, Node>).$entryId;

    it('isViewer is isReader with dashboardViewers in place of dashboardReaders', () => {
      expect(isViewer).toBe(isReader.replace("root.child('dashboardReaders')", "root.child('dashboardViewers')"));
      expect(isViewer).not.toBe(isReader);
    });

    it('dashboardViewers/ is console-only: no writes, and a signed-in user reads only their own entry', () => {
      expect(cur.rules.dashboardViewers).toEqual({
        '.write': false,
        $email: { '.read': "auth != null && auth.token.email_verified == true && auth.token.email.toLowerCase().replace('.', ',') == $email" },
      });
    });

    it('a viewer can read nothing but dashboard/summary, dashboard/summaryHistory and their own dashboardViewers entry', () => {
      const reads = rulesOf(cur.rules, '.read');
      const viewerReads = reads.filter(([, r]) => r.includes('dashboardViewers'));
      expect(viewerReads).toEqual([['/dashboard/summary', READER_OR_VIEWER], ['/dashboard/summaryHistory', READER_OR_VIEWER]]);
      // virle/, the flag, status and other dashboard/ nodes keep exactly the reader expression.
      for (const path of ['/virle', '/dashboardFlags', '/dashboardFlagHistory', '/dashboardStatus', '/dashboardStatusHistory', '/dashboard']) {
        expect(reads.find(([p]) => p === path)?.[1]).toBe(isReader);
      }
      // Every other read: false (root, reader list), the headset counters (true), the reader expression, the own viewer entry.
      const other = Object.fromEntries(reads.filter(([, r]) => r !== isReader && !r.includes('dashboardViewers')).map(([p, r]) => [p, r]));
      expect(other).toEqual({
        '': 'false', '/dashboardReaders': 'false', '/modules/$module/userCounter': 'true', '/virle/userCounter': 'true',
        '/dashboardViewers/$email': "auth != null && auth.token.email_verified == true && auth.token.email.toLowerCase().replace('.', ',') == $email",
      });
    });

    it('no write anywhere mentions viewers: a viewer writes nothing', () => {
      for (const [, w] of rulesOf(cur.rules, '.write')) expect(w).not.toContain('dashboardViewers');
    });

    it('the summary: latest is replaced by a reader (never deleted), history is write-once with a push id, one shape, ≤ 200,000 characters', () => {
      expect(latest['.write']).toBe(`${isReader} && newData.exists()`);
      expect(hist['.write']).toBe(`${isReader} && !data.exists() && newData.exists()`);
      const { '.write': _a, '.validate': va, ...restA } = latest;
      const { '.write': _b, '.validate': vb, ...restB } = hist;
      expect(restB).toEqual(restA);
      expect(String(vb)).toBe(`$entryId.matches(/^[-A-Za-z0-9_]{20}$/) && ${String(va)}`);
      expect(Object.keys(restA)).toEqual(['by', 'atMs', 'dashboardVersion', 'rulesVersion', 'schema', 'json', '$other']);
      expect(JSON.stringify(restA.json)).toContain('newData.val().length <= 200000');
      expect(restA.schema).toEqual({ '.validate': 'newData.isNumber() && newData.val() == 1' });
      // Nothing at dashboard/summary itself is writable: a reader cannot replace or delete the whole node.
      expect(Object.keys(dash.summary as Node)).toEqual(['.read', 'latest']);
      expect(Object.keys(dash.summaryHistory as Node)).toEqual(['.read', '$entryId']);
    });
  });
});
