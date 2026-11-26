// Gemeinsamer Anlage-Endpunkt für Shell „Starten …“ und Harmonia-Vorschläge (docs/platform/PLAN-harmonia-agentic.md §5.4).
// Schreibt nur auf Klick des Nutzers, mit seinem Token (feste Kopie je Vorgang, HARM-019).
// Operationen liegen dauerhaft unter data/<tenant>/operations/<operationId>.json (exklusiv angelegt, HARM-027).
// ponytail: ein Server-Prozess je Mandant mit lokaler Platte; mehrere Hosts bräuchten einen gemeinsamen Store.

const fs        = require('fs');
const path      = require('path');
const crypto    = require('crypto');
const axios     = require('axios');
const FormData  = require('form-data');
const dataStore = require('../../../lib/data-store');
const tools     = require('./tools');
const files     = require('./files');

const { ToolError, parseLink, fieldId, listOf, isFieldRequired, isIsoDate, text } = tools;
const fm = tools._fm;

const OPERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ACTION_ID    = /^[a-z0-9-]{1,64}$/;
const FIELD_ID     = /^[A-Z0-9_]{1,64}$/;
const KEEP_MS      = 7 * 24 * 60 * 60 * 1000;

const TEXT   = ['Single Line Text', 'Paragraph', 'Paragraph w/o Line Breaks', 'URL', 'Email'];
const NUMBER = ['Integer', 'Float', 'Money', 'Decimal'];
const SELECT = ['Single Selection', 'Radio Button', 'Pick List', 'Linking Pick List'];
const MULTI  = ['Multiple Selection'];

class ActionError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }

const running = new Map();   // operationId -> Promise (synchrone Reservierung im Prozess)


// ---------- Aktionen aus common.startActions ----------

function actions(app) {
    const ids      = (app.locals.common && app.locals.common.workspaceIds) || {};
    const platform = app.locals.platform;
    return ((app.locals.common && app.locals.common.startActions) || [])
        .filter(a => a.id && a.kind !== 'release' && (!platform || platform.isModuleEnabled(a.module)))   // Freigabe läuft über /shell/actions/release
        .map(a => ({
            id : a.id, title : a.title, module : a.module,
            toWsId    : Number(ids[a.to]) || null,
            fromWsIds : (a.from || []).map(r => Number(ids[r])).filter(Boolean),
            linkField : (a.link && a.link.field) || a.field || null,
            many      : (a.link && a.link.many) || null,
            imageFields : Array.isArray(a.imageFields) ? a.imageFields : []
        }))
        .filter(a => a.toWsId);
}

function action(app, id) {
    if(typeof id !== 'string' || !ACTION_ID.test(id)) return null;
    return actions(app).find(a => a.id === id) || null;
}


// ---------- Felddefinition des Ziel-Workspace ----------

async function workspaceMeta(ctx, wsId) {
    const [defs, sections, tabs] = await Promise.all([
        fm(ctx, '/api/v3/workspaces/' + wsId + '/fields'),
        fm(ctx, '/api/v3/workspaces/' + wsId + '/sections', { accept : 'application/vnd.autodesk.plm.sections.bulk+json' }),
        fm(ctx, '/api/v3/workspaces/' + wsId + '/tabs')
    ]);
    const byId = {};
    for(const d of listOf(defs, 'fields')) byId[fieldId(d)] = d;
    const sectionOf = {};
    for(const s of listOf(sections, 'sections')) {
        const sid = String(s.__self__ || s.link || '').split('/').pop();
        for(const f of s.fields || []) {
            if(f.type === 'MATRIX') {
                for(const m of s.matrices || []) for(const row of m.fields || []) for(const cell of row || []) if(cell && cell.link) sectionOf[cell.link.split('/').pop()] = sid;
            } else if(f.link) sectionOf[f.link.split('/').pop()] = sid;
        }
    }
    return { byId, sectionOf, tabs : Array.isArray(tabs) ? tabs.map(t => t.workspaceTabName) : [] };
}

// Wert gegen Feldtyp prüfen (HARM-009); liefert den kanonischen Wert
async function checkValue(ctx, id, def, value) {
    const type = def.type && def.type.title;
    const bad  = (msg) => { throw new ActionError(400, id + ': ' + msg); };
    if(def.formulaField || def.derived || def.editability === 'NEVER' || type === 'Auto Number') bad('Feld wird von Fusion Manage gesetzt');
    if(type === 'Image') bad('Bildfelder nur über Bildzuordnung');
    if(TEXT.includes(type)) {
        if(typeof value !== 'string') bad('Text erwartet');
        const max = Number(def.fieldLength) || Number(((def.fieldValidators || []).find(v => v.validatorName === 'maxlength') || {}).variables?.maxlength) || 10000;
        if(value.length > Math.min(max, 10000)) bad('höchstens ' + Math.min(max, 10000) + ' Zeichen');
        return value;
    }
    if(NUMBER.includes(type)) {
        if(typeof value !== 'number' || !Number.isFinite(value)) bad('Zahl erwartet');
        if(type === 'Integer' && !Number.isInteger(value)) bad('Ganzzahl erwartet');
        const places = Number.isInteger(def.fieldPrecision) ? def.fieldPrecision : (type === 'Money' ? 2 : null);
        if(places !== null && type !== 'Integer' && Math.round(value * 10 ** places) / 10 ** places !== value) bad('höchstens ' + places + ' Nachkommastellen');
        return value;
    }
    if(type === 'Date')      { if(!isIsoDate(value)) bad('Datum als JJJJ-MM-TT'); return value; }
    if(type === 'Check Box') { if(typeof value !== 'boolean') bad('true oder false'); return value; }
    if(SELECT.includes(type) || MULTI.includes(type)) {
        const list = MULTI.includes(type) ? value : [value];
        if(!Array.isArray(list) || list.length > 20 || list.some(v => !v || typeof v !== 'object' || Array.isArray(v) || typeof v.link !== 'string' || Object.keys(v).length !== 1)) bad('Auswahl als { link } erwartet');
        for(const v of list) await checkOption(ctx, id, def, v.link);
        return MULTI.includes(type) ? list.map(v => ({ link : v.link })) : { link : value.link };
    }
    bad('Feldtyp nicht unterstützt (' + type + ')');
}

// Auswahl gehört zur Liste des Felds (mit Nutzertoken gelesen) bzw. Item aus dem richtigen Workspace ist lesbar
const optionCache = new Map();   // picklist -> { links : Set, until }
async function checkOption(ctx, id, def, link) {
    if(def.picklistFieldDefinition) {
        const ws = (/^\/api\/v3\/workspaces\/(\d+)\//.exec(def.picklistFieldDefinition) || [])[1];
        let parsed; try { parsed = parseLink(link); } catch(e) { throw new ActionError(400, id + ': Item-Link erwartet'); }
        if(String(parsed.wsId) !== ws) throw new ActionError(400, id + ': Item aus falschem Workspace');
        try { await fm(ctx, link); } catch(e) { throw new ActionError(400, id + ': Item nicht lesbar'); }
        return;
    }
    if(!def.picklist || !/^\/api\/v3\/lookups\/[A-Za-z0-9_]+$/.test(def.picklist)) throw new ActionError(400, id + ': Auswahlliste unbekannt');
    if(!link.startsWith(def.picklist + '/options/')) throw new ActionError(400, id + ': Wert nicht in der Auswahlliste');
    let hit = optionCache.get(def.picklist);
    if(!hit || hit.until < Date.now()) {
        const data = await fm(ctx, def.picklist + '?offset=0&limit=1000');
        const list = listOf(data, 'items');
        if((data && data.totalCount) > list.length) throw new ActionError(400, id + ': Auswahlliste zu lang zum Prüfen');
        hit = { links : new Set(list.map(o => o.link)), until : Date.now() + 10 * 60 * 1000 };
        optionCache.set(def.picklist, hit);
    }
    if(!hit.links.has(link)) throw new ActionError(400, id + ': Wert nicht in der Auswahlliste');
}


// ---------- Absicht prüfen und festschreiben ----------

// input = { action, contextLinks, fields : { ID : value }, files : [fileId], images : [{ fieldId, fileId }], proposalId, sessionID, binding }
async function prepare(ctx, input) {

    const a = input.action;
    if(!a) throw new ActionError(404, 'Aktion unbekannt');

    const links = [...new Set(input.contextLinks || [])];
    if(links.length < 1 || links.length > 10) throw new ActionError(400, 'Ein bis zehn Kontext-Items');
    for(const link of links) {
        let p; try { p = parseLink(link); } catch(e) { throw new ActionError(400, 'Ungültiger Item-Link'); }
        if(!a.fromWsIds.includes(p.wsId)) throw new ActionError(400, 'Item passt nicht zur Aktion');
        try { await fm(ctx, link); } catch(e) { throw new ActionError(400, 'Kontext-Item nicht lesbar: ' + link); }
    }

    const meta = await workspaceMeta(ctx, a.toWsId);
    const many = a.many && meta.tabs.includes(a.many) ? a.many : null;
    if(links.length > 1 && !many) throw new ActionError(400, 'Diese Aktion kann nur ein Item verknüpfen');

    const fields = {};
    const ids = Object.keys(input.fields || {});
    if(ids.length > 40) throw new ActionError(400, 'Höchstens 40 Felder');
    for(const id of ids) {
        if(!FIELD_ID.test(id) || !meta.byId[id]) throw new ActionError(400, 'Feld unbekannt: ' + id);
        if(input.fields[id] === '') continue;   // leer = nicht gesetzt (offenes Feld der Karte, Pflicht prüft unten)
        fields[id] = await checkValue(ctx, id, meta.byId[id], input.fields[id]);
    }
    if(a.linkField) {
        if(!meta.byId[a.linkField]) throw new ActionError(400, 'Verknüpfungsfeld fehlt im Ziel-Workspace: ' + a.linkField);
        if(fields[a.linkField] && fields[a.linkField].link !== links[0]) throw new ActionError(400, a.linkField + ' muss das erste Kontext-Item sein');
        fields[a.linkField] = { link : links[0] };
    }

    const imageIds = (input.images || []).map(i => i.fieldId);   // Bildzuordnung erfüllt ein Pflicht-Bildfeld (wird unten geprüft)
    const settable = (d) => !(d.formulaField || d.derived || d.editability === 'NEVER' || ['Auto Number', 'Image'].includes(d.type && d.type.title));
    const missing = Object.entries(meta.byId).filter(([id, d]) => isFieldRequired(d) && (settable(d) || (a.imageFields.includes(id) && !imageIds.includes(id)))
        && !imageIds.includes(id) && (fields[id] === undefined || fields[id] === '')).map(([id, d]) => ({ fieldId : id, title : d.name || d.title }));
    if(missing.length && !input.allowMissing) throw new ActionError(400, 'Pflichtfelder fehlen', { missing });
    for(const id of Object.keys(fields)) if(!meta.sectionOf[id]) throw new ActionError(400, 'Feld liegt in keinem Abschnitt: ' + id);

    // Abgeleitete Felder (derivedFieldSource): Werte aus dem gewählten Quell-Item mitschicken, sonst lehnt FM ab ("Derived value does not match")
    const derived = [];
    const sources = [...new Set(Object.values(meta.byId).filter(d => d.derived && d.derivedFieldSource).map(d => String(d.derivedFieldSource.__self__ || '').split('/').pop()))];
    for(const source of sources) {
        const value = fields[source];
        if(!value || !value.link || !/^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(value.link)) continue;
        const pivot = await fm(ctx, '/api/v3/workspaces/' + a.toWsId + '/views/1/pivots/' + source + '?pivotItemId=' + value.link.split('/').pop());
        for(const section of (pivot && pivot.sections) || []) for(const f of section.fields || []) {
            derived.push({ fieldId : String(f.__self__).split('/').pop(), sectionId : String(section.link).split('/').pop(), value : f.value === undefined ? null : f.value });
        }
    }

    const fileIds = [...new Set(input.files || [])];
    if(fileIds.length > 5) throw new ActionError(400, 'Höchstens 5 Dateien');
    for(const f of fileIds) if(!files.get(input.sessionID, f, input.binding)) throw new ActionError(404, 'Datei nicht mehr verfügbar');

    const images = [];
    for(const img of input.images || []) {
        if(!a.imageFields.includes(img.fieldId) || (meta.byId[img.fieldId] && meta.byId[img.fieldId].type?.title) !== 'Image') throw new ActionError(400, 'Bildfeld nicht freigegeben: ' + img.fieldId);
        const m = files.get(input.sessionID, img.fileId, input.binding);
        if(!m) throw new ActionError(404, 'Datei nicht mehr verfügbar');
        if(!/^image\/(jpeg|png|webp|gif)$/.test(m.type)) throw new ActionError(400, 'Nur Bilder in Bildfelder');
        if(images.some(i => i.fieldId === img.fieldId)) throw new ActionError(400, 'Bildfeld doppelt: ' + img.fieldId);
        images.push({ fieldId : img.fieldId, fileId : img.fileId });
    }

    return {
        kind : 'create', actionId : a.id, toWsId : a.toWsId, title : a.title,
        fields, sections : Object.fromEntries(Object.keys(fields).map(id => [id, meta.sectionOf[id]])),
        types : Object.fromEntries(Object.keys(fields).map(id => [id, meta.byId[id].type.link])),
        derived, contextLinks : links, files : fileIds, images, many, linkField : a.linkField, proposalId : input.proposalId || null,
        labels : Object.fromEntries(Object.keys(fields).concat(missing.map(m => m.fieldId)).map(id => [id, meta.byId[id].name || meta.byId[id].title || id])),
        fieldTypes : Object.fromEntries(Object.keys(fields).concat(missing.map(m => m.fieldId)).map(id => [id, (meta.byId[id].type && meta.byId[id].type.title) || ''])),
        pickLists  : Object.fromEntries(Object.keys(fields).concat(missing.map(m => m.fieldId)).filter(id => meta.byId[id].picklist && !meta.byId[id].picklistFieldDefinition).map(id => [id, meta.byId[id].picklist])),
        ...(input.allowMissing ? { missing } : {})
    };

}

// Anhängen an ein bestehendes Item (propose_attachment, HARM-022)
async function prepareAttach(ctx, input) {
    const link = input.link;
    try { parseLink(link); } catch(e) { throw new ActionError(400, 'Ungültiger Item-Link'); }
    try { await fm(ctx, link); } catch(e) { throw new ActionError(400, 'Item nicht lesbar'); }
    const fileIds = [...new Set(input.files || [])];
    if(fileIds.length < 1 || fileIds.length > 5) throw new ActionError(400, 'Ein bis fünf Dateien');
    for(const f of fileIds) if(!files.get(input.sessionID, f, input.binding)) throw new ActionError(404, 'Datei nicht mehr verfügbar');
    return { kind : 'attach', link, files : fileIds, proposalId : input.proposalId || null };
}

function canonical(value) {
    if(Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if(value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
    return JSON.stringify(value);
}
function intentHash(intent, userId) { return crypto.createHash('sha256').update(canonical({ intent, userId })).digest('hex'); }


// ---------- Operationsdateien ----------

function dir() { const d = path.join(dataStore.ROOT, dataStore.getTenant(), 'operations'); fs.mkdirSync(d, { recursive : true }); return d; }
function opPath(id) { return path.join(dir(), id + '.json'); }

function read(id) {
    if(!OPERATION_ID.test(String(id))) return null;
    try { return JSON.parse(fs.readFileSync(opPath(id), 'utf8')); } catch(e) { return null; }
}

function write(op) {
    op.updated = Date.now();
    const tmp = opPath(op.id) + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(op, null, 2));
    fs.renameSync(tmp, opPath(op.id));
}

// Exklusiv anlegen: true = neu reserviert, false = gab es schon
function reserve(op) {
    let fd;
    try { fd = fs.openSync(opPath(op.id), 'wx'); } catch(e) { if(e.code === 'EEXIST') return false; throw e; }
    try { fs.writeSync(fd, JSON.stringify(op, null, 2)); } finally { fs.closeSync(fd); }
    return true;
}

function remove(id) { if(OPERATION_ID.test(String(id))) try { fs.unlinkSync(opPath(id)); } catch(e) {} }

function listFor(userId) {
    let names = [];
    try { names = fs.readdirSync(dir()).filter(n => /\.json$/.test(n)); } catch(e) { return []; }
    return names.map(n => read(n.slice(0, -5))).filter(op => op && op.userId === userId && op.status !== 'done').sort((a, b) => b.created - a.created).map(publicOp);
}

function cleanup() {
    let names = [];
    try { names = fs.readdirSync(dir()); } catch(e) { return; }
    for(const n of names) {
        const full = path.join(dir(), n);
        try { if(Date.now() - fs.statSync(full).mtimeMs > KEEP_MS) fs.unlinkSync(full); } catch(e) {}
    }
}
function startCleanup() { cleanup(); setInterval(cleanup, 60 * 60 * 1000).unref(); }

function publicOp(op) {
    return { operationId : op.id, status : op.status, kind : op.intent.kind, title : op.intent.title || 'Anhängen', link : op.result.link || op.intent.link || null,
             missing : missingSteps(op), message : op.message || null, created : op.created };
}

function missingSteps(op) {
    const out = [];
    const i = op.intent, r = op.result;
    if(i.kind === 'create' && !r.link) out.push('anlegen');
    if(i.many && r.linked !== true && i.contextLinks.length) out.push('verknüpfen');
    for(const f of i.files) if(!(r.attachments || {})[f]) out.push('anhängen');
    for(const img of i.images || []) if(!(r.images || {})[img.fieldId]) out.push('bild');
    return [...new Set(out)];
}


// ---------- Ausführen ----------

// Startet oder setzt fort; parallele Anfragen derselben Operation teilen sich den Lauf
function run(ctx, op) {
    if(running.has(op.id)) return running.get(op.id);
    const p = execute(ctx, op).finally(() => running.delete(op.id));
    running.set(op.id, p);
    return p;
}

// Neue Operation anlegen oder bestehende mit gleicher Absicht liefern (HARM-026, HARM-028)
function begin(ctx, { operationId, intent, userId }) {
    if(!OPERATION_ID.test(String(operationId))) throw new ActionError(400, 'operationId ungültig');
    const hash = intentHash(intent, userId);
    const op = { id : operationId, hash, userId, intent, status : 'reserved', result : { attachments : {}, images : {} }, steps : {}, created : Date.now() };
    if(!reserve(op)) {
        const old = read(operationId);
        if(!old || old.userId !== userId) throw new ActionError(404, 'Vorgang unbekannt');
        if(old.hash !== hash) throw new ActionError(409, 'Vorgang mit anderer Absicht');
        return running.get(operationId) || Promise.resolve(publicOp(old));
    }
    return run(ctx, op);
}

// „Nachholen“: nur fehlende Schritte, nie neu anlegen ohne Prüfung
function resume(ctx, operationId, userId) {
    const op = read(operationId);
    if(!op || op.userId !== userId) throw new ActionError(404, 'Vorgang unbekannt');
    if(op.status === 'done') return Promise.resolve(publicOp(op));
    return run(ctx, op);
}

async function execute(ctx, op) {

    const i = op.intent, r = op.result;
    const check = () => { if(ctx.check && !ctx.check()) throw new ActionError(409, 'Anmeldung hat gewechselt'); };
    const unclear = (step, msg) => { op.status = 'needs-review'; op.message = msg; op.steps[step] = 'unclear'; write(op); return publicOp(op); };
    op.message = null;

    try {

        // 1. Anlegen (bei verlorener Antwort Suche statt Neuanlage)
        if(i.kind === 'create' && !r.link) {
            // Unklare Anlage (HARM-029): nur übernehmen, was die Suche eindeutig findet; nie automatisch neu anlegen.
            // Fehlt der Datensatz wirklich, verwirft der Nutzer den Vorgang und legt neu an (neue operationId).
            if(op.steps.create === 'started' || op.steps.create === 'unclear') {
                const found = await recoverCreated(ctx, op);
                if(typeof found !== 'string' || !found.startsWith('/api/')) return unclear('create', found === 'many' ? 'Mehrere mögliche Datensätze gefunden, bitte in Fusion Manage prüfen' : 'Anlage nicht bestätigt: bitte in Fusion Manage prüfen, dann „Erledigt“ und ggf. neu anlegen');
                r.link = found; op.steps.create = 'done';
            }
            if(!r.link) {
                check();
                op.steps.create = 'started'; op.steps.createdAt = Date.now(); op.status = 'creating'; write(op);
                let res;
                try {
                    res = await fm(ctx, '/api/v3/workspaces/' + i.toWsId + '/items', { method : 'post', full : true, data : { sections : sectionsPayload(i) } });
                } catch(error) {
                    if(error.response && error.response.status >= 400 && error.response.status < 500 && error.response.status !== 408) {
                        op.steps.create = 'failed'; op.status = 'failed'; op.message = 'Anlegen abgelehnt: ' + fmMessage(error); write(op); return publicOp(op);
                    }
                    const found = await recoverCreated(ctx, op).catch(() => 'unclear');
                    if(typeof found !== 'string' || !found.startsWith('/api/')) return unclear('create', 'Anlage nicht bestätigt, bitte später nachholen');
                    res = { headers : { location : found } };
                }
                r.link = String(res.headers.location || '').replace(/^https?:\/\/[^/]+/, '');
                if(!/^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(r.link)) return unclear('create', 'Fusion Manage hat keinen Datensatz-Link geliefert');
                op.steps.create = 'done'; op.status = 'created'; write(op);
            }
        }

        const target = i.kind === 'create' ? r.link : i.link;

        // 2. Weitere Items über den Reiter verknüpfen (geprüft gegen den erwarteten Inhalt)
        if(i.kind === 'create' && i.many && r.linked !== true) {
            const have = await affectedLinks(ctx, target);
            if(have === null) return unclear('link', 'Betroffene Items nicht vollständig lesbar, bitte prüfen');
            const add = i.contextLinks.filter(l => !have.has(l));
            if(add.length) {
                check();
                const res = await fm(ctx, target + '/affected-items', { method : 'post', data : add, accept : 'application/vnd.autodesk.plm.affected.items.bulk+json' });
                const failed = listOf(res).filter(e => e && e.result === 'FAILED');
                if(failed.length) { op.status = 'failed'; op.message = 'Verknüpfen abgelehnt: ' + text(failed[0].errorMessage); write(op); return publicOp(op); }
            }
            r.linked = true; op.status = 'linked'; write(op);
        }

        // 3. Dateien anhängen (Marker im Namen, vorher in FM nachsehen, HARM-016)
        for(const fileId of i.files) {
            if(r.attachments[fileId]) continue;
            const meta = files.get(ctx.sessionID, fileId, ctx.binding);
            const name = marker(op.id, fileId) + '-' + (meta ? meta.name : '');
            const list = await attachmentList(ctx, target);
            if(list === null) return unclear('attach', 'Dateiliste nicht vollständig lesbar, bitte prüfen');
            const found = list.find(a => String(a.name || a.resourceName || '').startsWith(marker(op.id, fileId)));
            if(found) {
                if(!meta || !Number.isFinite(Number(found.size)) || Number(found.size) !== meta.size) return unclear('attach', 'Anhang mit gleichem Marker, Größe nicht bestätigt');
                r.attachments[fileId] = String(found.id); write(op); continue;
            }
            if(!meta) { op.status = 'needs-review'; op.message = 'Datei nicht mehr verfügbar, bitte manuell anhängen'; write(op); return publicOp(op); }
            check();
            r.attachments[fileId] = await uploadAttachment(ctx, target, name, files.readData(ctx.sessionID, meta));
            write(op);
        }

        // 4. Bildfelder setzen (gespeicherte Bild-ID muss passen, sonst prüfen lassen)
        for(const img of i.images || []) {
            if(r.images[img.fieldId]) continue;
            const current = await imageValue(ctx, target, img.fieldId);
            if(current) return unclear('image', 'Bildfeld ' + img.fieldId + ' hat schon einen Wert, bitte prüfen');   // leer -> (erneut) hochladen
            const meta = files.get(ctx.sessionID, img.fileId, ctx.binding);
            if(!meta) { op.status = 'needs-review'; op.message = 'Bild nicht mehr verfügbar, bitte manuell setzen'; write(op); return publicOp(op); }
            check();
            op.steps['image:' + img.fieldId] = 'started'; write(op);
            await uploadImage(ctx, target, img.fieldId, files.readData(ctx.sessionID, meta));
            const id = await imageValue(ctx, target, img.fieldId);
            if(!id) return unclear('image', 'Bild ' + img.fieldId + ' nicht bestätigt');
            r.images[img.fieldId] = id; op.steps['image:' + img.fieldId] = 'done'; write(op);
        }

        op.status = 'done'; write(op);
        return publicOp(op);

    } catch(error) {

        if(error instanceof ActionError && error.status === 409) { op.status = 'failed'; op.message = error.message; write(op); return publicOp(op); }
        // Ergebnis unklar (Netz, Zeitlimit, Abbruch): prüfen lassen statt blind wiederholen
        op.status = error.response ? 'failed' : 'needs-review';
        op.message = (error.response ? 'Fusion Manage: ' + fmMessage(error) : 'Schritt nicht bestätigt (' + (error.code || error.message || 'Fehler') + ')') + ' – bitte nachholen';
        write(op);
        return publicOp(op);

    }

}

function sectionsPayload(i) {
    const sections = {};
    const prefix = '/api/v3/workspaces/' + i.toWsId;
    for(const [id, value] of Object.entries(i.fields)) {
        const link = prefix + '/sections/' + i.sections[id];
        (sections[link] = sections[link] || { link, fields : [] }).fields.push({ __self__ : prefix + '/views/1/fields/' + id, value, type : { link : i.types[id] } });
    }
    for(const d of i.derived || []) {
        const link = prefix + '/sections/' + d.sectionId;
        (sections[link] = sections[link] || { link, fields : [] }).fields.push({ __self__ : prefix + '/views/1/fields/' + d.fieldId, value : d.value });
    }
    return Object.values(sections);
}

function marker(operationId, fileId) { return operationId.replace(/-/g, '').slice(0, 8) + '-' + fileId.slice(0, 8); }

function fmMessage(error) {
    const d = error.response && error.response.data;
    return text((d && (d.message || d.errorMessage || (Array.isArray(d) && d[0] && d[0].message))) || error.response?.status || '');
}

// Nach verlorener Antwort: Titel + Ersteller + Zeitfenster ab Start (HARM-029). 'none' | 'many' | Link
async function recoverCreated(ctx, op) {
    const title = Object.values(op.intent.fields).find(v => typeof v === 'string' && v.trim());
    if(!title) return 'unclear';
    const q = encodeURIComponent('*' + title.replace(/[*"]/g, '').slice(0, 80) + '*');
    const data = await fm(ctx, '/api/v3/search-results?limit=10&offset=0&page=1&query=itemDescriptor%3D' + q + '+AND+(workspaceId%3D' + op.intent.toWsId + ')');
    const me = String(op.userId).split('/').pop();
    const hits = [];
    for(const item of listOf(data, 'items').slice(0, 10)) {
        const audit = await fm(ctx, item.__self__ + '/audit');
        const created = Date.parse(audit && audit.createdOn);
        if(audit && audit.createdBy && audit.createdBy.userId === me && created >= op.steps.createdAt - 60000) hits.push(item.__self__);
    }
    return hits.length === 1 ? hits[0] : hits.length ? 'many' : 'none';
}

async function affectedLinks(ctx, link) {
    const data = await fm(ctx, link + '/views/11');
    const list = listOf(data, 'affectedItems', 'items');
    if(data && data.totalCount > list.length) return null;
    return new Set(list.map(a => (a.item && (a.item.link || a.item.__self__)) || a.link).filter(Boolean));
}

async function attachmentList(ctx, link) {
    const data = await fm(ctx, link + '/attachments?asc=name', { accept : 'application/vnd.autodesk.plm.attachments.bulk+json' });
    if(data === '' || data === null || data === undefined) return [];
    const list = listOf(data, 'attachments');
    if(data.totalCount > list.length) return null;
    return list;
}

// Wie routes/plm.js createFile: Datensatz anlegen, Inhalt hochladen, einchecken
async function uploadAttachment(ctx, link, name, buf) {
    const rec = await fm(ctx, link + '/attachments', { method : 'post', data : { description : name, name, resourceName : name, folder : null, size : buf.length } });
    await axios.put(rec.url, buf, { headers : rec.extraHeaders || {}, timeout : 60000, signal : ctx.signal, maxBodyLength : Infinity });
    await fm(ctx, link + '/attachments/' + rec.id, { method : 'patch', data : { status : { name : 'CheckIn' } } });
    return String(rec.id);
}

// Wie routes/plm.js uploadImage: Item lesen, Bild + Details als multipart schreiben
async function uploadImage(ctx, link, fieldId, buf) {
    const item = await fm(ctx, link);
    const form = new FormData();
    form.append(fieldId, buf, { contentType : 'application/octet-stream' });   // genau wie routes/plm.js uploadImage
    form.append('itemDetail', JSON.stringify(item), { filename : 'blob', contentType : 'application/json' });
    await axios.put(ctx.req.app.locals.tenantLink + link, form, { headers : Object.assign({ Authorization : ctx.auth.Authorization }, form.getHeaders()), timeout : 60000, signal : ctx.signal });
}

async function imageValue(ctx, link, fieldId) {
    const fields = tools.itemFields(await fm(ctx, link));
    const v = fields[fieldId] && fields[fieldId].value;
    return v ? (v.link || (typeof v === 'string' ? v : JSON.stringify(v))) : null;
}

// Optionen einer Auswahlliste für die Karte (mit Nutzertoken, höchstens 200)
async function options(ctx, picklist) {
    if(!/^\/api\/v3\/lookups\/[A-Za-z0-9_]+$/.test(picklist)) return [];
    const data = await fm(ctx, picklist + '?offset=0&limit=200');
    return listOf(data, 'items').map(o => ({ link : o.link, title : text(o.title) }));
}

module.exports = { actions, action, prepare, options, prepareAttach, begin, resume, read, remove, listFor, publicOp, startCleanup, cleanup, ActionError,
                   OPERATION_ID, _internal : { canonical, intentHash, sectionsPayload, marker, missingSteps, checkValue, running, workspaceMeta, fmMessage, dir } };
