/* share.js —— 方案A：URL 携带压缩信件（只做逻辑，不带界面样式）
   对外只暴露 window.Share，不直接读写 localStorage，只调用 store.js 的四个函数。
   依赖：lib/lz-string.min.js（先于本文件加载）
   接口约定 v7（12/18）：saveLetter 接收 from / to / text / openAt 四个必填字段，
   另加可选的 createdAt —— 导入分享信时传原信写信日期，保留原落款日期。
   v7：分享载荷多一个 mode（"blind" 到日子才能拆 / "instant" 现在就能拆），
   旧链接没有 mode 一律按 instant 处理；盲封信存进信箱时带 blind 标记，
   由 read.html / mailbox.html 锁到开封日。 */

(function (root) {
  'use strict';

  var LIMITS = { maxText: 8000, maxUrl: 1800 };

  function hasLZ() {
    return typeof LZString !== 'undefined' &&
      typeof LZString.compressToEncodedURIComponent === 'function' &&
      typeof LZString.decompressFromEncodedURIComponent === 'function';
  }

  /* 日期必须是真实存在的 "YYYY-MM-DD"，2027-13-99 这种也要挡掉 */
  function validYmd(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) { return false; }
    var p = s.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }

  /* 字色只认 "#RRGGBB"，其他一律当没选 */
  function validInk(s) {
    return /^#[0-9a-fA-F]{6}$/.test(String(s || '')) ? String(s).toUpperCase() : '';
  }

  /* ---------- v8（12/20）：更短的分享链接 ----------
     旧链接：read.html?letter=<LZ(JSON)>（字段全名 + 还要 encodeURIComponent）
     新链接：read.html#l=2<压缩串>
       · 载荷用「|」拼字段：from|to|开封日|写信日|信纸|字色|是否盲封|正文
         日期转成 2020-01-01 起的天数（36 进制），空字段留空，正文放最后（里面可以有 |）
       · 压缩串把 LZ 的 + / $ 换成 - / _，整段可直接放进 #，不再二次转义
       · 放在 # 后面还有一个好处：浏览器不会把 # 内容发给服务器
     旧链接的 decode() 与 encode() 保持不动，readSharedLetter 两套都认。 */
  function escMeta(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/\|/g, '\\p');
  }
  function unescMeta(s) {
    return String(s == null ? '' : s).replace(/\\p/g, '|').replace(/\\\\/g, '\\');
  }
  var ORD_BASE = Date.UTC(2020, 0, 1);
  function toOrd(ymd) {
    if (!validYmd(ymd)) { return ''; }
    var p = ymd.split('-').map(Number);
    var days = Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - ORD_BASE) / 86400000);
    return days < 0 ? '' : days.toString(36);
  }
  function fromOrd(ord) {
    if (typeof ord !== 'string' || !/^[0-9a-z]+$/i.test(ord)) { return ''; }
    var days = parseInt(ord, 36);
    if (!isFinite(days) || days < 0) { return ''; }
    var d = new Date(ORD_BASE + days * 86400000);
    var y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    var out = y + '-' + p2(m) + '-' + p2(day);
    return validYmd(out) ? out : '';
  }
  function safeLz(raw) {
    /* LZ 的 URI 字母表是 A-Za-z0-9+-$；- 在 URL 里本来就安全，只把 + 和 $ 换成 . 和 _（字母表里没有这两个，不会撞） */
    return LZString.compressToEncodedURIComponent(raw).replace(/\+/g, '.').replace(/\$/g, '_');
  }
  function unsafLz(s) {
    return String(s).replace(/\./g, '+').replace(/_/g, '$');
  }

  function encodeV2(letter, mode) {
    if (!hasLZ() || !letter) { return ''; }
    try {
      var p = toPayload(letter, mode);
      var raw = [
        escMeta(p.from), escMeta(p.to),
        toOrd(p.openAt), toOrd(p.createdAt),
        escMeta(p.skin), escMeta(p.ink),
        p.mode === 'blind' ? '1' : '0',
        p.text
      ].join('|');
      return '2' + safeLz(raw);
    } catch (e) {
      return '';
    }
  }

  function decodeV2(raw) {
    if (!hasLZ() || typeof raw !== 'string' || raw.charAt(0) !== '2') { return null; }
    try {
      var str = LZString.decompressFromEncodedURIComponent(unsafLz(raw.slice(1)));
      if (!str) { return null; }
      var parts = str.split('|');
      if (parts.length < 8) { return null; }
      var text = parts.slice(7).join('|');
      if (!text.trim()) { return null; }
      if (text.length > LIMITS.maxText) { text = text.slice(0, LIMITS.maxText); }
      var openAt = fromOrd(parts[2]);
      if (!validYmd(openAt)) { return null; }
      return {
        from: unescMeta(parts[0]).slice(0, 20),
        to: unescMeta(parts[1]).slice(0, 20),
        text: text,
        openAt: openAt,
        createdAt: fromOrd(parts[3]),
        skin: unescMeta(parts[4]).slice(0, 12),
        ink: validInk(unescMeta(parts[5])),
        mode: parts[6] === '1' ? 'blind' : 'instant'
      };
    } catch (e) {
      return null;
    }
  }

  function toPayload(letter, mode) {
    return {
      from: String(letter.from || '').slice(0, 20),
      to: String(letter.to || '').slice(0, 20),
      text: String(letter.text || ''),
      openAt: String(letter.openAt || ''),
      createdAt: String(letter.createdAt || ''),
      skin: String(letter.skin || '').slice(0, 12),  /* v5：写信人选定的信纸款式 */
      ink: validInk(letter.ink),                     /* v5：写信人选定的字色 */
      mode: mode === 'blind' ? 'blind' : 'instant'   /* v7：盲封 / 直接拆 */
    };
  }

  function encode(letter, mode) {
    if (!hasLZ() || !letter) { return ''; }
    try {
      return LZString.compressToEncodedURIComponent(JSON.stringify(toPayload(letter, mode)));
    } catch (e) {
      return '';
    }
  }

  /* 解压并校验：任何一步不对都返回 null，不抛错 */
  function decode(raw) {
    if (!hasLZ() || typeof raw !== 'string' || !raw) { return null; }
    try {
      var json = LZString.decompressFromEncodedURIComponent(raw);
      if (!json) { return null; }
      var o = JSON.parse(json);
      if (!o || typeof o !== 'object') { return null; }
      if (typeof o.text !== 'string' || !o.text.trim()) { return null; }
      if (o.text.length > LIMITS.maxText) { o.text = o.text.slice(0, LIMITS.maxText); }
      if (!validYmd(o.openAt)) { return null; }
      return {
        from: String(o.from || '').slice(0, 20),
        to: String(o.to || '').slice(0, 20),
        text: o.text,
        openAt: o.openAt,
        createdAt: validYmd(o.createdAt || '') ? o.createdAt : '',
        skin: String(o.skin || '').slice(0, 12),
        ink: validInk(o.ink),
        /* v7：旧链接没有 mode，一律当「现在就能拆」，行为与改版前完全一致 */
        mode: o.mode === 'blind' ? 'blind' : 'instant'
      };
    } catch (e) {
      return null;
    }
  }

  /* 生成分享链接。baseHref 不传就用当前页面地址；
     v7：mode 传 'blind' 生成盲封链接，其他值 / 不传都是「现在就能拆」；
     file:// 本地打开（origin 是 null）或 lz-string 没加载时返回空字符串，由页面提示 */
  function buildShareUrl(letter, baseHref, mode) {
    /* v8：优先用更紧凑的 #l= 短格式（压缩串本身已 URL 安全，不用再转义） */
    var compact = encodeV2(letter, mode);
    if (!compact) { return ''; }
    var href = baseHref || (typeof location !== 'undefined' ? location.href : '');
    if (!href || href.indexOf('file:') === 0) { return ''; }
    var base = href.split('#')[0].split('?')[0].replace(/[^/]*$/, 'read.html');
    return base + '#l=' + compact;
  }

  /* 从 ?letter= 读出一封信；参数读不到、解压失败、字段不合法都返回 null */
  function readSharedLetter(search) {
    /* 显式传字符串：按旧格式 ?letter= 解析（也认 #l=），方便测试与调用方 */
    if (typeof search === 'string') {
      if (/^#/.test(search)) {
        var hm = /(?:^#|&)l=([^&]+)/.exec(search);
        return hm ? decodeV2(hm[1]) : null;
      }
      var q0 = null;
      try { q0 = new URLSearchParams(search).get('letter'); } catch (e) { return null; }
      return decode(q0);
    }
    /* 默认从地址栏读：先认旧链接 ?letter=，再认新链接 #l=2... */
    var legacy = null;
    try {
      legacy = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('letter');
    } catch (e) { legacy = null; }
    if (legacy) {
      var got = decode(legacy);
      if (got) { return got; }
    }
    var hash = typeof location !== 'undefined' ? (location.hash || '') : '';
    var m = /(?:^#|&)l=([^&]+)/.exec(hash);
    return m ? decodeV2(m[1]) : null;
  }

  /* 在本地信箱里找同一封信（正文 + 收件人 + 落款 + 写信日期 + 到期日都相同），防重复导入。
     只比正文/收件人/到期日会把「同一段话写给不同的人」或「隔天重写的一模一样的信」误判成重复，
     所以把 from 和 createdAt 也一起比；空值按空字符串对齐。 */
  function findDuplicate(letter) {
    if (typeof getLetters !== 'function' || !letter) { return null; }
    var list = getLetters();
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      /* createdAt 可能一边为空：分享信没带日期时，存进信箱会被补成当天。
         这种情况跳过日期比对，靠正文/收件人/落款/到期日就够判定是同一封。 */
      var createdAtSame = !letter.createdAt || !x.createdAt ||
        String(x.createdAt) === String(letter.createdAt);
      if (createdAtSame &&
          x.text === letter.text &&
          String(x.to || '') === String(letter.to || '') &&
          String(x.from || '') === String(letter.from || '') &&
          x.openAt === letter.openAt) {
        return x;
      }
    }
    return null;
  }

  /* 保存到本机信箱：只走接口.md 的四个函数。
     saveLetter 在 localStorage 写满时也照样返回 id，所以必须 getLetter 回查 */
  function saveToMailbox(letter) {
    if (typeof saveLetter !== 'function' || typeof getLetter !== 'function' ||
        typeof getLetters !== 'function') {
      return { ok: false, reason: 'unavailable' };
    }
    if (findDuplicate(letter)) { return { ok: false, reason: 'duplicate' }; }
    /* 12/18：只有从分享链接阅读后「保存到我的信箱」导入的信才算「收到」 */
    var fromWho = String(letter.fromName || letter.sender || letter.from || '').slice(0, 20);
    var id = saveLetter({
      from: letter.from,
      to: letter.to,
      createdAt: letter.createdAt,
      text: letter.text,
      skin: letter.skin,
      ink: letter.ink,
      openAt: letter.openAt,
      direction: 'received',
      fromName: fromWho,
      sender: String(letter.sender || letter.from || '').slice(0, 20),
      shareId: String(letter.shareId || ''),
      /* v7：盲封链接存进信箱时带标记，信箱页据此在开封日前也拒绝拆 */
      blind: letter.mode === 'blind'
    });
    if (getLetter(id) === null) { return { ok: false, reason: 'storage' }; }
    return { ok: true, id: id };
  }

  /* 复制到剪贴板：优先 navigator.clipboard，失败退到选中复制 */
  function copy(text, done) {
    function fallback() {
      var ok = false;
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch (e) {
        ok = false;
      }
      if (typeof done === 'function') { done(ok); }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          if (typeof done === 'function') { done(true); }
        }, fallback);
      } else {
        fallback();
      }
    } catch (e) {
      fallback();
    }
  }

  root.Share = {
    LIMITS: LIMITS,
    buildShareUrl: buildShareUrl,
    readSharedLetter: readSharedLetter,
    findDuplicate: findDuplicate,
    saveToMailbox: saveToMailbox,
    copy: copy,
    _encode: encode,
    _decode: decode,
    _encodeV2: encodeV2,
    _decodeV2: decodeV2
  };
})(typeof window !== 'undefined' ? window : this);
