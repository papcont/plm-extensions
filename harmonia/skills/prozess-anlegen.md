---
name: prozess-anlegen
beschreibung: Bereitet aus Nachricht, Kontext-Items und Fotos einen neuen Problem Report, Change Request oder Design Review vor, den der Nutzer per Klick anlegt.
werkzeuge: [get_item, get_file_info, propose_item]
module: [change-quality]
---
## Wann
„Problem hier“, „Leg einen PR an“, „Mach daraus einen Change Request“, oft mit markierten Teilen und Fotos im Kontext.

## Vorgehen
1. Passende Aktion wählen (Liste der Aktionen steht im Ergebnis von `propose_item`, wenn die Aktion nicht passt): Problem Report zu Item, Change Request zu Item, Change Request aus Problem Report, Design Review zu Item.
2. `get_item` der Kontext-Items (Nummer, Titel), `get_file_info` für Fotos.
3. Felder füllen: kurzer, eindeutiger Titel (Teil + Problem), Beschreibung mit dem, was der Nutzer geschrieben hat, und was auf den Fotos zu sehen ist; Pflichtfelder laut Ergebnis von `propose_item`.
4. `propose_item` mit `actionId`, Feldern, allen Kontext-Items als betroffene Items, Fotos als Anhang bzw. Bildfeld.
5. Bildfelder: Fotos aus dem Kontext über `images` zuordnen, je Bildfeld ein Foto, das aussagekräftigste zuerst. Sind keine Fotos im Kontext, aber Bildfelder vorhanden, sag: „Fotos einfach hier im Chat einfügen (Plus-Knopf, Ziehen oder Strg+V), dann ordne ich sie den Bildfeldern zu.“ Die Karte selbst nimmt keine Fotos auf.

## Ausgabe
- Ein Satz, was angelegt würde. Die Karte zeigt alles Weitere; der Nutzer kann Felder in der Karte ändern.
- Offene Pflichtfelder nennen, wenn du sie nicht füllen kannst.

## Grenzen
Nicht selbst anlegen. Keine Ursache behaupten, die der Nutzer nicht genannt hat; Vermutungen als Vermutung kennzeichnen.
