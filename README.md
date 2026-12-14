# 🐟 Akwarium procesów · Process Pond

[🇵🇱 Polski](#-polski) · [🇬🇧 English](#-english)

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
| Proces w tle (program bez okna: updatery, synchronizacja, pomocnicy, usługi producentów) | ryba trzymająca się z tyłu akwarium |
| Proces systemowy | świecący plankton w tle |
| Obciążenie CPU | więcej bąbelków, szybszy prąd wody, migotanie światła |
| Najechanie myszą | ryba dostaje obrys; dymek z nazwą procesu, RAM i PID |

Grafika: [Kenney Fish Pack 2.0](https://kenney.nl/assets/fish-pack) (CC0). Z jej kafelków jest zbudowane całe tło: woda, dalekie wzgórza z sylwetkami skał i wodorostów, piasek, skały, ziemia, kołyszące się wodorosty i bąbelki.

**Etap 1 (obecny):** akwarium działa na **zmyślonych danych**. Moduł `fake-source.js` co kilka sekund uruchamia lub zamyka programy, zmienia ich RAM i czasem włącza grę.
Prawdziwa lista procesów dojdzie w etapie 2 (pomocnik w Pythonie lub Node przez lokalny WebSocket).

### Uruchomienie w przeglądarce

Bez instalacji i bez budowania: otwórz `wallpaper/index.html` dwuklikiem (Edge lub Chrome).

Przydatne parametry adresu:

| Parametr | Działanie |
|---|---|
| `?fps=30` | limit klatek |
| `?scale=0.75` | rozdzielczość renderowania (0.25–1) |
| `?seed=42` | powtarzalne zmyślone dane |
| `?lang=en` | język dymków (`pl`/`en`, domyślnie z przeglądarki) |

Przy dwukliku dopisz parametry ręcznie w pasku adresu, np. `…/wallpaper/index.html?fps=15`.
Możesz też uruchomić lokalny serwer (Node 18+, bez zależności):

```powershell
node tools/serve.mjs
```

Potem wejdź na <http://127.0.0.1:8787/wallpaper/index.html>.

### Dodanie do Lively

1. Spakuj **zawartość** folderu `wallpaper` (plik `LivelyInfo.json` ma być w głównym katalogu zipa):
   ```powershell
   Compress-Archive -Path "wallpaper\*" -DestinationPath "$env:USERPROFILE\Desktop\ProcessPond.zip" -Force
   ```
2. W Lively kliknij **+** (Dodaj tapetę) i wybierz `ProcessPond.zip` albo przeciągnij zip na okno Lively.
3. Ustaw tapetę. Ustawienia otworzysz prawym przyciskiem na kafelku → **Customise**: FPS, jakość, limit ryb, dymki, plankton, CPU z Lively, kolor wody oraz zakresy kolorów (od / do) dla gier, aplikacji, procesów w tle i procesów systemowych.
4. Dymki po najechaniu wymagają włączonej myszy dla tapet. W Lively jest to domyślne: *Settings → Wallpaper → Interaction → Wallpaper Input*. Działają tylko tam, gdzie pulpit nie jest zasłonięty oknem.

Po zmianach w kodzie spakuj folder ponownie i zaimportuj go jeszcze raz. Lively trzyma własną kopię.

### Wydajność

Tapeta działa cały dzień, więc:

- rysuje co najwyżej 30 klatek na sekundę (ustawienie 10–60) i między klatkami śpi na timerze, zamiast budzić się przy każdym odświeżeniu ekranu;
- **zatrzymuje się całkowicie**, gdy karta jest ukryta (`visibilitychange`) albo gdy Lively wstrzymuje tapetę (`--pause-event`, np. przy grze na pełnym ekranie). Staje wtedy pętla i timery danych;
- tło (woda, piasek, skały) jest rysowane raz, przy zmianie rozmiaru;
- grafiki SVG są rasteryzowane raz dla danego rozmiaru i trzymane w pamięci podręcznej;
- bąbelki i cząsteczki korzystają ze stałych pul, bez alokacji w każdej klatce;
- trafienie myszą liczone jest tylko przy ruchu myszy;
- dla ekranów 4K jest opcja 75% lub 50% rozdzielczości.

Typowy koszt klatki to poniżej 1 ms przy 1024×768.

### Grafika (Kenney Fish Pack)

Paczka leży w `assets/kenney_fish-pack/`. Tapeta używa jej plików SVG (ostre w każdym rozmiarze), skopiowanych do `wallpaper/assets/kenney/` razem z `manifest.js`, który podaje widoczne granice każdej grafiki i listę gatunków.
Kształty: pięć ryb i rozdymka dla aplikacji, duża ryba i węgorz złożony z dwóch kafelków dla gier. Kształt wybiera się po nazwie procesu, a **kolor zależy od rodzaju procesu** (odcień z zakresu danego rodzaju). Dno jest złożone z kafelków paczki: w rzędzie górnym użyte są tylko kafelki, których krawędzie są na tej samej wysokości, więc linia piasku jest ciągła. Tapeta przebarwia grafiki w locie, zachowując ich światło i cień (do tego `manifest.js` podaje średnią jasność każdej grafiki).

Jeśli zmienisz listę gatunków lub grafik w `tools/kenney-import.mjs`, uruchom ponownie:

```powershell
node tools/kenney-import.mjs
```

### Struktura

```
wallpaper/                 ← folder tapety (to idzie do Lively)
  index.html, LivelyInfo.json, LivelyProperties.json, css/
  assets/kenney/           grafiki SVG z paczki Kenney + manifest.js (generowane)
  js/core/                 logika akwarium – bez Lively i bez źródła danych
  js/data/                 źródła danych (fake teraz, WebSocket później)
  js/platform/lively.js    adapter Lively (ustawienia, pauza, CPU)
  js/main.js               łączy wszystko
tools/kenney-import.mjs    kopiuje grafiki z paczki i liczy ich granice
tools/serve.mjs            lokalny serwer do podglądu (opcjonalny)
assets/kenney_fish-pack/   oryginalna paczka Kenney (CC0)
```

Kod to zwykłe skrypty `<script>` z przestrzenią nazw `window.ProcessPond`, bez modułów ES i bez `fetch` lokalnych plików. Dzięki temu strona działa z `file://`, czyli w Lively i po dwukliku.

### Kontrakt danych

Każde źródło (fake, w przyszłości WebSocket lub Tauri) ma `start(onSnapshot)` i `stop()` oraz wysyła **pełną** listę:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) jest opcjonalne. Przyszły pomocnik powinien ustawiać `background` dla procesów bez widocznego okna. Bez tego pola akwarium zgaduje rodzaj z nazwy (`js/core/species.js`).
Akwarium porównuje listy po `pid`. Ta sama aplikacja (np. `chrome.exe`) jest zawsze tym samym gatunkiem ryby.

### Plan

- [x] Etap 1: akwarium na zmyślonych danych, struktura pod Lively i GitHuba
- [ ] Etap 2: pomocnik (Python lub Node) wysyłający listę procesów przez lokalny WebSocket, `js/data/ws-source.js`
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
| Background process (a program without a window: updaters, sync clients, helpers, vendor services) | a fish that keeps to the back of the tank |
| System process | glowing plankton in the background |
| CPU load | more bubbles, faster water current, flickering light |
| Mouse hover | the fish gets an outline; tooltip with process name, RAM, PID |

Art: [Kenney Fish Pack 2.0](https://kenney.nl/assets/fish-pack) (CC0). The whole scene is built from its tiles: water, distant hills with rock and seaweed silhouettes, sand, rocks, dirt, swaying seaweed and bubbles.

**Stage 1 (current):** the aquarium runs on **fake data**. `fake-source.js` starts and closes programs every few seconds, changes their memory use and now and then starts a game.
The real process list comes in stage 2: a Python or Node helper over a local WebSocket.

### Run it in a browser

No install and no build step: double-click `wallpaper/index.html` (Edge or Chrome).

URL parameters: `?fps=30`, `?scale=0.75`, `?seed=42`, `?lang=en`.
Or start the local server (Node 18+, no dependencies):

```powershell
node tools/serve.mjs
```

Then open <http://127.0.0.1:8787/wallpaper/index.html>.

### Add it to Lively

1. Zip the **contents** of `wallpaper` (`LivelyInfo.json` must be at the root of the zip):
   ```powershell
   Compress-Archive -Path "wallpaper\*" -DestinationPath "$env:USERPROFILE\Desktop\ProcessPond.zip" -Force
   ```
2. In Lively click **+** (Add wallpaper) and pick `ProcessPond.zip`, or drag the zip onto the Lively window.
3. Set it as your wallpaper. Right-click the tile → **Customise** for FPS, render scale, fish limit, tooltips, plankton, Lively CPU, water colour and the colour ranges (from / to) for games, apps, background processes and system processes.
4. Hover tooltips need mouse input for wallpapers. That is Lively's default: *Settings → Wallpaper → Interaction → Wallpaper Input*. They only work where no window covers the desktop.

After you change the code, zip and import again. Lively keeps its own copy.

### Performance

- At most 30 FPS (configurable 10–60). Between frames the page sleeps on a timer.
- **Fully stopped** while the tab is hidden or Lively pauses the wallpaper (`--pause-event`, e.g. a fullscreen game). Both the frame loop and the data timers stop.
- The static background is drawn once per resize.
- SVG art is rasterized once per size and cached.
- Pooled bubbles and particles: no per-frame allocations.
- Hit-testing runs only on mouse movement.
- 75% or 50% render scale for 4K screens.

A typical frame takes under 1 ms at 1024×768.

### Art (Kenney Fish Pack)

The pack lives in `assets/kenney_fish-pack/`. The wallpaper uses its SVG files (sharp at any size), copied to `wallpaper/assets/kenney/` with a `manifest.js` that lists each image's visible bounds and the fish species.
Shapes: five fish and a pufferfish for apps; a big fish and a two-tile eel for games. The shape is picked from the process name, while **the colour depends on the process kind** (a shade from that kind's range). The seabed is built from the pack's tiles; the top row uses only tiles whose edges meet at the same height, so the sand line has no steps. The wallpaper recolours the art on the fly and keeps its light and shade (`manifest.js` stores each image's mean luminosity for that).

If you change the species or image lists in `tools/kenney-import.mjs`, run `node tools/kenney-import.mjs` again.

### Architecture

`wallpaper/js/core` holds the aquarium logic. It has no knowledge of Lively or of the data source. `js/data` holds the sources, `js/platform/lively.js` adapts Lively, and `js/main.js` wires them together.
The scripts are classic `<script>` files under the `window.ProcessPond` namespace, with no ES modules and no local `fetch`, so the page works from `file://`.

Data contract: every source implements `start(onSnapshot)` and `stop()` and sends a **full** list:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) is optional. The future helper should send `background` for processes without a visible window. Without it, the kind is guessed from the name (`js/core/species.js`).

### Roadmap

- [x] Stage 1: aquarium on fake data, Lively and GitHub layout
- [ ] Stage 2: Python or Node helper streaming processes over a local WebSocket (`js/data/ws-source.js`)
- [ ] Stage 3: Tauri app reusing `js/core`

### License

To be decided (TBD). Art: Kenney Fish Pack 2.0, CC0 1.0 ([kenney.nl](https://www.kenney.nl)), see `assets/kenney_fish-pack/License.txt`.
