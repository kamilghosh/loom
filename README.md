# Loom

A lifetime page for handwritten thoughts. Write with Apple Pencil, tap **keep**, and Claude quietly reads your handwriting, files it into a cluster, and links it to earlier thoughts.

## Using it
- **Page**: write with the Pencil (fingers don't draw unless you turn that on). Undo is bottom-left, **keep** bottom-right.
- **Web**: tap the icon top-right, or pinch in on the page. Drag to pan, pinch to zoom, tap a thought to open it, long-press and drag to move one, double-tap empty space to see everything.
- **⋯ menu**: API key, Re-weave everything (re-sorts the whole notebook and finds missed links), Back up / Restore.

## Running it
```
python3 -m http.server 8080 --bind 0.0.0.0
```
Then on the iPad (same Wi-Fi) open `http://<mac-ip>:8080` in Safari → Share → Add to Home Screen.

## Files
- `app.js`: page, web view, filing queue, settings
- `ink.js`: pressure-sensitive vector ink
- `ai.js`: Claude calls (handwriting → text, cluster, links; full re-weave)
- `db.js`: IndexedDB storage (all notes stay on the device)
- `sw.js`: offline cache (only active over HTTPS)
