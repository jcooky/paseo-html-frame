import { FENCE_GUIDE, TOOL_GUIDE, WIDGET_GUIDE, codexGuide } from "../shared/guide";
import { SHOW_HTML_TOOL, SHOW_WIDGET_TOOL } from "../shared/show-html";

/** Label that turns the plugin off for one agent: `html-frame/enabled: "false"`. */
export const ENABLED_LABEL = "html-frame/enabled";

export const CLAUDE_PROVIDER = "claude";
export const CODEX_PROVIDER = "codex";

export interface OpenRequestLike {
  readonly provider: string;
  readonly cwd: string;
  readonly purpose: string;
  readonly background: boolean;
  readonly labels: Readonly<Record<string, string>>;
  readonly capabilities: {
    readonly tools: boolean;
    readonly disabledTools: readonly string[];
    readonly appendSystemPrompt: boolean;
  };
}

/**
 * What this plugin adds to a session open. Each provider gets the syntax it already knows:
 *
 * - Claude: the `show_widget` tool, shaped like Claude's visualizer in claude.ai.
 * - Codex: instructions for its own `visualize` reference to an HTML file.
 * - Any other provider: the `show_html` tool, or, without plugin tools, the `html-frame` block.
 * - `none`: history opens, background helpers, the opt-out label, or nothing would reach the agent.
 *
 * A tool's guide is added only when the provider applies instructions; ACP providers drop them,
 * so tool descriptions repeat the rules. Replies render every syntax whichever way they came.
 */
export type SessionPlan =
  | {
      kind: "tool";
      tool: typeof SHOW_HTML_TOOL | typeof SHOW_WIDGET_TOOL;
      guide: string | undefined;
    }
  | { kind: "instructions"; guide: string }
  | { kind: "none" };

export function planSession(request: OpenRequestLike): SessionPlan {
  if (request.purpose !== "interactive" || request.background) return { kind: "none" };
  if (request.labels[ENABLED_LABEL] === "false") return { kind: "none" };
  const { tools, disabledTools, appendSystemPrompt } = request.capabilities;
  const canAttach = (name: string) => tools && !disabledTools.includes(name);

  if (request.provider === CLAUDE_PROVIDER && canAttach(SHOW_WIDGET_TOOL)) {
    return { kind: "tool", tool: SHOW_WIDGET_TOOL, guide: appendSystemPrompt ? WIDGET_GUIDE : undefined };
  }
  if (request.provider === CODEX_PROVIDER && appendSystemPrompt) {
    return { kind: "instructions", guide: codexGuide(request.cwd) };
  }
  if (canAttach(SHOW_HTML_TOOL)) {
    return { kind: "tool", tool: SHOW_HTML_TOOL, guide: appendSystemPrompt ? TOOL_GUIDE : undefined };
  }
  if (appendSystemPrompt) return { kind: "instructions", guide: FENCE_GUIDE };
  return { kind: "none" };
}
