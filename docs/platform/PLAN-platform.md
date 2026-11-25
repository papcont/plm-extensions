# Plan: Modulare FM-Extensions-Plattform (Shell, Module, Schaltzentrale, PLM-Assistent)

Stand 25.11.2026. Repo: plm-extensions **main** (`wt-main`). Auftrag: planen; gebaut wird nach Freigabe.

## 1. Ziel

Ein Produkt statt vieler Einzelstände: **alles wird ausgeliefert**, beim Kunden wird nur freigegeben, was er braucht bzw. bezahlt hat. Alle Apps teilen einen Rahmen (Shell) mit Item-Kontext, Sprüngen in andere Apps („Öffnen in …“), Prozessstarts („Starten …“) und dem PLM-Assistenten. Neue Kunden oder Tenants brauchen nur eine Settings-Datei, keinen Code.

## 2. Entscheidungen (25.11.2026 mit dem Nutzer)

| # | Entscheidung | Grund |
|---|---|---|
| E1 | Plattform in **main**; `/home` und Assistent werden aus Harmonia-HDA portiert; Harmonia wird eine Konfiguration (Umgebung + Settings) auf main | main hat 16 eigene Apps und den KI-Kern `services/ai/`; Harmonia ist der älteste Stand (`Presales-contelosvies/PRESALES-EXTENSIONS.md` §2) |
| E2 | Freigabe über **Module in den Kunden-Settings** (`exports.modules`) | einfach; reicht für von Contelos betriebene Server. Signierte Lizenzdatei ist Nicht-Ziel (§13) |
| E3 | Umfang dieser Runde: **Grundgerüst + Pilot auf contelosuxdemo** | Cockpits werden katalogisiert, aber nicht umgebaut |
| E4 | Assistent **in der Shell überall**, Werkzeuge je freigegebenem Modul | ein Assistent, ein KI-Kern |
| E5 | Ein KI-Kern: `services/ai/` wird um Werkzeug-Aufrufe erweitert; Assistent, IoT und Sourcing nutzen ihn gemeinsam | keine zweite KI-Schicht (Harmonia-`lib/llm.js` wird nicht übernommen) |
| E6 | Tenant-unabhängige Konfiguration über **Workspace-Rollen** (`common.workspaceIds`: items, problemReports, …) statt fester IDs | dieselbe Katalog-Konfiguration für contelosvies, contelosuxdemo, Kunden |
| E7 | Vertrag zwischen Apps ist die **URL** (`?wsId=&dmsId=` bzw. `?link=`); die Shell lädt keinen Code anderer Apps | Apps bleiben einzeln wartbar und upstream-fähig |

## 3. Bestand (Inventar 25.11.2026)

| Quelle | Apps / Bausteine |
|---|---|
| Upstream plm-extensions (Release 10/2026, Svens 11/2026) | portal, explorer, compare, mbom, sbom, abom, variants, impactanalysis, reviews, projects, dashboard, navigator, reports, portfolio, service, classes, editor, instances, client; Admin: insights, outstanding-work, users, shortcuts, comparison, data; Add-ins: item, context, pdm-search, similar, item-classification, projects, tasks, login; Chrome-Extension; Studio, Gallery, Monitoring |
| main (eigen) | release-readiness, quality-closure, supplier-center, supplier-package-center, product-traceability, dpp-readiness, launch-readiness, requirements-coverage, test-validation-hub, design-review-closure, variant-governance, bom-export-attachment-studio, installed-base-service, spare-parts-desk, erp, intelligent-sourcing, ai-chat (Widget); Admin: workspace-health |
| Branches | feige-variant-mvp (variants-bom, APplus), visiconsult-mep (mealign, mepbom), iot-* (condition-monitoring, Wartungsfall), package-center-redesign, cai-mobile-companion, plmdev/revision-policy |
| Harmonia-HDA | presales, info, manual, **home + Assistent** (`Harmonia-HDA/claude/PLAN-home-agent.md`) |
| KI in main | `services/ai/providers/anthropic.js` (eine Anfrage, strukturierte Ausgabe, keine Werkzeuge), `services/ai/chat.js` (Leitplanken), `services/ai/structured.js`, Widget `public/javascripts/apps/ai-chat.js`; Domänen `services/iot/ai`, `services/sourcing/ai.js` |

Item-Kontext (`urlParameters.dmsId|link`) lesen heute 13 Apps: abom, classes, compare, dashboard, editor, explorer, impactanalysis, instances, mbom, portal, sbom, service, variants. Alle Cockpits, reviews, projects, navigator, portfolio nicht.

## 4. Befunde, die den Plan prägen

- **B1 Sicherheits-Basis in main älter als in Harmonia:** main hat kein `validatePLMSession` an `/plm`, kein `ensureFreshToken`, keine Linkprüfung (`isValidLink`), keinen sicheren Login-Redirect (`state` wird ungeprüft genutzt, `routes/landing.js` Z. 265/461) und liefert `/storage` ohne Anmeldung aus (`app.js` Z. 156). Die KI-Routen `/sourcing/ai/*` und `/iot/...` sind laut `services/ai/chat.js` ohne Anmeldung erreichbar („the routes are unauthenticated and every call costs money“).
- **B2 Freigabe** gibt es nur als `server.servicesEnabled` (404 für abgeschaltete Apps, `isServiceDisabled`), keine Module.
- **B3** Workspace-IDs sind tenant-spezifisch (contelosvies Assets 277/278, contelosuxdemo 904/906; BOM-Sicht „Tree Navigator“ 715 bzw. 1542). Rollen in `common.workspaceIds` sind schon vorhanden.
- **B4** Harmonia-Erkenntnisse, die mitwandern: Framework-Fallen (`appendImageFromCache` schickt `link=/plm` → 400; `getViewerFeatures` verändert Gemeinsames; `insertWorkflowActions` bricht ohne Workflow ab und stapelt Handler; globale Namenskollisionen), Datenqualitäts-Regeln, Vorschlag+Klick, Agent-Zustand außerhalb der Session (Plan Harmonia §5, §14).

## 5. Phase 0 – Basis angleichen und absichern (Voraussetzung)

Die Codex-Prüfung (Runde 1) hat in main bestehende Lücken gefunden (PLAT-003/004/005/012/013). Sie werden vor dem Plattformbau geschlossen, weil „alles ausliefern“ sonst alle Lücken zu jedem Kunden bringt. Harmonia-HDA-Pfade in diesem Plan sind absolut gemeint: `C:\AI\Projects\Fusion Manage\Harmonia-HDA\…` (nicht im main-Repo).

1. **Erledigt 25.11.2026:** `feature/package-center-redesign` lokal nach main gemergt (`8c812c3e`, konfliktfrei, nicht gepusht).
2. Feature-Branch `feature/platform-shell` von main; `npm install` im Worktree (die Testsuite scheitert heute an fehlenden `node_modules`).
3. Upstream-Stand 11/2026 (Svens Release) nach main: `validatePLMSession`, `ensureFreshToken`, `isValidLink`/`validateLinkParameters`, sicherer Login-Redirect. Konflikte mit eigenen Apps einzeln lösen; Ergebnis gegen Harmonia-HDA `routes/landing.js`/`routes/plm.js` abgleichen.
4. **Geheimnisse (PLAT-005):** Webhook-Secret aus `settings/custom.js` entfernen und nur aus Umgebung laden (`LEAN_CO_WEBHOOK_SECRET`) über einen zentralen Getter `getWebhookSecret()`, den Registrierung (`services/erpWebhookManager.js`), Startup-Registrar und Empfänger (`routes/erp.js`) gemeinsam nutzen (PLAT-019); fehlt das Secret, wird nichts registriert und jeder eingehende Webhook mit 401 abgelehnt; das alte Secret gilt als offengelegt (liegt auf `plmdev/main`) und wird vom Nutzer in FM/Webhook-Registrierung rotiert. Session-Secret aus `SESSION_SECRET`, sonst zufällig pro Start (wie Harmonia `app.js`), Cookie `httpOnly`, `sameSite : 'lax'`, `secure : 'auto'`. Bereinigung der Git-History ist Entscheidung des Nutzers (Push/Force-Push), nicht Teil dieses Plans.
5. **Storage (PLAT-004):** `/storage` und `/services/storage/*` nur mit Session; Pfade mit `path.resolve` kanonisieren und auf `storage/` begrenzen (`..` → 400); kein Verzeichnis-Listing; Exporte (Excel/ZIP) in zufällige Unterordner je Session (`storage/exports/<sessionHash>/<uuid>/…`), Auslieferung nur an dieselbe Session.
6. **CSRF (PLAT-012):** Middleware für alle Nicht-GET-Anfragen: `Origin` bzw. `Referer` muss zum Server passen, sonst 403. Ausnahmen nur für **bereits authentifizierte Maschinen-Eingänge** (PLAT-018): die Ingress-Prüfung (IoT-Secret/Signatur, ERP-Webhook-HMAC) läuft als Middleware **vor** der CSRF-Prüfung, prüft den Nachweis vor dem Lesen des Payloads und setzt `req.machineAuthenticated = true`; nur dann überspringt die CSRF-Middleware die Origin-Prüfung. Reine Pfad-Ausnahmen gibt es nicht. Zustandsändernde GET-Routen (`/plm/archive`, `/plm/unarchive`, Workflow-Übergang per GET, Liste per Grep auf `router.get` mit `axios.post|patch|put|delete`) verlangen den Header `X-Requested-With: XMLHttpRequest` (Liste `MUTATING_GETS` in `lib/platform-guards.js`), sonst 403. **Abweichung (PLAT-REV-007):** nicht auf POST umgestellt, weil Framework und Apps sie an vielen Stellen per jQuery-GET rufen; fremde Seiten können den Header ohne CORS-Freigabe nicht setzen. Umstellung auf POST ist Folgearbeit.
7. **IoT (PLAT-003):** `POST /iot/uplink` nur mit Header `X-IoT-Ingress-Secret` (aus Umgebung; TTN und ChirpStack senden ihn als konfigurierten Webhook-Header – eigene Provider-Signaturen werden nicht ausgewertet, PLAT-REV-013), Größe ≤ 16 kB, Rate-Limit je Gerät. **Reihenfolge (PLAT-026):** Maschinen-Eingänge (`/iot/uplink`, `/erp/webhooks/lean-change-order`) werden in `app.js` **vor** dem globalen 50-MB-Body-Parser gemountet: erst Header-Prüfung (Secret/Signatur-Header vorhanden, `Content-Length` ≤ 16 kB bzw. ≤ 256 kB für ERP), dann ein begrenzter Raw-Parser, dann HMAC-/Signaturprüfung über den Rohtext, erst danach JSON-Parsing; der globale Parser überspringt diese Pfade; Bedienrouten (`/iot/reset`, `/iot/ticker`, `/iot/tick`, `/iot/maintenance-case/create`) nur mit Session + Modul `iot` (alle `/iot`-Pfade gehören zu `iot`, PLAT-016) + CSRF; Wartungsfall-Anlage mit serverseitiger Einmal-Freigabe (wie Vorschlag + Klick).
7a. **IoT-Admin (PLAT-025):** `POST /iot/admin/rebaseline` kommt in dieselbe Session-, Modul- (`iot`) und CSRF-Prüfung; die Loopback-Prüfung entfällt als alleiniger Schutz (hinter einem Reverse Proxy ist jeder Aufruf „Loopback“).
7b. **ERP (PLAT-021–024):**
   - Interne Zustandsdateien (`services/erpServiceAccountStore.js`, `erpWebhookRegistrationStore.js`, `erpHistoryStore.js`, `erpProgressStore.js`) wandern aus `storage/erp/` nach `data/<tenant>/erp/` (gitignored, nie statisch ausgeliefert); einmalige Migration beim Start, Schreiben atomar (temporäre Datei + `rename`) mit einer Schreibwarteschlange je Datei (ein Prozess je Tenant, §15).
   - Refresh-Token wird nach dem Login nur gespeichert, wenn die E-Mail des Nutzers exakt `erpServiceAccountEmail` des aktuellen Tenants entspricht; vorhandene fremde Einträge werden bei der Migration gelöscht. Die bisher in `storage/erp/service-tokens.json` liegenden Tokens gelten als offengelegt; der Nutzer widerruft sie (Abmelden/Token-Widerruf in APS) – Teil der Übergabe, nicht automatisiert.
   - **Wiederholungssperre (PLAT-034):** vor der Verarbeitung wird ein Ereignisschlüssel gebildet – Event-/Delivery-ID des Providers, falls im Payload/Header vorhanden, sonst SHA-256 über den signierten Rohtext; zusätzlich ein Transferschlüssel `resourceUrn + Transition + Zeitstempel des Workflow-Schritts`. Beide werden synchron im Prozess reserviert und atomar in `data/<tenant>/erp/processed.json` gespeichert (Aufbewahrung 7 Tage). Schon bekannt → Antwort 200 „bereits verarbeitet“, kein Transfer. Zeitstempel im Payload älter als 24 h → abgelehnt. Gleichzeitige Wiederholungen warten auf den ersten Vorgang.
   - ERP-Routen: nur `POST /erp/webhooks/lean-change-order` ist Maschinen-Eingang (HMAC, ohne Session); alle übrigen (`/erp/transfer*`, `/erp/webhooks/register`, `/erp/webhooks/unregister/:hookId`, Historie, Status) brauchen Session + Modul `integration` + CSRF, Registrierung/Abmeldung zusätzlich `admin`.
7c. **Sourcing-Zugriff (PLAT-029):** **alle** `/sourcing`-Routen (auch `items`, `analysis`, `rfq/preview`, `config`) nur mit Session + Modul `supplier`; im Modus `fm`/`hybrid` liest Sourcing heute über das Servicekonto (`services/fusion/readRepository.js`, Admin-Client + `X-user-id`) – das bleibt in dieser Runde nur für angemeldete Nutzer mit Modul `supplier` und wird im Folgeplan auf einen Nutzer-Token-Leser umgestellt. Ein unbekannter `dataSource`-Wert → Startfehler (fail-closed). Die Seite `/intelligent-sourcing` wird über `launch()` mit Session und Modul `supplier` ausgeliefert statt wie heute ohne Anmeldung (`routes/landing.js` Z. 103–129); `condition-monitoring` zeigt seinen Sourcing-Teil nur, wenn `supplier` freigegeben ist (Server übergibt die Modulliste), und zeigt Fehler von `/sourcing/items` als Fehler statt als leere Liste (PLAT-033).
8. **Sourcing (PLAT-013):** `rfqConfirmToken` nicht mehr ausliefern; RFQ-Anlage nur mit Session und serverseitiger, nutzer- und analysegebundener Freigabe-ID (Ablauf 15 min, Idempotenz). Writer bleibt Probelauf.
9. **KI-Routen:** `/sourcing/ai/*` und KI-Routen von `/iot` hinter Session + Modul.
10. **Tests (PLAT-011):** Test-Harness für `test/sourcing/route.test.js` und `test/iot/*` um eine Session-Fixture ergänzen; je Route ein 401-Fall ohne Session und die bisherigen 400/503/200-Fälle mit Session.
11. `keys/*.txt`, `keys/*.key` in `.gitignore`; Key-Lader: `ANTHROPIC_API_KEY` aus Umgebung, sonst aus `keys/anthropic.key` bzw. der ersten `keys/*anthropic*.txt` (nur `sk-ant-…` extrahieren, nie loggen). Grund: der Dev-Server wird aus der Claude-App gestartet und sieht neue Umgebungsvariablen erst nach deren Neustart.

## 6. Module und Freigabe

### Modulschnitt (Startbelegung, im Katalog änderbar)

| Modul | Apps |
|---|---|
| `core` (immer an) | Shell, home, portal, explorer, classes, reports, navigator, dashboard, client, Add-ins item/context/pdm-search/login |
| `bom` | compare, mbom, sbom, instances, variants, editor, bom-export-attachment-studio, variant-governance |
| `change-quality` | impactanalysis, reviews, design-review-closure, quality-closure, release-readiness, test-validation-hub, requirements-coverage |
| `service` | service, abom, installed-base-service, spare-parts-desk |
| `iot` (Status `pilot`, nicht verkaufbar) | condition-monitoring, `/iot` – bis Demo-Assets und Fall-Zuordnung (`routes/iot.js` `DEMO_ASSETS`, `DEMO_CASE_BY_ASSET`, `services/iot/config.js`) aus Tenant-Settings kommen (PLAT-007, Folgeplan) |
| `supplier` | supplier-center, supplier-package-center, intelligent-sourcing |
| `product` | portfolio, projects, launch-readiness, product-traceability, dpp-readiness |
| `integration` | erp, Vault-/Inventor-Add-ins similar/item-classification/projects/tasks, Chrome-Extension-Konfiguration |
| `assistant` | PLM-Assistent (Shell-Seitenleiste, `/agent/*`) |
| `admin` | insights, outstanding-work, users, shortcuts, comparison, data, workspace-health |
| Kundenmodule | `feige-variants` (variants-bom), `visiconsult-mep` (mealign, mepbom) – nur wenn der Branch in main ist |

`dev/*`, `tutorial/*`, `custom/playground`, `framework/gallery`, `framework/studio` sind nie Kundenmodule (nur `exports.devMode = true`).

### Logik

- `settings/catalog.js` (versioniert): je App `{ id, route, module, title, hint, license : 'basic'|'contributor'|'standard', status : 'ready'|'pilot', context : { roles : [...], accepts : 'item'|'none' } }`. `id` ist eindeutig und aus dem **vollständigen** Routenpfad abgeleitet (`apps/projects` → `projects`, `addins/projects` → `addins-projects`, PLAT-002); je Aktion siehe §7.
- Kunden-Settings: `exports.modules = ['core', 'bom', …]`. `mergeSettings()` übernimmt heute nur `common`, `applications`, `menu`, `server`, `chrome` (`app.js` Z. 187–194) – `modules` wird dort ausdrücklich ergänzt (PLAT-001). Unterscheidung: Feld fehlt → Kompatibilitätsmodus (bisheriges `servicesEnabled`); `[]` → nur `core`; unbekannter Modulname → Startfehler mit Meldung (fail-closed).
- `lib/modules.js`: `resolveEnabled(catalog, modules, servicesEnabled)` → Menge freigegebener App-IDs. Regel: freigegeben = (App gehört zu einem gebuchten Modul) UND (`servicesEnabled[id] !== false`). `servicesEnabled` kann nur zusätzlich abschalten, nie freischalten.
- `isServiceDisabled` prüft künftig die Katalog-ID des vollständigen Routenpfads statt nur des letzten Segments (`urlEnd`, `routes/landing.js` Z. 369–373).
- **Routen-Modul-Matrix (PLAT-006)**, jede Mount-Stelle in `app.js` bekommt `requireModule(...)` vor dem Router:

| Mount | Modul | Anmerkung |
|---|---|---|
| `/` (Seiten) | je App aus Katalog | über `launch()`/`isServiceDisabled` |
| `/plm`, `/aps` | `core`, mit **Endpunkt-Matrix** (PLAT-014) | Grundsatz `core` (lesen, Details, Suche, Workflow-Übergang, Bookmarks); modulgebundene Endpunkte stehen in `settings/catalog.js` → `api.plm`: z. B. `bom-add`/`bom-update`/`bom-remove`/`bom-*-edit` → `bom`; `excel-export` → `bom` oder `supplier`; Admin-Endpunkte (`users`, `groups`, `workspace-*`-Konfiguration, Tenant-Vergleich) → `admin`; eine Middleware im Router prüft den Endpunkt gegen die Matrix. `test/catalog.check.js` liest alle `router.get/post/…`-Pfade aus `routes/plm.js` und `routes/aps.js` und verlangt für jeden einen Eintrag „core“ oder ein Modul – kein Endpunkt bleibt unklassifiziert |
| `/vault` | `integration` | Add-ins |
| `/services` | geteilt (PLAT-017) | `/services/storage/*` → `core` (nach Phase 0 Schritt 5 abgesichert); `/services/chrome`, `/services/chrome-installer` → `integration`; übrige Endpunkte einzeln in der Matrix |
| `/erp` | `integration` | genau `POST /erp/webhooks/lean-change-order` mit HMAC ohne Session; alle anderen `/erp`-Pfade mit Session + CSRF, `webhooks/register`/`unregister` zusätzlich `admin` (PLAT-022) |
| `/sourcing` | `supplier` | |
| `/iot` | `iot` | `/iot/uplink` mit Ingress-Secret, ohne Session |
| `/agent` | `assistant` | |
| `/shell` | `core` + Modul der jeweiligen Aktion | Session + CSRF; Katalog-, Rollen- und Lesbarkeitsprüfung je Aktion (§7) |
| `/storage` | `core` | nur mit Session |

- Menü-Pruning (`removeDisabledServicesFromMenu`) arbeitet auf derselben Menge.
- **Hintergrundprozesse (PLAT-015)** hängen an derselben Menge, ausgewertet beim Start in `app.js`: `startServerTicker()` und TTN-MQTT (`services/iot/ttnMqtt.js`) nur bei Modul `iot`; `ensureWebhooksRegistered()` (`services/erpWebhookManager.js`) nur bei `integration`. Der Registrar gleicht vollständig ab (PLAT-031): gespeichert werden Tenant, Workspace, Workflow, sortierte Transition-IDs, Callback-URL und Hook-IDs; bei jeder Abweichung zur Konfiguration oder wenn eine Hook-ID in FM nicht mehr existiert, werden alte Hooks best-effort abgemeldet und alle neu registriert. Abmelden ist vom Registrieren entkoppelt (PLAT-032): jede nötige Abmeldung wird zuerst als ausstehende Aufgabe in `data/<tenant>/erp/cleanup.json` gespeichert (Hook-IDs, Grund, Versuche); ausgeführt wird sie beim Start und nach jedem Login des Dienstkontos; fehlt ein gültiges Dienstkonto-Token, bleibt sie „ausstehend“ und erscheint als Warnung im Server-Log und über `GET /erp/webhooks/cleanup-status` (nur Systemadministratoren, PLAT-REV-014; Anzeige in einer Admin-Oberfläche ist Folgearbeit) – „erledigt“ wird erst gemeldet, wenn alle bekannten Hooks abgemeldet sind. Ist `integration` abgeschaltet, werden beim Start vorhandene, von uns registrierte ERP-Webhooks abgemeldet (Liste aus `services/erpWebhookRegistrationStore.js`, Ergebnis im Log). Live-Schreibpfade (FM/Tandem aus IoT, ERP-Transfer) prüfen vor jedem Schreiben `isModuleEnabled(...)`.
- Lizenzstufe (Basic/Contributor/Standard) wird nur angezeigt („nur ansehen“-Hinweis), nicht von uns erzwungen – FM erzwingt Rechte über das Nutzertoken.

## 7. Shell, Schaltzentrale, Sprünge

### Shell (`public/javascripts/framework/shell.js`, `public/stylesheets/framework/shell.css`)

Wird von `views/framework/layout.pug` geladen, wenn `config.shell !== false`; ergänzt die vorhandene Kopfleiste, ersetzt sie nicht.

| Element | Verhalten |
|---|---|
| Tenant-Kennzeichen | Tenant-Name immer sichtbar (zwei Tenants im Einsatz) |
| Suche Strg+K | Overlay mit `insertSearch` (Optionen laut Studio), Vorschläge beim Tippen ab 3 Zeichen nach 300 ms Pause; Auswahl → `/home?wsId=&dmsId=` |
| „Öffnen in …“ | Apps aus dem Katalog, deren `context.roles` die Rolle des aktuellen Items enthält, `accepts : 'item'` und freigegeben; Link `/<app>?wsId=&dmsId=` |
| „Starten …“ | Aktionen aus dem Katalog (siehe unten), nur bei passender Rolle und freigegebenem Modul |
| Lesezeichen-Stern | vorhandene Bookmark-Funktion des Frameworks |
| Assistent | Seitenleiste ein/aus; nur wenn Modul `assistant` frei und Key vorhanden |

Item-Kontext der Shell (PLAT-008): zentral über `shellSetContext(link)` (setzt Kontext, aktualisiert die URL per `history.replaceState` und löst das Ereignis `shell:context` aus); Startwert ist `urlParameters.link`. `/home`, `apps/portal.js` (`openItem`) und `apps/explorer.js` rufen `shellSetContext` bei jedem Item-Wechsel auf (je eine Zeile). Apps ohne diesen Aufruf behalten den Start-Kontext; die Shell zeigt den Namen des Kontext-Items immer sichtbar an, damit klar ist, worauf sich „Öffnen in“/„Starten“ beziehen.

### Aktionen „Starten …“

Katalogeintrag: `{ id, label, module, fromRoles : ['items','products'], targetRole : 'designReviews', relate : 'affectedItem'|'relationship'|'field:<FIELD_ID>', confirm : true }`. Ablauf: Bestätigungsdialog mit Ziel-Workspace und Item → `insertCreate`-Panel im Dialog (Pflichtfelder der Ziel-Workspace) → nach dem Anlegen Verknüpfung (Managed Item/Relationship/Feld) → Sprung auf `/home?wsId=<ziel>&dmsId=<neu>` (dort Bilder, Leiste „Jetzt zu tun“ mit „Status ändern“). Startbelegung: Design Review, Problem Report, Change Request aus Items/Products.

**Serverprüfung (PLAT-028):** `POST /shell/actions/:actionId` (Mount `/shell`, Modul `core`, Session + CSRF) prüft serverseitig vor jedem FM-Aufruf: Aktion existiert im Katalog, ihr Modul ist freigegeben, der Kontext-Link hat die Form `/api/v3/workspaces/<id>/items/<id>` und seine Workspace-ID gehört zu einer der `fromRoles` im aktuellen Tenant, der Ziel-Workspace wird **nur** aus `targetRole` aufgelöst (nie vom Client), der Nutzer kann das Kontext-Item mit seinem Token lesen (GET vorab). Anlage und Verknüpfung laufen mit dem Nutzertoken; FM entscheidet über Anlage-/Verknüpfungsrechte.

**Idempotenz und Wiederaufnahme (PLAT-010):** Anlage und Verknüpfung laufen serverseitig über `POST /shell/actions/:actionId` mit einer vom Browser erzeugten `operationId` (UUID, im Dialog fest). Die erste Anfrage reserviert **synchron** (vor dem ersten `await`) den Eintrag `creating` samt laufendem Promise; parallele oder wiederholte Anfragen mit derselben `operationId` warten auf dieses Promise bzw. bekommen seinen Status (PLAT-027). Der Server führt je Session eine Tabelle `operationId → { status : 'creating'|'created'|'linked'|'failed', targetLink }` (im Prozess, wie der Agent-Zustand). Gleiche `operationId` erneut gesendet → kein zweites Anlegen, sondern Rückgabe des Stands. Verknüpfung scheitert → Status `created`, Dialog zeigt den angelegten Datensatz mit „Verknüpfung nachholen“ (wiederholt nur die Verknüpfung) und „Öffnen“. Zeitüberschreitung beim Anlegen → vor jedem neuen Versuch Suche im Ziel-Workspace; ist im Katalog ein `markerField` für die Ziel-Rolle konfiguriert, wird die `operationId` beim Anlegen dort gespeichert und eindeutig gesucht, sonst nach Titel + Ersteller + letzten 10 Minuten. **Genau ein** Treffer → als `created` übernehmen; **mehrere** Treffer → Status `needs-review`, der Nutzer wählt (nie automatische Übernahme); keiner → erneut anlegen erlaubt (PLAT-020).
Betriebsannahme: ein Serverprozess je Tenant (wie heute, auch für den Agent-Zustand). Nach Neustart ist die Tabelle leer; dann greift nur die Suche oben. Mehrere Instanzen brauchen einen gemeinsamen Store (Folgeplan, §15).

`/reviews` liest keinen Item-Kontext; es wird **nicht** angepasst (E7). Bearbeitung des neuen Review läuft über `/home` bzw. FM.

### Schaltzentrale `/home` (Port aus Harmonia, mit allen Korrekturen)

- Konfiguration nach Rollen statt IDs (E6): `applications.home.extensions` → aus dem Katalog abgeleitet; `viewerRoles`, `quality.roles.items` statt `57`.
- Aufbau nach §9 D1–D7: eine Bildschirmseite, Workflow als Leiste „Jetzt zu tun“, Schalterleiste, Beziehungskarte statt Reiter „Verknüpft“; „Passende Anwendungen“ wandern als Menü „Öffnen in …“ in die Shell (keine Kachelreihe mehr).
- Neu gegenüber Harmonia: **Stückliste neben dem Viewer** (`insertBOM`, `bomViewName` aus `common.workspaces.items.defaultBOMView`, Klick markiert im Viewer wie in `apps/portal.js`), **Meine offenen Aufgaben** (`insertMOW`) links, Suche mit Vorschlägen beim Tippen, Workspace-Filter und Bildern (Studio-Optionen `filterByWorkspace`, `tileImage`, `pagination`, `search`).
- Panel-Auswahl und Optionen nach Skill `fm-extensions-design` und Studio (`/studio?panel=…`), keine selbstgebauten Panels.

## 8. PLM-Assistent auf dem KI-Kern

- `services/ai/providers/anthropic.js`: zusätzlich `converse({ system, tools, messages, effort, signal })` mit Tool-Use, Modell `claude-opus-5-5`, `effort` medium/high, Refusal-Fallback (`fallbacks : 'default'`, Beta `server-side-fallback-2026-07-01`); `complete()` bleibt für IoT/Sourcing unverändert. **Stand (PLAT-REV-015):** Der Assistent nutzt vorerst den aus Harmonia übernommenen Client `services/ai/agent/llm.js` (gleiches SDK, gleicher Key-Lader); das Zusammenführen in `converse()` ist Folgearbeit.
- `services/ai/agent.js`: Tool-Schleife, Verlauf, Grenzen, Generation, Vorschläge – Port von Harmonia `routes/agent.js` + `lib/agent-state.js` inkl. aller Inspektionskorrekturen.
- `services/ai/tools/*.js`: je Modul ein Werkzeugsatz (`core`: search, item, bom, where-used, attachments, workflow, affected-items, relationships, data-quality, propose-change; `supplier`: Sourcing-Analyse aus `services/sourcing` **nur im Modus `demo`** – im Modus `fm`/`hybrid` bekommt der Assistent keine Sourcing-Werkzeuge, weil Sourcing dort über das Servicekonto liest und Nutzerrechte umgehen würde (PLAT-030; Nutzer-Token-Leser ist Folgeplan); `iot`: IoT-Fall, nur wenn Modul `iot` gebucht). Werkzeuge werden nur an das Modell gegeben, wenn das Modul freigegeben ist. FM-Zugriff mit **Nutzertoken** (Port `lib/agent-tools.js`), nie über `services/fusion/readRepository` (Servicekonto).
- Oberfläche: ein Widget für alle (Weiterentwicklung von `ai-chat.js`: Schritte, Befundkarte, Vorschlagskarte), in der Shell-Seitenleiste.
- Alle Leitplanken aus Harmonia-Plan §5 bleiben: nur `3-legged`, fester Tenant, Schemas, Ergebnisgrenzen, Zustand außerhalb `req.session`, Logs unter `logs/agent/`, Vorschlag + Klick mit Freigabeliste und Vorher-Vergleich.

## 9. Gestaltung (alle Design-Skills)

### Vorgaben (Nutzer-Feedback 25.11.2026 zum Harmonia-Stand: „altbacken“, „Panels zu groß“)

| # | Vorgabe | Umsetzung |
|---|---|---|
| D1 | **Alles auf einer Seite ohne Seiten-Scrollen** bei 1440×900 und 1920×1080 | Shell-Raster mit fester Höhe; Seiteninhalt `100vh` minus Kopfleiste; nur Panel-Inhalte scrollen intern |
| D2 | **Kompakt** | Panel-Kopf 32 px statt 44 px, Inhaltsgröße `xs`/`s`, Abstände 8/12 px, keine leeren „Keine Einträge“-Flächen in voller Höhe (leere Panels klappen auf ihre Kopfzeile zusammen) |
| D3 | **Ein-/Ausblenden per Schalter** | Schalterleiste in der Kopfleiste wie `apps/portal` (`.button.with-toggle`): Details, Viewer, Stückliste, Verknüpft, Assistent; Zustand in `localStorage` unter `shell:<tenant>:<userId>:v1` (PLAT-009; ohne Benutzerkennung nur `shell:<tenant>:v1`); Raster verteilt den freien Platz neu |
| D7 | **Workflow kompakt** (Nutzer 25.11.2026: „reicht ein kleines Dropdown“) | kein Workflow-Panel; Leiste „Jetzt zu tun“ oben im Datensatz wie im Supplier Package Center: Status-Chip, kleines Dropdown „Status ändern“ mit Inline-Bestätigung, Verlauf nur auf Klick als Aufklapp-Fenster (`insertWorkflowHistory` darin) |

### Designgrundlage: Supplier Package Center (Redesign, seit `8c812c3e` in main)

Quelle `docs/package-center/IDENTITAET-2026-11-19.md` (Identität aus contelos.de gemessen, Kontraste nachgerechnet) und `public/stylesheets/apps/supplier-package-center.css`.
- Tokens `--spc-*` werden zu Shell-Tokens `--c-*` (ink, slate, faint, line, canvas, paper, accent, accent-bg, signal, signal-bg, status-0…6, closed) in `shell.css`, Hell/Dunkel; das Package Center bekommt Aliase auf die Shell-Tokens (keine Optikänderung).
- Flach: 1-px-Linien statt Schatten, Radien 2 px (Bedienelemente) / 4 px (Flächen), Titel und große Zahlen Artifakt Light (300) eng gesetzt, Tabellenziffern für Nummern/Termine, Rot nur für „jetzt handeln“, keine Versalien-Etiketten.
- Muster: volle Fensterhöhe (`calc(100vh - 68px)`), Liste wird schmal wenn ein Datensatz offen ist, Leiste „Jetzt zu tun“ oben.
- Lehren aus der Critique dort (19.11.2026): ein Bestätigungsmuster (Inline, kein `confirm()`/`alert()`), jeder Ladevorgang mit Fehlerweg, PLM-Daten nie als HTML, ein Datumsformat (TT.MM.JJJJ).
| D4 | **Verknüpfungen wie im Video** (Teaser „Agentic PLM“: Karten mit Verbindungslinien „Used in“, „Impacts“) | **Beziehungskarte** statt Reiter: das geöffnete Item in der Mitte als Karte, links „Verwendet in“, rechts Change-Prozesse (PR/CR/CO mit Status-Chip), unten Beziehungen/NC; verbunden mit beschrifteten SVG-Linien; Klick auf eine Karte öffnet sie in `/home`; Daten aus denselben Quellen wie die Panels (`/plm/changes`, `/plm/parents`, `/plm/relationships`, `/plm/manages`); Liste als Rückfall bei mehr als 12 Knoten je Seite |
| D5 | **Modernes Erscheinungsbild** im Contelos-CI | weniger Rahmen, Flächen statt Kästen, Status als farbige Chips, Typografie Artifakt Legend/Element, Bewegung nur für Zustandswechsel (`prefers-reduced-motion` beachtet) |
| D6 | Assistent wie im Video | rechte Leiste, Arbeitsschritte live als kompakte Schrittliste, Ergebnisse (Befunde, Impact-Tabelle, Vorschläge) als Karten; Ergebnis kann als Karte in die Beziehungskarte „angeheftet“ werden (nur Ansicht, nicht gespeichert) |

Ablauf nach Skill `oberflaeche-gestalten` für Shell + `/home`:
1. Daten und Abläufe: Item öffnen → Kontext sehen → springen/starten → Assistent fragen.
2. Identität aus echter Quelle: Contelos-CI (`Harmonia-HDA/public/stylesheets/custom.css`, `custom/presales.css`), Panel-Katalog `fm-extensions-design`.
3. **Entscheidung 1 des Nutzers:** 2–3 Varianten Kopfleiste/Shell als Screenshots.
4. **Entscheidung 2:** 2 Varianten `/home`-Anordnung (Details | Viewer | Stückliste; Verknüpft; Assistent).
5. Umsetzung; Prüfung mit `impeccable` (Critique), `unslopovich` (kein KI-Einheitsbrei), `break-ui` (lange Namen, leere Daten, 2.000-Positionen-BOM), Hell/Dunkel, 1280 und 1920 px.
6. **Entscheidung 3:** Abnahme der Screenshots.

## 10. Pilot contelosuxdemo

- `environments/contelosuxdemo.js` (gitignored; Vorlage in `environments/template.js` dokumentiert): Tenant `contelosuxdemo`, Contelos-APS-Client (gleiche Client-ID wie `cai-mobile-companion/environments/companion-dev.js`), `settings : 'contelosuxdemo.js'`, alle Module.
- `settings/contelosuxdemo.js`: Rollen-IDs (items 57, problemReports 82, changeRequests 83, changeOrders 84, products 95, designReviews 307, designReviewTasks 308, assets 904, assetItems 906, assetServices 907, serialNumbers 901, orderProjects 908, sparePartsRequests 208, engineeringProjects 573), BOM-Sicht „Tree Navigator“ (1542), Qualitätsfelder (ohne `BESCHREIBUNG_EN`).
- Startkonfiguration `harmonia-uxdemo` bzw. `platform-uxdemo` in `.claude/launch.json` (Port 8080).
- Schreibtests (Vorschlag + Klick, „Starten …“) nur auf contelosuxdemo (Memory `fm-test-tenant`).

## 11. Abnahmekriterien

1. Phase 0: `/plm/*` ohne Session → 401; ungültiger Link → 400; Login-Redirect auf fremden Host → `/`; `/storage` und `/services/storage/folders` ohne Session → 401; `/services/storage/folders?path=../..` mit Session → 400; Export einer Session für eine andere Session nicht abrufbar (404) (Excel-/ZIP-Exporte; die gemeinsamen Ablagen `/storage/exports` und `/storage/downloads` von Data Manager und BOM-Dateidownload sind über das Web nur für Systemadministratoren lesbar, REV-PLAT-003); `/sourcing/ai/chat` und `/sourcing/rfq/create` ohne Session → 401, `/sourcing/config` enthält kein `rfqConfirmToken`; `POST /iot/uplink` ohne bzw. mit falschem Ingress-Secret → 401, mit richtigem → wie bisher; `/iot/reset` ohne Session → 401; POST mit fremdem `Origin` → 403; frühere GET-Mutationen per GET ohne `X-Requested-With: XMLHttpRequest` → 403 (PLAT-REV-007: statt 404/405, weil Framework und Apps sie an vielen Stellen per jQuery-GET rufen; Seitenfremde können den Header nicht setzen); `git grep` findet kein Webhook-Secret und kein festes Session-Secret mehr in versionierten Dateien.
2. `node test/catalog.check.js`: jede Route aus `routes/landing.js` ist im Katalog oder als `dev`/`framework` markiert; jedes Katalog-Modul existiert; `resolveEnabled` erfüllt die Regel aus §6 (Modul fehlt → aus; `servicesEnabled:false` → aus; ohne `modules` → altes Verhalten); alle Rollen lösen sich für contelosvies und contelosuxdemo zu Workspace-IDs auf.
3. Modul abgeschaltet → App 404, kein Menüeintrag, kein „Öffnen in“-Eintrag, kein Assistent-Werkzeug, Modul-API 404 (für jede Zeile der Routen-Modul-Matrix und jeden modulgebundenen `/plm`-Endpunkt geprüft, z. B. nur `core` → `/plm/bom-add` 404, `/services/chrome` 404); bei abgeschaltetem `iot` startet kein Ticker und kein MQTT, bei abgeschaltetem `integration` keine Webhook-Registrierung und vorhandene werden abgemeldet (Log); `test/catalog.check.js` meldet keinen unklassifizierten Endpunkt; `/projects` und `/addins/projects` lassen sich unabhängig abschalten; `exports.modules` fehlt → altes Verhalten, `[]` → nur `core`, unbekanntes Modul → Server startet nicht.
3a. Shell-Kontext: in `/portal` ein anderes Item wählen → „Öffnen in …“ und „Starten …“ beziehen sich auf das neue Item, URL zeigt es.
3b. „Starten …“ doppelt und **gleichzeitig** abgeschickt (zwei parallele POSTs, gleiche `operationId`) → genau ein neuer Datensatz; direkter POST mit Aktion eines abgeschalteten Moduls, fremder `fromRole` oder manipuliertem Ziel → 403/404 ohne FM-Schreibaufruf; Verknüpfung absichtlich fehlschlagen lassen → Datensatz bleibt, „Verknüpfung nachholen“ verknüpft ihn ohne Neuanlage; zwei passende Treffer nach Zeitüberschreitung → `needs-review`, keine automatische Übernahme.
3f. Ingress-Grenzen: `POST /iot/uplink` ohne Secret mit 1 MB Body → 401/413, ohne dass der Body geparst wird (Speicher bleibt flach, Log zeigt keine JSON-Verarbeitung); `/sourcing/items` und `/sourcing/analysis` ohne Session → 401; Assistent bekommt im Sourcing-Modus `fm` kein Sourcing-Werkzeug; geänderte Transition-IDs gleicher Anzahl → Webhooks werden beim Start neu registriert; `integration` aus ohne Dienstkonto-Token → Abmeldung bleibt „ausstehend“ mit Warnung, nach Login des Dienstkontos erledigt; `/intelligent-sourcing` ohne Session → Login, ohne Modul `supplier` → 404; Condition Monitoring ohne `supplier` zeigt keinen Sourcing-Teil.
3e. ERP/IoT-Admin: `/storage/erp/service-tokens.json` → 404 (Datei liegt unter `data/<tenant>/erp/`, nicht ausgeliefert); `/erp/transfer-history` ohne Session → 401; `/erp/webhooks/register` als Nicht-Admin → 403; nach Login eines normalen Nutzers keine neue Token-Datei-Zeile; zwei Prozesse (contelosvies, contelosuxdemo) aus demselben Worktree schreiben in getrennte `data/<tenant>/`; `/iot/admin/rebaseline` ohne Session → 401 auch über `127.0.0.1`.
3g. Webhook-Wiederholung: dieselbe gültig signierte Nachricht zweimal nacheinander und zweimal gleichzeitig → genau ein Transfer, die Wiederholung bekommt 200 „bereits verarbeitet“; nach Neustart weiterhin erkannt (persistiert).
3d. Webhook: ohne `LEAN_CO_WEBHOOK_SECRET` keine Registrierung und Eingang 401; mit Secret gültiger HMAC-Eingang ohne `Origin` → angenommen; `POST /iot/uplink` mit gültigem Secret ohne `Origin` → angenommen, ohne Secret → 401 (nicht 403).
3c. D7: Workflow-Bereich höchstens eine Zeile hoch; Statuswechsel nur nach Inline-Bestätigung; Verlauf auf Klick.
4. Shell auf `/home`, `/portal`, `/explorer`: Tenant sichtbar, Strg+K findet „PACK“ mit Vorschlägen, „Öffnen in …“ zeigt nur passende freigegebene Apps mit funktionierendem Kontext.
5. „Starten → Design Review“ auf contelosuxdemo: Dialog, Anlage mit Pflichtfeldern, Item als betroffenes Item verknüpft, Sprung auf das neue Review mit Workflow.
6. `/home`: Stückliste neben Viewer, Klick markiert Teil im Viewer; Meine offenen Aufgaben; Suche mit Vorschlägen, Workspace-Filter, Bildern.
7. Assistent: Harmonia-Prüfskript (23 Prüfungen) läuft portiert in main grün; Live-Chat mit Key auf contelosuxdemo: Datenqualität, Betroffenheit, Workflow, Vorschlag + Klick (Testitem).
8. IoT und Sourcing: `npm test` und `node --test test/sourcing` grün mit erweiterter Session-Fixture; je Route ein 401-Fall ohne Session; alle bisherigen 400/503/200-Fälle mit Session unverändert (PLAT-011).
9. Gestaltung: drei Nutzer-Entscheidungen dokumentiert; `break-ui`-Fälle ohne kaputtes Layout.
10. D1: `document.scrollingElement.scrollHeight <= innerHeight` auf `/home` für Item, PR, CR bei 1440×900 und 1920×1080 (Messung per Browser-Skript), mit allen Schaltern an und aus.
11. D3: jeder Schalter blendet sein Panel aus, die übrigen füllen den Platz; Zustand übersteht Neuladen.
12. D4: Beziehungskarte für CR-000001 (contelosvies) bzw. ein Item mit PR/CO auf contelosuxdemo zeigt alle Knoten aus `/plm/changes`, `/plm/parents`, `/plm/relationships` (Abgleich der Zahlen mit den Panels), Linien beschriftet, Klick öffnet den Knoten.

## 12. Verifikation

- `node test/catalog.check.js`, `node test/agent-tools.check.js` (portiert), `npm test` (IoT, Ausgangswert 236/236 grün am 25.11.2026) und `node --test test/sourcing/*.test.js` (Ausgangswert 35/35; unter Windows nur mit Glob, nicht mit Verzeichnis), weitere Prüfskripte in `test/` (vor und nach der Änderung laufen lassen, Ergebnisse vergleichen).
- `curl` gegen laufenden Server für Kriterien 1 und 3.
- Browser (`preview_start`) auf contelosuxdemo für 4–7, Screenshots je Kriterium; Vergleich Harmonia-`/home` (contelosvies) vs. main-`/home` (contelosvies-Settings) auf denselben Items: gleiche Panels, gleiche Links.
- Codex-Inspektion des Ergebnisses in frischer Sitzung.

## 13. Nicht-Ziele

- Signierte Lizenzdatei, Abrechnung, Lizenzportal.
- Alle 39 Apps auf Item-Kontext umbauen (nur Katalog; Kontext-Annahme für Cockpits ist Folgeplan).
- Änderungen an Upstream-Apps (`/reviews` usw.).
- Chrome-Seitenleiste (nur Spike, Harmonia-Plan §6), Workflow-Agenten (Harmonia-Plan §8).
- Kundenbranches (Feige, VisiConsult) in main mergen.
- Nutzer-Token-Leser für Sourcing (`fm`/`hybrid`) und IoT-Tenant-Settings (Folgepläne).

## 14. Reihenfolge

1. Phase 0 (Package-Center-Merge erledigt; Upstream-Basis, Geheimnisse, Storage, CSRF, IoT, Sourcing, Tests, Key-Lader).
2. Katalog + `lib/modules.js` + `test/catalog.check.js`.
3. Gestaltung Entscheidungen 1–2.
4. Shell (Kopfleiste, Strg+K, Öffnen in, Lesezeichen).
5. `/home`-Port mit Rollen, Stückliste, MOW, Suche.
6. KI-Kern-Erweiterung + Assistent in der Shell.
7. „Starten …“ (Design Review, Problem Report, Change Request).
8. Pilot contelosuxdemo, Abnahme, Entscheidung 3, Codex-Inspektion.

## 15. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Upstream-Merge (Phase 0) kollidiert mit eigenen Apps | eigener Schritt mit Diff-Abgleich gegen Harmonia; eigene Apps vorher/nachher im Browser |
| Shell bricht einzelne Apps (globale Namen, Kopfleisten-Layout) | Shell nur additiv, Präfix `shell*`, `config.shell = false` als Notschalter je App |
| Künftige Upstream-Releases | Plattform-Code in eigenen Dateien; Eingriffe in `landing.js`, `layout.pug`, `app.js` minimal und kommentiert |
| KI-Kosten | Grenzen aus Harmonia (Stunde/Tag/parallel), Logs, Modul `assistant` abschaltbar |
| Mehrere Serverinstanzen je Tenant (Agent-Zustand, „Starten …“-Operationen, Limits nur im Prozess) | heute ein Prozess je Tenant; vor horizontaler Skalierung gemeinsamer Store (Folgeplan) |
| Rollenzuordnung falsch für Kundentenant | `test/catalog.check.js` löst alle Rollen gegen die Settings auf; fehlende Rolle → Eintrag nicht angezeigt statt falscher Workspace |
