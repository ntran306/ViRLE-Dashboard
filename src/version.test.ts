// C5 version strings (scripts/buildInfo.ts, used by vite.config.ts).
import { describe, expect, it } from 'vitest';
import { appVersion, buildInfo, rulesVersionOf, shortSha } from '../scripts/buildInfo.ts';
import { ROOT } from './test/fixtures.ts';

describe('dashboard version', () => {
  it('is <package version>+<short SHA> <UTC build date>', () => {
    expect(appVersion('0.3.0', 'de838d8', new Date(Date.UTC(2026, 11, 11, 23, 59)))).toBe('0.3.0+de838d8 2026-12-11');
  });

  it('falls back to +unknown without git', () => {
    expect(shortSha(`${ROOT}..${'/no-such-dir'}`)).toBe('unknown');
  });

  it('reads package.json 0.3.0 and the git SHA of this checkout', () => {
    const { appVersion: v, rulesVersion } = buildInfo(ROOT, new Date(Date.UTC(2026, 11, 11)));
    expect(v).toMatch(/^0\.3\.0\+([0-9a-f]{7,}|unknown) 2026-12-11$/);
    expect(rulesVersion).toMatch(/^(\d{4}-\d{2}-\d{2}|unknown)$/);
  });

  it('reads the first Version line of DATA_RULES.md only', () => {
    expect(rulesVersionOf('# Rules\n\nVersion: 2026-12-20\n\n## Earlier\nVersion: 2026-12-11\n')).toBe('2026-12-20');
    expect(rulesVersionOf('no header')).toBe('unknown');
  });
});
