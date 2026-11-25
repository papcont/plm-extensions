# Analyse: Freigabewesen in Fusion Manage (Vorlage contelosuxdemo)

Stand 26.11.2026. Gelesen mit fm-mcp (nur lesend) auf contelosuxdemo. Nutzerangaben: aufwendig sind vor allem Lean Change Orders, Revisionen und Lebenszyklen setzen, Quick Release, Change Order und die Kette PR → CR → CO. Ziel: beides, also Workflows zuschneiden **und** einen Freigabe-Assistenten bauen.

## 1. Heute gibt es fünf Wege zur Freigabe

| Weg | Workspace | Datensätze | Zustände / Übergänge | Beobachtung |
|---|---|---|---|---|
| Quick Release | 78 | 89 | Created → (Approval Pending) → Completed, 7 Übergänge | meistgenutzter Weg; viele Datensätze automatisch aus Vault („Vault BOM Revision Sync … n Items“) |
| Lean Change Order | 1033 | 9 (Tests) | Creation, Review, Performing Change, Approved, Closed, Cancelled, Template; 19 Übergänge | bei „Approved“ startet per Webhook der Stücklisten-Transfer ins ERP (`settings/custom.js`, `routes/erp.js`) |
| Change Order | 84 | 34 | 11 Zustände, 23 Übergänge | Gremium (CCB) mit Approve-Schleife, externe Prüfung, Results Review, Bestätigen je Person, drei Übergänge „Update Affected Items (from ERP)“, ERP-Push |
| Change Request | 83 | 27 | 8 Zustände, 16 Übergänge | eigener Prüf- und Gremiumsweg vor dem CO |
| Problem Report | 82 | 113 | 7 Zustände | Einstieg der Kette PR → CR → CO |

Daneben „VIES Freigabe“ (934, ohne lesbaren Workflow, vermutlich kundenspezifisch) und im Repo die Apps „Product Release Readiness Cockpit“ (`/release-readiness`), „Change Impact Analysis“, „Design Reviews“, „Quality Closure Cockpit“ sowie der Entwurf „Change Manager“ (`dev/change`).

## 2. Wo der Aufwand entsteht (mit Belegen)

1. **Lebenszyklus und Revision je Item von Hand.** Items sind revisionsgesteuert (`REVISION_CONTROLLED`). Jedes betroffene Item braucht einen Übergang (z. B. „Release“ w → A, „Revise“ A → B) und eine Zielrevision; der Übergang „Revise“ steht auf `overrideTargetRevision : MANUAL`. Beleg: LCO-000009 hat **185 betroffene Items, bei keinem ist Übergang oder Zielrevision gesetzt**; der Datensatz steht weiter in „Creation“.
2. **Hilfe dafür ist versteckt.** Es gibt den Übergang „Set default Lifecycle actions“ (LCO in Creation und Performing Change, QR in Created). Er ist ein manueller Selbstübergang: Man muss ihn kennen und auslösen, und nach jedem Hinzufügen von Items erneut.
3. **Viele Wege, keine Regel, wann welcher.** Quick Release, LCO, CO (mit „Fast Track“) und CR → CO überschneiden sich. Für Anwender ist nicht sichtbar, welcher Weg für „Teil zum ersten Mal freigeben“ und welcher für „freigegebenes Teil ändern“ gedacht ist.
4. **Die Kette PR → CR → CO pflegt dieselben Items mehrfach.** Jeder der drei Datensätze hat seinen eigenen Reiter „Betroffene Items“; ob „Initiate CO“ die Items übernimmt, ist im Workflow nicht erkennbar (Systemübergang, Skript nicht gelesen).
5. **Fehler kommen erst beim Freigeben.** Unfreigegebene Positionen in der Stückliste, leere Pflichtfelder oder fehlende Viewables meldet FM erst beim Übergang. Harmonia prüft das bereits (Regeln R1, R5 in `check_data_quality`), aber nicht im Freigabeweg.
6. **Change Order ist für den Alltag zu schwer.** 11 Zustände, Gremium, Bestätigen je Person, drei ERP-Selbstübergänge. Gemessen an der Nutzung (34 CO zu 89 QR) wird er gemieden.

## 3. Zielbild (Vorschlag, zur Entscheidung)

### A. Workflows zuschneiden (in FM, Vorlage contelosuxdemo)

- **Zwei Wege statt fünf:**
  - *Erstfreigabe* (Item noch nie freigegeben, keine Verwendung in freigegebenen Baugruppen): Quick Release, optional mit einer Freigabeperson.
  - *Änderung* (freigegebenes Item): Lean Change Order mit Review; CO nur, wo ein Gremium wirklich nötig ist.
- **Standard-Lebenszyklus automatisch:** „Set default Lifecycle actions“ beim Anlegen und beim Hinzufügen von Items selbst ausführen (On-Create- bzw. On-Edit-Aktion statt Selbstübergang).
- **Revision automatisch:** Zielrevision nach Schema (nächster Buchstabe) statt `MANUAL`; Abweichung nur bewusst.
- **Kette verkürzen:** PR → LCO direkt für kleine Änderungen; betroffene Items per Skript übernehmen. CR nur, wenn ein Gremium die Änderung genehmigen muss.

### B. Freigabe-Assistent (Erweiterung, Startseite + Harmonia)

- **„Freigeben …“** am geöffneten Item und an der Auswahl in Stückliste/Modell (gleicher Weg wie „Starten …“, `/shell/actions`).
- **Vorprüfung vor dem Anlegen:** ganze Stückliste mit Freigabestand, unfreigegebene Positionen, Pflichtfelder, Viewable, offene Prozesse (Harmonia-Skill „freigabe-pruefen“ auf Basis von `check_data_quality`).
- **Weg vorschlagen** (Erstfreigabe oder Änderung) nach der Regel aus A.
- **Lebenszyklus und Revision für alle Items vorbelegt**, in einer Tabelle prüfbar und änderbar (Massenbearbeitung statt 185 Einzelschritte).
- **Ein Klick:** Datensatz anlegen, Items mit Übergang und Revision eintragen, zur Freigabe einreichen. Harmonia schreibt weiterhin nie selbst.
- **„Meine Freigaben“:** offene Freigaben der Person mit Freigeben/Zurückgeben direkt in der Liste (ersetzt Suche über „Meine Aufgaben“).

## 4. Offene Fragen an Contelos (vor dem Plan)

1. Wer gibt heute frei: die Konstrukteurin allein, eine zweite Person oder ein Gremium? Unterscheidet sich das nach Teileart?
2. Soll der Change Order (84) für contelosuxdemo bleiben, oder wird der Lean Change Order (1033) der Standard für Änderungen?
3. Revisionsschema: Buchstaben (A, B, C …) automatisch, oder gibt es Sonderfälle (z. B. Zahlen bei Prototypen)?
4. Muss die ERP-Übergabe beim LCO-Status „Approved“ bleiben, oder erst bei „Closed“?
5. Was ist „VIES Freigabe“ (934): Kundenvorlage (VisiConsult) oder Teil des Contelos-Standards?

## 5. Nächster Schritt

Plan „Freigabewesen“ mit `/claudex-loop` (Codex prüft den Plan) nach Klärung der Fragen in §4. Workflow-Änderungen in FM nur auf contelosuxdemo und erst nach Freigabe; die Workflow-Definition wird vorher gesichert (fm-mcp `GET /api/rest/workflows/<ws>`).
