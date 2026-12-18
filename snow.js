/* ============================================================
   信条 · 像素落雪（门厅 / 写信两页共用）
   - canvas 固定铺满视口，pointer-events:none，不挡任何点击与输入
   - 三种像素雪：小雪点 / 十字雪花 / 斜向花瓣，全部整数坐标硬边绘制
   - 页面切后台自动暂停；尊重 prefers-reduced-motion（只留静态少量雪）
   - 用法：在页面 <body> 末尾引 <script src="snow.js"></script> 即可
   ============================================================ */
(function () {
  "use strict";

  var mqReduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  var reduced = !!(mqReduce && mqReduce.matches);

  var canvas = document.createElement("canvas");
  canvas.className = "xintiao-snow";
  canvas.setAttribute("aria-hidden", "true");
  /* 给当前页打标记，只在这两页垫高内容，不误伤别的页面 */
  document.body.classList.add("has-snow");

  var css =
    ".xintiao-snow{position:fixed;inset:0;width:100%;height:100%;" +
    "pointer-events:none;z-index:0;image-rendering:pixelated;}" +
    /* 雪在背景之上、内容之下：导航与正文垫到雪上方，文字/控件不被雪覆盖 */
    ".has-snow > .nav, .has-snow > main{position:relative;z-index:1;}";

  var head = document.getElementsByTagName("head")[0];
  if (head) {
    var style = document.createElement("style");
    style.appendChild(document.createTextNode(css));
    head.appendChild(style);
  }
  (document.body || document.documentElement).appendChild(canvas);

  var ctx = canvas.getContext("2d");
  if (!ctx) { return; }
  ctx.imageSmoothingEnabled = false;

  var W = 0, H = 0, flakes = [], raf = 0, running = false;
  var COLORS = [
    "rgba(255,255,255,0.9)",
    "rgba(255,240,244,0.9)",
    "rgba(255,214,229,0.85)"
  ];

  function targetCount() {
    if (reduced) { return 14; }
    return Math.max(28, Math.min(78, Math.floor(W / 16)));
  }

  function makeFlake(first) {
    return {
      x: Math.random() * W,
      y: first ? Math.random() * H : -12 - Math.random() * 40,
      size: Math.random() < 0.72 ? 1 : 2,
      kind: Math.floor(Math.random() * 3),        // 0 点 / 1 十字雪花 / 2 斜花瓣
      vy: 0.15 + Math.random() * 0.45,
      sway: 0.25 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]
    };
  }

  function drawFlake(f) {
    var x = Math.round(f.x), y = Math.round(f.y), s = f.size;
    ctx.fillStyle = f.color;
    if (f.kind === 0) {
      // 远处雪点
      ctx.fillRect(x, y, s, s);
    } else if (f.kind === 1) {
      // 像素十字雪花：横 + 竖 + 加粗中心
      ctx.fillRect(x - 2 * s, y, 5 * s, s);
      ctx.fillRect(x, y - 2 * s, s, 5 * s);
      ctx.fillRect(x - s, y - s, 3 * s, 3 * s);
    } else {
      // 斜向花瓣：三层错位方块
      for (var i = 0; i < 3; i++) {
        ctx.fillRect(x + i * s, y + i * s, s, s);
      }
    }
  }

  function resize() {
    W = window.innerWidth || document.documentElement.clientWidth;
    H = window.innerHeight || document.documentElement.clientHeight;
    canvas.width = W;
    canvas.height = H;
    var n = targetCount();
    if (flakes.length > n) { flakes.length = n; }
    while (flakes.length < n) { flakes.push(makeFlake(true)); }
  }

  function frame() {
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.vy;
      f.phase += 0.018;
      f.x += Math.sin(f.phase) * f.sway * 0.5;
      if (f.y > H + 10) {
        f.y = -12 - Math.random() * 40;
        f.x = Math.random() * W;
      }
      if (f.x < -12) { f.x = W + 10; }
      else if (f.x > W + 12) { f.x = -10; }
      drawFlake(f);
    }
    raf = window.requestAnimationFrame(frame);
  }

  function drawStatic() {
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) { drawFlake(flakes[i]); }
  }

  function start() {
    if (running) { return; }
    running = true;
    if (reduced) { drawStatic(); }
    else { raf = window.requestAnimationFrame(frame); }
  }

  function stop() {
    running = false;
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
  }

  window.addEventListener("resize", function () {
    resize();
    if (reduced) { drawStatic(); }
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
})();
