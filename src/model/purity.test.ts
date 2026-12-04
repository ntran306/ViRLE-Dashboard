// PLAN.md §4 / §8 M1: src/model is pure TS: no React, no Firebase, zero `any`.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../test/fixtures.ts';

const dir = `${ROOT}src/model/`;
const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
// strip comments and string literals so prose like "any value" doesn't count
const code = (f: string): string => readFileSync(dir + f, 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""');

describe('src/model purity', () => {
  it.each(files)('%s has no `any`', (f) => {
    expect(code(f)).not.toMatch(/\bany\b/);
  });
  it.each(files)('%s imports no React or Firebase', (f) => {
    expect(readFileSync(dir + f, 'utf8')).not.toMatch(/from\s+['"](react|react-dom|react-router|firebase)(\/[^'"]*)?['"]/);
  });
});
