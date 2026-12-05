# Runsheet on an iPad (or any browser)

The app runs on the Mac (or PC). Any iPad, phone or laptop on the same network can open the runsheet in a browser. No app install is needed on the iPad.

## Open it

1. On the Mac, open **⚙ Settings › iPad / browser**. It lists the address, e.g. `http://192.168.1.20:8800/remote`.
2. Type that address into Safari on the iPad.
3. Optional: tap Share → **Add to Home Screen**. It then opens full screen like an app.

The iPad shows the clock, the current item with its countdown and notes, and the next item in detail. It also shows how far ahead or behind the show is running, and ShowCue's standby cue if ShowCue is connected.

- **Portrait:** current and next in detail, then the item after that as one line.
- **Landscape:** adds the running order on the right, showing the previous item, the current one and the next 6. Tap **Show all** for the whole runsheet. The number of items is set in Settings.

The page keeps the iPad screen awake while it's open (iPadOS 16.4 or later; tap the screen once after opening). If the connection drops, a red bar appears and the page reconnects by itself.

## GO / Back from the iPad

1. On the Mac, set a **Remote PIN** in ⚙ Settings › iPad / browser.
2. On the iPad, tap 🔒 and enter the PIN. Big **GO** and **BACK** buttons appear at the bottom.
3. You can also swipe left (GO) or right (Back) across the main area. Only fast, deliberate swipes count.

The iPad remembers the PIN. Tap 🔓 to lock it again. If you change the PIN on the Mac, every iPad locks.

With no PIN set, browsers can only view. Setting a PIN also means HTTP commands from other computers need it (`?pin=1234`). Companion running on the same Mac never needs it.

## Other views

- `http://<mac>:8800/output` is the same clean view as the output window, for a TV or a spare laptop.
- `http://<mac>:8800/api` lists the HTTP commands.

## Network notes

- The iPad needs to be on the same network as the Mac, and port 8800 must not be blocked. On the Mac, if macOS asks whether Runsheet Display can accept incoming connections, choose **Allow**.
- If the show network has no internet, that's fine. Everything runs locally.
