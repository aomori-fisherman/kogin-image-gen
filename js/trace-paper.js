/* trace-paper.js
   こぎんトレース台エディタ — 「A4の紙のまま作る」用紙モード（R10）
   作者裁定 2026-08-11: 後から拡大して分割印刷（ポスター貼り合わせ）はやらない。
   **最初からA4実寸のマス目で作り、そのまま等倍でA4 1枚に刷る。**

   考え方:
   - ユーザーが決めるのは「1マスの実寸(mm)」と「紙の向き（A4縦/横）」の2つだけ。
   - そこから **A4に入るマス数（横×縦）を計算してグリッドを作る**＝はみ出す図案がそもそも作れない。
   - 印刷は等倍（1:1）。SVGを **mm単位**で組む（width="188mm" viewBox="0 0 188 275" ＝1ユーザー単位=1mm）ので、
     「5mm指定なら紙の上でも定規で5mm」になる。ブラウザの縮尺任せにしない。

   正本メモ（非連動ファイル対策）: 方眼3階層の**色**は trace-chart.js（画面/縮小1枚刷り）が正本で、
   ここは `window.TraceChart.TIER_COLORS` を実行時に読む。線の**太さ**だけは紙(mm)用に別値を持つ
   （px前提の値をmmに流用すると10目線が極太になるため）。

   ブラウザ: window.TracePaper ／ Node: module.exports（fitGrid の純関数テスト用）。 */
(function () {
  'use strict';

  // ── 紙の寸法（mm）──────────────────────────────────────────────
  var A4 = { w: 210, h: 297 };
  var PAGE_MARGIN = 10;   // css/editor.css の @media print `@page { margin: 10mm }` と一致させること
  var SAFETY = 2;         // Chrome の mm→px 丸めで2枚目に溢れるのを防ぐ安全代

  var HEAD = 8;           // ヘッダ（表題＋条件）
  var AXIS = { left: 6, top: 4 };   // 座標数字の帯
  var LEGEND = 14;        // 下端の凡例ストリップ（糸色・地布・印刷条件）

  var MM_MIN = 2, MM_MAX = 20;
  var GRID_MIN = 3, GRID_MAX = 200;   // trace-config.js gridLimit と同値（超えたら clamp）

  // ── 印刷倍率（R11・作者FB 2026-08-17）───────────────────────────────
  // 本来の目的は「デザイン画をA4まるまる1枚に大きく刷る」（事業所側FB＝小さくて細かくて見にくい）。
  // ★ 倍率は **紙面の中の図案（方眼）だけ** にかける。紙面SVG自体は常に A4 1枚（188×275mm）のまま＝
  //   ヘッダ・凡例・注記は読める大きさで残り、紙が2枚になる経路も作らない（分割しない＝2026-08-11裁定）。
  //   紙面ごとz倍する方式は不採用（ヘッダも凡例も一緒に巨大化して紙外に出る＝ページを使い切れない）。
  // 1.0＝R10の等倍（実寸）＝既定。1.0以外は「実寸ではない」＝画面と紙面の両方に明示する。
  var ZOOM_MIN = 0.5, ZOOM_MAX = 10;
  var ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

  var TIER_MM = { 1: 0.12, 5: 0.28, 10: 0.5 };   // 紙用の線幅（mm）
  var TIER_ORDER = [1, 5, 10];
  var FALLBACK_COLORS = {
    light: { 1: '#d9d9d9', 5: '#8c8c8c', 10: '#1f1f1f' },
    dark:  { 1: 'rgba(255,255,255,0.34)', 5: 'rgba(255,255,255,0.70)', 10: '#ffffff' }
  };
  function tierColors(dark) {
    var src = (typeof window !== 'undefined' && window.TraceChart && window.TraceChart.TIER_COLORS)
      ? window.TraceChart.TIER_COLORS : FALLBACK_COLORS;
    return dark ? src.dark : src.light;
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function r2(n) { return Math.round(n * 1000) / 1000; }
  function lineTier(i, n) {
    if (i === 0 || i === n || i % 10 === 0) return 10;
    return (i % 5 === 0) ? 5 : 1;
  }

  /** 紙（A4）の外寸。orientation: 'portrait'（縦・既定）/ 'landscape'（横） */
  function paperSize(orientation) {
    return (orientation === 'landscape') ? { w: A4.h, h: A4.w } : { w: A4.w, h: A4.h };
  }

  /** 刷れる範囲（＝A4 − @page余白 − 安全代）。SVG1枚の大きさになる。 */
  function sheetSize(orientation) {
    var p = paperSize(orientation);
    return { w: p.w - PAGE_MARGIN * 2 - SAFETY, h: p.h - PAGE_MARGIN * 2 - SAFETY };
  }

  /** 方眼を置ける実面積（ヘッダ・座標帯・凡例を除いた残り） */
  function gridArea(orientation) {
    var s = sheetSize(orientation);
    return { w: s.w - AXIS.left, h: s.h - HEAD - AXIS.top - LEGEND };
  }

  /* ── A4に入るマス数を出す（純関数・Nodeテスト対象）────────────────
     cellMM: 1マスの横実寸(mm) ／ cellAspect: 縦/横比（1.0=正方）／ orientation: 'portrait'|'landscape'
     返り値の cols/rows がそのまま作成画面のグリッド寸法になる。 */
  function fitGrid(cellMM, cellAspect, orientation) {
    var mm = Number(cellMM);
    if (!isFinite(mm) || mm <= 0) mm = 5;
    mm = Math.min(MM_MAX, Math.max(MM_MIN, mm));
    var asp = Number(cellAspect);
    if (!isFinite(asp) || asp <= 0) asp = 1;

    var cellW = mm, cellH = mm * asp;
    var area = gridArea(orientation);
    var cols = Math.floor(area.w / cellW);
    var rows = Math.floor(area.h / cellH);
    cols = Math.min(GRID_MAX, Math.max(GRID_MIN, cols));
    rows = Math.min(GRID_MAX, Math.max(GRID_MIN, rows));

    return {
      cellMM: mm, cellW: cellW, cellH: cellH, cellAspect: asp,
      orientation: (orientation === 'landscape') ? 'landscape' : 'portrait',
      cols: cols, rows: rows,
      paper: paperSize(orientation), sheet: sheetSize(orientation), area: area,
      // 方眼そのものの実寸（貼らない・切らない＝これがそのまま紙に出る）
      gridMM: { w: r2(cols * cellW), h: r2(rows * cellH) }
    };
  }

  /** いまのグリッドが、その実寸・向きでA4 1枚に収まるか */
  function fitsOnPage(gridW, gridH, cellMM, cellAspect, orientation) {
    var f = fitGrid(cellMM, cellAspect, orientation);
    return { ok: gridW <= f.cols && gridH <= f.rows, maxCols: f.cols, maxRows: f.rows, fit: f };
  }

  /** 「A4縦・マス5mm → 36×49目（実寸 180×245mm）」の説明文 */
  function fitSummary(f) {
    return 'A4' + (f.orientation === 'landscape' ? 'よこ' : 'たて') + '・マス ' + f.cellMM + 'mm' +
      ' → ' + f.cols + '×' + f.rows + '目（方眼の実寸 ' + Math.round(f.gridMM.w) + '×' + Math.round(f.gridMM.h) + 'mm）';
  }

  /** 倍率の正規化（不正値・範囲外は 0.5〜2.0 に丸める。既定=1.0＝実寸） */
  function clampZoom(z) {
    var n = Number(z);
    if (!isFinite(n) || n <= 0) return 1;
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, n));
  }

  /* ── 倍率をかけたときに「A4 1枚に実際に出る図案の範囲」を出す（純関数・Nodeテスト対象）──
     f: fitGrid の結果 ／ gridW,gridH: いまのマス数 ／ zoom: 倍率
     1マスは紙の上で cellW*z mm になる。方眼を置ける面積（f.area）は紙で決まっていて変わらないので、
     拡大するほど入るマス数は減る＝入らない分は刷らない（＝切れる。凡例に重ねない・分割もしない）。 */
  function zoomPlan(f, gridW, gridH, zoom) {
    var z = clampZoom(zoom);
    var cellW = f.cellW * z, cellH = f.cellH * z;
    var fullCols = Math.max(0, gridW), fullRows = Math.max(0, gridH);
    var cols = Math.floor(f.area.w / cellW + 1e-9);
    var rows = Math.floor(f.area.h / cellH + 1e-9);
    cols = Math.max(0, Math.min(fullCols, cols));
    rows = Math.max(0, Math.min(fullRows, rows));
    return {
      zoom: z, pct: Math.round(z * 100), isReal: z === 1,
      cols: cols, rows: rows, fullCols: fullCols, fullRows: fullRows,
      baseCellMM: { w: r2(f.cellW), h: r2(f.cellH) },    // 作成画面のマスの実寸（等倍のとき紙に出る大きさ）
      cellMM: { w: r2(cellW), h: r2(cellH) },            // 紙の上に出るマスの大きさ
      gridMM: { w: r2(cols * cellW), h: r2(rows * cellH) },  // 紙に出る方眼の実寸
      areaMM: { w: r2(f.area.w), h: r2(f.area.h) },      // 方眼を置ける面積（A4で固定）
      pageMM: { w: f.sheet.w, h: f.sheet.h },            // 紙（A4）の刷れる範囲＝紙面SVGの大きさ（倍率で変わらない）
      cellsCut: cols < fullCols || rows < fullRows,      // 図案の一部が紙に出ない
      fillPct: Math.round(Math.max(cols * cellW / f.area.w, rows * cellH / f.area.h) * 100)  // 紙の使い切り具合
    };
  }

  /* ── A4いっぱいに刷るための倍率（R11の本命・純関数）─────────────────
     いまの図案（gridW×gridH目）が **方眼を置ける面積いっぱいに最大サイズで収まる** 倍率を返す。
     縦横どちらかが先に当たる方（min）に合わせる＝図案全体が必ず1枚に収まる。
     切り捨て（floor 1/1000）にするのは、丸め上げで1マス分はみ出して「全部入る」が崩れるのを防ぐため。 */
  function fitZoom(f, gridW, gridH) {
    var w = Math.max(1, gridW), h = Math.max(1, gridH);
    var kw = f.area.w / (w * f.cellW);
    var kh = f.area.h / (h * f.cellH);
    var k = Math.min(kw, kh);
    k = Math.floor(k * 1000) / 1000;
    return clampZoom(k);
  }

  /** 倍率の説明文（画面のバーと紙面ヘッダで同じ関数を通す＝文言が2箇所に散らない） */
  function zoomSummary(plan) {
    if (plan.isReal) return '等倍（実寸そのまま）';
    return (plan.zoom > 1 ? '拡大' : '縮小') + plan.pct + '%（マス ' + plan.baseCellMM.w + 'mm → 紙の上 ' +
      plan.cellMM.w + 'mm・実寸ではありません）';
  }

  // ── 描画ヘルパ ────────────────────────────────────────────────
  function textEl(x, y, size, fill, str, anchor, weight) {
    return '<text x="' + r2(x) + '" y="' + r2(y) + '" font-size="' + size + '" fill="' + fill + '"' +
      (anchor ? ' text-anchor="' + anchor + '"' : '') + (weight ? ' font-weight="' + weight + '"' : '') +
      '>' + esc(str) + '</text>';
  }

  /* ── 等倍（1:1）A4紙面SVG ────────────────────────────────────
     doc: ドキュメント ／ paper: { cellMM, orientation } ／
     ctx: { colorMode, used, symById, hexById, fabricHex, fabricName, darkFabric, evenRuns, dateStr } ／
     opts: { zoom }（R11・省略時1.0＝R10の等倍。出力はR10と1バイトも変えない）

     倍率のかけ方: **1マスの mm（cw/chh）だけを z 倍する**＝紙面SVGは常に A4 1枚（188×275mm）のまま。
     ヘッダ・凡例・注記は読める大きさで残り、拡大した図案は方眼の面積で切る（分割しない）。
     「マス5mm×1.5＝紙の上で7.5mm」は viewBox が mm 座標なので定規で測って合う。 */
  function buildSheetSVG(doc, paper, ctx, opts) {
    var orientation = (paper && paper.orientation === 'landscape') ? 'landscape' : 'portrait';
    var f = fitGrid(paper && paper.cellMM, doc.grid.cellAspect, orientation);
    var S = f.sheet;
    var z = clampZoom(opts && opts.zoom);
    var plan = zoomPlan(f, doc.grid.w, doc.grid.h, z);
    var cw = f.cellW * z, chh = f.cellH * z;
    // 収まらない分は紙に出せない＝切って警告する
    // （z=1 かつ用紙モードで作った図案なら通常は起きない。手でマス数を増やした時／拡大した時に出る）
    var cols = plan.cols, rows = plan.rows;
    var over = plan.cellsCut;

    var dark = ctx.colorMode && ctx.darkFabric;
    var COL = tierColors(dark);
    var ox = AXIS.left, oy = HEAD + AXIS.top;
    var gw = cols * cw, gh = rows * chh;

    var oriJP = (orientation === 'landscape') ? 'よこ' : 'たて';
    var s = ['<svg xmlns="http://www.w3.org/2000/svg" class="paper-sheet ' + (dark ? 'chart-dark' : 'chart-light') +
      '" data-orientation="' + orientation + '" data-zoom="' + z + '" width="' + S.w + 'mm" height="' + S.h + 'mm" ' +
      'viewBox="0 0 ' + S.w + ' ' + S.h + '" font-family="sans-serif">'];
    s.push('<rect x="0" y="0" width="' + S.w + '" height="' + S.h + '" fill="#ffffff"/>');

    // ── ヘッダ ──
    s.push(textEl(ox, 4.6, 3.4, '#111',
      'こぎんチャート（' + (plan.isReal ? '等倍・A4' + oriJP + ' 1枚' : '倍率' + plan.pct + '%・A4' + oriJP + ' 1枚') + '）', null, 'bold'));
    s.push(textEl(ox, 8.4, 2.4, '#444', plan.isReal
      ? (doc.grid.w + '×' + doc.grid.h + '目 ／ マス ' + f.cellMM + 'mm' +
         (f.cellAspect !== 1 ? '（縦 ' + r2(chh) + 'mm）' : '') +
         ' ／ 方眼の実寸 ' + Math.round(cols * cw) + '×' + Math.round(rows * chh) + 'mm' +
         ' ／ ' + (ctx.colorMode ? 'カラー（糸色）' : '記号のみ（白黒）') +
         ' ／ 地布 ' + ctx.fabricName + ' ／ ' + ctx.dateStr)
      : (doc.grid.w + '×' + doc.grid.h + '目 ／ マス ' + f.cellMM + 'mm → 紙の上 ' + plan.cellMM.w + 'mm' +
         (f.cellAspect !== 1 ? '（縦 ' + plan.cellMM.h + 'mm）' : '') +
         ' ／ 方眼 ' + Math.round(cols * cw) + '×' + Math.round(rows * chh) + 'mm' +
         ' ／ ' + (ctx.colorMode ? 'カラー（糸色）' : '記号のみ（白黒）') +
         ' ／ 地布 ' + ctx.fabricName + ' ／ ' + ctx.dateStr)));
    // 倍率をかけた紙は「実寸ではない」＝紙そのものに必ず刷る（画面だけの注意書きは持ち歩けない）。
    // 切れている時の断り書きもこの1行にまとめる（右上に2本並べると左のヘッダ2行目と重なるため）。
    if (!plan.isReal) {
      s.push(textEl(S.w - 1, 4.6, 2.6, '#c0392b',
        '⚠ 実寸ではありません（' + (z > 1 ? '拡大' : '縮小') + plan.pct + '%）' +
        (over ? '・紙に出るのは ' + cols + '×' + rows + '目まで' : ''), 'end', 'bold'));
    }

    // ── 方眼の地＝地布の色（カラー時のみ）──
    s.push('<rect class="chart-fabric" x="' + r2(ox) + '" y="' + r2(oy) + '" width="' + r2(gw) + '" height="' + r2(gh) +
      '" fill="' + (ctx.colorMode ? ctx.fabricHex : '#ffffff') + '"/>');

    // ── 刺し目 ──
    var cellEdge = dark ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.18)';
    var y, x, row, cid;
    if (ctx.colorMode) {
      for (y = 0; y < rows; y++) {
        row = doc.cells[y]; if (!row) continue;
        for (x = 0; x < cols; x++) {
          cid = row[x]; if (cid == null) continue;
          s.push('<rect class="chart-cell" x="' + r2(ox + x * cw) + '" y="' + r2(oy + y * chh) +
            '" width="' + r2(cw) + '" height="' + r2(chh) + '" fill="' + (ctx.hexById[cid] || '#cccccc') +
            '" stroke="' + cellEdge + '" stroke-width="0.05"/>');
        }
      }
    }

    // ── 方眼（3階層: 毎目 / 5目 / 10目・外枠）──
    var t, tv, i, p;
    for (t = 0; t < TIER_ORDER.length; t++) {
      tv = TIER_ORDER[t];
      for (i = 0; i <= cols; i++) {
        if (lineTier(i, cols) !== tv) continue;
        p = ox + i * cw;
        s.push('<line class="cg-' + (tv === 1 ? 'thin' : tv) + '" x1="' + r2(p) + '" y1="' + r2(oy) + '" x2="' + r2(p) +
          '" y2="' + r2(oy + gh) + '" stroke="' + COL[tv] + '" stroke-width="' + TIER_MM[tv] + '"/>');
      }
      for (i = 0; i <= rows; i++) {
        if (lineTier(i, rows) !== tv) continue;
        p = oy + i * chh;
        s.push('<line class="cg-' + (tv === 1 ? 'thin' : tv) + '" x1="' + r2(ox) + '" y1="' + r2(p) + '" x2="' + r2(ox + gw) +
          '" y2="' + r2(p) + '" stroke="' + COL[tv] + '" stroke-width="' + TIER_MM[tv] + '"/>');
      }
    }

    // ── 中心線 ──
    var ctr = dark ? '#9BE0EE' : '#4FB0C6';
    p = ox + (cols / 2) * cw;
    s.push('<line class="ctr-x" x1="' + r2(p) + '" y1="' + r2(oy) + '" x2="' + r2(p) + '" y2="' + r2(oy + gh) +
      '" stroke="' + ctr + '" stroke-width="0.22" stroke-dasharray="1.4 1"/>');
    p = oy + (rows / 2) * chh;
    s.push('<line class="ctr-y" x1="' + r2(ox) + '" y1="' + r2(p) + '" x2="' + r2(ox + gw) + '" y2="' + r2(p) +
      '" stroke="' + ctr + '" stroke-width="0.22" stroke-dasharray="1.4 1"/>');

    // ── 記号（白黒モード）──
    if (!ctx.colorMode) {
      for (y = 0; y < rows; y++) {
        row = doc.cells[y]; if (!row) continue;
        for (x = 0; x < cols; x++) {
          cid = row[x]; if (cid == null) continue;
          s.push('<text class="chart-symbol" x="' + r2(ox + x * cw + cw / 2) + '" y="' + r2(oy + y * chh + chh * 0.72) +
            '" font-size="' + r2(Math.min(cw, chh) * 0.8) + '" text-anchor="middle" fill="#111">' +
            esc(ctx.symById[cid] || '?') + '</text>');
        }
      }
    }

    // ── 座標数字（5目ごと）──
    for (i = 0; i <= cols; i += 5) s.push(textEl(ox + i * cw, oy - 1.2, 2.1, '#666', String(i), 'middle'));
    for (i = 0; i <= rows; i += 5) s.push(textEl(ox - 1, oy + i * chh + 0.8, 2.1, '#666', String(i), 'end'));

    // ── 凡例ストリップ（下端・最大2行に収める。3行目に溢れると下の注記と重なるため）──
    var used = ctx.used || [];
    var items = [];
    for (var k = 0; k < used.length; k++) {
      items.push({ hex: used[k].hex, symbol: used[k].symbol, text: used[k].name + ' ' + used[k].count + '目' });
    }
    items.push({ hex: ctx.fabricHex, symbol: '', fabric: true,
      text: '地布 ' + ctx.fabricName + (ctx.colorMode ? '' : '（白黒印刷のため紙面は白地）') });
    var perRow = Math.max(4, Math.ceil(items.length / 2));
    var colW = (S.w - ox) / perRow;
    var ly = S.h - LEGEND + 2;                 // 凡例2行（4.6mm間隔）＋注記1行が LEGEND(14mm) に収まる配置
    for (k = 0; k < items.length; k++) {
      var it = items[k];
      var lx = ox + (k % perRow) * colW;
      var yy = ly + Math.floor(k / perRow) * 4.6;
      if (!ctx.colorMode && it.symbol) s.push(textEl(lx, yy + 2.8, 2.8, '#111', it.symbol));
      s.push('<rect class="legend-swatch' + (it.fabric ? ' legend-fabric' : '') +
        '" x="' + r2(lx + (ctx.colorMode ? 0 : 4)) + '" y="' + r2(yy) +
        '" width="5" height="3" fill="' + it.hex + '" stroke="#888" stroke-width="0.2"/>');
      s.push(textEl(lx + (ctx.colorMode ? 6.5 : 10.5), yy + 2.7, 2.3, '#222', it.text));
    }

    // ── 注記（1行）──
    s.push(textEl(ox, S.h - 1.2, 2.1, '#777', (plan.isReal
      ? '※ 等倍印刷。'
      : '※ 倍率' + plan.pct + '%で印刷（実寸ではありません・マスは紙の上で ' + plan.cellMM.w + 'mm）。') +
      '印刷画面は「用紙A4' + (orientation === 'landscape' ? '（横）' : '') + '・拡大縮小100%（既定）」のままにしてください。' +
      '太線=10目・中太=5目。記法は仮（事業所の現行記法の確認後に差し替え）。偶数ラン ' + (ctx.evenRuns || 0) + '箇所。'));

    if (over) {
      // 紙に入りきらない＝左上から入る分だけ刷って、切れていることを紙にも書く（分割・貼り合わせはしない）
      // 倍率をかけている時は上の1行にまとめ済み（重ね書き防止）
      if (plan.isReal) {
        s.push(textEl(S.w - 1, 4.6, 2.6, '#c0392b',
          '⚠ ' + doc.grid.w + '×' + doc.grid.h + '目はA4に入りません（' + cols + '×' + rows + '目まで／切って表示中）', 'end', 'bold'));
      }
      // 切れている端に印（右端・下端）＝どこで切れたか紙の上で分かる
      if (cols < doc.grid.w) {
        s.push('<line x1="' + r2(ox + gw) + '" y1="' + r2(oy) + '" x2="' + r2(ox + gw) + '" y2="' + r2(oy + gh) +
          '" stroke="#c0392b" stroke-width="0.4" stroke-dasharray="2 1.2"/>');
      }
      if (rows < doc.grid.h) {
        s.push('<line x1="' + r2(ox) + '" y1="' + r2(oy + gh) + '" x2="' + r2(ox + gw) + '" y2="' + r2(oy + gh) +
          '" stroke="#c0392b" stroke-width="0.4" stroke-dasharray="2 1.2"/>');
      }
    }

    s.push('</svg>');
    return {
      svgString: s.join(''), fit: f, cols: cols, rows: rows, overflow: over, orientation: orientation,
      zoom: z, plan: plan
    };
  }

  var API = {
    A4: A4, PAGE_MARGIN: PAGE_MARGIN, SAFETY: SAFETY, MM_MIN: MM_MIN, MM_MAX: MM_MAX,
    HEAD: HEAD, AXIS: AXIS, LEGEND: LEGEND,
    ZOOM_MIN: ZOOM_MIN, ZOOM_MAX: ZOOM_MAX, ZOOM_PRESETS: ZOOM_PRESETS,
    paperSize: paperSize, sheetSize: sheetSize, gridArea: gridArea,
    fitGrid: fitGrid, fitsOnPage: fitsOnPage, fitSummary: fitSummary,
    clampZoom: clampZoom, zoomPlan: zoomPlan, zoomSummary: zoomSummary, fitZoom: fitZoom,
    buildSheetSVG: buildSheetSVG
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; }
  if (typeof window !== 'undefined') { window.TracePaper = API; }
})();
