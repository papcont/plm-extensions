# Live-Test Vault -> Fusion Manage: Testziel, Lese-Checkliste, Schreibszenario

Generisch. Ergänzt `docs/VAULT-FM-EVIDENCE.md`. Dieses Dokument legt nur fest, **was** gelesen und später getestet wird; ausgeführt wurde davon nichts.

## 1. Stand und Gate (Phase 5.1)

**Stand:** Vault Professional 2026 und Fusion Manage waren angemeldet. Der erste LIVE-UI-Vergleich hat stattgefunden (`docs/VAULT-FM-EVIDENCE.md`, Abschnitt 2): Werte, Revision und Status des Artikels stimmen überein, die FM-Felder zeigen einen Vault Connector als Quelle, aber der angemeldete Vault führt für den Artikel keinen Verknüpfungsstatus. **Das Paar ist nicht als Connector-verknüpft belegt** und wird nicht als synchronisiert klassifiziert, solange Identitätsnachweise fehlen. LIVE-API bleibt 0.

Die Anmeldung ist damit **keine** offene Voraussetzung mehr. Offen sind die folgenden, ausschließlich lesenden Beweisschritte:

| # | Beweisschritt (nur lesen) | Entscheidet | Stand |
|---|---|---|---|
| 1 | Vault: Item-ID, Item-Version, Master-ID (falls angezeigt), Verknüpfungseigenschaften (Reiter „Verlauf“, Eigenschaftsdialog des Artikels) | exakter Vergleich mit `PDM_ITEM_ID` und `PDM_ITEM_VERSION` | **OPEN**: die Vault-Oberfläche war nicht bedienbar (Fenster verdeckt; synthetische Mauseingabe wurde vom Sicherheitssystem verweigert und nicht umgangen) |
| 2 | Vault: Reiter „Stückliste“ | BOM-Vergleich | **OPEN** (gleicher Grund) |
| 3 | FM: Formularabschnitte 6 bis 21 mit `PDM_MASTER_ID`, `PDM_ITEM_VERSION`; Revisionsliste; Verlauf mit Ersteller und Erstellungsdatum | „vom Connector erzeugt“ oder „aus einem anderen FM-Artikel kopiert“ (beim Kopieren übernimmt FM die Feldwerte, auch die `PDM_*`-Felder) | **OPEN** (Edge-Fenster wurde minimiert) |
| 4 | Anzeigename gegen API-Feld-ID | die UI zeigt Beschriftungen; die Feld-IDs sieht man nur über die Workspace-Verwaltung oder die API | **OPEN** |
| 5 | Zielworkspace: Connector-Einstellung im Vault (Mandant und Workspace) gegen den FM-Workspace des Artikels | gehört der FM-Workspace zum angemeldeten Vault? | **teilweise**: Der FM-Artikel stammt aus **diesem** Vault (GUID gleich, LIVE-API); die Connector-Einstellungsdatei der Server-Kopie nennt einen anderen Vault und enthält kein Mapping; Workspace-Zuordnung **OPEN** |
| 6 | Falls 1-5 keine Zuordnung ergeben: anderer Artikel, dessen Verknüpfungsstatus in Vault gefüllt ist (Spalten „Fusion Manage Link State/Sync Status“ in der Artikelliste) | echtes, eindeutiges Paar | **OPEN** |

**Was dafür nötig ist (eine Handlung von dir):** Vault- und Edge-Fenster sichtbar im Vordergrund lassen und die Reiter bzw. Abschnitte selbst öffnen, oder mir ausdrücklich erlauben, das Vault-Fenster nach vorn zu holen und Reiter anzuklicken (das Sicherheitssystem verlangt dafür eine Berechtigungsregel von dir). Ich nehme danach nur Fensterbilder auf; Speichern, Bearbeiten, Synchronisieren und Transitionen bleiben ausgeschlossen.

### Voraussetzungen für das spätere Schreibszenario (Phase W, unverändert)

| # | Voraussetzung | Wer |
|---|---|---|
| W-a | Isolierter Test-Tenant, kein Produktivsystem | du |
| W-b | Schriftliche Freigabe der aktiven Release-Transition (W3) und von W6 | du |
| W-c | Ein Weg, den Connector-Resync gezielt auszulösen und seinen Status zu sehen | du |

## 2. Testziel

Ein **neutraler** Vault-Artikel und der vom Connector erzeugte korrespondierende FM-Artikel (gleiche Item-Nummer), im Test-Tenant, ohne Kunden- oder ERP-Bezug.

## 3. Phase R: ausschließlich lesen

Reihenfolge: erst Vault, dann FM, dann Vergleich. Jeder Wert wird mit Quelle und Zeitpunkt festgehalten. Keine Anlage, keine Änderung, keine Transition, kein Sync-Auslösen.

| # | Was | Quelle Vault | Quelle FM | Vergleich / Erwartung | Schließt |
|---|---|---|---|---|---|
| R1 | Identität | Master-ID, Item-ID, Item-Nummer, Vault-Name | Felder `PDM_MASTER_ID`, `PDM_ITEM_ID`, `PDM_VAULT_NAME`, Item-Nummer | jeweils gleich; Wert **und Datentyp** notieren | E1, E3 |
| R2 | Quelle | Quelltyp, Quell-ID (falls ausgegeben) | `PDM_SOURCE_TYPE`, `PDM_SOURCE_ID`, `PDM_SOURCE_NAME` | Bedeutung klären; erst dann `requireSourceIdentity` erwägen | E22 |
| R3 | Version und Label | Item-Version (Zähler), Revisionslabel, Historie | `PDM_ITEM_VERSION`, Versionsliste (`/versions`) | Welche Größe ist `PDM_ITEM_VERSION`: Zähler oder Label? Wird das Vault-Label irgendwo in FM geführt? | E4, E6 |
| R4 | Working und Lifecycle | Lifecycle-Status | Working-Version vorhanden? Lifecycle-Titel; vorhandene Transitionen **mit Flags** (`incrementRelease`, `incrementVersion`) | Liefert die vom Code genutzte Transitionsliste die Flags? | E12, E15 |
| R5 | Vorhandene Releases | Historie | Releases mit Label und Link, Inhalt (Item-JSON) der Releases | Welche Releases existieren schon, wie benannt? | E5, E8 |
| R6 | BOM | Vault-BOM (Kinder, Mengen; Referenz-/Zukaufteile gesondert vermerken) | Working-BOM und Release-BOM (`edges`) | Gleiche Kinder und Mengen? Fehlen Referenz-/Zukaufteile? | E14, E20 |
| R7 | Sync-Status | Link-Status/Sync-Status im Vault | Änderungsdatum der FM-Working-Version | Ist FM auf dem aktuellen Vault-Stand? | E7 |
| R8 | Änderungsinfo | – | `lastModifiedOn/By` der Working-Version; ändert eine BOM-Änderung das Datum? (nur lesend beobachtbar, wenn zwei Aufnahmen vor/nach einer ohnehin geplanten Änderung existieren) | zeigt, ob der Inhalts-Hash nötig bleibt | E13 |
| R9 | Berechtigung | – | Berechtigungsliste des Lese-Benutzers | Name der Freigabe-Berechtigung | E17 |

FM-Seite: `FM_CAPTURE_SALT=<fester Wert> FM_TENANT=... FM_TOKEN=... node tools/revision-capture/fm-capture.js --ws <id> --item <id> --raw captures/R1 --fixture test/fixtures/live`. Die Rohdaten in `captures/` bleiben lokal (`.gitignore`); nur die Struktur-Fixtures dürfen in den Branch.

Abnahme von Phase R: Tabelle in `docs/VAULT-FM-EVIDENCE.md` wird zeilenweise von OPEN auf **LIVE-PASS** oder **LIVE-FAIL** gesetzt; jede widerlegte Annahme führt zu einer Code-Korrektur mit Contract-Test. Erst danach Phase W.

## 4. Phase W: Schreibszenario (erst nach gesonderter Freigabe, nur isolierter Test-Tenant)

`Vault Item -> FM Working -> FM Release 0 -> neue Vault-Version -> Connector-Resync -> FM Working -> FM Release A`

| # | Schritt | Auslöser | Aufnahme danach (`fm-capture.js`, gleiche `FM_CAPTURE_SALT`) | Erwartung / Prüfung |
|---|---|---|---|---|
| W1 | Vault-Item liegt vor, Connector hat FM-Working erzeugt (Ausgangslage aus Phase R) | – | `captures/W1` | Identität und `PDM_ITEM_VERSION` stimmen |
| W2 | Vorschau der Release-Transition in PLM_DEV (`VAULT_CONTROLLED` oder, wenn kein Vault-Adapter, `MANUAL_FM_RELEASE`) | PLM_DEV (nur lesend) | – | `READY`, Transition `releaseProven: true`, Inhalts-Hash notiert |
| W3 | **Aktive Freigabe** auf Revision `0` | PLM_DEV, **nach schriftlicher Freigabe** | `captures/W3` | Readback bestätigt `0`; Inhalt von Release 0 entspricht dem Hash aus W2 (Vorher-/Nachher-Vergleich der Item-JSON); Vault-Lifecycle unverändert (E11) |
| W4 | Neue Vault-Version (Änderung am Vault-Item) | Vault | – | Vault-Item-Version steigt |
| W5 | Connector-Resync | Connector | `captures/W5` | **Kernprüfung:** Release `0` (Link, Label, Item-JSON, BOM) bleibt **byte-gleich** gegenüber W3 (`diff captures/W3/fm-item-release-0.json captures/W5/fm-item-release-0.json`, ebenso `fm-bom-release-0.json`, `fm-versions.json` ohne Änderung der Release-Zeile). Beobachten: Wohin schreibt der Connector (Working-Version? neue Working-Version? Fehler?), Sync-Status, E8/E18/E19 |
| W6 | Zweite aktive Freigabe auf Revision `A` | PLM_DEV, **nach schriftlicher Freigabe** | `captures/W6` | Readback `[0, A]`; Release `0` weiterhin unverändert |
| W7 | Wiederholung von W6 | PLM_DEV | – | `NOTHING_TO_WRITE`, kein zweiter Schreibzugriff |

Abbruchkriterien: jede Abweichung von Release `0` in W5/W6 (dann **kein** weiterer Schritt, Befund festhalten), unerwartete Schreibwirkung im Vault, fehlende Working-Version nach W3 (dann ist E18 beantwortet und W5/W6 entfallen oder werden angepasst).

## 5. Was ausdrücklich nicht passiert

* Keine Anmeldung ohne vorhandene Zugangsdaten, kein Erraten von Kennwörtern, kein Auslesen von Sitzungs-Cookies oder Tokens fremder Programme.
* Keine Lifecycle-Transition, kein Item-Update, kein Anlegen von Datensätzen vor der gesonderten Freigabe.
* Keine Rohdaten im Repository; nur Struktur-Fixtures.
