# Allgemeiner Ablauf Vault -> Fusion Manage (neutral, ohne Kunden- oder ERP-Bezug)

Dieses Dokument gehört zu PR #2. Es beschreibt die kontrollierte Ergänzung des **offiziellen Autodesk Vault Connectors** durch PLM_DEV.
Es gibt keine kundenspezifischen Annahmen, keine ERP-Anbindung und keine parallele Synchronisation.

## 1. Architekturprinzip

```
Vault  --(offizieller Connector, primäre Synchronisation)-->  FM-Item (Working-Version, PDM_*-Felder, BOM)
                                                                 |
                              PLM_DEV (nur Steuerung, liest zuerst): Revisions-Mapping, Sync-Prüfung,
                              Historienbericht, Vorschau-Nachweis, Freigabe-Transition, Readback
                                                                 |
                                                           FM-Release-Revision
```

* **Der Connector bleibt allein zuständig** für Anlegen und Aktualisieren der FM-Items, der Working-Version und der Stückliste.
  PLM_DEV schreibt keine Item-Felder, legt keine Items an und startet keinen Sync.
* **PLM_DEV schreibt genau eine Sache:** die Lifecycle-Transition, die eine Working-Version freigibt (gesperrt, mit Nachweis, siehe `docs/REVISION-REVIEW.md`).
* **Vault- und FM-Revision sind getrennte Größen.** Das FM-Label wird nie aus Vault übernommen, sondern über eine konfigurierbare Mapping-Policy abgeleitet.

## 2. Revisions-Mapping-Policy (je Tenant/Workspace)

```js
exports.revision = { policies: { default: {
  sequence: ['0', 'A', 'B', 'C'],                 // FM-Revisionsfolge, frei definierbar
  releaseTransition: '<transition id>',           // Pflicht für Execute
  revisionMapping: { type: 'ordinal', vaultSequence: ['1', '2', '3', '4'] },   // oder identity / table
  vaultReleasedStates: ['Released'],              // Vault-Lifecycle-Zustände, die als freigegeben gelten
  connector: { fieldMap: { masterId: 'PDM_MASTER_ID', itemVersion: 'PDM_ITEM_VERSION', vaultName: 'PDM_VAULT_NAME' } },
}}};
```

| Typ | Wirkung | Beispiel |
|---|---|---|
| `identity` (Standard) | Vault-Label = FM-Label | `A` -> `A` |
| `table` | explizite Zuordnung | `{ '-': '0', 'X': 'A' }` |
| `ordinal` | i-tes Vault-Label -> i-tes FM-Label der `sequence` | `1,2,3` -> `0,A,B` |

Ein Vault-Label ohne Zuordnung ergibt `UNMAPPED_VAULT_REVISION`, ein vom Aufrufer genanntes `targetRevision`, das dem Mapping widerspricht, `MAPPING_MISMATCH`.
FM-Labels außerhalb der `sequence` machen die Policy ungültig. Die Reihenfolgeregeln (kein Downgrade, kein Überspringen, Erstrevision) gelten unverändert auf der FM-Seite.

## 3. Ablauf für einen neutralen Testartikel (im Test `test/revision/e2e.test.js`, gegen Mocks)

| Schritt | Akteur | Erwartung |
|---|---|---|
| 1. Vault-Item `TEST-0001`, Revision `1`, Zustand „Work in Progress“ | Vault (Mock) | – |
| 2. Connector legt das FM-Working-Item an (Felder `PDM_*`) | **Connector-Stand-in (Mock)** | – |
| 3. Vorschau | PLM_DEV | BLOCK `VAULT_NOT_RELEASED`, kein Nachweis |
| 4. Vault gibt Revision 1 frei, Connector hat noch nicht nachgezogen | Vault | BLOCK `CONNECTOR_NOT_SYNCED` (`PDM_ITEM_VERSION` im FM veraltet) |
| 5. Connector zieht nach | Connector-Stand-in | Vorschau READY, Ziel `0` aus dem Mapping, Felder/BOM-Fingerprint sichtbar |
| 6. Execute mit Nachweis | PLM_DEV | `RELEASED`, Readback `[0]`, Fingerprint im Journal |
| 7. Wiederholung | PLM_DEV | `NOTHING_TO_WRITE`, kein zweiter Schreibzugriff |
| 8. Vault-Revision 2 | Vault/Connector | **ANGENOMMEN:** FM bietet eine neue Working-Version. Ohne sie: BLOCK `NO_WORKING_VERSION`, es wird nichts erfunden. Mit ihr: Release `A`, Release `0` unverändert |
| 9. Falsche Identität, fehlende Identität, ungemapptes Label, Konflikt mit Mapping | – | BLOCK mit eigenem Code, kein Schreibzugriff |
| 10. Bearbeitung des Working-Items nach der Vorschau | – | `STATE_CHANGED`, neue Vorschau zeigt neuen Fingerprint |
| 11. Vault-Historie `1,2,3`, FM leer | – | Historienbericht `MISSING_IN_FM`; Release von `B` blockiert (`FIRST_REVISION`), nichts wird übersprungen |
| 12. Referenz-/Zukaufteil fehlt in der Connector-Stückliste | PLM_DEV (Plan) | `CREATE`-Plan, **nichts geschrieben** |

Aufruf (API): `POST /revision/preview` mit `{ link, mode: 'RELEASE_TO_TARGET', vault: { masterId } }` ohne `targetRevision`.
**Seit Phase 4 zählen Vault-Angaben des Clients nicht mehr als Nachweis.** Der Server liest den Vault-Zustand selbst über einen authentifizierten, nur lesenden Vault-Adapter (`services/revision/vaultAdapter.js`); der Client nennt nur den Artikel (`masterId`). Weitere mitgesendete Werte werden nur **verglichen** (`CLIENT_VAULT_MISMATCH`). Ohne Adapter oder bei Lesefehler: `VAULT_EVIDENCE_REQUIRED`.
Jeder Plan trägt `releaseKind`: `MANUAL_FM_RELEASE` (kein Vault-Abgleich, Vault wird nicht informiert) oder `VAULT_CONTROLLED` (Vault-Zustand serverseitig gelesen). Die verifizierten Werte sind Teil der `planId`. Die `/data`-Seite besitzt keine Vault-Daten und führt nur manuelle FM-Freigaben aus (die Zeile im Protokoll nennt das).
Der Vault-Endpunkt und die Authentifizierung sind **unbestätigt** (docs/VAULT-FM-EVIDENCE.md, E21).

## 4. Belegstand: was ist was

> **Phase 4:** Die belegte Quellenlage (Dokumentation und statische Analyse, kein Live-Nachweis) steht in `docs/VAULT-FM-EVIDENCE.md` mit einer Evidence-Matrix. Die Tabelle C unten ist durch sie ersetzt bzw. präzisiert.

**A. Nachweislich funktionierende Connector-Synchronisation: nichts davon wurde ausgeführt oder live belegt.** Dokumentiert und mit den Connector-Dateien vereinbar (kein Live-Nachweis): der Connector überträgt nur die neueste Vault-Item-Version, keine Revisionshistorie, überschreibt den FM-Datensatz bei jedem Sync und gleicht zuerst über die Item-Nummer, danach über die Item-ID ab; FM -> Vault-Lifecycle läuft über Änderungsmitteilungen; der Connector gibt in FM nichts frei.
Bekannt ist nur aus der statischen Analyse der Connector-Dateien (nicht ausgeführt): Er synchronisiert Vault-Items, läuft rekursiv über die Item-Stückliste und schreibt Identitätsfelder (`PDM_MASTER_ID`, `PDM_SOURCE_ID`, `PDM_SOURCE_TYPE`, `PDM_VAULT_NAME`, `PDM_ITEM_VERSION`). Die tatsächlichen BOM-Optionen sind ungeklärt.
Der „Connector-Stand-in“ in den Tests ist ein Mock und beweist nichts über den Connector.

**B. Implementierte PLM_DEV-Funktionalität (getestet gegen Mocks, nicht gegen einen Tenant):**
Mapping-Policy, Sync-Prüfung (Identität, Vault-Zustand, Item-Version), Historienbericht (nur lesend), Working-Content-Fingerprint (Felder und BOM), Vorschau-Nachweis, gesperrte Freigabe mit Readback, Unverified-Sperre mit dauerhaftem Zustand, Referenzteil-Ergänzung als reine Planung.

**C. Noch nicht bestätigtes API-/Connector-Verhalten:**

| # | Offene Frage | Auswirkung |
|---|---|---|
| 1 | Schreibt der Connector genau die Felder aus `fieldMap`, und in welcher JSON-Form liefert FM sie? | Sync-Prüfung blockiert sonst mit `CONNECTOR_IDENTITY_MISSING` |
| 2 | Aktualisiert der Connector `PDM_ITEM_VERSION` bei jedem Sync? | Voraussetzung für `CONNECTOR_NOT_SYNCED` |
| 3 | Entsteht nach einer FM-Freigabe eine neue Working-Version, und wer löst sie aus (Connector, Änderungsmitteilung)? | Schritt 8; heute blockiert PLM_DEV ohne Working-Version |
| 4 | Akzeptiert `<release>` beliebige Labels? Welche Berechtigung wird gebraucht? v1 vs. v3? | Freigabe selbst |
| 5 | Lassen sich historische FM-Revisionen erzeugen? (Annahme: nein, nur über echte Transitionsfolge) | Historie kann nur berichtet, nicht nachgebildet werden |
| 6 | Enthält die Item-JSON flüchtige Felder, die den Fingerprint bei jedem Lesen ändern? (`contentIgnoreKeys`) | sonst dauerhaft `STATE_CHANGED` |
| 7 | Bewirkt eine BOM-Änderung ein neues `lastModifiedOn`? Gibt es einen belastbaren Änderungszähler? | Der Fingerprint hasht deshalb den Inhalt selbst |
| 8 | Gibt es eine bedingte Freigabe (If-Match o. ä.)? | Zwischen letztem Lesen und PUT bleibt ein kleines Zeitfenster |
| 9 | Inhalt der Kind-Items einer Stückliste wird nicht mitgeprüft (nur die Kanten) | bewusste Grenze |
| 10 | Timeout beim PUT: wurde ausgeführt oder nicht? | bestimmt, wie streng die Unverified-Sperre sein muss |

> **Phase 4.1:** Policy-Schalter je Tenant/Workspace: `requireVaultEvidenceForRelease` (Connector-verwaltete Workspaces: keine manuelle FM-Freigabe ohne verifizierten Vault-Zustand), `connector.requireSourceIdentity` (Quelltyp/Quell-ID vergleichen), `allowUnflaggedReleaseTransition` (nur nach bestätigtem API-Vertrag). Freigabe nur mit nachweislich releasender Transition (`incrementRelease === true`). Im `VAULT_CONTROLLED`-Modus wird der Vault-Zustand im Item-Lock direkt vor dem FM-PUT erneut gelesen. Live-Test-Plan: `docs/VAULT-FM-LIVE-TEST.md`.

## 5. Die sechs Themenbereiche

| Bereich | Zuständig | Stand |
|---|---|---|
| 1. Vault-Items <-> FM-Artikel | Connector | PLM_DEV prüft nur die Identität (`PDM_*`), legt nichts an |
| 2. Working-Versionen | Connector | PLM_DEV prüft Aktualität (`PDM_ITEM_VERSION`) und friert den geprüften Inhalt per Fingerprint ein; kein Schreiben |
| 3. Revisionen / Folgen | PLM_DEV | Mapping-Policy + Revisionsfolge je Tenant/Workspace, Freigabe mit Readback (Mock-getestet) |
| 4. Lifecycle / Transitions | PLM_DEV | Transition nur aus der Policy (`releaseTransition`), Vault-Zustand muss „freigegeben“ sein |
| 5. Stücklisten, Referenz-/Zukaufteile | Connector (BOM), PLM_DEV (Plan) | BOM-Kanten sind Teil des Fingerprints; fehlende Referenzteile nur als Ergänzungsplan |
| 6. Vorhandene Revisionen und Historie | PLM_DEV (Bericht) | Vergleich Vault-Historie gegen FM-Releases; keine Nachbildung, `MIRROR_RELEASE_AND_WORKING` ist nicht implementiert |

## 6. Grenzen, die bewusst bestehen bleiben

* Keine konkurrierende Synchronisation: PLM_DEV synchronisiert nie.
* `MIRROR_RELEASE_AND_WORKING` ist nicht implementiert und lässt sich durch keine Konfiguration freischalten.
* Mehrinstanzbetrieb ist für Releases gesperrt (siehe Reviewbericht).
* Alles hier ist gegen Mocks belegt. Der erste echte Lauf gehört in einen isolierten Test-Tenant mit schriftlicher Freigabe.
