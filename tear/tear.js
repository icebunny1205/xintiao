/* 信条 · 撕纸
   归 C 座（撕纸）所有。对外只有一个函数：Tear.open()

   用法：
     <link rel="stylesheet" href="tear/tear.css">   放在 <head> 里
     <div id="tear-mount"></div>                    空盒子，A 留的
     <script src="tear/tear.js"></script>           放在 </body> 前
     按钮上写一句：  onclick="Tear.open()"

   这个文件不碰 localStorage、不引 store.js —— 撕的是还没存过的草稿。
   撕完什么都不留，这是对的。 */

(function () {
  'use strict';

  /* ================= 可调的数字 ================= */
  var MAX_TEARS  = 3;      /* 撕几次之后纸掉下去 */
  var MIN_SPAN   = 0.55;   /* 至少划过纸的多大比例才算数 */
  var EDGE_TOL   = 0.06;   /* 离纸边多近算碰到边 */
  var GAP        = 7;      /* 每撕一次，碎块往外弹开多少 px */
  var CLOSE_AFTER = 1100;  /* 掉完之后隔多少毫秒关掉覆盖层 */

  var NS = 'http://www.w3.org/2000/svg';

  /* ================= 状态（每次 open 都重置） ================= */
  var overlay = null;   /* 覆盖层 */
  var paper   = null;   /* 纸的舞台 */
  var layer   = null;   /* 正在拖的那道裂痕 */
  var line    = null;
  var fringe  = null;
  var draft   = null;   /* 写字的输入框 */
  var hint    = null;   /* 纸下面那行字 */

  var pieces = [];      /* 纸被分成的块，每块是一个多边形 */
  var cracks = [];      /* 已经撕成的裂痕 */
  var pts    = [];      /* 正在拖的这道 */
  var drawing = false;
  var draftText  = '';  /* 用户写下的字，撕开后每一块都带着它 */
  var textScroll = 0;   /* 字滚到哪儿了，新碎块要跟着滚到同一处 */
  var onDone = null;    /* 撕完要不要做点什么（一般不用） */
  var savedScroll = ''; /* 进来之前页面锁没锁滚动，出去要还原 */

  /* writing 正在写字 | ready 可以撕 | torn 撕过 | falling 正在掉 | done 掉完了 */
  var state = 'writing';

  /* ================= 几何工具 ================= */
  function toRatio(e) {
    var r = paper.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  /* 两条线段有没有交点，有就返回交点 */
  function segInter(a, b, c, d) {
    var rx = b.x - a.x, ry = b.y - a.y;
    var sx = d.x - c.x, sy = d.y - c.y;
    var den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) return null;
    var t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
    var u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
    if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
    return { t: t, pt: { x: a.x + t * rx, y: a.y + t * ry } };
  }

  /* 用一条折线把一个多边形切成两半。切不了就返回 null */
  function splitPoly(poly, cut) {
    var hits = [];
    var i, j, k;
    for (i = 0; i < cut.length - 1; i++) {
      for (j = 0; j < poly.length; j++) {
        var hit = segInter(cut[i], cut[i + 1], poly[j], poly[(j + 1) % poly.length]);
        if (hit) hits.push({ li: i, t: hit.t, pt: hit.pt, pj: j });
      }
    }
    if (hits.length < 2) return null;
    hits.sort(function (a, b) { return a.li - b.li || a.t - b.t; });
    var A = hits[0], B = hits[hits.length - 1];
    if (A.pj === B.pj) return null;

    /* 裂痕从 A 到 B 中间经过的点 */
    var mid = [];
    for (k = A.li + 1; k <= B.li; k++) mid.push(cut[k]);

    var one = [A.pt];
    var idx = (A.pj + 1) % poly.length;
    for (var n = 0; n < poly.length + 2; n++) {
      one.push(poly[idx]);
      if (idx === B.pj) break;
      idx = (idx + 1) % poly.length;
    }
    one.push(B.pt);
    for (k = mid.length - 1; k >= 0; k--) one.push(mid[k]);

    var two = [B.pt];
    idx = (B.pj + 1) % poly.length;
    for (n = 0; n < poly.length + 2; n++) {
      two.push(poly[idx]);
      if (idx === A.pj) break;
      idx = (idx + 1) % poly.length;
    }
    two.push(A.pt);
    for (k = 0; k < mid.length; k++) two.push(mid[k]);

    return [clean(one), clean(two)];
  }

  /* 去掉挨着的重复点 */
  function clean(poly) {
    var out = [];
    for (var i = 0; i < poly.length; i++) {
      var p = poly[i], l = out[out.length - 1];
      if (!l || Math.hypot(p.x - l.x, p.y - l.y) > 1e-6) out.push(p);
    }
    return out;
  }

  function bbox(poly) {
    var xs = poly.map(function (p) { return p.x; });
    var ys = poly.map(function (p) { return p.y; });
    return {
      x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs),
      y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys)
    };
  }

  /* ================= 画碎块 ================= */
  function makePiece(poly) {
    var wrap = document.createElement('div');
    wrap.className = 'tear-piece-wrap';
    var el = document.createElement('div');
    el.className = 'tear-piece';
    el.style.clipPath = 'polygon(' +
      poly.map(function (p) {
        return (p.x * 100).toFixed(2) + '% ' + (p.y * 100).toFixed(2) + '%';
      }).join(',') + ')';

    /* 字先放，撕痕盖在字上面 —— 毛边要压住字 */
    var txt = document.createElement('div');
    txt.className = 'tear-piece-text';
    txt.textContent = draftText;
    el.appendChild(txt);

    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'tear-piece-cracks');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    el.appendChild(svg);

    wrap.appendChild(el);
    paper.insertBefore(wrap, layer);
    txt.scrollTop = textScroll;   /* 新碎块的字要滚到和原来同一处，否则错位 */
    return {
      poly: poly, wrap: wrap, el: el, svg: svg, txt: txt,
      jx: (Math.random() - .5) * 8,
      jy: (Math.random() - .5) * 6,
      rot: (Math.random() - .5) * 3
    };
  }

  /* 把所有裂痕画进每一块里（裁到哪儿就露出哪儿的毛边） */
  function renderCracks() {
    var html = cracks.map(function (c) {
      var s = c.map(function (p) {
        return (p.x * 100).toFixed(2) + ',' + (p.y * 100).toFixed(2);
      }).join(' ');
      return '<polyline points="' + s + '" fill="none" stroke="var(--t-fringe)" ' +
             'stroke-width="var(--t-fringe-w)" stroke-linejoin="round" stroke-linecap="round" ' +
             'vector-effect="non-scaling-stroke"/>';
    }).join('');
    pieces.forEach(function (p) { p.svg.innerHTML = html; });
  }

  /* 碎块各自往外弹开一点、歪一点 */
  function layout() {
    var n = cracks.length;
    pieces.forEach(function (p) {
      var b = bbox(p.poly);
      var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      var dx = cx - .5, dy = cy - .5;
      var len = Math.hypot(dx, dy) || 1;
      var tx = (dx / len) * GAP * n + p.jx * n;
      var ty = (dy / len) * GAP * n * .6 + p.jy * n;
      p.wrap.style.transformOrigin = (cx * 100).toFixed(2) + '% ' + (cy * 100).toFixed(2) + '%';
      p.wrap.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) ' +
                               'rotate(' + (p.rot * n).toFixed(2) + 'deg)';
    });
  }

  function buildPaper() {
    pieces.forEach(function (p) { p.wrap.remove(); });
    pieces = [makePiece([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])];
    cracks = [];
    renderCracks();
  }

  /* ================= 纸跟着字数往下长 =================
     一开始就是一整条横纸（宽 560、高 108，只放得下一行字），
     写多少行，纸就往下长到多少，最多到屏幕高度的七成，再多就在纸里滚。
     撕开用的一直是「百分之几」的比例坐标，不是固定像素，
     所以纸长高以后，撕口位置、碎块形状都还准。 */
  function fitPaperSize() {
    if (!draft || state !== 'writing') return;   /* 已经开始撕了就不许再变 */

    var vh = window.innerHeight;
    var minH = 108;                              /* 和 tear.css 里 --t-paper-h 对上 */
    var maxH = Math.min(720, vh * 0.70);         /* 再高就顶到「写完了」按钮了 */

    /* 先把纸压成 0 高：纸有高度的时候，scrollHeight 最少等于纸高，
       量不出「内容到底需要多高」 */
    paper.style.height = '0px';
    var need = draft.scrollHeight;
    paper.style.height = Math.max(minH, Math.min(maxH, need)) + 'px';
  }

  /* ================= 写完了：字从输入框搬进纸里 ================= */
  function lockText() {
    draftText  = draft.value;
    textScroll = draft.scrollTop;
    draft.remove();
    draft = null;
    buildPaper();
    state = 'ready';
    hint.textContent = '按住鼠标划过去，把这张纸撕开。';
  }

  /* ================= 撕 ================= */
  function isThrough() {
    if (pts.length < 2) return null;
    var xs = pts.map(function (p) { return p.x; });
    var ys = pts.map(function (p) { return p.y; });
    if (Math.min.apply(null, xs) <= EDGE_TOL && Math.max.apply(null, xs) >= 1 - EDGE_TOL) return 'x';
    if (Math.min.apply(null, ys) <= EDGE_TOL && Math.max.apply(null, ys) >= 1 - EDGE_TOL) return 'y';
    return null;
  }

  function spanEnough() {
    if (pts.length < 2) return null;
    var xs = pts.map(function (p) { return p.x; });
    var ys = pts.map(function (p) { return p.y; });
    if (Math.max.apply(null, xs) - Math.min.apply(null, xs) >= MIN_SPAN) return 'x';
    if (Math.max.apply(null, ys) - Math.min.apply(null, ys) >= MIN_SPAN) return 'y';
    return null;
  }

  /* 把裂痕两头补到纸边 */
  function extendToEdges(dir) {
    var first = pts[0], last = pts[pts.length - 1];
    if (dir === 'x') {
      pts.unshift({ x: -0.04, y: first.y });
      pts.push({ x: 1.04, y: last.y });
    } else {
      pts.unshift({ x: first.x, y: -0.04 });
      pts.push({ x: last.x, y: 1.04 });
    }
  }

  function drawLive() {
    var s = pts.map(function (p) {
      return (p.x * 100).toFixed(2) + ',' + (p.y * 100).toFixed(2);
    }).join(' ');
    line.setAttribute('points', s);
    fringe.setAttribute('points', s);
  }

  function finish() {
    if (!drawing) return;
    drawing = false;

    var dir = isThrough() || spanEnough();
    if (!dir) { layer.classList.remove('is-on'); pts = []; return; }

    extendToEdges(dir);

    /* 裂痕穿过的每一块都裂成两半 */
    var next = [];
    var didSplit = false;
    pieces.forEach(function (p) {
      var res = splitPoly(p.poly, pts);
      if (res) {
        didSplit = true;
        next.push(makePiece(res[0]), makePiece(res[1]));
        p.wrap.remove();
      } else {
        next.push(p);
      }
    });

    if (!didSplit) { layer.classList.remove('is-on'); pts = []; return; }

    pieces = next;
    cracks.push(pts.slice());
    layer.classList.remove('is-on');
    pts = [];
    renderCracks();

    /* 新裂开的块抖一下 */
    pieces.forEach(function (p) { p.el.classList.add('is-rip'); });
    /* 先让它们贴在原位，下一帧再弹开，才有「撕开」的那一下 */
    void paper.offsetWidth;
    layout();
    state = 'torn';

    if (cracks.length >= MAX_TEARS) {
      state = 'falling';
      setTimeout(fall, 520);
    }
  }

  function fall() {
    pieces.forEach(function (p, i) {
      p.wrap.classList.add('is-falling');
      p.wrap.style.transitionDelay = (i * 0.07).toFixed(2) + 's';
      var spin = (Math.random() - .5) * 70;
      p.wrap.style.transform = 'translate(' + (p.jx * 5).toFixed(1) + 'px, 118vh) ' +
                               'rotate(' + (p.rot * 4 + spin).toFixed(1) + 'deg)';
    });
    setTimeout(function () {
      state = 'done';
      hint.textContent = '没有了。';
      setTimeout(function () {
        close();
        if (typeof onDone === 'function') onDone();
      }, CLOSE_AFTER);
    }, 1500);
  }

  /* ================= 鼠标 ================= */
  function onDown(e) {
    if (state === 'writing') return;                 /* 写字的时候不撕 */
    if (state === 'falling' || state === 'done') return;
    if (e.target.closest && e.target.closest('button, a')) return;  /* 点退路不算撕 */
    drawing = true;
    pts = [toRatio(e)];
    layer.classList.add('is-on');
    drawLive();
  }

  function onMove(e) {
    if (!drawing) return;
    var p = toRatio(e);
    var last = pts[pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.012) return;
    /* 每个点随机抖一点，撕边才不是一条笔直的线 */
    pts.push({
      x: p.x + (Math.random() - .5) * 0.012,
      y: p.y + (Math.random() - .5) * 0.028
    });
    drawLive();
  }

  /* ================= 关掉覆盖层 ================= */
  function close() {
    if (!overlay) return;
    overlay.removeEventListener('pointerdown', onDown);
    overlay.removeEventListener('pointermove', onMove);
    overlay.removeEventListener('pointerup', finish);
    overlay.removeEventListener('pointercancel', finish);
    window.removeEventListener('resize', fitPaperSize);   /* 不开就漏一个监听，下次打开会叠一层 */
    overlay.remove();
    overlay = null; paper = null; layer = null; line = null; fringe = null;
    draft = null; hint = null;
    pieces = []; cracks = []; pts = [];
    drawing = false;
    document.body.style.overflow = savedScroll;   /* 还原滚动 */
  }

  /* ================= 对外只有一个函数 ================= */
  /* options 可以不传。要传的话：
       onDone  撕完并关掉之后调用一次，一般不用 */
  function open(options) {
    if (overlay) return;              /* 已经开着就别开第二层 */
    options = options || {};

    var mount = document.getElementById('tear-mount');
    if (!mount) {
      console.warn('tear.js：页面上没有 <div id="tear-mount">，撕纸没地方挂。');
      return;
    }

    /* 每次都从干净状态开始 */
    pieces = []; cracks = []; pts = [];
    drawing = false;
    draftText = ''; textScroll = 0;
    onDone = options.onDone || null;
    state = 'writing';

    /* 盖住页面，锁住滚动 */
    savedScroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    overlay = document.createElement('div');
    overlay.className = 'tear-overlay';

    var back = document.createElement('button');
    back.className = 'tear-back';
    back.type = 'button';
    back.textContent = '算了，留着';
    back.addEventListener('click', close);
    overlay.appendChild(back);

    paper = document.createElement('div');
    paper.className = 'tear-paper';

    draft = document.createElement('textarea');
    draft.className = 'tear-draft';
    draft.placeholder = '想说什么，就写在这里。';
    paper.appendChild(draft);

    layer = document.createElementNS(NS, 'svg');
    layer.setAttribute('class', 'tear-crack');
    layer.setAttribute('viewBox', '0 0 100 100');
    layer.setAttribute('preserveAspectRatio', 'none');
    fringe = document.createElementNS(NS, 'polyline');
    fringe.setAttribute('fill', 'none');
    fringe.setAttribute('stroke', 'var(--t-fringe)');
    fringe.setAttribute('stroke-width', 'var(--t-fringe-w)');
    fringe.setAttribute('stroke-linejoin', 'round');
    fringe.setAttribute('stroke-linecap', 'round');
    fringe.setAttribute('vector-effect', 'non-scaling-stroke');
    line = document.createElementNS(NS, 'polyline');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', 'var(--t-crack)');
    line.setAttribute('stroke-width', 'var(--t-crack-w)');
    line.setAttribute('stroke-linejoin', 'round');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    layer.appendChild(fringe);
    layer.appendChild(line);
    paper.appendChild(layer);

    overlay.appendChild(paper);

    var doneBtn = document.createElement('button');
    doneBtn.className = 'tear-done';   /* 样式在 tear.css 里，和全站按钮统一 */
    doneBtn.type = 'button';
    doneBtn.textContent = '写完了';
    doneBtn.addEventListener('click', lockText);
    overlay.appendChild(doneBtn);

    hint = document.createElement('p');
    hint.className = 'tear-hint';
    hint.textContent = '写完再撕。撕掉的话不会留下。';
    overlay.appendChild(hint);

    mount.appendChild(overlay);

    overlay.addEventListener('pointerdown', onDown);
    overlay.addEventListener('pointermove', onMove);
    overlay.addEventListener('pointerup', finish);
    overlay.addEventListener('pointercancel', finish);

    buildPaper();
    draft.addEventListener('input', fitPaperSize);
    window.addEventListener('resize', fitPaperSize);
    fitPaperSize();
    draft.focus();
  }

  window.Tear = { open: open, close: close };
})();
