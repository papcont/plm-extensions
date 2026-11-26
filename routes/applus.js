// APplus export data for the Variant BOM Editor (Feige). Feige provides APplus BOM exports as files; there is
// no APplus interface. The exports live in Fusion (items flagged IS_APPLUS_BOM, file in Files, see loadFromPLM);
// exports imported locally are kept as JSON per tenant in data/<tenant>/applus/ (lib/data-store, atomic) as the fallback.
//
//   POST /applus/import  { files: [{ name, content }] }   content = the export's XML text
//   GET  /applus/summary
//   POST /applus/lookup  { articles: ['2034147', ...] }    -> existence per article
//   POST /applus/match   { lines: [{ article, qty, unit }] } -> APplus BOMs with exactly this level-1 composition
//   POST /applus/diff    { head, lines: [{ article, qty, unit, label }] } -> level-1 difference list
//   POST /applus/order-bom       { lines, head? }        -> order BOM with one check status per line (see checkOrderBom),
//                                                           the APplus BOMs worth comparing, the difference to head
//   POST /applus/order-bom/excel { title, lines, head? } -> the same as .xlsx

const express = require('express');
const router  = express.Router();
const fs      = require('fs');
const ExcelJS = require('exceljs');
const axios   = require('axios');
const applus  = require('../services/applus/applus');

// Je Mandant unter data/<tenant>/applus/boms.json, atomar geschrieben (PLAN-integration Schritt 2, PLAT-INT-003/012).
// Die alte globale Datei storage/applus/boms.json wird NICHT automatisch einem Mandanten zugeordnet: nur Hinweis,
// zuordnen per Neu-Import im jeweiligen Mandanten.
const dataStore = require('../lib/data-store');
const LEGACY    = 'storage/applus/boms.json';
let cache       = null;   // { tenant, boms, index }
let legacyNoted = false;

function load() {
    const tenant = dataStore.getTenant();
    if (cache && cache.tenant === tenant) return cache;
    const boms = dataStore.readJson('applus', 'boms.json', {}, null) || {};   // kein Legacy-Pfad: keine automatische Migration
    if (!legacyNoted && !Object.keys(boms).length && fs.existsSync(LEGACY)) {
        legacyNoted = true;
        console.log(' WARNUNG applus: alte globale Importdatei ' + LEGACY + ' gefunden; sie wird keinem Mandanten automatisch zugeordnet. Exporte im Mandanten neu importieren.');
    }
    cache = { tenant, boms, index: applus.buildIndex(boms) };
    return cache;
}

function save(boms) {
    dataStore.writeJson('applus', 'boms.json', boms);
    cache = { tenant: dataStore.getTenant(), boms, index: applus.buildIndex(boms) };
}

// The exports kept in Fusion: items flagged IS_APPLUS_BOM, listed by the picklist below, each with its export
// in Files. Read with the user's session, kept for TTL; the local import stays the fallback (no picklist, no items).
// ponytail: one server-wide cache, reloads at most every TTL. Add a refresh button if exports change more often.
const PICKLIST = 'CUSTOM_LOOKUP_APPLUS_BOMS';
const TTL      = 10 * 60 * 1000;
let plmCache   = null;   // { tenant, at, data: { boms, index } }

async function loadFromPLM(req) {
    if (plmCache && plmCache.tenant === req.app.locals.tenant && Date.now() - plmCache.at < TTL) return plmCache.data;
    const base    = 'https://' + req.app.locals.tenant + '.autodeskplm360.net';
    const headers = req.session.headers;
    const list    = await axios.get(base + '/api/v3/lookups/' + PICKLIST + '?offset=0&limit=500', { headers });
    const boms    = {};
    await Promise.all(((list.data && list.data.items) || []).map(async item => {
        const att = await axios.get(base + item.link + '/attachments?asc=name',
                                    { headers: Object.assign({}, headers, { Accept: 'application/vnd.autodesk.plm.attachments.bulk+json' }) });
        for (const a of ((att.data && att.data.attachments) || []).filter(a => /\.xls$/i.test(a.name))) {
            const xml = (await axios.get(a.url, { responseType: 'text' })).data;   // signed storage URL, no auth header
            const bom = applus.parseExport(xml, a.name);
            boms[bom.head] = { file: a.name, item: item.link, rows: bom.rows };
        }
    }));
    plmCache = { tenant: req.app.locals.tenant, at: Date.now(), data: { boms, index: applus.buildIndex(boms) } };
    return plmCache.data;
}

async function source(req) {
    try {
        const data = await loadFromPLM(req);
        if (Object.keys(data.boms).length) return data;
    } catch (e) {
        // An expired Autodesk session is no missing data: falling back to the (usually empty) local import
        // would report every BOM as "not imported". Tell the browser instead.
        if (e.response && e.response.status === 401) {
            const err = new Error('Anmeldung abgelaufen, bitte die Seite neu laden.');
            err.status = 401;
            throw err;
        }
        console.log('  applus: exports from Fusion not available, using the local import', e.message);
    }
    return load();
}

router.post('/import', function(req, res) {
    const files = (req.body && req.body.files) || [];
    if (!files.length) return res.status(400).json({ success: false, message: 'files[] required' });
    const boms = Object.assign({}, load().boms), imported = [], errors = [];
    for (const f of files) {
        try {
            const bom = applus.parseExport(f.content || '', f.name);
            boms[bom.head] = { file: f.name, importedAt: new Date().toISOString(), rows: bom.rows };
            imported.push({ head: bom.head, file: f.name, rows: bom.rows.length, level1: applus.level1(bom).length });
        } catch (e) {
            errors.push({ file: f.name, message: e.message });
        }
    }
    if (imported.length) save(boms);
    res.json({ success: errors.length === 0, data: { imported, errors } });
});

router.get('/summary', async function(req, res) {
    let data;
    try { data = await source(req); } catch (e) { return res.status(e.status || 500).json({ success: false, message: e.message }); }
    const { boms, index } = data;
    res.json({ success: true, data: {
        boms     : Object.entries(boms).map(([head, b]) => ({ head, file: b.file, item: b.item, importedAt: b.importedAt, rows: b.rows.length })),
        articles : Object.keys(index.articles).length
    }});
});

router.post('/lookup', function(req, res) {
    res.json({ success: true, data: applus.lookup(load().index, (req.body && req.body.articles) || []) });
});

router.post('/match', function(req, res) {
    res.json({ success: true, data: applus.matchBom(load().index, (req.body && req.body.lines) || []) });
});

router.post('/diff', function(req, res) {
    try {
        res.json({ success: true, data: applus.diffLevel1(load().boms, req.body.head, req.body.lines || []) });
    } catch (e) {
        res.status(404).json({ success: false, message: e.message });
    }
});

async function orderBom(req) {
    const body = req.body;
    const { boms, index } = await source(req);
    const result = applus.checkOrderBom(index, (body && body.lines) || [], !!(body && body.genTitle));
    const fm     = applus.orderLevel1(result.lines);
    const root   = result.lines.find(l => l.parent === null) || {};
    result.exports = Object.keys(boms).length;
    result.heads   = applus.rankHeads(boms, index, fm, [root.article].concat(Object.keys(root.executions || {})));
    if (body && body.head) {
        result.levels = applus.diffTree(boms, body.head, result.lines);   // all levels, root first
        result.diff   = result.levels[0].diff;                             // level 1, as before
        // APplus-Check: articles kept in mm/m/kg are raw material (Feige: the quantity is the length), not missing.
        if (body.genTitle) for (const level of result.levels) for (const d of level.diff) {
            if (d.tone === 'red' && d.unit && d.unit !== 'Stk') { d.tone = 'gray'; d.text = 'Nur in APplus: Rohmaterial (' + d.unit + ')'; }
        }
    }
    return result;
}

router.post('/order-bom', async function(req, res) {
    try {
        res.json({ success: true, data: await orderBom(req) });
    } catch (e) {
        res.status(e.status || 404).json({ success: false, message: e.message });
    }
});

const STATUS = {
    IN_APPLUS      : 'In APplus-Export vorhanden',
    BOM_MATCH      : 'Stückliste in APplus vorhanden',
    TO_CREATE      : 'In APplus anlegen',
    CHECK_MASTER   : 'Gegen Artikelstamm prüfen',
    NOT_IN_EXPORTS : 'Nicht in den Exporten',
    NO_ARTICLE     : 'Ohne Artikel'
};

const TONE = { green: 'FFD2E9B0', yellow: 'FFF7CC93', blue: 'FFCDEAF7', red: 'FFFBD4D4', gray: 'FFE6E6E6' };

router.post('/order-bom/excel', async function(req, res) {
    let result;
    try { result = await orderBom(req); } catch (e) { return res.status(e.status || 404).json({ success: false, message: e.message }); }
    const { lines, toCreate, summary, levels } = result;
    const diff = levels && levels.flatMap(level => level.diff.map(d => Object.assign({ level }, d)));
    const workbook = new ExcelJS.Workbook();
    const sheet = (name, columns, rows) => {
        const ws = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
        ws.columns = columns.map(([header, width]) => ({ header, width }));
        ws.addRows(rows);
        ws.getRow(1).font = { bold: true };
        return ws;
    };
    sheet('Stammstückliste', [['Pos.', 12], ['Artikel', 12], ['Kennung', 24], ['Benennung', 50], ['Menge', 8], ['Gesamtmenge', 13],
                                 ['Werkstoff', 20], ['Prüfung', 30], ['APplus-Stückliste', 18]],
        lines.filter(l => l.status !== 'MERGED').map(l => [l.pos, l.article, l.number, l.title, l.qty, l.totalQty, l.material,
                                                           STATUS[l.status], (l.heads || []).join(', ')]));
    if (req.body.genTitle) {   // APplus-Check: one row per article and check result, quantities summed
        const per = {};
        for (const l of lines.filter(l => l.status !== 'MERGED')) {
            const key = (l.article || l.number) + '|' + l.status;
            (per[key] = per[key] || { article: l.article, number: l.number, title: l.title, status: STATUS[l.status], qty: 0 }).qty += l.totalQty;
        }
        sheet('Je Artikel', [['Artikel', 12], ['Kennung', 24], ['Benennung', 50], ['Gesamtmenge', 13], ['Prüfung', 30]],
            Object.values(per).map(p => [p.article, p.number, p.title, p.qty, p.status]));
    }
    sheet('Anzulegen', [['Artikel', 12], ['Kennung', 24], ['Benennung', 50], ['Werkstoff', 20], ['Basis-Item', 24], ['Grund', 44]],
        toCreate.map(l => [l.article, l.number, l.title, l.material, l.base,
                           l.status === 'TO_CREATE' ? 'Neue Baugruppe, keine passende APplus-Stückliste' : 'Gewählter Artikel, gegen Artikelstamm prüfen']));
    if (diff) {
        const ws = sheet('Differenz', [['Ebene', 7], ['Baugruppe APplus', 16], ['Ergebnis', 46], ['Artikel APplus', 14], ['Benennung APplus', 40], ['Pos. APplus', 12], ['Menge APplus', 13], ['Einheit', 8],
                                       ['Ausführung', 11], ['Artikel Fusion', 14], ['Position Fusion', 50], ['Menge Fusion', 13]],
            diff.map(d => [d.level.depth + 1, d.level.head, d.text, d.article, d.name, d.pos, d.applusQty, d.unit, d.slot, d.fmArticle, d.fmLabel, d.fmQty]));
        diff.forEach((d, i) => {
            for (let c = 1; c <= ws.columnCount; c++) ws.getRow(i + 2).getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TONE[d.tone] } };
        });
    }
    sheet('Hinweise', [['Hinweis', 110]], [
        [req.body.title || ''],
        [diff ? 'Differenz über alle Ebenen gegen APplus-Stückliste ' + req.body.head + ' (' + levels.length + ' Stücklisten).' : 'Keine Differenz gewählt.'],
        ['Geprüft gegen ' + result.exports + ' APplus-Stücklisten-Exporte, nicht gegen den Artikelstamm.'],
        ['"Nicht in den Exporten" heißt nicht, dass der Artikel in APplus fehlt.'],
        [(summary.MERGED || 0) + ' Positionen mit demselben Artikel wie ihre Baugruppe sind nicht als eigene Zeile aufgeführt (Annahme, Klärung in #23488).']
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="stammstueckliste.xlsx"');
    res.send(Buffer.from(await workbook.xlsx.writeBuffer()));
});

router._store = { load, save, reset: () => { cache = null; legacyNoted = false; } };   // Test-Naht (test/applus/tenant.test.js)
module.exports = router;
