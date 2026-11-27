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
| 0 | Vorbedingungen: Zugangsdaten erneuern, Secret-Scan, KI-Routen der Erweiterungen entfernen, Webhook-Schalter | `feature/integration-vorbedingungen` | 0,5 Tag + Rotation durch den Nutzer | – |
| 1 | Release 2026-10 nachholen (A) | `feature/integration-upstream-2026-10` | 0,5 Tag | 0 |
| 2 | Kunden-Apps (C, D) über `feature/platform-kunden` | `feature/integration-kunden` | 1 Tag | 1 |
| 3 | Upstream nach 2026-10 (B) | `feature/upstream-2026-11` | 1 Tag | 1 |
| 4 | Revision-Policy (E), danach MCP-Freigaben (F) | `feature/integration-revision`, `…-mcp` | je 0,5–1 Tag + Tenant-Test | 1 |
| 5 | ACC-Issues mit Harmonia (G) | `feature/acc-issues` | 2–3 Tage | 1 |
| 6 | Asset-/Service-Kandidaten (H) prüfen und Bestes übernehmen | je Kandidat ein Branch | 0,5 Tag Prüfung + je nach Ergebnis | 2 |
| 7 | Presales und Startseiten-Ideen aus Harmonia-HDA (I) | `feature/presales` | 1 Tag | 2 |
| 8 | Laufend: Skill `extension-news` je Upstream-Release | – | – | – |

### Schritt 0: Vorbedingungen (nach Planprüfung, PLAT-INT-002/004/007)
- **Zugangsdaten erneuern, Pflicht vor jedem Merge und Push:** Token und Webhook-Secret, die laut `MERGE_READINESS.md` (A12) im **öffentlichen** Repo `papcont/plm-extensions` liegen, widerrufen und neu ausstellen (macht der Nutzer selbst). Danach alle erreichbaren Refs (`git log --all -p`, alle Remotes) auf Zugangsdaten durchsuchen; Ergebnis nur als Fundstelle, nie mit Wert. Bereinigung der öffentlichen Git-Historie entscheidet der Nutzer (Abschnitt 4).
- **KI nur über Harmonia, auch serverseitig (PLAT-INT-002/010):** Die Oberflächen sind entfernt, die Routen rufen aber weiter selbst ein Modell auf. Alle entfernen: `/iot/ai/explain`, `/iot/ai/technician-briefing`, `/iot/ai/chat`, `/sourcing/ai/explain`, `/sourcing/ai/briefing`, `/sourcing/ai/ask`, `/sourcing/ai/chat`, `/sourcing/ai/questions`, dazu die Importe von `services/ai/providers/anthropic.js` und der AI-Services in `routes/iot.js` und `routes/sourcing.js` sowie `public/javascripts/apps/ai-chat.js`, wenn nichts mehr darauf verweist. Die deterministischen Datenwege (`assetCondition`, `sourcingAnalysis`) bleiben für Harmonia und behalten ihre Tests. **Vorher entkoppeln (PLAT-INT-014):** Fragenliste und Kontextaufbau (`QUESTIONS`, `buildSourcingContext` aus `services/sourcing/ai.js`) sowie der IoT-Kontextaufbau (`buildAiContext`) in eigene modellfreie Module verschieben; `/iot/config` und `/sourcing/config` ohne KI-Felder und ohne `hasAnthropicCredential()`; erst danach die KI-Module löschen. Tests in `test/sourcing/` und `test/iot/` anpassen.
- **Externe Schreibvorgänge beim Start nur mit Schalter (PLAT-INT-007/008):** `ensureWebhooksRegistered()` (`app.js`, `services/erpWebhookManager.js`) registriert bzw. ersetzt Autodesk-Webhooks heute schon, sobald Modul „integration“, Callback, Secret und Dienstkonto gesetzt sind; ist es „inaktiv“, merkt es gespeicherte Hooks zum **Löschen** vor und ruft `runCleanup()` auf. Neuer Schalter je Installation (z. B. `ERP_WEBHOOK_AUTOREGISTER=true`, Standard aus) wird **vor** dieser Logik ausgewertet: aus = keine Anfrage an Autodesk (weder GET noch POST noch DELETE) und keine Änderung am gespeicherten Zustand, nur Log. Aufräumen alter Hooks nur als ausdrücklich ausgelöste Admin-Aktion; der Schalter wird **zentral in `runCleanup()`** geprüft (PLAT-INT-013), weil es heute auch beim Anmelden des Dienstkontos automatisch aufgerufen wird (`routes/landing.js`); dort bei Schalter aus nur protokollieren. Tests: vorhandene Registrierung + Schalter aus → kein HTTP-Aufruf, Zustand unverändert; Dienstkonto-Anmeldung mit vorgemerkten Hooks + Schalter aus → kein DELETE.
- Prüfen: `npm test`; Server startet ohne Schalter ohne Webhook-Aufruf (Log) und ohne Löschung; alle oben genannten KI-Routen antworten 404; statische Suche findet in `routes/`, `services/` (außer `services/ai/agent/*` und dem gemeinsamen Provider, den nur Harmonia nutzt) und `public/javascripts/` keine Modellanbindung mehr; Harmonia-Werkzeuge liefern weiter Daten.

### Schritt 1: Release 2026-10
- `feature/upstream-2026-10` mergen. Konflikte: `app.js`, `package.json`, `routes/landing.js`, `routes/services.js`, `settings.js`. Unsere Fassungen (Shell, Katalog, `coveredByHome`, Auth aus `32aef2a4`) behalten, Upstream-Neues ergänzen.
- Prüfen: `npm test`, alle 57 Apps eingebettet laden (Skript aus der Darstellungsprüfung), Konsistenzmessung der Einbettungs-Schicht, Startseite hell/dunkel.

### Schritt 2: Kunden-Apps
- `feature/platform-kunden` mergen (enthält VisiConsult bis `f1cca010`, Feige bis `00cdb34d`, beide vollständig). Konflikte nur in `app.js`, `settings.js`, `settings/catalog.js`, `views/framework/layout.pug`.
- Katalog: `/mealign`, `/mepbom` mit `context.assembly` prüfen; Module `visiconsult-mep` und `feige-variants` nur in den Mandanten der Kunden freischalten, für die Demo auf contelosuxdemo, wenn Testdaten da sind.
- `/applus` in `app.js` verdrahten (fehlt bisher), Katalogeintrag ergänzen. **Vorher** (PLAT-INT-003): Importe nicht in globalem `storage/applus/boms.json`, sondern je Mandant unter `data/<tenant>/applus/` mit atomarem Schreiben; Caches (`cache`, `plmCache`) mit Mandant als Schlüssel; festlegen, ob Importe je Nutzer oder je Mandant sichtbar sind. Test: zwei Mandanten sehen ihre Importe nicht gegenseitig. Alte globale Datei (PLAT-INT-012) **nicht** über die automatische Legacy-Migration des Data-Stores verschieben: sichern, einem Mandanten nur nach Bestätigung zuordnen oder je Mandant neu importieren; Test mit vorhandener Altdatei und Neustart.
- Für jede neue App: Schalter-Zuordnung (`SHELL_EMBED_PARTS`), Breiten im Rahmen, deutsche Texte, Darstellung bei 1536 px.

### Schritt 3: Upstream nach 2026-10
- Nach `UPSTREAM-NEWS-2026-11-26.md`: übernehmen, was dort „übernehmen“ ist; „anpassen“-Punkte nach der Anpassungsliste (u. a. `fieldsLimit` statt `tableColumnsLimit`, Hot-Deployment-Route ans Ende, Startmenü-Styling nur teilweise); `.claude/settings.json` und Upstream-Skills weglassen.
- Danach Studio und Skill `fm-extensions-design` gegen die Registry abgleichen.
- **Stand 26.11.2026 (Branch `feature/upstream-2026-11`, Upstream `0e3c0fd7`):** je Datei 3-Wege-Merge mit Basis `18457dee` (keine gemeinsame Git-Historie). 38 Dateien unverändert übernommen, 8 automatisch, `lib/uploads.js` neu, 11 Konfliktdateien von Hand. Bewusst **nicht** übernommen: Upstream-Skills und `.claude/settings.json`; Hot-Deployment `/:app` (erst wenn der Katalog solche Apps kennt); Monitoring-Route (wie in Schritt 1 zurückgestellt); App-Anmeldung per `runAs`/Dienstkonto (SSA) in `routes/landing.js` (unsere Session-Logik bleibt, Entscheidung offen); `uuid`/`serve-index`; Upstream-Menü (unseres ist neu gegliedert). Angepasst: Portal `fieldsLimit : 1`; `/plm/is-component` im Katalog als `core`; BOM-Export-Studio liest das PDF jetzt aus der temporären Upload-Datei (neuer Upload-Schutz); `.gitignore` behält `storage/cache` neben dem neuen `storage/images`; Profilbild-Scope entfernt. Offen: `path : true` → `treePath` (Anpassungsliste Punkt 7, je Fundstelle prüfen). **Upstream-Fehler:** `8ea46ca7` hat in `registry.js` (`getPanelSettings`) einen Schleifenkopf gelöscht, dadurch lud kein Panel; bei uns korrigiert (`69e59383`), beim nächsten Upstream-Abgleich prüfen, ob Upstream es selbst behoben hat. Test `test/platform/client-syntax.test.js` fängt solche Fehler künftig ab. Browserprüfung 26.11.: Portal, BOM-Vergleich, Service, Asset-/Service-/MBOM, Instanzen, M/E Alignment, Explorer, Editor, Klassen, BOM-Export-Studio (PDF im ZIP), Varianten-Editor eingebettet ohne Skriptfehler.

### Schritt 4: Revision-Policy und MCP-Freigaben
- Reihenfolge laut Merge-Readiness: erst Revision-Policy, dann MCP-Freigaben.
- Gemeint ist der **Vault→FM-Release der Revision-Policy** (`routes/revision.js`, `services/revision/*`): bleibt serverseitig gesperrt, bis die Vault/FM-Paarung geklärt und der Mandant ausdrücklich freigegeben ist. Heute genügen dafür `releaseWrites` + Freigebende + Policy (PLAT-INT-009). Zusätzlich ein eigenes Gate einbauen: Standard aus, gebunden an konkreten FM-Mandanten und Vault, geprüft bei Vorschau **und** Ausführung; `releaseWrites` allein genügt nicht. Test: `releaseWrites=true` ohne Gate → Ausführung abgelehnt. Nicht betroffen ist unser bestehender Freigabe-Assistent (`/shell/actions/release`, Lean Change Order mit Bestätigung, Plan `PLAN-freigabe.md`).
- Merge-Strategie (PLAT-INT-006): Der Branch basiert auf einem älteren Stand ohne Shell, Startseite und Harmonia. Ein 3-Wege-Merge löscht diese Dateien nicht, trotzdem nur die Revision-Dateien übernehmen (Cherry-Pick bzw. Merge mit Prüfung) und vorher eine Erhaltungsliste festhalten: `routes/agent.js`, `routes/shell.js`, `services/release.js`, `views/apps/home.pug`, `public/javascripts/apps/home*.js`, `public/javascripts/framework/shell*.js`, Tests. Nach dem Merge `git diff --stat` gegen die Liste prüfen.
- **Stand 26.11.2026 (Branch `feature/integration-revision`):** Revision-Dateien aus `plmdev/feature/revision-policy` (`0a4ee593`) übernommen (`routes/revision.js`, `services/revision/*`, Tests, Doku `docs/REVISION-*.md`, `docs/VAULT-FM-*.md`, Werkzeug `tools/revision-capture`); gemeinsame Dateien per 3-Wege-Merge (`app.js`, `routes/plm.js`: GET `/plm/lifecycle-transition` stillgelegt (405), Data Manager „Release Revision“). `/revision` hängt am Modul `admin` und hinter der Session-Prüfung. Nicht übernommen: `services/sessionSecret.js` (unsere Session nutzt `SESSION_SECRET` oder Zufall), CI-Workflow, `package-lock.json`-Versionierung, Dockerfile. **Neue Sperre:** `revision.releaseGate : { tenant, vaultName }` bzw. `REVISION_RELEASE_GATE_TENANT` + `REVISION_RELEASE_GATE_VAULT`, ohne Angabe geschlossen; muss zum Mandanten und zu `vaultName` der Installation passen, geprüft bei Vorschau (kein Nachweis) und Ausführung; Tests `test/revision/gate.test.js`. Erhaltungsliste unberührt. Browserprüfung 27.11.: Data Manager lädt, Vorschau schreibt nichts. Live gefunden und behoben (`ddedb5f0`): FM liefert die Rechte als `{ permissions: [...] }`, der Adapter erwartete eine Liste und meldete immer `PERMISSION_DENIED`. Items (WS 57) blockiert jetzt mit `TRANSITION_AMBIGUOUS` (2 Lifecycle-Übergänge passen): vor echten Freigaben je Mandant `releaseTransition`, Freigabeberechtigte und Vault/FM-Paarung festlegen. In `feature/platform-shell` gemergt 27.11.2026.
- MCP: nur nach Entscheidung des Nutzers (Abschnitt 4, Frage zur MCP-Linie). Dann: Agentenkonto im Tenant wirklich nur lesend (A3) prüfen; Freigabe-Dialog (A14) fehlt noch; keine weiteren MCP-Server oder Werkzeug-Registrierungen ohne Freigabe.

### Schritt 5: ACC-Issues mit Harmonia (neu gewünscht)
Grundsatz wie bei Zustand und Sourcing: **die Erweiterung ohne eigene KI, Harmonia erklärt und empfiehlt.**
- **Issue-Tracking als Erweiterung** „ACC-Issues“: Liste und Details der ACC-Issues mit Verknüpfung zum Problem Report in Fusion Manage, eingebettet wie die anderen Apps. Quelle: `public/javascripts/issues.js` (4200 Zeilen) und `src/acc-issues.js` des ACC-Sync, neu gebaut mit Framework-Panels statt Kopie.
- **Harmonia-Werkzeuge** aus den deterministischen Teilen von `src/ai/recommendation-service.js` (Priorität, fehlende Daten, Folgeprozess, Aktionsplan, Prozessstufe) und `src/ai/portfolio-analysis-service.js`: `get_acc_issue_analysis(issueId)` und `get_issue_portfolio(filter)`. Die Claude-Aufrufe dort entfallen; Harmonia formuliert Entscheidungshilfe und Managementsicht selbst. Vorschläge als Harmonia-Vorschläge in der Erweiterung („Was ist bei diesem Issue zu tun?“, „Lage über alle offenen Issues“).
- **Sync-Dienst** (ACC ↔ FM ↔ SharePoint) bleibt eigener Node-Dienst; die Plattform zeigt Status, Dead-Letter und letzte Läufe (Katalogeintrag mit Statusseite). Vor Betrieb offen: Test gegen echte ACC/FM/Graph-APIs (B10), Dead-Letter-UI (B9), FM → ACC und Dateisync (B11/B12).
- Zugang: APS-App mit ACC-Freigabe, Azure-App für SharePoint; Zugangsdaten nur in gitignorierten Umgebungsdateien.
- **Stand 27.11.2026 (Branch `feature/forma-issues`, ACC heißt jetzt Forma):** Erweiterung `/forma-issues` (Modul `change-quality`) mit Liste der Problemberichte mit Forma-Verknüpfung (`ACC_ISSUE_ID`, 63 in contelosuxdemo), Details, Block „Forma“ mit Live-Angaben aus der Forma Issues API (Route `/forma/issue`, nur lesend, Rechte des Nutzers, Region `formaIssues.region`), Knöpfe „In Forma öffnen“ / „In Fusion öffnen“. Bewertung als reine Funktionen `services/formaIssues/analysis.js` (aus ACC-Sync portiert, ohne Modell; behoben: Fälligkeit doppelt, „Kritisch“ unerreichbar, Demo-Hotspot, geschlossene überfällig, Titel umgeschrieben). Harmonia-Werkzeuge `get_forma_issue_analysis` (mit Forma-Angaben) und `get_forma_issue_portfolio` (nur FM-Daten). Anmeldung: Die Plattform kann jetzt eine Server-App mit Client-Secret nutzen (`clientSecret`/`CLIENT_SECRET`, `lib/aps-token.js`); contelosuxdemo meldet sich über die im Forma-Konto eingetragene App „ACC Connector“ an (eine Anmeldung für FM und Forma; alte Client-ID als Kommentar in der Umgebungsdatei). Offen: Sync und Bearbeiten (bleiben im ACC-Sync-Dienst), Deep-Link „In Forma öffnen“ ungeprüft, Statusseite des Sync-Dienstes. In `feature/platform-shell` gemergt 27.11.2026.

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
1. **Öffentliche Git-Historie bereinigen?** Erneuern der Zugangsdaten ist Pflicht (Schritt 0); ob die betroffenen Branches in `papcont/plm-extensions` gelöscht bzw. die Historie bereinigt wird, entscheidet der Nutzer. Ebenso `P73_Konsolidiert/_secret_treffer.txt` sichten.
2. Reihenfolge wie oben oder Kunden-Apps vor Upstream?
3. Kunden-Module auf contelosuxdemo zur Demo freischalten?
4. ACC-Issues: neue Erweiterung in der Plattform (Empfehlung) oder ACC-Sync-Oberfläche nur einbetten?
5. Presales in die Plattform oder in Harmonia-HDA lassen?
6. Aufräumen: verwaiste `wt-iot-*` entfernen, ungespeicherte Änderungen im Haupt-Checkout (`environments/template.js`, `NEW Releases/`, `design-review-closure.css`) sichten.
7. **MCP-Linie (F):** Soll der MCP-Server aus plmdev (`integration/plmdev-mcp-approvals`) neben Harmonia-MCP / harmonia-inventor-2026 überhaupt in die Plattform, oder bleibt MCP ausschließlich Harmonia-MCP? Bis dahin wird F nicht übernommen.
