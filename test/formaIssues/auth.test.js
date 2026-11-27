// Eigene Forma-Anmeldung (lib/forma-auth.js): state-Prüfung, Token in der Sitzung, Erneuern, ohne Konfiguration aus
const test   = require('node:test');
const assert = require('node:assert');
const axios  = require('axios');
const auth   = require('../../lib/forma-auth');

function withPost(fn, body) {
    const orig = axios.post, calls = [];
    axios.post = async (url, data, opt) => { calls.push({ url, data, opt }); return { data : fn(data) }; };
    return body(calls).finally(() => { axios.post = orig; });
}

test('ohne FORMA_CLIENT_ID/SECRET: aus, kein Token', async () => {
    auth.configure('', '', 'http://localhost:8080/callback');
    assert.equal(auth.enabled(), false);
    assert.equal(await auth.authorization({ session : { forma : { token : 'x', expires : Date.now() + 60000 } } }), null);
});

test('Anmeldung: nur passender state, Token mit Basic-Kopf und eigener Client-ID', async () => {
    auth.configure('FORMA_ID', 'geheim', 'http://localhost:8080/callback');
    const req = { session : {}, query : {} };
    const url = auth.authorizeUrl(req, '/forma-issues');
    assert.match(url, /client_id=FORMA_ID/);
    const state = decodeURIComponent(/state=([^&]+)/.exec(url)[1]);
    assert.ok(auth.isFormaState(state) && !auth.isFormaState('/home'));

    req.query = { state : 'forma:falsch', code : 'c' };
    await assert.rejects(auth.callback(Object.assign({}, req, { session : { formaAuth : req.session.formaAuth } })));

    req.query = { state, code : 'c' };
    await withPost(() => ({ access_token : 'A1', refresh_token : 'R1', expires_in : 3600 }), async (calls) => {
        assert.equal(await auth.callback(req), '/forma-issues');
        assert.equal(calls[0].opt.headers.Authorization, 'Basic ' + Buffer.from('FORMA_ID:geheim').toString('base64'));
        assert.match(calls[0].data, /grant_type=authorization_code/);
    });
    assert.equal(req.session.formaAuth, undefined);
    assert.equal(await auth.authorization(req), 'Bearer A1');
});

test('abgelaufen: mit Refresh-Token erneuern, sonst abgemeldet', async () => {
    auth.configure('FORMA_ID', 'geheim', 'http://localhost:8080/callback');
    const req = { session : { forma : { token : 'alt', refresh : 'R1', expires : Date.now() - 1 } } };
    await withPost(() => ({ access_token : 'A2', expires_in : 3600 }), async (calls) => {
        assert.equal(await auth.authorization(req), 'Bearer A2');
        assert.match(calls[0].data, /grant_type=refresh_token&refresh_token=R1/);
    });
    assert.equal(req.session.forma.refresh, 'R1');

    const ohne = { session : { forma : { token : 'alt', expires : Date.now() - 1 } } };
    assert.equal(await auth.authorization(ohne), null);
    assert.equal(ohne.session.forma, undefined);
});
