// Chart → standalone SVG → PNG, in the browser, no server and no library (PLAN.md export buttons).
//
// A chart on screen is a mix of Plot SVG (axes, marks), HTML legends (Swatch), and plain HTML charts (V6 session
// matrix, V22 answer grid). `snapshotSvg` walks those DOM parts and redraws them as one SVG:
//   SVG element   cloned, every colour / font / stroke resolved from getComputedStyle and inlined, tips removed
//   HTML element  its background and borders as rects/lines, its text as <text> at the measured position
// Colours are resolved to rgb() through a 1×1 canvas, so CSS variables, oklch() and the theme all come out as the
// pixels on screen. Scroll boxes are expanded while measuring, so a long matrix exports in full.
// Then `svgToPng` draws the SVG into a canvas at 2× (serialize → Image → canvas → PNG).

const SVG_NS = 'http://www.w3.org/2000/svg';
const PAD = 24;
const GAP = 12;

const escapeXml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
const num = (v: number): string => String(Math.round(v * 100) / 100);

// ---- colours ---------------------------------------------------------------------------------------------------

let probe: CanvasRenderingContext2D | null = null;
const colorCache = new Map<string, { rgb: string; alpha: number } | null>();

/** Any CSS colour → rgb() + alpha, as the browser paints it; null for none/transparent. */
function resolveColor(css: string): { rgb: string; alpha: number } | null {
  const key = css.trim();
  if (!key || key === 'none' || key === 'transparent') return null;
  const hit = colorCache.get(key);
  if (hit !== undefined) return hit;
  probe ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  let out: { rgb: string; alpha: number } | null = null;
  if (probe) {
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = '#000';
    probe.fillStyle = key;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    out = a === 0 ? null : { rgb: `rgb(${r},${g},${b})`, alpha: Math.round((a / 255) * 1000) / 1000 };
  }
  colorCache.set(key, out);
  return out;
}

/** `fill="…" fill-opacity="…"` style pair for a CSS colour (url(#…) paints are kept as they are). */
function paint(prop: 'fill' | 'stroke', css: string): string {
  // Pattern / gradient fills: keep only the #id (computed values may carry the page URL).
  const ref = /^url\(["']?[^#"')]*(#[^"')]+)["']?\)/.exec(css);
  if (ref) return `${prop}:url(${ref[1]});`;
  const c = resolveColor(css);
  if (!c) return `${prop}:none;`;
  return `${prop}:${c.rgb};${c.alpha < 1 ? `${prop}-opacity:${c.alpha};` : ''}`;
}

// ---- text measuring ------------------------------------------------------------------------------------------------

function measure(text: string, font: string): number {
  probe ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (!probe) return text.length * 7;
  probe.font = font;
  return probe.measureText(text).width;
}

function wrap(text: string, font: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (line && measure(next, font) > width) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// ---- SVG elements: clone with resolved styles ----------------------------------------------------------------------

const SVG_PROPS = [
  'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity',
  'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric', 'text-anchor', 'dominant-baseline',
  'paint-order', 'letter-spacing',
] as const;

/** Plot's tooltip and the hover band: never part of an export. */
const isTransient = (el: Element): boolean => el.getAttribute('aria-label') === 'tip' || el.getAttribute('role') === 'tooltip'
  || el.classList.contains('hover-band');

function inlineSvg(src: SVGSVGElement, x: number, y: number, w: number, h: number): string {
  const clone = src.cloneNode(true) as SVGSVGElement;
  const from = [src, ...src.querySelectorAll('*')];
  const to = [clone, ...clone.querySelectorAll('*')];
  const drop: Element[] = [];
  from.forEach((el, i) => {
    const c = to[i];
    if (el instanceof SVGStyleElement || isTransient(el)) { drop.push(c); return; }
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') { drop.push(c); return; }
    let style = paint('fill', cs.fill) + paint('stroke', cs.stroke);
    if (el instanceof SVGStopElement) {
      const stop = resolveColor(cs.stopColor);
      style += `stop-color:${stop?.rgb ?? 'rgb(0,0,0)'};stop-opacity:${(stop?.alpha ?? 0) * (parseFloat(cs.stopOpacity) || 0)};`;
    }
    for (const p of SVG_PROPS) {
      const v = cs.getPropertyValue(p);
      if (v && v !== 'normal' && v !== 'auto') style += `${p}:${v};`;
    }
    // Attributes such as stroke="var(--grid)" mean nothing outside the page; the inline style above replaces them.
    for (const attr of [...c.attributes]) if (attr.value.includes('var(')) c.removeAttribute(attr.name);
    c.setAttribute('style', style);
    c.removeAttribute('class');
  });
  drop.forEach((c) => c.remove());
  const vb = src.getAttribute('viewBox') ?? `0 0 ${num(w)} ${num(h)}`;
  clone.setAttribute('x', num(x));
  clone.setAttribute('y', num(y));
  clone.setAttribute('width', num(w));
  clone.setAttribute('height', num(h));
  clone.setAttribute('viewBox', vb);
  clone.setAttribute('overflow', 'visible');
  clone.removeAttribute('aria-label');
  return new XMLSerializer().serializeToString(clone).replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, '');
}

// ---- HTML elements: boxes and text ---------------------------------------------------------------------------------

interface Ctx { ox: number; oy: number; out: string[]; clipId: { n: number }; defs: string[] }

function textStyle(cs: CSSStyleDeclaration): string {
  const c = resolveColor(cs.color);
  return `fill:${c?.rgb ?? 'rgb(0,0,0)'};${c && c.alpha < 1 ? `fill-opacity:${c.alpha};` : ''}font-family:${escapeXml(cs.fontFamily)};`
    + `font-size:${cs.fontSize};font-weight:${cs.fontWeight};font-style:${cs.fontStyle};`
    + (cs.fontVariantNumeric !== 'normal' ? `font-variant-numeric:${cs.fontVariantNumeric};` : '')
    + (cs.letterSpacing !== 'normal' ? `letter-spacing:${cs.letterSpacing};` : '');
}

function drawText(node: Text, parent: Element, ctx: Ctx): void {
  const raw = node.data;
  if (!raw.trim()) return;
  const cs = getComputedStyle(parent);
  const pre = /^pre/.test(cs.whiteSpace);
  const range = document.createRange();
  range.selectNodeContents(node);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  if (!rects.length) return;
  const style = textStyle(cs);
  const emit = (text: string, r: DOMRect) => {
    const t = pre ? text : text.replace(/\s+/g, ' ').trim();
    if (!t) return;
    ctx.out.push(`<text x="${num(r.left - ctx.ox)}" y="${num(r.top + r.height / 2 - ctx.oy)}" dominant-baseline="central" style="${style}"${pre ? ' xml:space="preserve"' : ''}>${escapeXml(t)}</text>`);
  };
  if (rects.length === 1) {
    // Place the text where its first visible character is: a leading space (" · 65 %") is dropped from the
    // output, so measuring from the node's start would draw the text one space too far left.
    const start = pre ? 0 : raw.search(/\S/), end = pre ? raw.length : raw.trimEnd().length;
    if (start > 0 || end < raw.length) { range.setStart(node, start); range.setEnd(node, end); }
    const r = range.getBoundingClientRect();
    emit(raw, r.width ? r : rects[0]);
    return;
  }
  // Wrapped text: place each word where the browser put it, and join the words of each line.
  const lines: { top: number; left: number; rect: DOMRect; words: string[] }[] = [];
  const re = /\S+/g;
  for (let m = re.exec(raw); m; m = re.exec(raw)) {
    range.setStart(node, m.index);
    range.setEnd(node, m.index + m[0].length);
    const r = range.getBoundingClientRect();
    if (!r.width) continue;
    const line = lines.find((l) => Math.abs(l.top - r.top) < 2);
    if (line) line.words.push(m[0]);
    else lines.push({ top: r.top, left: r.left, rect: r, words: [m[0]] });
  }
  for (const l of lines) emit(l.words.join(' '), l.rect);
}

const isClipping = (v: string): boolean => v === 'hidden' || v === 'clip' || v === 'auto' || v === 'scroll';

function drawBox(el: HTMLElement, cs: CSSStyleDeclaration, ctx: Ctx): void {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const x = r.left - ctx.ox, y = r.top - ctx.oy;
  const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
  const bg = resolveColor(cs.backgroundColor);
  if (bg) {
    ctx.out.push(`<rect x="${num(x)}" y="${num(y)}" width="${num(r.width)}" height="${num(r.height)}"${radius ? ` rx="${num(radius)}"` : ''} style="fill:${bg.rgb};${bg.alpha < 1 ? `fill-opacity:${bg.alpha};` : ''}"/>`);
  }
  const sides = [
    ['Top', x, y, x + r.width, y], ['Right', x + r.width, y, x + r.width, y + r.height],
    ['Bottom', x, y + r.height, x + r.width, y + r.height], ['Left', x, y, x, y + r.height],
  ] as const;
  const widths = sides.map(([s]) => (cs.getPropertyValue(`border-${s.toLowerCase()}-style`) === 'none' ? 0 : parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) || 0));
  const colors = sides.map(([s]) => resolveColor(cs.getPropertyValue(`border-${s.toLowerCase()}-color`)));
  const uniform = widths.every((w) => w === widths[0]) && colors.every((c) => c?.rgb === colors[0]?.rgb);
  if (uniform && widths[0] && colors[0]) {
    const w = widths[0];
    ctx.out.push(`<rect x="${num(x + w / 2)}" y="${num(y + w / 2)}" width="${num(r.width - w)}" height="${num(r.height - w)}"${radius ? ` rx="${num(Math.max(0, radius - w / 2))}"` : ''} style="fill:none;stroke:${colors[0].rgb};stroke-width:${w};${colors[0].alpha < 1 ? `stroke-opacity:${colors[0].alpha};` : ''}"/>`);
    return;
  }
  sides.forEach(([, x1, y1, x2, y2], i) => {
    const w = widths[i], c = colors[i];
    if (!w || !c) return;
    const dx = i === 1 ? -w / 2 : i === 3 ? w / 2 : 0, dy = i === 0 ? w / 2 : i === 2 ? -w / 2 : 0;
    ctx.out.push(`<line x1="${num(x1 + dx)}" y1="${num(y1 + dy)}" x2="${num(x2 + dx)}" y2="${num(y2 + dy)}" style="stroke:${c.rgb};stroke-width:${w};${c.alpha < 1 ? `stroke-opacity:${c.alpha};` : ''}"/>`);
  });
}

function walk(el: Element, ctx: Ctx): void {
  if (isTransient(el) || el.classList.contains('hover-tip') || (el instanceof HTMLElement && el.dataset.exportSkip !== undefined)) return;
  if (el instanceof SVGSVGElement) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) ctx.out.push(inlineSvg(el, r.left - ctx.ox, r.top - ctx.oy, r.width, r.height));
    return;
  }
  if (!(el instanceof HTMLElement)) return;
  const cs = getComputedStyle(el);
  if (cs.display === 'none') return;
  const opacity = parseFloat(cs.opacity);
  if (opacity === 0) return;
  const start = ctx.out.length;
  if (cs.visibility !== 'hidden') drawBox(el, cs, ctx);
  // Children of a clipping box are clipped to its padding box (ellipsis labels, fixed-width cells).
  let clip = '';
  if (isClipping(cs.overflowX) || isClipping(cs.overflowY)) {
    const r = el.getBoundingClientRect();
    const id = `c${ctx.clipId.n++}`;
    const bl = parseFloat(cs.borderLeftWidth) || 0, bt = parseFloat(cs.borderTopWidth) || 0;
    ctx.defs.push(`<clipPath id="${id}"><rect x="${num(r.left - ctx.ox + bl)}" y="${num(r.top - ctx.oy + bt)}" width="${num(el.clientWidth)}" height="${num(el.clientHeight)}"/></clipPath>`);
    clip = id;
    ctx.out.push(`<g clip-path="url(#${id})">`);
  }
  for (const child of el.childNodes) {
    if (child instanceof Text) { if (cs.visibility !== 'hidden') drawText(child, el, ctx); } else if (child instanceof Element) walk(child, ctx);
  }
  if (clip) ctx.out.push('</g>');
  if (opacity < 1 && ctx.out.length > start) {
    ctx.out.splice(start, 0, `<g opacity="${num(opacity)}">`);
    ctx.out.push('</g>');
  }
}

/** Removes scroll limits inside `root` while measuring, so scrolled-away rows are part of the image. */
function expandScrollBoxes(roots: readonly HTMLElement[]): () => void {
  const undo: (() => void)[] = [];
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
      if (!(el instanceof HTMLElement)) continue;
      const cs = getComputedStyle(el);
      const scrollsY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight;
      if (!scrollsY) continue;
      const { maxHeight, height, overflowY } = el.style;
      el.style.maxHeight = 'none';
      el.style.height = 'auto';
      el.style.overflowY = 'visible';
      undo.push(() => Object.assign(el.style, { maxHeight, height, overflowY }));
    }
  }
  return () => undo.reverse().forEach((f) => f());
}

// ---- composition ---------------------------------------------------------------------------------------------------

export interface SnapshotInput {
  title: string;
  /** Lines under the title (filters caption, data time). Wrapped to the image width. */
  lines: readonly string[];
  /** DOM parts drawn top to bottom: the legend, then the chart. Hidden or empty parts are skipped. */
  parts: readonly (HTMLElement | null | undefined)[];
}

export interface Snapshot { svg: string; width: number; height: number }

/** The chart as one standalone SVG in the current theme: background, title, caption lines, legend, chart. */
export function snapshotSvg({ title, lines, parts }: SnapshotInput): Snapshot {
  const nodes = parts.filter((p): p is HTMLElement => Boolean(p?.isConnected));
  // Colours mid-transition (a theme switch a moment ago) or a chart mid-fade would be caught half-way: snap them to
  // their end values while measuring.
  const root = document.documentElement;
  root.dataset.exporting = '';
  // A chart still drawing in (lib/chartDraw.ts), or waiting below the fold to draw: jump every mark to its end.
  for (const n of nodes) for (const a of n.getAnimations?.({ subtree: true }) ?? []) a.finish();
  const restore = expandScrollBoxes(nodes);
  try {
    const page = getComputedStyle(document.documentElement);
    // The page colour in the current theme: the first opaque background from <body> up, else the surface token.
    const bg = resolveColor(getComputedStyle(document.body).backgroundColor) ?? resolveColor(page.backgroundColor)
      ?? resolveColor(page.getPropertyValue('--surface')) ?? { rgb: 'rgb(255,255,255)', alpha: 1 };
    const text = resolveColor(page.color)?.rgb ?? 'rgb(0,0,0)';
    const muted = resolveColor(page.getPropertyValue('--text-2'))?.rgb ?? text;
    const family = page.fontFamily;
    const rects = nodes.map((n) => n.getBoundingClientRect());
    const contentW = Math.max(480, ...rects.map((r) => Math.ceil(r.width)));
    const width = contentW + PAD * 2;
    const head: string[] = [];
    let y = PAD;
    const titleFont = `600 16px ${family}`;
    for (const l of wrap(title, titleFont, contentW)) {
      head.push(`<text x="${PAD}" y="${num(y + 16)}" style="fill:${text};font-family:${escapeXml(family)};font-size:16px;font-weight:600;">${escapeXml(l)}</text>`);
      y += 22;
    }
    y += 2;
    const lineFont = `400 12px ${family}`;
    for (const line of lines) {
      for (const l of wrap(line, lineFont, contentW)) {
        head.push(`<text x="${PAD}" y="${num(y + 12)}" style="fill:${muted};font-family:${escapeXml(family)};font-size:12px;">${escapeXml(l)}</text>`);
        y += 17;
      }
    }
    y += GAP;
    const body: string[] = [];
    const defs: string[] = [];
    const clipId = { n: 0 };
    nodes.forEach((n, i) => {
      const r = rects[i];
      if (!r.width || !r.height) return;
      const ctx: Ctx = { ox: r.left - PAD, oy: r.top - y, out: [], clipId, defs };
      walk(n, ctx);
      body.push(...ctx.out);
      y += r.height + GAP;
    });
    const height = Math.ceil(y - GAP + PAD);
    const svg = `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
      + (defs.length ? `<defs>${defs.join('')}</defs>` : '')
      + `<rect width="100%" height="100%" style="fill:${bg.rgb};"/>${head.join('')}${body.join('')}</svg>`;
    return { svg, width, height };
  } finally {
    restore();
    delete root.dataset.exporting;
  }
}

/** Rasterizes a snapshot at `scale` × (2 = sharp on slides and retina screens). */
export async function svgToPng({ svg, width, height }: Snapshot, scale = 2): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('This browser cannot draw images (no canvas).');
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
