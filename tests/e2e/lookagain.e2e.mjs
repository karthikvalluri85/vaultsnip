// End-to-end test of what the check asks about (web/lookagain.js) and of the "Have you looked it over?" prompt: an invented
// dashboard with a QR code, year-like values and names made of safe words must not pass unasked, in a single review, in
// batch mode or in the desktop app; each decision must hold; and an ordinary dashboard must not be asked about.
// Usage: node tests/e2e/lookagain.e2e.mjs   (PW_CHROMIUM: a preinstalled browser; OUT=dir keeps the pictures)
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.gz': 'application/gzip', '.wasm': 'application/wasm' };
const HEADERS = Object.fromEntries((await readFile(join(web, '_headers'), 'utf8')).split(/\r?\n/).filter(l => /^\s+[\w-]+:/.test(l)).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]; }));
const server = createServer(async (req, res) => {
  const file = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
  try { const body = await readFile(join(web, file)); res.writeHead(200, { ...HEADERS, 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}/`;

// A real QR code (https://example.com/invoice/88231?customer=Priya), one row of modules a hex number behind a leading 1
const QR = ['3fc6cfa7f','3048e9141','3758ac95d','375a5345d','375cac25d','305439d41','3fd55557f','201824900','37c4b847c','2c184326f','28df358d4','2fb353cde','2249066b8','2d21f1c4b','24638acea','243657ccc','2b648a3b1','3e310e26f','2ed4398f4','333d7ddbf','3a7f73498','3cbf6c345','31fe7959a','3788a0bac','32e8685f8','201057917','3fc435b54','305fc3f1d','3751e69f8','37557999f','3752460ec','304b13e9c','3fd24a7aa'].map(h => parseInt(h, 16).toString(2).slice(1));
const qrSvg = (size, x, y) => `<svg style="position:absolute;left:${x}px;top:${y}px;background:#fff" width="${size}" height="${size}" viewBox="-4 -4 ${QR.length + 8} ${QR.length + 8}" shape-rendering="crispEdges">${QR.map((r, j) => [...r].map((v, i) => (v === '1' ? `<path d="M${i} ${j}h1v1h-1z"/>` : '')).join('')).join('')}</svg>`;
const tableHtml = (rows, x, y) => `<table style="position:absolute;left:${x}px;top:${y}px;border-spacing:0">${rows.map((r, i) => '<tr>' + r.map(c => `<td style="padding:7px 44px 7px 0;${i ? '' : 'font-weight:bold'}">${c}</td>`).join('') + '</tr>').join('')}</table>`;
const pageHtml = body => `<body style="margin:0;background:#fff;font:16px Arial,'Liberation Sans',sans-serif;color:#222;width:1200px;height:640px;position:relative">${body}</body>`;
const RISKY = pageHtml('<h2 style="position:absolute;left:30px;top:10px">Customer Accounts Overview</h2>'
  + tableHtml([['Customer', 'Owner', 'Birth Year', 'Headcount', 'Status'], ['Target', 'April Price', '1987', '2048', 'Active'], ['Chase', 'May Close', '1991', '1950', 'Churned'], ['Delta', 'Will Banks', '1975', '2011', 'Active'], ['Best Buy', 'Jordan West', '1969', '2035', 'Overdue'], ['Acme Foods', 'Priya Nair', '2001', '1999', 'Active']], 40, 80) + qrSvg(230, 860, 330));
const PLAIN = pageHtml('<h2 style="position:absolute;left:30px;top:10px">Sales Performance 2026</h2>'
  + tableHtml([['Region', 'Customer Segment', 'Launch Year', 'Status'], ['EMEA', 'Retail', '2019', 'Active'], ['APAC', 'Online', '2023', 'Active'], ['AMER', 'Direct', '2016', 'Closed'], ['LATAM', 'Partner', '2021', 'Active']], 40, 80)
  + tableHtml([['Year', 'Sales'], ['2024', '$1,204'], ['2025', '$1,388'], ['2026', '$1,410']], 40, 330));

const DECIMALS = pageHtml(tableHtml([['Region', 'Q1', 'Q2', 'Total'], ['North', '12.4', '15.1', '27.5']], 40, 80));

const INITIALS = pageHtml(tableHtml([['Owner', 'Plan', 'Status'], ['Florence Wiegand V', 'Plan B', 'Active'], ['Aaron J. Wintheiser', 'Plan B', 'Active'], ['Delmar Kuhic Jr.', 'Plan B', 'Closed']], 40, 80));

const NAMED = pageHtml(tableHtml([['Campaign', 'Sales'], ['bf_koelpin_50', '$1,204'], ['@bradford22', '$1,388'], ['/customers/trantow/case?ref=7', '$1,410'], ['webinar_reichel_29', '$1,522']], 40, 80));

// One line of text four ways; the reader is then made to read its name in pieces, as it does on a busy background
const LINE = (top, id, style, more = '') => `<div style="position:absolute;left:0;top:${top}px;width:700px;height:60px;${style}"><span id="${id}" style="position:absolute;left:40px;top:20px;${more}">closed by Aaron Wintheiser</span></div>`;
const PIECES = pageHtml(LINE(20, 'gradient', 'background:linear-gradient(135deg,#1f3b73,#2b5aa5);color:#fff') + LINE(100, 'faint', 'background:#eee;color:#b4b4b4') + LINE(180, 'ruled', 'background:#fff', 'text-decoration:underline')
  + LINE(260, 'bar', 'background:#fff') + '<div id="block" style="position:absolute;top:270px;height:40px;width:200px;background:#2f6fdb"></div><script>const r = document.getElementById("bar").getBoundingClientRect(); document.getElementById("block").style.left = Math.ceil(r.right) + 2 + "px"</script>');

let failures = 0;
const check = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const shoot = async html => { const p = await browser.newPage({ viewport: { width: 1200, height: 640 } }); await p.setContent(html); const b = await p.screenshot(); await p.close(); return b; };
const keep = async (name, buf) => { if (process.env.OUT) await writeFile(join(process.env.OUT, name), buf); return buf; };
const risky = await keep('risky.png', await shoot(RISKY)), plain = await keep('plain.png', await shoot(PLAIN)), decimals = await keep('decimals.png', await shoot(DECIMALS)), named = await keep('named.png', await shoot(NAMED)), initials = await keep('initials.png', await shoot(INITIALS));
const file = (buffer, name) => ({ name, mimeType: 'image/png', buffer });
const pageErrors = [], offsite = [];
async function open(init) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('request', r => { const u = r.url(); if (!u.startsWith(base) && !/^(data|blob|about):/.test(u)) offsite.push(u); });
  if (init) await page.addInitScript(init);
  await page.goto(base);
  return page;
}
const settled = page => page.waitForFunction(() => ['pass', 'review', 'blocked'].includes(window.__DSC.gate), null, { timeout: 300000 });
const flags = page => page.evaluate(() => window.__DSC.flags.filter(f => !f.resolved).map(f => ({ look: f.look, text: f.text, n: f.parts && f.parts.length, sev: f.severity })));
const strip = page => page.locator('#strip b').textContent();
const canvasPng = async (page, which) => Buffer.from((await page.evaluate(w => (w === 'masked' ? window.__DSC.test.maskedCanvas(1) : window.__DSC.fid.canvas).toDataURL('image/png').split(',')[1], which)), 'base64');
const qrsIn = (page, which) => page.evaluate(w => { const c = w === 'masked' ? window.__DSC.test.maskedCanvas(1) : window.__DSC.fid.canvas; return VSLook.qrCodes(c.getContext('2d').getImageData(0, 0, c.width, c.height)).length; }, which);
const choose = (page, look, act) => page.evaluate(([l, a]) => { const S = window.__DSC, f = S.flags.find(x => x.look === l && !x.resolved); const el = [...document.querySelectorAll('#flags .flag')].find(d => d.querySelector('code').textContent === f.text); el.querySelector(`[data-act=${a}]`).click(); }, [look, act]);

try {
  const page = await open();
  console.log('The quick copy, before the deeper checks finish');
  await page.locator('#file').setInputFiles(file(risky, 'Acme_QBR.png'));
  await page.waitForFunction(() => window.__DSC.gate === 'quick', null, { timeout: 120000, polling: 30 });
  await page.click('#btn-strip-copy');
  check(await page.locator('#dlg-look').isVisible() && /still running/.test(await page.locator('#look-note').textContent()), 'the first copy asks "Have you looked it over?" and says the checks are still running');
  check(await page.locator('#look-img').evaluate(i => i.src.startsWith('data:image/png') && i.decode().then(() => i.naturalWidth > 1000)), 'it shows the masked image itself');
  await page.click('#btn-look-no');
  check(!(await page.locator('#toast').isVisible()), '"Keep reviewing" copies nothing');
  await page.click('#btn-strip-copy'); await page.click('#btn-look-yes');
  await page.waitForFunction(() => /copied/i.test(document.getElementById('toast').textContent), null, { timeout: 20000 });
  check(true, '"Yes, copy it" copies');
  await settled(page);

  console.log('What the check asks about');
  const f = await flags(page), by = k => f.filter(x => x.look === k);
  check(await page.evaluate(() => window.__DSC.gate) !== 'pass' && /to review|still readable/.test(await strip(page)), `the picture does not pass unasked (${await strip(page)})`);
  check(by('qr').length === 1, 'the QR code is one finding');
  check(by('year').some(x => /^Birth Year/.test(x.text) && x.n === 5) && by('year').some(x => /^Headcount/.test(x.text) && x.n === 5), `years of birth and headcounts are one finding a column (${by('year').map(x => x.text).join(' | ')})`);
  check(by('name').some(x => /^Customer:.*Target.*Delta.*Best Buy/.test(x.text)), `Target, Delta and Best Buy are asked about (${by('name').map(x => x.text).join(' | ')})`);
  check(by('name').some(x => /^Owner:.*May Close/.test(x.text)), 'and "May Close" under Owner');
  if (process.env.OUT) await page.screenshot({ path: join(process.env.OUT, 'review.png'), fullPage: true });
  await page.click('#btn-strip-dl');
  check(await page.locator('#dlg-look').isVisible() && /your decision/.test(await page.locator('#look-note').textContent()), 'a yes given too early is asked for again once the checks are done, naming what is open');
  await page.keyboard.press('Escape');
  check(!(await page.locator('#dlg-look').isVisible()), 'Escape closes the prompt');

  console.log('Decisions hold');
  await choose(page, 'name', 'keep');   // Customer names kept, on purpose
  await page.evaluate(() => { const S = window.__DSC, q = S.flags.find(x => x.look === 'qr'); S.blurs.push({ x: q.x - 5, y: q.y - 5, w: q.w + 10, h: q.h + 10 }); });
  // a click that blurs nothing new still goes through the blur tool, as a drag would
  const wrap = await page.evaluate(() => { const S = window.__DSC; S.blurs.pop(); const q = S.flags.find(x => x.look === 'qr'); return { x: q.x, y: q.y, w: q.w, h: q.h, W: S.img.width, H: S.img.height }; });
  await page.click('#t-blur');
  const drag = async () => { await page.locator('#review-canvas').scrollIntoViewIfNeeded(); const r = await page.locator('#review-canvas').boundingBox(), kx = r.width / wrap.W, ky = r.height / wrap.H; await page.mouse.move(r.x + (wrap.x - 6) * kx, r.y + (wrap.y - 6) * ky); await page.mouse.down(); await page.mouse.move(r.x + (wrap.x + wrap.w / 2) * kx, r.y + (wrap.y + wrap.h / 2) * ky); await page.mouse.move(r.x + (wrap.x + wrap.w + 6) * kx, r.y + (wrap.y + wrap.h + 6) * ky); await page.mouse.up(); return { x: r.x + (wrap.x + wrap.w / 2) * kx, y: r.y + (wrap.y + wrap.h / 2) * ky }; };
  const mid = await drag();
  check(!(await flags(page)).some(x => x.look === 'qr') && await qrsIn(page, 'masked') === 0, 'blurring over the QR code settles it');
  await keep('blurred.png', await canvasPng(page, 'masked'));
  await page.mouse.click(mid.x, mid.y);
  check((await flags(page)).some(x => x.look === 'qr'), 'taking the blur away asks again');
  await page.click('#btn-hide-unsure');
  check(await page.evaluate(() => window.__DSC.gate) === 'pass' && await strip(page) === 'No readable text found', `"Hide everything uncertain" hides the rest, and the strip says what was checked (${await strip(page)})`);
  check(/Check names, years and QR codes yourself/.test(await page.locator('#strip > span').textContent()), 'and what was not');
  check(await qrsIn(page, 'masked') === 0, 'no QR code is left in the masked image');
  const rf = await page.evaluate(async () => (await window.__DSC.test.receiptFacts()).rows.find(r => r[0] === 'Pre-flight check')[1]);
  check(/kept as not sensitive/.test(rf) && /hidden/.test(rf), `the receipt counts both decisions (${rf.slice(-70)})`);
  // what stands in the masked image and the replica instead of each year, over many seeds and after the policy is applied again
  const same = () => page.evaluate(() => { const S = window.__DSC, ys = S.masks.filter(m => m.on && /^(19|20)\d\d$/.test(m.text || '')); const out = []; for (let s = 0; s < 300; s++) ys.forEach(m => { if (S.test.fakeValue(m.text, s) === m.text) out.push(m.text); }); return { n: ys.length, left: [...new Set(out)] }; });
  const y1 = await same();
  check(y1.n === 10 && !y1.left.length, `a masked year is replaced by another number, never by itself (${y1.n} masked; ${y1.left.join(', ') || 'none'} unchanged)`);
  await page.click('#btn-reapply');
  await page.waitForFunction(() => window.__DSC.gate === 'running', null, { timeout: 10000 }).catch(() => {});
  await settled(page);
  const y2 = await same();
  check(y2.n === 10 && !y2.left.length, `also after the policy is applied again (${y2.left.join(', ') || 'none'} unchanged)`);
  await keep('masked.png', await canvasPng(page, 'masked'));
  await page.click('#btn-recheck');
  await page.waitForFunction(() => window.__DSC.gate === 'running', null, { timeout: 10000 }).catch(() => {});
  await settled(page);
  check(!(await flags(page)).some(x => x.look), `running the check again does not ask again (${JSON.stringify(await flags(page))})`);
  await page.evaluate(() => { const S = window.__DSC; if (S.gate !== 'pass') S.test.hideUncertain(); });

  console.log('The replica');
  await page.evaluate(() => document.getElementById('btn-send').onclick()); await page.check('#pf-ok'); await page.click('#btn-confirm');
  await page.waitForFunction(() => window.__DSC.fid && !document.getElementById('s-replica').hidden, null, { timeout: 60000 });
  await keep('replica.png', await canvasPng(page, 'replica'));
  check(await qrsIn(page, 'replica') === 0, 'the hidden QR code is not in the replica');
  const outside = await page.evaluate(() => { const S = window.__DSC, W = S.img.width, H = S.img.height, a = S.img.getContext('2d').getImageData(0, 0, W, H).data, b = S.fid.canvas.getContext('2d').getImageData(0, 0, W, H).data; let n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if ((a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) && !S.fid.patches.some(p => x >= Math.floor(p.x) && x < Math.ceil(p.x + p.w) && y >= Math.floor(p.y) && y < Math.ceil(p.y + p.h))) n++; } return n; });
  check(outside === 0, `every pixel outside the hidden parts is the original's (${outside} differ)`);

  console.log('A box drawn by hand over the QR code');
  await page.evaluate(() => { const S = window.__DSC; S.masks = S.masks.filter(m => !/QR/.test(m.text || '')); const q = VSLook.qrCodes(S.img.getContext('2d').getImageData(0, 0, S.img.width, S.img.height))[0]; S.masks.push({ x: q.x, y: q.y, w: q.w, h: q.h, type: 'Added by you', text: '(drawn box)', on: true, src: 'manual' }); S.test.buildInPlace(); });
  await keep('replica-drawn.png', await canvasPng(page, 'replica'));
  check(await qrsIn(page, 'replica') === 0, 'is not undone by the replica either');

  console.log('An ordinary dashboard');
  await page.evaluate(() => { window.__DSC.fid = null; });
  await page.locator('#file').setInputFiles(file(plain, 'plain.png'));
  await page.waitForFunction(() => window.__DSC.gate === 'quick', null, { timeout: 120000, polling: 30 });
  await settled(page);
  check(!(await flags(page)).some(x => x.look), `years, segments and regions are not asked about (${(await flags(page)).filter(x => x.look).map(x => x.text).join(' | ') || 'none'})`);
  await page.evaluate(() => { const S = window.__DSC; if (S.gate !== 'pass') S.test.hideUncertain(); });
  await page.click('#btn-strip-dl');
  const asked = await page.locator('#dlg-look').isVisible();
  const [d1] = await Promise.all([page.waitForEvent('download'), page.click('#btn-look-yes')]);
  const [d2] = await Promise.all([page.waitForEvent('download'), page.click('#btn-strip-dl')]);
  check(asked && d1 && d2, 'a new picture is asked about once; after the yes, downloads go straight through');

  console.log('Names beside numbers');
  const spell = await page.evaluate(() => { const T = window.__DSC.test; return {
    shown: ['$4.2M', '12 kg', '30-Sep-2026', '4:30 PM', '€1.2bn', '21st', 'D-75', '98.6°F', 'Order 7', '+2.3 pts'].filter(t => !T.lettersSafe(t)),
    hidden: ['bf_koelpin_50', '@bradford22', 'Li 50', '=SUM(A1,"Cremin LLC")', 'Zoë7', '王5'].filter(t => T.lettersSafe(t)) }; });
  check(!spell.shown.length && !spell.hidden.length, `units, months and safe words may stand beside an invented number, names may not (${[...spell.shown, ...spell.hidden].join(' | ') || 'none wrong'})`);
  await page.locator('#file').setInputFiles(file(named, 'named.png'));
  await page.waitForFunction(() => window.__DSC.gate === 'quick', null, { timeout: 120000, polling: 30 });
  await settled(page);
  // what the masked image and the replica write, caught as it is drawn
  const drawn = await page.evaluate(() => {
    const S = window.__DSC, P = CanvasRenderingContext2D.prototype, real = P.fillText; let all = [];
    if (S.gate !== 'pass') S.test.hideUncertain();
    P.fillText = function (t, ...a) { all.push(String(t)); return real.call(this, t, ...a); };
    try { S.test.maskedCanvas(1); const masked = all.join(' '); all = []; S.test.buildInPlace(false); return { masked, replica: all.join(' ') + ' ' + JSON.stringify((S.fid.map || []).map(p => p.synthetic)), read: S.masks.map(m => m.text).join(' ') }; } finally { P.fillText = real; }
  });
  const NAMES = /koelpin|bradford|trantow|reichel/i;
  check((drawn.read.match(new RegExp(NAMES, 'gi')) || []).length >= 4, 'the test picture\'s four names were read and hidden');
  check(!NAMES.test(drawn.masked) && /\$\d,\d{3}/.test(drawn.masked), 'none is drawn back into the masked image, and plain amounts are still replaced');
  check(/\d,\d{3}/.test(drawn.replica) && !NAMES.test(drawn.replica), 'nor into the replica, which does write its made-up text');

  const overCover = await page.evaluate(() => {
    const S = window.__DSC, m = S.masks.find(q => q.on && /koelpin/i.test(q.text));
    S.masks.push({ x: m.x - 2, y: m.y - 2, w: m.w + 4, h: m.h + 40, type: 'Number or money', text: '(table column)', on: true, src: 'auto' });
    try { return [...S.test.maskedCanvas(1).getContext('2d').getImageData(Math.round(m.x + m.w / 2), Math.round(m.y + m.h / 2), 1, 1).data].slice(0, 3).join(); } finally { S.masks.pop(); }
  });
  check(overCover === '120,124,130', `a hidden name under a whole-column cover still shows as a grey box (${overCover})`);

  console.log('A name read in pieces');
  const shot = await browser.newPage({ viewport: { width: 1200, height: 640 } });
  await shot.setContent(PIECES);
  const where = await shot.evaluate(() => Object.fromEntries(['gradient', 'faint', 'ruled', 'bar'].map(id => {
    const t = document.getElementById(id).firstChild, box = (a, b) => { const r = document.createRange(); r.setStart(t, a); r.setEnd(t, b); const q = r.getBoundingClientRect(); return { x: q.x, y: q.y + 3, w: q.width, h: q.height - 6 }; };
    return [id, { by: box(7, 9), name: box(10, 15), A: box(10, 11), mid: box(12, 14), n: box(14, 15), last: box(16, 26), tail: box(18, 24) }];
  })));
  const pieces = await keep('pieces.png', await shot.screenshot()); await shot.close();
  await page.locator('#file').setInputFiles(file(pieces, 'pieces.png'));
  await page.waitForFunction(() => window.__DSC.gate === 'quick', null, { timeout: 120000, polling: 30 });
  await settled(page);
  for (const [id, b] of Object.entries(where)) {
    const got = await page.evaluate(b => {
      const T = window.__DSC.test, word = (text, q) => ({ text, conf: 95, ...q }), span = (x0, w0, ms) => { const m = ms.find(m => m.x < x0 + w0 && m.x + m.w > x0); return m && [m.x, m.x + m.w]; };
      const ms = T.buildMasks([word('by', b.by), word('A', b.A), word('ro', b.mid), word('n', b.n), word('inthei', b.tail)]);
      return { name: span(b.mid.x, b.mid.w, ms), last: span(b.tail.x, b.tail.w, ms) };
    }, b);
    const covers = (s, q) => s && s[0] <= q.x + 1.5 && s[1] >= q.x + q.w - 1.5;
    check(covers(got.name, b.name) && covers(got.last, b.last), `${id}: the mask covers the whole name, not only the piece that looked like one`);
    check(got.name && got.name[0] > b.by.x + b.by.w - 1 && got.last[1] < b.last.x + b.last.w + 8, `${id}: and stops at the space before it${id === 'bar' ? ' and at the bar' : ''}`);
  }
  const parts = await page.evaluate(() => {
    const T = window.__DSC.test, word = (text, x, y, w, h) => ({ text, conf: 40, x, y, w, h });
    return T.buildMasks([word('+27', 600, 560, 52, 17), word('.8%', 674, 560, 13, 8)]).filter(m => m.y > 540).map(m => [Math.round(m.x), Math.round(m.x + m.w), m.text]);
  });
  check(parts.length === 1 && parts[0][0] <= 600 && parts[0][1] >= 687, `a number read in two pieces is hidden in one (${JSON.stringify(parts)})`);

  console.log('Initials and endings of names');
  await page.locator('#file').setInputFiles(file(initials, 'initials.png'));
  await page.waitForFunction(() => window.__DSC.gate === 'quick', null, { timeout: 120000, polling: 30 });
  await settled(page);
  const bits = await page.evaluate(() => {
    const S = window.__DSC, hid = w => S.masks.some(m => m.on && m.x <= w.x + 1 && m.x + m.w >= w.x + w.w - 1 && m.y <= w.y + w.h / 2 && m.y + m.h >= w.y + w.h / 2);
    return S.words.filter(w => /^(V|J\.?|Jr\.?|B)$/.test(w.text)).map(w => [w.text, hid(w)]);
  });
  check(bits.filter(b => /^[VJ]/.test(b[0])).length >= 2 && bits.every(b => b[1] === /^[VJ]/.test(b[0])), `"V", "J." and "Jr." go with the name, the B of "Plan B" stays (${JSON.stringify(bits)})`);

  console.log('Batch mode');
  const run = async hide => page.evaluate(async h => { document.getElementById('batch-hide').checked = h; await window.__DSC.test.runBatch(); return { text: document.getElementById('batch-status').textContent, held: document.querySelectorAll('#batch-held button').length }; }, hide);
  await page.evaluate(() => document.getElementById('dlg-batch').showModal());
  await page.locator('#batch-file').setInputFiles([file(risky, 'risky.png')]);
  const b1 = await run(false);
  check(b1.held === 1 && /0 images passed/.test(b1.text), `the risky picture is held back for review (${b1.text})`);
  const b2 = await run(true);
  check(b2.held === 0 && /1 image passed/.test(b2.text) && await qrsIn(page, 'masked') === 0, `with "Hide everything the check is unsure of" it passes with the QR code hidden (${b2.text})`);

  await page.evaluate(() => document.getElementById('btn-batch-clear').click());
  await page.locator('#batch-file').setInputFiles([file(decimals, 'decimals.png'), file(plain, 'plain.png')]);
  const b3 = await run(true);
  check(b3.held === 0 && /2 images passed/.test(b3.text), `a row of decimals with its total is finished, and so is the file after it (${b3.text})`);
  await page.evaluate(() => { const real = VSReceipt.draw; VSReceipt.draw = (...a) => { VSReceipt.draw = real; throw new Error('test'); }; });
  const b4 = await run(true);
  check(b4.held === 1 && /1 image passed/.test(b4.text), `an image that cannot be finished is held back and the next one still goes through (${b4.text})`);
  const sums = await page.evaluate(() => {
    const T = window.__DSC.test, row = (...t) => t.map((text, i) => ({ text, x: 100 + i * 150, y: 80, w: 60, h: 20 })), links = T.totalLinks(row('12.4', '15.1', '27.5'));
    const [[m, v]] = [...links]; return { m: m.text, v, shown: T.fakeValue(m.text, 5, v) };
  });
  check(sums.m === '27.5' && typeof sums.v === 'number' && /^\d\d\.\d$/.test(sums.shown) && sums.shown !== '27.5', `the invented total is a number with the same decimals (27.5 → ${sums.shown})`);

  console.log('The desktop app (its shell simulated)');
  const desk = await open(() => { window.__copies = []; window.__TAURI__ = { core: { invoke: async (c, a) => { if (c === 'copy_png') window.__copies.push(a.dataUrl.length); } }, event: { listen: async () => () => {} } }; });
  await desk.locator('#file').setInputFiles(file(risky, 'risky.png'));
  await desk.waitForFunction(() => window.__DSC.gate === 'quick', null, { timeout: 120000, polling: 30 });
  await settled(desk); await desk.waitForTimeout(500);
  check(await desk.evaluate(() => window.__copies.length) === 0, 'nothing goes to the clipboard while something is open');
  await desk.evaluate(() => window.__DSC.test.hideUncertain());
  await desk.waitForFunction(() => window.__copies.length === 1, null, { timeout: 10000 }).catch(() => {});
  check(await desk.evaluate(() => window.__copies.length) === 1, 'it is copied once everything is settled');

  check(!pageErrors.length, `no page errors (${pageErrors.slice(0, 3).join(' | ') || 'none'})`);
  check(!offsite.length, `no request left the site (${offsite.slice(0, 3).join(', ') || 'none'})`);
} catch (e) { failures++; console.error('  ✗ ' + (e && e.stack || e)); }
await browser.close(); server.close();
console.log(failures ? `\n${failures} failed` : '\nAll good');
process.exit(failures ? 1 : 0);
