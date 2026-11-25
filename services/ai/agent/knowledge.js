// Wissen je Mandant für Harmonia (docs/platform/PLAN-harmonia-agentic.md §4.3): aus FM-Metadaten erzeugter Markdown-Text.
// Rein: bekommt die Metadaten, gibt deterministischen Text zurück (sortiert, ohne Zeitstempel), damit Läufe diffbar sind.

// meta = { tenant, roles : { role : wsId }, workspaces : { wsId : { name, tabs : [..], states : [..] | null, required : [{ id, title }] } } }
function build(meta) {
    const lines = ['# Mandant ' + meta.tenant + ' (erzeugt aus Fusion Manage, nicht von Hand ändern)', ''];
    const roleOf = {};
    for(const [role, id] of Object.entries(meta.roles || {})) (roleOf[id] = roleOf[id] || []).push(role);

    lines.push('## Workspaces mit Rolle', '');
    lines.push('| Rolle | ID | Name | Reiter | Workflow-Zustände (ungeordnet) |', '|---|---|---|---|---|');
    const ids = Object.keys(meta.workspaces || {}).map(Number).sort((a, b) => a - b);
    for(const id of ids) {
        const ws = meta.workspaces[id];
        lines.push('| ' + (roleOf[id] || []).sort().join(', ') + ' | ' + id + ' | ' + clean(ws.name) + ' | ' +
            (ws.tabs || []).map(tabLabel).filter(Boolean).join(', ') + ' | ' + (ws.states ? ws.states.map(clean).join(', ') : 'kein Workflow') + ' |');
    }

    const withRequired = ids.filter(id => (meta.workspaces[id].required || []).length);
    if(withRequired.length) {
        lines.push('', '## Pflichtfelder beim Anlegen', '');
        for(const id of withRequired) {
            lines.push('- ' + clean(meta.workspaces[id].name) + ' (' + id + '): ' +
                meta.workspaces[id].required.slice().sort((a, b) => a.id.localeCompare(b.id)).map(f => f.id + ' „' + clean(f.title) + '“').join(', '));
        }
    }
    const withQuality = ids.filter(id => (meta.workspaces[id].quality || []).length);
    if(withQuality.length) {
        lines.push('', '## Felder der Datenqualitäts-Regeln', '');
        for(const id of withQuality) {
            lines.push('- ' + clean(meta.workspaces[id].name) + ' (' + id + '): ' +
                meta.workspaces[id].quality.slice().sort((a, b) => a.rule.localeCompare(b.rule)).map(q => q.rule + ' = ' + q.id + ' „' + clean(q.title) + '“').join(', '));
        }
    }
    lines.push('');
    return lines.join('\n');
}

const TAB_LABELS = {
    ITEM_DETAILS : null, PART_ATTACHMENTS : 'Dateien', BOM_LIST : 'Stückliste', BOM_WHERE_USED : 'Verwendet in', WORKFLOW_REFERENCES : 'Change-Prozesse',
    LINKEDITEMS : 'Betroffene Items', RELATIONSHIPS : 'Beziehungen', WORKFLOW_ACTIONS : 'Workflow', SOURCING : 'Lieferanten', PROJECT_MANAGEMENT : 'Projekt',
    PART_GRID : 'Grid', PART_HISTORY : null, PART_MILESTONES : 'Meilensteine', ACTIONS_NOTIFICATIONS : null, SUPPLIED_PART : 'Gelieferte Teile'
};
function tabLabel(name) { return name in TAB_LABELS ? TAB_LABELS[name] : name; }
function clean(s) { return String(s || '').replace(/[|\r\n]+/g, ' ').trim(); }

module.exports = { build };
