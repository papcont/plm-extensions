# Handpflege contelosuxdemo (Contelos)

- Contelos-Testmandant. Daten sind Testdaten; viele Problem Reports im Zustand „Create“ sind Übungen.
- Endzustände: Problem Reports „Completed“, „Closed“; Change Requests „Completed“, „Cancelled“, „Rejected“; Change Orders „Implemented“, „Released“, „Cancelled“; Design Reviews „Completed“.
- Items (57) sind revisionsgesteuert ohne eigenen Workflow; Änderungen laufen über Change Requests/Change Orders bzw. Quick Releases (78).
- Problem Report: Verknüpfungsfeld zum Teil ist AFFECTED_ITEM, betroffene Teile zusätzlich unter „Betroffene Items“; Fotos in IMAGE_1–IMAGE_3.
- Change Request: PROBLEM_REPORT verweist auf den auslösenden Problem Report, AFFECTED_ITEM auf das Teil.
- Abschnitt „Harmonia Memory“ an Items (AI_MEMORY_*): Gedächtnis von Harmonia zum Item.
- Lean Change Orders (1033): direkte Freigabe („Perform Direct Approval“) für Erstfreigaben; Änderungen an Released/Production-Items („Revise“, „Production Revision“) sind seit 26.11.2026 für 1033 freigeschaltet. Pre-Release führt über „Release to Production“ nach Production, nicht nach Released.

## Bekannte Fehlermeldungen
- **LCO „Approve“ → „There has been a problem running a custom action (Lean Change Orders WF Actions) … Current state: [REVIEW]. Expected: [APPROVED]“**: Das Aktionsskript schaltet in einem Lauf „Upon (final) Approval“ und, wenn „Responsible“ (IMPLEMENTATION_RESPONSIBLE) leer ist, sofort „Close“ (Zeilen 426 und 466–468). FM prüft „Close“ gegen den alten Zustand Review. Abhilfe (getestet 26.11.2026 an LCO-000015): „Responsible“ im Abschnitt „Required Implementation Activities“ setzen. Das geht auch in Review (Details → Bearbeiten); danach „Approve“ erneut ausführen, der LCO geht nach „Approved“ und bleibt dort, bis jemand „Close“ ausführt. Kein „Return“ nötig. Für neue LCOs: „Responsible“ gleich beim Anlegen setzen. Dauerhafte Lösung: Skriptkorrektur durch die Administration.
- **„Item … is not a working version“** beim Eintragen in einen LCO: Der Link zeigt auf eine freigegebene Revision; die Arbeitsversion hat eine andere dmsId (Reiter „Versionen“).
- **„Item … cannot be added as no lifecycle transitions are available“**: Für diesen Change-Workspace ist im Status-Editor kein Übergang aus dem Zustand des Items freigeschaltet.
- **„Could not find section …“** beim Speichern über die API: Der Aufruf nennt den Abschnitt mit dem Workspace-Link statt mit dem Link am Item (`…/items/<id>/views/1/sections/<sec>`), oder der Abschnitt ist im aktuellen Zustand nicht sichtbar. Ob er gesperrt ist, zeigt `gesperrteAbschnitte`.
- **Fehlerreferenz (Error reference: …)**: verweist auf das Autodesk-Server-Log, nicht abrufbar.
