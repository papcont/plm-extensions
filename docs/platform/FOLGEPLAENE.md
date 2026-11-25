# Vorgemerkte Folgepläne

## Automationen und Workflow-Vorlagen (vorgemerkt 25.11.2026)

Start: nach dem Bau von Harmonia Stufe 1 + 2 (`PLAN-harmonia-agentic.md`), weil Auslöser, Warteschlange und Harmonia-Skills die Grundlage sind.

**Teil A – Automationen („Wenn X in Fusion Manage, dann …“)**
- Auslöser: FM-Webhooks (Anlage, Transition); Registrierung, Signaturprüfung und Wiederholungsschutz wie bei `routes/erp.js` / `services/erpWebhookReplay.js`.
- Ausführung: dauerhafte Warteschlange mit Zuständen, Wiederholung, Absturzsicherheit (dieselbe wie Harmonia Stufe 4).
- Bausteine (10–15, PLM-spezifisch): FM lesen, Feld setzen (Vorschlag oder mit Dienstkonto – zu entscheiden), Prozess anlegen, Harmonia-Skill ausführen, ERP übertragen, Mail/Teams, auf Klick eines Menschen warten, Bedingung, Verzögerung, externen Webhook aufrufen (z. B. kundeneigenes n8n).
- Editor: klickbar in der Plattform, Flows als versionierbare Definition je Mandant.
- Offene Fragen: Schreibrechte von Automationen (E4 „Harmonia schreibt nie selbst“ gilt für Harmonia; gilt sie auch für Automationen?), Modul/Lizenz, Protokoll und Fehleranzeige.

**Teil B – Workflow-Vorlagen auf Basis der FM-Workflows**
- Lesen/Schreiben über `/api/rest/workflows/<ws>` (GET/PUT, geprüft auf contelosuxdemo, siehe Skill `fm-admin-fields`).
- Mehrwert: Vorlagen, Vergleich und Übertragung zwischen Mandanten, Vorher/Nachher-Ansicht; nicht der Editor selbst (FM hat einen).
- Pflicht: Sicherung vor jedem PUT (ersetzt den ganzen Workflow), Freigabe durch Admin, Prüfung im FM-Workflow-Editor danach.

**n8n:** nicht einbetten ohne Lizenzprüfung (Sustainable Use License: Angebot an Kunden eingeschränkt, ggf. Enterprise-Lizenz). Anbindung über Webhook-Baustein. Alternative zum Einbetten: Node-RED (Apache 2.0).
