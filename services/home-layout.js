// Startseite aus Bausteinen (docs/platform/PLAN-mein-dashboard.md, Stufe 1 und 2).
// Ein Layout ist eine geordnete Liste { id, size } aus dem festen Katalog BLOCKS; size M = halbe, L = volle Breite.
// Ablage je Mandant und Nutzer: data/<tenant>/home-layouts/<Hash der Nutzer-ID>.json (keine PLM-Daten, nur Anordnung).
// Laden: eigenes Layout → Standard des Mandanten (applications.home.layout) → STANDARD.

const crypto    = require('crypto');
const dataStore = require('../lib/data-store');

const AREA = 'home-layouts';

// Erlaubte Größen je Baustein, erste = Vorgabe
const BLOCKS = {
    facts   : ['L'],
    urgent  : ['M', 'L'],
    changed : ['M', 'L'],
    recent  : ['L', 'M'],
    apps    : ['L', 'M']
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
        if(seen.has(b.id)) throw new LayoutError('Baustein doppelt: ' + b.id);
        const size = b.size === undefined ? BLOCKS[b.id][0] : b.size;
        if(!BLOCKS[b.id].includes(size)) throw new LayoutError('Größe nicht erlaubt: ' + b.id);
        seen.add(b.id);
        out.push({ id : b.id, size });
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
