// Freigabe-Assistent der Startseite (docs/platform/PLAN-freigabe.md B1–B6, Stufe S1).
// Einstieg: „Freigeben …“ in „Jetzt zu tun“ (geöffnetes Item), #hm-sel-release (Mehrfachauswahl), „Starten …“ (lco-release).
// Die Ansicht ersetzt in der Mitte Viewer und Stückliste. Geprüft und geschrieben wird nur auf dem Server (/shell/release…).
// Hängt sich an Funktionen aus home.js (homeOpenItem, homeSetSelection, homeShowStart, homeEmbed) an, statt sie zu ändern.

const HOME_REL_MAX = 200;
let homeRel = null;   // { links, pf, operationId, from, busy }

function homeRelOn() { return !!(typeof config !== 'undefined' && config && config.release); }
function homeRelItemWs(link) { return Number(String(link || '').split('/')[4]) === Number(common.workspaceIds.items); }

(function() {
    const openItem = homeOpenItem, setSelection = homeSetSelection, showStart = homeShowStart, embed = homeEmbed;
    homeOpenItem = function(link, via) { if(homeRel) { const same = link === homeLink; homeReleaseClose(); if(same) return; } openItem(link, via); $('#hm-release-open').toggleClass('hidden', !(homeRelOn() && homeRelItemWs(link))); };
    homeShowStart = function(via) { if(homeRel) homeReleaseHide(); showStart(via); homeReleaseLoadOps(); };
    homeEmbed = function(url, title) { if(homeRel) homeReleaseHide(); embed(url, title); };
    homeSetSelection = function(selection) {
        setSelection(selection);
        $('#hm-sel-release').toggleClass('hidden', !(homeRelOn() && homeSelection && homeRelItemWs(homeSelection.link)));
    };
})();

$(function() {
    if(!homeRelOn()) return;
    $('#hm-release-open').on('click', function() { if(homeLink) homeReleaseOpen([homeLink]); });
    $('#hm-sel-release').on('click', function() {
        const list = (homeMulti.length ? homeMulti : [homeSelection]).filter(Boolean).map(function(s) { return s.link; });
        homeReleaseOpen(list);
    });
    $('#hm-release-back').on('click', homeReleaseClose);
    $('#hm-release-check').on('click', function() { homeReleaseCheck(); });
    $('#hm-release-children').on('change', function() { homeReleaseCheck(); });
    $('#hm-release-go').on('click', homeReleaseGo);
    $('#hm-brief-release').on('click', function() { homeReleaseOpen([]); });
    $('#hm-release-open').toggleClass('hidden', !(homeLink && homeRelItemWs(homeLink)));
    homeReleaseLoadOps();
    if(urlParameters.release && homeLink) homeReleaseOpen([homeLink]);
});

function homeReleaseOpen(links) {
    links = [...new Set(links)];
    if(links.length > HOME_REL_MAX) return showErrorMessage(shellT('Zu viele Teile', 'Too many parts'), shellT('Höchstens ' + HOME_REL_MAX + ' Teile auf einmal freigeben (markiert: ' + links.length + ').', 'Release at most ' + HOME_REL_MAX + ' parts at once (selected: ' + links.length + ').'));
    if(typeof homeCloseEmbed === 'function') homeCloseEmbed();
    homeRel = { links, pf : null, operationId : crypto.randomUUID(), from : $('#hm-item').hasClass('hidden') ? 'start' : 'item' };
    $('#hm-empty, #hm-item').addClass('hidden');
    $('#hm-release').removeClass('hidden');
    $('#hm-release-ops').empty();
    homeReleaseLoadOps();
    if(links.length) homeReleaseCheck();
    else { $('#hm-release-table, #hm-release-form').empty(); $('#hm-release-summary').text(shellT('Offene Freigaben', 'Open releases')); $('#hm-release-go').prop('disabled', true); }
}

function homeReleaseHide() { $('#hm-release').addClass('hidden'); homeRel = null; }

function homeReleaseClose() {
    const from = homeRel && homeRel.from;
    homeReleaseHide();
    if(from === 'item' && homeLink) $('#hm-item').removeClass('hidden'); else $('#hm-empty').removeClass('hidden');
}

// Vorprüfung auf dem Server (nur lesend); jede neue Vorprüfung bekommt eine neue operationId
function homeReleaseCheck(note) {
    const rel = homeRel;
    if(!rel || !rel.links.length) return;
    rel.pf = null; rel.operationId = crypto.randomUUID();
    $('#hm-release-table, #hm-release-form').empty();
    $('#hm-release-go').prop('disabled', true);
    $('#hm-release-hint').text('');
    $('#hm-release-summary').removeClass('hm-rel-error').text((note ? note + ' ' : '') + shellT('Prüfe ' + rel.links.length + (rel.links.length === 1 ? ' Teil' : ' Teile') + ' und ihre Stücklisten …', 'Checking ' + rel.links.length + ' part(s) and their BOMs …'));
    $.ajax({ url : '/shell/release/preflight', method : 'POST', contentType : 'application/json',
             data : JSON.stringify({ links : rel.links, includeChildren : $('#hm-release-children').prop('checked') }) })
        .done(function(pf) { if(homeRel !== rel) return; rel.pf = pf; homeReleaseRender(); })
        .fail(function(xhr) {
            if(homeRel !== rel) return;
            const r = xhr.responseJSON || {};
            $('#hm-release-summary').addClass('hm-rel-error').text(r.error || shellT('Prüfung nicht möglich', 'Check failed') + ' (' + xhr.status + ')');
            if(typeof homeWhyButton === 'function') homeWhyButton({ link : rel.links[0], action : 'Freigabe prüfen', status : xhr.status, message : r.error }).appendTo('#hm-release-summary');
        });
}

// Gleiche Regel wie services/release.js decide(): abgewählte oder gesperrte unfreigegebene Kinder sperren ihre Eltern
function homeReleaseDecide(pf, excluded) {
    const ex = new Set(excluded), by = {}, blocked = {};
    pf.items.forEach(function(i) { by[i.link] = i; if(!ex.has(i.link)) { const b = i.findings.find(function(f) { return f.level === 'block'; }); if(b) blocked[i.link] = b.text; } });
    let changed = true;
    while(changed) {
        changed = false;
        for(const e of pf.edges) {
            const p = e[0], c = e[1];
            if(ex.has(p) || blocked[p] || !by[p]) continue;
            const child = by[c] || pf.outside[c] || {};
            if(!pf.openStates.includes(child.state)) continue;
            const why = !by[c] ? 'nicht in der Freigabe' : ex.has(c) ? 'abgewählt' : blocked[c] ? 'gesperrt' : null;
            if(why) { blocked[p] = 'Unfreigegebenes Kind ' + (child.title || c) + ' ' + why; changed = true; }
        }
    }
    const final = pf.items.filter(function(i) { return !ex.has(i.link) && !blocked[i.link]; });
    return { final, blocked, way : final.some(function(i) { return pf.changeStates.includes(i.state); }) ? 'change' : 'initial' };
}

function homeReleaseRender() {
    const pf = homeRel.pf;
    const table = $('#hm-release-table').empty();
    const head = $('<tr></tr>').appendTo($('<thead></thead>').appendTo(table));
    for(const h of ['', shellT('Item', 'Item'), shellT('Zustand', 'State'), shellT('Übergang → Ziel', 'Transition → target'), shellT('Revision', 'Revision'), shellT('Befunde', 'Findings')]) $('<th></th>').text(h).appendTo(head);
    const body = $('<tbody></tbody>').appendTo(table);
    for(const i of pf.items) {
        const row = $('<tr></tr>').attr('data-link', i.link).appendTo(body);
        // Items mit blockierendem Befund (z. B. offener Change-Prozess) sind standardmäßig ausgelassen (B2, Inspektion 2)
        $('<input type="checkbox" class="hm-rel-take">').prop('checked', !i.findings.some(function(f) { return f.level === 'block'; })).attr('aria-label', shellT('Mitnehmen: ', 'Include: ') + i.title).appendTo($('<td></td>').appendTo(row));
        const name = $('<td></td>').appendTo(row);
        $('<button type="button" class="hm-link hm-rel-name"></button>').text(i.title).attr('title', i.title).appendTo(name).on('click', function() { homeOpenItem(i.link); });
        if(!i.start) $('<span class="hm-note"></span>').text(' ' + shellT('aus Stückliste', 'from BOM')).appendTo(name);
        $('<td></td>').text(i.state || '–').appendTo(row);
        $('<td></td>').text(i.transition ? i.transition + ' → ' + (i.target || '?') : '–').appendTo(row);
        const rev = $('<td class="hm-rel-revcell"></td>').appendTo(row);
        $('<span></span>').text((i.from || 'w') + ' → ').appendTo(rev);
        $('<input type="text" class="hm-rel-rev" maxlength="3" spellcheck="false">').val(i.proposal || '').attr('data-proposal', i.proposal || '')
            .prop('disabled', !i.proposal || !i.historyComplete).attr('data-locked', (!i.proposal || !i.historyComplete) ? '1' : null).attr('aria-label', shellT('Revision für ', 'Revision for ') + i.title)
            .attr('title', i.historyComplete ? shellT('Vorschlag ' + i.proposal + '; änderbar (Großbuchstaben, nach ' + (i.from || 'w') + ')', 'Proposal ' + i.proposal) : shellT('Historie nicht lesbar: nur der Vorschlag', 'History not readable: proposal only'))
            .appendTo(rev);
        const notes = $('<td class="hm-rel-notes"></td>').appendTo(row);
        for(const f of i.findings) $('<div></div>').addClass(f.level === 'block' ? 'hm-rel-block' : 'hm-rel-hint').text(f.text).appendTo(notes);
    }
    body.on('change', '.hm-rel-take', homeReleaseUpdate);
    body.on('input', '.hm-rel-rev', function() { this.value = this.value.toUpperCase(); homeReleaseUpdate(); });

    const form = $('#hm-release-form').empty();
    for(const f of pf.fields) {
        const id = 'hm-rel-f-' + f.id;
        $('<label></label>').attr('for', id).text(f.title + (f.required ? ' *' : '')).appendTo(form);
        const text = ['Single Line Text', 'Paragraph', 'Paragraph w/o Line Breaks'].includes(f.type);
        const input = !text ? $('<span class="hm-note"></span>').text(shellT('Feldtyp ' + f.type + ' bitte in Fusion Manage pflegen', 'Field type not supported here'))
            : $(f.type === 'Paragraph' ? '<textarea rows="2"></textarea>' : '<input type="text">').attr('id', id).attr('data-field', f.id).attr('maxlength', f.id === 'TITLE' ? 70 : 4000);
        if(f.id === 'TITLE') input.attr('placeholder', pf.defaultTitle);
        if(!text && f.required) input.attr('data-unsupported', '1');
        input.appendTo(form).on('input', homeReleaseUpdate);
    }
    homeReleaseUpdate();
}

function homeReleaseState() {
    const pf = homeRel.pf;
    const excluded = [], overrides = {}, bad = [];
    $('#hm-release-table tbody tr').each(function() {
        const link = $(this).attr('data-link');
        if(!$(this).find('.hm-rel-take').prop('checked')) excluded.push(link);
        const input = $(this).find('.hm-rel-rev'), v = input.val(), prop = input.attr('data-proposal');
        const ok = !v || /^[A-Z]{1,3}$/.test(v);
        input.toggleClass('invalid', !ok).toggleClass('hm-rel-dev', !!v && v !== prop);
        if(v && v !== prop) { overrides[link] = v; if(!ok) bad.push(link); }
    });
    const fields = {};
    $('#hm-release-form [data-field]').each(function() { const v = $(this).val().trim(); if(v) fields[$(this).attr('data-field')] = v; });
    const missing = pf.fields.filter(function(f) { return f.required && !fields[f.id]; }).map(function(f) { return f.title; });
    return { excluded, overrides, fields, bad, missing };
}

function homeReleaseUpdate() {
    const pf = homeRel && homeRel.pf;
    if(!pf) return;
    const s = homeReleaseState();
    const d = homeReleaseDecide(pf, s.excluded);
    $('#hm-release-table tbody tr').each(function() {
        const link = $(this).attr('data-link'), why = d.blocked[link];
        $(this).toggleClass('hm-rel-blocked', !!why).toggleClass('hm-rel-out', s.excluded.includes(link));
        $(this).find('.hm-rel-lock').remove();
        if(why && !pf.items.find(function(i) { return i.link === link; }).findings.some(function(f) { return f.text === why; })) $('<div class="hm-rel-block hm-rel-lock"></div>').text(why).appendTo($(this).find('.hm-rel-notes'));
    });
    const counts = {};
    d.final.forEach(function(i) { const k = (i.target || '?'); counts[k] = (counts[k] || 0) + 1; });
    const nBlocked = Object.keys(d.blocked).length;
    const way = d.way === 'change' ? shellT('Änderung', 'Change') : shellT('Erstfreigabe', 'Initial release');
    $('#hm-release-summary').removeClass('hm-rel-error').text(way + ': ' + d.final.length + shellT(' von ', ' of ') + pf.items.length + shellT(' Items werden freigegeben', ' items will be released')
        + (Object.keys(counts).length ? ' (' + Object.entries(counts).map(function(e) { return e[1] + ' → ' + e[0]; }).join(', ') + ')' : '')
        + (nBlocked ? ' · ' + nBlocked + shellT(' gesperrt', ' blocked') : '') + (s.excluded.length ? ' · ' + s.excluded.length + shellT(' abgewählt', ' excluded') : '')
        + ' · ' + shellT('geprüft in ', 'checked in ') + (pf.ms / 1000).toFixed(1) + ' s');
    let hint = '';
    if(d.way === 'change' && pf.changeLocked) hint = pf.changeLocked;
    else if(!pf.complete) hint = shellT('Stückliste nicht vollständig bestätigt, es wird nicht geschrieben.', 'BOM completeness not confirmed.');
    else if(!d.final.length) hint = shellT('Kein freigabefähiges Item übrig.', 'No releasable item left.');
    else if(s.bad.length) hint = shellT('Revision: 1–3 Großbuchstaben.', 'Revision: 1–3 capital letters.');
    else if(s.missing.length) hint = shellT('Pflichtfeld fehlt: ', 'Required: ') + s.missing.join(', ');
    else if($('#hm-release-form [data-unsupported]').length) hint = shellT('Ein Pflichtfeld lässt sich hier nicht pflegen.', 'A required field cannot be set here.');
    $('#hm-release-hint').text(hint || shellT('Legt eine Lean Change Order an, trägt die Items mit Übergang und Revision ein und gibt direkt frei.', 'Creates a Lean Change Order and releases directly.'));
    $('#hm-release-go').prop('disabled', !!hint || !!homeRel.busy);
}

function homeReleaseGo() {
    const rel = homeRel;
    if(!rel || !rel.pf || rel.busy) return;
    const s = homeReleaseState();
    rel.busy = true;
    $('#hm-release-go').prop('disabled', true);
    $('#hm-release-table input, #hm-release-form [data-field], #hm-release-children, #hm-release-check').prop('disabled', true);
    const card = homeReleaseCard(rel.pf.preflightId);
    card.find('.hm-rel-op-state').text(shellT('Wird in Fusion Manage ausgeführt … (bis zu einigen Minuten)', 'Running in Fusion Manage …'));
    $.ajax({ url : '/shell/actions/release', method : 'POST', contentType : 'application/json',
             data : JSON.stringify({ operationId : rel.operationId, preflightId : rel.pf.preflightId, excluded : s.excluded, revisionOverrides : s.overrides, fields : s.fields }) })
        .done(function(op) { homeReleaseShowOp(card, op); })
        .fail(function(xhr) {
            const r = xhr.responseJSON || {};
            card.remove();
            if(homeRel !== rel) return;
            rel.busy = false;
            $('#hm-release-children, #hm-release-check').prop('disabled', false);
            if(r.reload) return homeReleaseCheck(r.error + '.');
            $('#hm-release-table input:not([data-locked]), #hm-release-form [data-field]').prop('disabled', false);
            homeReleaseUpdate();
            const text = (r.error || 'Fehler ' + xhr.status) + (r.missing ? ': ' + r.missing.map(function(m) { return m.title; }).join(', ') : '');
            $('#hm-release-hint').text(text);
            if(typeof homeWhyButton === 'function') homeWhyButton({ link : rel.links[0], action : 'Freigeben', status : xhr.status, message : text }).appendTo('#hm-release-hint');
        });
}

// ---------- Karten der Release-Operationen (B6 Zustände) ----------

const HOME_REL_LABELS = {
    reserved : 'Noch nicht ausgeführt', creating : 'Anlage wird geprüft', created : 'Items werden eingetragen', 'items-linked' : 'Übergänge werden gesetzt',
    'transitions-set' : 'Revisionen werden gesetzt', 'revisions-set' : 'Bereit zum Weiterschalten', 'transition-pending' : 'Wird bestätigt …',
    submitted : 'Bei Freigebern', approved : 'Freigegeben', failed : 'Fehlgeschlagen', 'needs-review' : 'Bitte prüfen'
};

function homeReleaseCard(id) {
    let card = $('#hm-release-ops .hm-rel-op[data-id="' + id + '"]');
    if(!card.length) card = $('<div class="hm-rel-op"></div>').attr('data-id', id).prependTo('#hm-release-ops');
    card.empty();
    $('<strong class="hm-rel-op-state"></strong>').appendTo(card);
    return card;
}

function homeReleaseShowOp(card, op) {
    card = homeReleaseCard(op.preflightId);
    card.toggleClass('approved', op.status === 'approved').toggleClass('problem', ['failed', 'needs-review'].includes(op.status));
    card.find('.hm-rel-op-state').text(HOME_REL_LABELS[op.status] || op.status);
    if(op.title) $('<span></span>').text(op.title.replace(/\s*\[R-[0-9a-f]{8}\]$/, '')).appendTo(card);
    if(op.lco) $('<button type="button" class="hm-link"></button>').text(op.lcoTitle ? op.lcoTitle.split(' - ')[0] : shellT('Lean Change Order', 'Lean Change Order')).attr('title', shellT('Lean Change Order öffnen', 'Open Lean Change Order')).appendTo(card).on('click', function() { homeOpenItem(op.lco); });
    // Zielzustände getrennt bestätigt (Abnahme 3a)
    const groups = {};
    for(const i of op.items || []) { const k = i.target + ' ' + i.revision; groups[k] = groups[k] || { n : 0, ok : 0 }; groups[k].n++; if(i.released === 'confirmed') groups[k].ok++; }
    const parts = Object.entries(groups).map(function(e) { return e[1].ok + '/' + e[1].n + ' ' + e[0]; });
    if(parts.length) $('<span class="hm-note"></span>').text(shellT('bestätigt: ', 'confirmed: ') + parts.join(' · ')).appendTo(card);
    if(op.message) $('<div class="hm-rel-op-msg"></div>').text(op.message).appendTo(card);
    if(op.message && typeof homeWhyButton === 'function') homeWhyButton({ link : op.lco || (op.items[0] || {}).link || homeLink, action : 'Freigeben', message : op.message }).appendTo(card);
    const act = function(label, mode, title) {
        $('<button type="button" class="hm-keep"></button>').text(label).attr('title', title || '').appendTo(card).on('click', function() {
            $(this).prop('disabled', true);
            card.find('.hm-rel-op-state').text(shellT('Läuft …', 'Running …'));
            $.post('/shell/release/' + op.preflightId + '/' + mode).done(function(next) { homeReleaseShowOp(card, next); })
                .fail(function(xhr) { card.find('.hm-rel-op-state').text((xhr.responseJSON || {}).error || 'Fehler ' + xhr.status); });
        });
    };
    if(op.status === 'needs-review') act(shellT('Erneut prüfen', 'Check again'), 'recheck', shellT('Liest den Stand in Fusion Manage neu, schreibt nichts', 'Reads again, writes nothing'));
    else if(op.status === 'transition-pending') act(shellT('Aktualisieren', 'Refresh'), 'retry', shellT('Liest das Ergebnis nach, schaltet nicht erneut', 'Reads the result, does not transition again'));
    else if(op.status !== 'approved' && op.status !== 'submitted') act(shellT('Nachholen', 'Resume'), 'retry', shellT('Führt nur fehlende Schritte aus', 'Runs only missing steps'));
    if(op.status === 'approved' && homeRel && homeRel.pf && homeRel.pf.preflightId === op.preflightId) $('#hm-release-hint').text(shellT('Freigegeben. Für weitere Teile „Neu prüfen“.', 'Released.'));
    if(homeRel && homeRel.pf && homeRel.pf.preflightId === op.preflightId) { homeRel.busy = false; $('#hm-release-children, #hm-release-check').prop('disabled', false); }
}

// Offene Freigaben (auch nach Neuladen oder Neustart): Karten in der Ansicht, Knopf auf der leeren Startseite
function homeReleaseLoadOps() {
    if(!homeRelOn()) return;
    $.get('/shell/release').done(function(r) {
        const ops = (r && r.operations) || [];
        $('#hm-brief-release').toggleClass('hidden', !ops.length).text(shellT('Offene Freigaben (' + ops.length + ')', 'Open releases (' + ops.length + ')'));
        if(homeRel) for(const op of ops) if(!$('#hm-release-ops .hm-rel-op[data-id="' + op.preflightId + '"]').length) homeReleaseShowOp(null, op);
    });
}
