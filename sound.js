/* From Uiverse.io by vinodjangid07 - https://uiverse.io/vinodjangid07/average-jellyfish-29
   MIT License, Copyright (c) vinodjangid07 (Vinod Jangid)
   —— 左下角那个「喇叭 / 静音」拨动开关的原型来自上面的作品，已按本站配色和类名前缀改造。 */

/* 信条 · 音效模块
   ------------------------------------------------------------------
   引入：
     <script src="sound.js"></script>      放在 </body> 前

   自动做的事：
     1. 页面里所有按钮（含动态生成的）一点就响「点击音」。
     2. 左下角生成一个音效开关（喇叭/静音拨动）：点一下关、再点一下开；
        状态存 localStorage，翻页/重开浏览器都记得住。
     3. 首次点击/按键时"解锁"音频，绕开浏览器的自动播放限制。

   手动调用（tear.js 已经接好）：
     Sound.tear() / Sound.burn() / Sound.stopBurn()
     Sound.setEnabled(false) / Sound.isEnabled()
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  var FILES = {
    click: 'sounds/click.mp3',
    tear:  'sounds/tear.mp3',
    burn:  'sounds/burn.mp3'
  };
  var VOL = { click: 0.9, tear: 1.0, burn: 0.8 };

  var POOL = {};
  var unlocked = false;
  var burnFade = 0;
  var tearTimer = 0;

  /* ---------- 开关状态：存 localStorage，翻页不丢 ----------
     键名跟 store.js 的 xintiao_ 前缀保持一致，但各管各的，不碰信件数据。 */
  var SFX_KEY = 'xintiao_sfx_enabled';
  function loadEnabled() {
    try {
      var v = localStorage.getItem(SFX_KEY);
      return v === null ? true : v === '1';   /* 没存过就默认开 */
    } catch (e) { return true; }               /* file:// 或隐私模式下读不了就用默认 */
  }
  function saveEnabled(v) {
    try { localStorage.setItem(SFX_KEY, v ? '1' : '0'); } catch (e) {}
  }
  var enabled = loadEnabled();

  function get(kind) {
    if (!POOL[kind]) {
      var a = new Audio(FILES[kind]);
      a.preload = 'auto';
      a.volume = VOL[kind];
      POOL[kind] = a;
    }
    return POOL[kind];
  }

  /* 首次用户手势时把每个 Audio 播一小下（音量 0.01）再停，解锁自动播放限制 */
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    Object.keys(FILES).forEach(function (kind) {
      var a = get(kind);
      var oldVol = a.volume;
      a.volume = 0.01;
      try {
        var p = a.play();
        if (p && typeof p.then === 'function') {
          p.then(function () { a.pause(); a.currentTime = 0; a.volume = oldVol; })
           .catch(function () { a.volume = oldVol; });
        } else {
          a.pause(); a.currentTime = 0; a.volume = oldVol;
        }
      } catch (e) { a.volume = oldVol; }
    });
  }

  function play(kind, volume) {
    if (!enabled) return;
    var a = get(kind);
    try {
      a.pause();
      a.currentTime = 0;
      a.volume = (typeof volume === 'number') ? Math.max(0, Math.min(1, volume)) : VOL[kind];
      var p = a.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }

  function stop(kind, fadeMs) {
    var a = POOL[kind];
    if (!a) return;
    if (kind === 'tear' && tearTimer) { clearTimeout(tearTimer); tearTimer = 0; }
    if (burnFade) { clearInterval(burnFade); burnFade = 0; }
    if (fadeMs > 0 && !a.paused) {
      var from = a.volume, t0 = Date.now();
      burnFade = setInterval(function () {
        var k = Math.min(1, (Date.now() - t0) / fadeMs);
        a.volume = from * (1 - k);
        if (k >= 1) {
          clearInterval(burnFade); burnFade = 0;
          try { a.pause(); a.currentTime = 0; a.volume = VOL[kind]; } catch (e) {}
        }
      }, 50);
    } else {
      try { a.pause(); a.currentTime = 0; a.volume = VOL[kind]; } catch (e) {}
    }
  }

  var TEAR_SLICE = 1500;
  function tearOnce() {
    if (!enabled) return;
    if (tearTimer) { clearTimeout(tearTimer); tearTimer = 0; }
    play('tear');
    tearTimer = setTimeout(function () {
      var a = POOL.tear;
      if (a) { try { a.pause(); a.currentTime = 0; } catch (e) {} }
      tearTimer = 0;
    }, TEAR_SLICE);
  }

  window.Sound = {
    click: function () { play('click'); },
    tear:  tearOnce,
    burn:  function () { play('burn'); },
    stopBurn: function () { stop('burn', 700); },
    setEnabled: function (v) {
      enabled = !!v;
      saveEnabled(enabled);
      if (!enabled) { stop('click', 0); stop('tear', 0); stop('burn', 0); }
      else if (tearTimer) { clearTimeout(tearTimer); tearTimer = 0; }
      paintSwitch();
    },
    isEnabled: function () { return enabled; }
  };

  /* ---------- 首次手势解锁 ---------- */
  function firstGesture() {
    unlock();
    window.removeEventListener('pointerdown', firstGesture, true);
    window.removeEventListener('keydown', firstGesture, true);
  }
  window.addEventListener('pointerdown', firstGesture, true);
  window.addEventListener('keydown', firstGesture, true);

  /* ---------- 按钮点击音的事件委托 ---------- */
  var SEL = 'button, a[class*="btn-"], a.nav-link, a.back-btn, [role="button"]';
  function closestBtn(el) {
    while (el && el.nodeType === 1) {
      if (el.matches && el.matches(SEL)) return el;
      el = el.parentElement;
    }
    return null;
  }
  /* 会跳页面的链接：拦一下，先让音响完再跳 */
  var NAV_DELAY = 240;
  var navPending = false;
  function plainNavHref(a, e) {
    if (!a || a.tagName !== 'A') return null;
    if (e.defaultPrevented) return null;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
    var target = a.getAttribute('target');
    if (target && target !== '_self') return null;
    if (a.hasAttribute('download')) return null;
    var href = a.getAttribute('href');
    if (!href || /^(#|javascript:|mailto:|tel:|data:)/i.test(href)) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.indexOf('//') === 0) return null;
    return a.href || href;
  }
  document.addEventListener('click', function (e) {
    if (!enabled) return;
    if (e.target && e.target.closest && e.target.closest('#sfx-switch')) return; /* 开关自己处理 */
    var b = closestBtn(e.target);
    if (!b) return;
    if (b.disabled || b.getAttribute('aria-disabled') === 'true') return;
    var href = plainNavHref(b, e);
    if (href) {
      e.preventDefault();
      if (navPending) return;
      window.Sound.click();
      navPending = true;
      setTimeout(function () {
        /* 到点就放锁：万一这次跳转被别处取消（拦截、同页落点等），后续站内链接不能跟着一起废掉 */
        navPending = false;
        location.href = href;
      }, NAV_DELAY);
      return;
    }
    window.Sound.click();
  }, false);

  /* 浏览器后退/前进回到缓存页时，导航锁一律复位 */
  window.addEventListener('pageshow', function () { navPending = false; });

  /* ---------- 左下角音效开关（Uiverse 拨动开关，类名加 sfx- 前缀避免撞车） ---------- */
  var checkbox = null;
  function paintSwitch() {
    if (!checkbox) return;
    checkbox.checked = !enabled;   /* 勾上 = 静音喇叭；没勾 = 正常喇叭 */
    checkbox.setAttribute('aria-label', enabled ? '关闭音效' : '开启音效');
    var lab = checkbox.parentNode && checkbox.parentNode.querySelector('.sfx-toggleSwitch');
    if (lab) lab.title = enabled ? '点击关闭音效' : '点击开启音效';
  }

  var SWITCH_CSS = [
    '#sfx-switch{position:fixed;left:16px;bottom:16px;z-index:45;line-height:0}', /* 高于普通内容，低于导航/预览/拆信等遮罩 */

    '#sfx-switch .sfx-checkboxInput{display:none}',
    '#sfx-switch .sfx-toggleSwitch{',
    '  width:50px;height:50px;position:relative;display:flex;align-items:center;justify-content:center;',
    '  background-color:rgb(39,39,39);border-radius:50%;cursor:pointer;transition-duration:.3s;',
    '  box-shadow:2px 2px 10px rgba(0,0,0,.13);overflow:hidden}',
    '#sfx-switch .sfx-speaker{',
    '  width:100%;height:100%;display:flex;align-items:center;justify-content:center;',
    '  z-index:2;transition-duration:.3s}',
    '#sfx-switch .sfx-speaker svg{width:18px;height:18px}',
    '#sfx-switch .sfx-mute-speaker{',
    '  position:absolute;width:100%;height:100%;display:flex;align-items:center;justify-content:center;',
    '  opacity:0;z-index:3;transition-duration:.3s}',
    '#sfx-switch .sfx-mute-speaker svg{width:18px;height:18px}',
    '#sfx-switch .sfx-checkboxInput:checked + .sfx-toggleSwitch .sfx-speaker{opacity:0;transition-duration:.3s}',
    '#sfx-switch .sfx-checkboxInput:checked + .sfx-toggleSwitch .sfx-mute-speaker{opacity:1;transition-duration:.3s}',
    '#sfx-switch .sfx-checkboxInput:active + .sfx-toggleSwitch{transform:scale(.7)}',
    '#sfx-switch .sfx-checkboxInput:hover + .sfx-toggleSwitch{background-color:rgb(61,61,61)}'
  ].join('\n');

  function makeSwitch() {
    if (document.getElementById('sfx-switch')) return;

    /* 样式注入一次，不碰 style.css */
    if (!document.getElementById('sfx-switch-style')) {
      var st = document.createElement('style');
      st.id = 'sfx-switch-style';
      st.textContent = SWITCH_CSS;
      (document.head || document.documentElement).appendChild(st);
    }

    var wrap = document.createElement('div');
    wrap.id = 'sfx-switch';
    wrap.innerHTML = [
      '<input type="checkbox" id="sfx-checkboxInput" class="sfx-checkboxInput">',
      '<label for="sfx-checkboxInput" class="sfx-toggleSwitch">',
      '<div class="sfx-speaker"><svg xmlns="http://www.w3.org/2000/svg" version="1.0" viewBox="0 0 75 75">',
      '<path d="M39.389,13.769 L22.235,28.606 L6,28.606 L6,47.699 L21.989,47.699 L39.389,62.75 L39.389,13.769z" style="stroke:#fff;stroke-width:5;stroke-linejoin:round;fill:#fff;"></path>',
      '<path d="M48,27.6a19.5,19.5 0 0 1 0,21.4M55.1,20.5a30,30 0 0 1 0,35.6M61.6,14a38.8,38.8 0 0 1 0,48.6" style="fill:none;stroke:#fff;stroke-width:5;stroke-linecap:round"></path>',
      '</svg></div>',
      '<div class="sfx-mute-speaker"><svg version="1.0" viewBox="0 0 75 75" stroke="#fff" stroke-width="5">',
      '<path d="m39,14-17,15H6V48H22l17,15z" fill="#fff" stroke-linejoin="round"></path>',
      '<path d="m49,26 20,24m0-24-20,24" fill="#fff" stroke-linecap="round"></path>',
      '</svg></div>',
      '</label>'
    ].join('');

    (document.body || document.documentElement).appendChild(wrap);
    checkbox = wrap.querySelector('#sfx-checkboxInput');
    checkbox.addEventListener('change', function () {
      unlock();
      enabled = !checkbox.checked;     /* 勾上=静音 */
      saveEnabled(enabled);
      paintSwitch();
      if (enabled) { window.Sound.click(); }              /* 开的时候给一声反馈 */
      else { stop('click', 0); stop('tear', 0); stop('burn', 0); }
    });
    paintSwitch();   /* 用 localStorage 读出来的状态初始化勾选 */
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', makeSwitch);
  } else {
    makeSwitch();
  }
})();
