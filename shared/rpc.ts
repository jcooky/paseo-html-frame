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

/** Reads an HTML file a reply references (Codex `visualize`), confined to the agent's directory. */
export const readViewFileRpc = defineRpc({
  name: "html-frame.read-file",
  input: z.object({ agentId: z.string().min(1), path: z.string().min(1) }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), path: z.string(), html: z.string() }),
    z.object({ ok: z.literal(false), reason: readFileFailureSchema, message: z.string() }),
  ]),
});
