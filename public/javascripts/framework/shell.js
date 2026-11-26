// Shell: gemeinsame Kopfleisten-Funktionen aller Apps (docs/platform/PLAN-platform.md §7).
// Mandant, Suche mit Vorschlägen (Strg+K), "Öffnen in …" mit Item-Kontext. Daten: Global `shell` aus layout.pug.
// Apps melden ein anderes Item mit shellSetContext(link). PLM-Texte nur als Text einfügen.

let shellContext = '';

$(document).ready(function() {

    const elemToolbar = $('#header-toolbar');
    if(!elemToolbar.length || $('body').hasClass('addin') || typeof shell === 'undefined') return;

    $('<span id="shell-tenant"></span>').insertAfter('#header-title').text(tenant).attr('title', 'Mandant');

    const elemSearch = $('<div id="shell-search" role="search"></div>').prependTo(elemToolbar);
    const elemInput  = $('<input id="shell-search-input" type="search" autocomplete="off">').appendTo(elemSearch)
        .attr('placeholder', 'Item suchen …  (Strg+K)').attr('aria-label', 'Item suchen').attr('aria-controls', 'shell-search-results');
    const elemList   = $('<div id="shell-search-results" role="listbox"></div>').appendTo(elemSearch).hide();

    let timer = null, request = 0;

    const message = function(text) { elemList.empty().show().append($('<div class="shell-search-empty"></div>').text(text)); };

    elemInput.on('input', function() {
        clearTimeout(timer);
        const query = elemInput.val().trim();
        if(query.length < 2) { elemList.hide().empty(); return; }
        timer = setTimeout(function() {
            const current = ++request;
            $.post('/plm/search-descriptor', { query : query, limit : 12 }, function(response) {
                if(current !== request) return;   // späte Antwort zu älterer Eingabe
                const items = (!response.error && response.data && response.data.items) || [];
                if(!items.length) return message(response.error ? 'Suche fehlgeschlagen' : 'Keine Treffer');
                elemList.empty().show();
                for(const item of items) {
                    $('<button type="button" role="option"></button>').appendTo(elemList)
                        .append($('<span class="shell-search-title"></span>').text(item.descriptor))
                        .append($('<span class="shell-search-ws"></span>').text(item.workspaceLongName || ''))
                        .click(function() { elemList.hide(); elemInput.val(''); shellOpen(item.__self__); });
                }
            }).fail(function() { if(current === request) message('Suche fehlgeschlagen'); });
        }, 250);
    }).on('keydown', function(e) {
        if(e.key === 'ArrowDown') { e.preventDefault(); elemList.children('button').first().focus(); }
        if(e.key === 'Enter')     { elemList.children('button').first().click(); }
        if(e.key === 'Escape')    { elemList.hide(); elemInput.val('').blur(); }
    });

    elemList.on('keydown', 'button', function(e) {
        if(e.key === 'ArrowDown') { e.preventDefault(); $(this).next('button').focus(); }
        if(e.key === 'ArrowUp')   { e.preventDefault(); const prev = $(this).prev('button'); (prev.length ? prev : elemInput).focus(); }
        if(e.key === 'Escape')    { elemList.hide(); elemInput.focus(); }
    });

    // div wie die übrigen Kopfleisten-Knöpfe des Frameworks (gleiche Maße), bedienbar per Tastatur
    $('<div id="shell-open" class="button" role="button" tabindex="0" aria-haspopup="menu"></div>').insertAfter(elemSearch).text('Öffnen in …')
        .on('click keydown', function(e) {
            if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if($(this).hasClass('disabled')) return;
            const rect = this.getBoundingClientRect();
            $('#shell-open-menu').css({ top : rect.bottom + 4, left : Math.min(rect.left, window.innerWidth - 240) }).toggle();
        });
    $('<div id="shell-open-menu" role="menu"></div>').appendTo('body').hide();

    $('<div id="shell-start" class="button" role="button" tabindex="0" aria-haspopup="menu"></div>').insertAfter('#shell-open').text('Starten …')
        .on('click keydown', function(e) {
            if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if($(this).hasClass('disabled')) return;
            const rect = this.getBoundingClientRect();
            $('#shell-start-menu').css({ top : rect.bottom + 4, left : Math.min(rect.left, window.innerWidth - 320) }).toggle();
        });
    $('<div id="shell-start-menu" role="menu"></div>').appendTo('body').hide();

    $(document).on('keydown', function(e) {
        if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); elemInput.focus().select(); }
        if(e.key === 'Escape') $('#shell-open-menu, #shell-start-menu').hide();
    }).on('click', function(e) {
        if(!$(e.target).closest('#shell-search').length) elemList.hide();
        if(!$(e.target).closest('#shell-open, #shell-open-menu').length) $('#shell-open-menu').hide();
        if(!$(e.target).closest('#shell-start, #shell-start-menu').length) $('#shell-start-menu').hide();
    });

    shellSetContext((!isBlank(wsId) && !isBlank(dmsId)) ? '/api/v3/workspaces/' + wsId + '/items/' + dmsId : '');

});

// Item öffnen: die Startseite öffnet es bei sich (shellOpenItem), jede andere App springt zur Startseite
function shellOpen(link) {
    if(typeof shellOpenItem === 'function') return shellOpenItem(link);
    const split = link.split('/');
    if(shell.home) document.location.href = '/home?wsId=' + split[4] + '&dmsId=' + split[6] + '&theme=' + theme;
}

// Aktuelles Item der Seite melden: "Öffnen in …" bezieht sich darauf
function shellSetContext(link) {

    shellContext = link || '';

    const elemMenu = $('#shell-open-menu').empty().hide();
    const split    = shellContext.split('/');
    const current  = shellContext;
    const candidates = !shellContext ? [] : (shell.apps || []).filter(function(app) {
        return app.wsIds.includes(Number(split[4])) && app.route !== document.location.pathname;
    });

    const render = function(tabs) {
        if(current !== shellContext) return;   // inzwischen anderes Item
        // Apps, die einen Reiter brauchen (z. B. Stückliste), nur anbieten, wenn der Workspace ihn hat
        const apps = candidates.filter(function(app) { return !app.tabs.length || (tabs && app.tabs.every(function(tab) { return tabs.includes(tab); })); });
        elemMenu.empty();
        $('#shell-open').toggleClass('disabled', apps.length === 0).attr('aria-disabled', apps.length === 0)
            .attr('title', apps.length ? 'Dieses Item in einer anderen Anwendung öffnen' : 'Keine passende Anwendung für das aktuelle Item');
        for(const app of apps) {
            $('<a role="menuitem"></a>').appendTo(elemMenu).text(app.title)
                .attr('href', app.route + '?wsId=' + split[4] + '&dmsId=' + split[6] + '&theme=' + theme);
        }
    };

    render(null);
    if(candidates.some(function(app) { return app.tabs.length; })) {
        $.get('/plm/tabs', { wsId : split[4], useCache : true }, function(response) {
            render(((response && response.data) || []).map(function(tab) { return tab.workspaceTabName; }));
        });
    }

    // "Starten …": Aktionen, deren Ausgangs-Workspace zum aktuellen Datensatz passt
    const elemStart = $('#shell-start-menu').empty().hide();
    const actions   = !shellContext ? [] : (shell.start || []).filter(function(action) { return action.wsIds.includes(Number(split[4])); });

    $('#shell-start').toggleClass('disabled', actions.length === 0).attr('aria-disabled', actions.length === 0)
        .attr('title', actions.length ? 'Aus diesem Datensatz einen neuen anlegen und verknüpfen' : 'Für den aktuellen Datensatz gibt es nichts zu starten');

    for(const action of actions) {
        $('<a role="menuitem" href="#"></a>').appendTo(elemStart).text(action.title).click(function(e) {
            e.preventDefault();
            elemStart.hide();
            shellStart(action, shellContext);
        });
    }

}

// Anlege-Dialog des Frameworks (insertCreate): der Nutzer sieht alle Felder, das Verknüpfungsfeld ist vorbelegt,
// angelegt wird erst mit seinem Klick auf "Anlegen". Danach öffnet sich der neue Datensatz.
function shellStart(action, link) {
    if(!$('#shell-create').length) $('<div id="shell-create"></div>').appendTo('body');
    insertCreate([], [action.toWsId], {
        id                      : 'shell-create',
        headerLabel             : action.title,
        showInDialog            : true,
        cancelButton            : true,
        cancelButtonLabel       : 'Abbrechen',
        createButtonLabel       : 'Anlegen',
        createContextItems      : [link],
        createContextItemFields : [action.field],
        afterCreation           : function(id, newLink) { $('#shell-create, #overlay').hide(); shellOpen(newLink); }
    });
    // Speichern über den gemeinsamen Anlage-Endpunkt (Plan Harmonia §5.4): Ziel und Verknüpfung bestimmt der Server aus actionId.
    // Eine operationId je Dialog: Doppelklick oder Wiederholung legt nicht doppelt an.
    const operationId = crypto.randomUUID();
    $('#shell-create-action-save').off('click').on('click', function() {
        const elemContent = $('#shell-create-content');
        if(!validateForm(elemContent)) { showErrorMessage('Fehler', 'Bitte Pflichtfelder prüfen'); return; }
        const button = $(this).addClass('disabled');
        $.ajax({ url : '/shell/actions/create', method : 'POST', contentType : 'application/json',
                 data : JSON.stringify({ operationId, actionId : action.id, contextLink : link, fields : shellTypedFields(elemContent) }) })
            .done(function(op) {
                if(op.link) { $('#shell-create, #overlay').hide(); shellOpen(op.link); }
                if(op.status !== 'done') {
                    const text = op.message || ('Offen: ' + (op.missing || []).join(', '));
                    showErrorMessage('Nicht vollständig', text);
                    if(typeof homeAddWhy === 'function') homeAddWhy({ link : op.link || link, action : action.title, message : text });   // nur auf der Startseite (Harmonia)
                }
            })
            .fail(function(xhr) {
                const r = xhr.responseJSON || {};
                const text = (r.error || 'Fehler') + (r.missing ? ': ' + r.missing.map(function(m) { return m.title; }).join(', ') : '');
                showErrorMessage('Anlegen nicht möglich', text);
                if(typeof homeAddWhy === 'function') homeAddWhy({ link : link, action : action.title, status : xhr.status, message : text });
            })
            .always(function() { button.removeClass('disabled'); });
    });
    $('#shell-create').show();   // .dialog ist per CSS ausgeblendet
}

// Formularwerte des Frameworks als typisierte Werte (Text, Zahl, true/false, JJJJ-MM-TT, { link }, [{ link }]); Bildfelder gibt es hier nicht
function shellTypedFields(elemParent) {
    const out = {};
    for(const f of getFieldValues(elemParent)) {
        let v = f.value;
        if(v === null || v === undefined || v === '' || f.type === 'image') continue;
        if(f.type === 'checkbox') v = (v === 'true');
        else if(['radio', 'single-select', 'buom'].includes(f.type)) v = { link : v };
        else if(f.type === 'multi-select') v = v.map(function(l) { return { link : l }; });
        else if(f.type === 'date') v = String(v).replace(/\//g, '-');
        out[f.fieldId] = v;
    }
    return out;
}
