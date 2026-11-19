# Bestandsaufnahme: Supplier Package Center

Datum: 2026-11-19 · Tenant / Testdaten: contelosuxdemo (Workspace 147, 256 Pakete) · Branch / Worktree: feature/package-center-redesign / wt-package-center
Skill: oberflaeche-gestalten, Phase 1

## Zweck
- **Eine Frage der Seite:** Welche Lieferpakete brauchen jetzt mich, und was ist der nächste Schritt?
- **Hauptaktionen:** Paket öffnen → Teile und Dateien prüfen → Lieferant festlegen (Intelligent Sourcing) → Status weiterschalten → BOM/Dateien exportieren.
- **Nutzer:** Einkauf (Lieferant, Termine), Engineering (Teile, Dateien), Anfragender (Requestor).
- **Modus:** Arbeitswerkzeug (Operate).

## Datenlage (geprüft an allen 256 Paketen)

| Feld / Quelle | gefüllt | Bedeutung | wo heute angezeigt |
|---|---|---|---|
| NUMBER, TITLE | 256 / 251 | Kennung, Titel | Liste, Kopf, Details |
| DESCRIPTOR | 256 | = Nummer + Typ + Titel | Tooltip, Details |
| TYPE / TEMPLATE | 132 / 132 | Typ kommt aus der Vorlage („RFQ (60 days)“, Frist steckt in der Vorlage) | Liste (Typ), Details (beide) |
| WORKFLOW_STATUS / STEP | 256 | Status, Reihenfolge Definition 1 → Submitted 2 → Confirmed 3 → Processing 5 → Shipped 7 → Received 8 → Completed 20 | Strecke, Liste, Kopf-Strecke, Details |
| PROGRESS | 256 | HTML-Balken mit Status, Duplikat von Status/Step | Details |
| **INSTRUCTIONS** | 256 | **Nächster Schritt je Status** (z. B. „Please confirm receipt …“), farbiges HTML vom Tenant | nur Details/Header, unauffällig |
| SUPPLIER (Firma) | **3** | Lieferantenfirma (Item-Link) | Fakten, Filter, Liste |
| **SUPPLIER_CONTACT_PERSON** + Mail/Adresse/Stadt | **88** | Lieferant als Person (Benutzer-Lookup), in diesem Tenant die eigentliche Zuordnung | nur Details/Contacts (zugeklappt) |
| REQUESTOR | 255 | Anfragender | nur Details |
| SUBMITTAL_DATE | 52 | Übergabe an Lieferanten | Fakten, Regel „waiting“ |
| DAYS_TO_NEXT_TARGET_DATE | 3 | berechnet, negativ = überfällig | Fakten, Regel „overdue“ |
| TARGET/ACTUAL_DATE_1–3 | 2 / ≤17 | Soll/Ist: Bestätigung, Versand, Ankunft | Details/Schedule (zugeklappt) |
| COMPLETION_DATE, PROCESSING_TIME | 8 / 52 | Abschluss, Durchlaufzeit | Details |
| TOTAL_ITEMS_COUNTER | 92 | Anzahl Grid-Zeilen | Liste (Items), Fakten |
| NEW_ITEMS_COUNTER / MODIFIED | 72 / 0 | Zeilen mit Flag New/Modified | Details/Item Counters |
| Shared Items (Feld) | 17 | Teile des Pakets | Details-Header, Liste „Shared items“ |
| Grid (Line items) | 92 | Teile mit Flag, Datei, Version, Viewer, Termin | Panel „Line items“ |
| Attachments / Related Files | – | Paket-Dateien / Dateien der Teile | Anhänge-Panel |
| NOTES, REMARKS, DELIVERABLE_* | 120 / 132 / 120 | Notizen, Hinweis, Lieferumfang | Details (zugeklappt) |
| FTP_LINK, MODIFIED_ITEMS_COUNTER, TARGET_DATE_3 | 0 | ungenutzt | Details |

**Shared Items vs. Grid:** 17 Pakete haben Shared Items, davon **16 mit exakt denselben Teilen im Grid**; 1 Ausnahme (000012: 1 Shared Item, kein Grid). **76 Pakete haben nur Grid-Zeilen.** 163 haben keine Teile. → Das Grid ist die vollständige Teileliste.

## Redundanzliste

| Information | heute an diesen Stellen | Vorschlag: einziger Ort |
|---|---|---|
| Teile des Pakets | Feld „Shared Items“ (Header), Panel „Line items“, Liste „Shared items“, Kennzahl „Items“, Dateien der Teile als „Related Files“ (5×) | **eine Teileliste** aus dem Grid (Fallback Shared Items) mit Flag, Datei und Aktionen je Zeile; Kennzahl nur als Zähler in der Überschrift |
| Status | Strecke oben, Liste, Kopf-Strecke, Details (Status, PROGRESS, STEP) | Strecke oben (Filter) + Kopf-Strecke (Position); PROGRESS/STEP nicht anzeigen |
| Nummer/Titel/Typ | Liste, Kopf, Details-Header, DESCRIPTOR | Liste + Kopf; im Details-Panel ausblenden |
| Lieferant | SUPPLIER (fast leer) in Fakten/Filter/Liste, Kontaktperson nur in „Contacts“ | **ein Lieferant-Feld = Firma, sonst Kontaktperson** (mit Mail) in Fakten, Liste, Filter |
| Termine | Submitted in Fakten, Target/Actual in „Schedule“, DAYS_TO_NEXT_TARGET in Fakten | Fakten: nächster Termin; Schedule nur bei gefüllten Werten |
| Nächster Schritt | INSTRUCTIONS im Header | als Hinweis direkt neben der Status-Aktion |
| Intelligent Sourcing | linke Spalte (Item ohne Paket), Detail-Picker (alle Items), Button je Shared Item | **im Paket: „Best supplier“ je Teilzeile + Apply**; links bleibt das Erkunden ohne Paket |
| Export | Export je Shared Item, „Export all shared items“ | Export je Teilzeile + „alle Teile exportieren“ auf Basis der Teileliste |

## Gefahrenliste

| Aktion | was sie auslöst | Sicherung heute | Sicherung geplant |
|---|---|---|---|
| Statuswechsel | `/plm/transition` | Bestätigungszeile (Commit a66c6291), Framework-Handler entdoppelt (unkommittiert) | bleibt, INSTRUCTIONS als Klartext daneben |
| New Package | `insertCreate` (neues Item) | Framework-Dialog | bleibt |
| Apply to package | `/plm/edit`: SUPPLIER + NOTES | Vorschau + Checkbox | bleibt; Hinweis, wenn schon eine Kontaktperson gesetzt ist |
| Attach to Package | Excel-Upload als Anhang | keine Rückfrage | Bestätigung mit Dateiname |
| Export Excel / ZIP | nur lesen, Download | – | – |

## Fehler aus dem bisherigen Umbau (zu korrigieren)
- Regel **„no supplier“ ist ein Fehlalarm**: alle 31 so markierten Pakete haben eine Kontaktperson als Lieferanten.
- **76 Pakete ohne Export**: Export hängt nur an Shared Items, die Grid-Teile haben keinen Export-Weg.
- Panel „Line items“ wurde zusätzlich eingebaut statt die Listen zusammenzuführen.

## Verknüpfungsliste (Prüfliste für Phase 6)

**Ausgehend**

| Element | Ziel | geprüft am |
|---|---|---|
| Details-Panel „open“ | Paket in Fusion Manage (neuer Tab) | 2026-11-18 |
| Teil-Titel | Viewer-Vorschau (`insertViewer`) | 2026-11-18 |
| Export je Teil | `/bom-export-attachment-studio?link=…&embedded=true` (eingebettet, „Back to package“) | 2026-11-18 |
| Sourcing je Teil / Detail / links | `/intelligent-sourcing?item=…&embedded=compact` (3 Stellen) | 2026-11-18 |
| Apply to package | `/plm/edit` | nur bis Vorschau |
| Export all: Excel, ZIP, Attach | `/plm/excel-export`, `/plm/upload/…` | – |
| Dateien | Download (`window.open`) | 2026-11-18 |
| Grid-Item-Links | Item in Fusion Manage (Framework) | – |
| Change Status | `/plm/transition` | nur bis Bestätigung |
| New Package | `insertCreate` | – |

**Eingehend**

| Quelle (Datei:Zeile) | Art | geprüft am |
|---|---|---|
| `public/javascripts/apps/intelligent-sourcing.js:66` | Link zurück zum Package Center | – |
| `public/javascripts/apps/intelligent-sourcing.js:90` | Deep-Link `?package=<dmsId>` | 2026-11-18 |
| `intelligent-sourcing.js:139` → `supplier-package-center.js` `onSourcingMessage` | `postMessage` (Analyse → Apply) | Code unverändert |
| `settings.js` Start-Menü (`url: '/supplier-package-center'`) | Menü | – |
| `views/docs/app-contelos-extensions.pug:28–35` | Docs-Kachel | – |
| `routes/landing.js:129` | Route | 2026-11-18 |
| Chrome-Erweiterung | keine Verknüpfung | 2026-11-18 |

## Ist-Zustand im Browser (1440 px, Paket 000148)
- Detailansicht 2406 px hoch (knapp 3 Bildschirmhöhen), dieselben 4 Teile in Header-Feld, Line items, Shared items, Fakten („4 lines + 4 shared“) und als Dateien unter Related Files.
- Langer Teiletitel schiebt den Export-Button in eine eigene Zeile.
- Nächster Schritt (INSTRUCTIONS) steht rot im Header zwischen anderen Feldern.
- Sourcing in der Detailansicht bietet alle Items des Workspaces an, nicht die Teile des Pakets.

## Entscheidungen Phase 2 (Philipp, 2026-11-19)
- **Lieferant:** Firma (SUPPLIER), sonst Kontaktperson mit Mail. Regel „ohne Lieferant“ nur, wenn beides fehlt.
- **Teile:** eine Teileliste aus dem Grid (Fallback Shared Items), Vorschau · Export · Best supplier je Zeile, Dateien des Teils je Zeile aufklappbar.
- **Startansicht:** alle Pakete wie bisher, markierte oben, Definition bleibt Teil der Strecke.
- **Ablauf freigegeben:** Kopf mit nächstem Schritt → Strecke → Fakten → Teileliste → Lieferant festlegen je Teil → Paket-Dateien → weitere Felder ohne Doppelungen. Weiter mit Phase 3 (Identität).

## Entscheidungen nach der Critique (Philipp, 2026-11-19)
- **Aufteilung:** Arbeitsbereich wie im Original in drei Bereiche (Filter | Pakete | geöffnetes Paket), Liste zweizeilig statt Tabellenraster.
- **Umgesetzt:** Fehlerwege für Laden, Excel-, ZIP-Export und Attach (Meldung mit „Try again“); Attach mit Bestätigungsleiste statt `confirm()`; PLM-Daten im Sourcing-Hinweis und in den Auswahllisten escaped.
- **Umgesetzt:** Rot je Lieferant zählt nur Lieferantenverzug (überfällig, wartend), daneben die längste Wartezeit, Lieferanten danach sortiert; Klick filtert auf „Late on supplier side“.
- **Umgesetzt:** Fälligkeit = Einreichdatum + Frist aus dem Vorlagennamen („RFQ (30 days)“), nur solange der Lieferant reagieren muss (Submitted); Zieldatum hat Vorrang. Mit laufender Frist kein „waiting“. Stand 19.11.: 6 Pakete bekommen so eine Frist (alle überfällig), „Order“ und „Data Request“ haben keine Frist im Namen. Die Vorlagen (WS 175) tragen die Fristen auch als DELIVERABLE_n_OFFSET – Umstieg darauf, falls ein Kunde den Namen ohne Frist führt.
