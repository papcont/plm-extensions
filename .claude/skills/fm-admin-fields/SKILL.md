---
name: fm-admin-fields
description: Create/verify workspace fields in the Fusion Manage (FM) tenant admin UI (Workspace Manager). Use when a workspace is missing fields that settings.js/custom.js expect.
---

# FM Workspace Manager — creating fields

Field creation is **not possible via the v3 REST API** — confirmed by probing
`POST /api/v3/workspaces/:id/fields` against the live tenant → `405 METHOD_NOT_ALLOWED`.
It must go through the admin UI - preferably its plm360-ft API (next section), otherwise the click flow. This doc is what to do instead of re-discovering
the flow by trial and error.

## Preferred: plm360-ft API from the logged-in browser (verified 2026-11-18 on contelosuxdemo)

The new Workspace Manager talks JSON to `https://api.aps.usa.autodesk.com/plm360-ft/v1/...`.
Fields can be created, assigned, changed and deleted there with one `fetch` each - no dialog,
no "Save Layout", and the change shows up **immediately** in the admin UI and in the v3 API
(`fm_fields`, item GET). Use this first; the click flow below is the fallback.

It only works with the browser user's own token: our 2-legged APS app gets
`403 AUTH-001 ... does not have access to the api product`, and the classic `*.do` servlets
(`fieldSave.do`, `itemDetailsSaveLayout.do`) redirect a bearer request to interactive SSO.
So it cannot live in fm-mcp; run it via `browser_evaluate` on a tab logged into the tenant:

```js
const { accessToken } = await (await fetch('/api/v3/token', { headers: { Accept: 'application/json' } })).json();
const H = { Authorization: 'Bearer ' + accessToken, 'adsk-plm-tenant': '<TENANT IN CAPS>', Accept: 'application/json', 'Content-Type': 'application/json' };
const B = 'https://api.aps.usa.autodesk.com/plm360-ft'; // US host; for other regions copy the host from the page's own network requests
```

Never return or print `accessToken` from the eval.

- **Read:** `GET /v1/workspaces/<ws>` (lists further URLs: `itemFieldsUrl`, `sectionsUrl`, `gridFieldsUrl`, `bomFieldsUrl`, `tabsUrl`),
  `GET /v1/item-fields?filter[workspace.id]=<ws>` or `?filter[section.id]=<id>`, `GET /v1/sections?filter[workspace.id]=<ws>`. Results are in `results`.
- **Create:** `POST /v1/item-fields` → 201. Minimal body for a text field:
  `{ workspace:{id:<ws>}, fieldId:'MY_FIELD', name:'My Field', description:'', length:50, displayLength:50, defaultValue:'', visible:'ALWAYS', editable:'ALWAYS', dataType:{id:4}, section:{id:<sec>}, displayOrder:<max in section + 1>, matrix:false, matrixEnd:false, preview:false, newline:false }`.
  `workspace`, `fieldId`, `matrix`, `matrixEnd`, `preview`, `newline` must not be null. `section:null` = "Nicht zugewiesene Felder".
  Data type ids: 4 text, 8 paragraph, 17 paragraph w/o line breaks, 1 integer, 2 float, 5 money, 3 date, 9 check box, 15 image, 16 URL, 18 email, 19 CSV, 32 derived, 11 auto number, 2147483647 picklist (picklist fields not tested via this API).
- **Always send `displayOrder` together with `section`.** A field with a section but `displayOrder:null` broke the
  classic layout page ("The first child of the response is not a ROOT element") until it was deleted.
- **Update:** `PATCH /v1/workspaces/<ws>/item-fields/<FIELD>` with the **full** object (GET, change, PATCH back);
  a partial body is rejected with 400. `PUT` does not exist (404).
- **Delete:** `DELETE /v1/workspaces/<ws>/item-fields/<FIELD>` → 204, also for fields created in the UI. Deletes the field's data.
- **Sections:** `POST /v1/sections` `{ workspace:{id}, name, description:'', displayOrder, workflowLocking:false, collapse:false, type:'FIELDCONTAINER' }` → 201;
  `PATCH /v1/sections/<id>` with the full object → 200; `DELETE /v1/sections/<id>` → 204.
- **Sections without browser (verified 2026-11-18):** fm-mcp `fm_post /api/v3/workspaces/<ws>/sections` with `{ name, sectionType:'FIELDCONTAINER' }`
  (or PIM / CLASSIFICATION) creates the section (empty response). Only name and type are taken; it is appended at the end,
  description becomes "Section for FIELDCONTAINER data". v3 has no PUT/DELETE for sections -> rename/reorder/delete via plm360-ft.
  `POST /api/v3/workspaces` validates (`workspaceTypeId`) but then returns 405 -> workspaces only via plm360-ft.
- **Workspaces:** `POST /v1/workspaces` `{ name, systemName:'WS_...', description, type:{id}, category:{id}, displayOnDashboard, expireFromDashboardDays:99999, controlled:false, showOnlyLatestVersionForRelationships:false }` → 201
  (types from `GET /v1/workspace-types`: 1 basic, 2 basic with workflow, 6 revision-controlled, 7 revisioning with workflow; categories `GET /v1/categories`).
  `DELETE /v1/workspaces/<id>` → 204 (removes everything in it). Also readable: `/v1/picklists`, `/v1/workspaces/<id>/tabs`.
- Not in plm360-ft: workflow, scripts, roles (404) - see next section.

- Unofficial API used by Autodesk's own UI: it can change without notice. Try new kinds of changes on
  `contelosuxdemo` first, then reload `/plm/admin/workspace-manager/<ws>/item-details-tab` and check it loads without an error.

## Workflow: no browser needed (verified 2026-11-18 on contelosuxdemo)

The workflow editor (mxGraph) loads and saves through `/api/rest/workflows/<wsId>`, and that path
**accepts the fm-mcp 2-legged token** - so workflows are plain fm-mcp calls:

- Read: `fm_get /api/rest/workflows/<ws>.json` → `{ workflow: { states, transitions, permissions, filters, scripts, initialStateX, initialStateY } }`.
- Write: `fm_post` method `PUT` path `/api/rest/workflows/<ws>` with body `{ states, transitions, permissions, initialStateX, initialStateY }`
  (not wrapped in `workflow`; leave out `filters`/`scripts`). The PUT **replaces** the workflow: anything not sent is removed.
- Read-modify-write: take the GET result, reduce each transition's `fromState`/`toState` to `{stateID}` (omit `fromState` for the
  start transition from the initial node), append new elements, PUT. Existing state/transition IDs stay unchanged.
- New elements get temporary ids instead of real ones: state `newStateID:'@1'` (referenced as `toState:{newStateID:'@1'}`),
  transition `newTransitionID:'@2'`, permission `{ newPermissionID:'@9', permissionID:'@9', shortName:'Standard', longName:'', permissionString:'', transactionsUsingThisPermission:0 }`
  referenced from transitions via `permissionID:''` + `newPermissionID:'@9'` (same for `escalationPermissionId`/`newEscalationPermissionID`).
- State keys: `customID, shortName, lockStateID, cmStateID, hidden, coordinateX/Y, width, height`. Transition keys: `customID, shortName,
  permissionID, escalationPermissionId, outstanding (shows in My Outstanding Work), email, notifyPerformers, passwordApproval, hidden,
  scriptConditionId/ValidationId/ActionId, labelPositionA/B, filterNames`.
- Escalations/reminders are separate: `POST/DELETE /api/v2/schedulers` (`eventType` WF_ESCALATION / WF_TRANSITION / WF_SCRIPT, `resourceId` = stateID).
- Never PUT a workflow of a live customer workspace without a saved copy of the GET result: items sitting in a removed state are not tested.
  Check afterwards by opening `/plm/admin/workspace-manager/<ws>/workflow-editor` (no validation errors).

## Which browser

Any browser MCP that can run JS in the page works; every "eval" below means one call of:
Playwright MCP `browser_evaluate` (default for this, real Chromium with persistent profile),
integrated-browser-mcp `browser_eval`, or Claude Browser `javascript_tool`.
The user signs in to the tenant once in that browser (Autodesk SSO) - never type credentials.
Reads and diffs go through fm-mcp (`fm_fields`), only the field creation itself needs the browser.

## Diff what's actually missing (read-only, safe, do this first)

Never trust a field list written down in an earlier chat/spec — re-derive it live:

```js
fetch('/api/v3/workspaces/<wsId>/fields', {credentials:'same-origin', headers:{Accept:'application/json'}, cache:'no-store'})
  .then(r => r.json())
  .then(d => {
    const existing = new Set(d.fields.map(f => f.__self__.split('/').pop())); // fieldId is the last path segment of __self__, NOT a top-level key
    const required = [/* fieldIds from settings.js / custom.js config */];
    return required.filter(id => !existing.has(id));
  })
```

Run this from the browser console on a tab already logged into the tenant
(`https://<tenant>.autodeskplm360.net/...`) — it reuses that session's cookies, no
separate auth needed. **Caveat:** this endpoint appears to be served from a cache that
does not update immediately after admin UI changes (see below) — don't use it to verify
a just-created field, only to find what's missing before you start.

## Find the workspace's admin URL directly

The Workspace Manager entry in the hamburger menu is a hover-flyout — clicking it
programmatically is unreliable. Instead, grab the real href once and navigate directly:

```js
document.querySelector('a[href*="workspace-manager"]').href
// -> https://<tenant>.autodeskplm360.net/plm/admin/workspace-manager
```

Then `.../workspace-manager/<wsId>` opens that workspace directly (found by clicking a
workspace tile once and reading `location.href` — the URL contains the numeric ID).
Sub-pages (`/item-details-tab` etc.) are reached by clicking the left-nav items; there's
no need to guess further URLs, the click updates the top-frame URL predictably.

## The field editor lives in an iframe

`/plm/admin/workspace-manager/...` pages render their content in an `<iframe>`. Always go
through `document.querySelector('iframe').contentDocument` — direct `document.body`
queries on the top frame return almost nothing.

## Creating a plain field (Single Line Text, Check Box, Date, Integer, etc.)

1. Click the button with `title="Add Field"` inside the iframe (a `dgrid`/dojo widget;
   there is no reliable link/anchor, only this input's title attribute).
2. **Do not chain click + fill in one `browser_eval` call.** The dialog's inputs (`input[name=fieldName]`, `fieldID`, the type `<select>`) don't exist synchronously right after the click — query for them in a *separate* eval call after the click has returned.
3. Set `fieldName`, then dispatch **both** `input` and `keyup` on it — `fieldID` is
   auto-derived (uppercased, spaces → underscores) but only updates on `keyup`, not just
   `input`/`change`. The ID field itself is not editable — get the exact fieldId you need
   by choosing the display name that transforms into it (e.g. name it "Usage" to get
   `USAGE`, not "Usage Code").
4. Set the type `<select>` value and dispatch `change`.
5. For text-type fields, `fieldLength`/`displayLength` inputs only appear **after** that
   change event fires and are themselves not present in the same synchronous call that
   set the select — query for them in a following eval call, then fill both (e.g. `200`/`200`) or Save fails with "Field length must be greater than 0."
6. Click the **last** `input[type=submit]` with `value === 'Save'` — there are always two
   matches (query filters can pick up a stale reference from the closed prior dialog); take
   `offsetParent !== null` to be sure you get the visible one, and pick the last if more
   than one remains.
7. **Repeat per field one at a time.** Reusing a dialog-element handle across a
   click→reopen cycle throws `Cannot set properties of null` — always re-query from
   scratch after each `Add Field` click.

## Committing the change — the easy-to-miss step

Saving a field only stages it in that tab's local layout. Nothing is actually persisted
to the tenant until you click the separate button `input[name=saveworkspacebutton]`
("Save Layout") once, after all fields for that tab are added. Confirmation text:
"The layout was successfully saved". Skipping this looks like success (fields appear in
the on-page list immediately) but a full page reload will show they're gone if you forget
this step.

## Verifying

The v3 metadata API (`/api/v3/workspaces/:id/fields`) does **not** reflect the change
immediately after "Save Layout" — it's backed by a separate, slower-to-invalidate cache
from whatever the classic admin UI writes to. Don't use it as the source of truth right
after a save. Instead do a hard `location.reload()` on the tab and check the field still
appears in the admin UI's field list — that's the real persistence check. The v3 API will
catch up on its own schedule (unconfirmed how long; treat "not there yet" as expected, not
a failure, for at least a few minutes after saving).

## Fields with type "Single Selection" (linking fields — e.g. MBOM, EBOM)

**Unsolved / needs more investigation.** `MBOM`/`EBOM` on the Items workspace are
`fieldType 23` ("Single Selection") with `picklist: /api/v3/lookups/CUSTOM_LOOKUP_WS_ITEMS`
(a self-referencing lookup back to the same workspace, via `CUSTOM_LOOKUP_WS_ITEMS`) and
`picklistFieldDefinition` pointing at that workspace's `DESCRIPTOR` field. This confirms
what target a new linking field *should* use to match the existing pattern, but:

- "Single Selection" (type 20/23) is **not** an option in the basic "Add Field" dialog's
  Data Type dropdown (confirmed: only Integer/Float/Money/Date/Single Line Text/Paragraph/
  Paragraph w/o Line Breaks/Check Box/Image/URL/Email/CSV/Flash/BOM UOM Pick List/Derived/
  Auto Number/Pick List are present).
- "Workspace relationships" (left-nav item) turned out to be about which workspaces are
  linkable from BOM/Relationships/Managed Items/Project Management **tabs**, not about
  creating an arbitrary Single-Selection field with a specific existing lookup attached.
- Next things to try: **Picklist Manager** (top admin menu) — `CUSTOM_LOOKUP_WS_ITEMS` is
  presumably managed there and a new field might attach to an existing picklist from a
  field-creation flow reachable from that screen instead of Workspace Manager's basic
  dialog. Check there before assuming a new custom lookup is needed.
