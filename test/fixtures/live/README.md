# Echte FM-Aufnahmen (Live-Fixtures)

Hier liegen ausschließlich **Struktur-Fixtures** (nur Form, keine Werte), erzeugt mit

    FM_TENANT=<tenant> FM_TOKEN=<token> node tools/revision-capture/fm-capture.js --ws <id> --item <id> --fixture test/fixtures/live

Das Werkzeug schreibt dabei zwei getrennte Ausgaben:

* `--raw` (Standard `captures/raw`, per `.gitignore` ausgeschlossen): vollständige, nur von Secrets und Personendaten bereinigte Antwort, **mit echtem Inhalt**. Nur zur lokalen Durchsicht, niemals committen.
* `--fixture` (hier): Schlüssel, technische Feld-IDs (z. B. `PDM_MASTER_ID`), Flags (z. B. `incrementRelease`), Revisionslabels und normalisierte Pfade bleiben, alle anderen Werte werden zu `<string>`/`<number>`. Ein Leak-Gate verweigert das Schreiben, wenn noch Freitext, E-Mail, Token oder Tenant-Name enthalten ist.

Solange hier keine `fm-*.json` liegen, meldet `test/revision/contract.test.js` die Live-Contract-Tests als „skipped“. Es werden keine Daten erfunden. Nur einen neutralen Testartikel verwenden.
