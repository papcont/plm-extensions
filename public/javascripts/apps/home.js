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
let homeBack      = [];     // zuvor geöffnete Items für "Zurück" (z. B. vom Teil zur Baugruppe)
let homeMulti     = [];     // Mehrfachauswahl (Strg/Umschalt-Klick in der Stückliste)
let homeMultiKey  = false;
let homeCtx       = { open : true, items : [], files : [] };   // Kontext für Harmonia: geöffnetes Item (abwählbar), Teile, Dateien   // ohne Viewer und Bilder stehen die Details in der Mitte, auch wenn der Schalter aus ist

const HOME_STORE       = 'shell:' + tenant + ':home:v1';
const HOME_DESTRUCTIVE = /cancel|abort|reject|delete|withdraw|storn|abbrech|ablehn/i;

$(document).ready(function() {

    insertMenu();

    const open = function(elem) { homeOpenItem(elem.attr('data-link')); };

    // Drei Listen untereinander wie im PLM Portal (Nutzer 25.11.2026). Aufgaben mit längerer Wartezeit: die Abfrage dauert bei vielen Aufgaben.
    insertRecentItems({ id : 'recents'  , headerLabel : shellT('Zuletzt angesehen', 'Recently viewed'), contentSize : 'xs', reload : true, onClickItem : open });
    insertBookmarks  ({ id : 'bookmarks', headerLabel : shellT('Lesezeichen', 'Bookmarks'), contentSize : 'xs', reload : true, onClickItem : open });
    insertMOW        ({ id : 'mow'      , headerLabel : shellT('Meine Aufgaben', 'My tasks'), contentSize : 'xs', layout : 'list', tileIcon : 'icon-problem', reload : true, timeout : 30000, onClickItem : open });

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
        const part = $(this).attr('data-part');
        if(homeEmbedding() && part !== 'agent') {   // eingebettet: Schalter bedienen die Erweiterung (shell.js SHELL_EMBED_PARTS)
            const app = homeEmbedApp(), parts = app ? app.shellEmbedParts() : {};
            if(parts[part]) app.shellEmbedSet(part, !app.shellEmbedState(part));
            else if(part === 'list') homeEmbedLists = !homeEmbedLists;   // App ohne eigene Liste: unsere Listen links
            else return;
            homeApplyParts(); return;
        }
        if(part === 'viewer' && homeExt) {
            homeExtViewer = !homeExtViewer;
            const w = homeExtWindow(); if(w) { w.document.documentElement.classList.toggle('shell-side-no-viewer', !homeExtViewer); if(typeof w.viewerResize === 'function') w.viewerResize(250); }
            homeApplyParts(); return;
        }
        if($(this).hasClass('hm-na')) return;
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
        if(show) insertWorkflowHistory(homeLink, { id : 'workflow-history', headerLabel : shellT('Verlauf', 'History'), contentSize : 'xs' });
    });

    $(document).on('keydown', function(e) { if(e.key === 'Escape') homeHideHistory(); });

    homeAgentEvents();

    $('#hm-sel-open').click(function() { if(homeSelection) homeOpenItem(homeSelection.link); });
    $('#hm-sel-clear').click(function() { $('#bom .bom-item').removeClass('selected hm-multi'); if(typeof viewerResetSelection === 'function') viewerResetSelection(); homeMulti = []; homeSetSelection(null); });
    $('#hm-sel-ask').click(function() {
        if(!homeSelection) return;
        if(!homeParts.agent) { homeParts.agent = true; homeApplyParts(); }
        for(const sel of homeMulti.length ? homeMulti : [homeSelection]) {
            if(sel.link !== homeLink && !homeCtx.items.some(function(i) { return i.link === sel.link; }) && homeCtx.items.length < 9) homeCtx.items.push(sel);
        }
        homeRenderContext();
        $('#hm-input').focus();
    });
    homeHoverPreview();
    // Strg/Umschalt beim Klick merken: das Framework reicht das Ereignis nicht an onClickItem weiter
    document.addEventListener('mousedown', function(e) { homeMultiKey = e.ctrlKey || e.metaKey || e.shiftKey; }, true);
    // Assistent nur, wenn das Modul gebucht und ein Key eingerichtet ist
    $.get('/agent/status').done(function(data) {
        if(data && data.enabled) { $('body').addClass('has-agent'); homeApplyParts(); }
    });

    homeApplyParts();

    if(!isBlank(urlParameters.link)) homeOpenItem(urlParameters.link);
    else homeBriefing();
    $('#hm-brief-reload').on('click', function() { homeBriefing(true); });
    // Sprachwechsel: Seite neu aufbauen, damit auch Panel-Titel und Listen die neue Sprache haben (Item bleibt über die URL)
    $(document).on('shell-lang', function() { document.location.reload(); });

});

// ---------- Leere Startseite: Briefing (Design-Review 26.11.2026) ----------
// "Seit dem letzten Besuch" = Zeitpunkt des vorigen Seitenaufrufs ohne Item (localStorage, je Browser); ohne Wert die letzten 7 Tage.
const HOME_VISIT = 'home-last-visit';
let homeBriefSince = null, homeBriefData = null;

function homeBriefing(refresh) {
    if(!homeBriefSince) {
        try { homeBriefSince = localStorage.getItem(HOME_VISIT); localStorage.setItem(HOME_VISIT, new Date().toISOString()); } catch(e) {}
    }
    const hour = new Date().getHours();
    $('#hm-brief-hello').text((hour < 11 ? shellT('Guten Morgen', 'Good morning') : hour < 18 ? shellT('Guten Tag', 'Hello') : shellT('Guten Abend', 'Good evening')) + (userAccount && userAccount.firstName ? ', ' + userAccount.firstName : ''));
    $('#hm-brief-since').text(homeBriefSince ? shellT('Seit deinem letzten Besuch am ', 'Since your last visit on ') + new Date(homeBriefSince).toLocaleString(shellT('de-DE', 'en-GB'), { dateStyle : 'medium', timeStyle : 'short' }) : shellT('Die letzten 7 Tage', 'The last 7 days'));
    $('#hm-brief-reload').prop('disabled', true).text(shellT('Wird geladen …', 'Loading …'));
    $('#hm-brief-facts').text('');
    $.get('/shell/briefing', { since : homeBriefSince || '' }).done(function(data) {
        homeBriefData = data;
        const a = data.aufgaben;
        const facts = $('#hm-brief-facts').empty();
        const fact = function(number, text, warn) { $('<span class="hm-fact"></span>').toggleClass('warn', !!warn).append($('<b></b>').text(number)).append(document.createTextNode(' ' + text)).appendTo(facts); };
        fact(a.neu, a.neu === 1 ? shellT('neue Aufgabe', 'new task') : shellT('neue Aufgaben', 'new tasks'), a.neu > 0);
        fact(a.gesamt, shellT('offene Aufgaben insgesamt', 'open tasks in total'));
        fact(data.geaendert.length, data.geaendert.length === 1 ? shellT('beobachtetes Item geändert', 'watched item changed') : shellT('beobachtete Items geändert', 'watched items changed'));
        if(a.wirdAktualisiert) $('<span class="hm-note"></span>').text(shellT('Aufgabenliste wird von Fusion Manage gerade aktualisiert.', 'Fusion Manage is updating the task list.')).appendTo(facts);
        if(data.nichtLesbar.length) $('<span class="hm-note"></span>').text(shellT('Nicht lesbar: ', 'Not readable: ') + data.nichtLesbar.join(', ')).appendTo(facts);

        const urgent = $('#hm-brief-urgent').empty();
        for(const t of a.dringend) {
            const due = t.faellig ? (Date.parse(t.faellig) < Date.now() ? shellT('überfällig seit ', 'overdue for ') + homeAgo(t.faellig) : shellT('fällig ', 'due ') + new Date(t.faellig).toLocaleDateString(shellT('de-DE', 'en-GB'))) : '';
            homeBriefRow(t, (t.eskaliert ? shellT('Eskaliert · ', 'Escalated · ') : '') + t.state + ' · ' + (due || (t.seit ? shellT('seit ', 'for ') + homeAgo(t.seit) : '')))
                .toggleClass('critical', t.meilenstein === 'CRITICAL' || t.eskaliert).appendTo(urgent);
        }
        if(!a.dringend.length) $('<li class="hm-note"></li>').text(shellT('Keine offenen Aufgaben.', 'No open tasks.')).appendTo(urgent);

        const changed = $('#hm-brief-changed').empty();
        for(const c of data.geaendert.slice(0, 6)) homeBriefRow(c, (c.von || shellT('Jemand', 'Someone')) + ' · ' + homeAgo(c.am)).appendTo(changed);
        if(!data.geaendert.length) $('<li class="hm-note"></li>').text(shellT('Keine Änderungen anderer an deinen ' + data.beobachtet + ' Lesezeichen und zuletzt angesehenen Items.', 'No changes by others to your ' + data.beobachtet + ' bookmarked and recently viewed items.')).appendTo(changed);

        const recent = $('#hm-brief-recent').empty();
        for(const r of data.zuletzt) {
            const tile = $('<button type="button" class="hm-tile"></button>').attr({ 'data-link' : r.link, title : r.title }).appendTo(recent)
                .on('click', function() { homeOpenItem(r.link); });
            // ohne Bild ein neutrales Bauteil-Symbol (Initialen aus Nummern wie "00" sagten nichts)
            const pic = $('<span class="hm-tile-pic"></span>').html('<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>').appendTo(tile);
            $('<span class="hm-tile-title"></span>').text(r.title).appendTo(tile);
            $('<span class="hm-tile-ws"></span>').text(r.workspace).appendTo(tile);
            homeItemImage(r.link).then(function(url) { if(url) pic.empty().append($('<img alt="">').attr('src', url)); });
        }
        if(!data.zuletzt.length) $('<p class="hm-note"></p>').text(shellT('Noch keine Items angesehen.', 'No items viewed yet.')).appendTo(recent);
    }).fail(function(xhr) {
        $('#hm-brief-facts').text((xhr.responseJSON && xhr.responseJSON.error) || shellT('Briefing nicht verfügbar', 'Briefing not available'));
    }).always(function() { $('#hm-brief-reload').prop('disabled', false).text(shellT('Aktualisieren', 'Refresh')); });
}

function homeBriefRow(entry, meta) {
    const li = $('<li></li>');
    $('<button type="button" class="hm-link"></button>').text(entry.title).attr('title', entry.workspace).appendTo(li).on('click', function() { homeOpenItem(entry.link); });
    $('<span class="hm-note"></span>').text(meta).appendTo(li);
    return li;
}

function homeAgo(iso) {
    const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if(!Number.isFinite(minutes)) return '';
    if(minutes < 60) return minutes <= 1 ? shellT('gerade eben', 'just now') : minutes + ' min';
    if(minutes < 1440) return Math.round(minutes / 60) + shellT(' Std.', ' h');
    return Math.round(minutes / 1440) + shellT(' Tagen', ' days');
}

// Kurze KI-Zusammenfassung nur auf Knopfdruck: Harmonia bekommt die Fakten aus dem Briefing als Frage
$(function() {
    $('#hm-brief-agent').on('click', function() {
        if(!homeBriefData) return;
        const d = homeBriefData, a = d.aufgaben;
        if(!homeParts.agent) { homeParts.agent = true; homeApplyParts(); }
        const lines = ['Gib mir ein kurzes Briefing (höchstens 6 Sätze): Was ist seit meinem letzten Besuch passiert und womit sollte ich anfangen? Nenne Items als Link.',
            'Seit: ' + d.seit, 'Offene Aufgaben: ' + a.gesamt + ', davon neu: ' + a.neu,
            'Dringend: ' + a.dringend.map(function(t) { return t.title + ' (' + t.link + ', ' + t.state + ', seit ' + t.seit + (t.eskaliert ? ', eskaliert' : '') + ')'; }).join('; '),
            'Von anderen geändert: ' + (d.geaendert.map(function(c) { return c.title + ' (' + c.link + ', ' + c.von + ', ' + c.am + ')'; }).join('; ') || 'nichts')];
        homeAsk(lines.join('\n'));
    });
});

// Zurück: Button im Kopf und Zurück-Taste des Browsers nutzen denselben Verlauf
$(function() {
    $('#hm-back').on('click', function() { if(homeBack.length) window.history.back(); });
    window.addEventListener('popstate', function(e) {
        const link = e.state && e.state.link;
        if(!link) { homeShowStart('history'); return; }
        if(homeBack.length && homeBack[homeBack.length - 1].link === link) homeBack.pop();
        homeOpenItem(link, 'history');
    });
});

function homeRenderBack() {
    const prev = homeBack[homeBack.length - 1];
    $('#hm-back').toggleClass('hidden', !prev).text(prev ? '← ' + prev.title : '').attr('title', prev ? 'Zurück zu ' + prev.title : '');
}

// Die Shell-Suche öffnet Treffer hier statt neu zu laden
function shellOpenItem(link) { homeCloseEmbed(); homeOpenItem(link); }

// Zur leeren Startseite (Titel "Startseite" in der Kopfleiste, Zurück im Browser)
function homeShowStart(via) {
    homeExtClose();
    homeCloseEmbed();
    homeLink = ''; homeBack = []; homeRenderBack();
    $('#hm-item').addClass('hidden'); $('#hm-empty').removeClass('hidden');
    if(via !== 'history') window.history.pushState({ start : true }, '', '/home?theme=' + theme);
    shellSetContext('');
    homeBriefing();
    homeAsksUpdate();
    homeBalanceChips();
}

// ---------- Erweiterungen eingebettet (Design-Review 26.11.2026) ----------
// Kacheln aus dem Startmenü (nur freigeschaltete Apps, ohne die Startseite selbst), gruppiert wie im Menü
let homeIsAdmin = null;   // null = noch nicht geprüft
function homeRenderApps() {
    const box = $('#hm-brief-apps').empty();
    const groups = [];
    const walk = function(node, group) {
        if(Array.isArray(node)) return node.forEach(function(n) { walk(n, group); });
        if(!node || typeof node !== 'object') return;
        const url = node.url || node.link;
        if(url && node.title && !/^\/home\b/.test(url)) {
            let g = groups.find(function(x) { return x.title === group; });
            if(!g) groups.push(g = { title : group, apps : [] });
            g.apps.push({ title : node.title, url : url, icon : node.icon || 'icon-tiles', subtitle : node.subtitle || '' });
        }
        for(const key of Object.keys(node)) if(typeof node[key] === 'object') walk(node[key], node.label || node.title || group);
    };
    walk(typeof menu !== 'undefined' ? menu : [], '');

    // Apps, die direkt mit einem Item arbeiten, stehen unter "Weiterarbeiten in …" und fehlen hier (Nutzer 26.11.2026)
    const itemWs   = Number((common.workspaceIds || {}).items);
    const itemApps = (shell.apps || []).filter(function(a) { return a.wsIds.includes(itemWs); }).map(function(a) { return a.route; });
    for(const g of groups) g.apps = g.apps.filter(function(app) { return !itemApps.includes(app.url.split('?')[0]); });
    // Administrations-Gruppen nur für Administratoren (Gruppe "Administration [SYSTEM]" wie validateSystemAdminAccess)
    const isAdminGroup = function(g) { return /admin/i.test(g.title); };
    const visible = groups.filter(function(g) { return g.apps.length && (!isAdminGroup(g) || homeIsAdmin === true); });
    if(homeIsAdmin === null && groups.some(isAdminGroup)) {
        homeIsAdmin = false;
        $.get('/plm/groups-assigned').done(function(r) {
            homeIsAdmin = !!(r && Array.isArray(r.data) && r.data.some(function(g) { return g.shortName === 'Administration [SYSTEM]'; }));
            if(homeIsAdmin) homeRenderApps();
        });
    }

    // Akkordeon: nur eine Gruppe offen wie bei den Listen links, gemerkt im Browser
    let open = null; try { open = localStorage.getItem('home-apps-open'); } catch(e) {}
    // nie gewählt -> erste Gruppe offen; '' = bewusst alle zu; gemerkte Gruppe nicht (mehr) sichtbar -> erste
    if(open === null || (open !== '' && !visible.some(function(g) { return g.title === open; }))) open = visible.length ? visible[0].title : null;
    for(const g of visible) {
        const isOpen = g.title === open;
        const head = $('<button type="button" class="hm-apps-group"></button>').attr('aria-expanded', String(isOpen)).appendTo(box)
            .append($('<span class="hm-apps-chev" aria-hidden="true"></span>').text(isOpen ? '▾' : '▸'))
            .append($('<span></span>').text(g.title || shellT('Erweiterungen', 'Extensions')))
            .append($('<span class="hm-apps-count"></span>').text(g.apps.length))
            .on('click', function() { try { localStorage.setItem('home-apps-open', isOpen ? '' : g.title); } catch(e) {} homeRenderApps(); });
        if(!isOpen) continue;
        const row = $('<div class="hm-carousel hm-apps"></div>').appendTo(box);
        for(const app of g.apps) {
            const tile = $('<button type="button" class="hm-tile hm-app-tile"></button>').attr('title', app.subtitle ? app.title + ' – ' + $('<div>').html(app.subtitle).text() : app.title).appendTo(row)
                .on('click', function() { homeEmbed(app.url, app.title); });
            $('<span class="hm-tile-pic"></span>').append($('<span class="icon"></span>').addClass(app.icon)).appendTo(tile);
            $('<span class="hm-tile-title"></span>').text(app.title).appendTo(tile);
            if(app.subtitle) $('<span class="hm-tile-ws"></span>').text($('<div>').html(app.subtitle).text()).appendTo(tile);
        }
    }
    if(!visible.length) $('<p class="hm-note"></p>').text(shellT('Keine Erweiterungen freigeschaltet.', 'No extensions enabled.')).appendTo(box);
    homeBalanceChips();
}

// Gruppen-Chips nie ungleich umbrechen: passen sie in eine Zeile, eine Zeile; sonst gleich viele je Zeile in gleich breiten Spalten
function homeBalanceChips() {
    const box = $('#hm-brief-apps'), chips = box.children('.hm-apps-group');
    if(!chips.length || !box.is(':visible')) return;
    box.removeClass('hm-chips-grid').css('--chip-cols', '');
    let sum = 0;
    chips.each(function() { sum += this.getBoundingClientRect().width + 6; });
    const avail = box[0].clientWidth - 4;
    if(sum <= avail) return;
    const rows = Math.ceil(sum / avail), cols = Math.ceil(chips.length / rows);
    box.addClass('hm-chips-grid').css('--chip-cols', cols);
}
let homeChipsTimer = null;
$(window).on('resize', function() { clearTimeout(homeChipsTimer); homeChipsTimer = setTimeout(homeBalanceChips, 150); });

let homeEmbedFrom = null;   // 'item' oder 'start': wohin "Zurück" führt
let homeEmbedLists = false; // Listen links beim Einbetten zeigen? Standard aus, damit die Erweiterung Platz hat (bei 1536 px sonst nur ~900 px)
function homeEmbedding() { return !$('#hm-embed').hasClass('hidden'); }
// Eingebettete Erweiterung, deren Bereiche die Schalter oben bedienen (shell.js), sonst null
function homeEmbedApp() {
    if(!homeEmbedding()) return null;
    try { const w = document.getElementById('hm-embed-frame').contentWindow; return typeof w.shellEmbedParts === 'function' ? w : null; } catch(e) { return null; }
}
// ---------- Erweiterung als Spalte (Pilot Service-Portal, 26.11.2026) ----------
// Allgemeines (Stückliste, Details) zeigt die Startseite; die Erweiterung nur ihren Viewer (mit ihren Viewer-Funktionen)
// und ihre eigenen Bereiche. Unser Viewer pausiert solange, damit das Modell nicht doppelt lädt. Ganz: "In neuem Tab öffnen".
const HOME_EXT_SIDE = { '/service' : true };   // Routen mit Spaltenansicht; CSS je App in shell.css (html.shell-embed-side)
let homeExt = null;                            // { route } der offenen Erweiterungsspalte
let homeExtViewer = true;                      // Viewer der Erweiterung zeigen (Schalter "Viewer")
function homeExtWindow() { try { const w = document.getElementById('hm-ext-frame').contentWindow; return w && w.$ ? w : null; } catch(e) { return null; } }
function homeExtOpen(url, title) {
    const sep = url.indexOf('?') < 0 ? '?' : '&';
    homeExt = { route : url.split('?')[0] };
    $('#hm-ext-title').text(title);
    $('#hm-ext-tab').attr('href', url + sep + 'theme=' + theme);
    $('#hm-ext-frame').attr('src', url + sep + 'theme=' + theme + '&embed=side');
    $('#hm-ext-cell').removeClass('hm-unused');
    $('#shell-open-menu').hide();
    homeApplyParts();
}
function homeExtClose() {
    if(!homeExt) return;
    homeExt = null;
    $('#hm-ext-frame').attr('src', 'about:blank');
    $('#hm-ext-cell').addClass('hm-unused');
    homeApplyParts();
}
// Auswahl in unserer Stückliste an die Erweiterung geben: dieselbe Zeile in ihrer (ausgeblendeten) Stückliste anklicken,
// dann läuft ihre eigene Logik (Ersatzteile filtern, Modell im Viewer markieren)
function homeExtSelect(link) {
    const w = homeExt ? homeExtWindow() : null;
    if(!w) return;
    try {
        const selected = w.$('.bom-item.selected').first();
        if(link && selected.attr('data-link') === link) return;
        const row = link ? w.$('.bom-item').filter(function() { return this.getAttribute('data-link') === link; }).first() : w.$();
        if(row.length) row.click(); else if(selected.length) selected.click();   // nicht gefunden oder abgewählt: Auswahl dort aufheben
    } catch(e) {}
}
$(function() {
    $('#hm-ext-close').on('click', homeExtClose);
    $('#hm-ext-frame').on('load', function() { const w = homeExtWindow(); if(w) w.document.documentElement.classList.toggle('shell-side-no-viewer', !homeExtViewer); });
});

function homeEmbed(url, title) {
    if(HOME_EXT_SIDE[url.split('?')[0]] && homeLink && !$('#hm-item').hasClass('hidden')) return homeExtOpen(url, title);
    const full = url + (url.indexOf('?') < 0 ? '?' : '&') + 'theme=' + theme + '&embed=1';
    homeEmbedFrom = $('#hm-item').hasClass('hidden') ? 'start' : 'item';
    $('#hm-empty, #hm-item').addClass('hidden');
    $('#hm-embed').removeClass('hidden');
    $('#hm-embed-title').text(title);
    $('#hm-embed-tab').attr('href', url + (url.indexOf('?') < 0 ? '?' : '&') + 'theme=' + theme);
    $('#hm-embed-frame').attr('src', full);
    $('#shell-open-menu').hide();
    homeEmbedLists = false;
    homeApplyParts();
    homeAsksUpdate();
    homeRenderContext();
}

// Was in der eingebetteten App zu sehen ist, als kurze Textfassung für Harmonia (nur sichtbare Elemente, gekürzt).
// Die App gehört zur selben Herkunft; Eingabewerte gehen nicht mit, nur Beschriftungen.
function homeEmbedSnapshot() {
    if($('#hm-embed').hasClass('hidden')) return undefined;
    const frame = document.getElementById('hm-embed-frame');
    const src = frame.getAttribute('src') || '';
    const out = { title : $('#hm-embed-title').text().slice(0, 120), route : src.split('?')[0].slice(0, 80), query : (src.split('?')[1] || '').replace(/(^|&)(theme|embed)=[^&]*/g, '').replace(/^&/, '').slice(0, 200), text : '' };
    try {
        const d = frame.contentDocument, w = d.defaultView, lines = [], seen = new Set();
        const vis = function(e) { const s = w.getComputedStyle(e); return e.offsetParent !== null && s.visibility !== 'hidden' && s.display !== 'none'; };
        const add = function(prefix, text) { text = String(text || '').replace(/\s+/g, ' ').trim(); if(!text || text.length > 160 || seen.has(prefix + text)) return; seen.add(prefix + text); lines.push(prefix + text); };
        d.querySelectorAll('h1, h2, h3, .panel-title-main, .tab, [role=tab], .panel-header .panel-title').forEach(function(e) { if(vis(e)) add('Überschrift: ', e.textContent); });
        d.querySelectorAll('button, .button, a[href], [role=button]').forEach(function(e) { if(vis(e)) add(e.classList.contains('disabled') || e.disabled ? 'Knopf (aus): ' : 'Knopf: ', e.textContent || e.title || e.getAttribute('aria-label')); });
        d.querySelectorAll('label, .field-label, input[placeholder], select').forEach(function(e) { if(vis(e)) add('Feld: ', e.tagName === 'INPUT' ? e.placeholder : e.tagName === 'SELECT' ? (e.title || e.name || 'Auswahl') : e.textContent); });
        d.querySelectorAll('.selected, [aria-selected=true]').forEach(function(e) { if(vis(e)) add('Ausgewählt: ', e.textContent); });
        d.querySelectorAll('select').forEach(function(e) { if(vis(e) && e.selectedIndex >= 0 && e.options[e.selectedIndex]) add('Auswahl: ', (e.id || e.name || 'Auswahl') + ' = ' + e.options[e.selectedIndex].text); });
        d.querySelectorAll('#message, .message, .no-data-text, .error').forEach(function(e) { if(vis(e)) add('Meldung: ', e.textContent); });
        d.querySelectorAll('th').forEach(function(e) { if(vis(e)) add('Spalte: ', e.textContent); });
        // Offene Formularfelder (Framework: .field-value.field-editable[data-id]) für propose_form_fill; Werte gehen nicht mit, nur leer/gefüllt
        d.querySelectorAll('.field-value.field-editable[data-id]').forEach(function(e) {
            if(!vis(e) || lines.length > 400) return;
            const f = homeFormFieldInfo(e);
            add('Formularfeld: ', f.id + ' | ' + f.label + ' | ' + f.kind + (f.required ? ' | Pflicht' : '') + (f.empty ? ' | leer' : ' | gefüllt'));
        });
        const form = lines.filter(function(l) { return l.indexOf('Formularfeld: ') === 0; });   // offenes Formular zuerst, damit es nicht abgeschnitten wird
        out.text = form.concat(lines.filter(function(l) { return l.indexOf('Formularfeld: ') !== 0; })).join('\n').slice(0, 6000);
    } catch(e) { out.text = ''; }
    return out;
}

// Text so, wie er auf dem Bildschirm steht (Wortliste shell-de.js bei deutscher Oberfläche)
function homeDe(text) { return shellLang() === 'de' && typeof SHELL_DE !== 'undefined' && SHELL_DE[text] ? SHELL_DE[text] : text; }

// Startseite als kurze Textfassung für Harmonia: Briefing (dringend, geändert) und die freigeschalteten Erweiterungen
function homeStartSnapshot() {
    if($('#hm-empty').hasClass('hidden') || !$('#hm-embed').hasClass('hidden')) return undefined;
    const lines = [], clean = function(t) { return String(t || '').replace(/\s+/g, ' ').trim(); };
    const facts = clean($('#hm-brief-facts').text()); if(facts) lines.push('Überblick: ' + facts);
    const list = function(sel, head) {
        const rows = $(sel).children('li').map(function() { const l = $(this).find('[data-link]').addBack('[data-link]').attr('data-link'); return '- ' + clean($(this).text()) + (l ? ' (' + l + ')' : ''); }).get();
        if(rows.length) lines.push(head + ':', ...rows.slice(0, 15));
    };
    list('#hm-brief-urgent', 'Dringend');
    list('#hm-brief-changed', 'Geändert seit dem letzten Besuch');
    const apps = [], walk = function(node, group) {
        if(Array.isArray(node)) return node.forEach(function(n) { walk(n, group); });
        if(!node || typeof node !== 'object') return;
        if((node.url || node.link) && node.title) apps.push('- ' + homeDe(node.title) + (node.subtitle ? ': ' + homeDe(clean($('<div>').html(node.subtitle).text())) : '') + (group ? ' [' + homeDe(group) + ']' : ''));
        for(const key of Object.keys(node)) if(typeof node[key] === 'object') walk(node[key], node.label || node.title || group);
    };
    walk(typeof menu !== 'undefined' ? menu : [], '');
    if(apps.length) lines.push('Erweiterungen (über die Kacheln auf der Startseite eingebettet zu öffnen):', ...apps.slice(0, 60));
    return lines.join('\n').slice(0, 6000) || undefined;
}

// Vorschläge im Harmonia-Bereich je Ort: Startseite (Aufgaben), geöffnetes Item, eingebettete Erweiterung
const HOME_ASKS = {
    start : { hint : ['Fragen Sie zu Ihrer Arbeit, zum Beispiel:', 'Ask about your work, for example:'],
              asks : [['Was steht heute für mich an?', 'What is on my plate today?'], ['Welche meiner Aufgaben sind dringend?', 'Which of my tasks are urgent?'],
                      ['Welche Erweiterung hilft mir wobei?', 'Which extension helps me with what?'], ['Richte mir eine passende Startseite ein.', 'Set up a suitable start page for me.']] },
    item  : { hint : ['Fragen Sie zum geöffneten Item, zum Beispiel:', 'Ask about the open item, for example:'],
              asks : [['Was fehlt an diesem Item?', 'What is missing on this item?'], ['Was ist betroffen, wenn ich dieses Teil ändere?', 'What is affected if I change this part?'],
                      ['Fasse das Item kurz zusammen.', 'Summarize the item briefly.']] },
    embed : { hint : ['Fragen Sie zur geöffneten Erweiterung, zum Beispiel:', 'Ask about the open extension, for example:'],
              asks : [['Was kann ich hier tun?', 'What can I do here?'], ['Wie gehe ich Schritt für Schritt vor?', 'How do I proceed step by step?'],
                      ['Erkläre, was ich gerade sehe.', 'Explain what I am looking at.']] }
};
// Frühere KI-Funktionen der Erweiterungen (Knöpfe, feste Fragen, Chat-Vorschläge) laufen jetzt über Harmonia (26.11.2026)
const HOME_ASKS_ROUTE = {
    '/condition-monitoring' : [['Asset-Zustand erklären', 'Explain the asset condition'], ['Techniker-Briefing erstellen', 'Create a technician briefing'],
                               ['Warum gab es das letzte Condition Event?', 'Why was there the last condition event?'], ['Wie verlässlich ist die Baseline?', 'How reliable is the baseline?'],
                               ['Was fehlt für eine Diagnose?', 'What is missing for a diagnosis?']],
    '/intelligent-sourcing' : [['Warum empfiehlst du diese Option?', 'Why do you recommend this option?'], ['Warum ist der günstigste Lieferant nicht empfohlen?', 'Why is the cheapest supplier not recommended?'],
                               ['Welche Daten fehlen für eine belastbare Empfehlung?', 'Which data is missing for a reliable recommendation?'], ['Gibt es ähnliche Teile?', 'Are there similar parts?'],
                               ['Welche Lieferanten haben vergleichbare Teile gefertigt?', 'Which suppliers made comparable parts?'], ['Ist die Alternative technisch zulässig?', 'Is the alternative technically permissible?'],
                               ['Was sollte eine Anfrage klären?', 'What should a request for quotation clarify?']],
    '/forma-issues'         : [['Was ist bei diesem Issue zu tun?', 'What needs to be done for this issue?'], ['Lage über alle offenen Forma-Issues', 'Situation across all open Forma issues'],
                               ['Welche Issues sind überfällig oder kritisch?', 'Which issues are overdue or critical?'], ['Welche Angaben fehlen am häufigsten?', 'Which information is missing most often?']]
};
function homeAsksUpdate() {
    const route = String($('#hm-embed-frame').attr('src') || '').split('?')[0];
    const where = !$('#hm-embed').hasClass('hidden') ? (HOME_ASKS_ROUTE[route] ? 'embed:' + route : 'embed') : (homeLink && !$('#hm-item').hasClass('hidden')) ? 'item' : 'start';
    const box = $('#hm-log .hm-asks').first();
    if(!box.length || box.attr('data-where') === where) return;
    const set = where.indexOf('embed:') === 0 ? { hint : HOME_ASKS.embed.hint, asks : HOME_ASKS_ROUTE[route] } : HOME_ASKS[where];
    $('#hm-log .hm-hint').first().removeAttr('data-en data-de').text(shellT(set.hint[0], set.hint[1]));
    box.empty().attr('data-where', where);
    for(const q of set.asks) $('<button type="button" class="hm-ask"></button>').text(shellT(q[0], q[1])).appendTo(box);
}

function homeCloseEmbed() {
    if($('#hm-embed').hasClass('hidden')) return;
    $('#hm-embed').addClass('hidden');
    $('#hm-embed-frame').attr('src', 'about:blank');
    if(homeEmbedFrom === 'item' && homeLink) $('#hm-item').removeClass('hidden'); else $('#hm-empty').removeClass('hidden');
    homeApplyParts();
    homeAsksUpdate();
    homeRenderContext();
}

$(function() {
    homeRenderApps();
    $('#hm-embed-frame').on('load', homeRenderContext);
    homeAsksUpdate();
    $('#hm-embed-back').on('click', homeCloseEmbed);
    // "Weiterarbeiten in …" öffnet auf der Startseite eingebettet; Strg/Mittelklick bleibt ein neuer Tab
    $(document).on('click', '#shell-open-menu a[href]', function(e) {
        if(e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1 || $(this).attr('href') === '#') return;
        e.preventDefault();
        homeEmbed($(this).attr('href').replace(/[?&]theme=[^&]*/, '').replace(/\?$/, ''), $(this).text());
    });
});

function homeHideHistory() {
    $('#hm-history').addClass('hidden');
    $('#hm-history-toggle').attr('aria-expanded', 'false');
}

function homeApplyParts() {

    $('.hm-toggle').each(function() {
        const part = $(this).attr('data-part');
        let on, na = false;
        if(homeEmbedding() && part !== 'agent') {   // Zustand der eingebetteten Erweiterung; Bereiche, die sie nicht hat, ausgegraut
            const app = homeEmbedApp(), parts = app ? app.shellEmbedParts() : {};
            if(parts[part]) on = !!app.shellEmbedState(part);
            else if(part === 'list') on = homeEmbedLists;
            else { on = false; na = true; }
        } else if(part === 'viewer' && homeExt) on = homeExtViewer;   // Viewer der Erweiterungsspalte
        else on = homeParts[part] && !$(this).hasClass('hm-na');
        $(this).toggleClass('hm-embed-na', na).attr('aria-disabled', na || $(this).hasClass('hm-na') ? 'true' : null).toggleClass('toggle-on', on).toggleClass('toggle-off', !on).attr('aria-pressed', String(on));
    });

    $('#hm-main').toggleClass('no-list', homeEmbedding() ? !homeEmbedLists : !homeParts.list).toggleClass('with-agent', homeParts.agent && $('body').hasClass('has-agent'));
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
        let on     = (homeParts[part] || (part === 'details' && homeDetailsFallback)) && !$(this).hasClass('hm-unused');   // nicht 'hidden': das setzt der Viewer beim Laden selbst
        if(part === 'ext') on = !!homeExt;
        else if(part === 'viewer' && homeExt) on = false;   // Erweiterungsspalte bringt ihren eigenen Viewer mit
        $(this).toggleClass('off', !on);
        if(on) columns.push(part === 'ext' ? 'minmax(0, 2.2fr)' : $(this).attr('id') === 'hm-viewer-cell' ? 'minmax(0, 1.4fr)' : 'minmax(0, 1fr)');
    });
    $('#hm-cols').css('grid-template-columns', columns.join(' ')).toggleClass('off', columns.length === 0);

    if(typeof viewerResize === 'function') viewerResize(250);

}


// ---------- Item ----------

function homeOpenItem(link, via) {
    homeExtClose();

    if(isBlank(link) || link === homeLink) return;

    const previous = homeLink;
    if(previous && via !== 'history') {
        homeBack.push({ link : previous, title : $('#hm-title').text() || previous });
        if(homeBack.length > 30) homeBack.shift();
    }
    homeLink = link;

    const split     = link.split('/');
    const itemWsId  = split[4];
    const itemDmsId = split[6];
    const geometryRole = (config.viewerRoles || []).some(function(role) { return String(common.workspaceIds[role]) === itemWsId; });

    const url = '/home?wsId=' + itemWsId + '&dmsId=' + itemDmsId + '&theme=' + theme;
    if(previous && via !== 'history') window.history.pushState({ link }, '', url);
    else window.history.replaceState({ link }, '', url);
    homeRenderBack();
    shellSetContext(link);

    $('#hm-empty').addClass('hidden');
    $('#hm-item').removeClass('hidden');
    homeAsksUpdate();
    $('#hm-title').text('…');
    $('#hm-workspace, #hm-status, #hm-todo-hint').text('');
    $('#hm-status').addClass('hidden');
    $('#hm-confirm').addClass('hidden').empty();
    $('#hm-ready, #hm-ready-list').remove(); homeReadiness = null;   // Vorausschau gehört zum vorigen Item
    $('#hm-history-toggle').addClass('hidden');
    $('#hm-bookmark').prop('disabled', true);
    $.get('/plm/bookmarks', { timestamp : Date.now() }, function(response) {
        if(homeLink !== link) return;
        const list = (response && response.data && response.data.bookmarks) || [];
        homeSetBookmark(list.some(function(entry) { return entry.item && entry.item.link === link; }));
    });
    $('#hm-map').empty();
    homeHideHistory();
    homeMulti = [];
    homeSetSelection(null);
    homeCtx.items = []; homeCtx.open = true;   // Teile gehören zum vorigen Item, Dateien bleiben
    homeRenderContext();

    $('#hm-open-fm').attr('href', 'https://' + tenant + '.autodeskplm360.net/plm/workspaces/' + itemWsId
        + '/items/itemDetails?view=full&tab=details&mode=view&itemId=urn%60adsk,plm%60tenant,workspace,item%60' + tenant.toUpperCase() + ',' + itemWsId + ',' + itemDmsId);

    // Frisches <select> je Item: späte Antworten zum vorigen Item landen im alten Element
    const oldActions = $('#hm-workflow-actions');
    oldActions.replaceWith(oldActions.clone(false).empty().removeAttr('data-link').hide());

    $('#hm-viewer-cell, #images, #bom, #managed-items, #attachments').addClass('hm-unused');
    homeApplyParts();

    homeInsertDetails(link);

    const failed = function() { if(homeLink === link) { $('#hm-title').text('Dieses Item konnte nicht geladen werden.'); homeRenderContext(); } };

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
        homeRenderContext();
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
        if(middle === 'images') insertImages(link, { id : 'images', headerLabel : shellT('Bilder', 'Images'), contentSize : 'xl', editable : false });
        // Nur Benennung (enthält die Nummer) und Menge: passt in die schmale Spalte, auch bei Workspaces ohne Sicht "Tree Navigator" (Design-Review 26.11.2026)
        if(right === 'bom') insertBOM(link, { id : 'bom', headerLabel : shellT('Stückliste', 'BOM'), contentSize : 'xs', bomViewName : config.bomViewName || 'Tree Navigator', search : true, toggles : true, openInPLM : false,
            fieldsIn : config.bomFieldsIn || ['QUANTITY', 'Quantity'], hideDescriptorRev : true,
            viewerSelection : (middle === 'viewer'), onClickItem : homeOnBomItem });
        if(right === 'managed-items') insertManagedItems(link, { id : 'managed-items', headerLabel : shellT('Betroffene Items', 'Affected items'), contentSize : 'xs', editable : false, onClickItem : open });
        if(right === 'attachments') insertAttachments(link, { id : 'attachments', headerLabel : shellT('Dateien', 'Files'), contentSize : 'xs', editable : false });

        homeInsertMap(link, item, tabs, right);

        // Workflow nur bei Workspaces mit Workflow: sonst liefert /plm/transitions kein Array
        $('#hm-history-toggle').toggleClass('hidden', !has('WORKFLOW_ACTIONS'));
        if(!has('WORKFLOW_ACTIONS')) { $('#hm-todo-hint').text(shellT('Kein Workflow. Änderungen laufen über Change-Prozesse.', 'No workflow. Changes go through change processes.')); return; }
        const params = { id : 'hm-workflow-actions', label : 'Status ändern …', hideIfEmpty : true, onComplete : function() {
            homeLink = ''; homeOpenItem(link);
        }};
        insertWorkflowActions(link, params);
        // Das Framework führt den Übergang sofort beim Auswählen aus. Hier: erst Rückfrage in der Leiste.
        $('#hm-workflow-actions').off('change').on('change', function() { homeConfirmTransition($(this), params); });
        homeLoadReadiness(link);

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
        $('#myproc-title-main').text(shellT('Meine Vorgänge', 'My processes') + (rows.length ? ' · ' + rows.length : ''));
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
    const sel = { link : elem.attr('data-link'), title : String(elem.attr('data-title') || elem.attr('data-part-number') || '').replace(/\s*\[REV:[^\]]*\]$/, '') };
    if(homeMultiKey && sel.link) {
        if(homeSelection && !homeMulti.length) homeMulti.push(homeSelection);
        const i = homeMulti.findIndex(function(s) { return s.link === sel.link; });
        if(i >= 0) homeMulti.splice(i, 1); else homeMulti.push(sel);
        $('#bom .bom-item').each(function() { const row = $(this); row.toggleClass('hm-multi', homeMulti.some(function(s) { return s.link === row.attr('data-link'); })); });
        homeSetSelection(homeMulti[homeMulti.length - 1] || null);
        return;
    }
    homeMulti = [];
    $('#bom .bom-item').removeClass('hm-multi');
    if(elem.hasClass('selected')) homeSetSelection(sel);
    else homeSetSelection(null);
}

// Klick im Modell: passende Zeile der Stückliste markieren und einblenden (Hook des Frameworks)
function onViewerSelectionChangedDone(viewerInstance, partNumbers) {
    homeMulti = [];
    $('#bom .bom-item').removeClass('hm-multi');
    if(!partNumbers || !partNumbers.length) { $('#bom .bom-item').removeClass('selected'); homeSetSelection(null); return; }
    const result = bomDisplayItemByPartNumber(partNumbers[0], true, true);
    const elem   = result && result.elements[0];
    if(elem) homeSetSelection({ link : elem.attr('data-link'), title : elem.attr('data-title') || partNumbers[0] });
    else homeSetSelection(null);
}

function homeSetSelection(selection) {
    homeSelection = (selection && selection.link) ? { link : selection.link, title : String(selection.title || '').replace(/\s*\[REV:[^\]]*\]$/, '') } : null;
    $('#hm-selection').toggleClass('hidden', !homeSelection);
    homeExtSelect(homeSelection ? homeSelection.link : null);
    if(!homeSelection) return;
    const label = homeMulti.length > 1 ? homeMulti.length + shellT(' Teile', ' parts') : homeSelection.title;
    $('#hm-sel-title').text(label).attr('title', homeMulti.length > 1 ? homeMulti.map(function(s) { return s.title; }).join('\n') : homeSelection.title);
    // "Problem Report …" aus "Erstellen …" der Shell, falls für den Workspace des Teils vorhanden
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

// Item, um das es gerade geht: eingebettet das der Erweiterung (ihr Shell-Kontext, sonst wsId/dmsId ihrer Adresse), sonst das geöffnete.
// Vorher blieb das Item der Startseite im Kontext, obwohl die Erweiterung ein anderes zeigte (26.11.2026).
function homeCurrentLink() {
    if(!homeEmbedding()) return homeLink;
    try {
        const w = document.getElementById('hm-embed-frame').contentWindow;
        const ctx = w.eval('typeof shellContext === "string" ? shellContext : ""');
        if(/^\/api\/v3\/workspaces\/\d+\/items\/\d+$/.test(ctx)) return ctx;
        const q = new URLSearchParams(w.location.search);
        if(/^\d+$/.test(q.get('wsId') || '') && /^\d+$/.test(q.get('dmsId') || '')) return '/api/v3/workspaces/' + q.get('wsId') + '/items/' + q.get('dmsId');
    } catch(e) {}
    return null;
}
const homeTitles = {};   // Link -> Titel für den Chip eingebetteter Erweiterungen
function homeCurrentTitle(link) {
    if(link === homeLink) return $('#hm-title').text() || 'Geöffnetes Item';
    if(homeTitles[link]) return homeTitles[link];
    $.get('/plm/details', { link : link, useCache : true }, function(r) { if(r && r.data && r.data.title) { homeTitles[link] = r.data.title; homeRenderContext(); } });
    return '…';
}

// Kontext-Chips über dem Eingabefeld: geöffnetes Item (an/aus), hinzugefügte Teile und Dateien (entfernbar)
function homeRenderContext() {
    const box    = $('#hm-context').empty();
    const chip   = function(label, title) { return $('<span class="hm-cchip"></span>').attr('title', title || label).appendTo(box).append($('<span class="hm-cchip-label"></span>').text(label)); };
    const remove = function(elem, label, fn) { $('<button type="button" class="hm-link"></button>').text('×').attr('aria-label', label + ' entfernen').appendTo(elem).on('click', fn); };
    const current = homeCurrentLink();
    if(current) {
        const title = homeCurrentTitle(current);
        const elem  = chip(title, 'Geöffnetes Item im Kontext (Klick schaltet um): ' + title).addClass('hm-cchip-open').toggleClass('off', !homeCtx.open)
            .attr({ role : 'button', tabindex : 0, 'aria-pressed' : homeCtx.open });
        elem.on('click keydown', function(e) {
            if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault(); homeCtx.open = !homeCtx.open; homeRenderContext();
        });
    }
    homeCtx.items.forEach(function(item, i) { remove(chip(item.title), item.title, function() { homeCtx.items.splice(i, 1); homeRenderContext(); }); });
    homeCtx.files.forEach(function(file, i) {
        const elem = chip(file.name, file.name + ' (' + Math.max(1, Math.round(file.size / 1024)) + ' kB)').addClass('hm-cchip-file');
        if(/^image\//.test(file.type)) $('<img alt="">').attr('src', '/agent/files/' + file.fileId + '/preview').prependTo(elem);
        // Dateien gehen bei jeder Frage mit, solange sie hier stehen (Kosten): Hinweis am Chip
        elem.attr('title', elem.attr('title') + shellT(' – wird bei jeder Frage mitgeschickt, solange es hier steht (Bild etwa 1.500–5.000 Tokens). Mit × entfernen, wenn nicht mehr nötig.', ' – sent with every question while it is listed here (image about 1,500–5,000 tokens). Remove with × when no longer needed.'));
        remove(elem, file.name, function() {
            homeCtx.files.splice(i, 1); homeRenderContext();
            $.ajax({ url : '/agent/files/' + file.fileId, method : 'DELETE' });
        });
    });
    box.toggleClass('hidden', box.children().length === 0);
    const n = homeCtx.items.length + (homeCtx.open && current ? 1 : 0);
    $('#hm-input').attr('placeholder', homeCtx.files.length ? 'Was soll Harmonia mit den Dateien tun?' : n > 1 ? 'Frage zu ' + n + ' Items …' : 'Frage an Harmonia …');
}

// Hochladen (Büroklammer, Ziehen und Ablegen, Einfügen); Typ und Größe prüft der Server nach Inhalt
async function homeUpload(list) {
    for(const file of Array.from(list || [])) {
        if(homeCtx.files.length >= 5) { $('<div class="hm-error"></div>').text('Höchstens 5 Dateien je Gespräch.').appendTo('#hm-log'); break; }
        const step = $('<div class="hm-note"></div>').text(file.name + ' wird geladen …').appendTo('#hm-log');
        homeScrollLog();
        const body = new FormData();
        body.append('file', file, file.name);
        try {
            const response = await fetch('/agent/files', { method : 'POST', body });
            const data = await response.json().catch(function() { return {}; });
            if(!response.ok) throw new Error(data.error || ('Fehler ' + response.status));
            homeCtx.files.push(data);
            step.remove();
        } catch(error) {
            step.addClass('hm-error').text(file.name + ': ' + error.message);
        }
        homeRenderContext();
    }
}

// Details erst als Ansicht; "Bearbeiten" schaltet in den Bearbeitungsmodus mit "Speichern"/"Abbrechen", danach zurück zur Ansicht.
// Was bearbeitbar ist, entscheidet Fusion Manage (Rechte, Sperren, Feldeinstellungen).
function homeInsertDetails(link, edit) {
    insertDetails(link, {
        id : 'details', headerLabel : 'Details', contentSize : 'xs', editable : !!edit, saveButtonLabel : shellT('Speichern', 'Save'), hideComputed : true, toggles : true,
        collapseContents : false, useCache : false, sectionsEx : config.detailsSectionsEx || []
    });
    if(!edit) {
        $('<div class="button xs" id="hm-details-edit" role="button" tabindex="0"></div>').text(shellT('Bearbeiten', 'Edit')).prependTo('#details-controls')
            .on('click keydown', function(e) {
                if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault(); homeInsertDetails(link, true);
            });
        return;
    }
    genPanelFooterActionButton('details', 'cancel', { label : 'Abbrechen' }, function() { homeInsertDetails(link, false); });
    // eigenes Speichern: nach Erfolg zurück zur Ansicht, bei Fehler im Bearbeitungsmodus bleiben
    $('#details-action-save').off('click').on('click', function() {
        appendOverlay(false);
        submitEdit(link, settings.details.sections, $('#details-content'), function(response) {
            $('#overlay').hide();
            if(homeLink !== link) return;
            if(response && response.error) {
                const message = homeFmMessage(response);
                showErrorMessage('Speichern nicht möglich', message || 'Fusion Manage hat abgelehnt');
                homeAddWhy({ link : link, action : 'Speichern der Details', status : response.status, message : message });
                return;
            }
            homeInsertDetails(link, false);
        });
    });
}

// ---------- Bild eines Items (Hover-Vorschau, Kacheln) ----------

// Erstes Bildfeld des Items über /plm/details, dann /plm/image-cache; Ergebnis je Link gemerkt (null = kein Bild)
const homeImages = new Map();
function homeItemImage(link) {
    if(homeImages.has(link)) return homeImages.get(link);
    const promise = new Promise(function(resolve) {
        $.get('/plm/details', { link : link, useCache : true }).done(function(response) {
            let imageLink = null;
            if(response && !response.error) for(const section of response.data.sections || []) for(const field of section.fields || []) {
                if(!imageLink && field.type && field.type.title === 'Image' && field.value && field.value.link) imageLink = field.value.link;
            }
            if(!imageLink) return resolve(null);
            $.get('/plm/image-cache', { imageLink : imageLink }).done(function(r) { resolve(r && !r.error && r.data && r.data.url ? r.data.url : null); }).fail(function() { resolve(null); });
        }).fail(function() { resolve(null); });
    });
    homeImages.set(link, promise);
    return promise;
}

// Beim Überfahren einer Zeile in den Listen links: kleines Bild neben der Liste, ohne Klick (Design-Review 26.11.2026)
function homeHoverPreview() {
    const box = $('<div id="hm-preview" class="hidden" role="tooltip"><img alt=""><span></span></div>').appendTo('body');
    let timer = null, current = null, hideTimer = null;
    const hide = function() { clearTimeout(timer); clearTimeout(hideTimer); current = null; box.addClass('hidden'); };
    const hideSoon = function() { clearTimeout(timer); clearTimeout(hideTimer); hideTimer = setTimeout(hide, 250); };
    box.on('mouseenter', function() { clearTimeout(hideTimer); }).on('mouseleave', hide);
    $(document).on('mouseenter', '#hm-list .tile[data-link], .hm-carousel .hm-tile[data-link]', function() {
        const tile = $(this), link = tile.attr('data-link');
        clearTimeout(timer); clearTimeout(hideTimer);
        timer = setTimeout(function() {
            current = link;
            // Karussell: Bild ist schon in der Kachel, deshalb kurze Angaben statt Bild (Design-Review 26.11.2026)
            if(tile.closest('.hm-carousel').length) return homeTileFacts(link).then(function(facts) {
                if(current !== link || !facts.length) return;
                const r = tile[0].getBoundingClientRect();
                box.addClass('hm-preview-facts').find('img').attr('src', '');
                box.find('span').text(tile.attr('title') || '');
                box.find('dl').remove();
                const dl = $('<dl></dl>').appendTo(box);
                for(const f of facts) { $('<dt></dt>').text(f[0]).appendTo(dl); $('<dd></dd>').text(f[1]).appendTo(dl); }
                // Kleine Auswahl passender Erweiterungen für dieses Item (wie "Weiterarbeiten in …"; Baugruppen-Apps nur mit Stückliste)
                box.find('.hm-preview-apps').remove();
                const apps = homeItemApps(link, facts.bom);
                if(apps.length) {
                    const list = $('<div class="hm-preview-apps"></div>').appendTo(box);
                    $('<div class="hm-preview-apps-h"></div>').text(shellT('Weiterarbeiten in', 'Continue in')).appendTo(list);
                    for(const app of apps) $('<button type="button" class="hm-link"></button>').text(shellName(app.title)).appendTo(list)
                        .on('click', function(e) { e.stopPropagation(); hide(); homeEmbed(app.href, app.title); });
                }
                box.removeClass('hidden').css({ left : Math.min(r.right + 8, window.innerWidth - 248), top : Math.max(8, Math.min(r.top, window.innerHeight - box.outerHeight() - 8)) });   // erst zeigen, dann Höhe messen
            });
            box.removeClass('hm-preview-facts').find('dl').remove();
            homeItemImage(link).then(function(url) {
                if(current !== link || !url) return;
                const r = tile[0].getBoundingClientRect();
                box.find('img').attr('src', url);
                box.find('span').text(tile.find('.tile-title').first().text() || tile.attr('title') || '');
                box.css({ left : Math.min(r.right + 8, window.innerWidth - 228), top : Math.max(8, Math.min(r.top - 40, window.innerHeight - 228)) }).removeClass('hidden');
            });
        }, 350);
    }).on('mouseleave', '#hm-list .tile[data-link], .hm-carousel .hm-tile[data-link]', hideSoon);
    $(document).on('scroll click', hide);
}

// Erweiterungen, die dieses Item direkt öffnen (Katalog wie "Weiterarbeiten in …"), vollständig; bei Einzelteilen ohne Baugruppen-Apps
function homeItemApps(link, bom) {
    const split = String(link).split('/'), wsId = Number(split[4]);
    return (typeof shell !== 'undefined' && shell.apps || [])
        .filter(function(app) { return app.wsIds.includes(wsId) && !(app.assembly && bom === 0); })
        .map(function(app) { return { title : app.title, href : app.route + '?wsId=' + split[4] + '&dmsId=' + split[6] }; });
}

// Kurze Angaben zu einem Item aus einem einzigen Abruf (Status, Lebenszyklus, Version, Stückliste, Verwendung)
const homeFactsCache = new Map();
function homeTileFacts(link) {
    if(homeFactsCache.has(link)) return homeFactsCache.get(link);
    const p = new Promise(function(resolve) {
        $.get('/plm/details', { link : link, useCache : true }).done(function(response) {
            const d = (response && !response.error && response.data) || {};
            const facts = [];
            if(d.currentState && d.currentState.title) facts.push([shellT('Status', 'Status'), d.currentState.title]);
            if(d.lifecycle && d.lifecycle.title) facts.push([shellT('Lebenszyklus', 'Lifecycle'), d.lifecycle.title]);
            if(d.workingVersion !== undefined) facts.push([shellT('Version', 'Version'), d.workingVersion ? shellT('Arbeitsversion', 'Working version') : d.latestRelease ? shellT('Neueste Freigabe', 'Latest release') : shellT('Ältere Freigabe', 'Older release')]);
            if(d.nestedBom && d.nestedBom.count) facts.push([shellT('Stückliste', 'BOM'), d.nestedBom.count + shellT(' Positionen', ' items')]);
            const used = d.whereUsed && d.whereUsed.count && d.whereUsed.count.value;
            if(used) facts.push([shellT('Verwendet in', 'Used in'), used + shellT(' Baugruppen', ' assemblies')]);
            if(d.itemLocked) facts.push([shellT('Sperre', 'Lock'), shellT('gesperrt', 'locked')]);
            facts.bom = d.nestedBom ? Number(d.nestedBom.count) || 0 : null;
            resolve(facts);
        }).fail(function() { resolve([]); });
    });
    homeFactsCache.set(link, p);
    return p;
}

// ---------- Fehler erklären (PLAN-freigabe.md B10) ----------

// Meldungstext aus einer /plm-Antwort: FM liefert message (allgemein) und errorMessage (Ursache) getrennt
function homeFmMessage(response) {
    const data = (response && response.data) || {};
    const parts = [data.message, data.errorMessage, response && response.message].filter(function(s) { return typeof s === 'string' && s.trim(); });
    return [...new Set(parts)].join(' ').slice(0, 1500);
}

// Hinweis im Harmonia-Verlauf: "<Schritt> fehlgeschlagen … [Warum?]"; Klick fragt Harmonia mit Item, Schritt und Meldung
function homeAddWhy(info) {
    const box = $('<div class="hm-why" role="status"></div>').appendTo('#hm-log');
    $('<span></span>').appendTo(box).text('„' + info.action + '“ fehlgeschlagen' + (info.message ? ': ' + info.message.slice(0, 160) + (info.message.length > 160 ? ' …' : '') : ''));
    homeWhyButton(info).appendTo(box);
    $('#hm-log').scrollTop($('#hm-log')[0].scrollHeight);
}

// Button "Warum?" (auch in Vorgangskarten): fragt Harmonia mit Item, Aktion, Status und Meldung
function homeWhyButton(info) {
    return $('<button type="button" class="hm-why-ask"></button>').text('Warum?').click(function() {
        const lines = ['Warum ist „' + info.action + '“ an ' + info.link + ' fehlgeschlagen? Erkläre Ursache, Beleg und Abhilfe.'];
        if(info.transition) lines.push('Workflow-Schritt: ' + info.transition);
        if(info.status)     lines.push('HTTP-Status: ' + info.status);
        if(info.message)    lines.push('Meldung von Fusion Manage: ' + info.message);
        homeAsk(lines.join('\n'));
    });
}

// Hook des Frameworks nach einem Workflow-Schritt (contents/item.js clickWorkflowAction)
function clickWorkflowActionDone(link, transition, response) {
    if(!response || !response.error) return;
    const step = (response.params && response.params.transition) || '';
    const name = $('#hm-workflow-actions option').filter(function() { return $(this).val() === step; }).first().text() || 'Workflow-Schritt';
    homeAddWhy({ link : (response.params && response.params.link) || link, action : name, transition : step, status : response.status, message : homeFmMessage(response) });
}

function homeSetBookmark(on, error) {
    $('#hm-bookmark').prop('disabled', false).attr('aria-pressed', String(on))
        .text(on ? shellT('★ Lesezeichen', '★ Bookmarked') : shellT('☆ Lesezeichen setzen', '☆ Bookmark')).attr('title', error || (on ? shellT('Lesezeichen entfernen', 'Remove bookmark') : shellT('Als Lesezeichen merken', 'Bookmark this item')));
}

// Statuswechsel ist in PLM nicht rücknehmbar: die Auswahl schlägt ihn nur vor, "Abbrechen" hat den Fokus.
function homeConfirmTransition(elemSelect, params) {

    const elemBar = $('#hm-confirm').empty();
    const name    = elemSelect.find('option:selected').text();

    if(!elemSelect.val()) { elemBar.addClass('hidden'); return; }

    const reset = function() { elemSelect.val('').prop('disabled', false); elemBar.addClass('hidden').empty(); elemSelect.focus(); };

    elemSelect.prop('disabled', true);
    elemBar.removeClass('hidden').toggleClass('destructive', HOME_DESTRUCTIVE.test(name));

    $('<span></span>').appendTo(elemBar).text($('#hm-status').text() + ' → ' + name + shellT(' ausführen?', '?'));
    // Vorausschau (B11): was diesem Schritt fehlt oder woran er scheitern wird, bevor ausgeführt wird
    const step = homeReadiness && homeReadiness.link === homeLink ? homeReadiness.schritte.find(function(s) { return s.link === elemSelect.val(); }) : null;
    const issues = step ? step.punkte.filter(function(p) { return p.status === 'fehlt' || p.status === 'scheitert' || p.status === 'unbekannt'; }) : [];
    if(issues.length) {
        elemBar.toggleClass('destructive', step.status === 'scheitert' || elemBar.hasClass('destructive')).toggleClass('hm-warn', step.status === 'fehlt');
        const first = issues[0];
        $('<span class="hm-confirm-issue"></span>').appendTo(elemBar)
            .text((first.status === 'fehlt' ? shellT('Fehlt: ', 'Missing: ') : '') + first.meldung + (issues.length > 1 ? ' (+' + (issues.length - 1) + ')' : ''))
            .attr('title', issues.map(function(p) { return p.meldung + (p.beleg ? ' [' + p.beleg + ']' : ''); }).join('\n'));
        $('<button type="button" class="hm-link"></button>').appendTo(elemBar).text(shellT('Details', 'Details')).click(function() { homeShowReadiness(step.link); });
    }
    // Kommentar zum Schritt (optional); Harmonia kann ihn vorschlagen, ausgeführt wird nur mit "Ausführen" (PLAN-vorbefuellen.md V4)
    const comment = $('<input type="text" class="hm-confirm-comment" maxlength="1000">').appendTo(elemBar)
        .attr({ placeholder : shellT('Kommentar (optional)', 'Comment (optional)'), 'aria-label' : shellT('Kommentar zum Schritt', 'Comment for the step') });
    const miniReady = typeof homeMiniReady === 'function' && homeMiniReady();
    if($('body').hasClass('has-agent') || miniReady) $('<button type="button" class="hm-link hm-suggest"></button>').appendTo(elemBar).text(shellT('✦ Vorschlag', '✦ Suggest'))
        .attr('title', shellT('Harmonia formuliert einen Kommentar aus Item, Schritt und offenen Punkten; du kannst ihn ändern.', 'Harmonia drafts a comment from item, step and open points; you can edit it.'))
        .click(function() {
            const button = $(this).prop('disabled', true).text(shellT('… schreibt', '… writing'));
            if(typeof homeMiniReady === 'function' && homeMiniReady()) {   // lokal, ohne Server (Mini-Assistenz)
                homeMiniComment({ item : $('#hm-title').text(), status : $('#hm-status').text(), name : name, draft : comment.val(), issues : issues.map(function(p) { return p.meldung; }) })
                    .then(function(text) { if(text) comment.val(text).trigger('input').addClass('hm-prefilled').attr('title', shellT('Von der Mini-Assistenz (lokal) vorgeschlagen – bitte prüfen', 'Suggested by the mini assistant (local) – please check')).trigger('focus'); })
                    .catch(function() { comment.attr('placeholder', shellT('Vorschlag nicht möglich', 'No suggestion possible')); })
                    .finally(function() { button.prop('disabled', false).text(shellT('✦ Vorschlag', '✦ Suggest')); });
                return;
            }
            $.ajax({ url : '/agent/suggest-comment', method : 'POST', contentType : 'application/json', data : JSON.stringify({
                link : elemSelect.attr('data-link'), transition : elemSelect.val(), name : name, lang : shellLang(), draft : comment.val(),
                issues : issues.map(function(p) { return p.meldung; }) }) })
                .done(function(r) { if(r && r.comment) comment.val(r.comment).trigger('input').addClass('hm-prefilled').attr('title', shellT('Von Harmonia vorgeschlagen – bitte prüfen', 'Suggested by Harmonia – please check')).trigger('focus'); })
                .fail(function(x) { comment.attr('placeholder', (x.responseJSON && x.responseJSON.error) || shellT('Vorschlag nicht möglich', 'No suggestion possible')); })
                .always(function() { button.prop('disabled', false).text(shellT('✦ Vorschlag', '✦ Suggest')); });
        });
    const elemKeep = $('<button type="button" class="hm-keep"></button>').appendTo(elemBar).text(shellT('Abbrechen', 'Cancel')).click(reset);
    const elemRun = $('<button type="button" class="hm-go"></button>').appendTo(elemBar).text(shellT('Ausführen', 'Run'));
    // Pflichtkommentar laut Workflow-Definition (Vorausschau): ohne Text lehnt Fusion Manage den Schritt ab, deshalb erst danach ausführbar
    if(step && step.kommentar === 'REQUIRED') {
        comment.attr({ placeholder : shellT('Kommentar (Pflicht)', 'Comment (required)'), 'aria-required' : 'true' });
        const check = function() { elemRun.prop('disabled', !comment.val().trim()).attr('title', comment.val().trim() ? '' : shellT('Dieser Schritt braucht einen Kommentar.', 'This step needs a comment.')); };
        comment.on('input', check); check();
    }
    elemRun.click(function() {
        const text = comment.val().trim();
        elemBar.addClass('hidden').empty();
        elemSelect.prop('disabled', false);
        if(!text) return clickWorkflowAction(elemSelect, params);
        // wie clickWorkflowAction des Frameworks, zusätzlich mit Kommentar (/plm/transition nimmt comment an)
        $('#overlay').show();
        const link = elemSelect.attr('data-link');
        $.post('/plm/transition', { link : link, transition : elemSelect.val(), comment : text }, function(response) {
            if(response.error) showErrorMessage('Workflow Action Failed', response.data && response.data.message);
            $('#overlay').hide();
            clickWorkflowActionDone(response.params.link, response.params.transition, response);
            params.onComplete(link);
        });
    });

    elemBar.off('keydown').on('keydown', function(e) { if(e.key === 'Escape') reset(); });
    elemKeep.focus();

}

// ---------- Vorausschau auf Workflow-Schritte (PLAN-freigabe.md B11) ----------

let homeReadiness = null;
function homeLoadReadiness(link) {
    homeReadiness = null;
    $('#hm-ready').remove(); $('#hm-ready-list').remove();
    $.get('/shell/readiness', { link : link }).done(function(r) {
        if(homeLink !== link || !r || !r.schritte) return;
        homeReadiness = r;
        // Hinweiszahl zählt auch "nicht automatisch prüfbar" (REV-005); rot nur bei "scheitert"
        const open = r.schritte.filter(function(s) { return s.status === 'fehlt' || s.status === 'scheitert' || s.status === 'unbekannt'; });
        const fails = open.some(function(s) { return s.status === 'scheitert'; });
        if(!open.length && !r.hinweise.length) return;
        $('<button type="button" id="hm-ready" class="hm-link"></button>').insertAfter('#hm-workflow-actions').toggleClass('fails', fails)
            .text(open.length ? '⚠ ' + open.length + (open.length === 1 ? shellT(' Hinweis', ' note') : shellT(' Hinweise', ' notes')) : 'ⓘ')
            .attr({ 'data-tip' : shellT('Prüft vor dem Schritt feste Muster aus Workflow und Skripten, mit deinen Rechten. „Nicht automatisch prüfbar“ heißt: Das Skript ist zu verschachtelt, nicht, dass etwas fehlt.', 'Checks fixed patterns from workflow and scripts before the step, with your rights. “Not automatically checkable” means the script is too nested, not that something is missing.'), 'aria-label' : shellT('Was die nächsten Schritte brauchen', 'What the next steps need'), 'aria-expanded' : 'false', 'aria-controls' : 'hm-ready-list' })
            .click(function() { homeShowReadiness(); });
    });
}

// Liste aller Schritte mit ihren Punkten; mark = Link des Schritts, der hervorgehoben wird
function homeShowReadiness(mark) {
    const r = homeReadiness; if(!r) return;
    let box = $('#hm-ready-list');
    if(box.length && !mark) { box.remove(); $('#hm-ready').attr('aria-expanded', 'false'); return; }
    box.remove();
    box = $('<div id="hm-ready-list" role="dialog"></div>').attr('aria-label', shellT('Vorausschau auf Workflow-Schritte', 'Workflow step preview')).appendTo('#hm-todo');
    $('#hm-ready').attr('aria-expanded', 'true');
    const label = { bereit : shellT('bereit', 'ready'), fehlt : shellT('fehlt etwas', 'missing input'), scheitert : shellT('scheitert', 'will fail'), unbekannt : shellT('nicht automatisch prüfbar', 'not checkable automatically'), 'nicht angeboten' : shellT('nicht angeboten', 'not offered') };
    $('<h3></h3>').text(shellT('Nächste Schritte', 'Next steps')).appendTo(box);
    for(const h of r.hinweise) $('<p class="hm-note"></p>').text(h).appendTo(box);
    for(const s of r.schritte) {
        const row = $('<div class="hm-ready-step"></div>').toggleClass('marked', !!mark && s.link === mark).addClass('st-' + s.status.replace(' ', '-')).appendTo(box);
        $('<div class="hm-ready-head"></div>').appendTo(row).append($('<b></b>').text(s.schritt)).append($('<span class="hm-chip"></span>').text(label[s.status] || s.status));
        for(const p of s.punkte) $('<div class="hm-ready-point"></div>').appendTo(row).text(p.meldung).attr('title', p.beleg || '');
    }
    $('<button type="button" class="hm-keep"></button>').text(shellT('Schließen', 'Close')).appendTo(box).click(function() { box.remove(); $('#hm-ready').attr('aria-expanded', 'false'); });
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

        // Bei "where-used" ist die verwendende Baugruppe das "child" der Kante, "parent" ist das Teil selbst (live geprüft 26.11.2026)
        const parents = (whereUsed && whereUsed.edges) ? whereUsed.edges.filter(function(edge) { return edge.depth === 1; }).map(function(edge) {
            const node = (whereUsed.nodes || []).find(function(n) { return n.item && n.item.urn === edge.child; });
            return node ? { title : String(node.item.title || '').replace(/\s*\[REV:[^\]]*\]$/, ''), link : node.item.link } : null;
        }).filter(function(p, i, all) { return p && p.link && all.findIndex(function(q) { return q && q.link === p.link; }) === i; }) : [];

        const related = [];
        for(const section of item.sections || []) for(const field of section.fields || []) {
            if(field.value && typeof field.value === 'object' && /\/items\/\d+$/.test(field.value.link || '')) related.push({ title : field.value.title, link : field.value.link, note : field.title });
        }

        if(parents.length) left.push(['Verwendet in', parents]);
        if(list(relationships).length) left.push(['Beziehungen', list(relationships).map(function(r) { return { title : (r.item || {}).title, link : (r.item || {}).link }; })]);
        if(list(changes).length) right.push([shellT('Change-Prozesse', 'Change processes'), list(changes).map(function(c) { return { title : c.item.title, link : c.item.link, note : (c['workflow-state'] || {}).title }; })]);
        if(list(manages).length) right.push(['Betrifft', list(manages).map(function(m) { return { title : (m.item || {}).title, link : (m.item || {}).link }; })]);
        // Verweise aus Feldern nur, wenn sie nicht schon in einer anderen Gruppe stehen
        const shown  = left.concat(right).flatMap(function(group) { return group[1].map(function(entry) { return entry.link; }); });
        const extra  = related.filter(function(entry, index) { return !shown.includes(entry.link) && related.findIndex(function(r) { return r.link === entry.link; }) === index; });
        if(extra.length) (left.length <= right.length ? left : right).push([shellT('Verweise aus den Feldern', 'Referenced in fields'), extra]);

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

    // Zurücksetzen bricht eine laufende Frage ab; antwortet der Server "pending", wird nachgefragt
    $('#hm-agent-reset').click(function() {
        const button = $(this).prop('disabled', true);
        const done   = function() { button.prop('disabled', false).text('Neues Gespräch'); };
        const reset  = function() {
            $.post('/agent/reset').done(function(r, text, xhr) {
                if(xhr.status === 202) { button.text('wird zurückgesetzt …'); setTimeout(reset, 3000); return; }
                $('#hm-log').children('.hm-msg, .hm-acard, .hm-step, .hm-error, .hm-note, .hm-why').remove();
                homeCtx.files = []; homeCtx.items = []; homeCtx.open = true; homeRenderContext();
                done();
                homeLoadOpenOps();
            }).fail(done);
        };
        reset();
    });

    $('#hm-attach').on('click', function() { $('#hm-file').val('').trigger('click'); });
    $('#hm-file').on('change', function() { homeUpload(this.files); });
    $('#hm-agent').on('dragover', function(e) { e.preventDefault(); $(this).addClass('hm-drop'); })
                  .on('dragleave drop', function() { $(this).removeClass('hm-drop'); })
                  .on('drop', function(e) { e.preventDefault(); homeUpload(e.originalEvent.dataTransfer.files); });
    $('#hm-input').on('paste', function(e) {
        const list = e.originalEvent.clipboardData && e.originalEvent.clipboardData.files;
        if(list && list.length) { e.preventDefault(); homeUpload(list); }
    });
    homeLoadOpenOps();

    $(document).on('click', '.hm-ask', function() { homeAsk($(this).text()); });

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
    // Mini-Assistenz (lokal, Prototyp): übernimmt Bedienfragen zur geöffneten Erweiterung, wenn das Modell geladen ist
    if(typeof homeMiniTake === 'function' && homeMiniTake(question)) return;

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
            body    : JSON.stringify({ message : question, deep : $('#hm-deep').is(':checked'), lang : (typeof shellLang === 'function' ? shellLang() : 'de'), embed : homeEmbedSnapshot(), start : homeStartSnapshot(), context : {
                items : (homeCtx.open && homeCurrentLink() ? [homeCurrentLink()] : []).concat(homeCtx.items.map(function(i) { return i.link; })),
                files : homeCtx.files.map(function(f) { return f.fileId; }) } })
        });

        if(!response.ok || !response.body) {
            // Kein Schlüssel für Harmonia: feste Schnellhilfe ohne KI statt Fehlermeldung (PLAN-mini-assistenz.md 0b)
            if(response.status === 428) { steps.remove(); await homeQuickHelp(question); homeAgentBusy = false; $('#hm-send, #hm-input').prop('disabled', false); $('#hm-input').focus(); homeScrollLog(); return; }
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
                    case 'text'    : answer = answer || homeAddMessage('assistant', ''); homeAppendText(answer, payload.text);
                                     if(payload.quellen && payload.quellen.length) $('<p class="hm-cite"></p>').text('Quelle: ' + [...new Set(payload.quellen)].join('; ')).appendTo(answer);
                                     break;
                    case 'attachment': pendingProposals.push(homeAddAttachment(payload)); answer = null; break;
                    case 'memory'    : homeAddMemoryCard(payload); answer = null; break;
                    case 'formfill'  : homeAddFormFill(payload); answer = null; break;
                    case 'layout'    : homeAddLayoutCard(payload); answer = null; break;
                    case 'item'    : pendingProposals.push(homeAddItem(payload)); answer = null; break;
                    case 'findings': homeAddFindings(payload); answer = null; break;
                    case 'proposal': pendingProposals.push(homeAddProposal(payload)); answer = null; break;
                    case 'error'   : $('<div class="hm-error"></div>').text(payload.error).appendTo('#hm-log'); break;
                    case 'done'    : for(let button of pendingProposals) { const ok = button.data('enable'); button.prop('disabled', ok ? !ok() : false); } break;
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
            homeAppendLinks(i % 2 ? $('<strong></strong>').appendTo(p) : p, part);
        });
    }
    if(!$('#hm-embed').hasClass('hidden')) homeLinkUiRefs(elem); else homeLinkApps(elem);
}

// Erweiterungen, die Harmonia **fett** nennt, öffnen per Klick eingebettet (Name englisch oder deutsch)
function homeLinkApps(elem) {
    const apps = {};
    const walk = function(node) {
        if(Array.isArray(node)) return node.forEach(walk);
        if(!node || typeof node !== 'object') return;
        const url = node.url || node.link;
        if(url && node.title && !/^\/home\b/.test(url)) {
            apps[node.title.toLowerCase()] = { url : url, title : node.title };
            if(typeof SHELL_DE !== 'undefined' && SHELL_DE[node.title]) apps[SHELL_DE[node.title].toLowerCase()] = { url : url, title : node.title };
        }
        for(const key of Object.keys(node)) if(typeof node[key] === 'object') walk(node[key]);
    };
    walk(typeof menu !== 'undefined' ? menu : []);
    elem.find('strong').each(function() {
        const app = apps[$(this).text().trim().toLowerCase()];
        if(!app) return;
        $(this).addClass('hm-uiref hm-uiref-act').attr({ role : 'button', tabindex : 0, title : shellT('Erweiterung öffnen', 'Open extension') })
            .on('click keydown', function(e) {
                if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                homeEmbed(app.url, app.title);
            });
    });
}

// Bedienelemente, die Harmonia **fett** nennt, in der eingebetteten Erweiterung zeigen; Knöpfe, die nur etwas öffnen
// (Dialog, Reiter, Filter), löst der Klick des Nutzers aus. Speichern, Löschen, Freigeben usw. nie: das bleibt der eigene Klick dort.
// Alles, was schreibt, anlegt oder abschickt: nur hervorheben, nie auslösen (auch "Anlegen"/"Create" im Formular)
const HOME_UI_RISKY = /save|speicher|delete|lösch|remove|entfern|submit|einreich|absend|approve|genehmig|freigeb|release|confirm|bestätig|apply|übernehm|send|transfer|übertrag|import|sync|reject|ablehn|archiv|close|schließ|perform|ausführ|upload|hochlad|run|start|execute|anleg|creat|erstell|hinzufüg|\badd\b|\bok\b|fertig|done|finish|abschließ|commit|eintrag|update|aktualisier|zuordn|assign|verknüpf|link\b|clone|klon|kopier|copy|move|verschieb|duplicate/i;
function homeUiFind(label) {
    if($('#hm-embed').hasClass('hidden')) return null;
    let d; try { d = document.getElementById('hm-embed-frame').contentDocument; } catch(e) { return null; }
    if(!d) return null;
    const want = String(label).replace(/\s+/g, ' ').trim().toLowerCase();
    if(!want) return null;
    for(const e of d.querySelectorAll('button, .button, [role=button], [role=tab], .tab, a[href], label, th, h1, h2, h3, .panel-title, .panel-title-main, input[placeholder], select')) {
        if(e.offsetParent === null) continue;
        const text = e.tagName === 'INPUT' ? e.placeholder : (e.textContent.trim() || e.title || e.getAttribute('aria-label') || '');
        if(text.replace(/\s+/g, ' ').trim().toLowerCase() === want) return e;
    }
    return null;
}
function homeLinkUiRefs(elem) {
    elem.find('strong').each(function() {
        const label  = $(this).text();
        const target = homeUiFind(label);
        if(!target) return;
        const pressable = target.matches('button, a[href], .button, [role=button], [role=tab], .tab');
        const act = pressable && !HOME_UI_RISKY.test(label) && !target.classList.contains('disabled') && !target.disabled;
        $(this).addClass('hm-uiref').toggleClass('hm-uiref-act', act).attr({ role : 'button', tabindex : 0,
            title : act ? shellT('In der Erweiterung öffnen', 'Open in the extension') : shellT('In der Erweiterung zeigen', 'Show in the extension') })
            .on('click keydown', function(e) {
                if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                const now = homeUiFind(label);   // die Erweiterung kann sich inzwischen verändert haben
                if(!now) return;
                now.scrollIntoView({ block : 'center' });
                now.classList.add('shell-uiref-flash');
                setTimeout(function() { now.classList.remove('shell-uiref-flash'); }, 2400);
                if(act) now.click();
                else if(/^(INPUT|SELECT)$/.test(now.tagName)) now.focus();
                else if(now.tagName === 'LABEL' && now.control) now.control.focus();
            });
    });
}

// Item-Links in Antworten ([Titel](/api/v3/workspaces/57/items/1) oder nackter Link) öffnen das Item auf dieser Seite;
// andere Links bleiben Text (keine fremden Ziele aus Modell- oder FM-Inhalten)
function homeAppendLinks(elem, text) {
    const re = /\[([^\]]{1,200})\]\((\/api\/v3\/workspaces\/\d+\/items\/\d+)\)|(\/api\/v3\/workspaces\/\d+\/items\/\d+)/g;
    let last = 0, m;
    while((m = re.exec(text))) {
        elem.append(document.createTextNode(text.slice(last, m.index)));
        const link  = m[2] || m[3];
        const split = link.split('/');
        $('<a class="hm-itemlink"></a>').text(m[1] || 'Item ' + split[6]).attr({ href : '/home?wsId=' + split[4] + '&dmsId=' + split[6], title : 'Öffnen' })
            .appendTo(elem).on('click', function(e) { if(e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); homeOpenItem(link); });
        last = re.lastIndex;
    }
    elem.append(document.createTextNode(text.slice(last)));
}

// Ein Satz je Datenqualitätsregel (Tooltip auf der Regelbezeichnung in der Karte)
const HOME_RULE_TIPS = {
    R1 : 'Pflichtfelder laut Arbeitsbereich müssen gefüllt sein, sonst scheitern Anlegen oder spätere Workflow-Schritte.',
    R2 : 'Baugruppen brauchen ein darstellbares Modell (Viewable), damit Stückliste und 3D-Ansicht zusammenpassen.',
    R3 : 'Kaufteile brauchen einen Lieferanten oder ein Herstellerteil, sonst kann der Einkauf nicht bestellen.',
    R4 : 'Nicht klassifizierte Items findet man über Klassen und Merkmale nicht wieder; Dubletten entstehen leichter.',
    R5 : 'Ein freigegebenes Item darf keine unfreigegebenen Positionen haben, sonst ist die Freigabe nicht belastbar.',
    R6 : 'Change-Prozesse, die über 30 Tage nicht bewegt wurden, blockieren oft Freigaben und sollten geprüft werden.',
    R7 : 'Ohne Beschreibung ist das Item in Suche, Stückliste und Einkauf schwer zu verstehen.',
    R8 : 'Vorausschau: Was der nächste Workflow-Schritt braucht (Felder, Freigaben), damit er nicht scheitert.'
};

function homeAddFindings(result) {

    const card = $('<section class="hm-acard hm-findings"></section>').appendTo('#hm-log');
    $('<h3></h3>').text('Datenqualität: ' + (result.item || '')).appendTo(card);

    const labels = { finding : 'Befund', ok : 'OK', skipped : 'nicht geprüft', incomplete : 'unvollständig' };
    const list   = $('<ul></ul>').appendTo(card);

    for(let r of result.results || []) {
        const li = $('<li></li>').addClass('hm-status-' + r.status).addClass('hm-sev-' + r.severity).appendTo(list);
        $('<span class="hm-badge"></span>').text(labels[r.status] || r.status).appendTo(li);
        $('<span class="hm-rule"></span>').text(r.id + ' ' + r.rule).appendTo(li).attr({ 'data-tip' : HOME_RULE_TIPS[r.id] || '', tabindex : HOME_RULE_TIPS[r.id] ? 0 : null });
        $('<span class="hm-evidence"></span>').text(r.evidence || '').appendTo(li);
        // V5: fehlende, freigegebene Felder – Harmonia sucht den Wert mit Quelle und zeigt einen Änderungsvorschlag (Übernehmen per Klick)
        if(r.editable && r.editable.length && result.link) $('<button type="button" class="hm-link hm-suggest"></button>').appendTo(li)
            .text(shellT('✦ Wert vorschlagen', '✦ Suggest value'))
            .attr('title', shellT('Harmonia sucht den Wert für ', 'Harmonia looks for the value of ') + r.editable.join(', ') + shellT(' mit Quelle; übernommen wird nur per Klick.', ' with a source; applied only on click.'))
            .on('click', function() {
                homeAsk(shellT('Schlag für ' + result.link + ' Werte für ' + r.editable.join(', ') + ' vor (Befund ' + r.id + ' „' + r.rule + '“). Such sie in Dateien im Kontext, in der Stückliste und bei ähnlichen Items, nur mit Quelle, als Änderungsvorschlag. Findest du keinen belegten Wert, sag das.',
                               'Suggest values for ' + r.editable.join(', ') + ' on ' + result.link + ' (finding ' + r.id + ' "' + r.rule + '"). Look in files in context, the BOM and similar items, only with a source, as a change proposal. If you find no backed value, say so.'));
            });
    }

    $('<p class="hm-note"></p>').text('Regelbasiert geprüft. Der Text von Harmonia darunter ist eine Erläuterung.').appendTo(card);

}

// Änderungsvorschlag: je Feld Vorher/Nachher, Quellen (belegt / nicht belegt) und Auswahl; ohne belegte Quelle nicht vorausgewählt
function homeAddProposal(proposal) {

    const card = $('<section class="hm-acard hm-proposal"></section>').appendTo('#hm-log');
    $('<h3></h3>').text('Änderungsvorschlag: ' + (proposal.item || '')).appendTo(card);
    if(proposal.reason) $('<p></p>').text(proposal.reason).appendTo(card);

    const table = $('<table></table>').appendTo(card);
    $('<tr><th></th><th>Feld</th><th>Vorher</th><th>Nachher</th></tr>').appendTo(table);
    for(let f of proposal.fields || []) {
        const tr = $('<tr></tr>').appendTo(table);
        $('<td></td>').appendTo(tr).append($('<input type="checkbox">').attr({ 'data-field' : f.fieldId, 'aria-label' : 'Übernehmen: ' + (f.title || f.fieldId) }).prop('checked', f.selected !== false));
        $('<td></td>').text(f.title || f.fieldId).appendTo(tr);
        $('<td class="hm-before"></td>').text(f.before === '' ? '(leer)' : f.before).appendTo(tr);
        const after = $('<td class="hm-after"></td>').text(f.after).appendTo(tr);
        for(const q of f.quellen || []) {
            $('<span class="hm-source"></span>').toggleClass('hm-source-ok', q.belegt === true).appendTo(after)
                .text((q.belegt ? 'belegt' : q.art) + [q.datei, q.ort].filter(Boolean).map(function(x) { return ', ' + x; }).join('') + (q.grund ? ' (' + q.grund + ')' : ''));
        }
    }

    const status = $('<p class="hm-note"></p>').text('Wird unmittelbar vor dem Speichern gegen Fusion Manage geprüft.').appendTo(card);
    const button = $('<button type="button" class="hm-go"></button>').text('Übernehmen').prop('disabled', true).appendTo(card);
    const picked = function() { return card.find('input[data-field]:checked').map(function() { return $(this).attr('data-field'); }).get(); };
    card.on('change', 'input[data-field]', function() { button.prop('disabled', picked().length === 0); });

    button.click(function() {
        const fields = picked();
        if(!fields.length) return;
        button.prop('disabled', true);
        status.text('Wird gespeichert …');
        $.ajax({ url : '/agent/apply/' + encodeURIComponent(proposal.id), method : 'POST', contentType : 'application/json', data : JSON.stringify({ fields }) })
            .done(function() {
                status.text('Übernommen.');
                button.remove();
                card.find('.hm-discard').remove();
                card.find('input[data-field]').prop('disabled', true);
                if(homeLink === proposal.link) homeInsertDetails(homeLink);
            })
            .fail(function(xhr) {
                const data = xhr.responseJSON || {};
                status.text(data.error || ('Fehler ' + xhr.status));
                if(data.status === 'pending') button.prop('disabled', false);
            });
    });

    homeAddDiscard(card, proposal.id, button);
    return button.data('enable', function() { return picked().length > 0; });

}

// Anhang vorschlagen: Datei aus dem Kontext an ein Item hängen (eigene Operation, Wiederholung legt nicht doppelt an)
function homeAddAttachment(p) {
    const card = $('<section class="hm-acard hm-proposal"></section>').appendTo('#hm-log');
    $('<h3></h3>').text('Anhängen an ' + (p.item || '')).appendTo(card);
    $('<p></p>').text((p.file && p.file.name) || '').appendTo(card);
    if(p.reason) $('<p class="hm-note"></p>').text(p.reason).appendTo(card);
    const operationId = crypto.randomUUID();
    const button = $('<button type="button" class="hm-go"></button>').text('Anhängen').prop('disabled', true).appendTo(card);
    button.click(function() {
        button.prop('disabled', true);
        homeRunOp(card, '/shell/actions/attach', { operationId, proposalId : p.id }, button);
        card.find('.hm-discard').remove();
    });
    homeAddDiscard(card, p.id, button);
    return button;
}

// Neuer Datensatz (z. B. Problem Report): Felder in der Karte bearbeitbar, offene Pflichtfelder sperren "Anlegen"
function homeAddItem(p) {
    const card = $('<section class="hm-acard hm-proposal hm-newitem"></section>').appendTo('#hm-log');
    $('<h3></h3>').text(p.title || 'Neuer Datensatz').appendTo(card);
    if(p.reason) $('<p></p>').text(p.reason).appendTo(card);

    const form = $('<div class="hm-fields"></div>').appendTo(card);
    // Vorausschau (B11): Felder, die spätere Workflow-Schritte des neuen Datensatzes brauchen
    if(p.toWsId) $.get('/shell/readiness/workspace', { wsId : p.toWsId }).done(function(r) {
        const felder = (r && r.felder) || [];
        if(!felder.length && !(r && r.hinweis)) return;
        $('<p class="hm-note hm-later"></p>').insertBefore(form).text(shellT('Später im Workflow nötig: ', 'Needed later in the workflow: ') + (felder.length ? felder.map(function(f) { return f.feld + ' (' + f.schritte.join(', ') + ')'; }).join('; ') : r.hinweis))
            .attr('title', felder.map(function(f) { return f.feld + ': ' + f.gruende.join(' / '); }).join('\n'));
    });
    for(const f of p.fields || []) {
        const row   = $('<label class="hm-field"></label>').appendTo(form);
        $('<span></span>').text(f.title + (f.offen ? ' *' : '')).appendTo(row);
        const value = f.value;
        let input;
        if(Array.isArray(f.options) && f.options.length && !Array.isArray(value)) {
            input = $('<select></select>').append($('<option value=""></option>').text('–'));
            for(const o of f.options) $('<option></option>').attr('value', o.link).text(o.title).appendTo(input);
            input.val(value && value.link ? value.link : '');
        } else if(value && typeof value === 'object') {
            const titleOf = function(link) {
                const hit = homeCtx.items.find(function(i) { return i.link === link; });
                return hit ? hit.title : (link === homeLink ? $('#hm-title').text() : link);
            };
            input = $('<span class="hm-fixed"></span>').text(Array.isArray(value) ? value.map(function(v) { return titleOf(v.link); }).join(', ') : titleOf(value.link || '')).attr('title', 'Auswahl, in der Karte nicht änderbar');
        } else if(f.type === 'Check Box' || typeof value === 'boolean') {
            input = $('<input type="checkbox">').prop('checked', value === true);
        } else if(f.type === 'Date') {
            input = $('<input type="date">').val(value || '');
        } else if(['Integer', 'Float', 'Money', 'Decimal'].includes(f.type) || typeof value === 'number') {
            input = $('<input type="number" step="any">').val(value === '' ? '' : value);
        } else if(/Paragraph/.test(f.type) || String(value).length > 60) {
            input = $('<textarea rows="3"></textarea>').val(value);
        } else {
            input = $('<input type="text">').val(value);
        }
        input.attr('data-field', f.fieldId).attr('data-kind', f.type || '').data('original', value).appendTo(row);
        if(f.offen && input.is('span')) $('<span class="hm-note"></span>').text('Bitte Harmonia den Wert nennen').appendTo(row);
    }

    const linked = p.linked || {};
    const items  = linked.many && linked.many.length ? linked.many.length + ' Items über „Betroffene Items“' + (linked.field ? ', erstes im Feld ' + linked.field : '') : (linked.field ? 'Item im Feld ' + linked.field : '');
    if(items) $('<p class="hm-note"></p>').text('Verknüpfung: ' + items).appendTo(card);
    if((p.files || []).length) $('<p class="hm-note"></p>').text('Anhänge: ' + p.files.map(function(f) { return f && f.name; }).filter(Boolean).join(', ')).appendTo(card);
    if((p.images || []).length) $('<p class="hm-note"></p>').text('Bildfelder: ' + p.images.map(function(i) { return i.fieldId; }).join(', ')).appendTo(card);

    const operationId = crypto.randomUUID();
    const button = $('<button type="button" class="hm-go"></button>').text('Anlegen').prop('disabled', true).appendTo(card);

    const values = function() {
        const out = {}; let open = false;
        form.find('[data-field]').each(function() {
            const elem = $(this), id = elem.attr('data-field'), kind = elem.attr('data-kind'), original = elem.data('original');
            if(elem.is('span')) return;
            let v;
            if(elem.is(':checkbox')) v = elem.prop('checked');
            else if(elem.is('select')) v = elem.val() ? { link : elem.val() } : '';
            else if(elem.attr('type') === 'number') v = elem.val() === '' ? '' : Number(elem.val());
            else v = elem.val();
            if(v === '' && (p.fields.find(function(f) { return f.fieldId === id; }) || {}).offen) open = true;
            const same = (v && v.link) ? (original && original.link === v.link) : v === original;
            if(!same) out[id] = v;
        });
        return { fields : out, open };
    };
    const refresh = function() { button.prop('disabled', values().open || button.data('running') === true); };
    form.on('input change', '[data-field]', refresh);

    // Im gewohnten Anlege-Dialog öffnen, vorbefüllt mit den Werten der Karte (PLAN-vorbefuellen.md V1).
    // Nur ohne Anhänge, Bildfelder und mehrere betroffene Items: die nimmt nur der Weg über die Karte mit.
    const action = (typeof shell !== 'undefined' && shell.start || []).find(function(a) { return a.id === p.actionId; });
    const single = !(linked.many && linked.many.length > 1) && !(p.files || []).length && !(p.images || []).length;
    if(action && single && linked.first) $('<button type="button" class="hm-keep hm-open-form"></button>').text(shellT('Im Formular öffnen', 'Open in form'))
        .attr('title', shellT('Öffnet den Anlege-Dialog mit diesen Werten; angelegt wird erst dort mit „Anlegen“.', 'Opens the create dialog with these values; nothing is created until you click Create there.'))
        .appendTo(card).on('click', function() {
            const prefill = [];
            form.find('[data-field]').each(function() {
                const elem = $(this), id = elem.attr('data-field');
                if(id === action.field) return;                                     // Verknüpfung setzt der Dialog selbst
                let v;
                if(elem.is('span')) v = elem.data('original');
                else if(elem.is(':checkbox')) v = elem.prop('checked');
                else if(elem.is('select')) v = elem.val() ? { link : elem.val(), title : elem.find('option:selected').text() } : '';
                else if(elem.attr('type') === 'number') v = elem.val() === '' ? '' : Number(elem.val());
                else v = elem.val();
                if(v !== '' && v !== null && v !== undefined) prefill.push({ fieldId : id, value : v });
            });
            shellStart(action, linked.first, prefill);
        });

    button.click(function() {
        const v = values();
        if(v.open) return;
        button.data('running', true).prop('disabled', true);
        form.find('[data-field]').prop('disabled', true);
        homeRunOp(card, '/shell/actions/create', { operationId, proposalId : p.id, fields : v.fields }, button);
        card.find('.hm-discard').remove();
    });
    homeAddDiscard(card, p.id, button);

    return button.data('enable', function() { return !values().open; });
}

// Operation ausführen bzw. nachholen und den Stand in der Karte zeigen (dauerhaft, auch nach 15 Minuten oder Neustart)
function homeRunOp(card, url, body, button) {
    const status = card.children('.hm-opstatus').length ? card.children('.hm-opstatus') : $('<div class="hm-opstatus hm-note"></div>').appendTo(card);
    status.text('Wird in Fusion Manage ausgeführt …');
    $.ajax({ url, method : 'POST', contentType : 'application/json', data : JSON.stringify(body) })
        .done(function(op) { homeShowOp(card, op); if(button && op.status === 'done') button.remove(); })
        .fail(function(xhr) {
            const r = xhr.responseJSON || {};
            const text = (r.error || ('Fehler ' + xhr.status)) + (r.missing ? ': ' + r.missing.map(function(m) { return m.title; }).join(', ') : '');
            status.text(text);
            if(homeLink) homeWhyButton({ link : homeLink, action : card.children('h3').first().text() || 'Vorgang', status : xhr.status, message : text }).appendTo(status);
            if(button) button.data('running', false).prop('disabled', false);
            card.find('[data-field]').prop('disabled', false);
        });
}

function homeShowOp(card, op) {
    const status = card.children('.hm-opstatus').length ? card.children('.hm-opstatus').empty() : $('<div class="hm-opstatus hm-note"></div>').appendTo(card);
    const labels = { done : 'Erledigt', created : 'Angelegt, noch nicht vollständig', linked : 'Angelegt und verknüpft, noch nicht vollständig', failed : 'Fehlgeschlagen', 'needs-review' : 'Bitte prüfen', creating : 'Unklar, ob angelegt', reserved : 'Noch nicht ausgeführt' };
    $('<span></span>').text(labels[op.status] || op.status).appendTo(status);
    if(op.link) $('<button type="button" class="hm-link"></button>').text('Öffnen').appendTo(status).on('click', function() { homeOpenItem(op.link); });
    if(op.message) $('<div></div>').text(op.message).appendTo(status);
    if(op.status === 'done') return;
    if(op.missing && op.missing.length) $('<div></div>').text('Offen: ' + op.missing.join(', ')).appendTo(status);
    if((op.link || homeLink) && op.message) homeWhyButton({ link : op.link || homeLink, action : op.title || card.children('h3').first().text() || 'Vorgang', message : op.message }).appendTo(status);
    $('<button type="button" class="hm-go"></button>').text('Nachholen').appendTo(status).on('click', function() {
        $(this).prop('disabled', true);
        homeRunOp(card, '/shell/actions/' + op.operationId + '/retry', {});
    });
    $('<button type="button" class="hm-link"></button>').text('Erledigt').attr('title', 'Nicht mehr anbieten; der Datensatz in Fusion Manage bleibt').appendTo(status).on('click', function() {
        $.post('/shell/actions/' + op.operationId + '/dismiss').done(function() { card.remove(); });
    });
}

// Offene Vorgänge (Teilerfolg, unklar) beim Laden anzeigen, damit "Nachholen" auch nach Neustart möglich ist
function homeLoadOpenOps() {
    $.get('/shell/actions').done(function(r) {
        $('#hm-log .hm-openop').remove();
        for(const op of (r && r.operations) || []) {
            const card = $('<section class="hm-acard hm-proposal hm-openop"></section>').appendTo('#hm-log');
            $('<h3></h3>').text('Offener Vorgang: ' + op.title).appendTo(card);
            homeShowOp(card, op);
        }
    });
}

// "Verwerfen" je Vorschlagskarte: Server sperrt den Vorschlag, die Karte wird ausgegraut
function homeAddDiscard(card, id, button) {
    $('<button type="button" class="hm-link hm-discard"></button>').text('Verwerfen').appendTo(card).on('click', function() {
        const link = $(this).prop('disabled', true);
        $.post('/agent/proposals/' + encodeURIComponent(id) + '/discard')
            .done(function() { card.addClass('hm-discarded'); button.remove(); link.remove(); card.find('input, select, textarea').prop('disabled', true); })
            .fail(function(xhr) { link.prop('disabled', false); $('<p class="hm-note"></p>').text((xhr.responseJSON || {}).error || 'Nicht möglich').appendTo(card); });
    });
}

function homeScrollLog() {
    const log = document.getElementById('hm-log');
    log.scrollTop = log.scrollHeight;
}


// ---------- Eigener API-Schlüssel (26.11.2026) ----------
// Der Schlüssel geht einmal per POST an den Server, das Eingabefeld wird sofort geleert; zurück kommen nur Anbieter,
// Modell und die letzten vier Zeichen. Gespeichert wird im Browser nichts.
function homeKeyRender(data) {
    data = data || {};
    const providers = data.providers || homeKeyRender.providers || [];
    homeKeyRender.providers = providers;
    const sel = $('#hm-key-provider');
    if(!sel.children().length) for(const p of providers)
        $('<option></option>').attr('value', p.id).prop('disabled', !p.ready).text(p.label + (p.ready ? '' : shellT(' – folgt', ' – coming'))).appendTo(sel);
    if(data.provider) sel.val(data.provider);
    const models = $('#hm-key-model').empty();
    for(const m of data.models || []) $('<option></option>').attr('value', m.id).text(m.name).appendTo(models);
    if(data.model) models.val(data.model);
    $('.hm-key-model-row').toggle(!!data.active);
    $('#hm-key-remove').toggle(!!data.active);
    $('#hm-key-input').attr('placeholder', data.active ? shellT('Neuen Schlüssel eingeben, um ihn zu ersetzen', 'Enter a new key to replace it') : 'sk-ant-…');
    $('#hm-nokey').toggleClass('hidden', !!(data.active || data.serverKey));
    $('#hm-key').text(data.active ? shellT('Eigener Schlüssel ', 'Own key ') + data.hint : shellT('API-Schlüssel', 'API key')).toggleClass('hm-key-on', !!data.active);
    if(data.active) $('#hm-key-status').text(shellT('Aktiv: Schlüssel endet auf ', 'Active: key ends with ') + data.hint.replace('…', '') + ', ' + shellT('Modell ', 'model ') + data.model + '.');
    else $('#hm-key-status').text(data.serverKey ? shellT('Ohne eigenen Schlüssel nutzt Harmonia den Schlüssel des Servers.', 'Without an own key Harmonia uses the server key.') : shellT('Harmonia braucht hier einen eigenen Schlüssel.', 'Harmonia needs an own key here.'));
}
function homeKeyOpen() {
    $('#hm-key-panel').removeClass('hidden'); $('#hm-key').attr('aria-expanded', 'true');
    $('#hm-key-input').trigger('focus');
}
function homeKeyClose() {
    $('#hm-key-input').val('');
    $('#hm-key-panel').addClass('hidden'); $('#hm-key').attr('aria-expanded', 'false'); $('#hm-gear').trigger('focus');
}
function homeKeyCall(method, url, body) {
    return fetch(url, { method, headers : { 'Content-Type' : 'application/json' }, body : body ? JSON.stringify(body) : undefined })
        .then(function(r) { return r.json().then(function(d) { if(!r.ok) throw new Error(d.error || ('Fehler ' + r.status)); return d; }); });
}
$(function() {
    if(!$('#hm-key').length) return;
    homeKeyCall('GET', '/agent/key').then(homeKeyRender).catch(function() {});
    $('#hm-key').on('click', function() { $('#hm-key-panel').hasClass('hidden') ? homeKeyOpen() : homeKeyClose(); });
    $('#hm-key-close').on('click', homeKeyClose);
    $('#hm-nokey-key').on('click', homeKeyOpen);
    $('#hm-key-panel').on('keydown', function(e) { if(e.key === 'Escape') homeKeyClose(); });
    $('#hm-key-input').on('keydown', function(e) { if(e.key === 'Enter') { e.preventDefault(); $('#hm-key-save').click(); } });
    $('#hm-key-save').on('click', function() {
        const key = $('#hm-key-input').val().trim();
        $('#hm-key-input').val('');                                   // nie länger als nötig im Formular
        if(!key) { $('#hm-key-status').text(shellT('Bitte einen Schlüssel eingeben.', 'Please enter a key.')); return; }
        $('#hm-key-status').text(shellT('Schlüssel wird geprüft …', 'Checking key …'));
        $('#hm-key-save').prop('disabled', true);
        homeKeyCall('POST', '/agent/key', { provider : $('#hm-key-provider').val(), key : key })
            .then(homeKeyRender).catch(function(e) { $('#hm-key-status').text(e.message); })
            .finally(function() { $('#hm-key-save').prop('disabled', false); });
    });
    $('#hm-key-model').on('change', function() {
        homeKeyCall('POST', '/agent/key/model', { model : $(this).val() }).then(homeKeyRender).catch(function(e) { $('#hm-key-status').text(e.message); });
    });
    $('#hm-key-remove').on('click', function() {
        homeKeyCall('DELETE', '/agent/key').then(function() { return homeKeyCall('GET', '/agent/key'); }).then(homeKeyRender).catch(function(e) { $('#hm-key-status').text(e.message); });
    });
});


// ---------- Gedächtnis je Nutzer (26.11.2026) ----------
// Harmonia schlägt Notizen nur vor (Karte "Merken?"); gespeichert wird mit dem Klick des Nutzers oder seiner eigenen Eingabe.
function homeMemCall(method, url, body) {
    return fetch(url, { method, headers : { 'Content-Type' : 'application/json' }, body : body ? JSON.stringify(body) : undefined })
        .then(function(r) { return r.json().then(function(d) { if(!r.ok) throw new Error(d.error || ('Fehler ' + r.status)); return d; }); });
}
function homeMemRender(data) {
    const on = !!(data && data.enabled);
    $('#hm-mem-on').prop('checked', on);
    $('.hm-mem-add').toggle(on);
    const list = $('#hm-mem-list').empty();
    const notes = (data && data.notes) || [];
    for(const n of notes) {
        const li = $('<li></li>').appendTo(list);
        $('<span></span>').text(n.text).appendTo(li);
        $('<button type="button" class="hm-link"></button>').text(shellT('Löschen', 'Delete')).attr('aria-label', shellT('Notiz löschen: ', 'Delete note: ') + n.text).appendTo(li)
            .on('click', function() { homeMemCall('DELETE', '/agent/memory/' + encodeURIComponent(n.id)).then(homeMemRender).catch(function(e) { $('#hm-mem-status').text(e.message); }); });
    }
    if(!notes.length) $('<li class="hm-note"></li>').text(shellT('Noch nichts gemerkt.', 'Nothing remembered yet.')).appendTo(list);
    $('#hm-mem').text(shellT('Gedächtnis', 'Memory') + (on ? (notes.length ? ' · ' + notes.length : '') : shellT(' (aus)', ' (off)')));
}
function homeMemOpen() {
    $('#hm-key-panel').addClass('hidden'); $('#hm-key').attr('aria-expanded', 'false');
    $('#hm-mem-panel').removeClass('hidden'); $('#hm-mem').attr('aria-expanded', 'true');
    $('#hm-mem-status').text('');
    homeMemCall('GET', '/agent/memory').then(homeMemRender).catch(function(e) { $('#hm-mem-status').text(e.message); });
    $('#hm-mem-input').trigger('focus');
}
function homeMemClose() { $('#hm-mem-panel').addClass('hidden'); $('#hm-mem').attr('aria-expanded', 'false'); $('#hm-gear').trigger('focus'); }

// Zahnrad: kleines Menü mit API-Schlüssel und Gedächtnis
$(function() {
    const menu = $('#hm-gear-menu'), gear = $('#hm-gear');
    const close = function() { menu.addClass('hidden'); gear.attr('aria-expanded', 'false'); };
    gear.on('click', function(e) { e.stopPropagation(); const open = menu.hasClass('hidden'); menu.toggleClass('hidden', !open); gear.attr('aria-expanded', String(open)); if(open) menu.children().first().trigger('focus'); });
    menu.on('click', 'button', close).on('keydown', function(e) {
        if(e.key === 'Escape') { close(); gear.trigger('focus'); }
        if(e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const items = menu.children('button'); const i = items.index(document.activeElement); items.eq((i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length).trigger('focus'); }
    });
    $(document).on('click', function(e) { if(!$(e.target).closest('#hm-gear-menu, #hm-gear').length) close(); });
});

function homeAddMemoryCard(p) {
    const card = $('<section class="hm-acard hm-proposal hm-memcard"></section>').appendTo('#hm-log');
    $('<h3></h3>').text(shellT('Merken?', 'Remember?')).appendTo(card);
    $('<p></p>').text(p.text).appendTo(card);
    const row  = $('<div class="hm-key-actions"></div>').appendTo(card);
    const save = $('<button type="button" class="hm-go"></button>').text(shellT('Merken', 'Remember')).appendTo(row);
    const drop = $('<button type="button" class="hm-link"></button>').text(shellT('Verwerfen', 'Discard')).appendTo(row);
    save.on('click', function() {
        save.prop('disabled', true);
        homeMemCall('POST', '/agent/memory', { text : p.text })
            .then(function(d) { homeMemRender(d); row.empty(); $('<span class="hm-note"></span>').text(shellT('Gemerkt. Unter „Gedächtnis“ jederzeit löschbar.', 'Remembered. Delete any time under "Memory".')).appendTo(row); })
            .catch(function(e) { save.prop('disabled', false); $('<p class="hm-error"></p>').text(e.message).appendTo(card); });
    });
    drop.on('click', function() { card.remove(); });
    homeScrollLog();
}

$(function() {
    if(!$('#hm-mem').length) return;
    $('#hm-mem').on('click', function() { $('#hm-mem-panel').hasClass('hidden') ? homeMemOpen() : homeMemClose(); });
    $('#hm-mem-close').on('click', homeMemClose);
    $('#hm-mem-panel').on('keydown', function(e) { if(e.key === 'Escape') homeMemClose(); });
    $('#hm-mem-input').on('keydown', function(e) { if(e.key === 'Enter') { e.preventDefault(); $('#hm-mem-save').click(); } });
    $('#hm-mem-save').on('click', function() {
        const text = $('#hm-mem-input').val().trim();
        if(!text) return;
        homeMemCall('POST', '/agent/memory', { text : text }).then(function(d) { $('#hm-mem-input').val(''); $('#hm-mem-status').text(''); homeMemRender(d); })
            .catch(function(e) { $('#hm-mem-status').text(e.message); });
    });
    $('#hm-mem-on').on('change', function() {
        const on = $(this).is(':checked');
        homeMemCall('POST', '/agent/memory/enabled', { enabled : on }).then(function(d) {
            homeMemRender(d);
            $('#hm-mem-status').text(on ? shellT('Gedächtnis ist an. Harmonia liest Ihre Notizen bei jeder Frage mit.', 'Memory is on. Harmonia reads your notes with every question.')
                                        : shellT('Gedächtnis ist aus. Ihre Notizen bleiben gespeichert, Harmonia liest sie nicht.', 'Memory is off. Your notes stay stored; Harmonia does not read them.'));
        }).catch(function(e) { $('#hm-mem-status').text(e.message); $('#hm-mem-on').prop('checked', !on); });
    });
    // Schlüssel- und Gedächtnis-Bereich nie gleichzeitig offen
    $('#hm-key').on('click', function() { if(!$('#hm-mem-panel').hasClass('hidden')) { $('#hm-mem-panel').addClass('hidden'); $('#hm-mem').attr('aria-expanded', 'false'); } });
    homeMemCall('GET', '/agent/memory').then(homeMemRender).catch(function() {});
});


// ---------- Startseite aus Bausteinen und Editor (docs/platform/PLAN-mein-dashboard.md, Stufe 1 bis 3) ----------
// Feste Bausteine sind die vorhandenen Abschnitte (data-block = id). Bausteine mit Einstellungen (Ansicht, Bericht, Notiz)
// dürfen mehrfach vorkommen und werden über uid geführt (data-block = uid). M = halbe Breite (zwei je Zeile), L = volle Breite.
// Gespeichert wird je Nutzer über /shell/home-layout; ohne eigenes Layout gilt der Standard des Mandanten bzw. die feste Anordnung.
const HOME_BLOCKS = {
    facts   : { de : 'Kennzahlen'                  , en : 'Key figures'             , sizes : ['L'] },
    urgent  : { de : 'Dringend für dich'           , en : 'Most urgent for you'     , sizes : ['M', 'L'] },
    changed : { de : 'Geändert seit letztem Besuch', en : 'Changed since last visit', sizes : ['M', 'L'] },
    recent  : { de : 'Zuletzt angesehen'           , en : 'Recently viewed'         , sizes : ['L', 'M'] },
    apps    : { de : 'Erweiterungen'               , en : 'Extensions'              , sizes : ['L', 'M'] },
    view    : { de : 'Ansicht eines Arbeitsbereichs', en : 'Workspace view'         , sizes : ['M', 'L'], multi : true },
    report  : { de : 'Bericht oder Diagramm'       , en : 'Report or chart'         , sizes : ['M', 'L'], multi : true },
    note    : { de : 'Notiz'                       , en : 'Note'                    , sizes : ['M', 'L'], multi : true },
    kpi     : { de : 'Kennzahl'                    , en : 'Key figure'              , sizes : ['S', 'M'], multi : true }
};
const HOME_UNITS = { S : 1, M : 2, L : 4 };   // Breite in Vierteln einer Zeile
let homeLayout = null, homeLayoutBefore = null, homeChartLib = null;
let homeLayoutInfo = { source : 'standard', team : null };   // Grundlage der Anordnung und Team (Stufe 4)
function homeLayoutAccept(r) {
    if(!r || !Array.isArray(r.blocks)) return;
    homeLayout = r.blocks;
    homeLayoutInfo = { source : r.source || 'standard', team : r.team || null };
    homeApplyLayout(homeLayout);
}
// Zeile im Editor: worauf die Startseite beruht; Teamleitung und Admins können die Team-Vorlage speichern
function homeEditBasis() {
    const t = homeLayoutInfo.team;
    const basis = { user : shellT('Dein eigenes Layout', 'Your own layout'), team : shellT('Team-Vorlage', 'Team template') + (t ? ' „' + t.name + '“' : ''),
                    tenant : shellT('Standard des Mandanten', 'Tenant default'), standard : shellT('Standard', 'Default') }[homeLayoutInfo.source] || '';
    $('#hm-edit-basis').text(shellT('Grundlage: ', 'Based on: ') + basis + (t && homeLayoutInfo.source !== 'team' ? shellT(' · Team: ', ' · Team: ') + t.name : ''));
    $('#hm-edit-team-save, #hm-edit-team-reset').toggle(!!(t && t.canEdit));
    $('#hm-edit-reset').text(t ? shellT('Auf Team-Vorlage zurücksetzen', 'Reset to team template') : shellT('Auf Standard zurücksetzen', 'Reset to default'));
}

const homeBlockKey = function(b) { return b.uid || b.id; };
function homeBlockName(b) { if(typeof b === 'string') b = { id : b }; return (b.cfg && b.cfg.title) || shellT(HOME_BLOCKS[b.id].de, HOME_BLOCKS[b.id].en); }
function homeBlockEl(key) { return $('[data-block="' + key + '"]').first(); }

// Inhalt eines Bausteins mit Einstellungen erzeugen (einmal je uid; Daten mit den Rechten des Nutzers)
function homeBlockBuild(b) {
    let el = homeBlockEl(b.uid);
    if(el.length) return el;
    el = $('<section class="hm-brief-box hm-block-dyn"></section>').attr('data-block', b.uid).appendTo('#hm-blocks-off');
    const head = $('<h2></h2>').text(homeBlockName(b)).appendTo(el);
    const body = $('<div class="hm-block-body"></div>').appendTo(el);
    if(b.id === 'note') { $('<p class="hm-note-text"></p>').text(b.cfg.text).appendTo(body); return el; }
    if(b.id === 'view') {
        const link = '/api/v3/workspaces/' + b.cfg.wsId + '/tableaus/' + b.cfg.viewId;
        $('<p class="hm-note"></p>').text(shellT('Wird geladen …', 'Loading …')).appendTo(body);
        $.get('/plm/tableau-data', { link : link, size : 8 }).done(function(r) {
            body.empty();
            const d = (r && !r.error && r.data) || {};
            if(d.total !== undefined) $('<span class="hm-apps-count"></span>').text(d.total).appendTo(head);
            const items = d.items || [];
            if(!items.length) return $('<p class="hm-note"></p>').text(r && r.error ? shellT('Ansicht nicht lesbar', 'View not readable') : shellT('Keine Einträge', 'No entries')).appendTo(body);
            const list = $('<ol class="hm-brief-list"></ol>').appendTo(body);
            for(const row of items) {
                const desc = (row.fields || []).find(function(f) { return f.id === 'DESCRIPTOR'; });
                const state = (row.fields || []).find(function(f) { return f.id === 'WF_CURRENT_STATE'; });
                const li = $('<li></li>').appendTo(list);
                $('<button type="button" class="hm-link"></button>').text((desc && desc.value) || row.item.link).appendTo(li).on('click', function() { homeOpenItem(row.item.link); });
                if(state && state.value) $('<span class="hm-note"></span>').text(typeof state.value === 'object' ? state.value.title : state.value).appendTo(li);
            }
        }).fail(function() { body.empty(); $('<p class="hm-note"></p>').text(shellT('Ansicht nicht lesbar', 'View not readable')).appendTo(body); });
        return el;
    }
    if(b.id === 'kpi') {
        // Kennzahl: Anzahl der Einträge einer gespeicherten Ansicht; ab dem Grenzwert rot (Rot nur für "jetzt handeln")
        el.addClass('hm-kpi');
        $('<button type="button" class="hm-info"></button>').text('?').appendTo(head)
            .attr('aria-label', shellT('Anzahl der Einträge der Ansicht „', 'Number of entries of the view “') + (b.cfg.title || '') + shellT('“ in Fusion Manage', '” in Fusion Manage') + (Number.isInteger(b.cfg.limit) ? shellT(', ab ' + b.cfg.limit + ' rot.', ', red from ' + b.cfg.limit + '.') : '.'));
        const value = $('<div class="hm-kpi-value"></div>').text('…').appendTo(body);
        if(Number.isInteger(b.cfg.limit)) $('<div class="hm-note"></div>').text(shellT('Rot ab ', 'Red from ') + b.cfg.limit).appendTo(body);
        $.get('/plm/tableau-data', { link : '/api/v3/workspaces/' + b.cfg.wsId + '/tableaus/' + b.cfg.viewId, size : 1 }).done(function(r) {
            const total = r && !r.error && r.data ? r.data.total : undefined;
            value.text(total === undefined ? '–' : Number(total).toLocaleString(shellLang() === 'en' ? 'en' : 'de'))
                 .toggleClass('hm-kpi-alarm', Number.isInteger(b.cfg.limit) && total >= b.cfg.limit)
                 .attr('title', total === undefined ? shellT('Ansicht nicht lesbar', 'View not readable') : '');
        }).fail(function() { value.text('–'); });
        return el;
    }
    if(b.id === 'report') {
        const id = 'hm-report-' + b.uid;
        $('<div class="hm-block-report"></div>').attr('id', id).appendTo(body);
        // Chart.js wie in der Berichte-App (views/apps/reports.pug), hier erst bei Bedarf geladen
        const draw = function() { if(typeof insertReport === 'function') insertReport(id, b.cfg.reportId); };
        if(typeof Chart !== 'undefined') draw();
        else { homeChartLib = homeChartLib || $.ajax({ url : 'https://cdn.jsdelivr.net/npm/chart.js', dataType : 'script', cache : true }); homeChartLib.always(draw); }
        return el;
    }
    return el;
}

function homeApplyLayout(blocks) {
    const empty = $('#hm-empty'), anchor = empty.children('.hm-brief-tip'), off = $('#hm-blocks-off');
    const keys = blocks.map(homeBlockKey);
    $('[data-block]').each(function() {
        const el = $(this), key = el.attr('data-block');
        el.removeClass('hm-size-S hm-size-M hm-size-L').find('.hm-block-tools').remove();
        if(el.hasClass('hm-block-dyn') && !keys.includes(key)) el.remove(); else el.appendTo(off);
    });
    empty.children('.hm-brief-grid').remove();
    // Zeilen aus Vierteln: S = 1, M = 2, L = 4; eine nicht volle Zeile verteilt sich auf die ganze Breite
    let row = null, used = 0;
    const closeRow = function() { if(row) row.css('grid-template-columns', 'repeat(' + used + ', minmax(0, 1fr))'); row = null; used = 0; };
    for(const b of blocks) {
        const el = (HOME_BLOCKS[b.id].multi ? homeBlockBuild(b) : homeBlockEl(b.id)).addClass('hm-size-' + b.size);
        const units = HOME_UNITS[b.size] || 4;
        if(units === 4) { closeRow(); el.css('grid-column', '').insertBefore(anchor); continue; }
        if(row && used + units > 4) closeRow();
        if(!row) row = $('<div class="hm-brief-grid hm-row"></div>').insertBefore(anchor);
        el.css('grid-column', 'span ' + units).appendTo(row);
        used += units;
    }
    closeRow();
    if(empty.hasClass('hm-editing')) homeEditDecorate();
    homeBalanceChips();
}

function homeLoadLayout() {
    $.get('/shell/home-layout').done(homeLayoutAccept);
}

// Werkzeuge je Baustein im Bearbeitungsmodus: nach oben, nach unten, Breite, entfernen
function homeEditDecorate(focus) {
    const add = $('#hm-edit-add').empty();
    for(const id of Object.keys(HOME_BLOCKS)) if(HOME_BLOCKS[id].multi || !homeLayout.some(function(b) { return b.id === id; }))
        $('<option></option>').attr('value', id).text(homeBlockName(id) + (HOME_BLOCKS[id].multi ? ' …' : '')).appendTo(add);
    homeLayout.forEach(function(b, i) {
        const key = homeBlockKey(b), el = homeBlockEl(key), name = homeBlockName(b);
        el.find('.hm-block-tools').remove();
        const tools = $('<div class="hm-block-tools" role="group"></div>').attr('aria-label', name).prependTo(el);
        const btn = function(act, text, label, disabled) {
            return $('<button type="button"></button>').attr({ 'data-act' : act, 'data-id' : key, 'aria-label' : label + ': ' + name, title : label }).text(text).prop('disabled', !!disabled).appendTo(tools);
        };
        btn('up', '↑', shellT('Nach oben', 'Move up'), i === 0);
        btn('down', '↓', shellT('Nach unten', 'Move down'), i === homeLayout.length - 1);
        const sizes = HOME_BLOCKS[b.id].sizes, next = sizes[(sizes.indexOf(b.size) + 1) % sizes.length];
        const sizeName = { S : shellT('Viertel', 'Quarter'), M : shellT('Halb', 'Half'), L : shellT('Ganz', 'Full') };
        if(sizes.length > 1) btn('size', sizeName[next], shellT('Breite: ', 'Width: ') + sizeName[next]);
        btn('remove', '✕', shellT('Entfernen', 'Remove'));
    });
    if(focus) { const f = $('.hm-block-tools button[data-act="' + focus.act + '"][data-id="' + focus.id + '"]'); (f.length && !f.prop('disabled') ? f : $('.hm-block-tools button[data-id="' + focus.id + '"]').not(':disabled').first()).trigger('focus'); }
}

// Einstellungen für einen neuen Baustein mit Einstellungen (Ansicht, Bericht, Notiz) in der Leiste abfragen
function homeEditConfig(type) {
    const box = $('#hm-edit-config').empty().removeClass('hidden');
    const done = function(cfg) {
        const b = { id : type, uid : type + '-' + Math.random().toString(36).slice(2, 10).padEnd(8, '0'), size : HOME_BLOCKS[type].sizes[0], cfg : cfg };
        homeLayout.push(b);
        box.addClass('hidden').empty();
        homeApplyLayout(homeLayout);
        homeEditDecorate({ act : 'up', id : b.uid });
        homeEditSay(homeBlockName(b) + shellT(' hinzugefügt (unten)', ' added (at the bottom)'));
    };
    const cancel = $('<button type="button" class="hm-link"></button>').text(shellT('Abbrechen', 'Cancel')).on('click', function() { box.addClass('hidden').empty(); $('#hm-edit-add').trigger('focus'); });
    const ok = $('<button type="button" class="hm-keep"></button>').text(shellT('Übernehmen', 'Apply')).prop('disabled', true);
    if(type === 'note') {
        const area = $('<textarea rows="2" maxlength="1000"></textarea>').attr('aria-label', shellT('Text der Notiz', 'Note text')).appendTo(box).on('input', function() { ok.prop('disabled', !area.val().trim()); });
        ok.on('click', function() { done({ text : area.val() }); });
        box.append(ok, cancel); area.trigger('focus'); return;
    }
    if(type === 'report') {
        const sel = $('<select></select>').attr('aria-label', shellT('Bericht', 'Report')).append($('<option value=""></option>').text(shellT('Berichte werden geladen …', 'Loading reports …'))).appendTo(box);
        $.get('/plm/reports').done(function(r) {
            const list = ((r && r.data && r.data.reportDefinitionList && r.data.reportDefinitionList.list) || []).slice().sort(function(a, b) { return String(a.name).localeCompare(String(b.name)); });
            sel.empty().append($('<option value=""></option>').text(shellT('Bericht wählen …', 'Choose report …')));
            for(const rep of list) $('<option></option>').attr('value', rep.id).text(rep.name + (rep.isChartReport ? shellT(' (Diagramm)', ' (chart)') : '')).appendTo(sel);
        });
        sel.on('change', function() { ok.prop('disabled', !sel.val()); });
        ok.on('click', function() { done({ reportId : Number(sel.val()), title : sel.find('option:selected').text().replace(/ \((Diagramm|chart)\)$/, '').slice(0, 120) }); });
        box.append(ok, cancel); sel.trigger('focus'); return;
    }
    // Ansicht und Kennzahl: erst Arbeitsbereich, dann gespeicherte Ansicht (Kennzahl zusätzlich "Rot ab")
    const ws = $('<select></select>').attr('aria-label', shellT('Arbeitsbereich', 'Workspace')).append($('<option value=""></option>').text(shellT('Arbeitsbereiche werden geladen …', 'Loading workspaces …'))).appendTo(box);
    const view = $('<select disabled></select>').attr('aria-label', shellT('Ansicht', 'View')).append($('<option value=""></option>').text(shellT('Ansicht wählen …', 'Choose view …'))).appendTo(box);
    $.get('/plm/workspaces', { useCache : true }).done(function(r) {
        const items = ((r && r.data && r.data.items) || []).slice().sort(function(a, b) { return String(a.title).localeCompare(String(b.title)); });
        ws.empty().append($('<option value=""></option>').text(shellT('Arbeitsbereich wählen …', 'Choose workspace …')));
        for(const w of items) $('<option></option>').attr('value', String(w.link).split('/').pop()).text(w.title).appendTo(ws);
    });
    ws.on('change', function() {
        view.prop('disabled', true).empty().append($('<option value=""></option>').text(shellT('Ansichten werden geladen …', 'Loading views …')));
        ok.prop('disabled', true);
        if(!ws.val()) return;
        $.get('/plm/tableaus', { wsId : ws.val() }).done(function(r) {
            const list = Array.isArray(r && r.data) ? r.data : [];
            view.empty().append($('<option value=""></option>').text(list.length ? shellT('Ansicht wählen …', 'Choose view …') : shellT('Keine gespeicherten Ansichten', 'No saved views')));
            for(const v of list) $('<option></option>').attr('value', String(v.link).split('/').pop()).text(v.title).appendTo(view);
            view.prop('disabled', !list.length);
        });
    });
    view.on('change', function() { ok.prop('disabled', !view.val()); });
    const limit = type === 'kpi' ? $('<input type="number" min="0" step="1">').attr({ 'aria-label' : shellT('Rot ab (optional)', 'Red from (optional)'), placeholder : shellT('Rot ab (optional)', 'Red from (optional)') }).appendTo(box) : null;
    ok.on('click', function() {
        const cfg = { wsId : Number(ws.val()), viewId : Number(view.val()), title : (type === 'kpi' ? view.find('option:selected').text() : ws.find('option:selected').text() + ': ' + view.find('option:selected').text()).slice(0, 120) };
        if(limit && limit.val() !== '' && Number.isInteger(Number(limit.val())) && Number(limit.val()) >= 0) cfg.limit = Number(limit.val());
        done(cfg);
    });
    box.append(ok, cancel); ws.trigger('focus');
}

function homeEditStart() {
    homeLayoutBefore = JSON.parse(JSON.stringify(homeLayout || []));
    if(!homeLayout) homeLayout = ['facts', 'urgent', 'changed', 'recent', 'apps'].map(function(id) { return { id : id, size : HOME_BLOCKS[id].sizes[0] }; });
    $('#hm-empty').addClass('hm-editing');
    $('#hm-edit-bar').removeClass('hidden');
    $('#hm-brief-edit').addClass('hidden');
    homeEditBasis();
    homeEditDecorate();
    $('#hm-edit-add').trigger('focus');
}

function homeEditEnd() {
    $('#hm-empty').removeClass('hm-editing');
    $('#hm-edit-bar').addClass('hidden');
    $('#hm-edit-config').addClass('hidden').empty();
    $('#hm-brief-edit').removeClass('hidden').trigger('focus');
    $('.hm-block-tools').remove();
}

function homeEditSay(text) { $('#hm-edit-live').text(text); }

$(function() {
    if(!$('#hm-brief-edit').length) return;
    $('<div id="hm-edit-config" class="hidden" role="group"></div>').attr('aria-label', shellT('Einstellungen des neuen Bausteins', 'Settings of the new block')).insertAfter('#hm-edit-bar');
    homeLoadLayout();
    $('#hm-brief-edit').on('click', homeEditStart);
    $('#hm-empty').on('click', '.hm-block-tools button', function() {
        const act = $(this).attr('data-act'), key = $(this).attr('data-id');
        const i = homeLayout.findIndex(function(b) { return homeBlockKey(b) === key; });
        if(i < 0) return;
        const name = homeBlockName(homeLayout[i]);
        if(act === 'up' && i > 0) { homeLayout.splice(i - 1, 0, homeLayout.splice(i, 1)[0]); homeEditSay(name + shellT(' nach oben verschoben', ' moved up')); }
        if(act === 'down' && i < homeLayout.length - 1) { homeLayout.splice(i + 1, 0, homeLayout.splice(i, 1)[0]); homeEditSay(name + shellT(' nach unten verschoben', ' moved down')); }
        if(act === 'size') {
            const sizes = HOME_BLOCKS[homeLayout[i].id].sizes;
            homeLayout[i].size = sizes[(sizes.indexOf(homeLayout[i].size) + 1) % sizes.length];
            homeEditSay(name + ': ' + ({ S : shellT('Viertelbreite', 'quarter width'), M : shellT('halbe Breite', 'half width'), L : shellT('volle Breite', 'full width') })[homeLayout[i].size]);
        }
        if(act === 'remove') { homeLayout.splice(i, 1); homeEditSay(name + shellT(' entfernt', ' removed')); }
        homeApplyLayout(homeLayout);
        homeEditDecorate(act === 'remove' ? null : { act : act, id : key });
        if(act === 'remove') $('#hm-edit-add').trigger('focus');
    });
    $('#hm-edit-add-go').on('click', function() {
        const id = $('#hm-edit-add').val();
        if(!id || !HOME_BLOCKS[id]) return;
        if(HOME_BLOCKS[id].multi) return homeEditConfig(id);
        homeLayout.push({ id : id, size : HOME_BLOCKS[id].sizes[0] });
        homeApplyLayout(homeLayout);
        homeEditDecorate({ act : 'up', id : id });
        homeEditSay(homeBlockName(id) + shellT(' hinzugefügt (unten)', ' added (at the bottom)'));
    });
    $('#hm-edit-cancel').on('click', function() { homeLayout = homeLayoutBefore; homeApplyLayout(homeLayout); homeEditEnd(); });
    $('#hm-edit-done').on('click', function() {
        const button = $(this).prop('disabled', true);
        $.ajax({ url : '/shell/home-layout', method : 'POST', contentType : 'application/json', data : JSON.stringify({ blocks : homeLayout }) })
            .done(function(r) { homeLayoutAccept(r); homeEditEnd(); })
            .fail(function(x) { homeEditSay((x.responseJSON && x.responseJSON.error) || shellT('Speichern fehlgeschlagen', 'Saving failed')); })
            .always(function() { button.prop('disabled', false); });
    });
    $('#hm-edit-reset').on('click', function() {
        $.ajax({ url : '/shell/home-layout', method : 'DELETE' }).done(function(r) { homeLayoutAccept(r); homeEditEnd(); });
    });
    // Team-Vorlage (nur Teamleitung und Admins; der Server prüft das noch einmal)
    $('<span id="hm-edit-basis" class="hm-note"></span>').insertAfter('#hm-edit-add-go');
    $('<button type="button" id="hm-edit-team-save" class="hm-keep"></button>').text(shellT('Als Team-Vorlage speichern', 'Save as team template')).hide().insertBefore('#hm-edit-reset')
        .on('click', function() {
            const t = homeLayoutInfo.team;
            if(!t || !window.confirm(shellT('Diese Anordnung als Vorlage für das Team „' + t.name + '“ speichern? Sie gilt für alle im Team ohne eigenes Layout.', 'Save this arrangement as template for team “' + t.name + '”? It applies to everyone in the team without an own layout.'))) return;
            $.ajax({ url : '/shell/home-layout/team', method : 'POST', contentType : 'application/json', data : JSON.stringify({ blocks : homeLayout }) })
                .done(function() { homeEditSay(shellT('Team-Vorlage gespeichert.', 'Team template saved.')); $('#hm-edit-basis').text(shellT('Team-Vorlage „', 'Team template “') + t.name + shellT('“ gespeichert', '” saved')); })
                .fail(function(x) { homeEditSay((x.responseJSON && x.responseJSON.error) || shellT('Speichern fehlgeschlagen', 'Saving failed')); });
        });
    $('<button type="button" id="hm-edit-team-reset" class="hm-link"></button>').text(shellT('Team-Vorlage entfernen', 'Remove team template')).hide().insertBefore('#hm-edit-reset')
        .on('click', function() {
            const t = homeLayoutInfo.team;
            if(!t || !window.confirm(shellT('Team-Vorlage „' + t.name + '“ entfernen? Das Team sieht dann wieder den Standard.', 'Remove team template “' + t.name + '”? The team will see the default again.'))) return;
            $.ajax({ url : '/shell/home-layout/team', method : 'DELETE' }).done(function(r) { homeLayoutAccept(r); homeEditBasis(); homeEditSay(shellT('Team-Vorlage entfernt.', 'Team template removed.')); });
        });
    $('#hm-edit-bar, #hm-edit-config').on('keydown', function(e) { if(e.key === 'Escape') $('#hm-edit-cancel').click(); });
});


// ---------- Formulare in eingebetteten Erweiterungen vorbefüllen (PLAN-vorbefuellen.md V2) ----------
// Nur Felder des Frameworks (.field-value.field-editable[data-id]); Verweis- und Suchauswahlfelder nicht (eigene Suche des Frameworks).
// Eingetragen wird erst mit "Eintragen"; gespeichert nur mit dem Knopf des Formulars selbst – den klickt Harmonia nie.
function homeFormFieldInfo(e) {
    // e = Wert-Element des Frameworks (.field-value.field-editable[data-id]); Feld = umgebendes .field mit .field-label
    const field = e.closest('.field') || e;
    const input = e.querySelector('textarea, select, input:not([type=hidden])');
    const label = ((field.querySelector('.field-label') || {}).textContent || e.getAttribute('data-title') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const lookup = /field-type-(single-select|multi-select|filtered|image|radio|linking)/.test(e.className) || !!e.querySelector('.picklist-controls, .filtered-picklist-options');
    const secret = (input && input.type === 'password') || /passw|kennwort|secret|token|api[_ -]?key|credential/i.test((e.getAttribute('data-id') || '') + ' ' + label);
    let kind = 'nicht vorbefüllbar';
    if(secret) kind = 'Zugangsdaten (nicht vorbefüllbar)';
    else if(lookup) kind = 'Suchauswahl (nicht vorbefüllbar)';
    else if(input) kind = input.tagName === 'TEXTAREA' ? 'Text mehrzeilig' : input.tagName === 'SELECT' ? 'Auswahl' : input.type === 'checkbox' ? 'Kästchen' : (input.type === 'date' || /field-type-date/.test(e.className)) ? 'Datum' : (input.type === 'number' || /field-type-(integer|float|money|decimal)/.test(e.className)) ? 'Zahl' : 'Text';
    const empty = !input || (input.type === 'checkbox' ? !input.checked : !String(input.value || '').trim());
    return { id : e.getAttribute('data-id'), field : field, label : label, kind : kind, required : field.classList.contains('required') || e.classList.contains('required'), empty : empty, input : kind.indexOf('nicht') < 0 ? input : null };
}

function homeFormFill(fields) {
    let d; try { d = document.getElementById('hm-embed-frame').contentDocument; } catch(e) { d = null; }
    const result = { filled : [], skipped : [] };
    if(!d || $('#hm-embed').hasClass('hidden')) { result.skipped = fields.map(function(f) { return { fieldId : f.fieldId, why : shellT('keine Erweiterung offen', 'no extension open') }; }); return result; }
    const w = d.defaultView;
    for(const f of fields) {
        const e = [...d.querySelectorAll('.field-value.field-editable[data-id="' + String(f.fieldId).replace(/[^A-Z0-9_]/gi, '') + '"]')].find(function(x) { return x.offsetParent !== null; });
        if(!e) { result.skipped.push({ fieldId : f.fieldId, why : shellT('Feld nicht im offenen Formular', 'field not in the open form') }); continue; }
        const info = homeFormFieldInfo(e), input = info.input;
        if(!input) { result.skipped.push({ fieldId : f.fieldId, label : info.label, why : shellT('Suchauswahl, bitte selbst wählen', 'lookup field, please choose yourself') }); continue; }
        const v = f.value;
        if(input.type === 'checkbox') input.checked = v === true || /^(true|ja|yes|1)$/i.test(String(v));
        else if(input.tagName === 'SELECT') {
            const want = String(v).trim().toLowerCase();
            const opt = [...input.options].find(function(o) { return o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want; });
            if(!opt) { result.skipped.push({ fieldId : f.fieldId, label : info.label, why : shellT('Wert nicht in der Auswahl', 'value not in the list') }); continue; }
            input.value = opt.value;
        } else input.value = String(v);
        for(const type of ['input', 'change']) input.dispatchEvent(new w.Event(type, { bubbles : true }));
        if(w.jQuery) w.jQuery(input).trigger('change');
        info.field.classList.add('shell-prefilled');
        info.field.setAttribute('title', shellT('Von Harmonia vorgeschlagen – bitte prüfen', 'Suggested by Harmonia – please check'));
        result.filled.push({ fieldId : f.fieldId, label : info.label });
    }
    return result;
}

function homeAddFormFill(p) {
    const card = $('<section class="hm-acard hm-proposal hm-formfill"></section>').appendTo('#hm-log');
    $('<h3></h3>').text(shellT('Formular vorbefüllen?', 'Prefill form?')).appendTo(card);
    if(p.reason) $('<p></p>').text(p.reason).appendTo(card);
    const list = $('<dl class="hm-formfill-list"></dl>').appendTo(card);
    const labelOf = function(id) {   // Beschriftung aus dem offenen Formular, sonst die Feld-ID
        try { const e = document.getElementById('hm-embed-frame').contentDocument.querySelector('.field-value.field-editable[data-id="' + String(id).replace(/[^A-Z0-9_]/gi, '') + '"]'); return e ? homeFormFieldInfo(e).label : ''; } catch(x) { return ''; }
    };
    for(const f of p.fields || []) { $('<dt></dt>').text(f.label || labelOf(f.fieldId) || f.fieldId).appendTo(list); $('<dd></dd>').text(typeof f.value === 'boolean' ? (f.value ? shellT('ja', 'yes') : shellT('nein', 'no')) : String(f.value)).appendTo(list); }
    $('<p class="hm-note"></p>').text(shellT('Trägt die Werte in das offene Formular der Erweiterung ein. Gespeichert wird erst mit dem Knopf im Formular.', 'Enters the values into the open form of the extension. Nothing is saved until you use the button in the form.')).appendTo(card);
    const row  = $('<div class="hm-key-actions"></div>').appendTo(card);
    const go   = $('<button type="button" class="hm-go"></button>').text(shellT('Eintragen', 'Fill in')).appendTo(row);
    $('<button type="button" class="hm-link"></button>').text(shellT('Verwerfen', 'Discard')).appendTo(row).on('click', function() { card.remove(); });
    go.on('click', function() {
        const r = homeFormFill(p.fields || []);
        row.empty();
        $('<p class="hm-note"></p>').text(shellT(r.filled.length + ' Felder eingetragen und markiert; bitte prüfen und im Formular speichern.', r.filled.length + ' fields filled and marked; please check and save in the form.')).appendTo(card);
        if(r.skipped.length) $('<p class="hm-note hm-warn-text"></p>').text(shellT('Nicht eingetragen: ', 'Not filled: ') + r.skipped.map(function(s) { return (s.label || s.fieldId) + ' (' + s.why + ')'; }).join('; ')).appendTo(card);
    });
    homeScrollLog();
}


// Abschnitt "Harmonia Memory" in den Details: kurze Erklärung per "?" (Hook des Frameworks nach dem Aufbau der Details)
function insertDetailsDone(id) { if(id === 'details') homeWatchMemorySection(); }
function insertDetailsDataDone(id) { if(id === 'details') homeWatchMemorySection(); }
// Abschnitte entstehen nach den Daten: kurz beobachten und den Abschnitt markieren, sobald er da ist
function homeWatchMemorySection() {
    const box = document.getElementById('details-content');
    if(!box) return;
    homeMarkMemorySection();
    const obs = new MutationObserver(homeMarkMemorySection);
    obs.observe(box, { childList : true, subtree : true });
    setTimeout(function() { obs.disconnect(); }, 8000);
}
function homeMarkMemorySection() {
    $('#details-content .section').filter(function() { return /Harmonia Memory/i.test($(this).text()); }).each(function() {
        if($(this).find('.hm-info').length) return;
        $('<button type="button" class="hm-info"></button>').text('?').appendTo(this)
            .attr('aria-label', shellT('Zusammenfassung zum Item, für alle sichtbar, die das Item sehen. Harmonia schreibt sie nur per Vorschlag und Klick.', 'Summary of the item, visible to everyone who can see the item. Harmonia only writes it via proposal and click.'))
            .on('click keydown', function(e) { e.stopPropagation(); });   // Klick klappt den Abschnitt nicht zu
    });
}


// ---------- Startseite von Harmonia vorgeschlagen (PLAN-mein-dashboard.md Stufe 5) ----------
// Karte mit den Bausteinen; "Im Editor öffnen" zeigt den Vorschlag im Startseiten-Editor, gespeichert wird erst mit "Fertig".
function homeAddLayoutCard(p) {
    const card = $('<section class="hm-acard hm-proposal hm-layoutcard"></section>').appendTo('#hm-log');
    $('<h3></h3>').text(shellT('Startseite vorschlagen?', 'Suggested start page')).appendTo(card);
    if(p.reason) $('<p></p>').text(p.reason).appendTo(card);
    const size = { S : shellT('Viertel', 'quarter'), M : shellT('halb', 'half'), L : shellT('ganz', 'full') };
    const list = $('<ol class="hm-layout-list"></ol>').appendTo(card);
    for(const b of p.blocks || []) $('<li></li>').text(homeBlockName(b) + ' · ' + (size[b.size] || b.size)).appendTo(list);
    const row = $('<div class="hm-key-actions"></div>').appendTo(card);
    $('<button type="button" class="hm-go"></button>').text(shellT('Im Editor öffnen', 'Open in editor')).appendTo(row).on('click', function() {
        if($('#hm-empty').hasClass('hidden')) homeShowStart();
        if(!$('#hm-empty').hasClass('hm-editing')) homeEditStart();
        homeLayout = JSON.parse(JSON.stringify(p.blocks || []));
        homeApplyLayout(homeLayout);
        homeEditDecorate();
        homeEditSay(shellT('Vorschlag von Harmonia im Editor – „Fertig“ speichert, „Abbrechen“ verwirft.', 'Harmonia’s suggestion in the editor – “Done” saves, “Cancel” discards.'));
        $('#hm-edit-basis').text(shellT('Grundlage: Vorschlag von Harmonia (noch nicht gespeichert)', 'Based on: Harmonia’s suggestion (not saved yet)'));
    });
    $('<button type="button" class="hm-link"></button>').text(shellT('Verwerfen', 'Discard')).appendTo(row).on('click', function() { card.remove(); });
    homeScrollLog();
}


// ---------- Schnellhilfe ohne KI (PLAN-mini-assistenz.md 0b) ----------
// Wenn Harmonia keinen Schlüssel hat: passende Bedienelemente bzw. Erweiterungen per Stichwortsuche (mit kleiner Synonymliste)
// und die Kurzanleitung der Erweiterung. Verlässlich, sofort, ohne Modell; erfindet nichts, zeigt nur, was da ist.
const HOME_QUICK_SYNONYMS = {
    lege : ['neu', 'anleg', 'new', 'creat'], anleg : ['neu', 'anleg', 'erstell', 'new', 'creat', 'hinzu', 'add'], erstel : ['neu', 'anleg', 'erstell', 'new', 'creat'], neues : ['neu', 'new'],
    such : ['such', 'filter', 'search', 'find'], finde : ['such', 'filter', 'search', 'find'], filter : ['filter', 'such'],
    überf : ['aufmerksam', 'fällig', 'overdue', 'due'], verspä : ['aufmerksam', 'fällig', 'overdue'], fällig : ['fällig', 'due', 'aufmerksam'],
    export : ['export', 'download', 'herunter'], herunt : ['export', 'download', 'herunter'], lösch : ['lösch', 'delete', 'entfern'],
    speich : ['speich', 'save'], status : ['status'], liefer : ['liefer', 'supplier'], diagr : ['diagramm', 'chart'], bester : ['bester', 'best']
};
const HOME_QUICK_STOP = ['ein', 'der', 'die', 'das', 'den', 'dem', 'des', 'und', 'für', 'mit', 'auf', 'aus', 'was', 'wie', 'kann', 'ich', 'finde', 'sehe', 'wird', 'eine', 'einen', 'einem', 'diese', 'dieser', 'hier', 'bitte', 'what', 'where', 'show'];

function homeQuickStems(question) {
    const stems = new Set();
    for(const w of String(question).toLowerCase().match(/[a-zäöüß]{3,}/g) || []) {
        if(HOME_QUICK_STOP.includes(w)) continue;
        const s = w.slice(0, 6);
        stems.add(w.slice(0, 5));
        for(const key of Object.keys(HOME_QUICK_SYNONYMS)) if(s.indexOf(key) === 0 || w.indexOf(key) === 0) HOME_QUICK_SYNONYMS[key].forEach(function(x) { stems.add(x); });
    }
    return [...stems];
}

async function homeQuickHelp(question) {
    const stems = homeQuickStems(question);
    const score = function(text) { const t = String(text).toLowerCase(); return stems.reduce(function(n, s) { return n + (t.indexOf(s) >= 0 ? 1 : 0); }, 0); };
    const lines = [];
    let guide = '';
    if(!$('#hm-embed').hasClass('hidden')) {
        // Geöffnete Erweiterung: Knöpfe, Felder, Überschriften aus dem Bildschirmauszug
        const snap = homeEmbedSnapshot();
        const kinds = { 'Knopf' : shellT('Knopf', 'button'), 'Feld' : shellT('Feld', 'field'), 'Überschrift' : shellT('Bereich', 'section') };
        const reload = /neu laden|reload|refresh|aktualisier/i, asksReload = /lad|aktual|refresh/i.test(question);   // Neu-laden-Knöpfe nur auf Nachfrage
        const hits = String(snap.text || '').split('\n').map(function(l) { const m = /^(Knopf|Feld|Überschrift)(?: \(aus\))?: (.+)$/.exec(l); return m ? { kind : m[1], name : m[2].trim(), s : score(m[2]) } : null; })
            .filter(function(h) { return h && h.s > 0 && !/^\d+$/.test(h.name) && (asksReload || !reload.test(h.name)); }).sort(function(a, b) { return (b.s - a.s) || ((a.kind === 'Knopf' ? 0 : 1) - (b.kind === 'Knopf' ? 0 : 1)); });
        const seen = new Set();
        for(const h of hits) { if(seen.has(h.name.toLowerCase()) || lines.length >= 6) continue; seen.add(h.name.toLowerCase()); lines.push('- **' + h.name + '** (' + kinds[h.kind] + ')'); }
        try { const r = await $.get('/agent/app-guide', { route : snap.route }); guide = (r && r.text) || ''; } catch(e) { guide = ''; }
    } else if($('#hm-item').hasClass('hidden')) {
        // Startseite: passende Erweiterungen (Name und Kurzbeschreibung, deutsch wie auf dem Bildschirm)
        const apps = [];
        const walk = function(node) { if(Array.isArray(node)) return node.forEach(walk); if(!node || typeof node !== 'object') return; if((node.url || node.link) && node.title) apps.push(node); for(const k of Object.keys(node)) if(typeof node[k] === 'object') walk(node[k]); };
        walk(typeof menu !== 'undefined' ? menu : []);
        apps.map(function(a) { const sub = $('<div>').html(a.subtitle || '').text(); return { name : shellName(a.title), s : score(a.title + ' ' + shellName(a.title) + ' ' + sub + ' ' + homeDe(sub)) }; })
            .filter(function(a) { return a.s > 0; }).sort(function(a, b) { return b.s - a.s; }).slice(0, 5)
            .forEach(function(a) { lines.push('- **' + a.name + '**'); });
    }
    const answer = $('<div class="hm-msg hm-msg-assistant hm-msg-quick"></div>').appendTo('#hm-log');
    const body = lines.length ? shellT('Passend zu deiner Frage:', 'Matching your question:') + '\n' + lines.join('\n')
        : (!$('#hm-item').hasClass('hidden') && $('#hm-embed').hasClass('hidden') ? shellT('Zu Items kann ich ohne KI nichts auswerten.', 'Without AI I cannot analyse items.') : shellT('Dazu finde ich hier nichts Passendes.', 'I find nothing matching here.'));
    homeAppendText(answer, body + (guide ? '\n\n' + shellT('Kurzanleitung:', 'Quick guide:') + '\n' + guide : ''));
    const foot = $('<p class="hm-cite"></p>').text(shellT('Schnellhilfe ohne KI. Ausführliche Antworten gibt Harmonia mit API-Schlüssel. ', 'Quick help without AI. Harmonia gives detailed answers with an API key. ')).appendTo(answer);
    $('<button type="button" class="hm-link"></button>').text(shellT('Schlüssel hinterlegen', 'Add key')).appendTo(foot).on('click', homeKeyOpen);
}
