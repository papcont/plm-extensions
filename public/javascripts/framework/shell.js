// Shell: gemeinsame Kopfleisten-Funktionen aller Apps (docs/platform/PLAN-platform.md §7).
// Mandant, Suche mit Vorschlägen (Strg+K), "Weiterarbeiten in …" mit Item-Kontext. Daten: Global `shell` aus layout.pug.
// Apps melden ein anderes Item mit shellSetContext(link). PLM-Texte nur als Text einfügen.

let shellContext = '';

// Eingebettet in die Startseite (?embed=1, gleiche Herkunft): eigene Kopfleiste ausblenden (CSS html.shell-embedded),
// Items öffnet die Startseite außen (Design-Review 26.11.2026)
// embed=side: als Spalte neben der Stückliste der Startseite, nur eigener Viewer und eigene Bereiche (CSS html.shell-embed-side)
const shellEmbedSide = new URLSearchParams(document.location.search).get('embed') === 'side' && window.parent !== window;
const shellEmbedded = (new URLSearchParams(document.location.search).get('embed') === '1' && window.parent !== window) || shellEmbedSide;
if(shellEmbedSide) document.documentElement.classList.add('shell-embed-side');
if(shellEmbedded) document.documentElement.classList.add('shell-embedded', 'shell-app-' + (location.pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '-') || 'root'));   // Haken für Korrekturen je App (shell.css)
// Startseiten-Schalter (Liste, Details, Viewer, Stückliste, Verknüpft) bedienen die eingebettete Erweiterung (Prüfung 26.11.2026).
// Je App und Schalter: [Knopf der App, Body-Klasse; '+' = Klasse heißt sichtbar, '-' = Klasse heißt ausgeblendet].
// Diese Knöpfe verschwinden aus der App-Leiste; was nicht zugeordnet ist (Speichern, Ansicht wählen, Sonderbereiche), bleibt dort.
const SHELL_EMBED_PARTS = {
    'service'        : { bom : [['#toggle-bom', '-no-bom']], details : [['#toggle-details', '-no-details']] },
    'portal'         : { list : [['#toggle-search', '-no-search']], bom : [['#toggle-bom', '-no-bom']], details : [['#toggle-details', '-no-details']], map : [['#toggle-attachments', '-no-attachments']] },
    'classes'        : { list : [['#toggle-classes', '-no-classes']], details : [['#toggle-summary', '-no-summary']] },
    'impactanalysis' : { list : [['#toggle-list', '-no-nav']], details : [['#toggle-side', '-no-side']], map : [['#toggle-tabs', '-no-tabs']] },
    'explorer'       : { details : [['#button-toggle-details', '+with-details']], map : [['#button-toggle-attachments', '+with-attachments'], ['#button-toggle-processes', '+with-processes']] },
    'sbom'           : { viewer : [['#toggle-viewer', '-no-viewer']], details : [['#toggle-details', '-no-details']] },
    'mbom'           : { details : [['#toggle-details', '+details-on']], viewer : [['#toggle-viewer', '-no-viewer']] },
    'instances'      : { bom : [['#toggle-bom', '-no-bom']], details : [['#toggle-details', '-no-details']] },
    'compare'        : { details : [['#toggle-details', '-no-details-panels']] },
    'variants'       : { details : [['#button-toggle-details', '+with-summary']] },
    'variants-bom'   : { details : [['#button-toggle-details', '-no-details']], viewer : [['#button-toggle-viewer', '-viewer-off']] },
    'mealign'        : { bom : [['#toggle-mcad', '-no-mcad']], viewer : [['#toggle-viewer', '-no-viewer']], details : [['#toggle-details', '-no-details']] },
    'mepbom'         : { details : [['#toggle-details', '-no-details']] },
    'abom'           : { details : [['#toggle-summary', '-no-summary']] },
    'bom-export-attachment-studio' : { details : [['#toggle-details', '+with-details']], map : [['#toggle-attachments', '+with-attachments']] }
};
const shellEmbedApp = location.pathname.replace(/^\/|\/$/g, '');
// Welche Schalter diese App kennt (nur solche, deren Knopf es gibt und nicht ausgeblendet ist)
function shellEmbedParts() {
    const out = {};
    for(const [part, list] of Object.entries(SHELL_EMBED_PARTS[shellEmbedApp] || {})) {
        if(list.some(function(x) { const b = document.querySelector(x[0]); return b && !b.classList.contains('hidden'); })) out[part] = true;
    }
    return out;
}
function shellEmbedOn(x) { return document.body.classList.contains(x[1].slice(1)) === (x[1][0] === '+'); }
function shellEmbedState(part) { return (SHELL_EMBED_PARTS[shellEmbedApp] || {})[part] ? SHELL_EMBED_PARTS[shellEmbedApp][part].some(shellEmbedOn) : undefined; }
function shellEmbedSet(part, on) {
    for(const x of (SHELL_EMBED_PARTS[shellEmbedApp] || {})[part] || []) { const b = document.querySelector(x[0]); if(b && !b.classList.contains('hidden') && shellEmbedOn(x) !== on) b.click(); }
}
// Eigene Bedienelemente der Erweiterung (Bereiche ein/aus, Ansicht wählen) bleiben eingebettet als schmale Leiste (CSS shell-embed-tools)
if(shellEmbedded) $(function() {
    for(const list of Object.values(SHELL_EMBED_PARTS[shellEmbedApp] || {})) for(const x of list) $(x[0]).addClass('shell-mapped');
    // Bereiche, die die App selbst umschaltet, auch in den Schaltern der Startseite zeigen
    new MutationObserver(function() { try { if(window.parent.homeApplyParts) window.parent.homeApplyParts(); } catch(e) {} }).observe(document.body, { attributes : true, attributeFilter : ['class'] });
    try { if(window.parent.homeApplyParts) window.parent.homeApplyParts(); } catch(e) {}
    const bar = document.getElementById('header-toolbar');
    if(!bar || shellEmbedSide) return;   // Spaltenansicht: keine Leiste, die Startseite bedient
    const check = function() {
        const own = [...bar.children].some(function(e) { return !/^shell-/.test(e.id) && e.id !== 'header-avatar' && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none'; });
        const head = document.getElementById('header');   // manche Apps blenden die Kopfleiste selbst aus (z. B. beim Start)
        document.documentElement.classList.toggle('shell-embed-tools', own && !!head && !head.classList.contains('hidden'));
    };
    check();
    new MutationObserver(check).observe(bar, { childList : true, subtree : true, attributes : true, attributeFilter : ['class', 'style'] });
    if(document.getElementById('header')) new MutationObserver(check).observe(document.getElementById('header'), { attributes : true, attributeFilter : ['class'] });
    new MutationObserver(check).observe(document.body, { attributes : true, attributeFilter : ['class'] });   // z. B. screen-landing blendet Knöpfe per CSS aus
});

// Sprache der eigenen Oberfläche (Shell, Startseite, Harmonia), je Browser gemerkt; Framework-Panels bleiben unverändert
function shellLang() { try { return localStorage.getItem('ui-lang') === 'en' ? 'en' : 'de'; } catch(e) { return 'de'; } }
function shellT(de, en) { return shellLang() === 'en' && en ? en : de; }
// Name einer Erweiterung in der Sprache der Oberfläche (Wortliste shell-de.js), auch in zusammengesetzten Texten
function shellName(title) { return shellLang() === 'de' && typeof SHELL_DE !== 'undefined' && SHELL_DE[title] ? SHELL_DE[title] : title; }

// Statische Texte mit data-en / data-en-title / data-en-placeholder umschalten; das Deutsche bleibt in data-de-* erhalten
function shellApplyLang() {
    const en = shellLang() === 'en';
    document.documentElement.lang = en ? 'en' : 'de';
    $('[data-en]').each(function() {
        const e = $(this);
        if(e.attr('data-de') === undefined) e.attr('data-de', e.text());
        e.text(en ? e.attr('data-en') : e.attr('data-de'));
    });
    for(const attr of ['title', 'placeholder', 'aria-label', 'data-tip']) {
        $('[data-en-' + attr + ']').each(function() {
            const e = $(this);
            if(e.attr('data-de-' + attr) === undefined) e.attr('data-de-' + attr, e.attr(attr) || '');
            e.attr(attr, en ? e.attr('data-en-' + attr) : e.attr('data-de-' + attr));
        });
    }
    shellTranslate(document.body);
    $(document).trigger('shell-lang', [en ? 'en' : 'de']);
}

// Erweiterungen auf Deutsch: feste Wortliste SHELL_DE (framework/shell-de.js), nur ganze Bedientexte (Knöpfe, Überschriften,
// Felder, Spalten, Hinweise). Tabellenzellen, Feldwerte und der Harmonia-Verlauf bleiben unberührt, damit PLM-Daten so bleiben,
// wie sie sind. Das englische Original bleibt gemerkt, der Umschalter stellt es ohne Neuladen wieder her.
const shellSkip = 'script, style, textarea, input, td:not(.status-badge), .field-value, [contenteditable], #hm-log, [data-no-translate]';
const shellOrig = new WeakMap();   // Textknoten → { en, de }
function shellTranslateText(node, de) {
    const seen = shellOrig.get(node);
    const en   = seen && node.nodeValue === seen.de ? seen.en : node.nodeValue;   // geändert von der App → neues Original
    if(!de) { if(seen && node.nodeValue === seen.de) node.nodeValue = seen.en; shellOrig.delete(node); return; }
    const key = en.trim(), tr = key && SHELL_DE[key];
    if(!tr) { shellOrig.delete(node); return; }
    const out = en.replace(key, tr);
    shellOrig.set(node, { en, de : out });
    if(node.nodeValue !== out) node.nodeValue = out;
}
function shellTranslate(root) {
    if(typeof SHELL_DE === 'undefined' || !root) return;
    const de = shellLang() === 'de';
    if(root.nodeType === 3) { if(root.parentElement && !root.parentElement.closest(shellSkip)) shellTranslateText(root, de); return; }
    if(root.nodeType !== 1 || root.closest(shellSkip)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode : function(n) { return n.parentElement.closest(shellSkip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
    let node; while((node = walker.nextNode())) shellTranslateText(node, de);
    for(const attr of SHELL_ATTRS) {
        const list = root.matches('[' + attr + ']') ? [root, ...root.querySelectorAll('[' + attr + ']')] : root.querySelectorAll('[' + attr + ']');
        for(const e of list) shellTranslateAttr(e, attr, de);
    }
}
const SHELL_ATTRS = ['title', 'placeholder', 'aria-label'];
function shellTranslateAttr(e, attr, de) {
    if(!e.hasAttribute(attr) || e.hasAttribute('data-en-' + attr)) return;   // eigene Shell-Texte schaltet shellApplyLang
    const keep = 'data-shell-' + attr, cur = e.getAttribute(attr);
    let en = e.getAttribute(keep);
    if(en === null || (cur !== SHELL_DE[en])) en = cur;   // neu oder von der App geändert
    const tr = SHELL_DE[(en || '').trim()];
    if(de && tr) { e.setAttribute(keep, en); if(cur !== tr) e.setAttribute(attr, tr); }
    else if(e.hasAttribute(keep)) { e.removeAttribute(keep); if(cur !== en) e.setAttribute(attr, en); }
}
if(typeof window !== 'undefined') $(function() {
    if(typeof SHELL_DE === 'undefined') return;
    shellTranslate(document.body);
    // Nachgeladene Panels übersetzen, gesammelt je Frame
    let queue = [], planned = false;
    new MutationObserver(function(list) {
        if(shellLang() !== 'de') return;
        for(const m of list) {
            if(m.type === 'attributes') shellTranslateAttr(m.target, m.attributeName, true);   // Tooltip nachträglich gesetzt (z. B. M/E Alignment)
            else if(m.type === 'characterData') queue.push(m.target); else m.addedNodes.forEach(function(n) { queue.push(n); });
        }
        if(planned || !queue.length) return;
        planned = true;
        requestAnimationFrame(function() { const q = queue; queue = []; planned = false; for(const n of q) if(n.isConnected) shellTranslate(n); });
    }).observe(document.body, { childList : true, subtree : true, characterData : true, attributes : true, attributeFilter : SHELL_ATTRS });
    // Umschalter in der Startseite gilt auch für eingebettete Erweiterungen (gleiche Herkunft, Ereignis "storage")
    window.addEventListener('storage', function(e) { if(e.key === 'ui-lang') shellApplyLang(); });
});

// Hell/Dunkel ohne Neuladen: Theme-Klasse am body tauschen, URL-Parameter und Browser-Speicher nachziehen (kein FM-Profil)
function shellSetTheme(name) {
    $('body').removeClass('light-theme dark-theme black-theme fusion-theme').addClass(name + '-theme');
    theme = name;
    try { localStorage.setItem('ui-theme', name); } catch(e) {}
    const url = new URL(document.location.href); url.searchParams.set('theme', name); window.history.replaceState(window.history.state, '', url);
    $('#shell-theme').attr('aria-checked', String(name !== 'light'));
    if(shellContext) shellSetContext(shellContext);   // Links in den Menüs tragen das Theme
    $(document).trigger('shell-theme', [name]);
}

$(document).ready(function() {

    const elemToolbar = $('#header-toolbar');
    if(!elemToolbar.length || $('body').hasClass('addin') || typeof shell === 'undefined') return;

    $('<span id="shell-tenant"></span>').insertAfter('#header-title').text(tenant).attr('title', 'Mandant');

    // Titel "Startseite" führt immer zur leeren Startseite zurück (Design-Review 26.11.2026)
    if(shell.home) $('#header-title').off('click').addClass('shell-home-link')   // ersetzt reloadPage() des Framework-Titels
       .attr({ role : 'link', tabindex : 0, title : 'Zur Startseite', 'data-en-title' : 'To the start page' })
        .on('click keydown', function(e) {
            if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if(typeof homeShowStart === 'function') homeShowStart();
            else document.location.href = '/home?theme=' + theme;
        });

    // Schalter Hell/Dunkel und DE/EN vor dem Profilbild (Design-Review 26.11.2026)
    const elemPrefs = $('<div id="shell-prefs"></div>');
    if($('#header-avatar').length) elemPrefs.insertBefore('#header-avatar'); else elemPrefs.appendTo(elemToolbar);
    $('<button type="button" id="shell-theme" role="switch"></button>').appendTo(elemPrefs)
        .attr({ 'aria-checked' : String(theme !== 'light'), 'aria-label' : 'Dunkles Design', 'data-en-aria-label' : 'Dark mode', title : 'Hell / Dunkel', 'data-en-title' : 'Light / dark' })
        .append('<span class="shell-theme-knob" aria-hidden="true">'
            + '<svg class="sun" viewBox="0 0 24 24" width="12" height="12"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/></g></svg>'
            + '<svg class="moon" viewBox="0 0 24 24" width="12" height="12"><path fill="currentColor" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg></span>')
        .on('click', function() { shellSetTheme(theme === 'light' ? 'dark' : 'light'); });
    const elemLang = $('<div id="shell-lang" role="group" aria-label="Sprache"></div>').appendTo(elemPrefs)
        .attr({ 'data-tip' : 'Übersetzt die Oberfläche. Daten aus Fusion Manage wie Status, Titel und Feldwerte bleiben, wie sie dort stehen.', 'data-en-data-tip' : 'Translates the interface. Data from Fusion Manage such as status, titles and field values stay as they are there.' });
    for(const code of ['de', 'en']) {
        $('<button type="button"></button>').appendTo(elemLang).text(code.toUpperCase()).attr('aria-pressed', String(shellLang() === code))
            .on('click', function() {
                try { localStorage.setItem('ui-lang', code); } catch(e) {}
                elemLang.children().each(function() { $(this).attr('aria-pressed', String($(this).text().toLowerCase() === code)); });
                shellApplyLang();
                if(shellContext) shellSetContext(shellContext);
            });
    }
    // gemerktes Theme anwenden, wenn die URL keins vorgibt
    try { const saved = localStorage.getItem('ui-theme'); if(saved && saved !== theme && !new URLSearchParams(document.location.search).has('theme')) shellSetTheme(saved); } catch(e) {}

    const elemSearch = $('<div id="shell-search" role="search"></div>').prependTo(elemToolbar);
    const elemInput  = $('<input id="shell-search-input" type="search" autocomplete="off">').appendTo(elemSearch)
        .attr({ placeholder : 'Item suchen …  (Strg+K)', 'data-en-placeholder' : 'Search item …  (Ctrl+K)', 'aria-label' : 'Item suchen', 'data-en-aria-label' : 'Search item', 'aria-controls' : 'shell-search-results' });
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
    $('<div id="shell-open" class="button" role="button" tabindex="0" aria-haspopup="menu"></div>').insertAfter(elemSearch).text('Weiterarbeiten in …').attr('data-en', 'Continue in …')
        .on('click keydown', function(e) {
            if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if($(this).hasClass('disabled')) return;
            const rect = this.getBoundingClientRect();
            $('#shell-open-menu').css({ top : rect.bottom + 4, left : Math.min(rect.left, window.innerWidth - 240) }).toggle();
        });
    $('<div id="shell-open-menu" role="menu"></div>').appendTo('body').hide();

    // Harmonia in jeder direkt geöffneten App: dieselbe App öffnet eingebettet auf der Startseite, Harmonia daneben
    // (dort sieht Harmonia, was die App zeigt, homeEmbedSnapshot). Nur wenn Startseite und Assistent freigeschaltet sind.
    if(shell.home && !shellEmbedded && !/^\/home\/?$/.test(document.location.pathname)) $.get('/agent/status').done(function(data) {
        if(!data || !data.enabled) return;
        $('<div id="shell-harmonia" class="button" role="button" tabindex="0"></div>').insertBefore('#shell-open').text('Harmonia')
            .attr({ title : 'Diese App mit Harmonia daneben öffnen', 'data-en-title' : 'Open this app with Harmonia alongside' })
            .on('click keydown', function(e) {
                if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                const q = new URLSearchParams(document.location.search); q.delete('theme'); q.delete('embed');
                const app = document.location.pathname + (q.toString() ? '?' + q : '');
                document.location.href = '/home?theme=' + theme + '&app=' + encodeURIComponent(app) + '&title=' + encodeURIComponent($('#header-title').text().trim());
            });
        shellApplyLang();
    });

    $('<div id="shell-start" class="button" role="button" tabindex="0" aria-haspopup="menu"></div>').insertAfter('#shell-open').text('Erstellen …').attr('data-en', 'Create …')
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

    shellApplyLang();
    shellSetContext((!isBlank(wsId) && !isBlank(dmsId)) ? '/api/v3/workspaces/' + wsId + '/items/' + dmsId : '');

});

// Item öffnen: die Startseite öffnet es bei sich (shellOpenItem), jede andere App springt zur Startseite
function shellOpen(link) {
    if(typeof shellOpenItem === 'function') return shellOpenItem(link);
    try { if(shellEmbedded && typeof window.parent.homeOpenItem === 'function') { window.parent.homeCloseEmbed(); return window.parent.homeOpenItem(link); } } catch(e) {}
    const split = link.split('/');
    if(shell.home) document.location.href = '/home?wsId=' + split[4] + '&dmsId=' + split[6] + '&theme=' + theme;
}

// Aktuelles Item der Seite melden: "Weiterarbeiten in …" bezieht sich darauf
function shellSetContext(link) {

    shellContext = link || '';
    if(shellEmbedded) try { if(window.parent.homeRenderContext) window.parent.homeRenderContext(); } catch(e) {}   // Harmonia-Kontext der Startseite folgt dem Item der Erweiterung

    const elemMenu = $('#shell-open-menu').empty().hide();
    const split    = shellContext.split('/');
    const current  = shellContext;
    const candidates = !shellContext ? [] : (shell.apps || []).filter(function(app) {
        return app.wsIds.includes(Number(split[4])) && app.route !== document.location.pathname;
    });

    // Apps, die ein Produkt oder Asset als Kontext brauchen (Asset BOM Editor, Instances Editor: nur Asset; Services Portal,
    // Service BOM Editor: Produkt oder Asset), bei einem Item über die Produkte/Assets, deren ENGINEERING_BOM auf das Item zeigt.
    // Ausgegraut nur, wenn keiner der passenden Kontexte existiert; ohne Asset zusätzlich "Asset aus diesem Item anlegen …"
    const ids       = (typeof common !== 'undefined' && common.workspaceIds) || {};
    const assetWs   = Number(ids.assets), productWs = Number(ids.products);
    const isItem    = shellContext && Number(split[4]) === Number(ids.items) && (assetWs || productWs);
    const assetApps = !isItem ? [] : (shell.apps || []).filter(function(app) {
        return !app.wsIds.includes(Number(split[4])) && (app.wsIds.includes(assetWs) || app.wsIds.includes(productWs)) && app.route !== document.location.pathname;
    });
    let assets = null, products = null;   // null = noch nicht geladen

    let tabsKnown = null;
    // Einzelteil oder Baugruppe: Apps mit assembly (MBOM, BOM-Vergleich, Explorer) und "Asset anlegen" nur bei Stücklistenpositionen
    let bomCount = null;   // null = noch nicht geladen
    const needsBom = candidates.some(function(app) { return app.assembly; }) || isItem;
    const render = function() {
        if(current !== shellContext) return;   // inzwischen anderes Item
        // Apps, die einen Reiter brauchen (z. B. Stückliste), nur anbieten, wenn der Workspace ihn hat
        const apps = candidates.filter(function(app) { return !app.tabs.length || (tabsKnown && app.tabs.every(function(tab) { return tabsKnown.includes(tab); })); });
        elemMenu.empty();
        const createAction = (shell.start || []).find(function(action) { return action.toWsId === assetWs && action.wsIds.includes(Number(split[4])); });
        const reachable = assetApps.filter(function(app) {
            if(assets === null) return true;   // noch nicht geladen
            return (app.wsIds.includes(productWs) && products.length) || (app.wsIds.includes(assetWs) && assets.length);
        }).length + (assets !== null && !assets.length && createAction ? 1 : 0);
        const single = bomCount === 0;
        const any = apps.filter(function(app) { return !(single && app.assembly); }).length + reachable - (single && assets !== null && !assets.length && createAction ? 1 : 0);
        $('#shell-open').toggleClass('disabled', any === 0).attr('aria-disabled', any === 0)
            .attr('title', any ? shellT('Mit diesem Item in einer anderen Anwendung weiterarbeiten', 'Continue with this item in another application') : shellT('Keine passende Anwendung für das aktuelle Item', 'No matching application for the current item'));
        for(const app of apps) {
            if(single && app.assembly) {
                $('<span role="menuitem" aria-disabled="true" class="shell-menu-off"></span>').appendTo(elemMenu)
                    .text(shellName(app.title) + ' – ' + shellT('nur für Baugruppen', 'assemblies only'))
                    .attr('title', shellT('Dieses Item hat keine Stücklistenpositionen', 'This item has no BOM items'));
                continue;
            }
            $('<a role="menuitem"></a>').appendTo(elemMenu).text(app.title)
                .attr('href', app.route + '?wsId=' + split[4] + '&dmsId=' + split[6] + '&theme=' + theme);
        }
        if(!assetApps.length) return;
        $('<div class="shell-menu-group" role="presentation"></div>').appendTo(elemMenu).text(shellT('Über Produkt oder Asset', 'Via product or asset'));
        if(assets === null) { $('<div class="shell-menu-note"></div>').appendTo(elemMenu).text(shellT('Produkte und Assets werden gesucht …', 'Looking for products and assets …')); return; }
        for(const app of assetApps) {
            const contexts = [].concat(app.wsIds.includes(productWs) ? products : [], app.wsIds.includes(assetWs) ? assets : []);
            if(!contexts.length) {
                const onlyAsset = !app.wsIds.includes(productWs);
                $('<span role="menuitem" aria-disabled="true" class="shell-menu-off"></span>').appendTo(elemMenu)
                    .text(shellName(app.title) + ' – ' + (onlyAsset ? shellT('arbeitet an einem Asset', 'works on an asset') : shellT('arbeitet an einem Produkt oder Asset', 'works on a product or asset')))
                    .attr('title', onlyAsset ? shellT('Diese Erweiterung speichert ihre Daten am Asset; zu diesem Item gibt es noch keins.', 'This extension stores its data on the asset; there is none for this item yet.')
                                             : shellT('Diese Erweiterung speichert ihre Daten am Produkt oder Asset; keins verweist auf dieses Item.', 'This extension stores its data on the product or asset; none refers to this item.'));
                continue;
            }
            for(const c of contexts.slice(0, 3)) {
                const a = c.link.split('/');
                $('<a role="menuitem"></a>').appendTo(elemMenu).text(shellName(app.title) + ' · ' + c.title)
                    .attr('title', c.title).attr('href', app.route + '?wsId=' + a[4] + '&dmsId=' + a[6] + '&theme=' + theme);
            }
        }
        const create = (shell.start || []).find(function(action) { return action.toWsId === assetWs && action.wsIds.includes(Number(split[4])); });
        if(!assets.length && create && single) {
            $('<span role="menuitem" aria-disabled="true" class="shell-menu-off"></span>').appendTo(elemMenu)
                .text(shellT('Asset anlegen – nur für Baugruppen', 'Create asset – assemblies only'))
                .attr('title', shellT('Ein Asset aus einem Einzelteil ist nicht sinnvoll', 'An asset from a single part makes no sense'));
        } else if(!assets.length && create) {
            $('<a role="menuitem" href="#" class="shell-menu-action"></a>').appendTo(elemMenu).text(shellT('Asset aus diesem Item anlegen …', 'Create asset from this item …')).click(function(e) {
                e.preventDefault(); elemMenu.hide(); shellStart(create, shellContext);
            });
        }
    };

    render();
    if(needsBom) $.get('/plm/details', { link : current, useCache : true }).done(function(response) {
        const d = response && !response.error && response.data;
        bomCount = d && d.nestedBom ? Number(d.nestedBom.count) || 0 : null;   // unbekannt: nichts ausgrauen
        render();
    });
    if(candidates.some(function(app) { return app.tabs.length; })) {
        $.get('/plm/tabs', { wsId : split[4], useCache : true }, function(response) {
            tabsKnown = ((response && response.data) || []).map(function(tab) { return tab.workspaceTabName; });
            render();
        });
    }
    if(assetApps.length) {
        $.get('/shell/related', { link : current }).done(function(r) { assets = (r && r.assets) || []; products = (r && r.products) || []; render(); })
            .fail(function() { assets = []; products = []; render(); });
    }

    // "Erstellen …": Aktionen, deren Ausgangs-Workspace zum aktuellen Datensatz passt
    const elemStart = $('#shell-start-menu').empty().hide();
    const actions   = !shellContext ? [] : (shell.start || []).filter(function(action) { return action.wsIds.includes(Number(split[4])); });

    $('#shell-start').toggleClass('disabled', actions.length === 0).attr('aria-disabled', actions.length === 0)
        .attr('title', actions.length ? shellT('Aus diesem Datensatz etwas Neues erstellen und verknüpfen', 'Create something new from this record and link it') : shellT('Für den aktuellen Datensatz lässt sich nichts erstellen', 'Nothing to create for the current record'));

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
// Vorbefüllte Felder im Anlege-Dialog sichtbar machen (Rahmen, Hinweis) und "Vorschläge entfernen" anbieten.
// Der Dialog wird asynchron aufgebaut: warten, bis die Felder da sind (höchstens 15 s).
function shellMarkPrefilled(values) {
    const ids = values.map(function(v) { return v.fieldId; });
    const root = document.getElementById('shell-create');
    const mark = function() {
        const found = ids.map(function(id) { return $('#shell-create #field-' + id); }).filter(function(e) { return e.length; });
        if(!found.length) return false;
        for(const e of found) e.addClass('shell-prefilled').attr({ title : shellT('Von Harmonia vorgeschlagen – bitte prüfen', 'Suggested by Harmonia – please check') });
        const content = $('#shell-create-content');
        content.find('.shell-prefill-note').remove();
        const note = $('<div class="shell-prefill-note"></div>').prependTo(content)
            .text(shellT('Harmonia hat ' + found.length + ' Felder vorbefüllt (markiert). Bitte prüfen; angelegt wird erst mit „Anlegen“. ', 'Harmonia prefilled ' + found.length + ' fields (marked). Please check; nothing is created until you click Create. '));
        $('<button type="button" class="shell-link"></button>').text(shellT('Vorschläge entfernen', 'Remove suggestions')).appendTo(note).on('click', function() {
            for(const e of found) {
                e.find('input:not([type=checkbox]), textarea').val('').trigger('change');
                e.find('input[type=checkbox]').prop('checked', false).trigger('change');
                e.find('select').val('').trigger('change');
                e.removeClass('shell-prefilled');
            }
            note.remove();
        });
        return true;
    };
    if(mark()) return;
    const observer = new MutationObserver(function() { if(mark()) observer.disconnect(); });
    observer.observe(root, { childList : true, subtree : true });
    setTimeout(function() { observer.disconnect(); }, 15000);
}

// values (optional): Vorschläge von Harmonia [{ fieldId, value }] – nur vorbefüllt und markiert, gespeichert wird mit "Anlegen" (PLAN-vorbefuellen.md V1)
function shellStart(action, link, values) {
    // Freigabe (PLAN-freigabe.md B1): eigene Ansicht der Startseite statt Anlage-Dialog
    if(action.kind === 'release') {
        if(typeof homeReleaseOpen === 'function') return homeReleaseOpen([link]);
        const split = link.split('/');
        return void (document.location.href = '/home?wsId=' + split[4] + '&dmsId=' + split[6] + '&release=1&theme=' + theme);
    }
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
        createFieldValues       : values || [],
        afterCreation           : function(id, newLink) { $('#shell-create, #overlay').hide(); shellOpen(newLink); }
    });
    if(values && values.length) shellMarkPrefilled(values);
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
    shellCreateHints(action.toWsId);
}

// Vorausschau beim Anlegen (PLAN-freigabe.md B11): Felder, die spätere Workflow-Schritte brauchen; markiert, nicht verpflichtend
function shellCreateHints(wsId) {
    $('#shell-create-hints').remove();
    $.get('/shell/readiness/workspace', { wsId : wsId }).done(function(r) {
        const felder = (r && r.felder) || [];
        if(!felder.length && !(r && r.hinweis)) return;
        let tries = 0;
        const place = function() {
            const content = $('#shell-create-content');
            if(!content.length || !content.find('.field').length) { if(++tries < 30) setTimeout(place, 200); return; }
            const box = $('<div id="shell-create-hints" role="note"></div>').insertBefore(content);
            $('<b></b>').text(shellT('Später im Workflow nötig', 'Needed later in the workflow')).appendTo(box);
            if(r.hinweis) $('<div></div>').text(r.hinweis).appendTo(box);
            const list = $('<ul></ul>').appendTo(box);
            for(const f of felder) {
                $('<li></li>').appendTo(list).text(f.feld + ' – ' + shellT('für ', 'for ') + f.schritte.join(', ')).attr('title', f.gruende.join('\n'));
                content.find('[data-id="' + f.id + '"]').closest('.field').addClass('shell-later');
            }
        };
        place();
    });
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
