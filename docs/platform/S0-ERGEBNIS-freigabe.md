# S0 – API-Probe Freigabewesen (contelosuxdemo, 26.11.2026)

Probe zu `docs/platform/PLAN-freigabe.md` §6 S0. Alle Aufrufe auf contelosuxdemo mit 2-legged-Token und Impersonation des Nutzers (Qb3Na), REST v3. Keine Änderung an Konfiguration oder Skripten.

## Testdaten (bleiben im Mandanten, Beschreibung „Freigabe-Probe S0“)

| Objekt | Link | Stand nach der Probe |
|---|---|---|
| S0-ASM-01 Baugruppe (Kinder PRT-01, PRT-02) | 57/34441 | Released A, Arbeitsversion 34449 |
| S0-PRT-01 | 57/34442 | Released 1 (FM-Automatik), Arbeitsversion 34450 |
| S0-PRT-02 | 57/34443 | Released 1 (FM-Automatik), Arbeitsversion 34451 |
| S0-PRT-03 | 57/34444 → 34446 | Pre-Release 1, dann Production 2, Arbeitsversion 34448 |
| S0-PRT-04 | 57/34453 | Unreleased, in LCO 3 |
| LCO 1 „Pre-Release“ | 1033/34445 | Closed |
| LCO 2 „Erstfreigabe Baugruppe + Kinder“ | 1033/34447 | Closed |
| LCO 3 „Änderung mit Freigeber“ | 1033/34452 | Cancelled (Approve scheiterte, Befund 9) |
| LCO 4 „Änderung (Revise, Production Revision)“ | 1033/34454 | Closed; Baugruppe danach B (Arbeitsversion 34456), PRT-03 danach 3 (Arbeitsversion 34455) |
| S0-PRT-05 | 57/34457 | Released A über LCO 5, Arbeitsversion 34459 |
| LCO 5 „Freigeber mit Responsible“ | 1033/34458 | Closed (Approve über den Umweg, danach Close) |

## Ergebnisse

1. **Bulk-POST betroffene Items** (`POST <lco>/affected-items`, Accept `application/vnd.autodesk.plm.affected.items.bulk+json`, Body = Array von Links): 200 mit Ergebnis je Eintrag (`SUCCESS` + `location` bzw. `FAILED` + `errorMessage`). Doppelte Links fasst FM still zusammen, die Reihenfolge der Antwort entspricht nicht der Anfrage. Nach dem Hinzufügen ist **kein** Zielübergang gesetzt (`targetTransition` fehlt).
2. **Fehlerbilder beim Hinzufügen:**
   - Link auf eine freigegebene Revision: „Item … is not a working version“.
   - Arbeitsversion ohne erlaubten Übergang: „Item … cannot be added as no lifecycle transitions are available“.
3. **Arbeitsversion nach Freigabe:** Die bisherige dmsId zeigt danach auf die freigegebene Revision. Die Arbeitsversion hat eine neue dmsId. Ermitteln über `GET <item>/versions` (Eintrag `status : WORKING`).
4. **Revisionshistorie:** `GET <item>/versions` liefert alle Versionen mit `version`, `status` (WORKING/LATEST/SUPERSEDED), `lifecycle.title`, `effectivity`, `supersededBy` und `versionNumber`. Damit ist die Prüfung von Überschreibungen (B4) möglich.
5. **Zielübergang setzen:**
   - **Einzeln:** `PUT <lco>/views/11/affected-items/<id>` mit `{linkedFields:[], targetTransition:{link}}` → 204.
   - **Gesammelt:** `PATCH <lco>/views/11/affected-items`, Content-Type **und** Accept `application/json`, Body `[{__self__, linkedFields:[], targetTransition?, toRelease?}]` → 200 `{totalItemCount, failedItemCount, failedItems}`. Mit dem Bulk-Medientyp antwortet FM mit 406 (Accept) bzw. 415 (Content-Type).
   - Ein Teil-Update (nur `toRelease`) lässt den gesetzten Übergang stehen.
6. **ETag:**
   - **Wo es kommt:** Items und betroffene Items liefern ein ETag (Form `"…=-gzip"`). Es ändert sich mit dem Inhalt.
   - **Mit If-Match:** Ein `PUT` auf das betroffene Item mit veraltetem ETag wird mit **412** abgelehnt; mit frischem ETag geht er durch (mit oder ohne `-gzip`). Bedingtes Schreiben ist für den Einzel-PUT also belegt.
   - **Grenze:** Für den Bulk-PATCH und den LCO-Übergang gibt es keine Prüfung je Item.
7. **Revision:**
   - **Ohne Vorgabe:** Bei leerem `toRelease` vergibt FM **numerisch** (Unreleased → „1“, Pre-Release 1 → Production „2“).
   - **Mit Vorgabe:** Das explizite „A“ wurde übernommen.
   - **Bestand:** Im Mandanten tragen bestehende Items Buchstaben-Revisionen (Stichprobe aus der Suche: 100× „A“).
   - **Folge:** Der Server muss `toRelease` immer selbst setzen, nie leer lassen.
8. **Lebenszyklus 57 und erlaubte Wege für LCO 1033:** Je Übergang legt FM fest, aus welchen Change-Workspaces er nutzbar ist.

   | Übergang | von → nach | für LCO 1033 erlaubt |
   |---|---|---|
   | 1 To Pre-Release | Unreleased → Pre-Release | ja |
   | 2 Design Revision | Pre-Release → Pre-Release | nein (nur 84 Change Orders, 934 VIES Freigabe) |
   | 3 Release to Production | Pre-Release → **Production** | ja |
   | 4 Production Revision | Production → Production | nein (84, 934) |
   | 6 To Production | Unreleased → Production | nein (84, 934) |
   | 14 Release | Unreleased → Released | ja |
   | 15 Revise | Released → Released | **nein** (78 Quick Releases, 934, 907, 145, 70) |

   Daraus folgt:
   - **Keine Änderungen per LCO:** Mit LCO 1033 lassen sich heute nur **Erstfreigaben** machen, Änderungen an Released- oder Production-Items nicht.
   - **Zweiter Weg:** Pre-Release führt nicht nach „Released“, sondern über „Release to Production“ nach „Production“. Es gibt zwei Lebenszyklus-Wege: Unreleased → Released → Revise und Unreleased → Pre-Release → Production.
   - **Korrektur:** Die Aussage „Design Revision gibt es im Mandanten nicht“ (Analyse, Plan §2) ist falsch. Den Übergang gibt es, er ist nur für LCO nicht freigeschaltet.
9. **Freigeber-Weg ist im Mandanten defekt:**
   - **Abgabe:** „Submit to Approvers“ (1777) läuft synchron, der LCO steht danach in „Review“ und `PENDING_APPROVALS` ist gesetzt.
   - **Freigabe:** „Approve“ (1780) bricht mit **409** ab. Quelle ist das Aktionsskript „Lean Change Orders WF Actions“, Meldung „Item is not in correct state. Current state: [REVIEW]. Expected: [APPROVED]“, Fehlerreferenz 1056.
   - **Weitere Aktionen:** Angeboten werden nur Approve, Cancel (Kommentar Pflicht) und Return (Kommentar Pflicht). „Upon (final) Approval“ (1789) ist nicht direkt erreichbar.
   - **In der Oberfläche bestätigt:** Ein Klick auf „Approve“ an LCO-000012 (1033/34452) bringt dieselbe Meldung (Fehlerreferenz 1057). Am API-Zugriff liegt es also nicht.
   - **Ursache** (Skript 1047, nur gelesen): Im Fall `APPROVE` ruft `performFinalApproval()` zuerst `performWorkflowTransitionByCustomID('UPON_FINAL_APPROVAL')`. Ist `IMPLEMENTATION_RESPONSIBLE` leer, ruft `skipImplementation()` im selben Lauf noch `'CLOSE'`. FM prüft „Close“ gegen den noch gültigen Zustand Review und bricht ab. Bei „Perform Direct Approval“ läuft das Skript schon im Zustand Approved, deshalb geht es dort.
   - **Umweg ohne Skriptänderung (belegt mit LCO 5, 1033/34458):** „Responsible“ (`IMPLEMENTATION_RESPONSIBLE`) beim Anlegen setzen.
     - Ablauf: Submit to Approvers → Approve → „Upon (final) Approval“ läuft durch, der LCO steht auf Approved und das Teil ist Released A.
     - Danach ist „Close“ (1788) ein eigener Schritt.
     - **Korrektur (B10-Test, LCO-000015 = 1033/34460):** „Responsible“ lässt sich auch in Review setzen. Der Abschnitt ist dort nicht gesperrt (`sectionLocked : false`). Mein früherer Fehlschlag „Could not find section 2327“ kam von einem falschen Abschnitts-Link im PATCH: Workspace-Link statt `…/items/<id>/views/1/sections/2327`. Nach dem Setzen ging „Approve“ auf der Startseite durch (Review → Approved).
   - **Aufräumen:** LCO 3 wurde abgebrochen (Cancel, mit Kommentar).
10. **Direkte Freigabe läuft asynchron:**
    - **Antwort:** „Perform Direct Approval“ (1778) antwortet mit **202** und `location: /api/v3/task-chains/<id>`. Die Kette enthält je Item eine Aufgabe `RELEASE` (mit `transitionId` und `nextReleaseOverrideValue`) und am Ende `WORKFLOW_TRANSITION`.
    - **Ende erkennen:** Bei 4 Items dauerte es etwa 3 Sekunden. Danach antwortet `GET` auf die Task-Chain mit **204**; das ist das Ende-Signal. Ob ein Fehlschlag anders aussieht, ist nicht geprüft.
    - **Sofortiges Schließen:** Der LCO geht unmittelbar weiter von „Approved“ nach **„Closed“** (Skript, Kommentar „Skipped Implementation Activity“), wenn keine Umsetzungsaktivitäten gesetzt sind.
11. **Gemeinsame Freigabe von Eltern und Kindern** in einem LCO funktioniert (Baugruppe A mit zwei Kindern und ein Pre-Release-Teil in einer Kette). Die zweistufige Ebenenfolge aus B4 ist nicht nötig.
12. **Outstanding Work** (`GET /api/v3/users/@me/outstanding-work`):
    - **Kein Paging:** Die Liste kommt vollständig, `offset`/`limit` werden ignoriert. Felder: `count`, `outstandingWork[]` und `recalculating` (während der Probe `true`).
    - **Verzögerung:** Eine neue Review-Aufgabe erschien erst nach etwa 1 Minute.
    - **Pro Eintrag:** `item.link`, `workspace.link`, `workflowStateName` und `workflowStateSetDate`; dazu `escalated` und `delegated` (alle 469 Einträge) sowie `milestoneDate` und `milestoneStatus` (z. B. CRITICAL), nur wo ein Meilenstein gesetzt ist (54 von 469). Nachgemessen am 26.11.2026 für das Briefing.
13. **Freigeber-Lookup** (`CUSTOM_LOOKUP_ALL_USERS_VIEW`):
    - **Kein stabiler Schlüssel:** Die Options-IDs sind keine User-IDs, und Namen kommen doppelt vor („Poort, Philipp“ als 108 und 669).
    - **Zuordnung:** Option 108 = Qb3Na wurde nur über die eingegangene Aufgabe belegt. Wie die Oberfläche eine Person zuverlässig auf die Option abbildet, ist offen.
14. **ERP-Webhook:** **nicht geprüft**. Der Cloudflare-Tunnel aus `settings/custom.js` läuft nicht, `storage/erp/webhook-registration.json` ist gelöscht. Der Empfänger rechnet bereits damit, dass der LCO direkt nach „Closed“ weiterspringt (`routes/erp.js`, „proceeding anyway“).

## Nachtrag: Änderung per LCO freigeschaltet (26.11.2026, Entscheidung des Nutzers „LCO freischalten“)

- **Wo:** Verwaltung → Systemkonfiguration → Status-Editor (`/lifecycleEditorView.form`), Bereich „Arbeitsbereich hervorheben und zuordnen“ → „Lean Change Orders“. Dort „Revise“ und „Production Revision“ von „Verfügbar“ nach „Ausgewählt“ verschoben.
- **Speichern:** Der Editor speichert jede Zuordnung sofort (GWT-RPC `POST /servlets/lifeCycleEditorService`), einen Speichern-Button gibt es nicht. Die REST-API zeigt die Änderung sofort: Übergang 4 → Workspaces 84, 934, 1033; Übergang 15 → 78, 934, 907, 145, 1033, 70.
- **Bewusst nicht freigeschaltet:** „Design Revision“ (2), „To Production“ (6), „Obsolete“ (5), „Archive“.
- **Rückweg:** im selben Editor beide Übergänge wieder nach „Verfügbar“ schieben. Der Stand vor der Änderung steht in Befund 8.
- **Gegenprobe LCO 4** (1033/34454, „Perform Direct Approval“):
  - S0-ASM-01 (Arbeitsversion 34449) über „Revise“ mit Vorgabe „B“ → Released B.
  - S0-PRT-03 (Arbeitsversion 34448) über „Production Revision“ ohne Vorgabe → Production 3 (wieder numerisch).
  - LCO danach „Closed“.
- **Neue Arbeitsversionen:** 34456 (Baugruppe), 34455 (PRT-03).

## Auswirkungen auf den Plan

- **B4 Weg „Änderung“:** mit LCO 1033 möglich (siehe Nachtrag). Released → 15 „Revise“, Production → 4 „Production Revision“. Freigeber Pflicht (F1); der Freigeber-Weg selbst ist aber noch defekt (Befund 9).
- **A (Konfiguration):** Die Freischaltung ist auf contelosuxdemo erledigt. Für jeden weiteren Mandanten ist sie ein eigener Einrichtungsschritt; die Vorprüfung blockiert ein Item mit Grund, wenn der Übergang für 1033 fehlt (Fehlerbild aus Befund 2).
- **B4 Übergänge je Quellzustand:**
  - Unreleased → 14 „Release“ (oder 1 „To Pre-Release“, je Item wählbar);
  - Pre-Release → 3 „Release to Production“ (Ziel Production);
  - Released → 15; Production → 4.
  - **Links:** stabil unter `/api/v3/workflows/9223372036854775807/transitions/<id>`.
- **B4 Revision:** immer explizit setzen. Das Schema richtet sich nach dem Bestand (Buchstaben), Vorschlag aus `/versions`.
- **B4 Ebenenfolge:** entfällt (Befund 11).
- **B6 Schritt 2:** Bulk-POST mit Arbeitsversions-Links (vorher über `/versions` auflösen). Danach ein Bulk-PATCH für Übergang und Revision. Danach exakter Abgleich über `views/11`.
- **B6 Schritt 5 (Endprüfung):** Der Einzel-PUT mit `If-Match` je Item ist belegt; der Bulk-PATCH hat keine Prüfung je Item. Das Restfenster zwischen letzter Prüfung und Übergang 1778 bleibt (Risiko unverändert).
- **B6 Schritt 6:** Task-Chain abfragen, bis 204 kommt; danach `/versions` je Item lesen (Revision und Zustand) und den LCO-Zustand (`Closed` ist zulässig).
- **B7 „Meine Freigaben“:** Kein Paging nötig. Bei `recalculating : true` den Hinweis „wird aktualisiert“ zeigen.
- **B5/B7 Freigeber-Weg:** Bis zur Skriptkorrektur (S3) setzt der Assistent bei einer Änderung „Responsible“ beim Anlegen (Umweg aus Befund 9). Danach braucht der LCO nach Approved noch „Close“. Die Liste „Meine Freigaben“ zeigt solche LCOs bis dahin mit dem Hinweis „abschließen“.
- **B10 Fehler erklären:** neu im Plan (Wunsch des Nutzers); Befund 9 ist der erste Eintrag im Musterkatalog.
- **F1 Freigeber:** Zuordnung Person → Lookup-Option klären (Befund 13).
