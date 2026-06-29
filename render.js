/* ============================================================================
 * render.js — the cat-bond explainer's vanilla render.
 *
 * Ponytail justification: this IS the render, not a framework. No client state,
 * no routing, no reactivity, no dependencies. It does exactly two jobs — parse
 * the inline #claims evidence island, and compose every displayed string / SVG
 * bar / table row FROM those records, writing them into the scaffold slots in
 * index.html. It is the mechanism that enforces the evidence-integrity contract
 * (every number lives once; the EC-ID swap is a data-only edit), so it is
 * required, not over-engineering.
 *
 * Loaded as a CLASSIC <script defer> — NEVER an ES module (modules apply
 * stricter CORS and fail to load over file://, Codex HIGH-3).
 *
 * Public entry point: window.renderExplainer(). IDEMPOTENT — safe to call
 * repeatedly; each call clears/overwrites the slots it owns (replaceChildren /
 * textContent), never appends duplicates. The defer bootstrap calls it once.
 * The Task-2 EC-ID acceptance test AND plan-04's Gate-1 live proof both call
 * THIS function after editing the island JSON.
 * ========================================================================== */

(function () {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';

  /* Per-cite unique anchor-name counter so each ⓘ panel anchors to ITS OWN
     trigger (CSS anchor positioning) — the popup opens next to the button it
     belongs to, consistently, instead of jumping to screen center. */
  var CITE_UID = 0;

  /* ---- island location + parse (Codex MED-1 / LOW-12) -------------------
   * GENERALIZED (Plan 02 / C5): the SAME reader locates #claims (default,
   * unchanged for all existing Lens-A call sites), #lensb, OR #chile. Same
   * type guard + same <\/script> un-escape + JSON.parse. */
  function readIsland(doc, id) {
    id = id || 'claims';
    var el = doc.getElementById(id);
    if (!el) throw new Error('evidence island #' + id + ' not found');
    var type = el.getAttribute && el.getAttribute('type');
    if (type !== 'application/json') {
      throw new Error('#' + id + ' is not type="application/json" (got ' + type + ')');
    }
    var raw = el.textContent;
    /* Un-escape any literal </script> written as <\/script> in source. */
    return JSON.parse(raw.replace(/<\\\//g, '</'));
  }

  function indexById(records) {
    var by = {};
    for (var i = 0; i < records.length; i++) {
      by[records[i].claim_id] = records[i];
    }
    return by;
  }

  /* Index a record array by an ARBITRARY key (C5). Lens B keys by 'label'
     (NOT claim_id — #lensb records carry no claim_id). Last write wins; the
     #lensb checked-copy gate already asserts labels are unique. */
  function indexBy(records, key) {
    var by = {};
    for (var i = 0; i < records.length; i++) {
      var k = records[i] ? records[i][key] : null;
      if (k != null) by[k] = records[i];
    }
    return by;
  }

  /* ---- value resolution (Codex HIGH-2: deref value_ref/magnitude_ref) --- */
  function resolveValue(rec, by) {
    if (!rec) return null;
    if (typeof rec.value === 'number') return rec.value;
    var refId = rec.value_ref || rec.magnitude_ref;
    if (refId && by[refId] && typeof by[refId].value === 'number') {
      return by[refId].value;
    }
    return null;
  }

  /* ---- string composition (Codex HIGH-9: never hand-typed in markup) ---- */
  function fmtNumber(rec, by) {
    var v = resolveValue(rec, by);
    if (v === null) return rec.magnitude_note || '';
    var sign = rec.sign === '+' ? '+' : rec.sign === '-' ? '−' : '';
    return sign + v + (rec.unit || '');
  }

  /* Substitute every {claim_id} token in a template with that record's
     composed value (precise build-up values for the basis note). */
  function composeTemplate(tmpl, by) {
    return tmpl.replace(/\{([a-zA-Z0-9_.]+)\}/g, function (m, id) {
      var ref = by[id];
      if (!ref) return m;
      var v = resolveValue(ref, by);
      if (v !== null) {
        var unit = ref.unit && ref.unit !== '%' ? ref.unit : '';
        return v + unit;
      }
      return ref.name || m;
    });
  }

  /* rendered_cite = final + future_ec_id ? future_ec_id : primer_ref (HIGH-1) */
  function renderedCite(rec) {
    if (rec.replacement_status === 'final' && rec.future_ec_id) {
      return rec.future_ec_id;
    }
    return rec.primer_ref || '';
  }

  /* ---- small DOM helpers ------------------------------------------------ */
  function h(doc, tag, attrs, kids) {
    var node = doc.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!attrs.hasOwnProperty(k)) continue;
        if (k === 'text') node.textContent = attrs[k];
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (kids) {
      for (var i = 0; i < kids.length; i++) {
        if (kids[i] != null) node.appendChild(kids[i]);
      }
    }
    return node;
  }
  function svg(doc, tag, attrs) {
    var node = doc.createElementNS ? doc.createElementNS(SVGNS, tag) : doc.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (attrs.hasOwnProperty(k)) node.setAttribute(k, attrs[k]);
      }
    }
    return node;
  }
  function clear(node) {
    if (!node) return;
    if (node.replaceChildren) node.replaceChildren();
    else node.textContent = '';
  }
  function slot(host, name) {
    if (host.querySelector) return host.querySelector('[data-slot="' + name + '"]');
    return null;
  }
  function show(node) { if (node && node.removeAttribute) node.removeAttribute('hidden'); }
  function hide(node) { if (node && node.setAttribute) node.setAttribute('hidden', ''); }

  /* An inline ⓘ glyph as inline SVG (NEVER an emoji — DESIGN §6). */
  function infoGlyph(doc, cls) {
    var s = svg(doc, 'svg', { 'class': cls, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false' });
    s.appendChild(svg(doc, 'circle', { cx: '8', cy: '8', r: '7', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5' }));
    s.appendChild(svg(doc, 'circle', { cx: '8', cy: '4.5', r: '1', fill: 'currentColor' }));
    s.appendChild(svg(doc, 'rect', { x: '7.25', y: '6.75', width: '1.5', height: '5', rx: '0.5', fill: 'currentColor' }));
    return s;
  }

  /* A cite affordance (S5): a block-context <details> revealing the COMPOSED
     cite + source line + basis note + provisional label. Carries data-cite-for
     so the acceptance test / Gate-1 can read the rendered cite by claim_id. */
  function citeAffordance(doc, rec, by, opts) {
    var suppressBasis = opts && opts.suppressBasis;
    /* Single trim (LOW-b): compute the caveat ONCE; reuse for the render gate
       AND the dd text. NEVER call .trim() twice. */
    var caveat = typeof rec.visible_caveat === 'string' ? rec.visible_caveat.trim() : '';
    var anchorName = '--cite-' + (CITE_UID++);
    var det = h(doc, 'details', { 'class': 'cite', 'data-claim': rec.claim_id });
    var sum = doc.createElement('summary');
    sum.setAttribute('class', 'cite__btn');
    sum.setAttribute('style', 'anchor-name:' + anchorName);
    /* Widened accessible name (D-03): the panel now bundles caveat + provenance,
       not just a source, so the name reads "Evidence details for …". The override
       masks NO visible text — the summary's only visible content is the decorative
       infoGlyph SVG (aria-hidden), so there is no visible label to suppress
       (MEDIUM-4, verified in 07-RESEARCH § Component Inventory). setAttribute only;
       never string-built markup. */
    sum.setAttribute('aria-label', 'Evidence details for ' + (rec.name || rec.claim_id));
    sum.appendChild(infoGlyph(doc, 'cite__glyph'));
    det.appendChild(sum);

    var panel = h(doc, 'dl', { 'class': 'cite__panel', style: 'position-anchor:' + anchorName });
    panel.appendChild(h(doc, 'div', null, [
      h(doc, 'dt', { text: 'Source ref' }),
      h(doc, 'dd', { 'class': 'cite-ref', 'data-cite-for': rec.claim_id, text: renderedCite(rec) })
    ]));
    if (rec.source_line) {
      panel.appendChild(h(doc, 'div', null, [
        h(doc, 'dt', { text: 'Source line' }),
        h(doc, 'dd', { text: rec.source_line })
      ]));
    }
    if (rec.basis_note && !suppressBasis) {
      panel.appendChild(h(doc, 'div', null, [
        h(doc, 'dt', { text: 'Basis' }),
        h(doc, 'dd', { text: composeTemplate(rec.basis_note, by) })
      ]));
    }
    /* Caveat row (D-01) — conditional: render ONLY when visible_caveat is a
       non-empty trimmed string (single-trim above). Whitespace-only/missing does
       NOT render. Escape-safe via {text} → textContent. */
    if (caveat.length > 0) {
      panel.appendChild(h(doc, 'div', null, [
        h(doc, 'dt', { text: 'Caveat' }),
        h(doc, 'dd', { 'class': 'cite-caveat', text: caveat })
      ]));
    }
    /* Catalog status row (D-03, finality ≠ confidence) — neutral provenance,
       NO green/--color-positive. The else-branch is unambiguously "provisional"
       because replacement_status is a CLOSED BINARY set {"final","provisional"}
       enforced upstream by the Plan-01 invariant test (one-way-implications +
       presence/golden-table sections reject any other value), so the fallback
       cannot swallow an unknown state (LOW-c). */
    panel.appendChild(h(doc, 'div', null, [
      h(doc, 'dt', { text: 'Catalog status' }),
      h(doc, 'dd', { 'class': 'cite-catalog-status',
        text: rec.replacement_status === 'final' ? 'finalized' : 'provisional' })
    ]));
    det.appendChild(panel);
    return det;
  }

  function confidencePill(doc, conf) {
    return h(doc, 'span', { 'class': 'confidence confidence--' + String(conf || '').toLowerCase(), text: conf });
  }

  /* ---- KPI strip (cockpit headline tiles) ------------------------------
   * The four scannable headline figures, composed from EXISTING #claims
   * records — NO new numbers, NO literal in markup (the value is resolved
   * from the record, exactly like every other figure). Each tile carries the
   * SAME citeAffordance the figures use (per-tile source line + EC-ID/status).
   * NEUTRAL emphasis ONLY: a KPI value renders in ink, never gain-green/loss-
   * red — a tile must not imply "good/bad" (Codex trap). The descriptive LABEL
   * carries the meaning, so the magnitude is shown sign-less (the expected-loss
   * tile shows its magnitude; its subtractive role is the waterfall's job). */
  var KPI_TILES = [
    { id: 'wf.total', label: 'Total return', approx: true }, // rounded headline total — shown with ≈, exactly like the waterfall total
    { id: 'ev.insurance_yield', label: 'Insurance spread' },
    { id: 'ev.el', label: 'Expected loss' },
    { id: 'ev.underwriting_margin', label: 'Underwriting margin' }
  ];
  function buildKpis(doc, host, by) {
    var strip = slot(host, 'kpi-strip');
    if (!strip) return;
    clear(strip);
    for (var i = 0; i < KPI_TILES.length; i++) {
      var t = KPI_TILES[i];
      var rec = by[t.id];
      var v = rec ? resolveValue(rec, by) : null;
      if (v === null) continue; // omit a tile with no sourced value, never render an empty/bare number
      var val = (t.approx ? '≈' : '') + v + (rec.unit || ''); // magnitude, sign-less (label carries meaning)
      strip.appendChild(h(doc, 'div', { 'class': 'kpi-tile' }, [
        h(doc, 'div', { 'class': 'kpi-tile__head' }, [
          h(doc, 'p', { 'class': 'kpi-tile__label', text: t.label }),
          h(doc, 'div', { 'class': 'kpi-tile__cite' }, [citeAffordance(doc, rec, by)])
        ]),
        h(doc, 'span', { 'class': 'kpi-tile__val num', text: val })
      ]));
    }
  }

  /* ---- S2 waterfall ----------------------------------------------------- */
  /* Geometry from PRECISE ev.* values; labels from ROUNDED wf.* records. */
  function buildWaterfall(doc, section, by) {
    var sv = slot(section, 'waterfall-svg');
    var legend = slot(section, 'waterfall-legend');
    var basis = slot(section, 'basis-note');
    var cap = slot(section, 'waterfall-figcaption');
    var title = slot(section, 'wf-title');
    var desc = slot(section, 'wf-desc');

    var pV = resolveValue(by['ev.insurance_yield'], by); // precise gross insurance yield
    var cV = resolveValue(by['wf.collateral_yield'], by); // collateral leg
    var eV = resolveValue(by['ev.el'], by);               // precise expected loss
    var tV = resolveValue(by['ev.total'], by);            // precise total (stack endpoint)

    if (title) title.textContent = 'Return waterfall: collateral yield and gross insurance yield build up, expected loss subtracts, resolving to the total return.';
    if (desc) desc.textContent = 'A signed build-up. Two positive legs (collateral and gross insurance yield) stack up; the expected-loss leg subtracts; the final bar is the total return. Exact figures are in the legend below.';

    /* Remove any bars from a prior render (idempotent); keep title/desc. */
    /* Remove every drawn primitive BY CLASS TOKEN so a re-render (incl. a
       breakpoint crossing that swaps the horizontal/narrow layout) never stacks
       duplicates, while any static/decorative SVG children added later AND the
       <title>/<desc> a11y nodes are preserved. Token-match (not === ) so the
       multi-class narrow bar "waterfall__bar waterfall__bar--h" is also cleared. */
    var DRAWN_RE = /(^|\s)waterfall__(bar|baseline|connector|vallabel|catlabel|nodata)(\s|$)/;
    function clearBars() {
      if (!sv) return;
      var kids = sv.childNodes ? Array.prototype.slice.call(sv.childNodes) : [];
      for (var ki = 0; ki < kids.length; ki++) {
        var k = kids[ki];
        var nm = (k.getAttribute && k.getAttribute('class')) || '';
        if (DRAWN_RE.test(nm)) sv.removeChild(k);
      }
    }
    clearBars();

    /* S2 missing-value treatment: if any required leg is absent, draw NO bars —
       render an explicit, labeled "no data" state instead of a malformed bar
       with NaN geometry (Codex W4). Distinct from a broken/blank figure. */
    if (cV === null || pV === null || eV === null || tV === null) {
      clearBars();
      clear(legend);
      if (sv) {
        var msg = svg(doc, 'text', {
          'class': 'waterfall__nodata', x: '200', y: '120',
          'text-anchor': 'middle', fill: 'var(--color-text-muted)'
        });
        msg.textContent = 'No data — the return build-up could not be sourced.';
        sv.appendChild(msg);
      }
      if (basis) basis.textContent = '';
      clear(cap);
      cap.appendChild(h(doc, 'span', { text: 'No data — one or more return legs are missing from the evidence island.' }));
      return;
    }

    function fillFor(kind) {
      return kind === 'neg' ? 'var(--viz-negative)'
        : kind === 'total' ? 'var(--viz-total)' : 'var(--viz-positive)';
    }

    /* Narrow band (≤30rem): render the four legs as a VERTICAL signed build-up
       (taller viewBox, bars stacked top-to-bottom) rather than the scaled-down
       horizontal chart the spec rejected. SAME precise ev.* geometry + SAME
       rounded labels; only the layout axis swaps. JS branch, never a CSS
       transform (fragile SVG theater). matchMedia is re-evaluated each render so
       the breakpoint-change listener below produces the correct layout (Codex
       W2). SVG coords are exempt from token rules. */
    var isNarrow = false;
    var win = (typeof window !== 'undefined') ? window : null;
    try { isNarrow = !!(win && win.matchMedia && win.matchMedia('(max-width: 30rem)').matches); }
    catch (e) { isNarrow = false; }

    if (isNarrow) {
      /* Vertical: precise units-per-percent on the X axis, bars stacked down Y.
         Taller viewBox so four rows fit; total stack width (cV+pV ≈ 10.7%) fits
         inside x=180 at UPP=14 with the x0=20 left gutter. */
      /* Four rows occupy y=14..148 (row pitch 32, bar h 38); height 160 crops to
         content + a small bottom gutter — no dead vertical void below the bars. */
      if (sv) sv.setAttribute('viewBox', '0 0 240 160');
      var vUPP = 14, vX0 = 20, vBH = 56, vGap = 84, vRowGap = 14;

      function vbar(row, leftPct, widthPct, kind, delay) {
        if (!sv) return;
        var y = vRowGap + row * (vBH + vRowGap - 38);
        var x = vX0 + leftPct * vUPP;
        var w = widthPct * vUPP;
        sv.appendChild(svg(doc, 'rect', {
          'class': 'waterfall__bar waterfall__bar--h', x: x, y: y, width: w, height: 38, rx: 3, fill: fillFor(kind),
          style: '--bar-origin:' + x + 'px ' + (y + 19) + 'px;--bar-delay:' + delay + 'ms'
        }));
      }
      /* leg 1: collateral from 0; leg 2: insurance stacks on top of collateral;
         leg 3: EL subtracts back from the (collateral+insurance) top; leg 4:
         total from 0. Same signed build-up as the horizontal layout. */
      vbar(0, 0, cV, 'pos', 0);
      vbar(1, cV, pV, 'pos', 80);
      vbar(2, cV + pV - eV, eV, 'neg', 160);
      vbar(3, 0, tV, 'total', 240);
    } else {
      /* Horizontal waterfall — operator Gate-4 redesign. A COMPACT chart (shorter
         viewBox so the bars read trim, not towering) that reads as a build-up on
         its own: a baseline, running-total CONNECTOR lines linking each step to
         the next, and value + category labels drawn ON the chart. Geometry is
         precise (cV/pV/eV/tV resolved from ev.* / wf.collateral records); the
         on-bar VALUE labels show the ROUNDED display set composed via fmtNumber
         (same source as the legend) — never a hand-typed numeral. viewBox coords
         + SVG text font-size (user units) are exempt from token rules. */
      if (sv) sv.setAttribute('viewBox', '0 0 480 200');
      var UPP = 12, baseY = 150, x0 = 44, bw = 60, gap = 108;

      /* baseline under every bar */
      sv.appendChild(svg(doc, 'line', {
        'class': 'waterfall__baseline',
        x1: x0 - 12, y1: baseY, x2: x0 + gap * 3 + bw + 12, y2: baseY
      }));

      function bar(idx, topPct, heightPct, kind, delay, valLabel, catLabel) {
        if (!sv) return;
        var x = x0 + gap * idx;
        var hgt = heightPct * UPP;
        var y = baseY - topPct * UPP;
        sv.appendChild(svg(doc, 'rect', {
          'class': 'waterfall__bar', x: x, y: y, width: bw, height: hgt, rx: 3, fill: fillFor(kind),
          style: '--bar-origin:' + (y + hgt) + 'px;--bar-delay:' + delay + 'ms'
        }));
        var vl = svg(doc, 'text', {
          'class': 'waterfall__vallabel', x: x + bw / 2, y: y - 8, 'text-anchor': 'middle', 'font-size': '13'
        });
        vl.textContent = valLabel;
        sv.appendChild(vl);
        var cl = svg(doc, 'text', {
          'class': 'waterfall__catlabel', x: x + bw / 2, y: baseY + 22, 'text-anchor': 'middle', 'font-size': '11'
        });
        cl.textContent = catLabel;
        sv.appendChild(cl);
      }

      /* connector at the running-total level between step idx and idx+1 */
      function connector(idx, runPct) {
        if (!sv) return;
        var y = baseY - runPct * UPP;
        sv.appendChild(svg(doc, 'line', {
          'class': 'waterfall__connector',
          x1: x0 + gap * idx + bw, y1: y, x2: x0 + gap * (idx + 1), y2: y
        }));
      }

      /* rounded DISPLAY labels (composed, not typed) — match the legend exactly */
      var lblC = fmtNumber(by['wf.collateral_yield'], by);
      var lblP = fmtNumber(by['wf.risk_premium'], by);
      var lblE = fmtNumber(by['wf.expected_loss'], by);
      var lblT = '≈' + fmtNumber(by['wf.total'], by);

      bar(0, cV, cV, 'pos', 0, lblC, 'Collateral');
      bar(1, cV + pV, pV, 'pos', 80, lblP, 'Insurance');
      bar(2, cV + pV, eV, 'neg', 160, lblE, 'Expected loss');
      bar(3, tV, tV, 'total', 240, lblT, 'Total');

      connector(0, cV);        // top of collateral → base of insurance
      connector(1, cV + pV);   // top of insurance → top of the EL deduction
      connector(2, tV);        // bottom of EL (= total) → top of total bar
    }

    /* Legend — ROUNDED display labels, OUTSIDE the role="img" svg. */
    clear(legend);
    var rows = [
      { rec: by['wf.collateral_yield'], cls: 'sign--pos' },
      { rec: by['wf.risk_premium'], cls: 'sign--pos' },
      { rec: by['wf.expected_loss'], cls: 'sign--neg' },
      { rec: by['wf.total'], cls: 'sign--total' }
    ];
    for (var i = 0; i < rows.length; i++) {
      var rec = rows[i].rec;
      var prefix = rec.claim_id === 'wf.total' ? '≈' : '';
      /* name + its ⓘ cite sit together (operator Gate-4: the info bubble next to
         the heading, not orphaned on its own row). The cite's disclosure panel
         overlays full-width below the row (explainer.css). */
      var main = h(doc, 'span', { 'class': 'waterfall__label-main' }, [
        h(doc, 'span', { 'class': 'name', text: rec.name })
      ]);
      /* Per-leg cite affordance (07-03 gap-closure): each of the 3 finalized
         backed-with-caveat legs (collateral_yield / risk_premium / expected_loss)
         carries its own reachable Caveat + EC-ID + Catalog-status via the SAME
         citeAffordance helper. EXCLUDE wf.total — its cite already lives in the
         figcaption below; double-citing it would duplicate the disclosure. */
      if (rec.claim_id !== 'wf.total') {
        main.appendChild(citeAffordance(doc, rec, by));
      }
      var li = h(doc, 'li', { 'class': 'waterfall__label' }, [
        h(doc, 'span', { 'class': 'sign ' + rows[i].cls, text: rec.sign === '-' ? '−' : (rec.sign || '=') }),
        main,
        h(doc, 'span', { 'class': 'num', text: prefix + fmtNumber(rec, by) })
      ]);
      legend.appendChild(li);
    }

    /* Basis note (07-03 gap-closure): escape-safe arithmetic text + an appended
       wf.basis_note cite so its caveat is reachable (suppressBasis: the note IS
       the basis). data-covers links the 3 interpolated ev.* numbers (no standalone
       cite) to this governing cite. ev.total is omitted: it's the D-04 held-
       provisional total — a finalized cite must not vouch for it (its status lives
       in the adjacent wf.total figcaption cite). */
    if (basis) {
      clear(basis);
      basis.appendChild(h(doc, 'span', { text: composeTemplate(by['wf.basis_note'].basis_note, by) }));
      var bc = citeAffordance(doc, by['wf.basis_note'], by, { suppressBasis: true });
      bc.setAttribute('data-covers', 'ev.insurance_yield ev.el ev.underwriting_margin');
      basis.appendChild(bc);
    }

    /* figcaption: source line + cite — OUTSIDE the role="img" svg (MED-7). */
    clear(cap);
    cap.appendChild(h(doc, 'span', { text: 'Source: ' + (by['wf.total'].source_line || '') + '. Provisional, primer-seeded.' }));
    cap.appendChild(citeAffordance(doc, by['wf.total'], by));
  }

  /* Driver rows whose NAME introduces a jargon term that is otherwise only in
     the footer glossary. For these, render a SHORT plain-English apposition at
     this first-use point (W3) — composed from the jg.* record's definition, so
     evidence integrity holds and check-evidence stays green. This is editorial
     prose at the point of use, NOT a 4th–7th popover affordance (over-affordance
     would read "instrumented, not editorial"). The glossary stays as the full
     backstop; the 3 existing inline popovers (EL / attachment / basis risk) are
     untouched. Terms with no in-body first use (loss creep, collateral trapping,
     mark-to-market) have no first-use sentence to annotate and remain glossary-
     only — annotating an unused term would be invented usage. */
  var DRIVER_FIRST_USE = {
    'dr.attachment_exhaustion': 'jg.exhaustion',
    'dr.collateral_leg': 'jg.collateral_leg',
    'dr.trigger_basis_risk': 'jg.trigger',
    'dr.multiple_diagnostic': 'jg.multiple'
  };

  /* ---- S3 driver table -------------------------------------------------- */
  function buildTable(doc, tbody, records, by) {
    clear(tbody);
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      if (rec.kind !== 'driver_row') continue;
      var tr = h(doc, 'tr', rec.is_diagnostic ? { 'class': 'is-diagnostic' } : null);

      var nameCell = h(doc, 'td', { 'data-label': 'Driver' }, [
        h(doc, 'span', { 'class': 'driver-name', text: rec.name })
      ]);
      if (rec.is_diagnostic) {
        nameCell.appendChild(h(doc, 'span', { 'class': 'diagnostic-tag', text: 'diagnostic output, not a driver' }));
      }
      /* W3 inline first-use definition — apposition composed from the jg.* record. */
      var jgId = DRIVER_FIRST_USE[rec.claim_id];
      var jgRec = jgId ? by[jgId] : null;
      if (jgRec && jgRec.definition) {
        nameCell.appendChild(h(doc, 'span', { 'class': 'driver-def', text: jgRec.name + ': ' + jgRec.definition }));
      }
      tr.appendChild(nameCell);

      tr.appendChild(h(doc, 'td', { 'data-label': 'Direction' }, [
        h(doc, 'span', { 'class': 'direction direction--' + String(rec.direction || '').toLowerCase() }, [
          h(doc, 'span', { 'class': 'direction__arrow', 'aria-hidden': 'true', text: rec.arrow || '' }),
          h(doc, 'span', { 'class': 'direction__word', text: rec.direction || '' })
        ])
      ]));

      var mag = h(doc, 'td', { 'class': 'num', 'data-label': 'Rough magnitude' });
      var magVal = resolveValue(rec, by);
      if (magVal !== null) {
        var sign = rec.sign === '+' ? '+' : rec.sign === '-' ? '−' : '';
        mag.appendChild(h(doc, 'span', { 'class': 'num', text: sign + magVal + (rec.unit || '') }));
      }
      if (rec.magnitude_note) {
        mag.appendChild(h(doc, 'span', { 'class': 'magnitude-note', text: rec.magnitude_note }));
      }
      tr.appendChild(mag);

      tr.appendChild(h(doc, 'td', { 'data-label': 'Confidence' }, [confidencePill(doc, rec.confidence)]));
      tr.appendChild(h(doc, 'td', { 'data-label': 'Cite' }, [citeAffordance(doc, rec, by)]));
      tbody.appendChild(tr);
    }
  }

  /* ---- S4 jargon popovers ----------------------------------------------- */
  /* The full glossary lists EVERY jargon term — including the inline first-use
     terms (expected loss / attachment / basis risk). Those first-use terms
     ALREADY own authored ids in the markup (dfn-jg.* / pop-jg-*); the glossary
     MUST NOT reuse them or the rendered DOM gets duplicate ids + ambiguous
     popovertargets (Codex HIGH-2). Namespace every generated id with gloss-
     so it cannot collide with an inline first-use id. */
  function buildJargon(doc, host, records) {
    clear(host);
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      if (rec.kind !== 'jargon') continue;
      var slug = rec.claim_id.replace(/\./g, '-');
      var pid = 'gloss-pop-' + slug;
      var did = 'gloss-dfn-' + slug;

      var term = h(doc, 'span', { 'class': 'jargon' }, [
        h(doc, 'dfn', { id: did, text: rec.name })
      ]);
      var btn = h(doc, 'button', { 'class': 'jargon-trigger', type: 'button', popovertarget: pid, 'aria-label': 'Define ' + rec.name });
      btn.appendChild(infoGlyph(doc, 'jargon-trigger__glyph'));
      term.appendChild(btn);

      term.appendChild(h(doc, 'div', { id: pid, popover: 'auto', 'class': 'jargon-popover', 'data-jargon': rec.claim_id }, [
        h(doc, 'p', { 'class': 'jargon-popover__term', text: rec.name }),
        h(doc, 'p', { 'class': 'jargon-popover__def', text: rec.definition || '' })
      ]));
      term.appendChild(h(doc, 'span', { 'class': 'jargon-fallback', 'data-jargon-fallback': rec.claim_id, text: rec.name + ': ' + (rec.definition || '') }));
      host.appendChild(term);
    }
  }

  /* Fill any inline [data-jargon] popover slots + [data-jargon-fallback] spans
     already authored in the markup (S4 first-use terms in the prose). The
     definition TEXT is composed here from the record (Codex HIGH-9); markup
     carried only the empty slot. Idempotent (textContent overwrite). */
  function fillJargonSlots(doc, by) {
    var scope = doc.querySelectorAll ? doc : doc.getElementById('explainer');
    if (!scope || !scope.querySelectorAll) return;
    var pops = scope.querySelectorAll('[data-jargon]');
    for (var i = 0; i < pops.length; i++) {
      var pop = pops[i];
      var id = pop.getAttribute('data-jargon');
      var rec = by[id];
      if (!rec || rec.kind !== 'jargon') continue;
      /* Only fill EMPTY authored slots (the glossary host builds its own). */
      if (pop.childNodes && pop.childNodes.length) continue;
      clear(pop);
      pop.appendChild(h(doc, 'p', { 'class': 'jargon-popover__term', text: rec.name }));
      pop.appendChild(h(doc, 'p', { 'class': 'jargon-popover__def', text: rec.definition || '' }));
    }
    var fbs = scope.querySelectorAll('[data-jargon-fallback]');
    for (var j = 0; j < fbs.length; j++) {
      var fb = fbs[j];
      var fid = fb.getAttribute('data-jargon-fallback');
      var frec = by[fid];
      if (frec) fb.textContent = frec.name + ': ' + (frec.definition || '');
    }
  }

  /* ---- S7 guardrail callout (Codex HIGH-1: composed, not hand-typed) ---- */
  /* Label + body text + cite all come from the st.guardrail record; the body
     carries a sourced claim, so it gets the same cite affordance the figures
     and driver rows use. */
  function buildGuardrail(doc, host, by) {
    var aside = slot(host, 'guardrail');
    var rec = by['st.guardrail'];
    if (!aside || !rec) return;
    var label = slot(aside, 'guardrail-label');
    var body = slot(aside, 'guardrail-body');
    if (label) label.textContent = rec.name;
    if (body) {
      clear(body);
      body.appendChild(h(doc, 'span', { text: composeTemplate(rec.basis_note, by) }));
      /* The body IS the basis note — suppress the cite panel's duplicate Basis row. */
      body.appendChild(citeAffordance(doc, rec, by, { suppressBasis: true }));
    }
  }

  function buildVocabLegend(doc, host, by) {
    clear(host);
    var vocab = [by['st.vocab_confirmed'], by['st.vocab_tentative'], by['st.vocab_contested']];
    for (var i = 0; i < vocab.length; i++) {
      var v = vocab[i];
      if (!v) continue;
      host.appendChild(h(doc, 'li', null, [confidencePill(doc, v.name), h(doc, 'span', { text: v.definition || '' })]));
    }
  }

  /* ========================================================================
   * LENS B + #chile — small cite variant + figure builders (Plan 02)
   * ====================================================================== */

  /* A small cite affordance reusing the SAME .cite* vocabulary as Lens A, but
     for records that carry source_line/basis_note WITHOUT the EC-ID/catalog
     fields (the #chile + #lensb records, L4). It optionally renders one or more
     real <a href> LINK rows (C10 — human link text, never a bare URL) so the
     Lens-B two-layer provenance can point at the WB case-study PDF. No
     Catalog-status row (those records have no replacement_status). */
  function smallCite(doc, opts) {
    /* opts: { name, rows: [{dt, dd}], links: [{href, text}] } */
    var anchorName = '--cite-' + (CITE_UID++);
    var det = h(doc, 'details', { 'class': 'cite' });
    if (opts.claimId) det.setAttribute('data-claim', opts.claimId);
    var sum = doc.createElement('summary');
    sum.setAttribute('class', 'cite__btn');
    sum.setAttribute('style', 'anchor-name:' + anchorName);
    sum.setAttribute('aria-label', 'Evidence details for ' + (opts.name || 'this figure'));
    sum.appendChild(infoGlyph(doc, 'cite__glyph'));
    /* Visible (visually-hidden) summary text so the disclosure trigger carries a
       real accessible name beyond the decorative glyph (the Lens-B a11y gate
       asserts non-empty summary text). .visually-hidden keeps it off-screen but
       in the accessibility tree + textContent. */
    sum.appendChild(h(doc, 'span', { 'class': 'visually-hidden', text: 'Source' }));
    det.appendChild(sum);

    var panel = h(doc, 'dl', { 'class': 'cite__panel', style: 'position-anchor:' + anchorName });
    var rows = opts.rows || [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dd == null || rows[i].dd === '') continue;
      panel.appendChild(h(doc, 'div', null, [
        h(doc, 'dt', { text: rows[i].dt }),
        h(doc, 'dd', { 'class': rows[i].cls || null, text: rows[i].dd })
      ]));
    }
    var links = opts.links || [];
    for (var j = 0; j < links.length; j++) {
      if (!links[j].href) continue;
      /* F1 (Codex HIGH — security, defense-in-depth): the href comes from the
         island-controlled rec.source. Validate it before writing an <a href> —
         a javascript:/data: URL would be an executable link. Accept ONLY an
         https: scheme whose hostname ends in worldbank.org; anything else
         renders as INERT text (no <a href>), never a live link. */
      var label = links[j].text || 'Source document';
      var safeHref = null;
      try {
        var u = new URL(links[j].href);
        if (u.protocol === 'https:' &&
            /(^|\.)worldbank\.org$/i.test(u.hostname)) {
          safeHref = links[j].href;
        }
      } catch (urlErr) { safeHref = null; }
      var linkNode;
      if (safeHref) {
        linkNode = h(doc, 'a', {
          'class': 'cite-link', href: safeHref, text: label,
          rel: 'noopener noreferrer', target: '_blank'
        });
      } else {
        /* Inert fallback: the case-study text, no clickable href. */
        linkNode = h(doc, 'span', { 'class': 'cite-link cite-link--inert', text: label });
      }
      panel.appendChild(h(doc, 'div', null, [
        h(doc, 'dt', { text: links[j].dt || 'Source document' }),
        h(doc, 'dd', null, [linkNode])
      ]));
    }
    det.appendChild(panel);
    return det;
  }

  /* Format a #chile record's display string via the fmtNumber % PATH (NOT
     composeTemplate — composeTemplate strips '%'). EL is shown with two
     decimals from its value ("1.00%"), formatted from the value (never a typed
     literal); the others come from fmtNumber directly ("4.75%" / "100%"). */
  function fmtChile(rec, decimals) {
    if (!rec || typeof rec.value !== 'number') return '';
    var sign = rec.sign === '+' ? '+' : rec.sign === '-' ? '−' : '';
    var unit = rec.unit || '';
    var v = (typeof decimals === 'number') ? rec.value.toFixed(decimals) : String(rec.value);
    return sign + v + unit;
  }

  /* Compose the Lens-A Chile worked-example figure from the #chile island. Each
     figure renders its number (% preserved) + a ⓘ cite from the record's
     source_line + basis_note (B1-FINAL / SC2). Idempotent (textContent + clear). */
  function buildChileFigure(doc, host, chileBy) {
    var map = [
      { id: 'chile.el', valSlot: 'chile-el', citeSlot: 'chile-el-cite', decimals: 2 },
      { id: 'chile.risk_margin', valSlot: 'chile-risk-margin', citeSlot: 'chile-risk-margin-cite', decimals: null },
      { id: 'chile.issue_price', valSlot: 'chile-issue-price', citeSlot: 'chile-issue-price-cite', decimals: null }
    ];
    for (var i = 0; i < map.length; i++) {
      var m = map[i];
      var rec = chileBy[m.id];
      var valNode = slot(host, m.valSlot);
      var citeNode = slot(host, m.citeSlot);
      if (valNode) valNode.textContent = rec ? fmtChile(rec, m.decimals) : '';
      if (citeNode) {
        clear(citeNode);
        if (rec) {
          citeNode.appendChild(smallCite(doc, {
            claimId: rec.claim_id,
            name: rec.claim_id,
            rows: [
              { dt: 'Source line', dd: rec.source_line },
              { dt: 'Basis', dd: rec.basis_note }
            ]
          }));
        }
      }
    }
  }

  /* ---- LENS B fitted-vs-actual figure (the honesty contract) ------------ */
  /* Modeled on buildWaterfall: idempotent clear-then-rebuild; neutral/caution
     bar fill ONLY (never the gain/loss viz or positive/negative tokens, C12);
     a missing record draws a labeled state-block, never a NaN bar. */
  function buildFittedActual(doc, host, by, label) {
    var sv = slot(host, 'lensb-svg');
    var legend = slot(host, 'lensb-legend');
    var readout = slot(host, 'lensb-readout');
    var negation = slot(host, 'lensb-negation');
    var multiple = slot(host, 'lensb-multiple');
    var citeMount = slot(host, 'lensb-cite');
    var title = slot(host, 'lensb-title');
    var desc = slot(host, 'lensb-desc');

    /* The negating sentence is ALWAYS rendered (data-independent, M4). */
    if (negation) {
      negation.textContent = 'This is a descriptive gap on a tiny, sign-only model, not a mispricing or buy/sell signal.';
    }

    function clearBars() {
      if (!sv) return;
      var kids = sv.childNodes ? Array.prototype.slice.call(sv.childNodes) : [];
      for (var ki = 0; ki < kids.length; ki++) {
        var nm = kids[ki].getAttribute && kids[ki].getAttribute('class');
        if (kids[ki].tagName === 'rect' || nm === 'lensb-bar' || nm === 'lensb-nodata') {
          sv.removeChild(kids[ki]);
        }
      }
    }
    clearBars();

    var rec = by ? by[label] : null;

    /* Missing record → labeled no-data state, NOT a NaN bar (mirror the
       waterfall null-leg branch; T-11-06). */
    if (!rec || typeof rec.model_spread_bp !== 'number' || typeof rec.risk_margin_bp !== 'number') {
      if (title) title.textContent = 'Fitted vs actual spread: no bond data.';
      if (desc) desc.textContent = 'No bond is selected, or the selected bond is missing from the evidence island.';
      if (sv) {
        if (sv) sv.setAttribute('viewBox', '0 0 400 160');
        var msg = svg(doc, 'text', {
          'class': 'lensb-nodata', x: '200', y: '84',
          'text-anchor': 'middle', fill: 'var(--color-text-muted)'
        });
        msg.textContent = 'No bond selected.';
        sv.appendChild(msg);
      }
      clear(legend);
      if (readout) readout.textContent = 'Pick a World Bank bond above to see the model’s fitted spread next to the bond’s actual spread.';
      if (multiple) multiple.textContent = '';
      if (citeMount) clear(citeMount);
      return;
    }

    var fitted = rec.model_spread_bp;   // the model's fitted spread
    var actual = rec.risk_margin_bp;    // the bond's actual spread
    var gap = rec.ols_residual_bp;      // descriptive residual (actual − fitted)

    if (title) title.textContent = 'Fitted vs actual spread for ' + rec.label + ': the model’s fitted spread next to the bond’s actual spread.';
    if (desc) desc.textContent = 'Two neutral bars: the model’s fitted spread and the bond’s actual spread, in basis points. The descriptive gap between them is read out below.';

    /* Scalable viewBox SVG (coords token-exempt). Two bars, neutral/caution
       fill ONLY. Width scales to the larger of the two so both fit. Compact
       viewBox with the bars near the top (operator Gate-4: the old 240-tall box
       left dead space above the bars). */
    if (sv) sv.setAttribute('viewBox', '0 0 400 160');
    var maxBp = Math.max(fitted, actual, 1);
    var UPW = 320 / maxBp;       // units per bp across the drawable width
    var x0 = 60, bh = 44, y1 = 24, y2 = 88;

    function bar(y, widthBp, fill) {
      if (!sv) return;
      var w = Math.max(widthBp * UPW, 0);
      sv.appendChild(svg(doc, 'rect', {
        'class': 'lensb-bar', x: x0, y: y, width: w, height: bh, rx: 3, fill: fill
      }));
    }
    /* Fitted = neutral ink (axis); Actual = caution amber. Neither is
       gain-green/loss-red (C12). */
    bar(y1, fitted, 'var(--viz-axis)');
    bar(y2, actual, 'var(--color-caution)');

    /* Legend — labels OUTSIDE the role="img" svg, mono tabular num. */
    clear(legend);
    var legendRows = [
      { name: 'Fitted spread (the model’s line)', bp: fitted, sw: 'lensb-swatch--fitted' },
      { name: 'Actual spread (this bond)', bp: actual, sw: 'lensb-swatch--actual' }
    ];
    for (var i = 0; i < legendRows.length; i++) {
      legend.appendChild(h(doc, 'li', { 'class': 'lensb-legend__row' }, [
        h(doc, 'span', { 'class': 'lensb-swatch ' + legendRows[i].sw, 'aria-hidden': 'true' }),
        h(doc, 'span', { 'class': 'lensb-legend__name', text: legendRows[i].name }),
        h(doc, 'span', { 'class': 'num', text: legendRows[i].bp + ' bp' })
      ]));
    }

    /* Descriptive readout (L8): N = Math.abs(gap); word = above if gap>0 else
       below. NEVER a minus paired with "above". F6 (Codex LOW): a zero residual
       must read "on the model's fitted line", never "0 bp below". */
    if (readout) {
      clear(readout);
      if (gap === 0) {
        readout.appendChild(h(doc, 'span', { text: 'The actual spread is on the model’s fitted line.' }));
      } else {
        var n = Math.abs(gap);
        var word = gap > 0 ? 'above' : 'below';
        readout.appendChild(h(doc, 'span', { text: 'The actual spread is ' }));
        // Only the digits are mono/tabular; the unit stays in the body font so the
        // space before "bp" is a normal Geist Sans space, not a wide mono one.
        readout.appendChild(h(doc, 'span', { 'class': 'num', text: String(n) }));
        readout.appendChild(h(doc, 'span', { text: ' bp ' + word + ' the model’s fitted line.' }));
      }
    }

    /* The multiple — e.g. "4.75×" from gross_multiple. */
    if (multiple && typeof rec.gross_multiple === 'number') {
      clear(multiple);
      multiple.appendChild(h(doc, 'span', { text: 'Gross multiple (spread ÷ expected loss): ' }));
      multiple.appendChild(h(doc, 'span', { 'class': 'num', text: rec.gross_multiple + '×' }));
    } else if (multiple) {
      multiple.textContent = '';
    }

    /* Two-layer provenance cite (C3): a WB-PDF link row for ACTUAL spread / EL,
       and a model/spike provenance line for FITTED / residual / multiple. NEVER
       cite the PDF as the source of a model output it does not contain. */
    if (citeMount) {
      clear(citeMount);
      citeMount.appendChild(smallCite(doc, {
        name: rec.label,
        rows: [
          { dt: 'Actual spread / expected loss', dd: 'Risk margin ' + actual + ' bp and expected loss ' + rec.expected_loss_pct + '% are the bond’s own source-stated figures.' },
          { dt: 'Fitted spread / residual / multiple', dd: 'Fitted ' + fitted + ' bp, residual ' + gap + ' bp, and the multiple are outputs of a tiny OLS fit on 11 World Bank bonds (n=11, sign-only), not figures stated in the bond’s document.', cls: 'cite-caveat' }
        ],
        links: [
          { dt: 'Actual spread / EL source', href: rec.source, text: 'World Bank case-study PDF' }
        ]
      }));
    }
  }

  /* ---- LENS B picker: option sync + once-bound live listener ------------ */
  /* Populate / sync the 11 <option>s from the parsed #lensb labels (M3): value
     === label, default selected = "Chile 2023 EQ". If options already exist,
     assert their value list equals the island labels and surface a console.error
     + state-block on drift (cannot silently diverge from the island). */
  function syncOptions(doc, sel, records, win, host) {
    if (!sel) return null;
    var DEFAULT = 'Chile 2023 EQ';
    var labels = [];
    for (var i = 0; i < records.length; i++) {
      if (records[i] && records[i].label != null) labels.push(records[i].label);
    }
    var existing = sel.querySelectorAll ? sel.querySelectorAll('option') : [];
    if (existing && existing.length) {
      /* Assert the authored options match the island labels exactly. */
      var got = [];
      for (var e = 0; e < existing.length; e++) {
        got.push(existing[e].getAttribute('value') || existing[e].textContent);
      }
      var drift = got.length !== labels.length;
      if (!drift) {
        for (var g = 0; g < got.length; g++) { if (got[g] !== labels[g]) { drift = true; break; } }
      }
      if (drift) {
        /* F5 (Codex LOW): on authored-option drift, signal a STATE-BLOCK
           (return null) — the caller renders the Lens-B error/disabled state
           instead of silently defaulting to a normal Chile chart. A broken
           authored <select> must be visible, not hidden. */
        if (win && win.console && win.console.error) {
          win.console.error('lens-b: <option> list drifted from #lensb labels — island=[' +
            labels.join(', ') + '] options=[' + got.join(', ') + ']');
        }
        return null;
      }
      /* F4 (Codex MED): options already exist and match the island labels. Do
         NOT force DEFAULT — a later renderExplainer() (e.g. a breakpoint
         re-render) must keep the bond the user currently has selected, or the
         picker and chart desync. Return the live sel.value when it is one of the
         labels; fall back to DEFAULT only if it somehow is not. */
      var current = (sel.value != null) ? sel.value : null;
      for (var c = 0; c < labels.length; c++) {
        if (labels[c] === current) return current;
      }
      return DEFAULT;
    }
    /* Empty <select> — build the options from the island (preferred). */
    clear(sel);
    for (var k = 0; k < labels.length; k++) {
      var opt = h(doc, 'option', { value: labels[k], text: labels[k] });
      if (labels[k] === DEFAULT) opt.setAttribute('selected', '');
      sel.appendChild(opt);
    }
    if (sel.value !== undefined) { try { sel.value = DEFAULT; } catch (e) {} }
    return DEFAULT;
  }

  /* installPicker: EARLY-RETURN when #bond-picker is absent (npm test's slot-
     less shim — keeps it green, H4). Otherwise bind ONE change listener (guard
     win.__lensbBound) that rebuilds the figure from the CURRENT records map
     (getBy() → win.__lensbBy, never a stale closure, C7/M2). Does NOT move focus;
     the readout wrapper is aria-live. No resize/72rem listener (C13). */
  function installPicker(doc, win, getBy) {
    var sel = doc.getElementById ? doc.getElementById('bond-picker') : null;
    if (!sel) return; // H4 — shim has no picker; Lens-B build skips cleanly
    if (win && win.__lensbBound) return;
    var figure = doc.getElementById ? doc.getElementById('lensb-figure') : null;
    var onChange = function () {
      var by = (typeof getBy === 'function') ? getBy() : null;
      if (figure) buildFittedActual(doc, figure, by, sel.value);
    };
    if (sel.addEventListener) sel.addEventListener('change', onChange);
    if (win) win.__lensbBound = true;
  }

  /* Host-scoped disclosure enhancer (C4 / H4-REFINE): an Escape keydown and an
     outside click/pointerdown close any open <details> in scope. SCOPES from
     host.querySelectorAll and NO-OPS unless target nodes exist AND support
     addEventListener — so npm test's slot-less DOM shim (limited DOM API) never
     throws. Once-bound (guard win.__lensbDisclosureBound), idempotent. */
  function installDisclosureEnhancer(doc, win, host) {
    if (!host || !host.querySelectorAll) return;
    var d = (doc && doc.addEventListener) ? doc : null;
    if (!d) return; // shim document has no addEventListener wiring for these
    if (win && win.__lensbDisclosureBound) return;
    /* Only enhance if there is at least one <details> in the host subtree. */
    var details = host.querySelectorAll('details');
    if (!details || !details.length) return;

    function closeAllOpen(except) {
      var open = host.querySelectorAll('details[open]');
      for (var i = 0; i < open.length; i++) {
        if (except && open[i] === except) continue;
        if (open[i].removeAttribute) open[i].removeAttribute('open');
      }
    }
    d.addEventListener('keydown', function (ev) {
      if (ev && (ev.key === 'Escape' || ev.keyCode === 27)) closeAllOpen(null);
    });
    function onOutside(ev) {
      var t = ev && ev.target;
      var opens = host.querySelectorAll('details[open]');
      for (var i = 0; i < opens.length; i++) {
        var det = opens[i];
        var inside = false;
        var node = t;
        while (node) {
          if (node === det) { inside = true; break; }
          node = node.parentNode;
        }
        if (!inside && det.removeAttribute) det.removeAttribute('open');
      }
    }
    d.addEventListener('click', onOutside);
    d.addEventListener('pointerdown', onOutside);

    /* Edge corrector (operator Gate-4): the cite panel is CSS-anchored just below
       its ⓘ, but a right-edge / low ⓘ would push the fixed panel off-screen. On
       open, if the panel overflows the viewport, nudge it back with inline left/top
       (reset first so the CSS anchor re-applies for non-edge cites). toggle does
       not bubble → capture. */
    var w = win || (typeof window !== 'undefined' ? window : null);
    if (w) {
      d.addEventListener('toggle', function (ev) {
        var det = ev && ev.target;
        if (!det || !det.matches || !det.matches('details.cite[open]')) return;
        var panel = det.querySelector('.cite__panel');
        var btn = det.querySelector('.cite__btn');
        if (!panel || !btn || !panel.getBoundingClientRect) return;
        panel.style.left = panel.style.top = panel.style.right = panel.style.bottom = '';
        /* Codex r3 LOW: clear any prior inline position-area override so the CSS
           anchor re-applies for non-edge cites (re-disabled below only when we fix). */
        panel.style.removeProperty('position-area');
        var p = panel.getBoundingClientRect();
        var b = btn.getBoundingClientRect();
        var vw = w.innerWidth, vh = w.innerHeight, m = 8;
        var left = p.left, top = p.top, fix = false;
        if (p.right > vw - m) { left = Math.max(m, b.right - p.width); fix = true; }
        if (left < m) { left = m; fix = true; }
        if (p.bottom > vh - m) { var above = b.top - 4 - p.height; top = above >= m ? above : Math.max(m, vh - m - p.height); fix = true; }
        if (top < m) { top = m; fix = true; }
        if (fix) {
          /* Codex r3 LOW: JS coords now govern, so disable CSS anchor placement
             (otherwise position-area can keep steering the panel). */
          panel.style.setProperty('position-area', 'none');
          panel.style.left = left + 'px';
          panel.style.top = top + 'px';
          panel.style.right = 'auto';
          panel.style.bottom = 'auto';
        }
      }, true);
    }

    if (win) win.__lensbDisclosureBound = true;
  }

  /* ---- deterministic ?state= triggers (Codex MED-16) -------------------- */
  function readState(win) {
    try {
      var qs = (win.location && win.location.search) || '';
      var m = /[?&]state=(loading|error|empty)\b/.exec(qs);
      return m ? m[1] : 'default';
    } catch (e) { return 'default'; }
  }

  function tableStateBlock(doc, state) {
    if (state === 'empty') {
      return h(doc, 'div', { 'class': 'state-block', role: 'status' }, [
        h(doc, 'p', { 'class': 'state-block__title', text: 'No drivers loaded.' }),
        h(doc, 'p', { text: 'Driver rows are seeded from the research primer; none are present here.' })
      ]);
    }
    if (state === 'error') {
      return h(doc, 'div', { 'class': 'state-block state-block--error', role: 'alert' }, [
        h(doc, 'p', { 'class': 'state-block__title', text: 'Driver data failed to load.' }),
        h(doc, 'p', { text: 'Reload the page; if it persists, the seed file may be missing.' })
      ]);
    }
    if (state === 'loading') {
      var box = h(doc, 'div', { 'class': 'state-block', 'aria-busy': 'true', 'aria-label': 'Loading driver data…' });
      box.appendChild(h(doc, 'p', { 'class': 'state-block__title', text: 'Loading driver data…' }));
      for (var i = 0; i < 5; i++) box.appendChild(h(doc, 'div', { 'class': 'skeleton-row' }));
      return box;
    }
    return null;
  }

  /* ---- the idempotent global render ------------------------------------- */
  function renderExplainer() {
    var doc = (typeof document !== 'undefined') ? document : (this && this.document);
    var win = (typeof window !== 'undefined') ? window : this;
    var host = doc.getElementById('explainer');
    if (!host) return;

    var records;
    try {
      records = readIsland(doc);
    } catch (err) {
      /* Visible parse-error fallback (Codex LOW-12) — never an empty page. */
      clear(host);
      host.appendChild(h(doc, 'div', { 'class': 'parse-error', role: 'alert' }, [
        h(doc, 'p', { 'class': 'parse-error__title', text: 'The explainer could not load its evidence.' }),
        h(doc, 'p', { text: 'The embedded claim data did not parse (' + (err && err.message) + '). The underlying claims and sources are in the page source.' })
      ]));
      if (host.setAttribute) host.setAttribute('aria-busy', 'false');
      return;
    }

    var by = indexById(records);
    var state = readState(win);

    /* S6 — provisional banner. */
    var banner = by['st.provisional_banner'];
    var bannerSlot = slot(host, 'provisional-banner');
    if (banner && bannerSlot) {
      var mark = slot(bannerSlot, 'banner-mark');
      var text = slot(bannerSlot, 'banner-text');
      if (mark) mark.textContent = banner.name;
      if (text) text.textContent = banner.banner;
      show(bannerSlot);
    }

    /* KPI strip — the four headline tiles (cockpit entrance), composed from
       existing records. Above the hero waterfall. */
    buildKpis(doc, host, by);

    /* S2 — waterfall. */
    var wfSection = slot(host, 'waterfall-section');
    if (wfSection) { buildWaterfall(doc, wfSection, by); show(wfSection); }

    /* S3 — driver table OR a deterministic state block. */
    var tbody = slot(host, 'driver-rows');
    var tableWrap = slot(host, 'table-wrap');
    var tableState = slot(host, 'table-state');
    var block = tableStateBlock(doc, state);
    if (block) {
      hide(tableWrap);
      clear(tableState);
      tableState.appendChild(block);
    } else {
      show(tableWrap);
      clear(tableState);
      if (tbody) buildTable(doc, tbody, records, by);
    }

    /* Confidence vocabulary legend (defines the controlled vocab inline). */
    buildVocabLegend(doc, slot(host, 'vocab-legend'), by);

    /* S7 — guardrail callout (label + sourced body + cite, composed). */
    buildGuardrail(doc, host, by);

    /* S4 — inline first-use jargon popovers (authored slots) + full glossary. */
    fillJargonSlots(doc, by);
    buildJargon(doc, slot(host, 'jargon-host'), records);

    /* ---- Lens A: Chile worked-example figure (from #chile island) -------
       Own try/catch — a #chile failure must NOT take down Lens A's core. */
    try {
      var chileHost = slot(host, 'chile-figure');
      if (chileHost) {
        var chileRecs = readIsland(doc, 'chile');
        var chileBy = indexById(chileRecs);
        buildChileFigure(doc, chileHost, chileBy);
      }
    } catch (chileErr) {
      var cf = slot(host, 'chile-figure');
      if (cf && win && win.console && win.console.error) {
        win.console.error('chile-figure: ' + (chileErr && chileErr.message));
      }
    }

    /* ---- Lens B: its OWN try/catch (C6) — a #lensb failure renders only the
       Lens-B error block + disabled <select> and leaves Lens A intact. ----- */
    try {
      var lensFigure = doc.getElementById ? doc.getElementById('lensb-figure') : null;
      var picker = doc.getElementById ? doc.getElementById('bond-picker') : null;
      if (lensFigure || picker) {
        var lensRecs = readIsland(doc, 'lensb');
        var lensBy = indexBy(lensRecs, 'label');
        /* PIN the current map every render so the listener never reads a stale
           closure (M2/C7). */
        if (win) win.__lensbBy = lensBy;
        var selected = syncOptions(doc, picker, lensRecs, win, host);
        if (selected === null) {
          /* F5 (Codex LOW): syncOptions signalled authored-option drift. Render
             the Lens-B error/disabled state — a disabled <select> + the
             .state-block--error mount — instead of defaulting to a normal Chile
             chart. A broken authored picker must be visible, not hidden. */
          if (picker && picker.setAttribute) picker.setAttribute('disabled', '');
          if (lensFigure) {
            /* Codex r2 MED: blank the chart slots so a chart drawn by a PRIOR
               render does not linger under the error (idempotent drift state). */
            var driftSlots = ['lensb-svg', 'lensb-legend', 'lensb-readout', 'lensb-multiple', 'lensb-cite'];
            for (var ds = 0; ds < driftSlots.length; ds++) {
              var dsm = slot(lensFigure, driftSlots[ds]);
              if (dsm) clear(dsm);
            }
            var driftMount = slot(lensFigure, 'lensb-state');
            if (driftMount) {
              clear(driftMount);
              driftMount.appendChild(h(doc, 'div', { 'class': 'state-block state-block--error', role: 'alert' }, [
                h(doc, 'p', { 'class': 'state-block__title', text: 'Can’t load the bond data.' }),
                h(doc, 'p', { text: 'The bond list does not match its data source, so no chart is shown (rather than showing the wrong one). Reload the page; if it persists, the data may be missing.' })
              ]));
            }
          }
        } else {
          /* Codex r2 MED: recover from any PRIOR error/disabled state on a valid
             render — clear the state mount and re-enable the picker, so a chart
             never shows alongside a stale error or a stuck-disabled <select>. */
          if (picker && picker.removeAttribute) picker.removeAttribute('disabled');
          if (lensFigure) { var okState = slot(lensFigure, 'lensb-state'); if (okState) clear(okState); }
          if (lensFigure) buildFittedActual(doc, lensFigure, lensBy, selected);
          installPicker(doc, win, function () { return win ? win.__lensbBy : lensBy; });
        }
      }
    } catch (lensErr) {
      var lf = doc.getElementById ? doc.getElementById('lensb-figure') : null;
      var pk = doc.getElementById ? doc.getElementById('bond-picker') : null;
      if (pk && pk.setAttribute) pk.setAttribute('disabled', '');
      if (lf) {
        var stateMount = slot(lf, 'lensb-state');
        if (stateMount) {
          clear(stateMount);
          stateMount.appendChild(h(doc, 'div', { 'class': 'state-block state-block--error', role: 'alert' }, [
            h(doc, 'p', { 'class': 'state-block__title', text: 'Can’t load the bond data.' }),
            h(doc, 'p', { text: 'The factor-model data didn’t load (' + (lensErr && lensErr.message) + '). Reload the page; if it persists, the data may be missing.' })
          ]));
        }
      }
    }

    /* Host-scoped Escape/outside-click disclosure enhancer (C4) — no-op under
       the slot-less shim (no <details>, no doc.addEventListener wiring). */
    installDisclosureEnhancer(doc, win, host);

    if (host.setAttribute) host.setAttribute('aria-busy', 'false');
  }

  /* Re-render the waterfall when the narrow breakpoint is CROSSED (not on every
     resize pixel). matchMedia('change') fires once per crossing; the listener is
     registered exactly once (guard flag) so repeat renderExplainer() calls and
     the defer re-bootstrap never stack duplicates (Codex W2 / idempotency). */
  function installBreakpointListener(win) {
    if (!win || !win.matchMedia || win.__wfBpBound) return;
    var mql;
    try { mql = win.matchMedia('(max-width: 30rem)'); } catch (e) { return; }
    var onChange = function () { if (typeof win.renderExplainer === 'function') win.renderExplainer(); };
    if (mql.addEventListener) mql.addEventListener('change', onChange);
    else if (mql.addListener) mql.addListener(onChange); // older API fallback
    win.__wfBpBound = true;
  }

  /* Expose the single entry point and bootstrap once (classic defer). */
  if (typeof window !== 'undefined') {
    window.renderExplainer = renderExplainer;
    installBreakpointListener(window);
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { window.renderExplainer(); });
      } else {
        window.renderExplainer();
      }
    }
  }
})();
