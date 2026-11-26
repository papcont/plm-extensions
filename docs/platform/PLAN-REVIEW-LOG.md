# Plan-Review-Log: docs/platform/PLAN-platform.md

- Start: 2026-11-25
- Rollen: Host/Planer Claude Code (Opus 5.5), Plan-Reviewer Codex CLI 0.159.2 (Modell: CLI-Standard), Builder Claude, Inspektion frische Codex-Sitzung
- Repo: plm-extensions main (Worktree `wt-main`, Branch `main`; Bau später auf `feature/platform-shell`)
- Umfang: Grundgerüst + Pilot contelosuxdemo (Entscheidungen E1–E4 vom Nutzer)
- Autorisierung: nur planen; Bau erst nach Freigabe
- Runden: max. 5 Review, 2 Fix, 2 Inspektion; Inspektion an
- Vorgänger: Harmonia-HDA/claude/PLAN-home-agent.md (+ dessen Review-Log)

## Runde 1
- Ergebnis: REVISE, 13 Befunde (7 high, 5 medium, 1 low), result: C:\Users\PHILIP~1.POO\AppData\Local\Temp\claude\8f3400f9bb77bbe7\2b3cdf92-6703-4684-9e12-944d2a3d6b3a\scratchpad\claudex-platform\claudex-fak0z2mp\result.json

Dispositionen Runde 1 (Host: Claude). Kernbefunde im Code nachgeprüft (Webhook-Secret in settings/custom.js, liegt auf plmdev/main; /services/storage/folders ohne Pfadprüfung; Session-Secret fest im Code). Alle 13 angenommen:
PLAT-001: modules wird in mergeSettings ausdrücklich gemergt; fehlt=Kompatibilität, []=nur core, unbekannt=Startfehler (§6).
PLAT-002: eindeutige Katalog-IDs aus vollem Routenpfad, isServiceDisabled prüft Katalog-ID (§6, Kriterium 3).
PLAT-003: IoT-Uplink nur mit Ingress-Secret/Signatur + Limits; Bedienrouten mit Session+Modul+CSRF; Wartungsfall mit Einmal-Freigabe (§5 Schritt 7, Kriterium 1).
PLAT-004: Storage/Services-Storage mit Session, Pfadkanonisierung, kein Listing, Exporte je Session (§5 Schritt 5, Kriterium 1).
PLAT-005: Secrets aus Umgebung, altes Webhook-Secret gilt als offengelegt, Rotation durch Nutzer; History-Bereinigung bleibt Nutzerentscheidung (§5 Schritt 4).
PLAT-006: vollständige Routen-Modul-Matrix mit requireModule an jeder Mount-Stelle, Webhook-Ausnahmen mit Signatur (§6).
PLAT-007: IoT als eigenes Modul mit Status pilot (nicht verkaufbar), Tenant-Settings für Demo-Assets ist Folgeplan (§6).
PLAT-008: shellSetContext + Ereignis shell:context, Aufruf in home/portal/explorer, Kontextname immer sichtbar (§7, Kriterium 3a).
PLAT-009: localStorage-Schlüssel shell:<tenant>:<userId>:v1 (§9 D3).
PLAT-010: Starten über Server mit operationId, Statustabelle, Verknüpfung nachholen, Duplikat-Suche nach Timeout (§7, Kriterium 3b).
PLAT-011: Test-Harness mit Session-Fixture, 401-Fälle + bisherige Fälle mit Session (§5 Schritt 10, Kriterium 8).
PLAT-012: Origin/Referer-Prüfung für Nicht-GET, GET-Mutationen auf POST (§5 Schritt 6, Kriterium 1).
PLAT-013: rfqConfirmToken nicht mehr ausliefern, serverseitige Freigabe-ID (§5 Schritt 8, Kriterium 1).
Zusätzlich auf Wunsch des Nutzers: Package-Center-Redesign nach main gemergt (8c812c3e, lokal), Designgrundlage daraus (§9), D7 Workflow kompakt (§9, Kriterium 3c).
Hinweis Limitation: Harmonia-HDA-Pfade sind absolut (C:\AI\Projects\Fusion Manage\Harmonia-HDA\...) und außerhalb dieses Repos lesbar, falls die Sandbox es zulässt.
Bitte den überarbeiteten Plan erneut prüfen.
## Runde 2

- Ergebnis: REVISE, 7 Befunde (3 high, 4 medium), result: C:\Users\PHILIP~1.POO\AppData\Local\Temp\claude\8f3400f9bb77bbe7\2b3cdf92-6703-4684-9e12-944d2a3d6b3a\scratchpad\claudex-platform\claudex-ogbni43l\result.json

Dispositionen Runde 2 (Host: Claude):
PLAT-014 angenommen mit einer Abweichung: /plm bekommt eine Endpunkt-Matrix (bom-*, excel-export, Admin-Endpunkte modulgebunden), test/catalog.check.js verlangt Klassifizierung jedes Endpunkts. /plm/transition bleibt bewusst core: Statuswechsel ist Grundfunktion jeder App (auch /home, Supplier Package Center), nicht nur change-quality; FM erzwingt die Rechte über das Nutzertoken.
PLAT-015 angenommen: Ticker/MQTT nur bei iot, Webhook-Registrierung nur bei integration, Abmeldung vorhandener Hooks beim Start, Live-Schreibpfade prüfen isModuleEnabled.
PLAT-016 angenommen: alle /iot-Pfade gehören zu iot (§5 Schritt 7 korrigiert).
PLAT-017 angenommen: /services geteilt, chrome* unter integration.
PLAT-018 angenommen: Maschinen-Eingänge authentifiziert vor CSRF, Flag req.machineAuthenticated, keine Pfad-Ausnahmen.
PLAT-019 angenommen: zentraler getWebhookSecret() für Registrierung, Registrar, Empfänger; ohne Secret keine Registrierung, Eingang 401.
PLAT-020 angenommen: optionales markerField je Ziel-Rolle, mehrere Treffer -> needs-review, Ein-Prozess-Annahme dokumentiert (§7, §15).
Kriterien 3, 3b, 3d ergänzt. Bitte erneut prüfen.
## Runde 3

- Ergebnis: REVISE, 5 Befunde (2 high, 3 medium), result: C:\Users\PHILIP~1.POO\AppData\Local\Temp\claude\8f3400f9bb77bbe7\2b3cdf92-6703-4684-9e12-944d2a3d6b3a\scratchpad\claudex-platform\claudex-srw_l2ql\result.json

Dispositionen Runde 3 (Host: Claude), alle angenommen (§5 Schritte 7a/7b, Matrix /erp, Kriterium 3e):
PLAT-021: ERP-Zustandsdateien nach data/<tenant>/erp/ (nicht ausgeliefert); offengelegte Refresh-Tokens widerruft der Nutzer (Übergabe).
PLAT-022: nur POST /erp/webhooks/lean-change-order ist HMAC-Maschinen-Eingang; alle anderen /erp-Pfade Session+CSRF, register/unregister zusätzlich admin.
PLAT-023: Refresh-Token nur für exakt erpServiceAccountEmail des Tenants speichern; fremde Einträge bei Migration löschen.
PLAT-024: tenant-qualifizierte Pfade, atomares Schreiben, Schreibwarteschlange je Datei (Ein-Prozess-Annahme §15).
PLAT-025: /iot/admin/rebaseline in Session-/Modul-/CSRF-Prüfung, Loopback nicht mehr alleiniger Schutz.
Bitte erneut prüfen.
## Runde 4

- Ergebnis: REVISE, 6 Befunde (4 high, 2 medium), result: C:\Users\PHILIP~1.POO\AppData\Local\Temp\claude\8f3400f9bb77bbe7\2b3cdf92-6703-4684-9e12-944d2a3d6b3a\scratchpad\claudex-platform\claudex-9rxwddig\result.json

Dispositionen Runde 4 (Host: Claude), alle angenommen:
PLAT-026: Maschinen-Eingänge vor dem globalen Parser, Header-/Größenprüfung, begrenzter Raw-Parser, Signatur über Rohtext, dann JSON (§5 Schritt 7, Kriterium 3f).
PLAT-027: synchrone Reservierung creating + In-Flight-Promise, Paralleltest (§7, Kriterium 3b).
PLAT-028: /shell in der Matrix; Serverprüfung Aktion/Modul/Rollen/Ziel nur aus targetRole/Lesbarkeit vorab (§6, §7, Kriterium 3b).
PLAT-029: alle /sourcing-Routen Session + supplier; unbekannter dataSource -> Startfehler (§5 Schritt 7c, Kriterium 3f).
PLAT-030: Assistent-Sourcing-Werkzeuge nur im Modus demo; Nutzer-Token-Leser ist Folgeplan (§8, §13).
PLAT-031: Registrar gleicht Tenant/Workflow/sortierte Transitions/Callback/Hook-IDs ab, bei Abweichung neu registrieren (§6, Kriterium 3f).
Dies ist die letzte vorgesehene Runde (5/5). Bitte nur noch materielle Defekte melden.
## Runde 5

- Ergebnis: REVISE, 2 Befunde (1 high, 1 medium), result: C:\Users\PHILIP~1.POO\AppData\Local\Temp\claude\8f3400f9bb77bbe7\2b3cdf92-6703-4684-9e12-944d2a3d6b3a\scratchpad\claudex-platform\claudex-9egnhg87\result.json
- Dispositionen (nach Ende des Budgets eingearbeitet, NICHT mehr von Codex geprüft):
  PLAT-032 angenommen: Abmeldung als persistente ausstehende Aufgabe, Wiederholung bei Start und Dienstkonto-Login, Warnung statt stillem Fehlschlag.
  PLAT-033 angenommen: /intelligent-sourcing über launch() mit Session + supplier; Condition Monitoring zeigt Sourcing nur bei supplier, Fehler als Fehler.

## Stand nach 5 Runden
- Kein APPROVED. Budget 5/5 ausgeschöpft. Letzter Plan-Stand (SHA256 FE28503941C5944E3972D3E2961B592D054AD82EA80E9281B678AA630A6B5EEF) enthält ungeprüfte Änderungen zu PLAT-032/033.
- Befunde gesamt 33 (13/7/5/6/2), alle angenommen; eine bewusste Abweichung: /plm/transition bleibt core (Begründung Runde 2).
- Trend: Befunde betreffen seit Runde 3 fast nur bestehende Lücken in main (ERP, IoT, Sourcing), nicht die Plattform-Architektur.
- Nutzer-Aufgaben außerhalb des Codes: Webhook-Secret rotieren (liegt auf plmdev/main), ERP-Refresh-Tokens aus storage/erp/service-tokens.json widerrufen, Entscheidung zur Git-History-Bereinigung.

- 2026-11-25: Nutzer wählt 'Runde 6, dann bauen' -> Budget 6 Runden, Bau autorisiert.

## Runde 6

- Ergebnis: REVISE, 1 Befund (high), result: C:\Users\PHILIP~1.POO\AppData\Local\Temp\claude\8f3400f9bb77bbe7\2b3cdf92-6703-4684-9e12-944d2a3d6b3a\scratchpad\claudex-platform\claudex-hpxq32zi\result.json
- PLAT-034 angenommen (nach Budgetende, ungeprüft): Wiederholungssperre mit Ereignis- und Transferschlüssel, persistiert, 24-h-Fenster, Kriterium 3g.
- Ausgangswerte Tests: IoT 236/236, Sourcing 35/35 (Glob).

## Abschluss Planphase
- Kein APPROVED nach 6 Runden (34 Befunde, alle angenommen, eine Abweichung /plm/transition=core). Letzter Stand SHA256 57CAC7FC737B301279B45808B7BBA9D749E36ABBB7C17F86C6248DFEBCA36DD4 ungeprüft für PLAT-032..034.
- Nutzerentscheidung 'Runde 6, dann bauen': Bau startet als NICHT unabhängig freigegebener Stand; Codex-Inspektion des Codes bleibt Pflicht.
- Upstream-Befund: main und upstream/main ohne gemeinsame Historie; Auth-Umbau war bei Übernahme 10/2026 zurückgestellt (30507a4f) -> Phase 0 Schritt 3 als Datei-Übernahme.


## Code-Inspektion 1 (Codex, frische Sitzung, 25.11.2026)

- Basis `8c812c3e`, Stand `51c41fd2`, Ergebnis-Datei `scratchpad/claudex-inspect/claudex-5wjwdjvb/result.json`, Modell laut CLI gpt-5.6-luna (effort high), 616 s.
- Urteil **REVISE**, 17 Befunde. Jeder Befund vom Host im Code nachgeprüft.

| Befund | Einordnung | Umsetzung |
|---|---|---|
| PLAT-REV-001 „Starten …“ ohne Server-Endpunkt | bestätigt, Abweichung vom Plan §7 | offen: Entscheidung des Nutzers (Dialog des Frameworks behalten oder Server-Endpunkt mit operationId bauen) |
| PLAT-REV-002 Tenant-Override in `prepareRequest` | bestätigt, hoch | über `getTenantLink` (geprüfter Name) |
| PLAT-REV-003 `/plm/login-admin` für alle | bestätigt, hoch (Impersonation über `/mow?userId=`) | `lib/admin-auth.js`: POST + Systemadmin-Prüfung; Admin-Token nur mit geprüfter Admin-Session; Reset bei Login |
| PLAT-REV-004 Webhook-Verwaltung ohne Admin | bestätigt | `requireSystemAdmin` auf register/unregister |
| PLAT-REV-005 BOM-/Admin-Endpunkte als core | teils | `/bom-add`, `/bom-remove` → bom, service; `/users`, `/login-admin` → admin; **abgelehnt:** `/groups-assigned` (eigene Gruppen, Menü), `/workspace-workflow-transitions` (lesend, von insertCreate/Navigation gebraucht) |
| PLAT-REV-006 `/services` | bestätigt | Drucker-Simulation nur mit Session, Zustandswechsel in `MUTATING_GETS`; `/services/chrome-installer` → integration |
| PLAT-REV-007 mutierende GETs | bestätigt | Plan angepasst (XHR-Header statt 404/405, Umstellung auf POST Folgearbeit) |
| PLAT-REV-008 gemeinsame Export-Ordner | bestätigt | `/storage/exports`, `/storage/downloads` nur für Systemadministratoren |
| PLAT-REV-009 Wiederholungssperre vor Verarbeitung | bestätigt | Zustände processing/done/failed mit Frist, 409 bei laufender Verarbeitung, Meldung abgebrochener Ereignisse beim Start |
| PLAT-REV-010 Assistent nach Nutzerwechsel | bestätigt | jede Frage an aktuellen Nutzer gebunden, Reset bei Login |
| PLAT-REV-011 `get_sourcing` immer | teils (liest FM-Reiter mit Nutzertoken, kein Servicekonto) | trotzdem nur mit Modul supplier, auch serverseitig beim Ausführen |
| PLAT-REV-012 `dataSource` ungeprüft | bestätigt | Start bricht bei unbekanntem Wert ab |
| PLAT-REV-013 Provider-Signaturen IoT | Plan angepasst | nur Secret-Header (TTN/ChirpStack senden ihn als Webhook-Header) |
| PLAT-REV-014 Abmelde-Status im Admin-Bereich | teils | `GET /erp/webhooks/cleanup-status` (Admin); Oberfläche Folgearbeit, Plan angepasst |
| PLAT-REV-015 zweite Anthropic-Schicht | bestätigt | Plan angepasst, Zusammenführen Folgearbeit |
| PLAT-REV-016 Token-Rennen | bestätigt | ein Austausch zur Zeit, Access-Token wiederverwendet, Test |
| PLAT-REV-017 feste ID 57 | bestätigt | Rollen-Schlüssel (`items`), Auflösung in `routes/agent.js`, Test |

Zusätzlich (Host, Befund des Nutzers „No Permission … workspace 14“): `/home`, „Öffnen in …“ und Assistent fragen nur Reiter ab, die der Workspace hat (90 Workspaces auf contelosuxdemo ausgewertet).

Plan-SHA256 nach Anpassung: 4505CA287E8809DE3797A2D61158E01CDB7877DBE9069CB41E79577428F3FA05

## Code-Inspektion 2 (Codex, frische Sitzung, 25.11.2026)

- Basis `8c812c3e`, Stand `6bfd3f2c`, Ergebnis `scratchpad/claudex-inspect/claudex-illabsj9/result.json`, 355 s. Urteil **REVISE**, 7 Befunde, vom Host nachgeprüft.

| Befund | Einordnung | Umsetzung |
|---|---|---|
| REV-PLAT-001 „Starten …“ ohne Server-Endpunkt | wie PLAT-REV-001 | offen: Entscheidung des Nutzers |
| REV-PLAT-002 Dienstkonto-Token in `req.session` des Webhooks | bestätigt, hoch | Verarbeitung `processLeanChangeOrderEvent(app, body, rawBody)` mit eigenem Arbeitsobjekt, nie die HTTP-Session |
| REV-PLAT-003 Export-Ordner nur Admin | bewusste Entscheidung | Plan präzisiert: Excel/ZIP je Session, gemeinsame Ablagen exports/downloads nur Admin |
| REV-PLAT-004 Sourcing-Fehler als leere Liste | bestätigt | ohne Modul supplier keine Abfrage, Fehler wird angezeigt; `shell.modules` an den Browser |
| REV-PLAT-005 `/services` ohne Matrix | bestätigt | `catalog.api.services` + `requireApiModule('services')`, Test über alle Routen; Drucker-Simulation nur `dev` |
| REV-PLAT-006 Transferschlüssel ohne Zeitstempel | bestätigt | Transferschlüssel nur mit Zeitstempel, sonst nur Ereignisschlüssel |
| REV-PLAT-007 Quittung vor Verarbeitung ohne Wiederholung | bestätigt | Nachricht wird beim Annehmen gespeichert; Fehlschlag/Absturz → Wiederholung nach 5 min, 30 min, 2 h (Zeitgeber alle 5 min), danach Warnung beim Start |

Inspektionsbudget (2 Runden) ist damit verbraucht. Die Korrekturen aus Runde 2 sind nicht unabhängig geprüft.

Plan-SHA256: 53EDE0AD7E9AE375C9BC9C0A1CA7E4BA23AFE714688B1936C784C991C60AA208

# Plan „Harmonia – vom Assistenten zu Agentic PLM“ (docs/platform/PLAN-harmonia-agentic.md)

- Gestartet 25.11.2026 mit /claudex-loop. Host/Planer Claude Code (Opus 5.5), Plan-Reviewer Codex CLI (Modell: CLI-Standard), Builder Claude, Inspektion frische Codex-Sitzung.
- Runden: max. 5 Review, 2 Fix, 2 Inspektion. Auftrag: planen; Bau Stufe 1 + 2 nach Freigabe des geprüften Plans (Nutzer: „Stufe 1 + 2“).
- Entscheidungen E1–E10 siehe Plan §2.

## Harmonia-Plan Runde 1 (Codex, 284 s, Modell laut CLI gpt-5.6-luna)

- Ergebnis `scratchpad/claudex-harmonia/claudex-h65nmlr5/result.json`, Urteil **REVISE**, 6 Befunde (HARM-001…006), alle im Code bestätigt und angenommen; Dispositionen in `scratchpad/harm-feedback-r1.md`.
- Plan-SHA256 nach Überarbeitung: 007787A19D0C6BEB16EFAAB5103F801AFC5532556B2B069425FE7A81B571F38C

## Harmonia-Plan Runde 2 (Codex, 157 s)

- Ergebnis `scratchpad/claudex-harmonia/claudex-sicgirxm/result.json`, Urteil **REVISE**, 6 Befunde (HARM-007…012), im Code bestätigt (Parser-Reihenfolge app.js, /agent/reset bei busy, Login ohne regenerate) und angenommen; Dispositionen `scratchpad/harm-feedback-r2.md`.
- Plan-SHA256 nach Überarbeitung: 6816D93C052F33AC85CC17D5989B4D9CF2E4BA5B360B12F8DA5A77A1FE61694E

## Harmonia-Plan Runde 3 (Codex, 120 s)

- Ergebnis `scratchpad/claudex-harmonia/claudex-pgv5rg7z/result.json`, Urteil **REVISE**, 6 Befunde (HARM-013…018, 5 mittel, 1 niedrig), angenommen; Dispositionen `scratchpad/harm-feedback-r3.md`.
- Plan-SHA256 nach Überarbeitung: A383D9A68A00B2F01D572BA8361FDF01E4243685F1385A9DE2270D9F63B6D9CE

## Harmonia-Plan Runde 4 (Codex, 256 s)

- Ergebnis `scratchpad/claudex-harmonia/claudex-bolju_qs/result.json`, Urteil **REVISE**, 7 Befunde (HARM-019 hoch, 020–024 mittel, 025 niedrig), HARM-019 im Code bestätigt (Werkzeuge lesen `req.session.headers` je Aufruf), alle angenommen; Dispositionen `scratchpad/harm-feedback-r4.md`.
- Plan-SHA256 nach Überarbeitung: A011A0DEEC5FAD90D7A5D3FC5DE3CE1AB4648DC23DB698F471DC038C08080B1E

## Harmonia-Plan Runde 5 (Codex, 184 s) – Rundenbudget erschöpft

- Ergebnis `scratchpad/claudex-harmonia/claudex-8_3h87mc/result.json`, Urteil **REVISE**, 5 Befunde (HARM-026/027 hoch, 028/029 mittel, 030 niedrig), alle berechtigt.
- Vom Host nach Runde 5 eingearbeitet (**nicht mehr unabhängig geprüft**): vollständige Absicht dauerhaft, exklusive Reservierung per `wx` + dokumentierter Ein-Prozess-Betrieb, Absichts-Hash, Operationen bis Abschluss wiederladbar, DOCX-Tabellenorte; Abnahme 10h erweitert.
- Plan-SHA256: 552BECF02DEA71A364AC763188789FCF4CDE6874DFB0C57A74EBFB6AD14DDF17
- Stand: kein APPROVED. Entscheidung des Nutzers offen (weitere Prüfrunde oder Bau mit ungeprüften Änderungen nach Runde 5).
- 25.11.2026 Nutzerentscheidung „Bauen“: Bau von Stufe 1 + 2 mit dem Plan nach Runde 5 **ohne unabhängige Freigabe** (Host-Korrekturen HARM-026…030 ungeprüft). Codex-Inspektion des Codes bleibt Pflicht.

## Harmonia Bau Stufe 1 + 2 (Claude als Builder, Basis 9413aee2)

- Gebaut: `harmonia/` (Prompt, 5 Skills, Wissen je Mandant + Generator `tools/harmonia-wissen.js`), `services/ai/agent/{skills,knowledge,files,actions}.js`, `routes/shell.js` (`/shell/actions/*`, eigener 64-kB-Parser), `routes/agent.js` neu (Kontext items/files, feste Autorisierung je Vorgang, Quellenprüfung, propose_attachment/propose_item, atomares Reset, Datei-Endpunkte), Anmeldung in fester Reihenfolge (`startNewLogin`), Shell „Starten …“ über den Endpunkt, Oberfläche in `home.js` (Kontext-Chips, Mehrfachauswahl, Upload, Karten, Nachholen).
- Nebenbefund behoben: `mergeSettings` in `app.js` stürzte bei `null`-Werten (z. B. `stockField : null`) ab.
- Tests: 279 grün (22 neu: `test/ai/harmonia-skills.test.js`, `test/ai/harmonia-files.test.js`, `test/platform/shell-actions.test.js`), Agent-Prüfungen 24/24.
- Live contelosuxdemo 25.11.2026: Mehrfachauswahl (3 Teile) und Foto-Upload ok; Harmonia las das Foto, erkannte Werkstoff-Abweichung und schlug einen PR vor; Anlegen per Klick → PR-000265 (82/34408) mit Verknüpfungsfeld und beiden Betroffenen Items. Bildfeld blieb leer → Upload an `routes/plm.js uploadImage` angeglichen, Nachholen lädt bei leerem Feld erneut hoch; Nachtest offen.
- Offen: Codex-Inspektion in frischer Sitzung, danach Commit.
- 26.11.2026 Nachträge nach Nutzerwunsch: Item-Links im Chat (Prompt-Regel + `homeAppendLinks`, nur `/api/v3/workspaces/<ws>/items/<dms>` klickbar), Zurück-Button im Item-Kopf mit Browser-Verlauf (`pushState`/`popstate`), abgeleitete Felder (`derivedFieldSource`, Pivot-Abfrage) beim Anlegen.
- Live-Nachtest: Bild im Bildfeld ok (82/34409, IMAGE_1); „Starten … Design Review“ an Schalenhalter → DR-000033 (307/34410), vorher „Derived value does not match“; Harmonia setzt Links (25 Links in einer Verwendungs-Antwort); Zurück Teil → Baugruppe ok.
- Testdaten auf contelosuxdemo: PR-000265 (82/34408), 82/34409, DR-000033 (307/34410).
- Codex-Inspektion 1 gestartet vor diesen Nachträgen; Nachträge brauchen eine weitere Inspektion.

## Harmonia Inspektion 1 (Codex, frische Sitzung, 431 s, gpt-5.6-luna high)

- Ergebnis `scratchpad/claudex-harmonia/inspect-1/claudex-9tx_j216/result.json`: **REVISE**, 10 Befunde; vom Runner verworfen („Code changed during inspection“), weil die Nachträge (Links, Zurück, abgeleitete Felder) während der Prüfung entstanden. Befunde trotzdem bewertet:
- Angenommen und behoben: REV-001 (unklare Anlage nie automatisch neu anlegen, Test angepasst), REV-002 (Generationsprüfung unmittelbar vor dem PATCH in `applyProposal`), REV-006 (alle Datei-Endpunkte als registrierte Vorgänge), REV-007 (mit Dateien im Kontext keine Vorauswahl ohne belegte Quelle), REV-008 (Felder der Qualitätsregeln im erzeugten Wissen), REV-009 (Auswahllisten in der Karte als Auswahlfeld, Item-Auswahl bleibt fest aus dem Kontext), REV-010 (Bildzuordnung erfüllt Pflicht-Bildfeld; leere Werte gelten als nicht gesetzt).
- Abgelehnt: REV-003 (der Server lädt nur den eigenen, per environment konfigurierten Mandanten, kein Nutzereingang; Generator prüft gegen tenants.json), REV-004 (gespeicherte Ergebnisse stammen aus bestätigten FM-Antworten; der Plan verlangt die Prüfung vor der Wiederholung eines Schritts, nicht erneute Prüfung bestätigter Schritte), REV-005 (Listen gehören zu frisch angelegten Datensätzen mit höchstens 10 Items/5 eigenen Anhängen bzw. Bulk-Endpunkt ohne Paging; `totalCount` > Länge führt bereits zu needs-review).
- Tests danach: 280 grün, Agent-Prüfungen 24/24. Inspektion 2 (frisch) gestartet auf diesem Stand.

## Harmonia Inspektion 2 (Codex, frische Sitzung, 499 s, gpt-5.6-luna) – Inspektionsbudget erschöpft

- Ergebnis `scratchpad/claudex-harmonia/inspect-2b/…/result.json`: **REVISE**, 11 Befunde, Lauf gültig (Code während der Prüfung unverändert).
- Angenommen und behoben: REV2-002 (Vorschlag synchron an die erste operationId gebunden), REV2-003 (Reset löscht nur Dateien früherer Generationen, `files.removeOlder`), REV2-004 (Anmeldung wartet nach 30 s weiter auf alte Vorgänge, alle haben Zeitgrenzen), REV2-005 (Marker-Anhang nur mit bestätigter Größe), REV2-006 (Nachkommastellen nach `fieldPrecision`, Geld 2), REV2-007 (Pflichtfelder, die FM setzt, gelten nicht als fehlend), REV2-009 (handgepflegtes Wissen bleibt vollständig, gekürzt wird der erzeugte Teil), REV2-011 („Verwerfen“ auf allen Vorschlagskarten, `POST /agent/proposals/:id/discard`).
- Abgelehnt: REV2-001 (`cx` wird vor dem `try` gesetzt, ein Fehler davor beendet mit 400), REV2-008 (`IMAGE_1…3` sind die Standardfelder der Autodesk-Change-Management-App; zur Laufzeit gegen Feldtyp „Image“ im Ziel-Workspace geprüft), REV2-010 (jeder `mousedown` setzt den Zustand neu, auch auf `false`).
- Danach ohne unabhängige Prüfung (Budget erschöpft): diese Korrekturen sowie „Details bearbeiten“ (`editable : true` am Details-Panel). Tests 281 grün, Agent-Prüfungen 24/24.

# Freigabe-Plan (docs/platform/PLAN-freigabe.md)

- Rollen: Claude plant und baut, Codex prüft (CLI, Modell laut Konfiguration). Runden max. 5. Auftrag: Plan (Nutzer „Jetzt der Plan zum Freigabewesen“), Bau erst nach Entscheidung des Nutzers.
- Entscheidungen F1–F4 (26.11.2026): Freigeber je nach Fall, nur Lean Change Order, Revision automatisch, ERP bei Approved.
- Runde 1: REVISE, 14 Befunde (FREIGABE-001…014), alle angenommen (`scratchpad/claudex-freigabe/feedback-r1.md`).
- Runde 2: REVISE, 9 Befunde (R2-001…009), alle angenommen.
- Runde 3: REVISE, Runde-1/2-Dispositionen als umgesetzt bestätigt; 9 Befunde (R3-001…009), alle angenommen; Restfenster ohne ETag als Risiko benannt statt versprochen.
- Runde 4: REVISE, 5 Befunde (R4-001…005), alle angenommen.
- Runde 5: REVISE, Runde-4 bestätigt; 5 Befunde (R5-001…005), vom Host eingearbeitet, **nicht mehr unabhängig geprüft**. Rundenbudget erschöpft, kein APPROVED.
- Plan-SHA256 nach Einarbeitung Runde 5: c14e137ec229e03df69e1e94e52f4bd4483e577a6a4dae09a02a699b4cc49977
- Sicherheitsbefund (nicht im Repo wiedergegeben): Klartext-APS-Zugangsdaten im Workflow-Aktionsskript des Mandanten; Nutzer informiert, Rotation empfohlen, S3 bis dahin gesperrt.
- S0 (26.11.2026, Freigabe des Nutzers „Ja, S0 starten“): API-Probe auf contelosuxdemo, Ergebnis in `docs/platform/S0-ERGEBNIS-freigabe.md`. Zentrale Befunde: LCO 1033 darf nur Erstfreigaben (Revise/Production Revision nicht freigeschaltet), Pre-Release führt nach Production, FM vergibt ohne Vorgabe numerische Revisionen, Freigeber-Weg scheitert am Aktionsskript (409), direkte Freigabe asynchron über Task-Chain, Eltern+Kinder gemeinsam möglich, If-Match am betroffenen Item wirkt (412). ERP-Webhook nicht geprüft. Plan §2 korrigiert, B4/B6/B7 offen bis zur Entscheidung des Nutzers.
- Konfiguration contelosuxdemo (26.11.2026, Entscheidung des Nutzers „LCO freischalten“): Im Status-Editor „Revise“ (15) und „Production Revision“ (4) für Lean Change Orders (1033) freigeschaltet; Gegenprobe LCO 1033/34454 erfolgreich (A → B, 2 → 3). Details im Nachtrag von `S0-ERGEBNIS-freigabe.md`.
- Befund 9 geklärt (26.11.2026): „Approve“ scheitert auch in der FM-Oberfläche (Ref. 1057); Ursache im Skript 1047 (UPON_FINAL_APPROVAL und CLOSE in einem Lauf bei leerem Responsible), Umweg mit gesetztem Responsible belegt (LCO 1033/34458). Plan um B10 „Fehler und Sperren erklären“ (Stufe S5, Abnahme 25–28) ergänzt; Wunsch des Nutzers. Diese Planänderungen sind **nicht** unabhängig geprüft.
- B10 gebaut (26.11.2026, Nutzer „Ja, B10 zuerst“): `services/ai/agent/explain.js` (Werkzeug `explain_problem`, maskierter Skriptauszug entlang der Aufrufkette, Feldwerte, Meldungsdeutung), Skill `harmonia/skills/fehler-erklaeren.md`, Katalog „Bekannte Fehlermeldungen“ im Mandantenwissen, „Warum?“ an Workflow- und Speicherfehlern der Startseite. Tests `test/ai/harmonia-explain.test.js` (Abnahme 25–28), gesamt 287 grün, Agent-Prüfungen 24/24. Live auf contelosuxdemo (LCO-000015 = 1033/34460): Approve-Fehler → „Warum?“ → richtige Ursache mit Skriptzeilen; Abhilfe „Responsible setzen“ in Review bestätigt (Approve danach erfolgreich). Korrektur zu S0: Abschnitt „Required Implementation Activities“ ist in Review nicht gesperrt, der frühere Fehlschlag kam von einem falschen Abschnitts-Link. Gebaut vom Host, **nicht unabhängig geprüft**.
- Codex-Prüfung 1 von B10 (frisch, Basis `ad982859`, Stand `c783e391`, Ergebnis `scratchpad/claudex-b10/claudex-fxh7t6ja/result.json`, 365 s): **REVISE**, 10 Befunde (FREIGABE-R6-001…010), vom Host nachgeprüft.
  - Angenommen (Code): R6-003 (`/versions` im Ergebnis), R6-004 (Pflichtfelder ohne Wert in der Antwort als `pflichtfelderNichtPruefbar`), R6-005 (Maskierung: Schreibweisen mit Leerzeichen, unquotierte Schlüssel, Basic-Header), R6-006 („Warum?“ auch an Vorgangskarten und Shell-Fehlern auf der Startseite).
  - Teilweise (Code): R6-001 — Lebenszyklus-Links gehören zu einem anderen ID-Raum als Workflow-Schritte; statt Zuordnung jetzt ein klarer Hinweis.
  - Angenommen (Plan): R6-002 (Erfolg auch bei `Closed`, Nachweis über Task-Chain, Historie, `/versions`), R6-007 (eine Reservierungsdatei je Vorprüfung statt zwei), R6-008 (Outstanding Work ohne Paging, `recalculating`), R6-009 (Production → Production Revision), R6-010 (neu B5a Freigeber-Zuordnung als Vorbedingung).
  - Eigener Befund des Hosts: Maskierung blendete lange Konstanten wie `"PERFORM_DIRECT_APPROVAL"` aus, dadurch fehlte der Skriptauszug; behoben, Test ergänzt. Prüfung über alle 190 Mandantenskripte: keine verdächtige Zeile unmaskiert.
- Plan um B11 „Vorausschau auf Workflow-Schritte“ ergänzt (Stufe S6, Abnahme 29–35); Entscheidungen des Nutzers: Anzeige vor dem Ausführen, beim Anlegen und als Datenqualitätsregel; nur eigene Rechte; feste Muster ohne KI.
- Codex-Prüfung 2 von B10 (frisch, Basis `ad982859`, Stand `4e189e5c`, Ergebnis `scratchpad/claudex-b10/claudex-_qahxq1j/result.json`, 316 s): **REVISE**, 8 Befunde (FREIGABE-REV-001…008), vom Host nachgeprüft. Prüfbudget (2 Runden) damit erschöpft.
  - Angenommen (Code): REV-005 (lange Werte in Anführungszeichen auch aus reinen Buchstaben maskiert, FM-Meldung maskiert; Restrisiko: Werte in KONSTANTEN_SCHREIBWEISE bleiben sichtbar, damit Schritt- und Feld-IDs lesbar bleiben), REV-006 (bei Lebenszyklus-Bezug die Übergänge aus dem Zustand des Items mit freigeschalteten Change-Workspaces).
  - Angenommen (Plan): REV-001 (Änderung ohne sichere Freigeber-Zuordnung gesperrt), REV-002 (Abnahme 3a Pre-Release → Production), REV-003 (ein Server-Prozess als harte Voraussetzung, Lock-Datei), REV-004 (Reservierung über Temp-Datei + `link`).
  - Abgelehnt: REV-007 („Warum?“ an reinen Lese-/Lesezeichenfehlern ohne FM-Aktion bringt keine Erklärung; Freigabe-Ansicht existiert noch nicht), REV-008 (gelöschte `storage/erp/webhook-registration.json` ist nicht Teil von B10, liegt seit vorher ungestaged im Arbeitsbaum; Hinweis an den Nutzer weitergegeben).
  - Diese letzten Korrekturen sind **nicht mehr unabhängig geprüft**. Live gegen contelosuxdemo: Auszug für „Approve“ ohne Ausblendungen lesbar, Lebenszyklus-Fall liefert „Revise“ mit freigeschalteten Workspaces.
- B11 gebaut (26.11.2026, Entscheidungen des Nutzers: drei Anzeigeorte, eigene Rechte, feste Muster):
  - **Code:** `services/workflow-readiness.js` (Validierungs- und Bedingungsskripte zerlegt, feste Muster gegen Feldwerte, Risikomuster „zwei Übergänge in einem Lauf“, Cache nur je Person). Endpunkte `GET /shell/readiness` und `/shell/readiness/workspace`.
  - **Oberfläche:** Startseite mit Hinweiszahl und Bestätigung vor dem Ausführen; Anlegen (Shell-Formular, Harmonia-Karte) mit „Später im Workflow nötig“.
  - **Prüfungen:** Datenqualitätsregel R8, `explain_problem` mit `vorausschau`.
  - **Tests:** `test/platform/workflow-readiness.test.js` (Abnahme 29–31, 33–35), gesamt 299 grün, Agent-Prüfungen 24/24.
  - **Live auf contelosuxdemo** (LCO-000016 = 1033/34463):
    - In Creation: „Submit to Approvers“ fehlt ein Freigeber (Validierungsskript Zeile 26); mit Freigeber „bereit“.
    - In Review: „Approve“ scheitert ohne Responsible (Zeilen 466/468). Auf der Startseite erscheinen die rote Hinweiszahl und eine rote Bestätigung mit Grund.
  - Gebaut vom Host, **nicht unabhängig geprüft**. Abnahme 32 (R8 gleich Startseite) nur per Code-Pfad belegt, nicht live.
- Codex-Prüfung 1 Design-Review + B11 (frisch, Basis `0a731bc8`, Stand `375f9f85`, Ergebnis `scratchpad/claudex-b11/claudex-n2_uttz_/result.json`, 191 s): **REVISE**, 7 Befunde, vom Host nachgeprüft.
  - **Angenommen:**
    - REV-002: Produkt-/Asset-Suche gleicht bis zu 50 Treffer ab.
    - REV-003: „Weiterarbeiten in …“ ist nur mit erreichbarem Ziel aktiv.
    - REV-004: Hinweis „nicht verfügbar“ auch beim Anlegen.
    - REV-005: Zahl gegen Text gilt als nicht prüfbar.
    - REV-006: Kennzeichnung „Nicht automatisch prüfbar“.
    - REV-007: Risiko nur bei Bedingung und Übergang auf oberster Ebene, sonst „unsicher“.
  - **Nicht übernommen:** REV-001 (gelöschte `storage/erp/webhook-registration.json`) ist nicht Teil der Änderung. Der Nutzer wurde erneut auf die Gefahr doppelter ERP-Übergaben hingewiesen; die Entscheidung liegt bei ihm.
  - **Hinweise des Nutzers, im selben Schritt behoben:**
    - „Verwendet in“ las die falsche Kante (FM liefert bei where-used die Baugruppe als `child`); auch `get_where_used` zeigt jetzt die Ebene.
    - Detailfelder hatten keinen Abstand zum Rand.
    - Schrift in den Kopfleisten-Knöpfen saß zu tief; Schalterbild nicht auf Texthöhe.
    - Sonne/Mond am Hell/Dunkel-Schalter.
  - **Live geprüft:** „Verwendet in“ am O-Ring öffnet Dichtungen; Felder 12 px vor dem Rand; Text in den Knöpfen 4,5/4,5 px. Tests 301 grün, Agent-Prüfungen 24/24.
- Codex-Prüfung 2 Design-Review + B11 (frisch, Basis `0a731bc8`, Stand `123df740`, Ergebnis `scratchpad/claudex-b11/claudex-eorlwdaf/result.json`, 361 s): **REVISE**, 7 Befunde. Prüfbudget (2 Runden) erschöpft.
  - **Angenommen:**
    - REV-004: Schritt ohne Definition gilt als „nicht automatisch prüfbar“, nie als „bereit“.
    - REV-005: Hinweiszahl zählt auch nicht prüfbare Punkte, rot nur bei „scheitert“.
    - REV-007: Briefing meldet eine nicht lesbare Aufgabenliste nicht als vollständig.
    - REV-008: Plan: Server-Lock mit PID und Lebendigkeitsprüfung.
  - **Abgelehnt:**
    - REV-003: Die Freigabe-Aktion folgt mit S1.
    - REV-006: `escalated` und `milestoneDate`/`milestoneStatus` live belegt, S0-Doku ergänzt.
  - **REV-002 (gelöschte Webhook-Datei):** erneut an den Nutzer gemeldet.
  - **Wünsche des Nutzers im selben Schritt:**
    - Lücke in der Stückliste: Framework-`max-width` 410px der Benennungszelle aufgehoben.
    - „Verknüpft“ mit mehr Luft.
    - Panel-Köpfe einheitlich 38px, Knöpfe und Suche 26px.
  - **Live geprüft:** Benennungszelle = Kopfspalte 544px; alle sechs Panel-Köpfe 38px; Knöpfe und Suchfeld 26px. Tests 301 grün, Agent-Prüfungen 24/24.
  - Diese letzten Änderungen sind **nicht mehr unabhängig geprüft**.
- S1 Freigabe-Assistent gebaut (26.11.2026, Entscheidungen F1–F4, Plan `PLAN-freigabe.md` B1–B6, B9):
  - **Code:** `services/release.js` (Umfang mit vollständiger Stückliste und Kanten, Vorprüfung als Datei `data/<tenant>/release-preflight/<id>.json`, Weg/Übergang/Revision, Release-Operation mit Zustandstabelle, Reservierung `operations/release-<preflightId>.json` per Temp + fsync + `link`, `server.lock`). Routen `POST /shell/release/preflight`, `POST /shell/actions/release`, `GET /shell/release[/:id]`, `POST /shell/release/:id/retry|recheck`. Oberfläche `public/javascripts/apps/home-release.js` (Einstieg „Jetzt zu tun“, `#hm-sel-release`, „Starten …“ `lco-release`, Tabelle, Karten). `settings/contelosuxdemo.js` (gitignored): `leanChangeOrders : 1033`, `applications.home.release`, `lco-release`, ohne `cr-item`/`cr-pr`.
  - **Abweichungen vom Plan:**
    - Titelmarker aus der `preflightId` statt der `operationId` (`[R-<8 Zeichen>]`). Nur so führen zwei Tabs mit verschiedener `operationId` zur selben Wiederaufnahme-Suche (Abnahme 22).
    - Revisionsvorschlag nach der letzten **Buchstaben**-Revision der Historie: FM vergibt bei „To Pre-Release“ trotz Vorgabe „A“ selbst „1“ (live belegt, S1-PRT-04). „Release to Production“ übernimmt die Vorgabe „A“.
    - Übergänge werden aus `GET /api/v3/workspaces/57/transitions` (Bulk) mit der Freischaltung je Change-Workspace aufgelöst, nicht aus den Übergängen am betroffenen Item (die gibt es erst nach dem Eintragen).
    - Weg „Änderung“ ist serverseitig gesperrt (B5a ungeklärt, `approverMapping : false`); `APPROVERS` ist damit kein freigegebenes Eingabefeld. Abnahme 2 offen.
    - Der ERP-Übergang wird schon beim Start geprüft (1778 muss in `leanChangeOrderWebhook.transitionIds` stehen), nicht erst vor Schritt 5. So entsteht keine LCO, die nicht weitergeschaltet werden darf.
  - **Tests:** `test/platform/release.test.js` mit simuliertem FM (28 Tests, Abnahme 1, 3, 3a, 4–8, 12–18, 20–24, Server-Lock, B9). `npm test` gesamt 329 grün.
  - **Live auf contelosuxdemo** (neue Testteile, Beschreibung „Testteil Freigabe-Assistent S1“):
    - Server-Code direkt mit Nutzer-Token (Impersonation wie S0): S1-ASM-01 (57/34466) mit Kindern S1-PRT-01/02 (34467/34468), S1-PRT-03 (34469), S1-PRT-04 Pre-Release 1 (34470, Arbeitsversion 34472) → **LCO-000018** (1033/34473): ein LCO, 5 Items, „Perform Direct Approval“, Task-Chain bis 204, danach „Closed“. Nachgelesen: vier Teile Released A, S1-PRT-04 **Production A** (Abnahme 1, 3a).
    - Über die Startseite (Klick auf „Freigeben …“): S1-ASM-02 (34479) mit S1-PRT-05/06 (34480/34481) → **LCO-000019** (1033/34482), alle Released A. Abwahl eines Kindes sperrt die Baugruppe sichtbar (Abnahme 18). Freigegebene S1-PRT-03 über `release=1`: Weg Änderung, „Revise A → B“, gesperrt mit Hinweis (Abnahme 3). Hell und dunkel geprüft.
    - **Leistung (Abnahme 9):** Vorprüfung über 200 vorhandene Items 14,0 s (vorher 112 s, Schleifen parallelisiert). Anlegen mit 5 Items 10,4 s; **mit 200 Items nicht live gemessen** (hätte 200 Teile dauerhaft freigegeben). In der Startseite dauerte die erste Vorprüfung für 3 Items 17 s, die nächste 2 s.
  - **Nicht Teil von S1:** Abnahme 19 (Harmonia-Karte, B8 = S4). ERP-Webhook-Auslösung (Abnahme 1, letzter Satz) nicht prüfbar, Tunnel aus.
  - Der laufende Server `platform-uxdemo` (andere Sitzung) war während des Oberflächentests nicht auf dem letzten Stand: Die Karte zeigte „Released confirmed“ statt „Released A“. Korrektur ist im Code (`publicOp`: `revision` = Zielrevision, `revisionSet` = Teilzustand), wirkt nach Neustart.
- Codex-Inspektion 1 S1 (frisch, Basis `f18fffbb`, Stand `01dbcefc`, sauberer Worktree ohne fremde Änderungen, Codex CLI 0.159.2, Modell laut Rollout gpt-5.6-luna/high, read-only, 407 s, Ergebnis `%TEMP%/claude/s1-inspect-artifacts/claudex-frmczke4/result.json`): **REVISE**, 9 Befunde, vom Host nachgeprüft.
  - **Angenommen und behoben:**
    - REL-HIGH-001: `begin` lehnt ab, wenn Vorprüfung oder Neuberechnung die Stückliste nicht vollständig bestätigt.
    - REL-HIGH-003: Change-Prozesse mit 403 sperren das Item („nicht vollständig geprüft“), Antwortform `linkedItems` wird gelesen.
    - REL-HIGH-004 (Teil): Revisionshistorie ist Teil des Fingerabdrucks.
    - REL-HIGH-005: Lock-Übernahme nur über exklusive Datei `server.lock.takeover`, danach Besitzprüfung.
    - REL-MED-006: Wiederaufnahme vergleicht Felder kanonisch (Links, Listen).
    - REL-MED-008: Nur 204 beendet die Task-Chain; 404 bleibt „Wird bestätigt“.
    - REL-MED-009 (Teil): Vor dem Eintragen (Schritt 2) wird auch das ETag verglichen.
  - **Abgelehnt mit Beleg:**
    - REL-HIGH-002 (Paging der Stückliste): Der Bulk-BOM-Endpunkt hat kein Paging und kein `totalCount` (live). Die Vollständigkeit wird je aufgenommenem Item über `nestedBom.count` gegen die gelesenen Kanten geprüft; Abweichung sperrt, und nach REL-HIGH-001 wird dann nichts geschrieben.
    - REL-HIGH-004 (Paging der Historie) und REL-MED-007 (Paging betroffener Items): `/versions` liefert die ganze Liste; `views/11` liefert an LCO-000009 alle 185 Einträge auch mit `limit=50` (live 26.11.2026).
    - REL-MED-009 (ETag nach dem Eintragen): Das eigene Eintragen ändert das Item-ETag; nach dem Eintragen vergleicht die Endprüfung Zustand, Revision, Arbeitsversion, Historie und offene Prozesse. Das Restfenster bleibt wie in Plan §10 beschrieben.
  - **Außerdem:** Kopfzeile der Freigabe-Ansicht bricht bei schmalem Fenster nicht mehr um („Stückliste mitnehmen“, voller Text als Tooltip).
  - Tests 333 grün (Freigabe 32), Agent-Prüfungen 24/24.
- Codex-Inspektion 2 S1 (frisch, Basis `01dbcefc`, Stand `07484e1d`, gpt-5.6-luna/high, read-only, 372 s, Ergebnis `%TEMP%/claude/s1-inspect-artifacts/claudex-nd29bw50/result.json`): **REVISE**, 6 Befunde. Prüfbudget (2 Runden) erschöpft.
  - **Angenommen und behoben** (Stand danach **nicht mehr unabhängig geprüft**):
    - REL-HIGH-001: Fehlt `nestedBom.count`, gilt die Stückliste als unvollständig (keine Freigabe).
    - REL-HIGH-002: Zustand der Kinder außerhalb der Auswahl geht in den Hash der Vorprüfung ein; Änderung → 409.
    - REL-HIGH-004: Weg „Änderung“ ist im Code gesperrt, ohne Konfigurationsschalter (`approverMapping` entfernt), bis B5a und „Submit to Approvers“ gebaut sind.
    - REL-MED-005: Übergang muss zum erwarteten Zielzustand führen (`targets` je Quellzustand).
    - REL-LOW-006: Items mit blockierendem Befund sind in der Tabelle anfangs abgewählt.
  - **Abgelehnt:** REL-HIGH-003 (Bulk-PATCH ohne `If-Match`). Der PATCH schreibt nur Zeilen der eben angelegten eigenen LCO; der Plan legt Bulk-PATCH fest und `If-Match` für den Einzel-PUT beim Nachholen. Die Endprüfung liest Übergang und Revision jeder Zeile vor dem Weiterschalten nach.
  - Tests 336 grün (Freigabe 35). Die 500er auf jedem Item-GET (ca. 11:55–12:10) kamen von einem per API angelegten Feld ME_CLASS einer anderen Sitzung, inzwischen behoben.
  - Live-Gegenprobe danach (nur lesend, Stand `51ae4c43`): Zielzustandsprüfung passt zu den echten Übergängen (Release → Released, Revise → Released); freigegebene Links werden auf die Arbeitsversion aufgelöst; Vorprüfung über 200 Items 14,6 s.

---

## Prüfung PLAN-integration.md (26.11.2026)

- Rollen: Host Claude Code (Plan, Koordination), Prüfer Codex (nur lesend), kein Builder (Umsetzen nicht freigegeben), Inspektion aus (Nutzer: nur Planprüfung).
- Modell: Codex mit eigener CLI-Einstellung, kein Modell vorgegeben.
- Umfang: `docs/platform/PLAN-integration.md`; Prüfer soll Behauptungen gegen Git-Stand prüfen (feature/upstream-2026-10, feature/platform-kunden, plmdev/feature/revision-policy, UPSTREAM-NEWS-2026-11-26.md), Reihenfolge, Abhängigkeiten, Risiken, Lücken.
- Runden: höchstens 2.

- Runde 1, Versuch 1: Zeitüberschreitung nach 600 s (Prüfer aktiv: 108 Befehle, große Git-Vergleiche), kein Ergebnis, nicht als Freigabe gewertet. Neuer Versuch mit --timeout 1800.
- Runde 1 (Codex, gpt-5.6-luna high, 361 s): **REVISE**, 7 Befunde (6 high, 1 medium). Bewertung: 002, 003, 004, 007 angenommen; 001 und 006 teilweise (Release-Endpunkt präzisiert, 3-Wege-Merge löscht nichts, Erhaltungsliste trotzdem); 005 nicht belegbar, als Nutzerentscheidung aufgenommen. Plan überarbeitet (neuer Schritt 0).
- Runde 2 (Codex, gpt-5.6-luna, 224 s, gleiche Sitzung): **REVISE**, 5 Befunde. 008 (Schalter aus würde Hooks löschen), 009 (Release-Gate ohne Mandanten-/Paarungsbindung), 010 (weitere KI-Routen), 012 (Legacy-Migration ordnet Altdatei dem ersten Mandanten zu) angenommen und in den Plan übernommen. 011 (MCP nur Harmonia-MCP laut „Projektanweisung“ des Prüfers): Regel liegt dem Host nicht vor, bleibt Nutzerentscheidung Abschnitt 4 Punkt 7; F wird bis dahin nicht übernommen.
- Rundenbudget (2) erschöpft. Der zuletzt geänderte Plan ist **nicht erneut geprüft und nicht freigegeben**.
- Runde 3 auf Wunsch des Nutzers gestartet (Budget um eine Runde erweitert).
- Runde 3 (Codex, gpt-5.6-luna, 186 s, gleiche Sitzung): **REVISE**, 2 Befunde. 013 (automatisches Aufräumen beim Dienstkonto-Login) und 014 (deterministische Datenwege hängen an KI-Modulen, Konfigurationsrouten prüfen Credentials) angenommen und eingearbeitet. 011 (MCP) nicht erneut erhoben; F bleibt bis zur Nutzerentscheidung ausgeschlossen. Frühere Befunde laut Prüfer adressiert.
- Plan nach Runde 3 geändert und **nicht erneut geprüft**; keine Freigabe (APPROVED) erteilt.
- 26.11.2026: Nutzer entscheidet, Schritt 0 ohne erneute Freigabe umzusetzen (ungeprüfte Fassung nach Runde 3, kein APPROVED).
