/*
 * app.js: the viewer page around the report. It takes the folder (or files)
 * the user gives, finds manifest.json, asks for the files the harness saved
 * outside that folder, builds the bundle with build.js and draws it with
 * view.js. It also offers the build notes and "Save as HTML".
 *
 * Everything happens in this page: files are read with the File API and
 * never sent anywhere. The page makes no request of its own.
 */
(function () {
  'use strict';

  const B = window.AppArchBuild;
  const $ = id => document.getElementById(id);

  const state = {
    given: new Map(),     // path inside what the user gave -> File
    source: '',           // what the user gave, for the notes
    manifest: null,       // {path, dir, m}
    awaitingFiles: false, // the missing-files panel is open: new files are added, not a new start
    bundle: null,
  };

  // ---- small DOM helpers (text only: names come from the tenant) --------

  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  }

  function button(text, cls, onClick) {
    const b = el('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function copyButton(text, label, shown) {
    const idle = shown || 'Copy';
    const b = button(idle, 'copy', async () => {
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch (e) {
        const area = document.body.appendChild(el('textarea'));
        area.value = text;
        area.select();
        try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
        area.remove();
      }
      b.textContent = ok ? 'Copied' : 'Copy failed';
      setTimeout(() => { b.textContent = idle; }, 1500);
    });
    b.setAttribute('aria-label', label || 'Copy');
    return b;
  }

  function setStatus(text) { $('status').textContent = text || ''; }

  function panel(cls) {
    const p = $('panel');
    p.textContent = '';
    p.className = 'panel' + (cls ? ' ' + cls : '');
    return p;
  }

  const capital = s => s.charAt(0).toUpperCase() + s.slice(1);

  function dirName(p) {
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i < 0 ? '' : p.slice(0, i);
  }

  function when(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
  }

  // ---- taking files in ---------------------------------------------------

  function fromInput(input) {
    const list = Array.from(input.files || []).map(f => ({ file: f, path: f.webkitRelativePath || f.name }));
    input.value = '';
    return list;
  }

  /** Every file under the dropped items, with its path inside what was dropped. */
  async function fromDrop(dataTransfer) {
    const out = [], entries = [];
    // The item list is only readable during the drop event: take the entries first.
    for (const item of Array.from(dataTransfer.items || [])) {
      if (item.kind !== 'file') continue;
      const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
      if (entry) entries.push(entry);
      else { const f = item.getAsFile(); if (f) out.push({ file: f, path: f.name }); }
    }
    if (!entries.length && !out.length) {
      for (const f of Array.from(dataTransfer.files || [])) out.push({ file: f, path: f.name });
    }
    async function walk(entry) {
      if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        out.push({ file, path: entry.fullPath.replace(/^\/+/, '') });
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
          if (!batch.length) break;
          for (const e of batch) await walk(e);
        }
      }
    }
    for (const e of entries) await walk(e);
    return out;
  }

  async function take(list, describe) {
    if (!list.length) return;
    if (state.awaitingFiles && state.manifest) {
      for (const { file, path } of list) state.given.set(path, file);
      return locate();
    }
    state.given = new Map(list.map(({ file, path }) => [path, file]));
    state.manifest = null;
    state.source = describe(list);
    try {
      await findManifest();
    } catch (err) {
      showError(err);
    }
  }

  function describeSource(list) {
    const top = new Set(list.map(({ path }) => path.split('/')[0]));
    if (list.every(({ path }) => path.includes('/')) && top.size === 1) return `the folder ${[...top][0]}`;
    return `${list.length} file${list.length === 1 ? '' : 's'}`;
  }

  // ---- reading -----------------------------------------------------------

  /** A file's text as build.py read it: UTF-8, strict, a byte-order mark kept (and then refused as JSON). */
  async function readText(file, name) {
    const buf = await file.arrayBuffer();
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
    } catch (e) {
      throw new B.ShapeError(`UnicodeDecodeError: ${name} is not UTF-8 text`);
    }
  }

  // ---- manifest.json -----------------------------------------------------

  async function findManifest() {
    const paths = [...state.given.keys()];
    const manifests = paths.filter(p => B.baseName(p) === 'manifest.json');
    if (!manifests.length) {
      const saved = paths.filter(p => B.baseName(p) === 'app-data.json');
      if (saved.length === 1) return openSavedBundle(saved[0]);
      throw new B.ManifestError(`There is no manifest.json in ${state.source}. Choose the app's folder that your ` +
        `agent's last message names (outsystems-skills/outsystems-app-architecture/<app key> in the folder you were ` +
        `working in), or the folder itself if you picked one of its files.`);
    }
    setStatus('Reading manifest.json…');
    const infos = [];
    for (const path of manifests) {
      const text = await readText(state.given.get(path), path);
      let json = null;
      try { json = JSON.parse(text); } catch (e) { json = null; }
      infos.push({ path, dir: dirName(path), text, json });
    }
    const ours = infos.filter(i => i.json && typeof i.json === 'object' && (i.json.skill === B.SKILL || !('skill' in i.json)));
    if (ours.length === 1) return useManifest(ours[0]);
    if (!ours.length) {
      if (infos.length === 1) return useManifest(infos[0]);    // parseManifest says what is wrong with it
      throw new B.ManifestError(`None of the ${infos.length} manifest.json files in ${state.source} was written by ` +
        `${B.SKILL}. Choose the app's folder under outsystems-skills/outsystems-app-architecture.`);
    }
    setStatus('');
    const p = panel();
    p.appendChild(el('h2', 'Which app?'));
    p.appendChild(el('p', `${capital(state.source)} holds results for ${ours.length} apps. Choose one:`));
    const list = p.appendChild(el('div', null, 'choices'));
    ours.sort((a, b) => String(a.json.app_name || a.dir).localeCompare(String(b.json.app_name || b.dir)));
    for (const info of ours) {
      const b = list.appendChild(button(String(info.json.app_name || info.dir || 'manifest.json'), 'btn', () => useManifest(info)));
      const bits = [info.json.revision !== undefined ? `r${info.json.revision}` : '', info.json.fetched_on || '', info.dir];
      b.appendChild(el('small', bits.filter(Boolean).join(' · ')));
    }
  }

  function useManifest(info) {
    try {
      state.manifest = { path: info.path, dir: info.dir, m: B.parseManifest(info.text) };
    } catch (err) {
      return showError(err);
    }
    return locate();
  }

  // ---- the files the manifest names ------------------------------------

  function locate() {
    const { m, dir } = state.manifest;
    const located = B.locateFiles(m, dir, [...state.given.keys()]);
    const waiting = located.filter(e => e.outside && (!e.match || e.ambiguous));
    if (waiting.length) return askForOutsideFiles(located);
    state.awaitingFiles = false;
    return build(located);
  }

  /**
   * The harness (Claude Code) saves a large tool result in its own folder, and
   * the skill names it there by its absolute path rather than copying it into
   * the context. The user adds those files here.
   */
  function askForOutsideFiles(located) {
    state.awaitingFiles = true;
    setStatus('');
    const outside = located.filter(e => e.outside);
    const missing = outside.filter(e => !e.match || e.ambiguous);
    const p = panel();
    p.appendChild(el('h2', `Add ${missing.length} more file${missing.length === 1 ? '' : 's'}`));
    p.appendChild(el('p', `manifest.json also names ${outside.length === 1 ? 'a file' : outside.length + ' files'} ` +
      'your agent\'s harness saved outside the app\'s folder, where large tool results go. ' +
      (missing.length === 1 ? 'Choose it (or the folder that holds it), or drop it here.'
        : 'Choose them (or the folder that holds them), or drop them here.')));
    const byDir = new Map();
    for (const e of outside) {
      const d = dirName(e.path);
      if (!byDir.has(d)) byDir.set(d, []);
      byDir.get(d).push(e);
    }
    for (const [d, entries] of byDir) {
      const head = p.appendChild(el('p'));
      head.appendChild(document.createTextNode('In '));
      head.appendChild(el('span', d, 'mono'));
      head.appendChild(copyButton(d, 'Copy the folder path'));
      const ul = p.appendChild(el('ul', null, 'files'));
      for (const e of entries) {
        const li = ul.appendChild(el('li'));
        li.appendChild(el('span', e.label + (e.page ? ` page ${e.page}` : ''), 'file-role'));
        li.appendChild(el('span', e.match && !e.ambiguous ? 'added' : e.ambiguous ? 'several files match: add only this one'
          : e.required ? 'needed' : 'optional', 'file-state ' + (e.match && !e.ambiguous ? 'ok' : 'bad')));
        li.appendChild(el('br'));
        li.appendChild(el('span', B.baseName(e.path), 'mono'));
        li.appendChild(copyButton(B.baseName(e.path), 'Copy the file name'));
      }
    }
    p.appendChild(el('p', 'The folder is hidden, so a file dialog may not list it: on macOS press Cmd+Shift+G in ' +
      'the dialog and paste the folder path; on Windows and Linux paste it into the dialog\'s path box.'));
    const actions = p.appendChild(el('div', null, 'row-actions'));
    const add = actions.appendChild(button('Add files', 'btn primary', () => $('pick-files').click()));
    actions.appendChild(button('Add their folder', 'btn', () => $('pick-folder').click()));
    const blocking = missing.filter(e => e.required || e.ambiguous);
    if (!blocking.length) {
      actions.appendChild(button('Show without them', 'btn', () => {
        state.awaitingFiles = false;
        build(located.map(e => (e.ambiguous ? Object.assign({}, e, { match: null }) : e)));
      }));
      p.appendChild(el('p', 'Without them, the parts those files hold (deployments, revisions, AI model ' +
        'connections or libraries) show as not fetched; nothing is drawn as "none".'));
    }
    add.focus();
  }

  // ---- build and draw ----------------------------------------------------

  async function build(located) {
    const { m, dir } = state.manifest;
    const read = located.filter(e => e.match);
    setStatus(`Reading ${read.length} file${read.length === 1 ? '' : 's'}…`);
    const refs = new Map();
    try {
      for (const e of located) {
        if (!e.match) { refs.set(e.path, { name: e.path, text: null, mtime: 0 }); continue; }
        const file = state.given.get(e.match);
        refs.set(e.path, { name: e.path, text: await readText(file, e.path), mtime: file.lastModified });
      }
      const lookup = path => refs.get(path) || { name: path, text: null, mtime: 0 };
      const out = B.buildFromManifest(m, lookup, { now: Date.now() });
      setStatus('');
      show(out.bundle, out.log, located.map(e => Object.assign({ mtime: refs.get(e.path).mtime }, e)), dir);
    } catch (err) {
      showError(err);
    }
  }

  async function openSavedBundle(path) {
    try {
      const bundle = B.readSavedBundle(await readText(state.given.get(path), path));
      show(bundle, ['note: drawn from an app-data.json that a former version of the skill wrote; ask your agent ' +
        'to run the skill again for current data'], null, dirName(path));
    } catch (err) {
      showError(err);
    }
  }

  function showError(err) {
    if (!(err instanceof B.BuildError)) console.error(err);   // a fault of this page, not of the files
    const d = B.describeError(err);
    setStatus('');
    const p = panel('error');
    p.appendChild(el('h2', d.title));
    p.appendChild(el('p', d.code === 'MANIFEST' || d.code === 'STALE'
      ? 'Nothing was drawn.'
      : 'Nothing was drawn, so a partial picture cannot pass for the whole app. Give this message to your ' +
        'agent; it says what to fetch or fix:'));
    p.appendChild(el('pre', d.message));
    const actions = p.appendChild(el('div', null, 'row-actions'));
    actions.appendChild(copyButton(d.message, 'Copy the message for your agent', 'Copy the message')).className = 'btn primary';
    actions.appendChild(button('Choose another folder', 'btn', () => { state.awaitingFiles = false; $('pick-folder').click(); }));
    state.awaitingFiles = false;
  }

  function show(bundle, log, files, dir) {
    state.bundle = bundle;
    panel().className = 'panel';
    document.body.classList.add('viewing');
    $('viewer-bar').hidden = false;
    const where = dir && !state.source.endsWith(` ${dir}`) ? ` (${dir})` : '';
    $('vb-source').textContent = `Read in this browser from ${state.source}${where}. Nothing was uploaded.`;

    const notes = $('vb-notes-panel');
    notes.textContent = '';
    notes.appendChild(el('h2', 'Summary'));
    const sum = notes.appendChild(el('ul'));
    for (const line of B.summaryLines(bundle)) sum.appendChild(el('li', line));
    const warnings = log.filter(l => /^warning:/.test(l)).length;
    if (log.length) {
      notes.appendChild(el('h2', 'Notes'));
      const ul = notes.appendChild(el('ul'));
      for (const line of log) ul.appendChild(el('li', line));
    }
    if (files) {
      notes.appendChild(el('h2', 'Files'));
      const ul = notes.appendChild(el('ul'));
      for (const f of files) {
        const li = ul.appendChild(el('li'));
        li.appendChild(document.createTextNode(`${f.label}${f.page ? ` page ${f.page}` : ''}: `));
        li.appendChild(el('span', f.path, 'mono'));
        li.appendChild(document.createTextNode(f.match ? ` · saved ${when(f.mtime)}` : ' · not provided'));
      }
    }
    const notesBtn = $('vb-notes');
    notesBtn.textContent = log.length ? `Build notes (${log.length})` : 'Build notes';
    notesBtn.classList.toggle('warn', warnings > 0);

    appArchitectureView(bundle);
  }

  // ---- Save as HTML -------------------------------------------------------

  async function save() {
    if (!state.bundle) return;
    const btn = $('vb-save');
    try {
      const viewSource = appArchitectureView.toString();
      const script = B.savedReportScript(state.bundle, viewSource);
      const html = B.savedReportHtml({
        bundle: state.bundle,
        css: $('report-style').textContent,
        markup: $('tpl-app').outerHTML,
        viewSource,
        scriptHash: await B.sha256Base64(script),
      });
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      const a = document.body.appendChild(el('a'));
      a.href = url;
      a.download = B.reportFileName(state.bundle);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      btn.textContent = 'Saved';
    } catch (err) {
      console.error(err);
      btn.textContent = 'Save failed';
    }
    setTimeout(() => { btn.textContent = 'Save as HTML'; }, 2000);
  }

  // ---- wiring -------------------------------------------------------------

  $('btn-folder').addEventListener('click', () => { state.awaitingFiles = false; $('pick-folder').click(); });
  $('btn-files').addEventListener('click', () => { state.awaitingFiles = false; $('pick-files').click(); });
  $('pick-folder').addEventListener('change', e => take(fromInput(e.target), describeSource));
  $('pick-files').addEventListener('change', e => take(fromInput(e.target), describeSource));

  const drop = $('drop');
  window.addEventListener('dragover', e => {
    if (document.body.classList.contains('viewing')) return;
    e.preventDefault();
    drop.classList.add('is-over');
  });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('is-over'); });
  window.addEventListener('drop', async e => {
    if (document.body.classList.contains('viewing')) return;
    e.preventDefault();
    drop.classList.remove('is-over');
    setStatus('Reading what you dropped…');
    let list;
    try { list = await fromDrop(e.dataTransfer); } catch (err) {
      setStatus('Could not read what you dropped: the browser refused some of its files. Pick the folder instead.');
      return;
    }
    if (!list.length) { setStatus('Nothing readable was dropped: drop the app\'s folder or its files.'); return; }
    take(list, describeSource);
  });

  $('vb-notes').addEventListener('click', () => {
    const notes = $('vb-notes-panel');
    notes.hidden = !notes.hidden;
    $('vb-notes').setAttribute('aria-expanded', String(!notes.hidden));
  });
  $('vb-save').addEventListener('click', save);
  $('vb-other').addEventListener('click', () => window.location.reload());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('vb-notes-panel').hidden) { $('vb-notes-panel').hidden = true; $('vb-notes').focus(); }
  });
})();
