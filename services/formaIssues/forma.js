// Forma (früher ACC) Issues API, nur lesend, mit dem Token des angemeldeten Nutzers (Plattform-App muss im Forma-Konto
// eingetragen sein). region: 'US' | 'EMEA' ... (Kopf x-ads-region), aus applications.formaIssues.region.
const axios = require('axios');

const BASE = 'https://developer.api.autodesk.com/construction/issues/v1/projects/';
const ID = /^[0-9a-f-]{36}$/i;

async function getIssue(authorization, projectId, issueId, region) {
    const project = String(projectId || '').replace(/^b\./, '');
    if(!ID.test(project) || !ID.test(String(issueId || ''))) throw new Error('Ungültige Forma-ID');
    const headers = { Authorization : authorization };
    if(region) headers['x-ads-region'] = region;
    const r = await axios.get(BASE + project + '/issues/' + issueId, { headers, timeout : 20000 });
    return summarize(r.data);
}

// Nur, was Liste, Details und Harmonia brauchen; Personen nur als Forma-ID (Namen liefert diese API nicht)
function summarize(i) {
    const text = (v) => v == null || v === '' ? null : String(v).slice(0, 2000);
    return {
        displayId : i.displayId || null, title : text(i.title), description : text(i.description), status : text(i.status),
        dueDate : text(i.dueDate), startDate : text(i.startDate), location : text(i.locationDetails),
        rootCause : text(i.rootCauseTitle || (i.rootCause && i.rootCause.title)), assignedToType : text(i.assignedToType), assigned : !!i.assignedTo,
        createdAt : text(i.createdAt), updatedAt : text(i.updatedAt), closedAt : text(i.closedAt),
        comments : Number(i.commentCount) || 0, attachments : Number(i.attachmentCount) || 0
    };
}

// FM-Felder um Forma-Angaben ergänzen, wo FM leer ist (für die Bewertung)
function merge(issue, forma) {
    if(!forma) return issue;
    const out = Object.assign({}, issue);
    if(!out.description && forma.description) out.description = forma.description;
    if(!out.dueDate && forma.dueDate) out.dueDate = forma.dueDate;
    if(!out.rootCause && forma.rootCause) out.rootCause = forma.rootCause;
    if(!out.assignee && forma.assigned) out.assignee = 'in Forma zugewiesen';
    if(forma.status) out.status = forma.status;
    return out;
}

module.exports = { getIssue, summarize, merge };
