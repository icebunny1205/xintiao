/* 信条 · 情绪种子（letgo）
   撕掉 / 烧掉之后，纸屑或纸灰落进一只小罐，按次数慢慢长：
   1~4 次 攒纸屑 → 5 次冒芽 → 6~11 次一点点长高 → 12 次结花苞 → 20 次开花。
   开花后可以起个名字，收进「花房」；罐子清空，重新从一颗种子开始。
   只存次数、层序与花名（xintiao_letgo / xintiao_letgo_garden），不存正文、字数、收信人。
   入口不再挂在门厅，由 tear.js 在撕纸界面打开时调用 LetGo.attach(overlay) 挂在界面下方。
   对外：window.LetGo { get, record, clear, jarHTML, attach, refresh, stageOf, momentLine, garden, nameBloom, CAP, BUD, BLOOM } */
(function () {
  "use strict";

  var KEY = "xintiao_letgo";
  var GARDEN_KEY = "xintiao_letgo_garden";
  var CAP = 5;     /* 5 次：冒芽 */
  var BUD = 12;    /* 12 次：结花苞 */
  var BLOOM = 20;  /* 20 次：开花 */
  var MAX_LAYERS = 5;   /* 罐里最多显示的纸屑层数 */
  var NAME_MAX = 12;

  function pad(n) { return ("0" + n).slice(-2); }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function norm(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    var count = Math.max(0, parseInt(raw.count, 10) || 0);
    var layers = [];
    if (Array.isArray(raw.layers)) {
      for (var i = 0; i < raw.layers.length; i++) {
        if (raw.layers[i] === "tear" || raw.layers[i] === "ash") { layers.push(raw.layers[i]); }
      }
    }
    layers = layers.slice(-MAX_LAYERS);
    /* 只有次数没有层序的旧/手写数据：按纸屑补齐 */
    if (!layers.length && count > 0) {
      var fill = Math.min(count, MAX_LAYERS);
      for (var j = 0; j < fill; j++) { layers.push("tear"); }
    }
    return {
      count: count,
      tear: Math.max(0, parseInt(raw.tear, 10) || 0),
      ash: Math.max(0, parseInt(raw.ash, 10) || 0),
      layers: layers,
      lastAt: typeof raw.lastAt === "string" ? raw.lastAt : ""
    };
  }

  function get() {
    try { return norm(JSON.parse(localStorage.getItem(KEY) || "{}")); }
    catch (e) { return norm({}); }
  }

  function write(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function record(kind) {
    var state = get();
    kind = kind === "ash" ? "ash" : "tear";
    state.count += 1;
    state[kind] += 1;
    state.layers.push(kind);
    if (state.layers.length > MAX_LAYERS) { state.layers = state.layers.slice(-MAX_LAYERS); }
    state.lastAt = today();
    write(state);
    refresh();
    return state;
  }

  function clear() {
    try { localStorage.removeItem(KEY); } catch (e) {}
    refresh();
  }

  /* ---------- 花房（命名后存放的花） ---------- */
  function garden() {
    try {
      var raw = JSON.parse(localStorage.getItem(GARDEN_KEY) || "[]");
      if (!Array.isArray(raw)) { return []; }
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var f = raw[i];
        if (f && typeof f.name === "string" && f.name) {
          out.push({ name: f.name, at: typeof f.at === "string" ? f.at : "" });
        }
      }
      return out;
    } catch (e) { return []; }
  }

  function saveGarden(list) {
    try { localStorage.setItem(GARDEN_KEY, JSON.stringify(list)); } catch (e) {}
  }

  /* 开花后起名收进花房；成功返回 {name}，失败返回 null */
  function nameBloom(name) {
    var state = get();
    if (state.count < BLOOM) { return null; }
    /* 按 Unicode 字符截断（不是 UTF-16 码元），否则 emoji 会被劈成半截乱码 */
    var chars = Array.from(String(name == null ? "" : name).replace(/\s+/g, " ").trim());
    name = chars.slice(0, NAME_MAX).join("");
    if (!name) { return null; }
    var list = garden();
    list.push({ name: name, at: today() });
    saveGarden(list);
    /* 这朵花收进花房，罐子空出来，重新种下一颗种子 */
    write({ count: 0, tear: 0, ash: 0, layers: [], lastAt: "" });
    refresh();
    return { name: name };
  }

  /* ---------- 阶段 ---------- */
  function stageOf(count) {
    count = Math.max(0, parseInt(count, 10) || 0);
    if (count >= BLOOM) {
      return { key: "bloom", label: "开花了", tag: "花", moment: "开花了，记得给它起个名字。", left: 0 };
    }
    if (count >= BUD) {
      return { key: "bud", label: "结了一个花苞", tag: "苞", moment: "结了一个花苞。", left: BLOOM - count };
    }
    if (count >= CAP) {
      return {
        key: "grow",
        label: count === CAP ? "冒芽了" : "又长高了一点",
        tag: "芽",
        moment: count === CAP ? "种子冒芽了。" : "又长高了一点。",
        left: BUD - count
      };
    }
    return { key: "seed", label: "", tag: "", moment: "", left: CAP - count };
  }

  /* 撕完 / 烧完那一下的提示，按「放下前后」的次数说一句人话 */
  function momentLine(before, after) {
    before = Math.max(0, parseInt(before, 10) || 0);
    after = Math.max(0, parseInt(after, 10) || 0);
    if (after === CAP) { return "放下了。种子冒芽了。"; }
    if (after === BUD) { return "放下了。结了一个花苞。"; }
    if (after === BLOOM) { return "放下了。开花了，记得给它起个名字。"; }
    if (after > BLOOM) { return "放下了。花还开着。"; }
    if (after > BUD) { return "放下了。花苞又鼓了一点。"; }
    if (after > CAP) { return "放下了。它又长高了一点。"; }
    return "放下了。这是第 " + after + " 次。";
  }

  /* ---------- 像素罐子（一只 SVG 画完，48×82 基准） ---------- */
  var C = {
    edge: "#5c4a72",
    glass: "#fff9f2",
    glassTint: "#fbebf2",
    glassShade: "#efd7e3",
    tear: "#f4a9c5", tearHi: "#ffd6e6", tearDk: "#e08db2",
    ash: "#a99bb9", ashHi: "#c9bdd6", ashDk: "#877692",
    leaf: "#93c78f", leafMid: "#6fa370", leafDk: "#4f7f5e",
    petal: "#f7b4cc", petalHi: "#ffd9e7", petalDk: "#e58fb2",
    pollen: "#ffd15c", pollenHi: "#ffe9a8", pollenDk: "#e0a23e",
    cork: "#dcae7b", corkHi: "#f1cfa1", corkDk: "#b9885b",
    seed: "#c98a6a", seedHi: "#e8b592", seedDk: "#8f5e49"
  };

  var BODY_PATH = "M15 38 H33 V41 H30 V45 H34 V47 H39 V49 H42 V75 L39 78 H9 L6 75 V49 H9 V47 H14 V45 H18 V41 H15 Z";

  function R(x, y, w, h, fill, extra) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill + '"' + (extra || "") + "/>";
  }

  function strip(kind, idx, y, isNew) {
    var base = kind === "ash" ? C.ash : C.tear;
    var s = R(10, y.toFixed(2), 28, 3.6, base);
    if (kind === "ash") {
      s += R(11 + ((idx * 7) % 12), (y + 0.9).toFixed(2), 3.5, 1.4, C.ashHi);
      s += R(29 - ((idx * 5) % 8), (y + 2.1).toFixed(2), 2.5, 1, C.ashDk);
    } else {
      s += R(11 + ((idx * 5) % 11), (y + 0.8).toFixed(2), 4, 1.2, C.tearHi);
      s += R(31 - ((idx * 3) % 7), (y + 2.1).toFixed(2), 3, 1, C.tearDk);
    }
    return '<g class="lg-layer' + (isNew ? " lg-layer-new" : "") + '">' + s + "</g>";
  }

  function leaf(side, ax, ay, k) {
    var dir = side === "l" ? -1 : 1;
    function px(dx) { return (ax + dir * dx * k).toFixed(2); }
    function py(dy) { return (ay + dy * k).toFixed(2); }
    var pts = [
      px(0) + " " + py(0.6),
      px(1.8) + " " + py(-1.5),
      px(5.6) + " " + py(-2.4),
      px(7.4) + " " + py(-0.8),
      px(4.8) + " " + py(1.7),
      px(1.4) + " " + py(2.0)
    ].join(" ");
    var vx = dir > 0 ? ax + 1.4 * k : ax - 4.4 * k;
    return '<polygon points="' + pts + '" fill="' + C.leaf + '"/>' +
      '<rect x="' + vx.toFixed(2) + '" y="' + py(-0.2) + '" width="' + (3.0 * k).toFixed(2) + '" height="0.9" fill="' + C.leafMid + '"/>';
  }

  /* 花苞小图：9×10 像素，按缩放长大小 */
  var BUD_ROWS = [
    "..ppppp..",
    ".ppppppp.",
    ".pplllpp.",
    "ppplllppp",
    "pppllpppp",
    "ppppppppp",
    ".ppppppp.",
    ".ddddddd.",
    "..ggggg..",
    "...ggg..."
  ];
  var BUD_MAP = { p: C.petal, l: C.petalHi, d: C.petalDk, g: C.leafMid };

  function spriteSVG(rows, map, x0, y0, k, cls) {
    var out = '<g' + (cls ? ' class="' + cls + '"' : "") +
      ' transform="translate(' + x0.toFixed(2) + "," + y0.toFixed(2) + ") scale(" + k.toFixed(3) + ')" shape-rendering="crispEdges">';
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r], c = 0;
      while (c < row.length) {
        var ch = row.charAt(c);
        if (ch === ".") { c++; continue; }
        var s = c;
        while (c < row.length && row.charAt(c) === ch) { c++; }
        var col = map[ch];
        if (col) { out += R(s, r, c - s, 1, col); }
      }
    }
    return out + "</g>";
  }

  /* 盛开的花：20×20 像素，五瓣 + 花心，生成一次缓存 */
  var BLOOM_SPRITE = (function () {
    var N = 20, c0 = 9.5;
    var petals = [];
    for (var i = 0; i < 5; i++) {
      var a = (-90 + i * 72) * Math.PI / 180;
      petals.push([c0 + Math.cos(a) * 5.4, c0 + Math.sin(a) * 5.4]);
    }
    var out = "";
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        var dx = x - c0, dy = y - c0;
        var dc = Math.hypot(dx, dy);
        var col = null;
        if (dc <= 2.7) {
          col = (dx + dy < -0.9) ? C.pollenHi : ((dx + dy > 1.1) ? C.pollenDk : C.pollen);
        } else {
          var best = 99;
          for (var p = 0; p < petals.length; p++) {
            var d = Math.hypot(x - petals[p][0], y - petals[p][1]);
            if (d < best) { best = d; }
          }
          if (best <= 4.15) {
            if (best <= 1.55) { col = C.petalHi; }
            else if (best >= 3.35) { col = C.petalDk; }
            else { col = C.petal; }
          }
        }
        if (col) { out += R(x, y, 1, 1, col); }
      }
    }
    return out;
  })();

  function corkSVG() {
    var g = '<g class="lg-cork">';
    g += R(14, 30, 20, 8, C.edge);
    g += R(15.5, 31.5, 17, 5, C.cork);
    g += R(17.5, 32.2, 5, 1.4, C.corkHi);
    g += R(28, 34.3, 4.5, 1.4, C.corkDk);
    return g + "</g>";
  }

  function plantSVG(count) {
    if (count < CAP) { return ""; }
    var baseY = 52.5;
    var h = count < BUD ? (6 + (count - CAP) * 1.55) : 20;
    var top = 39 - h;
    var out = "";
    /* 茎：左边亮、右边暗，两列像素 */
    out += R(23, top.toFixed(2), 1, (baseY - top).toFixed(2), C.leaf);
    out += R(24, top.toFixed(2), 1, (baseY - top).toFixed(2), C.leafMid);

    if (count < BUD) {
      var k = 0.62 + (count - CAP) * 0.055;      /* 越长越大一点 */
      out += leaf("l", 23, top + 2.2, k);
      out += leaf("r", 25, top + 2.2, k);
      if (count >= 8) {
        out += leaf("l", 23, top + 8.5, 0.72);
        out += leaf("r", 25, top + 10.5, 0.72);
      }
    } else {
      out += leaf("l", 23, top + 8.5, 0.86);
      out += leaf("r", 25, top + 12.5, 0.86);
      if (count < BLOOM) {
        var kb = 0.95 + (count - BUD) * 0.045;    /* 12→19 花苞慢慢鼓起来 */
        out += spriteSVG(BUD_ROWS, BUD_MAP, 24 - 4.5 * kb, top - 7.5 * kb, kb, "lg-bud");
        out += R(14, 18, 2, 2, C.petalHi, ' opacity=".55"');
        out += R(32, 21, 1.5, 1.5, C.petalHi, ' opacity=".45"');
      } else {
        out += '<g class="lg-bloom" transform="translate(14,6)">' + BLOOM_SPRITE + "</g>";
        out += '<g class="lg-spark">' + R(36, 7, 1.6, 1.6, "#ffffff") + R(34.8, 9.2, 1.4, 1.4, C.petalHi) + "</g>";
      }
    }
    return out;
  }

  function jarBox(count, stage) {
    /* 空罐 / 冒芽时裁掉上方多余的空白，罐子本身就显大；长高、开花时画布跟着往上长 */
    var top = 28;
    if (stage.key === "grow") {
      var h = 6 + (count - CAP) * 1.55;
      top = Math.max(18, Math.floor((39 - h) - 5));
    } else if (stage.key === "bud" || stage.key === "bloom") {
      top = 4;
    }
    return { top: top, h: 82 - top };
  }

  function jarSVG(state) {
    var count = state.count || 0;
    var stage = stageOf(count);
    var box = jarBox(count, stage);
    var out = '<svg class="lg-svg" viewBox="0 ' + box.top + ' 48 ' + box.h + '" width="48" height="' + box.h + '" shape-rendering="crispEdges" aria-hidden="true" focusable="false">';
    out += R(10, 78, 28, 2, "rgba(59,45,92,.16)");
    /* 玻璃瓶身 */
    out += '<path d="' + BODY_PATH + '" fill="' + C.glass + '"/>';
    out += R(7.5, 50.2, 33, 24.6, C.glassTint);
    out += R(7.5, 72.4, 33, 2.4, C.glassShade, ' opacity=".65"');

    if (count === 0) {
      /* 空罐里躺着一颗小种子 */
      out += R(22, 70, 4, 3, C.seed);
      out += R(23, 70, 2, 1, C.seedHi);
      out += R(25, 72, 1, 1, C.seedDk);
    } else {
      var layers = state.layers.length ? state.layers : ["tear"];
      for (var i = 0; i < layers.length; i++) {
        var y = 73.5 - (i + 1) * 3.6 - i * 0.7;
        out += strip(layers[i], i, y, i === layers.length - 1);
      }
    }

    out += plantSVG(count);

    /* 瓶身轮廓线 + 高光叠在最上面 */
    out += '<path d="' + BODY_PATH + '" fill="none" stroke="' + C.edge + '" stroke-width="2" stroke-linejoin="miter"/>';
    out += R(9.5, 54, 2.5, 12, "#ffffff", ' opacity=".85"');
    out += R(9.5, 51.5, 2.5, 1.4, "#ffffff", ' opacity=".85"');
    out += R(33, 71, 1.8, 1.8, C.glassShade, ' opacity=".8"');

    /* 还没冒芽时盖着软木塞；冒芽后木塞就收起来了，不挡着花 */
    if (count < CAP) { out += corkSVG(); }
    out += "</svg>";
    return '<span class="lg-jar lg-stage-' + stage.key + '" aria-hidden="true">' + out + "</span>";
  }

  function jarHTML(state) {
    return jarSVG(norm(state));
  }

  /* ---------- 撕纸界面下方的入口 ---------- */
  var entry = null;
  var gEntry = null;
  var layoutRaf = 0, layoutRO = null;

  function entryLabel(state) {
    var stage = stageOf(state.count);
    if (state.count === 0) { return "情绪种子，还没放下过"; }
    if (stage.key === "seed") { return "情绪种子，已经放下 " + state.count + " 次"; }
    if (stage.key === "bloom") { return "情绪种子，开花了，已经放下 " + state.count + " 次，点开可以给它起名字"; }
    return "情绪种子，" + stage.label + "，已经放下 " + state.count + " 次";
  }

  function layoutEntry() {
    layoutRaf = 0;
    if (!entry || !entry.isConnected) { return; }
    var parent = entry.parentNode;
    if (!parent) { return; }
    if (parent.querySelector(".tear-letgo")) { entry.classList.remove("is-clear"); return; }
    var top = entry.getBoundingClientRect().top;
    var bottom = -Infinity;
    var kids = parent.children;
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el === entry || el.classList.contains("letgo-garden-entry") || el.classList.contains("tear-letgo") || el.hidden) { continue; }
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) { continue; }
      if (r.bottom > bottom) { bottom = r.bottom; }
    }
    if (bottom === -Infinity) { return; }
    /* 纸写长了或按钮展开后如果会压到罐子，就让罐子暂时让位 */
    entry.classList.toggle("is-clear", bottom + 2 > top);
  }

  function scheduleLayout() {
    if (layoutRaf) { return; }
    if (typeof window.requestAnimationFrame === "function") {
      layoutRaf = window.requestAnimationFrame(layoutEntry);
    } else {
      layoutEntry();
    }
  }

  function paintGardenEntry() {
    if (!gEntry) { return; }
    var n = garden().length;
    gEntry.innerHTML =
      '<span class="lg-garden-tab-icon">' + miniFlowerSVG() + "</span>" +
      "<span>花房</span>" +
      '<span class="lg-garden-num">' + n + "</span>";
    gEntry.setAttribute("aria-label", n ? "打开花房，已经收了 " + n + " 朵花" : "打开花房，花房还是空的");
    gEntry.setAttribute("title", n ? "花房 · " + n + " 朵" : "花房 · 还没收花");
  }

  function refresh() {
    if (!entry) { return; }
    var state = get();
    var stage = stageOf(state.count);
    var tag = stage.key === "seed" ? "情绪种子" : "情绪种子 · " + stage.tag;
    entry.innerHTML = jarHTML(state) + '<span class="lg-entry-tag">' + tag + "</span>";
    entry.setAttribute("aria-label", entryLabel(state) + "，点开看看");
    entry.setAttribute("title", entryLabel(state));
    paintGardenEntry();
    if (gMask && !gMask.hidden) { paintGardenDialog(); }
    scheduleLayout();
  }

  /* tear.js 每次打开撕纸界面都会重建 overlay，所以入口跟着 overlay 一起建。
     返回入口按钮，方便调用方／测试拿。 */
  function attach(parent) {
    if (!parent) { return null; }
    if (parent.querySelector(".letgo-entry")) { return parent.querySelector(".letgo-entry"); }
    var btn = document.createElement("button");
    btn.className = "letgo-entry";
    btn.id = "letgo-entry";
    btn.type = "button";
    btn.addEventListener("click", openDialog);
    parent.appendChild(btn);
    entry = btn;
    /* 花房常驻入口：和罐子并排，0 次也能点开看 */
    if (!parent.querySelector(".letgo-garden-entry")) {
      var gb = document.createElement("button");
      gb.className = "letgo-garden-entry";
      gb.id = "letgo-garden-entry";
      gb.type = "button";
      gb.addEventListener("click", openGardenDialog);
      parent.appendChild(gb);
      gEntry = gb;
    }
    refresh();
    if (layoutRO) { layoutRO.disconnect(); layoutRO = null; }
    if (typeof window.ResizeObserver === "function") {
      layoutRO = new window.ResizeObserver(scheduleLayout);
      layoutRO.observe(parent);
      for (var i = 0; i < parent.children.length; i++) {
        if (parent.children[i] !== entry && parent.children[i] !== gEntry) { layoutRO.observe(parent.children[i]); }
      }
    }
    scheduleLayout();
    return btn;
  }

  /* ---------- 点开的小卡片 ---------- */
  var mask = null, card = null, bigEl = null, countEl = null, noteEl = null, emptyBtn = null, closeBtn = null;
  var formEl = null, nameInput = null, nameBtn = null, errEl = null;
  var gardenWrap = null, gardenTitle = null, gardenList = null;
  var emptyTimer = null, emptyArmed = false, lastFocus = null, savedOverflow = "";
  /* 花房弹窗（常驻入口点开）：和罐子卡片分开，0 朵时也能打开看 */
  var gMask = null, gClose = null, gSub = null, gList = null, gEmpty = null;
  var gLastFocus = null, gSavedOverflow = "";

  var MINI_FLOWER = (function () {
    var rows = [
      "..p.p..",
      ".ppppp.",
      ".plplp.",
      "ppp.Ppp",
      ".pPpPp.",
      ".ppppp.",
      "..p.p.."
    ];
    return rows;
  })();
  var MINI_MAP = { p: C.petal, l: C.petalHi, P: C.petalDk };

  function miniFlowerSVG() {
    return '<svg class="lg-mini" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true" focusable="false">' +
      spriteInner(MINI_FLOWER, MINI_MAP) + "</svg>";
  }
  function spriteInner(rows, map) {
    var out = "";
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r], c = 0;
      while (c < row.length) {
        var ch = row.charAt(c);
        if (ch === ".") { c++; continue; }
        var s = c;
        while (c < row.length && row.charAt(c) === ch) { c++; }
        if (map[ch]) { out += R(s, r, c - s, 1, map[ch]); }
      }
    }
    return out;
  }

  function buildDialog() {
    mask = document.createElement("div");
    mask.className = "lg-mask";
    mask.hidden = true;
    mask.innerHTML =
      '<div class="lg-card" role="dialog" aria-modal="true" aria-labelledby="lg-title" aria-describedby="lg-note">' +
        '<button class="lg-close" type="button" aria-label="关闭">×</button>' +
        '<h2 class="lg-title" id="lg-title">情绪种子</h2>' +
        '<div class="lg-big" id="lg-big"></div>' +
        '<p class="lg-count" id="lg-count"></p>' +
        '<p class="lg-note" id="lg-note"></p>' +
        '<form class="lg-name-form" id="lg-name-form" hidden novalidate>' +
          '<input class="lg-name-input" id="lg-name-input" type="text" maxlength="' + NAME_MAX + '" placeholder="给这朵花起个名字" aria-label="给这朵花起个名字" autocomplete="off">' +
          '<button class="lg-name-btn" id="lg-name-btn" type="submit">收进花房</button>' +
        '</form>' +
        '<p class="lg-name-err" id="lg-name-err" role="alert" hidden></p>' +
        '<div class="lg-garden" id="lg-garden" hidden>' +
          '<h3 class="lg-garden-title" id="lg-garden-title">花房</h3>' +
          '<ul class="lg-garden-list" id="lg-garden-list"></ul>' +
        '</div>' +
        '<p class="lg-tip">只记次数，不存正文。</p>' +
        '<button class="lg-empty-btn" type="button" id="lg-empty-btn">把罐子倒空</button>' +
      "</div>";
    document.body.appendChild(mask);
    card = mask.querySelector(".lg-card");
    bigEl = mask.querySelector("#lg-big");
    countEl = mask.querySelector("#lg-count");
    noteEl = mask.querySelector("#lg-note");
    emptyBtn = mask.querySelector("#lg-empty-btn");
    closeBtn = mask.querySelector(".lg-close");
    formEl = mask.querySelector("#lg-name-form");
    nameInput = mask.querySelector("#lg-name-input");
    nameBtn = mask.querySelector("#lg-name-btn");
    errEl = mask.querySelector("#lg-name-err");
    gardenWrap = mask.querySelector("#lg-garden");
    gardenTitle = mask.querySelector("#lg-garden-title");
    gardenList = mask.querySelector("#lg-garden-list");

    closeBtn.addEventListener("click", closeDialog);
    mask.addEventListener("click", function (e) { if (e.target === mask) { closeDialog(); } });
    document.addEventListener("keydown", function (e) {
      if (mask.hidden) { return; }
      if (e.key === "Escape") { e.preventDefault(); closeDialog(); return; }
      if (e.key === "Tab") {
        var list = [closeBtn, formEl.hidden ? null : nameInput, formEl.hidden ? null : nameBtn, emptyBtn.hidden ? null : emptyBtn].filter(Boolean);
        var at = list.indexOf(document.activeElement);
        e.preventDefault();
        if (e.shiftKey) { list[(at <= 0 ? list.length : at) - 1].focus(); }
        else { list[(at + 1) % list.length].focus(); }
      }
    });
    formEl.addEventListener("submit", function (e) {
      e.preventDefault();
      var raw = String(nameInput.value || "").replace(/\s+/g, " ").trim();
      if (!raw) {
        errEl.textContent = "还没有名字。想一个短短的，或者先留着也行。";
        errEl.hidden = false;
        nameInput.focus();
        return;
      }
      var res = nameBloom(raw);
      if (!res) {
        errEl.textContent = "花还没开，暂时不能收进花房。";
        errEl.hidden = false;
        return;
      }
      paintDialog();
      noteEl.textContent = "「" + res.name + "」已经收进花房，罐子里又种下了一颗新种子。";
      closeBtn.focus();
    });
    nameInput.addEventListener("input", function () {
      if (!errEl.hidden) { errEl.hidden = true; }
    });
    emptyBtn.addEventListener("click", function () {
      if (!emptyArmed) {
        emptyArmed = true;
        emptyBtn.classList.add("is-confirm");
        emptyBtn.textContent = "再点一次，倒空";
        if (emptyTimer) { clearTimeout(emptyTimer); }
        emptyTimer = setTimeout(function () {
          emptyArmed = false;
          emptyBtn.classList.remove("is-confirm");
          emptyBtn.textContent = "把罐子倒空";
        }, 3000);
        return;
      }
      emptyArmed = false;
      if (emptyTimer) { clearTimeout(emptyTimer); emptyTimer = null; }
      emptyBtn.classList.remove("is-confirm");
      emptyBtn.textContent = "把罐子倒空";
      clear();
      paintDialog();
    });
  }

  function buildGardenItem(f) {
    var li = document.createElement("li");
    li.className = "lg-garden-item";
    var mark = document.createElement("span");
    mark.className = "lg-garden-mark";
    mark.innerHTML = miniFlowerSVG();
    var nm = document.createElement("span");
    nm.className = "lg-garden-name";
    nm.textContent = f.name;
    var at = document.createElement("span");
    at.className = "lg-garden-at";
    at.textContent = f.at;
    li.appendChild(mark);
    li.appendChild(nm);
    li.appendChild(at);
    return li;
  }

  function renderGarden() {
    var flowers = garden();
    gardenList.textContent = "";
    if (!flowers.length) {
      gardenWrap.hidden = true;
      return;
    }
    gardenWrap.hidden = false;
    gardenTitle.textContent = "花房 · " + flowers.length + " 朵";
    for (var i = flowers.length - 1; i >= 0; i--) {
      gardenList.appendChild(buildGardenItem(flowers[i]));
    }
  }

  function paintDialog() {
    var state = get();
    var stage = stageOf(state.count);
    bigEl.innerHTML = jarHTML(state);
    if (state.count === 0) {
      countEl.textContent = "还没有放下过";
      noteEl.textContent = "罐子里只有一颗种子。有些话不用寄给未来，说完放下就好。";
    } else {
      countEl.textContent = "已经放下 " + state.count + " 次";
      if (stage.key === "seed") {
        noteEl.textContent = "纸屑盖住了种子。再放下 " + stage.left + " 次，也许就会冒出点什么。";
      } else if (stage.key === "grow") {
        if (state.count === CAP) {
          noteEl.textContent = "种子冒芽了。接下来每放下一次，它就长高一点点。";
        } else {
          noteEl.textContent = "它又长高了一点。再放下 " + stage.left + " 次，会结一个花苞。";
        }
      } else if (stage.key === "bud") {
        noteEl.textContent = "花苞鼓起来了。再放下 " + stage.left + " 次，就开花。";
      } else {
        noteEl.textContent = "开花了。给它起个名字，收进花房吧。";
      }
    }
    var bloomed = stage.key === "bloom";
    formEl.hidden = !bloomed;
    if (!bloomed) {
      nameInput.value = "";
      errEl.hidden = true;
    }
    emptyBtn.hidden = state.count === 0;
    renderGarden();
  }

  function openDialog() {
    if (!mask) { buildDialog(); }
    lastFocus = document.activeElement;
    emptyArmed = false;
    if (emptyTimer) { clearTimeout(emptyTimer); emptyTimer = null; }
    emptyBtn.classList.remove("is-confirm");
    emptyBtn.textContent = "把罐子倒空";
    if (nameInput) { nameInput.value = ""; errEl.hidden = true; }
    paintDialog();
    mask.hidden = false;
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.focus();
  }

  function closeDialog() {
    if (!mask || mask.hidden) { return; }
    mask.hidden = true;
    document.body.style.overflow = savedOverflow;
    if (lastFocus && typeof lastFocus.focus === "function") { lastFocus.focus(); }
  }

  /* ---------- 花房（常驻入口点开） ---------- */
  function buildGardenDialog() {
    gMask = document.createElement("div");
    gMask.className = "lg-mask lg-garden-mask";
    gMask.hidden = true;
    gMask.innerHTML =
      '<div class="lg-card lg-garden-card" role="dialog" aria-modal="true" aria-labelledby="lg-garden-head" aria-describedby="lg-garden-sub">' +
        '<button class="lg-close" type="button" aria-label="关闭花房">×</button>' +
        '<h2 class="lg-title" id="lg-garden-head">花房</h2>' +
        '<p class="lg-garden-sub" id="lg-garden-sub"></p>' +
        '<div class="lg-garden-shelf">' +
          '<ul class="lg-garden-list lg-garden-list-full" id="lg-garden-full"></ul>' +
          '<div class="lg-garden-empty" id="lg-garden-empty" hidden>' +
            '<span class="lg-garden-empty-icon">' + miniFlowerSVG() + '</span>' +
            '<p class="lg-garden-empty-text">花房还是空的。<br>攒到 ' + BLOOM + ' 次，开一朵花，起个名字，就能收进来。</p>' +
          '</div>' +
        '</div>' +
        '<p class="lg-tip">只记花名和日期，不存正文。</p>' +
      '</div>';
    document.body.appendChild(gMask);
    gClose = gMask.querySelector(".lg-close");
    gSub = gMask.querySelector("#lg-garden-sub");
    gList = gMask.querySelector("#lg-garden-full");
    gEmpty = gMask.querySelector("#lg-garden-empty");

    gClose.addEventListener("click", closeGardenDialog);
    gMask.addEventListener("click", function (e) { if (e.target === gMask) { closeGardenDialog(); } });
    document.addEventListener("keydown", function (e) {
      if (gMask.hidden) { return; }
      if (e.key === "Escape") { e.preventDefault(); closeGardenDialog(); return; }
      if (e.key === "Tab") { e.preventDefault(); gClose.focus(); }
    });
  }

  function paintGardenDialog() {
    if (!gMask) { return; }
    var flowers = garden();
    gList.textContent = "";
    if (!flowers.length) {
      gSub.textContent = "还没有收进来的花。";
      gList.hidden = true;
      gEmpty.hidden = false;
      return;
    }
    gSub.textContent = "已经收进来 " + flowers.length + " 朵花。";
    gEmpty.hidden = true;
    gList.hidden = false;
    for (var i = flowers.length - 1; i >= 0; i--) {
      gList.appendChild(buildGardenItem(flowers[i]));
    }
  }

  function openGardenDialog() {
    if (!gMask) { buildGardenDialog(); }
    gLastFocus = (gEntry && gEntry.isConnected) ? gEntry : document.activeElement;
    paintGardenDialog();
    gMask.hidden = false;
    gSavedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    gClose.focus();
  }

  function closeGardenDialog() {
    if (!gMask || gMask.hidden) { return; }
    gMask.hidden = true;
    document.body.style.overflow = gSavedOverflow;
    if (gLastFocus && typeof gLastFocus.focus === "function") { gLastFocus.focus(); }
  }

  /* ---------- 初始化 ---------- */
  function init() {
    window.addEventListener("storage", function (e) {
      if (e.key === KEY || e.key === GARDEN_KEY) { refresh(); if (mask && !mask.hidden) { paintDialog(); } }
    });
    /* 从撕纸页关掉后刷新一次（入口在 tear overlay 里，下一次打开会重新 attach） */
    window.addEventListener("pageshow", refresh);
    window.addEventListener("resize", scheduleLayout);
  }

  window.LetGo = {
    get: get,
    record: record,
    clear: clear,
    jarHTML: jarHTML,
    jarSVG: jarSVG,
    attach: attach,
    refresh: refresh,
    stageOf: stageOf,
    momentLine: momentLine,
    garden: garden,
    nameBloom: nameBloom,
    openGarden: openGardenDialog,
    CAP: CAP,
    BUD: BUD,
    BLOOM: BLOOM,
    NAME_MAX: NAME_MAX
  };

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", init); }
  else { init(); }
})();
