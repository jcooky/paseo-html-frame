import { MAX_HEIGHT, MIN_HEIGHT } from "./show-html";

/**
 * Finds view blocks in an assistant reply:
 *
 * - A fenced block whose info string starts with `html-frame`, holding inline HTML. Attributes
 *   follow the name: ```` ```html-frame title="Plate" height=420 ````.
 * - Codex's `visualize` reference, `U+E200 visualize U+E202 {"path": …} U+E201`, which points at an
 *   HTML file the agent wrote. `title` and `mode: "wide"` are optional.
 *
 * Other fences, indented code and inline code are left alone, so a reply can quote either syntax.
 */

export const FENCE_NAME = "html-frame";
export const CODEX_OPEN = "\ue200";
export const CODEX_SEPARATOR = "\ue202";
export const CODEX_CLOSE = "\ue201";
export const CODEX_VISUALIZE = "visualize";

export type Block =
  | { type: "text"; start: number; text: string }
  | { type: "html"; start: number; html: string; title?: string; height?: number }
  | { type: "file"; start: number; path: string; title?: string; wide: boolean }
  /** A block that opened but has not closed while the reply streams. */
  | { type: "pending"; start: number };

export type Phase = "streaming" | "complete";

interface Match {
  start: number;
  end: number;
  block: Exclude<Block, { type: "text" }>;
}

interface Fence {
  char: string;
  count: number;
  name: string;
  info: string;
  start: number;
  bodyStart: number;
}

const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const ATTRIBUTE = /([A-Za-z][\w-]*)=(?:"([^"]*)"|'([^']*)'|(\S+))/g;
const CODEX_REFERENCE = /\ue200([\w.+-]+)\ue202([^\ue200\ue201]*)\ue201/g;

/** Returns the reply split into text and blocks, or `undefined` when it has none. */
export function parseBlocks(text: string, phase: Phase): Block[] | undefined {
  const matches: Match[] = [];
  let plainStart = 0;
  let open: Fence | null = null;

  for (const line of text.matchAll(/[^\n]*(?:\n|$)/g)) {
    if (line[0].length === 0) break;
    const lineStart = line.index;
    const value = line[0].replace(/\r?\n$/, "");
    if (open) {
      const close = CLOSE_FENCE.exec(value);
      if (!close || close[1]![0] !== open.char || close[1]!.length < open.count) continue;
      if (open.name === FENCE_NAME) {
        const body = text.slice(open.bodyStart, lineStart).replace(/\r?\n$/, "");
        matches.push({ start: open.start, end: lineStart + value.length, block: htmlBlock(open, body) });
      }
      open = null;
      plainStart = lineStart + line[0].length;
      continue;
    }
    const fence = openingFence(value, lineStart, lineStart + line[0].length);
    if (!fence) continue;
    scanCodex(text, plainStart, lineStart, phase, false, matches);
    open = fence;
  }

  if (open) {
    if (open.name === FENCE_NAME && phase === "streaming") {
      matches.push({ start: open.start, end: text.length, block: { type: "pending", start: open.start } });
    }
  } else {
    scanCodex(text, plainStart, text.length, phase, true, matches);
  }

  if (matches.length === 0) return undefined;
  matches.sort((a, b) => a.start - b.start);
  const blocks: Block[] = [];
  let cursor = 0;
  for (const match of matches) {
    pushText(blocks, text, cursor, match.start);
    blocks.push(match.block);
    cursor = match.end;
  }
  pushText(blocks, text, cursor, text.length);
  return blocks;
}

function pushText(blocks: Block[], text: string, start: number, end: number) {
  const segment = text.slice(start, end);
  if (segment.trim().length > 0) blocks.push({ type: "text", start, text: segment });
}

function openingFence(value: string, start: number, bodyStart: number): Fence | null {
  const match = OPEN_FENCE.exec(value);
  if (!match) return null;
  const marker = match[1]!;
  const info = match[2]!.trim();
  // A backtick fence's info string cannot contain a backtick (CommonMark).
  if (marker[0] === "`" && info.includes("`")) return null;
  const name = info.split(/\s+/, 1)[0] ?? "";
  return { char: marker[0]!, count: marker.length, name, info, start, bodyStart };
}

function htmlBlock(fence: Fence, html: string): Match["block"] {
  const attributes = readAttributes(fence.info.slice(fence.name.length));
  const height = Number(attributes.height);
  return {
    type: "html",
    start: fence.start,
    html,
    ...(attributes.title ? { title: attributes.title } : {}),
    ...(Number.isInteger(height) && height >= MIN_HEIGHT && height <= MAX_HEIGHT ? { height } : {}),
  };
}

function readAttributes(info: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of info.matchAll(ATTRIBUTE)) {
    attributes[match[1]!] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attributes;
}

/** Codex references in `text[from, to)`, outside inline code and indented code lines. */
function scanCodex(
  text: string,
  from: number,
  to: number,
  phase: Phase,
  atEnd: boolean,
  matches: Match[],
) {
  const region = text.slice(from, to);
  if (!region.includes(CODEX_OPEN)) return;
  const code = inlineCodeSpans(region);
  let lastEnd = 0;
  for (const match of region.matchAll(CODEX_REFERENCE)) {
    lastEnd = match.index + match[0].length;
    if (match[1] !== CODEX_VISUALIZE || insideCode(region, match.index, code)) continue;
    const block = codexBlock(match[2]!, from + match.index);
    if (block) matches.push({ start: from + match.index, end: from + lastEnd, block });
  }
  // A reference still streaming in at the end of the reply.
  const tail = region.lastIndexOf(CODEX_OPEN);
  if (atEnd && phase === "streaming" && tail >= lastEnd && !region.includes(CODEX_CLOSE, tail)) {
    if (region.startsWith(CODEX_OPEN + CODEX_VISUALIZE, tail) && !insideCode(region, tail, code)) {
      matches.push({ start: from + tail, end: to, block: { type: "pending", start: from + tail } });
    }
  }
}

function codexBlock(json: string, start: number): Match["block"] | undefined {
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (typeof payload !== "object" || payload === null) return undefined;
  const { path, title, mode } = payload as Record<string, unknown>;
  if (typeof path !== "string" || path.length === 0) return undefined;
  return {
    type: "file",
    start,
    path,
    wide: mode === "wide",
    ...(typeof title === "string" && title.length > 0 ? { title } : {}),
  };
}

function insideCode(region: string, index: number, spans: readonly Span[]): boolean {
  if (spans.some((span) => span.start <= index && index < span.end)) return true;
  const lineStart = region.lastIndexOf("\n", index - 1) + 1;
  return /^(?: {4}|\t)/.test(region.slice(lineStart, index));
}

interface Span {
  start: number;
  end: number;
}

/** Backtick code spans: a run of N backticks closed by the next run of exactly N. */
function inlineCodeSpans(text: string): Span[] {
  const runs = [...text.matchAll(/`+/g)].map((run) => ({ index: run.index, length: run[0].length }));
  const spans: Span[] = [];
  for (let i = 0; i < runs.length; i++) {
    const opening = runs[i]!;
    const closing = runs.findIndex((run, j) => j > i && run.length === opening.length);
    if (closing === -1) continue;
    const close = runs[closing]!;
    spans.push({ start: opening.index, end: close.index + close.length });
    i = closing;
  }
  return spans;
}
