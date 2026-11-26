const test      = require('node:test');
const assert    = require('node:assert');
const fs        = require('fs');
const path      = require('path');
const dataStore = require('../../lib/data-store');
const layout    = require('../../services/home-layout');
const homeTeam  = require('../../services/home-team');
const tools     = require('../../services/ai/agent/tools');

const CFG = { workspaceId : 88, accountField : 'USER_ACCOUNT', teamField : 'TEAM', leaderField : 'TEAM_LEADER', groups : ['Quality', 'Engineering'] };

function fakeFm(me, person) {
    return async function(ctx, p) {
        if(p === '/api/v3/users/@me') return me;
        if(p.startsWith('/api/v3/search-results')) return { items : person ? [{ __self__ : '/api/v3/workspaces/88/items/1' }] : [] };
        return { sections : [{ link : '/s/1', fields : [
            { __self__ : '/x/fields/TEAM', title : 'Team', value : { link : '/api/v3/workspaces/89/items/9779', title : 'Software Engineering' } },
            { __self__ : '/x/fields/TEAM_LEADER', title : 'Team Leader', value : { title : person.leader } } ] }] };
    };
}

test('Team: People-Datensatz vor Gruppen, Teamleitung und Admins dürfen pflegen', async function(t) {
    const original = tools._fm;
    t.after(function() { tools._fm = original; });
    const me = { firstName : 'Anna', lastName : 'Beispiel', groups : [{ link : '/api/v3/groups/133', shortName : 'Engineering' }, { link : '/api/v3/groups/141', shortName : 'Quality' }] };

    homeTeam._cache.clear();
    tools._fm = fakeFm(me, { leader : 'Beispiel, Anna' });
    assert.deepStrictEqual(await homeTeam.resolveTeam({ userId : 'u1' }, CFG), { key : 'team-9779', name : 'Software Engineering', source : 'people', canEdit : true });

    homeTeam._cache.clear();
    tools._fm = fakeFm(me, { leader : 'Andere, Person' });
    assert.strictEqual((await homeTeam.resolveTeam({ userId : 'u2' }, CFG)).canEdit, false, 'kein Teamleiter, kein Admin');

    homeTeam._cache.clear();
    tools._fm = fakeFm(me, null);
    assert.deepStrictEqual(await homeTeam.resolveTeam({ userId : 'u3' }, CFG), { key : 'group-141', name : 'Quality', source : 'group', canEdit : false }, 'erste Gruppe laut Liste, nicht laut Nutzer');

    homeTeam._cache.clear();
    tools._fm = fakeFm(Object.assign({}, me, { groups : me.groups.concat([{ link : '/api/v3/groups/108', shortName : 'Administration [SYSTEM]' }]) }), null);
    assert.strictEqual((await homeTeam.resolveTeam({ userId : 'u4' }, CFG)).canEdit, true, 'Admin darf');
});

test('Team-Vorlage: Reihenfolge eigenes -> Team -> Mandant, nur gültige Team-Schlüssel', function(t) {
    const before = dataStore.getTenant();
    dataStore.setTenant('test-home-team');
    t.after(function() { fs.rmSync(path.join(dataStore.ROOT, 'test-home-team'), { recursive : true, force : true }); dataStore.setTenant(before); });

    assert.strictEqual(layout.load('anna', [{ id : 'apps' }], 'team-9779').source, 'tenant', 'ohne Vorlage');
    layout.saveTeam('team-9779', [{ id : 'recent' }, { id : 'apps' }], 'u1');
    assert.deepStrictEqual(layout.load('anna', [{ id : 'apps' }], 'team-9779'), { blocks : [{ id : 'recent', size : 'L' }, { id : 'apps', size : 'L' }], source : 'team' });
    layout.save('anna', [{ id : 'urgent', size : 'M' }]);
    assert.strictEqual(layout.load('anna', null, 'team-9779').source, 'user', 'eigenes Layout gewinnt');
    assert.strictEqual(layout.reset('anna', null, 'team-9779').source, 'team', 'Zurücksetzen führt zur Team-Vorlage');
    assert.throws(() => layout.saveTeam('../evil', [{ id : 'apps' }]), /Team ungültig/);
    layout.resetTeam('team-9779');
    assert.strictEqual(layout.load('ben', null, 'team-9779').source, 'standard');
});
