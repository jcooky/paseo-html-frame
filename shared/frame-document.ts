import { PROMPT_MESSAGE_TYPE } from "./show-html";

/**
 * Libraries pages may import by bare name. Pinned so a view renders the same tomorrow. The frame's
 * CSP allows scripts only from `LIBRARY_ORIGIN`, so a page cannot load anything else.
 */
export const LIBRARY_ORIGIN = "https://cdn.jsdelivr.net/npm/";
export const THREE_VERSION = "0.187.0";
export const D3_VERSION = "7.9.2";

export const IMPORT_MAP = {
  imports: {
    three: `${LIBRARY_ORIGIN}three@${THREE_VERSION}/build/three.module.js`,
    "three/addons/": `${LIBRARY_ORIGIN}three@${THREE_VERSION}/examples/jsm/`,
    d3: `${LIBRARY_ORIGIN}d3@${D3_VERSION}/+esm`,
  },
} as const;

export interface FrameTheme {
  background: string;
  surface: string;
  foreground: string;
  muted: string;
  border: string;
  accent: string;
  /** Text and icons on `accent`. */
  accentForeground: string;
  danger: string;
  dark: boolean;
}

const IMPORT_MAP_PATTERN = /<script\b[^>]*\btype\s*=\s*["']?importmap\b/i;
const LEADING_DOCTYPE = /^\s*<!doctype[^>]*>/i;

export interface FrameLayout {
  /** Largest height in px for the page's SVG, image and video elements; they scale down to fit. */
  maxDrawingHeight?: number | undefined;
}

/** The element that carries the agent's page, as JSON, until the frame has a width. */
export const PAGE_ELEMENT_ID = "paseo-html-frame-page";

/**
 * The page the frame loads: theme variables, the import map, `window.paseo`, the page loader, then
 * the agent's HTML as data. Paseo puts its own doctype, CSP and bootstrap before all of this, so a
 * doctype in the agent's HTML would only be a stray token; it is dropped.
 *
 * The frame always sizes to the page, so it never scrolls inside the chat. Drawings are kept to the
 * frame's width, and to `maxDrawingHeight` when the agent gave one.
 */
export function composeFrameHtml(html: string, theme: FrameTheme, layout: FrameLayout = {}): string {
  const body = html.replace(LEADING_DOCTYPE, "");
  const importMap = IMPORT_MAP_PATTERN.test(body)
    ? ""
    : `<script type="importmap">${scriptJson(IMPORT_MAP)}</script>`;
  return (
    themeStyle(theme, layout) +
    importMap +
    bridgeScript(theme) +
    `<script>${PAGE_LOADER}</script>` +
    `<script type="application/json" id="${PAGE_ELEMENT_ID}">${scriptJson(body)}</script>`
  );
}

/**
 * Starts the agent's page once the frame has a width.
 *
 * On web and desktop, HtmlFrame is a sandboxed iframe, which Chromium runs in its own process. The
 * frame's size reaches that process asynchronously, so the page's scripts, through its load event,
 * can run before it does: nothing is laid out yet, and every width, `getBBox()` and `clientWidth`
 * reads 0. The width arrives a moment later with a `resize`. In the app this happened on every view
 * we tried; when the frame was inserted affected only the odds. A page that measures itself as it
 * starts would throw or draw nothing.
 *
 * So the page travels as data, and the loader parses it and inserts it once the body has a
 * laid-out width (`innerWidth` and the root element report the new size a moment before layout);
 * until then the view is empty. Scripts are inserted as new elements, which run: classic scripts in
 * order, each external one loaded before the next script; module and `defer` scripts after them, in
 * order. Listeners for `DOMContentLoaded` and `load`, `window.onload` and `<body onload>` that the
 * page adds after those events fired are called once, from a timer.
 */
const PAGE_LOADER = `(function () {
  var parsed = false, loaded = false, started = false, timer = null, observer = null;
  document.addEventListener("DOMContentLoaded", function () { parsed = true; whenWide(); });
  window.addEventListener("load", function () { loaded = true; });

  function whenWide() {
    if (started || !parsed) return;
    // innerWidth and the root element report the viewport as soon as it changes; the body's width
    // comes from layout, which follows a moment later.
    if (!document.body.clientWidth) {
      if (timer === null) {
        window.addEventListener("resize", whenWide);
        timer = setInterval(whenWide, 100);
        if (typeof ResizeObserver === "function") {
          // Start from a task, not inside the callback: inserting the page there resizes the body
          // that Paseo's own observer watches, and Chromium reports the notification it could not
          // deliver in the same pass as a "ResizeObserver loop" error.
          observer = new ResizeObserver(function () { setTimeout(whenWide, 0); });
          observer.observe(document.body);
        }
      }
      return;
    }
    started = true;
    window.removeEventListener("resize", whenWide);
    if (timer !== null) clearInterval(timer);
    if (observer !== null) observer.disconnect();
    start();
  }

  function start() {
    var source = document.getElementById(${JSON.stringify(PAGE_ELEMENT_ID)});
    if (!source) return;
    var page = new DOMParser().parseFromString(JSON.parse(source.textContent), "text/html");
    source.parentNode.removeChild(source);
    callLateListeners();
    followTheme(page);
    each(page.querySelectorAll("noscript"), function (node) { node.parentNode.removeChild(node); });
    var scripts = [];
    each(page.querySelectorAll("script"), function (script) {
      var mark = page.createComment("");
      script.parentNode.replaceChild(mark, script);
      scripts.push({ script: script, mark: mark });
    });
    copyAttributes(page.documentElement, document.documentElement);
    copyAttributes(page.body, document.body);
    moveChildren(page.head, document.head);
    moveChildren(page.body, document.body);
    var later = [];
    step(0);

    function step(index) {
      for (; index < scripts.length; index++) {
        var entry = scripts[index];
        var script = entry.script;
        var external = script.hasAttribute("src");
        if (isModule(script) || (external && script.hasAttribute("defer") && !script.hasAttribute("async"))) {
          later.push(entry);
          continue;
        }
        var live = revive(script);
        var wait = external && isClassic(script) && !script.hasAttribute("async");
        if (wait) {
          var next = once(step, index + 1);
          live.addEventListener("load", next);
          live.addEventListener("error", next);
        }
        entry.mark.parentNode.replaceChild(live, entry.mark);
        if (wait) return;
      }
      for (var i = 0; i < later.length; i++) {
        later[i].mark.parentNode.replaceChild(revive(later[i].script), later[i].mark);
      }
      if (page.body.hasAttribute("onload") && loaded && typeof window.onload === "function") {
        late(window, "load", window.onload);
      }
    }
  }

  function revive(script) {
    var live = document.createElement("script");
    for (var i = 0; i < script.attributes.length; i++) {
      live.setAttribute(script.attributes[i].name, script.attributes[i].value);
    }
    if (!script.hasAttribute("async")) live.async = false;
    live.text = script.text;
    return live;
  }

  function scriptType(script) {
    return (script.getAttribute("type") || "").trim().toLowerCase();
  }
  function isModule(script) {
    return scriptType(script) === "module";
  }
  function isClassic(script) {
    var type = scriptType(script);
    return type === "" || /^(text|application)\\/(x-)?(java|ecma)script$/.test(type);
  }

  function callLateListeners() {
    var add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, listener) {
      add.apply(this, arguments);
      var target = this;
      if ((type === "DOMContentLoaded" && (target === document || target === window) && parsed) ||
          (type === "load" && target === window && loaded)) {
        late(target, type, listener);
      }
    };
    var onload = descriptor(window, "onload");
    if (onload && onload.get && onload.set && onload.configurable) {
      Object.defineProperty(window, "onload", {
        configurable: true,
        enumerable: onload.enumerable,
        get: function () { return onload.get.call(window); },
        set: function (value) {
          onload.set.call(window, value);
          if (loaded && typeof value === "function") late(window, "load", value);
        }
      });
    }
  }

  // Pages with their own light and dark colors, such as a report a script wrote, follow the app. The
  // root's data-theme says which to use, unless the page names a theme of its own, and
  // prefers-color-scheme, which reports the system's setting, gets the app's. A media query cannot
  // hold a constant, but (grid:0) is true and (grid:1) false on every screen.
  function followTheme(page) {
    var dark = window.paseo.theme.dark;
    var root = page.documentElement;
    if (/^(light|dark)?$/i.test(root.getAttribute("data-theme") || "")) {
      root.setAttribute("data-theme", dark ? "dark" : "light");
    }
    function answer(query) {
      return String(query).replace(/\\(\\s*prefers-color-scheme\\s*:\\s*(dark|light)\\s*\\)/gi, function (_, scheme) {
        return (scheme.toLowerCase() === "dark") === dark ? "(grid:0)" : "(grid:1)";
      });
    }
    each(page.querySelectorAll("style"), function (style) {
      if (style.textContent.indexOf("prefers-color-scheme") >= 0) style.textContent = answer(style.textContent);
    });
    each(page.querySelectorAll("[media]"), function (node) {
      node.setAttribute("media", answer(node.getAttribute("media")));
    });
    var match = window.matchMedia;
    window.matchMedia = function (query) { return match.call(window, answer(query)); };
  }

  function late(target, type, listener) {
    if (!listener) return;
    setTimeout(function () {
      var event = new Event(type);
      if (typeof listener === "function") listener.call(target, event);
      else if (typeof listener.handleEvent === "function") listener.handleEvent(event);
    }, 0);
  }

  function descriptor(object, name) {
    for (var o = object; o; o = Object.getPrototypeOf(o)) {
      var found = Object.getOwnPropertyDescriptor(o, name);
      if (found) return found;
    }
    return undefined;
  }
  function copyAttributes(from, to) {
    for (var i = 0; i < from.attributes.length; i++) {
      var name = from.attributes[i].name;
      if (/^data-paseo/i.test(name)) continue;
      to.setAttribute(name, from.attributes[i].value);
    }
  }
  function moveChildren(from, to) {
    while (from.firstChild) to.appendChild(from.firstChild);
  }
  function each(list, run) {
    for (var i = 0; i < list.length; i++) run(list[i]);
  }
  function once(run, value) {
    var done = false;
    return function () {
      if (done) return;
      done = true;
      run(value);
    };
  }
})();`;

function themeStyle(theme: FrameTheme, layout: FrameLayout): string {
  const vars = [
    ["--paseo-bg", theme.background],
    ["--paseo-surface", theme.surface],
    ["--paseo-fg", theme.foreground],
    ["--paseo-muted", theme.muted],
    ["--paseo-border", theme.border],
    ["--paseo-accent", theme.accent],
    ["--paseo-accent-fg", theme.accentForeground],
    ["--paseo-danger", theme.danger],
  ]
    .map(([name, value]) => `${name}:${cssValue(value)}`)
    .join(";");
  return (
    `<style>:root{color-scheme:${theme.dark ? "dark" : "light"};${vars}}` +
    // On the root only: on the body they would cover a page that styles `html` with its own colors.
    "html,body{margin:0}html{background:var(--paseo-bg);color:var(--paseo-fg);" +
    "font:14px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    // Top alignment drops the descender gap browsers leave under inline drawings.
    "svg,canvas,img,video{max-width:100%;vertical-align:top}" +
    drawingHeightRule(layout.maxDrawingHeight) +
    "</style>"
  );
}

function drawingHeightRule(maxDrawingHeight: number | undefined): string {
  if (maxDrawingHeight === undefined || !Number.isFinite(maxDrawingHeight)) return "";
  const px = Math.max(1, Math.round(maxDrawingHeight));
  // An SVG with a viewBox keeps its aspect ratio inside the shorter box; images and video do too.
  return `svg,img,video{max-height:${px}px}img,video{object-fit:contain}`;
}

function bridgeScript(theme: FrameTheme): string {
  const config = { promptType: PROMPT_MESSAGE_TYPE, theme };
  return (
    "<script>(function(){" +
    `var c=${scriptJson(config)};` +
    "var root=document.documentElement;" +
    "window.paseo={" +
    'platform:root.dataset.paseoPlatform||"web",' +
    "theme:c.theme," +
    // Puts `text` into the user's composer for this agent. The user decides whether to send it.
    "send:function(text){window.parent.postMessage({type:c.promptType,text:String(text)},'*');}" +
    "};" +
    // The name Claude's visualizer uses. Here it also only fills the composer.
    "window.sendPrompt=window.paseo.send;" +
    "})();</script>"
  );
}

/** JSON that cannot close the surrounding script element or open a comment. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/** Theme colors come from the app, but they land in CSS, so keep only color syntax. */
function cssValue(value: string): string {
  return /^[#a-zA-Z0-9(),.%\s-]+$/.test(value) ? value : "initial";
}

/**
 * Chromium reports "ResizeObserver loop completed with undelivered notifications" as a window error
 * when an observer's callback resizes something another observer watches. It only means those
 * notifications wait for the next frame; nothing failed, so the card does not show it as an error.
 */
export function isBenignFrameError(message: string): boolean {
  return /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(message.trim());
}

/** True when a `#rgb`/`#rrggbb` color is dark. Other syntaxes count as light. */
export function isDarkColor(color: string): boolean {
  const hex = color.trim().replace(/^#/, "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : hex.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
  const [r, g, b] = [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.5;
}
