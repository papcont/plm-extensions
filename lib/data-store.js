// Interne Zustandsdateien je Tenant unter data/<tenant>/<bereich>/ (nie statisch ausgeliefert, gitignored).
// Plan docs/platform/PLAN-platform.md, Phase 0 Schritt 7b (PLAT-021, PLAT-024).
// Alle Zugriffe sind synchron: in einem Node-Prozess je Tenant ist Lesen-Ändern-Schreiben damit ohne Unterbrechung.
// ponytail: ein Prozess je Tenant (Plan §15); für mehrere Prozesse braucht es einen gemeinsamen Store.

const fs   = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'data');
let tenant = 'default';

function setTenant(name) {
    if(typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/i.test(name)) tenant = name.toLowerCase();
}

function filePath(area, name) {
    const dir = path.join(ROOT, tenant, area);
    fs.mkdirSync(dir, { recursive : true });
    return path.join(dir, name);
}

// legacy: alter Pfad (z. B. 'storage/erp/x.json') wird beim ersten Zugriff in den Tenant-Ordner verschoben
function readJson(area, name, fallback, legacy) {
    const file = filePath(area, name);
    if(!fs.existsSync(file) && legacy && fs.existsSync(legacy)) {
        try { fs.renameSync(legacy, file); } catch(error) { fs.copyFileSync(legacy, file); fs.unlinkSync(legacy); }
        console.log(' data-store: moved ' + legacy + ' -> ' + path.relative(path.resolve(ROOT, '..'), file));
    }
    if(!fs.existsSync(file)) return fallback;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch(error) { return fallback; }
}

// atomar: erst temporäre Datei, dann umbenennen
function writeJson(area, name, data) {
    const file = filePath(area, name);
    const tmp  = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
}

module.exports = { setTenant, readJson, writeJson, filePath, getTenant : () => tenant, ROOT };
