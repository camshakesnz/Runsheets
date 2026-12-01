# Runsheet Display: notes for Claude

Electron app (Windows + Mac) that shows a show runsheet: current item, next items, clock, countdown, over/under. Plain HTML/CSS/JS renderer with no framework or bundler.

- `npm test` runs the node:test suite in `test/`. Keep parser/state/timing changes covered there.
- Main-process logic is kept pure where possible (`parser.js`, `state.js`, `companion.js` `buildVariables`, `shared/timing.js`) so it can be tested without Electron.
- The main process owns the state and broadcasts a full snapshot (`app-state`) to both windows. Windows compute the live countdown themselves from `currentStartedAt`.
- xlsx files are read with exceljs after `sanitiseXlsx` strips comments/drawings, because exceljs crashes on some files that contain them (e.g. ones written by openpyxl).
- Companion integration: control in via `http-api.js` (default port 8800); state out via Companion's `POST /api/custom-variable/<name>/value?value=` (default port 8000).
- Builds come from `.github/workflows/build.yml`. Mac builds are ad-hoc signed (`identity: "-"`, `hardenedRuntime: false`), not notarised.
- Headless check in a Linux container: run Xvfb, then `electron --no-sandbox --disable-gpu . file.xlsx`, and drive it with `curl localhost:8800/api/...`.
