import type { PluginTheme } from "@getpaseo/plugin";
import { useComposers } from "@getpaseo/plugin/client";
import * as ui from "@getpaseo/plugin/client/ui";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import {
  type FrameTheme,
  LIBRARY_ORIGIN,
  composeFrameHtml,
  isBenignFrameError,
  isDarkColor,
} from "../shared/frame-document";
import { MAX_HEIGHT, MAX_WIDTH, MIN_HEIGHT, readPromptMessage } from "../shared/show-html";

/** Undefined on apps older than Paseo 0.20, which do not export HtmlFrame. */
const HtmlFrame: typeof ui.HtmlFrame | undefined = ui.HtmlFrame;
const Icon: typeof ui.Icon | undefined = ui.Icon;

const CSP = { resourceDomains: [LIBRARY_ORIGIN] } as const;
/** The frame always fits the page; Paseo then never scrolls it inside the chat below `max`. */
const AUTO_HEIGHT = { min: MIN_HEIGHT, max: MAX_HEIGHT } as const;

/** Ignore a page that repeats the same prompt faster than a person could click. */
const PROMPT_REPEAT_MS = 1000;

export interface CardStyles {
  root: object;
  header: object;
  title: object;
  headerAction: object;
  headerActionText: object;
  note: object;
  error: object;
  errorRow: object;
  redraw: object;
  fullscreenRoot: object;
  fullscreenHeader: object;
  fullscreenTitle: object;
  fullscreenBody: object;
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
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
      },
      title: {
        flex: 1,
        color: theme.colors.foregroundMuted,
      },
      headerAction: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 4,
        paddingVertical: 2,
      },
      headerActionText: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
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
      fullscreenRoot: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
      },
      fullscreenHeader: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      fullscreenTitle: {
        flex: 1,
        color: theme.colors.foreground,
        fontWeight: "600" as const,
      },
      fullscreenBody: {
        flex: 1,
      },
    }),
    [theme],
  );
}

/** A bordered card with an optional title line and header action, for every state of a view. */
export function Card({
  theme,
  title,
  action,
  children,
}: {
  theme: PluginTheme;
  title?: string | undefined;
  action?: ReactNode;
  children: ReactNode;
}) {
  const styles = useCardStyles(theme);
  return (
    <View style={styles.root}>
      {title || action ? (
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>
            {title ?? ""}
          </Text>
          {action}
        </View>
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
  const [fullscreen, setFullscreen] = useState(false);
  /** Bumped by Redraw: a new frame loads the page again, for example after a library failed to load. */
  const [generation, setGeneration] = useState(0);
  const lastPrompt = useRef<{ text: string; at: number } | null>(null);

  const openFullscreen = useCallback(() => setFullscreen(true), []);
  const closeFullscreen = useCallback(() => setFullscreen(false), []);

  useEffect(() => {
    if (!fullscreen) return;
    const target = globalThis as {
      addEventListener?: (type: string, listener: (event: { key?: string }) => void) => void;
      removeEventListener?: (type: string, listener: (event: { key?: string }) => void) => void;
    };
    if (typeof target.addEventListener !== "function") return;
    const onKeyDown = (event: { key?: string }) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    target.addEventListener("keydown", onKeyDown);
    return () => target.removeEventListener?.("keydown", onKeyDown);
  }, [fullscreen]);

  const frameTheme = useMemo<FrameTheme>(
    () => ({
      background: theme.colors.surface0,
      surface: theme.colors.surface1,
      foreground: theme.colors.foreground,
      muted: theme.colors.foregroundMuted,
      border: theme.colors.border,
      accent: theme.colors.accent,
      danger: theme.colors.statusDanger,
      dark: isDarkColor(theme.colors.surface0),
    }),
    [theme],
  );
  const document = useMemo(
    () => composeFrameHtml(html, frameTheme, { maxDrawingHeight: height }),
    [html, frameTheme, height],
  );
  /** Fullscreen drops the inline drawing height cap so diagrams and plots can fill the viewport. */
  const fullscreenDocument = useMemo(() => composeFrameHtml(html, frameTheme), [html, frameTheme]);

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
      setFullscreen(false);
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

  const expandButton = HtmlFrame ? (
    <Pressable
      onPress={openFullscreen}
      style={styles.headerAction}
      accessibilityRole="button"
      accessibilityLabel="Open fullscreen"
      hitSlop={8}
    >
      {Icon ? (
        <Icon name="Maximize2" size={14} color={theme.colors.foregroundMuted} />
      ) : (
        <Text style={styles.headerActionText}>Fullscreen</Text>
      )}
    </Pressable>
  ) : null;

  return (
    <>
      <Card theme={theme} title={title} action={expandButton}>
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
      {HtmlFrame && fullscreen ? (
        <Modal
          visible={fullscreen}
          animationType="fade"
          presentationStyle="fullScreen"
          onRequestClose={closeFullscreen}
        >
          <View style={styles.fullscreenRoot}>
            <View style={styles.fullscreenHeader}>
              <Text style={styles.fullscreenTitle} numberOfLines={1}>
                {title ?? "HTML View"}
              </Text>
              <Pressable
                onPress={closeFullscreen}
                style={styles.headerAction}
                accessibilityRole="button"
                accessibilityLabel="Exit fullscreen"
                hitSlop={8}
              >
                {Icon ? (
                  <Icon name="Minimize2" size={16} color={theme.colors.foreground} />
                ) : (
                  <Text style={styles.headerActionText}>Close</Text>
                )}
              </Pressable>
            </View>
            <View style={styles.fullscreenBody}>
              <HtmlFrame
                key={`fullscreen-${generation}`}
                html={fullscreenDocument}
                csp={CSP}
                fill
                scrollEnabled
                onMessage={onMessage}
                onError={onError}
              />
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}
