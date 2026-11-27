// Forma-Issues (früher ACC): Problemberichte mit Forma-Verknüpfung (Feld ACC_ISSUE_ID), nur lesend.
// Bewertung und Empfehlung macht Harmonia (Werkzeuge get_forma_issue_analysis / get_forma_issue_portfolio), PLAN-integration Schritt 5.
let formaSelected = null;   // { link, issue, project } des gewählten Problemberichts

$(document).ready(function() {

    insertMenu();

    $('#toggle-details').click(function() {
        $('body').toggleClass('no-details');
        $(this).toggleClass('toggle-off').toggleClass('toggle-on').toggleClass('filled');
    });
    $('#open-fusion').click(function() { if(formaSelected) openItemByLink(formaSelected.link); });
    $('#open-forma').click(function() {
        if(!formaSelected || !formaSelected.issue || !formaSelected.project) return;
        window.open(config.issueUrl.replace('{project}', encodeURIComponent(formaSelected.project.replace(/^b\./, ''))).replace('{issue}', encodeURIComponent(formaSelected.issue)), '_blank', 'noopener');
    });

    insertResults(common.workspaceIds.problemReports, [{ field : 'ACC_ISSUE_ID', type : 0, comparator : 21, value : '' }], {
        id                 : 'list',
        headerLabel        : 'Forma Issues',
        layout             : 'table',
        search             : true,
        reload             : true,
        counters           : true,
        searchReturnFields : config.fields,
        onClickItem        : function(elemClicked) { formaOpen(elemClicked.attr('data-link')); }
    });

    if(!isBlank(urlParameters.link)) formaOpen(urlParameters.link);

});

// Beim Laden einmal prüfen, ob Forma zur Verfügung steht (am ersten verknüpften Problembericht), sonst oben sagen,
// dass die Forma-Angaben fehlen; Liste und Fusion-Manage-Daten bleiben nutzbar.
function insertResultsDataDone(id) {
    if(id !== 'list' || insertResultsDataDone.checked) return;
    const link = $('#list-content .content-item').first().attr('data-link');
    if(isBlank(link)) return;
    insertResultsDataDone.checked = true;
    $.get('/forma/issue', { link : link }).fail(formaNote);
}
function formaNote(xhr) {
    const r    = xhr.responseJSON || {};
    const note = $('#forma-note').empty().removeClass('hidden');
    const text = r.login ? (r.enabled ? 'Not signed in to Forma. Fusion Manage data remains available.' : 'Forma sign-in is not set up. Fusion Manage data remains available.')
               : r.access === false ? 'Forma not available: no access (app in the Forma account? project member?). Fusion Manage data remains available.'
               : 'Forma is not reachable at the moment. Fusion Manage data remains available.';
    $('<span></span>').text(text).attr('title', text).appendTo(note);
    if(r.login && r.enabled) $('<div class="button" id="forma-login"></div>').text('Sign in to Forma').appendTo(note).click(formaLogin);
    $('body').addClass('forma-note');
}
// Anmeldung im eigenen Fenster (Autodesk zeigt sich nicht im iframe); zurück im Fenster neu prüfen
function formaLogin() {
    window.open('/forma/login', 'forma-login');
    $(window).one('focus', function() {
        $('#forma-note').addClass('hidden'); $('body').removeClass('forma-note');
        insertResultsDataDone.checked = false; insertResultsDataDone('list');
        if(formaSelected) formaLive(formaSelected.link);
    });
}

function formaOpen(link) {
    if(isBlank(link)) return;
    formaSelected = { link : link };
    if(typeof shellSetContext === 'function') shellSetContext(link);   // Harmonia und "Weiterarbeiten in …" folgen dem Problembericht
    $('#open-fusion').removeClass('hidden');
    $('#open-forma').addClass('hidden');
    if($('body').hasClass('no-details')) $('#toggle-details').click();
    formaLive(link);
    insertDetails(link, { id : 'details', headerLabel : 'Problem Report', editable : false, expandSections : ['Header', 'Related ACC Issue', 'Status'], collapseContents : true });
    $.get('/plm/details', { link : link }, function(response) {
        if(!formaSelected || formaSelected.link !== link || response.error) return;   // späte Antwort zu älterer Auswahl
        formaSelected.issue   = getSectionFieldValue(response.data.sections, 'ACC_ISSUE_ID', '');
        formaSelected.project = getSectionFieldValue(response.data.sections, 'ACC_PROJECT_ID', '');
        $('#header-subtitle').text(response.data.title || '');
        $('#open-forma').toggleClass('hidden', !formaSelected.issue || !formaSelected.project);
    });
}

// Angaben direkt aus Forma (Route /forma/issue, mit der Anmeldung des Nutzers); Texte nur als Text einfügen
function formaLive(link) {
    const box = $('#forma-fields').empty();
    const row = function(label, value) {
        if(isBlank(value)) return;
        $('<div class="field"></div>').appendTo(box)
            .append($('<div class="field-label"></div>').text(label))
            .append($('<div class="field-value field-readonly"></div>').text(value));
    };
    const date = function(v) { return v ? new Date(v).toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE') : '–'; };
    row('Forma', 'Loading from Forma …');
    $.get('/forma/issue', { link : link }).done(function(r) {
        if(!formaSelected || formaSelected.link !== link) return;   // späte Antwort zu älterer Auswahl
        box.empty();
        if(!r.linked) return row('Forma', 'Not linked to a Forma issue');
        const f = r.forma;
        row('Issue', '#' + f.displayId + ' ' + (f.title || ''));
        row('Status', f.status);
        row('Description', f.description || '–');
        row('Due Date', date(f.dueDate));
        row('Assigned', f.assigned ? 'yes' : 'no');
        row('Location', f.location);
        row('Root Cause', f.rootCause);
        row('Created', date(f.createdAt));
        row('Comments', f.comments ? String(f.comments) : null);
    }).fail(function(xhr) {
        if(!formaSelected || formaSelected.link !== link) return;
        box.empty();
        row('Forma', (xhr.responseJSON && xhr.responseJSON.error) || 'Forma not reachable');
    });
}
