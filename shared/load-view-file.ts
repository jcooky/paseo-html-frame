import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { readViewFileRpc } from "./rpc";

type ReadPart = (
  input: Required<RpcInput<typeof readViewFileRpc>>,
) => Promise<RpcOutput<typeof readViewFileRpc>>;

export type LoadedFile = { ok: true; html: string } | { ok: false; message: string };

/** Reads a whole view file, part by part. */
export async function loadViewFile(readPart: ReadPart, agentId: string, path: string): Promise<LoadedFile> {
  const parts: string[] = [];
  let version: string | undefined;
  let offset: number | null = 0;
  while (offset !== null) {
    const part: RpcOutput<typeof readViewFileRpc> = await readPart({ agentId, path, offset });
    if (!part.ok) return { ok: false, message: part.message };
    version ??= part.version;
    // Parts of two versions would make a page that never existed.
    if (part.version !== version) return { ok: false, message: `${part.path} changed while it was being read.` };
    parts.push(part.html);
    offset = part.next;
  }
  return { ok: true, html: parts.join("") };
}
