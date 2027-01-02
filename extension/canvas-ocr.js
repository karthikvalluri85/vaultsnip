(function() {
	// src/content/canvas-ocr.ts
	var toCss = (b, m) => ({
		x: b.x * m.scale + m.offX,
		y: b.y * m.scale + m.offY,
		w: b.w * m.scale,
		h: b.h * m.scale
	});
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
	function allCanvases(root, out = [], visit = () => {}) {
		visit(root);
		root.querySelectorAll("canvas").forEach((c) => out.push(c));
		if (root instanceof Element && root.shadowRoot) allCanvases(root.shadowRoot, out, visit);
		root.querySelectorAll("*").forEach((el) => {
			if (el.shadowRoot) allCanvases(el.shadowRoot, out, visit);
		});
		return out;
	}
	function visibleRect(c) {
		const r = c.getBoundingClientRect();
		if (r.width < MIN_W || r.height < MIN_H) return null;
		const s = getComputedStyle(c);
		if (s.visibility === "hidden" || s.display === "none" || +s.opacity === 0) return null;
		return {
			x: r.left,
			y: r.top,
			w: r.width,
			h: r.height
		};
	}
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
	/** The canvas's own pixels, or null when they cannot be read: tainted by cross-origin images, or WebGL that reads back blank. */
	function ownPixels(c) {
		try {
			const sig = signature(c);
			if (!sig || !inked(sig)) return null;
			return {
				url: c.toDataURL("image/png"),
				sig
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
	function paint(t) {
		const r = t.canvas.getBoundingClientRect();
		const dpr = devicePixelRatio || 1;
		const o = t.overlay;
		o.width = Math.max(1, Math.round(r.width * dpr));
		o.height = Math.max(1, Math.round(r.height * dpr));
		const ctx = o.getContext("2d");
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, r.width, r.height);
		const tiny = document.createElement("canvas");
		const tctx = tiny.getContext("2d");
		for (const { box, img, map } of t.masks) {
			const sx = (box.x - map.offX) / map.scale, sy = (box.y - map.offY) / map.scale;
			const sw = box.w / map.scale, sh = box.h / map.scale;
			tiny.width = Math.max(1, Math.round(box.w / 12));
			tiny.height = Math.max(1, Math.round(box.h / 12));
			tctx.imageSmoothingQuality = "high";
			tctx.drawImage(img, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height);
			ctx.save();
			ctx.beginPath();
			ctx.rect(box.x, box.y, box.w, box.h);
			ctx.clip();
			ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, box.x, box.y, box.w, box.h);
			ctx.filter = `blur(${Math.max(2, Math.min(box.h, box.w) / 4)}px)`;
			ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, box.x - 4, box.y - 4, box.w + 8, box.h + 8);
			ctx.restore();
		}
		for (const part of t.cover) {
			const c = {
				x: part.x * r.width,
				y: part.y * r.height,
				w: part.w * r.width,
				h: part.h * r.height
			};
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
		host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;contain:strict;";
		const shadow = host.attachShadow({ mode: "closed" });
		document.documentElement.appendChild(host);
		const badge = document.createElement("div");
		badge.style.cssText = "position:fixed;right:12px;bottom:12px;font:12px/1.4 system-ui,sans-serif;background:#14181e;color:#fff;padding:6px 10px;border-radius:6px;opacity:.92;";
		shadow.appendChild(badge);
		const say = (s) => {
			badge.textContent = `VaultSnip: ${s}`;
		};
		const targets = /* @__PURE__ */ new Map();
		/** Canvases on the page that are not big enough to be a chart yet, or not shown. */
		const waiting = /* @__PURE__ */ new Set();
		let stopped = false, started = false, lastTab = 0, lastWalk = 0, tabBusy = false, tabFails = 0;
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
				const r = c.getBoundingClientRect();
				target(c).opaque = !own;
				if (own) shots.push({
					c,
					image: {
						id: String(shots.length),
						dataUrl: own.url
					},
					map: {
						scale: r.width / c.width,
						offX: 0,
						offY: 0
					},
					fromTab: false,
					size: {
						w: r.width,
						h: r.height
					},
					signature: own.sig,
					part: {
						x: 0,
						y: 0,
						w: r.width,
						h: r.height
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
			if (document.hidden || !cs.some((c) => onScreen(c))) return out;
			const covers = bare ? cs.map((c) => targets.get(c)).filter((t) => !!t && t.cover.length > 0).map((t) => t.overlay) : [];
			const { shot, was } = await capture(async () => {
				badge.style.visibility = "hidden";
				covers.forEach((o) => {
					o.style.visibility = "hidden";
				});
				await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
				return place(cs);
			}, () => {
				badge.style.visibility = "";
				covers.forEach((o) => {
					o.style.visibility = "";
				});
			});
			if (document.hidden) return out;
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
				const r = c.getBoundingClientRect();
				t = {
					canvas: c,
					overlay,
					masks: [],
					size: {
						w: r.width,
						h: r.height
					},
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
				const results = await ocr(shots.map((s) => s.image));
				for (const s of shots) {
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
					if (s.pixels) {
						remember(t, s);
						again = true;
					} else {
						const now = signature(s.c), box = now && s.signature ? changedBox(now, s.signature) : WHOLE;
						if (box) t.cover = [...t.cover, box];
					}
					paint(t);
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
			const all = [...targets.values()].filter((t) => visibleRect(t.canvas)), hidden = all.filter(stillHidden), n = all.reduce((a, t) => a + t.masks.length, 0);
			const charts = (k) => `${k} chart${k === 1 ? "" : "s"}`;
			host.dataset.masks = String(n);
			host.dataset.hidden = String(hidden.length);
			if (hidden.some((t) => t.tries > 0)) return;
			host.dataset.state = "done";
			delete host.dataset.error;
			if (!all.length) return say("no charts drawn on canvas on this page.");
			say(`blurred ${n} item${n === 1 ? "" : "s"} in ${charts(all.length - hidden.length)}.` + (hidden.length ? ` ${charts(hidden.length)} hidden, in whole or in part, until read: scroll to ${hidden.length === 1 ? "it" : "them"}.` : "") + " Run again to remove.");
		}
		/**
		* Independent re-check, as the app's verification gate: screenshot the page WITH the overlays, read each
		* chart again, and mask anything flagged that is still readable outside the masks.
		*/
		async function verify() {
			const list = [...targets.values()].filter((t) => !t.busy && onScreen(t.canvas));
			if (!list.length) return 0;
			const shots = await fromTab(list.map((t) => t.canvas), 0, false);
			if (!shots.length) return 0;
			const results = await ocr(shots.map((s) => s.image));
			let added = 0;
			for (const s of shots) {
				const t = targets.get(s.c);
				if (!t) continue;
				const missed = uncovered((results.get(s.image.id)?.boxes ?? []).map((b) => toCss(b, s.map)), [...t.masks.map((m) => m.box), ...t.cover.map((b) => css(b, s.size))]);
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
			say(`a chart could not be read, so it stays hidden (${why(e)}). Run again to retry.`);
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
		const observer = new MutationObserver((list) => {
			for (const m of list) m.addedNodes.forEach((n) => {
				if (n instanceof HTMLCanvasElement) notice(n);
				else if (n instanceof Element && n !== host) allCanvases(n).forEach(notice);
			});
		});
		/** Every canvas on the page, and every open shadow root watched for more. */
		function walk() {
			lastWalk = Date.now();
			allCanvases(document, [], (root) => observer.observe(root, {
				childList: true,
				subtree: true
			})).forEach(notice);
		}
		const follow = () => {
			if (stopped) return;
			enrol();
			const resized = [];
			for (const t of targets.values()) {
				const r = t.canvas.getBoundingClientRect();
				const shown = r.width >= MIN_W && r.height >= MIN_H && t.canvas.isConnected;
				t.overlay.style.display = shown ? "" : "none";
				t.overlay.style.transform = `translate(${r.left}px,${r.top}px)`;
				t.overlay.style.width = `${r.width}px`;
				t.overlay.style.height = `${r.height}px`;
				const at = shown ? onScreen(t.canvas) : null;
				if (!at) t.overlay.style.display = "none";
				else t.overlay.style.clipPath = `inset(${at.clip.y - r.top}px ${r.right - at.clip.x - at.clip.w}px ${r.bottom - at.clip.y - at.clip.h}px ${at.clip.x - r.left}px)`;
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
			if (document.hidden) return false;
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
			if (!list.length || document.hidden) return;
			const { shot, was } = await capture(() => place(list.map((t) => t.canvas)));
			if (stopped || document.hidden) return;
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
				const hide = [
					...t.masks.map((m) => m.box),
					...t.cover.map((c) => css(c, {
						w: rect.w,
						h: rect.h
					})),
					{
						x: b.left - rect.x,
						y: b.top - rect.y,
						w: b.width,
						h: b.height
					}
				].map((r) => ({
					x: (r.x - 2) * k - x,
					y: (r.y - 2) * k - y,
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
			if (Date.now() - lastWalk > 2e3) walk();
			const boxes = /* @__PURE__ */ new Map();
			for (const t of targets.values()) {
				if (!t.canvas.isConnected) {
					t.overlay.remove();
					targets.delete(t.canvas);
					continue;
				}
				if (t.busy || !visibleRect(t.canvas)) continue;
				if (t.opaque && t.read && inked(signature(t.canvas))) {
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
