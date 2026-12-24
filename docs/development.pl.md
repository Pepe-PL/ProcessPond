# Dla programistów

[🇬🇧 English](development.md) · [Wróć do README](../README.pl.md)

## Budowanie

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

W folderze `dist` powstaną `ProcessPondHelper.exe` i `ProcessPond.zip`. Wystarczy kompilator C# wbudowany w Windows. Przed budowaniem zamknij pomocnika, bo działający plik jest zablokowany.

Po zmianach w tapecie zaimportuj nową paczkę do Lively, bo Lively trzyma własną kopię.

Na Macu:

```bash
tools/build-macos.sh
```

W folderze `dist` powstaną `ProcessPond.app` (Apple silicon i Intel) i `ProcessPond-macOS.zip`. Wystarczą narzędzia wiersza poleceń Xcode. Do testów potrzebny jest cały Xcode: `swift test --package-path macos`.

## Uruchomienie w przeglądarce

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

## Struktura

```
wallpaper/                 ← folder tapety (to idzie do Lively)
  index.html, LivelyInfo.json, LivelyProperties.json, css/
  assets/kenney/           grafiki SVG z paczki Kenney + manifest.js (generowane)
  thumbnail.jpg, preview.gif  obrazki dla biblioteki Lively
  js/core/                 logika akwarium – bez Lively i bez źródła danych (motywy i pory dnia: mood.js)
  js/data/                 źródła danych (ws-source: pomocnik, fake-source: zmyślone)
  js/platform/lively.js    adapter Lively (ustawienia, pauza, CPU, GPU)
  js/platform/webgl.js     rysowanie przez kartę graficzną (tylko na Macu)
  js/platform/macos.js     adapter aplikacji na Maca (gdzie indziej nic nie robi)
  js/main.js               łączy wszystko
helper/src/                pomocnik (C#): lista procesów przez lokalny WebSocket, ikona przy zegarze
macos/                     aplikacja na Maca (Swift): zastępuje Lively i pomocnika
tools/build.ps1            buduje dist/ProcessPondHelper.exe i dist/ProcessPond.zip
tools/build-macos.sh       buduje dist/ProcessPond.app i dist/ProcessPond-macOS.zip
tools/kenney-import.mjs    kopiuje grafiki z paczki i liczy ich granice
tools/serve.mjs            lokalny serwer do podglądu (opcjonalny)
docs/                      dokumentacja, logo i zrzuty ekranu
assets/kenney_fish-pack/   oryginalna paczka Kenney (CC0)
```

Kod to zwykłe skrypty `<script>` z przestrzenią nazw `window.ProcessPond`, bez modułów ES i bez `fetch` lokalnych plików. Dzięki temu strona działa z `file://`, czyli w Lively i po dwukliku.

## Kontrakt danych

Każde źródło (fake, WebSocket, w przyszłości Tauri) ma `start(onSnapshot)` i `stop()` oraz wysyła **pełną** listę:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) jest opcjonalne. Pomocnik ustawia `background` dla procesów bez widocznego okna. Bez tego pola akwarium zgaduje rodzaj z nazwy (`js/core/species.js`).
Połączone procesy mają też `id` (stała tożsamość programu) i `count` (ile procesów); wtedy `pid` to proces główny. Opcjonalne są też `label` (nazwa dla ludzi), `cpu` (0–1) i `hung` (nie odpowiada) oraz, dla całego komputera, `mem` (0–1) i `net` (pobieranie w bajtach na sekundę). Akwarium porównuje listy po `id`, a gdy go nie ma, po `pid`. Ta sama aplikacja (np. `chrome.exe`) jest zawsze tym samym gatunkiem ryby.

## Pomocnik

Kod jest w `helper/src`.

- **Prywatność:** pomocnik nasłuchuje tylko na `127.0.0.1:17865` i przyjmuje tylko lokalne strony (Lively, plik z dysku, localhost). Strony internetowe dostają odmowę. Niczego nie zapisuje i nie wysyła do sieci. Tytuły okien przekazuje tapecie tylko dla gier, bo w innych programach mogą zawierać nazwy dokumentów i stron.
- **Obciążenie:** lista co 2 s, ok. 0,4% jednego rdzenia i ok. 35 MB RAM. Gdy tapeta jest wstrzymana, pomocnik nie zbiera danych.
- **Gry** to programy z otwartym oknem, które leżą w folderze sklepu (Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft) albo w folderze `Games` lub `Gry`, mają obok siebie pliki silnika gry (np. Unity, Unreal, Godot, GameMaker) lub sklepu (Epic, GOG, Xbox, Ubisoft), są na liście gier Windows (Game Bar) albo na liście nazw w `js/core/species.js`. Reguły są w `helper/src/Games.cs`. Jeśli jakiś program jest rozpoznany źle, wpisz jego nazwę z dymka (np. `Untitled.exe`) w Lively: **Customise** → „To też są gry” albo „To nie są gry”.

## Aplikacja na Maca

Kod jest w `macos/`. Jedna aplikacja zastępuje Lively i pomocnika, a pokazuje ten sam folder `wallpaper/`.

- `Sources/PondCore` odczytuje i porządkuje procesy oraz mierzy dźwięk. Nie ma okien, więc sprawdzają go testy z `Tests/`.
- `Sources/ProcessPond` to sama aplikacja: `Wallpaper.swift` wstawia stronę między obraz pulpitu a ikony na każdym ekranie, a `Wallpapers.swift` decyduje, które tapety działają.
- `wallpaper/js/platform/macos.js` zastępuje WebSocket bezpośrednimi wywołaniami, więc **żaden port nie jest otwarty**. Ustawienia, pauza i utwory idą przez te same funkcje, które wywołuje Lively. W Lively i w przeglądarce ten plik nic nie robi.
- Okno ustawień powstaje z `LivelyProperties.json`. Dopisane tam ustawienie pojawi się w obu systemach.
- **Programy:** procesy są łączone według folderu `.app`. Wspólne procesy pomocnicze systemu, np. strony Safari, są doliczane do aplikacji, dla której pracują. Pamięć to wartość z Monitora aktywności; dla procesów innych użytkowników macOS podaje tylko rozmiar rezydentny, przez `ps`, co 10 s.
- **Gry** same się przedstawiają w `Info.plist` (kategoria App Store albo tryb gry), leżą w folderze sklepu albo mają w środku pliki silnika gry. Reguły są w `Games.swift`.
- **Rysowanie:** `wallpaper/js/platform/webgl.js` zastępuje canvas 2D i wysyła cały obraz do karty graficznej w kilku paczkach. W WebKit każde `drawImage()` to osobne zadanie, a klatka ma ich ok. tysiąca. Plik zna tylko te funkcje canvasa, których używa akwarium, więc nową trzeba dopisać także tam.
- **Pauza:** tapeta staje, gdy przez 3 s widać mniej niż 0,5% pulpitu. Kliknięcie pulpitu uruchamia ją od razu, zanim okna się rozsuną. Przy odsłoniętym pulpicie macOS podaje mylne położenie okien, więc ten stan rozpoznajemy po przezroczystym oknie, które WindowManager kładzie na każdym ekranie.
- **Mysz:** kliknięcia trafiają na pulpit jak zwykle. Śledzone jest tylko położenie kursora, a to nie wymaga zgody.
- Dwie rzeczy korzystają z funkcji, których Apple nie dokumentuje, wyszukiwanych w trakcie działania: „nie odpowiada” oraz „dla kogo pracuje proces systemowy”. Jeśli przyszły macOS je usunie, znikną tylko te szczegóły.
- `ProcessPond.app/Contents/MacOS/ProcessPond --print` wypisuje jeden odczyt jako JSON.
- WebKit nie ma filtrów canvas, więc `sprites.js` ma drugi sposób rozjaśniania ryb. Różni się od pierwszego najwyżej o 4 na 255.

## Muzyka

`helper/src/Audio.cs` 100 razy na sekundę mierzy głośność dźwięku i wysyła ją osobnym połączeniem, `ws://127.0.0.1:17865/audio`:

```json
{ "type": "audio", "bass": 0.0731, "mid": 0.1205 }
```

`bass` to dźwięki poniżej 150 Hz, `mid` to wszystko poniżej 2 kHz. Talerze są pominięte celowo: często grają między uderzeniami i mylą tempo.

Tapeta otwiera je tylko przy włączonej opcji muzyki i tylko wtedy pomocnik słucha. `wallpaper/js/core/beat.js` znajduje tempo i przewiduje następne uderzenie. Lively też potrafi przekazać dźwięk (`--audio`), ale w porcjach po 50 ms uśrednianych po dwie, więc spóźnienie widać.

Tytuł i wykonawcę na flagę (`wallpaper/js/core/herald.js`) podaje Lively (`--system-nowplaying`). Rybka czeka, aż słychać dźwięk, bo wstrzymany odtwarzacz oddaje miejsce następnemu, na przykład zatrzymanemu filmowi w przeglądarce. Na Macu dźwięk mierzy `SystemSound.swift` tymi samymi filtrami, a `SongWatcher.swift` odbiera to, co ogłaszają Muzyka i Spotify. Podgląd w przeglądarce: `ProcessPond.app.aquarium.announce('Tytuł', 'Wykonawca')` w konsoli.

## Wydajność

Tapeta działa cały dzień, więc:

- rysuje co najwyżej 30 klatek na sekundę (ustawienie 10–60) i między klatkami śpi na timerze, zamiast budzić się przy każdym odświeżeniu ekranu;
- **zatrzymuje się całkowicie**, gdy karta jest ukryta (`visibilitychange`) albo gdy Lively wstrzymuje tapetę (`--pause-event`, np. przy grze na pełnym ekranie). Staje wtedy pętla i timery danych;
- tło i warstwy terenu są rysowane raz, przy zmianie rozmiaru lub światła (rano i wieczorem co 10 minut);
- grafiki SVG są rasteryzowane raz dla danego rozmiaru i trzymane w pamięci podręcznej;
- bąbelki i cząsteczki korzystają ze stałych pul, bez alokacji w każdej klatce;
- trafienie myszą liczone jest tylko przy ruchu myszy;
- dla ekranów 4K jest opcja 75% lub 50% rozdzielczości.

Typowy koszt klatki to poniżej 1 ms przy 1920×1080.

## Grafika (Kenney Fish Pack)

Paczka leży w `assets/kenney_fish-pack/`. Tapeta używa jej plików SVG (ostre w każdym rozmiarze), skopiowanych do `wallpaper/assets/kenney/` razem z `manifest.js`, który podaje widoczne granice każdej grafiki i listę gatunków.
Kształty: pięć ryb i rozdymka dla aplikacji, duża ryba i węgorz złożony z dwóch kafelków dla gier. Kształt wybiera się po nazwie procesu, a **kolor zależy od rodzaju procesu** (odcień z zakresu danego rodzaju). Dno jest złożone z kafelków paczki ułożonych wzdłuż falistego profilu terenu. Kształt terenu (`GROUND`), rafę (`REEF`) i pozostałe rośliny (`PLANTS`) zmienisz na początku `js/core/environment.js`. Tapeta przebarwia grafiki w locie, zachowując ich światło i cień (do tego `manifest.js` podaje średnią jasność każdej grafiki).

Jeśli zmienisz listę gatunków lub grafik w `tools/kenney-import.mjs`, uruchom ponownie:

```powershell
node tools/kenney-import.mjs
```
