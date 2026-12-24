import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('pages use plain words: no "small n", "stint", "p25", "Δ", "distractor" or "orphan" in what people read', () => {
  const src = resolve(import.meta.dirname, '..');
  for (const f of (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'))) {
    const code = readFileSync(resolve(src, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    // Quoted text and text between tags; names in code (topDistractor, .p25, s.orphan) are not read by people.
    expect(code, f).not.toMatch(/['"`> ](small n|stints?|p25|p75|Δ|top distractor|Orphans?|orphan sessions?|95 % CI)\b(?!['"]?[,\]:] )/);
    expect(code, f).not.toMatch(/label: '(p25|p75|Δ|g)'/);
  }
});
