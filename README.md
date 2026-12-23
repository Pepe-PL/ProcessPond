# 🐟 Akwarium procesów · Process Pond

[🇵🇱 Polski](#-polski) · [🇬🇧 English](#-english)

![Process Pond](wallpaper/preview.gif)

---

## 🇵🇱 Polski

Żywa tapeta na Windows 11 dla [Lively Wallpaper](https://github.com/rocksdanister/lively).
Każda ryba w akwarium to uruchomiony program na komputerze.

| Komputer | Akwarium |
|---|---|
| Zużycie RAM przez proces | wielkość ryby: ok. 20 px przy 10 MB, 110 px przy 200 MB, 340 px przy 8 GB (ekran 1080p) |
| Nowy proces | mały narybek wpływa zza krawędzi i rośnie |
| Zamknięty proces | ryba spokojnie odpływa poza ekran |
| Rodzaj procesu | zakres kolorów: gry od czerwieni do malinowego, aplikacje od żółtego do zielonego, procesy w tle od fioletu do barwinkowego, procesy systemowe od miętowego do błękitnego. Odcień wybiera się po nazwie procesu, więc dany program zawsze ma ten sam (zakresy do zmiany w ustawieniach) |
| Gra | drapieżnik (węgorz albo duża ryba), który czasem goni inne ryby |
| Proces w tle (program bez okna: updatery, synchronizacja, pomocnicy, usługi producentów) | ryba trzymająca się z tyłu akwarium; najmniejsze (poniżej 20 MB) pływają razem w ławicach |
| Program mocno obciąża procesor | jego ryba pływa szybciej i puszcza bąbelki |
| Program nie odpowiada | ryba zmienia się w dryfujący szkielet, dopóki program się nie odwiesi |
| Proces systemowy | świecący plankton w tle |
| Obciążenie CPU | więcej bąbelków, szybszy prąd wody, migotanie światła |
| Pobieranie z internetu | szybszy prąd wody |
| Obciążenie karty graficznej (podaje je Lively) | rafa świeci |
| Zajęte ponad 80% RAM | woda powoli mętnieje |
| Godzina | światło: jasny dzień, ciepły wieczór, ciemna noc ze świecącym planktonem |
| Muzyka (domyślnie wyłączone) | rośliny kołyszą się w rytm |
| Najechanie myszą | ryba dostaje obrys; dymek z nazwą programu, RAM, CPU, PID i liczbą połączonych procesów |

Grafika: [Kenney Fish Pack 2.0](https://kenney.nl/assets/fish-pack) (CC0). Z jej grafik jest zbudowane całe dno: dolina z jedną rafą, za nią zamglone grzbiety, przed nią wydmy, a po bokach ciemne brzegi, za którymi przepływają ryby.

Ryby to **prawdziwe programy**. Listę procesów wysyła mały pomocnik (`helper/`), bo ani przeglądarka, ani Lively jej nie udostępniają. Procesy o tej samej nazwie są łączone: jeden program to jedna ryba, a jej wielkość to suma RAM. Procesy systemowe pozostają osobno, jako plankton.
Gdy pomocnik nie działa, akwarium pokazuje przykładowe dane i informuje o tym napisem u góry.

### Pomocnik

`ProcessPondHelper.exe` to jeden mały plik (ok. 60 KB) dla 64-bitowego Windows 10 i 11. Nie trzeba nic instalować ani mieć praw administratora.

1. Zapisz go w stałym miejscu, np. w Dokumentach, i uruchom.
2. Na pytanie o start z Windowsem odpowiedz **Tak**.

Pomocnik działa jako ikona ryby przy zegarze. Kliknij ją, żeby sprawdzić połączenie z tapetą, zmienić autostart albo zakończyć program. Po przeniesieniu pliku uruchom go raz z nowego miejsca. Żeby go odinstalować, wyłącz autostart w menu, wybierz **Zakończ** i usuń plik.

Plik nie jest podpisany cyfrowo, więc Windows może ostrzec przed nieznanym wydawcą. Możesz sprawdzić kod w `helper/src` i zbudować program samodzielnie (niżej).

- **Prywatność:** pomocnik nasłuchuje tylko na `127.0.0.1:17865` i przyjmuje tylko lokalne strony (Lively, plik z dysku, localhost). Strony internetowe dostają odmowę. Niczego nie zapisuje i nie wysyła do sieci. Tytuły okien przekazuje tapecie tylko dla gier, bo w innych programach mogą zawierać nazwy dokumentów i stron.
- **Obciążenie:** lista co 2 s, ok. 0,4% jednego rdzenia i ok. 35 MB RAM. Gdy tapeta jest wstrzymana, pomocnik nie zbiera danych.
- **Gry** to programy z otwartym oknem, które leżą w folderze sklepu (Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft) albo w folderze `Games` lub `Gry`, mają obok siebie pliki silnika gry (np. Unity, Unreal, Godot, GameMaker) lub sklepu (Epic, GOG, Xbox, Ubisoft), są na liście gier Windows (Game Bar) albo na liście nazw w `js/core/species.js`. Reguły są w `helper/src/Games.cs`. Jeśli jakiś program jest rozpoznany źle, wpisz jego nazwę z dymka (np. `Untitled.exe`) w Lively: **Customise** → „To też są gry” albo „To nie są gry”.

### Uruchomienie w przeglądarce

Bez instalacji i bez budowania: otwórz `wallpaper/index.html` dwuklikiem (Edge lub Chrome).

Przydatne parametry adresu:

| Parametr | Działanie |
|---|---|
| `?fps=30` | limit klatek |
| `?scale=0.75` | rozdzielczość renderowania (0.25–1) |
| `?data=fake` | tylko zmyślone dane, bez łączenia z pomocnikiem |
| `?seed=42` | powtarzalne zmyślone dane |
| `?hour=21.5` | udawana godzina (dzień i noc) |
| `?theme=deep` | motyw: `reef`, `deep`, `lake`, `lagoon`, `custom` |
| `?lang=en` | język dymków (`pl`/`en`, domyślnie z przeglądarki) |

Przy dwukliku dopisz parametry ręcznie w pasku adresu, np. `…/wallpaper/index.html?fps=15`.
Możesz też uruchomić lokalny serwer (Node 18+, bez zależności):

```powershell
node tools/serve.mjs
```

Potem wejdź na <http://127.0.0.1:8787/wallpaper/index.html>.

### Dodanie do Lively

1. Przygotuj plik `ProcessPond.zip`: gotowy albo zbudowany samodzielnie (zobacz *Budowanie*).
2. W Lively kliknij **+** (Dodaj tapetę) i wybierz `ProcessPond.zip` albo przeciągnij zip na okno Lively.
3. Ustaw tapetę. Ustawienia otworzysz prawym przyciskiem na kafelku → **Customise**: FPS, jakość, limit ryb, ławice, dymki, plankton, CPU z Lively, dzień i noc, mętna woda, muzyka i motyw (rafa, głębina, zielone jezioro, laguna). Motyw **Własne kolory** włącza Twój kolor wody i zakresy kolorów (od / do) dla gier, aplikacji, procesów w tle i procesów systemowych.
4. Dymki po najechaniu wymagają włączonej myszy dla tapet. W Lively jest to domyślne: *Settings → Wallpaper → Interaction → Wallpaper Input*. Działają tylko tam, gdzie pulpit nie jest zasłonięty oknem.

Po zmianach w kodzie zbuduj paczkę ponownie i zaimportuj ją jeszcze raz. Lively trzyma własną kopię.

### Budowanie

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

W folderze `dist` powstaną `ProcessPondHelper.exe` i `ProcessPond.zip`. Wystarczy kompilator C# wbudowany w Windows. Przed budowaniem zamknij pomocnika, bo działający plik jest zablokowany.

### Wydajność

Tapeta działa cały dzień, więc:

- rysuje co najwyżej 30 klatek na sekundę (ustawienie 10–60) i między klatkami śpi na timerze, zamiast budzić się przy każdym odświeżeniu ekranu;
- **zatrzymuje się całkowicie**, gdy karta jest ukryta (`visibilitychange`) albo gdy Lively wstrzymuje tapetę (`--pause-event`, np. przy grze na pełnym ekranie). Staje wtedy pętla i timery danych;
- tło i warstwy terenu są rysowane raz, przy zmianie rozmiaru lub światła (rano i wieczorem co 10 minut);
- grafiki SVG są rasteryzowane raz dla danego rozmiaru i trzymane w pamięci podręcznej;
- bąbelki i cząsteczki korzystają ze stałych pul, bez alokacji w każdej klatce;
- trafienie myszą liczone jest tylko przy ruchu myszy;
- dla ekranów 4K jest opcja 75% lub 50% rozdzielczości.

Typowy koszt klatki to poniżej 1 ms przy 1920×1080.

### Grafika (Kenney Fish Pack)

Paczka leży w `assets/kenney_fish-pack/`. Tapeta używa jej plików SVG (ostre w każdym rozmiarze), skopiowanych do `wallpaper/assets/kenney/` razem z `manifest.js`, który podaje widoczne granice każdej grafiki i listę gatunków.
Kształty: pięć ryb i rozdymka dla aplikacji, duża ryba i węgorz złożony z dwóch kafelków dla gier. Kształt wybiera się po nazwie procesu, a **kolor zależy od rodzaju procesu** (odcień z zakresu danego rodzaju). Dno jest złożone z kafelków paczki ułożonych wzdłuż falistego profilu terenu. Kształt terenu (`GROUND`), rafę (`REEF`) i pozostałe rośliny (`PLANTS`) zmienisz na początku `js/core/environment.js`. Tapeta przebarwia grafiki w locie, zachowując ich światło i cień (do tego `manifest.js` podaje średnią jasność każdej grafiki).

Jeśli zmienisz listę gatunków lub grafik w `tools/kenney-import.mjs`, uruchom ponownie:

```powershell
node tools/kenney-import.mjs
```

### Struktura

```
wallpaper/                 ← folder tapety (to idzie do Lively)
  index.html, LivelyInfo.json, LivelyProperties.json, css/
  assets/kenney/           grafiki SVG z paczki Kenney + manifest.js (generowane)
  thumbnail.jpg, preview.gif  obrazki dla biblioteki Lively
  js/core/                 logika akwarium – bez Lively i bez źródła danych (motywy i pory dnia: mood.js)
  js/data/                 źródła danych (ws-source: pomocnik, fake-source: zmyślone)
  js/platform/lively.js    adapter Lively (ustawienia, pauza, CPU, GPU, dźwięk)
  js/main.js               łączy wszystko
helper/src/                pomocnik (C#): lista procesów przez lokalny WebSocket, ikona przy zegarze
tools/build.ps1            buduje dist/ProcessPondHelper.exe i dist/ProcessPond.zip
tools/kenney-import.mjs    kopiuje grafiki z paczki i liczy ich granice
tools/serve.mjs            lokalny serwer do podglądu (opcjonalny)
assets/kenney_fish-pack/   oryginalna paczka Kenney (CC0)
```

Kod to zwykłe skrypty `<script>` z przestrzenią nazw `window.ProcessPond`, bez modułów ES i bez `fetch` lokalnych plików. Dzięki temu strona działa z `file://`, czyli w Lively i po dwukliku.

### Kontrakt danych

Każde źródło (fake, WebSocket, w przyszłości Tauri) ma `start(onSnapshot)` i `stop()` oraz wysyła **pełną** listę:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) jest opcjonalne. Pomocnik ustawia `background` dla procesów bez widocznego okna. Bez tego pola akwarium zgaduje rodzaj z nazwy (`js/core/species.js`).
Połączone procesy mają też `id` (stała tożsamość programu) i `count` (ile procesów); wtedy `pid` to proces główny. Opcjonalne są też `label` (nazwa dla ludzi), `cpu` (0–1) i `hung` (nie odpowiada) oraz, dla całego komputera, `mem` (0–1) i `net` (pobieranie w bajtach na sekundę). Akwarium porównuje listy po `id`, a gdy go nie ma, po `pid`. Ta sama aplikacja (np. `chrome.exe`) jest zawsze tym samym gatunkiem ryby.

### Plan

- [x] Etap 1: akwarium na zmyślonych danych, struktura pod Lively i GitHuba
- [x] Etap 2: pomocnik (`ProcessPondHelper.exe`) wysyłający listę procesów przez lokalny WebSocket, `js/data/ws-source.js`
- [ ] Etap 3: wersja w Tauri (ten sam `js/core`)

### Licencja

Do wybrania (TBD). Grafika: Kenney Fish Pack 2.0, CC0 1.0 ([kenney.nl](https://www.kenney.nl)), zobacz `assets/kenney_fish-pack/License.txt`.

---

## 🇬🇧 English

A live wallpaper for Windows 11 and [Lively Wallpaper](https://github.com/rocksdanister/lively).
Every fish in the tank is a program running on your computer.

| Computer | Aquarium |
|---|---|
| Process RAM use | fish size: about 20 px at 10 MB, 110 px at 200 MB, 340 px at 8 GB (1080p screen) |
| New process | a small fry swims in from the edge and grows |
| Closed process | the fish calmly swims off screen |
| Process kind | colour range: games red to raspberry, apps yellow to green, background processes violet to periwinkle, system processes mint to sky blue. The shade is picked from the process name, so a program always looks the same (ranges are configurable) |
| Game | a predator (eel or big fish) that sometimes chases other fish |
| Background process (a program without a window: updaters, sync clients, helpers, vendor services) | a fish that keeps to the back of the tank; the smallest (under 20 MB) swim together in schools |
| A program works the processor hard | its fish swims faster and blows bubbles |
| A program stops responding | the fish turns into a drifting skeleton until the program recovers |
| System process | glowing plankton in the background |
| CPU load | more bubbles, faster water current, flickering light |
| Downloads | faster water current |
| Graphics card load (from Lively) | the reef glows |
| More than 80% of RAM in use | the water slowly turns murky |
| Time of day | light: bright day, warm evening, dark night with glowing plankton |
| Music (off by default) | the plants sway to the beat |
| Mouse hover | the fish gets an outline; tooltip with program name, RAM, CPU, PID and the number of merged processes |

Art: [Kenney Fish Pack 2.0](https://kenney.nl/assets/fish-pack) (CC0). The whole seabed is built from its art: a valley with one reef, misty ridges behind it, dunes in front, and dark banks at the sides that fish swim behind.

The fish are your **real programs**. A small helper (`helper/`) sends the process list, because neither the browser nor Lively exposes it. Processes with the same name are merged: one program is one fish, sized by their total RAM. System processes stay separate, as plankton.
While the helper is not running, the aquarium shows sample data and says so at the top.

### Helper

`ProcessPondHelper.exe` is one small file (about 60 KB) for 64-bit Windows 10 and 11. Nothing to install, no admin rights.

1. Save it somewhere permanent, e.g. in Documents, and run it.
2. Answer **Yes** when it asks whether to start with Windows.

It lives as a fish icon by the clock. Click the icon to check the connection to the wallpaper, change autostart or exit. If you move the file, run it once from the new place. To uninstall, turn autostart off in the menu, choose **Exit** and delete the file.

The file is not digitally signed, so Windows may warn about an unknown publisher. You can read the code in `helper/src` and build it yourself (below).

- **Privacy:** it listens on `127.0.0.1:17865` only and accepts only local pages (Lively, a file on disk, localhost). Websites are refused. Nothing is stored or sent to the network. It passes window titles to the wallpaper for games only, because in other programs they can contain names of documents and web pages.
- **Load:** one list every 2 s, about 0.4% of one core and about 35 MB RAM. It collects nothing while the wallpaper is paused.
- **Games** are programs with an open window that are in a shop's folder (Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft) or in one named `Games` or `Gry`, have files of a game engine (e.g. Unity, Unreal, Godot, GameMaker) or a shop (Epic, GOG, Xbox, Ubisoft) with them, are on Windows' own list of games (Game Bar), or are on the name list in `js/core/species.js`. The rules are in `helper/src/Games.cs`. If a program is recognised wrongly, enter its name from the tooltip (e.g. `Untitled.exe`) in Lively: **Customise** → “These are games too” or “These are not games”.

### Run it in a browser

No install and no build step: double-click `wallpaper/index.html` (Edge or Chrome).

URL parameters: `?data=fake`, `?fps=30`, `?scale=0.75`, `?seed=42`, `?hour=21.5` (time of day), `?theme=deep` (`reef`, `deep`, `lake`, `lagoon`, `custom`), `?lang=en`.
Or start the local server (Node 18+, no dependencies):

```powershell
node tools/serve.mjs
```

Then open <http://127.0.0.1:8787/wallpaper/index.html>.

### Add it to Lively

1. Get `ProcessPond.zip`: ready-made, or built by you (see *Build*).
2. In Lively click **+** (Add wallpaper) and pick `ProcessPond.zip`, or drag the zip onto the Lively window.
3. Set it as your wallpaper. Right-click the tile → **Customise** for FPS, render scale, fish limit, schools, tooltips, plankton, Lively CPU, day and night, murky water, music and the theme (reef, deep sea, green lake, lagoon). The **Custom colours** theme turns on your own water colour and colour ranges (from / to) for games, apps, background processes and system processes.
4. Hover tooltips need mouse input for wallpapers. That is Lively's default: *Settings → Wallpaper → Interaction → Wallpaper Input*. They only work where no window covers the desktop.

After you change the code, build and import again. Lively keeps its own copy.

### Build

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

This creates `ProcessPondHelper.exe` and `ProcessPond.zip` in `dist`. It only needs the C# compiler built into Windows. Close the helper first: a running file is locked.

### Performance

- At most 30 FPS (configurable 10–60). Between frames the page sleeps on a timer.
- **Fully stopped** while the tab is hidden or Lively pauses the wallpaper (`--pause-event`, e.g. a fullscreen game). Both the frame loop and the data timers stop.
- The background and the ground layers are drawn once per resize or change of light (every 10 minutes in the morning and evening).
- SVG art is rasterized once per size and cached.
- Pooled bubbles and particles: no per-frame allocations.
- Hit-testing runs only on mouse movement.
- 75% or 50% render scale for 4K screens.

A typical frame takes under 1 ms at 1920×1080.

### Art (Kenney Fish Pack)

The pack lives in `assets/kenney_fish-pack/`. The wallpaper uses its SVG files (sharp at any size), copied to `wallpaper/assets/kenney/` with a `manifest.js` that lists each image's visible bounds and the fish species.
Shapes: five fish and a pufferfish for apps; a big fish and a two-tile eel for games. The shape is picked from the process name, while **the colour depends on the process kind** (a shade from that kind's range). The seabed is built from the pack's tiles, laid along a wavy height profile. Edit the terrain (`GROUND`), the reef (`REEF`) and the other plants (`PLANTS`) at the top of `js/core/environment.js`. The wallpaper recolours the art on the fly and keeps its light and shade (`manifest.js` stores each image's mean luminosity for that).

If you change the species or image lists in `tools/kenney-import.mjs`, run `node tools/kenney-import.mjs` again.

### Architecture

`wallpaper/js/core` holds the aquarium logic. It has no knowledge of Lively or of the data source. `js/data` holds the sources, `js/platform/lively.js` adapts Lively, and `js/main.js` wires them together.
The scripts are classic `<script>` files under the `window.ProcessPond` namespace, with no ES modules and no local `fetch`, so the page works from `file://`.

Data contract: every source implements `start(onSnapshot)` and `stop()` and sends a **full** list:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) is optional. The helper sends `background` for processes without a visible window. Without it, the kind is guessed from the name (`js/core/species.js`).
Merged processes also have `id` (the program's stable identity) and `count`; `pid` is then the main process. Also optional: `label` (the name people know), `cpu` (0–1) and `hung` (not responding), plus `mem` (0–1) and `net` (download in bytes per second) for the whole computer. The aquarium compares lists by `id`, or by `pid` when there is none.

### Roadmap

- [x] Stage 1: aquarium on fake data, Lively and GitHub layout
- [x] Stage 2: helper (`ProcessPondHelper.exe`) streaming processes over a local WebSocket (`js/data/ws-source.js`)
- [ ] Stage 3: Tauri app reusing `js/core`

### License

To be decided (TBD). Art: Kenney Fish Pack 2.0, CC0 1.0 ([kenney.nl](https://www.kenney.nl)), see `assets/kenney_fish-pack/License.txt`.
