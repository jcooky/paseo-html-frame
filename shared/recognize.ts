import {
  type HtmlFrameData,
  SHOW_HTML_TOOL,
  SHOW_WIDGET_TOOL,
  captionFromIdentifier,
  isRecord,
  showHtmlInputSchema,
  showWidgetInputSchema,
} from "./show-html";

/** The fields of a `tool_call` timeline item this plugin reads. */
export interface ToolCallLike {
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

/**
 * Returns the frame data for a `show_html` or `show_widget` call whose input is complete and
 * valid. Anything else (another tool, a failed or canceled call, input still streaming) returns
 * `undefined`, which keeps Paseo's own row, so errors stay visible.
 */
export function readShowHtmlCall(item: ToolCallLike): HtmlFrameData | undefined {
  const tool = viewToolOf(item);
  if (!tool) return undefined;
  if (item.status === "failed" || item.status === "canceled") return undefined;
  const input = readInput(item.detail);
  if (tool === SHOW_WIDGET_TOOL) {
    const parsed = showWidgetInputSchema.safeParse(input);
    if (!parsed.success) return undefined;
    return { html: parsed.data.widget_code, title: captionFromIdentifier(parsed.data.title) };
  }
  const parsed = showHtmlInputSchema.safeParse(input);
  if (!parsed.success) return undefined;
  const { title, html, height } = parsed.data;
  return {
    html,
    ...(title === undefined ? {} : { title }),
    ...(height === undefined ? {} : { height }),
  };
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
