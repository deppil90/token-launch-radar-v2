// Token Radar v3's page. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, the integrity lanes, the fitted model with its blind tests, and a
// per-protocol detail view with the model's own arithmetic and the protocol's farm plan.
// No network: every byte it shows is in data.js. The sandbox recomputes rows live from the
// stored per-row figures; board.json is never touched by it.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, sandbox: false, haircutScale: 1, growthScale: 1 };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days, unknown) {
    if (days === null || days === undefined) return unknown ? 'unknown*' : 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  // The model's arithmetic, in the page, from the same stored figures main.ts used: the page
  // recomputes a row and checks the number board.json carries, so the page's code and the
  // board's data are visibly the same arithmetic. The sandbox scales the haircut and the
  // growth slope and recomputes live; the stored board never changes.
  function recompute(row, haircutScale, growthScale) {
    var growthPct = clamp(row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d, -60, 120);
    var growthMult = DATA.model.growth_kept ? clamp(Math.exp(DATA.model.growth_slope * growthScale * growthPct), 0.5, 2.5) : 1;
    var haircut = clamp(row.haircut * haircutScale, 0.1, 1);
    var implied = Math.max(1, Math.round(row.tvl_usd * row.multiple * haircut * growthMult));
    var low = Math.min(implied, Math.max(1, Math.round(row.tvl_usd * row.q1 * haircut * growthMult)));
    var high = Math.max(implied, Math.round(row.tvl_usd * row.q3 * haircut * growthMult));
    return { implied: implied, low: low, high: high, growthMult: growthMult, ev: Math.round(implied * row.launch_odds) };
  }
  function shown(row) {
    if (!state.sandbox) return { implied: row.implied_value_usd, low: row.low_usd, high: row.high_usd, ev: row.expected_value_usd, growthMult: row.growth_multiplier };
    return recompute(row, state.haircutScale, state.growthScale);
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      var sa = shown(a), sb = shown(b);
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; }
      else if (key === 'ev') { av = sa.ev; bv = sb.ev; }
      else { av = sa.implied; bv = sb.implied; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { text: 'Token Radar v3' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model, fitted' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value — every term fitted, every term blind-tested' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise — and the model page below shows exactly how each number was fitted and which terms the blind tests kept.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_total) }))
      )
    );
  }

  function lanes() {
    return el('div', { class: 'lanes' }, DATA.lanes.map(function (lane) {
      return el('div', { class: 'lane' }, el('b', { text: String(lane.count) }), el('span', { text: lane.name }), el('p', { text: lane.note }));
    }));
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var tabs = ['pre-token', 'live', 'set-aside'].map(function (t) {
      var label = t === 'pre-token' ? 'Pre-token' : t === 'live' ? 'Live token' : 'Set aside';
      return el('button', { type: 'button', 'aria-pressed': state.tab === t ? 'true' : 'false', text: label, onclick: function () { state.tab = t; render(); } });
    });
    var count = state.tab === 'pre-token' ? filtered().length + ' rows shown' : state.tab === 'live' ? DATA.live.length + ' largest of ' + DATA.live_total + ' live-token protocols' : DATA.set_aside.length + ' protocols set aside with a reason each';
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, tabs)),
      el('span', { class: 'count', text: count })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sorted(filtered());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, list.map(function (r) { return shown(r).implied; })) || 1;
    var wl = {};
    DATA.rows.forEach(function (r) { wl[r.slug] = false; });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var s = shown(r);
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var isWatch = DATA.watchlist_slugs.indexOf(r.slug) >= 0;
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days, r.age_unknown) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((s.implied / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(s.implied) }),
          el('div', { class: 'range', text: fmtUsd(s.low) + ' – ' + fmtUsd(s.high) })
        )),
        el('td', { class: 'num', text: Math.round(r.launch_odds * 100) + '%' }),
        el('td', { class: 'num ev', text: fmtUsd(s.ev) }),
        el('td', null, el('span', { class: 'status' + (isWatch ? ' watch' : ''), text: isWatch ? 'watchlist' : 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model, range, launch odds and farm plan.' + (state.sandbox ? ' Sandbox is on: values are recomputed live from your settings.' : '') }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            sortHeader('odds', 'Launch odds'),
            sortHeader('ev', 'Expected value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking — and they are the comparables the multiples are fitted on.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function setAsideTable() {
    var tbody = el('tbody');
    DATA.set_aside.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') }))),
        el('td', null, el('span', { text: r.reason }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols the board does not rank, each with the rule that set it aside. They record no token, but they are not new launches: a wrapped, staked or bridged product, a versioned pool, or an exchange product.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'Why it is set aside' }))),
          tbody
        )
      )
    );
  }

  function scatterSvg() {
    // TVL against multiple for the live comparables, log-log, drawn from the data the page
    // already holds. One dot per live protocol with a market cap; the line is the fitted
    // log-log slope of the pooled fit set.
    var pts = DATA.scatter || [];
    var W = 640, H = 260, pad = 34;
    if (!pts.length) return el('p', { class: 'note', text: 'No live comparables to plot.' });
    var xs = pts.map(function (p) { return Math.log10(p.tvl); });
    var ys = pts.map(function (p) { return Math.log10(Math.max(0.001, p.mult)); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var X = function (x) { return pad + ((x - x0) / (x1 - x0 || 1)) * (W - pad * 2); };
    var Y = function (y) { return H - pad - ((y - y0) / (y1 - y0 || 1)) * (H - pad * 2); };
    var dots = pts.map(function (p) {
      return '<circle cx="' + X(Math.log10(p.tvl)).toFixed(1) + '" cy="' + Y(Math.log10(Math.max(0.001, p.mult))).toFixed(1) + '" r="3" fill="#f2b13c" opacity="0.75"/>';
    }).join('');
    var svg = '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Scatter plot of TVL against market-cap-to-TVL multiple for live protocols">' +
      '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '" stroke="#22374d"/>' +
      '<line x1="' + pad + '" y1="' + pad + '" x2="' + pad + '" y2="' + (H - pad) + '" stroke="#22374d"/>' +
      '<text x="' + (W / 2) + '" y="' + (H - 8) + '" fill="#6b7d92" font-size="11" text-anchor="middle">TVL (log scale)</text>' +
      '<text x="12" y="' + (H / 2) + '" fill="#6b7d92" font-size="11" transform="rotate(-90 12 ' + (H / 2) + ')" text-anchor="middle">mcap / TVL (log scale)</text>' +
      dots + '</svg>';
    return el('div', { html: svg });
  }

  function modelPanel() {
    var m = DATA.model;
    var t = m.tests;
    var growthLine = 'Growth term: slope ' + m.growth_slope + ' per point of 7-day change — ' + (m.growth_kept ? 'KEPT' : 'DROPPED') +
      ' (walk-forward median error ' + t.walk_forward.growth.toFixed(3) + ' vs ' + t.walk_forward.base.toFixed(3) + ' without it; leave-one-out ' + t.leave_one_out.growth.toFixed(3) + ' vs ' + t.leave_one_out.base.toFixed(3) + ').';
    var ageLine = 'Age term: slope ' + m.age_slope + ' on log(age + 1) — ' + (m.age_kept ? 'KEPT' : 'DROPPED') +
      ' (walk-forward median error ' + t.walk_forward.growth_age.toFixed(3) + ' vs ' + t.walk_forward.growth.toFixed(3) + ' with growth alone; leave-one-out ' + t.leave_one_out.growth_age.toFixed(3) + ' vs ' + t.leave_one_out.growth.toFixed(3) + '). Age is shown on every row, never priced.';
    var rows = DATA.categories.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: String(c.n) }),
        el('td', { class: 'num', text: String(c.median) }),
        el('td', { class: 'num', text: c.q1 + ' – ' + c.q3 }),
        el('td', { class: 'num', text: String(c.haircut) }),
        el('td', { text: c.own ? 'own multiple' : 'global fallback' })
      );
    });
    var haircutInput = el('input', { type: 'range', id: 'sb-haircut', min: '0.5', max: '1.5', step: '0.05', value: String(state.haircutScale), 'aria-label': 'Haircut scale' });
    var growthInput = el('input', { type: 'range', id: 'sb-growth', min: '0', max: '2', step: '0.1', value: String(state.growthScale), 'aria-label': 'Growth slope scale' });
    var haircutOut = el('output', { id: 'sb-haircut-out', text: 'x' + state.haircutScale.toFixed(2) });
    var growthOut = el('output', { id: 'sb-growth-out', text: 'x' + state.growthScale.toFixed(1) });
    haircutInput.addEventListener('input', function () { state.sandbox = true; state.haircutScale = parseFloat(haircutInput.value); haircutOut.textContent = 'x' + state.haircutScale.toFixed(2); renderBoardOnly(); });
    growthInput.addEventListener('input', function () { state.sandbox = true; state.growthScale = parseFloat(growthInput.value); growthOut.textContent = 'x' + state.growthScale.toFixed(1); renderBoardOnly(); });
    var reset = el('button', { class: 'button', type: 'button', text: 'Reset to the fitted model', onclick: function () { state.sandbox = false; state.haircutScale = 1; state.growthScale = 1; render(); } });
    return el('section', { class: 'panel model', id: 'model' },
      el('h2', { text: 'How implied value is computed — fitted, then blind-tested twice' }),
      el('p', { text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. The comparable multiple is the winsorised median market-cap-to-TVL ratio of live tokens in the same category (at least five comparables, else the global median); the haircut is the category’s first quartile over its median, floored at 0.5 and capped at 0.8; the growth weight is the slope of an OLS fit of log(mcap/TVL) on seven-day TVL change, winsorised at the 5th and 95th percentiles.' }),
      el('div', { class: 'formula', text: 'implied = round( tvl_usd x category_multiple x haircut x exp(growth_slope x clamp(change_7d, -60, 120)) )' }),
      el('p', { class: 'verdict-line' }, el('b', { text: 'Blind tests. ' }), el('span', { text: growthLine })),
      el('p', { class: 'verdict-line' }, el('b', { text: 'Blind tests. ' }), el('span', { text: ageLine })),
      el('p', { class: 'note', text: 'Walk-forward fits on the ' + t.walk_forward.train + ' protocols listed before 2025 and tests on the ' + t.walk_forward.test + ' listed after it; leave-one-out refits without each of the ' + t.leave_one_out.n + ' fit rows in turn. Errors are median absolute log points of mcap/TVL. A term is kept only when it beats the simpler model on both tests.' }),
      el('h3', { class: 'section-h', text: 'Comparable multiples by category' }),
      el('div', { class: 'table-wrap' }, el('table', { class: 'compact' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Comps' }), el('th', { scope: 'col', text: 'Median' }), el('th', { scope: 'col', text: 'IQR' }), el('th', { scope: 'col', text: 'Haircut' }), el('th', { scope: 'col', text: 'Used' }))),
        el('tbody', null, rows)
      )),
      el('p', { class: 'note', text: 'Global fallback (thin categories): median ' + m.global_multiple + ', IQR ' + m.global_q1 + ' – ' + m.global_q3 + ', haircut ' + m.global_haircut + ', from ' + m.global_n + ' live comparables. Launch odds overall: ' + Math.round(m.odds_global * 100) + '% (live share per category, Laplace-smoothed).' }),
      el('h3', { class: 'section-h', text: 'TVL against multiple — the live comparables' }),
      scatterSvg(),
      el('h3', { class: 'section-h', text: 'Model sandbox — change the constants, the board recomputes live' }),
      el('div', { class: 'sandbox' },
        el('div', { class: 'field' }, el('label', { for: 'sb-haircut', text: 'Haircut scale' }), haircutInput, haircutOut),
        el('div', { class: 'field' }, el('label', { for: 'sb-growth', text: 'Growth slope scale' }), growthInput, growthOut),
        el('div', { class: 'field' }, el('span', { class: 'sub', text: ' ' }), reset)
      ),
      el('p', { class: 'note', text: 'The sandbox changes only what this page shows. board.json keeps the fitted model. Gas figures on farm plans are stated assumptions (L1 $8, L2 $0.50, other chains $2 a transaction, $5 to bridge): they affect farm costs only, never implied value. Age unknown is marked with * and uses the category median age of live comparables for display.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var s = shown(row);
    var recheck = recompute(row, 1, 1);
    dialog.textContent = '';
    var steps = row.farm.steps.map(function (step, i) {
      var isVerdict = i === row.farm.steps.length - 1;
      var at = step.indexOf(' Cost: ');
      var action = at >= 0 ? step.slice(0, at) : step;
      var tail = at >= 0 ? step.slice(at + 1) : '';
      return el('li', { class: isVerdict ? 'verdict-step' : null }, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
    });
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (DATA.watchlist_slugs.indexOf(row.slug) >= 0 ? ' · watchlist' : '') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple (' + (row.multiple_own ? 'own category' : 'global fallback') + ')' }), el('b', { class: 'num', text: String(row.multiple) })),
        el('div', null, el('span', { text: 'Haircut (Q1 / median)' }), el('b', { class: 'num', text: String(row.haircut) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(s.growthMult) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days, row.age_unknown) })),
        el('div', null, el('span', { text: 'Launch odds (peers’ record)' }), el('b', { class: 'num', text: Math.round(row.launch_odds * 100) + '%' })),
        el('div', null, el('span', { text: 'Expected value (implied x odds)' }), el('b', { class: 'num', text: fmtUsd(s.ev) })),
        el('div', null, el('span', { text: 'Range (IQR multiple)' }), el('b', { class: 'num', text: fmtUsd(s.low) + ' – ' + fmtUsd(s.high) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(s.implied) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(recheck.implied) + (recheck.implied === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' + (row.age_unknown ? ' Age unknown: the category median age of live comparables is used for display.' : '') })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan — ' + row.farm.feesUsd + ' dollars in fees, ' + row.farm.activeHours + ' active hours, net $' + row.farm.netPerHourUsd + ' per active hour' }),
      el('p', { class: 'sub', text: 'Your share of the launch’s expected value is your deposit’s share of TVL; fees are real, the capital comes back when you unwind.' }),
      el('ol', { class: 'steps' }, steps)
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  var boardSlot = null;
  function renderBoardOnly() {
    if (!boardSlot) return;
    var next = state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : setAsideTable();
    boardSlot.replaceWith(next);
    boardSlot = next;
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(lanes());
    shell.appendChild(controls());
    boardSlot = state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : setAsideTable();
    shell.appendChild(boardSlot);
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  // The watchlist slugs and the scatter points ride in data.js beside the rows.
  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
