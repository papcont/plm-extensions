# Plan: Gedächtnis für Harmonia (Nutzer, Team, Abteilung) und „About me“

Stand 26.11.2026. Status: Stufe 1 gebaut, Stufen 2 bis 4 zur Entscheidung.

## 1. Ziel

Harmonia soll Zusammenhänge behalten, die über ein Gespräch hinausgehen:

- **Wer fragt?** Rolle, Team, Zuständigkeit. Dann passen Antworten und Vorschläge besser (z. B. „zuständig für Freigaben im Werk A“).
- **Was hat sich bewährt?** Teamwissen, das alle im Team brauchen, z. B. „Bei Baugruppen für Kunde X immer die Variante mit Edelstahl-Schrauben“ oder „Freigaben laufen bei uns über LCO, nicht über Change Order“.
- **Was der Nutzer nicht jedes Mal wiederholen will**, z. B. „Antworten kurz in Stichpunkten“.

Dabei gilt immer: Harmonia schreibt nichts selbst, nur Vorschlag plus Klick, und nichts wird heimlich gesammelt.

## 2. Ebenen

| Ebene | Inhalt | Wer sieht es | Wer schreibt | Ablage | Status |
|---|---|---|---|---|---|
| About me | Name, Funktion, Organisation, Team, Business Unit, Skills, Erfahrung | alle im Mandanten (wie heute in FM) | der Nutzer bzw. HR/Admin in Fusion Manage | FM: Benutzerprofil + Arbeitsbereich People (88) | gebaut (lesen) |
| Persönliches Gedächtnis | kurze Notizen über den Nutzer | nur der Nutzer (und Harmonia in seinen Gesprächen) | nur der Nutzer (Klick oder eigene Eingabe) | Contelos-Server, verschlüsselt | gebaut |
| Teamgedächtnis | Arbeitsweisen, Regeln, Ansprechpartner des Teams | Mitglieder des Teams | Mitglieder mit Bestätigung, Pflege durch Team-Verantwortliche | offen (siehe 5) | Plan |
| Abteilungs-/Mandantenwissen | feste Fakten zum Mandanten (bekannte Fehler, Abläufe) | alle Harmonia-Nutzer im Mandanten | Contelos bzw. Key User | `harmonia/wissen/<mandant>.md` (gibt es schon) | vorhanden |
| Item-Gedächtnis | Zusammenfassung zu einem Item | wer das Item sehen darf | Vorschlag plus Klick | FM-Felder AI_MEMORY_* am Item | vorhanden |

## 3. Stufe 1 (gebaut am 26.11.2026)

**About me**
- Harmonia liest bei der ersten Frage einer Sitzung (dann 30 Minuten zwischengespeichert) mit der Anmeldung des Nutzers:
  - aus `/users/@me`: Name, Funktion (`title`), Organisation;
  - wenn konfiguriert, den People-Datensatz, dessen `USER_ACCOUNT` „Nachname, Vorname“ des Nutzers ist: Team, Business Unit, Company, Skills, Experience.
- Bewusst nicht: Adresse, Telefon, E-Mail, Foto, Gruppen.
- Konfiguration je Mandant: `applications.home.agent.aboutMe = { workspaceId, accountField, fields }`.
- Kein Schreiben. Gepflegt wird in Fusion Manage.

**Persönliches Gedächtnis**
- Standardmäßig aus; Schalter unter Zahnrad → Gedächtnis mit Hinweistext.
- Ablage: `data/<mandant>/harmonia-memory/<sha256(Nutzer-ID)>.json`, verschlüsselt (AES-256-GCM). Schlüssel aus `HARMONIA_MEMORY_KEY` oder `keys/harmonia-memory.key` (außerhalb von `data/`; beides nicht im Git).
- Höchstens 30 Notizen à 300 Zeichen; Passwörter, Schlüssel, Kartennummern werden abgelehnt.
- Harmonia schlägt Notizen mit `propose_memory` vor (Karte „Merken?“), gespeichert wird erst mit dem Klick. Bei ausgeschaltetem Gedächtnis schlägt Harmonia nichts vor und liest nichts.
- Ausschalten löscht nicht; Löschen geht einzeln.

**Grenzen von Stufe 1**
- Wer den Server betreibt und den Schlüssel hat, kann technisch entschlüsseln. Fusion-Manage-Admins haben keinen Zugriff.
- Die Notizen gehen mit jeder Frage an das KI-Modell (Anthropic; bei eigenem Schlüssel über dessen Konto).
- Zuordnung People ↔ Benutzer über den Anzeigenamen „Nachname, Vorname“: bei Namensgleichheit oder abweichender Schreibweise kein Treffer (dann nur das Profil).

## 4. Datenschutz (DSGVO) – Einordnung

Kein Rechtsrat; Punkte für die Abstimmung mit dem Datenschutzbeauftragten des Kunden.

| Thema | Persönliches Gedächtnis | Teamgedächtnis | About me |
|---|---|---|---|
| Personenbezug | ja (Notizen über den Nutzer) | möglich (Namen, Zuständigkeiten, Bewertungen) | ja (Berufsdaten) |
| Rechtsgrundlage (Vorschlag) | Einwilligung (Schalter, standardmäßig aus), jederzeit widerrufbar | berechtigtes Interesse oder Betriebsvereinbarung; klären | wie heute in FM (Arbeitsvertrag/Betrieb) |
| Zweck | bessere Antworten für den Nutzer selbst | gemeinsames Arbeitswissen | Antworten passend zur Rolle |
| Leistungs- und Verhaltenskontrolle | nein, niemand außer dem Nutzer sieht es | **Risiko**: Notizen über Personen („X ist langsam“) dürfen nicht entstehen | gering |
| Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) | eher nein (nur eigene Sicht) | **wahrscheinlich ja**, wenn Inhalte Personen betreffen; Betriebsrat früh einbinden | wie FM heute |
| Auftragsverarbeitung | Anthropic (KI-Modell) und Contelos (Server) | ebenso | ebenso |
| Löschung | jederzeit einzeln; bei Austritt vollständig (siehe 6) | Lebenszyklus je Eintrag, Prüfung alle 12 Monate | in FM |
| Transparenz | Hinweistext beim Einschalten, Liste jederzeit einsehbar | Liste für alle Mitglieder sichtbar, mit Urheber und Datum | – |

Regeln, die technisch durchgesetzt werden sollen:
- Keine Bewertungen über Personen im Teamgedächtnis (Prompt-Regel plus Prüfung vor dem Speichern, z. B. Hinweis bei Namen von Personen).
- Keine Geheimnisse (wie im persönlichen Gedächtnis).
- Nichts aus dem persönlichen Gedächtnis wandert ins Teamgedächtnis ohne ausdrückliches Teilen durch den Nutzer.
- Kein Auswerten der Notizen über Nutzer hinweg (keine Statistik, kein „wer hat was gemerkt“).

## 5. Teamgedächtnis – Optionen

**Woher kommt das Team?**

| Quelle | Vorteil | Nachteil |
|---|---|---|
| A. Arbeitsbereich Teams (89), Mitglied über People.TEAM | im Mandanten schon vorhanden, sichtbar in FM | People ist nicht überall gepflegt; Zuordnung über Namen |
| B. FM-Gruppen des Nutzers (z. B. „Engineering“, „Quality“) | immer vorhanden, Rechte hängen daran | Gruppen sind oft Rechte-Rollen, nicht Teams; viele Gruppen je Nutzer |
| C. eigene Teamliste in den Harmonia-Einstellungen | volle Kontrolle | doppelte Pflege |

Vorschlag: **A mit Rückfall auf eine ausgewählte Liste von Gruppen (B)**, je Mandant konfiguriert (`teamMemory.source`).

**Wo liegt es?**

| Ablage | Vorteil | Nachteil |
|---|---|---|
| 1. Contelos-Server, verschlüsselt je Team (wie persönlich) | gleiche Technik, nicht für FM-Admins sichtbar | Sichtbarkeit nur über unsere Prüfung der Teamzugehörigkeit |
| 2. Fusion Manage: Arbeitsbereich „Team-Wissen“ mit Rechten je Team | Rechte, Verlauf und Freigabe-Workflow von FM, für alle in FM sichtbar | FM-Admins sehen alles; Rechte je Team aufwendig |
| 3. Grid/Abschnitt im Team-Datensatz (Teams 89) | nah an den Teamdaten | Grid-Größe, Rechte wie Teams-Arbeitsbereich |

Vorschlag: **2, Arbeitsbereich in Fusion Manage.** Teamwissen ist kein Privatgeheimnis, sondern soll nachvollziehbar sein (wer hat wann was eingetragen, wer hat es freigegeben). Das kann FM mit Verlauf und Workflow besser als wir. Felder: Team (Verweis auf 89), Notiz (max. 500), Gültig bis, Quelle/Urheber, Status (Vorschlag → Freigegeben → Archiviert).

**Ablauf**
1. Harmonia oder ein Mitglied schlägt einen Eintrag vor („Fürs Team merken?“), es entsteht ein Datensatz im Status *Vorschlag*.
2. Team-Verantwortliche (People.TEAM_LEADER oder FM-Rolle) geben frei.
3. Harmonia liest nur *Freigegeben* und nur für Mitglieder des Teams.
4. Ablauf nach „Gültig bis“ bzw. jährliche Prüfung → *Archiviert*.

## 6. Offene Entscheidungen

1. Teamquelle: Teams (89) über People, FM-Gruppen oder eigene Liste?
2. Ablage Teamgedächtnis: FM-Arbeitsbereich (Vorschlag) oder Contelos-Server?
3. Wer gibt Teameinträge frei: Teamleiter, jedes Mitglied, Key User?
4. Austritt/Teamwechsel: persönliches Gedächtnis löschen (nach x Tagen) oder behalten bis zum Löschen des FM-Kontos?
5. About me: ein Feld „Funktion“ (JOB_TITLE) in People ergänzen oder nur das Profilfeld `title` nutzen?
6. Betriebsrat und Datenschutzbeauftragter des Pilotkunden: wann einbinden (vor Stufe 3)?
7. Eigene oder lokale Modelle (Ollama) als Bedingung für Teamgedächtnis bei sensiblen Kunden?

## 7. Stufen

| Stufe | Inhalt | Voraussetzung |
|---|---|---|
| 1 | About me (lesen), persönliches Gedächtnis verschlüsselt, Schalter aus | gebaut |
| 2 | Austritt/Bereinigung: Notizen von Konten löschen, die in FM nicht mehr aktiv sind; Export der eigenen Notizen | Entscheidung 4 |
| 3 | Teamgedächtnis lesen (Arbeitsbereich in FM von Hand gepflegt) | Entscheidungen 1–3, 6 |
| 4 | Teamgedächtnis vorschlagen per Harmonia (Karte „Fürs Team merken?“) mit Freigabe | Stufe 3, Prüfung auf Personenbewertungen |
| 5 | Optional: lokales Modell für Mandanten mit strengen Vorgaben | Entscheidung 7 |
