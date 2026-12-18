import { describe, expect, it } from 'vitest';
import { exportCaption, exportFileName, exportPageName, exportReadme, exportSlug, exportStamp, localDate } from './exportMeta.ts';

// Tests run with TZ=UTC (vitest.config.ts), so local time = UTC here.
const DEC_4 = Date.UTC(2026, 11, 4, 8, 35, 12);

describe('exportFileName', () => {
  it('follows virle_<page>_<chartId>_<date>_<study|all>.<ext>', () => {
    expect(exportFileName({ page: 'overview', chartId: 'V6', dateMs: DEC_4, dev: false, ext: 'png' })).toBe('virle_overview_v6_2026-12-04_study.png');
    expect(exportFileName({ page: 'module-m1', chartId: 'V19-grip_force', dateMs: DEC_4, dev: true, ext: 'csv' })).toBe('virle_module-m1_v19-grip-force_2026-12-04_all.csv');
    expect(exportFileName({ page: 'overview', chartId: 'all', dateMs: DEC_4, dev: false, ext: 'zip' })).toBe('virle_overview_all_2026-12-04_study.zip');
  });

  it('uses the local date', () => {
    expect(localDate(Date.UTC(2026, 0, 31, 23, 59))).toBe('2026-01-31');
  });

  it('slugs to safe ASCII', () => {
    expect(exportSlug('V19 · Grip Force (N)')).toBe('v19-grip-force-n');
    expect(exportSlug('Café/Ünïcode')).toBe('cafe-unicode');
    expect(exportSlug('***')).toBe('x');
  });
});

describe('exportPageName', () => {
  it('names each route', () => {
    expect(exportPageName('/')).toBe('overview');
    expect(exportPageName('/sessions')).toBe('sessions');
    expect(exportPageName('/sessions/')).toBe('sessions');
    expect(exportPageName('/sessions/20261202T113000Z_c007')).toBe('session-20261202t113000z-c007');
    expect(exportPageName('/modules/M1')).toBe('module-m1');
    expect(exportPageName('/questions')).toBe('questions');
  });
});

describe('exportCaption', () => {
  it('starts with the population', () => {
    expect(exportCaption({ dev: false, env: 'all' })).toBe('Study only');
    expect(exportCaption({ dev: true, env: 'all' })).toBe('Including dev trials');
  });

  it('lists every active filter in the filter bar order', () => {
    expect(exportCaption({ dev: false, env: 'device', from: '2026-11-30', to: '2026-12-04', status: ['completed', 'quit_early'], q: ' User1 ' }))
      .toBe('Study only · Headsets only · 2026-11-30 to 2026-12-04 · Status: completed, quit early · Search: “User1”');
  });

  it('handles open date ranges and a single day', () => {
    expect(exportCaption({ dev: true, env: 'all', from: '2026-12-01' })).toBe('Including dev trials · from 2026-12-01');
    expect(exportCaption({ dev: true, env: 'all', to: '2026-12-01' })).toBe('Including dev trials · until 2026-12-01');
    expect(exportCaption({ dev: false, env: 'all', from: '2026-12-01', to: '2026-12-01' })).toBe('Study only · 2026-12-01');
  });

  it('ignores an empty search and an empty status list', () => {
    expect(exportCaption({ dev: false, env: 'all', q: '  ', status: [] })).toBe('Study only');
  });
});

describe('exportStamp and exportReadme', () => {
  it('stamps the dataset time to the minute', () => {
    expect(exportStamp(DEC_4)).toBe('Data as of 2026-12-04 08:35');
  });

  it('writes filters, data time, counts and files, CRLF line ends', () => {
    const text = exportReadme({
      page: 'Overview', filters: { dev: false, env: 'device' }, datasetMs: DEC_4, exportedMs: DEC_4 + 60_000, source: 'fixture',
      counts: { shown: 16, study: 16, dev: 47 }, dashboardVersion: '0.3.0+abc1234 2026-12-11', rulesVersion: '2026-12-11',
      files: [{ name: 'virle_overview_v2_2026-12-04_study.png', title: 'How far do people get?' }],
    });
    expect(text).toContain('Exported:  2026-12-04 08:36 (local time)\r\n');
    expect(text).toContain('Data:      fixture, data as of 2026-12-04 08:35 (local time)\r\n');
    expect(text).toContain('Filters:   Study only · Headsets only\r\n');
    expect(text).toContain('Sessions:  16 shown · 16 study sessions · 47 dev trials hidden\r\n');
    expect(text).toContain('Dashboard: 0.3.0+abc1234 2026-12-11\r\nRules:     DATA_RULES.md version 2026-12-11\r\n');
    expect(text).toContain('  virle_overview_v2_2026-12-04_study.png  How far do people get?\r\n');
    expect(text.endsWith('\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
  });
  it('a custom-label filter joins the Filters line (PLAN §14)', () => {
    const text = exportReadme({
      page: 'Overview', filters: { dev: false, env: 'all' }, datasetMs: DEC_4, exportedMs: DEC_4, source: 'fixture',
      counts: { shown: 3, study: 16, dev: 47 }, dashboardVersion: 'v', rulesVersion: 'r', files: [], labelFilter: 'Labels: any of Pilot · none of Old',
    });
    expect(text).toContain('Filters:   Study only · Labels: any of Pilot · none of Old\r\n');
  });
});
