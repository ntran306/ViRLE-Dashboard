// What a chart's hover card says and where it sits: pure, tested in Node. The card itself: lib/hoverCard.ts.
//
// A chart writes its hover text as plain lines (the same text serves as an aria-label), and the card lays them out:
//   first line                      the title
//   "completed: 12 of 16"           a row: name on the left, value in strong text on the right
//   "⟦--seq-600⟧completed: 12"      the same with a colour key; write it with tipKey('var(--seq-600)')
//   "click: module page"            a hint at the foot, in quieter text
//   anything else                   a line of text

export type TipLine =
  | { kind: 'row'; label: string; value: string; color?: string }
  | { kind: 'text'; text: string }
  | { kind: 'hint'; text: string };
export interface TipContent { title: string; lines: TipLine[] }

/** A value longer than this is a sentence (a question's text, a long answer): it wraps as a line instead of a row. */
const MAX_VALUE = 44;
const KEY = /^⟦(--[\w-]+)⟧/;
const ROW = /^([^:]{1,36}): (\S.*)$/;

/** Colour key for a row of the card: the CSS variable the mark is filled with. */
export function tipKey(color: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1];
  return name ? `⟦${name}⟧` : '';
}

export function parseTip(text: string): TipContent {
  const [title = '', ...rest] = text.split('\n').filter((l) => l !== '');
  const lines = rest.map((raw): TipLine => {
    const color = KEY.exec(raw)?.[1];
    const line = raw.replace(KEY, '');
    if (/^click\b/i.test(line)) return { kind: 'hint', text: line[0].toUpperCase() + line.slice(1) };
    const row = ROW.exec(line);
    if (!row || row[2].length > MAX_VALUE) return { kind: 'text', text: line };
    return { kind: 'row', label: row[1], value: row[2], ...(color ? { color } : {}) };
  });
  return { title: title.replace(KEY, ''), lines };
}

export interface Box { left: number; top: number; right: number; bottom: number }

/** Top-left corner of the card: centred above `anchor`, below it when there is no room, always inside the window. */
export function placeCard(anchor: Box, card: { width: number; height: number }, win: { width: number; height: number }, gap = 10, edge = 8): { x: number; y: number } {
  const x = (anchor.left + anchor.right) / 2 - card.width / 2;
  const above = anchor.top - gap - card.height;
  const below = anchor.bottom + gap;
  const y = above >= edge ? above : below;
  const clamp = (v: number, size: number, max: number) => Math.round(Math.max(edge, Math.min(v, max - size - edge)));
  return { x: clamp(x, card.width, win.width), y: clamp(y, card.height, win.height) };
}
