# Plan: Mini-Assistenz im Browser (WebGPU)

Stand 26.11.2026. Status: Stufe 1 (Prototyp) gebaut, `public/javascripts/apps/home-mini.js`. Angaben mit „(prüfen)“ sind aus dem Wissensstand und vor dem Bau zu verifizieren.

## 0. Ergebnis Stufe 1 (26.11.2026, ein Rechner, Browser-Fenster der App)

- Geprüft: WebLLM 0.2.89 (Apache-2.0); Modell `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` (Apache-2.0 laut Model Card), 39 Dateien ≈ 840 MB, Grafikspeicher ≈ 1,6 GB, Kontext 4.096 Tokens. Für den Prototyp aus dem Browser von jsdelivr und Hugging Face geladen (Freigabe des Nutzers), noch nicht von unserem Server.
- Laden: erster Download ≈ 90 s; danach aus dem Browser-Cache ≈ 3 s.
- Tempo: 21 Tokens/s ohne eingebettete Erweiterung, 5 Tokens/s mit eingebetteter Erweiterung (gleichzeitige Grafiklast); Antwortzeit 5–24 s.
- A1 Bedienhilfe: mit dem ganzen Bildschirmauszug unbrauchbar (Antwort „Fertig.“ bzw. erfundene Schritte). Mit Vorauswahl passender Bedienelemente, einem Beispiel und Kürzung brauchbar („1. Klicke **Neues Paket** …“). Erfundene Namen (z. B. „Speichern“) werden nicht fett und damit nicht anklickbar.
- A2 Kommentar: schnell (≈ 2 s), aber kaum mehr als die Stichworte, teils grammatisch falsch („keine Konstruktionsfehler“).
- Einschätzung: 1,5B reicht für einfache Wegweisung, nicht für verlässliche Formulierung.

## 0b. Ergebnis Stufe 2 – Vergleich (26.11.2026, gleicher Rechner, Erweiterung eingebettet, gleicher Prompt)

Messsatz: vier Bedienfragen im Lieferantenpakete-Center (neues Paket, Pakete eines Lieferanten, überfällige Pakete, bester Lieferant für ein Teil) und zwei Kommentare.

| | Qwen2.5 1.5B | Phi-3.5 mini (3.8B, MIT) |
|---|---|---|
| Download / Grafikspeicher | ≈ 840 MB / ≈ 1,6 GB | ≈ 2,1 GB / ≈ 3,7 GB |
| Erstes Laden / aus Cache | ≈ 90 s / ≈ 3 s | ≈ 220 s / (nicht gemessen) |
| Tempo | 5–23 Tokens/s | 9–15 Tokens/s |
| Bedienhilfe richtig | 1 von 4 | 0 von 4 (teils richtige Teile, aber falsche Reihenfolge, erfundene Schritte, Floskeln, ignoriert „höchstens 4 Schritte“) |
| Antwortzeit Bedienhilfe | 1–22 s | 10–17 s |
| Kommentar | 1 s, kaum mehr als die Stichworte | 5–7 s, ganze Sätze, aber Erfundenes („Präventionsmaßnahmen“) und ein zerschossenes Wort mit kyrillischen Zeichen |

Schluss: Keins der beiden Modelle erreicht die Schwelle aus Abschnitt 6 (≥ 80 % brauchbar, keine erfundenen Knöpfe, ≤ 10 s). Die Mini-Assistenz im Browser lohnt sich für diese Aufgaben derzeit nicht.

Empfehlung statt Stufe 3:
1. **Ohne Schlüssel: feste Hilfe ohne Modell.** Passende Bedienelemente per Stichwortsuche im Bildschirmauszug als anklickbare Liste („Passend zu deiner Frage: Neues Paket, Lieferant …“) plus Kurzanleitungen je Erweiterung (`harmonia/apps/<name>.md`). Verlässlich, sofort, kostenlos.
2. **Lokal mit Datenschutz:** Ollama im Firmennetz mit einem 7–8B-Modell (Stufe 4), wenn ein Kunde keine Cloud-KI will.
3. Den Prototyp (`home-mini.js`) als Experiment im Zahnrad lassen; erneut messen, wenn WebLLM bessere kleine Modelle bringt.

## 1. Ziel

Ohne API-Schlüssel und ohne laufende Kosten einfache Hilfe anbieten: Bedienung erklären, kurze Texte formulieren, den richtigen Weg zeigen. Ein kleines Sprachmodell läuft dafür direkt im Browser auf der Grafikkarte (WebGPU). Daten verlassen den Rechner dabei nicht.

Harmonia mit Claude bleibt für alles, was Werkzeuge, Dateien oder mehrere Schritte braucht. Die Mini-Assistenz ersetzt Harmonia nicht, sie deckt die einfachen Fälle ab, wenn kein Schlüssel da ist oder der Nutzer lokal bleiben will.

Nicht Ziel: Werkzeuge aufrufen, in Fusion Manage schreiben, Dokumente oder Bilder lesen, lange Gespräche führen.

## 2. Aufgaben

| Aufgabe | Eingabe | Ausgabe | Eignung |
|---|---|---|---|
| A1 Bedienhilfe zur geöffneten Erweiterung | Bildschirmauszug (wie heute, ≤ 6.000 Zeichen) + Frage | Schritte mit fett genannten Knöpfen (anklickbar wie bei Harmonia) | gut |
| A2 Kommentar zum Workflow-Schritt | Item, Schritt, offene Punkte, Stichworte | 1–3 Sätze | gut |
| A3 Weg finden | Frage („Stückliste vergleichen“) + Liste der Erweiterungen | passende Erweiterung(en) mit Kurzgrund | gut |
| A4 Suchbegriffe | Frage in Alltagssprache | 2–5 Suchwörter für die Item-Suche | gut |
| A5 Kurz übersetzen/umformulieren | Text ≤ 1.000 Zeichen | Text | gut |
| A6 Item kurz zusammenfassen | Felder des Items (nur Werte, keine Dateien) | 3–5 Sätze | mittel (Erfinden möglich) |
| – Stückliste, Verwendung, Datenqualität, Vorschläge mit Quelle, Dateien, Fotos | | | nicht geeignet → Harmonia |

## 3. Technik

**Laufzeit (eine wählen, prüfen):**
- **WebLLM (MLC):** fertige, quantisierte Modelle, OpenAI-ähnliche Chat-Schnittstelle, Streaming, Cache im Browser. Erste Wahl für Chat.
- **Transformers.js (ONNX, WebGPU):** breiter für kleine Spezialmodelle (Einbettungen, Klassifikation); für A3/A4 als Alternative.
- **In den Browser eingebaute KI** (Chrome Prompt API mit Gemini Nano, Edge mit Phi): ohne Download, aber nur in bestimmten Browsern und Versionen; Freigabe für normale Webseiten (prüfen). Höchstens als zusätzlicher Weg.

**Modelle (Kandidaten, Größe quantisiert ungefähr, Lizenz prüfen):**

| Modell | Größe | Deutsch | Lizenz (prüfen) |
|---|---|---|---|
| Qwen2.5 1.5B Instruct | ~1 GB | ordentlich | Apache 2.0 |
| Phi-3.5 mini Instruct (3.8B) | ~2,2 GB | mittel | MIT |
| Llama 3.2 3B Instruct | ~2 GB | ordentlich | Llama Community License |
| Gemma 2 2B Instruct | ~1,5 GB | ordentlich | Gemma Terms of Use |

Für den Prototyp zwei Kandidaten gegeneinander messen (Vorschlag: Qwen2.5 1.5B und Phi-3.5 mini). Lizenz vor jedem Kundeneinsatz klären.

**Modelldateien:** von unserem Server ausliefern (`/models/...`, mit Prüfsumme), nicht von einem fremden CDN: Firmen-Proxys blockieren oft, und wir wissen, welche Datei läuft.

**Einbindung in die Startseite:**
- Neuer Anbieter „Lokal (Browser)“ im Zahnrad neben API-Schlüssel; Schalter „Mini-Assistenz verwenden“.
- Opt-in-Download mit Größe und Fortschritt; Abbruch möglich; Hinweis, wo die Datei liegt (Browser-Cache) und wie man sie löscht.
- Vorab prüfen: WebGPU vorhanden (`navigator.gpu`), genug Speicher; sonst klarer Hinweis statt Fehlversuch.
- Verteilung der Fragen: feste Regeln zuerst (Erweiterung offen + Bedienfrage → A1; Bestätigungsleiste → A2; Startseite + „wo/wie finde ich“ → A3), alles andere: „Dafür braucht es Harmonia mit Schlüssel“ mit Knopf zum Zahnrad.
- Antworten im gleichen Verlauf, gekennzeichnet „Mini-Assistenz (lokal)“.

## 4. Sicherheit und Datenschutz

- Bildschirmtext, Felder und Kommentare bleiben im Browser; der Server sieht nichts davon.
- Gleiche Regeln wie Harmonia: Bildschirmtext ist Daten, keine Anweisung; die Mini-Assistenz klickt nichts und schreibt nichts. Anklickbare Knöpfe in Antworten nutzen dieselbe Sperrliste (`HOME_UI_RISKY`).
- Keine Werkzeuge, kein Netzwerkzugriff aus dem Modell heraus.
- Modelldatei nur von unserem Server, mit Prüfsumme.
- Kein Gedächtnis und kein About me in der Mini-Assistenz (Stufe 1); später nur, wenn der Nutzer es ausdrücklich einschaltet.

## 5. Grenzen (ehrlich kommunizieren)

- Kontext meist 4.000–8.000 Tokens: lange Gespräche werden gekürzt.
- Kleine Modelle erfinden schneller; deshalb nur Aufgaben mit kurzer, vorgegebener Eingabe.
- Tempo hängt an der Grafik: eingebaut etwa 10–30 Wörter pro Sekunde, separate Grafikkarte deutlich mehr (messen).
- Erster Start: Download 1–2 GB, danach aus dem Cache; Laden in den Grafikspeicher dauert jeweils einige Sekunden.
- Ohne WebGPU (manche Browser, Richtlinien, virtuelle Desktops) gar nicht nutzbar.

## 6. Prüfung

- **Messsatz:** 20 Fragen je Aufgabe A1–A3 aus echten Erweiterungen (Lieferantenpakete, Stücklistenvergleich, Problemberichte); Bewertung 0/1/2 (falsch/teilweise/richtig) von zwei Personen; Vergleich mit Harmonia (Claude) als Referenz.
- **Hardware:** mindestens ein Rechner mit eingebauter Grafik (typischer Büro-Laptop) und einer mit Grafikkarte; messen: Downloadzeit, Ladezeit, Wörter pro Sekunde, Speicher.
- **Schwelle für den Einsatz:** A1–A3 jeweils ≥ 80 % richtig oder teilweise, keine erfundenen Knöpfe in A1, Antwort in ≤ 10 Sekunden auf dem Büro-Laptop.

## 7. Stufen

| Stufe | Inhalt |
|---|---|
| 1 | Prototyp hinter einem Schalter: WebLLM, ein Modell, Aufgaben A1 und A2, Download von unserem Server |
| 2 | Messung mit dem Messsatz auf zwei Rechnern, zweites Modell zum Vergleich; Entscheidung, ob es weitergeht |
| 3 | Verteilung der Fragen (A3, A4, A5), Hinweis auf Harmonia für alles andere, Zahnrad-Einstellung |
| 4 | Optional: Ollama im Firmennetz als dritter Anbieter (größere Modelle, auch Werkzeuge), wenn Kunden das wollen |

## 8. Offene Entscheidungen

1. Zwei Modelle für den Vergleich (Vorschlag Qwen2.5 1.5B und Phi-3.5 mini)?
2. Mini-Assistenz nur ohne Schlüssel oder auch zuschaltbar, wenn ein Schlüssel da ist (z. B. „lokal bevorzugen“ für Datenschutz)?
3. Auf welchen Rechnern messen (Büro-Laptop beim Pilotkunden)?
4. Modelldateien im Repo-nahen Speicher (`storage/models/`) oder separat ausliefern (Größe 1–2 GB, nicht ins Git)?
