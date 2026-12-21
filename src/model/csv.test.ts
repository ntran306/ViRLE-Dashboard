import { describe, expect, it } from 'vitest';
import { CASES_NOW, loadFixture } from '../test/fixtures.ts';
import { defaultConfig as config } from './config.ts';
import { buildCsvFiles, csvCell, csvRows, toCsv } from './csv.ts';
import type { StudyDecision } from './studyFilter.ts';
import { normalize } from './normalize.ts';

const cases = normalize(loadFixture('cases'), config, CASES_NOW).sessions;

describe('csv', () => {
  it('cells: RFC 4180 quoting, JSON for non-scalars, empty for null, formula guard', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(12.5)).toBe('12.5');
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell(false)).toBe('false');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
    expect(csvCell(['x'])).toBe('"[""x""]"');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
  });
  it('toCsv: header + CRLF rows', () => {
    expect(toCsv(['a', 'b'], [{ a: 1, b: 'x' }, { a: 2 }])).toBe('a,b\r\n1,x\r\n2,\r\n');
  });
  it('eight files with one row per record (cases.json)', () => {
    const rows = csvRows(cases);
    const visits = cases.flatMap((s) => s.sceneVisits);
    expect(rows['sessions.csv']).toHaveLength(10);
    expect(rows['module_visits.csv']).toHaveLength(cases.reduce((n, s) => n + Object.keys(s.modules).length, 0));
    expect(rows['scene_visits.csv']).toHaveLength(visits.length);
    expect(rows['answers.csv']).toHaveLength(visits.reduce((n, v) => n + v.answers.length, 0));
    expect(rows['tasks.csv']).toHaveLength(visits.reduce((n, v) => n + v.tasks.length, 0));
    expect(rows['metrics.csv']).toHaveLength(visits.reduce((n, v) => n + v.metrics.length, 0));
    const files = buildCsvFiles(cases);
    expect(Object.keys(files)).toEqual(['sessions.csv', 'module_visits.csv', 'scene_visits.csv', 'answers.csv', 'tasks.csv', 'metrics.csv', 'session_notes.csv', 'session_labels.csv']);
    for (const [name, text] of Object.entries(files)) {
      const lines = text.split('\r\n').filter((l) => l !== '');
      // no embedded newlines in cases.json values, so lines = header + rows
      expect(lines.length, name).toBe(rows[name as keyof typeof rows].length + 1);
    }
    expect(files['sessions.csv'].split('\r\n')[0]).toBe(
      'runId,participantId,environment,status,endReason,orphan,startedUtc,endedUtc,startedMs,endedMs,durationSec,pauseCount,pausedTotalSec,sceneVisits,lastScene,M0_state,M1_state,M2_state,M3_state,M4_state,recordedStatus,lastActivityUtc,m4Version,m4Branch,missingRows,devTrial,flaggedBy,flaggedAtUtc,statusOriginal,statusOverride,statusSetBy,statusSetAtUtc,endReasonLabel,lastHeartbeatUtc,notes,build,headsetId,personalization,llmAssistant,labels,schemaVersion,participantIdSource,headsetDevTrial,resumeOf,site,course,endRecordedBy,eventCount,m4QuestionsVersion,buildCode,devBuild,deviceModel');
    expect(files['module_visits.csv'].split('\r\n')[0]).toMatch(/,lastScene,m4Version,m4Branch$/);
    const c001 = cases.find((s) => s.runId.endsWith('c001'));
    expect(rows['sessions.csv'].find((r) => r.runId === c001?.runId)).toMatchObject({ recordedStatus: 'completed', m4Version: 'old', m4Branch: 'both', missingRows: 0 });
    expect(rows['module_visits.csv'].find((r) => r.runId === c001?.runId && r.module === 'M4')).toMatchObject({ m4Version: 'old', m4Branch: 'both' });
    expect(rows['module_visits.csv'].find((r) => r.runId === c001?.runId && r.module === 'M1')).not.toHaveProperty('m4Branch');
  });
  it('with a dashboard version, every file ends in a dashboard_version column (C5)', () => {
    const files = buildCsvFiles(cases, undefined, undefined, '0.3.0+abc1234 2026-12-11');
    for (const [name, text] of Object.entries(files)) {
      const lines = text.split('\r\n').filter((l) => l !== '');
      expect(lines[0], name).toMatch(/,dashboard_version$/);
      for (const l of lines.slice(1)) expect(l, name).toMatch(/,0\.3\.0\+abc1234 2026-12-11$/);
    }
    expect(csvRows(cases)['sessions.csv'].every((r) => r.build === '1.0' && r.headsetId === undefined)).toBe(true);
  });
  it('sessions.csv carries the label: devTrial in effect, flaggedBy / flaggedAtUtc only for manual flags', () => {
    const [s1, s2, s3] = cases;
    const study = (runId: string): StudyDecision =>
      runId === s1.runId ? { included: false, source: 'flag', reasons: ['flagged'], flag: { devTrial: true, by: 'jane@x.org', atMs: Date.UTC(2026, 11, 4, 10) } }
        : runId === s2.runId ? { included: false, source: 'auto', reasons: ['editor'] }
          : { included: true, source: 'auto', reasons: [] };
    const rows = csvRows([s1, s2, s3], study)['sessions.csv'];
    expect(rows.map((r) => [r.devTrial, r.flaggedBy, r.flaggedAtUtc])).toEqual([
      [true, 'jane@x.org', '2026-12-04T10:00:00.000Z'], [true, undefined, undefined], [false, undefined, undefined],
    ]);
    expect(csvRows([s1])['sessions.csv'][0].devTrial).toBe(false);
  });
  it('retries are JSON-encoded on the answer row', () => {
    const a = csvRows(cases)['answers.csv'].find((r) => r.questionId === 'm2_pre1_sensor_types' && r.attempts === 2);
    expect(csvCell(a?.retries)).toContain('""attempt"":1');
  });
});

describe('csv: end reason (B7) and researcher notes (D2)', () => {
  const [s1, s2] = cases;
  const note = (id: string, text: string, atMs: number) => ({ id, text, by: 'jane@x.org', atMs });
  it('sessions.csv has the end reason label for every session', () => {
    const rows = csvRows(cases, undefined, { nowMs: CASES_NOW })['sessions.csv'];
    expect(rows.every((r) => typeof r.endReasonLabel === 'string' && r.endReasonLabel !== '')).toBe(true);
    for (const r of rows) if (r.endReason === 'app_closed') expect(r.endReasonLabel).toBe('app closed');
  });
  it('notes: "; "-joined in sessions.csv, one row per note in session_notes.csv', () => {
    const notes = new Map([[s1.runId, [note('-Na', 'first note', Date.UTC(2026, 11, 3, 9)), note('-Nb', 'second, with comma', Date.UTC(2026, 11, 3, 10))]]]);
    const rows = csvRows([s1, s2], undefined, { notes });
    expect(rows['sessions.csv'].map((r) => r.notes)).toEqual(['first note; second, with comma', undefined]);
    expect(rows['session_notes.csv']).toEqual([
      { runId: s1.runId, participantId: s1.participantId, atUtc: '2026-12-03T09:00:00.000Z', by: 'jane@x.org', text: 'first note' },
      { runId: s1.runId, participantId: s1.participantId, atUtc: '2026-12-03T10:00:00.000Z', by: 'jane@x.org', text: 'second, with comma' },
    ]);
    const files = buildCsvFiles([s1, s2], undefined, { notes });
    expect(files['session_notes.csv'].split('\r\n')[0]).toBe('runId,participantId,atUtc,by,text');
  });
  it('no notes (read denied, or none yet): empty column and a header-only session_notes.csv', () => {
    const files = buildCsvFiles([s1]);
    expect(files['session_notes.csv']).toBe('runId,participantId,atUtc,by,text\r\n');
  });
  it('labels (PLAN §14): names "; "-joined in sessions.csv; one row per assignment in session_labels.csv; nothing else changes', () => {
    const L1 = '-Olabel1000000000000', L2 = '-Olabel2000000000000', L3 = '-Olabel3000000000000', GONE = '-Olabel9000000000000';
    const defs = new Map([
      [L1, { name: 'Pilot', color: 'blue' as const, archived: false, by: 'a@x.org', atMs: 1 }],
      [L2, { name: 'Excluded; maybe', color: 'red' as const, archived: true, by: 'a@x.org', atMs: 1 }],
      [L3, { name: 'Retest', color: 'teal' as const, archived: false, by: 'a@x.org', atMs: 1 }],
    ]);
    const at = Date.UTC(2026, 11, 17, 9);
    const assigns = new Map([[s1.runId, new Map([
      [L3, { on: false, by: 'b@x.org', atMs: at }], [L2, { on: true, by: 'b@x.org', atMs: at }], [L1, { on: true, by: 'a@x.org', atMs: at }], [GONE, { on: true, by: 'a@x.org', atMs: at }],
    ])]]);
    const plain = csvRows([s1, s2]);
    const rows = csvRows([s1, s2], undefined, { labels: { defs, assigns } });
    expect(rows['sessions.csv'].map((r) => r.labels)).toEqual(['Pilot; Excluded; maybe', undefined]);
    expect(rows['sessions.csv'].map(({ labels: _l, ...r }) => r)).toEqual(plain['sessions.csv'].map(({ labels: _l, ...r }) => r));
    expect(rows['session_labels.csv']).toEqual([
      { runId: s1.runId, participant: s1.participantId, labelId: L2, labelName: 'Excluded; maybe', on: true, by: 'b@x.org', atUtc: '2026-12-17T09:00:00.000Z' },
      { runId: s1.runId, participant: s1.participantId, labelId: L1, labelName: 'Pilot', on: true, by: 'a@x.org', atUtc: '2026-12-17T09:00:00.000Z' },
      { runId: s1.runId, participant: s1.participantId, labelId: L3, labelName: 'Retest', on: false, by: 'b@x.org', atUtc: '2026-12-17T09:00:00.000Z' },
    ]);
    const files = buildCsvFiles([s1], undefined, { labels: { defs, assigns } });
    expect(files['session_labels.csv'].split('\r\n')[0]).toBe('runId,participant,labelId,labelName,on,by,atUtc');
    expect(files['session_labels.csv']).toContain(`'${L1},Pilot,true`);
    expect(files['sessions.csv'].split('\r\n')[0].includes(',llmAssistant,labels,')).toBe(true);
  });
  it('no labels (read denied, or none yet): empty column and a header-only session_labels.csv', () => {
    const files = buildCsvFiles([s1]);
    expect(files['session_labels.csv']).toBe('runId,participant,labelId,labelName,on,by,atUtc\r\n');
  });
});
