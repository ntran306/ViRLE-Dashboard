import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTip, placeCard, tipKey } from './tipText.ts';

describe('parseTip', () => {
  it('lays out a title, rows with colour keys, a line of text and the click hint', () => {
    expect(parseTip(`Dec 3, 2026 · 6 sessions\n${tipKey('var(--state-done-fill)')}completed: 1\nquit early: 5\nonly a few, read with care\nclick: show this day · shift-click: extend range`)).toEqual({
      title: 'Dec 3, 2026 · 6 sessions',
      lines: [
        { kind: 'row', label: 'completed', value: '1', color: '--state-done-fill' },
        { kind: 'row', label: 'quit early', value: '5' },
        { kind: 'text', text: 'only a few, read with care' },
        { kind: 'hint', text: 'Click: show this day · shift-click: extend range' },
      ],
    });
  });
  it('keeps a title with a colon whole, and a long answer as a line of text', () => {
    const long = `correct: “${'a very long answer '.repeat(4)}”`;
    expect(parseTip(`Question 1: what is it?\n${long}`)).toEqual({ title: 'Question 1: what is it?', lines: [{ kind: 'text', text: long }] });
  });
  it('takes only a plain CSS variable as a colour', () => {
    expect(tipKey('red; background: url(x)')).toBe('');
    expect(parseTip('t\n⟦--a;b⟧x: 1').lines[0]).not.toHaveProperty('color');
  });
});

describe('placeCard', () => {
  const win = { width: 1000, height: 600 }, card = { width: 200, height: 100 };
  const at = (left: number, top: number) => ({ left, right: left + 40, top, bottom: top + 20 });
  it('sits centred above the mark', () => expect(placeCard(at(500, 300), card, win)).toEqual({ x: 420, y: 190 }));
  it('goes below when there is no room above', () => expect(placeCard(at(500, 40), card, win)).toEqual({ x: 420, y: 70 }));
  it('stays inside the window at both sides and in a window that is too low', () => {
    expect(placeCard(at(0, 300), card, win).x).toBe(8);
    expect(placeCard(at(990, 300), card, win).x).toBe(792);
    expect(placeCard(at(500, 40), card, { width: 1000, height: 120 }).y).toBe(12);
  });
});

it('no chart writes an icon component into text ("[object Object]")', () => {
  for (const dir of ['src/charts', 'src/components', 'src/viewer', 'src/tutor', 'src/pages']) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.tsx'))) {
      const s = readFileSync(`${dir}/${f}`, 'utf8');
      expect([f, /\$\{(STATUS_STYLE|STATUS_ICON|MODULE_STATE_ICON|RESULT_ICON)\[[^\]]+\](\.icon)?\}/.exec(s)?.[0]]).toEqual([f, undefined]);
    }
  }
});
