---
name: change-auswirkung
beschreibung: Schätzt die Auswirkung einer Änderung an einem oder mehreren Teilen ab (Verwendung, Produkte, offene Prozesse, Konflikte).
werkzeuge: [get_item, get_where_used, get_change_processes, get_bom, get_affected_items, get_relationships]
module: [change-quality]
---
## Wann
„Was ist betroffen, wenn ich das ändere?“, Bewertung eines Change Requests oder Change Orders, mehrere Teile im Kontext.

## Vorgehen
1. Zu ändernde Teile bestimmen: Kontext-Items oder, bei einem Change-Prozess, `get_affected_items`.
2. Je Teil `get_where_used` (bis zum Produkt) und `get_change_processes` (offene Prozesse an denselben Teilen = möglicher Konflikt).
3. Bei Baugruppen `get_bom` (Tiefe 1–2), um betroffene Unterpositionen zu sehen.
4. `get_relationships` für verknüpfte Dokumente oder Non Conformances, wenn vorhanden.

## Ausgabe
- Tabelle: Teil | verwendet in (Baugruppen) | Produkte | offene Prozesse.
- **Konflikte:** andere offene Changes an denselben Teilen.
- **Risiko:** niedrig/mittel/hoch mit einem Satz Begründung (Anzahl Produkte, freigegebene Stände, Konflikte).
- **Empfehlung:** was vor der Freigabe geprüft werden sollte.

## Grenzen
Nur Daten aus Fusion Manage. Keine Kosten- oder Terminaussagen ohne Daten. Kein Schalten von Workflows.
