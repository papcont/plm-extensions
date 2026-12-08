// Variant BOM Editor - Phase 1 skeleton.
// Loads config, resolves the working workspace/BOM view, opens the launched item.
// Variant logic (swap node, upward propagation, fingerprint dedup) lands in phases 2-4.

let vb = {
    ws        : { id : '', bomView : '' },   // resolved item workspace + BOM view name
    fieldIds  : {},                          // NUMBER / VARIANT_ALLOWED / BOM_FINGERPRINT
    itemLink  : '',                          // '/api/v3/workspaces/<wsId>/items/<dmsId>'
    root      : null,                        // launched assembly { link, number, variantAllowed }
    selected  : null,                        // BOM node currently being replaced
    materials : null,                        // cached material picklist labels (Phase 8)
    flagged   : null,                        // { dmsId: true } of VARIANT_ALLOWED items (gates node selection)
    articles  : null,                        // { dmsId: ARTIKELNUMMER } of the whole workspace (fingerprint identity)
    variants  : null,                        // { dmsId: { base, material } } of all generated items (order BOM)
    executions: null,                        // { dmsId: { article: slot } } from GEN-TITLE1..4 (difference to APplus)
    slots     : null,                        // { dmsId: [Ausführung] } with GEN-WERK etc., loaded with executions (assembly-level selection)
    diffParts : null,                        // { tone: [partNumber] } of the difference shown, repainted once the model is there
    lastDiff  : null,                        // { head, levels } of the comparison shown (standard variant)
    importHead: null,                        // APplus head the pending swaps adopt as a standard variant
    history   : [],                          // [{ link, title }] assemblies opened before, for the back button
    swaps     : {}                         // edgeId -> { mode, fromLink, fromTitle, toLink/material, row }
};


$(document).ready(function() {

    vb.ws.id     = config.workspaceItems.workspaceId || common.workspaceIds.items;
    vb.ws.bomView = config.workspaceItems.bomViewName || common.workspaces.items.defaultBOMView;
    vb.fieldIds  = config.fieldIds;

    appendOverlay(true);
    setUIEvents();

    loadMaterials();

    getFeatureSettings('variants-bom', [], function() {

        if(isBlank(dmsId)) {
            $('#header-subtitle').html('Baugruppe wählen');
            vbOpenSearch();
        } else {
            vb.itemLink = '/api/v3/workspaces/' + wsId + '/items/' + dmsId;
            openAssembly(vb.itemLink);
        }

    });

});


function setUIEvents() {

    $('#button-save').click(function() {
        if($(this).hasClass('disabled')) return;
        saveVariant();
    });

    $('#button-toggle-details').click(function() {
        $('body').toggleClass('no-details');
        $(this).toggleClass('filled');
    });

    $('#button-toggle-viewer').click(function() {
        let off = !$('body').hasClass('viewer-off');
        $('body').toggleClass('viewer-off', off);
        $(this).toggleClass('filled', !off);
    });

    // Expired Autodesk session: the /plm routes still answer 200, but with status 401 inside and no data, the
    // APplus routes answer 401. Code that expects data then fails mid-way and the spinner never stops. One place
    // for all requests: stop the spinner and say what to do.
    $(document).ajaxComplete(function(e, xhr) {
        let r = xhr.responseJSON;
        if(xhr.status !== 401 && !(r && r.status === 401)) return;
        vbSessionExpired();
    });

    // Back from the APplus views to the variant editing (the right panel's start view), no position selected.
    $('#button-variants').click(function() { vbClearDiffMarks(); vbShowItemPlaceholder(); });

    // Esc = Auswahl aufheben (Philipp 08.12.), not while a dialog is open.
    $(document).keydown(function(e) { if(e.key === 'Escape' && vb.selected && !$('.dialog:visible').length) vbShowItemPlaceholder(); });

    // The viewer canvas keeps its old size when its column changes (comparison panel, toggles): redraw it.
    new ResizeObserver(() => viewerResize(0)).observe(document.getElementById('viewer'));

    $('#button-filter-variants').click(function() {
        let on = !$('body').hasClass('variant-filter');
        $('body').toggleClass('variant-filter', on);
        $(this).toggleClass('filled', on);
        // Expand the tree first: a variant-bearing part below a collapsed (and now hidden) common assembly stayed invisible.
        if(on) ensureVariantFlags(function() { expandAllNodes('bom'); vbHighlightVariantParts(true); vbPaintDiff(); });
        else { vbHighlightVariantParts(false); vbPaintDiff(); }   // comparison colours again, filtered or not
    });

    $('#button-open').click(function() { vbOpenSearch(); });
    $('#button-back').click(function() { vbBack(); });

    $('#button-order-bom').click(function() { vbOrderBom(vbShowApplus); });

}


// Save progress like the MBOM editor's "Saving Changes" (framework classes .step*): one bar per kind of item.
// A large plant needs a minute and more for its variants, a bare spinner for that long reads as a hang.
// The framework's showSaveDialog() counts marked table rows; the editor works with data, so it has its own.
function vbSaveDialog(steps) {
    let dialog = $('#vb-save-dialog');
    if(dialog.length === 0) {
        dialog = $('<div></div>').appendTo('body').addClass('dialog').attr('id', 'vb-save-dialog')
            .css({ width : '660px', height : '470px', left : 'calc(50% - 330px)', top : 'calc(50% - 235px)' });
        $('<div></div>').appendTo(dialog).addClass('dialog-header').text('Variante speichern');
        $('<div></div>').appendTo(dialog).addClass('dialog-content');
        let footer = $('<div></div>').appendTo(dialog).addClass('dialog-footer');
        $('<div></div>').appendTo(footer).addClass('button').attr('id', 'vb-save-close')
            .css({ float : 'unset', margin : 'auto', width : '50%' }).text('Schließen')
            .click(function() {
                if($(this).hasClass('disabled')) return;
                dialog.hide();
                $('#overlay-processing').show();
                $('#overlay').hide();
            });
    }
    let content = dialog.find('.dialog-content').html('');
    for(let s of steps) {
        let row = $('<div></div>').appendTo(content).addClass('step').attr('id', 'vb-step-' + s.id).attr('data-count', s.count);
        $('<div></div>').appendTo(row).addClass('step-label').text(s.label);
        $('<div></div>').appendTo($('<div></div>').appendTo(row).addClass('step-progress')).addClass('step-bar');
        $('<div></div>').appendTo(row).addClass('step-counter').text('0 von ' + s.count);
    }
    content.children().first().addClass('in-work');
    $('<div></div>').appendTo(content).addClass('vb-save-result').css({ marginTop : '16px' });
    dialog.find('#vb-save-close').addClass('disabled').removeClass('default');
    appendOverlay(false);
    $('#overlay-processing').hide();   // the dialog shows the progress, not the spinner
    dialog.show();
}

// Step id has done of its count; note (e.g. the assembly just built) goes behind the counter.
function vbSaveStep(id, done, note) {
    let row   = $('#vb-step-' + id);
    let count = Number(row.attr('data-count')) || 0;
    row.addClass('in-work').prevAll().removeClass('in-work');
    row.find('.step-bar').css('width', (count ? done * 100 / count : 0) + '%');   // nothing to do: empty bar, as in the MBOM editor
    row.find('.step-counter').text(done + ' von ' + count).attr('title', note || '');
}

function vbSaveStepDone(id) {
    let row = $('#vb-step-' + id);
    vbSaveStep(id, Number(row.attr('data-count')) || 0);
    row.removeClass('in-work').next().addClass('in-work');
}

// Result line and, per resulting item ({ link, title }), a way to open it in Fusion Manage or in the editor.
function vbSaveDialogDone(text, entries) {
    let dialog = $('#vb-save-dialog');
    let result = dialog.find('.vb-save-result').text(text);
    dialog.find('.step').removeClass('in-work');
    dialog.find('#vb-save-close').removeClass('disabled').addClass('default');
    for(let e of entries || []) {
        vbRecentAdd('saved', e.link, e.title);
        let row = vbVariantLine(result, e.title);
        $('<div></div>').appendTo(row).addClass('button vb-btn-small').text('In Fusion Manage').click(() => openItemByLink(e.link));
        $('<div></div>').appendTo(row).addClass('button vb-btn-small').text('Im Editor').click(() => vbOpenInNewTab(e.link));
    }
}

// Recently used in this browser, like Recently Viewed in Fusion Manage but only for this editor: the opened
// assemblies and the saved variants, newest first, at most 8 each.
function vbRecentRead(kind) {
    try { return JSON.parse(localStorage.getItem('vb-recent-' + kind + '-' + vb.ws.id)) || []; } catch(e) { return []; }
}
function vbRecentAdd(kind, link, title) {
    let list = [ { link : link, title : title, at : Date.now() } ].concat(vbRecentRead(kind).filter(r => r.link !== link)).slice(0, 8);
    try { localStorage.setItem('vb-recent-' + kind + '-' + vb.ws.id, JSON.stringify(list)); } catch(e) { /* storage off: no list */ }
}
function vbRecentList(elem, kind, label, empty) {
    let list = vbRecentRead(kind);
    $('<div></div>').appendTo(elem).addClass('vb-start-heading').text(label);
    if(!list.length) { $('<div></div>').appendTo(elem).addClass('vb-cmp-source').text(empty); return; }
    let tiles = $('<div></div>').appendTo(elem).addClass('tiles list xs');
    for(let r of list) {
        let when = new Date(r.at).toLocaleString('de-DE', { dateStyle : 'short', timeStyle : 'short' });
        let tile = genSingleTile({ link : r.link, title : vbCleanTitle(r.title), subtitle : when, tileIcon : 'icon-product' }).appendTo(tiles)
            .click(function() { appendOverlay(false); openAssembly(r.link); });
        vbTileImage(tile, r.link);
    }
}

// A tile's picture: the product icon at once, the item's image (first image field) once its details are there.
function vbTileImage(tile, link) {
    appendImageFromCache(tile.find('.tile-image'), {}, { link : link, icon : 'icon-product', replace : true });
    $.get('/plm/details', { link : link }, function(d) {
        let imageLink = d.data ? getFirstImageFieldValue(d.data.sections) : '';
        if(imageLink) appendImageFromCache(tile.find('.tile-image'), {}, { link : link, imageLink : imageLink, icon : 'icon-product', replace : true });
    });
}

// Highest changed assembly of every branch below a stopped node: where the variants of a save end.
function vbBranchTops(node) {
    let tops = [];
    for(let c of node.children || []) tops = tops.concat(c._changed ? [ c ] : vbBranchTops(c));
    return tops;
}

// The right panel shows one of three views: highlight its header button like a tab.
function vbSetView(id) {
    $('#button-variants, #button-order-bom, #button-applus-check').removeClass('filled');
    $('#' + id).addClass('filled');
}

function vbSessionExpired() {
    $('#vb-save-dialog').hide();
    $('#overlay-processing').show();
    $('#overlay').hide();
    if(vb.sessionExpired) return;   // one message, not one per failed request
    vb.sessionExpired = true;
    showErrorMessage('Anmeldung abgelaufen', 'Bitte die Seite neu laden (F5) und neu anmelden. Nicht gespeicherte Auswahlen gehen dabei verloren.');
}

// Entry search: pick any item in the item workspace to open for editing. Mounted when the app
// is launched without a dmsId, and re-openable via the header "Open Item" button. Same search
// panel as the replace picker - click a result -> openAssembly(link).
function vbOpenSearch() {

    // Leaving the opened assembly: its unsaved choices would be lost, so ask first. Then nothing of it stays
    // behind - no choices, no title, no colours and no model of the old machine in the viewer.
    if(Object.keys(vb.swaps).length && !confirm('Nicht gespeicherte Auswahlen verwerfen und eine andere Baugruppe öffnen?')) return;
    vb.swaps      = {};
    vb.importHead = null;
    vb.root       = null;
    vb.history    = [];
    vbBackButton();
    $('#button-save').addClass('disabled');
    vbClearDiffMarks();
    $('#header-subtitle').html('Baugruppe wählen');
    document.title = documentTitle;
    $('body').addClass('vb-no-assembly');

    $('#bom').removeClass().addClass('surface-level-1').html('');
    let page = $('<div></div>').appendTo($('#item').removeClass().addClass('surface-level-3').html('')).addClass('vb-start');
    let elem = $('<div></div>').appendTo(page);
    let side = $('<div></div>').appendTo(page).addClass('vb-start-side');
    vbRecentList(side, 'opened', 'Zuletzt geöffnet', 'Noch keine Baugruppe im Editor geöffnet.');
    vbRecentList(side, 'saved',  'Zuletzt gespeicherte Varianten', 'Noch keine Variante gespeichert.');

    vbItemSearch($('<div></div>').appendTo(elem).attr('id', 'vb-open'), 'Baugruppe suchen', function(picked) {
        let link = picked.attr('data-link');
        if(isBlank(link)) return;
        appendOverlay(false);
        openAssembly(link);
    });
    vbStartList($('<div></div>').appendTo(elem));
}

// Start page: the assemblies a variant can be built in, i.e. the highest assemblies above the variant-bearing
// parts, as tiles with their image and the number of such parts. Most machines have none, opening one at random
// shows only locked rows. One where-used per variant-bearing part (about 200): tiles appear as they are found,
// a where-used that does not answer within 20 s is skipped, and the browser keeps the result for half a day.
async function vbStartList(elem, refresh) {

    let key = 'vb-start-list-' + vb.ws.id;
    let ttl = 12 * 3600 * 1000;

    elem.html('').css({ padding : '0 12px 12px' });
    $('<div></div>').appendTo(elem).addClass('vb-start-heading').text('Baugruppen mit variantenfähigen Positionen');
    let status = $('<div></div>').appendTo(elem).addClass('vb-cmp-source');
    let tiles  = $('<div></div>').appendTo(elem).addClass('tiles grid m vb-start-tiles');
    let shown  = {};   // link -> { tile, count }

    let show = function(row) {
        let s = shown[row.link];
        if(!s) {
            let tile = genSingleTile({ link : row.link, title : vbCleanTitle(row.title), tileIcon : 'icon-product' }).appendTo(tiles)
                .click(function() { appendOverlay(false); openAssembly(row.link); });
            vbTileImage(tile, row.link);
            s = shown[row.link] = { tile : tile, count : 0 };
        }
        s.count = row.count;
        s.tile.find('.tile-subtitle').remove();
        $('<div></div>').appendTo(s.tile.find('.tile-details')).addClass('tile-subtitle')
            .text(row.count + (row.count === 1 ? ' variantenfähiges Teil' : ' variantenfähige Teile'));
    };
    let sort = () => Object.values(shown).sort((a, b) => b.count - a.count).forEach(s => s.tile.appendTo(tiles));

    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(key)); } catch(e) { cached = null; }
    if(!refresh && cached && Date.now() - cached.at < ttl) {
        cached.rows.forEach(show);
        status.text(cached.rows.length ? '' : 'Keine Baugruppe mit variantenfähigen Positionen gefunden.');
    } else {
        try {
            if(vb.flagged === null) await new Promise(res => ensureVariantFlags(res));
            let parts     = Object.keys(vb.flagged || {});
            // generated variants carry the base reference (a fingerprint is no marker: originals get one too)
            let generated = new Set((await vbSearchNotBlank(config.fieldIds.baseItemNumber || 'BASE_ITEM_NUMBER', [ vb.fieldIds.number ])).map(r => String(r.dmsId)));
            let roots     = {};   // dmsId -> { link, title, parts : { dmsId : true } }
            let done = 0, skipped = 0, next = 0;
            let worker = async () => {
                while(next < parts.length) {
                    let id = parts[next++];
                    let d  = null;
                    try {
                        d = (await $.ajax({ url : '/plm/where-used', data : { link : '/api/v3/workspaces/' + vb.ws.id + '/items/' + id, depth : 10 }, timeout : 20000 })).data || {};
                    } catch(e) { skipped++; }
                    let used = new Set(((d && d.edges) || []).map(e => e.parent));   // where-used: parent = the item used, child = its user
                    for(let n of (d && d.nodes) || []) {
                        let dms = n.item.link.split('/').pop();
                        // the part itself, not a top, a generated variant, or in the recycle bin (where-used still lists those)
                        if(dms === id || used.has(n.item.urn) || generated.has(dms) || n.item.deleted) continue;
                        let r = roots[dms] || (roots[dms] = { link : n.item.link, title : n.item.title.replace(/\s*\[REV:[^\]]*\]\s*$/, ''), parts : {} });
                        if(!r.parts[id]) { r.parts[id] = true; show({ link : r.link, title : r.title, count : Object.keys(r.parts).length }); }
                    }
                    sort();
                    status.text('Wird ermittelt … ' + (++done) + ' von ' + parts.length);
                }
            };
            await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
            let rows = Object.values(roots).map(r => ({ link : r.link, title : r.title, count : Object.keys(r.parts).length }))
                                           .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
            if(skipped === 0) try { localStorage.setItem(key, JSON.stringify({ at : Date.now(), rows : rows })); } catch(e) { /* storage off: just not cached */ }
            status.text(rows.length === 0 ? 'Keine Baugruppe mit variantenfähigen Positionen gefunden.'
                      : skipped ? skipped + ' Teile ohne Antwort übersprungen, die Liste kann unvollständig sein.' : '');
        } catch(e) {
            console.log('variants-bom start list failed', e);
            status.text('Liste konnte nicht ermittelt werden. Die Suche oben funktioniert weiter.');
        }
    }

    $('<div></div>').appendTo(elem).addClass('vb-cmp-source').css({ marginTop : '8px', cursor : 'pointer', textDecoration : 'underline' })
        .text('Neu ermitteln').click(() => vbStartList(elem, true));
}


// Item search of the item workspace: DESCRIPTOR contains the query, one button per hit, a click hands
// the button (data-link, data-descriptor) to onClickItem. Own panel instead of the framework's
// insertWorkspaceSearch, so the editor also runs on framework releases without it (Feige customer repo).
function vbItemSearch(elem, headerLabel, onClickItem) {

    $('<div></div>').appendTo(elem).css({ margin : '12px 12px 6px', fontWeight : 'bold' }).html(headerLabel);

    let bar     = $('<div></div>').appendTo(elem).css({ display : 'flex', gap : '6px', margin : '0 12px' });
    let input   = $('<input></input>').appendTo(bar).attr('placeholder', 'Nummer oder Bezeichnung').css({ flex : 1 });
    let results = $('<div></div>').appendTo(elem).css({ padding : '0 12px 12px' });

    let search = function() {
        let query = input.val().trim();
        if(query === '') return;
        results.html('Suche läuft …');
        $.post('/plm/search', {
            wsId     : vb.ws.id,
            fields   : [ vb.fieldIds.number, 'DESCRIPTOR', vb.fieldIds.isApplusBom ],
            filter   : [{ field : 'DESCRIPTOR', type : 15, comparator : 'contains', value : query }],   // 15 = system field
            pageSize : 50
        }).done(function(r) {
            if(input.val().trim() !== query) return;   // the query changed meanwhile
            let rows = vbNoApplusBoms((r.data && r.data.row) ? r.data.row : []);
            results.html(rows.length ? '' : 'Nichts gefunden');
            for(let row of rows) {
                let desc = getSearchResultFieldValue(row, 'DESCRIPTOR', String(row.dmsId));
                $('<div></div>').appendTo(results).addClass('button vb-wide').css({ marginTop : '4px' })
                    .attr('data-link', '/api/v3/workspaces/' + vb.ws.id + '/items/' + row.dmsId)
                    .attr('data-descriptor', desc).text(vbCleanTitle(desc))
                    .click(function() { onClickItem($(this)); });
            }
        });
    };

    $('<div></div>').appendTo(bar).addClass('button').addClass('default').html('Suchen').click(search);
    input.keypress(function(e) { if(e.which === 13) search(); });
}


// Tag every variant-eligible BOM row with class .variant-allowed.
// Eligibility = GEN_TITLE1 and GEN_TITLE2 are BOTH filled (replaces the old VARIANT_ALLOWED checkbox).
// Used by the filter (CSS hides the rest) and by the fingerprint tree builder.
// One indexed /plm/search (comparator 21 = not-blank, AND'd) returns the eligible dmsIds for the
// whole workspace; we intersect by data-dmsid. Scales to thousand-row BOMs (Trancheur).
// ponytail: matches by dmsId (the exact item version the BOM references). Ceiling: if the titles
// live on a different revision than the one in the BOM, match by NUMBER instead.
function ensureVariantFlags(callback) {

    // ponytail: one page of 1000 (the route default is 100, the tenant returned at most 1000).
    // Ceiling: more eligible items than that stay unflagged - page through the search if that happens.
    $.post('/plm/search', {
        wsId     : vb.ws.id,
        pageSize : 1000,
        fields   : [ vb.fieldIds.number ],
        filter   : [
            { field : vb.fieldIds.genTitle1, type : 0, comparator : 21, value : '' },   // 21 = not-blank
            { field : vb.fieldIds.genTitle2, type : 0, comparator : 21, value : '' }
        ]
    }).done(function(r) {
        let flagged = {};
        let rows = (r.data && r.data.row) ? r.data.row : [];
        for(let row of rows) flagged[row.dmsId] = true;

        vb.flagged = flagged;   // cached for the selection gate (selectNodeForSwap)

        $('#bom tr[data-dmsid]').each(function() {
            if(flagged[$(this).attr('data-dmsid')]) $(this).addClass('variant-allowed');
        });

        $('#bom').addClass('vb-flags-resolved');   // enables dimming of non-eligible rows (CSS)
        vbNoVariantsHint();

        if(callback) callback();
    }).fail(function() { if(callback) callback(); });

}


// Most assemblies hold no variant-bearing position (GEN-TITLE2 empty everywhere below the head): then every row
// is a locked common part and nothing can be chosen. Say so on the start view instead of letting one search.
function vbNoVariantsHint() {
    $('#vb-no-variants').remove();
    if(!vb.root || $('#bom tr[data-link]').length === 0 || $('#bom tr.variant-allowed').length > 0) return;
    $('<div></div>').prependTo('#item.surface-level-3:not(.vb-compare)').attr('id', 'vb-no-variants').addClass('vb-locked').css({ margin : '12px' })
        .append($('<div></div>').addClass('vb-locked-title').text('Keine variantenfähigen Positionen'))
        .append($('<div></div>').text('In dieser Baugruppe trägt keine Position eine zweite Ausführung (GEN-TITLE2 leer). ' +
                                      'Hier lässt sich keine Variante bilden. Die Startseite listet die Baugruppen, in denen das geht.'));
}

// Load dmsId -> ARTIKELNUMMER once: the BOM view only carries NUMBER, and the fingerprint needs the
// article of every row. One workspace search instead of one /plm/details per row. Paged, because a
// missing article would silently fall back to NUMBER and change the fingerprint. Throws on failure.
async function ensureArticles() {

    if(vb.articles !== null) return;

    let articles = {};
    let rows     = await vbSearchNotBlank(vb.fieldIds.artikelNummer, [ vb.fieldIds.artikelNummer ]);

    for(let row of rows) articles[row.dmsId] = getSearchResultFieldValue(row, vb.fieldIds.artikelNummer, '');

    vb.articles = articles;

}

// APplus article of an item: ARTIKELNUMMER, else NUMBER when that is an article. Vault Connector items carry the
// article in NUMBER and leave ARTIKELNUMMER empty. Vault's own 25xxxxx count as article too (Philipp 27.11.): whether
// one exists in APplus shows the check ("prüfen"), later a marker from the APplus interface.
function vbArticleOf(dmsId, number) {
    return (vb.articles && vb.articles[dmsId]) || (/^\d{7}$/.test(number || '') ? number : '');
}

// Items standing for an APplus article (APplus BOM items left out): by ARTIKELNUMMER, else connector items by NUMBER.
async function vbArticleItems(article, fields) {
    for(let field of [ vb.fieldIds.artikelNummer, vb.fieldIds.number ]) {
        let r    = await $.post('/plm/search', { wsId : vb.ws.id, fields : fields, filter : [{ field : field, type : 0, comparator : 15, value : article }] });
        let rows = vbNoApplusBoms((r.data && r.data.row) ? r.data.row : []);
        if(rows.length) return rows;
    }
    return [];
}

// All items of the workspace with a value in field. Throws on failure.
async function vbSearchNotBlank(field, fields) {

    let result   = [];
    let pageSize = 500;

    for(let pageNo = 1; ; pageNo++) {
        let r = await $.post('/plm/search', {
            wsId     : vb.ws.id,
            pageNo   : pageNo,
            pageSize : pageSize,
            fields   : fields,
            filter   : [{ field : field, type : 0, comparator : 21, value : '' }]
        });
        if(r.error) throw r;
        let rows = (r.data && r.data.row) ? r.data.row : [];
        result   = result.concat(rows);
        if(rows.length < pageSize) return result;
    }

}

// Article -> Ausführung of every item with GEN-TITLE values: the difference to APplus has to find a position
// by any of its articles, an item with a number list has no ARTIKELNUMMER at all.
async function ensureExecutions() {

    if(vb.executions !== null) return;

    let n4         = [1, 2, 3, 4];
    let key        = (name, n) => vb.fieldIds[name + n];
    let ids        = n4.map(n => key('genTitle', n));
    let fields     = ids.concat(n4.map(n => key('genWerk', n)), n4.map(n => key('ausfuehrung', n)), n4.map(n => key('oberflBeh', n)), [ vb.fieldIds.number, 'DESCRIPTOR', vb.fieldIds.isVariant ]);
    let executions = {}, slots = {}, items = {};
    let rows       = await vbSearchNotBlank(vb.fieldIds.genTitle1, fields);

    for(let row of rows) {
        let value = (name, n) => getSearchResultFieldValue(row, key(name, n), '');
        let map   = {};
        slots[row.dmsId] = vbExecutions(n4.map(n => ({ title : value('genTitle', n), material : value('genWerk', n), label : value('ausfuehrung', n), surface : value('oberflBeh', n) })));
        items[row.dmsId] = { number : getSearchResultFieldValue(row, vb.fieldIds.number, ''), title : getSearchResultFieldValue(row, 'DESCRIPTOR', ''),
                             variant : /^t/i.test(getSearchResultFieldValue(row, vb.fieldIds.isVariant, '')) };   // search returns 't'
        for(let e of slots[row.dmsId]) {
            for(let article of e.articles) if(!map[article]) map[article] = e.slot;
        }
        executions[row.dmsId] = map;
    }

    vb.executions = executions;
    vb.slots      = slots;   // { dmsId: [Ausführung] } for the selection on assembly level
    vb.slotItems  = items;   // { dmsId: { number, title } } for the list of items with several numbers in one Ausführung

}

// Generated items carry the back-reference to their base (see vbBaseRefFields).
async function ensureVariantItems() {

    if(vb.variants !== null) return;

    let baseField = config.fieldIds.baseItemNumber || 'BASE_ITEM_NUMBER';
    let dmsField  = config.fieldIds.dmsIdBaseItem || 'DMS_ID_BASE_ITEM';
    let variants  = {};
    let rows      = await vbSearchNotBlank(baseField, [ baseField, dmsField, vb.fieldIds.material ]);

    for(let row of rows) variants[row.dmsId] = {
        base     : getSearchResultFieldValue(row, baseField, ''),
        baseDmsId: getSearchResultFieldValue(row, dmsField, ''),   // with vb.articles: the original's APplus article
        material : getSearchResultFieldValue(row, vb.fieldIds.material, '')
    };

    vb.variants = variants;

}


// When the filter is on, isolate the variant-eligible (VARIANT_ALLOWED) components in the viewer:
// they stay solid and tinted light blue, everything else is greyed out (ghosted) so the variation
// points stand out in 3D - the analog of the service portal's spare-part highlight. Part numbers
// are read off the already-tagged .variant-allowed BOM rows (dmsId->row tagging lives in
// ensureVariantFlags). Turning the filter off clears the tint, un-ghosts and shows all again.
// The shared viewer functions throw while the model is not there yet (large assemblies load long, some have no
// viewable at all: viewer.model is null). The editor's own step must not die with them, otherwise a click, a
// recorded choice or the clean-up stops half-way. So every viewer call of the editor goes through here.
function vbViewer(action) {
    try { action(); } catch(e) { console.log('variants-bom: viewer not ready, skipped', e.message); }
}

function vbHighlightVariantParts(on) {
    if(!on) {
        vbViewer(() => {
            let [ viewerInstance, viewer, proceed ] = getViewerInstanceRunning(null, true);
            if(proceed) viewer.setGhosting(false);
            viewerResetSelection({ fitToView : false });
        });
        return;
    }
    let numbers = [];
    $('#bom tr.variant-allowed[data-part-number]').each(function() {
        let n = $(this).attr('data-part-number');
        if(!isBlank(n) && numbers.indexOf(n) < 0) numbers.push(n);
    });
    if(numbers.length) vbViewer(() => vbViewerColor(numbers, { color : [0.55, 0.80, 0.95, 0.9], isolate : true, ghosting : true }));
}


// Back to the assembly opened before (Feige 27.11.: after opening a part from its assembly there was no way back).
// The start page clears the trail.
function vbBack() {
    let prev = vb.history.pop();
    if(!prev) return;
    if(Object.keys(vb.swaps).length && !confirm('Nicht gespeicherte Auswahlen verwerfen und zurück zu „' + prev.title + '“?')) { vb.history.push(prev); return; }
    appendOverlay(false);
    openAssembly(prev.link, true);
}

function vbBackButton() {
    let prev = vb.history[vb.history.length - 1];
    $('#button-back').toggle(!!prev).attr('title', prev ? 'Zurück zu „' + prev.title + '“' : '');
}

// Load the launched assembly: render its BOM tree, show item details on node click.
// Node swapping + upward propagation + fingerprint dedup land in phases 2b-4.
function openAssembly(link, back) {

    if(!back && vb.root && vb.root.link !== link) vb.history.push({ link : vb.root.link, title : vb.root.title });
    vbBackButton();

    // Choices belong to the assembly they were made in: saving them under another one would create foreign items.
    vb.swaps      = {};
    vb.importHead = null;
    $('#button-save').addClass('disabled');
    $('body').removeClass('vb-no-assembly');

    $.get('/plm/details', { link : link }, function(response) {

        $('#header-subtitle').html(response.data.title);
        document.title = documentTitle + ': ' + response.data.title;
        vbRecentAdd('opened', link, response.data.title);

        let rootAllowed = getSectionFieldValue(response.data.sections, vb.fieldIds.variantAllowed);
        vb.root = {
            link           : link,
            number         : getSectionFieldValue(response.data.sections, vb.fieldIds.number),
            title          : response.data.title,                                                       // for the derived variant title
            variantAllowed : (rootAllowed === true || rootAllowed === 'true'),
            fingerprint    : getSectionFieldValue(response.data.sections, vb.fieldIds.bomFingerprint),  // '' if none yet
            baseNumber     : getSectionFieldValue(response.data.sections, config.fieldIds.baseItemNumber || 'BASE_ITEM_NUMBER') || '',  // set if this machine is itself a variant
            // the original's dmsId: its own when it is the base. Unique, unlike the number ("Weldment (DIN)" on many items)
            baseDmsId      : getSectionFieldValue(response.data.sections, config.fieldIds.dmsIdBaseItem || 'DMS_ID_BASE_ITEM') || link.split('/').pop()
        };

        insertBOM(link, {
            id               : 'bom',
            headerLabel      : 'Stückliste',
            bomViewName      : vb.ws.bomView,
            depth            : config.maxBOMLevels,
            quantity         : true,
            search           : true,
            toggles          : true,
            path             : true,
            hideDetails      : false,
            collapseContents : true,
            textNoData       : 'Keine Positionen – Einzelteil',
            onClickItem      : function(elemClicked) { vbClickRow(elemClicked); },
            afterCompletion  : function(id, data) { onBOMLoaded(id, data); }
        });

        // Tool-created variants are field/BOM clones and carry no CAD attachment of their own, so
        // their own item has no viewable. Point the viewer at the base item (DMS_ID_BASE_ITEM) whose
        // model IS translated - geometry is identical for material variants, close enough for swaps.
        let baseDmsId  = getSectionFieldValue(response.data.sections, config.fieldIds.dmsIdBaseItem || 'DMS_ID_BASE_ITEM');
        let viewerLink = isBlank(baseDmsId) ? link : '/api/v3/workspaces/' + vb.ws.id + '/items/' + baseDmsId;
        insertViewer(viewerLink, { features : config.viewerFeatures, afterCompletion : function() {
            vbPaintDiff();
            if($('body').hasClass('variant-filter')) vbHighlightVariantParts(true);   // filter switched on while the model was loading
        }});

        vbShowItemPlaceholder();

        $('#overlay').hide();

    });

}


// Empty state for the #item panel: shown at start and after a successful create, so the panel
// is never a blank grey block. Replaced by the material/replace picker once a node is selected.
function vbShowItemPlaceholder() {
    vbSetView('button-variants');
    vbDeselect();
    let elem = $('#item').removeClass().addClass('surface-level-3').html('').css({ overflowY : 'auto' });
    // A single part opened on its own has no BOM: nothing to preset or select here (Feige 27.11.).
    if(vb.root && vb.root.leaf) {
        let box = $('<div></div>').appendTo(elem).addClass('vb-placeholder');
        $('<div></div>').appendTo(box).addClass('vb-placeholder-title').text('Einzelteil geöffnet');
        $('<div></div>').appendTo(box).addClass('vb-placeholder-text')
            .text('Eine Kopie mit anderem Werkstoff oder eine andere Ausführung wählst du in der Baugruppe, in der das Teil verbaut ist' +
                  (vb.history.length ? ' (Knopf „Zurück“).' : '.') + ' Hier stehen die vorhandenen Varianten des Teils.');
        vbListRootVariants(elem);
        return;
    }
    vbShowAssemblyChoice($('<div></div>').appendTo(elem).css({ padding : '0 0 12px' }));
    // Philipp 04.12.: the existing variants right below the preset, not at the bottom. Own container, the list comes async.
    vbListRootVariants($('<div></div>').appendTo(elem));
    let box  = $('<div></div>').appendTo(elem).addClass('vb-placeholder');
    $('<div></div>').appendTo(box).addClass('vb-placeholder-title').text('Kein Teil ausgewählt');
    $('<div></div>').appendTo(box).addClass('vb-placeholder-text')
        .text('Teil in der Stückliste wählen, um es gegen ein vorhandenes Modul zu tauschen oder eine Kopie mit anderem Werkstoff anzulegen (variantenfähige Teile).');
    if($('#bom').hasClass('vb-flags-resolved')) vbNoVariantsHint();
}


// Show the existing variants of the WHOLE opened machine/plant (top assembly), so the user sees
// at a glance whether and which variants of this family already exist. Same BASE_ITEM_NUMBER
// back-reference as the per-node catalogue, but keyed on the ROOT - and a click OPENS the variant
// (openAssembly) instead of recording a swap. Keyed on the base number: if the opened machine is
// itself a variant, its siblings share the same BASE_ITEM_NUMBER; if it is the base, its own
// number is the key. ponytail: nothing is drawn when no variants exist yet - panel stays clean.
function vbListRootVariants(elem) {

    if(!vb.root) return;
    let baseField  = config.fieldIds.baseItemNumber || 'BASE_ITEM_NUMBER';
    let baseNumber = vb.root.baseNumber || vb.root.number;
    if(isBlank(baseNumber)) return;

    let dmsField = config.fieldIds.dmsIdBaseItem || 'DMS_ID_BASE_ITEM';

    $.post('/plm/search', {
        wsId   : vb.ws.id,
        fields : [ vb.fieldIds.number, 'DESCRIPTOR', dmsField ].concat(vb.fieldIds.kundeAuftrag ? [ vb.fieldIds.kundeAuftrag ] : []),
        filter : [{ field : baseField, type : 0, comparator : 15, value : baseNumber }]
    }).done(function(r) {

        // The number may be shared by unrelated items: keep the variants of this very original. Variants without
        // the dmsId back-reference (older ones) cannot be told apart and stay in.
        let rows = ((r.data && r.data.row) ? r.data.row : []).filter(row => {
            let base = getSearchResultFieldValue(row, dmsField, '');
            return isBlank(base) || base === String(vb.root.baseDmsId);
        });
        if(rows.length === 0) return;

        let box = $('<div></div>').appendTo(elem).addClass('vb-root-variants').css({ padding : '12px' });
        $('<div></div>').appendTo(box).css({ marginBottom : '6px', fontWeight : 'bold' })
            .text('Vorhandene Varianten von ' + baseNumber + (vb.root.baseNumber ? ' (geöffnet: eine davon)' : ''));

        for(let row of rows) {
            let link      = '/api/v3/workspaces/' + vb.ws.id + '/items/' + row.dmsId;
            let desc      = getSearchResultFieldValue(row, 'DESCRIPTOR', '') ||
                            getSearchResultFieldValue(row, vb.fieldIds.number, String(row.dmsId));
            let isCurrent = (link === vb.root.link);
            let kunde     = vb.fieldIds.kundeAuftrag ? getSearchResultFieldValue(row, vb.fieldIds.kundeAuftrag, '') : '';
            // Philipp 04.12.: readable text that wraps, a small button instead of a full-width one. The open one has no button.
            let line = vbVariantLine(box, desc + (kunde ? ' · ' + kunde : '') + (isCurrent ? ' (aktuell)' : ''));
            if(isCurrent) line.css({ fontWeight : 'bold' });
            else $('<div></div>').appendTo(line).addClass('button vb-btn-small').text('Öffnen').attr('title', 'Diese Variante im Editor in einem neuen Tab öffnen')
                .click(() => vbOpenInNewTab(link));
        }

    });
}


// Load the material picklist once (labels only) and cache on vb.materials.
// Live values from CUSTOM_LOOKUP_MATERIAL - no hard-coded presets. Shape per Tenant Comparison:
// response.data.picklist.values[].label.
// vb.materials = [{ group, items }]: config.materials (reduced list, Feige 27.11.) if set, else the picklist as one group.
function loadMaterials(callback) {
    if(vb.materials !== null) { if(callback) callback(); return; }   // cached (incl. empty picklist)
    if((config.materials || []).length) { vb.materials = config.materials; if(callback) callback(); return; }
    // The lookup itself, not the picklist setup: the setup is an admin endpoint a Participant licence may not read.
    $.get('/plm/picklist', { link : '/api/v3/lookups/' + config.materialPicklistId, limit : 1000, useCache : true }).done(function(r) {
        let items     = (!r.error && r.data && r.data.items) ? r.data.items : null;
        vb.materials  = items ? [{ group : '', items : items.map(v => v.title).sort((a, b) => a.localeCompare(b, 'de')) }] : null;   // null -> retry on next select
        if(!items) console.log('variants-bom: material list not readable', r);
        if(callback) callback();
    }).fail(function() { vb.materials = null; if(callback) callback(); });   // leave null -> retry on next select
}


// A second click on the selected row deselects it (Philipp 08.12.), unless an APplus view is open: there it opens the position again.
function vbClickRow(elemClicked) {
    if(vb.selected && vb.selected.row[0] === elemClicked[0] && $('#button-variants').hasClass('filled')) vbShowItemPlaceholder();
    else selectNodeForSwap(elemClicked);
}

// No position selected any more: its row mark and viewer colour go too, not only the panel (Philipp 08.12.).
function vbDeselect() {
    if(!vb.selected) return;
    vb.selected = null;
    $('#bom tr.swap-selected').removeClass('swap-selected selected');
    if($('body').hasClass('variant-filter')) vbHighlightVariantParts(true);
    else if(vb.diffParts) vbPaintDiff();
    else vbViewer(() => viewerResetSelection());
}


// A BOM node was clicked: remember it, then offer BOTH ways to vary it -
//   (a) change its MATERIAL -> a material-variant leaf (Phase 8), or
//   (b) replace it with an existing part (the original swap picker).
function selectNodeForSwap(elemClicked) {

    let link = elemClicked.attr('data-link');
    if(isBlank(link)) return;

    vbSetView('button-variants');   // a position's choices belong to the variant editing

    // Eligibility: GEN-TITLE1 + GEN-TITLE2 both filled marks the variation-point PARTS - only they may spawn a NEW
    // material variant. Every node, flagged or not, may still be swapped for an EXISTING module
    // (a plain replace, which propagates upward anyway). Fail-open while the flag search is still
    // in flight (vb.flagged === null). So the gate now hides the material box, it no longer blocks.
    let dmsId    = elemClicked.attr('data-dmsid');

    // Common parts locked (offer: only variant-bearing positions are editable). Needs the flags, so wait for them.
    // A failed flag search leaves vb.flagged null: then everything counts as locked instead of asking again.
    if(config.lockCommonParts && vb.flagged === null) {
        ensureVariantFlags(() => { if(vb.flagged === null) vb.flagged = {}; selectNodeForSwap(elemClicked); });
        return;
    }

    let eligible = (vb.flagged === null) || !!vb.flagged[dmsId];

    vb.selected = {
        row         : elemClicked,
        link        : link,
        edgeId      : elemClicked.attr('data-edgeid'),
        partNumber  : elemClicked.attr('data-part-number'),
        label       : vbArticleOf(dmsId, elemClicked.attr('data-part-number')) || elemClicked.attr('data-part-number'),   // shown: APplus article, else NUMBER
        article     : '',  // filled from the part's details below: ARTIKELNUMMER, else NUMBER
        title       : elemClicked.attr('data-title'),
        materialart : ''   // filled from the part's details below (part of the leaf identity)
    };

    $('#bom tr.swap-selected').removeClass('swap-selected');
    elemClicked.addClass('swap-selected');

    // Highlight the clicked component in the viewer (colour + zoom, keep the rest for context).
    // Same partNumber->component mapping the stock service portal uses; safe no-op if no model.
    vbViewer(() => vbViewerColor([ vb.selected.partNumber ], { fitToView : true }));

    // Rebuild #item: material selector (flagged parts only), catalogue + replace picker (any node),
    // then the item details panel with an open-in-FM link. Scrollable so the details fit below.
    let elem = $('#item').removeClass().addClass('surface-level-3').html('').css({ overflowY : 'auto' });
    $('<div></div>').appendTo(elem).addClass('vb-deselect').attr('title', 'Auswahl aufheben (Esc)').text('✕ Auswahl aufheben').click(vbShowItemPlaceholder);

    // Locked common part: details only, no Ausführung, material or replace.
    if(config.lockCommonParts && !eligible) {
        let box = $('<div></div>').appendTo(elem).addClass('vb-locked');
        $('<div></div>').appendTo(box).addClass('vb-locked-title').text('Gleichteil – nicht änderbar');
        $('<div></div>').appendTo(box).text('„' + vb.selected.label + '“ hat keine zweite Ausführung (GEN-TITLE2 leer) und bleibt in jeder Variante gleich.');
        $('<div></div>').appendTo(elem).attr('id', 'vb-details').css({ position : 'relative', height : '420px', marginTop : '8px' });
        insertDetails(link, { id : 'vb-details', headerLabel : 'Details', openInPLM : true, toggles : true, useCache : true });
        $('#vb-details-open').attr('title', 'Öffnet das Teil in Fusion Manage in einem neuen Tab');
        return;
    }

    // A change is recorded on this position: offer to drop it (back to the master BOM part), then redraw the panel.
    if(vb.swaps[vb.selected.edgeId]) {
        let s   = vb.swaps[vb.selected.edgeId];
        let box = $('<div></div>').appendTo(elem).css({ padding : '12px' });
        $('<div></div>').appendTo(box).css({ marginBottom : '6px', fontWeight : 'bold' })
            .text('Vorgemerkt: ' + (s.mode === 'material' ? 'Kopie mit ' + vbMatKey(s) : s.mode === 'execution' ? 'Ausführung ' + s.slot + ' · ' + s.toNumber : s.toTitle));
        $('<div></div>').appendTo(box)
            .addClass('button vb-wide').html('✕ Änderung verwerfen')
            .click(function() { clearSwap(elemClicked.attr('data-edgeid')); selectNodeForSwap(elemClicked); });
    }

    // Ausführungen 1-4 (GEN-TITLEn / GEN-WERKn), filled once the details below are loaded.
    let executionsBox = $('<div></div>').appendTo(elem).attr('id', 'vb-executions');

    if(eligible) {
        let box = $('<div></div>').appendTo(elem).addClass('vb-material-box').css({ padding : '12px' });
        // Feige 27.11.: "Werkstoff von X ändern" read as changing X itself. It is a copy, X stays.
        $('<div></div>').appendTo(box).css({ marginBottom : '2px', fontWeight : 'bold' })
            .text('Kopie von „' + vb.selected.label + '“ mit anderem Werkstoff anlegen');
        $('<div></div>').appendTo(box).css({ marginBottom : '6px', opacity : 0.75 })
            .text('„' + vb.selected.label + '“ bleibt unverändert. Die Kopie hat noch keine Artikelnummer und steht im APplus-Abgleich unter „In APplus anlegen“.');
        let select = $('<select></select>').appendTo(box).attr('id', 'vb-material').css({ width : '100%' });
        $('<option></option>').appendTo(select).val('').text('- Werkstoff wählen -');
        loadMaterials(function() {   // retries a failed load, says so instead of an empty list
            if(!vb.materials || vb.materials.length === 0) $('<option></option>').appendTo(select).val('').prop('disabled', true).text('Werkstoffliste nicht lesbar');
            for(let g of (vb.materials || [])) {
                let parent = g.group ? $('<optgroup></optgroup>').appendTo(select).attr('label', g.group) : select;
                for(let label of g.items) $('<option></option>').appendTo(parent).val(label).text(label);
            }
            if(vb.selected && vb.selected.material) select.val(vb.selected.material);   // details may have come first
        });
        // Surface apart from the material (Feige 27.11.: not five times "1.4301 / FOS…" in one list).
        let surface = $('<select></select>').appendTo(box).attr('id', 'vb-surface').css({ width : '100%', marginTop : '6px' });
        $('<option></option>').appendTo(surface).val('').text('- Oberfläche: keine Angabe -');
        for(let s of (config.surfaces || [])) $('<option></option>').appendTo(surface).val(s.key).text(vbSurfaceLabel(s));
        let hint = $('<div></div>').appendTo(box).addClass('vb-material-hint').hide();
        select.add(surface).on('change', function() { let h = vbSurfaceHint(select.val(), surface.val()); hint.text(h).toggle(h !== ''); });
        $('<div></div>').appendTo(box).addClass('button').addClass('default').css({ marginTop : '8px' })
            .text('Kopie vormerken')
            .click(function() { recordMaterialSwap(select.val(), surface.val()); });
    } else {
        $('<div></div>').appendTo(elem).css({ padding : '12px', opacity : 0.75 })
            .text('„' + vb.selected.label + '“ ist nicht variantenfähig. Unten ein vorhandenes Modul wählen, ' +
                  'oder am Item GEN-TITLE1 und GEN-TITLE2 füllen, um eine Kopie mit anderem Werkstoff anlegen zu können.');
    }

    // Existing variants already derived from this part (BASE_ITEM_NUMBER back-reference).
    // Own container placed BEFORE the replace picker, synchronously, so the async result keeps its place.
    let variantsBox = $('<div></div>').appendTo(elem).attr('id', 'vb-variants');
    vbListExistingVariants(vb.selected.partNumber, variantsBox, vb.selected.label);

    // Component picker of the item workspace; click a result to record a replace swap.
    vbItemSearch($('<div></div>').appendTo(elem).attr('id', 'vb-replace').css({ marginTop : '8px' }),
                 'oder „' + vb.selected.label + '“ ersetzen durch', recordSwap);

    // Prefill the current material and grab MATERIALART (identity component). Best-effort.
    let selected = vb.selected;
    // Without cache: a new Ausführung synchronised from Vault must show up after a reload (Feige 27.11.).
    $.get('/plm/details', { link : link, useCache : false }).done(function(r) {
        if(vb.selected !== selected) return;   // another node was clicked meanwhile
        vb.selected.materialart = getSectionFieldValue(r.data.sections, vb.fieldIds.materialart) || '';
        vb.selected.material = getSectionFieldValue(r.data.sections, vb.fieldIds.material) || '';
        if(vb.selected.material) $('#vb-material').val(vb.selected.material);
        let value = id => getSectionFieldValue(r.data.sections, vb.fieldIds[id], '');
        vb.selected.article = value('artikelNummer') || vb.selected.partNumber;
        vbShowExecutions(vbExecutions([1, 2, 3, 4].map(n => ({
            title    : value('genTitle' + n),
            material : value('genWerk' + n),
            surface  : value('oberflBeh' + n),
            label    : value('ausfuehrung' + n),
            sap      : value('sapNr' + n)
        }))), executionsBox);
    });

    // Item details of the selected node with an "open in Fusion Manage" toolbar link, so it can be
    // viewed and edited in FM like the stock item apps. insertDetails self-loads sections/fields.
    // Placed at the very bottom - below the material change and replace picker, not between them.
    // Its content is absolutely positioned, so the container needs a definite height to fill/scroll.
    $('<div></div>').appendTo(elem).attr('id', 'vb-details').css({ position : 'relative', height : '420px', marginTop : '8px' });
    insertDetails(link, { id : 'vb-details', headerLabel : 'Details', openInPLM : true, toggles : true, useCache : true });
    $('#vb-details-open').attr('title', 'Öffnet das Teil in Fusion Manage in einem neuen Tab');

}


// Philipp 04.12.: opening a variant (or an item in Fusion Manage) always goes to a new tab, the work here stays as it is.
function vbOpenInNewTab(link) {
    window.open(location.pathname + '?wsId=' + vb.ws.id + '&dmsId=' + link.split('/').pop(), '_blank');
}

// The descriptor of an item without article starts with "- " and may end with "[REV:x]" - both say nothing in a list.
function vbCleanTitle(text) {
    return String(text || '').replace(/^\s*-\s*/, '').replace(/\s*\[REV:[^\]]*\]/, '');
}

// One line of a variant list: the readable name (wraps, never cut off) and room for small buttons on the right.
function vbVariantLine(parent, text) {
    let line = $('<div></div>').appendTo(parent).addClass('vb-variant-line');
    $('<div></div>').appendTo(line).addClass('vb-variant-name').text(vbCleanTitle(text));
    return line;
}

// List variants already derived from this part and let the user swap to one directly.
// Every tool-created variant carries BASE_ITEM_NUMBER = its base part's number, so one
// text-equals search (comparator 15) returns the existing variant catalogue for this node.
// Clicking a result records a plain replace swap - a variant is just another existing part,
// so it flows through recordSwap unchanged (fed a minimal elem carrying data-link/data-descriptor).
// ponytail: no panel is drawn when the part has no variants yet - keeps #item lean.
function vbListExistingVariants(partNumber, elem, label) {

    if(isBlank(partNumber)) return;
    let baseField = config.fieldIds.baseItemNumber || 'BASE_ITEM_NUMBER';

    $.post('/plm/search', {
        wsId   : vb.ws.id,
        fields : [ vb.fieldIds.number, 'DESCRIPTOR' ],
        filter : [{ field : baseField, type : 0, comparator : 15, value : partNumber }]
    }).done(function(r) {

        let rows = (r.data && r.data.row) ? r.data.row : [];
        if(rows.length === 0) return;

        let box = $('<div></div>').appendTo(elem).addClass('vb-variants-box').css({ padding : '12px' });
        $('<div></div>').appendTo(box).css({ marginBottom : '6px', fontWeight : 'bold' })
            .text('Vorhandene Varianten von „' + (label || partNumber) + '“');

        // Feige 27.11.: a click on a variant did nothing visible (it only recorded a swap). Two explicit actions now.
        let sel = vb.selected;
        for(let row of rows) {
            let link = '/api/v3/workspaces/' + vb.ws.id + '/items/' + row.dmsId;
            let desc = getSearchResultFieldValue(row, 'DESCRIPTOR', '') ||
                       getSearchResultFieldValue(row, vb.fieldIds.number, String(row.dmsId));
            let line = vbVariantLine(box, desc);
            $('<div></div>').appendTo(line).addClass('button vb-btn-small').text('Öffnen').attr('title', 'Diese Variante im Editor in einem neuen Tab öffnen')
                .click(() => vbOpenInNewTab(link));
            $('<div></div>').appendTo(line).addClass('button vb-btn-small').text('Verwenden').attr('title', 'An dieser Position statt „' + (label || partNumber) + '“ einbauen')
                .click(function() {
                    if(vb.selected !== sel) return;
                    recordSwap($('<div></div>').attr('data-link', link).attr('data-descriptor', desc));
                    selectNodeForSwap(sel.row);   // redraw: shows the recorded change and "Änderung verwerfen"
                });
        }

    });
}


// Ausführungen 1-4 of a part from its GEN-TITLEn / GEN-WERKn values (Feige iProperties).
// A slot may list several article numbers ("2046972 2046973"): split only when every token is a
// number, so norm texts like "DIN 6912 - M5 x 16" stay one entry. Empty slots are skipped, and so are
// the CAD placeholders ("0", "000", "--", "_"), which stand for "not maintained".
function vbExecutions(slots) {
    let clean  = v => { let s = String(v || '').trim(); return /^[0_-]*$/.test(s) ? '' : s; };
    let result = [];
    for(let i = 0; i < slots.length; i++) {
        let title = clean(slots[i].title);
        if(title === '') continue;
        let tokens = title.split(/\s+/);
        result.push({
            slot     : i + 1,
            articles : tokens.every(t => /^\d+$/.test(t)) ? tokens : [title],
            material : clean(slots[i].material),
            surface  : clean(slots[i].surface),
            label    : clean(slots[i].label),
            sap      : clean(slots[i].sap)
        });
    }
    return result;
}

// One button per article of every Ausführung: the choice is made per position and per article.
// ponytail: nothing is drawn for parts without GEN-TITLE values - keeps #item lean.
function vbShowExecutions(executions, elem) {

    if(executions.length === 0) return;

    let sel    = vb.selected;
    let chosen = vb.swaps[sel.edgeId] ? vb.swaps[sel.edgeId].toNumber : null;
    let box    = $('<div></div>').appendTo(elem).addClass('vb-executions-box').css({ padding : '12px' });

    $('<div></div>').appendTo(box).css({ marginBottom : '6px', fontWeight : 'bold' })
        .html('Ausführungen von „' + sel.label + '“');

    // Material on every button (Feige 27.11.: "Ist das, was hier steht, nicht der Werkstoff?"), not in the slot header:
    // with a number list the slot's GEN-WERK fits one article at most.
    // Feige 27.11. (Nr. 18): several numbers in one Ausführung are pointed out, never one picked silently.
    if(executions.some(e => e.articles.length > 1)) $('<div></div>').appendTo(box).addClass('vb-material-hint')
        .text('Mehrere Nummern in einer Ausführung: bitte die passende Nummer wählen. Für die Nachpflege im CAD steht die Liste im Excel-Export des APplus-Abgleichs.');
    for(let e of executions) {
        $('<div></div>').appendTo(box).css({ marginTop : '8px', opacity : 0.75 })
            .text(['Ausführung ' + e.slot, e.label, e.surface, e.sap ? 'SAP ' + e.sap : ''].filter(Boolean).join(' · '));
        for(let article of e.articles) {
            let mark     = (article === chosen) ? '✓ ' : (article === sel.article) ? '● ' : '→ ';
            let material = vbArticleMaterial(e, article);
            let status   = vbArticleStatus(article);
            $('<div></div>').appendTo(box).addClass('button vb-wide').toggleClass('vb-article-inactive', status !== '').css({ marginTop : '4px' })
                .attr('title', status ? 'In APplus ' + status + ': bleibt sichtbar, wird nicht vorbelegt' : '')
                .text(mark + article + ' · ' + (material || 'Werkstoff unbekannt') + (status ? ' · ' + status : '') + (article === sel.article ? '  (aktuell)' : ''))
                .click(function() { recordExecutionSwap(e.slot, article, material); });
        }
    }
}

// Every CAD item of the workspace with several numbers in one Ausführung (Feige 27.11., Nr. 18), from ensureExecutions.
// Generated variants are left out: they inherit the fields of their original, the upkeep happens there.
function vbMultiNumberItems() {
    let result = [];
    for(let dmsId in (vb.slots || {})) {
        let item = (vb.slotItems || {})[dmsId] || {};
        if(item.variant) continue;
        for(let e of vb.slots[dmsId]) if(e.articles.length > 1) result.push({ number : item.number, title : item.title, slot : e.slot, articles : e.articles });
    }
    return result;
}

// Material of one article of Ausführung e: the slot's GEN-WERK when it holds one article, else the known value per article
// (config.articleMaterials), else '' = unknown. The slot's text belongs to one of the listed articles at most (status list 27.11.:
// "PTFE/Kohle/1.4571" stood for all 7 Abstreiferring numbers, true for the inactive 2006105 only).
function vbArticleMaterial(e, article) {
    if(e.articles.length === 1) return e.material;
    return (config.articleMaterials || {})[article] || '';
}

// Copy key of a material swap: material plus surface ("1.4301 FOS31"), the same text a copy carried before both were chosen apart.
function vbMatKey(s) {
    return [s.material, s.surface].filter(Boolean).join(' ');
}

// Feige 27.11. (package 2.3): a surface that does not suit the material gets a hint, never a block. Rules in settings (surfaces,
// materials[].surfaces): FOS01-04 stainless only, FOS6x aluminium only, FOS61 not on Cu/Zn alloys, plastics FOS00 only.
// Feige 08.12.: the option names the material group it is meant for ("FOS61 · eloxiert (für Aluminium)"), unless the label says it already.
function vbSurfaceLabel(s) {
    let text = s.label ? s.key + ' · ' + s.label : s.key;
    let only = (s.groups || []).filter(g => !text.toLowerCase().includes(g.toLowerCase()));
    return only.length ? text + ' (für ' + only.join(', ') + ')' : text;
}

function vbSurfaceHint(material, key) {
    let s = (config.surfaces || []).find(x => x.key === key);
    if(!material || !s) return '';
    let g    = (config.materials || []).find(x => x.items.includes(material)) || {};
    let text = '';
    if(g.surfaces && !g.surfaces.includes(key))                     text = g.group + ' ist nur mit ' + g.surfaces.join(', ') + ' vorgesehen.';
    else if(s.groups && !s.groups.includes(g.group))                text = key + ' ist für ' + s.groups.join(', ') + ' gedacht.';
    else if(s.exclude && new RegExp(s.exclude, 'i').test(material)) text = key + ' ist für ' + s.excludeText + ' gedacht.';
    return text ? 'Ungewöhnliche Kombination: ' + text + ' Bitte prüfen, vormerken geht trotzdem.' : '';
}


// Paint the just-varied component GREEN in the viewer (overlay on the light-blue selection
// highlight), so applying a material/replace shows "this part is now a variant" in 3D.
// resetColors:false keeps the current isolation/highlight state intact.
// ponytail: marks the CURRENTLY selected part only - a following node click resets theming
// colors (viewerSelectModel). Repaint every swapped row on BOM reload if persistent green is needed.
function vbMarkPartVaried(partNumber) {
    if(isBlank(partNumber)) return;
    vbClearDiffMarks();   // the difference shows the saved BOM, a new choice makes its colours stale
    vbViewer(() => vbViewerColor([ partNumber ], { color : [0.30, 0.69, 0.31, 1], resetColors : false }));
}


// Record a MATERIAL variation on the selected node and mark the row dirty (mode 'material').
function recordMaterialSwap(material, surface) {

    if(vb.selected === null) return;
    if(isBlank(material)) return;

    let swap = vb.swaps[vb.selected.edgeId] = {
        mode        : 'material',
        fromLink    : vb.selected.link,
        fromNumber  : vb.selected.partNumber,   // same source computeFingerprint() uses for the leaf
        fromTitle   : vb.selected.title,
        materialart : vb.selected.materialart || '',
        material    : material,
        surface     : surface || '',
        row         : vb.selected.row
    };

    let row = vb.selected.row;
    row.addClass('swapped');
    row.find('.swap-badge').remove();
    vbLabelRow(row);
    $('<span></span>').addClass('swap-badge').text('→ Kopie: ' + vbMatKey(swap)).appendTo(row.find('.tree-descriptor').closest('td'));

    vbMarkPartVaried(vb.selected.partNumber);   // varied part turns green in the viewer

    $('#button-save').removeClass('disabled');
}


// Record the chosen replacement for the selected node and mark the row dirty (mode 'replace').
function recordSwap(picked) {

    if(vb.selected === null) return;

    let toLink = picked.attr('data-link');
    if(isBlank(toLink)) return;

    let toTitle = vbCleanTitle(picked.attr('data-descriptor') || picked.attr('data-title') || toLink);

    // Same part picked -> nothing to swap; clear any prior swap on this node.
    if(toLink === vb.selected.link) { clearSwap(vb.selected.edgeId); return; }

    vb.swaps[vb.selected.edgeId] = {
        mode      : 'replace',
        fromLink  : vb.selected.link,
        fromTitle : vb.selected.title,
        toLink    : toLink,
        toTitle   : toTitle,
        row       : vb.selected.row
    };

    let row = vb.selected.row;
    row.addClass('swapped');
    row.find('.swap-badge').remove();
    vbLabelRow(row);
    $('<span></span>').addClass('swap-badge').text('→ ' + toTitle).appendTo(row.find('.tree-descriptor').closest('td'));

    vbMarkPartVaried(vb.selected.partNumber);   // varied part turns green in the viewer

    $('#button-save').removeClass('disabled');
}


// Search rows without the items holding an APplus BOM export: they carry the head article in ARTIKELNUMMER
// but are no part, so they must never be opened, swapped in or reused for an Ausführung.
function vbNoApplusBoms(rows) {
    return rows.filter(row => !/^t/i.test(getSearchResultFieldValue(row, vb.fieldIds.isApplusBom, '')));   // search returns 't'
}


// The item standing for an article when several carry it: the one whose NUMBER is the article, else the
// only assembly (the profiles of a weldment inherit its article). Otherwise the first hit, and ambiguous
// holds the number of candidates so the user gets a hint. ambiguous = 0 means the choice is clear.
function vbPickArticleItem(rows, article) {
    if(rows.length < 2) return { row : rows[0] || null, ambiguous : 0 };
    let field = (row, id) => getSearchResultFieldValue(row, id, '');
    let sure  = rows.filter(row => field(row, vb.fieldIds.number) === article);
    if(sure.length !== 1) sure = rows.filter(row => field(row, vb.fieldIds.category) === 'Assembly');
    return (sure.length === 1) ? { row : sure[0], ambiguous : 0 } : { row : rows[0], ambiguous : rows.length };
}


// Option of every slot for characteristic f: the first matching option, else f.default or '' (says nothing about it).
// f.upgrade (Feige VK03: fasteners V2A = Edelstahl, V4A = Säureschutz): a slot of option `from` matching upgrade.match
// counts as `to` when another slot of the position stays `from`. Carries a slot `to` outright (FOS31), the upgraded one
// gets '' and stays choosable by hand (Entwurf: 1.4571 only where painting is not possible).
function vbSlotOptions(f, slots, text) {
    let labels = slots.map(s => { for(let o of f.options) if(new RegExp(o.match, 'i').test(text(s))) return o.label; return f.default || ''; });
    let u = f.upgrade;
    if(!u) return labels;
    let up = slots.map((s, i) => labels[i] === u.from && new RegExp(u.match, 'i').test(text(s)));
    if(!labels.some((l, i) => l === u.from && !up[i])) return labels;
    let to = labels.includes(u.to) ? '' : u.to;
    return labels.map((l, i) => up[i] ? to : l);
}

// Choose Ausführung <slot> / <article> for the selected position (mode 'execution').
// Article already in Fusion (ARTIKELNUMMER = article) -> reused as-is, like a replace swap. Otherwise
// toLink stays null and vbExecutePlan creates a variant item of the position.
// Selection on assembly level (#23474): which Ausführung of one position fits the chosen characteristics?
// slots = vbExecutions(...), current = the position's article now, choice = { featureId: optionLabel },
// features = config.features. Returns { status, slot }:
//   SKIP     no chosen characteristic concerns the position (none of its slots mentions it): left as it is
//   KEEP     the current Ausführung fits already
//   SET      exactly one other Ausführung with exactly one article fits -> slot
//   LIST     the fitting Ausführung holds a number list: the article has to be picked by hand
//   AMBIG    several Ausführungen fit
//   NONE     none fits
// Feige rules (VK03, Entwurf Ausführungsstandard 23.11.2026): option.fallback - no slot fits, take the fallback option's
// (Säureschutz -> Edelstahl, "Basis AM ist die Edelstahlausführung"; Edelstahl -> '' = the slot without material
// statement, e.g. FOS00 or Al FOS61 beside FOS31); a current slot that says nothing about the
// characteristic (Al eloxiert, FOS00 only) stays when none fits; f.upgrade - see vbSlotOptions.
function vbPresetChoice(slots, current, choice, features) {
    let text   = s => [s.material, s.label, s.surface].join(' ');
    let labels = {};
    for(let f of features) labels[f.id] = vbSlotOptions(f, slots, text);
    let option = (f, s) => labels[f.id][slots.indexOf(s)];
    let mentions = f => slots.some(s => f.options.some(o => new RegExp(o.match, 'i').test(text(s))));
    let used     = features.filter(f => choice[f.id] && mentions(f));
    if(used.length === 0) return { status : 'SKIP' };
    let fits = c => slots.filter(s => used.every(f => option(f, s) === c[f.id]));
    let fit  = fits(choice);
    if(fit.length === 0) {
        let back = Object.assign({}, choice);
        for(let f of used) { let o = f.options.find(x => x.label === choice[f.id]); if(o && o.fallback !== undefined) back[f.id] = o.fallback; }
        fit = fits(back);
    }
    let now  = slots.find(s => s.articles.includes(current) || s.articles.join(' ') === current) || slots[0];
    // A number list (Feige 27.11., status list Abstreiferring): the one current article that fits the choice by its own material
    // (vbArticleMaterial), inactive and spare-part-only articles left out. Only when the Ausführung fits the choice itself:
    // found via a fallback (no statement, Säureschutz -> Edelstahl) it stays a pick by hand, no rule on suspicion (H9 open).
    let direct = fits(choice).length > 0;
    let pick   = slot => {
        if(!direct) return null;
        // the article's own material plus what the Ausführung says besides its (list-wide, unreliable) GEN-WERK: label, surface,
        // a FOS key written into GEN-WERK (Aufnahmehals GT2 "FOS31")
        let says = a => [ vbArticleMaterial(slot, a), (String(slot.material).match(/FOS\s?\d{2}/i) || [''])[0], slot.label, slot.surface ].join(' ');
        let opt  = (f, a) => { for(let o of f.options) if(new RegExp(o.match, 'i').test(says(a))) return o.label; return f.default || ''; };
        let hits = slot.articles.filter(a => !vbArticleStatus(a) && used.every(f => opt(f, a) === choice[f.id]));
        return hits.length === 1 ? hits[0] : null;
    };
    if(fit.includes(now)) {
        if(now.articles.length < 2) return { status : 'KEEP' };
        let a = pick(now);
        return !a ? { status : 'LIST', slot : now } : a === current ? { status : 'KEEP' } : { status : 'SET', slot : now, article : a };
    }
    if(fit.length === 0 && used.every(f => option(f, now) === '')) return { status : 'KEEP' };
    if(fit.length === 0)  return { status : 'NONE' };
    if(fit.length > 1)    return { status : 'AMBIG' };
    if(fit[0].articles.length === 1) return { status : 'SET', slot : fit[0], article : fit[0].articles[0] };
    let a = pick(fit[0]);
    return a ? { status : 'SET', slot : fit[0], article : a } : { status : 'LIST', slot : fit[0] };
}

// Status of an article from the status list (config.articleStatus, Feige 27.11.): 'inaktiv', 'nur Ersatzteil' or '' (in use).
// Such articles stay visible and choosable (spare parts documentation), they are only never preset (A3 new, A13).
function vbArticleStatus(article) {
    return (config.articleStatus || {})[article] || '';
}

// Assembly-level selection in the empty side panel: pick the characteristics, every variant-bearing position of the
// opened assembly gets the fitting Ausführung as a normal execution swap. Positions can be changed by hand afterwards.
function vbShowAssemblyChoice(elem) {

    let features = config.features || [];
    if(!vb.root || features.length === 0) return;

    let box = $('<div></div>').appendTo(elem).addClass('vb-assembly-choice');
    $('<div></div>').appendTo(box).addClass('vb-cmp-heading').text('Ausführung der Baugruppe vorbelegen');
    $('<div></div>').appendTo(box).addClass('vb-cmp-source').text('Wählt je variantentragender Position die passende Ausführung (GEN-WERK). Einzelne Positionen lassen sich danach abweichend wählen.');

    let selects = {};
    for(let f of features) {
        let row = $('<div></div>').appendTo(box).addClass('vb-cmp-bar').css({ marginTop : '6px' });
        $('<span></span>').appendTo(row).css({ width : '90px', flex : 'none' }).text(f.label);
        selects[f.id] = $('<select></select>').appendTo(row);
        $('<option></option>').appendTo(selects[f.id]).val('').text('– unverändert –');
        for(let o of f.options) $('<option></option>').appendTo(selects[f.id]).val(o.label).text(o.label);
    }

    let result = $('<div></div>').addClass('vb-assembly-result');
    let bar    = $('<div></div>').appendTo(box).addClass('vb-cmp-footer').css({ justifyContent : 'flex-start' });
    $('<div></div>').appendTo(bar).addClass('button default').text('Vorbelegen').click(async function() {
        let choice = {};
        for(let id in selects) if(selects[id].val()) choice[id] = selects[id].val();
        if(Object.keys(choice).length === 0) return;
        appendOverlay(false);
        try {
            await ensureArticles();
            await ensureExecutions();
            await new Promise(res => ensureVariantFlags(res));
            vbApplyAssemblyChoice(choice, features, result);
        } finally { $('#overlay').hide(); }
    });
    $('<div></div>').appendTo(bar).addClass('button').text('Zurücksetzen').click(function() {
        for(let edgeId in vb.swaps) if(vb.swaps[edgeId].mode === 'execution') clearSwap(edgeId);
        vb.importHead = null;
        result.html('');
    });
    result.appendTo(box);
}

// A BOM row as the position object recordExecutionSwap takes.
function vbRowSel(row) {
    return {
        row        : row,
        link       : row.attr('data-link'),
        edgeId     : row.attr('data-edgeid'),
        partNumber : row.attr('data-part-number'),
        title      : row.attr('data-title'),
        article    : vbArticleOf(row.attr('data-dmsid'), row.attr('data-part-number')) || row.attr('data-part-number')
    };
}

// Standard variants (offer, stage 2): an APplus BOM that already exists as an Ausführung of this assembly becomes a
// Fusion variant. Every position where APplus uses another Ausführung (all compared levels) gets exactly that one;
// Save Variant then creates it - or reuses an identical variant - and the head gets the APplus article and BOM.
function vbAdoptApplusBom(head) {

    let diff = (vb.lastDiff && vb.lastDiff.head === head) ? vb.lastDiff.levels.flatMap(level => level.diff) : [];
    let rows = $('#bom tr[data-link]');
    let set  = 0;

    // Positions APplus pairs via an Ausführung (d.slot) with an article that is not the position's own. A position without
    // article (number list) reports that as MATCH with slot, one with an article as OTHER_EXECUTION - both count.
    let paired = [ 'MATCH', 'OTHER_EXECUTION', 'QTY_DIFF', 'UNIT_DIFF' ];
    for(let d of diff.filter(d => paired.includes(d.status) && d.slot && d.article && d.fmIds && d.fmIds.length)) {
        let row = rows.filter(function() { return this.getAttribute('data-number-path') === d.fmIds[0]; }).first();
        if(row.length === 0) continue;
        let sel = vbRowSel(row);
        if(sel.article === d.article) continue;
        let slot = ((vb.slots && vb.slots[row.attr('data-dmsid')]) || []).find(s => s.slot === d.slot);
        recordExecutionSwap(d.slot, d.article, slot ? vbArticleMaterial(slot, d.article) : '', sel);
        set++;
    }

    vbClearDiffMarks();
    vbShowItemPlaceholder();

    if(set === 0) {
        vb.importHead = null;
        showErrorMessage('Nichts zu übernehmen', 'APplus ' + head + ' nutzt keinen anderen Artikel aus den Ausführungen dieser Baugruppe. ' +
                         'Unterschiede bestehen nur aus anderen Artikeln, die in Fusion Manage keine Ausführung sind.');
        return;
    }
    vb.importHead = head;
    showSuccessMessage('Standardvariante vorbereitet', set + ' Positionen stehen auf der Ausführung von APplus ' + head + '. Mit „Variante speichern“ anlegen.');
}

// The created (or reused) head of a standard variant carries its APplus article and BOM.
async function vbStampStandardVariant(link, head) {
    let bom      = ((await $.get('/applus/summary')).data.boms || []).find(b => b.head === head);
    let sections = [];
    addFieldToPayload(sections, vb.wsSections, null, vb.fieldIds.artikelNummer, head);
    if(bom && bom.item) addFieldToPayload(sections, vb.wsSections, null, vb.fieldIds.applusBoms, [ bom.item ], false, 'multi-select');
    await $.post('/plm/edit', { link : link, sections : sections });
}

function vbApplyAssemblyChoice(choice, features, result) {

    let counts = { SET : 0, KEEP : 0, SKIP : 0, LIST : 0, AMBIG : 0, NONE : 0 };
    let open   = [];

    $('#bom tr.variant-allowed[data-link]').each(function() {
        let row   = $(this);
        let dmsId = row.attr('data-dmsid');
        let slots = (vb.slots && vb.slots[dmsId]) || [];
        if(slots.length < 2) return;
        let sel = vbRowSel(row);
        let r   = vbPresetChoice(slots, sel.article, choice, features);
        counts[r.status]++;
        if(r.status === 'SET') recordExecutionSwap(r.slot.slot, r.article, vbArticleMaterial(r.slot, r.article), sel);
        if(r.status === 'KEEP' && vb.swaps[sel.edgeId] && vb.swaps[sel.edgeId].mode === 'execution') clearSwap(sel.edgeId);
        if(r.status === 'LIST' || r.status === 'AMBIG' || r.status === 'NONE') open.push({ path : row.attr('data-number-path'), number : sel.article, status : r.status });   // APplus article, else NUMBER
    });

    let label = { LIST : 'Nummernliste – Artikel von Hand wählen', AMBIG : 'mehrere Ausführungen passen', NONE : 'keine passende Ausführung' };
    result.html('');
    $('<div></div>').appendTo(result).addClass('vb-cmp-summary')
        .text(counts.SET + ' vorbelegt · ' + counts.KEEP + ' passen schon · ' + counts.SKIP + ' nicht betroffen · ' + (counts.LIST + counts.AMBIG + counts.NONE) + ' offen');
    for(let o of open) {
        $('<div></div>').appendTo(result).addClass('vb-cmp-link vb-assembly-open').text(o.number + ' – ' + label[o.status])
            .click(() => vbFocusBomRow(o.path));
    }
}

// sel = the position (default: the selected one); the assembly-level selection passes each row's own.
function recordExecutionSwap(slot, article, material, sel) {

    sel = sel || vb.selected;
    if(sel === null) return;

    if(article === sel.article) { clearSwap(sel.edgeId); return; }   // back to the current one

    vbArticleItems(article, [ vb.fieldIds.number, 'DESCRIPTOR', vb.fieldIds.category, vb.fieldIds.isApplusBom ]).then(function(rows) {

        let pick  = vbPickArticleItem(rows, article);
        let found = pick.row;

        vb.swaps[sel.edgeId] = {
            mode       : 'execution',
            slot       : slot,
            material   : material,
            fromLink   : sel.link,
            fromNumber : sel.partNumber,
            fromTitle  : sel.title,
            toNumber   : article,   // identity in the parent fingerprint (= the APplus article number)
            ambiguous  : pick.ambiguous,
            toLink     : found ? '/api/v3/workspaces/' + vb.ws.id + '/items/' + found.dmsId : null,
            toTitle    : found ? getSearchResultFieldValue(found, 'DESCRIPTOR', article) : article,
            row        : sel.row
        };

        let row = sel.row;
        row.addClass('swapped');
        row.find('.swap-badge').remove();
        vbLabelRow(row, article);   // in front: the article of the chosen Ausführung
        let hint = !found ? ' (neu in Fusion)' : pick.ambiguous ? ' (' + pick.ambiguous + ' Items)' : '';
        $('<span></span>').addClass('swap-badge').html('→ Ausführung ' + slot + ': ' + article + hint)
            .appendTo(row.find('.tree-descriptor').closest('td'));

        vbMarkPartVaried(sel.partNumber);

        $('#button-save').removeClass('disabled');
    });
}


function clearSwap(edgeId) {
    let swap = vb.swaps[edgeId];
    if(swap) {
        swap.row.removeClass('swapped').find('.swap-badge').remove();
        vbLabelRow(swap.row);
        delete vb.swaps[edgeId];
    }
    if(Object.keys(vb.swaps).length === 0) $('#button-save').addClass('disabled');
}


// =====================================================================================
// Phase 3 - Fingerprint engine (pure functions + DOM tree builder)
// =====================================================================================

// Stable 64-bit FNV-1a as 16 hex chars.
// ponytail: not cryptographic. If fingerprint collisions ever matter, swap for SHA-256
// via crypto.subtle (async). At this scale FNV-1a is more than enough.
function fpHash(str) {
    let h = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    const mask  = 0xffffffffffffffffn;
    for(let i = 0; i < str.length; i++) {
        h ^= BigInt(str.charCodeAt(i));
        h = (h * prime) & mask;
    }
    return h.toString(16).padStart(16, '0');
}

function normalizeQty(q) {
    let n = parseFloat(q);
    return isNaN(n) ? String(q) : String(n);   // "1.0" and "1" collapse to "1"
}

// Identity of a BOM position: its APplus article, NUMBER only for items without one.
function vbIdentity(node) {
    return node.article || node.number;
}

// Recursive structural fingerprint.
//   leaf     -> its identity (vbIdentity)
//   assembly -> hash of sorted (childFingerprint "x" quantity)
// Order-independent, quantity-sensitive, fully recursive: one differing screw deep down
// changes its leaf fingerprint and therefore every ancestor's fingerprint. The assembly's
// OWN number is intentionally ignored - that is what lets two structurally identical
// assemblies dedup regardless of their own item numbers.
function computeFingerprint(node) {
    if(!node.children || node.children.length === 0) return vbIdentity(node);
    let parts = node.children.map(c => computeFingerprint(c) + '×' + normalizeQty(c.quantity));
    parts.sort();
    return fpHash(parts.join('|'));
}

// Propagation stop (offer: bottom-up, stops at the first parent that is not variant-bearing). With
// config.propagation = 'flagged' an assembly without a second Ausführung is not turned into a variant:
// it stays as it is, and so does everything above it. 'root' takes every ancestor along.
function vbStopsAt(node) {
    if(config.propagation !== 'flagged' || !node.link || vb.flagged === null) return false;
    return !vb.flagged[node.link.split('/').pop()];
}

// Build the fingerprint tree from the rendered BOM rows. Structure/qty/number come from the
// DOM (data-*), VARIANT_ALLOWED from the .variant-allowed class (run ensureVariantFlags first),
// the article from vb.articles (run ensureArticles first).
// Root node is synthesised from the launched assembly (vb.root); its children are the top-level rows.
// ponytail: hierarchy keyed by data-number-path (part-number chain). Ceiling: breaks only if the
// exact same part appears twice under the SAME parent - switch to edgeId-based nesting if that happens.
function buildTreeFromDOM() {
    let byPath = {};

    $('#bom tr[data-link]').each(function() {
        let row  = $(this);
        let path = row.attr('data-number-path');
        byPath[path] = {
            number         : row.attr('data-part-number'),
            article        : vbArticleOf(row.attr('data-dmsid'), row.attr('data-part-number')),
            path           : path,
            pos            : row.attr('data-level-path'),
            title          : row.attr('data-title'),
            quantity       : row.attr('data-quantity'),
            edgeId         : parseInt(row.attr('data-edgeid'), 10),
            link           : row.attr('data-link'),
            variantAllowed : row.hasClass('variant-allowed'),
            children       : []
        };
    });

    let root = {
        number         : vb.root ? vb.root.number : null,
        article        : vb.root ? vbArticleOf(vb.root.link.split('/').pop(), vb.root.number) : '',
        title          : vb.root ? vb.root.title : null,
        quantity       : '1',
        edgeId         : null,
        link           : vb.root ? vb.root.link : null,
        variantAllowed : vb.root ? vb.root.variantAllowed : false,
        children       : []
    };

    for(let path in byPath) {
        let segs       = path.split('|');
        let parentPath = segs.slice(0, -1).join('|');
        if(byPath[parentPath]) byPath[parentPath].children.push(byPath[path]);
        else                   root.children.push(byPath[path]);   // top-level: parent is the launched root
    }

    return root;
}

// Runnable self-check. Call variantsBomSelfTest() from the console; throws on failure.
function variantsBomSelfTest() {
    let leaf = (num) => ({ number : num, children : [] });
    let asm  = (children) => ({ number : 'ASM', children : children });
    let qc   = (n, q) => Object.assign(leaf(n), { quantity : q });

    // identical structure -> identical fingerprint (order-independent)
    let a = asm([ qc('P1', '1'), qc('P2', '2'), qc('SCREW', '12') ]);
    let b = asm([ qc('SCREW', '12'), qc('P2', '2'), qc('P1', '1') ]);
    console.assert(computeFingerprint(a) === computeFingerprint(b), 'FAIL: order should not matter');

    // one screw different -> different fingerprint
    let c = asm([ qc('P1', '1'), qc('P2', '2'), qc('SCREW_STEEL', '12') ]);
    console.assert(computeFingerprint(a) !== computeFingerprint(c), 'FAIL: differing child must change fingerprint');

    // quantity change -> different fingerprint
    let d = asm([ qc('P1', '1'), qc('P2', '2'), qc('SCREW', '11') ]);
    console.assert(computeFingerprint(a) !== computeFingerprint(d), 'FAIL: differing quantity must change fingerprint');

    // "1.0" and "1" are the same quantity
    let e = asm([ qc('P1', '1.0'), qc('P2', '2'), qc('SCREW', '12') ]);
    console.assert(computeFingerprint(a) === computeFingerprint(e), 'FAIL: 1.0 and 1 must be equal');

    // nested: deep leaf change bubbles up
    let sub1 = { number : 'SUB', quantity : '1', children : [ qc('X', '1') ] };
    let sub2 = { number : 'SUB', quantity : '1', children : [ qc('Y', '1') ] };
    let n1 = asm([ sub1, qc('P1', '1') ]);
    let n2 = asm([ sub2, qc('P1', '1') ]);
    console.assert(computeFingerprint(n1) !== computeFingerprint(n2), 'FAIL: nested change must bubble up');

    // Phase 8: material identity is deterministic per (number|material|materialart) and material-sensitive.
    let steel = { mode : 'material', fromNumber : 'PIPE', material : 'Stahl', materialart : 'Rohr' };
    let alu   = { mode : 'material', fromNumber : 'PIPE', material : 'Aluminium', materialart : 'Rohr' };
    console.assert(vbSwapIdentity(steel) === vbSwapIdentity({ mode : 'material', fromNumber : 'PIPE', material : 'Stahl', materialart : 'Rohr' }), 'FAIL: material identity must be deterministic');
    console.assert(vbSwapIdentity(steel) !== vbSwapIdentity(alu), 'FAIL: different material must change identity');
    console.assert(vbSwapIdentity(steel) !== 'PIPE', 'FAIL: material variant must differ from the base leaf number');
    // D1 (27.11.): an existing or just created copy counts by its number, like in a saved BOM and with "Hier verwenden".
    console.assert(vbSwapIdentity(Object.assign({}, steel, { _leafExisting : { number : '00000099', article : '' } })) === '00000099', 'FAIL: existing copy counts by its number');
    console.assert(vbSwapIdentity(Object.assign({}, steel, { _leafNumber : '00000101' })) === '00000101', 'FAIL: new copy counts by its number once created');
    let copyTree = { number : 'R', quantity : '1', children : [ { number : '00000099', quantity : '1', children : [] } ] };
    let savedSwaps0 = vb.swaps; vb.swaps = { 7 : Object.assign({}, steel, { _leafExisting : { number : '00000099' } }) };
    console.assert(vbPlanFingerprints({ number : 'R', quantity : '1', children : [ { number : 'PIPE', edgeId : 7, quantity : '1', children : [] } ] }).fp === computeFingerprint(copyTree), 'FAIL: planned copy must match the saved BOM');
    vb.swaps = savedSwaps0;

    // Ausführungen: number lists split per article, norm texts stay whole, empty slots and placeholders skipped.
    let ex = vbExecutions([
        { title : '2046592', material : '1.4301', surface : 'FOS01', label : 'ATEX', sap : '211292348' },
        { title : '2046972 2046973', material : 'VA' },
        { title : '' },
        { title : 'DIN 6912 - M5 x 16', material : '000' }
    ]);
    console.assert(ex.length === 3, 'FAIL: empty Ausführung must be skipped');
    console.assert(ex[0].surface === 'FOS01' && ex[0].label === 'ATEX' && ex[0].sap === '211292348', 'FAIL: slot values must be kept');
    console.assert(ex[1].slot === 2 && ex[1].articles.join() === '2046972,2046973' && ex[1].material === 'VA', 'FAIL: number list must split per article');
    console.assert(ex[2].slot === 4 && ex[2].articles.length === 1 && ex[2].material === '', 'FAIL: norm text must stay one article, 000 is no material');
    for(let placeholder of ['0', '000', '--', '_']) console.assert(vbExecutions([{ title : placeholder }]).length === 0, 'FAIL: placeholder must not become an article: ' + placeholder);
    console.assert(vbSwapIdentity({ mode : 'execution', toNumber : '2046973' }) === '2046973', 'FAIL: execution identity is the article number');

    // Identity: the article wins over NUMBER, both in the base and in the planned fingerprint.
    let art = (number, article) => ({ number : number, article : article, quantity : '1', children : [] });
    console.assert(computeFingerprint(asm([ art('FEOD-1', '2000001') ])) === computeFingerprint(asm([ art('FEOD-2', '2000001') ])), 'FAIL: same article must be the same identity');
    console.assert(computeFingerprint(asm([ art('FEOD-1', '2000001') ])) !== computeFingerprint(asm([ art('FEOD-1', '2000002') ])), 'FAIL: different article must change the fingerprint');
    console.assert(computeFingerprint(asm([ art('FEOD-1', '') ])) === computeFingerprint(asm([ art('FEOD-1', undefined) ])), 'FAIL: without article NUMBER is the identity');
    let planned = asm([ Object.assign(asm([ art('FEOD-1', '2000001') ]), { quantity : '1' }), art('FEOD-2', '2000002') ]);
    console.assert(vbPlanFingerprints(planned).fp === computeFingerprint(planned), 'FAIL: unchanged plan must equal the base fingerprint');

    // Several items carry one article: NUMBER = article first, then the only assembly, else a hint.
    let hit = (dmsId, number, category) => ({ dmsId : dmsId, fields : { entry : [
        { key : vb.fieldIds.number,   fieldData : { value : number,   dataType : 'String' } },
        { key : vb.fieldIds.category, fieldData : { value : category, dataType : 'String' } }
    ]}});
    console.assert(vbPickArticleItem([], '2000001').row === null, 'FAIL: no hit means a new item');
    console.assert(vbPickArticleItem([ hit(1, 'A', 'Part') ], '2000001').row.dmsId === 1, 'FAIL: single hit');
    console.assert(vbPickArticleItem([ hit(1, 'A', 'Assembly'), hit(2, '2000001', 'Part') ], '2000001').row.dmsId === 2, 'FAIL: NUMBER = article wins');
    console.assert(vbPickArticleItem([ hit(1, 'A', 'Part'), hit(2, 'B', 'Part'), hit(3, 'C', 'Assembly') ], '2000001').row.dmsId === 3, 'FAIL: the only assembly wins');
    console.assert(vbPickArticleItem([ hit(1, 'A', 'Part'), hit(2, 'B', 'Part') ], '2000001').ambiguous === 2, 'FAIL: no clear item must give a hint');

    // Order BOM lines: root first, parent links, total quantity multiplies down the tree.
    let orderTree = { number : 'ROOT', article : '', link : '/items/1', edgeId : null, title : 'R', children : [
        { number : 'SUB', article : '2000001', link : '/items/2', edgeId : 10, path : 'ROOT|SUB', pos : '1', quantity : '2.0', title : 'S', children : [
            { number : 'P', article : '2000002', link : '/items/3', edgeId : 11, path : 'ROOT|SUB|P', pos : '1.1', quantity : '3.0', title : 'P - Bolt [REV:w]', children : [] }
        ]}
    ]};
    let order = vbOrderLines(orderTree, { 3 : { base : 'BASE', material : 'VA' } }, { 2 : { 2000001 : 1, 2000009 : 2 } });
    console.assert(order.length === 3 && order[0].parent === null && order[0].qty === 1, 'FAIL: root line first');
    console.assert(order[1].assembly === true && order[2].parent === order[1].id, 'FAIL: parent link');
    console.assert(order[2].totalQty === 6, 'FAIL: total quantity must multiply');
    console.assert(order[2].title === 'Bolt', 'FAIL: title without number and revision');
    console.assert(order[1].executions[2000009] === 2 && Object.keys(order[2].executions).length === 0, 'FAIL: executions per line');
    console.assert(vbDiffBadge({ status : 'QTY_DIFF', applusQty : 2, fmQty : 3 }) === 'Menge APplus 2, Fusion 3', 'FAIL: quantity badge');
    console.assert(vbDiffBadge({ status : 'MATCH', slot : 2 }) === 'Ausführung 2' && vbDiffBadge({ status : 'MATCH' }) === '', 'FAIL: match badge');
    console.assert(order[2].variant === true && order[2].material === 'VA' && order[2].base === 'BASE' && order[1].variant === false, 'FAIL: variant data');

    // Selection on assembly level: characteristic -> Ausführung per position (patterns as in settings.js).
    let feats = [
        { id : 'werkstoff', options : [ { label : 'Säureschutz', match : 'säureschutz' }, { label : 'Edelstahl', match : '1\\.4\\d{3}|\\bva\\b' }, { label : 'Stahl', match : '^st\\b|s\\s?235' } ] },
        { id : 'ex', default : 'Nicht-ATEX', options : [ { label : 'ATEX', match : 'atex|eex' }, { label : 'Nicht-ATEX', match : '\\beln\\b' } ] }
    ];
    let stVa = vbExecutions([ { title : '2000001', material : 'S235JR FOS21' }, { title : '2000002', material : '1.4301 FOS01' } ]);
    console.assert(vbPresetChoice(stVa, '2000001', { werkstoff : 'Edelstahl' }, feats).slot.slot === 2, 'FAIL: Edelstahl must pick slot 2');
    console.assert(vbPresetChoice(stVa, '2000001', { werkstoff : 'Stahl' }, feats).status === 'KEEP', 'FAIL: current slot fits');
    console.assert(vbPresetChoice(stVa, '2000001', { werkstoff : 'Säureschutz' }, feats).status === 'NONE', 'FAIL: no slot fits');

    // Feige rules (VK03 / Entwurf): V4A beside V2A is Säureschutz, FOS31 beats it, Säureschutz falls back to Edelstahl,
    // a current slot without any material statement stays.
    let vk03 = [ { id : 'werkstoff', upgrade : { from : 'Edelstahl', to : 'Säureschutz', match : '1[.,]4(571|401|404)|\\b[av]4a?\\b' }, options : [
        { label : 'Säureschutz', match : 'säureschutz|fos\\s?(3[1-4]|62)(?!\\d)', fallback : 'Edelstahl' }, { label : 'Edelstahl', match : '1[.,]4\\d{3}|\\bva\\b|\\ba[24]\\b', fallback : '' }, { label : 'Stahl', match : '^st\\b|s\\s?235' } ] } ];
    let a2a4 = vbExecutions([ { title : '1', material : 'A2 FOS00' }, { title : '2', material : 'A4 FOS00' } ]);
    console.assert(vbPresetChoice(a2a4, '1', { werkstoff : 'Säureschutz' }, vk03).slot.slot === 2 && vbPresetChoice(a2a4, '1', { werkstoff : 'Edelstahl' }, vk03).status === 'KEEP', 'FAIL: A4 beside A2 is Säureschutz');
    let a6 = vbExecutions([ { title : '1', material : '1.4301' }, { title : '2', material : '1.4301 FOS31' }, { title : '3', material : '1.4571 FOS00' } ]);
    console.assert(vbPresetChoice(a6, '1', { werkstoff : 'Säureschutz' }, vk03).slot.slot === 2 && vbPresetChoice(a6, '2', { werkstoff : 'Edelstahl' }, vk03).slot.slot === 1, 'FAIL: FOS31 is the Säureschutz standard, 1.4571 by hand');
    console.assert(vbPresetChoice(stVa, '2000001', { werkstoff : 'Säureschutz' }, vk03).slot.slot === 2, 'FAIL: Säureschutz falls back to Edelstahl');
    let eloxAm = vbExecutions([ { title : '1', material : 'Al FOS61' }, { title : '2', material : 'Al/FOS31' } ]);
    console.assert(vbPresetChoice(eloxAm, '1', { werkstoff : 'Stahl' }, vk03).status === 'KEEP' && vbPresetChoice(eloxAm, '1', { werkstoff : 'Säureschutz' }, vk03).slot.slot === 2, 'FAIL: eloxiert stays, FOS31 is Säureschutz');
    let fos00Am = vbExecutions([ { title : '1', material : 'FOS00' }, { title : '2', material : 'FOS31' } ]);
    console.assert(vbPresetChoice(fos00Am, '2', { werkstoff : 'Edelstahl' }, vk03).slot.slot === 1 && vbPresetChoice(eloxAm, '2', { werkstoff : 'Edelstahl' }, vk03).slot.slot === 1
        && vbPresetChoice(fos00Am, '2', { werkstoff : 'Stahl' }, vk03).status === 'NONE', 'FAIL: Edelstahl falls back to the slot without material statement, Stahl does not');

    // Deviation text of the Grid rows
    console.assert(vbChangeText({ mode : 'execution', slot : 2, material : 'VA' }) === 'Ausführung 2 · VA', 'FAIL: execution change text');
    console.assert(vbChangeText({ mode : 'material', material : 'Edelstahl' }) === 'Werkstoff Edelstahl', 'FAIL: material change text');
    console.assert(vbChangeText({ mode : 'replace' }) === 'Tausch', 'FAIL: replace change text');

    // APplus-Check: one row per article, quantities summed, merged lines dropped
    let cg = vbCheckGroups([
        { status : 'TO_CREATE', article : '', number : 'V1', totalQty : 1 },
        { status : 'IN_APPLUS', article : '3001', number : 'a', totalQty : 2 },
        { status : 'IN_APPLUS', article : '3001', number : 'b', totalQty : 3 },
        { status : 'NOT_IN_EXPORTS', article : '3002', number : 'c', totalQty : 1 },
        { status : 'MERGED', article : '3003', number : 'd', totalQty : 1 }
    ]);
    console.assert(cg.create.length === 1 && cg.check.length === 1 && cg.ok.length === 1 && cg.ok[0].qty === 5, 'FAIL: check groups');

    // Stop at the root: the highest changed assembly of every branch, nothing below it, unchanged branches skipped
    let bt = vbBranchTops({ children : [
        { link : 'a', _changed : true,  children : [ { link : 'a1', _changed : true, children : [] } ] },
        { link : 'b', _changed : false, children : [ { link : 'b1', _changed : true, children : [] }, { link : 'b2', _changed : false, children : [] } ] }
    ]});
    console.assert(bt.map(n => n.link).join() === 'a,b1', 'FAIL: branch tops');

    // A sub-assembly at two positions is planned once (no duplicate variants of a shared weldment)
    let savedSwaps = vb.swaps, savedFlagged = vb.flagged, savedArticles = vb.articles;
    vb.swaps = { 9 : { mode : 'execution', toNumber : '2000009' } }; vb.flagged = null; vb.articles = {};
    let weld   = () => ({ link : 'W', number : 'Weldment (DIN)', quantity : '1', edgeId : null, children : [ { link : 'P', number : 'P', quantity : '1', edgeId : 9, children : [] } ] });
    let shared = { link : 'R', number : 'R', quantity : '1', edgeId : null, children : [
        Object.assign(weld(), { edgeId : 1 }), { link : 'X', number : 'X', quantity : '1', edgeId : 2, children : [ Object.assign(weld(), { edgeId : 3 }) ] } ] };
    let sharedPlan = vbPlan(shared).map(n => n.link);
    console.assert(sharedPlan.filter(l => l === 'W').length === 1, 'FAIL: shared sub-assembly planned more than once: ' + sharedPlan.join());
    console.assert(vbArticleOf('x', '3006294') === '3006294' && vbArticleOf('x', '2500184') === '2500184' && vbArticleOf('x', 'FEOD-00580423') === '', 'FAIL: article from NUMBER (connector items)');
    console.assert(vbShown('2047130', 'FEOD-00392794') === '2047130 (FEOD-00392794)' && vbShown('3006294', '3006294') === '3006294' && vbShown('', 'FEOD-1') === 'FEOD-1', 'FAIL: article first, NUMBER in brackets');
    console.assert(vbEsc('<img src=x onerror="a">&\'') === '&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;' && vbEsc(null) === '', 'FAIL: values are escaped for .html()');
    vb.swaps = savedSwaps; vb.flagged = savedFlagged; vb.articles = savedArticles;
    console.assert(vbPresetChoice(stVa, '2000001', { ex : 'ATEX' }, feats).status === 'SKIP', 'FAIL: unmentioned characteristic must leave the position alone');
    let elnEx = vbExecutions([ { title : '3000001', material : 'Eln' }, { title : '3000002', material : 'EExde' } ]);
    console.assert(vbPresetChoice(elnEx, '3000001', { werkstoff : 'Edelstahl', ex : 'ATEX' }, feats).slot.slot === 2, 'FAIL: only the mentioned characteristic counts');
    let list = vbExecutions([ { title : '2006106 2012095', material : 'St' }, { title : '2046972 2046973', material : 'VA' } ]);
    let keepAm0 = config.articleMaterials; config.articleMaterials = {};   // material per article unknown
    console.assert(vbPresetChoice(list, '2006106 2012095', { werkstoff : 'Edelstahl' }, feats).status === 'LIST', 'FAIL: number list needs a manual pick');
    config.articleMaterials = keepAm0;
    let twoVa = vbExecutions([ { title : '1', material : 'St' }, { title : '2', material : '1.4301' }, { title : '3', material : '1.4571' } ]);
    console.assert(vbPresetChoice(twoVa, '1', { werkstoff : 'Edelstahl' }, feats).status === 'AMBIG', 'FAIL: two fitting slots are ambiguous');

    // Propagation stop: root (1) > assembly A (2) > leaf L (edge 5) with a chosen Ausführung.
    let keep = { flagged : vb.flagged, swaps : vb.swaps, propagation : config.propagation };
    let stopTree = () => ({ number : 'ROOT', link : '/items/1', edgeId : null, quantity : '1', children : [
        { number : 'A', link : '/items/2', edgeId : 4, quantity : '1', children : [ { number : 'L', link : '/items/3', edgeId : 5, quantity : '2', children : [] } ] },
        { number : 'B', link : '/items/4', edgeId : 6, quantity : '1', children : [] }
    ]});
    vb.swaps = { 5 : { mode : 'execution', toNumber : '2000005' } };
    config.propagation = 'flagged';
    vb.flagged = { 1 : true, 2 : true };
    console.assert(vbPlan(stopTree()).map(n => n.number).join() === 'A,ROOT', 'FAIL: flagged chain must be taken along');
    vb.flagged = { 1 : true };
    let t1 = stopTree();
    console.assert(vbPlan(t1).length === 0 && vbCollectStopped(t1, []).map(n => n.number).join() === 'A', 'FAIL: must stop at the first unflagged parent');
    vb.flagged = { 2 : true };
    let t2 = stopTree();
    console.assert(vbPlan(t2).map(n => n.number).join() === 'A' && t2._stopped === true, 'FAIL: unflagged root must stay unchanged');
    config.propagation = 'root';
    vb.flagged = {};
    console.assert(vbPlan(stopTree()).map(n => n.number).join() === 'A,ROOT', 'FAIL: root mode takes every ancestor');
    // A choice below a swapped assembly has no effect (A brings its own BOM), one beside it stays.
    console.assert(vbShadowedSwaps(stopTree(), { 4 : {}, 5 : {}, 6 : {} }, false).join() === '5', 'FAIL: choice below a swapped assembly must be dropped');
    console.assert(vbShadowedSwaps(stopTree(), { 5 : {}, 6 : {} }, false).length === 0, 'FAIL: choice without swapped parent must stay');
    Object.assign(vb, { flagged : keep.flagged, swaps : keep.swaps });
    config.propagation = keep.propagation;

    // Copy with another material (27.11.): no number of the original in the title, no Ausführung numbers, FOS split off.
    console.assert(vbVariantTitle('2014541 - Ventilkörper FVD/Z-50 - 2014541 [REV:w]', '2014541', ['AlMgSi0,5'], '2014541') === 'Ventilkörper FVD/Z-50 - AlMgSi0,5', 'FAIL: variant title without the original number');
    console.assert(vbVariantTitle('2047130 - Grundrahmen - FEOD-00392794', 'FEOD-00392794', ['VA'], '2047130') === 'Grundrahmen - VA', 'FAIL: variant title without article and FEOD');
    let cv = vbMaterialCopyValues('1.4301', 'FOS31');
    console.assert(cv[vb.fieldIds.genWerk1] === '1.4301' && cv[vb.fieldIds.oberflBeh1] === 'FOS31' && cv[vb.fieldIds.genTitle1] === '' && cv[vb.fieldIds.genTitle2] === ''
        && cv[vb.fieldIds.sapNr1] === '' && cv[vb.fieldIds.genWerk2] === '' && !cv.hasOwnProperty(vb.fieldIds.ausfuehrung1), 'FAIL: material copy values');
    let nn = vbNoOriginalNumbers();
    console.assert(Object.keys(nn).length === 8 && nn[vb.fieldIds.genTitle1] === '' && nn[vb.fieldIds.sapNr4] === '' && !nn.hasOwnProperty(vb.fieldIds.genWerk1), 'FAIL: assembly variant without original numbers');
    console.assert(vbMaterialCopyValues('AlMgSi0,5')[vb.fieldIds.oberflBeh1] === '', 'FAIL: material copy without surface');

    // Package 2 (27.11.): material and surface apart, the copy key stays the old combined text (copies made before are found again).
    let withSurface = { mode : 'material', fromNumber : 'P', material : '1.4301', surface : 'FOS31', materialart : '' };
    console.assert(vbMatKey(withSurface) === '1.4301 FOS31' && vbMatKey({ material : '1.4301', surface : '' }) === '1.4301', 'FAIL: copy key');
    console.assert(vbLeafFingerprint(withSurface) === fpHash('P|1.4301 FOS31|'), 'FAIL: copy fingerprint must match copies made with the combined text');
    console.assert(vbSwapIdentity(withSurface) !== vbSwapIdentity(Object.assign({}, withSurface, { surface : 'FOS00' })), 'FAIL: another surface is another copy');
    // Material per article: one article -> its GEN-WERK; a number list -> the status list value, else unknown.
    let listSlot = { articles : [ '2006105', '2034146', '9999999' ], material : 'PTFE/Kohle/1.4571' };
    let keepAm   = config.articleMaterials;
    config.articleMaterials = { '2034146' : '2.4610/PTFE/Glas' };
    console.assert(vbArticleMaterial({ articles : [ '2014541' ], material : '1.4581' }, '2014541') === '1.4581', 'FAIL: single article keeps its GEN-WERK');
    console.assert(vbArticleMaterial(listSlot, '2034146') === '2.4610/PTFE/Glas' && vbArticleMaterial(listSlot, '9999999') === '', 'FAIL: number list must not take the slot material');
    config.articleMaterials = keepAm;
    // Surface hint (2.3): material outside the surface's groups, an excluded alloy, or a surface outside the material group's list.
    let keepMs = [ config.materials, config.surfaces ];
    config.materials = [{ group : 'Edelstahl', items : [ '1.4301' ] }, { group : 'Aluminium', items : [ 'AlMg3', 'AlCuMgPb' ] }, { group : 'Kunststoff', surfaces : [ 'FOS00' ], items : [ 'PVC' ] }];
    config.surfaces  = [{ key : 'FOS61', label : 'eloxiert', groups : [ 'Aluminium' ], exclude : 'cu|zn', excludeText : 'x' }, { key : 'FOS00', label : '' },
                        { key : 'FOS01', label : '', groups : [ 'Edelstahl' ] }, { key : 'FOS13', label : 'verzinkt' }];
    console.assert(vbSurfaceHint('1.4301', 'FOS61') !== '' && vbSurfaceHint('AlMg3', 'FOS61') === '' && vbSurfaceHint('1.4301', 'FOS00') === '' && vbSurfaceHint('1.4301', '') === '', 'FAIL: FOS6x hint');
    console.assert(vbSurfaceLabel({ key : 'FOS61', label : 'eloxiert', groups : [ 'Aluminium' ] }) === 'FOS61 · eloxiert (für Aluminium)'
        && vbSurfaceLabel({ key : 'FOS01', label : 'Edelstahloberfläche', groups : [ 'Edelstahl' ] }) === 'FOS01 · Edelstahloberfläche'
        && vbSurfaceLabel({ key : 'FOS99', label : '' }) === 'FOS99', 'FAIL: surface label');
    console.assert(vbSurfaceHint('AlCuMgPb', 'FOS61') !== '' && vbSurfaceHint('AlMg3', 'FOS01') !== '' && vbSurfaceHint('1.4301', 'FOS01') === '', 'FAIL: Cu/Zn or FOS01 hint');
    console.assert(vbSurfaceHint('PVC', 'FOS13') !== '' && vbSurfaceHint('PVC', 'FOS00') === '' && vbSurfaceHint('PVC', '') === '' && vbSurfaceHint('1.4301', 'FOS13') === '', 'FAIL: plastics hint');
    [ config.materials, config.surfaces ] = keepMs;

    // Package 4.2 (status list 27.11.): a number list is resolved by the articles' own material, inactive ones are never preset.
    let keep42 = [ config.articleMaterials, config.articleStatus ];
    config.articleMaterials = { '9000001' : 'PTFE/Kohle/1.4571', '9000002' : 'PTFE/Glas/1.4571', '9000003' : 'PVDF/PTFE/Glas', '9000004' : '2.4610/PTFE/Glas',
                                '9000011' : '1.4571 Lack', '9000012' : '2.4610 Lack' };
    config.articleStatus    = { '9000001' : 'inaktiv' };
    let ring  = vbExecutions([{ title : '9000001 9000002 9000003 9000004', material : 'PTFE/Kohle/1.4571' }, { title : '9000011 9000012', material : '' }]);
    let feats42 = config.features.filter(f => f.id === "werkstoff");
    let pEd   = vbPresetChoice(ring, '9000001 9000002 9000003 9000004', { werkstoff : "Edelstahl" }, feats42);
    console.assert(pEd.status === 'SET' && pEd.article === '9000002', 'FAIL: Edelstahl must pick the active 1.4571 article of the list, got ' + JSON.stringify(pEd));
    let pSs   = vbPresetChoice(ring, '9000001 9000002 9000003 9000004', { werkstoff : "Säureschutz" }, feats42);
    console.assert(pSs.status === 'LIST', 'FAIL: Säureschutz via fallback must stay a pick by hand, got ' + pSs.status);
    // Aufnahmehals case: FOS31 in GEN-WERK of the list, both articles lacquered -> Säureschutz fits both, picked by hand
    let neck = vbExecutions([{ title : '9000021', material : 'FOS00' }, { title : '9000011 9000012', material : 'FOS31' }]);
    console.assert(vbPresetChoice(neck, '9000021', { werkstoff : 'Säureschutz' }, feats42).status === 'LIST', 'FAIL: two lacquered articles -> by hand');
    config.articleStatus = { '9000001' : 'inaktiv', '9000002' : 'nur Ersatzteil' };
    console.assert(vbPresetChoice(ring, '9000001 9000002 9000003 9000004', { werkstoff : "Edelstahl" }, feats42).status === 'LIST', 'FAIL: no active Edelstahl article -> by hand');
    console.assert(vbArticleStatus('9000002') === 'nur Ersatzteil' && vbArticleStatus('X') === '', 'FAIL: article status');
    [ config.articleMaterials, config.articleStatus ] = keep42;

    console.log('variantsBomSelfTest: all assertions passed');
    return true;
}


// =====================================================================================
// Phase 4 - Dedup + bottom-up variant creation (writes to the tenant)
// =====================================================================================

// PLM helpers -------------------------------------------------------------------------

// Identity of an item put in by a swap, the same one computeFingerprint() gives it in a saved BOM: an assembly counts
// by its structure (its stored BOM_FINGERPRINT), a part by ARTIKELNUMMER, else NUMBER.
// ponytail: an assembly without stamped fingerprint (never opened in the editor) falls back to its number; the duplicate
// check then misses for it. Stamp on demand (computeFingerprint over its BOM) if that ever matters.
async function vbGetItemIdentity(link) {
    let r  = await $.get('/plm/details', { link : link, useCache : true });
    let fp = getSectionFieldValue(r.data.sections, vb.fieldIds.bomFingerprint);
    if(fp) {
        let bom = await $.get('/plm/bom', { link : link, depth : 1 });
        if(bom.data && bom.data.edges && bom.data.edges.length) return fp;   // a part's fingerprint is its copy key, not its identity
    }
    return getSectionFieldValue(r.data.sections, vb.fieldIds.artikelNummer) || getSectionFieldValue(r.data.sections, vb.fieldIds.number);
}

// Find an existing item carrying this exact BOM fingerprint. Returns { link, number, article } or null.
function vbFindByFingerprint(fp) {
    return $.post('/plm/search', {
        wsId   : vb.ws.id,
        fields : [ vb.fieldIds.number, vb.fieldIds.bomFingerprint, vb.fieldIds.artikelNummer ],
        filter : [{ field : vb.fieldIds.bomFingerprint, type : 0, comparator : 15, value : fp }]
    }).then(function(r) {
        let rows = (r.data && r.data.row) ? r.data.row : [];
        if(rows.length === 0) return null;
        return {
            link   : '/api/v3/workspaces/' + vb.ws.id + '/items/' + rows[0].dmsId,
            number  : getSearchResultFieldValue(rows[0], vb.fieldIds.number, ''),
            article : getSearchResultFieldValue(rows[0], vb.fieldIds.artikelNummer, '')
        };
    });
}

// Shallow clone (item + direct BOM edges, NUMBER reset for auto-numbering). Returns new item link.
// ARTIKELNUMMER is reset too: a changed assembly is not the article of its base anymore. So are the base's
// APplus BOM assignment and its Vault identity (PDM ids): the variant is no Vault item, and the Vault
// Connector must not take it for the original.
const vbCloneBlank = ['APPLUS_STUECKLISTE', 'PDM_ITEM_ID', 'PDM_MASTER_ID', 'PDM_OBJECT_ID', 'PDM_SOURCE_ID', 'PDM_ITEM_VERSION'];
// Posts JSON, not urlencoded: the shared cloneItems() sends form-encoded, and qs turns any section
// with >20 fields into an object, which the /plm/clone handler's `for...of` then throws on (HTML 500).
// ponytail: self-contained JSON clone avoids that; leave the shared helper untouched.
// values: { fieldId : value } set on the clone instead of the base's value ('' empties the field).
function vbCloneAssembly(link, values) {
    values = values || {};
    return $.get('/plm/details', { link : link }).then(function(d) {

        let params = { link : link, options : ['ITEM_DETAILS', 'BOM_LIST'], sections : [] };

        for(let section of d.data.sections) {
            let linkBase    = section.link.split('/items/')[0];
            let linkSection = linkBase + section.link.split('/views/1')[1];
            let sect        = { link : linkSection, fields : [] };

            if(section.hasOwnProperty('classificationId')) sect.classificationId = section.classificationId;

            for(let field of section.fields) {
                let fieldId = field.__self__.split('/')[10];
                if(fieldId === vb.fieldIds.number) field.value = '';   // blank -> new auto-number
                if(fieldId === vb.fieldIds.artikelNummer) field.value = '';
                if(vbCloneBlank.includes(fieldId)) field.value = '';   // /plm/clone sends '' as null
                if(values.hasOwnProperty(fieldId)) field.value = values[fieldId];
                sect.fields.push({
                    fieldId       : fieldId,
                    fieldMetadata : null,
                    title         : field.title,
                    typeId        : Number(field.type.link.split('/')[4]),
                    value         : field.value
                });
            }

            params.sections.push(sect);
        }

        return $.ajax({ url : '/plm/clone', method : 'POST', contentType : 'application/json', data : JSON.stringify(params) });

    }).then(function(r) {
        if(isBlank(r.data)) throw 'clone failed for ' + link;
        return r.data.split('.autodeskplm360.net')[1];
    });
}

// Write a set of fields on an item in one /plm/edit. fields: [{ id, value }].
// Replace children prev[i] -> next[i] in the BOM of link, keeping quantity and item number of each edge.
// Own version instead of the shared replaceBOMItems(): the customer framework calls GET /plm/bom-remove there,
// which its server only offers as POST (404), and it maps quantities by response order instead of by edge.
async function vbReplaceBOMItems(link, prev, next) {
    let bom = await $.get('/plm/bom', { link : link, depth : 1 });
    for(let edge of bom.data.edges) {
        let i = prev.findIndex(p => p.split('/').pop() === edge.child.split('.').pop());
        if(i < 0) continue;
        let e = await $.get('/plm/bom-edge', { edgeLink : edge.edgeLink });
        await $.post('/plm/bom-remove', { edgeLink : edge.edgeLink });
        await $.post('/plm/bom-add', { linkParent : link, linkChild : next[i], quantity : e.data.quantity, number : e.data.itemNumber });
    }
}

function vbEditFields(link, fields) {
    let payload = { link : link, sections : [] };
    for(let f of fields) addFieldToPayload(payload.sections, vb.wsSections, null, f.id, f.value, null, f.type);
    return $.post('/plm/edit', payload);
}

// Stamp the canonical fingerprint AND mark the item as a variant (IS_VARIANT=true), plus any
// extra fields (material, derived title, base-item back-references) in the same /plm/edit.
// Used for both generated leaves and generated assemblies.
function vbStampFingerprint(link, fp, extra) {
    let fields = [
        { id : vb.fieldIds.bomFingerprint, value : fp   },
        { id : vb.fieldIds.isVariant,      value : true }
    ];
    if(extra) fields = fields.concat(extra);
    return vbEditFields(link, fields);
}

// Identity a swapped child contributes to its parent's fingerprint.
//   replace  -> the replacement part's identity (ARTIKELNUMMER, else NUMBER)
//   execution-> the chosen article
//   material -> a synthetic leaf id over (baseNumber | material | materialart), so a material
//               change alters every ancestor fingerprint just like a structural swap does.
// A copy counts by its number once it exists - as it does when reused later ("Hier verwenden") or read from a saved
// BOM. Two keys for one item made the duplicate check miss and build a second, identical assembly (test 27.11.).
// 'MAT:…' only while planning a copy that does not exist yet; vbExecutePlan recomputes with its number.
function vbSwapIdentity(swap) {
    if(swap.mode === 'material') {
        if(swap._leafExisting) return swap._leafExisting.article || swap._leafExisting.number;
        if(swap._leafNumber)   return swap._leafNumber;
        return 'MAT:' + fpHash(swap.fromNumber + '|' + vbMatKey(swap) + '|' + swap.materialart);
    }
    return swap.toNumber;
}

// Fields of a copy with another material (Feige 27.11., E2/E3): none of the original's Ausführung numbers - they
// would make the copy variant-bearing, show the original's articles and let a preset replace it. Ausführung 1 is
// the new material and surface. The other properties stay (Feige 20.11.: "Alle anderen iProperties aber auch eintragen").
function vbMaterialCopyValues(material, surface) {
    let ids    = vb.fieldIds, values = vbNoOriginalNumbers();
    let set    = (id, v) => { if(ids[id]) values[ids[id]] = v; };
    for(let n of [2, 3, 4]) { set('genWerk' + n, ''); set('oberflBeh' + n, ''); set('ausfuehrung' + n, ''); }
    set('genWerk1', material);
    set('oberflBeh1', surface || '');
    return values;
}

// GEN-TITLE1..4 and SAP-Nummer1..4 empty: a generated assembly or copy carries no article of its original (Feige 27.11.,
// decision Philipp: also assembly variants). Kept, 2047106 in GEN-TITLE1 of a Füllventileinheit variant reads as its
// article, and a variant with two Ausführungen would count as variant-bearing and be replaced by a preset.
function vbNoOriginalNumbers() {
    let values = {};
    for(let n of [1, 2, 3, 4]) for(let id of ['genTitle' + n, 'sapNr' + n]) if(vb.fieldIds[id]) values[vb.fieldIds[id]] = '';
    return values;
}

// The BOM_FINGERPRINT stored on a material-variant leaf (also the leaf-dedup search key).
function vbLeafFingerprint(swap) {
    return fpHash(swap.fromNumber + '|' + vbMatKey(swap) + '|' + swap.materialart);
}

// Speaking variant title, WS-241 (Variants Manager) convention: "<base name> - <change labels>".
// Base name = descriptor stripped of its leading "<number> - " and trailing "[REV:x]".
function vbBaseName(title, number) {
    let name = title || '';
    if(number && name.indexOf(number + ' - ') === 0) name = name.substring((number + ' - ').length);
    return name.replace(/\s*\[REV:[^\]]*\]\s*$/, '').trim();
}

// Distinct change labels across all swaps in this save: material name (mode 'material') or the
// replacement's title (mode 'replace'). ponytail: labels are global to the save, not per-subtree,
// so with several swaps in different branches a title may list a sibling branch's label too. Fine
// for the common single-swap case; refine to per-node subtree labels if that becomes confusing.
function vbSwapLabels() {
    let labels = [];
    // An Ausführung is named by its article, also when an existing item is reused (its title would be the whole descriptor).
    for(let e in vb.swaps) { let s = vb.swaps[e]; labels.push(s.mode === 'material' ? vbMatKey(s) : s.mode === 'execution' ? s.toNumber : s.toTitle); }
    return labels.filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
}

// Base name without the original's article and NUMBER (Feige 27.11.: a variant shows no number of its original).
function vbVariantTitle(baseTitle, baseNumber, labels, baseArticle) {
    let base   = vbName(baseTitle, baseNumber, baseArticle);
    let suffix = labels.filter(Boolean).join(' / ');
    if(base === '') return baseTitle || '';
    return suffix ? base + ' - ' + suffix : base;
}

// Base-item back-references (WS-241 convention: BASE_ITEM_NUMBER + DMS_ID_BASE_ITEM as text).
// addFieldToPayload silently drops fields that don't exist in the workspace, so this is a no-op
// until those fields are created in WS 57 - then it just starts populating them.
function vbBaseRefFields(baseNumber, baseLink) {
    let dmsId = baseLink ? (baseLink.split('/items/')[1] || '') : '';
    return [
        { id : (config.fieldIds.baseItemNumber || 'BASE_ITEM_NUMBER'), value : baseNumber },
        { id : (config.fieldIds.dmsIdBaseItem  || 'DMS_ID_BASE_ITEM'), value : dmsId },
        { id : (config.fieldIds.baseItem       || 'BASE_ITEM'),        value : baseLink, type : 'single-select' }
    ];
}

// Text of one deviation row in the top variant's Grid tab (WS-241 "Parts List" convention).
function vbChangeText(s) {
    if(s.mode === 'material')  return 'Werkstoff ' + vbMatKey(s);
    if(s.mode === 'execution') return 'Ausführung ' + s.slot + (s.material ? ' · ' + s.material : '');
    return 'Tausch';
}

// One Grid row per swap on the new top variant: original position, part used instead, what changed.
// So the item shows its deviations from the base in standard Fusion Manage, without the editor.
// ponytail: writes every swap of this save; with stops in two separate branches the top only holds one of
// them, the other branch's rows would land there too. Filter swaps by the top's subtree if that ever occurs.
async function vbWriteDeviations(link) {
    let g = config.gridFieldIds;
    if(!g) return;
    for(let edgeId in vb.swaps) {
        let s = vb.swaps[edgeId];
        await $.post('/plm/add-grid-row', { link : link, data : [
            { fieldId : g.original, value : s.fromLink, type : 'single-select' },
            { fieldId : g.variant,  value : s.toLink,   type : 'single-select' },
            { fieldId : g.change,   value : vbChangeText(s) }
        ]});
    }
}

// An original lists its variants in its own Variante tab: one row per new variant, Originalteil = the original itself.
// The opened assembly gets its new top variant, a part its new copy or Ausführung (Feige 27.11.: "welche Kopien gibt es
// von diesem Teil"). Assemblies in between are not listed, so the tabs stay readable.
// A locked or read-only original must not break the save: the caller gets false and says so.
async function vbListOnOriginal(original, variant, change) {
    let g = config.gridFieldIds;
    if(!g || !original || !variant) return true;
    if(change === undefined) change = Object.values(vb.swaps).map(vbChangeText).filter((v, i, a) => a.indexOf(v) === i).join('; ').slice(0, 200);
    try {
        let r = await $.post('/plm/add-grid-row', { link : original, data : [
            { fieldId : g.original, value : original, type : 'single-select' },
            { fieldId : g.variant,  value : variant,  type : 'single-select' },
            { fieldId : g.change,   value : change }
        ]});
        return !(r && r.error);   // the route answers 200 with error:true when Fusion refuses
    } catch(e) {
        console.log('variants-bom: variant not listed on its original', original, e);
        return false;
    }
}

// Add the customer / order to the variant, keeping earlier ones: a reused variant lists everyone who uses it.
async function vbAddKundeAuftrag(link, kunde) {
    let id = vb.fieldIds.kundeAuftrag;
    if(!id || isBlank(kunde)) return;
    let d    = await $.get('/plm/details', { link : link });
    let list = getSectionFieldValue(d.data.sections, id, '').split(',').map(v => v.trim()).filter(Boolean);
    if(list.includes(kunde)) return;
    list.push(kunde);
    await vbEditFields(link, [{ id : id, value : list.join(', ') }]);
}


// Planning (read-only) ----------------------------------------------------------------

// Annotate each node with _changed and _fp. A node is changed if a direct child edge is
// swapped or any descendant changed. _fp is the fingerprint of the post-swap composition.
function vbPlanFingerprints(node) {
    let changed = false;
    let entries = [];

    for(let c of node.children) {
        let cfp;
        if(vb.swaps[c.edgeId]) {
            cfp = vbSwapIdentity(vb.swaps[c.edgeId]);   // replace, execution -> article; material -> synthetic leaf id
            changed = true;
        } else if(c.children && c.children.length) {
            let r = vbPlanFingerprints(c);
            if(r.changed && vbStopsAt(c)) {   // not variant-bearing: stays unchanged, the change ends below it
                c._changed = false;
                c._stopped = true;
                cfp = computeFingerprint(c);
            } else {
                cfp = r.fp;
                if(r.changed) changed = true;
            }
        } else {
            cfp = vbIdentity(c);
        }
        entries.push(cfp + '×' + normalizeQty(c.quantity));
    }

    node._changed = changed;
    node._fp      = changed ? fpHash(entries.slice().sort().join('|')) : computeFingerprint(node);
    return { changed : changed, fp : node._fp };
}

// Bottom-up list of changed assemblies (post-order).
// Fingerprints, stop rule (the opened assembly included) and the changed assemblies, bottom-up.
function vbPlan(tree) {
    vbPlanFingerprints(tree);
    if(tree._changed && vbStopsAt(tree)) { tree._changed = false; tree._stopped = true; }
    // A sub-assembly used at several positions is one item: build its variant once and use it everywhere
    // (same item = same BOM = same fingerprint). Without this, a part in a shared weldment created that
    // weldment's variant once per position, all identical.
    return vbCollectChanged(tree, []).filter((n, i, all) => all.findIndex(m => m.link === n.link) === i);
}

// Choices below a swapped position: the swap brings its own item with its own BOM, so they change nothing.
// Left in, they were still created, put into the title and listed in the Variante tab (Knotenblech of a
// Standrohr that was itself swapped for another Ausführung).
function vbShadowedSwaps(node, swaps, below) {
    let out = [];
    for(let c of node.children || []) {
        let swapped = !!swaps[c.edgeId];
        if(below && swapped) out.push(String(c.edgeId));
        out = out.concat(vbShadowedSwaps(c, swaps, below || swapped));
    }
    return out;
}

function vbCollectStopped(node, acc) {
    if(node._stopped) acc.push(node);
    for(let c of (node.children || [])) vbCollectStopped(c, acc);
    return acc;
}

function vbCollectChanged(node, acc) {
    for(let c of node.children) vbCollectChanged(c, acc);
    if(node._changed) acc.push(node);
    return acc;
}


// Orchestration -----------------------------------------------------------------------

async function saveVariant() {

    appendOverlay(false);

    try {

        await new Promise(res => ensureVariantFlags(res));

        vb.wsSections = (await $.get('/plm/sections', { wsId : vb.ws.id, useCache : true })).data;

        await ensureArticles();

        let tree = buildTreeFromDOM();
        for(let edgeId of vbShadowedSwaps(tree, vb.swaps, false)) clearSwap(edgeId);

        // Resolve each swap so its parent fingerprint can be computed.
        //   replace  -> read the replacement's identity
        //   material -> compute the leaf fingerprint and look for an existing identical leaf (dedup)
        for(let edgeId in vb.swaps) {
            let s = vb.swaps[edgeId];
            if(s.mode === 'material') {
                s._leafFp       = vbLeafFingerprint(s);
                s._leafExisting = await vbFindByFingerprint(s._leafFp);
            } else if(s.mode === 'replace') {
                s.toNumber = await vbGetItemIdentity(s.toLink);   // 'execution' already carries its article number
            }
        }

        let changed = vbPlan(tree);

        // Nothing at all to do. A stop right above a chosen Ausführung still creates that position's item.
        if(changed.length === 0 && Object.keys(vb.swaps).length === 0) { $('#overlay').hide(); return; }

        // Model: VARIANT_ALLOWED marks the variation-point PARTS (what may be varied). Every assembly
        // from a varied part up to the opened root is taken along automatically (new variant + marker) -
        // no per-assembly flag, no block. `changed` already holds exactly that chain (structural).

        // Dedup search per changed assembly.
        for(let n of changed) n._existing = await vbFindByFingerprint(n._fp);

        $('#overlay').hide();
        vbShowPlan(tree, changed);

    } catch(e) {
        $('#overlay').hide();
        console.log('variants-bom saveVariant error', e);
        showErrorMessage('Speichern fehlgeschlagen', 'Die Variante konnte nicht vorbereitet werden. Details stehen in der Browser-Konsole.');
    }
}

// Shown in texts: the APplus article first, the NUMBER (FEOD / Vault id) in brackets; NUMBER alone without article.
function vbShown(article, number) {
    return (article && article !== number) ? article + ' (' + number + ')' : (number || article || '');
}

// Escapes a value from Fusion / APplus before it goes into an .html() string.
function vbEsc(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, c => ({ '&' : '&amp;', '<' : '&lt;', '>' : '&gt;', '"' : '&quot;', "'" : '&#39;' })[c]);
}

// The part a swap starts from, as vbShown.
function vbSwapFrom(s) {
    return vbShown(vbSwapArticle(s), s.fromNumber);
}

function vbSwapArticle(s) {
    return s.row ? vbArticleOf(s.row.attr('data-dmsid'), s.fromNumber) : '';
}

// Render the plan into #item with a confirm button. No writes yet.
function vbShowPlan(tree, changed) {

    let elem = $('#item').removeClass().addClass('surface-level-3').html('');

    $('<div></div>').appendTo(elem).addClass('panel-header').html('Variantenplan');

    let body = $('<div></div>').appendTo(elem).addClass('panel-content').css({ padding : '16px', overflow : 'auto' });

    // Material-variant leaves (Phase 8): created/reused before the assemblies that use them.
    for(let edgeId in vb.swaps) {
        let s = vb.swaps[edgeId];
        if(s.mode !== 'material') continue;
        let line = $('<div></div>').appendTo(body).css({ margin : '6px 0' });
        if(s._leafExisting) line.html('↻ Vorhandene Kopie <b>' + vbEsc(vbShown(s._leafExisting.article, s._leafExisting.number)) + '</b> von „' + vbEsc(vbSwapFrom(s)) + '“ mit ' + vbEsc(vbMatKey(s)) + ' wiederverwenden');
        else                line.html('＋ Kopie von <b>' + vbEsc(vbSwapFrom(s)) + '</b> mit ' + vbEsc(vbMatKey(s)) + ' anlegen – das Original bleibt, die Kopie braucht eine neue Artikelnummer');
    }

    // Ausführung choices: existing articles are reused, missing ones become one new variant item each.
    let newArticles = {};
    for(let edgeId in vb.swaps) {
        let s = vb.swaps[edgeId];
        if(s.mode !== 'execution') continue;
        let line = $('<div></div>').appendTo(body).css({ margin : '6px 0' });
        if(s.toLink) line.html('↻ <b>' + vbEsc(s.toNumber) + '</b> (Ausführung ' + s.slot + ') für „' + vbEsc(vbSwapFrom(s)) + '“ verwenden' +
                               (s.ambiguous ? ' – ' + s.ambiguous + ' Items tragen diesen Artikel, verwendet wird ' + vbEsc(s.toTitle) + '. Bitte prüfen.' : ''));
        else { newArticles[s.toNumber] = true; line.html('＋ <b>' + vbEsc(s.toNumber) + '</b> (Ausführung ' + s.slot + ') als Variante von „' + vbEsc(vbSwapFrom(s)) + '“ anlegen'); }
    }

    for(let n of changed) {
        let line = $('<div></div>').appendTo(body).css({ margin : '6px 0' });
        if(n._existing) {
            line.html('↻ Vorhandene <b>' + vbEsc(vbShown(n._existing.article, n._existing.number)) + '</b> für „' + vbEsc(vbShown(n.article, n.number)) + '“ wiederverwenden (gleiche Stückliste)');
        } else {
            line.html('＋ Neue Variante von <b>' + vbEsc(vbShown(n.article, n.number)) + '</b> anlegen');
        }
    }

    if(vb.importHead) {
        $('<div></div>').appendTo(body).css({ margin : '6px 0', fontWeight : 'bold' })
            .text(tree._changed ? 'Standardvariante APplus ' + vb.importHead + ': der Kopf erhält Artikel ' + vb.importHead + ' und die APplus-Stückliste.'
                                : 'Standardvariante APplus ' + vb.importHead + ': der Kopf entsteht nicht (Stopp), der Artikel wird nicht zugeordnet.');
    }

    for(let n of vbCollectStopped(tree, [])) {
        $('<div></div>').appendTo(body).css({ margin : '6px 0', opacity : 0.75 })
            .text('⛔ Stopp bei ' + vbShown(n.article, n.number) + ': nicht variantentragend (keine zweite Ausführung), bleibt unverändert – darüber entsteht keine Variante.');
    }

    // Material leaves count too: with a stop above them they are the only thing created.
    let leaves      = Object.values(vb.swaps).filter(s => s.mode === 'material');
    let reuseCount  = changed.filter(n => n._existing).length + leaves.filter(s => s._leafExisting).length;
    let createCount = changed.filter(n => !n._existing).length + Object.keys(newArticles).length + leaves.filter(s => !s._leafExisting).length;

    $('<div></div>').appendTo(body).css({ margin : '12px 0', opacity : 0.7 })
        .html(createCount + ' neu anlegen, ' + reuseCount + ' wiederverwenden.');

    let kunde = $('<input>').attr({ type : 'text', placeholder : 'Kunde / Auftrag (optional)' })
        .css({ width : '100%', boxSizing : 'border-box', marginBottom : '12px' });
    if(vb.fieldIds.kundeAuftrag) kunde.appendTo(body);

    $('<div></div>').appendTo(body)
        .addClass('button').addClass('default').addClass('with-icon').addClass('icon-create')
        .html('Bestätigen und anlegen')
        .click(function() { vbExecutePlan(tree, changed, kunde.val().trim()); });

    // Escape route: close the plan preview without committing. Swaps are kept (rows stay marked,
    // Save stays enabled) so the user can review the BOM and re-open the plan.
    $('<div></div>').appendTo(body)
        .addClass('button').css({ marginTop : '8px' })
        .html('Abbrechen')
        .click(function() { vbShowItemPlaceholder(); });
}

// Execute the plan bottom-up: clone/replace/stamp for creates, thread resolved links upward.
async function vbExecutePlan(tree, changed, kunde) {

    let resolved = {};   // original item link -> resolved variant/existing link
    let created  = {};   // article -> link of its new variant item
    let leaves   = [];   // links of new material variants
    let reusedLeaves = [];   // links of material variants that existed already
    let newParts = [];   // swaps that created a part (copy or Ausführung): listed on their original part

    let swaps = Object.values(vb.swaps);
    vbSaveDialog([
        { id : 'leaf',  label : 'Kopien mit anderem Werkstoff anlegen', count : swaps.filter(s => s.mode === 'material' && !s._leafExisting).length },
        { id : 'exec',  label : 'Ausführungen anlegen',        count : new Set(swaps.filter(s => s.mode === 'execution' && !s.toLink).map(s => s.toNumber)).size },
        { id : 'asm',   label : 'Baugruppen anlegen',          count : changed.filter(n => !n._existing).length },
        { id : 'final', label : 'Reiter Variante und Kunde',   count : 1 }
    ]);

    try {

        // Resolve material swaps to a concrete leaf link first (reuse or clone->set MATERIAL->stamp).
        // The assembly loop below then treats swap.toLink uniformly, exactly like a replace swap.
        for(let edgeId in vb.swaps) {
            let s = vb.swaps[edgeId];
            if(s.mode !== 'material') continue;

            if(s._leafExisting) { s.toLink = s._leafExisting.link; reusedLeaves.push(s.toLink); continue; }

            let leaf  = await vbCloneAssembly(s.fromLink, vbMaterialCopyValues(s.material, s.surface));   // works for leaves too (shallow clone)
            let extra = [
                { id : vb.fieldIds.material, value : s.material },
                { id : 'TITLE',              value : vbVariantTitle(s.fromTitle, s.fromNumber, [vbMatKey(s)], vbSwapArticle(s)) }
            ].concat(vbBaseRefFields(s.fromNumber, s.fromLink));
            // ponytail: 'keep' (same NUMBER, only MATERIAL differs) resets the number but does NOT make
            // regular leaves carry material in their identity -> cross-assembly dedup stays number-only.
            // That is the documented O(n) ceiling; 'new' is primary. Upgrade: add material to leaf identity.
            if(config.materialVariantNumbering === 'keep') extra.push({ id : vb.fieldIds.number, value : s.fromNumber });
            await vbStampFingerprint(leaf, s._leafFp, extra);   // fp + IS_VARIANT + material + title + base refs
            s.toLink = leaf;
            leaves.push(leaf);
            newParts.push(s);
            vbSaveStep('leaf', leaves.length);
        }
        vbSaveStepDone('leaf');

        // New copies count by their number from now on (vbSwapIdentity): the assemblies above them get fingerprints a
        // later save or "Hier verwenden" will find again. Recomputed and searched once more before anything is built.
        if(leaves.length) {
            for(let s of Object.values(vb.swaps)) if(s.mode === 'material' && !s._leafExisting && s.toLink) s._leafNumber = await vbGetItemIdentity(s.toLink);
            vbPlan(tree);
            for(let n of changed) n._existing = await vbFindByFingerprint(n._fp);
        }

        // Ausführungen without an item: one variant item per article, however many positions chose it.
        // Reuse needs no fingerprint here, the article search in recordExecutionSwap finds the item next time.
        for(let edgeId in vb.swaps) {
            let s = vb.swaps[edgeId];
            if(s.mode !== 'execution' || s.toLink) continue;

            if(!created[s.toNumber]) {
                let item = await vbCloneAssembly(s.fromLink);
                await vbEditFields(item, [
                    { id : vb.fieldIds.artikelNummer, value : s.toNumber },
                    { id : vb.fieldIds.isVariant,     value : true       },
                    { id : vb.fieldIds.material,      value : s.material },
                    { id : 'TITLE',                   value : vbVariantTitle(s.fromTitle, s.fromNumber, [s.toNumber, s.material], vbSwapArticle(s)) }
                ].concat(vbBaseRefFields(s.fromNumber, s.fromLink)));
                created[s.toNumber] = item;
                newParts.push(s);
                vbSaveStep('exec', Object.keys(created).length);
            }
            s.toLink = created[s.toNumber];
        }
        vbSaveStepDone('exec');

        let built = 0;

        for(let n of changed) {

            if(n._existing) { resolved[n.link] = n._existing.link; continue; }

            let cloneLink = await vbCloneAssembly(n.link, vbNoOriginalNumbers());

            let prev = [], next = [];
            for(let c of n.children) {
                let newLink = null;
                if(vb.swaps[c.edgeId])      newLink = vb.swaps[c.edgeId].toLink;
                else if(resolved[c.link])   newLink = resolved[c.link];
                if(newLink && newLink !== c.link) { prev.push(c.link); next.push(newLink); }
            }

            if(prev.length) await vbReplaceBOMItems(cloneLink, prev, next);

            let extra = [{ id : 'TITLE', value : vbVariantTitle(n.title, n.number, vbSwapLabels(), n.article) }]
                            .concat(vbBaseRefFields(n.number, n.link));
            await vbStampFingerprint(cloneLink, n._fp, extra);   // fp + IS_VARIANT + title + base refs

            resolved[n.link] = cloneLink;
            vbSaveStep('asm', ++built, vbShown(n.article, n.number));
        }
        vbSaveStepDone('asm');

        // The result: the opened assembly's variant, or - with a stop at it - the highest new assembly of every branch
        // (a shared sub-assembly changes in several branches, none of them is "the" variant). Without assemblies:
        // the new position itself.
        let tops = resolved[tree.link] ? [ tree ] : vbBranchTops(tree);
        let topLinks = tops.map(n => resolved[n.link]).filter((l, i, a) => l && a.indexOf(l) === i);
        if(topLinks.length === 0) topLinks = [ Object.values(created)[0] || leaves[0] || reusedLeaves[0] ].filter(Boolean);
        let topLink = topLinks[0] || null;

        // Standard variant: the head (new or reused) is that APplus article.
        let stamped = '';
        if(vb.importHead && resolved[tree.link]) {
            await vbStampStandardVariant(resolved[tree.link], vb.importHead);
            stamped = ' Standardvariante: Artikel ' + vb.importHead + ' zugeordnet.';
        }
        vb.importHead = null;

        // Deviations only on a newly created top assembly: a reused one has the same BOM, so it has its rows already.
        // Customer / order on every top, so each branch can be found again.
        let reusedTops = new Set(changed.filter(n => n._existing).map(n => n._existing.link));
        let topIsNew   = changed.length > 0 && topLink && !reusedTops.has(topLink);
        if(changed.length > 0) for(let link of topLinks) {
            if(!reusedTops.has(link)) await vbWriteDeviations(link);
            await vbAddKundeAuftrag(link, kunde);
        }

        // New top variants also go into their original's Variante tab (a reused one is listed there already).
        let notListed = 0;
        for(let n of tops) {
            let link = resolved[n.link];
            if(link && !reusedTops.has(link) && !(await vbListOnOriginal(n.link, link))) notListed++;
        }
        for(let s of newParts) if(!(await vbListOnOriginal(s.fromLink, s.toLink, vbChangeText(s)))) notListed++;

        vb.articles = null;   // the new variant items carry articles too
        vb.variants = null;
        vb.executions = null;

        vbSaveStepDone('final');

        // With a stop the opened assembly stays as it is: say so, otherwise "nothing happened" is all one sees.
        // The result is opened on request (buttons), not by itself: a popup blocker may swallow that silently.
        let counts  = (changed.filter(n => !n._existing).length + Object.keys(created).length + leaves.length) + ' neu angelegt, ' +
                      (changed.filter(n => n._existing).length + reusedLeaves.length) + ' wiederverwendet.';
        let entries = [];
        for(let link of topLinks.slice(0, 8)) entries.push({ link : link, title : ((await $.get('/plm/details', { link : link })).data || {}).title || link });
        let text;
        if(resolved[tree.link])   text = counts + (topIsNew ? ' Neue Variante:' : ' Vorhandene Variante:');
        else if(changed.length)   text = counts + ' Keine Variante von ' + vbShown(tree.article, tree.number) + ' (Stopp: nicht variantentragend). ' +
                                         (topLinks.length > 1 ? topLinks.length + ' Baugruppen-Varianten in getrennten Zweigen' +
                                                                (topLinks.length > entries.length ? ', die ersten ' + entries.length : '') + ':'
                                                              : 'Neue Baugruppen-Variante:');
        else                      text = counts + (topLink ? ' Die geöffnete Baugruppe bleibt unverändert (Stopp: nicht variantentragend). Variantenteil:' : '');
        if(notListed) text += ' Hinweis: Am Original konnte die Variante nicht im Reiter Variante eingetragen werden (Schreibrecht?).';
        vbSaveDialogDone(text + stamped, entries);

        vb.swaps = {};
        $('#button-save').addClass('disabled');
        vbShowItemPlaceholder();

    } catch(e) {
        $('#vb-save-dialog').hide();
        $('#overlay').hide();
        console.log('variants-bom execute error', e);
        showErrorMessage('Anlegen fehlgeschlagen', 'Einige Items können schon angelegt sein. Details stehen in der Browser-Konsole.');
    }
}


// =====================================================================================
// Order BOM (#23358): the opened assembly as saved, resolved to articles and checked
// against the APplus exports. Unsaved choices are no order BOM yet, so they block.
// =====================================================================================

// One line per BOM position, root first. id = path: a sub-assembly used twice repeats its edge ids.
function vbOrderLines(tree, variants, executions) {

    let lines = [];

    let add = function(node, parent, totalQty) {
        let id      = node.path || 'root';
        let dmsId   = node.link.split('/').pop();
        let variant = variants[dmsId];
        let qty     = (node.edgeId === null) ? 1 : parseFloat(node.quantity);
        lines.push({
            id       : id,
            parent   : parent,
            pos      : node.pos || '',
            number   : node.number,
            article  : node.article,
            title    : vbBaseName(node.title, node.number),
            qty      : qty,
            totalQty : totalQty * qty,
            assembly : node.children.length > 0,
            variant  : !!variant,
            material : variant ? variant.material : '',
            base     : variant ? variant.base : '',
            baseArticle : variant ? vbArticleOf(variant.baseDmsId, variant.base) : '',   // '' -> original not in APplus, nothing to create
            executions : executions[dmsId] || {}
        });
        for(let c of node.children) add(c, id, totalQty * qty);
    };

    add(tree, null, 1);

    return lines;

}

async function vbOrderBom(show) {

    show = show || vbShowOrderBom;

    if(!vb.root) return;

    if(Object.keys(vb.swaps).length > 0) {
        showErrorMessage('Nicht gespeichert', 'Erst die Variante speichern und öffnen: Die Stammstückliste zeigt den gespeicherten Stand.');
        return;
    }

    appendOverlay(false);

    try {

        await ensureArticles();
        await ensureVariantItems();
        await ensureExecutions();

        let lines  = vbOrderLines(buildTreeFromDOM(), vb.variants, vb.executions);
        let r      = await $.ajax({ url : '/applus/order-bom', method : 'POST', contentType : 'application/json',
                                    data : JSON.stringify({ lines : lines, genTitle : show !== vbShowOrderBom }) });
        let linked = await vbLinkedApplusBoms();

        $('#overlay').hide();
        show(r.data, lines, linked);

    } catch(e) {
        $('#overlay').hide();
        console.log('variants-bom order BOM error', e);
        showErrorMessage('Stammstückliste fehlgeschlagen', 'Die Stammstückliste konnte nicht aufgelöst werden. Details in der Browser-Konsole.');
    }

}

// APplus BOMs assigned to the opened assembly (field applusBoms, items flagged isApplusBom): [{ head, link, auto }],
// head = the item's ARTIKELNUMMER. Read fresh, the assignment may have changed in Fusion meanwhile.
// BOMs that belong to it beyond doubt are assigned here without asking: the head is the assembly's own article or
// one of its Ausführungen (GEN-TITLE1..4), Feige's own key. Not for generated variants, they copy the base's
// Ausführungen. Matches by content only stay proposals.
async function vbLinkedApplusBoms() {

    let d      = await $.get('/plm/details', { link : vb.root.link, useCache : false });
    let value  = getSectionFieldValue(d.data.sections, vb.fieldIds.applusBoms, []);
    let links  = (Array.isArray(value) ? value : []).map(v => v.link).filter(Boolean);
    let linked = await Promise.all(links.map(async link => {
        let r = await $.get('/plm/details', { link : link, useCache : true });
        return { head : getSectionFieldValue(r.data.sections, vb.fieldIds.artikelNummer, ''), link : link };
    }));

    if(/^t/i.test(String(getSectionFieldValue(d.data.sections, vb.fieldIds.isVariant, '')))) return linked;

    let own  = new Set([ 'artikelNummer', 'genTitle1', 'genTitle2', 'genTitle3', 'genTitle4' ]
                   .flatMap(id => String(getSectionFieldValue(d.data.sections, vb.fieldIds[id], '')).split(/\s+/)));
    let boms = (await $.get('/applus/summary')).data.boms;   // item = the export's item in Fusion
    let auto = boms.filter(b => b.item && own.has(b.head) && !linked.some(l => l.head === b.head))
                   .map(b => ({ head : b.head, link : b.item, auto : true }));

    if(auto.length === 0) return linked;

    try {
        await vbWriteApplusBoms(linked.concat(auto));
        return linked.concat(auto);
    } catch(e) {
        console.log('variants-bom: automatic APplus assignment not written', e);   // e.g. no edit permission
        return linked;
    }
}

// Field applusBoms of the opened assembly := the given entries.
async function vbWriteApplusBoms(entries) {
    if(!vb.wsSections) vb.wsSections = (await $.get('/plm/sections', { wsId : vb.ws.id, useCache : true })).data;
    let sections = [];
    addFieldToPayload(sections, vb.wsSections, null, vb.fieldIds.applusBoms, entries.map(e => e.link), false, 'multi-select');
    await $.post('/plm/edit', { link : vb.root.link, sections : sections });
}

// Assign APplus BOM head to the opened assembly: its item is added to field applusBoms, after a confirmation.
// Returns the new entry, or null when cancelled or the BOM has no item in Fusion.
async function vbLinkApplusBom(head, linked) {

    if(!confirm('APplus-Stückliste ' + head + ' der Baugruppe "' + vb.root.title + '" zuordnen?')) return null;

    let r    = await $.post('/plm/search', {
        wsId   : vb.ws.id,
        fields : [ vb.fieldIds.number, 'DESCRIPTOR', vb.fieldIds.isApplusBom ],
        filter : [{ field : vb.fieldIds.artikelNummer, type : 0, comparator : 15, value : head }]
    });
    let item = ((r.data && r.data.row) || []).find(row => /^t/i.test(getSearchResultFieldValue(row, vb.fieldIds.isApplusBom, '')));
    if(!item) { showErrorMessage('Nicht in Fusion Manage', 'Zur APplus-Stückliste ' + head + ' gibt es in Fusion Manage noch kein Item.'); return null; }

    let entry = { head : head, link : '/api/v3/workspaces/' + vb.ws.id + '/items/' + item.dmsId };
    await vbWriteApplusBoms(linked.concat(entry));

    return entry;
}

// ------------------------------------------------------------------------------------------
// "APplus-Check": second view of the same check, built around Feige's two questions -
// what of this order BOM is missing in APplus, and what does APplus have that the CAD lacks.
// One row per article with its total quantity instead of one row per position.
// ------------------------------------------------------------------------------------------

// Group per check status, its colour (same code as the comparison: green ok, blue missing in APplus, yellow to check)
// and the short note on the BOM row.
const vbCheckWhere = { TO_CREATE : 'create', CHECK_MASTER : 'check', NOT_IN_EXPORTS : 'check', NO_ARTICLE : 'noArticle', MULTI_NUMBER : 'multi', IN_APPLUS : 'ok', BOM_MATCH : 'ok' };
const vbCheckTone  = { create : 'blue', check : 'yellow', noArticle : 'yellow', multi : 'yellow', ok : 'green' };
const vbCheckBadge = { create : 'anlegen', check : 'prüfen', noArticle : 'ohne Artikel-Nr.', multi : 'mehrere Nummern', ok : '' };

// Checked order BOM lines (status from /applus/order-bom) grouped per article (or number without article).
function vbCheckGroups(checked) {
    let groups = { create : [], check : [], noArticle : [], multi : [], ok : [] };
    let where  = vbCheckWhere;
    let seen   = {};
    for(let l of checked) {
        let group = where[l.status];
        if(!group) continue;   // MERGED: no line of its own
        let key = group + '|' + (l.article || l.number);
        if(seen[key]) { seen[key].qty += l.totalQty; seen[key].ids.push(l.id); continue; }
        seen[key] = { article : l.article || '', number : l.number, title : l.title, material : l.material || '', qty : l.totalQty, assembly : l.assembly, ids : [ l.id ],
                      options : Object.keys(l.executions || {}) };   // GEN-TITLE numbers, shown where no single article is set
        groups[group].push(seen[key]);
    }
    return groups;
}

async function vbShowApplusCheck(data, lines, linked) {

    vbSetView('button-applus-check');
    let elem  = $('#item').removeClass().addClass('surface-level-3').html('');
    let body  = $('<div></div>').appendTo(elem).addClass('panel-content').css({ padding : '16px', overflow : 'auto' });
    let g     = vbCheckGroups(data.lines);
    let heads = linked.map(l => l.head).concat(data.heads.map(h => h.head).filter(h => !linked.some(l => l.head === h)));

    $('<div></div>').prependTo(elem).addClass('panel-header').text('APplus-Check · ' + vb.root.title);
    vbFilterNote(body);
    let fixed = vbFixedPaths();

    let list = function(title, items, hint, tone) {
        let head = $('<div></div>').appendTo(body).addClass('vb-cmp-heading');
        $('<span></span>').appendTo(head).addClass('vb-diff-chip vb-diff-chip-' + tone).text(items.length);
        $('<span></span>').appendTo(head).text(' ' + title);
        if(hint) $('<div></div>').appendTo(body).addClass('vb-cmp-source').text(hint);
        for(let i of items) $('<div></div>').appendTo(body).addClass('vb-check-item vb-check-' + tone)
            .toggleClass('vb-fixed-part', i.ids.every(id => fixed.has(id)))
            .text([i.article || (i.options.length ? '' : i.number), vbName(i.title, i.number, i.article), i.material, i.qty + ' Stk',
                   !i.article && i.options.length ? 'GEN-TITLE: ' + i.options.join(', ') : ''].filter(Boolean).join(' · '));
    };

    // 1 - what to create in APplus
    // Feige 27.11. (video): the green "already there" count read as part of what to create. Its own heading now, first.
    $('<div></div>').appendTo(body).css({ fontWeight : 600, fontSize : '15px' }).text('1 · Artikel in APplus');
    let okLine = $('<div></div>').appendTo(body).css({ margin : '6px 0' });
    $('<span></span>').appendTo(okLine).addClass('vb-diff-chip vb-diff-chip-green').text(g.ok.length);
    $('<span></span>').appendTo(okLine).text(' gibt es schon in den APplus-Exporten' + (g.create.length + g.check.length + g.noArticle.length + g.multi.length === 0 ? ', nichts anzulegen oder zu prüfen.' : '. Anzulegen oder zu prüfen:'));
    if(g.create.length) list('Neu anlegen', g.create, 'Neue Baugruppen und Teile dieser Variante, noch ohne APplus-Artikel.', 'blue');
    if(g.check.length)  list('Im Artikelstamm prüfen', g.check, 'Nicht in den ' + data.exports + ' Stücklisten-Exporten. Ob der Artikel in APplus existiert, zeigt erst der Artikelstamm.', 'yellow');
    if(g.noArticle.length) list('Ohne eindeutige Artikelnummer', g.noArticle, 'Feld Artikelnummer leer, daher nicht prüfbar. Wo vorhanden, stehen die Nummern aus GEN-TITLE dabei.', 'yellow');
    if(g.multi.length) list('Mehrere Nummern in einer Ausführung', g.multi, 'Der Check wählt keine dieser Nummern aus. Zum Nachpflegen im CAD: alle ' + new Set(vbMultiNumberItems().map(m => m.number)).size +
                            ' betroffenen Items stehen im Excel-Export, Blatt „Mehrere Nummern“.', 'yellow');

    // Same colours on the BOM rows and in the model (vbMarkDiff), red rows for what only APplus has.
    let marks = data.lines.filter(l => l.parent !== null && vbCheckWhere[l.status]).map(l => {
        let group = vbCheckWhere[l.status];
        return { fmIds : [l.id], tone : vbCheckTone[group], badge : vbCheckBadge[group] };
    });
    vbMarkDiff(marks);

    // 2 - what only APplus has
    $('<div></div>').appendTo(body).css({ fontWeight : 600, fontSize : '15px', marginTop : '20px' }).text('2 · Nur in APplus, fehlt in Fusion Manage');
    if(heads.length === 0) {
        $('<div></div>').appendTo(body).css({ margin : '6px 0' }).text('Keine passende APplus-Stückliste gefunden.');
    } else {
        let select = $('<select></select>').appendTo(body).attr('id', 'vb-head').css({ margin : '6px 0', width : '100%' });
        if(linked.length === 0) $('<option></option>').appendTo(select).val('').text('– Vorschlag zum Vergleichen wählen –');
        let weak = new Set(data.heads.filter(h => h.weak).map(h => h.head));
        let info = {}; for(let h of data.heads) info[h.head] = h;
        let text = h => [h, info[h] && info[h].name, info[h] ? info[h].hits + ' von ' + info[h].size + ' Artikeln hier gefunden' : ''].filter(Boolean).join(' · ');
        for(let [ name, list ] of [ [ 'Zugeordnet', heads.filter(h => linked.some(l => l.head === h)) ],
                                    [ 'Vorschläge: viele gleiche Artikel', heads.filter(h => !linked.some(l => l.head === h) && !weak.has(h)) ],
                                    [ 'Schwache Treffer: nur einzelne gleiche Artikel', heads.filter(h => !linked.some(l => l.head === h) && weak.has(h)) ] ]) {
            if(list.length === 0) continue;
            let group = $('<optgroup></optgroup>').appendTo(select).attr('label', name);
            for(let h of list) $('<option></option>').appendTo(group).val(h).text(text(h));
        }
        let out = $('<div></div>').appendTo(body);
        let show = async function() {
            let head = select.val();
            if(!head) { vbMarkDiff(marks); out.html('').append($('<div></div>').addClass('vb-cmp-source').text('Keine APplus-Stückliste zugeordnet. Verglichen wird erst, wenn ein Vorschlag gewählt ist.')); return; }
            out.html('').text('…');
            let r = await $.ajax({ url : '/applus/order-bom', method : 'POST', contentType : 'application/json', data : JSON.stringify({ lines : lines, head : head, genTitle : true }) });
            if(head !== select.val()) return;
            out.html('');
            let diff  = r.data.levels.flatMap(level => level.diff.map(d => Object.assign({ under : level.fmLabel }, d)));
            let only  = diff.filter(d => d.tone === 'red');    // raw material (gray) is classified on the server
            let raw   = diff.filter(d => d.tone === 'gray').length;
            let check = diff.filter(d => d.tone === 'yellow' || d.tone === 'blue');
            let onlyHead = $('<div></div>').appendTo(out).css({ margin : '6px 0' });
            $('<span></span>').appendTo(onlyHead).addClass('vb-diff-chip vb-diff-chip-red').text(only.length);
            $('<span></span>').appendTo(onlyHead).text(only.length ? ' Positionen nur in APplus ' + head : ' – alles aus APplus ' + head + ' ist auch in Fusion Manage.');
            for(let d of only) $('<div></div>').appendTo(out).addClass('vb-check-item vb-check-red')
                .text([d.article, d.name, d.applusQty + ' ' + (d.unit || 'Stk'), 'unter ' + vbBaseName(d.under)].filter(Boolean).join(' · '));
            vbMarkDiff(marks.concat(only.map(d => ({ tone : 'red', article : d.article, name : d.name, applusQty : d.applusQty, unit : d.unit }))));
            let notes = [];
            if(raw)          notes.push(raw + (raw === 1 ? ' Rohmaterial-Position' : ' Rohmaterial-Positionen') + ' (mm/m/kg oder unter Einzelteilen, erwartet)');
            if(check.length) notes.push(check.length + (check.length === 1 ? ' Position weicht' : ' Positionen weichen') + ' ab (Datenpflege, siehe Stammstückliste)');
            if(notes.length) $('<div></div>').appendTo(out).addClass('vb-cmp-source').css({ marginTop : '8px' }).text(notes.join(' · '));
        };
        select.change(show);
        show();
    }

    $('<div></div>').appendTo(body).addClass('vb-cmp-source').css({ marginTop : '16px' })
        .text('Quelle: ' + data.exports + ' APplus-Stücklisten-Exporte in Fusion.');

    let footer = $('<div></div>').appendTo(body).addClass('vb-cmp-footer');
    $('<div></div>').appendTo(footer).addClass('button with-icon icon-download').text('Excel exportieren').click(() => vbDownloadOrderBom(lines, true));
    $('<div></div>').appendTo(footer).addClass('button').text('Schließen').click(() => { vbClearDiffMarks(); vbShowItemPlaceholder(); });
}

// Philipp 04.12.: one view instead of "Stammstückliste" and "APplus-Check", in Feige's words. Three numbers (matches, to clarify,
// to create in APplus), every point to clarify as one sentence, everything that matches or is expected folded away.
// The detailed comparison (vbShowOrderBom) stays one click away for the data upkeep.
async function vbShowApplus(data, lines, linked) {

    vbSetView('button-order-bom');
    let elem = $('#item').removeClass().addClass('surface-level-3').html('');
    $('<div></div>').appendTo(elem).addClass('panel-header').text('APplus-Abgleich · ' + String(vb.root.title).replace(/^\s*-\s*/, ''));
    let body = $('<div></div>').appendTo(elem).addClass('panel-content vb-sum').css({ padding : '16px', overflow : 'auto' });

    // Which APplus BOM (Philipp 04.12.: the long proposal list said nothing). Only: the assigned one, for a variant the BOM of its
    // original (preselected, it shows what the variant changes), and similar assemblies of the same name. No sub-BOMs (Dichtsatz),
    // no weak hits (shared screws). Foreign BOMs are never preselected.
    let info     = {}; for(let h of data.heads) info[h.head] = h;
    let word     = t => String(t || '').replace(/^[\s\d-]+/, '').split(/[\s,]+/)[0].toLowerCase();
    let original = vb.root.baseNumber ? vbArticleOf(vb.root.baseDmsId, vb.root.baseNumber) : '';
    let options  = linked.map(l => ({ head : l.head, kind : 'zugeordnet' }));
    if(original && info[original] && !options.some(o => o.head === original)) options.push({ head : original, kind : 'Original' });
    for(let h of data.heads) if(!h.weak && !options.some(o => o.head === h.head) && word(h.name) && word(h.name) === word(vb.root.title))
        options.push({ head : h.head, kind : 'ähnlich' });
    let pick   = $('<div></div>').appendTo(body).addClass('vb-sum-source');
    let select = $('<select></select>').attr('id', 'vb-head');
    if(options.length === 0) {
        pick.text('Keine passende APplus-Stückliste zum Vergleichen. Gezeigt wird, was in APplus anzulegen ist.');
    } else {
        $('<span></span>').appendTo(pick).text('Verglichen mit APplus ');
        select.appendTo(pick);
        if(linked.length === 0 && !original) $('<option></option>').appendTo(select).val('').text('– bitte wählen –');
        let own = String(vb.root.title || '').replace(/^[\s\d-]+/, '').split(' - ')[0];   // export heads carry no name of their own
        for(let o of options) $('<option></option>').appendTo(select).val(o.head)
            .text([o.head, (info[o.head] && info[o.head].name) || (o.kind === 'ähnlich' ? '' : own), o.kind].filter(Boolean).join(' · '));
        select.val(linked.length ? linked[0].head : original || '');
    }
    let out = $('<div></div>').appendTo(body);
    select.change(() => render());
    render();

    async function render() {
        let head   = select.val();
        out.html('').text('…');
        let levels = [];
        if(head) {
            let r = await $.ajax({ url : '/applus/order-bom', method : 'POST', contentType : 'application/json', data : JSON.stringify({ lines : lines, head : head, genTitle : true }) });
            if(head !== select.val()) return;
            levels = r.data.levels;
            vb.lastDiff = { head : head, levels : levels };
        }
        out.html('');

        let container = d => /^(SET_|SELECTION_)/.test(d.status);   // the set or selection itself, its parts count
        let all     = levels.flatMap(level => level.diff.map(d => Object.assign({ level : level }, d)));
        let match   = all.filter(d => d.tone === 'green' && !container(d));
        let gray    = all.filter(d => d.tone === 'gray');
        let points  = all.filter(d => d.tone !== 'green' && d.tone !== 'gray' && !container(d)).map(d => ({ d : d, text : vbApplusSentence(d) }));
        for(let l of data.lines.filter(l => l.status === 'MULTI_NUMBER'))
            points.push({ d : { fmIds : [ l.id ] }, text : vbName(l.title, l.number, '') + ': mehrere Nummern in einer Ausführung (' + Object.keys(l.executions || {}).join(', ') + '). Die passende Nummer im Editor wählen.' });
        for(let l of data.lines.filter(l => l.status === 'CHECK_MASTER'))
            points.push({ d : { fmIds : [ l.id ] }, text : l.article + ' ' + vbName(l.title, l.number, l.article) + ': gewählte Ausführung, nicht in den APplus-Exporten. Im Artikelstamm prüfen.' });
        let create  = vbCheckGroups(data.lines).create;

        // three numbers
        let tiles = $('<div></div>').appendTo(out).addClass('vb-sum-tiles');
        let tile  = (cls, label, value) => { let t = $('<div></div>').appendTo(tiles).addClass('vb-sum-tile ' + cls);
                                              $('<div></div>').appendTo(t).text(label); $('<div></div>').appendTo(t).addClass('vb-sum-num').text(value); };
        tile('ok',   'Stimmt überein', head ? match.length + ' von ' + (match.length + points.filter(p => p.d.article).length) : '–');
        tile('warn', 'Zu klären', head ? points.length : '–');
        tile('',     'In APplus anlegen', create.length);

        if(!head && options.length) $('<div></div>').appendTo(out).addClass('vb-cmp-source').text('Dieser Baugruppe ist keine APplus-Stückliste zugeordnet. Oben eine wählen, dann wird verglichen.');

        if(head) {
            $('<div></div>').appendTo(out).addClass('vb-sum-heading').text('Zu klären');
            if(points.length === 0) $('<div></div>').appendTo(out).addClass('vb-sum-empty').text('Nichts. Die Stückliste stimmt mit APplus überein.');
            for(let p of points) {
                let row = $('<div></div>').appendTo(out).addClass('vb-sum-point').text(p.text);
                if(p.d.fmIds && p.d.fmIds.length) row.addClass('vb-cmp-link').click(() => vbFocusBomRow(p.d.fmIds[0]));
            }
        }

        $('<div></div>').appendTo(out).addClass('vb-sum-heading').text('In APplus anlegen');
        if(create.length === 0) $('<div></div>').appendTo(out).addClass('vb-sum-empty').text('Nichts. Alle Positionen haben eine Artikelnummer. Ob ein Artikel in APplus fehlt, steht unter „Zu klären“.');
        for(let i of create) $('<div></div>').appendTo(out).addClass('vb-sum-point vb-cmp-link')
            .text([vbName(i.title, i.number, i.article), vbName(i.title, i.number, i.article).includes(i.material) ? '' : i.material, i.qty + ' Stück'].filter(Boolean).join(' · ') + (i.assembly ? ' (neue Baugruppe)' : ' (neues Teil)'))
            .click(() => vbFocusBomRow(i.ids[0]));

        // the rest, folded: what matches and what is expected
        let fold = $('<div></div>').appendTo(out).addClass('vb-sum-fold');
        $('<span></span>').appendTo(fold).text([head ? match.length + ' passende Positionen' : '', gray.length ? gray.length + ' Halbzeuge und Schweißteil-Profile (wie erwartet)' : ''].filter(Boolean).join(' · '));
        $('<div></div>').appendTo(fold).addClass('button vb-btn-small').text('Alle Details').click(() => vbShowOrderBom(data, lines, linked));

        let footer = $('<div></div>').appendTo(out).addClass('vb-cmp-footer');
        $('<div></div>').appendTo(footer).addClass('button with-icon icon-download').text('Excel exportieren').click(() => vbDownloadOrderBom(lines, true));
        $('<div></div>').appendTo(footer).addClass('button').text('Schließen').click(() => { vbClearDiffMarks(); vbShowItemPlaceholder(); });

        // Two colours in the BOM and the model: green matches, orange to clarify (missing ones as orange rows on top).
        let marks = all.filter(d => !container(d) && d.tone !== 'gray').map(d => Object.assign({}, d, { tone : d.tone === 'green' ? 'green' : d.tone === 'red' ? 'red' : 'yellow', badge : d.tone === 'green' ? '' : 'zu klären' }));
        for(let i of create) marks.push({ fmIds : i.ids, tone : 'yellow', badge : 'in APplus anlegen' });
        vbMarkDiff(marks);
        $('#bom tr.vb-diff-missing').addClass('vb-diff-missing-warn').find('td').each(function() { $(this).html($(this).html().replace('Fehlt in Fusion:', 'Nur in APplus:')); });
    }
}

// One point to clarify as a sentence in Feige's words (APplus name up to the first comma).
function vbApplusSentence(d) {
    let short = s => String(s || '').split(',')[0].trim();
    let unit  = u => (!u || u === 'Stk') ? 'Stück' : u;
    // "00000105 - - Ventilkörper FVD/Z-50 - 1.4404 FOS01 - 00000105" -> "Ventilkörper FVD/Z-50 1.4404 FOS01 (00000105)"
    let parts = String(d.fmLabel || '').split(/\s-\s/).map(x => x.replace(/^[-\s]+|[-\s]+$/g, '')).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);
    let ids   = parts.filter(x => /^\d{7,8}$/.test(x)), words = parts.filter(x => !/^\d{7,8}$/.test(x));
    let fm    = d.fmArticle ? d.fmArticle + (words.length ? ' ' + words.join(' ') : ' (ohne Benennung)')
                            : words.join(' ') + (ids.length ? ' (' + ids.join(', ') + ')' : '');
    let name  = [ short(d.name), d.article ].filter(Boolean).join(' ');
    let where = d.level && d.level.depth > 0 ? ' (in ' + (short(d.level.name) || d.level.head) + ')' : '';
    switch(d.status) {
        case 'NO_MODEL'        : return name + ' steht nur in APplus, nicht im 3D-Modell' + (d.set ? ' (in APplus Teil von ' + d.set + ')' : '') + where + '.';
        case 'ONLY_FM'         : return fm + ' steht nur im 3D-Modell, nicht in APplus' + where + '.';
        case 'QTY_DIFF'        :
        case 'VIA_SET_QTY'     : return name + ': im 3D-Modell ' + d.fmQty + ' ' + unit(d.unit) + ', in APplus ' + d.applusQty + ' ' + unit(d.unit) + where + '.';
        case 'UNIT_DIFF'       : return name + ': in APplus in ' + unit(d.unit) + ' geführt' + where + '.';
        case 'OTHER_EXECUTION' :
        case 'VIA_SET_OTHER'   :
        case 'ARTICLE_DIFF'    : return short(d.name) + ': im 3D-Modell ' + (d.fmArticle || fm) + ', in APplus ' + d.article + where + '.';
        case 'CANDIDATE'       : return name + ' steht nur in APplus. Im 3D-Modell steht an dieser Stelle ' + fm + ', noch ohne Artikelnummer' + where + '.';
        default                : return name + ': ' + d.text + where + '.';
    }
}

function vbShowOrderBom(data, lines, linked) {

    vbSetView('button-order-bom');
    // vb-compare widens the panel over the viewer: Fusion and APplus side by side need the room.
    // Every other view resets #item's classes, so leaving the comparison needs no extra step.
    let elem = $('#item').removeClass().addClass('surface-level-3').addClass('vb-compare').html('');

    $('<div></div>').appendTo(elem).addClass('panel-header').text('APplus-Abgleich: alle Details · ' + vb.root.title);
    $('<div></div>').appendTo(elem).addClass('vb-cmp-link').css({ padding : '8px 16px 0' }).text('← Zurück zur Übersicht')
        .click(() => vbShowApplus(data, lines, linked));

    let body = $('<div></div>').appendTo(elem).addClass('panel-content').css({ padding : '16px', overflow : 'auto' });
    let rows = [
        [ 'IN_APPLUS'     , 'In APplus-Export vorhanden'    ],
        [ 'BOM_MATCH'     , 'Stückliste in APplus vorhanden' ],
        [ 'TO_CREATE'     , 'In APplus anlegen'             ],
        [ 'CHECK_MASTER'  , 'Gegen Artikelstamm prüfen'     ],
        [ 'NOT_IN_EXPORTS', 'Nicht in den Exporten'         ],
        [ 'NO_ARTICLE'    , 'Ohne Artikel'                  ],
        [ 'MERGED'        , 'In Baugruppe enthalten'        ]
    ];

    // Whole order BOM in one line; where the data comes from below it (the source becomes switchable, see PLAN_APPLUS_ABGLEICH).
    $('<div></div>').appendTo(body).addClass('vb-cmp-summary')
        .text(rows.filter(row => data.summary[row[0]]).map(row => data.summary[row[0]] + ' × ' + row[1]).join(' · '));
    $('<div></div>').appendTo(body).addClass('vb-cmp-source')
        .text('Quelle: ' + data.exports + ' APplus-Stücklisten-Exporte in Fusion, nicht der Artikelstamm.');

    if(data.toCreate.length > 0) {
        $('<div></div>').appendTo(body).addClass('vb-cmp-heading').text('Anzulegen oder zu prüfen');
        for(let l of data.toCreate) {
            $('<div></div>').appendTo(body).css({ margin : '4px 0' }).html([l.article ? '<b>' + l.article + '</b>' : '', vbName(l.title, l.number, l.article), l.material].filter(Boolean).join(' · '));
        }
    }

    if(data.heads.length > 0 || linked.length > 0) {

        // Assigned BOMs first and preselected, then the ranked proposals.
        $('<div></div>').appendTo(body).addClass('vb-cmp-heading').text('Gegenüberstellung mit APplus-Stückliste (Ebene 1)');
        let bar     = $('<div></div>').appendTo(body).addClass('vb-cmp-bar');
        let select  = $('<select></select>').appendTo(bar).attr('id', 'vb-head');
        let ranked  = {};
        for(let h of data.heads) ranked[h.head] = h;
        let label   = head => {
            let h = ranked[head];
            let l = linked.find(l => l.head === head);
            // Philipp 04.12.: "19 von 21" said nothing. In words, and the kind of entry comes from its group.
            return [head, h && h.name ? h.name : '', h ? h.hits + ' von ' + h.size + ' Artikeln hier gefunden' : '', l ? (l.auto ? 'automatisch zugeordnet' : 'zugeordnet') : ''].filter(Boolean).join(' · ');
        };
        let heads   = linked.map(l => l.head).concat(data.heads.map(h => h.head).filter(head => !linked.some(l => l.head === head)));
        // A proposal is only a guess: without an assigned BOM nothing is compared until one is chosen.
        if(linked.length === 0) $('<option></option>').appendTo(select).val('').text('– Vorschlag zum Vergleichen wählen –');
        let groups = [
            [ 'Zugeordnet',                                       heads.filter(h => linked.some(l => l.head === h)) ],
            [ 'Vorschläge: viele gleiche Artikel',                heads.filter(h => !linked.some(l => l.head === h) && !(ranked[h] && ranked[h].weak)) ],
            [ 'Schwache Treffer: nur einzelne gleiche Artikel',   heads.filter(h => !linked.some(l => l.head === h) && ranked[h] && ranked[h].weak) ]
        ];
        for(let [ name, list ] of groups) {
            if(list.length === 0) continue;
            let group = $('<optgroup></optgroup>').appendTo(select).attr('label', name);
            for(let head of list) $('<option></option>').appendTo(group).val(head).text(label(head));
        }

        let assign  = $('<div></div>').appendTo(bar).addClass('button')
            .html('Zuordnen')
            .attr('title', 'Gewählte APplus-Stückliste dieser Baugruppe zuordnen (Feld APplus Stueckliste)')
            .click(async function() {
                let entry = await vbLinkApplusBom(select.val(), linked);
                if(entry === null) return;
                linked.push(entry);
                select.find('option:selected').text(label(entry.head));
                assign.toggle(false);
            });
        let adopt   = $('<div></div>').appendTo(bar).addClass('button')
            .text('Als Standardvariante übernehmen')
            .attr('title', 'Jede Position auf die Ausführung dieser APplus-Stückliste setzen, dann mit „Variante speichern“ anlegen')
            .click(() => vbAdoptApplusBom(select.val()));
        $('<div></div>').appendTo(body).addClass('vb-cmp-source')
            .text('Verglichen wird mit der gewählten APplus-Stückliste. „19 von 21 Artikeln hier gefunden“ heißt: Von den 21 Artikeln dieser ' +
                  'APplus-Stückliste stehen 19 in der ersten Ebene der geöffneten Baugruppe. Vorschläge sind andere APplus-Stücklisten mit vielen ' +
                  'gleichen Artikeln, etwa eine andere Ausführung derselben Baugruppe. Schwache Treffer teilen nur einzelne Teile wie Schrauben.');
        let diffBox = $('<div></div>').appendTo(body).attr('id', 'vb-diff');

        let update  = function() {
            let head = select.val();
            assign.toggle(!!head && !linked.some(l => l.head === head));
            adopt.toggle(!!head);
            if(!head) {
                vbClearDiffMarks();
                diffBox.html('').append($('<div></div>').addClass('vb-cmp-source')
                    .text('Dieser Baugruppe ist keine APplus-Stückliste zugeordnet. Verglichen wird erst, wenn ein Vorschlag gewählt ist. ' +
                          (data.heads.every(h => h.weak) ? 'Keiner passt sicher: Die schwachen Vorschläge teilen nur einzelne Artikel mit ihr, Blau heißt dort nicht „fehlt in APplus“.'
                                                         : 'Schwache Vorschläge teilen nur einzelne Artikel mit ihr.')));
                return;
            }
            vbShowDiff(lines, diffBox);
        };
        select.change(update);
        update();
    } else {
        $('<div></div>').appendTo(body).addClass('vb-cmp-heading').text('Gegenüberstellung mit APplus-Stückliste');
        $('<div></div>').appendTo(body).addClass('vb-cmp-source')
            .text('Keine passende APplus-Stückliste: Die Baugruppe hat keine eigene, und keine der ' + data.exports + ' Stücklisten teilt einen Artikel mit ihr. Vergleichen lassen sich die Unterbaugruppen.');
    }

    // Excel is an export now, not the result: secondary, next to Close.
    let footer = $('<div></div>').appendTo(body).addClass('vb-cmp-footer');

    $('<div></div>').appendTo(footer)
        .addClass('button').addClass('with-icon').addClass('icon-download')
        .html('Excel exportieren')
        .click(function() { vbDownloadOrderBom(lines); });

    $('<div></div>').appendTo(footer)
        .addClass('button')
        .html('Schließen')
        .click(function() { vbClearDiffMarks(); vbShowItemPlaceholder(); });

}

const vbDiffTones = {
    green  : { label : 'In beiden vorhanden', vector : [0.42, 0.59, 0.16, 0.9] },
    yellow : { label : 'Abweichung'         , vector : [0.98, 0.64, 0.11, 0.9] },
    blue   : { label : 'Nicht in APplus-Stückliste', vector : [0.02, 0.59, 0.84, 0.9] },
    red    : { label : 'Fehlt in Fusion'    },   // has no BOM row and no geometry, shown as an extra row
    gray   : { label : 'Unter Einzelteil'   }    // APplus positions below a Fusion part (raw material): expected, not painted
};

// Short note on a coloured BOM row.
function vbDiffBadge(d) {
    if(d.badge !== undefined) return d.badge;   // APplus-Check sets its own short note
    switch(d.status) {
        case 'OTHER_EXECUTION' : return 'APplus: ' + d.article + (d.slot ? ' (Ausführung ' + d.slot + ')' : '');
        case 'QTY_DIFF'        : return 'Menge APplus ' + d.applusQty + ', Fusion ' + d.fmQty;
        case 'UNIT_DIFF'       : return 'Einheit APplus ' + d.unit;
        case 'CANDIDATE'       : return 'Kandidat für ' + d.article;
        case 'ARTICLE_DIFF'    : return 'APplus: ' + d.article;
        case 'ONLY_FM'         : return 'Nicht in APplus-Stückliste';
        case 'WELD_PROFILE'    : return 'Profil · in APplus Halbzeug';
        case 'VIA_SET'         : return (d.selection ? 'über Auswahl ' : 'über Satz ') + d.set;
        case 'VIA_SET_QTY'     : return 'über Satz ' + d.set + ', Menge APplus ' + d.applusQty + ', Fusion ' + d.fmQty;
        case 'VIA_SET_OTHER'   : return 'über Satz ' + d.set + ', APplus: ' + d.article + (d.slot ? ' (Ausführung ' + d.slot + ')' : '');
        default                : return d.slot ? 'Ausführung ' + d.slot : '';
    }
}

// BOM paths of the common parts (rows without the variant flag); empty while the flags are not resolved yet.
// "Nur variantenfähige" hides the list entries of these paths as it hides their BOM rows (CSS .vb-fixed-part).
function vbFixedPaths() {
    let paths = new Set();
    if($('#bom').hasClass('vb-flags-resolved')) $('#bom tr[data-link]:not(.variant-allowed)').each(function() { paths.add(this.getAttribute('data-number-path')); });
    return paths;
}

// Shown only while the filter is on: the counts above still cover every position.
function vbFilterNote(elem) {
    $('<div></div>').appendTo(elem).addClass('vb-cmp-source vb-filter-note').text('Nur variantenfähige: Gleichteile ausgeblendet, die Zahlen zählen alle Positionen.');
}

function vbClearDiffMarks() {
    $('#bom tr').removeClass('vb-diff-green vb-diff-yellow vb-diff-blue');
    $('#bom .vb-diff-badge, #bom .vb-diff-missing').remove();
    if(vb.diffParts !== null) vbViewer(() => viewerResetColors());
    vb.diffParts = null;
}

// Model parts of the given Fusion numbers. The shared viewerSetColors() matches the Inventor "Bauteilnummer",
// which at Feige is the file name (FEOD-…) or "Standard (mm)"; the Fusion NUMBER sits in the model's
// GEN-TITLE1-POSI. So match that first, the Bauteilnummer only as fallback.
// Colour (and optionally isolate) the model parts of the given Fusion numbers, found like vbViewerDbIds. Feige 27.11. (video):
// the shared viewerSelectModel()/viewerSetColors() match the model part number - at Feige the file name or "Standard (mm)",
// which many parts share - so the filter showed an empty model and a clicked part was not highlighted.
// params: color [r,g,b,a] (default: the viewer's selection colour), isolate, ghosting, fitToView, resetColors (default true).
function vbViewerColor(numbers, params) {
    let [ viewerInstance, viewer, proceed ] = getViewerInstanceRunning(null, true);
    if(!proceed) return;
    let c     = params.color;
    let color = c ? new THREE.Vector4(c[0], c[1], c[2], c[3]) : colorModelSelected;
    let dbIds = vbViewerDbIds(numbers);
    viewerInstance.disableSelectEvent = true;
    if(params.isolate) viewer.hideAll();
    if(params.resetColors !== false) viewer.clearThemingColors();
    for(let id of dbIds) { viewer.show(id); viewer.setThemingColor(id, color, null, true); }
    for(let hidden of viewerInstance.hiddenInstances || []) viewer.hide(hidden.dbId);
    viewerSetGhosting(viewerInstance, !!params.ghosting);
    if(params.fitToView && dbIds.length) viewer.fitToView(dbIds);
    viewerInstance.disableSelectEvent = false;
}

function vbViewerDbIds(numbers) {
    let vi   = (typeof viewers === 'undefined') ? null : viewers.find(v => v.startupCompleted);
    let want = new Set(numbers);
    if(!vi) return [];
    return (vi.dataInstances || []).filter(d => want.has(d.partNumber) ||
        (d.properties || []).some(p => p.displayName === 'GEN-TITLE1-POSI' && want.has(String(p.displayValue)))).map(d => d.dbId);
}

function vbPaintDiff() {
    let vi = (typeof viewers === 'undefined') ? null : viewers.find(v => v.startupCompleted);
    if(!vi || !vb.diffParts) return;
    vbViewer(() => {
        vi.viewer.clearThemingColors();
        let allowed = $('body').hasClass('variant-filter') ? new Set($('#bom tr.variant-allowed').map((i, e) => e.getAttribute('data-part-number')).get()) : null;
        for(let tone in vb.diffParts) {
            let c = vbDiffTones[tone].vector;
            if(!c) continue;
            for(let id of vbViewerDbIds(vb.diffParts[tone].filter(n => !allowed || allowed.has(n)))) vi.viewer.setThemingColor(id, new THREE.Vector4(c[0], c[1], c[2], c[3]), null, true);
        }
    });
}

// Colour the compared BOM level and the 3D model, add a row for what only APplus has.
function vbMarkDiff(diff) {

    vbClearDiffMarks();

    let rows    = $('#bom tr[data-link]');
    let numbers = { green : [], yellow : [], blue : [] };

    for(let d of diff) {
        for(let id of (d.fmIds || [])) {
            let row = rows.filter(function() { return this.getAttribute('data-number-path') === id; });
            row.addClass('vb-diff-' + d.tone);
            if(numbers[d.tone]) numbers[d.tone].push(row.attr('data-part-number'));
            let badge = vbDiffBadge(d);
            if(badge) $('<span></span>').addClass('vb-diff-badge').html(badge).appendTo(row.find('.tree-column-revision'));
        }
    }

    let columns = rows.first().children('td:visible').length;

    for(let d of diff.filter(d => d.tone === 'red')) {
        let row = $('<tr></tr>').addClass('vb-diff-missing').insertBefore(rows.first());
        $('<td></td>').appendTo(row).attr('colspan', columns)
            .html('Fehlt in Fusion: ' + [d.article, d.name, d.applusQty + ' ' + d.unit].filter(Boolean).join(' · '));
    }

    vb.diffParts = numbers;
    vbPaintDiff();

}

// Difference of the opened level to the chosen APplus BOM, with the colour code as legend.
async function vbShowDiff(lines, elem) {

    let head = $('#vb-head').val();
    let r    = await $.ajax({ url : '/applus/order-bom', method : 'POST', contentType : 'application/json', data : JSON.stringify({ lines : lines, head : head }) });

    if(head !== $('#vb-head').val()) return;   // another BOM was chosen meanwhile

    elem.html('');

    // All levels, root first (depth first): every sub-assembly with a BOM on both sides is its own section.
    let levels = r.data.levels;
    vb.lastDiff = { head : head, levels : levels };   // for "Als Standardvariante übernehmen"
    let all    = levels.flatMap(level => level.diff);

    vbMarkDiff(all);

    // Counts per level, own and with everything below (levels come depth first, so children follow their parent).
    let byId = {};
    for(let level of levels) {
        byId[level.id] = level;
        level.own = {}; level.sub = {};
        for(let d of level.diff) level.own[d.tone] = (level.own[d.tone] || 0) + 1;
        Object.assign(level.sub, level.own);
    }
    for(let level of levels.slice().reverse()) {
        let up = byId[level.parent];
        if(up) for(let tone in level.sub) up.sub[tone] = (up.sub[tone] || 0) + level.sub[tone];
    }

    // Legend chips double as filter over all levels: a tone opens every section that holds it.
    let expanded = new Set([ levels[0].id ]);
    let tone     = 'all';
    let legend   = $('<div></div>').appendTo(elem).addClass('vb-diff-legend');
    $('<span></span>').appendTo(legend).addClass('vb-diff-chip vb-chip-all vb-chip-on').attr('data-tone', 'all')
        .text('Alle ' + all.length).click(() => filter('all'));
    for(let t in vbDiffTones) {
        $('<span></span>').appendTo(legend).addClass('vb-diff-chip').addClass('vb-diff-chip-' + t).attr('data-tone', t)
            .text(all.filter(d => d.tone === t).length + ' ' + vbDiffTones[t].label).click(() => filter(t));
    }
    $('<div></div>').appendTo(elem).addClass('vb-cmp-source').text(levels.length + ' Stücklisten verglichen · Abschnitt anklicken zum Auf- und Zuklappen');
    // Philipp 04.12.: what the counts of a section mean was not clear.
    $('<div></div>').appendTo(elem).addClass('vb-cmp-source')
        .text('Zahlen je Abschnitt: grün = übereinstimmend / Positionen in APplus · gelb = Abweichung · blau = nur in Fusion · rot = nur in APplus · ' +
              'grau = Halbzeug, unter einem Einzelteil oder einem Schweißteil (Profile im CAD, Halbzeug in APplus), erwartet');
    vbFilterNote(elem);
    let fixed = vbFixedPaths();

    // Side by side: Fusion | status | APplus | note. Problems first, matches last.
    let table = $('<div></div>').appendTo(elem).addClass('vb-cmp');
    let thead = $('<div></div>').appendTo(table).addClass('vb-cmp-head');
    for(let label of [ '', 'Fusion Manage', '', 'APplus', 'Hinweis' ]) $('<div></div>').appendTo(thead).text(label);

    let order = [ 'red', 'blue', 'yellow', 'gray', 'green' ];
    let icons = { green : 'icon-check', yellow : 'icon-warning', blue : 'icon-arrow-left', red : 'icon-arrow-right', gray : 'icon-arrow-right' };
    let cell  = (row, main, sub) => {
        let c = $('<div></div>').appendTo(row);
        $('<div></div>').appendTo(c).addClass('vb-cmp-main').text(main || '–');
        if(sub) $('<div></div>').appendTo(c).addClass('vb-cmp-sub').text(sub);
    };

    for(let level of levels) {

        let header = $('<div></div>').appendTo(table).addClass('vb-cmp-level').attr('data-level', level.id)
            .css('padding-left', (8 + level.depth * 18) + 'px');
        $('<span></span>').appendTo(header).addClass('vb-cmp-caret icon icon-chevron-right');
        $('<span></span>').appendTo(header).addClass('vb-cmp-level-title')
            .text(level.fmLabel + '  ↔  APplus ' + level.head + (level.name ? ' ' + level.name : '') + (level.weldment ? '  · Schweißteil' : ''));
        header.toggleClass('vb-fixed-part', !!level.underPart && fixed.has(level.id));   // raw material section of a common part
        let counts = $('<span></span>').appendTo(header).addClass('vb-cmp-counts');
        let size   = level.diff.filter(d => d.article).length;
        if(!level.underPart && !level.weldment) $('<span></span>').appendTo(counts).addClass('vb-cmp-count vb-diff-chip-green').text((level.own.green || 0) + ' / ' + size);
        for(let t of [ 'yellow', 'blue', 'red', 'gray' ]) {
            if(level.sub[t]) $('<span></span>').appendTo(counts).addClass('vb-cmp-count vb-diff-chip-' + t).text(level.sub[t]);
        }
        header.click(() => {
            expanded.has(level.id) ? expanded.delete(level.id) : expanded.add(level.id);
            apply();
            if(expanded.has(level.id)) vbFocusBomRow(level.id);
        });

        for(let d of level.diff.slice().sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone))) {
            let row = $('<div></div>').appendTo(table).addClass('vb-cmp-row vb-cmp-' + d.tone)
                .attr('data-tone', d.tone).attr('data-level', level.id).css('padding-left', (level.depth * 18) + 'px');
            $('<div></div>').appendTo(row).addClass('vb-cmp-stripe');
            let fm = d.fmLabel || d.fmArticle;
            cell(row, fm, fm ? [d.slot ? 'Ausführung ' + d.slot : '', d.fmQty !== undefined ? d.fmQty + ' ' + (d.unit || 'Stk') : ''].filter(Boolean).join(' · ') : '');
            $('<div></div>').appendTo(row).addClass('icon').addClass(icons[d.tone]).addClass('vb-cmp-icon');
            cell(row, [d.article, d.name].filter(Boolean).join(' '),
                 [d.pos ? 'Pos. ' + d.pos : '', d.applusQty !== undefined ? d.applusQty + ' ' + (d.unit || 'Stk') : ''].filter(Boolean).join(' · '));
            $('<div></div>').appendTo(row).addClass('vb-cmp-note').text(d.tone === 'green' && !/SET|SELECTION/.test(d.status) ? '' : d.text);
            if(d.fmIds && d.fmIds.length) row.addClass('vb-cmp-link').click(() => vbFocusBomRow(d.fmIds[0]))
                .toggleClass('vb-fixed-part', d.fmIds.every(id => fixed.has(id)));
            if(d.tone === 'gray' && fixed.has(level.id)) row.addClass('vb-fixed-part');   // raw material below a common part
        }
    }

    // A section shows when all its ancestors are open and (filtered) something of the tone is in or below it;
    // its rows show when it is open itself and (filtered) they carry the tone.
    let shown = level => {
        for(let up = byId[level.parent]; up; up = byId[up.parent]) if(!expanded.has(up.id)) return false;
        return tone === 'all' || !!level.sub[tone];
    };
    function apply() {
        table.children('.vb-cmp-level').each(function() {
            let level = byId[this.dataset.level];
            $(this).toggle(shown(level)).toggleClass('vb-cmp-open', expanded.has(level.id));
        });
        table.children('.vb-cmp-row').each(function() {
            let level = byId[this.dataset.level];
            $(this).toggle(shown(level) && expanded.has(level.id) && (tone === 'all' || this.dataset.tone === tone));
        });
    }
    function filter(t) {
        tone = t;
        legend.children().removeClass('vb-chip-on').filter('[data-tone="' + t + '"]').addClass('vb-chip-on');
        if(t !== 'all') for(let level of levels) if(level.sub[t]) expanded.add(level.id);
        apply();
    }
    apply();

}

// Bring the BOM row of a compared position into view and flash it briefly.
function vbFocusBomRow(path) {
    let row = $('#bom tr[data-link]').filter(function() { return this.getAttribute('data-number-path') === path; }).first();
    if(row.length === 0) return;
    if(!row.is(':visible')) $('#bom-action-expand-all').click();   // sub-level rows sit in collapsed branches
    row[0].scrollIntoView({ block : 'center', behavior : 'smooth' });
    row.addClass('vb-cmp-focus');
    setTimeout(() => row.removeClass('vb-cmp-focus'), 1200);
}

// genTitle: the APplus-Check logic (articles via GEN-TITLE, raw material by unit), so the file shows what the view shows.
async function vbDownloadOrderBom(lines, genTitle) {

    let response = await fetch('/applus/order-bom/excel', {
        method  : 'POST',
        headers : { 'Content-Type' : 'application/json' },
        body    : JSON.stringify({ title : vb.root.title, lines : lines, head : $('#vb-head').val(), genTitle : !!genTitle, multi : genTitle ? vbMultiNumberItems() : [] })
    });

    if(response.status === 401) { vbSessionExpired(); return; }
    if(!response.ok) { showErrorMessage('Download fehlgeschlagen', 'Die Excel-Datei konnte nicht erstellt werden.'); return; }

    let link = document.createElement('a');
    link.href     = URL.createObjectURL(await response.blob());
    link.download = (genTitle ? 'APplus-Abgleich ' : 'Stammstueckliste ') + (vbArticleOf(vb.root.link.split('/').pop(), vb.root.number) || vb.root.number) + '.xlsx';
    link.click();
    URL.revokeObjectURL(link.href);

}


// BOM fully rendered (also fires on view change / reload). Always resolve the VARIANT_ALLOWED
// flags (one indexed search) so the selection gate knows which nodes are variation points -
// not just when the filter is on.
function onBOMLoaded(id, data) {
    // the framework's own labels of the BOM panel, in German
    $('#bom th.tree-first-col').text('Position');
    $('#bom th').each(function() { let de = { Quantity : 'Menge', Number : 'Nummer' }[$(this).text().trim()]; if(de) $(this).text(de); });
    $('#bom .panel-header input').attr('placeholder', 'Suchen');
    if(vb.root && $('#bom tr[data-link]').length === 0) { vb.root.leaf = true; vbShowItemPlaceholder(); }
    ensureVariantFlags();
    lazyStampOriginal();
    vbArticleLabels();
}

// Feige reads the APplus article number, not the Vault file name (FEOD-…): it goes in front of every row that has one.
async function vbArticleLabels() {
    try { await ensureArticles(); } catch(e) { console.log('variants-bom: article labels skipped', e); return; }
    $('#bom tr[data-link]').each(function() { if(!vb.swaps[$(this).attr('data-edgeid')]) vbLabelRow($(this)); });
}

// Row label "<article> - <name>", article = the given one (chosen Ausführung) or the row's own ARTIKELNUMMER.
// The descriptor comes as "<article> - <name> - <NUMBER> [REV:w]" or "<NUMBER> - <name> [REV:w]" depending on the
// BOM view: the name is what is left without article, NUMBER and revision. Without an article: "<name> · <NUMBER>"
// (Fusion's descriptor would read " - Pos. 3 - 2500163 [REV:w]"). The original stays as tooltip.
function vbLabelRow(row, article) {
    let elem   = row.find('.tree-descriptor');
    if(elem.attr('data-vb-original') === undefined) elem.attr('data-vb-original', elem.text()).attr('title', elem.text());
    let number = row.attr('data-part-number');
    let own    = vbArticleOf(row.attr('data-dmsid'), number);
    let name   = vbName(elem.attr('data-vb-original'), number, own);
    article    = article || own;
    if(article) elem.text(name === number && number === own ? article : article + ' - ' + name);   // no name: "2500161", not "2500161 - 2500161"
    else        elem.text(name === number ? number : name + ' · ' + number);
}

// Name part of a descriptor: without article, NUMBER and revision (NUMBER if nothing else is left).
function vbName(descriptor, number, article) {
    let s = String(descriptor || '').replace(/\s*\[REV:[^\]]*\]\s*$/, '').trim().replace(/^(-\s+)+/, '');   // "- Pos. 3 - 2500163": empty article in front
    if(number && s.endsWith(' - ' + number))   s = s.slice(0, -(number.length + 3));   // NUMBER as a whole, it may contain " - " itself ("DIN 934 - M8")
    if(number && s.startsWith(number + ' - ')) s = s.slice(number.length + 3);
    return s.split(' - ').map(p => p.trim()).filter(p => p && p !== number && p !== article).join(' - ') || number;
}


// Lazy fingerprint backfill. The first time an un-fingerprinted assembly is opened, stamp its
// BOM_FINGERPRINT (NOT IS_VARIANT - an opened original is not a generated variant) so later dedup
// searches can also match hand-built originals, not just tool-created variants. One edit per
// assembly, only when the field is empty - no bulk backfill, grows through normal use.
async function lazyStampOriginal() {
    if(!vb.root || isBlank(vb.root.link)) return;
    if(!isBlank(vb.root.fingerprint)) return;                   // already fingerprinted (or a tool variant)

    try { await ensureArticles(); }                             // no stamp without articles: it would be NUMBER-based
    catch(e) { console.log('variants-bom lazy-stamp skipped', e); return; }

    let tree = buildTreeFromDOM();
    if(!tree.children || tree.children.length === 0) return;    // a leaf has no assembly fingerprint

    let fp = computeFingerprint(tree);
    vb.root.fingerprint = fp;                                   // optimistic: blocks re-entry on view reloads

    try {
        if(!vb.wsSections) vb.wsSections = (await $.get('/plm/sections', { wsId : vb.ws.id, useCache : true })).data;
        await vbEditFields(vb.root.link, [{ id : vb.fieldIds.bomFingerprint, value : fp }]);
    } catch(e) {
        vb.root.fingerprint = '';                               // failed -> allow a later retry
        console.log('variants-bom lazy-stamp skipped', e);
    }
}
