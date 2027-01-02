/**
 * Chart redaction on the live page (Feature 3). Charts are <canvas> elements (Tableau, ECharts, Chart.js), SVG drawings
 * (Power BI, Highcharts, D3), pictures, or whole reports in a frame. This takes each one's pixels, has the extension
 * read and classify the text (OCR + the app's masking rules, in an offscreen document), and blurs what it flags.
 * Only a canvas may give its own pixels; everything else, frames from other sites included, is read in tab screenshots.
 *
 * The blur is drawn on an overlay canvas above each chart, not into the chart's own context: chart
 * libraries redraw on every hover, animation or resize, which would wipe it; WebGL canvases have no 2D
 * context to draw into; and the page's context state (transforms, clips) is not ours to change.
 * The "blur" first shrinks each region to a few pixels, so the glyph shapes are gone, not just softened:
 * a plain blur over known fonts can be reversed by brute force.
 */
import { ALLOW_WORDS } from '../shared/allowlist';
import { classify } from '../shared/classify';
import type { CaptureReply, MaskBox, OcrImage, OcrReply, ToBackground } from '../background/canvas-protocol';

/* ---------------- pure geometry (unit-tested) ---------------- */

export interface Rect { x: number; y: number; w: number; h: number }

/** How image pixels map onto the canvas's CSS box: css = image * scale + offset. `scaleY` when a chart is stretched. */
export interface ImageMap { scale: number; scaleY?: number; offX: number; offY: number }

export const toCss = (b: Rect, m: ImageMap): Rect => { const ky = m.scaleY ?? m.scale; return { x: b.x * m.scale + m.offX, y: b.y * ky + m.offY, w: b.w * m.scale, h: b.h * ky }; };

/**
 * The part of a canvas (CSS rect in the viewport) visible in a tab screenshot, in screenshot pixels,
 * and how those pixels map back onto the canvas. `ratio` = screenshot width / viewport width (zoom × DPR).
 */
export function cropForCanvas(rect: Rect, viewport: { w: number; h: number }, ratio: number): { crop: Rect; map: ImageMap } | null {
  const x0 = Math.max(0, rect.x), y0 = Math.max(0, rect.y);
  const x1 = Math.min(viewport.w, rect.x + rect.w), y1 = Math.min(viewport.h, rect.y + rect.h);
  if (x1 - x0 < 8 || y1 - y0 < 8) return null;
  const crop = { x: Math.floor(x0 * ratio), y: Math.floor(y0 * ratio), w: Math.ceil((x1 - x0) * ratio), h: Math.ceil((y1 - y0) * ratio) };
  return { crop, map: { scale: 1 / ratio, offX: crop.x / ratio - rect.x, offY: crop.y / ratio - rect.y } };
}

/** Boxes whose centre is not already inside a mask: what a re-check found that the first pass missed. */
export function uncovered(found: readonly Rect[], masks: readonly Rect[]): Rect[] {
  return found.filter((f) => {
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    return !masks.some((m) => cx >= m.x && cx <= m.x + m.w && cy >= m.y && cy <= m.y + m.h);
  });
}

/** Side of the square thumbnail compared to spot redraws. */
export const SIG = 64;

/**
 * Where two thumbnails (RGBA, size × size) differ, as a fraction of the canvas box with one cell of margin; null when
 * nothing changed. Any pixel that moved by more than `threshold` in a channel counts, so one new label in an empty part
 * of a chart is found (an average over the whole chart would hide it).
 */
export function changedBox(a: ArrayLike<number>, b: ArrayLike<number>, size = SIG, threshold = 24): Rect | null {
  if (a.length !== b.length || a.length !== size * size * 4) return { x: 0, y: 0, w: 1, h: 1 };
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) > threshold || Math.abs(a[i + 1] - b[i + 1]) > threshold || Math.abs(a[i + 2] - b[i + 2]) > threshold || Math.abs(a[i + 3] - b[i + 3]) > threshold) {
      const px = (i / 4) % size, py = Math.floor(i / 4 / size);
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
    }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(size - 1, x1 + 1); y1 = Math.min(size - 1, y1 + 1);
  return { x: x0 / size, y: y0 / size, w: (x1 - x0 + 1) / size, h: (y1 - y0 + 1) / size };
}

/** Union of two boxes (either may be null). */
export const unionBox = (a: Rect | null, b: Rect | null): Rect | null => {
  if (!a || !b) return a || b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

export const meets = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** What is left of some boxes once `hole` is taken out of them. Slivers thinner than `min` are dropped. */
export function subtract(boxes: readonly Rect[], hole: Rect, min = 0): Rect[] {
  return boxes.flatMap((b) => {
    const x0 = Math.max(b.x, hole.x), y0 = Math.max(b.y, hole.y), x1 = Math.min(b.x + b.w, hole.x + hole.w), y1 = Math.min(b.y + b.h, hole.y + hole.h);
    if (x1 <= x0 || y1 <= y0) return [b];
    return [
      { x: b.x, y: b.y, w: b.w, h: y0 - b.y }, { x: b.x, y: y1, w: b.w, h: b.y + b.h - y1 },
      { x: b.x, y: y0, w: x0 - b.x, h: y1 - y0 }, { x: x1, y: y0, w: b.x + b.w - x1, h: y1 - y0 },
    ].filter((p) => p.w > min && p.h > min);
  });
}

/**
 * The part of a chart a screenshot can vouch for, relative to the chart: what is visible (`clip`), less a margin along
 * every edge where scrolling would show more of it, since a word cut in two there is not read. `reach`: as much of the
 * chart as scrolling can show. null when nothing is left.
 */
export function readPart(rect: Rect, clip: Rect, reach: Rect = rect, marginX = 160, marginY = 32): Rect | null {
  const x0 = clip.x + (clip.x > reach.x + 0.5 ? marginX : 0), x1 = clip.x + clip.w - (clip.x + clip.w < reach.x + reach.w - 0.5 ? marginX : 0);
  const y0 = clip.y + (clip.y > reach.y + 0.5 ? marginY : 0), y1 = clip.y + clip.h - (clip.y + clip.h < reach.y + reach.h - 0.5 ? marginY : 0);
  return x1 - x0 < 1 || y1 - y0 < 1 ? null : { x: x0 - rect.x, y: y0 - rect.y, w: x1 - x0, h: y1 - y0 };
}

/** Whether reading `part` shows something worth a reading: a whole hidden piece, or a good stretch of one. */
export function worthReading(hidden: readonly Rect[], part: Rect, stretch = 24): boolean {
  return hidden.some((b) => {
    const w = Math.min(b.x + b.w, part.x + part.w) - Math.max(b.x, part.x), h = Math.min(b.y + b.h, part.y + part.h) - Math.max(b.y, part.y);
    return w > 0 && h > 0 && w >= Math.min(stretch, b.w - 1) && h >= Math.min(stretch, b.h - 1);
  });
}

/** Mean absolute difference of two equal-length pixel arrays, 0–255. */
export function pixelDelta(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return 255;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return a.length ? d / a.length : 0;
}

/* ---------------- page side ---------------- */

const KEY = '__vaultsnipCanvas';
const MIN_W = 40, MIN_H = 20;
/** What can show a chart. Pictures and SVG drawings without text are also used for icons, so those count from this size. */
const KINDS = 'canvas,svg,img,iframe,frame,object,embed';
const PICTURE_W = 120, PICTURE_H = 60;
// How often charts are checked for redraws (a 32×32 thumbnail each): the longest new text can show before it is hidden.
const WATCH_MS = 300;
// A chart whose pixels the page does not give away (WebGL, or a picture from another site in it) can only be watched with
// tab screenshots. Chrome allows two a second; SHOT_GAP_MS keeps every capture within that.
const TAB_WATCH_MS = 1000, SHOT_GAP_MS = 550;
// A screenshot's thumbnails are finer: the chart may fill the whole screen.
const TAB_SIG = 128;
const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 };

interface Target {
  /** The chart: a canvas, an SVG drawing, a picture or a frame. */
  canvas: Element;
  overlay: HTMLCanvasElement;
  /** Masks in CSS pixels relative to the canvas box, with the source pixels behind each. */
  masks: { box: Rect; img: HTMLImageElement; map: ImageMap }[];
  /** For an SVG: the words in it that are not safe, taken from the page itself, so no picture is needed to hide them. */
  words: Rect[];
  size: { w: number; h: number };
  signature: Uint8ClampedArray | null;
  busy: boolean;
  /** The parts of the chart that changed or were never read (fractions of its box), hidden until read (fail closed). */
  cover: Rect[];
  /** Its own pixels cannot be read, so it is read and watched in tab screenshots. */
  opaque: boolean;
  /** For an opaque chart: how each part looked when it was last read, at `refScale` pixels per CSS pixel. */
  ref: HTMLCanvasElement | null;
  refScale: number;
  /** Read at least once. */
  read: boolean;
  /** Where it was at the last look: it is not read while it moves. */
  at: Rect | null;
  /** Failed reads since the chart was covered; after 3 it waits for the user to run the blur again. */
  tries: number;
  /** Counts the changes the page announced (new text in an SVG, a picture or frame that loaded again). */
  rev: number;
  /** Looked at a second time since it was last read. */
  checked: boolean;
}

interface State { stop(): void }

/** One canvas image sent for OCR. `fromTab`: cropped from a tab screenshot (so it shows any overlay on top). */
interface Shot {
  c: Element; image: OcrImage; map: ImageMap; fromTab: boolean;
  rev: number;
  /** The chart's size when the picture was taken, and its thumbnail then: what was read, not what it shows by the time the reading ends. */
  size: { w: number; h: number };
  signature: Uint8ClampedArray | null;
  /** The part this picture can vouch for, relative to the chart (CSS pixels); null: none. */
  part: Rect | null;
  pixels?: HTMLCanvasElement;
}

const send = <T>(msg: ToBackground): Promise<T> => chrome.runtime.sendMessage(msg);

function allCharts(root: Document | ShadowRoot | Element, out: Element[] = [], visit: (root: Node) => void = () => {}): Element[] {
  visit(root);
  root.querySelectorAll(KINDS).forEach((c) => out.push(c));
  if (root instanceof Element && root.shadowRoot) allCharts(root.shadowRoot, out, visit);
  root.querySelectorAll('*').forEach((el) => { if (el.shadowRoot) allCharts(el.shadowRoot, out, visit); });
  return out;
}

const isCanvas = (c: Element): c is HTMLCanvasElement => c instanceof HTMLCanvasElement;
/** A page inside the page: what happens in it is not announced, and it can scroll without this page knowing. */
const isFrame = (c: Element) => /^(iframe|frame|object|embed)$/.test(c.localName);

/** A chart's box in the viewport. An SVG told to show what overflows it is as large as what it draws. */
function boxOf(c: Element): Rect {
  const r = c.getBoundingClientRect();
  let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
  if (c instanceof SVGSVGElement && getComputedStyle(c).overflow === 'visible') {
    for (const k of c.children) {
      const b = k.getBoundingClientRect();
      if (b.width || b.height) { x0 = Math.min(x0, b.left); y0 = Math.min(y0, b.top); x1 = Math.max(x1, b.right); y1 = Math.max(y1, b.bottom); }
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function visibleRect(c: Element): Rect | null {
  const plain = c.getBoundingClientRect();
  if (!plain.width && !plain.height) return null;
  const r = boxOf(c);
  if (r.w < MIN_W || r.h < MIN_H) return null;
  if (c instanceof SVGElement && c.ownerSVGElement) return null;   // part of a drawing that is read whole
  if ((c instanceof SVGElement || c.localName === 'img') && (r.w < PICTURE_W || r.h < PICTURE_H)
    && ![...c.querySelectorAll('text,foreignObject')].some((t) => /\S/.test(t.textContent ?? ''))) return null;
  const s = getComputedStyle(c);
  if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return null;
  return r;
}

/** Turned, mirrored or in perspective: its own pixels do not lie on the page the way they lie in the canvas. */
function turned(c: Element): boolean {
  for (let n: Node | null = c; n; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
    if (!(n instanceof Element)) continue;
    const s = getComputedStyle(n);
    if (s.rotate !== 'none' || s.perspective !== 'none') return true;
    if (s.transform === 'none') continue;
    const m = new DOMMatrixReadOnly(s.transform);
    if (!m.is2D || Math.abs(m.b) > 1e-3 || Math.abs(m.c) > 1e-3 || m.a <= 0 || m.d <= 0) return true;
  }
  return false;
}

/** Where a canvas's pixels lie inside its box (a border and padding push them in); null when that cannot be told. */
function pixelBox(c: HTMLCanvasElement): Rect | null {
  const s = getComputedStyle(c), r = c.getBoundingClientRect();
  if (s.objectFit !== 'fill' || turned(c)) return null;
  const n = (v: string) => parseFloat(v) || 0, kx = r.width / (c.offsetWidth || r.width), ky = r.height / (c.offsetHeight || r.height);
  const l = (n(s.borderLeftWidth) + n(s.paddingLeft)) * kx, t = (n(s.borderTopWidth) + n(s.paddingTop)) * ky;
  const w = r.width - l - (n(s.borderRightWidth) + n(s.paddingRight)) * kx, h = r.height - t - (n(s.borderBottomWidth) + n(s.paddingBottom)) * ky;
  return w > 1 && h > 1 ? { x: l, y: t, w, h } : null;
}

/** When a screenshot would not show this page, or not at the scale the charts are measured in (pinched larger). */
const blind = () => document.hidden || (window.visualViewport?.scale ?? 1) > 1.01;

interface Place { rect: Rect; clip: Rect; reach: Rect }
const meet = (a: Rect, x0: number, y0: number, x1: number, y1: number): Rect => {
  const x = Math.max(a.x, x0), y = Math.max(a.y, y0);
  return { x, y, w: Math.min(a.x + a.w, x1) - x, h: Math.min(a.y + a.h, y1) - y };
};
/**
 * Where a chart is, in viewport pixels: its box, the part on screen (inside the window and every element that clips or
 * scrolls it), and the part that scrolling could bring on screen. null when it is not on screen.
 */
function onScreen(c: Element): Place | null {
  const rect = visibleRect(c);
  if (!rect) return null;
  const page = document.scrollingElement ?? document.documentElement, INF = 1e7;
  const fixed = (axis: 'overflowX' | 'overflowY', more: boolean) => !more || [document.documentElement, document.body].some((e) => e && /hidden|clip/.test(getComputedStyle(e)[axis]));
  const noX = fixed('overflowX', page.scrollWidth > innerWidth), noY = fixed('overflowY', page.scrollHeight > innerHeight);
  let clip = meet(rect, 0, 0, innerWidth, innerHeight), reach = meet(rect, noX ? 0 : -INF, noY ? 0 : -INF, noX ? innerWidth : INF, noY ? innerHeight : INF);
  // an absolutely placed element is clipped only from the element it is placed against upwards, a fixed one by the window
  let position = getComputedStyle(c).position;
  for (let n: Node | null = c.parentNode; n && position !== 'fixed'; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
    if (!(n instanceof Element) || n === document.body || n === document.documentElement) continue;
    const s = getComputedStyle(n), holds = s.position !== 'static' || s.transform !== 'none';
    if (position === 'absolute' && !holds) continue;
    position = s.position;
    // an inline box clips nothing, whatever its overflow says; taking it for one would leave the chart uncovered
    if ((s.overflowX === 'visible' && s.overflowY === 'visible') || s.display === 'inline' || s.display === 'contents') continue;
    const b = n.getBoundingClientRect(), x = s.overflowX !== 'visible', y = s.overflowY !== 'visible';
    clip = meet(clip, x ? b.left : -INF, y ? b.top : -INF, x ? b.right : INF, y ? b.bottom : INF);
    const hx = /hidden|clip/.test(s.overflowX), hy = /hidden|clip/.test(s.overflowY);
    reach = meet(reach, hx ? b.left : -INF, hy ? b.top : -INF, hx ? b.right : INF, hy ? b.bottom : INF);
  }
  return clip.w < 8 || clip.h < 8 ? null : { rect, clip, reach };
}
const inked = (sig: Uint8ClampedArray | null) => !!sig && sig.some((v, i) => i % 4 === 3 && v > 0);
function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = dataUrl; });
}

/** Small grey-level thumbnail, for noticing a redraw. null when the canvas cannot be read (tainted). */
function signature(c: Element): Uint8ClampedArray | null {
  if (!isCanvas(c)) return null;
  try {
    const t = document.createElement('canvas');
    t.width = SIG; t.height = SIG;
    const ctx = t.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(c, 0, 0, SIG, SIG);
    return ctx.getImageData(0, 0, SIG, SIG).data;
  } catch {
    return null;
  }
}

/** The colour behind a chart: the nearest opaque background, white if there is none. */
function behind(c: Element): string {
  for (let n: Node | null = c; n; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
    if (!(n instanceof Element)) continue;
    const s = getComputedStyle(n).backgroundColor;
    if (/^rgb\(/.test(s)) return s;
  }
  return '#fff';
}

const ALLOW = new Set(ALLOW_WORDS), seenWords = new Map<string, boolean>();
function isSensitive(word: string): boolean {
  let v = seenWords.get(word);
  if (v === undefined) { if (seenWords.size > 5000) seenWords.clear(); seenWords.set(word, v = !!classify(word, { allow: ALLOW })); }
  return v;
}
/** The words of an SVG's own text that are not safe, as boxes relative to the drawing. Same rules as the reader's words. */
function svgWords(c: Element, limit = Infinity): Rect[] | null {
  if (!(c instanceof SVGElement)) return [];
  const at = boxOf(c), out: Rect[] = [], range = document.createRange();
  const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  let n: Node | null, count = 0;
  while ((n = walk.nextNode())) {
    const text = n.nodeValue ?? '', p = n.parentElement;
    if (!/\S/.test(text) || !p || /^(title|desc|style|script|metadata)$/.test(p.localName)) continue;
    if (++count > limit) return null;
    for (const m of text.matchAll(/\S+/g)) {
      if (!isSensitive(m[0])) continue;
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      let b = range.getBoundingClientRect();
      if (!b.width || !b.height) b = p.getBoundingClientRect();
      if (b.width && b.height) out.push({ x: b.left - at.x - 2, y: b.top - at.y - 1, w: b.width + 4, h: b.height + 2 });
    }
  }
  return out;
}

/** The canvas's own pixels, on the colour behind it, or null when they cannot be read: tainted by cross-origin images, or WebGL that reads back blank. */
function ownPixels(c: Element): { url: string; sig: Uint8ClampedArray; at: Rect } | null {
  if (!isCanvas(c)) return null;
  try {
    const at = pixelBox(c);
    if (!at) return null;
    const sig = signature(c);
    if (!sig || !inked(sig)) return null; // fully transparent: WebGL without preserveDrawingBuffer
    // Many charts are drawn on nothing, and light text on a dark page would be lost on white. The blur is made from this
    // picture too, and a see-through one would let the text show through it.
    const flat = document.createElement('canvas'); flat.width = c.width; flat.height = c.height;
    const x = flat.getContext('2d')!;
    x.fillStyle = behind(c); x.fillRect(0, 0, c.width, c.height);
    x.drawImage(c, 0, 0);
    return { url: flat.toDataURL('image/png'), sig, at };
  } catch {
    return null;
  }
}

/** Thumbnail of part of a picture, with the boxes in `hide` (our own blur, covers and badge) painted out. */
function thumb(src: HTMLCanvasElement, x: number, y: number, w: number, h: number, hide: readonly Rect[]): Uint8ClampedArray {
  const full = document.createElement('canvas'); full.width = w; full.height = h;
  const f = full.getContext('2d')!;
  f.fillStyle = '#808080'; f.fillRect(0, 0, w, h);
  f.drawImage(src, -x, -y);
  hide.forEach((b) => f.fillRect(b.x, b.y, b.w, b.h));
  const t = document.createElement('canvas'); t.width = TAB_SIG; t.height = TAB_SIG;
  const c = t.getContext('2d', { willReadFrequently: true })!;
  c.imageSmoothingQuality = 'high';
  c.drawImage(full, 0, 0, TAB_SIG, TAB_SIG);
  return c.getImageData(0, 0, TAB_SIG, TAB_SIG).data;
}

/** `bare`: for the screenshot that reads a chart again, without the covers, and with the blur only where nothing changed. */
function paint(t: Target, bare = false): void {
  const box = boxOf(t.canvas), r = { width: box.w, height: box.h };
  const dpr = devicePixelRatio || 1;
  const o = t.overlay;
  o.width = Math.max(1, Math.round(r.width * dpr));
  o.height = Math.max(1, Math.round(r.height * dpr));
  const ctx = o.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, r.width, r.height);
  const tiny = document.createElement('canvas');
  const tctx = tiny.getContext('2d')!;
  const covers = t.cover.map((c) => ({ x: c.x * r.width, y: c.y * r.height, w: c.w * r.width, h: c.h * r.height }));
  for (const { box, img, map } of bare ? t.masks.filter((m) => !covers.some((c) => meets(c, m.box))) : t.masks) {
    // Source pixels behind the box, in image coordinates.
    const ky = map.scaleY ?? map.scale, sx = (box.x - map.offX) / map.scale, sy = (box.y - map.offY) / ky;
    const sw = box.w / map.scale, sh = box.h / ky;
    // About one pixel per 12 CSS px: text becomes a few colour blocks, with nothing left to recover.
    tiny.width = Math.max(1, Math.round(box.w / 12));
    tiny.height = Math.max(1, Math.round(box.h / 12));
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(img, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    // Opaque base first: a box can reach past the edge of the picture, where there is nothing to draw, and the blur has a
    // soft edge. Neither may let the text show through.
    ctx.fillStyle = '#c3c8cf';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, box.x, box.y, box.w, box.h);
    ctx.filter = `blur(${Math.max(2, Math.min(box.h, box.w) / 4)}px)`;
    ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, box.x - 4, box.y - 4, box.w + 8, box.h + 8);
    ctx.restore();
  }
  ctx.fillStyle = '#c3c8cf';
  for (const w of t.words) ctx.fillRect(w.x, w.y, w.w, w.h);
  if (bare) return;
  for (const c of covers) {
    ctx.fillStyle = '#8a9099';
    ctx.fillRect(c.x, c.y, c.w, c.h);
    if (c.w > 180 && c.h > 24) {
      ctx.fillStyle = '#fff';
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Hidden until VaultSnip reads it', c.x + c.w / 2, c.y + c.h / 2 + 4);
    }
  }
}

function start(): State {
  const host = document.createElement('vaultsnip-redactions');
  host.style.cssText = 'all:initial;position:fixed;inset:0;width:auto;height:auto;margin:0;border:0;padding:0;background:transparent;overflow:visible;pointer-events:none;z-index:2147483647;contain:strict;display:block;';
  const shadow = host.attachShadow({ mode: 'closed' });
  document.documentElement.appendChild(host);
  // A chart shown full screen, or in a dialog, is drawn above everything else on the page, whatever its z-index. As a
  // popover the blur is drawn there too, on top when it is shown last: so it is shown again whenever one of those opens.
  host.popover = 'manual';
  let above = new Set<Element>();
  const raise = () => { try { if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); } catch { /* not connected: the page removed it */ } };
  const keepAbove = () => {
    const now = new Set([...document.querySelectorAll(':modal,:popover-open,:fullscreen')].filter((e) => e !== host));
    if ([...now].some((e) => !above.has(e)) || !host.matches(':popover-open')) raise();
    above = now;
  };
  raise();
  const onTop = (e: Event) => { if (e.target !== host) { raise(); keepAbove(); } };
  const TOP_EVENTS = ['fullscreenchange', 'toggle'] as const;
  TOP_EVENTS.forEach((t) => document.addEventListener(t, onTop, true));
  const badge = document.createElement('div');
  badge.style.cssText = 'position:fixed;right:12px;bottom:12px;font:12px/1.4 system-ui,sans-serif;background:#14181e;color:#fff;padding:6px 10px;border-radius:6px;opacity:.92;';
  shadow.appendChild(badge);
  const say = (s: string) => { badge.textContent = `VaultSnip: ${s}`; };

  const targets = new Map<Element, Target>();
  /** Canvases on the page that are not big enough to be a chart yet, or not shown. */
  const waiting = new Set<Element>();
  let stopped = false, started = false, lastTab = 0, lastWalk = 0, tabBusy = false, tabFails = 0, checking = false, nextCheck = 0;

  let lastShot = 0, queue: Promise<unknown> = Promise.resolve();
  /** One tab screenshot at a time, never more often than Chrome allows. `before` and `after` run right around it. */
  function capture<T>(before: () => T | Promise<T>, after: () => void = () => {}): Promise<{ shot: HTMLImageElement; was: T }> {
    const run = async () => {
      const wait = lastShot + SHOT_GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      let cap: CaptureReply, was: T;
      try { was = await before(); lastShot = Date.now(); cap = await send<CaptureReply>({ type: 'vs-canvas-capture' }); } finally { lastShot = Date.now(); after(); }
      if (!cap.ok) throw new Error(cap.error);
      return { shot: await loadImage(cap.dataUrl), was };
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }
  const place = (cs: Element[]) => new Map(cs.map((c) => [c, onScreen(c)]));
  const sameBox = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;

  /** Reads one batch of canvases: own pixels where possible, otherwise one tab screenshot cropped per canvas. */
  async function snapshot(cs: Element[]): Promise<Shot[]> {
    const shots: Shot[] = [];
    const needTab: Element[] = [];
    for (const c of cs) {
      const own = ownPixels(c);
      const r = boxOf(c), t = target(c);
      t.opaque = !own;
      if (own && isCanvas(c)) shots.push({ c, rev: t.rev, image: { id: String(shots.length), dataUrl: own.url }, map: { scale: own.at.w / c.width, scaleY: own.at.h / c.height, offX: own.at.x, offY: own.at.y }, fromTab: false,
        size: { w: r.w, h: r.h }, signature: own.sig, part: { x: 0, y: 0, w: r.w, h: r.h } });
      else needTab.push(c);
    }
    if (needTab.length) shots.push(...(await fromTab(needTab, shots.length, true)));
    return shots;
  }

  /** `bare`: without our covers, to read what is under them; otherwise the page as it is seen. */
  async function fromTab(cs: Element[], idBase: number, bare: boolean): Promise<Shot[]> {
    const out: Shot[] = [];
    if (blind() || !cs.some((c) => onScreen(c))) return out;
    // The badge could sit over chart text; hide it for the screenshot so that text is read too.
    // A chart hidden after a change is captured without its cover (for a frame or two), or its new text could not be read.
    const covers = bare ? cs.map((c) => targets.get(c)).filter((t): t is Target => !!t && t.cover.length > 0) : [];
    const revs = new Map<Element, number>();
    const { shot, was } = await capture(async () => {
      badge.style.visibility = 'hidden';
      covers.forEach((t) => paint(t, true));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      cs.forEach((c) => revs.set(c, targets.get(c)?.rev ?? 0));
      return place(cs);
    }, () => { badge.style.visibility = ''; covers.forEach((t) => paint(t)); });
    if (blind()) return out;   // the user went to another tab: the picture may be of that one, and is dropped
    const ratio = shot.naturalWidth / innerWidth;
    for (const c of cs) {
      const at = was.get(c), now = onScreen(c);
      // moved while the picture was taken: where its text sits is not known, so it is left for the next try
      if (!at || !now || !sameBox(at.rect, now.rect) || !sameBox(at.clip, now.clip)) continue;
      const cut = cropForCanvas(at.rect, { w: innerWidth, h: innerHeight }, ratio);
      if (!cut) continue;
      const t = document.createElement('canvas');
      t.width = cut.crop.w; t.height = cut.crop.h;
      t.getContext('2d')!.drawImage(shot, cut.crop.x, cut.crop.y, cut.crop.w, cut.crop.h, 0, 0, cut.crop.w, cut.crop.h);
      out.push({ c, rev: revs.get(c) ?? 0, image: { id: String(idBase + out.length), dataUrl: t.toDataURL('image/png') }, map: cut.map, fromTab: true,
        size: { w: at.rect.w, h: at.rect.h }, signature: null, part: readPart(at.rect, at.clip, at.reach), pixels: t });
    }
    return out;
  }

  async function ocr(images: OcrImage[]) {
    const r = await send<OcrReply>({ type: 'vs-canvas-ocr', images });
    if (!r.ok) throw new Error(r.error);
    r.results.forEach((x) => { if (x.unread) host.dataset.unread = x.unread; });   // the text-region check's last word, for diagnosis
    return new Map(r.results.map((x) => [x.id, x]));
  }

  function target(c: Element): Target {
    let t = targets.get(c);
    if (!t) {
      const overlay = document.createElement('canvas');
      overlay.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;';
      shadow.insertBefore(overlay, badge);
      // a frame can scroll or open another page without this page being told, and would show it for a moment: the blur
      // keeps clicks and scrolling out of it (the page itself still scrolls)
      if (isFrame(c)) { overlay.style.pointerEvents = 'auto'; overlay.style.cursor = 'not-allowed'; overlay.title = 'This embedded content is frozen while the VaultSnip blur is on. Run the blur again to remove it.'; }
      const r = boxOf(c);
      t = { canvas: c, overlay, masks: [], size: { w: r.w, h: r.h }, rev: 0, checked: true, words: [], signature: null, busy: false, cover: [], tries: 0, opaque: false, ref: null, refScale: 1, read: false, at: null };
      targets.set(c, t);
      takeWords(t);
    }
    return t;
  }

  const frac = (b: Rect, s: { w: number; h: number }): Rect => ({ x: b.x / s.w, y: b.y / s.h, w: b.w / s.w, h: b.h / s.h });
  const css = (b: Rect, s: { w: number; h: number }): Rect => ({ x: b.x * s.w, y: b.y * s.h, w: b.w * s.w, h: b.h * s.h });
  const inside = (b: Rect, p: Rect) => { const x = b.x + b.w / 2, y = b.y + b.h / 2; return x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h; };

  async function scan(cs: Element[]): Promise<void> {
    const todo = cs.filter((c) => !targets.get(c)?.busy);
    todo.forEach((c) => { target(c).busy = true; });
    let again = false;
    try {
      const shots = await snapshot(todo);
      // a chart that could not be pictured (off screen, or moving) has not been read: hidden until it is
      for (const c of todo) { const t = target(c); if (!t.read && !t.cover.length && !shots.some((s) => s.c === c)) { t.cover = [WHOLE]; paint(t); } }
      if (!shots.length) return;
      for (const s of shots) {
        let results: Awaited<ReturnType<typeof ocr>>;
        // one at a time, so each chart is blurred as soon as it has been read, and one that fails holds up no other
        try { results = await ocr([s.image]); } catch (e) { failed([s.c], e); continue; }
        const t = targets.get(s.c);
        if (!t) continue;   // the chart left the page meanwhile
        const img = await loadImage(s.image.dataUrl);
        const found = (results.get(s.image.id)?.boxes ?? []).map((b: MaskBox) => ({ box: toCss(b, s.map), img, map: s.map }));
        // the masks over the part just read are replaced; those over parts out of view stay
        const part = s.part, sameSize = Math.abs(t.size.w - s.size.w) <= 1 && Math.abs(t.size.h - s.size.h) <= 1;
        const kept = s.fromTab && sameSize ? t.masks.filter((m) => (!part || !inside(m.box, part)) && uncovered([m.box], found.map((f) => f.box)).length) : [];
        t.masks = [...kept, ...found];
        t.size = s.size;   // if it was resized since, the next frame sees the difference and reads it again
        const left = t.read || t.cover.length ? t.cover : [WHOLE];
        t.cover = part ? subtract(left, frac(part, s.size), 0.5 / Math.max(s.size.w, s.size.h)) : left;
        t.signature = s.signature;
        t.read = true;
        t.tries = 0;
        t.checked = false;
        if (t.rev !== s.rev) t.cover = [WHOLE];   // it changed after the picture was taken
        if (s.pixels) { remember(t, s); again = true; }
        else {
          // the chart may have been drawn again while this picture of it was being read: that part has not been read
          const now = signature(s.c), box = now && s.signature ? changedBox(now, s.signature) : WHOLE;
          if (box) t.cover = [...t.cover, box];
        }
        paint(t);
        t.busy = false;
      }
    } finally {
      todo.forEach((c) => { const t = targets.get(c); if (t) t.busy = false; });
      if (again) lastTab = 0;   // look at once whether a chart read from a screenshot changed meanwhile
      report();
    }
  }

  /** Keeps how an opaque chart looked when it was read, to compare later screenshots with. */
  function remember(t: Target, s: Shot): void {
    const k = 1 / s.map.scale, w = Math.max(1, Math.ceil(s.size.w * k)), h = Math.max(1, Math.ceil(s.size.h * k));
    if (!t.ref || t.ref.width !== w || t.ref.height !== h) { t.ref = document.createElement('canvas'); t.ref.width = w; t.ref.height = h; }
    t.refScale = k;
    t.ref.getContext('2d')!.drawImage(s.pixels!, Math.round(s.map.offX * k), Math.round(s.map.offY * k));
  }

  /** Some of it is hidden that the user could bring on screen. */
  function stillHidden(t: Target): boolean {
    const at = t.cover.length && t.opaque && t.read ? onScreen(t.canvas) : null;
    if (!at) return t.cover.length > 0;
    const { rect, reach } = at;
    return t.cover.some((c) => { const b = css(c, { w: rect.w, h: rect.h }), m = meet(b, reach.x - rect.x, reach.y - rect.y, reach.x - rect.x + reach.w, reach.y - rect.y + reach.h); return m.w > 1 && m.h > 1; });
  }

  /** What the badge says once the first reading is over: charts still hidden are never counted as read. */
  function report(): void {
    if (!started || stopped) return;
    const all = [...targets.values()].filter((t) => visibleRect(t.canvas)), hidden = all.filter(stillHidden), n = all.reduce((a, t) => a + t.words.length + t.masks.filter((m) => uncovered([m.box], t.words).length).length, 0);
    const charts = (k: number) => `${k} chart${k === 1 ? '' : 's'}`;
    host.dataset.masks = String(n);
    host.dataset.hidden = String(hidden.length);
    if (hidden.some((t) => t.tries > 0)) return;   // the failure stays on the badge
    host.dataset.state = 'done';
    delete host.dataset.error;
    if (!all.length) return say('no charts found. Text outside charts is not blurred: use the toolbar button to mask a snip of the whole tab.');
    say(`blurred ${n} item${n === 1 ? '' : 's'} in ${charts(all.length - hidden.length)}.`
      + (hidden.length ? ` ${charts(hidden.length)} hidden, in whole or in part, until read: scroll to ${hidden.length === 1 ? 'it' : 'them'}.` : '') + ' Text outside charts is not blurred. Run again to remove.');
  }

  /**
   * Independent re-check, as the app's verification gate: screenshot the page WITH the overlays, read each
   * chart again, and mask anything flagged that is still readable outside the masks.
   */
  async function verify(which: (t: Target) => boolean = () => true): Promise<number> {
    const list = [...targets.values()].filter((t) => !t.busy && which(t) && onScreen(t.canvas));
    if (!list.length) return 0;
    const revs = new Map(list.map((t) => [t, t.signature]));
    const shots = await fromTab(list.map((t) => t.canvas), 0, false);
    let added = 0;
    for (const s of shots) {
      const results = await ocr([s.image]), t = targets.get(s.c);
      // read again meanwhile, or resized: this picture is out of date, and that reading gets a check of its own
      if (!t || t.busy || revs.get(t) !== t.signature || Math.abs(t.size.w - s.size.w) > 1 || Math.abs(t.size.h - s.size.h) > 1) continue;
      t.checked = true;
      const found = (results.get(s.image.id)?.boxes ?? []).map((b) => toCss(b, s.map));
      const missed = uncovered(found, [...t.masks.map((m) => m.box), ...t.words, ...t.cover.map((b) => css(b, s.size))]);
      if (!missed.length) continue;
      const img = await loadImage(s.image.dataUrl);
      t.masks.push(...missed.map((box) => ({ box, img, map: s.map })));
      paint(t);
      added += missed.length;
    }
    return added;
  }

  const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
  function failed(cs: Element[], e: unknown): void {
    if (stopped) return;
    cs.forEach((c) => { const t = targets.get(c); if (!t) return; t.tries++; if (!t.cover.length) { t.cover = [WHOLE]; paint(t); } });
    say(`a chart could not be read, so it stays hidden (${why(e)}). Run twice to retry.`);
    host.dataset.state = 'error';
    host.dataset.error = why(e);
  }

  // The part of a chart that changed may show new text: hide it at once, and show it again only after the chart has been
  // read. If the read fails, it stays hidden and the badge says so (fail closed). `boxes` default to the whole chart.
  function rescan(cs: Element[], boxes: Map<Element, Rect[]> = new Map()): void {
    const todo = cs.filter((c) => !targets.get(c)?.busy);
    if (!todo.length) return;
    todo.forEach((c) => {
      const t = target(c), add = boxes.get(c) ?? [WHOLE];
      // the changed parts join into one box; the parts never read stay as they are, so they are not drawn twice
      t.cover = add.reduce((left, b) => [...subtract(left, b), b], t.cover); paint(t);
    });
    report();
    scan(todo).catch((e) => failed(todo, e));
  }

  /** Takes in the charts that have appeared: hidden in the same frame, then read. */
  function enrol(): void {
    const ready = [...waiting].filter((c) => { if (!c.isConnected) { waiting.delete(c); return false; } return !!visibleRect(c); });
    ready.forEach((c) => waiting.delete(c));
    if (ready.length) rescan(ready);
  }
  const notice = (c: Element) => { if (!targets.has(c)) waiting.add(c); };
  /** The page says a chart was replaced: hidden at once, read by the next look. */
  function changed(t: Target): void {
    t.rev++;
    if (!t.read) return;   // not read yet: the count tells the reading under way that it is out of date
    t.cover = [WHOLE];
    t.tries = 0;
    paint(t);
    report();
  }
  /** Takes an SVG's words from the page again: new or moved text is hidden in the same frame, without reading a picture. */
  function takeWords(t: Target, limit?: number): void {
    const now = svgWords(t.canvas, limit);
    if (!now || (now.length === t.words.length && now.every((w, i) => sameBox(w, t.words[i])))) return;
    t.words = now;
    paint(t);
  }
  const drawingOf = (n: Node): Target | undefined => {
    let e: Element | null = n instanceof Element ? n : n.parentElement, t: Target | undefined;
    for (; e; e = e.parentElement) if (e instanceof SVGSVGElement) t = targets.get(e) ?? t;
    return t;
  };
  const observer = new MutationObserver((list) => {
    const drawings = new Set<Target>();
    for (const m of list) {
      const t = drawingOf(m.target);
      if (t) drawings.add(t);
      m.addedNodes.forEach((n) => {
        if (!(n instanceof Element) || n === host) return;
        if (n.matches(KINDS)) notice(n);
        allCharts(n).forEach(notice);
      });
    }
    drawings.forEach((t) => takeWords(t));
  });
  // a picture that changed its source, or a frame that opened another page
  const loaded = (e: Event) => { const t = e.target instanceof Element ? targets.get(e.target) : undefined; if (t) changed(t); };
  document.addEventListener('load', loaded, true);
  /** Every chart on the page, and every open shadow root watched for more. */
  function walk(): void {
    lastWalk = Date.now();
    allCharts(document, [], (root) => observer.observe(root, { childList: true, subtree: true, characterData: true })).forEach(notice);
  }

  // Keep overlays on their charts through scrolling, layout changes and redraws.
  const follow = () => {
    if (stopped) return;
    enrol();
    const resized: Element[] = [];
    for (const t of targets.values()) {
      const b = boxOf(t.canvas), r = { left: b.x, top: b.y, width: b.w, height: b.h, right: b.x + b.w, bottom: b.y + b.h };
      const shown = r.width >= MIN_W && r.height >= MIN_H && t.canvas.isConnected;
      t.overlay.style.display = shown ? '' : 'none';
      t.overlay.style.transform = `translate(${r.left}px,${r.top}px)`;
      t.overlay.style.width = `${r.width}px`;
      t.overlay.style.height = `${r.height}px`;
      // drawn only where the chart is: a chart scrolled out of its pane must not cover what is beside the pane
      const at = shown ? onScreen(t.canvas) : null;
      if (!at) t.overlay.style.display = 'none';
      else t.overlay.style.clipPath = `inset(${at.clip.y - r.top}px ${r.right - at.clip.x - at.clip.w}px ${r.bottom - at.clip.y - at.clip.h}px ${at.clip.x - r.left}px)`;
      if (at && t.canvas instanceof SVGElement) takeWords(t, 400);   // every frame, so the blur keeps up with text that moves; a huge drawing waits for the next look
      if (shown && !t.busy && (Math.abs(r.width - t.size.w) > 1 || Math.abs(r.height - t.size.h) > 1)) { t.size = { w: r.width, h: r.height }; t.masks = []; t.tries = 0; resized.push(t.canvas); }
    }
    if (resized.length) rescan(resized);
    requestAnimationFrame(follow);
  };

  /** Whether reading the chart now would show some of what is hidden. */
  function canRead(t: Target): boolean {
    if (!t.opaque) return true;
    if (blind()) return false;
    const at = onScreen(t.canvas), still = !!at && !!t.at && sameBox(at.rect, t.at);
    t.at = at && at.rect;
    const part = at && still ? readPart(at.rect, at.clip, at.reach) : null;
    return !!part && worthReading(t.cover.map((c) => css(c, { w: at!.rect.w, h: at!.rect.h })), part);
  }

  /** Compares the opaque charts on screen with how they looked when they were read. */
  async function watchTab(): Promise<void> {
    const list = [...targets.values()].filter((t) => t.opaque && t.ref && !t.busy && onScreen(t.canvas));
    if (!list.length || blind()) return;
    const { shot, was } = await capture(() => place(list.map((t) => t.canvas)));
    if (stopped || blind()) return;
    // everything drawn by us is painted out of both pictures, over neighbouring charts too: what changes under it is hidden
    // already, and two charts on top of each other would otherwise each take the other's blur for a change, for ever
    const ours = [...targets.values()].flatMap((t) => {
      const at = onScreen(t.canvas);
      return at ? [...t.masks.map((m) => m.box), ...t.words, ...t.cover.map((c) => css(c, { w: at.rect.w, h: at.rect.h }))].map((m) => meet({ ...m, x: m.x + at.rect.x, y: m.y + at.rect.y }, at.clip.x, at.clip.y, at.clip.x + at.clip.w, at.clip.y + at.clip.h)).filter((m) => m.w > 0 && m.h > 0) : [];
    });
    const k = shot.naturalWidth / innerWidth, b = badge.getBoundingClientRect(), changed = new Map<Element, Rect[]>();
    for (const t of list) {
      const at = was.get(t.canvas), now = onScreen(t.canvas);
      if (t.busy || !at || !now || !sameBox(at.rect, now.rect) || !sameBox(at.clip, now.clip) || !t.ref) continue;
      if (Math.abs(k - t.refScale) > 0.001) { changed.set(t.canvas, [WHOLE]); continue; }   // zoomed: nothing to compare with
      const { rect, clip } = at, x = Math.round((clip.x - rect.x) * k), y = Math.round((clip.y - rect.y) * k), w = Math.floor(clip.w * k), h = Math.floor(clip.h * k);
      const page = document.createElement('canvas'); page.width = w; page.height = h;
      page.getContext('2d')!.drawImage(shot, -Math.round(clip.x * k), -Math.round(clip.y * k));
      const hide = [...ours, { x: b.left, y: b.top, w: b.width, h: b.height }]
        .map((r) => ({ x: (r.x - rect.x - 2) * k - x, y: (r.y - rect.y - 2) * k - y, w: (r.w + 4) * k, h: (r.h + 4) * k }));
      const box = changedBox(thumb(page, 0, 0, w, h, hide), thumb(t.ref, x, y, w, h, hide), TAB_SIG);
      if (box) changed.set(t.canvas, [frac({ x: (x + box.x * w) / k, y: (y + box.y * h) / k, w: (box.w * w) / k, h: (box.h * h) / k }, { w: rect.w, h: rect.h })]);
    }
    if (changed.size) rescan([...changed.keys()], changed);
  }

  const watch = setInterval(() => {
    keepAbove();
    if (Date.now() - lastWalk > 2000) walk();   // a shadow root attached later is not announced
    const focus = document.activeElement;
    if (focus instanceof HTMLElement && targets.has(focus) && isFrame(focus)) focus.blur();   // no scrolling in it by keyboard either
    const boxes = new Map<Element, Rect[]>();
    for (const t of targets.values()) {
      if (!t.canvas.isConnected) { t.overlay.remove(); targets.delete(t.canvas); continue; }
      if (t.canvas instanceof SVGElement) takeWords(t);
      if (t.busy || !visibleRect(t.canvas)) continue;
      if (t.opaque && t.read && isCanvas(t.canvas) && inked(signature(t.canvas)) && pixelBox(t.canvas)) { boxes.set(t.canvas, [WHOLE]); continue; }   // it can be read directly now
      // still hidden (it was off screen, or a read failed): try again while it can be read
      if (t.cover.length) { if (t.tries < 3 && canRead(t)) boxes.set(t.canvas, []); continue; }
      if (!t.read || t.opaque) continue;   // (an opaque chart is compared in watchTab)
      const now = signature(t.canvas);
      const box = now && t.signature ? changedBox(now, t.signature) : WHOLE;
      if (box) boxes.set(t.canvas, [box]);
    }
    if (boxes.size) rescan([...boxes.keys()], boxes);
    // a chart read from its own pixels after a change gets the second look the first reading had: a screenshot, blur and all
    if (started && !checking && !blind() && Date.now() > nextCheck) {
      const due = (t: Target) => !t.checked && !t.opaque && !t.busy && !t.cover.length;
      if ([...targets.values()].some((t) => due(t) && onScreen(t.canvas))) {
        checking = true;
        verify(due).then(report, () => {}).finally(() => { checking = false; nextCheck = Date.now() + 1500; });
      }
    }
    if (started && !tabBusy && Date.now() - lastTab > TAB_WATCH_MS) {
      tabBusy = true;
      lastTab = Date.now();
      watchTab().then(() => { tabFails = 0; }, (e) => {
        // without screenshots a change in these charts would go unseen: after three in a row, hide them
        if (++tabFails < 3) return;
        tabFails = 0;
        failed([...targets.values()].filter((t) => t.opaque && onScreen(t.canvas)).map((t) => t.canvas), e);
      }).finally(() => { tabBusy = false; });
    }
  }, WATCH_MS);

  (async () => {
    walk();
    const cs = [...waiting].filter((c) => visibleRect(c));
    cs.forEach((c) => waiting.delete(c));
    let extra = 0;
    if (cs.length) {
      say(`reading text in ${cs.length} chart${cs.length > 1 ? 's' : ''} on this device…`);
      const first = scan(cs);
      requestAnimationFrame(follow);
      try { await first; } catch (e) { failed(cs, e); }
      say('checking again…');
      extra = await verify();
    } else requestAnimationFrame(follow);
    host.dataset.verifyAdded = String(extra);
    started = true;
    report();
  })().catch((e) => {
    started = true;
    say(`could not read the charts: ${why(e)}`);
    host.dataset.state = 'error';
    host.dataset.error = why(e);
  });

  return {
    stop() {
      stopped = true;
      clearInterval(watch);
      observer.disconnect();
      document.removeEventListener('load', loaded, true);
      TOP_EVENTS.forEach((t) => document.removeEventListener(t, onTop, true));
      host.remove();
    },
  };
}

/** Entry point: the background injects this file; running it again removes the redactions. */
export function toggle(): void {
  const w = window as unknown as Record<string, State | undefined>;
  const prev = w[KEY];
  if (prev) {
    prev.stop();
    w[KEY] = undefined;
  } else {
    w[KEY] = start();
  }
}
