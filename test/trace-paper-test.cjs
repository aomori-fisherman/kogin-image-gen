/* trace-paper-test.cjs
   trace-paper.js（R10 用紙=A4モード）の純関数を Node で検証。
   ねらい: 「マス目 3/4/5mm を選んだら、A4に入るマス数が実寸計算と一致すること」を機械で押さえる。
   期待値はテスト側で A4 から独立に計算する（実装の定数をそのまま持ってきて自己参照にしない）。 */
'use strict';
const P = require('../js/trace-paper.js');

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } }

// テスト側で独立に立てる A4 の実寸計算（mm）
const A4W = 210, A4H = 297, MARGIN = 10, SAFETY = 2;
const HEAD = 8, AXIS_L = 6, AXIS_T = 4, LEGEND = 14;
function expectFit(mm, aspect, orientation) {
  const pw = orientation === 'landscape' ? A4H : A4W;
  const ph = orientation === 'landscape' ? A4W : A4H;
  const sw = pw - MARGIN * 2 - SAFETY;
  const sh = ph - MARGIN * 2 - SAFETY;
  const aw = sw - AXIS_L;
  const ah = sh - HEAD - AXIS_T - LEGEND;
  return { cols: Math.floor(aw / mm), rows: Math.floor(ah / (mm * aspect)), aw, ah, sw, sh };
}

// 1. A4縦・マス3/4/5/6/8mm のマス数が実寸計算と一致
(() => {
  [3, 4, 5, 6, 8].forEach((mm) => {
    const f = P.fitGrid(mm, 1.0, 'portrait');
    const e = expectFit(mm, 1.0, 'portrait');
    assert(f.cols === e.cols, 'portrait ' + mm + 'mm cols ' + f.cols + ' === ' + e.cols);
    assert(f.rows === e.rows, 'portrait ' + mm + 'mm rows ' + f.rows + ' === ' + e.rows);
    // 方眼の実寸は方眼領域に収まる。もう1マス増やすと必ずはみ出す（＝取りこぼしなく最大まで詰めている）
    assert(f.gridMM.w <= e.aw + 1e-9, 'portrait ' + mm + 'mm gridMM.w fits area (' + f.gridMM.w + '<=' + e.aw + ')');
    assert(f.gridMM.h <= e.ah + 1e-9, 'portrait ' + mm + 'mm gridMM.h fits area (' + f.gridMM.h + '<=' + e.ah + ')');
    assert((f.cols + 1) * mm > e.aw, 'portrait ' + mm + 'mm cols is maximal');
    assert((f.rows + 1) * mm > e.ah, 'portrait ' + mm + 'mm rows is maximal');
    // 紙そのもの（A4 210×297）を超えない
    assert(f.gridMM.w < A4W && f.gridMM.h < A4H, 'portrait ' + mm + 'mm grid inside A4');
  });
})();

// 2. A4横（landscape）— 縦横が入れ替わる
(() => {
  [3, 4, 5].forEach((mm) => {
    const f = P.fitGrid(mm, 1.0, 'landscape');
    const e = expectFit(mm, 1.0, 'landscape');
    assert(f.cols === e.cols, 'landscape ' + mm + 'mm cols ' + f.cols + ' === ' + e.cols);
    assert(f.rows === e.rows, 'landscape ' + mm + 'mm rows ' + f.rows + ' === ' + e.rows);
    assert(f.orientation === 'landscape', 'landscape orientation kept');
  });
  const p5 = P.fitGrid(5, 1.0, 'portrait'), l5 = P.fitGrid(5, 1.0, 'landscape');
  assert(l5.cols > p5.cols && l5.rows < p5.rows, 'landscape is wider and shorter than portrait');
  assert(P.paperSize('landscape').w === 297 && P.paperSize('landscape').h === 210, 'landscape paper 297x210');
  assert(P.paperSize('portrait').w === 210 && P.paperSize('portrait').h === 297, 'portrait paper 210x297');
})();

// 3. 具体値の固定（回帰検知用・上の独立計算と二重で押さえる）
(() => {
  const t = [
    [3, 'portrait', 60, 83], [4, 'portrait', 45, 62], [5, 'portrait', 36, 49], [6, 'portrait', 30, 41],
    [5, 'landscape', 53, 32], [4, 'landscape', 67, 40]
  ];
  t.forEach((row) => {
    const f = P.fitGrid(row[0], 1.0, row[1]);
    assert(f.cols === row[2] && f.rows === row[3],
      'fixed ' + row[1] + ' ' + row[0] + 'mm -> ' + f.cols + 'x' + f.rows + ' (expect ' + row[2] + 'x' + row[3] + ')');
  });
})();

// 4. cellAspect（縦長のマス）は行数だけ減らす
(() => {
  const a1 = P.fitGrid(5, 1.0, 'portrait');
  const a12 = P.fitGrid(5, 1.2, 'portrait');
  assert(a12.cols === a1.cols, 'aspect does not change cols');
  assert(a12.rows < a1.rows, 'aspect 1.2 reduces rows (' + a12.rows + ' < ' + a1.rows + ')');
  assert(Math.abs(a12.cellH - 6) < 1e-9, 'cellH = 5mm * 1.2 = 6mm');
  const e = expectFit(5, 1.2, 'portrait');
  assert(a12.rows === e.rows, 'aspect rows matches independent calc');
})();

// 5. 入力のクランプ（極端値・不正値でも壊れない）
(() => {
  assert(P.fitGrid(0, 1, 'portrait').cellMM === 5, '0mm（不正値）-> 5mm default');
  assert(P.fitGrid(0.5, 1, 'portrait').cellMM === P.MM_MIN, '0.5mm -> MM_MIN clamp');
  assert(P.fitGrid(999, 1, 'portrait').cellMM === P.MM_MAX, '999mm -> MM_MAX');
  assert(P.fitGrid(NaN, 1, 'portrait').cellMM === 5, 'NaN -> 5mm default');
  assert(P.fitGrid(5, 0, 'portrait').cellAspect === 1, 'aspect 0 -> 1');
  const big = P.fitGrid(P.MM_MAX, 1, 'portrait');
  assert(big.cols >= 3 && big.rows >= 3, 'huge cell still >= 3 cells (grid min)');
  const tiny = P.fitGrid(P.MM_MIN, 1, 'portrait');
  assert(tiny.cols <= 200 && tiny.rows <= 200, 'tiny cell clamped to grid max 200');
})();

// 6. fitsOnPage: 収まる/はみ出すの判定
(() => {
  const f = P.fitGrid(5, 1.0, 'portrait');   // 36x49
  assert(P.fitsOnPage(f.cols, f.rows, 5, 1.0, 'portrait').ok, 'exact fit is ok');
  assert(!P.fitsOnPage(f.cols + 1, f.rows, 5, 1.0, 'portrait').ok, '1 col over -> not ok');
  assert(!P.fitsOnPage(f.cols, f.rows + 1, 5, 1.0, 'portrait').ok, '1 row over -> not ok');
  const chk = P.fitsOnPage(80, 100, 5, 1.0, 'portrait');
  assert(!chk.ok && chk.maxCols === f.cols && chk.maxRows === f.rows, '80x100 @5mm does not fit; max reported');
  // 既定グリッド 80×100 が入るマス目の実寸（＝3mm では入らない・2mm なら入る）
  assert(!P.fitsOnPage(80, 100, 3, 1.0, 'portrait').ok, '80x100 @3mm portrait does not fit');
  assert(P.fitsOnPage(80, 100, 2, 1.0, 'portrait').ok, '80x100 @2mm portrait fits');
})();

// 7. fitSummary の文言（UIとテストで同じ関数を通す）
(() => {
  const f = P.fitGrid(5, 1.0, 'portrait');
  const s = P.fitSummary(f);
  assert(s.indexOf('A4たて') === 0, 'summary starts with A4たて (' + s + ')');
  assert(s.indexOf('マス 5mm') > 0 && s.indexOf(f.cols + '×' + f.rows + '目') > 0, 'summary contains mm and cells');
  assert(P.fitSummary(P.fitGrid(5, 1.0, 'landscape')).indexOf('A4よこ') === 0, 'landscape summary label');
})();

// 8. doc.paper の保存・読込・undo（用紙設定が図案と一緒に持ち回れる）
(() => {
  const S = require('../js/trace-state.js');
  const f = P.fitGrid(5, 1.0, 'portrait');
  const doc = S.newDoc(f.cols, f.rows, 1.0);
  assert(doc.paper === null, 'new doc has no paper by default (従来動作を変えない)');
  doc.paper = { cellMM: 5, orientation: 'portrait' };
  const back = S.deserialize(S.serialize(doc));
  assert(back.paper && back.paper.cellMM === 5 && back.paper.orientation === 'portrait', 'paper survives save/load');
  // 旧JSON（paper なし）は null に正規化されるだけで壊れない
  const old = JSON.parse(S.serialize(doc)); delete old.paper;
  assert(S.deserialize(JSON.stringify(old)).paper === null, 'old JSON without paper -> null (後方互換)');
  // undo で用紙設定も一緒に戻る（グリッドだけ戻って設定が残らない）
  const store = S.DocStore(doc);
  const cur = store.current();
  const resized = S.resizeGrid(cur, 20, 20);
  cur.grid = resized.doc.grid; cur.cells = resized.doc.cells; cur.breaks = resized.doc.breaks;
  cur.paper = { cellMM: 8, orientation: 'landscape' };
  store.commit('paper');
  store.undo();
  assert(store.current().paper.cellMM === 5 && store.current().paper.orientation === 'portrait', 'undo restores previous paper');
  assert(store.current().grid.w === f.cols, 'undo restores previous grid');
})();

console.log('\ntrace-paper-test: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
