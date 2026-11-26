// Helper process for hardening.test.js: runs a real release and is killed hard (no exit handlers, no cleanup)
// between the successful PUT and the readback. argv[2] = state file path.
const { BASE_CONFIG, createShared, createFileStore, createAdapter, createRevisionService, createJournal, createFakeFm, REQ, CONFIRM } = require('./helpers');

(async () => {
    const fm = createFakeFm({ failGet: (url, calls) => { if (/\/versions$/.test(url) && calls.puts.length === 1) process.kill(process.pid, 'SIGKILL'); return false; } });
    fm.setItem('100', [{ label: null }]);
    const shared = createShared({ store: createFileStore(process.argv[2]) });
    const svc = createRevisionService({ adapter: createAdapter({ tenantLink: 'x', headers: () => ({}), http: fm }), config: BASE_CONFIG(), journal: createJournal(), tenant: 't', shared });
    const p = await svc.preview(REQ());
    await svc.execute(Object.assign({ confirm: CONFIRM, planId: p.planId, previewToken: p.previewToken }, REQ()));
    console.log('SURVIVED');   // must never be reached
    process.exit(0);
})();
