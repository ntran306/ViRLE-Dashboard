// Survey upload model (D4): CSV parsing, personal-data columns, ID normalization, the stored dataset and the join.
// The CSV below is synthetic (invented IDs, names and scores); no real study data goes in git.
import { describe, expect, it } from 'vitest';
import {
  buildSurveyDataset, columnKey, guessIdColumn, joinSurvey, normalizeParticipantId, parseSurveyCsv, parseSurveyDataset,
  parseSurveyNumber, piiHeaderReason, piiValueReason, profileColumns, SURVEY_MAX_ROWS, type SurveyCsv,
} from './survey.ts';

const CSV = [
  '\uFEFFResponseId,Participant ID,First Name,Last Name,Email,Phone,IPAddress,Date of Birth,Home Address,SUS_total,UEQ attractiveness,Group,Comments,Contact,',
  'R_1, User12 ,Ana,Lopez,ana@example.org,555-0101,10.0.0.1,1999-01-01,1 Main St,72.5,1.5,A,"Liked the crane scene, a lot",ana@example.org,',
  'R_2,user13,Ben,Kim,ben@example.org,555-0102,10.0.0.2,1998-02-02,2 Main St,40,-0.25,B,Motion sick in M2,,',
  'R_3,0013,Cy,Ng,cy@example.org,555-0103,10.0.0.3,1997-03-03,3 Main St,85,,A,,,',
  'R_4,USER12,Dee,Ma,dee@example.org,555-0104,10.0.0.4,1996-04-04,4 Main St,60,2,B,Duplicate of User12,,',
  'R_5,,Eve,Ox,eve@example.org,555-0105,10.0.0.5,1995-05-05,5 Main St,50,1,A,,,',
  'R_6,user 14,Fay,Po,fay@example.org,555-0106,10.0.0.6,1994-06-06,6 Main St,55,1,A,,,',
  'R_7,User15,Gus,Qi,gus@example.org,555-0107,10.0.0.7,1993-07-07,7 Main St,n/a,,,,,',
  '',
].join('\r\n');

const csv = parseSurveyCsv(CSV);
const col = (h: string) => csv.headers.indexOf(h);

describe('parseSurveyCsv', () => {
  it('reads headers (BOM dropped, blank header named), pads rows and skips blank lines', () => {
    expect(csv.headers.slice(0, 3)).toEqual(['ResponseId', 'Participant ID', 'First Name']);
    expect(csv.headers.at(-1)).toBe('Column 15');
    expect(csv.rows).toHaveLength(7);
    expect(csv.rows.every((r) => r.length === csv.headers.length)).toBe(true);
    expect(csv.rows[0][col('Comments')]).toBe('Liked the crane scene, a lot'); // quoted comma
    expect(csv.errors).toEqual([]);
  });
  it('names repeated headers, accepts semicolons and reports ragged rows', () => {
    const p = parseSurveyCsv('id;score;score\nu1;1;2\nu2;3\n');
    expect(p.headers).toEqual(['id', 'score', 'score (2)']);
    expect(p.rows).toEqual([['u1', '1', '2'], ['u2', '3', '']]);
    expect(p.errors.join('\n')).toMatch(/Row 2/);
  });
  it('an empty file has no headers and no rows', () => {
    expect(parseSurveyCsv('')).toEqual({ headers: [], rows: [], errors: [] });
  });
});

describe('numbers', () => {
  it.each([['72.5', 72.5], [' 40 ', 40], ['-0.25', -0.25], ['1e3', 1000], ['.5', 0.5], ['+3', 3]])('%j → %d', (raw, n) => {
    expect(parseSurveyNumber(raw)).toBe(n);
  });
  it.each(['', 'n/a', '72,5', '1.2.3', '0x10', 'Infinity', '5 pts'])('%j is not a number', (raw) => {
    expect(parseSurveyNumber(raw)).toBeNaN();
  });
});

describe('personal data', () => {
  it.each<[string, string]>([
    ['First Name', 'name'], ['Last Name', 'name'], ['name', 'name'], ['Full_Name', 'name'], ['Surname', 'name'], ['username', 'name'],
    ['Email', 'email'], ['E-mail address', 'email'], ['RecipientEmail', 'email'],
    ['Phone', 'phone'], ['Mobile number', 'phone'], ['Tel', 'phone'],
    ['Home Address', 'address'], ['Street', 'address'], ['ZIP', 'address'], ['LocationLatitude', 'address'],
    ['IPAddress', 'ip'], ['IP', 'ip'], ['ip_address', 'ip'],
    ['Date of Birth', 'birth'], ['DOB', 'birth'], ['Birthday', 'birth'], ['birthdate', 'birth'],
  ])('header %j is personal data (%s)', (header, reason) => {
    expect(piiHeaderReason(header)).toBe(reason);
  });
  it.each(['Participant ID', 'SUS_total', 'UEQ attractiveness', 'Group', 'Comments', 'ResponseId', 'Duration (in seconds)', 'Shipped', 'Tip', 'Renamed'])('header %j is not', (header) => {
    expect(piiHeaderReason(header)).toBeNull();
  });
  it('emails or IP addresses in the values of a harmless header are caught too', () => {
    expect(piiValueReason(['', 'ana@example.org'])).toBe('email');
    expect(piiValueReason(['10.0.0.1'])).toBe('ip');
    expect(piiValueReason(['72.5', 'A', 'user12'])).toBeNull();
  });
});

describe('profileColumns', () => {
  const profile = profileColumns(csv);
  const info = (h: string) => profile[col(h)];
  it('types columns: numbers, short categories, free text, empty', () => {
    expect(info('SUS_total').kind).toBe('number'); // "n/a" counts as blank
    expect(info('UEQ attractiveness').kind).toBe('number');
    expect(info('Group').kind).toBe('category');
    expect(info('Comments').kind).toBe('text'); // sentences, not codes
    expect(info('Column 15').kind).toBe('empty');
    expect(profileColumns(parseSurveyCsv('id,agree\nu1,Neither agree nor disagree\nu2,Agree\n'))[1].kind).toBe('category');
  });
  it('flags every personal-data column and never preselects or allows it', () => {
    for (const h of ['First Name', 'Last Name', 'Email', 'Phone', 'IPAddress', 'Date of Birth', 'Home Address', 'Contact']) {
      expect(info(h).pii).not.toBeNull();
      expect(info(h).selectable).toBe(false);
      expect(info(h).defaultSelected).toBe(false);
    }
    expect(info('Contact').pii).toBe('email'); // found in the values
  });
  it('preselects numbers only; free text and categories are off by default', () => {
    expect(profile.filter((c) => c.defaultSelected).map((c) => c.header)).toEqual(['SUS_total', 'UEQ attractiveness']);
    expect(info('Group')).toMatchObject({ selectable: true, defaultSelected: false });
    expect(info('Comments')).toMatchObject({ selectable: true, defaultSelected: false }); // free text: off, but short enough to tick
  });
  it('long or many-valued text is free text and can\'t be picked when a value is over 40 characters', () => {
    const p = profileColumns(parseSurveyCsv(`id,why\n${Array.from({ length: 25 }, (_, i) => `u${i},reason number ${i}`).join('\n')}\nu99,${'x'.repeat(41)}\n`));
    expect(p[1]).toMatchObject({ kind: 'text', selectable: false, defaultSelected: false, maxLength: 41 });
  });
  it('guessIdColumn picks "Participant ID" over "ResponseId"', () => {
    expect(guessIdColumn(profile)).toBe(col('Participant ID'));
    expect(guessIdColumn(profileColumns(parseSurveyCsv('Email,score\na@b.co,1\n')))).toBeNull();
  });
});

describe('normalizeParticipantId', () => {
  it.each([[' User12 ', 'user12'], ['USER12', 'user12'], ['0013', '0013'], ['007', '007'], ['Ｕｓｅｒ１２', 'user12'], ['user 14', 'user 14'], ['', '']])('%j → %j', (raw, id) => {
    expect(normalizeParticipantId(raw)).toBe(id);
  });
});

describe('buildSurveyDataset', () => {
  const build = (over: Partial<Parameters<typeof buildSurveyDataset>[0]> = {}) => buildSurveyDataset({
    csv, idColumn: col('Participant ID'), name: ' SUS wave 1 ', instrument: 'SUS',
    columns: [{ index: col('SUS_total'), type: 'number' }, { index: col('UEQ attractiveness'), type: 'number', label: 'UEQ attr.' }, { index: col('Group'), type: 'category' }],
    ...over,
  });

  it('stores only the picked columns under c00…, keyed by the normalized ID; the report lists what was left out', () => {
    const { dataset, report } = build();
    expect(dataset.name).toBe('SUS wave 1');
    expect(dataset.columns).toEqual({ c00: { label: 'SUS_total', type: 'number' }, c01: { label: 'UEQ attr.', type: 'number' }, c02: { label: 'Group', type: 'category' } });
    expect(dataset.rows).toEqual({ user12: { c00: 72.5, c01: 1.5, c02: 'A' }, user13: { c00: 40, c01: -0.25, c02: 'B' }, '0013': { c00: 85, c02: 'A' } });
    expect(report).toEqual({
      blankIds: [5], invalidIds: ['user 14'], duplicateIds: ['user12'], emptyRows: ['user15'], droppedCells: [],
    });
    // Nothing personal is anywhere in what is stored.
    const stored = JSON.stringify(dataset);
    for (const s of ['Ana', 'Lopez', 'example.org', '555-', '10.0.0', '1999-01-01', 'Main St', 'R_1']) expect(stored).not.toContain(s);
  });

  it.each<[string, Partial<Parameters<typeof buildSurveyDataset>[0]>, RegExp]>([
    ['a personal-data column, even when picked', { columns: [{ index: col('Email'), type: 'category' }] }, /personal data \(email\)/],
    ['a column whose values are emails', { columns: [{ index: col('Contact'), type: 'category' }] }, /personal data \(email\)/],
    ['a personal-data ID column', { idColumn: col('Email') }, /can't be the ID column/],
    ['the ID column as a score', { columns: [{ index: col('Participant ID'), type: 'category' }] }, /row key/],
    ['the same column twice', { columns: [{ index: col('Group'), type: 'category' }, { index: col('Group'), type: 'category' }] }, /picked twice/],
    ['no columns', { columns: [] }, /at least one/],
    ['61 columns', { columns: Array.from({ length: 61 }, () => ({ index: col('Group'), type: 'category' as const })) }, /at most 60/],
    ['an instrument with a space', { instrument: 'NASA TLX' }, /instrument/],
    ['an empty name', { name: '  ' }, /name/],
    ['a missing ID column', { idColumn: 99 }, /ID column/],
  ])('refuses %s', (_, over, msg) => {
    expect(() => build(over)).toThrow(msg);
  });

  it('refuses more than 2,000 rows and a file where no row survives', () => {
    const big: SurveyCsv = { headers: ['id', 's'], rows: Array.from({ length: SURVEY_MAX_ROWS + 1 }, (_, i) => [`u${i}`, '1']), errors: [] };
    expect(() => buildSurveyDataset({ csv: big, idColumn: 0, columns: [{ index: 1, type: 'number' }], name: 'x', instrument: 'X' })).toThrow(/2001 rows/);
    const none: SurveyCsv = { headers: ['id', 's'], rows: [['', '1'], ['u1', '']], errors: [] };
    expect(() => buildSurveyDataset({ csv: none, idColumn: 0, columns: [{ index: 1, type: 'number' }], name: 'x', instrument: 'X' })).toThrow(/No row/);
  });

  it('drops a non-number in a number column (and says so); "n/a" is just blank', () => {
    const c = parseSurveyCsv('id,s\nu1,5 pts\nu2,n/a\nu3,7\n');
    const { dataset, report } = buildSurveyDataset({ csv: c, idColumn: 0, columns: [{ index: 1, type: 'number' }], name: 'x', instrument: 'X' });
    expect(dataset.rows).toEqual({ u3: { c00: 7 } });
    expect(report.droppedCells).toEqual([{ id: 'u1', column: 's', value: '5 pts' }]);
    expect(report.emptyRows).toEqual(['u1', 'u2']);
  });

  it('drops a category over 40 characters (and says so)', () => {
    const c = parseSurveyCsv(`id,why\nu1,ok\nu2,${'x'.repeat(41)}\n`);
    const { dataset, report } = buildSurveyDataset({ csv: c, idColumn: 0, columns: [{ index: 1, type: 'category' }], name: 'x', instrument: 'X' });
    expect(dataset.rows).toEqual({ u1: { c00: 'ok' } });
    expect(report.emptyRows).toEqual(['u2']);
    expect(report.droppedCells[0].value).toHaveLength(41); // 40 + "…"
  });

  it('round-trips through parseSurveyDataset', () => {
    const { dataset } = build();
    expect(parseSurveyDataset({ ...dataset, by: 'a@x.org', atMs: 1 })).toEqual({ ...dataset, by: 'a@x.org', atMs: 1 });
    expect(parseSurveyDataset({ name: 'x' })).toBeNull();
    expect(columnKey(0)).toBe('c00');
    expect(columnKey(59)).toBe('c59');
  });
});

describe('joinSurvey', () => {
  const { dataset } = buildSurveyDataset({
    csv, idColumn: col('Participant ID'), name: 'x', instrument: 'SUS', columns: [{ index: col('UEQ attractiveness'), type: 'number' }, { index: col('Group'), type: 'category' }],
  });
  const sessions = [
    { runId: 'r1', participantId: 'User12' }, { runId: 'r2', participantId: 'User12' }, { runId: 'r3', participantId: 'User13' },
    { runId: 'r4', participantId: 'User20' }, { runId: 'r5', participantId: 'pending' }, { runId: 'r6', participantId: ' ' },
  ];
  const join = joinSurvey(dataset.rows, sessions, (s) => s.participantId);

  it('matches on the normalized ID and keeps every run of a participant', () => {
    expect(join.matched.map((m) => [m.id, m.participants.map((p) => p.runId)])).toEqual([['user12', ['r1', 'r2']], ['user13', ['r3']]]);
    expect(join.matched[0].row).toEqual({ c00: 1.5, c01: 'A' });
  });
  it('lists the unmatched IDs on both sides; leading zeros are not dropped ("0013" ≠ "user13")', () => {
    expect(join.surveyOnly).toEqual(['0013']);
    expect(join.participantOnly).toEqual(['pending', 'user20']);
  });
  it('nothing matches an empty side', () => {
    expect(joinSurvey({}, sessions, (s) => s.participantId).matched).toEqual([]);
    expect(joinSurvey(dataset.rows, [], (s: { id: string }) => s.id).surveyOnly).toEqual(['0013', 'user12', 'user13']);
  });
});
