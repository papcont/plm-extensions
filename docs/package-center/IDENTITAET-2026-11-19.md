# Identität: Supplier Package Center (Phase 3)

Datum: 2026-11-19 · Quelle: Contelos-CI, ausgelesen mit `designlang` von www.contelos.de (ohne `--smart`, ohne KI-Dienst) und gemessen im Browser.
Vorgänger: `BESTANDSAUFNAHME-2026-11-19.md` (Phase 1 und 2).

## Was Contelos ausmacht (gemessen)

- **Typografie trägt die Marke:** große Überschriften in Artifakt Legend **Light (300)**, 40 px, eng gesetzt (−1,4 px ≈ −0,035 em), Farbe `#0E1116`. Fließtext Artifakt Element, Grau `#5A6270`.
- **Eine Firmenfarbe:** Blau `#004F9E` (76 Verwendungen, Aktionen, 8:1 auf Weiß).
- **Ein Signal:** Rot `#D00000` nur im Logo-Würfel.
- **Flächen:** Weiß (71 %), Hellgrau `#F0F1F3` (13 %), dunkles Nachtblau `#0D1724` für Hero und dunkle Flächen.
- **Flach und präzise:** Radien 2 bis 5 px, statt Schatten ein 1-px-Rahmen `#DFE3E8`.
- **Daten in Mono:** IBM Plex Mono für Termine und Meta-Angaben.

Nicht übernommen: die Versalien-Etiketten über Überschriften (Impeccable verbietet sie, unslopovich meldet sie) und die Fotografie (für ein Arbeitswerkzeug ohne Nutzen).

## Bildwelt

Ein Lieferpaket ist eine **Sendung mit Stationen**. Daraus:
- Die **Strecke** bleibt das eine auffällige Element, aber in der Contelos-Stimme: große Zahlen in Artifakt **Light**, eng gesetzt, statt halbfetter Standardzahlen.
- **Nummern, Termine und Zähler** in Tabellenziffern, damit Spalten ruhig stehen.
- **Rot nur für „jetzt handeln“**, sparsam wie der Würfel im Logo. Bernstein entfällt; es war der Kategorie-Standard und gehört nicht zur Marke.

## Tokens (app-lokal unter `#package-center-studio`, Light / Dark)

| Token | Light | Dark | Begründung |
|---|---|---|---|
| `--spc-ink` | `#0E1116` | `#E8ECF1` | Überschriftenfarbe der Website |
| `--spc-slate` (Text 2) | `#5A6270` | `#A3ABB8` | Fließtextgrau der Website, 6,2:1 auf Weiß |
| `--spc-faint` (Labels) | `#686C73` | `#9BA0A7` | Neutral-600 aus der Contelos-Rampe, 5,3:1 auf Weiß |
| `--spc-line` | `#DFE3E8` | `#2A3340` | Rahmenfarbe statt Schatten |
| `--spc-canvas` | `#F0F1F3` | `#0D1724` | Hellgrau der Abschnitte / dunkles Nachtblau der Website |
| `--spc-paper` | `#FFFFFF` | `#141E2C` | Arbeitsfläche |
| `--spc-accent` | `#004F9E` | `#61A2F4` | Contelos-Blau (Auswahl, Hauptaktion); dunkel: Stufe 400 der Rampe |
| `--spc-accent-bg` | `#EBF1F8` | `rgba(97,162,244,0.14)` | 8 % Blau für Auswahl |
| `--spc-signal` | `#D00000` | `#FF6B6B` | Logo-Rot, nur für „jetzt handeln“ (5,7:1 auf Weiß) |
| `--spc-signal-bg` | `#FBEAEA` | `rgba(255,107,107,0.14)` | Hintergrund der Hinweise |
| Radius | 2 px Bedienelemente, 4 px Flächen | | Contelos 2–5 px statt bisher 8–10 px |
| Schatten | keine, 1-px-Rahmen | | Contelos „flat“ |

**Gefährliche Aktionen** (Status beenden, Stornieren) nutzen dasselbe Rot, aber als gefüllte Schaltfläche. Hinweise bleiben ein kleines Rot-Quadrat mit dunkler Schrift. So bedeutet Rot überall „hier musst du handeln“.

## Typografie

| Rolle | Schrift | Größe / Schnitt | Laufweite |
|---|---|---|---|
| Zahlen der Strecke | Artifakt Element Light | 28 px / 300 | −0,03 em |
| Titel in der Detailansicht | Artifakt Element Light | 22 px / 300 | −0,02 em |
| Abschnitte | Artifakt Element | 14 px / 600 | normal |
| Text, Tabellen | Artifakt Element | 13–14 px / 400 | normal |
| Nummern, Termine, Zähler | Artifakt Element, Tabellenziffern | wie Text | normal |

Das Framework lädt Artifakt Element in allen Schnitten (inkl. Light) über `fonts.autodesk.com`; es entsteht kein zusätzlicher Schriftdownload.
**Offen für Phase 5:** IBM Plex Mono für Nummern und Termine. Dafür müsste die Schrift (OFL-Lizenz) selbst eingebunden werden. Ohne sie tragen Tabellenziffern die Daten.

## Rahmen

- Framework-Header, Theme-Klassen (light, dark, black, fusion) und Panels bleiben.
- Alle Tokens wirken nur unter `#package-center-studio`.
- Ersetzt die Schiefer/Himmelblau/Bernstein-Werte aus dem ersten Umbau.

## Kontraste (nachgerechnet, WCAG)
Light: Text 2 auf Weiß 6,2 · Labels auf Weiß 5,3 / auf Hellgrau 4,7 · Blau auf Weiß 8,0 / auf Auswahl 7,1 · Rot auf Weiß 5,7 · Tinte auf Hinweis-Hintergrund 16,3.
Dark: Tinte 14,1 · Text 2 7,3 · Labels 6,4 · Blau 6,4 · Rot 6,1 (jeweils auf `#141E2C`). Alle Paare ≥ 4,5:1.

## Entscheidung 2: Variante (Philipp, 2026-11-19)

Kombination, im Prototyp als **D · Kombination** (`?variant=d`):
- **Navigation aus A:** Stationen mit großen Light-Zahlen oben als Filter, darunter die Liste mit Spalten (Nummer, Titel, Station mit Hinweis, Lieferant, Teile).
- **Paket aus B:** Frachtbrief mit Nummer und großem Titel, Von (Anfragender) → An (Lieferant mit Mail und Ort), Zeitleiste mit Soll/Ist-Terminen, Teileliste.
- **Aus C:** die Leiste „Jetzt zu tun“ (INSTRUCTIONS) mit Status ändern und Lieferant festlegen ganz oben im Paket.
- **Aufteilung:** mit offenem Paket wird die Liste schmal (Nummer, Titel, Station, Hinweis, „← Alle“), das Paket breit.

Prototyp: `public/javascripts/custom/supplier-package-center.js` und `public/stylesheets/custom/supplier-package-center.css` (nicht committen, nach Phase 5 löschen).

## Phase 5 und 6: Umsetzung und Prüfung (2026-11-19)

Umgesetzt in `views/apps/supplier-package-center.pug`, `public/javascripts/apps/supplier-package-center.js`, `public/stylesheets/apps/supplier-package-center.css`, `settings.js` (supplierPackageCenter). Prototyp-Dateien gelöscht.

Geprüft im Browser (contelosuxdemo, Light/Dark, 1440 und 1024 px, Konsole ohne Fehler):
- Workflow: 1 Handler (Bestätigung), „Cancel“ nur vorgeschlagen, Keep status fokussiert, nichts gesendet.
- Teil: Files (Dateien des Teils), Vorschau (Viewer), Export (BOM Export Studio eingebettet, zurück), Best supplier (000274, U-Halter 800 → Scoring, Apply-Vorschau, Button gesperrt bis Checkbox).
- Export all items (15 BOM-Ansichten), Package files, In Fusion Manage öffnen, Deep-Link `?package=`.
- Ohne Paket: Best supplier for an item → nur Titel und Scoring.
- Kontraste aller geprüften Texte 5,3–6,2:1.
- Korrigiert beim Prüfen: INSTRUCTIONS doppelt kodiert (Rohes HTML), `fieldsEx` von der Details-Registry verworfen, schmale Liste zu informationsarm (jetzt Lieferant · Teile · Typ).
- Nicht geprüft: Apply to package, Attach to Package und Statuswechsel bis zum Ende (schreiben nach Fusion Manage).
