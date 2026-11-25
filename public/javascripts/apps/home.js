// Startseite /home: Liste (Zuletzt, Lesezeichen, Aufgaben), Item als Details | Viewer | Stückliste bzw. bei Prozessen
// Bilder | Details | Betroffene Items, Leiste "Jetzt zu tun" und Beziehungskarte.
// Plan: docs/platform/PLAN-platform.md §7/§9, Entscheidungen: docs/platform/BESTANDSAUFNAHME-shell-home-2026-11-25.md.
// PLM-Inhalte werden nur als Text eingefügt (nie als HTML).

let homeLink  = '';
// Details sind anfangs aus und werden bei Bedarf über die Kopfleiste eingeblendet (Nutzer 25.11.2026)
let homeParts = { list : true, details : false, viewer : true, bom : true, map : true, agent : true, lists : { recents : true, bookmarks : true, mow : true }, listExpanded : null };
let homeAgentBusy = false;
let homeDetailsFallback = false;
let homeSelection = null;    // { link, title } aus Stückliste oder Modell
let homeAgentFocus = null;   // Bezug für Harmonia, sonst das geöffnete Item   // ohne Viewer und Bilder stehen die Details in der Mitte, auch wenn der Schalter aus ist

const HOME_STORE       = 'shell:' + tenant + ':home:v1';
const HOME_DESTRUCTIVE = /cancel|abort|reject|delete|withdraw|storn|abbrech|ablehn/i;

$(document).ready(function() {

    insertMenu();

    const open = function(elem) { homeOpenItem(elem.attr('data-link')); };

    // Drei Listen untereinander wie im PLM Portal (Nutzer 25.11.2026). Aufgaben mit längerer Wartezeit: die Abfrage dauert bei vielen Aufgaben.
    insertRecentItems({ id : 'recents'  , headerLabel : 'Zuletzt angesehen', contentSize : 'xs', reload : true, onClickItem : open });
    insertBookmarks  ({ id : 'bookmarks', headerLabel : 'Lesezeichen'      , contentSize : 'xs', reload : true, onClickItem : open });
    insertMOW        ({ id : 'mow'      , headerLabel : 'Meine Aufgaben'   , contentSize : 'xs', layout : 'list', tileIcon : 'icon-problem', reload : true, timeout : 30000, onClickItem : open });

    try { Object.assign(homeParts, JSON.parse(localStorage.getItem(HOME_STORE) || '{}')); } catch(e) {}
    homeParts.lists = Object.assign({ recents : true, bookmarks : true, mow : true, myproc : true }, homeParts.lists);   // neue Listen standardmäßig offen

    homeInsertMyProcesses();
    $('#myproc-reload').on('click keydown', function(e) {
        if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault(); e.stopPropagation();
        homeInsertMyProcesses();
    });

    // gespeicherter Stand aus der Zeit, als mehrere Listen offen sein durften: nur die erste offene behalten

    // Listen links: je höchstens 5 Zeilen sichtbar (Rest per Scrollen), Kopfzeile klappt auf/zu,
    // "Alle" zeigt eine Liste in voller Höhe und klappt die anderen zu (Nutzer 25.11.2026)
    $('#hm-list .hm-list-panel').each(function() {
        const id = $(this).attr('id');
        $('<button type="button" class="hm-link hm-list-all"></button>').prependTo($(this).find('.panel-controls').first())
            .text('Alle').attr('aria-pressed', 'false')
            .click(function(e) {
                e.stopPropagation();
                homeParts.listExpanded = (homeParts.listExpanded === id) ? null : id;
                if(homeParts.listExpanded) homeParts.lists[id] = true;
                try { localStorage.setItem(HOME_STORE, JSON.stringify(homeParts)); } catch(e) {}
                homeApplyParts();
            });
    });
    $('#hm-list .panel-header').attr('role', 'button').attr('tabindex', '0').on('click keydown', function(e) {
        if($(e.target).closest('.button').length) return;
        if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        const id = $(this).closest('.hm-list-panel').attr('id');
        if(homeParts.listExpanded && homeParts.listExpanded !== id) homeParts.listExpanded = null;   // andere Liste öffnen beendet "Alle"
        homeParts.lists[id] = !homeParts.lists[id];
        if(!homeParts.lists[id] && homeParts.listExpanded === id) homeParts.listExpanded = null;
        try { localStorage.setItem(HOME_STORE, JSON.stringify(homeParts)); } catch(e) {}
        homeApplyParts();
    });

    $('.hm-toggle').on('click keydown', function(e) {
        if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if($(this).hasClass('hm-na')) return;
        const part = $(this).attr('data-part');
        homeParts[part] = !homeParts[part];
        try { localStorage.setItem(HOME_STORE, JSON.stringify(homeParts)); } catch(e) {}
        homeApplyParts();
    });

    // Lesezeichen des geöffneten Items: Stand aus /plm/bookmarks, Umschalten per add-/remove-bookmark
    $('#hm-bookmark').click(function() {
        const elem = $(this), link = homeLink, on = elem.attr('aria-pressed') === 'true';
        elem.prop('disabled', true);
        $.get(on ? '/plm/remove-bookmark' : '/plm/add-bookmark', on ? { dmsId : link.split('/')[6] } : { dmsId : link.split('/')[6], comment : ' ' })
            .done(function(response) {
                if(homeLink !== link) return;
                if(response && response.error) return homeSetBookmark(on, 'Lesezeichen konnte nicht geändert werden');
                homeSetBookmark(!on);
                if(typeof settings !== 'undefined' && settings.bookmarks) settings.bookmarks.load();
            })
            .fail(function() { if(homeLink === link) homeSetBookmark(on, 'Lesezeichen konnte nicht geändert werden'); });
    });

    $('#hm-history-toggle').click(function() {
        const show = $('#hm-history').hasClass('hidden');
        $('#hm-history').toggleClass('hidden', !show);
        $(this).attr('aria-expanded', String(show));
        if(show) insertWorkflowHistory(homeLink, { id : 'workflow-history', headerLabel : 'Verlauf', contentSize : 'xs' });
    });

    $(document).on('keydown', function(e) { if(e.key === 'Escape') homeHideHistory(); });

    homeAgentEvents();

    $('#hm-sel-open').click(function() { if(homeSelection) homeOpenItem(homeSelection.link); });
    $('#hm-sel-clear').click(function() { $('#bom .bom-item').removeClass('selected'); if(typeof viewerResetSelection === 'function') viewerResetSelection(); homeSetSelection(null); });
    $('#hm-sel-ask').click(function() {
        if(!homeSelection) return;
        if(!homeParts.agent) { homeParts.agent = true; homeApplyParts(); }
        homeSetAgentFocus(homeSelection);
        $('#hm-input').focus();
    });
    $('#hm-focus-clear').click(function() { homeSetAgentFocus(null); $('#hm-input').focus(); });
    // Assistent nur, wenn das Modul gebucht und ein Key eingerichtet ist
    $.get('/agent/status').done(function(data) {
        if(data && data.enabled) { $('body').addClass('has-agent'); homeApplyParts(); }
    });

    homeApplyParts();

    if(!isBlank(urlParameters.link)) homeOpenItem(urlParameters.link);

});

// Die Shell-Suche öffnet Treffer hier statt neu zu laden
function shellOpenItem(link) { homeOpenItem(link); }

function homeHideHistory() {
    $('#hm-history').addClass('hidden');
    $('#hm-history-toggle').attr('aria-expanded', 'false');
}

function homeApplyParts() {

    $('.hm-toggle').each(function() {
        const on = homeParts[$(this).attr('data-part')] && !$(this).hasClass('hm-na');
        $(this).toggleClass('toggle-on', on).toggleClass('toggle-off', !on).attr('aria-pressed', String(on));
    });

    $('#hm-main').toggleClass('no-list', !homeParts.list).toggleClass('with-agent', homeParts.agent && $('body').hasClass('has-agent'));
    $('#hm-map').toggleClass('off', !homeParts.map);
    $('#hm-list').toggleClass('has-expanded', !!homeParts.listExpanded);
    $('.hm-list-panel').each(function() {
        const id       = $(this).attr('id');
        const expanded = homeParts.listExpanded === id;
        const open     = expanded || (!homeParts.listExpanded && !!homeParts.lists[id]);
        $(this).toggleClass('expanded', expanded).find('.hm-list-all').attr('aria-pressed', String(expanded)).text(expanded ? 'Weniger' : 'Alle');
        $(this).toggleClass('collapsed', !open).children('.panel-header').attr('aria-expanded', String(open));
    });

    // Spalten: nur sichtbare bekommen Platz, der Viewer etwas mehr
    const columns = [];
    $('#hm-cols').children('[data-part]').each(function() {   // der Viewer legt eigene Geschwister an, die zählen nicht
        const part = $(this).attr('data-part');
        const on   = (homeParts[part] || (part === 'details' && homeDetailsFallback)) && !$(this).hasClass('hm-unused');   // nicht 'hidden': das setzt der Viewer beim Laden selbst
        $(this).toggleClass('off', !on);
        if(on) columns.push($(this).attr('id') === 'hm-viewer-cell' ? 'minmax(0, 1.4fr)' : 'minmax(0, 1fr)');
    });
    $('#hm-cols').css('grid-template-columns', columns.join(' ')).toggleClass('off', columns.length === 0);

    if(typeof viewerResize === 'function') viewerResize(250);

}


// ---------- Item ----------

function homeOpenItem(link) {

    if(isBlank(link) || link === homeLink) return;

    homeLink = link;

    const split     = link.split('/');
    const itemWsId  = split[4];
    const itemDmsId = split[6];
    const geometryRole = (config.viewerRoles || []).some(function(role) { return String(common.workspaceIds[role]) === itemWsId; });

    window.history.replaceState(null, '', '/home?wsId=' + itemWsId + '&dmsId=' + itemDmsId + '&theme=' + theme);
    shellSetContext(link);

    $('#hm-empty').addClass('hidden');
    $('#hm-item').removeClass('hidden');
    $('#hm-title').text('…');
    $('#hm-workspace, #hm-status, #hm-todo-hint').text('');
    $('#hm-status').addClass('hidden');
    $('#hm-confirm').addClass('hidden').empty();
    $('#hm-history-toggle').addClass('hidden');
    $('#hm-bookmark').prop('disabled', true);
    $.get('/plm/bookmarks', { timestamp : Date.now() }, function(response) {
        if(homeLink !== link) return;
        const list = (response && response.data && response.data.bookmarks) || [];
        homeSetBookmark(list.some(function(entry) { return entry.item && entry.item.link === link; }));
    });
    $('#hm-map').empty();
    homeHideHistory();
    homeSetSelection(null);
    homeSetAgentFocus(null);

    $('#hm-open-fm').attr('href', 'https://' + tenant + '.autodeskplm360.net/plm/workspaces/' + itemWsId
        + '/items/itemDetails?view=full&tab=details&mode=view&itemId=urn%60adsk,plm%60tenant,workspace,item%60' + tenant.toUpperCase() + ',' + itemWsId + ',' + itemDmsId);

    // Frisches <select> je Item: späte Antworten zum vorigen Item landen im alten Element
    const oldActions = $('#hm-workflow-actions');
    oldActions.replaceWith(oldActions.clone(false).empty().removeAttr('data-link').hide());

    $('#hm-viewer-cell, #images, #bom, #managed-items, #attachments').addClass('hm-unused');
    homeApplyParts();

    homeInsertDetails(link);

    const failed = function() { if(homeLink === link) { $('#hm-title').text('Dieses Item konnte nicht geladen werden.'); } };

    // Erst Reiter des Workspaces und Details, dann nur die Bereiche laden, die es dort gibt (keine Abfragen ins Leere)
    $.when($.get('/plm/tabs', { wsId : itemWsId, useCache : true }), $.get('/plm/details', { link : link })).done(function(tabsResponse, detailsResponse) {

        if(homeLink !== link) return;

        const details = detailsResponse[0] || {};
        if(details.error || !details.data) return failed();

        const item = details.data;
        const tabs = ((tabsResponse[0] || {}).data || []).map(function(tab) { return tab.workspaceTabName; });
        const has  = function(name) { return tabs.includes(name); };

        const status = item.currentState ? item.currentState.title : (item.lifecycle ? item.lifecycle.title : '');
        $('#hm-title').text(item.title || '').attr('title', item.title || '');
        $('#hm-workspace').text(item.workspace ? item.workspace.title : '');
        $('#hm-status').text(status).toggleClass('hidden', !status);
        homeShowStock($('#hm-stock'), item);
        document.title = item.title || documentTitle;

        const hasImages = (item.sections || []).some(function(section) {
            return (section.fields || []).some(function(field) { return field.value && typeof field.value === 'object' && /\/image\//.test(field.value.link || ''); });
        });

        // Mitte: Viewer (Teile mit Dateien) oder Bilder; rechts: Stückliste, betroffene Items oder Dateien
        const middle = (geometryRole && has('PART_ATTACHMENTS')) ? 'viewer' : (hasImages ? 'images' : null);
        const right  = has('BOM_LIST') ? 'bom' : (has('LINKEDITEMS') ? 'managed-items' : (has('PART_ATTACHMENTS') ? 'attachments' : null));
        const labels = { viewer : 'Viewer', images : 'Bilder', bom : 'Stückliste', 'managed-items' : 'Betroffene', attachments : 'Dateien' };

        homeDetailsFallback = !middle;
        if(middle) $(middle === 'viewer' ? '#hm-viewer-cell' : '#' + middle).removeClass('hm-unused');
        if(right)  $('#' + right).removeClass('hm-unused');
        $('.hm-toggle[data-part="viewer"]').toggleClass('hm-na', !middle).attr('aria-disabled', String(!middle)).removeAttr('title').find('.hm-label').text(labels[middle] || 'Viewer');
        $('.hm-toggle[data-part="bom"]').toggleClass('hm-na', !right).attr('aria-disabled', String(!right)).find('.hm-label').text(labels[right] || 'Stückliste');
        homeApplyParts();

        const open = function(elem) { homeOpenItem(elem.attr('data-link')); };
        if(middle === 'viewer') {
            insertViewer(link, { id : 'viewer', features : homeViewerFeatures() });
            homeWatchNoViewable(link);
        }
        if(middle === 'images') insertImages(link, { id : 'images', headerLabel : 'Bilder', contentSize : 'xl', editable : false });
        if(right === 'bom') insertBOM(link, { id : 'bom', headerLabel : 'Stückliste', contentSize : 'xs', bomViewName : config.bomViewName || 'Tree Navigator', search : true, toggles : true, openInPLM : false,
            viewerSelection : (middle === 'viewer'), onClickItem : homeOnBomItem });
        if(right === 'managed-items') insertManagedItems(link, { id : 'managed-items', headerLabel : 'Betroffene Items', contentSize : 'xs', editable : false, onClickItem : open });
        if(right === 'attachments') insertAttachments(link, { id : 'attachments', headerLabel : 'Dateien', contentSize : 'xs', editable : false });

        homeInsertMap(link, item, tabs, right);

        // Workflow nur bei Workspaces mit Workflow: sonst liefert /plm/transitions kein Array
        $('#hm-history-toggle').toggleClass('hidden', !has('WORKFLOW_ACTIONS'));
        if(!has('WORKFLOW_ACTIONS')) { $('#hm-todo-hint').text('Kein Workflow. Änderungen laufen über Change-Prozesse.'); return; }
        const params = { id : 'hm-workflow-actions', label : 'Status ändern …', hideIfEmpty : true, onComplete : function() {
            homeLink = ''; homeOpenItem(link);
        }};
        insertWorkflowActions(link, params);
        // Das Framework führt den Übergang sofort beim Auswählen aus. Hier: erst Rückfrage in der Leiste.
        $('#hm-workflow-actions').off('change').on('change', function() { homeConfirmTransition($(this), params); });

    }).fail(failed);

}

// Kein 3D-Modell: das Framework zeigt dann #viewer-message ("No viewable found"). Statt der leeren Spalte
// stehen die Details in der Mitte, der Schalter "Viewer" wird ausgegraut.
let homeViewerObserver = null;
function homeWatchNoViewable(link) {
    if(homeViewerObserver) homeViewerObserver.disconnect();
    const cell = document.getElementById('hm-viewer-cell');
    homeViewerObserver = new MutationObserver(function() {
        const message = document.getElementById('viewer-message');
        if(homeLink !== link || !message || message.classList.contains('hidden')) return;
        homeViewerObserver.disconnect();
        $('#hm-viewer-cell').addClass('hm-unused');
        $('.hm-toggle[data-part="viewer"]').addClass('hm-na').attr('aria-disabled', 'true').attr('title', 'Kein 3D-Modell vorhanden');
        homeDetailsFallback = true;
        homeApplyParts();
    });
    homeViewerObserver.observe(cell, { subtree : true, childList : true, attributes : true, attributeFilter : ['class'] });
}

// Meine Vorgänge: je Workspace eine Suche "Ersteller = ich", abgeschlossene Zustände weg, neueste zuerst.
// /plm/search sortiert nur aufsteigend, daher wird im Browser nach dmsId absteigend sortiert.
let homeMyProcRequest = 0;
function homeInsertMyProcesses() {

    const cfg     = config.myProcesses || {};
    const closed  = (cfg.closedStates || []).map(function(s) { return s.toLowerCase(); });
    const wsIds   = (cfg.roles || []).map(function(role) { return common.workspaceIds[role]; }).filter(Boolean);
    const elem    = $('#myproc-content').empty();
    const current = ++homeMyProcRequest;
    const note    = function(text) { elem.empty(); $('<div class="hm-list-note"></div>').appendTo(elem).text(text); };

    if(!wsIds.length) return note('Keine Workspaces konfiguriert');
    note('Lädt …');

    $.get('/plm/me').then(function(me) {
        const name = me && me.data && me.data.displayName;
        if(!name) return $.Deferred().reject();
        return $.when.apply($, wsIds.map(function(wsId) {
            return $.post('/plm/search', {
                wsId     : wsId,
                filter   : JSON.stringify([{ field : 'OWNER_USERID', type : 3, comparator : 15, value : name }]),
                fields   : ['DESCRIPTOR', 'WF_CURRENT_STATE'],
                pageSize : cfg.limit || 200
            }).then(function(response) {
                if(response.error) return $.Deferred().reject();
                return ((response.data && response.data.row) || []).map(function(row) {
                    return { wsId : wsId, dmsId : row.dmsId, title : (row.data.DESCRIPTOR || {}).value || '', state : (row.data.WF_CURRENT_STATE || {}).value || '' };
                });
            });
        }));
    }).done(function() {
        if(current !== homeMyProcRequest) return;
        const rows = [].concat.apply([], Array.prototype.slice.call(arguments))
            .filter(function(row) { return !closed.includes(String(row.state).toLowerCase()); })
            .sort(function(a, b) { return b.dmsId - a.dmsId; });
        $('#myproc-title-main').text('Meine Vorgänge' + (rows.length ? ' · ' + rows.length : ''));
        if(!rows.length) return note('Keine offenen Vorgänge');
        elem.empty();
        for(const row of rows) {
            const link = '/api/v3/workspaces/' + row.wsId + '/items/' + row.dmsId;
            const tile = $('<div class="tile content-item no-image"></div>').appendTo(elem).attr('data-link', link).attr('title', row.title + ' (' + row.state + ')')
                .click(function() { homeOpenItem(link); });
            const details = $('<div class="tile-details"></div>').appendTo(tile);
            $('<div class="tile-title"></div>').appendTo(details).text(row.title);
            $('<span class="hm-proc-state"></span>').appendTo(tile).text(row.state);
        }
    }).fail(function() {
        if(current === homeMyProcRequest) note('Vorgänge konnten nicht geladen werden');
    });

}

// ---------- Auswahl: Stückliste <-> Modell ----------

// Klick in der Stückliste: das Framework markiert die Zeile und (viewerSelection) das Modell
function homeOnBomItem(elem) {
    if(elem.hasClass('selected')) homeSetSelection({ link : elem.attr('data-link'), title : elem.attr('data-title') || elem.attr('data-part-number') || '' });
    else homeSetSelection(null);
}

// Klick im Modell: passende Zeile der Stückliste markieren und einblenden (Hook des Frameworks)
function onViewerSelectionChangedDone(viewerInstance, partNumbers) {
    if(!partNumbers || !partNumbers.length) { $('#bom .bom-item').removeClass('selected'); homeSetSelection(null); return; }
    const result = bomDisplayItemByPartNumber(partNumbers[0], true, true);
    const elem   = result && result.elements[0];
    if(elem) homeSetSelection({ link : elem.attr('data-link'), title : elem.attr('data-title') || partNumbers[0] });
    else homeSetSelection(null);
}

function homeSetSelection(selection) {
    homeSelection = (selection && selection.link) ? { link : selection.link, title : String(selection.title || '').replace(/\s*\[REV:[^\]]*\]$/, '') } : null;
    $('#hm-selection').toggleClass('hidden', !homeSelection);
    if(!homeSelection) return;
    $('#hm-sel-title').text(homeSelection.title).attr('title', homeSelection.title);
    // "Problem Report …" aus "Starten …" der Shell, falls für den Workspace des Teils vorhanden
    $('#hm-sel-stock').addClass('hidden');
    if(config.stockField) {
        const link = homeSelection.link;
        $.get('/plm/details', { link : link }, function(response) {
            if(!homeSelection || homeSelection.link !== link || response.error) return;
            homeShowStock($('#hm-sel-stock'), response.data);
        });
    }
    const ws = Number(homeSelection.link.split('/')[4]);
    const action = (shell.start || []).find(function(a) { return a.wsIds.includes(ws) && a.toWsId === Number(common.workspaceIds.problemReports); });
    $('#hm-sel-pr').toggleClass('hidden', !action).off('click').on('click', function() { shellStart(action, homeSelection.link); });
}

// Lagerbestand aus dem konfigurierten Feld (config.stockField); fehlt das Feld im Workspace, bleibt der Chip weg
function homeShowStock(elem, item) {
    elem.addClass('hidden');
    if(!config.stockField || !item) return;
    for(const section of item.sections || []) for(const field of section.fields || []) {
        if(!String(field.__self__ || '').endsWith('/' + config.stockField)) continue;
        const value = (field.value === null || field.value === undefined || field.value === '') ? null : Number(field.value);
        elem.removeClass('hidden').toggleClass('hm-stock-empty', value === null)
            .text('Bestand ' + (value === null ? '–' : value.toLocaleString('de-DE')) + (field.unitOfMeasure ? ' ' + field.unitOfMeasure : ''));
        return;
    }
}

// Bezug für Harmonia: Fragen gehen dann zu diesem Teil statt zum geöffneten Item
function homeSetAgentFocus(selection) {
    homeAgentFocus = selection;
    $('#hm-focus').toggleClass('hidden', !selection);
    $('#hm-focus-title').text(selection ? selection.title : '');
    $('#hm-input').attr('placeholder', selection ? 'Frage zu ' + selection.title + ' …' : 'Frage an Harmonia …');
}

function homeInsertDetails(link) {
    insertDetails(link, {
        id : 'details', headerLabel : 'Details', contentSize : 'xs', editable : false, hideComputed : true, toggles : true,
        collapseContents : false, useCache : false, sectionsEx : config.detailsSectionsEx || []
    });
}

function homeSetBookmark(on, error) {
    $('#hm-bookmark').prop('disabled', false).attr('aria-pressed', String(on))
        .text(on ? '★ Lesezeichen' : '☆ Lesezeichen setzen').attr('title', error || (on ? 'Lesezeichen entfernen' : 'Als Lesezeichen merken'));
}

// Statuswechsel ist in PLM nicht rücknehmbar: die Auswahl schlägt ihn nur vor, "Abbrechen" hat den Fokus.
function homeConfirmTransition(elemSelect, params) {

    const elemBar = $('#hm-confirm').empty();
    const name    = elemSelect.find('option:selected').text();

    if(!elemSelect.val()) { elemBar.addClass('hidden'); return; }

    const reset = function() { elemSelect.val('').prop('disabled', false); elemBar.addClass('hidden').empty(); elemSelect.focus(); };

    elemSelect.prop('disabled', true);
    elemBar.removeClass('hidden').toggleClass('destructive', HOME_DESTRUCTIVE.test(name));

    $('<span></span>').appendTo(elemBar).text($('#hm-status').text() + ' → ' + name + ' ausführen?');
    const elemKeep = $('<button type="button" class="hm-keep"></button>').appendTo(elemBar).text('Abbrechen').click(reset);
    $('<button type="button" class="hm-go"></button>').appendTo(elemBar).text('Ausführen').click(function() {
        elemBar.addClass('hidden').empty();
        elemSelect.prop('disabled', false);
        clickWorkflowAction(elemSelect, params);
    });

    elemBar.off('keydown').on('keydown', function(e) { if(e.key === 'Escape') reset(); });
    elemKeep.focus();

}

// Alles aus, nur die in config.viewerFeatures freigegebenen Funktionen an
// (neues Objekt: getViewerFeatures() verändert sonst die gemeinsamen Standardwerte)
function homeViewerFeatures() {
    const features = {};
    for(const key of Object.keys(common.viewer.standardFeatures || {})) features[key] = false;
    for(const [key, value] of Object.entries(config.viewerFeatures || {})) features[key] = value === true;
    return features;
}


// ---------- Beziehungskarte ----------
// Wächst mit den Daten: nur Gruppen mit Treffern, das Item in der Mitte, Linien dazwischen. Ohne Treffer eine Zeile.

function homeInsertMap(link, item, tabs, rightColumn) {

    const data = function(url) {
        return $.get(url, { link : link }).then(function(response) { return (response && !response.error) ? response.data : null; }, function() { return $.Deferred().resolve(null); });
    };

    const has = function(name) { return tabs.includes(name); };
    $.when(has('WORKFLOW_REFERENCES') ? data('/plm/changes') : null, has('RELATIONSHIPS') ? data('/plm/relationships') : null,
           has('BOM_WHERE_USED') ? data('/plm/where-used') : null, (has('LINKEDITEMS') && rightColumn !== 'managed-items') ? data('/plm/manages') : null).done(function(changes, relationships, whereUsed, manages) {

        if(homeLink !== link) return;

        const left = [], right = [];
        const list = function(value) { return Array.isArray(value) ? value : []; };

        const parents = (whereUsed && whereUsed.edges) ? whereUsed.edges.filter(function(edge) { return edge.depth === 1; }).map(function(edge) {
            const node = (whereUsed.nodes || []).find(function(n) { return n.item && n.item.urn === edge.parent; });
            return node ? { title : node.item.title, link : node.item.link } : null;
        }).filter(Boolean) : [];

        const related = [];
        for(const section of item.sections || []) for(const field of section.fields || []) {
            if(field.value && typeof field.value === 'object' && /\/items\/\d+$/.test(field.value.link || '')) related.push({ title : field.value.title, link : field.value.link, note : field.title });
        }

        if(parents.length) left.push(['Verwendet in', parents]);
        if(list(relationships).length) left.push(['Beziehungen', list(relationships).map(function(r) { return { title : (r.item || {}).title, link : (r.item || {}).link }; })]);
        if(list(changes).length) right.push(['Change-Prozesse', list(changes).map(function(c) { return { title : c.item.title, link : c.item.link, note : (c['workflow-state'] || {}).title }; })]);
        if(list(manages).length) right.push(['Betrifft', list(manages).map(function(m) { return { title : (m.item || {}).title, link : (m.item || {}).link }; })]);
        // Verweise aus Feldern nur, wenn sie nicht schon in einer anderen Gruppe stehen
        const shown  = left.concat(right).flatMap(function(group) { return group[1].map(function(entry) { return entry.link; }); });
        const extra  = related.filter(function(entry, index) { return !shown.includes(entry.link) && related.findIndex(function(r) { return r.link === entry.link; }) === index; });
        if(extra.length) (left.length <= right.length ? left : right).push(['Verweise aus den Feldern', extra]);

        const elemMap = $('#hm-map').empty();

        if(!left.length && !right.length) {
            $('<p class="hm-map-none"></p>').appendTo(elemMap).text('Verknüpft: keine Verwendungen, Beziehungen oder Change-Prozesse.');
            return;
        }

        const elemGrid = $('<div class="hm-map-grid"></div>').appendTo(elemMap);
        const svg      = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        elemGrid.append(svg);

        const column = function(groups, side) {
            const elemColumn = $('<div class="hm-map-col"></div>').addClass(side).appendTo(elemGrid);
            for(const [label, items] of groups) {
                const elemGroup = $('<div class="hm-map-group"></div>').appendTo(elemColumn);
                $('<span class="hm-map-label"></span>').appendTo(elemGroup).text(label + ' · ' + items.length);
                const limit = config.mapLimit || 3;
                items.forEach(function(entry, index) {
                    const elemCard = $('<button type="button" class="hm-card"></button>').appendTo(elemGroup).attr('title', entry.title || '')
                        .toggleClass('more', index >= limit)
                        .click(function() { if(entry.link) homeOpenItem(entry.link); });
                    $('<span class="hm-card-title"></span>').appendTo(elemCard).text(entry.title || '');
                    if(entry.note) $('<span class="hm-chip"></span>').appendTo(elemCard).text(entry.note);
                });
                if(items.length > limit) $('<button type="button" class="hm-link"></button>').appendTo(elemGroup).text('+ ' + (items.length - limit) + ' weitere').click(function() {
                    $(this).remove(); elemGroup.addClass('all'); homeDrawMapLines(elemGrid, svg);
                });
            }
        };

        column(left, 'left');
        $('<div class="hm-card center"></div>').appendTo(elemGrid).text(item.title || '');
        column(right, 'right');

        homeDrawMapLines(elemGrid, svg);

    });

}

function homeDrawMapLines(elemGrid, svg) {
    requestAnimationFrame(function() {
        while(svg.firstChild) svg.removeChild(svg.firstChild);
        const grid   = elemGrid[0].getBoundingClientRect();
        const center = elemGrid.children('.center')[0].getBoundingClientRect();
        elemGrid.find('button.hm-card:visible').each(function() {
            const card  = this.getBoundingClientRect();
            const left  = card.right <= center.left;
            const x1    = (left ? card.right : card.left) - grid.left, y1 = card.top + card.height / 2 - grid.top;
            const x2    = (left ? center.left : center.right) - grid.left, y2 = center.top + center.height / 2 - grid.top;
            const mid   = (x1 + x2) / 2;
            const path  = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', 'M' + x1 + ',' + y1 + ' C' + mid + ',' + y1 + ' ' + mid + ',' + y2 + ' ' + x2 + ',' + y2);
            svg.appendChild(path);
        });
    });
}

$(window).on('resize', function() {
    const elemGrid = $('.hm-map-grid');
    if(elemGrid.length) homeDrawMapLines(elemGrid, elemGrid.children('svg')[0]);
});


// ---------- Assistent ----------

function homeAgentEvents() {

    $('#hm-agent-reset').click(function() {
        if(homeAgentBusy) return;
        $.post('/agent/reset');
        $('#hm-log').children('.hm-msg, .hm-acard, .hm-step, .hm-error').remove();
    });

    $('.hm-ask').click(function() { homeAsk($(this).text()); });

    $('#hm-form').on('submit', function(e) {
        e.preventDefault();
        homeAsk($('#hm-input').val());
    });

    $('#hm-input').on('keydown', function(e) {
        if(e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#hm-form').trigger('submit'); }
    });

}

async function homeAsk(question) {

    question = (question || '').trim();
    if(!question || homeAgentBusy) return;

    homeAgentBusy = true;
    $('#hm-send, #hm-input').prop('disabled', true);
    $('#hm-input').val('');

    homeAddMessage('user', question);

    const steps  = $('<ol class="hm-step"></ol>').appendTo('#hm-log');
    let   answer = null;
    const pendingProposals = [];

    try {

        const response = await fetch('/agent/chat', {
            method  : 'POST',
            headers : { 'Content-Type' : 'application/json' },
            body    : JSON.stringify({ message : question, link : (homeAgentFocus && homeAgentFocus.link) || homeLink || undefined, deep : $('#hm-deep').is(':checked') })
        });

        if(!response.ok || !response.body) {
            let error = 'Fehler ' + response.status;
            try { error = (await response.json()).error || error; } catch(e) {}
            throw new Error(error);
        }

        const reader  = response.body.getReader();
        const decoder = new TextDecoder();
        let   buffer  = '';

        while(true) {
            const { value, done } = await reader.read();
            if(done) break;
            buffer += decoder.decode(value, { stream : true });
            let index;
            while((index = buffer.indexOf('\n\n')) >= 0) {
                const chunk = buffer.slice(0, index);
                buffer = buffer.slice(index + 2);
                const event = (/^event: (.*)$/m.exec(chunk) || [])[1];
                const data  = (/^data: (.*)$/m.exec(chunk)  || [])[1];
                if(!event || data === undefined) continue;
                const payload = JSON.parse(data);
                switch(event) {
                    case 'step'    : $('<li></li>').text(payload.label).appendTo(steps); break;
                    case 'text'    : answer = answer || homeAddMessage('assistant', ''); homeAppendText(answer, payload.text); break;
                    case 'findings': homeAddFindings(payload); answer = null; break;
                    case 'proposal': pendingProposals.push(homeAddProposal(payload)); answer = null; break;
                    case 'error'   : $('<div class="hm-error"></div>').text(payload.error).appendTo('#hm-log'); break;
                    case 'done'    : for(let button of pendingProposals) button.prop('disabled', false); break;
                }
                homeScrollLog();
            }
        }

    } catch(error) {
        $('<div class="hm-error"></div>').text(error.message || 'Harmonia ist nicht erreichbar.').appendTo('#hm-log');
    }

    steps.addClass('finished');
    homeAgentBusy = false;
    $('#hm-send, #hm-input').prop('disabled', false);
    $('#hm-input').focus();
    homeScrollLog();

}

function homeAddMessage(role, content) {
    const elem = $('<div class="hm-msg"></div>').addClass('hm-msg-' + role).appendTo('#hm-log');
    if(content) homeAppendText(elem, content);
    return elem;
}

// Text sicher einfügen: Absätze, Listen-Spiegelstriche und **fett**, nie HTML
function homeAppendText(elem, content) {
    for(let line of String(content).split('\n')) {
        const p = $('<p></p>').appendTo(elem);
        if(line.trim() === '') { p.addClass('hm-gap'); continue; }
        if(/^\s*[-*] /.test(line)) { p.addClass('hm-li'); line = line.replace(/^\s*[-*] /, ''); }
        line.split('**').forEach(function(part, i) {
            if(i % 2) $('<strong></strong>').text(part).appendTo(p);
            else p.append(document.createTextNode(part));
        });
    }
}

function homeAddFindings(result) {

    const card = $('<section class="hm-acard hm-findings"></section>').appendTo('#hm-log');
    $('<h3></h3>').text('Datenqualität: ' + (result.item || '')).appendTo(card);

    const labels = { finding : 'Befund', ok : 'OK', skipped : 'nicht geprüft', incomplete : 'unvollständig' };
    const list   = $('<ul></ul>').appendTo(card);

    for(let r of result.results || []) {
        const li = $('<li></li>').addClass('hm-status-' + r.status).addClass('hm-sev-' + r.severity).appendTo(list);
        $('<span class="hm-badge"></span>').text(labels[r.status] || r.status).appendTo(li);
        $('<span class="hm-rule"></span>').text(r.id + ' ' + r.rule).appendTo(li);
        $('<span class="hm-evidence"></span>').text(r.evidence || '').appendTo(li);
    }

    $('<p class="hm-note"></p>').text('Regelbasiert geprüft. Der Text von Harmonia darunter ist eine Erläuterung.').appendTo(card);

}

function homeAddProposal(proposal) {

    const card = $('<section class="hm-acard hm-proposal"></section>').appendTo('#hm-log');
    $('<h3></h3>').text('Änderungsvorschlag: ' + (proposal.item || '')).appendTo(card);
    if(proposal.reason) $('<p></p>').text(proposal.reason).appendTo(card);

    const table = $('<table></table>').appendTo(card);
    $('<tr><th>Feld</th><th>Vorher</th><th>Nachher</th></tr>').appendTo(table);
    for(let f of proposal.fields || []) {
        const tr = $('<tr></tr>').appendTo(table);
        $('<td></td>').text(f.title || f.fieldId).appendTo(tr);
        $('<td class="hm-before"></td>').text(f.before === '' ? '(leer)' : f.before).appendTo(tr);
        $('<td class="hm-after"></td>').text(f.after).appendTo(tr);
    }

    const status = $('<p class="hm-note"></p>').text('Wird unmittelbar vor dem Speichern gegen Fusion Manage geprüft.').appendTo(card);
    const button = $('<button type="button" class="hm-go"></button>').text('Übernehmen').prop('disabled', true).appendTo(card);

    button.click(function() {
        button.prop('disabled', true);
        status.text('Wird gespeichert …');
        $.ajax({ url : '/agent/apply/' + encodeURIComponent(proposal.id), method : 'POST' })
            .done(function() {
                status.text('Übernommen.');
                button.remove();
                if(homeLink === proposal.link) homeInsertDetails(homeLink);
            })
            .fail(function(xhr) {
                const data = xhr.responseJSON || {};
                status.text(data.error || ('Fehler ' + xhr.status));
                if(data.status === 'pending') button.prop('disabled', false);
            });
    });

    return button;

}

function homeScrollLog() {
    const log = document.getElementById('hm-log');
    log.scrollTop = log.scrollHeight;
}
