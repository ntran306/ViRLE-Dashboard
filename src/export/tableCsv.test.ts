import { describe, expect, it } from 'vitest';
import { cellValue, tableCsv, type CsvColumn } from './tableCsv.ts';

interface Row { name: string; pct: number | null; startMs: number; tags: string[] }
const rows: Row[] = [
  { name: 'User1', pct: 99.47643979057591, startMs: 0, tags: ['a', 'b'] },
  { name: '=cmd', pct: null, startMs: 1, tags: [] },
];
const cols: CsvColumn<Row>[] = [
  { key: 'name', label: 'Participant', value: (r) => r.name },
  { key: 'pct', label: 'Completion', value: (r) => r.pct, render: (r) => (r.pct === null ? '–' : `${Math.round(r.pct)} %`), num: true },
  { key: 'start', label: 'Start', value: (r) => r.startMs, render: (r) => `day ${r.startMs}` },
  { key: 'tags', label: 'Tags', csv: (r) => r.tags.join('; ') },
];

describe('tableCsv', () => {
  it('numeric columns give the number, not the formatted text, to 4 decimals', () => {
    expect(cellValue(cols[1], rows[0])).toBe(99.4764);
    expect(cellValue(cols[1], rows[1])).toBeNull();
  });

  it('other columns give the text as shown, or csv() when given', () => {
    expect(cellValue(cols[2], rows[0])).toBe('day 0');
    expect(cellValue(cols[3], rows[0])).toBe('a; b');
  });

  it('writes the header labels and every row, formula-safe, CRLF', () => {
    expect(tableCsv(cols, rows, '0.3.0+abc1234 2026-12-11')).toBe(
      'Participant,Completion,Start,Tags,dashboard_version\r\nUser1,99.4764,day 0,a; b,0.3.0+abc1234 2026-12-11\r\n\'=cmd,,day 1,,0.3.0+abc1234 2026-12-11\r\n',
    );
  });

  it('keeps repeated labels apart', () => {
    const twice: CsvColumn<Row>[] = [{ key: 'a', label: 'n', value: () => 1 }, { key: 'b', label: 'n', value: () => 2 }];
    expect(tableCsv(twice, [rows[0]], 'v')).toBe('n,n (b),dashboard_version\r\n1,2,v\r\n');
  });

  it('carries the build-time dashboard version by default ("unknown" outside a Vite build)', () => {
    expect(tableCsv(cols, []).split('\r\n')[0]).toBe('Participant,Completion,Start,Tags,dashboard_version');
    expect(tableCsv([cols[0]], [rows[0]])).toBe('Participant,dashboard_version\r\nUser1,unknown\r\n');
  });
});
