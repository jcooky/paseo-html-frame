import {
  type HtmlFrameData,
  SHOW_HTML_TOOL,
  SHOW_WIDGET_TOOL,
  captionFromIdentifier,
  isRecord,
  showHtmlInputSchema,
  showWidgetInputSchema,
  viewSource,
} from "./show-html";
import type { FileData } from "./timeline";

/** The fields of a `tool_call` timeline item this plugin reads. */
export interface ToolCallLike {
  readonly callId?: string | undefined;
  readonly name: string;
  readonly mcp?: { readonly server: string; readonly tool: string } | undefined;
  readonly status: string;
  readonly detail: unknown;
}

const TOOLS = [SHOW_HTML_TOOL, SHOW_WIDGET_TOOL] as const;
type ViewTool = (typeof TOOLS)[number];

/**
 * Wire spellings of a tool across providers: Claude `mcp__paseo__show_widget`, ACP
 * `mcp_paseo_show_html` or `paseo.show_html`, and native registration `show_html`.
 */
const NAME_PATTERN = new RegExp(`(?:^|__|_|\\.)(${TOOLS.join("|")})$`);

export function viewToolOf(item: ToolCallLike): ViewTool | undefined {
  const name = item.mcp ? item.mcp.tool : NAME_PATTERN.exec(item.name)?.[1];
  return TOOLS.find((tool) => tool === name);
}

export function isShowHtmlCall(item: ToolCallLike): boolean {
  return viewToolOf(item) !== undefined;
}

/** What a call shows: a page in its input, or a file the daemon reads. */
export type ViewCall = { kind: "html"; data: HtmlFrameData } | { kind: "file"; data: FileData };

/** The mark Paseo leaves where it cut a long string, as at the end of a page over its limit. */
const CUT_MARK = /…\[truncated [\d.]+ [KM]?B\]$/;

/**
 * Returns the view for a `show_html` or `show_widget` call whose input is complete and
 * valid. Anything else (another tool, a failed or canceled call, input still streaming) returns
 * `undefined`, which keeps Paseo's own row, so errors stay visible. So does a page Paseo cut short,
 * and a file until the tool has checked it.
 */
export function readShowHtmlCall(item: ToolCallLike): ViewCall | undefined {
  const tool = viewToolOf(item);
  if (!tool) return undefined;
  if (item.status === "failed" || item.status === "canceled") return undefined;
  const input = readInput(item.detail);
  if (tool === SHOW_WIDGET_TOOL) {
    const parsed = showWidgetInputSchema.safeParse(input);
    if (!parsed.success) return undefined;
    const { title, widget_code, path } = parsed.data;
    return viewCall(item, widget_code, path, { title: captionFromIdentifier(title) });
  }
  const parsed = showHtmlInputSchema.safeParse(input);
  if (!parsed.success) return undefined;
  const { title, html, path, height } = parsed.data;
  return viewCall(item, html, path, {
    ...(title === undefined ? {} : { title }),
    ...(height === undefined ? {} : { height }),
  });
}

function viewCall(
  item: ToolCallLike,
  code: string | undefined,
  path: string | undefined,
  shown: { title?: string; height?: number },
): ViewCall | undefined {
  const source = viewSource(code, path);
  if (source.kind === "code") {
    if (CUT_MARK.test(source.code.slice(-64))) return undefined;
    return { kind: "html", data: { html: source.code, ...shown } };
  }
  if (source.kind === "path" && item.status === "completed") {
    const call = item.callId === undefined ? {} : { call: item.callId };
    return { kind: "file", data: { path: source.path, wide: false, ...shown, ...call } };
  }
  return undefined;
}

function readInput(detail: unknown): unknown {
  if (!isRecord(detail)) return undefined;
  const input = detail.input;
  if (typeof input !== "string") return input;
  try {
    return JSON.parse(input) as unknown;
  } catch {
    return undefined;
  }
}
