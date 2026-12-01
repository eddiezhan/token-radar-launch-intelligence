// token-radar-01 dashboard. Every value comes from the local window.RADAR object
// written by main.ts. The page performs no fetch and links to no network host.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var root = document.getElementById('main');
  if (!DATA) {
    root.textContent = 'Radar data is missing. Run main.ts to write data.js beside dashboard/.';
    return;
  }

  var money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });
  var compactMoney = new Intl.NumberFormat('en-US', {
    notation: 'compact',
    compactDisplay: 'short',
    maximumFractionDigits: 2
  });
  var categories = Array.from(new Set(
    DATA.rows.map(function (row) { return row.category || 'Other'; })
      .concat(DATA.live.map(function (row) { return row.category || 'Other'; }))
  )).sort();
  var maxValue = Math.max.apply(null, DATA.rows.map(function (row) { return row.implied_value_usd; }));
  var state = {
    tab: 'board',
    q: '',
    category: 'all',
    segment: 'all',
    conviction: false,
    sort: 'implied_value_usd',
    dir: -1,
    selected: null
  };
  var dialog = null;

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'style') node.setAttribute('style', value);
        else if (key.indexOf('on') === 0) node.addEventListener(key.slice(2), value);
        else if (key === 'value') node.value = value;
        else node.setAttribute(key, value === true ? '' : value);
      });
    }
    for (var index = 2; index < arguments.length; index++) {
      var child = arguments[index];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) {
        child.forEach(function (item) {
          if (item !== null && item !== undefined && item !== false) node.appendChild(item);
        });
      } else if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function fmtMoney(value) {
    if (value === null || value === undefined || !isFinite(value)) return 'n/a';
    if (Math.abs(value) >= 1000000) return '$' + compactMoney.format(value);
    return money.format(value);
  }

  function fmtFullMoney(value) {
    if (value === null || value === undefined || !isFinite(value)) return 'n/a';
    return money.format(value);
  }

  function fmtPct(value) {
    if (value === null || value === undefined || !isFinite(value)) return 'n/a';
    return (value > 0 ? '+' : '') + value.toFixed(2) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return 'n/a';
    if (days < 60) return Math.round(days) + 'd';
    if (days < 730) return (days / 30.44).toFixed(1) + 'mo';
    return (days / 365.25).toFixed(1) + 'y';
  }

  function fmtDate(date) {
    var parts = date.split('-').map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    }).toUpperCase();
  }

  function shortChain(row) {
    if (!row.chains || row.chains.length === 0) return 'unnamed chain';
    if (row.chains.length === 1) return row.chains[0];
    return row.chains[0] + ' +' + (row.chains.length - 1);
  }

  function title(text) {
    return String(text || 'Other').replace(/\b\w/g, function (letter) { return letter.toUpperCase(); });
  }

  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    var tab = params.get('tab');
    var sort = params.get('sort');
    var dir = Number(params.get('dir'));
    state.tab = tab === 'live' ? 'live' : 'board';
    state.q = params.get('q') || '';
    state.category = params.get('category') || 'all';
    state.segment = ['watchlist', 'early'].indexOf(params.get('segment')) >= 0 ? params.get('segment') : 'all';
    state.conviction = params.get('conviction') === '1';
    state.sort = ['signal_score', 'tvl_usd', 'change_7d', 'age_days', 'name', 'implied_value_usd'].indexOf(sort) >= 0
      ? sort
      : 'implied_value_usd';
    state.dir = dir === 1 ? 1 : -1;
    state.selected = params.get('p');
  }

  function writeHash() {
    var params = new URLSearchParams();
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.segment !== 'all') params.set('segment', state.segment);
    if (state.conviction) params.set('conviction', '1');
    if (state.sort !== 'implied_value_usd') params.set('sort', state.sort);
    if (state.dir !== -1) params.set('dir', String(state.dir));
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  function visibleRows() {
    var query = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (row) {
      if (state.category !== 'all' && (row.category || 'Other') !== state.category) return false;
      if (state.segment !== 'all' && row.radar_segment !== state.segment) return false;
      if (state.conviction && row.signal_score < 52) return false;
      if (!query) return true;
      return [row.name, row.slug, row.category || '', (row.chains || []).join(' ')]
        .join(' ').toLowerCase().indexOf(query) >= 0;
    });
  }

  function filteredLive() {
    var query = state.q.trim().toLowerCase();
    return DATA.live.filter(function (row) {
      if (state.category !== 'all' && (row.category || 'Other') !== state.category) return false;
      if (!query) return true;
      return [row.name, row.slug, row.category || '', (row.chains || []).join(' ')]
        .join(' ').toLowerCase().indexOf(query) >= 0;
    });
  }

  function sortRows(rows) {
    return rows.slice().sort(function (a, b) {
      var left;
      var right;
      if (state.sort === 'name') {
        left = a.name.toLowerCase();
        right = b.name.toLowerCase();
      } else if (state.sort === 'age_days') {
        left = a.age_days === null ? Infinity : a.age_days;
        right = b.age_days === null ? Infinity : b.age_days;
      } else if (state.sort === 'change_7d') {
        left = a.change_7d === null ? -Infinity : a.change_7d;
        right = b.change_7d === null ? -Infinity : b.change_7d;
      } else {
        left = a[state.sort];
        right = b[state.sort];
      }
      if (left < right) return -state.dir;
      if (left > right) return state.dir;
      return a.rank - b.rank;
    });
  }

  function refresh(after) {
    writeHash();
    render();
    window.requestAnimationFrame(function () {
      if (after) after();
    });
  }

  function topbar() {
    return el('header', { class: 'topbar' },
      el('div', { class: 'brand' },
        el('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
        el('div', { class: 'brand-name' }, 'TOKEN ', el('span', null, '/ RADAR'))
      ),
      el('div', { class: 'top-meta' },
        el('span', null, el('i', { class: 'live-dot' }), ' SNAPSHOT ' + fmtDate(DATA.as_of)),
        el('span', { class: 'top-rule', 'aria-hidden': 'true' }),
        el('span', null, 'DEFILLAMA PROTOCOL INDEX'),
        el('span', { class: 'top-rule', 'aria-hidden': 'true' }),
        el('span', null, 'DETERMINISTIC / NO NETWORK')
      )
    );
  }

  function scopeDots() {
    var positions = [
      [68, 28], [164, 54], [133, 147], [54, 165], [191, 116],
      [89, 102], [154, 177], [30, 73], [207, 37]
    ];
    return el('div', { class: 'scope-dots', 'aria-hidden': 'true' },
      DATA.rows.slice(0, positions.length).map(function (row, index) {
        var point = positions[index];
        return el('i', {
          class: 'scope-dot' + (index === 0 || row.signal_score >= 78 ? ' prime' : ''),
          style: 'left:' + point[0] + 'px;top:' + point[1] + 'px;opacity:' + (0.55 + row.signal_score / 220)
        });
      })
    );
  }

  function scopeCard() {
    var leader = DATA.rows[0];
    return el('aside', { class: 'scope-card', 'aria-label': 'Top launch signal' },
      el('div', { class: 'scope-head' },
        el('span', null, 'LIVE SIGNAL MAP'),
        el('span', { class: 'hot' }, '● ' + DATA.board_size + ' CANDIDATES')
      ),
      el('div', { class: 'scope-grid', 'aria-hidden': 'true' }),
      el('div', { class: 'scope-axis-x', 'aria-hidden': 'true' }),
      el('div', { class: 'scope-axis-y', 'aria-hidden': 'true' }),
      el('div', { class: 'scope-center', 'aria-hidden': 'true' }),
      scopeDots(),
      el('div', { class: 'lead-scan' },
        el('span', null, 'LEAD'),
        el('b', null, leader.name),
        el('em', null, '#' + leader.rank + ' / ' + fmtMoney(leader.implied_value_usd))
      )
    );
  }

  function hero() {
    return el('section', { class: 'hero' },
      el('div', null,
        el('span', { class: 'eyebrow' }, 'Pre-token launch intelligence'),
        el('h1', null, 'Find the tokens', el('br'), 'still ', el('em', null, 'invisible.')),
        el('p', { class: 'hero-copy' },
          'A transparent radar of protocols whose DefiLlama record has no token. ',
          el('b', null, DATA.watchlist_size + ' floor protocols are covered in full'),
          ', and ' + DATA.early_size + ' data-selected early candidates show what is building below it.'
        ),
        el('div', { class: 'hero-proof' },
          el('span', { class: 'proof-pill' }, el('i'), el('strong', null, '5'), ' snapshot inputs'),
          el('span', { class: 'proof-pill' }, el('i'), el('strong', null, '0'), ' name exceptions'),
          el('span', { class: 'proof-pill' }, el('i'), el('strong', null, '6'), ' farm steps each')
        )
      ),
      scopeCard()
    );
  }

  function metric(label, value, note) {
    return el('div', { class: 'metric' },
      el('span', null, label),
      el('strong', null, value),
      el('small', null, note)
    );
  }

  function metrics() {
    return el('section', { class: 'metrics', 'aria-label': 'Radar summary' },
      metric('Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'the required floor'),
      metric('Ranked launches', String(DATA.board_size), DATA.early_below_floor + ' below the floor'),
      metric('Top implied pool', fmtMoney(DATA.top_implied_usd), 'model estimate, not a promise'),
      metric('Median pool', fmtMoney(DATA.median_implied_usd), 'across all ranked rows'),
      metric('Token view', String(DATA.live_size), 'already trading, kept separate')
    );
  }

  function tabRow() {
    return el('div', { class: 'tabs-row', role: 'group', 'aria-label': 'Radar views' },
      el('button', {
        type: 'button',
        'aria-pressed': state.tab === 'board' ? 'true' : 'false',
        text: 'Launch radar · ' + DATA.rows.length,
        onclick: function () {
          state.tab = 'board';
          state.selected = null;
          refresh();
        }
      }),
      el('button', {
        type: 'button',
        'aria-pressed': state.tab === 'live' ? 'true' : 'false',
        text: 'Already trading · ' + DATA.live.length,
        onclick: function () {
          state.tab = 'live';
          state.selected = null;
          refresh();
        }
      })
    );
  }

  function controls() {
    var search = el('input', {
      id: 'search',
      type: 'search',
      placeholder: 'Search protocol, category or chain',
      value: state.q,
      'aria-label': 'Search protocols',
      autocomplete: 'off'
    });
    search.addEventListener('input', function () {
      state.q = search.value;
      refresh(function () {
        var next = document.getElementById('search');
        if (next) {
          next.focus();
          next.setSelectionRange(next.value.length, next.value.length);
        }
      });
    });
    var select = el('select', {
      id: 'category',
      'aria-label': 'Filter by category'
    },
      el('option', { value: 'all' }, 'All categories'),
      categories.map(function (category) {
        return el('option', {
          value: category,
          selected: category === state.category
        }, title(category));
      })
    );
    select.addEventListener('change', function () {
      state.category = select.value;
      refresh();
    });
    var segmentButtons = [
      ['all', 'All'],
      ['watchlist', 'Watchlist'],
      ['early', 'Early']
    ].map(function (pair) {
      return el('button', {
        type: 'button',
        'aria-pressed': state.segment === pair[0] ? 'true' : 'false',
        text: pair[1],
        onclick: function () {
          state.segment = pair[0];
          refresh();
        }
      });
    });
    var conviction = el('button', {
      class: 'conviction-toggle',
      type: 'button',
      'aria-pressed': state.conviction ? 'true' : 'false',
      text: state.conviction ? 'Strong+ only' : 'All conviction levels',
      onclick: function () {
        state.conviction = !state.conviction;
        refresh();
      }
    });
    return el('div', { class: 'toolbar' },
      el('div', { class: 'search-wrap' },
        el('span', { class: 'search-icon', 'aria-hidden': 'true' }),
        search,
        state.q ? el('button', {
          class: 'clear-search',
          type: 'button',
          'aria-label': 'Clear search',
          text: '×',
          onclick: function () {
            state.q = '';
            refresh(function () {
              var next = document.getElementById('search');
              if (next) next.focus();
            });
          }
        }) : null
      ),
      el('div', { class: 'select-wrap' }, select),
      el('div', { class: 'segmented', role: 'group', 'aria-label': 'Candidate segment' }, segmentButtons),
      conviction
    );
  }

  function resultLine(rows) {
    return el('div', { class: 'result-line' },
      el('span', { id: 'result-count' },
        el('strong', null, String(rows.length)),
        state.tab === 'board' ? ' candidates in view' : ' live-token protocols in view'
      ),
      el('span', { class: 'segments' },
        el('span', null, el('i'), DATA.watchlist_size + ' watchlist'),
        el('span', null, el('i', { class: 'early' }), DATA.early_size + ' early radar')
      )
    );
  }

  function sortButton(key, label) {
    var active = state.sort === key;
    return el('button', {
      type: 'button',
      onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else {
          state.sort = key;
          state.dir = key === 'name' ? 1 : -1;
        }
        refresh();
      }
    },
      label,
      active ? el('span', { class: 'sort-arrow', 'aria-hidden': 'true' }, state.dir < 0 ? '↓' : '↑') : null
    );
  }

  function headerCell(key, label, ariaSort) {
    return el('th', { scope: 'col', 'aria-sort': ariaSort || 'none' }, key ? sortButton(key, label) : label);
  }

  function tableHeader() {
    return el('thead', null,
      el('tr', null,
        headerCell(null, '#'),
        headerCell('name', 'Protocol', state.sort === 'name' ? (state.dir > 0 ? 'ascending' : 'descending') : 'none'),
        headerCell('tvl_usd', 'TVL', state.sort === 'tvl_usd' ? (state.dir > 0 ? 'ascending' : 'descending') : 'none'),
        headerCell('change_7d', '7 day', state.sort === 'change_7d' ? (state.dir > 0 ? 'ascending' : 'descending') : 'none'),
        headerCell('age_days', 'No-token age', state.sort === 'age_days' ? (state.dir > 0 ? 'ascending' : 'descending') : 'none'),
        headerCell('implied_value_usd', 'Implied value', state.sort === 'implied_value_usd' ? (state.dir > 0 ? 'ascending' : 'descending') : 'none'),
        headerCell('signal_score', 'Signal', state.sort === 'signal_score' ? (state.dir > 0 ? 'ascending' : 'descending') : 'none')
      )
    );
  }

  function tableRow(row) {
    var changeClass = row.change_7d === null ? '' : row.change_7d >= 0 ? ' change-pos' : ' change-neg';
    var ageWidth = row.age_days === null ? 0 : Math.min(100, Math.max(3, row.age_days / DATA.model.maturity_days * 100));
    return el('tr', {
      tabindex: '0',
      'data-selected': state.selected === row.slug ? 'true' : 'false',
      'aria-label': 'Open details for ' + row.name,
      onclick: function () { openDetail(row.slug); },
      onkeydown: function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openDetail(row.slug);
        }
      }
    },
      el('td', { class: 'rank-cell' + (row.rank <= 3 ? ' leader' : ''), text: String(row.rank).padStart(2, '0') }),
      el('td', null,
        el('div', { class: 'protocol-name' },
          el('b', { text: row.name }),
          el('span', {
            class: 'segment-chip' + (row.radar_segment === 'early' ? ' early' : ''),
            text: row.radar_segment === 'watchlist' ? 'floor' : 'early'
          })
        ),
        el('div', { class: 'protocol-meta', text: title(row.category) + ' / ' + shortChain(row) })
      ),
      el('td', { class: 'numeric', text: fmtMoney(row.tvl_usd) }),
      el('td', { class: 'numeric' + changeClass, text: fmtPct(row.change_7d) }),
      el('td', null,
        el('div', { class: 'age-cell' },
          el('span', { class: 'numeric', text: fmtAge(row.age_days) }),
          el('span', { class: 'age-bar', 'aria-hidden': 'true' },
            el('i', { style: 'width:' + ageWidth + '%' })
          )
        )
      ),
      el('td', null,
        el('div', { class: 'value-cell' },
          el('strong', { text: fmtMoney(row.implied_value_usd) }),
          el('span', { class: 'value-bar', 'aria-hidden': 'true' },
            el('i', { style: 'width:' + Math.max(3, row.implied_value_usd / maxValue * 100) + '%' })
          )
        )
      ),
      el('td', null,
        el('div', { class: 'signal' },
          el('span', {
            class: 'signal-ring',
            style: '--score:' + row.signal_score,
            title: 'Signal score ' + row.signal_score + ' of 100'
          }, el('span', null, String(row.signal_score))),
          el('span', { class: 'signal-label', text: row.conviction })
        )
      )
    );
  }

  function boardTable(rows) {
    if (rows.length === 0) {
      return el('div', { class: 'empty' },
        el('span', { class: 'empty-mark', text: '0' }),
        el('h2', null, 'No signal matches this cut'),
        el('p', null, 'Clear one filter or search another chain, category or protocol.'),
        el('button', {
          class: 'text-button',
          type: 'button',
          text: 'Reset the radar',
          onclick: resetFilters
        })
      );
    }
    var sorted = sortRows(rows);
    return el('div', { class: 'table-panel' },
      el('div', { class: 'table-scroll' },
        el('table', null,
          el('caption', {
            style: 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)',
            text: 'Pre-token protocols ranked by implied launch value. Select a row for the model and farm plan.'
          }),
          tableHeader(),
          el('tbody', null, sorted.map(tableRow))
        )
      )
    );
  }

  function liveTable(rows) {
    if (rows.length === 0) {
      return el('div', { class: 'empty' },
        el('span', { class: 'empty-mark', text: '0' }),
        el('h2', null, 'No live-token protocol matches'),
        el('p', null, 'Clear the search or category filter to see the facts-only token view.'),
        el('button', { class: 'text-button', type: 'button', text: 'Reset filters', onclick: resetFilters })
      );
    }
    return el('div', { class: 'table-panel' },
      el('div', { class: 'table-scroll' },
        el('table', null,
          el('caption', {
            style: 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)',
            text: 'Protocols whose token already trades. Their market caps are facts and are not mixed into the pre-token ranking.'
          }),
          el('thead', null,
            el('tr', null,
              el('th', { scope: 'col' }, 'Status'),
              el('th', { scope: 'col' }, 'Protocol'),
              el('th', { scope: 'col' }, 'TVL'),
              el('th', { scope: 'col' }, '7 day'),
              el('th', { scope: 'col' }, 'Market cap'),
              el('th', { scope: 'col' }, 'Token'),
              el('th', { scope: 'col' }, 'Signal')
            )
          ),
          el('tbody', null, rows.map(function (row) {
            return el('tr', { tabindex: '0' },
              el('td', { class: 'rank-cell leader', text: 'LIVE' }),
              el('td', null,
                el('div', { class: 'protocol-name' }, el('b', { text: row.name })),
                el('div', { class: 'protocol-meta', text: title(row.category) + ' / ' + shortChain(row) })
              ),
              el('td', { class: 'numeric', text: fmtMoney(row.tvl_usd) }),
              el('td', {
                class: 'numeric ' + (row.change_7d !== null && row.change_7d >= 0 ? 'change-pos' : 'change-neg'),
                text: fmtPct(row.change_7d)
              }),
              el('td', { class: 'numeric', text: fmtMoney(row.mcap_usd) }),
              el('td', null, el('span', { class: 'signal-label', text: 'Already trading' })),
              el('td', null, el('span', { class: 'signal-label', text: 'Fact view' }))
            );
          }))
        )
      )
    );
  }

  function methodPanel() {
    var model = DATA.model;
    return el('section', { class: 'method', id: 'method' },
      el('div', null,
        el('span', { class: 'section-kicker' }, 'Open model · ' + DATA.model_version),
        el('h2', null, 'Every rank starts with the same five snapshot facts.'),
        el('p', null, 'The model estimates a launch-time valuation pool, not the probability that a token will launch. No protocol name is special-cased.'),
        el('div', { class: 'formula' },
          el('b', null, 'implied'), ' = round( TVL × category × ',
          '(1 + clamp(7d, ' + model.growth_floor + ', ' + model.growth_cap + ') / 100 × ' + model.growth_weight + ') × ',
          '(' + model.maturity_floor + ' + min(age, ' + model.maturity_days + ') / ' + model.maturity_days + ' × ' + model.maturity_range + ') × ',
          '(1 + min(chains - 1, 10) × ' + model.chain_breadth_weight + ') )'
        ),
        el('div', { class: 'source-line' },
          'SOURCE / ' + DATA.source,
          el('br'),
          'FLOOR / ' + fmtFullMoney(DATA.floor_usd) + ' TVL · SNAPSHOT / ' + DATA.as_of
        )
      ),
      el('div', null,
        el('span', { class: 'section-kicker' }, 'Read the inputs'),
        el('h2', null, 'A durable protocol gets credit. A spike does not get a blank cheque.'),
        el('div', { class: 'factor-grid' },
          el('div', { class: 'factor' }, el('b', null, 'CATEGORY'), el('span', null, 'A fixed multiple by business model, capped between 0.76× and 1.65×.')),
          el('div', { class: 'factor' }, el('b', null, 'GROWTH'), el('span', null, 'Seven-day change is clamped to ' + model.growth_floor + '%…' + model.growth_cap + '% and contributes 32%.')),
          el('div', { class: 'factor' }, el('b', null, 'MATURITY'), el('span', null, 'Time since first listing rises from 0.72× to 1.00× over three years.')),
          el('div', { class: 'factor' }, el('b', null, 'DISTRIBUTION'), el('span', null, 'Each extra recorded chain adds 1.2%, capped after ten extra chains.'))
        )
      )
    );
  }

  function workspace() {
    var rows = state.tab === 'board'
      ? (state.q || state.category !== 'all' || state.segment !== 'all' || state.conviction
        ? visibleRows()
        : DATA.rows)
      : filteredLive();
    return el('section', { class: 'workspace', id: 'radar' },
      el('div', { class: 'section-rule' },
        el('div', null,
          el('span', { class: 'section-kicker' }, 'Launch board'),
          el('h2', { class: 'section-title' }, state.tab === 'board' ? 'Ranked by what a launch could be worth.' : 'Tokens already live, kept out of the model.')
        ),
        el('p', { class: 'section-note' },
          state.tab === 'board'
            ? 'Click any row for its factor stack and a six-step farm plan. Filter the watchlist or explore the early radar.'
            : 'These protocols already record market caps. The page shows those facts without polluting the pre-token ranking.'
        )
      ),
      tabRow(),
      controls(),
      resultLine(rows),
      state.tab === 'board' ? boardTable(rows) : liveTable(rows)
    );
  }

  function resetFilters() {
    state.q = '';
    state.category = 'all';
    state.segment = 'all';
    state.conviction = false;
    state.selected = null;
    state.tab = 'board';
    refresh(function () {
      var search = document.getElementById('search');
      if (search) search.focus();
    });
  }

  function factorBar(label, value, max) {
    return el('div', { class: 'factor-bar' },
      el('span', null, label),
      el('span', { class: 'track' }, el('i', { style: 'width:' + Math.max(2, Math.min(100, value / max * 100)) + '%' })),
      el('b', null, value.toFixed(2) + '×')
    );
  }

  function detail(row) {
    var ageCopy = row.age_days === null
      ? 'The snapshot has no first-listing date, so the model uses ' + row.model.age_used_days + ' days.'
      : 'DefiLlama has recorded this protocol for ' + fmtAge(row.age_days) + ' without a token in the snapshot.';
    var body = el('div', { class: 'detail-shell' },
      el('div', { class: 'detail-top' },
        el('span', null, 'RANK ' + String(row.rank).padStart(2, '0') + ' / ' + DATA.board_size),
        el('button', {
          class: 'close-detail',
          type: 'button',
          'aria-label': 'Close details',
          text: '×',
          onclick: closeDetail
        })
      ),
      el('section', { class: 'detail-hero' },
        el('div', { class: 'detail-badges' },
          el('span', { class: 'badge ' + row.conviction.toLowerCase() }, row.conviction + ' signal'),
          el('span', { class: 'badge ' + (row.radar_segment === 'early' ? 'early' : '') },
            row.radar_segment === 'watchlist' ? 'Watchlist floor' : 'Early radar'),
          el('span', { class: 'badge' }, 'No token record')
        ),
        el('h2', { id: 'detail-title' }, row.name),
        el('p', { class: 'detail-sub' }, title(row.category) + ' / ' + (row.chains.join(', ') || 'Unnamed chain')),
        el('div', { class: 'detail-value-row' },
          el('div', { class: 'detail-stat' }, el('span', null, 'Implied pool'), el('strong', { class: 'acid', text: fmtFullMoney(row.implied_value_usd) })),
          el('div', { class: 'detail-stat' }, el('span', null, 'Current TVL'), el('strong', { text: fmtFullMoney(row.tvl_usd) })),
          el('div', { class: 'detail-stat' }, el('span', null, 'Signal score'), el('strong', { text: row.signal_score + ' / 100' }))
        )
      ),
      el('div', { class: 'detail-body' },
        el('section', { class: 'detail-section' },
          el('div', { class: 'detail-section-head' },
            el('h3', null, 'Why it ranks here'),
            el('span', null, 'ONE FUNCTION · EVERY ROW')
          ),
          el('div', { class: 'equation' },
            el('div', null, el('span', null, 'TVL'), el('b', null, fmtMoney(row.tvl_usd))),
            el('div', null, el('span', null, 'Category'), el('b', null, row.model.category_multiple.toFixed(2) + '×')),
            el('div', null, el('span', null, 'Growth'), el('b', null, row.model.growth_multiplier.toFixed(2) + '×')),
            el('div', null, el('span', null, 'Maturity'), el('b', null, row.model.maturity_multiplier.toFixed(2) + '×')),
            el('div', null, el('span', null, 'Chains'), el('b', null, row.model.chain_multiplier.toFixed(2) + '×'))
          ),
          el('div', { class: 'factor-bars' },
            factorBar('Category mix', row.model.category_multiple, 1.65),
            factorBar('7-day growth', row.model.growth_multiplier, 1.26),
            factorBar('Launch patience', row.model.maturity_multiplier, 1),
            factorBar('Chain breadth', row.model.chain_multiplier, 1.12)
          ),
          el('p', { class: 'why-copy' },
            ageCopy + ' Seven-day TVL change is ' + fmtPct(row.change_7d) + ', clamped to avoid rewarding one-week spikes. ',
            'Multiplying those factors gives ' + fmtFullMoney(row.implied_value_usd) + '. This is a relative launch-value estimate, not a price forecast.'
          )
        ),
        el('section', { class: 'detail-section' },
          el('div', { class: 'detail-section-head' },
            el('h3', null, 'Six-step farm plan'),
            el('span', null, 'COST + TIME IN EACH STEP')
          ),
          el('ol', { class: 'farm-steps' },
            row.farm_steps.map(function (step) {
              return el('li', { class: 'farm-step' }, el('p', null, step));
            })
          )
        ),
        el('section', { class: 'detail-section' },
          el('div', { class: 'risk-note' },
            el('span', null, '!'),
            el('p', null,
              '“No token record” is a DefiLlama observation, not proof that no token exists. Verify the protocol’s official documentation before moving funds, and never sign a claim transaction that asks for a fee or recovery phrase.'
            )
          )
        )
      )
    );
    dialog.textContent = '';
    dialog.appendChild(body);
    return dialog;
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (candidate) { return candidate.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog = dialog || el('dialog', {
      class: 'detail',
      'aria-labelledby': 'detail-title',
      onclose: function () {
        state.selected = null;
        writeHash();
        render();
      }
    });
    detail(row);
    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    document.querySelectorAll('tbody tr').forEach(function (tr) {
      if (tr.getAttribute('aria-label') === 'Open details for ' + row.name) tr.setAttribute('data-selected', 'true');
    });
  }

  function closeDetail() {
    if (!dialog) return;
    if (typeof dialog.close === 'function') dialog.close();
    else {
      state.selected = null;
      dialog.remove();
      writeHash();
      render();
    }
  }

  function render() {
    root.textContent = '';
    var shell = el('div', { class: 'shell' },
      topbar(),
      hero(),
      metrics(),
      workspace(),
      methodPanel()
    );
    root.appendChild(shell);
    root.setAttribute('aria-busy', 'false');
    if (state.selected) {
      var row = DATA.rows.filter(function (candidate) { return candidate.slug === state.selected; })[0];
      if (row) {
        dialog = dialog || el('dialog', {
          class: 'detail',
          'aria-labelledby': 'detail-title',
          onclose: function () {
            state.selected = null;
            writeHash();
            render();
          }
        });
        detail(row);
        document.body.appendChild(dialog);
        if (typeof dialog.showModal === 'function') {
          if (!dialog.open) dialog.showModal();
        }
        else dialog.setAttribute('open', '');
      }
    }
  }

  readHash();
  render();
  window.addEventListener('hashchange', function () {
    var previous = state.selected;
    readHash();
    if (state.selected !== previous) {
      if (dialog && dialog.open) dialog.close();
      render();
    }
  });
  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && dialog && dialog.open) closeDetail();
  });
})();
