# Release Revision: browser E2E (mocked API)

Run on 2026-10-20 with Playwright MCP (via `browser_run_code_unsafe`; the plain navigate tool failed with EPERM creating `.playwright-mcp` in its cwd), Chromium 155.0.8059.80, viewport 1700x1100.
Harness: `test/e2e-browser/server.js` (see README there). Real revision routes/services, in-memory FM mock, canned /plm/* endpoints. No real tenant.

## Steps

| # | Step | Expectation | Observed | Result |
|---|------|-------------|----------|--------|
| 1 | Open /data, pick Release Revision | Check-only mode present, Mirror disabled and NOT AVAILABLE, no Preview-only select, Confirm count input | Options: Release to target, "Check only - NO synchronization, NO write", Mirror (disabled, "- NOT AVAILABLE"); no "Preview only" text; `#input-revision-confirm` present | PASS |
| 2 | Start, Test Run off, no preview | "No valid preview", puts 0 | "Cannot start: No valid preview. ..." ; puts 0 | PASS |
| 3 | Test Run on, Release to target, 0 | Per item PREVIEW lines + proof validity, puts 0 | 4 x `PREVIEW TEST-000x [READY]: released revisions [], ... release 0 with transition "Release" (#10: Working > Released)` + "Preview proof valid until ..."; TEST-0005 `[NOOP_OR_DELEGATED]` "Cannot be released: PLAN_NOOP_OR_DELEGATED"; puts 0 | PASS |
| 4a | Wrong confirm (3, and empty) | "Enter N as confirmation" | "Cannot start: Enter 4 as confirmation, ..." (N=4, 405 has no proof) | PASS |
| 4b | Mirror | Cannot start | Disabled option cannot be selected in the UI (selectOption timed out). With the disabled flag removed by script: "Cannot start: Mirror release and working is not implemented" | PASS |
| 4c | Check only outside test run | Refuse | "Cannot start: This mode only checks the state and never synchronizes or writes. Use Test Run Only" | PASS |
| 5 | touch 403, confirm 4, execute | 401/402 RELEASED + readback 0; 403 STATE_CHANGED error; 404 WRITE_UNVERIFIED/READBACK_FAILED error; summary lists failures; page not hung | As expected. 401/402 `[RELEASED]` + "Readback released revisions: 0"; 403 `[BLOCK] ... STATE_CHANGED`; 404 `[WRITE_UNVERIFIED] ... READBACK_FAILED`; LIST OF FAILED ITEMS: TEST-0003, TEST-0004; start/stop buttons and overlay reset. State: puts 3 (401, 402, 404), released: 401 [0], 402 [0], 403 [], 404 [0], 405 [0] | PASS (see D1) |
| 6a | Start again without new test run | Items skipped, puts unchanged | Not skipped per item: `validateInputs` refuses up front with "Cannot start: No valid preview ..."; puts stays 3 | PASS (differs from wording, see D2) |
| 6b | Test Run again | Record | 401, 402, 404, 405 `[NOOP_OR_DELEGATED]` (released [0]); 403 `[READY]` (new proof); puts 3, nothing written twice | PASS (see D3) |
| 7 | /revision/journal, /unverified | Entries visible to approver, no tokens | journal scope ALL, entries PREVIEW_ISSUED, RELEASED, BLOCK/STATE_CHANGED, WRITE_UNVERIFIED/READBACK_FAILED; unverified lists `1:404` READBACK_FAILED. Regex for Bearer/Authorization/token/secret: no match. Entries contain actor e-mail, planId, jti, contentFingerprint | PASS |
| 8 | Console / network | List our errors | See below | PASS |

## Screenshots
- docs/e2e/01-action-panel.png
- docs/e2e/02-preview-log.png
- docs/e2e/03-confirmation-error.png
- docs/e2e/04-execute-result.png
- docs/e2e/05-rerun-unverified-preview.png

## Console and network
- Browser console errors came only from (a) `/plm/me` 404 before I added it to the harness (harness gap, not our code), (b) the expected 409 (STATE_CHANGED) and 502 (READBACK_FAILED) from `/revision/execute`, which the page handles.
- No page errors observed for our code. The page loads `developer.api.autodesk.com` viewer CSS/JS from layout.pug (pre-existing, real internet request, returned 200).
- Limitation: my `requestfailed` and `pageerror` listeners were not retained between tool calls, so only console messages and the network list were reviewed.

## Re-run after fixes (steps 5 and 6, harness restarted, current files)
- D1 FIXED. Execute run: Total 5, Processed 5, Successful 2 (401, 402), Failed 3; LIST OF FAILED ITEMS: TEST-0003 (STATE_CHANGED), TEST-0004 (READBACK_FAILED), TEST-0005 (skipped, no valid preview). puts 3, released labels as in the first run.
- A second start without a new preview is still refused up front ("Cannot start: No valid preview"), so no summary appears there; skipped items in the summary were observed in the execute run above (405).
- D3 FIXED. New Test Run: `PREVIEW TEST-0004 [NOOP_OR_DELEGATED]: released revisions [0], working state "-" | UNVERIFIED earlier release: READBACK_FAILED`. 401, 402, 405 NOOP_OR_DELEGATED, 403 READY. puts stays 3. Screenshot: docs/e2e/05-rerun-unverified-preview.png.

## Discrepancies (original findings; D1 and D3 are fixed, see re-run)
- D1 (FIXED) `public/javascripts/admin/data.js` ~1535 and ~1775: an item skipped with "Skipped TEST-0005: no valid preview" is logged as an error but not added to `run.errors`, so the summary counts it as "Successful items" (observed: Total 5, Success 3 = 401, 402 and the skipped 405; Failed 2). Expected: not counted as success or listed as skipped.
- D2 Step 6a: a second start without a preview is refused before processing (`validateInputs`, data.js:1084), not skipped per item. Safe, just different from the brief.
- D3 (FIXED) Step 6b: item 404 (still in `/revision/unverified`) shows `[NOOP_OR_DELEGATED] ... PLAN_NOOP_OR_DELEGATED` because the readback now shows revision 0; the preview log does not mention that the item is on the unverified list. Whether the preview should surface that is a design question, not verified here.
- D4 (OPEN, not investigated) At 1280x720 the "Release Revision" action title could not be clicked by Playwright because an element in `#options` intercepted pointer events. I used 1700x1100 and did not look into the cause.

## Not verified
- Real Fusion Manage behaviour, real auth/session, real permission endpoints (all mocked).
- Proof expiry in the browser (previewTtl 10 min, not waited).
- Concurrency beyond the page's own parallel requests; multi-instance behaviour.
- Layout correctness beyond screenshots at 1700x1100.
