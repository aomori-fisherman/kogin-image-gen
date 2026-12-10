/* trace-wheel-cdp.cjs — R13 #30「ズームと移動」を本物の入力で確かめる（伎海FB 2026-12-11）。
   スモーク（trace-editor-smoke.html）は dispatchEvent の合成イベントで動かすため、ブラウザ既定のスクロールが起きない
   （Ctrl なしホイール＝図面の移動は「倍率が変わらない・preventDefault しない」までしか見られない）。
   ここでは Chrome DevTools Protocol の Input.dispatchMouseEvent（OS から来た入力と同じ扱い＝既定のスクロールが起きる）と
   Input.synthesizePinchGesture（タッチパッドのピンチ）で、本物の editor.html（本物の CSS/JS）を
   1366×768 の画面で 100/150/200%（ビューポート 1366×768@1 / 911×512@1.5 / 683×384@2）× 通常/全画面 の6条件で動かす。
   R13追補: 150/200% は Chrome を --force-device-scale-factor で起動する＝Windows の「表示スケール」と同じ扱い
   （R13 初版の CDP 端末倍率エミュレーションは deltaY を 1/倍率 に縮めて渡すため、実機のどちらの拡大とも違った）。
   加えて、ブラウザ拡大（Ctrl+＋＝プロファイルの既定ズーム 150/200%）の場合を「pz」として別に測る（判定は式どおりか・ページ拡大なし）。

   実測で分かった Chrome の deltaY（2026-12-11・Chrome 本体＋CDP）:
     マウス1ノッチ  … 表示スケール 1/1.5/2・ブラウザ拡大 150/200% のどれでも 100（R13 初版の「拡大200%で約50」はエミュレーションの値）
     2倍ピンチの合計 … 表示スケールでは −69.31（=−100·ln2）。ブラウザ拡大 150/200% では −46.21/−34.66（1/倍率に縮む）

   判定（条件ごと）:
     wheelScrollsV   Ctrl なしホイール（deltaY）で枠が縦に動き、倍率は変わらない・既定動作を止めていない
     wheelScrollsH   deltaX（タッチパッドの横スクロール）で枠が横に動く
     shiftWheelH     Shift+ホイールで枠が横に動く
     noPageScroll    枠を一番下まで動かした後さらに回してもページ全体は動かない（overscroll-behavior: contain）
     ctrlWheelZoom   Ctrl キーを押して（keydown 'Control'）ホイール 1ノッチ（deltaY=-100）で ×1.15（20→23）・既定動作（ページ拡大）を止める
     ctrlZoomAnchor  Ctrl+ホイールのズームでカーソルの下のマスがずれない（0.1マス以内）
     ctrlTinySteps   Ctrl キーを押してホイール deltaY=-2 を20回＝21（少しずつ・端まで飛ばない・端数が消えない）
     pinchFollows    本物のピンチ（synthesizePinchGesture・2倍に広げる・Ctrl キーは押さない）で 10→約20（±1）＝指の動きどおり
                     exp(−deltaY/100)、20 からもう一度2倍で 28 で止まる・ページは拡大されない（visualViewport.scale=1・devicePixelRatio そのまま）
     underlayWheel   「下絵移動」中の本物のホイール1ノッチで下絵 ×1.1、本物のピンチ（2倍）で ×1.1^ln2＝×1.068（量に比例）・倍率は変わらない
     btnZoom         上の段の ＋／−／全体 を実クリック（＋で上がる・−で下がる・全体＝zoomFit）
     handDrag        上の列の「移動（手のひら）」を実クリック→方眼を実ドラッグで枠が動き、塗ったマスは変わらない
   pz（ブラウザ拡大 150/200%・通常表示）:
     pzCtrlNotch     Ctrl キー＋ホイール1ノッチで受け取る deltaY と倍率が式どおり（×1.15^(−deltaY/100)）・ページ拡大なし
     pzPinchFormula  2倍ピンチで倍率が exp(−受け取った deltaY 合計/100) どおり・ページ拡大なし（指より控えめになる量は detail に記録）
   使い方: node test/trace-wheel-cdp.cjs   （終了コード 0=全部 ok）
   依存なし（Node 22+ の組み込み WebSocket / fetch）。Chrome の場所は環境変数 CHROME で変えられる。 */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EDITOR = 'file:///' + path.join(__dirname, '..', 'editor.html').replace(/\\/g, '/');
const CONDS = [
  { w: 1366, h: 768, dpr: 1, label: '100%' },
  { w: 911, h: 512, dpr: 1.5, label: '150%' },
  { w: 683, h: 384, dpr: 2, label: '200%' }
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// opt.dsf = 表示スケール（--force-device-scale-factor）／opt.pageZoom = ブラウザ拡大（プロファイルの既定ズーム）
async function withChrome(opt, fn) {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'kogin-cdp-'));   // 毎回新しいプロファイル（前回の自動保存を持ち込まない）
  if (opt.pageZoom && opt.pageZoom !== 1) {
    fs.mkdirSync(path.join(ud, 'Default'), { recursive: true });
    fs.writeFileSync(path.join(ud, 'Default', 'Preferences'), JSON.stringify({ partition: { default_zoom_level: { x: Math.log(opt.pageZoom) / Math.log(1.2) } } }));
  }
  const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-smooth-scrolling', '--window-size=' + (opt.window || '1400,1000'), '--remote-debugging-port=0', '--user-data-dir=' + ud];
  if (opt.dsf) args.push('--force-device-scale-factor=' + opt.dsf);
  const chrome = spawn(CHROME, args.concat(['about:blank']), { stdio: 'ignore' });
  let ws = null;
  try {
    // DevToolsActivePort（1行目=ポート）が出るまで待つ
    const portFile = path.join(ud, 'DevToolsActivePort');
    let port = null;
    for (let i = 0; i < 100 && !port; i++) {   // Chrome が書いている最中は読めない（EBUSY）ことがあるので、読めるまで待つ
      await sleep(100);
      try { if (fs.existsSync(portFile)) port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim(); } catch (e) { port = null; }
    }
    if (!port) throw new Error('Chrome の DevTools ポートが開きませんでした');
    const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    const page = list.find((t) => t.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    let seq = 0; const waiting = new Map(); const handlers = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
      if (m.id && waiting.has(m.id)) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); }
      else if (m.method) handlers.forEach((h) => h(m));
    });
    const send = (method, params) => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('evaluate: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
      return r.result.value;
    };
    // 起動時の「前回の続きを開きますか？」などのダイアログは「キャンセル」（新規で始める）
    handlers.push((m) => { if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false }); });
    await send('Page.enable'); await send('Runtime.enable');

    return await fn({ send, evaluate, handlers });
  } finally {
    try { if (ws) ws.close(); } catch (e) {}
    chrome.kill();
    await sleep(500);
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch (e) {}
  }
}

function tools(cx) {
  const { send, evaluate, handlers } = cx;
    const wheel = (x, y, dx, dy, modifiers) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy, modifiers: modifiers || 0 });
    // 物理 Ctrl キー（keydown/keyup 'Control'）。ピンチと区別するため、マウスの Ctrl+ホイールは必ずこれで挟む
    const ctrlKeyDown = () => send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17, modifiers: 2 });
    const ctrlKeyUp = () => send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17, modifiers: 0 });
    const pinch2x = (x, y) => send('Input.synthesizePinchGesture', { x, y, scaleFactor: 2, relativeSpeed: 800, gestureSourceType: 'mouse' });
    const move = (x, y, pressed) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: pressed ? 'left' : 'none', buttons: pressed ? 1 : 0 });
    async function clickAt(x, y) {
      await move(x, y);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(60);
    }
    async function drag(x0, y0, x1, y1) {
      await move(x0, y0);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 4; i++) await move(x0 + (x1 - x0) * i / 4, y0 + (y1 - y0) * i / 4, true);
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(80);
    }
    const center = (id) => evaluate(`(function(){var r=document.getElementById('${id}').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
    // 枠の「見えている部分」の中心（通常表示は枠の下がビューポートの外に出ることがある）
    const wrapCenter = () => evaluate(`(function(){var r=document.getElementById('canvas-wrap').getBoundingClientRect(),vh=innerHeight;
      return {x:Math.round(r.left+r.width/2),y:Math.round((Math.max(r.top,0)+Math.min(r.bottom,vh))/2)};})()`);
    const state = () => evaluate(`(function(){var w=document.getElementById('canvas-wrap');return {zoom:TraceApp.getZoom(),zoomF:TraceApp.getZoomF(),
      sl:w.scrollLeft,st:w.scrollTop,maxT:w.scrollHeight-w.clientHeight,maxL:w.scrollWidth-w.clientWidth,pageY:scrollY,pageX:scrollX,
      pageScrollable:document.documentElement.scrollHeight>innerHeight,vvScale:visualViewport.scale,lastDP:window.__lastWheel?window.__lastWheel.dp:null,
      tool:TraceApp.getTool(),cells:TraceApp.cellCount(),focus:TraceApp.focusMode()};})()`);
    // カーソル位置の world（分数セル）＝ズーム前後で同じならカーソル中心ズーム
    const worldAt = (x, y) => evaluate(`(function(){var r=TraceApp.svg().getBoundingClientRect(),z=TraceApp.getZoom(),a=TraceApp.getDoc().grid.cellAspect||1;
      return {wx:(${x}-r.left-TraceRender.PAD)/z,wy:(${y}-r.top-TraceRender.PAD)/(z*a)};})()`);
    const setView = (zoom, sl, st) => evaluate(`(function(){TraceApp.setZoom(${zoom});var w=document.getElementById('canvas-wrap');w.scrollLeft=${sl};w.scrollTop=${st};scrollTo(0,0);return true;})()`);
    // ページが受け取ったホイールの deltaY の合計（Ctrl 付き／なし）
    const ctrlReset = () => evaluate('(function(){window.__ctrlSum=0;window.__ctrlN=0;window.__plainSum=0;window.__plainN=0;return true;})()');
    const ctrlSum = () => evaluate('({sum:window.__ctrlSum,n:window.__ctrlN,plain:window.__plainSum,plainN:window.__plainN})');
    async function load(key) {
      const loaded = new Promise((res) => { const h = (m) => { if (m.method === 'Page.loadEventFired') { handlers.splice(handlers.indexOf(h), 1); res(); } }; handlers.push(h); });
      await send('Page.navigate', { url: EDITOR + '?cdp=' + key });
      await loaded; await sleep(400);
      await evaluate(`(function(){localStorage.removeItem('kogin-trace-autosave-v1');window.__lastWheel=null;
        window.__ctrlSum=0;window.__ctrlN=0;window.__plainSum=0;window.__plainN=0;
        window.addEventListener('wheel',function(e){window.__lastWheel={dp:e.defaultPrevented,ctrl:e.ctrlKey,dy:e.deltaY};if(e.ctrlKey){window.__ctrlSum+=e.deltaY;window.__ctrlN++;}else{window.__plainSum+=e.deltaY;window.__plainN++;}},{passive:true});
        TraceApp.reset(80,100);TraceApp.setTool('pen');return true;})()`);
    }
  return { wheel, ctrlKeyDown, ctrlKeyUp, pinch2x, move, clickAt, drag, center, wrapCenter, state, worldAt, setView, ctrlReset, ctrlSum, load };
}

const expectMouse = (z0, sum) => Math.min(28, Math.max(4, z0 * Math.pow(1.15, -sum / 100)));   // マウスの Ctrl+ホイール（deltaY=100 で ×1.15）
const expectPinch = (z0, sum) => Math.min(28, Math.max(4, z0 * Math.exp(-sum / 100)));         // ピンチ＝指の動きどおり

async function main() {
  const results = {}; let allOk = true;
  for (const c of CONDS) {
    await withChrome({ dsf: c.dpr }, async (cx) => {
      const { send, evaluate } = cx;
      const { wheel, ctrlKeyDown, ctrlKeyUp, pinch2x, move, clickAt, drag, center, wrapCenter, state, worldAt, setView, ctrlReset, ctrlSum, load } = tools(cx);
      await send('Emulation.setDeviceMetricsOverride', { width: c.w, height: c.h, deviceScaleFactor: c.dpr, mobile: false });
      for (const mode of ['normal', 'focus']) {
        const key = c.label + '_' + c.w + 'x' + c.h + '_' + mode;
        await load(key);
        if (mode === 'focus') { await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',bubbles:true,cancelable:true}))`); await sleep(200); }
        const r = { checks: {}, detail: {} }; const ck = r.checks;
        const dpr0 = await evaluate('devicePixelRatio');
        r.detail.env = { dpr: dpr0, inner: await evaluate('[innerWidth,innerHeight]') };

        // 1) Ctrl なしホイール＝枠が縦に動く（倍率そのまま・既定動作を止めない）
        await setView(20, 0, 0); let p = await wrapCenter();
        await wheel(p.x, p.y, 0, 100); await sleep(200);
        let s = await state(); r.detail.wheelV = { st: s.st, zoom: s.zoom, pageY: s.pageY, dp: s.lastDP };
        ck.wheelScrollsV = s.st > 0 && s.sl === 0 && s.zoom === 20 && s.pageY === 0 && s.lastDP === false;
        // 2) deltaX＝横
        await setView(20, 0, 0);
        await wheel(p.x, p.y, 100, 0); await sleep(200);
        s = await state(); r.detail.wheelH = { sl: s.sl, zoom: s.zoom };
        ck.wheelScrollsH = s.sl > 0 && s.zoom === 20;
        // 3) Shift+ホイール＝横
        await setView(20, 0, 0);
        await wheel(p.x, p.y, 0, 100, 8); await sleep(200);
        s = await state(); r.detail.shiftWheel = { sl: s.sl, st: s.st, zoom: s.zoom };
        ck.shiftWheelH = s.sl > 0 && s.st === 0 && s.zoom === 20;
        // 4) 枠の一番下でさらに回してもページ全体は動かない
        await setView(20, 0, 0);
        await evaluate(`(function(){var w=document.getElementById('canvas-wrap');w.scrollTop=w.scrollHeight;scrollTo(0,0);return true;})()`);
        p = await wrapCenter();
        await wheel(p.x, p.y, 0, 300); await sleep(250);
        s = await state(); r.detail.overscroll = { st: s.st, maxT: s.maxT, pageY: s.pageY, pageScrollable: s.pageScrollable };
        ck.noPageScroll = s.pageY === 0 && Math.abs(s.st - s.maxT) <= 1;
        if (mode === 'normal' && s.pageScrollable) {
          // 対照: overscroll-behavior を外すと（＝R12 まで）同じ操作でページが動く＝この判定が効いていることの確認（判定には入れない）
          await evaluate(`(function(){var w=document.getElementById('canvas-wrap');w.style.overscrollBehavior='auto';w.scrollTop=w.scrollHeight;scrollTo(0,0);return true;})()`);
          await wheel(p.x, p.y, 0, 300); await sleep(250);
          r.detail.overscrollControlPageY = (await state()).pageY;
          await evaluate(`(function(){document.getElementById('canvas-wrap').style.overscrollBehavior='';scrollTo(0,0);return true;})()`);
        }
        // 5) Ctrl キーを押してホイール 1ノッチ＝受け取った deltaY に比例（100 で ×1.15）・カーソル中心・ページ拡大を止める
        await setView(20, 300, 300); p = await wrapCenter(); await ctrlReset();
        const px = p.x - 37, py = p.y - 23;   // 中心から少しずらした位置（カーソル中心を見る）
        const w0 = await worldAt(px, py);
        await move(px, py);
        await ctrlKeyDown(); const ctrlSeen = await evaluate('TraceApp.isCtrlDown()');
        await wheel(px, py, 0, -100, 2); await sleep(200);
        s = await state(); const w1 = await worldAt(px, py); let cs = await ctrlSum(); let ef = expectMouse(20, cs.sum);
        r.detail.ctrlWheel = { ctrlKeySeen: ctrlSeen, pageDeltaY: +cs.sum.toFixed(2), zoom: s.zoom, zoomF: +s.zoomF.toFixed(3), expectF: +ef.toFixed(3), dp: s.lastDP, drift: [+(w1.wx - w0.wx).toFixed(3), +(w1.wy - w0.wy).toFixed(3)], vvScale: s.vvScale };
        ck.ctrlWheelZoom = ctrlSeen === true && cs.n === 1 && Math.abs(s.zoomF - ef) < 0.01 && s.zoom === Math.round(ef) && s.zoom > 20 && s.lastDP === true &&
          s.vvScale === 1 && (await evaluate('devicePixelRatio')) === dpr0;
        ck.ctrlZoomAnchor = Math.abs(w1.wx - w0.wx) < 0.1 && Math.abs(w1.wy - w0.wy) < 0.1;
        // 6) Ctrl キーを押したまま小さな量（高分解能ホイール相当）20回＝少しずつ
        await setView(20, 300, 300); await ctrlReset();
        for (let i = 0; i < 20; i++) await wheel(px, py, 0, -2, 2);
        await sleep(200);
        await ctrlKeyUp(); const ctrlAfterUp = await evaluate('TraceApp.isCtrlDown()');
        s = await state(); cs = await ctrlSum(); ef = expectMouse(20, cs.sum);
        r.detail.ctrlTiny = { events: cs.n, pageDeltaYSum: +cs.sum.toFixed(2), zoom: s.zoom, zoomF: +s.zoomF.toFixed(3), expectF: +ef.toFixed(3), ctrlAfterKeyUp: ctrlAfterUp };
        ck.ctrlTinySteps = cs.n === 20 && Math.abs(s.zoomF - ef) < 0.01 && s.zoom === 21 && ctrlAfterUp === false;   // 少しずつ（20→21）＝端数が消えず・端まで飛ばない
        // 7) 本物のピンチ（タッチパッド・Ctrl キーは押さない）: 2倍に広げる＝10→約20（指の動きどおり）、20 からもう一度2倍＝28 で止まる・ページは拡大されない
        await setView(10, 0, 0); p = await wrapCenter(); await ctrlReset();
        await pinch2x(p.x, p.y); await sleep(300);
        s = await state(); cs = await ctrlSum(); ef = expectPinch(10, cs.sum);
        const pin1 = { events: cs.n, pageDeltaYSum: +cs.sum.toFixed(2), zoom: s.zoom, zoomF: +s.zoomF.toFixed(3), expectF: +ef.toFixed(3), vvScale: s.vvScale, dp: s.lastDP };
        const pin1Ok = cs.n > 1 && Math.abs(s.zoomF - ef) < 0.01 && Math.abs(s.zoom - 20) <= 1 && s.vvScale === 1 && s.lastDP === true;
        await setView(20, 0, 0); p = await wrapCenter(); await ctrlReset();
        await pinch2x(p.x, p.y); await sleep(300);
        s = await state(); cs = await ctrlSum();
        const pin2 = { events: cs.n, pageDeltaYSum: +cs.sum.toFixed(2), zoom: s.zoom, zoomF: +s.zoomF.toFixed(3), vvScale: s.vvScale, dp: s.lastDP };
        const pin2Ok = cs.n > 1 && s.zoom === 28 && s.zoomF === 28 && s.vvScale === 1 && s.lastDP === true && (await evaluate('devicePixelRatio')) === dpr0;
        r.detail.pinch = { from10: pin1, from20: pin2 };
        ck.pinchFollows = pin1Ok && pin2Ok;
        // 7b) 「下絵移動」中のホイール／ピンチ＝下絵の拡縮（量に比例: ×1.1^(−deltaY/100)）・倍率は変わらない
        await setView(10, 0, 0);
        await evaluate('(function(){TraceApp.setUnderlayTest(200,120,1);TraceApp.setTool("underlay");return true;})()');
        p = await wrapCenter(); await move(p.x, p.y); await ctrlReset();
        const u0 = await evaluate('TraceApp.underlayWorld().scale');
        await wheel(p.x, p.y, 0, -100); await sleep(200);
        let us = await evaluate('TraceApp.underlayWorld().scale'); cs = await ctrlSum();
        const uWheel = { pageDeltaY: +cs.plain.toFixed(2), ratio: +(us / u0).toFixed(4), expect: +Math.pow(1.1, -cs.plain / 100).toFixed(4) };
        const uWheelOk = cs.plainN === 1 && Math.abs(us / u0 - Math.pow(1.1, -cs.plain / 100)) < 1e-6 && Math.abs(us / u0 - 1.1) < 0.005;
        await ctrlReset(); const u1 = us;
        await pinch2x(p.x, p.y); await sleep(300);
        us = await evaluate('TraceApp.underlayWorld().scale'); cs = await ctrlSum(); s = await state();
        const uPinch = { events: cs.n, pageDeltaYSum: +cs.sum.toFixed(2), ratio: +(us / u1).toFixed(4), expect: +Math.pow(1.1, -cs.sum / 100).toFixed(4), zoom: s.zoom, vvScale: s.vvScale };
        const uPinchOk = cs.n > 1 && Math.abs(us / u1 - Math.pow(1.1, -cs.sum / 100)) < 1e-6 && s.zoom === 10 && s.vvScale === 1;
        r.detail.underlay = { wheel: uWheel, pinch: uPinch };
        ck.underlayWheel = uWheelOk && uPinchOk;
        await evaluate('(function(){TraceApp.setTool("pen");return true;})()');
        // 8) 上の段の ＋／−／全体（実クリック）
        await setView(10, 0, 0);
        await clickAt(...Object.values(await center('qt-zoom-in'))); const zi = (await state()).zoom;
        await clickAt(...Object.values(await center('qt-zoom-out'))); const zo = (await state()).zoom;
        await setView(20, 0, 0);
        await clickAt(...Object.values(await center('qt-zoom-fit'))); const zf = (await state()).zoom;
        const zfRef = await evaluate('(function(){TraceApp.setZoom(20);TraceApp.zoomFit();return TraceApp.getZoom();})()');
        r.detail.buttons = { zoomIn: zi, zoomOut: zo, fit: zf, fitRef: zfRef };
        ck.btnZoom = zi === 13 && zo === 10 && zf === zfRef && zf < 20;
        // 9) 移動（手のひら）: ペンで塗ってから手のひら→方眼を実ドラッグ＝枠が動き、マスは変わらない
        await setView(20, 0, 0); p = await wrapCenter();
        await clickAt(...Object.values(await center('qt-pen')));
        await drag(p.x - 60, p.y, p.x + 20, p.y);              // 横に5目ほど塗る
        const painted = (await state()).cells;
        const cellsJson0 = await evaluate('JSON.stringify(TraceApp.getDoc().cells)');
        await clickAt(...Object.values(await center('qt-hand')));
        await setView(20, 0, 0);
        await drag(p.x, p.y, p.x - 90, p.y - 50);
        s = await state();
        const cellsJson1 = await evaluate('JSON.stringify(TraceApp.getDoc().cells)');
        r.detail.hand = { painted: painted, tool: s.tool, sl: s.sl, st: s.st, cellsAfter: s.cells, focus: s.focus };
        ck.handDrag = painted > 0 && s.tool === 'hand' && Math.abs(s.sl - 90) <= 1 && Math.abs(s.st - 50) <= 1 && cellsJson1 === cellsJson0 && s.focus === (mode === 'focus');

        r.ok = Object.keys(ck).every((k) => ck[k]);
        if (!r.ok) allOk = false;
        results[key] = r;
      }
    });
  }
  // pz) ブラウザ拡大（Ctrl+＋）150/200%：1366×768 の窓・通常表示。CDP の座標はブラウザ拡大では CSS px×倍率（窓の座標）で渡す。
  for (const z of [1.5, 2]) {
    await withChrome({ pageZoom: z, window: '1366,768' }, async (cx) => {
      const { evaluate } = cx;
      const { wheel, ctrlKeyDown, ctrlKeyUp, pinch2x, move, wrapCenter, state, setView, ctrlReset, ctrlSum, load } = tools(cx);
      const key = 'pz' + Math.round(z * 100) + '%_normal';
      await load(key);
      const r = { checks: {}, detail: {} }; const ck = r.checks;
      const dpr0 = await evaluate('devicePixelRatio');
      // 窓の座標と CSS px の比を実測（mousemove の clientX）
      await evaluate('(function(){window.__mx=null;addEventListener("mousemove",function(e){window.__mx=e.clientX;},{passive:true});return true;})()');
      await move(300, 200); await sleep(100);
      const k = 300 / (await evaluate('window.__mx'));
      r.detail.env = { dpr: dpr0, inner: await evaluate('[innerWidth,innerHeight]'), cdpPerCssPx: +k.toFixed(3) };
      await setView(20, 300, 300); let p = await wrapCenter(); const X = p.x * k, Y = p.y * k;
      await move(X, Y); await ctrlReset();
      await ctrlKeyDown(); await wheel(X, Y, 0, -100, 2); await sleep(200); await ctrlKeyUp();
      let s = await state(); let cs = await ctrlSum(); let ef = expectMouse(20, cs.sum);
      r.detail.ctrlNotch = { pageDeltaY: +cs.sum.toFixed(2), zoom: s.zoom, zoomF: +s.zoomF.toFixed(3), expectF: +ef.toFixed(3), dp: s.lastDP };
      ck.pzCtrlNotch = cs.n === 1 && Math.abs(s.zoomF - ef) < 0.01 && s.zoom > 20 && s.lastDP === true && (await evaluate('devicePixelRatio')) === dpr0;
      await setView(10, 0, 0); p = await wrapCenter(); await ctrlReset();
      await pinch2x(p.x * k, p.y * k); await sleep(300);
      s = await state(); cs = await ctrlSum(); ef = expectPinch(10, cs.sum);
      r.detail.pinch = { events: cs.n, pageDeltaYSum: +cs.sum.toFixed(2), zoom: s.zoom, zoomF: +s.zoomF.toFixed(3), expectF: +ef.toFixed(3), ratio: +(s.zoomF / 10).toFixed(3), vvScale: s.vvScale, dp: s.lastDP };
      ck.pzPinchFormula = cs.n > 1 && Math.abs(s.zoomF - ef) < 0.01 && s.zoomF > 10 && s.vvScale === 1 && s.lastDP === true && (await evaluate('devicePixelRatio')) === dpr0;
      r.ok = Object.keys(ck).every((kk) => ck[kk]);
      if (!r.ok) allOk = false;
      results[key] = r;
    });
  }
  const nChecks = Object.values(results).reduce((n, r) => n + Object.keys(r.checks).length, 0);
  console.log('RESULT:' + JSON.stringify({ ok: allOk, checks: nChecks, results }));
  return allOk;
}

main().then((ok) => process.exit(ok ? 0 : 1)).catch((e) => { console.error('ERROR', e && e.stack || e); process.exit(2); });
