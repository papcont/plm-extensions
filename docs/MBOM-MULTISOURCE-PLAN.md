# MBOM-Editor mit mehreren Quell-Stücklisten (Plan, nicht gebaut)

Übernommen am 27.11.2026 aus dem Kandidaten `mbom-multisource` (Stand 19.05.2026, PLAN-integration Schritt 6), gestrafft.
Der dortige Code (Kopie von `mbom.js` mit fest eingebautem Reiter „Elektro“) ist archiviert: veraltet gegenüber `apps/mbom.js`
(u. a. ohne MBOM-Vorlagen), Elektro fest verdrahtet, Herkunft nicht gespeichert. **Bauen erst, wenn ein Kunde eine zweite
Quell-Stückliste im MBOM-Editor braucht.**

## Zielbild
Der MBOM-Editor (`/mbom`, `public/javascripts/apps/mbom.js`) lädt neben der EBOM weitere verknüpfte Quell-Stücklisten
(z. B. Elektro-, optional Service-Stückliste) und fügt deren Teile kontrolliert in die MBOM ein, gleicht Mengen ab und speichert.
Die MBOM bleibt führend; die Quellen dienen zum Abgleich, Auswählen und Einfügen.

## Abgrenzung
| Fall | Werkzeug |
|---|---|
| Eine MBOM aus EBOM plus weiteren Quell-Stücklisten am selben Artikel | **dieser Plan** (Erweiterung von `mbom.js`) |
| M- und E-Stückliste zu einer Prozess-Stückliste zusammenführen, mit eigenem Prozess-Workspace und EPLAN-Orten | `mepbom` (VisiConsult) |
| M-/E-Zuordnung über Zuordnungstabellen am Equipment | `mealign` (VisiConsult) |
| Mechatronik je Asset | `mebom` (dev) |

## Grundsätze
- `mbom` bleibt die eine App; keine weitere Kopie (heute schon `mbom` und `mbom-upgrade`).
- Abwärtskompatibel: ohne neue Einstellung arbeitet der Editor wie heute nur mit `workspaceEBOM`.
- Quellen über Einstellung, nicht fest im Code: `applications.mbom.sourceBOMs`, mandantenspezifisch in `settings/<mandant>.js`.
- Aus `compare` nur Konzepte übernehmen (Zähler, Filter, Statusfarben), aus `sbom` das Quelle/Ziel-Denken.

```js
sourceBOMs : [
    { id : 'ebom',     label : 'EBOM',         fieldId : 'ENGINEERING_BOM', bomView : 'MBOM Transition', depth : 10 },
    { id : 'electric', label : 'Electric BOM', fieldId : 'ELECTRIC_BOM',    bomView : 'MBOM Transition', depth : 10 }
]
```

## Stand im Mandanten contelosuxdemo
- Feld `ELECTRIC_BOM` (Auswahlliste, Workspace Items 57) existiert (Snapshot `docs/tenant-discovery/snapshots/contelosuxdemo-extensions-check/contelosuxdemo-2026-11-26/fields-57.json`).
- Felder für die Herkunft an der Stücklistenkante fehlen; Vorschlag: `SOURCE_BOM_TYPE`, `SOURCE_ROOT_ITEM`, `SOURCE_BOM_LINK`.

## Risiken
- Die Abgleichslogik nutzt EBOM-Felder (`EBOM_ROOT_ITEM`, `IS_EBOM_ITEM`); ohne Herkunftsfeld würde ein Elektro-Teil beim Speichern als `IS_EBOM_ITEM = false` landen.
- Quellen können verschiedene BOM-Ansichten, Felder und Revisionslogik haben; Elektro-Teile stehen nicht an derselben Baumposition (reiner Baumvergleich zu schwach).
- Speichern darf keine bestehenden MBOM-Beziehungen verlieren.

## Offene Fachentscheidungen
1. Welche Quellen außer EBOM und Elektro?
2. Elektro-Teile automatisch über Prozesscodes zuordnen oder immer von Hand platzieren?
3. Herkunft je Stücklistenkante speichern (Felder anlegen)?
4. Mengen je Quelle getrennt bewerten (Empfehlung) oder gemeinsam?
5. BOM-Ansicht der Elektro-Stückliste.

## Umsetzung in drei Schritten
1. **Einstellung und Datenstruktur** (ohne sichtbare Änderung): `sourceBOMs` mit Rückfall auf `workspaceEBOM`, interne Struktur je Quelle. Prüfen: Editor startet mit alter und neuer Einstellung gleich.
2. **Reiter, Laden, Status, Einfügen:** ein Reiter je Quelle mit eigenem Leer-/Fehlerzustand; Status je Quelle (fehlt, Menge abweichend, Revision abweichend, passt, schon aus anderer Quelle platziert); Einfügen (`insertFromEBOMToMBOM`) für alle Quellen. Prüfen: fehlendes Teil markiert, Mehrfachverwendung richtig gezählt, Elektro-Teil nie als EBOM-Treffer.
3. **Speichern mit Herkunft, Komfort:** Herkunftsfelder schreiben statt falschem `IS_EBOM_ITEM`; Filter im Reiter „Add Items“, Viewer-Farben je Quelle.

Aufwand grob: Schritte 1–2 etwa 3–5 Personentage (300–500 geänderte Zeilen in `mbom.js` mit Regressionstest), Schritt 3 mit Mandantenfeldern 1–2, Viewer und Filter 2.

## Fertig, wenn
- Der Editor arbeitet für EBOM → MBOM unverändert.
- Eine zweite Quelle lässt sich per Einstellung zuschalten und erscheint als eigener Reiter, wenn sie am Artikel verknüpft ist.
- Ihre Teile lassen sich einfügen; der Mengenstatus stimmt je Quelle.
- Speichern schreibt keine falschen EBOM-Marker; fehlt eine Quelle, läuft der Rest weiter.
- Einstellung und nötige FM-Felder sind dokumentiert.

Als Muster im Archiv brauchbar: `loadElectricBOM()` und `setElectricStatusBar()` in
`P73_Konsolidiert/plm-extensions/_archiv/mbom-multisource/public/javascripts/dev/mbom-multisource.js`.
