import { describe, expect, it } from "vitest";
import { type Block, parseBlocks } from "../shared/blocks";
import { FILE_KIND, PENDING_KIND, TEXT_KIND, blocksToItems } from "../shared/timeline";

const visualize = (payload: object | string) =>
  `\ue200visualize\ue202${typeof payload === "string" ? payload : JSON.stringify(payload)}\ue201`;

const types = (blocks: Block[] | undefined) => blocks?.map((block) => block.type);

describe("parseBlocks: html-frame fences", () => {
  it("leaves replies without blocks alone", () => {
    expect(parseBlocks("Just text.\n\n```html\n<p>code</p>\n```\n", "complete")).toBeUndefined();
    expect(parseBlocks("", "streaming")).toBeUndefined();
  });

  it("splits a reply around a block and reads its attributes", () => {
    const text = [
      "The plate cools from the top edge.",
      "",
      '```html-frame title="Temperature field" height=420',
      "<svg><rect/></svg>",
      "```",
      "",
      "The hot spot sits at x = 0.5.",
    ].join("\n");
    const blocks = parseBlocks(text, "complete");
    expect(types(blocks)).toEqual(["text", "html", "text"]);
    expect(blocks![1]).toEqual({
      type: "html",
      start: text.indexOf("```html-frame"),
      html: "<svg><rect/></svg>",
      title: "Temperature field",
      height: 420,
    });
    expect((blocks![2] as { text: string }).text.trim()).toBe("The hot spot sits at x = 0.5.");
  });

  it("drops a height outside 80..1400 and accepts single quotes", () => {
    const blocks = parseBlocks("```html-frame title='A b' height=9000\n<p/>\n```", "complete");
    expect(blocks).toEqual([{ type: "html", start: 0, html: "<p/>", title: "A b" }]);
  });

  it("keeps an inner three-backtick block inside a four-backtick fence", () => {
    const html = "<pre>\n```js\nlet a = 1;\n```\n</pre>";
    const blocks = parseBlocks(`\`\`\`\`html-frame\n${html}\n\`\`\`\`\n`, "complete");
    expect(blocks).toEqual([{ type: "html", start: 0, html }]);
  });

  it("handles CRLF line endings and tilde fences", () => {
    const blocks = parseBlocks("Intro\r\n~~~html-frame\r\n<p>hi</p>\r\n~~~\r\nOutro", "complete");
    expect(types(blocks)).toEqual(["text", "html", "text"]);
    expect((blocks![1] as { html: string }).html).toBe("<p>hi</p>");
  });

  it("does not treat an html-frame fence quoted in another fence as a block", () => {
    const text = "````markdown\n```html-frame\n<p/>\n```\n````\n";
    expect(parseBlocks(text, "complete")).toBeUndefined();
  });

  it("shows a placeholder while a block streams, and plain text if it never closes", () => {
    const text = "Here it comes:\n\n```html-frame\n<svg><circle r=";
    const streaming = parseBlocks(text, "streaming");
    expect(types(streaming)).toEqual(["text", "pending"]);
    expect(streaming![1]!.start).toBe(text.indexOf("```"));
    expect(parseBlocks(text, "complete")).toBeUndefined();
  });

  it("keeps block offsets stable as the reply grows", () => {
    const first = "A\n```html-frame\n<p/>\n```\n";
    const later = `${first}B\n\`\`\`html-frame\n<i/>`;
    const before = parseBlocks(first, "streaming")!;
    const after = parseBlocks(later, "streaming")!;
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(types(after)).toEqual(["text", "html", "text", "pending"]);
  });
});

describe("parseBlocks: Codex visualize references", () => {
  it("reads a reference with title and wide mode", () => {
    const reference = visualize({ path: "/w/plot.html", title: "Plot", mode: "wide" });
    const text = `Done.\n\n${reference}\n\nThe peak is 3.2 MPa.`;
    const blocks = parseBlocks(text, "complete");
    expect(types(blocks)).toEqual(["text", "file", "text"]);
    expect(blocks![1]).toEqual({
      type: "file",
      start: text.indexOf("\ue200"),
      path: "/w/plot.html",
      title: "Plot",
      wide: true,
    });
  });

  it("reads several references and defaults to a narrow frame", () => {
    const text = `${visualize({ path: "a.html" })} and ${visualize({ path: "b.html" })}`;
    const blocks = parseBlocks(text, "complete")!;
    expect(blocks.filter((block) => block.type === "file")).toEqual([
      { type: "file", start: 0, path: "a.html", wide: false },
      expect.objectContaining({ path: "b.html", wide: false }),
    ]);
  });

  it("ignores other kinds, bad JSON and a missing path", () => {
    expect(parseBlocks(`\ue200image\ue202{"path":"a.png"}\ue201`, "complete")).toBeUndefined();
    expect(parseBlocks(visualize("{not json"), "complete")).toBeUndefined();
    expect(parseBlocks(visualize({ title: "no path" }), "complete")).toBeUndefined();
  });

  it("leaves references quoted in inline code, indented code and fences", () => {
    const reference = visualize({ path: "a.html" });
    expect(parseBlocks(`Write \`${reference}\` to show a view.`, "complete")).toBeUndefined();
    expect(parseBlocks(`Example:\n\n    ${reference}\n`, "complete")).toBeUndefined();
    expect(parseBlocks(`\`\`\`text\n${reference}\n\`\`\`\n`, "complete")).toBeUndefined();
  });

  it("finds references on both sides of a fence", () => {
    const text = `${visualize({ path: "a.html" })}\n\`\`\`js\nx\n\`\`\`\n${visualize({ path: "b.html" })}`;
    expect(types(parseBlocks(text, "complete"))).toEqual(["file", "text", "file"]);
  });

  it("shows a placeholder for a reference still streaming in", () => {
    const text = 'Plot below.\n\ue200visualize\ue202{"path":"/w/p';
    expect(types(parseBlocks(text, "streaming"))).toEqual(["text", "pending"]);
    expect(parseBlocks(text, "complete")).toBeUndefined();
    expect(parseBlocks("Plot below.\n\ue200image\ue202{", "streaming")).toBeUndefined();
  });

  it("mixes fences and references in order", () => {
    const text = `${visualize({ path: "a.html" })}\n\n\`\`\`html-frame\n<p/>\n\`\`\`\n`;
    expect(types(parseBlocks(text, "complete"))).toEqual(["file", "html"]);
  });
});

describe("blocksToItems", () => {
  it("maps blocks to plugin items in order, leaving identity to Paseo", () => {
    const text = `Intro\n${visualize({ path: "a.html" })}\n\`\`\`html-frame height=300\n<p/>\n\`\`\`\n\`\`\`html-frame\n<b`;
    const items = blocksToItems(parseBlocks(text, "streaming")!);
    expect(items.map((item) => item.kind)).toEqual([TEXT_KIND, FILE_KIND, "html-frame", PENDING_KIND]);
    expect(items[1]!.data).toEqual({ path: "a.html", wide: false });
    expect(items[2]!.data).toEqual({ html: "<p/>", height: 300 });
    for (const item of items) {
      expect(item.type).toBe("plugin");
      expect(item.id).toBeUndefined();
    }
  });

  it("keeps earlier items at the same index as the reply streams", () => {
    const head = "A\n```html-frame\n<p/>\n```\nB ";
    const before = blocksToItems(parseBlocks(`${head}and`, "streaming")!);
    const after = blocksToItems(parseBlocks(`${head}and more\n\`\`\`html-frame\n<i`, "streaming")!);
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(after.map((item) => item.kind)).toEqual([TEXT_KIND, "html-frame", TEXT_KIND, PENDING_KIND]);
  });
});

describe("example pages", () => {
  it("survive an html-frame fence unchanged", async () => {
    const { readFile } = await import("node:fs/promises");
    for (const name of ["heat-contour", "plate-3d"]) {
      const html = (await readFile(new URL(`../examples/${name}.html`, import.meta.url), "utf8")).replace(/\n$/, "");
      const reply = `Result:\n\n\`\`\`html-frame title="${name}"\n${html}\n\`\`\`\n\nDone.`;
      const blocks = parseBlocks(reply, "complete");
      expect(types(blocks)).toEqual(["text", "html", "text"]);
      expect((blocks![1] as { html: string }).html).toBe(html);
    }
  });
});
