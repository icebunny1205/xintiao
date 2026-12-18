/* ============================================================
   信条 · 信纸积雪 + 鼠标拨雪（仅写信页 #paper 使用）
   - 一块覆盖在信纸框上的 canvas：顶部堆一条像素积雪带，纸面撒零星雪点
   - 鼠标/手指划过 → 雪被拨到两侧、雪点被推开，露出下面的信纸与文字
   - 停手后雪缓慢重新积攒；canvas 不拦截指针事件，打字/贴纸点击不受影响
   - 尊重 prefers-reduced-motion：只留静态积雪，仍可手动拨，但不自动落雪
   - 用法：在 snow.js 之后引 <script src="paper-snow.js"></script>
   ============================================================ */
(function () {
  "use strict";

  var paper = document.getElementById("paper");
  if (!paper) { return; }
  /* 画布挂在 main 下、覆盖信纸框的边框盒，顶部再悬出几像素：
     雪堆骑在框沿上往下压，而不是悬在框内顶部 */
  var host = paper.closest("main") || paper.parentNode || document.body;

  var mqReduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  var reduced = !!(mqReduce && mqReduce.matches);

  var OVER = 6;            // 雪堆高出框顶的悬出量（鼓起的雪脊）
  var canvas = document.createElement("canvas");
  canvas.className = "paper-snow-canvas";
  canvas.setAttribute("aria-hidden", "true");

  var css =
    ".paper-snow-canvas{position:absolute;pointer-events:none;" +
    "z-index:2;image-rendering:pixelated;}";   /* 挂在 main 下，z2 盖住信纸框；贴纸 z6、投递遮罩 z120 仍在雪上 */
  var head = document.getElementsByTagName("head")[0];
  if (head) {
    var style = document.createElement("style");
    style.appendChild(document.createTextNode(css));
    head.appendChild(style);
  }
  host.appendChild(canvas);

  var ctx = canvas.getContext("2d");
  if (!ctx) { return; }
  ctx.imageSmoothingEnabled = false;

  var STEP = 5;            // 每列积雪宽度（像素硬边）
  var SNOWCAP = 46;        // 顶部积雪最大高度
  var W = 0, H = 0, cols = 0;
  var heights = [];        // 每一列的积雪高度
  var drifts = [];         // 纸面零散雪点
  var raf = 0, running = false, tick = 0;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function initialHeight() { return 12 + Math.random() * 22; }   // 进页面就有可见积雪

  function makeDrift() {
    // y 偏向上半部（Math.random()²），中间正文区雪点稀疏，尽量不挡阅读
    return {
      x: Math.random() * W,
      y: Math.random() * Math.random() * H,
      s: Math.random() < 0.75 ? 2 : 3,
      vx: 0,
      vy: 0
    };
  }

  /* 把画布对齐到信纸框的边框盒：顶部向上悬出 OVER，左右盖住边框 */
  function placeCanvas() {
    var mrect = host.getBoundingClientRect();
    var prect = paper.getBoundingClientRect();
    var left = Math.round(prect.left - mrect.left);
    var top = Math.round(prect.top - mrect.top - OVER);
    var w = Math.round(prect.width);
    var h = Math.round(prect.height) + OVER;
    canvas.style.left = left + "px";
    canvas.style.top = top + "px";
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    canvas.width = w;
    canvas.height = h;
  }

  function resize() {
    placeCanvas();
    W = canvas.width;
    H = canvas.height;
    var newCols = Math.ceil(W / STEP) + 1;
    var old = heights.slice();
    heights = [];
    for (var i = 0; i < newCols; i++) {
      heights[i] = old[i] !== undefined ? old[i] : initialHeight();
    }
    cols = newCols;

    var want = reduced ? 26 : Math.max(36, Math.min(70, Math.floor(W / 12)));
    if (drifts.length > want) { drifts.length = want; }
    while (drifts.length < want) { drifts.push(makeDrift()); }
  }

  /* 拨雪：把鼠标附近一列列的雪铲到两侧，形成一道被拨开的凹痕 */
  function shovelBand(mx) {
    var R = 56;
    var center = Math.round(mx / STEP);
    var i0 = Math.max(0, Math.floor((mx - R) / STEP));
    var i1 = Math.min(cols - 1, Math.ceil((mx + R) / STEP));
    for (var i = i0; i <= i1; i++) {
      var d = Math.abs(i * STEP - mx);
      if (d >= R) { continue; }
      var amt = heights[i] * 0.55 * (1 - d / R);
      heights[i] -= amt;
      var side = i < center ? -3 : 3;                 // 雪被推向两边
      var target = clamp(i + side, 0, cols - 1);
      heights[target] += amt * 0.45;
    }
  }

  /* 拨开纸面雪点：给附近雪点一个远离指针的速度，让它们滑走 */
  function shovelDrifts(mx, my) {
    var R = 52;
    for (var i = 0; i < drifts.length; i++) {
      var d = drifts[i];
      var dx = d.x - mx, dy = d.y - my;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < R && dist > 0.01) {
        var f = (1 - dist / R) * 3.2;
        d.vx += (dx / dist) * f;
        d.vy += (dy / dist) * f - 0.4;               // 略微往上扬，像被风带起
      }
    }
  }

  function onMove(e) {
    var rect = canvas.getBoundingClientRect();
    var mx = e.clientX - rect.left;
    var my = e.clientY - rect.top;
    if (mx < 0 || mx > W || my < 0 || my > H) { return; }  // 不在信纸框上，不拨
    if (my < SNOWCAP + 12) { shovelBand(mx); }
    shovelDrifts(mx, my);
    if (reduced) { draw(); }                                // 静态模式下拨完重画一次
  }
  document.addEventListener("pointermove", onMove, { passive: true });

  function step() {
    tick++;
    // 顶部积雪缓慢恢复（被拨开的地方几十帧后长回来）
    for (var i = 0; i < cols; i++) {
      if (heights[i] < SNOWCAP) { heights[i] += 0.045; }
    }
    // 纸面雪点：施加摩擦与轻微重力，飘出边界就在顶部重生
    for (var j = 0; j < drifts.length; j++) {
      var d = drifts[j];
      d.x += d.vx;
      d.y += d.vy;
      d.vx *= 0.90;
      d.vy = d.vy * 0.90 + 0.03;      // 轻微重力：终端速度约 0.3px/帧，缓缓飘落
      if (d.x < -6 || d.x > W + 6 || d.y > H + 6 || d.y < -8) {
        var nd = makeDrift();
        d.x = nd.x; d.y = -4 - Math.random() * 16; d.vx = 0; d.vy = 0.15 + Math.random() * 0.3;
      }
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // 顶部像素积雪带：逐列整块填充，底部高度自然起伏 → 像素硬边的雪堆
    for (var i = 0; i < cols; i++) {
      var h = Math.round(heights[i]);
      if (h <= 0) { continue; }
      var x = i * STEP;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x, 0, STEP, h);
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.fillRect(x, 0, STEP, Math.min(4, h));          // 顶部高光
      ctx.fillStyle = "rgba(255,214,229,0.55)";
      ctx.fillRect(x, h - 2, STEP, 2);                   // 底部淡粉边，贴住信纸
      // 零星十字雪花点缀，增加雪景质感
      if (i % 19 === 0 && h > 14) {
        var cy = Math.round(h * 0.45);
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.fillRect(x - 1, cy + 1, STEP + 2, 2);
        ctx.fillRect(x + 1, cy - 1, 2, 6);
      }
    }

    // 纸面零散雪点
    for (var j = 0; j < drifts.length; j++) {
      var d = drifts[j];
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.fillRect(Math.round(d.x), Math.round(d.y), d.s, d.s);
    }
  }

  function frame() {
    step();
    draw();
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (running) { return; }
    running = true;
    if (reduced) { draw(); }
    else { raf = window.requestAnimationFrame(frame); }
  }

  function stop() {
    running = false;
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
  }

  window.addEventListener("resize", function () {
    resize();
    if (reduced) { draw(); }
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { stop(); }
    else { start(); }
  });

  if (mqReduce && mqReduce.addEventListener) {
    mqReduce.addEventListener("change", function (e) {
      reduced = e.matches;
      stop();
      resize();
      start();
    });
  }

  resize();
  start();
  /* 字体/图片加载完成后信纸位置可能微移，重新对齐一次画布 */
  window.addEventListener("load", function () { resize(); if (reduced) { draw(); } });
})();
