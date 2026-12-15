import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { ReadFileFailure } from "../shared/rpc";
import { readViewFileRpc } from "../shared/rpc";
import { MAX_HTML_BYTES } from "../shared/show-html";

type Output = RpcOutput<typeof readViewFileRpc>;

const HTML_EXTENSIONS = new Set([".html", ".htm"]);

function fail(reason: ReadFileFailure, message: string): Output {
  return { ok: false, reason, message };
}

/**
 * Reads `requested` if, after resolving symlinks, it is an HTML file inside `root`. A reply comes
 * from the agent, and an agent can be steered by what it reads, so the plugin never serves files
 * from outside the directory the agent works in.
 */
export async function readViewFile(root: string, requested: string): Promise<Output> {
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
  if (info.size > MAX_HTML_BYTES) {
    return fail("too-large", `${absolute} is ${info.size} bytes; the limit is ${MAX_HTML_BYTES}.`);
  }
  return { ok: true, path: real, html: await readFile(real, "utf8") };
}

export async function handleReadViewFile(
  { agentId, path: requested }: RpcInput<typeof readViewFileRpc>,
  { paseo }: PluginHandlerContext,
): Promise<Output> {
  const snapshot = await paseo.agents.ref(agentId).refresh();
  const cwd = snapshot?.agent.cwd;
  if (!cwd) return fail("no-agent", `Agent ${agentId} has no working directory on this host.`);
  return readViewFile(cwd, requested);
}
