<div align="center">

<img src="docs/images/logo.svg" width="170" alt="Process Pond: an aquarium wallpaper going from day to night">

# Process Pond

**A live wallpaper where every fish is a program running on your PC.**

[![Release](https://img.shields.io/github/v/release/Pepe-PL/ProcessPond?color=2a8ccf)](https://github.com/Pepe-PL/ProcessPond/releases/latest)
[![License: MIT + Commons Clause](https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-52c95a)](LICENSE)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-7d8cff)
![macOS 14.2 or newer](https://img.shields.io/badge/macOS-14.2%2B-c792ff)

[**Download**](https://github.com/Pepe-PL/ProcessPond/releases/latest) · [Features](#features) · [Install](#install) · [Who is who](#who-is-who-in-the-pond) · [FAQ](#faq) · [🇵🇱 Po polsku](README.pl.md)

<img src="docs/images/day.webp" width="800" alt="Process Pond: an aquarium wallpaper going from day to night">

</div>

Open a program and a tiny fish swims in and grows. Close it and the fish leaves. Start a game and a predator shows up. When something freezes, its fish turns into a skeleton.

It is a calm aquarium for your desktop that happens to tell the truth about your computer. On Windows it runs on [Lively Wallpaper](https://github.com/rocksdanister/lively), which is free. On a Mac it is an app of its own.

## See it in action

| | |
|:---:|:---:|
| <img src="docs/images/tooltip-en.jpg" width="400" alt="Tooltip over a fish: Google Chrome, 900 MB, CPU 3%"><br>**Point at a fish** to see its name, memory and CPU | <img src="docs/images/school.jpg" width="400" alt="A big red fish next to a school of tiny violet fish"><br>**Games are predators.** Small background programs swim in schools |
| <img src="docs/images/not-responding.jpg" width="400" alt="A fish skeleton drifting near the surface"><br>**Not responding?** The fish becomes a skeleton until the program recovers | <img src="docs/images/reef-glow.jpg" width="400" alt="The coral reef glowing at night"><br>**The reef glows** when your graphics card is working |

## Features

**🐠 Fish**
- One fish for every program; its processes are added together
- The more memory a program uses, the bigger the fish, and it changes size live
- A new program swims in as a tiny fish and grows; a closed one swims away
- The same program always gets the same kind of fish and shade
- Eight kinds of fish, including a pufferfish and an eel
- Four groups with their own colours: games, apps, background programs and Windows processes
- Busy programs swim faster and blow bubbles
- Programs that stop responding turn into skeletons, and recover with the program
- The smallest background programs swim in schools; you choose how small

**🎮 Games**
- Games become predators that sometimes chase other fish
- Games are recognised on their own: Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft, common game engines and the Windows game list
- Two lists where you can correct a wrong guess

**🌊 Living water**
- Processor load stirs the water, adds bubbles and makes the light flicker
- Downloads speed up the current
- The reef glows when the graphics card works
- The water turns murky when memory runs out
- Windows processes glow as plankton
- A reef, swaying plants, dunes, misty hills and light rays

**🌗 Light and looks**
- Day, evening, night and morning by your clock
- Four themes: reef, deep sea, green lake and lagoon
- Your own colours for the water and every group of fish

**🎵 Music**
- Plants dance to whatever your computer plays
- Listens to the drums and bass, not the cymbals
- Follows the tempo and predicts the next beat, so the movement does not lag behind
- Plants grow when the music gets louder and shrink when it gets quieter; single notes move them only a little
- When a new song starts, a fish tows a banner with its title and artist across the screen (can be turned off)
- Dancing works with any player and any volume; the banner needs a player that shows up in the Windows media controls
- Off by default

**🔎 Information**
- Point at a fish to see its real name, memory, processor use, number of processes, PID and kind
- A clear message when the helper is not running, with sample fish instead of an empty tank

**⚙️ Settings in Lively**
- Frame rate (10 to 60) and render scale (100%, 75%, 50%)
- Maximum number of fish; the rest become plankton
- Turn tooltips, plankton, day and night, murky water and music on or off

**🪶 Light and private**
- Stops completely when Lively pauses it or the wallpaper is hidden
- A tiny helper with nothing to install and no administrator rights
- An icon by the clock: connection status, start with Windows, exit
- Works offline, sends nothing to the internet and refuses websites
- In English and Polish

## Install

### Windows

You need Windows 10 or 11 (64-bit) and [Lively Wallpaper](https://github.com/rocksdanister/lively). There are two files to download, about 750 KB together.

1. **The helper.** Download [`ProcessPondHelper.exe`](https://github.com/Pepe-PL/ProcessPond/releases/latest/download/ProcessPondHelper.exe), put it somewhere permanent (for example in Documents) and run it. Answer **Yes** when it asks about starting with Windows.
2. **The wallpaper.** Download [`ProcessPond.zip`](https://github.com/Pepe-PL/ProcessPond/releases/latest/download/ProcessPond.zip) and drag it onto the Lively window. Do not unpack it.
3. Click the new tile in Lively. That's it, say hello to your programs.

> [!NOTE]
> The helper is not digitally signed, so Windows may say it comes from an unknown publisher. Choose **More info → Run anyway**, or [build it yourself](docs/development.md#build).

### macOS

You need macOS 14.2 or newer, on Apple silicon or Intel. One app does everything: no Lively and no helper. For now you build it yourself, which takes about a minute:

1. Install Apple's command line tools, if you do not have them: `xcode-select --install`.
2. In the project folder run `tools/build-macos.sh`.
3. Move `dist/ProcessPond.app` to Applications and open it. Answer **Yes** when it asks about starting at login.

Settings, pause and quit are under the fish icon in the menu bar. What is different on a Mac:

- An **app** is a program with an icon in the Dock. Programs that live only in the menu bar are background fish.
- **macOS processes** are the plankton. There are usually several hundred of them.
- **Music** needs your permission to record the system sound: macOS asks when you turn the option on. Banners with song titles work with Music and Spotify.
- **Murky water** follows memory pressure, because macOS keeps memory full on purpose.
- The wallpaper stops when windows cover the whole desktop.

> [!NOTE]
> The app is not notarized by Apple. If you got it from somebody else, macOS blocks the first start: open *System Settings → Privacy & Security* and choose **Open Anyway**.

## Who is who in the pond

| On your computer | In the aquarium |
|---|---|
| 🎮 Game | a big **red** predator that sometimes chases the others |
| 🪟 App with a window | a **yellow to green** fish |
| ⚙️ Program in the background | a **violet** fish at the back; the smallest swim in schools |
| 🔧 Windows process | glowing plankton |
| Memory use | the size of the fish |
| Program working hard | its fish swims faster and blows bubbles |
| Program not responding | a drifting skeleton |

The water reacts too:

| On your computer | In the aquarium |
|---|---|
| Processor load | more bubbles and a stronger current |
| Download | a stronger current |
| Graphics card load | the reef glows |
| More than 80% of memory in use | the water slowly turns murky |
| Time of day | bright day, warm evening, dark night with glowing plankton |
| Music (off by default) | the plants dance to the beat |

## Make it yours

On Windows right-click the tile in Lively and choose **Customise**. On a Mac choose **Settings** under the fish icon in the menu bar.

| | |
|:---:|:---:|
| <img src="docs/images/theme-reef.jpg" width="400" alt="Reef theme"><br>Reef | <img src="docs/images/theme-deep.jpg" width="400" alt="Deep sea theme"><br>Deep sea |
| <img src="docs/images/theme-lake.jpg" width="400" alt="Green lake theme"><br>Green lake | <img src="docs/images/theme-lagoon.jpg" width="400" alt="Lagoon theme"><br>Lagoon |

The fifth theme, **Custom colours**, lets you pick the water and the colours of every kind of fish. You can also change the frame rate, the number of fish, the size of schools, day and night, murky water and music.

## FAQ

**Why is a separate helper needed on Windows?**
Neither a web page nor Lively can see the list of running programs. The helper reads it and passes it to the wallpaper. Without it the aquarium shows sample fish and says so at the top.

**Is it private?**
Yes. The helper talks only to pages on your own computer and refuses websites. It sends nothing to the internet and does not record what you run. It passes window titles for games only, because in other programs they can contain names of documents and pages. With the music option on it measures how loud the sound is, and never records it. Song titles come from Lively and are only shown on the screen. The Mac app has no helper and opens no port at all, and it never reads window titles.

**Will it slow my computer down?**
The helper uses about 0.4% of one processor core and 35 MB of memory. The wallpaper draws 30 frames per second and stops completely when Lively pauses it, for example when a game covers the screen. On a slower PC lower the frame rate or the render scale. On a Mac mini with M4 the whole app takes about 2% of the processor while you see the desktop on one display, and almost nothing when windows cover it.

**A game is not a predator, or an app is.**
In **Customise** (**Settings** on a Mac) type the name from the tooltip (such as `Untitled.exe`) into "These are games too" or "These are not games".

**Pointing at a fish shows nothing.**
On Windows turn on mouse input in Lively: *Settings → Wallpaper → Interaction → Wallpaper Input*. It works where no window covers the desktop.

**How do I remove it?**
On Windows click the fish icon by the clock, turn off starting with Windows, choose **Exit** and delete the file. Then delete the wallpaper in Lively. On a Mac turn off starting at login in the menu under the fish icon, choose **Quit** and move the app to the Trash.

## For developers

Plain JavaScript on a canvas, no libraries and no build step. The helper is a small C# program that compiles with what Windows already has. The Mac app is written in Swift and shows the same wallpaper. See [docs/development.md](docs/development.md).

Found a bug or have an idea? [Open an issue](https://github.com/Pepe-PL/ProcessPond/issues).

## Credits and license

Created by **Patryk Powirski**, © 2026. License: [MIT with the Commons Clause](LICENSE).

- ✅ Use it, change it and share it for free, at home and at work.
- ✅ Keep the author's name and the license with every copy and every modified version.
- ❌ Do not sell it, or a product or service based mainly on it. Only the author may do that.

This is a short summary. The [LICENSE](LICENSE) file is what counts.

Art: [Kenney Fish Pack 2.0](https://kenney.nl/assets/fish-pack), CC0. Thank you, Kenney! 🐟
