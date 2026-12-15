import { Buffer } from "node:buffer";
import { type AgentToolResult, defineAgentTool } from "@getpaseo/plugin/server";
import { TOOL_DESCRIPTION, WIDGET_DESCRIPTION } from "../shared/guide";
import {
  MAX_HTML_BYTES,
  SHOW_HTML_TOOL,
  SHOW_WIDGET_TOOL,
  showHtmlInputSchema,
  showWidgetInputSchema,
} from "../shared/show-html";

/** The page itself is drawn by the client from the call's input; the result only reports back. */
function shown(code: string, tool: string): AgentToolResult {
  const bytes = Buffer.byteLength(code, "utf8");
  if (bytes > MAX_HTML_BYTES) {
    return {
      isError: true,
      text:
        `The page is ${bytes} bytes; the limit is ${MAX_HTML_BYTES}. ` +
        `Decimate the data or compute geometry in JavaScript, then call ${tool} again.`,
    };
  }
  return {
    text: "Shown inline in the chat. The user can see and interact with it; do not repeat it in prose.",
    structuredContent: { bytes },
  };
}

/** For every provider except Claude. */
export const showHtmlTool = defineAgentTool({
  name: SHOW_HTML_TOOL,
  title: "Show HTML",
  description: TOOL_DESCRIPTION,
  input: showHtmlInputSchema,
  execute: ({ html }) => shown(html, SHOW_HTML_TOOL),
});

/** For Claude, named and shaped like its visualizer in claude.ai. */
export const showWidgetTool = defineAgentTool({
  name: SHOW_WIDGET_TOOL,
  title: "Show widget",
  description: WIDGET_DESCRIPTION,
  input: showWidgetInputSchema,
  execute: ({ widget_code }) => shown(widget_code, SHOW_WIDGET_TOOL),
});
