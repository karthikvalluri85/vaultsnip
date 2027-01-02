/**
 * A name on a faint, busy or blurred background is often read in pieces ("A", "ro", "n"), and a piece that looks harmless
 * on its own would stay readable beside the masked one. So a mask over words grows along its line, letter by letter,
 * until a gap as wide as a space: it covers whole words or none. Ruled lines (an underline, a gridline) are not letters,
 * and a bar or a border stops it. Used by the app (buildMasks in web/app.js) and the chart blur (offscreen-ocr.ts).
 */
import type { Box } from './text-regions';

/** The left and right edge of the letters of the words a box touches, or null when it covers them already. */
export function wholeWord(px: { width: number; height: number; data: ArrayLike<number> }, g: Box): { x0: number; x1: number } | null {
  if (g.h < 4 || g.w < 2) return null;
  const { width: W, height: H, data: d } = px, h = g.h, x0 = Math.max(0, Math.round(g.x)), x1 = Math.min(W - 1, Math.round(g.x + g.w)), y0 = Math.max(0, Math.round(g.y)), y1 = Math.min(H - 1, Math.round(g.y + g.h));
  // the background: the median of a ring just outside the box, if most of the ring is close to it (a soft gradient is);
  // a narrow box inside a word has letters for half its ring, so then the median of the line around it
  const at = (x: number, y: number) => (y * W + x) * 4, ring: number[] = [], line: number[] = [], add = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < W && y < H) ring.push(at(x, y)); };
  for (let x = x0 - 2; x <= x1 + 2; x += 2) { add(x, y0 - 2); add(x, y1 + 2); }
  for (let y = y0; y <= y1; y += 2) { add(x0 - 2, y); add(x1 + 2, y); }
  for (let y = y0; y <= y1; y++) for (let x = Math.max(0, Math.round(x0 - h)); x <= Math.min(W - 1, x1 + h); x += 2) line.push(at(x, y));
  let bg = [0, 0, 0];
  const far = (i: number) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
  const steady = [ring, line].some((at) => { if (!at.length) return false; bg = [0, 1, 2].map(k => at.map((i) => d[i + k]).sort((a, b) => a - b)[at.length >> 1]); return at.filter((i) => far(i) < 60).length >= at.length * 0.6; });
  if (!steady) return null;
  // letters are told from the background by a share of the contrast of the text under the mask, so faint text counts too
  let most = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) most = Math.max(most, far(at(x, y)));
  if (most < 50) return null;
  const cut = Math.max(36, Math.min(90, most * 0.35)), reach = Math.round(h * 8), from = Math.max(0, x0 - reach), to = Math.min(W - 1, x1 + reach);
  // the rows of the letters: not a ruled line that runs through the box, and not the edge of a line above or below it
  const bands: number[][] = [];
  for (let y = y0; y <= y1; y++) {
    let ruled = false, any = false;
    for (let x = from, run = 0; x <= to + 1; x++) {
      if (x <= to && far(at(x, y)) > cut) { run++; if (x >= x0 && x <= x1) any = true; continue; }
      if (run >= h * 2.5 && x > x0 && x - run <= x1) ruled = true;
      run = 0;
    }
    if (ruled || !any) continue;
    const b = bands[bands.length - 1];
    if (b && y - b[b.length - 1] <= 2) b.push(y); else bands.push([y]);
  }
  const tallest = Math.max(0, ...bands.map(b => b.length)), lines = bands.filter(b => b.length >= tallest * 0.5);
  if (tallest < 3) return null;
  const inkedOn = (rows: number[]) => (x: number) => rows.some(y => far(at(x, y)) > cut);
  const above = Math.max(0, y0 - Math.round(h * 0.6)), below = Math.min(H - 1, y1 + Math.round(h * 0.6));
  const shape = (x: number) => { for (let y = above; y <= below; y++) if (far(at(x, y)) <= cut) return false; return true; };
  // (letters stand up to about a seventh of the line's height apart, words at least a quarter)
  const space = Math.max(2, Math.round(Math.min(h, tallest * 1.2) * 0.2));
  const walk = (inked: (x: number) => boolean, edge: number, step: number) => {
    let miss = 0, last = edge;
    for (let x = edge; miss <= space && (step > 0 ? x >= x0 : x <= x1) && !inked(x); x -= step) miss++;   // the edge may lie in the gap already
    for (let x = edge + step; x >= from && x <= to && miss <= space; x += step) {
      if (shape(x)) break;
      if (inked(x)) { last = x; miss = 0; } else miss++;
    }
    return last;
  };
  // (line by line: in a box over two lines, the letters of one would fill the spaces of the other)
  const on = lines.map(inkedOn), L = Math.min(...on.map(f => walk(f, x0, -1))), R = Math.max(...on.map(f => walk(f, x1, 1)));
  return L === x0 && R === x1 ? null : { x0: L, x1: R };
}
