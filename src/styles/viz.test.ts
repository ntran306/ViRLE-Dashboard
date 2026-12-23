// The colour tokens: both dark blocks say the same, every state has its colours, and what is read as text can be read.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, 'viz.css'), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
const block = (selector: string) => {
  const from = css.indexOf('{', css.indexOf(selector));
  return Object.fromEntries([...css.slice(from + 1, css.indexOf('}', from)).matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
};
const light = block(':root {'), byOs = block(":root:where(:not([data-theme='light']))"), dark = block(":root[data-theme='dark']");

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('colour tokens', () => {
  it('dark by system setting and dark by toggle are the same', () => { expect(byOs).toEqual(dark); });
  it.each([['light', light], ['dark', { ...light, ...dark }]])('%s: text and icon colours have at least 4.5:1', (_, t) => {
    for (const k of ['--text', '--text-2', '--small-n', '--success-text', '--state-done-ink', '--state-progress-ink', '--state-left-ink', '--state-stale-ink']) {
      for (const on of ['--surface', '--surface-2']) expect(contrast(t[k], t[on]), `${k} on ${on}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(t['--state-progress-on'], t['--state-progress-fill'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', t['--state-done-fill'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#191919', t['--state-left-fill'])).toBeGreaterThanOrEqual(4.5);
  });
  it('states use the state colours, not the general good / serious / warning ones', () => {
    const src = resolve(import.meta.dirname, '..');
    for (const f of ['components/StatusBadge.tsx', 'components/ModuleChip.module.css', 'charts/sessionPath.module.css', 'charts/sessionPath.tsx', 'charts/overview.tsx', 'charts/module.tsx']) {
      expect(readFileSync(resolve(src, f), 'utf8'), f).not.toMatch(/--(good|serious|warning)\b/);
    }
  });
  it('page text is at least 12 px (the printed summary has its own sizes)', () => {
    const src = resolve(import.meta.dirname, '..');
    for (const f of (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.css') && !/SummaryPrint|flow\.module/.test(f))) {
      for (const [, px] of readFileSync(resolve(src, f), 'utf8').matchAll(/font-size: ([\d.]+)px/g)) expect(Number(px), f).toBeGreaterThanOrEqual(12);
    }
  });
});
