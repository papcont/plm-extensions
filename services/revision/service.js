// Revision service: preview (read-only) and execute (the only write: lifecycle release PUT).
//
// A write is only possible with a preview proof: preview shows the concrete plan (item, released revisions, working content,
// target revision, transition) and, if the session user may release, issues a short-lived signed proof bound to tenant, user,
// item, mode, target revision and planId. Execute needs that proof AND the same planId, re-reads the item (including its working
// content) and refuses when anything changed. Then: approver check, deployment checks, gate, lock (renewed), durable write-ahead
// intent, one PUT, readback proving that no released revision changed. A write that cannot be proven leaves the item blocked,
// also across restarts. Everything is journaled.

const { resolvePolicy } = require('./policy');
const { plan: buildPlan } = require('./planner');
const { releasedFingerprint } = require('./versions');
const { getShared } = require('./shared');

const CONFIRM = 'RELEASE_REVISION';
const NOTE_RE = /^[\w .@-]{2,64}$/;

// Cheap local hints that more than one process serves this app (cluster workers, PM2 cluster mode). The authoritative
// protection is the exclusive instance lock on the state file (stateStore.js); neither can see replicas on other volumes.
function multiProcessHint(env = process.env) {
    return require('cluster').isWorker || (env.NODE_APP_INSTANCE != null && env.NODE_APP_INSTANCE !== '0');
}

function createRevisionService({ adapter, config, journal, tenant, shared = getShared(config), vaultAdapter = null }) {
    const isApprover = (email) => !!email && (config.releaseApprovers || []).includes(email);
    const isAuditor = (email) => !!email && (config.auditReaders || []).includes(email);
    const contentOptions = (policy, vault) => ({ includeBom: policy.includeBom, bomDepth: policy.bomDepth, ignoreKeys: config.contentIgnoreKeys || [], fieldIds: vault ? policy.connector.fieldMap : null });

    async function read(req) {
        const { mode, wsId, dmsId, targetRevision, source = null, vault = null } = req;
        const policy = resolvePolicy(config.policies, tenant, wsId);
        const versions = await adapter.getVersions(wsId, dmsId);
        const release = mode !== 'WORKING_ONLY';
        const [transitions, permissions] = release && versions
            ? await Promise.all([adapter.getWorkspaceTransitions(wsId), adapter.getPermissions(wsId, dmsId)])
            : [[], null];
        // Vault side: only a server-side read-only Vault adapter counts as evidence. What the client sent is a claim to be compared.
        let vaultFacts = null, vaultEvidence = vault ? 'CLIENT_CLAIM' : 'NONE', vaultError = null;
        if (vault && release && vaultAdapter) {
            try { vaultFacts = await vaultAdapter.getItemState(vault.masterId); vaultEvidence = 'SERVER_VERIFIED'; }
            catch (e) { vaultEvidence = 'UNAVAILABLE'; vaultError = e.code || 'VAULT_UNREADABLE'; }
        }
        let content = null;
        if (release && versions && versions.working) {
            try { content = await adapter.getWorkingContent(versions.working.link, contentOptions(policy, vault)); }
            catch (e) { content = { error: e.revisionCode || 'CONTENT_UNREADABLE' }; }
        }
        const p = buildPlan({ mode, policy, wsId, dmsId, targetRevision, source, versions, transitions, permissions, content, vault, vaultFacts, vaultEvidence, vaultError, config });
        return { plan: p, versions, policy };
    }

    // Deployment conditions that make any write unsafe, independent of the item. null = fine.
    function deploymentBlocker() {
        if (config.instances == null) return { code: 'INSTANCES_NOT_DECLARED', message: 'Declare the instance count explicitly (REVISION_INSTANCES=1); there is no default' };
        if (config.instances > 1) return { code: 'MULTI_INSTANCE_UNSUPPORTED', message: 'Release is disabled while REVISION_INSTANCES > 1: locks, proofs and the unverified list are not shared between instances' };
        if (multiProcessHint()) return { code: 'MULTI_PROCESS_DETECTED', message: 'This process is a cluster worker / PM2 cluster instance; release needs a single process' };
        const s = shared.check();
        return s.ok ? null : { code: s.code, message: s.message };
    }

    // Release gate bound to one FM tenant and one Vault (closed without configuration). null = open for this deployment.
    function gateBlocker() {
        const g = config.releaseGate, same = (a, b) => !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
        if (!g || !g.tenant || !g.vaultName) return { code: 'RELEASE_GATE_CLOSED', message: 'Release gate is closed: set revision.releaseGate { tenant, vaultName } for this deployment' };
        if (!same(g.tenant, tenant)) return { code: 'RELEASE_GATE_TENANT_MISMATCH', message: 'Release gate is bound to another Fusion Manage tenant' };
        if (!same(g.vaultName, config.deploymentVault)) return { code: 'RELEASE_GATE_VAULT_MISMATCH', message: 'Release gate is bound to another Vault than this deployment (vaultName)' };
        return null;
    }

    function log(plan, status, extra) {
        const rel = plan.ops.find(o => o.type === 'RELEASE');
        return journal.record(Object.assign({
            source: plan.source, target: { system: 'FM', wsId: plan.wsId, dmsId: plan.dmsId },
            mode: plan.mode, revision: plan.targetRevision, transition: rel ? rel.transitionId : null,
            oldStatus: plan.existing && plan.existing.working ? plan.existing.working.lifecycle : null,
            planId: plan.planId, contentFingerprint: plan.content ? plan.content.fingerprint : null, result: status,
        }, extra));
    }

    // Read-only. Adds the preview proof to a READY release plan when the session user is allowed to execute it.
    async function preview(req) {
        const { plan: p, policy } = await read(req);
        // An unproven earlier release of this item is part of the picture an operator must see before releasing again.
        const open = shared.unverified.get(p.wsId + ':' + p.dmsId);
        if (open) {
            p.unverified = { reason: open.reason, since: new Date(open.at).toISOString() };
            p.warnings.push('An earlier release of this item is unverified (' + open.reason + '); a new release needs ackUnverified after checking the item');
        }
        if (p.mode === 'WORKING_ONLY') {
            p.canExecute = false;
            p.notExecutableReason = 'WORKING_ONLY performs no synchronization and no write; the working version is synced by the Vault Connector';
            return p;
        }
        const me = await adapter.getCurrentUser();
        const actor = me ? me.email : null;
        const why = p.status !== 'READY' ? 'PLAN_' + p.status
            : !isApprover(actor) ? 'NOT_AUTHORIZED'
            : !policy.releaseTransition ? 'POLICY_NOT_EXPLICIT'
            : (gateBlocker() || deploymentBlocker() || {}).code || null;
        p.canExecute = !why;
        if (why) { p.notExecutableReason = why; return p; }
        const t = shared.issue({ tenant, actor, mode: p.mode, wsId: p.wsId, dmsId: p.dmsId, rev: p.targetRevision, planId: p.planId }, config.previewTtlMs || 600000);
        p.previewToken = t.token; p.previewExpiresAt = new Date(t.claims.exp).toISOString();
        log(p, 'PREVIEW_ISSUED', { actor, jti: t.claims.jti });
        return p;
    }

    async function execute(req) {
        const { plan: p, versions, policy } = await read(req);
        let actor = null;
        // approvedBy is a free-text note from the client: recorded as "claimed", never used for authorization.
        const reject = (status, code, message) => { log(p, status, { code, message, actor, claimedApprover: req.approvedBy || null }); return { status, code, message, plan: p }; };

        if (req.confirm !== CONFIRM) return reject('REJECTED', 'APPROVAL_REQUIRED', 'confirm is required');
        if (req.approvedBy != null && !NOTE_RE.test(String(req.approvedBy))) return reject('REJECTED', 'APPROVAL_REQUIRED', 'approvedBy must be 2-64 plain characters');
        // Authorization comes from the identity FM reports for the session token, checked against the server-side allowlist.
        const me = await adapter.getCurrentUser();
        actor = me ? me.email : null;
        if (!isApprover(actor)) return reject('FORBIDDEN', 'NOT_AUTHORIZED', 'Session user is not in the release approver list');
        const gate = gateBlocker();
        if (gate) return reject('WRITE_DISABLED', gate.code, gate.message);
        const dep = deploymentBlocker();
        if (dep) return reject('BLOCK', dep.code, dep.message);

        // Outcomes that never write need no proof.
        if (p.status === 'BLOCK') return reject('BLOCK', p.blockers[0].code, p.blockers.map(b => b.message).join('; '));
        const rel = p.ops.find(o => o.type === 'RELEASE');
        if (!rel) {
            // An earlier write was unproven (failed readback, timeout, crash, lost lock) and the item now shows the target revision with all
            // previously released revisions unchanged: the earlier release is verified after the fact, no new write needed.
            const open0 = shared.unverified.get(p.wsId + ':' + p.dmsId);
            const soft = open0 && open0.info && ['READBACK_FAILED', 'PUT_AMBIGUOUS', 'INTERRUPTED', 'LOCK_LOST'].includes(open0.reason);
            if (soft && versions.releasedLabels.includes(open0.info.rev) && open0.info.before.every(b => versions.released.some(r => r.label === b[0] && r.link === b[1]))) {
                try { shared.resolve(p.wsId + ':' + p.dmsId, 'VERIFIED_LATER'); } catch (e) { return reject('BLOCK', 'STATE_STORE_FAILED', 'State could not be persisted: ' + e.message); }
                return reject('NOOP', 'EARLIER_RELEASE_VERIFIED', 'The earlier unverified release of revision ' + open0.info.rev + ' is now confirmed; no new write was made');
            }
            return reject('NOOP', 'NOTHING_TO_WRITE', p.ops.some(o => o.delegated) ? 'No release written: the working version must be synced first (delegated)' : 'No release operation planned');
        }
        if (p.mode !== 'RELEASE_TO_TARGET') return reject('BLOCK', 'MODE_NOT_EXECUTABLE', 'Only RELEASE_TO_TARGET can be executed');

        // Preview proof: no write without a prior preview of exactly this plan by exactly this user.
        if (typeof req.planId !== 'string' || typeof req.previewToken !== 'string') return reject('REJECTED', 'PREVIEW_REQUIRED', 'previewToken and planId from a prior preview are required');
        const v = shared.verify(req.previewToken);
        if (v.error) return reject('REJECTED', v.error, v.error === 'PREVIEW_EXPIRED' ? 'Preview expired; run the preview again' : 'Preview proof is not valid');
        const c = v.claims;
        if (c.tenant !== tenant || c.actor !== actor || c.mode !== p.mode || c.wsId !== p.wsId || c.dmsId !== p.dmsId || c.rev !== p.targetRevision || c.planId !== req.planId)
            return reject('REJECTED', 'PREVIEW_MISMATCH', 'Preview proof belongs to a different user, item, mode or revision');
        // planId covers the released revisions, the working version and its content (fields, BOM): any change since the preview lands here.
        if (req.planId !== p.planId) return reject('BLOCK', 'STATE_CHANGED', 'Item state or working content changed since the preview; run the preview again');

        // Only transitions named in the tenant/workspace policy may be executed; the planner's lifecycle-based guess is preview-only.
        if (!policy.releaseTransition) return reject('BLOCK', 'POLICY_NOT_EXPLICIT', 'Execute needs policy.releaseTransition for this tenant/workspace');
        if (!config.releaseWrites) return reject('WRITE_DISABLED', 'WRITE_DISABLED', 'Release writes are disabled (REVISION_RELEASE_WRITES)');

        const key = p.wsId + ':' + p.dmsId;
        // A write that could not be verified may or may not have happened (also after a restart or crash). Never repeat it blindly:
        // needs an explicit acknowledgement AND a preview that was issued after the incident (so it shows the state as it is now).
        const open = shared.unverified.get(key);
        if (open && !(req.ackUnverified === true && c.iat > open.at))
            return reject('BLOCK', 'UNVERIFIED_PENDING', 'An earlier release of this item could not be verified (' + open.reason + '); check the item, run a new preview and confirm with ackUnverified');

        const ttl = config.lockTtlMs || 120000, maxHold = config.lockMaxHoldMs || 300000;
        const lock = shared.acquire(key, ttl);
        if (!lock) return reject('BLOCK', 'CONCURRENT_UPDATE', 'Another release for this item is in progress');
        // The lock is renewed while the release runs (a slow FM must not let it expire) but never beyond maxHold.
        const started = shared.now();
        const beat = setInterval(() => { if (shared.now() - started < maxHold) shared.renew(key, lock, ttl); }, Math.max(10, Math.floor(ttl / 3)));
        if (beat.unref) beat.unref();
        const unverified = (code, message) => { shared.markUnverified(key, p.planId, code); return reject('WRITE_UNVERIFIED', code, message + ' Do not repeat blindly.'); };
        try {
            // Re-read inside the lock: a concurrent release or edit after our preview must not be written.
            const fresh = await adapter.getVersions(p.wsId, p.dmsId);
            const wl = (x) => (x && x.working ? x.working.link : null);
            if (!fresh || releasedFingerprint(fresh) !== releasedFingerprint(versions) || wl(fresh) !== wl(versions)) return reject('BLOCK', 'STATE_CHANGED', 'Item state changed while waiting for the lock');
            let again;
            try { again = await adapter.getWorkingContent(wl(fresh), contentOptions(policy, req.vault)); }
            catch (e) { return reject('BLOCK', e.revisionCode || 'CONTENT_UNREADABLE', 'Working content could not be re-read before the write'); }
            if (!p.content || again.fingerprint !== p.content.fingerprint) return reject('BLOCK', 'STATE_CHANGED', 'Working content changed after the preview; run the preview again');
            // Vault-controlled: the authenticated Vault state is read once more, inside the lock and right before the FM write.
            if (p.releaseKind === 'VAULT_CONTROLLED') {
                let vaultNow;
                try { vaultNow = await vaultAdapter.getItemState(req.vault.masterId); }
                catch (e) { return reject('BLOCK', 'VAULT_EVIDENCE_REQUIRED', 'The Vault state could not be re-read before the write (' + (e.code || 'VAULT_UNREADABLE') + ')'); }
                if (JSON.stringify(vaultNow, Object.keys(vaultNow).sort()) !== p.vaultKey) return reject('BLOCK', 'STATE_CHANGED', 'The Vault state changed after the preview; run the preview again');
            }

            // From here on the state is persisted before it matters: proof use, then the write-ahead intent (a crash is never "free").
            try { if (!shared.consume(c)) return reject('REJECTED', 'PREVIEW_USED', 'This preview proof was already used; run the preview again'); }
            catch (e) { return reject('BLOCK', 'STATE_STORE_FAILED', 'State could not be persisted: ' + e.message); }
            try { shared.intent(key, p.planId, { rev: rel.label, before: versions.released.map(x => [x.label, x.link]) }); }
            catch (e) { return reject('BLOCK', 'STATE_STORE_FAILED', 'State could not be persisted: ' + e.message); }

            const fpBefore = releasedFingerprint(versions);
            try { await adapter.putRelease(p.wsId, p.dmsId, rel.transitionId, rel.label); }
            catch (e) {
                const st = e.response && e.response.status;
                if (st >= 400 && st < 500) {   // definitive refusal: nothing was written
                    try { shared.resolve(key, 'NOT_WRITTEN'); } catch (e2) { shared.markUnverified(key, p.planId, 'STATE_NOT_PERSISTED'); }
                    return reject('WRITE_FAILED', 'WRITE_FAILED', 'HTTP ' + st);
                }
                // Timeout / network / 5xx: the release may have happened.
                return unverified('PUT_AMBIGUOUS', 'The release request failed without a definitive answer (' + (st || e.message) + ').');
            }

            // The PUT was accepted. From here every failure means "unverified", never a plain error.
            let after;
            try { after = await adapter.getVersions(p.wsId, p.dmsId); }
            catch (e) { return unverified('READBACK_FAILED', 'The release request succeeded but the readback failed (' + ((e.response && e.response.status) || e.message) + ').'); }
            const labels = after ? after.releasedLabels : [];
            const kept = versions.released.every(x => after && after.released.some(a => a.label === x.label && a.link === x.link));
            if (!labels.includes(rel.label) || !kept) {
                return unverified(labels.includes(rel.label) ? 'RELEASED_REVISION_CHANGED' : 'READBACK_MISMATCH',
                    'Readback does not confirm revision ' + rel.label + '; released before: [' + versions.releasedLabels + '], after: [' + labels + '].');
            }
            if (!shared.owns(key, lock)) return unverified('LOCK_LOST', 'The item lock expired during the release; a concurrent release cannot be excluded.');
            let warning = null;
            try { shared.resolve(key, 'VERIFIED'); } catch (e) { warning = 'State file not updated; the item stays blocked after a restart until checked'; }
            const entry = log(p, 'RELEASED', { actor, claimedApprover: req.approvedBy || null, newStatus: after.released.find(x => x.label === rel.label).lifecycle, releasedBefore: versions.releasedLabels, releasedAfter: labels, fingerprintBefore: fpBefore, warning });
            return { status: 'RELEASED', plan: p, readback: { released: labels, working: after.working ? after.working.lifecycle : null }, journal: entry, warning };
        } finally { clearInterval(beat); shared.release(key, lock); }
    }

    // Audit data: auditors see everything, approvers only their own entries, everybody else gets nothing.
    async function readJournal({ wsId, dmsId, result, limit } = {}) {
        const me = await adapter.getCurrentUser();
        const email = me ? me.email : null;
        if (!isAuditor(email) && !isApprover(email)) return { status: 'FORBIDDEN' };
        let rows = journal.list(500);
        if (!isAuditor(email)) rows = rows.filter(e => e.actor === email);
        if (wsId) rows = rows.filter(e => e.target && e.target.wsId === String(wsId));
        if (dmsId) rows = rows.filter(e => e.target && e.target.dmsId === String(dmsId));
        if (result) rows = rows.filter(e => e.result === result);
        return { status: 'OK', rows: rows.slice(0, Math.min(limit || 50, 200)), scope: isAuditor(email) ? 'ALL' : 'OWN' };
    }

    // Items whose last write is not proven (blocked until acknowledged). Same audience as the journal.
    async function readUnverified() {
        const me = await adapter.getCurrentUser();
        const email = me ? me.email : null;
        if (!isAuditor(email) && !isApprover(email)) return { status: 'FORBIDDEN' };
        return { status: 'OK', rows: [...shared.unverified].map(([key, v]) => ({ key, since: new Date(v.at).toISOString(), reason: v.reason, planId: v.planId })) };
    }

    return { preview, execute, readJournal, readUnverified, journal };
}

module.exports = { createRevisionService, CONFIRM, multiProcessHint };
