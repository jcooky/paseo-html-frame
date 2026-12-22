import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AgentToolContext, AgentToolDefinition } from "@getpaseo/plugin/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENABLED_LABEL, planSession } from "../server/session-open";
import { showHtmlTool, showWidgetTool } from "../server/show-html-tool";
import { CODEX_OPEN, parseBlocks } from "../shared/blocks";
import { composeFrameHtml } from "../shared/frame-document";
import { FENCE_GUIDE, TOOL_GUIDE, WIDGET_GUIDE, codexGuide } from "../shared/guide";
import {
  MAX_INLINE_LENGTH,
  MAX_PROMPT_LENGTH,
  PROMPT_MESSAGE_TYPE,
  captionFromIdentifier,
  readPromptMessage,
} from "../shared/show-html";

describe("readPromptMessage", () => {
  it("reads the bridge's own message", () => {
    expect(readPromptMessage({ type: PROMPT_MESSAGE_TYPE, text: "  why is node 12 hot?  " })).toBe(
      "why is node 12 hot?",
    );
  });

  it("reads an MCP Apps ui/message request", () => {
    const request = (content: unknown) => ({
      jsonrpc: "2.0",
      id: 1,
      method: "ui/message",
      params: { role: "user", content },
    });
    expect(readPromptMessage(request([{ type: "text", text: "a" }, { type: "image" }]))).toBe("a");
    expect(readPromptMessage(request({ type: "text", text: "b" }))).toBe("b");
  });

  it("ignores everything else and caps length", () => {
    expect(readPromptMessage("text")).toBeUndefined();
    expect(readPromptMessage({ type: PROMPT_MESSAGE_TYPE, text: "   " })).toBeUndefined();
    expect(readPromptMessage({ type: "height", height: 4 })).toBeUndefined();
    const long = readPromptMessage({ type: PROMPT_MESSAGE_TYPE, text: "x".repeat(10_000) });
    expect(long).toHaveLength(MAX_PROMPT_LENGTH);
  });
});

describe("planSession", () => {
  const request = {
    provider: "opencode",
    cwd: "/w/project",
    purpose: "interactive",
    background: false,
    labels: {},
    capabilities: { tools: true, disabledTools: [] as string[], appendSystemPrompt: true },
  };
  const open = (
    provider: string,
    tools: boolean,
    appendSystemPrompt: boolean,
    disabledTools: string[] = [],
  ) => ({ ...request, provider, capabilities: { tools, disabledTools, appendSystemPrompt } });

  it("gives Claude show_widget and its guide", () => {
    expect(planSession(open("claude", true, true))).toEqual({
      kind: "tool",
      tool: "show_widget",
      guide: WIDGET_GUIDE,
    });
  });

  it("teaches Codex its own visualize reference, with no tool", () => {
    expect(planSession(open("codex", true, true))).toEqual({
      kind: "instructions",
      guide: codexGuide("/w/project"),
    });
  });

  it("gives other providers show_html, without the guide when instructions are dropped (ACP)", () => {
    expect(planSession(open("opencode", true, true))).toEqual({ kind: "tool", tool: "show_html", guide: TOOL_GUIDE });
    expect(planSession(open("opencode", true, false))).toEqual({ kind: "tool", tool: "show_html", guide: undefined });
  });

  it("falls back to the html-frame block when only instructions reach the agent", () => {
    expect(planSession(open("opencode", false, true))).toEqual({ kind: "instructions", guide: FENCE_GUIDE });
    expect(planSession(open("claude", true, true, ["show_widget", "show_html"]))).toEqual({
      kind: "instructions",
      guide: FENCE_GUIDE,
    });
    expect(planSession(open("codex", true, false))).toEqual({ kind: "tool", tool: "show_html", guide: undefined });
  });

  it("skips history opens, background agents, the opt-out label and bare sessions", () => {
    expect(planSession({ ...request, purpose: "history" })).toEqual({ kind: "none" });
    expect(planSession({ ...request, background: true })).toEqual({ kind: "none" });
    expect(planSession({ ...request, labels: { [ENABLED_LABEL]: "false" } })).toEqual({ kind: "none" });
    expect(planSession(open("opencode", false, false))).toEqual({ kind: "none" });
  });
});

describe("guides", () => {
  it("name each provider's syntax and the shared rules", () => {
    expect(TOOL_GUIDE).toContain("`show_html`");
    expect(FENCE_GUIDE).toContain("```html-frame");
    expect(WIDGET_GUIDE).toContain("`show_widget`");
    expect(WIDGET_GUIDE).toContain("sendPrompt(text)");
    for (const guide of [TOOL_GUIDE, FENCE_GUIDE, WIDGET_GUIDE, codexGuide("/w"), showHtmlTool.description, showWidgetTool.description]) {
      expect(guide).toContain("three/addons/");
      expect(guide).toContain("never scrolls inside the chat");
      expect(guide).toContain("The chat can change width at any time");
      expect(guide).toContain("at most 1200px wide");
      expect(guide).toContain("Android shows at most about 15 MB");
    }
    for (const guide of [TOOL_GUIDE, WIDGET_GUIDE, showHtmlTool.description, showWidgetTool.description]) {
      expect(guide).toContain("at most 60,000 characters");
      expect(guide).toContain("`path`");
      expect(guide).toContain("up to 32 MB");
    }
    expect(codexGuide("/w")).toContain("files over 32 MB are not shown");
    expect(FENCE_GUIDE).toContain("under 200,000 characters");
  });

  it("name only theme colors a page gets", () => {
    const theme = {
      background: "#000",
      surface: "#111",
      foreground: "#fff",
      muted: "#aaa",
      border: "#333",
      accent: "#00f",
      accentForeground: "#fff",
      danger: "#f00",
      dark: true,
    };
    const given = [...composeFrameHtml("", theme).matchAll(/(--paseo-[a-z-]+):/g)].map((m) => m[1]);
    const named = [...WIDGET_GUIDE.matchAll(/--paseo-[a-z-]+/g)].map((m) => m[0]);
    const fields = /from window\.paseo\.theme: ([\w, ]+)\. Its boolean dark/.exec(WIDGET_GUIDE)![1]!.split(", ");
    expect(named).toHaveLength(fields.length);
    expect(given).toEqual(expect.arrayContaining(named));
    expect(Object.keys(theme)).toEqual(expect.arrayContaining(fields));
  });

  it("show Codex a reference the reply parser reads back", () => {
    const guide = codexGuide("/w/project");
    const example = guide.split("\n").find((line) => line.startsWith(CODEX_OPEN))!;
    expect(parseBlocks(example, "complete")).toEqual([
      { type: "file", start: 0, path: "/w/project/view.html", title: "Temperature field", wide: false },
    ]);
  });
});

describe("captionFromIdentifier", () => {
  it("turns a snake_case title into a caption", () => {
    expect(captionFromIdentifier("temperature_field")).toBe("Temperature field");
    expect(captionFromIdentifier("Plate mode")).toBe("Plate mode");
  });
});

describe("view tools", () => {
  it("are named for the timeline transformer", () => {
    expect(showHtmlTool.name).toBe("show_html");
    expect(showWidgetTool.name).toBe("show_widget");
  });

  let cwd: string;
  beforeAll(async () => {
    cwd = await mkdtemp(path.join(tmpdir(), "html-frame-tool-"));
    await writeFile(path.join(cwd, "view.html"), "<p>view</p>");
  });
  afterAll(() => rm(cwd, { recursive: true, force: true }));

  // As the daemon runs them: the input parsed by the tool's schema first.
  const call = async (tool: AgentToolDefinition, input: object) =>
    tool.execute(tool.input.parse(input), { agent: { cwd } } as AgentToolContext);

  it("take code or the path of a file", async () => {
    for (const input of [{ html: "<p/>" }, { path: "view.html" }, { path: path.join(cwd, "view.html") }]) {
      expect(await call(showHtmlTool, input)).not.toHaveProperty("isError");
    }
    expect(await call(showWidgetTool, { title: "a", widget_code: "<p/>" })).not.toHaveProperty("isError");
    expect(await call(showWidgetTool, { title: "a", path: "view.html" })).not.toHaveProperty("isError");
  });

  it("refuse both, neither, and a file that cannot be shown, saying why", async () => {
    const text = async (input: object) => {
      const result = await call(showWidgetTool, { title: "a", ...input });
      expect(result.isError).toBe(true);
      return result.text;
    };
    expect(await text({ widget_code: "<p/>", path: "view.html" })).toBe("Give widget_code or path, not both.");
    expect(await text({})).toContain("path to an .html file");
    expect(await text({ path: "missing.html" })).toContain("does not exist");
    expect(await text({ path: "/etc/passwd" })).toContain("not an .html file");
  });

  it("send code Paseo would cut to a file", async () => {
    expect(await call(showHtmlTool, { html: "x".repeat(MAX_INLINE_LENGTH) })).not.toHaveProperty("isError");
    const result = await call(showHtmlTool, { html: "x".repeat(MAX_INLINE_LENGTH + 1) });
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining("call again with its path") });
  });
});

describe("theme", () => {
  // Paseo gains themes, some from plugins, so every color has to come from the one in use.
  it("has no color of its own in the plugin's code", async () => {
    const root = path.resolve(__dirname, "..");
    const found: string[] = [];
    for (const dir of ["client", "server", "shared"]) {
      for (const file of await readdir(path.join(root, dir))) {
        const source = await readFile(path.join(root, dir, file), "utf8");
        const colors = source.match(/#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgb|hsl)a?\(/gi) ?? [];
        found.push(...colors.map((color) => `${dir}/${file}: ${color}`));
      }
    }
    expect(found).toEqual([]);
  });
});
