# Bestandsaufnahme Shell + /home (Phase 1, 25.11.2026)

Grundlage: contelosuxdemo, angemeldet, Branch `feature/platform-shell`. Vorgaben D1–D7 aus `PLAN-platform.md` §9.

## Ist-Zustand

- **main:** keine gemeinsame Shell. Jede App hat den Framework-Kopf (`#header`, blau, Logo, Titel, rechts Schalter wie in `/portal`: Search Panel · BOM · Details · Files, Avatar). Das Schalter-Muster existiert also schon.
- **Harmonia `/home`** (Vorlage, eigener Stand): Nutzerurteil „altbacken“, Panels zu groß, Seite scrollt. Fünf gestapelte Bereiche (Suche, Zuletzt, Lesezeichen links; Details+Viewer, Apps-Kacheln, Verknüpft-Reiter Mitte).
- **Supplier Package Center** (main seit `8c812c3e`): flach, 1-px-Linien, Leiste „Jetzt zu tun“, volle Fensterhöhe. Das ist die Designgrundlage.

## Daten (contelosuxdemo, 12 zuletzt angesehene Datensätze gemessen)

| Datensatz | Stückliste | Changes | Beziehungen | Dateien |
|---|---|---|---|---|
| FEOD-00531066 Schwenk-Palettenfüllstation | 26 | 1 | 0 | 1 |
| FEOD-00385917 Ausleger | 66 | 0 | 0 | 1 |
| 002584 Jet Engine | 4 | 1 (QR-000731) | 0 | 3 |
| ADSK-011347 spacer | 0 | 0 | 2 | 1 |
| DEMO-SRC-ITEM-001 U-Halter | 0 | 1 | 0 | 0 |
| übrige Items | 0 | 0 | 0 | 0 |

Folgerungen:
1. **Verknüpfungen sind dünn:** meist 0–1 Change, 0–2 Beziehungen, „Verwendet in“ meist leer (204). Eine Beziehungskarte in fester Größe wäre fast immer leer. Sie muss mit der Datenmenge wachsen und leere Gruppen weglassen.
2. **Items (57) haben keinen Workflow** (kein Tab `WORKFLOW_ACTIONS`, nur Lebenszyklus). Ein Workflow-Dropdown gibt es nur bei Prozessen: PR 82, CR 83, CO 84, QR 78, Design Reviews 307.
3. **Prozesse haben Bilder:** CR/PR mit Abschnitt „Images“ (IMAGE_1…4 + Kommentare). Bei CR-000430 sind sie leer, aber das Feldschema ist da.
4. **Berechnete Felder enthalten HTML** (CR: Progress, Flag, Actions, Approval Status). Sie nie als HTML einfügen. Sie gehören nicht in die Details.
5. **Rollen-ID falsch im Pilot:** `designReviews: 76` aus `custom.js` ist „Design Reviews_old“. Aktiv sind 307/308. Das wird in `settings/contelosuxdemo.js` korrigiert, bevor „Öffnen in/Starten Design Review“ gebaut wird.

## Redundanzliste

| Information | kommt vor in | ein Ort |
|---|---|---|
| Workflow-Status | Item-Kopf-Chip, Abschnitt „Status“ (HTML-Felder), Workflow-Verlauf, Changes-Liste | Chip in der Leiste „Jetzt zu tun“; Verlauf nur auf Klick |
| Zugehöriger PR/CR/CO | Feldabschnitt „Related Processes“, Tab Related Changes, Beziehungskarte | Beziehungskarte; Abschnitt in den Details ausblenden |
| Item-Listen links | Suchtreffer, Zuletzt, Lesezeichen, Meine Aufgaben (4 Panels) | eine Liste mit Umschalter (Treffer · Zuletzt · Lesezeichen · Aufgaben) |
| Apps zum Item | Harmonia-Kacheln „Passende Anwendungen“, Startmenü | „Öffnen in …“ in der Shell; keine Kacheln mehr |
| Nummer/Titel | Kopf, Details-Kopf, Viewer-Titel | Kopf |

## Gefahrenliste

| Aktion | Sicherung |
|---|---|
| Workflow-Übergang (Dropdown) | Inline-Bestätigung mit Klartext („CR-000430: Create → Review. Ausführen?“), Fokus auf Abbrechen, Doppelklick-Sperre |
| „Starten …“ (neuer PR/CR/Design Review mit Verknüpfung) | Vorschau des neuen Datensatzes, `operationId`, Erfolg mit Link |
| Assistent-Vorschlag übernehmen | Vorher/Nachher-Karte, ETag; nur freigegebene Felder |
| Lesezeichen setzen/entfernen | harmlos, aber CSRF-geschützt (`X-Requested-With`) |

## Verknüpfungsliste (Prüfliste für Phase 6)

Ausgehend:
- „Öffnen in …“ → Kontext-Apps aus `settings/catalog.js` (portal, explorer, compare, mbom, sbom, abom, classes, service, variants, impactanalysis, dashboard) mit `?wsId=&dmsId=`. Nur gebuchte Module und passende Rolle.
- „In Fusion Manage öffnen“ (neuer Tab).
- Karten der Beziehungskarte → `/home?wsId=&dmsId=` desselben Datensatzes.
- „Starten …“ → Server `/shell/actions/:actionId`.

Eingehend:
- Startmenü (`exports.menu`) → `/home`.
- Chrome-Erweiterung (`settings.chrome`) → Deep-Link `?wsId=&dmsId=`.
- `/start` und `/` (Landing) → `/home` als Einstieg.
- Shell jeder App → Strg+K-Suche öffnet `/home` mit dem Treffer.

## Entscheidung 1 (Nutzer, 25.11.2026)

- Beziehungskarte **wächst mit den Daten**: Leiste unter dem Item, Item-Karte in der Mitte, nur Gruppen mit Treffern, Linien; ohne Treffer eine Zeile; viele Treffer → Zähler + Aufklappen.
- Linke Spalte: **eine Liste** mit Suchfeld und Umschalter Zuletzt · Lesezeichen · Aufgaben; wird schmal, wenn ein Item offen ist.
- Assistent: **rechte Spalte** (360 px), Schalter in der Kopfleiste, Raster verteilt den Platz neu.
- Prozesse (PR/CR/CO): **Bilder | Details | Betroffene Items**, Workflow nur als Chip + kleines Dropdown in „Jetzt zu tun“.

## Entscheidung 2 (Nutzer, 25.11.2026)

Kopfleiste **S1 Navy kompakt** + Seite **A Werkbank** (Details | Viewer | Stückliste, Beziehungskarte unten).
