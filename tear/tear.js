/* 信条 · 撕纸
   归 C 座（撕纸）所有。对外只有一个函数：Tear.open()

   用法：
     <link rel="stylesheet" href="tear/tear.css">   放在 <head> 里
     <div id="tear-mount"></div>                    空盒子，A 留的
     <script src="tear/tear.js"></script>           放在 </body> 前
     按钮上写一句：  onclick="Tear.open()"

   这个文件不碰 localStorage、不引 store.js —— 撕的是还没存过的草稿。
   撕完什么都不留正文；只在收尾时通过 window.LetGo 记一次「放下」的次数（1 层纸屑 / 纸灰）。 */

(function () {
  'use strict';

  /* ================= 可调的数字 ================= */
  var MAX_TEARS  = 3;      /* 撕几次之后纸掉下去 */
  var MIN_SPAN   = 0.55;   /* 至少划过纸的多大比例才算数 */
  var EDGE_TOL   = 0.06;   /* 离纸边多近算碰到边 */
  var GAP        = 7;      /* 每撕一次，碎块往外弹开多少 px */
  var CLOSE_AFTER = 1100;  /* 掉完之后隔多少毫秒关掉覆盖层 */
  var LETGO_STAY = 1650;   /* 放下罐接收动画停留多久再关（有 LetGo 时用它代替 CLOSE_AFTER） */

  /* 烧纸（和撕纸并列的另一个结局） */
  var BURN_CELL     = 12;   /* 像素格边长 */
  var BURN_DURATION = 4.5;  /* 整张烧尽的秒数 */
  var BURN_TAIL     = 3.4;  /* 火线扫过后彻底烧穿还要的距离 */
  var BURN_SPARK_MS = 16;   /* 烧纸每帧间隔 */

  var NS = 'http://www.w3.org/2000/svg';

  /* ================= 状态（每次 open 都重置） ================= */
  var overlay = null;   /* 覆盖层 */
  var paper   = null;   /* 纸的舞台 */
  var layer   = null;   /* 正在拖的那道裂痕 */
  var line    = null;
  var fringe  = null;
  var draft   = null;   /* 写字的输入框 */
  var hint    = null;   /* 纸下面那行字 */
  var choice  = null;   /* 写完后的选择：撕掉 / 烧掉 / 改文字 三个按钮 */
  var doneBtn = null;   /* 「写完了」按钮，选完结局后藏掉 */
  var tearBtn = null, burnBtn = null, editBtn = null;

  var pieces = [];      /* 纸被分成的块，每块是一个多边形 */
  var cracks = [];      /* 已经撕成的裂痕 */
  var pts    = [];      /* 正在拖的这道 */
  var drawing = false;
  var draftText  = '';  /* 用户写下的字，撕开后每一块都带着它 */
  var textScroll = 0;   /* 字滚到哪儿了，新碎块要跟着滚到同一处 */
  var onDone = null;    /* 撕完要不要做点什么（一般不用） */
  var savedScroll = ''; /* 进来之前页面锁没锁滚动，出去要还原 */
  var pendingTimers = [];  /* 撕/烧过程中挂起的延时；close() 时全清，取消后不再计数 */

  function later(fn, ms) {
    var id = setTimeout(function () {
      var i = pendingTimers.indexOf(id);
      if (i >= 0) { pendingTimers.splice(i, 1); }
      fn();
    }, ms);
    pendingTimers.push(id);
    return id;
  }

  /* 烧纸用的状态（和撕纸互不干扰，各自一套） */
  var burnCv = null, burnCtx = null;   /* 接管纸面的 canvas */
  var burnDist = null;                 /* 每格到火源的扰动距离 */
  var burnMaxDist = 1, burnSpeed = 1;  /* 最远距离 & 火线速度 */
  var burnT = 0;                       /* 已烧秒数 */
  var burnOn = false;                  /* 是否正在烧 */
  var burnTimer = 0;
  var burnSparks = [];
  var burnFireCells = [];
  var burnCols = 0, burnRows = 0;      /* 纸被切成几格 */
  var burnW = 0, burnH = 0;            /* canvas 像素尺寸 */

  /* writing 写字 | choosing 选撕/烧 | ready 可撕 | aiming 点纸选起火点
     torn 撕过 | falling 正在掉 | burning 正在烧 | done 结束 */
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

  /* ================= 写完了：字从输入框搬进纸里，弹出两种结局选择 ================= */
  function lockText() {
    draftText  = draft.value;
    textScroll = draft.scrollTop;
    draft.remove();
    draft = null;
    buildPaper();
    doneBtn.hidden = true;           /* 「写完了」用完就藏掉 */
    state = 'choosing';              /* 等用户在「撕掉 / 烧掉」里选一个 */
    choice.hidden = false;           /* 显示两个按钮 */
    hint.textContent = '选择怎么处理这张纸：';
  }

  /* 回到写字：把碎块收掉、输入框放回去，字一个不动。
     从「撕掉 / 烧掉」的选择态和选完之后、还没真正动手之前都能回。 */
  function backToEdit() {
    if (state !== 'choosing' && state !== 'ready' && state !== 'torn' && state !== 'aiming') return;
    stopBurn();                      /* 万一点了烧又反悔，先把火停掉 */
    pieces.forEach(function (p) { p.wrap.remove(); });
    pieces = [];
    cracks = [];
    pts = [];
    layer.classList.remove('is-on');
    choice.hidden = true;
    tearBtn.hidden = false; burnBtn.hidden = false;   /* 下次写完还是三颗按钮 */
    doneBtn.hidden = false;
    state = 'writing';

    draft = document.createElement('textarea');
    draft.className = 'tear-draft';
    draft.placeholder = '想说什么，就写在这里。';
    draft.value = draftText;
    paper.insertBefore(draft, layer);
    buildPaper();                    /* 纸的底纹画在碎块上，输入框是透明的：必须重建一整块，否则只剩字、纸不见了 */
    pieces.forEach(function (p) { p.txt.textContent = ''; });  /* 字交给透明输入框显示，碎块只当白纸底纹；否则改字时新旧字会重叠成双影 */
    draft.addEventListener('input', fitPaperSize);
    hint.textContent = '写完再选：撕掉，或烧掉。都不留下。';
    fitPaperSize();
    draft.focus();
    try { draft.setSelectionRange(draft.value.length, draft.value.length); } catch (e) {}
  }

  function chooseTear() {
    if (state !== 'choosing') return;
    tearBtn.hidden = true; burnBtn.hidden = true;   /* 结局按钮收起来，「改文字」留着 */
    state = 'ready';
    hint.textContent = '划三次撕碎它：拖拽划开，或按 Enter / 空格';
    paper.focus();
  }

  function chooseBurn() {
    if (state !== 'choosing') return;
    tearBtn.hidden = true; burnBtn.hidden = true;
    state = 'aiming';
    hint.textContent = '点纸选起火点，或按 Enter / 空格从中间烧起';
    paper.focus();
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

    /* 选了「烧掉」后进入 aiming：点纸一下 → 从落点起火 */
    if (state === 'aiming') {
      layer.classList.remove('is-on');
      var at = pts[0];
      pts = [];
      startBurn(at.x, at.y);
      return;
    }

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

    /* 音效：真的撕开一块才响，一次划动一声，不会空划也响 */
    if (window.Sound && Sound.tear) Sound.tear();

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
    if (cracks.length < MAX_TEARS) {
      hint.textContent = '再划 ' + (MAX_TEARS - cracks.length) + ' 道：拖拽，或继续按 Enter / 空格';
    }

    if (cracks.length >= MAX_TEARS) {
      state = 'falling';
      later(fall, 520);
    }
  }

  /* 收尾：纸屑（tear）或纸灰（ash）落进情绪种子罐，弹出一次情绪判断框。
     没有 LetGo 时退回旧文案，不影响撕纸本身。
     返回关闭函数 finishClose（供判断框点击 / 自动兜底调用），失败返回 null。 */
  function letGoMoment(kind) {
    /* 覆盖层已被取消/关闭时，挂起的延时不能再记一次，也不能往已卸载的节点上写 */
    if (!overlay || !window.LetGo || typeof LetGo.record !== 'function') {
      return null;
    }
    var before = (typeof LetGo.get === 'function') ? LetGo.get().count : 0;
    /* 把写下的话交进去判一次情绪；letgo 只留情绪类别，原文当场丢弃不落盘 */
    var emoKey = (typeof LetGo.judgeEmotion === 'function') ? LetGo.judgeEmotion(draftText) : '';
    var state = LetGo.record(kind, draftText);
    var box = document.createElement('div');
    box.className = 'tear-letgo';
    box.setAttribute('aria-hidden', 'true');
    var line = (typeof LetGo.momentLine === 'function')
      ? LetGo.momentLine(before, state.count)
      : (state.count >= (LetGo.CAP || 5)
        ? '放下了。种子冒芽了。'
        : '放下了。这是第 ' + state.count + ' 次。');
    box.innerHTML = LetGo.jarHTML(state) + '<p class="tear-letgo-text">' + line + '</p>';
    overlay.appendChild(box);
    choice.hidden = true;   /* 收下这一刻，不再留着「改文字」 */
    hint.textContent = '';

    /* 只关一次：判断框点击或自动兜底都走这里，避免重复 onDone */
    var done = false;
    function finishClose() {
      if (done) return;
      done = true;
      close();
      if (typeof onDone === 'function') onDone();
    }

    /* 情绪判断框：读出这次的情绪 + 会开出的花，点一下就放下。
       罐子先落一拍，判断框再浮上来；不显示原文。 */
    if (typeof LetGo.readCardHTML === 'function') {
      var card = document.createElement('div');
      card.className = 'tear-read';
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-label', 'AI 读出的情绪，点一下放下');
      card.innerHTML = '<div class="tear-read-card">' + LetGo.readCardHTML(emoKey) + '</div>';
      card.addEventListener('click', finishClose);
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); finishClose(); }
      });
      later(function () {
        if (overlay) { overlay.appendChild(card); card.focus(); }
      }, 480);
    }

    return finishClose;
  }

  function fall() {
    pieces.forEach(function (p, i) {
      p.wrap.classList.add('is-falling');
      p.wrap.style.transitionDelay = (i * 0.07).toFixed(2) + 's';
      var spin = (Math.random() - .5) * 70;
      p.wrap.style.transform = 'translate(' + (p.jx * 5).toFixed(1) + 'px, 118vh) ' +
                               'rotate(' + (p.rot * 4 + spin).toFixed(1) + 'deg)';
    });
    later(function () {
      state = 'done';
      var finishClose = letGoMoment('tear');
      if (finishClose) {
        /* 判断框点一下就关；6 秒没人点也自动收，避免卡住 */
        later(finishClose, 6000);
        return;
      }
      hint.textContent = '没有了。';
      later(function () {
        close();
        if (typeof onDone === 'function') onDone();
      }, CLOSE_AFTER);
    }, 1500);
  }

  /* ================= 烧纸（并列的另一个结局） =================
     点纸的某一格 → 火从那格起，按到火源的距离向外蔓延，
     约 BURN_DURATION 秒整张烧尽。烧的是同一张纸：canvas 上照 tear.css
     画一遍纸面/像素边框/写下的字，烧穿的格子 clearRect 露出背景图。 */

  var BURN_C = {
    paper:   '#fcfbf7', ink:     '#5c4a72',
    edgeOut: '#a18c9b', edgeMid: '#e1bad0', edgeIn: '#7a6795',
    charYel: '#e8a0b8', charRed: '#9e2148', charDk:  '#4a2337',
    fireOut: '#ef5b7e', fireMid: '#ff8a5b', fireCore:'#ffd15c'
  };

  function burnHash(c, r) {
    var n = c * 374761393 + r * 668265263;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  }

  /* 建距离场：每格到火源的距离（带固定噪声 → 火线是不规则锯齿，不是完美圆） */
  function buildBurnDist(fc, fr) {
    burnDist = new Float32Array(burnCols * burnRows);
    burnMaxDist = 0.0001;
    for (var r = 0; r < burnRows; r++) {
      for (var c = 0; c < burnCols; c++) {
        var dx = c - fc, dy = r - fr;
        var d = Math.sqrt(dx * dx + dy * dy);
        var noise = (burnHash(c, r) - 0.5) * 1.6 + Math.sin(c * 0.55 + r * 0.31) * 0.45;
        d = Math.max(0, d + noise);
        burnDist[r * burnCols + c] = d;
        if (d > burnMaxDist) burnMaxDist = d;
      }
    }
    burnSpeed = (burnMaxDist + BURN_TAIL) / BURN_DURATION;
  }

  /* 在 canvas 上画一张完好的纸：纸面 + 三层像素边框 + 用户写下的字 */
  function drawBurnPaper() {
    burnCtx.clearRect(0, 0, burnW, burnH);
    burnCtx.fillStyle = BURN_C.paper;
    burnCtx.fillRect(0, 0, burnW, burnH);

    /* 三层像素边框，和 tear.css 的 border-image 同一套颜色/宽度 */
    burnCtx.fillStyle = BURN_C.edgeOut;
    burnCtx.fillRect(0, 0, burnW, 2); burnCtx.fillRect(0, burnH - 2, burnW, 2);
    burnCtx.fillRect(0, 0, 2, burnH); burnCtx.fillRect(burnW - 2, 0, 2, burnH);
    burnCtx.fillStyle = BURN_C.edgeMid;
    burnCtx.fillRect(2, 2, burnW - 4, 6); burnCtx.fillRect(2, burnH - 8, burnW - 4, 6);
    burnCtx.fillRect(2, 2, 6, burnH - 4); burnCtx.fillRect(burnW - 8, 2, 6, burnH - 4);
    burnCtx.fillStyle = BURN_C.edgeIn;
    burnCtx.fillRect(8, 8, burnW - 16, 4); burnCtx.fillRect(8, burnH - 12, burnW - 16, 4);
    burnCtx.fillRect(8, 8, 4, burnH - 16); burnCtx.fillRect(burnW - 12, 8, 4, burnH - 16);

    /* 写下的字：跟 .tear-piece-text 同一套排版 —— 居中、pre-wrap 折行、1.8 行高。
       原来是 fillText 逐行左对齐又不折行，撕开/烧掉切换时字会跳位，长句还会被裁。 */
    if (!draftText) return;
    var cs = draft ? window.getComputedStyle(draft) : null;
    var fontPx = (cs && parseFloat(cs.fontSize)) || 16;
    var lh = (cs && parseFloat(cs.lineHeight)) || fontPx * 1.8;
    var family = (cs && cs.fontFamily) || '"Ark Pixel", "Courier New", monospace';
    var weight = (cs && cs.fontWeight) || '400';
    /* .tear-piece 有 12px 像素边框，.tear-piece-text 定位在它的 padding box 里，
       所以 canvas 上的落笔点要额外让出 12px，才和撕开后的字落在同一处。 */
    var BORDER = 12;
    var padL = BORDER + ((cs && parseFloat(cs.paddingLeft)) || 24);
    var padR = BORDER + ((cs && parseFloat(cs.paddingRight)) || 24);
    var padT = BORDER + ((cs && parseFloat(cs.paddingTop)) || 32);
    var maxW = Math.max(1, burnW - padL - padR);

    burnCtx.fillStyle = (cs && cs.color) || BURN_C.ink;
    burnCtx.font = weight + ' ' + fontPx + 'px ' + family;
    burnCtx.textBaseline = 'top';

    /* 先显式换行，再按实际字宽折行；跟 CSS 的 pre-wrap + word-break: break-word 对齐 */
    var rows = [];
    function wrapLine(line) {
      if (line === '') { rows.push(''); return; }
      var tokens = line.match(/\s+|\S+/g) || [line];
      var cur = '';
      for (var t = 0; t < tokens.length; t++) {
        var tok = tokens[t];
        if (burnCtx.measureText(cur + tok).width <= maxW) { cur += tok; continue; }
        if (cur) { rows.push(cur); cur = ''; }
        if (burnCtx.measureText(tok).width <= maxW) { cur = tok; continue; }
        /* 单词本身超宽：逐字切（含代理对，别把 emoji 劈成两半） */
        var cps = Array.from(tok), part = '';
        for (var i = 0; i < cps.length; i++) {
          if (part && burnCtx.measureText(part + cps[i]).width > maxW) {
            rows.push(part); part = '';
          }
          part += cps[i];
        }
        cur = part;
      }
      if (cur) { rows.push(cur); }
    }
    var srcLines = draftText.split('\n');
    for (var n = 0; n < srcLines.length; n++) { wrapLine(srcLines[n]); }

    var glyphDrop = Math.max(0, (lh - fontPx) / 2);
    for (var r = 0; r < rows.length; r++) {
      var y = padT + r * lh + glyphDrop - textScroll;
      if (y > burnH || y + fontPx < 0) { continue; }
      var w = burnCtx.measureText(rows[r]).width;
      burnCtx.fillText(rows[r], burnW / 2 - w / 2, y);
    }
  }

  function burnStateOf(age) {
    if (age < 0)          return null;
    if (age < 0.7)        return 'charYel';  /* 火烤前缘 */
    if (age < 1.7)        return 'fire';
    if (age < BURN_TAIL)  return 'char';
    return 'burned';
  }

  function burnRender() {
    drawBurnPaper();                 /* 先画完好纸，再把烧掉的地方挖掉 */
    var front = burnT * burnSpeed;
    burnFireCells.length = 0;
    var cw = burnW / burnCols, ch = burnH / burnRows;

    for (var c = 0; c < burnCols; c++) {
      for (var r = 0; r < burnRows; r++) {
        var age = front - burnDist[r * burnCols + c];
        var st = burnStateOf(age);
        if (!st) continue;
        var x = Math.floor(c * cw), y = Math.floor(r * ch);
        var w = Math.ceil(cw) + 1, h = Math.ceil(ch) + 1;   /* +1 覆盖取整缝隙 */

        if (st === 'burned') {
          burnCtx.clearRect(x, y, w, h);      /* 烧穿 → 透明，露背景图 */
        } else if (st === 'char') {
          burnCtx.fillStyle = BURN_C.charDk;
          burnCtx.fillRect(x, y, w, h);
          if ((c + r) % 5 === 0) {
            burnCtx.fillStyle = BURN_C.charRed;
            burnCtx.fillRect(x, y + h - 4, w, 4);
          }
        } else if (st === 'charYel') {
          burnCtx.fillStyle = BURN_C.charYel;
          burnCtx.fillRect(x, y, w, h);
        } else if (st === 'fire') {
          burnFireCells.push([c, r]);
          var blink = Math.floor(burnT * 12 + c + r) % 3;
          burnCtx.fillStyle = blink === 0 ? BURN_C.fireOut : (blink === 1 ? BURN_C.fireMid : BURN_C.fireCore);
          burnCtx.fillRect(x, y, w, h);
          burnCtx.fillStyle = BURN_C.fireOut;
          burnCtx.fillRect(x, y - 6, w, 6);   /* 火苗往上舔半格 */
        }
      }
    }

    /* 火星 */
    for (var i = burnSparks.length - 1; i >= 0; i--) {
      var s = burnSparks[i];
      s.y -= s.vy;
      s.x += s.vx + Math.sin((burnT + s.ph) * 6) * 0.6;
      s.life -= 1;
      if (s.life <= 0) { burnSparks.splice(i, 1); continue; }
      burnCtx.fillStyle = s.c;
      burnCtx.fillRect(Math.round(s.x), Math.round(s.y), s.s, s.s);
    }
  }

  function burnEmitSparks() {
    if (!burnFireCells.length) return;
    var n = 2 + Math.floor(Math.random() * 3);
    var cw = burnW / burnCols, ch = burnH / burnRows;
    for (var i = 0; i < n; i++) {
      var cell = burnFireCells[Math.floor(Math.random() * burnFireCells.length)];
      var q = Math.random();
      burnSparks.push({
        x: cell[0] * cw + Math.random() * cw,
        y: cell[1] * ch,
        vx: (Math.random() - 0.5) * 0.8,
        vy: 0.7 + Math.random() * 1.3,
        s: Math.random() < 0.35 ? 4 : 6,
        life: 20 + Math.floor(Math.random() * 18),
        ph: Math.random() * 10,
        c: q < 0.4 ? BURN_C.fireCore : (q < 0.75 ? BURN_C.fireMid : BURN_C.fireOut)
      });
    }
  }

  function burnTick() {
    if (!burnOn) return;
    burnT += 0.016;
    if (Math.random() < 0.9) burnEmitSparks();
    burnRender();
    if (burnT > BURN_DURATION + 0.9) {
      /* 音效：火一灭就开始淡出，跟画面同步，不等覆盖层关掉 */
      if (window.Sound && Sound.stopBurn) Sound.stopBurn();
      burnOn = false;
      burnTimer = 0;
      state = 'done';
      var finishClose = letGoMoment('ash');
      if (finishClose) {
        /* 判断框点一下就关；6 秒没人点也自动收，避免卡住 */
        later(finishClose, 6000);
      } else {
        hint.textContent = '没有了。';
        later(function () {
          close();
          if (typeof onDone === 'function') onDone();
        }, CLOSE_AFTER);
      }
    } else {
      burnTimer = later(burnTick, BURN_SPARK_MS);
    }
  }

  /* 从落点开始烧。fx/fy 是相对纸的比例坐标（0~1） */
  function startBurn(fx, fy) {
    if (burnOn || state !== 'aiming') return;
    /* 音效：起火这一刻开始烧纸声，烧完/反悔时 stopBurn 会淡出 */
    if (window.Sound && Sound.burn) Sound.burn();
    var rect = paper.getBoundingClientRect();
    burnW = Math.round(rect.width);
    burnH = Math.round(rect.height);
    burnCols = Math.max(1, Math.round(burnW / BURN_CELL));
    burnRows = Math.max(1, Math.round(burnH / BURN_CELL));

    burnCv = document.createElement('canvas');
    burnCv.className = 'tear-burn-canvas';
    burnCv.width = burnW; burnCv.height = burnH;
    burnCtx = burnCv.getContext('2d');
    paper.appendChild(burnCv);
    paper.classList.add('is-burning');   /* 隐掉原纸 */

    var fc = Math.max(0, Math.min(burnCols - 1, Math.round(fx * burnCols)));
    var fr = Math.max(0, Math.min(burnRows - 1, Math.round(fy * burnRows)));
    buildBurnDist(fc, fr);
    burnT = 0;
    burnSparks = [];
    state = 'burning';
    hint.textContent = '';
    burnRender();
    burnOn = true;
    burnTimer = later(burnTick, BURN_SPARK_MS);
  }

  /* ================= 鼠标 ================= */
  function onDown(e) {
    if (state === 'writing') return;                 /* 写字的时候不撕 */
    if (state === 'choosing') return;                /* 还没选撕/烧，点纸不响应 */
    if (state === 'falling' || state === 'done' || state === 'burning') return;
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

  /* 停掉正在烧的火，并撤掉 canvas。close 和「改文字」都要用 */
  function stopBurn() {
    if (burnTimer) { clearTimeout(burnTimer); burnTimer = 0; }
    /* 音效：火停了声音也要跟着淡出（close / 改文字 都会走这里） */
    if (window.Sound && Sound.stopBurn) Sound.stopBurn();
    burnOn = false;
    burnSparks = []; burnFireCells = []; burnT = 0;
    burnCv = null; burnCtx = null; burnDist = null;
    if (paper) {
      paper.classList.remove('is-burning');
      var old = paper.querySelector('.tear-burn-canvas');
      if (old) { old.remove(); }
    }
  }

  /* ================= 键盘 =================
     撕 / 烧两条路都能只用 Enter 或空格走完：
     在 ready 态按一下 = 从中间划一道；在 aiming 态按一下 = 从中心起火。
     真正在写字（writing）时完全不接管，回车照旧换行。 */
  function onKey(e) {
    if (!overlay) { return; }
    /* torn：键盘撕过一道之后还在这一态，得让下面的每一道也能按出来 */
    if (state !== 'ready' && state !== 'torn' && state !== 'aiming') { return; }
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') { return; }
    if (e.target && e.target.tagName === 'BUTTON') { return; }  /* 按钮自己处理，别按一次干两件事 */
    e.preventDefault();

    drawing = true;
    if (state === 'ready' || state === 'torn') {
      pts = [];
      for (var i = 0; i <= 8; i++) {
        pts.push({ x: i / 8, y: 0.44 + (Math.random() - .5) * 0.03 });
      }
      layer.classList.add('is-on');
      drawLive();
      finish();
    } else {
      pts = [{ x: 0.5, y: 0.5 }];   /* finish 的 aiming 分支会读第一点当火源 */
      layer.classList.add('is-on');
      drawLive();
      finish();
    }
  }

  /* ================= 关掉覆盖层 ================= */
  function close() {
    if (!overlay) return;
    /* 取消时把所有挂起的收尾延时清掉，否则关掉后还会记数、还会报错 */
    pendingTimers.forEach(function (id) { clearTimeout(id); });
    pendingTimers = [];
    overlay.removeEventListener('pointerdown', onDown);
    overlay.removeEventListener('pointermove', onMove);
    overlay.removeEventListener('pointerup', finish);
    overlay.removeEventListener('pointercancel', finish);
    overlay.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', fitPaperSize);   /* 不开就漏一个监听，下次打开会叠一层 */
    overlay.remove();
    overlay = null; paper = null; layer = null; line = null; fringe = null;
    draft = null; hint = null; choice = null; doneBtn = null;
    tearBtn = null; burnBtn = null; editBtn = null;
    pieces = []; cracks = []; pts = [];
    drawing = false;

    /* 收掉烧纸：停定时器、清 canvas 和状态 */
    stopBurn();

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
    back.className = 'back-btn';   /* 和 write 页返回键同一个 class，样式全在 style.css，效果永远一致 */
    back.type = 'button';
    back.setAttribute('aria-label', '算了，留着');   /* 图标按钮：文字留给读屏软件 */
    back.title = '算了，留着';                        /* 鼠标悬停显示提示 */
    back.innerHTML = '<svg viewBox="0 0 21 21" aria-hidden="true" focusable="false" shape-rendering="crispEdges" fill="currentColor"><path d="M9 0h3v1h-3z M8 1h4v1h-4z M7 2h5v1h-5z M6 3h6v1h-6z M5 4h6v1h-6z M4 5h6v1h-6z M3 6h6v1h-6z M2 7h5v1h-5z M1 8h19v1h-19z M0 9h21v3h-21z M1 12h19v1h-19z M2 13h5v1h-5z M3 14h6v1h-6z M4 15h6v1h-6z M5 16h6v1h-6z M6 17h6v1h-6z M7 18h5v1h-5z M8 19h4v1h-4z M9 20h3v1h-3z"/></svg>';
    back.addEventListener('click', close);
    overlay.appendChild(back);

    paper = document.createElement('div');
    paper.className = 'tear-paper';
    paper.tabIndex = -1;   /* 选完撕/烧后把焦点交给它，键盘按 Enter 才走得到 onKey */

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

    doneBtn = document.createElement('button');
    doneBtn.className = 'tear-done';   /* 样式在 tear.css 里，和全站按钮统一 */
    doneBtn.type = 'button';
    doneBtn.textContent = '写完了';
    doneBtn.addEventListener('click', lockText);
    overlay.appendChild(doneBtn);

    hint = document.createElement('p');
    hint.className = 'tear-hint';
    hint.textContent = '写完再选：撕掉，或烧掉。都不留下。';
    overlay.appendChild(hint);

    /* 写完后的三种选择，默认藏着，lockText 才显示 */
    choice = document.createElement('div');
    choice.className = 'tear-choice';
    choice.hidden = true;
    tearBtn = document.createElement('button');
    tearBtn.className = 'tear-done';
    tearBtn.type = 'button';
    tearBtn.textContent = '撕掉';
    tearBtn.addEventListener('click', chooseTear);
    burnBtn = document.createElement('button');
    burnBtn.className = 'tear-done tear-burn-btn';
    burnBtn.type = 'button';
    burnBtn.textContent = '烧掉';
    burnBtn.addEventListener('click', chooseBurn);
    /* 改文字：不想撕了，回去接着改，字还在 */
    editBtn = document.createElement('button');
    editBtn.className = 'tear-done tear-edit-btn';
    editBtn.type = 'button';
    editBtn.textContent = '改文字';
    editBtn.addEventListener('click', backToEdit);
    choice.appendChild(tearBtn);
    choice.appendChild(burnBtn);
    choice.appendChild(editBtn);
    overlay.appendChild(choice);

    /* 情绪种子入口：贴在撕纸界面的下方，点开看放下了几次（不占撕纸/烧纸区域） */
    if (window.LetGo && typeof LetGo.attach === 'function') { LetGo.attach(overlay); }

    mount.appendChild(overlay);

    overlay.addEventListener('pointerdown', onDown);
    overlay.addEventListener('pointermove', onMove);
    overlay.addEventListener('pointerup', finish);
    overlay.addEventListener('pointercancel', finish);
    overlay.addEventListener('keydown', onKey);

    buildPaper();
    draft.addEventListener('input', fitPaperSize);
    window.addEventListener('resize', fitPaperSize);
    fitPaperSize();
    draft.focus();
  }

  window.Tear = { open: open, close: close };
})();
