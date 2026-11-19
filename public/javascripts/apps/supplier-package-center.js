let allPackages = [];
let selectedPackageLink = null;
let currentItems = [];
let bulkExportViews = [];
let sourcingItems = null;   // /sourcing/items, loaded once; [] when Intelligent Sourcing is unavailable
let attentionOnly = false;  // list shows only flagged packages
let delayOnly     = false;  // list shows only packages late on the supplier's side (red count in the supplier view)
let firstStep     = null;   // { step, status } of the earliest workflow step, set after loading
let dueFilter     = '';     // due-date bucket chosen in the "Due date" overview ('' = all)
let summaryView   = 'status';
try { summaryView = localStorage.getItem('spc-summary-view') || 'status'; } catch(e) {}   // per-viewer convenience only
const NO_SUPPLIER = '__none__';   // filter value for packages without company and contact person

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
    $('#filter-type, #filter-supplier, #filter-has-items').change(function() { renderSummary(); renderPackageTable(); });
    $('#clear-filters').click(clearFilters);
    $('#summary-scope').click(function() { $('#filter-supplier').val(''); applyFilters(); });
    $('#summary-switch').on('click', '.view-tab', function() {
        summaryView = $(this).attr('data-view');
        try { localStorage.setItem('spc-summary-view', summaryView); } catch(e) {}
        renderSummary();
    });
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
        currentItems = [];
        closeExportMenu();
        $('#export-menu').addClass('idle');
        $('#item-viewer-panel').addClass('hidden');
        $('#transition-confirm').addClass('hidden').html('');
    });
    $('#new-package').click(openCreatePackage);
    $('#export-button').click(function() { if($('#bulk-export-panel').hasClass('hidden')) openExportMenu(); else closeExportMenu(); });
    $(document).on('mousedown', function(e) { if(!$(e.target).closest('#export-menu').length) closeExportMenu(); });
    $('#bulk-export-panel').on('keydown', function(e) { if(e.key === 'Escape') { closeExportMenu(); $('#export-button').focus(); } });
    $('#bulk-bom-view, #bulk-depth, #bulk-revision-bias').on('change', saveExportSettings);
    restoreExportSettings();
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

// one item in the full BOM Export app, in its own tab so the package stays open here
function openExport(link) {
    window.open('/bom-export-attachment-studio?link=' + encodeURIComponent(link), '_blank', 'noopener');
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

    const loadFailed = function() {
        reportFailure($('#package-list').html('<li class="empty-note"></li>').find('li'), 'Packages could not be loaded from Fusion Manage.', loadPackages);
    };

    $.post('/plm/search', {
        wsId     : wsId,
        filter   : [],
        fields   : config.listFields || ['NUMBER', 'TYPE', 'WORKFLOW_STATUS', 'SUPPLIER'],
        pageSize : 500
    }, function(response) {
        if(requestFailed(response)) return loadFailed();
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
                template   : getFieldText(row, 'TEMPLATE'),
                status     : getFieldText(row, 'WORKFLOW_STATUS'),
                step       : toNumber(getFieldText(row, 'STEP')),
                supplier   : getFieldText(row, 'SUPPLIER'),
                contact    : getFieldText(row, 'SUPPLIER_CONTACT_PERSON'),
                submitted  : toDate(row.data && row.data.SUBMITTAL_DATE && row.data.SUBMITTAL_DATE.value),
                daysToTarget : toNumber(getFieldText(row, 'DAYS_TO_NEXT_TARGET_DATE')),
                lineItems  : toNumber(getFieldText(row, 'TOTAL_ITEMS_COUNTER')),   // grid line items, separate from the Shared Items field
                itemCount  : null
            };
        });
        allPackages.forEach(setDue);

        firstStep = allPackages.filter(function(p) { return p.step !== null; })
            .reduce(function(min, p) { return (!min || p.step < min.step) ? { step : p.step, status : p.status } : min; }, null);

        populateFilterOptions();
        renderSummary();
        renderPackageTable();
        loadItemCounts();
        openPackageFromUrl();
    }).fail(loadFailed);
}

// The server answers failed PLM calls with { error : true } (HTTP 200), so .fail alone does not catch them.
function requestFailed(response) { return !response || response.error === true || !response.data; }

// A failed request hides the overlay and says what failed where the action was, with a retry where it is safe.
function reportFailure(elem, text, retry) {
    $('#overlay').hide();
    elem.removeClass('hidden').addClass('failed').text(text + ' ');
    if(retry) $('<button type="button" class="link-button"></button>').appendTo(elem).text('Try again').click(retry);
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
}

// One number per package: grid line items when there are any (most tenants keep their items there),
// otherwise the Shared Items count once it is known. The tooltip says which one it is.
function getItemTotal(pkg) {
    if(pkg.lineItems > 0) return { count : pkg.lineItems, title : plural(pkg.lineItems, 'line item') + (pkg.itemCount > 0 ? ', ' + plural(pkg.itemCount, 'shared item') : '') };
    if(pkg.itemCount === null) return { count : null, title : 'Counting shared items' };
    return { count : pkg.itemCount, title : pkg.itemCount > 0 ? plural(pkg.itemCount, 'shared item') + ', no line items' : 'No line items and no shared items' };
}

function plural(count, word) { return count + ' ' + word + (count === 1 ? '' : 's'); }

// The supplier company (SUPPLIER) is rarely set; most packages name the supplier as contact person.
function supplierOf(pkg) { return pkg.supplier || pkg.contact || ''; }

function hasItems(pkg) { return pkg.lineItems > 0 || pkg.itemCount > 0; }

function setItemCountCell(elemCell, pkg) {
    const total = getItemTotal(pkg);
    elemCell.text(total.count === null ? '… items' : plural(total.count, 'item'))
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
    fillSelect('#filter-supplier', uniqueSorted(allPackages.map(supplierOf)));
    if(allPackages.some(function(p) { return !supplierOf(p); })) $('<option></option>').appendTo('#filter-supplier').attr('value', NO_SUPPLIER).text('No supplier');
}

function uniqueSorted(values) {
    return [...new Set(values.filter(function(v) { return !isBlank(v); }))].sort();
}

function fillSelect(selector, values) {
    const elem = $(selector);
    const current = elem.val();
    elem.find('option:not(:first)').remove();
    for(const value of values) {
        $('<option></option>').appendTo(elem).attr('value', value).text(value);   // PLM data: never as HTML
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

// Due date: the next target date where one is set (DAYS_TO_NEXT_TARGET_DATE), otherwise, while the supplier has to
// react, SUBMITTAL_DATE + the deadline in the template name ("RFQ (30 days)"). Templates without "(n days)" give none.
function setDue(pkg) {
    pkg.dueFrom = (pkg.daysToTarget !== null) ? 'target' : null;
    if(pkg.dueFrom || !pkg.submitted || !((config.attention || {}).waitingStatuses || []).includes(pkg.status)) return;
    const match = /\((\d+)\s*days?\)/i.exec(pkg.template || '');
    if(!match) return;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const due   = new Date(pkg.submitted); due.setHours(0, 0, 0, 0); due.setDate(due.getDate() + Number(match[1]));
    pkg.daysToTarget = Math.round((due - today) / 86400000);
    pkg.dueFrom = 'template';
}

function daysSince(date) { return Math.floor((Date.now() - date.getTime()) / 86400000); }

// late on the supplier's side: past its deadline, or no reaction within waitingDays
function isSupplierDelay(flag) { return !!flag && (flag.kind === 'overdue' || flag.kind === 'waiting'); }

// Why a package needs attention, or null. Rules are numbers, not judgement, checked in order of severity:
// overdue target date > waiting with no supplier assigned (nobody can react) > supplier not reacting within
// waitingDays > past its first step without any items. `severity` orders the flagged packages in the list.
function getAttention(pkg) {
    const rules = config.attention || {};
    if((rules.closedStatuses || []).includes(pkg.status)) return null;

    if(pkg.daysToTarget !== null && pkg.daysToTarget < 0) {
        const days = -pkg.daysToTarget;
        const what = pkg.dueFrom === 'template' ? 'Deadline of ' + pkg.template + ' (from ' + pkg.submitted.toLocaleDateString() + ')' : 'Next target date';
        return { kind : 'overdue', severity : 3e6 + days, label : formatDays(days) + ' overdue', title : what + ' passed ' + days + ' days ago' };
    }
    if(pkg.submitted && (rules.waitingStatuses || []).includes(pkg.status)) {
        const days  = daysSince(pkg.submitted);
        const since = pkg.status + ' since ' + pkg.submitted.toLocaleDateString() + ' (' + days + ' days)';
        if(isBlank(supplierOf(pkg)) && days > 0) {
            return { kind : 'no-supplier', severity : 2e6 + days, label : 'no supplier', title : since + ', but no supplier is assigned to react' };
        }
        // with a deadline that has not passed yet, the supplier is not late
        if(pkg.daysToTarget === null && days > (rules.waitingDays || 14)) {
            return { kind : 'waiting', severity : 1e6 + days, label : 'waiting ' + formatDays(days), title : since + ', no reaction from ' + supplierOf(pkg) };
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
// `packages` only changes the counts: the statuses (and with them order and colours) always come from all packages,
// so a supplier without Shipped packages still shows a Shipped column with 0
function getStatusGroups(packages) {
    const groups = {};
    for(const pkg of allPackages) {
        const status = pkg.status || 'Unknown';
        if(!groups[status]) groups[status] = { status : status, step : pkg.step, count : 0, attention : 0 };
    }
    for(const pkg of (packages || allPackages)) {
        const group = groups[pkg.status || 'Unknown'];
        group.count++;
        if(getAttention(pkg)) group.attention++;
    }
    return Object.values(groups).sort(function(a, b) {
        return (a.step === null ? 9999 : a.step) - (b.step === null ? 9999 : b.step) || a.status.localeCompare(b.status);
    });
}

function matchesSupplier(pkg, supplier) {
    return supplier === NO_SUPPLIER ? !supplierOf(pkg) : supplierOf(pkg) === supplier;
}

function isClosed(pkg) { return ((config.attention || {}).closedStatuses || []).includes(pkg.status); }

// Due date bucket of an open package (see setDue); closed packages have no bucket
const DUE_BUCKETS = [
    ['overdue', 'Overdue'], ['week', 'This week'], ['month', 'Next 30 days'], ['later', 'Later'], ['none', 'No target date']
];
function getDueBucket(pkg) {
    if(isClosed(pkg)) return 'closed';
    const d = pkg.daysToTarget;
    if(d === null) return 'none';
    if(d < 0) return 'overdue';
    if(d <= 7) return 'week';
    if(d <= 30) return 'month';
    return 'later';
}

// Status colours: one distinct hue per open status in workflow order (neighbours stay apart for colour blindness),
// grey for closed. Red stays reserved for "act now", so it never appears in these charts.
// ponytail: 7 hues; an 8th open status and later reuse the last one, add a hue or fold if a workflow gets that long
function getStatusColor(status, ordered) {
    if(((config.attention || {}).closedStatuses || []).includes(status)) return 'var(--spc-closed)';
    const open = ordered.filter(function(g) { return !((config.attention || {}).closedStatuses || []).includes(g.status); });
    const index = open.findIndex(function(g) { return g.status === status; });
    return 'var(--spc-status-' + Math.max(0, Math.min(6, index)) + ')';
}

function applyFilters() { renderSummary(); renderPackageTable(); }

// the overview describes the chosen supplier, or all packages when none is chosen
function overviewPackages() {
    const supplier = $('#filter-supplier').val();
    return supplier ? allPackages.filter(function(p) { return matchesSupplier(p, supplier); }) : allPackages;
}

function supplierLabel(key) { return key === NO_SUPPLIER ? 'No supplier' : key; }

// Overview on top, switchable: by status, by supplier, as chart, by due date. Every view filters the list.
function renderSummary() {
    $('#summary-switch .view-tab').each(function() {
        const on = $(this).attr('data-view') === summaryView;
        $(this).toggleClass('selected', on).attr('aria-selected', on);
    });
    $('#status-pipeline').toggleClass('hidden', summaryView !== 'status' && summaryView !== 'due');
    $('#supplier-view').toggleClass('hidden', summaryView !== 'supplier');
    $('#chart-view').toggleClass('hidden', summaryView !== 'chart');

    if(summaryView === 'supplier') renderSupplierView();
    else if(summaryView === 'chart') renderChartView();
    else if(summaryView === 'due') renderDueView();
    else renderStatusView();

    // scope line under the view tabs: keeps its place while empty, so the tabs do not move when a supplier is chosen
    const supplier = $('#filter-supplier').val();
    $('#summary-scope').toggleClass('active', !!supplier).attr('title', supplier ? 'Overview for ' + supplierLabel(supplier) + '. Click to show all suppliers' : '')
        .find('.scope-name').text(supplier ? supplierLabel(supplier) : '');

    const flagged = overviewPackages().filter(getAttention).length;
    if(flagged === 0) attentionOnly = false;
    // 'idle' instead of hidden: the toggle keeps its width, so the columns beside it do not jump
    $('#attention-toggle').removeClass('hidden').toggleClass('idle', flagged === 0).toggleClass('selected', attentionOnly).attr('aria-pressed', attentionOnly)
        .html('Needs attention <span class="attention-count"></span>').find('.attention-count').text(flagged);
}

// Large counts in columns (status and due date views). The whole column is a mouse target; keyboard and screen readers
// get two sibling buttons: the name (filter) and the red count (flagged packages only).
function renderCountColumns(entries, onSelect, onAttention) {
    const elemPipeline = $('#status-pipeline').html('');
    for(const entry of entries) {
        const elemStep = $('<div></div>').appendTo(elemPipeline).addClass('pipeline-step')
            .toggleClass('selected', entry.selected).toggleClass('closed', !!entry.closed)
            .click(function() { onSelect(entry); });

        const elemHead = $('<div></div>').appendTo(elemStep).addClass('pipeline-head');
        $('<span></span>').appendTo(elemHead).addClass('pipeline-count').text(entry.count).attr('aria-hidden', 'true');
        if(entry.attention) {
            const label = 'Show the ' + entry.attention + ' ' + entry.label + ' packages that need attention';
            $('<button type="button"></button>').appendTo(elemHead).addClass('pipeline-attention').text(entry.attention)
                .attr({ 'aria-label' : label, title : label })
                .click(function(e) { e.stopPropagation(); onAttention(entry); });
        }
        $('<div></div>').appendTo(elemStep).addClass('pipeline-bar');
        $('<button type="button"></button>').appendTo(elemStep).addClass('pipeline-name').text(entry.label)
            .attr({ 'aria-pressed' : !!entry.selected, 'aria-label' : entry.label + ', ' + entry.count + ' packages' })
            .attr('title', entry.count + ' packages: ' + entry.label + (entry.attention ? ', ' + entry.attention + ' need attention' : ''));
    }
}

function renderStatusView() {
    const selected = $('#filter-status').val();
    renderCountColumns(getStatusGroups(overviewPackages()).map(function(g) {
        return { key : g.status, label : g.status, count : g.count, attention : g.attention, selected : g.status === selected,
                 closed : ((config.attention || {}).closedStatuses || []).includes(g.status) };
    }), function(entry) {
        $('#filter-status').val(entry.key === $('#filter-status').val() ? '' : entry.key);
        applyFilters();
    }, function(entry) {
        $('#filter-status').val(entry.key);
        attentionOnly = true;
        applyFilters();
    });
}

function renderDueView() {
    const open = overviewPackages().filter(function(p) { return !isClosed(p); });
    renderCountColumns(DUE_BUCKETS.map(function(bucket) {
        const ps = open.filter(function(p) { return getDueBucket(p) === bucket[0]; });
        return { key : bucket[0], label : bucket[1], count : ps.length, attention : ps.filter(getAttention).length, selected : dueFilter === bucket[0], closed : bucket[0] === 'none' };
    }), function(entry) {
        dueFilter = (dueFilter === entry.key) ? '' : entry.key;
        applyFilters();
    }, function(entry) {
        dueFilter = entry.key;
        attentionOnly = true;
        applyFilters();
    });
}

// One column per supplier: height = packages (one scale, so suppliers compare), stacked by status in workflow order
// from the baseline up, the red count of the supplier's own delays and the longest wait on top. Suppliers with the
// longest wait come first. "No supplier" is a plain number at the end: its many packages would flatten every column.
// A column filters by supplier, a segment by supplier and status, the red count by supplier and delay.
// A chosen supplier stays tinted, the others recede (the other views then show only that supplier).
function renderSupplierView() {
    const elemView = $('#supplier-view').html('');
    const ordered  = getStatusGroups();
    const selected = $('#filter-supplier').val();
    const status   = $('#filter-status').val();

    const groups = {};
    for(const pkg of allPackages) {
        const key = supplierOf(pkg) || NO_SUPPLIER;
        (groups[key] = groups[key] || []).push(pkg);
    }
    const summarize = function(key, name, ps) {
        const late    = ps.filter(function(p) { return isSupplierDelay(getAttention(p)); });
        const waiting = late.filter(function(p) { return p.submitted; }).map(function(p) { return daysSince(p.submitted); });
        return { key : key, name : name, ps : ps, open : ps.filter(function(p) { return !isClosed(p); }).length,
                 flagged : late.length, longest : waiting.length ? Math.max.apply(null, waiting) : 0 };
    };
    const cols = Object.keys(groups).filter(function(key) { return key !== NO_SUPPLIER; })
        .map(function(key) { return summarize(key, key, groups[key]); })
        .sort(function(a, b) { return b.longest - a.longest || b.flagged - a.flagged || b.open - a.open || a.name.localeCompare(b.name); });

    // fixed height, never scrolls: at most 12 columns, a longer tail folds into one; the full list stays in the Supplier filter
    const COLUMNS = 12;
    if(cols.length > COLUMNS) {
        const tail = cols.splice(COLUMNS - 1);
        cols.push(summarize(null, tail.length + ' more', [].concat.apply([], tail.map(function(c) { return c.ps; }))));
    }
    const max    = Math.max.apply(null, cols.map(function(c) { return c.ps.length; }).concat([1]));
    const PLOT_H = 64;   // px; the column area between the counts and the names

    const elemChart = $('<div class="supplier-columns"></div>').appendTo(elemView).toggleClass('has-selection', !!selected);
    const pick = function(key) {
        // a column means "all packages of this supplier"; only a segment narrows to one status
        $('#filter-supplier').val(selected === key && !status ? '' : key);
        $('#filter-status').val('');
        applyFilters();
    };

    for(const col of cols) {
        const other   = col.key === null;   // folded tail: no single supplier to filter by, so it points to the filter
        const elemCol = $('<div class="supplier-col"></div>').appendTo(elemChart)
            .toggleClass('selected', !other && selected === col.key).toggleClass('other', other);

        const elemTop = $('<div class="supplier-col-top"></div>').appendTo(elemCol);
        if(col.flagged) {
            const label = col.flagged + ' late packages' + (other ? ' in total' : ' of ' + col.name) + (col.longest ? ', waiting up to ' + col.longest + ' days' : '');
            if(other) {
                $('<span class="pipeline-attention"></span>').appendTo(elemTop).text(col.flagged).attr('title', label);
            } else {
                $('<button type="button" class="pipeline-attention"></button>').appendTo(elemTop).text(col.flagged)
                    .attr({ title : 'Show the ' + label, 'aria-label' : 'Show the ' + label })
                    .click(function() { $('#filter-supplier').val(col.key); $('#filter-status').val(''); attentionOnly = false; delayOnly = true; applyFilters(); });
            }
            if(col.longest) $('<span class="supplier-wait"></span>').appendTo(elemTop).text(formatDays(col.longest)).attr('aria-hidden', 'true');
        }

        const elemPlot = $('<div class="supplier-plot"></div>').appendTo(elemCol);
        $('<span class="supplier-count"></span>').appendTo(elemPlot).text(col.ps.length);
        const elemBar = $('<div class="supplier-bar"></div>').appendTo(elemPlot).css('height', Math.max(2, Math.round(col.ps.length / max * PLOT_H)) + 'px');
        for(const group of ordered) {
            const count = col.ps.filter(function(p) { return p.status === group.status; }).length;
            if(!count) continue;
            const label = col.name + ': ' + count + ' ' + group.status;
            $(other ? '<span class="supplier-seg"></span>' : '<button type="button" class="supplier-seg"></button>').appendTo(elemBar)
                .css({ 'flex-grow' : count, background : getStatusColor(group.status, ordered) })
                .toggleClass('selected', !other && selected === col.key && status === group.status)
                .attr({ title : label, 'aria-label' : label })
                .click(function() {
                    if(other) return;
                    $('#filter-supplier').val(col.key);
                    $('#filter-status').val(group.status);
                    applyFilters();
                });
        }

        $('<button type="button" class="supplier-name"></button>').appendTo(elemCol).text(col.name)
            .attr(other ? { title : col.name + ' suppliers: ' + col.ps.length + ' packages, ' + col.open + ' open. Pick one in the Supplier filter' }
                        : { 'aria-pressed' : selected === col.key, title : col.name + ': ' + col.ps.length + ' packages, ' + col.open + ' open' })
            .click(function() { if(other) $('#filter-supplier').focus(); else pick(col.key); });
    }

    if(groups[NO_SUPPLIER]) {
        const ps = groups[NO_SUPPLIER];
        $('<button type="button" class="supplier-none"></button>').appendTo(elemChart)
            .toggleClass('selected', selected === NO_SUPPLIER).attr('aria-pressed', selected === NO_SUPPLIER)
            .attr('title', ps.length + ' packages without company or contact person')
            .append($('<span class="supplier-none-count"></span>').text(ps.length))
            .append($('<span class="supplier-none-name"></span>').text('No supplier'))
            .click(function() { pick(NO_SUPPLIER); });
    }
    renderStatusLegend(elemView, ordered);
}

// Donut of the statuses for all packages, or for the chosen supplier. A segment or legend entry filters by status.
function renderChartView() {
    const elemView = $('#chart-view').html('');
    const ordered  = getStatusGroups();
    const supplier = $('#filter-supplier').val();
    const status   = $('#filter-status').val();
    const base     = allPackages.filter(function(p) { return !supplier || matchesSupplier(p, supplier); });
    const slices   = ordered.map(function(g) {
        return { status : g.status, count : base.filter(function(p) { return p.status === g.status; }).length, color : getStatusColor(g.status, ordered) };
    }).filter(function(slice) { return slice.count > 0; });

    const NS = 'http://www.w3.org/2000/svg', radius = 54, circumference = 2 * Math.PI * radius;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 140 140');
    svg.setAttribute('class', 'chart-donut');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Packages by status' + (supplier ? ' for ' + (supplier === NO_SUPPLIER ? 'no supplier' : supplier) : ''));
    let offset = 0;
    for(const slice of slices) {
        const length = slice.count / base.length * circumference;
        const circle = document.createElementNS(NS, 'circle');
        circle.setAttribute('cx', 70); circle.setAttribute('cy', 70); circle.setAttribute('r', radius);
        circle.setAttribute('class', 'chart-slice' + (status === slice.status ? ' selected' : ''));
        circle.setAttribute('stroke', slice.color);
        circle.setAttribute('stroke-dasharray', Math.max(length - 1.5, 0.5) + ' ' + circumference);   // 1.5px gap between slices
        circle.setAttribute('stroke-dashoffset', -offset);
        circle.setAttribute('transform', 'rotate(-90 70 70)');
        const title = document.createElementNS(NS, 'title');
        title.textContent = slice.count + ' ' + slice.status;
        circle.appendChild(title);
        circle.addEventListener('click', function() { $('#filter-status').val(status === slice.status ? '' : slice.status); applyFilters(); });
        svg.appendChild(circle);
        offset += length;
    }
    const total = document.createElementNS(NS, 'text');
    total.setAttribute('x', 70); total.setAttribute('y', 72); total.setAttribute('class', 'chart-total');
    total.textContent = base.length;
    svg.appendChild(total);
    const caption = document.createElementNS(NS, 'text');
    caption.setAttribute('x', 70); caption.setAttribute('y', 90); caption.setAttribute('class', 'chart-caption');
    caption.textContent = supplier ? (supplier === NO_SUPPLIER ? 'no supplier' : supplier).slice(0, 18) : 'packages';
    svg.appendChild(caption);
    $('<div class="chart-figure"></div>').appendTo(elemView).append(svg);

    const elemLegend = $('<ol class="chart-legend"></ol>').appendTo(elemView);
    for(const slice of slices) {
        const share = Math.round(slice.count / base.length * 100);
        $('<li></li>').appendTo(elemLegend).append(
            $('<button type="button"></button>').toggleClass('selected', status === slice.status)
                .append($('<span class="legend-swatch"></span>').css('background', slice.color))
                .append($('<span class="legend-name"></span>').text(slice.status))
                .append($('<span class="legend-count"></span>').text(slice.count))
                .append($('<span class="legend-share"></span>').text((share < 1 ? '<1' : share) + ' %'))
                .click(function() { $('#filter-status').val(status === slice.status ? '' : slice.status); applyFilters(); }));
    }
}

function renderStatusLegend(elemView, ordered) {
    const elemLegend = $('<div class="status-legend"></div>').appendTo(elemView);
    for(const group of ordered) {
        $('<span></span>').appendTo(elemLegend)
            .append($('<span class="legend-swatch"></span>').css('background', getStatusColor(group.status, ordered)))
            .append(document.createTextNode(group.status));
    }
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
        if(supplier && !matchesSupplier(pkg, supplier)) return false;
        if(dueFilter && getDueBucket(pkg) !== dueFilter) return false;
        if(hasItemsOnly && !hasItems(pkg)) return false;
        if(attentionOnly && !getAttention(pkg)) return false;
        if(delayOnly && !isSupplierDelay(getAttention(pkg))) return false;
        if(query) {
            const haystack = (pkg.number + ' ' + pkg.title + ' ' + pkg.descriptor + ' ' + pkg.type + ' ' + supplierOf(pkg)).toLowerCase();
            if(haystack.indexOf(query) === -1) return false;
        }
        return true;
    });

    // flagged packages first, the most severe on top; unflagged keep the PLM order (sort is stable)
    const attention = new Map(filtered.map(function(pkg) { return [pkg, getAttention(pkg)]; }));
    filtered.sort(function(a, b) { return ((attention.get(b) || {}).severity || 0) - ((attention.get(a) || {}).severity || 0); });

    const filtering = !!(query || type || status || supplier || hasItemsOnly || attentionOnly || delayOnly || dueFilter);
    $('#clear-filters').toggleClass('active', filtering);
    renderActiveFilters(status);

    $('#shown-count').text(filtered.length === allPackages.length ? allPackages.length : filtered.length + ' of ' + allPackages.length);

    const focusedLink = $(document.activeElement).closest('.package-row').attr('data-link');   // survives the re-render below
    // with one status chosen, the chip above already names it: no need to repeat it in every row
    const body = $('#package-list').html('').toggleClass('one-status', !!status);

    if(filtered.length === 0) {
        const elemEmpty = $('<li class="empty-note"></li>').appendTo(body).text('No packages match these filters. ');
        $('<button type="button" class="link-button"></button>').appendTo(elemEmpty).text('Clear filters').click(clearFilters);
        return;
    }

    // wide list (no package open): one line per package with aligned columns, the head names them;
    // narrow list (package open): two lines, number, title and status, then what tells packages apart
    $('<li class="list-head" aria-hidden="true"></li>').appendTo(body)
        .append(['Number', 'Package', 'Supplier', 'Items', 'Sent', 'Due', 'Status'].map(function(label) { return $('<span></span>').text(label); }));
    const ordered = getStatusGroups();
    for(const pkg of filtered) {
        const flag = attention.get(pkg);
        const row = $('<li></li>').appendTo(body).addClass('package-row').attr('data-link', pkg.link).toggleClass('flagged', !!flag);
        if(pkg.link === selectedPackageLink) row.addClass('selected');

        const elemTop = $('<div class="row-top"></div>').appendTo(row);
        $('<span class="number"></span>').appendTo(elemTop).text(pkg.number);
        const elemTitle = $('<span class="title"></span>').appendTo(elemTop).text(pkg.title || pkg.descriptor).attr('title', pkg.descriptor + (pkg.template ? ' · ' + pkg.template : ''));
        // the template names the deadline ("RFQ (30 days)"); only the wide list has room for it
        if(pkg.template) $('<span class="row-template"></span>').appendTo(elemTitle).text(pkg.template);
        // same colour as in the overview, so a status reads the same everywhere
        $('<span class="row-status"></span>').appendTo(elemTop).text(pkg.status)
            .prepend($('<span class="legend-swatch"></span>').css('background', getStatusColor(pkg.status, ordered)));

        // titles repeat ("Request for quote") and already carry the type: supplier, items and date tell packages apart.
        // "waiting 281 d" already says how long ago it was sent, so the send date steps aside for it.
        // the wide list shows every column; the narrow one drops the send date when a due date or "waiting" says more
        const elemMeta = $('<div class="row-meta"></div>').appendTo(row);
        const company  = pkg.supplier && pkg.contact && pkg.supplier !== pkg.contact ? pkg.supplier + ' · ' + pkg.contact : supplierOf(pkg);
        $('<span class="row-supplier"></span>').appendTo(elemMeta).toggleClass('blank', !company).text(company || 'No supplier').attr('title', company || null);
        setItemCountCell($('<span class="items-count"></span>').appendTo(elemMeta), pkg);
        const due = (pkg.daysToTarget !== null && pkg.daysToTarget >= 0) ? 'due in ' + pkg.daysToTarget + ' d' : '';
        $('<span class="row-sent"></span>').appendTo(elemMeta).toggleClass('narrow-hidden', !pkg.submitted || !!due || !!(flag && flag.kind === 'waiting'))
            .text(pkg.submitted ? pkg.submitted.toLocaleDateString(undefined, { day : 'numeric', month : 'numeric', year : '2-digit' }) : '—')
            .prepend($('<span class="row-sent-label">sent </span>'));
        const elemDue = $('<span class="row-due"></span>').appendTo(elemMeta);
        if(due) $('<span class="row-due-text"></span>').appendTo(elemDue).text(due);
        if(flag) $('<span class="attention-chip"></span>').appendTo(elemDue).text(flag.label).attr('title', flag.title);

        row.attr({ tabindex : 0, 'aria-selected' : pkg.link === selectedPackageLink })
            .click(function() { selectPackage($(this).attr('data-link')); })
            .keydown(onRowKey);
    }

    if(focusedLink) body.find('.package-row[data-link="' + focusedLink + '"]').focus();
}

// Filters set in the overview have no control of their own in the filter panel: show each as a removable chip,
// so a filter chosen in one view stays visible after switching to another.
function renderActiveFilters(status) {
    const elem   = $('#active-filters').html('');
    const due    = DUE_BUCKETS.find(function(b) { return b[0] === dueFilter; });
    const chips  = [];
    if(status)        chips.push(['Status: ' + status, function() { $('#filter-status').val(''); }]);
    if(due)           chips.push(['Due: ' + due[1], function() { dueFilter = ''; }]);
    if(attentionOnly) chips.push(['Needs attention', function() { attentionOnly = false; }]);
    if(delayOnly)     chips.push(['Late on supplier side', function() { delayOnly = false; }]);
    for(const chip of chips) {
        $('<button type="button" class="filter-chip"></button>').appendTo(elem).text(chip[0])
            .attr('aria-label', 'Remove filter ' + chip[0])
            .click(function() { chip[1](); applyFilters(); });
    }
    elem.toggleClass('hidden', chips.length === 0);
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
    delayOnly = false;
    dueFilter = '';
    renderSummary();
    renderPackageTable();
}

function selectPackage(link) {
    selectedPackageLink = link;
    $('.package-row').removeClass('selected').attr('aria-selected', false);
    $('.package-row[data-link="' + link + '"]').addClass('selected').attr('aria-selected', true);

    const pkg = allPackages.find(function(p) { return p.link === link; });
    $('#package-number').text(pkg ? pkg.number : '');
    $('#package-detail-title').text(pkg ? (pkg.title || pkg.descriptor) : 'Package details');
    $('#package-template, #next-step-text, #package-parties, #package-timeline, #items-count').html('');
    $('#package-attention').addClass('hidden');
    $('#next-step-text').removeClass('failed').text('Loading package...');
    $('#package-detail-panel').removeClass('hidden item-mode').addClass('loading');   // renderItems shows the rest at once
    $('body').addClass('with-package-detail');
    $('#items-list').html('<div class="empty-note">Loading items...</div>');
    $('#attach-confirm').addClass('hidden').html('');
    closeExportMenu();
    $('#export-menu').addClass('idle');
    setBulkStatus('');
    resetSourcingPanel();

    // remaining fields only: everything shown in the sheet above is excluded (config.detailsFieldsEx)
    insertDetails(link, {
        useCache : true, toggles : true, id : 'package-details', editable : false, openInPLM : true, headerLabel : 'More fields',
        collapseContents : true, expandSections : config.detailsExpanded || []
    }, {});
    // the details panel reads fieldsEx, but its registry does not accept it as a parameter: set it before the data arrives
    if(settings['package-details']) settings['package-details'].fieldsEx = config.detailsFieldsEx || [];
    // item files are listed per item, so the package panel shows the package's own files only
    insertAttachments(link, { editable : false, includeRelatedFiles : false, includeVaultFiles : true, headerLabel : 'Package files' }, {});
    // The framework binds a new change handler on every call and fires the transition on select.
    // Replace it (all stacked copies) with a confirmation step; the framework itself stays untouched.
    const workflowParams = { onComplete : function() { loadPackages(); selectPackage(link); } };
    insertWorkflowActions(link, workflowParams);
    $('#transition-confirm').addClass('hidden').html('');
    $('#workflow-actions').off('change').on('change', function() { confirmTransition($(this), pkg, workflowParams); });

    const detailsFailed = function() {
        if(link !== selectedPackageLink) return;
        $('#package-detail-panel').removeClass('loading');
        reportFailure($('#next-step-text'), 'This package could not be loaded from Fusion Manage.', function() { selectPackage(link); });
    };
    $.get('/plm/details', { link : link, useCache : true }, function(response) {
        if(requestFailed(response)) return detailsFailed();
        const data = response.data || {};
        renderSheet(pkg, data);
        loadItems(link, data);
        renderSourcingPanel(data);
    }).fail(detailsFailed);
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

// Consignment sheet of the opened package: the next step (INSTRUCTIONS), from -> to, and the schedule.
// All values come from the package's details, which selectPackage loads once.
function renderSheet(pkg, data) {
    if(!pkg || selectedPackageLink !== pkg.link) return;

    const value = function(fieldId) { return getDetailsFieldValue(data, fieldId); };
    // computed fields arrive as escaped HTML ("&lt;div style=…&gt;text"): decode the entities, then drop the tags
    const plain = function(html) { return $('<div></div>').html($('<textarea></textarea>').html(html).text()).text().trim(); };
    const date  = function(fieldId) { const d = toDate(value(fieldId)); return d ? d.toLocaleDateString() : ''; };

    $('#next-step-text').text(plain(value('INSTRUCTIONS')) || 'No next step is defined for ' + pkg.status + '.');
    $('#package-template').text(value('TEMPLATE') || pkg.type || '');

    const flag     = getAttention(pkg);
    const elemFrom = $('#package-parties').html('');
    const party    = function(label, name, details, signal) {
        const elemParty = $('<div class="party"></div>').appendTo(elemFrom).toggleClass('signal', !!signal);
        $('<div class="party-label"></div>').appendTo(elemParty).text(label);
        $('<div class="party-name"></div>').appendTo(elemParty).toggleClass('blank', !name).text(name || '—');
        const line = details.filter(function(d) { return !isBlank(d) && String(d).trim(); }).join(' · ');
        if(line) $('<div class="party-details"></div>').appendTo(elemParty).text(line);
    };
    party('From', value('REQUESTOR'), [value('REQUESTOR_MAIL_ADDRESS')]);
    $('<div class="party-arrow" aria-hidden="true"></div>').appendTo(elemFrom).text('→');
    party('To', value('SUPPLIER') || value('SUPPLIER_CONTACT_PERSON'), [value('SUPPLIER_MAIL_ADDRESS'), value('SUPPLIER_CITY')], flag && flag.kind === 'no-supplier');

    // schedule: target vs. actual per milestone; a passed target without actual date is marked
    const today = new Date();
    const elemTimeline = $('#package-timeline').html('');
    const stops = [
        ['Submitted',    '',              'SUBMITTAL_DATE'],
        ['Confirmation', 'TARGET_DATE_1', 'ACTUAL_DATE_1'],
        ['Shipment',     'TARGET_DATE_2', 'ACTUAL_DATE_2'],
        ['Arrival',      'TARGET_DATE_3', 'ACTUAL_DATE_3'],
        ['Completed',    '',              'COMPLETION_DATE']
    ];
    for(const stop of stops) {
        const actual = date(stop[2]), target = stop[1] ? date(stop[1]) : '';
        const late   = !actual && stop[1] && toDate(value(stop[1])) && toDate(value(stop[1])) < today;
        const elemStop = $('<li></li>').appendTo(elemTimeline).toggleClass('done', !!actual).toggleClass('late', !!late);
        $('<span class="stop-name"></span>').appendTo(elemStop).text(stop[0]);
        $('<span class="stop-date"></span>').appendTo(elemStop).text(actual || (target ? 'target ' + target : '—'));
    }

    $('#package-attention').toggleClass('hidden', !flag).text(flag ? flag.title : '');
}

// Shared Items field of the package (fallback for packages without grid lines, e.g. 000012)
function getSharedItems(data) {
    const field   = (data.sections || []).flatMap(function(s) { return s.fields || []; }).find(function(f) { return f.title === 'Shared Items'; });
    const entries = (field && Array.isArray(field.value)) ? field.value : (field && field.value ? [field.value] : []);
    return entries.filter(function(entry) { return entry && entry.link && entry.title; }).map(function(entry) { return { link : entry.link, title : entry.title }; });
}

// One item list. The grid is the package's item list (in 16 of 17 packages with Shared Items it lists exactly the
// same parts, 76 packages have grid lines only); Shared Items is used when the grid is empty.
function loadItems(link, data) {
    const shared = getSharedItems(data);
    const pkg    = allPackages.find(function(p) { return p.link === link; });
    if(pkg && pkg.itemCount !== shared.length) { pkg.itemCount = shared.length; updateItemCountCell(pkg); }

    $.get('/plm/grid', { link : link, useCache : true }, function(response) {
        if(link !== selectedPackageLink) return;
        const rows = Array.isArray(response.data) ? response.data : [];
        const cell = function(row, pattern) {
            const c = (row.rowData || []).find(function(c) { return pattern.test(c.title || ''); });
            return c ? c.value : null;
        };
        let items = rows.map(function(row) {
            const item  = cell(row, /^Item$/);
            const dmsId = cell(row, /^ITEM_DMS_ID$/i);
            if(!(item && item.link) && !dmsId) return null;
            return { link : (item && item.link) || '/api/v3/workspaces/' + common.workspaceIds.items + '/items/' + dmsId, title : item && item.title,
                     flag : cell(row, /^FLAG LABEL$/i), file : cell(row, /^File Name$/i), version : cell(row, /^File Version$/i) };
        }).filter(Boolean);
        if(items.length === 0) items = shared;
        const untitled = items.filter(function(item) { return !item.title; });
        if(untitled.length === 0) return renderItems(items);
        Promise.all(untitled.map(function(item) {
            return $.get('/plm/descriptor', { link : item.link, useCache : true }).then(function(response) {
                item.title = requestFailed(response) ? 'Item ' + item.link.split('/').pop() : response.data;
            }, function() { item.title = 'Item ' + item.link.split('/').pop(); });
        })).then(function() { if(link === selectedPackageLink) renderItems(items); });
    }).fail(function() { if(link === selectedPackageLink) renderItems(shared); });
}

function renderItems(items) {
    currentItems = items;
    $('#package-detail-panel').removeClass('loading');
    $('#items-count').text(items.length || '');

    const elemList = $('#items-list').html('');
    if(items.length === 0) {
        $('<div class="empty-note"></div>').appendTo(elemList).text('No items on this package.');
        $('#export-menu').addClass('idle');
        return;
    }

    const elemRows = $('<ol class="item-rows"></ol>').appendTo(elemList);
    items.forEach(function(item, index) {
        const parts    = String(item.title).split(' - ');
        const elemRow  = $('<li class="item-row"></li>').appendTo(elemRows);
        $('<input type="checkbox" class="item-pick">').appendTo(elemRow).data('item', item)
            .attr({ 'aria-label' : 'Export ' + item.title, title : 'Tick to export only the ticked items' }).change(updateExportScope);
        $('<span class="item-pos"></span>').appendTo(elemRow).text(index + 1);
        const elemMain = $('<span class="item-main"></span>').appendTo(elemRow);
        $('<span class="item-number"></span>').appendTo(elemMain).text(parts[0]);
        $('<button type="button" class="item-title link-button"></button>').appendTo(elemMain)
            .text(parts.slice(1).join(' - ') || item.title).attr('title', 'Preview ' + item.title)
            .click(function() { previewItem(item.link); });
        if(item.file) $('<span class="item-file"></span>').appendTo(elemMain).text(item.file + (item.version ? ' · V' + item.version : ''));
        if(item.flag) $('<span class="item-flag"></span>').appendTo(elemRow).text(item.flag);

        const elemActions = $('<span class="item-actions"></span>').appendTo(elemRow);
        $('<button type="button" class="link-button"></button>').appendTo(elemActions).text('Files').attr('aria-expanded', 'false')
            .click(function() { toggleItemFiles($(this), elemRow, item); });
        $('<button type="button" class="link-button"></button>').appendTo(elemActions).text('BOM')
            .attr('title', 'Open ' + item.title + ' in BOM Export (new tab)')
            .click(function() { openExport(item.link); });
        addSourcingButton(elemActions, item);
    });

    $('#export-menu').removeClass('idle');
    updateExportScope();
    loadBulkExportViews();
}

// The item's own files (formerly "Related Files" of the package), opened in place
function toggleItemFiles(elemButton, elemRow, item) {
    let elemFiles = elemRow.children('.item-files');
    if(elemFiles.length) { elemFiles.remove(); elemButton.attr('aria-expanded', 'false'); return; }

    elemButton.attr('aria-expanded', 'true');
    elemFiles = $('<div class="item-files"></div>').appendTo(elemRow).html('<span class="empty-note">Loading files...</span>');
    $.get('/plm/attachments', { link : item.link, useCache : true }, function(response) {
        const files = Array.isArray(response.data) ? response.data : [];
        elemFiles.html('');
        if(files.length === 0) { $('<span class="empty-note"></span>').appendTo(elemFiles).text('No files on this item.'); return; }
        for(const file of files) {
            $('<a target="_blank" rel="noopener"></a>').appendTo(elemFiles).attr('href', file.url).text(file.name || file.resourceName || 'File');
        }
    });
}

// "Best supplier" for an item Intelligent Sourcing knows (matched by title, "<number> - <title>"): the analysis
// opens in the sourcing panel of the package, where its result can be applied to the package.
function addSourcingButton(elemActions, item) {
    const title = String(item.title).replace(/^.+? - /, '').toLowerCase();
    loadSourcingItems(function(items) {
        const match = items.filter(function(i) { return String(i.title).toLowerCase() === title; })[0];
        if(!match) return;
        $('<button type="button" class="link-button"></button>').appendTo(elemActions).text('Best supplier')
            .attr('title', 'Rank suppliers for this part and fill the package from the result')
            .click(function() {
                renderSourcing(match, item.title);
                $('#sourcing-panel')[0].scrollIntoView({ behavior : 'smooth', block : 'start' });
            });
    });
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

// The sourcing panel stays closed until "Best supplier" is chosen on an item (or Notes carry a purchase record).
function resetSourcingPanel() {
    sourcingRequest = null;
    hideApply();
    $('#sourcing-panel').addClass('hidden');
    $('#sourcing-frame-wrap').html('');
    $('#sourcing-context').html('');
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
    $('#item-viewer-panel').addClass('hidden');
    closeExportMenu();
    $('#export-menu').addClass('idle');

    $('#package-number, #package-template').text('');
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

        // the facts come from the package's NOTES field and the title from sourcing data: escape both
        const esc   = function(text) { return $('<div></div>').text(text).html(); };
        const parts = [ 'Part <strong>' + esc(match.title) + '</strong>' ];
        if(facts.supplier)     parts.push('supplier ' + esc(facts.supplier));
        if(facts.quantity)     parts.push(esc(facts.quantity) + ' pcs');
        if(facts.unitPriceEUR) parts.push(esc(facts.unitPriceEUR) + ' EUR each');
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
    if(currentItems.length === 0) return;

    $.get('/plm/bom-views-and-fields', { link : currentItems[0].link, useCache : true }, function(response) {
        bulkExportViews = Array.isArray(response.data) ? response.data : [];
        bulkExportViews.sort(function(left, right) { return String(left.name).localeCompare(String(right.name)); });

        const elemSelect = $('#bulk-bom-view').html('');
        for(const view of bulkExportViews) {
            $('<option></option>').appendTo(elemSelect).attr('value', view.id).text(view.name);
        }

        const names       = [readExportSettings().view, config.defaultBOMView, common.workspaces?.items?.defaultBOMView];
        const defaultView = names.map(function(name) { return bulkExportViews.find(function(view) { return view.name === name; }); }).find(Boolean);
        if(defaultView) elemSelect.val(defaultView.id);
        updateExportSummary();
    });
}

function getBulkSelectedView() {
    const id = $('#bulk-bom-view').val();
    return bulkExportViews.find(function(view) { return String(view.id) === String(id); });
}

function getBulkExportSheets() {
    const view  = getBulkSelectedView();
    const items = getExportItems();
    const overview = 'Package ' + getExportBaseName();
    const usedNames = {};
    usedNames[overview] = true;

    // first sheet: the package's item list as shown here, so the supplier sees at a glance what the workbook holds
    const sheets = [{
        type        : 'list',
        name        : overview.substring(0, 31),
        listColumns : [{ header : 'Pos', key : 'pos', width : 6 }, { header : 'Number', key : 'number', width : 18 }, { header : 'Title', key : 'title', width : 48 },
                       { header : 'Flag', key : 'flag', width : 12 }, { header : 'File', key : 'file', width : 36 }, { header : 'Version', key : 'version', width : 10 }],
        listRows    : items.map(function(item, index) {
            return { pos : index + 1, number : getItemNumber(item), title : String(item.title).split(' - ').slice(1).join(' - ') || item.title,
                     flag : item.flag || '', file : item.file || '', version : item.version || '' };
        })
    }];

    // hideRoot is left out: the form encoding turns false into the string "false", which hid the item itself
    return sheets.concat(items.map(function(entry) {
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
            fieldsIn     : config.exportFieldsIn || [],
            fieldsEx     : config.exportFieldsEx || []
        };
    }));
}

// "00000348 - Ankerschiene" -> "00000348"
function getItemNumber(item) { return String(item.title).split(' - ')[0]; }

// a link click instead of window.open: the file arrives seconds after the click, when a new window would be blocked
function downloadFile(fileUrl) {
    const link = document.createElement('a');
    link.href = document.location.origin + '/' + fileUrl;
    link.download = fileUrl.split('/').pop();
    document.body.appendChild(link);
    link.click();
    link.remove();
}

// ---- export menu: the button names the scope and shows the progress, the menu holds the choices ----

function openExportMenu() {
    $('#bulk-export-panel').removeClass('hidden');
    $('#export-button').attr('aria-expanded', 'true');
    $('#bulk-export-panel .export-option').first().focus();
}
function closeExportMenu() {
    $('#bulk-export-panel').addClass('hidden');
    $('#export-button').attr('aria-expanded', 'false');
    $('#attach-confirm').addClass('hidden').html('');
}

// ticked items, or all; an item listed twice is exported once
function getExportItems() {
    const picked = $('#items-list .item-pick:checked').map(function() { return $(this).data('item'); }).get();
    const seen   = {};
    return (picked.length ? picked : currentItems).filter(function(item) { return seen[item.link] ? false : (seen[item.link] = true); });
}
function updateExportScope() {
    const items = getExportItems().length;
    const all   = currentItems.filter(function(item, i, list) { return list.findIndex(function(other) { return other.link === item.link; }) === i; }).length;
    const some  = $('#items-list .item-pick:checked').length > 0;
    $('#export-count').text(some ? items + ' of ' + all : all);
    $('#export-scope').text(some ? plural(items, 'ticked item') : 'All ' + plural(all, 'item') + (all < currentItems.length ? ' · duplicates merged' : ''));
}
function updateExportSummary() {
    const view = getBulkSelectedView();
    $('#export-settings-summary').text([view ? view.name : '', 'depth ' + $('#bulk-depth').val(), $('#bulk-revision-bias option:selected').text()].filter(Boolean).join(' · '));
}

// settings are remembered per browser; storage may be blocked, then the defaults stay
function readExportSettings() {
    try { return JSON.parse(localStorage.getItem('spc-export') || '{}'); } catch(e) { return {}; }
}
function saveExportSettings() {
    const view = getBulkSelectedView();
    try { localStorage.setItem('spc-export', JSON.stringify({ view : view ? view.name : '', depth : $('#bulk-depth').val(), bias : $('#bulk-revision-bias').val() })); } catch(e) {}
    updateExportSummary();
}
function restoreExportSettings() {
    const saved = readExportSettings();
    if(saved.depth) $('#bulk-depth').val(saved.depth);
    if(saved.bias) $('#bulk-revision-bias').val(saved.bias);
}

// while a file is built the button says so and takes no second click; null ends it
function setExportBusy(text) {
    $('#export-button').prop('disabled', !!text).toggleClass('busy', !!text)
        .find('.export-label').text(text || 'Export');
    if(text) closeExportMenu();
}

// result line under the export buttons: cleared when an action starts, filled when it ends
function setBulkStatus(text) { $('#bulk-status').removeClass('failed').toggleClass('hidden', !text).text(text || ''); }
function bulkFailed(text, retry) { setExportBusy(null); reportFailure($('#bulk-status'), text, retry); }
function exportFileFailed(response) { return requestFailed(response) || !response.data.fileUrl; }

function exportAllExcel() {
    if(currentItems.length === 0) return;

    setBulkStatus('');
    setExportBusy('Building Excel…');

    $.post('/plm/excel-export', {
        fileName : getExportBaseName() + '.xlsx',
        sheets   : getBulkExportSheets()
    }, function(response) {
        if(exportFileFailed(response)) return bulkFailed('Excel export failed.', exportAllExcel);
        setExportBusy(null);
        downloadFile(response.data.fileUrl);
    }).fail(function() { bulkFailed('Excel export failed.', exportAllExcel); });
}

// Attaching writes a file to the package in Fusion Manage: same inline confirmation as a status change,
// Cancel focused first, instead of the browser's confirm().
function attachAllExcel() {
    if(currentItems.length === 0) return;

    const fileName = getExportBaseName() + '.xlsx';
    const elemBar  = $('#attach-confirm').html('').removeClass('hidden');
    const close    = function() { elemBar.addClass('hidden').html(''); };

    setBulkStatus('');
    $('<span class="transition-question"></span>').appendTo(elemBar)
        .text('Attach ' + fileName + ' (' + plural(getExportItems().length, 'item') + ') to package ' + getExportBaseName() + '? This writes to Fusion Manage and cannot be undone here.');
    const elemCancel = $('<button type="button" class="transition-keep"></button>').appendTo(elemBar).text('Cancel').click(close);
    $('<button type="button" class="transition-go"></button>').appendTo(elemBar).text('Attach').click(function() { close(); runAttach(fileName); });
    elemBar.off('keydown').on('keydown', function(e) { if(e.key === 'Escape') { e.stopPropagation(); close(); } });
    elemCancel.focus();
}

function runAttach(fileName) {
    const link  = selectedPackageLink;
    const wsId  = link.split('/')[4];
    const dmsId = link.split('/')[6];
    const failed = function() { bulkFailed('Attaching ' + fileName + ' failed. Check the package files before trying again.', null); };

    setExportBusy('Attaching…');

    $.post('/plm/excel-export', {
        fileName : fileName,
        sheets   : getBulkExportSheets()
    }, function(response) {
        if(exportFileFailed(response)) return failed();
        fetch(document.location.origin + '/' + response.data.fileUrl)
            .then(function(fileResponse) { if(!fileResponse.ok) throw new Error(); return fileResponse.blob(); })
            .then(function(blob) {
                const formData = new FormData();
                formData.append('newFiles', blob, fileName);

                return fetch('/plm/upload/' + wsId + '/' + dmsId, { method : 'POST', body : formData });
            })
            .then(function(uploadResponse) {
                if(!uploadResponse.ok) throw new Error();
                setExportBusy(null);
                setBulkStatus(fileName + ' attached to ' + getExportBaseName() + '.');
                if(link === selectedPackageLink) insertAttachments(link, { editable : false, includeRelatedFiles : false, includeVaultFiles : true, headerLabel : 'Package files' }, {});
            })
            .catch(failed);
    }).fail(failed);
}

function exportAllZip() {
    if(currentItems.length === 0) return;

    const failed = function() { bulkFailed('ZIP export failed.', exportAllZip); };

    setBulkStatus('');
    setExportBusy('Building ZIP…');

    const sendZip = function(excelPath) {
        const formData = new FormData();
        formData.append('links', JSON.stringify(getExportItems().map(function(entry) { return entry.link; })));
        formData.append('fileName', getExportBaseName() + '.zip');
        formData.append('includeAttachments', true);
        // one folder per item, named by its part number instead of the internal id
        // (two revisions of one part get "number (2)", so their files do not mix)
        const used = {};
        formData.append('folders', JSON.stringify(getExportItems().reduce(function(folders, entry) {
            const number = getItemNumber(entry);
            used[number] = (used[number] || 0) + 1;
            folders[entry.link] = used[number] > 1 ? number + ' (' + used[number] + ')' : number;
            return folders;
        }, {})));
        if(excelPath) formData.append('excelPath', excelPath);

        fetch('/plm/zip-export', { method : 'POST', body : formData })
            .then(function(response) { return response.json(); })
            .then(function(response) {
                if(exportFileFailed(response)) return failed();
                setExportBusy(null);
                downloadFile(response.data.fileUrl);
            })
            .catch(failed);
    };

    $.post('/plm/excel-export', {
        fileName : getExportBaseName() + '.xlsx',
        sheets   : getBulkExportSheets()
    }, function(response) {
        if(exportFileFailed(response)) return failed();
        sendZip(response.data.fileUrl);
    }).fail(failed);
}
