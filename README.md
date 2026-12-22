# paseo-html-frame

A Paseo plugin that shows agent-written HTML, SVG, d3 and three.js views inline in the chat. [OVERVIEW.md](OVERVIEW.md) is the user-facing description (it becomes the registry listing page, so it must not contain install commands). This file is for running and developing the plugin.

| Claude: steady-state temperature with isotherms and a click probe | Codex: first bending mode of a plate, as a 3D surface you can orbit |
| --- | --- |
| <img src="assets/chat-contour.png" alt="A Paseo chat showing a contour plot of steady-state temperature in a 2 m by 1 m steel plate, drawn by Claude, with a probe reading 52.5 °C" width="100%"> | <img src="assets/chat-3d-plate.png" alt="A Paseo chat in which Codex answers a prompt with a 3D surface of the first bending mode of a simply supported plate, colored by deflection" width="100%"> |

Both are screenshots of real replies in Paseo's web app.

## Requirements

- Paseo daemon 0.21.1 or later with plugins enabled (`pluginsEnabled: true` in `<paseo home>/config.json`).
- A Paseo app of 0.20 or later on the device that shows the chat. Older apps show a note instead of the view.
- That device must reach `https://cdn.jsdelivr.net` for pages that import three.js or d3.

## Install

From GitHub:

```bash
paseo plugin install git:jcooky/paseo-html-frame
paseo plugin ls            # paseo-html-frame should be "running"
```

From a local checkout, for development:

```bash
git clone https://github.com/jcooky/paseo-html-frame
cd paseo-html-frame
npm install                # development tools only; the plugin has no runtime dependencies
npm run typecheck
paseo plugin install "$PWD"
```

Paseo runs a local install from its folder. Open agents reopen before their next prompt and pick up the tool and instructions; a running turn is not interrupted. Background agents never get them.

## Try it

Open a new Claude agent in Paseo and send one of these.

1. A deterministic check of the reply block, which needs no tool:

   ````text
   Reply with exactly this block and nothing else:

   ```html-frame title="Smoke test" height=160
   <svg viewBox="0 0 300 120" width="100%"><circle cx="60" cy="60" r="40" fill="var(--paseo-accent)"/><text x="120" y="66" fill="var(--paseo-fg)">Click me</text><rect width="300" height="120" fill="transparent" onclick="paseo.send('The circle was clicked')"/></svg>
   ```
   ````

   You should see a circle instead of code. Clicking it puts "The circle was clicked" in the composer without sending it.

2. The `show_html` tool with a ready-made page:

   > Show examples/plate-3d.html inline.

   Claude calls `show_widget` with the file's `path`; the call is replaced by the 3D view.

3. A page the agent writes itself:

   > Solve steady-state heat conduction on a 2 by 1 plate with the top edge at 100 sin(pi x) and the other edges at 0, and show the temperature contour inline.

   Click the plot to put a probe question in the composer.

Claude agents get `show_widget` (the shape of Claude's claude.ai visualizer); other providers with plugin tools get `show_html`. Both take the page as code (`widget_code` or `html`, at most 60,000 characters) or as the `path` of an HTML file. Codex agents are instead told to write an HTML file in their working directory and link it with Codex's own `visualize` reference; the plugin draws that file inline. Files must be `.html` or `.htm`, at most 32 MB and inside the agent's working directory. To try it, open a Codex agent and ask for the same heat-conduction view.

To keep one agent free of the plugin, give it the label `html-frame/enabled: "false"`.

## Develop

```bash
npm run typecheck
npm test                     # parser, file reader, guides and frame document
npm run check:examples       # renders examples/ in a Paseo-like sandbox in headless Chromium
paseo plugin reload paseo-html-frame
paseo plugin logs paseo-html-frame
```

Edits to a local install take effect after `paseo plugin reload paseo-html-frame`; do not restart the daemon. If a view does not appear, check `paseo plugin ls` for a load error and the app console for `[Plugins] Timeline transformer failed`.

## Other reply plugins

Only one plugin can rewrite a given assistant reply, and this plugin rewrites only replies that contain a view. Paseo 0.20 and later render LaTeX math natively, including in the text around a view, so a separate math plugin is not needed. A plugin that also rewrites finished replies, such as `math-renderer`, can take a reply with both a formula and a view first, and the view then falls back to source.

## Remove

```bash
paseo plugin disable paseo-html-frame   # keep it installed but off
paseo plugin remove paseo-html-frame    # unregister; this folder is kept
```
