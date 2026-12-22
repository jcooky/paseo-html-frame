import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import * as ui from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Text } from "react-native";
import { loadViewFile } from "../shared/load-view-file";
import { readViewFileRpc } from "../shared/rpc";
import type { HtmlFrameData } from "../shared/show-html";
import type { FileData, TextData } from "../shared/timeline";
import { Card, CardNote, FrameCard } from "./frame-card";

const Markdown: typeof ui.Markdown | undefined = ui.Markdown;

/** Inline HTML: from a `show_html` call or an `html-frame` block. */
export function HtmlView({ agentId, item, theme }: PluginTimelineItemProps<HtmlFrameData>) {
  const { html, title, height } = item.data;
  return <FrameCard agentId={agentId} theme={theme} html={html} title={title} height={height} />;
}

/**
 * A file named by a tool call or a Codex `visualize` reference: the daemon reads it, confined to the
 * agent's directory.
 */
export function FileView({ agentId, item, theme }: PluginTimelineItemProps<FileData>) {
  const { path, title, height, call } = item.data;
  const readFile = useRpc(readViewFileRpc);
  const query = useQuery({
    queryKey: ["paseo-html-frame", "file", agentId, path, call ?? null],
    queryFn: () => loadViewFile(readFile, agentId, path),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const caption = title ?? basename(path);

  if (query.isPending) {
    return (
      <Card theme={theme} title={caption}>
        <CardNote theme={theme}>Loading {path}</CardNote>
      </Card>
    );
  }
  const result = query.data;
  if (!result || !result.ok) {
    const message = result?.message ?? String(query.error ?? "Could not read the file.");
    return (
      <Card theme={theme} title={caption}>
        <CardNote theme={theme}>{message}</CardNote>
      </Card>
    );
  }
  return <FrameCard agentId={agentId} theme={theme} html={result.html} title={caption} height={height} />;
}

/** Reply text around the blocks, drawn as Paseo draws replies. */
export function TextView({ item, theme }: PluginTimelineItemProps<TextData>) {
  if (Markdown) return <Markdown>{item.data.text}</Markdown>;
  return <Text style={{ color: theme.colors.foreground }}>{item.data.text}</Text>;
}

/** A block still streaming in: a placeholder instead of HTML source scrolling past. */
export function PendingView({ theme }: PluginTimelineItemProps<Record<string, never>>) {
  return (
    <Card theme={theme}>
      <CardNote theme={theme}>Preparing view…</CardNote>
    </Card>
  );
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}
