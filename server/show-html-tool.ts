import { type AgentToolContext, type AgentToolResult, defineAgentTool } from "@getpaseo/plugin/server";
import { TOOL_DESCRIPTION, WIDGET_DESCRIPTION } from "../shared/guide";
import {
  MAX_INLINE_LENGTH,
  SHOW_HTML_TOOL,
  SHOW_WIDGET_TOOL,
  showHtmlInputSchema,
  showWidgetInputSchema,
  viewSource,
} from "../shared/show-html";
import { findViewFile } from "./read-view-file";

const SHOWN = "Shown inline in the chat. The user can see and interact with it; do not repeat it in prose.";

function refuse(text: string): AgentToolResult {
  return { isError: true, text };
}

/**
 * The client draws the page, from the call's input or from the file it names; the result only
 * reports back. A page that could not be drawn is refused here, where the agent can still fix it.
 */
async function show(
  codeField: string,
  code: string | undefined,
  path: string | undefined,
  { agent }: Pick<AgentToolContext, "agent">,
): Promise<AgentToolResult> {
  const source = viewSource(code, path);
  switch (source.kind) {
    case "invalid":
      return refuse(
        source.problem === "both"
          ? `Give ${codeField} or path, not both.`
          : `Give ${codeField}, or path to an .html file inside ${agent.cwd}.`,
      );
    case "code":
      if (source.code.length > MAX_INLINE_LENGTH) {
        return refuse(
          `${codeField} is ${source.code.length} characters; the limit is ${MAX_INLINE_LENGTH}. ` +
            `Write the page to a new .html file inside ${agent.cwd} and call again with its path.`,
        );
      }
      return { text: SHOWN };
    case "path": {
      const file = await findViewFile(agent.cwd, source.path);
      if (!file.ok) return refuse(file.message);
      return {
        text: `${SHOWN} The chat reads ${file.path} again whenever it shows this view, so keep the file and use a new one for the next view.`,
      };
    }
  }
}

/** For every provider except Claude. */
export const showHtmlTool = defineAgentTool({
  name: SHOW_HTML_TOOL,
  title: "Show HTML",
  description: TOOL_DESCRIPTION,
  input: showHtmlInputSchema,
  execute: ({ html, path }, context) => show("html", html, path, context),
});

/** For Claude, named and shaped like its visualizer in claude.ai. */
export const showWidgetTool = defineAgentTool({
  name: SHOW_WIDGET_TOOL,
  title: "Show widget",
  description: WIDGET_DESCRIPTION,
  input: showWidgetInputSchema,
  execute: ({ widget_code, path }, context) => show("widget_code", widget_code, path, context),
});
