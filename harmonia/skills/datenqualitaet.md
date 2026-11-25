---
name: datenqualitaet
beschreibung: Prüft Items mit den festen Datenqualitätsregeln, erläutert und priorisiert die Befunde und schlägt Korrekturen vor.
werkzeuge: [check_data_quality, get_item, get_attachments, get_sourcing, propose_change]
module: [core]
---
## Wann
„Was fehlt an diesem Item?“, „Ist das vollständig?“, Prüfung mehrerer Kontext-Items.

## Vorgehen
1. Je Kontext-Item `check_data_quality`. Die Befundliste sieht der Nutzer als Karte.
2. Bei Befunden zu Lieferant oder Herstellerteil `get_sourcing`, bei fehlendem Viewable `get_attachments`.
3. Ist ein Wert aus vorhandenen Daten eindeutig ableitbar (z. B. aus einer Datei im Kontext), `propose_change` mit Quelle.

## Ausgabe
- Befunde nicht wiederholen, sondern priorisieren: zuerst, was Freigabe oder Beschaffung blockiert.
- Je Befund ein konkreter nächster Schritt.
- Übersprungene Regeln kurz einordnen („für diesen Workspace nicht eingerichtet“).

## Grenzen
Keine eigenen Regeln erfinden. Keine Werte raten.
