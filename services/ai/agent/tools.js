// Lese-Werkzeuge des PLM-Assistenten und Datenqualitäts-Regeln (claude/PLAN-home-agent.md §5).
// Alle FM-Aufrufe: fester Tenant (app.locals.tenantLink), Nutzertoken aus der Session, Timeout + AbortSignal.

const axios = require('axios');

const LINK          = /^\/api\/v3\/workspaces\/(\d+)\/items\/(\d+)$/;
const FIELD_ID      = /^[A-Z0-9_]{1,64}$/;
const MAX_RESULT    = 12000;
const EDIT_TYPES    = ['Single Line Text', 'Paragraph', 'Paragraph w/o Line Breaks', 'Integer', 'Float', 'Date'];   // Date: HARM-005
const ISO_DATE      = /^\d{4}-\d{2}-\d{2}$/;
const VIEWABLE_EXT  = ['dwf', 'dwfx', 'nwd', 'ipt', 'iam', 'stp', 'step', 'sldprt', 'pdf'];

class ToolError extends Error {}


// ---------- Werkzeug-Definitionen für das Modell (stabil, damit der Cache greift) ----------

const linkProp = { type : 'string', description : 'Item-Link der Form /api/v3/workspaces/<wsId>/items/<dmsId>' };

const TOOLS = [
    { name : 'search_items', description : 'Sucht Items über Nummer oder Titel, optional in einem Workspace. Liefert höchstens 25 Treffer.',
      input_schema : { type : 'object', additionalProperties : false, required : ['query'],
        properties : { query : { type : 'string', maxLength : 200 }, wsId : { type : 'integer' } } } },
    { name : 'get_item', description : 'Felder, Status (Lifecycle) und Workspace eines Items.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_bom', description : 'Stückliste eines Items bis Tiefe 3, höchstens 200 Positionen.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'],
        properties : { link : linkProp, depth : { type : 'integer', minimum : 1, maximum : 3 } } } },
    { name : 'get_where_used', description : 'Wo ist das Item verbaut (bis zur obersten Baugruppe/Produkt), höchstens 100 Eltern.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_change_processes', description : 'Change-Prozesse (Problem Reports, Change Requests, Change Orders), die das Item betreffen.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_workflow', description : 'Workflow eines Prozesses: aktueller Status, Verlauf (wer, wann, welcher Schritt) und mögliche nächste Schritte. Schaltet nichts.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_affected_items', description : 'Betroffene Items eines Problem Reports, Change Requests oder Change Orders.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_relationships', description : 'Verknüpfte Datensätze (z. B. Non Conformances, Dokumente).',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_attachments', description : 'Dateien am Item und ob ein Viewable vorhanden ist.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_sourcing', description : 'Lieferanten und Herstellerteile des Items.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    // KI-Funktionen der Erweiterungen laufen über Harmonia (26.11.2026): die Werkzeuge liefern nur die deterministischen Daten
    { name : 'get_asset_condition', description : 'Zustand eines überwachten Assets (Zustandsüberwachung/Predictive Maintenance): Health-Score, Zustand, Sensorwerte gegen Baseline und Schwellen, Ereignisse, offener Maintenance Case. Deterministisch berechnet; du erklärst nur, erfindest keine Messwerte. Ohne gültiges Asset: Liste der überwachten Assets.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_sourcing_analysis', description : 'Lieferantenauswahl (Intelligent Sourcing) für ein Teil: technische Prüfung PASS/FAIL/UNKNOWN, Rangfolge, Scores, Konflikte, fehlende Daten und die Empfehlung der Berechnung, dazu Regeln für deine Erklärung. Ohne gültige itemId: Liste der Items.',
      input_schema : { type : 'object', additionalProperties : false, required : ['itemId'], properties : { itemId : { type : 'string', maxLength : 64, description : 'Sourcing-Item-ID, z. B. ITM-1001' }, quantity : { type : 'integer', minimum : 1, maximum : 10000000 }, requiredDate : { type : 'string', maxLength : 10, description : 'JJJJ-MM-TT' } } } },
    { name : 'get_forma_issue_analysis', description : 'Bewertung eines Forma-Issues (früher ACC) über seinen Problembericht in Fusion Manage: berechnete Priorität mit Signalen, Prozessstufe, naheliegender Folgeprozess (CAPA, Change Request, Review), fehlende Angaben. Deterministisch; du erklärst und empfiehlt, erfindest keine Werte. Ohne gültigen Link: Liste verknüpfter Problemberichte.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'get_forma_issue_portfolio', description : 'Lage über alle Forma-Issues (Problemberichte mit Forma-Verknüpfung): Verteilung der berechneten Priorität, überfällige, Prozessstufen, Folgeprozesse, häufigste Datenlücken, Häufungen (Ursachen-Code, Zuständige, Workflow) und die wichtigsten Issues. Für Managementsicht und Priorisierung.',
      input_schema : { type : 'object', additionalProperties : false, required : [], properties : { includeClosed : { type : 'boolean', description : 'auch abgeschlossene Issues (Standard nein)' }, top : { type : 'integer', minimum : 1, maximum : 20, description : 'Anzahl wichtigster Issues (Standard 5)' } } } },
    { name : 'check_data_quality', description : 'Prüft das Item gegen feste Datenqualitäts-Regeln. Die Befundliste sieht der Nutzer direkt; du erläuterst und priorisierst nur.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'], properties : { link : linkProp } } },
    { name : 'explain_problem', description : 'Sammelt, warum ein Schritt an einem Item scheitert oder etwas gesperrt ist: Zustand, Sperren, leere Pflichtfelder, angebotene Schritte, Definition und Skriptauszug des gefragten Schritts (maskiert), dazu erkannte Teile der FM-Meldung. Schreibt nichts.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link'],
        properties : { link : linkProp, transition : { type : 'string', maxLength : 200, description : 'Name oder Link des Workflow-Schritts' },
          status : { type : 'integer', description : 'HTTP-Status der Fehlermeldung' }, message : { type : 'string', maxLength : 2000, description : 'Text der Fehlermeldung aus FM' } } } },
    { name : 'skill_laden', description : 'Lädt die Anleitung eines Skills aus der Liste im System-Prompt. Vor einer Aufgabe, die zu einem Skill passt, zuerst laden.',
      input_schema : { type : 'object', additionalProperties : false, required : ['name'], properties : { name : { type : 'string', maxLength : 63 } } } },
    { name : 'get_file_info', description : 'Liste der Dateien im Kontext dieser Frage: fileId, Name, Typ, Seiten (PDF), Absätze/Tabellen (Word), Blätter (Excel).',
      input_schema : { type : 'object', additionalProperties : false, required : [], properties : {} } },
    { name : 'propose_form_fill', description : 'Schlägt Werte für das offene Formular der eingebetteten Erweiterung vor (Feld-IDs aus "Formularfeld:" im Bildschirmauszug). Trägt NICHTS ein und speichert nicht; der Nutzer klickt "Eintragen" und speichert selbst im Formular. Nur Felder, die nicht "nicht vorbefüllbar" sind.',
      input_schema : { type : 'object', additionalProperties : false, required : ['fields'],
        properties : { reason : { type : 'string', maxLength : 500 },
          fields : { type : 'array', minItems : 1, maxItems : 30, items : { type : 'object', additionalProperties : false, required : ['fieldId', 'value'],
                     properties : { fieldId : { type : 'string', maxLength : 64 }, label : { type : 'string', maxLength : 80 }, value : { description : 'Text, Zahl, true/false oder JJJJ-MM-TT' } } } } } } },
    { name : 'get_start_page_options', description : 'Für eine vorgeschlagene Startseite: Katalog der Bausteine, Team des Nutzers, Arbeitsbereiche, gespeicherte Ansichten der genannten Arbeitsbereiche (wsIds) und Berichte aus Fusion Manage. Liest nur.',
      input_schema : { type : 'object', additionalProperties : false, required : [], properties : { wsIds : { type : 'array', maxItems : 6, items : { type : 'integer' }, description : 'Arbeitsbereiche, deren Ansichten gebraucht werden' } } } },
    { name : 'propose_layout', description : 'Schlägt eine Startseite aus Bausteinen vor (nur Bausteine und IDs aus get_start_page_options). Speichert NICHT; der Nutzer öffnet den Vorschlag im Editor und speichert mit "Fertig".',
      input_schema : { type : 'object', additionalProperties : false, required : ['blocks'],
        properties : { reason : { type : 'string', maxLength : 500 },
          blocks : { type : 'array', minItems : 1, maxItems : 20, items : { type : 'object', additionalProperties : false, required : ['id'],
                     properties : { id : { type : 'string', maxLength : 20 }, size : { type : 'string', enum : ['S', 'M', 'L'] },
                                    cfg : { type : 'object', description : 'view/kpi: { wsId, viewId, title, limit? }; report: { reportId, title }; note: { text }' } } } } } } },
    { name : 'propose_memory', description : 'Schlägt eine kurze dauerhafte Notiz über den Nutzer selbst vor (Rolle, Zuständigkeit, laufende Projekte, Vorlieben bei Antworten), die du in künftigen Gesprächen kennst. Speichert NICHT; der Nutzer merkt per Klick. Nur bei klarem, dauerhaftem Nutzen; keine PLM-Datenwerte, keine Passwörter oder Schlüssel.',
      input_schema : { type : 'object', additionalProperties : false, required : ['text'], properties : { text : { type : 'string', maxLength : 300 } } } },
    { name : 'propose_attachment', description : 'Schlägt vor, eine Datei aus dem Kontext an ein Item anzuhängen. Schreibt NICHT; der Nutzer hängt per Klick an.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link', 'fileId'],
        properties : { link : linkProp, fileId : { type : 'string', maxLength : 32 }, reason : { type : 'string', maxLength : 500 } } } },
    { name : 'propose_item', description : 'Schlägt einen neuen Datensatz vor (z. B. Problem Report zu Item). Schreibt NICHT; der Nutzer prüft die Karte und legt per Klick an. Ohne gültige actionId liefert das Ergebnis die Liste der Aktionen und Pflichtfelder.',
      input_schema : { type : 'object', additionalProperties : false, required : ['actionId', 'fields'],
        properties : {
          actionId : { type : 'string', maxLength : 64 },
          fields   : { type : 'array', minItems : 1, maxItems : 40, items : { type : 'object', additionalProperties : false, required : ['fieldId', 'value'],
                       properties : { fieldId : { type : 'string', maxLength : 64 }, value : { description : 'Text, Zahl, true/false, JJJJ-MM-TT, { link } oder [{ link }]' } } } },
          items    : { type : 'array', maxItems : 10, items : linkProp, description : 'Betroffene Items; ohne Angabe alle Kontext-Items' },
          files    : { type : 'array', maxItems : 5, items : { type : 'string', maxLength : 32 }, description : 'fileIds, die angehängt werden' },
          images   : { type : 'array', maxItems : 5, items : { type : 'object', additionalProperties : false, required : ['fieldId', 'fileId'],
                       properties : { fieldId : { type : 'string', maxLength : 64 }, fileId : { type : 'string', maxLength : 32 } } } },
          reason   : { type : 'string', maxLength : 500 } } } },
    { name : 'propose_change', description : 'Schlägt Feldänderungen vor. Schreibt NICHT; der Nutzer sieht Vorher/Nachher und entscheidet per Klick. Nur freigegebene Felder. Werte aus Dateien immer mit quellen.',
      input_schema : { type : 'object', additionalProperties : false, required : ['link', 'fields'],
        properties : { link : linkProp, reason : { type : 'string', maxLength : 500 },
          fields : { type : 'array', minItems : 1, maxItems : 10, items : { type : 'object', additionalProperties : false, required : ['fieldId', 'value'],
            properties : { fieldId : { type : 'string', maxLength : 64 }, value : { type : ['string', 'number'], description : 'Datum als JJJJ-MM-TT' },
              quellen : { type : 'array', maxItems : 5, items : { type : 'object', additionalProperties : false, required : ['fileId'],
                properties : { fileId : { type : 'string', maxLength : 32 }, seite : { type : 'integer' }, absatz : { type : 'integer' }, tabelle : { type : 'integer' },
                  zeile : { type : 'integer' }, zelle : { type : 'string', maxLength : 12 }, blatt : { type : 'string', maxLength : 100 },
                  bereich : { type : 'string', maxLength : 200 }, zitat : { type : 'string', maxLength : 500 } } } } } } } } } }
];


// ---------- Eingabeprüfung (Schema wird zusätzlich serverseitig erzwungen) ----------

function checkArgs(name, input) {

    const tool = TOOLS.find(t => t.name === name);
    if(!tool) throw new ToolError('Unbekanntes Werkzeug');
    if(typeof input !== 'object' || input === null || Array.isArray(input)) throw new ToolError('Argumente fehlen');

    const props = tool.input_schema.properties;
    for(let key of Object.keys(input)) if(!props[key]) throw new ToolError('Unbekanntes Argument: ' + key);
    for(let key of tool.input_schema.required) if(input[key] === undefined) throw new ToolError('Argument fehlt: ' + key);

    if(input.link !== undefined) parseLink(input.link);
    if(input.query !== undefined && (typeof input.query !== 'string' || input.query.length < 1 || input.query.length > 200)) throw new ToolError('query: 1–200 Zeichen');
    // Nur Form prüfen; welche Workspaces der Nutzer sehen darf, entscheidet FM mit seinem Token
    if(input.wsId !== undefined && (!Number.isInteger(input.wsId) || input.wsId < 1 || input.wsId > 999999)) throw new ToolError('wsId ungültig');
    if(input.depth !== undefined && (!Number.isInteger(input.depth) || input.depth < 1 || input.depth > 3)) throw new ToolError('depth: 1–3');
    if(input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 500)) throw new ToolError('reason zu lang');

    if(input.fields !== undefined) {
        const max = name === 'propose_item' ? 40 : name === 'propose_form_fill' ? 30 : 10;
        if(!Array.isArray(input.fields) || input.fields.length < 1 || input.fields.length > max) throw new ToolError('fields: 1–' + max + ' Einträge');
        for(let f of input.fields) {
            if(typeof f !== 'object' || f === null) throw new ToolError('fields: Objekt erwartet');
            const keys = name === 'propose_change' ? ['fieldId', 'value', 'quellen'] : name === 'propose_form_fill' ? ['fieldId', 'value', 'label'] : ['fieldId', 'value'];
            for(let key of Object.keys(f)) if(!keys.includes(key)) throw new ToolError('fields: unbekanntes Argument ' + key);
            if(typeof f.fieldId !== 'string' || !FIELD_ID.test(f.fieldId)) throw new ToolError('fieldId ungültig');
            if(name === 'propose_item') checkTypedValue(f.value);
            else if(name === 'propose_form_fill') { if(!(typeof f.value === 'boolean' || (typeof f.value === 'number' && Number.isFinite(f.value)) || (typeof f.value === 'string' && f.value.length <= 2000))) throw new ToolError('value ungültig'); if(f.label !== undefined && (typeof f.label !== 'string' || f.label.length > 80)) throw new ToolError('label ungültig'); }
            else if(!['string', 'number'].includes(typeof f.value) || String(f.value).length > 2000) throw new ToolError('value ungültig (max. 2.000 Zeichen)');
            if(f.quellen !== undefined && (!Array.isArray(f.quellen) || f.quellen.length > 5 || f.quellen.some(q => typeof q !== 'object' || q === null || typeof q.fileId !== 'string'))) throw new ToolError('quellen ungültig');
        }
    }
    if(input.transition !== undefined && (typeof input.transition !== 'string' || !input.transition.trim() || input.transition.length > 200)) throw new ToolError('transition: 1–200 Zeichen');
    if(input.status !== undefined && (!Number.isInteger(input.status) || input.status < 100 || input.status > 599)) throw new ToolError('status ungültig');
    if(input.message !== undefined && (typeof input.message !== 'string' || input.message.length > 2000)) throw new ToolError('message: höchstens 2.000 Zeichen');
    if(input.fileId !== undefined && (typeof input.fileId !== 'string' || !/^[a-f0-9]{32}$/.test(input.fileId))) throw new ToolError('fileId ungültig');
    if(input.name !== undefined && (typeof input.name !== 'string' || !/^[a-z0-9-]{1,63}$/.test(input.name))) throw new ToolError('name ungültig');
    if(input.items !== undefined) { if(!Array.isArray(input.items) || input.items.length > 10) throw new ToolError('items: höchstens 10'); input.items.forEach(parseLink); }
    if(input.files !== undefined && (!Array.isArray(input.files) || input.files.length > 5 || input.files.some(f => !/^[a-f0-9]{32}$/.test(String(f))))) throw new ToolError('files ungültig');
    if(input.images !== undefined && (!Array.isArray(input.images) || input.images.length > 5 || input.images.some(i => !i || !FIELD_ID.test(String(i.fieldId)) || !/^[a-f0-9]{32}$/.test(String(i.fileId))))) throw new ToolError('images ungültig');

}

// Typisierte Werte für neue Datensätze (HARM-009): Text, Zahl, true/false, Datum, { link }, [{ link }]
function checkTypedValue(value) {
    const isLink = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && typeof v.link === 'string' && /^\/api\/v3\/[A-Za-z0-9/_.-]{1,200}$/.test(v.link);
    if(typeof value === 'string') { if(value.length > 10000) throw new ToolError('value zu lang (max. 10.000 Zeichen)'); return; }
    if(typeof value === 'number' && Number.isFinite(value)) return;
    if(typeof value === 'boolean') return;
    if(isLink(value)) return;
    if(Array.isArray(value) && value.length <= 20 && value.every(isLink)) return;
    throw new ToolError('value ungültig');
}

function parseLink(link) {
    const m = (typeof link === 'string') ? LINK.exec(link) : null;
    if(!m) throw new ToolError('Ungültiger Item-Link');
    return { wsId : Number(m[1]), dmsId : Number(m[2]) };
}


// ---------- FM-Zugriff ----------

// Autorisierung aus der festen Kopie des Vorgangs (ctx.auth, HARM-019), nie aus der veränderlichen Sitzung
function headers(ctx, accept) {
    const auth = ctx.auth || ctx.req.session.headers;
    const h = {
        'Content-Type'  : 'application/json',
        'Accept'        : accept || 'application/json',
        'X-Tenant'      : ctx.req.app.locals.tenant,
        'token'         : auth.token,
        'Authorization' : auth.Authorization
    };
    if(auth['X-user-id']) h['X-user-id'] = auth['X-user-id'];
    return h;
}

// ctx = { req, signal, fresh : async (force) => boolean }
async function fm(ctx, path, opt = {}) {

    if(!path.startsWith('/api/')) throw new ToolError('Ungültiger Pfad');
    if(ctx.stub) return ctx.stub(path, opt);              // nur test/agent-tools.check.js

    const send = () => axios({
        method  : opt.method || 'get',
        url     : ctx.req.app.locals.tenantLink + path,
        data    : opt.data,
        timeout : 20000,
        signal  : ctx.signal,
        headers : Object.assign(headers(ctx, opt.accept), opt.headers || {})
    });
    const result = (response) => opt.full ? { data : response.data, headers : response.headers, status : response.status } : response.data;

    if(!(await ctx.fresh(false))) throw new ToolError('Sitzung abgelaufen');

    try {
        return result(await send());
    } catch(error) {
        if(error.response?.status !== 401) throw error;
        if(!(await ctx.fresh(true))) throw new ToolError('Sitzung abgelaufen');
        return result(await send());
    }

}


// ---------- Hilfen ----------

function text(value) {
    if(value === null || value === undefined) return '';
    if(typeof value === 'object') return text(value.title ?? value.label ?? value.value ?? '');
    return String(value).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
        .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function isEmpty(value) {
    if(Array.isArray(value)) return value.length === 0;
    return text(value) === '';
}

function itemFields(item) {
    const map = {};
    for(let section of item.sections || []) {
        for(let field of section.fields || []) {
            const id = String(field.__self__ || field.urn || '').split(/[\/.]/).pop();
            map[id] = { value : field.value, title : field.title, type : field.type?.title, sectionId : String(section.link || '').split('/').pop(),
                        isSystemField : field.isSystemField === true, sectionLocked : section.sectionLocked === true };
        }
    }
    return map;
}

function fieldId(def) {
    return String(def.urn || def.__self__ || '').split(/[\/.]/).pop();
}

// wie public/javascripts/contents/item.js isFieldRequired()
function isFieldRequired(def) {
    for(let list of [def.validations, def.fieldValidators]) {
        if(!Array.isArray(list)) continue;
        for(let v of list) if(v.validatorName === 'required' || v.validatorName === 'dropDownSelection') return true;
    }
    return false;
}

function cap(result, maxItems, key) {
    if(key && Array.isArray(result[key]) && result[key].length > maxItems) {
        result[key] = result[key].slice(0, maxItems);
        result.truncated = true;
    }
    let json = JSON.stringify(result);
    if(json.length > MAX_RESULT) {
        // deterministisch kürzen: Listen halbieren, bis es passt
        while(json.length > MAX_RESULT && key && result[key].length > 1) {
            result[key] = result[key].slice(0, Math.floor(result[key].length / 2));
            result.truncated = true;
            json = JSON.stringify(result);
        }
        if(json.length > MAX_RESULT) return { truncated : true, text : json.slice(0, MAX_RESULT) };
    }
    return result;
}

function listOf(data, ...keys) {
    if(Array.isArray(data)) return data;
    for(let key of keys) if(Array.isArray(data?.[key])) return data[key];
    return [];
}

function ref(entry) {
    const item = entry?.item || entry?.linkedItem || entry?.workItem || entry;
    return { title : text(item?.title || entry?.title), link : item?.link || item?.__self__ || '' };
}


// ---------- Werkzeuge ----------

async function searchItems(ctx, { query, wsId }) {
    const q   = encodeURIComponent('*' + query.replace(/[*"]/g, '') + '*');
    let path  = '/api/v3/search-results?limit=25&offset=0&page=1&query=itemDescriptor%3D' + q;
    if(wsId) path += '+AND+(workspaceId%3D' + wsId + ')';
    const data  = await fm(ctx, path) || {};
    const items = listOf(data, 'items').map(i => ({ title : text(i.descriptor), workspace : i.workspaceLongName, link : i.__self__ }));
    return cap({ totalCount : data.totalCount ?? items.length, items, truncated : (data.totalCount ?? 0) > items.length }, 25, 'items');
}

async function getItem(ctx, { link }) {
    const item   = await fm(ctx, link);
    const fields = [];
    for(let [id, f] of Object.entries(itemFields(item))) {
        if(f.type === 'Image' || isEmpty(f.value)) continue;
        let v = text(f.value);
        if(v.length > 300) v = v.slice(0, 300) + ' …';
        fields.push({ id, title : f.title, value : v });
    }
    let result = { title : text(item.title), workspace : text(item.workspace?.title), lifecycle : text(item.lifecycle?.title), workflowState : text(item.currentState?.title),
                   version : text(item.version), link, fields };
    // Item-Gedächtnis (Abschnitt "Harmonia Memory"): eigene Angabe, nicht auf 300 Zeichen gekürzt
    const mem = (ctx.cfg.agent || {}).memoryFields;
    if(mem && mem.summary) {
        const all = itemFields(item);
        const val = (id) => id && all[id] ? text(all[id].value) : '';
        if(val(mem.summary)) result.gedaechtnis = { inhalt : val(mem.summary).slice(0, 4000), quelle : val(mem.source), version : val(mem.version), aktualisiert : val(mem.updated) };
        result.fields = result.fields.filter(f => ![mem.summary, mem.source, mem.version, mem.updated].includes(f.id));
    }
    while(JSON.stringify(result).length > 8000 && result.fields.length > 1) { result.fields = result.fields.slice(0, Math.floor(result.fields.length * 0.75)); result.truncated = true; }
    return result;
}

async function getBom(ctx, { link, depth = 2 }) {
    const { dmsId } = parseLink(link);
    const data  = await fm(ctx, link + '/bom?depth=' + depth + '&revisionBias=release&rootId=' + dmsId, { accept : 'application/vnd.autodesk.plm.bom.bulk+json' }) || {};
    const nodes = listOf(data, 'nodes').map(n => ({ ...ref(n), lifecycle : text(n.item?.lifecycle?.title || n.lifecycle) }));
    const items = nodes.filter(n => n.link !== link);
    return cap({ positions : items.length, items }, 200, 'items');
}

async function getWhereUsed(ctx, { link }) {
    const data   = await fm(ctx, link + '/where-used?depth=10') || {};
    // Ebene steht an den Kanten: bei where-used ist "child" die verwendende Baugruppe (live geprüft 26.11.2026)
    const depthOf = {};
    for(const e of listOf(data, 'edges')) if(e.child && (depthOf[e.child] === undefined || e.depth < depthOf[e.child])) depthOf[e.child] = e.depth;
    const parents = listOf(data, 'nodes').map(n => ({ ...ref(n), depth : depthOf[n.item?.urn] ?? n.depth ?? null })).filter(p => p.link && p.link !== link);
    return cap({ totalCount : data.totalCount ?? parents.length, parents }, 100, 'parents');
}

// /views/2 liefert je Prozess item, workflow-state und last-workflow-history (kein Erstelldatum)
async function getChangeProcesses(ctx, { link }) {
    const data = await fm(ctx, link + '/views/2') || [];
    const processes = listOf(data, 'items', 'linkedItems').map(p => ({
        ...ref(p),
        state        : text(p['workflow-state']?.title || p.item?.currentState),
        lastActivity : p['last-workflow-history']?.created || null
    }));
    return cap({ processes }, 50, 'processes');
}

// Workflow-Verlauf und mögliche nächste Schritte (nur lesen)
async function getWorkflow(ctx, { link }) {
    const [item, history, transitions] = await Promise.all([
        fm(ctx, link),
        fm(ctx, link + '/workflows/1/history').catch(() => null),
        fm(ctx, link + '/workflows/1/transitions').catch(() => null)
    ]);
    const steps = listOf(history, 'history', 'items').map(h => ({
        action  : text(h.workflowTransition?.title || h.action?.title),
        user    : text(h.user?.title),
        created : h.created || null,
        comment : text(h.comments || h.comment).slice(0, 300)
    }));
    const next = listOf(transitions, 'transitions', 'items').map(t => text(t.name || t.title)).filter(Boolean);
    return cap({ state : text(item.currentState?.title), steps, next }, 50, 'steps');
}

// Betroffene Items eines Problem Reports / Change Requests / Change Orders (/views/11)
async function getAffectedItems(ctx, { link }) {
    const data  = await fm(ctx, link + '/views/11') || [];
    const items = listOf(data, 'affectedItems', 'items').map(a => ({ ...ref(a), workspace : text(a.workspace?.title), type : a.type || '' }));
    return cap({ items }, 50, 'items');
}

async function getRelationships(ctx, { link }) {
    const data = await fm(ctx, link + '/views/10') || [];
    const relationships = listOf(data, 'relationships', 'items').map(r => ({
        ...ref(r.item ? r : { item : r.target || r.relatedItem || r }),
        workspace   : text(r.workspace?.title || r.item?.workspace?.title),
        state       : text(r.state?.title || r.currentState?.title),
        description : text(r.description).slice(0, 200)
    }));
    return cap({ relationships }, 50, 'relationships');
}

async function getAttachments(ctx, { link }) {
    const data  = await fm(ctx, link + '/attachments?asc=name', { accept : 'application/vnd.autodesk.plm.attachments.bulk+json' }) || {};
    const files = listOf(data, 'attachments').map(a => ({ name : a.name || a.resourceName, type : text(a.type?.extension || a.type?.fileType || ''), version : a.version ?? a.versionNumber ?? '' }));
    const ext   = (f) => (f.type || String(f.name).split('.').pop()).replace(/^\./, '').toLowerCase();   // Typ zuerst, Dateiname als Ersatz
    const hasViewable = files.some(f => VIEWABLE_EXT.includes(ext(f)) || VIEWABLE_EXT.includes(String(f.name).split('.').pop().toLowerCase()));
    return cap({ hasViewable, files }, 50, 'files');
}

async function getSourcing(ctx, { link }) {
    const data = await fm(ctx, link + '/views/8/suppliers') || [];
    const suppliers = listOf(data, 'suppliers', 'items').map(s => ({ supplier : text(s.supplier?.title || s.title), manufacturer : text(s.manufacturer), mpn : text(s.manufacturerPartNumber) }));
    return cap({ suppliers }, 50, 'suppliers');
}


// ---------- Datenqualität ----------

async function checkDataQuality(ctx, { link }) {

    const { wsId } = parseLink(link);
    const quality  = ctx.cfg.quality || {};
    const wsCfg    = (quality.workspaces || {})[wsId];
    const results  = [];
    const add      = (id, rule, status, severity, evidence, field) => results.push({ id, rule, status, severity, evidence, field });
    const skip     = (id, rule, why) => add(id, rule, 'skipped', 'info', why || 'nicht konfiguriert');

    const [item, defs] = await Promise.all([ fm(ctx, link), fm(ctx, '/api/v3/workspaces/' + wsId + '/fields') ]);
    const fields = itemFields(item);
    const lifecycle = text(item.lifecycle?.title);

    // R1 Pflichtfelder
    const missing = listOf(defs, 'fields').filter(d => d.visibility !== 'NEVER' && isFieldRequired(d) && fields[fieldId(d)] && isEmpty(fields[fieldId(d)].value));
    if(missing.length) add('R1', 'Pflichtfelder leer', 'finding', 'high', missing.map(d => d.name || d.title).join(', '), missing.map(fieldId).join(','));
    else add('R1', 'Pflichtfelder leer', 'ok', 'info', 'alle Pflichtfelder gefüllt');

    if(!wsCfg) {
        for(let [id, rule] of [['R2', 'Kein Viewable'], ['R3', 'Kaufteil ohne Lieferant/Herstellerteil'], ['R4', 'Nicht klassifiziert'], ['R5', 'Freigegeben mit nicht freigegebenen Positionen'], ['R7', 'Beschreibung fehlt']]) skip(id, rule);
    } else {

        // R5 + Basis für R2: flache Gesamtstückliste
        let flat = null;
        if(wsCfg.bomViewId && wsCfg.revisionBias) {
            const { dmsId } = parseLink(link);
            const data = await fm(ctx, link + '/bom-items?revisionBias=' + encodeURIComponent(wsCfg.revisionBias) + '&rootId=' + dmsId + '&viewDefId=' + Number(wsCfg.bomViewId),
                                  { accept : 'application/vnd.autodesk.plm.bom.flat.bulk+json' });
            flat = listOf(data, 'flatItems');
        }

        // R2 Viewable bei Baugruppen
        if(flat === null) skip('R2', 'Kein Viewable', 'BOM-Sicht nicht konfiguriert');
        else if(flat.length === 0) add('R2', 'Kein Viewable', 'ok', 'info', 'keine Stückliste, Regel nicht anwendbar');
        else {
            const att = await getAttachments(ctx, { link });
            if(att.hasViewable) add('R2', 'Kein Viewable', 'ok', 'info', 'Viewable vorhanden');
            else add('R2', 'Kein Viewable', 'finding', 'medium', 'Baugruppe mit ' + flat.length + ' Positionen, aber keine Datei vom Typ ' + VIEWABLE_EXT.join('/'));
        }

        // R3 Kaufteil
        if(!wsCfg.makeBuyField) skip('R3', 'Kaufteil ohne Lieferant/Herstellerteil');
        else {
            const makeBuy = text(fields[wsCfg.makeBuyField]?.value);
            if(!(wsCfg.buyValues || []).map(v => v.toLowerCase()).includes(makeBuy.toLowerCase())) add('R3', 'Kaufteil ohne Lieferant/Herstellerteil', 'ok', 'info', 'kein Kaufteil (' + (makeBuy || 'leer') + ')');
            else {
                // Lieferant gilt als vorhanden, wenn das Feld gefüllt ist ODER der Sourcing-Tab Lieferanten hat (supplierSource 'SOURCING')
                let sourcing = null;
                if(wsCfg.supplierSource === 'SOURCING') { try { sourcing = (await getSourcing(ctx, { link })).suppliers.length; } catch(e) { sourcing = undefined; } }
                const supplierMissing = (!wsCfg.supplierField || isEmpty(fields[wsCfg.supplierField]?.value)) && !(sourcing > 0);
                const gaps = [];
                if(wsCfg.mpnField && isEmpty(fields[wsCfg.mpnField]?.value)) gaps.push(wsCfg.mpnField);
                if(supplierMissing && (wsCfg.supplierField || sourcing !== null)) gaps.push(wsCfg.supplierField || 'Sourcing');
                if(supplierMissing && sourcing === undefined) add('R3', 'Kaufteil ohne Lieferant/Herstellerteil', 'incomplete', 'medium', 'Sourcing nicht lesbar' + (gaps.length ? '; leer: ' + gaps.join(', ') : ''), gaps.join(','));
                else if(gaps.length) add('R3', 'Kaufteil ohne Lieferant/Herstellerteil', 'finding', 'high', 'Kaufteil, leer: ' + gaps.join(', ') + (sourcing === 0 ? '; keine Lieferanten im Sourcing' : ''), gaps.join(','));
                else add('R3', 'Kaufteil ohne Lieferant/Herstellerteil', 'ok', 'info', 'Lieferant und Herstellerteil gesetzt' + (sourcing > 0 ? ' (' + sourcing + ' im Sourcing)' : ''));
            }
        }

        // R4 Klassifizierung
        if(!wsCfg.classification || !wsCfg.classField) skip('R4', 'Nicht klassifiziert');
        else if(isEmpty(fields[wsCfg.classField]?.value)) add('R4', 'Nicht klassifiziert', 'finding', 'medium', wsCfg.classField + ' leer', wsCfg.classField);
        else add('R4', 'Nicht klassifiziert', 'ok', 'info', text(fields[wsCfg.classField].value));

        // R5 Freigabe vs. Positionen
        const released = quality.releasedStates || [];
        if(flat === null) skip('R5', 'Freigegeben mit nicht freigegebenen Positionen', 'BOM-Sicht nicht konfiguriert');
        else if(!released.includes(lifecycle)) add('R5', 'Freigegeben mit nicht freigegebenen Positionen', 'ok', 'info', 'Item nicht freigegeben (' + (lifecycle || 'unbekannt') + '), Regel nicht anwendbar');
        else {
            const max     = quality.maxBomItems || 2000;
            const checked = flat.slice(0, max);
            const open    = checked.filter(f => { const s = text(f.item?.lifecycle?.title || f.lifecycle?.title || f.lifecycle); return s && !released.includes(s); });
            const limit   = quality.fmFlatBomLimit;
            const incomplete = flat.length > max || (limit && flat.length >= limit);
            const unconfirmed = !limit && flat.length >= (quality.unconfirmedFrom || 1000);
            if(open.length) add('R5', 'Freigegeben mit nicht freigegebenen Positionen', 'finding', 'high', open.length + ' Positionen nicht freigegeben: ' + open.slice(0, 10).map(f => text(f.item?.title)).join(', '));
            else if(incomplete) add('R5', 'Freigegeben mit nicht freigegebenen Positionen', 'incomplete', 'medium', 'nur ' + checked.length + ' von ' + flat.length + ' Positionen geprüft');
            else add('R5', 'Freigegeben mit nicht freigegebenen Positionen', 'ok', 'info', checked.length + ' Positionen freigegeben' + (unconfirmed ? '; Vollständigkeit von FM nicht bestätigt' : ''));
            if(open.length && incomplete) results[results.length - 1].evidence += ' (nur ' + checked.length + ' von ' + flat.length + ' geprüft)';
        }

        // R7 Beschreibung
        if(!wsCfg.descriptionField) skip('R7', 'Beschreibung fehlt');
        else {
            const desc = text(fields[wsCfg.descriptionField]?.value);
            const num  = text(fields[wsCfg.numberField]?.value);
            if(!desc || desc === num) add('R7', 'Beschreibung fehlt', 'finding', 'low', desc ? 'Beschreibung = Nummer' : 'Beschreibung leer', wsCfg.descriptionField);
            else add('R7', 'Beschreibung fehlt', 'ok', 'info', 'vorhanden');
        }

    }

    // R6 Offene Change-Prozesse seit N Tagen ohne Workflow-Bewegung (FM liefert kein Erstelldatum, nur den letzten Workflow-Schritt)
    const days  = quality.openProcessDays || 30;
    const label = 'Offene Change-Prozesse über ' + days + ' Tage ohne Bewegung';
    // nur wenn der Workspace den Reiter hat; sonst meldet FM 403 "no access to the given tab" (kein Rechteproblem)
    const tabs  = await workspaceTabs(ctx, wsId);
    if(tabs && !tabs.includes('WORKFLOW_REFERENCES')) skip('R6', label, 'Workspace hat keinen Reiter Change-Prozesse');
    else {
        const cp    = await getChangeProcesses(ctx, { link });
        const open  = cp.processes.filter(p => !/closed|complete|completed|abgeschlossen|released|freigegeben|cancel|rejected|abgelehnt/i.test(p.state));
        const old   = open.filter(p => p.lastActivity && (Date.now() - Date.parse(p.lastActivity)) > days * 86400000);
        if(old.length) add('R6', label, 'finding', 'medium', old.map(p => p.title + ' (' + p.state + ', letzte Bewegung ' + String(p.lastActivity).slice(0, 10) + ')').join(', '));
        else if(open.some(p => !p.lastActivity)) add('R6', label, 'incomplete', 'info', 'für ' + open.filter(p => !p.lastActivity).length + ' Prozesse liefert FM keinen Workflow-Verlauf');
        else add('R6', label, 'ok', 'info', cp.processes.length + ' Prozesse, ' + open.length + ' offen, keiner überfällig');
    }

    // R8 Vorbedingungen der nächsten Workflow-Schritte (PLAN-freigabe.md B11): was fehlt, was wird scheitern
    const r8 = 'Vorbedingungen der nächsten Schritte';
    if(tabs && !tabs.includes('WORKFLOW_ACTIONS')) skip('R8', r8, 'Workspace hat keinen Workflow');
    else {
        try {
            const ready = await require('../../workflow-readiness').readiness(ctx, link, { item });
            const open  = ready.schritte.filter(s => s.status === 'fehlt' || s.status === 'scheitert');
            if(ready.hinweise.length && !ready.schritte.some(s => s.punkte.length)) add('R8', r8, 'skipped', 'info', ready.hinweise.join(' '));
            else if(open.length) add('R8', r8, 'finding', open.some(s => s.status === 'scheitert') ? 'high' : 'medium',
                open.map(s => s.schritt + ': ' + s.punkte.filter(p => p.status === 'fehlt' || p.status === 'scheitert').map(p => p.meldung).join('; ')).join(' | '));
            else add('R8', r8, 'ok', 'info', ready.schritte.length + ' angebotene Schritte ohne offene Vorbedingung');
        } catch(e) { add('R8', r8, 'incomplete', 'info', 'Vorausschau nicht lesbar'); }
    }

    results.sort((a, b) => a.id.localeCompare(b.id));
    // Je Befund die fehlenden Felder, für die Harmonia einen Wert vorschlagen darf (PLAN-vorbefuellen.md V5)
    const editable = ((ctx.cfg.agent || {}).editableFields || {})[wsId] || [];
    for(const r of results) if(r.status === 'finding' && r.field) r.editable = String(r.field).split(',').map(f => f.trim()).filter(f => editable.includes(f));
    return { item : text(item.title), lifecycle, link, results };

}


// ---------- Vorschläge (schreibt nicht) ----------

// Prüft Freigabeliste + Felddefinition, liefert aktuelle Werte und Section-IDs
async function resolveEditable(ctx, link, fieldIds) {

    const { wsId } = parseLink(link);
    const allowed  = ((ctx.cfg.agent || {}).editableFields || {})[wsId];
    if(!Array.isArray(allowed) || !allowed.length) throw new ToolError('Für diesen Workspace sind keine Vorschläge freigegeben');

    const [itemRes, defs] = await Promise.all([ fm(ctx, link, { full : true }), fm(ctx, '/api/v3/workspaces/' + wsId + '/fields') ]);
    const item   = itemRes.data;
    const fields = itemFields(item);
    const byId   = {};
    for(let d of listOf(defs, 'fields')) byId[fieldId(d)] = d;

    const out = {};
    for(let id of fieldIds) {
        const def = byId[id];
        if(!allowed.includes(id))                       throw new ToolError('Feld nicht freigegeben: ' + id);
        if(!def || !fields[id])                          throw new ToolError('Feld unbekannt: ' + id);
        if(def.derived || def.formulaField || def.isSystemField || fields[id].isSystemField || fields[id].sectionLocked || def.editability !== 'ALWAYS' || def.visibility === 'NEVER')
                                                         throw new ToolError('Feld nicht editierbar: ' + id);
        if(!EDIT_TYPES.includes(def.type?.title))        throw new ToolError('Feldtyp nicht unterstützt: ' + id);
        out[id] = { title : def.name || fields[id].title, sectionId : fields[id].sectionId, value : fields[id].value ?? '', type : def.type?.title };
    }
    return { item, out, etag : itemRes.headers?.etag || null };

}

async function proposeChange(ctx, { link, fields, reason }) {
    const ids = fields.map(f => f.fieldId);
    if(new Set(ids).size !== ids.length) throw new ToolError('Feld doppelt');
    const { item, out } = await resolveEditable(ctx, link, ids);
    for(const f of fields) if(out[f.fieldId].type === 'Date' && !isIsoDate(f.value)) throw new ToolError('Datum als JJJJ-MM-TT angeben: ' + f.fieldId);
    return {
        link, item : text(item.title), reason : reason || '',
        fields : fields.map(f => ({ fieldId : f.fieldId, title : out[f.fieldId].title, sectionId : out[f.fieldId].sectionId,
                                    before : out[f.fieldId].value === null ? '' : out[f.fieldId].value, after : f.value, quellen : f.quellen || [] }))
    };
}

function isIsoDate(value) {
    if(typeof value !== 'string' || !ISO_DATE.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === value;
}

// Exakter Vergleich der FM-Darstellung; nur null/undefined gelten als leer (kein Trimmen)
function sameValue(a, b) {
    return String(a ?? '') === String(b ?? '');
}

// Schreibt einen gespeicherten Vorschlag (aufgerufen von POST /agent/apply/:id).
// Liefert FM ein ETag, geht es als If-Match mit (412 -> conflict); sonst ist die Vorher-Prüfung best effort (Plan §5).
async function applyProposal(ctx, proposal) {
    const { out, etag } = await resolveEditable(ctx, proposal.link, proposal.fields.map(f => f.fieldId));
    for(let f of proposal.fields) if(!sameValue(out[f.fieldId].value, f.before)) return { status : 'conflict', field : f.fieldId };
    const sections = {};
    for(let f of proposal.fields) {
        const sectionLink = proposal.link + '/views/1/sections/' + out[f.fieldId].sectionId;
        (sections[sectionLink] = sections[sectionLink] || { link : sectionLink, fields : [] }).fields.push({
            __self__ : proposal.link + '/views/1/fields/' + f.fieldId, title : out[f.fieldId].title, value : f.after });
    }
    if(ctx.check && !ctx.check()) throw new ToolError('Anmeldung oder Gespräch hat gewechselt, nichts gespeichert');
    try {
        await fm(ctx, proposal.link, { method : 'patch', data : { sections : Object.values(sections) }, headers : etag ? { 'If-Match' : etag } : {} });
    } catch(error) {
        if(error.response?.status === 412) return { status : 'conflict', field : null };
        throw error;
    }
    return { status : 'applied', conditional : !!etag };
}

// Nach Fehler/Timeout: Stand in FM feststellen
async function probeProposal(ctx, proposal) {
    const { out } = await resolveEditable(ctx, proposal.link, proposal.fields.map(f => f.fieldId));
    if(proposal.fields.every(f => sameValue(out[f.fieldId].value, f.after)))  return 'applied';
    if(proposal.fields.every(f => sameValue(out[f.fieldId].value, f.before))) return 'pending';
    return 'conflict';
}


// ---------- Ausführen ----------

const RUN = {
    search_items : searchItems, get_item : getItem, get_bom : getBom, get_where_used : getWhereUsed,
    get_change_processes : getChangeProcesses, get_affected_items : getAffectedItems, get_workflow : getWorkflow, get_relationships : getRelationships, get_attachments : getAttachments,
    get_sourcing : getSourcing, check_data_quality : checkDataQuality, propose_change : proposeChange,
    explain_problem : (ctx, input) => require('./explain').explainProblem(ctx, input)
};

// Werkzeuge, die einen Reiter des Workspaces lesen: fehlt der Reiter, Hinweis statt FM-Fehler (403 "no access to the given tab")
const TAB_OF = {
    get_bom : ['BOM_LIST', 'Stückliste'], get_where_used : ['BOM_WHERE_USED', 'Verwendet in'], get_change_processes : ['WORKFLOW_REFERENCES', 'Change-Prozesse'],
    get_affected_items : ['LINKEDITEMS', 'Betroffene Items'], get_relationships : ['RELATIONSHIPS', 'Beziehungen'], get_sourcing : ['SOURCING', 'Lieferanten']
};
const tabCache = new Map();   // wsId -> { tabs, until }

async function workspaceTabs(ctx, wsId) {
    const hit = tabCache.get(wsId);
    if(hit && hit.until > Date.now()) return hit.tabs;
    let tabs = null;
    try { const data = await fm(ctx, '/api/v3/workspaces/' + wsId + '/tabs'); if(Array.isArray(data)) tabs = data.map(tab => tab.workspaceTabName); }
    catch(e) { tabs = null; }   // nicht ermittelbar: Werkzeug wie bisher ausführen
    if(tabs) tabCache.set(wsId, { tabs, until : Date.now() + 10 * 60 * 1000 });
    return tabs;
}

async function runTool(ctx, name, input) {
    checkArgs(name, input);
    if(TAB_OF[name] && input && input.link) {
        const { wsId } = parseLink(input.link);
        const tabs = await workspaceTabs(ctx, wsId);
        if(tabs && !tabs.includes(TAB_OF[name][0])) return { hinweis : 'Dieser Workspace hat keinen Reiter "' + TAB_OF[name][1] + '". Dazu gibt es keine Daten.' };
    }
    return RUN[name](ctx, input);
}

module.exports = { TOOLS, runTool, checkTypedValue, isIsoDate, itemFields, fieldId, listOf, _tabCache : tabCache, checkArgs, parseLink, isFieldRequired, applyProposal, probeProposal, ToolError, text, cap, _fm : fm, _getAttachments : getAttachments };
