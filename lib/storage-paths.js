// Sichere Pfade unter storage/ (Plan docs/platform/PLAN-platform.md, Phase 0 Schritt 5).
// Jeder Pfad, der aus einer Anfrage kommt, muss nach dem Auflösen innerhalb seines Basisordners liegen.

const path   = require('path');
const crypto = require('crypto');

const STORAGE_ROOT = path.resolve(__dirname, '..', 'storage');
const EXPORT_DIRS  = ['excel-export', 'zip-export'];

class StoragePathError extends Error {}

// base und rel -> absoluter Pfad innerhalb von base, sonst StoragePathError
function resolveInside(base, rel) {
    if(typeof rel !== 'string' || /[\x00-\x1f\x7f]/.test(rel)) throw new StoragePathError('invalid path');
    const root = path.resolve(base);
    const full = path.resolve(root, rel);
    if(full !== root && !full.startsWith(root + path.sep)) throw new StoragePathError('path outside storage');
    return full;
}

// Relativer Pfad unter storage/ aus Anfrage -> sicherer Pfad im Format 'storage/...' (wie bisher von den Routen genutzt)
function storagePath(rel) {
    const full = resolveInside(STORAGE_ROOT, rel || '');
    return path.relative(path.resolve(STORAGE_ROOT, '..'), full).split(path.sep).join('/');
}

// Dateiname ohne Verzeichnisanteile
function safeFileName(name, fallback) {
    let base = (typeof name === 'string') ? path.basename(name.replace(/\\/g, '/')) : '';
    base = base.replace(/[\x00-\x1f\x7f]/g, '').trim();
    if(!base || base === '.' || base === '..') return fallback;
    return base;
}

// Unterordner je Session, damit Exporte nur der eigenen Session gehören
function sessionDir(req) {
    return crypto.createHash('sha256').update(String(req.sessionID)).digest('hex').slice(0, 24);
}

// 'storage/<exportDir>/<sessionDir>'
function exportPath(req, exportDir) {
    if(!EXPORT_DIRS.includes(exportDir)) throw new StoragePathError('unknown export dir');
    return 'storage/' + exportDir + '/' + sessionDir(req);
}

// Middleware für /storage: Exporte nur an die Session ausliefern, die sie erzeugt hat
function exportOwnerOnly(req, res, next) {
    const parts = req.path.split('/').filter(Boolean);
    if(parts.length && EXPORT_DIRS.includes(parts[0]) && parts[1] !== sessionDir(req)) return res.status(404).send('Not found');
    next();
}

module.exports = { STORAGE_ROOT, EXPORT_DIRS, StoragePathError, resolveInside, storagePath, safeFileName, sessionDir, exportPath, exportOwnerOnly };
