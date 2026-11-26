// Pure planner: current Fusion Manage state + requested mode/target revision -> list of planned operations and blockers.
// "source" (Vault) and "target" (Fusion Manage) revision data stay separate: the FM release label is always an explicit
// input (targetRevision), never derived from a Vault revision here. Nothing in this file performs I/O.

const { deriveTarget, checkConnectorSync, compareHistory, compareClaims } = require('./vaultMapping');
const crypto = require('crypto');
const { MODES, checkTarget } = require('./policy');

const ID_RE = /^\d{1,12}$/;

function block(code, message) { return { code, message }; }
function transitionId(t) { return String((t && (t.__self__ || t.link || t.id)) || '').split('/').pop(); }

function findReleaseTransitions(transitions, working, policy) {
    let c = (transitions || []).filter(t => t && t.fromState && working.lifecycle && t.fromState.title === working.lifecycle);
    if (policy.releaseTransition) {
        const want = String(policy.releaseTransition);
        c = c.filter(t => transitionId(t) === want || t.name === want);
    }
    return c;
}

function plan(input) {
    const { mode, policy, wsId, dmsId, targetRevision, source = null, versions = null, transitions = [], permissions = null, content = null, vault = null, vaultFacts = null, vaultEvidence = 'NONE', vaultError = null, config = {} } = input;
    const blockers = [], warnings = [], ops = [];
    const out = { mode, wsId: String(wsId), dmsId: String(dmsId), targetRevision: targetRevision == null ? null : String(targetRevision), source, ops, blockers, warnings, dryRun: true };

    // Two clearly separated kinds of release. A claim from the client is never Vault evidence.
    out.releaseKind = vault ? 'VAULT_CONTROLLED' : 'MANUAL_FM_RELEASE';
    out.vaultEvidence = vault ? vaultEvidence : 'NONE';
    out.vaultFeedback = 'NONE';   // an item-level release does not tell Vault; the connector updates Vault lifecycle from FM change orders only (documented)
    Object.defineProperty(out, 'vaultKey', { value: null, enumerable: false, writable: true });   // binds the plan to the VERIFIED Vault data it was checked with
    if (!MODES.includes(mode)) blockers.push(block('INVALID_MODE', 'Unknown mode ' + JSON.stringify(mode)));
    if (!ID_RE.test(out.wsId) || !ID_RE.test(out.dmsId)) blockers.push(block('INVALID_ID', 'wsId and dmsId must be numeric'));
    if (blockers.length) return finish(out);

    const released = versions ? versions.released : [];
    if (versions && versions.workingCount > 1) blockers.push(block('AMBIGUOUS_WORKING', 'More than one working version found'));
    out.existing = { working: versions && versions.working ? { link: versions.working.link, lifecycle: versions.working.lifecycle } : null, released: released.map(v => v.label) };

    // Released revisions are never touched by any mode; list them so the preview shows what is protected.
    if (released.length) ops.push({ type: 'PRESERVE_RELEASED', labels: released.map(v => v.label) });

    if (mode === 'WORKING_ONLY') {
        if (out.targetRevision) warnings.push('targetRevision ignored in WORKING_ONLY');
        if (!versions) ops.push({ type: 'SYNC_WORKING', action: 'CREATE', delegated: true });
        else if (versions.working) ops.push({ type: 'SYNC_WORKING', action: 'UPDATE', delegated: true });
        else {
            // A new working version on top of a released revision: this module does not create it and no FM API for it is proven.
            ops.push({ type: 'SYNC_WORKING', action: 'NEW_VERSION_FROM_RELEASED', delegated: true, unproven: true });
            warnings.push('No working version exists; creating one from a released revision is not performed here (API unproven)');
        }
        return finish(out);
    }

    // MIRROR would have to release AND synchronize the working version. The synchronization half does not exist in this module
    // (the Vault Connector owns it), so no flag can make this mode executable: it is always BLOCK.
    if (mode === 'MIRROR_RELEASE_AND_WORKING') {
        blockers.push(block('MIRROR_NOT_IMPLEMENTED', 'MIRROR_RELEASE_AND_WORKING is not implemented: this module only releases; the working version is synchronized by the Vault Connector'));
        return finish(out);
    }

    // RELEASE_TO_TARGET: explicit target revision, policy check, state, transition, permission.
    // Vault side (optional): the FM label is derived from the Vault revision by the mapping policy, never copied.
    if (!vault && policy.requireVaultEvidenceForRelease) {
        blockers.push(block('VAULT_EVIDENCE_REQUIRED_BY_POLICY', 'This workspace is connector-managed: a release needs a verified Vault state (policy.requireVaultEvidenceForRelease); a manual FM release is not accepted'));
        return finish(out);
    }
    let vaultEff = null;
    if (vault) {
        if (vaultEvidence !== 'SERVER_VERIFIED' || !vaultFacts) {
            blockers.push(block('VAULT_EVIDENCE_REQUIRED', vaultError
                ? 'The Vault state could not be read (' + vaultError + ')'
                : 'A Vault-controlled release needs the Vault state from the server-side read-only Vault adapter; data sent by the client is not accepted as proof'));
            return finish(out);
        }
        const diff = compareClaims(vault, vaultFacts);
        if (diff.length) { blockers.push(block('CLIENT_VAULT_MISMATCH', 'Client data differs from Vault for: ' + diff.join(', '))); return finish(out); }
        vaultEff = vaultFacts;
        out.vaultKey = JSON.stringify(vaultEff, Object.keys(vaultEff).sort());
        out.vaultVerified = { masterId: vaultEff.masterId, number: vaultEff.number, revision: vaultEff.revision, lifecycleState: vaultEff.lifecycleState, itemVersion: vaultEff.itemVersion };
        const d = deriveTarget(policy, vaultEff, targetRevision);
        d.blockers.forEach(x => blockers.push(block(x.code, x.message)));
        out.flow = { mapping: d.mapping, history: compareHistory(policy, vaultEff.history, released.map(v => v.label)) };
        if (d.targetRevision) out.targetRevision = d.targetRevision;
        const older = out.flow.history.missingInFm.filter(l => l !== out.targetRevision);
        if (older.length) warnings.push('Vault revisions without an FM release: ' + older.join(', ') + '. This module cannot create historic FM revisions');
        if (blockers.length) return finish(out);
    }
    const chk = checkTarget(policy, released.map(v => v.label), out.targetRevision);
    if (!chk.ok) { blockers.push(block(chk.code, chk.message)); return finish(out); }
    if (chk.noop) { ops.push({ type: 'NOOP', reason: chk.code, label: out.targetRevision }); return finish(out); }

    if (!versions) ops.push({ type: 'SYNC_WORKING', action: 'CREATE', delegated: true });
    else if (!versions.working) blockers.push(block('NO_WORKING_VERSION', 'Release needs a working version; none exists'));
    if (versions && permissions === null) blockers.push(block('PERMISSIONS_UNKNOWN', 'Permissions could not be read'));
    else if (versions) for (const need of (config.requiredPermissions || [])) {
        if (!permissions.includes('permission.shortname.' + need)) blockers.push(block('PERMISSION_DENIED', 'Missing permission ' + need));
    }
    // What the release would freeze: a release must not publish working content that changed after the preview.
    if (versions && versions.working) {
        if (!content || content.error) blockers.push(block((content && content.error) || 'CONTENT_UNREADABLE',
            (content && content.error === 'BOM_UNREADABLE') ? 'The working BOM could not be read (set policy.includeBom=false only for workspaces without a BOM)' : 'The working content could not be read, so a change after the preview could not be detected'));
        else {
            out.content = content;
            // The connector must have brought the working item to the Vault state that is being released.
            if (vaultEff) {
                out.flow.fmFields = content.fields || {};
                checkConnectorSync(policy, vaultEff, content.fields).forEach(x => blockers.push(block(x.code, x.message)));
            }
        }
    }
    if (versions && versions.working && !blockers.length) {
        const c = findReleaseTransitions(transitions, versions.working, policy);
        if (c.length === 0) blockers.push(block('TRANSITION_NOT_FOUND', 'No lifecycle transition from state ' + JSON.stringify(versions.working.lifecycle)));
        else if (c.length > 1) blockers.push(block('TRANSITION_AMBIGUOUS', c.length + ' lifecycle transitions match; set policy.releaseTransition'));
        else if (c[0].incrementRelease !== true && c[0].incrementRelease !== false && !policy.allowUnflaggedReleaseTransition) blockers.push(block('TRANSITION_RELEASE_UNPROVEN', 'Lifecycle transition ' + JSON.stringify(c[0].name) + ' is not proven to release: the API did not report incrementRelease=true (policy.allowUnflaggedReleaseTransition is off until the real API contract is confirmed)'));
        else if (c[0].incrementRelease === false) blockers.push(block('TRANSITION_DOES_NOT_RELEASE', 'Lifecycle transition ' + JSON.stringify(c[0].name) + ' does not increment the release (incrementRelease=false)'));
        else ops.push({ type: 'RELEASE', transitionId: transitionId(c[0]), transitionName: c[0].name, incrementRelease: c[0].incrementRelease === true ? true : null, releaseProven: c[0].incrementRelease === true, fromState: c[0].fromState.title, toState: c[0].toState && c[0].toState.title, label: out.targetRevision });
    }
    return finish(out);
}

function finish(out) {
    const rel = out.ops.find(o => o.type === 'RELEASE');
    const basis = { mode: out.mode, wsId: out.wsId, dmsId: out.dmsId, label: out.targetRevision, transition: rel ? rel.transitionId : null,
        working: out.existing && out.existing.working ? out.existing.working.link : null, workingState: out.existing && out.existing.working ? out.existing.working.lifecycle : null, content: out.content ? out.content.fingerprint : null, vault: out.vaultKey, released: out.existing ? out.existing.released.slice().sort() : null };
    out.planId = crypto.createHash('sha256').update(JSON.stringify(basis)).digest('hex').slice(0, 16);
    out.status = out.blockers.length ? 'BLOCK' : (out.ops.some(o => o.type === 'RELEASE') ? 'READY' : 'NOOP_OR_DELEGATED');
    return out;
}

module.exports = { plan, transitionId, findReleaseTransitions };
