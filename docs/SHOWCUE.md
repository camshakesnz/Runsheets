# Following ShowCue

Runsheet Display can listen to ShowCue. When you press GO in ShowCue, the runsheet jumps to the item linked to the cue you just fired. The runsheet keeps its own notes for each item (Who, Audio, Lighting…). ShowCue's cue number and name are shown alongside them.

The runsheet only listens. It can't fire, stop or change anything in ShowCue.

## Set up

1. In ShowCue: **Settings › Control & OSC**. Make sure the control connection is on (port 53001). This is the same connection the ShowCue Companion module uses.
2. In Runsheet Display: **⚙ Settings › ShowCue**. Tick **Connect to ShowCue**. Use `127.0.0.1` if ShowCue runs on the same Mac, otherwise enter that computer's IP. The status bar at the bottom shows `ShowCue: <show name> · N cues · following` once it's connected.
3. Click **Link Cues** in the top bar to check how items are linked.

## How items get linked

Every runsheet item can be linked to one or more ShowCue cues. Links come from three places, in this order:

| Badge | Where it comes from |
|---|---|
| **set here** | You chose it on the Link Cues screen. This overrides the other two. You can also set an item to *No cue*. |
| **sheet** | The runsheet has a cue column: a heading like `Cue`, `Q`, `Cue No.` or `ShowCue`. Put the ShowCue cue number in it, e.g. `B06`, or `B06, B07` for several. |
| **suggested** (dashed badge) | Neither of the above, so the item name was matched against cue names. For example "Band One" → "Band One walk on". Check these before the show. |

Department columns such as "Audio Cue" or "LX Cue" are *not* treated as the ShowCue column. They stay as notes.

Links you set by hand are saved per runsheet file / Google Sheet. If you edit the runsheet mid-show they're kept, as long as the item keeps the same name and time.

## When things don't match

- **A ShowCue cue with no runsheet item** (stings, haze, playlists…): it's ignored. The ShowCue strip above the current item says "Last GO … (not in runsheet)".
- **A runsheet item with no cue** (MC talking, a speech): advance it by hand with Space, Companion, or GO on the iPad.
- **Several cues for one item** (e.g. walk-on music then a video): link them all. The first one that fires moves the runsheet to the item, and the rest keep it there.
- **The same cue used for several items** (e.g. a walk-up sting before each speaker): link it to each one. Each GO moves to the *next* item that uses it.
- **Order differs from ShowCue:** the runsheet only jumps **forward** to the next item linked to the fired cue. If you re-fire an earlier cue, it stays put. To change this, tick *Also jump back* in Settings.
- **A cue number in the sheet that ShowCue doesn't have:** the Link Cues screen lists it in red.
- The Link Cues screen also lists every ShowCue cue that isn't linked to anything, so you can spot cues you meant to link.

Above the current item, the ShowCue strip shows ShowCue's **standby** cue and which runsheet item it will move to, so you can see before pressing GO whether the runsheet will follow.

## Notes

- Only top-level cues and numbered cues inside groups can be linked. These are the cues ShowCue sends to its Companion module.
- Cues that are over too quickly to be seen running (memo, OSC, an instant lighting cue) are detected from the standby moving on by one.
- If ShowCue restarts or the network drops, the runsheet reconnects by itself within a few seconds.
