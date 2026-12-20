/* 信条 · 信件的读写
   只暴露 接口.md 里定的四个函数，页面不许直接碰 localStorage。
   key 固定 xintiao_letters。id 由 saveLetter 自己生成；
   createdAt 默认写当天，传了合法的原始日期就照传的存（分享导入用）。 */

var KEY = "xintiao_letters";

function pad2(n) {
  return String(n).padStart(2, "0");
}

function todayStr() {
  var d = new Date();
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

/* 读出来永远是数组，坏数据也返回 []，不让页面白屏。
   A-11：库里混进一条缺字段的记录时，信箱里 letter.openAt.split("-") 会直接抛错，
   整页空白。所以读出来时逐条过一遍筛子：
   · 不是对象、没有 id、没有 openAt（或 openAt 不是十位日期）的，直接丢掉；
   · 剩下字段缺了的用空字符串补齐，页面拿到的永远是完整的六个字段。
   只在读的时候筛，这里不主动改 localStorage 里的东西。 */
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* 不只对格式，还要求是日历上真实存在的一天（2027-13-99 这种不算） */
function validYmd(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) { return false; }
  var p = s.split("-").map(Number);
  var d = new Date(p[0], p[1] - 1, p[2]);
  return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
}

function cleanLetter(item) {
  if (!item || typeof item !== "object") { return null; }
  if (typeof item.id !== "string" || !item.id) { return null; }
  if (!validYmd(item.openAt)) { return null; }   /* 不只是十位格式，还得是日历上真存在的一天 */

  return {
    id: item.id,
    from: typeof item.from === "string" ? item.from : "",
    to: typeof item.to === "string" ? item.to : "",
    createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
    text: typeof item.text === "string" ? item.text : "",
    skin: typeof item.skin === "string" ? item.skin : "",
    ink: typeof item.ink === "string" && /^#[0-9a-fA-F]{6}$/.test(item.ink) ? item.ink.toUpperCase() : "",
    openAt: item.openAt,
    /* 12/18 寄出 / 收到方向：只有分享链接导入的才是 received，旧信没这个字段一律按 sent */
    direction: item.direction === "received" ? "received" : "sent",
    /* 来源信息（收到态用）：fromName / sender / shareId */
    fromName: typeof item.fromName === "string" ? item.fromName : "",
    sender: typeof item.sender === "string" ? item.sender : "",
    shareId: typeof item.shareId === "string" ? item.shareId : "",
    /* v7 盲封：只有从「到日子才能拆」的分享链接保存下来的信才是 true，旧信一律 false */
    blind: item.blind === true
  };
}

function readAll() {
  try {
    var raw = localStorage.getItem(KEY);
    if (!raw) { return []; }
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) { return []; }
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var cleaned = cleanLetter(arr[i]);
      if (cleaned) { out.push(cleaned); }
    }
    return out;
  } catch (e) {
    return [];
  }
}

function writeAll(arr) {
  try {
    localStorage.setItem(KEY, JSON.stringify(arr));
    return true;
  } catch (e) {
    return false;
  }
}

/* saveLetter(letter) —— 存一封信
   参数 letter：from / to / text / openAt 四个字段必给；
   createdAt 可选：正常写信（write.html）不传，就用当天；
   分享导入（read.html → Share.saveToMailbox）传原信的 createdAt，保留原写信日期，
   传了不合法的日期（格式不对或日历上没有）会被忽略，按当天存。
   id 由这个函数自己生成，页面不用传、也不要传。
   返回：新信的 id（字符串）。注意：浏览器存满了写不进去时，它也照样返回 id，
   所以要确认真的存上了，得再去 getLetters() 里找一遍。 */
/* 身份证用 UUID，不再用「毫秒 + 3 位随机数」——同毫秒存两封有千分之一撞号概率，
   一旦撞号，删除/导入就会串到另一封信上。非安全上下文没有 randomUUID 时退回时间戳 + 随机数。 */
function newId() {
  try {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
  } catch (e) { /* file:// 等环境可能没有，走兜底 */ }
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

function saveLetter(letter) {
  var list = readAll();
  var item = {
    id: newId(),
    from: letter.from || "",
    to: letter.to || "",
    createdAt: validYmd(letter.createdAt) ? letter.createdAt : todayStr(),
    text: letter.text || "",
    skin: typeof letter.skin === "string" ? letter.skin : "",
    ink: typeof letter.ink === "string" && /^#[0-9a-fA-F]{6}$/.test(letter.ink) ? letter.ink.toUpperCase() : "",
    openAt: validYmd(letter.openAt) ? letter.openAt : todayStr(),
    direction: letter.direction === "received" ? "received" : "sent",
    fromName: typeof letter.fromName === "string" ? letter.fromName : "",
    sender: typeof letter.sender === "string" ? letter.sender : "",
    shareId: typeof letter.shareId === "string" ? letter.shareId : "",
    blind: letter.blind === true
  };
  list.push(item);
  writeAll(list);
  return item.id;
}

/* getLetters() —— 取所有信
   参数：无。
   返回：一个数组，已经按 openAt（能打开的那天）从早到晚排好；
   今天到期和还没到期的都在里面，谁该封着由页面自己判断。 */
function getLetters() {
  var list = readAll();
  list.sort(function (a, b) {
    if (a.openAt < b.openAt) { return -1; }
    if (a.openAt > b.openAt) { return 1; }
    return 0;
  });
  return list;
}

/* getLetter(id) —— 按 id 取一封
   参数 id：就是 saveLetter 当时返回的那个 id。
   返回：那封信的完整对象；没有这封信就返回 null（不是 undefined，判断时用 === null）。 */
function getLetter(id) {
  var list = readAll();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) { return list[i]; }
  }
  return null;
}

/* deleteLetter(id) —— 删一封
   参数 id：要删掉的那封信的 id。
   返回：true 表示真删了；false 表示没找到这个 id，浏览器里的东西一点没动。 */
function deleteLetter(id) {
  var list = readAll();
  var rest = [];
  var found = false;
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) {
      found = true;
    } else {
      rest.push(list[i]);
    }
  }
  if (!found) { return false; }
  writeAll(rest);
  return true;
}

/* ---------- 备份：导出 / 导入（页面只调这两个，不碰 localStorage） ----------
   导出文件带 app/version 头，方便以后认出来是我们自己的备份；
   导入时按 id 去重：同 id 的算已有，跳过；不同 id 的一律保留（包括收到态/分享来源字段）。 */
function exportLetters() {
  var letters = getLetters();
  return JSON.stringify({
    app: "xintiao",
    version: 1,
    exportedAt: new Date().toISOString(),
    count: letters.length,
    letters: letters
  }, null, 2);
}

/* exportOneLetter(id) —— 只导出一封，文件名由页面按收信人+开封日起。
   12/19：替代「一键导出全部」——那样每来一封新信再点导出，会把旧信全重复打包一遍。
   单封文件格式和全量一样（letters 数组里只放这一封），所以 importLetters 直接能读、按 id 去重。
   找不到 id 返回空字符串，页面据此提示，不生成空文件。 */
function exportOneLetter(id) {
  var letter = getLetter(id);
  if (!letter) { return ""; }
  return JSON.stringify({
    app: "xintiao",
    version: 1,
    exportedAt: new Date().toISOString(),
    count: 1,
    letters: [letter]
  }, null, 2);
}

/* exportOneLetterText(id) —— 把一封信念成纯文本，导出 .txt 用。
   抬头信息 + 分隔线 + 正文原文，不带 app/version 这些元数据，手机上直接能读。
   注意：纯文本里没有 id，importLetters 认不出，导出的 .txt 不能再导入回信箱，
   这是「好读」换来的取舍（旧 .json 备份仍可照常导入）。 */
function exportOneLetterText(id) {
  var letter = getLetter(id);
  if (!letter) { return ""; }
  var line = "────────────────────";
  var out = ["信条 · 一封信", line];
  if (letter.to) { out.push("致：" + letter.to); }
  if (letter.from) { out.push("落款：" + letter.from); }
  if (letter.createdAt) { out.push("写于：" + letter.createdAt); }
  if (letter.openAt) { out.push("开封：" + letter.openAt); }
  out.push("", line, "");
  out.push(String(letter.text || ""));
  out.push("", line, "来自「信条 · 时间信箱」");
  return out.join("\n");
}

/* importLetters(jsonText) —— 从备份文本合并信件
   返回 { ok, added, skipped, invalid, reason }
   ok=false 只在格式不对或写盘失败时出现；格式不对时 reason='format'。 */
function importLetters(jsonText) {
  var parsed = null;
  try { parsed = JSON.parse(jsonText); } catch (e) { return { ok: false, reason: "format" }; }
  var items = Array.isArray(parsed) ? parsed
    : (parsed && Array.isArray(parsed.letters) ? parsed.letters : null);
  if (!items) { return { ok: false, reason: "format" }; }

  var list = readAll();
  var seen = {};
  for (var i = 0; i < list.length; i++) { seen[list[i].id] = true; }

  var added = 0, skipped = 0, invalid = 0;
  for (var j = 0; j < items.length; j++) {
    var item = cleanLetter(items[j]);
    if (!item) { invalid++; continue; }
    if (seen[item.id]) { skipped++; continue; }
    seen[item.id] = true;
    list.push(item);
    added++;
  }
  if (!writeAll(list)) { return { ok: false, reason: "storage", added: added, skipped: skipped, invalid: invalid }; }
  return { ok: true, added: added, skipped: skipped, invalid: invalid };
}

/* 12/19：页面级滚动条（星图那根浏览器原生的）平时隐身，滚动时才淡出，停下 1 秒收起。
   挂 window 的 scroll，四个页面都加载本文件，一处写全站生效；passive 不挡滚动。 */
(function () {
  var root = document.documentElement;
  var timer = null;
  window.addEventListener("scroll", function () {
    root.classList.add("is-page-scrolling");
    if (timer) { clearTimeout(timer); }
    timer = setTimeout(function () {
      root.classList.remove("is-page-scrolling");
      timer = null;
    }, 1000);
  }, { passive: true });
})();
