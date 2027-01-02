import { describe, expect, it } from 'vitest';
import { meets, toCss } from '../../src/content/canvas-ocr';
import { wholeWord } from '../../src/shared/whole-word';

/** A white picture with dark strokes: each letter is a 4 px wide block, 10 px tall, with 2 px between letters. */
function picture(words: [x: number, letters: number][], extra: [number, number, number, number][] = []) {
  const width = 200, height = 30, data = new Uint8ClampedArray(width * height * 4).fill(255);
  const block = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.fill(20, (y * width + x) * 4, (y * width + x) * 4 + 3);
  };
  for (const [x, n] of words) for (let i = 0; i < n; i++) block(x + i * 6, 10, 4, 10);
  extra.forEach((e) => block(...e));
  return { width, height, data };
}

describe('wholeWord', () => {
  it('grows a mask over part of a word to the whole of it, and stops at the space', () => {
    const px = picture([[20, 5], [60, 6]]);
    const e = wholeWord(px, { x: 72, y: 8, w: 10, h: 14 })!;   // two letters inside the second word
    expect(e.x0).toBeLessThanOrEqual(60);
    expect(e.x0).toBeGreaterThan(50);
    expect(e.x1).toBeGreaterThanOrEqual(93);
    expect(e.x1).toBeLessThan(100);
  });
  it('leaves a mask that covers its word as it is', () => {
    expect(wholeWord(picture([[20, 5], [60, 6]]), { x: 57, y: 8, w: 42, h: 14 })).toBeNull();
  });
  it('is not led along an underline', () => {
    const e = wholeWord(picture([[20, 5], [60, 6]], [[10, 21, 150, 1]]), { x: 72, y: 8, w: 10, h: 15 })!;
    expect(e.x0).toBeGreaterThan(50);
    expect(e.x1).toBeLessThan(100);
  });
  it('sees nothing to grow on an empty picture', () => {
    expect(wholeWord(picture([]), { x: 20, y: 8, w: 30, h: 14 })).toBeNull();
  });
});

describe('chart geometry', () => {
  it('maps a stretched chart with its own scale in each direction', () => {
    expect(toCss({ x: 10, y: 20, w: 30, h: 40 }, { scale: 1, scaleY: 0.5, offX: 16, offY: 16 })).toEqual({ x: 26, y: 26, w: 30, h: 20 });
  });
  it('tells boxes that overlap from boxes side by side', () => {
    expect(meets({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true);
    expect(meets({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBe(false);
  });
});
