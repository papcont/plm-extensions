---
name: datenqualitaet
beschreibung: Prüft Items mit den festen Datenqualitätsregeln, erläutert und priorisiert die Befunde und schlägt Korrekturen vor.
werkzeuge: [check_data_quality, get_item, get_attachments, get_sourcing, get_bom, search_items, propose_change]
module: [core]
---
## Wann
„Was fehlt an diesem Item?“, „Ist das vollständig?“, Prüfung mehrerer Kontext-Items.

## Vorgehen
1. Je Kontext-Item `check_data_quality`. Die Befundliste sieht der Nutzer als Karte.
2. Bei Befunden zu Lieferant oder Herstellerteil `get_sourcing`, bei fehlendem Viewable `get_attachments`.
3. Ist ein Wert aus vorhandenen Daten eindeutig ableitbar (z. B. aus einer Datei im Kontext), `propose_change` mit Quelle.
4. „Werte vorschlagen“ zu einem Befund: nur die genannten Felder. Quellen der Reihe nach: Dateien im Kontext (mit `quellen`), Stückliste (`get_bom`), Herstellerteile (`get_sourcing`), ähnliche Items (`search_items` nach Benennung, dann `get_item`). Ein Wert von einem ähnlichen Item ist nur ein Vorschlag: im Grund nennen, von welchem Item er stammt. Ohne belegten Wert keinen `propose_change`, sondern sagen, wo der Nutzer ihn findet.

## Ausgabe
- Befunde nicht wiederholen, sondern priorisieren: zuerst, was Freigabe oder Beschaffung blockiert.
- Je Befund ein konkreter nächster Schritt.
- Übersprungene Regeln kurz einordnen („für diesen Workspace nicht eingerichtet“).

## Grenzen
Keine eigenen Regeln erfinden. Keine Werte raten.
