# Evidence-Matrix Vault -> Fusion Manage

Generisch, ohne Kunden- oder ERP-Bezug. Stand: Phase 5.2, 2026-10-20.

## 0. Ergebnis

**Erste echte Beobachtung (LIVE-UI): ja. Erste echte API-Antwort (LIVE-API): ja, aber nur die offene Vault-Liste.** Nach deiner Anmeldung habe ich Vault Professional 2026 und die Fusion-Manage-Artikelseite **ausschließlich lesend** angesehen (Fensterbilder der beiden geöffneten Fenster, Scrollen per Mausrad-Nachricht; keine Klicks, keine Eingaben, keine Anmeldedaten, keine Tokens, keine Cookies). Das sind echte Werte, aber **keine API-Antworten**: Antwortformen (JSON), Transition-Flags und Versionsliste bleiben OPEN. Bilder und Artikelwerte sind nicht im Repository (die Bilder sind gelöscht); es liegt nur eine bereinigte Formatdatei vor (`test/fixtures/evidence/live-ui-observation.json`).

Die zwei Fenster gehören zu **demselben Artikel**, sind aber **nicht nachweislich über den Connector verbunden** (Abschnitt 2, LIVE-UI).

## 1. Zugänge (Phase 4.1, nochmals geprüft)

| Zugang | Befund | Nutzbar? |
|---|---|---|
| Laufender Node-Server, Port 8080 | Gehört zu einer **PLM-UX-Extensions-Instanz** (Seitentitel „PLM UX Extensions“), konfiguriert für den Demo-Tenant `contelosuxdemo`. Ermittelt nur durch zwei unauthentifizierte GET-Aufrufe der öffentlichen Startseite (kein Cookie, keine Sitzung). Aus welchem Projektordner sie gestartet wurde, ist nicht ermittelt (mehrere Kopien des Projekts liegen auf dem Rechner) | **Nein.** Eine angemeldete Sitzung existiert nur im Browser des Benutzers. Ich lese keine Sitzungs-Cookies oder Tokens. Außerdem ist es ein Demo-Tenant ohne Vault-Connector, er könnte also höchstens FM-API-Formen (E12-E15), nicht die Connector-Fragen belegen |
| Chrome des Benutzers (Erweiterung verbunden) | Ein neuer eigener Tab konnte `http://localhost:8080/...` nicht laden („Frame is showing error page“), nach zwei Versuchen abgebrochen, Tab geschlossen | **Nein** (technisch blockiert) |
| Vault-Server | Der Vault-Client kennt vier Server (Verlaufsdaten). **Einer** antwortet auf Port 80 (IIS), die übrigen nicht. Letzter Benutzer im Verlauf: ein Administrator-Konto; es sind **keine Kennwörter oder Tickets gespeichert** und kein Windows-Anmeldeflag | **Nein.** Eine Anmeldung bräuchte das Kennwort; ich habe keinen Anmeldeversuch gemacht |
| Inventor 2026 mit Vault-Add-in | Läuft aktuell. Ob dort eine Vault-Sitzung offen ist, ist von außen nicht feststellbar. Zugriff nur über die Oberfläche der Arbeitssitzung des Benutzers | **Nur mit ausdrücklicher Freigabe** und einem benannten Testartikel; nicht ohne Weiteres |
| Vault-Client-Ordner | Enthält nur eine Lizenzmarkierung, keine Bibliotheken für einen Skriptzugriff | – |
| Connector-Laufzeitdaten | keine Logs auf diesem Rechner; der kopierte Serverordner enthält nur Programmdateien | – |
| FM-Konfiguration im Repo | `environment.js`: Tenant, Client-ID, Admin-Zugang leer | – |

### Phase 5: erneute Zugangsprüfung (nur Prozess- und Verbindungsstatus, keine Inhalte)

| Prüfung | Beobachtung | Folge |
|---|---|---|
| Vault Professional 2026 / Vault Explorer | kein Prozess; keine bestehende Verbindung zu einem der vier bekannten Vault-Server | keine Anmeldung vorhanden |
| Inventor 2026 mit Vault-Add-in | läuft; einzige Verbindung ist lokal (`127.0.0.1`); keine Verbindung zu einem privaten Server auf Port 80/443/8080/17090 | **keine aktive Vault-Sitzung** (Fensterinhalt nicht eingesehen) |
| Vault-Server | unauthentifiziert 403/404 | ohne Anmeldung nichts lesbar |
| Fusion Manage im Browser | keine Verbindung und kein Eintrag im lokalen Namens-Cache zu einem Fusion-Manage-Mandanten; der Mandantenname des Benutzers ist nicht bekannt. Browser-Verläufe und Cookies wurden nicht gelesen | kein erkennbarer authentifizierter Zugang |
| `localhost:8080` | nicht angefasst, nicht neu gestartet, keine alte Demo-Sitzung verwendet | – |

Ergebnis: **LIVE 0**, nichts gelesen, nichts verändert. Fehlende Voraussetzung: siehe `docs/VAULT-FM-LIVE-TEST.md`, Abschnitt 1.

### LIVE-API: erste echte Antworten (Vault REST, ohne Anmeldung erreichbar)

| Aufruf | Antwort | Bedeutung |
|---|---|---|
| `GET /AutodeskDM/Services/api/vault/v2/vaults` am Vault-Server des angemeldeten Clients | 200 ohne Anmeldung: genau **ein** Vault (`id`, `name` in Kleinschreibung, `guid`, Flags, `url`) | Die **GUID dieses Vaults ist identisch mit dem Wert `PDM Source ID` des FM-Artikels.** `PDM_SOURCE_ID` ist also die GUID des Quell-Vaults, nicht die des Items |
| `GET .../vaults/1/items?limit=1` | 401, `errorCode 106` („principal does not meet requirements“) | Item-Daten brauchen eine Anmeldung; ich bin dort stehen geblieben und habe nichts weiter abgefragt |

Es ist **keine** FM-API-Antwort. Der Vault-Name erscheint in FM mit großem Anfangsbuchstaben (`Vault`), im Vault in Kleinschreibung: ein Vergleich mit Groß-/Kleinschreibung würde diesen Artikel fälschlich blockieren (im Code korrigiert, E25).

### LIVE-FILE: Connector-Einstellungsdatei (Kopie der Server-Installation, Stand 14.11.2025, Passwort nicht gelesen)

* Vault-REST-Basispfad `AutodeskDM/Services/api/vault/v2`, Schema `http`; der Server antwortet dort (siehe LIVE-API). Das schließt den Basispfad aus E21.
* Ziel-Vault in dieser Datei: ein **anderer** Vault-Name (Beispiel-Vault), **nicht** der angemeldete Vault (`vault`). Diese Datei ist deshalb **kein Beleg**, dass ein Connector auf den angemeldeten Vault zeigt.
* Die Datei enthält weder FM-Mandant noch Workspace (nur `Env: Prod`); die Zuordnung Vault -> FM-Workspace liegt in den Eigenschaftsmappings, die im Vault-Client gepflegt werden. Der Zielworkspace ist daher **OPEN**.
* Weitere Werte: Agent-Port 7285, Rückmelde-Intervall für Änderungsmitteilungen 1 Minute. Es liegen keine Synchronisationsprotokolle auf diesem Rechner.

### Phase 5.2: Priorität 1 bis 3

| Priorität | Ergebnis | Klasse |
|---|---|---|
| 1. Angezeigter Vault-Artikel | Verknüpfungsfelder leer, Panel „nicht synchronisiert“: **nicht synchronisiert**. Ein bereits synchronisierter Artikel (Original oder anderer) wurde **noch nicht gefunden**: die Navigation übernimmt der Benutzer, sein Fenster zeigte noch denselben Artikel, das Edge-Fenster ist minimiert | OPEN |
| 2. Quell-Vault | `PDM Source ID` (FM) = GUID des angemeldeten Vaults (Vault-REST): **PASS** | LIVE-API + LIVE-UI |
| 2. Vault-Name | `Vault` (FM) gegen `vault` (Vault): gleich ohne Beachtung der Schreibweise: **PASS**, strikter Vergleich wäre FAIL | LIVE-UI + LIVE-API |
| 2. Item-ID gegen `PDM_ITEM_ID` | Vault-Item-ID nicht angezeigt/gelesen: **OPEN** (fehlende Werte zählen nicht als Übereinstimmung) | OPEN |
| 2. Master-ID, Item-Version | `PDM_MASTER_ID`, `PDM_ITEM_VERSION` in FM nicht gesehen: **OPEN** | OPEN |
| 2. FM-Erstellungsverlauf | nicht gelesen: **OPEN**. Ohne ihn bleibt „vom Connector erzeugt“ gegen „aus einem FM-Artikel kopiert“ unentschieden | OPEN |
| 3. Connector-Konfiguration | siehe LIVE-FILE: Basispfad bekannt, Ziel-Vault der Datei ist ein anderer, Mapping/Workspace nicht in der Datei; keine Sync-Protokolle vorhanden | LIVE-FILE, OPEN |

**Eindeutig synchronisiertes Paar: nicht gefunden.** Es gibt aber einen belastbaren Teilbeweis: Der FM-Artikel stammt aus **diesem** Vault (GUID). Ob er aus dem angezeigten Vault-Item stammt, ist offen.

### Phase 5.1: Auflösung der Zuordnung (Zwischenstand)

Ziel: das Paar eindeutig zuordnen (Connector-erzeugt oder aus einem anderen FM-Artikel kopiert) und den Zielworkspace dem angemeldeten Vault zuordnen.

| Frage | Stand | Klasse |
|---|---|---|
| Wurde der FM-Artikel vom Connector erzeugt? | **OPEN.** Die `PDM_*`-Felder sind ein Indiz, kein Beweis: Beim **Kopieren** eines FM-Artikels übernimmt FM die Feldwerte samt `PDM_*`. Entscheidend wäre der Verlauf des FM-Artikels (Ersteller, Erstellungsdatum) und der Abgleich von Vault-Item-ID und `PDM_ITEM_ID` | OPEN |
| Vault-Item-ID, Item-Version, Master-ID, Verknüpfungseigenschaften | **OPEN.** Die Vault-Oberfläche war nicht bedienbar (Fenster verdeckt, synthetische Mauseingabe vom Sicherheitssystem verweigert) | OPEN |
| `PDM_MASTER_ID`, `PDM_ITEM_VERSION`, Revisionsliste in FM | **OPEN.** Das Edge-Fenster wurde minimiert, bevor die restlichen Abschnitte gelesen waren | OPEN |
| Anzeigename gegen API-Feld-ID | **OPEN** (nur über Workspace-Verwaltung oder API) | OPEN |
| Gehört der FM-Workspace zum angemeldeten Vault? | **OPEN**: die Connector-Einstellung im Vault (Mandant, Workspace) wurde nicht gelesen | OPEN |
| Klassifizierung des Artikels | **nicht als synchronisiert klassifiziert** (Identitätsnachweise fehlen) | – |

Es wurde nichts verändert, gespeichert, synchronisiert oder freigegeben. Details zu den Beweisschritten: `docs/VAULT-FM-LIVE-TEST.md`, Abschnitt 1.

## 2. Trennung der Ergebnisse

Die Klassen werden nicht vermischt. Eine Aussage steht in der **ersten** zutreffenden Klasse, die sie wirklich belegt.

### LIVE-UI: echte Werte aus den geöffneten, angemeldeten Fenstern (keine API-Antworten)

Neutraler Testartikel: eine Kopie eines vorhandenen Teils (Bauteil, Revision A, „Work in Progress“). Quelle: Vault Professional 2026 (Server-Name im Statusbalken, Vault „Vault“, Benutzer Administrator) und Fusion Manage (Mandant: der öffentliche Demo-Mandant des Open-Source-Projekts, Workspace „Items“).

| Beobachtung | Vault | Fusion Manage |
|---|---|---|
| Identität | Nummer, Titel, Beschreibung, benutzerdefinierte Eigenschaften, Datum der letzten Änderung stimmen **mit FM überein** | gleiche Werte; „Source: Vault“ |
| Revision / Version | Revision A („Neueste“) | Kopfzeile `[REV:w]` = **Working-Version**, Kennzeichen „Unreleased“ und „Ausstehend“; keine Release-Revision sichtbar (Revisionsliste nicht geöffnet) |
| Lifecycle | Status „Work in Progress“ | Feld `PDM_STATUS_NAME` hat denselben Text |
| Connector-Felder in FM | – | `PDM Source Type` = Produkt **und Build** (Format `Adsk.Vault:<4 Zahlen>`), `PDM Source ID` = GUID, `PDM Vault Name`, `PDM Source Name` (beide gleich), `PDM_ITEM_ID` = Zahl, **`PDM_ITEM_REVISION` = Vault-Revisionslabel**, `PDM_STATUS_NAME` |
| nicht gesehen | – | `PDM_MASTER_ID`, `PDM_ITEM_VERSION` (nur 5 von 21 Formularabschnitten angesehen; „nicht gesehen“ heißt nicht „nicht vorhanden“) |
| Verknüpfung laut Vault | Felder „Fusion Manage Link State / Sync Status / Synced Date“ **leer**; das Fusion-Manage-Panel meldet, der Artikel sei **nicht synchronisiert** | – |
| Struktur | Stückliste und Verlauf nicht angesehen (Reiter nicht geöffnet) | Dateien 0, Stückliste 0, Verwendung 0, Verknüpfte Änderungen 0 |

Deutung (Schluss, nicht bewiesen): Die FM-Felder stammen aus einem Vault Connector (Quelltyp `Adsk.Vault`, Version passend zum Server), aber der **hier angemeldete Vault führt für diesen Artikel keinen Verknüpfungsstatus**. Möglich sind zum Beispiel ein anderer oder wiederhergestellter Vault-Datenbestand, ein zurückgesetzter Verknüpfungsstatus oder ein früherer Sync aus einer anderen Quelle. Ob Vault-Item-ID und `PDM_ITEM_ID` übereinstimmen, wurde nicht geprüft (die Vault-Item-ID ist in der Oberfläche nicht gezeigt). **Damit ist weder „gehören eindeutig zusammen“ noch „Connector hat den aktuellen Stand übertragen“ bewiesen.**

### DOC: offizielle Autodesk-Hilfeseiten (nicht live)
| ID | Aussage |
|---|---|
| D1 | Der FM-Ziel-Workspace muss revisionsgeführt sein und enthalten: `IMAGE`, `PDM_SOURCE_TYPE`, `PDM_SOURCE_ID`, `PDM_ITEM_ID`, `PDM_ITEM_VERSION`, `PDM_MASTER_ID`, `PDM_SOURCE_NAME`, `PDM_VAULT_NAME`, `SOURCE`. Bedeutung und Datentyp werden **nicht** beschrieben |
| D2 | Erster Sync: Abgleich über die Item-Nummer, Folge-Syncs über die Item-ID. Nur Items mit neuerer Vault-Version werden synchronisiert. Die BOM folgt der neuesten Vault-Version; manuell ergänzte FM-BOM-Zeilen und gepinnte Revisionslinks bleiben |
| D3 | Jeder Sync aktualisiert den FM-Datensatz auf die aktuelle Vault-Version. Die Revisionshistorie wird **nicht** übertragen. Sync kann durch einen Vault-Lifecycle-Wechsel ausgelöst werden. Die Seite unterscheidet nicht zwischen Working und Release und erwähnt keine Referenz-/Zukaufteile |
| D4 | Lifecycle-Mapping läuft von FM aus: Item zur Änderungsmitteilung hinzufügen, in einen gemappten Zustand bewegen, dann setzt Vault den Lifecycle-Status; Rückmeldung über einen Timer (`SyncChangeOrderInterval`) |

### BIN: Strings und Aufrufketten der installierten Connector-Dateien (statisch, nicht ausgeführt)
| ID | Aussage |
|---|---|
| B1 | Logtext „Vault item version is not latest, item sync has been skipped“: nur die neueste Vault-Version wird übertragen |
| B2 | Logtext „PDM Master Id mismatch with source entity…“: der Connector prüft `PDM_MASTER_ID` selbst |
| B3 | FM-Adapter ruft die Versionsliste mit Working-Flag ab (Fallback: Suche) und findet den „Released“-Zustand über `outgoingTransitions[].incrementRelease` und `toState` |
| B4 | FM-Client-Modell: `IncrementRelease`, `IncrementVersion`, `FromRelease`, `ToRelease`, `OverrideTargetRevision`, `QuickReleaseWorkspaces`, `LatestRelease`, `WorkingVersion`, `PropagateToWorking`, `RevisionBias`; Änderungsmitteilungen mit betroffenen Items |
| B5 | Vault-Seite: REST-Ressourcen `item-versions`, `file-versions`, `lifecycle-definitions`, `lifecycle-states`; BOM-Optionen `bomType`, `oneLevel`, `excludedBOMLinks`, `unassignedComponents`; `UpdateItemLifecycleStates`; Methode `MapRevision` |
| B6 | In den Connector-Dateien stehen sechs `PDM_*`-Namen: `PDM_ITEM_VERSION`, `PDM_MASTER_ID`, `PDM_SOURCE_ID`, `PDM_SOURCE_NAME`, `PDM_SOURCE_TYPE`, `PDM_VAULT_NAME`. `PDM_ITEM_ID` steht dort **nicht** (nur in der Doku, D1/D2) |

### MOCK: nur gegen Nachbildungen getestet, keine Aussage über die Wirklichkeit
Freigabe-PUT mit Readback; Unverified-Sperre, Neustart und Prozessabbruch; Inhalts-Hash; Mapping-Policy; Historienbericht; Vorschau-Nachweis; die **kanonische Form der Vault-Antwort** (`vaultAdapter.js`, eine Festlegung dieses Projekts, nicht die echte Vault-Antwort); das Flag `incrementRelease` in der Transitionsliste (im Mock gesetzt); die Form der Item-JSON mit `PDM_*`-Feldern; der Connector-Stand-in; der Browser-Ablauf (echter Browser, gemockte API); die Contract-Tests der Aufnahmewerkzeuge.

### OPEN: nur ein echter Request, eine echte Datei oder ein Test-Tenant klärt es
Siehe Matrix, alle Zeilen mit „OPEN“.

## 3. Matrix

Legende Ergebnis: **PASS** = dokumentiert (DOC) und mit den Connector-Dateien (BIN) vereinbar, nicht live. **FAIL** = eine bisherige Annahme dieses PRs wurde widerlegt (im Code korrigiert). **OPEN** = nicht belegt.

| ID | Vault-Quellwert | FM-Zielwert | Connector-Mapping | Nachweis | Ergebnis |
|---|---|---|---|---|---|
| E1 | Item-Identität (Master-ID, Item-ID, Item-Version, Quelle) | Felder `PDM_SOURCE_TYPE/ID/NAME`, `PDM_ITEM_ID`, `PDM_ITEM_VERSION`, `PDM_MASTER_ID`, `PDM_VAULT_NAME` | Workspace muss die Felder enthalten | DOC D1, BIN B6; LIVE-UI: sieben `PDM_*`-Felder sichtbar, `PDM_MASTER_ID` und `PDM_ITEM_VERSION` nicht gesehen | **PASS** (Namen); Bedeutung und Typ siehe E3, E4, E22 |
| E2 | Item-ID | `PDM_ITEM_ID` | Schlüssel für Folge-Syncs | DOC D1/D2; nicht in BIN B6 | **FAIL** der früheren Annahme (Feld fehlte). Korrigiert: `itemId` ist jetzt Pflicht-Identität, Vault-Adapter verwirft sie nicht mehr, ein fehlender oder abweichender Wert blockiert |
| E3 | Item-Master-ID | `PDM_MASTER_ID` | Connector prüft Übereinstimmung | BIN B2 | **OPEN** (Wert und Format live) |
| E4 | Item-Version (Zähler) | `PDM_ITEM_VERSION` | nur neuere Version wird übertragen | DOC D2, BIN B1 | **PASS** (nur die neueste Vault-Version wird übertragen); Datentyp **OPEN** |
| E5 | Revisionshistorie | – | wird nicht übertragen | DOC D3 | **PASS** (Historie kann nur gemeldet, nicht gespiegelt werden) |
| E6 | Vault-Revision (Label) | FM-Feld `PDM_ITEM_REVISION` und FM-Revision `[REV:w]` | Der Connector trägt das Vault-Label als **Feld** ein; die FM-Revision ist davon getrennt | LIVE-UI; BIN B5 (`MapRevision`) | **PASS** (Label als Feld, LIVE-UI); Zuordnung zu einem FM-**Release**-Label **OPEN** (keine Release gesehen). Code vergleicht das Feld als Sync-Evidenz |
| E7 | aktueller Vault-Stand | FM-Datensatz | Sync überschreibt | DOC D3 | **PASS** (Folge: Änderung zwischen Vorschau und Freigabe wird vom Inhalts-Hash erkannt) |
| E8 | Zielversion beim erneuten Sync | Working oder Release? | `working`, `isWorkingVersion`, `PropagateToWorking`; Doku unterscheidet nicht | BIN B3/B4 | **OPEN** |
| E9 | Vault-Lifecycle-Wechsel | FM-Item | löst nur einen Sync aus, keine FM-Freigabe | DOC D3 | **PASS** (der Connector gibt in FM nichts frei) |
| E10 | Vault-Lifecycle-Status | FM-Änderungsmitteilung | FM -> Vault über Änderungsmitteilung | DOC D4, BIN B5 | **PASS** |
| E11 | – | Item-Freigabe durch PLM_DEV | informiert Vault nicht | folgt aus E10 | **FAIL** der impliziten Annahme „FM-Freigabe genügt“. Korrigiert: Plan trägt `releaseKind`, `vaultFeedback: NONE`, Warnung |
| E12 | – | `GET .../items/{id}/versions` | gleicher Aufruf im Connector, Fallback Suche | BIN B3, Repo-Code | **OPEN** (Antwort live) |
| E13 | – | Item-Details, `lastModifiedOn/By` | – | Repo-Code | **OPEN** |
| E14 | BOM der neuesten Vault-Version | FM-BOM | Pins und manuelle Zeilen bleiben | DOC D2, BIN B4, Repo-Code | **OPEN** (Form von `edges` live) |
| E15 | – | Transition-Flags `incrementRelease`/`incrementVersion` | Connector erkennt „Released“ daran | BIN B3/B4 | **OPEN**: ob die vom Code genutzte Transitionsliste die Flags liefert, ist unbestätigt. Code: Freigabe nur bei `incrementRelease === true`, unbekannt blockiert, `false` blockiert |
| E16 | – | beliebiges `<release>`-Label, Länge | `OverrideTargetRevision` im Änderungsmitteilungs-Pfad | BIN B4; ein Forenbeitrag nennt eine Längenbegrenzung (nicht belastbar) | **OPEN** |
| E17 | – | Berechtigung für Freigabe (`edit_items`?) | – | – | **OPEN** |
| E18 | – | nächste Working-Version nach Freigabe: wer erzeugt sie? | `IncrementVersion`, `WorkingVersion` | BIN B4 | **OPEN** |
| E19 | – | bleibt die ältere Revision bei erneutem Sync unverändert? | `PropagateToWorking` | BIN B4 | **OPEN** |
| E20 | Referenz-/Zukaufteile | Teil der Connector-BOM? | BOM-Optionen vorhanden, gesetzte Werte unbekannt; Doku schweigt | BIN B5 | **OPEN** |
| E21 | Vault-Lesezugriff | – | REST-Ressourcen bekannt; Basispfad `AutodeskDM/Services/api/vault/v2` bestätigt; `vaults` offen, `vaults/{id}/items` verlangt Anmeldung (401) | BIN B5, LIVE-FILE, LIVE-API | **OPEN** (Basispfad PASS; Authentifizierungsverfahren und Item-Antwortform fehlen) |
| E22 | Quelltyp und Quell-ID | `PDM_SOURCE_TYPE`, `PDM_SOURCE_ID` | Quelltyp = Produkt **und Build** (`Adsk.Vault:<Version>`), Quell-ID = **GUID des Quell-Vaults** (E23) | LIVE-UI + LIVE-API | **FAIL** der naiven Gleichheitsannahme (die Build-Version ändert sich mit jedem Update). Korrigiert: Vergleich nur über die Produktfamilie vor dem `:`; die GUID bleibt exakt. Herkunft der GUID geklärt: Vault-Datenbank (E23) |
| E23 | Quell-Vault des FM-Artikels | `PDM_SOURCE_ID` | GUID des Quell-Vaults | LIVE-API (Vault `vaults`) + LIVE-UI | **PASS**: identisch mit der GUID des angemeldeten Vaults |
| E25 | Vault-Name | `PDM_VAULT_NAME` | FM `Vault`, Vault `vault` | LIVE-UI + LIVE-API | **FAIL** der Annahme „Namen sind gleich geschrieben“. Korrigiert: Vergleich ohne Beachtung der Schreibweise |
| E26 | Item-Paarung | `PDM_ITEM_ID`, `PDM_MASTER_ID`, `PDM_ITEM_VERSION` | Verknüpfungsstatus in Vault leer, Panel „nicht synchronisiert“ | LIVE-UI | **OPEN**: Werte (Nummer, Titel, Eigenschaften, Revision, Status) stimmen überein, aber Item-ID, Master-ID und Item-Version wurden nicht gegeneinander geprüft; die Verknüpfung ist nicht belegt |
| E24 | Struktur (BOM, Dateien) | FM: Stückliste 0, Dateien 0 | Der Connector synchronisiert normalerweise BOM und Anhänge | LIVE-UI (nur FM-Seite) | **OPEN** (Vault-Stückliste nicht angesehen) |

Zählung (26 Punkte): PASS 8 (E1 Namen, E4, E5, E6 Feld, E7, E9, E10, E23 Quell-Vault) · FAIL 4 (E2, E11, E22, E25; alle korrigiert) · OPEN 14 · LIVE-API: E21 und E23 (nur Vault-Liste, keine FM-API-Antwort).

## 4. Code-Änderungen aus Phase 4 und 4.1 (mit Regressionstests)

| Erkenntnis / Finding | Änderung | Test |
|---|---|---|
| E2 / Finding 1 | `itemId` kanonisch im Vault-Adapter (Pflicht), `sourceType`/`sourceId` optional. Identität strikt: `masterId`, `itemId`, `vaultName` müssen auf **beiden** Seiten vorhanden und gleich sein, fehlend ist `CONNECTOR_IDENTITY_MISSING` (nie stillschweigend gültig). Mit `requireSourceIdentity` zusätzlich Quelltyp und Quell-ID. Die Kern-Drei sind nicht abschaltbar | `findings41.test.js` |
| E15 / Finding 2 | Aktive Freigabe nur bei `incrementRelease === true`. Fehlt oder ist unklar (`undefined`, `null`, Text): `TRANSITION_RELEASE_UNPROVEN`. `false`: `TRANSITION_DOES_NOT_RELEASE`. Erst nach bestätigtem API-Vertrag darf eine Policy `allowUnflaggedReleaseTransition` setzen; ein gemeldetes `false` blockiert immer | `findings41.test.js` |
| Finding 3 | Im `VAULT_CONTROLLED`-Modus wird der Vault-Zustand **innerhalb des Item-Locks direkt vor dem FM-PUT** erneut über den Adapter gelesen und mit dem Preview-Zustand verglichen (`STATE_CHANGED`); Lesefehler blockiert | `findings41.test.js` (Aufrufanzahl 3, Änderung, Ausfall) |
| Finding 4 | `fm-capture.js` schreibt getrennt: `--raw` (Standard `captures/raw`, in `.gitignore`, enthält echten Inhalt, nur lokal) und `--fixture` (nur Struktur: Werte werden zu `<string>`/`<number>`, nur technische Feld-IDs, Flags, Revisionslabels und normalisierte Pfade bleiben). Ein Leak-Gate verweigert das Schreiben bei Freitext, E-Mail, Token, Tenant-Name. `FM_CAPTURE_SALT` macht Vorher-/Nachher-Läufe vergleichbar | `contract.test.js` (Struktur-Ausgabe, Leak-Gate, Ende-zu-Ende mit Stub, `.gitignore`, committete Fixtures nur Struktur) |
| Policy | `requireVaultEvidenceForRelease` (je Tenant/Workspace): ohne serverseitig verifizierten Vault-Zustand ist `MANUAL_FM_RELEASE` gesperrt (`VAULT_EVIDENCE_REQUIRED_BY_POLICY`) | `findings41.test.js` |
| E11 | `releaseKind`, `vaultEvidence`, `vaultFeedback` im Plan und in der UI-Zeile | `vault-evidence.test.js`, `ui.test.js` |
| Phase C | Client-Vaultdaten sind kein Nachweis; nur lesender Vault-Adapter | `vault-evidence.test.js` |

## 5. Phase D: Working nach Release

| Frage | Stand |
|---|---|
| 1. Wer erzeugt nach der FM-Freigabe die nächste Working-Version? | **OPEN** (BIN B4: `IncrementVersion`, `WorkingVersion`) |
| 2. Kann der Connector ein bereits freigegebenes FM-Item erneut aktualisieren? | **OPEN** (DOC D3 schweigt; BIN B3/B4 deuten auf die Working-Version) |
| 3. Bleibt die ältere Revision unverändert? | **OPEN** (BIN B4: `PropagateToWorking`) |
| 4. Rolle von Lifecycle und Änderungsmitteilungen | **PASS** (DOC D4, E9, E10) |
| 5. Unterschiedliche Revisionsschemata | teilweise **PASS** (E5: keine Historie), Mapping des Labels **OPEN** (E6); die Mapping-Policy deckt beides ab |

## 6. Gate: was fehlt, um LIVE-Nachweise zu erheben

Das Vorgehen steht still, bis **mindestens** eines der folgenden Pakete vorliegt. Details und Reihenfolge: `docs/VAULT-FM-LIVE-TEST.md`.

1. **Fusion Manage (lesend):** Name eines Test-Tenants, in dem der Vault Connector arbeitet; `ws` und `item` des neutralen Testartikels; ein Lese-Token, mit dem **du** `tools/revision-capture/fm-capture.js` ausführst (oder die Struktur-Fixtures daraus). Ein reiner FM-Lesezugriff genügt für E12-E15, E22 (Feldformen) und E17.
2. **Vault (lesend):** Basis-URL und Authentifizierungsart des Vault-REST-Zugangs mit einem Lesekonto, **oder** eine Ausgabe der Item-Eigenschaften desselben Testartikels (Master-ID, Item-ID, Nummer, Revision, Lifecycle-Status, Item-Version, Historie, Quelltyp, Quell-ID). Alternativ ausdrückliche Freigabe, den bereits geöffneten Vault-Zugriff in Inventor lesend über die Oberfläche zu betrachten.
3. **Benennung** des neutralen Artikels in beiden Systemen (Item-Nummer, FM-Link).
4. Für das spätere Schreibszenario zusätzlich: ein **isolierter** Test-Tenant, die schriftliche Freigabe einer aktiven Release-Transition und ein Konto, das im Connector-Test-Setup einen erneuten Sync auslösen darf.
