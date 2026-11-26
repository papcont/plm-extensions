let links                    = {};
let workspaces               = [];
let completionEvents         = { landing : false, viewer : false, mcad : false, ecad : false, grids : 0 };
let paramsDetails            = {};
let pendingGridSaveProcesses = 0;
let mcadParts                = [];
let ecadParts                = [];
let assignRow                = null;   // grid row waiting for a click in the viewer (assignViewerInstance)
let contextSections          = [];     // details of the equipment (project fields for the usage list on the items)
let pbomParts                = [];     // Process BOM rows as loaded (current value of the BMK field Ref Des)


// TODO : Cross Highlight
// TODO : Select in Viewer


$(document).ready(function() {

    setApplicationLabels();
    setUIEvents();
    enableKeyboard();
    insertMenu();

    workspaces = config.mappingTables.types;

    paramsDetails             = config.appAlignment.panels.itemDetails;
    paramsDetails.id          = 'details';
    paramsDetails.headerLabel = paramsDetails.headerLabel || 'descriptor';       

    let requests  = [ $.get('/services/chrome') ];
    let syncTHRow = $('#mcad-sync-throw');
    let index     = 0;

    for(let workspace of workspaces) {

        workspace.index = index;
        workspace.id    = 'table-' + index++;
        
        requests.push($.get('/plm/grid-columns', { wsId : workspace.workspaceId, useCache : true }));

        $('<th></th>').appendTo(syncTHRow)
            .addClass('sync-column')
            .css('background', colors.list[workspace.colorIndex])
            .css('width', 520 / workspaces.length)
            .html(workspace.label);  

        $('<td></td>').addClass('sync-column').appendTo($('#mcad-sync-matches'));
        $('<td></td>').addClass('sync-column').appendTo($('#mcad-sync-update'));
        $('<td></td>').addClass('sync-column').appendTo($('#mcad-sync-new'));
        $('<td></td>').addClass('sync-column').appendTo($('#mcad-sync-mismatch'));

    }    

    getFeatureSettings('mebom', requests, function(responses) {

        dataContextMenu = responses[0];

        for(let index = 1; index < responses.length; index++) {
            workspaces[index - 1].columns = responses[index].data.fields;
        }
               
        if(urlParameters.link === '') setLandingPage();
        else openItem(urlParameters.link);

    });

});


// Set UI controls
function setApplicationLabels() {

    $('#header-title').html(config.appAlignment.labels.appTitle || 'M/E Alignment');
    $('#mcad-sync-title'  ).html(config.appAlignment.labels.syncMCAD || 'Synchronize Mechanical BOM');

}
function setUIEvents() {

    // Header Toolbar Buttons
    $('#home').click(function(e) {
        let goHome = function() {
            updateURLLink();
            setLandingPage();
            removeContextMenuEntries();
            $('body').removeClass('screen-main').addClass('screen-landing');
            $('#header-subtitle').html('').addClass('hidden');
        };
        if(!hasPendingChanges()) { goHome(); return; }
        showConfirmationDialog({
            idParent  : 'main',
            title     : 'Unsaved changes',
            message   : 'The instance lists or the Process BOM contain changes that are not saved in PLM yet. Leave and discard them?',
            labelY    : 'Discard changes',
            labelN    : 'Stay',
            onConfirm : goHome
        });
    });
    window.addEventListener('beforeunload', function(e) {
        if(!hasPendingChanges()) return;
        e.preventDefault();
        e.returnValue = '';
    });

    // Center column: step tabs (1 instance lists, 2 Process BOM) and viewer on / off
    $('.center-tab').click(function() {
        showCenter($(this).attr('data-center'));
    }).keydown(function(e) {
        if((e.key === 'Enter') || (e.key === ' ')) { e.preventDefault(); $(this).click(); }
    });
    $('#toggle-viewer').click(function() {
        $('body').toggleClass('no-viewer');
        $(this).toggleClass('toggle-on');
        viewerResize(200);
    });

    // Save buttons show the number of pending changes and are only highlighted when there is something to save
    $('#main').on('change input click drop', '#grids, #pbom', function() { setTimeout(updateSaveStates, 0); });
    $('#excel-export').click(function(e) {
        e.stopPropagation();
        if($(this).hasClass('disabled')) return;

        $('#overlay').show();

        let sheets = [];

        for(let workspace of workspaces) {
            sheets.push({ 
                type      : 'grid',
                link      : workspace.link,
                name      : workspace.label,
                color     : colors.list[workspace.colorIndex].split('#')[1],
                fieldsIn  : workspace.exportFieldsIn || workspace.fieldsIn || [],
                fieldsEx  : workspace.fieldsEx || [],
                colWidths : []
            });
        }

        $.post('/plm/excel-export', {
            fileName   : config.exportFileName + ' ' + urlParameters.title.split(' - ')[0] + '.xlsx',
            sheets     : sheets
        }, function(response) {
            $('#overlay').hide();
            if(response.error) { showErrorMessage('Excel Export', 'The export failed: ' + (response.message || 'please reload the page and sign in again.')); return; }
            document.getElementById('frame-download').src = document.location.origin + '/' + response.data.fileUrl;
        }).fail(function() {
            $('#overlay').hide();
            showErrorMessage('Excel Export', 'The export failed, please reload the page and sign in again.');
        });
        
    });
    $('#toggle-mcad').click(function(e) {
        e.stopPropagation();
        $('body').toggleClass('no-mcad');
        $(this).toggleClass('toggle-on');
        viewerResize(200);
    });
    // Details and E-BOM share the right column: showing one hides the other, the center keeps its width
    $('#toggle-ecad').click(function(e) {
        e.stopPropagation();
        $('body').toggleClass('no-ecad');
        $(this).toggleClass('toggle-on');
        if(!$('body').hasClass('no-ecad')) { $('body').addClass('no-details'); $('#toggle-details').removeClass('toggle-on'); }
        viewerResize(200);
    });
    $('#toggle-details').click(function(e) {
        e.stopPropagation();
        $('body').toggleClass('no-details');
        $(this).toggleClass('toggle-on');
        if(!$('body').hasClass('no-details')) { $('body').addClass('no-ecad'); $('#toggle-ecad').removeClass('toggle-on'); }
        else { $('body').removeClass('no-ecad'); $('#toggle-ecad').addClass('toggle-on'); }
        viewerResize(200);
    });

    // Deselect grid item
    $('body').click(function(e) {
        // TODO : Deselect grid row item
        let elemGrid = $(e.target).closest('table.grid');
        if(elemGrid.length === 0) {
            // viewerResetSelection();
            // applyViewerColors();
            // insertDetails(links.ebom, paramsDetails);
            // $('*').removeClass('highlighted');
            // $('#mcad').find('.selected').removeClass('selected');
            // gridResetSelection('ecad');
        }
    });

    // Sync Dialog
    $('.sync-close').click(function() {
        $('#overlay').hide();
        $('#mcad-sync').hide();
    });
    $('#mcad-sync-save').click(function() {
        $('#mcad-sync').hide();
        pendingGridSaveProcesses = workspaces.length;
        for(let workspace of workspaces) saveGridData(workspace.id);
    });

}
// Framework buttons and tabs are divs: make them reachable with the Tab key and usable with Enter / Space
function enableKeyboard() {

    let timer = null;
    let apply = function() {
        $('#header .button, #main .button').not('[tabindex]').not('.panel-search').attr('tabindex', 0).attr('role', 'button');
        $('#tabs > div').not('[tabindex]').attr('tabindex', 0).attr('role', 'tab');
    };

    new MutationObserver(function() { clearTimeout(timer); timer = setTimeout(apply, 200); }).observe(document.body, { childList : true, subtree : true });

    $(document).on('keydown', '.button[tabindex], #tabs > div[tabindex]', function(e) {
        if(e.target !== this) return;   // typing in a field inside a button
        if((e.key !== 'Enter') && (e.key !== ' ')) return;
        e.preventDefault();
        $(this).click();
    });

}
function disableControlsAtStartup() {

    $('#filter'        ).addClass('disabled');
    $('#excel-export'  ).addClass('disabled');
    $('#mcad-mcad-sync').addClass('disabled');

}
function enableControlsUponCompletion() {

    if(!completionEvents.ecad  ) return;
    
    if(completionEvents.grids !== workspaces.length) return;

    
    if(!completionEvents.viewer) return;
    if(!completionEvents.mcad  ) return;

    $('#filter'        ).removeClass('disabled');
    $('#excel-export'  ).removeClass('disabled');
    $('#mcad-mcad-sync').removeClass('disabled');

    matchMCADViewerInstances();
    updateAlignmentsSyncColumn();
    updateECADSyncColumn();
    insertPBOMInstanceRows();
    updateSaveStates();

}
function showCenter(name) {

    $('body').toggleClass('center-pbom', name === 'pbom');
    $('.center-tab').each(function() {
        let isSelected = $(this).attr('data-center') === name;
        $(this).toggleClass('selected', isSelected).attr('aria-selected', isSelected);
    });

}


// Pending changes: grid rows new / changed / removed (.hidden, deleted by saveGridData) and Process BOM rows not saved yet
function getPendingChanges() {

    let grids = workspaces.map(function(workspace) {
        let elemTBody = $('#' + workspace.id + '-tbody');
        return {
            id      : workspace.id,
            label   : workspace.label,
            added   : elemTBody.children('.new').length,
            changed : elemTBody.children('.changed').not('.new').length,
            removed : elemTBody.children('.hidden').length
        };
    });

    let elemRows = $('#pbom-tbody').children('.level-1');
    let pbom     = {
        added   : elemRows.filter('.pbom-new').length,
        changed : elemRows.filter('.pbom-changed').not('.pbom-new').not('.pbom-removed').length,
        removed : elemRows.filter('.pbom-removed').not('.pbom-new').length
    };

    return { grids : grids, pbom : pbom };

}
function countChanges(changes) {
    return changes.added + changes.changed + changes.removed;
}
function hasPendingChanges() {

    let pending = getPendingChanges();

    return (countChanges(pending.pbom) > 0) || pending.grids.some(grid => countChanges(grid) > 0);

}
function updateSaveStates() {

    let pending = getPendingChanges();

    for(let grid of pending.grids) setSaveButtonState($('#' + grid.id + '-action-save'), countChanges(grid));

    setSaveButtonState($('#pbom-save'), countChanges(pending.pbom));

    $('#center-count-alignment').html($('#grids tr.content-item').length || '');
    $('#center-count-pbom').html($('#pbom-tbody').children('.level-1').not('.pbom-removed').length || '');

}
function setSaveButtonState(elemButton, count) {

    if(elemButton.length === 0) return;
    if(isBlank(elemButton.attr('data-label'))) elemButton.attr('data-label', elemButton.html());

    elemButton.toggleClass('default', count > 0).html(elemButton.attr('data-label') + ((count > 0) ? ' (' + count + ')' : ''));

}
function getPlural(count, singular, plural) {
    return count + ' ' + ((count === 1) ? singular : plural);
}
// Save of an instance list also aligns the usage list on the items and the BMK of the Process BOM (afterGridSave):
// show what will be written before it happens. The M-BOM sync dialog keeps saving directly, it is a review already
function confirmGridSave(id) {

    let changes = getPendingChanges().grids.find(grid => grid.id === id);

    if(countChanges(changes) === 0) return;

    let items = new Set();

    $('#' + id + '-tbody tr.content-item').not('.hidden').each(function() {
        let row = getRowData($(this), config.mappingTables.fieldIds);
        if(!isBlank(row.tag.value)) items.add(row.linkECAD.value || row.linkMCAD.value);
    });

    showConfirmationDialog({
        idParent  : 'main',   // default 'body' looks for #body, which this page does not have
        title     : 'Save ' + changes.label,
        message   : getPlural(changes.added, 'row', 'rows') + ' new, ' + changes.changed + ' changed, ' + changes.removed + ' removed.<br>'
                  + 'Also updated in PLM: the usage list on ' + getPlural(items.size, 'item', 'items') + ' (entries of this equipment only) and the BMK in the Process BOM.',
        labelY    : 'Save',
        labelN    : 'Cancel',
        onConfirm : function() { saveGridData(id); }
    });

}



// Landing Page
function setLandingPage() {

    if(completionEvents.landing) return;

    let paramsLandingViews                = config.appAlignment.panels.landingViews;
        paramsLandingViews.id             = 'views';
        paramsLandingViews.onDblClickItem = function(elemClicked) { openItem(elemClicked.attr('data-link')); }
    
    let paramsLandingSearch                = config.appAlignment.panels.landingSearch;
        paramsLandingSearch.id             = 'search';
        paramsLandingSearch.onDblClickItem = function(elemClicked) { openItem(elemClicked.attr('data-link')); }     

    let wsIdContext = config.wsContext.workspaceId || common.workspaceIds.equipments;

    insertWorkspaceViews (wsIdContext, paramsLandingViews );
    insertWorkspaceSearch(wsIdContext, paramsLandingSearch);

    completionEvents.landing = true;

}



// Start Editor
function openItem(link) {

    insertContextMenuEntries(link);
    disableControlsAtStartup();
    appendOverlay(false);
    updateURLLink(link);

    links.context = link;

    completionEvents.mcad   = false;
    completionEvents.ecad   = false;
    completionEvents.viewer = false;
    completionEvents.grids  = 0;

    let requests = [ $.get('/plm/details', { link : link }) ];

    let paramsMCAD = config.appAlignment.panels.bomMCAD;
        paramsMCAD.id              = 'mcad';
        paramsMCAD.headerLabel     = paramsMCAD.headerLabel || 'Mechanical BOM';
        paramsMCAD.singleToolbar   = 'actions';
        paramsMCAD.viewerSelection = true;
        paramsMCAD.onClickItem     = function(elemClicked) { onClickMCADItem(elemClicked); }
        paramsMCAD.afterCompletion = function(id, data)    { afterMCADCompletion(id, data) };
        
    paramsMCAD.hideItems = [
        { fieldId : 'IGNORE_IN_MBOM', value : 'true' }
    ]
    paramsMCAD.hideChildren = [
        { fieldId : 'END_ITEM', value : 'true', className : 'hidden-children' }
    ]


    let paramsECAD = config.appAlignment.panels.bomECAD;

        paramsECAD.id              = 'ecad';
        paramsECAD.headerLabel     = paramsECAD.headerLabel || 'Electrical BOM';
        paramsECAD.singleToolbar   = 'actions';
        paramsECAD.dragable        = true;
        paramsECAD.afterCompletion = function(id, data) { afterECADCompletion(id, data) };

    Promise.all(requests).then(function(responses) {

        printResponsesErrorMessagesToConsole(responses);

        urlParameters.title = responses[0].data.title;

        $('body').addClass('screen-main').removeClass('screen-landing');
        $('#header-subtitle').html(urlParameters.title).attr('title', urlParameters.title).removeClass('hidden');   // long names are cut with ... in the header
        $('#overlay').hide();

        contextSections = responses[0].data.sections;

        links.mcad = getSectionFieldValue(responses[0].data.sections, config.wsContext.fieldIds.mcad , '', 'link');
        links.ecad = getSectionFieldValue(responses[0].data.sections, config.wsContext.fieldIds.ecad , '', 'link');
        links.pbom = getSectionFieldValue(responses[0].data.sections, config.wsContext.fieldIds.pbom , '', 'link');

        for(let workspace of workspaces) workspace.link = getSectionFieldValue(responses[0].data.sections, workspace.fieldId, '', 'link');

        if(isBlank(links.mcad)) {

            showStartupError({
                title        : 'Missing Data',
                details      : 'This editor requires an Mechanical BOM with viewable file, but such data could not be found in context of<br><strong>' + responses[0].data.title + '</strong>',
                instructions : 'Select a Mechanical BOM in field <strong>' + config.wsContext.fieldIds.mcad + '</strong> or update your server configuration to use another field referencing the right Mechanical BOM'
            });

        } else {

            insertBOM(links.mcad, paramsMCAD);

            insertViewer(links.mcad, { 
                cacheInstances     : true,
                cacheBoundingBoxes : true,
                features           : config.appAlignment.viewerFeatures,
                afterCompletion    : function(id) { afterViewerCompletion(id); }
            });

            insertAlignmentTabs();
            insertAlignmentGrids();
            if(config.ecadBOM.source === 'bom') insertECADBOM(links.ecad, paramsECAD);
            else insertGrid(links.ecad, paramsECAD);
            insertDetails(links.context, paramsDetails);
            insertProcessBOM();

        }

    });

}
// function setGridSyncStatus() {

//     return;

//     if(completionEvents <= workspaces.length) return;

//     let index = 0;

//     for(let workspace of workspaces) {

//         let elemCounter     = $('.tab-counter').eq(index);
//         let elemTHead       = $('#table-' + index + '-thead');
//         let elemTHRow       = elemTHead.children().first();
//         let elemTBody       = $('#table-' + index + '-tbody');
//         let viewerInstances = [];
//         let countMismatches = 0;

//         elemCounter.addClass('hidden');

//         elemTBody.children().each(function() {

//             let elemRow = $(this);

//             if(elemRow.hasClass('table-group')) {

//                 let elemCellGroup = elemRow.children().first(); 
//                     elemCellGroup.attr('colspan', elemTHRow.children().length);

//                 let partNumber  = elemCellGroup.html();
//                 viewerInstances = viewerGetComponentsInstances([partNumber])[0].instances;

//             } else {

//                 let elemCell = elemRow.children('.sync-status').first();
//                     elemCell.html('');

//                 // let instanceId   = elemRow.find('.field-id-INSTANCE_ID').children().first().val();
//                 let locViewer = elemRow.find('.field-id-INSTANCE_PATH').children().first().val();
//                 let boundingBox  = elemRow.find('.field-id-BOUNDING_BOX').children().first().val();
//                 let elemIcon     = $('<div></div>').appendTo(elemCell).addClass('icon');
//                 let statusIcon   = 'icon-checkmark';
//                 let statusTitle  = 'No matching instance';
//                 let matches      = { path : false, box : false, instance : null }

//                 for(let viewerInstance of viewerInstances) {

//                     let matchBox  = (JSON.stringify(viewerInstance.boundingBox) == boundingBox);
//                     let matchPath = viewerInstance.locViewer == locViewer;

//                     if(matchBox && matchPath) {
//                         matches.box  = true;
//                         matches.path = true;
//                         break;
//                     } else if(matchPath) {
//                         matches.box  = false;
//                         matches.path = true;
//                         break;
//                     } else if(matchBox) {
//                         matches.box = true;
//                     }
                    
//                 }
                
//                 if(matches.box && matches.path) {
//                     statusIcon  = 'icon-checkmark';
//                     statusTitle = 'Found matching instance ID at right position';
//                     elemIcon.css('background', 'none');
//                 } else {
//                     if(matches.path) {
//                         statusIcon  = 'icon-product-alert';
//                         statusTitle = 'Found instance BOM, but at different 3D position. Use BOM sync to update the reference.';
//                     } else if(matches.box) {
//                         statusIcon  = 'icon-list-alert';
//                         statusTitle = 'Found instance in 3D, but at different BOM position. Use BOM sync to update the reference.';
//                     } else if(!matches.box && !matches.path) {
//                         statusIcon  = 'icon-cancel';
//                         statusTitle = 'No matching instance found. Use BOM sync to update this table.';
//                     }
//                     countMismatches++;
//                     elemIcon.css('background', colors.list[workspace.colorIndex]);
//                 }

//                 elemCell.attr('title', statusTitle);
//                 elemIcon.addClass(statusIcon);

//             }

//         });

//         elemCounter.html(countMismatches);

//         if(countMismatches > 0) elemCounter.removeClass('hidden');

//         index++;

//     }

// }



// MCAD Tree
function afterMCADCompletion(id, data) {  

    $('#overlay').hide();

    let elemControls = $('<div></div>').appendTo($('#mcad-header')).addClass('panel-controls'); 

    $('<div></div>').appendTo(elemControls)
        .attr('id', 'mcad-mcad-sync')
        .addClass('button')
        .addClass('with-icon')
        .addClass('icon-link-update')   // same as the E-BOM Sync
        .addClass('disabled')
        .html(config.appAlignment.labels.btnSyncMCAD || 'Sync')
        .click(function() {
            syncMCADItemsListWithAligment();
        });

    let elemAfter = $('#mcad-search');

    $('<div></div>').insertBefore(elemAfter)
        .addClass('button')
        .addClass('icon')
        .addClass('icon-3d')
        .attr('id', 'apply-bom-colors')
        .attr('title', 'Highlight functional items by defined color')
        .click(function() {
            $(this).toggleClass('main');
            applyViewerColors();
        });

    mcadParts = data.bomPartsList || [];

    getMCADItemsForAlignment(data.bomPartsList);
    addMCADTreeIconColumn(id);
    setPBOMDragSource(id);

    completionEvents.mcad = true;

    enableControlsUponCompletion();

}
function getMCADItemsForAlignment(bomPartsList) {

    for(let workspace of workspaces) {

        workspace.items = [];

        for(let item of bomPartsList) {
            let value = item.details[workspace.filter.fieldId];
            if(!isBlank(value)) {
                if(value.toString().toLowerCase() == workspace.filter.value.toString().toLowerCase()) {
                    workspace.items.push(item);
                }
            }
        }

    }

}
function addMCADTreeIconColumn(id) {

    let elemTHRow = $('#' + id + '-thead-row');
    let elemTBody = $('#' + id + '-tbody');

    $('<th></th>').appendTo(elemTHRow)
        .addClass('column-icon')
        .addClass('tree-column-icon');

    elemTBody.children().each(function() {

        let elemRow  = $(this);
        let elemIcon = $('<td></td>').appendTo($(this)).addClass('column-icon').addClass('tree-column-icon');
        let link     = $(this).attr('data-link');
        let index    = 0;

        for(let workspace of workspaces) {

            if(isBlank(workspace.colorIndex))  workspace.colorIndex = index + 5;

            for(let item of workspace.items) {
                if(item.link === link) {
                    elemIcon.addClass('icon');
                    elemIcon.addClass(workspace.icon);
                    elemIcon.attr('title', workspace.label);
                    elemIcon.css('background', colors.list[workspace.colorIndex]);
                    elemRow.addClass('workspace-type-' + index);
                    break;
                }
            }
            index++;
        }

        // electrical parts by number range (config.ecadBOM.partNumberPattern), in addition to the ME class
        if(!isBlank(config.ecadBOM.partNumberPattern) && new RegExp(config.ecadBOM.partNumberPattern).test(elemRow.attr('data-part-number'))) {
            elemRow.addClass('e-part');
            if(!elemIcon.hasClass('icon')) elemIcon.addClass('icon').addClass('icon-cable').attr('title', 'Electrical part (number range)');
        }

    });

}
function applyViewerColors() {

    let applyBOMColors = $('#apply-bom-colors').hasClass('main');

    viewerResetColors();

    if(applyBOMColors) {

        viewerHideAll();

        for(let workspace of workspaces) {

            let partNumbers = [];

            for(let item of workspace.items) {
                partNumbers.push(item.partNumber);
                for(let instance of getViewerInstancesByOrderNumber(item.partNumber)) partNumbers.push(instance.partNumber);
            }

        viewerSetColors(partNumbers, { unhide : true, color : colors.vectors.list[workspace.colorIndex], resetColors : false } );

        }

    } else {

        viewerResetSelection();

    }


}
function onClickMCADItem(elemClicked) {

    let selected = $('#mcad-tbody').find('tr.selected').length;

    $('#grids').find('.highlighted').removeClass('highlighted');
    $('#grids').find('.selected'   ).removeClass('selected'   );
    $('#grids').find('.filtered-out').removeClass('filtered-out');   // filter left by a click in the E-BOM

    if(selected === 0) {

        // own class, never 'hidden': saveGridData deletes rows with class hidden in PLM (framework marks deleted rows that way)
        $('#grids').find('tr.content-item').removeClass('mcad-filtered');
        $('#grids').find('tr.table-group').removeClass('mcad-filtered');

        viewerResetSelection();
        applyViewerColors();
        insertDetails(links.ebom, paramsDetails);
        gridResetSelection('ecad');
        gridResetSelection('pbom');

    } else {

        let treeItemPath = getTreeItemPath(elemClicked).string;
        let partNumber   = elemClicked.attr('data-part-number');
        let index        = 0;

        $('.table-group').removeClass('keep');

        for(let workspace of workspaces) {

            let elemGrid = $('#table-' + index++ + '-tbody');

            elemGrid.find('tr.content-item').each(function() {

                let elemRow   = $(this);
                let gridRow   = getGridRowDetails(elemRow, config.mappingTables.fieldIds);
                let elemGroup = elemRow.prevAll('.table-group').first();

                if(gridRow.locMCAD.indexOf(treeItemPath) < 0) {
                    elemRow.addClass('mcad-filtered');
                    if(!elemGroup.hasClass('keep')) elemGroup.addClass('mcad-filtered');
                } else {
                    elemRow.removeClass('mcad-filtered');
                    elemGroup.removeClass('mcad-filtered').addClass('keep');
                }

            });
        
        }

        // viewerSelectModel(partNumber);
        insertDetails(elemClicked.attr('data-link'), paramsDetails);

        // M and E share the part number (e.g. motor 85004422 in Vault BOM and EPLAN), the 3D only knows the order number
        selectECADRows(partNumber);
        selectPBOMRows([partNumber, ...getECADPartNumbers(partNumber)]);
        if(getViewerInstancesByOrderNumber(partNumber).length > 0) highlightInViewer(partNumber, '');

    }

}



// Viewer
function afterViewerCompletion(id) {

    completionEvents.viewer = true;

    // the canvas is sized while the panels still move into place and not again when the window changes: follow the container,
    // else the model sits off center and the canvas covers the side panels
    let resizeTimer = null;
    new ResizeObserver(function() { clearTimeout(resizeTimer); resizeTimer = setTimeout(function() { viewerResize(0); }, 120); }).observe(document.getElementById('viewer'));
    viewerResize(500);

    enableControlsUponCompletion();

}
// E parts (e.g. VisiConsult 85...) have no geometry under their own number: find the 3D part by its order number,
// i.e. viewer property config.ecadBOM.viewerOrderNumber = EPLAN article number without manufacturer prefix (SIE.1FK2204-6AF10-0MA0).
// Numbers with '-' compare the type without the last option block (1FK2204-6AF10), as the model may use other options of the same
// motor (VisiConsult: 4x 1FK2204-6AF10-0SA0 in 3D for 0MA0 in EPLAN)
// ponytail: finds the part type only, so all of its 3D instances get highlighted; per instance needs the BMK in the model
function getViewerInstancesByOrderNumber(partNumber) {

    let property = config.ecadBOM.viewerOrderNumber;

    if(isBlank(property) || (viewers.length === 0)) return [];

    let dataInstances = viewers[0].dataInstances;

    if(dataInstances.some(instance => instance.partNumber === partNumber)) return [];

    let part = ecadParts.find(part => part.partNumber === partNumber);

    if(isBlank(part)) return [];

    let normalize   = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    let orderNumber = String(part.details[config.ecadBOM.bomFields.mpn] || '').replace(/^[A-Za-z]+\./, '');
    let type        = normalize(orderNumber.substring(0, orderNumber.lastIndexOf('-')));
    let exact       = normalize(orderNumber);

    if(exact === '') return [];

    let matches = (type.length >= 6)
        ? value => normalize(value).startsWith(type)
        : value => (normalize(value) === exact) || (normalize(String(value).split(' ')[0]) === exact);

    return dataInstances.filter(instance => instance.properties.some(prop => (prop.displayName === property) && matches(prop.displayValue)));

}
// 3D instance of each grid row of a part found by order number: the instance assigned manually (bounding box, see
// assignViewerInstance), rows without assignment get the remaining free instances in the order of their placeholder path ...#n,
// so two rows never point to the same 3D instance
// ponytail: replace by the BMK once it is in the model
function getRowViewerInstances(partNumber) {

    let instances = getViewerInstancesByOrderNumber(partNumber);
    let taken     = new Set();
    let rows      = $('#grids').find('tr.content-item[data-part-number="' + partNumber + '"]').toArray().map(function(row) {
        let details  = getGridRowDetails($(row), config.mappingTables.fieldIds);
        let instance = instances.find(instance => !taken.has(instance) && (JSON.stringify(instance.boundingBox) === details.boundingBox));
        if(!isBlank(instance)) taken.add(instance);
        return { elemRow : $(row), instance : instance, assigned : !isBlank(instance), index : Number(String(details.locViewer).split('#')[1]) || 0 };
    });
    let free = instances.filter(instance => !taken.has(instance));

    rows.filter(row => !row.assigned).sort((a, b) => a.index - b.index).forEach(row => row.instance = free.shift());

    return rows;

}
function highlightInViewer(partNumber, locViewer, elemRow) {

    let byOrderNumber = getViewerInstancesByOrderNumber(partNumber);

    if(byOrderNumber.length === 0) { viewerHighlightInstances(partNumber, [], [locViewer], {}); return; }

    // as in the instances app: all instances of the part in selected color, the one of the clicked row highlighted
    let row      = isBlank(elemRow) ? null : getRowViewerInstances(partNumber).find(row => row.elemRow.is(elemRow));
    let selected = isBlank(row) ? null : row.instance;

    viewerSetColors([...new Set(byOrderNumber.map(instance => instance.partNumber))], { isolate : true, fitToView : isBlank(selected) });

    if(!isBlank(selected)) viewerHighlightInstances(selected.partNumber, [selected.dbId], [], { isolate : false, resetColors : false });

}
// M part -> E part numbers: the same number (VisiConsult puts 85... into Vault), else by order number, i.e. the Items field
// ecadBOM.bomFields.mpn (EPLAN_ARTIKELNUMMER) or the 3D property ecadBOM.viewerOrderNumber = EPLAN article number of the E part
// (e.g. Vault 00007776 with Bestellnummer 32264 = EPLAN 85008140 ICO.32264)
function getECADPartNumbers(mcadPartNumber) {

    if(ecadParts.some(part => part.partNumber === mcadPartNumber)) return [mcadPartNumber];

    let fieldId   = config.ecadBOM.bomFields.mpn;
    let normalize = value => String(value || '').toUpperCase().replace(/^[A-Z]+\./, '').replace(/[^A-Z0-9]/g, '');
    let mcadPart  = mcadParts.find(part => part.partNumber === mcadPartNumber);
    let instance  = (viewers.length > 0) ? viewers[0].dataInstances.find(instance => instance.partNumber === mcadPartNumber) : null;
    let property  = isBlank(instance) ? null : instance.properties.find(prop => prop.displayName === config.ecadBOM.viewerOrderNumber);
    let keys      = [];

    if(!isBlank(mcadPart)) keys.push(normalize(mcadPart.details[fieldId]));
    if(!isBlank(property)) keys.push(normalize(String(property.displayValue).split(' ')[0]));

    keys = keys.filter(key => key !== '');

    return [...new Set(ecadParts.filter(part => keys.includes(normalize(part.details[fieldId]))).map(part => part.partNumber))];

}
function selectECADRows(partNumber) {

    let numbers  = getECADPartNumbers(partNumber);
    let elemRows = $('#ecad-tbody').children('.content-item').removeClass('selected').removeClass('highlighted');
    let elemSelected = elemRows.filter(function() { return numbers.includes($(this).attr('data-part-number')); }).addClass('selected');

    if(elemSelected.length > 0) elemSelected[0].scrollIntoView({ block : 'nearest' });

}
// Selection in M-BOM, E-BOM or 3D marks the merged positions in the Process BOM (e.g. motor 85004422 below +M1), parents get expanded
function selectPBOMRows(partNumbers) {

    let elemRows     = $('#pbom-tbody').children('.content-item').removeClass('selected').removeClass('highlighted');
    let elemSelected = elemRows.filter(function() { return partNumbers.includes($(this).attr('data-part-number')); }).addClass('selected');

    if(elemSelected.length > 0) treeDisplayItem(elemSelected.first());

}
// Click in Process BOM: select the part in M-BOM, E-BOM and 3D
// ponytail: an E number in the P-BOM finds its M row only by the same number (not 85008140 -> Vault 00007776)
function onClickPBOMItem(elemClicked) {

    if(!elemClicked.hasClass('selected')) { gridResetSelection('ecad'); $('#mcad').find('.content-item').removeClass('selected'); return; }

    let partNumber = elemClicked.attr('data-part-number');

    treeDisplayItemByPropertyValue('mcad', 'data-part-number', partNumber);
    selectECADRows(partNumber);

    if(getViewerInstancesByOrderNumber(partNumber).length > 0) highlightInViewer(partNumber, '');
    else viewerSelectModel(partNumber);

}
// Process BOM -> Manufacturing BOM Editor (apps/mbom): the Process BOM item is its EBOM, the MBOM is created / found via field MBOM
function openMBOMEditor() {

    window.open('/mbom?wsId=' + links.pbom.split('/')[4] + '&dmsId=' + links.pbom.split('/')[6] + '&theme=' + theme);

}
// Click in 3D on a part found by order number (e.g. motor 00061302 for EPLAN 85004422): select its rows in M-BOM, E-BOM
// and grids as the instances app does; grid instance = row with its bounding box, else grid instance n (see highlightInViewer)
function onViewerSelectionChangedDone(viewerInstance, partNumbers, event) {

    if(!isBlank(assignRow)) { assignViewerInstance(event.dbIdArray[0]); return; }

    if(partNumbers.length !== 1) return;

    selectPBOMRows(partNumbers);

    let dbId     = event.dbIdArray[0];
    let ecadPart = ecadParts.find(part => getViewerInstancesByOrderNumber(part.partNumber).some(instance => instance.dbId === dbId));

    if(isBlank(ecadPart)) return;

    let partNumber = ecadPart.partNumber;
    let row        = getRowViewerInstances(partNumber).find(row => !isBlank(row.instance) && (row.instance.dbId === dbId));
    let elemMatch  = isBlank(row) ? $() : row.elemRow;

    treeDisplayItemByPropertyValue('mcad', 'data-part-number', partNumber);
    selectECADRows(partNumber);
    selectPBOMRows([partNumber]);

    // as a click in the list: only the clicked instance is marked, the other instances of the part stay white
    $('#grids').find('tr.content-item').removeClass('selected').removeClass('highlighted');
    elemMatch.addClass('selected').addClass('highlighted');
    $('#tabs').children('[data-index="' + elemMatch.first().closest('.types').attr('data-index') + '"]').click();

}
// Manual assignment of a grid instance to a 3D instance while the BMK is missing: button in the grid toolbar, then click
// the part in the viewer. Stored as bounding box of the 3D instance (field boundingBox, used to identify instances anyway)
function assignViewerInstance(dbId) {

    if(isBlank(dbId)) return;   // click into empty space

    let elemRow    = assignRow;
    let partNumber = elemRow.attr('data-part-number');
    let candidates = getViewerInstancesByOrderNumber(partNumber);
    let instance   = ((candidates.length > 0) ? candidates : viewers[0].dataInstances).find(instance => instance.dbId === dbId);

    if(isBlank(instance)) {
        showErrorMessage('Assign 3D', 'This is no 3D instance of ' + partNumber + ', please click one of the colored parts or click Assign 3D again to cancel');
        showAssignableInstances(elemRow);
        return;
    }

    assignRow = null;
    $('.assign-3d').removeClass('main');

    let fieldId  = config.mappingTables.fieldIds.boundingBox;
    let box      = JSON.stringify(instance.boundingBox);
    let elemCell = elemRow.find('.field-id-' + fieldId);
    let previous = elemCell.children().first().val();

    // instance already assigned to another row: that row gets the previous instance of this row (swap)
    $('#grids').find('tr.content-item[data-part-number="' + partNumber + '"]').not(elemRow).each(function() {
        let elemOther = $(this).find('.field-id-' + fieldId);
        if(elemOther.children().first().val() !== box) return;
        elemOther.children().first().val(previous);
        elemOther.addClass('changed');
        $(this).addClass('changed');
    });

    elemCell.children().first().val(box);
    elemCell.addClass('changed');
    elemRow.addClass('changed');

    highlightInViewer(partNumber, '', elemRow);

}
// Assign mode: the 3D instances of the part, free ones green, assigned to another row grey, the one of this row red
function showAssignableInstances(elemRow) {

    let partNumber = elemRow.attr('data-part-number');
    let instances  = getViewerInstancesByOrderNumber(partNumber);

    if(instances.length === 0) return;

    let rows = getRowViewerInstances(partNumber);

    viewerSetColors([...new Set(instances.map(instance => instance.partNumber))], { isolate : true, fitToView : true });

    for(let instance of instances) {
        let row   = rows.find(row => row.instance === instance);
        let color = new THREE.Vector4(0.1, 0.7, 0.2, 0.5);
        if(!isBlank(row) && row.elemRow.is(elemRow)) color = colorModelHighlighted;
        else if(!isBlank(row) && row.assigned) color = new THREE.Vector4(0.5, 0.5, 0.5, 0.5);
        viewers[0].viewer.setThemingColor(instance.dbId, color, null, true);
    }

}
function matchMCADViewerInstances() {

    for(let workspace of workspaces) {
        for(let item of workspace.items) {

            let viewerInstances = viewerGetComponentsInstances([item.partNumber])[0];

            item.instances = viewerInstances.instances.filter(viewerInstance => viewerInstance.pathNumbers === item.path);

            // ponytail: part without geometry in the model (e.g. EPLAN device only added to the BOM): one instance per BOM quantity,
            // keyed by BOM path + counter; replace by EPLAN location / BMK once the E side delivers instances
            if(item.instances.length === 0) {
                for(let index = 1; index <= (Number(item.totalQuantity) || 1); index++) {
                    item.instances.push({ instanceId : index, path : item.path, instancePath : item.path + '#' + index, boundingBox : '' });
                }
            }

        }
    }

}



// Alignment Tables
function insertAlignmentTabs() {

    let index = 0;

    $('#tabs').html('');

    for(let workspace of workspaces) {

        let elemTab = $('<div></div>').appendTo($('#tabs'))
            .attr('data-index', index)
            .attr('data-tab-group', 'types')
            .html(workspace.label)
            .click(function() {
                clickTab($(this));
                // let index = $(this).index() + 0;
                // $('#grids').children().addClass('hidden');
                // $('#table-' + index).removeClass('hidden');
                // $('*').removeClass('selected-for-mapping');
                // $('*').removeClass('mapping-start');
                // $('.mcad-sync-result-match').removeClass('hidden');
                // $('.mcad-sync-result-update').removeClass('hidden');
            });

        $('<div></div>').prependTo(elemTab)
            .addClass('icon')
            .addClass(workspace.icon)
            .css('color', colors.list[workspace.colorIndex]);

        $('<div></div>').appendTo(elemTab)
            .addClass('tab-counter')
            .addClass('hidden')
            .css('background-color', colors.list[workspace.colorIndex])
            .html(0);

        $('<div></div>').appendTo($('#grids'))
            .addClass('types')
            .addClass('hidden')
            .addClass('row-hovering')
            .attr('id', workspace.id)
            .attr('data-index', index++);

    }

    $('#tabs').children().first().click();

}
function insertAlignmentGrids() {

    let paramsGrid       = config.appAlignment.panels.alignmentGrids;
    let defaultSortOrder = [ { sortBy : config.mappingTables.fieldIds.id, sortType : 'integer', sortDirection : 'ascending' } ];
    let defaultFieldsIn  = [
        config.mappingTables.fieldIds.id,
        config.mappingTables.fieldIds.tag,
        config.mappingTables.fieldIds.partNumber,
        config.mappingTables.fieldIds.title,
        config.mappingTables.fieldIds.linkECAD,
        config.mappingTables.fieldIds.manufacturer,
        config.mappingTables.fieldIds.mpn,
    ];

    for(let workspace of workspaces) {

        if(!isBlank(workspace.link)) {

            $('#' + workspace.id).addClass('no-mcad-sync');

            paramsGrid.id              = workspace.id;
            paramsGrid.singleToolbar   = 'actions',
            paramsGrid.sortOrder       = workspace.sortOrder || [];
            paramsGrid.fieldsEx        = workspace.fieldsEx  || [];
            paramsGrid.sortOrder       = workspace.sortOrder || defaultSortOrder;
            paramsGrid.groupBy         = workspace.groupBy   || config.mappingTables.fieldIds.partNumber;
            paramsGrid.fieldsIn        = defaultFieldsIn;
            paramsGrid.onClickItem     = function(elemClicked) { selectGridItem(elemClicked); };
            paramsGrid.afterCompletion = function(id) { afterGridCompletion(id); };
            paramsGrid.afterSave       = function(id) { afterGridSave(id);       };

            paramsGrid.attributes = [
                { name : 'data-part-number', fieldId : config.mappingTables.fieldIds.partNumber },
                { name : 'data-loc-mcad',    fieldId : config.mappingTables.fieldIds.locMCAD    }
            ];

            for(let fieldId of workspace.fieldsIn) {
                if(!paramsGrid.fieldsIn.includes(fieldId)) paramsGrid.fieldsIn.push(fieldId);
            }
            
            insertGrid(workspace.link, paramsGrid);

        }

    }

}
function afterGridCompletion(id) {


    let elemTable   = $('#' + id);
    let elemActions = $('#' + id + '-actions');
    let elemToggle  = $('#' + id + '-toggle-isolate');
    let elemTHead   = $('#' + id + '-thead');
    let elemTBody   = $('#' + id + '-tbody');
    let elemTHRow   = elemTHead.children().first();


    //     insertBOMMatchesIcons(elemRow);

    // the grid calls this again after each save: add the button once
    if(elemActions.children('.assign-3d').length === 0) $('<div></div>').prependTo(elemActions)
        .addClass('button')
        .addClass('assign-3d')
        .attr('title', 'Assign the highlighted row to the part you click next in the viewer (green = free, grey = assigned to another row, red = this row). Click again to cancel')
        .html('Assign 3D')
        .click(function() {
            if(!isBlank(assignRow)) {
                let elemRow = assignRow;
                assignRow = null;
                $('.assign-3d').removeClass('main');
                highlightInViewer(elemRow.attr('data-part-number'), getGridRowDetails(elemRow, config.mappingTables.fieldIds).locViewer, elemRow);
                return;
            }
            let elemRow = elemTBody.children('.highlighted').first();
            if(elemRow.length === 0) { showErrorMessage('Assign 3D', 'Please select a row in the list first'); return; }
            assignRow = elemRow;
            $(this).addClass('main');
            showAssignableInstances(elemRow);
        });

    $('#' + id + '-action-save').off('click').click(function(e) {
        e.preventDefault();
        e.stopPropagation();
        confirmGridSave(id);
    });

    completionEvents.grids++;

    enableControlsUponCompletion();
    updateSaveStates();

}
function insertBOMMatchesIcons(elemRow) {

    // TODO : Implement ECAD match icons

    let elemCell = $('<td></td>').insertAfter(elemRow.children().first()).addClass('column-bom-matches');

    let elemIcons = $('<div></div>').appendTo(elemCell)
        .addClass('bom-match-icons');

    $('<div></div>').appendTo(elemIcons)
        .addClass('icon')
        .addClass('bom-match-icon')
        .addClass('mechanical');

    $('<div></div>').appendTo(elemIcons)
        .addClass('icon')
        .addClass('bom-match-icon')
        .addClass('electrical');

    let classNameMCAD = getMCADMatchIcon(elemRow);
    let classNameECAD = getECADMatchIcon(elemRow);

    elemRow.addClass(classNameMCAD);
    elemRow.addClass(classNameECAD);

}
function getMCADMatchIcon(elemRow) {

    return;

    let className       = 'no-mcad-match';
    let partNumber      = elemRow.attr('data-part-number');
    let locViewer    = elemRow.attr('data-instance-path');
    let matchesNumber   = false;
    let matchesInstance = false;
    let viewerInstances = viewerGetComponentsInstances([partNumber])[0];

    for(let viewerInstance of viewerInstances.instances) {
        if(locViewer == viewerInstance.locViewer) {
            matchesInstance = true;
            matchesNumber = true;
        }
    }

    if(!matchesInstance) {
        if(viewerInstances.length > 0) matchesNumber = true;
    }

    if(matchesNumber) {
        if(matchesInstance) className = 'mcad-instance-match';
        else className = 'mcad-match';
    }

    return className

}
function getECADMatchIcon(elemRow) {

    let className     = 'no-ecad-match';
    let partNumber    = elemRow.attr('data-part-number');
    let tag           = getGridRowDetails(elemRow, config.mappingTables.fieldIds).tag;
    let matchesNumber = false;
    let matchesTag    = false;

    $('#ecad-tbody').children('.content-item').each(function() {

        if(!matchesTag) {

            let elemECAD   = $(this);
            let ecadNumber = elemECAD.attr('data-part-number');
            let ecadTag    = elemECAD.attr('data-tag');

            if(!isBlank(tag) && getTags(ecadTag).includes(tag)) {
                matchesTag    = true;
                matchesNumber = (partNumber === ecadNumber);
            } else if(!matchesNumber) {
                matchesNumber = (partNumber === ecadNumber);
            }

        }

    });

    if(matchesNumber) {
        if(matchesTag) className = 'ecad-tag-match';
        else className = 'ecad-match';
    }

    return className;

}
function selectGridItem(elemClicked) {

    let elemPanel     = elemClicked.closest('.panel-top');
    let isHighlighted = elemClicked.hasClass('highlighted');
    let index         = elemPanel.index();
    let rowData       = getGridRowDetails(elemClicked, config.mappingTables.fieldIds);
    let id            = elemPanel.attr('id');

    $('.content-item.selected').removeClass('selected');

    elemClicked.addClass('selected');

    // togglePanelToolbarActions(id);

    // assign mode: the clicked row becomes the row to assign
    let keepAssigning = function() { if(!isBlank(assignRow)) { assignRow = elemClicked; showAssignableInstances(elemClicked); } };

    if(isHighlighted) { keepAssigning(); return; }

    $('.highlighted').removeClass('highlighted');

    // if(isSelected) {

        // viewerResetSelection();

    // } else {

        let elemToggleIsolate = elemPanel.find('.toggle-isolate');
        let addinAction       = 'selectInstance';

        if(elemToggleIsolate.length > 0) {
            if(elemToggleIsolate.hasClass('toggle-on')) {
                addinAction = 'isolateInstance';
            }
        }

        elemClicked.addClass('highlighted').addClass('addin-context-element');


        treeDisplayItemByPath('mcad', rowData.locMCAD);

        highlightInViewer(rowData.partNumber, rowData.locViewer, elemClicked);

        gridSelectRows('ecad', [
            { attribute : 'data-part-number', value  : elemClicked.attr('data-part-number') }
        ],[
            { attribute : 'data-tag', value  : elemClicked.attr('data-tag') }
        ]);

        elemClicked.prevUntil('.table-group').each(function() { $(this).addClass('related'); })
        elemClicked.nextUntil('.table-group').each(function() { $(this).addClass('related'); })

        keepAssigning();

    // }

}
function afterGridSave(id) {

    $('#' + id).addClass('no-mcad-sync');
    removeGridSyncColumns();

    if(--pendingGridSaveProcesses > 0) $('#overlay').show();

    // last and guarded: an error in the usage list must not keep the overlay of the grid save open
    try { writeItemUsages(id); } catch(error) { console.error(error); showErrorMessage('Usage list', 'The usage list on the items could not be updated: ' + error.message); }

    // the BMK column of the Process BOM follows the saved instance list (cable values may have changed by hand)
    try { insertPBOMInstanceRows(); writePBOMRefDes(); } catch(error) { console.error(error); }

}
// Usage list on the item (Items grid, like the variant grid of the Feige variants editor): one row per instance with BMK of
// this equipment, key equipment + BMK. Rows of other equipments stay untouched, rows of this equipment without instance get removed
function writeItemUsages(id) {

    let usage = config.itemUsages;

    if(isBlank(usage)) return;

    let fieldIds      = config.mappingTables.fieldIds;
    let f             = usage.fieldIds;
    let project       = getSectionFieldValue(contextSections, usage.contextFields.project, '', 'link');
    let projectNumber = getSectionFieldValue(contextSections, usage.contextFields.projectNumber, '');
    let byItem        = {};

    $('#' + id + '-tbody tr.content-item').each(function() {
        let row  = getRowData($(this), fieldIds);
        let item = row.linkECAD.value || row.linkMCAD.value;
        if(isBlank(item)) return;
        byItem[item] = byItem[item] || [];
        let cell = fieldId => isBlank(fieldId) ? '' : $(this).find('.field-id-' + fieldId).children().first().val();
        if(!isBlank(row.tag.value)) byItem[item].push({ tag : row.tag.value, location : row.locECAD.value, serial : cell('SERIAL_NUMBER'),
            cableTag : cell((usage.instanceFields || {}).cableTag), cableLength : cell((usage.instanceFields || {}).cableLength) });
    });

    let errors = 0;
    let chain  = Promise.resolve();
    let post   = action => $.post(action[0], action[1]).then(response => { if(response.error) errors++; });

    for(let item of Object.keys(byItem)) {

        chain = chain.then(() => $.get('/plm/grid', { link : item })).then(function(response) {

            let existing = (Array.isArray(response.data) ? response.data : []).map(function(row) {
                let values = {};
                for(let field of row.rowData) values[field.__self__.split('/').pop()] = (field.value !== null) && (typeof field.value === 'object') ? field.value.link : field.value;
                let self = row.rowData.find(field => field.__self__.includes('/rows/')).__self__;
                return { link : self, rowId : self.split('/').pop(), values : values };
            });
            let mine    = existing.filter(row => row.values[f.equipment] === links.context);
            let actions = [];

            for(let entry of byItem[item]) {
                let data = [
                    { fieldId : f.equipment    , value : links.context  },
                    { fieldId : f.tag          , value : entry.tag      },
                    { fieldId : f.location     , value : entry.location },
                    { fieldId : f.serial       , value : entry.serial   },
                    { fieldId : f.projectNumber, value : projectNumber  }
                ];
                if(!isBlank(project)) data.push({ fieldId : f.project, value : project });
                if(!isBlank(f.cableTag   )) data.push({ fieldId : f.cableTag   , value : entry.cableTag    });
                if(!isBlank(f.cableLength)) data.push({ fieldId : f.cableLength, value : entry.cableLength });
                let match = mine.find(row => row.values[f.tag] === entry.tag);
                if(isBlank(match)) actions.push(['/plm/add-grid-row', { link : item, data : data }]);
                else if(data.some(field => String(match.values[field.fieldId] ?? '') !== String(field.value ?? ''))) actions.push(['/plm/update-grid-row', { link : item, rowId : match.rowId, data : data }]);
            }

            for(let row of mine.filter(row => !byItem[item].some(entry => entry.tag === row.values[f.tag]))) actions.push(['/plm/remove-grid-row', { link : row.link }]);

            // sequential: parallel writes to the same grid may collide
            return actions.reduce((previous, action) => previous.then(() => post(action)), Promise.resolve());

        });

    }

    chain.then(function() {
        if(errors > 0) showErrorMessage('Usage list', errors + ' changes of the usage list on the items could not be saved');
    }).catch(function(error) {
        console.error(error);
        showErrorMessage('Usage list', 'The usage list on the items could not be updated');
    });

}
function updateAlignmentsSyncColumn() {

    for(let workspace of workspaces) {

        let elemTHSync = $('#' + workspace.id + '-thead .ecad-sync-status-column');
        let elemTBody  = $('#' + workspace.id + '-tbody');

        if(elemTHSync.length === 0)  {
            let elemTHRef =  $('#' + workspace.id + '-thead .field-id-' +  config.mappingTables.fieldIds.title);
            $('<th></th>').insertAfter(elemTHRef).addClass('ecad-sync-status-column').html('ECAD');     
        }

        elemTBody.children().each(function() {

            let elemRow = $(this);

            if(elemRow.hasClass('content-item')) {
                
                let elemCellSync = insertGridSyncCell(elemRow, config.mappingTables.fieldIds.title, 'ecad-sync-status-column');
                
                setAlignmentRowECADSyncStatus(elemRow, elemCellSync);


            } else {

                elemRow.attr('colspan', '200');

            }

        });

    }

}



// Process BOM (center column below viewer and instance lists), taken over from dev/mepbom
// The Process BOM is a plain Items BOM referenced by config.wsContext.fieldIds.pbom; M and E rows can be dragged into it.
function insertProcessBOM() {

    if(isBlank(links.pbom)) {
        $('#pbom').html('<div style="padding:12px">No Process BOM referenced in field <strong>' + config.wsContext.fieldIds.pbom + '</strong></div>');
        return;
    }

    let paramsPBOM = config.appEditor.panels.insertPBOM;
        paramsPBOM.id              = 'pbom';
        paramsPBOM.dragable        = false;
        paramsPBOM.dropable        = false;
        paramsPBOM.editable        = false;   // additions, quantities and removals are handled by savePBOM()
        paramsPBOM.hideDescriptorRev = true;   // as M-BOM and E-BOM
        paramsPBOM.onClickItem     = function(elemClicked) { onClickPBOMItem(elemClicked); };
        paramsPBOM.afterCompletion = function(id, data) { afterPBOMCompletion(id, data); };

    insertBOM(links.pbom, paramsPBOM);

}
function afterPBOMCompletion(id, data) {

    pbomParts = data.bomPartsList || [];

    let elemControls = $('#pbom-controls');

    if($('#pbom-save').length === 0) {

        $('<div></div>').prependTo(elemControls)
            .attr('id', 'pbom-save')
            .addClass('button')
            .html('Save')
            .click(function() { savePBOM(); });

        $('<div></div>').insertAfter($('#pbom-save'))
            .attr('id', 'pbom-mbom')
            .addClass('button')
            .attr('title', 'Opens the Manufacturing BOM Editor to create the manufacturing BOM from this Process BOM')
            .html('MBOM Editor')
            .click(function() { openMBOMEditor(); });

        $('<div></div>').insertAfter($('#pbom-mbom'))
            .attr('id', 'pbom-open')
            .addClass('button')
            .addClass('icon')
            .addClass('icon-open')
            .attr('title', 'Opens a new tab with the Process BOM in standard PLM user interface')
            .click(function() { openItemByLink(links.pbom); });

        $('<div></div>').prependTo(elemControls)
            .attr('id', 'pbom-match')
            .addClass('button')
            .attr('title', 'Find parts contained in both mechanical and electrical BOM (anchors) and propose the Process BOM')
            .html('Match M/E')
            .click(function() { matchMEP(); });

    }

    $('#pbom').off('dragover drop')
        .on('dragover', function(e) { e.preventDefault(); })
        .on('drop', function(e) {
            e.preventDefault();
            try { addPBOMItem(JSON.parse(e.originalEvent.dataTransfer.getData('text/plain'))); } catch(error) { }
        });

    $('#pbom-tbody').children('.level-1').each(function() {
        addPBOMRowControls($(this), $(this).attr('data-quantity'), 'saved');
    });

    insertPBOMInstanceRows();
    updateSaveStates();

}
// Process BOM: one sub node per BMK below E positions with instances (display only, never saved: the Fusion BOM read by
// TimeLine keeps e.g. Motor x 5 / cable x 75, decision C 17.11.2026). Siblings with a BMK list of the same length (cable
// -WD1..5 next to motor -MA1..5) are distributed to these sub nodes in BMK order, their quantity split evenly
// ponytail: pairing by order and even split until EPLAN delivers target BMK and length per cable
function insertPBOMInstanceRows() {

    if(!completionEvents.ecad || (completionEvents.grids < workspaces.length)) return;

    let elemTBody = $('#pbom-tbody');
    let numeric   = (a, b) => a.localeCompare(b, undefined, { numeric : true });
    let getBMK    = partNumber => getTags((ecadParts.find(part => part.partNumber === partNumber) || { details : {} }).details[config.ecadBOM.bomFields.tag]).sort(numeric);
    let cable     = (config.itemUsages || {}).instanceFields || {};
    let cellValue = (row, fieldId) => isBlank(fieldId) ? '' : $(row).find('.field-id-' + fieldId).children().first().val();
    let newRow    = (title, partNumber, level, quantity, hasChildren) => genTreeRow('pbom', { title : title, partNumber : partNumber, level : level, hasChildren : hasChildren, details : { QUANTITY : quantity } })
        .addClass('pbom-instance')
        .attr('title', 'From the instance list, display only: not part of the Fusion BOM')
        .off('click');

    elemTBody.children('.pbom-instance').remove();
    elemTBody.children('.content-item').removeAttr('data-bmk');

    elemTBody.children('.content-item').each(function() {

        let elemRow    = $(this);
        let partNumber = elemRow.attr('data-part-number');
        let level      = Number(elemRow.attr('data-level'));
        let quantity   = Number(elemRow.attr('data-quantity')) || 0;
        let parent     = elemRow.prevAll('.level-' + (level - 1)).first().attr('data-title') || '';
        let location   = parent.split(' - ').slice(1).join(' - ').split(' [REV')[0];
        let instances  = $('#grids tr.content-item[data-part-number="' + partNumber + '"]').toArray().map(row => ({
                tag      : getGridRowDetails($(row), config.mappingTables.fieldIds).tag,
                location    : getRowData($(row), config.mappingTables.fieldIds).locECAD.value,
                serial      : $(row).find('.field-id-SERIAL_NUMBER').children().first().val(),
                cableTag    : cellValue(row, cable.cableTag),
                cableLength : cellValue(row, cable.cableLength)
            }))
            .filter(instance => !isBlank(instance.tag) && (isBlank(instance.location) || (instance.location === location)))
            .sort((a, b) => numeric(a.tag, b.tag));

        if(instances.length === 0) return;

        elemRow.attr('data-bmk', instances.map(instance => instance.tag).join(', '));   // written to the BOM row field, see writePBOMRefDes

        let parentPath = String(elemRow.attr('data-number-path')).split('|').slice(0, -1).join('|');
        let siblings   = elemTBody.children('.content-item').not(elemRow).filter(function() {
            return (Number($(this).attr('data-level')) === level)
                && (String($(this).attr('data-number-path')).split('|').slice(0, -1).join('|') === parentPath)
                && (getBMK($(this).attr('data-part-number')).length === instances.length);
        });

        elemRow.toggleClass('pbom-quantity-mismatch', instances.length !== quantity)
            .attr('title', (instances.length !== quantity) ? instances.length + ' instances with BMK, BOM quantity ' + quantity : null);

        if(!elemRow.hasClass('node')) {
            elemRow.removeClass('leaf').addClass('node');
            $('<span></span>').prependTo(elemRow.children('.tree-first-col'))
                .addClass('tree-nav')
                .addClass('icon')
                .click(function(e) { clickTreeToggle(e, $(this)); });
        }

        let hidden   = elemRow.hasClass('hidden') || elemRow.hasClass('collapsed');
        let elemLast = elemRow;

        if(elemRow.hasClass('hidden')) elemRow.addClass('collapsed');

        instances.forEach(function(instance, index) {

            let title = instance.tag + ' · ' + elemRow.attr('data-title') + (isBlank(instance.serial) ? '' : ' · SN ' + instance.serial);

            elemLast = newRow(title, partNumber, level + 1, 1, siblings.length > 0).insertAfter(elemLast)
                .toggleClass('hidden', hidden)
                .toggleClass('collapsed', hidden && (siblings.length > 0))
                .click(function(e) { e.stopPropagation(); selectPBOMInstance($(this), partNumber, instance.tag); });

            // cable BMK and length as stored in the instance list (filled by the E-BOM Sync, may be corrected by hand), else paired by order
            siblings.each(function() {
                let tags   = getBMK($(this).attr('data-part-number'));
                let stored = tags.includes(instance.cableTag);
                let tag    = stored ? instance.cableTag : tags[index];
                let length = (stored && !isBlank(instance.cableLength)) ? instance.cableLength : (Number($(this).attr('data-quantity')) || 0) / instances.length;
                $(this).attr('data-bmk', [String($(this).attr('data-bmk') || ''), tag].filter(value => value !== '').join(', '));
                elemLast = newRow(tag + ' · ' + $(this).attr('data-title'), $(this).attr('data-part-number'), level + 2, length, false)
                    .insertAfter(elemLast)
                    .toggleClass('hidden', hidden);
            });

        });

    });

}
// BMK of the Process BOM positions into the BOM row field config.ecadBOM.pbomTagField (Ref Des, shown as column BMK in Fusion).
// Only the field changes, quantity and pin stay; TimeLine reads position, quantity and unit only (view TimeLine Export)
// ponytail: the E location items (86...) are shared by all equipments of this E-BOM, the last saved equipment wins
function writePBOMRefDes() {

    let fieldId = config.ecadBOM.pbomTagField;

    if(isBlank(fieldId)) return Promise.resolve();

    let actions = [];

    $('#pbom-tbody').children('.content-item[data-bmk]').not('.pbom-instance').each(function() {

        let bmk   = $(this).attr('data-bmk');
        let part  = pbomParts.find(part => String(part.edgeId) === String($(this).attr('data-edgeid')));
        let field = isBlank(part) ? null : part.fields.find(field => field.fieldId === fieldId);

        if(isBlank(field) || (String(part.details[fieldId] || '') === bmk)) return;

        let urn = field.urn.split(':').pop().split('.');   // TENANT.wsId.viewId.viewDefId.fieldId

        actions.push({ part : part, bmk : bmk, params : {
            linkParent : part.linkParent,
            linkChild  : part.link,
            edgeId     : part.edgeId,
            quantity   : part.quantity,
            pinned     : String(String(part.details.PIN) === 'true'),
            fields     : [{ link : '/api/v3/workspaces/' + urn[1] + '/views/' + urn[2] + '/viewdef/' + urn[3] + '/fields/' + urn[4], value : bmk }]
        }});

    });

    let errors = 0;

    return actions.reduce((previous, action) => previous.then(() => $.post('/plm/bom-update', action.params).then(function(response) {
        if(response.error) errors++; else action.part.details[fieldId] = action.bmk;
    })), Promise.resolve()).then(function() {
        if(errors > 0) showErrorMessage('Process BOM', 'BMK could not be saved for ' + errors + ' positions');
    }).catch(function(error) {
        console.error(error);
        showErrorMessage('Process BOM', 'BMK could not be saved');
    });

}
// Click on a BMK sub node of the Process BOM: as a click on its row in the instance list (row, 3D instance, M and E BOM)
function selectPBOMInstance(elemClicked, partNumber, tag) {

    let elemGridRow = $('#grids tr.content-item[data-part-number="' + partNumber + '"]').filter(function() {
        return getGridRowDetails($(this), config.mappingTables.fieldIds).tag === tag;
    }).first();

    if(elemGridRow.length === 0) return;

    showCenter('alignment');
    $('#tabs').children('[data-index="' + elemGridRow.closest('.types').attr('data-index') + '"]').click();
    elemGridRow.removeClass('highlighted');
    selectGridItem(elemGridRow);
    elemClicked.addClass('selected');

}
function setPBOMDragSource(id) {

    $('#' + id + '-tbody').children('.content-item').not('.ecad-location').each(function() {

        if(isBlank($(this).attr('data-link'))) return;
        if($(this).attr('draggable') === 'true') return;

        this.setAttribute('draggable', 'true');
        this.addEventListener('dragstart', function(e) {
            let elemRow = $(this);
            e.dataTransfer.setData('text/plain', JSON.stringify({
                link       : elemRow.attr('data-link'),
                title      : elemRow.attr('data-title'),
                partNumber : elemRow.attr('data-part-number'),
                quantity   : Number(elemRow.attr('data-quantity')) || 1,
                source     : (id === 'mcad') ? 'M' : 'E ' + (elemRow.attr('data-location') || '')
            }));
        });

    });

}
// EPLAN BOM: root -> location items (+M1, +E1 ...) -> devices
function getECADLocations() {

    return ecadParts.filter(part => part.level === 1).map(part => ({
        title : part.title.split(' - ').slice(1).join(' - ').split(' [REV')[0],
        link  : part.link
    }));

}
// Match M/E, EPLAN leading for E parts (decision 09.11.2026): E parts are only referenced in the Vault model (position),
// quantity and grouping come from EPLAN. Process BOM = mechanical top level positions without E parts + every EPLAN location
// item with its EPLAN BOM. Saved loose E parts on top level are proposed for removal, E parts missing in EPLAN are reported.
// ponytail: E parts inside mechanical sub assemblies stay in those assemblies (Vault BOM), only the top level is rebuilt
function matchMEP() {

    let pattern       = config.ecadBOM.partNumberPattern;
    let isEPart       = partNumber => !isBlank(pattern) && new RegExp(pattern).test(partNumber);
    let ecadLocations = getECADLocations();
    let locationLinks = ecadLocations.map(location => location.link);
    let ecadNumbers   = ecadParts.map(part => part.partNumber);

    // a new run replaces the proposals of the last run (else quantities add up); manually dropped rows stay
    // ponytail: a manual drop onto a proposed row is part of that proposal and gets replaced too
    $('#pbom-tbody').children('.pbom-match').remove();

    for(let part of mcadParts.filter(part => (part.level === 1) && !isEPart(part.partNumber))) {
        addPBOMItem({ link : part.link, title : part.title, partNumber : part.partNumber, quantity : part.quantity, source : 'M' }, true);
    }

    for(let location of ecadLocations) {
        addPBOMItem({ link : location.link, title : location.title, partNumber : '', quantity : 1, source : 'E ' + location.title }, true);
    }

    $('#pbom-tbody').children('.level-1').not('.pbom-new').not('.pbom-removed').each(function() {
        let elemRow = $(this);
        if(!isEPart(elemRow.attr('data-part-number')) || locationLinks.includes(elemRow.attr('data-link'))) return;
        elemRow.addClass('pbom-removed').css('opacity', 0.4).children('.pbom-source').html('E part, delivered within its EPLAN location');
    });

    let missing = [...new Set(mcadParts.filter(part => isEPart(part.partNumber) && !ecadNumbers.includes(part.partNumber)).map(part => part.partNumber))];

    if(missing.length > 0) showErrorMessage('Match M/E', 'E parts in the mechanical BOM, but not in EPLAN: ' + missing.join(', '));

}
// Process BOM editing: positions are added to / changed in / removed from the first level of the Process BOM root
function addPBOMItem(data, skipSaved) {

    if(isBlank(data.link)) return;

    let elemExisting = $('#pbom-tbody').children('.level-1').not('.pbom-removed').filter(function() {
        return $(this).attr('data-link') === data.link;
    }).first();

    if(elemExisting.length > 0) {
        if(skipSaved && !elemExisting.hasClass('pbom-new')) return;
        let elemInput = elemExisting.find('input.pbom-qty');
        elemInput.val(Number(elemInput.val()) + Number(data.quantity));
        elemExisting.addClass('pbom-changed');
        return;
    }

    let elemRow = genTreeRow('pbom', { title : data.title, link : data.link, partNumber : data.partNumber, level : 1 })
        .appendTo($('#pbom-tbody'))
        .addClass('pbom-new')
        .toggleClass('pbom-match', skipSaved === true);

    addPBOMRowControls(elemRow, data.quantity, data.source || 'manual');

    $('#pbom-no-data').addClass('hidden');
    $('#pbom-content').show();

}
function addPBOMRowControls(elemRow, quantity, source) {

    $('<td></td>').appendTo(elemRow).addClass('pbom-source').html(source);

    $('<input></input>').appendTo($('<td></td>').appendTo(elemRow))
        .attr('type', 'number')
        .addClass('pbom-qty')
        .css('width', '60px')
        .val(Number(quantity) || 1)
        .click(function(e) { e.stopPropagation(); })
        .change(function() { elemRow.addClass('pbom-changed'); });

    $('<div></div>').appendTo($('<td></td>').appendTo(elemRow))
        .addClass('icon')
        .addClass('icon-delete')
        .attr('title', 'Remove from Process BOM')
        .click(function(e) {
            e.stopPropagation();
            if(elemRow.hasClass('pbom-new')) elemRow.remove();
            else elemRow.toggleClass('pbom-removed').css('opacity', elemRow.hasClass('pbom-removed') ? 0.4 : 1);
        });

}
function savePBOM() {

    let changes = getPendingChanges().pbom;

    showConfirmationDialog({
        idParent  : 'main',   // default 'body' looks for #body, which this page does not have
        title     : 'Save Process BOM',
        message   : getPlural(changes.added, 'position', 'positions') + ' added, ' + changes.changed + ' changed, ' + changes.removed + ' removed.<br>'
                  + 'The BMK values of the Process BOM positions are updated from the instance lists as well.',
        labelY    : 'Save',
        labelN    : 'Cancel',
        onConfirm : function() { writePBOMRefDes().then(savePBOMPositions); }
    });

}
function savePBOMPositions() {

    let actions = [];

    $('#pbom-tbody').children('.level-1').each(function() {

        let elemRow  = $(this);
        let quantity = Number(elemRow.find('input.pbom-qty').val()) || 1;

        if(elemRow.hasClass('pbom-new')) {
            actions.push(['/plm/bom-add', { linkParent : links.pbom, linkChild : elemRow.attr('data-link'), quantity : quantity }]);
        } else if(elemRow.hasClass('pbom-removed')) {
            actions.push(['/plm/bom-remove', { link : links.pbom, edgeId : elemRow.attr('data-edgeId') }]);
        } else if(elemRow.hasClass('pbom-changed')) {
            actions.push(['/plm/bom-update', { linkParent : links.pbom, linkChild : elemRow.attr('data-link'), edgeId : elemRow.attr('data-edgeId'), quantity : quantity }]);
        }

    });

    if(actions.length === 0) return;

    $('#overlay').show();

    // sequential: parallel writes to the same BOM may collide on item numbers
    let chain  = Promise.resolve();
    let errors = 0;

    for(let action of actions) chain = chain.then(() => $.post(action[0], action[1]).then(response => { if(response.error) errors++; }));

    chain.then(function() {
        $('#overlay').hide();
        if(errors > 0) showErrorMessage('Process BOM', errors + ' of ' + actions.length + ' changes could not be saved');
        insertBOM(links.pbom, config.appEditor.panels.insertPBOM);
    });

}



// ECAD BOM List
// config.ecadBOM.source = 'bom': the ECAD side is an EPLAN BOM in Items (location nodes -> devices) instead of a grid.
// Device rows get hidden .field-id-* cells so getRowData() and the grid-based sync below work unchanged.
function insertECADBOM(link, paramsECAD) {

    insertBOM(link, {
        id              : 'ecad',
        headerLabel     : paramsECAD.headerLabel,
        singleToolbar   : 'actions',   // same layout as the M-BOM: title + Sync on top, tools + search in a second row
        bomViewName     : config.ecadBOM.bomViewName,
        fieldsIn        : config.ecadBOM.bomFieldsIn,
        hideDescriptorRev : true,   // as the M-BOM
        contentSize     : paramsECAD.contentSize,
        search          : true,
        openInPLM       : true,
        path            : true,
        toggles         : true,
        onClickItem     : function(elemClicked) { selectPBOMRows(elemClicked.hasClass('selected') ? [elemClicked.attr('data-part-number')] : []); },
        afterCompletion : function(id, data) { ecadParts = data.bomPartsList || []; addECADFieldCells(id, data.bomPartsList); moveECADUnitColumn(id); moveECADNumberIntoItem(id); hideEmptyColumns(id); afterECADCompletion(id, data); setPBOMDragSource(id); }
    });

}
// the BOM view lists Unit of Measure last; show it right next to the quantity
function moveECADUnitColumn(id) {

    $('#' + id + '-table tr').each(function() {
        $(this).children('.tree-column-unit_of_measure').insertAfter($(this).children('.tree-column-quantity'));
    });

    $('#' + id + '-thead .tree-column-unit_of_measure').text('Unit');

}
// EPLAN article number as second line below the item instead of an own column: numbers up to 185px wide would not fit
// the E-BOM at the M-BOM's width (decision 25.11.2026); the hidden cells stay for search and data
function moveECADNumberIntoItem(id) {

    let column = '.bom-column-' + config.ecadBOM.bomFields.mpn.toLowerCase();

    $('#' + id + '-tbody').children('.content-item').each(function() {
        let number = $(this).children(column).text().trim();
        if(!isBlank(number)) $('<span></span>').addClass('ecad-item-number').text(number).appendTo($(this).find('.tree-descriptor').first());
    });

    $('#' + id + '-table ' + column).hide();

}
// Unit and ME Class are empty until the item class is maintained: a column shows up as soon as one row has a value
function hideEmptyColumns(id) {

    $('#' + id + '-thead th').each(function() {
        let column = Array.from(this.classList).find(name => name.startsWith('tree-column-') && (name !== 'tree-column-icon'));
        if(isBlank(column)) return;
        let filled = $('#' + id + '-tbody td.' + column).filter(function() { return $(this).text().trim() !== ''; });
        if(filled.length === 0) $('#' + id + '-table .' + column).hide();
    });

}
function addECADFieldCells(id, bomPartsList) {

    let fieldIds  = config.ecadBOM.fieldIds;
    let source    = config.ecadBOM.bomFields;
    let locations = {};
    let isLocation = part => part.hasChildren && isBlank(part.details[source.tag]);   // a device with BMK stays a device even with its own (CAD) BOM below

    for(let part of bomPartsList) if(isLocation(part)) locations[part.partNumber] = part.details[source.title] || part.title;

    $('#' + id + '-tbody').children('.content-item').each(function() {

        let elemRow = $(this);
        let part    = bomPartsList.find(p => String(p.edgeId) === String(elemRow.attr('data-edgeId')));

        if(isBlank(part)) return;
        if(isLocation(part)) { elemRow.addClass('ecad-location'); return; }

        let location = locations[part.parent] || '';
        let tag      = part.details[source.tag] || '';

        let addCell = function(fieldId, value, display) {
            let elemCell = $('<td></td>').appendTo(elemRow).addClass('hidden').addClass('field-id-' + fieldId).attr('data-id', fieldId);
            if(typeof display === 'undefined') elemCell.attr('data-type', 'string').html(value || '');
            else elemCell.attr('data-type', 'single-select').addClass('field-readonly').attr('data-value', value || '').attr('data-display', display || '');
        }

        addCell(fieldIds.location    , location);
        addCell(fieldIds.tag         , tag);
        addCell(fieldIds.item        , part.link, part.title);
        addCell(fieldIds.number      , part.partNumber);
        addCell(fieldIds.title       , part.details[source.title]);
        addCell(fieldIds.manufacturer, '', part.details[source.manufacturer]);
        addCell(fieldIds.mpn         , part.details[source.mpn]);
        addCell(fieldIds.class       , '', part.details[source.class]);
        addCell(fieldIds.partNumber  , part.partNumber);
        addCell(fieldIds.linkMapping , '');

        elemRow.attr('data-tag', tag).attr('data-location', location).attr('data-ecad-quantity', part.totalQuantity);

    });

}
// BMK of an E part: one value or a comma separated list, one per instance (VisiConsult: item field BMK = '=WQ1+M1-MA1,=WQ1+M1-MA2')
function getTags(value) {

    return String(value || '').split(',').map(tag => tag.trim()).filter(tag => tag !== '');

}
// Tag (BMK) is the instance key; without a tag (EPLAN BOM export) fall back to part number + ECAD location
function isECADMatch(ecadItem, gridItem) {

    if(!isBlank(ecadItem.tag.value)) return getTags(ecadItem.tag.value).includes(gridItem.tag.value);

    return (ecadItem.partNumber.value === gridItem.partNumber.value) && (ecadItem.location.value === gridItem.locECAD.value);

}
function afterECADCompletion(id, data) {

    let elemControls = $('#ecad-controls');

    // E-BOM as BOM panel (VisiConsult) brings its own #ecad-controls, so check for the button itself
    if($('#ecad-sync').length === 0) {

        if(elemControls.length === 0) elemControls = $('<div></div>').appendTo($('#ecad-header'))
            .addClass('panel-controls')
            .attr('id', 'ecad-controls');

        $('<div></div>').prependTo(elemControls)
            .attr('id', 'ecad-sync')
            .addClass('button')
            .addClass('with-icon')
            .addClass('icon-link-update')
            .html(config.appAlignment.labels.btnSyncECAD || 'Sync')
            .click(function() {
                syncECADItemsListWithAligment();
            });   


    }

    $('#' + id).find('.content-item').each(function() {

        let elemRow = $(this);
        let link    = elemRow.attr('data-link');
        let rowId   = link.split('/').pop();

        // for(let row of data.rows) {
            
        //     let dataId = getGridRowId(row);

        //     if(rowId == dataId) {
                
        //         let number = getGridRowValue(row, 'NUMBER', '');
        //         let tag    = getGridRowValue(row, 'TAG', '');
                
        //         elemRow.attr('data-part-number', number);
        //         elemRow.attr('data-tag', tag);
                
        //         break;

        //     }
        // }

        elemRow.click(function() {

            selectECADInstance($(this));

        });

    });

    let elemTHead = $('#' + id + '-thead');
    let elemTHRow = elemTHead.children().first();
    let elemTBody = $('#' + id + '-tbody');    

    $('<th></th>').prependTo(elemTHRow).addClass('ecad-sync-status-column');    

    elemTBody.children().each(function() {

        let elemRow = $(this);

        if(elemRow.hasClass('content-item')) {
            $('<td></td>').prependTo(elemRow).addClass('ecad-sync-status-column');
        } else {
            elemRow.attr('colspan', '200');
        }

    });

    completionEvents.ecad = true;

    enableControlsUponCompletion();

}
function selectECADInstance(elemClicked) {

    let number       = elemClicked.attr('data-part-number');
    let tag          = elemClicked.attr('data-tag');
    let locViewer = '';

    if(isBlank(number)) return;

    for(let workspace of workspaces) {

        gridResetSelection(workspace.id);
        $('#' + workspace.id + '-tbody').children('.mcad-filtered').removeClass('mcad-filtered');   // filter left by a click in the M-BOM

        let rows = gridFilterRows(workspace.id, [ { attribute : 'data-part-number', value : number } ]);

        // select tab if grid rows.length > 0

        for(let row of rows) {
            if(getTags(tag).includes(getGridRowDetails(row, config.mappingTables.fieldIds).tag)) {
                locViewer = row.attr('data-instance-path');
                row.addClass('highlighted');
            }
        }

    }

    console.log(locViewer);

    if(locViewer === '') bomDisplayItemByPartNumber(number, true, true); else bomDisplayItemByPath(locViewer);

    // E part with another number in the M-BOM (order number, see getECADPartNumbers)
    if($('#mcad-tbody').children('.selected').length === 0) {
        let mcadPart = mcadParts.find(part => getECADPartNumbers(part.partNumber).includes(number));
        if(!isBlank(mcadPart)) treeDisplayItemByPropertyValue('mcad', 'data-part-number', mcadPart.partNumber);
    }

    highlightInViewer(number, locViewer);


}
function updateECADSyncColumn() {

    let elemTBody = $('#ecad-tbody');

    elemTBody.children('.content-item').not('.ecad-location').each(function() {

        let elemRow   = $(this);
        let elemCell  = $(this).children('.ecad-sync-status-column').first();
        let ecadItem  = getRowData(elemRow, config.ecadBOM.fieldIds);
        let status    = 'missing';
        let workspace = getECADWorkspace(ecadItem);

        if(workspace === null) status = 'e-only';
        else {

            const elemTable = $('#' + workspace.id + '-tbody');

            elemTable.children('.content-item').each(function() {

                let elemRow  = $(this);
                let gridItem = getRowData(elemRow, config.mappingTables.fieldIds);

                if(isECADMatch(ecadItem, gridItem)) {

                    status = 'matching-tag';

                    if(ecadItem.location.value === gridItem.locECAD.value) {

                        status = 'matching-location'

                        if(ecadItem.manufacturer.value === gridItem.manufacturer.value) {
                            if(ecadItem.mpn.value === gridItem.mpn.value) {
                                status = 'exact-match';
                            }
                        }

                    }

                }

            });

        }
        
        let elemIcon = $('<div></div>').addClass('icon');

        elemRow.removeClass('status-missing').removeClass('status-mapped').removeClass('status-match');

        switch(status) {

            case 'e-only':   // the normal case (most rows): no symbol, only deviations and matches are marked
                elemRow.addClass('status-e-only');
                break;

            case 'missing':
                elemRow.addClass('status-missing');
                elemIcon.addClass('icon-important')
                    .addClass('filled')
                    .attr('title', config.appAlignment.labels.tooltipMissing);
                break;

            case 'matching-tag':
                elemRow.addClass('status-mapped');
                elemIcon.addClass('icon-tag')
                    .addClass('filled')
                    .attr('title', config.appAlignment.labels.tooltipMatchingTag);
                break;

            case 'matching-location':
                elemRow.addClass('status-mapped');
                elemIcon.addClass('icon-delete-column')
                    .attr('title', config.appAlignment.labels.tooltipMatchDiff);
                break;

            case 'exact-match':
                elemRow.addClass('status-match');
                elemIcon.addClass('icon-released')
                    .addClass('filled')
                    .attr('title', config.appAlignment.labels.tooltipMatch);
                break;


        }

        elemCell.html('').append(elemIcon);

    });

}
function getRowData(elemRow, fieldIds) {

    let result = {};
    let keys   = Object.keys(fieldIds);

    for(let key of keys) {

        let elemCell =  elemRow.find('.field-id-' + fieldIds[key]);
        result[key]  = getFieldValue(elemCell);

    }

    result.link = elemRow.attr('data-link');

    return result;

}
// grids are filled via the marker checkboxes: the grid already holding the part number wins, ME_CLASS only as fallback
function getECADWorkspace(ecadItem) {

    return workspaces.find(workspace => $('#' + workspace.id + '-tbody .content-item[data-part-number="' + ecadItem.partNumber.value + '"]').length > 0)
        || getMatchingWorkspace(ecadItem.class.display);

}
function getMatchingWorkspace(className) {

    if(typeof className === 'undefined') return null;

    for(let workspace of workspaces) {
        if(workspace.label.toLowerCase() == className.toLowerCase()) return workspace
    }

    return null;

}
// Cable of an instance: the sibling in the same E-BOM location with a BMK list of the same length (-WD1..5 next to -MA1..5),
// paired in BMK order, length = its quantity / count. Fills empty cells only, so manual corrections stay
// ponytail: pairing by order and even split until EPLAN delivers target BMK and length per cable
function fillCableFields(gridRow, ecadRow, tags, tag) {

    let f = (config.itemUsages || {}).instanceFields;

    if(isBlank(f) || isBlank(tag) || !tags.includes(tag)) return;

    let numeric = (a, b) => a.localeCompare(b, undefined, { numeric : true });
    let bmk     = part => getTags(part.details[config.ecadBOM.bomFields.tag]).sort(numeric);
    let part    = ecadParts.find(part => String(part.edgeId) === String(ecadRow.attr('data-edgeId')));

    if(isBlank(part)) return;

    let index = [...tags].sort(numeric).indexOf(tag);
    let isDevice = other => workspaces.some(workspace => workspace.label === other.details[config.ecadBOM.bomFields.class]);   // a motor/sensor next to it is no cable
    let cable    = ecadParts.find(other => (other !== part) && (other.parent === part.parent) && (other.level === part.level) && (bmk(other).length === tags.length) && !isDevice(other));

    if(isBlank(cable)) return;

    let set = function(fieldId, value) {
        let elemCell  = gridRow.find('.field-id-' + fieldId);
        let elemInput = elemCell.children().first();
        if(!isBlank(elemInput.val())) return;
        elemInput.val(value);
        elemCell.addClass('changed');
        gridRow.addClass('changed');
    };

    set(f.cableTag   , bmk(cable)[index]);
    set(f.cableLength, String(Math.round(Number(cable.quantity) / tags.length * 100) / 100));

}
function syncECADItemsListWithAligment() {

    $('#overlay').show();

    let requests       = [];
    let elemTBody      = $('#ecad-tbody');
    let fieldIdMapping = config.ecadBOM.fieldIds.linkMapping;

    elemTBody.children('.content-item').not('.ecad-location').each(function() {

        let ecadRow   = $(this);
        let ecadItem  = getRowData(ecadRow, config.ecadBOM.fieldIds);
        let workspace = getECADWorkspace(ecadItem);
        let capacity  = Number(ecadRow.attr('data-ecad-quantity')) || 1;   // without tag: one ECAD BOM row serves <quantity> instances
        let tags      = getTags(ecadItem.tag.value);

        console.log(ecadItem);

        if(workspace !== null) {

            let byId     = row => Number(getRowData($(row), config.mappingTables.fieldIds).id.value) || 0;
            let elemRows = $($('#' + workspace.id + '-tbody .content-item').toArray().sort((a, b) => byId(a) - byId(b)));   // BMK in ID order: ID 1 = first BMK
            let used     = elemRows.toArray().map(row => getRowData($(row), config.mappingTables.fieldIds).tag.value).filter(tag => tags.includes(tag));

            capacity -= used.length;

            // BMK list on the item: rows without BMK of this part get the free BMK in list order
            if((tags.length > 0) && (tags.length !== Number(ecadRow.attr('data-ecad-quantity')))) {
                showErrorMessage('BMK', ecadItem.partNumber.value + ': ' + tags.length + ' BMK for quantity ' + ecadRow.attr('data-ecad-quantity') + ' in the E-BOM');
            }

            elemRows.each(function() {

                let gridRow     = $(this);
                let gridItem    = getRowData(gridRow, config.mappingTables.fieldIds);
                let linkMapping = gridRow.attr('data-link');
                let isMatch     = false;

                console.log(gridItem);

                if(tags.includes(gridItem.tag.value)) {
                    isMatch = true;
                } else if((capacity > 0) && (ecadItem.partNumber.value === gridItem.partNumber.value) && ((tags.length === 0) || isBlank(gridItem.tag.value))) {
                    isMatch = isBlank(gridItem.locECAD.value) || (gridItem.locECAD.value === ecadItem.location.value);
                    if(isMatch) capacity--;
                    let free = tags.find(tag => !used.includes(tag));
                    if(isMatch && !isBlank(free)) {
                        gridRow.find('.field-id-' + config.mappingTables.fieldIds.tag).children().first().val(free);
                        used.push(free);
                    }
                }

                if(isMatch) fillCableFields(gridRow, ecadRow, tags, gridRow.find('.field-id-' + config.mappingTables.fieldIds.tag).children().first().val());

                if(isMatch) {

                    updateMappingRowFromECADItem(gridRow, ecadItem);

                    if(config.ecadBOM.source === 'bom') return;   // no grid row to write LINK_MAPPING back to

                    let elemFieldMapping = ecadRow.find('.field-id-' + fieldIdMapping);
                        elemFieldMapping.attr('data-value', linkMapping);

                    let params = {
                        link  : links.ecad,           
                        rowId : ecadRow.attr('data-link').split('/').pop(),    
                        data  : [
                            { fieldId : config.ecadBOM.fieldIds.location     , type : 'string'        , value : ecadItem.location.value },
                            { fieldId : config.ecadBOM.fieldIds.tag          , type : 'string'        , value : ecadItem.tag.value },
                            { fieldId : config.ecadBOM.fieldIds.item         , type : 'single-select' , value : ecadItem.item.lookup },
                            { fieldId : config.ecadBOM.fieldIds.number       , type : 'string'        , value : ecadItem.number.value },
                            { fieldId : config.ecadBOM.fieldIds.title        , type : 'string'        , value : ecadItem.title.value },
                            { fieldId : config.ecadBOM.fieldIds.manufacturer , type : 'single-select' , value : ecadItem.manufacturer.lookup },
                            { fieldId : config.ecadBOM.fieldIds.mpn          , type : 'string'        , value : ecadItem.mpn.mpn },
                            { fieldId : config.ecadBOM.fieldIds.class        , type : 'single-select' , value : ecadItem.class.lookup },
                            { fieldId : config.ecadBOM.fieldIds.partNumber   , type : 'string'        , value : ecadItem.partNumber.value },
                            { fieldId : config.ecadBOM.fieldIds.linkMapping  , type : 'string'        , value : linkMapping },
                        ]
                    }

                    console.log(params);

                    requests.push($.post('/plm/update-grid-row', params));


                    // updateECADItemFromMappingRow(gridRow, ecadRow);
                }

            });
        }

    });

    Promise.all(requests).then(function(responses) {
        $('#overlay').hide();
        updateECADSyncColumn();
        updateAlignmentsSyncColumn();
        insertPBOMInstanceRows();
    })

}
function updateMappingRowFromECADItem(elemRow, ecadItem) {

    elemRow.addClass('changed');

    console.log()

    updateGridRowCellFromECADItem(elemRow, config.mappingTables.fieldIds.linkECAD    , ecadItem.item        );
    updateGridRowCellFromECADItem(elemRow, config.mappingTables.fieldIds.locECAD     , ecadItem.location    );
    updateGridRowCellFromECADItem(elemRow, config.mappingTables.fieldIds.manufacturer, ecadItem.manufacturer);
    updateGridRowCellFromECADItem(elemRow, config.mappingTables.fieldIds.mpn         , ecadItem.mpn         );
    updateGridRowCellFromECADItem(elemRow, config.mappingTables.fieldIds.linkECADBOM , ecadItem.link        );

}
function updateGridRowCellFromECADItem(elemRow, fieldId, ecadItemData) {

    console.log(fieldId);
    console.log(ecadItemData);

    let elemField =  elemRow.find('.field-id-' + fieldId);

    if(elemField.length === 0) return;

    setFieldValue(elemField, (ecadItemData.type === 'string') ? ecadItemData.value : ecadItemData);   // empty text would else be written as [object Object]

}



// Highlight matching instance upon selection in Inventor
// selectInstance('002771.iam|Build Assembly:1|94500A231:2')
// selectInstance('01-0289.iam|01-0745:1|01-0743:1')
function selectInstance(locViewer) {

    console.log('selectInstance START')

    if(isBlank(locViewer)) return;

    for(let workspace of workspaces) {

        let fieldId = config.mappingTables.fieldIds.locViewer;

        $('#' + workspace.id + '-table').find('.field-id-' + fieldId).each(function() {

            let elemInput = $(this).children('input');
            let value     = elemInput.val();

            if(value === locViewer) {
                selectGridItem(elemInput.closest('tr'));
                $('#tabs').children().eq(workspace.index).click();
                return;
            }
                
        });
            
    }

    sendAddinMessage = true;

}


// Highlight matching items upon selection in viewer
// function onViewerSelectionChangedDone(viewerInstance, partNumbers, event) {

//     if(partNumbers.length === 0) return;

//     let partNumber = partNumbers.pop();
//     let instanceId = event.dbIdArray[0];

//     treeDisplayItemByPropertyValue('bom', 'data-part-number', partNumber);

//     $('#grids').find('tr.content-item').removeClass('selected').removeClass('highlighted');

//     for(let index = 0; index < workspaces.length; index++) {

//         let gridRows = getGridRows(index);

//         for(let gridRow of gridRows) {

//             if(gridRow.instanceId == instanceId) {                    
//                 gridRow.elem.addClass('highlighted');
//                 $('#grids').children().addClass('hidden');
//                 $('#table-' + index).removeClass('hidden');
//                 index =  workspaces.length + 1;
//             } else if(gridRow.partNumber === partNumber) {
//                 gridRow.elem.addClass('selected');

//             }
//         }
//     }

// }
// function selectContentRow(elemRow) {

//     console.log('selectContentRow');

//     let partNumber = elemRow.attr('data-part-number');
//     let dbId       = elemRow.attr('data-viewer-dbid');
    
//     $('#grids').find('tr.selected'   ).removeClass('selected'   );
//     $('#grids').find('tr.highlighted').removeClass('highlighted');
    
//     $('#grids').find('tr').each(function() {
//         let pn = $(this).attr('data-part-number');
//         if(pn === partNumber) $(this).addClass('selected');
//     });

//     elemRow.removeClass('selected').addClass('highlighted');

//     bomDisplayItemByPartNumber(partNumber);

//     viewerHighlightInstances(partNumber, [dbId], {
//         ghosting : true
//     });

// }


// Sync from MCAD Tree
function syncMCADItemsListWithAligment() {

    // Match is based on 
    // - Part Number
    // - Viewer Location

    if($('#mcad-mcad-sync').hasClass('disabled')) return;

    $('#overlay').show();
    $('#mcad-sync').show();
    $('*').removeClass('mcad-sync-result-match');
    $('*').removeClass('mcad-sync-result-update');
    $('*').removeClass('mcad-sync-result-new');
    $('*').removeClass('mcad-sync-result-mismatch');

    let iWS   = 0;
    let grids = [];

    for(let workspace of workspaces) {

        let gridRows = getGridRows(iWS);
        let refresh  = false;

        $('#' + workspace.id).removeClass('no-mcad-sync');

        workspace.counters = {
            match    : 0,
            update   : 0,
            new      : 0,
            mismatch : 0
            // ecad     : 0
        }

        // console.log(workspace);
        // console.log(gridRows);
        // console.log(workspace.items);

        insertGridSyncColumn(workspace.id);

        for(let item of workspace.items) {

            for(let instance of item.instances) {
                
                instance.action = instance.action || 'add';
                instance.status = 'new';

                for(let gridRow of gridRows) {
                    if(item.partNumber === gridRow.partNumber) {
                        if(instance.instancePath == gridRow.locViewer) {

                            if(!gridRow.elem.hasClass('new')) {
                                instance.status = 'match';
                                instance.action = '';
                                workspace.counters.match++;
                                setAlignmentRowMCADSyncStatus(workspace, gridRow, 'match');
                            } else {
                                instance.action = '';
                            }

                            gridRow.elem.attr('data-mapped', true);

                        } else if(!isBlank(instance.boundingBox) && (gridRow.boundingBox === JSON.stringify(instance.boundingBox))) {   // instances without geometry have no box to match by
                            
                            instance.status = 'update';
                            instance.action = 'update';
                            workspace.counters.update++;
                            
                            gridRow.elem.attr('data-mapped', true);
                            gridRow.elem.addClass('changed');

                            let elemCell = gridRow.elem.find('.field-id-' + config.mappingTables.fieldIds.locViewer);
                                elemCell.children().first().val(instance.locViewer);
                                elemCell.addClass('changed');
                        
                            setAlignmentRowMCADSyncStatus(workspace, gridRow, 'update');

                        }

                    }
                }

                if(instance.status === 'new') workspace.counters.new++;

            }

        }

        for(let item of workspace.items) {
            
            let gridGroups = getGridGroups(iWS);
            let elemGroup  = null;

            gridGroups.each(function() {
                let gridGroup = $(this);
                if(gridGroup.attr('data-title') === item.partNumber) {
                    elemGroup = gridGroup;
                }
            });

            for(let instance of item.instances) {
                if(instance.action == 'add') {
                    
                    if(elemGroup === null) elemGroup = insertGridGroup(workspace.id, item.partNumber);
                    
                    let elemRow  = insertGridRow(workspace.id, null, null, item.partNumber);
                    let elemCell = insertGridSyncCell(elemRow);


                    // let gridData = getGridRowDetails(elemRow, config.mappingTables.fieldIds);

                    // elemRow.find('.field-id-' + config.mappingTables.fieldIds.source     ).children().first().val('M');
                    elemRow.find('.field-id-' + config.mappingTables.fieldIds.id         ).children().first().val(instance.instanceId);
                    elemRow.find('.field-id-' + config.mappingTables.fieldIds.partNumber ).children().first().val(item.partNumber);
                    elemRow.find('.field-id-' + config.mappingTables.fieldIds.title      ).children().first().val(item.details.TITLE);
                    elemRow.find('.field-id-' + config.mappingTables.fieldIds.rootMCAD   ).children().first().val(item.root);
                    elemRow.find('.field-id-' + config.mappingTables.fieldIds.locMCAD    ).children().first().val(instance.path);
                    elemRow.find('.field-id-' + config.mappingTables.fieldIds.locViewer  ).children().first().val(instance.instancePath);
                    elemRow.find('.field-id-' + config.mappingTables.fieldIds.boundingBox).children().first().val(JSON.stringify(instance.boundingBox));

                    let elemField = elemRow.find('.field-id-' + config.mappingTables.fieldIds.linkMCAD);

                    setFieldValue(elemField, item.link, item.title);

                    elemRow.find('input').click(function() {
                        selectGridItem($(this).closest('tr'));
                    });

                    elemRow.addClass('mcad-sync-result-new');

                    $('<div></div>').appendTo(elemCell)
                        .addClass('with-icon')
                        .addClass('icon-create')
                        .addClass('filled')
                        .html('New')
                        .attr('title', 'This line will be added to match the BOM instances');

                    let elemActions = $('<div></div>').appendTo(elemCell)
                        .addClass('sync-actions')

                    $('<div></div>').appendTo(elemActions)
                        .addClass('button')
                        .addClass('match-select')
                        .html('Select')
                        .attr('title', 'Match the instance to this line')
                        .click(function(e) {
                            e.preventDefault();
                            e.stopPropagation();
                            selectInstanceMapping($(this));
                            stopInstanceMapping($(this));
                        });

                    $('#' + workspace.id + '-no-data').hide();
                    $('#' + workspace.id + '-content').show();

                    instance.action = '';

                }
            }
            
        }

        for(let gridRow of gridRows) {
            if(gridRow.elem.attr('data-mapped') === 'false') {
                // let source = gridRow.elem.attr('data-source') || 'M';
                // let isECAD = (source === 'E');
                // if(isECAD) {    
                    // // setRowMCADSyncStatus(workspace, gridRow, 'ecad');
                    // workspace.counters.ecad++;
                // } else {
                    setAlignmentRowMCADSyncStatus(workspace, gridRow, 'mismatch');
                    workspace.counters.mismatch++;
                // }
            }
        }

        $('#mcad-sync-matches' ).children().eq(iWS + 2).html(workspace.counters.match);
        $('#mcad-sync-update'  ).children().eq(iWS + 2).html(workspace.counters.update);
        $('#mcad-sync-new'     ).children().eq(iWS + 2).html(workspace.counters.new);
        $('#mcad-sync-mismatch').children().eq(iWS + 2).html(workspace.counters.mismatch);
        // $('#mcad-sync-ecad'    ).children().eq(iWS + 2).html(workspace.counters.ecad);

        if(refresh) grids.push(iWS);

        iWS++;

    }

    return;

}
function insertGridSyncColumn(id) {

    let classNameID = 'field-id-' + config.mappingTables.fieldIds.id;

    let elemTHRef = $('#' + id + '-thead .' + classNameID);
    // let elemTHRow = elemTHead.children().first();
    let elemTBody = $('#' + id + '-tbody');


    $('<th></th>').insertAfter(elemTHRef)
        .addClass('mcad-sync-status-column')
        .html('Sync Result');

    elemTBody.children().each(function() {

        let elemRow = $(this);

        if(elemRow.hasClass('content-item')) {
            insertGridSyncCell(elemRow, config.mappingTables.fieldIds.id, 'mcad-sync-status-column');
        } else {
            elemRow.attr('colspan', '200');
        }

    });

}
function insertGridSyncCell(elemRow, fieldIdRef, className) {

    let elemCell  = elemRow.children('.' + className).first();
    

    if(elemCell.length === 0) {
        
        let selectRef   = '.field-id-' + fieldIdRef;
        let elemCellRef = elemRow.children(selectRef).first();
        
        elemCell = $('<td></td>').insertAfter(elemCellRef).addClass(className);

    }

    return elemCell;

}
function removeGridSyncColumns() {

    $('.mcad-sync-status-column').remove();

}
function getGridGroups(index) {

    let elemTBody = $('#table-' + index + '-tbody');

    return elemTBody.children('.table-group');

}
function getGridRows(index) {

    let results   = [];
    let elemTBody = $('#table-' + index + '-tbody');
    let columns   = config.mappingTables.fieldIds;

    elemTBody.children('.content-item').each(function() {

        let gridRow = getGridRowDetails($(this), columns);
        gridRow.elem = $(this);
        results.push(gridRow);

    });

    return results;

}
function getGridRowDetails(elemRow, columns) {

    let gridRow  =  {
        tag        : '',
        partNumber : '',
        locMCAD    : '',
        locViewer  : '',
        status     : 'mismatch'
    }

    elemRow.children().each(function() {

        let elemCell = $(this);
        let fieldId  = elemCell.attr('data-id');

        gridRow.partNumber = elemRow.attr('data-part-number');
        gridRow.locMCAD    = elemRow.attr('data-loc-mcad');

        if(!isBlank(fieldId)) {

            switch(fieldId) {

                case columns.tag:
                    gridRow.tag = elemCell.children().first().val();
                    break;                

                case columns.locViewer:
                    gridRow.locViewer = elemCell.children().first().val();
                    break;

                case columns.boundingBox:
                    gridRow.boundingBox = elemCell.children().first().val();
                    break;

            }

        }           
        
    });

    return gridRow;

}
function setAlignmentRowMCADSyncStatus(workspace, gridRow, status) {

    let elemCell = gridRow.elem.find('.mcad-sync-status-column');
        elemCell.html('');

    let elemIcon = $('<div></div>').appendTo(elemCell).addClass('with-icon');

    switch(status) {

        case 'match':
            gridRow.elem.addClass('mcad-sync-result-match');
            elemIcon.addClass('icon-checkmark')
                .addClass('filled')
                .html('Match')
                .attr('title', 'This line is in sync with the BOM')
            break;

        case 'update':
            gridRow.elem.addClass('mcad-sync-result-update');
            elemIcon.addClass('icon-product-alert')
                .addClass('filled')
                .html('Update')
                .attr('title', 'This instance has been moved in the structure, but will be mapped based on matching bounding box');
            break;

        case 'ecad':
            gridRow.elem.addClass('mcad-sync-result-ecad');
            elemIcon.addClass('icon-cpu')
                .addClass('filled')
                .html('ECAD Item')
                .attr('title', 'This instance has been added from ECAD BOM');
            break;            

        case 'mismatch':
            gridRow.elem.addClass('mcad-sync-result-mismatch');
            elemIcon.addClass('icon-warning')
                .attr('title', 'Requires manual action as there is no match in BOM')
                .addClass('filled')
                // .html('Requires Action')
                .css('color', colors.list[workspace.colorIndex]);

            let elemActions = $('<div></div>').appendTo(elemCell)
                    .addClass('sync-actions')

            $('<div></div>').appendTo(elemActions)
                .addClass('button')
                .addClass('match-start')
                .html('Match')
                .attr('title', 'Match this row to a new row')
                .click(function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    startInstanceMapping($(this));
                });

            $('<div></div>').appendTo(elemActions)
                .addClass('button')
                .addClass('match-stop')
                .html('Stop')
                .attr('title', 'Stop matching this row to an existing one')
                .click(function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    stopInstanceMapping($(this));
                });

            break;

    }

}
function setAlignmentRowECADSyncStatus(elemRow, elemCellSync) {

    elemCellSync.html('');
    elemRow.removeClass('ecad-sync-result-missing ecad-sync-result-different ecad-sync-result-match');

    // missing = no ECAD item assigned; match = E-BOM still has this part at the assigned E location; different = assigned, but not (anymore) in the E-BOM there
    let gridItem = getRowData(elemRow, config.mappingTables.fieldIds);
    let status   = 'missing';
    let elemIcon = $('<div></div>').appendTo(elemCellSync).addClass('icon');

    if(!isBlank(gridItem.linkECAD.value)) {
        let inECAD = $('#ecad-tbody').children('.content-item').filter(function() {
            return ($(this).attr('data-part-number') === gridItem.partNumber.value) && ($(this).attr('data-location') === gridItem.locECAD.value);
        }).length > 0;
        status = inECAD ? 'match' : 'different';
    }

    switch(status) {

        case 'missing':
            elemRow.addClass('ecad-sync-result-missing');
            elemIcon.addClass('icon-warning')
                .addClass('filled')
                .attr('title', config.appAlignment.labels.tooltipAlignMissing);
            break;

        case 'different':
            elemRow.addClass('ecad-sync-result-different');
            elemIcon.addClass('icon-join')
                .addClass('filled')
                .attr('title', config.appAlignment.labels.tooltipAlignDiffer);
            break;

        case 'match':
            elemRow.addClass('ecad-sync-result-match');
            elemIcon.addClass('icon-check')
                .addClass('filled')
                .attr('title', config.appAlignment.labels.tooltipAlignMAtch);   // label key spelled this way in settings.js
            break;


    }

}
function startInstanceMapping(elemClicked) {

    $('*').removeClass('selected-for-mapping');
    $('.mcad-sync-result-match').addClass('mapping-hidden');   // not 'hidden': these are grid rows, saveGridData would remove them
    $('.mcad-sync-result-update').addClass('mapping-hidden');
    $('.mapped').addClass('mapping-hidden');

    elemClicked.closest('table').addClass('mapping-start');

    let elemRow = elemClicked.closest('tr');
        elemRow.addClass('selected-for-mapping');

}
function stopInstanceMapping(elemClicked) {

    $('*').removeClass('mapping-start');

    $('*').removeClass('selected-for-mapping');
    $('.mcad-sync-result-match').removeClass('mapping-hidden');
    $('.mcad-sync-result-update').removeClass('mapping-hidden');
    $('.mapped').removeClass('mapping-hidden');

}
function selectInstanceMapping(elemClicked) {

    let elemTarget = elemClicked.closest('tr');
        elemTarget.addClass('mapped');

    let elemIcon = elemTarget.find('.sync-status').find('.icon');
        elemIcon.removeClass('icon-create').addClass('icon-swap-circle');

    let elemSource = $('.selected-for-mapping');
        elemSource.addClass('hidden');

    copyInstanceValues(elemSource, elemTarget);    

}
function copyInstanceValues(elemSource, elemTarget) {
    
    let elemTop      = elemSource.closest('.panel-top');
    let indexTop     = Number(elemTop.attr('data-index'));
    let workspace    = workspaces[indexTop];
    let sourceValues = elemSource.find('input');
    let targetValues = elemTarget.find('input');
    let index        = 0;
    let fieldsEx     = [];

    fieldsEx.push(config.mappingTables.fieldIds.partNumber);
    fieldsEx.push(config.mappingTables.fieldIds.title);
    fieldsEx.push(config.mappingTables.fieldIds.revision);
    fieldsEx.push(config.mappingTables.fieldIds.path);
    fieldsEx.push(config.mappingTables.fieldIds.instanceId);
    fieldsEx.push(config.mappingTables.fieldIds.locViewer);
    fieldsEx.push(config.mappingTables.fieldIds.boundingBox);

    sourceValues.each(function() {

        let elemInput = targetValues.eq(index);
        let idInput   = elemInput.attr('data-id');

        if(!fieldsEx.includes(idInput)) {
            elemInput.val($(this).val());
            elemInput.parent().addClass('changed');
        }

        index++;
        
    })

}