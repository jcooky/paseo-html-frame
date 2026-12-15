import type { PluginClientContext } from "@getpaseo/plugin/client";
import { FileView, HtmlView, PendingView, TextView } from "./client/views";
import { parseBlocks } from "./shared/blocks";
import { readShowHtmlCall } from "./shared/recognize";
import { RENDERER_KIND, RENDERER_VERSION, htmlFrameDataSchema } from "./shared/show-html";
import {
  BLOCK_VERSION,
  FILE_KIND,
  PENDING_KIND,
  TEXT_KIND,
  blocksToItems,
  fileDataSchema,
  pendingDataSchema,
  textDataSchema,
} from "./shared/timeline";

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    // `show_html` tool calls become the page they carry.
    client.addTimelineTransformer({
      id: "show-html",
      query: { itemType: "tool_call" },
      transform({ item }) {
        const data = readShowHtmlCall(item);
        if (!data) return undefined;
        return { items: [{ type: "plugin", kind: RENDERER_KIND, version: RENDERER_VERSION, data }] };
      },
    }),
    // Replies with `html-frame` blocks or Codex `visualize` references are split around them.
    client.addTimelineTransformer({
      id: "reply-blocks",
      query: { itemType: "assistant_message" },
      transform({ item, phase }) {
        const blocks = parseBlocks(item.text, phase);
        return blocks ? { items: blocksToItems(blocks) } : undefined;
      },
    }),
    client.addTimelineRenderer({
      kind: RENDERER_KIND,
      version: RENDERER_VERSION,
      schema: htmlFrameDataSchema,
      Component: HtmlView,
    }),
    client.addTimelineRenderer({
      kind: FILE_KIND,
      version: BLOCK_VERSION,
      schema: fileDataSchema,
      Component: FileView,
    }),
    client.addTimelineRenderer({
      kind: TEXT_KIND,
      version: BLOCK_VERSION,
      schema: textDataSchema,
      Component: TextView,
    }),
    client.addTimelineRenderer({
      kind: PENDING_KIND,
      version: BLOCK_VERSION,
      schema: pendingDataSchema,
      Component: PendingView,
    }),
  ];
  return () => {
    for (const cleanup of cleanups) void cleanup();
  };
}
