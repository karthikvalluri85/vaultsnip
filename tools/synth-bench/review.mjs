// Drives VaultSnip's own review step in headless Chromium, as a user would (developer tool, shared by the benchmarks):
// the app is served from web/, an image is dropped in, read on the device, masked by the current policy and checked.
// Returns what the on-device builder receives (the app's layoutInput(): masked words carry no text), the masks, and the
// pre-flight check's findings as kind, severity and box, without their text: that text is what the masks should have
// covered. Boxes are in the app's working pixels: width × height, which may be smaller than the file.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gz': 'application/gzip', '.wasm': 'application/wasm', '.css': 'text/css' };

/**
 * Starts the app and a browser; read(file) reviews one image in a fresh page; close() stops both. read(file, after)
 * also runs after(page) in that page once the review is done, and returns its result as `after` (the AI-path
 * benchmark asks the model there, with the app's own code).
 */
export async function reviewer() {
  // VAULTSNIP_WEB serves another build's web/ (to compare builds with the same harness)
  const web = process.env.VAULTSNIP_WEB || join(ROOT, 'web');
  const server = createServer(async (req, res) => {
    const file = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
    try { const body = await readFile(join(web, file)); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body); }
    catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;

  // One image in a fresh browser, as a user's tab would be: in a long run, one shared browser slowly degraded until
  // a page stalled while reading. A page that has not finished after TIMEOUT (a normal image takes under a minute) is
  // reported with the step it was stuck on, and the image is tried once more.
  const TIMEOUT = 180000;
  async function attempt(file, after) {
    const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    try {
      await page.goto(base);
      const t0 = Date.now();
      await page.setInputFiles('#file', file);
      // polled by time: animation frames can stop in a headless page
      try {
        await page.waitForFunction(() => /Check (passed|found)/.test(document.getElementById('status')?.textContent || ''), null, { timeout: TIMEOUT, polling: 1000 });
      } catch (e) {
        const at = await page.evaluate(() => document.getElementById('status')?.textContent?.trim()).catch(() => '?');
        throw new Error(`no result after ${TIMEOUT / 1000} s, stuck at "${at}"`);
      }
      const out = await page.evaluate(() => {
        const S = window.__DSC, input = S.test.layoutInput();
        return { width: input.image.width, height: input.image.height, words: input.words, masks: input.masks, gate: S.gate,
          // a finding for a whole column (web/lookagain.js) counts as its own boxes, never as the area between them
          findings: S.flags.flatMap((f) => (f.parts || [f]).map((b) => ({ type: f.type, severity: f.severity, look: f.look, x: b.x, y: b.y, w: b.w, h: b.h }))) };
      });
      out.ms = Date.now() - t0;
      if (after) out.after = await after(page);
      return out;
    } finally {
      await browser.close();
    }
  }
  async function read(file, after) {
    try { return await attempt(file, after); }
    catch (e) { console.warn(`  ! ${file}: ${e.message}; trying again`); return attempt(file, after); }
  }
  return { read, close: async () => { server.close(); } };
}
