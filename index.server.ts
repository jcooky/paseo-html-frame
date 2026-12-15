import type { PluginServerContext } from "@getpaseo/plugin/server";
import { handleReadViewFile } from "./server/read-view-file";
import { planSession } from "./server/session-open";
import { showHtmlTool, showWidgetTool } from "./server/show-html-tool";
import { readViewFileRpc } from "./shared/rpc";
import { SHOW_WIDGET_TOOL } from "./shared/show-html";

export default function contribute(server: PluginServerContext) {
  server.handle(readViewFileRpc, handleReadViewFile);

  server.addHook("agent.open.before", async ({ request }) => {
    const plan = planSession(request);
    if (plan.kind === "none") return;
    const instructions = plan.guide
      ? [...(request.appendSystemPrompt ?? []), plan.guide]
      : request.appendSystemPrompt;
    return {
      ...request,
      tools:
        plan.kind === "tool"
          ? [...request.tools, plan.tool === SHOW_WIDGET_TOOL ? showWidgetTool : showHtmlTool]
          : request.tools,
      appendSystemPrompt: instructions,
    };
  });
  return () => {};
}
