// Eigene Forma-Anmeldung (27.11.2026): getrennte APS-App mit Secret (FORMA_CLIENT_ID / FORMA_CLIENT_SECRET),
// unabhängig von der Fusion-Manage-Anmeldung (CLIENT_ID). Gleiche Callback-URL wie die Plattform; state 'forma:<nonce>'
// unterscheidet die beiden. Token nur in der Sitzung (req.session.forma), Secret nur in diesem Modul.
const axios  = require('axios');
const crypto = require('crypto');

const TOKEN_URL = 'https://developer.api.autodesk.com/authentication/v2/token';
let app = null;   // { id, basic, redirectUri }

function configure(clientId, clientSecret, redirectUri) {
    app = clientId && clientSecret ? { id : clientId, basic : 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'), redirectUri } : null;
}

function enabled() { return !!app; }

function isFormaState(state) { return typeof state === 'string' && state.startsWith('forma:'); }

function authorizeUrl(req, target) {
    const nonce = crypto.randomBytes(16).toString('hex');
    req.session.formaAuth = { nonce, target };
    return 'https://developer.api.autodesk.com/authentication/v2/authorize?response_type=code'
        + '&client_id=' + encodeURIComponent(app.id)
        + '&redirect_uri=' + encodeURIComponent(app.redirectUri)
        + '&scope=' + encodeURIComponent('data:read')
        + '&state=forma:' + nonce;
}

async function request(data) {
    const r = await axios.post(TOKEN_URL, new URLSearchParams(data).toString(), { timeout : 20000,
        headers : { accept : 'application/json', 'content-type' : 'application/x-www-form-urlencoded', Authorization : app.basic } });
    return r.data;
}

function store(req, d) {
    const old = req.session.forma || {};
    req.session.forma = { token : d.access_token, refresh : d.refresh_token || old.refresh, expires : Date.now() + ((Number(d.expires_in) || 3600) - 60) * 1000 };
}

// Rückkehr von Autodesk: Code gegen Token tauschen, Ziel zurückgeben
async function callback(req) {
    const pending = req.session.formaAuth;
    delete req.session.formaAuth;
    if(!app || !pending || req.query.state !== 'forma:' + pending.nonce) throw new Error('Forma-Anmeldung ungültig');
    store(req, await request({ grant_type : 'authorization_code', code : String(req.query.code || ''), redirect_uri : app.redirectUri }));
    return pending.target;
}

// 'Bearer …' für Forma-Aufrufe, bei Bedarf erneuert; null = nicht (mehr) bei Forma angemeldet
async function authorization(req) {
    const f = req.session.forma;
    if(!app || !f) return null;
    if(Date.now() < f.expires) return 'Bearer ' + f.token;
    try {
        if(!f.refresh) throw new Error('kein Refresh-Token');
        store(req, await request({ grant_type : 'refresh_token', refresh_token : f.refresh }));
        return 'Bearer ' + req.session.forma.token;
    } catch(e) {
        delete req.session.forma;
        return null;
    }
}

module.exports = { configure, enabled, isFormaState, authorizeUrl, callback, authorization };
