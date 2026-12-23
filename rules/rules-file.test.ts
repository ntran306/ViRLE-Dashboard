// database.rules.json = the rules published on 2026-12-22: the 2026-12-20 rules plus virleTutor (last describe). The rest
// of this comment is how the 2026-12-20 file was built:
// the 2026-12-20 file = the rules the user published on 2026-12-12 (rules/published-2026-12-12.rules.json, what is
// live) plus two unpublished batches, published together in one paste:
//   1. the custom labels (PLAN.md §14), four new children of dashboard/ inserted between notes and frozen (labelDefs,
//      labelDefHistory, sessionLabels, sessionLabelHistory); rules/base-2026-12-17-labels.rules.json is main's file
//      with them (LABELS_BASE below);
//   2. schemaVersion 3 (PLAN.md §15, §15.3): four new top-level nodes inserted before modules (dashboardAdmins,
//      publicConfig, virleEvents, virleParticipants) and two new children of dashboard/ inserted before frozen
//      (idBatches, m4QuestionsHistory). The last describe checks that: cut the two blocks out and the file is
//      byte-identical to LABELS_BASE, and every other node is deep-equal to it.
// The second describe documents how the 12-12 baseline (LIVE below) was built from the earlier published rules:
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
/** Published by hand on 2026-12-20 (labels + schemaVersion 3 in one paste), replaced on 2026-12-22. */
const PUBLISHED_1220 = read('published-2026-12-20.rules.json');
/** main's rules before schemaVersion 3: the 12-12 rules + the custom labels block. */
const LABELS_BASE = read('base-2026-12-17-labels.rules.json');
const PUBLISHED_1212 = read('published-2026-12-12.rules.json');
/** What is live: the old checks below describe this file (database.rules.json before the labels block). */
const LIVE = PUBLISHED_1212;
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

describe('the 2026-12-12 baseline (how it was built)', () => {
  const cur = JSON.parse(LIVE) as Rules;
  const pub = JSON.parse(PUBLISHED) as Rules;
  const pub1204 = JSON.parse(PUBLISHED_1204) as Rules;
  const isReader = (pub.rules.virle as Record<string, string>)['.read'];
  const isViewer = "auth != null && auth.token.email_verified == true && root.child('dashboardViewers').child(auth.token.email.toLowerCase().replace('.', ',')).val() == true";
  const READER_OR_VIEWER = `(${isReader}) || (${isViewer})`;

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
    const lines = LIVE.split('\n');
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
    const lines = LIVE.split('\n');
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
    const lines = LIVE.split('\n');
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

// ---- Custom labels (PLAN.md §14): LABELS_BASE = LIVE + one inserted block ------------------------------------------

const LABEL_NODES = ['labelDefs', 'labelDefHistory', 'sessionLabels', 'sessionLabelHistory'];
const LABEL_COLORS = ['slate', 'blue', 'teal', 'green', 'amber', 'orange', 'red', 'purple'];
const PUSH = '/^[-A-Za-z0-9_]{20}$/';

describe('the labels base (base-2026-12-17-labels) = the 2026-12-12 rules + the custom labels block', () => {
  const cur = JSON.parse(LABELS_BASE) as Rules;
  const live = JSON.parse(LIVE) as Rules;
  const isReader = (live.rules.virle as Record<string, string>)['.read'];
  const lines = LABELS_BASE.split('\n');
  const start = lines.indexOf('      "labelDefs": {');
  const end = lines.indexOf('      "frozen": {');
  const dash = cur.rules.dashboard as Record<string, Node>;
  const defs = (dash.labelDefs as Record<string, Node>).$labelId;
  const defHist = (dash.labelDefHistory as Record<string, Record<string, Node>>).$labelId.$entryId;
  const assign = (dash.sessionLabels as Record<string, Record<string, Node>>).$runId.$labelId;
  const assignHist = (dash.sessionLabelHistory as Record<string, Record<string, Node>>).$runId.$entryId;
  const runExists = "root.child('virle').child('runs').child($runId).exists()";
  const author = "newData.child('by').val() == auth.token.email && newData.child('atMs').val() == now";
  const flag = (live.rules.dashboardFlags as Record<string, Node>).$runId;

  it('cutting out the block (right after dashboard/notes, before frozen) gives the 2026-12-12 file byte for byte', () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(lines[start - 1]).toBe('      },');
    expect(Object.keys(JSON.parse(`{${lines.slice(start, end).join('\n').replace(/,\s*$/, '')}}`))).toEqual(LABEL_NODES);
    expect([...lines.slice(0, start), ...lines.slice(end)].join('\n')).toBe(LIVE);
  });

  it('a pure addition of 55 lines: nothing of the live file is edited', () => {
    expect(lines.length - LIVE.split('\n').length).toBe(55);
    expect(end - start).toBe(55);
  });

  it('every top-level node is deep-equal to the live one; dashboard/ only gains the four label children', () => {
    expect(Object.keys(cur.rules)).toEqual(Object.keys(live.rules));
    for (const k of Object.keys(live.rules)) {
      if (k !== 'dashboard') expect(JSON.stringify(cur.rules[k])).toBe(JSON.stringify(live.rules[k]));
    }
    const liveDash = live.rules.dashboard as Node;
    const rest = Object.fromEntries(Object.entries(dash).filter(([k]) => !LABEL_NODES.includes(k)));
    expect(JSON.stringify(rest)).toBe(JSON.stringify(liveDash));
    expect(Object.keys(dash)).toEqual(['.read', 'summary', 'summaryHistory', 'notes', ...LABEL_NODES, 'frozen', 'surveys', 'surveyActive', 'surveyActiveHistory']);
  });

  it('labels are read through dashboard/.read only (readers); no .read of their own, nothing a viewer can reach', () => {
    for (const k of LABEL_NODES) {
      expect(rulesOf(dash[k], '.read')).toEqual([]);
      expect(JSON.stringify(dash[k])).not.toContain('dashboardViewers');
    }
    expect(dash['.read']).toBe(isReader);
  });

  it('writes only on the record level, always a reader, never a delete; history is write-once', () => {
    const writes = LABEL_NODES.flatMap((k) => rulesOf(dash[k], '.write').map(([p, w]) => [`/${k}${p}`, w] as const));
    expect(writes.map(([p]) => p)).toEqual(['/labelDefs/$labelId', '/labelDefHistory/$labelId/$entryId', '/sessionLabels/$runId/$labelId', '/sessionLabelHistory/$runId/$entryId']);
    for (const [p, w] of writes) {
      expect(w.startsWith(`${isReader} && `)).toBe(true);
      expect(w).toContain('newData.exists()');
      expect(w.includes('!data.exists()')).toBe(p.includes('History'));
    }
  });

  it('a def: push-id key, the required fields, 1–40 character name without outer spaces, the 8-colour enum, description ≤ 200', () => {
    expect(defs['.write']).toBe(`${isReader} && newData.exists()`);
    expect(defs['.validate']).toBe(`$labelId.matches(${PUSH}) && newData.hasChildren(['name', 'color', 'archived', 'by', 'atMs']) && ${author}`);
    expect(Object.keys(defs)).toEqual(['.write', '.validate', 'name', 'color', 'description', 'archived', 'by', 'atMs', '$other']);
    expect(JSON.stringify(defs.name)).toContain('newData.val().length >= 1 && newData.val().length <= 40');
    expect(defs.color).toEqual({ '.validate': `newData.isString() && (${LABEL_COLORS.map((c) => `newData.val() == '${c}'`).join(' || ')})` });
    expect(defs.description).toEqual({ '.validate': 'newData.isString() && newData.val().length <= 200' });
    expect(defs.archived).toEqual({ '.validate': 'newData.isBoolean()' });
  });

  it('the def history has the def\'s shape, needs the def to exist after the write, and is write-once', () => {
    const { '.write': w0, '.validate': v0, ...a } = defs;
    const { '.write': w1, '.validate': v1, ...b } = defHist;
    expect(b).toEqual(a);
    expect(String(v1)).toBe(String(v0).replace('$labelId.matches', '$entryId.matches'));
    expect(w1).toBe(`${String(w0).replace(' && newData.exists()', '')} && !data.exists() && newData.exists() && newData.parent().parent().parent().child('labelDefs').child($labelId).exists()`);
  });

  it('an assignment needs an existing run AND an existing label def; on / by / atMs / note ≤ 200 only', () => {
    expect(assign['.write']).toBe(`${isReader} && newData.exists() && ${runExists} && root.child('dashboard').child('labelDefs').child($labelId).exists()`);
    expect(assign['.validate']).toBe(`newData.hasChildren(['on', 'by', 'atMs']) && ${author}`);
    expect(Object.keys(assign)).toEqual(['.write', '.validate', 'on', 'by', 'atMs', 'note', '$other']);
    expect(assign.on).toEqual({ '.validate': 'newData.isBoolean()' });
  });

  it('the assignment history adds labelId (a push id of an existing def), needs the run, and is write-once', () => {
    expect(assignHist['.write']).toBe(`${isReader} && !data.exists() && newData.exists() && ${runExists}`);
    expect(assignHist['.validate']).toBe(`$entryId.matches(${PUSH}) && newData.hasChildren(['labelId', 'on', 'by', 'atMs']) && ${author} && newData.child('labelId').isString() && newData.child('labelId').val().matches(${PUSH}) && root.child('dashboard').child('labelDefs').child(newData.child('labelId').val()).exists()`);
    const { '.write': _w, '.validate': _v, labelId, ...rest } = assignHist;
    const { '.write': _w2, '.validate': _v2, ...assignRest } = assign;
    expect(rest).toEqual(assignRest);
    expect(labelId).toEqual({ '.validate': `newData.isString() && newData.val().matches(${PUSH})` });
  });

  it('every label record checks the author and server time like the flag record and refuses unknown keys', () => {
    for (const r of [defs, defHist, assign, assignHist]) {
      expect(r.by).toEqual(flag.by);
      expect(r.atMs).toEqual(flag.atMs);
      expect(r.$other).toEqual({ '.validate': false });
    }
    expect(assign.note).toEqual(flag.note);
    expect(assignHist.note).toEqual(flag.note);
  });

  it('no label rule mentions virle/ except the run-exists check, and none writes outside dashboard/', () => {
    const text = lines.slice(start, end).join('\n');
    expect(text.match(/virle/g)?.length).toBe(2);
    expect(text.match(/root\.child\('virle'\)\.child\('runs'\)\.child\(\$runId\)\.exists\(\)/g)?.length).toBe(2);
  });
});

// ---- schemaVersion 3 (PLAN.md §15, §15.3): database.rules.json = LABELS_BASE + two inserted blocks ----------------
// Published 2026-12-20 (rules/published-2026-12-20.rules.json, the live baseline from then on; 12-12 kept as history).

describe('the 2026-12-20 publish', () => {
  it('the published file is byte-identical to the v3 candidate', () => {
    expect(read('v3-candidate.rules.json')).toBe(PUBLISHED_1220);
  });
});

const V3_TOP = ['dashboardAdmins', 'publicConfig', 'virleEvents', 'virleParticipants'];
const V3_DASH = ['idBatches', 'm4QuestionsHistory'];
const V3_EVENTS = ['run_start', 'login', 'scene_enter', 'scene_exit', 'answer', 'task', 'task_error', 'm4_branch', 'heartbeat',
  'app_pause', 'app_resume', 'focus_lost', 'focus_gained', 'headset_off', 'headset_on', 'app_quit', 'run_end',
  'session_flag', 'tutor_question', 'tutor_rating', 'tutor_hint', 'tutor_link'];
const V3_CODES = ['wrong_spot', 'wrong_choice', 'wrong_touch', 'wrong_order', 'dropped'];
const WRITE_ONCE = '!data.exists() && newData.exists()';

describe('the 2026-12-20 rules = the labels base + the schemaVersion 3 blocks', () => {
  const cur = JSON.parse(PUBLISHED_1220) as Rules;
  const base = JSON.parse(LABELS_BASE) as Rules;
  const isReader = (base.rules.virle as Record<string, string>)['.read'];
  const isAdmin = isReader.replace("root.child('dashboardReaders')", "root.child('dashboardAdmins')");
  const author = "newData.child('by').val() == auth.token.email && newData.child('atMs').val() == now";
  const lines = PUBLISHED_1220.split('\n');
  const dStart = lines.indexOf('      "idBatches": {');
  const dEnd = lines.indexOf('      "frozen": {');
  const tStart = lines.indexOf('    "dashboardAdmins": {');
  const tEnd = lines.indexOf('    "modules": {');
  const dash = cur.rules.dashboard as Record<string, Node>;
  const events = (cur.rules.virleEvents as Record<string, Record<string, Node>>).$runId.$seq;
  const index = ((cur.rules.virleParticipants as Record<string, Record<string, Node>>).$pid.runs as Record<string, Node>).$runId;
  const cfg = (cur.rules.publicConfig as Record<string, Node>).m4Questions;
  const batches = (dash.idBatches as Record<string, Node>).$batchId;
  const hist = (dash.m4QuestionsHistory as Record<string, Node>).$entryId;

  it('cutting out the two blocks (dashboard/ before frozen, top level before modules) gives the labels base byte for byte', () => {
    expect(isAdmin).not.toBe(isReader);
    expect(0 < dStart && dStart < dEnd && dEnd < tStart && tStart < tEnd).toBe(true);
    expect(lines[dStart - 1]).toBe('      },');
    expect(lines[tStart - 1]).toBe('    },');
    expect(Object.keys(JSON.parse(`{${lines.slice(dStart, dEnd).join('\n').replace(/,\s*$/, '')}}`))).toEqual(V3_DASH);
    expect(Object.keys(JSON.parse(`{${lines.slice(tStart, tEnd).join('\n').replace(/,\s*$/, '')}}`))).toEqual(V3_TOP);
    expect([...lines.slice(0, dStart), ...lines.slice(dEnd, tStart), ...lines.slice(tEnd)].join('\n')).toBe(LABELS_BASE);
  });

  it('a pure addition of 127 lines: nothing of the labels base (or of the live 12-12 file) is edited', () => {
    expect(lines.length - LABELS_BASE.split('\n').length).toBe(127);
    expect(dEnd - dStart + (tEnd - tStart)).toBe(127);
  });

  it('every node of the labels base is deep-equal; the new nodes sit in place', () => {
    const baseKeys = Object.keys(base.rules);
    expect(Object.keys(cur.rules)).toEqual([...baseKeys.slice(0, baseKeys.indexOf('modules')), ...V3_TOP, 'modules', 'virle']);
    for (const k of baseKeys) if (k !== 'dashboard') expect(JSON.stringify(cur.rules[k])).toBe(JSON.stringify(base.rules[k]));
    const rest = Object.fromEntries(Object.entries(dash).filter(([k]) => !V3_DASH.includes(k)));
    expect(JSON.stringify(rest)).toBe(JSON.stringify(base.rules.dashboard));
    const baseDash = Object.keys(base.rules.dashboard as Node);
    expect(Object.keys(dash)).toEqual([...baseDash.slice(0, baseDash.indexOf('frozen')), ...V3_DASH, ...baseDash.slice(baseDash.indexOf('frozen'))]);
  });

  it('virleEvents and virleParticipants: read by readers only; one unauthenticated write-once rule each, at the record', () => {
    for (const k of ['virleEvents', 'virleParticipants']) expect(rulesOf(cur.rules[k], '.read')).toEqual([['', isReader]]);
    expect(rulesOf(cur.rules.virleEvents, '.write')).toEqual([['/$runId/$seq', WRITE_ONCE]]);
    expect(rulesOf(cur.rules.virleParticipants, '.write')).toEqual([['/$pid/runs/$runId', WRITE_ONCE]]);
  });

  it('an event: 6-digit key, seq == key, runId == key, schemaVersion 3, the 22-name list, task_error codes from the 5', () => {
    expect(String(events['.validate'])).toContain('$seq.matches(/^[0-9]{6}$/)');
    expect(JSON.stringify(events.seq)).toContain(".endsWith($seq)");
    expect(events.runId).toEqual({ '.validate': 'newData.isString() && newData.val() == $runId' });
    expect(events.schemaVersion).toEqual({ '.validate': 'newData.isNumber() && newData.val() == 3' });
    expect(events.event).toEqual({ '.validate': `newData.isString() && (${V3_EVENTS.map((e) => `newData.val() == '${e}'`).join(' || ')})` });
    expect(JSON.stringify((events.data as Node).code)).toContain(`(${V3_CODES.map((c) => `newData.val() == '${c}'`).join(' || ')})`);
    // No closed key list (a new envelope field must not drop events): unknown keys are bounded scalars instead.
    expect(events.$other).toEqual({ '.validate': '!newData.hasChildren() && (!newData.isString() || newData.val().length <= 200)' });
  });

  it('an index entry: 6-digit participant key, runId == key, the nine §10.3 fields only, schemaVersion 3', () => {
    expect(String(index['.validate'])).toContain('$pid.matches(/^[0-9]{6}$/)');
    expect(Object.keys(index)).toEqual(['.write', '.validate', 'runId', 'startedAtMs', 'startedUtc', 'resumeOf', 'devTrial', 'build', 'headsetId', 'site', 'schemaVersion', '$other']);
    expect(index.$other).toEqual({ '.validate': false });
  });

  it('publicConfig: only m4Questions; read by anyone; written by an admin while not locked; version = old + 1', () => {
    expect(Object.keys(cur.rules.publicConfig as Node)).toEqual(['m4Questions']);
    expect(cfg['.read']).toBe(true);
    expect(cfg['.write']).toBe(`${isAdmin} && data.child('locked').val() != true && newData.exists()`);
    expect(String(cfg['.validate'])).toContain("newData.child('version').val() == data.child('version').val() + 1");
    expect(Object.keys(cfg)).toEqual(['.read', '.write', '.validate', 'version', 'updatedAtMs', 'locked', 'questions', '$other']);
  });

  it('the question set is validated the same way in publicConfig and in the history', () => {
    expect(hist.questions).toEqual(cfg.questions);
    expect(String((cfg.questions as Node)['.validate'])).toBe("newData.hasChildren(['pre1', 'pre2', 'pre3', 'post1', 'post2', 'post3'])");
  });

  it('dashboardAdmins is console-only like dashboardViewers (a signed-in user reads only their own key)', () => {
    expect(cur.rules.dashboardAdmins).toEqual(cur.rules.dashboardViewers);
  });

  it('the admin-only dashboard/ nodes: write-once by an admin, author + server time, closed keys, read via dashboard/.read', () => {
    for (const r of [batches, hist]) {
      expect(r['.write']).toBe(`${isAdmin} && ${WRITE_ONCE}`);
      expect(String(r['.validate'])).toContain(author);
      expect(r.$other).toEqual({ '.validate': false });
    }
    for (const k of V3_DASH) expect(rulesOf(dash[k], '.read')).toEqual([]);
    expect(Object.keys(batches)).toEqual(['.write', '.validate', 'site', 'fromSerial', 'toSerial', 'count', 'by', 'atMs', '$other']);
  });

});

// ---- virleTutor: database.rules.json = the 2026-12-20 rules + one top-level block ----------------------------------
// Published 2026-12-22 (rules/published-2026-12-22.rules.json, the baseline from then on; 12-20 kept as history).

describe('database.rules.json = the 2026-12-20 rules + virleTutor', () => {
  const cur = JSON.parse(CURRENT) as Rules;
  const live = JSON.parse(PUBLISHED_1220) as Rules;
  const isReader = (live.rules.virle as Record<string, string>)['.read'];
  const lines = CURRENT.split('\n');
  const from = lines.indexOf('    "virleTutor": {');
  const to = lines.indexOf('    "virleParticipants": {');

  it('is byte-identical to the file published on 2026-12-22', () => {
    expect(CURRENT).toBe(read('published-2026-12-22.rules.json'));
  });

  it('cutting the block out gives the 2026-12-20 file byte for byte', () => {
    expect(0 < from && from < to).toBe(true);
    expect(Object.keys(JSON.parse(`{${lines.slice(from, to).join('\n').replace(/,\s*$/, '')}}`))).toEqual(['virleTutor']);
    expect([...lines.slice(0, from), ...lines.slice(to)].join('\n')).toBe(PUBLISHED_1220);
  });

  it('every other node is deep-equal; read by readers only; one write-once rule, at the record; closed keys', () => {
    for (const k of Object.keys(live.rules)) expect(JSON.stringify(cur.rules[k])).toBe(JSON.stringify(live.rules[k]));
    expect(Object.keys(cur.rules).filter((k) => !(k in live.rules))).toEqual(['virleTutor']);
    expect(rulesOf(cur.rules.virleTutor, '.read')).toEqual([['', isReader]]);
    expect(rulesOf(cur.rules.virleTutor, '.write')).toEqual([['/$runId/$rowKey/$nKey', WRITE_ONCE]]);
    const rec = (cur.rules.virleTutor as Record<string, Record<string, Record<string, Node>>>).$runId.$rowKey.$nKey;
    expect(rec.$other).toEqual({ '.validate': false });
    expect((rec.sources as Record<string, Node>).$source.$other).toEqual({ '.validate': false });
  });
});
