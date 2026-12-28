# Code signing policy

[Back to the README](../README.md)

> [!NOTE]
> **The programs published so far are not signed.** This is how signing will work once the project is accepted:
>
> Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org)

## What is signed

`ProcessPond.exe` and `ProcessPondHelper.exe`, and nothing else. Only files that GitHub's own computers have built from the source in this repository, with [build.yml](../.github/workflows/build.yml), will be signed. The files up to version 1.3.0 were built on the author's computer with the same script.

`ProcessPond.exe` has two files from others inside: the WebView2 library from Microsoft, which the build downloads from nuget.org in one fixed version and checks against its SHA-256. See [THIRD-PARTY.md](../THIRD-PARTY.md).

## Who does what

| Role | Who | What it means |
|---|---|---|
| Committers and reviewers | [Pepe-PL](https://github.com/Pepe-PL) | Changes the code, and reads every change from other people before it gets in |
| Approvers | [Pepe-PL](https://github.com/Pepe-PL) | Tests the files and approves each release and each signature by hand |
| Contributors | [Szpieg0](https://github.com/Szpieg0) and [others](https://github.com/Pepe-PL/ProcessPond/graphs/contributors) | Propose changes in pull requests |

Everyone who can change the code or approve a release must use two-factor authentication.

Much of the code is written with the help of Claude (AI). A person decides what gets in and is responsible for it.

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

This is about the Windows programs, `ProcessPond.exe` and `ProcessPondHelper.exe`. The [README](../README.md#faq) also describes the Mac app.

**What they read, only to show it to you:**

- the running programs: their names and descriptions, how much memory and processor time they use, whether they respond, and the titles of their windows, which tell an app from a background program
- the names of files in the folders of programs, and the list of games that Windows keeps, to recognise games
- how busy the processor, the memory, the graphics card and the network are
- only while the music option is on: how loud the sound is, and the title, artist, album and cover of the song that plays. Sound is never recorded.

None of it is saved. ProcessPond has no accounts, no statistics and no automatic updates.

**Connections:**

- `ProcessPond.exe` has no code that connects to the internet. **Check for a new version** and **GitHub** in the settings open a page in your own browser, and so does the question about installing WebView2 when it is missing.
- `ProcessPondHelper.exe` passes the data to the wallpaper in Lively through a connection inside your computer (`127.0.0.1`, port 17865). Other computers cannot reach it, and websites are refused.

**WebView2:** the app draws its picture with WebView2, the engine of Microsoft Edge. It is a part of Windows made by Microsoft, not by us. ProcessPond turns off its background connections, the check of addresses (SmartScreen) and the sending of crash reports, and lets it open only the pages inside `ProcessPond.exe`. Even so, the engine may ask Microsoft for its own settings when it starts, and ProcessPond has no switch for that. ProcessPond does not put anything about you or your programs into that request. See [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement).

Lively Wallpaper is a separate program with its own rules.

## What they change on your computer, and how to remove them

There is no installer, and no administrator rights are needed.

**`ProcessPond.exe`** keeps your settings and the working files of WebView2 in `%LOCALAPPDATA%\ProcessPond`. If you turn on **Start with Windows**, it adds a shortcut to your own Startup folder. To remove it, click the fish icon by the clock, turn off **Start with Windows**, choose **Exit**, and delete the program and that folder.

**`ProcessPondHelper.exe`** asks once whether to start with Windows. If you agree, it adds a shortcut to your own Startup folder. It also remembers in the registry, under `HKEY_CURRENT_USER\Software\ProcessPond`, that it has asked. To remove it, click its fish icon, turn off **Start with Windows**, choose **Exit**, and delete the program. You can delete the registry key too.

## Report a problem

Does a signed file look wrong or do something it should not? [Open an issue](https://github.com/Pepe-PL/ProcessPond/issues).
