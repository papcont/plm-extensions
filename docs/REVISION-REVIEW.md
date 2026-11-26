# Technischer Reviewbericht: Revisions- und Lifecycle-Steuerung

PR #2 (Draft). Projektabgrenzung: **generische** Integration Autodesk Vault -> Autodesk Fusion Manage über den offiziellen Vault Connector; kein Kundenbezug, keine ERP-Anbindung.
Weitere Dokumente: `docs/REVISION-LIFECYCLE.md` (Analyse, API-Evidenz), `docs/VAULT-FM-FLOW.md` (Ablauf Vault -> FM, Belegstand), `docs/REVISION-BROWSER-E2E.md` (Browser-Ablauf mit gemockter API).
Stand: Review-Runde 3, Phase 4 und Phase 4.1 (Abschnitt 9).

## 1. Was ausführbar ist und was nicht

| Funktion | Status | Beleg |
|---|---|---|
| Revisionspolicy je Tenant/Workspace (freie Folge, Standard `0 -> A -> B -> C`) | **ausführbar** (reine Logik) | Unit-Tests |
| Vault-Revision -> FM-Revision per Mapping-Policy (`identity`, `table`, `ordinal`) | **ausführbar** (reine Logik) | `e2e.test.js` |
| Preview/Dry-Run mit konkretem Plan (Artikel, Revisionen, Zielrevision, Transition, Working-Inhalt) | **ausführbar**, API-Form nur gegen Mock | `POST /revision/preview` |
| Prüfung, ob der Connector den Working-Stand nachgezogen hat (Identität, Vault-Zustand, Item-Version) | **implementiert, Mock-getestet**; Feldnamen/Form **unbestätigt** | `e2e.test.js` |
| Freigabe über `PUT .../lifecycles/transitions/{id}` | **implementiert, nur gegen Mock getestet**, Gate AUS | `POST /revision/execute` |
| Readback, Nachweis unveränderter Revisionen, Unverified-Sperre (auch über Neustart) | **implementiert, Mock-getestet** | `hardening.test.js` |
| Historienbericht Vault <-> FM | **nur lesend**; keine Nachbildung historischer Revisionen | `e2e.test.js` |
| `WORKING_ONLY` | **keine Synchronisation, kein Schreibzugriff**; Zustandsprüfung | UI-Text, Test |
| `MIRROR_RELEASE_AND_WORKING` | **nicht implementiert**, durch keine Konfiguration freischaltbar | `hardening.test.js` |
| Neuer Working-Stand nach einer Freigabe | **nur geplant/angenommen**, nie ausgeführt | Planner, `e2e.test.js` Schritt 8 |
| Referenz-/Zukaufteil-Ergänzung | **nur Planung**, schreibt nichts | Test 9, `e2e.test.js` |
| Mehrinstanzbetrieb | **gesperrt**, verteilter Lock nur entworfen | Abschnitt 4 |

Alle Aussagen über Fusion Manage und den Connector beruhen auf Code, statischer Analyse und In-Memory-Mocks (`test/revision/fakeFm.js`, `connectorStandIn.js`). **Es wurde kein Request gegen einen Tenant gesendet und kein Connector ausgeführt.**

## 2. Architektur

```
/data oder API  --JSON+XHR-->  routes/revision.js  (Session, CSRF-Guard, strikte Allowlist)
                                    |
                        service.js (preview + Nachweis / execute, Journal)
                         |      |        |           |            |
                  policy.js planner.js vaultMapping.js shared.js   lifecycleAdapter.js --> FM v3 lesen / v1 PUT
                                                       stateStore.js (dauerhafter Zustand, Instanz-Lock)
```

* Der Connector bleibt die primäre Synchronisation; dieses Modul synchronisiert nie. Geschrieben wird nur die Freigabe-Transition.
* Vault- und FM-Revision sind getrennt; das FM-Label entsteht aus der Mapping-Policy oder einer expliziten Eingabe, nie durch Übernahme.

## 3. Findings Review-Runde 3

| Finding | Maßnahme | Test |
|---|---|---|
| **P0 Unverified Write** | Ist der PUT erfolgreich und der Readback schlägt fehl (Timeout, HTTP 500, Abbruch), gilt `WRITE_UNVERIFIED` (`READBACK_FAILED`), das Item ist gesperrt. Das Gleiche gilt für mehrdeutige PUT-Fehler (Netzwerk/5xx), verlorenen Lock und abweichende Revisionen. Ein eindeutiges 4xx sperrt nicht. Vor dem PUT wird eine **Write-Ahead-Absicht** dauerhaft gespeichert; bricht der Prozess ab, ist sie nach dem Start offen = unverifiziert (`INTERRUPTED`). Zeigt ein späterer Lesezugriff beweisbar die Zielrevision und alle früheren Revisionen unverändert, wird die Sperre ohne neuen PUT aufgelöst (`EARLIER_RELEASE_VERIFIED`); abweichende Revisionen werden nie automatisch freigegeben | `hardening.test.js`: Readback-Timeout, Readback-500, PUT-Fehler, **echter Prozessabbruch** (Kindprozess wird hart beendet), Neustart |
| **P0 Working-Inhalt** | Siehe Abschnitt 6. Die `planId` enthält jetzt den Fingerprint des Working-Inhalts (Item-Felder und BOM). Er wird in der Preview gezeigt, vor dem Schreiben neu gelesen und noch einmal **im Lock** geprüft. Nicht lesbarer Inhalt oder BOM blockiert | `hardening.test.js` `content:`, `e2e.test.js` |
| **P1 Locking** | Lock-Laufzeit 120 s mit Verlängerung (alle ttl/3), begrenzt durch `lockMaxHoldMs` (300 s). Alle FM-Aufrufe haben ein Timeout (30 s), damit ein hängender Aufruf den Lock nicht ewig hält. Nach dem PUT wird geprüft, ob der Lock noch gehalten wird, sonst `LOCK_LOST` (unverifiziert). Freigabe nur mit passendem Token | Test `lock:` (zweiter Release während laufendem PUT, abgelaufener Lock) |
| **P1 Persistenz** | `stateStore.js`: JSONL-Datei (`REVISION_STATE_PATH`), jede Änderung wird per fsync gesichert. Beim Start werden offene Absichten und Unverified-Einträge **rekonstruiert**; verbrauchte Nachweise ebenfalls (bei festem `REVISION_TOKEN_SECRET`). Ohne dauerhaften Speicher, bei beschädigter Datei oder bei Schreibfehler ist Execute gesperrt (`STATE_STORE_REQUIRED/FAILED`), vor dem PUT | `hardening.test.js` `persistence`, `state store` |
| **P1 Deployment** | `REVISION_INSTANCES` hat **keinen Default** mehr; ohne Angabe `INSTANCES_NOT_DECLARED`. Zusätzlich wird geprüft: exklusiver Instanz-Lock auf der Zustandsdatei (zweiter Prozess oder anderer Host auf demselben Speicher wird abgewiesen, verwaiste Sperre eines toten lokalen Prozesses übernommen), Cluster-Worker/PM2-Cluster. Replikate mit getrennten Datenträgern lassen sich so **nicht** erkennen; dort muss die Betriebsvorgabe (genau ein Replikat, Strategie „Recreate“) gelten | `deployment`-Test |
| **P1 UI im Browser** | Siehe `docs/REVISION-BROWSER-E2E.md` | Browser-Lauf mit gemockter API |
| **MIRROR** | `mirrorProven` ist entfernt. `MIRROR_RELEASE_AND_WORKING` ergibt immer `MIRROR_NOT_IMPLEMENTED`, es wird kein Nachweis ausgestellt, und ein RELEASE-Nachweis lässt sich nicht als MIRROR wiederverwenden | `mirror`-Test mit veraltetem Flag |
| Zusatz Audit | `GET /revision/unverified` zeigt gesperrte Items (nur Auditoren/Freigeber) | |

## 4. Verteilter Lock für Mehrinstanzbetrieb (Entwurf, nicht umgesetzt)

`shared.js` kapselt Nachweise, Locks und die Unverified-Liste hinter einer kleinen Schnittstelle. Für mehrere Instanzen müssen diese Methoden atomar über Instanzen hinweg arbeiten:

| Methode | Gemeinsamer Speicher |
|---|---|
| `acquire` / `renew` / `release` | Redis `SET lock:ws:item token NX PX ttl`; Verlängerung und Freigabe als Compare-and-Set bzw. Compare-and-Delete (Lua); oder DB-Zeile mit Unique-Key und Ablaufspalte |
| `consume` | Set-if-absent auf die Token-ID mit TTL |
| `intent` / `markUnverified` / `resolve` | gemeinsame Tabelle, die Neustarts überlebt (statt JSONL-Datei) |
| `issue` / `verify` | gemeinsames `REVISION_TOKEN_SECRET` |

Offen: Test mit zwei Instanzen gegen den gemeinsamen Speicher und ein Verfahren zum Freigeben gesperrter Items durch einen Operator. Bis dahin: genau eine Instanz, `REVISION_INSTANCES=1` bewusst gesetzt.

## 5. Sicherheit (weiterhin gültig)

Session-Authentifizierung; Autorisierung über die FM-Identität (`/users/@me`) gegen `releaseApprovers` (leer = niemand; `approvedBy` nur Notiz); CSRF-Guard (JSON + `X-Requested-With` + gleicher Origin); Tenant aus der Deployment-Konfiguration; Execute nur mit `policy.releaseTransition`; Vorschau-Nachweis (signiert, 10 Minuten, einmal verwendbar, gebunden an Benutzer, Item, Modus, Zielrevision, `planId`); Label per Regex validiert und XML-escaped; Journal ohne Header/Tokens; `/revision/journal` nur für Auditoren (alles) und Freigeber (eigene Einträge). Session-Secret nicht mehr im Code (`SESSION_SECRET`, in Produktion Pflicht; der alte Wert steht in der Git-Historie und gilt als kompromittiert).

Integration mit dem Release-Snapshot 20.10.2026: Lifecycle-Route in `routes/plm.js` und `data.pug` identisch; `data.js` 3 Storage-Pfadzeilen ohne Überschneidung; `app.js` Textkonflikt zu erwarten (require-/mount-Block, `session({...})` mit `sameSite: 'lax'` im Snapshot, hier ebenfalls gesetzt); `routes/landing.js` ändert die Token-Erneuerung bei gleicher `session.headers`-Form.

## 6. Konsistenz des Working-Inhalts: was die FM-API hergibt

Untersucht wurde, was aus dem Repo und seinen bisherigen API-Aufrufen als Änderungsmerkmal des **Working-Inhalts** belegbar ist. Es gab **keinen Tenant-Zugriff**.

| Merkmal | Quelle im Repo | Eignung |
|---|---|---|
| Item-JSON `GET /api/v3/workspaces/{ws}/items/{id}` mit allen Feldwerten | `routes/plm.js` `/details`, `contents/item.js` | belastbar, enthält den tatsächlichen Inhalt |
| `lastModifiedOn` / `lastModifiedBy` | `contents/item.js` (Zusammenfassung) | nur Hinweis: unklar, ob BOM-Änderungen es verändern; Anzeige für den Bediener, nicht als alleiniger Beleg |
| Versionsliste `/versions` (Working-Link, Lifecycle, Freigaben) | `contents/item.js` | zeigt Struktur, **nicht** den Inhalt |
| BOM `GET {link}/bom?depth=&revisionBias=working` (Kanten) | `routes/plm.js` `/bom` | belastbar für die Kanten (Kind, Menge, ...), Inhalte der Kinder nicht |
| ETag / Änderungszähler des Working-Inhalts | im Repo nirgends verwendet | **nicht belegt** |

Konsequenz: Der Fingerprint hasht den **Inhalt selbst** (Item-JSON und BOM-Kanten, sortiert, SHA-256). Das ist unabhängig davon, ob FM einen Änderungszähler anbietet. Grenzen: flüchtige Felder in der Item-JSON würden dauerhaft `STATE_CHANGED` auslösen (konfigurierbar über `contentIgnoreKeys`, im Tenant zu prüfen); Kind-Items der Stückliste werden nicht mitgeprüft; zwischen der letzten Prüfung im Lock und dem PUT bleibt ein kleines Zeitfenster, da keine bedingte Freigabe belegt ist. Ein Tenant-Test sollte zusätzlich prüfen, ob der Inhalt der entstandenen Release-Revision dem Fingerprint der Vorschau entspricht.

## 7. Testnachweise

| Lauf | Ergebnis |
|---|---|
| Vollständige Suite, Windows / Node 24, `npm ci` aus der committeten Lockfile | 321 Tests, 316 bestanden, 5 übersprungen (Live-Contract-Tests ohne API-Aufnahmen), 0 Fehler (Runde 3: 293; `main`: 236) |
| Davon `test/revision/*`: Policy, Planner, Nachweis, Batch, Unverified, Prozessabbruch, Neustart, Zustandsspeicher, Deployment, Lock, Working-Inhalt, MIRROR, Journal, Session-Secret, UI-Logik, Vault->FM-Ende-zu-Ende | 58 Tests, alle bestanden |
| Frischer Checkout (`git clone` des Branches, `npm ci --ignore-scripts`, `npm test`) | siehe PR-Kommentar zum Commit dieser Runde |
| CI (GitHub Actions, Linux, Node 22 und 24) | siehe Checks des PR |
| **Echter Browser** (Chromium 155 über Playwright) gegen die echte `/data`-Seite und die echten `/revision/*`-Routen, FM und `/plm/*` gemockt: Suche -> Preview -> Artikelübersicht -> Bestätigung -> Execute -> Readback bzw. Fehler | Schritte 1-8 bestanden, Details und Screenshots in `docs/REVISION-BROWSER-E2E.md`. Dabei gefunden und behoben: übersprungene Artikel zählten im Summary als erfolgreich (D1); die Preview zeigte eine offene Unverified-Sperre nicht (D3). Offen, nicht untersucht: Klick auf den Aktionstitel bei 1280x720 wird von einem Element überdeckt (D4) |

Nicht geprüft: echter Tenant, echter Connector, Ablauf eines Nachweises im Browser, Nebenläufigkeit über die Parallelanfragen der Seite hinaus.

Neue Testdateien dieser Runde: `hardening.test.js`, `e2e.test.js`, Hilfsdateien `connectorStandIn.js`, `crashChild.js`.

## 9. Phase 4 und 4.1: Live-Integrationsanalyse

**Phase 5: erste echte Beobachtung (LIVE-UI), LIVE-API weiterhin 0.** Vault und Fusion Manage wurden nach der Anmeldung des Benutzers ausschließlich lesend angesehen (Fensterbilder, nur Scrollen). Wichtigste Befunde: der Connector trägt das Vault-Revisionslabel und den Statusnamen als FM-Felder ein (`PDM_ITEM_REVISION`, `PDM_STATUS_NAME`); `PDM_SOURCE_TYPE` enthält die Build-Version (Vergleich jetzt nur über die Produktfamilie); der angemeldete Vault führt für den Artikel **keinen** Verknüpfungsstatus, das Paar ist also nicht als connector-synchronisiert belegt. Details: `docs/VAULT-FM-EVIDENCE.md`. Es wurde nichts angelegt, geändert oder synchronisiert.

Die Ergebnisse sind in `docs/VAULT-FM-EVIDENCE.md` strikt getrennt in **LIVE** (0), **DOC** (Autodesk-Hilfe), **BIN** (statische Analyse der Connector-Dateien), **MOCK** (nur Nachbildungen) und **OPEN**. Matrix: 22 Punkte, 6 PASS (DOC+BIN, nicht live), 2 FAIL (korrigiert), 14 OPEN.

Phase 4.1, vier Findings:

| Finding | Änderung | Test |
|---|---|---|
| `PDM_ITEM_ID` / Identität | Vault-Adapter führt `itemId` (Pflicht) und optional `sourceType`/`sourceId`. Identität strikt: `masterId`, `itemId`, `vaultName` auf beiden Seiten vorhanden und gleich, sonst `CONNECTOR_IDENTITY_MISSING`/`IDENTITY_MISMATCH`. Quelltyp/Quell-ID per `connector.requireSourceIdentity` (Bedeutung OPEN) | `findings41.test.js` |
| `incrementRelease` | Aktive Freigabe nur bei `=== true`; unbekannt blockiert (`TRANSITION_RELEASE_UNPROVEN`), `false` blockiert; Ausnahme nur per ausdrücklicher Policy nach bestätigtem Vertrag | `findings41.test.js` |
| Vault-Zustand im Lock | `VAULT_CONTROLLED`: Neulesen des authentifizierten Vault-Zustands im Item-Lock direkt vor dem FM-PUT, Vergleich mit dem Preview-Zustand | `findings41.test.js` |
| Capture-Daten | `--raw` (lokal, `.gitignore`, echter Inhalt) getrennt von `--fixture` (nur Struktur, Leak-Gate); `FM_CAPTURE_SALT` für Vergleichsläufe | `contract.test.js` |
| Policy | `requireVaultEvidenceForRelease` je Tenant/Workspace: `MANUAL_FM_RELEASE` kann die Vault-Prüfung nicht umgehen | `findings41.test.js` |

Zugänge (Phase 4.1): Der Server auf Port 8080 ist eine PLM-UX-Extensions-Instanz für den Demo-Tenant `contelosuxdemo`; ihre Sitzung liegt nur im Browser des Benutzers und wird nicht angefasst. Der Chrome-Weg dorthin war technisch blockiert. Vom Vault-Client sind keine Anmeldedaten gespeichert; ein Server antwortet, ein Anmeldeversuch wurde nicht unternommen.

## 8. Offene Tenant-API-Tests (vor dem ersten Live-Lauf)

Vollständige Tabelle in `docs/VAULT-FM-FLOW.md`, Abschnitt 4C (Connector-Felder und -Form, `PDM_ITEM_VERSION`, neue Working-Version nach der Freigabe, beliebige Release-Labels und Berechtigung, historische Revisionen, flüchtige Felder, Änderungsmerkmale für BOM, bedingte Freigabe, Timeout-Verhalten des PUT).
Ablauf: isolierter Test-Tenant, schriftliche Freigabe, `REVISION_RELEASE_WRITES=true`, `REVISION_RELEASE_APPROVERS`, `REVISION_AUDIT_READERS`, `REVISION_INSTANCES=1`, `REVISION_STATE_PATH`, `SESSION_SECRET` nur dort.
