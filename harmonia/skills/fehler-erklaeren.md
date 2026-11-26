---
name: fehler-erklaeren
beschreibung: Erklärt in Klartext, warum ein Workflow-Schritt oder Speichern scheitert oder warum ein Item bzw. Abschnitt gesperrt ist, und was vor einem Schritt noch fehlt; mit Beleg und konkreter Abhilfe.
werkzeuge: [explain_problem, get_item, get_workflow, propose_change]
module: [core]
---
## Wann
„Warum ist das gesperrt?“, „Warum kann ich nicht freigeben/speichern?“, „Was bedeutet diese Fehlermeldung?“, Meldungen wie „There has been a problem running a custom action … Error reference …“, 409, 412, „Could not find section“.

## Vorgehen
1. `explain_problem` mit dem Item. Steht ein Schritt in der Frage (Name oder Link), ihn als `transition` mitgeben, die Meldung als `message` und den Status als `status`.
2. Zuerst die Fakten prüfen, dann deuten:
   - `pflichtfelderLeer` → welches Feld in welchem Abschnitt fehlt. `pflichtfelderNichtPruefbar` → Pflichtfelder, die FM in der Antwort nicht geliefert hat (unsichtbar oder keine Rechte); nie als „alles gefüllt“ darstellen.
   - `versionen` → ob der Link eine freigegebene Revision ist und welcher Link die Arbeitsversion hat (bei „not a working version“).
   - `gesperrteAbschnitte` / `unsichtbareAbschnitte` → was im aktuellen Zustand nicht änderbar ist.
   - `schritt.fuerDichAngeboten` = false → der Schritt wird dir in diesem Zustand nicht angeboten (Zustand oder Berechtigung).
   - `schritt.skripte[].auszug` mit `schritt.felderImSkript` → welche Bedingung im Skript greift, mit Zeilennummer und aktuellem Feldwert.
   - `meldung.erkannt` und `hinweise` → was die FM-Meldung eigentlich sagt.
   - `vorausschau` → je angebotenem Schritt, was fehlt („fehlt“) oder woran er scheitern wird („scheitert“), mit Skriptzeile. Damit auch Fragen wie „Was muss ich vor ‚Submit to Approvers‘ tun?“ beantworten, bevor etwas schiefgeht.
3. Bekannte Fälle aus dem Mandantenwissen („Bekannte Fehlermeldungen“) zuerst abgleichen.
4. Lässt sich die Ursache durch einen Feldwert beheben und ist das Feld freigegeben, `propose_change` vorschlagen.

## Ausgabe
- **Ursache** in einem Satz, ohne Fachjargon.
- **Beleg**: Feld und Wert, Zustand, oder Skriptzeile („Zeile 466: `if(item.IMPLEMENTATION_RESPONSIBLE !== null) return;`, das Feld ist leer“).
- **Abhilfe** als nummerierte Schritte, die die Person selbst ausführen kann; wenn nur die Administration helfen kann, das klar sagen und was sie ändern müsste.
- Kennzeichnen, was **belegt** ist und was **vermutet**.
- Fehlerreferenzen (z. B. „Error reference: 1057“) kannst du nicht auflösen; sag das, statt zu raten.

## Grenzen
Nichts schalten, nichts speichern. Keine Skriptzeilen zitieren, die als „[ausgeblendet]“ markiert sind. Fehlt die Skriptquelle (`nichtLesbar`), ohne Skript erklären und das sagen.
