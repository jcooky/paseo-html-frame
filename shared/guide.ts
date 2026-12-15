import { CODEX_CLOSE, CODEX_OPEN, CODEX_SEPARATOR, CODEX_VISUALIZE, FENCE_NAME } from "./blocks";
import { D3_VERSION, THREE_VERSION } from "./frame-document";
import { MAX_HEIGHT, MAX_HTML_BYTES, MAX_WIDTH, SHOW_HTML_TOOL, SHOW_WIDGET_TOOL } from "./show-html";

/**
 * What agents are told. Each provider gets the syntax it already knows: Claude the `show_widget`
 * tool from claude.ai, Codex its own `visualize` file reference, and every other provider
 * `show_html` or the `html-frame` block. The sandbox rules are shared, and repeated in tool
 * descriptions because ACP providers drop `appendSystemPrompt` but see tool text.
 */

const WHEN =
  "When a picture explains a result better than text (SVG drawings, contour or field plots, PDE solutions, meshes, 3D models, charts)";

/** `send` is the page function that puts a follow-up prompt in the user's message box. */
function sandboxRules(send: string): string {
  return `The page runs in a sandbox:
- No network, storage, cookies, forms, popups, downloads or navigation. Inline all data in the page.
- ES modules can import "three" (r${THREE_VERSION}), "three/addons/..." (for example "three/addons/controls/OrbitControls.js") and "d3" (${D3_VERSION}) by bare name. Nothing else loads, including scripts from other CDNs.
- The view is at most ${MAX_WIDTH}px wide, narrower on phones. It grows to fit the page, up to ${MAX_HEIGHT}px, and never scrolls inside the chat, so size the page to fit: give an SVG a viewBox, width="100%" and a max-height (for example style="max-height:420px"), and give a canvas or WebGL container an explicit height (for example 420px). Never use 100vh or fixed widths wider than the chat.
- The chat can change width at any time. Size drawings with a viewBox or CSS percentages, or redraw from a ResizeObserver, rather than measuring elements only once when the page starts.
- Use the CSS variables --paseo-bg, --paseo-fg, --paseo-muted, --paseo-border and --paseo-accent so the view matches the app theme; window.paseo.theme.dark tells light from dark.
- ${send}(text) puts a follow-up prompt in the user's message box for them to send, for example when they click a node or region.

Keep pages under 1 MB. Decimate large fields or meshes before embedding them, and compute regular geometry in JavaScript instead of writing long literal arrays. Label axes, units and color scales.`;
}

const RULES = sandboxRules("window.paseo.send");
const WIDGET_RULES = sandboxRules("sendPrompt");

/** For agents that receive the `show_html` tool. */
export const TOOL_GUIDE = `## Inline HTML views (${SHOW_HTML_TOOL})

${WHEN}, call \`${SHOW_HTML_TOOL}\` with a self-contained HTML page. The user sees it inline in this chat, on desktop and phone, and can interact with it. Do not repeat the HTML in your reply.

${RULES}`;

export const TOOL_DESCRIPTION = `Show a self-contained interactive HTML page (SVG, three.js, d3, canvas) inline in the chat. ${WHEN.replace("When", "Use it when")}. The user sees and can interact with it; do not repeat it in prose.

${RULES}`;

/** For agents without plugin tools: the same view from a fenced block in the reply. */
export const FENCE_GUIDE = `## Inline HTML views

${WHEN}, put a self-contained HTML page in a fenced block whose info string is \`${FENCE_NAME}\`, optionally with a title and the largest height in px for its drawings:

\`\`\`\`
\`\`\`${FENCE_NAME} title="Temperature field" height=420
<svg>…</svg>
\`\`\`
\`\`\`\`

The user sees the live page in place of the block, on desktop and phone. Use a plain \`html\` fence when you want to show code instead. If the page itself contains three backticks, open and close the block with four.

${RULES}`;

/** For Claude: the visualizer it knows from claude.ai, with Paseo's rules. */
export const WIDGET_GUIDE = `## Inline visuals (${SHOW_WIDGET_TOOL})

${WHEN}, call \`${SHOW_WIDGET_TOOL}\` with \`title\` (a short snake_case name) and \`widget_code\` (an SVG starting with <svg, or an HTML fragment with <style> first and <script> last). It renders inline in this chat, on desktop and phone, and the user can interact with it. Keep explanations in your reply text, outside the tool call, and do not repeat the code.

This is Paseo, not claude.ai: there is no read_me step and none of claude.ai's CSS classes or variables exist. Follow these rules instead.

${WIDGET_RULES}`;

export const WIDGET_DESCRIPTION = `Show an SVG drawing or an interactive HTML widget inline in the chat, alongside your text. ${WHEN.replace("When", "Use it when")}. Code starting with <svg is drawn as SVG; anything else is an HTML fragment. There is no read_me step in Paseo.

${WIDGET_RULES}`;

/** A Codex visualize reference, exactly as Codex writes it. */
export function codexReference(path: string, title?: string): string {
  const payload = JSON.stringify(title === undefined ? { path } : { path, title });
  return `${CODEX_OPEN}${CODEX_VISUALIZE}${CODEX_SEPARATOR}${payload}${CODEX_CLOSE}`;
}

/** For Codex: its own visualize reference to an HTML file in the working directory. */
export function codexGuide(cwd: string): string {
  return `## Inline visuals

${WHEN}, write a self-contained HTML page to a new .html file inside ${cwd}, then show it with your visualize reference on its own line in the reply:

${codexReference(`${cwd}/view.html`, "Temperature field")}

The reference wraps the JSON in the private-use characters U+E200, U+E202 and U+E201 exactly as above; "title" is optional. Paseo replaces it with the live page, on desktop and phone. Use an absolute path inside ${cwd}; files elsewhere, files that are not .html and files over ${MAX_HTML_BYTES / 1_000_000} MB are not shown. Write a new file for each view instead of overwriting one an earlier reply showed, because the chat reads the file again whenever it shows the reply. Never put the reference in a code block or inline code, which shows it as text.

${RULES}`;
}
