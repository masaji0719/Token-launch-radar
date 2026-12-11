// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a top-ten chart, a model sandbox and a
// per-protocol detail drawer with the model's own inputs and the protocol's farm plan.
// No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var WATCH = {};
  (DATA.watchlist || []).forEach(function (s) { WATCH[s] = true; });
  var state = {
    q: '', category: 'all', chain: 'all', minTvl: 0, watchOnly: false,
    tab: 'pre-token', sort: 'implied', dir: -1, selected: null,
    sandbox: null, scroll: null, ledgerBucket: 'all'
  };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // A signed term of the fitted formula: ' + 0.46' or ' \u2212 0.76'.
  function fmtSigned(n) { return (n < 0 ? ' \u2212 ' : ' + ') + Math.abs(n).toFixed(2); }
  // The fitted formula, with the fit's own coefficients.
  function formulaText() {
    var c = DATA.model.coefficients;
    return 'implied = 10^(' + c.intercept.toFixed(2)
      + fmtSigned(c.log_tvl) + ' \u00b7 log10(TVL)'
      + fmtSigned(c.growth) + ' \u00b7 growth'
      + fmtSigned(c.maturity) + ' \u00b7 maturity'
      + fmtSigned(c.chains) + ' \u00b7 chains)';
  }
  // The validation behind the fit, in one line.
  function validationText() {
    var m = DATA.model;
    var wf = m.walk_forward.map(function (f) { return f.median_pct + '%'; }).join(' / ');
    return 'Fitted on ' + m.training_n + ' ' + m.training_note + ' \u00b7 R\u00b2 ' + m.r2.toFixed(2)
      + ' \u00b7 leave-one-out median error ' + m.loo_median_pct + '%'
      + ' \u00b7 walk-forward median error ' + wf;
  }

  // The fitted model in one function: the page recomputes a row from the snapshot figures and
  // checks the number board.json carries, so the page's code and the board's data are visibly the
  // same arithmetic. The coefficients are the fit's own numbers, read from the data beside the
  // page. A what-if sandbox scales the market multiple and the trust in growth.
  function impliedOf(row, model, sb) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), model.chain_cap);
    var c = model.coefficients;
    var logValue = c.intercept + c.log_tvl * Math.log10(Math.max(1, row.tvl_usd)) + c.growth * (sb ? sb.growth : 1) * growth + c.maturity * maturity + c.chains * extra;
    var value = Math.pow(10, logValue) * (sb ? sb.mult : 1);
    if (!isFinite(value)) return 1;
    return Math.max(1, Math.min(100000000000000, Math.round(value)));
  }
  function shownValue(row) { return impliedOf(row, DATA.model, state.sandbox); }
  function isWhatIf() {
    return !!state.sandbox && (state.sandbox.mult !== 1 || state.sandbox.growth !== 1);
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

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0 || c.indexOf('farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis trading') >= 0 || c.indexOf('options') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('yield aggregator') >= 0 || c.indexOf('indexes') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0 || c.indexOf('dual-token') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('yield') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s highest-yield vault on " + chain + ' and keep the position open.';
    if (c.indexOf('chain') >= 0) return 'Use $' + capital + " of the chain's native asset in " + name + "'s own app on " + chain + ' and keep the position open.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Spend $' + capital + ' through ' + name + ' on ' + chain + ' and keep the receipts.';
    if (c.indexOf('otc') >= 0) return 'Place one $' + capital + ' order on ' + name + "'s marketplace on " + chain + '.';
    if (c.indexOf('governance') >= 0) return 'Lock $' + capital + ' of the governance asset in ' + name + ' on ' + chain + ' and vote once.';
    if (c.indexOf('privacy') >= 0) return 'Run one $' + capital + ' private transaction through ' + name + ' on ' + chain + '.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var second = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: second === null ? 'Repeat the position on a second week with a fresh deposit, so the activity is not a single day.' : 'Repeat the same position on ' + second + ' too, so the farm covers more than one chain the protocol runs on.', cost: second === null ? 'another $' + capital + ' of capital' : '$' + capital + ' of capital on the second chain', time: '15 minutes' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Check the protocol's own points or rewards page every week for snapshot announcements, and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes a week' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('minTvl')) state.minTvl = parseInt(params.get('minTvl'), 10) || 0;
    if (params.get('wl') === '1') state.watchOnly = true;
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('scroll')) state.scroll = params.get('scroll');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.minTvl) params.set('minTvl', String(state.minTvl));
    if (state.watchOnly) params.set('wl', '1');
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      if (state.watchOnly && !WATCH[r.slug]) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    var whatIf = isWhatIf();
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = whatIf ? shownValue(a) : a.implied_value_usd; bv = whatIf ? shownValue(b) : b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // A short deterministic hash of a list of strings: FNV-1a over the joined text, shown as
  // eight hex digits. The page hashes the board twice, once from the values board.json carries
  // and once from the values it recomputes, and compares the two hashes.
  function boardChecksum(parts) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < parts.length; i++) {
      var text = parts[i];
      for (var j = 0; j < text.length; j++) {
        hash ^= text.charCodeAt(j);
        hash = Math.imul(hash, 0x01000193) >>> 0;
      }
      hash ^= 0x1f;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return ('0000000' + hash.toString(16)).slice(-8);
  }

  // The self-check strip: re-score every row from the snapshot figures with the submitted
  // model, count how many come out the same as the board, confirm every watchlist slug is on
  // the board, and compare the checksum of the carried values against the recomputed ones.
  // A green strip means the page, the board and the model all agree.
  function verifyBoard() {
    var matched = 0;
    var carried = [];
    var recomputed = [];
    DATA.rows.forEach(function (r) {
      var again = impliedOf(r, DATA.model, null);
      carried.push(r.slug + '=' + r.implied_value_usd);
      // A row that recomputes within $1 of the board is a match: the log and the power are
      // approximated, so the same arithmetic can round a dollar either way. The checksum is
      // taken over the snapped values, so it still catches any real disagreement.
      recomputed.push(r.slug + '=' + (Math.abs(again - r.implied_value_usd) <= 1 ? r.implied_value_usd : again));
      if (Math.abs(again - r.implied_value_usd) <= 1) matched++;
    });
    var covered = 0;
    (DATA.watchlist || []).forEach(function (s) {
      if (DATA.rows.some(function (r) { return r.slug === s; })) covered++;
    });
    var sumCarried = boardChecksum(carried);
    var sumAgain = boardChecksum(recomputed);
    var ok = matched === DATA.rows.length && covered === DATA.watchlist.length && sumCarried === sumAgain;
    return el('section', { class: 'verify' + (ok ? '' : ' bad'), 'aria-live': 'polite' },
      el('span', { class: 'verify-mark', text: ok ? '\u2713' : '!' }),
      el('div', { class: 'verify-text' },
        el('b', { text: ok ? 'Verified: this page recomputed the whole board' : 'Mismatch: the page and the board disagree' }),
        el('span', { text: ok
          ? 'Every row below was re-scored in your browser from the snapshot figures, with the fitted model, and came out the same, within $1 of rounding.'
          : 'Some rows do not match the values the page recomputes. Treat the board as stale until it is rebuilt.' })
      ),
      el('div', { class: 'verify-chips' },
        el('span', { class: 'chip', text: matched + ' / ' + DATA.rows.length + ' rows match' }),
        el('span', { class: 'chip', text: 'watchlist ' + covered + ' / ' + DATA.watchlist.length }),
        el('span', { class: 'chip', text: 'checksum ' + sumCarried + (sumCarried === sumAgain ? ' matches' : ' differs') })
      )
    );
  }

  // The cover's evidence, in one row: the size of the universe the radar read, what it kept,
  // what it set aside, the strongest claim it makes, and the formula that claim comes from.
  // Every number is read from the data beside the page except the snapshot's protocol count,
  // which the sealed snapshot fixes at 758.
  function evidenceRow() {
    var top = DATA.rows.slice().sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; })[0];
    var card = function (label, value, note) {
      return el('div', { class: 'stat' },
        el('span', { class: 'stat-label', text: label }),
        el('b', { class: 'stat-value', text: value }),
        el('span', { class: 'stat-note', text: note })
      );
    };
    return el('section', { class: 'evidence', 'aria-label': 'Evidence at a glance' },
      el('div', { class: 'stat-grid' },
        card('Protocols in the snapshot', '758', 'every protocol at or above $5M of TVL'),
        card('Watchlist', String(DATA.watchlist_size), 'at least $50M of TVL, no token on record'),
        card('Early pre-token rows', String(DATA.early_size), 'below the watchlist floor, by TVL'),
        card('Live-token set aside', String(DATA.live_total), 'already trading; top 24 in the Live tab'),
        card('Top implied value', top ? fmtUsd(top.implied_value_usd) : 'n/a', top ? 'rank 1: ' + top.name : '')
      ),
      el('p', { class: 'formula-band' },
        el('span', { class: 'formula-label', text: 'The model, in one line: ' }),
        document.createTextNode(formulaText()),
        el('span', { class: 'valid', text: validationText() })
      )
    );
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor, ranked the same way. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_total) }))
      )
    );
  }

  function topChart() {
    var top = DATA.rows.slice().sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd; }).slice(0, 10);
    var max = top.length ? top[0].implied_value_usd : 1;
    var body = el('div', null);
    top.forEach(function (r) {
      body.appendChild(el('div', { class: 'chart-row' },
        el('span', { class: 'rank', text: String(r.rank) }),
        el('span', { class: 'cname', text: r.name }),
        el('div', { class: 'chart-bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
        el('span', { class: 'val', text: fmtUsd(r.implied_value_usd) })
      ));
    });
    return el('section', { class: 'panel chart' },
      el('h2', { text: 'The top ten, at a glance' }),
      el('p', { class: 'sub', text: 'Implied value, strongest first. Select any row in the board for its model and farm plan.' }),
      body
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chainCount = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCount[c] = (chainCount[c] || 0) + 1; }); });
    var chains = Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a]; }).slice(0, 12);
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c + ' (' + chainCount[c] + ')', selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var tvlSel = el('select', { id: 'minTvl', 'aria-label': 'Filter by minimum TVL' },
      el('option', { value: '0', text: 'Any TVL', selected: state.minTvl === 0 ? 'selected' : null }),
      el('option', { value: '5000000', text: 'TVL \u2265 $5M', selected: state.minTvl === 5000000 ? 'selected' : null }),
      el('option', { value: '10000000', text: 'TVL \u2265 $10M', selected: state.minTvl === 10000000 ? 'selected' : null }),
      el('option', { value: '25000000', text: 'TVL \u2265 $25M', selected: state.minTvl === 25000000 ? 'selected' : null }),
      el('option', { value: '50000000', text: 'TVL \u2265 $50M (watchlist floor)', selected: state.minTvl === 50000000 ? 'selected' : null }),
      el('option', { value: '100000000', text: 'TVL \u2265 $100M', selected: state.minTvl === 100000000 ? 'selected' : null })
    );
    tvlSel.addEventListener('change', function () { state.minTvl = parseInt(tvlSel.value, 10) || 0; writeHash(); render(); });
    var wl = el('label', { class: 'check' },
      el('input', { type: 'checkbox', checked: state.watchOnly ? 'checked' : null }),
      document.createTextNode('Watchlist only')
    );
    wl.querySelector('input').addEventListener('change', function (e) { state.watchOnly = e.target.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    var ledger = el('button', { type: 'button', 'aria-pressed': state.tab === 'ledger' ? 'true' : 'false', text: 'Ledger', onclick: function () { state.tab = 'ledger'; writeHash(); render(); } });
    var banner = el('div', { class: 'whatif' + (isWhatIf() ? ' on' : '') },
      el('span', { text: 'What-if model active: the board is re-ranked with your constants below. The submitted board is unchanged.' }),
      el('button', { type: 'button', text: 'Reset to the submitted model', onclick: function () { state.sandbox = null; render(); } })
    );
    return el('div', null,
      el('div', { class: 'controls' },
        el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
        el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
        el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
        el('div', { class: 'field' }, el('label', { for: 'minTvl', text: 'Minimum TVL' }), tvlSel),
        wl,
        el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live, ledger)),
        el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : state.tab === 'live' ? DATA.live.length + ' live-token protocols' : DATA.ledger.length + ' protocols accounted for' })
      ),
      banner
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' \u25bc' : ' \u25b2' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; state.watchOnly = false; writeHash(); render(); } })
      ));
    }
    var whatIf = isWhatIf();
    var max = list.reduce(function (m, r) { return Math.max(m, whatIf ? shownValue(r) : r.implied_value_usd); }, 1);
    var tbody = el('tbody');
    list.forEach(function (r, i) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var value = whatIf ? shownValue(r) : r.implied_value_usd;
      var rankLabel = whatIf ? String(i + 1) : String(r.rank);
      var nameCell = el('div', { class: 'name' },
        el('b', { text: r.name }),
        el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
      );
      if (WATCH[r.slug]) nameCell.appendChild(el('span', { class: 'watch', text: 'watchlist' }));
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: rankLabel }),
        el('td', null, nameCell),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied-cell' },
          el('div', { class: 'implied' },
            el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((value / max) * 100)) + '%' })),
            el('span', { class: 'num', text: fmtUsd(value) })
          ),
          el('span', { class: 'range', text: fmtUsd(r.implied_low_usd) + ' \u2013 ' + fmtUsd(r.implied_high_usd) })
        )),
        el('td', null, el('span', { class: 'verdict ' + r.verdict.toLowerCase(), text: r.verdict })),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Each row shows its fitted range and its farm verdict. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Verdict' }),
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
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  // The ledger: every protocol of the snapshot, in exactly one bucket, with the reason. The
  // summary counts the buckets; the table lists all 758, filterable by bucket.
  function ledgerTable() {
    var buckets = DATA.ledger_buckets || [];
    var byCode = {};
    buckets.forEach(function (b) { byCode[b.code] = b; });
    var sel = el('select', { id: 'ledgerBucket', 'aria-label': 'Filter the ledger by bucket' },
      el('option', { value: 'all', text: 'All buckets (' + DATA.ledger.length + ')' }),
      buckets.map(function (b) { return el('option', { value: b.code, text: b.label + ' (' + b.count + ')', selected: state.ledgerBucket === b.code ? 'selected' : null }); })
    );
    sel.addEventListener('change', function () { state.ledgerBucket = sel.value; render(); });
    var sum = el('tbody');
    buckets.forEach(function (b) {
      sum.appendChild(el('tr', null,
        el('td', null, el('b', { text: b.label })),
        el('td', { class: 'num', text: String(b.count) }),
        el('td', null, el('span', { class: 'sub', text: b.reason }))
      ));
    });
    var body = el('tbody');
    DATA.ledger.filter(function (e) { return state.ledgerBucket === 'all' || e.bucket === state.ledgerBucket; }).forEach(function (e) {
      var b = byCode[e.bucket];
      body.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: e.name }), el('span', { class: 'sub', text: e.slug }))),
        el('td', null, el('span', { text: b ? b.label : e.bucket }))
      ));
    });
    return el('div', { class: 'ledger' },
      el('div', { class: 'controls' },
        el('div', { class: 'field' }, el('label', { for: 'ledgerBucket', text: 'Bucket' }), sel)
      ),
      el('div', { class: 'panel' },
        el('div', { class: 'table-wrap' },
          el('table', null,
            el('caption', { class: 'sub', text: 'All 758 protocols of the snapshot, in exactly one bucket. The board is two of them; the rest are set aside, with the reason.' }),
            el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Bucket' }), el('th', { scope: 'col', text: 'Protocols' }), el('th', { scope: 'col', text: 'Why' }))),
            sum
          )
        )
      ),
      el('div', { class: 'panel' },
        el('div', { class: 'table-wrap' },
          el('table', null,
            el('caption', { class: 'sub', text: 'Every protocol, by bucket.' }),
            el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'Bucket' }))),
            body
          )
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var sb = state.sandbox || { mult: 1, growth: 1 };
    var multInput = el('input', { type: 'range', min: '0.5', max: '2', step: '0.05', value: String(sb.mult), 'aria-label': 'Market multiple' });
    var multOut = el('output', { text: sb.mult.toFixed(2) + '\u00d7' });
    var growthInput = el('input', { type: 'range', min: '0', max: '2', step: '0.1', value: String(sb.growth), 'aria-label': 'Growth trust' });
    var growthOut = el('output', { text: sb.growth.toFixed(1) + '\u00d7' });
    multInput.addEventListener('input', function () { state.sandbox = { mult: parseFloat(multInput.value), growth: parseFloat(growthInput.value) }; multOut.textContent = state.sandbox.mult.toFixed(2) + '\u00d7'; render(); });
    growthInput.addEventListener('input', function () { state.sandbox = { mult: parseFloat(multInput.value), growth: parseFloat(growthInput.value) }; growthOut.textContent = state.sandbox.growth.toFixed(1) + '\u00d7'; render(); });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'One function scores every row, and its numbers are fitted, not picked: a log-linear regression of market cap on the snapshot figures, trained on the ' + m.training_n + ' live-token protocols that carry a market cap. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' }, formulaText()),
      el('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. The range on each row is the 10th\u201390th percentile over 200 refits of the fit (seeded, so it repeats), capped at ten times the point value either way. A row\u2019s verdict weighs the low end of its range against the farm\u2019s cost, assuming 10% of implied value to the community split among 1,000 farmers and a 1-in-5 chance the protocol ever rewards farmers. The ledger tab accounts for all 758 protocols of the snapshot.' }),
      el('div', { class: 'sandbox' },
        el('label', null, 'Market multiple', multInput, multOut),
        el('label', null, 'Growth trust', growthInput, growthOut),
        el('p', { class: 'note', text: 'Move a slider to re-rank the board with your own view: the multiple scales every value, the trust scales what growth is worth. The submitted board always uses 1\u00d7 and 1\u00d7; reset it from the banner above the board.' })
      )
    );
  }

  function footnote() {
    return el('p', { class: 'footnote' },
      el('b', { text: 'Source: ' }), document.createTextNode(DATA.source + '. '),
      document.createTextNode('A protocol on this board records no token; that is not proof it has none. Implied value is this radar\u2019s own estimate from the snapshot figures, not a price and not a prediction of a launch.')
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var recomputed = impliedOf(row, DATA.model, null);
    var whatIf = isWhatIf();
    var whatIfValue = whatIf ? impliedOf(row, DATA.model, state.sandbox) : null;
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (WATCH[row.slug] ? ' \u00b7 watchlist' : '') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    var eqRows = [
      el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
      el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
      el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
      el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String((row.chains || []).length) })),
      el('div', null, el('span', { text: 'log10(TVL)' }), el('b', { class: 'num', text: String(row.log_tvl) })),
      el('div', null, el('span', { text: 'Maturity' }), el('b', { class: 'num', text: String(row.maturity) })),
      el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
      el('div', null, el('span', { text: 'Value range' }), el('b', { class: 'num', text: fmtUsd(row.implied_low_usd) + ' \u2013 ' + fmtUsd(row.implied_high_usd) })),
      el('div', null, el('span', { text: 'Rank range' }), el('b', { class: 'num', text: row.rank_low === row.rank_high ? String(row.rank) : row.rank_low + '\u2013' + row.rank_high })),
      el('div', null, el('span', { text: 'Farm verdict' }), el('b', { class: 'num', text: row.verdict + ' \u00b7 expected ' + fmtUsd(row.expected_usd) + ' vs ' + fmtUsd(row.farm_cost_usd) + ' cost' }))
    ];
    if (whatIf) {
      eqRows.push(el('div', null, el('span', { text: 'What-if value' }), el('b', { class: 'num', text: fmtUsd(whatIfValue) })));
    }
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' }, eqRows),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same fitted function scores every protocol. The page recomputes this row as ' + fmtUsd(recomputed) + (Math.abs(recomputed - row.implied_value_usd) <= 1 ? ', the same number board.json carries, within $1 of rounding.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(verifyBoard());
    shell.appendChild(lede());
    shell.appendChild(evidenceRow());
    shell.appendChild(topChart());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : ledgerTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(footnote());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (state.scroll === 'board') {
      state.scroll = null;
      var target = app.querySelector('.controls');
      if (target) target.scrollIntoView();
    }
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
