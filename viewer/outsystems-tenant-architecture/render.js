/*
 * render.js: draws the tenant architecture view from a bundle (see build.js).
 * The view is the one the skill's former assets/template.html drew: the
 * force-directed graph, the asset-type, deployment, health and AI governance
 * filters, the detail panel, the Table and AI governance views, and the table
 * fallback when the graph library cannot load. Plain browser JavaScript.
 *
 * Everything lives inside TenantViewFactory so that "Save as HTML" can copy
 * its source into the saved file (Function.prototype.toString). Keep the
 * function free of script tags and HTML comments: the saved file inlines it.
 *
 * Network use: the graph library (vis-network 9.1.9, pinned by Subresource
 * Integrity, unpkg with a jsDelivr fallback). Nothing else.
 */
function TenantViewFactory() {
  'use strict';

  // The pinned graph library; the same file and hash from jsDelivr when
  // unpkg fails or is blocked.
  const VIS_URL      = "https://unpkg.com/vis-network@9.1.9/standalone/umd/vis-network.min.js";
  const VIS_SRI      = "sha384-yxKDWWf0wwdUj/gPeuL11czrnKFQROnLgY8ll7En9NYoXibgg3C6NK/UDHNtUgWJ";
  const VIS_FALLBACK = "https://cdn.jsdelivr.net/npm/vis-network@9.1.9/standalone/umd/vis-network.min.js";
  // Canvas text has no CSS cascade, so the fallback stack is spelled out.
  const FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  // Resolves true once `window.vis` exists: the pinned unpkg copy (the
  // page's "vis-lib" script tag, or one added here), else the same
  // pinned file from jsDelivr, else false (offline / both blocked).
  let visPromise = null;
  function loadVis() {
    if (visPromise) return visPromise;
    visPromise = new Promise(resolve => {
      let settled = false, fellBack = false;
      const done = () => { if (!settled) { settled = true; resolve(!!window.vis); } };
      const fallback = () => {
        if (window.vis) return done();
        if (fellBack) return;
        fellBack = true;
        const s = document.createElement('script');
        s.src = VIS_FALLBACK; s.integrity = VIS_SRI; s.crossOrigin = 'anonymous';
        s.onload = done; s.onerror = done;
        document.head.appendChild(s);
        setTimeout(done, 10000);
      };
      if (window.vis) return done();
      if (window.__visState === 'error') return fallback();
      let tag = document.getElementById('vis-lib');
      if (!tag) {
        tag = document.createElement('script');
        tag.id = 'vis-lib'; tag.async = true;
        tag.src = VIS_URL; tag.integrity = VIS_SRI; tag.crossOrigin = 'anonymous';
        document.head.appendChild(tag);
      }
      tag.addEventListener('load', () => window.vis ? done() : fallback());
      tag.addEventListener('error', fallback);
      setTimeout(() => window.vis ? done() : fallback(), 8000);
    });
    return visPromise;
  }

  // Draw the view for `data` (a bundle) into #app-root. `opts.summary` and
  // `opts.warnings` are the summary lines and warnings the build produced.
  function start(data, opts) {
    const root = document.getElementById('app-root');
    root.textContent = '';
    root.appendChild(document.getElementById('tpl-app').content.cloneNode(true));
    const ui = boot(data, opts || {});
    loadVis().then(ok => ok ? ui.renderGraph() : ui.graphUnavailable());
  }

  function boot(data, opts) {
    // The bundle's parts, under the names the template's injected consts
    // had. DEPLOYMENTS, HEALTH and AI may be null (not fetched); every view
    // below copes with that.
    const TENANT       = data.tenant;
    const ENVIRONMENTS = data.envs;
    const ASSETS       = data.assets;
    const DEPLOYMENTS  = data.deployments || null;
    const HEALTH       = data.health || null;
    const AI           = data.ai || null;

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    // A deployment URL comes from tool data: escaping keeps it inside the
    // attribute but would let "javascript:" through, so only an absolute
    // http(s) URL becomes a link; anything else gets no link at all.
    const safeUrl = u => {
      try {
        const p = new URL(String(u));
        return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : '';
      } catch (e) { return ''; }
    };
    const openLink = u => {
      const href = safeUrl(u);
      return href ? ` · <a href="${esc(href)}" target="_blank" rel="noopener noreferrer">open</a>` : '';
    };

    // ----- Asset type catalog -----
    // One entry per app_list `assetType` seen on real tenants. Labels are
    // the server's type names spelled out; no semantics beyond that are
    // implied (e.g. Agent and AgentDefinition are separate catalogue
    // types and are counted separately). Mirrored by ASSET_TYPE_HUBS in
    // build.js.
    const TYPES = {
      WebApplication:          { label: "Web Application",          color: "#FF3D52", hub: "Applications", tile: "apps" },
      MobileApplication:       { label: "Mobile Application",       color: "#FF8DA0", hub: "Applications", tile: "apps" },
      Workflow:                { label: "Workflow",                 color: "#34D399", hub: "Applications", tile: "apps" },
      Agent:                   { label: "Agent",                    color: "#B57BFF", hub: "AI", tile: "agents" },
      AgentDefinition:         { label: "Agent Definition",         color: "#7C3AED", hub: "AI", tile: "agents" },
      AIModelConnection:       { label: "AI Model Connection",      color: "#E94EAB", hub: "AI", tile: "ai" },
      KnowledgeBase:           { label: "Knowledge Base",           color: "#F0ABFC", hub: "AI", tile: "ai" },
      AINativeConnection:      { label: "AI-Native Connection",     color: "#818CF8", hub: "AI", tile: "ai" },
      AgentSkill:              { label: "Agent Skill",              color: "#DDD6FE", hub: "AI", tile: "ai" },
      LowCodeLibrary:          { label: "Low-Code Library",         color: "#3B82F6", hub: "Libraries", tile: "libs" },
      ExtensionLibrary:        { label: "Extension Library",        color: "#22D3EE", hub: "Libraries", tile: "libs" },
      MobileLibrary:           { label: "Mobile Library",           color: "#14B8A6", hub: "Libraries", tile: "libs" },
      ExternalLibrary:         { label: "External Library",         color: "#A3E635", hub: "Libraries", tile: "libs" },
      WidgetLibrary:           { label: "Widget Library",           color: "#FBBF24", hub: "Libraries", tile: "libs" },
      ExternalConnection:      { label: "External Connection",      color: "#FB923C", hub: "Integrations", tile: "conn" },
      MCPConnection:           { label: "MCP Connection",           color: "#FED7AA", hub: "Integrations", tile: "conn" },
      SearchServiceConnection: { label: "Search Service Connection", color: "#C2410C", hub: "Integrations", tile: "conn" },
      A2AConnection:           { label: "A2A Connection",           color: "#FDE68A", hub: "Integrations", tile: "conn" }
    };
    const HUBS = ["Applications", "AI", "Libraries", "Integrations", "Other"];
    const TILES = [
      { id: "apps",   label: "Applications", accent: "#FF3D52" },
      { id: "agents", label: "Agents",       accent: "#B57BFF" },
      { id: "ai",     label: "AI Resources", accent: "#E94EAB" },
      { id: "libs",   label: "Libraries",    accent: "#3B82F6" },
      { id: "conn",   label: "Integrations", accent: "#FB923C" },
      { id: "other",  label: "Other",        accent: "#6B6B7A" }
    ];

    // Types this template does not know render grey under their own
    // "Other" hub and tile, never silently inside a real category.
    function typeMeta(t) {
      return TYPES[t] || { label: t || "Unknown type", color: "#6B6B7A", hub: "Other", tile: "other" };
    }

    const envByKey = {};
    ENVIRONMENTS.forEach(e => { envByKey[e.key] = e; });
    const envColors = { Development: '#60A5FA', NonProduction: '#FBBF24', Production: '#34D399' };
    const envColor = e => envColors[(e || {}).purpose] || '#60A5FA';
    const envName = key => (envByKey[key] || {}).name || key;

    const depOf = k => (DEPLOYMENTS && DEPLOYMENTS.assets && DEPLOYMENTS.assets[k]) || [];
    const driftOf = k => (DEPLOYMENTS && DEPLOYMENTS.drift && DEPLOYMENTS.drift[k]) || null;
    const depStatus = key => (DEPLOYMENTS && DEPLOYMENTS.envs && DEPLOYMENTS.envs[key]) || null;
    const listedTypes = new Set((DEPLOYMENTS && DEPLOYMENTS.listedTypes) || []);
    const depIncomplete = DEPLOYMENTS
      ? ENVIRONMENTS.filter(e => (depStatus(e.key) || {}).status !== 'complete') : [];
    // Deployed assets that app_list does not list: no node, no table row of
    // their own kind, so they get a section of the table instead.
    const depUnlisted = (DEPLOYMENTS && DEPLOYMENTS.unlisted) || [];
    const unlistedIn = key => depUnlisted.filter(u => u.deps.some(d => d.env === key));
    const healthOf = k => (HEALTH && HEALTH.assets && HEALTH.assets[k]) || null;
    const healthEnvs = (HEALTH && HEALTH.envs) || {};
    const winLabel = HEALTH && HEALTH.hours
      ? (HEALTH.hours % 24 === 0 ? `${HEALTH.hours / 24}d` : `${HEALTH.hours}h`) : 'window';

    // AI governance: context_agents (Agent apps) + context_connections (AI
    // model connections), joined to assets by key. Other AI-ish types are
    // shown as "not reported by the governance source".
    const aiOn = !!(AI && AI.status === 'complete');
    const aiByKey = {};
    if (aiOn) {
      AI.agents.forEach(r => { aiByKey[r.k] = Object.assign({ kind: 'agent' }, r); });
      AI.connections.forEach(r => { aiByKey[r.k] = Object.assign({ kind: 'connection' }, r); });
    }
    const aiOf = k => aiByKey[k] || null;
    const AI_UNCOVERED_TYPES = new Set(['AgentDefinition', 'AgentSkill', 'KnowledgeBase', 'AINativeConnection', 'MCPConnection', 'SearchServiceConnection', 'A2AConnection']);
    const aiCoveredTypes = new Set((AI && AI.coveredTypes) || []);
    const isAiType = t => aiCoveredTypes.has(t) || AI_UNCOVERED_TYPES.has(t);

    const fmtTs = ts => ts ? new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—';
    const fmtIso = s => s ? String(s).slice(0, 16).replace('T', ' ') : '—';

    // ----- Header + sidebar context -----
    const tenantPrefix = (TENANT.id || "").slice(0, 8);
    const hosting = TENANT.hosting === "oscloud" ? "OS Cloud" : (TENANT.hosting || "—");
    document.getElementById('hdr-tenant').textContent = `${tenantPrefix} · ${TENANT.realm || "tenant"}`;
    document.getElementById('hdr-region').textContent = `${TENANT.region || "—"} · ${hosting}`;
    document.getElementById('hdr-envs').textContent   = `${ENVIRONMENTS.length} environment${ENVIRONMENTS.length === 1 ? "" : "s"}`;
    document.getElementById('hdr-snapshot').textContent = fmtTs(TENANT.fetched_at);

    document.getElementById('ctx-id').textContent       = `${tenantPrefix}…${(TENANT.id || "").slice(-5)}`;
    document.getElementById('ctx-hostname').textContent = TENANT.hostname || "—";
    document.getElementById('ctx-hosting').textContent  = hosting;
    document.getElementById('ctx-region').textContent   = TENANT.region || "—";
    document.getElementById('ctx-realm').textContent    = TENANT.realm || "—";
    document.getElementById('ctx-envs').textContent     = `${ENVIRONMENTS.length} (${ENVIRONMENTS.map(e => e.name).join(" · ")})`;
    document.title = `${TENANT.realm || "Tenant"} — OutSystems Architecture`;

    document.getElementById('fresh-assets').textContent = fmtTs(TENANT.fetched_at);
    document.getElementById('fresh-deploy').textContent = DEPLOYMENTS ? fmtTs(DEPLOYMENTS.fetched_at) : 'not fetched';
    document.getElementById('fresh-health').textContent = !HEALTH ? 'not fetched'
      : HEALTH.skipped ? 'skipped'
      : HEALTH.since ? `${fmtIso(HEALTH.since)} → ${fmtIso(HEALTH.to)}` : 'no reading';
    document.getElementById('fresh-ai').textContent = !AI ? 'not fetched'
      : AI.status === 'skipped' ? 'skipped' : fmtTs(AI.fetched_at);

    // ----- Counts + stat tiles (tiles sum to the total) -----
    const counts = {};
    ASSETS.forEach(a => { counts[a.t] = (counts[a.t] || 0) + 1; });
    const presentTypes = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

    const tile = (label, value, detail, accent) => `
      <div class="stat" style="--accent: ${accent}">
        <div class="stat-label">${esc(label)}</div>
        <div class="stat-value">${esc(value)}</div>
        <div class="stat-detail" title="${esc(detail)}">${esc(detail)}</div>
      </div>`;
    document.getElementById('stats').innerHTML =
      tile('Total Assets', ASSETS.length.toLocaleString(), 'Tenant catalogue (app_list)', '#FFFFFF') +
      TILES.map(t => {
        const types = presentTypes.filter(x => typeMeta(x).tile === t.id);
        if (t.id === 'other' && !types.length) return '';
        const n = types.reduce((s, x) => s + counts[x], 0);
        const detail = types.length ? types.map(x => `${typeMeta(x).label} ${counts[x]}`).join(' · ') : 'None in this tenant';
        return tile(t.label, n.toLocaleString(), detail, t.accent);
      }).join('');

    // ----- Filter state -----
    const activeTypes = new Set(presentTypes);
    let envFilter = 'all';     // 'all' | <env key> | 'drift' | 'none'
    let healthFilter = 'all';  // 'all' | 'errors' | 'noTraffic' | 'noReading'
    let aiFilter = 'all';      // 'all' | 'p:<provider>' | 'e:<entitlement>' | 'testDemo' | 'stale' | 'public' | 'uncovered'
    const searchInput = document.getElementById('search');

    function matchesEnv(a) {
      if (envFilter === 'all') return true;
      if (envFilter === 'none') return listedTypes.has(a.t) && depOf(a.k).length === 0;
      if (envFilter === 'drift') return !!driftOf(a.k);
      return depOf(a.k).some(d => d.env === envFilter);
    }
    function matchesHealth(a) {
      if (healthFilter === 'all') return true;
      const h = healthOf(a.k);
      return !!h && h.cls === healthFilter;
    }
    function matchesAi(a) {
      if (aiFilter === 'all') return true;
      const r = aiOf(a.k);
      if (aiFilter === 'uncovered') return isAiType(a.t) && !r;
      if (!r) return false;
      if (aiFilter.startsWith('p:')) return r.kind === 'connection' && r.provider === aiFilter.slice(2);
      if (aiFilter.startsWith('e:')) return r.kind === 'connection' && r.entitlement === aiFilter.slice(2);
      if (aiFilter === 'testDemo') return r.kind === 'agent' && r.testDemo;
      if (aiFilter === 'stale') return r.kind === 'agent' && r.stale;
      if (aiFilter === 'public') return r.kind === 'agent' && r.pub;
      return true;
    }
    function isVisible(a) {
      const q = (searchInput.value || '').trim().toLowerCase();
      return activeTypes.has(a.t) && (!q || (a.n || '').toLowerCase().includes(q))
        && matchesEnv(a) && matchesHealth(a) && matchesAi(a);
    }

    // Enter / Space activate an element that is not a native control
    // (filter rows, table rows), so the page works from the keyboard.
    function keyActivate(node, fn) {
      node.tabIndex = 0;
      node.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
      });
    }

    // ----- Type filter UI -----
    const filterList = document.getElementById('filter-list');
    presentTypes.forEach(t => {
      const m = typeMeta(t);
      const row = document.createElement('label');
      row.className = 'filter-row';
      row.dataset.type = t;
      row.innerHTML = `
        <span class="filter-swatch" style="background:${m.color}"></span>
        <span class="filter-name">${esc(m.label)}${TYPES[t] ? '' : ' <span class="badge off">other</span>'}</span>
        <span class="filter-count">${counts[t] || 0}</span>
      `;
      row.setAttribute('role', 'checkbox');
      row.setAttribute('aria-checked', 'true');
      const toggle = () => {
        if (activeTypes.has(t)) { activeTypes.delete(t); row.classList.add('is-off'); }
        else { activeTypes.add(t); row.classList.remove('is-off'); }
        row.setAttribute('aria-checked', String(activeTypes.has(t)));
        applyFilters();
      };
      row.addEventListener('click', toggle);
      keyActivate(row, toggle);
      filterList.appendChild(row);
    });

    // ----- Single-choice filters (deployments, health) -----
    function radioRows(container, rows, current, onPick) {
      container.innerHTML = rows.map(r => `
        <div class="filter-row radio${r.value === current ? ' is-selected' : ''}" role="radio" aria-checked="${r.value === current}" data-value="${esc(r.value)}" title="${esc(r.title || '')}">
          <span class="filter-swatch" style="background:${r.color}"></span>
          <span class="filter-name">${esc(r.label)}</span>
          ${r.badge ? `<span class="badge${r.badgeOff ? ' off' : ''}">${esc(r.badge)}</span>` : ''}
          <span class="filter-count">${r.count}</span>
        </div>`).join('');
      container.setAttribute('role', 'radiogroup');
      container.querySelectorAll('.filter-row').forEach(el => {
        const pick = () => {
          container.querySelectorAll('.filter-row').forEach(x => {
            x.classList.remove('is-selected'); x.setAttribute('aria-checked', 'false');
          });
          el.classList.add('is-selected');
          el.setAttribute('aria-checked', 'true');
          onPick(el.dataset.value);
        };
        el.addEventListener('click', pick);
        keyActivate(el, pick);
      });
    }

    const deployList = document.getElementById('deploy-list');
    const deployNote = document.getElementById('deploy-note');
    function renderDeployFilter() {
      if (!DEPLOYMENTS) {
        deployList.innerHTML = '';
        deployNote.innerHTML = 'Deployments were not fetched for this build.';
        return;
      }
      const rows = [{ value: 'all', label: 'All assets', color: '#9B9BA8', count: ASSETS.length }];
      ENVIRONMENTS.forEach(e => {
        const st = depStatus(e.key) || { status: 'skipped', reason: 'not fetched' };
        rows.push({
          value: e.key, label: `Deployed in ${e.name}`, color: envColor(e),
          count: ASSETS.filter(a => depOf(a.k).some(d => d.env === e.key)).length,
          badge: st.status === 'partial' ? 'partial' : st.status === 'skipped' ? 'not fetched' : '',
          badgeOff: st.status === 'skipped',
          title: (st.reason || `${e.purpose}: complete listing (${st.shown} deployments)`)
            + (unlistedIn(e.key).length ? `; ${unlistedIn(e.key).length} more deployed asset(s) are not in the asset list (see the Table view)` : '')
        });
      });
      rows.push({
        value: 'drift', label: 'Revision drift', color: '#FBBF24',
        count: Object.keys(DEPLOYMENTS.drift || {}).length,
        title: 'Latest revision (app_list) is ahead of the revision running in the highest environment the asset is deployed in'
      });
      rows.push({
        value: 'none', label: depIncomplete.length ? 'Not in any deployment list' : 'Not deployed anywhere',
        color: '#6B6B7A', count: ASSETS.filter(a => listedTypes.has(a.t) && !depOf(a.k).length).length,
        badge: depIncomplete.length ? 'incomplete' : ''
      });
      radioRows(deployList, rows, envFilter, v => { envFilter = v; applyFilters(); });
      deployNote.innerHTML =
        `Environment edges are drawn for the selected environment only. "Not deployed" covers ` +
        `<b>${esc([...listedTypes].map(t => typeMeta(t).label).join(', '))}</b>, the types env_apps lists: ` +
        `libraries ship inside the apps that consume them and env_apps does not list Workflows.` +
        (depIncomplete.length
          ? ` <b>${depIncomplete.length} environment list${depIncomplete.length === 1 ? ' is' : 's are'} partial or not fetched</b> ` +
            `(${esc(depIncomplete.map(e => e.name).join(', '))}), so an asset shown as not deployed may still be deployed there.`
          : '') +
        (depUnlisted.length
          ? ` <b>${depUnlisted.length} deployed asset${depUnlisted.length === 1 ? ' is' : 's are'} not in the asset list</b> ` +
            `(${esc(ENVIRONMENTS.filter(e => unlistedIn(e.key).length).map(e => `${e.name} ${unlistedIn(e.key).length}`).join(', '))}): ` +
            `env_apps lists them but they have no source-control record, so app_list does not return them (typically orphaned agent definitions) and they have no node; the Table view lists them in a section of their own.`
          : '');
    }

    const healthList = document.getElementById('health-list');
    const healthNote = document.getElementById('health-note');
    function renderHealthFilter() {
      const envKeys = Object.keys(healthEnvs);
      document.getElementById('health-title').textContent =
        envKeys.length ? `Health · ${envKeys.map(envName).join(', ')} · ${winLabel}` : 'Health';
      if (!HEALTH) {
        healthList.innerHTML = '';
        healthNote.innerHTML = 'The health overlay was not fetched for this build.';
        return;
      }
      if (HEALTH.skipped) {
        healthList.innerHTML = '';
        healthNote.innerHTML = `Health overlay skipped: ${esc(HEALTH.skipped)}.`;
        return;
      }
      const n = cls => ASSETS.filter(a => (healthOf(a.k) || {}).cls === cls).length;
      radioRows(healthList, [
        { value: 'all', label: 'All assets', color: '#9B9BA8', count: ASSETS.length },
        { value: 'errors', label: `Had errors (${winLabel})`, color: '#FF3D52', count: n('errors'),
          title: 'errors > 0, errorPercent > 0 or a lastErrorOccurred inside the window' },
        { value: 'noTraffic', label: `No traffic recorded (${winLabel})`, color: '#6B6B7A', count: n('noTraffic'),
          title: 'requests reads 0, or deployed here with no row in a result set proven complete' },
        { value: 'noReading', label: 'No reading', color: '#353548', count: n('noReading'),
          title: 'requests unavailable, or no row in a result set that was not proven complete' }
      ], healthFilter, v => { healthFilter = v; applyFilters(); });
      const lines = envKeys.map(k => {
        const s = healthEnvs[k];
        if (s.status === 'skipped') return `<b>${esc(envName(k))}</b>: skipped (${esc(s.reason)}).`;
        let t = `<b>${esc(envName(k))}</b>: ${s.status === 'complete' ? 'complete result set' : 'partial — no-traffic claims withheld (' + esc(s.reason) + ')'}.`;
        if (s.advisory) t += ` ${esc(s.advisory)}`;
        if (s.unresolved && s.unresolved.length) t += ` ${s.unresolved.length} identifier(s) unresolved.`;
        return t;
      });
      healthNote.innerHTML = lines.join('<br>') +
        `<br>app_health figures over ${esc(fmtIso(HEALTH.since))} → ${esc(fmtIso(HEALTH.to))}. ` +
        `An inventory view, not an incident view: a ${esc(winLabel)} window averages short incidents away. ` +
        `The latency score (appScore) is deliberately not shown; it is not a health verdict.`;
    }

    const aiList = document.getElementById('ai-list');
    const aiNote = document.getElementById('ai-note');
    function renderAiFilter() {
      if (!AI) { aiList.innerHTML = ''; aiNote.innerHTML = 'The AI governance data was not fetched for this build.'; return; }
      if (AI.status === 'skipped') { aiList.innerHTML = ''; aiNote.innerHTML = `AI governance skipped: ${esc(AI.reason)}.`; return; }
      const st = AI.stats;
      const onAsset = pred => ASSETS.filter(a => { const r = aiOf(a.k); return r && pred(r); }).length;
      const rows = [{ value: 'all', label: 'All assets', color: '#9B9BA8', count: ASSETS.length }];
      st.providers.forEach(p => rows.push({ value: `p:${p.name}`, label: `Provider: ${p.name}`, color: '#E94EAB',
        count: onAsset(r => r.kind === 'connection' && r.provider === p.name) }));
      ['Trial', 'Customer', 'not reported'].forEach(e => rows.push({ value: `e:${e}`, label: `Entitlement: ${e}`,
        color: e === 'Trial' ? '#FBBF24' : e === 'Customer' ? '#34D399' : '#6B6B7A',
        count: onAsset(r => r.kind === 'connection' && r.entitlement === e) }));
      rows.push({ value: 'testDemo', label: 'Agent named like test/demo', color: '#FB923C', count: onAsset(r => r.kind === 'agent' && r.testDemo),
        title: 'Name matches test, tmp, demo, sample, scratch, wip, untitled… (a heuristic)' });
      rows.push({ value: 'stale', label: `Agent not updated in ${st.staleDays}+ days`, color: '#6B6B7A', count: onAsset(r => r.kind === 'agent' && r.stale) });
      rows.push({ value: 'public', label: 'Agent marked public', color: '#60A5FA', count: onAsset(r => r.kind === 'agent' && r.pub) });
      rows.push({ value: 'uncovered', label: 'AI asset not reported by the source', color: '#353548',
        count: ASSETS.filter(a => isAiType(a.t) && !aiOf(a.k)).length,
        title: 'Agent definitions, agent skills, knowledge bases and non-model connections are not covered by context_agents / context_connections' });
      radioRows(aiList, rows, aiFilter, v => { aiFilter = v; applyFilters(); });
      aiNote.innerHTML = `${st.totalAgents} agents and ${st.totalConnections} AI model connections from context_agents / context_connections. ` +
        `These cover <b>Agent</b> apps and <b>AI model connections</b> only: agent definitions, agent skills, knowledge bases and MCP / search / A2A connections are not reported by this source.` +
        (AI.unlisted && AI.unlisted.length ? ` <b>${AI.unlisted.length}</b> indexed row(s) are not in the asset list (see the AI governance view).` : '');
    }

    renderDeployFilter();
    renderHealthFilter();
    renderAiFilter();

    document.getElementById('filter-reset').addEventListener('click', () => {
      activeTypes.clear();
      presentTypes.forEach(t => activeTypes.add(t));
      document.querySelectorAll('#filter-list .filter-row').forEach(r => {
        r.classList.remove('is-off'); r.setAttribute('aria-checked', 'true');
      });
      searchInput.value = '';
      envFilter = 'all'; healthFilter = 'all'; aiFilter = 'all';
      renderDeployFilter(); renderHealthFilter(); renderAiFilter();
      applyFilters();
    });
    searchInput.addEventListener('input', applyFilters);

    // ----- Table view (also the offline fallback) -----
    const tableView = document.getElementById('table-view');
    const healthLabel = { errors: 'had errors', traffic: 'traffic', noTraffic: 'no traffic', noReading: 'no reading' };
    function renderTable() {
      const rows = ASSETS.filter(isVisible).sort((a, b) => (a.n || '').localeCompare(b.n || ''));
      tableView.innerHTML = `
        <table class="asset-table">
          <thead><tr><th>Name</th><th>Type</th><th>Latest</th><th>Updated</th><th>Deployed in</th><th>Drift</th><th>Health (${esc(winLabel)})</th><th>AI governance</th></tr></thead>
          <tbody>${rows.map(a => {
            const m = typeMeta(a.t);
            const deps = depOf(a.k).map(d => `${esc(envName(d.env))} r${esc(d.rev)}`).join(' · ');
            const dr = driftOf(a.k);
            const h = healthOf(a.k);
            return `<tr data-key="${esc(a.k)}">
              <td>${a.n ? esc(a.n) : '<span class="dim">—</span>'}</td>
              <td><span class="swatch" style="background:${m.color}"></span>${esc(m.label)}</td>
              <td>r${esc(a.r)}</td>
              <td class="dim">${esc(a.d)}</td>
              <td>${deps || '<span class="dim">—</span>'}</td>
              <td>${dr ? `<span class="drift">r${esc(dr.deployed)} → r${esc(dr.latest)}</span>` : ''}</td>
              <td>${h ? esc(healthLabel[h.cls] || h.cls) : '<span class="dim">—</span>'}</td>
              <td>${aiCell(a)}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>
        <div class="panel-note" style="margin:10px 0 0">${rows.length} of ${ASSETS.length} assets shown.</div>
        ${unlistedTable()}`;
      tableView.querySelectorAll('tbody tr').forEach(tr => {
        const open = () => tr.dataset.unlisted ? showUnlisted(tr.dataset.key) : showAsset(tr.dataset.key);
        tr.addEventListener('click', open);
        keyActivate(tr, open);
      });
    }

    // Deployed but not in the asset list: follows the search box and the
    // environment filter, not the type / health / AI filters (no type known).
    function unlistedTable() {
      if (!depUnlisted.length) return '';
      const q = (searchInput.value || '').trim().toLowerCase();
      const rows = depUnlisted.filter(u =>
        (!q || u.n.toLowerCase().includes(q))
        && (envFilter === 'all' || u.deps.some(d => d.env === envFilter)));
      if (!rows.length) return '';
      return `
        <h3 style="font-size:13px;margin:22px 0 4px">Deployed, not in the asset list (${rows.length})</h3>
        <div class="panel-note" style="margin:0 0 8px">env_apps lists these deployments but the asset has no source-control record, so app_list does not return it (typically an orphaned agent definition). They have no node in the graph.</div>
        <table class="asset-table">
          <thead><tr><th>Name (from env_apps)</th><th>Type</th><th>Deployed in</th><th>Key</th></tr></thead>
          <tbody>${rows.map(u => `<tr data-key="${esc(u.k)}" data-unlisted="1">
              <td>${esc(u.n)}</td>
              <td>${u.t ? `<span class="swatch" style="background:${typeMeta(u.t).color}"></span>${esc(typeMeta(u.t).label)}` : '<span class="dim">not reported</span>'}</td>
              <td>${u.deps.map(d => `${esc(envName(d.env))} r${esc(d.rev)}`).join(' · ')}</td>
              <td class="dim" style="font-size:10px">${esc(u.k)}</td></tr>`).join('')}</tbody>
        </table>`;
    }

    function aiCell(a) {
      const r = aiOf(a.k);
      if (r && r.kind === 'connection') return `${esc(r.provider)} · ${esc(r.entitlement)}`;
      if (r) return [r.pub ? 'public' : '', r.testDemo ? 'test/demo name' : '', r.stale ? 'stale' : ''].filter(Boolean).map(esc).join(' · ') || 'agent';
      return aiOn && isAiType(a.t) ? '<span class="dim">not reported</span>' : '';
    }

    // ----- AI governance view -----
    const aiView = document.getElementById('ai-view');
    function renderAiView() {
      if (!AI) { aiView.innerHTML = '<div class="panel-note" style="margin:0">AI governance data was not fetched for this build.</div>'; return; }
      if (AI.status === 'skipped') { aiView.innerHTML = `<div class="panel-note" style="margin:0">AI governance skipped: ${esc(AI.reason)}.</div>`; return; }
      const st = AI.stats;
      const card = (n, l) => `<div class="ai-card"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div></div>`;
      const listed = r => r.listed ? '' : ' <span class="badge off">not in asset list</span>';
      aiView.innerHTML = `
        <div class="ai-cards">
          ${card(st.totalAgents, 'Agents (Agent apps)')}
          ${card(st.totalConnections, 'AI model connections')}
          ${card(st.trialConns, 'Trial connections')}
          ${card(st.customerConns, 'Customer connections')}
          ${card(st.unreportedEntitlementConns, 'Entitlement not reported')}
          ${card(st.testDemoAgents, 'Test/demo-named agents')}
          ${card(st.staleAgents, `Agents stale ${st.staleDays}+ days`)}
          ${card(st.publicAgents, 'Public agents')}
        </div>
        <h3>Providers</h3>
        <div class="ai-cards">${st.providers.map(p => card(p.count, p.name)).join('') || '<span class="dim">none</span>'}</div>
        <h3>AI model connections (${AI.connections.length})</h3>
        <table class="asset-table"><thead><tr><th>Name</th><th>Provider</th><th>Entitlement</th><th>Updated</th></tr></thead>
          <tbody>${AI.connections.map(c => `<tr data-key="${esc(c.k)}"><td>${esc(c.n)}${listed(c)}</td><td>${esc(c.provider)}</td><td>${esc(c.entitlement)}</td><td class="dim">${esc(c.date || '—')}</td></tr>`).join('')}</tbody></table>
        <h3>Agents (${AI.agents.length})</h3>
        <table class="asset-table"><thead><tr><th>Name</th><th>Flags</th><th>Updated</th></tr></thead>
          <tbody>${AI.agents.map(a => `<tr data-key="${esc(a.k)}"><td>${esc(a.n)}${listed(a)}</td><td>${[a.pub ? 'public' : '', a.testDemo ? 'test/demo name' : '', a.stale ? `stale ${st.staleDays}+ days` : ''].filter(Boolean).map(f => `<span class="flag">${esc(f)}</span>`).join('')}</td><td class="dim">${esc(a.date || '—')}</td></tr>`).join('')}</tbody></table>
        <div class="panel-note" style="margin:12px 0 0">Source: context_agents (asset type AIAgent) and context_connections (AI model connections), fetched ${esc(fmtTs(AI.fetched_at))}.
          Agent definitions, agent skills, knowledge bases and MCP / search / A2A connections are not covered by this source; they appear in the graph and table as "not reported".
          "Not in asset list" rows are indexed by the Context Service but absent from app_list (for example deleted assets).
          The test/demo flag is a name heuristic, not a verdict.</div>`;
      aiView.querySelectorAll('tbody tr').forEach(tr => {
        const open = () => showAsset(tr.dataset.key);
        tr.addEventListener('click', open);
        keyActivate(tr, open);
      });
    }

    // ----- Summary view: the lines the skill's report relays, and warnings -----
    const summaryView = document.getElementById('summary-view');
    const summaryLines = Array.isArray(opts.summary) ? opts.summary : [];
    const warnings = Array.isArray(opts.warnings) ? opts.warnings : [];
    function renderSummary() {
      const list = items => `<ul class="summary-list">${items.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`;
      summaryView.innerHTML = `
        <h3>Summary</h3>
        ${summaryLines.length ? list(summaryLines) : '<div class="panel-note" style="margin:0">No summary was recorded for this page.</div>'}
        ${warnings.length ? `<h3>Warnings (${warnings.length})</h3>${list(warnings)}` : ''}
        <button class="copy-btn" id="summary-copy" type="button">Copy summary</button>
        <div class="panel-note" style="margin:12px 0 0">The health figures are a ${esc(winLabel)} inventory view, not an incident view, and the latency score (appScore) is not shown: none of this is a health verdict. The test/demo flag is a name heuristic.</div>`;
      const btn = document.getElementById('summary-copy');
      btn.addEventListener('click', () => {
        const text = summaryLines.concat(warnings.map(w => `warning: ${w}`)).join('\n');
        const copied = () => { btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy summary'; }, 1500); };
        const viaSelection = () => {
          const ta = document.createElement('textarea');
          ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); copied(); } catch (e) { /* the list stays selectable */ }
          ta.remove();
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(copied, viaSelection);
        else viaSelection();
      });
    }
    if (warnings.length) {
      const note = document.getElementById('warn-note');
      note.textContent = `${warnings.length} warning${warnings.length === 1 ? '' : 's'} about this data: see the Summary view.`;
      note.hidden = false;
      document.getElementById('view-summary').textContent = `Summary (${warnings.length} warning${warnings.length === 1 ? '' : 's'})`;
    }

    let view = 'graph';
    function setView(v) {
      view = v;
      document.getElementById('view-graph').classList.toggle('is-on', v === 'graph');
      document.getElementById('view-table').classList.toggle('is-on', v === 'table');
      document.getElementById('view-ai').classList.toggle('is-on', v === 'ai');
      document.getElementById('view-summary').classList.toggle('is-on', v === 'summary');
      document.getElementById('network').hidden = v !== 'graph';
      tableView.hidden = v !== 'table';
      aiView.hidden = v !== 'ai';
      summaryView.hidden = v !== 'summary';
      document.getElementById('legend-floating').hidden = v !== 'graph';
      document.getElementById('graph-controls').hidden = v !== 'graph';
      if (v === 'table') renderTable();
      if (v === 'ai') renderAiView();
      if (v === 'summary') renderSummary();
    }
    document.getElementById('view-graph').addEventListener('click', () => setView('graph'));
    document.getElementById('view-table').addEventListener('click', () => setView('table'));
    document.getElementById('view-ai').addEventListener('click', () => setView('ai'));
    document.getElementById('view-summary').addEventListener('click', () => setView('summary'));

    // ----- Detail panel -----
    const overlay = document.getElementById('overlay');
    const ovBody = document.getElementById('ov-body');
    const graphWrap = overlay.parentElement;
    const showOverlay = () => { overlay.classList.add('is-visible'); graphWrap.classList.add('has-detail'); };
    const hideOverlay = () => { overlay.classList.remove('is-visible'); graphWrap.classList.remove('has-detail'); };
    document.getElementById('ov-close').addEventListener('click', hideOverlay);
    const row = (k, v, cls) => `<div class="overlay-row"><span class="k">${esc(k)}</span><span class="v${cls ? ' ' + cls : ''}">${v}</span></div>`;
    const METRIC_LABELS = [
      ['requests', 'Requests'], ['errors', 'Errors'], ['errorPercent', 'Error %'],
      ['responseTimeP95', 'p95 response (ms)'], ['uniqueUsers', 'Unique users'], ['lastErrorOccurred', 'Last error']
    ];

    function showAiOnly(r) {
      ovBody.innerHTML = `
        <div class="overlay-title">${esc(r.n)}</div>
        <div class="overlay-type">${r.kind === 'agent' ? 'Agent' : 'AI model connection'} · not in the asset list</div>
        ${aiRows(r)}
        <div class="overlay-note">Indexed by the Context Service but absent from app_list (for example a deleted asset), so it has no node in the graph.</div>`;
      showOverlay();
    }
    function showUnlisted(k) {
      const u = depUnlisted.find(x => x.k === k);
      if (!u) return;
      ovBody.innerHTML = `
        <div class="overlay-title">${esc(u.n)}</div>
        <div class="overlay-type">${u.t ? esc(typeMeta(u.t).label) + ' · ' : ''}Deployed · not in the asset list</div>
        ${row('Key', `<span style="font-size:9px;user-select:all">${esc(u.k)}</span>`)}
        <div class="overlay-section">Deployments</div>
        ${u.deps.map(d => row(envName(d.env), `r${esc(d.rev)} · ${esc(d.date || '—')}${openLink(d.url)}`)).join('')}
        <div class="overlay-note">env_apps lists this deployment but the asset has no source-control record, so app_list does not return it (typically an orphaned agent definition). Its latest revision and drift are unknown.</div>`;
      showOverlay();
    }
    function aiRows(r) {
      if (r.kind === 'connection') return row('Provider', esc(r.provider)) + row('Entitlement', esc(r.entitlement)) + row('Updated', esc(r.date || '—'));
      return row('Public', r.pub ? 'yes' : 'no') + row('Updated', esc(r.date || '—'))
        + row('Name heuristic', r.testDemo ? 'looks like test/demo' : '—') + row(`Stale (${AI.stats.staleDays}+ days)`, r.stale ? 'yes' : 'no');
    }

    function showAsset(k) {
      const a = ASSETS.find(x => x.k === k);
      if (!a) { const r = aiOf(k); if (r) showAiOnly(r); return; }
      const m = typeMeta(a.t);
      let html = `
        <div class="overlay-title"><span style="width:8px;height:8px;border-radius:50%;background:${m.color};display:inline-block;"></span>${esc(a.n || '—')}</div>
        <div class="overlay-type">${esc(m.label)}${TYPES[a.t] ? '' : ' (unrecognised type)'}</div>
        ${row('Latest revision', `r${esc(a.r)}`)}
        ${row('Updated', esc(a.d || '—'))}
        ${row('External', a.x ? 'Yes (Forge)' : 'No (Tenant-owned)')}
        ${row('Key', `<span style="font-size:9px;user-select:all">${esc(a.k)}</span>`)}`;

      // Deployments
      html += `<div class="overlay-section">Deployments</div>`;
      const deps = depOf(a.k);
      if (!DEPLOYMENTS) {
        html += `<div class="overlay-note">Not fetched for this build.</div>`;
      } else if (!listedTypes.has(a.t) && !deps.length) {
        html += `<div class="overlay-note">Not tracked for this type: env_apps lists ${esc([...listedTypes].map(t => typeMeta(t).label).join(', '))}. Libraries ship inside the apps that consume them.</div>`;
      } else {
        ENVIRONMENTS.forEach(e => {
          const d = deps.find(x => x.env === e.key);
          const st = (depStatus(e.key) || {}).status;
          if (d) {
            const link = openLink(d.url);
            html += row(e.name, `r${esc(d.rev)} · ${esc(d.date || '—')}${link}`);
            if (d.as) html += `<div class="overlay-note">Deployed in ${esc(e.name)} as <b>${esc(d.as)}</b> (the name at the deployed revision).</div>`;
          } else {
            html += row(e.name, st === 'complete' ? 'not deployed' : st === 'partial' ? 'not in the partial list' : 'not fetched', 'na');
          }
        });
        const dr = driftOf(a.k);
        if (dr) html += `<div class="overlay-note drift">Revision drift: latest is r${esc(dr.latest)}, ${esc(envName(dr.env))} runs r${esc(dr.deployed)}.</div>`;
      }

      // Health
      if (HEALTH && !HEALTH.skipped && Object.keys(healthEnvs).length) {
        html += `<div class="overlay-section">Health · ${esc(winLabel)} (not an incident view)</div>`;
        const h = healthOf(a.k);
        Object.keys(healthEnvs).forEach(key => {
          const s = healthEnvs[key];
          const r = h && h.by_env ? h.by_env[key] : null;
          if (s.status === 'skipped') {
            html += row(envName(key), `skipped (${esc(s.reason)})`, 'na');
          } else if (r && !r.absent) {
            html += `<div class="overlay-note"><b>${esc(envName(key))}</b></div>`;
            const requested = new Set(s.metrics || []);
            METRIC_LABELS.forEach(([f, label]) => {
              if (f in r) html += row(label, esc(r[f]));
              else html += row(label, requested.has(f) ? 'unavailable' : 'not requested', 'na');
            });
          } else if (r && r.absent) {
            html += row(envName(key), r.cls === 'noTraffic'
              ? 'no traffic recorded (deployed, no row in a complete result set)'
              : 'no reading (result set not proven complete)', 'na');
          } else {
            const deployedHere = deps.some(d => d.env === key);
            const st = (depStatus(key) || {}).status;
            // "Not deployed here" needs env_apps to be able to list the
            // type at all: a Workflow, library or knowledge base never
            // shows up there, so its absence proves nothing.
            const verdict = !listedTypes.has(a.t) ? 'no reading (deployment not tracked for this type)'
              : (!deployedHere && st === 'complete' ? 'not deployed here' : 'no reading');
            html += row(envName(key), verdict, 'na');
          }
        });
      }
      // AI governance
      if (AI && isAiType(a.t)) {
        html += `<div class="overlay-section">AI governance</div>`;
        const r = aiOf(a.k);
        if (AI.status === 'skipped') html += `<div class="overlay-note">Skipped: ${esc(AI.reason)}.</div>`;
        else if (r) html += aiRows(r);
        else html += `<div class="overlay-note">Not reported by the governance source (context_agents / context_connections cover Agent apps and AI model connections only).</div>`;
      }
      ovBody.innerHTML = html;
      showOverlay();
    }

    function showNode(node) {
      const m = node.meta || {};
      let html = `<div class="overlay-title">${esc(m.name || node.label || node.id)}</div><div class="overlay-type">${esc(m.type || '—')}</div>`;
      if (m.type === 'Environment') {
        const st = depStatus(m.key);
        html += row('Purpose', esc(m.purpose || '—')) + row('Host', esc(m.host || '—'));
        if (DEPLOYMENTS) {
          html += row('Deployments', !st ? 'not fetched'
            : st.status === 'complete' ? `${esc(st.shown)} (complete)`
            : st.status === 'partial' ? `${esc(st.shown)} of ${esc(st.total)} (partial)` : `not fetched`);
          if (st && st.reason) html += `<div class="overlay-note">${esc(st.reason)}</div>`;
          html += `<div class="overlay-note">Pick "Deployed in ${esc(m.name)}" in the sidebar to draw its edges.</div>`;
        }
      }
      ovBody.innerHTML = html;
      showOverlay();
    }

    // ----- Graph (only once vis-network has loaded) -----
    let graph = null;
    let envEdgeIds = [];

    function updateEnvEdges() {
      if (!graph) return;
      graph.edges.remove(envEdgeIds);
      envEdgeIds = [];
      const e = envByKey[envFilter];
      if (!e) return;
      const c = envColor(e);
      const add = ASSETS
        .filter(a => isVisible(a) && depOf(a.k).some(d => d.env === e.key))
        .map(a => ({ id: `envedge-${a.k}`, from: `env-${e.key}`, to: a.k, color: { color: c, opacity: 0.45 }, width: 1 }));
      graph.edges.add(add);
      envEdgeIds = add.map(x => x.id);
    }

    function applyFilters() {
      if (graph) {
        // A type box or hub with nothing visible under it is hidden too, so
        // an environment or health filter leaves only the relevant branches.
        const shownTypes = new Set();
        const updates = ASSETS.map(a => {
          const on = isVisible(a);
          if (on) shownTypes.add(a.t);
          return { id: a.k, hidden: !on };
        });
        presentTypes.forEach(t => updates.push({ id: `type-${t}`, hidden: !shownTypes.has(t) }));
        HUBS.forEach(h => {
          if (!graph.nodes.get(`hub-${h}`)) return;
          const anyOn = presentTypes.some(t => typeMeta(t).hub === h && shownTypes.has(t));
          updates.push({ id: `hub-${h}`, hidden: !anyOn });
        });
        graph.nodes.update(updates);
        updateEnvEdges();
      }
      if (view === 'table') renderTable();
    }

    function renderGraph() {
      const loading = document.getElementById('graph-loading');
      if (loading) loading.remove();
      const nodes = new vis.DataSet();
      const edges = new vis.DataSet();

      // Tenant root
      nodes.add({
        id: 'tenant',
        label: TENANT.realm || 'tenant',
        title: TENANT.hostname || 'Tenant root',
        color: { background: '#FFFFFF', border: '#FF3D52', highlight: { background: '#fff', border: '#FF3D52' } },
        font: { color: '#0A0A0F', size: 20, face: FONT },
        shape: 'dot', size: 38, borderWidth: 3,
        meta: { type: 'Tenant', name: TENANT.hostname || TENANT.realm }
      });

      // Environments
      ENVIRONMENTS.forEach(e => {
        const c = envColor(e);
        nodes.add({
          id: `env-${e.key}`,
          label: e.name,
          title: `${e.name}\n${e.host || ''}`,
          color: { background: '#0A0A0F', border: c },
          font: { color: c, size: 14, face: FONT },
          shape: 'hexagon', size: 22, borderWidth: 2,
          meta: { type: 'Environment', name: e.name, key: e.key, host: e.host, purpose: e.purpose }
        });
        edges.add({
          from: 'tenant', to: `env-${e.key}`,
          color: { color: '#3A3A4A', opacity: 0.8 }, width: 2
        });
      });

      // Category hubs (only those with assets)
      HUBS.filter(h => presentTypes.some(t => typeMeta(t).hub === h)).forEach(h => {
        nodes.add({
          id: `hub-${h}`, label: h, title: `${h} category hub`,
          color: { background: '#1F1F2A', border: '#5B5B6E' },
          font: { color: '#D8D8E0', size: 15, face: FONT, bold: true },
          shape: 'box', shapeProperties: { borderRadius: 8 },
          borderWidth: 2, margin: 10,
          meta: { type: 'Hub', name: h }
        });
        edges.add({
          from: 'tenant', to: `hub-${h}`,
          color: { color: '#4A4A5A', opacity: 0.6 }, width: 2.5
        });
      });

      // Type sub-hubs
      presentTypes.forEach(t => {
        const m = typeMeta(t);
        const c = counts[t] || 0;
        nodes.add({
          id: `type-${t}`,
          label: `${m.label}\n${c}`,
          title: `${m.label} (${c})`,
          color: { background: '#15151E', border: m.color },
          font: { color: m.color, size: 12, face: FONT, bold: true },
          shape: 'box', shapeProperties: { borderRadius: 6 },
          borderWidth: 2, margin: 8,
          meta: { type: 'AssetTypeHub', name: m.label }
        });
        edges.add({
          from: `hub-${m.hub}`, to: `type-${t}`,
          color: { color: m.color, opacity: 0.4 }, width: 1.5
        });
      });

      // Asset nodes
      ASSETS.forEach(a => {
        const m = typeMeta(a.t);
        const isExt = !!a.x;
        const dr = driftOf(a.k);
        nodes.add({
          id: a.k,
          label: a.n && a.n.length > 28 ? a.n.substring(0, 26) + '…' : (a.n || '—'),
          title: `${a.n}\n${m.label} · rev ${a.r}${dr ? `\nrevision drift: ${envName(dr.env)} runs r${dr.deployed}` : ''}`,
          color: {
            background: isExt ? '#0F0F18' : m.color + '22',
            border: dr ? '#FBBF24' : m.color,
            highlight: { background: m.color + '55', border: '#fff' }
          },
          font: { color: '#E8E8F0', size: 10, face: FONT },
          shape: 'dot',
          shapeProperties: dr ? { borderDashes: [3, 2] } : {},
          size: Math.max(6, Math.min(14, 6 + Math.log((a.r || 1) + 1) * 2)),
          borderWidth: dr ? 2 : (isExt ? 1 : 1.5),
          meta: { type: 'Asset', key: a.k }
        });
        edges.add({
          from: `type-${a.t}`, to: a.k,
          color: { color: m.color, opacity: 0.15 }, width: 0.6
        });
      });

      const container = document.getElementById('network');
      const options = {
        autoResize: true,
        nodes: { shadow: { enabled: true, color: 'rgba(0,0,0,0.5)', size: 8, x: 0, y: 2 } },
        edges: { smooth: { enabled: true, type: 'continuous', roundness: 0.4 } },
        physics: {
          enabled: true,
          solver: 'forceAtlas2Based',
          forceAtlas2Based: {
            gravitationalConstant: -55,
            centralGravity: 0.012,
            springLength: 130,
            springConstant: 0.08,
            damping: 0.55,
            avoidOverlap: 0.6
          },
          stabilization: { iterations: 220, updateInterval: 50 },
          timestep: 0.45
        },
        interaction: { hover: true, tooltipDelay: 200, zoomView: true, dragNodes: true },
        layout: { improvedLayout: true }
      };

      const network = new vis.Network(container, { nodes, edges }, options);
      graph = { network, nodes, edges };

      network.once('stabilizationIterationsDone', () => {
        network.setOptions({ physics: { enabled: false } });
        network.fit({ animation: { duration: 800, easingFunction: 'easeInOutCubic' } });
      });

      network.on('click', params => {
        if (!params.nodes.length) { hideOverlay(); return; }
        const node = nodes.get(params.nodes[0]);
        if (node.meta && node.meta.type === 'Asset') showAsset(node.meta.key);
        else showNode(node);
      });

      document.getElementById('zoom-fit').addEventListener('click', () =>
        network.fit({ animation: { duration: 600, easingFunction: 'easeInOutCubic' } })
      );
      document.getElementById('zoom-in').addEventListener('click', () => {
        const s = network.getScale();
        network.moveTo({ scale: s * 1.25, animation: { duration: 200 } });
      });
      document.getElementById('zoom-out').addEventListener('click', () => {
        const s = network.getScale();
        network.moveTo({ scale: s * 0.8, animation: { duration: 200 } });
      });
      applyFilters();
    }

    function graphUnavailable() {
      const banner = document.getElementById('banner');
      banner.textContent = 'Graph library could not load (offline or blocked CDN: unpkg.com and cdn.jsdelivr.net) — the asset table below still works, with every filter and the detail panel.';
      banner.hidden = false;
      tableView.classList.add('with-banner');
      document.getElementById('view-graph').disabled = true;
      setView('table');
    }

    return { renderGraph, graphUnavailable };
  }

  return { start, preload: loadVis };
}

if (typeof window !== 'undefined') window.TenantView = TenantViewFactory();
