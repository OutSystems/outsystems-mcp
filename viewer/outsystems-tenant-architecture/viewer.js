/*
 * viewer.js: the page around the view. The user picks or drops the folder
 * the outsystems-tenant-architecture skill wrote; this script finds its
 * manifest.json, asks for any result the agent's harness saved outside the
 * folder, reads the files in this tab, runs build.js and hands the result to
 * render.js. "Save as HTML" downloads the view as one self-contained file.
 * Nothing leaves the browser: the page's Content-Security-Policy has
 * connect-src 'none'.
 */
(function () {
  'use strict';

  const B = window.TenantBuild;
  const V = window.TenantView;
  const $ = id => document.getElementById(id);
  const landing = $('landing');
  const appRoot = $('app-root');
  const statusBox = $('status');
  const folderInput = $('folder-input');
  const filesInput = $('files-input');

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const baseName = p => String(p).split(/[\\/]/).pop();
  const dirName = p => { const parts = String(p).split(/[\\/]/); parts.pop(); return parts.join(String(p).includes('\\') && !String(p).includes('/') ? '\\' : '/'); };

  // The web fonts, added here rather than in the page head so that a slow or
  // blocked font host never holds up the page (every font has a fallback).
  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = B.FONTS_URL;
  document.head.appendChild(fonts);
  // Start loading the graph library now, so the graph is ready once a folder is picked.
  V.preload();

  const MAX_MANIFESTS = 50;  // the most manifest.json files one pick may hold
  let pool = [];          // every file picked, dropped or added: [{path, file}]
  let current = null;     // the manifest being opened: {path, baseDir, args}
  let waitingForFiles = false;

  // ---------------------------------------------------------------------------
  // Picking and dropping
  // ---------------------------------------------------------------------------

  const pickFolder = () => folderInput.click();
  $('pick-folder').addEventListener('click', pickFolder);
  folderInput.addEventListener('change', () => {
    const files = [...folderInput.files].map(f => ({ path: f.webkitRelativePath || f.name, file: f }));
    folderInput.value = '';
    if (files.length) openPool(files);
  });
  filesInput.addEventListener('change', () => {
    const files = [...filesInput.files].map(f => ({ path: f.name, file: f }));
    filesInput.value = '';
    if (files.length) addFiles(files);
  });

  const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  let dragDepth = 0;
  document.addEventListener('dragenter', e => {
    if (!hasFiles(e)) return;
    dragDepth++;
    document.body.classList.add('is-dragging');
  });
  document.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove('is-dragging');
  });
  document.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('is-dragging');
    // Entries must be taken while the drop event runs; reading them can wait.
    const items = [...(e.dataTransfer.items || [])];
    const entries = items.map(i => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    const loose = [...(e.dataTransfer.files || [])];
    (entries.length ? readEntries(entries) : Promise.resolve(loose.map(f => ({ path: f.name, file: f }))))
      .then(files => {
        if (!files.length) return;
        const bringsManifest = files.some(f => baseName(f.path) === 'manifest.json' || baseName(f.path) === B.BUNDLE_NAME);
        if (waitingForFiles && !bringsManifest) addFiles(files);
        else openPool(files);
      })
      .catch(err => showError([`BUILD: could not read what was dropped (${err && err.message ? err.message : err})`]));
  });

  // A dropped folder, walked in full. Version-control and package folders
  // are skipped: a whole workspace dropped by mistake stays quick.
  const SKIP_DIRS = new Set(['.git', 'node_modules']);
  async function readEntries(entries) {
    const out = [];
    async function walk(entry) {
      if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        out.push({ path: entry.fullPath.replace(/^\/+/, ''), file });
      } else if (entry.isDirectory && !SKIP_DIRS.has(entry.name)) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
          if (!batch.length) break;
          for (const child of batch) await walk(child);
        }
      }
    }
    for (const entry of entries) await walk(entry);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Opening a folder
  // ---------------------------------------------------------------------------

  async function openPool(files) {
    pool = files;
    current = null;
    waitingForFiles = false;
    const found = B.classifyPaths(files.map(f => f.path));
    if (found.kind === 'manifest') {
      // Refuse a folder with too many manifests rather than reading a prefix and hiding the rest.
      if (found.paths.length > MAX_MANIFESTS) {
        return showError([`USAGE: ${found.paths.length} manifest.json files were picked; this viewer reads at most ${MAX_MANIFESTS}. `
          + `Pick one tenant folder, outsystems-skills/${B.SKILL}/<tenant id>, not its parent.`]);
      }
      const candidates = [];
      for (const path of found.paths) {
        const entry = files.find(f => f.path === path);
        const c = { path, manifest: null, error: null };
        try { c.manifest = JSON.parse(await entry.file.text()); } catch (err) { c.error = err; }
        candidates.push(c);
      }
      const ours = candidates.filter(c => c.manifest && typeof c.manifest === 'object'
        && (c.manifest.skill === B.SKILL || (!('skill' in c.manifest) && 'tenant_id' in c.manifest)));
      if (ours.length === 1) return useManifest(ours[0]);
      if (ours.length > 1) return showChooser(ours);
      if (candidates.length === 1) return useManifest(candidates[0]);  // its own error explains it
      return showError([`USAGE: none of the ${candidates.length} manifest.json files in what you picked `
        + `was written by the ${B.SKILL} skill. Pick the folder outsystems-skills/${B.SKILL}/<tenant id>.`]);
    }
    if (found.kind === 'bundle') {
      if (found.paths.length > 1) {
        return showChooser(found.paths.map(path => ({ path, bundle: true })));
      }
      return useBundle(found.paths[0]);
    }
    if (found.kind === 'legacy') {
      return showError(['STALE: this folder holds the cache of an older version of the skill, which '
        + 'this viewer cannot show. Ask your agent to run the outsystems-tenant-architecture skill '
        + 'again; it writes a new folder for this viewer.']);
    }
    return showError([`USAGE: there is no manifest.json in what you picked. Pick the folder `
      + `outsystems-skills/${B.SKILL}/<tenant id> in the folder you worked in with your agent; `
      + 'the agent\'s last message names it.']);
  }

  function useManifest(c) {
    if (c.error || !c.manifest) {
      return showError([`USAGE: ${c.path} is not valid JSON (${c.error ? c.error.message : 'empty'}). `
        + 'Ask your agent to write manifest.json again, as the skill describes.']);
    }
    let args;
    try {
      args = B.parseManifest(c.manifest);
    } catch (err) {
      return showError(B.formatError(err), c.path);
    }
    current = { path: c.path, baseDir: dirName(c.path), args };
    return resolveAndBuild();
  }

  function addFiles(files) {
    const known = new Set(pool.map(f => f.path));
    for (const f of files) if (!known.has(f.path)) pool.push(f);
    if (current) resolveAndBuild();
  }

  async function resolveAndBuild() {
    const refs = [...new Set(B.manifestFiles(current.args))];
    const found = new Map();
    const missing = [];
    for (const ref of refs) {
      const f = B.resolveFile(ref, current.baseDir, pool);
      if (f) found.set(ref, f); else missing.push(ref);
    }
    if (missing.length) return showMissing(missing);
    waitingForFiles = false;

    const files = new Map();
    for (const [ref, entry] of found) {
      try {
        files.set(ref, { name: ref, text: await entry.file.text(), mtime: entry.file.lastModified / 1000 });
      } catch (err) {
        return showError([`BUILD: could not read ${ref} (${err && err.message ? err.message : err}). If `
          + 'your agent changed the folder after you picked it, pick it again.'], current.path);
      }
    }
    let result;
    try {
      result = B.build(current.args, ref => files.get(ref));
    } catch (err) {
      return showError(B.formatError(err), current.path);
    }
    show(result.bundle, B.summary(result.bundle), result.warnings);
  }

  async function useBundle(path) {
    const entry = pool.find(f => f.path === path);
    let bundle;
    try {
      bundle = B.loadBundleText(await entry.file.text(), path);
    } catch (err) {
      return showError(B.formatError(err), path);
    }
    show(bundle, B.summary(bundle), []);
  }

  // ---------------------------------------------------------------------------
  // The view, and Save as HTML
  // ---------------------------------------------------------------------------

  function show(bundle, summaryLines, warnings) {
    statusBox.hidden = true;
    landing.hidden = true;
    appRoot.hidden = false;
    V.start(bundle, { summary: summaryLines, warnings });
    const actions = $('hdr-actions');
    actions.textContent = '';
    const button = (label, title, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.title = title;
      b.addEventListener('click', fn);
      actions.appendChild(b);
    };
    button('Open another folder…', 'Pick another folder the skill wrote (or drop one on the page)', pickFolder);
    button('Save as HTML', 'Download this view as one HTML file, with the data in it, to keep or share',
      () => saveHtml(bundle, summaryLines, warnings));
  }

  // The view's stylesheet as text, for the saved file.
  function viewCss() {
    const sheet = [...document.styleSheets].find(s => s.ownerNode && s.ownerNode.id === 'view-css');
    if (!sheet) throw new Error('the view stylesheet is not loaded');
    return [...sheet.cssRules].map(r => r.cssText).join('\n');
  }

  function saveHtml(bundle, summaryLines, warnings) {
    let html;
    try {
      html = B.composeHtml({
        css: viewCss(),
        appTemplate: $('tpl-app').outerHTML,
        renderSource: window.TenantViewFactory.toString(),
        bundle,
        summary: summaryLines,
        warnings
      });
    } catch (err) {
      // Say so: a silent failure would look like a download that never came.
      showStatus('The file was not saved: the view could not be packed into one file. Reload the page and try again.', true);
      return;
    }
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = B.savedFileName(bundle);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  // ---------------------------------------------------------------------------
  // Messages
  // ---------------------------------------------------------------------------

  const LANDING_TITLE = document.title;
  function showStatus(html, isError) {
    document.title = LANDING_TITLE;
    appRoot.hidden = true;
    landing.hidden = false;
    statusBox.className = 'status' + (isError ? ' is-error' : '');
    statusBox.innerHTML = html;
    statusBox.hidden = false;
    statusBox.scrollIntoView({ block: 'nearest' });
  }

  function copyText(text, btn) {
    const label = btn.textContent;
    const flash = msg => { btn.textContent = msg; setTimeout(() => { btn.textContent = label; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => flash('Copied'), () => flash('Copy failed'));
    } else {
      flash('Copy failed');
    }
  }

  function showError(lines, source) {
    waitingForFiles = false;
    const intro = source ? `The viewer could not show ${source}.` : 'The viewer could not show what you picked.';
    showStatus(`
      <h2>This folder cannot be shown yet</h2>
      <p>${esc(intro)} Copy the message below to your agent, which says what to fetch or fix, then pick the folder again.</p>
      <pre id="status-lines">${esc(lines.join('\n'))}</pre>
      <div class="row">
        <button class="secondary small" id="status-copy" type="button">Copy for your agent</button>
        <button class="secondary small" id="status-repick" type="button">Choose the folder again…</button>
      </div>`, true);
    $('status-copy').addEventListener('click', e =>
      copyText(`The ${B.SKILL} viewer reported:\n${lines.join('\n')}`, e.currentTarget));
    $('status-repick').addEventListener('click', pickFolder);
  }

  function showMissing(missing) {
    waitingForFiles = true;
    const outside = missing.filter(B.isAbsolutePath);
    const inside = missing.filter(ref => !B.isAbsolutePath(ref));
    const folders = [...new Set(outside.map(dirName))];
    const item = ref => B.isAbsolutePath(ref)
      ? `<li><span class="name">${esc(baseName(ref))}</span><span class="folder">in ${esc(dirName(ref))}</span></li>`
      : `<li><span class="name">${esc(ref)}</span><span class="folder">next to manifest.json in the folder you picked</span></li>`;
    showStatus(`
      <h2>${missing.length} file${missing.length === 1 ? ' is' : 's are'} still needed</h2>
      <p>${outside.length
        ? 'The manifest lists tool results your agent\'s harness saved outside the folder. Add them here: '
          + 'click <b>Add files…</b>, go to the folder shown, and pick the file (macOS: press '
          + 'Cmd+Shift+G in the dialog and paste the folder; Windows: paste it in the address bar). '
          + 'You can also drop the files on this page.'
        : 'The manifest lists files that are not in the folder you picked. Check that you picked the '
          + 'whole folder the agent named, or ask your agent to write them again.'}</p>
      <ul>${missing.map(item).join('')}</ul>
      <div class="row">
        ${outside.length ? '<button class="primary" id="status-add" type="button">Add files…</button>' : ''}
        ${folders.map((f, i) => `<button class="secondary small" data-folder="${i}" type="button">Copy folder path${folders.length > 1 ? ` ${i + 1}` : ''}</button>`).join('')}
        <button class="secondary small" id="status-repick" type="button">Choose the folder again…</button>
      </div>`, false);
    if (outside.length) $('status-add').addEventListener('click', () => filesInput.click());
    statusBox.querySelectorAll('[data-folder]').forEach(btn =>
      btn.addEventListener('click', () => copyText(folders[Number(btn.dataset.folder)], btn)));
    $('status-repick').addEventListener('click', pickFolder);
    if (!inside.length && !outside.length) waitingForFiles = false;
  }

  function showChooser(candidates) {
    const label = c => {
      if (c.bundle) return `<span class="name">${esc(c.path)}</span><span class="folder">data saved by an earlier version of the skill</span>`;
      const m = c.manifest;
      return `<span class="name">${esc(m.tenant_hostname || m.tenant_id || 'tenant')}</span>`
        + `<span class="folder">fetched on ${esc(m.fetched_on || 'an unknown date')} · ${esc(dirName(c.path))}</span>`;
    };
    showStatus(`
      <h2>What you picked holds ${candidates.length} tenant folders</h2>
      <p>Pick the one to show.</p>
      <ul>${candidates.map((c, i) => `<li><button class="choice" type="button" data-choice="${i}">${label(c)}</button></li>`).join('')}</ul>`, false);
    statusBox.querySelectorAll('[data-choice]').forEach(btn => btn.addEventListener('click', () => {
      const c = candidates[Number(btn.dataset.choice)];
      return c.bundle ? useBundle(c.path) : useManifest(c);
    }));
  }
})();
