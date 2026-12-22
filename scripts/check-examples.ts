/**
 * Renders every page in examples/ the way Paseo's web and desktop HtmlFrame does: an
 * `allow-scripts` sandboxed iframe whose srcdoc starts with Paseo's CSP, then this plugin's
 * prelude, then the page. Fails on script errors, CSP refusals, missing renders or a page that can
 * reach the network. Writes screenshots for a human look.
 *
 *   npm run check:examples                      # Chromium from ~/.cache/ms-playwright
 *   CHROMIUM=/path/to/chrome OUT=/tmp/x npm run check:examples
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { type Page, chromium } from "playwright-core";
import { type FrameLayout, type FrameTheme, LIBRARY_ORIGIN, composeFrameHtml } from "../shared/frame-document";
import { PROMPT_MESSAGE_TYPE } from "../shared/show-html";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = process.env.OUT ?? path.join(os.tmpdir(), "paseo-html-frame-check");

const THEMES: Record<string, FrameTheme> = {
  dark: {
    background: "#101014",
    surface: "#18181c",
    foreground: "#f4f4f5",
    muted: "#a1a1aa",
    border: "#2e2e33",
    accent: "#3b82f6",
    accentForeground: "#ffffff",
    danger: "#ef4444",
    dark: true,
  },
  light: {
    background: "#ffffff",
    surface: "#f4f4f5",
    foreground: "#18181b",
    muted: "#52525b",
    border: "#e4e4e7",
    accent: "#2563eb",
    accentForeground: "#ffffff",
    danger: "#dc2626",
    dark: false,
  },
};

/** Mirrors buildPreviewPolicy in getpaseo/paseo packages/app/src/file-panels/html-preview-csp.ts. */
function previewPolicy(resources: readonly string[]): string {
  const extra = resources.length > 0 ? ` ${resources.join(" ")}` : "";
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' blob:${extra}`,
    `style-src 'unsafe-inline'${extra}`,
    `img-src data: blob:${extra}`,
    `font-src data:${extra}`,
    `media-src data: blob:${extra}`,
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "object-src 'none'",
  ].join("; ");
}

/**
 * Stands in for the parts of Paseo's frame bootstrap that matter here: it reports window errors to
 * the host, as Paseo does (including the ResizeObserver loop notices Chromium never logs to the
 * console), and observes the root and body for auto height, as Paseo does.
 */
const HOST_BOOTSTRAP = `<script>(function () {
  addEventListener("error", function (e) { parent.postMessage({ frameError: e.message || "Script error" }, "*"); });
  if (typeof ResizeObserver !== "function") return;
  var observer = new ResizeObserver(function () {});
  observer.observe(document.documentElement);
  document.addEventListener("DOMContentLoaded", function () { observer.observe(document.body); });
})();</script>`;

function frameDocument(page: string, theme: FrameTheme, layout: FrameLayout = {}): string {
  return (
    "<!doctype html>" +
    `<meta http-equiv="Content-Security-Policy" content="${previewPolicy([LIBRARY_ORIGIN])}">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    "<style>html{-webkit-text-size-adjust:100%}</style>" +
    HOST_BOOTSTRAP +
    composeFrameHtml(page, theme, layout)
  );
}

/** Errors the frame reported to the host, as the card would see them through HtmlFrame's onError. */
async function frameErrors(page: Page): Promise<string[]> {
  const messages = (await page.evaluate("window.__messages")) as unknown[];
  return messages
    .map((m) => (typeof m === "object" && m !== null ? (m as { frameError?: unknown }).frameError : undefined))
    .filter((m): m is string => typeof m === "string")
    .map((m) => `frame error: ${m}`);
}

/**
 * Builds a new sandboxed iframe as HtmlFrame does on web and desktop, `srcdoc` first. Chromium runs
 * it in its own process and its size arrives asynchronously, so the page often runs, through its
 * load event, before it has a width: every width reads 0 until a resize a moment later.
 */
function hostDocument(srcdoc: string, background: string, width = 720): string {
  return `<!doctype html><body style="margin:0;background:${background}">
<script>
  window.__messages = [];
  const frame = document.createElement("iframe");
  frame.id = "f";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "display:block;width:${width}px;height:540px;border:0";
  frame.srcdoc = ${JSON.stringify(srcdoc).replace(/</g, "\\u003c")};
  addEventListener("message", (e) => { if (e.source === frame.contentWindow) window.__messages.push(e.data); });
  document.body.appendChild(frame);
</script></body>`;
}

function findChromium(): string {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const cache = path.join(os.homedir(), ".cache", "ms-playwright");
  for (const candidate of ["chromium-1243", "chromium-1234", "chromium-1194"]) {
    const bin = path.join(cache, candidate, "chrome-linux64", "chrome");
    if (existsSync(bin)) return bin;
  }
  throw new Error("No Chromium found. Set CHROMIUM=/path/to/chrome.");
}

async function frameOf(page: Page) {
  const frame = await (await page.waitForSelector("#f", { state: "attached" })).contentFrame();
  if (!frame) throw new Error("frame did not attach");
  return frame;
}

interface Result {
  name: string;
  problems: string[];
}

async function checkExample(page: Page, name: string, html: string, themeName: string): Promise<Result> {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));

  const theme = THEMES[themeName]!;
  await page.setContent(hostDocument(frameDocument(html, theme), theme.background));
  const frame = await frameOf(page);
  try {
    await frame.waitForFunction('document.documentElement.dataset.ready === "1"', undefined, {
      timeout: 30_000,
    });
  } catch {
    problems.push("page never set data-ready");
  }
  // A click in the middle of the view should hand a prompt to the host. Click before the
  // screenshot: after an element screenshot at deviceScaleFactor 2, Playwright's clicks into the
  // iframe land at half the coordinates.
  const target = (await frame.$("svg rect[fill='transparent']")) ?? (await frame.$("canvas"));
  if (target) {
    await target.click();
    await page.waitForTimeout(300);
    if (process.env.DEBUG) {
      const probe = await frame.evaluate('document.getElementById("probe")?.textContent ?? "(no #probe)"');
      console.log(`  probe after click: ${probe}`);
    }
    const messages = (await page.evaluate("window.__messages")) as unknown[];
    const prompt = messages.find(
      (m) => typeof m === "object" && m !== null && (m as { type?: unknown }).type === PROMPT_MESSAGE_TYPE,
    );
    if (!prompt) problems.push("click did not post a prompt message");
  }
  problems.push(...(await frameErrors(page)));
  const shot = path.join(OUT, `${name}-${themeName}.png`);
  await page.locator("#f").screenshot({ path: shot });
  console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${name} (${themeName}) -> ${shot}`);
  return { name: `${name} (${themeName})`, problems };
}

async function checkSandbox(page: Page): Promise<Result> {
  const probe = `<script>
    fetch("https://example.com/").then(() => parent.postMessage({ net: "open" }, "*"), () => parent.postMessage({ net: "blocked" }, "*"));
    try { localStorage.setItem("x", "1"); parent.postMessage({ storage: "open" }, "*"); } catch { parent.postMessage({ storage: "blocked" }, "*"); }
  </script>`;
  await page.setContent(hostDocument(frameDocument(probe, THEMES.dark!), "#000"));
  await page.waitForTimeout(1500);
  const messages = (await page.evaluate("window.__messages")) as Record<string, string>[];
  const problems: string[] = [];
  if (!messages.some((m) => m.net === "blocked")) problems.push("network was not blocked");
  if (!messages.some((m) => m.storage === "blocked")) problems.push("storage was not blocked");
  console.log(`${problems.length === 0 ? "ok  " : "FAIL"} sandbox blocks network and storage`);
  return { name: "sandbox", problems };
}

/** The smoke-test SVG from the README, in a chat column as wide as the one in the bug report. */
const SMOKE_SVG =
  '<svg viewBox="0 0 300 120" width="100%"><circle cx="60" cy="60" r="40" fill="var(--paseo-accent)"/></svg>';

async function checkFit(page: Page, maxDrawingHeight: number | undefined): Promise<Result> {
  const name = `fit (cap ${maxDrawingHeight ?? "none"})`;
  await page.setContent(hostDocument(frameDocument(SMOKE_SVG, THEMES.dark!, { maxDrawingHeight }), "#000", 850));
  const frame = await frameOf(page);
  await frame.waitForSelector("svg");
  const size = (await frame.evaluate(
    "(() => { const r = document.querySelector('svg').getBoundingClientRect(); const d = document.documentElement; return { svg: r.height, width: r.width, content: Math.ceil(document.body.getBoundingClientRect().height), overflowX: d.scrollWidth - d.clientWidth }; })()",
  )) as { svg: number; width: number; content: number; overflowX: number };
  const problems: string[] = [];
  const expected = maxDrawingHeight ?? (850 * 120) / 300;
  if (Math.abs(size.svg - expected) > 1) problems.push(`svg is ${size.svg}px tall, expected ${expected}`);
  if (size.content > expected + 1) problems.push(`page is ${size.content}px tall, more than its drawing`);
  if (size.overflowX > 0) problems.push(`page overflows sideways by ${size.overflowX}px`);
  console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${name}: svg ${size.width}x${size.svg}, page ${size.content}px`);
  return { name, problems };
}

/** Sizes a canvas from the page width once, as it starts. */
const MEASURE_ONCE = `<canvas id="c" style="width:100%;height:60px;display:block"></canvas><p id="s">pending</p>
<script>
  const c = document.getElementById("c");
  const w = c.clientWidth;
  c.width = w; c.height = 60;
  c.getContext("2d").createImageData(w, 60);
  document.getElementById("s").textContent = "drawn at " + w;
</script>`;

/** Sizes the same canvas from a ResizeObserver, the pattern the guide asks for. */
const MEASURE_ON_RESIZE = `<canvas id="c" style="width:100%;height:60px;display:block"></canvas><p id="s">pending</p>
<script>
  const c = document.getElementById("c");
  new ResizeObserver(() => {
    const w = c.clientWidth;
    if (w === 0) return;
    c.width = w; c.height = 60;
    c.getContext("2d").createImageData(w, 60);
    document.getElementById("s").textContent = "drawn at " + w;
  }).observe(c);
</script>`;

/** The frame as Paseo builds it, without this plugin's loader in front of the page. */
function bareFrameDocument(page: string): string {
  return (
    "<!doctype html>" +
    `<meta http-equiv="Content-Security-Policy" content="${previewPolicy([LIBRARY_ORIGIN])}">` +
    page
  );
}

/**
 * Without the loader, a page that measures once as it starts usually reads 0 here (26 times in 30),
 * as it did in the app every time. That is a race, so it is reported, not checked. With the loader,
 * the page draws at the frame's width. A page that sizes from a ResizeObserver also follows the
 * chat when it narrows.
 */
async function checkMeasure(page: Page, pattern: "once without loader" | "once" | "on resize"): Promise<Result> {
  const name = `measure ${pattern}`;
  const source = pattern === "on resize" ? MEASURE_ON_RESIZE : MEASURE_ONCE;
  const doc = pattern === "once without loader" ? bareFrameDocument(source) : frameDocument(source, THEMES.dark!);
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && pattern !== "once without loader") problems.push(`console: ${message.text()}`);
  });
  await page.setContent(hostDocument(doc, "#000", 720));
  const frame = await frameOf(page);
  await page.waitForTimeout(1500);
  const read = async () => String(await frame.evaluate('document.getElementById("s")?.textContent ?? "(no page)"'));
  const status = await read();
  if (pattern === "once without loader") {
    const outcome = status === "pending" ? "read width 0 as it started" : `got its width first this time (${status})`;
    console.log(`info ${name}: ${outcome}`);
    return { name, problems };
  }
  if (status !== "drawn at 720") problems.push(`page says "${status}", expected "drawn at 720"`);
  problems.push(...(await frameErrors(page)));
  if (pattern === "once") {
    console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${name}: ${status}`);
    return { name, problems };
  }
  await page.evaluate('document.getElementById("f").style.width = "480px"');
  await page.waitForTimeout(800);
  const narrowed = await read();
  if (narrowed !== "drawn at 480") problems.push(`after the chat narrowed to 480px the page says "${narrowed}"`);
  console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${name}: ${status}, then ${narrowed}`);
  return { name, problems };
}

/** Ways a page starts its work, all expected to run once the loader inserts the page. */
function lifecyclePage(onload: "body attribute" | "window property"): string {
  return `<html lang="ko"><head><style>#s{color:var(--paseo-fg)}</style></head>
<body class="pg"${onload === "body attribute" ? ' onload="mark(\'onload\')"' : ""}>
<p id="s"></p><canvas id="c" style="width:100%;height:10px"></canvas>
<script id="vs" type="x-shader/x-vertex">void main() {}</script>
<script>
  window.seen = [];
  function mark(what) { seen.push(what); document.getElementById("s").textContent = seen.slice().sort().join(","); }
  mark(document.currentScript && document.currentScript.parentNode === document.body ? "currentScript" : "no currentScript");
  mark("width " + document.getElementById("c").clientWidth);
  document.addEventListener("DOMContentLoaded", function () { mark("DOMContentLoaded"); });
  window.addEventListener("load", function () { mark("load"); });
</script>
<script src="https://cdn.jsdelivr.net/npm/d3@7.9.2/dist/d3.min.js"></script>
<script>mark(typeof d3 === "object" ? "classic src first" : "classic src late");</script>
<script type="module">import * as THREE from "three"; mark(THREE.REVISION ? "module" : "module failed");</script>
<script>mark(document.getElementById("vs").textContent.indexOf("main") > 0 ? "shader text" : "shader text lost");</script>
${onload === "window property" ? '<script>window.onload = function () { mark("onload"); };</script>' : ""}
</body></html>`;
}

const LIFECYCLE_EXPECTED = [
  "DOMContentLoaded",
  "classic src first",
  "currentScript",
  "load",
  "module",
  "onload",
  "shader text",
  "width 720",
].join(",");

async function checkLifecycle(page: Page, onload: "body attribute" | "window property"): Promise<Result> {
  const name = `page start-up (onload as ${onload})`;
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  await page.setContent(hostDocument(frameDocument(lifecyclePage(onload), THEMES.dark!), "#000", 720));
  const frame = await frameOf(page);
  await page.waitForTimeout(4000);
  const state = (await frame.evaluate(
    '({ seen: document.getElementById("s")?.textContent ?? "(no page)", lang: document.documentElement.lang, platform: document.documentElement.dataset.paseoPlatform ?? "", body: document.body.className, data: !!document.getElementById("paseo-html-frame-page") })',
  )) as { seen: string; lang: string; platform: string; body: string; data: boolean };
  if (state.seen !== LIFECYCLE_EXPECTED) problems.push(`saw "${state.seen}", expected "${LIFECYCLE_EXPECTED}"`);
  if (state.lang !== "ko" || state.body !== "pg") problems.push(`html lang "${state.lang}", body class "${state.body}"`);
  if (state.data) problems.push("the page data element is still in the document");
  problems.push(...(await frameErrors(page)));
  console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${name}: ${state.seen}`);
  return { name, problems };
}

/** A standalone report with its own light and dark colors, as a script writes one to a file. */
function reportPage(rootTheme: string): string {
  return `<!doctype html><html${rootTheme}><head><style>
:root{--bg:#ffffff}:root[data-theme=dark]{--bg:#121c29}:root[data-theme=corporate]{--bg:#ffeedd}html{background:var(--bg)}
p{--media:light}@media screen and (prefers-color-scheme: dark){p{--media:dark}}
</style></head><body><p>report</p><script>
document.querySelector("p").dataset.script = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
</script></body></html>`;
}

async function checkTheme(page: Page, themeName: string, rootTheme: string, expected: string): Promise<Result> {
  const name = `report${rootTheme} in the ${themeName} theme`;
  await page.setContent(hostDocument(frameDocument(reportPage(rootTheme), THEMES[themeName]!), "#000"));
  const frame = await frameOf(page);
  await frame.waitForSelector("p[data-script]");
  const seen = (await frame.evaluate(
    "[getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('p')).getPropertyValue('--media'), document.querySelector('p').dataset.script].join(' / ')",
  )) as string;
  const wanted = `${expected} / rgba(0, 0, 0, 0) / ${themeName} / ${themeName}`;
  const problems = seen === wanted ? [] : [`page has ${seen}, expected ${wanted}`];
  console.log(`${problems.length === 0 ? "ok  " : "FAIL"} ${name}: ${seen}`);
  return { name, problems };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  // A fresh page per check: setContent reuses the document, so host globals would collide.
  const withPage = async (run: (page: Page) => Promise<Result>) => {
    const page = await browser.newPage({ viewport: { width: 720, height: 540 }, deviceScaleFactor: 2 });
    try {
      return await run(page);
    } finally {
      await page.close();
    }
  };
  const results: Result[] = [await withPage(checkSandbox)];
  results.push(await withPage((page) => checkFit(page, undefined)));
  results.push(await withPage((page) => checkFit(page, 160)));
  results.push(await withPage((page) => checkMeasure(page, "once without loader")));
  results.push(await withPage((page) => checkMeasure(page, "once")));
  results.push(await withPage((page) => checkMeasure(page, "on resize")));
  results.push(await withPage((page) => checkLifecycle(page, "body attribute")));
  results.push(await withPage((page) => checkLifecycle(page, "window property")));
  const DARK = "rgb(18, 28, 41)";
  const LIGHT = "rgb(255, 255, 255)";
  results.push(await withPage((page) => checkTheme(page, "dark", "", DARK)));
  results.push(await withPage((page) => checkTheme(page, "light", "", LIGHT)));
  results.push(await withPage((page) => checkTheme(page, "dark", ' data-theme="light"', DARK)));
  results.push(await withPage((page) => checkTheme(page, "dark", ' data-theme="corporate"', "rgb(255, 238, 221)")));
  const dir = path.join(ROOT, "examples");
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".html")).sort()) {
    const html = await readFile(path.join(dir, file), "utf8");
    for (const theme of Object.keys(THEMES)) {
      results.push(await withPage((page) => checkExample(page, file.replace(/\.html$/, ""), html, theme)));
    }
  }
  await browser.close();
  const failed = results.filter((r) => r.problems.length > 0);
  for (const r of failed) for (const p of r.problems) console.error(`  ${r.name}: ${p}`);
  process.exitCode = failed.length > 0 ? 1 : 0;
}

await main();
