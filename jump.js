/* ============================================================
   门厅按钮：鼠标悬停时，文字一个字一个字轮流跳起来
   ------------------------------------------------------------
   浏览器没法单独给「一个字」做动画——`text` 是一整段，
   要逐字动，就必须先把每个字包进自己的 <span>。
   这个文件只干这一件事：把按钮里的文字拆成一个个 span，
   并给每个 span 编个号（--i：第几个字）。

   真正的跳动写在 style.css 的 .btn-lobby:hover .jump-char 里，
   用 animation-delay: calc(var(--i) * 110ms) 把它们错开，
   一错开就成了「波浪」，而不是整排一起蹦。

   要加给别的按钮：给它加一个 data-jump 属性即可。
   ============================================================ */
(function () {
  'use strict';

  var SELECTOR = '.btn-lobby, [data-jump]';

  function splitButton(btn) {
    /* 只处理「里面全是纯文字」的按钮。
       如果按钮里已经有图标或别的元素，硬拆会把它们弄丢，直接跳过 */
    if (btn.dataset.jumpReady === '1') return;
    if (btn.children.length > 0) return;

    var text = btn.textContent;
    if (!text || !text.trim()) return;

    /* 拆之前先留一份原文给读屏软件：
       一个字一个 span 会让部分读屏器把按钮念成「留 着 寄 给」，加 aria-label 就不会 */
    if (!btn.getAttribute('aria-label')) {
      btn.setAttribute('aria-label', text);
    }

    var frag = document.createDocumentFragment();
    var index = 0;

    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);

      /* 空格不包 span，原样留着，免得行内多出一层盒子的宽度 */
      if (ch === ' ') {
        frag.appendChild(document.createTextNode(ch));
        continue;
      }

      var span = document.createElement('span');
      span.className = 'jump-char';
      span.textContent = ch;
      span.style.setProperty('--i', String(index));
      frag.appendChild(span);
      index++;
    }

    btn.textContent = '';        /* 清空后放进拆好的字 */
    btn.appendChild(frag);
    btn.dataset.jumpReady = '1';
  }

  function init() {
    var list = document.querySelectorAll(SELECTOR);
    for (var i = 0; i < list.length; i++) splitButton(list[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
