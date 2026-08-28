// Converts a capture payload into (a) a React + Tailwind component and
// (b) plain HTML + CSS. Loaded by panel.html; exposes window.CBXConvert.
(() => {
  // -------------------------------------------------------------------------
  // Tailwind mapping
  // -------------------------------------------------------------------------

  const FONT_SIZES = { 12: "text-xs", 14: "text-sm", 16: "text-base", 18: "text-lg", 20: "text-xl", 24: "text-2xl", 30: "text-3xl", 36: "text-4xl", 48: "text-5xl", 60: "text-6xl" };
  const WEIGHTS = { 100: "font-thin", 200: "font-extralight", 300: "font-light", 400: "font-normal", 500: "font-medium", 600: "font-semibold", 700: "font-bold", 800: "font-extrabold", 900: "font-black" };
  const RADII = { 0: null, 2: "rounded-sm", 4: "rounded", 6: "rounded-md", 8: "rounded-lg", 12: "rounded-xl", 16: "rounded-2xl", 24: "rounded-3xl" };

  const px = (v) => (v && v.endsWith("px") ? parseFloat(v) : null);
  const arb = (v) => String(v).trim().replace(/\s+/g, "_").replace(/_?,_?/g, ",");

  function toHex(color) {
    const m = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
    if (!m) return null;
    const [, r, g, b, a] = m;
    if (a !== undefined && parseFloat(a) < 1) return null; // keep rgba as arbitrary
    const h = (n) => (+n).toString(16).padStart(2, "0");
    return `#${h(r)}${h(g)}${h(b)}`;
  }

  function colorClass(prefix, value) {
    if (value === "transparent" || value === "rgba(0, 0, 0, 0)") {
      return prefix === "bg" ? "bg-transparent" : `${prefix}-transparent`;
    }
    const hex = toHex(value);
    return `${prefix}-[${hex || arb(value)}]`;
  }

  function spacing(prefix, n) {
    if (n === 0) return `${prefix}-0`;
    if (n < 0) return `-${prefix}-[${Math.abs(n)}px]`;
    return n % 4 === 0 && n <= 96 ? `${prefix}-${n / 4}` : `${prefix}-[${n}px]`;
  }

  // Collapse 4 sides into p / px+py / per-side classes.
  function boxClasses(styles, cssPrefix, twPrefix, out) {
    const sides = ["top", "right", "bottom", "left"].map((s) => {
      const v = styles[`${cssPrefix}-${s}`];
      return v === undefined ? null : px(v);
    });
    if (sides.every((s) => s === null)) return;
    const [t, r, b, l] = sides;
    if (t !== null && t === r && t === b && t === l) {
      out.push(spacing(twPrefix, t));
    } else if (t !== null && r !== null && t === b && r === l) {
      out.push(spacing(twPrefix + "y", t), spacing(twPrefix + "x", r));
    } else {
      const names = ["t", "r", "b", "l"];
      sides.forEach((v, i) => { if (v !== null) out.push(spacing(twPrefix + names[i], v)); });
    }
  }

  function sizeClass(prefix, v) {
    if (v === "100%") return `${prefix}-full`;
    if (v === "auto") return `${prefix}-auto`;
    if (v === "100vw" || v === "100vh") return `${prefix}-screen`;
    if (v === "fit-content") return `${prefix}-fit`;
    const p = px(v);
    if (p !== null && p % 4 === 0 && p <= 384) return `${prefix}-${p / 4}`;
    return `${prefix}-[${arb(v)}]`;
  }

  const ENUM_MAPS = {
    display: { flex: "flex", "inline-flex": "inline-flex", grid: "grid", "inline-grid": "inline-grid", block: "block", "inline-block": "inline-block", inline: "inline", none: "hidden", table: "table", contents: "contents" },
    position: { relative: "relative", absolute: "absolute", fixed: "fixed", sticky: "sticky", static: "static" },
    "flex-direction": { row: "flex-row", column: "flex-col", "row-reverse": "flex-row-reverse", "column-reverse": "flex-col-reverse" },
    "flex-wrap": { wrap: "flex-wrap", "wrap-reverse": "flex-wrap-reverse", nowrap: "flex-nowrap" },
    "justify-content": { "flex-start": "justify-start", "flex-end": "justify-end", center: "justify-center", "space-between": "justify-between", "space-around": "justify-around", "space-evenly": "justify-evenly", start: "justify-start", end: "justify-end" },
    "align-items": { "flex-start": "items-start", "flex-end": "items-end", center: "items-center", baseline: "items-baseline", stretch: "items-stretch", start: "items-start", end: "items-end" },
    "align-self": { "flex-start": "self-start", "flex-end": "self-end", center: "self-center", stretch: "self-stretch" },
    "text-align": { left: "text-left", center: "text-center", right: "text-right", justify: "text-justify" },
    "text-transform": { uppercase: "uppercase", lowercase: "lowercase", capitalize: "capitalize" },
    "text-decoration-line": { underline: "underline", "line-through": "line-through" },
    "font-style": { italic: "italic" },
    "white-space": { nowrap: "whitespace-nowrap", pre: "whitespace-pre", "pre-wrap": "whitespace-pre-wrap" },
    "overflow-x": { hidden: "overflow-x-hidden", auto: "overflow-x-auto", scroll: "overflow-x-scroll" },
    "overflow-y": { hidden: "overflow-y-hidden", auto: "overflow-y-auto", scroll: "overflow-y-scroll" },
    cursor: { pointer: "cursor-pointer", "not-allowed": "cursor-not-allowed", grab: "cursor-grab", text: "cursor-text", default: "cursor-default" },
    "object-fit": { cover: "object-cover", contain: "object-contain", fill: "object-fill" },
    "text-overflow": { ellipsis: "text-ellipsis" },
    "user-select": { none: "select-none" },
    "word-break": { "break-all": "break-all", "break-word": "break-words" },
    "background-clip": { text: "bg-clip-text" },
  };

  function twFromStyles(styles) {
    const classes = [];
    const leftover = {};
    const s = { ...styles };

    // Collapse identical overflow-x/y.
    if (s["overflow-x"] && s["overflow-x"] === s["overflow-y"]) {
      const v = { hidden: "overflow-hidden", auto: "overflow-auto", scroll: "overflow-scroll" }[s["overflow-x"]];
      if (v) { classes.push(v); delete s["overflow-x"]; delete s["overflow-y"]; }
    }

    boxClasses(s, "padding", "p", classes);
    boxClasses(s, "margin", "m", classes);

    // Border radius: uniform → scale, else arbitrary per shorthand.
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"].map((c) => s[`border-${c}-radius`]);
    if (corners.some((c) => c !== undefined)) {
      const [a, b, c, d] = corners.map((v) => v ?? "0px");
      if (a === b && b === c && c === d) {
        const p = px(a);
        if (p !== null && p >= 100) classes.push("rounded-full");
        else if (p !== null && RADII[p] !== undefined) { if (RADII[p]) classes.push(RADII[p]); }
        else classes.push(`rounded-[${arb(a)}]`);
      } else {
        classes.push(`rounded-[${arb(`${a} ${b} ${c} ${d}`)}]`);
      }
    }

    // Borders: uniform width+color assumed common case.
    const bw = ["top", "right", "bottom", "left"].map((side) => s[`border-${side}-width`]).find((v) => v && px(v) > 0);
    if (bw && s["border-top-style"] !== "none") {
      const w = px(bw);
      classes.push(w === 1 ? "border" : `border-[${w}px]`);
      if (s["border-top-color"]) classes.push(colorClass("border", s["border-top-color"]));
      if (s["border-top-style"] && s["border-top-style"] !== "solid") classes.push(`border-${s["border-top-style"]}`);
    }

    for (const [prop, value] of Object.entries(s)) {
      if (prop.startsWith("padding") || prop.startsWith("margin") || prop.startsWith("border-")) continue;
      switch (prop) {
        case "display": case "position": case "flex-direction": case "flex-wrap":
        case "justify-content": case "align-items": case "align-self":
        case "text-align": case "text-transform": case "text-decoration-line":
        case "font-style": case "white-space": case "overflow-x": case "overflow-y":
        case "cursor": case "object-fit": case "text-overflow": case "user-select":
        case "word-break": case "background-clip": {
          const cls = ENUM_MAPS[prop][value];
          if (cls) classes.push(cls);
          break;
        }
        case "width": classes.push(sizeClass("w", value)); break;
        case "height": classes.push(sizeClass("h", value)); break;
        case "min-width": if (value !== "0px" && value !== "auto") classes.push(`min-w-[${arb(value)}]`); break;
        case "min-height": if (value !== "0px" && value !== "auto") classes.push(`min-h-[${arb(value)}]`); break;
        case "max-width": if (value !== "none") classes.push(`max-w-[${arb(value)}]`); break;
        case "max-height": if (value !== "none") classes.push(`max-h-[${arb(value)}]`); break;
        case "gap": { const p = px(value); if (p !== null) classes.push(spacing("gap", p)); break; }
        case "row-gap": { const p = px(value); if (p !== null && value !== s.gap) classes.push(spacing("gap-y", p)); break; }
        case "column-gap": { const p = px(value); if (p !== null && value !== s.gap) classes.push(spacing("gap-x", p)); break; }
        case "flex-grow": if (value === "1") classes.push("grow"); else if (value !== "0") classes.push(`grow-[${value}]`); break;
        case "flex-shrink": if (value === "0") classes.push("shrink-0"); break;
        case "flex-basis": if (value !== "auto") classes.push(`basis-[${arb(value)}]`); break;
        case "order": classes.push(`order-[${value}]`); break;
        case "grid-template-columns": classes.push(`grid-cols-[${arb(value)}]`); break;
        case "grid-template-rows": classes.push(`grid-rows-[${arb(value)}]`); break;
        case "font-size": { const p = px(value); classes.push((p !== null && FONT_SIZES[p]) || `text-[${arb(value)}]`); break; }
        case "font-weight": classes.push(WEIGHTS[value] || `font-[${value}]`); break;
        case "line-height": { const p = px(value); classes.push(p !== null ? `leading-[${p}px]` : `leading-[${arb(value)}]`); break; }
        case "letter-spacing": classes.push(`tracking-[${arb(value)}]`); break;
        case "color": classes.push(colorClass("text", value)); break;
        case "background-color": classes.push(colorClass("bg", value)); break;
        case "box-shadow": if (value !== "none") classes.push(`shadow-[${arb(value)}]`); break;
        case "text-shadow": leftover[prop] = value; break;
        case "opacity": { const o = Math.round(parseFloat(value) * 100); classes.push(o % 5 === 0 ? `opacity-${o}` : `opacity-[${value}]`); break; }
        case "z-index": classes.push(`z-[${value}]`); break;
        case "top": case "right": case "bottom": case "left": {
          const p = px(value);
          if (value === "0px") classes.push(`${prop}-0`);
          else if (p !== null) classes.push(`${prop}-[${p}px]`);
          else if (value !== "auto") classes.push(`${prop}-[${arb(value)}]`);
          break;
        }
        case "transition-property":
          if (value !== "all" && value !== "none") classes.push(`transition-[${arb(value)}]`);
          else if (value === "all") classes.push("transition-all");
          break;
        case "transition-duration": { const ms = Math.round(parseFloat(value) * (value.endsWith("ms") ? 1 : 1000)); if (ms > 0) classes.push(`duration-[${ms}ms]`); break; }
        case "transition-timing-function": if (value !== "ease") classes.push(`ease-[${arb(value)}]`); break;
        case "aspect-ratio": if (value !== "auto") classes.push(`aspect-[${arb(value)}]`); break;
        case "visibility": if (value === "hidden") classes.push("invisible"); break;
        case "font-family": case "box-sizing": case "vertical-align":
        case "list-style-type": case "animation-name": case "animation-duration":
        case "outline-width": case "outline-style": case "outline-color":
        case "background-size": case "background-position": case "background-repeat":
        case "grid-column": case "grid-row": case "align-content":
          // Low-signal as utilities or better expressed raw; keep the important ones in style.
          if (prop === "font-family") { /* handled at root via note */ }
          else if (prop === "box-sizing" && value === "border-box") { /* tailwind default */ }
          else if (prop.startsWith("background-") && s["background-image"]) leftover[prop] = value;
          else if (prop === "grid-column" || prop === "grid-row" || prop === "align-content") leftover[prop] = value;
          else if (prop.startsWith("animation")) leftover[prop] = value;
          break;
        default:
          leftover[prop] = value;
      }
    }
    return { classes: dedupe(classes), leftover };
  }

  const dedupe = (arr) => [...new Set(arr)];

  // -------------------------------------------------------------------------
  // JSX generation
  // -------------------------------------------------------------------------

  const ATTR_TO_JSX = { class: "className", for: "htmlFor", tabindex: "tabIndex", maxlength: "maxLength", colspan: "colSpan", rowspan: "rowSpan", value: "defaultValue", checked: "defaultChecked" };

  function jsxAttrName(name, isSvg) {
    if (ATTR_TO_JSX[name]) return ATTR_TO_JSX[name];
    if (name.startsWith("aria-") || name.startsWith("data-")) return name;
    if (isSvg && name.includes("-")) return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return name;
  }

  function styleObjLiteral(obj, indent) {
    const entries = Object.entries(obj).map(([k, v]) => {
      const key = k.startsWith("-") ? `"${k}"` : k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return `${indent}  ${key}: ${JSON.stringify(v)},`;
    });
    return `{{\n${entries.join("\n")}\n${indent}}}`;
  }

  // hover/focus diffs → prefixed Tailwind classes.
  function pseudoClasses(pseudo) {
    const out = [];
    for (const [state, styles] of Object.entries(pseudo || {})) {
      const prefix = state === "focus-visible" ? "focus-visible" : state === "focus-within" ? "focus-within" : state;
      const { classes } = twFromStyles(styles);
      for (const c of classes) out.push(`${prefix}:${c}`);
    }
    return out;
  }

  const handlerNotes = [];

  function nodeToJsx(node, indent) {
    if (node.text !== undefined) {
      const t = node.text;
      return /[{}<>]/.test(t) ? `${indent}{${JSON.stringify(t)}}` : indent + t.trim();
    }
    const isSvg = !!node.svg;
    const { classes, leftover } = twFromStyles(node.styles || {});
    classes.push(...pseudoClasses(node.pseudo));

    const attrs = [];
    if (classes.length) attrs.push(`className="${classes.join(" ")}"`);
    for (const [name, value] of Object.entries(node.attrs || {})) {
      const jsxName = jsxAttrName(name, isSvg);
      if (value === "" || value === name) attrs.push(jsxName);
      else attrs.push(`${jsxName}=${JSON.stringify(value)}`);
    }
    if (Object.keys(leftover).length) attrs.push(`style=${styleObjLiteral(leftover, indent)}`);

    // Handlers recovered from framework props → wire to stubs.
    if (node.listeners && node.listeners.source === "react-props") {
      for (const evt of Object.keys(node.listeners.handlers)) {
        const stub = `handle${evt.slice(2)}`;
        attrs.push(`${evt}={${stub}}`);
        const src = node.listeners.handlers[evt].__fn || "";
        handlerNotes.push({ stub, evt, src });
      }
    }

    const tag = node.tag;
    const open = attrs.length ? `<${tag} ${attrs.join(" ")}` : `<${tag}`;
    const children = (node.children || []).map((c) => nodeToJsx(c, indent + "  ")).filter(Boolean);

    if (!children.length) {
      return `${indent}${open} />`;
    }
    return `${indent}${open}>\n${children.join("\n")}\n${indent}</${tag}>`;
  }

  function pascalCase(name) {
    const cleaned = String(name || "").replace(/[^a-zA-Z0-9]+/g, " ").trim();
    if (!cleaned) return "ClonedComponent";
    return cleaned.split(" ").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  }

  function toReact(capture) {
    handlerNotes.length = 0;
    const owner = capture.component?.owners?.[0];
    const name = pascalCase(owner?.name && owner.name !== "Anonymous" ? owner.name : capture.tree?.tag + "Component");

    const jsxBody = nodeToJsx(capture.tree, "    ");

    // Reconstruct state stubs from captured hooks / class state / vue data.
    const stateLines = [];
    if (owner?.hooks) {
      let i = 0;
      for (const h of owner.hooks) {
        if (h.kind !== "useState/useReducer") continue;
        const v = h.value && h.value.__fn ? null : h.value;
        stateLines.push(`  const [state${i}, setState${i}] = useState(${JSON.stringify(v ?? null)}); // captured live value`);
        i++;
      }
    } else if (owner?.state && typeof owner.state === "object") {
      for (const [k, v] of Object.entries(owner.state)) {
        if (v && v.__fn) continue;
        stateLines.push(`  const [${k}, set${pascalCase(k)}] = useState(${JSON.stringify(v)}); // from captured ${capture.component.framework} state`);
      }
    }

    const seenStubs = new Set();
    const handlerLines = [];
    for (const { stub, src } of handlerNotes) {
      if (seenStubs.has(stub)) continue;
      seenStubs.add(stub);
      const commented = src
        ? src.split("\n").map((l) => "    // " + l).join("\n")
        : "    // (source not recoverable)";
      handlerLines.push(
        `  const ${stub} = () => {\n    // TODO: reconstructed from the original (minified) handler:\n${commented}\n  };`
      );
    }

    const propsNote = owner?.props && Object.keys(owner.props).length
      ? `\n/*\nCaptured live props of <${owner.name}> — consider promoting these to component props:\n${JSON.stringify(owner.props, null, 2).slice(0, 2000)}\n*/\n`
      : "";

    const needsState = stateLines.length > 0;
    const importLine = needsState ? `import { useState } from "react";\n\n` : "";

    const header =
      `// ${name} — cloned from ${capture.url}\n` +
      `// Source framework: ${capture.siteFramework}` +
      (capture.component ? ` (component: ${owner?.name || "?"})` : "") + "\n" +
      (capture.fonts?.length ? `// Fonts used on the original: ${capture.fonts.join(", ")}\n` : "") +
      (capture.truncated ? `// WARNING: capture hit the node limit; subtree was truncated.\n` : "") +
      (capture.keyframesCss ? `// NOTE: original uses CSS @keyframes — see accompanying CSS output.\n` : "");

    const body = [
      ...stateLines,
      ...(stateLines.length ? [""] : []),
      ...handlerLines,
      ...(handlerLines.length ? [""] : []),
      `  return (\n${jsxBody.replace(/^ {4}/, "    ")}\n  );`,
    ].join("\n");

    return {
      name,
      code: `${header}${importLine}${propsNote}export default function ${name}() {\n${body}\n}\n`,
    };
  }

  // -------------------------------------------------------------------------
  // Plain HTML + CSS generation (also used for the live preview)
  // -------------------------------------------------------------------------

  function toHtmlCss(capture) {
    let counter = 0;
    const cssRules = [];

    function walk(node, indent) {
      if (node.text !== undefined) return indent + escapeHtml(node.text);
      const cls = `cbx-${counter++}`;
      const decls = Object.entries(node.styles || {})
        .map(([p, v]) => `  ${p}: ${v};`).join("\n");
      if (decls) cssRules.push(`.${cls} {\n${decls}\n}`);
      for (const [state, styles] of Object.entries(node.pseudo || {})) {
        const d = Object.entries(styles).map(([p, v]) => `  ${p}: ${v};`).join("\n");
        if (d) cssRules.push(`.${cls}:${state} {\n${d}\n}`);
      }
      const attrs = Object.entries(node.attrs || {})
        .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join("");
      const open = `<${node.tag} class="${cls}"${attrs}>`;
      const kids = (node.children || []).map((c) => walk(c, indent + "  "));
      const VOID = new Set(["img", "br", "hr", "input", "source", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "use"]);
      if (VOID.has(node.tag)) return `${indent}<${node.tag} class="${cls}"${attrs} />`;
      if (!kids.length) return `${indent}${open}</${node.tag}>`;
      return `${indent}${open}\n${kids.join("\n")}\n${indent}</${node.tag}>`;
    }

    const html = walk(capture.tree, "");
    const css = cssRules.join("\n\n") + (capture.keyframesCss ? "\n\n" + capture.keyframesCss : "");
    return { html, css };
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // -------------------------------------------------------------------------
  // Bootstrap 3.4.1 generation
  //
  // Bootstrap 3 is a component vocabulary, not a utility system, so this
  // converter *recognizes* components: captured styles are matched against
  // BS3's actual default values (btn paddings, panel borders, the color
  // palette) and replaced with the corresponding classes. Whatever BS3 can't
  // express (flex layout, off-palette colors, animations) becomes a small
  // custom-CSS residue emitted after the CDN link so it wins the cascade.
  // Handlers are emitted as jQuery bindings — the idiomatic BS3 way.
  // -------------------------------------------------------------------------

  const BS_CDN_CSS = "https://stackpath.bootstrapcdn.com/bootstrap/3.4.1/css/bootstrap.min.css";
  const BS_CDN_JS = "https://stackpath.bootstrapcdn.com/bootstrap/3.4.1/js/bootstrap.min.js";
  const JQUERY_CDN = "https://code.jquery.com/jquery-1.12.4.min.js";

  const BS_VARIANTS = [
    { name: "primary", bg: [51, 122, 183] },
    { name: "success", bg: [92, 184, 92] },
    { name: "info", bg: [91, 192, 222] },
    { name: "warning", bg: [240, 173, 78] },
    { name: "danger", bg: [217, 83, 79] },
  ];

  function parseRgb(v) {
    const m = String(v || "").match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }

  function colorDist(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  function bsVariant(bgValue) {
    const rgb = parseRgb(bgValue);
    if (!rgb) return null;
    let best = null, bestD = Infinity;
    for (const v of BS_VARIANTS) {
      const d = colorDist(rgb, v.bg);
      if (d < bestD) { bestD = d; best = v.name; }
    }
    return bestD < 60 ? best : null;
  }

  function toBootstrap(capture) {
    let counter = 0;
    const cssRules = [];
    const handlers = [];

    const pxOf = (v) => (v && String(v).endsWith("px") ? parseFloat(v) : NaN);
    const nearPx = (v, expected, tol = 3) => Math.abs(pxOf(v) - expected) <= tol;
    const isNearColor = (v, rgb, tol = 25) => {
      const c = parseRgb(v);
      return c ? colorDist(c, rgb) <= tol : false;
    };

    function walk(node, indent) {
      if (node.text !== undefined) return indent + escapeHtml(node.text);

      const s = { ...node.styles };
      const pseudo = JSON.parse(JSON.stringify(node.pseudo || {}));
      const classes = [];
      const del = (...props) => props.forEach((p) => delete s[p]);
      const delNear = (prop, expected, tol) => { if (nearPx(s[prop], expected, tol)) del(prop); };
      const delBorders = () => del(
        "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
        "border-top-style", "border-top-color"
      );
      const delRadii = () => del(
        "border-top-left-radius", "border-top-right-radius",
        "border-bottom-right-radius", "border-bottom-left-radius"
      );
      const tag = node.tag;

      // Bootstrap owns typography in this output; the clone adopts its stack.
      del("font-family", "-webkit-line-clamp", "-webkit-box-orient", "box-sizing");

      // --- component recognition, most specific first -----------------------
      const looksClickable = s.cursor === "pointer" && s["background-color"] &&
        (s["padding-left"] || s["padding-top"]);
      const smallText = pxOf(s["font-size"]) <= 12;

      if (tag === "input" || tag === "textarea" || tag === "select") {
        // Go fully idiomatic for form controls: adopt the BS3 look.
        classes.push("form-control");
        del("display", "width", "height", "padding-top", "padding-right",
          "padding-bottom", "padding-left", "font-size", "line-height", "color",
          "background-color", "box-shadow", "transition-property",
          "transition-duration", "transition-timing-function");
        delBorders(); delRadii();
      } else if (tag === "table") {
        classes.push("table");
        del("width", "border-top-color");
      } else if (tag === "img") {
        const r = pxOf(s["border-top-left-radius"]);
        if (s["border-top-left-radius"] && (String(s["border-top-left-radius"]).includes("%") || r >= 90)) {
          classes.push("img-circle"); delRadii();
        } else if (r >= 3) {
          classes.push("img-rounded"); delRadii();
        }
        if (s.width === "100%" || s["max-width"] === "100%") {
          classes.push("img-responsive"); del("width", "max-width", "height", "display");
        }
      } else if ((tag === "span" || tag === "small") && smallText && s["background-color"] && s["padding-left"]) {
        // Small inline chip → .label
        const variant = bsVariant(s["background-color"]);
        classes.push("label", "label-" + (variant || "default"));
        if (variant) del("background-color", "color");
        del("display", "padding-top", "padding-right", "padding-bottom", "padding-left",
          "font-size", "font-weight", "line-height", "text-transform");
        delRadii();
      } else if (tag === "button" || ((tag === "a" || tag === "div" || tag === "span") && looksClickable)) {
        classes.push("btn");
        const variant = bsVariant(s["background-color"]);
        classes.push("btn-" + (variant || "default"));
        if (variant) {
          del("background-color", "color");
          delBorders();
          // BS supplies the darkened hover/active states for its variants.
          if (pseudo.hover) { delete pseudo.hover["background-color"]; delete pseudo.hover["border-color"]; delete pseudo.hover.color; }
          if (pseudo.active) { delete pseudo.active["background-color"]; delete pseudo.active.color; }
        }
        // No variant match: keep captured border styles (zero widths included)
        // as residue — they must override .btn-default's #ccc border.
        const fs = pxOf(s["font-size"]);
        const size = fs >= 17 ? { cls: "btn-lg", p: [10, 16], fs: 18, r: 6 }
          : fs <= 13 ? { cls: "btn-sm", p: [5, 10], fs: 12, r: 3 }
          : { cls: null, p: [6, 12], fs: 14, r: 4 };
        if (size.cls) classes.push(size.cls);
        delNear("padding-top", size.p[0]); delNear("padding-bottom", size.p[0]);
        delNear("padding-left", size.p[1]); delNear("padding-right", size.p[1]);
        delNear("font-size", size.fs, 1);
        if (nearPx(s["border-top-left-radius"], size.r, 2)) delRadii();
        if (s.display === "block" || s.width === "100%") { classes.push("btn-block"); del("width"); }
        if (s.display === "inline-block" || s.display === "block") del("display");
        del("cursor", "line-height");
        if (s["text-align"] === "center") del("text-align");
        if (s["font-weight"] === "400" || s["font-weight"] === "normal") del("font-weight");
      } else if ((tag === "div" || tag === "section" || tag === "article") && s["background-color"]) {
        const bg = parseRgb(s["background-color"]);
        const hasEdge = s["box-shadow"] || pxOf(s["border-top-width"]) > 0;
        const padded = pxOf(s["padding-top"]) >= 8;
        if (bg && bg.every((c) => c >= 250) && hasEdge && padded) {
          // White padded box with an edge → .panel
          classes.push("panel", "panel-default");
          del("background-color");
          if (isNearColor(s["border-top-color"], [221, 221, 221]) && nearPx(s["border-top-width"], 1, 0)) delBorders();
          if (nearPx(s["border-top-left-radius"], 4, 2)) delRadii();
          if (!("margin-bottom" in s)) s["margin-bottom"] = "0"; // undo .panel's 20px
        } else if (bg && bg.every((c) => c >= 235 && c <= 250) && padded) {
          // Grey padded box → .well
          classes.push("well");
          del("background-color");
          delNear("padding-top", 19, 4); delNear("padding-right", 19, 4);
          delNear("padding-bottom", 19, 4); delNear("padding-left", 19, 4);
          if (isNearColor(s["border-top-color"], [227, 227, 227])) delBorders();
          if (nearPx(s["border-top-left-radius"], 4, 2)) delRadii();
          if (!("margin-bottom" in s)) s["margin-bottom"] = "0";
        }
      }

      // Generic text helpers (apply to anything not consumed above).
      if (s["text-align"] === "center") { classes.push("text-center"); del("text-align"); }
      else if (s["text-align"] === "right") { classes.push("text-right"); del("text-align"); }
      else if (s["text-align"] === "justify") { classes.push("text-justify"); del("text-align"); }
      if (s.color && isNearColor(s.color, [119, 119, 119], 20) && !classes.length) {
        classes.push("text-muted"); del("color");
      }
      if (tag === "ul" && s["list-style-type"] === "none") {
        classes.push("list-unstyled");
        del("list-style-type", "padding-left", "margin-top", "margin-bottom");
      }

      // --- residue: whatever Bootstrap can't express ------------------------
      const hasPseudo = Object.values(pseudo).some((p) => Object.keys(p).length);
      let customCls = null;
      if (Object.keys(s).length || hasPseudo) {
        customCls = `cbx-bs-${counter}`;
        const decls = Object.entries(s).map(([p, v]) => `  ${p}: ${v};`).join("\n");
        if (decls) cssRules.push(`.${customCls} {\n${decls}\n}`);
        for (const [state, styles] of Object.entries(pseudo)) {
          const d = Object.entries(styles).map(([p, v]) => `  ${p}: ${v};`).join("\n");
          if (d) cssRules.push(`.${customCls}:${state} {\n${d}\n}`);
        }
        classes.push(customCls);
      }
      counter++;

      // --- handlers → jQuery ------------------------------------------------
      let idAttr = "";
      if (node.listeners && node.listeners.source === "react-props") {
        const id = `cbx-el-${counter}`;
        idAttr = ` id="${id}"`;
        for (const [evt, fn] of Object.entries(node.listeners.handlers)) {
          handlers.push({ id, event: evt.slice(2).toLowerCase(), src: fn.__fn || "" });
        }
      }

      const attrs = Object.entries(node.attrs || {})
        .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join("");
      const clsAttr = classes.length ? ` class="${classes.join(" ")}"` : "";
      const VOID = new Set(["img", "br", "hr", "input", "source", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "use"]);
      if (VOID.has(tag)) return `${indent}<${tag}${idAttr}${clsAttr}${attrs} />`;
      const kids = (node.children || []).map((c) => walk(c, indent + "  "));
      const open = `<${tag}${idAttr}${clsAttr}${attrs}>`;
      if (!kids.length) return `${indent}${open}</${tag}>`;
      return `${indent}${open}\n${kids.join("\n")}\n${indent}</${tag}>`;
    }

    const markup = walk(capture.tree, "");
    const customCss = cssRules.join("\n\n") +
      (capture.keyframesCss ? "\n\n" + capture.keyframesCss : "");

    let scripts = "";
    if (handlers.length) {
      const bindings = handlers.map(({ id, event, src }) => {
        const comment = src
          ? src.split("\n").map((l) => "    // " + l).join("\n")
          : "    // (source not recoverable)";
        return `  $("#${id}").on("${event}", function () {\n    // TODO: reconstructed from the original (minified) handler:\n${comment}\n  });`;
      }).join("\n\n");
      scripts =
        `\n<script src="${JQUERY_CDN}"></script>\n` +
        `<script src="${BS_CDN_JS}"></script>\n` +
        `<script>\n$(function () {\n${bindings}\n});\n</script>\n`;
    }

    const doc =
      `<!-- Cloned from ${capture.url} — rebuilt as a Bootstrap 3.4.1 component -->\n` +
      `<link rel="stylesheet" href="${BS_CDN_CSS}">\n\n` +
      markup + "\n" +
      (customCss.trim()
        ? `\n<style>\n/* Residue Bootstrap 3 can't express (flex layout, exact colors, animations) */\n${customCss}\n</style>\n`
        : "") +
      scripts;

    return { doc, markup, css: customCss };
  }

  // -------------------------------------------------------------------------
  // LLM reconstruction prompt
  // -------------------------------------------------------------------------

  function toLlmPrompt(capture, reactCode) {
    return `I captured a UI component from ${capture.url} (built with ${capture.siteFramework}) using a browser extension. Below is (1) the full capture: DOM tree with computed-style diffs, hover/focus CSS states, recovered framework component names, live props, hook state, and the minified source of attached event handlers; and (2) a first-pass mechanical conversion to React + Tailwind.

Please reconstruct this as a clean, idiomatic, fully functional React component:
- Infer real state variables and handler logic from the minified handler sources and captured hook values; give them meaningful names.
- Replace hardcoded captured values with sensible props where the captured live props suggest the component is parameterized.
- Keep the visual output pixel-faithful to the captured styles (Tailwind preferred, arbitrary values allowed).
- Note any behavior you had to guess at.

=== CAPTURE JSON ===
${JSON.stringify(capture, null, 1)}

=== FIRST-PASS CONVERSION ===
${reactCode}`;
  }

  window.CBXConvert = { toReact, toHtmlCss, toBootstrap, toLlmPrompt };
})();
