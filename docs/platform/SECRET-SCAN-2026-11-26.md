# Secret-Scan aller Git-Stände (26.11.2026, Schritt 0 PLAN-integration)

Methode: `git log --all -E -G<Muster>` über alle lokalen Branches und Remotes (`origin` = papcont/plm-extensions, `plmdev`, `upstream`, `feige`), nach `git fetch origin`. Ausgegeben wurden nur Commits, Dateien und Branches, **nie Werte**.

Geprüfte Muster: Anthropic-Schlüssel, `clientSecret`/`adminClientSecret`/`CLIENT_SECRET` mit Wert, Webhook-Secrets, JWTs, Dolibarr-Schlüssel, private Schlüssel, 32+-stellige Hex-Werte hinter secret/token/apikey/password, refresh/access tokens.

## Echter Fund

| Was | Datei | seit | entfernt in | noch an der Branch-Spitze |
|---|---|---|---|---|
| Webhook-Secret der Lean Change Orders (32+ Hex-Zeichen, fest im Code) | `settings/custom.js` Zeile 118 (`secret : '…'`) | Baseline `79e2172b` (05.08.2026) | `341cf961` (25.11.2026, Secret jetzt aus der Umgebung) | `main`, `feature/feige-variant-mvp`, `feature/visiconsult-mep`, `plmdev/main`, **öffentlich auf `origin`**: `feature/feige-variant-mvp`, `feature/iot-predictive-ai-phase1` |

In `feature/platform-shell` und `feature/platform-kunden` steht der Wert nicht mehr (nur noch in der Historie).

## Unbedenklich

- `65f914ed`: Prüfmuster `sk-ant-…` und Platzhaltertext, kein Schlüssel.
- `312142df`, `d9af07c4`, `3e7c3476`: `tools/fm-mcp` – Code mit Variablen bzw. `tenants.example.json` mit Platzhaltern (Form `APS_2LEGGED_CLIENT_SECRET`).
- `79fdaedb`, `0006df21`, `4bfee61f`: Upstream (Autodesk) – leere Felder und Doku-Beispiele.

## Nicht gefunden

Ein Token, wie es `MERGE_READINESS.md` (A12) erwähnt, fand sich mit diesen Mustern nicht. Möglich: anderes Format oder ein Branch, der in diesem Klon nicht vorhanden ist. Nicht geprüft: Forks und gelöschte Branches auf GitHub, `P73_Konsolidiert/_secret_treffer.txt`.

## Zu tun (Nutzer)

1. Neues Webhook-Secret erzeugen und nur als Umgebungsvariable `LEAN_CO_WEBHOOK_SECRET` setzen (gitignored).
2. Die Lean-Change-Order-Webhooks in Fusion Manage mit dem neuen Secret neu registrieren; das alte Secret ist damit wertlos.
3. Entscheiden, ob die betroffenen Branches auf `origin` bereinigt oder gelöscht werden (Historie bleibt sonst öffentlich einsehbar).
