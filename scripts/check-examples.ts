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

function frameDocument(page: string, theme: FrameTheme, layout: FrameLayout = {}): string {
  return (
    "<!doctype html>" +
    `<meta http-equiv="Content-Security-Policy" content="${previewPolicy([LIBRARY_ORIGIN])}">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    "<style>html{-webkit-text-size-adjust:100%}</style>" +
    composeFrameHtml(page, theme, layout)
  );
}

function hostDocument(srcdoc: string, background: string, width = 720): string {
  return `<!doctype html><body style="margin:0;background:${background}">
<iframe id="f" sandbox="allow-scripts" style="display:block;width:${width}px;height:540px;border:0"></iframe>
<script>
  window.__messages = [];
  const frame = document.getElementById("f");
  addEventListener("message", (e) => { if (e.source === frame.contentWindow) window.__messages.push(e.data); });
  frame.srcdoc = ${JSON.stringify(srcdoc).replace(/</g, "\\u003c")};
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
