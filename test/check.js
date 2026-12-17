// データと判定ロジックのチェック: node test/check.js
const path = require('path');
const dir = process.argv[2] || path.join(__dirname, '..');
const Q = require(path.join(dir, 'quiz.js'));
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('NG:', m); } };

// 1. 路線ごとの駅数
const expect = { G: 19, M: 25, Mb: 3, H: 22, T: 23, C: 20, Y: 24, Z: 14, N: 19, F: 16, A: 20, I: 27, S: 21, E: 38 };
for (const [l, n] of Object.entries(expect)) {
  const c = Object.values(Q.ST).filter((s) => s.line === l).length;
  ok(c === n, `${l} の駅数 ${c} != ${n}`);
}

// 2. 駅番号の抜き取りチェック
const spot = {
  G05: '赤坂見附', G07: '虎ノ門', G15: '上野広小路', M06: '中野坂上', M08: '新宿', M19: '淡路町', M25: '池袋',
  Mb03: '方南町', Mb05: '中野新橋', H04: '六本木', H06: '虎ノ門ヒルズ', H07: '霞ケ関', H11: '築地', H14: '人形町', H16: '秋葉原', H17: '仲御徒町', H22: '北千住',
  T06: '飯田橋', T11: '茅場町', T12: '門前仲町', T23: '西船橋', C03: '明治神宮前', C12: '新御茶ノ水', C18: '北千住', C20: '北綾瀬',
  Y08: '要町', Y14: '市ケ谷', Y18: '有楽町', Y19: '銀座一丁目', Y20: '新富町', Y21: '月島', Y24: '新木場',
  Z10: '水天宮前', Z11: '清澄白河', Z12: '住吉', Z14: '押上', N04: '麻布十番', N06: '溜池山王', N11: '後楽園', N19: '赤羽岩淵',
  F12: '東新宿', F13: '新宿三丁目', F15: '明治神宮前', F16: '渋谷', A08: '三田', A09: '大門', A11: '東銀座', A15: '東日本橋', A17: '蔵前', A20: '押上',
  I04: '三田', I08: '日比谷', I10: '神保町', I12: '春日', I27: '西高島平', S01: '新宿', S04: '市ケ谷', S07: '小川町', S08: '岩本町', S09: '馬喰横山', S13: '住吉', S21: '本八幡',
  E01: '新宿西口', E02: '東新宿', E07: '春日', E09: '上野御徒町', E11: '蔵前', E20: '大門', E27: '新宿', E28: '都庁前', E30: '中野坂上', E38: '光が丘',
};
for (const [c, n] of Object.entries(spot)) ok(Q.ST[c] && Q.ST[c].name === n, `${c} は ${n} のはず（${Q.ST[c] && Q.ST[c].name}）`);

// 3. 乗換駅の整合性
const owner = {};
for (const g of Q.GROUPS) {
  for (const n of g.names) ok(n.codes.length > 0, `${g.id}: 「${n.name}」に該当する駅番号がない`);
  const covered = g.names.flatMap((n) => n.codes);
  ok(covered.length === g.codes.length, `${g.id}: 駅名と駅番号が対応しない`);
  for (const c of g.codes) { ok(!owner[c], `${c} が2つの乗換駅に入っている`); owner[c] = g.id; }
  ok(g.lines.length >= 2, `${g.id}: 路線が2つ未満`);
}
// 同じ駅名が別々の乗換駅に分かれるのは新宿だけ（丸ノ内線の新宿と都営の新宿は乗換駅ではない）
const byKey = {};
for (const s of Object.values(Q.ST)) (byKey[s.key] ||= []).push(s.code);
for (const [k, codes] of Object.entries(byKey)) {
  if (codes.length < 2) continue;
  const gs = [...new Set(codes.map((c) => owner[c] || '-'))];
  ok(gs.length === 1 || k === '新宿', `同名の駅 ${k}（${codes.join(',')}）が別々の乗換駅に分かれている`);
}
// 別の駅名が同じよみになっていないか
const byKana = {};
for (const s of Object.values(Q.ST)) (byKana[s.kana] ||= new Set()).add(s.key);
for (const [k, set] of Object.entries(byKana)) ok(set.size === 1, `よみ ${k} が複数の駅名に対応: ${[...set]}`);

console.log('乗換駅', Q.GROUPS.length, '（うち共用駅', Q.GROUPS.filter((g) => g.shared).length + '）', '駅', Object.keys(Q.ST).length);
const bySig = {};
for (const g of Q.GROUPS) (bySig[g.sig] ||= []).push(g.names.map((n) => n.name).join('・'));
for (const [s, l] of Object.entries(bySig)) if (l.length > 1) console.log('記号だけだと区別できない', s, ':', l.join(' / '));

// 4. 判定
function play(id, sym, mode, inputs, kana = true) {
  const r = Q.newRound(id, sym);
  const kinds = inputs.map((t) => Q.answer(r, t, { mode, kana }).kind);
  return { r, k: kinds.join(',') };
}
const cases = [
  ['M15', false, 'any', ['霞が関'], 'ok'],
  ['M15', false, 'any', ['霞ヶ関駅'], 'ok'],
  ['M15', false, 'any', ['かすみがせき'], 'ok'],
  ['M15', false, 'any', ['カスミガセキ'], 'ok'],
  ['M15', false, 'any', ['かすみがせき'], 'kana', false],
  ['M19', false, 'any', ['小川町駅'], 'ok'],
  ['M19', false, 'any', ['新御茶の水'], 'ok'],
  ['M19', false, 'all', ['新御茶ノ水', '淡路町', '小川町'], 'part,part,ok'],
  ['M19', false, 'all', ['新御茶ノ水・淡路町、小川町'], 'ok'],
  ['M19', false, 'all', ['淡路町', '淡路町', '神田'], 'part,dup,ng'],
  ['M19', false, 'all', ['あわじ', '淡路町'], 'unknown,part'],
  ['G08', true, 'any', ['浅草'], 'ok'],
  ['G08', false, 'any', ['浅草'], 'ng'],
  ['G08', false, 'any', ['御徒町'], 'unknown'],
  ['G15', false, 'any', ['御徒町', '仲御徒町'], 'unknown,ok'],
  ['S01', false, 'any', ['新宿'], 'ok'],
  ['S01', false, 'any', ['新宿西口'], 'ng'],
  ['M08', false, 'all', ['新宿', '新宿西口'], 'part,ok'],
  ['M12', false, 'any', ['四谷'], 'ok'],
  ['Y14', false, 'any', ['市ヶ谷'], 'ok'],
  ['C03', false, 'any', ['明治神宮前〈原宿〉'], 'ok'],
  ['Z14', false, 'any', ['押上（スカイツリー前）'], 'ok'],
  ['G07', false, 'all', ['とらのもん', 'トラノモンヒルズ'], 'part,ok'],
  ['G07', false, 'any', ['虎の門'], 'ok'],
  ['Y07', true, 'any', ['要町'], 'ok'],
  ['Y07', false, 'any', ['要町'], 'ng'],
  ['M06', true, 'all', ['新宿', '新宿西口'], 'part,ok'],
  ['M06', true, 'all', ['本郷三丁目'], 'ok'],
  ['F10', false, 'any', [''], 'unknown'],
  ['G09', false, 'all', ['銀座一丁目', '銀座'], 'part,ok'],
  ['F12', false, 'any', ['新宿 三丁目'], 'ng'],
  ['M09', false, 'any', ['新宿 三丁目'], 'ok'],
  ['H14', false, 'all', ['人形町 水天宮前'], 'ok'],
];
for (const [id, sym, mode, inputs, want, kana] of cases) {
  const t = play(id, sym, mode, inputs, kana !== false);
  ok(t.k === want, `${id} ${sym ? '記号' : '番号'} ${mode} ${JSON.stringify(inputs)} → ${t.k}（期待 ${want}）`);
}
// 記号だけで別の候補を答えたら、その駅を答えとして表示する
{ const r = Q.newRound('G08', true); Q.answer(r, '浅草', { mode: 'any', kana: true }); ok(Q.revealId(r) === 'G19', '別の候補を答えたときの表示'); }
{ const r = Q.newRound('G08', true); Q.answer(r, '上野', { mode: 'any', kana: true }); ok(Q.revealId(r) === 'G08' && !r.ok, '不正解のときの表示'); }

console.log(fail ? `${fail} 件の失敗` : 'すべてOK');
process.exit(fail ? 1 : 0);
