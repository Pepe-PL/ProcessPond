# For developers

[🇵🇱 Po polsku](development.pl.md) · [Back to the README](../README.md)

## Build

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

This creates `ProcessPondHelper.exe` and `ProcessPond.zip` in `dist`. It only needs the C# compiler built into Windows. Close the helper first: a running file is locked.

After you change the wallpaper, import the new package into Lively: it keeps its own copy.

On a Mac:

```bash
tools/build-macos.sh
```

This creates `ProcessPond.app` (Apple silicon and Intel) and `ProcessPond-macOS.zip` in `dist`. It only needs the Xcode command line tools. The tests need Xcode itself: `swift test --package-path macos`.

## Run it in a browser

No install and no build step: double-click `wallpaper/index.html` (Edge or Chrome).

URL parameters: `?data=fake`, `?fps=30`, `?scale=0.75`, `?seed=42`, `?hour=21.5` (time of day), `?theme=deep` (`reef`, `deep`, `lake`, `lagoon`, `custom`), `?lang=en`.
Or start the local server (Node 18+, no dependencies):

```powershell
node tools/serve.mjs
```

Then open <http://127.0.0.1:8787/wallpaper/index.html>.

## Architecture

`wallpaper/js/core` holds the aquarium logic. It has no knowledge of Lively or of the data source. `js/data` holds the sources, `js/platform/lively.js` adapts Lively, and `js/main.js` wires them together.
The scripts are classic `<script>` files under the `window.ProcessPond` namespace, with no ES modules and no local `fetch`, so the page works from `file://`.

Data contract: every source implements `start(onSnapshot)` and `stop()` and sends a **full** list:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) is optional. The helper sends `background` for processes without a visible window. Without it, the kind is guessed from the name (`js/core/species.js`).
Merged processes also have `id` (the program's stable identity) and `count`; `pid` is then the main process. Also optional: `label` (the name people know), `cpu` (0–1) and `hung` (not responding), plus `mem` (0–1) and `net` (download in bytes per second) for the whole computer. The aquarium compares lists by `id`, or by `pid` when there is none.

## Helper

The code is in `helper/src`.

- **Privacy:** it listens on `127.0.0.1:17865` only and accepts only local pages (Lively, a file on disk, localhost). Websites are refused. Nothing is stored or sent to the network. It passes window titles to the wallpaper for games only, because in other programs they can contain names of documents and web pages.
- **Load:** one list every 2 s, about 0.4% of one core and about 35 MB RAM. It collects nothing while the wallpaper is paused.
- **Games** are programs with an open window that are in a shop's folder (Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft) or in one named `Games` or `Gry`, have files of a game engine (e.g. Unity, Unreal, Godot, GameMaker) or a shop (Epic, GOG, Xbox, Ubisoft) with them, are on Windows' own list of games (Game Bar), or are on the name list in `js/core/species.js`. The rules are in `helper/src/Games.cs`. If a program is recognised wrongly, enter its name from the tooltip (e.g. `Untitled.exe`) in Lively: **Customise** → “These are games too” or “These are not games”.

## macOS app

The code is in `macos/`. One app does the work of both Lively and the helper, and shows the same `wallpaper/` folder.

- `Sources/PondCore` reads and sorts processes and measures sound. It has no windows, so `Tests/` can check it.
- `Sources/ProcessPond` is the app: `Wallpaper.swift` puts a web view between the desktop picture and the desktop icons on each screen, `Wallpapers.swift` decides which ones run.
- `wallpaper/js/platform/macos.js` replaces the WebSocket sources with direct calls, so **no port is open**. Settings, pause and songs go through the same functions that Lively calls. In Lively and in browsers this file does nothing.
- The settings window is built from `LivelyProperties.json`. A setting added there appears on both systems.
- **Programs:** processes are merged by their `.app` folder. Shared system helpers, such as Safari's web pages, are added to the app they work for. Memory is the figure from Activity Monitor; for processes of other users macOS gives only the resident size, through `ps`, every 10 s.
- **Games** say so in their `Info.plist` (App Store category or Game Mode), or are in a shop's folder, or have files of a game engine inside. The rules are in `Games.swift`.
- **Drawing:** `wallpaper/js/platform/webgl.js` takes the place of the 2D canvas and sends the whole picture to the graphics card in a few batches. In WebKit each `drawImage()` is a separate job, and a frame has about a thousand. It offers only the canvas calls the aquarium uses, so a new one has to be added there too.
- **Pause:** a wallpaper stops after less than 0.5% of the desktop could be seen for 3 s. A click on the desktop starts it at once, before the windows slide away. While the desktop is shown macOS reports false window positions, so this state is recognised by the clear window that WindowManager puts over each screen.
- **Mouse:** clicks go to the desktop as usual. Only the pointer's position is followed, which needs no permission.
- Two things use functions that Apple does not document, looked up at run time: "not responding" and "which app a system helper works for". If a future macOS drops them, only those details disappear.
- `ProcessPond.app/Contents/MacOS/ProcessPond --print` writes one reading as JSON.
- WebKit has no canvas filters, so `sprites.js` has a second way to brighten fish. It differs from the first by at most 4 of 255.

## Music

`helper/src/Audio.cs` measures how loud the sound is 100 times a second and sends it on a separate connection, `ws://127.0.0.1:17865/audio`:

```json
{ "type": "audio", "bass": 0.0731, "mid": 0.1205 }
```

`bass` is below 150 Hz, `mid` is everything below 2 kHz. Cymbals are left out on purpose: they often play between the beats and mislead the tempo.

The wallpaper opens it only while the music option is on, and the helper listens only then. `wallpaper/js/core/beat.js` finds the tempo and predicts the next beat. Lively can pass sound too (`--audio`), but in 50 ms pieces averaged over two, which is visibly late.

The title and artist for the banner (`wallpaper/js/core/herald.js`) come from Lively (`--system-nowplaying`). The fish waits until sound is heard, because a paused player hands over to the next one, for example a paused video in the browser. On a Mac `SystemSound.swift` measures the sound with the same filters, and `SongWatcher.swift` hears what Music and Spotify announce. To see it in a browser: `ProcessPond.app.aquarium.announce('Title', 'Artist')` in the console.

## Performance

- At most 30 FPS (configurable 10–60). Between frames the page sleeps on a timer.
- **Fully stopped** while the tab is hidden or Lively pauses the wallpaper (`--pause-event`, e.g. a fullscreen game). Both the frame loop and the data timers stop.
- The background and the ground layers are drawn once per resize or change of light (every 10 minutes in the morning and evening).
- SVG art is rasterized once per size and cached.
- Pooled bubbles and particles: no per-frame allocations.
- Hit-testing runs only on mouse movement.
- 75% or 50% render scale for 4K screens.

A typical frame takes under 1 ms at 1920×1080.

## Art (Kenney Fish Pack)

The pack lives in `assets/kenney_fish-pack/`. The wallpaper uses its SVG files (sharp at any size), copied to `wallpaper/assets/kenney/` with a `manifest.js` that lists each image's visible bounds and the fish species.
Shapes: five fish and a pufferfish for apps; a big fish and a two-tile eel for games. The shape is picked from the process name, while **the colour depends on the process kind** (a shade from that kind's range). The seabed is built from the pack's tiles, laid along a wavy height profile. Edit the terrain (`GROUND`), the reef (`REEF`) and the other plants (`PLANTS`) at the top of `js/core/environment.js`. The wallpaper recolours the art on the fly and keeps its light and shade (`manifest.js` stores each image's mean luminosity for that).

If you change the species or image lists in `tools/kenney-import.mjs`, run `node tools/kenney-import.mjs` again.
