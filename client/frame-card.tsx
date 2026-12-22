import type { PluginTheme } from "@getpaseo/plugin";
import { useComposers } from "@getpaseo/plugin/client";
import * as ui from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import {
  type FrameTheme,
  LIBRARY_ORIGIN,
  composeFrameHtml,
  isBenignFrameError,
  isDarkColor,
} from "../shared/frame-document";
import {
  MAX_ANDROID_LENGTH,
  MAX_HEIGHT,
  MAX_WIDTH,
  MIN_HEIGHT,
  readPromptMessage,
} from "../shared/show-html";

/** Undefined on apps older than Paseo 0.20, which do not export HtmlFrame. */
const HtmlFrame: typeof ui.HtmlFrame | undefined = ui.HtmlFrame;

const CSP = { resourceDomains: [LIBRARY_ORIGIN] } as const;
/** The frame always fits the page; Paseo then never scrolls it inside the chat below `max`. */
const AUTO_HEIGHT = { min: MIN_HEIGHT, max: MAX_HEIGHT } as const;

/** Ignore a page that repeats the same prompt faster than a person could click. */
const PROMPT_REPEAT_MS = 1000;

export interface CardStyles {
  root: object;
  title: object;
  note: object;
  error: object;
  errorRow: object;
  redraw: object;
}

export function useCardStyles(theme: PluginTheme): CardStyles {
  return useMemo(
    () => ({
      root: {
        width: "100%" as const,
        maxWidth: MAX_WIDTH,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        overflow: "hidden" as const,
        backgroundColor: theme.colors.surface0,
      },
      title: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        color: theme.colors.foregroundMuted,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
      },
      note: { padding: 12, color: theme.colors.foregroundMuted },
      error: { flex: 1, color: theme.colors.statusDanger },
      errorRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 6,
      },
      redraw: { color: theme.colors.accent, fontWeight: "600" as const },
    }),
    [theme],
  );
}

/** A bordered card with an optional title line, for every state of a view. */
export function Card({
  theme,
  title,
  children,
}: {
  theme: PluginTheme;
  title?: string | undefined;
  children: ReactNode;
}) {
  const styles = useCardStyles(theme);
  return (
    <View style={styles.root}>
      {title ? (
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export function CardNote({ theme, children }: { theme: PluginTheme; children: ReactNode }) {
  return <Text style={useCardStyles(theme).note}>{children}</Text>;
}

export interface FrameCardProps {
  agentId: string;
  theme: PluginTheme;
  html: string;
  title?: string | undefined;
  /** Largest drawing height the agent asked for; the frame itself still fits the page. */
  height?: number | undefined;
}

/** The live page: theme, import map and bridge added, follow-ups routed to the agent's composer. */
export function FrameCard({ agentId, theme, html, title, height }: FrameCardProps) {
  const styles = useCardStyles(theme);
  const composers = useComposers({ agentId });
  const [error, setError] = useState<string | null>(null);
  /** Bumped by Redraw: a new frame loads the page again, for example after a library failed to load. */
  const [generation, setGeneration] = useState(0);
  const lastPrompt = useRef<{ text: string; at: number } | null>(null);

  const frameTheme = useMemo<FrameTheme>(
    () => ({
      background: theme.colors.surface0,
      surface: theme.colors.surface1,
      foreground: theme.colors.foreground,
      muted: theme.colors.foregroundMuted,
      border: theme.colors.border,
      accent: theme.colors.accent,
      accentForeground: theme.colors.accentForeground,
      danger: theme.colors.statusDanger,
      dark: isDarkColor(theme.colors.surface0),
    }),
    [theme],
  );
  const document = useMemo(
    () => composeFrameHtml(html, frameTheme, { maxDrawingHeight: height }),
    [html, frameTheme, height],
  );

  const onMessage = useCallback(
    (message: unknown) => {
      const text = readPromptMessage(message);
      if (!text) return;
      const now = Date.now();
      const last = lastPrompt.current;
      if (last && last.text === text && now - last.at < PROMPT_REPEAT_MS) return;
      lastPrompt.current = { text, at: now };
      const composer = composers[0];
      if (!composer) return;
      composer.insertText(composer.prompt.length > 0 ? `\n${text}` : text);
      composer.focus().catch(() => {});
    },
    [composers],
  );

  const onError = useCallback((event: ui.HtmlFrameErrorEvent) => {
    if (event.type !== "script" && event.type !== "load") return;
    if (isBenignFrameError(event.message)) return;
    setError(event.message);
  }, []);

  const redraw = useCallback(() => {
    setError(null);
    setGeneration((value) => value + 1);
  }, []);

  if (Platform.OS === "android" && document.length > MAX_ANDROID_LENGTH) {
    return (
      <Card theme={theme} title={title}>
        <CardNote theme={theme}>
          This view is {Math.round(document.length / 1_000_000)} MB, more than Android can show. Open the chat on
          desktop or the web to see it.
        </CardNote>
      </Card>
    );
  }

  return (
    <Card theme={theme} title={title}>
      {HtmlFrame ? (
        <HtmlFrame
          key={generation}
          html={document}
          csp={CSP}
          autoHeight={AUTO_HEIGHT}
          onMessage={onMessage}
          onError={onError}
        />
      ) : (
        <CardNote theme={theme}>Update Paseo to 0.20 or later to see this view.</CardNote>
      )}
      {error ? (
        <View style={styles.errorRow}>
          <Text style={styles.error} numberOfLines={3}>
            {error}
          </Text>
          <Pressable onPress={redraw} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.redraw}>Redraw</Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}
