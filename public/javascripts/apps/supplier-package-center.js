let allPackages = [];
let selectedPackageLink = null;
let currentSharedItems = [];
let bulkExportViews = [];
let sourcingItems = null;   // /sourcing/items, loaded once; [] when Intelligent Sourcing is unavailable
let attentionOnly = false;  // list shows only flagged packages
let firstStep     = null;   // { step, status } of the earliest workflow step, set after loading

$(document).ready(function() {
    appendOverlay();
    insertMenu();
    setUIEvents();
    loadPackages();
});

function setUIEvents() {
    window.addEventListener('message', onSourcingMessage);
    $('#apply-supplier').change(renderApplyPreview);
    $('#apply-confirm').change(updateApplyButton);
    $('#apply-package').click(applyToPackage);
    $('#refresh').click(loadPackages);
    $('#package-search').on('input', debounce(renderPackageTable, 200));
    bindItemPicker('#item-query', '#item-pick', function(match, label, count) { showItemSourcing(match, label, count); });
    bindItemPicker('#pkg-item-query', '#pkg-item-pick', function(match, label, count) { renderSourcing(match, label, count); });
    $('#filter-type, #filter-supplier, #filter-has-items').change(function() { renderSummary(); renderPackageTable(); });
    $('#clear-filters').click(clearFilters);
    $('#attention-toggle').on('click keydown', function(e) {
        if(e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        attentionOnly = !attentionOnly;
        renderSummary();
        renderPackageTable();
    });
    $('#close-package-detail').click(function() {
        $('#package-detail-panel').addClass('hidden').removeClass('item-mode');
        $('body').removeClass('with-package-detail');
        $('.package-row').removeClass('selected');
        selectedPackageLink = null;
        currentSharedItems = [];
        $('#bulk-export-panel').addClass('hidden');
        $('#item-viewer-panel').addClass('hidden');
        $('#transition-confirm').addClass('hidden').html('');
    });
    $('#new-package').click(openCreatePackage);
    $('#back-to-package').click(closeExport);
    $('#export-all-excel').click(exportAllExcel);
    $('#attach-all-excel').click(attachAllExcel);
    $('#export-all-zip').click(exportAllZip);
}

function openCreatePackage() {
    const wsId = getPackagesWorkspaceId();
    if(isBlank(wsId)) return;

    insertCreate([], [wsId], {
        id            : 'create-package',
        headerLabel   : 'Create New Supplier Package',
        afterCreation : function(id, link) {
            $('#overlay').hide();
            loadPackages();
        }
    });
}

function openExport(link) {
    $('#export-frame').attr('src', '/bom-export-attachment-studio?link=' + encodeURIComponent(link) + '&embedded=true');
    $('#workspace').addClass('hidden');
    $('#export-view').removeClass('hidden');
}

function closeExport() {
    $('#export-view').addClass('hidden');
    $('#workspace').removeClass('hidden');
    $('#export-frame').attr('src', '');
}

function debounce(fn, delay) {
    let timer = null;
    return function() {
        clearTimeout(timer);
        const args = arguments;
        const context = this;
        timer = setTimeout(function() { fn.apply(context, args); }, delay);
    };
}

function getPackagesWorkspaceId() {
    return config.workspaceId || common.workspaceIds.supplierPackages;
}

function loadPackages() {
    const wsId = getPackagesWorkspaceId();
    if(isBlank(wsId)) return;

    $('#overlay').show();

    $.post('/plm/search', {
        wsId     : wsId,
        filter   : [],
        fields   : config.listFields || ['NUMBER', 'TYPE', 'WORKFLOW_STATUS', 'SUPPLIER'],
        pageSize : 500
    }, function(response) {
        $('#overlay').hide();

        const rows = (response.data && Array.isArray(response.data.row)) ? response.data.row : [];

        allPackages = rows.map(function(row) {
            return {
                dmsId      : row.dmsId,
                link       : '/api/v3/workspaces/' + wsId + '/items/' + row.dmsId,
                descriptor : getFieldText(row, 'DESCRIPTOR'),
                number     : getFieldText(row, 'NUMBER'),
                title      : getFieldText(row, 'TITLE'),
                type       : getFieldText(row, 'TYPE'),
                status     : getFieldText(row, 'WORKFLOW_STATUS'),
                step       : toNumber(getFieldText(row, 'STEP')),
                supplier   : getFieldText(row, 'SUPPLIER'),
                submitted  : toDate(row.data && row.data.SUBMITTAL_DATE && row.data.SUBMITTAL_DATE.value),
                daysToTarget : toNumber(getFieldText(row, 'DAYS_TO_NEXT_TARGET_DATE')),
                lineItems  : toNumber(getFieldText(row, 'TOTAL_ITEMS_COUNTER')),   // grid line items, separate from the Shared Items field
                itemCount  : null
            };
        });

        firstStep = allPackages.filter(function(p) { return p.step !== null; })
            .reduce(function(min, p) { return (!min || p.step < min.step) ? { step : p.step, status : p.status } : min; }, null);

        populateFilterOptions();
        renderSummary();
        renderPackageTable();
        loadItemCounts();
        openPackageFromUrl();
    });
}

let packageFromUrlOpened = false;
function openPackageFromUrl() {
    if(packageFromUrlOpened) return;
    packageFromUrlOpened = true;

    const dmsId = new URLSearchParams(window.location.search).get('package');
    const pkg   = allPackages.find(function(p) { return String(p.dmsId) === String(dmsId); });
    if(!pkg) return;

    selectPackage(pkg.link);
    const elemRow = $('.package-row[data-link="' + pkg.link + '"]');
    if(elemRow.length) elemRow[0].scrollIntoView({ block : 'center' });
}

// Shared Items are not part of the search result (the field comes back empty), so they are counted in the background.
// Line items (TOTAL_ITEMS_COUNTER) arrive with the search and are shown right away; only packages without lines wait.
// Packages with lines are skipped: their count is already known and settles the "no items" rule.
let itemCountRun = 0;   // a reload starts a new run; callbacks of an older run are dropped

function loadItemCounts() {
    const run         = ++itemCountRun;
    const concurrency = 3;   // browsers allow ~6 connections per host: keep some free for the user's own clicks and the embedded Sourcing
    const queue       = allPackages.filter(function(p) { return !(p.lineItems > 0); });
    let nextIndex = 0;
    let pending = queue.length;

    if(pending === 0) { loadItemChoices(); return; }

    function runNext() {
        if(run !== itemCountRun || nextIndex >= queue.length) return;
        const pkg = queue[nextIndex++];

        $.get('/plm/details', { link : pkg.link, useCache : true }, function(response) {
            if(run !== itemCountRun) return;
            const section = ((response.data && response.data.sections) || []).find(function(s) {
                return (s.fields || []).some(function(f) { return f.title === 'Shared Items'; });
            });
            const field = section ? section.fields.find(function(f) { return f.title === 'Shared Items'; }) : null;
            const entries = (field && Array.isArray(field.value)) ? field.value : (field && field.value ? [field.value] : []);

            pkg.itemCount = entries.length;
            updateItemCountCell(pkg);
        }).always(function() {
            if(run !== itemCountRun) return;
            pending--;
            if(pending === 0) { renderSummary(); renderPackageTable(); }   // "no items" flags are only known now
            if(pending === 0) loadItemChoices();   // the 500-item list is loaded once the counting is done (or earlier, when a picker is used)
            runNext();
        });
    }

    for(let i = 0; i < concurrency; i++) runNext();
}

function updateItemCountCell(pkg) {
    setItemCountCell($('.package-row[data-link="' + pkg.link + '"] .items-count'), pkg);
    if(pkg.link === selectedPackageLink && !$('#package-detail-panel').hasClass('item-mode')) renderPackageHero(pkg);
}

// One number per package: grid line items when there are any (most tenants keep their items there),
// otherwise the Shared Items count once it is known. The tooltip says which one it is.
function getItemTotal(pkg) {
    if(pkg.lineItems > 0) return { count : pkg.lineItems, title : plural(pkg.lineItems, 'line item') + (pkg.itemCount > 0 ? ', ' + plural(pkg.itemCount, 'shared item') : '') };
    if(pkg.itemCount === null) return { count : null, title : 'Counting shared items' };
    return { count : pkg.itemCount, title : pkg.itemCount > 0 ? plural(pkg.itemCount, 'shared item') + ', no line items' : 'No line items and no shared items' };
}

function plural(count, word) { return count + ' ' + word + (count === 1 ? '' : 's'); }

function hasItems(pkg) { return pkg.lineItems > 0 || pkg.itemCount > 0; }

function setItemCountCell(elemCell, pkg) {
    const total = getItemTotal(pkg);
    elemCell.text(total.count === null ? '…' : total.count)
        .toggleClass('has-items', total.count > 0)
        .attr('title', total.title)
        .attr('aria-label', total.count === null ? 'Counting items' : null);
}

function getFieldText(row, fieldId) {
    if(!row.data || !row.data[fieldId]) return '';
    return row.data[fieldId].displayValue || row.data[fieldId].value || '';
}

function populateFilterOptions() {
    fillSelect('#filter-type', uniqueSorted(allPackages.map(function(p) { return p.type; })));
    fillSelect('#filter-supplier', uniqueSorted(allPackages.map(function(p) { return p.supplier; })));
}

function uniqueSorted(values) {
    return [...new Set(values.filter(function(v) { return !isBlank(v); }))].sort();
}

function fillSelect(selector, values) {
    const elem = $(selector);
    const current = elem.val();
    elem.find('option:not(:first)').remove();
    for(const value of values) {
        $('<option></option>').appendTo(elem).attr('value', value).html(value);
    }
    if(values.includes(current)) elem.val(current);
}

function toNumber(text) {
    return (text === '' || text === null || text === undefined || isNaN(Number(text))) ? null : Number(text);
}

function toDate(value) {   // PLM raw date value: 'YYYY-MM-DD HH:mm:ss.SSS'
    if(!value) return null;
    const date = new Date(String(value).substring(0, 10) + 'T00:00:00');
    return isNaN(date) ? null : date;
}

// Days as people read them: exact up to a year, then bucketed. Exact values stay in the tooltip.
function formatDays(days) {
    return days >= 365 ? '> ' + Math.floor(days / 365) + ' yr' : days + ' d';
}

// Why a package needs attention, or null. Rules are numbers, not judgement, checked in order of severity:
// overdue target date > waiting with no supplier assigned (nobody can react) > supplier not reacting within
// waitingDays > past its first step without any items. `severity` orders the flagged packages in the list.
function getAttention(pkg) {
    const rules = config.attention || {};
    if((rules.closedStatuses || []).includes(pkg.status)) return null;

    if(pkg.daysToTarget !== null && pkg.daysToTarget < 0) {
        const days = -pkg.daysToTarget;
        return { kind : 'overdue', severity : 3e6 + days, label : formatDays(days) + ' overdue', title : 'Next target date passed ' + days + ' days ago' };
    }
    if(pkg.submitted && (rules.waitingStatuses || []).includes(pkg.status)) {
        const days  = Math.floor((Date.now() - pkg.submitted.getTime()) / 86400000);
        const since = pkg.status + ' since ' + pkg.submitted.toLocaleDateString() + ' (' + days + ' days)';
        if(isBlank(pkg.supplier) && days > 0) {
            return { kind : 'no-supplier', severity : 2e6 + days, label : 'no supplier', title : since + ', but no supplier is assigned to react' };
        }
        if(days > (rules.waitingDays || 14)) {
            return { kind : 'waiting', severity : 1e6 + days, label : 'waiting ' + formatDays(days), title : since + ', no reaction from ' + pkg.supplier };
        }
    }
    // needs both counts: many packages carry their items only as grid lines (TOTAL_ITEMS_COUNTER), not as Shared Items
    if(pkg.itemCount === 0 && pkg.lineItems === 0 && firstStep && pkg.step !== null && pkg.step > firstStep.step) {
        return { kind : 'no-items', severity : 1, label : 'no items', title : 'Package left ' + firstStep.status + ' without shared items or line items' };
    }
    return null;
}

// Status pipeline in workflow order (STEP), one segment per status, width = share of packages.
// Grey by default; the attention count is the only warm element. A click filters the list by that status.
// one entry per status found in the packages, in workflow order (STEP); shared by the pipeline and the detail route
function getStatusGroups() {
    const groups = {};
    for(const pkg of allPackages) {
        const status = pkg.status || 'Unknown';
        if(!groups[status]) groups[status] = { status : status, step : pkg.step, count : 0, attention : 0 };
        groups[status].count++;
        if(getAttention(pkg)) groups[status].attention++;
    }
    return Object.values(groups).sort(function(a, b) {
        return (a.step === null ? 9999 : a.step) - (b.step === null ? 9999 : b.step) || a.status.localeCompare(b.status);
    });
}

function renderSummary() {
    const ordered = getStatusGroups();

    const selected = $('#filter-status').val();
    const elemPipeline = $('#status-pipeline').html('');

    for(const group of ordered) {
        // The whole segment is a mouse target; keyboard and screen readers get two sibling buttons:
        // the status name (filter by status) and the amber count (this status, flagged packages only).
        const elemStep = $('<div></div>').appendTo(elemPipeline).addClass('pipeline-step')
            .css('flex-grow', Math.max(group.count, allPackages.length / 40))   // tiny statuses stay clickable
            .toggleClass('selected', group.status === selected)
            .toggleClass('closed', ((config.attention || {}).closedStatuses || []).includes(group.status))
            .click(function() {
                $('#filter-status').val(group.status === $('#filter-status').val() ? '' : group.status);
                renderSummary();
                renderPackageTable();
            });

        const elemHead = $('<div></div>').appendTo(elemStep).addClass('pipeline-head');
        $('<span></span>').appendTo(elemHead).addClass('pipeline-count').text(group.count).attr('aria-hidden', 'true');
        if(group.attention) {
            const label = 'Show the ' + group.attention + ' ' + group.status + ' packages that need attention';
            $('<button type="button"></button>').appendTo(elemHead).addClass('pipeline-attention').text(group.attention)
                .attr({ 'aria-label' : label, title : label })
                .click(function(e) {
                    e.stopPropagation();
                    $('#filter-status').val(group.status);
                    attentionOnly = true;
                    renderSummary();
                    renderPackageTable();
                });
        }
        $('<div></div>').appendTo(elemStep).addClass('pipeline-bar');
        $('<button type="button"></button>').appendTo(elemStep).addClass('pipeline-name').text(group.status)
            .attr({ 'aria-pressed' : group.status === selected, 'aria-label' : group.status + ', ' + group.count + ' packages' })
            .attr('title', group.count + ' packages in ' + group.status + (group.attention ? ', ' + group.attention + ' need attention' : ''));
    }

    const flagged = allPackages.filter(getAttention).length;
    if(flagged === 0) attentionOnly = false;
    $('#attention-toggle').toggleClass('hidden', flagged === 0).toggleClass('selected', attentionOnly).attr('aria-pressed', attentionOnly)
        .html('Needs attention <span class="attention-count"></span>').find('.attention-count').text(flagged);
}

function renderPackageTable() {
    const query = $('#package-search').val().trim().toLowerCase();
    const type = $('#filter-type').val();
    const status = $('#filter-status').val();
    const supplier = $('#filter-supplier').val();
    const hasItemsOnly = $('#filter-has-items').prop('checked');

    const filtered = allPackages.filter(function(pkg) {
        if(type && pkg.type !== type) return false;
        if(status && pkg.status !== status) return false;
        if(supplier && pkg.supplier !== supplier) return false;
        if(hasItemsOnly && !hasItems(pkg)) return false;
        if(attentionOnly && !getAttention(pkg)) return false;
        if(query) {
            const haystack = (pkg.number + ' ' + pkg.title + ' ' + pkg.descriptor + ' ' + pkg.type + ' ' + pkg.supplier).toLowerCase();
            if(haystack.indexOf(query) === -1) return false;
        }
        return true;
    });

    // flagged packages first, the most severe on top; unflagged keep the PLM order (sort is stable)
    const attention = new Map(filtered.map(function(pkg) { return [pkg, getAttention(pkg)]; }));
    filtered.sort(function(a, b) { return ((attention.get(b) || {}).severity || 0) - ((attention.get(a) || {}).severity || 0); });

    const filtering = !!(query || type || status || supplier || hasItemsOnly || attentionOnly);
    $('#clear-filters').toggleClass('hidden', !filtering);

    $('#shown-count').text(filtered.length === allPackages.length ? allPackages.length : filtered.length + ' of ' + allPackages.length);

    const focusedLink = $(document.activeElement).closest('.package-row').attr('data-link');   // survives the re-render below
    const body = $('#package-table-body').html('');

    if(filtered.length === 0) {
        const elemCell = $('<tr><td></td></tr>').appendTo(body).find('td').attr('colspan', 6).addClass('empty-note').text('No packages match these filters. ');
        $('<button type="button" class="link-button"></button>').appendTo(elemCell).text('Clear filters').click(clearFilters);
        return;
    }

    for(const pkg of filtered) {
        const flag = attention.get(pkg);
        const row = $('<tr></tr>').appendTo(body).addClass('package-row').attr('data-link', pkg.link).toggleClass('flagged', !!flag);
        if(pkg.link === selectedPackageLink) row.addClass('selected');
        $('<td></td>').appendTo(row).addClass('number').text(pkg.number);
        $('<td></td>').appendTo(row).addClass('title').text(pkg.title || pkg.descriptor).attr('title', pkg.descriptor);
        $('<td></td>').appendTo(row).addClass('col-type').html(pkg.type ? $('<span class="type-badge"></span>').text(pkg.type) : '');
        const elemStatus = $('<td></td>').appendTo(row).addClass('status').text(pkg.status);
        if(flag) $('<span class="attention-chip"></span>').appendTo(elemStatus).text(flag.label).attr('title', flag.title);
        $('<td></td>').appendTo(row).addClass('col-supplier').toggleClass('blank', !pkg.supplier).text(pkg.supplier || '—');
        setItemCountCell($('<td></td>').appendTo(row).addClass('items-count'), pkg);
        row.attr({ tabindex : 0, 'aria-selected' : pkg.link === selectedPackageLink })
            .click(function() { selectPackage($(this).attr('data-link')); })
            .keydown(onRowKey);
    }

    if(focusedLink) body.find('.package-row[data-link="' + focusedLink + '"]').focus();
}

// rows: Enter/Space opens, arrow keys move between rows, Home/End jump to the first/last row
function onRowKey(e) {
    const elemRow = $(this);
    let elemTarget = null;
    if(e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPackage(elemRow.attr('data-link')); return; }
    if(e.key === 'ArrowDown') elemTarget = elemRow.next('.package-row');
    if(e.key === 'ArrowUp'  ) elemTarget = elemRow.prev('.package-row');
    if(e.key === 'Home'     ) elemTarget = elemRow.siblings('.package-row').addBack().first();
    if(e.key === 'End'      ) elemTarget = elemRow.siblings('.package-row').addBack().last();
    if(elemTarget && elemTarget.length) { e.preventDefault(); elemTarget.focus(); }
}

function clearFilters() {
    $('#package-search').val('');
    $('#filter-type, #filter-status, #filter-supplier').val('');
    $('#filter-has-items').prop('checked', false);
    attentionOnly = false;
    renderSummary();
    renderPackageTable();
}

function selectPackage(link) {
    selectedPackageLink = link;
    $('.package-row').removeClass('selected').attr('aria-selected', false);
    $('.package-row[data-link="' + link + '"]').addClass('selected').attr('aria-selected', true);

    const pkg = allPackages.find(function(p) { return p.link === link; });
    const elemTitle = $('#package-detail-title').text(pkg ? (pkg.title || pkg.descriptor) : 'Package details');
    if(pkg) $('<span class="detail-number"></span>').prependTo(elemTitle).text(pkg.number);
    $('#package-detail-panel').removeClass('hidden').removeClass('item-mode');
    $('body').addClass('with-package-detail');
    $('#shared-items-list').html('<div class="empty-note">Loading...</div>');
    resetSourcingPanel();

    renderPackageHero(pkg);

    insertDetails(link, {
        useCache : true, toggles : true, id : 'package-details', editable : false, openInPLM : true, hideHeaderLabel : true,
        collapseContents : true, expandSections : config.detailsExpanded || []
    }, {});
    insertAttachments(link, { editable : false, includeRelatedFiles : true, includeVaultFiles : true }, {});
    // The framework binds a new change handler on every call and fires the transition on select.
    // Replace it (all stacked copies) with a confirmation step; the framework itself stays untouched.
    const workflowParams = { onComplete : function() { loadPackages(); selectPackage(link); } };
    insertWorkflowActions(link, workflowParams);
    $('#transition-confirm').addClass('hidden').html('');
    $('#workflow-actions').off('change').on('change', function() { confirmTransition($(this), pkg, workflowParams); });

    insertGrid(link, { id : 'package-grid', headerLabel : 'Line items', editable : false, useCache : true });

    $.get('/plm/details', { link : link, useCache : true }, function(response) {
        renderSharedItems(response.data || {});
        renderSourcingPanel(response.data || {});
    });
}

// A status change in PLM cannot be undone here, so the select only proposes it; the user confirms
// "<current> → <transition>" in an inline bar. Keep status is focused first, so Enter never commits by accident.
const DESTRUCTIVE_TRANSITION = /cancel|abort|reject|end process|delete|withdraw/i;

function confirmTransition(elemSelect, pkg, params) {
    const elemBar  = $('#transition-confirm').html('');
    const option   = elemSelect.find('option:selected');
    if(!option.val()) { elemBar.addClass('hidden'); return; }

    const name     = option.text();
    const reset    = function() { elemSelect.val(''); elemBar.addClass('hidden').html(''); elemSelect.focus(); };

    elemBar.removeClass('hidden').toggleClass('destructive', DESTRUCTIVE_TRANSITION.test(name));
    $('<span class="transition-question"></span>').appendTo(elemBar)
        .append($('<span class="transition-from"></span>').text((pkg && pkg.status) || 'Current status'))
        .append($('<span class="transition-arrow" aria-hidden="true"></span>').text('→'))
        .append($('<span class="transition-to"></span>').text(name));

    const elemKeep = $('<button type="button" class="transition-keep"></button>').appendTo(elemBar).text('Keep status').click(reset);
    $('<button type="button" class="transition-go"></button>').appendTo(elemBar).text(name).click(function() {
        elemBar.addClass('hidden').html('');
        clickWorkflowAction(elemSelect, params);
    });

    elemBar.off('keydown').on('keydown', function(e) { if(e.key === 'Escape') reset(); });
    elemKeep.focus();
}

// Head of the detail panel: where the package is on its route, and the four facts a buyer checks first.
// Everything else stays in the PLM Details panel below.
function renderPackageHero(pkg) {
    const elemHero = $('#package-hero').html('');
    if(!pkg) return;

    const flag = getAttention(pkg);
    const route = getStatusGroups().filter(function(g) { return g.step !== null; });

    const elemRoute = $('<ol></ol>').appendTo(elemHero).addClass('hero-route').attr('aria-label', 'Workflow position');
    for(const stop of route) {
        const state = (stop.status === pkg.status) ? 'current' : (pkg.step !== null && stop.step < pkg.step ? 'done' : 'todo');
        $('<li></li>').appendTo(elemRoute).addClass(state).attr('aria-current', state === 'current' ? 'step' : null)
            .append($('<span class="hero-stop-bar"></span>'))
            .append($('<span class="hero-stop-name"></span>').text(stop.status));
    }

    const elemFacts = $('<dl></dl>').appendTo(elemHero).addClass('hero-facts');
    const addFact = function(label, value, warn, title) {
        const elemFact = $('<div></div>').appendTo(elemFacts).toggleClass('warn', !!warn).attr('title', title || null);
        $('<dt></dt>').appendTo(elemFact).text(label);
        $('<dd></dd>').appendTo(elemFact).toggleClass('blank', isBlank(value)).text(isBlank(value) ? '—' : value);
    };

    const waited = pkg.submitted ? Math.floor((Date.now() - pkg.submitted.getTime()) / 86400000) : null;
    const target = (pkg.daysToTarget === null) ? null
        : (pkg.daysToTarget < 0 ? -pkg.daysToTarget + ' d overdue' : (pkg.daysToTarget === 0 ? 'today' : 'in ' + pkg.daysToTarget + ' d'));
    const total  = getItemTotal(pkg);
    const items  = (total.count === null) ? '…'
        : (pkg.lineItems > 0 ? plural(pkg.lineItems, 'line') + (pkg.itemCount > 0 ? ' + ' + pkg.itemCount + ' shared' : '') : total.count + (total.count > 0 ? ' shared' : ''));

    addFact('Supplier', pkg.supplier, flag && flag.kind === 'no-supplier', flag && flag.kind === 'no-supplier' ? flag.title : null);
    addFact('Submitted', pkg.submitted ? (waited > 0 ? waited + ' d ago' : 'today') : '',
        flag && flag.kind === 'waiting', pkg.submitted ? pkg.submitted.toLocaleDateString() + (flag ? ': ' + flag.title : '') : null);
    addFact('Next target', target, pkg.daysToTarget !== null && pkg.daysToTarget < 0);
    addFact('Items', items, flag && flag.kind === 'no-items', total.title);
}

function renderSharedItems(data) {
    const section = (data.sections || []).find(function(s) {
        return (s.fields || []).some(function(f) { return f.title === 'Shared Items'; });
    });
    const field = section ? section.fields.find(function(f) { return f.title === 'Shared Items'; }) : null;
    const entries = (field && Array.isArray(field.value)) ? field.value : (field && field.value ? [field.value] : []);

    currentSharedItems = entries.filter(function(entry) { return entry && entry.link && entry.title; });

    // opening a package settles its shared items count, even when the background count skipped or has not reached it
    const pkg = allPackages.find(function(p) { return p.link === selectedPackageLink; });
    if(pkg && pkg.itemCount !== currentSharedItems.length) { pkg.itemCount = currentSharedItems.length; updateItemCountCell(pkg); }

    const elemList = $('#shared-items-list').html('');

    if(currentSharedItems.length === 0) {
        $('<div></div>').appendTo(elemList).addClass('empty-note').html('No shared items on this package.');
        $('#bulk-export-panel').addClass('hidden');
        return;
    }

    for(const entry of currentSharedItems) {
        const elemItem = $('<div></div>').appendTo(elemList).addClass('shared-item');
        $('<button type="button"></button>').appendTo(elemItem).addClass('shared-item-title link-button').text(entry.title)
            .attr('title', 'Preview ' + entry.title)
            .click(function() { previewItem(entry.link); });
        $('<button type="button"></button>').appendTo(elemItem).addClass('button with-icon icon-download').text('Export')
            .click(function() { openExport(entry.link); });
        addSourcingButton(elemItem, entry);
    }

    $('#bulk-export-panel').removeClass('hidden');
    loadBulkExportViews();
}

// Hand a shared item to Intelligent Sourcing when it knows the part (matched by title, "<number> - <title>").
function addSourcingButton(elemItem, entry) {

    let title = String(entry.title).replace(/^.+? - /, '').toLowerCase();

    let find = function(items) {
        let match = items.filter(function(i) { return String(i.title).toLowerCase() === title; })[0];
        if(!match) return;
        // Compact Intelligent Sourcing inline (request, recommendation, alternatives); its own link opens the full page.
        let elemButton = $('<button type="button"></button>').appendTo(elemItem).addClass('button').text('Sourcing').attr('title', 'Show suppliers and alternatives for this part');
        elemButton.click(function() {
            let elemEmbed = elemItem.children('.shared-item-embed');
            if(elemEmbed.length === 0) {
                elemEmbed = $('<div></div>').appendTo(elemItem).addClass('shared-item-embed');
                $('<iframe></iframe>').appendTo(elemEmbed).attr('title', 'Intelligent Sourcing').attr('src', '/intelligent-sourcing?item=' + encodeURIComponent(match.id) + '&embedded=compact');
                return;
            }
            elemEmbed.toggleClass('hidden');
        });
    };

    loadSourcingItems(find);

}

// Item picker (Items workspace): a single-select dropdown that is filled right away - parts Intelligent Sourcing can analyse
// first, then the first 500 items of the Items workspace. The input above it narrows the list by a live workspace search
// (number or title, 2+ characters) for everything else. Used twice: in the filter column (item first, no package needed)
// and inside the package's Sourcing panel.
const itemPickers = [];       // { input, pick } selector pairs
let itemChoices   = null;     // first 500 items of the Items workspace: { value, label }[], null until loaded
let itemTotal     = 0;
let itemChoicesRequested = false;

function loadItemChoices() {
    if(itemChoicesRequested) return;
    itemChoicesRequested = true;

    $.post('/plm/search', {
        wsId     : common.workspaceIds.items,
        filter   : [],
        fields   : ['NUMBER', 'TITLE'],
        sort     : ['NUMBER'],
        pageSize : 500
    }, function(response) {
        const rows = (response.data && Array.isArray(response.data.row)) ? response.data.row : [];
        itemTotal = Number(response.data && response.data.totalResultCount) || rows.length;
        itemChoices = uniqueItemOptions(rows);
    }).fail(function() {
        itemChoices = [];
    }).always(refreshIdleItemPickers);
}

function uniqueItemOptions(rows) {
    const seen = {};   // the search returns one row per revision
    const options = [];
    for(const row of rows) {
        const number = getFieldText(row, 'NUMBER'), title = getFieldText(row, 'TITLE');
        if(seen[number + '|' + title]) continue;
        seen[number + '|' + title] = true;
        options.push({ value : JSON.stringify({ number : number, title : title }), label : getFieldText(row, 'DESCRIPTOR') || (number + ' - ' + title) });
    }
    return options;
}

function refreshIdleItemPickers() {
    for(const picker of itemPickers) {
        if($(picker.input).val().trim().length < 2) renderItemOptions($(picker.pick));
    }
}

function renderItemOptions(elemPick) {
    elemPick.html('');
    $('<option></option>').appendTo(elemPick).attr('value', '').text('Choose an item...');

    loadSourcingItems(function(known) {
        if(known.length) {
            const group = $('<optgroup></optgroup>').appendTo(elemPick).attr('label', 'With Sourcing data (' + known.length + ')');
            for(const item of known) {
                $('<option></option>').appendTo(group).attr('value', JSON.stringify({ number : item.id, title : item.title })).text(item.id + ' - ' + item.title);
            }
        }

        const group = $('<optgroup></optgroup>').appendTo(elemPick);
        if(itemChoices === null) {
            group.attr('label', 'Items workspace');
            $('<option disabled></option>').appendTo(group).text('Loading items...');
        } else {
            group.attr('label', 'Items workspace (' + itemChoices.length + (itemTotal > itemChoices.length ? ' of ' + itemTotal + ' - type to search the rest' : '') + ')');
            for(const option of itemChoices) $('<option></option>').appendTo(group).attr('value', option.value).text(option.label);
        }
    });
}

function bindItemPicker(inputSelector, pickSelector, onPick) {

    let token = 0;
    itemPickers.push({ input : inputSelector, pick : pickSelector });
    $(inputSelector + ', ' + pickSelector).on('focus mousedown', loadItemChoices);   // loads only once
    renderItemOptions($(pickSelector));

    $(inputSelector).on('input', debounce(function() {
        const query = $(inputSelector).val().trim();
        const elemPick = $(pickSelector);

        if(query.length < 2) {
            ++token;
            renderItemOptions(elemPick);
            return;
        }

        const current = ++token;
        elemPick.html('<option value="">Searching...</option>');

        $.post('/plm/search', {
            wsId              : common.workspaceIds.items,
            filter            : [
                { field : 'NUMBER', type : '0', comparator : 'contains', value : query },
                { field : 'TITLE' , type : '0', comparator : 'contains', value : query }
            ],
            searchLogicClause : 'OR',
            fields            : ['NUMBER', 'TITLE'],
            pageSize          : 30
        }, function(response) {
            if(current !== token) return;   // a newer search is already running

            const rows    = (response.data && Array.isArray(response.data.row)) ? response.data.row : [];
            const options = uniqueItemOptions(rows);
            elemPick.html('');
            $('<option></option>').appendTo(elemPick).attr('value', '').text(options.length ? options.length + ' items found - choose one' : 'No items found');
            for(const option of options) $('<option></option>').appendTo(elemPick).attr('value', option.value).text(option.label);
        }).fail(function() {
            if(current === token) $(pickSelector).html('<option value="">Item search failed</option>');
        });
    }, 350));

    $(pickSelector).change(function() {
        const value = $(pickSelector).val();
        if(isBlank(value)) return;

        const item  = JSON.parse(value);
        const label = $(pickSelector + ' option:selected').text();

        loadSourcingItems(function(items) {
            const title = String(item.title).toLowerCase();
            const match = items.filter(function(i) { return i.id === item.number || String(i.title).toLowerCase() === title; })[0];
            onPick(match, label, items.length);
        });
    });

}

// ---- Fill the selected package from the Sourcing analysis: supplier + the part to order (Shared Items) ---------------------
// The embedded Sourcing reports which request it analysed (parameters only). The analysis itself is read from
// /sourcing/analysis here, so nothing in the message is trusted. A technically failed supplier is never offered.
let sourcingRequest = null;   // { itemId, quantity, requiredDate }
let applyContext    = null;   // { link, analysis, itemLink, itemTitle, details }

function onSourcingMessage(event) {
    const frame = $('#sourcing-frame-wrap iframe')[0];
    if(event.origin !== window.location.origin || !frame || event.source !== frame.contentWindow) return;
    if(!event.data || event.data.type !== 'sourcing-analysis' || !event.data.request) return;

    sourcingRequest = event.data.request;
    prepareApply();
}

function hideApply() {
    applyContext = null;
    $('#sourcing-apply').addClass('hidden');
    $('#apply-confirm').prop('checked', false);
    $('#apply-status').html('');
}

function getDetailsField(details, fieldId) {
    for(const section of (details.sections || [])) {
        for(const field of (section.fields || [])) {
            if((field.__self__ || '').endsWith('/fields/' + fieldId)) return { field : field, sectionId : String(section.link || '').split('/').pop(), locked : !!section.sectionLocked };
        }
    }
    return null;
}

function prepareApply() {
    hideApply();
    const link = selectedPackageLink;
    if(!link || !sourcingRequest || $('#package-detail-panel').hasClass('item-mode')) return;

    $.when($.getJSON('/sourcing/analysis', sourcingRequest), $.get('/plm/details', { link : link, useCache : false })).done(function(analysisResponse, detailsResponse) {
        if(link !== selectedPackageLink) return;

        const analysis = analysisResponse[0].data || {};
        const details  = (detailsResponse[0] && detailsResponse[0].data) || {};
        const links    = analysis.fmLinks || {};
        const itemRef  = links.items && links.items[analysis.item && analysis.item.id];
        const suppliers = (analysis.candidates || []).filter(function(c) {
            return c.technicalStatus !== 'FAIL' && links.suppliers && links.suppliers[c.supplierId];
        });

        const elemSupplier = $('#apply-supplier').html('');
        for(const c of suppliers) {
            $('<option></option>').appendTo(elemSupplier).attr('value', c.supplierId)
                .text((c.displayName || c.name) + ' - ' + (c.technicalStatus === 'UNKNOWN' ? 'REVIEW' : c.technicalStatus) + (c.overallScore != null ? ', score ' + c.overallScore : '') + (c.supplierId === analysis.recommendedSupplierId ? ' (recommended)' : ''));
        }
        if(analysis.recommendedSupplierId) elemSupplier.val(analysis.recommendedSupplierId);

        applyContext = { link : link, analysis : analysis, details : details, suppliers : suppliers, itemTitle : analysis.item && analysis.item.title,
            itemLink : itemRef ? '/api/v3/workspaces/' + itemRef.workspaceId + '/items/' + itemRef.dmsId : null };

        $('#sourcing-apply').removeClass('hidden');
        renderApplyPreview();
    });
}

function renderApplyPreview() {
    if(!applyContext) return;

    const ctx         = applyContext;
    const elemPreview = $('#apply-preview').html('');
    const supplier    = ctx.suppliers.filter(function(c) { return c.supplierId === $('#apply-supplier').val(); })[0];
    const current     = getDetailsField(ctx.details, 'SUPPLIER');
    const notes       = getDetailsField(ctx.details, 'NOTES');
    const currentName = (current && current.field.value && current.field.value.title) || 'none';

    ctx.problem = null;
    if(!supplier)           ctx.problem = 'No supplier without a technical failure is available for this part.';
    else if(!current || !notes) ctx.problem = 'This package has no Supplier / Notes field.';
    else if(current.locked || notes.locked) ctx.problem = 'The header of this package is locked (checked out or locked by its workflow state) - Fusion Manage would reject the change.';

    if(ctx.problem) {
        $('<div></div>').appendTo(elemPreview).addClass('empty-note').text(ctx.problem);
    } else {
        const supplierName = supplier.displayName || supplier.name;
        const request = sourcingRequest || {};
        const line = 'Intelligent Sourcing: ' + ctx.itemTitle + (request.quantity ? ', quantity ' + request.quantity : '') + (request.requiredDate ? ', required by ' + request.requiredDate : '') + ' - supplier ' + supplierName;
        const supplierRef = ctx.analysis.fmLinks.suppliers[supplier.supplierId];
        $('<div></div>').appendTo(elemPreview).addClass('apply-line').append($('<span></span>').text('Supplier: ' + currentName + ' \u2192 '), $('<strong></strong>').text(supplierName));
        $('<div></div>').appendTo(elemPreview).addClass('apply-line').append($('<span></span>').text('Notes: add "'), $('<strong></strong>').text(line), $('<span></span>').text('"'));
        // ponytail: Fusion Manage silently ignores edits of Shared Items on an existing package (204, value unchanged), so the part goes into Notes.
        if(supplier.technicalStatus === 'UNKNOWN') $('<div></div>').appendTo(elemPreview).addClass('empty-note').text('Note: this supplier is REVIEW - its technical suitability is not confirmed.');
        ctx.change = { supplierLink : '/api/v3/workspaces/' + supplierRef.workspaceId + '/items/' + supplierRef.dmsId, supplierName : supplierName,
            supplierSection : current.sectionId, notesSection : notes.sectionId,
            notesHtml : (notes.field.value ? String(notes.field.value) : '') + '<p>' + $('<div></div>').text(line).html() + '</p>' };
    }
    updateApplyButton();
}

function updateApplyButton() {
    const ready = !!(applyContext && !applyContext.problem && $('#apply-confirm').prop('checked'));
    $('#apply-package').toggleClass('disabled', !ready);
}

function applyToPackage() {
    const ctx = applyContext;
    if(!ctx || ctx.problem || !ctx.change || !$('#apply-confirm').prop('checked') || $('#apply-package').hasClass('busy')) return;

    const sections = {};
    const add = function(sectionId, field) { (sections[sectionId] = sections[sectionId] || { id : sectionId, fields : [] }).fields.push(field); };
    add(ctx.change.supplierSection, { fieldId : 'SUPPLIER',     type : 'single-select', value : ctx.change.supplierLink });
    add(ctx.change.notesSection,    { fieldId : 'NOTES',        value : ctx.change.notesHtml });

    $('#apply-package').addClass('busy disabled');
    $('#apply-status').text('Writing to Fusion Manage...');

    $.post('/plm/edit', { link : ctx.link, sections : Object.values(sections) }, function(response) {
        if(response.error) {
            $('#apply-status').text('Fusion Manage rejected the change: ' + (response.message || response.status || 'unknown error'));
            return;
        }
        const name = ctx.change.supplierName, title = ctx.itemTitle, link = ctx.link;
        loadPackages();
        selectPackage(link);
        setTimeout(function() { $('#apply-status').text('Package updated: supplier ' + name + ', part ' + title + ' noted in Notes.'); }, 0);
    }).fail(function() {
        $('#apply-status').text('The change could not be written (no permission or package not editable in its current state).');
    }).always(function() {
        $('#apply-package').removeClass('busy');
        updateApplyButton();
    });
}

// Empty sourcing panel of the selected package: only the picker, no analysis until an item is chosen.
function resetSourcingPanel() {
    sourcingRequest = null;
    hideApply();
    $('#sourcing-panel').removeClass('hidden');
    $('#sourcing-frame-wrap').html('');
    $('#sourcing-context').html('Choose an item to analyse its suppliers and alternatives.');
    $('#pkg-item-query').val('');
    renderItemOptions($('#pkg-item-pick'));
}

// Show the compact Intelligent Sourcing for the chosen item, or say honestly that it has no data for it.
function renderSourcing(match, label, knownCount) {
    sourcingRequest = null;
    hideApply();
    const safeLabel = $('<div></div>').text(label).html();
    $('#sourcing-frame-wrap').html('');
    if(match) {
        $('#sourcing-context').html('Item <strong>' + safeLabel + '</strong> from the Items workspace');
        $('<iframe></iframe>').appendTo('#sourcing-frame-wrap').attr('title', 'Intelligent Sourcing').attr('src', '/intelligent-sourcing?item=' + encodeURIComponent(match.id) + '&embedded=compact');
    } else {
        $('#sourcing-context').html('Intelligent Sourcing has no data for <strong>' + safeLabel + '</strong> yet. It currently covers ' + knownCount + ' parts (capabilities, suppliers, purchase history).');
    }
    $('#sourcing-panel').removeClass('hidden');
}

// Item first: no package needed, the detail panel shows only the sourcing section.
function showItemSourcing(match, label, knownCount) {
    selectedPackageLink = null;
    $('.package-row').removeClass('selected');
    $('#bulk-export-panel, #item-viewer-panel').addClass('hidden');

    $('#package-detail-title').text('Best supplier for an item');
    $('#package-detail-panel').removeClass('hidden').addClass('item-mode');
    $('body').addClass('with-package-detail');

    renderSourcing(match, label, knownCount);
}

function loadSourcingItems(callback) {
    if(sourcingItems !== null) return callback(sourcingItems);
    $.getJSON('/sourcing/items', function(response) { sourcingItems = response.data || []; })
        .fail(function() { sourcingItems = []; })
        .always(function() { callback(sourcingItems); });
}

function getDetailsFieldValue(data, fieldId) {
    for(const section of (data.sections || [])) {
        for(const field of (section.fields || [])) {
            if((field.__self__ || '').endsWith('/fields/' + fieldId)) return (field.value && typeof field.value === 'object') ? (field.value.title || '') : String(field.value || '');
        }
    }
    return '';
}

// Packages written by Intelligent Sourcing (purchase history) keep their facts in NOTES as "key=value; key=value",
// e.g. "item=DEMO-SRC-ITEM-002; supplier=DEMO-SRC-SUP-001; quantity=20; unitPriceEUR=18.70". Show the part's compact sourcing next to them.
function renderSourcingPanel(data) {

    const notes = $('<textarea></textarea>').html(getDetailsFieldValue(data, 'NOTES')).text();
    const facts = {};
    notes.split(';').forEach(function(pair) {
        const index = pair.indexOf('=');
        if(index > 0) facts[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
    });
    if(isBlank(facts.item)) return;

    const link = selectedPackageLink;
    loadSourcingItems(function(items) {
        const match = items.filter(function(i) { return i.id === facts.item; })[0];
        if(!match || link !== selectedPackageLink) return;

        const parts = [ 'Part <strong>' + match.title + '</strong>' ];
        if(facts.supplier)     parts.push('supplier ' + facts.supplier);
        if(facts.quantity)     parts.push(facts.quantity + ' pcs');
        if(facts.unitPriceEUR) parts.push(facts.unitPriceEUR + ' EUR each');
        $('#sourcing-context').html('Purchase history record of Intelligent Sourcing: ' + parts.join(' · '));
        $('<iframe></iframe>').appendTo('#sourcing-frame-wrap').attr('title', 'Intelligent Sourcing').attr('src', '/intelligent-sourcing?item=' + encodeURIComponent(match.id) + '&embedded=compact');
        $('#sourcing-panel').removeClass('hidden');
    });

}

function previewItem(link) {
    $('#item-viewer-panel').removeClass('hidden');
    insertViewer(link);
}

function getSelectedPackage() {
    return allPackages.find(function(pkg) { return pkg.link === selectedPackageLink; });
}

function getExportBaseName() {
    const pkg = getSelectedPackage();
    return (pkg && (pkg.number || pkg.descriptor)) || 'supplier-package';
}

function loadBulkExportViews() {
    if(currentSharedItems.length === 0) return;

    $.get('/plm/bom-views-and-fields', { link : currentSharedItems[0].link, useCache : true }, function(response) {
        bulkExportViews = Array.isArray(response.data) ? response.data : [];
        bulkExportViews.sort(function(left, right) { return String(left.name).localeCompare(String(right.name)); });

        const elemSelect = $('#bulk-bom-view').html('');
        for(const view of bulkExportViews) {
            $('<option></option>').appendTo(elemSelect).attr('value', view.id).html(view.name);
        }

        const defaultName = config.defaultBOMView || common.workspaces?.items?.defaultBOMView || '';
        const defaultView = bulkExportViews.find(function(view) { return view.name === defaultName; });
        if(defaultView) elemSelect.val(defaultView.id);
    });
}

function getBulkSelectedView() {
    const id = $('#bulk-bom-view').val();
    return bulkExportViews.find(function(view) { return String(view.id) === String(id); });
}

function getBulkExportSheets() {
    const view = getBulkSelectedView();
    const usedNames = {};

    return currentSharedItems.map(function(entry) {
        let name = entry.title.replace(/[\\\/\?\*\[\]:]/g, ' ').substring(0, 31);
        while(usedNames[name]) name = (name + '_').substring(0, 31);
        usedNames[name] = true;

        return {
            type         : 'bom',
            link         : entry.link,
            name         : name,
            bomView      : view ? view.name : '',
            depth        : $('#bulk-depth').val(),
            revisionBias : $('#bulk-revision-bias').val(),
            hideRoot     : false,
            fieldsIn     : config.exportFieldsIn || [],
            fieldsEx     : config.exportFieldsEx || []
        };
    });
}

function downloadFile(fileUrl) {
    window.open(document.location.origin + '/' + fileUrl, '_blank');
}

function exportAllExcel() {
    if(currentSharedItems.length === 0) return;

    $('#overlay').show();

    $.post('/plm/excel-export', {
        fileName : getExportBaseName() + '.xlsx',
        sheets   : getBulkExportSheets()
    }, function(response) {
        $('#overlay').hide();
        downloadFile(response.data.fileUrl);
    });
}

function attachAllExcel() {
    if(currentSharedItems.length === 0) return;
    if(!confirm('Attach the Excel export to ' + getExportBaseName() + '? This writes to the tenant and cannot be undone from here.')) return;

    const fileName = getExportBaseName() + '.xlsx';
    const wsId  = selectedPackageLink.split('/')[4];
    const dmsId = selectedPackageLink.split('/')[6];

    $('#overlay').show();

    $.post('/plm/excel-export', {
        fileName : fileName,
        sheets   : getBulkExportSheets()
    }, function(response) {
        fetch(document.location.origin + '/' + response.data.fileUrl)
            .then(function(fileResponse) { return fileResponse.blob(); })
            .then(function(blob) {
                const formData = new FormData();
                formData.append('newFiles', blob, fileName);

                return fetch('/plm/upload/' + wsId + '/' + dmsId, { method : 'POST', body : formData });
            })
            .then(function() {
                $('#overlay').hide();
                alert('Excel attached to ' + getExportBaseName() + '.');
                insertAttachments(selectedPackageLink, { editable : false, includeRelatedFiles : true, includeVaultFiles : true }, {});
            })
            .catch(function() {
                $('#overlay').hide();
                alert('Attach failed. Please try again.');
            });
    });
}

function exportAllZip() {
    if(currentSharedItems.length === 0) return;

    const includeAttachments = $('#bulk-zip-attachments').prop('checked');

    $('#overlay').show();

    const sendZip = function(excelPath) {
        const formData = new FormData();
        formData.append('links', JSON.stringify(currentSharedItems.map(function(entry) { return entry.link; })));
        formData.append('fileName', getExportBaseName() + '.zip');
        formData.append('includeAttachments', includeAttachments);
        if(excelPath) formData.append('excelPath', excelPath);

        fetch('/plm/zip-export', { method : 'POST', body : formData })
            .then(function(response) { return response.json(); })
            .then(function(response) {
                $('#overlay').hide();
                downloadFile(response.data.fileUrl);
            });
    };

    $.post('/plm/excel-export', {
        fileName : getExportBaseName() + '.xlsx',
        sheets   : getBulkExportSheets()
    }, function(response) { sendZip(response.data.fileUrl); });
}
