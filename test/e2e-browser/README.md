# Browser E2E harness for /data "Release Revision"

Localhost only. Real: views/admin/data.pug, routes/landing.js, routes/revision.js, services/revision/*.
Mocked: Fusion Manage (test/revision/fakeFm.js) and the /plm/* and /services/* endpoints the page loads.

1. `npm ci` (once)
2. `PORT=3917 node test/e2e-browser/server.js`  (without PORT a free port is used; the URL is printed)
3. Open `http://127.0.0.1:3917/data` in a browser with a viewport of about 1700x1100.
4. Select the action "Release Revision", target revision `0`.
5. Test controls: `GET /__test/state`, `POST /__test/touch?id=4031` (edits item 403 working content),
   `POST /__test/reset` (rebuild items and state).

Items (descriptor, dmsId): TEST-0001 401 and TEST-0002 402 releasable, TEST-0003 403 (touch between preview and execute),
TEST-0004 404 (readback fails once after the PUT), TEST-0005 405 already released `0`.
