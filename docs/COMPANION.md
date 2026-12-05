# Using Runsheet Display with Bitfocus Companion

Written for Companion 5, running on the same computer as Runsheet Display. If Companion is on another machine, replace `127.0.0.1` with the address of the other machine in both directions.

## 1. Buttons that control the runsheet

1. In Companion, go to **Connections** and add **Generic: HTTP Requests**.
2. Set its **Base URL** to `http://127.0.0.1:8800`.
3. On a button, add an action from that connection: **POST** (or GET), with the URL path below.

| Path | Does |
|---|---|
| `/api/go` | Start the show if it's in Standby, otherwise go to the next item (same as Space) |
| `/api/next` | Next item |
| `/api/prev` | Previous item |
| `/api/first` | First item |
| `/api/goto/5` | Jump to item 5 |
| `/api/restart` | Restart the current item's countdown from now |
| `/api/reset` | Back to Standby on item 1 and clear the timers |
| `/api/reload` | Reload the runsheet |
| `/api/output/toggle` | Open/close the output window (also `/show` and `/hide`) |
| `/api/state` | Current state as JSON |

To see the full list, open `http://127.0.0.1:8800/api` in a browser while the app is running. If you've set a Remote PIN and Companion runs on a *different* computer, add `?pin=1234` to each path. You can change the port in ⚙ Settings → HTTP control.

## 2. Buttons that show the runsheet (custom variables)

The app writes the show state into Companion custom variables about once a second. It uses Companion's own HTTP API (`POST /api/custom-variable/<name>/value`) on port 8000 by default.

1. In Companion, go to **Variables → Custom Variables** and create the variables you want, using the exact names below. You can leave the values blank.
2. In Runsheet Display, open ⚙ Settings → Companion. Check that the address and port match Companion's web interface (normally `127.0.0.1` and `8000`).
3. Use them in button text, e.g. `$(custom:rs_countdown)`.

The status bar at the bottom of the app shows whether Companion is connected. It also lists any variables that haven't been created yet. ⚙ Settings has a **Copy variable names** button.

| Variable | Example |
|---|---|
| `rs_status` | `Running` / `Standby` / `No runsheet` |
| `rs_position` | `3/8` |
| `rs_number`, `rs_total` | `3`, `8` |
| `rs_current` | `MC Intro` |
| `rs_current_time` | `5:00pm` |
| `rs_current_length` | `5:00` |
| `rs_countdown` | `4:12`, or `-0:35` once it's over time |
| `rs_elapsed` | `0:48` |
| `rs_overrun` | `true` / `false`, handy for a red button feedback |
| `rs_offset` | `+2:30` (behind) / `-1:00` (ahead) |
| `rs_offset_text` | `2:30 behind` / `On time` / `1:00 ahead` |
| `rs_current_cue`, `rs_next_cue` | ShowCue cue numbers linked to the current / next item, e.g. `B06` |
| `rs_next`, `rs_next_time` | `Band One On`, `5:05pm` (`END` after the last item) |
| `rs_next2`, `rs_next2_time`, `rs_next3`, `rs_next3_time` | the items after that |
| `rs_cur_<column>` | the current item's detail columns, e.g. `rs_cur_audio_notes`, `rs_cur_lighting_notes` |
| `rs_next_<column>` | the next item's detail columns |

The `<column>` names come from your runsheet's headings: lower case, with spaces turned into `_`. They change if a runsheet uses different headings. If you only want the fixed variables, untick *Also send detail columns*. You can change the `rs_` prefix in Settings.

### Example button ideas

- **GO**: action POST `/api/go`. Text: `GO\n$(custom:rs_next)`.
- **Countdown**: text `$(custom:rs_countdown)`. Add an internal *Variable: Check value* feedback: when `$(custom:rs_overrun)` = `true`, turn the background red.
- **Schedule**: text `$(custom:rs_offset_text)`.
