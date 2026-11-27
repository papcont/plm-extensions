// Process-wide state of the revision module: signed short-lived preview proofs (single use), per-item write locks with
// renewal, and the list of items whose last write is not proven. Proof use and the unverified list are persisted in a state
// store, so a restart (or a crash between PUT and readback) cannot turn "unknown" into "free to release again".
//
// Single-instance only. Every method must be atomic across instances before REVISION_INSTANCES > 1 may be allowed:
//   acquire/renew/release -> shared store with set-if-absent + TTL (e.g. Redis `SET key token NX PX ttl`, renew/release = compare-and-set/delete)
//                            or a DB row with a unique key and an expiry column
//   consume               -> the same set-if-absent on the jti
//   intent/unverified     -> a shared table (it must survive restarts)
//   issue/verify          -> the HMAC secret must be shared (REVISION_TOKEN_SECRET)
// docs/REVISION-REVIEW.md describes the design. Until then execute refuses to run with more than one instance.

const crypto = require('crypto');
const { createMemoryStore } = require('./stateStore');

function createShared({ secret = process.env.REVISION_TOKEN_SECRET || crypto.randomBytes(32), now = Date.now, store = createMemoryStore() } = {}) {
    const used = new Map();         // jti -> exp
    const locks = new Map();        // key -> { token, exp }
    const unverified = new Map();   // key -> { at, planId, reason, info }
    const intents = new Map();      // key -> info of the last write attempt: { rev, before:[[label, link]] }
    const sign = (p) => crypto.createHmac('sha256', secret).update(p).digest('base64url');

    // Rebuild the state from the store. Unresolved INTENT counts as unverified (the PUT may have run before the crash).
    let healthy = true, unhealthyReason = null;
    const state = new Map();
    const loaded = store.load();
    if (loaded.corrupt) { healthy = false; unhealthyReason = 'State file has unreadable lines; fix or remove it after checking the items'; }
    for (const ev of loaded.events) {
        if (ev.t === 'CONSUMED' && ev.exp > now()) used.set(ev.jti, ev.exp);
        else if (ev.key && ['INTENT', 'UNVERIFIED', 'RESOLVED'].includes(ev.t)) state.set(ev.key, ev);
    }
    for (const [key, ev] of state) {
        if (ev.t === 'INTENT') unverified.set(key, { at: ev.at, planId: ev.planId, reason: 'INTERRUPTED', info: ev.info || null });
        else if (ev.t === 'UNVERIFIED') unverified.set(key, { at: ev.at, planId: ev.planId, reason: ev.reason, info: ev.info || null });
    }
    const lock = store.acquireInstanceLock();
    if (!lock.ok) { healthy = false; unhealthyReason = lock.message; }

    return {
        now, unverified, durable: !!store.durable,
        // { ok:true } or { ok:false, message }: durable store, readable state, exclusive instance lock
        check() { return healthy ? (store.durable ? { ok: true } : { ok: false, code: 'STATE_STORE_REQUIRED', message: 'Release needs a durable state file (REVISION_STATE_PATH)' }) : { ok: false, code: 'STATE_STORE_FAILED', message: unhealthyReason }; },

        // Proof that exactly this plan was previewed by exactly this user. Not an authorization by itself.
        issue(claims, ttlMs) {
            const c = Object.assign({}, claims, { jti: crypto.randomBytes(8).toString('hex'), iat: now(), exp: now() + ttlMs });
            const p = Buffer.from(JSON.stringify(c)).toString('base64url');
            return { token: p + '.' + sign(p), claims: c };
        },
        verify(token) {
            const parts = typeof token === 'string' ? token.split('.') : [];
            if (parts.length !== 2) return { error: 'PREVIEW_INVALID' };
            const want = Buffer.from(sign(parts[0])), got = Buffer.from(parts[1]);
            if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { error: 'PREVIEW_INVALID' };
            let c; try { c = JSON.parse(Buffer.from(parts[0], 'base64url').toString()); } catch (e) { return { error: 'PREVIEW_INVALID' }; }
            if (!c || typeof c.exp !== 'number' || c.exp < now()) return { error: 'PREVIEW_EXPIRED' };
            return { claims: c };
        },
        // true only for the first caller; a proof can start one write, never two. Throws if the state cannot be persisted.
        consume(claims) {
            for (const [j, exp] of used) if (exp < now()) used.delete(j);
            if (used.has(claims.jti)) return false;
            store.append({ t: 'CONSUMED', jti: claims.jti, exp: claims.exp });
            used.set(claims.jti, claims.exp);
            return true;
        },

        // Write-ahead record: persisted BEFORE the PUT. Throws if it cannot be persisted (then no PUT happens).
        intent(key, planId, info) { store.append({ t: 'INTENT', key, planId, info }); intents.set(key, info || null); },
        markUnverified(key, planId, reason) {
            const info = intents.get(key) || null;
            unverified.set(key, { at: now(), planId, reason, info });
            try { store.append({ t: 'UNVERIFIED', key, planId, reason, info }); } catch (e) { /* the INTENT already on disk keeps the item blocked after a restart */ }
        },
        // The write is proven (VERIFIED) or definitely did not happen (NOT_WRITTEN).
        resolve(key, outcome) {
            store.append({ t: 'RESOLVED', key, outcome });
            unverified.delete(key);
        },

        acquire(key, ttlMs) {
            const l = locks.get(key);
            if (l && l.exp > now()) return null;
            const token = crypto.randomBytes(8).toString('hex');
            locks.set(key, { token, exp: now() + ttlMs });
            return token;
        },
        renew(key, token, ttlMs) { const l = locks.get(key); if (!l || l.token !== token || l.exp <= now()) return false; l.exp = now() + ttlMs; return true; },
        owns(key, token) { const l = locks.get(key); return !!l && l.token === token && l.exp > now(); },
        release(key, token) { const l = locks.get(key); if (l && l.token === token) locks.delete(key); },
    };
}

// Default instance for the running server, built lazily from the deployment config (REVISION_STATE_PATH).
let defaultShared = null;
function getShared(config) {
    if (!defaultShared) {
        const { createFileStore, createMemoryStore: mem } = require('./stateStore');
        defaultShared = createShared({ store: config && config.statePath ? createFileStore(config.statePath) : mem() });
    }
    return defaultShared;
}

module.exports = { createShared, getShared };
