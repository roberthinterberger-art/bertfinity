// Bertfinity – Agenten verwalten: eingebaute ein-/ausblenden, eigene anlegen, bearbeiten, löschen.
// Nutzt aus work.js: el, showModal, closeModal, confirmBox, tasks, loadWork; aus renderer.js: loadAgents.
const COLOR_NAMES = { '': 'Standard', red: 'Rot', blue: 'Blau', green: 'Grün', yellow: 'Gelb', purple: 'Lila', orange: 'Orange', pink: 'Pink', cyan: 'Türkis',
  indigo: 'Indigo', lime: 'Hellgrün', brown: 'Braun', teal: 'Petrol', magenta: 'Magenta', navy: 'Marineblau', silver: 'Silber', graphite: 'Graphit' };
const MODEL_NAMES = { '': 'Wie Claude', sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku (schnell, günstig)' };
const TOOL_NAMES = {
  read: 'Nur lesen und recherchieren',
  write: 'Darf Dateien ändern und Befehle ausführen',
  all: 'Alle Werkzeuge (wie Claude)',
};
const TOOL_VALUES = {
  read: 'Read, Glob, Grep, WebSearch, WebFetch, Skill',
  write: 'Read, Write, Edit, Glob, Grep, Bash, WebSearch, WebFetch, Skill',
  all: '',
};
const RESTART_HINT = 'Änderungen gelten für Claude-Sitzungen, die danach starten. In einem laufenden Tab: /exit und claude neu starten.';

const tasksOf = (id) => tasks.filter((t) => t.agent === id);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

async function afterAgentChange() {
  await loadAgents();
  await loadWork();
}

async function openAgentManager() {
  const st = await bf.agents.list();
  const box = el('div', 'modal manage');
  box.append(el('h2', '', 'Agenten verwalten'));

  // Figuren-Stil: 3D-Knetfiguren oder die flachen Pixel-Figuren (gilt sofort, wird gemerkt).
  box.append(el('div', 'manage-section', 'Figuren'));
  const style = el('label', 'manage-row');
  const sw = el('input');
  sw.type = 'checkbox';
  sw.setAttribute('role', 'switch');
  sw.checked = window.figureMode?.() !== 'pixel';
  const swText = el('span', 'mr-text');
  swText.append(el('span', 'mr-name', '3D-Figuren'), el('span', 'mr-desc', 'Aus: flache Pixel-Figuren'));
  style.append(sw, swText);
  sw.onchange = () => window.setFigureMode?.(sw.checked ? '3d' : 'pixel');
  box.append(style);

  box.append(el('div', 'manage-section', 'Eingebaut'));
  for (const a of st.builtin) {
    const row = el('label', 'manage-row' + (a.hidden ? ' off' : ''));
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = !a.hidden;
    cb.title = a.hidden ? 'Einblenden' : 'Ausblenden';
    const text = el('span', 'mr-text');
    text.append(el('span', 'mr-name', a.label), el('span', 'mr-desc', a.description));
    row.append(cb, text);
    cb.onchange = () => {
      const hide = !cb.checked;
      const apply = async () => { await bf.agents.setHidden(a.id, hide); await afterAgentChange(); openAgentManager(); };
      const active = tasksOf(a.id).filter((t) => t.enabled).length;
      if (hide && active) {
        cb.checked = true;
        confirmBox(`${a.label} ausblenden? ${plural(active, 'geplante Aufgabe wird', 'geplante Aufgaben werden')} dabei pausiert. Beim Einblenden kannst du sie wieder aktivieren.`, 'Ausblenden', apply);
      } else apply();
    };
    box.append(row);
  }

  box.append(el('div', 'manage-section', st.geteilt ? `Eigene · gemeinsam (${st.geteilt.ort})` : 'Eigene'));
  const locked = !!st.geteilt?.gesperrt;
  if (st.geteilt) {
    box.append(el('p', 'hint', locked
      ? `${st.geteilt.gesperrt} Du nutzt die eigenen Agenten deines Teams, ändern kann sie hier niemand.`
      : 'Diese Agenten liegen im gemeinsamen Ordner: Was du hier anlegst, änderst oder löschst, gilt für alle Kollegen.'));
  }
  if (!st.custom.length) box.append(el('p', 'hint', st.geteilt ? 'Im gemeinsamen Ordner gibt es noch keine eigenen Agenten.' : 'Noch keine eigenen Agenten. Leg einen an oder importiere eine .md-Datei, die dir jemand gegeben hat.'));
  for (const a of st.custom) {
    const row = el('div', 'manage-row');
    const dot = el('span', 'mr-dot');
    if (a.color) dot.style.background = `var(--c-${a.color})`;
    const text = el('span', 'mr-text');
    text.append(el('span', 'mr-name', a.label), el('span', 'mr-desc', a.description));
    const edit = el('button', 'small', locked ? 'Ansehen' : 'Bearbeiten');
    edit.onclick = () => openAgentForm(a.id);
    row.append(dot, text, edit);
    box.append(row);
  }

  box.append(el('p', 'hint', RESTART_HINT));
  const actions = el('div', 'actions');
  const imp = el('button', '', 'Importieren …');
  imp.title = 'Agenten-Dateien (.md) übernehmen, z. B. von Kollegen';
  imp.onclick = async () => {
    const r = await bf.agents.importFiles();
    await afterAgentChange();
    await openAgentManager();
    if (r.skipped.length) {
      confirmBox(`Nicht übernommen (kein gültiger Agent): ${r.skipped.join(', ')}`, 'OK', openAgentManager);
    }
  };
  const folder = el('button', '', 'Ordner zeigen');
  folder.title = 'Hier liegen deine Agenten als .md-Dateien – zum Weitergeben einfach kopieren';
  folder.onclick = () => bf.agents.reveal();
  const close = el('button', '', 'Schließen');
  close.onclick = closeModal;
  const add = el('button', 'primary', '+ Neuer Agent');
  add.onclick = () => openAgentForm();
  if (locked) { imp.disabled = true; add.disabled = true; }
  if (st.geteilt) folder.title = 'Öffnet den Ordner „agenten“ im gemeinsamen Ordner';
  actions.append(imp, folder, el('span', 'spacer'), close, add);
  box.append(actions);
  showModal(box);
  add.focus();
}

async function openAgentForm(id) {
  const st = await bf.agents.list();
  const a = id ? st.custom.find((x) => x.id === id) : null;
  if (id && !a) return openAgentManager();
  const box = el('form', 'modal');
  box.innerHTML = `
    <h2></h2>
    <label>Name<input name="label" maxlength="40" required placeholder="z. B. Texter, Social Media, Buchhaltung"></label>
    <label>Wofür ist der Agent da?<input name="description" maxlength="500" required placeholder="z. B. Schreibt Produkttexte und Newsletter im Ton der Marke. Use for alle Texte für Kunden."></label>
    <p class="hint">Danach entscheidet Claude, wann es den Agenten einsetzt – also konkret sagen, für welche Aufgaben.</p>
    <label>Anweisungen<textarea name="instructions" rows="9" required></textarea></label>
    <div class="row">
      <label>Werkzeuge<select name="tools"></select></label>
      <label>Modell<select name="model"></select></label>
      <label>Farbe<select name="color"></select></label>
    </div>
    <p class="hint">${RESTART_HINT}</p>
    <p class="error" hidden></p>
    <div class="actions">
      ${a ? '<button type="button" class="danger" data-act="del">Löschen</button><button type="button" data-act="reveal">Datei zeigen</button>' : ''}
      <span class="spacer"></span>
      <button type="button" data-act="back">Zurück</button>
      <button type="submit" class="primary">Speichern</button>
    </div>`;
  const locked = !!st.geteilt?.gesperrt;
  box.querySelector('h2').textContent = a ? (locked ? a.label : `${a.label} bearbeiten`) : 'Neuer Agent';
  box.instructions.placeholder = 'Du bist … im Bertfinity-Team. Du achtest besonders auf … Arbeite so: 1. … 2. … Antworte auf Deutsch.';

  const fill = (select, names, value) => {
    for (const [v, label] of Object.entries(names)) select.append(Object.assign(el('option', '', label), { value: v }));
    if (!(value in names)) select.append(Object.assign(el('option', '', `Wie in der Datei: ${value}`), { value }));
    select.value = value;
  };
  const toolKey = a ? (Object.entries(TOOL_VALUES).find(([, v]) => v === a.tools)?.[0] ?? a.tools) : 'read';
  fill(box.tools, TOOL_NAMES, toolKey);
  fill(box.model, MODEL_NAMES, a?.model || '');
  fill(box.color, COLOR_NAMES, a?.color || '');
  if (a) {
    box.label.value = a.label;
    box.description.value = a.description;
    box.instructions.value = a.instructions;
  }

  if (locked) {
    for (const f of box.querySelectorAll('input, textarea, select')) f.disabled = true;
    box.querySelector('[type=submit]').hidden = true;
    box.querySelector('[data-act=del]')?.remove();
    const e0 = box.querySelector('.error');
    e0.textContent = st.geteilt.gesperrt;
    e0.hidden = false;
  } else if (st.geteilt && a) {
    box.querySelector('.error').before(el('p', 'hint', 'Gemeinsamer Agent: Änderungen gelten für alle Kollegen.'));
  }
  const err = box.querySelector('.error');
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  box.querySelector('[data-act=back]').onclick = openAgentManager;
  box.querySelector('[data-act=reveal]')?.addEventListener('click', () => bf.agents.reveal(a.id));
  box.querySelector('[data-act=del]')?.addEventListener('click', () => {
    const n = tasksOf(a.id).length;
    const extra = n ? ` Seine ${plural(n, 'geplante Aufgabe wird', 'geplanten Aufgaben werden')} mitgelöscht.` : '';
    const alle = st.geteilt ? ' Er liegt im gemeinsamen Ordner und verschwindet damit für alle Kollegen (die Datei kommt in deinen Papierkorb).' : ' Die Datei kommt in den Papierkorb.';
    confirmBox(`Agent „${a.label}“ wirklich löschen?${extra}${alle} Berichte im Postfach bleiben.`, 'Löschen', async () => {
      try { await bf.agents.remove(a.id); } catch (ex) { confirmBox(String(ex.message || ex).replace(/^.*Error: /, ''), 'OK', openAgentManager); return; }
      await afterAgentChange();
      openAgentManager();
    });
  });

  box.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await bf.agents.save({
        id: a?.id,
        label: box.label.value,
        description: box.description.value,
        instructions: box.instructions.value,
        tools: box.tools.value,
        model: box.model.value,
        color: box.color.value,
      });
      await afterAgentChange();
      openAgentManager();
    } catch (ex) { fail(String(ex.message || ex).replace(/^.*Error: /, '')); }
  };
  showModal(box);
  (a ? box.instructions : box.label).focus();
}

$('#agentsManage').onclick = (e) => { e.stopPropagation(); openAgentManager(); };
