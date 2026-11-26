// Normalizes the /api/v3/workspaces/{ws}/items/{id}/versions response (as consumed by contents/item.js insertRevisions):
//   versions[]: { item:{link,title}, version (null = working version), status, lifecycle:{title}, effectivity:{startDate} }
// The Fusion Manage side only. Vault revisions never enter this model (see planner: source vs target).

function normalizeVersions(data) {
    const list = (data && data.versions) || [];
    const all = list.map(v => ({
        link: v.item && v.item.link, title: v.item && v.item.title,
        label: v.version == null ? null : String(v.version),
        status: v.status == null ? null : String(v.status),
        lifecycle: (v.lifecycle && v.lifecycle.title) || null,
        effective: (v.effectivity && v.effectivity.startDate) || null,
    }));
    const working = all.filter(v => v.label === null);
    const released = all.filter(v => v.label !== null);
    return { all, working: working[0] || null, workingCount: working.length, released, releasedLabels: released.map(v => v.label) };
}

// Stable snapshot of the released side; used to prove "no released revision was touched" after a write.
function releasedFingerprint(norm) {
    return JSON.stringify(norm.released.map(v => [v.label, v.link, v.status, v.lifecycle]).sort());
}

module.exports = { normalizeVersions, releasedFingerprint };
