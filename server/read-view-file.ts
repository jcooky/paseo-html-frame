import { Buffer } from "node:buffer";
import { open, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { ReadFileFailure } from "../shared/rpc";
import { readViewFileRpc } from "../shared/rpc";
import { MAX_FILE_BYTES } from "../shared/show-html";

type Output = RpcOutput<typeof readViewFileRpc>;
type Failure = Extract<Output, { ok: false }>;

/** Bytes in one part of a file. */
export const PART_BYTES = 2 * 1024 * 1024;

const HTML_EXTENSIONS = new Set([".html", ".htm"]);

function fail(reason: ReadFileFailure, message: string): Failure {
  return { ok: false, reason, message };
}

export interface ViewFile {
  ok: true;
  /** Absolute, with symlinks resolved. */
  path: string;
  size: number;
  version: string;
}

/**
 * Finds `requested` if, after resolving symlinks, it is an HTML file inside `root`. Calls and
 * replies come from the agent, and an agent can be steered by what it reads, so the plugin never
 * serves files from outside the directory the agent works in.
 */
export async function findViewFile(root: string, requested: string): Promise<ViewFile | Failure> {
  const absolute = path.resolve(root, requested);
  if (!HTML_EXTENSIONS.has(path.extname(absolute).toLowerCase())) {
    return fail("not-html", `${requested} is not an .html file.`);
  }
  let realRoot: string;
  let real: string;
  try {
    realRoot = await realpath(root);
    real = await realpath(absolute);
  } catch {
    return fail("not-found", `${absolute} does not exist.`);
  }
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
    return fail("outside-workspace", `${absolute} is outside the agent's directory ${realRoot}.`);
  }
  const info = await stat(real);
  if (!info.isFile()) return fail("not-found", `${absolute} is not a file.`);
  if (info.size > MAX_FILE_BYTES) {
    return fail("too-large", `${absolute} is ${info.size} bytes; the limit is ${MAX_FILE_BYTES}.`);
  }
  return { ok: true, path: real, size: info.size, version: `${info.mtimeMs}-${info.size}` };
}

/** One part of the file, from byte `offset`. */
export async function readViewFile(root: string, requested: string, offset = 0): Promise<Output> {
  const file = await findViewFile(root, requested);
  if (!file.ok) return file;
  const handle = await open(file.path, "r");
  try {
    const buffer = Buffer.alloc(Math.min(PART_BYTES, Math.max(0, file.size - offset)));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
    const atEnd = offset + bytesRead >= file.size || bytesRead === 0;
    const length = atEnd ? bytesRead : wholeCharacters(buffer.subarray(0, bytesRead));
    return {
      ok: true,
      path: file.path,
      html: buffer.toString("utf8", 0, length),
      version: file.version,
      next: atEnd ? null : offset + length,
    };
  } finally {
    await handle.close();
  }
}

/** Length of `bytes` without a UTF-8 character that its end cuts in two. */
function wholeCharacters(bytes: Buffer): number {
  for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
    const byte = bytes[bytes.length - back]!;
    if ((byte & 0xc0) === 0x80) continue;
    const size = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
    return size > back ? bytes.length - back : bytes.length;
  }
  return bytes.length;
}

export async function handleReadViewFile(
  { agentId, path: requested, offset }: RpcInput<typeof readViewFileRpc>,
  { paseo }: PluginHandlerContext,
): Promise<Output> {
  const snapshot = await paseo.agents.ref(agentId).refresh();
  const cwd = snapshot?.agent.cwd;
  if (!cwd) return fail("no-agent", `Agent ${agentId} has no working directory on this host.`);
  return readViewFile(cwd, requested, offset);
}
