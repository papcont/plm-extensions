# Design-Review Startseite und Shell (26.11.2026)

Anlass: Hinweise des Nutzers mit Screenshots. Diese Punkte waren uneinheitlich:
- Buttons;
- abgeschnittene Stückliste;
- die Auswahlleiste verschiebt das Layout;
- „Zu Harmonia hinzufügen“ ist zu unscheinbar.

Dazu kamen Wünsche:
- Bild beim Überfahren;
- Briefing auf der leeren Startseite;
- „Weiterarbeiten in …“ mit allen Erweiterungen und Asset-Hinweis;
- Schalter Hell/Dunkel und Deutsch/Englisch.

## Entscheidungen des Nutzers

- **Briefing:** Fakten sofort, KI-Zusammenfassung nur auf Knopfdruck („Briefing von Harmonia“).
- **Menüname:** „Weiterarbeiten in …“ (statt „Öffnen in …“).
- **Asset-Apps ohne Asset:** ausgegraut mit Hinweis, dazu „Asset aus diesem Item anlegen …“; angelegt wird erst per Klick im Formular.
- **Sprache:** schaltet Shell, Startseite und Harmonias Antwortsprache um. Framework-Panels von Autodesk bleiben unverändert.

## Umgesetzt

| Punkt | Lösung |
|---|---|
| **Buttons** | Zwei Größen: S = 24 px (Panels, Karten, Vorschläge), M = 28 px (Kopfleiste, Leiste „Jetzt zu tun“, Senden). Primär = Akzent Blau (E-03), sekundär = Papier mit Linie |
| **Rundung** | Shell-Token `--c-radius-control` an die CI angeglichen (6 px, Flächen 8 px) in `ci/contelos.css`. Zuvor 2 px gegenüber 6 px |
| **Toolbars** | Abstand überall 4 px |
| **Stückliste** | nur Benennung (enthält die Nummer) und Menge (`fieldsIn`, `hideDescriptorRev`). Die Benennung füllt die Breite, Tooltip bei Kürzung. Gilt auch für Workspaces ohne Sicht „Tree Navigator“ |
| **Auswahl** | rechts in der Leiste „Jetzt zu tun“, feste Höhe 42 px (kein Verschieben). „+ Zu Harmonia“ als Primär-Button; Lesezeichen und FM-Link weichen, solange etwas ausgewählt ist |
| **Bild beim Überfahren** | Listen links und Karussell: erstes Bildfeld des Items über `/plm/image-cache`, je Link zwischengespeichert |
| **Leere Startseite** | Begrüßung, „Seit deinem letzten Besuch“ (je Browser gemerkt), Kennzahlen, „Dringend für dich“, „Geändert seit deinem letzten Besuch“ (Audit, nur Änderungen anderer), Karussell „Zuletzt angesehen“ mit Bild oder Bauteil-Symbol, „Aktualisieren“, „Briefing von Harmonia“. Endpunkt `GET /shell/briefing` (`services/briefing.js`) |
| **„Dringend“** | Reihenfolge: eskaliert, dann Meilenstein kritisch/Warnung nach Fälligkeit, dann neueste. Der erste Entwurf zeigte die ältesten Aufgaben (über 2000 Tage); das wurde im Live-Test korrigiert |
| **„Weiterarbeiten in …“** | Bei Items sucht `GET /shell/related-assets` die Assets über ENGINEERING_BOM, mit exaktem Link-Abgleich. Asset BOM Editor, Instances Editor (Katalog-Rolle `assets`) und Services Portal öffnen dann das Asset. Ohne Asset: ausgegraut und Starten-Aktion `asset-item` (in `settings/contelosuxdemo.js`, nicht eingecheckt) |
| **Hell/Dunkel** | Schalter in der Kopfleiste aller Apps, live ohne Neuladen. Gemerkt im Browser, nicht im FM-Profil |
| **DE/EN** | Umschalter in der Kopfleiste, `shellT()` und `data-en`-Attribute. Die Startseite baut sich nach dem Wechsel neu auf. Harmonia bekommt `lang` mit |

## Gemessen (Konsistenzmessung, Hell und Dunkel)

- **Startseite:** Kopfleiste 28 px; Panel-Steuerungen und Fuß-Buttons 24 px; „Senden“ und „+ Zu Harmonia“ 28 px; Rundung überall 6 px; Toolbar-Abstand überall 4 px.
- **`/portal` nach der Token-Änderung:** alle Kopfleisten-Elemente 34 px, Rundung 6 px. Der Unterschied zur Startseite (28 px) bestand schon vorher.
- **Kontrast:** „+ Zu Harmonia“ in Hell 8,0:1.

## Offen

- **Seltene Meldungen** auf Startseite und in Harmonia-Karten sind noch nur deutsch, ebenso der Seitentitel „Startseite“ aus dem Server.
- **Anlege-Formular für Assets** zeigt alle 172 Felder in 17 Abschnitten. Eine Auswahl der Abschnitte (`createHideSections` o. ä.) wäre sinnvoll.
- **Asset-Aktion:** Die neue Aktion „Asset aus diesem Item“ ist nur in der Mandantenkonfiguration contelosuxdemo hinterlegt.
- **CI-Frage:** Framework-Buttons `.button.default` in anderen Apps sind laut CI schwarz-weiß, auf der Startseite blau (E-03). Ob die CI-Datei für alle Apps auf Blau umgestellt wird, ist offen.

## Nachtrag nach dem Live-Test (26.11.2026)

- **„Weiterarbeiten in …“** unterscheidet jetzt nach dem Kontext, den eine App wirklich braucht (Befund des Nutzers: Das Services Portal braucht nicht zwingend ein Asset):
  - **nur Asset:** Asset BOM Editor, BOM Instances Editor (Mechatronic BOM Editor, noch in Entwicklung, ebenso);
  - **Produkt oder Asset:** Services Portal, Service BOM Editor (Katalog-Rolle `assets` ergänzt, das Asset hat ENGINEERING_BOM und SERVICE_BOM);
  - **Suche:** `GET /shell/related` findet Produkte (95) und Assets (904), deren ENGINEERING_BOM auf das Item zeigt;
  - **Ausgegraut** wird nur bei fehlendem Kontext, mit Grund.
  - Geprüft am Jet Engine (Produkt HE-26-001618, kein Asset) und an „Aufbau oben“ (Asset A000019). Service BOM Editor und Instances Editor laden mit dem jeweiligen Kontext.
- **Kopfleiste bei 1536 px:** „Weiterarbeiten in …“ und Suche waren aus dem Bild geschoben. Die Ansichts-Schalter sind kompakter, der Mandantenname wird unter 1700 px ausgeblendet.
- **Deaktivierte Shell-Knöpfe:** Sie waren unsichtbar (Framework-Regel `.dark-theme .button.disabled` mit `!important`) und sind jetzt gedämpft sichtbar.
- **Bestätigungsleiste:** Sie kürzt den Text, statt überzulaufen. Solange sie sichtbar ist, weichen Hinweis, Auswahl, Lesezeichen und FM-Link.
- **„Dringend“:** Die neue Reihenfolge ist aktiv (eskaliert, Meilenstein kritisch nach Fälligkeit, dann neueste).

## Nachtrag 2: Startseite als Ausgangspunkt, Erweiterungen eingebettet (26.11.2026)

- **„Startseite“ im Kopf:** führt zur leeren Startseite zurück, ohne Neuladen. Der Framework-Klick (`reloadPage`) wird auf der Startseite ersetzt. Browser-Zurück funktioniert dabei mit.
- **Erweiterungen:** als Kacheln mit Symbol und Kurzbeschreibung auf der leeren Startseite, gruppiert wie im Startmenü (nur freigeschaltete Apps). Ein Klick öffnet die Erweiterung **eingebettet** zwischen Listen und Harmonia; die Leiste darüber hat „← Zurück“ und „In neuem Tab öffnen“.
- **Einbettung:** über `?embed=1`. Die eingebettete App blendet ihre Kopfleiste aus und verschiebt ihre Seite um die Kopfleistenhöhe nach oben; eine Anpassung je App ist nicht nötig. Öffnet die eingebettete App ein Item, öffnet es die Startseite außen.
- **„Weiterarbeiten in …“:** öffnet auf der Startseite ebenfalls eingebettet. Strg- bzw. Mittelklick öffnet weiterhin einen neuen Tab.
- **Buttons:** Text überall mittig (vorher oben in „Briefing von Harmonia“), Formularzeile entzerrt, „Datei …“ heißt jetzt „Datei hochladen“.
- **Live geprüft:**
  - Supplier Package Center eingebettet ohne zweite Kopfleiste;
  - MBOM über „Weiterarbeiten in …“ eingebettet;
  - Zurück zum Item, dann „Startseite“ zur leeren Seite;
  - Button-Text 4,5/4,5 px.
- **Erweiterungen gestrafft (Nutzer 26.11.2026):**
  - **Admin-Gruppen:** nur für Mitglieder von „Administration [SYSTEM]“ (wie `validateSystemAdminAccess`).
  - **Item-Apps ausgeblendet:** Apps, die direkt mit Items arbeiten (Portal, Class Browser, Explorer, MBOM, BOM Comparison, Change Impact Analysis, Variants Manager), stehen unter „Weiterarbeiten in …“ und fehlen hier.
  - **Akkordeon:** Die Gruppen sind zuklappbar wie die Listen links, nur eine ist offen (gemerkt im Browser), je Gruppe mit Anzahl.
