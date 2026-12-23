# For developers

[🇵🇱 Po polsku](development.pl.md) · [Back to the README](../README.md)

## Build

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

This creates `ProcessPondHelper.exe` and `ProcessPond.zip` in `dist`. It only needs the C# compiler built into Windows. Close the helper first: a running file is locked.

After you change the wallpaper, import the new package into Lively: it keeps its own copy.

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

- **Privacy:** it listens on `127.0.0.1:17865` only and accepts only local pages (Lively, a file on disk, localhost). Websites are refused. Nothing is stored or sent to the network. It passes window titles to the wallpaper for games only (and the song and album from foobar2000, see Music), because in other programs they can contain names of documents and web pages.
- **Load:** one list every 2 s, about 0.4% of one core and about 35 MB RAM. It collects nothing while the wallpaper is paused.
- **Games** are programs with an open window that are in a shop's folder (Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft) or in one named `Games` or `Gry`, have files of a game engine (e.g. Unity, Unreal, Godot, GameMaker) or a shop (Epic, GOG, Xbox, Ubisoft) with them, are on Windows' own list of games (Game Bar), or are on the name list in `js/core/species.js`. The rules are in `helper/src/Games.cs`. If a program is recognised wrongly, enter its name from the tooltip (e.g. `Untitled.exe`) in Lively: **Customise** → “These are games too” or “These are not games”.

## Music

`helper/src/Audio.cs` measures how loud the sound is 100 times a second and sends it on a separate connection, `ws://127.0.0.1:17865/audio`:

```json
{ "type": "audio", "bass": 0.0731, "mid": 0.1205 }
```

`bass` is below 150 Hz, `mid` is everything below 2 kHz. Cymbals are left out on purpose: they often play between the beats and mislead the tempo.

The wallpaper opens it only while the music option is on, and the helper listens only then. `wallpaper/js/core/beat.js` finds the tempo and predicts the next beat. Lively can pass sound too (`--audio`), but in 50 ms pieces averaged over two, which is visibly late.

The title, artist, album and cover for the banner (`wallpaper/js/core/herald.js`) come from Lively (`--system-nowplaying`). The fish waits until sound is heard, because a paused player hands over to the next one, for example a paused video in the browser. To see it in a browser: `ProcessPond.app.aquarium.announce({ title: 'Title', artist: 'Artist', album: 'Album' })` in the console.

foobar2000 does not report the album. While the music option is on, the helper reads it from the standard window title and adds `"song": { "title": "…", "album": "…" }` to the list (`Song` in `helper/src/Classifier.cs`).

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
