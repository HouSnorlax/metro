/*
 * 地下鉄乗換駅クイズ — 画面
 */
{
  const Q = window.Quiz;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const KEY = 'norikae-quiz:v1';
  const ALL = Q.LINES.map((l) => l.id);
  const DEF = { mode: 'any', disp: 'num', count: 20, lines: ALL, shared: true, kana: true, weak: false };
  const VIEWS = ['quiz', 'list', 'setup'];

  let store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { store = {}; }
  let settings = fix(store.settings);
  let stats = store.stats && typeof store.stats === 'object' ? store.stats : {};
  let session = null;
  let listLine = '';
  let lastOut = null;
  let lastAct = 0;
  let badgeKey = '';
  let quitAt = 0;
  let resetAt = 0;
  let histN = -1;
  let view = '';

  function fix(s) {
    const o = Object.assign({}, DEF, s && typeof s === 'object' ? s : {});
    if (o.mode !== 'all') o.mode = 'any';
    if (o.disp !== 'sym') o.disp = 'num';
    o.count = [0, 10, 20].includes(+o.count) ? +o.count : 20;
    o.lines = Array.isArray(o.lines) ? ALL.filter((l) => o.lines.includes(l)) : ALL.slice();
    o.shared = !!o.shared;
    o.kana = !!o.kana;
    o.weak = !!o.weak;
    return o;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ settings, stats, session })); } catch (e) { /* 保存できない環境でも遊べる */ }
  }
  function valid(s) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.order) || !s.order.length || !Array.isArray(s.results)) return false;
    if (!s.cfg || !s.order.every((id) => Q.GMAP[id]) || !s.results.every((x) => x && Q.GMAP[x.id])) return false;
    if (s.t1) return true;
    const r = s.round;
    return !!(r && Q.GMAP[r.id] && Array.isArray(r.cands) && r.cands.every((id) => Q.GMAP[id]) && Array.isArray(r.found) && Array.isArray(r.log));
  }

  // ---- 表示部品 ----
  function badge(st, num) {
    const L = Q.LINE[st.line];
    const sym = st.line;
    const label = `${L.name} ${num ? sym + st.no : sym}`;
    return `<span class="bd${num ? '' : ' sym'}" style="--c:${L.color}" role="img" aria-label="${esc(label)}"><b>${sym}</b>${num ? `<i>${st.no}</i>` : ''}</span>`;
  }
  const badgesOf = (g, num) => g.badges.map((st) => badge(st, num)).join('');
  const stripeOf = (g) => g.badges.map((st) => `<i style="background:${Q.LINE[st.line].color}"></i>`).join('');
  const namesOf = (g) => g.names.map((n) => n.name).join('・');
  const kanasOf = (g) => g.names.map((n) => n.kana).join('・');
  function noteOf(g) {
    if (g.note) return g.note;
    if (g.shared) return g.sig === 'YF' ? '有楽町線と副都心線が共用する駅です。' : '南北線と三田線が共用する駅です。';
    return '';
  }
  function card(g, hide) {
    const st = stats[g.id];
    const note = noteOf(g);
    return `<article class="card${hide ? ' hide' : ''}"${hide ? ' tabindex="0" role="button" aria-label="タップで駅名を表示"' : ''}>
      <div class="mini">${badgesOf(g, true)}</div>
      <h3>${esc(namesOf(g))}</h3>
      <p class="yomi">${esc(kanasOf(g))}</p>
      ${note ? `<p class="note">${esc(note)}</p>` : ''}
      ${st ? `<p class="stat">正解 ${st.c} / ${st.n} 回${st.l === 0 ? '・前回まちがえた' : ''}</p>` : ''}
    </article>`;
  }
  const clock = (ms) => {
    const t = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };

  // ---- クイズの進行 ----
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function newSession(ids) {
    const order = shuffle(ids ? ids.slice() : Q.pool(settings, stats).map((g) => g.id));
    if (!ids && settings.count) order.splice(settings.count);
    lastOut = null;
    badgeKey = '';
    if (!order.length) { session = null; save(); return false; }
    const cfg = { mode: settings.mode, disp: settings.disp };
    session = { cfg, order, idx: 0, results: [], round: Q.newRound(order[0], cfg.disp === 'sym'), t0: Date.now(), t1: 0 };
    save();
    return true;
  }
  function act() {
    const now = Date.now();
    if (now - lastAct < 150) return; // Enter とフォーム送信の二重実行よけ
    lastAct = now;
    const s = session;
    if (!s || s.t1) return;
    const r = s.round;
    if (r.done) { next(); return; }
    const inp = $('ans');
    if (!inp.value.trim()) {
      lastOut = null;
      $('fb').innerHTML = '<span>駅名を入力してください。わからないときは「わからない」を押します。</span>';
      inp.focus();
      return;
    }
    const out = Q.answer(r, inp.value, { mode: s.cfg.mode, kana: settings.kana });
    lastOut = out;
    if (out.kind === 'unknown' || out.kind === 'kana') inp.select();
    else inp.value = '';
    if (r.done) settle(); else save();
    renderQuiz();
    pulse(out.kind);
    inp.focus();
  }
  function settle() {
    const s = session;
    const r = s.round;
    s.results.push({ id: r.id, ok: r.ok, show: Q.revealId(r) });
    const st = stats[r.id] || (stats[r.id] = { n: 0, c: 0, l: 0 });
    st.n += 1;
    if (r.ok) st.c += 1;
    st.l = r.ok ? 1 : 0;
    save();
  }
  function giveUp() {
    const s = session;
    if (!s || s.t1 || s.round.done) return;
    Q.pass(s.round);
    lastOut = null;
    settle();
    $('ans').value = '';
    renderQuiz();
    pulse('ng');
    $('ans').focus();
  }
  function next() {
    const s = session;
    s.idx += 1;
    lastOut = null;
    if (s.idx >= s.order.length) { s.t1 = Date.now(); s.round = null; }
    else s.round = Q.newRound(s.order[s.idx], s.cfg.disp === 'sym');
    save();
    renderQuiz();
    if (s.t1) toTop();
    else $('ans').focus();
  }
  // 画面の先頭へ（広い画面ではゲーム部分が独自にスクロールする）
  function toTop() {
    window.scrollTo(0, 0);
    $('game').scrollTop = 0;
  }
  function quit() {
    const s = session;
    if (!s || s.t1) return;
    const now = Date.now();
    if (now - quitAt > 3000) {
      quitAt = now;
      $('quit').textContent = 'もう一度押すと終了';
      setTimeout(() => { if (Date.now() - quitAt >= 3000) $('quit').textContent = '終了'; }, 3100);
      return;
    }
    quitAt = 0;
    $('quit').textContent = '終了';
    if (!s.results.length) { location.hash = '#setup'; return; }
    s.order = s.order.slice(0, s.results.length);
    s.t1 = now;
    s.round = null;
    save();
    renderQuiz();
  }
  function pulse(kind) {
    const el = $('sign');
    el.classList.remove('good', 'bad');
    void el.offsetWidth;
    if (kind === 'ok' || kind === 'part') el.classList.add('good');
    if (kind === 'ng') el.classList.add('bad');
  }

  // ---- クイズの描画 ----
  function askHTML(r) {
    const n = r.cands.length;
    return `<p class="qm">？</p><p class="ask">${n > 1 ? `この記号の組み合わせの駅は${n}つ。どれを答えても正解` : 'この乗換駅は？'}</p>`;
  }
  function slotsHTML(r) {
    const lv = Q.live(r);
    const sizes = [...new Set(lv.map((id) => Q.GMAP[id].names.length))];
    const total = sizes.length === 1 ? sizes[0] : 0;
    const ref = Q.GMAP[r.hit || lv[0] || r.id];
    const got = r.found.map((k) => (ref.names.find((n) => n.key === k) || { name: k }).name);
    let h = got.map((n) => `<span class="slot on">${esc(n)}</span>`).join('');
    for (let i = got.length; i < Math.max(total, got.length + 1); i++) h += '<span class="slot">？</span>';
    let ask = total > 1 ? `駅名をすべて答えてください（${total}駅）` : '駅名を答えてください';
    if (!total) ask = '駅名をすべて答えてください';
    if (got.length && total) ask = `あと${total - got.length}駅`;
    if (r.cands.length > 1 && !got.length) ask += `。この記号の組み合わせの駅は${r.cands.length}つあります`;
    return `<div class="slots">${h}</div><p class="ask">${ask}</p>`;
  }
  function revealHTML(g, r) {
    const all = session.cfg.mode === 'all';
    const multi = g.names.length > 1;
    return `<div class="rv">${g.names.map((n) => {
      const cls = all && multi ? (r.found.includes(n.key) ? ' got' : ' miss') : '';
      const mini = multi ? `<span class="mini">${g.badges.filter((b) => n.codes.includes(b.code)).map((b) => badge(b, true)).join('')}</span>` : '';
      return `<div class="st${cls}">${mini}<span class="nmtx"><span class="kj">${esc(n.name)}</span><span class="kn">${esc(n.kana)}</span></span></div>`;
    }).join('')}</div>`;
  }
  function fbHTML(r, out) {
    if (r.done) {
      const g = Q.GMAP[Q.revealId(r)];
      let h = r.ok ? '<b class="ok">○ 正解</b>' : r.how === 'pass' ? '<b class="ng">答えはこちら</b>' : '<b class="ng">× 不正解</b>';
      if (!r.ok && r.bad.length) h += `<span>「${esc(r.bad.join('・'))}」ではありません</span>`;
      const others = r.cands.filter((id) => id !== g.id).map((id) => namesOf(Q.GMAP[id]));
      if (others.length) h += `<span class="sub">同じ記号の組み合わせ：${esc(others.join('、'))}</span>`;
      const note = noteOf(g);
      if (note) h += `<span class="sub">${esc(note)}</span>`;
      return h;
    }
    if (!out) return '';
    const parts = [];
    if (out.good.length) parts.push(`<b class="ok">○ ${esc(out.good.join('・'))}</b>`);
    if (out.dup.length) parts.push(`<span>「${esc(out.dup.join('・'))}」は答え済みです</span>`);
    if (out.unknown.length) parts.push(`<span>「${esc(out.unknown.join('・'))}」は東京メトロ・都営地下鉄の駅名にありません（ミスにはなりません）</span>`);
    if (out.kana.length) parts.push('<span>漢字で入力してください（よみでの回答は設定でオンにできます）</span>');
    return parts.join('');
  }
  function renderQuiz() {
    const s = session;
    const fin = !!(s && s.t1);
    $('empty').hidden = !!s;
    $('play').hidden = !s || fin;
    $('result').hidden = !fin;
    $('dock').hidden = !s || fin;
    $('missed').hidden = !fin || s.results.every((x) => x.ok);
    renderHist();
    if (!s) return;
    if (fin) { renderResult(); return; }

    const r = s.round;
    const num = s.cfg.disp === 'num';
    const g = Q.GMAP[r.done ? Q.revealId(r) : r.id];
    const ok = s.results.filter((x) => x.ok).length;
    $('prog').textContent = `${s.idx + 1} / ${s.order.length}`;
    $('okN').textContent = ok;
    $('ngN').textContent = s.results.length - ok;
    $('meter').style.width = `${(s.results.length / s.order.length) * 100}%`;
    $('modeLabel').textContent = `${s.cfg.mode === 'all' ? 'すべての駅名' : 'どれか1駅'}・${num ? '記号＋番号' : '記号だけ'}`;

    const bh = badgesOf(g, num || r.done);
    const key = `${s.idx}|${bh}`;
    if (key !== badgeKey) {
      badgeKey = key;
      $('badges').innerHTML = bh;
      $('badges').dataset.n = g.badges.length;
      $('stripe').innerHTML = stripeOf(g);
    }
    $('nm').innerHTML = r.done ? revealHTML(g, r) : s.cfg.mode === 'all' ? slotsHTML(r) : askHTML(r);
    $('fb').innerHTML = fbHTML(r, lastOut);
    $('go').textContent = r.done ? (s.idx + 1 >= s.order.length ? '結果へ' : '次へ') : '回答';
    $('pass').hidden = r.done;
    $('ans').placeholder = r.done ? 'Enter で次へ' : s.cfg.mode === 'all' ? '駅名を1つずつ入力' : '駅名を入力';
  }
  function renderHist() {
    const items = session ? session.results.slice().reverse() : [];
    $('histList').innerHTML = items.map((x) => {
      const g = Q.GMAP[x.show || x.id];
      return `<li class="${x.ok ? 'o' : 'x'}"><span class="mk" aria-label="${x.ok ? '正解' : '不正解'}">${x.ok ? '○' : '×'}</span><span class="hb"><span class="mini">${badgesOf(g, false)}</span><span class="hn">${esc(namesOf(g))}</span></span></li>`;
    }).join('') || '<li class="none">答えた問題がここに並びます。</li>';
    if (items.length !== histN) { histN = items.length; $('hist').scrollTop = 0; } // 最新の記録を見せる
  }
  function renderResult() {
    const s = session;
    const n = s.results.length;
    const ok = s.results.filter((x) => x.ok).length;
    const miss = s.results.filter((x) => !x.ok);
    $('rOk').textContent = ok;
    $('rN').textContent = n;
    $('rRate').textContent = n ? `${Math.round((ok / n) * 100)}%` : '—';
    $('rTime').textContent = clock(s.t1 - s.t0);
    $('rDots').innerHTML = s.results.map((x) => `<i class="${x.ok ? 'o' : 'x'}" title="${esc(namesOf(Q.GMAP[x.show || x.id]))}"></i>`).join('');
    $('retryMiss').hidden = !miss.length;
    $('retryMiss').textContent = `まちがえた${miss.length}駅をもう一度`;
    $('missCards').innerHTML = miss.map((x) => card(Q.GMAP[x.show || x.id], false)).join('');
  }

  // ---- 一覧 ----
  const numOn = (g, l) => Math.min(...g.badges.filter((b) => b.line === l).map((b) => b.num));
  function renderList() {
    const q = $('q').value.trim();
    const hide = $('hideNames').checked;
    let gs = Q.GROUPS.slice();
    if (listLine) gs = gs.filter((g) => g.lines.includes(listLine)).sort((a, b) => numOn(a, listLine) - numOn(b, listLine));
    if (q) {
      const k = Q.nameKey(q);
      const kk = Q.kanaKey(q);
      gs = gs.filter((g) => g.names.some((n) => n.key.includes(k) || n.kana.includes(kk)));
    }
    $('listCount').textContent = `${gs.length} か所`;
    $('cards').innerHTML = gs.map((g) => card(g, hide)).join('') || '<p class="none">見つかりませんでした。</p>';
    $('lineChips').querySelectorAll('[data-l]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.l === listLine)));
  }

  // ---- 設定 ----
  function syncSetup() {
    $(`m-${settings.mode}`).checked = true;
    $(`d-${settings.disp}`).checked = true;
    $(`c-${settings.count}`).checked = true;
    Q.LINES.forEach((l) => { $(`ln-${l.id}`).checked = settings.lines.includes(l.id); });
    $('o-shared').checked = settings.shared;
    $('o-kana').checked = settings.kana;
    $('o-weak').checked = settings.weak;
    poolInfo();
  }
  function readSetup() {
    const pick = (name) => (document.querySelector(`input[name=${name}]:checked`) || {}).value;
    settings = fix({
      mode: pick('mode'), disp: pick('disp'), count: pick('count'),
      lines: Q.LINES.filter((l) => $(`ln-${l.id}`).checked).map((l) => l.id),
      shared: $('o-shared').checked, kana: $('o-kana').checked, weak: $('o-weak').checked,
    });
    save();
    poolInfo();
  }
  function poolInfo() {
    const p = Q.pool(settings, stats).length;
    const weak = Q.GROUPS.filter((g) => stats[g.id] && stats[g.id].l === 0).length;
    $('weakN').textContent = weak ? `いま ${weak} か所` : 'まだありません';
    const n = settings.count ? Math.min(settings.count, p) : p;
    $('poolInfo').innerHTML = p ? `出題対象 <b>${p}</b> か所から <b>${n}</b> 問` : '出題できる乗換駅がありません。路線や条件を見直してください。';
    $('start').disabled = !p;
  }
  function setLines(ids) {
    Q.LINES.forEach((l) => { $(`ln-${l.id}`).checked = ids.includes(l.id); });
    readSetup();
  }

  // ---- 画面切り替え ----
  function route() {
    let v = location.hash.slice(1);
    if (!VIEWS.includes(v)) v = 'quiz';
    if (view && v !== view) window.scrollTo(0, 0);
    view = v;
    VIEWS.forEach((x) => {
      $(`v-${x}`).hidden = x !== v;
      if (x === v) $(`t-${x}`).setAttribute('aria-current', 'page');
      else $(`t-${x}`).removeAttribute('aria-current');
    });
    if (v === 'quiz') renderQuiz();
    if (v === 'list') renderList();
    if (v === 'setup') syncSetup();
  }

  // ---- 組み立て ----
  function build() {
    const bar = Q.LINES.map((l) => `<i style="background:${l.color}"></i>`).join('');
    $('lineBar').innerHTML = bar;
    $('rStripe').innerHTML = bar;
    const step = 100 / Q.LINES.length;
    $('logo').style.background = `conic-gradient(${Q.LINES.map((l, i) => `${l.color} ${(i * step).toFixed(2)}% ${((i + 1) * step).toFixed(2)}%`).join(',')})`;
    $('allN').textContent = Q.GROUPS.length;
    $('lineChips').innerHTML = '<button type="button" class="chip" data-l="">すべて</button>' + Q.LINES.map((l) =>
      `<button type="button" class="chip" data-l="${l.id}"><span class="bd sym" style="--c:${l.color}"><b>${l.id}</b></span>${esc(l.name)}</button>`).join('');
    $('lineChecks').innerHTML = Q.LINES.map((l) =>
      `<label class="lchk"><input type="checkbox" id="ln-${l.id}" value="${l.id}"><span><span class="bd sym" style="--c:${l.color}"><b>${l.id}</b></span>${esc(l.name)}</span></label>`).join('');
  }

  function bind() {
    const ans = $('ans');
    ans.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; // 変換確定の Enter は無視
      e.preventDefault();
      act();
    });
    $('dock').addEventListener('submit', (e) => { e.preventDefault(); act(); });
    $('go').addEventListener('click', act);
    $('pass').addEventListener('click', giveUp);
    $('quit').addEventListener('click', quit);
    $('retryMiss').addEventListener('click', () => {
      const ids = session ? session.results.filter((x) => !x.ok).map((x) => x.id) : [];
      if (ids.length && newSession(ids)) { renderQuiz(); toTop(); ans.focus(); }
    });
    $('again').addEventListener('click', () => { newSession(); renderQuiz(); toTop(); ans.focus(); });

    $('q').addEventListener('input', renderList);
    $('hideNames').addEventListener('change', renderList);
    $('lineChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-l]');
      if (!b) return;
      listLine = b.dataset.l;
      renderList();
    });
    const peek = (e) => {
      const c = e.target.closest('.card.hide');
      if (c) c.classList.toggle('peek');
    };
    $('cards').addEventListener('click', peek);
    $('cards').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); peek(e); }
    });

    $('v-setup').addEventListener('change', (e) => { if (e.target.matches('input')) readSetup(); });
    $('selAll').addEventListener('click', () => setLines(ALL));
    $('selMetro').addEventListener('click', () => setLines(Q.LINES.filter((l) => l.op === '東京メトロ').map((l) => l.id)));
    $('selToei').addEventListener('click', () => setLines(Q.LINES.filter((l) => l.op === '都営').map((l) => l.id)));
    $('start').addEventListener('click', () => {
      readSetup();
      if (!newSession()) return;
      if (location.hash === '#quiz') route(); else location.hash = '#quiz';
      ans.focus();
    });
    $('resetStats').addEventListener('click', () => {
      const now = Date.now();
      if (now - resetAt > 4000) {
        resetAt = now;
        $('resetStats').textContent = 'もう一度押すと消えます';
        setTimeout(() => { if (Date.now() - resetAt >= 4000) $('resetStats').textContent = '学習記録を消す'; }, 4100);
        return;
      }
      resetAt = 0;
      stats = {};
      settings.weak = false;
      save();
      $('resetStats').textContent = '消しました';
      syncSetup();
    });
    addEventListener('hashchange', route);
  }

  function start(data) {
    data = data && typeof data === 'object' ? data : {};
    if (data.settings) settings = fix(data.settings);
    if (data.stats && typeof data.stats === 'object') stats = data.stats;
    const prev = 'session' in data ? data.session : store.session;
    session = valid(prev) ? prev : null;
    if (!session) newSession();
    build();
    bind();
    if (typeof data.input === 'string') $('ans').value = data.input;
    if (typeof data.listLine === 'string' && (data.listLine === '' || ALL.includes(data.listLine))) listLine = data.listLine;
    if (typeof data.q === 'string') $('q').value = data.q;
    if (typeof data.hide === 'boolean') $('hideNames').checked = data.hide;
    route();
    if (!$('v-quiz').hidden && session && !session.t1) $('ans').focus({ preventScroll: true });
  }

  window.claude?.hot?.snapshot?.(() => ({
    settings, stats, session, listLine,
    input: $('ans').value, q: $('q').value, hide: $('hideNames').checked,
  }));
  if (window.claude?.hot?.ready) window.claude.hot.ready(start);
  else start(window.claude?.hot?.data ?? {});
}
