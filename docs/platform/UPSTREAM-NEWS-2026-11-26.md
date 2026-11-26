# Upstream-News plm-extensions – 26.11.2026

Erzeugt mit Skill `extension-news` (`~/.claude/skills/extension-news/`). Nur gelesen: `git fetch upstream`, Vergleich im Speicher, nichts gemergt, nichts gepusht.

## Kurzfazit

1. **`feature/platform-shell` enthält die Übernahme 2026-10 nicht.** Der Branch `feature/upstream-2026-10` (Commit `30507a4f`, 3-Wege-Merge von upstream `18457dee`) steckt nur in den Kundenzweigen (Feige, VisiConsult, platform-kunden). Bei uns fehlen damit u. a. Bestätigungsdialoge, Drag & Drop für Anhänge, Viewer-Erweiterungen, `compareBy` im BOM-Vergleich, Portal-Updates und die gehärteten Storage-Pfade. Aus dieser Übernahme sind bisher nur die Auth-Teile nachgezogen (`32aef2a4`).
2. Seit `18457dee` hat upstream **53 weitere Commits** (bis `0e3c0fd7` vom 26.11.). Davon sind 40 von 71 Dateien bei uns unverändert und **gefahrlos übernehmbar**. 8 Dateien mergen automatisch, 11 haben Konflikte: vor allem `routes/landing.js` (16 Stellen), `routes/plm.js` (3), `settings.js` (2) und `settings/custom.js` (3).
3. Empfehlung: **erst `feature/upstream-2026-10` in `feature/platform-shell` nachholen** (5 Konfliktdateien: `app.js`, `package.json`, `routes/landing.js`, `routes/services.js`, `settings.js`), **dann die 53 Commits als zweite Übernahme** `feature/upstream-2026-11`. Grober Aufwand: 0,5 Tag für Schritt 1 und 1 Tag für Schritt 2 inklusive Test auf contelosuxdemo.
4. An unseren eigenen Dateien (Shell, Startseite, Katalog, eigene Apps) kollidiert inhaltlich fast nichts. Die Reibung liegt in den gemeinsam geänderten Dateien `landing.js`, `plm.js` und `settings.js` sowie im Startmenü (`start.pug`/`start.css`).

## Ausgangslage

| | Stand |
|---|---|
| upstream/main | `0e3c0fd7` 26.11.2026 „Improved panel filtering“ |
| Letzte Übernahme (Upstream-Stand) | `18457dee` 16.10.2026, übernommen in `30507a4f` auf `feature/upstream-2026-10` |
| Unser Stand | `feature/platform-shell` `849c28e8` 26.11.2026 |
| Gemeinsame Git-Historie mit upstream | keine, deshalb Vergleich je Datei (3-Wege mit Basis `18457dee`) |
| Übernahme 2026-10 in platform-shell? | **nein**, nur Auth-Teile in `32aef2a4` |
| Simulierter Merge `feature/upstream-2026-10` → platform-shell | Konflikte in `app.js`, `package.json`, `routes/landing.js`, `routes/services.js`, `settings.js` |
| Node-Version lokal | v24.19.0, upstream verlangt jetzt `>=22.13`, passt |

## Empfehlungen

Sortiert nach Sicherheit/Bugfix, Framework/Panels, Apps, CSS und Doku/KI. In der Spalte „Kollision“ steht, welche unserer Anpassungen betroffen sind.

| Änderung | Commits | Was | Kollision | Empfehlung | Begründung |
|---|---|---|---|---|---|
| Sicherheit: Session-, Token- und Link-Prüfung | `06afe96f`, `a2eebfb7` | `validatePLMSession`, `validateLinkParameters`, Tenant-Prüfung, Token-Erneuerung | schon in `32aef2a4` portiert; `landing.js` 16 Konfliktstellen | **anpassen** | Inhaltlich vorhanden. Beim Merge unsere Fassung behalten und nur die Abweichungen von `a2eebfb7` (Erneuerung zusammengelegt) gegenlesen. |
| Sicherheit: Uploads gekapselt | `06afe96f` (`lib/uploads.js`) | Größen- und Anzahlgrenze, je Anfrage eigener Ordner, Aufräumen | `routes/plm.js` Konflikt 3, unsere Anhang-Routen (Lieferantenpakete) | **übernehmen** | Behebt Überschreiben gleichnamiger Uploads verschiedener Nutzer. Unsere eigenen Upload-Stellen danach auf `uploadMiddleware` umstellen. |
| Bugfix Startproblem exceljs | `6eef5ff6` | Server startet ohne Fehler, wenn exceljs fehlt bzw. spät lädt | `bin/www` Konflikt 1 (unsere Startausgabe) | **übernehmen** | Kleiner Fix. Konflikt betrifft nur die Ausgabezeilen. |
| Bugfix Bearbeiten von Item Details | `e1a656a9`, `0125f49b` | Speichern von Feldern repariert bzw. robuster | `routes/plm.js` | **übernehmen** | Betrifft alle Masken mit `editable:true`, auch Startseite und Cockpits. |
| Bugfix BOM | `11282ab5`, `070da7b2`, `702c3754`, `6bbff95e` | Sortierung nach `fieldsIn`, berechnete Felder, `insertBOMPartsList`, MBOM-Speichern | keine, Dateien bei uns unverändert bzw. automatisch | **übernehmen** | Reine Fehlerbehebungen. |
| Viewer: Viewables aus Vault | `79fdaedb` | Neue Option im Environment, Viewer lädt aus Vault statt aus PLM | `environments/template.js` Konflikt 2, `routes/pdm.js` Konflikt 1, `landing.js` | **übernehmen**, Option aus lassen | Nützlich für Kunden mit Vault (VisiConsult). Unser `environment.js` ist lokal und nicht versioniert, deshalb die neue Option dort von Hand nachtragen. |
| Neue Option `fieldsLimit` (ersetzt `tableColumnsLimit` bei BOM/Trees) | `941eeb1e` | Spaltenbegrenzung für fast alle Panels einheitlich | **ja**: `settings.js:1120` (portal → insertBOM `tableColumnsLimit : 1`) wirkt danach nicht mehr | **anpassen** | Nach dem Merge in `settings.js` auf `fieldsLimit : 1` umstellen. Upstream hat dieselbe Altlast in `settings.js:1510`. `insertWorkspaceViews` (explorer.js) liest weiter `tableColumnsLimit`, das bleibt. |
| Neues Panel `insertGridRowDetails` | `a9f099f9` | Eine Grid-Zeile als bearbeitbares Formular | keine | **übernehmen** | Gut für Lieferantenpakete und Prüfpläne (Grid-Zeile im Detail). In `fm-extensions-design` (panels.md) nachtragen. |
| Neue Optionen `expandContents`, `expandSettings`, `multiSelect`, `revisionFieldId`, `bookmark` | `8ea46ca7`, `941eeb1e`, `38d40734` | Inhalte aufklappen (Anhänge, Grid, Managed Items), Mehrfachauswahl, Revisionsfeld | keine, `registry.js` bei uns unverändert | **übernehmen** | Nur additiv. Danach Studio und Skill `fm-extensions-design` gegen die Registry abgleichen. |
| Panelfilter verbessert | `0e3c0fd7` | `filterPanelContent` robuster | keine | **übernehmen** | Eigene Apps rufen die Funktion nicht direkt auf. |
| `insertHeaderSubtitleWithReference()` | `19abff5f`, `f47fdae6` | Untertitel mit Link zum Bezugsobjekt | keine | **übernehmen** | Kann die Shell-Kopfleiste später nutzen, z. B. „gehört zu …“. |
| Plattform-Erkennung | `ab655d3c` | Client- und Plattform-Erkennung (Browser/Addin) verbessert | `utils.js` automatisch | **übernehmen** | Wichtig für Addins und Einbettung. Nach dem Merge `?embed=1` in der Shell testen. |
| Hot-Deployment eigener Apps (`/:app` aus `views/custom/*.pug`) | `20a1cbfa` | Neue Apps ohne Neustart über eine Pug-Datei | `routes/landing.js` Konflikt; Route fängt alle restlichen `/<name>` ab | **anpassen** | Gut für den Katalog. Die Route muss **nach** allen unseren Routen (`/home`, `/shell/...`) stehen, und `views/custom/` gibt es bei uns noch nicht. Erst übernehmen, wenn der Katalog (`settings/catalog.js`) solche Apps kennt, sonst erscheinen sie ohne Shell-Kachel. |
| Standard-Workspaces in Einstellungen | `599b142e`, `06625fca` | `workspaceIds` um `qualityInspections` (101), `requirementSpecifications` (142), `requirementValidations` (144) ergänzt; in `custom.js` Asset-IDs entfernt | `settings/custom.js` Konflikt 3 (wir nutzen `assets`, `assetItems`, `assetServices`) | **anpassen** | Neue Schlüssel übernehmen, unsere Asset-IDs behalten. IDs gelten für upstreams Demo-Mandanten; für contelosuxdemo im Mandanten-Settings prüfen. |
| Requirements Validation Matrix (Vorschau) | `97488c71`, `d2ab69b7` | Neue Matrix-App (`dev/matrix`) und Konfiguration `product-requirements` in `settings.js` | `settings.js` Konflikt; App ist `dev`, nicht geroutet | **übernehmen**, nicht in den Katalog | Passt zu unserem Requirements-Coverage-Cockpit, ist aber Vorschau. Erst nach Prüfung der Workspaces 142/144 im Mandanten freischalten. |
| Specification Editor | `f1e85264`, `a629bb3b`, `8b629c08` | Menü, D&D, Kopfbereich, schmale Bildschirme | keine | **übernehmen** | Dateien bei uns unverändert. |
| BOM Comparison: PDM-Revision und Viewer-Abgleich | `38d40734` | Vergleich nach PDM-Revision, Ausrichtung der Viewer | keine | **übernehmen** | Setzt `compareBy` aus der Übernahme 2026-10 voraus, deshalb erst nach Schritt 1. |
| Portal: BOM-Datei-Download | `cce6835e` | Downloadpanel mit Vorschau, Dateien aus Unterknoten | `plm.js`, `landing.js` | **übernehmen** | Portal wird bei uns eingebettet genutzt. |
| Tenant Comparison | `d7d83f4c`, `03adff4f`, `d8fc86b8`, `b6608b3a`, `49ce2095` | Hinweise auf fehlende Client-ID, Matrixunterschiede, Stil | keine | **übernehmen** | Admin-Werkzeug, ohne Risiko. |
| Inventor-Addin | `7c60faf0`, `2164f358` | Interaktionen mit Inventor, Ablagezone | keine | **übernehmen** | Für Feige und C.A.I. interessant. |
| PDM-Beispiele | `0b229ad6` | Vault-ID-Ermittlung repariert | keine | **übernehmen** | Fix. |
| Class Browser | `5a8e1e10` | Inhalt des Details-Panels konfigurierbar | keine | **übernehmen** | Additiv. |
| Startmenü-Styling | `4253feba` | `start.pug`/`start.css` überarbeitet | **ja**: beide Konflikt 1, unser Startmenü in der Shell | **anpassen** | Nur die Teile übernehmen, die die Shell nicht überdeckt. Danach Screenshot-Vergleich der Startseite und einer eingebetteten App. |
| Framework-CSS und Icons | `47b2d640`, `a28f0fbb`, `ff0a4069` | Neue Icons, kleinere Korrekturen in `styles.css`, `basic.css`, `colors.css`, `viewer.css`, `dialogs.css` | keine entfernten Klassen, die `shell.css` nutzt (geprüft: nur `.icon-group-add` fällt weg, bei uns nicht verwendet) | **übernehmen** | Danach Design-Konsistenz kurz messen, besonders `colors.css` (Contelos-Akzent `#004f9e`). |
| Unbenutztes Framework entfernt, Node ≥ 22.13 | `15057cd1`, `a597d43e` | `serve-index` raus, `engines` gesetzt | `app.js` Konflikt 2, `package.json` | **übernehmen** | Lokal läuft Node 24. |
| Scope `profapi:img-profile:read` entfernt | `39c899fe` | Kein Profilbild-Scope mehr beim Login | `landing.js`, `plm.js` | **übernehmen** | Weniger Berechtigungen. Prüfen, ob die Shell-Kopfleiste das Profilbild noch braucht. |
| Ordner für eigene Bilder | `adc4fa17` | `storage/images` wird angelegt | `bin/www` | **übernehmen** | Mit `6eef5ff6` zusammen. |
| KI-Skills von upstream (`.claude/skills/appdev-*`, `server-*`, `setup-*`, `.claude/settings.json`) | `40c3f441`, `91644ae6` | Claude-Code-Skills für App-Anlage, Server-Start, Release | überschneiden sich mit unseren Skills (`fm-extensions-design`) und CLAUDE.md-Regeln | **weglassen** (lesen und Gutes in eigene Skills übernehmen) | `.claude/settings.json` würde Projektberechtigungen setzen. `appdev-*` beschreibt upstreams Menü und Ablage, nicht Shell und Katalog. |
| Doku und README | `f5dba8d6`, `18457dee` u. a. | Videolinks, Doku-Seiten | `README.md` automatisch | **übernehmen** | Ohne Risiko. |

## Anpassungsliste nach dem Merge

1. **Schritt 1 (Übernahme 2026-10 nachholen):** Konflikte in `app.js`, `package.json`, `routes/landing.js`, `routes/services.js` und `settings.js` lösen. Unsere Routen (`/home`, `/shell/...`, Release) und unsere Settings-Blöcke bleiben.
2. **`settings.js:1120`** (portal → insertBOM): `tableColumnsLimit : 1` → `fieldsLimit : 1`.
3. **`settings/custom.js`:** neue `workspaceIds` (`qualityInspections`, `requirementSpecifications`, `requirementValidations`) übernehmen, `assets`/`assetItems`/`assetServices` behalten.
4. **`environment.js`** (lokal, nicht versioniert): neue Vault-Viewer-Option aus `environments/template.js` von Hand nachtragen (Standard aus).
5. **`routes/landing.js`:** Hot-Deployment-Route `/:app` nur ans Ende setzen, wenn der Katalog sie kennt, sonst auskommentiert lassen.
6. **Startmenü:** `start.pug`/`start.css` von Hand mergen, danach Screenshots der Startseite und einer eingebetteten App (`?embed=1`).
7. **Bekannte Altlast, unabhängig vom Merge:** In `settings.js` (Zeilen 229, 241, 493, 578, 914, 2001) und in eigenen Apps (`abom.js:330`, `instances.js:242`, `reviews.js:381`, `sbom.js:269`, `variants-bom.js:176`, `variants.js:281`) steht `path : true`. Die Option heißt im Framework `treePath`; `path` wird still ignoriert. Upstream hat das in seiner `settings.js` jetzt korrigiert (`d2ab69b7`). Je Fundstelle prüfen, ob der Baumpfad gewünscht ist.
8. Skill `fm-extensions-design` (panels.md) um `insertGridRowDetails`, `fieldsLimit`, `expandContents`, `expandSettings`, `multiSelect` und `revisionFieldId` ergänzen.

## Anhang: Rohvergleich (Skriptausgabe)

Erzeugt mit `bash ~/.claude/skills/extension-news/scripts/upstream-vergleich.sh .`


- upstream/main: `0e3c0fd7 2026-11-26 [UPD : Framework] Improved panel filtering`
- Letzte Übernahme (Upstream-Stand): `18457dee 2026-10-16 [DOC : Specification Editor] Updated video link`
- Unser Stand: `feature/platform-shell 849c28e8 2026-11-26`
- **Achtung:** Übernahme-Commit `30507a4f` (Branch `feature/upstream-2026-10`) ist NICHT in unserem Stand. Vergleich rechnet mit simuliertem Merge.
  - Konflikte beim Nachholen dieser Übernahme: `app.js`, `package.json`, `routes/landing.js`, `routes/services.js`, `settings.js`
- Neue Upstream-Commits: 53

### Commits

| Datum | Commit | Betreff | Dateien |
|---|---|---|---|
| 2026-10-20 | `d7d83f4c` | [UPD : Tenant Comparison] Add hints about missing client ID | comparison.js comparison.css comparison.pug admin-comparison.pug |
| 2026-10-20 | `03adff4f` | [UPD : Tenant Comparison] Minor quality improvements | comparison.js comparison.css |
| 2026-10-21 | `d8fc86b8` | [UPD : Tenant Comparison] Improved console output | comparison.js |
| 2026-10-27 | `a28f0fbb` | [UPD : Framework] Additional icons | fonts.css icons.pug |
| 2026-10-27 | `15057cd1` | [Cleanup] Removal of unused framework | app.js |
| 2026-10-27 | `f5dba8d6` | [DOC : Framework] Readme update (video link) | README.md |
| 2026-10-27 | `9736d15d` | [UPD : PDE] Display single BOM column in initial layout only | explorer.js |
| 2026-10-27 | `a9f099f9` | [NEW : Framework] Added new panel type InsertGridRowDetails | item.js registry.js landing.pug |
| 2026-10-27 | `97488c71` | [PREVIEW : Matrix] Added preview of Requirements Validation Matrix | matrix.js registry.js utils.js matrix.css settings.js matrix.pug |
| 2026-10-27 | `d2ab69b7` | [UPD : Matrix] Updated styling and configuration for the Matrix displays | content.js matrix.css settings.js |
| 2026-10-30 | `980c9b53` | [BUG : Chrome Extension] Fixed issue with main menu of latest tenant update | content.js |
| 2026-10-30 | `38d40734` | [UPD : BOM Comparison] Enabled comparison by PDM Revision and Viewer Alignment | compare.js item.js registry.js compare.pug |
| 2026-10-30 | `39c899fe` | [UPD : Framework] Removed reference to scope profapi:img-profile:read | landing.js plm.js |
| 2026-10-30 | `a597d43e` | [UPD : Framework] Enforce minimum node version | package.json |
| 2026-10-30 | `bc8d4ef6` | [UPD : Framework] Registry update | registry.js |
| 2026-10-30 | `06afe96f` | [UPD : Framework] Multiple framework updates for security and quality | settings.json .gitignore app.js www uploads.js item.js utils.js item.css dialogs.css styles.css aps.js landing.js plm.js |
| 2026-10-30 | `e1a656a9` | [BUG : Framework] Fixed bug when editing item details | plm.js |
| 2026-10-30 | `19abff5f` | [UPD : Framework] Added function insertHeaderSubtitleWithReference() | utils.js |
| 2026-10-30 | `f47fdae6` | [CSS : Framework] Added classes for function insertHeaderSubtitleWithReference() | styles.css |
| 2026-10-30 | `8b629c08` | [UPD : Specification Editor] Removed browser console outputs | editor.js |
| 2026-10-30 | `a629bb3b` | [BUG : Specification Editor] Prevent toolbar truncation for low screen width | editor.css |
| 2026-11-02 | `b6608b3a` | [CSS : Tenant Comparison] Style Update | comparison.css |
| 2026-11-02 | `f1e85264` | [UPD : Specification Editor] New Features (menu, d&d, header) | editor.js editor.css settings.js editor.pug app-editor.pug |
| 2026-11-02 | `16604276` | [CLP : Framework] Remove console log outputs | storage.js |
| 2026-11-03 | `a2eebfb7` | [UPD : Framework] Updated session/token handling and renewal | landing.js |
| 2026-11-04 | `cce6835e` | [UPD : Framework] BOM File Download improvements (in PLM Portal) | portal.js utils.js portal.css styles.css landing.js plm.js landing.pug |
| 2026-11-04 | `79fdaedb` | [NEW : Framework] Viewers now can use viewables from Vault instead of PLM if needed (see new option in environment file) | app.js www environment.js template.js viewer.js landing.js pdm.js plm.js landing.pug |
| 2026-11-10 | `e5fd4797` | [BUG : Framework] Fixed typo | environment.js template.js |
| 2026-11-10 | `adc4fa17` | [UPD : Framework] Added folder for custom images | .gitignore |
| 2026-11-10 | `6bbff95e` | [BUG : MBOM Editor] Save failed adding BOM row items | mbom.js plm.js |
| 2026-11-10 | `11282ab5` | [BUG : Framework] Fixed an issue when sorting bom columns per fieldsIn | utils.js |
| 2026-11-11 | `ae04b478` | [BUG : Framework] Fixed typo | template.js |
| 2026-11-12 | `4253feba` | [CSS : Framework] Improve Start Menu styling | start.css start.pug |
| 2026-11-12 | `49ce2095` | [UPD : Tenant Comparison] Improved feedback about differences (matrixes) | comparison.js |
| 2026-11-20 | `6eef5ff6` | [BUG : Framework] Fixed startup issue with exceljs | www package.json plm.js |
| 2026-11-20 | `40c3f441` | [AI : Framework] Addition of basic AI skills | SKILL.md SKILL.md SKILL.md SKILL.md .gitignore |
| 2026-11-24 | `941eeb1e` | [UPD : Framework] Added param fieldsLimit & Enhanced BOM display | registry.js utils.js addins.css styles.css settings.js addins.pug |
| 2026-11-24 | `070da7b2` | [UPD : Framework] Fixed computed field display in BOM panels | item.js |
| 2026-11-24 | `2164f358` | [CSS : Addins] Improved files drop zone display | addins.css addins.pug |
| 2026-11-24 | `7c60faf0` | [UPD : Addins] Added Inventor interactions | item.js addins.js settings.js |
| 2026-11-26 | `47b2d640` | [CSS : Framework] Additional Icons | fonts.css icons.pug |
| 2026-11-26 | `ab655d3c` | [UPD : Platform] Improved client platform detection | service.js viewer.js utils.js |
| 2026-11-26 | `06625fca` | [UPD : Platform] Updated standard workspaces in custom settings file | custom.js |
| 2026-11-26 | `702c3754` | [BUG : Platfrom] Fixed issue in insertBOMPartsList() | item.js registry.js |
| 2026-11-26 | `20a1cbfa` | [NEW : Platform] Enable live deployment of custom applications | landing.js landing.pug |
| 2026-11-26 | `91644ae6` | [NEW : Platform] Addition of AI skills (Claude Code) | SKILL.md SKILL.md SKILL.md SKILL.md SKILL.md SKILL.md SKILL.md |
| 2026-11-26 | `599b142e` | [UPD : Platform] Addition of standard workspaces in settings | settings.js |
| 2026-11-26 | `ff0a4069` | [UPD : Framework] Minor framework enhancements & fixes | item.js nav.js studio.js viewer.css basic.css colors.css styles.css plm.js |
| 2026-11-26 | `0b229ad6` | [UPD : PDM Examples] Fixed Vault ID retrieval | pdm.js |
| 2026-11-26 | `8ea46ca7` | [UPD : Framework] Added panel options expandContents / expandSettings | registry.js utils.js |
| 2026-11-26 | `5a8e1e10` | [UPD : Class Browser] Details Panel contents now are configurable | classes.js dnd.css settings.js app-class-browser.pug |
| 2026-11-26 | `0125f49b` | [UPD : Framework] Improve property updates | plm.js |
| 2026-11-26 | `0e3c0fd7` | [UPD : Framework] Improved panel filtering | utils.js |

### Dateien

Status: *übernommen* = bei uns schon wie upstream; *sauber* = bei uns unverändert seit Basis; *automatisch* = 3-Wege-Merge ohne Konflikt; *Konflikt n* = n Konfliktstellen; *neu* = Datei gibt es bei uns nicht. Spalte *von uns geändert*: unsere Datei weicht vom Upstream-Stand der Basis ab.

| Datei | Upstream | Status | von uns geändert | +/- upstream |
|---|---|---|---|---|
| `.claude/settings.json` | A | neu | – | +14/-0 |
| `.claude/skills/appdev-1-create/SKILL.md` | A | neu | – | +174/-0 |
| `.claude/skills/appdev-2-coding/SKILL.md` | A | neu | – | +163/-0 |
| `.claude/skills/appdev-3-menu/SKILL.md` | A | neu | – | +25/-0 |
| `.claude/skills/appdev-4-review/SKILL.md` | A | neu | – | +21/-0 |
| `.claude/skills/appdev-5-doc/SKILL.md` | A | neu | – | +20/-0 |
| `.claude/skills/appdev-6-release/SKILL.md` | A | neu | – | +21/-0 |
| `.claude/skills/appdev-9-delete/SKILL.md` | A | neu | – | +95/-0 |
| `.claude/skills/server-start/SKILL.md` | A | neu | – | +61/-0 |
| `.claude/skills/server-stop/SKILL.md` | A | neu | – | +40/-0 |
| `.claude/skills/setup-2-landing/SKILL.md` | A | neu | – | +20/-0 |
| `.claude/skills/setup-3-enablement/SKILL.md` | A | neu | – | +20/-0 |
| `.gitignore` | M | automatisch | ja | +3/-1 |
| `README.md` | M | automatisch | ja | +1/-1 |
| `app.js` | M | Konflikt 2, Übernahme-Konflikt offen | ja | +11/-5 |
| `bin/www` | M | Konflikt 1 | ja | +11/-14 |
| `chrome/content.js` | M | sauber | nein | +3/-3 |
| `environment.js` | M | bei uns gelöscht | nein | +129/-29 |
| `environments/template.js` | M | Konflikt 2 | ja | +129/-29 |
| `lib/uploads.js` | A | neu | – | +141/-0 |
| `package.json` | M | automatisch, Übernahme-Konflikt offen | ja | +6/-2 |
| `public/javascripts/addins/item.js` | M | sauber | nein | +11/-3 |
| `public/javascripts/admin/comparison.js` | M | sauber | nein | +101/-69 |
| `public/javascripts/apps/classes.js` | M | sauber | nein | +7/-28 |
| `public/javascripts/apps/compare.js` | M | sauber | nein | +123/-3 |
| `public/javascripts/apps/editor.js` | M | sauber | nein | +202/-59 |
| `public/javascripts/apps/explorer.js` | M | sauber | nein | +2/-2 |
| `public/javascripts/apps/mbom.js` | M | sauber | nein | +1/-1 |
| `public/javascripts/apps/portal.js` | M | sauber | nein | +34/-38 |
| `public/javascripts/apps/service.js` | M | sauber | nein | +4/-4 |
| `public/javascripts/contents/item.js` | M | automatisch | ja | +270/-29 |
| `public/javascripts/contents/nav.js` | M | sauber | nein | +17/-16 |
| `public/javascripts/contents/viewer.js` | M | automatisch | ja | +17/-3 |
| `public/javascripts/dev/matrix.js` | M | sauber | nein | +842/-125 |
| `public/javascripts/dev/pdm.js` | M | sauber | nein | +8/-6 |
| `public/javascripts/framework/addins.js` | M | sauber | nein | +0/-3 |
| `public/javascripts/framework/registry.js` | M | sauber | nein | +86/-43 |
| `public/javascripts/framework/studio.js` | M | sauber | nein | +1/-0 |
| `public/javascripts/framework/utils.js` | M | automatisch | ja | +468/-100 |
| `public/stylesheets/admin/comparison.css` | M | sauber | nein | +63/-48 |
| `public/stylesheets/apps/editor.css` | M | sauber | nein | +45/-4 |
| `public/stylesheets/apps/portal.css` | M | sauber | nein | +1/-1 |
| `public/stylesheets/contents/item.css` | M | sauber | nein | +4/-0 |
| `public/stylesheets/contents/viewer.css` | M | sauber | nein | +29/-32 |
| `public/stylesheets/dev/matrix.css` | M | sauber | nein | +288/-34 |
| `public/stylesheets/framework/addins.css` | M | sauber | nein | +19/-0 |
| `public/stylesheets/framework/basic.css` | M | sauber | nein | +3/-3 |
| `public/stylesheets/framework/colors.css` | M | sauber | nein | +1/-1 |
| `public/stylesheets/framework/dialogs.css` | M | sauber | nein | +15/-14 |
| `public/stylesheets/framework/dnd.css` | M | sauber | nein | +10/-3 |
| `public/stylesheets/framework/fonts.css` | M | sauber | nein | +7/-1 |
| `public/stylesheets/framework/start.css` | M | Konflikt 1 | ja | +7/-5 |
| `public/stylesheets/framework/styles.css` | M | sauber | nein | +78/-16 |
| `routes/aps.js` | M | sauber | nein | +12/-17 |
| `routes/landing.js` | M | Konflikt 16, Übernahme-Konflikt offen | ja | +254/-141 |
| `routes/pdm.js` | M | Konflikt 1 | ja | +166/-187 |
| `routes/plm.js` | M | Konflikt 3 | ja | +359/-263 |
| `routes/storage.js` | M | sauber | nein | +0/-4 |
| `settings.js` | M | Konflikt 2, Übernahme-Konflikt offen | ja | +242/-41 |
| `settings/custom.js` | M | Konflikt 3 | ja | +4/-4 |
| `views/admin/comparison.pug` | M | sauber | nein | +4/-3 |
| `views/apps/compare.pug` | M | sauber | nein | +1/-0 |
| `views/apps/editor.pug` | M | sauber | nein | +9/-6 |
| `views/dev/matrix.pug` | M | sauber | nein | +15/-3 |
| `views/docs/admin-comparison.pug` | M | sauber | nein | +2/-0 |
| `views/docs/app-class-browser.pug` | M | sauber | nein | +4/-0 |
| `views/docs/app-editor.pug` | M | sauber | nein | +40/-2 |
| `views/docs/icons.pug` | M | sauber | nein | +7/-1 |
| `views/framework/addins.pug` | M | sauber | nein | +2/-0 |
| `views/framework/landing.pug` | M | automatisch | ja | +40/-1 |
| `views/framework/start.pug` | M | Konflikt 1 | ja | +3/-2 |
