/* 信条 · 来信提醒（红点 / 通知 / 入场动效的共用状态）
   ------------------------------------------------------------
   只读取 store.js 的 getLetters()，一个字都不改信件本身。
   自己的"看过 / 通知过"状态存在独立的 key 里，不碰 xintiao_letters，
   也不往信上加 status —— 提前拆开不记状态这条规矩照旧。

   两件事都按同一套"到期"口径：openAt <= 今天（本地零点），
   和 mailbox.html 的 dayInfo 逐字一致。

   state = { seen:[id], notified:[id] }
     seen     进过信箱看过的到期信 → 门厅红点按这个灭
     notified 弹过桌面通知的信 → 同一封只弹一次
*/
(function (root) {
  'use strict';

  var KEY = 'xintiao_arrival';

  function readState() {
    try {
      var raw = localStorage.getItem(KEY);
      var st = raw ? JSON.parse(raw) : null;
      if (!st || typeof st !== 'object') { st = {}; }
      if (!Object.prototype.toString.call(st.seen).match(/Array/)) { st.seen = []; }
      if (!Object.prototype.toString.call(st.notified).match(/Array/)) { st.notified = []; }
      return st;
    } catch (e) {
      return { seen: [], notified: [] };
    }
  }

  function writeState(st) {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
  }

  function has(arr, id) {
    for (var i = 0; i < arr.length; i++) { if (arr[i] === id) { return true; } }
    return false;
  }

  function addUnique(arr, ids) {
    for (var i = 0; i < ids.length; i++) {
      if (!has(arr, ids[i])) { arr.push(ids[i]); }
    }
  }

  /* 到期判断：和 mailbox.html dayInfo 完全一致 */
  function isDue(letter) {
    if (!letter || typeof letter.openAt !== 'string') { return false; }
    var p = letter.openAt.split('-').map(Number);
    if (p.length !== 3 || !p[0] || !p[1] || !p[2]) { return false; }
    var target = new Date(p[0], p[1] - 1, p[2]);
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    return target.getTime() <= today.getTime();
  }

  function getDue() {
    if (typeof getLetters !== 'function') { return []; }
    var all = getLetters();
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (isDue(all[i])) { out.push(all[i]); }
    }
    return out;
  }

  /* 到期且没看过 —— 门厅红点和入场动效都用这个 */
  function unseenDue() {
    var seen = readState().seen;
    var due = getDue();
    var out = [];
    for (var i = 0; i < due.length; i++) {
      if (!has(seen, due[i].id)) { out.push(due[i]); }
    }
    return out;
  }

  function hasNew() {
    return unseenDue().length > 0;
  }

  function isNew(id) {
    return has(unseenDue().map(function (l) { return l.id; }), id);
  }

  /* 进信箱看过之后调一次：把当前所有到期信标为已看 */
  function markAllSeen() {
    var st = readState();
    addUnique(st.seen, getDue().map(function (l) { return l.id; }));
    writeState(st);
  }

  /* ---------- 桌面通知 ---------- */
  function support() {
    return 'Notification' in root && typeof Notification.requestPermission === 'function';
  }

  function permission() {
    if (!support()) { return 'unsupported'; }
    return Notification.permission;
  }

  function requestPermission(done) {
    if (!support()) { done('unsupported'); return; }
    try {
      var r = Notification.requestPermission(function (p) { done(p); });
      if (r && typeof r.then === 'function') {
        r.then(function (p) { done(p); });
      }
    } catch (e) {
      done('error');
    }
  }

  /* 有新的到期信 + 已授权 → 弹一次。同一封只弹一次。
     返回实际弹出的封数（0 表示没弹：没授权 / 没新信 / 浏览器拦了）。 */
  function notify() {
    if (!support() || Notification.permission !== 'granted') { return 0; }
    var st = readState();
    var fresh = [];
    var due = getDue();
    for (var i = 0; i < due.length; i++) {
      if (!has(st.notified, due[i].id)) { fresh.push(due[i]); }
    }
    if (!fresh.length) { return 0; }

    var title = fresh.length === 1 ? '你有 1 封新信到了' : ('你有 ' + fresh.length + ' 封新信到了');
    var n = null;
    try {
      n = new Notification(title, { body: '去信箱拆开看看吧。', tag: 'xintiao-arrival' });
    } catch (e) {
      return 0;   // file:// 下有些浏览器不让弹，静默失败，不影响页面
    }
    addUnique(st.notified, fresh.map(function (l) { return l.id; }));
    writeState(st);
    if (n && typeof n.close === 'function') {
      setTimeout(function () { try { n.close(); } catch (e) {} }, 8000);
    }
    return fresh.length;
  }

  root.Arrival = {
    isDue: isDue,
    hasNew: hasNew,
    isNew: isNew,
    unseenDue: unseenDue,
    markAllSeen: markAllSeen,
    support: support,
    permission: permission,
    requestPermission: requestPermission,
    notify: notify
  };
})(window);
