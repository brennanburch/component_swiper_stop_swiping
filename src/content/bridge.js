// Isolated-world bridge: relays messages between the extension (side panel)
// and the MAIN-world capture engine. The two worlds can't share objects, so
// everything crosses via window.postMessage with a namespace tag.

const DOWN = "CBX_DOWN"; // panel -> page
const UP = "CBX_UP"; // page -> panel

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && (msg.type === "CBX_START_PICK" || msg.type === "CBX_CANCEL_PICK")) {
    window.postMessage({ __cbx: DOWN, type: msg.type }, "*");
  }
});

window.addEventListener("message", (e) => {
  if (e.source !== window || !e.data || e.data.__cbx !== UP) return;
  chrome.runtime.sendMessage({ type: e.data.type, payload: e.data.payload }).catch(() => {
    // Side panel not open; nothing to deliver to.
  });
});
