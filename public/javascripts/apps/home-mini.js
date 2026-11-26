// Mini-Assistenz im Browser (docs/platform/PLAN-mini-assistenz.md, Stufe 1, Prototyp).
// Kleines Sprachmodell über WebGPU (WebLLM 0.2.89, Qwen2.5 1.5B, beide Apache-2.0). Läuft auf dem Rechner, Daten gehen
// nicht an einen Server. Geladen wird erst nach Klick auf "Modell laden": Bibliothek von jsdelivr, Modell von Hugging Face
// (ca. 840 MB, danach aus dem Browser-Cache). Stufe 1 kann zwei Dinge: Bedienhilfe zur geöffneten Erweiterung und
// Kommentar zu einem Workflow-Schritt. Kein Werkzeug, kein Schreiben, kein Klick in Fusion Manage.

// Modelle zum Vergleich (Stufe 2); Größe = Download, Speicher = Grafikspeicher laut WebLLM, Lizenz laut Model Card (26.11.2026 geprüft)
const HOME_MINI_MODELS = [
    { id : 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label : 'Qwen2.5 1.5B', size : '≈ 840 MB', vram : '≈ 1,6 GB', license : 'Apache-2.0' },
    { id : 'Phi-3.5-mini-instruct-q4f16_1-MLC', label : 'Phi-3.5 mini (3.8B)', size : '≈ 2,1 GB', vram : '≈ 3,7 GB', license : 'MIT' }
];
const HOME_MINI = {
    lib   : 'https://esm.run/@mlc-ai/web-llm@0.2.89',
    model : HOME_MINI_MODELS[0].id,
    size  : HOME_MINI_MODELS[0].size,
    maxScreen : 5000          // Kontextfenster 4.096 Tokens: Bildschirmauszug gekürzt
};
let homeMiniEngine = null, homeMiniLoading = false, homeMiniLoaded = null;

function homeMiniReady() { return !!homeMiniEngine; }

async function homeMiniWebGpu() {
    try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch(e) { return false; }
}

async function homeMiniLoad(status, bar) {
    if((homeMiniEngine && homeMiniLoaded === HOME_MINI.model) || homeMiniLoading) return;
    homeMiniLoading = true;
    try {
        if(!(await homeMiniWebGpu())) throw new Error(shellT('Dieser Browser oder Rechner bietet kein WebGPU.', 'This browser or computer offers no WebGPU.'));
        const progress = function(p) {
            status(String(p.text || '').slice(0, 160));
            if(bar && typeof p.progress === 'number') bar.val(Math.round(p.progress * 100));
        };
        if(homeMiniEngine) {   // anderes Modell gewählt: im selben Motor neu laden, das alte gibt den Grafikspeicher frei
            homeMiniEngine.setInitProgressCallback(progress);
            await homeMiniEngine.reload(HOME_MINI.model);
        } else {
            status(shellT('Bibliothek wird geladen …', 'Loading library …'));
            const webllm = await import(HOME_MINI.lib);
            homeMiniEngine = await webllm.CreateMLCEngine(HOME_MINI.model, { initProgressCallback : progress });
        }
        homeMiniLoaded = HOME_MINI.model;
        status(shellT('Bereit. Die Mini-Assistenz beantwortet jetzt Bedienfragen zur geöffneten Erweiterung und schlägt Kommentare vor.', 'Ready. The mini assistant now answers usage questions about the open extension and suggests comments.'));
        $('#hm-mini').text(shellT('Mini-Assistenz (lokal) ✓', 'Mini assistant (local) ✓'));
    } catch(error) {
        homeMiniEngine = null;
        status(shellT('Laden fehlgeschlagen: ', 'Loading failed: ') + (error && error.message ? error.message : error));
    } finally { homeMiniLoading = false; }
}

// Ein Modellaufruf mit Streaming; onText bekommt den bisherigen Text, Rückgabe: { text, tps }
async function homeMiniRun(system, user, onText) {
    const started = performance.now();
    const chunks = await homeMiniEngine.chat.completions.create({
        messages : [{ role : 'system', content : system }, { role : 'user', content : user }],
        stream : true, temperature : 0.2, max_tokens : 220, stream_options : { include_usage : true }
    });
    let text = '', tokens = 0;
    for await (const c of chunks) {
        const delta = c.choices && c.choices[0] && c.choices[0].delta && c.choices[0].delta.content;
        if(delta) { text += delta; if(onText) onText(text); }
        if(c.usage) tokens = c.usage.completion_tokens || tokens;
    }
    const secs = (performance.now() - started) / 1000;
    return { text : text.trim(), tps : tokens && secs ? Math.round(tokens / secs) : null };
}

// A1: Bedienhilfe. Übernimmt Fragen nur, wenn das Modell geladen und eine Erweiterung geöffnet ist.
function homeMiniTake(question) {
    if(!homeMiniEngine || $('#hm-embed').hasClass('hidden') || homeAgentBusy) return false;
    const snap = homeEmbedSnapshot();
    homeAgentBusy = true;
    $('#hm-send, #hm-input').prop('disabled', true);
    $('#hm-input').val('');
    homeAddMessage('user', question);
    const answer = $('<div class="hm-msg hm-msg-assistant hm-msg-mini"></div>').appendTo('#hm-log');
    const body = $('<div></div>').appendTo(answer).text('…');
    const p = homeMiniA1(snap, question), system = p.system, user = p.user, clean = p.clean;
    homeMiniRun(system, user, function(t) { body.text(t); homeScrollLog(); })
        .then(function(r) {
            body.remove();
            homeAppendText(answer, clean(r.text) || shellT('Keine Antwort.', 'No answer.'));
            $('<p class="hm-cite"></p>').text(shellT('Mini-Assistenz (lokal, ', 'Mini assistant (local, ') + homeMiniLoaded + (r.tps ? ', ' + r.tps + shellT(' Tokens/s', ' tokens/s') : '') + ')').appendTo(answer);
        })
        .catch(function(e) { body.text(shellT('Mini-Assistenz: Fehler – ', 'Mini assistant: error – ') + (e && e.message ? e.message : e)); })
        .finally(function() { homeAgentBusy = false; $('#hm-send, #hm-input').prop('disabled', false); $('#hm-input').trigger('focus'); homeScrollLog(); });
    return true;
}

// Prompt der Bedienhilfe. Kleine Modelle brauchen Hilfe (Messung 26.11.2026): nur passende Bedienelemente, ein Beispiel, kurze Antwort
function homeMiniA1(snap, question) {
    const lines = String(snap.text || '').split('\n');
    const words = (question.toLowerCase().match(/[a-zäöüß]{4,}/g) || []).map(function(w) { return w.slice(0, 5); });
    let hit = lines.filter(function(l) { return words.some(function(w) { return l.toLowerCase().indexOf(w) >= 0; }) || /^Knopf: (Neu|New|Anleg|Erstell|Create|Hinzu|Add)/i.test(l); });
    if(hit.length < 3) hit = lines.filter(function(l) { return /^(Knopf|Feld|Überschrift):/.test(l); }).slice(0, 25);
    const system = shellT(
        'Du erklärst die Bedienung einer Software in 1 bis 4 kurzen, nummerierten Schritten auf Deutsch. Nutze nur Knöpfe und Felder aus der Liste und schreib sie **fett**. Keine Schritte erfinden. Steht nichts Passendes in der Liste, sag: "Das sehe ich auf dem Bildschirm nicht."',
        'You explain how to use software in 1 to 4 short numbered steps in English. Use only buttons and fields from the list and write them in **bold**. Do not invent steps. If nothing fits, say: "I cannot see that on the screen."');
    const example = shellT('Beispiel:\nListe: Knopf: Neuer Bericht | Feld: Titel | Knopf: Speichern\nFrage: Wie erstelle ich einen Bericht?\nAntwort:\n1. Klicke **Neuer Bericht**.\n2. Trag den **Titel** ein.\n3. Klicke **Speichern**.\n\n',
                           'Example:\nList: Button: New report | Field: Title | Button: Save\nQuestion: How do I create a report?\nAnswer:\n1. Click **New report**.\n2. Enter the **Title**.\n3. Click **Save**.\n\n');
    const user = example + shellT('Liste: ', 'List: ') + hit.join(' | ').slice(0, HOME_MINI.maxScreen) + '\n' + shellT('Frage: ', 'Question: ') + question + '\n' + shellT('Antwort:', 'Answer:');
    // Nur echte Bedienelemente bleiben fett (anklickbar); Erfundenes wird normaler Text. Wiederholtes Beispiel wird abgeschnitten.
    const known = lines.map(function(l) { return l.replace(/^[^:]+:\s*/, '').trim().toLowerCase(); });
    const clean = function(t) {
        t = t.split(/\n\s*(Liste:|List:|Frage:|Question:|Beispiel:|Example:)/)[0].trim();
        return t.replace(/\*\*([^*]{1,80})\*\*/g, function(m, name) { return known.indexOf(name.trim().toLowerCase()) >= 0 ? m : name; });
    };
    return { system : system, user : user, clean : clean };
}

// A2: Kommentar zu einem Workflow-Schritt (wie /agent/suggest-comment, aber lokal)
function homeMiniComment(info) {
    const system = shellT(
        'Du formulierst einen kurzen, sachlichen Kommentar (1 bis 3 Sätze) für einen Workflow-Schritt in einer PLM-Anwendung. Nur den Kommentartext, ohne Anrede, ohne Anführungszeichen. ' +
        'Nichts erfinden: nur aus Item, Schritt, offenen Punkten und Entwurf. Ist ein Entwurf da, verbessere ihn. Schreib auf Deutsch.',
        'You write a short, factual comment (1 to 3 sentences) for a workflow step in a PLM application. Only the comment text. Invent nothing; use only item, step, open points and draft. If there is a draft, improve it. Write in English.');
    const user = 'Item: ' + info.item + '\nStatus: ' + info.status + '\n' + shellT('Schritt: ', 'Step: ') + info.name +
        (info.issues.length ? '\n' + shellT('Offene Punkte: ', 'Open points: ') + info.issues.join('; ') : '') + (info.draft ? '\n' + shellT('Entwurf: ', 'Draft: ') + info.draft : '');
    return homeMiniRun(system, user).then(function(r) { return r.text.replace(/^["„“]|["“”]$/g, '').trim(); });
}

// Einstellungen: Eintrag im Zahnrad-Menü und Bereich über dem Eingabefeld
$(function() {
    if(!$('#hm-gear-menu').length) return;
    $('<button type="button" id="hm-mini" role="menuitem"></button>').text(shellT('Mini-Assistenz (lokal)', 'Mini assistant (local)')).appendTo('#hm-gear-menu')
        .on('click', function() {
            $('#hm-key-panel, #hm-mem-panel').addClass('hidden');
            $('#hm-mini-panel').toggleClass('hidden');
        });
    const panel = $('<div id="hm-mini-panel" class="hidden" role="dialog"></div>').attr('aria-label', shellT('Mini-Assistenz', 'Mini assistant')).insertBefore('#hm-form');
    $('<h3></h3>').text(shellT('Mini-Assistenz im Browser (Test)', 'Mini assistant in the browser (test)')).appendTo(panel);
    $('<p class="hm-note"></p>').text(shellT(
        'Ein kleines Sprachmodell läuft auf deinem Rechner (Grafikkarte); Fragen und Bildschirmtext verlassen ihn nicht. Kann: Bedienhilfe zur geöffneten Erweiterung, Kommentar zu Workflow-Schritten. Kann nicht: Items lesen, Stücklisten, Dateien – dafür Harmonia.',
        'A small language model runs on your computer (graphics card); questions and screen text do not leave it. Can: usage help for the open extension, comments for workflow steps. Cannot: read items, BOMs, files – use Harmonia for that.')).appendTo(panel);
    // Modellwahl (Vergleich Stufe 2): Download, Grafikspeicher und Lizenz je Modell sichtbar
    const pick = $('<select id="hm-mini-model"></select>').attr('aria-label', shellT('Modell', 'Model')).appendTo(panel);
    for(const m of HOME_MINI_MODELS) $('<option></option>').attr('value', m.id).text(m.label + ' · ' + m.size + shellT(' Download · ', ' download · ') + m.vram + shellT(' Grafikspeicher · ', ' graphics memory · ') + m.license).appendTo(pick);
    $('<p class="hm-note"></p>').text(shellT('Einmaliger Download von Hugging Face und die WebLLM-Bibliothek von jsdelivr; danach aus dem Browser-Cache.', 'One-time download from Hugging Face and the WebLLM library from jsdelivr; afterwards from the browser cache.')).appendTo(panel);
    const bar = $('<progress max="100" value="0"></progress>').appendTo(panel);
    const status = $('<p id="hm-mini-status" class="hm-note" aria-live="polite"></p>').appendTo(panel);
    const row = $('<div class="hm-key-actions"></div>').appendTo(panel);
    const load = $('<button type="button" class="hm-go"></button>').text(shellT('Modell laden', 'Load model')).appendTo(row).on('click', function() {
        load.prop('disabled', true);
        HOME_MINI.model = pick.val();
        homeMiniLoad(function(t) { status.text(t); }, bar).finally(function() { load.prop('disabled', homeMiniLoaded === pick.val()); });
    });
    pick.on('change', function() { load.prop('disabled', homeMiniLoaded === pick.val()).text(homeMiniLoaded ? shellT('Modell wechseln', 'Switch model') : shellT('Modell laden', 'Load model')); });
    $('<span class="hm-grow"></span>').appendTo(row);
    $('<button type="button" class="hm-link"></button>').text(shellT('Schließen', 'Close')).appendTo(row).on('click', function() { panel.addClass('hidden'); });
    homeMiniWebGpu().then(function(ok) { if(!ok) status.text(shellT('Hinweis: Dieser Browser oder Rechner bietet kein WebGPU – die Mini-Assistenz läuft hier nicht.', 'Note: this browser or computer offers no WebGPU – the mini assistant cannot run here.')); });
});
