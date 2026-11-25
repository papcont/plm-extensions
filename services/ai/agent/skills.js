// Harmonia-Arbeitsbereich: Prompt, Skills und Wissen je Mandant aus harmonia/ (docs/platform/PLAN-harmonia-agentic.md §4).
// Wird beim Serverstart geladen und geprüft; ein fehlerhafter Skill bricht den Start ab.

const fs   = require('fs');
const path = require('path');

const ROOT          = path.resolve(__dirname, '..', '..', '..', 'harmonia');
const TENANT        = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SKILL_NAME    = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MAX_KNOWLEDGE = 30000;

let loaded = null;   // { prompt, skills : Map(name -> skill), knowledge, tenant }

// Pfad innerhalb von harmonia/ erzwingen (HARM-018)
function inside(...parts) {
    const full = path.resolve(ROOT, ...parts);
    if(full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error('Pfad außerhalb von harmonia/: ' + parts.join('/'));
    return full;
}

function checkTenant(tenant, known) {
    const name = String(tenant || '').toLowerCase();
    if(!TENANT.test(name)) throw new Error('Ungültiger Mandantenname: ' + JSON.stringify(tenant));
    if(known && !known.includes(name)) throw new Error('Unbekannter Mandant: ' + name);
    return name;
}

// Kopf zwischen --- ... --- : name, beschreibung, werkzeuge [a, b], module [a]
function parse(text, file) {
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
    if(!m) throw new Error(file + ': Kopf (--- ... ---) fehlt');
    const head = {};
    for(const line of m[1].split(/\r?\n/)) {
        if(!line.trim()) continue;
        const kv = /^([a-z]+):\s*(.*)$/.exec(line.trim());
        if(!kv) throw new Error(file + ': Kopfzeile nicht lesbar: ' + line);
        const value = kv[2].trim();
        head[kv[1]] = /^\[.*\]$/.test(value) ? value.slice(1, -1).split(',').map(s => s.trim()).filter(Boolean) : value;
    }
    return { head, body : m[2].trim() };
}

function readSkills(dir, knownTools, knownModules) {
    const out = new Map();
    if(!fs.existsSync(dir)) return out;
    for(const file of fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort()) {
        const { head, body } = parse(fs.readFileSync(path.join(dir, file), 'utf8'), file);
        for(const key of ['name', 'beschreibung', 'werkzeuge', 'module']) if(!head[key] || (Array.isArray(head[key]) && !head[key].length)) throw new Error(file + ': Pflichtfeld "' + key + '" fehlt');
        if(!SKILL_NAME.test(head.name) || head.name + '.md' !== file) throw new Error(file + ': name muss dem Dateinamen entsprechen');
        if(!Array.isArray(head.werkzeuge) || !Array.isArray(head.module)) throw new Error(file + ': werkzeuge und module müssen Listen sein');
        const unknownTools = head.werkzeuge.filter(t => !knownTools.includes(t));
        if(unknownTools.length) throw new Error(file + ': unbekannte Werkzeuge ' + unknownTools.join(', '));
        const unknownModules = head.module.filter(mod => !knownModules.includes(mod));
        if(unknownModules.length) throw new Error(file + ': unbekannte Module ' + unknownModules.join(', '));
        out.set(head.name, { name : head.name, beschreibung : head.beschreibung, werkzeuge : head.werkzeuge, module : head.module, body });
    }
    return out;
}

// Beim Start: alles laden und prüfen; Fehler werfen (app.js bricht dann den Start ab)
function init({ tenant, knownTenants, knownTools, knownModules }) {
    const name   = checkTenant(tenant, knownTenants);
    const prompt = fs.readFileSync(inside('prompt.md'), 'utf8').trim();
    const skills = readSkills(inside('skills'), knownTools, knownModules);
    const own    = readSkills(inside('skills', name), knownTools, knownModules);   // Mandanten-Skills überschreiben gleichnamige
    for(const [key, skill] of own) skills.set(key, skill);

    const read = (file) => { const full = inside('wissen', file); return fs.existsSync(full) ? fs.readFileSync(full, 'utf8').trim() : ''; };
    const hand = read(name + '.md').slice(0, MAX_KNOWLEDGE);
    let generated = read(name + '.generated.md');
    const budget = Math.max(0, MAX_KNOWLEDGE - hand.length - 2);
    if(generated.length > budget) {
        console.log(' WARNUNG Harmonia: erzeugtes Wissen für ' + name + ' hat ' + generated.length + ' Zeichen, gekürzt auf ' + budget);
        generated = generated.slice(0, budget) + '\n[gekürzt]';
    }
    const knowledge = [generated, hand].filter(Boolean).join('\n\n');
    loaded = { prompt, skills, knowledge, tenant : name };
    return { skills : skills.size, knowledge : knowledge.length };
}

function ready() { if(!loaded) throw new Error('Harmonia-Arbeitsbereich nicht geladen'); return loaded; }

// Skills, deren Module gebucht und deren Werkzeuge alle freigegeben sind
function available(isModuleEnabled, allowedToolNames) {
    return [...ready().skills.values()].filter(s =>
        s.module.every(mod => mod === 'core' || !isModuleEnabled || isModuleEnabled(mod)) &&
        s.werkzeuge.every(t => allowedToolNames.includes(t)));
}

// System-Block: Prompt + Skill-Liste (nur Name und Beschreibung) + Wissen; ein Block, damit er gecacht wird
function systemText(isModuleEnabled, allowedToolNames) {
    const { prompt, knowledge } = ready();
    const list = available(isModuleEnabled, allowedToolNames).map(s => '- ' + s.name + ': ' + s.beschreibung).join('\n');
    return prompt + '\n\nVerfügbare Skills (Volltext mit skill_laden):\n' + (list || '- keine') +
        (knowledge ? '\n\nWissen zu diesem Mandanten:\n' + knowledge : '');
}

// Werkzeug skill_laden
function loadSkill(name, isModuleEnabled, allowedToolNames) {
    const skill = available(isModuleEnabled, allowedToolNames).find(s => s.name === name);
    if(!skill) return null;
    return { name : skill.name, werkzeuge : skill.werkzeuge, anleitung : skill.body };
}

module.exports = { init, available, systemText, loadSkill, checkTenant, inside, _parse : parse, ROOT };
