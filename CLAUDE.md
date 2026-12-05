# Runsheet Display: notes for Claude

Electron app (Windows + Mac) that shows a show runsheet: current item, next items, clock, countdown, over/under. Plain HTML/CSS/JS renderer with no framework or bundler.

- `npm test` runs the node:test suite in `test/`. Keep parser/state/timing changes covered there.
- Main-process logic is kept pure where possible (`parser.js`, `state.js`, `companion.js` `buildVariables`, `shared/timing.js`) so it can be tested without Electron.
- The main process owns the state and broadcasts a full snapshot (`app-state`) to both windows. Windows compute the live countdown themselves from `currentStartedAt`.
- xlsx files are read with exceljs after `sanitiseXlsx` strips comments/drawings, because exceljs crashes on some files that contain them (e.g. ones written by openpyxl).
- Companion integration: control in via `http-api.js` (default port 8800); state out via Companion's `POST /api/custom-variable/<name>/value?value=` (default port 8000).
- Builds come from `.github/workflows/build.yml`. Mac builds are ad-hoc signed (`identity: "-"`, `hardenedRuntime: false`), not notarised.
- ShowCue: `showcue.js` is a read-only client of ShowCue's control connection (TCP 53001, newline JSON: `show` catalog + `state` diffs incl. `running_ids`, `standby_list_ids`). Fired cues = new running ids, or standby advancing by one with nothing new running. `cuelink.js` links items (manual > sheet Cue column > name match) and `itemForCue` searches forward from the current item. ShowCue's own code lives in camshakesnz/showcue.
- Browser/iPad: `http-api.js` serves `src/renderer/remote.html` and `output.html` at /remote and /output, with SSE on /events (track SSE clients with `res.on('close')`, not `req`: req closes as soon as the GET body is read). `web-api.js` defines `window.runsheet` in a browser and does nothing inside Electron. A PIN is needed for commands from non-loopback addresses when `remotePin` is set; `webState()` strips the PIN.
- Headless check in a Linux container: run Xvfb, then `electron --no-sandbox --disable-gpu . file.xlsx`, and drive it with `curl localhost:8800/api/...`. For ShowCue, run a fake control server that sends `hello`/`show`/`state` lines on 53001 (see test/showcue.test.js).
