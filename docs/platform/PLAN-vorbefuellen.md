# Plan: Harmonia füllt vor, der Mensch speichert

Stand 26.11.2026. Status: Plan zur Entscheidung.

## 1. Grundsatz

Harmonia darf Formulare vorbefüllen, aber nie speichern, absenden, freigeben oder einen Workflow-Schritt ausführen. Das bleibt immer der Klick des Menschen im normalen Formular.

Technisch durchgesetzt, nicht nur per Prompt:
- **Vorbefüllen ist rein im Browser.** Werte landen in Formularfeldern; der Server schreibt dabei nichts nach Fusion Manage.
- **Schreiben nur über Routen, die ein Klick auslöst**, gebunden an Sitzung, Nutzer und Gesprächsstand, mit operationId gegen Doppelausführung (wie heute `/shell/actions/create`, `/shell/actions/attach`, `/agent/apply/<id>`).
- **Speicher-, Sende- und Freigabeknöpfe** werden nie per Skript geklickt (`HOME_UI_RISKY` in `home.js`).
- **Vorbefüllte Felder sind sichtbar markiert** (Rahmen und Hinweis „von Harmonia vorgeschlagen“, mit Quelle), mit „Vorbefüllung zurücknehmen“.
- **Rechte:** Fusion Manage prüft beim Speichern wie immer die Rechte des Nutzers; Harmonia bekommt keine zusätzlichen.

## 2. Was es heute gibt

| Werkzeug | Was passiert | Wer schreibt |
|---|---|---|
| `propose_change` | Karte mit Vorher/Nachher für freigegebene Felder (Pilot: DESCRIPTION, MATERIAL, MANUFACTURER_PN, ITEM_WEIGHT, AI_MEMORY_*) | Klick „Übernehmen“ |
| `propose_item` | Karte mit Feldern für einen neuen Datensatz über erlaubte Aktionen (Problem Report, Design Review, Asset aus Item) | Klick „Anlegen“ |
| `propose_attachment` | Karte „Anhängen an …“ | Klick „Anhängen“ |
| `propose_memory` | Karte „Merken?“ | Klick „Merken“ |
| Knöpfe in Antworten | öffnet Dialoge/Reiter in eingebetteten Erweiterungen | – (nie Speichern) |

Lücke: Neue Datensätze entstehen in einer Harmonia-Karte, nicht im gewohnten Formular. Formulare der Erweiterungen kann Harmonia nur erklären, nicht ausfüllen.

## 3. Bausteine

### V1. Anlege-Dialog vorbefüllen (Shell „Erstellen …“ und `propose_item`)
- Der Framework-Dialog `insertCreate` kann Felder schon vorbelegen (`createFieldValues: [{ fieldId, value }]`).
- `shellStart(action, link, values)` bekommt einen dritten Parameter und reicht die Werte als `createFieldValues` weiter.
- Die Karte von `propose_item` bekommt als Hauptknopf **„Im Formular öffnen“**: Der normale Anlege-Dialog öffnet sich mit den Vorschlägen; gespeichert wird dort mit „Anlegen“ über die bestehende Route `/shell/actions/create`. Die Felder in der Karte bleiben als Vorschau.
- Markierung der vorbefüllten Felder im Dialog über `insertCreateDone` (Klasse `shell-prefilled`, Titel mit Quelle).
- Aufwand: klein. Risiko: Picklist- und Verweisfelder brauchen das Format von `checkTypedValue` (gibt es schon).

### V2. Formulare in eingebetteten Erweiterungen vorbefüllen
- Gilt für Formulare des Frameworks (Felder `.field#field-<FELD-ID>`), z. B. „New Package“ im Lieferantenpakete-Center, Anlegen in Explorer, Navigator, Reviews, Dashboards.
- Bildschirmauszug (`homeEmbedSnapshot`) nennt zusätzlich offene Formularfelder mit Feld-ID, Typ, Pflicht ja/nein und ob leer; Werte gehen nicht mit.
- Neues Werkzeug `propose_form_fill { fields: [{ fieldId, value, quelle? }] }` zeigt eine Karte „Formular vorbefüllen?“ mit der Liste; Klick „Eintragen“ füllt im sichtbaren Formular der Erweiterung, löst `input`/`change` aus, markiert die Felder und klickt nichts weiter.
- Nur Text, Zahl, Datum, Absatz, Kontrollkästchen und Auswahl mit passendem Optionstext; Verweis- und Bildfelder zunächst nicht.
- Nicht im Framework gebaute Formulare: Abgleich über Beschriftung bzw. Platzhalter, nur wenn eindeutig.
- Aufwand: mittel.

### V3. Freigabe-Formular (Lean Change Order) vorschlagen
- Titel und Beschreibung aus den betroffenen Items und dem Grund der Änderung, Knopf „Vorschlag von Harmonia“ neben den Feldern in `#hm-release-form`.
- Gehört zum Freigabe-Assistenten (`home-release.js`, Session Freigabe S1): dort abstimmen, nicht parallel ändern.
- Aufwand: klein.

### V4. Kommentar zu einem Workflow-Schritt
- Im Bestätigungsbereich eines Schritts (`#hm-confirm`) ein Knopf „Begründung vorschlagen“: Harmonia formuliert aus Item, Schritt und Befunden einen Kommentar ins Kommentarfeld. Ausführen bleibt der Klick auf den Schritt.
- Aufwand: klein.

### V5. Aus Datenqualität vorbefüllen
- Befunde von `check_data_quality` mit fehlendem Feld bekommen „Wert vorschlagen“: Harmonia sucht den Wert (Dateien, Stückliste, ähnliche Items) und erzeugt `propose_change` mit Quelle.
- Dazu mehr freigegebene Felder je Arbeitsbereich in `applications.home.agent.editableFields`.
- Aufwand: mittel, hängt von den Feldlisten ab.

## 4. Reihenfolge (Vorschlag)

| Schritt | Inhalt | Nutzen |
|---|---|---|
| 1 | V1 Anlege-Dialog | gewohntes Formular statt Karte, gleiche Route |
| 2 | V4 Kommentar | häufig, klein |
| 3 | V2 Erweiterungen | größter Hebel für Bedienung, braucht Snapshot mit Feld-IDs |
| 4 | V5 Datenqualität | Pflege von Stammdaten |
| 5 | V3 Freigabe | mit der Freigabe-Session |

## 5. Prüfungen

- Tests: `shellStart` mit Werten erzeugt `createFieldValues`; `propose_form_fill` füllt nur sichtbare Felder des offenen Formulars und lehnt Speicher-/Sendeknöpfe ab; Werte mit unbekannter Feld-ID werden ignoriert und gemeldet.
- Live auf contelosuxdemo: Problem Report aus Item vorbefüllt öffnen, „Abbrechen“ (nichts angelegt); „New Package“ vorbefüllen, nicht speichern; danach im Tenant prüfen, dass kein Datensatz entstanden ist.
- Codex-Inspektion je Baustein mit Schreibweg (V1, V2).

## 6. Offene Entscheidungen

1. Reihenfolge wie in 4?
2. V1: Karte für neue Datensätze ganz durch das Formular ersetzen oder beides anbieten?
3. V2: auch Formulare außerhalb des Frameworks (Abgleich über Beschriftung) oder nur Framework-Formulare?
4. V5: welche Felder je Arbeitsbereich darf Harmonia vorschlagen (Liste mit dem Kunden)?
