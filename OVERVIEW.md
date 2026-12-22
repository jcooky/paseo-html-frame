# HTML Frame

Agents show interactive HTML right in the chat: SVG drawings, contour and field plots, PDE solutions, meshes and three.js 3D models. The view appears in place, on desktop, web, iOS and Android, and you can zoom, orbit or click it without another model turn.

## How agents show a view

The plugin teaches each foreground agent the syntax it already knows:

- **Claude** gets a `show_widget` tool with the same name and fields as the visualizer Claude uses in claude.ai (`title`, `widget_code`, and a `sendPrompt` function in the page), plus `path` to show an HTML file instead of code. The tool call is replaced in the timeline by the live page.
- **Codex** is told to use its own `visualize` reference: it writes an HTML file in its working directory and links it in the reply. The plugin shows that file inline.
- **Other providers** get a `show_html` tool, which takes the page as `html` or the `path` of an HTML file, with the rules in its description. Providers that take instructions but not plugin tools are told to put the page in a fenced block whose info string is `html-frame`, optionally with `title="…"` and `height=420`, the largest height for its drawings. While such a block streams you see a placeholder instead of source code.

Every syntax renders in every chat, whichever agent wrote it.

A page in a file can hold far more data than one written into a call or a reply, and a script can write it, so the agent does not have to type the data. The plugin only reads `.html` or `.htm` files inside the agent's working directory, after resolving symlinks, up to 32 MB. The chat reads the file again whenever it shows the view, so a view changes with its file and disappears if the file is deleted.

A plain `html` or `svg` code block stays a code block, so agents can still show code. Blocks quoted inside other code blocks or inline code are left alone.

## The sandbox

Pages run in Paseo's sandboxed frame. They cannot use the network, storage, cookies, forms, popups, downloads or navigation. The only scripts they can load are pinned copies of three.js (0.187.0, including `three/addons/...`) and d3 (7.9.2) from `cdn.jsdelivr.net`, imported by bare name, so the device showing the chat needs to reach that CDN for pages that use them. Pages that use only inline SVG and scripts work offline.

A page can call `window.paseo.send(text)` or `sendPrompt(text)`, for example when you click a node, to put a follow-up question in your composer. Nothing is sent until you press Send. Pages written for MCP Apps hosts can do the same with a `ui/message` request.

Views follow the app theme, whichever one you use, including themes from plugins. A page gets Paseo's colors as CSS variables (`--paseo-bg`, `--paseo-fg`, `--paseo-accent` and more) and in `window.paseo.theme`, so it can match the chat. A page with its own light and dark styles picks the matching one: its root element has `data-theme` set to `light` or `dark`, and `prefers-color-scheme` answers with the app's theme. It then shows its own colors, not those of the exact theme. Changing the theme draws open views again in the new colors.

## Data and network

The plugin sends nothing to any service. Agent tool calls and replies stay in Paseo and go to the agent's provider as usual. The only network access is the app device loading the pinned three.js and d3 files from `cdn.jsdelivr.net` when a page imports them. For a view from a file the daemon reads the HTML file that the call or reply names from the agent's working directory and passes its text to the app.

## Settings and limits

- Turn the instructions and tool off for one agent with the label `html-frame/enabled: "false"`. Background agents and history views never get them. Replies that already contain views still render.
- A view grows to fit its page, up to 1400 px, and does not scroll inside the chat. It is at most 1200 px wide, the chat width of Paseo's Wide content setting, so with Full the text spreads out and the view keeps its size. Drawings are kept to the view's width, and to the `height` the agent gives, scaling down to fit.
- A page starts once its view has a width, so it can be blank for a moment. Its scripts then see the real size. If a page still fails, for example because the CDN did not answer, the error shows under the view with a Redraw button that loads the page again.
- A page in a file can be at most 32 MB, a page in a tool call 60,000 characters, and a page in an `html-frame` block about 200,000 characters; Paseo cuts longer calls and replies. Agents are told to use a file for more, to decimate large fields and to compute regular geometry in JavaScript.
- Android shows pages up to about 15 MB. A larger one shows a note there instead; open the chat on desktop or the web to see it.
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
