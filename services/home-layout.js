// Startseite aus Bausteinen (docs/platform/PLAN-mein-dashboard.md, Stufe 1 und 2).
// Ein Layout ist eine geordnete Liste { id, size } aus dem festen Katalog BLOCKS; size M = halbe, L = volle Breite.
// Ablage je Mandant und Nutzer: data/<tenant>/home-layouts/<Hash der Nutzer-ID>.json (keine PLM-Daten, nur Anordnung).
// Laden: eigenes Layout → Standard des Mandanten (applications.home.layout) → STANDARD.

const crypto    = require('crypto');
const dataStore = require('../lib/data-store');

const AREA = 'home-layouts';

// Erlaubte Größen je Baustein, erste = Vorgabe; S = Viertel, M = Hälfte, L = volle Breite
const BLOCKS = {
    facts   : ['L'],
    urgent  : ['M', 'L'],
    changed : ['M', 'L'],
    recent  : ['L', 'M'],
    apps    : ['L', 'M'],
    view    : ['M', 'L'],     // Stufe 3: gespeicherte Ansicht eines Arbeitsbereichs (mehrfach)
    report  : ['M', 'L'],     // Stufe 3: Bericht/Diagramm aus Fusion Manage (mehrfach)
    note    : ['M', 'L'],     // Stufe 3: eigene Notiz (mehrfach)
    kpi     : ['S', 'M']      // Stufe 3: Kennzahl = Anzahl der Einträge einer Ansicht, S = Viertelbreite (mehrfach)
};

// Bausteine mit Einstellungen, mehrfach erlaubt (eindeutig über uid); Prüfung der Einstellungen, Unbekanntes fällt weg
const text  = (v, max) => typeof v === 'string' && v.length <= max;
const numId = (v) => Number.isInteger(v) && v > 0 && v < 1e9;
const CONFIG = {
    view   : (c) => numId(c.wsId) && numId(c.viewId) && text(c.title || '', 120) ? { wsId : c.wsId, viewId : c.viewId, title : c.title || '' } : null,
    report : (c) => numId(c.reportId) && text(c.title || '', 120) ? { reportId : c.reportId, title : c.title || '' } : null,
    note   : (c) => text(c.text, 1000) && c.text.trim() ? { text : c.text } : null,
    kpi    : (c) => numId(c.wsId) && numId(c.viewId) && text(c.title || '', 120) && (c.limit === undefined || c.limit === null || (Number.isInteger(c.limit) && c.limit >= 0 && c.limit < 1e9))
                    ? Object.assign({ wsId : c.wsId, viewId : c.viewId, title : c.title || '' }, Number.isInteger(c.limit) ? { limit : c.limit } : {}) : null
};

const STANDARD = [
    { id : 'facts', size : 'L' }, { id : 'urgent', size : 'M' }, { id : 'changed', size : 'M' },
    { id : 'recent', size : 'L' }, { id : 'apps', size : 'L' }
];

class LayoutError extends Error {}

// Nur bekannte Bausteine, jeder höchstens einmal, nur erlaubte Größen; wirft bei Fehlern
function validate(blocks) {
    if(!Array.isArray(blocks) || blocks.length > 20) throw new LayoutError('Ungültiges Layout');
    const seen = new Set(), out = [];
    for(const b of blocks) {
        if(!b || typeof b !== 'object' || !Object.prototype.hasOwnProperty.call(BLOCKS, b.id)) throw new LayoutError('Unbekannter Baustein');
        const multi = Object.prototype.hasOwnProperty.call(CONFIG, b.id);
        if(multi && !(typeof b.uid === 'string' && new RegExp('^' + b.id + '-[a-z0-9]{6,16}$').test(b.uid))) throw new LayoutError('Kennung fehlt: ' + b.id);
        const key = multi ? b.uid : b.id;
        if(seen.has(key)) throw new LayoutError('Baustein doppelt: ' + key);
        const size = b.size === undefined ? BLOCKS[b.id][0] : b.size;
        if(!BLOCKS[b.id].includes(size)) throw new LayoutError('Größe nicht erlaubt: ' + b.id);
        seen.add(key);
        if(!multi) { out.push({ id : b.id, size }); continue; }
        const cfg = b.cfg && typeof b.cfg === 'object' ? CONFIG[b.id](b.cfg) : null;
        if(!cfg) throw new LayoutError('Einstellungen ungültig: ' + b.id);
        out.push({ id : b.id, uid : b.uid, size, cfg });
    }
    return out;
}

function fileName(userId) { return crypto.createHash('sha256').update(String(userId)).digest('hex').slice(0, 32) + '.json'; }

function load(userId, tenantDefault) {
    const own = dataStore.readJson(AREA, fileName(userId), null);
    if(own && Array.isArray(own.blocks)) { try { return { blocks : validate(own.blocks), source : 'user' }; } catch(e) { /* altes oder kaputtes Layout: Standard */ } }
    if(Array.isArray(tenantDefault)) { try { return { blocks : validate(tenantDefault), source : 'tenant' }; } catch(e) { /* Konfigurationsfehler: Standard */ } }
    return { blocks : STANDARD.map(b => Object.assign({}, b)), source : 'standard' };
}

function save(userId, blocks) {
    const clean = validate(blocks);
    dataStore.writeJson(AREA, fileName(userId), { blocks : clean, saved : new Date().toISOString() });
    return { blocks : clean, source : 'user' };
}

function reset(userId, tenantDefault) {
    dataStore.writeJson(AREA, fileName(userId), { blocks : null, saved : new Date().toISOString() });
    return load(userId, tenantDefault);
}

module.exports = { BLOCKS, STANDARD, validate, load, save, reset, LayoutError };
