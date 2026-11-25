# Plan: Harmonia – vom Assistenten zu Agentic PLM

Stand 25.11.2026 · Repo `wt-main`, Branch `feature/platform-shell` · Pilot-Mandant `contelosuxdemo`
Vorgänger: `PLAN-platform.md` (Plattform, Shell, `/home`, Assistent-Port), Review-Log `PLAN-REVIEW-LOG.md`.

## 1. Ziel

Harmonia (bisher „PLM-Assistent“, Seitenleiste auf `/home`) wird schrittweise zu einem Agenten, der PLM-Arbeit vorbereitet und am Ende an Workflows teilnimmt. In diesem Plan wird **Stufe 1 und 2 gebaut**, Stufen 3–5 werden beschrieben, damit die Architektur sie trägt.

| Stufe | Inhalt | Status |
|---|---|---|
| 0 | Chat mit Lesewerkzeugen, Datenqualitätsregeln, Feldvorschläge (Vorschlag + Klick) | vorhanden |
| **1** | **Harmonia-Arbeitsbereich**: Prompt, Skills, Wissen je Mandant, Item-Gedächtnis; **Kontext** aus mehreren Items | **bauen** |
| **2** | **Dateien und Anlegen**: Fotos, PDF, Word, Excel hochladen und auswerten; Feldvorschläge mit Quelle; Datei an Item anhängen; **Problem Report (und andere Prozesse) anlegen** per Werkzeug-Aufruf + Klick; gemeinsamer Server-Endpunkt mit Shell „Starten …“ | **bauen** |
| 3 | Hinweise im Kontext (beim Öffnen eines Items, ohne Frage) | beschrieben |
| 4 | Ereignisgesteuert: neue Prozesse / Statuswechsel lösen Skills aus, Ergebnis als Vorschlag | beschrieben |
| 5 | Workflow-Teilnahme: Skill je Workflow-Zustand, Bewertung als Vorschlag, Mensch schaltet | beschrieben |

## 2. Entscheidungen des Nutzers (25.11.2026)

- E1 Aufgaben zuerst: Problem Report bewerten, Change-Auswirkung, Datenqualität; dazu Dokument/Foto auswerten und Prozess anlegen.
- E2 Skills pflegt Contelos im Repo (Markdown, versioniert, getestet); Kunden-Skills später wie Settings je Mandant.
- E3 Wissen je Mandant aus Fusion Manage erzeugt plus Handpflege.
- E4 **Harmonia schreibt nie selbst.** Jede Änderung in Fusion Manage (Feld, Anlage, Anhang, Verknüpfung) ist ein Vorschlag, den ein Mensch per Klick ausführt – mit dessen Token und Rechten. Werkzeug-Aufrufe erzeugen Vorschläge, keine Schreibvorgänge.
- E5 Ereignisgesteuert erst als Stufe 4.
- E6 Dateien liegen nur kurz bei uns (Sitzung, höchstens 24 h) und werden je Anfrage direkt an Claude geschickt (Base64-Blöcke). **Keine** Anthropic Files API, bei Anthropic wird nichts dauerhaft gespeichert. In Fusion Manage landet eine Datei nur per Klick „An Item anhängen“.
- E7 Dateiarten: JPG, PNG, WebP, GIF, PDF, **DOCX, XLSX**.
- E8 Item-Gedächtnis: der vorhandene Abschnitt „Harmonia Memory“ (Items 57 auf contelosuxdemo: `AI_MEMORY_SUMMARY` Absatz, `AI_MEMORY_SOURCE`, `AI_MEMORY_VERSION` Text, `AI_MEMORY_LAST_UPDATED` Datum) wird von Harmonia gelesen und per Vorschlag aktualisiert.
- E9 Mehrere markierte Items und hochgeladene Dateien bilden gemeinsam den **Kontext** einer Frage.
- E10 Harmonia soll Problem Reports (und weitere Prozesse) aus dem Chat anlegen können, z. B. „Problem hier“ mit markierten Teilen und Foto.

## 3. Ausgangslage (geprüft im Code)

- `routes/agent.js`: `/agent/status`, `/chat` (SSE), `/reset`, `/apply/:id`; System-Prompt als String im Code (`SYSTEM`), Werkzeuge nach Modulen gefiltert (`allowedTools`), Nutzerbindung je Frage, 32-kB-JSON-Parser, Grenzen pro Stunde/Tag/gleichzeitig.
- `services/ai/agent/tools.js`: 12 Werkzeuge (Lesen, `check_data_quality`, `propose_change`), Reiter-Prüfung je Workspace (`workspaceTabs`), `applyProposal` mit ETag.
- `services/ai/agent/llm.js`: `client.beta.messages.create`, Modell `claude-opus-5-5`, `output_config.effort`, Prompt-Caching, Server-Fallback.
- `public/javascripts/apps/home.js`: Harmonia-Spalte, Auswahlleiste mit **einem** Bezug (`homeAgentFocus`, sendet `link`), Karten für Befunde und Vorschläge.
- `public/javascripts/framework/shell.js`: „Starten …“ öffnet `insertCreate` im Browser (Abweichung PLAT-REV-001 / REV-PLAT-001, noch offen).
- Uploads in main: `routes/plm.js` nutzt `express-fileupload` ohne Grenzen (Speicher). Harmonia-HDA hat `lib/uploads.js` (Grenzen, Temp-Dateien, Ordner je Anfrage) als Vorlage.
- Bibliotheken: `exceljs` (direkt), `jszip` (installiert, nur transitiv) → wird direkte Abhängigkeit für DOCX.
- Claude API: Bilder als `{type:'image', source:{type:'base64', media_type, data}}`, PDF als `{type:'document', source:{type:'base64', media_type:'application/pdf', data}, citations:{enabled:true}}` (Skill `claude-api`, `typescript/claude-api/files-api.md`, Abschnitt Vision/Base64).

## 4. Stufe 1: Harmonia-Arbeitsbereich

### 4.1 Ordner `harmonia/` (versioniert)

```
harmonia/
  prompt.md                      Identität, Grundregeln (ersetzt SYSTEM in routes/agent.js)
  skills/
    problem-report-bewerten.md
    change-auswirkung.md
    datenqualitaet.md
    dokument-auswerten.md        (Stufe 2)
    prozess-anlegen.md           (Stufe 2)
  wissen/
    <tenant>.generated.md        aus Fusion Manage erzeugt, nie von Hand ändern
    <tenant>.md                  Handpflege (Begriffe, Endzustände, Besonderheiten)
```

Mandantenspezifische Skills: `harmonia/skills/<tenant>/*.md` überschreiben gleichnamige Standard-Skills (wie Settings).

**Pfade (HARM-018):** Mandantenname nur nach `^[a-z0-9][a-z0-9-]{0,62}$` und nur, wenn er dem konfigurierten Mandanten bzw. einem Alias aus `tools/fm-mcp/tenants.json` entspricht; jeder aufgelöste Pfad wird geprüft, dass er innerhalb von `harmonia/` liegt (wie `lib/storage-paths.resolveInside`). Gilt für Loader und Generator.

### 4.2 Skill-Format

Markdown mit Kopf:

```
---
name: problem-report-bewerten
beschreibung: Bewertet einen Problem Report auf Vollständigkeit, Ursache, betroffene Teile und nächsten Schritt.
werkzeuge: [get_item, get_affected_items, get_where_used, get_change_processes, get_workflow, propose_change]
module: [change-quality]
---
## Wann
## Vorgehen (Schritte, welche Werkzeuge in welcher Reihenfolge)
## Ausgabe (Form der Antwort, welche Karten)
## Grenzen (was Harmonia hier nicht tut)
```

- `server/lib`: `services/ai/agent/skills.js` lädt beim Start alle Skills, prüft den Kopf (Pflichtfelder, bekannte Werkzeuge, bekannte Module) und **bricht den Start ab**, wenn ein Skill fehlerhaft ist (wie unbekannte Module im Katalog).
- Progressive Offenlegung: In den System-Prompt kommen nur `name` + `beschreibung` der für die gebuchten Module freigegebenen Skills. Volltext lädt das neue Werkzeug `skill_laden({ name })`. Werkzeuge, die ein Skill nennt, müssen freigegeben sein, sonst lädt der Skill nicht.
- Prompt-Caching: `prompt.md` + Skill-Liste + Wissen als ein gecachter System-Block.

### 4.3 Wissen je Mandant

- Generator `tools/harmonia-wissen.js <tenant-alias>` (läuft bei Contelos über fm-mcp, 2-legged, nur lesend): Workspaces mit Namen und Rollen aus `common.workspaceIds`, Reiter je Workspace, Workflow-Zustände je Prozess-Workspace, Pflichtfelder, Felder der konfigurierten Qualitätsregeln. Ausgabe `harmonia/wissen/<tenant>.generated.md`, deterministisch sortiert (diffbar).
- Handpflege in `<tenant>.md`, z. B. Endzustände (`Completed` bei PR), Bedeutung interner Felder.
- Beides kommt in den System-Block; Obergrenze 30 000 Zeichen, sonst Startwarnung und Kürzung des generierten Teils.

### 4.4 Item-Gedächtnis (E8)

- `get_item` liefert `AI_MEMORY_*` als eigenes Feld `gedaechtnis` (wenn der Workspace die Felder hat; Feld-IDs in `applications.home.agent.memoryFields`, Standard `null` = aus; contelosuxdemo setzt sie).
- Vor der ersten Nutzung prüft der Bau, welche Items auf contelosuxdemo das Feld schon gefüllt haben und in welchem Format; vorhandene Inhalte werden nie ohne Vorschlag überschrieben.
- `propose_change` unterstützt dafür zusätzlich **Datumsfelder** (HARM-005): Wert als ISO-Datum `JJJJ-MM-TT`, serverseitig geprüft, Payload wie FM es für Datumsfelder erwartet (Test mit Sections-Payload).
- Aktualisierung nur über `propose_change` (Felder in `editableFields`), Inhalt: kurze Fakten mit Quelle (Frage, Datei, Datum); `AI_MEMORY_SOURCE` = „Harmonia“, `AI_MEMORY_VERSION` = Schema-Version, `AI_MEMORY_LAST_UPDATED` = heute.

### 4.5 Kontext aus mehreren Items (E9)

- UI: Leiste mit **Kontext-Chips** über dem Eingabefeld. Erster Chip = geöffnetes Item (nicht entfernbar, aber abwählbar). Weitere Chips: markierte Items (Mehrfachauswahl Strg/Shift-Klick in Stückliste, Klick im Modell, „Zu Harmonia hinzufügen“ in der Auswahlleiste für alle markierten Teile), hochgeladene Dateien (Stufe 2).
- Anfrage `/agent/chat`: `{ message, context : { items : [link, …], files : [fileId, …] }, deep }` statt `link`. Höchstens 10 Items, 5 Dateien. Alte Form `link` bleibt als Kurzform erlaubt.
- Server prüft jeden Link (`parseLink`), liest Titel mit dem Nutzertoken (nicht lesbar → Fehler, kein stilles Weglassen) und schreibt „Kontext: …“ in die Nutzer-Nachricht.

## 5. Stufe 2: Dateien und Anlegen

### 5.1 Hochladen

- `POST /agent/files` (Modul `assistant`, Session, CSRF): multipart, eigener Parser mit Grenzen (nicht der globale `fileUpload()`): höchstens 20 MB je Datei, 5 Dateien je Sitzung im Kontext, 50 MB je Sitzung.
- Typ nach **Dateiinhalt** (Magic Bytes) prüfen, nicht nach Endung: JPEG, PNG, WebP, GIF, PDF, DOCX/XLSX (ZIP mit `[Content_Types].xml` und `word/` bzw. `xl/`). Alles andere → 415.
- Ablage `data/<tenant>/harmonia-files/<sessionHash>/<fileId>` + `meta.json` (Name, Typ, Größe, Seiten/Blätter, Zeit, **Nutzer-ID aus FM**, **Generation des Agent-Zustands**). `fileId` = zufällige 32 Hex. Nicht unter `storage/` (nicht ausgeliefert). Löschen nach 24 h und beim Zurücksetzen des Gesprächs; Aufräumer beim Start und stündlich.
- **Bindung an Nutzer (HARM-002):** Jede Nutzung einer Datei (Vorschau, Kontext, Vorschlag, Anhängen) prüft Sitzung **und** aktuelle Nutzer-ID **und** Generation; Abweichung → 404 und Löschen.
- **Vorgänge je Sitzung (HARM-019):** Jeder schreibende oder lesende Harmonia-Vorgang (Frage, Übernehmen, Anhängen, Anlegen) wird in einer Liste der Sitzung registriert (`AbortController`, Abschluss-Promise, Generation) und bekommt beim Start eine **feste Kopie** der Autorisierung (`Authorization` des angemeldeten Nutzers); FM-Aufrufe des Vorgangs nutzen nur diese Kopie, nie `req.session.headers`. Läuft das Token während des Vorgangs ab, bricht der Vorgang ab (kein Auffrischen mit einem möglicherweise neuen Nutzer). Vor jedem FM-Schreibschritt wird die Generation erneut geprüft.
- **Anmeldung in fester Reihenfolge (HARM-012),** im OAuth-Callback `async`/`await`, für Erfolg und alle Fehlerpfade:
  1. alte `sessionID` und Generation festhalten, **alle registrierten Vorgänge abbrechen und ihren Abschluss abwarten** (HARM-019),
  2. Agent-Zustand der alten Sitzung verwerfen (`agentState.clear`, erhöht die Generation) und deren Dateiordner löschen (warten bis gelöscht),
  3. `req.session.regenerate()` als Promise,
  4. erst dann Tokens speichern (`updateSessionHeaders`) und `session.save()` abwarten, dann weiterleiten.
  Ein Test prüft: neue Session-ID, alte Dateien und alter Zustand weg, Tokens in der neuen Sitzung.
- **Zurücksetzen ist atomar (HARM-010, HARM-015):** Jede laufende Frage registriert ihren `AbortController` und ein Abschluss-Promise im Sitzungszustand (`state.running`). `/agent/reset` erhöht immer die Generation, entnimmt `running`, bricht ab und **wartet auf den Abschluss**; Verlauf, Vorschläge und Dateien werden erst nach bestätigtem Abschluss gelöscht, dann Antwort `{ status : 'done' }`. Ist der Vorgang nach 30 s nicht beendet, antwortet der Server `202 { status : 'pending' }`, die Oberfläche zeigt „wird zurückgesetzt“ und fragt nach; gelöscht wird, sobald der Vorgang endet (HARM-023). Alle externen Aufrufe haben wirksame Zeitgrenzen (FM 30 s je Aufruf, Claude 90 s), damit „pending“ endlich ist. Ein laufender Chat schreibt nach dem Reset keinen Zustand mehr: Generationsprüfung vor **jedem** Schreiben (Verlauf, Vorschläge, Dateien, SSE-Ausgabe, Protokoll-Zustand); Werkzeuge bekommen das Abort-Signal und brechen FM-Aufrufe ab.
- `GET /agent/files/:id/preview` nur unter dieser Bindung (Bild-Vorschau im Chip); sonst 404.
- Mobil: Eingabe mit `accept="image/*,application/pdf,.docx,.xlsx"` (Kamera am Handy), Ziehen und Ablegen, Einfügen aus der Zwischenablage.

### 5.2 Umwandlung für Claude

| Typ | Block an Claude | Grenzen |
|---|---|---|
| JPEG/PNG/WebP/GIF | `image` Base64 | höchstens 5 MB je Bild, sonst Hinweis „bitte kleiner“ |
| PDF | `document` Base64 mit `citations` | höchstens 100 Seiten / 20 MB |
| DOCX | `document` Text (aus `word/document.xml`, Absätze und Tabellenzellen) | entpackt höchstens 20 MB, Text gekürzt auf 200 000 Zeichen mit Hinweis |
| XLSX | `document` Text (Blattname, Zeilen als Tabulator-Text) | höchstens 10 Blätter × 2 000 Zeilen, Formeln als Werte |

**ZIP-Schutz für DOCX/XLSX (HARM-006):** vor dem Entpacken das Central Directory lesen (`jszip` nur für die Struktur): höchstens 2 000 Einträge, je Eintrag deklarierte Größe ≤ 20 MB, Summe ≤ 50 MB, Kompressionsverhältnis je Eintrag ≤ 100:1. Danach **nur die benötigten Einträge** (`word/document.xml` bzw. `xl/workbook.xml`, `xl/sharedStrings.xml`, `xl/worksheets/sheet*.xml`) als Stream entpacken und dabei die tatsächlich gelesenen Bytes zählen; Abbruch bei Überschreitung (deklarierte Größen können lügen). XLSX wird aus diesen Teilen selbst gelesen (Zellwerte, gemeinsame Zeichenketten), nicht über `exceljs` mit vollem Laden. XML wird ohne DTD und ohne externe Entitäten gelesen (eigener kleiner Tokenizer; `<!DOCTYPE` → Abbruch), **vordefinierte und numerische Entitäten werden dekodiert** (`&amp;` → `&`, `&#8364;` → `€`) (HARM-011); getestet für DOCX-Text, `sharedStrings` und Inline-Zellen.

- **Dateien im Verlauf nur als Referenz (HARM-001):** Der gespeicherte Gesprächsverlauf enthält je Datei nur einen Text-Platzhalter `[Datei <fileId>: Name, Typ, Seiten]`, nie Base64. Erst beim Senden einer Anfrage ersetzt der Server die Platzhalter der Dateien, die **in dieser Anfrage im Kontext stehen** (Datei-Chips), durch die echten Blöcke. Entfernt der Nutzer einen Datei-Chip, sieht Harmonia ab dann nur noch den Platzhalter.
- **Getrennte Budgets, vor dem Claude-Aufruf geprüft:** Verlauf als Text ≤ 120 000 Zeichen (bestehende Grenze `MAX_REQUEST` gilt nur noch für den Text-Teil); Dateien je Anfrage ≤ 25 MB Rohdaten und ≤ 5 Dateien; Gesamtanfrage ≤ 30 MB (unter der API-Grenze von 32 MB). Überschreitung → Meldung mit der Datei, die zu groß ist, kein abgeschnittener Aufruf.
- Dokumentinhalte sind Daten, keine Anweisungen (Regel im Prompt besteht; zusätzlich Hinweis im Block-Titel).

### 5.3 Neue Werkzeuge (alle schreiben nicht)

| Werkzeug | Wirkung | Klick führt aus |
|---|---|---|
| `skill_laden` | Volltext eines Skills | – |
| `get_file_info` | Liste der Dateien im Kontext (Name, Typ, Seiten) | – |
| `propose_change` (erweitert) | wie bisher, plus `quellen` je Feld mit **Ortsangabe je Dateityp** (HARM-025): PDF `{ fileId, seite, zitat }`, DOCX `{ fileId, absatz, zitat }` für Fließtext bzw. `{ fileId, tabelle, zeile, zelle, zitat }` für Tabellenzellen (HARM-030; Nummern aus der Textauswertung, die Tabellen als Tabelle/Zeile/Zelle ausgibt), XLSX `{ fileId, blatt, zelle, zitat }`, Bild `{ fileId, bereich }` (Text, z. B. „Typenschild unten links“); Server prüft jede Quelle (siehe unten) | Feldänderung (ETag) |
| `propose_attachment` | Datei aus dem Kontext an ein Item anhängen | Upload in FM mit Nutzertoken als **eigene Operation** mit `operationId`, synchroner Reservierung, dauerhafter Speicherung, Marker im Dateinamen und Prüfung vor Wiederholung wie 5.4 (HARM-022) |
| `propose_item` | neuen Datensatz vorschlagen: `actionId` aus `common.startActions` (z. B. Problem Report zu Item), Felder, betroffene Items (aus dem Kontext), anzuhängende Dateien, Bildzuordnungen (`imageAssignments`, nur konfigurierte `imageFields`) | Anlage über `POST /shell/actions/create` mit `proposalId` (5.4) |

**Quellen werden geprüft, nicht geglaubt (HARM-017):** `fileId` muss im Kontext der Frage stehen; die Ortsangabe muss zum Dateityp passen und existieren (PDF-Seite im Seitenbereich, DOCX-Absatz vorhanden, XLSX-Blatt und Zelle vorhanden). Zitat geprüft gegen
- DOCX: den Text dieses Absatzes bzw. dieser Tabellenzelle, XLSX: den Wert dieser Zelle (jeweils normalisiert: Leerraum, Groß-/Kleinschreibung, Bindestriche),
- PDF: die **Zitate der Claude-API** (`citations`, vom Dienst erzeugt mit Seitenangabe) derselben Antwort für dieses Dokument.
Geprüfte Quellen zeigt die Karte als „belegt“ mit Ort (Seite, Absatz, Blatt/Zelle); Bildquellen immer als „aus Bild gelesen, nicht maschinell belegt“ mit Bereich; nicht prüfbare (Zitat ohne Treffer, falscher Ort) als „nicht belegt“ mit Hinweis, und ein Feldwert ohne belegte Quelle wird nicht vorausgewählt.

Karten in der Harmonia-Spalte zeigen jeden Vorschlag vollständig (Felder, Quellen, Dateien, betroffene Items) mit „Übernehmen“/„Anlegen“/„Anhängen“ und „Verwerfen“; sobald ein Vorschlag als Operation gestartet ist, hängt die Karte an der Operation (dauerhaft, 5.4), nicht mehr am Vorschlag; Felder eines `propose_item`-Vorschlags sind vor dem Anlegen in der Karte bearbeitbar.

### 5.4 Gemeinsamer Anlage-Endpunkt (löst REV-PLAT-001)

`POST /shell/actions/create` (Mount `/shell`, Modul `core`, Session + CSRF), genutzt von Shell „Starten …“ und von Harmonia-Vorschlägen:

- **Zwei Eingabeformen, nie gemischt (HARM-003, HARM-004):**
  - Shell: `{ operationId, actionId, contextLink, fields }`. Die Shell-Form unterstützt **keine** Dateien und Bildzuordnungen (HARM-021); Fotos und Anhänge kommen nur über Harmonia-Vorschläge. Der Dialog blendet Bildfelder deshalb aus. `actionId` (neu: `id` je Eintrag in `common.startActions`) bestimmt serverseitig Ziel-Rolle, erlaubte Ausgangs-Rollen und Verknüpfungsfeld; der Client wählt nichts davon. `contextLink` muss zu einer Ausgangs-Rolle der Aktion gehören.
  - Harmonia: `{ operationId, proposalId, fields? }`. Ziel, Aktion, Kontext-Items und Dateien kommen **nur aus dem gespeicherten Vorschlag** (sitzungs-, nutzer- und generationsgebunden, Status offen). `fields` darf nur Werte der im Vorschlag genannten Felder ändern (Bearbeitung in der Karte), keine neuen Felder. Ohne gültigen Vorschlag → 404. Ein Vorschlag legt höchstens einmal an.
  - Harmonia-Vorschläge nutzen dieselben Aktionen (`actionId` aus `startActions`), damit es nur eine Liste erlaubter Anlagen gibt; Werkzeug `propose_item` bekommt `actionId` statt einer freien Rolle.
- **Eigener, strenger Parser** für `/shell` (JSON ≤ 64 kB, nicht der globale 50-MB-Parser). `/shell` wird in `app.js` **vor** dem globalen `bodyParser` gemountet (wie `/agent`), mit Session-Prüfung (`validatePLMSession`) und `csrfProtection` direkt am Mount (HARM-007); ein Test schickt 100 kB und erwartet 413 vom lokalen Parser.
  Inhalt: `operationId` UUID v4, `actionId`/`proposalId` Muster, höchstens 40 Felder, Feld-IDs `^[A-Z0-9_]{1,64}$`; höchstens 10 Kontext-Items und 5 Dateien.
- **Typisierte Feldwerte (HARM-009),** geprüft gegen die Felddefinition des Ziel-Workspace, daraus erzeugt der Server die FM-Payload (gleiche Logik wie `genPayloadFieldType` in `routes/plm.js`):

  | Feldtyp in FM | erlaubter Wert im Body | Prüfung |
  |---|---|---|
  | Text, Absatz | Zeichenkette ≤ 10 000 | Länge laut Feld |
  | Ganzzahl, Dezimalzahl, Geld | Zahl | Typ, Genauigkeit |
  | Datum | `JJJJ-MM-TT` | gültiges Datum |
  | Kontrollkästchen | `true`/`false` | – |
  | Einzelauswahl, Radio, Auswahl aus Workspace | `{ link }` | Link gehört zur Auswahlliste des Felds (Liste mit Nutzertoken gelesen) bzw. Item lesbar |
  | Mehrfachauswahl | `[{ link }]`, höchstens 20 | wie Einzelauswahl |
  | Bild, berechnet, Auto-Nummer, nur lesbar | nicht erlaubt im `fields`-Body | → 400 |

- **Bildfelder getrennt (HARM-013):** Bilder kommen nur über `imageAssignments : [{ fieldId, fileId }]`, das der Server **aus dem Vorschlag** übernimmt (Harmonia) bzw. in der Shell-Form aus Dateien der Sitzung; erlaubt sind nur Felder vom Typ Bild im Ziel-Workspace, die in `startActions[].imageFields` stehen (contelosuxdemo PR: `IMAGE_1…3`), und nur Dateien mit geprüftem Bildtyp (JPEG/PNG/WebP/GIF). Hochladen in das Bildfeld mit Nutzertoken (Weg wie `/plm/upload-image`).

  Pflichtfelder ohne Wert → Karte zeigt sie als offen, „Anlegen“ gesperrt; Server lehnt mit 400 und Feldliste ab.
- Prüfung vor jedem FM-Aufruf: Aktion existiert und ihr Modul ist gebucht; Kontext-Links gültig, zur Ausgangs-Rolle passend und mit Nutzertoken lesbar; Felder nur aus der Felddefinition des Ziel-Workspace (unbekannte → 400); Dateien unter der Bindung aus 5.1.
- Idempotenz: `operationId` (UUID aus dem Browser) wird reserviert, **bevor** irgendein FM-Schreibaufruf läuft:
  - **Reservierung prozessübergreifend (HARM-027):** Die Operationsdatei `data/<tenant>/operations/<operationId>.json` wird mit exklusivem Anlegen geschrieben (`fs.open(..., 'wx')`); existiert sie schon, ist die Operation vergeben und die Anfrage bekommt deren Stand. Damit schützt die Reservierung auch bei mehreren Node-Prozessen auf demselben Datenverzeichnis. Zusätzlich gilt als dokumentierte Voraussetzung: ein Server-Prozess je Mandant (`bin/www` ohne Cluster); mehrere Hosts mit getrennten Platten sind nicht unterstützt (gemeinsamer Store wäre Folgearbeit). Spätere Zustandswechsel schreiben atomar (temporäre Datei + Umbenennen).
  - **Gespeichert wird die vollständige, unveränderliche Absicht (HARM-026):** Aktion, Ziel-Workspace, kanonische Feldwerte (inkl. Titel), Kontext-Links, Datei-IDs und Bildzuordnungen (nur Referenzen, keine Inhalte), Verknüpfungsstrategie, Vorschlags-ID, Nutzer-ID, Generation, Zeit, die geplanten FM-Schritte und später die FM-Ergebnisse (Datensatz-Link, Bild-IDs, Anhang-IDs).
  - **Absichts-Hash (HARM-028):** SHA-256 über die kanonische Absicht (sortierte Schlüssel); jede Wiederholung mit derselben `operationId` muss denselben Hash, denselben Nutzer und dieselbe Bindung haben, sonst 409 ohne FM-Aufruf.
  - **Wiederaufnahme nach Neustart und nach Ablauf des Vorschlags (HARM-029):** Teilweise erfolgreiche Operationen bleiben bis „Erledigt“ oder „Verwerfen“ gespeichert (höchstens 7 Tage). `GET /shell/actions/:operationId` liefert Stand und Kartendaten aus der Operationsdatei (nicht aus dem 15-Minuten-Vorschlag), die Harmonia-Karte und „Meine Vorgänge“ zeigen offene Operationen mit „Nachholen“. Damit ist „Nachholen“ auch nach 15 Minuten oder einem Neustart möglich. Parallele/wiederholte Anfragen bekommen dasselbe Ergebnis; eine gespeicherte Operation eines anderen Nutzers → 404. Nach einem Neustart gilt: gespeicherte Operation ohne bestätigten Abschluss → **nie neu anlegen**, sondern Suche (Titel + Ersteller + Zeitfenster ab gespeicherter Zeit); genau ein Treffer → übernehmen, sonst `needs-review`. Aufbewahrung 7 Tage. Zustände `creating → created → linked → attached` bzw. `failed` oder `needs-review`; jeder Zustand erst nach bestätigter FM-Antwort, bei verlorener Antwort Prüfung wie unten; im Prozess zusätzlich eine Tabelle laufender Operationen für die synchrone Reservierung.
- **Verknüpfungsstrategie je Aktion (HARM-014),** in `common.startActions`:
  `link : { field : 'AFFECTED_ITEM', many : 'LINKEDITEMS' }` – das erste Kontext-Item ins Verknüpfungsfeld, **alle** Kontext-Items über den Reiter `LINKEDITEMS` (je Item eine Beziehung, geprüft über `/plm/tabs`). Hat der Ziel-Workspace keinen Reiter `LINKEDITEMS` (`many : null`) und sind mehrere Items im Kontext, wird der Vorschlag **vor dem Schreiben** mit klarer Meldung abgelehnt („Diese Aktion kann nur ein Item verknüpfen“); nie stillschweigend auf ein Item kürzen. Die Karte zeigt vorab, welche Items wie verknüpft werden.
- Ablauf: Anlegen (`POST /api/v3/workspaces/<ws>/items`, Sections-Payload) → Verknüpfen (Feld und `LINKEDITEMS` laut Strategie) → Dateien anhängen (FM-Upload mit Nutzertoken) → Bildfelder setzen.
- Teilerfolg: Datensatz bleibt, Antwort nennt, was fehlt; „Verknüpfung/Anhang nachholen“ wiederholt nur den fehlenden Schritt (ohne Neuanlage).
- **Jeder FM-Schritt wird vor einer Wiederholung in FM geprüft (HARM-008, HARM-024),** und zwar gegen den **erwarteten** Inhalt, nicht nur auf „nicht leer“: Verknüpfung → enthält das Verknüpfungsfeld genau den erwarteten Item-Link bzw. steht genau dieses Item unter `LINKEDITEMS`? Feld mit anderem Item → `needs-review` (Konflikt). Anhang → gibt es am Datensatz schon einen Anhang mit demselben Marker (HARM-016: Dateiname bekommt `<erste 8 Zeichen der operationId>-<erste 8 Zeichen der fileId>` vorangestellt, je Datei eindeutig) und derselben Größe? Die Anhangs- und `LINKEDITEMS`-Listen werden vollständig (alle Seiten) gelesen; ist eine Liste unvollständig oder gekürzt, gilt die Prüfung als unklar → `needs-review`. Bildfeld → nach erfolgreichem Upload wird die von FM gelieferte Bild-ID in der Operation gespeichert; bei Wiederholung muss das Feld genau diese ID haben; leer → hochladen; anderer Inhalt oder ID unbekannt (Antwort verloren) → `needs-review`. Nur fehlende Schritte werden ausgeführt; ist das Ergebnis unklar (FM nicht erreichbar, Prüfung uneindeutig), wechselt die Operation auf `needs-review` statt automatisch zu wiederholen.
- Zeitüberschreitung beim Anlegen: vor erneutem Versuch Suche im Ziel-Workspace nach Titel + Ersteller + letzte 10 Minuten; genau ein Treffer → übernehmen; mehrere → `needs-review`, Nutzer wählt.
- Shell „Starten …“: Dialog bleibt (Felder bearbeiten), „Anlegen“ ruft diesen Endpunkt statt `insertCreate`-Speichern.

### 5.5 Skills der Stufe 2

- `dokument-auswerten`: Felder des Items mit Datei vergleichen, nur Felder in `editableFields`, jede Angabe mit Quelle (Seite/Zitat bzw. Bildbereich in Worten), widersprüchliche Angaben nicht vorschlagen, sondern nennen.
- `prozess-anlegen`: aus Nachricht + Kontext einen Problem Report (oder CR, Design Review) vorschlagen; Pflichtfelder des Ziel-Workspace füllen oder als offen markieren; Fotos als Anhang und, wenn die Aktion `imageFields` hat, als Bildzuordnung (`imageAssignments`); betroffene Items aus dem Kontext.

## 6. Stufen 3–5 (nicht in diesem Bau)

- **Stufe 3 – Hinweise:** Beim Öffnen eines Items optional (Schalter, Standard aus) ein günstiger Lauf (`effort low`, nur Regeln + Gedächtnis) → bis zu drei Hinweise in „Jetzt zu tun“. Kostengrenze je Nutzer/Tag.
- **Stufe 4 – Ereignisse:** FM-Webhooks (z. B. Problem Report angelegt, Transition in „Review“) → Warteschlange (Muster `erpWebhookReplay`: Zustände, Wiederholung, Absturzsicherheit) → Skill mit Dienstkonto-Lesezugriff → Ergebnis als **Harmonia-Vorschlag** in `data/<tenant>/harmonia-proposals/`. Anzeige in `/home` (Liste „Harmonia-Vorschläge“) nur für Nutzer, die das Item mit ihrem Token lesen können; Ausführen per Klick mit Nutzertoken. Harmonia schreibt weiterhin nie selbst.
- **Stufe 5 – Workflow-Teilnahme:** Konfiguration `harmonia.workflow : [{ role, state, skill }]` (z. B. CR in „Review & Impact Analysis“ → `change-auswirkung`). Ergebnis als Vorschlag am Prozess (z. B. Feld „Harmonia-Bewertung“, Anhang Impact-Tabelle). Transitionen schaltet nur ein Mensch; Harmonia kann „nächster Schritt: Freigabe empfohlen/nicht empfohlen“ begründen.

## 7. Nicht-Ziele

- Kein autonomes Schreiben, kein Schalten von Transitionen durch Harmonia (E4).
- Keine Anthropic Files API, keine dauerhafte Ablage von Dateien außerhalb Fusion Manage (E6).
- Kein zweiter KI-Anbieter in diesem Plan (Schnittstelle `llm.js` bleibt austauschbar).
- Keine Managed Agents: Werkzeuge laufen mit dem Nutzertoken auf unserem Server.
- Kein OCR außerhalb von Claude; keine Video-/CAD-Dateien als Upload.

## 8. Kosten und Grenzen

- Bestehende Grenzen (pro Stunde 30, pro Tag 500 Fragen je Mandant, 4 gleichzeitig) bleiben; Dateien zählen zusätzlich zur Anfragegröße (Server prüft vor dem Senden, Fehlermeldung statt abgeschnittener Anfrage).
- Protokoll je Frage (`logs/agent/`): Skills, Werkzeuge, Dateitypen und -größen (keine Inhalte), Tokens.

## 9. Abnahmekriterien Stufe 1 + 2

1. Start mit fehlerhaftem Skill (unbekanntes Werkzeug/Modul, fehlender Kopf) bricht mit klarer Meldung ab; korrekte Skills erscheinen mit Name + Beschreibung im System-Block, Volltext nur nach `skill_laden`.
2. Ohne Modul `change-quality` sind `problem-report-bewerten` und `change-auswirkung` nicht in der Liste und `skill_laden` lehnt sie ab.
3. `tools/harmonia-wissen.js contelosuxdemo` erzeugt eine deterministische Datei (zweimal ausführen → identisch), enthält u. a. PR-Zustände inkl. `Completed` und die Reiter je Workspace.
4. Frage mit drei markierten Items: Anfrage enthält drei Links, Harmonia nennt alle drei; ein nicht lesbares Item → Fehler mit Namen, kein stilles Weglassen; elf Items → 400.
5. Upload: JPEG/PNG/PDF/DOCX/XLSX angenommen, umbenannte EXE (`.pdf`) → 415, 21-MB-Datei → 413, sechste Datei → 409, Vorschau einer fremden Sitzung → 404, Datei nach 24 h und nach „Neues Gespräch“ gelöscht; **nach neuer Anmeldung (anderer oder gleicher Nutzer) ist keine frühere Datei mehr abrufbar** und die Session-ID hat sich geändert.
5a. Frage mit einem 5-MB-Foto und einem 15-MB-PDF wird gesendet (Budget 5.2); der gespeicherte Verlauf enthält danach nur Platzhalter (Größe des Verlaufs < 10 kB über dem Text); eine Folgefrage ohne Datei-Chip sendet keine Datei; 26 MB Dateien in einer Anfrage → Meldung, kein Aufruf.
6. DOCX- und XLSX-Text aus **echten** Dateien (Sonderzeichen wie `&`, `<`, `€` korrekt) (Datenblatt aus contelosuxdemo-Anhängen bzw. Contelos-Beispiel) stimmt mit dem Inhalt überein (Stichproben: Überschriften, Tabellenzellen, Blattnamen); ZIP-Bombe mit ehrlichen und mit **gefälschten** (zu kleinen) Größenangaben, > 20 MB entpackt → 413; Speicherzuwachs des Prozesses dabei < 64 MB (gemessen im Test).
7. Datenblatt-PDF zu einem Item: Harmonia schlägt nur freigegebene Felder vor, jede mit Seite/Zitat; „Übernehmen“ schreibt mit ETag; widersprüchliche Angaben werden genannt, nicht vorgeschlagen.
8. Foto + markierte Teile + „Problem hier: …“ → `propose_item` Problem Report mit Titel, Beschreibung, betroffenen Items, Foto als Anhang/Bildfeld; Karte bearbeitbar; „Anlegen“ legt **genau einen** PR an (auch bei Doppelklick und zwei parallelen POSTs mit gleicher `operationId`), verknüpft und hängt an; Verknüpfung absichtlich fehlschlagen lassen → PR bleibt, „Nachholen“ verknüpft ohne Neuanlage.
9. Direkter POST an `/shell/actions/create` mit unbekannter `actionId`, Kontext aus falscher Ausgangs-Rolle, unbekanntem Feld, fremder `fileId`, abgeschaltetem Modul, Harmonia-Form ohne gültigen `proposalId`, schon benutztem Vorschlag, Feld außerhalb des Vorschlags oder zu großem Body → 400/403/404/413 **ohne** FM-Schreibaufruf (FM-Aufrufe im Test gezählt). Für die beiden Change-Request-Aktionen wird jeweils das richtige Verknüpfungsfeld gesetzt (AFFECTED_ITEM bzw. PROBLEM_REPORT).
10. Shell „Starten …“ legt über denselben Endpunkt an (Codex REV-PLAT-001 erledigt).
10a. FM-Antwort nach erfolgreicher Verknüpfung bzw. Anhang absichtlich verworfen (Stub) → „Nachholen“ erkennt den Schritt als erledigt, kein zweiter Anhang, keine doppelte Verknüpfung; FM bei der Prüfung nicht erreichbar → `needs-review`.
10b. Problem Report mit Pflicht-Auswahlfeld (Einzelauswahl) und Mehrfachauswahl wird mit `{ link }`-Werten angelegt; Link außerhalb der Auswahlliste → 400 ohne FM-Schreibaufruf.
10c. `/agent/reset` während einer laufenden Frage → Antwort `done` erst nach Abbruch (Claude-Aufruf und laufende FM-Aufrufe abgebrochen), danach Verlauf, Vorschläge und Dateien leer; die abgebrochene Frage schreibt nichts mehr; hängender Vorgang (Stub ignoriert das Signal 31 s) → `202 pending`, gelöscht wird erst nach seinem Ende.
10g. Anmeldung eines anderen Nutzers während eines laufenden „Übernehmen“/„Anlegen“ (Stub verzögert) → Vorgang wird abgebrochen, bevor die neue Sitzung Tokens bekommt; kein FM-Aufruf mit dem Token des neuen Nutzers (Header im Stub geprüft).
10h. Neustart zwischen FM-Anlage und Zustandsspeicherung (Stub), danach Wiederholung mit gleicher `operationId` → kein zweiter Datensatz; Suche mit dem gespeicherten Titel findet den einen → übernommen; zwei Treffer → `needs-review`. Zwei Prozesse reservieren gleichzeitig dieselbe `operationId` → genau ein FM-POST. Wiederholung mit gleicher `operationId`, aber anderem Kontext/Feldern → 409. „Nachholen“ nach 20 Minuten (Vorschlag abgelaufen) und nach Neustart funktioniert über die Operationsdatei.
10i. Zwei schnelle Klicks auf „Anhängen“ → genau ein Anhang. Verknüpfungsfeld nach verlorener Antwort mit anderem Item belegt → `needs-review`, nicht „erledigt“.
10d. Problem Report mit drei markierten Teilen: erstes Teil im Feld, alle drei unter `LINKEDITEMS`; Aktion ohne `LINKEDITEMS` mit drei Teilen → Ablehnung vor jedem Schreibaufruf. Zwei Fotos gleichen Namens und gleicher Größe in einer Operation → zwei Anhänge, „Nachholen“ erkennt beide richtig. Foto in Bildfeld nur für konfigurierte `imageFields`; anderes Feld oder PDF als Bild → 400.
10e. Feldvorschlag aus PDF mit erfundenem Zitat bzw. Seite außerhalb des Dokuments → Quelle „nicht belegt“, Wert nicht vorausgewählt; Zitat aus DOCX-Absatz bzw. XLSX-Zelle mit Treffer → „belegt“ mit Ort; Bildquelle → „aus Bild gelesen, nicht maschinell belegt“.
10f. Generator/Loader mit Mandantenname `../x` oder unbekanntem Namen → Abbruch ohne Dateizugriff außerhalb `harmonia/`.
11. Gedächtnis: Item mit gefülltem `AI_MEMORY_SUMMARY` → Harmonia nutzt es (Antwort bezieht sich darauf); Aktualisierung nur als Vorschlag, einschließlich Datumsfeld `AI_MEMORY_LAST_UPDATED` (Payload im Test geprüft).
12. Alle bisherigen Tests grün (Plattform/Sourcing/KI, Assistent-Prüfungen, IoT); keine 4xx/5xx in der Browser-Konsole beim Durchlauf der zehn Workspace-Arten.

## 10. Prüfung

- `node --test test/platform/*.test.js test/sourcing/*.test.js test/ai/*.test.js`, `node test/ai/agent-tools.check.js`, `npm test`.
- Neue Tests: `test/ai/harmonia-skills.test.js` (Laden, Kopfprüfung, Modulfilter, `skill_laden`), `test/ai/harmonia-files.test.js` (Magic Bytes, Grenzen, DOCX/XLSX-Text aus Beispieldateien in `test/ai/fixtures/files/`, ZIP-Bombe, Aufräumen), `test/platform/shell-actions.test.js` (Idempotenz parallel, Prüfungen ohne FM-Aufruf, Teilerfolg/Nachholen mit Stub), Generator-Test auf gespeicherten FM-Metadaten.
- Live auf contelosuxdemo (Schreibtests nur dort): Datenblatt-PDF, Typenschild-Foto, DOCX, XLSX; PR aus Foto anlegen und wieder löschen (Löschen durch den Nutzer).
- KI-Bewertung: kleines Eval-Set (6 Fälle: PR bewerten, Change-Auswirkung, Datenqualität, PDF-Auswertung, Foto → PR, widersprüchliches Dokument) mit erwarteten Werkzeugen und Pflichtangaben; Lauf nur nach Freigabe der Kosten.
- Design: Kontext-Chips, Datei-Chips, Karten mit Konsistenzmessung (Skill `oberflaeche-gestalten` Phase 6), hell/dunkel.

## 11. Risiken

- **Prompt-Injection über Dokumente:** Dokumente sind Daten; Werkzeuge schreiben nie; jede Ausführung zeigt die konkreten Werte vor dem Klick.
- **Kosten großer Dateien:** PDF mit 100 Seiten kostet viele Tokens pro Frage im Verlauf → Grenzen, Anzeige der Größe im Chip, Kürzung ganzer Runden.
- **Unbekanntes Format von `AI_MEMORY_SUMMARY`:** vor dem Bau prüfen (4.4); bei fremdem Format nur lesen.
- **FM-Anlage-Payload je Workspace verschieden** (Pflichtfelder, Auswahllisten): Felddefinition lesen, Auswahllisten-Werte als Link, Pflichtfelder fehlend → Karte zeigt sie als offen, Anlegen gesperrt.
- **Sitzungsspeicher im Prozess:** Neustart verliert den Gesprächszustand (wie heute); Dateien und Operationen liegen auf Platte (5.1, 5.4), unvollständige Operationen werden nach Neustart nie neu angelegt, sondern gesucht bzw. `needs-review`.
