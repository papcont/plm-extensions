require('./lib/console-buffer').start();

const crypto = require('crypto');

// console.log(error) of an axios error prints the request incl. the user's bearer token (server log, console buffer):
// axios errors print status, method, URL and message only
const util = require('util');
require('axios').interceptors.response.use(undefined, function(error) {
    let config = error.config || {};
    error[util.inspect.custom] = () => 'AxiosError ' + ((error.response && error.response.status) || error.code || '') + ' ' + String(config.method || '').toUpperCase() + ' ' + (config.url || '') + ': ' + error.message;
    return Promise.reject(error);
});

let pathEnvironment = './environment.js';
if (!require('fs').existsSync(pathEnvironment) && process.env.NODE_ENV === 'production') {
    pathEnvironment = './environments/template.js';
}
if (process.argv.length > 2) {
    let fileEnvironment = process.argv[2];
    if(!fileEnvironment.endsWith('.js')) fileEnvironment += '.js';
    pathEnvironment = './environments/' + fileEnvironment;
}

const fs = require('fs');

if ((process.argv.length > 2) && (!fs.existsSync(pathEnvironment))) {

    console.log();
    console.log('  ERROR ! File ' + process.argv[2] + '.js could not be found in folder environments');
    console.log('        ! With the release of December 2025, the former settings file got split in 2 separate files.');
    console.log('        ! While settings.js remains for app configuration, connection settings now are managed in environment.js.');
    console.log('        ! This allows for updates of settings.js from github without overwriting your connection settings.');
    console.log('           ');
    console.log('        ! You can still use one UX server with multiple tenants: Create multiple environment ');
    console.log('        ! files in folder /environments and pass the file to use at server startup.');
    console.log('        ! For example, in order to launch the server with file /environments/adsktenant.js,');
    console.log('        ! you have to start the server with the following command:');
    console.log('        ! npm start adsktenant');
    console.log('        ');
    console.log('  To start your server, create file /environments/' + process.argv[2] + '.js as copy of file environment.js');
    console.log();
    console.log();
  
} else {

    const express     = require('express');
    const session     = require('express-session');
    const path        = require('path');
    const favicon     = require('serve-favicon');
    const morgan      = require('morgan');
    const bodyParser  = require('body-parser');
    const storage     = require('./routes/storage');
    const landing     = require('./routes/landing');
    const plm         = require('./routes/plm');
    const vault       = require('./routes/pdm');
    const aps         = require('./routes/aps');
    const services    = require('./routes/services');
    const erp         = require('./routes/erp');
    const iot         = require('./routes/iot');
    const sourcing    = require('./routes/sourcing');
    const applus      = require('./routes/applus');
    const revision    = require('./routes/revision');
    const { fchmodSync } = require('fs');
    const environment = require(pathEnvironment);
    const app         = express();
    // Google Cloud Run / App Engine: TLS endet beim Google-Proxy; ohne trust proxy wäre req.secure falsch
    // (Session-Cookie ohne Secure, Harmonia lehnt die Schlüsseleingabe ab). Lokal nicht, sonst ließe sich X-Forwarded-Proto fälschen.
    if(process.env.K_SERVICE || process.env.GAE_SERVICE) app.set('trust proxy', 1);


    // READ CONFIGURATION SETTINGS
    app.locals.clientId          = process.env.CLIENT_ID           || environment.clientId;
    require('./lib/aps-token').configure(app.locals.clientId, process.env.CLIENT_SECRET || environment.clientSecret);   // optional: Server-App mit Secret
    app.locals.redirectUri       = process.env.REDIRECT_URI        || environment.redirectUri;
    // Forma: eigene APS-App, getrennt von der Fusion-Manage-Anmeldung (lib/forma-auth.js); ohne Angaben keine Forma-Live-Daten
    require('./lib/forma-auth').configure(process.env.FORMA_CLIENT_ID || environment.formaClientId, process.env.FORMA_CLIENT_SECRET || environment.formaClientSecret, app.locals.redirectUri);
    app.locals.tenant            = process.env.TENANT              || environment.tenant;
    app.locals.environment       = pathEnvironment;
    app.locals.settings          = process.env.SETTINGS            || environment.settings;
    app.locals.defaultTheme      = process.env.DEFAULT_THEME       || environment.defaultTheme      || 'dark';
    app.locals.enableCache       = process.env.ENABLE_CACHE        || environment.enableCache       || true;
    app.locals.debugMode         = process.env.DEBUG_MODE          || environment.debugMode         || false;
    app.locals.fusionConnected   = process.env.FUSION_CONNECTED    || environment.fusionConnected   || false;
    app.locals.adminClientId     = process.env.ADMIN_CLIENT_ID     || environment.adminClientId     || '' ;
    app.locals.adminClientSecret = process.env.ADMIN_CLIENT_SECRET || environment.adminClientSecret || '';
    app.locals.ssaAccountId      = process.env.SSA_ACCOUNT_ID      || environment.ssaAccountId      || '';
    app.locals.ssaKeyId          = process.env.SSA_KEY_ID          || environment.ssaKeyId          || '';
    app.locals.ssaPrivateKey     = process.env.SSA_PRIVATE_KEY     || environment.ssaPrivateKey     || '';
    app.locals.vaultGateway      = process.env.VAULT_GATEWAY       || environment.vaultGateway      || '';
    app.locals.vaultName         = process.env.VAULT_NAME          || environment.vaultName         || '';
    app.locals.dolibarr          = {
        apiUrl : process.env.DOLIBARR_API_URL || environment.dolibarrApiUrl || '',
        apiKey : process.env.DOLIBARR_API_KEY || environment.dolibarrApiKey || ''
    };
    // AI key: a real ANTHROPIC_API_KEY env var (e.g. Google hosting) wins over environment.anthropicApiKey
    if(!process.env.ANTHROPIC_API_KEY && environment.anthropicApiKey) process.env.ANTHROPIC_API_KEY = environment.anthropicApiKey;
    app.locals.erpServiceAccountEmail = process.env.ERP_SERVICE_ACCOUNT_EMAIL || environment.erpServiceAccountEmail || '';
    app.locals.vaultViewer       = process.env.VAULT_VIEWER        || environment.vaultViewer       || false;   // Upstream 11/2026: Viewer aus Vault (Standard aus)
    app.locals.tenantLink        = 'https://' + app.locals.tenant + '.autodeskplm360.net';
    app.locals.protocol          = process.env.PROTOCOL || app.locals.redirectUri.split('://')[0];
    app.locals.port              = process.env.PORT;
    app.locals.host              = process.env.HOST || environment.host; // undefined = all interfaces (cloud default)
    app.locals.hubId             = '';

    if(typeof app.locals.enableCache     === 'string') app.locals.enableCache     = (app.locals.enableCache.toLowerCase()     === 'true');
    if(typeof app.locals.debugMode       === 'string') app.locals.debugMode       = (app.locals.debugMode.toLowerCase()       === 'true');
    if(typeof app.locals.fusionConnected === 'string') app.locals.fusionConnected = (app.locals.fusionConnected.toLowerCase() === 'true');
    if(typeof app.locals.vaultViewer     === 'string') app.locals.vaultViewer     = (app.locals.vaultViewer.toLowerCase()     === 'true');
    
    if(app.locals.vaultGateway !== '') {
        if(app.locals.vaultGateway.indexOf('http') < 0) {
            app.locals.vaultGateway = 'https://' + app.locals.vaultGateway + '.vg.autodesk.com';
        }
    }

    if(typeof app.locals.port === 'undefined') {
        let redirectSplit = app.locals.redirectUri .split(':');
        if(redirectSplit.length > 2) {
            app.locals.port = redirectSplit[2].split('/')[0];
        }
    } 

    let settings = require('./settings.js');
    let custom   = require('./settings/' + app.locals.settings);   // SETTINGS aus der Umgebung gilt (Google-Hosting); upstream las nur die Datei

    mergeSettings(settings, custom);

    // Modulfreigabe (Plan §6): aus exports.modules der Kunden-Settings; unbekanntes Modul -> Startfehler (fail-closed)
    const platform = require('./lib/modules').resolve(require('./settings/catalog'), custom.modules, settings.server.servicesEnabled, { devMode : !!(environment.devMode || custom.devMode) });
    app.locals.platform = platform;
    // Firmen-CI je Deployment: environment.ci = '<name>' lädt public/stylesheets/ci/<name>.css nach custom.css.
    // Ohne Angabe bekommen alle Contelos-Mandanten (Name beginnt mit "contelos") die Contelos-CI.
    let ci = String(environment.ci !== undefined ? environment.ci : (/^contelos/i.test(app.locals.tenant || '') ? 'contelos' : ''));
    app.locals.ci = (/^[a-z0-9-]+$/.test(ci) && fs.existsSync(path.join(__dirname, 'public', 'stylesheets', 'ci', ci + '.css'))) ? ci : '';
    // Shell (public/javascripts/framework/shell.js): freigegebene Kontext-Apps mit den Workspace-IDs ihrer Rollen
    app.locals.shell = {
        home : platform.isAppEnabled('apps/home'),
        modules : platform.compat ? null : platform.modules,
        start : (settings.common.startActions || [])
            .filter(function(a) { return platform.isModuleEnabled(a.module); })
            .map(function(a) { const ids = settings.common.workspaceIds || {}; return { id : a.id, kind : a.kind || 'create', title : a.title, field : (a.link && a.link.field) || a.field, imageFields : a.imageFields || [], toWsId : Number(ids[a.to]), wsIds : a.from.map(function(r) { return Number(ids[r]); }).filter(Boolean) }; })
            .filter(function(a) { return a.toWsId; }),
        apps : require('./settings/catalog').apps
            .filter(function(a) { return a.context && a.context.roles.length && platform.enabledApps.has(a.id) && !a.coveredByHome; })
            .map(function(a) { return { route : a.route, title : a.title, tabs : a.context.tabs || [], assembly : a.context.assembly === true, wsIds : a.context.roles.map(function(r) { return Number((settings.common.workspaceIds || {})[r]); }).filter(Boolean) }; })
    };
    console.log(' Platform: ' + (platform.compat ? 'Kompatibilitätsmodus (keine exports.modules)' : 'Module ' + platform.modules.join(', ')) + ' - ' + platform.enabledApps.size + ' Apps frei');

    removeDisabledServicesFromMenu(settings.menu, settings.server, platform);

    settings.chrome.workspaces = settings.common.workspaceIds;
    
    const sessionStore = new session.MemoryStore();

    app.locals.debugMode    = environment.debugMode;
    app.locals.common       = settings.common;
    app.locals.applications = settings.applications;
    app.locals.menu         = settings.menu;
    app.locals.server       = settings.server;
    app.locals.chrome       = settings.chrome;
    app.locals.colors       = settings.colors;
    app.locals.sessionStore = sessionStore;

    // Anthropic-Key aus Umgebung oder keys/ (nur Quelle wird gemeldet, nie der Wert)
    let keySource = require('./lib/load-keys').loadAnthropicKey();
    // PLM-Assistent (/agent, Modul assistant): Einstellungen aus environment.agent, ohne Key bleibt er aus
    app.locals.agent = Object.assign({ enabled : false, model : 'claude-opus-5-5', effort : 'medium', effortDeep : 'high', maxTurns : 8,
                                       maxQuestionsPerHour : 30, maxConcurrent : 4, maxQuestionsPerDay : 500 }, environment.agent || {});
    // Ohne Server-Schlüssel bleibt Harmonia an, wenn Nutzer eigene Schlüssel hinterlegen (routes/agent.js /key)
    app.locals.agent.serverKey = !!keySource;
    if(!platform.isModuleEnabled('assistant')) app.locals.agent.enabled = false;
    // Harmonia-Arbeitsbereich (harmonia/): Prompt, Skills, Wissen; ein fehlerhafter Skill bricht den Start ab
    if(platform.isModuleEnabled('assistant')) {
        const harmonia = require('./services/ai/agent/skills').init({
            tenant       : app.locals.tenant,
            knownTools   : require('./services/ai/agent/tools').TOOLS.map(function(t) { return t.name; }),
            knownModules : require('./settings/catalog').modules.concat(['core'])
        });
        console.log(' Harmonia: ' + harmonia.skills + ' Skills, Wissen ' + harmonia.knowledge + ' Zeichen');
    }
    console.log(' AI: Anthropic key ' + (keySource ? 'loaded from ' + keySource : 'not configured'));

    // Interne Zustandsdateien je Tenant unter data/<tenant>/ (Plan Phase 0 Schritt 7b); alte storage/erp-Dateien
    // werden beim ersten Zugriff übernommen, fremde Refresh-Tokens entfernt (PLAT-023).
    require('./lib/data-store').setTenant(app.locals.tenant);
    let prunedTokens = require('./services/erpServiceAccountStore').prune(app.locals.erpServiceAccountEmail);
    if(prunedTokens) console.log(' ERP: ' + prunedTokens + ' fremde Refresh-Token(s) aus der Token-Datei entfernt');

    // IoT: fold per-deployment settings (admin creds, tenant link, `exports.iot` block) into the IoT
    // config singleton, then start the optional unattended server ticker (off unless serverTickMs set).
    require('./services/iot/config').applyDeployment(environment);
    // Sourcing: fold the optional `exports.sourcing` block (RFQ write gate, AI gate) into its config singleton.
    require('./services/sourcing/config').applyDeployment(environment);
    // Revision-Policy (plmdev, PLAN-integration Schritt 4): Freigabe-Sperre und Policies je Mandant (`exports.revision`, optional)
    require('./services/revision/config').applyDeployment(environment);
    // Hintergrundprozesse nur bei gebuchtem Modul (Plan §6, PLAT-015)
    if(platform.isModuleEnabled('iot')) require('./services/iot/service').startServerTicker();
    // Optional TTN MQTT ingestion (pull): local client subscribes to The Things Stack and pumps real
    // sensor uplinks into the bridge. No public URL. Gated off unless environment.iot.ttnMqtt.enabled.
    if(platform.isModuleEnabled('iot')) require('./services/iot/ttnMqtt').start(
        require('./services/iot/config'),
        function(evt) { return require('./services/iot/service').getShared().ingestUplink(evt); });

    // Re-registers the Lean Change Order webhooks if the configured callbackUrl changed since
    // last run (e.g. tunnel restarted) - never blocks server startup, just logs on failure.
    require('./services/erpWebhookManager').ensureWebhooksRegistered(app, platform.isModuleEnabled('integration'))
        .catch(function(error) { console.log(' ERP: webhook auto-registration failed - ' + error.message); });
    if(platform.isModuleEnabled('integration')) {
        const replay = require('./services/erpWebhookReplay');
        for(const urn of replay.abandoned()) console.log(' WARNUNG ERP: Webhook-Verarbeitung abgebrochen (Absturz?), wird erneut versucht: ' + urn);
        for(const urn of replay.exhausted()) console.log(' WARNUNG ERP: Webhook-Transfer nach allen Versuchen fehlgeschlagen, bitte prüfen: ' + urn);
        // Warteschlange fehlgeschlagener Ereignisse (REV-PLAT-007): alle 5 Minuten fällige Wiederholungen verarbeiten
        setInterval(function() { require('./routes/erp').retryFailedEvents(app).catch(function(e) { console.log(' ERP: Wiederholung fehlgeschlagen - ' + e.message); }); }, 5 * 60 * 1000).unref();
    }

    // storage/zip-export and storage/excel-export are never cleared on write - sweep files older
    // than 48h on startup and every 6h after.
    require('./services/storageCleanup').startExportCleanup();


    // VIEW ENGINE SETUP
    app.set('views', path.join(__dirname, 'views'));
    app.set('view engine', 'pug');


    // FAVICON & OTHERS
    app.use(favicon(path.join(__dirname, 'public', 'favicon.ico')));
    app.use(morgan('dev'));
    app.use(session({
        // Browser trennen Cookies nicht nach Port: ein Name je Port, sonst überschreiben sich parallele Server auf localhost (8080/8081) die Sitzung samt PKCE-Verifier
        name: 'connect.sid.' + (new URL(app.locals.redirectUri).port || 'default'),
        secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
        proxy: true,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        store: sessionStore,
        cookie: {
            httpOnly : true,
            sameSite : 'lax',
            secure   : 'auto',          // Secure flag only when the request arrived via HTTPS (also behind a proxy, see proxy: true)
            maxAge   : 90 * 60 * 1000   // 90 minutes, renewed with every request
        }
    }));
    // Maschinen-Eingänge VOR dem globalen 50-MB-Parser: erst Secret/Signatur und Größe prüfen, dann begrenzt parsen
    // (Plan Phase 0 Schritt 7, PLAT-026). Sie setzen req.machineAuthenticated für CSRF und Session-Pflicht.
    const guards = require('./lib/platform-guards');
    app.use('/iot/uplink', guards.iotIngress);
    app.use('/erp/webhooks/lean-change-order', guards.erpIngress);

    app.use('/agent', require('./lib/modules').requireModule('assistant'), guards.csrfProtection, require('./routes/agent'));   // eigener 32-kB-Parser, daher vor dem globalen
    app.use('/shell', guards.csrfProtection, require('./routes/shell'));   // Anlage-Endpunkt, eigener 64-kB-Parser (Plan Harmonia §5.4)
    require('./services/ai/agent/actions').startCleanup();
    if(require('./services/release').config(app)) { require('./services/release').serverLock(); require('./services/release').startCleanup(); }   // Freigabe: genau ein Prozess je Mandant
    require('./services/ai/agent/files').startCleanup();
    app.use(bodyParser.json({limit: "50mb"}));
    app.use(bodyParser.urlencoded({limit: "50mb", extended: true, parameterLimit:50000}));
    app.use(guards.csrfProtection);   // Herkunftsprüfung für Nicht-GET, Ajax-Pflicht für verändernde GETs (Schritt 6)
    

    // MAINTENANCE MODE
    // Set by /monitoring/api/deploy/update while it pulls the latest code and
    // relaunches the server. Blocks every request (assets included) with a
    // self-contained holding page until the new process comes back online.
    app.locals.maintenance = { active : false, startedAt : null, etaMinutes : 10 };
    app.use(function(req, res, next) {

        if(!app.locals.maintenance.active) return next();

        res.status(503);
        res.set('Retry-After', '60');
        res.render('framework/maintenance', {
            startedAt  : app.locals.maintenance.startedAt,
            etaMinutes : app.locals.maintenance.etaMinutes
        });

    });

    app.use(express.static(path.join(__dirname, 'public')));


    // ROUTING
    app.use('/', landing);
    const modules = require('./lib/modules');
    app.use('/plm', modules.requireApiModule('plm'), plm);
    app.use('/vault', modules.requireModule('integration'), vault);
    app.use('/aps', modules.requireApiModule('aps'), aps);
    app.use('/services', modules.requireApiModule('services'), services);   // Endpunkt-Matrix im Katalog (PLAT-017, REV-PLAT-005)
    app.use('/erp', modules.requireModule('integration'), guards.requireSessionExcept(['/webhooks/lean-change-order']), erp);
    app.use('/iot', modules.requireModule('iot'), guards.requireSessionExcept(['/uplink']), iot);
    app.use('/sourcing', modules.requireModule('supplier'), landing.validatePLMSession, sourcing);
    app.use('/forma', modules.requireModule('change-quality'), landing.validatePLMSession, require('./routes/forma'));   // Forma-Issues, nur lesend (Schritt 5)
    app.use('/applus', modules.requireModule('feige-variants'), landing.validatePLMSession, applus);   // Feige: APplus-Stücklistenexporte (Variant BOM Editor)
    // Storage nur mit Session, ohne Verzeichnis-Listing; Exporte nur für die erzeugende Session (Plan Phase 0 Schritt 5)
    // Datei-Exporte und Download-Ordner sind gemeinsame Ablagen (Data Manager, BOM-Dateidownload): lesen nur Systemadministratoren (PLAT-REV-008)
    app.use(['/storage/exports', '/storage/downloads'], landing.validatePLMSession, require('./lib/admin-auth').requireSystemAdmin);
    app.use('/storage', landing.validatePLMSession, require('./lib/storage-paths').exportOwnerOnly, express.static(__dirname + '/storage', { index : false }));
    // Upstream 2026-10: Listen-Routen /storage/folders, /files, /contents (Datei-Auslieferung oben, ohne Verzeichnis-Listing)
    app.use('/storage', storage);
    app.use('/revision', modules.requireModule('admin'), landing.validatePLMSession, revision);   // Revision-Policy, Freigabe nur mit Sperre (Schritt 4)


    // CATCH 404 AND FORWARD TO ERROR HANDLER
    app.use(function(req, res, next) {
        res.locals.message = 'Page not found';
        res.locals.error = { status : 404 };
        res.status(404);
        res.render('framework/error');
    });


    // ERROR HANDLER
    app.use(function(err, req, res, next) {

        // set locals, only providing error in development
        res.locals.message = err.message;
        res.locals.error = req.app.get('env') === 'development' ? err : {};

        err.type        = err?.response?.data?.error             ?? '';
        err.description = err?.response?.data?.error_description ?? '';

        // render the error page
        res.status(err.status || 500);
        res.render('framework/error');

    });

    module.exports = app;

}

function mergeSettings(master, custom) {

    mergeSettingsProperty(master, custom, 'common');
    mergeSettingsProperty(master, custom, 'applications');
    mergeSettingsProperty(master, custom, 'menu');
    mergeSettingsProperty(master, custom, 'server');
    mergeSettingsProperty(master, custom, 'chrome');

    let isFirst   = true;
    let variables = Object.keys(process.env);

    for(let variable of variables) {

        if(variable.startsWith('settings_')) {

            const path    = variable.substring(9);
            const keys    = path.split("_");
            const lastKey = keys.pop();
            const target  = keys.reduce((current, key) => current[key], master);

            target[lastKey] = process.env[variable];            

            if(isFirst) {

                console.log();
                console.log('  Updating settings per environment variables');
                console.log(' --------------------------------------------------------------------------------------------------');

            }

            console.log('  -> exports.' + variable.substring(9).replaceAll('_', '.') + ' = ' + process.env[variable])

            isFirst = false;

        }

    }

    if(!isFirst) console.log();

}
function mergeSettingsProperty(master, custom, property) {

    if(typeof custom[property] === 'undefined') return;

    if(custom[property] === null) {
        master[property] = null;
        return;
    }

    let keysCustom = Object.keys(custom[property]);

    if(keysCustom.length === 0) return;

    if(typeof master[property] === 'undefined') {
        master[property] = custom[property];
    } else if(keysCustom.length > 0) {
        for(let key of keysCustom) {
            let keyProperty = custom[property][key];
            if(!master[property].hasOwnProperty(key)) {
                master[property][key] = keyProperty;
            } else if(Array.isArray(keyProperty)) {  
                if(keyProperty.length === 0) {
                    master[property][key] = keyProperty;
                } else if(typeof keyProperty[0] === 'string') {
                    master[property][key] = keyProperty;
                } else if(keyProperty.length !== master[property][key].length) {
                    master[property][key] = keyProperty;
                } else {
                    for(let indexProperty in keyProperty) {
                        let entry = keyProperty[indexProperty];
                        let arrayKeys = Object.keys(entry);
                        for(let arrayKey of arrayKeys) {
                            master[property][key][indexProperty][arrayKey] = keyProperty[indexProperty][arrayKey];
                        }
                    }
                }
            } else if(keyProperty !== null && typeof keyProperty === 'object' && master[property][key] !== null){   // null auf einer Seite: Wert ersetzt (z. B. stockField, memoryFields)
                mergeSettingsProperty(master[property], custom[property], key);
            } else {
                master[property][key] = keyProperty;
            }
        }
   } else master[property] = custom[property];

}

function removeDisabledServicesFromMenu(menu, server, platform) {

    for(let column of menu) {
        for(let category of column) {
            for(let index = category.commands.length - 1; index >= 0; index--) {

                let command = category.commands[index];
                let url     = command.url.split('/')[1];
                    url     = url.split('?')[0];

                // im Modulmodus entscheidet der Katalog (Route -> App-ID), sonst wie bisher servicesEnabled
                let catalogApp = platform && !platform.compat ? require('./settings/catalog').apps.find(function(a) { return a.route === '/' + url; }) : null;
                let enabled    = catalogApp ? platform.enabledApps.has(catalogApp.id) : (platform && !platform.compat ? false : !!server.servicesEnabled[url]);

                if(!enabled || (catalogApp && catalogApp.coveredByHome)) {   // von der Startseite abgedeckt: nicht mehr im Menü, Route bleibt
                    category.commands.splice(index, 1); 
                }
                    
            }
        }
    }

}
