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
  if (typeof item.openAt !== "string" || !DATE_RE.test(item.openAt)) { return null; }
  return {
    id: item.id,
    from: typeof item.from === "string" ? item.from : "",
    to: typeof item.to === "string" ? item.to : "",
    createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
    text: typeof item.text === "string" ? item.text : "",
    openAt: item.openAt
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
function saveLetter(letter) {
  var list = readAll();
  var item = {
    id: Date.now().toString() + Math.floor(Math.random() * 1000),
    from: letter.from || "",
    to: letter.to || "",
    createdAt: validYmd(letter.createdAt) ? letter.createdAt : todayStr(),
    text: letter.text || "",
    openAt: letter.openAt || todayStr()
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
