// Forma-Issues aus Fusion Manage: Problemberichte (Rolle problemReports) mit Forma-Verknüpfung (Feld ACC_ISSUE_ID, vom
// ACC-/Forma-Sync gepflegt). Liest nur, immer mit den Rechten des Nutzers (fm = Funktion (path, opt) => data).
// Feld-IDs sind die des Mandanten; sie heißen weiter ACC_*, auch wenn das Produkt jetzt Forma heißt.

const FIELDS = {   // Issue-Eigenschaft -> FM-Feld-ID
    id : 'ACC_ISSUE_ID', project : 'ACC_PROJECT_ID', status : 'ACC_STATUS', assignee : 'ACC_ASSIGNEE',
    description : 'DESCRIPTION', priority : 'PRIORITY', issueType : 'TYPE', impact : 'IMPACT', flag : 'FLAG',
    dueDate : 'TARGET_RESOLUTION_DATE', daysRemaining : 'DAYS_REMAINING', rootCause : 'ROOT_CAUSE', rootCauseCode : 'ROOT_CAUSE_CODE',
    verification : 'PROBLEM_VERIFICATION', technicalAnalysis : 'TECHNICAL_ANALYSIS_COMMENTS',
    capaRequested : 'CAPA_REQUESTED', capa : 'CAPA', crRequested : 'CR_REQUESTED', changeRequest : 'CHANGE_REQUEST',
    wfState : 'WF_CURRENT_STATE', title : 'DESCRIPTOR'
};
const TYPE_IDS = { WF_CURRENT_STATE : 1, DESCRIPTOR : 15 };   // wie getFieldType in routes/plm.js, sonst 0
const MAX = 500;

function value(v) {
    if(v == null) return null;
    if(typeof v === 'object') return v.title || v.label || v.value || null;
    const s = String(v).trim();
    return s ? s.slice(0, 2000) : null;
}

function fromEntries(get, link) {
    const issue = { link };
    for(const [key, fieldId] of Object.entries(FIELDS)) issue[key] = value(get(fieldId));
    return issue;
}

// Zeile aus /api/rest/v1/workspaces/{ws}/items/search
function fromRow(row, wsId) {
    const entries = (row.fields && row.fields.entry) || [];
    const get = (id) => { const e = entries.find(x => x.key === id); return e && e.fieldData ? (e.fieldData.label || e.fieldData.value) : null; };
    return fromEntries(get, '/api/v3/workspaces/' + wsId + '/items/' + row.dmsId);
}

// Item aus GET /api/v3/workspaces/{ws}/items/{id}
function fromItem(item, link) {
    const fields = (item.sections || []).flatMap(s => s.fields || []);
    const get = (id) => {
        if(id === 'DESCRIPTOR') return item.title;
        if(id === 'WF_CURRENT_STATE') return item.currentState && item.currentState.title;
        const f = fields.find(x => String(x.__self__ || '').split('/').pop() === id);
        return f ? f.value : null;
    };
    return fromEntries(get, link);
}

async function listLinked(fm, wsId) {
    const body = {
        pageNo : 1, pageSize : MAX, logicClause : 'AND', sort : [{ fieldID : 'DESCRIPTOR', fieldTypeID : 15, sortAscending : true }],   // FM verlangt eine Sortierung
        fields : Object.values(FIELDS).map(id => ({ fieldID : id, fieldTypeID : TYPE_IDS[id] || 0 })),
        filter : [{ fieldID : 'ACC_ISSUE_ID', fieldTypeID : 0, filterType : { filterID : 21 }, filterValue : '' }]   // 21 = nicht leer
    };
    const data = await fm('/api/rest/v1/workspaces/' + wsId + '/items/search', { method : 'post', data : body });
    return ((data && data.row) || []).map(row => fromRow(row, wsId));
}

async function getOne(fm, link) {
    return fromItem(await fm(link), link);
}

module.exports = { FIELDS, listLinked, getOne, fromRow, fromItem, MAX };
