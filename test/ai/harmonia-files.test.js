// Harmonia-Dateien: Typ nach Inhalt, DOCX/XLSX mit echtem ZIP, ZIP-Schutz mit gefälschten Größen, Entitäten,
// Bindung an Nutzer/Generation, Platzhalter statt Base64, Quellenprüfung (Plan Harmonia §5.1–5.3)
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs     = require('fs');
const path   = require('path');
const JSZip  = require('jszip');

const dataStore = require('../../lib/data-store');
dataStore.setTenant('test-harmonia-files');
const files = require('../../services/ai/agent/files');

const SID = 'session-test-1';
const B   = { userId : '/api/v3/users/U1', generation : 1 };

after(() => fs.rmSync(path.join(dataStore.ROOT, 'test-harmonia-files'), { recursive : true, force : true }));

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

async function docx(bodyXml) {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
    zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="w"><w:body>' + bodyXml + '</w:body></w:document>');
    return zip.generateAsync({ type : 'nodebuffer', compression : 'DEFLATE' });
}

async function xlsx() {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
    zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="Daten" sheetId="1" r:id="rId1"/></sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
    zip.file('xl/sharedStrings.xml', '<sst><si><t>Gewicht</t></si><si><t>Stahl &amp; Guss</t></si></sst>');
    zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>12.5</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>Preis &#8364; 4</t></is></c></row></sheetData></worksheet>');
    return zip.generateAsync({ type : 'nodebuffer', compression : 'DEFLATE' });
}

test('Typ nach Inhalt: PNG, PDF, falsche Endung, unbekannt', async () => {
    const img = await files.save(SID, B, { name : 'foto.pdf', data : PNG });     // Endung lügt, Inhalt zählt
    assert.strictEqual(img.type, 'image/png');
    const pdf = await files.save(SID, B, { name : 'a.pdf', data : Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n2 0 obj << /Type /Page >> endobj\n%%EOF') });
    assert.strictEqual(pdf.type, 'application/pdf');
    assert.strictEqual(pdf.pages, 2);
    await assert.rejects(files.save(SID, B, { name : 'x.exe', data : Buffer.from('MZ\x90\x00 nope') }), e => e.status === 415);
    for(const f of files.list(SID, B)) files.remove(SID, f.fileId);
});

test('DOCX: Absätze und Tabellenzellen, Entitäten dekodiert, DOCTYPE abgewiesen', async () => {
    const buf = await docx('<w:p><w:r><w:t>Werkstoff: S235 &amp; verzinkt</w:t></w:r></w:p>' +
        '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Gewicht</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>1,2 kg &#8364;</w:t></w:r></w:p></w:tc></w:tr></w:tbl>');
    const meta = await files.save(SID, B, { name : 'spec.docx', data : buf });
    assert.ok(meta.type.includes('wordprocessing'));
    assert.strictEqual(meta.paragraphs, 1);
    assert.strictEqual(meta.tables, 1);
    const text = files.readText(SID, files.get(SID, meta.fileId, B));
    assert.ok(text.text.includes('S235 & verzinkt'));
    assert.ok(text.text.includes('1,2 kg €'));

    const ok = files.verifySource(SID, B, { fileId : meta.fileId, absatz : 1, zitat : 's235 & verzinkt' }, [meta.fileId], []);
    assert.strictEqual(ok.belegt, true);
    const cell = files.verifySource(SID, B, { fileId : meta.fileId, tabelle : 1, zeile : 1, zelle : 2, zitat : '1,2 kg' }, [meta.fileId], []);
    assert.strictEqual(cell.belegt, true, JSON.stringify(cell));
    const wrong = files.verifySource(SID, B, { fileId : meta.fileId, absatz : 1, zitat : 'Aluminium' }, [meta.fileId], []);
    assert.strictEqual(wrong.belegt, false);
    const notInContext = files.verifySource(SID, B, { fileId : meta.fileId, absatz : 1, zitat : 'S235' }, [], []);
    assert.strictEqual(notInContext.belegt, false);

    const evil = new JSZip();
    evil.file('[Content_Types].xml', '<Types/>');
    evil.file('word/document.xml', '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><w:document><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>');
    await assert.rejects(files.save(SID, B, { name : 'evil.docx', data : await evil.generateAsync({ type : 'nodebuffer' }) }), e => e.status >= 400);
    for(const f of files.list(SID, B)) files.remove(SID, f.fileId);
});

test('XLSX: gemeinsame Zeichenketten, Inline-Zellen, Blatt und Zelle als Quelle', async () => {
    const meta = await files.save(SID, B, { name : 'daten.xlsx', data : await xlsx() });
    assert.deepStrictEqual(meta.sheets, ['Daten']);
    const text = files.readText(SID, files.get(SID, meta.fileId, B)).text;
    assert.ok(text.includes('Stahl & Guss'));
    assert.ok(text.includes('Preis € 4'));
    assert.ok(text.includes('12.5'));
    assert.strictEqual(files.verifySource(SID, B, { fileId : meta.fileId, blatt : 'Daten', zelle : 'b1', zitat : '12.5' }, [meta.fileId], []).belegt, true);
    assert.strictEqual(files.verifySource(SID, B, { fileId : meta.fileId, blatt : 'Daten', zelle : 'C9', zitat : '12.5' }, [meta.fileId], []).belegt, false);
    for(const f of files.list(SID, B)) files.remove(SID, f.fileId);
});

test('ZIP-Bombe mit gefälschten Größen: Abbruch beim Lesen, Speicher bleibt klein', async () => {
    // 60 MB Nullen komprimieren sich auf wenige kB; danach die deklarierten Größen im Central Directory auf 1 kB fälschen
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('word/document.xml', Buffer.alloc(60 * 1024 * 1024, 0x20));
    const buf = await zip.generateAsync({ type : 'nodebuffer', compression : 'DEFLATE', compressionOptions : { level : 9 } });
    for(let i = buf.length - 22; i >= 0; i--) {                       // Central-Directory-Einträge (PK\x01\x02) suchen und Größe fälschen
        if(buf.readUInt32LE(i) === 0x02014b50) buf.writeUInt32LE(1024, i + 24);
    }
    for(let i = 0; i < buf.length - 30; i++) if(buf.readUInt32LE(i) === 0x04034b50) buf.writeUInt32LE(1024, i + 22);
    const before = process.memoryUsage().rss;
    await assert.rejects(files.save(SID, B, { name : 'bomb.docx', data : buf }), e => e.status >= 400);
    assert.ok(process.memoryUsage().rss - before < 64 * 1024 * 1024, 'unter 64 MB zusätzlich');
});

test('Bindung: anderer Nutzer oder neue Generation -> Datei weg; Platzhalter ohne Inhalt; Blöcke nur auf Anfrage', async () => {
    const meta = await files.save(SID, B, { name : 'foto.png', data : PNG });
    const ph = files.placeholder(files.get(SID, meta.fileId, B));
    assert.ok(ph.includes(meta.fileId) && !ph.includes(PNG.toString('base64').slice(0, 20)));
    const blocks = files.toBlocks(SID, B, [meta.fileId]);
    assert.ok(blocks.some(b => b.type === 'image' && b.source.data.length > 0));
    const img = files.verifySource(SID, B, { fileId : meta.fileId, bereich : 'Typenschild' }, [meta.fileId], []);
    assert.strictEqual(img.belegt, false);
    assert.match(img.art, /aus Bild gelesen/);
    assert.strictEqual(files.get(SID, meta.fileId, { userId : '/api/v3/users/OTHER', generation : 1 }), null);
    assert.strictEqual(files.get(SID, meta.fileId, B), null, 'nach falscher Bindung gelöscht');
    const m2 = await files.save(SID, B, { name : 'foto.png', data : PNG });
    assert.strictEqual(files.get(SID, m2.fileId, { userId : B.userId, generation : 2 }), null, 'neue Generation');
    assert.throws(() => files.toBlocks(SID, B, [m2.fileId]), e => e.status === 404);
});

test('PDF-Quelle nur mit Zitat der Claude-API auf dieser Seite (Ende exklusiv)', async () => {
    const meta = await files.save(SID, B, { name : 'd.pdf', data : Buffer.from('%PDF-1.4\n<< /Type /Page >>\n<< /Type /Page >>\n<< /Type /Page >>\n%%EOF') });
    const cites = [{ type : 'page_location', document_title : meta.fileId + ' – d.pdf', start_page_number : 2, end_page_number : 3, cited_text : 'Werkstoff 1.4301' }];
    const src = (seite) => files.verifySource(SID, B, { fileId : meta.fileId, seite, zitat : '1.4301' }, [meta.fileId], cites);
    assert.strictEqual(src(2).belegt, true);
    assert.strictEqual(src(3).belegt, false, 'end_page_number ist exklusiv');
    assert.strictEqual(src(9).belegt, false);
    assert.strictEqual(files.verifySource(SID, B, { fileId : meta.fileId, seite : 2, zitat : '1.4301' }, [meta.fileId], []).belegt, false, 'ohne API-Zitat nicht belegt');
    files.remove(SID, meta.fileId);
});

test('Anmeldung (HARM-012/019): laufende Vorgänge abbrechen und abwarten, Zustand und Dateien weg, neue Session-ID', async () => {
    const state = require('../../services/ai/agent/state');
    const { startNewLogin } = require('../../lib/admin-auth');
    const old = 'session-login-old';
    const st = state.get(old, true); st.history = [[{ role : 'user', content : 'x' }]];
    const meta = await files.save(old, { userId : 'U', generation : state.generation(old) }, { name : 'foto.png', data : PNG });
    const op = state.startOp(old);
    let aborted = false;
    op.controller.signal.addEventListener('abort', () => { aborted = true; setTimeout(() => op.finish(), 20); });
    const req = { sessionID : old, session : { regenerate(cb) { req.sessionID = 'session-login-new'; cb(); } } };
    await startNewLogin(req);
    assert.ok(aborted, 'Vorgang abgebrochen');
    assert.strictEqual(state._ops.has(old), false, 'Vorgang beendet, bevor die Sitzung erneuert wurde');
    assert.strictEqual(state.get(old, false), null, 'Zustand weg');
    assert.strictEqual(files.get(old, meta.fileId, { userId : 'U', generation : state.generation(old) }), null, 'Datei weg');
    assert.strictEqual(req.sessionID, 'session-login-new');
});

test('Zurücksetzen wartet auf laufende Vorgänge; nach Zeitgrenze "pending"', async () => {
    const state = require('../../services/ai/agent/state');
    const sid = 'session-reset';
    const quick = state.startOp(sid);
    quick.controller.signal.addEventListener('abort', () => setTimeout(() => quick.finish(), 10));
    assert.strictEqual(await state.abortAll(sid, 1000), true);
    const stuck = state.startOp(sid);                       // reagiert nicht auf Abbruch
    assert.strictEqual(await state.abortAll(sid, 30), false);
    stuck.finish();
    await state.pending(sid);
});
