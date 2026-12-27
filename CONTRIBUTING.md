# Contributing

Thank you for helping the pond grow! 🐟

## Add your language

You need no programming and no tools, only a GitHub account. One language is one file in [`wallpaper/lang`](wallpaper/lang), and the app, the helper and the wallpaper all read it.

1. Find the code of your language, such as `fi` for Finnish or `ro` for Romanian ([list](https://en.wikipedia.org/wiki/List_of_ISO_639_language_codes)).
2. Open [`en.js`](wallpaper/lang/en.js) and copy all of it.
3. [Create a new file](https://github.com/Pepe-PL/ProcessPond/new/main/wallpaper/lang) named after the code in small letters, for example `fi.js`, and paste the text.
4. Translate the **right** side of every line. Leave the left side in English.

   ```js
   "Start with Windows": "Käynnistä Windowsin mukana",
   ```
5. Change the first line to the name of your language, for example `// Suomi (Finnish). How to translate: CONTRIBUTING.md`. The settings show the part before the bracket.
6. Choose **Propose changes** and open a pull request. A check runs by itself and says what to correct, if anything.

That is all: nothing else has to be changed, and there is no list to add the language to.

### Good to know

- **Words in braces** such as `{error}`, `{port}` and `{n}` stay as they are. The program puts a value there.
- **`\n`** is a new line. A quotation mark inside a text is written `\"`.
- **`{n} processes`** has one text for each plural form of your language. English has `one` and `other`; Polish also has `few` and `many`; Japanese has only `other`. The check tells you which ones your language needs.
- **A line you are not sure about** can be left out. That text is then shown in English.
- **Short is better** on buttons and in the menu.
- **A regional version** needs only the texts that differ. `pt.js` is Brazilian Portuguese, so `pt-pt.js` could hold just the lines that are different in Portugal. In the same way `zh.js` is Simplified Chinese, and `zh-hant.js` would be Traditional.
- **Right-to-left languages** are welcome. The settings window turns around by itself, but nobody has tested it with a real translation yet.

### See it on your screen (optional)

- **The label of a fish:** download the repository, open `wallpaper/index.html` in a browser, add `?lang=fi&data=fake` to the address and point at a fish.
- **The whole app:** [build it](docs/development.md#build) and run `dist\ProcessPond.exe --lang fi`. Close ProcessPond first if it is running.
- **The check:** `node tools/check-languages.mjs fi`

## Correct a translation

Most translations were written by an AI and not yet read by a native speaker, so corrections are very welcome, even of a single word. Open the file of your language in [`wallpaper/lang`](wallpaper/lang), choose the pencil, change the text and propose the change.

## Report a bug or change the code

[Open an issue](https://github.com/Pepe-PL/ProcessPond/issues) for a bug or an idea. The code is described in [docs/development.md](docs/development.md). Please talk about a bigger change in an issue first.

When you add a text to the program, write it in English as `T("…")` in C# and Swift or `t('…')` in JavaScript and add it to `wallpaper/lang/en.js`.

By contributing you agree that your work is shared under the project's license, [GPL-3.0](LICENSE).
