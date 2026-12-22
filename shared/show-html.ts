import { z } from "zod";

/** Agent tool name. Plugin tools reach agents through Paseo's `paseo` MCP server. */
export const SHOW_HTML_TOOL = "show_html";

/** Timeline renderer contract. Bump `RENDERER_VERSION` when `htmlFrameDataSchema` changes shape. */
export const RENDERER_KIND = "html-frame";
export const RENDERER_VERSION = 1;

/**
 * Largest HTML file a view may show, 32 MB. HtmlFrame has no document limit; this bounds what the
 * app loads and holds in memory.
 */
export const MAX_FILE_BYTES = 32 * 1024 * 1024;

/**
 * Longest page a tool call may carry in its input. The daemon cuts the strings of a tool call over
 * 64 Ki characters before any app sees it, title and result included, so a longer page would arrive
 * broken. Such pages go through a file.
 */
export const MAX_INLINE_LENGTH = 60_000;

/**
 * Longest page an `html-frame` block is told to carry. The daemon cuts replies over 256 Ki
 * characters, and the text around the block counts too.
 */
export const MAX_BLOCK_LENGTH = 200_000;

/**
 * Longest document Android's WebView loads. It takes the page as a base64 data URL of at most
 * 20 MiB and otherwise stays blank without an error (Chromium's `kMaxLengthOfDataURLString`).
 */
export const MAX_ANDROID_LENGTH = 15_000_000;

export const MIN_HEIGHT = 80;
export const MAX_HEIGHT = 1400;

/**
 * Widest a view gets: the chat column of Paseo's Wide content width (Default is 820 px). With Full
 * the text spreads out but the view keeps this width, since pages cap their drawings' height and
 * would otherwise fill the extra width with empty margins.
 */
export const MAX_WIDTH = 1200;

function pathField(codeField: string) {
  return z
    .string()
    .optional()
    .describe(
      `Path of an .html file inside your working directory to show instead of ${codeField}. ` +
        "Absolute, or relative to that directory.",
    );
}

export const showHtmlInputSchema = z.object({
  title: z.string().max(200).optional().describe("Short caption shown above the view."),
  html: z
    .string()
    .optional()
    .describe(
      "A self-contained HTML document or fragment, instead of path. Inline CSS, SVG, scripts and data. " +
        'Bare imports "three", "three/addons/..." and "d3" resolve through a provided import map.',
    ),
  path: pathField("html"),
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
    .optional()
    .describe(
      "SVG or HTML to render, instead of path. Code starting with <svg is an SVG drawing; anything else is an HTML " +
        "fragment (no DOCTYPE, html, head or body needed). Put <style> first and <script> last.",
    ),
  path: pathField("widget_code"),
  loading_messages: z.array(z.string().max(120)).max(4).optional(),
});

export type ViewSource =
  | { kind: "code"; code: string }
  | { kind: "path"; path: string }
  | { kind: "invalid"; problem: "both" | "neither" };

/** A view comes from code or from a file, never both. An empty string counts as not given. */
export function viewSource(code: string | undefined, path: string | undefined): ViewSource {
  if (code && path) return { kind: "invalid", problem: "both" };
  if (code) return { kind: "code", code };
  if (path) return { kind: "path", path };
  return { kind: "invalid", problem: "neither" };
}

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
