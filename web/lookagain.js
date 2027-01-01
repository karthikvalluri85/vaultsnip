/* VaultSnip: what the check cannot judge, so it asks.
   The check finds text that is not on the safe list. Three things are readable without being that, and pass it:
     - a QR code, which is no text at all, yet can hold a name, an account or a link;
     - a year-like number (1900 to 2099) that is a value: a headcount of 2048, a year of birth;
     - a name made of safe words ("Target", "Best Buy"), in a column that says it lists customers or owners.
   This file finds them on the device, from the words the reader already read and the picture's own pixels, and hands
   them over as findings to review. It never masks, sends or stores anything: the user decides.
   Used by web/app.js (verify). No dependencies. */
(function (global) {
  'use strict';

  const clean = t => String(t || '').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLowerCase();
  const YEARLIKE = /^(19|20)\d{2}$/;
  const isYear = t => YEARLIKE.test(clean(t));
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
  const union = list => {
    const x = Math.min(...list.map(b => b.x)), y = Math.min(...list.map(b => b.y));
    return { x, y, w: Math.max(...list.map(b => b.x + b.w)) - x, h: Math.max(...list.map(b => b.y + b.h)) - y };
  };

  /* ---------- cells and columns, from the words on the page ---------- */

  // Words on one line with no more than a space between them are one cell ("Best Buy"); a wider gap starts the next.
  function cells(words) {
    const ws = words.filter(w => !w.ghost && w.w > 0 && w.h > 0 && clean(w.text) && w.h < w.w * 4).sort((a, b) => a.x - b.x);
    const textH = median(ws.map(w => w.h)) || 12, lines = [];
    ws.slice().sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2)).forEach(w => {
      const cy = w.y + w.h / 2, l = lines.find(k => Math.abs(k.cy - cy) < 0.5 * Math.min(k.h, w.h) + 1);
      if (l) { l.words.push(w); l.cy += (cy - l.cy) / l.words.length; l.h = Math.max(l.h, w.h); } else lines.push({ cy, h: w.h, words: [w] });
    });
    const out = [];
    lines.forEach((l, line) => {
      let cur = null;
      l.words.sort((a, b) => a.x - b.x).forEach(w => {
        const gap = cur ? w.x - (cur.x + cur.w) : Infinity;
        if (gap <= Math.max(w.h, cur ? cur.h : 0, textH * 0.8) * 0.75) { cur.words.push(w); Object.assign(cur, union([cur, w])); }
        else { cur = { x: w.x, y: w.y, w: w.w, h: w.h, words: [w], line }; out.push(cur); }
      });
    });
    out.textH = textH;
    out.perLine = out.reduce((m, c) => m.set(c.line, (m.get(c.line) || 0) + 1), new Map());
    return out;
  }
  const text = c => c.words.map(w => clean(w.text)).filter(Boolean).join(' ');
  const aligned = (a, b) => {
    const tol = Math.max(4, Math.min(a.h, b.h) * 0.7);
    return Math.abs(a.x - b.x) <= tol || Math.abs(a.x + a.w - b.x - b.w) <= tol || Math.abs(a.x + a.w / 2 - b.x - b.w / 2) <= tol;
  };
  // The cells under a header, row after row at a steady step, in rows that hold other cells too: a table, not a menu.
  function below(head, all) {
    // a line's height depends on its letters ("Owner" against "Jordan"), so sizes are judged by the page's own as well
    const h = Math.max(head.h, all.textH * 0.9);
    const col = all.filter(c => c !== head && c.y >= head.y + head.h * 0.8 && aligned(head, c) && c.h < h * 2.2 && c.h > h * 0.45 && all.perLine.get(c.line) > 1)
      .sort((a, b) => a.y - b.y);
    const rows = [];
    let step = 0;
    for (const c of col) {
      const last = rows[rows.length - 1] || head, gap = c.y + c.h / 2 - (last.y + last.h / 2);
      if (gap < last.h * 0.6) continue;                                  // the same row
      // one unread row may sit between two (twice the step); any other longer gap, or a sentence, is the end of the table
      const even = !step || gap <= step * 1.4 || Math.abs(gap - 2 * step) <= step * 0.12;
      if ((rows.length ? !even : gap > h * 4.5) || c.words.length > 6) break;
      if (rows.length) step = step ? Math.min(step, gap) : gap;
      if (rows.length === 1 && gap > h * 5) { step = 0; break; }
      rows.push(c);
    }
    return rows;
  }

  /* ---------- names made of safe words ---------- */

  const WHO = 'customer|client|account|company|organisation|organization|vendor|supplier|partner|distributor|reseller|dealer|retailer|merchant|competitor|advertiser|publisher|sponsor|subscriber|member|'
    + 'owner|manager|employee|rep|salesperson|seller|agent|assignee|approver|reviewer|contact|person|name|user|patient|student|doctor|physician|author|buyer|lead|brand|store|site';
  const PERSON = 'owner|manager|rep|executive|exec|contact|lead|agent|holder|assignee';
  // "Customer", "Client Name", "Account Owner", "Assigned To", "Customers"; not "Customer Segment" or "Account Status"
  const NAME_HEAD = new RegExp(`^(?:(?:${WHO})s?|(?:\\p{L}+ )?(?:full |first |last |legal |display )?name|(?:${WHO}) (?:${PERSON})|(?:sales|regional|project|product|store|team|branch|area) (?:${PERSON})|(?:assigned to|managed by|owned by|created by|approved by|sold to|ship to|bill to|prepared by|submitted by|requested by))$`, 'u');
  // names of things rather than of who: a "Product Name" or "Column Name" column is not what this asks about
  const NOT_WHO = /^(product|item|category|metric|measure|column|table|file|sheet|report|page|region|country|state|city|department|channel|segment|event|feature|kpi|month|day|status|stage|type|plan|test|variant|model) name$/;
  // what such a column holds besides names
  const NOT_NAME = new Set(('all none total totals grand subtotal sub overall other others unknown unassigned n/a na blank null yes no active inactive open closed pending new existing average avg sum count '
    + 'web mobile desktop email phone direct organic paid online offline retail wholesale enterprise').split(' '));

  // words that join or end a name: left between hidden ones ("… and …", "… Group") they give nothing away
  const JOIN = new Set('and of the for in at by de & group partners services solutions international global'.split(' '));

  /* safe(word) says whether the app would keep the word; words it masks, or that the user marked safe, are not asked about. */
  function nameColumns(words, safe) {
    const all = cells(words), out = [];
    all.forEach(head => {
      const t = text(head);
      if (!NAME_HEAD.test(t) || NOT_WHO.test(t) || all.perLine.get(head.line) < 2) return;
      const rows = below(head, all);
      if (rows.length < 2) return;
      const parts = [], shown = [];
      rows.forEach(c => {
        const ws = c.words.filter(w => /\p{L}{2}/u.test(w.text));
        if (!ws.length || ws.every(w => NOT_NAME.has(clean(w.text)))) return;
        const kept = ws.filter(safe);
        if (!kept.length || (kept.length < ws.length && kept.every(w => JOIN.has(clean(w.text))))) return;
        // a run of kept words is one box, so "Best Buy" is covered whole; a masked word between two splits them
        let run = [];
        const flush = () => { if (run.length) { parts.push(union(run)); shown.push(run.map(w => w.text.trim()).join(' ')); run = []; } };
        c.words.forEach(w => { if (kept.includes(w)) run.push(w); else flush(); });
        flush();
      });
      if (parts.length) out.push({ kind: 'name', head: head.words.map(w => w.text.trim()).join(' '), parts, shown });
    });
    return out;
  }

  /* ---------- year-like numbers that are values ---------- */

  const PERIOD = /\b(years?|yr|fy|fiscal|period|dates?|months?|quarters?|season|vintage|edition|calendar)\b/;
  const PERSONAL = /\b(birth|born|dob|yob)\b/;
  const plain = t => { const c = clean(t); return /^\d[\d,]*(\.\d+)?$/.test(c) ? parseFloat(c.replace(/,/g, '')) : NaN; };
  // years listed as labels: in order, one step at a time (or all the same step), repeats allowed
  function yearList(v) {
    const d = v.slice(1).map((x, i) => x - v[i]);
    const one = s => d.every(x => x === 0 || x === s);
    return one(1) || one(-1) || (d.length > 1 && d.every(x => x === d[0]) && Math.abs(d[0]) <= 10);
  }
  function yearValues(words, now) {
    const all = cells(words), year = now || new Date().getFullYear(), out = [], used = new Set();
    const likely = v => v >= year - 30 && v <= year + 15;
    const single = c => c.words.length === 1, yearCell = c => single(c) && isYear(c.words[0].text), numCell = c => single(c) && Number.isFinite(plain(c.words[0].text));
    const add = (list, head) => {
      const fresh = list.filter(c => !used.has(c)); if (!fresh.length) return;
      fresh.forEach(c => used.add(c));
      out.push({ kind: 'year', head: head ? head.words.map(w => w.text.trim()).join(' ') : '', parts: fresh.map(c => union(c.words)), shown: fresh.map(c => clean(c.words[0].text)) });
    };
    // in a column: under a header that names a period they are years; under any other they are values, unless they run in
    // order like a list of years
    all.forEach(head => {
      if (numCell(head) || all.perLine.get(head.line) < 2) return;
      const t = text(head), rows = below(head, all), years = rows.filter(yearCell);
      if (!years.length || rows.filter(numCell).length < 2) return;
      const vals = years.map(c => +clean(c.words[0].text));
      if (PERSONAL.test(t)) return add(years, head);
      if (PERIOD.test(t)) { if (!vals.every(likely)) add(years, head); return; }
      const values = rows.some(c => numCell(c) && !yearCell(c));
      if (values || (years.length > 1 && !yearList(vals))) add(years, head);
    });
    // along a row: three or more side by side and out of order are values, not column headings
    const byLine = new Map();
    all.filter(yearCell).forEach(c => byLine.set(c.line, (byLine.get(c.line) || []).concat(c)));
    byLine.forEach(line => { if (line.length >= 3 && !yearList(line.sort((a, b) => a.x - b.x).map(c => +clean(c.words[0].text)))) add(line, null); });
    // standing alone and large: the figure on a KPI card. A plausible year beside or under a word for a period is a year.
    all.filter(c => yearCell(c) && c.h >= all.textH * 1.6).forEach(c => {
      const near = all.filter(o => o !== c && Math.abs(o.y + o.h / 2 - c.y - c.h / 2) < c.h * 2.5 && o.x < c.x + c.w + c.h && o.x + o.w > c.x - c.h * 1.5);
      if (near.some(o => PERIOD.test(text(o))) && likely(+clean(c.words[0].text))) return;
      if (near.some(o => o.line === c.line && o.h > c.h * 0.7)) return;   // part of a heading ("Results 2026")
      add([c], null);
    });
    return out;
  }

  /* ---------- QR codes ---------- */

  // A QR code carries three square targets, in three of its corners: dark, light, dark, light, dark in the proportions
  // 1:1:3:1:1 along any line through the middle. Three of them of one size at a right angle, with a busy mix of dark and
  // light between, is a QR code; no reading of its contents is needed (or done). Light codes on dark are found too.
  function qrCodes(img) {
    const W = img.width, H = img.height, d = img.data, n = W * H;
    const g = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) g[i] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
    // dark or light against the middle of the range around the pixel, so a code on a coloured card is judged by its card
    const B = 48, bw = Math.ceil(W / B), bh = Math.ceil(H / B), lo = new Uint8Array(bw * bh).fill(255), hi = new Uint8Array(bw * bh);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = ((y / B) | 0) * bw + ((x / B) | 0), v = g[y * W + x]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    const thr = new Int16Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let a = 255, b = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(bh - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(bw - 1, x + 1); i++) { const k = j * bw + i; if (lo[k] < a) a = lo[k]; if (hi[k] > b) b = hi[k]; }
      thr[y * bw + x] = b - a < 50 ? -1 : (a + b) >> 1;   // flat: nothing to read here
    }
    const bit = new Uint8Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) bit[y * W + x] = g[y * W + x] < thr[((y / B) | 0) * bw + ((x / B) | 0)] ? 1 : 0;

    const ratio = r => {
      const m = (r[0] + r[1] + r[2] + r[3] + r[4]) / 7;
      if (m < 1.2) return 0;
      const t = Math.max(0.5 * m, 0.9);
      return Math.abs(r[0] - m) <= t && Math.abs(r[1] - m) <= t && Math.abs(r[2] - 3 * m) <= 1.5 * t && Math.abs(r[3] - m) <= t && Math.abs(r[4] - m) <= t ? m : 0;
    };
    // the five runs along a line through (x, y), which must be in the middle one
    const across = (x, y, dx, dy, ink, max) => {
      const at = k => { const X = x + dx * k, Y = y + dy * k; return X < 0 || Y < 0 || X >= W || Y >= H ? -1 : bit[Y * W + X]; };
      if (at(0) !== ink) return null;
      const r = [0, 0, 0, 0, 0];
      let k = 0;
      while (at(k) === ink && r[2] <= max * 5) { r[2]++; k++; }
      while (at(k) === 1 - ink && r[3] <= max * 3) { r[3]++; k++; }
      while (at(k) === ink && r[4] <= max * 3) { r[4]++; k++; }
      let j = -1, back = 0;
      while (at(j) === ink && back <= max * 5) { back++; j--; }
      while (at(j) === 1 - ink && r[1] <= max * 3) { r[1]++; j--; }
      while (at(j) === ink && r[0] <= max * 3) { r[0]++; j--; }
      const fwd = r[2]; r[2] += back;
      return { m: ratio(r), mid: (fwd - 1 - back) / 2 };
    };
    const found = [];
    for (const ink of [1, 0]) {
      const spots = [];
      for (let y = 0; y < H; y++) {
        let x = 0;
        const row = y * W, runs = [];   // [start, length, value]
        while (x < W) { const v = bit[row + x], s = x; while (x < W && bit[row + x] === v) x++; runs.push([s, x - s, v]); }
        for (let i = 0; i + 4 < runs.length; i++) {
          if (runs[i][2] !== ink) continue;
          const m = ratio([runs[i][1], runs[i + 1][1], runs[i + 2][1], runs[i + 3][1], runs[i + 4][1]]);
          if (!m) continue;
          const cx = Math.round(runs[i + 2][0] + runs[i + 2][1] / 2 - 0.5), v = across(cx, y, 0, 1, ink, m);
          if (!v || !v.m || v.m / m > 1.6 || m / v.m > 1.6) continue;
          const cy = Math.round(y + v.mid), h = across(cx, cy, 1, 0, ink, m);
          if (!h || !h.m) continue;
          const s = spots.find(q => Math.abs(q.x - cx) < q.m * 2 && Math.abs(q.y - cy) < q.m * 2);
          if (s) { s.n++; s.x += (cx - s.x) / s.n; s.y += (cy - s.y) / s.n; s.m += (m - s.m) / s.n; } else if (spots.length < 400) spots.push({ x: cx, y: cy, m, n: 1 });
        }
      }
      const good = spots.filter(s => s.n >= 2);
      for (const a of good) for (let i = 0; i < good.length; i++) for (let j = i + 1; j < good.length; j++) {
        const b = good[i], c = good[j];
        if (b === a || c === a) continue;
        const m = (a.m + b.m + c.m) / 3;
        if (Math.max(a.m, b.m, c.m) > 1.5 * Math.min(a.m, b.m, c.m)) continue;
        const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - a.x, vy = c.y - a.y, lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
        if (Math.max(lu, lv) > 1.2 * Math.min(lu, lv) || lu < 11 * m || lu > 200 * m || Math.abs(ux * vx + uy * vy) > 0.15 * lu * lv) continue;
        // each target drawn to its pattern, module by module along the code's own directions (corners may be rounded off)
        const target = s => { let hit = 0;
          for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
            const X = Math.round(s.x + (ux * i / lu + vx * j / lv) * m), Y = Math.round(s.y + (uy * i / lu + vy * j / lv) * m), r = Math.max(Math.abs(i), Math.abs(j));
            if (X >= 0 && Y >= 0 && X < W && Y < H && bit[Y * W + X] === (r === 2 ? 1 - ink : ink)) hit++;
          }
          return hit >= (m < 2.6 ? 37 : 41); };   // tiny modules are smudged by scaling
        if (!target(a) || !target(b) || !target(c)) continue;
        // busy inside: sampled across the square between the targets, a fair share of both, changing often
        let dark = 0, turns = 0, count = 0;
        const N = 24;
        for (let p = 1; p < N; p++) { let prev = -1; for (let q = 1; q < N; q++) {
          const X = Math.round(a.x + ux * p / N + vx * q / N), Y = Math.round(a.y + uy * p / N + vy * q / N), v = X < 0 || Y < 0 || X >= W || Y >= H ? 0 : bit[Y * W + X];
          dark += v; count++; if (prev >= 0 && v !== prev) turns++; prev = v;
        } }
        if (dark < count * 0.22 || dark > count * 0.78 || turns < count * 0.2) continue;
        // the outer corners: each target's middle is 3.5 modules in from the edge; a little quiet zone beyond
        const e = 4.5 * m, px = [a.x, b.x, c.x, b.x + vx], py = [a.y, b.y, c.y, b.y + vy];
        const spread = e * (Math.abs(ux) + Math.abs(uy)) / lu;
        const x0 = Math.max(0, Math.min(...px) - spread), y0 = Math.max(0, Math.min(...py) - spread);
        const box = { x: x0, y: y0, w: Math.min(W, Math.max(...px) + spread) - x0, h: Math.min(H, Math.max(...py) + spread) - y0 };
        if (!found.some(f => Math.abs(f.x + f.w / 2 - box.x - box.w / 2) < f.w / 2 && Math.abs(f.y + f.h / 2 - box.y - box.h / 2) < f.h / 2)) found.push(box);
      }
    }
    return found;
  }

  global.VSLook = { cells, nameColumns, yearValues, qrCodes };
})(typeof window !== 'undefined' ? window : globalThis);
