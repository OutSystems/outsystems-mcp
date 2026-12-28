/* Implementation Report diagram kit.
 *
 * Draws the report's diagrams as one SVG each, in the Legacy Modernization
 * document family's palette (the same tokens report_pdf.py and the extractor's
 * report_diagrams.py use). The reporter writes the FACTS as a JSON object and
 * calls one layout; the kit owns geometry, colour and type, so every report's
 * pictures look the same.
 *
 *   <div id="d"></div>
 *   <script src="diagram-kit.js"></script>
 *   <script>DiagramKit.render("landscape", DATA, document.getElementById("d"))</script>
 *
 * Layouts: landscape, er, mapping, drilldown, sitemap, journeys, states.
 * Every label is escaped; nothing here reads the network.
 */
(function (root) {
  "use strict";

  // ---- family tokens -------------------------------------------------------
  const T = {
    ink: "#0A141E", text: "#39414A", muted: "#52606D", grey: "#80858C",
    accent: "#DB2400", rule: "#D9DEE3", panel: "#F5F7FA", header: "#F6F7F8",
    white: "#FFFFFF", track: "#E4E7EB",
  };
  // Fill and border per asset kind: the Business Spec's landscape palette.
  const KINDS = {
    app: { title: "App", fill: "#FFFFFF", stroke: "#80858C" },
    mobile: { title: "Mobile app", fill: "#E8F1FB", stroke: "#2F6FB0" },
    workflow: { title: "Workflow", fill: "#FFF4DE", stroke: "#C98A00" },
    agent: { title: "AI agent", fill: "#F1EAFB", stroke: "#7A4FC4" },
    library: { title: "Library", fill: "#E7F5EC", stroke: "#2E8B57" },
  };
  // Status and verdict marks stay inside the palette: ink = done, red = gap,
  // outline = in between, grey = no verdict. The word is always printed.
  const MARKS = {
    "implemented, tested": { text: "TESTED", fill: T.ink, color: T.white, stroke: T.ink },
    // "Implemented, not tested" covers PARTIAL / NOT TESTED / NOT OBSERVABLE
    // verdicts, so its mark says only what is known: it is built.
    "implemented, not tested": { text: "IMPLEMENTED", fill: T.white, color: T.ink, stroke: T.ink },
    changed: { text: "CHANGED", fill: T.white, color: T.accent, stroke: T.accent },
    partial: { text: "PARTIAL", fill: T.white, color: T.accent, stroke: T.accent, dash: true },
    deferred: { text: "DEFERRED", fill: T.white, color: T.muted, stroke: T.grey },
    "not built": { text: "NOT BUILT", fill: T.accent, color: T.white, stroke: T.accent },
    pass: { text: "PASS", fill: T.ink, color: T.white, stroke: T.ink },
    fail: { text: "FAIL", fill: T.accent, color: T.white, stroke: T.accent },
    "not observable": { text: "NOT OBSERVABLE", fill: T.white, color: T.muted, stroke: T.grey },
    "not tested": { text: "NOT TESTED", fill: T.white, color: T.muted, stroke: T.grey },
    "not read": { text: "NOT READ", fill: T.white, color: T.muted, stroke: T.grey, dash: true },
    static: { text: "STATIC", fill: T.white, color: T.ink, stroke: T.ink },
    new: { text: "NEW", fill: T.accent, color: T.white, stroke: T.accent },
    service: { text: "SERVICE", fill: T.white, color: T.ink, stroke: T.grey },
    captured: { text: "◉ CAPTURED", fill: T.panel, color: T.ink, stroke: T.rule },
  };
  const FONT = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif';
  const MONO = 'Menlo, "DejaVu Sans Mono", "Liberation Mono", Courier, monospace';
  const W = 900;
  const M = 32; // outer margin
  // Kit pictures print in the flow of an A4 portrait page (report_pdf.py: 174
  // mm of content width, the image capped at 225 mm tall so its heading fits
  // above it). A 900 px picture prints at 0.548 pt/px, so 11 px is the smallest
  // type that stays at 6 pt. Up to MAX_H px tall the height cap leaves that
  // scale alone (1150 px x 0.548 = 630 pt = 222 mm); a taller picture prints
  // smaller: split it instead. test_report_pdf_pages.py checks the boundary.
  const MIN_TYPE = 11;
  const MAX_H = 1150;

  // ---- text ----------------------------------------------------------------
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let _ctx;
  function measure(text, size, weight, mono) {
    if (!_ctx) _ctx = document.createElement("canvas").getContext("2d");
    _ctx.font = `${weight || 400} ${size}px ${mono ? MONO : FONT}`;
    return _ctx.measureText(String(text == null ? "" : text)).width;
  }
  // Shorten rather than shrink: never draw text below MIN_TYPE px.
  function fit(text, max, size, weight, mono) {
    let s = String(text == null ? "" : text);
    if (measure(s, size, weight, mono) <= max) return s;
    while (s.length > 1 && measure(s + "…", size, weight, mono) > max) s = s.slice(0, -1);
    return s + "…";
  }
  function txt(x, y, s, o) {
    o = o || {};
    const size = Math.max(o.size || 13, MIN_TYPE);
    const label = o.max ? fit(s, o.max, size, o.weight, o.mono) : String(s == null ? "" : s);
    return `<text x="${x}" y="${y}" font-family='${o.mono ? MONO : FONT}' font-size="${size}"` +
      ` font-weight="${o.weight || 400}" fill="${o.color || T.text}"` +
      (o.anchor ? ` text-anchor="${o.anchor}"` : "") +
      (o.spacing ? ` letter-spacing="${o.spacing}"` : "") +
      (o.italic ? ` font-style="italic"` : "") +
      ` xml:space="preserve">${esc(label)}</text>`;
  }
  const up = (s) => String(s == null ? "" : s).toUpperCase();

  // ---- data problems -------------------------------------------------------
  // A reference to an id the data doesn't define, or a status outside the
  // report's vocabulary, is never dropped silently: it is logged and printed
  // in red under the picture, so the screenshot itself shows what to fix.
  let _problems = [];
  function problem(msg) {
    if (_problems.includes(msg)) return;
    _problems.push(msg);
    if (typeof console !== "undefined") console.warn("DiagramKit: " + msg);
  }

  // A supplied status, lower-cased, checked against the vocabulary before
  // anything reads it: a misspelling ("not bulit") is reported and comes back
  // as "unknown", so it can never pass for built.
  function statusOf(item, what) {
    const st = String((item && item.status) || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!st || MARKS[st]) return st;
    problem(`${what} has an unknown status "${item.status}": use one of ${Object.keys(MARKS).join(", ")}`);
    return "unknown";
  }

  // ---- shapes --------------------------------------------------------------
  function rect(x, y, w, h, o) {
    o = o || {};
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.r == null ? 0 : o.r}"` +
      ` fill="${o.fill || "none"}" stroke="${o.stroke || "none"}" stroke-width="${o.sw || 1}"` +
      (o.dash ? ` stroke-dasharray="${o.dash === true ? "5 4" : o.dash}"` : "") +
      (o.shadow ? ` filter="url(#dk-shadow)"` : "") + "/>";
  }
  function line(pts, o) {
    o = o || {};
    const d = pts.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");
    return `<path d="${d}" fill="none" stroke="${o.color || T.text}" stroke-width="${o.sw || 1.4}"` +
      (o.dash ? ` stroke-dasharray="${o.dash === true ? "6 5" : o.dash}"` : "") +
      (o.arrow ? ` marker-end="url(#dk-arrow)"` : "") +
      (o.arrowStart ? ` marker-start="url(#dk-arrow-start)"` : "") + "/>";
  }
  // A label in a white pill, centred on (x, y): edge labels never sit on the line.
  function labelPill(x, y, lines, o) {
    o = o || {};
    lines = [].concat(lines).filter((l) => l !== "" && l != null);
    if (!lines.length) return "";
    const size = o.size || 11;
    const w = Math.max(...lines.map((l) => measure(l, size, 600))) + 18;
    const h = lines.length * (size + 4) + 8;
    let s = rect(x - w / 2, y - h / 2, w, h, { r: 8, fill: T.white, stroke: o.stroke || T.rule });
    lines.forEach((l, i) => {
      s += txt(x, y - h / 2 + 4 + (i + 1) * (size + 4) - 4, l, { size, weight: 600, color: o.color || T.text, anchor: "middle" });
    });
    return s;
  }
  function pillW(text, size) { return measure(text, size || 11, 700) + 14; }
  // A status / verdict / badge mark; returns [svg, width].
  function mark(x, y, key, o) {
    o = o || {};
    let m = MARKS[String(key).toLowerCase()];
    if (!m) {
      problem(`unknown status or badge "${key}": use one of ${Object.keys(MARKS).join(", ")}`);
      m = { text: up(key), fill: T.white, color: T.accent, stroke: T.accent, dash: true };
    }
    const size = o.size || 11;
    const w = pillW(m.text, size) + 0.4 * m.text.length;
    const h = size + 8;
    const s = rect(x, y, w, h, { r: h / 2, fill: m.fill, stroke: m.stroke, dash: m.dash ? "3 2" : null }) +
      txt(x + w / 2, y + h - 5.5, m.text, { size, weight: 700, color: m.color, anchor: "middle", spacing: 0.4 });
    return [s, w];
  }
  // A chip: a light rounded label (entity names, facts).
  function chip(x, y, text, o) {
    o = o || {};
    const size = o.size || 11;
    const w = measure(text, size, o.weight || 500, o.mono) + 16;
    const h = size + 10;
    return [rect(x, y, w, h, { r: h / 2, fill: o.fill || T.panel, stroke: o.stroke || T.rule, dash: o.dash }) +
      txt(x + 8, y + h - 7, text, { size, weight: o.weight || 500, color: o.color || T.text, mono: o.mono }), w];
  }
  // An app's monogram tile: initials on ink. Apps are told apart by name and
  // tag, not by hue, so the family palette stays the only palette.
  function initials(name) {
    const clean = String(name).replace(/[^\p{L}\p{N}\s_\-]/gu, " ");
    const words = clean.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").split(/[\s_\-]+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || String(name)).slice(0, 2)).toUpperCase();
  }
  function tile(x, y, size, label, o) {
    o = o || {};
    return rect(x, y, size, size, { r: size * 0.22, fill: o.fill || T.ink, stroke: o.stroke || "none" }) +
      txt(x + size / 2, y + size / 2 + size * 0.14, label, {
        size: Math.max(MIN_TYPE, size * 0.36), weight: 700, color: o.color || T.white, anchor: "middle",
      });
  }
  function bar(x, y, w, pct, o) {
    o = o || {};
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    return rect(x, y, w, 5, { r: 2.5, fill: T.track }) + (p ? rect(x, y, (w * p) / 100, 5, { r: 2.5, fill: o.color || T.ink }) : "");
  }
  const pctOf = (done, total) => (total ? Math.round((100 * done) / total) : 0);

  // ---- shared parts --------------------------------------------------------
  // Header: accent top bar, monogram tile, eyebrow, title, subtitle, stat card.
  function header(d, glyph) {
    let s = rect(0, 0, W, 6, { fill: T.accent });
    s += tile(M, 34, 56, glyph || "OS");
    const SW = 210, tmax = W - 2 * M - 74 - (d.stat ? SW + 16 : 0);
    s += txt(M + 74, 50, up(d.eyebrow || ""), { size: 11.5, weight: 700, color: T.muted, spacing: 1.4, max: tmax });
    s += txt(M + 74, 80, d.title || "", { size: measure(d.title || "", 26, 700) <= tmax ? 26 : 21, weight: 700, color: T.ink, max: tmax });
    if (d.subtitle) s += txt(M + 74, 104, d.subtitle, { size: 13, color: T.muted, max: tmax });
    if (d.stat) {
      const x = W - M - SW, y = 30;
      s += rect(x, y, SW, 74, { r: 12, fill: T.white, stroke: T.rule, shadow: true });
      s += txt(x + 16, y + 38, d.stat.value, { size: 26, weight: 700, color: T.ink });
      const vw = measure(d.stat.value, 26, 700);
      const lab = [].concat(d.stat.label || []);
      lab.slice(0, 2).forEach((l, i) => { s += txt(x + 26 + vw, y + 26 + i * 15, l, { size: 11, color: T.muted, max: SW - 42 - vw }); });
      if (d.stat.pct != null) s += bar(x + 16, y + 54, SW - 32, d.stat.pct);
    }
    return s;
  }
  // The legend wraps onto more lines at the portrait width; the lines it adds
  // are counted into the picture's height by svg() (_legendExtra).
  let _legendExtra = 0;
  function legend(y, items, source) {
    // items: [{kind:"edge"|"dash"|"mark"|"swatch", label, key?, fill?, stroke?}]
    let x = M, s = "";
    const y0 = y;
    items.forEach((it) => {
      const iw = (it.kind === "mark" ? mark(0, 0, it.key)[1] + 8 : it.kind === "swatch" ? 26 : 40) + measure(it.label, 11.5) + 28;
      if (x > M && x + iw - 28 > W - M) { x = M; y += 26; }
      if (it.kind === "edge" || it.kind === "dash") {
        s += line([[x, y], [x + 30, y]], { arrow: true, dash: it.kind === "dash", color: T.text });
        x += 40;
      } else if (it.kind === "mark") {
        const [m, w] = mark(x, y - 9, it.key);
        s += m; x += w + 8;
      } else if (it.kind === "swatch") {
        s += rect(x, y - 7, 18, 14, { r: 3, fill: it.fill, stroke: it.stroke, dash: it.dash });
        x += 26;
      }
      s += txt(x, y + 4, it.label, { size: 11.5, color: T.muted });
      x += measure(it.label, 11.5) + 28;
    });
    if (source) {
      if (x > M && measure(source, 11) > W - M - x - 10) { y += 24; }
      s += txt(W - M, y + 4, source, { size: 11, color: T.grey, anchor: "end", max: W - 2 * M });
    }
    _legendExtra += y - y0;
    return s;
  }
  function panel(x, y, w, h, title, o) {
    o = o || {};
    let s = rect(x, y, w, h, { r: 16, fill: T.white, stroke: T.rule, shadow: true, dash: o.dash });
    if (title) {
      s += tile(x + 18, y + 16, 26, o.glyph || initials(title), { fill: o.tileFill, color: o.tileColor });
      s += txt(x + 54, y + 34, title, { size: 15, weight: 700, color: T.ink, max: w - 72 - (o.noteW || 0) });
      if (o.note) s += txt(x + 54 + measure(title, 15, 700) + 12, y + 34, o.note, { size: 12, color: T.muted, max: w - 90 - measure(title, 15, 700) });
    }
    return s;
  }
  function defs() {
    return `<defs>
<marker id="dk-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${T.accent}"/></marker>
<marker id="dk-arrow-start" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${T.accent}"/></marker>
<pattern id="dk-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="${T.rule}"/></pattern>
<filter id="dk-shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#0A141E" flood-opacity="0.07"/></filter>
</defs>`;
  }
  function svg(h, body) {
    h += _legendExtra;
    if (_problems.length) {
      body += line([[M, h + 4], [W - M, h + 4]], { color: T.accent, sw: 1 });
      body += txt(M, h + 24, "CHECK THE DATA", { size: 11, weight: 700, color: T.accent, spacing: 1.2 });
      _problems.forEach((p, i) => { body += txt(M, h + 44 + i * 18, "• " + p, { size: 12, color: T.accent, max: W - 2 * M }); });
      h += 52 + _problems.length * 18;
    }
    if (h > MAX_H && typeof console !== "undefined") {
      console.warn(`DiagramKit: picture is ${Math.ceil(h)} px tall (over ${MAX_H}); it prints smaller than 6 pt. Split it.`);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Math.ceil(h)}" viewBox="0 0 ${W} ${Math.ceil(h)}">` +
      defs() + rect(0, 0, W, Math.ceil(h), { fill: T.white }) + rect(0, 0, W, Math.ceil(h), { fill: "url(#dk-dots)" }) + body + "</svg>";
  }

  // ---- 1. app landscape ----------------------------------------------------
  // d: {eyebrow,title,subtitle,stat, personas:[{name,uses?:[appId]}], personasNote,
  //     waves:[{name,label,apps:[id]}], apps:[{id,name,kind,revision,subtitle,done,total,
  //     entities:[],screens,tests,status}], refs:[{from,to,label,weak,unconfirmed}],
  //     libraries:[{name,version,subtitle,usedBy:[id],facts:[[label,value]]}], source}
  function landscape(d) {
    const apps = d.apps || [];
    const byId = Object.fromEntries(apps.map((a) => [a.id, a]));
    const idCount = {};
    apps.forEach((a) => { idCount[a.id] = (idCount[a.id] || 0) + 1; });
    Object.entries(idCount).filter(([, n]) => n > 1).forEach(([id, n]) => {
      problem(`${n} apps have the id "${id}"; only the last one is drawn`);
    });
    const statusById = Object.fromEntries(apps.map((a) => [a.id, statusOf(a, `app "${a.name || a.id}"`)]));
    const waves = (d.waves && d.waves.length) ? d.waves : [{ name: "", apps: apps.map((a) => a.id) }];
    // Rows: one row when it fits (PER_ROW cards), else one row per wave, a wave of
    // more than PER_ROW split into rows of PER_ROW, and apps no wave names last.
    // as many cards per row as stay at least 240 px wide (two at the portrait width)
    const gapFor = (d.refs || []).length ? 128 : 74;
    const PER_ROW = Math.max(1, Math.floor((W - 2 * M - 40 + gapFor) / (240 + gapFor)));
    const chunk = (ids) => { const out = []; for (let i = 0; i < ids.length; i += PER_ROW) out.push(ids.slice(i, i + PER_ROW)); return out; };
    const placed = new Set();
    const waveIds = waves.map((w) => (w.apps || []).filter((id) => {
      if (!byId[id]) { problem(`wave "${w.name || ""}" names app "${id}", which is not in apps`); return false; }
      if (placed.has(id)) return false;
      placed.add(id); return true;
    }));
    const unplaced = apps.map((a) => a.id).filter((id) => !placed.has(id));
    const order = waveIds.flat().concat(unplaced);
    const rows = order.length <= PER_ROW ? [order] : waveIds.concat([unplaced]).flatMap(chunk).filter((r) => r.length);
    const perRow = Math.max(...rows.map((r) => r.length));
    const gap = (d.refs || []).length ? 128 : 74;
    const cardW = Math.min(300, (W - 2 * M - 40 - gap * (perRow - 1)) / perRow);
    const cardH = 230;
    let y = 140, s = "";
    s += header(d, "AL");

    // personas
    const personas = d.personas || [];
    let px = W / 2 - personas.reduce((t, p) => t + measure(p.name, 13, 700) + 66, 0) / 2;
    const pos = {};
    personas.forEach((p) => {
      const w = measure(p.name, 13, 700) + 56;
      s += rect(px, y, w, 36, { r: 18, fill: T.white, stroke: T.rule, shadow: true });
      s += tile(px + 6, y + 6, 24, initials(p.name));
      s += txt(px + 38, y + 23, p.name, { size: 13, weight: 700, color: T.ink });
      pos[p.name] = px + w / 2;
      px += w + 10;
    });
    if (d.personasNote) s += txt(px + 8, y + 23, d.personasNote, { size: 12, color: T.muted, italic: true, max: W - M - px - 8 });
    y += 36;

    // Which row and column each app sits in, then every reference's lane:
    // references between neighbours run card to card; the others take a lane
    // in the gap under a row (one lane each), and that gap grows to hold them.
    const rowOf = {}, colOf = {};
    rows.forEach((r, ri) => r.forEach((id, ci) => { rowOf[id] = ri; colOf[id] = ci; }));
    const lanes = rows.map(() => 0);
    const sideTaken = new Set(); // one card-to-card route per neighbouring pair
    const refs = (d.refs || []).filter((r) => {
      if (rowOf[r.from] === undefined || rowOf[r.to] === undefined) { problem(`reference ${r.from} → ${r.to} names an app that is not in apps`); return false; }
      return true;
    }).map((r) => {
      const ra = rowOf[r.from], rb = rowOf[r.to];
      const pair = [r.from, r.to].sort().join(" ");
      if (ra === rb && Math.abs(colOf[r.from] - colOf[r.to]) === 1 && !r.weak && !sideTaken.has(pair)) {
        sideTaken.add(pair);
        return { r, kind: "side" };
      }
      // a second reference between the same neighbours takes a lane under the row
      const g = ra === rb ? ra : Math.min(ra, rb);
      const out = { r, kind: ra === rb ? "under" : "cross", gap: g, lane: lanes[g]++ };
      // spanning more than one row: a second lane above the target's row
      if (Math.abs(ra - rb) > 1) { out.gap2 = Math.max(ra, rb) - 1; out.lane2 = lanes[out.gap2]++; }
      return out;
    });
    // Persona routes: one arrow per app a persona `uses` (any row), and none
    // at all without `uses`: an arrow claims access somebody verified. A NOT
    // BUILT app, or one whose status is unknown, gets no arrow: nobody can use
    // what wasn't built. Each persona runs along its own lane under the pills,
    // and an app in a lower row is reached through the lane above its row.
    const built = (id) => !["not built", "unknown"].includes(statusById[id]);
    const routes = [];
    personas.forEach((p, pi) => [].concat(p.uses || []).forEach((id) => {
      if (!byId[id]) { problem(`persona "${p.name}" uses "${id}", which is not in apps`); return; }
      if (!built(id)) return;
      const route = { p, pi, id, row: rowOf[id] };
      if (route.row > 0) route.lane = lanes[route.row - 1]++;
      routes.push(route);
    }));
    const routed = [...new Set(routes.map((r) => r.pi))];
    const pLane = (pi) => y + 16 + routed.indexOf(pi) * 10;
    const gapBelow = (ri) => Math.max(120, 34 + lanes[ri] * 30 + 26);
    // card positions
    const boxes = {};
    const rowTop = [];
    let cy = y + Math.max(90, 16 + routed.length * 10 + 34);
    rows.forEach((r, ri) => {
      const total = r.length * cardW + (r.length - 1) * gap;
      let cx = (W - total) / 2;
      r.forEach((id) => { boxes[id] = { x: cx, y: cy, w: cardW, h: cardH }; cx += cardW + gap; });
      rowTop.push(cy);
      cy += cardH + gapBelow(ri);
    });

    // persona arrows: down from the pill to the persona's own lane, along it,
    // and into each app it uses; the drops into one card sit apart, one per persona
    const laneY = (g, k) => rowTop[g] + cardH + 34 + k * 30;
    const above = (r) => Object.values(boxes).filter((o) => o.y < rowTop[r]);
    routes.forEach(({ p, pi, id, row, lane }) => {
      const b = boxes[id], k = routed.indexOf(pi);
      const off = Math.max(-b.w / 2 + 24, Math.min(b.w / 2 - 24, (k - (routed.length - 1) / 2) * 16));
      const tx = b.x + b.w / 2 + off, py = pLane(pi), sx = pos[p.name];
      let pts;
      if (row === 0) pts = [[sx, y], [sx, py], [tx, py], [tx, b.y - 2]];
      else {
        // down a gutter no card above the target's row sits in
        const free = (x) => !above(row).some((o) => x > o.x - 26 && x < o.x + o.w + 26);
        const cands = [b.x - gap / 2 + k * 6, b.x + b.w + gap / 2 - k * 6, 14 + k * 6, W - 14 - k * 6];
        const gx = cands.find((c) => c >= 8 && c <= W - 8 && free(c)) ?? cands[2];
        const ly = laneY(row - 1, lane);
        pts = [[sx, y], [sx, py], [gx, py], [gx, ly], [tx, ly], [tx, b.y - 2]];
      }
      s += line(pts.filter((q, j) => !j || q[0] !== pts[j - 1][0] || q[1] !== pts[j - 1][1]), { color: T.grey, arrow: true });
    });

    s += "<!--DK-LIB-LINES-->";
    // wave frames
    waves.forEach((w, wi) => {
      const ids = waveIds[wi];
      if (!ids.length || !w.name) return;
      const bx = ids.map((id) => boxes[id]);
      const x0 = Math.min(...bx.map((b) => b.x)) - 22, x1 = Math.max(...bx.map((b) => b.x + b.w)) + 22;
      const y0 = Math.min(...bx.map((b) => b.y)) - 30, y1 = Math.max(...bx.map((b) => b.y + b.h)) + 22;
      s += rect(x0, y0, x1 - x0, y1 - y0, { r: 18, fill: "none", stroke: T.rule, dash: "6 5", sw: 1.2 });
      const label = up(w.name), sub = w.label || "";
      const lw = measure(label, 11, 700) + (sub ? measure(sub, 11) + 10 : 0) + 22;
      s += rect(x0 + 14, y0 - 12, lw, 24, { r: 12, fill: T.ink });
      s += txt(x0 + 25, y0 + 4, label, { size: 11, weight: 700, color: T.white, spacing: 0.8 });
      if (sub) s += txt(x0 + 35 + measure(label, 11, 700), y0 + 4, sub, { size: 11, color: "#C9CED4" });
    });

    // references between cards
    let underSvg = "";
    refs.forEach(({ r, kind, gap: g, lane: k, gap2, lane2 }) => {
      const a = boxes[r.from], b = boxes[r.to];
      const dashed = !!(r.weak || r.unconfirmed);
      if (kind === "side") {
        const leftToRight = a.x < b.x;
        const yy = a.y + 70;
        const x0 = leftToRight ? a.x + a.w : a.x, x1 = leftToRight ? b.x : b.x + b.w;
        s += line([[x0, yy], [x1, yy]], { arrow: true, dash: r.unconfirmed });
        const lab = [].concat(r.label || []).map((l) => fit(l, gap + 30, 11, 600));
        s += labelPill((x0 + x1) / 2, yy, lab, { stroke: T.rule });
      } else if (kind === "cross") {
        const top = a.y < b.y ? a : b, bot = a.y < b.y ? b : a;
        const x0 = top.x + top.w / 2 + 30, x1 = bot.x + bot.w / 2 + 30;
        const yy = laneY(g, k);
        let pts = [[x0, top.y + top.h], [x0, yy], [x1, yy], [x1, bot.y]];
        if (gap2 !== undefined) {
          // down a gutter no card in the rows between sits in
          const y2 = laneY(gap2, lane2);
          const between = Object.values(boxes).filter((o) => o.y > top.y && o.y < bot.y);
          const free = (x) => !between.some((o) => x > o.x - 26 && x < o.x + o.w + 26);
          const gx = [x1, bot.x - gap / 2, bot.x + bot.w + gap / 2, 26, W - 26].find((x) => x >= 14 && x <= W - 14 && free(x)) ?? 26;
          pts = [[x0, top.y + top.h], [x0, yy], [gx, yy], [gx, y2], [x1, y2], [x1, bot.y]];
        }
        s += line(a.y < b.y ? pts : pts.slice().reverse(), { arrow: true, arrowStart: !!r.weak, dash: dashed });
        s += labelPill((pts[1][0] + pts[2][0]) / 2, yy, [].concat(r.label || []));
      } else {
        // drawn after the library arrows so their labels stay on top
        const yy = laneY(g, k);
        const xa = a.x + a.w * 0.2, xb = b.x + b.w * 0.8;
        underSvg += line([[xa, a.y + a.h + 2], [xa, yy], [xb, yy], [xb, b.y + b.h + 2]], {
          dash: dashed, arrow: true, arrowStart: !!r.weak, color: dashed ? T.grey : T.text,
        });
        underSvg += labelPill((xa + xb) / 2, yy, [].concat(r.label || []));
      }
    });

    // cards
    order.forEach((id) => {
      const a = byId[id], b = boxes[id];
      const kind = KINDS[a.kind] || KINDS.app;
      const notBuilt = statusById[id] === "not built";
      s += rect(b.x, b.y, b.w, b.h, { r: 14, fill: kind.fill, stroke: notBuilt ? T.accent : kind.stroke, shadow: !notBuilt, dash: notBuilt });
      s += rect(b.x + 14, b.y, b.w - 28, 4, { fill: notBuilt ? T.accent : T.ink });
      s += tile(b.x + 16, b.y + 20, 38, initials(a.name), { fill: notBuilt ? T.white : T.ink, color: notBuilt ? T.accent : T.white, stroke: notBuilt ? T.accent : null });
      const revW = a.revision ? pillW("r" + String(a.revision).replace(/^r/, ""), 11) + 6 : 0;
      const nameMax = b.w - 80 - revW;
      s += txt(b.x + 64, b.y + 36, a.name, { size: measure(a.name, 16, 700) <= nameMax ? 16 : 14, weight: 700, color: T.ink, max: nameMax });
      if (a.subtitle) s += txt(b.x + 64, b.y + 54, a.subtitle, { size: 11.5, color: T.muted, max: b.w - 80 });
      if (a.revision) {
        const r = "r" + String(a.revision).replace(/^r/, "");
        s += chip(b.x + b.w - 14 - pillW(r, 11), b.y + 18, r, { size: 11, weight: 700, color: T.ink, fill: T.white })[0];
      }
      if (notBuilt) {
        s += mark(b.x + 16, b.y + 82, "not built")[0];
        wrap(a.note || "planned, not delivered in this build", b.w - 32, 11.5).slice(0, 5).forEach((l, k) => {
          s += txt(b.x + 16, b.y + 124 + k * 16, l, { size: 11.5, color: T.muted, max: b.w - 32 });
        });
        return;
      }
      if (a.kind && a.kind !== "app") s += txt(b.x + b.w - 16, b.y + 54, kind.title, { size: 11, weight: 700, color: kind.stroke, anchor: "end" });
      if (a.total == null || a.done == null) {
        // counts nobody read are not zero: say so instead of drawing 0 / 0
        s += mark(b.x + 16, b.y + 78, "not read")[0];
        s += txt(b.x + 16, b.y + 112, "requirements implemented", { size: 11, color: T.muted });
      } else {
        const total = a.total, done = a.done, pct = pctOf(done, total);
        s += txt(b.x + 16, b.y + 96, String(done), { size: 26, weight: 700, color: T.ink });
        s += txt(b.x + 20 + measure(String(done), 26, 700), b.y + 96, "/ " + total, { size: 14, color: T.muted });
        // 0 of 0 has no percentage: N/A, not a 0% that reads as nothing done
        s += txt(b.x + b.w - 16, b.y + 96, total ? pct + "%" : "N/A", { size: 14, weight: 700, color: total ? T.ink : T.muted, anchor: "end" });
        s += txt(b.x + 16, b.y + 112, "requirements implemented", { size: 11, color: T.muted });
        s += bar(b.x + 16, b.y + 120, b.w - 32, pct);
      }
      s += txt(b.x + 16, b.y + 146, "ENTITIES", { size: 11, weight: 700, color: T.muted, spacing: 1 });
      if (a.entities == null) s += txt(b.x + 16, b.y + 168, "not read", { size: 11.5, color: T.muted, italic: true });
      let ex = b.x + 16, ey = b.y + 152;
      const ents = a.entities || [];
      for (let i = 0; i < ents.length; i++) {
        const w = measure(ents[i], 11, 500) + 16;
        if (ex + w > b.x + b.w - 16) { ex = b.x + 16; ey += 25; }
        const more = `+${ents.length - i}`;
        if (ey > b.y + 177 || (ey > b.y + 176 - 25 && ex + w + pillW(more, 11) + 6 > b.x + b.w - 16 && i < ents.length - 1)) {
          s += chip(ex, ey, more, { size: 11, color: T.muted, fill: T.white })[0];
          break;
        }
        s += chip(ex, ey, ents[i], { size: 11 })[0];
        ex += w + 6;
      }
      s += line([[b.x + 16, b.y + b.h - 30], [b.x + b.w - 16, b.y + b.h - 30]], { color: T.rule, sw: 1 });
      if (a.screens != null) s += txt(b.x + 16, b.y + b.h - 11, a.screens + " screens", { size: 11.5, weight: 600, color: T.ink });
      if (a.tests) {
        s += `<circle cx="${b.x + b.w * 0.42}" cy="${b.y + b.h - 15}" r="3.5" fill="${T.ink}"/>`;
        s += txt(b.x + b.w * 0.42 + 9, b.y + b.h - 11, a.tests, { size: 11.5, color: T.text, max: b.w * 0.58 - 26 });
      }
    });

    // libraries band: the libraries side by side in one band under the cards.
    // Each connector leaves its card's bottom, runs down a gutter no card sits
    // in, then along its own lane above the band, so it never crosses a card or
    // another library.
    s += underSvg;
    const libs = d.libraries || [];
    const lastTop = rowTop[rowTop.length - 1];
    let ly = lastTop + cardH + 48 + lanes[rows.length - 1] * 30 + libs.length * 12;
    let libLines = "";
    const allBoxes = Object.values(boxes);
    const clearDown = (x, y0) => !allBoxes.some((o) => o.y > y0 && x > o.x - 26 && x < o.x + o.w + 26);
    if (libs.length) {
      const lgap = 20, lw = (W - 2 * M - lgap * (libs.length - 1)) / libs.length;
      libs.forEach((lib, li) => {
        const lx = M + li * (lw + lgap);
        const lane = ly - 12 - li * 12;
        const off = (li - (libs.length - 1) / 2) * 14;
        // no usedBy: nobody read which apps depend on it, so draw no lines
        (lib.usedBy || []).forEach((id) => {
          const b = boxes[id];
          if (!b) { problem(`library "${lib.name}" is used by "${id}", which is not in apps`); return; }
          if (!built(id)) return; // a NOT BUILT app uses nothing yet
          const x = b.x + b.w / 2 + off;
          const tx = Math.max(lx + 24, Math.min(lx + lw - 24, x));
          let pts;
          if (b.y === lastTop) pts = [[x, b.y + b.h], [x, lane], [tx, lane], [tx, ly - 2]];
          else {
            const gy = b.y + b.h + 16 + li * 8;
            const cands = [b.x - gap / 2 + off / 2, b.x + b.w + gap / 2 + off / 2, 20 + li * 6, W - 20 - li * 6];
            const gx = cands.find((c) => c >= 14 && c <= W - 14 && clearDown(c, b.y + b.h)) ?? cands[2];
            pts = [[x, b.y + b.h], [x, gy], [gx, gy], [gx, lane], [tx, lane], [tx, ly - 2]];
          }
          libLines += line(pts.filter((p, k) => !k || p[0] !== pts[k - 1][0] || p[1] !== pts[k - 1][1]), { color: KINDS.library.stroke, arrow: true });
        });
        s += rect(lx, ly, lw, 72, { r: 14, fill: KINDS.library.fill, stroke: KINDS.library.stroke, shadow: true });
        s += tile(lx + 18, ly + 16, 40, initials(lib.name), { fill: KINDS.library.stroke });
        // facts from the right, as many as fit beside the name
        let fx = lx + lw - 24;
        const nameEnd = lx + 72 + Math.min(measure(lib.name, 15, 700) + (lib.version ? measure(lib.version, 11, 500, true) + 26 : 0), lw * 0.5);
        (lib.facts || []).slice().reverse().forEach(([label, value]) => {
          const w = Math.max(measure(label, 11), measure(value, 13, 700)) + 10;
          if (fx - w < nameEnd + 16) return;
          s += txt(fx - w / 2, ly + 34, value, { size: 13, weight: 700, color: T.ink, anchor: "middle" });
          s += txt(fx - w / 2, ly + 52, label, { size: 11, color: T.muted, anchor: "middle" });
          fx -= w + 22;
        });
        const nameMax = fx - lx - 82;
        s += txt(lx + 72, ly + 34, lib.name, { size: 15, weight: 700, color: T.ink, max: nameMax });
        if (lib.version && measure(lib.name, 15, 700) + measure(lib.version, 11, 500, true) + 26 < nameMax) s += chip(lx + 82 + measure(lib.name, 15, 700), ly + 18, lib.version, { size: 11, fill: T.white, mono: true })[0];
        if (lib.subtitle) s += txt(lx + 72, ly + 54, lib.subtitle, { size: 11.5, color: T.muted, max: nameMax });
      });
      ly += 92;
    }
    s = s.replace("<!--DK-LIB-LINES-->", libLines);

    const items = [{ kind: "edge", label: "Service action reference" }, { kind: "dash", label: "Weak or unconfirmed reference" }];
    const kindsShown = [...new Set(apps.map((a) => a.kind || "app"))];
    if (kindsShown.length > 1 || (d.libraries || []).length) {
      kindsShown.concat((d.libraries || []).length ? ["library"] : []).forEach((k) => {
        if (KINDS[k]) items.push({ kind: "swatch", label: KINDS[k].title, fill: KINDS[k].fill, stroke: KINDS[k].stroke });
      });
    }
    if (apps.some((a) => statusById[a.id] === "not built")) items.push({ kind: "swatch", label: "Not built", fill: T.white, stroke: T.accent, dash: "4 3" });
    s += legend(ly + 10, items, d.source);
    return svg(ly + 34, s);
  }

  // ---- entity cards (ER, mapping, drill-down) -------------------------------
  const ROW = 19, EHEAD = 34;
  function entityHeight(e, maxFields) {
    const n = Math.min((e.fields || []).length, maxFields || 99);
    return EHEAD + 10 + n * ROW + ((e.fields || []).length > n ? ROW : 0) + 6;
  }
  function entityCard(x, y, w, e, o) {
    o = o || {};
    const h = entityHeight(e, o.maxFields);
    const st = statusOf(e, `entity "${e.name}"`);
    const dashed = e.dashed || st === "not built" || st === "unknown";
    const legacy = o.legacy || e.legacy;
    let s = rect(x, y, w, h, { r: 10, fill: legacy ? T.panel : T.white, stroke: dashed ? T.accent : legacy ? T.rule : T.grey, dash: dashed ? "5 4" : null, shadow: !dashed && !legacy });
    s += `<path d="M${x + 10} ${y}H${x + w - 10}A10 10 0 0 1 ${x + w} ${y + 10}V${y + EHEAD}H${x}V${y + 10}A10 10 0 0 1 ${x + 10} ${y}Z" fill="${legacy ? T.track : T.header}"/>`;
    s += line([[x, y + EHEAD], [x + w, y + EHEAD]], { color: T.rule, sw: 1 });
    let badgeW = 0;
    if (e.badge) {
      const [m, bw] = mark(0, 0, e.badge, { size: 11 });
      badgeW = bw;
      s += `<g transform="translate(${x + w - 10 - bw} ${y + 8})">${m}</g>`;
    }
    s += txt(x + 12, y + 22, e.name, { size: 13, weight: 700, color: legacy ? T.muted : T.ink, mono: legacy, max: w - 30 - badgeW });
    const fields = (e.fields || []).slice(0, o.maxFields || 99);
    fields.forEach((f, i) => {
      const fy = y + EHEAD + 10 + i * ROW;
      let fx = x + 12;
      const key = String(f.key || "").toUpperCase();
      if (key) {
        const kw = pillW(key, 11) - 4;
        const kfill = key === "PK" ? T.ink : key === "FK" ? T.track : T.white;
        const kcol = key === "PK" ? T.white : T.ink;
        s += rect(fx, fy + 0.5, kw, 15, { r: 3, fill: kfill, stroke: key === "ID" ? T.accent : "none", dash: key === "ID" ? "2 2" : null });
        s += txt(fx + kw / 2, fy + 11.5, key, { size: 11, weight: 700, color: kcol, anchor: "middle" });
      }
      fx += 30;
      const typeW = f.type ? Math.min(measure(f.type, 11, 400, true) + 4, w * 0.42) : 0;
      s += txt(fx, fy + 12, f.name, { size: 11.5, weight: key === "FK" || key === "ID" ? 700 : 400, color: key === "ID" ? T.accent : T.ink, max: w - 54 - typeW });
      if (f.type) s += txt(x + w - 12, fy + 12, f.type, { size: 11, color: T.muted, anchor: "end", mono: true, max: w * 0.42 });
    });
    if ((e.fields || []).length > fields.length) {
      s += txt(x + 42, y + EHEAD + 10 + fields.length * ROW + 12, `+ ${e.fields.length - fields.length} more`, { size: 11, color: T.muted, italic: true });
    }
    return [s, h];
  }
  // Does an orthogonal path cross a box (padded)? Diagonal segments are
  // tested by their bounding box, which is conservative.
  function hits(pts, boxes, pad) {
    pad = pad == null ? 4 : pad;
    for (let i = 1; i < pts.length; i++) {
      const x0 = Math.min(pts[i - 1][0], pts[i][0]), x1 = Math.max(pts[i - 1][0], pts[i][0]);
      const y0 = Math.min(pts[i - 1][1], pts[i][1]), y1 = Math.max(pts[i - 1][1], pts[i][1]);
      for (const b of boxes) {
        if (x1 > b.x - pad && x0 < b.x + b.w + pad && y1 > b.y - pad && y0 < b.y + b.h + pad) return true;
      }
    }
    return false;
  }
  // An orthogonal connector between two boxes, with an optional label pill.
  // With o.obstacles, a path that would cross another box is rerouted over a
  // lane above or below the pair, or down a gutter beside it. o.par = {k, n}
  // marks the k-th of n relations between the same two boxes (CreatedById and
  // ApprovedById, both to User): each gets its own route and label position.
  function connect(a, b, label, o) {
    o = o || {};
    if (a === b || (a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)) return selfLoop(a, label, o);
    const par = o.par && o.par.n > 1 ? o.par : null;
    // where the k-th of n parallels crosses a shared span, and how far apart they sit
    const spread = (lo, hi) => (par ? lo + ((hi - lo) * (par.k + 0.5)) / par.n : (lo + hi) / 2);
    const off = par ? (par.k - (par.n - 1) / 2) * 20 : 0;
    const acx = a.x + a.w / 2 + off, bcx = b.x + b.w / 2 + off, acy = a.y + a.h / 2 + off, bcy = b.y + b.h / 2 + off;
    let pts, labelMax = Infinity;
    if (a.y + a.h <= b.y || b.y + b.h <= a.y) { // stacked: leave bottom/top
      const down = a.y + a.h <= b.y;
      const lo = Math.max(a.x, b.x), hi = Math.min(a.x + a.w, b.x + b.w);
      const ox = lo < hi ? spread(lo, hi) : null;
      const y0 = down ? a.y + a.h : a.y, y1 = down ? b.y : b.y + b.h;
      if (ox != null) {
        pts = [[ox, y0], [ox, y1]];
        // side by side on a short drop: each label keeps to its share of the span
        if (par) labelMax = (hi - lo) / par.n - 26;
      } else { const my = (y0 + y1) / 2 + off / 2; pts = [[acx, y0], [acx, my], [bcx, my], [bcx, y1]]; }
    } else { // side by side
      const right = a.x + a.w <= b.x;
      const x0 = right ? a.x + a.w : a.x, x1 = right ? b.x : b.x + b.w;
      const lo = Math.max(a.y, b.y), hi = Math.min(a.y + a.h, b.y + b.h);
      const oy = lo < hi ? spread(lo, hi) : null;
      if (oy != null) pts = [[x0, oy], [x1, oy]];
      else { const mx = (x0 + x1) / 2 + off / 2; pts = [[x0, acy], [mx, acy], [mx, bcy], [x1, bcy]]; }
    }
    if (o.obstacles && o.obstacles.length && hits(pts, o.obstacles)) {
      const k = (o.lane || 0) + (par ? par.k * 26 : 0);
      const top = Math.min(a.y, b.y) - 22 - k, bot = Math.max(a.y + a.h, b.y + b.h) + 14 + k;
      const rg = Math.max(a.x + a.w, b.x + b.w) + 14 + k, lg = Math.min(a.x, b.x) - 14 - k;
      const cands = [
        [[acx, a.y], [acx, top], [bcx, top], [bcx, b.y]],
        [[acx, a.y + a.h], [acx, bot], [bcx, bot], [bcx, b.y + b.h]],
        [[a.x + a.w, acy], [rg, acy], [rg, bcy], [b.x + b.w, bcy]],
        [[a.x, acy], [lg, acy], [lg, bcy], [b.x, bcy]],
      ];
      const clear = cands.find((c) => !hits(c, o.obstacles));
      if (clear) pts = clear;
    }
    let s = line(pts, { arrow: true, dash: o.dash, color: o.color || T.text });
    if (label) {
      // label on the longest segment, at its middle
      let best = 0, bi = 0;
      for (let i = 1; i < pts.length; i++) {
        const len = Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
        if (len > best) { best = len; bi = i; }
      }
      // parallels on a bent route sit at their own point along it, not all at the middle
      const t = par && pts.length > 2 ? (par.k + 0.5) / par.n : 0.5;
      const lx = pts[bi - 1][0] + (pts[bi][0] - pts[bi - 1][0]) * t, ly = pts[bi - 1][1] + (pts[bi][1] - pts[bi - 1][1]) * t;
      s += labelPill(lx, ly, [fit(label, Math.min(Math.max(best + 20, 110), Math.max(labelMax, 40)), 11, 600)], { size: 11 });
    }
    return s;
  }

  // For each relation, its index among the relations joining the same two
  // entities and how many there are: connect()'s o.par.
  function parallels(relations) {
    const key = (r) => [r.from, r.to].sort().join("\u0000");
    const n = {}, seen = {};
    relations.forEach((r) => { n[key(r)] = (n[key(r)] || 0) + 1; });
    return relations.map((r) => { const k = key(r); seen[k] = (seen[k] || 0) + 1; return { k: seen[k] - 1, n: n[k] }; });
  }

  // A relation from an entity to itself (Employee.ManagerId -> Employee): a
  // loop round the card's top-right corner, out of its right edge at the
  // header and back down into its top edge, with the label in the gap above
  // the card and inside its width, so it never reaches a neighbour beside it.
  // If that gap is taken (a card, or another relation of this entity crossing
  // it: o.linked lists the boxes those relations join), the same loop goes
  // round the bottom-right corner.
  function selfLoop(a, label, o) {
    const out = 12, rise = 13, inX = a.x + a.w - 28;
    const text = label ? fit(label, a.w - 70, 11, 600) : "";
    const pw = text ? measure(text, 11, 600) + 18 : 0, ph = 23;
    const variant = (top) => {
      const edgeY = top ? a.y : a.y + a.h, laneY = top ? a.y - rise : a.y + a.h + rise;
      const fromY = top ? a.y + EHEAD / 2 : a.y + a.h - EHEAD / 2;
      const pts = [[a.x + a.w, fromY], [a.x + a.w + out, fromY], [a.x + a.w + out, laneY], [inX, laneY], [inX, edgeY]];
      const pill = text ? { cx: inX - 8 - pw / 2, cy: laneY } : null;
      const pillPath = pill ? [[pill.cx - pw / 2, pill.cy - ph / 2], [pill.cx + pw / 2, pill.cy + ph / 2]] : null;
      const across = (b) => Math.max(a.x, b.x) < Math.min(a.x + a.w, b.x + b.w) && (top ? b.y + b.h <= a.y : b.y >= a.y + a.h);
      const obstacles = o.obstacles || [];
      const clear = !(o.linked || []).some(across) &&
        (!obstacles.length || (!hits(pts, obstacles) && !(pillPath && hits(pillPath, obstacles))));
      return { pts, pill, clear };
    };
    const v = [variant(true), variant(false)].find((c) => c.clear) || variant(true);
    let s = line(v.pts, { arrow: true, dash: o.dash, color: o.color || T.text });
    if (v.pill) s += labelPill(v.pill.cx, v.pill.cy, [text], { size: 11 });
    return s;
  }

  // Lay out entities in a panel: columns, in the given order, with `place`
  // hints ({col,row}) honoured when given. Returns {boxes, w, h}.
  function gridEntities(ents, cols, colW, gapX, gapY, maxFields, notes) {
    const boxes = {};
    const colH = new Array(cols).fill(0);
    ents.forEach((e, i) => {
      if (boxes[e.name]) problem(`two entities are named "${e.name}"; only the last one is drawn`);
      const c = e.col != null ? Math.min(e.col, cols - 1) : i % cols;
      const h = entityHeight(e, maxFields);
      boxes[e.name] = { x: c * (colW + gapX), y: colH[c], w: colW, h, e, col: c };
      colH[c] += h + gapY;
    });
    const placed = [];
    (notes || []).forEach((nt) => {
      const c = colH.indexOf(Math.min(...colH));
      const h = (nt.title ? 18 : 0) + wrap(nt.text, colW, 11).length * 15;
      placed.push({ x: c * (colW + gapX), y: colH[c], w: colW, h, nt });
      colH[c] += h + gapY;
    });
    return { boxes, notes: placed, cols, w: cols * colW + (cols - 1) * gapX, h: Math.max(...colH) - gapY };
  }

  // ---- 2. built ER ---------------------------------------------------------
  // d: {eyebrow,title,subtitle,stat, chips:[text], apps:[{name, note, cols,
  //     entities:[{name,badge,col,fields:[{name,type,key}]}], relations:[{from,to,label}],
  //     notes:[{title,text}]}], crossRefs:[{from:"App.Entity",to:"App.Entity",label}],
  //     loadOrder:[text], loadNote, source}
  function er(d) {
    let s = header(d, "ER");
    let y = 140;
    // legend row
    let lx = M;
    s += txt(lx, y + 4, "LEGEND", { size: 11, weight: 700, color: T.muted, spacing: 1.2 }); lx += 70;
    [["PK", "primary key"], ["FK", "foreign key"], ["ID", "cross-app id"]].forEach(([k, l]) => {
      const kfill = k === "PK" ? T.ink : k === "FK" ? T.track : T.white;
      s += rect(lx, y - 7, 24, 14, { r: 3, fill: kfill, stroke: k === "ID" ? T.accent : "none", dash: k === "ID" ? "2 2" : null });
      s += txt(lx + 12, y + 4, k, { size: 11, weight: 700, color: k === "PK" ? T.white : T.ink, anchor: "middle" });
      s += txt(lx + 32, y + 4, l, { size: 11.5, color: T.muted }); lx += 46 + measure(l, 11.5) + 14;
    });
    s += line([[lx, y], [lx + 30, y]], { dash: true, arrow: true }); s += txt(lx + 40, y + 4, "cross-app reference", { size: 11.5, color: T.muted });
    let cx = W - M;
    // chips share the legend row when they fit after it, else take their own row
    const chipsW = (d.chips || []).reduce((t, c) => t + measure(c, 11, 600) + 24, 0);
    if ((d.chips || []).length && W - M - chipsW < lx + 40 + measure("cross-app reference", 11.5) + 16) { y += 30; }
    (d.chips || []).slice().reverse().forEach((c) => {
      const w = measure(c, 11, 600) + 16; cx -= w;
      s += chip(cx, y - 11, c, { size: 11, weight: 600, color: T.ink })[0]; cx -= 8;
    });
    y += 30;

    // panels: pack greedily into rows
    // card width and gutter chosen so a two-column app and a one-column app
    // share a row at the portrait width
    const colW = 214, gapX = 56, gapY = 34, pad = 26;
    // as many columns as fit the panel at the page width (three); more asked
    // for wrap onto further rows instead of running off the picture
    const maxCols = Math.max(1, Math.floor((W - 2 * M - 2 * pad + gapX) / (colW + gapX)));
    const panels = (d.apps || []).map((app) => {
      const n = (app.entities || []).length;
      const cols = Math.max(1, Math.min(app.cols || Math.min(n, 3), maxCols));
      const g = gridEntities(app.entities || [], cols, colW, gapX, gapY, null, app.notes);
      return { app, g, w: g.w + 2 * pad, h: g.h + 2 * pad + 44 };
    });
    const rowsP = [];
    y += 14; // a lane above the first row of panels, for same-row cross references
    let cur = [], used = 0;
    panels.forEach((p) => {
      if (cur.length && used + p.w + 24 > W - 2 * M) { rowsP.push(cur); cur = []; used = 0; }
      cur.push(p); used += p.w + (cur.length > 1 ? 24 : 0);
    });
    if (cur.length) rowsP.push(cur);
    const abs = {}; // "App.Entity" -> box
    const panelBoxes = [];
    // Each cross-app reference gets a lane of its own, 26 px apart so the label
    // pills never touch: between two panels in one row, a lane above the cards
    // (the panels grow taller to hold them); between rows, a lane in the gap
    // under the upper row (the gap grows to hold them).
    const rowOfApp = {};
    rowsP.forEach((row, ri) => row.forEach((p) => { rowOfApp[p.app.name] = ri; }));
    const rowOfRef = (ref) => {
      const app = (d.apps || []).find((x) => String(ref || "").startsWith(x.name + "."));
      return app ? rowOfApp[app.name] : undefined;
    };
    const LANE = 26, sameRow = rowsP.map(() => 0), between = rowsP.map(() => 0);
    const crossLane = (d.crossRefs || []).map((r) => {
      const ra = rowOfRef(r.from), rb = rowOfRef(r.to);
      if (ra === undefined || rb === undefined) return null;
      if (ra === rb) return { same: true, j: sameRow[ra]++ };
      const g = Math.min(ra, rb);
      // skipping a row: a second lane, in the gap above the lower row, for
      // the route round the outside (see below)
      return { same: false, j: between[g]++, j2: Math.abs(ra - rb) > 1 ? between[Math.max(ra, rb) - 1]++ : undefined };
    });
    const extraTop = sameRow.map((n) => Math.max(0, n - 1) * LANE);
    const rowGapOld = 56 + 12 * Math.ceil((d.crossRefs || []).length / 2);
    const rowGap = (ri) => Math.max(rowGapOld, 28 + Math.max(0, between[ri] - 1) * LANE + 28);
    rowsP.forEach((row, ri) => {
      const rowH = Math.max(...row.map((p) => p.h)) + extraTop[ri];
      const extra = (W - 2 * M - row.reduce((t, p) => t + p.w, 0) - 24 * (row.length - 1)) / row.length;
      let px = M;
      row.forEach((p) => {
        const pw = p.w + extra;
        panelBoxes.push(null);
        const ox = px + pad + (pw - p.w) / 2, oy = y + 44 + pad + extraTop[ri];
        const pb = { x: px, y, w: pw, h: rowH, p, ox, oy, notes: p.g.notes.map((n) => ({ ...n, x: ox + n.x, y: oy + n.y })) };
        panelBoxes[panelBoxes.length - 1] = pb;
        Object.values(p.g.boxes).forEach((b) => { abs[p.app.name + "." + b.e.name] = { x: ox + b.x, y: oy + b.y, w: b.w, h: b.h, e: b.e, col: b.col, panel: pb }; });
        px += pw + 24;
      });
      y += rowH + (ri < rowsP.length - 1 ? rowGap(ri) : 24);
    });
    const all = Object.values(abs);
    panelBoxes.forEach((pb) => {
      s += panel(pb.x, pb.y, pb.w, pb.h, pb.p.app.name, { note: pb.p.app.note });
      pb.notes.forEach((n) => {
        if (n.nt.title) s += txt(n.x, n.y + 12, n.nt.title, { size: 11.5, weight: 700, color: T.ink, max: colW });
        wrap(n.nt.text, colW, 11).forEach((l, k) => { s += txt(n.x, n.y + 12 + (n.nt.title ? 18 : 0) + k * 15, l, { size: 11, color: T.muted }); });
      });
    });
    all.forEach((b) => { s += entityCard(b.x, b.y, b.w, b.e)[0]; });
    panelBoxes.forEach((pb) => {
      const par = parallels(pb.p.app.relations || []);
      (pb.p.app.relations || []).forEach((r, ri) => {
        const a = abs[pb.p.app.name + "." + r.from], b = abs[pb.p.app.name + "." + r.to];
        if (!a || !b) { problem(`relation ${r.from} → ${r.to} in ${pb.p.app.name} names an entity that app doesn't have`); return; }
        const linked = a === b ? (pb.p.app.relations || []).filter((q) => q !== r && (q.from === r.from) !== (q.to === r.from))
          .map((q) => abs[pb.p.app.name + "." + (q.from === r.from ? q.to : q.from)]).filter(Boolean) : null;
        s += connect(a, b, r.label, { obstacles: all.filter((x) => x.panel === pb && x !== a && x !== b), lane: (ri % 3) * 8, linked, par: par[ri] });
      });
    });
    // Cross-app references: dashed, never through a card. Leave the source by
    // its free edge (or its column gutter), run along a lane between panel
    // rows, and enter the target the same way.
    const blocked = (b, dir) => all.some((o) => o !== b && o.panel === b.panel && o.col === b.col && (dir > 0 ? o.y > b.y : o.y < b.y));
    const gutterX = (b, towardRight) => {
      const pb = b.panel;
      if (towardRight) return b.col === pb.p.g.cols - 1 ? Math.min(b.x + b.w + pad / 2, pb.x + pb.w - 8) : b.x + b.w + gapX / 2;
      return b.col === 0 ? Math.max(b.x - pad / 2, pb.x + 8) : b.x - gapX / 2;
    };
    const pb0 = (b) => b.panel.p.g.cols;
    const endPath = (b, laneY, otherX, k) => { // from b to the lane
      const dir = laneY > b.y ? 1 : -1;
      if (!blocked(b, dir)) {
        const x = b.x + b.w / 2 + k;
        return [[x, dir > 0 ? b.y + b.h : b.y], [x, laneY]];
      }
      // an edge column leaves by its outer gutter, clear of the relations between columns
      const right = b.col === 0 && pb0(b) > 1 ? false : b.col === pb0(b) - 1 && pb0(b) > 1 ? true : otherX > b.x + b.w / 2;
      const gx = gutterX(b, right) + k / 3, yy = b.y + EHEAD / 2 + 2;
      return [[right ? b.x + b.w : b.x, yy], [gx, yy], [gx, laneY]];
    };
    // where each reference meets its card: spread over the references that card has
    const ends = {};
    (d.crossRefs || []).forEach((r) => { [r.from, r.to].forEach((e) => { ends[e] = (ends[e] || 0) + 1; }); });
    const endSeen = {};
    // later references take outer lanes, so their ends sit further from the
    // other card: the lines nest instead of crossing
    const endOff = (e, otherToRight) => {
      endSeen[e] = (endSeen[e] || 0) + 1;
      const off = (endSeen[e] - 1 - (ends[e] - 1) / 2) * 16;
      return otherToRight ? -off : off;
    };
    const outer = [0, 0]; // routes round the outside, per side
    (d.crossRefs || []).forEach((r, i) => {
      const a = abs[r.from], b = abs[r.to];
      if (!a || !b) { problem(`cross-app reference ${r.from} → ${r.to}: use "App.Entity" names from apps[].entities`); return; }
      const ka = endOff(r.from, b.x > a.x), kb = endOff(r.to, a.x > b.x), lane = crossLane[i] || { same: false, j: 0 };
      const pa = a.panel, pq = b.panel;
      let laneY;
      if (pa.y === pq.y) laneY = pa.oy - 13 - lane.j * LANE; // under the panel titles, above the cards
      else if (pq.y > pa.y) laneY = pa.y + pa.h + 28 + lane.j * LANE;
      else laneY = pq.y + pq.h + 28 + lane.j * LANE;
      let sa = endPath(a, laneY, b.x + b.w / 2, ka);
      let sb = endPath(b, laneY, a.x + a.w / 2, kb).reverse();
      let pts = sa.concat(sb), labelAt = [(sa[sa.length - 1][0] + sb[0][0]) / 2, laneY];
      // Skipping a panel row, or passing another panel's cards: go round the
      // outside, along the lane under the source's row and the one above the
      // target's.
      const others = all.filter((x) => x !== a && x !== b);
      const otherPanels = pa.y === pq.y ? [] : panelBoxes.filter((pb) => pb !== pa && pb !== pq);
      if (hits(pts, others, 2) || hits(pts, otherPanels, 0)) {
        // each route keeps its own lanes, 26 px apart, so labels never stack:
        // lane j in the gap under the upper row, lane j2 in the gap above the
        // lower one, and its own run down the outside
        const down = pq.y > pa.y;
        // lane j2 counts from the top of the gap above the lower row, like every lane
        const lower = down ? pq : pa, lowerRow = rowOfRef(down ? r.to : r.from);
        const far = lane.j2 === undefined ? laneY : lower.y - rowGap(lowerRow - 1) + 28 + lane.j2 * LANE;
        const la = down ? laneY : far, lb = down ? far : laneY;
        const leftSide = a.x + a.w / 2 < W / 2, k = outer[leftSide ? 0 : 1]++;
        const ox = leftSide ? M - 10 - (k % 5) * 5 : W - M + 10 + (k % 5) * 5;
        sa = endPath(a, la, ox, ka); sb = endPath(b, lb, ox, kb).reverse();
        pts = sa.concat([[ox, la], [ox, lb]], sb);
        labelAt = [(ox + sb[0][0]) / 2, lb];
      }
      s += line(pts, { dash: true, arrow: true });
      s += labelPill(labelAt[0], labelAt[1], [r.label || ""]);
    });
    // load order strip
    if ((d.loadOrder || []).length) {
      s += txt(M, y + 14, "LOAD ORDER FOR REAL DATA · PARENTS FIRST", { size: 11, weight: 700, color: T.muted, spacing: 1.2 });
      let x = M, sy = y + 26;
      d.loadOrder.forEach((step, i) => {
        const w = measure(step, 12, 600) + 52;
        if (i) {
          if (x + 24 + w > W - M) { x = M; sy += 40; y += 40; } // wrap onto the next line
          else { s += line([[x + 2, sy + 15], [x + 20, sy + 15]], { arrow: true, color: T.grey }); x += 24; }
        }
        s += rect(x, sy, w, 30, { r: 15, fill: T.white, stroke: T.grey });
        s += `<circle cx="${x + 16}" cy="${sy + 15}" r="10" fill="${T.ink}"/>`;
        s += txt(x + 16, sy + 19.5, String(i + 1), { size: 11, weight: 700, color: T.white, anchor: "middle" });
        s += txt(x + 32, sy + 19.5, step, { size: 12, weight: 600, color: T.ink });
        x += w;
      });
      if (d.loadNote) {
        if (W - M - x - 16 < measure(d.loadNote, 11.5)) { x = M - 16; sy += 40; y += 40; }
        s += txt(x + 16, sy + 19.5, d.loadNote, { size: 11.5, color: T.muted, max: W - M - x - 16 });
      }
      y += 70;
    }
    s += legend(y + 14, [], d.source);
    return svg(y + 36, s);
  }

  function wrap(text, max, size, weight) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const out = []; let cur = "";
    words.forEach((w) => {
      const t = cur ? cur + " " + w : w;
      if (measure(t, size, weight) > max && cur) { out.push(cur); cur = w; } else cur = t;
    });
    if (cur) out.push(cur);
    return out;
  }

  // ---- small shared rows ---------------------------------------------------
  function sectionLabel(x, y, n, text) {
    let s = "";
    if (n != null) {
      s += `<circle cx="${x + 9}" cy="${y - 4}" r="9" fill="${T.ink}"/>`;
      s += txt(x + 9, y, String(n), { size: 11, weight: 700, color: T.white, anchor: "middle" });
      x += 24;
    }
    return s + txt(x, y, up(text), { size: 11, weight: 700, color: T.muted, spacing: 1.2 });
  }
  // A list row: optional left bar, a name, a right-aligned mark. Returns svg.
  function listRow(x, y, w, item, o) {
    o = o || {};
    let s = "";
    const cross = item.app && o.ownApp && item.app !== o.ownApp;
    const raw = [].concat(item.status || []);
    const sts = raw.map((st) => statusOf({ status: st }, `"${item.name}"`));
    const absent = sts.some((st) => ["not built", "deferred", "unknown"].includes(st));
    const dashed = cross || absent;
    s += rect(x, y, w, 28, { r: 7, fill: dashed ? T.white : T.panel, stroke: absent ? T.accent : cross ? T.grey : T.rule, dash: dashed ? "4 3" : null });
    if (o.bar) s += rect(x, y + 4, 4, 20, { r: 2, fill: T.ink });
    let right = x + w - 8;
    const marks = [].concat(sts.map((st, i) => (st === "unknown" ? raw[i] : st)), item.captured ? ["captured"] : [], item.service ? ["service"] : []);
    marks.slice().reverse().forEach((m) => {
      const [svgM, mw] = mark(0, 0, m, { size: 11 });
      right -= mw;
      s += `<g transform="translate(${right} ${y + 6})">${svgM}</g>`;
      right -= 6;
    });
    const tx = x + (o.bar ? 14 : 10);
    const nameMax = right - tx - 6;
    if (item.detail) {
      const nw = Math.min(measure(item.name, 12, 600, o.mono), nameMax * 0.6);
      s += txt(tx, y + 18.5, item.name, { size: 12, weight: 600, color: T.ink, mono: o.mono, max: nameMax * 0.6 });
      s += txt(tx + nw + 8, y + 18.5, item.detail, { size: 11, color: T.muted, mono: o.detailMono, max: nameMax - nw - 8 });
    } else s += txt(tx, y + 18.5, item.name, { size: 12, weight: 600, color: T.ink, mono: o.mono, max: nameMax });
    if (cross) s += txt(x + w - 8, y + 41, "↗ " + item.app, { size: 11, color: T.muted, anchor: "end" });
    return [s, cross ? 46 : 34];
  }
  function bullets(x, y, w, items, o) {
    o = o || {};
    let s = "", yy = y;
    (items || []).forEach((it) => {
      const lines = wrap(it, w - 16, 11.5);
      s += `<circle cx="${x + 4}" cy="${yy - 4}" r="2.5" fill="${o.color || T.accent}"/>`;
      lines.forEach((l, k) => { s += txt(x + 14, yy + k * 15, l, { size: 11.5, color: T.text }); });
      yy += lines.length * 15 + 6;
    });
    return [s, yy - y];
  }
  // A note card: warning-free palette — a panel with an accent left rule.
  function openCard(x, y, w, title, items) {
    const [b, h] = bullets(x + 18, y + 46, w - 30, items);
    let s = rect(x, y, w, h + 52, { r: 12, fill: T.panel, stroke: T.rule });
    s += rect(x, y + 12, 3.5, h + 28, { r: 1.5, fill: T.accent });
    s += txt(x + 18, y + 26, up(title), { size: 11, weight: 700, color: T.ink, spacing: 1.2 });
    return [s + b, h + 52];
  }
  function chipsRow(x, y, maxW, items, o) {
    let s = "", cx = x, cy = y;
    (items || []).forEach((c) => {
      const oo = o || {};
      const w = measure(c, 11, oo.weight || 600, oo.mono) + 16;
      if (cx + w > x + maxW) { cx = x; cy += 28; }
      s += chip(cx, cy, c, Object.assign({ size: 11, weight: 600, color: T.ink }, o || {}))[0];
      cx += w + 8;
    });
    return [s, cy - y + 22];
  }

  // ---- 3. legacy vs built mapping -------------------------------------------
  // d: {eyebrow,title,subtitle,stat, apps:[{name, note, rows:[{legacy:{name,fields}|null,
  //     transform, built:{name,badge,fields}|null (null: dropped), changes:[text]}]}], typeChanges:[text], source}
  function mapping(d) {
    let s = header(d, "MP");
    let y = 140;
    // portrait: legacy | transformation | built across the width, and each
    // row's changes as chips on a line of their own under its two cards
    const tW = 140, colLegacy = M + 26, cw = (W - 2 * M - 52 - tW - 40) / 2, colT = colLegacy + cw + 20, colBuilt = colT + tW + 20;
    s += txt(colLegacy, y + 4, "LEGACY", { size: 11, weight: 700, color: T.muted, spacing: 1.2 });
    s += txt(colT + tW / 2, y + 4, "TRANSFORMATION", { size: 11, weight: 700, color: T.muted, spacing: 1.2, anchor: "middle" });
    s += txt(colBuilt, y + 4, "BUILT", { size: 11, weight: 700, color: T.muted, spacing: 1.2 });
    y += 22;
    (d.apps || []).forEach((app) => {
      const top = y;
      let inner = "", yy = y + 60;
      (app.rows || []).forEach((r) => {
        const legacy = r.legacy ? Object.assign({ fields: [] }, r.legacy) : null;
        const built = r.built ? Object.assign({ fields: [] }, r.built) : null;
        const hl = legacy ? entityHeight(legacy, 5) : 64;
        const hb = built ? entityHeight(built, 5) : 64;
        const cardsH = Math.max(hl, hb);
        let chg = "", chgH = 0;
        if ((r.changes || []).length) {
          chg += txt(colLegacy, yy + cardsH + 25, "CHANGED", { size: 11, weight: 700, color: T.muted, spacing: 1 });
          const [c, ch] = chipsRow(colLegacy + 76, yy + cardsH + 10, colBuilt + cw - colLegacy - 76, r.changes);
          chg += c; chgH = ch + 12;
        }
        const h = cardsH + chgH;
        if (legacy) inner += entityCard(colLegacy, yy, cw, Object.assign({}, legacy, { legacy: true }), { maxFields: 5, legacy: true })[0];
        else {
          inner += rect(colLegacy, yy, cw, 64, { r: 10, fill: "none", stroke: T.grey, dash: "5 4" });
          inner += txt(colLegacy + cw / 2, yy + 37, "no legacy table · new", { size: 11.5, color: T.muted, anchor: "middle", italic: true });
        }
        const my = yy + 17;
        if (built) {
          inner += entityCard(colBuilt, yy, cw, built, { maxFields: 5 })[0];
          inner += line([[colLegacy + cw, my], [colBuilt, my]], { arrow: true, color: T.grey });
        } else {
          // a dropped legacy table: no built card, a dashed placeholder and no arrow into it
          inner += rect(colBuilt, yy, cw, 64, { r: 10, fill: "none", stroke: T.accent, dash: "5 4" });
          inner += txt(colBuilt + cw / 2, yy + 37, "not carried over", { size: 11.5, color: T.accent, anchor: "middle", italic: true });
          inner += line([[colLegacy + cw, my], [colBuilt - 6, my]], { color: T.grey, dash: true });
        }
        inner += labelPill(colT + tW / 2, my, [fit(r.transform || (built ? "kept" : "dropped"), tW - 10, 11, 600)]);
        inner += chg;
        yy += h + 22;
      });
      const h = yy - top;
      s += panel(M, top, W - 2 * M, h, app.name, { note: app.note });
      s += inner;
      y = yy + 22;
    });
    if ((d.typeChanges || []).length) {
      s += sectionLabel(M, y + 14, null, "Type changes");
      const [c, ch] = chipsRow(M, y + 26, W - 2 * M, d.typeChanges, { mono: true, weight: 500 });
      s += c; y += 40 + ch;
    }
    s += legend(y + 14, [{ kind: "swatch", label: "Legacy table", fill: T.panel, stroke: T.rule }, { kind: "swatch", label: "Built entity", fill: T.white, stroke: T.grey }, { kind: "swatch", label: "No legacy source", fill: "none", stroke: T.grey, dash: "4 3" }], d.source);
    return svg(y + 36, s);
  }

  // ---- 4. per-app drill-down ------------------------------------------------
  // d: {eyebrow,title,subtitle,stat, app, screens:{groups:[{audience, screens:[{name,detail,status,app,captured}]}]},
  //     logic:{actions:[{name,detail,service,status}], inset:{title, items:[text]}},
  //     data:{entities:[{name,badge,fields}], relations:[{from,to,label}]},
  //     uses:[text], provides:[text], open:[text], source}
  function drilldown(d) {
    let s = header(d, initials(d.app || d.title || "App"));
    // portrait: two columns, screens above logic on the left, data on the right
    const y0 = 146, gap = 20, pw = (W - 2 * M - gap) / 2;
    const cols = [M, M + pw + gap];
    // 1 screens
    let a = "", ay = y0 + 66;
    ((d.screens || {}).groups || []).forEach((g) => {
      a += txt(cols[0] + 20, ay, up(g.audience), { size: 11, weight: 700, color: T.muted, spacing: 1 });
      ay += 10;
      (g.screens || []).forEach((it) => { const [r, h] = listRow(cols[0] + 20, ay, pw - 40, it, { ownApp: d.app }); a += r; ay += h; });
      ay += 16;
    });
    const sh = ay - y0 - 2;
    // 2 logic, under the screens
    const yL = y0 + sh + gap;
    let b = "", by = yL + 60;
    ((d.logic || {}).actions || []).forEach((it) => { const [r, h] = listRow(cols[0] + 20, by, pw - 40, it, { bar: true, mono: true }); b += r; by += h; });
    if ((d.logic || {}).inset) {
      by += 8;
      const [c, ch] = openCard(cols[0] + 20, by, pw - 40, d.logic.inset.title, d.logic.inset.items);
      b += c.replace(new RegExp(T.accent, "g"), T.ink); by += ch + 10;
    }
    const lh0 = by - yL + 10;
    // 3 data
    let c = "", cy = y0 + 60;
    const boxes = {};
    ((d.data || {}).entities || []).forEach((e) => {
      if (boxes[e.name]) problem(`two data entities are named "${e.name}"; relations reach only the last one`);
      const [card, h] = entityCard(cols[1] + 20, cy, pw - 40, e, { maxFields: 6 });
      boxes[e.name] = { x: cols[1] + 20, y: cy, w: pw - 40, h }; c += card; cy += h + 34;
    });
    const par = parallels((d.data || {}).relations || []);
    ((d.data || {}).relations || []).forEach((r, ri) => {
      const a = boxes[r.from], b = boxes[r.to];
      if (!a || !b) { problem(`data relation ${r.from} → ${r.to} names an entity not in data.entities`); return; }
      const linked = a === b ? d.data.relations.filter((q) => q !== r && (q.from === r.from) !== (q.to === r.from))
        .map((q) => boxes[q.from === r.from ? q.to : q.from]).filter(Boolean) : null;
      c += connect(a, b, r.label, { obstacles: Object.values(boxes).filter((x) => x !== a && x !== b), lane: (ri % 3) * 8, linked, par: par[ri] });
    });
    const left = sh + gap + lh0;
    const ph = Math.max(left, cy - 14 - y0 + 14);
    const panels = [[cols[0], y0, sh, 1, "Screens", a], [cols[0], yL, ph - sh - gap, 2, "Logic", b], [cols[1], y0, ph, 3, "Data", c]];
    panels.forEach(([x, y, h, n, t, body]) => {
      s += rect(x, y, pw, h, { r: 16, fill: T.white, stroke: T.rule, shadow: true });
      s += sectionLabel(x + 20, y + 32, n, t);
      s += body;
    });
    let y = y0 + ph + 22;
    // connected apps + still open
    const half = (W - 2 * M - gap) / 2;
    let leftCard = rect(M, y, half, 10, { fill: "none" }), lh = 0;
    const conn = [["USES", d.uses || []], ["PROVIDES", d.provides || []]];
    let ly = y + 54;
    conn.forEach(([k, items]) => {
      if (!items.length) return;
      leftCard += txt(M + 20, ly, k, { size: 11, weight: 700, color: T.muted, spacing: 1 });
      const [cr, chh] = chipsRow(M + 110, ly - 15, half - 130, items);
      leftCard += cr; ly += Math.max(chh, 22) + 12;
    });
    lh = ly - y;
    const [oc, oh] = (d.open || []).length ? openCard(M + half + gap, y, half, "Still open", d.open) : ["", 0];
    const bh = Math.max(lh, oh);
    if (conn.some(([, i]) => i.length)) {
      s += rect(M, y, half, bh, { r: 12, fill: T.white, stroke: T.rule, shadow: true });
      s += txt(M + 20, y + 26, "CONNECTED APPS", { size: 11, weight: 700, color: T.ink, spacing: 1.2 });
      s += leftCard;
    }
    s += oc;
    y += bh + 20;
    s += legend(y + 4, [{ kind: "mark", key: "implemented, tested", label: "built and driven" }, { kind: "mark", key: "changed", label: "built differently" }, { kind: "swatch", label: "Screen in another app", fill: T.white, stroke: T.grey, dash: "4 3" }], d.source);
    return svg(y + 26, s);
  }

  // ---- 5. site map ----------------------------------------------------------
  // d: {eyebrow,title,subtitle,stat, apps:[{name, note, flows:[{name, screens:[{name,detail,status,captured,depth,back:[name]}]}]}],
  //     signin:{chains:[{name, steps:[text]}], kept:[text]}, qa:[{name,result,note}], gaps:[text], source}
  function sitemap(d) {
    let s = header(d, "SM");
    let y = 146;
    const apps = d.apps || [];
    // apps per row: as many as stay 380 px wide (two at the portrait width)
    const gap = 20, n = Math.max(1, Math.min(apps.length, Math.floor((W - 2 * M + gap) / (380 + gap))));
    const pw = (W - 2 * M - gap * (n - 1)) / n;
    let rowTop = y, rowH = 0, anyBack = false;
    apps.forEach((app, i) => {
      if (i && i % n === 0) { rowTop += rowH + gap; rowH = 0; }
      const x = M + (i % n) * (pw + gap);
      let inner = "", yy = rowTop + 62;
      (app.flows || []).forEach((f) => {
        inner += txt(x + 20, yy, up(f.name), { size: 11, weight: 700, color: T.muted, spacing: 1 });
        yy += 10;
        // back paths (screens[].back: names of screens in this flow it links
        // back to): the tree only shows the way in, so each one is drawn,
        // dashed, in a lane of its own on the right of the rows
        const names = new Set((f.screens || []).map((sc) => sc.name));
        const backs = [];
        (f.screens || []).forEach((sc) => [].concat(sc.back || []).forEach((to) => {
          if (!names.has(to)) problem(`screen "${sc.name}" in ${app.name} · ${f.name} goes back to "${to}", which is not a screen of that flow`);
          else backs.push([sc.name, to]);
        }));
        const gut = backs.length ? 8 + 10 * backs.length : 0;
        const rowRight = x + pw - 20 - gut, rowY = {};
        (f.screens || []).forEach((sc) => {
          const ind = 18 * (sc.depth || 0);
          if (sc.depth) inner += line([[x + 28 + ind - 18, yy - 6], [x + 28 + ind - 18, yy + 14], [x + 20 + ind, yy + 14]], { color: T.rule, sw: 1.2 });
          const [r, h] = listRow(x + 20 + ind, yy, pw - 40 - ind - gut, sc, { detailMono: true });
          if (!(sc.name in rowY)) rowY[sc.name] = yy;
          inner += r; yy += h;
        });
        backs.forEach(([from, to], k) => {
          const lx = rowRight + 8 + k * 10, dy = 10 + (k % 3) * 4;
          inner += line([[rowRight, rowY[from] + dy], [lx, rowY[from] + dy], [lx, rowY[to] + dy], [rowRight + 1, rowY[to] + dy]],
            { color: T.grey, dash: "4 3", arrow: true });
        });
        if (backs.length) anyBack = true;
        yy += 14;
      });
      const h = yy - rowTop;
      rowH = Math.max(rowH, h);
      s += `<!--app ${i}-->`;
      s += panel(x, rowTop, pw, 0, "", {}).replace(/height="0"/, `height="__H${i}__"`);
      s += tile(x + 18, rowTop + 16, 26, initials(app.name));
      s += txt(x + 54, rowTop + 34, app.name, { size: 15, weight: 700, color: T.ink, max: pw - 72 });
      if (app.note) s += txt(x + pw - 18, rowTop + 34, app.note, { size: 11.5, color: T.muted, anchor: "end", max: pw - 90 - measure(app.name, 15, 700) });
      s += inner;
      app._row = rowTop; app._h = h;
    });
    // equalise panel heights per row
    apps.forEach((app, i) => {
      const same = apps.filter((o) => o._row === app._row);
      s = s.replace(`height="__H${i}__"`, `height="${Math.max(...same.map((o) => o._h))}"`);
    });
    y = rowTop + rowH + 22;
    // sign-in relay + QA + gaps
    const blocks = [];
    if (d.signin) {
      let b = "", by = 44;
      (d.signin.chains || []).forEach((c) => {
        b += txt(20, by + 4, up(c.name), { size: 11, weight: 700, color: T.muted, spacing: 1 });
        let x = 130;
        (c.steps || []).forEach((st, k) => {
          const w = measure(st, 11.5, 600) + 20;
          b += rect(x, by - 12, w, 26, { r: 13, fill: T.panel, stroke: T.rule });
          b += txt(x + 10, by + 5, st, { size: 11.5, weight: 600, color: T.ink });
          x += w;
          if (k < c.steps.length - 1) { b += line([[x + 3, by + 1], [x + 19, by + 1]], { arrow: true, color: T.grey }); x += 24; }
        });
        by += 36;
      });
      if ((d.signin.kept || []).length) {
        b += txt(20, by + 4, "KEPT", { size: 11, weight: 700, color: T.muted, spacing: 1 });
        b += chipsRow(130, by - 12, 900, d.signin.kept)[0]; by += 36;
      }
      blocks.push(["Sign-in relay", b, by]);
    }
    if ((d.qa || []).length) {
      let b = "", x = 20, top = 40;
      const right = W - 2 * M - 20;
      d.qa.forEach((q, k) => {
        // the card fits the name beside its badge, measured: a long verdict
        // ("not observable") is wider than a fixed allowance
        const [m, mw] = mark(0, 0, q.result || "not read", { size: 11 });
        const w = Math.min(right - 46, Math.max(measure(q.name, 12, 700) + 12 + 10 + mw + 10, measure(q.note || "", 11) + 24));
        if (k) {
          // more rounds than fit on a line: the next card starts a new line, its arrow in front
          if (x + 26 + w > right) { top += 62; x = 20; }
          b += line([[x + 4, top + 25], [x + 22, top + 25]], { arrow: true, color: T.grey });
          x += 26;
        }
        b += rect(x, top, w, 50, { r: 10, fill: T.white, stroke: T.rule });
        b += txt(x + 12, top + 20, q.name, { size: 12, weight: 700, color: T.ink, max: w - mw - 32 });
        if (q.note) b += txt(x + 12, top + 38, q.note, { size: 11, color: T.muted, max: w - 24 });
        b += `<g transform="translate(${x + w - mw - 10} ${top + 8})">${m}</g>`;
        x += w;
      });
      blocks.push(["Design QA rounds", b, top + 64]);
    }
    blocks.forEach(([title, b, h]) => {
      s += rect(M, y, W - 2 * M, h, { r: 12, fill: T.white, stroke: T.rule, shadow: true });
      s += txt(M + 20, y + 26, up(title), { size: 11, weight: 700, color: T.ink, spacing: 1.2 });
      s += `<g transform="translate(${M} ${y})">${b}</g>`;
      y += h + 16;
    });
    if ((d.gaps || []).length) { const [c, h] = openCard(M, y, W - 2 * M, "Minor gaps", d.gaps); s += c; y += h + 16; }
    s += legend(y + 8, [{ kind: "mark", key: "implemented, tested", label: "built and driven" }, { kind: "mark", key: "changed", label: "built differently" }, { kind: "mark", key: "captured", label: "live capture in 4.5" }]
      .concat(anyBack ? [{ kind: "dash", label: "Back path" }] : []), d.source);
    return svg(y + 30, s);
  }

  // ---- 6. journeys ----------------------------------------------------------
  // d: {eyebrow,title,subtitle,stat, groups:[{name, side:"left"|"right", journeys:[{id,title,steps:[text],
  //     outcome, result, apps:[name]}]}], coverage:[text], next:[text], source}
  function journeyCard(x, y, w, j) {
    const failed = /fail/i.test(j.result || "");
    const steps = j.steps || [];
    const titleLines = wrap(j.title, w - 120, 12.5, 700);
    const outLines = j.outcome ? wrap("→ " + j.outcome, w - 28, 11) : [];
    const h = 34 + titleLines.length * 16 + steps.length * 16 + outLines.length * 15 + 16;
    let s = rect(x, y, w, h, { r: 10, fill: T.white, stroke: failed ? T.accent : T.rule, sw: failed ? 1.4 : 1, shadow: !failed });
    if (failed) s += rect(x, y + 10, 3.5, h - 20, { r: 1.5, fill: T.accent });
    s += txt(x + 14, y + 22, j.id || "", { size: 11, weight: 700, color: T.muted, mono: true });
    const [m, mw] = mark(0, 0, j.result || "not tested", { size: 11 });
    s += `<g transform="translate(${x + w - mw - 12} ${y + 10})">${m}</g>`;
    let dx = x + w - mw - 20;
    (j.apps || []).slice().reverse().forEach((a) => { dx -= 26; s += tile(dx, y + 9, 22, initials(a)); });
    let yy = y + 42;
    titleLines.forEach((l) => { s += txt(x + 14, yy, l, { size: 12.5, weight: 700, color: T.ink }); yy += 16; });
    steps.forEach((st, k) => { s += txt(x + 14, yy, `${k + 1}. ${st}`, { size: 11, color: T.text, max: w - 28 }); yy += 16; });
    outLines.forEach((l) => { s += txt(x + 14, yy + 2, l, { size: 11, weight: 600, color: failed ? T.accent : T.ink }); yy += 15; });
    return [s, h];
  }
  function journeys(d) {
    let s = header(d, "UJ");
    const y0 = 146, gap = 18;
    const cw = (W - 2 * M - 2 * gap) / 3;
    const colY = [y0, y0, y0];
    const place = (col, g) => {
      s += txt(M + col * (cw + gap), colY[col] + 12, up(g.name), { size: 11, weight: 700, color: T.muted, spacing: 1.2 });
      colY[col] += 24;
      (g.journeys || []).forEach((j) => {
        const [c, h] = journeyCard(M + col * (cw + gap), colY[col], cw, j);
        s += c; colY[col] += h + 12;
      });
      colY[col] += 14;
    };
    const left = (d.groups || []).filter((g) => g.side !== "right");
    const right = (d.groups || []).filter((g) => g.side === "right");
    left.forEach((g) => place(0, g));
    right.forEach((g) => place(colY[1] <= colY[2] ? 1 : 2, g));
    if (right.length) {
      const x = M + cw + gap / 2;
      s += line([[x, y0], [x, Math.max(...colY) - 14]], { color: T.rule, sw: 1, dash: "4 4" });
    }
    let y = Math.max(...colY) + 4;
    if ((d.coverage || []).length) {
      s += sectionLabel(M, y + 12, null, "Write-path coverage");
      const [c, h] = chipsRow(M, y + 24, W - 2 * M, d.coverage); s += c; y += 36 + h;
    }
    if ((d.next || []).length) { const [c, h] = openCard(M, y, W - 2 * M, "Next steps", d.next); s += c; y += h + 14; }
    s += legend(y + 8, [{ kind: "mark", key: "pass", label: "driven, held" }, { kind: "mark", key: "fail", label: "driven, broke" }, { kind: "mark", key: "partial", label: "partly held" }, { kind: "mark", key: "not observable", label: "could not be driven" }, { kind: "mark", key: "not built", label: "not built" }], d.source);
    return svg(y + 30, s);
  }

  // ---- 7. workflow / lifecycle state diagram --------------------------------
  // d: {eyebrow,title,subtitle,stat, states:[{id,label,app,status}], start:id, end:[id],
  //     transitions:[{from,to,label,by,refused}], calledBy:[text],
  //     workflows:[{name, trigger, steps:[text], app}], source}
  function states(d) {
    let s = header(d, "WF");
    const st = d.states || [];
    const ids = st.map((x) => x.id);
    const out = Object.fromEntries(ids.map((i) => [i, []]));
    const tr = (d.transitions || []).filter((t) => {
      if (out[t.from] && out[t.to] !== undefined) return true;
      problem(`transition ${t.from} → ${t.to} names a state that is not in states`);
      return false;
    });
    if (d.start && !out[d.start]) problem(`start "${d.start}" is not in states`);
    [].concat(d.end || []).forEach((e) => { if (!out[e]) problem(`end state "${e}" is not in states`); });
    tr.forEach((t) => { if (t.from !== t.to && !t.refused) out[t.from].push(t.to); });
    // break cycles (DFS back edges), then longest-path layers
    const back = new Set(), seen = {}, onStack = {};
    const dfs = (u) => { seen[u] = onStack[u] = true; out[u].forEach((v) => { if (onStack[v]) back.add(u + ">" + v); else if (!seen[v]) dfs(v); }); onStack[u] = false; };
    // only roots that are states: a bad start is reported above, not traversed
    [d.start].concat(ids).forEach((u) => { if (u && Object.prototype.hasOwnProperty.call(out, u) && !seen[u]) dfs(u); });
    const layer = Object.fromEntries(ids.map((i) => [i, 0]));
    for (let k = 0; k < ids.length; k++) tr.forEach((t) => { if (t.from !== t.to && !t.refused && !back.has(t.from + ">" + t.to)) layer[t.to] = Math.max(layer[t.to], layer[t.from] + 1); });
    const layers = [];
    ids.forEach((i) => { (layers[layer[i]] = layers[layer[i]] || []).push(i); });
    // Node width shrinks as the widest layer grows (down to 140 px); a layer
    // wider than that wraps onto a second row. 70 px stays free on the left
    // for return paths and 90 px on the right for skip lanes and self-loops.
    const nodeH = 56, vgap = 74, y0 = 176, box = {};
    const left = M + 70, avail = W - 2 * M - 160;
    const hGapFor = (n) => (n <= 4 ? 70 : Math.max(30, 70 - 8 * (n - 4)));
    const MIN_NODE = 140;
    const maxFit = Math.max(1, Math.floor((avail + 30) / (MIN_NODE + 30)));
    const widest = Math.min(maxFit, Math.max(1, ...layers.map((L) => (L || []).length)));
    const hGap = hGapFor(widest);
    const nodeW = Math.min(200, (avail - (widest - 1) * hGap) / widest);
    let vrow = 0;
    const rowOf = {};
    layers.forEach((L) => {
      L = L || [];
      if (L.length > maxFit && typeof console !== "undefined") console.warn(`DiagramKit: ${L.length} states in one layer; wrapped onto ${Math.ceil(L.length / maxFit)} rows`);
      for (let c = 0; c < L.length; c += maxFit) {
        const part = L.slice(c, c + maxFit);
        const total = part.length * nodeW + (part.length - 1) * hGap;
        let x = left + (avail - total) / 2;
        part.forEach((i) => { box[i] = { x, y: y0 + vrow * (nodeH + vgap), w: nodeW, h: nodeH }; rowOf[i] = vrow; x += nodeW + hGap; });
        vrow++;
      }
    });
    const nodes = Object.values(box);
    let skips = 0;
    // start dot
    let body = "";
    if (d.start && box[d.start]) {
      const b = box[d.start];
      body += `<circle cx="${b.x + b.w / 2}" cy="${y0 - 44}" r="9" fill="${T.ink}"/>`;
      body += line([[b.x + b.w / 2, y0 - 35], [b.x + b.w / 2, b.y - 2]], { arrow: true });
    }
    // Forward transitions drawn down a column and across the gap below their
    // state: a merge (several into one state) shares the target's drop, so its
    // labels go on each source's own segment instead.
    const fwdPts = (a, b) => {
      const x0 = a.x + a.w / 2, x1 = b.x + b.w / 2, ya = a.y + a.h, yb = b.y, my = ya + vgap / 2;
      return Math.abs(x0 - x1) < 2 ? [[x0, ya], [x1, yb]] : [[x0, ya], [x0, my], [x1, my], [x1, yb]];
    };
    const inN = {}, outN = {};
    tr.forEach((t) => {
      const a = box[t.from], b = box[t.to];
      if (!a || !b || t.from === t.to || t.refused || back.has(t.from + ">" + t.to) || b.y < a.y) return;
      if (hits(fwdPts(a, b), nodes.filter((n) => n !== a && n !== b), 2)) return;
      inN[t.to] = (inN[t.to] || 0) + 1; outN[t.from] = (outN[t.from] || 0) + 1;
    });
    let edges = "", labels = "";
    tr.forEach((t, k) => {
      const a = box[t.from], b = box[t.to];
      if (!a || !b) return;
      const col = t.refused ? T.accent : T.text;
      const lab = [t.label, t.by ? "by " + t.by : ""].filter(Boolean);
      if (t.from === t.to) {
        const x = a.x + a.w, yy = a.y + a.h / 2;
        edges += `<path d="M${x} ${yy - 12} C${x + 50} ${yy - 40}, ${x + 50} ${yy + 40}, ${x} ${yy + 12}" fill="none" stroke="${col}" stroke-width="1.4" marker-end="url(#dk-arrow)"${t.refused ? ' stroke-dasharray="6 5"' : ""}/>`;
        labels += labelPill(x + 70, yy, lab, { color: t.refused ? T.accent : T.text });
        return;
      }
      if (back.has(t.from + ">" + t.to) || b.y < a.y) {
        // route a back edge round the left of every state it passes
        const span = nodes.filter((n) => n.y >= Math.min(a.y, b.y) && n.y <= Math.max(a.y, b.y));
        const lx = Math.min(...span.map((n) => n.x)) - 40 - (k % 3) * 14;
        const pts = [[a.x, a.y + a.h / 2], [lx, a.y + a.h / 2], [lx, b.y + b.h / 2], [b.x, b.y + b.h / 2]];
        edges += line(pts, { arrow: true, dash: t.refused || true, color: col });
        labels += labelPill(lx, (a.y + b.y + b.h) / 2, lab, { color: t.refused ? T.accent : T.text });
        return;
      }
      if (t.refused) {
        const pts = [[a.x + a.w / 2 + 30, a.y + a.h], [b.x + b.w / 2 + 30, b.y]];
        edges += line(pts, { arrow: true, dash: true, color: col });
        labels += labelPill((pts[0][0] + pts[1][0]) / 2 + 40, (pts[0][1] + pts[1][1]) / 2, lab, { color: T.accent });
        return;
      }
      const x0 = a.x + a.w / 2, x1 = b.x + b.w / 2, ya = a.y + a.h, yb = b.y;
      const my = ya + vgap / 2;
      const pts = fwdPts(a, b);
      if (hits(pts, nodes.filter((n) => n !== a && n !== b), 2)) {
        // a transition that skips a row: a lane on the right, clear of every state
        const span = nodes.filter((n) => n.y >= a.y && n.y <= b.y);
        const sk = skips++ % 3;
        const lx = Math.max(...span.map((n) => n.x + n.w)) + 30 + sk * 16;
        const sp = [[a.x + a.w, a.y + a.h / 2], [lx, a.y + a.h / 2], [lx, b.y + b.h / 2], [b.x + b.w, b.y + b.h / 2]];
        edges += line(sp, { arrow: true, color: col });
        // neighbouring lanes are 16 px apart: stagger their labels so no pill covers another
        labels += labelPill(lx, (a.y + a.h / 2 + b.y + b.h / 2) / 2 + (sk - 1) * 30, lab);
        return;
      }
      edges += line(pts, { arrow: true, color: col });
      // on a fan-out the label sits on the target's own drop, so it can't be
      // read as belonging to a neighbour's branch; into a merge, that drop is
      // shared, so the label sits on the source's own rise (or, when the source
      // fans out too, on this edge's own run across)
      const straight = Math.abs(x0 - x1) < 2;
      if ((inN[t.to] || 0) > 1) labels += straight || outN[t.from] === 1 ? labelPill(x0, (ya + my) / 2, lab) : labelPill((x0 + x1) / 2, my, lab);
      else labels += straight ? labelPill(x0, (ya + yb) / 2, lab) : labelPill(x1, (my + yb) / 2, lab);
    });
    st.forEach((n) => {
      const b = box[n.id];
      const isEnd = [].concat(d.end || []).includes(n.id);
      body += rect(b.x, b.y, b.w, b.h, { r: 28, fill: T.white, stroke: isEnd ? T.ink : T.grey, sw: isEnd ? 2.4 : 1.2, shadow: true });
      if (n.app) body += tile(b.x + 12, b.y + 15, 26, initials(n.app));
      const tx = n.app ? b.x + 46 : b.x + b.w / 2;
      const tmax = n.app ? b.w - 58 : b.w - 28;
      body += txt(tx, b.y + (n.status ? 25 : 33), n.label || n.id, { size: 13.5, weight: 700, color: T.ink, anchor: n.app ? null : "middle", max: tmax });
      if (n.status) body += txt(tx, b.y + 42, n.status, { size: 11, color: T.muted, anchor: n.app ? null : "middle", max: tmax });
    });
    s += edges + body + labels;
    let y = y0 + vrow * (nodeH + vgap) - vgap + 30;
    if ((d.calledBy || []).length) {
      s += sectionLabel(M, y + 12, null, "Called by");
      const [c, h] = chipsRow(M + 100, y - 4, W - 2 * M - 100, d.calledBy); s += c; y += h + 22;
    }
    const wf = d.workflows || [];
    if (wf.length) {
      const n = Math.min(wf.length, 3), gap = 18, cw = (W - 2 * M - gap * (n - 1)) / n;
      let rowY = y, rowH = 0;
      wf.forEach((w, i) => {
        if (i && i % n === 0) { rowY += rowH + gap; rowH = 0; }
        const x = M + (i % n) * (cw + gap);
        const [b, bh] = bullets(x + 18, rowY + (w.trigger ? 78 : 62), cw - 36, w.steps || [], { color: T.ink });
        const h = bh + (w.trigger ? 86 : 70);
        s += rect(x, rowY, cw, h, { r: 12, fill: T.white, stroke: T.rule, shadow: true });
        s += tile(x + 16, rowY + 14, 26, initials(w.app || w.name));
        s += txt(x + 52, rowY + 32, w.name, { size: 13.5, weight: 700, color: T.ink, max: cw - 70 });
        if (w.trigger) s += txt(x + 18, rowY + 52, w.trigger, { size: 11, color: T.muted, max: cw - 36 });
        s += b; rowH = Math.max(rowH, h);
      });
      y = rowY + rowH + 16;
    }
    s += legend(y + 8, [{ kind: "edge", label: "Transition (label: action · who acts)" }, { kind: "dash", label: "Return path or refused action" }], d.source);
    return svg(y + 30, s);
  }

  const LAYOUTS = { landscape, er, mapping, drilldown, sitemap, journeys, states };

  function render(name, data, el) {
    if (!LAYOUTS[name]) throw new Error("Unknown diagram layout: " + name + ". Known: " + Object.keys(LAYOUTS).join(", "));
    _problems = []; _legendExtra = 0;
    let out = LAYOUTS[name](data || {});
    if (el) {
      el.innerHTML = out;
      // The kit sizes text by estimate; in a browser, check the drawn result.
      // Anything past the picture's edge is clipped in the PNG, so it is
      // reported under the picture instead of lost in silence.
      const off = offCanvas(el.querySelector("svg"));
      if (off.length) {
        const extra = _problems.concat([`${off.length} label${off.length > 1 ? "s run" : " runs"} past the edge of the picture and ` +
          `${off.length > 1 ? "are" : "is"} cut off (first: "${off[0]}"): shorten ${off.length > 1 ? "them" : "it"} or split the picture`]);
        _problems = extra.slice(); _legendExtra = 0;
        out = LAYOUTS[name](data || {});
        extra.forEach(problem);
        el.innerHTML = out;
      }
    }
    return out;
  }
  // Text in svg drawn past its left or right edge (client rects, so text
  // inside a translated group counts too). Empty outside a browser.
  function offCanvas(svgEl) {
    if (!svgEl || typeof svgEl.getBoundingClientRect !== "function") return [];
    const box = svgEl.getBoundingClientRect();
    if (!box.width) return [];
    const scale = box.width / W;
    return [...svgEl.querySelectorAll("text")].filter((t) => {
      const r = t.getBoundingClientRect();
      return r.width && (r.left < box.left - scale || r.right > box.right + scale);
    }).map((t) => t.textContent);
  }

  root.DiagramKit = {
    render, layouts: LAYOUTS, tokens: T, kinds: KINDS, marks: MARKS, maxHeight: MAX_H, minType: MIN_TYPE,
    problems: () => _problems.slice(),
    // primitives, for a one-off picture in the same style
    parts: { header, legend, panel, entityCard, connect, labelPill, mark, chip, tile, bar, rect, line, txt, wrap, measure, svg, initials },
  };
})(typeof window !== "undefined" ? window : globalThis);
