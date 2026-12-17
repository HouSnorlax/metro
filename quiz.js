/*
 * 地下鉄乗換駅クイズ — 判定ロジック（画面に依存しない部分。ブラウザでも Node でも動く）
 */
var Quiz = (function (D) {
  'use strict';

  var LINES = D.lines.map(function (l, i) {
    return { id: l[0], name: l[1], color: l[2], op: l[3], order: i };
  });
  var LINE = {};
  LINES.forEach(function (l) { LINE[l.id] = l; });
  LINE.Mb = { id: 'Mb', name: '丸ノ内線（方南町支線）', color: LINE.M.color, op: LINE.M.op, order: LINE.M.order, base: 'M' };

  // ---- 表記ゆれの吸収 ----
  function toHira(s) {
    return s.replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  }
  // 全角半角をそろえ、空白・カッコ書き（副駅名など）・末尾の「駅」を取る
  function clean(s) {
    return String(s == null ? '' : s).normalize('NFKC')
      .replace(/[〈<(「『【\[][^〈<(「『【\[〉>)」』】\]]*[〉>)」』】\]]/g, '')
      .replace(/[\s〈〉<>()「」『』【】\[\]]/g, '')
      .replace(/駅$/, '');
  }
  // 駅名の比較用：ケ・ヶ・が を同一視し、カタカナはひらがなに（ノ→の など）
  function nameKey(s) { return toHira(clean(s).replace(/[ヶヵケ]/g, 'が')); }
  // よみの比較用
  function kanaKey(s) { return toHira(clean(s)); }

  // ---- 駅 ----
  var ST = {}, BY = {}, BYK = {}, ALIAS = {};
  function push(map, k, v) { (map[k] || (map[k] = [])).push(v); }

  Object.keys(D.stations).forEach(function (lid) {
    var start = (D.starts && D.starts[lid]) || 1;
    D.stations[lid].trim().split(/\s+/).forEach(function (pair, i) {
      var p = pair.split(':');
      var num = start + i;
      var no = (num < 10 ? '0' : '') + num;
      var s = { code: lid + no, line: lid, num: num, no: no, name: p[0], kana: p[1], key: nameKey(p[0]) };
      ST[s.code] = s;
      push(BY, s.key, s.code);
      push(BYK, s.kana, s.code);
    });
  });
  Object.keys(D.aliases || {}).forEach(function (a) { ALIAS[nameKey(a)] = nameKey(D.aliases[a]); });

  // ---- 乗換駅 ----
  var GROUPS = D.groups.map(function (g) {
    var codes = g[1].split(' ');
    var badges = codes.map(function (c) {
      if (!ST[c]) throw new Error('駅番号が見つかりません: ' + c);
      return ST[c];
    }).sort(function (a, b) {
      return LINE[a.line].order - LINE[b.line].order || a.num - b.num;
    });
    var names = g[0].split('・').map(function (n) {
      var k = nameKey(n);
      var mem = badges.filter(function (s) { return s.key === k; });
      return { name: n, key: k, kana: mem.length ? mem[0].kana : '', codes: mem.map(function (s) { return s.code; }) };
    });
    var lines = [];
    badges.forEach(function (s) {
      var b = LINE[s.line].base || s.line;
      if (lines.indexOf(b) < 0) lines.push(b);
    });
    return {
      id: codes[0], codes: codes, badges: badges, names: names, lines: lines,
      sig: lines.join(''), shared: !!g[2], note: (D.notes && D.notes[codes[0]]) || ''
    };
  });
  var GMAP = {};
  GROUPS.forEach(function (g) { GMAP[g.id] = g; });

  // ---- 入力 → 駅 ----
  function lookup(text) {
    var k = nameKey(text);
    if (!k) return null;
    var codes = BY[k] || (ALIAS[k] && BY[ALIAS[k]]);
    if (codes) return { text: text, codes: codes, kana: false };
    codes = BYK[kanaKey(text)];
    return { text: text, codes: codes || [], kana: !!codes };
  }
  // 入力全体が1つの駅名ならそれを、違えば 、・/ 空白 などで区切って複数の駅名として読む
  function tokenize(raw) {
    var whole = String(raw == null ? '' : raw).trim();
    if (!whole) return [];
    var w = lookup(whole);
    if (w && w.codes.length) return [w];
    return whole.split(/[\s、,，・･／\/]+/).map(function (t) { return lookup(t); }).filter(Boolean);
  }

  // ---- 1問ぶんの状態 ----
  // sym（記号だけ表示）のときは、路線の組み合わせが同じ乗換駅すべてを正解候補にする
  function newRound(id, sym) {
    var g = GMAP[id];
    var cands = [id];
    if (sym) GROUPS.forEach(function (x) { if (x.sig === g.sig && x.id !== id) cands.push(x.id); });
    return { id: id, cands: cands, found: [], bad: [], log: [], done: false, ok: false, how: '', hit: '' };
  }
  function hasKey(g, key) { return g.names.some(function (n) { return n.key === key; }); }
  // これまでに答えた駅名と矛盾しない候補
  function live(r) {
    return r.cands.filter(function (id) {
      var g = GMAP[id];
      return r.found.every(function (k) { return hasKey(g, k); });
    });
  }
  function complete(r) {
    var ids = live(r).filter(function (id) {
      return GMAP[id].names.every(function (n) { return r.found.indexOf(n.key) >= 0; });
    });
    if (ids.length) r.hit = ids[0];
    return ids.length > 0;
  }

  // opt: { mode: 'any' | 'all', kana: よみでの回答を認めるか }
  // kind: ok（正解で終了）/ ng（不正解で終了）/ part（一部正解）/ dup（答え済み）/ kana / unknown（駅名でない）
  function answer(r, raw, opt) {
    var out = { kind: '', good: [], bad: [], dup: [], unknown: [], kana: [] };
    if (r.done) { out.kind = 'done'; return out; }
    tokenize(raw).forEach(function (t) {
      if (!t.codes.length) { out.unknown.push(t.text); return; }
      if (t.kana && !opt.kana) { out.kana.push(t.text); return; }
      var hit = null, hitId = '';
      live(r).some(function (id) {
        var n = GMAP[id].names.filter(function (n) {
          return n.codes.some(function (c) { return t.codes.indexOf(c) >= 0; });
        })[0];
        if (n) { hit = n; hitId = id; }
        return !!n;
      });
      if (!hit) { out.bad.push(t.text); return; }
      if (r.found.indexOf(hit.key) >= 0) { out.dup.push(hit.name); return; }
      r.found.push(hit.key);
      r.hit = hitId;
      out.good.push(hit.name);
    });

    if (out.bad.length) {
      r.done = true; r.ok = false; r.how = 'wrong'; r.bad = out.bad.slice(); out.kind = 'ng';
    } else if (opt.mode !== 'all' && (out.good.length || out.dup.length)) {
      r.done = true; r.ok = true; r.how = 'answer'; out.kind = 'ok';
    } else if (opt.mode === 'all' && out.good.length && complete(r)) {
      r.done = true; r.ok = true; r.how = 'answer'; out.kind = 'ok';
    } else {
      out.kind = out.good.length ? 'part' : out.dup.length ? 'dup' : out.kana.length ? 'kana' : 'unknown';
    }
    r.log.push({ t: String(raw).trim(), k: out.kind });
    return out;
  }

  function pass(r) {
    if (r.done) return;
    r.done = true; r.ok = false; r.how = 'pass';
    r.log.push({ t: '', k: 'pass' });
  }

  // 答えとして見せる乗換駅（記号だけ表示で別の候補を答えたときはそちら）
  function revealId(r) {
    return r.hit && (r.ok || r.found.length) ? r.hit : r.id;
  }

  // 出題対象
  function pool(s, stats) {
    stats = stats || {};
    return GROUPS.filter(function (g) {
      if (g.shared && !s.shared) return false;
      if (!g.lines.some(function (l) { return s.lines.indexOf(l) >= 0; })) return false;
      if (s.weak && !(stats[g.id] && stats[g.id].l === 0)) return false;
      return true;
    });
  }

  return {
    LINES: LINES, LINE: LINE, ST: ST, GROUPS: GROUPS, GMAP: GMAP,
    nameKey: nameKey, kanaKey: kanaKey, lookup: lookup, tokenize: tokenize,
    newRound: newRound, live: live, answer: answer, pass: pass, revealId: revealId, pool: pool
  };
})(typeof METRO_DATA !== 'undefined' ? METRO_DATA : require('./data.js'));

if (typeof module !== 'undefined' && module.exports) module.exports = Quiz;
