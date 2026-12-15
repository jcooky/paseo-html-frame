# HTML Frame

Agents show interactive HTML right in the chat: SVG drawings, contour and field plots, PDE solutions, meshes and three.js 3D models. The view appears in place, on desktop, web, iOS and Android, and you can zoom, orbit or click it without another model turn.

## How agents show a view

The plugin teaches each foreground agent the syntax it already knows:

- **Claude** gets a `show_widget` tool with the same name and fields as the visualizer Claude uses in claude.ai (`title`, `widget_code`, and a `sendPrompt` function in the page). The tool call is replaced in the timeline by the live page.
- **Codex** is told to use its own `visualize` reference: it writes an HTML file in its working directory and links it in the reply. The plugin shows that file inline. It only reads `.html` or `.htm` files inside the agent's working directory, after resolving symlinks, up to 1 MB.
- **Other providers** get a `show_html` tool with the rules in its description. Providers that take instructions but not plugin tools are told to put the page in a fenced block whose info string is `html-frame`, optionally with `title="…"` and `height=420`, the largest height for its drawings. While such a block streams you see a placeholder instead of source code.

Every syntax renders in every chat, whichever agent wrote it.

A plain `html` or `svg` code block stays a code block, so agents can still show code. Blocks quoted inside other code blocks or inline code are left alone.

## The sandbox

Pages run in Paseo's sandboxed frame. They cannot use the network, storage, cookies, forms, popups, downloads or navigation. The only scripts they can load are pinned copies of three.js (0.187.0, including `three/addons/...`) and d3 (7.9.2) from `cdn.jsdelivr.net`, imported by bare name, so the device showing the chat needs to reach that CDN for pages that use them. Pages that use only inline SVG and scripts work offline.

A page can call `window.paseo.send(text)` or `sendPrompt(text)`, for example when you click a node, to put a follow-up question in your composer. Nothing is sent until you press Send. Pages written for MCP Apps hosts can do the same with a `ui/message` request.

## Data and network

The plugin sends nothing to any service. Agent tool calls and replies stay in Paseo and go to the agent's provider as usual. The only network access is the app device loading the pinned three.js and d3 files from `cdn.jsdelivr.net` when a page imports them. For Codex `visualize` references the daemon reads the referenced HTML file from the agent's working directory and passes its text to the app.

## Settings and limits

- Turn the instructions and tool off for one agent with the label `html-frame/enabled: "false"`. Background agents and history views never get them. Replies that already contain views still render.
- A view grows to fit its page, up to 1400 px, and does not scroll inside the chat. It is at most 1200 px wide, the chat width of Paseo's Wide content setting, so with Full the text spreads out and the view keeps its size. Drawings are kept to the view's width, and to the `height` the agent gives, scaling down to fit.
- A page starts once its view has a width, so it can be blank for a moment. Its scripts then see the real size. If a page still fails, for example because the CDN did not answer, the error shows under the view with a Redraw button that loads the page again.
- A page can be at most 1 MB. Agents are told to decimate large fields and compute regular geometry in JavaScript.
- Replies with a view are drawn by this plugin, including the text around the view. See below before using it with math-renderer or another plugin that rewrites replies.
- Requires Paseo 0.20 or later on the app that shows the chat; older apps show a note instead of the view.
- WebGL inside the frame works on desktop and web. On iOS and Android it depends on the device's WebView.

## Using it with math-renderer

Paseo draws each assistant reply through at most one plugin. This plugin takes only replies that contain an `html-frame` block or a Codex `visualize` reference, and draws the text around the view with Paseo's own Markdown, which renders LaTeX formulas in Paseo 0.20 and later.

math-renderer takes finished replies that contain a formula and does not step aside for these views. With both plugins on:

- A finished reply with both a formula and a view is drawn by math-renderer. The view shows while the reply streams, then turns back into its source, the HTML block or the reference's JSON, when the reply finishes.
- Replies with a view and no formula, and replies with formulas and no view, are not affected.
- Views from `show_widget` and `show_html` tool calls are not affected, because they are separate timeline items.

Paseo 0.20 and later render LaTeX formulas without a plugin, so turning math-renderer off in Settings > Plugins avoids the conflict. The same applies to any other plugin that rewrites finished assistant replies.
