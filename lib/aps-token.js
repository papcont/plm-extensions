// Kopfzeilen für den APS-Token-Endpunkt (Anmeldung, Token erneuern). Mit Client-Secret (Server-App, z. B. die ACC/Forma-App,
// environment.clientSecret bzw. CLIENT_SECRET) zusätzlich Basic-Auth; ohne Secret wie bisher reine PKCE-App.
// Das Secret bleibt in diesem Modul und landet nicht in app.locals (das sehen die Pug-Vorlagen).
let basic = null;

function configure(clientId, clientSecret) {
    basic = clientSecret ? 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64') : null;
}

function headers() {
    const h = { accept : 'application/json', 'content-type' : 'application/x-www-form-urlencoded' };
    if(basic) h.Authorization = basic;
    return h;
}

// Formulardaten: mit Secret steht die Client-ID nur im Basic-Kopf, nicht zusätzlich im Formular (sonst invalid_request)
function body(data) {
    if(basic) delete data.client_id;
    return data;
}

module.exports = { configure, headers, body };
