# Architektur

TypeScript und Vite mit **PixiJS 8** für WebGL. Die Spielwelt entsteht prozedural. Das Hauptmenü verwendet
eine SVG-Karte mit lokalen Kenney-Symbolen und benötigt keinen Spielrenderer. Vite bündelt beide Schriften lokal.

```
src/
  data/defs.ts         Spieldaten: Ressourcen, Gebäude, Einheiten, Kosten, Bauzeiten, Raten, Regeln, Ausbaustufen
  data/ages.ts         Zeitalter (Aufstieg, Voraussetzungen) und Forschungen samt Wirkung
  sim/                 Simulation (DOM-frei, auch in Node testbar)
    map.ts             Kartenkatalog (6 Karten) und Generator: geografische Maler je Karte (Länge/Breite →
                       Kachel, maßstabstreu in die Raute eingepasst), dann gemeinsame Pipeline: Ufer, Lehm, Wald,
                       Wege (A*), Knicks/Gräben, Deiche/Wall mit Toren, Fischteiche, Fairnessausgleich (BFS-Wege
                       zu Markt/Fundstelle, Holz, Acker, Lehm)
    world.ts           maßgebliche Welt: Befehlsprüfung, Wirtschaft/Produktionsketten, Einheiten, Kampf, Sieg, Speichern
    path.ts, heap.ts   A* auf dem Raster (8 Richtungen, kein Eckenschneiden, Geländekosten, Glättung)
    rules.ts           gemeinsame Regeln: Bauplatzprüfung (auch für die Vorschau), Sichtberechnung mit Knick-Sichtsperre
    snapshot.ts        je Empfänger gefilterte Zustände (Kriegsnebel), Deltas und Vollzustände
    rng.ts, types.ts
  ai/ai.ts             KI – nutzt ausschließlich normale Spielerbefehle
  net/                 Netzwerk
    rooms.ts           Spielcode-Vermittlung im Browser: Raum eröffnen/beitreten, Angebote über den Server austauschen
    signal.ts          Einladungs-/Antwortcodes: versioniert, komprimiert, streng geprüft
    relay.ts           Relay-WebSocket mit Wiederverbinden; RoomLink: eine Verbindung, direkt oder über das Relay
    peer.ts            GameLink (Schnittstelle), RTCPeerConnection + DataChannel, ICE-Einstellungen, Zeitlimits, Fehlermeldungen
    protocol.ts        Nachrichtenformate, Validierung, Ratenbegrenzung
  game/
    client.ts          ClientState: Sicht eines Spielers, nur aus Snapshots gespeist (lokal wie im Netz)
    drivers.ts         LocalDriver (Einzelspiel), HostDriver (Simulation + bis zu drei Mitspieler), GuestDriver (nur Anzeige/Befehle)
    game.ts            Spielbildschirm: Eingabe, Kamera, Ereignisse, Dialoge, Spielschleife (requestAnimationFrame)
  render/
    view.ts            BaseRenderer: Kamera, Koordinaten, Picking, Effekte, Nebelbild
    pixi.ts            PixiRenderer (WebGL): Atlas, Chunks, Tiefensortierung, Nebel-Sprite, Stimmungseffekte
    renderer.ts        CanvasRenderer (Canvas 2D, Rückfallebene) und Minikarte
    factory.ts         Auswahl WebGL/Canvas
    era.ts             Gebäude der späteren Zeitalter und moderne Fassungen alter Gebäude
    terrainmask.ts     Nachbarschaftsmasken für Knicks, Deiche, Wall, Gräben und Tore
    ground.ts          Boden: 9 Bodenarten mit je 4 gemalten Varianten, weiche Übergangsmasken (Kanten/Ecken),
                       Brandung, Wellen, Wege, Gräben, Streudeko; Wassertiefe und großflächige Einfärbung je Kachel
    trees.ts           8 Baumarten (Buche, Eiche, Birke, Kiefer, Fichte, Weide, Obstbaum, Erle) in je 3 Wuchsformen;
                       Artwahl nach Standort (Ufer, Heide/Moor, Einzelbaum, Waldbestand)
    noise.ts           deterministisches Rauschen (hash3, vnoise, fbm) für Gelände, Bäume und Oberflächentexturen
    draw.ts, sprites.ts, props.ts, units.ts   prozedurale Sprites (Gebäude mit Hausvarianten, Requisiten, Figuren
                       mit Aussehensvarianten, Symbole)
    artstyles.ts, retro.ts   Grafikstile: „Gemalt“ (Standard, unbearbeitet), „Retro“ (Pixelraster, feste Palette,
                       Konturen) und „Cartoon“ (große Farbflächen) als Nachbearbeitung je Bildkategorie
  ui/                  HUD (Ressourcenleiste, Auswahlfenster, Befehlskarte, Tooltips), Menüs/Lobby, Lehrmeister, Texte
    skin.ts            Oberflächentexturen (Eichenholz, dunkles Rahmenholz, Pergament) als CSS-Variablen, Wappen des Hauptmenüs
    chart.ts           stilisierte Titelkarte der Schlei
    preview.ts         isometrische Vorschau mit demselben Seed wie die anschließende Einzelspielerpartie
  audio/sound.ts       WebAudio mit lokalen Ogg-Samples, synthetischem Rückfall und gespeicherter Lautstärke
  storage/save.ts      Einstellungen und Einzelspieler-Spielstand (localStorage)
server/
  server.mjs           Produktionsserver: liefert dist/ aus (gzip, Cache-Header), bindet rooms.mjs ein
  rooms.mjs            Relay (WebSocket, Paket ws) und Spielcode-Räume: Raum/Beitritt/Nachricht/Schließen per POST, Ereignisse per Server-Sent Events,
                       Grenzen gegen Missbrauch; auch im Vite-Entwicklungs- und Vorschauserver eingebunden (vite.config.ts)
```

Kartengröße: 128 × 128 Kacheln für zwei Spieler, 160 × 160 für drei oder vier (`mapSizeFor`). Die Kartenmaler sind in
Einheiten der ursprünglichen 96er-Karte entworfen und werden über `Painter.SC` skaliert; die Ausgleichsschritte danach
arbeiten in Kacheln. Bei vier Spielern wählt der Generator die Plätze 3 und 4 auf festem Land so, dass der kleinste
Abstand aller vier möglichst groß und der Abstand zur Mitte ähnlich ist; alle Fairnessschritte laufen über alle aktiven
Startplätze.

## Datenfluss

```
 Eingabe/KI/Gast ──Befehle──► World.queueCommand ──► World.step() (10 Hz, fester Takt)
                                                         │
                                         Snapshotter (je Spieler, nebelgefiltert)
                                                         │
                     lokal: direkt ─────────────────────►│◄───── Netz: JSON über DataChannel
                                                         ▼
                                                    ClientState ──► Renderer (rAF, interpoliert) + HUD
```

- **Feste Takte:** Ein Worker-Taktgeber (nicht gedrosselt in Hintergrund-Tabs) pumpt die Simulation mit 100 ms;
  die Darstellung läuft unabhängig per `requestAnimationFrame` und interpoliert Einheitenpositionen.
- **Ein Pfad für alle:** Auch im Einzelspiel bekommt die Darstellung nur gefilterte Snapshots; dadurch ist der
  Netzwerkpfad (Nebel, Deltas) ständig mitgetestet.
- **Leistung:** Sichtbereichsbegrenzung (Chunks, Bildschirmtest je Objekt), zwischengespeicherte Sprites/Atlanten,
  räumlicher Index (4×4-Kachelzellen) für Zielsuche und Abstoßung, A*-Puffer werden wiederverwendet.
- **Erweiterbarkeit auf 4 Spieler:** Welt, Snapshots, Lobby-Format und Karte (4 Startplätze) sind mehrspielerfähig;
  der Host bräuchte nur mehrere PeerLinks.

## Grafik

- **Alles prozedural:** Boden, Bäume, Gebäude, Figuren und Oberflächentexturen werden beim Start mit Canvas 2D gemalt
  (deterministisch über `noise.ts`, keine Bilddateien). Der gewählte Grafikstil (`artstyles.ts`) bearbeitet die fertigen
  Bilder je Kategorie nach (`terrain`, `overlay`, `building`, `unit`, `foliage`, `sprite`); „Gemalt“ gibt sie unverändert aus.
- **Boden in Schichten** (`ground.ts`): Jede Kachel erhält eine Bodenart (Wasser, Flachwasser, Watt, Sand, Moor, Lehm,
  Feld, Heide, Gras) samt Variante. Höherrangige Nachbarn legen weiche, ausgefranste Übergangsmasken (4 Kanten in zwei
  Formen, 4 Ecken) darüber; Wasser neben Land bekommt animierte Brandung. Eine multiplikative Einfärbung je Kachel
  (großräumiges Rauschen, trockene Flecken, geglättete Wassertiefe) bricht die Kachelwiederholung auf. Streudeko (Grasbüschel,
  Blumen, Steine, Schilf, Muscheln …) verschwindet, sobald ein Gebäude die Kachel belegt.
- **WebGL:** Die Bodenschichten liegen in einem Atlas und werden je 8×8-Chunk als Sprites aufgebaut; nur Chunks mit
  geänderten Feldern werden neu erzeugt. Wellen und Brandung wechseln nur Textur und Deckkraft. **Canvas 2D:** gleiche
  Schichten, je Kachel zwischengespeichert und bei Feldänderungen samt Nachbarn verworfen.
- **Abwechslung:** Wohnhäuser in drei Fassungen (Garten, Läden, Schornstein, Regentonne/Holzstapel, je Lage fest),
  Arbeiter in drei Aussehen (je Einheit fest), Baumarten nach Standort.
- **Stil Modern:** `tools/render_modern.py` (Blender 4.3, Cycles) rendert Gebäude, Bäume, Figuren sowie Böden und
  Wege orthografisch aus der Spielperspektive (1 Welteinheit = 1 Kachel = 128 × 64 px). Bodenkacheln bestehen aus
  periodischer Geometrie auf einem 3 × 3-Feld (Rauschen mit ganzzahliger Periode), sodass die auf die Raute
  beschnittenen Bilder nahtlos kacheln. `modern.ts` lädt die Bilder; `ground.ts` nimmt sie im Stil Modern statt der
  gemalten Böden und Wege und baut daraus wie gewohnt Übergangsmasken. Fehlt ein Bild, wird gemalt.
  Dieselben Modelle liegen als glTF in `public/models/` für eine spätere 3D-Darstellung.
- **Oberfläche:** `ui/skin.ts` erzeugt Holz- und Pergamenttexturen als Daten-URLs und setzt sie als CSS-Variablen
  (`--tex-wood`, `--tex-wood-dark`, `--tex-parch`); ohne Canvas bleibt die Oberfläche einfarbig bedienbar.
