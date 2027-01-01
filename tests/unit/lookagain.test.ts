/** What the check asks about (web/lookagain.js): names made of safe words, year-like values and QR codes. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ALLOW } from '../../src/shared/classify';

interface Box { x: number; y: number; w: number; h: number }
interface Word extends Box { text: string }
interface Found { kind: string; head: string; parts: Box[]; shown: string[] }
const g: { VSLook?: { nameColumns(w: Word[], safe: (w: Word) => boolean): Found[]; yearValues(w: Word[], now?: number): Found[]; qrCodes(i: { width: number; height: number; data: Uint8ClampedArray }): Box[] } } = {};
new Function('window', readFileSync(resolve(__dirname, '../../web/lookagain.js'), 'utf8'))(g);
const L = g.VSLook!;

/** Words of a table drawn at a fixed pitch: 8 px a letter, 16 px high, 30 px a row. */
const table = (rows: string[][], x0 = 40, y0 = 60, colW = 180, rowH = 30): Word[] => rows.flatMap((r, i) => r.flatMap((cell, c) => {
  let x = x0 + c * colW;
  return cell.split(' ').filter(Boolean).map((text) => { const w = { text, x, y: y0 + i * rowH, w: text.length * 8, h: 16 }; x += w.w + 5; return w; });
}));
const safe = (w: Word) => DEFAULT_ALLOW.has(w.text.toLowerCase());
const names = (rows: string[][]) => L.nameColumns(table(rows), safe);
const years = (rows: string[][]) => L.yearValues(table(rows), 2027);

describe('names made of safe words', () => {
  it('asks about Target, Delta and Best Buy under Customer, in one finding', () => {
    const f = names([['Customer', 'Status'], ['Target', 'Active'], ['Kestrel', 'Churned'], ['Delta', 'Active'], ['Best Buy', 'Overdue']]);
    expect(f).toHaveLength(1);
    expect(f[0].shown).toEqual(['Target', 'Delta', 'Best Buy']);
    expect(f[0].parts[2].w).toBeGreaterThan(50);   // "Best Buy" as one box
  });
  it.each(['Owner', 'Client Name', 'Account Manager', 'Customers', 'Assigned To', 'Full Name'])('reads "%s" as a column of names', (h) => {
    expect(names([['Region', h], ['EMEA', 'May Close'], ['APAC', 'April Price'], ['AMER', 'Will Banks']])).toHaveLength(1);
  });
  it.each(['Customer Segment', 'Account Status', 'Product Name', 'Region', 'Category', 'Lead Source'])('leaves "%s" alone', (h) => {
    expect(names([['Q1', h], ['Q2', 'Online'], ['Q3', 'Retail Store'], ['Q4', 'Direct']])).toEqual([]);
  });
  it('leaves totals, statuses, menus and KPI cards alone', () => {
    expect(names([['Customer', 'Sales'], ['Total', '10'], ['Other', '11'], ['Unknown', '12']])).toEqual([]);
    expect(names([['Customers'], ['Orders'], ['Products'], ['Reports']])).toEqual([]);   // a menu: nothing beside it
  });
  it('ends the table before a footer sentence further down', () => {
    const t = table([['Customer', 'Status'], ['Kestrel', 'x1'], ['Zenith', 'x2'], ['Orion', 'x3']]);
    const foot = 'Confidential internal use only'.split(' ').map((text, i) => ({ text, x: 40 + i * 100 - (i ? 40 : 0), y: 60 + 3 * 30 + 51, w: 60, h: 16 }));
    expect(L.nameColumns([...t, ...foot], safe)).toEqual([]);
  });
  it('ignores a joining word between hidden names, not a real part of one', () => {
    expect(names([['Customer', 'Status'], ['Grimes and Sonsby', 'Active'], ['Kestrel Group', 'Active'], ['Orion', 'Active']])).toEqual([]);
    expect(names([['Owner', 'Status'], ['Jordan West', 'Active'], ['Kestrel', 'Active']])[0].shown).toEqual(['West']);
  });
  it('asks nothing when every name is masked already', () => {
    expect(names([['Customer', 'Status'], ['Kestrel', 'Active'], ['Zenith', 'Active'], ['Orion', 'Active']])).toEqual([]);
  });
});

describe('year-like values', () => {
  it('asks about headcounts and years of birth', () => {
    const f = years([['Customer', 'Birth Year', 'Headcount'], ['A', '1987', '2048'], ['B', '1991', '1950'], ['C', '1975', '2011'], ['D', '1969', '2035']]);
    expect(f.map((x) => x.head).sort()).toEqual(['Birth Year', 'Headcount']);
    expect(f.every((x) => x.parts.length === 4)).toBe(true);
  });
  it('asks about one year-like number among other values', () => {
    expect(years([['Region', 'Orders'], ['EMEA', '1204'], ['APAC', '987'], ['AMER', '2048']])[0].shown).toEqual(['2048']);
  });
  it.each([
    ['a year column', [['Year', 'Sales'], ['2024', '10'], ['2025', '11'], ['2026', '12']]],
    ['years out of order under Launch Year', [['Product', 'Launch Year'], ['A', '2015'], ['B', '2021'], ['C', '2012']]],
    ['years counting down with no year header', [['Plan', 'Sales'], ['2026', '10'], ['2025', '11'], ['2024', '12']]],
    ['repeated years in a pivot', [['Plan', 'Quarter'], ['2025', 'Q1'], ['2025', 'Q2'], ['2026', 'Q1'], ['2026', 'Q2']]],
    ['years as column headings', [['Region', '2023', '2024', '2025', '2026'], ['EMEA', 'a', 'b', 'c', 'd']]],
    ['dates', [['Order', 'Updated'], ['A', '12 Mar 2024'], ['B', '3 Jan 2026'], ['C', '9 Sep 2021']]],
  ])('leaves %s alone', (_n, rows) => { expect(years(rows as string[][])).toEqual([]); });
  it('asks about a large figure on a card, not about a heading or a year on its own', () => {
    const body = table([['Region', 'Sales'], ['EMEA', 'x'], ['APAC', 'y'], ['AMER', 'z']], 40, 400);
    const card = [{ text: 'Headcount', x: 700, y: 60, w: 72, h: 16 }, { text: '2048', x: 700, y: 90, w: 90, h: 40 }];
    expect(L.yearValues([...body, ...card], 2027)).toHaveLength(1);
    expect(L.yearValues([...body, { text: 'Results', x: 40, y: 20, w: 150, h: 40 }, { text: '2026', x: 205, y: 20, w: 90, h: 40 }], 2027)).toEqual([]);
    expect(L.yearValues([...body, { text: 'Year', x: 700, y: 60, w: 40, h: 16 }, { text: '2026', x: 700, y: 90, w: 90, h: 40 }], 2027)).toEqual([]);
  });
});

/** The three targets and a seeded mix of modules between them: a QR code's look, without its contents. */
function code(opts: { m?: number; ink?: number; paper?: number; targets?: number; blank?: boolean } = {}) {
  const { m = 5, ink = 0, paper = 255, targets = 3, blank = false } = opts, N = 29, W = 400, H = 300, data = new Uint8ClampedArray(W * H * 4).fill(255);
  let s = 7; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const at = (i: number, j: number) => {
    const t = [[0, 0], [N - 7, 0], [0, N - 7]].slice(0, targets).find(([a, b]) => i >= a - 1 && i <= a + 7 && j >= b - 1 && j <= b + 7);
    if (!t) return blank ? 0 : +(rnd() > 0.5);
    const d = Math.max(Math.abs(i - t[0] - 3), Math.abs(j - t[1] - 3));
    return +(d <= 1 || d === 3);
  };
  for (let j = -4; j < N + 4; j++) for (let i = -4; i < N + 4; i++) {
    const v = i >= 0 && j >= 0 && i < N && j < N && at(i, j) ? ink : paper;
    for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const X = 100 + i * m + x, Y = 60 + j * m + y; if (X < W && Y < H && X >= 0 && Y >= 0) data.fill(v, (Y * W + X) * 4, (Y * W + X) * 4 + 3); }
  }
  return { img: { width: W, height: H, data }, box: { x: 100, y: 60, w: N * m, h: N * m } };
}
describe('QR codes', () => {
  it.each([[{}], [{ m: 2 }], [{ m: 3, ink: 255, paper: 20 }], [{ ink: 60, paper: 190 }]])('finds one, whole (%o)', (o) => {
    const { img, box } = code(o), f = L.qrCodes(img);
    expect(f).toHaveLength(1);
    expect(f[0].x).toBeLessThanOrEqual(box.x); expect(f[0].y).toBeLessThanOrEqual(box.y);
    expect(f[0].x + f[0].w).toBeGreaterThanOrEqual(box.x + box.w); expect(f[0].y + f[0].h).toBeGreaterThanOrEqual(box.y + box.h);
  });
  it('finds none in noise', () => {
    let s = 3; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const data = new Uint8ClampedArray(1200 * 1200 * 4);
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = rnd() * 255;
    expect(L.qrCodes({ width: 1200, height: 1200, data })).toEqual([]);
  });
  it('needs all three targets, and a busy middle', () => {
    expect(L.qrCodes(code({ targets: 2 }).img)).toEqual([]);
    expect(L.qrCodes(code({ blank: true }).img)).toEqual([]);   // three round icons in an L are not a code
  });
});
