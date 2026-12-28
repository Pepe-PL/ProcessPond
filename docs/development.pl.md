# Dla programistów

[🇬🇧 English](development.md) · [Wróć do README](../README.pl.md)

## Budowanie

```powershell
powershell -ExecutionPolicy Bypass -File tools\build.ps1
```

W folderze `dist` powstaną trzy pliki:

| Plik | Co to jest | Z czego powstaje |
|---|---|---|
| `ProcessPond.exe` | aplikacja | `app/src`, wspólna część `helper/src` oraz strony z `wallpaper` i `app/page` spakowane w środku |
| `ProcessPondHelper.exe` | pomocnik do Lively | `helper/src` |
| `ProcessPond-Lively.zip` | tapeta do Lively | `wallpaper` |

Dopisz `app`, `helper` lub `lively`, żeby zbudować tylko część. Potrzebny jest kompilator C# wbudowany w Windows (dlatego kod jest w C# 5), a za pierwszym razem także internet: `tools/get-webview2.ps1` pobiera z nuget.org jedną stałą wersję biblioteki WebView2 do `app/lib` i sprawdza jej SHA-256. Przed budowaniem zamknij programy, bo działający plik jest zablokowany.

Po zmianach w tapecie zaimportuj nową paczkę do Lively, bo Lively trzyma własną kopię.

Na Macu:

```bash
tools/build-macos.sh
```

W folderze `dist` powstaną `ProcessPond.app` (Apple silicon i Intel) i `ProcessPond-macOS.zip`. Wystarczą narzędzia wiersza poleceń Xcode. Do testów potrzebny jest cały Xcode: `swift test --package-path macos`.

## Nowe wydanie

1. `node tools/version.mjs 1.4.0` wpisuje nową wersję do wszystkich plików. Zrób commit i wypchnij go do `main`.
2. Na GitHubie wybierz **Actions → Release → Run workflow**. GitHub zbuduje trzy pliki na Windowsa na swoich komputerach ([build.yml](../.github/workflows/build.yml)) i włoży je do szkicu wydania. Widzi go tylko zespół projektu.
3. Na Macu uruchom `tools/build-macos.sh` z tym samym kodem, wypróbuj aplikację i dodaj do szkicu `dist/ProcessPond-macOS.zip`. Nie zmieniaj nazwy pliku, bo prowadzi do niego link w README.
4. Otwórz szkic w **Releases**, pobierz pliki na Windowsa i wypróbuj.
5. Napisz, co nowego, i wybierz **Publish release**. Po kilku minutach te same pliki są na [itch.io](https://pepe-pl.itch.io/processpond) ([itch.yml](../.github/workflows/itch.yml)).

Trzeba coś poprawić? Wypchnij zmianę i przed publikacją uruchom **Release** jeszcze raz: pliki na Windowsa w szkicu się podmienią, a Twój tekst i plik na Maca zostaną. Wysyłanie na itch.io wymaga sekretu `BUTLER_API_KEY` w ustawieniach repozytorium. Jeśli się nie uda, uruchom ręcznie **Actions → itch.io** i podaj nazwę wydania.

Kto może to robić: [zasady podpisywania](code-signing.md) (po angielsku).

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
| `?christmas=on` | świąteczny wystrój: `on`, `off` lub `auto` (w sezonie) |
| `?hats=off` | bez czapek i poroży w świątecznym wystroju |
| `?labels=off` | bez podpisów na największych rybach |
| `?sign=day` | co pokazuje tablica na dnie: `auto`, `left`, `day`, `load`, `text` albo `off` |
| `?look=two` | wygląd tablicy: `one`, `two` albo `hanging` |
| `?date=2026-12-31T23:58` | data i godzina, którą tablica uznaje za bieżącą |
| `?lang=de` | język, jeden z plików w `wallpaper/lang` (domyślnie z przeglądarki) |

Przy dwukliku dopisz parametry ręcznie w pasku adresu, np. `…/wallpaper/index.html?fps=15`.
Możesz też uruchomić lokalny serwer (Node 18+, bez zależności):

```powershell
node tools/serve.mjs
```

Potem wejdź na <http://127.0.0.1:8787/wallpaper/index.html>.

## Struktura

```
wallpaper/                 strona z akwarium, wspólna (ten folder idzie do Lively)
  index.html, LivelyInfo.json, LivelyProperties.json, css/
  assets/kenney/           grafiki SVG z paczki Kenney + manifest.js (generowane)
  thumbnail.jpg, preview.gif  obrazki dla biblioteki Lively
  js/core/                 logika akwarium – bez Lively i bez źródła danych (motywy i pory dnia: mood.js)
  js/data/                 źródła danych (ws-source: pomocnik, fake-source: zmyślone)
  lang/                    tłumaczenia, jeden plik na język
  js/platform/lively.js    adapter Lively (ustawienia, pauza, CPU, GPU, utwór)
  js/platform/app.js       adapter aplikacji na Windowsa (wiadomości z app/src)
  js/platform/toolbar.js   przyciski w oknie, wspólne dla aplikacji na Windowsa i Maca
  js/platform/webgl.js     rysowanie przez kartę graficzną (tylko na Macu)
  js/platform/macos.js     adapter aplikacji na Maca (gdzie indziej nic nie robi)
  js/main.js               łączy wszystko
app/src/                   aplikacja (C#): okno, tapeta, ikona przy zegarze, ustawienia, utwory, GPU
app/page/                  okno ustawień
app/lib/                   biblioteka WebView2 (pobierana, poza repozytorium)
helper/src/                zbieranie danych (C#), wspólne; Server.cs i Program.cs to pomocnik do Lively
macos/                     aplikacja na Maca (Swift)
tools/build.ps1            buduje trzy pliki w dist/
tools/get-webview2.ps1     pobiera bibliotekę WebView2
tools/build-macos.sh       buduje dist/ProcessPond.app i dist/ProcessPond-macOS.zip
tools/kenney-import.mjs    kopiuje grafiki z paczki i liczy ich granice
tools/serve.mjs            lokalny serwer do podglądu (opcjonalny)
docs/                      dokumentacja, logo i zrzuty ekranu
assets/kenney_fish-pack/   oryginalna paczka Kenney (CC0)
```

Kod to zwykłe skrypty `<script>` z przestrzenią nazw `window.ProcessPond`, bez modułów ES i bez `fetch` lokalnych plików. Dzięki temu strona działa z `file://`, czyli w Lively i po dwukliku.

## Kontrakt danych

Każde źródło (fake, WebSocket, aplikacja) ma `start(onSnapshot)` i `stop()` oraz wysyła **pełną** listę:

```json
{ "time": 1734200000000, "cpu": 0.23,
  "processes": [ { "pid": 1234, "name": "chrome.exe", "ramMB": 512.4, "kind": "app" } ] }
```

`kind` (`game` / `app` / `background` / `system`) jest opcjonalne. Pomocnik ustawia `background` dla procesów bez widocznego okna. Bez tego pola akwarium zgaduje rodzaj z nazwy (`js/core/species.js`).
Połączone procesy mają też `id` (stała tożsamość programu) i `count` (ile procesów); wtedy `pid` to proces główny. Opcjonalne są też `label` (nazwa dla ludzi), `cpu` (0–1) i `hung` (nie odpowiada) oraz, dla całego komputera, `mem` (0–1) i `net` (pobieranie w bajtach na sekundę). Akwarium porównuje listy po `id`, a gdy go nie ma, po `pid`. Ta sama aplikacja (np. `chrome.exe`) jest zawsze tym samym gatunkiem ryby.

## Aplikacja

Kod jest w `app/src`. Aplikacja pokazuje `wallpaper/index.html?host=app` w WebView2 i rozmawia ze stroną wiadomościami, opisanymi na początku `wallpaper/js/platform/app.js`. Nie ma serwera ani otwartego portu. Strony są podawane z pamięci, a innego adresu nie da się otworzyć (`Browser.cs`).

- **`App.cs`** łączy wszystko: akwarium, okno lub tapetę, dane, ustawienia i ikonę przy zegarze. Przełączanie między oknem a tapetą przenosi tę samą stronę, więc ryby pływają dalej.
- **`Desktop.cs`** wstawia okno za ikony pulpitu. Windows nie ma na to oficjalnego sposobu; oba znane układy (Windows 11 24H2 i nowsze oraz starsze) są tam opisane. Gdy się nie uda, akwarium zostaje w oknie. Przy połączonych monitorach to jedno okno na wszystkich.
- **Pauza:** tapeta staje, gdy okno zasłania cały monitor, gdy komputer jest zablokowany albo z menu. Zminimalizowane okno też staje.
- **`Feed.cs`** zbiera dane tymi samymi klasami co pomocnik. **`Songs.cs`** czyta utwór ze sterowania multimediami Windows, a **`Gpu.cs`** obciążenie karty graficznej.
- **Ustawienia** opisuje `wallpaper/LivelyProperties.json`, wspólnie dla Lively i aplikacji: nowa opcja sama pojawia się w oknie ustawień (`app/page`). Jej tekst dopisz też do `wallpaper/lang/en.js`. Wartości są w `%LOCALAPPDATA%\ProcessPond\settings.json`.
- **Języki:** każdy to jeden plik w `wallpaper/lang`, z którego korzystają strona (`wallpaper/js/lang.js`), aplikacja i pomocnik (`Language` w `helper/src/Common.cs`). W kodzie tekst jest po angielsku, `T("…")` lub `t('…')`, a brakujące tłumaczenie pokazuje się po angielsku. `node tools/check-languages.mjs` znajduje błędy, a GitHub uruchamia to przy każdym pull requeście. Jak dodać język: [CONTRIBUTING.md](../CONTRIBUTING.md) (po angielsku).
- **Opcje do testów:** `--data FOLDER` trzyma ustawienia gdzie indziej, `--lang de` ustawia język (pomocnik też to ma). Narzędzia programistyczne: ustaw zmienną środowiskową `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333` i wejdź na `edge://inspect`.

## Pomocnik (do Lively)

Kod jest w `helper/src`.

- **Prywatność:** pomocnik nasłuchuje tylko na `127.0.0.1:17865` i przyjmuje tylko lokalne strony (Lively, plik z dysku, localhost). Strony internetowe dostają odmowę. Niczego nie zapisuje i nie wysyła do sieci. Tytuły okien przekazuje tapecie tylko dla gier (oraz utwór i album z foobar2000, zobacz Muzyka), bo w innych programach mogą zawierać nazwy dokumentów i stron.
- **Obciążenie:** lista co 2 s, ok. 0,4% jednego rdzenia i ok. 35 MB RAM. Gdy tapeta jest wstrzymana, pomocnik nie zbiera danych.
- **Gry** to programy z otwartym oknem, które leżą w folderze sklepu (Steam, Epic, GOG, Xbox, Riot, EA, Ubisoft) albo w folderze `Games` lub `Gry`, mają obok siebie pliki silnika gry (np. Unity, Unreal, Godot, GameMaker) lub sklepu (Epic, GOG, Xbox, Ubisoft), są na liście gier Windows (Game Bar) albo na liście nazw w `js/core/species.js`. Reguły są w `helper/src/Games.cs`. Jeśli jakiś program jest rozpoznany źle, wpisz jego nazwę z dymka (np. `Untitled.exe`) w ustawieniach (w Lively: **Customise**): „To też są gry” albo „To nie są gry”.

## Aplikacja na Maca

Kod jest w `macos/`. Jedna aplikacja zastępuje Lively i pomocnika, a pokazuje ten sam folder `wallpaper/`.

- `Sources/PondCore` odczytuje i porządkuje procesy oraz mierzy dźwięk. Nie ma okien, więc sprawdzają go testy z `Tests/`.
- `Sources/ProcessPond` to sama aplikacja: `Wallpaper.swift` wstawia stronę między obraz pulpitu a ikony na każdym ekranie albo do zwykłego okna (`PondWindow.swift`), a `Wallpapers.swift` decyduje, które tapety działają. Przełączanie między oknem a tapetą przenosi ten sam widok, więc ryby pływają dalej.
- `wallpaper/js/platform/macos.js` robi dla tej aplikacji to, co `app.js` dla wersji na Windowsa, ale bezpośrednimi wywołaniami, więc **żaden port nie jest otwarty**. Ustawienia, pauza i utwory idą przez te same funkcje, które wywołuje Lively. W Lively i w przeglądarce ten plik nic nie robi.
- Okno ustawień powstaje z `LivelyProperties.json`. Dopisane tam ustawienie pojawi się w obu systemach. Teksty samej aplikacji też są w `wallpaper/lang`: w kodzie tekst jest po angielsku, `T("…")` (`Language.swift`). Tylko pytania macOS o zgody są osobno, w `macos/Resources`.
- **Programy:** procesy są łączone według folderu `.app`. Wspólne procesy pomocnicze systemu, np. strony Safari, są doliczane do aplikacji, dla której pracują. Pamięć to wartość z Monitora aktywności; dla procesów innych użytkowników macOS podaje tylko rozmiar rezydentny, przez `ps`, co 10 s.
- **Gry** same się przedstawiają w `Info.plist` (kategoria App Store albo tryb gry), leżą w folderze sklepu albo mają w środku pliki silnika gry. Reguły są w `Games.swift`.
- **Rysowanie:** `wallpaper/js/platform/webgl.js` zastępuje canvas 2D i wysyła cały obraz do karty graficznej w kilku paczkach. W WebKit każde `drawImage()` to osobne zadanie, a klatka ma ich ok. tysiąca. Plik zna tylko te funkcje canvasa, których używa akwarium, więc nową trzeba dopisać także tam.
- **Pauza:** tapeta staje, gdy przez 3 s widać mniej niż 0,5% pulpitu. Kliknięcie pulpitu uruchamia ją od razu, zanim okna się rozsuną. Przy odsłoniętym pulpicie macOS podaje mylne położenie okien, więc ten stan rozpoznajemy po przezroczystym oknie, które WindowManager kładzie na każdym ekranie.
- **Kilka ekranów:** wybór jest w `Displays.swift`. macOS pokazuje okno tylko na jednym ekranie, więc połączone akwarium to jedna strona o szerokości wszystkich ekranów, a `macos.js` rysuje jej pozostałe części w widoku na każdym z nich. Kopiowanie gotowego obrazu trwało 30 razy dłużej.
- **Mysz:** kliknięcia trafiają na pulpit jak zwykle. Śledzone jest tylko położenie kursora, a to nie wymaga zgody.
- Dwie rzeczy korzystają z funkcji, których Apple nie dokumentuje, wyszukiwanych w trakcie działania: „nie odpowiada” oraz „dla kogo pracuje proces systemowy”. Jeśli przyszły macOS je usunie, znikną tylko te szczegóły.
- `ProcessPond.app/Contents/MacOS/ProcessPond --print` wypisuje jeden odczyt jako JSON, a `--lang de` ustawia język.
- WebKit nie ma filtrów canvas, więc `sprites.js` ma drugi sposób rozjaśniania ryb. Różni się od pierwszego najwyżej o 4 na 255.

## Muzyka

`helper/src/Audio.cs` 100 razy na sekundę mierzy głośność dźwięku. Aplikacja przekazuje ją wiadomością, a pomocnik osobnym połączeniem, `ws://127.0.0.1:17865/audio`:

```json
{ "type": "audio", "bass": 0.0731, "mid": 0.1205, "high": [0.0412, 0.0233, 0.0051] }
```

`bass` to dźwięki poniżej 150 Hz, `mid` to wszystko poniżej 2 kHz. Talerze są pominięte celowo: często grają między uderzeniami i mylą tempo. `high` to dźwięki powyżej basu: od 350 Hz do 1 kHz, od 1 do 3 kHz i powyżej 3 kHz. Nie wpływają na tempo. Każda nowa nuta trąca rośliny (`note()` w `environment.js`), ok. 20 ms po tym, jak ją słychać. Nuty przechodzące płynnie jedna w drugą, jak na skrzypcach, poznajemy po zmianie wysokości, i to tylko mniej więcej połowę.

Przy wyłączonej muzyce nic nie słucha. `wallpaper/js/core/beat.js` znajduje tempo i przewiduje następne uderzenie. Lively też potrafi przekazać dźwięk (`--audio`), ale w porcjach po 50 ms uśrednianych po dwie, więc spóźnienie widać.

Tytuł, wykonawcę, album i okładkę na flagę (`wallpaper/js/core/herald.js`) podaje Windows (`app/src/Songs.cs`), a w Lively samo Lively (`--system-nowplaying`). Rybka czeka, aż słychać dźwięk, bo wstrzymany odtwarzacz oddaje miejsce następnemu, na przykład zatrzymanemu filmowi w przeglądarce. Podgląd w przeglądarce: `ProcessPond.app.aquarium.announce({ title: 'Tytuł', artist: 'Wykonawca', album: 'Album' })` w konsoli.

foobar2000 nie podaje albumu. Przy włączonej muzyce jest czytany ze standardowego tytułu okna i dodawany do listy jako `"song": { "title": "…", "album": "…" }` (`Song` w `helper/src/Classifier.cs`).

Na Macu dźwięk mierzy `SystemSound.swift` tymi samymi filtrami, a `SongWatcher.swift` odbiera to, co ogłaszają Muzyka i Spotify. Okładki nie ogłaszają. Muzyka podaje ją na prośbę (Apple event), za zgodą użytkownika. Spotify ma tylko jej adres w internecie, a aplikacja nie łączy się z internetem.

## Wydajność

Tapeta działa cały dzień, więc:

- rysuje co najwyżej 30 klatek na sekundę (ustawienie 10–60) i między klatkami śpi na timerze, zamiast budzić się przy każdym odświeżeniu ekranu;
- **zatrzymuje się całkowicie**, gdy strona jest ukryta (`visibilitychange`) albo gdy wstrzymuje ją aplikacja lub Lively, np. przy grze na pełnym ekranie. Staje wtedy pętla i timery danych;
- tło i warstwy terenu są rysowane raz, przy zmianie rozmiaru lub światła (rano i wieczorem co 10 minut);
- grafiki SVG są rasteryzowane raz dla danego rozmiaru i trzymane w pamięci podręcznej;
- bąbelki i cząsteczki korzystają ze stałych pul, bez alokacji w każdej klatce;
- trafienie myszą liczone jest tylko przy ruchu myszy;
- podpisy na największych rybach (`js/core/labels.js`) są malowane tylko po zmianie tekstu;
- przy powiększeniu ekranu, np. 150%, obraz ma 1,5 raza więcej pikseli (najwyżej 2), więc zostaje ostry. Na ekranach 4K pracę zmniejsza opcja 75% lub 50% jakości.

Typowy koszt klatki to poniżej 1 ms przy 1920×1080.

## Grafika (Kenney Fish Pack)

Paczka leży w `assets/kenney_fish-pack/`. Tapeta używa jej plików SVG (ostre w każdym rozmiarze), skopiowanych do `wallpaper/assets/kenney/` razem z `manifest.js`, który podaje widoczne granice każdej grafiki i listę gatunków.
Kształty: pięć ryb i rozdymka dla aplikacji, duża ryba i węgorz złożony z dwóch kafelków dla gier. Kształt wybiera się po nazwie procesu, a **kolor zależy od rodzaju procesu** (odcień z zakresu danego rodzaju). Dno jest złożone z kafelków paczki ułożonych wzdłuż falistego profilu terenu. Kształt terenu (`GROUND`), rafę (`REEF`) i pozostałe rośliny (`PLANTS`) zmienisz na początku `js/core/environment.js`. Tapeta przebarwia grafiki w locie, zachowując ich światło i cień (do tego `manifest.js` podaje średnią jasność każdej grafiki).

Jeśli zmienisz listę gatunków lub grafik w `tools/kenney-import.mjs`, uruchom ponownie:

```powershell
node tools/kenney-import.mjs
```
