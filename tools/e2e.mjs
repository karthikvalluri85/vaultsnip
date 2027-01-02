// End-to-end smoke test: serves web/ locally and drives the app in headless Chromium.
// The in-place replica itself is tested in tests/e2e/inplace.e2e.mjs.
// Usage: node tools/e2e.mjs        (first time: npx playwright install chromium)
// Set PW_CHROMIUM to a Chromium binary to use a preinstalled browser.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gz': 'application/gzip', '.wasm': 'application/wasm', '.css': 'text/css', '.mjs': 'text/javascript', '.pdf': 'application/pdf' };
// the site's security headers (web/_headers, as Cloudflare Pages serves them), so every check runs under the real policy
const HEADERS = Object.fromEntries((await readFile(join(web, '_headers'), 'utf8')).split(/\r?\n/).filter(l => /^\s+[\w-]+:/.test(l)).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]; }));
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  const file = path || 'index.html';
  try { const body = await readFile(join(web, file)); res.writeHead(200, { ...HEADERS, 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
// on GitHub Actions a failed check is also an annotation, readable on the run's page and through the checks API
const annotate = msg => { if (process.env.GITHUB_ACTIONS) console.log(`::error title=End-to-end::${String(msg).replace(/\r?\n/g, ' ').slice(0, 900)}`); };
const check = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) { failures++; annotate(msg); } };
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
const pageErrors = []; page.on('pageerror', e => pageErrors.push(e.message));
// anything the site's Content-Security-Policy blocks is a bug: the app must work entirely within it
const cspBlocked = []; page.on('console', m => { if (/Content Security Policy|Refused to (load|connect|execute|create|apply)/i.test(m.text())) cspBlocked.push(m.text().slice(0, 200)); });
// Zero-network promise, checked over the whole run: the app only talks to its own site.
const offsite = []; page.on('request', r => { const u = r.url(); if (!u.startsWith(base) && !/^(data|blob|about):/.test(u)) offsite.push(u); });
const wait = ms => page.waitForTimeout(ms);

try {
  const first = await page.goto(base);
  const csp = first.headers()['content-security-policy'] || '';
  check(/connect-src 'self' data: blob:;/.test(csp) && /script-src 'self' 'wasm-unsafe-eval';/.test(csp),
    'the page is served with its Content-Security-Policy: scripts from this site only, and it can reach only this site');
  await page.goto(base);
  console.log('Feedback');
  await page.locator('header [data-feedback]').click();
  check(await page.locator('#dlg-fb').evaluate(d => d.open), 'header Feedback opens the dialog');
  const diag = await page.locator('#fb-diag').textContent();
  check(/VaultSnip \d+\.\d+\.\d+/.test(diag) && /Step: Start screen/.test(diag), 'diagnostics include version and step');
  check(!/Website Performance|Organic|Paid search/.test(diag), 'diagnostics contain no dashboard text');
  await page.fill('#fb-text', 'Test report from e2e');
  const issue = await page.evaluate(() => VSFeedback.urlFor('bug', 'Map click is slow'));
  check(issue.includes('/issues/new?template=bug_report.yml') && issue.includes('what=Map+click+is+slow'), 'bug report prefills the GitHub issue form');
  check((await page.evaluate(() => VSFeedback.urlFor('masking', 'x'))).endsWith('/security/advisories/new'), 'masking reports go to the private route');
  check((await page.evaluate(() => VSFeedback.urlFor('idea', 'x'))).includes('/discussions/new?category=ideas'), 'ideas go to Discussions');
  check((await page.evaluate(() => VSFeedback.mailFor('bug', 'x'))).startsWith('mailto:'), 'email fallback is available');
  await page.keyboard.press('Escape');
  await page.evaluate(() => VSFeedback.problem(new Error('Simulated failure with sk-ant-abc123 and a@b.example'), 'Test'));
  check(await page.locator('.fb-toast').isVisible(), 'errors show a "Report this" prompt');
  const leaked = await page.evaluate(() => VSFeedback.context().error);
  check(!/sk-ant-abc123|a@b\.example/.test(leaked), 'keys and emails are scrubbed from error text');

  console.log('Redaction demo (on-device OCR)');
  await page.goto(base);
  await page.click('#btn-try');
  // record every progress figure shown while the demo is read and checked
  await page.evaluate(() => {
    window.__progress = [];
    new MutationObserver(() => { const m = /(\d+)%/.exec(document.getElementById('status-text').textContent); if (m) window.__progress.push(+m[1]); })
      .observe(document.getElementById('status-text'), { childList: true, characterData: true, subtree: true });
  });
  await page.locator('#samples .sample button').nth(0).click();
  await page.waitForFunction(() => { const g = document.querySelector('.gate'); return g && /Blocked|Review|Nothing found/.test(g.textContent) && !/Checking/.test(g.textContent); }, null, { timeout: 120000 });
  const prog = await page.evaluate(() => window.__progress);
  const drops = prog.filter((v, i) => i > 0 && v < prog[i - 1]).length;
  check(prog.length > 5 && drops === 0 && Math.max(...prog) >= 90, `reading and checking show one progress figure that only climbs (${prog.length} updates, ${prog[0]}% → ${prog[prog.length - 1]}%, ${drops} restarts)`);
  const gate = (await page.locator('.gate').textContent()).replace(/\s+/g, ' ').trim();
  check(/Blocked|Review|Nothing found/.test(gate), `the pre-flight check runs on the demo (${gate.slice(0, 40)}…)`);
  // the demo's safe labels ("pts", "internal", "UK") re-read in part or differently are not findings, and no axis tick
  // under a bar is read as a digit and masked
  const demo = await page.evaluate(() => { const S = window.__DSC; return { flags: S.flags.map(f => f.text), ticks: S.masks.filter(m => m.w < 12 && m.h < 12 && /^[\d|Il]+$/.test(m.text || '')).map(m => m.text) }; });
  check(!demo.flags.length && /Nothing found/.test(gate), `the demo's check finds nothing on its safe labels (${demo.flags.join(', ') || 'none'})`);
  check(!demo.ticks.length, `no axis tick is read as a digit and masked (${demo.ticks.join(', ') || 'none'})`);
  // and it catches readable text: with one number's mask taken away (not switched off by the user), the check finds it
  const caught = await page.evaluate(async () => {
    const S = window.__DSC, i = S.masks.findIndex(m => m.on && m.src === 'auto' && m.type === 'Number or money' && m.w > 30 && m.h > 14);
    const [m] = S.masks.splice(i, 1);
    document.getElementById('btn-recheck').click();
    let started = false;
    await new Promise(r => { const t = setInterval(() => { if (S.gate === 'running') started = true; else if (started) { clearInterval(t); r(); } }, 50); });
    const found = S.flags.some(f => f.x < m.x + m.w && f.x + f.w > m.x && f.y < m.y + m.h && f.y + f.h > m.y);
    S.masks.splice(i, 0, m); S.flags = []; S.test.updateGate();
    return { found, text: m.text, gate: S.gate };
  });
  check(caught.found, `pre-flight check catches readable text: a number left unmasked ("${caught.text}") becomes a finding`);
  check(await page.evaluate(() => (window.__DSC.masks || []).length > 20), 'sensitive text is masked');
  check(await page.evaluate(() => window.__DSC.ctx.state) === 'ready', `on-device name check ran on the demo (${await page.evaluate(() => window.__DSC.ctx.state)})`);
  const ctx = await page.evaluate(async () => {
    const S = window.__DSC, T = S.test, saved = S.words;
    const line = (y, text) => { let x = 10; return text.split(' ').map(t => { const w = { text: t, x, y, w: t.length * 7, h: 12, conf: 95 }; x += t.length * 7 + 6; return w; }); };
    S.words = [].concat(line(10, 'Owner: May Chen'), line(40, 'Revenue by Month'));
    await T.scoreContext();
    const masked = T.contextMasks().map(m => m.text);
    // a word the user marked "Safe to keep" is never masked by the name check (regression: a lost \w in the lookup)
    S.sessionAllow.add('may');
    const afterSafe = T.contextMasks().map(m => m.text);
    S.sessionAllow.delete('may');
    S.words = saved; await T.scoreContext();
    return { masked, afterSafe };
  });
  check(ctx.masked.includes('May') && !ctx.masked.includes('Month') && !ctx.masked.includes('Revenue'), `a safe word used as a name is masked in context, labels are not (${ctx.masked.join(', ') || 'none'})`);
  check(!ctx.afterSafe.includes('May'), 'a word marked "Safe to keep" is not masked by the name check');
  const unit = await page.evaluate(() => {
    const { classify, plausible } = window.__DSC.test;
    const w = (text, h, conf, ww) => ({ text, x: 0, y: 0, w: ww || h * text.length * 0.6, h, conf });
    const kept = plausible([w('Revenue', 12, 95), w('Orders', 12, 95), w('Users', 12, 93), w('$4.2M', 30, 96), w('ffi', 180, 40), w('Il', 120, 55)]).map(x => x.text);
    const ticks = plausible([w('Revenue', 12, 95), w('Orders', 12, 95), w('Users', 12, 93), w('1', 4, 57, 1), w('0', 5, 63, 1), w('7', 11, 88, 6)]).map(x => x.text);
    return { email: classify('ana@nor'), email2: classify('@example.com'), small: classify('9'), kept, ticks };
  });
  check(unit.email === 'Email' && unit.email2 === 'Email', 'partial email addresses are still masked (#8)');
  check(unit.small === 'Number or money', 'single-digit numbers are masked (#8)');
  check(unit.kept.includes('$4.2M') && !unit.kept.includes('ffi') && !unit.kept.includes('Il'), `chart shapes read as giant "words" are dropped, big KPI numbers kept (#9: ${unit.kept.join(', ')})`);
  check(!unit.ticks.includes('1') && !unit.ticks.includes('0') && unit.ticks.includes('7'), `one-pixel axis ticks read as "1" or "0" are dropped, a real small digit is kept (${unit.ticks.join(', ')})`);
  const wt = await page.evaluate(() => {
    const out = [];
    for (const [weight, fg, bg] of [[400, '#222', '#fff'], [700, '#222', '#fff'], [400, '#fff', '#2d3748'], [700, '#fff', '#2d3748']]) {
      const c = document.createElement('canvas'); c.width = 500; c.height = 60; const x = c.getContext('2d');
      x.fillStyle = bg; x.fillRect(0, 0, 500, 60); x.fillStyle = fg; x.font = `${weight} 20px sans-serif`; x.textBaseline = 'middle';
      const t = 'Kestrelmoor Therapeutics'; x.fillText(t, 10, 30);
      out.push(VSInpaint.styleFor(x.getImageData(0, 0, 500, 60).data, 500, 60, { x: 6, y: 14, w: x.measureText(t).width + 8, h: 32 }, false, t).weight);
    }
    return out;
  });
  check(wt[0] === 400 && wt[1] === 700 && wt[2] === 400 && wt[3] === 700, `the replica keeps bold text bold and regular text regular, dark on light and light on dark (${wt.join(', ')})`);
  const marks = await page.evaluate(() => {
    const T = window.__DSC.test, canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); draw(x); return x.getImageData(0, 0, w, h); };
    // a ticked checkbox, an empty one, a sparkline, and things that must stay text: a word, a digit in an outlined box
    const ticked = canvas(20, 24, x => { x.fillStyle = '#2f6fd6'; x.fillRect(3, 5, 14, 14); x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(6, 12); x.lineTo(9, 15); x.lineTo(14, 8); x.stroke(); });
    const empty = canvas(20, 24, x => { x.strokeStyle = '#8a8f98'; x.lineWidth = 1; x.strokeRect(3.5, 5.5, 13, 13); });
    const spark = canvas(60, 24, x => { x.strokeStyle = '#7b5bd6'; x.lineWidth = 1.5; x.beginPath(); [[0, 20], [8, 6], [16, 18], [24, 10], [32, 21], [40, 4], [48, 15], [59, 9]].forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); });
    const word = canvas(80, 24, x => { x.fillStyle = '#222'; x.font = '13px sans-serif'; x.textBaseline = 'middle'; x.fillText('+2.3 pts', 4, 12); });
    const boxed = canvas(20, 24, x => { x.strokeStyle = '#444'; x.strokeRect(3.5, 5.5, 13, 13); x.fillStyle = '#222'; x.font = 'bold 11px sans-serif'; x.fillText('7', 7, 16); });
    return [ticked, empty, spark, word, boxed].map(px => T.drawnMark(px, 12));
  });
  check(marks[0] && marks[1] && marks[2] && !marks[3] && !marks[4], `checkboxes and a sparkline the detector took for text are kept in the replica; a word and a digit in a box are not (${marks.join(', ')})`);
  const strips = await page.evaluate(async () => {
    // a long page is read in strips (20 megapixels at 3×): words on either side of the joins, each once
    const c = document.createElement('canvas'); c.width = 900; c.height = 2400; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 2400); x.fillStyle = '#111'; x.font = '16px sans-serif';
    for (let y = 40; y < 2400; y += 120) x.fillText('Revenue ' + (1000 + y), 60, y);
    const got = await window.__DSC.test.ocr(c, 3, 'normal'), nums = got.filter(w => /^\d{4}$/.test(w.text)).map(w => +w.text);
    return { n: nums.length, unique: new Set(nums).size, want: 20 };
  });
  check(strips.n >= 18 && strips.unique === strips.n, `a long page read in strips finds its words once each (${strips.unique} of ${strips.want} numbers, ${strips.n - strips.unique} twice)`);
  console.log('Numbers replaced with invented values of the same size');
  const fk = await page.evaluate(() => {
    const T = window.__DSC.test, bad = [];
    const digitsBefore = t => (t.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(r => r.split('.')[0].replace(/,/g, '').length + '.' + (r.split('.')[1] || '').length).join(' ');
    const shape = t => t.replace(/\d/g, '9');
    const cases = ['€48.6M', '62.4%', '312', '+11.2%', '-0.9', '21 °C', '1,284', '$4,210,000', '4.5 / 5', '100%', '8%', '£0.75', '98.6°F', '7'];
    for (const c of cases) for (let seed = 1; seed <= 40; seed++) {
      const f = T.fakeValue(c, seed);
      if (f === c) bad.push('same: ' + c);
      if (c !== '100%' && digitsBefore(f) !== digitsBefore(c)) bad.push(`digits: ${c} -> ${f}`);   // 100% can only go down to 9x%
      if (shape(f).replace(/9/g, '') !== shape(c).replace(/9/g, '')) bad.push(`symbols: ${c} -> ${f}`);
      if (/%/.test(c) && parseFloat(f.replace(/[^\d.]/g, '')) > 100) bad.push(`over 100%: ${f}`);
    }
    const kept = [T.fakeValue('2026', 3), T.fakeValue('FY 2026', 3)];
    const date = T.fakeValue('30-Sep-2026', 5), time = T.fakeValue('12:45', 5);
    const ratings = Array.from({ length: 30 }, (_, i) => T.fakeValue('4.5 / 5', i + 1));
    const ratingOk = ratings.every(t => /^\d\.\d \/ 5$/.test(t) && parseFloat(t) <= 5 && t !== '4.5 / 5');
    return { bad: bad.slice(0, 5), n: bad.length, kept, date, time, ratingOk, rating: ratings[0], sample: cases.map(c => c + ' → ' + T.fakeValue(c, 11)).join(', ') };
  });
  check(fk.n === 0, `invented numbers always differ from the real ones and keep their size, decimals, symbols and units (${fk.sample})` + (fk.n ? ': ' + fk.bad.join(' | ') : ''));
  check(fk.ratingOk, `a rating keeps its scale and stays within it (4.5 / 5 → ${fk.rating})`);
  check(fk.kept[0] === '2026' && /^30-[A-Z][a-z]{2}-20\d\d$/.test(fk.date) && fk.date !== '30-Sep-2026' && /^([01]\d|2[0-3]):[0-5]\d$/.test(fk.time), `years stay, dates move to another real date in the same format, times stay valid (${fk.date}, ${fk.time})`);
  const img = await page.evaluate(() => {
    const S = window.__DSC, T = S.test, m = S.masks.find(q => q.on && q.type === 'Number or money' && q.w > 30 && q.h > 14 && q.text && q.text !== '(table column)');
    const c = T.maskedCanvas(1), x = c.getContext('2d'), d = x.getImageData(Math.round(m.x), Math.round(m.y), Math.round(m.w), Math.round(m.h)).data;
    let grey = 0, n = 0; for (let i = 0; i < d.length; i += 4) { n++; if (Math.abs(d[i] - 120) < 4 && Math.abs(d[i + 1] - 124) < 4 && Math.abs(d[i + 2] - 130) < 4) grey++; }
    const noTag = T.maskedCanvas(1, null, { tag: false });
    S.fakeNumbers = false; const off = T.maskedCanvas(1).getContext('2d').getImageData(Math.round(m.x + m.w / 2), Math.round(m.y + m.h / 2), 1, 1).data; S.fakeNumbers = true;
    const axis = [0, 1, 2, 3, 4].map(i => ({ type: 'Number or money', text: '€' + (8 - i) + 'M', x: 800, y: 340 + i * 52, w: 34, h: 17, on: true }));
    const ax = T.axisFactors(axis), vals = axis.map(a => ax.get(a)), steps = vals.slice(1).map((v, i) => v - vals[i]);
    return { greyShare: grey / n, tall: c.height > S.img.height, noTag: noTag.height === S.img.height, off: Array.from(off.slice(0, 3)).join(), vals, even: steps.every(s => s === steps[0] && s < 0), note: document.getElementById('fake-on').checked };
  });
  check(img.note && img.greyShare < 0.2, `numbers in the masked image are drawn as invented values, not grey boxes (${Math.round(img.greyShare * 100)}% grey at a number)`);
  check(img.tall && img.noTag, 'the image carries a note below it that its numbers are made up (left out for the on-device builder)');
  check(img.vals.every(v => typeof v === 'number') && img.even && img.vals[0] !== 8, `an axis is rebuilt as an even scale in the same order (€8M…€4M → ${img.vals.map(v => '€' + v + 'M').join(', ')})`);
  check(img.off === '120,124,130', 'unticking "Replace numbers with invented values" brings back grey boxes');
  await page.locator('#v-mask').click();
  check(await page.locator('#fake-note').isVisible(), 'the masked view says in the page that its numbers are made up');
  await page.locator('#v-orig').click();

  console.log('Numbers in context: labels, not data (issue: "Top 5 performers")');
  const ctxNums = await page.evaluate(() => {
    const { buildMasks } = window.__DSC.test;
    let y = 0;
    const masked = text => { y += 30; let x = 10; const ws = text.split(' ').map(t => { const w = { text: t, x, y, w: t.length * 7, h: 12, conf: 95 }; x += t.length * 7 + 6; return w; }); return buildMasks(ws).map(m => m.text); };
    return {
      top: masked('Top 5 performers'), last: masked('Last 30 days'), week: masked('Week 34'), page: masked('Page 1 of 3'), step: masked('Step 2 Review'),
      hyph: masked('Top-10 stores'), bottom: masked('Bottom 10 regions'),
      periods: [masked('L12M Revenue'), masked('R12M'), masked('Q1-Q3 2026'), masked('FY25-26'), masked('2025-26'), masked('#1 Product')],
      value: masked('Revenue 5'), dur: masked('Avg resolution 3 days'), bare: masked('5 performers'), money: masked('Top 5 $1.2M'), pct: masked('Margin 5%'), big: masked('Top 12500')
    };
  });
  // (only the numbers matter here: a word such as "performers" may be masked because it is not on the safe list)
  check(![ctxNums.top, ctxNums.last, ctxNums.week, ctxNums.page, ctxNums.step, ctxNums.hyph, ctxNums.bottom].some(l => l.some(t => /\d/.test(t))), `counts that label a visual stay readable: Top 5, Last 30 days, Week 34, Page 1 of 3, Step 2, Top-10, Bottom 10 (${JSON.stringify([ctxNums.top, ctxNums.last, ctxNums.week, ctxNums.page])})`);
  check(ctxNums.value.includes('5') && ctxNums.dur.includes('3') && ctxNums.bare.includes('5') && ctxNums.pct.some(t => /5%/.test(t)) && ctxNums.big.includes('12500'),
    'numbers standing as values stay masked: "Revenue 5", "Avg resolution 3 days", "5 performers", "Margin 5%", "Top 12500"');
  check(ctxNums.periods.every(l => !l.some(t => /\d/.test(t))), `period and rank labels stay readable: L12M, R12M, Q1-Q3, FY25-26, 2025-26, #1 (${JSON.stringify(ctxNums.periods)})`);
  check(ctxNums.money.some(t => /1\.2M/.test(t)) && !ctxNums.money.includes('5'), 'in "Top 5 $1.2M" the count stays readable and the money is masked');
  check(!(await page.evaluate(() => window.__DSC.masks.some(m => m.on && m.text === '5' && m.y > 600 && m.y < 670))), 'the demo\'s "Top 5 Accounts" title keeps its 5');
  // a year-like number is a label, unless it is a tick on an axis of values (0, 2000, 4000, 6000)
  const years = await page.evaluate(() => {
    const { buildMasks } = window.__DSC.test;
    const row = (texts, y, step = 60) => texts.map((t, i) => ({ text: t, x: 20 + i * step - t.length * 3.5, y, w: t.length * 7, h: 12, conf: 95 }));
    const masked = ws => buildMasks(ws).map(m => m.text).join(' ');
    return { axis: masked(row(['0', '2000', '4000', '6000'], 40)), years: masked(row(['2019', '2020', '2021', '2022'], 80)), title: masked([{ text: 'Revenue', x: 20, y: 120, w: 49, h: 12, conf: 95 }, { text: '2024', x: 76, y: 120, w: 28, h: 12, conf: 95 }]) };
  });
  check(/2000/.test(years.axis), `a "2000" tick between 0 and 4000 is a value and is masked (${years.axis})`);
  // a number the reader read short ("8.5%" of "28.5%") is masked to its whole width, and letters' tops are covered
  const grow = await page.evaluate(() => {
    const S = window.__DSC, keep = S.img, c = document.createElement('canvas'); c.width = 300; c.height = 80;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 80); x.fillStyle = '#222'; x.font = '20px sans-serif'; x.textBaseline = 'alphabetic';
    x.fillText('28.5%', 40, 50); const full = x.measureText('28.5%').width, two = x.measureText('2').width;
    x.fillText('Rate', 180, 50);
    S.img = c; S.px = null;
    try {
      const m = S.test.buildMasks([{ text: '8.5%', x: 40 + two + 1, y: 36, w: full - two - 1, h: 14, conf: 90 }, { text: 'Rate', x: 180, y: 36, w: 40, h: 14, conf: 95 }]);
      const n = m.find(q => q.text === '8.5%');
      return { left: n.x, start: 40, right: n.x + n.w, end: 40 + full, top: n.y };
    } finally { S.img = keep; S.px = null; }
  });
  check(grow.left <= grow.start && grow.right >= grow.end && grow.top <= 34 && grow.right < 175, `a number read short is masked to its whole width ("8.5%" box grows from x ${grow.start + 12} to ${Math.round(grow.left)}), and a safe word beside it is left alone`);
  check(!/20(19|2\d)/.test(years.years) && !/2024/.test(years.title), `a row of years and a year in a title stay readable (${years.years || 'none'} / ${years.title || 'none'})`);
  // switching a number's mask off is remembered: the check does not re-flag it, and re-applying the policy keeps it off
  const userOff = await page.evaluate(async () => {
    const S = window.__DSC, m = S.masks.find(q => q.on && q.src === 'auto' && q.type === 'Number or money' && q.w < 120 && q.y < 300);
    const canvas = document.getElementById('review-canvas'), r = canvas.getBoundingClientRect();
    const at = { clientX: r.left + (m.x + m.w / 2) * r.width / canvas.width, clientY: r.top + (m.y + m.h / 2) * r.height / canvas.height, pointerId: 1, bubbles: true };
    canvas.dispatchEvent(new PointerEvent('pointerdown', at)); canvas.dispatchEvent(new PointerEvent('pointerup', at));
    return { text: m.text, box: { x: m.x, y: m.y, w: m.w, h: m.h }, off: !m.on, userOff: !!m.userOff };
  });
  check(userOff.off && userOff.userOff, `clicking a number's mask switches it off and records that you chose to show it ("${userOff.text}")`);
  await page.click('#btn-recheck');
  await page.waitForFunction(() => !/Checking/.test(document.querySelector('.gate').textContent), null, { timeout: 120000 });
  const reflag = await page.evaluate(b => window.__DSC.flags.some(f => { const cx = f.x + f.w / 2, cy = f.y + f.h / 2; return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h; }), userOff.box);
  check(!reflag, 'the check does not re-flag a number you chose to show (no dead end)');
  await page.click('#btn-reapply');
  await page.waitForFunction(() => !/Checking/.test(document.querySelector('.gate').textContent), null, { timeout: 120000 });
  check(await page.evaluate(b => window.__DSC.masks.some(m => m.src === 'auto' && !m.on && m.userOff && Math.abs(m.x - b.x) < 4 && Math.abs(m.y - b.y) < 4), userOff.box), '"Re-apply policy" keeps a mask you switched off, off');
  // a box you drew over an automatic one: one click clears the spot (both switch off together)
  // (real mouse clicks, as a user makes them)
  await page.evaluate(() => document.getElementById('review-canvas').scrollIntoView({ block: 'center' }));
  const spot = await page.evaluate(() => {
    // (below the top of the image, which the page's sticky header can cover after scrolling)
    const S = window.__DSC, m = S.masks.find(q => q.on && q.src === 'auto' && q.w < 200 && q.y > S.img.height * 0.25);
    S.masks.push({ x: m.x - 4, y: m.y - 4, w: m.w + 8, h: m.h + 8, type: 'Added by you', text: '(drawn box)', on: true, src: 'manual' });
    const canvas = document.getElementById('review-canvas'), r = canvas.getBoundingClientRect();
    return { cx: m.x + m.w / 2, cy: m.y + m.h / 2, x: r.left + (m.x + m.w / 2) * r.width / canvas.width, y: r.top + (m.y + m.h / 2) * r.height / canvas.height };
  });
  const atSpot = () => page.evaluate(s => window.__DSC.masks.filter(q => q.x <= s.cx && q.x + q.w >= s.cx && q.y <= s.cy && q.y + q.h >= s.cy).map(q => q.on), spot);
  await page.mouse.click(spot.x, spot.y);
  const click1 = await atSpot();
  await page.mouse.click(spot.x, spot.y);
  const click2 = await atSpot();
  const both = { n: click1.length, off: click1.every(v => !v), backOn: click2.every(v => v), states: click2.join(' ') };
  check(both.n >= 2 && both.off && both.backOn, `one click switches every mask at a spot off together, and back on (${both.n} masks; after: ${both.states}; off first: ${both.off})`);
  // a blocking finding that is not sensitive can be kept, at that spot only
  await page.evaluate(() => {
    const S = window.__DSC;
    S.flags = [{ x: 40, y: 40, w: 30, h: 20, text: '5', type: 'Number or money', severity: 'block', resolved: false }];
    S.test.updateGate();
  });
  const keepBtn = page.locator('#flags button', { hasText: 'Not sensitive, keep it' });
  check(await keepBtn.count() === 1 && /Blocked/.test(await page.locator('.gate').textContent()), 'a blocking finding offers "Not sensitive, keep it" next to "Mask it"');
  await keepBtn.click();
  const afterKeep = await page.evaluate(() => ({ gate: document.querySelector('.gate').textContent, kept: window.__DSC.masks.filter(m => m.type === 'Kept by you' && !m.on && m.userOff).length }));
  check(/Nothing found/.test(afterKeep.gate) && afterKeep.kept === 1, `keeping it resolves the finding and records the spot as yours (${afterKeep.gate.trim().slice(0, 20)})`);
  // "Hide everything uncertain": one click masks every open finding, numbers and unlisted words alike
  const hu0 = await page.evaluate(() => window.__DSC.masks.length);
  await page.evaluate(() => {
    const S = window.__DSC;
    S.flags = [{ x: 60, y: 60, w: 30, h: 20, text: '42', type: 'Number or money', severity: 'block', resolved: false },
      { x: 120, y: 60, w: 60, h: 20, text: 'Zorblat', type: 'Text not on allowlist', severity: 'review', resolved: false }];
    S.test.updateGate();
  });
  const huBtn = page.locator('#btn-hide-unsure');
  check(await huBtn.isVisible() && /\(2\)/.test(await huBtn.textContent()), `"Hide everything uncertain" appears with the number of open findings (${(await huBtn.textContent()).trim()})`);
  await huBtn.click();
  const hu = await page.evaluate(() => ({ gate: document.querySelector('.gate').textContent, added: window.__DSC.masks.slice(-2).map(m => m.on && m.src === 'check' && m.type === 'Added after check'), n: window.__DSC.masks.length }));
  check(/Nothing found/.test(hu.gate) && hu.n === hu0 + 2 && hu.added.every(Boolean) && await huBtn.isHidden(), 'one click hides both, counts them as your decisions, and the gate passes');
  await page.evaluate(() => { const S = window.__DSC; S.masks.splice(-2, 2); S.flags = []; S.test.updateGate(); });
  // each finding comes with a close-up of the image as it would be shared; likely leaks first, probable chart marks
  // last; and M masks the focused one and moves on to the next
  const m0 = await page.evaluate(() => window.__DSC.masks.length);
  await page.evaluate(() => {
    const S = window.__DSC;
    S.flags = [{ x: 200, y: 90, w: 12, h: 16, text: '7', type: 'Number or money', severity: 'block', resolved: false, likelyMark: true },
      { x: 60, y: 60, w: 30, h: 20, text: '42', type: 'Number or money', severity: 'block', resolved: false, likelyMark: false },
      { x: 120, y: 60, w: 60, h: 20, text: 'Zorblat', type: 'Text not on allowlist', severity: 'review', resolved: false, likelyMark: false }];
    S.test.updateGate();
  });
  const rows = await page.evaluate(() => [...document.querySelectorAll('#flags .flag')].map(d => ({ t: d.querySelector('code').textContent, crop: !!d.querySelector('canvas.crop') && d.querySelector('canvas.crop').height > 0, hint: d.querySelector('small').textContent })));
  check(rows.length === 3 && rows.every(r => r.crop), `every finding shows a close-up of the masked image (${rows.filter(r => r.crop).length}/${rows.length})`);
  check(rows.map(r => r.t).join(',') === '42,Zorblat,7' && /chart mark/.test(rows[2].hint), `likely leaks first, probable chart marks last (${rows.map(r => r.t).join(', ')})`);
  await page.locator('#flags .flag').first().focus();
  await page.keyboard.press('m');
  const afterM = await page.evaluate(() => ({ added: window.__DSC.masks.length, open: window.__DSC.flags.filter(f => !f.resolved).map(f => f.text), focus: document.activeElement && document.activeElement.querySelector && (document.activeElement.querySelector('code') || {}).textContent }));
  check(afterM.added === m0 + 1 && afterM.open.join(',') === '7,Zorblat' && afterM.focus === 'Zorblat', `M masks the focused finding and moves on to the next (focus: ${afterM.focus})`);
  await page.evaluate(() => { const S = window.__DSC; S.masks.splice(-1, 1); S.flags = []; S.test.updateGate(); });
  // chart marks set aside: counted, and turned into findings on request
  const aside = await page.evaluate(() => {
    const S = window.__DSC;
    S.flags = []; S.setAside = [{ x: 300, y: 300, w: 14, h: 18, text: '4', type: 'Number or money', severity: 'block', resolved: false, likelyMark: true }];
    S.test.updateGate();
    const note = document.querySelector('#flags .aside'), gate1 = S.gate;
    note.querySelector('button').click();
    return { note: note.textContent, gate1, gate2: S.gate, flags: S.flags.length, left: S.setAside.length };
  });
  check(/1 chart mark read as a digit/.test(aside.note) && aside.gate1 === 'pass' && aside.gate2 === 'blocked' && aside.flags === 1 && aside.left === 0,
    `chart marks set aside are counted, and "Review them too" makes them findings (${aside.gate1} → ${aside.gate2})`);
  await page.evaluate(() => { const S = window.__DSC; S.flags = []; S.setAside = []; S.test.updateGate(); });
  // the review summary: plain numbers that add up, your decisions counted, and a clear next step
  const sum = await page.evaluate(() => {
    const S = window.__DSC, words = S.words.filter(w => !w.ghost);
    const n = id => +document.getElementById(id).textContent;
    return { hidden: n('k-hidden'), kept: n('k-kept'), you: n('k-you'), words: words.length, next: document.getElementById('next-step').textContent,
      yoursExpected: S.masks.filter(m => m.userOff || ['manual', 'check', 'user'].includes(m.src)).length + S.sessionAllow.size,
      types: [...document.querySelectorAll('#types div span:nth-child(2)')].map(s => s.textContent) };
  });
  check(sum.hidden + sum.kept === sum.words && sum.hidden > 20 && sum.kept > 10, `the summary counts every word read: ${sum.hidden} hidden + ${sum.kept} kept readable = ${sum.words}`);
  check(sum.you === sum.yoursExpected && sum.you >= 2, `"Changed by you" counts your decisions (${sum.you})`);
  check(/^Ready: /.test(sum.next) && /decisions? of yours/.test(sum.next), `the next step says plainly what to do ("${sum.next.slice(0, 70)}…")`);
  check(sum.types.some(t => /^Numbers/.test(t)) && !sum.types.some(t => /Number or money|allowlist/.test(t)), `categories use plain words (${sum.types.join(', ')})`);
  await page.evaluate(() => { document.getElementById('mask-list').open = true; });
  await page.locator('#mask-filter button[data-f="yours"]').click();
  const yoursList = await page.evaluate(() => ({ rows: document.querySelectorAll('#mask-items label').length, badges: document.querySelectorAll('#mask-items .badge').length }));
  check(yoursList.rows === sum.you - (await page.evaluate(() => window.__DSC.sessionAllow.size)) && yoursList.badges === yoursList.rows, `"Your choices" lists exactly your decisions, each marked (${yoursList.rows})`);
  await page.locator('#mask-filter button[data-f="all"]').click();
  await page.evaluate(() => { document.getElementById('mask-list').open = false; });
  const ui = await page.evaluate(() => ({ list: document.querySelectorAll('#mask-items input').length, masks: window.__DSC.masks.length, kept: +document.getElementById('kept-n').textContent }));
  check(ui.list === ui.masks, `every mask can be switched with the keyboard (${ui.list} checkboxes)`);
  check(ui.kept > 3, `words kept as safe are listed so a name like "Target" can be masked (${ui.kept})`);
  await page.locator('#mask-list summary').click(); await page.locator('#mask-items input').first().press('Space');
  check(/Masks changed/.test(await page.locator('.gate').textContent()) && await page.locator('#btn-send').isDisabled(), 'switching a mask off from the list blocks sending until the check runs again');
  await page.fill('#client-names', 'Kestrelmoor, Acme');
  check(/Policy changed/.test(await page.locator('.gate').textContent()) && await page.locator('#btn-send').isDisabled(), 'typing a new name to mask blocks sending until it is applied');

  console.log('Mask-only download');
  await page.evaluate(() => document.getElementById('btn-send').onclick());
  check(await page.locator('#btn-dl-masked').isDisabled() && await page.locator('#btn-confirm').isDisabled(), 'nothing can be downloaded or built before "I have looked over the masked image" is ticked');
  await page.check('#pf-ok');
  const [dlM] = await Promise.all([page.waitForEvent('download'), page.click('#btn-dl-masked')]).catch(async e => {
    // say why, if the file never comes (an error while painting the image, say)
    throw new Error(e.message.split('\n')[0] + ' | page errors: ' + pageErrors.join(' | ') + ' | dialog: ' + await page.locator('#send-err').textContent());
  });
  const png = (await readFile(await dlM.path())).toString('base64');
  const px = await page.evaluate(async b64 => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const S = window.__DSC, m = S.masks.find(q => q.on && q.w > 20);
    const at = (px, py) => Array.from(x.getImageData(Math.round(px), Math.round(py), 1, 1).data.slice(0, 3));
    // full width; the footer strip that says numbers are made up sits below the picture
    return { same: img.width === S.img.width && img.height > S.img.height && img.height < S.img.height * 1.1, foot: at(4, img.height - 4), mask: at(m.x + m.w / 2, m.y + m.h / 2), tag: at(img.width - 12, img.height - 12) };
  }, png);
  check(await page.evaluate(() => { const S = window.__DSC, w = S.words.find(w => w.text === 'Period:'); return !!w && !S.masks.some(m => m.on && m.x < w.x + w.w && m.x + m.w > w.x && m.y < w.y + w.h && m.y + m.h > w.y); }), 'a label read well is not covered by a mask for the blank paper beside it ("Period:")');
  check(dlM.suggestedFilename() === 'sample-masked.png' && px.same && px.foot.every(c => c < 60), `the masked PNG is full size, with the made-up-numbers note below it (${dlM.suggestedFilename()})`);
  check(px.mask.join() === '120,124,130', 'masks in the PNG are solid grey');
  check(px.tag.every(c => c < 110), 'the PNG carries a small "masked with VaultSnip" tag unless unticked');
  await page.keyboard.press('Escape');

  console.log('Hide everything uncertain, copy, and the safe-to-share receipt');
  // the policy typed above, applied: the check runs again, and one click settles whatever it leaves open
  await page.click('#btn-reapply');
  await page.waitForFunction(() => /Blocked|Review|Nothing found/.test(document.querySelector('.gate').textContent) && !/Checking/.test(document.querySelector('.gate').textContent), null, { timeout: 180000 });
  if (await page.locator('#btn-hide-unsure').isVisible()) await page.click('#btn-hide-unsure');
  check(/Nothing found/.test(await page.locator('.gate').textContent()) && await page.locator('#btn-send').isEnabled(), 'after "Hide everything uncertain" the check passes and the masked image can be previewed');
  await page.click('#btn-send');
  check(await page.locator('#btn-copy-masked').isDisabled() && await page.locator('#btn-receipt-png').isDisabled(), 'copying and the receipt wait for "I have looked over the masked image", like downloading');
  await page.check('#pf-ok');
  const [dlM2] = await Promise.all([page.waitForEvent('download'), page.click('#btn-dl-masked')]);
  const fileM = await readFile(await dlM2.path()), shaM = createHash('sha256').update(fileM).digest('hex');
  // "Copy masked image": the clipboard gets the downloaded picture, pixel for pixel (browsers re-encode clipboard images)
  await page.click('#btn-copy-masked');
  await page.waitForFunction(() => /Copied|does not work/.test(document.getElementById('send-err').textContent), null, { timeout: 10000 });
  const clipSame = await page.evaluate(async b64 => {
    const pix = async src => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height); };
    const it = (await navigator.clipboard.read())[0], a = await pix(URL.createObjectURL(await it.getType('image/png'))), b = await pix('data:image/png;base64,' + b64);
    if (a.width !== b.width || a.height !== b.height) return `${a.width}×${a.height} vs ${b.width}×${b.height}`;
    let diff = 0; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) diff++;
    return diff;
  }, fileM.toString('base64'));
  check(clipSame === 0, `"Copy masked image" copies exactly the downloaded picture (${clipSame} values differ)`);
  // the safe-to-share receipt: counts and kinds, the check, where it was made, and the file's SHA-256; never hidden text
  const rf = await page.evaluate(async () => { const f = await window.__DSC.test.receiptFacts(); return { sha: f.sha, text: f.rows.map(r => r.join(' ')).join('\n') + f.subtitle + f.note }; });
  const hiddenWords = await page.evaluate(() => { const S = window.__DSC, on = S.masks.filter(m => m.on); return [...new Set(S.words.filter(w => on.some(m => w.x + w.w / 2 >= m.x && w.x + w.w / 2 <= m.x + m.w && w.y + w.h / 2 >= m.y && w.y + w.h / 2 <= m.y + m.h)).map(w => w.text.replace(/[^\p{L}\p{N}]/gu, '')).filter(t => t.length >= 4))]; });
  check(rf.sha === shaM, `the receipt names the downloaded file by its SHA-256 (${shaM.slice(0, 12)}…)`);
  check(/Passed/.test(rf.text) && /On this device/.test(rf.text) && /Numbers/.test(rf.text) && /VaultSnip 0\.\d+\.\d+/.test(rf.text), 'the receipt says the check passed, that it was made on this device, and what kinds were hidden');
  const leakedR = hiddenWords.filter(t => rf.text.includes(t));
  check(hiddenWords.length > 10 && !leakedR.length, `the receipt never contains hidden text (${hiddenWords.length} hidden words checked${leakedR.length ? '; found: ' + leakedR.slice(0, 5).join(', ') : ''})`);
  const [dlRcpt] = await Promise.all([page.waitForEvent('download'), page.click('#btn-receipt-png')]);
  const rcPng = await readFile(await dlRcpt.path());
  check(dlRcpt.suggestedFilename() === 'sample-masked-receipt.png' && rcPng.readUInt32BE(16) === 1000 && rcPng.readUInt32BE(20) > 600, `the receipt downloads as a PNG (${dlRcpt.suggestedFilename()}, ${rcPng.readUInt32BE(16)} × ${rcPng.readUInt32BE(20)})`);
  const [dlRcP] = await Promise.all([page.waitForEvent('download'), page.click('#btn-receipt-pdf')]);
  const rcPdf = (await readFile(await dlRcP.path())).toString('latin1');
  const sx = +(/startxref\n(\d+)/.exec(rcPdf) || [])[1], offs = [...rcPdf.slice(sx).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => +m[1]);
  check(/^%PDF-1\.4/.test(rcPdf) && rcPdf.slice(sx, sx + 4) === 'xref' && offs.length === 6 && offs.every((o, i) => rcPdf.startsWith(`${i + 1} 0 obj`, o)) && /DCTDecode/.test(rcPdf) && rcPdf.includes(shaM), 'the PDF receipt is a well-formed one-page PDF that carries the SHA-256 in its properties');
  await page.keyboard.press('Escape');

  console.log('Paste and copy everywhere');
  const pasteOn = async () => page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#14181e'; x.font = '28px sans-serif'; x.fillText('Revenue 4,210', 40, 80);
    const b = await new Promise(r => c.toBlob(r, 'image/png')), dt = new DataTransfer(); dt.items.add(new File([b], 'image.png', { type: 'image/png' }));
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  });
  let asked = 0; const onDlg = d => { asked++; d.accept(); }; page.on('dialog', onDlg);
  await pasteOn();
  await page.waitForFunction(() => !document.getElementById('s-review').hidden && window.__DSC.img && window.__DSC.img.width === 640, null, { timeout: 30000 }).catch(() => {});
  check(asked === 1 && await page.evaluate(() => window.__DSC.img && window.__DSC.img.width === 640), 'pasting a screenshot on the review screen asks first, then starts again with it');
  page.off('dialog', onDlg);
  await page.evaluate(() => document.getElementById('btn-restart').click());
  await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = 500; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 500, 300); const b = await new Promise(r => c.toBlob(r, 'image/png')); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); });
  await page.click('#btn-paste');
  await page.waitForFunction(() => window.__DSC.img && window.__DSC.img.width === 500, null, { timeout: 30000 }).catch(() => {});
  check(await page.evaluate(() => window.__DSC.img && window.__DSC.img.width === 500 && !document.getElementById('s-review').hidden), '"Paste a screenshot" on the start screen reads the clipboard after a click');

  console.log('No AI service, no key');
  {
    // the app has no key setting, no AI code, and its policy would block a call to an AI service even if one were made
    const gone = await page.evaluate(() => ({ llm: typeof window.VSLLM, key: !!document.getElementById('btn-key'), stored: (() => { try { return Object.keys(localStorage).filter(k => /key|model|provider/i.test(k)); } catch (e) { return []; } })() }));
    check(gone.llm === 'undefined' && !gone.key && gone.stored.length === 0, 'there is no AI key setting and no AI code, and nothing about a key is stored');
    const blocked = await page.evaluate(async () => { try { await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', body: '{}' }); return false; } catch (e) { return true; } });
    check(blocked, 'the Content-Security-Policy blocks a request to an AI service');
    cspBlocked.length = 0;   // the blocked request above is the point of the check, not a bug
  }

  console.log('Reader watchdog');
  // the reader can stop answering on a busy machine: the app must restart it, and say so if it happens twice
  {
    await page.goto(base);
    const small = await page.screenshot({ clip: { x: 0, y: 0, width: 360, height: 140 } });
    const warnings = []; const onWarn = m => { if (m.type() === 'warning') warnings.push(m.text()); };
    page.on('console', onWarn);
    await page.evaluate(() => { window.__DSC.test.stalls = 1; window.__DSC.test.stallMs = 2000; });
    await page.setInputFiles('#file', { name: 'stall-once.png', mimeType: 'image/png', buffer: small });
    const ok = await page.waitForFunction(() => /Check (passed|found)/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 60000, polling: 500 }).then(() => true, () => false);
    check(ok && warnings.some(w => /stopped responding; restarting/.test(w)), 'a reader that stops answering is restarted and the reading finishes');
    await page.goto(base);
    warnings.length = 0;
    await page.evaluate(() => { window.__DSC.test.spins = 1; window.__DSC.test.stallMs = 2000; });
    await page.setInputFiles('#file', { name: 'spin-once.png', mimeType: 'image/png', buffer: small });
    const spun = await page.waitForFunction(() => /Check (passed|found)/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 60000, polling: 500 }).then(() => true, () => false);
    check(spun && warnings.some(w => /stopped responding; restarting/.test(w)), 'a reader stuck repeating the same progress figure is restarted too');
    await page.goto(base);
    // one reader, so both stalls hit the same pass (passes side by side would each stall once and recover)
    await page.evaluate(() => { window.__DSC.test.pool = 1; window.__DSC.test.stalls = 2; window.__DSC.test.stallMs = 2000; });
    await page.setInputFiles('#file', { name: 'stall-twice.png', mimeType: 'image/png', buffer: small });
    const told = await page.waitForFunction(() => /could not finish: it stopped responding twice/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 60000, polling: 500 }).then(() => true, () => false);
    check(told, 'a reader that stops answering twice gives a clear message instead of a frozen progress figure');
    page.off('console', onWarn);
  }

  console.log('Two screenshots in quick succession');
  // The first screenshot is still being read when the second arrives: its late results must not land on the second.
  await page.goto(base);
  const small = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 120 } });
  await page.setInputFiles('#file', join(web, 'samples', 'kestrelmoor.png'));
  await wait(300);
  await page.setInputFiles('#file', { name: 'second.png', mimeType: 'image/png', buffer: small });
  await page.waitForFunction(() => /Check (passed|found)/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 180000 });
  await wait(1500);
  const race = await page.evaluate(() => {
    const S = window.__DSC, W = S.img.width, H = S.img.height;
    const inside = b => b.x >= -8 && b.y >= -8 && b.x + b.w <= W + 8 && b.y + b.h <= H + 8;
    return { W, H, words: S.words.length, outWords: S.words.filter(w => !inside(w)).length, outMasks: S.masks.filter(m => !inside(m)).length };
  });
  check(race.W === 320 && race.outWords === 0 && race.outMasks === 0, `only the second screenshot's words and masks remain (${race.W}×${race.H}, ${race.words} words, ${race.outWords + race.outMasks} out of bounds)`);

  console.log('PDF input and batch masking');
  {
    // fixtures made here, from invented content: a plain image with no text, one with a coloured logo in a corner,
    // and a two-page PDF
    const aux = await browser.newPage();
    const pngOf = async (draw) => Buffer.from((await aux.evaluate(draw)).split(',')[1], 'base64');
    // names made of safe words in a column of customers: always a question for the user, so this one cannot pass by itself
    const held = await pngOf(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 360; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 360); x.fillStyle = '#222';
      [['Customer', 'Status'], ['Target', 'Active'], ['Chase', 'Closed'], ['Delta', 'Active'], ['Best Buy', 'Active']].forEach((r, i) => { x.font = (i ? '' : 'bold ') + '18px Arial'; r.forEach((t, k) => x.fillText(t, 60 + k * 260, 60 + i * 50)); }); return c.toDataURL('image/png'); });
    const blank = await pngOf(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 360; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 360); x.fillStyle = '#d0d4da'; x.fillRect(60, 120, 480, 4); return c.toDataURL('image/png'); });
    await aux.setContent(`<style>@page{size:600px 400px;margin:0}body{margin:0;font:28px sans-serif}div{height:400px;padding:40px;box-sizing:border-box;break-after:page}</style><div>Quarterly sales overview</div><div>Halvorsen Freight 48,213</div>`);
    const pdf = await aux.pdf({ width: '600px', height: '400px', printBackground: true });
    await aux.close();

    await page.goto(base);
    const onDialog = d => d.accept('2'); page.on('dialog', onDialog);
    await page.setInputFiles('#file', { name: 'two-pages.pdf', mimeType: 'application/pdf', buffer: pdf });
    const pdfOk = await page.waitForFunction(() => /Check (passed|found)/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 120000, polling: 500 }).then(() => true, () => false);
    const pdfRead = await page.evaluate(() => ({ w: window.__DSC.img && window.__DSC.img.width, words: (window.__DSC.words || []).map(w => w.text).join(' ') }));
    page.off('dialog', onDialog);
    check(pdfOk && pdfRead.w > 500 && /48|Halvorsen/i.test(pdfRead.words), `a PDF opens with the bundled reader, the chosen page is read and checked (${pdfRead.w} px wide)`);
    check(pdfRead.w > 0 && !/Quarterly/.test(pdfRead.words), 'the page asked for is the one read (page 2, not page 1)');

    await page.goto(base);
    page.once('dialog', d => d.dismiss());
    await page.setInputFiles('#file', { name: 'two-pages.pdf', mimeType: 'application/pdf', buffer: pdf });
    check(await page.waitForFunction(() => !document.getElementById('s-drop').hidden && document.getElementById('s-review').hidden && !window.__DSC.img, null, { timeout: 15000 }).then(() => page.waitForTimeout(600)).then(() => page.evaluate(() => !window.__DSC.img && !document.getElementById('s-drop').hidden), () => false), 'cancelling the page question of a PDF opens nothing');
    await page.click('#btn-batch');
    await page.setInputFiles('#batch-file', [
      { name: 'blank.png', mimeType: 'image/png', buffer: blank },
      { name: 'kestrelmoor.png', mimeType: 'image/png', buffer: held },
      { name: 'two-pages.pdf', mimeType: 'application/pdf', buffer: pdf },
      { name: '<img src=x>.png', mimeType: 'image/png', buffer: blank },
    ]);
    check(await page.locator('#batch-queue img').count() === 0, 'file names in the batch queue are shown as text, not HTML');
    await page.click('#btn-batch-run');
    await page.waitForFunction(() => /^Done\./.test(document.getElementById('batch-status').textContent), null, { timeout: 400000, polling: 1000 });
    const st = await page.evaluate(() => ({ status: document.getElementById('batch-status').textContent, queue: document.getElementById('batch-queue').textContent, held: [...document.querySelectorAll('#batch-held button')].map(b => b.textContent) }));
    check(st.held.some(t => /kestrelmoor/.test(t)) && !st.held.some(t => /^Review blank/.test(t)), `batch runs the six-pass check on every image and holds back the ones that do not pass (${st.held.length} held)`);
    check(/2 pages/.test(st.queue), 'batch masking reads every page of a PDF, not only the first');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-batch-dl')]);
    const zip = await readFile(await dl.path());
    // read the ZIP's central directory and check each entry's CRC: a well-formed archive any unzip tool accepts
    const { crc32 } = await import('node:zlib');
    const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const n = zip.readUInt16LE(eocd + 10); let off = zip.readUInt32LE(eocd + 16); const names = []; let crcOk = true;
    for (let i = 0; i < n; i++) {
      const nl = zip.readUInt16LE(off + 28), lo = zip.readUInt32LE(off + 42), crc = zip.readUInt32LE(off + 16), size = zip.readUInt32LE(off + 24);
      names.push(zip.subarray(off + 46, off + 46 + nl).toString());
      const lnl = zip.readUInt16LE(lo + 26), data = zip.subarray(lo + 30 + lnl, lo + 30 + lnl + size);
      if (crc32(data) >>> 0 !== crc) crcOk = false;
      off += 46 + nl;
    }
    check(eocd > 0 && n === names.length && crcOk && names.every(x => x.endsWith('.png')), `the batch ZIP is well formed (${n} entries, checksums match), made in the browser`);
    check(names.includes('screenshot-1-masked.png') && names.includes('screenshot-1-masked-receipt.png') && /screenshot-1/.test(st.queue), 'an image that passed is in the ZIP with its receipt, and the list says under which name');
    check(!names.some(x => /blank|kestrelmoor|two|img/.test(x)), 'no file in the ZIP carries the name of the file it was made from');
    check(!names.some(x => /^screenshot-2-/.test(x)), 'an image held back by the check is not in the ZIP');
    const pdfEntries = names.filter(x => /^screenshot-[34]-masked\.png$/.test(x)).length + st.held.filter(t => /two-pages-p\d/.test(t)).length;
    check(pdfEntries === 2, `both PDF pages are accounted for, in the ZIP or held back (${pdfEntries})`);
    // the receipt made in batch mode says no person looked it over
    const batchNote = await page.evaluate(async () => { window.__DSC.batch = true; try { return (await window.__DSC.test.receiptFacts()).rows.find(r => r[0] === 'Reviewed')[1]; } finally { window.__DSC.batch = false; } });
    check(/batch mode/.test(batchNote) && /no person/.test(batchNote), 'a batch receipt says no person looked the image over');
    await page.keyboard.press('Escape');
  }

  console.log('Saved policies, file names, leaving the page');
  {
    await page.goto(base);
    await page.evaluate(() => localStorage.setItem('vaultsnip-profiles-v1', JSON.stringify({ Q3: { clientNames: 'Retail', allowWords: '' } })));
    await page.goto(base);
    const shot = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 300); x.fillStyle = '#222'; x.font = '22px Arial'; x.fillText('Revenue by Retail Region', 60, 80); return c.toDataURL('image/png').split(',')[1]; });
    const done = () => page.waitForFunction(() => ['pass', 'review', 'blocked'].includes(window.__DSC.gate), null, { timeout: 120000 });
    const hides = () => page.evaluate(() => window.__DSC.masks.some(m => m.on && /retail/i.test(m.text || '')));
    const acme = { name: 'acme-corp-jane-doe-salaries.png', mimeType: 'image/png', buffer: Buffer.from(shot, 'base64') };
    await page.setInputFiles('#file', acme); await done();
    const was = await hides();
    await page.evaluate(() => { const s = document.getElementById('profile-select'); s.value = 'Q3'; s.dispatchEvent(new Event('change')); });
    const gate = await page.evaluate(() => window.__DSC.gate);
    check(!was && gate === 'policy', `picking a saved policy asks for it to be applied; the strip does not stay green (${gate})`);
    await page.evaluate(() => document.getElementById('btn-reapply').onclick());
    check(await hides(), 'applied, it hides the name it holds');
    const saved = await page.evaluate(async () => (await window.__DSC.test.receiptFacts()).file);
    check(saved === 'screenshot-masked.png', `neither the saved file nor the receipt carries the original file name (${saved})`);
    await page.setInputFiles('#file', acme);
    await page.waitForFunction(() => window.__DSC.gate === 'pending' || window.__DSC.gate === 'quick'); await done();
    check(await hides() && await page.evaluate(() => document.getElementById('profile-select').value === 'Q3' && document.getElementById('client-names').value === 'Retail'), 'the next picture keeps the policy that is picked');
    await page.fill('#client-names', 'Revenue');
    check(await page.evaluate(() => document.getElementById('profile-select').value === ''), 'typing other names lets go of the picked policy');
    await page.evaluate(() => { const S = window.__DSC; S.policyUsed = document.getElementById('client-names').value + '\n' + document.getElementById('extra-allow').value; S.flags = []; S.unread.state = 'error'; S.test.updateGate(); });
    check(await page.evaluate(() => window.__DSC.gate !== 'pass' && /could not run/.test(document.querySelector('#strip b').textContent)), 'when an on-device check could not run, the strip is not green and says so');
    const asks = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    await page.evaluate(() => { window.__DSC.img = null; });
    const quiet = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return !e.defaultPrevented; });
    check(asks && quiet, 'leaving the page asks first while a picture is open, and only then');
    await page.evaluate(() => localStorage.removeItem('vaultsnip-profiles-v1'));
  }

  console.log('Visual fingerprint warning');
  {
    await page.goto(base);
    const fp = await page.evaluate(() => {
      const S = window.__DSC, run = draw => {
        const c = document.createElement('canvas'); c.width = 1200; c.height = 700; const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, 1200, 700); draw(x);
        S.img = c; S.words = []; S.masks = []; return S.test.detectFingerprint();
      };
      const charts = run(x => { const hues = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728']; for (let i = 0; i < 24; i++) { x.fillStyle = hues[i % 4]; x.fillRect(40 + i * 46, 260 + (i * 37) % 300, 34, 700); } });
      const logo = run(x => { x.fillStyle = '#c8102e'; x.beginPath(); x.arc(70, 45, 30, 0, Math.PI * 2); x.fill(); });
      const header = run(x => { x.fillStyle = '#0a5c36'; x.fillRect(0, 0, 1200, 70); });
      S.img = null; return { charts, logo, header };
    });
    check(fp.charts.length === 0, `colourful charts below the header do not raise the warning (${fp.charts.join(', ') || 'none'})`);
    check(fp.logo.some(t => /logo/.test(t)), 'a coloured logo left in a top corner raises the warning');
    check(fp.header.some(t => /brand colours/.test(t)), 'a header in a strong brand colour raises the warning');
    check(await page.locator('#shape-note').count() === 1, 'the review screen says chart shapes are not hidden');
  }

  console.log('Blur a chart');
  {
    await page.goto(base);
    await page.click('#btn-try'); await page.locator('#samples .sample button').nth(0).click();
    await page.waitForFunction(() => /Check (passed|found)/.test(document.getElementById('status')?.textContent || ''), null, { timeout: 180000, polling: 1000 });
    await page.click('#t-blur');
    const r = await page.evaluate(() => { const c = document.getElementById('review-canvas'), b = c.getBoundingClientRect(); return { l: b.left, t: b.top, sx: b.width / c.width, sy: b.height / c.height }; });
    const at = (x, y) => [r.l + x * r.sx, r.t + y * r.sy];
    const [ax, ay] = at(40, 340), [bx, by] = at(760, 610);
    await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move(bx, by, { steps: 8 }); await page.mouse.up();
    const blur = await page.evaluate(() => {
      const S = window.__DSC, b = S.blurs[0]; if (!b) return null;
      const spread = c => { const d = c.getContext('2d').getImageData(Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)).data; let lo = 765, hi = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
      return { n: S.blurs.length, before: spread(S.img), after: spread(S.test.maskedCanvas(1)), gate: S.gate };
    });
    check(blur && blur.n === 1 && blur.gate !== 'dirty', `dragging with "Blur a chart" adds a blurred area and keeps the check's result (a blur never shows more; gate: ${blur && blur.gate})`);
    check(blur && blur.after < blur.before * 0.25, `the masked image shows the area blurred: its light-to-dark range falls from ${blur && blur.before} to ${blur && blur.after}`);
    const receipt = await page.evaluate(async () => (await window.__DSC.test.receiptFacts()).rows.find(x => x[0] === 'Blurred')[1]);
    check(/1 area blurred/.test(receipt), 'the receipt says how many areas were blurred');
    const [cx, cy] = at(400, 470);
    await page.mouse.click(cx, cy);
    check(await page.evaluate(() => window.__DSC.blurs.length) === 0, 'clicking a blurred area with "Blur a chart" removes it');
    // "Blur all charts": the sample's charts are found on the device and blurred in one click; text-only panels are not
    await page.click('#t-blur-all');
    const all = await page.evaluate(() => {
      const S = window.__DSC, W = S.img.width, H = S.img.height;
      const inBlur = w => S.blurs.some(b => w.x + w.w / 2 > b.x && w.x + w.w / 2 < b.x + b.w && w.y + w.h / 2 > b.y && w.y + w.h / 2 < b.y + b.h);
      return { n: S.blurs.length, share: S.blurs.reduce((a, b) => a + b.w * b.h, 0) / (W * H), wordsIn: S.words.filter(inBlur).length, words: S.words.length, status: document.getElementById('status').textContent };
    });
    check(all.n >= 2 && all.share < 0.7 && /Blurred \d+ chart/.test(all.status), `"Blur all charts" finds and blurs the sample's charts (${all.n} areas, ${Math.round(all.share * 100)}% of the picture)`);
    check(all.wordsIn < all.words * 0.6, `it leaves the text panels alone (${all.wordsIn} of ${all.words} words fall in a blurred area)`);
    await page.click('#t-blur-all');
    check(await page.evaluate(n => window.__DSC.blurs.length === n, all.n), 'running it again adds nothing new');
    await page.evaluate(() => { window.__DSC.blurs.length = 0; });
  }

  console.log('Large screenshots');
  {
    await page.goto(base);
    const big = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 3600; c.height = 9000; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#333'; x.font = '32px sans-serif'; x.fillText('Revenue 4,200', 40, 80); return c.toDataURL('image/png').split(',')[1]; });
    await page.setInputFiles('#file', { name: 'tall.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') });
    await page.waitForFunction(() => !document.getElementById('s-review').hidden, null, { timeout: 30000 });
    const note = await page.evaluate(() => ({ hidden: document.getElementById('size-note').hidden, text: document.getElementById('size-note').textContent, w: window.__DSC.img.width, k: window.__DSC.img.readScale }));
    check(!note.hidden && /read at \d+% of its size/.test(note.text) && note.w >= 1700, `a very large screenshot is read at a size where text stays legible, and the review says how much it was shrunk (${note.w} px wide, ${Math.round(note.k * 100)}%)`);
  }
  console.log('English only');
  {
    await page.goto(base);
    const en = await page.evaluate(async () => ({ select: !!document.getElementById('lang-select'), lexicon: typeof window.VSLexicon, ventes: window.__DSC.test.classify('Ventes'),
      files: await Promise.all(['fra', 'deu', 'spa'].map(l => fetch('lang/' + l + '.traineddata.gz', { method: 'HEAD' }).then(r => r.status))) }));
    check(!en.select && en.lexicon === 'undefined' && !!en.ventes && en.files.every(s => s === 404), `the app reads English only: no language choice, no other language files, French words are not safe (${en.files.join(', ')})`);
  }
  console.log('Start screen');
  await page.goto(base);
  // the reader starts loading when the pointer comes near the drop area, quietly
  const st0 = await page.locator('#status').textContent();
  const before = await page.evaluate(() => window.__DSC.test.readersStarted());
  await page.hover('#drop');
  await page.waitForFunction(() => window.__DSC.test.readersStarted() > 0, null, { timeout: 5000 }).catch(() => {});
  const after = await page.evaluate(() => window.__DSC.test.readersStarted());
  await page.waitForTimeout(1500);
  check(before === 0 && after > 0 && (await page.locator('#status').textContent()) === st0, `the reader starts loading when the pointer nears the drop area, without a message (${before} → ${after})`);
  await page.goto(base);
  await page.setInputFiles('#file', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  check(await page.locator('#drop-err').isVisible() && /PNG, JPG or WebP/.test(await page.locator('#drop-err').textContent()), 'a file that is not an image gets an inline message, not a pop-up');
  check(/image\/webp/.test(await page.getAttribute('#file', 'accept')), 'WebP screenshots are accepted');
  await page.evaluate(() => { window.__DSC.sessionAllow.add('kestrelmoor'); });
  await page.click('#btn-try'); await page.locator('#samples .sample button').nth(0).click();
  await page.waitForFunction(() => !document.getElementById('s-review').hidden);
  check(await page.evaluate(() => window.__DSC.sessionAllow.size === 0), '"Safe to keep" choices do not carry over to the next screenshot');
  await page.setViewportSize({ width: 375, height: 800 });
  check(await page.locator('header .pill').isHidden(), 'the header stays on one line on a phone');

  check(pageErrors.length === 0, 'no uncaught page errors' + (pageErrors.length ? ': ' + pageErrors.join(' | ') : ''));
  check(cspBlocked.length === 0, 'the app runs within its Content-Security-Policy (nothing blocked)' + (cspBlocked.length ? ': ' + cspBlocked.slice(0, 3).join(' | ') : ''));
  const unexpected = offsite.filter(u => !/^https:\/\/api\.anthropic\.com\/v1\/messages$/.test(u));   // only the blocked attempt above
  check(unexpected.length === 0, `across the whole run the app requested nothing outside its own site, ${unexpected.length ? ': ' + [...new Set(unexpected)].slice(0, 5).join(', ') : ''}`);
} catch (e) {
  failures++; console.log('  ✗ ' + e.message); annotate(e.message);
} finally {
  await browser.close(); server.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll end-to-end checks passed.');
process.exit(failures ? 1 : 0);
