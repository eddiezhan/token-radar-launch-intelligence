// Launch Lens dashboard. All values come from window.RADAR, written by main.ts
// from the frozen snapshot. No fetch, no external host, fully deterministic.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var root = document.getElementById('main');
  if (!DATA) { root.textContent = 'Radar data is missing. Run main.ts to write data.js beside dashboard/.'; return; }

  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  var compact = new Intl.NumberFormat('en-US', { notation: 'compact', compactDisplay: 'short', maximumFractionDigits: 2 });
  var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
  var chains = (DATA.chain_summary || []).map(function (c) { return c.chain; });
  var maxValue = Math.max.apply(null, DATA.rows.map(function (r) { return r.implied_value_usd; }));
  var state = { tab: 'board', q: '', category: 'all', chain: 'all', segment: 'all', conviction: false, sort: 'implied_value_usd', dir: -1, selected: null };
  var dialog = null;

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (key) {
      var v = attrs[key];
      if (v === null || v === undefined || v === false) return;
      if (key === 'class') node.className = v;
      else if (key === 'text') node.textContent = v;
      else if (key === 'style') node.setAttribute('style', v);
      else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2), v);
      else if (key === 'value') node.value = v;
      else node.setAttribute(key, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c !== null && c !== undefined && c !== false) node.appendChild(c); });
      else if (typeof child === 'string' || typeof child === 'number') node.appendChild(document.createTextNode(String(child)));
      else node.appendChild(child);
    }
    return node;
  }
  function fmtMoney(v) { if (v === null || v === undefined || !isFinite(v)) return 'n/a'; return Math.abs(v) >= 1e6 ? '$' + compact.format(v) : money.format(v); }
  function fmtFull(v) { return v === null || v === undefined || !isFinite(v) ? 'n/a' : money.format(v); }
  function fmtPct(v) { return v === null || v === undefined || !isFinite(v) ? 'n/a' : (v > 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function fmtAge(d) { if (d === null || d === undefined) return 'unknown'; if (d < 60) return Math.round(d) + 'd'; if (d < 730) return (d / 30.44).toFixed(1) + 'mo'; return (d / 365.25).toFixed(1) + 'y'; }
  function title(t) { return String(t || 'Other').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function shortChain(r) { if (!r.chains || !r.chains.length) return 'unnamed chain'; return r.chains.length === 1 ? r.chains[0] : r.chains[0] + ' +' + (r.chains.length - 1); }

  function readHash() {
    var p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    state.tab = p.get('tab') === 'live' ? 'live' : 'board';
    state.q = p.get('q') || '';
    state.category = p.get('category') || 'all';
    state.chain = p.get('chain') || 'all';
    state.segment = ['watchlist', 'early'].indexOf(p.get('segment')) >= 0 ? p.get('segment') : 'all';
    state.conviction = p.get('conviction') === '1';
    var sort = p.get('sort');
    state.sort = ['signal_score', 'tvl_usd', 'change_7d', 'age_days', 'name', 'implied_value_usd', 'confidence'].indexOf(sort) >= 0 ? sort : 'implied_value_usd';
    state.dir = Number(p.get('dir')) === 1 ? 1 : -1;
    state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.tab !== 'board') p.set('tab', state.tab);
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.segment !== 'all') p.set('segment', state.segment);
    if (state.conviction) p.set('conviction', '1');
    if (state.sort !== 'implied_value_usd') p.set('sort', state.sort);
    if (state.dir !== -1) p.set('dir', String(state.dir));
    if (state.selected) p.set('p', state.selected);
    var next = p.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }
  function refresh(after) { writeHash(); render(); window.requestAnimationFrame(function () { if (after) after(); }); }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.segment !== 'all' && r.radar_segment !== state.segment) return false;
      if (state.conviction && r.signal_score < 52) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sortRows(rows) {
    return rows.slice().sort(function (a, b) {
      var l, r;
      if (state.sort === 'name') { l = a.name.toLowerCase(); r = b.name.toLowerCase(); }
      else if (state.sort === 'age_days') { l = a.age_days === null ? Infinity : a.age_days; r = b.age_days === null ? Infinity : b.age_days; }
      else if (state.sort === 'change_7d') { l = a.change_7d === null ? -Infinity : a.change_7d; r = b.change_7d === null ? -Infinity : b.change_7d; }
      else { l = a[state.sort]; r = b[state.sort]; }
      if (l < r) return -state.dir;
      if (l > r) return state.dir;
      return a.rank - b.rank;
    });
  }

  function topbar() {
    return el('header', { class: 'topbar' },
      el('div', { class: 'brand' }, el('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
        el('div', { class: 'brand-name' }, 'LAUNCH ', el('span', null, 'LENS'))),
      el('div', { class: 'top-meta' },
        el('span', null, el('i', { class: 'live-dot' }), ' SNAPSHOT ' + DATA.as_of),
        el('span', { class: 'top-rule', 'aria-hidden': 'true' }),
        el('span', null, 'COMP-ANCHORED MODEL ' + DATA.model_version.toUpperCase()),
        el('span', { class: 'top-rule', 'aria-hidden': 'true' }),
        el('span', null, 'OFFLINE / DETERMINISTIC')));
  }

  function esc(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function scatter() {
    var W = 520, H = 300, padL = 44, padR = 14, padT = 16, padB = 34;
    var xs = DATA.rows.map(function (r) { return Math.log10(Math.max(r.tvl_usd, 1e6)); });
    var xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
    function X(v) { return padL + (Math.log10(Math.max(v, 1e6)) - xMin) / (xMax - xMin || 1) * (W - padL - padR); }
    function Y(change) { var c = Math.max(-30, Math.min(30, change || 0)); return padT + (30 - c) / 60 * (H - padT - padB); }
    var out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" class="scatter" role="img" aria-label="Scatter of TVL against seven-day change, bubble size is implied value">'];
    [-30, -15, 0, 15, 30].forEach(function (g) {
      out.push('<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + Y(g) + '" y2="' + Y(g) + '" class="' + (g === 0 ? 'grid-zero' : 'grid') + '"/>');
      out.push('<text x="' + (padL - 6) + '" y="' + (Y(g) + 3) + '" class="axis" text-anchor="end">' + (g > 0 ? '+' : '') + g + '%</text>');
    });
    [7, 8, 9].forEach(function (e) {
      var v = Math.pow(10, e);
      if (v < Math.pow(10, xMin) || v > Math.pow(10, xMax)) return;
      out.push('<text x="' + X(v).toFixed(1) + '" y="' + (H - 12) + '" class="axis" text-anchor="middle">' + fmtMoney(v) + ' TVL</text>');
    });
    DATA.rows.slice().reverse().forEach(function (r) {
      var rad = 2.5 + 9 * Math.sqrt(r.implied_value_usd / maxValue);
      out.push('<circle cx="' + X(r.tvl_usd).toFixed(1) + '" cy="' + Y(r.change_7d).toFixed(1) + '" r="' + rad.toFixed(1) +
        '" class="dot ' + r.conviction.toLowerCase() + '" data-slug="' + esc(r.slug) + '"><title>#' + r.rank + ' ' + esc(r.name) +
        ' — ' + fmtMoney(r.implied_value_usd) + ' implied, signal ' + r.signal_score + '</title></circle>');
    });
    DATA.rows.slice(0, 3).forEach(function (r) {
      var lx = X(r.tvl_usd), flip = lx > W - 150;
      out.push('<text x="' + (flip ? lx - 12 : lx + 10).toFixed(1) + '" y="' + (Y(r.change_7d) - 8).toFixed(1) +
        '" class="dot-label"' + (flip ? ' text-anchor="end"' : '') + '>#' + r.rank + ' ' + esc(r.name) + '</text>');
    });
    out.push('</svg>');
    var wrap = el('div', { class: 'scatter-wrap' });
    wrap.innerHTML = out.join('');
    wrap.querySelectorAll('circle.dot').forEach(function (c) {
      c.addEventListener('click', function () { openDetail(c.getAttribute('data-slug')); });
    });
    return wrap;
  }

  function podium() {
    return el('div', { class: 'podium' }, DATA.rows.slice(0, 3).map(function (r) {
      return el('button', { class: 'podium-card rank-' + r.rank, type: 'button', onclick: function () { openDetail(r.slug); } },
        el('span', { class: 'podium-rank' }, '#' + r.rank),
        el('b', null, r.name),
        el('span', { class: 'podium-meta' }, title(r.category) + ' · ' + shortChain(r)),
        el('strong', null, fmtMoney(r.implied_value_usd)),
        el('small', null, fmtMoney(r.value_low_usd) + ' – ' + fmtMoney(r.value_high_usd) + ' band · ' + r.confidence + '% confidence'));
    }));
  }

  function hero() {
    return el('section', { class: 'hero' },
      el('div', { class: 'hero-copy-wrap' },
        el('span', { class: 'eyebrow' }, 'Pre-token launch intelligence'),
        el('h1', null, 'Priced like the ', el('em', null, 'comps'), ', not like a guess.'),
        el('p', { class: 'hero-copy' },
          'Every protocol that records no token is valued against live peers in its own category: their median market-cap-to-TVL ratio, shrunk toward the global ',
          el('b', null, (DATA.global_comp_multiple || 0).toFixed(2) + 'x'),
          ', then adjusted for growth, maturity and chain breadth. Each row carries a confidence score, a value band and a phased farm plan.'),
        el('div', { class: 'hero-proof' },
          el('span', { class: 'proof-pill' }, el('strong', null, DATA.watchlist_size + '/' + DATA.watchlist_size), ' watchlist covered'),
          el('span', { class: 'proof-pill' }, el('strong', null, String(DATA.board_size)), ' ranked candidates'),
          el('span', { class: 'proof-pill' }, el('strong', null, fmtMoney(DATA.total_implied_usd)), ' total implied pool'),
          el('span', { class: 'proof-pill' }, el('strong', null, String(DATA.rows.filter(function (r) { return r.signal_score >= 52; }).length)), ' strong+ signals')),
        podium()),
      el('aside', { class: 'map-card', 'aria-label': 'Signal map' },
        el('div', { class: 'map-head' }, el('span', null, 'SIGNAL MAP — TVL × 7-DAY MOMENTUM'), el('span', { class: 'hot' }, '● BUBBLE = IMPLIED VALUE')),
        scatter(),
        el('div', { class: 'map-legend' },
          el('span', null, el('i', { class: 'lg prime' }), 'Prime'), el('span', null, el('i', { class: 'lg strong' }), 'Strong'),
          el('span', null, el('i', { class: 'lg watch' }), 'Watch'), el('span', null, el('i', { class: 'lg early' }), 'Early'),
          el('span', { class: 'map-hint' }, 'click a bubble for its dossier'))));
  }

  function categoryBars() {
    var top = (DATA.category_summary || []).slice(0, 8);
    var max = top.length ? top[0].total_implied_usd : 1;
    return el('section', { class: 'cat-panel', 'aria-label': 'Implied value by category' },
      el('div', { class: 'cat-head' }, el('span', { class: 'section-kicker' }, 'Where the pool sits'),
        el('span', { class: 'cat-note' }, 'click a category to filter the board')),
      el('div', { class: 'cat-bars' }, top.map(function (c) {
        return el('button', { class: 'cat-bar' + (state.category === c.category ? ' active' : ''), type: 'button',
          onclick: function () { state.category = state.category === c.category ? 'all' : c.category; state.tab = 'board'; refresh(); } },
          el('span', { class: 'cat-name' }, title(c.category)),
          el('span', { class: 'cat-track' }, el('i', { style: 'width:' + Math.max(2, c.total_implied_usd / max * 100) + '%' })),
          el('span', { class: 'cat-val' }, fmtMoney(c.total_implied_usd)),
          el('span', { class: 'cat-count' }, c.count + ' rows'));
      })));
  }

  function tabRow() {
    return el('div', { class: 'tabs-row', role: 'group', 'aria-label': 'Radar views' },
      el('button', { type: 'button', 'aria-pressed': state.tab === 'board' ? 'true' : 'false', text: 'Launch board · ' + DATA.rows.length,
        onclick: function () { state.tab = 'board'; state.selected = null; refresh(); } }),
      el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Already trading · ' + DATA.live.length,
        onclick: function () { state.tab = 'live'; state.selected = null; refresh(); } }));
  }

  function selectControl(id, label, values, current, onchange) {
    var select = el('select', { id: id, 'aria-label': label },
      values.map(function (pair) { return el('option', { value: pair[0], selected: pair[0] === current }, pair[1]); }));
    select.addEventListener('change', function () { onchange(select.value); refresh(); });
    return el('div', { class: 'select-wrap' }, select);
  }

  function controls() {
    var search = el('input', { id: 'search', type: 'search', placeholder: 'Search protocol, category or chain', value: state.q, 'aria-label': 'Search protocols', autocomplete: 'off' });
    search.addEventListener('input', function () {
      state.q = search.value;
      refresh(function () { var n = document.getElementById('search'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
    });
    var segmentButtons = [['all', 'All'], ['watchlist', 'Watchlist'], ['early', 'Early']].map(function (pair) {
      return el('button', { type: 'button', 'aria-pressed': state.segment === pair[0] ? 'true' : 'false', text: pair[1],
        onclick: function () { state.segment = pair[0]; refresh(); } });
    });
    return el('div', { class: 'toolbar' },
      el('div', { class: 'search-wrap' }, el('span', { class: 'search-icon', 'aria-hidden': 'true' }), search,
        state.q ? el('button', { class: 'clear-search', type: 'button', 'aria-label': 'Clear search', text: '×',
          onclick: function () { state.q = ''; refresh(function () { var n = document.getElementById('search'); if (n) n.focus(); }); } }) : null),
      selectControl('category', 'Filter by category', [['all', 'All categories']].concat(categories.map(function (c) { return [c, title(c)]; })), state.category,
        function (v) { state.category = v; }),
      selectControl('chain', 'Filter by chain', [['all', 'All chains']].concat(chains.map(function (c) { return [c, c]; })), state.chain,
        function (v) { state.chain = v; }),
      el('div', { class: 'segmented', role: 'group', 'aria-label': 'Candidate segment' }, segmentButtons),
      el('button', { class: 'conviction-toggle', type: 'button', 'aria-pressed': state.conviction ? 'true' : 'false',
        text: state.conviction ? 'Strong+ only' : 'All conviction levels',
        onclick: function () { state.conviction = !state.conviction; refresh(); } }));
  }

  function sortButton(key, label) {
    var active = state.sort === key;
    return el('button', { type: 'button', onclick: function () {
      if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
      refresh();
    } }, label, active ? el('span', { class: 'sort-arrow', 'aria-hidden': 'true' }, state.dir < 0 ? '↓' : '↑') : null);
  }
  function headerCell(key, label) {
    var sorted = key && state.sort === key;
    return el('th', { scope: 'col', 'aria-sort': sorted ? (state.dir > 0 ? 'ascending' : 'descending') : 'none' }, key ? sortButton(key, label) : label);
  }

  function tableRow(row) {
    var changeClass = row.change_7d === null ? '' : row.change_7d >= 0 ? ' change-pos' : ' change-neg';
    return el('tr', { tabindex: '0', 'data-selected': state.selected === row.slug ? 'true' : 'false', 'aria-label': 'Open details for ' + row.name,
      onclick: function () { openDetail(row.slug); },
      onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(row.slug); } } },
      el('td', { class: 'rank-cell' + (row.rank <= 3 ? ' leader' : ''), text: String(row.rank).padStart(2, '0') }),
      el('td', null,
        el('div', { class: 'protocol-name' }, el('b', { text: row.name }),
          el('span', { class: 'segment-chip' + (row.radar_segment === 'early' ? ' early' : ''), text: row.radar_segment === 'watchlist' ? 'floor' : 'early' })),
        el('div', { class: 'protocol-meta', text: title(row.category) + ' / ' + shortChain(row) + ' / ' + fmtAge(row.age_days) + ' no token' })),
      el('td', { class: 'numeric', text: fmtMoney(row.tvl_usd) }),
      el('td', { class: 'numeric' + changeClass, text: fmtPct(row.change_7d) }),
      el('td', null, el('div', { class: 'value-cell' },
        el('strong', { text: fmtMoney(row.implied_value_usd) }),
        el('small', { text: fmtMoney(row.value_low_usd) + '–' + fmtMoney(row.value_high_usd) }),
        el('span', { class: 'value-bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, row.implied_value_usd / maxValue * 100) + '%' })))),
      el('td', null, el('div', { class: 'conf-cell' },
        el('span', { class: 'numeric', text: row.confidence + '%' }),
        el('span', { class: 'conf-bar', 'aria-hidden': 'true' }, el('i', { class: row.confidence_label.toLowerCase(), style: 'width:' + row.confidence + '%' })),
        el('small', { text: row.confidence_label }))),
      el('td', null, el('div', { class: 'signal' },
        el('span', { class: 'signal-ring', style: '--score:' + row.signal_score, title: 'Signal score ' + row.signal_score + ' of 100' }, el('span', null, String(row.signal_score))),
        el('span', { class: 'signal-label', text: row.conviction }))));
  }

  function emptyState(titleText, copy) {
    return el('div', { class: 'empty' }, el('span', { class: 'empty-mark', text: '0' }), el('h2', null, titleText), el('p', null, copy),
      el('button', { class: 'text-button', type: 'button', text: 'Reset the radar', onclick: resetFilters }));
  }

  function boardTable(rows) {
    if (!rows.length) return emptyState('No signal matches this cut', 'Clear one filter or search another chain, category or protocol.');
    return el('div', { class: 'table-panel' }, el('div', { class: 'table-scroll' },
      el('table', null,
        el('caption', { class: 'sr-only', text: 'Pre-token protocols ranked by comp-anchored implied value. Select a row for rationale, peers and farm plan.' }),
        el('thead', null, el('tr', null,
          headerCell(null, '#'), headerCell('name', 'Protocol'), headerCell('tvl_usd', 'TVL'),
          headerCell('change_7d', '7 day'), headerCell('implied_value_usd', 'Implied value + band'),
          headerCell('confidence', 'Confidence'), headerCell('signal_score', 'Signal'))),
        el('tbody', null, sortRows(rows).map(tableRow)))));
  }

  function liveTable() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.live.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      return !q || [r.name, r.slug, r.category || ''].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    if (!rows.length) return emptyState('No live-token protocol matches', 'Clear the search or filters to see the facts-only token view.');
    return el('div', { class: 'table-panel' }, el('div', { class: 'table-scroll' },
      el('table', null,
        el('caption', { class: 'sr-only', text: 'Protocols whose token already trades; these are the comps, kept out of the pre-token ranking.' }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col' }, 'Status'), el('th', { scope: 'col' }, 'Protocol'), el('th', { scope: 'col' }, 'TVL'),
          el('th', { scope: 'col' }, '7 day'), el('th', { scope: 'col' }, 'Market cap'), el('th', { scope: 'col' }, 'Mcap / TVL'), el('th', { scope: 'col' }, 'Role'))),
        el('tbody', null, rows.map(function (r) {
          return el('tr', { tabindex: '0' },
            el('td', { class: 'rank-cell leader', text: 'LIVE' }),
            el('td', null, el('div', { class: 'protocol-name' }, el('b', { text: r.name })),
              el('div', { class: 'protocol-meta', text: title(r.category) + ' / ' + shortChain(r) })),
            el('td', { class: 'numeric', text: fmtMoney(r.tvl_usd) }),
            el('td', { class: 'numeric ' + (r.change_7d !== null && r.change_7d >= 0 ? 'change-pos' : 'change-neg'), text: fmtPct(r.change_7d) }),
            el('td', { class: 'numeric', text: fmtMoney(r.mcap_usd) }),
            el('td', { class: 'numeric', text: r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a' }),
            el('td', null, el('span', { class: 'signal-label', text: 'Comp anchor' })));
        })))));
  }

  function workspace() {
    var rows = state.tab === 'board' ? visibleRows() : DATA.live;
    return el('section', { class: 'workspace', id: 'radar' },
      el('div', { class: 'section-rule' },
        el('div', null, el('span', { class: 'section-kicker' }, 'Launch board'),
          el('h2', { class: 'section-title' }, state.tab === 'board' ? 'Ranked by what a launch could be worth.' : 'The comps: tokens already live.')),
        el('p', { class: 'section-note' }, state.tab === 'board'
          ? 'Click any row for its rationale, peer comps, valuation waterfall and phased farm plan.'
          : 'These market caps anchor the model. They are facts, never mixed into the pre-token ranking.')),
      tabRow(), controls(),
      el('div', { class: 'result-line' },
        el('span', null, el('strong', null, String(state.tab === 'board' ? rows.length : DATA.live.length)), state.tab === 'board' ? ' candidates in view' : ' live-token protocols'),
        el('span', { class: 'segments' },
          el('span', null, el('i'), DATA.watchlist_size + ' watchlist'),
          el('span', null, el('i', { class: 'early' }), DATA.early_size + ' early radar'),
          el('span', null, el('i', { class: 'prime' }), DATA.rows.filter(function (r) { return r.signal_score >= 52; }).length + ' strong+'))),
      state.tab === 'board' ? boardTable(rows) : liveTable());
  }

  function resetFilters() {
    state.q = ''; state.category = 'all'; state.chain = 'all'; state.segment = 'all';
    state.conviction = false; state.selected = null; state.tab = 'board';
    refresh(function () { var s = document.getElementById('search'); if (s) s.focus(); });
  }

  function methodPanel() {
    var m = DATA.model;
    return el('section', { class: 'method', id: 'method' },
      el('div', null,
        el('span', { class: 'section-kicker' }, 'Open model · ' + DATA.model_version),
        el('h2', null, 'Anchored to live comps, adjusted by five snapshot facts.'),
        el('p', null, 'The category multiple blends a prior table with the median market-cap-to-TVL ratio of live peers in the same category, shrunk toward the global median when peers are few. No protocol name is special-cased, and the estimate is a relative launch pool, not a launch probability.'),
        el('div', { class: 'formula' },
          el('b', null, 'implied'), ' = round( TVL × blend(prior, comp median) × ',
          '(1 + clamp(7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 × ' + m.growth_weight + ') × ',
          '(' + m.maturity_floor + ' + min(age, ' + m.maturity_days + ') / ' + m.maturity_days + ' × ' + m.maturity_range + ') × ',
          '(1 + min(chains - 1, 10) × ' + m.chain_breadth_weight + ') )'),
        el('div', { class: 'source-line' }, 'SOURCE / ' + DATA.source, el('br'),
          'FLOOR / ' + fmtFull(DATA.floor_usd) + ' TVL · SNAPSHOT / ' + DATA.as_of + ' · GLOBAL COMP / ' + (DATA.global_comp_multiple || 0).toFixed(2) + 'x')),
      el('div', null,
        el('span', { class: 'section-kicker' }, 'Confidence and band'),
        el('h2', null, 'Thin data gets a wide band, not false precision.'),
        el('div', { class: 'factor-grid' },
          el('div', { class: 'factor' }, el('b', null, 'COMPS'), el('span', null, 'More live peers in the category, higher confidence and a tighter band.')),
          el('div', { class: 'factor' }, el('b', null, 'GROWTH'), el('span', null, 'Seven-day change is clamped to ' + m.growth_floor + '%…' + m.growth_cap + '% and weighted at 32%.')),
          el('div', { class: 'factor' }, el('b', null, 'MATURITY'), el('span', null, 'Time recorded with no token rises from 0.72x to 1.00x over three years.')),
          el('div', { class: 'factor' }, el('b', null, 'DISTRIBUTION'), el('span', null, 'Each extra recorded chain adds 1.2%, capped after ten extra chains.')))));
  }

  function waterfall(row) {
    var steps = [
      ['TVL', row.tvl_usd, null],
      ['Category blend', row.tvl_usd * row.model.category_multiple, row.model.category_multiple],
      ['Growth', row.tvl_usd * row.model.category_multiple * row.model.growth_multiplier, row.model.growth_multiplier],
      ['Maturity', row.tvl_usd * row.model.category_multiple * row.model.growth_multiplier * row.model.maturity_multiplier, row.model.maturity_multiplier],
      ['Chains', row.implied_value_usd, row.model.chain_multiplier]
    ];
    var max = Math.max.apply(null, steps.map(function (s) { return s[1]; }));
    return el('div', { class: 'waterfall' }, steps.map(function (s, i) {
      return el('div', { class: 'wf-row' + (i === steps.length - 1 ? ' final' : '') },
        el('span', { class: 'wf-label' }, s[0] + (s[2] ? ' ×' + s[2].toFixed(2) : '')),
        el('span', { class: 'wf-track' }, el('i', { style: 'width:' + Math.max(2, s[1] / max * 100) + '%' })),
        el('b', null, fmtMoney(s[1])));
    }));
  }

  function bandBar(row) {
    var lo = row.value_low_usd, hi = row.value_high_usd, mid = row.implied_value_usd;
    var pos = hi > lo ? (mid - lo) / (hi - lo) * 100 : 50;
    return el('div', { class: 'band' },
      el('div', { class: 'band-track' }, el('i', { class: 'band-fill' }), el('i', { class: 'band-dot', style: 'left:' + pos + '%' })),
      el('div', { class: 'band-labels' },
        el('span', null, fmtMoney(lo) + ' low'), el('b', null, fmtMoney(mid) + ' implied'), el('span', null, fmtMoney(hi) + ' high')));
  }

  function peersTable(row) {
    if (!row.peers || !row.peers.length) {
      return el('p', { class: 'why-copy' }, 'No live ' + title(row.category) + ' peer records both market cap and TVL in the snapshot, so the global comp median ' +
        row.model.comp_multiple.toFixed(2) + 'x anchors this row and confidence is capped accordingly.');
    }
    return el('div', { class: 'peer-table' },
      el('div', { class: 'peer-head' }, el('span', null, 'Live peer'), el('span', null, 'Market cap'), el('span', null, 'TVL'), el('span', null, 'Mcap/TVL')),
      row.peers.map(function (p) {
        return el('div', { class: 'peer-row' }, el('b', null, p.name), el('span', null, fmtMoney(p.mcap_usd)),
          el('span', null, fmtMoney(p.tvl_usd)), el('span', { class: 'peer-ratio' }, p.ratio.toFixed(2) + 'x'));
      }),
      el('p', { class: 'why-copy' }, row.model.comp_peers + ' live peers in ' + title(row.category) +
        '; shrunk median ' + row.model.comp_multiple.toFixed(2) + 'x blended with the ' + row.model.prior_multiple.toFixed(2) +
        'x prior gives the ' + row.model.category_multiple.toFixed(2) + 'x category multiple.'));
  }

  function farmTimeline(row) {
    var plan = row.farm_plan || {};
    return el('div', null,
      el('div', { class: 'farm-summary' },
        el('div', null, el('span', null, 'Capital'), el('b', null, '$' + plan.capital_usd)),
        el('div', null, el('span', null, 'Fee budget'), el('b', null, '$' + plan.fee_budget_usd)),
        el('div', null, el('span', null, 'Hold at least'), el('b', null, plan.hold_days + ' days')),
        el('div', null, el('span', null, 'Weekly time'), el('b', null, plan.weekly_minutes + ' min'))),
      el('ol', { class: 'farm-steps' }, row.farm_steps.map(function (step) {
        var match = step.match(/^\[([^\]]+)\]\s*(.*)$/);
        return el('li', { class: 'farm-step' },
          match ? el('span', { class: 'phase-chip' }, match[1]) : null,
          el('p', null, match ? match[2] : step));
      })),
      el('p', { class: 'exit-line' }, el('b', null, 'Exit trigger: '), plan.exit_trigger + '.'));
  }

  function detail(row) {
    var body = el('div', { class: 'detail-shell' },
      el('div', { class: 'detail-top' },
        el('span', null, 'RANK ' + String(row.rank).padStart(2, '0') + ' / ' + DATA.board_size + ' · ' + row.conviction.toUpperCase() + ' SIGNAL'),
        el('button', { class: 'close-detail', type: 'button', 'aria-label': 'Close details', text: '×', onclick: closeDetail })),
      el('section', { class: 'detail-hero' },
        el('div', { class: 'detail-badges' },
          el('span', { class: 'badge ' + row.conviction.toLowerCase() }, row.conviction + ' signal ' + row.signal_score),
          el('span', { class: 'badge ' + (row.radar_segment === 'early' ? 'early' : '') }, row.radar_segment === 'watchlist' ? 'Watchlist floor' : 'Early radar'),
          el('span', { class: 'badge' }, 'No token record'),
          el('span', { class: 'badge conf-' + row.confidence_label.toLowerCase() }, row.confidence + '% confidence')),
        el('h2', { id: 'detail-title' }, row.name),
        el('p', { class: 'detail-sub' }, title(row.category) + ' / ' + (row.chains.join(', ') || 'Unnamed chain') + ' / ' + fmtAge(row.age_days) + ' recorded with no token'),
        el('p', { class: 'rationale' }, row.rationale),
        bandBar(row)),
      el('div', { class: 'detail-body' },
        el('section', { class: 'detail-section' },
          el('div', { class: 'detail-section-head' }, el('h3', null, 'Valuation waterfall'), el('span', null, 'ONE FUNCTION · EVERY ROW')),
          waterfall(row),
          el('p', { class: 'why-copy' }, 'Seven-day TVL change is ' + fmtPct(row.change_7d) + ', clamped so one hot week cannot dominate. ' +
            'The band widens when comps are thin or the listing date is unknown; it is a model range, not a price forecast.')),
        el('section', { class: 'detail-section' },
          el('div', { class: 'detail-section-head' }, el('h3', null, 'Peer comps'), el('span', null, 'LIVE TOKENS ANCHOR THE MULTIPLE')),
          peersTable(row)),
        el('section', { class: 'detail-section' },
          el('div', { class: 'detail-section-head' }, el('h3', null, 'Phased farm plan'), el('span', null, 'COST + TIME IN EACH STEP')),
          farmTimeline(row)),
        el('section', { class: 'detail-section' },
          el('div', { class: 'risk-note' }, el('span', null, '!'),
            el('p', null, '“No token record” is a DefiLlama observation, not proof that no token exists. Verify official documentation before moving funds, and never sign a claim that asks for a fee or recovery phrase.')))));
    dialog.textContent = '';
    dialog.appendChild(body);
    return dialog;
  }

  function ensureDialog() {
    if (!dialog) {
      dialog = el('dialog', { class: 'detail', 'aria-labelledby': 'detail-title',
        onclose: function () { state.selected = null; writeHash(); render(); } });
      document.body.appendChild(dialog);
    }
    return dialog;
  }
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    ensureDialog();
    detail(row);
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }
  function closeDetail() {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else { state.selected = null; dialog.remove(); dialog = null; writeHash(); render(); }
  }

  function footer() {
    return el('footer', { class: 'footer' },
      el('span', null, 'LAUNCH LENS · ' + DATA.model_version),
      el('span', null, 'Snapshot ' + DATA.as_of + ' · ' + DATA.board_size + ' ranked · ' + DATA.live.length + ' live comps shown'),
      el('span', null, 'Estimates only — verify before farming.'));
  }

  function render() {
    root.textContent = '';
    root.appendChild(el('div', { class: 'shell' }, topbar(), hero(), categoryBars(), workspace(), methodPanel(), footer()));
    root.setAttribute('aria-busy', 'false');
    if (state.selected) {
      var row = DATA.rows.filter(function (r) { return r.slug === state.selected; })[0];
      if (row) { ensureDialog(); detail(row); if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal(); else dialog.setAttribute('open', ''); }
    }
  }

  readHash();
  render();
  window.addEventListener('hashchange', function () {
    var prev = state.selected;
    readHash();
    if (state.selected !== prev) { if (dialog && dialog.open) dialog.close(); render(); }
  });
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog && dialog.open) closeDetail(); });
})();
