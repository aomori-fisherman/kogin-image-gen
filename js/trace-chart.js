/* trace-chart.js
   こぎんトレース台エディタ T0 — チャート紙面（記号グリッド＋凡例＋注記）を1枚のSVGで生成し、
   印刷（window.print）と PNG 書き出しに共用する。
   記法は仮（ハート現行記法の確認後に差し替え）。CC BY は T0 では不要（モドコ不使用）。
   ブラウザ専用（window.TraceChart）。 */
(function () {
  'use strict';

  var CELL = 14;      // チャート1目のpx（印刷はCSSで用紙に合わせて縮尺）
  var MX = 34, MY = 64; // グリッド左上マージン（座標数字・タイトル分）

  // 方眼の3階層（池田さんFB 2026-08-06「印刷のマス目が細かく出すぎる」）。
  // こぎん方眼の通例＝毎目は薄い細線・5目ごとに中太・10目ごと（と外枠）は太線。
  // class は @media print 側で紙用に微調整するためのフック
  // （CSSルールは SVG の presentation attribute を上書きできる＝attr は画面/PNG用の既定値になる）。
  // 薄い地布（白紙に近い）用＝濃い線／濃い地布（紺・黒など）用＝明るい線（R9・地布の輝度で自動反転）
  var GRID_TIERS_LIGHT = {
    1:  { cls: 'cg-thin', stroke: '#d9d9d9', w: 0.4 },
    5:  { cls: 'cg-5',    stroke: '#8c8c8c', w: 0.9 },
    10: { cls: 'cg-10',   stroke: '#1f1f1f', w: 1.6 }
  };
  var GRID_TIERS_DARK = {
    1:  { cls: 'cg-thin', stroke: 'rgba(255,255,255,0.30)', w: 0.4 },
    5:  { cls: 'cg-5',    stroke: 'rgba(255,255,255,0.62)', w: 0.9 },
    10: { cls: 'cg-10',   stroke: '#ffffff',                w: 1.6 }
  };
  var TIER_ORDER = [1, 5, 10];   // 薄→濃の順に描いて太線を上に重ねる

  // 方眼3階層の「色」の正本。等倍A4印刷（trace-paper.js）はここを実行時に読む＝色が2箇所に散らない。
  // （線の太さは px前提のここと mm前提の paper 側で別物なので共有しない）
  var TIER_COLORS = {
    light: { 1: GRID_TIERS_LIGHT[1].stroke, 5: GRID_TIERS_LIGHT[5].stroke, 10: GRID_TIERS_LIGHT[10].stroke },
    dark:  { 1: GRID_TIERS_DARK[1].stroke,  5: GRID_TIERS_DARK[5].stroke,  10: GRID_TIERS_DARK[10].stroke }
  };

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function lookup(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i]; return null; }

  // i 本目の罫線の階層（0本目と最終本＝外枠は太線）
  function lineTier(i, n) {
    if (i === 0 || i === n || i % 10 === 0) return 10;
    return (i % 5 === 0) ? 5 : 1;
  }

  // 糸色の明るさ（0〜1）。記号の色を白/黒どちらにするかの判定に使う。
  function lum(hex) {
    if (!hex) return 0;
    var s = String(hex).replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    var r = parseInt(s.substr(0, 2), 16), g = parseInt(s.substr(2, 2), 16), b = parseInt(s.substr(4, 2), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return 0;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  function symbolInk(hex) { return lum(hex) < 0.55 ? '#ffffff' : '#111111'; }

  // 使用色に PALETTE 順で記号を割当
  function assignSymbols(doc, vr, cfg) {
    var used = [];
    var k = 0;
    for (var i = 0; i < cfg.PALETTE.length; i++) {
      var p = cfg.PALETTE[i];
      if (vr.perColor[p.id] != null) {
        used.push({
          colorId: p.id, symbol: cfg.CHART_SYMBOLS[k % cfg.CHART_SYMBOLS.length],
          name: p.name, code: p.code || '', hex: p.hex, count: vr.perColor[p.id]
        });
        k++;
      }
    }
    return used;
  }

  // 1枚のチャートSVG文字列と付随情報を返す
  // opts.color=true（既定）… 刺し目を糸色でベタ塗り＝カラー印刷用。記号は描かない（R8・伎海FB）。
  //   地布の色も方眼の地として刷る（R9）＝画面・印刷・PNGで同じ見た目になる。
  //   opts.color=false … 記号のみ（白黒）チャート。地は白のまま（記号は白地でないと読めないため）。
  function buildChartSVG(doc, vr, cfg, opts) {
    var colorMode = !(opts && opts.color === false);
    // 地布（R9）: TraceState を正本にする（画面・サムネと同じ解決）。無い環境では従来の白/紺にフォールバック。
    var ST = (typeof window !== 'undefined' && window.TraceState) ? window.TraceState : null;
    var fabHex = ST ? ST.fabricHexOf(doc, cfg) : '#ffffff';
    var fabName = ST ? ST.fabricNameOf(doc, cfg) : '';
    var darkFabric = colorMode && (ST ? ST.hexLuminance(fabHex) < 0.5 : false);
    var gridBg = colorMode ? fabHex : '#ffffff';        // 白黒モードは記号優先で白地固定
    var TIERS = darkFabric ? GRID_TIERS_DARK : GRID_TIERS_LIGHT;
    var w = doc.grid.w, h = doc.grid.h;
    var used = assignSymbols(doc, vr, cfg);
    var symById = {}, hexById = {};
    for (var u = 0; u < used.length; u++) { symById[used[u].colorId] = used[u].symbol; hexById[used[u].colorId] = used[u].hex; }

    var gridW = w * CELL, gridH = h * CELL;
    var legendTop = MY + gridH + 28;
    var legendRowH = 22;
    var legendH = 22 + (Math.max(1, used.length) + 1) * legendRowH;   // +1 = 地布の行（R9）
    var notesTop = legendTop + legendH + 14;
    var W = Math.max(MX + gridW + 20, 460);
    var H = notesTop + 68;   // 注記3行分

    var s = [];
    // svg のクラスで地布の明暗を出す（@media print 側が方眼線を紙用に微調整する時のフック）
    s.push('<svg xmlns="http://www.w3.org/2000/svg" class="' + (darkFabric ? 'chart-dark' : 'chart-light') +
      '" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="sans-serif">');
    s.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#ffffff"/>');   // 紙面（余白・凡例）は白

    // タイトル
    var date = new Date().toLocaleDateString('ja-JP');
    s.push('<text x="' + MX + '" y="26" font-size="16" font-weight="bold" fill="#111">こぎんチャート（記法は仮）</text>');
    s.push('<text x="' + MX + '" y="46" font-size="11" fill="#444">' +
      w + '×' + h + '目 ／ セル縦横比 ' + (doc.grid.cellAspect) + '（仮・要実測） ／ ' +
      (colorMode ? 'カラー（糸色）' : '記号のみ（白黒）') + ' ／ 地布 ' + esc(fabName) + ' ／ ' + esc(date) + '</text>');

    // 方眼の地＝地布の色（R9・カラー時のみ。刺していないマスは布そのもの）
    s.push('<rect class="chart-fabric" x="' + MX + '" y="' + MY + '" width="' + gridW + '" height="' + gridH +
      '" fill="' + gridBg + '"/>');

    // 刺し目の色塗り（カラーモード）— 方眼線より先に置いて、罫線が色の上に見えるようにする。
    var cellEdge = darkFabric ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.18)';
    var colorCellCount = 0;
    if (colorMode) {
      for (var cy = 0; cy < h; cy++) {
        var crow = doc.cells[cy];
        for (var cx = 0; cx < w; cx++) {
          var cid = crow[cx];
          if (cid == null) continue;
          var chex = hexById[cid] || '#cccccc';
          // 地布と近い糸色（白地に生成／紺地に紺）が沈まないよう、セルに淡い輪郭を付ける
          s.push('<rect class="chart-cell" x="' + (MX + cx * CELL) + '" y="' + (MY + cy * CELL) +
            '" width="' + CELL + '" height="' + CELL + '" fill="' + chex +
            '" stroke="' + cellEdge + '" stroke-width="0.5"/>');
          colorCellCount++;
        }
      }
    }

    // グリッド線（3階層: 毎目=薄い細線 / 5目=中太 / 10目・外枠=太線）
    var gx, gy, px, py, t, tv;
    for (t = 0; t < TIER_ORDER.length; t++) {
      tv = TIERS[TIER_ORDER[t]];
      for (gx = 0; gx <= w; gx++) {
        if (lineTier(gx, w) !== TIER_ORDER[t]) continue;
        px = MX + gx * CELL;
        s.push('<line class="' + tv.cls + '" x1="' + px + '" y1="' + MY + '" x2="' + px + '" y2="' + (MY + gridH) +
          '" stroke="' + tv.stroke + '" stroke-width="' + tv.w + '"/>');
      }
      for (gy = 0; gy <= h; gy++) {
        if (lineTier(gy, h) !== TIER_ORDER[t]) continue;
        py = MY + gy * CELL;
        s.push('<line class="' + tv.cls + '" x1="' + MX + '" y1="' + py + '" x2="' + (MX + gridW) + '" y2="' + py +
          '" stroke="' + tv.stroke + '" stroke-width="' + tv.w + '"/>');
      }
    }
    // 中心線（濃い地布では明るい水色に寄せる）
    var mx = MX + (w / 2) * CELL, my = MY + (h / 2) * CELL;
    var ctrCol = darkFabric ? '#9BE0EE' : '#4FB0C6';
    s.push('<line x1="' + mx + '" y1="' + MY + '" x2="' + mx + '" y2="' + (MY + gridH) + '" stroke="' + ctrCol + '" stroke-width="0.8" stroke-dasharray="4 3"/>');
    s.push('<line x1="' + MX + '" y1="' + my + '" x2="' + (MX + gridW) + '" y2="' + my + '" stroke="' + ctrCol + '" stroke-width="0.8" stroke-dasharray="4 3"/>');
    // 座標数字（5目ごと）
    for (var lx = 0; lx <= w; lx += 5) s.push('<text x="' + (MX + lx * CELL) + '" y="' + (MY - 4) + '" font-size="8" text-anchor="middle" fill="#666">' + lx + '</text>');
    for (var ly = 0; ly <= h; ly += 5) s.push('<text x="' + (MX - 4) + '" y="' + (MY + ly * CELL + 3) + '" font-size="8" text-anchor="end" fill="#666">' + ly + '</text>');

    // 記号セル（白黒モードのみ）。
    // ★ カラー時は記号を一切描かない（伎海FB 2026-08-06 R8「糸の色を記号の形で表現していて見づらい」）。
    //   色そのものが糸の識別子なので、記号は色を邪魔するノイズにしかならない。
    //   記号が要るのは「色が出せない白黒印刷」だけ＝そこでは唯一の識別手段なので従来どおり出す。
    var symFS = CELL - 2;
    var symDY = 4;
    var symbolCellCount = 0;
    if (!colorMode) {
      for (var y = 0; y < h; y++) {
        var row = doc.cells[y];
        for (var x = 0; x < w; x++) {
          var c = row[x];
          if (c == null) continue;
          var sym = symById[c] || '?';
          s.push('<text class="chart-symbol" x="' + (MX + x * CELL + CELL / 2) + '" y="' + (MY + y * CELL + CELL / 2 + symDY) + '" font-size="' + symFS + '" text-anchor="middle" fill="#111">' + esc(sym) + '</text>');
          symbolCellCount++;
        }
      }
    }

    // 凡例（カラー時は記号列を出さない＝紙面に記号が無いため）
    s.push('<text x="' + MX + '" y="' + (legendTop) + '" font-size="12" font-weight="bold" fill="#111">' +
      (colorMode ? '凡例（色 / 名称 / 糸番号(仮) / 目数）' : '凡例（記号 / 色 / 名称 / 糸番号(仮) / 目数）') + '</text>');
    for (var i = 0; i < used.length; i++) {
      var it = used[i];
      var ry = legendTop + 14 + i * legendRowH;
      s.push('<g class="legend-row">');
      if (!colorMode) s.push('<text x="' + (MX + 4) + '" y="' + (ry + 12) + '" font-size="13" fill="#111">' + esc(it.symbol) + '</text>');
      s.push('<rect class="legend-swatch" x="' + (MX + (colorMode ? 4 : 30)) + '" y="' + (ry) + '" width="' + (colorMode ? 26 : 16) + '" height="14" fill="' + it.hex + '" stroke="#888"/>');
      s.push('<text x="' + (MX + 54) + '" y="' + (ry + 12) + '" font-size="11" fill="#222">' + esc(it.name) + '　' + esc(it.code) + '　' + it.count + '目</text>');
      s.push('</g>');
    }
    if (!used.length) s.push('<text x="' + (MX + 4) + '" y="' + (legendTop + 26) + '" font-size="11" fill="#888">（まだ刺し目がありません）</text>');
    // 地布の行（R9・どのモードでも出す。白黒モードは地を白で刷るので「実物の布はこの色」の申し送りになる）
    var fy = legendTop + 14 + Math.max(1, used.length) * legendRowH;
    s.push('<g class="legend-row legend-fabric">');
    s.push('<rect class="legend-swatch" x="' + (MX + (colorMode ? 4 : 30)) + '" y="' + fy + '" width="' + (colorMode ? 26 : 16) + '" height="14" fill="' + fabHex + '" stroke="#888"/>');
    s.push('<text x="' + (MX + 54) + '" y="' + (fy + 12) + '" font-size="11" fill="#222">地布：' + esc(fabName) + '　' + esc(fabHex) +
      (colorMode ? '' : '（白黒印刷のため紙面は白地）') + '</text>');
    s.push('</g>');

    // 注記3行
    s.push('<text x="' + MX + '" y="' + (notesTop + 14) + '" font-size="10" fill="#777">※ 記法は仮＝ハート現行記法の確認後に差し替え。</text>');
    s.push('<text x="' + MX + '" y="' + (notesTop + 30) + '" font-size="10" fill="#777">※ 偶数ラン ' + vr.evenRuns.length + ' 箇所あり・様式判断は作り手（奇数目が伝統則とされる／確認中）。</text>');
    s.push('<text x="' + MX + '" y="' + (notesTop + 46) + '" font-size="10" fill="#777">※ ' +
      (colorMode
        ? 'マスの色がそのまま糸の色・地の色がそのまま布の色です（記号は使いません）。太い罫線は10目ごと・中太は5目ごと。'
        : '白黒（記号）で印刷。色は記号で表します。カラーで刷るときは印刷画面の「白黒（記号だけ）で印刷する」のチェックを外してください。') + '</text>');

    s.push('</svg>');
    return {
      svgString: s.join(''), width: W, height: H, usedColors: used,
      symbolCellCount: symbolCellCount, colorCellCount: colorCellCount, colorMode: colorMode,
      fabricHex: fabHex, fabricName: fabName, darkFabric: darkFabric, gridBg: gridBg
    };
  }

  // 等倍印刷（trace-paper.js）に渡す描画コンテキスト。縮小1枚刷りと同じ色・記号・地布の解決を通す。
  function paperContext(doc, vr, cfg, colorMode) {
    var ST = (typeof window !== 'undefined' && window.TraceState) ? window.TraceState : null;
    var used = assignSymbols(doc, vr, cfg);
    var symById = {}, hexById = {};
    for (var u = 0; u < used.length; u++) { symById[used[u].colorId] = used[u].symbol; hexById[used[u].colorId] = used[u].hex; }
    var fabHex = ST ? ST.fabricHexOf(doc, cfg) : '#ffffff';
    return {
      colorMode: colorMode, used: used, symById: symById, hexById: hexById,
      fabricHex: fabHex, fabricName: ST ? ST.fabricNameOf(doc, cfg) : '',
      darkFabric: colorMode && (ST ? ST.hexLuminance(fabHex) < 0.5 : false),
      evenRuns: (vr.evenRuns || []).length,
      dateStr: new Date().toLocaleDateString('ja-JP')
    };
  }

  // 倍率プリセットの <option>（R11）。1.0＝実寸を既定として明示する。
  // fitZ（A4いっぱいの倍率）とプリセット外の現在値は、選択肢に足して「いまの倍率」を必ず見せる。
  function zoomOptions(cur, fitZ) {
    var TP = (typeof window !== 'undefined') ? window.TracePaper : null;
    var list = ((TP && TP.ZOOM_PRESETS) ? TP.ZOOM_PRESETS : [0.5, 0.75, 1, 1.25, 1.5, 2, 3]).slice();
    var labels = {};
    if (fitZ && list.indexOf(fitZ) < 0) { list.push(fitZ); labels[fitZ] = 'A4いっぱい'; }
    if (cur && list.indexOf(cur) < 0) list.push(cur);
    list.sort(function (a, b) { return a - b; });
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var z = list[i];
      var tag = (z === 1) ? '（実寸・既定）' : (labels[z] ? '（' + labels[z] + '）' : '');
      if (fitZ && z !== 1 && Math.abs(z - fitZ) < 1e-9 && !labels[z]) tag = '（A4いっぱい）';
      out.push('<option value="' + z + '"' + (Math.abs(z - cur) < 1e-9 ? ' selected' : '') + '>' +
        Math.round(z * 100) + '%' + tag + '</option>');
    }
    return out.join('');
  }

  // 画面にオーバーレイして印刷
  // 印刷用の紙面はこのオーバーレイをそのまま刷る（@media print で他を隠す）＝画面プレビュー＝紙面。
  function open(doc, vr, cfg, opts) {
    // scale: 'real' … 用紙モード（doc.paper）の実寸そのままでA4 1枚（R10・既定）
    //        'fit'  … 従来どおり図案全体を用紙に合わせて縮小（用紙モードが無い図案・はみ出し時の逃げ道）
    var TP = (typeof window !== 'undefined') ? window.TracePaper : null;
    var paper = doc.paper || null;
    var canReal = !!(TP && paper && paper.cellMM &&
      TP.fitsOnPage(doc.grid.w, doc.grid.h, paper.cellMM, doc.grid.cellAspect, paper.orientation).ok);
    var state = {
      color: !(opts && opts.color === false),
      scale: (opts && opts.scale) || (canReal ? 'real' : 'fit'),
      // R11 印刷倍率。既定は 1.0＝R10の等倍（実寸）。等倍のときだけ倍率を選べる。
      zoom: (TP && opts && opts.zoom) ? TP.clampZoom(opts.zoom) : 1,
      // R11 印刷時の紙の向き。既定は作った時の向き（doc.paper）＝R10と同じ。ここで変えても図案は変えない
      // （印刷だけの向き。よこ長の図案は「よこ」の方が大きく刷れる）。
      orient: (paper && paper.orientation === 'landscape') ? 'landscape' : 'portrait'
    };
    if (state.scale === 'real' && !TP) state.scale = 'fit';
    var built = buildChartSVG(doc, vr, cfg, state);
    var ov = document.getElementById('trace-chart-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'trace-chart-overlay';
      document.body.appendChild(ov);
    }
    // ★ 既定はカラー。白黒は「オプトアウト」側に置く（チェックを探させないと色が出ない設計にしない・R8）。
    ov.innerHTML =
      '<div class="tco-bar">' +
        '<span class="tco-mode">糸の色そのままカラーで印刷します</span>' +
        '<label class="tco-check" title="チェックを入れると、色を使わず記号だけの白黒チャートになります（モノクロ機・コピー用）">' +
          '<input type="checkbox" id="tco-mono"' + (state.color ? '' : ' checked') + '> 白黒（記号だけ）で印刷する' +
        '</label>' +
        '<button id="tco-print" class="btn-primary">印刷</button>' +
        '<button id="tco-png" class="btn-small" title="いまの図案を1枚の画像にして保存します（分割印刷ではありません）">PNG保存</button>' +
        '<button id="tco-close" class="btn-small">閉じる</button>' +
      '</div>' +
      // ── 等倍印刷（R10・伎海裁定 2026-08-11「作成画面をA4にして、そのままA4 1枚に刷る」）──
      '<div class="tco-bar tco-bar2">' +
        '<label class="tco-size-lbl" for="tco-scale">印刷の大きさ</label>' +
        '<select id="tco-scale" title="等倍＝作成画面のマス目の実寸(mm)そのままでA4 1枚に刷ります。分割はしません。">' +
          '<option value="real"' + (state.scale === 'real' ? ' selected' : '') + (canReal ? '' : ' disabled') +
            '>等倍（実寸そのまま・A4 1枚）</option>' +
          '<option value="fit"' + (state.scale === 'fit' ? ' selected' : '') + '>用紙に合わせて縮小（1枚）</option>' +
        '</select>' +
        '<span class="tco-plan" id="tco-plan">—</span>' +
      '</div>' +
      // ── 倍率（R11・伎海FB 2026-08-17）。本命は「A4いっぱいに大きく」＝ワンクリックで紙を使い切る。
      //    既定は100%＝実寸（R10のまま）。100%以外は「実寸ではありません」を画面にも紙にも出す。 ──
      '<div class="tco-bar tco-zoombar">' +
        '<button id="tco-fit-a4" class="btn-primary" title="図案がA4 1枚にいっぱいに入る大きさへ自動で拡大します（実寸ではなくなります）。刺し図が小さくて見にくい時はこれ。">' +
          'A4いっぱいに大きく' +
        '</button>' +
        '<label class="tco-size-lbl" for="tco-zoom">倍率</label>' +
        '<select id="tco-zoom" title="紙に出る図案の大きさ。100%＝作成画面のマス目の実寸そのまま（既定）。100%以外は実寸ではありません。紙は常にA4 1枚＝入らない分は切れます（分割はしません）。">' +
          zoomOptions(state.zoom) +
        '</select>' +
        '<button id="tco-zoom-100" class="btn-small" title="実寸（マス目のmmが定規どおり）に戻します">実寸100%に戻す</button>' +
        '<label class="tco-size-lbl" for="tco-orient">紙の向き</label>' +
        '<select id="tco-orient" title="印刷する紙の向き（図案そのものは変わりません）。よこ長の図案は「よこ」にすると大きく刷れます。「A4いっぱいに大きく」は大きく刷れる方を自動で選びます。">' +
          '<option value="portrait"' + (state.orient === 'portrait' ? ' selected' : '') + '>A4 たて</option>' +
          '<option value="landscape"' + (state.orient === 'landscape' ? ' selected' : '') + '>A4 よこ</option>' +
        '</select>' +
        '<span class="tco-plan" id="tco-zoomnote">—</span>' +
      '</div>' +
      '<div class="tco-body"><div class="tco-sheet">' + built.svgString + '</div></div>' +
      '<p class="tco-tip">色が出ない時は、プリンタ側の設定が「白黒／グレースケール」になっていないか確認してください（印刷画面で「カラー」を選ぶ）。<br>' +
      '布の色（方眼の地）もそのまま刷ります。濃い布はインクを多く使うので、節約したい時は「白黒（記号だけ）で印刷する」を使ってください。<br>' +
      '<b>等倍</b>で刷る時は、印刷画面を<b>用紙A4・拡大縮小100%（既定）・余白 既定</b>のままにしてください（変えるとマス目の実寸がずれます）。<br>' +
      '<b>「A4いっぱいに大きく」</b>＝図案がA4 1枚に最大サイズで入る倍率を自動で計算して拡大します（刺し図が小さくて見にくい時用）。' +
      '<b>倍率が100%以外だと実寸ではありません</b>（「実寸100%に戻す」で戻ります）。紙は常に<b>A4 1枚</b>＝入りきらない分は切れます（分割・貼り合わせはしません）。PNG保存は倍率の影響を受けません。</p>';
    ov.style.display = 'block';

    var body = ov.querySelector('.tco-body');
    var planEl = document.getElementById('tco-plan');

    // 等倍A4横のときだけ @page を landscape に差し替える（既定の @page は css/editor.css の A4 portrait）
    function setPageRule(orientation) {
      var id = 'tco-page-rule';
      var el = document.getElementById(id);
      if (orientation !== 'landscape') { if (el && el.parentNode) el.parentNode.removeChild(el); return; }
      if (!el) { el = document.createElement('style'); el.id = id; document.head.appendChild(el); }
      el.textContent = '@media print { @page { size: A4 landscape; margin: 10mm; } }';
    }

    // 印刷に使う紙（向きだけ画面で差し替えられる。図案＝doc.paper は変えない）
    function effPaper() {
      return paper ? { cellMM: paper.cellMM, orientation: state.orient } : null;
    }
    // いまの図案が「A4いっぱい」に入る倍率（R11の本命）。紙・マス目の実寸から純関数で出す。
    function a4FitZoom(orient) {
      var TPx = window.TracePaper;
      if (!TPx || !paper || !paper.cellMM) return 1;
      var f = TPx.fitGrid(paper.cellMM, doc.grid.cellAspect, orient || state.orient);
      return TPx.fitZoom(f, doc.grid.w, doc.grid.h);
    }
    // たて/よこのうち「大きく刷れる方」を選ぶ（よこ長の図案は よこ の方が明らかに大きくなる）
    function bestA4Fit() {
      var p = a4FitZoom('portrait'), l = a4FitZoom('landscape');
      return (l > p) ? { orient: 'landscape', zoom: l } : { orient: 'portrait', zoom: p };
    }

    function render() {
      var TPx = window.TracePaper;
      var zoomSel = document.getElementById('tco-zoom');
      var fitBtn = document.getElementById('tco-fit-a4');
      var b100 = document.getElementById('tco-zoom-100');
      var zoomNote = document.getElementById('tco-zoomnote');
      var orientSel = document.getElementById('tco-orient');
      if (state.scale === 'real' && TPx && paper && paper.cellMM) {
        var fitZ = a4FitZoom();
        if (zoomSel) { zoomSel.disabled = false; zoomSel.innerHTML = zoomOptions(state.zoom, fitZ); }
        if (fitBtn) fitBtn.disabled = false;
        if (b100) b100.disabled = (state.zoom === 1);
        if (orientSel) { orientSel.disabled = false; orientSel.value = state.orient; }
        var sheet = TPx.buildSheetSVG(doc, effPaper(), paperContext(doc, vr, cfg, state.color), { zoom: state.zoom });
        var pl = sheet.plan;
        body.innerHTML = '<div class="tco-page">' + sheet.svgString + '</div>' +
          (pl.cellsCut
            ? '<p class="tco-cutnote">⚠ この倍率だと図案が紙に入りきりません。' +
              '紙に出るのは<b>左上から ' + pl.cols + '×' + pl.rows + '目まで</b>（赤い破線から先は切れます）。' +
              '全部を大きく出したい時は「A4いっぱいに大きく」を押してください（分割・貼り合わせはしません）。</p>'
            : '');
        setPageRule(sheet.orientation);
        planEl.textContent = 'A4' + (sheet.orientation === 'landscape' ? 'よこ' : 'たて') + ' 1枚・' +
          (pl.isReal ? '等倍（マス ' + paper.cellMM + 'mm）' : TPx.zoomSummary(pl)) +
          (pl.cellsCut ? '　⚠ 紙に出るのは左上から ' + pl.cols + '×' + pl.rows + '目まで（右と下は切れます）' : '');
        planEl.className = 'tco-plan' + ((pl.cellsCut || !pl.isReal) ? ' warn' : '');
        if (zoomNote) {
          var atFit = Math.abs(state.zoom - fitZ) < 1e-9;
          var best = bestA4Fit();
          zoomNote.textContent = (atFit
            ? '✓ いまA4いっぱい（' + Math.round(fitZ * 100) + '%）・紙の上のマス ' + pl.cellMM.w + 'mm'
            : 'A4いっぱい＝' + Math.round(fitZ * 100) + '%（マス ' + pl.baseCellMM.w + 'mm → ' +
              (Math.round(pl.baseCellMM.w * fitZ * 10) / 10) + 'mm）') +
            (best.orient !== state.orient && best.zoom > fitZ * 1.05
              ? '　※ 紙を「A4 ' + (best.orient === 'landscape' ? 'よこ' : 'たて') + '」にすると ' +
                Math.round(best.zoom * 100) + '% まで大きくできます'
              : '');
          zoomNote.className = 'tco-plan' + (atFit ? ' warn' : '');
        }
        state.lastSheet = sheet;
      } else {
        // 「用紙に合わせて縮小」は元々そのページに合わせる縮尺＝倍率とは別物なので使わせない（100%に戻す）
        state.zoom = 1;
        if (zoomSel) { zoomSel.innerHTML = zoomOptions(1); zoomSel.disabled = true; }
        if (fitBtn) fitBtn.disabled = true;
        if (b100) b100.disabled = true;
        if (orientSel) orientSel.disabled = true;
        body.innerHTML = '<div class="tco-sheet">' + buildChartSVG(doc, vr, cfg, state).svgString + '</div>';
        setPageRule('portrait');
        planEl.textContent = 'A4 1枚（図案全体を用紙に合わせて縮小）' +
          (canReal ? '' : (paper && paper.cellMM ? '　※ いまのマス数はA4に入らないため等倍は選べません' : '　※「用紙（A4）」でマス目の実寸を決めると等倍で刷れます'));
        planEl.className = 'tco-plan';
        if (zoomNote) {
          zoomNote.textContent = '※ 倍率・A4いっぱいは「等倍（実寸そのまま）」のときだけ使えます';
          zoomNote.className = 'tco-plan';
        }
        state.lastSheet = null;
      }
    }

    document.getElementById('tco-scale').onchange = function () { state.scale = this.value; render(); };
    document.getElementById('tco-zoom').onchange = function () {
      state.zoom = (window.TracePaper ? window.TracePaper.clampZoom(this.value) : 1);
      render();
    };
    // ★ ワンクリックで「A4まるまる1枚に大きく」（ハートFB: 小さくて細かいところが見にくい）
    //   大きく刷れる方の向き（たて/よこ）も同時に選ぶ＝よこ長の図案を小さいまま刷らせない
    document.getElementById('tco-fit-a4').onclick = function () {
      var best = bestA4Fit();
      state.orient = best.orient; state.zoom = best.zoom;
      render();
    };
    document.getElementById('tco-zoom-100').onclick = function () { state.zoom = 1; render(); };
    document.getElementById('tco-orient').onchange = function () {
      state.orient = (this.value === 'landscape') ? 'landscape' : 'portrait';
      render();
    };
    document.getElementById('tco-close').onclick = function () { ov.style.display = 'none'; setPageRule('portrait'); };
    document.getElementById('tco-print').onclick = function () { window.print(); };
    document.getElementById('tco-png').onclick = function () { exportPNG(doc, vr, cfg, state); };
    document.getElementById('tco-mono').onchange = function () {
      state.color = !this.checked;
      render();
      var m = ov.querySelector('.tco-mode');
      if (m) m.textContent = state.color ? '糸の色そのままカラーで印刷します' : '記号だけの白黒で印刷します';
    };
    render();       // 既定（用紙モードなら等倍・無ければ従来の縮小）で紙面を出す
    return built;
  }

  // チャートSVG → PNG ダウンロード（画面のカラー切替と同じ opts で出す）
  function exportPNG(doc, vr, cfg, opts) {
    var built = buildChartSVG(doc, vr, cfg, opts);
    var svg = built.svgString;
    var blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var img = new Image();
    img.onload = function () {
      var scale = 2; // 高精細
      var canvas = document.createElement('canvas');
      canvas.width = built.width * scale;
      canvas.height = built.height * scale;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      var png = canvas.toDataURL('image/png');
      var a = document.createElement('a');
      a.href = png;
      a.download = 'kogin-chart-' + stamp() + '.png';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    };
    img.onerror = function () { URL.revokeObjectURL(url); alert('PNG書き出しに失敗しました'); };
    img.src = url;
  }

  function stamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  window.TraceChart = { buildChartSVG: buildChartSVG, open: open, exportPNG: exportPNG };
})();
