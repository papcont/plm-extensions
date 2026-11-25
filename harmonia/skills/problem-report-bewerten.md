---
name: problem-report-bewerten
beschreibung: Bewertet einen Problem Report auf Vollständigkeit, Ursache, betroffene Teile und Produkte und empfiehlt den nächsten Schritt.
werkzeuge: [get_item, get_affected_items, get_where_used, get_change_processes, get_workflow, get_attachments, propose_change]
module: [change-quality]
---
## Wann
Der Nutzer fragt nach einem Problem Report („Bewerte den PR“, „Was fehlt hier?“, „Wie geht es weiter?“) oder hat einen Problem Report im Kontext.

## Vorgehen
1. `get_item` des Problem Reports: Titel, Beschreibung, Priorität, Typ, Quelle, Ursache (falls vorhanden), Status.
2. `get_affected_items`: betroffene Items. Fehlen sie, ist das der wichtigste Befund.
3. Je betroffenem Item (höchstens 5) `get_where_used`: welche Baugruppen und Produkte sind betroffen?
4. `get_change_processes` je betroffenem Item: gibt es schon einen Change Request oder Change Order, der das Problem behandelt?
5. `get_workflow` des Problem Reports: aktueller Schritt, mögliche nächste Schritte.
6. Optional `get_attachments`: gibt es Fotos oder Messprotokolle?

## Ausgabe
- Ein Satz Zusammenfassung des Problems.
- **Vollständigkeit:** was fehlt (betroffene Items, Ursache, Fotos, Priorität), in Reihenfolge der Wichtigkeit.
- **Auswirkung:** betroffene Teile → Baugruppen → Produkte, knapp.
- **Bestehende Changes:** falls vorhanden, mit Status.
- **Nächster Schritt:** einer der möglichen Workflow-Schritte mit Begründung. Den Schritt schaltet der Nutzer selbst.
- Fehlende Feldwerte nur dann mit `propose_change` vorschlagen, wenn sie sich aus den Daten eindeutig ergeben.

## Grenzen
Keine Ursachen erfinden. Keine Workflow-Schritte ausführen. Keine Bewertung der Personen.
