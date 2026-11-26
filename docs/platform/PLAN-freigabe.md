# Plan: Freigabewesen vereinfachen (Vorlage contelosuxdemo)

Stand 26.11.2026, nach Runde 5 (Befunde aus Runde 1 FREIGABE-001…014, Runde 2 FREIGABE-R2-001…009, Runde 3 FREIGABE-R3-001…009, Runde 4 FREIGABE-R4-001…005 eingearbeitet; Runde-5-Befunde FREIGABE-R5-001…005 vom Host eingearbeitet, **nicht mehr unabhängig geprüft**). Grundlage: `docs/platform/ANALYSE-freigabewesen.md`. Repo `wt-main` (Branch `feature/platform-shell`), Pilot contelosuxdemo.

## 1. Ziel

Ein Teil oder eine Baugruppe wird in **einem Ablauf** freigegeben, statt Datensatz, betroffene Items, Lebenszyklus und Revision einzeln zu pflegen. Beispiel heute: LCO-000009 mit 185 Items ohne Übergang und Revision, seit Wochen in „Creation“.

Erfolg ist erreicht, wenn
- eine Erstfreigabe von 1 bis 200 Items aus der Startseite in höchstens drei Klicks je Stücklistenebene angelegt und freigegeben ist (Auswahl → Prüfen → „Freigeben“; eine Ebene, wenn FM Eltern und Kinder gemeinsam freigibt, siehe B4),
- eine Änderung an freigegebenen Teilen mit Freigebern eingereicht ist und Freigeber sie aus „Meine Freigaben“ ohne Umweg über Fusion Manage freigeben oder zurückgeben,
- Lebenszyklus und Revision nie mehr von Hand je Item gesetzt werden müssen (Abweichung bleibt möglich).

## 2. Entscheidungen des Nutzers (26.11.2026)

| Nr. | Frage | Entscheidung |
|---|---|---|
| F1 | Wer gibt frei? | je nach Fall: **Erstfreigabe** (alle Items noch nie freigegeben) direkt durch die anlegende Person; **Änderung** (mindestens ein Item schon freigegeben, auch gemischte Auswahl) mindestens eine zweite Person aus `APPROVERS` |
| F2 | Standardweg | **nur Lean Change Order** (WS 1033) für Erstfreigabe und Änderung; Quick Release nur noch für den automatischen Vault-Abgleich; Change Order und Change Request bleiben in FM, werden auf der Startseite nicht mehr angeboten |
| F3 | Revision | **automatisch**: Erstfreigabe w → A, Änderung nächster Buchstabe; in der Tabelle änderbar, Abweichung markiert |
| F4 | ERP | bleibt bei LCO-Status **„Approved“** über den bestehenden Webhook (`settings/custom.js` `leanChangeOrderWebhook.transitionIds` 1778, 1787, 1789 = alle drei Übergänge nach „Approved“), unverändert |
| – | Mandant | contelosuxdemo als Vorlage; „VIES Freigabe“ (934, 0 Datensätze) bleibt außen vor |
| – | Grundsatz | Harmonia schreibt nie selbst; geschrieben wird nur auf Klick mit dem Token der angemeldeten Person (wie Plan Harmonia E4) |

## 3. Ausgangslage (geprüft)

- **LCO-Workflow (1033):** Zustände Creation, Review, Performing Change, Approved, Closed, Cancelled, Template. Übergänge u. a. „Perform Direct Approval“ (Creation → Approved, Berechtigung Approval), „Submit to Approvers“ (Creation/Performing Change → Review), „Approve“ (Review-Schleife), „Upon (final) Approval“ (System, Review → Approved), „Set Complete & Release Items“ (Performing Change → Approved), „Return“, „Set default Lifecycle actions“ (Selbstübergang, Aktionsskript 1047). Felder u. a. `TITLE`, `DESCRIPTION`, `APPROVERS`, `APPROVAL_TYPE`, `PURPOSE`, `ROOT_CAUSE`, `CHANGE_SUMMARY`. Reiter: Betroffene Items (`LINKEDITEMS`), Dateien, Workflow.
- **Lebenszyklus der Items (57):** revisionsgesteuert. Unfreigegeben: „To Pre-Release“ (Unreleased → Pre-Release, keine neue Revision) und „Release“ (Unreleased → Released, neue Revision); freigegeben: „Revise“ (Released → Released, neue Revision). Alle mit `overrideTargetRevision : MANUAL`.
- **Fehler im Standardskript:** `setLifecycleActions()` setzt „To Pre-Release“ bzw. „Design Revision“; „Design Revision“ (Pre-Release → Pre-Release) gibt es zwar, ist aber für LCO 1033 nicht freigeschaltet. Deshalb hilft der Übergang heute kaum. **S0 (26.11.2026) hat weitere Annahmen dieses Plans widerlegt, u. a. „Pre-Release → Released“; „Änderung per LCO“ war gesperrt und ist auf contelosuxdemo inzwischen freigeschaltet (Revise, Production Revision für 1033); siehe `docs/platform/S0-ERGEBNIS-freigabe.md`, Abschnitt „Auswirkungen auf den Plan“. B4/B6/B7 werden nach Entscheidung des Nutzers nachgezogen.**
- **Revision per Sammel-PATCH ist im Mandanten erprobt:** dasselbe Skript schreibt `PATCH …/views/11/affected-items` mit `[{ __self__, linkedFields : [], toRelease }]` und prüft Anzahl und Fehlerliste der Antwort.
- **Übergang je Item:** `PUT <affected-item-link>` mit `{ linkedFields, targetTransition : { link } }` (heute `routes/plm.js /update-managed-item`).
- **Sicherheitsbefund:** Das Aktionsskript enthält APS-Client-ID und -Secret im Klartext; jeder mit Lesezugriff auf die Workflow-Definition sieht sie. Werte werden hier bewusst nicht wiedergegeben.
- **Vorhandene Bausteine und ihre Grenzen:** Anlage-Endpunkt `/shell/actions` (`services/ai/agent/actions.js`) kennt nur `create`/`attach` mit höchstens 10 Kontext-Items; Prüfregeln R1/R2/R5 in `check_data_quality` arbeiten mit begrenzten Listen; „Meine Aufgaben“ (`insertMOW`) filtert clientseitig nach Workspace-Namen; der generische Workflow-Dialog erzwingt Pflichtkommentare nur optisch.

## 4. Teil A: Zuschnitt in Fusion Manage (nur contelosuxdemo)

**Vorbedingung für alle Skriptänderungen (FREIGABE-014):** Das Klartext-Secret ist entfernt und vom Nutzer im APS-Portal erneuert. Solange das nicht erfolgt ist, ist S3 gesperrt; der Plan liefert dafür nur die Empfehlung und die Prüfung. Erst danach wird die Workflow-Definition gesichert (`GET /api/rest/workflows/1033.json` nach `data/contelosuxdemo/backups/`, gitignored). So enthält keine Sicherung Zugangsdaten. Jede Änderung erst nach ausdrücklicher Freigabe durch den Nutzer.

- **A1 Standard-Lebenszyklus korrigieren (FREIGABE-R2-007):** `setLifecycleActions()` setzt je **Quellzustand** den in S0 belegten Übergang: Unreleased → „Release“, Released → „Revise“, Pre-Release → der in S0 aus der Lebenszyklus-Definition ermittelte Freigabe-Übergang. Gibt es für einen Zustand keinen belegten Übergang, setzt das Skript nichts (kein gemeinsamer Ersatzwert). Wirkt auch für Nutzer, die direkt in FM arbeiten.
- **A2 Regel F1 in FM erzwingen (FREIGABE-006):** Validierungsskript auf „Perform Direct Approval“: abgelehnt, wenn keine Items eingetragen sind oder ein betroffenes Item laut **Lebenszyklus-Zustand** bereits freigegeben ist (Released, bzw. Revision ≠ Arbeitsstand), unabhängig davon, welche Übergänge FM gerade anbietet. Validierung auf „Submit to Approvers“: `APPROVERS` nicht leer und nicht nur die anlegende Person. Dieselbe Regel nutzt der Assistent (B4).
- **A3 Zugangsdaten aus dem Skript:** Secret im APS-Portal erneuern (durch den Nutzer), Vault-Abgleich auf einen Weg ohne Klartext-Secret umstellen (eigenes Folgevorhaben). Abnahme prüft, dass keine Sicherung, Operation, Logdatei oder Konfigurationskopie Zugangsdaten enthält.
- **A4 Change Order/Change Request:** bleiben unverändert in FM; nur die Startseite bietet sie nicht mehr an (F2).

## 5. Teil B: Freigabe-Assistent auf der Startseite

### B1 Einstieg
„Freigeben …“ in der Leiste „Jetzt zu tun“ am geöffneten Item (Rolle `items`) und als **eigener Button `#hm-sel-release` in der Auswahlleiste** (FREIGABE-R3-008). Die Auswahlleiste übergibt die vollständige Mehrfachauswahl (`homeMulti`, sonst `homeSelection`), die Leiste „Jetzt zu tun“ das geöffnete Item. Über 200 markierte Teile: Meldung, keine Ansicht. Öffnet eine Freigabe-Ansicht in der Mitte (statt Viewer/Stückliste), keine neue App. „Starten …“ der Shell öffnet für `lco-release` dieselbe Ansicht statt des Anlage-Dialogs.

### B2 Umfang bestimmen (FREIGABE-013)
- Startmenge: geöffnetes Item bzw. Auswahl.
- Schalter „Unfreigegebene Positionen der Stückliste mitnehmen“ (Standard an): **vollständige** Stückliste je Startitem (alle Ebenen, Paging bis `totalCount` bzw. bis die Antwort als vollständig bestätigt ist), Item-Links **dedupliziert**, Eltern-Kind-Kanten gespeichert; nur Items im Zustand Unreleased/Pre-Release werden mitgenommen.
- Grenze 200 **eindeutige** Items **nach** vollständiger Umfangsberechnung (Startmenge darf selbst bis zu 200 Items haben, FREIGABE-R2-001); darüber Hinweis und Abbruch vor jedem Schreibzugriff. Ist die Vollständigkeit der Stückliste nicht bestätigt, wird nicht geschrieben.
- Items mit offenem LCO (Reiter Change-Prozesse) werden markiert und standardmäßig ausgelassen. Die Change-Prozesse je Item liest die Vorprüfung **vollständig** (eigene Abfrage mit Paging bis bestätigter Vollständigkeit, nicht der auf 50 begrenzte Harmonia-Helfer `get_change_processes`); ist die Liste nicht vollständig lesbar, gilt das Item als blockiert („nicht vollständig geprüft“), FREIGABE-R5-003.
- **Ausschlüsse (FREIGABE-R3-004):** Die Person darf weitere Items abwählen. Die endgültige Auswahl wird mit den Kanten aus B2 erneut gegen R5 geprüft: Ein abgewähltes oder gesperrtes unfreigegebenes Kind sperrt alle seine Eltern in der Auswahl (mit Grund).
- **Leerer Umfang (FREIGABE-R2-005):** Bleibt nach Auslassungen und Sperren kein schreibfähiges Item übrig, bricht der Server vor dem Anlegen des LCO mit konkreter Meldung ab; es entsteht kein leerer LCO.

### B3 Vorprüfung (Server, nur lesend; neues Lesewerkzeug `check_release`)
Je Item: Lebenszyklus-Zustand, aktuelle Revision, Arbeitsversion, Pflichtfelder (R1), Viewable bei Baugruppen (R2), unfreigegebene Positionen außerhalb der Auswahl (R5), offene Change-Prozesse.
- **Pflichtfelder vollständig prüfen (FREIGABE-012):** Fehlt ein Pflichtfeld in der FM-Antwort (z. B. wegen Rechten), gilt das Item als *unvollständig geprüft* und ist blockiert, nicht „ok“.
- Ergebnis als Tabelle: Item | Zustand | geplanter Übergang | Revision von → nach | Befunde (blockierend / Hinweis). Blockierende Befunde sperren das betroffene Item; ein gesperrtes Kind sperrt auch seine Eltern in der Auswahl (Kanten aus B2).
- Je Item wird ein **Fingerabdruck** gespeichert: Lebenszyklus-Zustand, Revision, Arbeitsversion, ETag des Items (falls FM eines liefert), Liste offener Change-Prozesse.
- **Vorprüfung als Beleg (FREIGABE-R3-003):** Der Server speichert jede Vorprüfung (`preflightId`, Startauswahl, berechneter Umfang, Kanten, Fingerabdrücke, Vorschläge; sitzungs-, nutzer- und generationsgebunden, 30 Minuten gültig) unter `data/<tenant>/release-preflight/`. Die Tabelle zeigt genau diesen Stand; B6 verlangt die `preflightId`.
- **Sichere Ablage (FREIGABE-R4-003, R4-005):** `preflightId` erzeugt nur der Server (32 Hex-Zeichen, `crypto.randomBytes`); jeder Zugriff prüft zuerst `^[a-f0-9]{32}$`, dann Nutzer, Sitzung, Generation und Ablaufzeit, sonst 404. Clientwerte werden nie ungeprüft zu Dateinamen. Aufräumen beim Start und alle 10 Minuten (abgelaufene löschen); höchstens 10 gültige Vorprüfungen je Nutzer (älteste wird ersetzt) und 500 je Mandant; ist das Schreiben nicht möglich, gibt es keine Vorprüfung und damit kein „Freigeben“. Eine Vorprüfung dient nur dem **Start** einer Operation; alles, was „Nachholen“ braucht (Umfang, Kanten, Fingerabdrücke, Übergangs-Links, Revisionen, Felder), wird beim Start vollständig in die Operationsdatei kopiert (FREIGABE-R5-005). Das Auslaufen der Vorprüfung berührt laufende Operationen daher nicht.

### B4 Weg, Übergang, Revision
- **Weg (FREIGABE-006):** aus dem Lebenszyklus-Zustand, nicht aus angebotenen Übergängen: alle Items Unreleased/Pre-Release → **Erstfreigabe** (direkt); mindestens ein Item Released oder Production → **Änderung** (Freigeber Pflicht, gemischte Auswahl = Änderung).
- **Übergang (FREIGABE-R2-004, FREIGABE-R6-009):** je Quellzustand laut S0: Unreleased → 14 „Release“, Pre-Release → 3 „Release to Production“ (Ziel Production), Released → 15 „Revise“, **Production → 4 „Production Revision“**. Aufgelöst über die von FM gelieferten Übergänge; gespeichert und übertragen wird der **stabile Übergangs-Link** (z. B. `/api/v3/workflows/…/transitions/14`), der Name dient nur der Anzeige. Fehlt der erwartete Übergang, ist das Item blockiert (mit Grund).
- **Revision (FREIGABE-R2-003):** Schema `letters` (w → A, A → B, Z → AA), konfigurierbar `applications.home.release.revisionScheme`. Der Server berechnet den Vorschlag; die Person darf ihn je Item überschreiben. Zulässig ist eine Überschreibung nur, wenn sie dem Schema entspricht, **nach** der aktuellen Revision liegt und in der **Revisionshistorie** des Items noch nicht vorkommt (FREIGABE-R3-009; Historie über den in S0 belegten FM-Endpunkt, Teil des Fingerabdrucks). Ist die Historie nicht vollständig lesbar, sind für dieses Item nur Vorschläge erlaubt, keine Überschreibung. Überschreibungen werden getrennt von den abgeleiteten Werten übertragen und gehen in den Absichts-Hash.
- **Reihenfolge (FREIGABE-003, FREIGABE-R3-005):** S0 hat bestätigt, dass FM Eltern und Kinder in **einem** LCO gemeinsam freigibt (Befund 11). Es bleibt bei einem LCO; die frühere Rückfalllösung „zwei Abläufe nach Ebenen“ entfällt.

### B5a Freigeber-Zuordnung (FREIGABE-R6-010, Vorbedingung für Änderungen)
Die Optionen von `CUSTOM_LOOKUP_ALL_USERS_VIEW` sind keine User-IDs, Namen kommen doppelt vor (S0, Befund 13).
- **Vor S1 klären:** Wie lässt sich eine Lookup-Option eindeutig einer Person (`/api/v3/users/<id>`) zuordnen? Kandidaten:
  - die Lookup-Quelle selbst (Workspace-Sicht mit E-Mail oder User-Link);
  - der Abgleich über eine Aufgabe, die bei der Person ankommt (wie in S0 belegt).
- **Ohne sichere Zuordnung (FREIGABE-REV-001):** Der Weg **Änderung** ist serverseitig gesperrt. Die Ansicht zeigt dann „Änderungen über den Assistenten erst nach Einrichtung der Freigeber-Zuordnung“ und verweist auf den Weg in FM. Ein Rückfall auf „nur nicht leer“ wird nicht gebaut, weil sich sonst die anlegende Person über eine gleichnamige Option selbst freigeben könnte.
- **Erstfreigaben** brauchen keine Freigeber und bleiben möglich.
- **Abnahme 2** gilt erst nach dieser Klärung.

### B5 LCO-Felder (FREIGABE-007)
Neue Mandanten-Konfiguration `applications.home.release` in `settings/contelosuxdemo.js`: `workspace : 'leanChangeOrders'`, Feldbelegung (`TITLE` aus Startitem + Anzahl, `DESCRIPTION` aus Eingabe, `APPROVERS` bei Änderung, weitere Pflichtfelder mit Standardwerten oder als Eingabe), Picklist-Werte als Link. Beim Öffnen der Freigabe-Ansicht werden die Felddefinitionen von 1033 gelesen; fehlende Pflichtfelder ohne Standardwert erscheinen als Eingabe, „Freigeben“ bleibt bis dahin gesperrt. Alle Werte gehen in den Absichts-Hash.

### B6 Release-Operation (FREIGABE-001, 002, 004, 005, 010)
Eigener Ablauf neben `create`/`attach` in `services/ai/agent/actions.js`, eigene Route `POST /shell/actions/release` (gleicher Mount, Session, CSRF, 64-kB-Parser; Grenze 200 Items **nur** hier). Eingabe: `{ operationId, preflightId, excluded : [link], revisionOverrides : { link : rev }, fields }`. Startauswahl und `includeChildren` stammen aus der gespeicherten Vorprüfung. Zwei getrennte Prüfungen (FREIGABE-R4-001):
1. **FM-Stand unverändert:** Der Server rechnet den **ungekürzten** Umfang, Kanten und Fingerabdrücke neu und vergleicht sie mit der gespeicherten Vorprüfung. Abweichung → Ablehnung vor dem LCO-POST, die Ansicht lädt eine neue Vorprüfung.
2. **Entscheidungen der Person:** `excluded` muss eine Teilmenge des gespeicherten Umfangs sein, `revisionOverrides` nur Items der endgültigen Auswahl betreffen. Endgültige Auswahl = gespeicherter Umfang ohne `excluded`. Auf ihr laufen Weg (B4), R5 mit Elternsperren (B2) und die Prüfung der Überschreibungen erneut; gesperrte Items fallen mit Grund heraus, bleibt nichts übrig, gilt B2 „Leerer Umfang“.
Absichts-Hash = Hash der Vorprüfung + Hash der Entscheidungen (sortierte `excluded`, Überschreibungen, Felder). Vom Client kommen nur Abwahlen, zulässige Revisions-Überschreibungen und LCO-Felder.
**Eine Vorprüfung, höchstens ein LCO (FREIGABE-R5-001, FREIGABE-R6-007):**
- **Ein Datensatz:** Die Release-Operation wird in **einer** Datei reserviert, die nach der Vorprüfung benannt ist: `operations/release-<preflightId>.json`. Sie enthält `operationId`, Absichts-Hash und den vollständigen Snapshot. Es gibt keine zweite Marker-Datei, also auch keinen Zwischenzustand mit nur einer von zwei Dateien.
- **Atomar und vollständig (FREIGABE-REV-004):**
  - Der Datensatz wird zuerst vollständig in eine Temp-Datei geschrieben und mit `fsync` gesichert. Danach wird sie per `fs.linkSync(tmp, ziel)` angelegt; das schlägt bei vorhandenem Ziel mit EEXIST fehl. Danach wird die Temp-Datei gelöscht.
  - Die Zieldatei existiert also nur vollständig.
  - Eine nicht lesbare Zieldatei (Fremdeinwirkung) führt zu `needs-review` mit Hinweis, nie zur Neuanlage.
- **Ein Prozess (FREIGABE-REV-003):** Der Server läuft als **ein** Node-Prozess (harte Voraussetzung; kein Cluster, keine zweite Instanz auf demselben `data/`-Verzeichnis). Beim Start legt er `data/<tenant>/server.lock` mit `wx` an (Inhalt: PID, Startzeit, Instanzkennung) und bricht ab, wenn die Datei von einem lebenden Prozess stammt (`process.kill(pid, 0)`). Stammt sie von einem nicht mehr laufenden Prozess (Absturz), wird sie atomar übernommen (Temp-Datei + `rename`) und der Vorgang geloggt; beim normalen Beenden gibt der Server sie frei (FREIGABE-REV-008).
- **Gleiche Absicht:** Existiert die Datei schon, bekommt eine Anfrage mit gleichem Absichts-Hash den Stand dieser Operation, auch bei anderer `operationId` (zweiter Tab oder Neuladen).
- **Andere Absicht:** 409, nötig ist eine neue Vorprüfung.
- **Parallele Aufrufe:** Start, Nachholen und Erneut prüfen derselben Operation laufen innerhalb des einen Prozesses über dieselbe laufende Promise (wie `run` in `actions.js`).

**Zustände (FREIGABE-R3-006).** Operation:

| Zustand | Bedeutung | Nachholen | Karte |
|---|---|---|---|
| `reserved` | Absicht gespeichert, nichts geschrieben | startet Schritt 1 | „Wird angelegt …“ |
| `creating` | LCO-POST gesendet, Antwort offen | Suche nach Schritt 1, nie Neuanlage | „Anlage wird geprüft“ |
| `created` | LCO bestätigt | Schritt 2 | „Items werden eingetragen“ |
| `items-linked` | alle Items `linked = confirmed`, Menge exakt | Schritt 3 | „Übergänge werden gesetzt“ |
| `transitions-set` | alle `transition = confirmed` | Schritt 4 | „Revisionen werden gesetzt“ |
| `revisions-set` | alle `revision = confirmed` | Schritt 5 (nach Endprüfung) | „Bereit zum Weiterschalten“ |
| `transition-pending` | Übergang gesendet, Zustand noch nicht bestätigt | nur Nachlesen (Schritt 6), kein erneuter Übergang | „Wird bestätigt … (Aktualisieren)“ |
| `submitted` | LCO in Review bestätigt | – | „Bei Freigebern“ |
| `approved` | Freigabe nachgewiesen (siehe Schritt 6), alle Items bestätigt | – | „Freigegeben“ |
| `failed` | FM hat einen Schritt eindeutig abgelehnt | betroffener Schritt erneut | Meldung + „Nachholen“ |
| `needs-review` | Ergebnis unklar oder Abweichung | nur nach Prüfung durch die Person („Erneut prüfen“ liest neu, schreibt nicht) | Grund + Link zum LCO |

Je Item getrennt: `linked`, `transition`, `revision`, jeweils `pending | confirmed | failed | unclear`. Ein Item mit `unclear` oder `failed` hält die Operation vor Schritt 5 an (`needs-review` bzw. `failed` auf Operationsebene); es gibt keinen Item-Zustand `needs-review`.

1. **LCO anlegen:** Unmittelbar vorher Felddefinitionen von 1033 serverseitig neu lesen und alle Werte prüfen: bekannte Felder, Typen, Picklist-Links, Pflichtfelder, bei Änderung `APPROVERS` nicht leer und nicht nur die anlegende Person (F1). Fehlt eine Definition oder ist eine Prüfung nicht möglich → Abbruch vor jedem Schreibzugriff (FREIGABE-R5-002). Dann Status `creating` vor dem POST speichern. Bei unklarer Antwort Suche in 1033 nach deterministischem Titel (enthält die ersten 8 Zeichen der operationId), Ersteller und Zeitfenster (Audit). Übernommen wird nur genau ein Treffer, der zusätzlich **vollständig zur Absicht passt** (FREIGABE-R2-006): Felder und `APPROVERS` wie gespeichert, Zustand Creation, keine betroffenen Items oder nur Items aus dieser Absicht. Jede Abweichung, mehrere oder kein Treffer → `needs-review`; **nie automatisch neu anlegen**.
2. **Items eintragen:** vor dem Schreiben Fingerabdruck je Item neu lesen; Abweichung → Item `unclear`, nicht eintragen. Bulk-POST, danach vollständige Liste lesen; die gelesene Link-Menge muss **exakt** der erwarteten Menge entsprechen (FREIGABE-R3-002). Fremde oder doppelte Einträge → Operation `needs-review`, keine weiteren Schritte.
3. **Übergang je Item:** nur wo abweichend; `If-Match`, wenn FM ein ETag liefert; danach lesen und `transition` bestätigen.
4. **Revisionen:** Bulk-PATCH `toRelease`; Antwort auf Anzahl und Fehler prüfen, danach lesen und `revision` je Item bestätigen.
5. **Weiterschalten nur bei vollständiger Bestätigung:** Erst wenn **alle** erwarteten Items in allen drei Teilzuständen `confirmed` sind. **Unmittelbar davor Endprüfung (FREIGABE-R3-001):** betroffene Items des LCO (exakte Menge, Übergang, Revision) und Fingerabdruck jedes Items neu lesen; jede Abweichung → `needs-review`, kein Übergang. Erstfreigabe: „Perform Direct Approval“; Änderung: „Submit to Approvers“. Der Übergang nach „Approved“ wird nur benutzt, wenn seine ID in `leanChangeOrderWebhook.transitionIds` steht (ERP, F4); sonst `needs-review` mit Hinweis.
6. **Ergebnis nachlesen (FREIGABE-R2-009, FREIGABE-R6-002):**
   - **Ende abwarten:** „Perform Direct Approval“ antwortet mit 202 und einer Task-Chain (S0, Befund 10). Bis 204 abfragen, höchstens 120 s; danach `transition-pending`.
   - **Nachlesen:** LCO-Zustand, Workflow-Historie und je Item `/versions` (Zustand, Revision).
   - **`approved`:** alle Items stehen mit Zustand und Revision laut Absicht in `/versions`, **und** die Historie enthält den Approved-Übergang dieser Operation. Der LCO-Zustand darf dabei `Approved` oder `Closed` sein, denn das Skript schließt sofort, wenn kein „Responsible“ gesetzt ist (S0).
   - **`submitted`:** erst, wenn der LCO in Review steht. Sonst Zustand `transition-pending` (Nachlesen über „Aktualisieren“, kein erneuter Übergang) bzw. `needs-review` bei widersprüchlichem Ergebnis.
Jeder Schritt erst nach Generationsprüfung; „Nachholen“ führt nur fehlende oder fehlgeschlagene Item-Schritte aus. Lehnt FM Schritt 5 ab (z. B. Validierung A2), bleibt der LCO in Creation und die Karte zeigt die Meldung.

### B7 Meine Freigaben (FREIGABE-008, 009)
- Liste links „Meine Freigaben“, **serverseitig** gebildet: Einträge aus Outstanding Work, gefiltert nach Workspace-ID 1033 aus dem Item-Link (nicht nach Anzeigenamen) und Zustand Review. Klick öffnet den LCO auf der Startseite.
- **Vollständigkeit (FREIGABE-R4-004, FREIGABE-R6-008):** Laut S0 liefert Outstanding Work die ganze Liste in einer Antwort (`count`, `outstandingWork[]`, `recalculating`); `offset`/`limit` ignoriert FM.
  - **Vollständig:** wenn `outstandingWork.length === count`.
  - **Neuberechnung:** Bei `recalculating : true` zeigt die Liste „wird aktualisiert, neue Aufgaben erscheinen mit etwa 1 Minute Verzögerung“.
  - **Abweichung:** Weicht die Länge von `count` ab, steht dort „unvollständig“ mit Link zu den Aufgaben in Fusion Manage.
  - **Paging:** nur als Rückfalllösung, falls ein Mandant doch seitenweise antwortet.
- „Freigeben“ (Approve) und „Zurückgeben“ (Return) über eine eigene Route `POST /shell/release/:dmsId/decide { decision : 'approve' | 'return', comment }`: Server prüft aktuellen Zustand Review, dass der Übergang der verlangten Entscheidung entspricht und für die Person angeboten wird, und bei „return“ einen nicht leeren, getrimmten Kommentar. Die Oberfläche sperrt „Zurückgeben“ ohne Kommentar. FM prüft zusätzlich die Berechtigung.

### B8 Harmonia (FREIGABE-R2-008)
- Neues Lesewerkzeug `check_release` (Eingabe `items[≤10]` aus dem Kontext, `includeChildren`): Eintrag in `TOOLS` (Schema), `checkArgs`, `RUN`-Dispatch in `services/ai/agent/tools.js`, Freigabe über `allowedTools` nur mit Modul `change-quality` und gesetzter `applications.home.release`; ruft dieselbe Vorprüfung wie B3 (eine Implementierung in einem gemeinsamen Modul `services/release.js`).
- Neues Vorschlagswerkzeug `propose_release` (schreibt nicht, FREIGABE-R3-007): Eingabeschema `{ items : [link] (1–10 = Grenze des Harmonia-Kontexts, **nur Kontext-Items der Frage**, also vom Nutzer gesetzte Auswahl, FREIGABE-R4-002, FREIGABE-R5-004), includeChildren : boolean, reason }`; größere Auswahlen (bis 200) laufen nur über die Auswahlleiste (B1), die allgemeine Kontextgrenze bleibt 10; die Kinder ermittelt erst die Vorprüfung beim Öffnen der Ansicht. `check_release` ist ebenfalls auf Kontext-Items begrenzt; Eintrag in `TOOLS`, Prüfung in `checkArgs`, Handler in `SPECIAL` (`routes/agent.js`), Freigabe über `allowedTools` wie `check_release`. Der Handler speichert einen Vorschlag `kind : 'release'` (sitzungs-, nutzer- und generationsgebunden, Verwerfen wie die anderen Karten) und sendet das eigene SSE-Ereignis `release` (nicht `proposal`). `home.js` rendert dafür eine eigene Karte „Freigabe vorbereiten“ mit Teileanzahl, Grund, „Öffnen“ und „Verwerfen“; „Öffnen“ prüft den Vorschlag serverseitig (`GET /agent/proposals/:id`, Bindung) und öffnet die Freigabe-Ansicht mit dieser Auswahl. Angelegt wird erst dort über B6.
- Skill `harmonia/skills/freigabe-pruefen.md` (Werkzeuge `get_item`, `get_bom`, `check_data_quality`, `check_release`, `propose_release`; Modul `change-quality`), erklärt Befunde und schlägt Weg und Reihenfolge vor.
- Tests: Skill lädt mit den neuen Werkzeugen, `check_release` mit simuliertem FM, Karte und Öffnen der Ansicht im Browser.

### B10 Fehler und Sperren erklären (Wunsch des Nutzers, 26.11.2026)
Anlass: FM meldet z. B. „There has been a problem running a custom action (Lean Change Orders WF Actions) … Error reference: 1057“. Die Ursache steht weder in der Meldung noch an einer anderen Stelle, die der Nutzer sieht. Auch im Skript-Editor muss man raten. Harmonia soll in Klartext sagen, **was** fehlt oder sperrt, **woher** das kommt und **was** zu tun ist.
- **Einstieg:**
  - Jede Fehlermeldung aus FM in Startseite, Freigabe-Ansicht und Shell-Karten bekommt „Warum?“. Das übergibt Item, versuchte Aktion (Übergangs-Link), HTTP-Status und Meldungstext an Harmonia.
  - Freie Frage im Chat mit Item im Kontext („Warum ist das gesperrt?“, „Warum kann ich nicht freigeben?“).
- **Neues Lesewerkzeug `explain_problem`** (`services/ai/agent/tools.js`, schreibt nie). Eingabe `{ item : link, transition? : link, status?, message? }`. Der Server sammelt mit dem Token der Person:
  1. **Zustand und Sperre:** Workflow-Zustand, `itemLocked`, Lebenszyklus, Arbeitsversion.
  2. **Übergänge:** die für die Person angebotenen Übergänge. Fehlt der gewünschte, sagt Harmonia das (Berechtigung oder Zustand).
  3. **Pflichtfelder:** Validatoren `required` gegen die aktuellen Werte, mit Feldnamen und Abschnitt.
  4. **In diesem Zustand gesperrte Abschnitte:** Abschnitte mit Workflow-Sperre (`sectionLocked`) und Abschnitte, die im Item fehlen (unsichtbar).
  5. **Übergangsdefinition** aus `/api/rest/workflows/<ws>.json`: Bedingungs-, Validierungs- und Aktionsskript-ID, Pflichtkommentar.
  6. **Skriptquelle** dieser Skripte, nur lesend und nur, wenn die Person sie lesen darf (sonst 403 → Erklärung ohne Skript). Schutz der Zugangsdaten:
     - Der Server entfernt vor der Übergabe an das Modell jede Zeile mit Zugangsdaten-Mustern (secret, client id, token, password, authorization, bearer, api key) und ersetzt sie durch `[ausgeblendet]`.
     - Ein Test belegt, dass kein Wert aus der Testkonfiguration im Prompt landet.
  7. **Lebenszyklus-Freischaltung** je Change-Workspace (Übergang `workspaces`). Die Meldung „no lifecycle transitions are available“ wird so übersetzt.
- **Muster für bekannte Meldungen** (Handpflege in `harmonia/wissen/<mandant>.md`, je Eintrag Meldung, Ursache, Beleg und Abhilfe), zuerst die aus S0:
  - „Expected: [APPROVED]“ beim LCO-„Approve“: Das Skript schaltet in einem Lauf „Upon (final) Approval“ und „Close“. Tritt auf, wenn „Responsible“ leer ist; Abhilfe: „Responsible“ setzen (auch in Review möglich), dann erneut „Approve“.
  - „not a working version“: Der Link zeigt auf eine freigegebene Revision. Die Arbeitsversion steht in `/versions`.
  - „Could not find section“: Der Aufruf nennt den Abschnitt nicht mit dem Link am Item, oder der Abschnitt ist im aktuellen Zustand unsichtbar. Ob er gesperrt ist, zeigt `sectionLocked`.
  - 412: Jemand hat das Item inzwischen geändert.
- **Antwortform:** Ursache in einem Satz, Beleg (Feld, Zustand, Skriptzeile mit Nummer), Abhilfe als konkrete Schritte, dazu ein Vorschlag mit Klick, wo möglich (z. B. Feld setzen über `propose_change`). Harmonia trennt „belegt“ von „vermutet“. Die Fehlerreferenz (z. B. 1057) kann sie nicht auflösen, weil das Server-Log von Autodesk nicht abrufbar ist, und sagt das.
- **Skill** `harmonia/skills/fehler-erklaeren.md` (Werkzeuge `get_item`, `explain_problem`, `propose_change`). Er ist für alle Workspaces freigegeben, nicht nur für Freigaben.

### B11 Vorausschau auf Workflow-Schritte (Wunsch des Nutzers, 26.11.2026)
Ziel: **vor** dem Ausführen bzw. schon beim Anlegen wissen, was ein späterer Workflow-Schritt braucht (z. B. Approver vor „Submit to Approvers“) und wo ein Skript scheitern wird (z. B. „Approve“ bei leerem „Responsible“).

Entscheidungen des Nutzers (26.11.2026):
- **Anzeige** an drei Stellen: vor dem Ausführen, beim Anlegen, als Datenqualitätsregel.
- **Rechte:** nur die eigenen Rechte. Wer die Workflow-Definition nicht lesen darf, bekommt nur Pflichtfelder und angebotene Schritte; die Skript-Hinweise fehlen dann, und die Anzeige sagt das.
- **Auswertung:** feste Muster, Rest als Text, ohne KI.

**Gemeinsames Modul `services/workflow-readiness.js`** (nur lesend; nutzt `explain.js` für Maskierung und Auszug):
- **Workflow-Definition** `/api/rest/workflows/<ws>.json` mit dem Token der Person lesen, 10 Minuten je Workspace und Person zwischenspeichern.
- **Validierungsskripte:** Je Übergang den `case`-Block des Validierungsskripts zerlegen in Paare aus Bedingung und Meldung (`if(<bedingung>) msg.push('<text>')`).
- **Bedingungen auswerten,** nur feste Muster gegen die aktuellen Feldwerte:
  - `item.F === null` / `!== null`;
  - `item.F.length === n` / `> n` / `< n`;
  - `item.F === '<text>'`;
  - Verknüpfung mit `&&` und `||`.

  Alles andere gilt als „nicht auswertbar“ und erscheint als Meldungstext ohne Urteil.
- **Bedingungsskripte** (`scriptConditionId`): gleiche Muster. Ergebnis „Schritt wird angeboten, wenn …“.
- **Aktionsskripte, Risikomuster** „zwei Übergänge in einem Lauf“: Auf dem Aufrufpfad des Schritts stehen zwei oder mehr `performWorkflowTransitionByCustomID`. Ein späterer Aufruf hängt an einer Feldbedingung, etwa `if(item.F !== null) return;` vor dem zweiten Übergang. Ergebnis „Scheitert voraussichtlich, solange F leer ist“ (mit Feld und Zeile). Weitere Muster nur aus belegten Fällen.
- **Pflichtfelder:** Leere Pflichtfelder (Validatoren) wie in R1.
- **Ergebnis je angebotenem Schritt:** `{ schritt, link, status : 'bereit' | 'fehlt' | 'scheitert' | 'unbekannt', punkte : [{ art : 'validierung' | 'bedingung' | 'risiko' | 'pflichtfeld', feld, meldung, beleg : 'Skript <name> Zeile <n>' }] }`.
- **Für das Anlegen** (`workspaceHints(ws)`): Felder, die Validierungs-, Bedingungs- und Risikomuster irgendeines Übergangs lesen, mit dem Schritt, für den sie nötig sind.

**Anzeige:**
1. **Vor dem Ausführen (Startseite):**
   - In „Jetzt zu tun“ neben „Status ändern …“ steht die Zahl der Hinweise. Ein Klick öffnet die Liste je Schritt.
   - Beim Auswählen eines Schritts zeigt die Bestätigungsleiste dessen Punkte („Fehlt: Approver …“, „Scheitert voraussichtlich: Responsible leer“). Ausführen bleibt möglich, die Leiste färbt sich wie bei gefährlichen Schritten.
   - Endpunkt `GET /shell/readiness?link=` (Bindung an Sitzung und Person wie die übrigen Shell-Routen).
2. **Beim Anlegen:** Shell-Formular „Starten …“ und Harmonia-Karte „Neuer Datensatz“ zeigen unter den Pflichtfeldern „Später im Workflow nötig“, z. B. „Approvers (für Submit to Approvers)“ und „Responsible (sonst scheitert Approve)“. Die Felder sind markiert, aber nicht verpflichtend. Endpunkt `GET /shell/readiness/workspace?wsId=`.
3. **Datenqualität:** neue Regel R8 „Vorbedingungen der nächsten Schritte“ in `check_data_quality`. Befund je Schritt mit Status `fehlt` oder `scheitert`; ist die Definition nicht lesbar, `skipped` mit Grund.
4. **Harmonia:** Ein neues Werkzeug ist nicht nötig. `explain_problem` bekommt zusätzlich das Readiness-Ergebnis, und der Skill `fehler-erklaeren` nutzt es auch für „Was muss ich vor X tun?“.

### B9 Shell (FREIGABE-011)
`settings/contelosuxdemo.js` bekommt die **vollständige** gewünschte `startActions`-Liste (PR zu Item, Design Review zu Item, „Freigeben …“ als `lco-release`) und die Rolle `leanChangeOrders : 1033`. `cr-item` und `cr-pr` entfallen für contelosuxdemo (F2, FREIGABE-R2-002). Ein Test prüft das zusammengeführte `app.locals.shell.start` für contelosuxdemo: keine Aktion mit Ziel Change Request oder Change Order, Release vorhanden.

## 6. Stufen

| Stufe | Inhalt | Schreibt in FM |
|---|---|---|
| S0 | API-Probe auf contelosuxdemo mit Nutzertoken an Test-Items: Bulk-POST Items, PUT Übergang (mit/ohne ETag), Bulk-PATCH `toRelease`, gemeinsame Freigabe Eltern + Kinder in einem LCO, Übergänge je Quellzustand (Unreleased, Pre-Release, Released), „Perform Direct Approval“ und Zustand danach (synchron oder verzögert), ERP-Webhook-Auslösung je Approved-Übergang, Revisionshistorie eines Items, Paging von Outstanding Work, Fehlerbilder; Ergebnis im Log | ja (Testdaten) |
| S1 | B2–B6 Assistent (Erstfreigabe und Änderung), B9, Tests | ja (auf Klick) |
| S2 | B7 Meine Freigaben | ja (auf Klick) |
| S3 | A1/A2 Skriptkorrektur und Validierung in FM; **gesperrt bis A3-Vorbedingung erfüllt** | Konfiguration |
| S4 | B8 Harmonia-Skill | nein |
| S5 | B10 Fehler und Sperren erklären (unabhängig von S1–S4, kann vorgezogen werden) | nein |
| S6 | B11 Vorausschau auf Workflow-Schritte. Erster Schritt: belegen, ob eine Person ohne Admin-Rechte `/api/rest/workflows/<ws>.json` lesen darf (Annahme, nicht geprüft) | nein |

## 7. Nicht-Ziele

- Kein Umbau der Change-Order- und Change-Request-Workflows; keine Datenmigration bestehender CO/CR/QR.
- Keine Änderung der ERP-Übergabe (F4) und des Vault-Abgleichs (A3 nur Empfehlung und Vorbedingung).
- Keine Freigabe ohne Lean Change Order (keine direkten Lebenszyklus-Schreibzugriffe am Item).
- Kein Multi-Mandanten-Rollout; Kundenübertrag später per `settings/<tenant>.js`.

## 8. Abnahmekriterien

1. Erstfreigabe: Auswahl von 3 Teilen + 2 unfreigegebenen Kindern → Tabelle zeigt 5 Items mit „Release“, w → A; „Freigeben“ legt **einen** LCO an (S0: Eltern und Kinder gemeinsam), trägt 5 Items mit Übergang und Revision ein und schaltet per „Perform Direct Approval“ weiter. Die Karte zeigt „Freigegeben“, sobald die Task-Chain fertig ist und `/versions` Revision A und Released für alle 5 bestätigt; der LCO darf dabei „Closed“ sein. ERP-Webhook wurde ausgelöst (Log; nur prüfbar mit laufendem Tunnel).
2. Änderung: freigegebenes Teil → „Revise“, A → B, Freigeber Pflicht; ohne Freigeber ist „Freigeben“ gesperrt; mit Freigeber steht der LCO in Review und erscheint bei der Freigeberin unter „Meine Freigaben“; „Freigeben“ dort führt zu Approved; „Zurückgeben“ ohne Kommentar wird von Oberfläche und Server abgelehnt.
3. Gemischte Auswahl (ein Item freigegeben) wird als Änderung behandelt.
3a. Erstfreigabe mit einem Pre-Release-Item neben Unreleased-Items (FREIGABE-REV-002): ein LCO; die Unreleased-Items enden in Released, das Pre-Release-Item über „Release to Production“ in **Production**. Die Tabelle zeigt den Zielzustand je Item vor dem Klick, die Karte bestätigt beide Zielzustände getrennt.
4. Blockierende Befunde (leeres oder nicht lesbares Pflichtfeld, unfreigegebenes Kind außerhalb der Auswahl, fehlender Übergang) sperren das betroffene Item und seine Eltern und nennen den Grund.
5. Ändert jemand zwischen Vorprüfung und Endprüfung (B6 Schritt 5) Zustand, Revision, Arbeitsversion eines Items oder die Liste der betroffenen Items, wird nicht weitergeschaltet (`needs-review`). Unterstützt FM für einen Schreibaufruf ein ETag, verhindert `If-Match` zusätzlich Änderungen im Augenblick des Schreibens; ohne ETag bleibt ein kurzes Restfenster zwischen Endprüfung und Übergang (siehe Risiken).
6. Teilfehler im Bulk-PATCH oder bei einem PUT: LCO wird **nicht** weitergeschaltet; „Nachholen“ schreibt nur die fehlenden Items.
7. Doppelklick, Wiederholung und Neustart mitten im Ablauf erzeugen keinen zweiten LCO und keine doppelten Items; verlorene Anlage-Antwort → Suche, nie Neuanlage (Tests mit simuliertem FM).
8. Stückliste mit genau 200, 201 eindeutigen Items und mit Mehrfachverwendung derselben Teile: 200 geht, 201 wird vor jedem Schreibzugriff abgelehnt, Mehrfachverwendung zählt einmal.
9. Leistung: 200 Items Vorprüfung unter 20 s, Anlegen unter 60 s auf contelosuxdemo.
10. Nach S3: „Perform Direct Approval“ an einem LCO mit freigegebenem Item wird von FM abgelehnt; „Set default Lifecycle actions“ setzt „Release“/„Revise“.
11. Nirgends im Repo, in Logs, Operationsdateien oder Sicherungen stehen Zugangsdaten.
12. Auswahl von 25 einzelnen Teilen (ohne Stückliste) wird angenommen; Auswahl, bei der alle Items ausgelassen werden, legt keinen LCO an.
13. Revisions-Überschreibung: B nach A wird angenommen, A nach A und A nach einer früheren Revision werden abgelehnt.
14. Ein vorhandener fremder LCO mit passendem Titelpräfix wird bei der Wiederaufnahme nicht übernommen (`needs-review`).
15. Nach „Freigeben“ steht die Karte erst auf „Freigegeben“, wenn LCO und alle Items nachgelesen bestätigt sind.
16. Trägt jemand während des Ablaufs ein zusätzliches Item in den LCO ein, wird nicht weitergeschaltet.
17. Ändert sich die Stückliste zwischen Vorprüfung und Klick, lehnt der Server mit Hinweis ab und die Ansicht zeigt eine neue Vorprüfung.
18. Wird ein unfreigegebenes Kind abgewählt, ist sein Elternteil gesperrt.
19. Harmonia: „Freigabe vorbereiten“-Karte öffnet die Ansicht mit der vorgeschlagenen Auswahl; ein verworfener oder fremder Vorschlag öffnet nichts; Items außerhalb des Kontexts der Frage lehnt `propose_release` ab.
20. Abwahl eines Items nach der Vorprüfung wird angenommen (keine Ablehnung wegen Umfangsabweichung); Abwahl eines Items, das nicht im gespeicherten Umfang steht, wird abgelehnt.
21. Manipulierte `preflightId` (Pfadzeichen, fremde Sitzung, abgelaufen) → 404 ohne Dateizugriff außerhalb von `release-preflight/`.
22. Dieselbe Vorprüfung aus zwei Tabs mit gleicher Auswahl und verschiedenen `operationId` → ein LCO; mit anderer Auswahl → 409.
23. Request ohne Pflichtfeld oder mit leerem `APPROVERS` bei einer Änderung wird vor dem Anlegen abgelehnt, auch wenn die Oberfläche umgangen wird.
24. „Nachholen“ funktioniert auch, nachdem die Vorprüfung abgelaufen und gelöscht ist.
25. „Warum?“ an der LCO-Meldung „Expected: [APPROVED]“ nennt als Ursache das leere „Responsible“ mit Verweis auf die Skriptzeile und schlägt vor, es vor der Abgabe zu setzen.
26. „Warum ist das gesperrt?“ an einem Item mit leerem Pflichtfeld nennt Feld und Abschnitt; an einem Item im gesperrten Zustand nennt es Zustand und gesperrte Abschnitte.
27. Kein Wert aus Zugangsdaten-Zeilen eines Skripts erscheint im Prompt, in der Antwort oder im Log (Test mit präpariertem Skript).
28. Darf die Person keine Skripte lesen, erklärt Harmonia ohne Skript und sagt, dass die Skriptquelle fehlt.
29. LCO in Creation ohne Approver: Vor „Submit to Approvers“ erscheint „fehlt: At least one Approver must be defined …“ mit Beleg aus dem Validierungsskript; mit Approver steht dort „bereit“.
30. LCO in Review mit leerem „Responsible“: „Approve“ zeigt „scheitert voraussichtlich, solange Responsible leer ist“ mit Skriptzeilen; mit gesetztem „Responsible“ verschwindet der Hinweis.
31. Anlegen eines LCO: Das Formular nennt „Approvers“ und „Responsible“ als später nötig, ohne sie zur Pflicht zu machen.
32. R8 in der Datenqualitätsprüfung zeigt dieselben Punkte wie die Startseite.
33. Person ohne Recht auf die Workflow-Definition: Hinweise nur zu Pflichtfeldern, Vermerk „Skript-Hinweise nicht verfügbar“, kein Fehler.
34. Nicht auswertbare Bedingungen erscheinen als Text mit „nicht automatisch prüfbar“, nie als „bereit“.
35. Kein Wert aus Zugangsdaten-Zeilen erscheint in einer Antwort der neuen Endpunkte (gleicher Test wie Abnahme 27).

## 9. Prüfung

- `node --test "test/**/*.test.js"` mit neuen Tests: Revisionsschema, Wegregel inkl. gemischter Auswahl, Stückliste (Paging, Deduplizierung, 200/201, Kanten), Release-Ablauf mit simuliertem FM (verlorene Antworten, Teilfehler, Fingerabdruck-Abweichung, Sperre von Schritt 5), Entscheidungsroute (Kommentarpflicht, falscher Übergang), zusammengeführte `startActions` für contelosuxdemo; `node test/ai/agent-tools.check.js`.
- Live auf contelosuxdemo nach S0/S1/S2 mit Testteilen; Screenshots hell/dunkel; Konsistenzmessung der neuen Ansicht.
- Codex-Inspektion in frischer Sitzung nach S1 und nach S2.

## 10. Risiken

- **API-Verhalten unbelegt** (Bulk-POST mit Übergang, gemeinsame Freigabe Eltern/Kinder, ETag auf Items, Fehlermeldungen bei Validierung, Webhook je Übergang): S0 klärt das, bevor Code entsteht; Ergebnisse können B4/B6 ändern und werden dann im Plan nachgezogen.
- **Arbeitsversionen und gesperrte Items** können das Eintragen verhindern; Vorprüfung meldet sie, Ablauf bricht je Item sauber ab.
- **Restfenster ohne ETag:** Unterstützt FM für Übergang/Revision am betroffenen Item kein bedingtes Schreiben, kann eine Änderung im Sekundenbereich zwischen Endprüfung und Übergang durchrutschen. Gemindert durch Endprüfung und Nachlesen (Schritt 6, Abweichung → `needs-review`), nicht ausgeschlossen. S0 prüft, ob FM ETags liefert.
- **FM-Skriptänderungen (S3) wirken für alle Nutzer des Mandanten**; nur nach Freigabe, mit Sicherung und Rückweg.
- **Klartext-Secret im Mandantenskript** bleibt bis zur Umsetzung von A3 bestehen; S3 ist bis dahin gesperrt.
