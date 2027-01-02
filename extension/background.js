// src/background/index.ts
var lastShot = null;
chrome.action.onClicked.addListener(async (tab) => {
	try {
		lastShot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
	} catch {
		lastShot = null;
	}
	chrome.tabs.create({ url: chrome.runtime.getURL("app/index.html" + (lastShot ? "#snip" : "")) });
});
var MENU_ID = "vs-blur-canvases";
chrome.runtime.onInstalled.addListener(() => {
	chrome.contextMenus.removeAll(() => {
		chrome.contextMenus.create({
			id: MENU_ID,
			title: "Blur text in charts on this page",
			contexts: [
				"page",
				"image",
				"frame"
			]
		});
	});
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
	if (tab?.id === void 0) return;
	if (info.menuItemId === MENU_ID) redactCanvases(tab.id);
});
chrome.commands.onCommand.addListener((command, tab) => {
	if (tab?.id === void 0) return;
	if (command === "blur-canvases") redactCanvases(tab.id);
});
/** Injects the canvas redactor. Running it again on the same page removes the redactions. */
async function redactCanvases(tabId) {
	try {
		await chrome.scripting.executeScript({
			target: { tabId },
			files: ["canvas-ocr.js"]
		});
		await chrome.action.setBadgeText({
			tabId,
			text: ""
		});
		await chrome.action.setTitle({
			tabId,
			title: ""
		});
	} catch (e) {
		await chrome.action.setBadgeBackgroundColor({
			tabId,
			color: "#b42318"
		});
		await chrome.action.setBadgeText({
			tabId,
			text: "!"
		});
		await chrome.action.setTitle({
			tabId,
			title: "VaultSnip cannot blur charts on this page: nothing is hidden. Click to snip the tab instead."
		});
		console.warn("VaultSnip: this page cannot be blurred.", e);
	}
}
chrome.runtime.onMessage.addListener((msg, sender, send) => {
	if (msg?.type === "dsc-get-snip") {
		send({ dataUrl: lastShot });
		lastShot = null;
		return;
	}
	if (msg?.type === "vs-canvas-capture") {
		const windowId = sender.tab?.windowId;
		if (windowId === void 0) return void send({
			ok: false,
			error: "not sent from a tab"
		});
		chrome.tabs.captureVisibleTab(windowId, { format: "png" }).then((dataUrl) => send({
			ok: true,
			dataUrl
		}), (e) => send({
			ok: false,
			error: String(e?.message ?? e)
		}));
		return true;
	}
	if (msg?.type === "vs-canvas-ocr") {
		ocr(msg.images).then(send, (e) => send({
			ok: false,
			error: String(e?.message ?? e)
		}));
		return true;
	}
});
var creating = null;
async function ensureOffscreen() {
	if (await chrome.offscreen.hasDocument()) return;
	creating ??= chrome.offscreen.createDocument({
		url: "offscreen.html",
		reasons: [chrome.offscreen.Reason.WORKERS],
		justification: "Reads text in page charts on this device (Tesseract OCR in a worker) so it can be blurred."
	}).finally(() => {
		creating = null;
	});
	await creating;
}
async function ocr(images) {
	await ensureOffscreen();
	return chrome.runtime.sendMessage({
		target: "offscreen",
		type: "vs-ocr",
		images
	});
}
globalThis.vaultsnip = { redactCanvases };
export { redactCanvases };
