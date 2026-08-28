// MAIN-world capture engine. Runs in the page's own JS context so it can see
// framework internals (React fibers, Vue instances) that isolated content
// scripts cannot. Communicates with the extension via the bridge script.
(() => {
  if (window.__CBX_LOADED__) return;
  window.__CBX_LOADED__ = true;

  const DOWN = "CBX_DOWN";
  const UP = "CBX_UP";
  const MAX_NODES = 1500;

  // ---------------------------------------------------------------------------
  // Style capture
  // ---------------------------------------------------------------------------

  // Curated property list: enough for pixel fidelity without dumping all 350+
  // computed properties per node.
  const STYLE_PROPS = [
    "display", "position", "top", "right", "bottom", "left", "z-index",
    "box-sizing", "flex-direction", "flex-wrap", "justify-content",
    "align-items", "align-self", "align-content", "flex-grow", "flex-shrink",
    "flex-basis", "order", "gap", "row-gap", "column-gap",
    "grid-template-columns", "grid-template-rows", "grid-column", "grid-row",
    "width", "height", "min-width", "min-height", "max-width", "max-height",
    "margin-top", "margin-right", "margin-bottom", "margin-left",
    "padding-top", "padding-right", "padding-bottom", "padding-left",
    "font-family", "font-size", "font-weight", "font-style", "line-height",
    "letter-spacing", "text-align", "text-transform", "text-decoration-line",
    "text-overflow", "white-space", "word-break", "color",
    "background-color", "background-image", "background-size",
    "background-position", "background-repeat", "background-clip",
    "border-top-width", "border-right-width", "border-bottom-width",
    "border-left-width", "border-top-style", "border-top-color",
    "border-top-left-radius", "border-top-right-radius",
    "border-bottom-right-radius", "border-bottom-left-radius",
    "outline-width", "outline-style", "outline-color",
    "box-shadow", "opacity", "overflow-x", "overflow-y", "cursor",
    "transition-property", "transition-duration", "transition-timing-function",
    "transform", "animation-name", "animation-duration", "object-fit",
    "visibility", "list-style-type", "vertical-align", "user-select",
    "backdrop-filter", "filter", "aspect-ratio", "text-shadow",
    "-webkit-line-clamp", "-webkit-box-orient",
  ];

  let defaultsFrame = null;
  const defaultsCache = new Map();

  function getDefaultStyles(tag) {
    if (defaultsCache.has(tag)) return defaultsCache.get(tag);
    if (!defaultsFrame) {
      defaultsFrame = document.createElement("iframe");
      defaultsFrame.style.cssText =
        "position:absolute;width:0;height:0;border:0;visibility:hidden;";
      document.documentElement.appendChild(defaultsFrame);
    }
    const doc = defaultsFrame.contentDocument;
    let el;
    try {
      el = doc.createElement(tag);
    } catch {
      el = doc.createElement("div");
    }
    doc.body.appendChild(el);
    const cs = defaultsFrame.contentWindow.getComputedStyle(el);
    const out = {};
    for (const p of STYLE_PROPS) out[p] = cs.getPropertyValue(p);
    el.remove();
    defaultsCache.set(tag, out);
    return out;
  }

  // Computed width/height are always concrete pixels, which would freeze every
  // node's size and destroy responsiveness. Only keep sizes the site actually
  // authored (inline style or a matching stylesheet rule).
  const SIZE_PROPS = new Set(["width", "height", "min-width", "min-height", "max-width", "max-height"]);
  let sizeRuleIndex = null; // [{selector, props: Set}]

  function buildSizeRuleIndex() {
    sizeRuleIndex = [];
    const visit = (rules) => {
      for (const rule of rules) {
        try {
          if (!(rule instanceof CSSStyleRule)) {
            if (rule.cssRules) {
              if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) continue;
              visit(rule.cssRules);
            }
            continue;
          }
          if (rule.cssRules && rule.cssRules.length) visit(rule.cssRules);
          const props = new Set();
          for (const p of rule.style) if (SIZE_PROPS.has(p)) props.add(p);
          if (props.size) sizeRuleIndex.push({ selector: rule.selectorText, props });
        } catch { /* skip unreadable rule */ }
      }
    };
    for (const sheet of document.styleSheets) {
      try { visit(sheet.cssRules); } catch { /* cross-origin */ }
    }
  }

  function authoredSizeProps(el) {
    if (!sizeRuleIndex) buildSizeRuleIndex();
    const out = new Set();
    for (const p of SIZE_PROPS) if (el.style.getPropertyValue(p)) out.add(p);
    for (const { selector, props } of sizeRuleIndex) {
      try {
        if (el.matches(selector)) for (const p of props) out.add(p);
      } catch { /* invalid selector for matches() */ }
    }
    return out;
  }

  function diffStyles(el) {
    const cs = getComputedStyle(el);
    const defaults = getDefaultStyles(el.tagName.toLowerCase());
    const authored = authoredSizeProps(el);
    const keepAllSizes = el.tagName === "svg" || el.tagName === "IMG";

    // Running animations make computed values transient (e.g. mid-fade
    // opacity). Record the animation, pause it, diff, then restore.
    const animName = cs.getPropertyValue("animation-name");
    const animDuration = cs.getPropertyValue("animation-duration");
    const hadAnim = animName && animName !== "none";
    let savedInlineAnim = null;
    if (hadAnim) {
      savedInlineAnim = el.style.getPropertyValue("animation");
      el.style.setProperty("animation", "none", "important");
    }

    const out = {};
    for (const p of STYLE_PROPS) {
      if (SIZE_PROPS.has(p) && !keepAllSizes && !authored.has(p)) continue;
      if (p === "animation-name" || p === "animation-duration") continue;
      const v = cs.getPropertyValue(p);
      if (v && v !== defaults[p]) out[p] = v;
    }

    if (hadAnim) {
      if (savedInlineAnim) el.style.setProperty("animation", savedInlineAnim);
      else el.style.removeProperty("animation");
      out["animation-name"] = animName;
      out["animation-duration"] = animDuration;
    }

    // border/outline colors default to currentColor, so they "differ" whenever
    // the text color does — drop them when there's no visible border/outline.
    const widths = ["top", "right", "bottom", "left"].map((s) => out[`border-${s}-width`]);
    if (out["border-top-style"] === "none" || widths.every((w) => !w || w === "0px")) {
      delete out["border-top-color"];
    }
    if (!out["outline-style"] || out["outline-style"] === "none") {
      delete out["outline-color"];
      delete out["outline-width"];
      delete out["outline-style"];
    }
    if (out["row-gap"] === out.gap) delete out["row-gap"];
    if (out["column-gap"] === out.gap) delete out["column-gap"];
    // Absolute-position offsets on statically positioned elements are noise.
    if (!out.position) {
      delete out.top; delete out.right; delete out.bottom; delete out.left;
    }
    return out;
  }

  // Author-stylesheet rules for :hover / :focus / :active / :focus-visible on
  // this element. Computed styles can't express these, so we scan stylesheets.
  const PSEUDO_STATES = ["hover", "focus", "active", "focus-visible", "focus-within", "disabled"];

  function pseudoStyles(el) {
    const out = {};
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = sheet.cssRules; // cross-origin sheets throw
      } catch {
        continue;
      }
      collectPseudo(rules, el, out);
    }
    return out;
  }

  function collectPseudo(rules, el, out) {
    for (const rule of rules) {
      // Note: CSSStyleRule also has .cssRules (CSS nesting), so check the
      // rule type before treating it as a grouping rule.
      if (!(rule instanceof CSSStyleRule)) {
        if (rule.cssRules && (rule instanceof CSSMediaRule ? matchMedia(rule.conditionText).matches : true)) {
          collectPseudo(rule.cssRules, el, out);
        }
        continue;
      }
      if (rule.cssRules && rule.cssRules.length) collectPseudo(rule.cssRules, el, out);
      for (const sel of rule.selectorText.split(",")) {
        for (const state of PSEUDO_STATES) {
          if (!sel.includes(":" + state)) continue;
          const stripped = sel.replaceAll(":" + state, "").trim() || "*";
          let matches = false;
          try {
            matches = el.matches(stripped);
          } catch { /* stripping made it invalid */ }
          if (matches) {
            out[state] = out[state] || {};
            for (const p of rule.style) {
              out[state][p] = rule.style.getPropertyValue(p);
            }
          }
        }
      }
    }
  }

  // @keyframes used by the subtree, so animations survive the clone.
  function keyframesFor(names) {
    if (!names.size) return "";
    let css = "";
    for (const sheet of document.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules) {
        if (rule.type === CSSRule.KEYFRAMES_RULE && names.has(rule.name)) {
          css += rule.cssText + "\n";
        }
      }
    }
    return css;
  }

  // ---------------------------------------------------------------------------
  // DOM serialization
  // ---------------------------------------------------------------------------

  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "LINK", "META", "NOSCRIPT", "TEMPLATE"]);
  const KEEP_ATTRS = new Set([
    "src", "srcset", "href", "alt", "title", "placeholder", "type", "value",
    "checked", "disabled", "name", "target", "rel", "role", "for", "rows",
    "cols", "maxlength", "min", "max", "step", "loading", "colspan", "rowspan",
  ]);

  function absolutize(url) {
    try {
      return new URL(url, location.href).href;
    } catch {
      return url;
    }
  }

  function serializeAttrs(el, isSvg) {
    const out = {};
    for (const attr of el.attributes) {
      const n = attr.name;
      if (n === "class" || n === "style" || n === "id" || n.startsWith("on")) continue;
      if (isSvg || KEEP_ATTRS.has(n) || n.startsWith("aria-")) out[n] = attr.value;
    }
    if (el.tagName === "IMG") out.src = absolutize(el.currentSrc || el.src);
    if (out.href) out.href = absolutize(out.href);
    if (out.srcset) delete out.srcset; // currentSrc already resolved
    return out;
  }

  function serializeNode(el, ctx) {
    if (ctx.count >= MAX_NODES) {
      ctx.truncated = true;
      return null;
    }
    ctx.count++;

    const isSvg = el.namespaceURI === "http://www.w3.org/2000/svg";
    const styles = diffStyles(el);
    if (styles.display === "none" || styles.visibility === "hidden") return null;

    const pseudo = pseudoStyles(el);
    if (styles["font-family"]) {
      ctx.fonts.add(styles["font-family"].split(",")[0].trim().replace(/["']/g, ""));
    }
    if (styles["animation-name"] && styles["animation-name"] !== "none") {
      for (const n of styles["animation-name"].split(",")) ctx.animations.add(n.trim());
    }
    if (styles["background-image"] && styles["background-image"].includes("url(")) {
      styles["background-image"] = styles["background-image"].replace(
        /url\((['"]?)(.*?)\1\)/g,
        (_, q, u) => `url("${absolutize(u)}")`
      );
    }

    const node = {
      tag: el.tagName.toLowerCase(),
      svg: isSvg || undefined,
      attrs: serializeAttrs(el, isSvg),
      styles,
      pseudo: Object.keys(pseudo).length ? pseudo : undefined,
      listeners: domListenerHints(el),
      children: [],
    };

    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent.replace(/\s+/g, " ");
        if (text.trim()) node.children.push({ text });
      } else if (child.nodeType === Node.ELEMENT_NODE && !SKIP_TAGS.has(child.tagName)) {
        const c = serializeNode(child, ctx);
        if (c) node.children.push(c);
      }
    }
    return node;
  }

  // ---------------------------------------------------------------------------
  // Framework introspection
  // ---------------------------------------------------------------------------

  function safeSerialize(value, depth = 0, seen = new WeakSet()) {
    if (value === null || value === undefined) return value;
    const t = typeof value;
    if (t === "string") return value.length > 300 ? value.slice(0, 300) + "…" : value;
    if (t === "number" || t === "boolean") return value;
    if (t === "function") {
      const src = String(value);
      return { __fn: src.length > 1200 ? src.slice(0, 1200) + "\n/* …truncated… */" : src };
    }
    if (t !== "object") return String(value);
    if (seen.has(value)) return "[circular]";
    if (depth > 4) return "[deep]";
    seen.add(value);
    if (value instanceof Element) return `[<${value.tagName.toLowerCase()}>]`;
    if (Array.isArray(value)) {
      return value.slice(0, 20).map((v) => safeSerialize(v, depth + 1, seen));
    }
    const out = {};
    let i = 0;
    for (const k of Object.keys(value)) {
      if (i++ > 40) { out["…"] = "more keys"; break; }
      if (k === "children" || k.startsWith("__") || k.startsWith("_owner")) continue;
      try {
        out[k] = safeSerialize(value[k], depth + 1, seen);
      } catch {
        out[k] = "[unserializable]";
      }
    }
    return out;
  }

  function reactFiberOf(el) {
    let cur = el;
    while (cur) {
      const key = Object.keys(cur).find(
        (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")
      );
      if (key) return cur[key];
      cur = cur.parentElement;
    }
    return null;
  }

  function reactHandlersOf(el) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
    if (!key) return null;
    const props = el[key];
    const out = {};
    for (const k of Object.keys(props)) {
      if (/^on[A-Z]/.test(k) && typeof props[k] === "function") {
        out[k] = safeSerialize(props[k]);
      }
    }
    return Object.keys(out).length ? out : null;
  }

  function inspectReact(el) {
    let fiber = reactFiberOf(el);
    if (!fiber) return null;

    // Walk up to the nearest user-defined component (function or class).
    const owners = [];
    let f = fiber;
    while (f && owners.length < 3) {
      const type = f.type;
      if (typeof type === "function") {
        const owner = {
          name: type.displayName || type.name || "Anonymous",
          kind: f.stateNode && f.stateNode.isReactComponent ? "class" : "function",
          props: safeSerialize(f.memoizedProps),
        };
        if (owner.kind === "class" && f.stateNode) {
          owner.state = safeSerialize(f.stateNode.state);
        } else {
          // Function component: walk the hooks linked list.
          const hooks = [];
          let h = f.memoizedState;
          let guard = 0;
          while (h && guard++ < 40) {
            const isState = h.queue && h.queue.dispatch !== undefined;
            hooks.push({
              kind: isState ? "useState/useReducer" : "other",
              value: safeSerialize(h.memoizedState, 2),
            });
            h = h.next;
          }
          if (hooks.length) owner.hooks = hooks;
        }
        owners.push(owner);
      }
      f = f.return;
    }
    return { framework: "react", owners };
  }

  function inspectVue(el) {
    let cur = el;
    while (cur) {
      if (cur.__vueParentComponent) {
        const c = cur.__vueParentComponent;
        return {
          framework: "vue3",
          owners: [{
            name: c.type?.name || c.type?.__name || "Anonymous",
            props: safeSerialize(c.props),
            state: safeSerialize(c.setupState),
            data: safeSerialize(c.data),
          }],
        };
      }
      if (cur.__vue__) {
        const c = cur.__vue__;
        return {
          framework: "vue2",
          owners: [{
            name: c.$options?.name || "Anonymous",
            props: safeSerialize(c.$props),
            state: safeSerialize(c.$data),
          }],
        };
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function inspectAngular(el) {
    const ng = window.ng;
    if (!ng || typeof ng.getComponent !== "function") return null;
    let cur = el;
    while (cur) {
      try {
        const comp = ng.getComponent(cur);
        if (comp) {
          return {
            framework: "angular",
            owners: [{ name: comp.constructor?.name || "Anonymous", state: safeSerialize(comp) }],
          };
        }
      } catch { /* not a component host */ }
      cur = cur.parentElement;
    }
    return null;
  }

  function inspectSvelte(el) {
    let cur = el;
    while (cur) {
      if (cur.__svelte_meta) {
        return { framework: "svelte", owners: [{ name: cur.__svelte_meta.loc?.file || "component" }] };
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function inspectFramework(el) {
    return inspectReact(el) || inspectVue(el) || inspectAngular(el) || inspectSvelte(el) || null;
  }

  // Per-DOM-node handler hints (React attaches via props; others we can only
  // flag from inline attributes or jQuery data).
  function domListenerHints(el) {
    const react = reactHandlersOf(el);
    if (react) return { source: "react-props", handlers: react };
    const inline = {};
    for (const attr of el.attributes) {
      if (attr.name.startsWith("on")) inline[attr.name] = attr.value.slice(0, 400);
    }
    if (Object.keys(inline).length) return { source: "inline", handlers: inline };
    return undefined;
  }

  function detectSiteFramework() {
    if (window.__NEXT_DATA__ || window.next) return "React (Next.js)";
    if (document.querySelector("[data-reactroot], #__next, #root")) {
      const probe = document.querySelector("#root, #__next, [data-reactroot]");
      if (probe && reactFiberOf(probe.firstElementChild || probe)) return "React";
    }
    if (window.__NUXT__) return "Vue (Nuxt)";
    if (document.querySelector("[data-v-app]") || window.Vue) return "Vue";
    if (window.ng || document.querySelector("[ng-version]")) return "Angular";
    if (window.__svelte || window.__SVELTEKIT_EMBEDDED__ || document.querySelector("[data-sveltekit-preload-data]")) return "Svelte";
    return "unknown";
  }

  // ---------------------------------------------------------------------------
  // Element picker overlay
  // ---------------------------------------------------------------------------

  let picking = false;
  let armedAt = 0; // ignore the click that started the pick
  let highlight = null;
  let label = null;

  function ensureOverlay() {
    if (highlight) return;
    highlight = document.createElement("div");
    highlight.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483646;" +
      "background:rgba(56,132,255,.18);outline:2px solid #3884ff;outline-offset:-1px;" +
      "border-radius:2px;transition:all .06s ease;";
    label = document.createElement("div");
    label.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483647;" +
      "background:#0b1220;color:#e6edf7;font:12px/1.6 ui-monospace,monospace;" +
      "padding:2px 8px;border-radius:4px;border:1px solid #3884ff;max-width:60vw;" +
      "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
    document.documentElement.append(highlight, label);
  }

  function labelFor(el) {
    let name = el.tagName.toLowerCase();
    const fw = inspectReact(el) || inspectVue(el);
    if (fw && fw.owners[0]) name = `<${fw.owners[0].name}>  ·  ${name}`;
    const r = el.getBoundingClientRect();
    return `${name}  ${Math.round(r.width)}×${Math.round(r.height)}`;
  }

  function onMove(e) {
    const el = e.target;
    if (!el || el === highlight || el === label || !(el instanceof Element)) return;
    const r = el.getBoundingClientRect();
    highlight.style.top = r.top + "px";
    highlight.style.left = r.left + "px";
    highlight.style.width = r.width + "px";
    highlight.style.height = r.height + "px";
    label.textContent = labelFor(el);
    label.style.top = Math.max(4, r.top - 26) + "px";
    label.style.left = Math.max(4, r.left) + "px";
  }

  function onClick(e) {
    if (!picking) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (performance.now() - armedAt < 200) return; // same click that armed us
    const el = e.target;
    stopPicking();
    if (el instanceof Element) capture(el);
  }

  function onKey(e) {
    if (e.key === "Escape") {
      stopPicking();
      send("CBX_PICK_CANCELLED", null);
    }
  }

  function startPicking() {
    if (picking) return;
    picking = true;
    armedAt = performance.now();
    ensureOverlay();
    highlight.style.display = "block";
    label.style.display = "block";
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("mousedown", swallow, true);
    document.addEventListener("mouseup", swallow, true);
    document.addEventListener("keydown", onKey, true);
  }

  function swallow(e) {
    if (picking) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  function stopPicking() {
    picking = false;
    if (highlight) { highlight.style.display = "none"; label.style.display = "none"; }
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("mousedown", swallow, true);
    document.removeEventListener("mouseup", swallow, true);
    document.removeEventListener("keydown", onKey, true);
  }

  // ---------------------------------------------------------------------------
  // Capture + messaging
  // ---------------------------------------------------------------------------

  function capture(el) {
    try {
      const ctx = { count: 0, truncated: false, fonts: new Set(), animations: new Set() };
      const tree = serializeNode(el, ctx);
      const payload = {
        url: location.href,
        title: document.title,
        siteFramework: detectSiteFramework(),
        component: inspectFramework(el),
        tree,
        keyframesCss: keyframesFor(ctx.animations),
        fonts: [...ctx.fonts],
        truncated: ctx.truncated,
        capturedAt: new Date().toISOString(),
      };
      send("CBX_CAPTURED", payload);
    } catch (err) {
      send("CBX_ERROR", { message: String(err && err.stack || err) });
    } finally {
      if (defaultsFrame) { defaultsFrame.remove(); defaultsFrame = null; defaultsCache.clear(); }
      sizeRuleIndex = null; // page styles may change between captures
    }
  }

  function send(type, payload) {
    window.postMessage({ __cbx: UP, type, payload }, "*");
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.__cbx !== DOWN) return;
    if (e.data.type === "CBX_START_PICK") startPicking();
    if (e.data.type === "CBX_CANCEL_PICK") stopPicking();
  });
})();
