// Registers and receives Autodesk Fusion Manage `workflow.transition` webhooks so a BOM
// transfer can start automatically once a Lean Change Order reaches "Approved" (workspace 1033,
// workflow 1, state 1167). The target state is reachable via three different transitions
// (1778 Perform Direct Approval, 1787 Set Complete & Release Items, 1789 Upon (final) Approval) -
// the Autodesk API scopes a webhook to one transition at a time, so all three are registered
// against the same callback; the receiver double-checks the resulting state before transferring.
// Reference: FM Postman Collection/Fusion Manage REST API.postman_collection.json,
// "Create Webhook at workflow transition" - confirmed request shape (X-Tenant header, scope URN).

const axios          = require('axios').create({ timeout: 15000 });
const crypto         = require('crypto');
const serviceAccount = require('./erpServiceAccountStore');
const registrations  = require('./erpWebhookRegistrationStore');

const WEBHOOKS_URL = 'https://developer.api.autodesk.com/webhooks/v1/systems/adsk.flc.production/events/workflow.transition/hooks';
const AUTH_URL      = 'https://developer.api.autodesk.com/authentication/v2/token';

function buildScopeUrn(tenant, workspaceId, workflowId, transitionId) {
    return 'urn:adsk.plm:tenant.workspace.workflow.transition:' + tenant.toUpperCase() + '.' + workspaceId + '.' + workflowId + '.' + transitionId;
}

// Uses the current interactive session's 3-legged token (same one every /plm/* call already
// uses) - registering a webhook is an explicit, logged-in admin action, not something the
// server does unattended at boot.
async function registerTransitionWebhooks(req, config) {

    const headers = Object.assign({}, req.session.headers, { 'X-Tenant': req.app.locals.tenant.toUpperCase() });
    const results = [];

    for (const transitionId of config.transitionIds) {

        try {

            const response = await axios.post(WEBHOOKS_URL, {
                callbackUrl : config.callbackUrl,
                scope       : { 'workflow.transition': buildScopeUrn(req.app.locals.tenant, config.workspaceId, config.workflowId, transitionId) },
                token       : getWebhookSecret()
            }, { headers: headers });

            // 201 Created returns an empty body - the new hook's id is in the Location header
            // (".../hooks/{hookId}").
            const location = response.headers && response.headers.location;
            const hookId   = location ? location.split('/').pop() : null;

            results.push({ transitionId: transitionId, success: true, hookId: hookId });

        } catch (error) {
            results.push({ transitionId: transitionId, success: false, error: (error.response && error.response.data) || error.message });
        }

    }

    return results;
}

async function unregisterWebhook(req, hookId) {
    const headers = Object.assign({}, req.session.headers, { 'X-Tenant': req.app.locals.tenant.toUpperCase() });
    await axios.delete(WEBHOOKS_URL + '/' + hookId, { headers: headers });
}

// No interactive user is logged in when Autodesk calls the webhook back. 2-legged
// client-credentials + X-user-id impersonation needs a tenant-admin-side mapping that isn't set
// up here (confirmed: fails with "Mapped user is either not present or not valid" regardless of
// target user) - so instead this refreshes the designated service account's own 3-legged
// session (erpServiceAccountEmail in environment.js), the same grant every normal login uses
// minus the interactive step. That account just needs to have logged into the app once - see
// routes/landing.js, which captures the refresh token automatically on every login.
// Ein Austausch des rotierenden Refresh-Tokens zur Zeit (PLAT-REV-016): gleichzeitige Transfers warten auf denselben
// Austausch und nutzen das Access-Token, solange es gilt. Gespeichert wird nur nach erfolgreichem Austausch.
let serviceToken  = null;   // { email, authorization, until }
let serviceExchange = null; // laufender Austausch (Promise)

async function getServiceHeaders(req) {

    const email = req.app.locals.erpServiceAccountEmail;
    if (!email) throw new Error('applications.erp erpServiceAccountEmail is not configured in environment.js');

    if (!(serviceToken && serviceToken.email === email && serviceToken.until > Date.now() + 60000)) {
        if (!serviceExchange) {
            serviceExchange = (async function() {
                const refreshToken = serviceAccount.getRefreshToken(email);
                if (!refreshToken) throw new Error('No refresh token on file for ' + email + ' - that account needs to log into the app at least once');
                const response = await axios.post(AUTH_URL,
                    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: req.app.locals.clientId }),
                    { headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' } }
                );
                // Refresh tokens rotate on use - the one just spent is now invalid, so the new one must be saved immediately.
                serviceAccount.saveRefreshToken(email, response.data.refresh_token, email);
                serviceToken = { email, authorization: 'Bearer ' + response.data.access_token, until: Date.now() + (Number(response.data.expires_in) || 3000) * 1000 };
            })().finally(function() { serviceExchange = null; });
        }
        await serviceExchange;
    }

    return {
        'Content-Type' : 'application/json',
        Accept         : 'application/json',
        'X-Tenant'     : req.app.locals.tenant,
        Authorization  : serviceToken.authorization
    };
}

// rawBody must be the exact bytes Autodesk sent (see app.js's bodyParser verify callback) -
// hashing the re-serialized JSON object would not match. No secret configured = reject, not
// skip: an inbound endpoint that can trigger a real ERP transfer must not be optionally secured.
function verifySignature(secret, rawBody, signatureHeader) {

    if (!secret || !signatureHeader || !rawBody) return false;

    const expected = 'sha1hash=' + crypto.createHmac('sha1', secret).update(rawBody).digest('hex');
    const expectedBuf = Buffer.from(expected);
    const actualBuf    = Buffer.from(signatureHeader);

    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

// Called once at server startup (see app.js) so a changed tunnel URL (Cloudflare Quick Tunnel,
// or any other reverse proxy) doesn't require a manual POST /erp/webhooks/register every time -
// uses the service account's own refresh token (getServiceHeaders) instead of an interactive
// req.session, since there is no logged-in admin at boot. No-ops quietly if the feature isn't
// configured or the service account hasn't logged in yet (same as any other unattended path here).
// Fingerabdruck der gewünschten Registrierung: jede Abweichung (auch andere Transition-IDs gleicher Anzahl) -> neu registrieren (PLAT-031)
function fingerprint(app, config) {
    return JSON.stringify([String(app.locals.tenant).toLowerCase(), config.workspaceId, config.workflowId,
        (config.transitionIds || []).map(String).sort(), config.callbackUrl]);
}

async function hookExists(fakeReq, hookId) {
    const headers = Object.assign({}, fakeReq.session.headers, { 'X-Tenant': fakeReq.app.locals.tenant.toUpperCase() });
    try { await axios.get(WEBHOOKS_URL + '/' + hookId, { headers: headers }); return true; }
    catch (error) { if (error.response && error.response.status === 404) return false; throw error; }
}

// Ausstehende Abmeldungen abarbeiten (beim Start und nach Login des Dienstkontos). Ohne Dienstkonto-Token bleiben sie
// „ausstehend“ und werden als Warnung gemeldet; „erledigt“ erst, wenn alle bekannten Hooks weg sind (PLAT-032).
// Automatischer Abgleich mit Autodesk (Registrieren, Ersetzen, Abmelden) nur mit ausdrücklichem Schalter je Installation
// (PLAN-integration Schritt 0, PLAT-INT-007/008/013). Aus = keine Anfrage an Autodesk und keine Änderung am gespeicherten Zustand.
function autoRegisterEnabled() { return process.env.ERP_WEBHOOK_AUTOREGISTER === 'true'; }

// opts.force: ausdrücklich ausgelöste Admin-Aktion (POST /erp/webhooks/cleanup), gilt auch ohne Schalter
async function runCleanup(app, opts) {
    const pending = registrations.getCleanup();
    if (!pending.length) return { done: true, pending: 0 };
    if (!autoRegisterEnabled() && !(opts && opts.force)) {
        console.log(' ERP: ' + pending.length + ' Webhook-Abmeldung(en) vorgemerkt, automatisches Aufräumen aus (ERP_WEBHOOK_AUTOREGISTER) - nur per Admin-Aktion');
        return { done: false, pending: pending.length, skipped: true };
    }
    let headers;
    try { headers = await getServiceHeaders({ app: app }); }
    catch (error) {
        console.log(' WARNUNG ERP: ' + pending.length + ' Webhook-Abmeldung(en) ausstehend, kein Dienstkonto-Token (' + error.message + ')');
        return { done: false, pending: pending.length };
    }
    const fakeReq = { app: app, session: { headers: headers } };
    const left = [];
    for (const entry of pending) {
        try { await unregisterWebhook(fakeReq, entry.hookId); }
        catch (error) {
            if (error.response && error.response.status === 404) continue;   // schon weg
            left.push(Object.assign({}, entry, { attempts: (entry.attempts || 0) + 1, lastError: String(error.message || error) }));
        }
    }
    registrations.setCleanup(left);
    if (left.length) console.log(' WARNUNG ERP: ' + left.length + ' Webhook-Abmeldung(en) weiterhin ausstehend');
    else console.log(' ERP: alle ausstehenden Webhook-Abmeldungen erledigt');
    return { done: left.length === 0, pending: left.length };
}

// Beim Serverstart (app.js): Registrierung mit der Konfiguration abgleichen. enabled=false (Modul integration aus oder
// kein Secret) -> vorhandene Hooks abmelden. Sonst bei jeder Abweichung oder fehlendem Hook alt abmelden, neu registrieren.
async function ensureWebhooksRegistered(app, enabled) {

    if (!autoRegisterEnabled()) {
        console.log(' ERP: Webhook-Abgleich beim Start aus (ERP_WEBHOOK_AUTOREGISTER nicht "true") - keine Anfrage an Autodesk');
        return { skipped: true };
    }

    const config = app.locals.applications.erp && app.locals.applications.erp.leanChangeOrderWebhook;
    const stored = registrations.get();
    const configured = config && Array.isArray(config.transitionIds) && config.transitionIds.length > 0 && config.callbackUrl;
    const active = enabled !== false && configured && !!getWebhookSecret();

    if (!active) {
        if (!getWebhookSecret() && configured) console.log(' ERP: LEAN_CO_WEBHOOK_SECRET not set - Lean Change Order webhooks are not registered');
        if (stored && stored.registrations.length) {
            registrations.addCleanup(stored.registrations.map(function(r) { return r.hookId; }), enabled === false ? 'module disabled' : 'not configured');
            registrations.clear();
        }
        return runCleanup(app);
    }

    let headers;
    try { headers = await getServiceHeaders({ app: app }); }
    catch (error) { console.log(' ERP: webhook check skipped - ' + error.message); return; }
    const fakeReq = { app: app, session: { headers: headers } };

    const want = fingerprint(app, config);
    if (stored && stored.fingerprint === want && stored.registrations.length === config.transitionIds.length) {
        let allThere = true;
        for (const r of stored.registrations) { if (!(await hookExists(fakeReq, r.hookId))) { allThere = false; break; } }
        if (allThere) { console.log(' ERP: Lean Change Order webhooks up to date for ' + config.callbackUrl); return runCleanup(app); }
    }

    if (stored && stored.registrations.length) registrations.addCleanup(stored.registrations.map(function(r) { return r.hookId; }), 'replaced');
    await runCleanup(app);

    const results    = await registerTransitionWebhooks(fakeReq, config);
    const successful = results.filter(function(r) { return r.success; });
    const failed     = results.filter(function(r) { return !r.success; });

    registrations.save(want, config.callbackUrl, successful.map(function(r) { return { transitionId: r.transitionId, hookId: r.hookId }; }));

    if (failed.length > 0) console.log(' ERP: some Lean Change Order webhook registrations failed - ' + JSON.stringify(failed));
    console.log(' ERP: Lean Change Order webhooks registered for ' + config.callbackUrl + ' (' + successful.length + '/' + config.transitionIds.length + ')');

}

// Das gemeinsame Webhook-Secret kommt nur aus der Umgebung, nie aus versionierten Settings (Plan Phase 0, PLAT-005/019).
// Leer = keine Registrierung und jeder eingehende Webhook wird abgelehnt (verifySignature prüft !secret).
function getWebhookSecret() {
    return typeof process.env.LEAN_CO_WEBHOOK_SECRET === 'string' ? process.env.LEAN_CO_WEBHOOK_SECRET : '';
}

module.exports = { registerTransitionWebhooks, unregisterWebhook, getServiceHeaders, verifySignature, ensureWebhooksRegistered, getWebhookSecret, fingerprint, runCleanup, autoRegisterEnabled };
module.exports._http = axios;   // Test-Naht (test/platform/erp-state.test.js)
module.exports._resetServiceToken = function() { serviceToken = null; serviceExchange = null; };
