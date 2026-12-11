// database.rules.json = the rules the user published on 2026-12-10 (rules/published-2026-12-10.rules.json: the
// 2026-12-04 baseline plus the flag nodes, PLAN.md §12) plus exactly two new nodes, dashboardStatus and
// dashboardStatusHistory (the status override). Every existing rule — root, dashboardReaders, dashboardFlags,
// dashboardFlagHistory, modules, virle — must stay byte-identical, so headsets and labels behave exactly as before.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(resolve(import.meta.dirname, name), 'utf8').replace(/\r\n/g, '\n');
const CURRENT = read('../database.rules.json');
const PUBLISHED = read('published-2026-12-10.rules.json');
const PUBLISHED_1204 = read('published-2026-12-04.rules.json');
const FLAG_NODES = ['dashboardFlags', 'dashboardFlagHistory'];
const NEW_NODES = ['dashboardStatus', 'dashboardStatusHistory'];

type Rules = { rules: Record<string, unknown> };
type Node = Record<string, unknown>;

describe('database.rules.json', () => {
  const cur = JSON.parse(CURRENT) as Rules;
  const pub = JSON.parse(PUBLISHED) as Rules;
  const pub1204 = JSON.parse(PUBLISHED_1204) as Rules;

  it('has the published top-level keys plus only the two status nodes, in place', () => {
    expect(Object.keys(cur)).toEqual(['rules']);
    expect(Object.keys(cur.rules).filter((k) => !NEW_NODES.includes(k))).toEqual(Object.keys(pub.rules));
    expect(Object.keys(cur.rules).filter((k) => NEW_NODES.includes(k))).toEqual(NEW_NODES);
  });

  it.each(['.read', '.write', 'dashboardReaders', 'dashboardFlags', 'dashboardFlagHistory', 'modules', 'virle'])(
    'rules.%s is identical to the rules published on 2026-12-10', (key) => {
      expect(key in pub.rules).toBe(true);
      expect(JSON.stringify(cur.rules[key])).toBe(JSON.stringify(pub.rules[key]));
    },
  );

  it.each(['.read', '.write', 'dashboardReaders', 'modules', 'virle'])('rules.%s is still identical to the 2026-12-04 rules', (key) => {
    expect(JSON.stringify(cur.rules[key])).toBe(JSON.stringify(pub1204.rules[key]));
  });

  it('the 2026-12-10 baseline is the 2026-12-04 file plus the two flag nodes', () => {
    expect(Object.keys(pub.rules).filter((k) => !FLAG_NODES.includes(k))).toEqual(Object.keys(pub1204.rules));
  });

  it('is byte-identical to the 2026-12-10 file once the two status nodes are cut out', () => {
    const lines = CURRENT.split('\n');
    const start = lines.indexOf('    "dashboardStatus": {');
    const end = lines.indexOf('    "modules": {');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const cut = lines.slice(start, end).join('\n');
    // The cut-out text is exactly the two new nodes and nothing else.
    expect(Object.keys(JSON.parse(`{${cut.replace(/,\s*$/, '')}}`))).toEqual(NEW_NODES);
    expect([...lines.slice(0, start), ...lines.slice(end)].join('\n')).toBe(PUBLISHED);
  });

  it('status writes require a reader, an existing run and non-null data; history is write-once', () => {
    const isReader = (pub.rules.virle as Record<string, string>)['.read'];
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
});
