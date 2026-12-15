import { z } from "zod";

/** Agent tool name. Plugin tools reach agents through Paseo's `paseo` MCP server. */
export const SHOW_HTML_TOOL = "show_html";

/** Timeline renderer contract. Bump `RENDERER_VERSION` when `htmlFrameDataSchema` changes shape. */
export const RENDERER_KIND = "html-frame";
export const RENDERER_VERSION = 1;

/** Upper bound on one page. HtmlFrame itself has no document limit; this keeps tool inputs sane. */
export const MAX_HTML_BYTES = 1_000_000;

export const MIN_HEIGHT = 80;
export const MAX_HEIGHT = 1400;

/**
 * Widest a view gets: the chat column of Paseo's Wide content width (Default is 820 px). With Full
 * the text spreads out but the view keeps this width, since pages cap their drawings' height and
 * would otherwise fill the extra width with empty margins.
 */
export const MAX_WIDTH = 1200;

export const showHtmlInputSchema = z.object({
  title: z.string().max(200).optional().describe("Short caption shown above the view."),
  html: z
    .string()
    .min(1)
    .describe(
      "A self-contained HTML document or fragment. Inline CSS, SVG, scripts and data. " +
        'Bare imports "three", "three/addons/..." and "d3" resolve through a provided import map.',
    ),
  height: z
    .number()
    .int()
    .min(MIN_HEIGHT)
    .max(MAX_HEIGHT)
    .optional()
    .describe(
      "Largest height in px for the page's SVG, image and video elements, which scale down to fit. " +
        "The view always grows to fit the page and never scrolls inside the chat.",
    ),
});

export type ShowHtmlInput = z.output<typeof showHtmlInputSchema>;

/**
 * Claude's tool. Same name and fields as the visualizer Claude uses in claude.ai, so Claude writes
 * the view the way it already knows; `loading_messages` is accepted and not shown.
 */
export const SHOW_WIDGET_TOOL = "show_widget";

export const showWidgetInputSchema = z.object({
  title: z.string().min(1).max(200).describe("Short snake_case identifier, shown as the caption."),
  widget_code: z
    .string()
    .min(1)
    .describe(
      "SVG or HTML to render. Code starting with <svg is an SVG drawing; anything else is an HTML " +
        "fragment (no DOCTYPE, html, head or body needed). Put <style> first and <script> last.",
    ),
  loading_messages: z.array(z.string().max(120)).max(4).optional(),
});

/** `temperature_field` reads as "Temperature field". */
export function captionFromIdentifier(title: string): string {
  const words = title.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return words.length === 0 ? title : words[0]!.toUpperCase() + words.slice(1);
}

export const htmlFrameDataSchema = z.object({
  title: z.string().optional(),
  html: z.string(),
  height: z.number().optional(),
});

export type HtmlFrameData = z.output<typeof htmlFrameDataSchema>;

/** What the page posts to ask for a follow-up prompt. `window.paseo.send(text)` builds it. */
export const PROMPT_MESSAGE_TYPE = "paseo-html-frame/prompt";

export const MAX_PROMPT_LENGTH = 4000;

/**
 * Reads a follow-up prompt from a page message. Accepts this plugin's own shape and the MCP Apps
 * `ui/message` request, so pages written for MCP Apps hosts can ask for a follow-up the same way.
 */
export function readPromptMessage(message: unknown): string | undefined {
  if (!isRecord(message)) return undefined;
  if (message.type === PROMPT_MESSAGE_TYPE) return cleanPrompt(message.text);
  if (message.method === "ui/message" && isRecord(message.params)) {
    const content = message.params.content;
    const blocks = Array.isArray(content) ? content : [content];
    const text = blocks
      .filter((block): block is Record<string, unknown> => isRecord(block) && block.type === "text")
      .map((block) => (typeof block.text === "string" ? block.text : ""))
      .join("\n");
    return cleanPrompt(text);
  }
  return undefined;
}

function cleanPrompt(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text.length === 0) return undefined;
  return text.length > MAX_PROMPT_LENGTH ? text.slice(0, MAX_PROMPT_LENGTH) : text;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
