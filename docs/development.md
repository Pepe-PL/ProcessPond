# For developers

[🇵🇱 Po polsku](development.pl.md) · [Back to the README](../README.md)

## Build

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

This creates three files in `dist`:

| File | What it is | Built from |
|---|---|---|
| `ProcessPond.exe` | the app | `app/src`, the shared part of `helper/src`, and the pages in `wallpaper` and `app/page` packed inside |
| `ProcessPondHelper.exe` | the helper for Lively | `helper/src` |
| `ProcessPond-Lively.zip` | the wallpaper for Lively | `wallpaper` |

Add `app`, `helper` or `lively` to build only some of them. It needs the C# compiler built into Windows (so the code is C# 5) and, the first time, a connection: `tools/get-webview2.ps1` downloads one fixed version of the WebView2 library from nuget.org into `app/lib` and checks its SHA-256. Close the programs first: a running file is locked.

After you change the wallpaper, import the new package into Lively: it keeps its own copy.

On a Mac:

```bash
tools/build-macos.sh
```

This creates `ProcessPond.app` (Apple silicon and Intel) and `ProcessPond-macOS.zip` in `dist`. It only needs the Xcode command line tools. The tests need Xcode itself: `swift test --package-path macos`.

## Make a release

1. `node tools/version.mjs 1.4.0` writes the new version into every file. Commit and push it to `main`.
2. On GitHub choose **Actions → Release → Run workflow**. GitHub builds the three Windows files on its own computers ([build.yml](../.github/workflows/build.yml)) and puts them into a draft of the release. Only the project's team can see it.
3. On a Mac run `tools/build-macos.sh` on the same code, try the app and add `dist/ProcessPond-macOS.zip` to the draft. Keep the name of the file: the README links to it.
4. Open the draft in **Releases**, download the Windows files and try them.
5. Write what is new and choose **Publish release**. A few minutes later the same files are on [itch.io](https://pepe-pl.itch.io/processpond) ([itch.yml](../.github/workflows/itch.yml)).

Something to correct? Push the change and run **Release** again before you publish: the Windows files in the draft are replaced, your text and the Mac file stay. Sending to itch.io needs the secret `BUTLER_API_KEY` in the settings of the repository. If it fails, run **Actions → itch.io** by hand with the name of the release.

Who may do this: [Code signing policy](code-signing.md).

## Run it in a browser

No install and no build step: double-click `wallpaper/index.html` (Edge or Chrome).

URL parameters: `?data=fake`, `?fps=30`, `?scale=0.75`, `?seed=42`, `?hour=21.5` (time of day), `?theme=deep` (`reef`, `deep`, `lake`, `lagoon`, `custom`), `?christmas=on` (`on`, `off`, `auto`), `?hats=off`, `?labels=off` (no names on the biggest fish), `?sign=day` (`auto`, `left`, `day`, `load`, `text`, `off`), `?look=two` (`one`, `two`, `hanging`), `?date=2026-12-31T23:58` (today's date for the sign), `?lang=de` (a file in `wallpaper/lang`).
Or start the local server (Node 18+, no dependencies):

```powershell
node tools/serve.mjs
```

Then open <http://127.0.0.1:8787/wallpaper/index.html>.

## Architecture

`wallpaper/js/core` holds the aquarium logic. It has no knowledge of where it runs or where the data comes from. `js/data` holds the sources, `js/platform` the adapters for Lively (`lively.js`), the Windows app (`app.js`) and the macOS app (`macos.js`, `webgl.js`), with the buttons of the window that both share (`toolbar.js`), and `js/main.js` wires them together.
The scripts are classic `<script>` files under the `window.ProcessPond` namespace, with no ES modules and no local `fetch`, so the page works from `file://`.

Data contract: every source implements `start(onSnapshot)` and `stop()` and sends a **full** list:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) is optional. The helper sends `background` for processes without a visible window. Without it, the kind is guessed from the name (`js/core/species.js`).
Merged processes also have `id` (the program's stable identity) and `count`; `pid` is then the main process. Also optional: `label` (the name people know), `cpu` (0–1) and `hung` (not responding), plus `mem` (0–1) and `net` (download in bytes per second) for the whole computer. The aquarium compares lists by `id`, or by `pid` when there is none.

## App

The code is in `app/src`. It shows `wallpaper/index.html?host=app` in WebView2 and talks to it with web messages, listed at the top of `wallpaper/js/platform/app.js`. There is no server and no open port. The pages are answered from memory, and no other address can be opened (`Browser.cs`).

- **`App.cs`** joins everything: the aquarium, the window or the wallpaper, the data, the settings and the icon by the clock. Switching between the window and the wallpaper moves the same page, so the fish carry on.
- **`Desktop.cs`** puts the window behind the desktop icons. Windows has no official way to do this; the two known layouts (Windows 11 24H2 and newer, and older ones) are described there. When it fails, the aquarium stays in a window. With all monitors joined it is one window across them.
- **Pause:** the wallpaper stops when a window covers the whole monitor, when the computer is locked, or from the menu. A minimised window stops too.
- **`Feed.cs`** collects the data with the same classes as the helper. **`Songs.cs`** reads the song from the Windows media controls, **`Gpu.cs`** the load of the graphics card.
- **Settings** are described in `wallpaper/LivelyProperties.json`, for Lively and the app alike: a new option appears in the settings window (`app/page`) by itself. Its text also goes into `wallpaper/lang/en.js`. Values are saved in `%LOCALAPPDATA%\ProcessPond\settings.json`.
- **Languages:** one file for each in `wallpaper/lang`, used by the page (`wallpaper/js/lang.js`), the app and the helper (`Language` in `helper/src/Common.cs`). In the code a text is written in English, `T("…")` or `t('…')`; a missing translation is shown in English. `node tools/check-languages.mjs` finds mistakes, and GitHub runs it for every pull request. How to add a language: [CONTRIBUTING.md](../CONTRIBUTING.md).
- **Options for testing:** `--data FOLDER` keeps the settings elsewhere, `--lang de` sets the language (the helper has it too). To open the developer tools, set the environment variable `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` and go to `edge://inspect`.

## Helper (for Lively)

The code is in `helper/src`. `Server.cs` and `Program.cs` belong to the helper alone; the app uses the rest.

- **Privacy:** it listens on `127.0.0.1:17865` only and accepts only local pages (Lively, a file on disk, localhost). Websites are refused. Nothing is stored or sent to the network. It passes window titles to the wallpaper for games only (and the song and album from foobar2000, see Music), because in other programs they can contain names of documents and web pages.
- **Load:** one list every 2 s, about 0.4% of one core and about 35 MB RAM. It collects nothing while the wallpaper is paused.
- **Games** are programs with an open window that are in a shop's folder (Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft) or in one named `Games` or `Gry`, have files of a game engine (e.g. Unity, Unreal, Godot, GameMaker) or a shop (Epic, GOG, Xbox, Ubisoft) with them, are on Windows' own list of games (Game Bar), or are on the name list in `js/core/species.js`. The rules are in `helper/src/Games.cs`. If a program is recognised wrongly, enter its name from the tooltip (e.g. `Untitled.exe`) in the settings (in Lively: **Customise**): “These are games too” or “These are not games”.

## macOS app

The code is in `macos/`. One app does the work of both Lively and the helper, and shows the same `wallpaper/` folder.

- `Sources/PondCore` reads and sorts processes and measures sound. It has no windows, so `Tests/` can check it.
- `Sources/ProcessPond` is the app: `Wallpaper.swift` puts a web view between the desktop picture and the desktop icons on each screen or into a normal window (`PondWindow.swift`), `Wallpapers.swift` decides which ones run. Switching between the window and the wallpaper moves the same web view, so the fish carry on.
- `wallpaper/js/platform/macos.js` does for this app what `app.js` does for the Windows one, with direct calls, so **no port is open**. Settings, pause and songs go through the same functions that Lively calls. In Lively and in browsers this file does nothing.
- The settings window is built from `LivelyProperties.json`. A setting added there appears on both systems. The app's own texts are in `wallpaper/lang` as well: in the code a text is written in English, `T("…")` (`Language.swift`). Only the questions macOS asks about permissions are elsewhere, in `macos/Resources`.
- **Programs:** processes are merged by their `.app` folder. Shared system helpers, such as Safari's web pages, are added to the app they work for. Memory is the figure from Activity Monitor; for processes of other users macOS gives only the resident size, through `ps`, every 10 s.
- **Games** say so in their `Info.plist` (App Store category or Game Mode), or are in a shop's folder, or have files of a game engine inside. The rules are in `Games.swift`.
- **Drawing:** `wallpaper/js/platform/webgl.js` takes the place of the 2D canvas and sends the whole picture to the graphics card in a few batches. In WebKit each `drawImage()` is a separate job, and a frame has about a thousand. It offers only the canvas calls the aquarium uses, so a new one has to be added there too.
- **Pause:** a wallpaper stops after less than 0.5% of the desktop could be seen for 3 s. A click on the desktop starts it at once, before the windows slide away. While the desktop is shown macOS reports false window positions, so this state is recognised by the clear window that WindowManager puts over each screen.
- **Several displays:** `Displays.swift` holds the choice. macOS shows a window on one display only, so a joined aquarium is one page as wide as all displays, and `macos.js` draws its other parts into a view on each of them. Copying the finished picture instead took 30 times longer.
- **Mouse:** clicks go to the desktop as usual. Only the pointer's position is followed, which needs no permission.
- Two things use functions that Apple does not document, looked up at run time: "not responding" and "which app a system helper works for". If a future macOS drops them, only those details disappear.
- `ProcessPond.app/Contents/MacOS/ProcessPond --print` writes one reading as JSON, and `--lang de` sets the language.
- WebKit has no canvas filters, so `sprites.js` has a second way to brighten fish. It differs from the first by at most 4 of 255.

## Music

`helper/src/Audio.cs` measures how loud the sound is 100 times a second. The app passes it on as a message, the helper on a separate connection, `ws://127.0.0.1:17865/audio`:

```json
{ "type": "audio", "bass": 0.0731, "mid": 0.1205, "high": [0.0412, 0.0233, 0.0051] }
```

`bass` is below 150 Hz, `mid` is everything below 2 kHz. Cymbals are left out on purpose: they often play between the beats and mislead the tempo. `high` is the notes above the bass: 350 Hz to 1 kHz, 1 to 3 kHz and above 3 kHz. They do not touch the tempo. Each new note plucks the plants (`note()` in `environment.js`), about 20 ms after it is heard. Notes that flow into one another, as on a violin, are recognised by the change of pitch, and only about half of them.

Nothing listens while the music option is off. `wallpaper/js/core/beat.js` finds the tempo and predicts the next beat. Lively can pass sound too (`--audio`), but in 50 ms pieces averaged over two, which is visibly late.

The title, artist, album and cover for the banner (`wallpaper/js/core/herald.js`) come from Windows (`app/src/Songs.cs`), or in Lively from Lively (`--system-nowplaying`). The fish waits until sound is heard, because a paused player hands over to the next one, for example a paused video in the browser. To see it in a browser: `ProcessPond.app.aquarium.announce({ title: 'Title', artist: 'Artist', album: 'Album' })` in the console.

foobar2000 does not report the album. While the music option is on, it is read from the standard window title and added to the list as `"song": { "title": "…", "album": "…" }` (`Song` in `helper/src/Classifier.cs`).

On a Mac `SystemSound.swift` measures the sound with the same filters, and `SongWatcher.swift` hears what Music and Spotify announce. They do not announce the cover. Music gives it when asked with an Apple event, which needs the user's permission. Spotify has only an internet address for it, and the app does not connect to the internet.

## Performance

- At most 30 FPS (configurable 10–60). Between frames the page sleeps on a timer.
- **Fully stopped** while the page is hidden or the app or Lively pauses it, e.g. behind a fullscreen game. Both the frame loop and the data timers stop.
- The background and the ground layers are drawn once per resize or change of light (every 10 minutes in the morning and evening).
- SVG art is rasterized once per size and cached.
- Pooled bubbles and particles: no per-frame allocations.
- Hit-testing runs only on mouse movement.
- The names on the biggest fish (`js/core/labels.js`) are painted only when their text changes.
- On a screen enlarged to 150%, say, the canvas has 1.5 times more pixels (at most 2), so the picture stays sharp. 75% or 50% render scale lightens the work on 4K screens.

A typical frame takes under 1 ms at 1920×1080.

## Art (Kenney Fish Pack)

The pack lives in `assets/kenney_fish-pack/`. The wallpaper uses its SVG files (sharp at any size), copied to `wallpaper/assets/kenney/` with a `manifest.js` that lists each image's visible bounds and the fish species.
Shapes: five fish and a pufferfish for apps; a big fish and a two-tile eel for games. The shape is picked from the process name, while **the colour depends on the process kind** (a shade from that kind's range). The seabed is built from the pack's tiles, laid along a wavy height profile. Edit the terrain (`GROUND`), the reef (`REEF`) and the other plants (`PLANTS`) at the top of `js/core/environment.js`. The wallpaper recolours the art on the fly and keeps its light and shade (`manifest.js` stores each image's mean luminosity for that).

If you change the species or image lists in `tools/kenney-import.mjs`, run `node tools/kenney-import.mjs` again.
