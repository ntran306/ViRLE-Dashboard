// The one hover card every chart shares (Plot charts through PlotFigure, the rest through useHoverTip). One element for
// the whole page, so it glides from bar to bar, and from chart to chart, instead of blinking out and in again.
// Text goes in through textContent, never innerHTML: names and answers come from the data.
import { parseTip, placeCard, type Box } from './tipText.ts';

/** How long the card waits before it leaves: moving across the gap between two bars never makes it flicker. */
const LINGER_MS = 70;

let card: HTMLDivElement | null = null;
let owner: object | null = null;
let shownText: string | null = null;
let size = { width: 0, height: 0 };
let leaving: ReturnType<typeof setTimeout> | undefined;

function el(cls: string, text?: string): HTMLElement {
  const e = document.createElement('div');
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function fill(into: HTMLElement, text: string): void {
  const { title, lines } = parseTip(text);
  const out: HTMLElement[] = [el('tip-title', title)];
  let rows: HTMLElement | null = null;
  const keyed = lines.some((l) => l.kind === 'row' && l.color);
  for (const l of lines) {
    if (l.kind !== 'row') { rows = null; out.push(el(l.kind === 'hint' ? 'tip-hint' : 'tip-text', l.text)); continue; }
    if (!rows) out.push(rows = el('tip-rows'));
    const label = el('tip-label');
    if (keyed) {
      const key = el('tip-key');
      if (l.color) key.style.background = `var(${l.color})`;
      label.append(key);
    }
    label.append(l.label);
    rows.append(label, el('tip-value', l.value));
  }
  into.replaceChildren(...out);
}

/** Shows `text` beside `anchor` (window coordinates). `by` identifies the chart, so only it can close the card. */
export function showCard(by: object, anchor: Box, text: string): void {
  clearTimeout(leaving);
  if (!card) {
    card = document.createElement('div');
    card.className = 'hover-tip';
    card.setAttribute('role', 'tooltip');
    document.body.append(card);
    window.addEventListener('scroll', () => hideCard(null), { capture: true, passive: true });
    window.addEventListener('blur', () => hideCard(null));
  }
  const fresh = owner === null;
  owner = by;
  if (shownText !== text) {
    fill(card, text);
    shownText = text;
    size = { width: card.offsetWidth, height: card.offsetHeight };
  }
  const { x, y } = placeCard(anchor, size, { width: document.documentElement.clientWidth, height: window.innerHeight });
  // Coming out of hiding, the card fades in where it belongs; from then on it glides.
  if (fresh && !card.hasAttribute('data-open')) card.style.transition = 'none';
  card.style.transform = `translate(${x}px, ${y}px)`;
  if (card.style.transition) { void card.offsetWidth; card.style.transition = ''; }
  card.setAttribute('data-open', '');
}

/** Closes the card if `by` opened it; null closes it at once, whoever opened it. */
export function hideCard(by: object | null): void {
  if (owner === null || (by !== null && owner !== by)) return;
  clearTimeout(leaving);
  const close = () => { owner = null; card?.removeAttribute('data-open'); };
  if (by === null) close();
  else leaving = setTimeout(close, LINGER_MS);
}
