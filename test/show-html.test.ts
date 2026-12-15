import { describe, expect, it } from "vitest";
import { ENABLED_LABEL, planSession } from "../server/session-open";
import { showHtmlTool, showWidgetTool } from "../server/show-html-tool";
import { CODEX_OPEN, parseBlocks } from "../shared/blocks";
import { FENCE_GUIDE, TOOL_GUIDE, WIDGET_GUIDE, codexGuide } from "../shared/guide";
import {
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
    }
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
});
