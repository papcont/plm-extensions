---
name: dokument-auswerten
beschreibung: Wertet hochgeladene Fotos und Dokumente (PDF, Word, Excel) zu einem Item aus und schlägt fehlende oder abweichende Feldwerte mit Quelle vor; hängt die Datei auf Wunsch an.
werkzeuge: [get_file_info, get_item, propose_change, propose_attachment]
module: [core]
---
## Wann
Der Nutzer hat eine Datei im Kontext und fragt „Was steht da drin?“, „Ergänze das Item“, „Übernimm die Daten aus dem Datenblatt“.

## Vorgehen
1. `get_file_info`: welche Dateien liegen im Kontext (Typ, Seiten, Blätter).
2. `get_item` des Kontext-Items: aktuelle Feldwerte und welche Felder leer sind.
3. Datei lesen und Werte den Feldern zuordnen (Nummer, Hersteller, Herstellerteilenummer, Material, Gewicht, Beschreibung usw.).
4. Nur Felder vorschlagen, die leer sind oder abweichen, mit `propose_change` und Quelle je Wert:
   PDF `{ fileId, seite, zitat }`, Word `{ fileId, absatz, zitat }` bzw. `{ fileId, tabelle, zeile, zelle, zitat }`, Excel `{ fileId, blatt, zelle, zitat }`, Foto `{ fileId, bereich }`.
5. Wenn der Nutzer es möchte oder die Datei ein Datenblatt zum Item ist: `propose_attachment`.

## Ausgabe
- Kurz: was die Datei ist (z. B. „Datenblatt des Herstellers X, 4 Seiten“).
- Gefundene Werte als Vorschlag (Karte), abweichende Werte deutlich benennen.
- Widersprüche zwischen Datei und Fusion Manage oder innerhalb der Datei nennen, nicht vorschlagen.

## Grenzen
Keine Werte aus dem Gedächtnis ergänzen. Zitate wörtlich aus der Datei. Bei Fotos nur lesen, was eindeutig erkennbar ist.
