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
  danger: string;
  dark: boolean;
}

const IMPORT_MAP_PATTERN = /<script\b[^>]*\btype\s*=\s*["']?importmap\b/i;
const LEADING_DOCTYPE = /^\s*<!doctype[^>]*>/i;

export interface FrameLayout {
  /** Largest height in px for the page's SVG, image and video elements; they scale down to fit. */
  maxDrawingHeight?: number | undefined;
}

/**
 * The page the frame loads: theme variables, the import map, `window.paseo`, then the agent's
 * HTML. Paseo puts its own doctype, CSP and bootstrap before all of this, so a doctype in the
 * agent's HTML would only be a stray token; it is dropped.
 *
 * The frame always sizes to the page, so it never scrolls inside the chat. Drawings are kept to the
 * frame's width, and to `maxDrawingHeight` when the agent gave one.
 */
export function composeFrameHtml(html: string, theme: FrameTheme, layout: FrameLayout = {}): string {
  const body = html.replace(LEADING_DOCTYPE, "");
  const importMap = IMPORT_MAP_PATTERN.test(body)
    ? ""
    : `<script type="importmap">${scriptJson(IMPORT_MAP)}</script>`;
  return themeStyle(theme, layout) + importMap + bridgeScript(theme) + body;
}

function themeStyle(theme: FrameTheme, layout: FrameLayout): string {
  const vars = [
    ["--paseo-bg", theme.background],
    ["--paseo-surface", theme.surface],
    ["--paseo-fg", theme.foreground],
    ["--paseo-muted", theme.muted],
    ["--paseo-border", theme.border],
    ["--paseo-accent", theme.accent],
    ["--paseo-danger", theme.danger],
  ]
    .map(([name, value]) => `${name}:${cssValue(value)}`)
    .join(";");
  return (
    `<style>:root{color-scheme:${theme.dark ? "dark" : "light"};${vars}}` +
    "html,body{margin:0;background:var(--paseo-bg);color:var(--paseo-fg);" +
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
