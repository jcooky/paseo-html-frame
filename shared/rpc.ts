import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const readFileFailureSchema = z.enum([
  "no-agent",
  "not-html",
  "outside-workspace",
  "not-found",
  "too-large",
]);

export type ReadFileFailure = z.output<typeof readFileFailureSchema>;

/**
 * Reads one part of an HTML file that a tool call or a reply (Codex `visualize`) shows, confined to
 * the agent's directory. A file comes in parts so that a large one does not hold up the chat on the
 * same connection, or run into the relay's 32 MB message limit. Read from `offset` 0, then from
 * each `next` until it is null; `version` changes when the file does.
 */
export const readViewFileRpc = defineRpc({
  name: "html-frame.read-file",
  input: z.object({
    agentId: z.string().min(1),
    path: z.string().min(1),
    offset: z.number().int().min(0).default(0),
  }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      path: z.string(),
      html: z.string(),
      version: z.string(),
      next: z.number().int().nullable(),
    }),
    z.object({ ok: z.literal(false), reason: readFileFailureSchema, message: z.string() }),
  ]),
});
