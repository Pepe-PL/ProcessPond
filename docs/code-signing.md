# Code signing policy

[Back to the README](../README.md)

> [!NOTE]
> **The programs published so far are not signed.** This is how signing will work once the project is accepted:
>
> Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org)

## What is signed

`ProcessPond.exe` and `ProcessPondHelper.exe`, and nothing else. Both are built from the source in this repository by GitHub's own computers, with [build.yml](../.github/workflows/build.yml). Nobody can add a file from their own computer to the build.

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

- The list of your programs, the song that plays and your settings stay on your computer.
- ProcessPond has no accounts, no statistics and no automatic updates. **Check for a new version** only opens the download page in your browser.
- The helper for Lively talks only to pages on your own computer.

One exception that ProcessPond cannot turn off: the picture is drawn by WebView2, the engine of Microsoft Edge that is part of Windows. When it starts, it asks Microsoft for its own settings, as it does in every program that uses it. See [Microsoft's privacy statement](https://privacy.microsoft.com/privacystatement).

## What it changes on your computer, and how to remove it

ProcessPond has no installer and needs no administrator rights. It keeps its settings in `%LOCALAPPDATA%\ProcessPond`. Only if you turn on **Start with Windows**, it adds a shortcut to your own Startup folder.

To remove the app, click the fish icon by the clock, turn off **Start with Windows**, choose **Exit** and delete `ProcessPond.exe` and the folder with the settings.

To remove the helper for Lively, do the same with its own fish icon and `ProcessPondHelper.exe`. It has no folder. It only leaves one note, that it has already asked about starting with Windows, in the registry under `HKEY_CURRENT_USER\Software\ProcessPond`; you can delete that too.

## Report a problem

Does a signed file look wrong or do something it should not? [Open an issue](https://github.com/Pepe-PL/ProcessPond/issues).
