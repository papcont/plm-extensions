// Audit journal for revision operations: source, target, old/new status, revision, transition, result.
// In-memory ring (always) + optional JSONL file. Never stores headers, tokens or request bodies.

const fs = require('fs');

function createJournal({ path = null, max = 500, now = () => new Date().toISOString() } = {}) {
    const ring = [];
    return {
        record(entry) {
            const e = Object.assign({ at: now() }, entry);
            ring.push(e); if (ring.length > max) ring.shift();
            if (path) { try { fs.appendFileSync(path, JSON.stringify(e) + '\n'); } catch (err) { e.journalError = err.message; } }
            return e;
        },
        list(limit = 50) { return ring.slice(-limit).reverse(); },
    };
}

module.exports = { createJournal };
