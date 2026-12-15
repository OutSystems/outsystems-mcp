/*
 * view.js: draws the OutSystems App Architecture report from a bundle
 * (schema 3, see build.js). This is the script of the skill's former
 * assets/template.html, unchanged but for three things: the bundle is the
 * argument instead of an injected constant, the labels name a system font
 * stack instead of the web font the template downloaded, and the empty state
 * is gone (the viewer page handles a missing bundle).
 *
 * appArchitectureView is self-contained on purpose: "Save as HTML" copies its
 * source into the saved file (Function.prototype.toString), next to the
 * report's styles and the #tpl-app markup of index.html. So it uses no
 * helper outside its own body, and its source never holds a closing script
 * tag or an HTML comment opener.
 *
 * Tenant names and descriptions go into the page through textContent only.
 */
// eslint-disable-next-line no-unused-vars
function appArchitectureView(APP_DATA) {
  'use strict';
  // Same file, same hash as the unpkg <script> tag in <head>; tried when
  // unpkg fails, is blocked, or serves a file that fails the integrity check.
  const VIS_SRI      = "sha384-yxKDWWf0wwdUj/gPeuL11czrnKFQROnLgY8ll7En9NYoXibgg3C6NK/UDHNtUgWJ";
  const VIS_FALLBACK = "https://cdn.jsdelivr.net/npm/vis-network@9.1.9/standalone/umd/vis-network.min.js";
  // The page loads no web font: graph labels use the same system stack as the CSS.
  const FACE = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

  // ============================================================
  // Boot
  // ============================================================
  const root = document.getElementById('app-root');
  root.textContent = '';
  root.appendChild(document.getElementById('tpl-app').content.cloneNode(true));
  withVis(boot);

  // Runs `then` once the graph library is available: the unpkg copy loaded
  // by <head>, else the same pinned file from jsDelivr, else without it
  // (boot() then lists the data as plain HTML).
  function withVis(then) {
    if (typeof vis !== 'undefined') return then();
    let done = false;
    const go = () => { if (!done) { done = true; then(); } };
    const s = document.createElement('script');
    s.src = VIS_FALLBACK; s.integrity = VIS_SRI; s.crossOrigin = 'anonymous';
    s.onload = go; s.onerror = go;
    document.head.appendChild(s);
    setTimeout(go, 10000);
  }

  // Small DOM helpers. App data goes in through textContent only: names and
  // descriptions come from the tenant and are not trusted HTML.
  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  }
  function byName(a, b) { return (a.n || '').toLowerCase() < (b.n || '').toLowerCase() ? -1 : 1; }
  // Primary key first, then by name: the payload's attribute order is not Studio's.
  function sortAttrs(attrs) {
    return (attrs || []).slice().sort((a, b) => (b.pk ? 1 : 0) - (a.pk ? 1 : 0) || byName(a, b));
  }
  function fkLabel(fk) {
    if (!fk) return '';
    if (fk.in === 'external') return `→ ${fk.n} (not in this app's data)`;
    if (fk.in === 'owned') return `→ ${fk.n}`;
    return `→ ${fk.n} (${fk.from || fk.in})`;
  }
  function attrType(a) {
    const bits = [a.t || '?'];
    if (a.len) bits.push(`(${a.len})`);
    return bits.join(' ');
  }
  function paramText(p) { return `${p.n}: ${p.t || '?'}${p.req ? ' *' : ''}`; }

  function boot() {
    const D = APP_DATA;
    const app = D.app;

    // ----- Header + sidebar context -----
    document.title = `${app.name} — App Architecture`;
    document.getElementById('hdr-mark').textContent = (app.name || 'A').charAt(0).toUpperCase();
    document.getElementById('hdr-name').textContent = `${app.name} — Architecture`;
    document.getElementById('hdr-sub').textContent  = app.description || app.type;
    document.getElementById('hdr-key').textContent  = `${(app.key || '').slice(0,8)} · ${app.name}`;
    // Main's revision: app.revision can be a branch's.
    const mainRev = app.mainRevision != null ? app.mainRevision : app.revision;
    document.getElementById('hdr-rev').textContent  = `r${mainRev}`;
    document.getElementById('hdr-type').textContent = app.type;
    document.getElementById('ctx-key').textContent  = `${(app.key||'').slice(0,8)}…${(app.key||'').slice(-5)}`;
    document.getElementById('ctx-type').textContent = app.type;
    document.getElementById('ctx-rev').textContent  = `r${mainRev}`;
    document.getElementById('ctx-date').textContent = app.date || '—';
    document.getElementById('ctx-inherited').textContent = (D.inheritedBuiltinCount ? `${D.inheritedCount || 0} (${D.inheritedBuiltinCount} platform, hidden)` : String(D.inheritedCount || 0));

    // ----- Dependencies that could not be fetched or are only partly
    // covered (never shown as "none") -----
    {
      const notes = [];
      if ((D.depsUnavailable || []).length)
        notes.push(`Not fetched: ${D.depsUnavailable.join(' and ')}. The Dependencies counts below leave them out; they do not mean "none".`);
      const cov = D.refsCoverage;
      const declared = cov && cov.coverage;
      if (cov && cov.source === 'context-service' && declared && declared.declared === 'merged') {
        const kinds = cov.indexedKinds && cov.indexedKinds.length ? cov.indexedKinds.join(', ') : 'no element kind';
        const rev = declared.revision == null ? ''
          : ` (revision ${declared.revision}${declared.latestRevision != null && declared.latestRevision !== declared.revision ? `, the latest is ${declared.latestRevision}` : ''})`;
        notes.push(`Libraries come from the references the server indexes for: ${kinds}, plus the modules the app declares in its stored app graph${rev}. A declared module is not proof that the app uses it.`);
      } else if (cov && cov.source === 'context-service') {
        notes.push(cov.indexedKinds && cov.indexedKinds.length
          ? `Libraries come from the references the server indexes for: ${cov.indexedKinds.join(', ')}. The list may be incomplete: a library used only through other element kinds (actions, structures, blocks, themes) can be missing, and even the indexed kinds are not proven complete.`
          : 'Libraries come from the server\'s reference index, whose coverage this server does not report: the list may be incomplete.');
      } else if (cov === undefined && D.depsSource) {
        // A bundle written before coverage was recorded: assume the worst.
        notes.push('Library coverage was not recorded for this data: the list may be incomplete. Refresh to see what the server covers.');
      }
      if (notes.length) {
        const box = document.getElementById('deps-unavailable');
        box.textContent = notes.join(' ');
        box.style.display = '';
      }
    }

    // ----- Header deployment summary (never a hardcoded "Live") -----
    {
      const envs = (D.deployments && D.deployments.envs) || [];
      const up = envs.filter(e => e.status === 'deployed');
      let summary;
      if (!D.deployments) summary = 'not fetched';
      else if (up.length) summary = up.map(e => e.n + (e.rev == null ? '' : ` r${e.rev}`)).join(' · ');
      else if (envs.length && envs.every(e => e.status === 'n/a')) summary = 'n/a (library)';
      else if (envs.length && envs.every(e => e.status === 'not-deployed')) summary = 'not deployed';
      else summary = 'unknown';
      document.getElementById('hdr-deployed').textContent = summary;
      if (up.length) document.getElementById('hdr-pulse').style.display = '';
    }

    // ----- Deployments (time-sensitive: shown with their "as of") -----
    if (D.deployments && (D.deployments.envs || []).length) {
      document.getElementById('deploy-wrap').style.display = '';
      document.getElementById('deploy-asof').textContent = `as of ${(D.deployments.fetchedAt || '').replace('T', ' ').replace('Z', ' UTC')}`;
      const block = document.getElementById('deploy-block');
      D.deployments.envs.forEach(e => {
        const row = el('div', null, 'ctx-row');
        row.appendChild(el('span', e.purpose || e.n, 'ctx-key')).title = e.n;
        let val;
        if (e.status === 'deployed') {
          const rev = e.rev == null ? 'revision unknown' : `r${e.rev}`;
          val = `${rev}${e.at ? ' · ' + e.at.slice(0, 10) : ''}${e.behind === true ? ' · behind' : e.behind ? ` · ${e.behind} behind` : ''}`;
        } else if (e.status === 'not-deployed') {
          val = 'not deployed';
        } else if (e.status === 'n/a') {
          val = 'n/a';
        } else {
          val = 'unknown';
        }
        const v = row.appendChild(el('span', val, 'ctx-val'));
        if (e.reason) v.title = e.reason;
        block.appendChild(row);
      });
    }

    // ----- Stats -----
    // Action kinds as the Context Service reports them (actionTypeStr):
    // action = ServerAction, client = ClientAction, service = ServiceAction.
    // Bundles from builds before v1.5.0 carry kind 'function', which was a
    // mislabel of client actions — treat it as 'client'.
    const kindOf = a => a.kind === 'function' ? 'client' : (a.kind || 'action');
    const actCount     = D.actions.filter(a => kindOf(a) === 'action').length;
    const clientCount  = D.actions.filter(a => kindOf(a) === 'client').length;
    const serviceCount = D.actions.filter(a => kindOf(a) === 'service').length;
    document.getElementById('stat-flows').textContent      = D.uiFlows.length;
    document.getElementById('stat-screens').textContent    = D.screens.length;
    document.getElementById('stat-actions').textContent    = actCount;
    document.getElementById('stat-client').textContent     = clientCount;
    document.getElementById('stat-entities').textContent   = D.entities.length;
    document.getElementById('stat-enums').textContent      = D.enums.length;
    document.getElementById('stat-structures').textContent = D.structures.length;
    document.getElementById('stat-roles').textContent      = D.roles.length;

    // No graph library (offline, blocked CDN, or an integrity mismatch):
    // list the same data as plain HTML so the file is still useful.
    if (typeof vis === 'undefined') {
      renderFallback(D, kindOf);
      return;
    }

    // ----- Categories + colors -----
    const depAI       = (D.deps || []).filter(d => d.cat === 'AIModel');
    const depLib      = (D.deps || []).filter(d => d.cat === 'Library');
    const inheritedEn = D.inheritedEntities || [];
    const CATS = {
      Screen:    { label: 'Screens',           color: '#FF8DA0', count: D.screens.length },
      Action:    { label: 'Server Actions',    color: '#60A5FA', count: actCount },
      Client:    { label: 'Client Actions',    color: '#A78BFA', count: clientCount },
      Service:   { label: 'Service Actions',   color: '#F59E0B', count: serviceCount },
      Entity:    { label: 'Entities (owned)',  color: '#34D399', count: D.entities.length },
      InheritedEntity: { label: 'Entities (inh.)', color: '#6EE7B7', count: inheritedEn.length },
      Enum:      { label: 'Static Enums',      color: '#14B8A6', count: D.enums.length },
      InheritedEnum: { label: 'Enums (inh.)',  color: '#5EEAD4', count: (D.inheritedEnums || []).length },
      Structure: { label: 'Structures',        color: '#22D3EE', count: D.structures.length },
      Role:      { label: 'Roles',             color: '#FB923C', count: D.roles.length },
      AIModel:   { label: 'AI Models',         color: '#FF3D52', count: depAI.length },
      Library:   { label: 'Libraries',         color: '#F472B6', count: depLib.length },
    };

    const activeCats = new Set(Object.keys(CATS));

    // Sidebar filter UI
    const filterList = document.getElementById('filter-list');
    function filterRow(list, key, m, isOn, onToggle) {
      const row = document.createElement('label');
      row.className = 'filter-row' + (isOn ? '' : ' is-off');
      row.dataset.cat = key;
      const sw = el('span', null, 'filter-swatch'); sw.style.background = m.color;
      row.appendChild(sw);
      row.appendChild(el('span', m.label, 'filter-name'));
      row.appendChild(el('span', m.count, 'filter-count'));
      if (m.title) row.title = m.title;
      // A label with no input is not focusable: give it checkbox semantics
      // and Enter / Space so the filter works from the keyboard.
      row.setAttribute('role', 'checkbox');
      row.setAttribute('aria-checked', String(isOn));
      const toggle = () => { onToggle(row); row.setAttribute('aria-checked', String(!row.classList.contains('is-off'))); };
      row.addEventListener('click', toggle);
      keyActivate(row, toggle);
      list.appendChild(row);
    }
    Object.keys(CATS).forEach(c => {
      filterRow(filterList, c, CATS[c], true, row => {
        if (activeCats.has(c)) { activeCats.delete(c); row.classList.add('is-off'); }
        else { activeCats.add(c); row.classList.remove('is-off'); }
        applyFilters();
      });
    });

    // ----- Build graph -----
    const nodes = new vis.DataSet();
    const edges = new vis.DataSet();

    // App center
    nodes.add({
      id: 'app',
      label: app.name,
      title: `${app.name} (${app.type})`,
      color: { background: '#FFFFFF', border: '#FF3D52' },
      font: { color: '#0A0A0F', size: 18, face: FACE },
      shape: 'dot', size: 38, borderWidth: 3,
      meta: { cat: 'App', type: app.type, name: app.name,
              desc: app.description || `${app.type} · rev ${app.mainRevision != null ? app.mainRevision : app.revision}` }
    });

    // Layer hubs
    const LAYERS = [
      { id: 'layer-ui',    name: 'UI Layer',    color: '#FF8DA0' },
      { id: 'layer-logic', name: 'Logic Layer', color: '#60A5FA' },
      { id: 'layer-data',  name: 'Data Layer',  color: '#34D399' },
      { id: 'layer-sec',   name: 'Security',    color: '#FB923C' },
    ];
    // Dependencies layer is only added when there is something to show.
    if ((D.deps || []).length > 0) {
      LAYERS.push({ id: 'layer-deps', name: 'Dependencies', color: '#FF3D52' });
    }
    LAYERS.forEach(L => {
      nodes.add({
        id: L.id, label: L.name, title: `${L.name} hub`,
        color: { background: '#1F1F2A', border: L.color },
        font: { color: L.color, size: 14, face: FACE, bold: true },
        shape: 'box', shapeProperties: { borderRadius: 8 },
        borderWidth: 2, margin: 10,
        meta: { cat: 'Layer', type: 'Layer', name: L.name }
      });
      edges.add({ from: 'app', to: L.id, color: { color: '#4A4A5A', opacity: 0.7 }, width: 2.5 });
    });

    // ----- UI: flows → screens -----
    const flowName = {};
    D.uiFlows.forEach(f => {
      flowName[f.key] = f.name;
      nodes.add({
        id: `flow-${f.key}`, label: f.name, title: `UI Flow: ${f.name}`,
        color: { background: '#15151E', border: '#FBBF24' },
        font: { color: '#FBBF24', size: 12, face: FACE, bold: true },
        shape: 'box', shapeProperties: { borderRadius: 6 },
        borderWidth: 2, margin: 8,
        meta: { cat: 'UIFlow', type: 'UI Flow', name: f.name }
      });
      edges.add({ from: 'layer-ui', to: `flow-${f.key}`,
                  color: { color: '#FBBF24', opacity: 0.4 }, width: 1.5 });
    });
    D.screens.forEach(s => {
      nodes.add({
        id: s.k,
        label: s.n.length > 22 ? s.n.substring(0,20)+'…' : s.n,
        title: `${s.n}\n${s.desc || ''}`,
        color: { background: '#FF8DA022', border: '#FF8DA0' },
        font: { color: '#E8E8F0', size: 10, face: FACE },
        shape: 'dot', size: 10, borderWidth: 1.5,
        meta: { cat: 'Screen', type: 'Screen', name: s.n, desc: s.desc, pub: s.pub, item: s }
      });
      const flowId = `flow-${s.flow}`;
      edges.add({ from: flowId, to: s.k,
                  color: { color: '#FF8DA0', opacity: 0.25 }, width: 0.7 });
    });

    // ----- Logic: actions grouped by kind (server / client / service) -----
    const ACTION_GROUPS = [
      { id: 'ag-action',  name: 'Server Actions',  kind: 'action',  cat: 'Action',  type: 'Server Action',  color: '#60A5FA', shape: 'dot',     size: 9 },
      { id: 'ag-client',  name: 'Client Actions',  kind: 'client',  cat: 'Client',  type: 'Client Action',  color: '#A78BFA', shape: 'diamond', size: 8 },
      { id: 'ag-service', name: 'Service Actions', kind: 'service', cat: 'Service', type: 'Service Action', color: '#F59E0B', shape: 'hexagon', size: 8 },
    ];
    const groupOf = a => ACTION_GROUPS.find(g => g.kind === kindOf(a)) || ACTION_GROUPS[0];
    ACTION_GROUPS.forEach(g => {
      const n = D.actions.filter(a => kindOf(a) === g.kind).length;
      if (n === 0) return;
      nodes.add({
        id: g.id, label: `${g.name}\n${n}`,
        color: { background: '#15151E', border: g.color },
        font: { color: g.color, size: 11, face: FACE, bold: true },
        shape: 'box', shapeProperties: { borderRadius: 6 },
        borderWidth: 2, margin: 6,
        meta: { cat: 'ActionGroup', type: g.name, name: `${g.name} (${n})` }
      });
      edges.add({ from: 'layer-logic', to: g.id,
                  color: { color: g.color, opacity: 0.4 }, width: 1.5 });
    });
    D.actions.forEach(a => {
      const g = groupOf(a);
      const color = g.color;
      nodes.add({
        id: a.k,
        label: a.n.length > 24 ? a.n.substring(0,22)+'…' : a.n,
        title: `${a.n}\n${a.desc || ''}`,
        color: { background: color + '22', border: color },
        font: { color: '#E8E8F0', size: 9.5, face: FACE },
        shape: g.shape,
        size: g.size, borderWidth: 1.2,
        meta: { cat: g.cat, type: g.type, name: a.n, desc: a.desc, pub: a.pub, item: a }
      });
      edges.add({ from: g.id, to: a.k,
                  color: { color, opacity: 0.18 }, width: 0.5 });
    });

    // ----- Data: entities, inherited entities, enums, structures -----
    const DATA_HUBS = [
      { id: 'dh-ent',  name: 'Entities\n(owned)',     color: '#34D399', items: D.entities,        cat: 'Entity',          shape: 'square'   },
      { id: 'dh-ient', name: 'Entities\n(inherited)', color: '#6EE7B7', items: inheritedEn,       cat: 'InheritedEntity', shape: 'square'   },
      { id: 'dh-enu',  name: 'Enums',                 color: '#14B8A6', items: D.enums,           cat: 'Enum',            shape: 'triangle' },
      { id: 'dh-ienu', name: 'Enums\n(inherited)',    color: '#5EEAD4', items: D.inheritedEnums || [], cat: 'InheritedEnum', shape: 'triangle' },
      { id: 'dh-str',  name: 'Structures',            color: '#22D3EE', items: D.structures,      cat: 'Structure',       shape: 'dot'      },
    ];
    DATA_HUBS.forEach(h => {
      if (h.items.length === 0) return;
      nodes.add({
        id: h.id, label: `${h.name}\n${h.items.length}`,
        color: { background: '#15151E', border: h.color },
        font: { color: h.color, size: 12, face: FACE, bold: true },
        shape: 'box', shapeProperties: { borderRadius: 6 },
        borderWidth: 2, margin: 8,
        meta: { cat: 'DataHub', type: h.name, name: `${h.name} (${h.items.length})` }
      });
      edges.add({ from: 'layer-data', to: h.id,
                  color: { color: h.color, opacity: 0.4 }, width: 1.5 });
      h.items.forEach(it => {
        // For inherited entities, surface the source module in the tooltip
        // and prefix the visible label so reviewers immediately see the
        // attribution (e.g. "[EmployeeDir_DB] Employee" — solves the
        // "no owned entities" misleading-message field-test report).
        const isInh = h.cat === 'InheritedEntity' || h.cat === 'InheritedEnum';
        const tipExtra = isInh && it.fromModule ? `\nfrom: ${it.fromModule}` : '';
        // Node ids must be unique — inherited entities can share keys with
        // owned ones in odd edge cases. Prefix to be safe.
        const nodeId = isInh ? `inh:${it.k}` : it.k;
        nodes.add({
          id: nodeId,
          label: it.n.length > 22 ? it.n.substring(0,20)+'…' : it.n,
          title: `${it.n}\n${it.desc || ''}${tipExtra}`,
          color: { background: h.color + '22', border: h.color },
          font: { color: '#E8E8F0', size: 10, face: FACE },
          shape: h.shape,
          size: (h.cat === 'Entity' || h.cat === 'InheritedEntity') ? 12 : (h.cat === 'Enum' ? 7 : 9),
          borderWidth: 1.4,
          meta: { cat: h.cat, type: h.cat, name: it.n,
                  desc: it.desc, fromModule: it.fromModule || null, item: it }
        });
        edges.add({ from: h.id, to: nodeId,
                    color: { color: h.color, opacity: 0.2 }, width: 0.6 });
      });
    });

    // ----- Security: roles -----
    D.roles.forEach(r => {
      nodes.add({
        id: r.k, label: r.n, title: `Role: ${r.n}`,
        color: { background: '#FB923C22', border: '#FB923C' },
        font: { color: '#E8E8F0', size: 11, face: FACE },
        shape: 'star', size: 14, borderWidth: 1.5,
        meta: { cat: 'Role', type: 'Role', name: r.n, desc: r.desc, pub: r.pub, item: r }
      });
      edges.add({ from: 'layer-sec', to: r.k,
                  color: { color: '#FB923C', opacity: 0.5 }, width: 1.5 });
    });

    // ----- Dependencies: AI model connections + libraries -----
    // AI model connections come from context_connections, libraries from
    // app_refs (or the outsystems-dependency-impact cache).
    const DEP_GROUPS = [
      { id: 'dg-ai',  name: 'AI Models', cat: 'AIModel', color: '#FF3D52',
        items: depAI,  shape: 'hexagon' },
      { id: 'dg-lib', name: 'Libraries', cat: 'Library', color: '#F472B6',
        items: depLib, shape: 'dot' },
    ];
    DEP_GROUPS.forEach(g => {
      if (g.items.length === 0) return;
      nodes.add({
        id: g.id, label: `${g.name}\n${g.items.length}`,
        color: { background: '#15151E', border: g.color },
        font: { color: g.color, size: 12, face: FACE, bold: true },
        shape: 'box', shapeProperties: { borderRadius: 6 },
        borderWidth: 2, margin: 8,
        meta: { cat: 'DepHub', type: g.name, name: `${g.name} (${g.items.length})` }
      });
      edges.add({ from: 'layer-deps', to: g.id,
                  color: { color: g.color, opacity: 0.4 }, width: 1.5 });
      g.items.forEach(d => {
        // Prefix id so it can't collide with screen/action/entity keys
        const nodeId = `dep:${d.k || d.n}`;
        const title = `${d.n}\nkind: ${d.kind || '?'}${d.rev ? `\nrev: ${d.rev}` : ''}`;
        nodes.add({
          id: nodeId,
          label: d.n.length > 22 ? d.n.substring(0,20)+'…' : d.n,
          title,
          color: { background: g.color + '22', border: g.color },
          font: { color: '#E8E8F0', size: 10, face: FACE },
          shape: g.shape, size: g.cat === 'AIModel' ? 13 : 10, borderWidth: 1.4,
          meta: { cat: g.cat, type: d.kind || g.name, name: d.n,
                  desc: d.rev ? `rev ${d.rev}` : '' }
        });
        edges.add({ from: g.id, to: nodeId,
                    color: { color: g.color, opacity: 0.3 }, width: 0.8 });
      });
    });

    // ----- Relationship edges (filterable; out of the physics layout) -----
    // FK: an owned entity's "<Entity> Identifier" attribute pointing at an
    // owned or inherited entity. Several attributes to the same target
    // share one edge. There are deliberately no screen → role edges: the
    // bundle carries no screen roles (the payload's list lacks the screen's
    // access mode, so it cannot say who may open a screen).
    const EDGE_CATS = {
      FK:     { label: 'Entity references (FK)', color: '#34D399', count: 0, on: true,
                title: 'Owned entity → the entity an Identifier attribute points at' },
    };
    const fkPairs = {};
    D.entities.concat(D.enums).forEach(e => {
      (e.attrs || []).forEach(a => {
        const fk = a.fk;
        if (!fk || !fk.k || (fk.in !== 'owned' && fk.in !== 'inherited')) return;
        const to = fk.in === 'owned' ? fk.k : `inh:${fk.k}`;
        if (!nodes.get(to) || to === e.k) return;
        const id = `fk:${e.k}->${to}`;
        (fkPairs[id] = fkPairs[id] || { from: e.k, to, names: [], target: fk.n, src: e.n }).names.push(a.n);
      });
    });
    Object.keys(fkPairs).forEach(id => {
      const p = fkPairs[id];
      edges.add({ id, from: p.from, to: p.to, ecat: 'FK', physics: false,
                  arrows: { to: { enabled: true, scaleFactor: 0.5 } },
                  title: `${p.src}.${p.names.join(', ')} → ${p.target}`,
                  color: { color: '#34D399', opacity: 0.75 }, width: 1.3, dashes: false });
      EDGE_CATS.FK.count++;
    });
    const edgeList = document.getElementById('edge-filter-list');
    Object.keys(EDGE_CATS).forEach(c => {
      const m = EDGE_CATS[c];
      if (m.count === 0) return;
      filterRow(edgeList, c, m, m.on, row => {
        m.on = !m.on; row.classList.toggle('is-off', !m.on); applyEdgeFilters();
      });
    });
    function applyEdgeFilters() {
      const updates = [];
      edges.forEach(e => { if (e.ecat) updates.push({ id: e.id, hidden: !EDGE_CATS[e.ecat].on }); });
      edges.update(updates);
    }
    applyEdgeFilters();

    // ----- Render -----
    const container = document.getElementById('network');
    const options = {
      autoResize: true,
      nodes: { shadow: { enabled: true, color: 'rgba(0,0,0,0.55)', size: 8, x: 0, y: 2 } },
      edges: { smooth: { enabled: true, type: 'continuous', roundness: 0.4 } },
      physics: {
        enabled: true,
        solver: 'forceAtlas2Based',
        forceAtlas2Based: {
          gravitationalConstant: -65,
          centralGravity: 0.015,
          springLength: 130,
          springConstant: 0.09,
          damping: 0.55,
          avoidOverlap: 0.7
        },
        stabilization: { iterations: 260, updateInterval: 50 },
        timestep: 0.4
      },
      interaction: { hover: true, tooltipDelay: 200, zoomView: true, dragNodes: true }
    };
    const network = new vis.Network(container, { nodes, edges }, options);
    network.once('stabilizationIterationsDone', () => {
      network.setOptions({ physics: { enabled: false } });
      network.fit({ animation: { duration: 800, easingFunction: 'easeInOutCubic' } });
    });

    // Overlay (click a node for its detail)
    const overlay = document.getElementById('overlay');
    const ovTitle = document.getElementById('ov-title');
    const ovType  = document.getElementById('ov-type');
    const ovDesc  = document.getElementById('ov-desc');
    const ovDetail = document.getElementById('ov-detail');
    const CAT_COLOR = {
      App: '#FF3D52', Layer: '#9B9BA8', UIFlow: '#FBBF24',
      Screen: '#FF8DA0', Action: '#60A5FA', Client: '#A78BFA', Service: '#F59E0B',
      ActionGroup: '#60A5FA', DataHub: '#34D399',
      Entity: '#34D399', InheritedEntity: '#6EE7B7', Enum: '#14B8A6', InheritedEnum: '#5EEAD4', Structure: '#22D3EE',
      Role: '#FB923C', AIModel: '#FF3D52', Library: '#F472B6'
    };
    network.on('click', params => {
      if (!params.nodes.length) { overlay.classList.remove('is-visible'); return; }
      const n = nodes.get(params.nodes[0]);
      const m = n.meta || {};
      const c = CAT_COLOR[m.cat] || '#9B9BA8';
      ovTitle.textContent = '';
      const dot = el('span'); dot.style.cssText = `width:8px;height:8px;border-radius:50%;background:${c};display:inline-block;`;
      ovTitle.appendChild(dot);
      ovTitle.appendChild(document.createTextNode(m.name || n.label));
      ovType.textContent = m.type || '—';
      ovDesc.textContent = m.desc || '';
      ovDetail.textContent = '';
      renderDetail(ovDetail, m);
      overlay.classList.add('is-visible');
    });

    function section(parent, title) {
      const s = parent.appendChild(el('div', null, 'ov-section'));
      s.appendChild(el('div', title, 'ov-section-title'));
      return s;
    }
    function table(parent, rows) {
      const t = parent.appendChild(el('table', null, 'ov-table'));
      rows.forEach(cells => {
        const tr = t.appendChild(el('tr'));
        cells.forEach(cell => tr.appendChild(el('td', cell)));
      });
    }
    function attrRows(attrs) {
      return sortAttrs(attrs).map(a => {
        const tags = [a.pk ? 'PK' : '', a.req ? 'mandatory' : '', fkLabel(a.fk)].filter(Boolean).join(' · ');
        return [a.n, attrType(a) + (tags ? ` — ${tags}` : '')];
      });
    }
    // A branch's revision runs in no environment: say so next to its date.
    function branchLabel(r) {
      if (!r.branch) return '';
      return r.branch.rev !== null && r.branch.rev !== undefined ? ` · branch revision ${r.branch.rev}, not main` : ' · branch, not main';
    }
    function renderDetail(box, m) {
      const it = m.item || {};
      if (m.cat === 'App') {
        const revs = (D.revisions && D.revisions.rows) || [];
        if (revs.length) {
          const s = section(box, `Recent revisions (${revs.length} of ${D.revisions.total})`);
          table(s, revs.map(r => [`r${r.rev}`, `${(r.at || '').slice(0, 10)}${r.tag ? ' · ' + r.tag : ''}${branchLabel(r)}`]));
        }
        return;
      }
      if (m.cat === 'Screen') {
        if (it.title) section(box, 'Title').appendChild(el('div', it.title, 'ov-note'));
        if (flowName[it.flow]) section(box, 'UI flow').appendChild(el('div', flowName[it.flow], 'ov-note'));
        if ((it.inputs || []).length) table(section(box, 'Input parameters'), it.inputs.map(p => [p.n, `${p.t || '?'}${p.req ? ' — mandatory' : ''}`]));
        return;
      }
      if (m.cat === 'Action' || m.cat === 'Client' || m.cat === 'Service') {
        const ins = it.in || [], outs = it.out || [];
        if (ins.length) table(section(box, 'Inputs'), ins.map(p => [p.n, `${p.t || '?'}${p.req ? ' — mandatory' : ''}${p.d ? ' · ' + p.d : ''}`]));
        if (outs.length) table(section(box, 'Outputs'), outs.map(p => [p.n, `${p.t || '?'}${p.d ? ' · ' + p.d : ''}`]));
        if (!ins.length && !outs.length && it.in) section(box, 'Signature').appendChild(el('div', 'No parameters.', 'ov-note'));
        return;
      }
      if (['Entity', 'InheritedEntity', 'Enum', 'InheritedEnum', 'Structure'].includes(m.cat)) {
        if (m.fromModule) section(box, 'Defined in').appendChild(el('div', m.fromModule, 'ov-note'));
        if ((it.attrs || []).length) table(section(box, `Attributes (${it.attrs.length})`), attrRows(it.attrs));
        if (m.cat === 'Enum' || m.cat === 'InheritedEnum') {
          const s = section(box, 'Records');
          const recs = it.records || [];
          if (it.recordsTruncatedBytes != null) s.appendChild(el('div', `Not shown: the server truncated them (${it.recordsTruncatedBytes} bytes).`, 'ov-note'));
          else if (!recs.length) s.appendChild(el('div', 'None recorded by the Context Service.', 'ov-note'));
          else {
            s.appendChild(el('div', recs.slice(0, 20).join(', ')));
            const more = (it.recordCount || recs.length) - Math.min(recs.length, 20);
            if (more > 0) s.appendChild(el('div', `… and ${more} more`, 'ov-note'));
          }
        }
        return;
      }
    }

    // ----- Filtering -----
    const searchInput = document.getElementById('search');
    searchInput.addEventListener('input', applyFilters);
    document.getElementById('filter-reset').addEventListener('click', () => {
      activeCats.clear();
      Object.keys(CATS).forEach(c => activeCats.add(c));
      document.querySelectorAll('#filter-list .filter-row').forEach(r => {
        r.classList.remove('is-off'); r.setAttribute('aria-checked', 'true');
      });
      searchInput.value = '';
      applyFilters();
    });

    function isVisibleCat(cat) {
      if (['App', 'Layer', 'UIFlow'].includes(cat)) return true;
      if (cat === 'ActionGroup') return activeCats.has('Action') || activeCats.has('Client') || activeCats.has('Service');
      if (cat === 'DataHub') return activeCats.has('Entity') || activeCats.has('InheritedEntity') || activeCats.has('Enum') || activeCats.has('InheritedEnum') || activeCats.has('Structure');
      if (cat === 'DepHub') return activeCats.has('AIModel') || activeCats.has('Library');
      return activeCats.has(cat);
    }
    function applyFilters() {
      const q = (searchInput.value || '').trim().toLowerCase();
      const updates = [];
      nodes.forEach(n => {
        const m = n.meta || {};
        const cat = m.cat;
        const isScaffold = ['App', 'Layer', 'UIFlow', 'ActionGroup', 'DataHub', 'DepHub'].includes(cat);
        const matchesCat = isVisibleCat(cat);
        const matchesSearch = !q || isScaffold || (m.name || '').toLowerCase().includes(q);
        updates.push({ id: n.id, hidden: !(matchesCat && matchesSearch) });
      });
      nodes.update(updates);
    }

    // List view: the canvas nodes are not focusable, so the same data is
    // also a text listing (every signature, attribute and record), on demand.
    const listBtn = document.getElementById('view-list');
    let listing = null;
    const setList = on => {
      if (on && !listing) {
        listing = document.querySelector('.graph-wrap').appendChild(el('div', null, 'fallback listing-view'));
        listing.setAttribute('role', 'region');
        listing.setAttribute('aria-label', 'Text listing of the app');
        listing.tabIndex = -1;
        renderListing(listing, D, kindOf);
      }
      if (listing) listing.hidden = !on;
      listBtn.setAttribute('aria-pressed', String(on));
      listBtn.textContent = on ? 'Graph' : 'List';
      if (on) listing.focus();
    };
    listBtn.addEventListener('click', () => setList(listBtn.getAttribute('aria-pressed') !== 'true'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && listing && !listing.hidden) { setList(false); listBtn.focus(); } });

    // Zoom
    document.getElementById('zoom-fit').addEventListener('click', () =>
      network.fit({ animation: { duration: 600, easingFunction: 'easeInOutCubic' } }));
    document.getElementById('zoom-in').addEventListener('click', () => {
      const s = network.getScale(); network.moveTo({ scale: s * 1.25, animation: { duration: 200 } });
    });
    document.getElementById('zoom-out').addEventListener('click', () => {
      const s = network.getScale(); network.moveTo({ scale: s * 0.8, animation: { duration: 200 } });
    });
  }

  // Enter / Space activate an element that is not a native control.
  function keyActivate(node, fn) {
    node.tabIndex = 0;
    node.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
    });
  }

  // ============================================================
  // Fallback: plain HTML listing when the graph library is missing
  // ============================================================
  function renderFallback(D, kindOf) {
    document.getElementById('filters-wrap').style.display = 'none';
    const wrap = document.querySelector('.graph-wrap');
    wrap.textContent = '';
    const box = wrap.appendChild(el('div', null, 'fallback'));
    box.id = 'fallback';
    box.appendChild(el('div',
      'The interactive graph could not load: its library (vis-network 9.1.9) comes from unpkg.com, ' +
      'with cdn.jsdelivr.net as the fallback; both are unreachable from here or served a file that ' +
      'failed the integrity check. ' +
      'The same data is listed below; open this page with internet access for the graph.',
      'fallback-banner'));
    renderListing(box, D, kindOf);
  }

  // Every item of the bundle as text, grouped like the graph's layers.
  function renderListing(box, D, kindOf) {
    function list(title, items, line) {
      if (!items.length) return;
      box.appendChild(el('h2', `${title} (${items.length})`));
      const ul = box.appendChild(el('ul'));
      items.slice().sort(byName).forEach(it => {
        const li = ul.appendChild(el('li'));
        li.appendChild(el('strong', it.n));
        const rest = line(it);
        if (rest) li.appendChild(document.createTextNode(' — ' + rest));
      });
    }
    const flows = {};
    D.uiFlows.forEach(f => { flows[f.key] = f.name; });
    list('Screens', D.screens, s => [flows[s.flow] ? `flow ${flows[s.flow]}` : '', s.desc || '',
      (s.inputs || []).length ? `inputs: ${s.inputs.map(paramText).join(', ')}` : ''].filter(Boolean).join(' · '));
    [['Server actions', 'action'], ['Client actions', 'client'], ['Service actions', 'service']].forEach(([t, k]) =>
      list(t, D.actions.filter(a => kindOf(a) === k), a => [
        (a.in || []).length ? `in: ${a.in.map(paramText).join(', ')}` : '',
        (a.out || []).length ? `out: ${a.out.map(paramText).join(', ')}` : '',
        a.desc || ''].filter(Boolean).join(' · ')));
    const attrsLine = e => sortAttrs(e.attrs).map(a => `${a.n}: ${a.t}${a.pk ? ' PK' : ''}${a.fk ? ' ' + fkLabel(a.fk) : ''}`).join(', ');
    list('Entities (owned)', D.entities, e => [attrsLine(e), e.desc || ''].filter(Boolean).join(' · '));
    list('Entities (inherited)', D.inheritedEntities || [], e => `from ${e.fromModule}`);
    list('Static entities', D.enums, e => e.recordsTruncatedBytes != null
      ? `records not shown: the server truncated them (${e.recordsTruncatedBytes} bytes)`
      : (e.records || []).slice(0, 20).join(', '));
    list('Static entities (inherited)', D.inheritedEnums || [], e => `from ${e.fromModule}`);
    list('Structures', D.structures, attrsLine);
    list('Roles', D.roles, r => r.desc || '');
    list('Dependencies', D.deps || [], d => `${d.cat === 'AIModel' ? 'AI model connection' : 'library'}${d.kind ? ' · ' + d.kind : ''}`);
  }
}
