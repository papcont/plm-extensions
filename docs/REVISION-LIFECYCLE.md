# Revision & Lifecycle Control

Branch `feature/revision-policy`. Code: `services/revision/*`, `routes/revision.js`, `/data` action "Release Revision",
tests `test/revision/*` (`npm test`). Everything below marked **PROVEN** is covered by a mock test or read from code;
**UNPROVEN** needs an isolated test tenant (see "Live-test prerequisites").

## 1. Ist-Analyse (before this branch)

| Concern | Where | Finding |
|---|---|---|
| Versions of an item | `routes/plm.js` `GET /plm/versions` (was l. 5001) | Plain proxy of `/api/v3/workspaces/{ws}/items/{id}/versions`. |
| Working vs. released | `public/javascripts/contents/item.js` `insertRevisionsData` (l. 8541 ff.) | Shape consumed: `versions[].version` (**`null` = working / WIP**), `status`, `lifecycle.title`, `effectivity.startDate`, `item.link` (each version has its own item link). |
| Lifecycle transitions | `GET /plm/workspace-lifecycle-transitions` (was l. 7013), `/data` `data.js:292` | Workspace-level list (`...transitions.bulk+json`), entries `{__self__, name, fromState.title, toState.title}`. **No per-item "allowed transitions" endpoint is used anywhere.** |
| Lifecycle write | `GET /plm/lifecycle-transition` (was l. 5119) | **A write on GET.** `PUT /api/rest/v1/workspaces/{ws}/items/{id}/lifecycles/transitions/{tid}` with body `<dmsVersionItem><release>` + `req.query.revision` + `</release>...` — unescaped (XML injection), unvalidated, no permission/state check, no readback, no journal, no lock. |
| UI | `views/admin/data.pug` (l. 243 ff.), `data.js` (l. 444 selectors, l. 1497 action) | One select + free-text "Release Letter"; sent via `$.get`. Batch loop runs one request per record. |
| Revision model | - | None. No revision sequence, no policy, no distinction between Vault and FM revisions. |
| Workflow transitions | `GET /plm/transitions`, `POST /plm/transition` | Separate API (`/workflows/1/transitions`, v3). Not touched. |

Snapshot vs. GitHub (`papcont/PLM_DEV@main`): the snapshot `NEW Releases/2026_10_20` has **no `.git`**. Lifecycle code, `data.pug`
and the lifecycle part of `data.js` are identical to GitHub (only CRLF/storage-path differences). Snapshot-only differences are
outside this scope (`/plm/upload-file`, monitoring, `routes/storage.js`, dev apps); GitHub-only: `services/`, `ERP/`, `LoRa_Wan/`,
tests. Nothing from the snapshot needed porting; the snapshot directory was not modified.

## 2. API evidence and limits

- **PROVEN (code/mock):** the exact endpoints, headers and XML used by the existing implementation; version model (`version == null` = working);
  workspace transition shape; permission shape (`permission.shortname.<id>`, as used by `data.js` and `hasPermission`).
- **Documentation only (Autodesk Fusion Manage help, not a test):** changes apply to the working version; revisions are created when an item
  is released; numbers vs. letters are lifecycle-defined; a new revision supersedes the previous release.
- **UNPROVEN, needs tenant tests (point F):**
  1. Whether `<release>` accepts an arbitrary label or enforces the revision scheme of the lifecycle (case, sequence, `0`).
  2. Whether the v1 PUT returns the new version link (we read back via `/versions` instead).
  3. How a **new working version on top of a released revision** is created through the API (UI uses a change order). The module therefore
     only *plans* it (`SYNC_WORKING / NEW_VERSION_FROM_RELEASED`, `unproven`), never performs it.
  4. Whether historical revisions can be created without a real transition chain. **Assumed no.** `MIRROR_RELEASE_AND_WORKING` is therefore
     blocked: `MIRROR_RELEASE_AND_WORKING` is not implemented at all (`MIRROR_NOT_IMPLEMENTED`); no flag enables it.
  5. Whether `edit_items` is the right permission for a release (configurable: `requiredPermissions`).
  6. v1 vs. v3 behaviour for the same release; there is no v3 release call in the codebase.
- **Hard limit:** FM cannot be asked per item for allowed transitions here; the planner filters the workspace list by `fromState.title ==`
  the working version's lifecycle title and **blocks** on 0 or >1 matches (`TRANSITION_NOT_FOUND`/`TRANSITION_AMBIGUOUS`, resolve with `policy.releaseTransition`).

## 3. Design (implemented)

- **Policy** (`policy.js`): ordered `sequence` (default `0 -> A -> B -> C`), `allowSkip`, `releaseTransition`; most specific wins:
  `tenants[tenant].workspaces[ws]` > `tenants[tenant]` > `default`. Configure in `environment.js` → `exports.revision = { policies: {...} }`.
  Order is the sequence, never alphabetic (so `0 < A`). Rules: unknown label → `INVALID_REVISION`; below highest released → `DOWNGRADE`;
  more than one step ahead → `SKIP`; first release must be `sequence[0]` → `FIRST_REVISION`; existing label outside the sequence → `UNKNOWN_EXISTING_REVISION`;
  already released → NOOP.
- **Modes** (`planner.js`): `WORKING_ONLY` (no release; working sync is delegated to the sync writer), `RELEASE_TO_TARGET`
  (explicit FM label), `MIRROR_RELEASE_AND_WORKING` (blocked until proven).
- **Vault vs. FM revisions:** `source` (free flat object, e.g. `{system:'VAULT', vaultRevision:'3'}`) is only recorded; the FM label is always an explicit
  `targetRevision`. A Vault→FM label mapping is a caller decision, never inferred.
- **API** (`routes/revision.js`, session auth like `/plm`): `POST /revision/preview` (read-only dry run), `POST /revision/execute` (only write),
  `GET /revision/config`, `GET /revision/journal`. Exact body allowlist, numeric ids, link must match `/api/v3/workspaces/{ws}/items/{id}`.
  Same envelope as `sendResponse` so the `/data` batch loop works. `GET /plm/lifecycle-transition` is retired (405).
- **Execute safeguards (in this order):** CSRF guard (JSON + `X-Requested-With` + same-origin `Origin`, else 403); `confirm:"RELEASE_REVISION"`;
  **authorization = the identity FM reports for the session token (`/users/@me`) must be in `releaseApprovers`** (empty = nobody, 403); `approvedBy` is only a journaled note;
  **deployment checks**: instance count declared as 1 (`INSTANCES_NOT_DECLARED`, `MULTI_INSTANCE_UNSUPPORTED`), no cluster worker (`MULTI_PROCESS_DETECTED`), durable readable state file with an exclusive instance lock (`STATE_STORE_REQUIRED/FAILED`);
  plan BLOCK / NOOP are reported without proof (a NOOP can also confirm an earlier unproven release, `EARLIER_RELEASE_VERIFIED`); only `RELEASE_TO_TARGET` is executable (`MIRROR_NOT_IMPLEMENTED`, `MODE_NOT_EXECUTABLE`);
  **preview proof**: `previewToken` + `planId` mandatory, HMAC-signed, 10 minutes, single use, bound to tenant, user, item, mode, target revision and planId;
  the `planId` covers the released revisions, the working version and **the working content (item fields and BOM) and the Vault data checked with it** (`STATE_CHANGED`);
  `policy.releaseTransition` must be set (`POLICY_NOT_EXPLICIT`); gate `REVISION_RELEASE_WRITES=true` (default OFF);
  an unproven earlier write blocks (`UNVERIFIED_PENDING`) unless `ackUnverified:true` comes with a proof issued after the incident;
  per-item lock with TTL and renewal (capped by `lockMaxHoldMs`), re-read of versions **and working content** inside the lock;
  **durable proof consumption and write-ahead intent**, then one PUT; every FM call has a timeout;
  readback: the new label must exist and every previously released version must be present with the same link. **Any failure after an accepted PUT** (readback error/timeout/500, mismatch, lost lock) and any ambiguous PUT failure
  (network, timeout, 5xx) is `WRITE_UNVERIFIED`/unverified and blocks the item, also across restarts; a definitive 4xx does not.
  Everything is journaled (`actor`, `claimedApprover`, `source`, target, old/new status, revision, transition, plan id, content fingerprint, result; no headers/tokens).
  The release PUT uses the session user's own token, so FM enforces its own permissions on top. The tenant is fixed by the deployment, never taken from the request.
- **Preview** (`POST /revision/preview`) is read-only and returns the concrete plan: released revisions, working lifecycle state, target label, transition (name, id, from/to) and, if the session user may release,
  `previewToken`/`previewExpiresAt`/`canExecute`. `WORKING_ONLY` and blocked plans get `canExecute:false` and a reason.
- **Journal** (`GET /revision/journal`): `auditReaders` see all entries, `releaseApprovers` only their own, everybody else 403; filters `wsId`, `dmsId`, `result`.
- **Limits of the lock:** in-process only (module-level in `shared.js`, shared by all requests; the same goes for proofs and the unverified list) (single server instance). Multi-instance needs a shared lock; the in-lock re-read still prevents double writes in most races.
- **UI** (`/data`, "Release Revision"): two steps. (1) "Test Run Only" ON: read-only preview per item (revisions, target, transition) and server proofs kept in the page. (2) "Test Run Only" OFF + number of previewed items as confirmation: only items with a valid proof are released. `WORKING_ONLY` is labelled "NO synchronization, NO write"; `MIRROR_RELEASE_AND_WORKING` is disabled.

## 4. Vault Connector: reference / purchased parts (concept, `referenceSync.js`)

Evidence (static analysis of `Connectivity.Connector.Agent.dll` & friends, not executed): the connector syncs **Vault Items**; `ItemSyncWorker` walks the Item BOM
(`TraverseBomNode`); BOM is fetched through the Vault REST BOM call whose client exposes `unassignedComponents`, `excludedBOMLinks`, `oneLevel`, `bomType` — which options the
connector sets is **unresolved** (needs request capture). Reference parts missing from the Item BOM are therefore never seen. Identity fields on FM items:
`PDM_VAULT_NAME`, `PDM_SOURCE_TYPE`, `PDM_SOURCE_ID`, `PDM_MASTER_ID` (+ `PDM_ITEM_VERSION`); the connector skips/flags items on mismatch.

Supplement (plan only, no Autodesk DLL touched, nothing written): for design references with structure `Purchased`/`Reference` that are **not** in the connector's BOM:
identity key `vaultName|sourceType|masterId`; per part exactly one action - `CREATE`, `LINK_EXISTING` (identity match), `REVIEW_DUPLICATE_CANDIDATE` (same part number, other/no identity → no automatic create);
duplicates inside one run collapse to one item with several parent links; parts covered by the connector are skipped. `sourceType`/`sourceId` values must be copied from a connector-created item
in the test tenant before any write (**UNPROVEN**), so a later connector run recognises the item instead of duplicating it. Revision control and reference selection are independent.

## 5. Live-test prerequisites

1. Isolated test tenant (never production) with a revision-controlled workspace and a lifecycle with the customer sequence; test user + `ADMIN`-free session.
2. Written approval for the first release test; set `REVISION_RELEASE_WRITES=true` and `REVISION_RELEASE_APPROVERS=<test user e-mail>` only there, with a `exports.revision.policies` block (incl. `releaseTransition`) for that tenant/workspace.
3. Confirm `requiredPermissions` against that user's real permission list (`/plm/permissions`).
4. Run the UNPROVEN checks 1-6 in section 2 with captured request/response pairs; record results here; only mirror stays unimplemented.
5. For the connector supplement: capture one connector-created item (PDM_* values) and the connector's BOM REST request (IIS log or `VaultConnectorLog-*.txt`).
6. Decide who performs the working-version sync (connector vs. own writer): this module deliberately does not.
