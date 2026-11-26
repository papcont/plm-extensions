# Plan: Alles, was wir gebaut haben, in eine Plattform (Stand 26.11.2026)

Ziel: Alle Contelos-Entwicklungen laufen in **einem** Stand (`feature/platform-shell`) auf der Startseite, eingebettet im gemeinsamen Erscheinungsbild, mit KI nur über Harmonia. Grundlage: Bestandsaufnahme mit drei Prüfern (Repos, Branches, alter PC) und `UPSTREAM-NEWS-2026-11-26.md`.

Regeln für alle Schritte: je Schritt ein eigener Branch von `feature/platform-shell`, nichts pushen ohne Freigabe, Kundenzweige selbst nicht verändern, Live-Schreibtests nur auf contelosuxdemo, Harmonia schreibt nie selbst (Vorschlag + Klick).

## 1. Bestand: was fehlt in `feature/platform-shell`

| # | Woher | Was | Stand | Quelle |
|---|---|---|---|---|
| A | Autodesk Release 2026-10 | Dialoge, Drag & Drop für Anhänge, Viewer-Ausbau, `compareBy`, Portal, gehärtete Storage-Pfade, Monitoring | übernahmebereit, nicht gemergt | Branch `feature/upstream-2026-10` (`30507a4f`) |
| B | Autodesk nach 2026-10 | 53 Commits: Upload-Härtung, Bugfixes BOM/Details, neue Panel-Optionen, `insertGridRowDetails`, Viewer aus Vault, Requirements-Matrix | 40 Dateien gefahrlos, 11 mit Konflikten | `upstream/main` bis `0e3c0fd7`, Details in `UPSTREAM-NEWS-2026-11-26.md` |
| C | VisiConsult | M/E Alignment `/mealign`, M/E & Process BOM `/mepbom`, Fix `/plm/search` | in Arbeit (25.11.) | `feature/visiconsult-mep`, ganz in `feature/platform-kunden` |
| D | Feige | Varianten-Editor neu (+~2000 Zeilen, Werkstoffregeln VK03/FOS62), APplus-Abgleich `/applus` (nicht in `app.js` verdrahtet) | in Arbeit (24.11.) | `feature/feige-variant-mvp`, ganz in `feature/platform-kunden` |
| E | plmdev | Revision-Policy Vault → FM (`/revision`, „Release Revision“ im Data Manager) | weit, Vault-Paarung offen | `plmdev/feature/revision-policy` |
| F | plmdev | MCP mit Freigaben (Agent ≠ Freigebender, Leserechte-Allow-List, Härtung `/storage`, GET→POST) | Code PASS, Tenant-Test offen | `integration/plmdev-mcp-approvals` (siehe `P73_Konsolidiert/acc-sync-secure/docs/MERGE_READINESS.md`, Teil A) |
| G | ACC-Sync | ACC ↔ Fusion Manage (Problem Reports) ↔ SharePoint, Issue-Liste mit Details, **Harmonia-KI: Issue-Analyse (Entscheidungshilfe je Vorgang) und Portfolio-Analyse (Managementsicht)** | gehärtet 20.10., nie gegen echte Dienste getestet | `C:\P73_Übernahme\P73_Konsolidiert\acc-sync-secure` (Git), ältere Linien in `acc-sync/` |
| H | Alter PC, nie eingearbeitet | MCP-Server/Chat, Asset-Prototypen (asset-bom, asset-editor, asset-services, instances), Service-/Ersatzteil-Schicht (Harmonia_Service_Enhanced), mbom-multisource | Kandidaten | `P73_Konsolidiert/plm-extensions/_kandidaten/` |
| I | Harmonia-HDA | Presales-Schaufenster `/presales`, `/manual`, `/info`, Demo-Reset `/presales-api/*`; Startseiten-Ideen (Reiter nur bei vorhandenem Tab, App-Zuordnung je Workspace, Datenqualitätsregeln je Workspace) | fertig bzw. in Arbeit (24.11.) | `Harmonia-HDA` Branch `presales-german` |
| J | Feige-Konfiguration | Workspace-IDs, `numberProperties`, Auswahl/Markup in `item.js` | alt (16.06.), nicht verglichen | Remote `feige/main` |

Nicht übernehmen: IoT-Branches `feature/iot-*` (Inhalt schon drin, nur andere Hashes), `wt-iot-*`-Ordner (verwaist, zeigen auf `E:\Git fork\…`).

## 2. Reihenfolge

Die Reihenfolge folgt den Abhängigkeiten: Die Kundenzweige enthalten Release 2026-10, die neueren Upstream-Commits setzen es voraus.

| Schritt | Inhalt | Branch | Aufwand (grob) | Abhängig von |
|---|---|---|---|---|
| 1 | Release 2026-10 nachholen (A) | `feature/integration-upstream-2026-10` | 0,5 Tag | – |
| 2 | Kunden-Apps (C, D) über `feature/platform-kunden` | `feature/integration-kunden` | 1 Tag | 1 |
| 3 | Upstream nach 2026-10 (B) | `feature/upstream-2026-11` | 1 Tag | 1 |
| 4 | Revision-Policy (E), danach MCP-Freigaben (F) | `feature/integration-revision`, `…-mcp` | je 0,5–1 Tag + Tenant-Test | 1 |
| 5 | ACC-Issues mit Harmonia (G) | `feature/acc-issues` | 2–3 Tage | 1 |
| 6 | Asset-/Service-Kandidaten (H) prüfen und Bestes übernehmen | je Kandidat ein Branch | 0,5 Tag Prüfung + je nach Ergebnis | 2 |
| 7 | Presales und Startseiten-Ideen aus Harmonia-HDA (I) | `feature/presales` | 1 Tag | 2 |
| 8 | Laufend: Skill `extension-news` je Upstream-Release | – | – | – |

### Schritt 1: Release 2026-10
- `feature/upstream-2026-10` mergen. Konflikte: `app.js`, `package.json`, `routes/landing.js`, `routes/services.js`, `settings.js`. Unsere Fassungen (Shell, Katalog, `coveredByHome`, Auth aus `32aef2a4`) behalten, Upstream-Neues ergänzen.
- Prüfen: `npm test`, alle 57 Apps eingebettet laden (Skript aus der Darstellungsprüfung), Konsistenzmessung der Einbettungs-Schicht, Startseite hell/dunkel.

### Schritt 2: Kunden-Apps
- `feature/platform-kunden` mergen (enthält VisiConsult bis `f1cca010`, Feige bis `00cdb34d`, beide vollständig). Konflikte nur in `app.js`, `settings.js`, `settings/catalog.js`, `views/framework/layout.pug`.
- Katalog: `/mealign`, `/mepbom` mit `context.assembly` prüfen; Module `visiconsult-mep` und `feige-variants` nur in den Mandanten der Kunden freischalten, für die Demo auf contelosuxdemo, wenn Testdaten da sind.
- `/applus` in `app.js` verdrahten (fehlt bisher), Katalogeintrag ergänzen.
- Für jede neue App: Schalter-Zuordnung (`SHELL_EMBED_PARTS`), Breiten im Rahmen, deutsche Texte, Darstellung bei 1536 px.

### Schritt 3: Upstream nach 2026-10
- Nach `UPSTREAM-NEWS-2026-11-26.md`: übernehmen, was dort „übernehmen“ ist; „anpassen“-Punkte nach der Anpassungsliste (u. a. `fieldsLimit` statt `tableColumnsLimit`, Hot-Deployment-Route ans Ende, Startmenü-Styling nur teilweise); `.claude/settings.json` und Upstream-Skills weglassen.
- Danach Studio und Skill `fm-extensions-design` gegen die Registry abgleichen.

### Schritt 4: Revision-Policy und MCP-Freigaben
- Reihenfolge laut Merge-Readiness: erst Revision-Policy, dann MCP-Freigaben. Release-Endpunkt bleibt gesperrt, bis die Vault/FM-Paarung geklärt ist.
- MCP: Agentenkonto im Tenant wirklich nur lesend (A3) prüfen; Freigabe-Dialog (A14) fehlt noch.

### Schritt 5: ACC-Issues mit Harmonia (neu gewünscht)
Grundsatz wie bei Zustand und Sourcing: **die Erweiterung ohne eigene KI, Harmonia erklärt und empfiehlt.**
- **Issue-Tracking als Erweiterung** „ACC-Issues“: Liste und Details der ACC-Issues mit Verknüpfung zum Problem Report in Fusion Manage, eingebettet wie die anderen Apps. Quelle: `public/javascripts/issues.js` (4200 Zeilen) und `src/acc-issues.js` des ACC-Sync, neu gebaut mit Framework-Panels statt Kopie.
- **Harmonia-Werkzeuge** aus den deterministischen Teilen von `src/ai/recommendation-service.js` (Priorität, fehlende Daten, Folgeprozess, Aktionsplan, Prozessstufe) und `src/ai/portfolio-analysis-service.js`: `get_acc_issue_analysis(issueId)` und `get_issue_portfolio(filter)`. Die Claude-Aufrufe dort entfallen; Harmonia formuliert Entscheidungshilfe und Managementsicht selbst. Vorschläge als Harmonia-Vorschläge in der Erweiterung („Was ist bei diesem Issue zu tun?“, „Lage über alle offenen Issues“).
- **Sync-Dienst** (ACC ↔ FM ↔ SharePoint) bleibt eigener Node-Dienst; die Plattform zeigt Status, Dead-Letter und letzte Läufe (Katalogeintrag mit Statusseite). Vor Betrieb offen: Test gegen echte ACC/FM/Graph-APIs (B10), Dead-Letter-UI (B9), FM → ACC und Dateisync (B11/B12).
- Zugang: APS-App mit ACC-Freigabe, Azure-App für SharePoint; Zugangsdaten nur in gitignorierten Umgebungsdateien.

### Schritt 6: Asset- und Service-Kandidaten
- Je Kandidat aus `_kandidaten/` gegen das Vorhandene prüfen (Asset-Stückliste, Instanzen-Editor, Service-Portal, Service-Stückliste laufen bereits, geprüft am 26.11. mit Asset A000019). Nur übernehmen, was etwas Neues bringt; sonst archivieren.
- `harmonia-service` (Schichten-Architektur Ersatzteile/Beschaffung) gegen Service-Portal und Spare Parts Desk stellen.

### Schritt 7: Presales und Startseiten-Ideen
- Entscheiden, ob `/presales`, `/manual`, `/info` in die Plattform kommen (Modul `presales`, nur auf Demo-Mandanten) oder in Harmonia-HDA bleiben.
- Startseite: Reiter „Verknüpft“ nur bei vorhandenem Workspace-Tab, App-Zuordnung je Workspace, Datenqualitätsregeln je Workspace aus `Harmonia-HDA/settings/home.js` mit unserer Startseite abgleichen und Fehlendes übernehmen.

## 3. Prüfung je Schritt
- `npm test` grün; neue Logik mit eigenem Test.
- Alle betroffenen Apps eingebettet bei 1536 px: lädt, nichts quer, Viewer/Listen lesbar, Schalter oben wirken, deutsche Texte.
- Konsistenzmessung (Knöpfe, Eingaben, Reiter, Kennzahlen, Status) wie am 26.11.
- Gefährliche Aktionen nur bis zur Bestätigung; keine echten Workflow-Schritte.

## 4. Vorher zu klären (Entscheidungen)
1. **Zugangsdaten erneuern (dringend):** Laut `MERGE_READINESS.md` (A12) enthält das **öffentliche** Repo `papcont/plm-extensions` in zwei Branches ein Token und ein Webhook-Secret; Rotation ist offen. Ebenso `P73_Konsolidiert/_secret_treffer.txt`.
2. Reihenfolge wie oben oder Kunden-Apps vor Upstream?
3. Kunden-Module auf contelosuxdemo zur Demo freischalten?
4. ACC-Issues: neue Erweiterung in der Plattform (Empfehlung) oder ACC-Sync-Oberfläche nur einbetten?
5. Presales in die Plattform oder in Harmonia-HDA lassen?
6. Aufräumen: verwaiste `wt-iot-*` entfernen, ungespeicherte Änderungen im Haupt-Checkout (`environments/template.js`, `NEW Releases/`, `design-review-closure.css`) sichten.
