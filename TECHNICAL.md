# indietok: Technical documentation

Manifest V3 browser extension for Chrome (111+) and Firefox (128+), using a `MAIN` world script, an `ISOLATED` content script, and injected CSS.

## Architecture

`manifest.json` registers two content scripts at `document_start`: `src/injected.js` in `world: "MAIN"` (direct access to React Fiber, Draft.js `EditorState`, and `history.pushState`/`replaceState`), and `src/content.js` with `src/styles.css` in the `ISOLATED` world.

`src/styles.css` keeps `[data-e2e="repost-tab"]` from being hidden via `display: none`, `visibility: hidden`, or `opacity: 0`. It also hides `.DraftEditor-root` inside `[data-e2e="dm-new-input-editor"].tiktok-fixer-replaced` while leaving it mounted for React, and styles `.tiktok-fixer-dm-textarea`.

`src/content.js` watches `repost-tab` and sibling tabs (`videos-tab`, `favorites-tab`, `liked-tab`) with a `MutationObserver`. It records `wasOnRepostTab` before entering a `/video/` or `/photo/` route and restores `repost-tab` selection after closing via `[data-e2e="browse-close"]` or SPA navigation.

`src/injected.js` wraps `history.pushState` and `history.replaceState` to emit `tiktok-fixer:nav` events. On DM pages, it mounts `<textarea class="tiktok-fixer-dm-textarea">` inside `[data-e2e="dm-new-input-editor"]`, forces `display: none !important` on all original children (including nodes mounted later by React), and syncs `textarea.value` one-way into Draft.js `EditorState` through React Fiber (`instance.update(...)` or `props.onChange(...)`). After sending, it clears `textarea.value` immediately and ignores `DraftEditor` DOM mutations for `800ms` so old text cannot be copied back.

It also listens to `play` and `volumechange` events to pause duplicate unmuted `<video>`/`<audio>` elements when more than one plays at once (keeping the largest visible player), and optionally unmutes visible videos on play (falling back to the first user gesture if the browser blocks unmuted autoplay).
