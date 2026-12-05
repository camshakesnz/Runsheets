# Runsheet Display

A simple show-calling display for Windows and Mac. Load a runsheet from Excel, CSV or Google Sheets to see:

- the current item with its details
- the next items
- a live clock
- a countdown for the current item
- how far ahead or behind schedule the show is running

You can drive it from the keyboard, a presentation clicker or Bitfocus Companion. It can also follow ShowCue, and be viewed (and run) from an iPad browser.

## Features

- **Operator window**: the current item and its details, the next items, and the full runsheet in a sidebar. Double-click a row in the sidebar to jump to it.
- **Output window**: a clean, large-text view that you can pop out onto a second screen for crew or talent. It goes full screen automatically on a second display (press F or double-click to toggle).
- **Any column layout**: the heading row is found automatically, even below a title block. Time, Length and Item columns are recognised by name. Every other column (Audio, Video, Lighting, Notes…) becomes a colour-coded detail field. If a column isn't recognised, pick it yourself in ⚙ Settings. Your choice is remembered for runsheets with the same headings.
- **Auto-reload**: if you edit and save the Excel/CSV file mid-show, the app reloads it and stays on the same item. Google Sheets are re-checked every 10 seconds (you can change this).
- **Timing**:
  - Pressing Space for the first time starts the show. Until then it sits in Standby.
  - Each item counts down its length. The countdown turns amber in the last 60 seconds and red when the item runs over.
  - The "behind/ahead" badge compares when each item actually started with its scheduled time, plus any overrun.
  - Missing times are worked out from the previous item's time + length. Missing lengths are worked out from the next item's time.
- **ShowCue**: link runsheet items to ShowCue cues, and the runsheet jumps to the right item when you press GO in ShowCue. Links come from a Cue column in the sheet, from name matching, or from the Link Cues screen. See [docs/SHOWCUE.md](docs/SHOWCUE.md).
- **iPad / browser**: open `http://<mac>:8800/remote` on any device on the network. Portrait shows current and next in detail. Landscape adds the running order. GO/Back buttons appear after you enter a PIN. See [docs/IPAD.md](docs/IPAD.md).
- **Companion**: control the app over HTTP, and have it push the current item, next item, countdown and schedule offset into Companion custom variables for your buttons.

## Keys

| Key | Action |
|---|---|
| Space, →, ↓, Page Down | Start the show (from Standby), then next item |
| ←, ↑, Page Up | Previous item (it keeps its original start time) |
| Home | First item |
| Ctrl/Cmd + O | Open a file |
| Ctrl/Cmd + G | Open a Google Sheet |
| Ctrl/Cmd + R | Reload |
| Ctrl/Cmd + Shift + O | Output window on/off |
| F (in the output window) | Toggle full screen |

Holding a key, or a clicker that double-fires, won't skip items: presses within 0.3 seconds of each other are ignored.

## Runsheet format

Any layout with a heading row and one row per item will work. The **preferred** layout is in [`templates/Runsheet_Template.xlsx`](templates/Runsheet_Template.xlsx) (also available from File → Show Runsheet Template):

| Time | Length (mins) | Item | Who | Audio | Video | Lighting | Notes |
|---|---|---|---|---|---|---|---|
| 4:30 PM | 15 | Stage Clear | Crew | BGM ready | Logo | Pre-show look | |

You can add a **Cue** column (headed `Cue`, `Q` or `ShowCue`) with ShowCue cue numbers, e.g. `B06` or `B06, B07`. It links the item to those ShowCue cues.

- A row with only one cell filled (e.g. `PRE-SHOW`) becomes a section divider.
- Times can be real Excel times, formulas, or text like `4:30pm` or `16:30`.
- Lengths can be minutes (`5`), `m:ss` (`2:30`) or text like `1h 30m`. If the heading says "sec", the numbers are read as seconds.
- Keep each item on a single row.

For client runsheets that don't fit (one item spread over several rows, several days on one sheet, notes in merged blocks), see [docs/CONVERTING.md](docs/CONVERTING.md) to have Claude rebuild them in the template layout.

**Google Sheets:** share the sheet as *Anyone with the link can view*, or use File → Share → Publish to web. Open the tab you want before copying the link, so the link includes that tab.

## Companion

See [docs/COMPANION.md](docs/COMPANION.md). In short:

- **Control**: add a *Generic HTTP* connection with base URL `http://127.0.0.1:8800`, then POST to `/api/go`, `/api/next`, `/api/prev`, `/api/goto/3` and so on.
- **Feedback**: create custom variables such as `rs_current`, `rs_next` and `rs_countdown` in Companion, and the app keeps them updated. ⚙ Settings has a list you can copy.

## Install

Download the latest build from the repo's **Actions** tab (open the newest successful "Build" run and scroll down to *Artifacts*), or from **Releases** once a version is tagged.

- **Windows**: run the `Setup` installer, or use the `portable` .exe, which needs no install. SmartScreen may warn because the app isn't code-signed. Click *More info → Run anyway*.
- **Mac**: open the .dmg and drag the app into Applications. The app isn't notarised, so the first time you open it macOS will block it. Go to *System Settings → Privacy & Security* and click **Open Anyway**. Alternatively, run `xattr -cr "/Applications/Runsheet Display.app"` in Terminal.

## Develop

```bash
npm install
npm start            # run the app
npm start -- path/to/runsheet.xlsx
npm test             # parser, timing and Companion tests
npm run dist:win     # build locally (Windows)
npm run dist:mac     # build locally (Mac)
```

To make a release, bump `version` in `package.json`, then run `git tag v0.2.0 && git push --tags`. GitHub Actions builds both platforms and attaches them to a draft release.

### Layout

```
src/main/       Electron main process
  main.js       windows, menus, IPC, settings
  parser.js     heading detection, column roles, time/length parsing
  state.js      current item, standby/running, start times
  sources.js    Excel/CSV loading + file watching, Google Sheets polling
  http-api.js   HTTP control API (port 8800)
  companion.js  pushes custom variables to Companion
  showcue.js    listens to ShowCue's control connection (port 53001)
  cuelink.js    links runsheet items to ShowCue cues, picks the item to follow
src/shared/     timing maths used by both main and windows
src/renderer/   operator and output windows, and the iPad page (remote.html; web-api.js stands in for the app bridge in a browser)
templates/      preferred runsheet layout
```
