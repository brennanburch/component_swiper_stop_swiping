# 📺 Component Descrambler

A Chrome extension that clones components off live websites. Point at any element on a page, click it, and get back:

- **React + Tailwind** — a JSX component with Tailwind classes (arbitrary values where the design doesn't fit the scale), hover/focus states as `hover:`/`focus:` variants, and behavior reconstructed from framework internals.
- **Bootstrap 3.4.1** — a finished, standalone component in the BS3 idiom. Because Bootstrap 3 is a component vocabulary rather than a utility system, the converter *recognizes* components by matching captured styles against BS3's real defaults and palette: clickable padded elements become `.btn` (+ `btn-primary`/`success`/`info`/`warning`/`danger` when the color is within tolerance of the BS3 palette, in which case Bootstrap's own hover/active states take over), white padded boxes with an edge become `.panel`, grey ones `.well`, inputs become `.form-control`, small colored chips `.label label-*`, plus `img-circle`/`img-rounded`/`img-responsive`, `.table`, `.text-muted`, `.text-center`, `.list-unstyled`. Whatever BS3 can't express (flex layout, off-palette colors, animations) is emitted as a small custom-CSS residue after the CDN link so it wins the cascade. Handlers come out as jQuery bindings (`$("#…").on("click", …)`) with the recovered source in a comment — the idiomatic BS3 way — and the doc pulls jQuery 1.12.4 + `bootstrap.min.js` when handlers exist. Note: BS3 output intentionally adopts Bootstrap's typography (font stack) rather than the source site's.
- **Plain HTML + CSS** — a framework-free, pixel-faithful snippet (also powers the live preview; the preview switches to the Bootstrap rendering when that tab is active).
- **Capture JSON** — the raw capture: DOM tree, computed-style diffs, pseudo-state rules, `@keyframes`, framework component names, live props, hook state, and event-handler source.

## How the behavioral clone works

Shipped sites serve compiled, minified code, so behavior can't be copied verbatim — it's reconstructed from what's recoverable at runtime:

- **React**: the fiber tree is walked from the picked element to the nearest user components. Component **names**, **live props**, **`useState` values**, and the **source of attached handlers** (`fn.toString()`, minified) are captured. Handlers are wired to stubs in the output with the original source in a comment; hook values become `useState(...)` initializers.
- **Vue 2/3**: component name, props, `data`/`setupState`.
- **Angular**: component instance state via the `ng` debug API (dev-mode builds only).
- **Svelte**: component file hints (dev builds only).

For anything beyond that, use **"Copy LLM reconstruction prompt"** — it packages the full capture plus the first-pass conversion into a prompt you can paste into Claude, which is very good at un-minifying handler logic and inferring the real state machine.

## Install

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. **Load unpacked** → select this folder
4. Reload any tabs that were already open (content scripts inject on load)

## Use

1. Click the extension icon — the side panel opens
2. Click **Pick element**, hover the page (the label shows the owning React/Vue component when one is found), click the component you want
3. Preview, switch output tabs, **Copy** / **Download**, or grab the LLM prompt

`Esc` cancels picking.

## What it captures (and how)

- **Styles**: computed-style diff against per-tag browser defaults (measured in a hidden iframe), over a curated ~90-property list. Computed `width`/`height` are only kept when the site actually authored them (inline style or a matching rule), so clones stay responsive instead of pixel-frozen.
- **Interactive states**: stylesheets are scanned for `:hover` / `:focus` / `:active` / `:focus-visible` / `:focus-within` / `:disabled` rules matching each element (including inside matching `@media` blocks and CSS nesting).
- **Animations**: `@keyframes` used by the subtree are extracted; running animations are paused during capture so transient values (mid-fade opacity, etc.) don't leak into the clone.
- **Assets**: `img` sources (`currentSrc`, so the actually-loaded responsive variant) and `background-image` URLs are absolutized. Font families are listed in the output header.

Captures are limited to 1,500 nodes (a warning chip appears if truncated). Cross-origin stylesheets can't be read by the browser, so pseudo-states defined in them are missed.

## Layout

```
manifest.json              MV3 manifest
src/background.js          opens the side panel
src/content/bridge.js      isolated-world relay (extension ⇄ page)
src/content/main-world.js  picker overlay + capture engine (runs in page context)
src/panel/                 side panel UI + React/Tailwind + HTML/CSS converters
test/harness.html          standalone test page (serve repo root, open /test/harness.html)
```

The test harness exercises the real capture engine and converters against a live React 18 component without installing the extension:

```bash
python3 -m http.server 8734
```

then open `http://localhost:8734/test/harness.html`.

## A note on use

Cloned markup, styles, text, and images belong to the site you took them from. This is a tool for learning, prototyping, and cloning **your own** projects' components — republishing someone else's design or content wholesale may infringe copyright.
