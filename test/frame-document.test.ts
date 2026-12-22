import { describe, expect, it } from "vitest";
import {
  type FrameTheme,
  IMPORT_MAP,
  PAGE_ELEMENT_ID,
  composeFrameHtml,
  isBenignFrameError,
  isDarkColor,
} from "../shared/frame-document";

const theme: FrameTheme = {
  background: "#101014",
  surface: "#18181c",
  foreground: "#f4f4f5",
  muted: "#a1a1aa",
  border: "#27272a",
  accent: "#3b82f6",
  accentForeground: "#ffffff",
  danger: "#ef4444",
  dark: true,
};

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("composeFrameHtml", () => {
  it("adds the import map, theme, bridge and loader before the page, which travels as data", () => {
    const page = "<svg></svg>";
    const doc = composeFrameHtml(page, theme);
    expect(doc.endsWith(`<script type="application/json" id="${PAGE_ELEMENT_ID}">"\\u003csvg\\u003e\\u003c/svg\\u003e"</script>`)).toBe(true);
    expect(doc).not.toContain(page);
    expect(count(doc, 'type="importmap"')).toBe(1);
    expect(doc).toContain(IMPORT_MAP.imports.three);
    expect(doc).toContain("--paseo-bg:#101014");
    expect(doc).toContain("color-scheme:dark");
    expect(doc).toContain("window.paseo=");
    expect(doc.indexOf('type="importmap"')).toBeLessThan(doc.indexOf(PAGE_ELEMENT_ID));
    expect(doc.indexOf("window.paseo=")).toBeLessThan(doc.indexOf("new DOMParser()"));
  });

  it("colors only the root, so a page that styles `html` keeps its own background", () => {
    expect(composeFrameHtml("<p>x</p>", theme)).toContain("html,body{margin:0}html{background:var(--paseo-bg)");
  });

  it("leaves a page's own import map alone", () => {
    const page = '<script type="importmap">{"imports":{}}</script><p>x</p>';
    expect(count(composeFrameHtml(page, theme), "importmap")).toBe(1);
  });

  it("drops the page's leading doctype", () => {
    const doc = composeFrameHtml("<!DOCTYPE html>\n<html><body>hi</body></html>", theme);
    expect(doc.toLowerCase()).not.toContain("<!doctype");
    expect(doc).toContain('\\u003chtml\\u003e\\u003cbody\\u003ehi\\u003c/body\\u003e\\u003c/html\\u003e"');
  });

  it("has scripts that parse as JavaScript", () => {
    const doc = composeFrameHtml("<p>x</p>", theme);
    const inline = [...doc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(inline).toHaveLength(2);
    for (const source of inline) expect(() => new Function(source)).not.toThrow();
  });

  it("cannot be broken out of by the page", () => {
    const doc = composeFrameHtml("</script><script>alert(1)</script>", theme);
    expect(count(doc, "</script>")).toBe(4);
    expect(doc).not.toContain("<script>alert(1)");
  });

  it("cannot be broken out of by theme values", () => {
    const hostile = { ...theme, foreground: "red;}</style><script>alert(1)</script>" };
    const doc = composeFrameHtml("", hostile);
    expect(doc).toContain("--paseo-fg:initial");
    // Only our own script elements (import map, bridge, loader, page data) close.
    expect(count(doc, "</script>")).toBe(4);
    expect(doc).not.toContain("<script>alert(1)");
  });
});

describe("isDarkColor", () => {
  it("reads hex colors", () => {
    expect(isDarkColor("#000")).toBe(true);
    expect(isDarkColor("#101014")).toBe(true);
    expect(isDarkColor("#ffffff")).toBe(false);
    expect(isDarkColor("rgb(0,0,0)")).toBe(false);
  });
});

describe("composeFrameHtml layout", () => {
  it("keeps drawings to the frame width and, when asked, to a height", () => {
    expect(composeFrameHtml("<svg/>", theme)).toContain("svg,canvas,img,video{max-width:100%;vertical-align:top}");
    expect(composeFrameHtml("<svg/>", theme)).not.toContain("max-height");
    const capped = composeFrameHtml("<svg/>", theme, { maxDrawingHeight: 420 });
    expect(capped).toContain("svg,img,video{max-height:420px}");
  });

  it("ignores a cap that is not a number", () => {
    expect(composeFrameHtml("<svg/>", theme, { maxDrawingHeight: Number.NaN })).not.toContain("max-height");
  });
});

describe("bridge", () => {
  it("offers sendPrompt, the name Claude's visualizer uses, as an alias of paseo.send", () => {
    expect(composeFrameHtml("", theme)).toContain("window.sendPrompt=window.paseo.send;");
  });
});

describe("isBenignFrameError", () => {
  it("passes over ResizeObserver loop notices and nothing else", () => {
    expect(isBenignFrameError("ResizeObserver loop completed with undelivered notifications. (0:0)")).toBe(true);
    expect(isBenignFrameError("ResizeObserver loop limit exceeded")).toBe(true);
    expect(isBenignFrameError("Uncaught IndexSizeError: Failed to execute 'createImageData' (459:26)")).toBe(false);
    expect(isBenignFrameError("Uncaught TypeError: ResizeObserver loop is not a function")).toBe(false);
  });
});
