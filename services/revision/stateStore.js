// Durable state of the revision module: an append-only JSONL file that is fsynced before the caller continues.
// It is NOT the audit journal: the journal is optional and informational, this file is what makes a restart safe.
//
// Events (last event per key wins):
//   INTENT      { key, at, planId, jti }   written BEFORE the release PUT. Without a later RESOLVED it means "a write may have happened".
//   UNVERIFIED  { key, at, planId, reason } the write could not be proven (readback failed/mismatch, ambiguous PUT error, lost lock)
//   RESOLVED    { key, at, outcome }        write verified (VERIFIED) or definitely not done (NOT_WRITTEN)
//   CONSUMED    { jti, exp }                preview proof used (survives a restart when REVISION_TOKEN_SECRET is fixed)
//
// Single process only. The file is protected by an instance lock (<path>.instance): a second process on the same volume,
// a process on another host, or a cluster worker is refused instead of silently racing.

const fs = require('fs');
const os = require('os');

function pidAlive(pid) {
    try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function createFileStore(path, { now = Date.now } = {}) {
    const lockPath = path + '.instance';
    let held = false;

    function writeLock() {
        const fd = fs.openSync(lockPath, 'wx');
        fs.writeSync(fd, JSON.stringify({ pid: process.pid, host: os.hostname(), startedAt: new Date(now()).toISOString() }));
        fs.closeSync(fd);
    }
    // { ok:true } or { ok:false, code, message }
    function acquireInstanceLock() {
        if (held) return { ok: true };
        try { writeLock(); }
        catch (e) {
            if (e.code !== 'EEXIST') return { ok: false, code: 'STATE_STORE_FAILED', message: 'Instance lock failed: ' + e.message };
            let other = null;
            try { other = JSON.parse(fs.readFileSync(lockPath, 'utf8')); } catch (e2) { /* unreadable lock: treat as foreign */ }
            if (other && other.host === os.hostname() && other.pid !== process.pid && !pidAlive(other.pid)) {
                try { fs.unlinkSync(lockPath); writeLock(); }       // stale lock of a crashed process on this host
                catch (e3) { return { ok: false, code: 'INSTANCE_LOCK_HELD', message: 'Could not take over stale instance lock: ' + e3.message }; }
            } else if (!other || other.pid !== process.pid) {
                return { ok: false, code: 'INSTANCE_LOCK_HELD', message: 'Another process or host holds the revision state (' + lockPath + '); a second instance must not release' };
            }
        }
        held = true;
        process.once('exit', () => { try { fs.unlinkSync(lockPath); } catch (e) { /* already gone */ } });
        return { ok: true };
    }

    return {
        durable: true, path, acquireInstanceLock,
        append(ev) {
            const fd = fs.openSync(path, 'a');
            try { fs.writeSync(fd, JSON.stringify(Object.assign({ at: now() }, ev)) + '\n'); fs.fsyncSync(fd); }
            finally { fs.closeSync(fd); }
        },
        // -> { events, corrupt } ; corrupt = at least one unreadable line (the caller must fail closed)
        load() {
            if (!fs.existsSync(path)) return { events: [], corrupt: false };
            const events = []; let corrupt = false;
            for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
                if (!line.trim()) continue;
                try { events.push(JSON.parse(line)); } catch (e) { corrupt = true; }
            }
            return { events, corrupt };
        },
    };
}

// Not durable: only for tests and for running previews. Execute refuses to write with it.
function createMemoryStore() {
    const events = [];
    return { durable: false, acquireInstanceLock: () => ({ ok: true }), append: (ev) => { events.push(ev); }, load: () => ({ events: events.slice(), corrupt: false }) };
}

module.exports = { createFileStore, createMemoryStore };
