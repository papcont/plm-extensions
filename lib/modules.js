// Modulfreigabe der Plattform (docs/platform/PLAN-platform.md §6).
// Kunden-Settings nennen exports.modules = [...]. Daraus folgt, welche Apps, API-Endpunkte und Hintergrundprozesse laufen.
// Fehlt exports.modules: Kompatibilitätsmodus = bisheriges Verhalten über server.servicesEnabled.

const ALWAYS = 'core';

// Bisheriger Schlüssel in servicesEnabled: letztes Segment der View ('apps/projects' -> 'projects')
function legacyKey(view) {
    return String(view).split('/').pop();
}

// catalog: settings/catalog.js; modules: Array oder undefined; servicesEnabled: settings.server.servicesEnabled
function resolve(catalog, modules, servicesEnabled, options) {

    const devMode  = !!(options && options.devMode);
    const services = servicesEnabled || {};
    const known    = new Set(catalog.modules.concat(['dev']));
    const compat   = (modules === undefined || modules === null);

    let booked = null;
    if(!compat) {
        if(!Array.isArray(modules)) throw new Error('exports.modules muss eine Liste sein');
        const unknown = modules.filter(m => !known.has(m) || m === 'dev');
        if(unknown.length) throw new Error('Unbekannte Module in exports.modules: ' + unknown.join(', '));
        booked = new Set(modules.concat([ALWAYS]));
        if(devMode) booked.add('dev');
    }

    const enabledApps = new Set();
    for(const app of catalog.apps) {
        const legacy = legacyKey(app.view);
        let on;
        if(compat) on = !!services[legacy];
        else {
            const switchedOff = services[app.id] === false || (services[app.id] === undefined && services[legacy] === false);
            on = booked.has(app.module) && !switchedOff;
        }
        if(on) enabledApps.add(app.id);
    }

    const byView = new Map(catalog.apps.map(a => [a.view, a]));

    function isModuleEnabled(name) {
        return compat ? true : booked.has(name);
    }

    function isAppEnabled(view) {
        const app = byView.get(view);
        if(!app) return compat ? !!services[legacyKey(view)] : false;   // nicht katalogisiert: im Modulmodus gesperrt
        return enabledApps.has(app.id);
    }

    // API-Endpunkt (erstes Pfadsegment) gegen die Matrix prüfen; unbekannt im Modulmodus = gesperrt
    function isApiAllowed(area, reqPath) {
        if(compat) return true;
        const matrix  = (catalog.api || {})[area] || {};
        const segment = '/' + String(reqPath).split('/').filter(Boolean)[0];
        const key     = Object.keys(matrix).find(k => k === segment || k.split('/').slice(0, 2).join('/') === segment);
        if(!key) return false;
        const need = matrix[key];
        if(need === ALWAYS) return true;
        return [].concat(need).some(isModuleEnabled);
    }

    return { compat, modules : compat ? null : [...booked], enabledApps, isModuleEnabled, isAppEnabled, isApiAllowed };
}

// Express-Middleware: Mount nur bei gebuchtem Modul
function requireModule(name) {
    return function(req, res, next) {
        const platform = req.app.locals.platform;
        if(!platform || platform.isModuleEnabled(name)) return next();
        res.status(404).json({ error : true, message : 'Not found' });
    };
}

// Express-Middleware für /plm und /aps: Endpunkt-Matrix
function requireApiModule(area) {
    return function(req, res, next) {
        const platform = req.app.locals.platform;
        if(!platform || platform.isApiAllowed(area, req.path)) return next();
        res.status(404).json({ error : true, message : 'Not found' });
    };
}

module.exports = { resolve, requireModule, requireApiModule, legacyKey };
