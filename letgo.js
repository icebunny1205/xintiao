/* 信条 · 情绪种子（letgo）
   撕掉 / 烧掉之后，纸屑或纸灰落进一只小罐，按次数慢慢长：
   1 次攒纸屑 → 2 次冒芽 → 3 次结花苞 → 4 次花苞鼓起来 → 5 次开花。
   开花后可以起个名字，收进「花房」；罐子清空，重新从一颗种子开始。
   只存次数、层序、情绪类别与花名（xintiao_letgo / xintiao_letgo_garden），不存正文、字数、收信人。
   撕/烧的瞬间读一次草稿文字判断情绪，只把情绪类别记进那一层，原文当场丢弃、不落盘。
   入口不再挂在门厅，由 tear.js 在撕纸界面打开时调用 LetGo.attach(overlay) 挂在界面下方。
   对外：window.LetGo { get, record, clear, jarHTML, attach, refresh, stageOf, momentLine, garden, nameBloom, judgeEmotion, CAP, BUD, BLOOM } */
(function () {
  "use strict";

  var KEY = "xintiao_letgo";
  var GARDEN_KEY = "xintiao_letgo_garden";
  var CAP = 2;     /* 2 次：冒芽 */
  var BUD = 3;     /* 3 次：结花苞 */
  var BLOOM = 5;   /* 5 次：开花 */
  var MAX_LAYERS = 5;   /* 罐里最多显示的纸屑层数 */
  var NAME_MAX = 12;

  /* ---------- 情绪 → 花型 / 花色 ---------- */
  /* 判断入口集中在 judgeEmotion(text)：目前是关键词模拟，将来接真模型只需替换这一个函数，
     返回同样的 key 即可，花型/花色/花房逻辑都不用动。 */
  var EMOTIONS = [
    { key: "joy", name: "欢喜", base: "#f4cf5e", keywords: ["开心", "高兴", "快乐", "哈哈", "太好了", "喜欢", "幸福", "笑", "终于", "阳光"], reason: "语气轻快，出现「终于」「阳光」等正向表达" },
    { key: "longing", name: "想念", base: "#b79ce0", keywords: ["想你", "想念", "思念", "怀念", "牵挂", "想起", "那年", "如果"], reason: "回忆与牵挂类意象，指向「想念」" },
    { key: "calm", name: "平静", base: "#8fd0b8", keywords: ["平静", "安静", "还好", "没事", "淡淡", "慢慢", "雨", "什么也没"], reason: "低强度、节奏舒缓，没有明显情绪起伏" },
    { key: "relief", name: "释然", base: "#f3b4cc", keywords: ["算了", "放下", "释然", "过去", "没关系", "也好", "不追问"], reason: "「算了」「也好」等表达，指向放下与释然" },
    { key: "sad", name: "难过", base: "#7fa3d4", keywords: ["难过", "伤心", "哭", "累", "委屈", "失落", "没敢", "一整晚"], reason: "出现「哭」「没敢」等低落表达" },
    { key: "tender", name: "温柔", base: "#f0a58f", keywords: ["温柔", "珍惜", "谢谢", "记得", "多穿", "别逞强", "一直", "陪"], reason: "关怀与祈愿类语句，语气温柔" },
    { key: "hope", name: "期待", base: "#ef9a55", keywords: ["期待", "希望", "明天", "未来", "等", "再等", "去看", "总有一天"], reason: "「再等」「明天」等未来指向，判断为期待" },
    { key: "lonely", name: "孤独", base: "#9a92b4", keywords: ["孤独", "孤单", "一个人", "没人", "寂寞", "只有自己", "影子"], reason: "「一个人」「只有自己」等孤立表达" }
  ];
  var EMO_BY_KEY = {};
  for (var ei = 0; ei < EMOTIONS.length; ei++) { EMO_BY_KEY[EMOTIONS[ei].key] = EMOTIONS[ei]; }

  /* 唯一的判断入口：文字 → 情绪 key。接真模型时替换这里，保持返回 key 即可。 */
  function judgeEmotion(text) {
    text = String(text == null ? "" : text);
    var best = null, bestScore = 0;
    for (var i = 0; i < EMOTIONS.length; i++) {
      var score = 0;
      for (var j = 0; j < EMOTIONS[i].keywords.length; j++) {
        if (text.indexOf(EMOTIONS[i].keywords[j]) >= 0) { score++; }
      }
      if (score > bestScore) { bestScore = score; best = EMOTIONS[i]; }
    }
    return best ? best.key : "calm";   /* 读不出时默认平静，不硬猜 */
  }

  /* 往白/黑混合，而不是各通道加同一个数——后者会让暖色（如橙）偏成绿色 */
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var t = Math.min(1, Math.abs(amt) / 100);
    var target = amt >= 0 ? 255 : 0;
    r = Math.round(r + (target - r) * t);
    g = Math.round(g + (target - g) * t);
    b = Math.round(b + (target - b) * t);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function palOf(base) {
    return { petal: base, petalHi: shade(base, 46), petalDk: shade(base, -48) };
  }

  /* 花名来自 localStorage，拼进 innerHTML 前必须转义，尖括号不能当标签解析 */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  /* AI 试玩用的置信度：命中关键词越多越高，读不出给个保守值 */
  function emoConfidence(text, key) {
    var e = EMO_BY_KEY[key];
    if (!e) { return 64; }
    var hits = 0;
    for (var i = 0; i < e.keywords.length; i++) {
      if (String(text).indexOf(e.keywords[i]) >= 0) { hits++; }
    }
    return hits ? Math.min(96, 72 + hits * 8) : 64;
  }

  function pad(n) { return ("0" + n).slice(-2); }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function norm(raw) {
    raw = raw && typeof raw === "object" ? raw : {};
    var count = Math.max(0, parseInt(raw.count, 10) || 0);
    var layers = [], emotions = [];
    if (Array.isArray(raw.layers)) {
      for (var i = 0; i < raw.layers.length; i++) {
        var L = raw.layers[i];
        if (L === "tear" || L === "ash") { layers.push(L); emotions.push(""); }
      }
    }
    /* 新数据：与 layers 平行的情绪序列（只存 key，不存正文） */
    if (Array.isArray(raw.emotions)) {
      var em = [];
      for (var m = 0; m < raw.emotions.length; m++) {
        em.push(EMO_BY_KEY[raw.emotions[m]] ? raw.emotions[m] : "");
      }
      emotions = em.slice(-MAX_LAYERS);
    }
    layers = layers.slice(-MAX_LAYERS);
    emotions = emotions.slice(-MAX_LAYERS);
    /* 只有次数没有层序的旧/手写数据：按纸屑补齐 */
    if (!layers.length && count > 0) {
      var fill = Math.min(count, MAX_LAYERS);
      for (var j = 0; j < fill; j++) { layers.push("tear"); emotions.push(""); }
    }
    /* 情绪累计：整罐次数的统计，不受"罐里只显示 5 层"限制，决定开花花型 */
    var tally = {};
    if (raw.tally && typeof raw.tally === "object") {
      for (var tk in raw.tally) {
        if (EMO_BY_KEY[tk]) { tally[tk] = Math.max(0, parseInt(raw.tally[tk], 10) || 0); }
      }
    }
    return {
      count: count,
      tear: Math.max(0, parseInt(raw.tear, 10) || 0),
      ash: Math.max(0, parseInt(raw.ash, 10) || 0),
      layers: layers,
      emotions: emotions,
      tally: tally,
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

  function record(kind, text) {
    var state = get();
    kind = kind === "ash" ? "ash" : "tear";
    var emo = judgeEmotion(text);   /* 读一次就丢弃原文，只留 key */
    state.count += 1;
    state[kind] += 1;
    state.layers.push(kind);
    state.emotions.push(emo);
    state.tally[emo] = (state.tally[emo] || 0) + 1;   /* 全量累计，决定开花花型 */
    if (state.layers.length > MAX_LAYERS) { state.layers = state.layers.slice(-MAX_LAYERS); }
    if (state.emotions.length > MAX_LAYERS) { state.emotions = state.emotions.slice(-MAX_LAYERS); }
    state.lastAt = today();
    write(state);
    refresh();
    return state;
  }

  /* 这一罐里出现最多的情绪，决定开花时的花型花色 */
  function dominantEmotion(state) {
    var score = (state && state.tally) || {}, best = "", bestN = 0;
    for (var k in score) {
      if (score[k] > bestN) { bestN = score[k]; best = k; }
    }
    /* 旧数据没有 tally：退回最近几层的情绪 */
    if (!best && state && state.emotions) {
      for (var i = 0; i < state.emotions.length; i++) {
        var e = state.emotions[i];
        if (!e) { continue; }
        var n = 0;
        for (var j = 0; j < state.emotions.length; j++) { if (state.emotions[j] === e) { n++; } }
        if (n > bestN) { bestN = n; best = e; }
      }
    }
    return best;   /* 全空则返回 ""，由调用方回退到默认花色 */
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
          out.push({
            name: f.name,
            at: typeof f.at === "string" ? f.at : "",
            emotion: EMO_BY_KEY[f.emotion] ? f.emotion : ""   /* 旧花没有情绪，回退默认花色 */
          });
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
    var emo = dominantEmotion(state);
    list.push({ name: name, at: today(), emotion: emo });
    saveGarden(list);
    /* 这朵花收进花房，罐子空出来，重新种下一颗种子 */
    write({ count: 0, tear: 0, ash: 0, layers: [], emotions: [], tally: {}, lastAt: "" });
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

  function strip(kind, emoKey, idx, y, isNew) {
    /* 有情绪用情绪色，旧数据/读不出回退原来的撕纸粉、纸灰紫 */
    var e = EMO_BY_KEY[emoKey];
    var base = e ? e.base : (kind === "ash" ? C.ash : C.tear);
    var hi = e ? shade(e.base, 40) : (kind === "ash" ? C.ashHi : C.tearHi);
    var dk = e ? shade(e.base, -42) : (kind === "ash" ? C.ashDk : C.tearDk);
    var s = R(10, y.toFixed(2), 28, 3.6, base);
    if (kind === "ash") {
      s += R(11 + ((idx * 7) % 12), (y + 0.9).toFixed(2), 3.5, 1.4, hi);
      s += R(29 - ((idx * 5) % 8), (y + 2.1).toFixed(2), 2.5, 1, dk);
    } else {
      s += R(11 + ((idx * 5) % 11), (y + 0.8).toFixed(2), 4, 1.2, hi);
      s += R(31 - ((idx * 3) % 7), (y + 2.1).toFixed(2), 3, 1, dk);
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

  /* ---------- 八种情绪花型（20×20 像素，形状与颜色都不同） ----------
     与「花房预览.html」一致；pal 由情绪基色生成。 */
  var FLOWER_CORE = "#ffe08a", FLOWER_CORE2 = "#e8b04a";

  function flowerRects(pal, key) {
    switch (key) {
      case "joy": return bloomJoy(pal);
      case "longing": return bloomLonging(pal);
      case "calm": return bloomCalm(pal);
      case "relief": return bloomRelief(pal);
      case "sad": return bloomSad(pal);
      case "tender": return bloomTender(pal);
      case "hope": return bloomHope(pal);
      case "lonely": return bloomLonely(pal);
      default: return bloomFive(pal);   /* 无情绪的旧花：柔和五瓣 */
    }
  }
  /* 旧花/无情绪：原来的五瓣 + 花心 */
  function bloomFive(pal) {
    var N = 20, c0 = 9.5, petals = [], out = "";
    for (var i = 0; i < 5; i++) {
      var a = (-90 + i * 72) * Math.PI / 180;
      petals.push([c0 + Math.cos(a) * 5.4, c0 + Math.sin(a) * 5.4]);
    }
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        var dx = x - c0, dy = y - c0, dc = Math.hypot(dx, dy), col = null;
        if (dc <= 2.7) { col = (dx + dy < -0.9) ? C.pollenHi : ((dx + dy > 1.1) ? C.pollenDk : C.pollen); }
        else {
          var best = 99;
          for (var p = 0; p < petals.length; p++) {
            var d = Math.hypot(x - petals[p][0], y - petals[p][1]);
            if (d < best) { best = d; }
          }
          if (best <= 4.15) { col = best <= 1.55 ? pal.petalHi : (best >= 3.35 ? pal.petalDk : pal.petal); }
        }
        if (col) { out += R(x, y, 1, 1, col); }
      }
    }
    return out;
  }
  function bloomJoy(pal) {
    var out = "", c = 9.5;
    for (var i = 0; i < 8; i++) {
      var a = (-90 + i * 45) * Math.PI / 180;
      var px = Math.round(c + Math.cos(a) * 6 - 2), py = Math.round(c + Math.sin(a) * 6 - 2);
      out += R(px, py, 4, 4, pal.petal) + R(px + 1, py + 1, 2, 2, pal.petalHi);
    }
    return out + R(8, 8, 4, 4, FLOWER_CORE2) + R(9, 9, 2, 2, FLOWER_CORE);
  }
  function bloomLonging(pal) {
    var out = "";
    out += R(10, 2, 1, 4, C.leafMid) + R(9, 5, 1, 5, C.leafMid) + R(9, 10, 1, 6, C.leafMid);
    out += R(6, 12, 4, 1, C.leaf) + R(6, 13, 3, 1, C.leaf);
    function bell(x, y) {
      out += R(x + 1, y, 2, 1, pal.petalHi) + R(x, y + 1, 4, 2, pal.petal);
      out += R(x, y + 3, 1, 1, pal.petalDk) + R(x + 2, y + 3, 1, 1, pal.petalDk) + R(x + 3, y + 3, 1, 1, pal.petalDk);
      out += R(x + 1, y + 1, 1, 1, pal.petalHi);
    }
    bell(5, 4); bell(11, 7); bell(4, 10); bell(11, 13);
    return out;
  }
  function bloomCalm(pal) {
    var out = "";
    out += R(2, 16, 5, 1, "#a9dccb") + R(12, 17, 6, 1, "#a9dccb");
    out += R(3, 12, 14, 3, pal.petalDk) + R(2, 13, 2, 2, pal.petalDk) + R(16, 13, 2, 2, pal.petalDk);
    out += R(5, 10, 10, 3, pal.petal) + R(4, 11, 2, 2, pal.petal) + R(14, 11, 2, 2, pal.petal);
    out += R(7, 8, 6, 3, pal.petalHi) + R(9, 10, 2, 2, FLOWER_CORE);
    return out;
  }
  function bloomRelief(pal) {
    var out = "", c = 9.5;
    for (var i = 0; i < 12; i++) {
      var a = (-90 + i * 30) * Math.PI / 180;
      out += R(Math.round(c + Math.cos(a) * 5), Math.round(c + Math.sin(a) * 5), 1, 1, pal.petalHi);
    }
    out += R(8, 8, 4, 4, pal.petal) + R(9, 9, 2, 2, FLOWER_CORE2);
    function seed(x, y) { out += R(x, y, 2, 2, pal.petalHi) + R(x, y - 1, 1, 1, pal.petal) + R(x + 1, y - 2, 1, 1, pal.petal); }
    seed(2, 4); seed(15, 6); seed(3, 14);
    return out;
  }
  function bloomSad(pal) {
    var out = "";
    out += R(9, 3, 2, 3, pal.petalHi);
    out += R(8, 6, 4, 3, pal.petal) + R(7, 9, 6, 4, pal.petal) + R(8, 13, 4, 2, pal.petalDk);
    out += R(6, 10, 2, 4, C.leaf) + R(12, 10, 2, 4, C.leaf) + R(9, 15, 2, 2, C.leafMid);
    return out + R(9, 7, 1, 4, pal.petalHi);
  }
  function bloomTender(pal) {
    var out = "";
    out += R(5, 6, 10, 4, pal.petalDk) + R(4, 8, 2, 2, pal.petalDk) + R(14, 8, 2, 2, pal.petalDk);
    out += R(6, 5, 2, 2, pal.petalDk) + R(12, 5, 2, 2, pal.petalDk);
    out += R(6, 7, 8, 4, pal.petal) + R(5, 9, 10, 2, pal.petal);
    out += R(7, 8, 6, 3, pal.petalHi) + R(9, 9, 2, 2, FLOWER_CORE);
    return out + R(8, 14, 4, 2, C.leaf);
  }
  function bloomHope(pal) {
    var out = "";
    out += R(4, 5, 4, 5, pal.petalHi) + R(8, 4, 4, 6, pal.petal) + R(12, 5, 4, 5, pal.petalHi);
    return out + R(6, 10, 8, 3, pal.petal) + R(8, 13, 4, 2, pal.petalDk);
  }
  function bloomLonely(pal) {
    var out = "";
    out += R(9, 4, 1, 14, C.leaf) + R(6, 8, 4, 1, C.leaf) + R(10, 12, 4, 1, C.leaf);
    function plum(x, y) {
      out += R(x - 2, y, 5, 1, pal.petal) + R(x, y - 2, 1, 5, pal.petal);
      out += R(x - 1, y - 1, 3, 3, pal.petalHi) + R(x, y, 1, 1, FLOWER_CORE);
    }
    plum(5, 7); plum(14, 11); plum(6, 15);
    return out;
  }

  function corkSVG() {
    var g = '<g class="lg-cork">';
    g += R(14, 30, 20, 8, C.edge);
    g += R(15.5, 31.5, 17, 5, C.cork);
    g += R(17.5, 32.2, 5, 1.4, C.corkHi);
    g += R(28, 34.3, 4.5, 1.4, C.corkDk);
    return g + "</g>";
  }

  function plantSVG(count, emoKey) {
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
        var kb = 0.95 + (count - BUD) * 0.045;    /* 3→4 花苞慢慢鼓起来 */
        out += spriteSVG(BUD_ROWS, BUD_MAP, 24 - 4.5 * kb, top - 7.5 * kb, kb, "lg-bud");
        out += R(14, 18, 2, 2, C.petalHi, ' opacity=".55"');
        out += R(32, 21, 1.5, 1.5, C.petalHi, ' opacity=".45"');
      } else {
        var e = EMO_BY_KEY[emoKey];
        var pal = palOf(e ? e.base : C.petal);
        var spark = e ? shade(e.base, 40) : C.petalHi;
        out += '<g class="lg-bloom" transform="translate(14,6)">' + flowerRects(pal, emoKey || "default") + "</g>";
        out += '<g class="lg-spark">' + R(36, 7, 1.6, 1.6, "#ffffff") + R(34.8, 9.2, 1.4, 1.4, spark) + "</g>";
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
      var ems = state.emotions || [];
      for (var i = 0; i < layers.length; i++) {
        var y = 73.5 - (i + 1) * 3.6 - i * 0.7;
        out += strip(layers[i], ems[i] || "", i, y, i === layers.length - 1);
      }
    }

    out += plantSVG(count, dominantEmotion(state));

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
  /* 花房里的新部件：图例、花架、AI 试玩、点花详情 */
  var gLegend = null, gRoomCount = null, gAiInput = null, gAiBtn = null, gAiOut = null;
  var dMask = null, dClose = null, dTitle = null, dArt = null, dReason = null, dQuote = null;
  var dDel = null, dIndex = -1, dDelArmed = false, dDelTimer = null;
  var dLastFocus = null, dSavedOverflow = "";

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

  function miniFlowerSVG(emoKey) {
    var e = EMO_BY_KEY[emoKey];
    if (e) {
      /* 8 种情绪花型：20×20 画布，CSS 会缩到小图标尺寸 */
      return '<svg class="lg-mini" viewBox="0 0 20 20" shape-rendering="crispEdges" aria-hidden="true" focusable="false">' +
        flowerRects(palOf(e.base), e.key) + "</svg>";
    }
    /* 旧花/无情绪：原来的 7×7 五瓣 */
    return '<svg class="lg-mini" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true" focusable="false">' +
      spriteInner(MINI_FLOWER, MINI_MAP) + "</svg>";
  }
  /* 花房花架上的「一整株」：花 + 茎叶 + 像素花盆，viewBox 40×64，和预览页一致 */
  function plantFullSVG(emoKey) {
    var e = EMO_BY_KEY[emoKey];
    var pal = palOf(e ? e.base : C.petal);
    var s = '<svg class="lg-full" viewBox="0 0 40 64" shape-rendering="crispEdges" aria-hidden="true" focusable="false">';
    s += '<g transform="translate(7,1) scale(1.3)">' + flowerRects(pal, e ? e.key : "default") + "</g>";
    s += R(19, 24, 2, 21, C.leafMid) + R(21, 24, 1, 21, C.leafDk);
    s += R(13, 30, 6, 2, C.leaf) + R(14, 28, 4, 2, C.leafMid);
    s += R(21, 35, 6, 2, C.leaf) + R(22, 33, 4, 2, C.leafMid);
    s += R(9, 44, 22, 3, "#d98b6a");
    s += R(11, 47, 18, 4, "#c4704f") + R(12, 51, 16, 4, "#b26245") + R(14, 55, 12, 4, "#a4563c");
    s += R(11, 47, 3, 8, "#e39d7d");
    s += R(8, 44, 24, 2, "#e39d7d");
    s += R(9, 59, 22, 2, "rgba(0,0,0,.25)");
    return s + "</svg>";
  }

  /* 撕/烧收尾弹出的判断框内容：这次读出的情绪 + 会开出的花。不显示正文，
     理由用的是通用描述（e.reason），不含用户原文。 */
  function readCardHTML(emoKey) {
    var e = EMO_BY_KEY[emoKey];
    var name = e ? e.name : "花";
    var reason = e ? e.reason : "读不出情绪，开成了一朵安静的花。";
    return '<div class="lg-read-top">AI 读出了这句话</div>' +
      '<div class="lg-read-art">' + plantFullSVG(emoKey) + "</div>" +
      '<h4 class="lg-read-emo">' + esc(name) + "</h4>" +
      '<p class="lg-read-line">它会开成一朵' + esc(name) + "色的花</p>" +
      '<p class="lg-read-reason">' + esc(reason) + "。</p>" +
      '<p class="lg-read-tap">点一下，放下</p>';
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
    mark.innerHTML = miniFlowerSVG(f.emotion);
    var nm = document.createElement("span");
    nm.className = "lg-garden-name";
    nm.textContent = f.name;
    var e = EMO_BY_KEY[f.emotion];
    if (e) {
      var badge = document.createElement("span");
      badge.className = "lg-garden-emo";
      badge.textContent = e.name;
      badge.style.color = e.base;
    }
    var at = document.createElement("span");
    at.className = "lg-garden-at";
    at.textContent = f.at;
    li.appendChild(mark);
    li.appendChild(nm);
    if (badge) { li.appendChild(badge); }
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
  /* 弹窗内可聚焦元素 + Tab 循环（花房里有花按钮、AI 输入框等，不再锁死在关闭键） */
  function focusables(root) {
    var out = [], all = root.querySelectorAll("button, input, [tabindex]");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.disabled || el.hidden || el.offsetParent === null) { continue; }
      out.push(el);
    }
    return out;
  }
  function trapTab(e, list) {
    if (!list.length) { e.preventDefault(); return; }
    var at = list.indexOf(document.activeElement);
    e.preventDefault();
    if (e.shiftKey) { list[(at <= 0 ? list.length : at) - 1].focus(); }
    else { list[(at + 1) % list.length].focus(); }
  }

  function buildGardenDialog() {
    gMask = document.createElement("div");
    gMask.className = "lg-mask lg-garden-mask";
    gMask.hidden = true;
    gMask.innerHTML =
      '<div class="lg-card lg-garden-card" role="dialog" aria-modal="true" aria-labelledby="lg-garden-head">' +
        '<button class="lg-close" type="button" aria-label="关闭花房">×</button>' +
        '<h2 class="lg-title" id="lg-garden-head">花房</h2>' +
        '<p class="lg-garden-sub" id="lg-garden-sub"></p>' +
        '<div class="lg-garden-legend" id="lg-garden-legend" aria-label="情绪与花色对照"></div>' +
        '<div class="lg-garden-room">' +
          '<div class="lg-garden-room-head">' +
            '<span class="lg-garden-room-title">我的花房<small>每一朵，都是一次放下之后长出来的</small></span>' +
            '<span class="lg-garden-room-count" id="lg-garden-room-count"></span>' +
          '</div>' +
          '<div class="lg-garden-plants" id="lg-garden-plants"></div>' +
          '<div class="lg-garden-empty" id="lg-garden-empty" hidden>' +
            '<span class="lg-garden-empty-icon">' + miniFlowerSVG() + '</span>' +
            '<p class="lg-garden-empty-text">花房还是空的。<br>放下 ' + BLOOM + ' 次，开一朵花，起个名字，就能收进来。</p>' +
          '</div>' +
        '</div>' +
        '<div class="lg-ai">' +
          '<h3 class="lg-ai-title">让 AI 读懂这句话</h3>' +
          '<p class="lg-ai-hint">写一句想放下的话，看看它会开出什么花。这里只是试玩，说完即走，不会留下来。</p>' +
          '<div class="lg-ai-row">' +
            '<input class="lg-ai-input" id="lg-ai-input" type="text" maxlength="80" placeholder="比如：终于鼓起勇气说了那句话，今天阳光很好" aria-label="输入一句话">' +
            '<button class="lg-ai-btn" id="lg-ai-btn" type="button">让 AI 读懂</button>' +
          '</div>' +
          '<div class="lg-ai-out" id="lg-ai-out" aria-live="polite">还没开始。写一句话，看看它会开出什么颜色的花。</div>' +
        '</div>' +
        '<p class="lg-tip">只记花名、情绪和日期，不存正文。</p>' +
      '</div>';
    document.body.appendChild(gMask);
    gClose = gMask.querySelector(".lg-close");
    gSub = gMask.querySelector("#lg-garden-sub");
    gLegend = gMask.querySelector("#lg-garden-legend");
    gRoomCount = gMask.querySelector("#lg-garden-room-count");
    gList = gMask.querySelector("#lg-garden-plants");
    gEmpty = gMask.querySelector("#lg-garden-empty");
    gAiInput = gMask.querySelector("#lg-ai-input");
    gAiBtn = gMask.querySelector("#lg-ai-btn");
    gAiOut = gMask.querySelector("#lg-ai-out");

    /* 情绪—花色图例 */
    var frag = document.createDocumentFragment();
    for (var i = 0; i < EMOTIONS.length; i++) {
      var e = EMOTIONS[i];
      var it = document.createElement("span");
      it.className = "lg-legend-item";
      it.innerHTML = '<span class="lg-legend-dot" style="background:' + e.base + '"></span>' + e.name;
      frag.appendChild(it);
    }
    gLegend.appendChild(frag);

    gClose.addEventListener("click", closeGardenDialog);
    gMask.addEventListener("click", function (e) { if (e.target === gMask) { closeGardenDialog(); } });
    gAiBtn.addEventListener("click", runGardenAI);
    gAiInput.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); runGardenAI(); } });
    document.addEventListener("keydown", function (e) {
      if (gMask.hidden) { return; }
      /* 详情弹窗开着时，键盘交给详情处理 */
      if (dMask && !dMask.hidden) { return; }
      if (e.key === "Escape") { e.preventDefault(); closeGardenDialog(); return; }
      if (e.key === "Tab") { trapTab(e, focusables(gMask)); }
    });
  }

  /* AI 试玩：输入一句话 → 判情绪 → 预览对应的花，不写任何存储 */
  function runGardenAI() {
    if (!gAiInput) { return; }
    var text = String(gAiInput.value || "").replace(/\s+/g, " ").trim();
    if (!text) {
      gAiOut.innerHTML = '<span class="lg-ai-think">先写一句话吧，空着的话 AI 也读不出情绪。</span>';
      gAiInput.focus();
      return;
    }
    gAiOut.innerHTML = '<span class="lg-ai-think">AI 正在读这句话 · · ·</span>';
    window.setTimeout(function () {
      if (!gAiOut || !gAiOut.isConnected) { return; }
      var key = judgeEmotion(text);
      var e = EMO_BY_KEY[key];
      var conf = emoConfidence(text, key);
      gAiOut.innerHTML =
        '<div class="lg-ai-result">' +
          '<span class="lg-ai-mini">' + miniFlowerSVG(key) + "</span>" +
          "<span><b>AI 判断：" + e.name + "（约 " + conf + "%）</b><br>" +
          '<span class="lg-ai-why">' + e.reason + "。会开出一朵" + e.name + "色的花——说完就放下，不留下这句话。</span></span>" +
        "</div>";
    }, 520);
  }

  /* 点花详情：新增一层弹窗，沿用预览页的信息结构；真实版不存正文，用一句诚实的话代替 */
  function buildDetailDialog() {
    dMask = document.createElement("div");
    dMask.className = "lg-mask lg-detail-mask";
    dMask.hidden = true;
    dMask.innerHTML =
      '<div class="lg-card lg-detail-card" role="dialog" aria-modal="true" aria-labelledby="lg-detail-title">' +
        '<button class="lg-close" type="button" aria-label="关闭详情">×</button>' +
        '<h3 class="lg-title" id="lg-detail-title"></h3>' +
        '<div class="lg-detail-art"></div>' +
        '<p class="lg-detail-reason"></p>' +
        '<p class="lg-detail-quote"></p>' +
        '<button class="lg-empty-btn lg-detail-del" id="lg-detail-del" type="button">从花房移除</button>' +
      "</div>";
    document.body.appendChild(dMask);
    dClose = dMask.querySelector(".lg-close");
    dTitle = dMask.querySelector("#lg-detail-title");
    dArt = dMask.querySelector(".lg-detail-art");
    dReason = dMask.querySelector(".lg-detail-reason");
    dQuote = dMask.querySelector(".lg-detail-quote");
    dDel = dMask.querySelector("#lg-detail-del");
    dDel.addEventListener("click", onDetailDelete);
    dClose.addEventListener("click", closeDetailDialog);
    dMask.addEventListener("click", function (e) { if (e.target === dMask) { closeDetailDialog(); } });
    document.addEventListener("keydown", function (e) {
      if (!dMask || dMask.hidden) { return; }
      if (e.key === "Escape") { e.preventDefault(); closeDetailDialog(); return; }
      if (e.key === "Tab") { e.preventDefault(); dClose.focus(); }
    });
  }
  /* 移除确认：沿用「倒空」的两段式——先亮起问一次，3 秒没再点就恢复 */
  function resetDetailDel() {
    dDelArmed = false;
    if (dDelTimer) { window.clearTimeout(dDelTimer); dDelTimer = null; }
    if (dDel) { dDel.classList.remove("is-confirm"); dDel.textContent = "从花房移除"; }
  }
  function removeFlower(index) {
    var list = garden();
    if (index < 0 || index >= list.length) { return; }
    list.splice(index, 1);
    saveGarden(list);
    if (entry) { refresh(); }
    else { paintGardenEntry(); if (gMask && !gMask.hidden) { paintGardenDialog(); } }
  }
  function onDetailDelete() {
    if (!dDel) { return; }
    if (!dDelArmed) {
      dDelArmed = true;
      dDel.classList.add("is-confirm");
      dDel.textContent = "再点一次，移出花房";
      if (dDelTimer) { window.clearTimeout(dDelTimer); }
      dDelTimer = window.setTimeout(resetDetailDel, 3000);
      return;
    }
    var idx = dIndex;
    resetDetailDel();
    /* 先删再关详情；原花卡可能已被重绘掉，焦点退到花房关闭键 */
    dLastFocus = (gClose && gClose.isConnected) ? gClose : null;
    removeFlower(idx);
    closeDetailDialog();
  }

  function openDetail(f, index) {
    if (!dMask) { buildDetailDialog(); }
    var e = EMO_BY_KEY[f.emotion];
    dIndex = (typeof index === "number") ? index : -1;
    resetDetailDel();
    dLastFocus = document.activeElement;
    dTitle.textContent = f.name + " · " + (e ? e.name : "花");
    dArt.innerHTML = plantFullSVG(f.emotion);
    dReason.innerHTML = "<b>AI 判断：</b>" + (e ? e.reason : "读不出情绪，开成了一朵安静的花。") + "。";
    dQuote.textContent = "那句话已经放下了，没有留下来。花替你记得它是什么情绪。";
    dMask.hidden = false;
    dSavedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dClose.focus();
  }
  function closeDetailDialog() {
    if (!dMask || dMask.hidden) { return; }
    dMask.hidden = true;
    document.body.style.overflow = dSavedOverflow;
    if (dLastFocus && dLastFocus.isConnected && typeof dLastFocus.focus === "function") { dLastFocus.focus(); }
  }

  function buildPlantItem(f, index) {
    var e = EMO_BY_KEY[f.emotion];
    var btn = document.createElement("button");
    btn.className = "lg-plant";
    btn.type = "button";
    btn.setAttribute("aria-label", "看看「" + f.name + "」这朵花");
    btn.innerHTML =
      '<span class="lg-plant-art">' + plantFullSVG(f.emotion) + "</span>" +
      '<span class="lg-plant-name">' + esc(f.name) + "</span>" +
      '<span class="lg-plant-meta">' +
        (e ? '<span class="lg-plant-badge" style="background:' + e.base + '">' + e.name + "</span>" : "") +
        " · " + esc(f.at) +
      "</span>";
    btn.addEventListener("click", function () { openDetail(f, index); });
    return btn;
  }

  function paintGardenDialog() {
    if (!gMask) { return; }
    var flowers = garden();
    gList.textContent = "";
    if (!flowers.length) {
      gSub.textContent = "还没有收进来的花。";
      gRoomCount.textContent = "";
      gList.hidden = true;
      gEmpty.hidden = false;
      return;
    }
    gSub.textContent = "已经收进来 " + flowers.length + " 朵花。点一朵，看看它背后的情绪。";
    gRoomCount.textContent = "共 " + flowers.length + " 朵 · " + EMOTIONS.length + " 种花色";
    gEmpty.hidden = true;
    gList.hidden = false;
    for (var i = flowers.length - 1; i >= 0; i--) {
      gList.appendChild(buildPlantItem(flowers[i], i));
    }
  }

  function openGardenDialog() {
    if (!gMask) { buildGardenDialog(); }
    gLastFocus = (gEntry && gEntry.isConnected) ? gEntry : document.activeElement;
    paintGardenDialog();
    if (gAiInput) { gAiInput.value = ""; }
    if (gAiOut) { gAiOut.innerHTML = "还没开始。写一句话，看看它会开出什么颜色的花。"; }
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
    judgeEmotion: judgeEmotion,
    readCardHTML: readCardHTML,
    openGarden: openGardenDialog,
    EMOTIONS: EMOTIONS,
    dominantEmotion: dominantEmotion,
    CAP: CAP,
    BUD: BUD,
    BLOOM: BLOOM,
    NAME_MAX: NAME_MAX
  };

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", init); }
  else { init(); }
})();
