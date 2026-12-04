/*
 * viewer.js: the page around the report. It takes the folder the user picks
 * or drops, finds the skill's manifest.json, reads the files it names (and
 * asks for the ones saved outside the folder), builds the bundle with
 * bundle.js and renders it with report.js. Everything happens in the
 * browser: no file is sent anywhere.
 *
 * The path helpers at the top are pure, so the tests load them under Node;
 * the page wiring runs only where there is a document.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DependencyImpactViewer = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  // Paths below are posix-style and relative to the folder the user picked.

  // The folder name every picked path starts with, when they share one (a
  // picked or dropped folder), so paths read relative to that folder.
  function topFolder(paths) {
    if (!paths.length) return '';
    const first = paths[0].split('/')[0];
    return paths.every(p => p.includes('/') && p.split('/')[0] === first) ? first : '';
  }

  // `path` as seen from the folder `base`: `impact/x.json`, or
  // `../other/x.json` for a file beside it.
  function relativeKey(base, path) {
    if (!base) return path;
    const b = base.split('/');
    const p = path.split('/');
    let i = 0;
    while (i < b.length && i < p.length - 1 && b[i] === p[i]) i++;
    return Array(b.length - i).fill('..').concat(p.slice(i)).join('/');
  }

  // Every manifest.json, the shallowest first.
  function findManifests(paths) {
    const depth = p => p.split('/').length;
    return paths.filter(p => p.split('/').pop() === 'manifest.json')
      .sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
  }

  const ROLE_LABEL = {
    tenantAssets: 'Asset list',
    envList: 'Environments',
    targets: 'Targets',
    resultFile: 'Analysis report',
  };

  function start() {
    const B = root.DependencyImpactBundle;
    const R = root.DependencyImpactReport;
    const $ = id => document.getElementById(id);

    let picked = new Map();   // path in the picked folder -> File
    let added = new Map();    // file name -> File, for files outside the folder
    let current = null;       // {base, manifest}
    let bundle = null;
    let view = 'pick';
    let lastMissing = [];     // what the missing-files list shows

    function show(next) {
      view = next;
      $('pick').hidden = next !== 'pick';
      $('missing').hidden = next !== 'missing';
      $('toolbar').hidden = next !== 'report';
      if (next !== 'report') {
        $('app-root').innerHTML = '';
        document.title = 'OutSystems Dependency Impact';
      }
    }

    function message(id, text) {
      const el = $(id);
      el.textContent = text || '';
      el.hidden = !text;
    }

    function reset() {
      picked = new Map();
      added = new Map();
      current = null;
      bundle = null;
      $('folder-input').value = '';
      $('files-input').value = '';
      message('pick-error', '');
      message('missing-error', '');
      $('pick-choices').hidden = true;
      $('pick-choices').innerHTML = '';
      show('pick');
    }

    const asEntry = async f => ({ text: await f.text(), mtime: f.lastModified / 1000 });

    // ---- picking -------------------------------------------------------

    async function onPicked(list) {
      reset();
      const clean = list.map(x => ({ path: x.path.replace(/\\/g, '/').replace(/^\/+/, ''), file: x.file }))
        .filter(x => x.path);
      const top = topFolder(clean.map(x => x.path));
      for (const x of clean) picked.set(top ? x.path.slice(top.length + 1) : x.path, x.file);
      const manifests = findManifests([...picked.keys()]);
      if (!manifests.length) {
        message('pick-error', 'There is no manifest.json in this folder, so it is not one the ' +
          'outsystems-dependency-impact skill wrote. Pick outsystems-skills/outsystems-dependency-impact/' +
          '<tenant id> in your workspace. A folder from before the skill wrote a manifest cannot be ' +
          'opened here: run the skill again.');
        return;
      }
      const found = [];
      let firstError = null;
      for (const path of manifests) {
        try {
          found.push({ path, manifest: B.readManifest(await picked.get(path).text()) });
        } catch (exc) {
          firstError = firstError || (path === 'manifest.json' ? exc.message : `${path}: ${exc.message}`);
        }
      }
      if (!found.length) {
        message('pick-error', firstError);
        return;
      }
      if (found.length === 1) {
        await open(found[0]);
        return;
      }
      const box = $('pick-choices');
      box.innerHTML = '';
      const intro = document.createElement('p');
      intro.textContent = 'This folder holds more than one report. Open:';
      box.appendChild(intro);
      for (const choice of found) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn';
        const folder = choice.path.replace(/\/?manifest\.json$/, '') || '(the folder itself)';
        btn.textContent = `${choice.manifest.tenantId || 'tenant'} · ${folder}`;
        btn.addEventListener('click', () => open(choice));
        box.appendChild(btn);
      }
      box.hidden = false;
    }

    async function open(choice) {
      const slash = choice.path.lastIndexOf('/');
      current = { base: slash < 0 ? '' : choice.path.slice(0, slash), manifest: choice.manifest };
      await build(false);
    }

    // ---- reading what the manifest names -------------------------------

    async function load() {
      const m = current.manifest;
      const byKey = new Map();
      for (const [path, file] of picked) byKey.set(relativeKey(current.base, path), file);
      const files = {};
      const outside = {};
      const missing = [];
      const seen = new Set();
      async function need(path, role, record) {
        if (seen.has(path)) return;
        seen.add(path);
        const name = B.baseName(path);
        if (B.isAbsolute(path)) {
          if (added.has(name)) { outside[name] = await asEntry(added.get(name)); return; }
        } else {
          const file = byKey.get(path) || added.get(name);
          if (file) { files[path] = await asEntry(file); return; }
        }
        missing.push({ path, role, record });
      }
      for (const f of B.manifestFiles(m)) await need(f.path, f.role);
      // Every record: the .json files directly in the records folder.
      const prefix = m.impactDir ? m.impactDir + '/' : '';
      for (const [key, file] of byKey) {
        const rest = key.slice(prefix.length);
        if (key.startsWith(prefix) && !key.startsWith('../') && !rest.includes('/') && rest.endsWith('.json')) {
          files[key] = await asEntry(file);
        }
      }
      for (const rf of B.recordResultFiles(B.memoryFs(files, outside), m.impactDir)) {
        await need(rf.path, rf.role, rf.record);
      }
      return { fs: B.memoryFs(files, outside), missing };
    }

    async function build(anyway) {
      message('missing-error', '');
      let loaded;
      try {
        loaded = await load();
      } catch (exc) {
        show('pick');
        message('pick-error', `A file could not be read: ${exc.message}`);
        return;
      }
      if (loaded.missing.length && !anyway) {
        showMissing(loaded.missing);
        return;
      }
      const m = current.manifest;
      try {
        bundle = B.buildBundle({ fs: loaded.fs, impactDir: m.impactDir, tenantAssets: m.tenantAssets,
                                 envList: m.envList, tenantId: m.tenantId, targets: m.targets });
      } catch (exc) {
        show('pick');
        const lead = exc.name === 'IncompleteAssets'
          ? 'The asset list in this folder is incomplete, so the report was not built: '
          : 'The report could not be built: ';
        message('pick-error', lead + exc.message);
        return;
      }
      const summary = $('toolbar-summary');
      summary.innerHTML = '';
      for (const line of B.summaryLines(bundle)) {
        const div = document.createElement('div');
        div.textContent = line;
        summary.appendChild(div);
      }
      if (loaded.missing.length) {
        const warn = document.createElement('div');
        warn.className = 'warn';
        const one = loaded.missing.length === 1;
        warn.textContent = `${loaded.missing.length} file${one ? ' was' : 's were'} not added; ` +
          `what needs ${one ? 'it' : 'them'} reads as impact unknown.`;
        summary.appendChild(warn);
      }
      show('report');
      R.renderImpactReport($('app-root'), bundle);
    }

    function showMissing(missing) {
      lastMissing = missing;
      const list = $('missing-list');
      list.innerHTML = '';
      for (const m of missing) {
        const li = document.createElement('li');
        const role = document.createElement('span');
        role.className = 'role';
        role.textContent = ROLE_LABEL[m.role] || m.role;
        const code = document.createElement('code');
        const shown = B.isAbsolute(m.path) ? m.path : `${current.base ? current.base + '/' : ''}${m.path}`;
        code.textContent = shown;
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'btn';
        copy.textContent = 'Copy path';
        copy.addEventListener('click', () => {
          const flash = msg => { copy.textContent = msg; setTimeout(() => { copy.textContent = 'Copy path'; }, 1500); };
          if (navigator.clipboard) navigator.clipboard.writeText(m.path).then(() => flash('Copied'), () => flash('Copy failed'));
          else flash('Copy failed');
        });
        li.append(role, code, copy);
        list.appendChild(li);
      }
      $('missing-title').textContent = missing.length === 1
        ? 'One file is outside this folder' : `${missing.length} files are outside this folder`;
      show('missing');
    }

    async function onAdded(files) {
      for (const f of files) added.set(f.name, f);
      const wanted = new Set(lastMissing.map(m => B.baseName(m.path)));
      const stray = files.map(f => f.name).filter(n => !wanted.has(n));
      await build(false);
      if (view === 'missing' && stray.length) {
        message('missing-error', `${stray.join(', ')} ${stray.length === 1 ? 'is' : 'are'} not among ` +
          'the files listed above: the page matches files by name.');
      }
    }

    // ---- drag and drop -------------------------------------------------

    function readAll(reader) {
      return new Promise((resolve, reject) => {
        const out = [];
        const next = () => reader.readEntries(batch => {
          if (!batch.length) resolve(out);
          else { out.push(...batch); next(); }
        }, reject);
        next();
      });
    }

    async function walk(entry, out) {
      if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        out.push({ path: entry.fullPath, file });
      } else if (entry.isDirectory) {
        for (const child of await readAll(entry.createReader())) await walk(child, out);
      }
    }

    async function dropped(dataTransfer) {
      // Entries must be taken while the drop event is being handled.
      const entries = [...(dataTransfer.items || [])]
        .map(item => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null)).filter(Boolean);
      if (!entries.length) return [...dataTransfer.files].map(file => ({ path: file.name, file }));
      const out = [];
      for (const entry of entries) await walk(entry, out);
      return out;
    }

    function dropTarget(el) {
      el.addEventListener('dragenter', () => el.classList.add('over'));
      el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
      el.addEventListener('drop', () => el.classList.remove('over'));
    }

    document.addEventListener('dragover', e => {
      if (view === 'report') return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('drop', e => {
      if (view === 'report') return;
      e.preventDefault();
      const taking = dropped(e.dataTransfer);
      taking.then(list => {
        if (view === 'pick') return onPicked(list);
        return onAdded(list.map(x => x.file));
      }).catch(exc => message(view === 'pick' ? 'pick-error' : 'missing-error',
        `The dropped files could not be read: ${exc.message || exc}`));
    });
    dropTarget($('dropzone'));
    dropTarget($('missing-drop'));

    // ---- buttons -------------------------------------------------------

    $('choose-folder').addEventListener('click', () => $('folder-input').click());
    $('folder-input').addEventListener('change', e => {
      const files = [...e.target.files];
      if (files.length) onPicked(files.map(file => ({ path: file.webkitRelativePath || file.name, file })));
    });
    $('add-files').addEventListener('click', () => $('files-input').click());
    $('files-input').addEventListener('change', e => {
      const files = [...e.target.files];
      e.target.value = '';
      if (files.length) onAdded(files);
    });
    $('render-anyway').addEventListener('click', () => build(true));
    $('missing-restart').addEventListener('click', reset);
    $('restart').addEventListener('click', reset);
    $('save-html').addEventListener('click', () => {
      saveHtml().catch(exc => alert(`The report could not be saved: ${exc.message || exc}`));
    });

    // The stylesheet's text, for the saved file: read from the loaded sheet
    // (no request); a page opened from disk may not allow that, so it then
    // reads the same file again.
    async function cssText() {
      const link = $('viewer-css');
      try {
        return [...link.sheet.cssRules].map(r => r.cssText).join('\n');
      } catch (exc) {
        const res = await fetch(link.href);
        return res.text();
      }
    }

    async function saveHtml() {
      const html = R.standaloneHtml(bundle, await cssText());
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = R.savedFileName(bundle);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }

    show('pick');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }

  return { topFolder, relativeKey, findManifests };
});
