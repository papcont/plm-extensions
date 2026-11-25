// Agent-Zustand je Browser-Session, im Prozess (nicht in req.session, siehe claude/PLAN-home-agent.md §5).
// ponytail: ein Prozess, Neustart leert alles; für mehrere Prozesse gemeinsamer Store (z. B. Redis).

const MAX_STATES      = 200;
const MAX_IDLE_MS     = 2 * 60 * 60 * 1000;
const MAX_PROPOSALS   = 20;
const PROPOSAL_TTL_MS = 15 * 60 * 1000;

const states      = new Map();   // sessionID -> state
const ops         = new Map();   // sessionID -> Set laufender Vorgänge (HARM-019): { controller, done, generation }
const generations = new Map();   // sessionID -> { value, at }, steigt bei jedem Login
const daily       = { day : '', count : 0 };
let   running     = 0;

function generation(sessionID) {
    return generations.get(sessionID)?.value || 0;
}

// Login: Zustand verwerfen und Generation erhöhen, damit laufende Chats nichts mehr übernehmen
function clear(sessionID) {
    states.delete(sessionID);
    generations.set(sessionID, { value : generation(sessionID) + 1, at : Date.now() });
}

// Vorgang registrieren: Abbruch und Abschluss sind von außen erreichbar (Anmeldung, Reset)
function startOp(sessionID) {
    let resolve;
    const op = { controller : new AbortController(), done : new Promise(r => { resolve = r; }), generation : generation(sessionID) };
    if(!ops.has(sessionID)) ops.set(sessionID, new Set());
    ops.get(sessionID).add(op);
    op.finish = function() {
        const set = ops.get(sessionID);
        if(set) { set.delete(op); if(!set.size) ops.delete(sessionID); }
        resolve();
    };
    return op;
}

// Alle Vorgänge der Sitzung abbrechen und auf ihren Abschluss warten; false, wenn sie nach timeoutMs noch laufen
function abortAll(sessionID, timeoutMs) {
    const set = ops.get(sessionID);
    if(!set || !set.size) return Promise.resolve(true);
    const list = [...set];
    for(const op of list) op.controller.abort();
    const all = Promise.all(list.map(op => op.done)).then(() => true);
    return Promise.race([all, new Promise(r => setTimeout(() => r(false), timeoutMs).unref())]);
}

function pending(sessionID) {
    const set = ops.get(sessionID);
    return set ? Promise.all([...set].map(op => op.done)) : Promise.resolve();
}

function isActive(state) {
    if(state.busy) return true;
    for(let p of state.proposals.values()) if(p.status === 'applying') return true;
    return false;
}

// Liefert den Zustand oder null, wenn alle 200 Plätze aktiv sind
function get(sessionID, create) {

    let state = states.get(sessionID);

    if(!state && create) {

        if(states.size >= MAX_STATES) {
            let oldest = null;
            for(let [key, s] of states) {
                if(isActive(s)) continue;
                if(!oldest || s.lastUsed < oldest[1].lastUsed) oldest = [key, s];
            }
            if(!oldest) return null;
            states.delete(oldest[0]);
        }

        state = { history : [], proposals : new Map(), busy : false, questions : [], userId : null, lastUsed : Date.now() };
        states.set(sessionID, state);

    }

    if(state) state.lastUsed = Date.now();

    return state || null;

}

function addProposal(state, proposal) {
    sweepProposals(state);
    if(state.proposals.size >= MAX_PROPOSALS) {
        let oldest = [...state.proposals.values()].filter(p => p.status !== 'applying').sort((a, b) => a.created - b.created)[0];
        if(oldest) state.proposals.delete(oldest.id);
    }
    proposal.created = Date.now();
    proposal.expires = proposal.created + PROPOSAL_TTL_MS;
    proposal.status  = 'pending';
    state.proposals.set(proposal.id, proposal);
}

function sweepProposals(state) {
    let now = Date.now();
    for(let [id, p] of state.proposals) {
        if(p.status !== 'applying' && p.expires < now) state.proposals.delete(id);
    }
}

// Globale Grenzen: gleichzeitige Läufe und Fragen je UTC-Tag (synchron geprüft und gesetzt)
function acquireSlot(maxConcurrent, maxPerDay) {
    let today = new Date().toISOString().slice(0, 10);
    if(daily.day !== today) { daily.day = today; daily.count = 0; }
    if(running >= maxConcurrent) return 'busy';
    if(daily.count >= maxPerDay) return 'daily';
    running++;
    daily.count++;
    return 'ok';
}

function releaseSlot() {
    if(running > 0) running--;
}

function sweep() {
    let now = Date.now();
    for(let [key, s] of states) {
        if(!isActive(s) && (now - s.lastUsed) > MAX_IDLE_MS) states.delete(key);
        else sweepProposals(s);
    }
    // Generationen ohne Zustand nach 2 h entfernen (weit über der Laufzeit eines Chats von max. 120 s)
    for(let [key, g] of generations) if(!states.has(key) && (now - g.at) > MAX_IDLE_MS) generations.delete(key);
}

setInterval(sweep, 10 * 60 * 1000).unref();

module.exports = { clear, get, generation, startOp, abortAll, pending, _ops : ops, addProposal, acquireSlot, releaseSlot, sweep, _states : states, _generations : generations, MAX_STATES };
