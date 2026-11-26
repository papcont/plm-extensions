// Briefing der leeren Startseite (Design-Review 26.11.2026): was hat sich seit dem letzten Besuch getan?
// Nur lesend, mit dem Token der Person. Fakten ohne KI; die Zusammenfassung macht Harmonia nur auf Knopfdruck.

const tools = require('./ai/agent/tools');

const MAX_WATCHED = 20;   // Lesezeichen + zuletzt angesehen, deren Audit gelesen wird
const MAX_URGENT  = 5;
const MAX_RECENT  = 12;
const PARALLEL    = 5;

const ref = (entry) => ({ title : tools.text(entry?.item?.title || entry?.title), link : entry?.item?.link || entry?.link || '', workspace : tools.text(entry?.workspace?.title) });

// höchstens n Aufrufe gleichzeitig; Fehler einzelner Items fallen weg statt alles abzubrechen
async function mapLimited(list, n, fn) {
    const out = new Array(list.length);
    let next = 0;
    await Promise.all(Array.from({ length : Math.min(n, list.length) }, async () => {
        while(next < list.length) { const i = next++; try { out[i] = await fn(list[i]); } catch(e) { out[i] = null; } }
    }));
    return out;
}

async function briefing(ctx, sinceIso) {

    const since = Number.isFinite(Date.parse(sinceIso)) ? Date.parse(sinceIso) : Date.now() - 7 * 86400000;
    const fm    = (path) => tools._fm(ctx, path);
    const soft  = (p) => p.then(v => v, () => null);

    const [mow, bookmarks, recent] = await Promise.all([
        soft(fm('/api/v3/users/@me/outstanding-work')),
        soft(fm('/api/v3/users/@me/bookmarks')),
        soft(fm('/api/v3/users/@me/recently-viewed'))
    ]);

    // Aufgaben: neu seit dem letzten Besuch. Dringend = eskaliert, dann Meilenstein kritisch/Warnung nach Fälligkeit,
    // dann die neuesten (am längsten liegende sind meist vergessen, nicht dringend; Befund im Live-Test 26.11.2026)
    const RANK  = { CRITICAL : 2, WARNING : 1 };
    const work  = tools.listOf(mow, 'outstandingWork').map(w => ({ ...ref(w), state : tools.text(w.workflowStateName), seit : w.workflowStateSetDate || null, eskaliert : w.escalated === true,
                                                                   faellig : w.milestoneDate || null, meilenstein : w.milestoneStatus || null }));
    const time  = (v, fallback) => Number.isFinite(Date.parse(v)) ? Date.parse(v) : fallback;
    const urgent = [...work].sort((a, b) => (b.eskaliert - a.eskaliert) || ((RANK[b.meilenstein] || 0) - (RANK[a.meilenstein] || 0))
        || (time(a.faellig, Infinity) - time(b.faellig, Infinity)) || (time(b.seit, 0) - time(a.seit, 0))).slice(0, MAX_URGENT);
    const newTasks = work.filter(w => w.seit && Date.parse(w.seit) > since);

    // Beobachtete Items: Lesezeichen und zuletzt angesehen (ohne gelöschte), Änderungen anderer Personen seit dem letzten Besuch
    const recents = tools.listOf(recent, 'recentlyViewedItems').filter(r => r.item && !r.item.deleted).map(ref);
    const marked  = tools.listOf(bookmarks, 'bookmarks').filter(b => b.item && !b.item.deleted).map(ref);
    const watched = [];
    for(const it of marked.concat(recents)) if(it.link && !watched.some(w => w.link === it.link) && watched.length < MAX_WATCHED) watched.push(it);
    const audits  = await mapLimited(watched, PARALLEL, it => fm(it.link + '/audit'));
    const me      = String(ctx.userId || '').split('/').pop();
    const changed = watched.map((it, i) => ({ it, a : audits[i] }))
        .filter(({ a }) => a && a.lastModifiedOn && Date.parse(a.lastModifiedOn) > since && String(a.lastModifiedBy?.userId || a.lastModifiedBy?.id || '') !== me)
        .map(({ it, a }) => ({ ...it, von : tools.text(a.lastModifiedBy?.displayName), am : a.lastModifiedOn }))
        .sort((x, y) => Date.parse(y.am) - Date.parse(x.am));

    return {
        seit      : new Date(since).toISOString(),
        aufgaben  : { gesamt : work.length, neu : newTasks.length, neueListe : newTasks.slice(0, MAX_URGENT), dringend : urgent, vollstaendig : mow ? work.length === Number(mow.count ?? work.length) : false, wirdAktualisiert : mow?.recalculating === true },
        geaendert : changed,
        beobachtet: watched.length,
        zuletzt   : recents.slice(0, MAX_RECENT),
        nichtLesbar : [!mow && 'Aufgaben', !bookmarks && 'Lesezeichen', !recent && 'Zuletzt angesehen'].filter(Boolean)
    };

}

module.exports = { briefing, _internal : { mapLimited } };
