/* VaultSnip: app pipeline.
   capture -> local OCR -> mask everything except an allowlist -> independent re-scan gate
   -> human approval -> in-place replica: the original picture with every sensitive text replaced by synthetic text
   made on this device -> export. Nothing is sent anywhere and nothing is persisted. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const isExt = !!(window.chrome && chrome.runtime && chrome.runtime.id);
  // the desktop app (desktop/): the same page inside a Tauri window, with a hotkey, a screenshot and the clipboard
  // provided by the shell (desktop/src-tauri/src/lib.rs). Nothing else differs.
  const isDesktop = !!(window.__TAURI__ && window.__TAURI__.core);

  /* ---------------- state (memory only) ---------------- */
  const S = {
    img: null,            // HTMLCanvasElement of the source
    words: [],            // OCR words {text, conf, x, y, w, h}
    masks: [],            // {x,y,w,h,type,text,on,src}
    flags: [],            // verification findings
    gate: 'pending',      // pending | dirty | pass | review | blocked
    sample: null,         // sample object when running a sample
    fid: null, seed: 4127,  // fid: the in-place replica (canvas and patches)
    view: 'orig',
    sessionAllow: new Set(),
    valueYears: new Set(),   // year-like numbers that are values on this image (an axis 0, 2000, 4000)
    blurs: [], tool: 'mask',   // areas the user chose to blur (charts whose shape is confidential), and what a drag draws
    fakeNumbers: true,   // numbers in the masked image become invented values of the same size (switchable)
    keepComments: false, comments: [], commentVocab: new Set(),
    ctx: { on: true, lines: null, scores: null, state: 'idle' },  // on-device name check (lib/vs-context.js, ml/)
    // on-device text-region detector: text the reader missed is masked. limit: the detector's input size (longest side);
    // minConf: how sure the reader must be of a kept word for it to account for its region
    unread: { on: true, regions: null, state: 'idle', limit: 1536, minConf: 60, reader: true }
  };
  /* ---------------- allowlist: everything else is masked ---------------- */
  const ALLOW = new Set((`
a an and or of the to in on at by for from with per vs versus via all any each other others total totals subtotal grand
top bottom first last next previous prior current new old high medium low average avg mean median min max sum count share rate ratio index
revenue sales net gross margin profit loss income cost costs expense expenses spend budget forecast actual actuals target targets plan variance
quantity quantities qty subcategory subcategories store stores identifier detail details invoice invoices balance balances tax taxes shipping shipped freight description descriptions group groups subgroup parameter parameters fiscal employee employees line lines code codes number numbers
growth change delta trend trends performance overview summary dashboard report reports scorecard kpi kpis metric metrics measure value values amount amounts
units unit orders order customers customer accounts account clients client users user sessions session visitors visits pageviews views page pages
bounce conversion conversions clicks click impressions ctr cpc cpm roi roas leads lead pipeline opportunities deals bookings quota attainment
region regions country countries city cities state states territory market markets segment segments channel channels category categories product products brand brands
department departments team teams owner manager managers name names id type types status priority stage stages step steps source sources item items
date dates day days week weeks weekly month months monthly quarter quarters quarterly year years yearly annual period periods time hour hours today ytd mtd qtd ly py yoy mom wow fy
jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december
mon tue wed thu fri sat sun monday tuesday wednesday thursday friday saturday sunday
emea apac amer latam na eu uk us usa europe asia africa america americas oceania middle east west north south central global worldwide international domestic
germany france italy spain netherlands belgium switzerland austria sweden norway denmark finland nordics ireland portugal poland greece czechia hungary romania
india china japan korea singapore australia canada mexico brazil argentina chile colombia indonesia thailand vietnam malaysia philippines turkey israel uae saudi arabia egypt nigeria kenya
retail wholesale online offline direct indirect organic paid search social email referral display affiliate partner partners
open closed pending active inactive won lost churn churned returning retention acquisition onboarding support tickets ticket backlog sla
operations ops finance hr legal marketing technology engineering it procurement supply chain logistics inventory stock warehouse delivery shipping
cash flow ebitda ebit opex capex cogs arr mrr ltv cac nps csat headcount fte hiring attrition
filter filters select selected show hide all none more less other others yes no n/a na unknown
as of data source sources updated last refreshed prepared confidential internal only use
crash crashes free install installs uninstalls download downloads rating ratings review reviews release releases version versions build builds device devices
app apps android ios web mobile desktop tablet platform platforms browser health quality issue issues cluster clusters error errors uptime latency usage
daily weekly stickiness adoption feature features cohort cohorts signup signups trial trials paid activation activated retained engagement engaged
flow flows first response responses resolution resolved solved handle handling tier tiers agent agents leaderboard queue queues reason reasons contact contacts volume
score scores distribution promoter promoters passive passives detractor detractors survey surveys theme themes comment comments verbatim verbatims voice feedback
pricing price prices model models seat seats discount discounts scenario scenarios assumption assumptions list scope roadmap
sprint sprints story stories points velocity burndown committed completed carry over bug bugs task tasks spike done blocked progress todo epic epics
experiment experiments variant variants control treatment lift interval significant significance confidence
median p50 p75 p90 p95 percent percentage minutes minute min mins seconds second sec secs ms
sold buy buys bought purchase purchases purchased booked billed paid unpaid received returned refund refunds refunded cancelled canceled
delivered fulfilled backorder backorders pts pt bps basis above below under over within outside prev excl incl excluding including include exclude
existing repeat renewal renewals renewed upsell upsells expansion contraction downgrade downgrades upgrade upgrades
achieved achievement goal goals benchmark benchmarks baseline estimate estimates estimated projected projection projections forecasted
increase increased increases decrease decreased decreases up down flat improved improvement improvements decline declined declines
rank ranking ranked best worst highest lowest leading lagging key main major minor primary secondary overall combined consolidated adjusted
reported normalized normalised constant service services solution solutions offering offerings package packages subscription subscriptions
plans license licenses licence licences contract contracts agreement agreements quote quotes proposal proposals call calls chat chats
meeting meetings demo demos event events campaign campaigns spent each staff staffing capacity utilisation utilization occupancy availability
downtime efficiency productivity output throughput yield defects defect scrap claims claim premium premiums policy policies coverage payout
payouts patients patient admissions discharges beds readmissions encounters students enrollment enrolment courses breakdown split mix
contribution composition generated printed is are was were be been has have had can not this that these those our your their its we they
which what when where how why than then also just about across into out off per year-to-date month-to-date quarter-to-date
people recent hire hires hired base salary salaries start started end ended ending approved approval disputed overdue due proposed qualify qualified
meet note notes return returns vendor vendors billing board close closing deal phone impact exit win wins rep reps
usd eur gbp inr jpy cad aud chf conv operating controller landing logo logos axis bar bars label labels slice slices panel statement statements
payable payables receivable receivables aging business enterprise complaint complaints topic topics twice routing sent answered called changes
capture card cards extract stated forward instead inside wait ever great but me nobody owner owners please thousands rotated lookup lookups
acquire midwest northeast northwest southeast southwest excel sheet sheets workbook fx xlsx csv pdf re fyi cc fictional sample
`).split(/\s+/).filter(Boolean));

  const TYPES = {
    'Client name': '#4a3aa7',
    'Number or money': '#eb6834',
    'Identifier': '#2a78d6',
    'Email': '#e34948',
    'Name in comment': '#a1338f',
    'Text not on allowlist': '#1baf7a',
    'Added by you': '#14181e',
    'Added after check': '#b03c38',
    'Name in context': '#9a5b00',
    'Unread text': '#6b4fa0',
    'Kept by you': '#5b6470'
  };
  // The same categories in plain words, for the review pane
  const LABELS = {
    'Client name': 'Client names',
    'Number or money': 'Numbers and amounts',
    'Identifier': 'IDs and codes',
    'Email': 'Email addresses',
    'Name in comment': 'Names in customer comments',
    'Text not on allowlist': 'Words not on the safe list',
    'Added by you': 'Boxes you drew',
    'Added after check': 'Hidden after the check',
    'Name in context': 'Names spotted by on-device AI',
    'Unread text': 'Text the reader could not read',
    'Kept by you': 'Kept visible by you'
  };
  const label = t => (t === 'Number or money' && S.fakeNumbers ? 'Numbers (replaced with invented values)' : LABELS[t] || t);
  // a decision the user made, as opposed to one the rules made
  const byUser = m => m.userOff || m.src === 'manual' || m.src === 'check' || m.src === 'user';

  function clientNames() { return $('client-names').value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean); }
  function extraAllow() { return new Set($('extra-allow').value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)); }

  // a word marked "Safe to keep", as it is looked up: letters (accented too), digits, hyphens and apostrophes
  const sessionKey = t => String(t).replace(/’/g, "'").replace(/[^\p{L}\p{N}_'-]/gu, '').replace(/^'+|'+$/g, '');
  function classify(text) {
    const raw = text.trim();
    const clean = raw.replace(/^[^\p{L}\p{N}_€$£¥₹%#@]+|[^\p{L}\p{N}_€$£¥₹%]+$/gu, '');
    if (!clean) return null;
    const low = clean.toLowerCase();
    if (clientNames().some(n => n && (low.includes(n) || n.split(/\s+/).includes(low)))) return 'Client name';
    if (/\w@\w/.test(raw) || (/@/.test(raw) && /\./.test(raw))) return 'Email';
    if (/^(19|20)\d{2}$/.test(clean) || /^(q[1-4]|h[12]|fy\d{2,4}|w\d{1,2}|p\d{1,2})$/i.test(clean)) return null;
    // period and rank labels BI tools use: rolling windows (L12M, R12M, T12M, L30D, P3M), quarter and fiscal ranges
    // (Q1-Q3, FY25-26, 2025-26) and rank markers (#1). They name a time window or a position, never a value.
    if (/^[lrtpn]\d{1,3}[dwmqy]$/i.test(clean) || /^q[1-4][-–]q[1-4]$/i.test(clean) || /^fy\d{2}[-–/]\d{2}$/i.test(clean)
      || /^(19|20)\d{2}[-–/]((19|20)?\d{2})$/.test(clean) || /^#\d{1,2}$/.test(clean)) return null;
    if (/[A-Za-z]{2,}[-_]?\d{3,}|\d{3,}[-_][A-Za-z]/.test(clean)) return 'Identifier';
    if (!/[\p{L}\p{N}]/u.test(clean)) return null;   // symbols only: a row of rating stars read as "%%%%%", a lone "$"
    if (/[\d€$£¥₹%]/.test(clean)) return 'Number or money';
    if (clean.length <= 1) return null;
    const safe = w => ALLOW.has(w) || extraAllow().has(w);
    if (safe(low) || S.sessionAllow.has(sessionKey(low))) return null;
    // a compound or an elided word ("Sous-total", "d'affaires", "Nord/Süd") is safe when every part is
    const parts = low.replace(/’/g, "'").split(/[-/&']/).filter(Boolean);
    if (parts.length > 1 && parts.some(p => p.length > 1) && parts.every(p => p.length <= 1 || safe(p))) return null;
    return 'Text not on allowlist';
  }

  // Row numbers: a column of whole numbers counting up by one, row after evenly spaced row (a spreadsheet's row
  // headers, a ranked list's 1, 2, 3…), at least five of them. They number the rows; they report nothing.
  function indexColumns(words) {
    const nums = words.filter(w => !w.ghost && /^\d{1,4}$/.test(w.text.trim()));
    const safe = new Set();
    const cols = [];
    nums.forEach(w => {
      const c = cols.find(c => Math.abs(c[0].x + c[0].w - (w.x + w.w)) < Math.max(4, c[0].h * 0.6) || Math.abs(c[0].x - w.x) < Math.max(4, c[0].h * 0.6));
      if (c) c.push(w); else cols.push([w]);
    });
    cols.filter(c => c.length >= 5).forEach(c => {
      const seen = new Map(); c.forEach(w => { const k = Math.round(w.y); if (!seen.has(k) || seen.get(k).conf < w.conf) seen.set(k, w); });
      const col = [...seen.values()].sort((a, b) => a.y - b.y);
      let run = [col[0]];
      const flush = () => {
        if (run.length < 5) return;
        const steps = run.slice(1).map((w, i) => (w.y - run[i].y) / (+w.text - +run[i].text)).sort((a, b) => a - b), step = steps[steps.length >> 1];
        if (step > 0 && steps.every(s => Math.abs(s - step) <= step * 0.2)) run.forEach(w => { safe.add(w); if (w.twin) safe.add(w.twin); });
      };
      for (let i = 1; i < col.length; i++) {
        const dv = +col[i].text - +run[run.length - 1].text;
        if (dv === 0 && col[i].y - run[run.length - 1].y < col[i].h) { run[run.length - 1].twin = col[i]; continue; }   // the same row read twice
        if (dv >= 1 && dv <= 3) run.push(col[i]); else { flush(); run = [col[i]]; }
      }
      flush();
    });
    return safe;
  }
  // A small number that labels a visual rather than reporting a value: a count after a ranking word ("Top 5 performers",
  // "Bottom 10", "Last 30 days", "Past 12 months") or a position after a sequence word ("Week 34", "Step 2", "Tier 1",
  // "Page 1 of 3"). Judged from the words beside it on the same line; a number standing as a value ("Revenue 5",
  // "Avg resolution 3 days") is still masked.
  const RANK_WORDS = new Set(['top', 'bottom', 'first', 'last', 'best', 'worst', 'leading', 'lowest', 'highest', 'next', 'past', 'previous', 'prior', 'rolling', 'trailing', 'latest', 'recent']);
  const SEQ_WORDS = new Set(['week', 'wk', 'step', 'phase', 'tier', 'level', 'stage', 'wave', 'page', 'round', 'sprint', 'version', 'release', 'grade', 'rank', 'no', 'number']);
  function countLabels(words) {
    const safe = new Set();
    const low = w => (w ? w.text.trim().replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_%]+$/gu, '').toLowerCase() : '');
    const small = t => { const m = /^(\d{1,3})%?$/.exec(t); return !!m && +m[1] >= 1 && +m[1] <= 500; };
    const beside = (w, dir) => {
      const cy = w.y + w.h / 2, reach = Math.max(w.h, 8) * 3;
      let best = null, bd = Infinity;
      for (const v of words) {
        if (v === w || Math.abs(v.y + v.h / 2 - cy) > Math.max(v.h, w.h) * 0.6) continue;
        if (Math.min(v.x + v.w, w.x + w.w) - Math.max(v.x, w.x) > Math.min(v.w, w.w) * 0.3) continue;   // another reading of the same spot
        const gap = dir < 0 ? w.x - (v.x + v.w) : v.x - (w.x + w.w);
        if (gap >= -2 && gap <= reach && gap < bd) { bd = gap; best = v; }
      }
      return best;
    };
    for (const w of words) {
      const t = low(w);
      if (/^(top|bottom)[-_]?\d{1,3}%?$/.test(t)) { safe.add(w); continue; }      // "Top-5", "Top10"
      if (!small(t)) continue;
      const prev = beside(w, -1), p = low(prev);
      if (RANK_WORDS.has(p) || SEQ_WORDS.has(p)) { safe.add(w); continue; }
      // "Page 1 of 3": the total after "of" belongs to the same label
      if (p === 'of') { const pp = beside(prev, -1); if (pp && safe.has(pp)) safe.add(w); }
    }
    return safe;
  }

  /* ---------------- OCR (local, Tesseract in WASM) ---------------- */
  // Several readers work at once. The passes over one image are independent, so on a machine with cores and memory to
  // spare they run side by side instead of one after another; their results are merged in the same order as before, so
  // what is read does not change, only how long it takes. Each reader has its own settings and its own watchdog, and a
  // pass prepares its (large) scaled copy of the image only once a reader is free for it.
  const POOL = (() => {
    const cores = navigator.hardwareConcurrency || 2, mem = navigator.deviceMemory || 4;
    // measured: two readers on a 2-core machine read the same words about a quarter faster than one
    return Math.max(1, Math.min(3, cores, mem < 4 ? 1 : mem < 8 ? 2 : 3));
  })();
  const slots = [], waiting = [];
  // the reader reads English, with its language file from this site
  function startReader(slot) {
    slot.p = Tesseract.createWorker('eng', 1, {
      workerPath: 'lib/worker.min.js', corePath: 'lib/core', langPath: (window.VAULTSNIP_CONFIG && window.VAULTSNIP_CONFIG.langPath) || 'lang',
      workerBlobURL: false, gzip: !(window.VAULTSNIP_CONFIG && window.VAULTSNIP_CONFIG.langGzip === false), cacheMethod: 'write',
      logger: m => beat(slot, m)
    }).then(async w => { await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' }); return w; })
      .catch(e => { slot.p = null; throw e; });   // a failed start (e.g. the language file did not load) is retried next time
    return slot.p;
  }
  async function acquire() {
    const size = (S.test && S.test.pool) || POOL;
    for (;;) {
      let slot = slots.slice(0, size).find(sl => !sl.busy);
      if (!slot && slots.length < size) { slot = { p: null, busy: false, beat: 0, at: '', prog: 0, weight: 0, job: null }; slots.push(slot); }
      if (slot) { slot.busy = true; slot.quiet = false; return slot; }
      await new Promise(r => waiting.push(r));
    }
  }
  // The reader takes a few seconds to start (its program and the English language file, from this site). It starts as
  // soon as the pointer comes near the drop area, a file is dragged over the page or a sample is about to be chosen, so
  // those seconds pass while the file is being picked. Quietly: its progress is not shown until it is put to work.
  let warmed = false;
  function prewarm() {
    if (warmed || typeof Tesseract === 'undefined') return;
    warmed = true;
    const size = (S.test && S.test.pool) || POOL;
    while (slots.length < size) {
      const slot = { p: null, busy: false, beat: 0, at: '', prog: 0, weight: 0, job: null, quiet: true };
      slots.push(slot);
      startReader(slot).catch(() => {});   // a failed start is retried when the reader is needed
    }
  }
  function release(slot) { slot.busy = false; slot.prog = 0; slot.job = null; const next = waiting.shift(); if (next) next(); }
  // only progress that moves counts as a heartbeat
  function beat(slot, m) {
    const at = m.status + ':' + m.progress;
    if (at !== slot.at) { slot.at = at; slot.beat = Date.now(); }
    if ((slot.job && slot.job.failed) || slot.quiet) return;
    if (m.status && typeof m.progress === 'number') { if (/recognizing/i.test(m.status)) slot.prog = m.progress; showProgress(m.status); }
  }
  // One progress figure for a whole job: every reading pass, and for a new screenshot the check that follows. Each pass
  // counts by how much image it reads (scale squared), and the figure never goes back, so it climbs to 100% once
  // instead of restarting with every pass.
  // Two tiers. The quick passes (1.5×, a few seconds) give a first masked image the user can already look at and copy;
  // the deep passes (3×, for small print), the on-device AI checks and the six-pass re-scan then run on and only add
  // masks. What is read in the end is the same as when every pass ran before anything was shown; it is shown sooner.
  const QUICK_PASSES = [[1.5, 'normal'], [1.5, 'inverted']];
  const DEEP_PASSES = [[3, 'contrast'], [3, 'ink']];
  const READ_PASSES = QUICK_PASSES.concat(DEEP_PASSES);
  const CHECK_SCALES = [2, 1.5, 3, 3, 3, 2];
  const weightOf = scales => scales.reduce((a, k) => a + k * k, 0);
  let job = null;
  function showProgress(status) {
    if (!job || !/recognizing/i.test(status)) { if (!/recognizing/i.test(status)) setStatus(humanStatus(status), true); return; }
    // passes run side by side: the figure counts the finished ones and each running one by how far it has got
    const running = slots.reduce((a, sl) => a + (sl.busy && sl.job === job ? (sl.prog || 0) * (sl.weight || 0) : 0), 0);
    const pct = Math.min(99, Math.floor(((job.done + running) / job.total) * 100));
    job.shown = Math.max(job.shown, pct);
    setStatus(`${job.label} ${job.shown}%`, true);
  }
  function humanStatus(s) {
    if (/loading language|loading tesseract|initializ/i.test(s)) return 'Loading the on-device text reader (first run only)…';
    if (/recognizing/i.test(s)) return 'Reading text on this device…';
    return s;
  }
  // Image filters per pass. "contrast" finds short, isolated tokens ("0%", "$1M", single digits in coloured pills)
  // that the plain passes miss; "block" (page segmentation 6) reads tight table rows and badges.
  const FILTERS = { normal: 'grayscale(1)', inverted: 'invert(1) grayscale(1)', contrast: 'grayscale(1) contrast(2.2)', block: 'grayscale(1) contrast(2.2)' };
  function prep(src, scale, kind) {
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * scale); c.height = Math.round(src.height * scale);
    const pixels = kind === 'ink' || kind === 'delta';
    const x = c.getContext('2d', { willReadFrequently: pixels });
    x.imageSmoothingQuality = 'high';
    x.filter = pixels ? 'none' : (FILTERS[kind] || FILTERS.normal);
    x.drawImage(src, 0, 0, c.width, c.height);
    if (pixels) inkOnly(x, c.width, c.height, kind);
    return c;
  }
  // "ink": keeps only text-coloured pixels and draws them black on white. Text is grey, black, white or a
  // muted green/red; bars, tracks, pills and map fills are saturated or pale. This is what makes a label
  // right beside a coloured bar, or a delta under a KPI, readable when the other passes miss it.
  // "delta": keeps only green and red text, the colours of KPI changes ("▲ 1.2 pts"), which on dark themes are
  // too dim and too colourful for every other pass.
  function inkOnly(x, w, h, kind) {
    const im = x.getImageData(0, 0, w, h), d = im.data;
    let sum = 0, n = 0;
    const magenta = (r, g, b) => r > 200 && b > 200 && g < 70;   // the re-scan's mask colour: background, never ink
    for (let i = 0; i < d.length; i += 4 * 97) { if (magenta(d[i], d[i + 1], d[i + 2])) continue; sum += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; }
    const darkBg = n > 0 && sum / n < 110;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2], lum = (r + g + b) / 3, chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (magenta(r, g, b)) { d[i] = d[i + 1] = d[i + 2] = 255; continue; }
      // on dark backgrounds text is bright in at least one channel (white, or a green/red delta)
      const ink = kind === 'delta' ? ((g > r + 35 && g > b + 15 && g > 80) || (r > g + 50 && r > b + 40 && r > 110))
        : darkBg ? (Math.max(r, g, b) > 120 && chroma < 150) : (lum < 140 && chroma < 130);
      d[i] = d[i + 1] = d[i + 2] = ink ? 0 : 255;
    }
    x.putImageData(im, 0, 0);
  }
  // Watchdog: a reader reports its progress all the time it works. On a busy machine it can occasionally get stuck,
  // which used to leave the progress figure frozen for good: sometimes silent, sometimes repeating the same figure.
  // When its progress has not moved for STALL_MS, or one pass has run longer than PASS_MAX_MS (a pass normally takes
  // seconds), the stuck reader is ended and the pass runs once more with a fresh one; a second stall is reported.
  const STALL_MS = 30000, PASS_MAX_MS = 120000;
  class ReaderStalled extends Error {}
  // A bigger picture takes longer before the reader reports anything (it lays out the whole page first), so the limits
  // grow with its size: twice as long for 8 megapixels.
  function watched(promise, slot, pixels) {
    const start = slot.beat = Date.now();
    slot.at = '';
    let timer;
    const k = Math.max(1, (pixels || 0) / 4e6);
    const still = S.test && S.test.stallMs || STALL_MS * k, most = S.test && S.test.passMaxMs || PASS_MAX_MS * k;
    const stalled = new Promise((_, reject) => {
      timer = setInterval(() => { const now = Date.now(); if (now - slot.beat > still || now - start > most) reject(new ReaderStalled('reader stalled')); }, 500);
    });
    return Promise.race([promise, stalled]).finally(() => clearInterval(timer));
  }
  // make: prepares the image for this pass, once a reader is free; weight: how much it counts in the progress figure
  async function recognize(make, kind, weight) {
    // one reader for the whole pass, restarts included: a pass that stalls keeps its place instead of handing the reader
    // to the next pass in the queue, so "stopped twice" means this pass stopped twice
    const own = job, slot = await acquire();
    try {
      for (let attempt = 0; ; attempt++) {
        // another pass of the same reading already failed: the reading is over, so this pass does not start
        if (own && own.failed) throw new Error('the reading was stopped');
        slot.weight = weight || 1; slot.prog = 0; slot.job = job;
        try {
          // (starting it, and setting it up, can hang like a reading can)
          const w = await watched(slot.p || startReader(slot), slot, 0);
          if (kind === 'block') await watched(w.setParameters({ tessedit_pageseg_mode: '6' }), slot, 0);
          const canvas = make();
          // tests can make the next readings hang, to prove the watchdog recovers
          // (silent, or repeating the same progress figure for a while)
          const spin = () => { const t = setInterval(() => beat(slot, { status: 'recognizing text', progress: 0.06 }), 200); setTimeout(() => clearInterval(t), 10000); };
          const run = S.test && S.test.stalls > 0 ? (S.test.stalls--, new Promise(() => {}))
            : S.test && S.test.spins > 0 ? (S.test.spins--, spin(), new Promise(() => {}))
            : w.recognize(canvas, {}, { tsv: true, text: false, blocks: false, hocr: false });
          run.catch(() => {});   // an abandoned reading may still fail once its reader is ended
          return (await watched(run, slot, canvas.width * canvas.height)).data;
        } catch (e) {
          if (!(e instanceof ReaderStalled)) throw e;
          console.warn('The on-device reader stopped responding; restarting it.');
          const stuck = slot.p; slot.p = null;
          if (stuck) stuck.then(w => w.terminate()).catch(() => {});
          if (attempt >= 1) throw new Error('it stopped responding twice. Please try again; closing other tabs can help.');
        } finally {
          if (kind === 'block' && slot.p) await watched(slot.p.then(w => w.setParameters({ tessedit_pageseg_mode: '11' })), slot, 0).catch(() => { slot.p = null; });   // a reader left in the wrong mode is not used again
        }
      }
    } finally {
      release(slot);
    }
  }
  // A pass over a large picture (a long or dense page read at 3×) is read in strips, side by side when readers are
  // free: one reading of 20 megapixels of small print can take minutes before the reader reports any progress, and each
  // strip takes a fraction of that. Strips overlap by more than a line of text; a word belongs to the strip that holds
  // its middle within its own share of the page, so a line cut by one strip's edge is read whole by its neighbour.
  const STRIP_PIXELS = 8e6, STRIP_OVERLAP = 40;
  async function ocrPass(src, scale, kind) {
    kind = kind === true ? 'inverted' : (kind || 'normal');
    const invert = kind === 'inverted';
    const n = Math.min(Math.ceil(src.width * src.height * scale * scale / STRIP_PIXELS), Math.max(1, Math.floor(src.height / 200)));
    const step = Math.ceil(src.height / n);
    const strips = Array.from({ length: n }, (_, i) => {
      const own0 = i * step, own1 = Math.min(src.height, (i + 1) * step);
      return { own0, own1, y0: Math.max(0, own0 - (i ? STRIP_OVERLAP : 0)), y1: Math.min(src.height, own1 + (i < n - 1 ? STRIP_OVERLAP : 0)) };
    });
    const cut = st => {
      if (n === 1) return src;
      const c = document.createElement('canvas'); c.width = src.width; c.height = st.y1 - st.y0;
      c.getContext('2d').drawImage(src, 0, st.y0, src.width, c.height, 0, 0, src.width, c.height);
      return c;
    };
    const read = await Promise.all(strips.map(st => recognize(() => prep(cut(st), scale, kind), kind, scale * scale * (st.y1 - st.y0) / src.height)));
    const out = [];
    read.forEach((data, i) => {
      const st = strips[i];
      (data.tsv || '').split('\n').forEach(line => {
        const c = line.split('\t');
        if (c.length < 12 || c[0] !== '5') return;
        const text = c.slice(11).join('\t').trim(); const conf = parseFloat(c[10]);
        if (!text || conf < (/\d/.test(text) ? 12 : 30)) return;   // digits are the costliest leak: keep unsure ones
        const w = { text, conf, x: +c[6] / scale, y: +c[7] / scale + st.y0, w: +c[8] / scale, h: +c[9] / scale, line: `${i}-${c[2]}-${c[3]}-${c[4]}`, inv: invert, pass: kind };
        const mid = w.y + w.h / 2;
        if (n === 1 || (mid >= st.own0 && mid < st.own1)) out.push(w);
      });
    });
    return out;
  }
  // The enlarged passes (2× and 3×) are there for small text: they bring 11-pixel labels up to the size the reader reads
  // best. A screenshot taken on a high-density screen already has text twice that size, and enlarging it three times
  // more only costs time (a 3× pass reads 4 times the pixels of a 1.5× one). So once the text's usual height is known,
  // those passes are enlarged only as far as small text needs, never below 1.5×. Measured on the generated set: the same
  // words read, in less time on 2× screenshots.
  const SMALL_TEXT = 12;   // at 3×, text of this height or less reads at about 36 pixels, the size the reader reads best
  function textSizeFactor(words) {
    const hs = words.filter(w => w.conf >= 60 && /[A-Za-z0-9]/.test(w.text)).map(w => w.h).sort((a, b) => a - b);
    if (hs.length < 8) return 1;
    const med = hs[Math.floor(hs.length / 2)];
    return Math.max(0.5, Math.min(1, SMALL_TEXT / med));
  }
  const fitScale = (scale, k) => (scale > 1.5 ? Math.max(1.5, Math.round(scale * k * 4) / 4) : scale);
  // Several passes, merged: a word found by a later pass is kept only if no earlier pass found it.
  // adapt: read the 1.5× passes first, and enlarge the others by what the text's size needs (see above)
  // prior: words already read by earlier passes; the new ones are merged after them by the same rule
  async function readAll(src, passes, label, adapt, prior) {
    let all = (prior || []).slice();
    const mine = !job;
    if (mine) job = { total: weightOf(passes.map(p => p[0])), done: 0, shown: 0 };
    const j = job;   // this run's own figure, even if a newer screenshot starts another
    j.label = label || 'Reading text on this device…';
    try {
      // all passes at once (as many as there are readers); merged in pass order, exactly as when they ran one by one
      const run = (list, k) => Promise.all(list.map(([scale, kind, own]) => {
        const s2 = fitScale(scale, k);
        j.total -= scale * scale - s2 * s2;   // the figure counts the pixels actually read
        return ocrPass(own || src, s2, kind).then(got => { j.done += s2 * s2; return got; });
      }));
      let results;
      if (adapt && passes.some(p => p[0] > 1.5)) {
        const small = passes.filter(p => p[0] <= 1.5), big = passes.filter(p => p[0] > 1.5);
        const first = await run(small, 1);
        S.textK = textSizeFactor([].concat(...first));
        const rest = await run(big, S.textK);
        results = passes.map(p => (p[0] <= 1.5 ? first[small.indexOf(p)] : rest[big.indexOf(p)]));
      } else results = await run(passes, S.textK || 1);
      results.forEach(got => {
        // a reading with digits is never hidden by an earlier digit-free reading of the same spot ("~" vs "1.2")
        all = all.concat(got.filter(w => { const hit = all.filter(v => overlap(v, w) > 0.3); return !hit.length || (/\d/.test(w.text) && !hit.some(v => /\d/.test(v.text))); }));
      });
    } catch (e) {
      j.failed = true;   // passes still queued stop, and their progress no longer overwrites the message
      throw e;
    } finally { if (mine && job === j) job = null; }
    return plausible(all);
  }
  // C: the reader sometimes sees chart graphics as giant "words" (10-25x taller than real text, low confidence).
  // Masking those would hide whole charts, so they are dropped. Real large text (KPI numbers, titles) is kept:
  // it contains digits, or is read with high confidence at a sensible size.
  function plausible(words) {
    const hs = words.map(w => w.h).sort((a, b) => a - b);
    const med = hs.length ? hs[Math.floor(hs.length / 2)] : 10;
    return words.filter(w => {
      if (/^[1Il|!\[\]{}()]{3,}$/.test(w.text.replace(/\s/g, ''))) return false;     // bars and gridlines read as "1111"
      if (w.w < 2 && w.h <= med * 0.5 && w.conf < 80) return false;   // an axis tick (one pixel wide, a few tall) read as "1" or "0"
      const tall = w.h / med, hasDigit = /\d/.test(w.text), letters = (w.text.match(/[A-Za-z]/g) || []).length;
      if (tall > 8 && !(hasDigit && w.conf >= 90)) return false;
      if (tall > 15 && w.w > med * 15) return false;                              // a "word" as big as a block of the page (a table's column read as one): the reader's error
      if (tall > 3 && !hasDigit && (w.conf < 80 || letters < 3)) return false;
      if (tall > 4 && w.conf < 70) return false;                                   // tall, unsure "digits" drawn by chart shapes
      const chars = Math.max(1, w.text.replace(/\s/g, '').length);
      if (w.w > w.h * chars * 2.5 && w.w > med * 12 && w.conf < 85) return false;   // far too wide for its few characters
      return true;
    });
  }
  const overlap = (a, b) => {
    const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return ix * iy / Math.min(a.w * a.h || 1, b.w * b.h || 1);
  };

  /* ---------------- customer comments ---------------- */
  // On voice-of-customer and support screens the wording of a comment is the insight; who wrote it is the
  // sensitive part. When the user opts in, ordinary words inside comments stay readable, while names,
  // companies, emails, numbers and IDs inside them stay masked. Off by default.
  const STARTERS = new Set((`
i i'm i've i'd i'll we we're we've we'd we'll you you're your our ours my mine me us they they're their them it it's its this that these those there here
he she his her him who what when where why how which whose whom if once since after before until while because although though unless whether
the a an and but or so yet also still just only even very really quite too much many most more less some any every each all both either neither
no not never always often sometimes usually again already almost perhaps maybe please thanks thank sorry hello hi ok okay yes
is are was were be been being am has have had do does did don't doesn't didn't can can't cannot could couldn't would wouldn't should shouldn't
will won't shall may might must need needs needed want wants wish hope love loved like liked hate hated enjoy prefer think feel felt find found
good great excellent amazing awesome brilliant outstanding fantastic superb perfect nice fine decent solid easy simple clear fast quick smooth
bad poor terrible awful horrible slow hard difficult confusing clunky buggy broken expensive cheap overall honestly frankly generally mostly
best worst better worse new old first last next another other same different whole entire half overall finally recently lately today yesterday
export exports reporting dashboard dashboards invoice invoices invoicing billing payment payments approval approvals integration integrations
login sign setup set up search notifications notification alerts alert sync syncing upload uploads checkout onboarding training documentation docs
customer service staff agent team people everyone nobody someone something nothing everything anything
`).split(/\s+/).filter(Boolean));
  const OPEN_Q = /^["“‘'«„]/, CLOSE_Q = /["”’'»][.,!?]?$/;
  const core = t => String(t).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const normW = t => core(t).toLowerCase().replace(/’/g, "'");
  const lowerWord = c => /^\p{Ll}[\p{Ll}'’-]*$/u.test(c);
  const COMMON_END = /(ing|ed|ly|tion|sion|ment|ness|ity|able|ible|ful|less|ous|ive|est)$/;
  const knownWord = lc => ALLOW.has(lc) || STARTERS.has(lc) || S.sessionAllow.has(lc) || extraAllow().has(lc);
  // a capitalised word that opens a sentence is kept only when it is an ordinary word, never a likely name
  const startWordOk = c => { const lc = c.toLowerCase().replace(/’/g, "'"); return knownWord(lc) || (lc.length > 5 && COMMON_END.test(lc)) || (/s$/.test(lc) && knownWord(lc.slice(0, -1))); };

  // Words on the same baseline form a band; a band splits into lines wherever there is a wide horizontal gap.
  function textLines(words) {
    const bands = [];
    words.slice().sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2)).forEach(w => {
      const cy = w.y + w.h / 2;
      const b = bands.find(b => Math.abs(b.cy - cy) < Math.min(b.mh, w.h) * 0.7);
      if (b) b.words.push(w); else bands.push({ cy, mh: w.h, words: [w] });
    });
    const lines = [];
    bands.forEach(b => {
      const ws = b.words.sort((a, c) => a.x - c.x);
      const mh = ws.map(w => w.h).sort((a, c) => a - c)[Math.floor(ws.length / 2)];
      let cur = null;
      ws.forEach(w => {
        if (cur && w.x - cur.right < mh * 2.5) { cur.words.push(w); cur.right = Math.max(cur.right, w.x + w.w); cur.top = Math.min(cur.top, w.y); cur.bottom = Math.max(cur.bottom, w.y + w.h); }
        else lines.push(cur = { words: [w], mh, left: w.x, right: w.x + w.w, top: w.y, bottom: w.y + w.h });
      });
    });
    return lines.sort((a, b) => a.top - b.top || a.left - b.left);
  }
  // A comment line starts with an opening quote, or reads as a sentence (7+ words, mostly lower case, with punctuation),
  // or continues the comment on the line above.
  // The extra passes sometimes read part of a clear word as a stray number ("16" over "shipments").
  // Such a reading is a ghost when it sits on top of a confidently read word.
  const alphaSure = w => w.conf >= 85 && !/\d/.test(w.text) && (w.text.match(/\p{L}/gu) || []).length >= 1;
  const ghostOf = (w, words) => /\d/.test(w.text) && (w.text.match(/\p{L}/gu) || []).length < 3 && words.some(v => v !== w && alphaSure(v) && overlap(v, w) > 0.3);
  function findComments(words) {
    words.forEach(w => { delete w.cmStart; delete w.inCm; delete w.ghost; });
    const ghosts = words.filter(w => ghostOf(w, words));
    const out = []; let blocks = 0;
    textLines(words.filter(w => !ghosts.includes(w))).forEach(l => {
      const toks = l.words.map(w => w.text), cores = toks.map(core).filter(Boolean);
      if (!cores.length) return;
      const lowers = cores.filter(lowerWord).length;
      const quoted = OPEN_Q.test(toks[0]) && cores.length >= 3;
      const prose = cores.length >= 7 && lowers / cores.length >= 0.6 && /[.,!?;]/.test(toks.join(' '));
      const prev = out.find(c => c.open && Math.abs(c.left - l.left) < c.mh * 2 && l.top - c.bottom > -2 && l.top - c.bottom < c.mh * 1.2);
      const cont = !quoted && prev && lowers / cores.length >= 0.4;
      if (!(quoted || prose || cont)) return;
      if (prev) prev.open = false;
      if (!cont) blocks++;
      l.open = !CLOSE_Q.test(toks[toks.length - 1]);
      let start = true;
      l.words.forEach(w => { w.inCm = true; w.cmStart = start || OPEN_Q.test(w.text); const c = core(w.text); start = /[.!?]["”’)]*$/.test(w.text) || (start && !c); });
      out.push(l);
    });
    out.blocks = blocks;
    // a ghost on comment wording that is kept is not a number to mask
    ghosts.forEach(w => { const cx = w.x + w.w / 2, cy = w.y + w.h / 2; if (out.some(l => cx >= l.left - 4 && cx <= l.right + 4 && cy >= l.top - 4 && cy <= l.bottom + 4)) { w.inCm = true; w.ghost = true; } });
    return out;
  }
  function commentType(w) {
    if (w.ghost) return null;
    const t = classify(w.text), c = core(w.text);
    if (t && t !== 'Text not on allowlist') return t;           // names you listed, emails, IDs, numbers and money
    if (!t || !c || lowerWord(c) || /^I(['’]\w+)?$/.test(c)) return null;
    return w.cmStart && startWordOk(c) ? null : 'Name in comment';
  }
  const inComment = w => { const cx = w.x + w.w / 2, cy = w.y + w.h / 2; return S.comments.some(l => cx >= l.left - 4 && cx <= l.right + 4 && cy >= l.top - 4 && cy <= l.bottom + 4); };
  // The replica may only quote words that were readable in the approved image; anything else becomes "[…]".
  function scrubQuote(q) {
    const names = clientNames();
    const ok = w => S.commentVocab.has(w) || knownWord(w);
    return String(q == null ? '' : q).slice(0, 400).split(/\s+/).filter(Boolean).map(tok => {
      if (/^\[(…|\.\.\.|hidden|redacted|masked|client|name)\]\W*$/i.test(tok)) return '[…]';
      const lc = normW(tok);
      if (!lc) return tok;
      if (/\d|@|https?:|www\./i.test(tok)) return '[…]';
      if (names.some(n => lc.includes(n) || n.split(/\s+/).includes(lc))) return '[…]';
      if (ok(lc) || (/[-']/.test(lc) && lc.split(/[-']/).filter(Boolean).every(ok))) return tok;
      return '[…]';
    }).join(' ').replace(/(\[…\][^\s\p{L}\p{N}]*\s*){2,}/gu, '[…] ').replace(/\s+([.,!?;:])/g, '$1').trim();
  }

  /* ---------------- masks ---------------- */
  // A year-like number ("2000") is a label, unless it is one tick of an axis of values (0, 2000, 4000, 6000): numbers on
  // its row or column, evenly spaced and evenly stepped, that are not all years. Then it is a value like its neighbours.
  const YEARLIKE = /^(19|20)\d{2}$/;
  const plainNum = t => { const c = String(t).trim().replace(/[-–]$/, ''); return /^\d[\d,]*(\.\d+)?$/.test(c) ? parseFloat(c.replace(/,/g, '')) : NaN; };
  function yearOnValueAxis(w, words) {
    const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
    const lines = [
      words.filter(v => Math.abs(v.y + v.h / 2 - cy) < Math.max(v.h, w.h) * 0.6 && Math.abs(v.h - w.h) < Math.max(v.h, w.h) * 0.4),   // its row
      words.filter(v => Math.abs(v.x + v.w - (w.x + w.w)) < Math.max(4, w.h * 0.5) || Math.abs(v.x + v.w / 2 - cx) < Math.max(4, w.h * 0.5))   // its column
    ];
    return lines.some((line, i) => {
      const nums = line.filter(v => Number.isFinite(plainNum(v.text))).sort((a, b) => (i ? a.y - b.y : a.x - b.x));
      const at = nums.indexOf(w);
      if (nums.length < 3 || at < 0) return false;
      // the stretch of neighbours around it that steps evenly, in value and position
      for (let a = Math.max(0, at - 2); a <= at; a++) {
        const run = nums.slice(a, a + 3);
        if (run.length < 3 || !run.includes(w)) continue;
        const vals = run.map(v => plainNum(v.text)), pos = run.map(v => (i ? v.y + v.h / 2 : v.x + v.w / 2));
        const dv = vals[1] - vals[0], dp = pos[1] - pos[0];
        if (!dv || !dp || Math.abs(vals[2] - vals[1] - dv) > Math.abs(dv) * 0.05 || Math.abs(pos[2] - pos[1] - dp) > Math.abs(dp) * 0.25) continue;
        if (run.some(v => !YEARLIKE.test(v.text.trim().replace(/[-–]$/, '')))) return true;
      }
      return false;
    });
  }
  // The reader's box can be smaller than the text it read: a digit or a letter at either end missed ("8.5%" of "28.5%"),
  // or the tops of the letters left out. The box grows to the ink that touches it: up and down to where the letters end,
  // and for numbers sideways across gaps narrower than a space. Ink that runs on far past the line (a bar, a
  // gridline, a border) is a shape, not a letter, and stops the growth. On the device, from the picture's own pixels.
  function pixels() {
    if (!S.img) return null;
    if (!S.px || S.px.img !== S.img) S.px = { img: S.img, W: S.img.width, H: S.img.height, d: S.img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, S.img.width, S.img.height).data };
    return S.px;
  }
  const unionBox = (a, b) => {
    if (!b) return a;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  };
  function inkBox(g) {
    const P = pixels();
    if (!P || g.h < 4) return null;
    const { W, H, d } = P, h = g.h;
    const x0 = Math.max(0, Math.round(g.x)), x1 = Math.min(W - 1, Math.round(g.x + g.w)), y0 = Math.max(0, Math.round(g.y)), y1 = Math.min(H - 1, Math.round(g.y + g.h));
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    // the background: the most common colour on a ring just outside the box
    const ring = [], add = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) { const i = (y * W + x) * 4; ring.push((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4)); } };
    for (let x = x0 - 2; x <= x1 + 2; x += 2) { add(x, y0 - 3); add(x, y1 + 3); }
    for (let y = y0; y <= y1; y += 2) { add(x0 - 3, y); add(x1 + 3, y); }
    const count = new Map(); ring.forEach(c => count.set(c, (count.get(c) || 0) + 1));
    const bgKey = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!bgKey || bgKey[1] < ring.length * 0.4) return null;   // no steady background (a photo, a gradient): leave the box
    const bg = [((bgKey[0] >> 8) & 15) * 16 + 8, ((bgKey[0] >> 4) & 15) * 16 + 8, (bgKey[0] & 15) * 16 + 8];
    const ink = (x, y) => { const i = (y * W + x) * 4; return Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 90; };
    // vertical band where letters of this line can be
    const top = Math.max(0, Math.round(g.y - h * 0.35)), bot = Math.min(H - 1, Math.round(g.y + h * 1.35));
    const colInk = x => { let n = 0; for (let y = top; y <= bot; y++) if (ink(x, y)) n++; return n; };
    // a column whose ink fills the whole band, or carries on above and below it, belongs to a shape
    const shapeCol = x => { const n = colInk(x); return n > (bot - top + 1) * 0.85 || (top > 0 && bot < H - 1 && ink(x, top - 1) && ink(x, bot + 1) && n > (bot - top) * 0.5); };
    // a gap between letters, never a space between words (a space is about a quarter of the type size)
    const gap = Math.max(1, Math.round(h * 0.12)), reach = Math.round(h * 1.5);
    // sideways only for numbers and IDs: a digit read off the end is what leaks ("8.5%" of "28.5%"), while a word grown
    // sideways would swallow the next word of a name ("and", "West")
    // ...and only for a confident reading: an unsure lone "2" read from "Jan" is not a number cut short
    // (a lone digit only when read confidently: "1%" read off "-23.1%" grows, an unsure "2" read from "Jan" does not)
    const digits = (g.text.match(/\d/g) || []).length;
    const sideways = /Number|Identifier/.test(g.type || '') && digits >= 1 && (digits >= 2 ? !(g.conf < 50) : g.conf >= 70);
    let L = x0, R = x1;
    for (let x = x0 - 1, miss = 0; sideways && x >= Math.max(0, x0 - reach); x--) {
      if (shapeCol(x)) break;
      if (colInk(x)) { L = x; miss = 0; } else if (++miss > gap) break;
    }
    for (let x = x1 + 1, miss = 0; sideways && x <= Math.min(W - 1, x1 + reach); x++) {
      if (shapeCol(x)) break;
      if (colInk(x)) { R = x; miss = 0; } else if (++miss > gap) break;
    }
    // up and down from the box, row by row, over the columns it now spans; a row of ink all along is a line, not text
    const rowInk = y => { let n = 0; for (let x = L; x <= R; x++) if (ink(x, y)) n++; return n; };
    const wide = R - L + 1;
    let T = y0, B = y1;
    for (let y = y0 - 1; y >= top; y--) { const n = rowInk(y); if (!n || n > wide * 0.9) break; T = y; }
    for (let y = y1 + 1; y <= bot; y++) { const n = rowInk(y); if (!n || n > wide * 0.9) break; B = y; }
    if (L === x0 && R === x1 && T === y0 && B === y1) return null;
    return { x: L - 2, y: T - 2, w: R - L + 5, h: B - T + 5 };
  }
  // a mask over words covers whole words: a name read in pieces is not left half readable (src/shared/whole-word.ts)
  function wholeWord(g) { const P = pixels(); return P && window.VSContext ? VSContext.wholeWord({ width: P.W, height: P.H, data: P.d }, g) : null; }
  // the same box, widened to whole words
  function toWholeWords(box, core) {
    const e = wholeWord(core || box);
    if (!e) return box;
    const x = Math.min(box.x, e.x0 - 2), r = Math.max(box.x + box.w, e.x1 + 3);
    return Object.assign(box, { x, w: r - x });
  }
  const isWords = m => !/Number|Identifier/.test(m.type || '');
  function markOnly(w) {
    const regs = S.unread && S.unread.on && S.unread.state === 'ready' && S.unread.regions;
    if (!regs || /\d/.test(w.text) || !(w.conf < 60)) return false;
    const letters = (w.text.match(/[A-Za-z]/g) || []).length;
    return letters <= 3 && w.text.replace(/\s/g, '').length <= 4 && !regs.some(r => overlap(r, w) > 0.2);
  }
  const NAME_BIT = /^(?:\p{Lu}\.?|(?:\p{Lu}\.){2,3}|II|III|IV|VI|[JS]r\.?|MD|DDS|DVM|Ph\.?D\.?)$/u;
  const policyKey = () => $('client-names').value + '\n' + $('extra-allow').value;
  function buildMasks(words) {
    S.policyUsed = policyKey();
    const keep = S.keepComments;
    S.commentVocab = new Set();
    // kept comment words read with good confidence: the check does not second-guess re-readings of these pixels
    S.keptBoxes = keep ? words.filter(w => w.inCm && !w.ghost && w.conf >= 80 && !commentType(w)) : [];
    const labels = countLabels(words);
    indexColumns(words).forEach(w => labels.add(w));
    // a year-like number the user chose to mask is a value too: without this it would be "replaced" with itself
    S.valueYears = new Set(S.masks.filter(m => m.on && m.src === 'check' && YEARLIKE.test(m.text || '')).map(m => m.text));
    let flagged = words.map(w => {
      // (a scrap of a slanted label that the second look read as safe words is not masked)
      let type = w.lookSafe || w.inDate ? null : keep && w.inCm ? commentType(w) : labels.has(w) ? null : classify(w.text);
      // a scrap of two or three letters read unsurely from a map or a chart, where the text detector found no text at all,
      // is a shape, not a word: masking it only smears the map in the replica. Never a reading with a digit.
      if (type && markOnly(w)) type = null;
      if (!type && !w.lookSafe && !w.inDate && YEARLIKE.test(w.text.trim().replace(/[-–]$/, '')) && yearOnValueAxis(w, words)) { type = 'Number or money'; S.valueYears.add(w.text.trim().replace(/[-–]$/, '')); }
      if (keep && w.inCm && !type && normW(w.text)) S.commentVocab.add(normW(w.text));
      return Object.assign({}, w, { type });
    });
    // an initial, a "Jr" or a "V" is harmless alone, but next to a hidden name it is part of that name
    const ofName = flagged.filter(w => w.type && /^(Text not on allowlist|Client name)$/.test(w.type) && /\p{L}{2}/u.test(w.text));
    flagged.forEach(w => {
      if (w.type || w.lookSafe || w.inDate || !NAME_BIT.test(w.text)) return;
      const n = ofName.find(v => Math.abs(v.y + v.h / 2 - w.y - w.h / 2) <= 0.5 * Math.max(v.h, w.h) && Math.max(v.x, w.x) - Math.min(v.x + v.w, w.x + w.w) <= 0.8 * Math.max(v.h, w.h));
      if (n) w.type = n.type;
    });
    flagged = flagged.filter(w => w.type);
    flagged.sort((a, b) => (Math.round(a.y / 8) - Math.round(b.y / 8)) || (a.x - b.x));
    const groups = [];
    flagged.forEach(w => {
      const g = groups[groups.length - 1];
      const sameLine = g && Math.abs((g.y + g.h / 2) - (w.y + w.h / 2)) < Math.max(g.h, w.h) * 0.6;
      // one number read in two pieces ("+27" and ".8%"): what lies between them is part of it, read or not
      const piece = g && g.type === w.type && w.type === 'Number or money' && (/^[.,%]/.test(w.text) || /[.,]$/.test(g.text));
      if (g && g.type === w.type && sameLine && w.x - (g.x + g.w) < Math.max(14, w.h * 1.2, piece ? 1.8 * Math.max(g.h, w.h) : 0) && w.x >= g.x) {
        const x2 = Math.max(g.x + g.w, w.x + w.w), y1 = Math.min(g.y, w.y), y2 = Math.max(g.y + g.h, w.y + w.h);
        g.text += (piece ? '' : ' ') + w.text; g.w = x2 - g.x; g.y = y1; g.h = y2 - y1; g.conf = Math.min(g.conf ?? 100, w.conf ?? 100);
      } else groups.push({ x: w.x, y: w.y, w: w.w, h: w.h, type: w.type, text: w.text, on: true, src: 'auto', conf: w.conf });
    });
    // core: the box before it grew to the ink, for the unread-text check, which judges the reader's own coverage
    const out = groups.map(g => { const p = Math.max(3, g.h * 0.18), ink = inkBox(g), core = { x: g.x - p, y: g.y - p, w: g.w + 2 * p, h: g.h + 2 * p }; const seen = { x: g.x, y: g.y, w: g.w, h: g.h }, grown = Object.assign(g, unionBox(core, ink), ink ? { core } : {});
      if (!isWords(g)) return grown;
      const x = g.x, w = g.w;
      toWholeWords(grown, seen);
      return g.x !== x || g.w !== w ? Object.assign(grown, { core }) : grown; });
    return out.concat(columnFill(out));
  }
  // Table columns: when three or more number masks stack in one column, the whole column is masked, so
  // a single digit the reader skipped between them ("5", "8" story points) cannot stay readable.
  function columnFill(masks) {
    const nums = masks.filter(m => m.type === 'Number or money' && m.w < 260);
    const used = new Set(), fills = [];
    nums.forEach(a => {
      if (used.has(a)) return;
      const col = nums.filter(b => {
        const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        return ix > 0.5 * Math.min(a.w, b.w) && Math.abs(b.h - a.h) < Math.max(a.h, b.h) * 0.35;
      }).sort((p, q) => p.y - q.y);
      if (col.length < 3) return;
      // only table rows: split into runs with a steady row step (about 1.2-3 text heights apart);
      // a gap of more than two rows ends the run, so separate sections are never joined
      const rowH = Math.min(...col.map(m => m.h));
      let run = [col[0]];
      const flush = () => {
        if (run.length >= 3) {
          const x1 = Math.min(...run.map(m => m.x)), x2 = Math.max(...run.map(m => m.x + m.w));
          const widest = Math.max(...run.map(m => m.w));
          if (x2 - x1 <= widest * 1.4 + rowH) {      // narrow cells: allow for padding differences
            run.forEach(m => used.add(m));
            const y1 = run[0].y, y2 = run[run.length - 1].y + run[run.length - 1].h;
            fills.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1, type: 'Number or money', text: '(table column)', on: true, src: 'auto' });
          }
        }
      };
      let step = 0;
      for (let i = 1; i < col.length; i++) {
        const gap = col[i].y - col[i - 1].y;
        if (gap <= 0) continue;
        // the row step is the smallest gap seen; a gap may be up to ~2 rows (one skipped number) either way
        const ok = step ? (gap <= step * 2.2 && gap * 2.2 >= step) : gap <= rowH * 4;
        if (ok) { if (!step || gap < step) step = gap; run.push(col[i]); } else { flush(); run = [col[i]]; step = 0; }
      }
      flush();
    });
    return fills;
  }
  // fill: the colour of the masks. The re-scan's "ink" pass uses magenta, which it treats as background,
  // so a label right beside a mask is not swallowed into one dark blob with it.
  // Without a fill colour, numbers are replaced with invented values of the same size (when "fake numbers" is on) and
  // every other mask stays a grey box. An image with invented numbers gets a footer strip that says so; opts.tag: false
  // leaves it out (the review view says it in the page; the layout builder must not read it as content).
  // A box lies under a blurred area when its centre does: it is blurred with the chart, so it is not drawn on its own.
  const underBlur = m => S.blurs.some(b => m.x + m.w / 2 > b.x && m.x + m.w / 2 < b.x + b.w && m.y + m.h / 2 > b.y && m.y + m.h / 2 < b.y + b.h);
  function blurAreas(x, scale) { S.blurs.forEach(b => VSInpaint.blurRegion(x, { x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale })); }
  function maskedCanvas(scale, fill, opts) {
    scale = scale || 1;
    const on = S.masks.filter(m => m.on && !underBlur(m));
    const fakes = !fill && S.fakeNumbers && on.some(isNumberMask), strip = fakes && !(opts && opts.tag === false) ? footerHeight(scale) : 0;
    const c = document.createElement('canvas');
    c.width = Math.round(S.img.width * scale); c.height = Math.round(S.img.height * scale) + strip;
    const x = c.getContext('2d');
    x.drawImage(S.img, 0, 0, c.width, c.height - strip);
    blurAreas(x, scale);
    if (!fakes) {
      x.fillStyle = fill || '#787c82';
      on.forEach(m => x.fillRect(m.x * scale, m.y * scale, m.w * scale, m.h * scale));
      return c;
    }
    paintFakes(x, on, scale);
    if (strip) drawFooter(x, c.width, c.height - strip, strip);
    return c;
  }
  const footerHeight = scale => Math.round(Math.max(26, S.img.width * scale / 55));
  // Below the picture, so it hides nothing: a forwarded image must not pass for the real report.
  function drawFooter(x, w, y, h) {
    x.fillStyle = '#20262e'; x.fillRect(0, y, w, h);
    const fs = Math.round(h * 0.42);
    x.fillStyle = '#ffffff'; x.textBaseline = 'middle'; x.textAlign = 'left';
    x.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const lead = 'Numbers in this image are made up';
    x.fillText(lead, fs, y + h / 2);
    x.font = `400 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    x.fillStyle = '#c9d1da';
    x.fillText('  ·  same scale as the real ones, never the real values  ·  names and labels are masked', fs + x.measureText(lead).width, y + h / 2);
  }

  /* ---------------- numbers replaced with invented values ---------------- */
  // A number in the masked image becomes a different, invented one of the same magnitude: the real value scaled by a
  // random factor that always changes it (0.55-0.85 or 1.18-1.8), kept to the same number of digits before the decimal
  // point, the same decimals, sign, currency, unit and separators ("$4.2M" → "$5.6M", "62.4%" → "41.9%", "21 °C" →
  // "29 °C"). It never equals the real value. Numbers stacked as an axis share one factor, so the scale still reads in
  // order. Years stay; dates become another valid date in the same year.
  const isNumberMask = m => m.type === 'Number or money' || (m.type === 'Added after check' && /\d/.test(m.text || ''));
  // Only the digits of a number are invented; the letters around them are drawn as they were read. So they may show only
  // when they say nothing: a unit, a month or a safe word. "bf_koelpin_50" or "@bradford22" would put the hidden name back.
  const UNITS = new Set('bn mn mm tn mio mrd am pm st nd rd th pp bp bps mg kg km cm mb gb tb kb hr hrs min mins sec secs yr yrs mo wk wks kw kwh mwh gwh mhz ghz'.split(' '));
  const besideNumber = w => UNITS.has(w.toLowerCase()) ? !clientNames().includes(w.toLowerCase()) : (w.length < 2 ? /^[A-Za-zµºª]$/.test(w) : !classify(w) || (!!window.VSSynth && VSSynth.monthOf(w) >= 0 && classify(w) !== 'Client name'));
  const lettersSafe = text => (String(text || '').match(/[\p{L}\p{M}]+/gu) || []).every(besideNumber);
  const redrawn = m => isNumberMask(m) && (!m.text || m.text === '(table column)' || lettersSafe(m.text));   // otherwise a grey box
  function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // two significant figures: 64,947 → 65,000, 0.0734 → 0.073
  const roundTo2 = x => { if (!x) return x; const p = Math.pow(10, Math.floor(Math.log10(Math.abs(x))) - 1); return Math.round(x / p) * p; };
  const randomFactor = r => (r() < 0.5 ? 0.55 + r() * 0.3 : 1.18 + r() * 0.62);
  // exact: the value to show (an axis tick rebuilt on an even scale); otherwise the real value is scaled at random
  function fakeValue(text, seed, exact, depth = 0) {
    const r = seeded(seed), digit = (lo = 0) => String(lo + Math.floor(r() * (10 - lo)));
    // a date moves back by the page's shift in its own format, like every other date on the page (web/synth.js)
    const isDate = t => window.VSSynth && VSSynth.fakeDate(t, S.seed || 1);
    const date = isDate(text);
    if (date) return date;
    // a value and a date read as one ("$48,626 7/22/2026"): each part on its own
    const parts = text.trim().split(/\s+/);
    if (parts.length > 1 && parts.some(isDate)) return parts.map((t, i) => isDate(t) || fakeValue(t, seed + i * 7919, i === 0 ? exact : undefined, depth)).join(' ');
    // a time stays a valid time ("07:42" → "19:05", "4:30 PM" → "9:12 PM")
    const time = /^(\D*?)(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(\s*[AaPp]\.?[Mm]\.?)?(\D*)$/.exec(text.trim());
    if (time) {
      const h12 = time[5] ? 12 : 24, h = h12 === 12 ? 1 + Math.floor(r() * 12) : Math.floor(r() * 24), two = () => String(Math.floor(r() * 60)).padStart(2, '0');
      const out = time[1] + String(h).padStart(time[2].length, '0') + ':' + two() + (time[4] ? ':' + two() : '') + (time[5] || '') + time[6];
      return out === text.trim() && depth < 8 ? fakeValue(text, seed + 1, undefined, depth + 1) : out;
    }
    // several ticks the reader joined into one box ("0 20 40 … 540") become one even scale, not unrelated numbers
    const ticks = text.trim().split(/\s+/), joined = ticks.join(' ');
    if (exact == null && ticks.length >= 3 && ticks.every(t => /^\d[\d,]*(\.\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 12)) {
      const vals = ticks.map(t => parseFloat(t.replace(/,/g, ''))), st = vals[1] - vals[0];
      if (st && vals.every((v, i) => Math.abs(v - vals[0] - i * st) <= Math.abs(st) * 0.01)) {
        const dec = Math.max(...ticks.map(t => (t.split('.')[1] || '').length)), comma = ticks.some(t => t.includes(','));
        const fmt = v => { const [a, b] = v.toFixed(dec).split('.'); return (comma ? a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : a) + (b ? '.' + b : ''); };
        for (let k = 0; k < 40; k++) {
          const f = randomFactor(r), s2 = roundTo2(st * f), a = vals[0] === 0 ? 0 : roundTo2(vals[0] * f);
          const next = vals.map((_, i) => a + i * s2);
          if (next.some(v => v < 0 || !Number.isFinite(v) || v >= 1e12)) continue;
          const out = next.map(fmt).join(' ');
          if (out !== joined && Math.abs(out.length - joined.length) <= Math.max(2, joined.length * 0.08)) return out;
        }
      }
    }
    // the exact value (an axis tick) belongs to the text's main number, the longest run of digits
    const runs = text.match(/\d[\d,]*(?:\.\d+)?/g) || [], longest = runs.reduce((a, b) => (b.length > a.length ? b : a), '');
    let first = true;
    let out = text.replace(/\d[\d,]*(?:\.\d+)?/g, (run, offset) => {
      if (/^(19|20)\d{2}$/.test(run) && !(S.valueYears && S.valueYears.has(run))) return run;   // a year is a label, not a value (unless an axis of values)
      if (/\/\s*$/.test(text.slice(0, offset))) return run;                          // the scale of a rating ("/ 5") stays
      const outOf = /^\s*\/\s*(\d+(?:\.\d+)?)/.exec(text.slice(offset + run.length)), cap = outOf ? parseFloat(outOf[1]) : Infinity;
      const [intPart, dec = ''] = run.split('.'), plain = intPart.replace(/,/g, ''), v = parseFloat(plain + (dec ? '.' + dec : ''));
      const afterColon = text[offset - 1] === ':', pct = text.slice(offset + run.length).trim().startsWith('%');
      let n;
      if (plain.length > 15) n = digit(1) + Array.from({ length: plain.length - 1 }, () => digit()).join('') + (dec ? '.' + Array.from({ length: dec.length }, () => digit()).join('') : '');   // a long run of digits (an ID, or ticks read as one): new digits, never "6e+23"
      else if (afterColon) n = String(Math.floor(r() * 60)).padStart(plain.length, '0');  // minutes or seconds stay valid
      else if (pct && v >= 100) n = String(90 + Math.floor(r() * 10)) + (dec ? '.' + Array.from({ length: dec.length }, () => digit()).join('') : '');   // 100% becomes a high percentage
      else {
        // the real value scaled, kept to the same number of digits (a percentage stays at or under 100); a whole number
        // that would round back to itself (1 × 1.3) is not a change
        const fit = x => { const s = Math.round(x).toString(); return x > 0 && s.length === plain.length && (!pct || x <= 100) && x <= cap && (dec || Math.round(x) !== v); };
        const mine = exact != null && first && run === longest;
        if (mine && exact === 0) { first = false; return run.replace(/\d/g, '0').replace(/^0+(?=0)/, ''); }   // an axis's 0 stays 0
        let f = randomFactor(r), nv = mine ? exact : v * f;
        if (mine) first = false;
        if (!fit(nv)) nv = v * (f > 1 ? 0.55 + r() * 0.3 : 1.18 + r() * 0.62);
        if (v === 0 || !fit(nv)) nv = parseFloat(plain.length === 1 ? digit(1) : digit(1) + Array.from({ length: plain.length - 1 }, () => digit()).join('')) + (dec ? r() : 0);
        if (nv > cap) nv = cap * (0.5 + 0.45 * r());                                  // a score stays within its scale
        n = dec ? nv.toFixed(dec.length) : String(Math.round(nv));
        const [ni, nd] = n.split('.');
        n = ni.padStart(plain.length, '0').slice(-Math.max(plain.length, ni.length)) + (nd ? '.' + nd : '');
      }
      const [ni2, nd2] = n.split('.');
      const grouped = intPart.includes(',') ? ni2.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ni2;
      return grouped + (nd2 !== undefined ? '.' + nd2 : '');
    });
    // try again only when there is a number to change (a lone year stays as it is), and never endlessly
    if (out === text && exact !== 0 && depth < 8 && (text.match(/\d[\d,]*(?:\.\d+)?/g) || []).some(run => !/^(19|20)\d{2}$/.test(run) || (S.valueYears && S.valueYears.has(run)))) out = fakeValue(text, seed + 7, undefined, depth + 1);
    return out;
  }
  // Numbers stacked as an axis (three or more in a column or a row, evenly spaced) share one factor, so the invented scale
  // stays in order and evenly stepped.
  const subseq = (a, b) => { let i = 0; for (const c of b) if (c === a[i]) i++; return i === a.length; };
  function axisFactors(nums) {
    const main = t => (t.match(/\d[\d,]*(?:\.\d+)?/g) || ['NaN']).reduce((a, b) => (b.length > a.length ? b : a));
    // (text the second look read where the page reader missed it counts like any other reading)
    const out = new Map(), txt = m => m.read || m.text, val = m => parseFloat(main(txt(m)).replace(/,/g, ''));
    const lines = (key, along, cross) => {
      const groups = [];
      nums.filter(m => !out.has(m) && Number.isFinite(val(m))).forEach(m => {
        // ticks of one axis are alike in size: a big KPI value above a chart is not one of them
        const g = groups.find(g => Math.abs(key(g[0]) - key(m)) < Math.max(4, Math.min(g[0].w, m.w) * 0.6) && Math.abs(g[0].h - m.h) < Math.max(g[0].h, m.h) * 0.4);
        if (g) g.push(m); else groups.push([m]);
      });
      // one line of numbers can hold several axes (two charts one above the other) and stray figures far away: split
      // it where neighbours are much further apart than usual on that line, and judge each run on its own
      const runs = [];
      groups.filter(g => g.length >= 3).forEach(g => {
        g.sort((a, b) => along(a) - along(b));
        const gaps = g.slice(1).map((m, i) => along(m) - along(g[i])).sort((a, b) => a - b), usual = gaps[Math.floor(gaps.length / 2)];
        let run = [g[0]];
        for (let i = 1; i < g.length; i++) {
          if (along(g[i]) - along(g[i - 1]) > usual * 2.5) { runs.push(run); run = []; }
          run.push(g[i]);
        }
        runs.push(run);
      });
      // an axis is evenly spaced, and steps its values evenly too (8, 7, 6, 5…); a table column of real figures does not,
      // and sharing a factor there would keep the true ratios between its rows
      // A tick the reader missed (or kept apart) leaves a double gap: each gap may span a whole number of steps, as long as
      // its value changes by the same number of steps.
      const isAxis = g => {
        const gaps = g.slice(1).map((m, i) => along(m) - along(g[i])), unit = Math.min(...gaps);
        if (!(unit > 0)) return false;
        const n = gaps.map(d => Math.round(d / unit));
        if (n.some((k, i) => k < 1 || k > 3 || Math.abs(gaps[i] / k - unit) > unit * 0.3)) return false;
        const vals = g.map(val), per = vals.slice(1).map((v, i) => (v - vals[i]) / n[i]), ms = per.reduce((a, b) => a + b, 0) / per.length;
        return ms !== 0 && per.every(d => Math.abs(d - ms) <= Math.abs(ms) * 0.1);
      };
      // the longest stretch that is an axis: a stray figure read beside the first or last tick does not spoil the rest
      const axisIn = run => {
        for (let len = run.length; len >= 3; len--) for (let i = 0; i + len <= run.length; i++) { const g = run.slice(i, i + len); if (isAxis(g)) return g; }
        return null;
      };
      runs.map(axisIn).filter(Boolean).forEach(g => {
        const vals = g.map(val), gaps = g.slice(1).map((m, i) => along(m) - along(g[i])), unitGap0 = Math.min(...gaps);
        const idx = [0]; gaps.forEach(d => idx.push(idx[idx.length - 1] + Math.round(d / unitGap0)));
        const perStep = (vals[vals.length - 1] - vals[0]) / idx[idx.length - 1];
        // one factor for the whole axis, tried until every tick keeps its number of digits
        const r = seeded(hash(g.map(txt).join('|'))), digits = v => String(Math.floor(Math.abs(v))).length;
        const decs = Math.max(...g.map(m => ((main(txt(m)).match(/\.(\d+)/) || [])[1] || '').length)), unit = Math.pow(10, -decs), q = v => Math.round(v / unit) * unit;
        // last, factors close to 1: an axis from 0 to 9,000 keeps its digits only for a factor between 1 and 1.11, which the
        // random ones never are; a nearby round scale reads far better than unrelated numbers
        const NEAR = [1.15, 0.87, 1.1, 0.9, 1.06, 0.94];
        // and last of all, the same with a digit more or fewer allowed on a few ticks (an axis from 0 to 1,000,000 crosses two
        // digit counts, which no single factor keeps)
        for (let k = 0; k < 24 + 2 * NEAR.length; k++) {
          const late = k >= 24, loose = k >= 24 + NEAR.length;
          // a new start and a new step, at the labels' precision (so the steps stay exactly even); counted in steps, so a
          // missing tick leaves its gap, and anchored on the axis's 0 when it has one, which stays exactly 0
          // the step a round number (two significant figures, as real axes are), except in the last tries
          const f = late ? NEAR[(k - 24) % NEAR.length] : randomFactor(r), z = vals.indexOf(0), nice = x => (k < 16 || late ? roundTo2(x) : x);
          const qs = q(nice(perStep * f)) || Math.sign(perStep) * unit;
          // an axis that runs down to 0 is anchored there even when the reader missed the 0 itself
          // (a small scale such as 8, 7, 6 has no other even scale through 0 of the same digits: then it floats free)
          const k0 = z >= 0 ? idx[z] : -vals[0] / perStep, kz = (z >= 0 || k < 12 || late) && Math.abs(k0 - Math.round(k0)) < 0.02 ? Math.round(k0) : null;
          const start = q(nice(vals[0] * f));
          const next = idx.map(k => (kz != null ? (k - kz) * qs : start + k * qs)).map(q), idx_ = idx;
          const sameSize = (v, w) => (loose ? Math.abs(digits(v) - digits(w)) <= 1 : digits(v) === digits(w));
          if (next.every((v, i) => (vals[i] === 0 ? v === 0 : v > 0 && sameSize(v, vals[i]) && v !== vals[i]))) {
            g.forEach((m, i) => out.set(m, next[i]));
            // a tick at a missing step (kept out by its odd size: the reader joined a stray letter to it) takes the same
            // scale when its value is the one that step should have
            // one step's length averaged over the whole axis, so one tick read off-centre does not skew it
            const a0 = along(g[0]), last = idx_[idx_.length - 1], unitGap = (along(g[g.length - 1]) - a0) / last, unitVal = perStep;
            // in the axis's column (or row): it overlaps one of its ticks across the axis, whatever its own edges (a tick read
            // with its tick mark is wider, and its right edge no longer lines up)
            const span = cross === 'x' ? m => [m.x, m.x + m.w] : m => [m.y, m.y + m.h];
            const sameLine = m => g.some(t => { const a = span(m), b = span(t); return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0.5 * Math.min(a[1] - a[0], b[1] - b[0]); });
            nums.filter(m => !out.has(m) && Number.isFinite(val(m)) && sameLine(m)).forEach(m => {
              const k = (along(m) - a0) / unitGap, idx = Math.round(k);
              // anywhere along the axis, inside or past either end, as long as its value is the one that step should have
              if (Math.abs(k - idx) > 0.3) return;
              const want = vals[0] + idx * unitVal;
              const v = q(kz != null ? (idx - kz) * qs : start + idx * qs);
              if (Math.abs(val(m) - want) <= Math.abs(unitVal) * 0.1 && Math.abs(digits(v) - digits(val(m))) <= 1 && v >= 0 && (v === 0) === (val(m) === 0)) out.set(m, v);
              // a tick the reader misread by a digit ("1,440" where the step says 11,440), standing exactly on its step:
              // it takes the scale's value too, so the axis does not show one stray number
              else if (Math.abs(k - idx) <= 0.15 && want > 0 && v > 0 && [0, -1, 1, -2, 2].some(d => subseq(String(Math.round(val(m))), String(Math.round(want) + d)))) out.set(m, v);
            });
            break;
          }
        }
      });
    };
    // positions are measured at each label's middle: a tick read with a stray letter beside it has a taller box
    lines(m => m.x + m.w, m => m.y + m.h / 2, 'x');       // y-axis ticks: one column, right-aligned
    lines(m => m.x, m => m.y + m.h / 2, 'x');             // or left-aligned (some read with their tick mark, some without)
    lines(m => m.x + m.w / 2, m => m.y + m.h / 2, 'x');   // or centred
    lines(m => m.y + m.h / 2, m => m.x + m.w / 2, 'y');   // x-axis ticks: one row
    return out;
  }
  // Finds a total in a row of numbers, so the invented total equals the sum of the invented parts. The values are numbers,
  // as fakeValue expects for the exact value to show.
  function totalLinks(nums) {
    const out = new Map();
    const val = m => parseFloat((m.text.match(/\d[\d,]*(?:\.\d+)?/g) || ['NaN'])[0].replace(/,/g, ''));
    const isPct = m => /^\s*\d[\d.,]*\s*%/.test(m.text) || /%\s*$/.test(m.text);
    // Sum-of-parts: in a Y band, if one value ≈ sum of the rest (±6%), make faked total = sum of faked parts
    const yBands = [];
    nums.filter(m => !isPct(m)).forEach(m => {
      const b = yBands.find(b => Math.abs(b[0].y + b[0].h / 2 - (m.y + m.h / 2)) < Math.max(b[0].h, m.h) * 0.6);
      if (b) b.push(m); else yBands.push([m]);
    });
    yBands.forEach(band => {
      if (band.length < 3) return;
      const vals = band.map(m => ({ m, v: val(m) })).filter(x => Number.isFinite(x.v));
      if (vals.length < 3) return;
      vals.sort((a, b) => b.v - a.v);
      const partSum = vals.slice(1).reduce((s, x) => s + x.v, 0);
      if (Math.abs(vals[0].v - partSum) / Math.max(1, partSum) > 0.06) return;
      // Already faked parts sum; force total to match
      const partMasks = vals.slice(1).map(x => x.m);
      const totalM = vals[0].m;
      const fakeParts = partMasks.map(m => parseFloat((fakeValue(m.text, hash(m.text + '|' + Math.round(m.x) + '|' + Math.round(m.y)), undefined) || '0').replace(/[^0-9.]/g, '')) || val(m));
      const fakeTotal = fakeParts.reduce((s, v) => s + v, 0);
      if (Number.isFinite(fakeTotal)) out.set(totalM, fakeTotal);
    });
    return out;
  }
  // Paints number masks with the background colour and an invented value in the same style; other masks stay grey. A
  // column-fill block (digits the reader skipped) gets the background colour, then its numbers on top.
  function paintFakes(x, masks, scale) {
    const src = document.createElement('canvas'); src.width = S.img.width; src.height = S.img.height;
    const sx = src.getContext('2d', { willReadFrequently: true }); sx.drawImage(S.img, 0, 0);
    const colours = m => {
      const W = S.img.width, H = S.img.height, x0 = Math.max(0, Math.floor(m.x)), y0 = Math.max(0, Math.floor(m.y)), x1 = Math.min(W, Math.ceil(m.x + m.w)), y1 = Math.min(H, Math.ceil(m.y + m.h));
      if (x1 - x0 < 2 || y1 - y0 < 2) return { bg: '#ffffff', ink: '#333333', bold: false };
      const d = sx.getImageData(x0, y0, x1 - x0, y1 - y0).data, w = x1 - x0, h = y1 - y0;
      const edge = []; for (let i = 0; i < w; i++) edge.push(i, i + (h - 1) * w); for (let j = 0; j < h; j++) edge.push(j * w, j * w + w - 1);
      const bgC = [0, 1, 2].map(k => { const v = edge.map(p => d[p * 4 + k]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; });
      let best = 0, ink = [51, 51, 51], dark = 0;
      for (let p = 0; p < w * h; p++) { const dist = Math.abs(d[p * 4] - bgC[0]) + Math.abs(d[p * 4 + 1] - bgC[1]) + Math.abs(d[p * 4 + 2] - bgC[2]); if (dist > 90) dark++; if (dist > best) { best = dist; ink = [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]; } }
      if (best < 60) ink = (bgC[0] + bgC[1] + bgC[2]) / 3 > 128 ? [40, 40, 40] : [235, 235, 235];
      return { bg: `rgb(${bgC.join(',')})`, ink: `rgb(${ink.join(',')})`, bold: dark / (w * h) > 0.22 };
    };
    const plainNums = masks.filter(m => redrawn(m) && m.text && m.text !== '(table column)');
    const nums = masks.filter(redrawn), blocks = masks.filter(m => m.text === '(table column)'), axes = axisFactors(plainNums), totals = totalLinks(plainNums);
    const exact = m => axes.has(m) ? axes.get(m) : totals.has(m) ? totals.get(m) : undefined;
    // grey boxes go over a column's plain cover, so a hidden label looks hidden rather than missing
    const plain = m => redrawn(m) || blocks.includes(m), fillBox = (m, c) => { x.fillStyle = c; x.fillRect(m.x * scale, m.y * scale, m.w * scale, m.h * scale); };
    masks.filter(plain).forEach(m => fillBox(m, colours(m).bg));
    masks.filter(m => !plain(m)).forEach(m => fillBox(m, '#787c82'));
    nums.forEach(m => {
      if (!m.text || m.text === '(table column)') return;
      const c = colours(m), value = fakeValue(m.text, hash(m.text + '|' + Math.round(m.x) + '|' + Math.round(m.y)), exact(m));
      const inner = (m.h / 1.36) * scale;                                               // masks are padded by ~18% on each side
      let size = Math.max(7, inner / 0.72);
      x.save(); x.beginPath(); x.rect(m.x * scale, m.y * scale, m.w * scale, m.h * scale); x.clip();
      x.font = `${c.bold ? 700 : 400} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      const fit = (m.w * scale - 4) / Math.max(1, x.measureText(value).width);
      if (fit < 1) { size *= fit; x.font = `${c.bold ? 700 : 400} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`; }
      x.fillStyle = c.ink; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(value, (m.x + m.w / 2) * scale, (m.y + m.h / 2) * scale + size * 0.04);
      x.restore();
    });
  }

  /* ---------------- on-device name check (contextual AI) ---------------- */
  // A second opinion on words the rules keep: a safe word used as a name ("May Chen", "Delta Airlines").
  // A small PII model runs in a Web Worker (ml/ml-worker.js) on this device and can only ADD masks.
  // Words the user marked safe or listed as safe are never touched. If it cannot run, the rules' masks stand.
  let ctxClient = null;
  function ctxWorkerUrl() {
    const cfg = window.VAULTSNIP_CONFIG || {};
    const q = new URLSearchParams({ models: new URL(cfg.mlModels || 'models/', location.href).href, gz: cfg.mlGzip === false ? '0' : '1' });
    return new URL('ml/ml-worker.js?' + q, location.href);
  }
  async function scoreContext() {
    S.ctx.lines = null; S.ctx.scores = null;
    if (!S.ctx.on || !window.VSContext || !S.words.length) { S.ctx.state = S.ctx.on ? 'idle' : 'off'; return renderCtxNote(); }
    S.ctx.state = 'running'; renderCtxNote();
    const words = S.words;
    try {
      ctxClient = ctxClient || new VSContext.ContextClassifier(VSContext.moduleWorker(ctxWorkerUrl()), { timeoutMs: 60000 });
      const lines = textLines(words.filter(w => !w.ghost)).map(l => l.words);
      const scores = await ctxClient.score(lines.map(l => l.map(w => w.text)));
      if (S.words !== words) return;   // another screenshot started meanwhile: these scores belong to the old one
      S.ctx.scores = scores; S.ctx.lines = lines; S.ctx.state = 'ready';
    } catch (e) {
      if (S.words !== words) return;
      console.warn('On-device name check unavailable:', e);
      S.ctx.state = 'error';
    }
    renderCtxNote();
  }
  function contextMasks() {
    if (!S.ctx.on || !S.ctx.scores || !window.VSContext) return [];
    // the same keys as "Safe to keep" stores (sessionAllow) and the safe-words list (extraAllow)
    const approved = t => { const lc = t.trim().replace(/^[^\p{L}\p{N}_€$£¥₹%#@]+|[^\p{L}\p{N}_€$£¥₹%]+$/gu, '').toLowerCase(); return S.sessionAllow.has(sessionKey(lc)) || extraAllow().has(lc); };
    const out = [];
    S.ctx.lines.forEach((line, li) => {
      const words = line.map(w => ({ text: w.text, kept: !(S.keepComments && w.inCm ? commentType(w) : classify(w.text)) && !approved(w.text) }));
      VSContext.contextualHits(words, S.ctx.scores[li]).forEach(i => {
        const w = line[i], p = Math.max(3, w.h * 0.18);
        out.push({ x: w.x - p, y: w.y - p, w: w.w + 2 * p, h: w.h + 2 * p, type: VSContext.CONTEXT_TYPE, text: w.text, on: true, src: 'auto' });
      });
    });
    return out;
  }
  /* ---------------- unread text (on-device text-region detector) ---------------- */
  // The reader can miss words (tiny, rotated, coloured, low contrast), and a missed word is never classified, so it is
  // never masked. A small detector model (PP-OCRv5, in the same worker) finds every patch of text without reading it;
  // any part not covered by a mask or by a word read confidently and kept is masked as unread text. It only adds masks.
  // The text detector needs only the picture, so it can start as soon as the picture is in, and run (in its worker)
  // while the reader reads; its regions are then waiting when the reading ends. Resolves to the raw regions, or the error.
  const inUnits = (r, kx, ky) => { const b = q => ({ x: q.x * kx, y: q.y * ky, w: q.w * kx, h: q.h * ky }); return Object.assign({}, r, b(r), r.core ? { core: b(r.core) } : {}, r.len ? { len: r.len * kx, thick: r.thick * kx } : {}); };
  // Text four or five pixels tall (a dashboard shown as a thumbnail) is too small for the detector at the picture's own
  // size, and for the reader too: nothing would know it is there. So it looks again at the picture twice as large, in
  // parts, and what it finds that is that small and that it had not found before is added.
  const TINY_TEXT = 9, SMALL_PARTS = 6;
  async function detectSmall(img, known) {
    const side = S.unread.limit / 2, over = 40, nx = Math.ceil(img.width / (side * 1.25)), ny = Math.ceil(img.height / (side * 0.8)), out = [];
    if (nx * ny > SMALL_PARTS) return out;   // a picture that large shows its small print large enough
    const inAny = (r, list) => { const k = r.core || r, x = k.x + k.w / 2, y = k.y + k.h / 2; return list.some(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x0 = Math.max(0, Math.floor(i * img.width / nx) - over), y0 = Math.max(0, Math.floor(j * img.height / ny) - over);
      const x1 = Math.min(img.width, Math.ceil((i + 1) * img.width / nx) + over), y1 = Math.min(img.height, Math.ceil((j + 1) * img.height / ny) + over);
      const c = document.createElement('canvas'); c.width = Math.ceil((x1 - x0) / 16) * 32; c.height = Math.ceil((y1 - y0) / 16) * 32;   // twice as large, in the detector's steps of 32
      const x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
      x.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, (x1 - x0) * 2, (y1 - y0) * 2);
      const d = x.getImageData(0, 0, c.width, c.height);
      const found = await ctxClient.detect({ width: d.width, height: d.height, data: d.data });
      for (const q of found) {
        const r = inUnits(q, 0.5, 0.5), k = r.core || r;
        // cut by an edge this part shares with its neighbour: whole over there
        if ((x0 > 0 && k.x < 2) || (y0 > 0 && k.y < 2) || (x1 < img.width && k.x + k.w > x1 - x0 - 2) || (y1 < img.height && k.y + k.h > y1 - y0 - 2)) continue;
        [r, r.core].filter(Boolean).forEach(b => { b.x += x0; b.y += y0; });
        if (Math.min(k.w, k.h) <= TINY_TEXT && !inAny(r, known) && !inAny(r, out)) out.push(r);
      }
    }
    return out;
  }
  function startDetect() {
    if (!S.unread.on || !window.VSContext || !S.img) return null;
    const img = S.img;
    return (async () => {
      ctxClient = ctxClient || new VSContext.ContextClassifier(VSContext.moduleWorker(ctxWorkerUrl()), { timeoutMs: 60000 });
      const size = VSContext.detectorSize(img.width, img.height, S.unread.limit);
      const c = document.createElement('canvas'); c.width = size.width; c.height = size.height;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height);
      const regions = await ctxClient.detect({ width: d.width, height: d.height, data: d.data });
      const kx = img.width / size.width, ky = img.height / size.height, t0 = performance.now();
      const small = await detectSmall(img, regions.map(r => ({ x: r.x * kx, y: r.y * ky, w: r.w * kx, h: r.h * ky })));
      S.unread.smallMs = Math.round(performance.now() - t0);
      return { img, regions: regions.concat(small.map(r => inUnits(r, 1 / kx, 1 / ky))), kx, ky };
    })().catch(error => ({ img, error }));
  }
  // The detector sometimes cuts a small slanted label in two ("2026-0" and "6-05-01"), and neither half reads as a
  // date. Pieces at the same slant, one continuing the other along it with at most a letter's gap, are one label.
  function joinSlanted(regions) {
    const slanted = r => r.len && Math.abs(r.angle) > 10 && Math.abs(r.angle) < 170 && r.len >= 1.2 * r.thick;
    const dir = a => { const t = a * Math.PI / 180; return [Math.cos(t), Math.sin(t)]; };
    const centre = r => [r.x + r.w / 2, r.y + r.h / 2];
    const out = regions.slice();
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length && !again; j++) {
        const a = out[i], b = out[j];
        if (!slanted(a) || !slanted(b)) continue;
        let da = ((a.angle - b.angle) % 180 + 180) % 180; da = Math.min(da, 180 - da);
        if (da > 8) continue;
        const [ux, uy] = dir(a.angle), [ax, ay] = centre(a), [bx, by] = centre(b), dx = bx - ax, dy = by - ay;
        const along = Math.abs(dx * ux + dy * uy), across = Math.abs(-dx * uy + dy * ux), thick = Math.max(a.thick, b.thick);
        if (across > 0.5 * thick || along - (a.len + b.len) / 2 > 0.8 * thick) continue;
        const box = (p, q) => { const x = Math.min(p.x, q.x), y = Math.min(p.y, q.y); return { x, y, w: Math.max(p.x + p.w, q.x + q.w) - x, h: Math.max(p.y + p.h, q.y + q.h) - y }; };
        const joined = Object.assign(box(a, b), { core: box(a.core || a, b.core || b), angle: a.len >= b.len ? a.angle : b.angle, len: along + (a.len + b.len) / 2, thick });
        out.splice(j, 1); out.splice(i, 1, joined); again = true;
      }
    }
    return out;
  }
  // pre: a detection already started for this picture (startDetect), else it starts now
  async function detectRegions(pre) {
    S.unread.regions = null;
    if (!S.unread.on || !window.VSContext || !S.img) { S.unread.state = S.unread.on ? 'idle' : 'off'; return; }
    S.unread.state = 'running';
    const img = S.img;
    try {
      let got = await (pre && pre.then ? pre : startDetect());
      if (S.img !== img) return;   // another screenshot started meanwhile
      // started while the reader was busy, the detector can run out of time on a slow machine: then it runs again now,
      // on its own, rather than leave unread text unmasked
      if (pre && (!got || got.error || got.img !== img)) {
        console.warn('The text detector did not finish alongside the reader; running it again.', got && got.error);
        got = await startDetect();
        if (S.img !== img) return;
      }
      if (!got || got.img !== img) throw new Error('the text detector did not run');
      if (got.error) throw got.error;
      const { regions, kx, ky } = got;
      const scale = b => ({ x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky });
      S.unread.regions = joinSlanted(regions.map(r => Object.assign(scale(r), r.core ? { core: scale(r.core) } : {}, r.len ? { angle: r.angle, len: r.len * kx, thick: r.thick * kx } : {})));
      await secondLook(img, S.unread.regions, buildMasks(S.words).concat(contextMasks()));
      if (S.img !== img) return;
      S.unread.state = 'ready';
    } catch (e) {
      if (S.img !== img) return;
      console.warn('On-device text-region check unavailable:', e);
      S.unread.state = 'error';
    }
  }
  // A second look at every region nothing accounts for: slanted labels and vertical axis titles the reader cannot read
  // upright, and faint or tiny text it read with too little confidence. Each is cut out (straightened if slanted), read
  // again at a larger scale, as it is and with the contrast raised, and stays readable only if every word is read
  // confidently and is safe by the same rules as the rest of the page. Anything else is masked as unread text.
  const SECOND_LOOK_CONF = 70, SECOND_LOOK_DATE_CONF = 60, SECOND_LOOK_MAX = 120;
  function unreadCover(base) {
    // as the reader read them: a mask grown to the ink around it would hide how little of a slanted label it covers
    const on = base.filter(m => m.on).map(m => m.core ? Object.assign({}, m, m.core) : m);
    const inside = w => on.some(m => w.x + w.w / 2 >= m.x && w.x + w.w / 2 <= m.x + m.w && w.y + w.h / 2 >= m.y && w.y + w.h / 2 <= m.y + m.h);
    // words that account for their spot: read confidently and left readable by the rules; and parts of a region that
    // hold flat marks only (a bar beside its label), found by the second look
    // (a reading of symbols only, such as "=" or "-" for a word squeezed against a bar, accounts for nothing: it is the
    // reader failing, and the text there stays to be masked as unread)
    return on.concat(S.words.filter(w => !w.ghost && w.conf >= S.unread.minConf && /[\p{L}\p{N}]/u.test(w.text) && !inside(w)),
      (S.unread.regions || []).flatMap(r => r.flat || []));
  }
  // One straightened line read by the second-look reader (PP-OCRv5, in the ML worker), as words with the page
  // reader's confidence scale; null when it cannot run, so the page reader takes over.
  async function readLine(c) {
    if (!S.unread.reader || !ctxClient) return null;
    try {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      const r = await ctxClient.read({ width: d.width, height: d.height, data: d.data });
      return r.text.split(/\s+/).filter(Boolean).map(text => ({ text, conf: r.conf * 100 }));
    } catch (e) {
      console.warn('Second-look reader unavailable:', e);
      return null;
    }
  }
  // The reader sometimes takes a chart's bar or a piece of a pie for a word, and masking it hides the chart. A "word"
  // whose box is one solid rectangle of colour with no hole in it (VSContext.isBar), or thick regions of one colour each
  // such as slices (VSContext.isShapes), is not text and is dropped; text on a chip or in a slice still fails both.
  function notMarks(img, words) {
    if (!window.VSContext || !VSContext.isBar) return words;
    const hs = words.map(w => w.h).sort((a, b) => a - b), textH = hs.length ? hs[hs.length >> 1] : 12;
    return words.filter(w => {
      if (Math.max(w.w, w.h) < textH) return true;
      const px = pixelsOf(img, w);
      return !(VSContext.isBar(px, textH) || (VSContext.isShapes && VSContext.isShapes(px, textH)));
    });
  }
  // the RGBA pixels of a box of the image, in whole pixels
  function pixelsOf(img, b) {
    const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y));
    const w = Math.max(1, Math.min(img.width, Math.ceil(b.x + b.w)) - x0), h = Math.max(1, Math.min(img.height, Math.ceil(b.y + b.h)) - y0);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, x0, y0, w, h, 0, 0, w, h);
    return x.getImageData(0, 0, w, h);
  }
  // Two more marks the detector takes for text, and which clearing would take out of the picture: a checkbox (a square
  // as tall as a letter or so, its four sides drawn, ticked or not) and a line of a chart (a sparkline: one connected
  // thin stroke running across the part). Letters fail both: no letter is a closed square, and a word is many strokes.
  function drawnMark(px, textH) {
    const { data: d, width: w, height: h } = px, count = new Map();
    const key = i => d[i * 4] >> 4 << 8 | d[i * 4 + 1] >> 4 << 4 | d[i * 4 + 2] >> 4;
    for (let x = 0; x < w; x++) { count.set(key(x), (count.get(key(x)) || 0) + 1); count.set(key((h - 1) * w + x), (count.get(key((h - 1) * w + x)) || 0) + 1); }
    for (let y = 0; y < h; y++) { count.set(key(y * w), (count.get(key(y * w)) || 0) + 1); count.set(key(y * w + w - 1), (count.get(key(y * w + w - 1)) || 0) + 1); }
    const k = [...count].sort((a, b) => b[1] - a[1])[0][0], bg = [(k >> 8 & 15) * 16 + 8, (k >> 4 & 15) * 16 + 8, (k & 15) * 16 + 8];
    const ink = new Uint8Array(w * h);
    let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < w * h; i++) {
      if (Math.abs(d[i * 4] - bg[0]) + Math.abs(d[i * 4 + 1] - bg[1]) + Math.abs(d[i * 4 + 2] - bg[2]) <= 90) continue;
      ink[i] = 1; n++;
      const x = i % w, y = (i - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (n < 6) return false;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    // a checkbox: about square, about a letter's size, each side of its box drawn along most of its length
    if (bw / bh > 0.75 && bw / bh < 1.33 && bh >= 0.6 * textH && bh <= 2.2 * textH) {
      // (the middle of each side: a checkbox's corners are often rounded)
      const side = (xa, ya, dx, dy, len) => { let k = 0, m = 0; for (let t = Math.floor(len * 0.2); t < Math.ceil(len * 0.8); t++) { k += ink[(ya + dy * t) * w + xa + dx * t]; m++; } return m ? k / m : 0; };
      // and empty inside, or filled with the tick cut out of it: a digit in an outlined box is neither
      let inner = 0, all = 0;
      for (let y = y0 + 2; y <= y1 - 2; y++) for (let x = x0 + 2; x <= x1 - 2; x++) { all++; inner += ink[y * w + x]; }
      const fill = all ? inner / all : 0;
      if ((fill < 0.04 || fill > 0.5) && Math.min(side(x0, y0, 1, 0, bw), side(x0, y1, 1, 0, bw), side(x0, y0, 0, 1, bh), side(x1, y0, 0, 1, bh)) >= 0.8) return true;
    }
    // a chart's line: wider than tall and thin, in at most three strokes (the line leaves the box and comes back), each
    // either long across the box or cut by its edge, together spanning most of its width. A word is more strokes than
    // that, each a letter wide.
    // (and it climbs and falls by more than a line of text: small print, its letters run together, can look like a
    // flat stroke)
    if (bw >= 2 * bh && bh >= 1.5 * textH && n / bw <= 4) {
      const seen = new Uint8Array(w * h), comps = [];
      for (let i = 0; i < w * h; i++) {
        if (!ink[i] || seen[i]) continue;
        const stack = [i]; seen[i] = 1; let size = 0, lo = w, hi = -1, top = h, bot = -1;
        while (stack.length) {
          const j = stack.pop(), x = j % w, y = (j - x) / w; size++;
          if (x < lo) lo = x; if (x > hi) hi = x; if (y < top) top = y; if (y > bot) bot = y;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy, q = yy * w + xx;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && ink[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
          }
        }
        if (size >= 4) comps.push({ lo, hi, edge: lo === 0 || hi === w - 1 || top === 0 || bot === h - 1 });
      }
      // and a line crosses most columns once; letters cross them two or three times (o, e, s, 8, %)
      let cols = 0, multi = 0;
      for (let x = x0; x <= x1; x++) {
        let runs = 0; for (let y = y0; y <= y1; y++) if (ink[y * w + x] && (y === y0 || !ink[(y - 1) * w + x])) runs++;
        if (runs) { cols++; if (runs >= 2) multi++; }
      }
      const long = c => c.hi - c.lo + 1 >= 0.3 * bw;
      if (cols && multi / cols < 0.25 && comps.length >= 1 && comps.length <= 3 && comps.some(long) && comps.every(c => long(c) || c.edge)
        && Math.max(...comps.map(c => c.hi)) - Math.min(...comps.map(c => c.lo)) + 1 >= 0.7 * bw) return true;
    }
    return false;
  }
  // the commonest colour on the edge of a region's box: the background its text sits on
  function backgroundAt(img, r) {
    const d = pixelsOf(img, r), w = d.width, h = d.height, count = new Map();
    const add = i => { const k = d.data[i * 4] >> 4 << 8 | d.data[i * 4 + 1] >> 4 << 4 | d.data[i * 4 + 2] >> 4; count.set(k, (count.get(k) || 0) + 1); };
    for (let i = 0; i < w; i++) { add(i); add((h - 1) * w + i); }
    for (let j = 0; j < h; j++) { add(j * w); add(j * w + w - 1); }
    const k = [...count].sort((a, b) => b[1] - a[1])[0][0];
    return `rgb(${(k >> 8 & 15) * 16 + 8},${(k >> 4 & 15) * 16 + 8},${(k & 15) * 16 + 8})`;
  }
  async function secondLook(img, regions, base) {
    const cover = unreadCover(base);
    // A slanted label the page reader read as a scrap of low-confidence letters ("Fe", "AY") is masked as unknown text,
    // which hides it from the second look. Such a region gets the second look too: if it reads confidently as safe
    // words, those scraps are dropped from the masks; otherwise nothing changes. Never for a reading with a digit, or one
    // the rules flag as anything but unknown text (numbers, emails, IDs and names stay masked whatever the second look reads).
    const scrap = w => !w.ghost && w.conf < S.unread.minConf && !/\d/.test(w.text) && classify(w.text) === 'Text not on allowlist';
    const scrapsIn = r => {
      const k = r.core || r;
      const inside = S.words.filter(w => !w.ghost && w.x + w.w / 2 >= k.x && w.x + w.w / 2 <= k.x + k.w && w.y + w.h / 2 >= k.y && w.y + w.h / 2 <= k.y + k.h);
      return inside.length && inside.every(scrap) ? inside : null;
    };
    const slantedRegion = r => r.len && Math.abs(r.angle) > 10 && Math.abs(r.angle) < 170 && r.len >= 1.5 * r.thick;
    // A slanted label the page reader read in pieces, some of them not plainly safe ("Nov" and a scrap for "2025"): an
    // axis of dates, usually. It gets the second look too; read whole as a date, it is replaced whole by a made-up
    // date in the same format, instead of piece by piece.
    const wordsIn = r => { const k = r.core || r; return S.words.filter(w => !w.ghost && w.x + w.w / 2 >= k.x && w.x + w.w / 2 <= k.x + k.w && w.y + w.h / 2 >= k.y && w.y + w.h / 2 <= k.y + k.h); };
    regions.forEach(r => {
      r.scraps = slantedRegion(r) ? scrapsIn(r) : null;
      r.pieces = slantedRegion(r) && !r.scraps ? wordsIn(r) : null;
      if (r.pieces && !r.pieces.some(w => w.conf < S.unread.minConf || classify(w.text))) r.pieces = null;
    });
    const todo = regions.filter(r => r.scraps || r.pieces || VSContext.unreadParts([r], cover).length).slice(0, SECOND_LOOK_MAX);
    // the page's usual text height: a region no bigger than one character of it holds at most one character
    const hs = S.words.filter(w => !w.ghost).map(w => w.h).sort((a, b) => a - b), textH = hs.length ? hs[hs.length >> 1] : 12;
    for (const r of todo) {
      const slanted = r.len && Math.abs(r.angle) > 10 && Math.abs(r.angle) < 170 && r.len >= 1.5 * r.thick;
      const k = r.core || r, glyphSized = k.w <= 1.2 * textH && k.h <= 2 * textH;
      // a region far taller than a line of text is not one line: the detector merged labels and chart marks into one
      // blob. Masking it whole would hide charts, so only the words the second look reads there and cannot vouch for
      // are masked, where they are.
      const blob = !slanted && k.h > 3 * textH;
      // the detector joins a label and the bar beside it into one line: a part holding only flat marks (a bar, a
      // legend chip, a gridline) and no letter-like shape accounts for itself, so the chart stays visible
      if (!slanted && !blob) {
        const parts = VSContext.unreadParts([r], cover);
        // (a mark is judged a little wider than its part: the part ends where the next word's box begins, which can cut
        // a checkbox's side off)
        r.flat = parts.filter(p => VSContext.flatMarksOnly(pixelsOf(img, p), textH) || drawnMark(pixelsOf(img, { x: p.x - 3, y: p.y, w: p.w + 6, h: p.h }), textH));
        if (r.flat.length === parts.length) { r.safe = true; r.seen = 'flat marks'; continue; }
        cover.push(...r.flat);
      }
      let best = { words: [], conf: 0 }, sawCharacters = false;
      const unsafe = [];
      read: for (const kind of ['normal', 'contrast']) {
        for (const flip of slanted ? [0, 180] : [0]) {   // a slanted label may read upwards or downwards
          if (S.img !== img) return;
          const pad = 4, c = document.createElement('canvas'), x = c.getContext('2d');
          if (slanted) {
            // a margin in proportion to the text (a tight crop cut the first and last letters off a slanted label), on
            // the label's own background: a rotated crop's corners are otherwise transparent, which reads as black
            const sp = Math.max(pad, Math.round(r.thick * 0.35));
            c.width = Math.ceil(r.len + 2 * sp + r.thick * 0.5); c.height = Math.ceil(r.thick + 2 * sp);
            x.fillStyle = backgroundAt(img, r); x.fillRect(0, 0, c.width, c.height);
            x.translate(c.width / 2, c.height / 2); x.rotate(-(r.angle + flip) * Math.PI / 180);
            x.drawImage(img, -(r.x + r.w / 2), -(r.y + r.h / 2));
          } else {
            c.width = Math.ceil(r.w + 2 * pad); c.height = Math.ceil(r.h + 2 * pad);
            x.drawImage(img, r.x - pad, r.y - pad, c.width, c.height, 0, 0, c.width, c.height);
          }
          // the line reader first (trained on single lines: small, faint and slanted text), then the page reader
          let words = kind === 'normal' && !blob ? await readLine(c) : null;
          if (!words || !words.length) words = await ocrPass(c, 3, kind);
          if (words.some(w => /[\p{L}\p{N}]/u.test(w.text))) sawCharacters = true;
          if (blob) {   // every reading counts: a word unsafe in either is masked (positions in the image's pixels)
            words.filter(w => w.conf < SECOND_LOOK_CONF || classify(w.text)).forEach(w => unsafe.push({ x: w.x + r.x - pad, y: w.y + r.y - pad, w: w.w, h: w.h }));
            continue;
          }
          const conf = words.length ? Math.min(...words.map(w => w.conf)) : 0;
          if (conf > best.conf) best = { words, conf };
          if (best.conf >= SECOND_LOOK_CONF) break read;
        }
      }
      if (blob) { r.blob = true; r.unsafe = unsafe; r.seen = `blob, ${unsafe.length} unsafe`; continue; }
      r.seen = best.words.map(w => w.text + ':' + Math.round(w.conf)).join(' ');   // what the second look read (tests and the benchmark)
      // What it read stays on this device with the mask, so the replica puts a made-up value of the same kind there (a
      // name for a name, a number for a number, a date for a date) instead of a blank. A date read on a slanted label
      // masks the label whole: the page reader's pieces of it are left to that one mask.
      // (stray marks at either end are the reader's, not the label's: "Nov 2025*")
      const reading = best.words.map(w => w.text).join(' ').trim().replace(/^[^\p{L}\p{N}(]+|[^\p{L}\p{N}.)%]+$/gu, '');
      // (not a reading of one character in a box the size of one: a checkbox or an arrow read as "3" is no "3")
      // A small number in a box that size ("9", "0" at the foot of an axis) is kept as a weak reading: the replica writes
      // it only when it stands on an axis's scale.
      // (a level line only: a slanted or vertical one is replaced only when it reads as a date, below)
      r.read = best.conf >= SECOND_LOOK_CONF && !slanted && !glyphSized && reading.replace(/[^\p{L}\p{N}]/gu, '').length >= 2 ? reading : null;
      r.weak = !r.read && !slanted && best.conf >= 85 && /^\d{1,2}$/.test(reading);
      if (r.weak) r.read = reading;
      r.slantRead = slanted && best.conf >= SECOND_LOOK_DATE_CONF ? reading : null;
      r.date = r.slantRead && window.VSSynth && VSSynth.fakeDate(reading, 1) ? reading : null;
      if (r.date) { wordsIn(r).forEach(w => { w.inDate = true; }); continue; }
      // a reading far too short for the line it stands for ("H" for the whole of "+6.4% vs PY") is not what is written there
      const along = slanted ? r.len : k.w, across = slanted ? r.thick : k.h, fills = along <= 2.2 * Math.max(1, best.words.map(w => w.text).join(' ').length) * across;
      // a slanted label read confidently as safe words: the page reader's scraps of it are not masked
      const readSafe = fills && best.conf >= SECOND_LOOK_CONF && best.words.some(w => /\p{L}/u.test(w.text)) && best.words.every(w => !classify(w.text));
      if (r.scraps && readSafe) r.scraps.forEach(w => { w.lookSafe = true; });
      r.lookWords = readSafe ? best.words.map(w => w.text) : null;   // the safe words it read there, for the check (verify)
      r.safe = readSafe
        // a mark the size of one character in which no letter or digit can be found, however it is read: a line marker,
        // a tick, a bullet or a divider, not text
        || (glyphSized && !sawCharacters)
        // a row of one mark repeated (rating stars read as "kkkkk" or "*****", dots): no word is one letter five times
        || (best.conf >= SECOND_LOOK_CONF && !/\d/.test(reading) && /^(\S)\1{2,}$/.test(reading.replace(/\s/g, '')));
    }
    // A label of an axis of dates read with its year cut short ("Oct 1, 202": the crop clipped its end), when its
    // neighbours were read whole: completed with their year, so it is replaced as a date like them.
    const years = regions.map(r => r.date && (r.date.match(/(?:19|20)\d{2}/) || [])[0]).filter(Boolean);
    if (years.length >= 2 && window.VSSynth) {
      const count = new Map(); years.forEach(y => count.set(y, (count.get(y) || 0) + 1));
      const year = [...count].sort((a, b) => b[1] - a[1])[0][0];
      regions.filter(r => r.slantRead && !r.date).forEach(r => {
        const t = r.slantRead.replace(/(^|[\s,])((?:19|20)\d?)$/, (all, sep, y) => (year.startsWith(y) ? sep + year : all));
        if (t !== r.slantRead && VSSynth.fakeDate(t, 1)) { r.date = t; r.safe = false; wordsIn(r).forEach(w => { w.inDate = true; }); }
      });
    }
  }
  function unreadMasks(base) {
    if (!S.unread.on || !S.unread.regions || !window.VSContext) return [];
    // No padding of its own: the detector's region already reaches past the letters, and a mask taller than its text
    // looks like a KPI's big number to the on-device layout builder. Whole pixels, outward: a box edge drawn between
    // pixels blends grey into the background, and the builder would take those pixels for chart marks.
    const blobs = S.unread.regions.filter(r => r.blob).flatMap(r => r.unsafe), cover = unreadCover(base);
    // a part that is (nearly) its whole region keeps what the second look read there; a date read on a slanted label
    // is one mask over the whole label, along its slant
    const parts = S.unread.regions.filter(r => !r.safe && !r.blob && !r.date).flatMap(r => {
      let ps = VSContext.unreadParts([r], cover);
      if (!(Math.abs(r.angle || 0) > 3)) ps = ps.map(p => besideWords(p, r)).filter(Boolean);   // a part that ends inside a word takes the rest of it (not along a slant)
      return ps.map(p => (r.read && ps.length === 1 && p.w * p.h >= 0.7 * r.w * r.h ? Object.assign(p, { read: r.read }, r.weak ? { weak: true } : {}) : p));
    });
    const dated = S.unread.regions.filter(r => r.date).map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h, read: r.date, slant: { angle: r.angle, len: r.len, thick: r.thick } }));
    return parts.concat(dated, blobs).map(p => {
      const x0 = Math.floor(p.x), y0 = Math.floor(p.y);
      return Object.assign({ x: x0, y: y0, w: Math.ceil(p.x + p.w) - x0, h: Math.ceil(p.y + p.h) - y0, type: VSContext.UNREAD_TYPE, text: '(unread text)', on: true, src: 'auto' },
        p.read ? { read: p.read } : {}, p.weak ? { weak: true } : {}, p.slant ? { slant: p.slant } : {});
    });
  }
  // An unread part at the end of its region, grown to whole words, but not over the next label: a word read there that lies
  // mostly outside this region is not what the region found. What is left is dropped only when nothing at all is drawn in it.
  function besideWords(p, r) {
    const next = S.words.filter(w => !w.ghost && w.conf >= 80 && Math.min(w.y + w.h, r.y + r.h) - Math.max(w.y, r.y) > 0.6 * w.h && (w.x + w.w / 2 > r.x + r.w || w.x + w.w / 2 < r.x));
    const before = { x: p.x, w: p.w };
    toWholeWords(p);
    for (const w of next) {
      if (w.x > before.x && w.x < p.x + p.w) p.w = Math.max(1, w.x - 1 - p.x);
      else if (w.x < before.x && w.x + w.w > p.x) { const e = p.x + p.w; p.x = Math.min(e - 1, w.x + w.w + 1); p.w = e - p.x; }
    }
    return p.w < before.w && blank(p) ? null : p;
  }
  function blank(b) {
    const P = pixels(); if (!P) return false;
    const x0 = Math.max(0, Math.ceil(b.x)), x1 = Math.min(P.W, Math.floor(b.x + b.w)), y0 = Math.max(0, Math.ceil(b.y)), y1 = Math.min(P.H, Math.floor(b.y + b.h));
    if (x1 <= x0 || y1 <= y0) return true;
    const o = (y0 * P.W + x0) * 4;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * P.W + x) * 4; if (Math.abs(P.d[i] - P.d[o]) + Math.abs(P.d[i + 1] - P.d[o + 1]) + Math.abs(P.d[i + 2] - P.d[o + 2]) > 30) return false; }
    return true;
  }
  const allMasks = () => { const base = buildMasks(S.words).concat(contextMasks().map(m => toWholeWords(m))); return base.concat(unreadMasks(base)); };
  // the store package carries its models; the web app fetches each once
  const modelsIncluded = !!(window.VAULTSNIP_CONFIG && window.VAULTSNIP_CONFIG.mlGzip === false);
  if (modelsIncluded) document.querySelectorAll('.model-how').forEach(e => { e.textContent = 'is included'; });
  function renderCtxNote() {
    const n = S.masks.filter(m => m.type === 'Name in context').length;
    $('ctx-note').textContent = !S.ctx.on ? 'Off. Safe words stay as listed; click any of them below to mask it.'
      : S.ctx.state === 'running' ? 'Looking for names among safe words on this device…'
      : S.ctx.state === 'error' ? 'The on-device name check could not run here, so only the rules above apply. Check the safe words below.'
      : S.ctx.state === 'ready' ? (n ? `Found ${n} safe word${n > 1 ? 's' : ''} used as a name (brown boxes). Untick any in the mask list if wrong.` : 'No safe word here looks like a name.')
      : 'Catches safe words used as names, such as "May Chen" or "Delta Airlines". Runs on this device; the 19 MB model ' + (modelsIncluded ? 'is included' : 'downloads once') + '. It only adds masks.';
  }

  /* ---------------- verification gate (independent re-scan) ---------------- */
  async function verify() {
    S.gate = 'running'; renderGate();
    setStatus('Checking the masked image again (six independent passes)…', true);
    // numbers masked after an earlier check (score badges, single digits) can complete a table column too
    const numeric = S.masks.filter(m => m.on && (m.type === 'Number or money' || (m.type === 'Added after check' && /\d/.test(m.text || ''))) && m.text !== '(table column)');
    const extra = columnFill(numeric.map(m => Object.assign({}, m, { type: 'Number or money' })))
      .filter(f => !S.masks.some(m => m.on && m.x <= f.x + 1 && m.y <= f.y + 1 && m.x + m.w >= f.x + f.w - 1 && m.y + m.h >= f.y + f.h - 1));
    if (extra.length) { S.masks.push(...extra); renderTypes(); draw(); }
    // the check reads solid boxes: they cover exactly the pixels the invented numbers cover
    const m2 = maskedCanvas(1, '#787c82'), img0 = S.img;
    const all = await readAll(m2, [[CHECK_SCALES[0], 'normal'], [CHECK_SCALES[1], 'inverted'], [CHECK_SCALES[2], 'contrast'], [CHECK_SCALES[3], 'block'], [CHECK_SCALES[4], 'ink', maskedCanvas(1, '#ff00ff')], [CHECK_SCALES[5], 'delta']], 'Checking the masked image on this device…');
    if (S.img !== img0) return;   // a newer screenshot replaced this one; its own check decides its gate
    const active = S.masks.filter(m => m.on);
    // spots the user looked at and chose to show (a mask they switched off, or a finding marked not sensitive)
    const shown = S.masks.filter(m => !m.on && m.userOff);
    const labels = countLabels(all);
    indexColumns(all).forEach(w => labels.add(w));
    // Chart marks read as text. A short re-reading with no digit ("|", "=", "»", "R", "a") where the original screenshot has
    // neither a word the first reader found nor a patch the text detector found is a gridline, a legend swatch or a bar
    // edge: on the generated set such findings were false alarms every time. Only when the detector ran. A reading with a
    // digit always counts, however short: a number both readers missed can surface here as a lone "4" (a real "10.7%"
    // did), and numbers are the text most often left exposed.
    const regs = S.unread.on && S.unread.state === 'ready' && S.unread.regions ? S.unread.regions : null;
    const noText = w => !!regs && !regs.some(r => overlap(r, w) > 0.2) && !S.words.some(v => overlap(v, w) > 0.3 && !markOnly(v));
    // A re-reading of a word the first reader found at the same spot and judged safe ("Revenu" for "Revenue", "oup" for
    // "Group") is the same label read differently, not something the masks missed. A different reading there
    // ("Acme" where "Group" was read) is still a finding.
    const norm = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');
    // Close spelling of the same word: a part of it ("Revenu", "venue") or at most two letters off, and never a short
    // fragment ("an" inside "Channel" is not a re-reading of it; it was a covered number read as letters).
    const near = (a, b) => {
      if (!a || !b || Math.min(a.length, b.length) < 4) return false;
      if (b.includes(a) || a.includes(b)) return Math.min(a.length, b.length) >= 0.6 * Math.max(a.length, b.length);
      if (Math.abs(a.length - b.length) > 2) return false;
      const d = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i; for (let k = 1; k <= b.length; k++) { const t = d[k]; d[k] = Math.min(d[k] + 1, d[k - 1] + 1, prev + (a[i - 1] === b[k - 1] ? 0 : 1)); prev = t; } }
      return d[b.length] <= 2;
    };
    const safeSeen = S.words.filter(v => !classify(v.text) && !S.masks.some(m => m.on && overlap(m, v) > 0.5));
    // the same spot, too: the two boxes overlap and are of a similar size, so a reading inside a long safe label is not let go
    const similar = (a, b) => { const r = (a.w * a.h) / Math.max(1, b.w * b.h); return r > 0.5 && r < 2; };
    const rereadsSafe = w => !/\d/.test(w.text) && safeSeen.some(v => overlap(v, w) > 0.5 && similar(v, w) && near(norm(w.text), norm(v.text)));
    // A short re-reading on a safe word the first reader read confidently, made of that word's own letters in order
    // ("teal" on "internal") or one letter off ("ots" on "pts"), is that word read in part: it sits on the word's line
    // and within its width. Not for a reading with a digit.
    const letters = t => String(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const subseq = (a, b) => { let i = 0; for (const c of b) if (c === a[i]) i++; return i === a.length; };
    const oneOff = (a, b) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length <= 1;
    const within = (w, v) => Math.max(0, Math.min(w.x + w.w, v.x + v.w) - Math.max(w.x, v.x)) >= 0.8 * w.w && Math.abs(w.y + w.h / 2 - (v.y + v.h / 2)) <= 0.5 * Math.max(w.h, v.h);
    const partOfSafe = w => { const a = letters(w.text); return !/\d/.test(w.text) && a.length >= 3 && safeSeen.some(v => v.conf >= 85 && within(w, v) && (subseq(a, letters(v.text)) || oneOff(a, letters(v.text)))); };
    // A spot the second look (a second reader, for text the first one missed) read confidently as safe words ("UK"),
    // re-read here as something else of about the same length ("V1"), is that label read differently.
    const looked = regs ? regs.filter(r => r.lookWords && r.lookWords.length) : [];
    const vouched = w => looked.some(r => { const k = r.core || r, a = letters(w.text), b = letters(r.lookWords.join(''));
      return a.length && Math.abs(a.length - b.length) <= 1 && within(w, { x: k.x - 2, y: k.y, w: k.w + 4, h: k.h }); });
    // One or two characters with a digit ("2!" for the "al" of "internal"), well inside a longer word the first reader was
    // sure of, are that word's own letters read by themselves: a real digit there would have spoilt the first reading.
    const insideSure = w => /\d/.test(w.text) && w.text.replace(/\s/g, '').length <= 2 && safeSeen.some(v => v.conf >= 90 && letters(v.text).length >= 5 && !/\d/.test(v.text) && within(w, v) && w.w < 0.5 * v.w);
    const flags = [], setAside = [];
    let marks = 0;
    // A digit or two (or a symbol) read where neither the first reader nor the text detector saw any text, at least a
    // line's height away from every mask, or far taller than the page's text, is a chart mark: a bar end, a slice edge,
    // an axis tick read as "4" or "[0". On the generated set every one of these was a false alarm. They are set aside,
    // not dropped: the review screen counts them and shows them as findings on request. Close to a mask such a reading
    // stays a finding, since it can be the end of a number the mask cut short ("4" of "10.7%").
    const hs = S.words.map(v => v.h).sort((a, b) => a - b), textH = hs.length ? hs[hs.length >> 1] : 12;
    const gapTo = (a, b) => Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
    const chartMark = w => noText(w) && w.text.replace(/\s/g, '').length <= 3 && !/\p{L}{2}/u.test(w.text)
      && (active.every(m => gapTo(m, w) >= Math.max(4, w.h)) || w.h >= textH * 2.5);
    all.forEach(w => {
      if (w.conf < (/\d/.test(w.text) ? 20 : 45)) return;
      if (noText(w) && !/\d/.test(w.text) && w.text.replace(/\s/g, '').length <= 3) { marks++; if (S.test) (S.test.dropped = S.test.dropped || []).push({ why: 'no text', t: w.text, c: w.conf, x: w.x, y: w.y, w: w.w, h: w.h }); return; }
      if (rereadsSafe(w) || partOfSafe(w) || vouched(w) || insideSure(w)) { marks++; if (S.test) (S.test.dropped = S.test.dropped || []).push({ why: 'reread', t: w.text, c: w.conf, x: w.x, y: w.y, w: w.w, h: w.h }); return; }
      const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
      if (active.some(m => cx >= m.x && cx <= m.x + m.w && cy >= m.y && cy <= m.y + m.h)) return;
      if (shown.some(m => cx >= m.x && cx <= m.x + m.w && cy >= m.y && cy <= m.y + m.h)) return;
      if (labels.has(w)) return;
      const t = classify(w.text);
      if (!t) return;
      if (S.keepComments && inComment(w) && (S.keptBoxes || []).some(k => overlap(k, w) > 0.5)) return;   // a re-reading of kept comment wording
      if (t === 'Text not on allowlist' && S.keepComments && inComment(w)) {
        const c = core(w.text);
        if (lowerWord(c) || S.commentVocab.has(normW(c))) { S.commentVocab.add(normW(c)); return; }   // ordinary comment wording you chose to keep
      }
      if (t === 'Text not on allowlist' && (w.text.match(/[A-Za-z]/g) || []).length <= 2 && !/\d/.test(w.text)) return; // fragments like "El", "oy" carry no information
      if (flags.some(f => overlap(f, w) > 0.3)) return;
      if (chartMark(w)) { if (!setAside.some(f => overlap(f, w) > 0.3)) setAside.push({ x: w.x - 3, y: w.y - 3, w: w.w + 6, h: w.h + 6, text: w.text, type: t, severity: t === 'Text not on allowlist' ? 'review' : 'block', resolved: false, likelyMark: true }); return; }
      // where neither the first reader nor the text detector saw text, a finding is most likely a chart mark read as text;
      // it is still a finding (a lone digit there can be part of a real number), only listed after the others
      flags.push({ x: w.x - 3, y: w.y - 3, w: w.w + 6, h: w.h + 6, text: w.text, type: t, severity: t === 'Text not on allowlist' ? 'review' : 'block', resolved: false, likelyMark: noText(w) });
    });
    flags.push(...lookAgain());
    S.flags = flags; S.chartMarks = marks; S.setAside = setAside;
    updateGate();
    detectFingerprint();
    setStatus(flags.length ? `Check found ${flags.length} item${flags.length > 1 ? 's' : ''} to resolve.` : 'Check passed: it found nothing readable outside the masks. It can still miss something, so look over the masked image before you share it.', false);
    draw();
  }
  // What the check cannot judge (web/lookagain.js): a QR code, a year-like number that looks like a value, and names made
  // of safe words in a column of customers or owners. They are findings to review, never masked on their own: one finding
  // for a whole column, so a table costs one decision. parts: the boxes it stands for.
  const partsOf = f => f.parts || [f];
  // how much of a box is hidden: under a mask that is on, or under an area the user blurred
  function hiddenShare(b, covers) {
    const N = 12; let hit = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const px = b.x + b.w * (i + 0.5) / N, py = b.y + b.h * (j + 0.5) / N;
      if (covers.some(c => px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h)) hit++;
    }
    return hit / (N * N);
  }
  // Areas full of text three or four pixels tall: a dashboard inside a picture of it, a thumbnail. At that size the text
  // finder misses some labels whatever is done, while a person who zooms in can often still make them out.
  const TINY_CORE = 4, TINY_MANY = 8;
  function tinyAreas() {
    if (!S.unread.on || S.unread.state !== 'ready') return [];
    const cores = S.unread.regions.map(r => r.core || r), tiny = cores.filter(k => Math.min(k.w, k.h) <= TINY_CORE && Math.max(k.w, k.h) >= 2.5 * Math.min(k.w, k.h)), areas = [];
    const near = (a, b) => Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w) < 50 && Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h) < 50;
    tiny.forEach(k => {
      let a = { x: k.x, y: k.y, w: k.w, h: k.h, n: 1 };
      for (let i = areas.length - 1; i >= 0; i--) if (near(areas[i], a)) { const b = areas.splice(i, 1)[0]; a = Object.assign(unionBox(a, b), { n: a.n + b.n }); i = areas.length; }
      areas.push(a);
    });
    return areas.filter(a => a.n >= TINY_MANY).map(a => ({ x: a.x - 6, y: a.y - 6, w: a.w + 12, h: a.h + 12 }));
  }
  function lookAgain() {
    if (!window.VSLook || !S.img) return [];
    const on = S.masks.filter(m => m.on).concat(S.blurs), kept = S.masks.filter(m => !m.on && m.userOff);
    const settled = b => hiddenShare(b, on) > 0.6 || hiddenShare(b, kept) > 0.6;   // hidden already, or the user chose to show it
    const extra = extraAllow(), userSafe = w => { const k = sessionKey(w.text.toLowerCase()); return S.sessionAllow.has(k) || extra.has(k); };
    const words = S.words.filter(w => !(S.keepComments && inComment(w)));
    const shown = w => !classify(w.text) && !userSafe(w) && !settled(w);
    const out = [], list = a => a.slice(0, 4).join(', ') + (a.length > 4 ? ` and ${a.length - 4} more` : '');
    const push = (kind, boxes, texts, text, type, why) => {
      if (!boxes.length) return;
      const parts = boxes.map((b, i) => ({ x: b.x - 3, y: b.y - 3, w: b.w + 6, h: b.h + 6, text: texts[i] }));
      const x = Math.min(...parts.map(b => b.x)), y = Math.min(...parts.map(b => b.y));
      out.push({ x, y, w: Math.max(...parts.map(b => b.x + b.w)) - x, h: Math.max(...parts.map(b => b.y + b.h)) - y, parts, text, type, why, look: kind, severity: 'review', resolved: false });
    };
    VSLook.nameColumns(words, shown).forEach(c => push('name', c.parts, c.shown, `${c.head}: ${list(c.shown)}`, 'Name in context', 'Safe words, but this column may list names'));
    VSLook.yearValues(words).forEach(c => {
      const open = c.parts.map((b, i) => i).filter(i => !settled(c.parts[i]));
      push('year', open.map(i => c.parts[i]), open.map(i => c.shown[i]), (c.head ? c.head + ': ' : '') + list(open.map(i => c.shown[i])), 'Number or money', 'Kept as a year, but it may be a value or a year of birth');
    });
    const px = pixels();
    if (px) VSLook.qrCodes({ width: px.W, height: px.H, data: px.d }).filter(b => hiddenShare(b, on) < 0.85 && hiddenShare(b, kept) < 0.85)
      .forEach(b => push('qr', [b], ['(QR code)'], 'QR code', 'Unread text', 'Anyone can scan it, and it can hold a name, an account or a link'));
    tinyAreas().filter(b => !settled(b)).forEach(b => push('tiny', [b], ['(tiny text)'], 'Very small text', 'Unread text', 'The text here is too small to read reliably, so a name or a number may have been missed. Hide the whole area, or take a larger screenshot of it'));
    return out;
  }
  const maskFinding = f => { partsOf(f).forEach(b => { if (YEARLIKE.test(b.text || '')) S.valueYears.add(b.text); const m = { x: b.x, y: b.y, w: b.w, h: b.h, type: 'Added after check', text: b.text, on: true, src: 'check' }; S.masks.push(/\d/.test(b.text || '') || f.parts ? m : toWholeWords(m)); }); f.resolved = true; };
  const keepFinding = f => { partsOf(f).forEach(b => S.masks.push({ x: b.x, y: b.y, w: b.w, h: b.h, type: 'Kept by you', text: b.text, on: false, userOff: true, src: 'user' })); f.resolved = true; };
  // Blurring over a finding settles it as well as a mask does; taking the blur away opens it again.
  function blursSettle() {
    if (!['pass', 'review', 'blocked'].includes(S.gate)) return;
    let changed = false;
    S.flags.forEach(f => {
      const under = partsOf(f).every(b => hiddenShare(b, S.blurs) > 0.95);
      if (!f.resolved && under) { f.resolved = f.byBlur = changed = true; } else if (f.byBlur && !under) { f.resolved = f.byBlur = false; changed = true; }
    });
    if (changed) updateGate();
  }
  // Warns when brand colours or an unmasked corner logo remain in the image after masking.
  // Warns when the masked image may still identify the client by how it looks rather than by its text: a logo or
  // picture in a top corner, or a header band in strong brand colours. Text (masked or kept) is left out of both
  // measures, so ordinary coloured charts and KPI cards below the header do not raise it.
  function detectFingerprint() {
    const warn = $('fingerprint-warn'); if (!warn || !S.img) return [];
    const W = S.img.width, H = S.img.height, items = [];
    const ctx = S.img.getContext ? S.img.getContext('2d', { willReadFrequently: true }) : null; if (!ctx) return [];
    const boxes = (S.words || []).concat(S.masks.filter(m => m.on));
    const inText = (x, y) => boxes.some(b => x >= b.x - 2 && x <= b.x + b.w + 2 && y >= b.y - 2 && y <= b.y + b.h + 2);
    const sat = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
    // a region's background is its most common colour (quantised); a pixel far from it is "ink"
    function scan(x0, y0, w, h) {
      if (w < 8 || h < 8) return { ink: 0, saturated: 0 };
      const d = ctx.getImageData(x0, y0, w, h).data, step = Math.max(1, Math.round(Math.sqrt(w * h / 6000)));
      const hist = new Map();
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const p = (y * w + x) * 4, k = (d[p] >> 4) << 8 | (d[p + 1] >> 4) << 4 | d[p + 2] >> 4; hist.set(k, (hist.get(k) || 0) + 1); }
      const bg = [...hist.entries()].sort((a, b) => b[1] - a[1])[0][0], br = ((bg >> 8) & 15) * 16 + 8, bgG = ((bg >> 4) & 15) * 16 + 8, bb = (bg & 15) * 16 + 8;
      let n = 0, ink = 0, saturated = 0;
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
        if (inText(x0 + x, y0 + y)) continue;
        const p = (y * w + x) * 4; n++;
        if (Math.abs(d[p] - br) + Math.abs(d[p + 1] - bgG) + Math.abs(d[p + 2] - bb) > 90) ink++;
        if (sat(d[p], d[p + 1], d[p + 2]) > 0.5 && Math.max(d[p], d[p + 1], d[p + 2]) > 40) saturated++;
      }
      return { ink: n ? ink / n : 0, saturated: n ? saturated / n : 0, bgSaturated: sat(br, bgG, bb) > 0.45 };
    }
    const cw = Math.min(Math.round(W * 0.18), 260), ch = Math.min(Math.round(H * 0.12), 110);
    const corners = [scan(0, 0, cw, ch), scan(W - cw, 0, cw, ch)];
    if (corners.some(c => c.ink > 0.06 && c.ink < 0.85)) items.push('a logo or picture in a top corner');
    const band = scan(0, 0, W, Math.min(Math.round(H * 0.1), 90));
    if (band.bgSaturated || band.saturated > 0.35) items.push('a header in strong brand colours');
    warn.hidden = !items.length;
    if (items.length) {
      $('fingerprint-detail').textContent = 'The masked image may still identify the client by how it looks. Drag a box over anything that gives it away:';
      const chips = $('fingerprint-items'); chips.innerHTML = '';
      items.forEach(t => { const s = document.createElement('span'); s.className = 'chip warn'; s.textContent = t; chips.appendChild(s); });
    }
    return items;
  }
  // One click for the cautious answer: every finding the check left open is masked, numbers and unlisted words alike.
  // Nothing hidden is shown; each new box counts as your decision and can still be switched off.
  function hideUncertain() {
    const open = S.flags.filter(f => !f.resolved);
    open.forEach(maskFinding);
    updateGate(); renderTypes(); draw();
    if (open.length) setStatus(`Hid ${open.length} uncertain item${open.length > 1 ? 's' : ''}. Check passed.`, false);
    return open.length;
  }
  const checkFailed = () => (S.unread.on && S.unread.state === 'error') || (S.ctx.on && S.ctx.state === 'error');
  function updateGate() {
    const open = S.flags.filter(f => !f.resolved);
    S.gate = open.some(f => f.severity === 'block') ? 'blocked' : open.length ? 'review' : 'pass';
    // names typed or a policy picked while the check ran are not in the masks; and no green strip when one of the
    // on-device checks that are switched on could not run
    if (S.policyUsed !== undefined && S.policyUsed !== policyKey()) S.gate = 'policy';
    else if (S.gate === 'pass' && checkFailed()) S.gate = 'dirty';
    renderGate();
    autoCopy();
  }
  // The desktop app's whole point: the masked image is on the clipboard as soon as the check passes, with no click,
  // whether it passed on its own or after the findings were resolved. Once per picture; a later change is copied by hand.
  async function autoCopy() {
    if (!isDesktop || S.gate !== 'pass' || S.autoCopied || !S.img) return;
    S.autoCopied = true;
    try { await copyPng(pngOf(maskedImage())); toast('Masked image copied to the clipboard. Paste it anywhere.'); }
    catch (e) { S.autoCopied = false; toast('Could not reach the clipboard: ' + (e && e.message || e)); }
  }
  // The strip above the picture: one line on where the image stands (green, amber or red) and the two actions most
  // people came for, copy and download. It never says "safe": a green strip means the check found nothing, and the last
  // look is still the user's. The pre-flight panel beside it keeps the details and each finding.
  function renderStrip() {
    const st = $('strip'); if (!st) return;
    const open = S.flags.filter(f => !f.resolved).length;
    const map = {
      pending: ['wait', 'Reading…', 'Masking sensitive text on this device.'],
      quick: ['amber', 'Quick mask ready', 'Deeper checks still running; they only add masks. Copy now, or wait.'],
      running: ['amber', 'Checking…', 'Re-reading the masked image six ways on this device.'],
      dirty: ['amber', 'Masks changed', 'Re-run the check to confirm.'],
      policy: ['amber', 'Policy changed', 'Re-apply the policy to update the masks.'],
      // not "clean": the check finds text that is not on the safe list, and cannot tell whether a safe word is a name
      pass: ['green', 'No readable text found', 'Apart from safe words and years. Check names, years and QR codes yourself, then copy.'],
      review: ['amber', `${open} to review`, 'Something the check cannot judge is still readable. Mask each one, or keep it if it is harmless.'],
      blocked: ['red', `${open} still readable`, 'Numbers or IDs are still readable. Mask each one, or keep it if harmless.']
    }[S.gate] || ['wait', '', ''];
    st.className = 'strip ' + map[0];
    st.querySelector('b').textContent = map[1];
    st.querySelector('span').textContent = map[2];
    if (S.gate === 'dirty' && checkFailed()) { st.querySelector('b').textContent = 'A check could not run'; st.querySelector('span').textContent = 'Run the check again, or switch off the on-device AI check that failed to go on without it.'; }
    const ready = !!(S.img && S.words && S.words.length) && S.gate !== 'pending';
    ['btn-strip-copy', 'btn-strip-dl'].forEach(id => { const b = $(id); if (b) b.disabled = !ready; });
  }
  // A light band passes once over the picture when the first masks land, so the eye goes to what changed.
  function sweep() {
    const el = $('sweep'); if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  }
  function toast(t) {
    const el = $('toast'); if (!el) return;
    el.textContent = t; el.hidden = false; el.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.classList.remove('show'); el.hidden = true; }, 2600);
  }
  // Chart shapes are the one thing masking leaves readable. Once the picture is read, the charts on it are found on the
  // device and one click blurs them all; the user chooses, since a blurred chart is a changed picture.
  function offerChartBlur() {
    const b = $('btn-offer-blur'); if (!b || !S.img) return;
    const n = S.blurs.length ? 0 : detectCharts().length;
    b.hidden = !n;
    b.textContent = `Blur ${n} chart shape${n === 1 ? '' : 's'} too`;
  }
  function renderGate() {
    const g = $('gate');
    const map = {
      pending: ['pending', 'Not run yet', 'The check re-reads the masked image on this device.'],
      quick: ['pending', 'Quick mask ready', 'Small print, the on-device AI checks and the six re-reads are still running; they only add masks. Copy it now if it already looks right, or wait for the check.'],
      running: ['pending', 'Checking…', 'Re-reading the masked image on this device.'],
      dirty: checkFailed() ? ['pending', 'A check could not run', 'Run the check again, or switch off the on-device AI check that failed to go on without it.'] : ['pending', 'Masks changed', 'Re-run the check before sending.'],
      policy: ['pending', 'Policy changed', 'Click "Re-apply policy" so the new names and words take effect. The check then runs again.'],
      // not "Pass": the check can miss what neither reader saw, and the last look is the user's
      pass: ['pass', 'Nothing found', (S.flags.length ? 'Every finding is resolved. ' : 'The check found nothing readable outside the masks. ') + 'It can still miss something: check names, years and QR codes on the masked image (Zoom 2×) before you share it.'],
      review: ['review', 'Review needed', 'Words, names, years or a QR code may still give something away. Mask each one, or keep it if it is harmless.'],
      blocked: ['blocked', 'Blocked', 'Numbers or IDs are still readable. Mask each one, or keep it if it is not sensitive.']
    }[S.gate];
    g.className = 'gate ' + map[0];
    renderSummary();
    g.innerHTML = `<b>${map[1]}</b><span>${map[2]}</span>`;
    $('btn-send').disabled = S.gate !== 'pass';
    $('btn-recheck').disabled = S.gate === 'running';
    renderStrip();
    const fl = $('flags');
    fl.innerHTML = '';
    const openFlags = S.flags.filter(f => !f.resolved);
    if (S.setAside && S.setAside.length) {
      const n = S.setAside.length, d = document.createElement('div');
      d.className = 'aside';
      d.innerHTML = '<span></span>';
      d.firstChild.textContent = `${n} chart mark${n > 1 ? 's' : ''} read as a digit (no text found there) set aside. `;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'linkish'; b.textContent = 'Review them too';
      b.onclick = () => { S.flags = S.flags.concat(S.setAside); S.setAside = []; updateGate(); draw(); };
      d.appendChild(b); fl.appendChild(d);
    }
    if (openFlags.length > 1) {
      const all = document.createElement('button'); all.type = 'button'; all.className = 'btn'; all.textContent = `Mask all ${openFlags.length} findings`;
      all.onclick = hideUncertain;
      fl.appendChild(all);
    }
    // each finding with a close-up of the image as it would be shared, so it can be judged without hunting for it;
    // the likeliest leaks first (numbers and IDs, then words), chart marks last, resolved ones at the end
    const shared = openFlags.length ? maskedCanvas(1, null, { tag: false }) : null;
    const rank = f => (f.resolved ? 4 : 0) + (f.likelyMark ? 2 : 0) + (f.severity === 'block' ? 0 : 1);
    S.flags.slice().sort((a, b) => rank(a) - rank(b)).forEach(f => {
      const d = document.createElement('div');
      d.className = 'flag' + (f.look ? ' look' : '') + (f.resolved ? ' done' : '');
      d.innerHTML = `<span class="sw" style="background:${f.severity === 'block' ? 'var(--bad)' : 'var(--warn)'}"></span><span class="what"><code></code><small></small></span>`;
      d.querySelector('code').textContent = f.resolved ? `${f.text} (resolved)` : f.text;
      d.querySelector('small').textContent = f.resolved ? '' : f.why ? f.why : f.likelyMark ? 'Probably a chart mark: no text was found here' : f.severity === 'block' ? 'A number or ID can still be read' : 'A word not on the allowlist can still be read';
      if (!f.resolved && shared) d.insertBefore(findingCrop(f, shared), d.children[1]);
      if (!f.resolved) {
        d.tabIndex = 0;
        d.setAttribute('aria-label', `Finding: ${f.text}. Press M to mask it${f.severity === 'review' && !f.look ? ', S if it is safe to keep' : ', K to keep it'}.`);
        d.onkeydown = e => {
          const k = e.key.toLowerCase(), btn = k === 'm' ? d.querySelector('[data-act=mask]') : (k === 's' || k === 'k') ? d.querySelector('[data-act=keep]') : null;
          if (!btn) return;
          e.preventDefault(); btn.click();
          const next = $('flags').querySelector('.flag[tabindex="0"]'); if (next) next.focus();   // straight on to the next one
        };
        const mk = document.createElement('button'); mk.type = 'button'; mk.textContent = 'Mask it'; mk.dataset.act = 'mask';
        mk.onclick = () => { maskFinding(f); updateGate(); renderTypes(); draw(); };
        d.appendChild(mk);
        if (f.severity === 'review' && !f.look) {
          const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Safe to keep'; ok.dataset.act = 'keep';
          ok.onclick = () => { S.sessionAllow.add(sessionKey(f.text.toLowerCase())); f.resolved = true; updateGate(); draw(); };
          d.appendChild(ok);
        } else {
          // a number or ID that is not sensitive here ("Top 5", a version number): kept at this spot only, never everywhere
          const keepIt = document.createElement('button'); keepIt.type = 'button'; keepIt.textContent = 'Not sensitive, keep it'; keepIt.dataset.act = 'keep';
          keepIt.title = f.look ? 'Keep it readable, at this spot only.' : 'Keep this one value readable. Only this spot; the same number elsewhere stays masked.';
          keepIt.onclick = () => { keepFinding(f); updateGate(); renderTypes(); draw(); };
          d.appendChild(keepIt);
        }
      }
      fl.appendChild(d);
    });
  }

  // A close-up of one finding in the image as it would be shared: the finding outlined, with a little of what is around it.
  function findingCrop(f, src) {
    const lineH = partsOf(f)[0].h, padX = Math.max(f.look === 'qr' ? 0 : lineH * 2.5, 24), padY = Math.max(f.look === 'qr' ? 0 : lineH * 0.8, 8);
    const x0 = Math.max(0, Math.floor(f.x - padX)), y0 = Math.max(0, Math.floor(f.y - padY));
    const x1 = Math.min(src.width, Math.ceil(f.x + f.w + padX)), y1 = Math.min(src.height, Math.ceil(f.y + f.h + padY));
    const H = f.parts && (f.parts.length > 1 || f.look === 'qr') ? 130 : 48, k = Math.min(4, H / Math.max(1, y1 - y0)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((x1 - x0) * k)); c.height = Math.max(1, Math.round((y1 - y0) * k)); c.className = 'crop';
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Close-up of "${f.text}" in the masked image`);
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = k < 1;
    x.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
    x.strokeStyle = f.severity === 'block' ? '#b03c38' : '#a55d00'; x.lineWidth = 2; x.setLineDash([4, 3]);
    partsOf(f).forEach(b => x.strokeRect((b.x - x0) * k, (b.y - y0) * k, b.w * k, b.h * k));
    return c;
  }

  /* ---------------- review canvas ---------------- */
  const rc = $('review-canvas');
  function draw() {
    if (!S.img) return;
    rc.width = S.img.width; rc.height = S.img.height;
    const x = rc.getContext('2d');
    // the masked view says in the page that its numbers are made up (the image's footer strip would not fit here)
    $('fake-note').hidden = !(S.view === 'mask' && S.fakeNumbers && S.masks.some(m => m.on && isNumberMask(m)));
    if (S.view === 'mask') { x.drawImage(maskedCanvas(1, null, { tag: false }), 0, 0); return; }
    x.drawImage(S.img, 0, 0);
    const lw = Math.max(2, S.img.width / 600);
    // blurred areas look blurred here too, outlined so they can be clicked away again
    blurAreas(x, 1);
    S.blurs.forEach(b => { x.lineWidth = lw; x.strokeStyle = '#0d6b5d'; x.setLineDash([8, 5]); x.strokeRect(b.x, b.y, b.w, b.h); x.setLineDash([]); });
    S.masks.forEach(m => {
      const col = TYPES[m.type] || '#14181e';
      x.lineWidth = lw; x.strokeStyle = col; x.setLineDash(m.on ? [] : [6, 4]);
      x.globalAlpha = m.on ? 0.22 : 0; x.fillStyle = col; x.fillRect(m.x, m.y, m.w, m.h);
      x.globalAlpha = 1; x.strokeRect(m.x, m.y, m.w, m.h);
    });
    if (S.keepComments) { x.setLineDash([3, 3]); x.lineWidth = lw; x.strokeStyle = '#0d6b5d'; S.comments.forEach(l => x.strokeRect(l.left - 4, l.top - 3, l.right - l.left + 8, l.bottom - l.top + 6)); }
    x.setLineDash([4, 3]);
    S.flags.filter(f => !f.resolved).forEach(f => { x.lineWidth = lw * 1.5; x.strokeStyle = f.severity === 'block' ? '#b03c38' : '#a55d00'; partsOf(f).forEach(b => x.strokeRect(b.x, b.y, b.w, b.h)); });
    x.setLineDash([]);
    if (drag && drag.moved) { x.lineWidth = lw; x.strokeStyle = S.tool === 'blur' ? '#0d6b5d' : '#14181e'; x.setLineDash([6, 4]); x.strokeRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0); x.setLineDash([]); }
  }
  function renderCounts() {
    const counts = {};
    S.masks.filter(m => m.on).forEach(m => counts[m.type] = (counts[m.type] || 0) + 1);
    const blurred = S.blurs.length ? `<div><span class="sw" style="background:#0d6b5d"></span><span>Charts blurred by you</span><b>${S.blurs.length}</b></div>` : '';
    $('types').innerHTML = (Object.keys(TYPES).filter(t => counts[t]).map(t => `<div><span class="sw" style="background:${TYPES[t]}"></span><span>${label(t)}</span><b>${counts[t]}</b></div>`).join('') + blurred) || '<div class="hint">Nothing hidden yet.</div>';
    renderSummary();
  }
  // Summary for the reviewer: how much is hidden, how much stays readable, how many decisions are theirs, and what to do next
  function tally() {
    const words = (S.words || []).filter(w => !w.ghost);
    const active = S.masks.filter(m => m.on);
    const covered = w => { const cx = w.x + w.w / 2, cy = w.y + w.h / 2; return active.some(m => cx >= m.x && cx <= m.x + m.w && cy >= m.y && cy <= m.y + m.h); };
    const hidden = words.filter(covered).length;
    return { hidden, kept: words.length - hidden, yours: S.masks.filter(byUser).length + (S.sessionAllow ? S.sessionAllow.size : 0) };
  }
  function renderSummary() {
    if (!$('k-hidden')) return;
    const { hidden, kept, yours } = tally();
    $('k-hidden').textContent = hidden; $('k-kept').textContent = kept; $('k-you').textContent = yours;
    const open = (S.flags || []).filter(f => !f.resolved), blocks = open.filter(f => f.severity === 'block').length, plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
    const msg = {
      pending: 'Reading the screenshot on this device…',
      quick: `First masks are on: ${plural(hidden, 'item', 'items')} hidden so far. Small print, the AI checks and the six re-reads are still running and can only add masks.`,
      running: 'Checking the masked image again on this device…',
      dirty: checkFailed() ? 'One of the on-device checks could not run, so some text may have been missed. Run the check again.' : 'You changed what is hidden. Run the check again to confirm nothing sensitive is readable.',
      policy: 'Click "Re-apply policy" to update what is hidden with your new names and safe words.',
      blocked: `${plural(blocks, 'number or ID is', 'numbers or IDs are')} still readable. For each one, choose "Mask it", or "Not sensitive, keep it" if it is harmless (like the 5 in "Top 5").`,
      review: `${plural(open.length, 'item needs', 'items need')} your decision. Mask each one, or keep it if it is harmless.`,
      pass: `Ready: ${plural(hidden, 'item', 'items')} hidden and ${plural(kept, 'safe word', 'safe words')} kept${yours ? `, including ${plural(yours, 'decision', 'decisions')} of yours` : ''}. Copy the masked image above, or open the receipt or the replica.`
    }[S.gate] || '';
    $('next-step').textContent = msg;
    const hu = $('btn-hide-unsure');
    hu.hidden = !open.length || (S.gate !== 'blocked' && S.gate !== 'review');
    hu.textContent = `Hide everything uncertain (${open.length})`;
  }
  $('btn-hide-unsure').onclick = hideUncertain;
  function renderTypes() { renderCounts(); renderMaskList(); renderCtxNote(); }
  // The same masks as a list of checkboxes: works with a keyboard and a screen reader, unlike the canvas.
  S.maskFilter = 'all';
  function renderMaskList() {
    const box = $('mask-items'); box.innerHTML = '';
    $('mask-n').textContent = S.masks.length;
    const keep = m => S.maskFilter === 'hidden' ? m.on : S.maskFilter === 'shown' ? !m.on : S.maskFilter === 'yours' ? byUser(m) : true;
    S.masks.forEach((m, i) => {
      if (!keep(m)) return;
      const l = document.createElement('label');
      l.innerHTML = `<input type="checkbox" role="switch"><span class="sw"></span><code></code><span class="st"></span>`;
      l.querySelector('.sw').style.background = TYPES[m.type] || '#14181e';
      l.querySelector('code').textContent = `${label(m.type)}${m.text && m.src !== 'manual' ? ': ' + m.text : ''}`;
      l.title = `Item ${i + 1}. Ticked = hidden. Untick to keep it readable.`;
      const st = l.querySelector('.st'), cb = l.querySelector('input');
      const paint = () => { st.textContent = m.on ? 'Hidden' : 'Shown'; st.className = 'st ' + (m.on ? 'on' : 'off'); };
      cb.checked = m.on; cb.setAttribute('aria-label', (m.on ? 'Hidden: ' : 'Shown: ') + l.querySelector('code').textContent); paint();
      if (byUser(m)) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'your choice'; l.insertBefore(b, st); }
      cb.onchange = () => { m.on = cb.checked; m.userOff = !cb.checked; S.gate = 'dirty'; renderGate(); renderCounts(); draw(); renderMaskList(); };
      box.appendChild(l);
    });
    if (!box.children.length) box.innerHTML = '<div class="hint">Nothing here.</div>';
  }
  $('mask-filter').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    S.maskFilter = b.dataset.f;
    $('mask-filter').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    renderMaskList();
  };
  // Words kept because they are on the safe list. A client called "Target" or "Delta" would otherwise
  // stay readable, so the user can mask any of them in one click.
  function renderKept() {
    const seen = new Map();
    (S.words || []).forEach(w => {
      const t = w.text.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, '');
      if (!/\p{L}{3,}/u.test(t) || /\d/.test(t) || classify(w.text)) return;
      if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
    });
    const box = $('kept-words'); box.innerHTML = '';
    $('kept-n').textContent = seen.size;
    [...seen.values()].sort((a, b) => a.localeCompare(b)).forEach(t => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = t; b.title = 'Mask "' + t + '" everywhere';
      b.onclick = () => {
        const cur = $('client-names').value.trim();
        $('client-names').value = cur ? cur + ', ' + t : t;
        S.sessionAllow.delete(t.toLowerCase());
        $('btn-reapply').click();
      };
      box.appendChild(b);
    });
  }
  let drag = null;
  function pt(e) { const r = rc.getBoundingClientRect(); return { x: (e.clientX - r.left) * rc.width / r.width, y: (e.clientY - r.top) * rc.height / r.height }; }
  rc.addEventListener('pointerdown', e => { if (S.view !== 'orig' || !S.img) return; const p = pt(e); drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, moved: false }; rc.setPointerCapture(e.pointerId); });
  rc.addEventListener('pointermove', e => { if (!drag) return; const p = pt(e); drag.x1 = p.x; drag.y1 = p.y; if (Math.abs(drag.x1 - drag.x0) + Math.abs(drag.y1 - drag.y0) > 8) drag.moved = true; draw(); });
  rc.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.moved) {
      const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1), w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
      if (S.tool === 'blur') { if (w > 8 && h > 8) S.blurs.push({ x, y, w, h }); }
      else if (w > 4 && h > 4) S.masks.push({ x, y, w, h, type: 'Added by you', text: '(drawn box)', on: true, src: 'manual' });
    } else if (S.tool === 'blur') {
      // a click on a blurred area removes it
      const i = S.blurs.findIndex(b => d.x0 >= b.x && d.x0 <= b.x + b.w && d.y0 >= b.y && d.y0 <= b.y + b.h);
      if (i < 0) { draw(); return; }
      S.blurs.splice(i, 1);
    } else {
      const hits = S.masks.filter(m => d.x0 >= m.x && d.x0 <= m.x + m.w && d.y0 >= m.y && d.y0 <= m.y + m.h);
      if (!hits.length) { draw(); return; }
      const on = !hits.some(m => m.on);
      hits.forEach(m => { m.on = on; m.userOff = !on; });
    }
    // a blur added or removed never changes which text is masked, so it does not need the check again; a mask does
    const blurOnly = S.tool === 'blur';
    if (!blurOnly) S.gate = 'dirty';
    renderGate(); if (blurOnly) blursSettle(); renderTypes(); draw();
  });

  /* ---------------- status ---------------- */
  function setStatus(t, busy) { $('status-text').textContent = t; $('status').querySelector('.spinner').hidden = !busy; }

  /* ---------------- screens ---------------- */
  function show(id) { ['s-drop', 's-crop', 's-review', 's-replica'].forEach(s => $(s).hidden = s !== id); window.scrollTo(0, 0); }

  const MAX_PIXELS = 3000 * 3000, MAX_SIDE = 10000, MAX_FULL_PIXELS = 40e6, MAX_FULL_SIDE = 16000;
  async function loadImage(src) {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('That file could not be read as an image.')); img.src = src; });
    // a pixel budget (that of a 3000 x 3000 image), not a longest side: a tall full-page capture shrunk by its height
    // came out with text too small to read, and text that is not read is not masked. (2200 x 2200 until 0.12: a 2x
    // full-page capture was read at a third of its size, and 16-pixel labels on a pie chart went unread.)
    const W = img.naturalWidth, H = img.naturalHeight, k = Math.min(1, Math.sqrt(MAX_PIXELS / (W * H)), MAX_SIDE / Math.max(W, H));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    c.readScale = k;
    // the replica is drawn on the picture at its own size (within what a canvas can hold), not on the reading copy
    if (k < 1) {
      const kf = Math.min(1, Math.sqrt(MAX_FULL_PIXELS / (W * H)), MAX_FULL_SIDE / Math.max(W, H));
      if (kf > k) {
        const f = document.createElement('canvas');
        f.width = Math.round(W * kf); f.height = Math.round(H * kf);
        f.getContext('2d').drawImage(img, 0, 0, f.width, f.height);
        c.full = f;
      }
    }
    return c;
  }

  let reviewSeq = 0;
  async function startReview(canvas) {
    // "Safe to keep" choices belong to one screenshot; a name marked safe here must not stay readable in the next.
    S.img = canvas; S.words = []; S.masks = []; S.flags = []; S.setAside = []; S.blurs = []; S.gate = 'pending'; S.view = 'orig'; S.fid = null; S.sessionAllow = new Set(); S.autoCopied = false; S.looked = null; S.ctx.lines = null; S.ctx.scores = null; S.ctx.state = 'idle'; S.unread.regions = null; S.unread.state = 'idle';
    S.keepComments = false; S.comments = []; S.commentVocab = new Set(); $('keep-comments').checked = false; $('cm-panel').hidden = true;
    setView('orig');
    const offer = $('btn-offer-blur'); if (offer) offer.hidden = true;
    show('s-review'); renderGate(); renderTypes(); renderKept(); draw();
    // a picture read at well under its size can have text too small to read, and text not read is not masked: say so
    const sn = $('size-note'), k = canvas.readScale || 1;
    if (sn) { sn.hidden = k >= 0.6; sn.textContent = k >= 0.6 ? '' : `This picture is very large, so it is read at ${Math.round(k * 100)}% of its size and its smallest text may be missed. For the safest result, crop it into parts, or check the masked image closely.`; }
    $('btn-reapply').disabled = true;
    // Reading takes seconds; if another screenshot arrives meanwhile, this run must not write into it.
    const seq = ++reviewSeq, current = () => seq === reviewSeq && S.img === canvas;
    try {
      setStatus('Loading the on-device text reader…', true);
      // one figure for reading and the check that follows
      job = { total: weightOf(READ_PASSES.map(p => p[0])) + weightOf(CHECK_SCALES), done: 0, cur: 0, shown: 0 };
      S.textK = 1;
      const detecting = S.unread.on ? startDetect() : null;   // the text detector runs while the reader reads
      // Tier 1, quick: the 1.5× passes, then a first masked image on screen within seconds. It can be looked at and
      // copied straight away; everything after this only adds masks.
      const quick = await readAll(canvas, QUICK_PASSES, 'Reading text on this device…', false);
      if (!current()) return;
      S.textK = textSizeFactor(quick);
      S.words = notMarks(canvas, quick);
      S.comments = findComments(S.words);
      S.masks = buildMasks(S.words);
      S.gate = 'quick';
      renderGate(); renderTypes(); renderKept(); draw(); sweep();
      setStatus('Quick mask ready. Reading small print and running the on-device checks…', true);
      // Tier 2, deep: the 3× passes for small print, merged after the quick ones (same rule, same result as one reading)
      const words = await readAll(canvas, DEEP_PASSES, 'Reading small print on this device…', false, S.words);
      if (!current()) return;
      S.words = notMarks(canvas, words);
      S.comments = findComments(S.words);
      rebuildMasks();
      renderTypes(); renderKept(); draw();
      if (S.ctx.on) { setStatus('Looking for names among safe words (on-device AI)…', true); await scoreContext(); if (!current()) return; rebuildMasks(); renderTypes(); draw(); }
      if (S.unread.on) { setStatus('Looking for text the reader missed (on-device AI)…', true); await detectRegions(detecting); if (!current()) return; rebuildMasks(); renderTypes(); draw(); }
      if (S.comments.length) { $('cm-count').textContent = S.comments.blocks + ' comment' + (S.comments.blocks === 1 ? '' : 's'); $('cm-panel').hidden = false; }
      renderTypes(); renderKept(); draw();
      setStatus(`Read ${S.words.length} words. Masked ${S.masks.length} regions.`, false);
      $('btn-reapply').disabled = false;
      await verify();
      if (!current()) return;
      offerChartBlur();
      autoCopy();
    } catch (err) {
      job = null;
      if (!current()) return;
      console.error(err);
      setStatus('The on-device reader could not finish: ' + (err && err.message || err), false);
      if (window.VSFeedback) VSFeedback.problem(err, 'On-device reader');
    } finally {
      if (current()) job = null;
    }
  }

  function setView(v) {
    S.view = v;
    $('v-orig').setAttribute('aria-pressed', String(v === 'orig'));
    $('v-mask').setAttribute('aria-pressed', String(v === 'mask'));
    rc.style.cursor = v === 'orig' ? 'crosshair' : 'default';
    draw();
  }
  // "Blur all charts": the charts on the page found on the device, so their shapes can be blurred in one click. A chart is
  // where colour is: bars, lines, slices, map shading and gauges are drawn in colour, while text, tables, panels and
  // gridlines are black, white or grey. The picture is cut into small cells; cells with enough coloured pixels outside
  // the text the reader found are joined with their neighbours, and each joined area big enough to be a chart is one.
  function detectCharts() {
    if (!S.img) return [];
    const W = S.img.width, H = S.img.height, d = S.img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const cell = Math.max(4, Math.round(Math.min(W, H) / 120)), cw = Math.ceil(W / cell), ch = Math.ceil(H / cell);
    const text = new Uint8Array(W * H);
    S.words.forEach(w => { for (let y = Math.max(0, Math.floor(w.y - 2)); y < Math.min(H, Math.ceil(w.y + w.h + 2)); y++) text.fill(1, y * W + Math.max(0, Math.floor(w.x - 2)), y * W + Math.min(W, Math.ceil(w.x + w.w + 2))); });
    // A chart drawn only in greys has no colour to find, but its bars and areas stand out from the panel they sit on:
    // the panel's colour is the commonest one in a block of cells around them. Such cells count when much of them
    // (more than a thin line or a table's row stripe) is far from that colour. hot: 1 coloured, 2 grey only.
    const B = 8, nbx = Math.ceil(cw / B), nby = Math.ceil(ch / B), counts = [], panel = new Int32Array(nbx * nby);
    for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
      const count = new Map(), step = Math.max(1, cell >> 1);
      for (let y = by * B * cell; y < Math.min(H, (by + 1) * B * cell); y += step) for (let x = bx * B * cell; x < Math.min(W, (bx + 1) * B * cell); x += step) {
        const i = (y * W + x) * 4, k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4); count.set(k, (count.get(k) || 0) + 1);
      }
      counts.push(count);
    }
    // over the block and its eight neighbours, so a bar wider than a block does not become its own panel colour
    for (let by = 0; by < nby; by++) for (let bx = 0; bx < nbx; bx++) {
      const sum = new Map();
      for (let y = Math.max(0, by - 1); y <= Math.min(nby - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(nbx - 1, bx + 1); x++)
        counts[y * nbx + x].forEach((n, k) => sum.set(k, (sum.get(k) || 0) + n));
      panel[by * nbx + bx] = [...sum.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    const hot = new Uint8Array(cw * ch);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      const pk = panel[((cy / B) | 0) * nbx + ((cx / B) | 0)], pr = ((pk >> 8) & 15) * 16 + 8, pg = ((pk >> 4) & 15) * 16 + 8, pb = (pk & 15) * 16 + 8;
      let n = 0, far = 0, all = 0;
      for (let y = cy * cell; y < Math.min(H, (cy + 1) * cell); y++) for (let x = cx * cell; x < Math.min(W, (cx + 1) * cell); x++) {
        all++;
        const i = y * W + x; if (text[i]) continue;
        const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx > 40 && (mx - mn) / mx > 0.28 && mx - mn > 40) n++;                     // a coloured pixel, not grey
        else if (Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb) > 150) far++;   // a grey clearly unlike the panel
      }
      if (n > all * 0.12) hot[cy * cw + cx] = 1;
      else if (far > all * 0.45) hot[cy * cw + cx] = 2;
    }
    // join cells a few cells apart (the gaps between bars, a line's breaks), then find each joined area
    const R = 2, grown = new Uint8Array(cw * ch);
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) if (hot[cy * cw + cx])
      for (let y = Math.max(0, cy - R); y <= Math.min(ch - 1, cy + R); y++) for (let x = Math.max(0, cx - R); x <= Math.min(cw - 1, cx + R); x++) grown[y * cw + x] = 1;
    const seen = new Uint8Array(cw * ch), out = [];
    for (let s0 = 0; s0 < cw * ch; s0++) {
      if (!grown[s0] || seen[s0]) continue;
      const stack = [s0]; seen[s0] = 1;
      let x0 = cw, y0 = ch, x1 = -1, y1 = -1, core = 0, colour = 0;
      while (stack.length) {
        const i = stack.pop(), cx = i % cw, cy = (i / cw) | 0;
        if (hot[i]) { core++; if (hot[i] === 1) colour++; x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy); }
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const nx = cx + dx, ny = cy + dy, j = ny * cw + nx; if (nx >= 0 && ny >= 0 && nx < cw && ny < ch && grown[j] && !seen[j]) { seen[j] = 1; stack.push(j); } });
      }
      if (x1 < 0) continue;
      const bw = (x1 - x0 + 1) * cell, bh = (y1 - y0 + 1) * cell;
      // big enough to be a chart (a coloured badge, an icon or a thin brand strip is not), and not a few stray cells
      if (bw < Math.max(48, W * 0.05) || bh < Math.max(32, H * 0.04) || core < 6) continue;
      // found mostly by grey: it must fill its box like a chart does, not trace a panel's edge
      if (colour < core / 2 && core < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.25) continue;
      const pad = Math.round(cell / 2);
      out.push({ x: Math.max(0, x0 * cell - pad), y: Math.max(0, y0 * cell - pad), w: Math.min(W, (x1 + 1) * cell + pad) - Math.max(0, x0 * cell - pad), h: Math.min(H, (y1 + 1) * cell + pad) - Math.max(0, y0 * cell - pad) });
    }
    return out;
  }
  function blurAllCharts() {
    const found = detectCharts().filter(c => !S.blurs.some(b => overlap(b, c) > 0.5));
    found.forEach(c => S.blurs.push(c));
    // a blur never changes which text is masked, so a passed check still holds: the masked image is checked, then blurred
    if (found.length && S.tool !== 'blur') setTool('blur');
    renderGate(); renderTypes(); draw();
    setStatus(found.length ? `Blurred ${found.length} chart${found.length > 1 ? 's' : ''}. Click a blurred area to bring it back, or drag to blur another.`
      : 'No charts found in colour. Choose Blur a chart and drag over one.', false);
    return found.length;
  }
  function setTool(t) {
    S.tool = t;
    $('t-mask').setAttribute('aria-pressed', String(t === 'mask'));
    $('t-blur').setAttribute('aria-pressed', String(t === 'blur'));
    if (S.view !== 'orig') setView('orig');   // boxes are drawn on the original view
  }
  ['drop', 'btn-paste', 'btn-try', 'samples'].forEach(id => { const el = $(id); if (el) ['pointerenter', 'focusin', 'dragenter', 'touchstart'].forEach(ev => el.addEventListener(ev, prewarm, { passive: true, once: true })); });
  document.addEventListener('dragenter', prewarm, { once: true });
  $('t-mask').onclick = () => setTool('mask');
  $('t-blur').onclick = () => setTool('blur');
  $('t-blur-all').onclick = blurAllCharts;
  $('v-orig').onclick = () => setView('orig');
  $('v-mask').onclick = () => setView('mask');
  $('v-zoom').onclick = () => { const on = $('review-wrap').classList.toggle('zoom'); $('v-zoom').setAttribute('aria-pressed', String(on)); };
  $('btn-recheck').onclick = async () => {
    if (S.gate === 'dirty' && checkFailed()) {   // an on-device check that could not run is tried again first
      setStatus('Trying the on-device checks again…', true);
      if (S.ctx.on && S.ctx.state === 'error') await scoreContext();
      if (S.unread.on && S.unread.state === 'error') await detectRegions();
      rebuildMasks(); renderTypes(); draw();
    }
    await verify();
  };
  $('keep-comments').onchange = async e => {
    S.keepComments = e.target.checked;
    rebuildMasks();
    S.gate = 'dirty'; renderTypes(); draw(); await verify();
  };
  // Rebuilding the automatic masks keeps the user's choices: a mask they switched off stays off, unless the new policy
  // masks that spot for another reason (they just listed it as a client name, say)
  function rebuildMasks() {
    const manual = S.masks.filter(m => m.src !== 'auto');
    const off = S.masks.filter(m => m.src === 'auto' && m.userOff && !m.on);
    const same = (a, b) => a.type === b.type && Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4 && Math.abs(a.w - b.w) < 6 && Math.abs(a.h - b.h) < 6;
    S.masks = allMasks().map(m => (off.some(o => same(o, m)) ? Object.assign(m, { on: false, userOff: true }) : m)).concat(manual);
  }
  $('btn-reapply').onclick = async () => {
    rebuildMasks();
    S.gate = 'dirty'; renderTypes(); renderKept(); draw(); await verify();
  };
  // invented numbers or grey boxes: the same pixels are covered either way, so no new check is needed
  $('fake-on').onchange = e => { S.fakeNumbers = e.target.checked; renderCounts(); draw(); };
  $('ctx-on').onchange = async e => {
    S.ctx.on = e.target.checked;
    if (!S.img || !(S.words && S.words.length) || S.gate === 'running') return renderCtxNote();
    if (S.ctx.on && !S.ctx.scores) { setStatus('Looking for names among safe words (on-device AI)…', true); await scoreContext(); }
    rebuildMasks();
    S.gate = 'dirty'; renderTypes(); draw(); await verify();
  };
  $('unread-on').onchange = async e => {
    S.unread.on = e.target.checked;
    if (!S.img || !(S.words && S.words.length) || S.gate === 'running') return;
    if (S.unread.on && !S.unread.regions) { setStatus('Looking for text the reader missed (on-device AI)…', true); await detectRegions(); }
    rebuildMasks();
    S.gate = 'dirty'; renderTypes(); draw(); await verify();
  };
  // Typing a name to mask does nothing until it is applied, so sending is blocked until then.
  const policyChanged = () => {
    if (!S.img || S.gate === 'running' || !(S.words && S.words.length)) return;
    S.gate = 'policy'; renderGate();
  };
  ['client-names', 'extra-allow'].forEach(id => $(id).addEventListener('input', () => { releaseProfile(); policyChanged(); }));

  /* ---------------- Per-client allowlist profiles ---------------- */
  const PROFILES_KEY = 'vaultsnip-profiles-v1';
  const loadProfiles = () => { try { return JSON.parse(localStorage.getItem(PROFILES_KEY) || '{}'); } catch { return {}; } };
  const saveProfiles = p => { try { localStorage.setItem(PROFILES_KEY, JSON.stringify(p)); } catch {} };
  let lastProfile = '';
  // the picker names a policy only while the fields hold it
  function releaseProfile() { const sel = $('profile-select'); if (sel) sel.value = ''; if ($('btn-del-profile')) $('btn-del-profile').disabled = true; }
  // A new picture keeps the saved policy that is picked; names typed for the last picture alone do not carry over.
  function freshNames() {
    const sel = $('profile-select'), p = sel && sel.value && loadProfiles()[sel.value];
    $('client-names').value = p ? p.clientNames || '' : '';
  }
  function renderProfileSelect() {
    const sel = $('profile-select'); if (!sel) return;
    const profiles = loadProfiles(), names = Object.keys(profiles);
    sel.innerHTML = '<option value="">— saved policies —</option>' + names.map(n => `<option value="${n.replace(/"/g, '&quot;')}">${n.replace(/</g, '&lt;')}</option>`).join('');
    const del = $('btn-del-profile'); if (del) del.disabled = !sel.value;
  }
  if ($('profile-select')) {
    $('profile-select').onchange = () => {
      const name = $('profile-select').value; if (!name) return;
      const p = loadProfiles()[name]; if (!p) return;
      $('client-names').value = p.clientNames || ''; $('extra-allow').value = p.allowWords || '';
      if ($('btn-del-profile')) $('btn-del-profile').disabled = false;
      lastProfile = name;
      policyChanged();
    };
    $('btn-save-profile').onclick = () => {
      const name = prompt('Save policy as:', $('profile-select').value || lastProfile); if (!name) return;
      const profiles = loadProfiles();
      profiles[name] = { clientNames: $('client-names').value, allowWords: $('extra-allow').value };
      saveProfiles(profiles); renderProfileSelect(); $('profile-select').value = name; lastProfile = name; $('btn-del-profile').disabled = false;
    };
    $('btn-del-profile').onclick = () => {
      const name = $('profile-select').value; if (!name || !confirm(`Delete policy "${name}"?`)) return;
      const profiles = loadProfiles(); delete profiles[name]; saveProfiles(profiles); renderProfileSelect();
    };
    renderProfileSelect();
  }

  /* ---------------- PDF input (PDF.js, bundled in web/lib/pdfjs, loaded on demand) ---------------- */
  // Served from this site like every other app file: the security policy allows no other script source, and the
  // extension stores forbid code fetched from elsewhere. The PDF is read in the browser; nothing is sent.
  let _pdfJs = null;
  async function loadPdfJs() {
    if (_pdfJs) return _pdfJs;
    try {
      const lib = await import(new URL('lib/pdfjs/pdf.min.js', document.baseURI).href);
      lib.GlobalWorkerOptions.workerSrc = new URL('lib/pdfjs/pdf.worker.min.js', document.baseURI).href;
      return (_pdfJs = lib);
    } catch (e) { throw new Error('Could not load the PDF reader: ' + (e && e.message || e)); }
  }
  const openPdf = async f => (await loadPdfJs()).getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false, disableFontFace: false }).promise;
  async function renderPdfPage(pdf, pageNum) {
    const page = await pdf.getPage(pageNum);
    const vp = page.getViewport({ scale: 2 });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);   // PDF pages are transparent; OCR wants paper
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return c;
  }
  async function usePdf(f) {
    if (f.size > 50 * 1024 * 1024) { dropError('That PDF is over 50 MB. Try a smaller file.'); return; }
    setStatus('Loading PDF…', true); show('s-review');
    try {
      const pdf = await openPdf(f);
      let pageNum = 1;
      if (pdf.numPages > 1) {
        const said = prompt(`This PDF has ${pdf.numPages} pages. Which page to process? (1–${pdf.numPages})`, '1');
        if (said === null) { setStatus('', false); show('s-drop'); return; }
        pageNum = Number(said);
        if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > pdf.numPages) { setStatus('', false); show('s-drop'); dropError(`This PDF has pages 1 to ${pdf.numPages}. Open it again and type one of those numbers.`); return; }
      }
      await startReview(await renderPdfPage(pdf, pageNum));
    } catch (e) {
      show('s-drop');
      dropError(/Could not load/.test(e.message || '') ? e.message : 'Could not read that PDF: ' + (e.message || e));
    }
  }

  /* ---------------- Batch mode: process multiple images / PDFs ---------------- */
  // Every file goes through the same pipeline as a single screenshot: reading, masking, the on-device AI checks if on,
  // and the six-pass check. Only a file whose check passes is included; the rest are held back for review one by one.
  const BATCH_MAX_PAGES = 30;   // per PDF: a larger document is better split than masked unseen
  let batchFiles = [], batchResults = [];
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BATCH_LABEL = { pending: 'waiting', processing: 'checking…', done: 'passed', held: 'held back', error: 'could not read' };
  function renderBatchQueue() {
    const sec = $('batch-queue'); if (!sec) return;
    const busy = batchFiles.some(b => b.status === 'processing');
    if (!batchFiles.length) { sec.hidden = true; $('btn-batch-run').disabled = true; return; }
    sec.hidden = false; $('btn-batch-run').disabled = busy;
    sec.innerHTML = batchFiles.map(item => `<div class="batch-item bi-${item.status || 'pending'}"><span>${esc(item.name)}${item.note ? ` <small>${esc(item.note)}</small>` : ''}</span><span class="bi-st">${BATCH_LABEL[item.status] || esc(item.status)}</span>` + (busy ? '' : '<button type="button" aria-label="Remove">✕</button>') + '</div>').join('');
    sec.querySelectorAll('button').forEach((btn, i) => { btn.onclick = () => { batchFiles.splice(i, 1); renderBatchQueue(); }; });
  }
  if ($('batch-file')) {
    $('batch-file').onchange = e => {
      [...e.target.files].forEach(f => {
        if (!batchFiles.some(b => b.name === f.name && b.size === f.size)) batchFiles.push({ file: f, name: f.name, size: f.size, status: 'pending' });
      }); e.target.value = ''; renderBatchQueue();
    };
  }
  if ($('btn-batch')) $('btn-batch').onclick = () => $('dlg-batch').showModal();
  // Expands a PDF into one entry per page (up to BATCH_MAX_PAGES), so no page is silently skipped.
  async function batchPages(item) {
    const base = slug(item.name.replace(/\.[^.]+$/, '')) || 'screenshot';
    if (item.file.type !== 'application/pdf') {
      const url = URL.createObjectURL(item.file);
      try { return [{ base, canvas: await loadImage(url) }]; } finally { URL.revokeObjectURL(url); }
    }
    const pdf = await openPdf(item.file), n = Math.min(pdf.numPages, BATCH_MAX_PAGES), out = [];
    if (pdf.numPages > BATCH_MAX_PAGES) item.note = `first ${BATCH_MAX_PAGES} of ${pdf.numPages} pages`;
    else if (pdf.numPages > 1) item.note = `${pdf.numPages} pages`;
    for (let i = 1; i <= n; i++) out.push({ base: pdf.numPages > 1 ? `${base}-p${i}` : base, canvas: await renderPdfPage(pdf, i), page: i });
    return out;
  }
  async function runBatch() {
    if (!batchFiles.length) return;
    const autoHide = $('batch-hide') && $('batch-hide').checked, withReceipt = !$('batch-receipt') || $('batch-receipt').checked;
    batchResults = [];
    const held = []; let number = 0;
    $('btn-batch-dl').hidden = true; $('btn-batch-clear').hidden = true;
    S.batch = true;
    try {
      for (let i = 0; i < batchFiles.length; i++) {
        const item = batchFiles[i]; item.status = 'processing'; item.note = ''; renderBatchQueue();
        $('batch-status').textContent = `Processing ${i + 1} of ${batchFiles.length}: ${item.name}`;
        let pages;
        try { pages = await batchPages(item); } catch (e) { item.status = 'error'; item.note = String(e && e.message || e).slice(0, 80); renderBatchQueue(); continue; }
        let passed = 0, heldHere = 0;
        for (const pg of pages) {
          if (pages.length > 1) $('batch-status').textContent = `Processing ${i + 1} of ${batchFiles.length}: ${item.name}, page ${pg.page} of ${pages.length}`;
          S.sample = null; S.fileBase = 'screenshot-' + (++number);   // not the file's own name: see useFile
          // one image that cannot be finished is held back; it must not stop the files after it
          try {
            await startReview(pg.canvas);
            if (S.gate !== 'pass' && autoHide && (S.gate === 'review' || S.gate === 'blocked')) hideUncertain();
            if (S.gate !== 'pass') { heldHere++; held.push({ name: pg.base, canvas: pg.canvas, gate: S.gate }); continue; }
            const facts = await receiptFacts(), made = [{ name: maskedName(), blob: facts.blob }];
            if (withReceipt) made.push({ name: maskedName().replace(/\.png$/, '-receipt.png'), blob: await pngOf(VSReceipt.draw(facts, facts.image)) });
            batchResults.push(...made);
            item.note = (item.note ? item.note + ', ' : 'saved as ') + S.fileBase;
            passed++;
          } catch (e) { console.error(e); heldHere++; held.push({ name: pg.base, canvas: pg.canvas, gate: 'error' }); }
        }
        item.status = heldHere && !passed ? 'held' : 'done';
        if (heldHere && passed) item.note = (item.note ? item.note + ', ' : '') + `${heldHere} held back`;
        renderBatchQueue();
      }
    } finally { S.batch = false; }
    const images = batchResults.filter(r => !/-receipt\.png$/.test(r.name)).length;
    $('batch-status').textContent = `Done. ${images} image${images === 1 ? '' : 's'} passed the check` + (held.length ? `; ${held.length} held back because the check did not pass or the image could not be finished. Open each one below to review it.` : '.');
    renderHeld(held);
    $('btn-batch-dl').hidden = !batchResults.length; $('btn-batch-dl').disabled = !batchResults.length;
    $('btn-batch-clear').hidden = false;
  }
  function renderHeld(held) {
    const box = $('batch-held'); if (!box) return;
    box.hidden = !held.length; box.innerHTML = '';
    held.forEach(h => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn';
      b.textContent = `Review ${h.name} (${h.gate === 'blocked' ? 'blocked' : h.gate === 'review' ? 'review needed' : h.gate === 'error' ? 'could not be finished' : 'not checked'})`;
      b.onclick = () => { $('dlg-batch').close(); S.sample = null; S.fileBase = ''; startReview(h.canvas); };
      box.appendChild(b);
    });
  }
  if ($('btn-batch-run')) $('btn-batch-run').onclick = runBatch;
  if ($('btn-batch-dl')) $('btn-batch-dl').onclick = () => {
    if (!batchResults.length) return;
    if (batchResults.length === 1) { saveFile(batchResults[0].blob, batchResults[0].name); return; }
    makeZip(batchResults).then(z => saveFile(z, 'vaultsnip-batch.zip'));
  };
  if ($('btn-batch-clear')) $('btn-batch-clear').onclick = () => {
    batchFiles = []; batchResults = []; renderBatchQueue(); renderHeld([]);
    $('batch-status').textContent = ''; $('btn-batch-dl').hidden = true; $('btn-batch-clear').hidden = true;
  };
  // A minimal ZIP writer (stored entries, no compression: PNGs are already compressed). Made here, nothing loaded.
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  async function makeZip(entries) {
    const enc = new TextEncoder(), parts = [], central = [];
    const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const used = new Set(); let offset = 0;
    for (const e of entries) {
      let name = e.name, k = 2; while (used.has(name)) name = e.name.replace(/(\.[^.]+)$/, `-${k++}$1`); used.add(name);
      const data = new Uint8Array(await e.blob.arrayBuffer()), nm = enc.encode(name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nm, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), nm);
      offset += 30 + nm.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  /* ---------------- Screen 1 ---------------- */
  $('btn-try').onclick = () => {
    const box = $('samples');
    box.hidden = false;
    box.innerHTML = '';
    window.DSC_SAMPLES.forEach((s, i) => {
      const d = document.createElement('div');
      d.className = 'sample';
      d.innerHTML = `<span class="tag">Full demo</span><h3></h3><p></p><button class="btn ${i === 0 ? 'primary' : ''}" type="button">Run the demo</button>`;
      d.querySelector('h3').textContent = s.name; d.querySelector('p').textContent = s.blurb;
      d.querySelector('button').onclick = () => openSample(s);
      box.appendChild(d);
    });
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  async function openSample(s) {
    S.sample = s; releaseProfile();
    $('client-names').value = s.clientNames || '';
    await startReview(await loadImage(s.image));
  }
  const drop = $('drop'), file = $('file');
  drop.onclick = () => file.click();
  drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) useFile(f); };
  file.onchange = () => { if (file.files[0]) useFile(file.files[0]); file.value = ''; };
  // Paste works on every screen. On the start screen it opens the image; elsewhere it asks first, as it replaces the work
  // in progress. Pasting into a text box (a table copied from Excel carries a picture too) is left to the text box.
  window.addEventListener('paste', e => {
    const items = [...((e.clipboardData || {}).items || [])], it = items.find(i => i.type.startsWith('image/'));
    if (!it || document.querySelector('dialog[open]') || !$('s-crop').hidden) return;
    if (/^(INPUT|TEXTAREA)$/.test((e.target || {}).tagName || '') && items.some(i => i.type === 'text/plain')) return;
    const f = it.getAsFile(); if (!f) return;
    e.preventDefault();
    if ($('s-drop').hidden && !confirm('Start again with the pasted screenshot? The current one and its masks are cleared.')) return;
    if (!$('s-drop').hidden) return useFile(f);
    startOver(); useFile(f);
  });
  // The same for anyone who does not know the shortcut (or uses a touch screen): reads the clipboard after a click.
  $('btn-paste').onclick = async () => {
    dropError('');
    try {
      for (const item of await navigator.clipboard.read()) {
        const t = item.types.find(x => x.startsWith('image/'));
        if (t) return useFile(new File([await item.getType(t)], 'pasted-screenshot.' + t.split('/')[1], { type: t }));
      }
      dropError('The clipboard holds no picture. Take a screenshot first (Windows: Win+Shift+S; Mac: Ctrl+Shift+⌘+4), then paste.');
    } catch (e) { dropError('This browser did not let the page read the clipboard. Press Ctrl+V (⌘V on a Mac) instead.'); }
  };
  function dropError(msg) { const e = $('drop-err'); e.textContent = msg || ''; e.hidden = !msg; }
  async function useFile(f) {
    dropError('');
    if (f.type === 'application/pdf') { S.sample = null; freshNames(); S.fileBase = ''; await usePdf(f); return; }
    if (!/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) { dropError('That file is not an image VaultSnip can read. Use a PNG, JPG or WebP screenshot.'); return; }
    if (f.size > 10 * 1024 * 1024) { dropError('That image is over 10 MB. Crop it, or save it as JPG, and try again.'); return; }
    // (the file's own name can name a client or a person: it is never used for what is saved, or written in the receipt)
    S.sample = null; freshNames(); S.fileBase = '';
    const url = URL.createObjectURL(f);
    try { await startReview(await loadImage(url)); }
    catch (e) { show('s-drop'); dropError(e.message || 'That image could not be read.'); }
    finally { URL.revokeObjectURL(url); }
  }

  /* ---------------- files ---------------- */
  const slug = s => String(s || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_-]+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
  function saveFile(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // Base name for files made from the replica. Generic mode never puts the original title in a file name.

  /* ---------------- preview: the masked image, to save, copy or build the replica from ---------------- */
  $('btn-send').onclick = () => {
    const c = maskedCanvas(1);
    const url = c.toDataURL('image/png');
    S.payload = url;
    $('payload-img').src = url;
    $('pf-contents').textContent = 'The masked image above.' + (S.fakeNumbers && S.masks.some(m => m.on && isNumberMask(m)) ? ' Numbers are replaced with invented values of the same size; labels stay masked.' : '') + (S.keepComments ? ' Customer comments are readable, with names, companies, emails and numbers in them masked.' : '');
    $('pf-size').textContent = Math.round(url.length * 0.75 / 1024) + ' KB';
    $('send-err').hidden = true;
    // the user confirms they looked: the reader cannot promise it caught everything
    $('pf-ok').checked = false;
    AFTER_LOOK.forEach(id => { $(id).disabled = true; });
    $('dlg-send').showModal();
  };
  const AFTER_LOOK = ['btn-confirm', 'btn-dl-masked', 'btn-copy-masked', 'btn-receipt-png', 'btn-receipt-pdf'];
  $('pf-ok').onchange = () => { if ($('pf-ok').checked) S.looked = 'full'; AFTER_LOOK.forEach(id => { $(id).disabled = !$('pf-ok').checked; }); };
  // The masked image exactly as it is saved, copied and described by the receipt: the same pixels, so the same bytes.
  function maskedImage() { const c = maskedCanvas(1); if ($('pf-credit').checked) creditTag(c); return c; }
  const pngOf = c => new Promise(r => c.toBlob(r, 'image/png'));
  const maskedName = () => (S.sample ? 'sample' : (S.fileBase || 'screenshot')) + '-masked.png';
  const dlgNote = t => { const err = $('send-err'); err.hidden = false; err.className = 'note'; err.textContent = t; };
  // Mask-only: the masked image as a PNG, no network. Optionally tagged so others can find the tool.
  $('btn-dl-masked').onclick = async () => {
    if (!$('pf-ok').checked) return;
    saveFile(await pngOf(maskedImage()), maskedName());
    dlgNote('Saved. The file holds exactly the image above.');
  };
  // Straight into Teams, Slack, a ticket or a slide: the clipboard gets the same PNG as the download.
  async function copyPng(blobPromise) {
    if (isDesktop) {   // through the shell: works without a click, and in every webview
      const blob = await blobPromise;
      const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
      return window.__TAURI__.core.invoke('copy_png', { dataUrl: url });
    }
    if (!navigator.clipboard || !window.ClipboardItem) throw new Error('This browser cannot copy images.');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
  }
  // The strip's copy and download: the same PNG as the dialog's, without the dialog. The strip beside them says what
  // state the image is in (quick mask, checked, findings open), so the user decides with that in view.
  const stripNote = () => S.gate === 'pass' ? '' : S.gate === 'quick' ? ' The deeper checks are still running; copy again once they finish if you want their masks too.' : ' The check has not passed yet: look it over before you share it.';
  // Before the first quick copy or download the masked image itself is shown, with one question: have you looked it over?
  // (The review screen opens on the original with the masks drawn over it, which is not what is shared.) Asked once per
  // picture, and once more when the yes was given before the deeper checks had finished.
  const STILL_CHECKING = () => ['quick', 'running'].includes(S.gate);
  const mustLook = () => !S.looked || (S.looked === 'early' && !STILL_CHECKING());
  let afterLook = null;
  function lookFirst(verb, then) {
    if (!mustLook()) return then();
    const open = S.flags.filter(f => !f.resolved).length;
    $('look-img').src = maskedCanvas(1).toDataURL('image/png');
    $('look-note').textContent = STILL_CHECKING() ? 'The deeper checks are still running, so small print, names and numbers may still be readable. Waiting is safer.'
      : open ? `${open} ${open === 1 ? 'item still needs' : 'items still need'} your decision, and ${open === 1 ? 'is' : 'are'} readable in this image.`
        : S.gate === 'pass' ? 'The check cannot tell whether a safe word is a name, or a year is a value. Check names, years and QR codes yourself.'
          : 'The masks or the policy changed and the check has not run again.';
    $('btn-look-yes').textContent = `Yes, ${verb}`;
    $('dlg-look').dataset.at = STILL_CHECKING() ? 'early' : 'full';
    afterLook = { then, img: S.img };
    $('dlg-look').showModal();
  }
  $('btn-look-yes').onclick = () => {
    const a = afterLook; afterLook = null;
    const at = $('dlg-look').dataset.at;
    $('dlg-look').close();
    if (!a || a.img !== S.img) return;   // another picture replaced the one that was looked at
    S.looked = at;
    a.then();
  };
  $('dlg-look').onclose = () => { $('look-img').removeAttribute('src'); };
  $('btn-strip-copy').onclick = () => S.img && lookFirst('copy it', async () => {
    try { await copyPng(pngOf(maskedImage())); toast('Masked image copied.' + stripNote()); }
    catch (e) { toast('This browser cannot copy images. Use Download instead.'); }
  });
  $('btn-strip-dl').onclick = () => S.img && lookFirst('download it', async () => {
    saveFile(await pngOf(maskedImage()), maskedName());
    toast('Masked image saved.' + stripNote());
  });
  $('btn-offer-blur').onclick = () => { blurAllCharts(); $('btn-offer-blur').hidden = true; };
  $('btn-copy-masked').onclick = async () => {
    if (!$('pf-ok').checked) return;
    try { await copyPng(pngOf(maskedImage())); dlgNote('Copied. Paste it into a chat, a ticket or a slide; it is exactly the image above.'); }
    catch (e) { dlgNote('Copying images does not work in this browser. Use "Download masked image" instead.'); }
  };
  // The safe-to-share receipt: counts and kinds of what was hidden (never the hidden text), the check, where it was made,
  // and the SHA-256 of the masked image file, so anyone can confirm a file is the one the receipt describes.
  async function receiptFacts() {
    const image = maskedImage(), blob = await pngOf(image), sha = await VSReceipt.sha256(blob);
    const on = S.masks.filter(m => m.on), counts = {};
    on.forEach(m => { counts[m.type] = (counts[m.type] || 0) + 1; });
    const t = tally(), flags = S.flags || [], plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
    const masked = flags.filter(f => f.byBlur || partsOf(f).every(b => S.masks.some(m => m.src === 'check' && m.on && m.x === b.x && m.y === b.y))).length;
    const keptByYou = flags.length - masked;
    const state = s => ({ ready: 'ran', off: 'switched off', error: 'could not run in this browser', running: 'still running when this was made', idle: 'not run' }[s] || 'not run');
    const made = new Date();
    const rows = [
      ['Image', `${maskedName()}, ${image.width} × ${image.height} px`],
      ['SHA-256', sha || 'not available (this page is not served over https)', true],
      ['Made', made.toLocaleString() + ' (' + (Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time') + ')'],
      ['Where', 'On this device, in the browser. The original screenshot and the words read from it never left it.'],
      ['Pre-flight check', S.gate === 'pass' ? 'Passed. The masked image was read again six independent ways on this device and nothing readable was found outside the masks.'
        + (flags.length ? ` ${plural(flags.length, 'finding was', 'findings were')} resolved: ${[masked ? masked + ' hidden' : '', keptByYou ? keptByYou + ' kept as not sensitive' : ''].filter(Boolean).join(', ')}.` : '') : 'Not passed'],
      ['Hidden', `${plural(t.hidden, 'word or number', 'words and numbers')} in ${plural(on.length, 'box', 'boxes')}: ` + Object.keys(TYPES).filter(k => counts[k]).map(k => `${label(k)} ${counts[k]}`).join(' · ')],
      ['Blurred', S.blurs.length ? `${S.blurs.length} ${S.blurs.length === 1 ? 'area' : 'areas'} blurred by you, so the chart shapes in them cannot be read` : 'Nothing blurred: chart shapes are the real ones'],
      ['Numbers', !on.some(isNumberMask) ? 'None hidden' : S.fakeNumbers ? 'Replaced with invented values of the same size; the image says so below it' : 'Covered with grey boxes'],
      ['Kept readable', plural(t.kept, 'safe report word', 'safe report words') + (S.keepComments ? ', and the wording of customer comments (names, companies, emails and numbers in them masked)' : '')],
      ['Your decisions', String(t.yours)],
      ['On-device AI', `Names among safe words: ${state(S.ctx.on ? S.ctx.state : 'off')}. Text the reader could not read: ${state(S.unread.on ? S.unread.state : 'off')}.`],
      ['Reviewed', S.batch ? 'Made in batch mode: the check passed, but no person looked over this image before it was saved. Look it over before you share it.'
        : 'The person who made it confirmed they looked over the masked image and nothing sensitive is readable.'],
    ];
    return { image, blob, sha, made, rows, passKey: 'Pre-flight check', file: maskedName(),
      subtitle: `Made with VaultSnip ${(window.VSFeedback && VSFeedback.VERSION) || ''}, free and open source. Goes with ${maskedName()}.`,
      note: 'This receipt lists counts and kinds only; it never contains what was hidden. To confirm a file is the one described, compare its SHA-256: on Windows, certutil -hashfile <file> SHA256; on macOS or Linux, shasum -a 256 <file>.' };
  }
  async function saveReceipt(kind) {
    if (!$('pf-ok').checked) return;
    const f = await receiptFacts(), c = VSReceipt.draw(f, f.image), name = maskedName().replace(/\.png$/, '-receipt.' + kind);
    saveFile(kind === 'pdf' ? VSReceipt.pdf(c, { title: 'VaultSnip safe-to-share receipt', subject: `${f.file} SHA-256 ${f.sha}`, creator: 'VaultSnip', made: f.made }) : await pngOf(c), name);
    dlgNote(`Saved ${name}. It goes with ${f.file}` + (f.sha ? ` (SHA-256 ${f.sha.slice(0, 12)}…).` : '.'));
  }
  $('btn-receipt-png').onclick = () => saveReceipt('png');
  $('btn-receipt-pdf').onclick = () => saveReceipt('pdf');
  function creditTag(c) {
    const x = c.getContext('2d'), fs = Math.max(11, Math.round(c.width / 120)), text = 'masked with vaultsnip.pages.dev';
    x.font = `600 ${fs}px system-ui, sans-serif`;
    const w = x.measureText(text).width + fs, h = fs * 1.7;
    x.fillStyle = 'rgba(20,24,30,.82)'; x.fillRect(c.width - w - 6, c.height - h - 6, w, h);
    x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(text, c.width - w - 6 + fs / 2, c.height - 6 - h / 2);
  }
  // The replica is built here, on this device: nothing is sent.
  $('btn-confirm').onclick = () => {
    if (!$('pf-ok').checked) return;
    $('dlg-send').close();
    S.seed = S.sample ? 4127 : 1000 + Math.floor(Math.random() * 9000);
    buildInPlace();
  };

  /* ---------------- Screen 3: the in-place replica ---------------- */
  // The original screenshot is the picture. Each active mask is wiped with the background sampled around it and synthetic
  // text is drawn back in its place (web/inpaint.js); nothing else of the original is redrawn, so every visual stays
  // exactly as it was. The text is made on this device (web/synth.js). A layer of hotspots over the picture explains each
  // replaced box.
  S.fid = null;           // { canvas, patches }
  const seededRandom = seed => seeded(seed);
  // One mask over words in two columns ("$48,626" and the date "7/22/2026" in the next column, joined because both are
  // numbers) is replaced column by column, so each made-up value stands where its own column's value stood.
  function splitAtColumns(m) {
    if (!m.text || m.text === '(table column)' || m.type === VSContext.UNREAD_TYPE || m.read) return [m];
    const ws = S.words.filter(w => !w.ghost && w.text && w.x + w.w / 2 > m.x && w.x + w.w / 2 < m.x + m.w && w.y + w.h / 2 > m.y && w.y + w.h / 2 < m.y + m.h).sort((a, b) => a.x - b.x);
    if (ws.length < 2) return [m];
    const hs = ws.map(w => w.h).sort((a, b) => a - b), h = hs[hs.length >> 1], groups = [[ws[0]]];
    let end = ws[0].x + ws[0].w;
    for (const w of ws.slice(1)) {
      if (w.x - end > 0.9 * h) groups.push([w]); else groups[groups.length - 1].push(w);
      end = Math.max(end, w.x + w.w);
    }
    if (groups.length < 2) return [m];
    return groups.map((g, i) => {
      const x0 = i ? Math.floor(g[0].x - 2) : m.x, x1 = i < groups.length - 1 ? Math.ceil(Math.max(...g.map(w => w.x + w.w)) + 2) : m.x + m.w;
      const seen = new Set(), text = g.filter(w => !seen.has(w.text) && seen.add(w.text)).map(w => w.text).join(' ');
      return Object.assign({}, m, { x: x0, w: x1 - x0, text });
    });
  }
  // An email the reader read in two pieces ("aurelie.borer" and "@example.com") is replaced as one address.
  function joinEmails(masks) {
    const out = [], line = (a, b) => Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) < Math.min(a.h, b.h) * 0.5;
    masks.slice().sort((a, b) => a.x - b.x).forEach(m => {
      const prev = out.find(p => p.text && m.text && line(p, m) && m.x - (p.x + p.w) < Math.min(p.h, m.h) * 0.6 && m.x - (p.x + p.w) > -Math.min(p.w, m.w) * 0.5
        && /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(p.text.trim() + m.text.trim()));
      if (!prev) { out.push(m); return; }
      const x = Math.min(prev.x, m.x), y = Math.min(prev.y, m.y);
      Object.assign(prev, { x, y, w: Math.max(prev.x + prev.w, m.x + m.w) - x, h: Math.max(prev.y + prev.h, m.y + m.h) - y, text: prev.text.trim() + m.text.trim(), type: 'Email' });
    });
    return out;
  }
  function buildInPlace() {
    // A hidden QR code has no text to replace, and its squares would pass for a chart's shape and stay: it is blurred over
    // whole, whichever way the user hid it (the finding's "Mask it" or a box drawn by hand).
    const px = pixels(), hide = S.masks.filter(m => m.on), codes = px && window.VSLook ? VSLook.qrCodes({ width: px.W, height: px.H, data: px.d }).filter(c => hiddenShare(c, hide) > 0.6) : [];
    const inCode = m => codes.some(c => hiddenShare(m, [c]) > 0.5);
    const toks = VSSynth.tokens(joinEmails(S.masks.filter(m => m.on && !underBlur(m) && !inCode(m)).map(m => Object.assign({}, m))).flatMap(splitAtColumns), S.words);
    const values = VSSynth.local(toks, { fakeValue, axisFactors, safeWord: besideNumber }, S.seed);
    // masks are in the reading copy's pixels; the replica is drawn on the full-size picture, so each box is scaled up
    const full = S.img.full || S.img, k = full.width / S.img.width;
    const map = VSSynth.combine(toks, values).map(p => Object.assign(p, { x: p.x * k, y: p.y * k, w: p.w * k, h: p.h * k },
      p.slant ? { slant: { angle: p.slant.angle, len: p.slant.len * k, thick: p.slant.thick * k } } : {}));
    // a value that stays as it is (an axis's 0) is left untouched, not cleared and drawn again
    map.forEach(p => { if (p.kind === 'number' && p.synthetic && p.synthetic === p.original) Object.assign(p, { keep: true, same: true, synthetic: '' }); });
    // A column masked whole (so that numbers the reader missed in it stay hidden) still holds words read surely and safe
    // ("by", "Nov", "renewal of"): those stay as they are in the replica, instead of leaving gaps in each line.
    const active = toks.map(t => t.mask);
    map.forEach((p, i) => {
      if (toks[i].mask.text !== '(table column)') return;
      const m = toks[i].mask, inside = w => w.x + w.w / 2 > m.x && w.x + w.w / 2 < m.x + m.w && w.y + w.h / 2 > m.y && w.y + w.h / 2 < m.y + m.h;
      const hidden = w => active.some(o => o !== m && o.text !== '(table column)' && w.x + w.w / 2 > o.x && w.x + w.w / 2 < o.x + o.w && w.y + w.h / 2 > o.y && w.y + w.h / 2 < o.y + o.h);
      p.holes = S.words.filter(w => !w.ghost && w.conf >= 80 && inside(w) && !hidden(w) && !/\d/.test(w.text) && !classify(w.text))
        .map(w => ({ x: w.x * k, y: w.y * k, w: w.w * k, h: w.h * k }))
        // and boxes left as they are (an axis's 0, a chart shape) stay so inside the column too
        .concat(map.filter(q => q.keep && inside({ x: q.x / k, y: q.y / k, w: q.w / k, h: q.h / k })).map(q => ({ x: q.x, y: q.y, w: q.w, h: q.h })));
    });
    // chart shapes the reader took for text stay as they are (judged on the reading copy, where the words were measured)
    const im = S.img.getContext('2d').getImageData(0, 0, S.img.width, S.img.height).data;
    const hs = S.words.map(w => w.h).sort((a, b) => a - b), medH = hs[Math.floor(hs.length / 2)] || 12;
    map.forEach((p, i) => {
      const m = toks[i].mask;
      // text the detector found (but could not read) is text: never left as it is
      if (!m.text || m.text === '(table column)' || m.type === 'Unread text' || m.src === 'manual') return;   // nor a box drawn by hand
      const inside = S.words.filter(w => w.x + w.w / 2 > m.x && w.x + w.w / 2 < m.x + m.w && w.y + w.h / 2 > m.y && w.y + w.h / 2 < m.y + m.h);
      const minConf = inside.length ? Math.min(...inside.map(w => w.conf == null ? 100 : w.conf)) : 0;
      if (VSInpaint.looksLikeShape(im, S.img.width, S.img.height, m, medH, minConf, m.text)) Object.assign(p, { keep: true, synthetic: '' });
    });
    const blurs = S.blurs.concat(codes.map(c => ({ x: c.x, y: c.y, w: c.w, h: c.h, code: true }))).map(b => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k, code: !!b.code }));
    const r = seededRandom(S.seed), res = VSInpaint.patch(full, map, { blurs, slantText: n => VSSynth.word(n > 9 ? 'Aaaaa ' + 'A' + 'a'.repeat(n - 7) : 'A' + 'a'.repeat(n - 1), r) });
    S.fid = { canvas: res.canvas, patches: res.patches };
    showInPlace();
  }
  const KIND_NAMES = { date: 'Date (moved by the same made-up months as every date here)', number: 'Number or amount', client: 'Client name', person: 'Person', email: 'Email address', id: 'ID or code', text: 'Label', unread: 'Text that could not be read (a made-up label, or cleared)' };
  // What a hotspot tells: the synthetic value and why it is there. Never the hidden text.
  function describePatch(p) {
    if (p.code) return ['QR code hidden', 'It was blurred over whole, so it cannot be scanned.', 'Made on this device'];
    if (p.kind === 'blur') return ['Blurred by you', 'This area was blurred on purpose, so the shape of its chart cannot be read.', 'Made on this device'];
    if (p.same) return ['Left as it was', 'A value that stays the same on the made-up scale (an axis starts at 0 in both).'];
    if (p.keep) return ['Left as it was', 'The reader took this part of a chart for text; it is not text, so it was not changed.'];
    const lines = [p.synthetic ? p.synthetic : 'Cleared', KIND_NAMES[p.kind] || 'Replaced text'];
    if (p.context) lines.push('Beside: ' + p.context);
    lines.push('Synthetic, made on this device');
    return lines;
  }
  function showInPlace() {
    show('s-replica');
    const f = S.fid, kept = f.patches.filter(p => p.keep).length, nBlur = f.patches.filter(p => p.kind === 'blur').length;
    VSInpaint.mount($('replica'), f.canvas, f.patches, { label: 'The screenshot with every sensitive text replaced by synthetic text', describe: describePatch });
    $('replica').classList.toggle('ip-outline', $('opt-outline').checked);
    const n = f.patches.length - kept - nBlur;
    $('fid-summary').textContent = `${n} ${n === 1 ? 'box' : 'boxes'} replaced in place` +
      ' on this device' + (nBlur ? `, ${nBlur} ${nBlur === 1 ? 'chart' : 'charts'} blurred` : '') +
      (kept ? `; ${kept} chart ${kept === 1 ? 'shape' : 'shapes'} the reader took for text left as ${kept === 1 ? 'it was' : 'they were'}` : '') +
      '. Everything else is the original picture. Hover or tab to a replaced value to see what it stands for.';
    $('export-note').textContent = '';
  }
  $('opt-outline').onchange = () => $('replica').classList.toggle('ip-outline', $('opt-outline').checked);
  $('btn-regen').onclick = () => { S.seed = 1000 + Math.floor(Math.random() * 9000); buildInPlace(); };
  function startOver() { reviewSeq++; S.img = null; S.fid = null; S.masks = []; S.words = []; S.flags = []; S.setAside = []; S.payload = null; show('s-drop'); }
  $('btn-restart').onclick = startOver;
  // The replica as a picture, with a strip below it (hiding nothing) that says the text is synthetic.
  function replicaImage() {
    const src = S.fid.canvas, strip = footerHeight(1), c = document.createElement('canvas');
    c.width = src.width; c.height = src.height + strip;
    const x = c.getContext('2d'); x.drawImage(src, 0, 0);
    x.fillStyle = '#20262e'; x.fillRect(0, src.height, c.width, strip);
    const fs = Math.round(strip * 0.42); x.textBaseline = 'middle'; x.textAlign = 'left';
    x.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`; x.fillStyle = '#ffffff';
    const lead = 'Synthetic data';
    x.fillText(lead, fs, src.height + strip / 2);
    x.font = `400 ${fs}px system-ui, -apple-system, "Segoe UI", sans-serif`; x.fillStyle = '#c9d1da';
    x.fillText('  ·  values, names and labels in this image are made up, never the real ones  ·  VaultSnip', fs + x.measureText(lead).width, src.height + strip / 2);
    return c;
  }
  const replicaName = () => (S.sample ? 'sample' : (S.fileBase || 'screenshot')) + '-replica-synthetic.png';
  $('btn-dl-replica').onclick = async () => { saveFile(await pngOf(replicaImage()), replicaName()); $('export-note').textContent = 'Downloaded. The picture is the original with every sensitive text replaced; a strip below says so.'; };
  $('btn-copy-replica').onclick = async () => {
    try { await copyPng(pngOf(replicaImage())); $('export-note').textContent = 'Copied. Paste it into a chat, a ticket or a slide.'; }
    catch (e) { saveFile(await pngOf(replicaImage()), replicaName()); $('export-note').textContent = 'This browser cannot copy images, so the picture was downloaded instead.'; }
  };

  // The masked image as the benchmarks read it (tools/synth-bench/review.mjs): solid boxes, the words that stay readable,
  // and the active masks. Used by the masking benchmark only.
  function layoutInput() {
    const c = maskedCanvas(1, '#787c82'), im = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const on = S.masks.filter(m => m.on);
    const inMask = w => on.some(m => w.x + w.w / 2 >= m.x && w.x + w.w / 2 <= m.x + m.w && w.y + w.h / 2 >= m.y && w.y + w.h / 2 <= m.y + m.h);
    const words = S.words.filter(w => !w.ghost).map(w => { const kept = !inMask(w); return { text: kept ? w.text : '', x: w.x, y: w.y, w: w.w, h: w.h, kept }; });
    return { image: { data: im.data, width: im.width, height: im.height, channels: 4 }, words, masks: on.map(m => ({ x: m.x, y: m.y, w: m.w, h: m.h })) };
  }

  /* ---------------- extension snip + crop ---------------- */
  const cc = $('crop-canvas'); let cropImg = null, sel = null;
  function drawCrop() {
    const x = cc.getContext('2d'); x.drawImage(cropImg, 0, 0);
    if (sel) { x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, 0, cc.width, cc.height); const r = norm(sel); x.drawImage(cropImg, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h); x.strokeStyle = '#43b8a5'; x.lineWidth = 3; x.strokeRect(r.x, r.y, r.w, r.h); }
  }
  const norm = s => ({ x: Math.min(s.x0, s.x1), y: Math.min(s.y0, s.y1), w: Math.abs(s.x1 - s.x0), h: Math.abs(s.y1 - s.y0) });
  function cpt(e) { const r = cc.getBoundingClientRect(); return { x: (e.clientX - r.left) * cc.width / r.width, y: (e.clientY - r.top) * cc.height / r.height }; }
  let cdrag = false;
  const cropButton = () => { const r = norm(sel || { x0: 0, y0: 0, x1: 0, y1: 0 }); $('crop-use').disabled = !(r.w > 20 && r.h > 20); };
  cc.addEventListener('pointerdown', e => { const p = cpt(e); sel = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; cdrag = true; try { cc.setPointerCapture(e.pointerId); } catch {} });
  // the button follows the box while it is drawn, not only on pointerup: some webviews (WebView2 on Windows) end a
  // drag with pointercancel instead, and the box would otherwise stay on screen with the button stuck disabled
  cc.addEventListener('pointermove', e => { if (!cdrag) return; const p = cpt(e); sel.x1 = p.x; sel.y1 = p.y; drawCrop(); cropButton(); });
  cc.addEventListener('pointerup', () => { cdrag = false; cropButton(); });
  cc.addEventListener('pointercancel', () => { cdrag = false; cropButton(); });
  $('crop-all').onclick = () => startReview(cropImg);
  $('crop-use').onclick = () => { const r = norm(sel); const c = document.createElement('canvas'); c.width = Math.round(r.w); c.height = Math.round(r.h); c.getContext('2d').drawImage(cropImg, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h); startReview(c); };
  async function startCrop(dataUrl) {
    cropImg = await loadImage(dataUrl); sel = null;
    cc.width = cropImg.width; cc.height = cropImg.height; drawCrop(); $('crop-use').disabled = true; show('s-crop');
  }
  if (isExt && location.hash === '#snip') {
    chrome.runtime.sendMessage({ type: 'dsc-get-snip' }, resp => { if (resp && resp.dataUrl) startCrop(resp.dataUrl); });
  }
  if (isDesktop) {
    const T = window.__TAURI__;
    // the hotkey or the tray: the shell took a screenshot; open the crop screen on it
    T.event.listen('snip', e => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); reviewSeq++; startOver(); startCrop(e.payload); });
    T.event.listen('snip-error', e => { show('s-drop'); dropError('The screen could not be captured: ' + e.payload); });
    // the start screen says how to snip, and offers a button for it
    const hint = $('desktop-hint'), btn = $('btn-desktop-snip');
    if (hint) { T.core.invoke('hotkey_label').then(k => { hint.hidden = false; hint.querySelector('kbd').textContent = k; }); }
    if (btn) { btn.hidden = false; btn.onclick = () => T.core.invoke('snip_now'); }
  }

  // The second visit is instant and works offline: a service worker (sw.js) keeps this site's own files (the page, the
  // reader and its language file, the on-device models) in the browser's cache. Same site only; it fetches nothing the
  // page itself would not. Not in the extension (its files are already local) and not over plain http.
  if ('serviceWorker' in navigator && !isExt && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

  // Reloading or closing the page loses the picture, and nothing of it is stored: ask first while one is open.
  window.addEventListener('beforeunload', e => { if (!isDesktop && S.img && $('s-drop').hidden) { e.preventDefault(); e.returnValue = ''; } });

  // expose for tests
  window.__DSC = S;
  S.test = { totalLinks, wholeWord, lettersSafe, drawnMark, pixelsOf, splitAtColumns, joinSlanted, joinEmails, indexColumns, sessionKey, readersStarted: () => slots.filter(sl => sl.p).length, prewarm, textSizeFactor, fitScale, detectCharts, blurAllCharts, makeZip, crc32, runBatch, openPdf, detectFingerprint, lookAgain, tinyAreas, hideUncertain, receiptFacts, buildInPlace, replicaImage, describePatch, fakeValue, maskedCanvas, axisFactors, classify, countLabels, updateGate, plausible, columnFill, ocr: ocrPass, prep, findComments, commentType, scrubQuote, buildMasks, contextMasks, scoreContext, layoutInput, detectRegions, unreadMasks };
})();
