import { CODEX_CLOSE, CODEX_OPEN, CODEX_SEPARATOR, CODEX_VISUALIZE, FENCE_NAME } from "./blocks";
import { D3_VERSION, THREE_VERSION } from "./frame-document";
import {
  MAX_ANDROID_LENGTH,
  MAX_BLOCK_LENGTH,
  MAX_FILE_BYTES,
  MAX_HEIGHT,
  MAX_INLINE_LENGTH,
  MAX_WIDTH,
  SHOW_HTML_TOOL,
  SHOW_WIDGET_TOOL,
} from "./show-html";

/**
 * What agents are told. Each provider gets the syntax it already knows: Claude the `show_widget`
 * tool from claude.ai, Codex its own `visualize` file reference, and every other provider
 * `show_html` or the `html-frame` block. The sandbox rules are shared, and repeated in tool
 * descriptions because ACP providers drop `appendSystemPrompt` but see tool text.
 */

const WHEN =
  "When a picture explains a result better than text (SVG drawings, contour or field plots, PDE solutions, meshes, 3D models, charts)";

const FILE_LIMIT = `${MAX_FILE_BYTES / 1024 / 1024} MB`;

function count(value: number): string {
  return value.toLocaleString("en-US");
}

/** When a tool call carries the page itself, and when it names a file. */
function toolSize(codeField: string): string {
  return `Give the page in \`${codeField}\` when it is short, at most ${count(MAX_INLINE_LENGTH)} characters. When it is longer or carries computed data, write it to a new .html file inside your working directory, with a script if the data comes from files or a program, and give the file's \`path\` instead of \`${codeField}\`; a file can be up to ${FILE_LIMIT}. Keep the file and use a new one for each view, because the chat reads it again whenever it shows the view.`;
}

/**
 * `send` is the page function that puts a follow-up prompt in the user's message box; `size` says
 * how much the page may hold.
 */
function sandboxRules(send: string, size: string): string {
  return `The page runs in a sandbox:
- No network, storage, cookies, forms, popups, downloads or navigation. Inline all data in the page.
- ES modules can import "three" (r${THREE_VERSION}), "three/addons/..." (for example "three/addons/controls/OrbitControls.js") and "d3" (${D3_VERSION}) by bare name. Nothing else loads, including scripts from other CDNs.
- The view is at most ${MAX_WIDTH}px wide, narrower on phones. It grows to fit the page, up to ${MAX_HEIGHT}px, and never scrolls inside the chat, so size the page to fit: give an SVG a viewBox, width="100%" and a max-height (for example style="max-height:420px"), and give a canvas or WebGL container an explicit height (for example 420px). Never use 100vh or fixed widths wider than the chat.
- The chat can change width at any time. Size drawings with a viewBox or CSS percentages, or redraw from a ResizeObserver, rather than measuring elements only once when the page starts.
- Take the page's colors from the app theme when it runs, also in a file a script writes. Paseo has many themes, not one light and one dark, the user's devices can use different ones, and the theme can change later, so never hard-code background, text, line or accent colors, not even as a fallback. Plain HTML text and the page background already follow the theme: leave them unset. Where color is not inherited, use --paseo-fg, --paseo-bg, --paseo-surface (panels), --paseo-muted, --paseo-border, --paseo-accent and --paseo-accent-fg (text on accent) in CSS and SVG, and in canvas and WebGL read the same colors as strings from window.paseo.theme: foreground, background, surface, muted, border, accent, accentForeground. Its boolean dark tells dark themes from light ones. Colormaps and series colors stand for data, so keep those fixed and readable on both.
- ${send}(text) puts a follow-up prompt in the user's message box for them to send, for example when they click a node or region.

${size}

Large pages load slowly on phones, and Android shows at most about ${MAX_ANDROID_LENGTH / 1_000_000} MB. Decimate large fields or meshes to what the view needs before embedding them, and compute regular geometry in JavaScript instead of writing long literal arrays. Label axes, units and color scales.`;
}

const RULES = sandboxRules("window.paseo.send", toolSize("html"));
const WIDGET_RULES = sandboxRules("sendPrompt", toolSize("widget_code"));
const BLOCK_RULES = sandboxRules("window.paseo.send", `Keep the page under ${count(MAX_BLOCK_LENGTH)} characters.`);
const CODEX_RULES = sandboxRules("window.paseo.send", `The file can be up to ${FILE_LIMIT}. Write it with a script when it carries computed data.`);

/** For agents that receive the `show_html` tool. */
export const TOOL_GUIDE = `## Inline HTML views (${SHOW_HTML_TOOL})

${WHEN}, call \`${SHOW_HTML_TOOL}\` with a self-contained HTML page: its code in \`html\`, or the \`path\` of an .html file. The user sees it inline in this chat, on desktop and phone, and can interact with it. Do not repeat the HTML in your reply.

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

${BLOCK_RULES}`;

/** For Claude: the visualizer it knows from claude.ai, with Paseo's rules. */
export const WIDGET_GUIDE = `## Inline visuals (${SHOW_WIDGET_TOOL})

${WHEN}, call \`${SHOW_WIDGET_TOOL}\` with \`title\` (a short snake_case name) and either \`widget_code\` (an SVG starting with <svg, or an HTML fragment with <style> first and <script> last) or \`path\` (an .html file with the same content). It renders inline in this chat, on desktop and phone, and the user can interact with it. Keep explanations in your reply text, outside the tool call, and do not repeat the code.

This is Paseo, not claude.ai: there is no read_me step and none of claude.ai's CSS classes or variables exist. Follow these rules instead.

${WIDGET_RULES}`;

export const WIDGET_DESCRIPTION = `Show an SVG drawing or an interactive HTML widget inline in the chat, alongside your text. ${WHEN.replace("When", "Use it when")}. Code starting with <svg is drawn as SVG; anything else is an HTML fragment. Give the code itself, or the path of an .html file. There is no read_me step in Paseo.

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

The reference wraps the JSON in the private-use characters U+E200, U+E202 and U+E201 exactly as above; "title" is optional. Paseo replaces it with the live page, on desktop and phone. Use an absolute path inside ${cwd}; files elsewhere, files that are not .html and files over ${FILE_LIMIT} are not shown. Write a new file for each view instead of overwriting one an earlier reply showed, because the chat reads the file again whenever it shows the reply. Never put the reference in a code block or inline code, which shows it as text.

${CODEX_RULES}`;
}
