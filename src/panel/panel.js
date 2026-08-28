// Side panel controller: drives the picker, receives captures, renders output.
const $ = (id) => document.getElementById(id);

let capture = null;
let outputs = null; // { react: {name, code}, html: {html, css} }
let activeTab = "react";
let picking = false;

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

$("pick").addEventListener("click", async () => {
  const tabId = await activeTabId();
  if (!tabId) return setStatus("No active tab found.", true);
  try {
    if (picking) {
      await chrome.tabs.sendMessage(tabId, { type: "CBX_CANCEL_PICK" });
      setPicking(false);
      setStatus("Cancelled.");
    } else {
      await chrome.tabs.sendMessage(tabId, { type: "CBX_START_PICK" });
      setPicking(true);
      setStatus("Hover the page and click the component to clone. Esc cancels.");
    }
  } catch {
    setStatus("Can't reach this page — content scripts don't run on chrome:// or the Web Store. Reload the tab if you just installed the extension.", true);
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "CBX_CAPTURED") {
    setPicking(false);
    capture = msg.payload;
    render();
  } else if (msg.type === "CBX_PICK_CANCELLED") {
    setPicking(false);
    setStatus("Cancelled.");
  } else if (msg.type === "CBX_ERROR") {
    setPicking(false);
    setStatus("Capture failed: " + msg.payload.message, true);
  }
});

function setPicking(on) {
  picking = on;
  $("pick").textContent = on ? "Cancel picking" : "Pick element";
  $("pick").classList.toggle("picking", on);
}

function setStatus(text, isError = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", isError);
}

function render() {
  outputs = {
    react: CBXConvert.toReact(capture),
    html: CBXConvert.toHtmlCss(capture),
    bootstrap: CBXConvert.toBootstrap(capture),
  };

  setStatus(`Captured from ${new URL(capture.url).hostname}.`);
  $("meta").hidden = false;
  $("meta-framework").textContent = "Framework: " + capture.siteFramework;
  $("meta-component").textContent = capture.component?.owners?.[0]
    ? `<${capture.component.owners[0].name}>`
    : "";
  $("meta-nodes").textContent = capture.truncated ? "⚠ truncated capture" : "";

  $("result").hidden = false;
  showTab(activeTab);
}

// Preview follows the active tab: Bootstrap render vs. faithful HTML+CSS.
// (Scripts don't run in the preview iframe — the CDN stylesheet does.)
function updatePreview() {
  if (!outputs) return;
  $("preview").srcdoc = activeTab === "bootstrap"
    ? `<!doctype html><body style="margin:8px">${outputs.bootstrap.doc}</body>`
    : `<!doctype html><style>body{margin:8px;font-family:system-ui}` +
      `${outputs.html.css}</style>${outputs.html.html}`;
}

function showTab(tab) {
  activeTab = tab;
  for (const b of document.querySelectorAll("#tabs button")) {
    b.classList.toggle("active", b.dataset.tab === tab);
  }
  if (!outputs) return;
  if (tab === "react") $("code").textContent = outputs.react.code;
  else if (tab === "bootstrap") $("code").textContent = outputs.bootstrap.doc;
  else if (tab === "html") {
    $("code").textContent =
      `<!-- ${capture.url} -->\n${outputs.html.html}\n\n<style>\n${outputs.html.css}\n</style>`;
  } else $("code").textContent = JSON.stringify(capture, null, 2);
  updatePreview();
}

document.querySelectorAll("#tabs button").forEach((b) =>
  b.addEventListener("click", () => showTab(b.dataset.tab))
);

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("code").textContent);
  flash($("copy"), "Copied ✓");
});

$("download").addEventListener("click", () => {
  if (!outputs) return;
  let name, content, mime;
  if (activeTab === "react") {
    name = `${outputs.react.name}.jsx`; content = outputs.react.code; mime = "text/jsx";
  } else if (activeTab === "bootstrap") {
    name = `${outputs.react.name}-bootstrap3.html`; content = outputs.bootstrap.doc; mime = "text/html";
  } else if (activeTab === "html") {
    name = "component.html"; content = $("code").textContent; mime = "text/html";
  } else {
    name = "capture.json"; content = JSON.stringify(capture, null, 2); mime = "application/json";
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
});

$("llm").addEventListener("click", async () => {
  if (!capture || !outputs) return;
  await navigator.clipboard.writeText(CBXConvert.toLlmPrompt(capture, outputs.react.code));
  flash($("llm"), "Prompt copied ✓ — paste into Claude");
});

function flash(btn, text) {
  const orig = btn.textContent;
  btn.textContent = text;
  setTimeout(() => (btn.textContent = orig), 1600);
}
