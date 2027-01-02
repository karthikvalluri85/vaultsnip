(function() {
	// src/shared/allowlist.ts
	/**
	* The built-in allowlist from web/app.js (ALLOW), for code outside the app page: the canvas redactor (Feature 3)
	* masks with it (src/shared/classify.ts). tests/unit/canvas-ocr.test.ts fails if this copy and web/app.js drift apart.
	*/
	var ALLOW_WORDS = `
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
`.split(/\s+/).filter(Boolean);
	// src/shared/classify.ts
	/**
	* TypeScript port of classify() in web/app.js, used by the extension's chart blur (src/background/offscreen-ocr.ts).
	* Same order of checks, same results: tests/unit/classify.test.ts checks it against web/app.js on a fuzzed corpus.
	*/
	var DEFAULT_ALLOW = new Set(ALLOW_WORDS);
	function classify(text, p = {}) {
		const allow = p.allow ?? DEFAULT_ALLOW;
		const raw = text.trim();
		const clean = raw.replace(/^[^\p{L}\p{N}_€$£¥₹%#@]+|[^\p{L}\p{N}_€$£¥₹%]+$/gu, "");
		if (!clean) return null;
		const low = clean.toLowerCase();
		if ((p.clientNames ?? []).some((n) => n && (low.includes(n) || n.split(/\s+/).includes(low)))) return "Client name";
		if (/\w@\w/.test(raw) || /@/.test(raw) && /\./.test(raw)) return "Email";
		if (/^(19|20)\d{2}$/.test(clean) || /^(q[1-4]|h[12]|fy\d{2,4}|w\d{1,2}|p\d{1,2})$/i.test(clean)) return null;
		if (/^[lrtpn]\d{1,3}[dwmqy]$/i.test(clean) || /^q[1-4][-–]q[1-4]$/i.test(clean) || /^fy\d{2}[-–/]\d{2}$/i.test(clean) || /^(19|20)\d{2}[-–/]((19|20)?\d{2})$/.test(clean) || /^#\d{1,2}$/.test(clean)) return null;
		if (/[A-Za-z]{2,}[-_]?\d{3,}|\d{3,}[-_][A-Za-z]/.test(clean)) return "Identifier";
		if (!/[\p{L}\p{N}]/u.test(clean)) return null;
		if (/[\d€$£¥₹%]/.test(clean)) return "Number or money";
		if (clean.length <= 1) return null;
		if (allow.has(low)) return null;
		const parts = low.replace(/’/g, "'").split(/[-/&']/).filter(Boolean);
		if (parts.length > 1 && parts.some((x) => x.length > 1) && parts.every((x) => x.length <= 1 || allow.has(x))) return null;
		return "Text not on allowlist";
	}
	// src/content/canvas-ocr.ts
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
	var toCss = (b, m) => {
		const ky = m.scaleY ?? m.scale;
		return {
			x: b.x * m.scale + m.offX,
			y: b.y * ky + m.offY,
			w: b.w * m.scale,
			h: b.h * ky
		};
	};
	/**
	* The part of a canvas (CSS rect in the viewport) visible in a tab screenshot, in screenshot pixels,
	* and how those pixels map back onto the canvas. `ratio` = screenshot width / viewport width (zoom × DPR).
	*/
	function cropForCanvas(rect, viewport, ratio) {
		const x0 = Math.max(0, rect.x), y0 = Math.max(0, rect.y);
		const x1 = Math.min(viewport.w, rect.x + rect.w), y1 = Math.min(viewport.h, rect.y + rect.h);
		if (x1 - x0 < 8 || y1 - y0 < 8) return null;
		const crop = {
			x: Math.floor(x0 * ratio),
			y: Math.floor(y0 * ratio),
			w: Math.ceil((x1 - x0) * ratio),
			h: Math.ceil((y1 - y0) * ratio)
		};
		return {
			crop,
			map: {
				scale: 1 / ratio,
				offX: crop.x / ratio - rect.x,
				offY: crop.y / ratio - rect.y
			}
		};
	}
	/** Boxes whose centre is not already inside a mask: what a re-check found that the first pass missed. */
	function uncovered(found, masks) {
		return found.filter((f) => {
			const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
			return !masks.some((m) => cx >= m.x && cx <= m.x + m.w && cy >= m.y && cy <= m.y + m.h);
		});
	}
	/**
	* Where two thumbnails (RGBA, size × size) differ, as a fraction of the canvas box with one cell of margin; null when
	* nothing changed. Any pixel that moved by more than `threshold` in a channel counts, so one new label in an empty part
	* of a chart is found (an average over the whole chart would hide it).
	*/
	function changedBox(a, b, size = 64, threshold = 24) {
		if (a.length !== b.length || a.length !== size * size * 4) return {
			x: 0,
			y: 0,
			w: 1,
			h: 1
		};
		let x0 = size, y0 = size, x1 = -1, y1 = -1;
		for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > threshold || Math.abs(a[i + 1] - b[i + 1]) > threshold || Math.abs(a[i + 2] - b[i + 2]) > threshold || Math.abs(a[i + 3] - b[i + 3]) > threshold) {
			const px = i / 4 % size, py = Math.floor(i / 4 / size);
			if (px < x0) x0 = px;
			if (px > x1) x1 = px;
			if (py < y0) y0 = py;
			if (py > y1) y1 = py;
		}
		if (x1 < 0) return null;
		x0 = Math.max(0, x0 - 1);
		y0 = Math.max(0, y0 - 1);
		x1 = Math.min(size - 1, x1 + 1);
		y1 = Math.min(size - 1, y1 + 1);
		return {
			x: x0 / size,
			y: y0 / size,
			w: (x1 - x0 + 1) / size,
			h: (y1 - y0 + 1) / size
		};
	}
	var meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
	/** What is left of some boxes once `hole` is taken out of them. Slivers thinner than `min` are dropped. */
	function subtract(boxes, hole, min = 0) {
		return boxes.flatMap((b) => {
			const x0 = Math.max(b.x, hole.x), y0 = Math.max(b.y, hole.y), x1 = Math.min(b.x + b.w, hole.x + hole.w), y1 = Math.min(b.y + b.h, hole.y + hole.h);
			if (x1 <= x0 || y1 <= y0) return [b];
			return [
				{
					x: b.x,
					y: b.y,
					w: b.w,
					h: y0 - b.y
				},
				{
					x: b.x,
					y: y1,
					w: b.w,
					h: b.y + b.h - y1
				},
				{
					x: b.x,
					y: y0,
					w: x0 - b.x,
					h: y1 - y0
				},
				{
					x: x1,
					y: y0,
					w: b.x + b.w - x1,
					h: y1 - y0
				}
			].filter((p) => p.w > min && p.h > min);
		});
	}
	/**
	* The part of a chart a screenshot can vouch for, relative to the chart: what is visible (`clip`), less a margin along
	* every edge where scrolling would show more of it, since a word cut in two there is not read. `reach`: as much of the
	* chart as scrolling can show. null when nothing is left.
	*/
	function readPart(rect, clip, reach = rect, marginX = 160, marginY = 32) {
		const x0 = clip.x + (clip.x > reach.x + .5 ? marginX : 0), x1 = clip.x + clip.w - (clip.x + clip.w < reach.x + reach.w - .5 ? marginX : 0);
		const y0 = clip.y + (clip.y > reach.y + .5 ? marginY : 0), y1 = clip.y + clip.h - (clip.y + clip.h < reach.y + reach.h - .5 ? marginY : 0);
		return x1 - x0 < 1 || y1 - y0 < 1 ? null : {
			x: x0 - rect.x,
			y: y0 - rect.y,
			w: x1 - x0,
			h: y1 - y0
		};
	}
	/** Whether reading `part` shows something worth a reading: a whole hidden piece, or a good stretch of one. */
	function worthReading(hidden, part, stretch = 24) {
		return hidden.some((b) => {
			const w = Math.min(b.x + b.w, part.x + part.w) - Math.max(b.x, part.x), h = Math.min(b.y + b.h, part.y + part.h) - Math.max(b.y, part.y);
			return w > 0 && h > 0 && w >= Math.min(stretch, b.w - 1) && h >= Math.min(stretch, b.h - 1);
		});
	}
	var KEY = "__vaultsnipCanvas";
	var MIN_W = 40;
	var MIN_H = 20;
	/** What can show a chart. Pictures and SVG drawings without text are also used for icons, so those count from this size. */
	var KINDS = "canvas,svg,img,iframe,frame,object,embed";
	var PICTURE_W = 120;
	var PICTURE_H = 60;
	var WATCH_MS = 300;
	var TAB_WATCH_MS = 1e3;
	var SHOT_GAP_MS = 550;
	var TAB_SIG = 128;
	var WHOLE = {
		x: 0,
		y: 0,
		w: 1,
		h: 1
	};
	var send = (msg) => chrome.runtime.sendMessage(msg);
	function allCharts(root, out = [], visit = () => {}) {
		visit(root);
		root.querySelectorAll(KINDS).forEach((c) => out.push(c));
		if (root instanceof Element && root.shadowRoot) allCharts(root.shadowRoot, out, visit);
		root.querySelectorAll("*").forEach((el) => {
			if (el.shadowRoot) allCharts(el.shadowRoot, out, visit);
		});
		return out;
	}
	var isCanvas = (c) => c instanceof HTMLCanvasElement;
	/** A page inside the page: what happens in it is not announced, and it can scroll without this page knowing. */
	var isFrame = (c) => /^(iframe|frame|object|embed)$/.test(c.localName);
	/** A chart's box in the viewport. An SVG told to show what overflows it is as large as what it draws. */
	function boxOf(c) {
		const r = c.getBoundingClientRect();
		let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
		if (c instanceof SVGSVGElement && getComputedStyle(c).overflow === "visible") for (const k of c.children) {
			const b = k.getBoundingClientRect();
			if (b.width || b.height) {
				x0 = Math.min(x0, b.left);
				y0 = Math.min(y0, b.top);
				x1 = Math.max(x1, b.right);
				y1 = Math.max(y1, b.bottom);
			}
		}
		return {
			x: x0,
			y: y0,
			w: x1 - x0,
			h: y1 - y0
		};
	}
	function visibleRect(c) {
		const plain = c.getBoundingClientRect();
		if (!plain.width && !plain.height) return null;
		const r = boxOf(c);
		if (r.w < MIN_W || r.h < MIN_H) return null;
		if (c instanceof SVGElement && c.ownerSVGElement) return null;
		if ((c instanceof SVGElement || c.localName === "img") && (r.w < PICTURE_W || r.h < PICTURE_H) && ![...c.querySelectorAll("text,foreignObject")].some((t) => /\S/.test(t.textContent ?? ""))) return null;
		const s = getComputedStyle(c);
		if (s.visibility === "hidden" || s.display === "none" || +s.opacity === 0) return null;
		return r;
	}
	/** Turned, mirrored or in perspective: its own pixels do not lie on the page the way they lie in the canvas. */
	function turned(c) {
		for (let n = c; n; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
			if (!(n instanceof Element)) continue;
			const s = getComputedStyle(n);
			if (s.rotate !== "none" || s.perspective !== "none") return true;
			if (s.transform === "none") continue;
			const m = new DOMMatrixReadOnly(s.transform);
			if (!m.is2D || Math.abs(m.b) > .001 || Math.abs(m.c) > .001 || m.a <= 0 || m.d <= 0) return true;
		}
		return false;
	}
	/** Where a canvas's pixels lie inside its box (a border and padding push them in); null when that cannot be told. */
	function pixelBox(c) {
		const s = getComputedStyle(c), r = c.getBoundingClientRect();
		if (s.objectFit !== "fill" || turned(c)) return null;
		const n = (v) => parseFloat(v) || 0, kx = r.width / (c.offsetWidth || r.width), ky = r.height / (c.offsetHeight || r.height);
		const l = (n(s.borderLeftWidth) + n(s.paddingLeft)) * kx, t = (n(s.borderTopWidth) + n(s.paddingTop)) * ky;
		const w = r.width - l - (n(s.borderRightWidth) + n(s.paddingRight)) * kx, h = r.height - t - (n(s.borderBottomWidth) + n(s.paddingBottom)) * ky;
		return w > 1 && h > 1 ? {
			x: l,
			y: t,
			w,
			h
		} : null;
	}
	/** When a screenshot would not show this page, or not at the scale the charts are measured in (pinched larger). */
	var blind = () => document.hidden || (window.visualViewport?.scale ?? 1) > 1.01;
	var meet = (a, x0, y0, x1, y1) => {
		const x = Math.max(a.x, x0), y = Math.max(a.y, y0);
		return {
			x,
			y,
			w: Math.min(a.x + a.w, x1) - x,
			h: Math.min(a.y + a.h, y1) - y
		};
	};
	/**
	* Where a chart is, in viewport pixels: its box, the part on screen (inside the window and every element that clips or
	* scrolls it), and the part that scrolling could bring on screen. null when it is not on screen.
	*/
	function onScreen(c) {
		const rect = visibleRect(c);
		if (!rect) return null;
		const page = document.scrollingElement ?? document.documentElement, INF = 1e7;
		const fixed = (axis, more) => !more || [document.documentElement, document.body].some((e) => e && /hidden|clip/.test(getComputedStyle(e)[axis]));
		const noX = fixed("overflowX", page.scrollWidth > innerWidth), noY = fixed("overflowY", page.scrollHeight > innerHeight);
		let clip = meet(rect, 0, 0, innerWidth, innerHeight), reach = meet(rect, noX ? 0 : -1e7, noY ? 0 : -1e7, noX ? innerWidth : INF, noY ? innerHeight : INF);
		let position = getComputedStyle(c).position;
		for (let n = c.parentNode; n && position !== "fixed"; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
			if (!(n instanceof Element) || n === document.body || n === document.documentElement) continue;
			const s = getComputedStyle(n), holds = s.position !== "static" || s.transform !== "none";
			if (position === "absolute" && !holds) continue;
			position = s.position;
			if (s.overflowX === "visible" && s.overflowY === "visible" || s.display === "inline" || s.display === "contents") continue;
			const b = n.getBoundingClientRect(), x = s.overflowX !== "visible", y = s.overflowY !== "visible";
			clip = meet(clip, x ? b.left : -1e7, y ? b.top : -1e7, x ? b.right : INF, y ? b.bottom : INF);
			const hx = /hidden|clip/.test(s.overflowX), hy = /hidden|clip/.test(s.overflowY);
			reach = meet(reach, hx ? b.left : -1e7, hy ? b.top : -1e7, hx ? b.right : INF, hy ? b.bottom : INF);
		}
		return clip.w < 8 || clip.h < 8 ? null : {
			rect,
			clip,
			reach
		};
	}
	var inked = (sig) => !!sig && sig.some((v, i) => i % 4 === 3 && v > 0);
	function loadImage(dataUrl) {
		return new Promise((res, rej) => {
			const i = new Image();
			i.onload = () => res(i);
			i.onerror = () => rej(/* @__PURE__ */ new Error("image"));
			i.src = dataUrl;
		});
	}
	/** Small grey-level thumbnail, for noticing a redraw. null when the canvas cannot be read (tainted). */
	function signature(c) {
		if (!isCanvas(c)) return null;
		try {
			const t = document.createElement("canvas");
			t.width = 64;
			t.height = 64;
			const ctx = t.getContext("2d", { willReadFrequently: true });
			ctx.drawImage(c, 0, 0, 64, 64);
			return ctx.getImageData(0, 0, 64, 64).data;
		} catch {
			return null;
		}
	}
	/** The colour behind a chart: the nearest opaque background, white if there is none. */
	function behind(c) {
		for (let n = c; n; n = n instanceof ShadowRoot ? n.host : n.parentNode) {
			if (!(n instanceof Element)) continue;
			const s = getComputedStyle(n).backgroundColor;
			if (/^rgb\(/.test(s)) return s;
		}
		return "#fff";
	}
	var ALLOW = new Set(ALLOW_WORDS);
	var seenWords = /* @__PURE__ */ new Map();
	function isSensitive(word) {
		let v = seenWords.get(word);
		if (v === void 0) {
			if (seenWords.size > 5e3) seenWords.clear();
			seenWords.set(word, v = !!classify(word, { allow: ALLOW }));
		}
		return v;
	}
	/** The words of an SVG's own text that are not safe, as boxes relative to the drawing. Same rules as the reader's words. */
	function svgWords(c, limit = Infinity) {
		if (!(c instanceof SVGElement)) return [];
		const at = boxOf(c), out = [], range = document.createRange();
		const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
		let n, count = 0;
		while (n = walk.nextNode()) {
			const text = n.nodeValue ?? "", p = n.parentElement;
			if (!/\S/.test(text) || !p || /^(title|desc|style|script|metadata)$/.test(p.localName)) continue;
			if (++count > limit) return null;
			for (const m of text.matchAll(/\S+/g)) {
				if (!isSensitive(m[0])) continue;
				range.setStart(n, m.index);
				range.setEnd(n, m.index + m[0].length);
				let b = range.getBoundingClientRect();
				if (!b.width || !b.height) b = p.getBoundingClientRect();
				if (b.width && b.height) out.push({
					x: b.left - at.x - 2,
					y: b.top - at.y - 1,
					w: b.width + 4,
					h: b.height + 2
				});
			}
		}
		return out;
	}
	/** The canvas's own pixels, on the colour behind it, or null when they cannot be read: tainted by cross-origin images, or WebGL that reads back blank. */
	function ownPixels(c) {
		if (!isCanvas(c)) return null;
		try {
			const at = pixelBox(c);
			if (!at) return null;
			const sig = signature(c);
			if (!sig || !inked(sig)) return null;
			const flat = document.createElement("canvas");
			flat.width = c.width;
			flat.height = c.height;
			const x = flat.getContext("2d");
			x.fillStyle = behind(c);
			x.fillRect(0, 0, c.width, c.height);
			x.drawImage(c, 0, 0);
			return {
				url: flat.toDataURL("image/png"),
				sig,
				at
			};
		} catch {
			return null;
		}
	}
	/** Thumbnail of part of a picture, with the boxes in `hide` (our own blur, covers and badge) painted out. */
	function thumb(src, x, y, w, h, hide) {
		const full = document.createElement("canvas");
		full.width = w;
		full.height = h;
		const f = full.getContext("2d");
		f.fillStyle = "#808080";
		f.fillRect(0, 0, w, h);
		f.drawImage(src, -x, -y);
		hide.forEach((b) => f.fillRect(b.x, b.y, b.w, b.h));
		const t = document.createElement("canvas");
		t.width = TAB_SIG;
		t.height = TAB_SIG;
		const c = t.getContext("2d", { willReadFrequently: true });
		c.imageSmoothingQuality = "high";
		c.drawImage(full, 0, 0, TAB_SIG, TAB_SIG);
		return c.getImageData(0, 0, TAB_SIG, TAB_SIG).data;
	}
	/** `bare`: for the screenshot that reads a chart again, without the covers, and with the blur only where nothing changed. */
	function paint(t, bare = false) {
		const box = boxOf(t.canvas), r = {
			width: box.w,
			height: box.h
		};
		const dpr = devicePixelRatio || 1;
		const o = t.overlay;
		o.width = Math.max(1, Math.round(r.width * dpr));
		o.height = Math.max(1, Math.round(r.height * dpr));
		const ctx = o.getContext("2d");
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, r.width, r.height);
		const tiny = document.createElement("canvas");
		const tctx = tiny.getContext("2d");
		const covers = t.cover.map((c) => ({
			x: c.x * r.width,
			y: c.y * r.height,
			w: c.w * r.width,
			h: c.h * r.height
		}));
		for (const { box, img, map } of bare ? t.masks.filter((m) => !covers.some((c) => meets(c, m.box))) : t.masks) {
			const ky = map.scaleY ?? map.scale, sx = (box.x - map.offX) / map.scale, sy = (box.y - map.offY) / ky;
			const sw = box.w / map.scale, sh = box.h / ky;
			tiny.width = Math.max(1, Math.round(box.w / 12));
			tiny.height = Math.max(1, Math.round(box.h / 12));
			tctx.imageSmoothingQuality = "high";
			tctx.drawImage(img, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height);
			ctx.save();
			ctx.beginPath();
			ctx.rect(box.x, box.y, box.w, box.h);
			ctx.clip();
			ctx.fillStyle = "#c3c8cf";
			ctx.fillRect(box.x, box.y, box.w, box.h);
			ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, box.x, box.y, box.w, box.h);
			ctx.filter = `blur(${Math.max(2, Math.min(box.h, box.w) / 4)}px)`;
			ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, box.x - 4, box.y - 4, box.w + 8, box.h + 8);
			ctx.restore();
		}
		ctx.fillStyle = "#c3c8cf";
		for (const w of t.words) ctx.fillRect(w.x, w.y, w.w, w.h);
		if (bare) return;
		for (const c of covers) {
			ctx.fillStyle = "#8a9099";
			ctx.fillRect(c.x, c.y, c.w, c.h);
			if (c.w > 180 && c.h > 24) {
				ctx.fillStyle = "#fff";
				ctx.font = "12px system-ui, sans-serif";
				ctx.textAlign = "center";
				ctx.fillText("Hidden until VaultSnip reads it", c.x + c.w / 2, c.y + c.h / 2 + 4);
			}
		}
	}
	function start() {
		const host = document.createElement("vaultsnip-redactions");
		host.style.cssText = "all:initial;position:fixed;inset:0;width:auto;height:auto;margin:0;border:0;padding:0;background:transparent;overflow:visible;pointer-events:none;z-index:2147483647;contain:strict;display:block;";
		const shadow = host.attachShadow({ mode: "closed" });
		document.documentElement.appendChild(host);
		host.popover = "manual";
		let above = /* @__PURE__ */ new Set();
		const raise = () => {
			try {
				if (host.matches(":popover-open")) host.hidePopover();
				host.showPopover();
			} catch {}
		};
		const keepAbove = () => {
			const now = new Set([...document.querySelectorAll(":modal,:popover-open,:fullscreen")].filter((e) => e !== host));
			if ([...now].some((e) => !above.has(e)) || !host.matches(":popover-open")) raise();
			above = now;
		};
		raise();
		const onTop = (e) => {
			if (e.target !== host) {
				raise();
				keepAbove();
			}
		};
		const TOP_EVENTS = ["fullscreenchange", "toggle"];
		TOP_EVENTS.forEach((t) => document.addEventListener(t, onTop, true));
		const badge = document.createElement("div");
		badge.style.cssText = "position:fixed;right:12px;bottom:12px;font:12px/1.4 system-ui,sans-serif;background:#14181e;color:#fff;padding:6px 10px;border-radius:6px;opacity:.92;";
		shadow.appendChild(badge);
		const say = (s) => {
			badge.textContent = `VaultSnip: ${s}`;
		};
		const targets = /* @__PURE__ */ new Map();
		/** Canvases on the page that are not big enough to be a chart yet, or not shown. */
		const waiting = /* @__PURE__ */ new Set();
		let stopped = false, started = false, lastTab = 0, lastWalk = 0, tabBusy = false, tabFails = 0, checking = false, nextCheck = 0;
		let lastShot = 0, queue = Promise.resolve();
		/** One tab screenshot at a time, never more often than Chrome allows. `before` and `after` run right around it. */
		function capture(before, after = () => {}) {
			const run = async () => {
				const wait = lastShot + SHOT_GAP_MS - Date.now();
				if (wait > 0) await new Promise((r) => setTimeout(r, wait));
				let cap, was;
				try {
					was = await before();
					lastShot = Date.now();
					cap = await send({ type: "vs-canvas-capture" });
				} finally {
					lastShot = Date.now();
					after();
				}
				if (!cap.ok) throw new Error(cap.error);
				return {
					shot: await loadImage(cap.dataUrl),
					was
				};
			};
			const p = queue.then(run, run);
			queue = p.catch(() => {});
			return p;
		}
		const place = (cs) => new Map(cs.map((c) => [c, onScreen(c)]));
		const sameBox = (a, b) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;
		/** Reads one batch of canvases: own pixels where possible, otherwise one tab screenshot cropped per canvas. */
		async function snapshot(cs) {
			const shots = [];
			const needTab = [];
			for (const c of cs) {
				const own = ownPixels(c);
				const r = boxOf(c), t = target(c);
				t.opaque = !own;
				if (own && isCanvas(c)) shots.push({
					c,
					rev: t.rev,
					image: {
						id: String(shots.length),
						dataUrl: own.url
					},
					map: {
						scale: own.at.w / c.width,
						scaleY: own.at.h / c.height,
						offX: own.at.x,
						offY: own.at.y
					},
					fromTab: false,
					size: {
						w: r.w,
						h: r.h
					},
					signature: own.sig,
					part: {
						x: 0,
						y: 0,
						w: r.w,
						h: r.h
					}
				});
				else needTab.push(c);
			}
			if (needTab.length) shots.push(...await fromTab(needTab, shots.length, true));
			return shots;
		}
		/** `bare`: without our covers, to read what is under them; otherwise the page as it is seen. */
		async function fromTab(cs, idBase, bare) {
			const out = [];
			if (blind() || !cs.some((c) => onScreen(c))) return out;
			const covers = bare ? cs.map((c) => targets.get(c)).filter((t) => !!t && t.cover.length > 0) : [];
			const revs = /* @__PURE__ */ new Map();
			const { shot, was } = await capture(async () => {
				badge.style.visibility = "hidden";
				covers.forEach((t) => paint(t, true));
				await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
				cs.forEach((c) => revs.set(c, targets.get(c)?.rev ?? 0));
				return place(cs);
			}, () => {
				badge.style.visibility = "";
				covers.forEach((t) => paint(t));
			});
			if (blind()) return out;
			const ratio = shot.naturalWidth / innerWidth;
			for (const c of cs) {
				const at = was.get(c), now = onScreen(c);
				if (!at || !now || !sameBox(at.rect, now.rect) || !sameBox(at.clip, now.clip)) continue;
				const cut = cropForCanvas(at.rect, {
					w: innerWidth,
					h: innerHeight
				}, ratio);
				if (!cut) continue;
				const t = document.createElement("canvas");
				t.width = cut.crop.w;
				t.height = cut.crop.h;
				t.getContext("2d").drawImage(shot, cut.crop.x, cut.crop.y, cut.crop.w, cut.crop.h, 0, 0, cut.crop.w, cut.crop.h);
				out.push({
					c,
					rev: revs.get(c) ?? 0,
					image: {
						id: String(idBase + out.length),
						dataUrl: t.toDataURL("image/png")
					},
					map: cut.map,
					fromTab: true,
					size: {
						w: at.rect.w,
						h: at.rect.h
					},
					signature: null,
					part: readPart(at.rect, at.clip, at.reach),
					pixels: t
				});
			}
			return out;
		}
		async function ocr(images) {
			const r = await send({
				type: "vs-canvas-ocr",
				images
			});
			if (!r.ok) throw new Error(r.error);
			r.results.forEach((x) => {
				if (x.unread) host.dataset.unread = x.unread;
			});
			return new Map(r.results.map((x) => [x.id, x]));
		}
		function target(c) {
			let t = targets.get(c);
			if (!t) {
				const overlay = document.createElement("canvas");
				overlay.style.cssText = "position:fixed;left:0;top:0;pointer-events:none;";
				shadow.insertBefore(overlay, badge);
				if (isFrame(c)) {
					overlay.style.pointerEvents = "auto";
					overlay.style.cursor = "not-allowed";
					overlay.title = "This embedded content is frozen while the VaultSnip blur is on. Run the blur again to remove it.";
				}
				const r = boxOf(c);
				t = {
					canvas: c,
					overlay,
					masks: [],
					size: {
						w: r.w,
						h: r.h
					},
					rev: 0,
					checked: true,
					words: [],
					signature: null,
					busy: false,
					cover: [],
					tries: 0,
					opaque: false,
					ref: null,
					refScale: 1,
					read: false,
					at: null
				};
				targets.set(c, t);
				takeWords(t);
			}
			return t;
		}
		const frac = (b, s) => ({
			x: b.x / s.w,
			y: b.y / s.h,
			w: b.w / s.w,
			h: b.h / s.h
		});
		const css = (b, s) => ({
			x: b.x * s.w,
			y: b.y * s.h,
			w: b.w * s.w,
			h: b.h * s.h
		});
		const inside = (b, p) => {
			const x = b.x + b.w / 2, y = b.y + b.h / 2;
			return x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
		};
		async function scan(cs) {
			const todo = cs.filter((c) => !targets.get(c)?.busy);
			todo.forEach((c) => {
				target(c).busy = true;
			});
			let again = false;
			try {
				const shots = await snapshot(todo);
				for (const c of todo) {
					const t = target(c);
					if (!t.read && !t.cover.length && !shots.some((s) => s.c === c)) {
						t.cover = [WHOLE];
						paint(t);
					}
				}
				if (!shots.length) return;
				for (const s of shots) {
					let results;
					try {
						results = await ocr([s.image]);
					} catch (e) {
						failed([s.c], e);
						continue;
					}
					const t = targets.get(s.c);
					if (!t) continue;
					const img = await loadImage(s.image.dataUrl);
					const found = (results.get(s.image.id)?.boxes ?? []).map((b) => ({
						box: toCss(b, s.map),
						img,
						map: s.map
					}));
					const part = s.part, sameSize = Math.abs(t.size.w - s.size.w) <= 1 && Math.abs(t.size.h - s.size.h) <= 1;
					t.masks = [...s.fromTab && sameSize ? t.masks.filter((m) => (!part || !inside(m.box, part)) && uncovered([m.box], found.map((f) => f.box)).length) : [], ...found];
					t.size = s.size;
					const left = t.read || t.cover.length ? t.cover : [WHOLE];
					t.cover = part ? subtract(left, frac(part, s.size), .5 / Math.max(s.size.w, s.size.h)) : left;
					t.signature = s.signature;
					t.read = true;
					t.tries = 0;
					t.checked = false;
					if (t.rev !== s.rev) t.cover = [WHOLE];
					if (s.pixels) {
						remember(t, s);
						again = true;
					} else {
						const now = signature(s.c), box = now && s.signature ? changedBox(now, s.signature) : WHOLE;
						if (box) t.cover = [...t.cover, box];
					}
					paint(t);
					t.busy = false;
				}
			} finally {
				todo.forEach((c) => {
					const t = targets.get(c);
					if (t) t.busy = false;
				});
				if (again) lastTab = 0;
				report();
			}
		}
		/** Keeps how an opaque chart looked when it was read, to compare later screenshots with. */
		function remember(t, s) {
			const k = 1 / s.map.scale, w = Math.max(1, Math.ceil(s.size.w * k)), h = Math.max(1, Math.ceil(s.size.h * k));
			if (!t.ref || t.ref.width !== w || t.ref.height !== h) {
				t.ref = document.createElement("canvas");
				t.ref.width = w;
				t.ref.height = h;
			}
			t.refScale = k;
			t.ref.getContext("2d").drawImage(s.pixels, Math.round(s.map.offX * k), Math.round(s.map.offY * k));
		}
		/** Some of it is hidden that the user could bring on screen. */
		function stillHidden(t) {
			const at = t.cover.length && t.opaque && t.read ? onScreen(t.canvas) : null;
			if (!at) return t.cover.length > 0;
			const { rect, reach } = at;
			return t.cover.some((c) => {
				const m = meet(css(c, {
					w: rect.w,
					h: rect.h
				}), reach.x - rect.x, reach.y - rect.y, reach.x - rect.x + reach.w, reach.y - rect.y + reach.h);
				return m.w > 1 && m.h > 1;
			});
		}
		/** What the badge says once the first reading is over: charts still hidden are never counted as read. */
		function report() {
			if (!started || stopped) return;
			const all = [...targets.values()].filter((t) => visibleRect(t.canvas)), hidden = all.filter(stillHidden), n = all.reduce((a, t) => a + t.words.length + t.masks.filter((m) => uncovered([m.box], t.words).length).length, 0);
			const charts = (k) => `${k} chart${k === 1 ? "" : "s"}`;
			host.dataset.masks = String(n);
			host.dataset.hidden = String(hidden.length);
			if (hidden.some((t) => t.tries > 0)) return;
			host.dataset.state = "done";
			delete host.dataset.error;
			if (!all.length) return say("no charts found. Text outside charts is not blurred: use the toolbar button to mask a snip of the whole tab.");
			say(`blurred ${n} item${n === 1 ? "" : "s"} in ${charts(all.length - hidden.length)}.` + (hidden.length ? ` ${charts(hidden.length)} hidden, in whole or in part, until read: scroll to ${hidden.length === 1 ? "it" : "them"}.` : "") + " Text outside charts is not blurred. Run again to remove.");
		}
		/**
		* Independent re-check, as the app's verification gate: screenshot the page WITH the overlays, read each
		* chart again, and mask anything flagged that is still readable outside the masks.
		*/
		async function verify(which = () => true) {
			const list = [...targets.values()].filter((t) => !t.busy && which(t) && onScreen(t.canvas));
			if (!list.length) return 0;
			const revs = new Map(list.map((t) => [t, t.signature]));
			const shots = await fromTab(list.map((t) => t.canvas), 0, false);
			let added = 0;
			for (const s of shots) {
				const results = await ocr([s.image]), t = targets.get(s.c);
				if (!t || t.busy || revs.get(t) !== t.signature || Math.abs(t.size.w - s.size.w) > 1 || Math.abs(t.size.h - s.size.h) > 1) continue;
				t.checked = true;
				const missed = uncovered((results.get(s.image.id)?.boxes ?? []).map((b) => toCss(b, s.map)), [
					...t.masks.map((m) => m.box),
					...t.words,
					...t.cover.map((b) => css(b, s.size))
				]);
				if (!missed.length) continue;
				const img = await loadImage(s.image.dataUrl);
				t.masks.push(...missed.map((box) => ({
					box,
					img,
					map: s.map
				})));
				paint(t);
				added += missed.length;
			}
			return added;
		}
		const why = (e) => e instanceof Error ? e.message : String(e);
		function failed(cs, e) {
			if (stopped) return;
			cs.forEach((c) => {
				const t = targets.get(c);
				if (!t) return;
				t.tries++;
				if (!t.cover.length) {
					t.cover = [WHOLE];
					paint(t);
				}
			});
			say(`a chart could not be read, so it stays hidden (${why(e)}). Run twice to retry.`);
			host.dataset.state = "error";
			host.dataset.error = why(e);
		}
		function rescan(cs, boxes = /* @__PURE__ */ new Map()) {
			const todo = cs.filter((c) => !targets.get(c)?.busy);
			if (!todo.length) return;
			todo.forEach((c) => {
				const t = target(c);
				t.cover = (boxes.get(c) ?? [WHOLE]).reduce((left, b) => [...subtract(left, b), b], t.cover);
				paint(t);
			});
			report();
			scan(todo).catch((e) => failed(todo, e));
		}
		/** Takes in the charts that have appeared: hidden in the same frame, then read. */
		function enrol() {
			const ready = [...waiting].filter((c) => {
				if (!c.isConnected) {
					waiting.delete(c);
					return false;
				}
				return !!visibleRect(c);
			});
			ready.forEach((c) => waiting.delete(c));
			if (ready.length) rescan(ready);
		}
		const notice = (c) => {
			if (!targets.has(c)) waiting.add(c);
		};
		/** The page says a chart was replaced: hidden at once, read by the next look. */
		function changed(t) {
			t.rev++;
			if (!t.read) return;
			t.cover = [WHOLE];
			t.tries = 0;
			paint(t);
			report();
		}
		/** Takes an SVG's words from the page again: new or moved text is hidden in the same frame, without reading a picture. */
		function takeWords(t, limit) {
			const now = svgWords(t.canvas, limit);
			if (!now || now.length === t.words.length && now.every((w, i) => sameBox(w, t.words[i]))) return;
			t.words = now;
			paint(t);
		}
		const drawingOf = (n) => {
			let e = n instanceof Element ? n : n.parentElement, t;
			for (; e; e = e.parentElement) if (e instanceof SVGSVGElement) t = targets.get(e) ?? t;
			return t;
		};
		const observer = new MutationObserver((list) => {
			const drawings = /* @__PURE__ */ new Set();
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
		const loaded = (e) => {
			const t = e.target instanceof Element ? targets.get(e.target) : void 0;
			if (t) changed(t);
		};
		document.addEventListener("load", loaded, true);
		/** Every chart on the page, and every open shadow root watched for more. */
		function walk() {
			lastWalk = Date.now();
			allCharts(document, [], (root) => observer.observe(root, {
				childList: true,
				subtree: true,
				characterData: true
			})).forEach(notice);
		}
		const follow = () => {
			if (stopped) return;
			enrol();
			const resized = [];
			for (const t of targets.values()) {
				const b = boxOf(t.canvas), r = {
					left: b.x,
					top: b.y,
					width: b.w,
					height: b.h,
					right: b.x + b.w,
					bottom: b.y + b.h
				};
				const shown = r.width >= MIN_W && r.height >= MIN_H && t.canvas.isConnected;
				t.overlay.style.display = shown ? "" : "none";
				t.overlay.style.transform = `translate(${r.left}px,${r.top}px)`;
				t.overlay.style.width = `${r.width}px`;
				t.overlay.style.height = `${r.height}px`;
				const at = shown ? onScreen(t.canvas) : null;
				if (!at) t.overlay.style.display = "none";
				else t.overlay.style.clipPath = `inset(${at.clip.y - r.top}px ${r.right - at.clip.x - at.clip.w}px ${r.bottom - at.clip.y - at.clip.h}px ${at.clip.x - r.left}px)`;
				if (at && t.canvas instanceof SVGElement) takeWords(t, 400);
				if (shown && !t.busy && (Math.abs(r.width - t.size.w) > 1 || Math.abs(r.height - t.size.h) > 1)) {
					t.size = {
						w: r.width,
						h: r.height
					};
					t.masks = [];
					t.tries = 0;
					resized.push(t.canvas);
				}
			}
			if (resized.length) rescan(resized);
			requestAnimationFrame(follow);
		};
		/** Whether reading the chart now would show some of what is hidden. */
		function canRead(t) {
			if (!t.opaque) return true;
			if (blind()) return false;
			const at = onScreen(t.canvas), still = !!at && !!t.at && sameBox(at.rect, t.at);
			t.at = at && at.rect;
			const part = at && still ? readPart(at.rect, at.clip, at.reach) : null;
			return !!part && worthReading(t.cover.map((c) => css(c, {
				w: at.rect.w,
				h: at.rect.h
			})), part);
		}
		/** Compares the opaque charts on screen with how they looked when they were read. */
		async function watchTab() {
			const list = [...targets.values()].filter((t) => t.opaque && t.ref && !t.busy && onScreen(t.canvas));
			if (!list.length || blind()) return;
			const { shot, was } = await capture(() => place(list.map((t) => t.canvas)));
			if (stopped || blind()) return;
			const ours = [...targets.values()].flatMap((t) => {
				const at = onScreen(t.canvas);
				return at ? [
					...t.masks.map((m) => m.box),
					...t.words,
					...t.cover.map((c) => css(c, {
						w: at.rect.w,
						h: at.rect.h
					}))
				].map((m) => meet({
					...m,
					x: m.x + at.rect.x,
					y: m.y + at.rect.y
				}, at.clip.x, at.clip.y, at.clip.x + at.clip.w, at.clip.y + at.clip.h)).filter((m) => m.w > 0 && m.h > 0) : [];
			});
			const k = shot.naturalWidth / innerWidth, b = badge.getBoundingClientRect(), changed = /* @__PURE__ */ new Map();
			for (const t of list) {
				const at = was.get(t.canvas), now = onScreen(t.canvas);
				if (t.busy || !at || !now || !sameBox(at.rect, now.rect) || !sameBox(at.clip, now.clip) || !t.ref) continue;
				if (Math.abs(k - t.refScale) > .001) {
					changed.set(t.canvas, [WHOLE]);
					continue;
				}
				const { rect, clip } = at, x = Math.round((clip.x - rect.x) * k), y = Math.round((clip.y - rect.y) * k), w = Math.floor(clip.w * k), h = Math.floor(clip.h * k);
				const page = document.createElement("canvas");
				page.width = w;
				page.height = h;
				page.getContext("2d").drawImage(shot, -Math.round(clip.x * k), -Math.round(clip.y * k));
				const hide = [...ours, {
					x: b.left,
					y: b.top,
					w: b.width,
					h: b.height
				}].map((r) => ({
					x: (r.x - rect.x - 2) * k - x,
					y: (r.y - rect.y - 2) * k - y,
					w: (r.w + 4) * k,
					h: (r.h + 4) * k
				}));
				const box = changedBox(thumb(page, 0, 0, w, h, hide), thumb(t.ref, x, y, w, h, hide), TAB_SIG);
				if (box) changed.set(t.canvas, [frac({
					x: (x + box.x * w) / k,
					y: (y + box.y * h) / k,
					w: box.w * w / k,
					h: box.h * h / k
				}, {
					w: rect.w,
					h: rect.h
				})]);
			}
			if (changed.size) rescan([...changed.keys()], changed);
		}
		const watch = setInterval(() => {
			keepAbove();
			if (Date.now() - lastWalk > 2e3) walk();
			const focus = document.activeElement;
			if (focus instanceof HTMLElement && targets.has(focus) && isFrame(focus)) focus.blur();
			const boxes = /* @__PURE__ */ new Map();
			for (const t of targets.values()) {
				if (!t.canvas.isConnected) {
					t.overlay.remove();
					targets.delete(t.canvas);
					continue;
				}
				if (t.canvas instanceof SVGElement) takeWords(t);
				if (t.busy || !visibleRect(t.canvas)) continue;
				if (t.opaque && t.read && isCanvas(t.canvas) && inked(signature(t.canvas)) && pixelBox(t.canvas)) {
					boxes.set(t.canvas, [WHOLE]);
					continue;
				}
				if (t.cover.length) {
					if (t.tries < 3 && canRead(t)) boxes.set(t.canvas, []);
					continue;
				}
				if (!t.read || t.opaque) continue;
				const now = signature(t.canvas);
				const box = now && t.signature ? changedBox(now, t.signature) : WHOLE;
				if (box) boxes.set(t.canvas, [box]);
			}
			if (boxes.size) rescan([...boxes.keys()], boxes);
			if (started && !checking && !blind() && Date.now() > nextCheck) {
				const due = (t) => !t.checked && !t.opaque && !t.busy && !t.cover.length;
				if ([...targets.values()].some((t) => due(t) && onScreen(t.canvas))) {
					checking = true;
					verify(due).then(report, () => {}).finally(() => {
						checking = false;
						nextCheck = Date.now() + 1500;
					});
				}
			}
			if (started && !tabBusy && Date.now() - lastTab > TAB_WATCH_MS) {
				tabBusy = true;
				lastTab = Date.now();
				watchTab().then(() => {
					tabFails = 0;
				}, (e) => {
					if (++tabFails < 3) return;
					tabFails = 0;
					failed([...targets.values()].filter((t) => t.opaque && onScreen(t.canvas)).map((t) => t.canvas), e);
				}).finally(() => {
					tabBusy = false;
				});
			}
		}, WATCH_MS);
		(async () => {
			walk();
			const cs = [...waiting].filter((c) => visibleRect(c));
			cs.forEach((c) => waiting.delete(c));
			let extra = 0;
			if (cs.length) {
				say(`reading text in ${cs.length} chart${cs.length > 1 ? "s" : ""} on this device…`);
				const first = scan(cs);
				requestAnimationFrame(follow);
				try {
					await first;
				} catch (e) {
					failed(cs, e);
				}
				say("checking again…");
				extra = await verify();
			} else requestAnimationFrame(follow);
			host.dataset.verifyAdded = String(extra);
			started = true;
			report();
		})().catch((e) => {
			started = true;
			say(`could not read the charts: ${why(e)}`);
			host.dataset.state = "error";
			host.dataset.error = why(e);
		});
		return { stop() {
			stopped = true;
			clearInterval(watch);
			observer.disconnect();
			document.removeEventListener("load", loaded, true);
			TOP_EVENTS.forEach((t) => document.removeEventListener(t, onTop, true));
			host.remove();
		} };
	}
	/** Entry point: the background injects this file; running it again removes the redactions. */
	function toggle() {
		const w = window;
		const prev = w[KEY];
		if (prev) {
			prev.stop();
			w[KEY] = void 0;
		} else w[KEY] = start();
	}
	// src/content/canvas-ocr-entry.ts
	toggle();
})();
