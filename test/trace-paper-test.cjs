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

// ── R11 印刷倍率（既定100%＝実寸／本命=A4いっぱいフィット／紙は常にA4 1枚＝入らない分は切れる）──
// 倍率は「紙面の中の図案（方眼）だけ」にかかる＝紙面SVGは常に 188×275mm。

// 9. clampZoom: 不正値・範囲外の丸め（既定は必ず 1.0＝実寸）
(() => {
  assert(P.clampZoom(undefined) === 1, 'zoom undefined -> 1 (既定は実寸)');
  assert(P.clampZoom(null) === 1, 'zoom null -> 1');
  assert(P.clampZoom(NaN) === 1, 'zoom NaN -> 1');
  assert(P.clampZoom(0) === 1, 'zoom 0 -> 1');
  assert(P.clampZoom(-2) === 1, 'zoom negative -> 1');
  assert(P.clampZoom('1.5') === 1.5, 'zoom "1.5"（select の文字列）-> 1.5');
  assert(P.clampZoom(0.1) === P.ZOOM_MIN, 'zoom 0.1 -> ZOOM_MIN');
  assert(P.clampZoom(99) === P.ZOOM_MAX, 'zoom 99 -> ZOOM_MAX');
  assert(P.ZOOM_MIN === 0.5 && P.ZOOM_MAX >= 3, 'zoom range 50%〜（A4いっぱいで3倍以上になる図案があるので上限は広い）');
  assert(P.ZOOM_PRESETS.indexOf(1) >= 0, 'presets contain 100%');
})();

// 10. zoomPlan: 100% は R10 と同じ（実寸・切れない）
(() => {
  const f = P.fitGrid(5, 1.0, 'portrait');            // 36×49
  const pl = P.zoomPlan(f, f.cols, f.rows, 1);
  assert(pl.isReal && pl.pct === 100, '100% -> isReal');
  assert(pl.cols === f.cols && pl.rows === f.rows, '100%: 全マスが紙に出る');
  assert(!pl.cellsCut, '100%: 切れない');
  assert(pl.pageMM.w === f.sheet.w && pl.pageMM.h === f.sheet.h, '100%: 紙は紙面（188×275）');
  assert(pl.cellMM.w === 5 && pl.baseCellMM.w === 5, '100%: 紙の上のマスは 5mm のまま');
  assert(pl.gridMM.w === 180 && pl.gridMM.h === 245, '100%: 方眼の実寸 180×245mm');
})();

// 11. zoomPlan: 拡大すると1マスが大きくなり、紙に入るマス数が減る（テスト側で独立計算）
(() => {
  const f = P.fitGrid(5, 1.0, 'portrait');
  const AREA_W = 188 - 6, AREA_H = 275 - 8 - 4 - 14;   // 方眼を置ける面積（テスト側で独立に持つ）
  assert(AREA_W === 182 && AREA_H === 249, '方眼面積 182×249mm（独立計算）');
  [1.25, 1.5, 2, 3].forEach((z) => {
    const pl = P.zoomPlan(f, f.cols, f.rows, z);
    const expCols = Math.min(f.cols, Math.floor(AREA_W / (5 * z)));
    const expRows = Math.min(f.rows, Math.floor(AREA_H / (5 * z)));
    assert(pl.cols === expCols, 'zoom ' + z + ': cols ' + pl.cols + ' === ' + expCols);
    assert(pl.rows === expRows, 'zoom ' + z + ': rows ' + pl.rows + ' === ' + expRows);
    assert(pl.cellsCut, 'zoom ' + z + ': A4いっぱいの図案を更に拡大＝切れる');
    assert(Math.abs(pl.cellMM.w - 5 * z) < 1e-9, 'zoom ' + z + ': 紙の上のマス = 5mm×' + z);
    assert(pl.pageMM.w === 188 && pl.pageMM.h === 275, 'zoom ' + z + ': 紙（A4）は変わらない＝常に1枚');
    assert(pl.gridMM.w <= AREA_W + 1e-9 && pl.gridMM.h <= AREA_H + 1e-9, 'zoom ' + z + ': 方眼は面積を超えない（凡例に重ねない）');
  });
  // 固定値回帰（A4たて・5mm・36×49目）
  const p15 = P.zoomPlan(f, f.cols, f.rows, 1.5);
  assert(p15.cols === 24 && p15.rows === 33, '150%: 24×33目まで（実測固定値・いまは ' + p15.cols + '×' + p15.rows + '）');
  const p20 = P.zoomPlan(f, f.cols, f.rows, 2);
  assert(p20.cols === 18 && p20.rows === 24, '200%: 18×24目まで（いまは ' + p20.cols + '×' + p20.rows + '）');
})();

// 12. zoomPlan: 縮小は全部出る（切れない）／マスは小さくなる
(() => {
  const f = P.fitGrid(5, 1.0, 'portrait');
  [0.5, 0.75].forEach((z) => {
    const pl = P.zoomPlan(f, f.cols, f.rows, z);
    assert(pl.cols === f.cols && pl.rows === f.rows, 'zoom ' + z + ': 縮小は全マス出る');
    assert(!pl.cellsCut, 'zoom ' + z + ': 縮小は切れない');
    assert(Math.abs(pl.cellMM.w - 5 * z) < 1e-9, 'zoom ' + z + ': マスは 5mm×' + z);
    assert(!pl.isReal, 'zoom ' + z + ': 実寸ではない');
  });
})();

// 12b. fitZoom（A4いっぱい・R11の本命）: どんな図案でも「全部入る最大の倍率」を返す
(() => {
  const AREA_W = 182, AREA_H = 249;
  const cases = [
    // [cellMM, orientation, gridW, gridH]
    [5, 'portrait', 36, 49],   // A4いっぱいで作った図案（ほぼ等倍）
    [5, 'portrait', 12, 12],   // 小さい図案（大きく引き伸ばせる＝ハートFBの本丸）
    [5, 'portrait', 20, 30],
    [3, 'portrait', 20, 20],
    [5, 'landscape', 53, 32],
    [5, 'portrait', 60, 60],   // A4に入らない図案（縮小側のフィット）
    [8, 'portrait', 10, 40]    // 縦長（縦が先に当たる）
  ];
  cases.forEach((c) => {
    const f = P.fitGrid(c[0], 1.0, c[1]);
    const z = P.fitZoom(f, c[2], c[3]);
    const pl = P.zoomPlan(f, c[2], c[3], z);
    const label = c[0] + 'mm ' + c[1] + ' ' + c[2] + '×' + c[3] + ' -> ' + Math.round(z * 100) + '%';
    // ★ 全部入る（切れない）
    assert(!pl.cellsCut, label + ': 図案が全部A4に入る（切れない）');
    assert(pl.cols === c[2] && pl.rows === c[3], label + ': 全マスが出る');
    // ★ 面積を超えない
    assert(pl.gridMM.w <= f.area.w + 1e-9 && pl.gridMM.h <= f.area.h + 1e-9, label + ': 方眼が面積内');
    // ★ 「最大」＝もう1%上げると必ずはみ出す（紙を使い切っている）
    if (z < P.ZOOM_MAX) {
      const bigger = P.zoomPlan(f, c[2], c[3], z * 1.02);
      assert(bigger.cellsCut, label + ': これ以上拡大すると入らない＝最大サイズ');
      // 縦横どちらかは9割以上使う
      assert(pl.fillPct >= 90, label + ': 紙を使い切る（fill ' + pl.fillPct + '%）');
    }
  });
  // 小さい図案は実際に大きく引き伸ばされる（12×12@5mm → 3倍以上・1マス15mm以上）
  const fs = P.fitGrid(5, 1.0, 'portrait');
  const zs = P.fitZoom(fs, 12, 12);
  assert(zs > 3, '12×12@5mm は3倍超に拡大される（' + zs + '）');
  const pls = P.zoomPlan(fs, 12, 12, zs);
  assert(pls.cellMM.w >= 15, '12×12@5mm: 紙の上のマスが15mm以上になる（' + pls.cellMM.w + 'mm）');
  // A4に入らない図案は縮小側にフィットする（60×60@5mm）
  assert(P.fitZoom(fs, 60, 60) < 1, '60×60@5mm は縮小フィット（' + P.fitZoom(fs, 60, 60) + '）');
  // 異常値でも壊れない
  assert(P.fitZoom(fs, 0, 0) === P.ZOOM_MAX, '0×0目 -> 上限にクランプ（NaN/Infinityを返さない）');
})();

// 13. zoomSummary: 100%以外は「実寸ではありません」と必ず書く（UIと同じ関数を通す）
(() => {
  const f = P.fitGrid(5, 1.0, 'portrait');
  const s1 = P.zoomSummary(P.zoomPlan(f, f.cols, f.rows, 1));
  assert(/等倍/.test(s1) && !/実寸ではありません/.test(s1), '100% は「等倍」表記 (' + s1 + ')');
  const s15 = P.zoomSummary(P.zoomPlan(f, f.cols, f.rows, 1.5));
  assert(/拡大150%/.test(s15) && /実寸ではありません/.test(s15), '150% は拡大＋実寸否定 (' + s15 + ')');
  assert(/5mm → 紙の上 7\.5mm/.test(s15), '150% は紙の上のmmを書く (' + s15 + ')');
  const s05 = P.zoomSummary(P.zoomPlan(f, f.cols, f.rows, 0.5));
  assert(/縮小50%/.test(s05) && /実寸ではありません/.test(s05), '50% は縮小＋実寸否定 (' + s05 + ')');
})();

// 14. buildSheetSVG: 倍率は「紙面の中のマス目」にだけ乗る（紙面は常にA4 1枚＝188×275mm）
(() => {
  const S = require('../js/trace-state.js');
  const f = P.fitGrid(5, 1.0, 'portrait');
  const doc = S.newDoc(f.cols, f.rows, 1.0);
  doc.paper = { cellMM: 5, orientation: 'portrait' };
  S.paintRun(doc.cells, 2, 2, 6, 'w01');
  const ctx = { colorMode: true, used: [{ colorId: 'w01', symbol: '●', name: '白', count: 5, hex: '#ffffff' }],
    symById: { w01: '●' }, hexById: { w01: '#ffffff' }, fabricHex: '#1b2a4a', fabricName: '紺',
    darkFabric: true, evenRuns: 0, dateStr: '2026/8/17' };
  const cellW = (svg) => { const m = /<rect class="chart-cell"[^>]*? width="([\d.]+)"/.exec(svg); return m ? parseFloat(m[1]) : null; };

  const a = P.buildSheetSVG(doc, doc.paper, ctx);                    // 引数省略＝R10互換
  const b = P.buildSheetSVG(doc, doc.paper, ctx, { zoom: 1 });
  assert(a.svgString === b.svgString, 'zoom省略 と zoom:1 の出力が完全一致（R10互換）');
  assert(/width="188mm" height="275mm"/.test(a.svgString), '100%: 188mm×275mm');
  assert(/viewBox="0 0 188 275"/.test(a.svgString), '100%: viewBox は紙面のmm');
  assert(a.zoom === 1 && a.plan.isReal, '100%: 戻り値も等倍');
  assert(!/実寸ではありません/.test(a.svgString), '100%: 紙面に実寸否定の注記は出ない');
  assert(cellW(a.svgString) === 5, '100%: 1マス=5mm');

  const c = P.buildSheetSVG(doc, doc.paper, ctx, { zoom: 1.5 });
  assert(/width="188mm" height="275mm"/.test(c.svgString), '150%でも紙面は 188mm×275mm＝A4 1枚のまま');
  assert(/viewBox="0 0 188 275"/.test(c.svgString), '150%: viewBox も据え置き');
  assert(/data-zoom="1.5"/.test(c.svgString), '150%: data-zoom を持つ');
  assert(cellW(c.svgString) === 7.5, '150%: 1マスが 7.5mm になる（' + cellW(c.svgString) + '）');
  assert(/実寸ではありません/.test(c.svgString), '150%: 紙面自体に「実寸ではありません」を刷る');
  assert(/倍率150%/.test(c.svgString) && /紙の上 7\.5mm/.test(c.svgString), '150%: 倍率と紙の上のmmを刷る');
  assert(/24×33目まで/.test(c.svgString), '150%: 切れる範囲を紙面に刷る');
  assert(/stroke-dasharray="2 1\.2"/.test(c.svgString), '150%: 切れた端に赤い破線が入る');
  assert(c.cols === 24 && c.rows === 33, '150%: 描画したマス数も24×33');

  const d = P.buildSheetSVG(doc, doc.paper, ctx, { zoom: 0.5 });
  assert(/width="188mm" height="275mm"/.test(d.svgString), '50%でも紙面は 188mm×275mm');
  assert(cellW(d.svgString) === 2.5, '50%: 1マスが 2.5mm');
  assert(/縮小50%/.test(d.svgString) && /実寸ではありません/.test(d.svgString), '50%: 紙面に縮小＋実寸否定');
  assert(d.cols === f.cols && d.rows === f.rows, '50%: 全マス描く（切れない）');

  // A4いっぱい（本命）: 小さい図案を開いて fitZoom を通すと、1枚に全部入って紙を使い切る
  const small = S.newDoc(12, 12, 1.0);
  small.paper = { cellMM: 5, orientation: 'portrait' };
  S.paintRun(small.cells, 3, 2, 6, 'w01');
  const zf = P.fitZoom(f, 12, 12);
  const g = P.buildSheetSVG(small, small.paper, ctx, { zoom: zf });
  assert(/width="188mm" height="275mm"/.test(g.svgString), 'A4いっぱい: 紙面は 188mm×275mm（1枚）');
  assert(g.cols === 12 && g.rows === 12, 'A4いっぱい: 12×12目が全部出る');
  assert(!g.overflow && !g.plan.cellsCut, 'A4いっぱい: 切れない');
  assert(cellW(g.svgString) >= 15, 'A4いっぱい: 1マスが15mm以上になる（' + cellW(g.svgString) + 'mm）');
  assert(g.plan.gridMM.w >= 180, 'A4いっぱい: 方眼が紙の横幅をほぼ使い切る（' + g.plan.gridMM.w + 'mm）');

  // 不正な倍率でも壊れない（1.0＝実寸に落ちる）
  const e = P.buildSheetSVG(doc, doc.paper, ctx, { zoom: 'abc' });
  assert(e.svgString === a.svgString, '不正な倍率 -> 等倍にフォールバック');
  // ★ どの倍率でも紙面SVGは常にA4 1枚ぶん（＝2枚目に溢れる経路を作らない）
  [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 10].forEach((z) => {
    const sv = P.buildSheetSVG(doc, doc.paper, ctx, { zoom: z }).svgString;
    assert(/width="188mm" height="275mm"/.test(sv), 'zoom ' + z + ': 紙面は常に 188×275mm');
  });
})();

console.log('\ntrace-paper-test: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
