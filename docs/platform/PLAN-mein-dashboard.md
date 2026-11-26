# Plan: „Mein Dashboard“ – Startseite aus eigenen Bausteinen

Stand 26.11.2026. Status: Stufen 1 bis 5 gebaut (Commits eb562d3b, 3d2adba0, b4c506d4, 26cf8a73, dd4e1e9d). Offen: Abschnitt „Schwerpunkte“ in About me (Entscheidung 4), Ziehen zum Verschieben.

Entschieden am 26.11.2026: Teamquelle People (TEAM), sonst erste passende Gruppe laut Liste je Mandant; Team-Vorlagen pflegen Teamleitung (TEAM_LEADER) und Admins; das eigene Layout gewinnt, „Zurücksetzen“ führt zur Team-Vorlage. Bausteine in Stufe 3: Ansicht, Bericht/Diagramm, Notiz, Kennzahl (Breiten Viertel/Halb/Ganz). Bezug: `PLAN-gedaechtnis.md` (About me, Teams), `PLAN-vorbefuellen.md`.

## 1. Ziel

Jeder Nutzer stellt sich seine leere Startseite (`/home` ohne geöffnetes Item) selbst zusammen: die Listen, Diagramme und Erweiterungen, die er in seiner Abteilung oft braucht. Teams bekommen eine Vorlage, von der jeder ausgeht. Harmonia kann eine Startseite vorschlagen, übernommen wird per Klick.

Nicht Ziel: ein freier Seitenbaukasten mit beliebigem HTML oder eigene Berichte bauen. Bausteine kommen aus einem festen Katalog.

## 2. Heute

- Startseite fest: Kopf mit Briefing, Kennzahlen, „Dringend für dich“, „Geändert seit deinem letzten Besuch“, „Zuletzt angesehen“, „Erweiterungen“ (Chips, eine Gruppe offen).
- Passt sich der Fensterhöhe an und kommt ohne Scrollen aus (nur „Erweiterungen“ scrollt).
- Das Framework hat die passenden Panels schon: `insertMOW`, `insertRecentItems`, `insertBookmarks`, `insertWorkspaceViews`, `insertResults` (feste Abfrage), `insertWorkspaceSearch`, `insertNewTasks`, Berichte über `insertReport` (`contents/analytics.js`, `/plm/reports`, `/plm/report`), die App `/dashboard` (Prozess-Dashboards je Arbeitsbereich).

## 3. Bausteine (Katalog)

Jeder Baustein hat eine feste Größe (S = ein Feld, M = zwei, L = volle Breite) und wenige Einstellungen. Alles liest mit den Rechten des Nutzers.

| Baustein | Quelle | Einstellungen | Größe |
|---|---|---|---|
| Briefing (Kennzahlen, Dringend, Geändert) | `/shell/briefing` (gibt es) | – | L |
| Meine Aufgaben | `insertMOW` | Filter Arbeitsbereich, Anzahl | M |
| Zuletzt angesehen | `/plm/recent` | Anzahl | L |
| Lesezeichen | `insertBookmarks` | – | M |
| Ansicht eines Arbeitsbereichs | `insertWorkspaceViews` / gespeicherte FM-Ansicht | Arbeitsbereich, Ansicht | M/L |
| Feste Abfrage | `insertResults` | Arbeitsbereich, Filter (z. B. Status, Owner = ich, Team) | M/L |
| Bericht/Diagramm aus FM | `insertReport` | Bericht (Liste aus `/plm/reports`) | M |
| Kennzahl | Zählung einer Abfrage | Abfrage, Grenzwert für Rot | S |
| Erweiterung | Kachel aus dem Startmenü | App | S |
| Erweiterungen (alle) | wie heute | – | L |
| Notiz | Text des Nutzers (nur für ihn) | Text | S |

Neue Bausteine kommen in eine Liste `HOME_BLOCKS` (Schlüssel, Titel, Größe, Einstellungsfelder, Render-Funktion), nicht als Sonderfälle in die Seite.

## 4. Startseiten-Editor

- Knopf „Startseite anpassen“ im Kopf der Startseite (neben „Aktualisieren“).
- Bearbeitungsmodus: Raster mit 2 bzw. 3 Spalten (je nach Breite); Bausteine hinzufügen (Katalog als Liste mit Suche), verschieben (Ziehen und Tastatur: Pfeiltasten), Größe wählen, Einstellungen, entfernen.
- „Fertig“ speichert, „Abbrechen“ verwirft, „Auf Vorlage zurücksetzen“.
- Passt nicht alles ins Fenster: die Seite scrollt; Bausteine mit Listen begrenzen sich selbst auf die Höhe ihrer Zeile.
- Barrierefrei: alle Aktionen per Tastatur, Ankündigung beim Verschieben (aria-live).

## 5. Ablage

| Was | Wo | Warum |
|---|---|---|
| Eigenes Layout | Contelos-Server je Mandant und Nutzer: `data/<mandant>/home-layouts/<Hash Nutzer-ID>.json` | Oberflächen-Einstellung, nicht vertraulich, braucht keine FM-Felder; gleiche Bindung an die Anmeldung wie das Gedächtnis |
| Team-Vorlage | ebenso, `data/<mandant>/home-layouts/teams/<Team-ID>.json`; gepflegt von Teamleitung bzw. Key User | Vorlage, nicht persönlich |
| Mandanten-Standard | `settings/<mandant>.js` (`applications.home.layout`) | wie andere Voreinstellungen |
| Interessen (für Vorschläge) | „About me“ in People, eigener Abschnitt „Schwerpunkte“ (z. B. „Freigaben Werk A, Lieferanten X“) | öffentlich im Mandanten, beruflich; nur Text, kein Layout |

Nicht in „About me“: das Layout selbst. People ist für alle sichtbar und kein guter Speicher für Oberflächen-Einstellungen; ein Layout ist auch kein Personendatum.

Reihenfolge beim Laden: eigenes Layout → Team-Vorlage → Mandanten-Standard → heutige feste Startseite.

## 6. Harmonia

- „Richte mir eine Startseite für den Einkauf ein“: Harmonia schlägt mit `propose_layout` eine Liste von Bausteinen mit Einstellungen vor (aus Rolle, Team, Schwerpunkten in About me, Gedächtnis wenn eingeschaltet, und den freigeschalteten Erweiterungen). Karte mit Vorschau; „Übernehmen“ öffnet den Editor mit dem Vorschlag, „Fertig“ speichert.
- Harmonia speichert nie selbst und schlägt nur Bausteine aus dem Katalog vor.
- Auf der Startseite kennt Harmonia die sichtbaren Bausteine (wie heute das Briefing) und kann dazu Fragen beantworten.

## 7. Datenschutz

- Layouts enthalten keine PLM-Daten, nur Bausteine und Einstellungen; die Daten lädt jeder Baustein beim Anzeigen mit den Rechten des Nutzers.
- Team-Vorlagen dürfen keine Abfragen auf einzelne Personen enthalten (z. B. „Aufgaben von Max“); Abfragen auf „ich“ oder „mein Team“ sind erlaubt.
- Keine Auswertung, wer welche Bausteine nutzt.

## 8. Stufen

| Stufe | Inhalt |
|---|---|
| 1 | Bausteine-Liste `HOME_BLOCKS` aus den heutigen Abschnitten; Layout aus Mandanten-Standard; heutige Seite unverändert als Standard |
| 2 | Editor (hinzufügen, verschieben, entfernen, Größe), eigenes Layout speichern, zurücksetzen |
| 3 | Neue Bausteine: Ansicht eines Arbeitsbereichs, feste Abfrage, Bericht/Diagramm, Kennzahl, Notiz |
| 4 | Team-Vorlagen (hängt an der Teamquelle aus `PLAN-gedaechtnis.md`, Entscheidung 1) |
| 5 | Harmonia schlägt Startseiten vor (`propose_layout`), Abschnitt „Schwerpunkte“ in About me |

## 9. Prüfungen

- Tests: Layout validieren (nur bekannte Bausteine, Einstellungen je Baustein geprüft, höchstens 20 Bausteine); Ladereihenfolge eigenes → Team → Mandant → fest.
- Live: Editor in 1240×760 und 1920×950, Tastaturbedienung, hell/dunkel, DE/EN; Konsistenzmessung der Bausteinköpfe (`oberflaeche-gestalten`).
- Design: Varianten für den Editor vorab als Entwürfe (Skill `oberflaeche-gestalten`, Phase 4).

## 10. Offene Entscheidungen

1. Bausteine für Stufe 3: welche zuerst (Vorschlag: Ansicht eines Arbeitsbereichs und Bericht/Diagramm)?
2. Wer pflegt Team-Vorlagen: Teamleitung, Key User oder beide?
3. Darf ein Nutzer die Team-Vorlage ändern (Kopie) oder nur ergänzen?
4. Abschnitt „Schwerpunkte“ in About me: neues Feld in People (z. B. FOCUS_AREAS, Absatz) anlegen?
5. Sollen Startseiten auch für Kunden-Mandanten (Feige, VisiConsult) gleich funktionieren oder bleiben sie dort fest?
