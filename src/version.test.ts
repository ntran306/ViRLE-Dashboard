// C5 version strings (scripts/buildInfo.ts, used by vite.config.ts) and DATA_RULES.md's dated header (C4).
import { existsSync, readFileSync } from 'node:fs';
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
    expect(rulesVersion).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('DATA_RULES.md (C4)', () => {
  const text = readFileSync(`${ROOT}DATA_RULES.md`, 'utf8');
  const version = rulesVersionOf(text);

  it('has a dated Version header and a byte-identical dated copy under docs/data-rules/', () => {
    expect(version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const copy = `${ROOT}docs/data-rules/DATA_RULES_${version}.md`;
    expect(existsSync(copy)).toBe(true);
    expect(readFileSync(copy, 'utf8')).toBe(text);
  });

  it('reads the first Version line only', () => {
    expect(rulesVersionOf('# Rules\n\nVersion: 2026-12-20\n\n## Earlier\nVersion: 2026-12-11\n')).toBe('2026-12-20');
    expect(rulesVersionOf('no header')).toBe('unknown');
  });
});
