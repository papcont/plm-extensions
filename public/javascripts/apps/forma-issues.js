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

function formaOpen(link) {
    if(isBlank(link)) return;
    formaSelected = { link : link };
    if(typeof shellSetContext === 'function') shellSetContext(link);   // Harmonia und "Weiterarbeiten in …" folgen dem Problembericht
    $('#open-fusion').removeClass('hidden');
    $('#open-forma').addClass('hidden');
    if($('body').hasClass('no-details')) $('#toggle-details').click();
    insertDetails(link, { id : 'details', headerLabel : 'Problem Report', editable : false, expandSections : ['Header', 'Related ACC Issue', 'Status'], collapseContents : true });
    $.get('/plm/details', { link : link }, function(response) {
        if(!formaSelected || formaSelected.link !== link || response.error) return;   // späte Antwort zu älterer Auswahl
        formaSelected.issue   = getSectionFieldValue(response.data.sections, 'ACC_ISSUE_ID', '');
        formaSelected.project = getSectionFieldValue(response.data.sections, 'ACC_PROJECT_ID', '');
        $('#header-subtitle').text(response.data.title || '');
        $('#open-forma').toggleClass('hidden', !formaSelected.issue || !formaSelected.project);
    });
}
