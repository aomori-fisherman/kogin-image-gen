/* gen-editor-smoke.cjs
   実 editor.html の DOM そのままの UIスモークテスト test/trace-editor-smoke.html を生成する。
   DOMコピーの陳腐化を避けるため、editor.html を毎回変換して作り直す（構造変更に自動追従）。
   使い方: node test/gen-editor-smoke.cjs → その後ヘッドレスChromeで trace-editor-smoke.html を開く。
   - css リンク除去（ロジック非依存・404ノイズ回避）
   - js の相対パス js/ → ../js/
   - confirm/alert/prompt をモックし、末尾にドライバ＋結果divを注入
   - localStorage は file:// でも実物が使えるので実物を使う（#19の保存系を本物で検証）。
     ただし前回実行の残りを消すため kogin-trace-* キーを起動前に全削除する。 */
'use strict';
const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(REPO, 'editor.html'), 'utf8');

html = html.replace(/<link rel="stylesheet"[^>]*>\s*/g, '');
html = html.replace(/src="js\//g, 'src="../js/');

const driver = `
<div id="trace-harness-result">PENDING</div>
<script>
  window.__alerts = [];
  window.alert = function (m) { window.__alerts.push(String(m)); };
  window.__confirms = [];
  window.__confirmReply = true;
  window.confirm = function (m) { window.__confirms.push(String(m)); return window.__confirmReply; };
  window.__prompts = [];
  window.__promptReply = undefined;   // undefined=既定値をそのまま採用（＝日時の既定名）
  window.prompt = function (m, def) { window.__prompts.push(String(m)); return window.__promptReply === undefined ? def : window.__promptReply; };
  // #19 前回実行の保存データを消してから起動（localStorage は file:// でも実物）
  try {
    var __ks = [];
    for (var __i = 0; __i < window.localStorage.length; __i++) { var __k = window.localStorage.key(__i); if (__k && __k.indexOf('kogin-trace-') === 0) __ks.push(__k); }
    for (var __j = 0; __j < __ks.length; __j++) window.localStorage.removeItem(__ks[__j]);
  } catch (e) {}
  window.__initErr = null;
  window.addEventListener('error', function (ev) { if (!window.__initErr) window.__initErr = (ev.message || '') + ' @ ' + (ev.filename || '') + ':' + (ev.lineno || ''); });
</script>
<script>
function runSmoke() {
  var out = document.getElementById('trace-harness-result');
  function done(o) { out.textContent = 'RESULT:' + JSON.stringify(o); }
  function $(id){ return document.getElementById(id); }
  function md(cx, cy) { var p = TraceApp.cellClientPoint(cx, cy); TraceApp.svg().dispatchEvent(new MouseEvent('mousedown', { clientX: p.clientX, clientY: p.clientY, bubbles: true, cancelable: true })); }
  function mm(cx, cy) { var p = TraceApp.cellClientPoint(cx, cy); window.dispatchEvent(new MouseEvent('mousemove', { clientX: p.clientX, clientY: p.clientY, bubbles: true })); }
  function mu(cx, cy) { var p = TraceApp.cellClientPoint(cx, cy); window.dispatchEvent(new MouseEvent('mouseup', { clientX: p.clientX, clientY: p.clientY, bubbles: true })); }
  function click(id){ var e=$(id); if(e) e.dispatchEvent(new MouseEvent('click',{bubbles:true})); }
  function key(k){ document.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true})); }
  function keyShift(k){ document.dispatchEvent(new KeyboardEvent('keydown',{key:k,shiftKey:true,bubbles:true,cancelable:true})); }
  function keyup(k){ document.dispatchEvent(new KeyboardEvent('keyup',{key:k,bubbles:true})); }
  function mdAlt(cx,cy){ var p=TraceApp.cellClientPoint(cx,cy); TraceApp.svg().dispatchEvent(new MouseEvent('mousedown',{clientX:p.clientX,clientY:p.clientY,altKey:true,bubbles:true,cancelable:true})); }
  // R13: o.ctrl=Ctrl+ホイール（ピンチも Chrome ではこれ）／o.shift／o.dx=横の量／o.mode=deltaMode。発火したイベントを返す（defaultPrevented を見る）。
  function wheelAt(cx,cy,dy,o){ o=o||{}; var p=TraceApp.cellClientPoint(cx,cy); var ev=new WheelEvent('wheel',{deltaY:dy,deltaX:o.dx||0,deltaMode:o.mode||0,ctrlKey:!!o.ctrl,shiftKey:!!o.shift,clientX:p.clientX,clientY:p.clientY,bubbles:true,cancelable:true}); TraceApp.svg().dispatchEvent(ev); return ev; }
  try {
    if (typeof TraceApp === 'undefined') { done({ ok:false, error:'TraceApp未定義(初期化失敗)', initErr: window.__initErr }); return; }
    var checks = {};

    // A. 実DOMで初期化・グリッド描画された（SVGに子要素あり）
    checks.a_init_noErr = window.__initErr === null;
    checks.a_svg_rendered = TraceApp.svg().childElementCount > 0;

    // B. 新レイアウト要素が実在する（リボン/左/右/新ツール/フィット/ステップ）
    checks.b_ribbon = !!$('ribbon');
    checks.b_ws_right = !!$('ws-right');
    checks.b_tool_break = !!$('tool-break');
    checks.b_clear_all = !!$('btn-clear-all');
    checks.b_fit_n = !!$('underlay-fit-n') && !!$('btn-underlay-fit-w') && !!$('btn-underlay-fit-h');
    checks.b_repeat_steps = !!$('repeat-steps');
    checks.b_help_button = !!$('btn-help');   // 「？使い方」ボタン（help.html へのリンク）
    // C. ツール名称の差別化（#11）
    checks.c_name_run = /ラン選択/.test($('tool-select').textContent);   // 左パネルのラン選択ボタン（id=tool-select）
    checks.c_name_rect = /矩形選択/.test($('tool-rect').textContent);

    // D. 右パネル既定は折りたたみ（collapsed）
    checks.d_right_collapsed_default = $('ws-right').classList.contains('collapsed') && $('ws').classList.contains('right-collapsed');
    click('btn-toggle-right');
    checks.d_right_toggles_open = !$('ws-right').classList.contains('collapsed');
    click('btn-toggle-right'); // 元へ

    // E. リボン格納トグル
    checks.e_ribbon_open_default = !$('ribbon').classList.contains('collapsed');
    click('btn-ribbon-toggle');
    checks.e_ribbon_collapses = $('ribbon').classList.contains('collapsed');
    click('btn-ribbon-toggle');

    // F. 導線ガード: rectSel無し→操作ボタンが is-disabled 表示（#11）
    TraceApp.reset(12, 4);
    checks.f_fill_disabledLook = TraceApp.isDisabledLook('btn-rect-fill');
    checks.f_repeat_disabledLook = TraceApp.isDisabledLook('btn-repeat');

    // G. 切れ目ツール: 実キャンバスのmousedownで境界に切れ目→float違反解消（#3/#5・実導線）
    TraceApp.reset(12, 2);
    TraceApp.setTool('pen'); TraceApp.setOddSnap(false); TraceApp.setActiveColor('r01');
    md(0,0); mm(7,0); mu(7,0);                 // 行0に8目 同色
    checks.g_pre_violation1 = TraceApp.violations() === 1;
    TraceApp.setTool('break');
    md(3,0);                                    // セル3中心→境界bx=round(3.5)=4 に切れ目
    checks.g_break_placed = TraceApp.hasBreak(0,4) === true;
    checks.g_post_violation0 = TraceApp.violations() === 0;
    md(3,0);                                    // 同じ境界を再クリック→切れ目トグルOFF→違反復活
    checks.g_break_toggled_off = TraceApp.hasBreak(0,4) === false && TraceApp.violations() === 1;

    // H. 消しゴム自由方向（行ロックなし・#9a）: 2行に塗り→跨いでドラッグ消去で両行が減る
    TraceApp.reset(12, 3);
    TraceApp.setTool('pen'); TraceApp.setActiveColor('b01');
    md(1,0); mm(5,0); mu(5,0);
    md(1,1); mm(5,1); mu(5,1);
    var beforeErase = TraceApp.cellCount();
    TraceApp.setTool('eraser');
    md(3,0); mm(3,1); mu(3,1);                  // 行0→行1 を跨いでドラッグ
    checks.h_eraser_crossed_rows = TraceApp.cellCount() < beforeErase;

    // I. 全消去（確認ダイアログ→true）→ cells 0・#9b
    TraceApp.reset(12, 2);
    TraceApp.setTool('pen'); TraceApp.setActiveColor('r01');
    md(0,0); mm(4,0); mu(4,0);
    checks.i_pre_cells = TraceApp.cellCount() === 5;
    click('btn-clear-all');
    checks.i_cleared = TraceApp.cellCount() === 0;

    // J. 下絵フィット導線: 下絵無しでフィット→クラッシュせずガイド提示（同期パス）
    TraceApp.reset(12, 2);
    $('underlay-fit-n').value = '10';
    click('btn-underlay-fit-w');
    checks.j_fit_guard = /下絵/.test(TraceApp.statusText());

    // ===== #12 デザインツール型の操作コア（ラウンド2） =====
    // K. ツール文字ショートカット（P/D/E/R/M/U/B）
    TraceApp.reset(12, 4); TraceApp.setTool('pen');
    key('e'); checks.k_key_e_eraser = TraceApp.getTool() === 'eraser';
    key('m'); checks.k_key_m_rect = TraceApp.getTool() === 'rect';
    key('b'); checks.k_key_b_break = TraceApp.getTool() === 'break';
    key('r'); checks.k_key_r_select = TraceApp.getTool() === 'select';
    key('u'); checks.k_key_u_underlay = TraceApp.getTool() === 'underlay';
    key('p'); checks.k_key_p_pen = TraceApp.getTool() === 'pen';

    // L. 自由方向ペン（縦ドラッグを線分補間で連続塗り＝グラフィティ挙動）
    TraceApp.reset(12, 6); TraceApp.setTool('pen'); TraceApp.setActiveColor('r01');
    md(2, 0); mm(2, 3); mu(2, 3);          // 縦4マス
    checks.l_pen_vertical4 = TraceApp.cellCount() === 4;
    checks.l_pen_vertical_cells = TraceApp.cellAt(2, 0) === 'r01' && TraceApp.cellAt(2, 1) === 'r01' && TraceApp.cellAt(2, 2) === 'r01' && TraceApp.cellAt(2, 3) === 'r01';

    // M. 消しゴム補間（1移動の大ジャンプでも隙間なく消える）
    TraceApp.reset(12, 6); TraceApp.setTool('pen'); TraceApp.setActiveColor('b01');
    md(4, 0); mm(4, 4); mu(4, 4);          // 縦5マス
    var beforeErase2 = TraceApp.cellCount();
    TraceApp.setTool('eraser');
    md(4, 0); mm(4, 4); mu(4, 4);          // 端から端まで1移動
    checks.m_eraser_gapfree = beforeErase2 === 5 && TraceApp.cellCount() === 0;

    // N. スポイト（Alt+クリックで塗られた色を取得・塗らない）
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.setActiveColor('r01');
    md(1, 1); mm(3, 1); mu(3, 1);          // r01 を3マス
    TraceApp.setActiveColor('b01');
    checks.n_before_b01 = TraceApp.activeColorId() === 'b01';
    mdAlt(2, 1);                            // r01 のマスを Alt+クリック
    checks.n_eyedrop_picked = TraceApp.activeColorId() === 'r01';
    checks.n_eyedrop_noPaint = TraceApp.cellCount() === 3;

    // O. ホイール（R13 #30 で #12 の「ホイール＝ズーム」を変更・伎海FB 2026-12-11）
    //    Ctrl なし＝図面の移動＝ブラウザ既定のスクロールに任せる（倍率は変わらず、preventDefault もしない）。
    //    Ctrl+ホイール（物理 Ctrl キーを押している）＝ズーム。回した量に比例（deltaY=100 で ×1.15＝約1段）・端数はため込む・min/max でクランプ。
    //    ピンチ（R13追補: ctrlKey は立つが Ctrl の keydown が無い wheel）＝指の動きどおり exp(−deltaY/100)（Chrome は 2倍ピンチ＝deltaY 合計 −100·ln2）。
    //    ※ 合成イベントでは既定のスクロールが起きない（しかもここは CSS を剥がしている）ので、実際に枠が動くかは
    //      本物の入力を使う test/trace-wheel-cdp.cjs と trace-firstview-probe（手のひら）で測る。
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.zoomReset100();
    var z0 = TraceApp.getZoom();
    var evPlain = wheelAt(6, 2, 100);
    checks.o_plain_wheel_no_zoom = TraceApp.getZoom() === z0 && evPlain.defaultPrevented === false;   // 旧 o_wheel_out の置き換え
    var evShift = wheelAt(6, 2, 100, { shift: true }), evDx = wheelAt(6, 2, 0, { dx: 100 });
    checks.o_shift_and_dx_no_zoom = TraceApp.getZoom() === z0 && !evShift.defaultPrevented && !evDx.defaultPrevented;
    key('Control');                                                                        // ここから物理 Ctrl を押したまま＝マウスの Ctrl+ホイール
    checks.o_ctrl_key_tracked = TraceApp.isCtrlDown() === true;
    var evCtrl = wheelAt(6, 2, -100, { ctrl: true }); var zIn = TraceApp.getZoom();
    checks.o_ctrl_wheel_one_step = evCtrl.defaultPrevented === true && Math.abs(TraceApp.getZoomF() - z0 * 1.15) < 0.001 && zIn > z0 && zIn <= Math.round(z0 * 1.15);   // 旧 o_wheel_in の置き換え
    wheelAt(6, 2, 100, { ctrl: true });
    checks.o_ctrl_wheel_back = TraceApp.getZoom() === z0 && Math.abs(TraceApp.getZoomF() - z0) < 0.001;
    var evLine = wheelAt(6, 2, -3, { ctrl: true, mode: 1 });                              // 行単位（Firefox のマウス1ノッチ＝3行）
    checks.o_ctrl_wheel_lines = evLine.defaultPrevented && TraceApp.getZoomF() > z0 * 1.14 && TraceApp.getZoomF() < z0 * 1.16;
    // Ctrl を押したままの細かい deltaY（高分解能ホイール相当・deltaY=2 を20回）: 少しずつ（端まで飛ばない）＋小さな入力が消えない（端数をため込む）
    TraceApp.zoomReset100();
    for (var pi = 0; pi < 20; pi++) wheelAt(6, 2, -2, { ctrl: true });
    checks.o_ctrl_small_in_gentle = TraceApp.getZoom() === z0 + 1 && TraceApp.getZoomF() > z0 * 1.05 && TraceApp.getZoomF() < z0 * 1.06;   // 旧版は20回で28（上限）まで飛んだ
    TraceApp.zoomReset100();
    for (var pj = 0; pj < 20; pj++) wheelAt(6, 2, 2, { ctrl: true });
    checks.o_ctrl_small_out_gentle = TraceApp.getZoom() === z0 - 1;
    TraceApp.zoomReset100();
    for (var pk = 0; pk < 20; pk++) wheelAt(6, 2, -0.4, { ctrl: true });                 // 1回では整数の倍率が変わらない量でも
    checks.o_tiny_deltas_accumulate = TraceApp.getZoomF() > z0 * 1.01 && TraceApp.getZoomF() < z0 * 1.012;
    for (var wi = 0; wi < 40; wi++) wheelAt(6, 2, 100, { ctrl: true });
    checks.o_zoom_clamped_min = TraceApp.getZoom() === 4;
    wheelAt(6, 2, -100, { ctrl: true });
    checks.o_min_no_dead_zone = TraceApp.getZoom() === 5;                                  // 端で回しすぎても戻す時にすぐ効く
    for (var wj = 0; wj < 40; wj++) wheelAt(6, 2, -100, { ctrl: true });
    checks.o_zoom_clamped_max = TraceApp.getZoom() === 28;
    keyup('Control');
    checks.o_ctrl_key_released = TraceApp.isCtrlDown() === false;
    // ピンチ（R13追補・Ctrl の keydown なしの ctrlKey 付き wheel）＝指の動きどおり。2倍に広げる＝deltaY 合計 −100·ln2（Chrome の実測どおり17回前後に分かれて来る）
    var LN2x100 = 100 * Math.log(2);
    function pinch(scale, n) { var d = -100 * Math.log(scale) / n, last = null; for (var q = 0; q < n; q++) last = wheelAt(6, 2, d, { ctrl: true }); return last; }
    TraceApp.zoomReset100();
    var evPin = pinch(2, 17);
    checks.o_pinch_follows_in = evPin.defaultPrevented === true && Math.abs(TraceApp.getZoomF() - z0 * 2) < 1e-6 && TraceApp.getZoom() === z0 * 2;   // 10→20（R13 初版は ×1.10）
    pinch(0.5, 17);
    checks.o_pinch_follows_out = Math.abs(TraceApp.getZoomF() - z0) < 1e-6 && TraceApp.getZoom() === z0;
    pinch(2, 17); pinch(2, 17);                                                            // 20 からさらに2倍＝40 → 28 で止まる
    checks.o_pinch_clamped_max = TraceApp.getZoom() === 28 && TraceApp.getZoomF() === 28;
    TraceApp.zoomReset100();
    for (var pt = 0; pt < 20; pt++) wheelAt(6, 2, -0.4, { ctrl: true });                  // ピンチの小さな deltaY も消えない（exp(0.08)＝×1.083）
    checks.o_pinch_tiny_accumulate = Math.abs(TraceApp.getZoomF() - z0 * Math.exp(0.08)) < 1e-6;
    // 同じ量でも物理 Ctrl を押していればマウス扱い（×1.15^0.693＝×1.10）。window の blur で押下状態は解除（Ctrl を押したまま別ウィンドウへ行った時）
    TraceApp.zoomReset100();
    key('Control'); pinch(2, 17);
    checks.o_ctrl_held_is_mouse_rate = Math.abs(TraceApp.getZoomF() - z0 * Math.pow(1.15, Math.log(2))) < 1e-6;
    window.dispatchEvent(new Event('blur'));
    checks.o_ctrl_blur_resets = TraceApp.isCtrlDown() === false;
    TraceApp.zoomReset100(); pinch(2, 17);
    checks.o_after_blur_pinch_follows = Math.abs(TraceApp.getZoomF() - z0 * 2) < 1e-6;
    // 入力欄・select にフォーカスがあっても Ctrl の押下は追う（onKey の早期 return に巻き込まれない）
    var fld = document.querySelector('select, input');
    fld.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, bubbles: true, cancelable: true }));
    var downInField = TraceApp.isCtrlDown();
    fld.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', bubbles: true }));
    checks.o_ctrl_tracked_in_field = downInField === true && TraceApp.isCtrlDown() === false;
    TraceApp.zoomReset100();
    // 「下絵移動」ツール中のホイール＝下絵の拡縮（倍率は変えない）。R13追補で量に比例＝×1.1^(−deltaY/100)（1ノッチ ×1.1 は #12 と同じ）。
    // Space 押下中は下絵拡縮にしない（今のまま）。
    TraceApp.reset(40, 30); TraceApp.zoomReset100(); TraceApp.setUnderlayTest(200, 120, 1);
    TraceApp.setTool('underlay');
    var us0 = TraceApp.underlayWorld().scale, zu0 = TraceApp.getZoom();
    var evU = wheelAt(5, 5, -100);
    checks.o_underlay_wheel_scales = evU.defaultPrevented === true && Math.abs(TraceApp.underlayWorld().scale - us0 * 1.1) < 1e-9 && TraceApp.getZoom() === zu0;
    var us1 = TraceApp.underlayWorld().scale;
    key(' '); var evUS = wheelAt(5, 5, -100); keyup(' ');
    checks.o_underlay_space_kept = evUS.defaultPrevented === false && TraceApp.underlayWorld().scale === us1 && TraceApp.getZoom() === zu0;
    // 小さな deltaY は少しずつ（−10 で ×1.1^0.1）・10回で1ノッチ分（×1.1）・ピンチ（Ctrl keydown なしの ctrlKey）も同じ式・スライダーも同期
    var evUSm = wheelAt(5, 5, -10), us2 = TraceApp.underlayWorld().scale;
    var smallOk = evUSm.defaultPrevented === true && Math.abs(us2 - us1 * Math.pow(1.1, 0.1)) < 1e-9;
    for (var uq = 0; uq < 9; uq++) wheelAt(5, 5, -10);
    var us3 = TraceApp.underlayWorld().scale;
    var sl = document.getElementById('underlay-scale');
    checks.o_underlay_wheel_proportional = smallOk && Math.abs(us3 - us1 * 1.1) < 1e-9 && TraceApp.getZoom() === zu0 && (!!sl && +sl.value === Math.max(1, Math.min(200, Math.round(TraceApp.underlayWidthCells()))));
    var evUP = wheelAt(5, 5, -LN2x100, { ctrl: true });
    checks.o_underlay_pinch_same_formula = evUP.defaultPrevented === true && Math.abs(TraceApp.underlayWorld().scale - us3 * Math.pow(1.1, Math.log(2))) < 1e-9 && TraceApp.getZoom() === zu0;
    for (var uc = 0; uc < 40; uc++) wheelAt(5, 5, -300);
    var usMax = TraceApp.underlayWorld().scale;
    for (var ud = 0; ud < 80; ud++) wheelAt(5, 5, 300);
    checks.o_underlay_wheel_clamped = usMax === 10 && TraceApp.underlayWorld().scale === 0.1;
    TraceApp.setTool('pen');

    // P. Esc で既定ツール（ペン）へ戻る
    TraceApp.reset(12, 4); TraceApp.setTool('rect');
    key('Escape');
    checks.p_esc_to_pen = TraceApp.getTool() === 'pen';

    // Q. パン（Space+ドラッグ）はどのツールでも塗らずに移動（塗り介入なし）
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.setActiveColor('r01');
    key(' ');
    md(2, 2); var wasPanning = TraceApp.isPanning(); mm(5, 2); mu(5, 2);
    keyup(' ');
    checks.q_pan_intercepts = wasPanning === true && TraceApp.cellCount() === 0;

    // R. ホバーハイライト（ペン/消しゴムで現在セルを指す・他ツールでは消える）
    TraceApp.reset(12, 4); TraceApp.setTool('pen');
    mm(3, 2);
    var hc = TraceApp.hoverCell();
    checks.r_hover_pen = !!hc && hc.x === 3 && hc.y === 2 && hc.kind === 'pen';
    TraceApp.setTool('select'); mm(4, 2);
    checks.r_hover_cleared_nonpaint = TraceApp.hoverCell() === null;

    // ===== #13 ズームと下絵の一体化（R3・最優先） =====
    // 実描画された下絵<image>のpxをセル単位へ換算し、ズーム変更で下絵-グリッドの
    // 相対位置(left/top)・相対スケール(w/h)が不変（1pxもずれない）ことを数値検証。
    TraceApp.reset(40, 30); TraceApp.zoomReset100();      // zoom=init(10)
    TraceApp.setUnderlayTest(200, 120, 1);                // 下絵注入＋中央寄せ
    checks.s13_underlay_rendered = !!TraceApp.underlayRenderedPx();
    function ucellbox() {
      var u = TraceApp.underlayRenderedPx(); if (!u) return null;
      var PAD = TraceRender.PAD, z = TraceApp.getZoom(), asp = TraceApp.getDoc().grid.cellAspect;
      return { left: (u.x - PAD) / z, top: (u.y - PAD) / (z * asp), w: u.w / z, h: u.h / (z * asp) };
    }
    var ub1 = ucellbox();                                 // zoom=10 での下絵ボックス（セル単位）
    TraceApp.setZoom(22);
    var ub2 = ucellbox();                                 // zoom=22 での下絵ボックス（セル単位）
    function near(a, b) { return Math.abs(a - b) < 0.02; }
    checks.s13_left_fixed = near(ub1.left, ub2.left);
    checks.s13_top_fixed = near(ub1.top, ub2.top);
    checks.s13_w_fixed = near(ub1.w, ub2.w);
    checks.s13_h_fixed = near(ub1.h, ub2.h);

    // ===== #14 下絵の表示ON/OFF（H キー・データ保持） =====
    TraceApp.reset(20, 10); TraceApp.zoomReset100(); TraceApp.setUnderlayTest(100, 60, 1);
    checks.s14_visible_default = TraceApp.underlayVisible() === true && !!TraceApp.underlayRenderedPx();
    key('h');                                             // 非表示へ
    checks.s14_hidden_after_h = TraceApp.underlayVisible() === false && TraceApp.underlayRenderedPx() === null;
    checks.s14_data_kept = !!TraceApp.getDoc().underlay;  // データ・位置・スケールは保持
    key('h');                                             // 再表示
    checks.s14_reshow = TraceApp.underlayVisible() === true && !!TraceApp.underlayRenderedPx();

    // ===== #15 キャンバス直接D&D（オーバーレイ＋ハンドラ存在） =====
    TraceApp.reset(20, 10);
    checks.s15_hint_exists = !!$('canvas-dnd-hint');
    checks.s15_hint_hidden_default = $('canvas-dnd-hint').classList.contains('hidden');
    var wsc = $('ws-canvas');
    var over = new Event('dragover', { bubbles: true, cancelable: true }); over.dataTransfer = { types: ['Files'], files: [] };
    wsc.dispatchEvent(over);
    checks.s15_hint_shows_on_dragover = !$('canvas-dnd-hint').classList.contains('hidden');
    var lv = new Event('dragleave', { bubbles: true, cancelable: true }); lv.dataTransfer = { types: ['Files'] };
    wsc.dispatchEvent(lv);
    checks.s15_hint_hides_on_leave = $('canvas-dnd-hint').classList.contains('hidden');

    // ===== #16 マス目数の数値設定UI（上部リボン・右パネルと双方向同期） =====
    TraceApp.reset(12, 4);
    checks.s16_top_inputs_exist = !!$('grid-w-top') && !!$('grid-h-top') && !!$('btn-grid-apply');
    $('grid-w-top').value = '30'; $('grid-h-top').value = '20';
    click('btn-grid-apply');
    checks.s16_grid_applied = TraceApp.getDoc().grid.w === 30 && TraceApp.getDoc().grid.h === 20;
    checks.s16_synced_right = $('grid-w').value === '30' && $('grid-h').value === '20';

    // ===== #17 全画面（フォーカス）モード（R4・F/Esc/ボタン・全画面中もツール/ズーム有効） =====
    TraceApp.reset(12, 4); TraceApp.setTool('pen');
    checks.s17_toggle_exists = !!$('btn-focus-toggle');
    checks.s17_off_default = document.body.className.indexOf('focus-mode') < 0 && TraceApp.focusMode() === false;
    key('f');                                             // 全画面ON
    checks.s17_on_after_f = document.body.className.indexOf('focus-mode') >= 0 && TraceApp.focusMode() === true;
    key('e'); checks.s17_tool_in_focus = TraceApp.getTool() === 'eraser';        // 全画面中もツールショートカット有効
    var zf0 = TraceApp.getZoom(); key('Control'); wheelAt(6, 2, -100, { ctrl: true }); keyup('Control');            // R13: ズームは Ctrl+ホイール（Ctrl なしは移動）
    checks.s17_zoom_in_focus = TraceApp.getZoom() > zf0;                          // 全画面中も Ctrl+ホイールのズーム有効
    key('Escape');                                        // Esc=全画面解除のみ・ツールは保持
    checks.s17_off_after_esc = TraceApp.focusMode() === false;
    checks.s17_tool_kept_after_esc = TraceApp.getTool() === 'eraser';
    click('btn-focus-toggle'); checks.s17_on_after_btn = TraceApp.focusMode() === true;
    click('btn-focus-toggle'); checks.s17_off_after_btn = TraceApp.focusMode() === false;

    // ===== #20 キャンバス上部バーのツール選択（R6・全画面/通常で同じ場所・既存setTool再利用） =====
    function pick(v) { var s = $('tool-picker'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }
    TraceApp.reset(12, 4); TraceApp.setTool('pen');
    checks.s20_select_exists = !!$('tool-picker');
    checks.s20_no_floating_palette = !document.getElementById('focus-tools') && document.querySelectorAll('.ft-btn').length === 0;   // 旧フローティングは撤去済み
    checks.s20_in_toolbar = !!document.querySelector('.canvas-toolbar #tool-picker');   // 元から場所を取っていた枠の中（方眼を新たに覆わない）
    var opts = $('tool-picker').options;
    checks.s20_options_all_tools = opts.length === 8 && opts[0].value === 'pen' && $('tool-picker').querySelector('option[value=eraser]') !== null &&
      opts[7].value === 'hand';   // R13 で「移動（手のひら）」を足して 7→8
    checks.s20_option_labels = /ペン/.test(opts[0].textContent) && /P/.test(opts[0].textContent);   // ツール名＋キー併記
    checks.s20_value_is_current = $('tool-picker').value === 'pen';                    // 選択中＝現在ツール（旧 cur-tool-name の役割）
    // 通常モード: 選択でツールが切り替わり、実際に塗れる／消せる
    pick('eraser'); checks.s20_pick_eraser = TraceApp.getTool() === 'eraser';
    pick('pen'); md(2, 1); mm(6, 1); mu(6, 1);
    checks.s20_paint_after_pick = TraceApp.getTool() === 'pen' && TraceApp.cellCount() === 5;
    pick('eraser'); md(4, 1); mm(6, 1); mu(6, 1);
    checks.s20_erase_after_pick = TraceApp.cellCount() === 2;                          // 5→2＝消しゴムが効いている
    // ショートカットは従来どおり（selectにフォーカスが残らない＝blur済み）＋selectの表示も追従
    key('p');
    checks.s20_shortcut_still_works = TraceApp.getTool() === 'pen' && $('tool-picker').value === 'pen';
    key('u'); checks.s20_select_follows_key = $('tool-picker').value === 'underlay';
    // 全画面でも同じ要素・同じ操作（.canvas-toolbar は focus-mode でも残る）
    key('f'); checks.s20_focus_on = TraceApp.focusMode() === true;
    checks.s20_select_alive_in_focus = !!$('tool-picker') && document.body.contains($('tool-picker'));
    pick('eraser'); checks.s20_pick_in_focus = TraceApp.getTool() === 'eraser' && $('tool-picker').value === 'eraser';
    pick('rect');   // 全画面中の範囲選択は無効化せず、次の一手をステータスで案内する
    checks.s20_rect_hint_in_focus = TraceApp.getTool() === 'rect' && /Esc/.test($('canvas-status').textContent);
    pick('pen');
    key('Escape'); checks.s20_focus_off = TraceApp.focusMode() === false && $('tool-picker').value === 'pen';
    TraceApp.reset(12, 4);

    // ===== #28/#29 R12 上部バー下のペン・消しゴム・糸色（全画面/通常で同じ場所・状態は左パネル/select/左の糸色と一致） =====
    // ここはロジック（状態の一致・実際に塗れる/消せる）を見る。「最初の画面に入るか」の実寸は trace-firstview-probe.html、
    // 見た目（44px・選択中の縁/✓・方眼に重ねない）は trace-focus-css-probe.html で本物の CSS を読んで測る。
    var ac28 = TraceApp.activeColorId();
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.setActiveColor('w01');
    var qb = $('quick-bar');
    function qtLit(t) { var b = $('qt-' + t); return !!b && b.classList.contains('active') && b.getAttribute('aria-pressed') === 'true'; }
    function qtSw(cid) { return $('qt-palette').querySelector('.sw[data-id="' + cid + '"]'); }
    function swOnly(boxId, cid) {
      var s = $(boxId).querySelectorAll('.sw'), n = 0, hit = false;
      for (var si = 0; si < s.length; si++) if (s[si].classList.contains('active')) { n++; if (s[si].getAttribute('data-id') === cid) hit = true; }
      return n === 1 && hit;
    }
    function clickEl(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    checks.s28_quickbar_exists = !!qb && !!$('qt-pen') && !!$('qt-eraser') && !!$('qt-palette');
    checks.s28_quickbar_in_canvas_panel = !!document.querySelector('.ws-canvas #quick-bar') && !$('trace-svg').contains(qb);
    // 並び: ツールの select のバー → ペン/消しゴム/糸色 → 方眼（方眼の上に浮かせず、方眼より上に置く）
    checks.s28_quickbar_order = !!(document.querySelector('.canvas-toolbar').compareDocumentPosition(qb) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      !!(qb.compareDocumentPosition($('canvas-wrap')) & Node.DOCUMENT_POSITION_FOLLOWING);
    checks.s28_initial_pen_lit = qtLit('pen') && !qtLit('eraser');
    click('qt-eraser');
    checks.s28_click_eraser = TraceApp.getTool() === 'eraser' && $('tool-picker').value === 'eraser' &&
      $('tool-eraser').classList.contains('active') && !$('tool-pen').classList.contains('active') && qtLit('eraser') && !qtLit('pen');
    click('qt-pen');
    checks.s28_click_pen = TraceApp.getTool() === 'pen' && $('tool-picker').value === 'pen' &&
      $('tool-pen').classList.contains('active') && !$('tool-eraser').classList.contains('active') && qtLit('pen') && !qtLit('eraser');
    key('e'); checks.s28_follow_key_e = qtLit('eraser') && !qtLit('pen');              // キーボードで切り替えても追従
    click('tool-pen'); checks.s28_follow_left_btn = qtLit('pen') && !qtLit('eraser');   // 左パネルで切り替えても追従
    pick('diag'); checks.s28_other_tool_unlit = !qtLit('pen') && !qtLit('eraser') && $('tool-diag').classList.contains('active');
    click('qt-pen');
    md(0, 0); mm(3, 0); mu(3, 0);                                                        // ここから押したペンで4目塗れる
    checks.s28_paint_after_qt = TraceApp.cellCount() === 4;
    click('qt-eraser'); md(2, 0); mm(3, 0); mu(3, 0);                                    // ここから押した消しゴムで2目消える
    checks.s28_erase_after_qt = TraceApp.cellCount() === 2;
    click('qt-pen');
    var qsws = $('qt-palette').querySelectorAll('.sw');
    checks.s29_qt_palette_all = qsws.length === TRACE_CONFIG.PALETTE.length && qsws[0].tagName === 'BUTTON' &&
      qsws[0].getAttribute('data-id') === TRACE_CONFIG.PALETTE[0].id;
    checks.s29_initial_color_lit = swOnly('qt-palette', 'w01') && qtSw('w01').getAttribute('aria-pressed') === 'true';
    clickEl(qtSw('y01'));
    checks.s29_qt_pick_color = TraceApp.activeColorId() === 'y01' && swOnly('qt-palette', 'y01') && swOnly('palette', 'y01') &&
      qtSw('y01').getAttribute('aria-pressed') === 'true' && qtSw('w01').getAttribute('aria-pressed') === 'false' &&
      /山吹/.test($('active-color').textContent);                                       // 左パネルの「選択中:」表示も追従
    md(5, 1); mu(5, 1);
    checks.s29_paint_with_qt_color = TraceApp.cellAt(5, 1) === 'y01';
    clickEl($('palette').querySelector('.sw[data-id="b01"]'));                           // 左パネルで選んでも上が追従
    checks.s29_follow_left_palette = swOnly('qt-palette', 'b01') && qtSw('b01').getAttribute('aria-pressed') === 'true';
    mdAlt(5, 1);                                                                         // スポイト（Alt+クリック）でも追従
    checks.s29_follow_eyedropper = TraceApp.activeColorId() === 'y01' && swOnly('qt-palette', 'y01') && swOnly('palette', 'y01');
    TraceApp.setTool('select'); md(0, 0);                                                // ラン選択中は再着色（左パネルと同じふるまい）
    clickEl(qtSw('r01'));
    checks.s29_recolor_in_select = TraceApp.cellAt(0, 0) === 'r01' && TraceApp.cellAt(1, 0) === 'r01' && TraceApp.activeColorId() === 'y01';
    // 全画面の中でも同じ要素・同じ操作（ペン→消しゴム→色）
    click('qt-pen'); key('f');
    checks.s28_focus_on = TraceApp.focusMode() === true && document.body.contains(qb);
    click('qt-eraser');
    checks.s28_focus_eraser = TraceApp.getTool() === 'eraser' && $('tool-picker').value === 'eraser' && qtLit('eraser') && $('tool-eraser').classList.contains('active');
    click('qt-pen');
    checks.s28_focus_pen = TraceApp.getTool() === 'pen' && $('tool-picker').value === 'pen' && qtLit('pen') && $('tool-pen').classList.contains('active');
    clickEl(qtSw('g01'));
    checks.s29_focus_color = TraceApp.activeColorId() === 'g01' && swOnly('palette', 'g01') && swOnly('qt-palette', 'g01');
    checks.s28_focus_still_on = TraceApp.focusMode() === true;                           // 押しても全画面は抜けない
    key('Escape');
    checks.s28_focus_off = TraceApp.focusMode() === false && qtLit('pen') && swOnly('qt-palette', 'g01');
    // 「▾ メニュー」で開け閉めでき、aria-expanded が追従（画面の大きさでの自動開閉は trace-firstview-probe で実寸検証）
    var rb0 = TraceApp.ribbonCollapsed();
    click('btn-ribbon-toggle');
    checks.s28_ribbon_toggle = TraceApp.ribbonCollapsed() === !rb0 && $('btn-ribbon-toggle').getAttribute('aria-expanded') === (rb0 ? 'true' : 'false');
    click('btn-ribbon-toggle');
    checks.s28_ribbon_toggle_back = TraceApp.ribbonCollapsed() === rb0 && $('btn-ribbon-toggle').getAttribute('aria-expanded') === (rb0 ? 'false' : 'true') &&
      TraceApp.ribbonAutoClosed() === false;
    checks.s28_ribbon_query = TraceApp.ribbonAutoQuery().indexOf('max-height: 600px') >= 0 && TraceApp.ribbonAutoQuery().indexOf('max-width: 960px') >= 0;   // ドライバはテンプレート文字列＝バックスラッシュ入りの正規表現は使わない（エスケープが消える）
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.setActiveColor(ac28);        // 後続のテストに状態を持ち越さない

    // ===== #30 R13 ズーム −／＋／全体（ツールの select と同じ段）と「移動（手のひら）」ツール（伎海FB 2026-12-11） =====
    // ここはロジック（倍率・状態の一致・塗りが変わらない）。最初の画面に入るか・実際に枠が動くかは trace-firstview-probe と trace-wheel-cdp.cjs。
    var ac30 = TraceApp.activeColorId();
    TraceApp.reset(40, 30); TraceApp.setTool('pen'); TraceApp.zoomReset100();
    checks.s30_zoom_btns_exist = !!$('qt-zoom-out') && !!$('qt-zoom-in') && !!$('qt-zoom-fit');
    checks.s30_zoom_btns_in_toolbar = !!document.querySelector('.canvas-toolbar #qt-zoom-in') && !!document.querySelector('.canvas-toolbar #qt-zoom-out') &&
      !!document.querySelector('.canvas-toolbar #qt-zoom-fit');                          // ツールの select と同じ段（上の列に段を足さない）
    checks.s30_zoom_btns_not_tools = !$('qt-zoom-in').hasAttribute('data-tool') && !$('qt-zoom-fit').hasAttribute('data-tool');   // 選択状態を持たない
    var zb0 = TraceApp.getZoom();
    click('qt-zoom-in'); var zb1 = TraceApp.getZoom();
    checks.s30_zoom_in = zb1 === Math.round(zb0 * 1.25);                                 // 1段（×1.25）
    click('qt-zoom-out');
    checks.s30_zoom_out = TraceApp.getZoom() < zb1 && TraceApp.getZoom() === Math.round(zb1 * 0.8);
    TraceApp.setZoom(27); click('qt-zoom-in'); var zAtMax = TraceApp.getZoom(); click('qt-zoom-in');
    checks.s30_zoom_in_clamped = zAtMax === 28 && TraceApp.getZoom() === 28;               // 端の手前でも必ず1目・端で止まる
    TraceApp.setZoom(5); click('qt-zoom-out'); var zAtMin = TraceApp.getZoom(); click('qt-zoom-out');
    checks.s30_zoom_out_clamped = zAtMin === 4 && TraceApp.getZoom() === 4;
    TraceApp.setZoom(25); click('qt-zoom-fit'); var zFitQt = TraceApp.getZoom();
    TraceApp.setZoom(25); TraceApp.zoomFit();
    checks.s30_zoom_fit_same = zFitQt === TraceApp.getZoom();                              // 全体＝既存 zoomFit
    TraceApp.setZoom(10); click('btn-zoom-in'); var zRb = TraceApp.getZoom();
    TraceApp.setZoom(10); click('qt-zoom-in');
    checks.s30_ribbon_same_step = zRb === TraceApp.getZoom();                              // リボンの −／＋も同じ動き（旧 ±2 を統一）
    TraceApp.setZoom(15); key('Control'); wheelAt(3, 3, -40, { ctrl: true }); keyup('Control'); click('qt-zoom-in');   // マウスの Ctrl+ホイールで端数を作る
    checks.s30_button_resets_fraction = TraceApp.getZoomF() === TraceApp.getZoom();       // ボタンの後は端数を持ち越さない
    // 移動（手のひら）: 上の列・左パネル・select・キー（G / 8）のどこで選んでも全部の場所がそろう
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.setActiveColor('r01');
    md(0, 0); mm(3, 0); mu(3, 0);                                                          // 4目塗っておく
    checks.s30_hand_exists = !!$('qt-hand') && !!$('tool-hand') && !!$('tool-picker').querySelector('option[value=hand]') &&
      /移動/.test($('qt-hand').textContent) && /手のひら/.test($('tool-hand').textContent);
    function handSynced() {
      return TraceApp.getTool() === 'hand' && $('tool-picker').value === 'hand' && $('tool-hand').classList.contains('active') &&
        qtLit('hand') && !qtLit('pen') && !qtLit('eraser') && !$('tool-pen').classList.contains('active') &&
        document.querySelectorAll('.tool-btn.active').length === 1;
    }
    click('qt-hand');
    checks.s30_hand_click_synced = handSynced();
    checks.s30_hand_cursor_grab = TraceApp.svg().classList.contains('mode-pan');
    var cellsBefore = JSON.stringify(TraceApp.getDoc().cells), undoBefore = $('btn-undo').disabled;
    md(1, 0); var handPanning = TraceApp.isPanning(); mm(8, 2); mu(8, 2);                  // 塗られたマスの上からドラッグ
    checks.s30_hand_drag_pans = handPanning === true && TraceApp.isPanning() === false;
    checks.s30_hand_drag_cells_same = JSON.stringify(TraceApp.getDoc().cells) === cellsBefore && TraceApp.cellCount() === 4;
    md(10, 3); mm(11, 3); mu(11, 3);                                                       // 空のマスの上でも塗らない
    checks.s30_hand_no_paint_empty = TraceApp.cellCount() === 4 && TraceApp.cellAt(10, 3) === null && $('btn-undo').disabled === undoBefore;
    TraceApp.setActiveColor('b01'); mdAlt(1, 0);                                           // Alt+クリックのスポイトは手のひら中も効く
    checks.s30_hand_alt_eyedropper = TraceApp.activeColorId() === 'r01' && TraceApp.getTool() === 'hand';
    key('Escape');
    checks.s30_esc_to_pen = TraceApp.getTool() === 'pen' && qtLit('pen') && !qtLit('hand') && $('tool-picker').value === 'pen';   // Esc＝ペンへ（今のまま）
    key('g'); checks.s30_key_g = handSynced();
    key('p'); key('8'); checks.s30_key_8 = handSynced();
    var uvis0 = TraceApp.underlayVisible(); key('h');
    checks.s30_h_still_underlay = TraceApp.underlayVisible() === !uvis0 && TraceApp.getTool() === 'hand';   // H は下絵の表示のまま（衝突しない）
    key('h');
    click('tool-pen'); click('tool-hand'); checks.s30_left_btn = handSynced();
    pick('pen'); pick('hand'); checks.s30_select_pick = handSynced();
    click('qt-pen'); checks.s30_back_to_pen = TraceApp.getTool() === 'pen' && qtLit('pen') && !qtLit('hand') && !$('tool-hand').classList.contains('active');
    // 全画面の中でも上の列の手のひらと −／＋／全体 が使える（押しても全画面は抜けない）
    key('f');
    click('qt-hand'); checks.s30_focus_hand = TraceApp.focusMode() === true && handSynced();
    var zfo = TraceApp.getZoom(); click('qt-zoom-in'); var zfi = TraceApp.getZoom(); click('qt-zoom-out');
    checks.s30_focus_zoom = zfi > zfo && TraceApp.getZoom() < zfi;
    click('qt-zoom-fit');
    checks.s30_focus_still_on = TraceApp.focusMode() === true && TraceApp.getTool() === 'hand';
    key('Escape'); key('Escape');
    checks.s30_focus_esc_twice = TraceApp.focusMode() === false && TraceApp.getTool() === 'pen';
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.zoomReset100(); TraceApp.setActiveColor(ac30);

    // ===== #31/#32 R14 方眼の上の段を詰める・左のツール欄の開閉・上の段の取消／やり直し（伎海FB 2026-12-11） =====
    // ここはロジック（構造・開閉の状態と aria・取消／やり直しが効く・状態がそろう）。最初の画面に入るか・方眼の高さ・
    // 画面の大きさで自動に畳む／開き直すは trace-firstview-probe（実時間）と trace-focus-css-probe（本物の CSS）で測る。
    var tr14 = $('top-rows');
    checks.s31_top_rows_structure = !!tr14 && tr14.contains(document.querySelector('.canvas-toolbar')) && tr14.contains($('quick-bar')) &&
      tr14.contains($('qt-undo')) && tr14.contains($('qt-redo')) && tr14.contains($('btn-focus-toggle')) &&
      !!(tr14.compareDocumentPosition($('canvas-wrap')) & Node.DOCUMENT_POSITION_FOLLOWING) && !$('trace-svg').contains(tr14);
    checks.s31_header_toggles = !!document.querySelector('.ed-header #btn-left-toggle') && !!document.querySelector('.ed-header #btn-toggle-right') &&
      !!document.querySelector('.ed-header #btn-ribbon-toggle') && $('btn-left-toggle').getAttribute('aria-controls') === 'ws-left' && !!$('ws-left');
    var lc0 = TraceApp.leftCollapsed();
    checks.s31_left_initial_open = lc0 === false && $('btn-left-toggle').getAttribute('aria-expanded') === 'true';   // この窓（1400×1000）は畳まない
    click('btn-left-toggle');
    checks.s31_left_toggle_closes = TraceApp.leftCollapsed() === true && $('ws').classList.contains('left-collapsed') &&
      $('btn-left-toggle').getAttribute('aria-expanded') === 'false' && TraceApp.leftAutoClosed() === false;
    // 畳んでいる時に select でラン選択・矩形選択を選ぶ＝ステータスバーで「ツール欄を開くと範囲操作が出ます」
    pick('select'); var hintSel = $('canvas-status').textContent;
    pick('rect'); var hintRect = $('canvas-status').textContent;
    checks.s31_range_hint_when_collapsed = /ツール欄/.test(hintSel) && /ラン選択/.test(hintSel) && /ツール欄/.test(hintRect) && /矩形選択/.test(hintRect);
    pick('pen');
    checks.s31_pen_no_hint = !/ツール欄/.test($('canvas-status').textContent);
    // 左パネルを畳んでいても、上の段・左パネル（中身）・select の選択状態はそろう
    click('qt-eraser'); var syncE = TraceApp.getTool() === 'eraser' && $('tool-picker').value === 'eraser' && $('tool-eraser').classList.contains('active') && qtLit('eraser');
    click('qt-pen');
    click('btn-left-toggle');
    checks.s31_left_toggle_opens = TraceApp.leftCollapsed() === false && $('btn-left-toggle').getAttribute('aria-expanded') === 'true';
    checks.s31_state_synced_after_open = syncE && TraceApp.getTool() === 'pen' && $('tool-pen').classList.contains('active') && qtLit('pen') && $('tool-picker').value === 'pen';
    pick('select');
    checks.s31_open_no_toolbar_hint = !/ツール欄/.test($('canvas-status').textContent);   // 開いている時は従来どおり
    pick('pen');
    // 上の段の取消／やり直し＝左パネルと同じ doUndo/doRedo・押せる/押せないも左パネルとそろう
    TraceApp.reset(12, 4); TraceApp.setTool('pen');
    checks.s32_undo_disabled_initially = $('qt-undo').disabled === true && $('qt-redo').disabled === true && $('btn-undo').disabled === true;
    md(2, 1); mm(4, 1); mu(4, 1); var n32 = TraceApp.cellCount();
    checks.s32_undo_enabled_after_paint = n32 > 0 && $('qt-undo').disabled === false && $('btn-undo').disabled === false;
    click('qt-undo');
    checks.s32_qt_undo = TraceApp.cellCount() === 0 && $('qt-redo').disabled === false && $('btn-redo').disabled === false;
    click('qt-redo');
    checks.s32_qt_redo = TraceApp.cellCount() === n32 && $('qt-redo').disabled === true;
    // 全画面の中でも上の段の取消／やり直しが効く（全画面は抜けない）
    key('f'); md(6, 2); mu(6, 2); var n32f = TraceApp.cellCount();
    click('qt-undo'); var afterU = TraceApp.cellCount();
    click('qt-redo'); var afterR = TraceApp.cellCount();
    checks.s32_undo_in_focus = TraceApp.focusMode() === true && n32f === n32 + 1 && afterU === n32 && afterR === n32f;
    // 全画面＋ツール欄を畳んだ状態でラン選択＝全画面の案内（Esc で抜ける）が優先
    click('btn-left-toggle'); pick('select');
    checks.s31_focus_hint_first = /Esc/.test($('canvas-status').textContent);
    pick('pen'); key('Escape'); click('btn-left-toggle');
    checks.s31_cleanup = TraceApp.focusMode() === false && TraceApp.leftCollapsed() === false && TraceApp.getTool() === 'pen';
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.zoomReset100(); TraceApp.setActiveColor(ac30);

    // ===== #18(a) 下絵の大きさスライダー（R4・world単位・中心保持・zoom非依存） =====
    TraceApp.reset(40, 30); TraceApp.zoomReset100(); TraceApp.setUnderlayTest(200, 120, 1);
    checks.s18a_slider_exists = !!$('underlay-scale');
    var uw0 = TraceApp.underlayWorld();
    var wcx0 = uw0.x + uw0.w * uw0.scale / 2, wcy0 = uw0.y + uw0.h * uw0.scale / 2;   // world中心
    $('underlay-scale').value = '60';
    $('underlay-scale').dispatchEvent(new Event('input', { bubbles: true }));
    checks.s18a_width60 = Math.abs(TraceApp.underlayWidthCells() - 60) < 1;            // 横60目相当へ拡縮
    var uw1 = TraceApp.underlayWorld();
    var wcx1 = uw1.x + uw1.w * uw1.scale / 2, wcy1 = uw1.y + uw1.h * uw1.scale / 2;
    checks.s18a_center_kept = Math.abs(wcx1 - wcx0) < 0.01 && Math.abs(wcy1 - wcy0) < 0.01;   // 中心を保って拡縮
    checks.s18a_label = /60/.test($('uscale-val').textContent);

    // ===== #18(b) 下絵移動ツール中の矢印キー微移動（R4・world単位・Shift=1マス・cells不変） =====
    TraceApp.reset(40, 30); TraceApp.zoomReset100(); var ZREF = TraceApp.getZoom(); TraceApp.setUnderlayTest(200, 120, 1);
    TraceApp.setTool('underlay');
    var b0 = TraceApp.underlayWorld();
    key('ArrowRight');                                    // +1 world（x）
    var b1 = TraceApp.underlayWorld();
    checks.s18b_arrow_right_1world = Math.abs((b1.x - b0.x) - 1) < 0.001 && b1.y === b0.y;
    keyShift('ArrowRight');                               // +ZREF world（Shift=1マス）
    var b2 = TraceApp.underlayWorld();
    checks.s18b_shift_arrow_1cell = Math.abs((b2.x - b1.x) - ZREF) < 0.001;
    key('ArrowUp');                                       // -1 world（y）
    var b3 = TraceApp.underlayWorld();
    checks.s18b_arrow_up_1world = Math.abs((b3.y - b2.y) + 1) < 0.001;
    checks.s18b_cells_unaffected = TraceApp.cellCount() === 0;   // 下絵移動はcellsに影響しない

    // ===== #19 ブラウザ内保存メニュー（R5・localStorage実物で保存/一覧/開く/上書き/削除/容量超過） =====
    // T-a. UI要素と役割分担の注記（ファイル=バックアップ・端末間／ブラウザ内=この端末での続き）
    checks.s19_btn_save_named = !!$('btn-save-named');
    checks.s19_btn_open_library = !!$('btn-open-library');
    checks.s19_modal_exists = !!$('library-modal') && !!$('library-list') && !!$('btn-library-close');
    checks.s19_json_kept = !!$('btn-save') && !!$('load-file');                       // 既存のJSON保存/読込は残す
    var roleNote = $('file-role-note') ? $('file-role-note').textContent : '';
    checks.s19_role_note = /ブラウザ内保存/.test(roleNote) && /この端末/.test(roleNote) && /JSON/.test(roleNote) && /持ち出し|バックアップ/.test(roleNote);
    var warnNote = $('library-warn') ? $('library-warn').textContent : '';
    checks.s19_warn_note = /この端末のこのブラウザ/.test(warnNote) && /消/.test(warnNote) && /JSONで保存/.test(warnNote);
    checks.s19_storage_ready = TraceApp.libraryReady() === true;

    // T-b. メニューの開閉（初期hidden→開く→空表示→閉じる）
    TraceApp.reset(12, 4);
    checks.s19_modal_hidden_default = $('library-modal').classList.contains('hidden') && TraceApp.libraryIsOpen() === false;
    click('btn-open-library');
    checks.s19_modal_opens = !$('library-modal').classList.contains('hidden') && TraceApp.libraryIsOpen() === true;
    checks.s19_empty_note_shown = !$('library-empty').classList.contains('hidden') && TraceApp.libraryList().length === 0;
    click('btn-library-close');
    checks.s19_modal_closes = $('library-modal').classList.contains('hidden') && TraceApp.libraryIsOpen() === false;

    // T-c. 名前を付けて保存（既定名=日時）→ 一覧1件・メタ・サムネ・未保存フラグ解除
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.setActiveColor('r01');
    md(0, 0); mm(4, 0); mu(4, 0);                          // 5目塗る
    checks.s19_dirty_after_edit = TraceApp.isDirty() === true;
    var nPrompts = window.__prompts.length;
    click('btn-save-named');                                // prompt既定値（日時）で保存
    var lst = TraceApp.libraryList();
    checks.s19_prompted = window.__prompts.length === nPrompts + 1;
    checks.s19_saved_one = lst.length === 1;
    checks.s19_default_name_datetime = lst.length === 1 && /^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}$/.test(lst[0].name);
    checks.s19_meta_saved = lst.length === 1 && lst[0].w === 12 && lst[0].h === 4 && lst[0].cellCount === 5;
    checks.s19_thumb_dataurl = lst.length === 1 && /^data:image\\/png;base64,/.test(lst[0].thumb || '') && lst[0].thumb.length < 24000;
    checks.s19_thumb_in_dom = !!document.querySelector('#library-list img.lib-thumb');
    checks.s19_clean_after_save = TraceApp.isDirty() === false && TraceApp.currentLibId() === lst[0].id;
    var savedId = lst.length === 1 ? lst[0].id : null;

    // T-d. 一覧クリック（実DOMのボタン）で開く → 保存時の内容に戻る・メニューは閉じる
    TraceApp.reset(30, 20);                                 // 別状態（12×4→30×20・塗り0）
    checks.s19_reset_state = TraceApp.cellCount() === 0 && TraceApp.getDoc().grid.w === 30;
    TraceApp.openLibrary();
    var openBtn = document.querySelector('#library-list button[data-act="open"][data-id="' + savedId + '"]');
    checks.s19_open_btn_in_dom = !!openBtn;
    openBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    checks.s19_opened_cells = TraceApp.cellCount() === 5 && TraceApp.cellAt(0, 0) === 'r01' && TraceApp.cellAt(4, 0) === 'r01';
    checks.s19_opened_grid = TraceApp.getDoc().grid.w === 12 && TraceApp.getDoc().grid.h === 4;
    checks.s19_modal_closed_after_open = $('library-modal').classList.contains('hidden');
    checks.s19_clean_after_open = TraceApp.isDirty() === false;

    // T-e. 未保存の作業がある状態で開く → 確認が出る／キャンセルなら現状維持
    md(6, 2); mm(8, 2); mu(8, 2);                           // 3目追加（未保存）
    checks.s19_dirty_again = TraceApp.isDirty() === true && TraceApp.cellCount() === 8;
    var nConf = window.__confirms.length;
    window.__confirmReply = false;
    var openedWhenCancelled = TraceApp.openFromLibrary(savedId);
    window.__confirmReply = true;
    var lastConf = window.__confirms[window.__confirms.length - 1] || '';
    checks.s19_confirm_asked = window.__confirms.length === nConf + 1 && /名前を付けて保存/.test(lastConf) && /置き換わ/.test(lastConf);
    checks.s19_cancel_keeps_work = openedWhenCancelled === false && TraceApp.cellCount() === 8 && TraceApp.isDirty() === true;
    checks.s19_confirm_ok_opens = TraceApp.openFromLibrary(savedId) === true && TraceApp.cellCount() === 5;

    // T-f. 上書き保存（一覧の「上書き保存」ボタン）→ 件数は増えず、本体が新しい方になる
    md(1, 3); mm(3, 3); mu(3, 3);                           // 3目追加（計8目）
    checks.s19_before_overwrite = TraceApp.cellCount() === 8;
    TraceApp.openLibrary();
    var overBtn = document.querySelector('#library-list button[data-act="over"][data-id="' + savedId + '"]');
    checks.s19_over_btn_in_dom = !!overBtn;
    overBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    checks.s19_overwrite_no_dup = TraceApp.libraryList().length === 1;
    checks.s19_overwrite_meta = TraceApp.libraryList()[0].cellCount === 8;
    TraceApp.reset(12, 4);
    checks.s19_overwrite_body = TraceApp.openFromLibrary(savedId) === true && TraceApp.cellCount() === 8;

    // T-g. 容量超過: setItem を quota で失敗させ、握りつぶさずメッセージ表示・一覧は増えない
    TraceApp.reset(12, 4); TraceApp.setTool('pen'); TraceApp.setActiveColor('b01');
    md(0, 0); mm(2, 0); mu(2, 0);
    var realSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (String(k).indexOf('kogin-trace-') === 0) { var er = new Error('quota'); er.name = 'QuotaExceededError'; throw er; }
      return realSet.apply(this, arguments);
    };
    var qres = TraceApp.saveToLibrary('容量テスト');
    Storage.prototype.setItem = realSet;
    var lm = TraceApp.libraryMsg();
    checks.s19_quota_not_ok = !!qres && qres.ok === false && qres.reason === 'quota';
    checks.s19_quota_msg_shown = !!lm && lm.hidden === false && /容量不足/.test(lm.text) && /JSONファイル保存/.test(lm.text);
    checks.s19_quota_modal_opened = TraceApp.libraryIsOpen() === true;
    checks.s19_quota_no_new_item = TraceApp.libraryList().length === 1;
    checks.s19_quota_status = /容量不足/.test(TraceApp.statusText());

    // T-h. メニュー表示中はキャンバスのショートカットを止める／Escで閉じる
    TraceApp.setTool('pen'); TraceApp.openLibrary();
    key('e'); checks.s19_shortcut_blocked = TraceApp.getTool() === 'pen';
    key('Escape');
    checks.s19_esc_closes = TraceApp.libraryIsOpen() === false && $('library-modal').classList.contains('hidden');
    checks.s19_tool_kept_after_esc = TraceApp.getTool() === 'pen';

    // T-i. 削除（一覧の「削除」ボタン）→ 0件・空表示に戻る
    TraceApp.openLibrary();
    var delBtn = document.querySelector('#library-list button[data-act="del"][data-id="' + savedId + '"]');
    checks.s19_del_btn_in_dom = !!delBtn;
    delBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    checks.s19_deleted = TraceApp.libraryList().length === 0;
    checks.s19_deleted_dom_empty = document.querySelectorAll('#library-list .lib-item').length === 0 && !$('library-empty').classList.contains('hidden');
    checks.s19_deleted_body_gone = TraceApp.openFromLibrary(savedId) === false;
    TraceApp.closeLibrary();

    // ===== R9 #24: チャート出力「画面」も記号ゼロ・色ベタ塗り（画面＝紙面の一致）＋ #25 地布色 =====
    TraceApp.reset(12, 4);
    TraceApp.setTool('pen'); TraceApp.setActiveColor('r01');
    md(0, 0); mm(4, 0); mu(4, 0);                            // 5目（float違反なし）
    TraceApp.setActiveColor('b01'); md(0, 1); mm(2, 1); mu(2, 1);  // 3目
    var chartBtn = $('btn-chart');
    checks.s24_chart_btn_enabled = !!chartBtn && chartBtn.disabled === false;
    chartBtn.click();                                        // ← 実導線（チャート出力…）
    var ov = $('trace-chart-overlay');
    checks.s24_overlay_shown = !!ov && ov.style.display === 'block';
    checks.s24_screen_no_symbols = ov.querySelectorAll('.chart-symbol').length === 0;   // ★画面に記号ゼロ
    checks.s24_screen_color_cells = ov.querySelectorAll('.chart-cell').length === 8;    // ★色ベタ塗り8マス
    var monoBox = $('tco-mono');
    checks.s24_mono_checkbox_off = !!monoBox && monoBox.checked === false;
    monoBox.checked = true; monoBox.dispatchEvent(new Event('change'));                 // 白黒へ切替
    checks.s24_mono_screen_symbols = ov.querySelectorAll('.chart-symbol').length === 8;
    checks.s24_mono_screen_no_color = ov.querySelectorAll('.chart-cell').length === 0;
    monoBox.checked = false; monoBox.dispatchEvent(new Event('change'));                // カラーへ戻す
    checks.s24_back_to_color = ov.querySelectorAll('.chart-symbol').length === 0 && ov.querySelectorAll('.chart-cell').length === 8;

    // #25 地布: プリセット選択・自由色（カラーピッカー）が doc・画面・チャートに反映される
    var fsel = $('fabric-select'), fpick = $('fabric-color');
    checks.s25_select_has_presets = !!fsel && fsel.options.length === (window.TRACE_CONFIG.FABRICS.length + 1); // +自由な色
    checks.s25_has_color_picker = !!fpick && fpick.type === 'color';
    fsel.value = 'kinari'; fsel.dispatchEvent(new Event('change'));
    checks.s25_preset_applied = TraceApp.getDoc().fabricId === 'kinari' &&
      window.TraceState.fabricHexOf(TraceApp.getDoc(), window.TRACE_CONFIG).toUpperCase() === '#F2EEE3';
    checks.s25_picker_synced = fpick.value.toUpperCase() === '#F2EEE3';
    var svgBg = document.querySelector('#trace-svg rect');
    checks.s25_screen_bg_follows = !!svgBg && svgBg.getAttribute('fill').toUpperCase() === '#F2EEE3';
    fpick.value = '#3A1F5C'; fpick.dispatchEvent(new Event('input'));                   // 自由色（濃い紫）
    var CUSTOM_HEX = '#3A1F5C';
    function hexEq(a, b) { return String(a || '').toUpperCase() === String(b || '').toUpperCase(); }  // input[type=color] は小文字を返す
    checks.s25_custom_applied = TraceApp.getDoc().fabricId === 'custom' && hexEq(TraceApp.getDoc().fabricHex, CUSTOM_HEX);
    checks.s25_select_shows_custom = fsel.value === 'custom';
    var svgBg2 = document.querySelector('#trace-svg rect');
    checks.s25_screen_bg_custom = !!svgBg2 && svgBg2.getAttribute('fill').toUpperCase() === '#3A1F5C';
    var b25 = TraceApp.openChart();
    checks.s25_chart_fabric_hex = hexEq(b25.fabricHex, CUSTOM_HEX) && hexEq(b25.gridBg, CUSTOM_HEX) && b25.darkFabric === true;
    checks.s25_chart_dark_class = /class="chart-dark"/.test(b25.svgString) &&
      new RegExp('class="chart-fabric"[^>]*fill="' + CUSTOM_HEX + '"', 'i').test(b25.svgString);
    var b25m = TraceApp.openChart({ color: false });
    checks.s25_mono_keeps_white = b25m.gridBg === '#ffffff' && b25m.darkFabric === false;
    // 保存/復元（自由色が JSON を往復する）
    var r9str = TraceApp.serialize();
    TraceApp.load(r9str);
    checks.s25_roundtrip_custom = TraceApp.getDoc().fabricId === 'custom' && hexEq(TraceApp.getDoc().fabricHex, CUSTOM_HEX);
    $('tco-close').click();

    // ===== R10 用紙（A4）モード: 実寸を選ぶ→A4に入るマス数で方眼ができる／等倍でA4 1枚に刷る =====
    var TP = window.TracePaper;
    checks.s26_paper_module = !!TP;
    checks.s26_paper_ui_exists = !!$('paper-orient') && !!$('paper-mm') && !!$('btn-paper-apply') && !!$('paper-badge');
    TraceApp.reset(12, 4);
    checks.s26_badge_unset = /未設定/.test(TraceApp.paperBadge());       // 用紙を決めるまでは従来どおり
    TraceApp.setPaperInputs(5, 'portrait');
    click('btn-paper-apply');
    var f5 = TP.fitGrid(5, TraceApp.getDoc().grid.cellAspect, 'portrait');
    var g5 = TraceApp.getDoc().grid;
    checks.s26_grid_is_a4_fit = g5.w === f5.cols && g5.h === f5.rows;    // A4実寸計算どおりのマス数
    checks.s26_paper_saved = !!TraceApp.getPaper() && TraceApp.getPaper().cellMM === 5 && TraceApp.getPaper().orientation === 'portrait';
    checks.s26_grid_inputs_synced = $('grid-w').value === String(f5.cols) && $('grid-h').value === String(f5.rows);
    checks.s26_badge_says_a4 = /A4たて/.test(TraceApp.paperBadge()) && /A4 1枚/.test(TraceApp.paperBadge());
    // 3mm に変えると（同じA4に）もっと細かいマスが入る
    TraceApp.setPaperInputs(3, 'portrait');
    click('btn-paper-apply');
    var f3 = TP.fitGrid(3, TraceApp.getDoc().grid.cellAspect, 'portrait');
    checks.s26_grid_3mm = TraceApp.getDoc().grid.w === f3.cols && TraceApp.getDoc().grid.h === f3.rows && f3.cols > f5.cols;
    // A4よこ
    TraceApp.setPaperInputs(5, 'landscape');
    click('btn-paper-apply');
    var fl = TP.fitGrid(5, TraceApp.getDoc().grid.cellAspect, 'landscape');
    checks.s26_landscape = TraceApp.getDoc().grid.w === fl.cols && TraceApp.getDoc().grid.h === fl.rows && fl.cols > fl.rows;
    // 手でA4を超えるマス数にすると「はみ出す」と出る（作れてしまう経路の見える化）
    $('grid-w-top').value = String(fl.cols + 4); $('grid-h-top').value = String(fl.rows);
    click('btn-grid-apply');
    checks.s26_overflow_warned = /はみ出/.test(TraceApp.paperBadge());
    // 等倍印刷: チャートを開くと mm 指定の紙面1枚が出る（分割しない）
    TraceApp.setPaperInputs(5, 'portrait');
    click('btn-paper-apply');
    md(2, 2); mm(4, 2); mu(4, 2);                          // 3目塗ってチャートを出せる状態に
    click('btn-chart');
    var ovP = $('trace-chart-overlay');
    var pgs = ovP.querySelectorAll('.tco-page');
    var psvg = pgs.length ? pgs[0].querySelector('svg') : null;
    checks.s26_print_single_page = pgs.length === 1;
    checks.s26_print_in_mm = !!psvg && psvg.getAttribute('width') === (f5.sheet.w + 'mm') && psvg.getAttribute('height') === (f5.sheet.h + 'mm');
    checks.s26_print_cell_exact_mm = !!psvg && parseFloat(psvg.querySelector('rect.chart-cell').getAttribute('width')) === 5;
    checks.s26_scale_default_real = $('tco-scale') && $('tco-scale').value === 'real';

    // ===== R11 印刷倍率 / A4いっぱい: 既定は100%（実寸）のまま・ボタン一発で紙を使い切る =====
    checks.s27_zoom_ui_exists = !!$('tco-zoom') && !!$('tco-fit-a4') && !!$('tco-zoom-100') && !!$('tco-orient');
    checks.s27_zoom_default_100 = $('tco-zoom').value === '1';
    checks.s27_plan_real_at_100 = /等倍/.test($('tco-plan').textContent) &&
      !/実寸ではありません/.test($('tco-plan').textContent);
    var cellW = function () {
      var sv = ovP.querySelector('.tco-page svg');
      var c = sv && sv.querySelector('rect.chart-cell');
      return c ? parseFloat(c.getAttribute('width')) : null;
    };
    checks.s27_cell_5mm_at_100 = cellW() === 5;
    // 150%: 1マスが7.5mmになり・紙はA4のまま・入らない分は切れると出す
    $('tco-zoom').value = '1.5'; $('tco-zoom').dispatchEvent(new Event('change'));
    var sv15 = ovP.querySelector('.tco-page svg');
    checks.s27_zoom_cell_scaled = cellW() === 7.5;
    checks.s27_zoom_sheet_still_a4 = sv15.getAttribute('width') === (f5.sheet.w + 'mm') &&
      sv15.getAttribute('height') === (f5.sheet.h + 'mm');
    checks.s27_zoom_single_page = ovP.querySelectorAll('.tco-page').length === 1;
    checks.s27_zoom_warns_not_real = /実寸ではありません/.test($('tco-plan').textContent) &&
      /目まで/.test($('tco-plan').textContent);
    checks.s27_zoom_warns_on_sheet = /実寸ではありません/.test(sv15.outerHTML);
    checks.s27_zoom_cutnote = ovP.querySelectorAll('.tco-cutnote').length === 1;
    // 「実寸100%に戻す」で戻る
    click('tco-zoom-100');
    checks.s27_back_to_real = cellW() === 5 && /等倍/.test($('tco-plan').textContent) &&
      ovP.querySelectorAll('.tco-cutnote').length === 0;
    $('tco-close').click();

    // 小さい図案（12×12目）で「A4いっぱいに大きく」＝マスが3倍以上になって全部入る
    TraceApp.setPaperInputs(5, 'portrait');
    click('btn-paper-apply');
    $('grid-w-top').value = '12'; $('grid-h-top').value = '12';
    click('btn-grid-apply');
    md(2, 2); mm(4, 2); mu(4, 2);
    click('btn-chart');
    var fz = TP.fitZoom(TP.fitGrid(5, TraceApp.getDoc().grid.cellAspect, 'portrait'), 12, 12);
    click('tco-fit-a4');
    var svF = ovP.querySelector('.tco-page svg');
    checks.s27_fit_zoom_applied = !!svF && svF.getAttribute('data-zoom') === String(fz) && fz > 3;
    checks.s27_fit_cell_big = cellW() === Math.round(5 * fz * 1000) / 1000 && cellW() >= 15;
    checks.s27_fit_sheet_still_a4 = svF.getAttribute('width') === (f5.sheet.w + 'mm');
    checks.s27_fit_nothing_cut = ovP.querySelectorAll('.tco-cutnote').length === 0 &&
      !/目まで/.test($('tco-plan').textContent);
    checks.s27_fit_all_lines = svF.querySelectorAll('line.cg-thin, line.cg-5, line.cg-10').length === (12 + 1) * 2;
    checks.s27_fit_says_not_real = /実寸ではありません/.test($('tco-plan').textContent) &&
      /実寸ではありません/.test(svF.outerHTML);
    checks.s27_fit_note_full = /A4いっぱい/.test($('tco-zoomnote').textContent);
    // よこ長の図案（30×10目）は「よこ」を自動で選んで、より大きく刷る
    $('tco-close').click();
    $('grid-w-top').value = '30'; $('grid-h-top').value = '10';
    click('btn-grid-apply');
    click('btn-chart');
    click('tco-fit-a4');
    var svW = ovP.querySelector('.tco-page svg');
    var asp = TraceApp.getDoc().grid.cellAspect;
    var zP = TP.fitZoom(TP.fitGrid(5, asp, 'portrait'), 30, 10);
    var zL = TP.fitZoom(TP.fitGrid(5, asp, 'landscape'), 30, 10);
    checks.s27_fit_picks_landscape = !!svW && svW.getAttribute('data-orientation') === 'landscape' &&
      svW.getAttribute('data-zoom') === String(zL) && zL > zP;
    checks.s27_fit_orient_sel_synced = $('tco-orient').value === 'landscape';
    checks.s27_fit_landscape_page_rule = !!document.getElementById('tco-page-rule') &&
      /landscape/.test(document.getElementById('tco-page-rule').textContent);
    $('tco-close').click();
    checks.s27_page_rule_cleared_on_close = !document.getElementById('tco-page-rule');

    var ok = Object.keys(checks).every(function (k) { return checks[k]; });
    done({ ok: ok, checks: checks, alerts: window.__alerts, initErr: window.__initErr });
  } catch (e) {
    done({ ok:false, error:(e&&e.message)||String(e), stack:(e&&e.stack)||'' });
  }
}
if (document.readyState === 'complete') runSmoke();
else window.addEventListener('load', runSmoke);
</script>
`;

html = html.replace('</body>', driver + '\n</body>');
fs.writeFileSync(path.join(REPO, 'test', 'trace-editor-smoke.html'), html, 'utf8');
console.log('generated test/trace-editor-smoke.html (' + html.length + ' bytes)');
