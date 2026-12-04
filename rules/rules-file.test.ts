// database.rules.json = the rules published on 2026-12-04 (rules/published-2026-12-04.rules.json, PLAN.md §6.2)
// plus exactly two new nodes, dashboardFlags and dashboardFlagHistory (PLAN.md §12.4). Every existing rule — root,
// dashboardReaders, modules, virle — must stay byte-identical, so headsets behave exactly as before.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(resolve(import.meta.dirname, name), 'utf8').replace(/\r\n/g, '\n');
const CURRENT = read('../database.rules.json');
const PUBLISHED = read('published-2026-12-04.rules.json');
const NEW_NODES = ['dashboardFlags', 'dashboardFlagHistory'];

type Rules = { rules: Record<string, unknown> };

describe('database.rules.json', () => {
  const cur = JSON.parse(CURRENT) as Rules;
  const pub = JSON.parse(PUBLISHED) as Rules;

  it('has the published top-level keys plus only the two flag nodes', () => {
    expect(Object.keys(cur)).toEqual(['rules']);
    expect(Object.keys(cur.rules).filter((k) => !NEW_NODES.includes(k))).toEqual(Object.keys(pub.rules));
    expect(Object.keys(cur.rules).filter((k) => NEW_NODES.includes(k))).toEqual(NEW_NODES);
  });

  it.each(['.read', '.write', 'dashboardReaders', 'modules', 'virle'])('rules.%s is identical to the published rules', (key) => {
    expect(key in pub.rules).toBe(true);
    expect(JSON.stringify(cur.rules[key])).toBe(JSON.stringify(pub.rules[key]));
  });

  it('is byte-identical to the published file once the two flag nodes are cut out', () => {
    const lines = CURRENT.split('\n');
    const start = lines.indexOf('    "dashboardFlags": {');
    const end = lines.indexOf('    "modules": {');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const cut = lines.slice(start, end).join('\n');
    // The cut-out text is exactly the two new nodes and nothing else.
    expect(Object.keys(JSON.parse(`{${cut.replace(/,\s*$/, '')}}`))).toEqual(NEW_NODES);
    expect([...lines.slice(0, start), ...lines.slice(end)].join('\n')).toBe(PUBLISHED);
  });

  it('flag writes require a reader, an existing run and non-null data; history is write-once', () => {
    const reader = pub.rules.virle as Record<string, string>;
    const isReader = reader['.read'];
    const flags = cur.rules.dashboardFlags as Record<string, Record<string, unknown>>;
    const hist = cur.rules.dashboardFlagHistory as Record<string, Record<string, Record<string, unknown>>>;
    const runExists = "root.child('virle').child('runs').child($runId).exists()";
    expect(flags['.read']).toBe(isReader);
    expect(hist['.read']).toBe(isReader);
    expect(flags.$runId['.write']).toBe(`${isReader} && newData.exists() && ${runExists}`);
    expect(hist.$runId.$entryId['.write']).toBe(`${isReader} && !data.exists() && newData.exists() && ${runExists}`);
    const { '.write': _w, ...flagValidate } = flags.$runId;
    const { '.write': _h, ...histValidate } = hist.$runId.$entryId;
    expect(histValidate).toEqual(flagValidate);
    expect(flagValidate.$other).toEqual({ '.validate': false });
  });
});
