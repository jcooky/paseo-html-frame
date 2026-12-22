import type { PluginTimelineItem } from "@getpaseo/plugin";
import { z } from "zod";
import type { Block } from "./blocks";
import type { ViewCall } from "./recognize";
import { RENDERER_KIND, RENDERER_VERSION } from "./show-html";

/** Renderer kinds for a reply split by `parseBlocks`. `RENDERER_KIND` renders inline HTML. */
export const FILE_KIND = "html-frame-file";
export const TEXT_KIND = "html-frame-text";
export const PENDING_KIND = "html-frame-pending";
export const BLOCK_VERSION = 1;

export const fileDataSchema = z.object({
  path: z.string(),
  title: z.string().optional(),
  wide: z.boolean(),
  height: z.number().optional(),
  /** The tool call that shows the file. A later call for the same path reads the file again. */
  call: z.string().optional(),
});
export type FileData = z.output<typeof fileDataSchema>;

export const textDataSchema = z.object({ text: z.string() });
export type TextData = z.output<typeof textDataSchema>;

export const pendingDataSchema = z.object({});

/**
 * Timeline items for a split reply. They carry no explicit id: Paseo keys each one by its source
 * reply and its index, and blocks only ever append while a reply streams, so an earlier frame keeps
 * its index and is not reloaded on every update.
 */
export function blocksToItems(blocks: readonly Block[]): PluginTimelineItem[] {
  return blocks.map((block): PluginTimelineItem => {
    switch (block.type) {
      case "text":
        return item(TEXT_KIND, BLOCK_VERSION, { text: block.text });
      case "html":
        return item(RENDERER_KIND, RENDERER_VERSION, {
          html: block.html,
          ...(block.title === undefined ? {} : { title: block.title }),
          ...(block.height === undefined ? {} : { height: block.height }),
        });
      case "file":
        return item(FILE_KIND, BLOCK_VERSION, {
          path: block.path,
          wide: block.wide,
          ...(block.title === undefined ? {} : { title: block.title }),
        });
      case "pending":
        return item(PENDING_KIND, BLOCK_VERSION, {});
    }
  });
}

/** The timeline item for a `show_html` or `show_widget` call. */
export function viewToItem(view: ViewCall): PluginTimelineItem {
  return view.kind === "html"
    ? item(RENDERER_KIND, RENDERER_VERSION, view.data)
    : item(FILE_KIND, BLOCK_VERSION, view.data);
}

function item(kind: string, version: number, data: PluginTimelineItem["data"]): PluginTimelineItem {
  return { type: "plugin", kind, version, data };
}
