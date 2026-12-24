/* ============================================================
   Comic Personal Site — 交互脚本
   1. 移动端导航
   2. 入场滚动动画
   3. 技能条动画
   4. 作品集筛选
   5. 页脚年份
   ============================================================ */
(function () {
  'use strict';

  /* ---------- 1. 移动端导航 ---------- */
  var toggle = document.querySelector('.nav-toggle');
  var navLinks = document.querySelector('.nav-links');

  if (toggle && navLinks) {
    toggle.addEventListener('click', function () {
      var open = navLinks.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    // 点击链接后收起菜单
    navLinks.addEventListener('click', function (e) {
      if (e.target.tagName === 'A' && navLinks.classList.contains('is-open')) {
        navLinks.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });

    // Esc 关闭
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && navLinks.classList.contains('is-open')) {
        navLinks.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
  }

  /* ---------- 2. 入场动画 ---------- */
  var revealEls = document.querySelectorAll('.reveal');

  if ('IntersectionObserver' in window && revealEls.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    // 老浏览器直接显示
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- 3. 技能条动画 ---------- */
  var bars = document.querySelectorAll('.skill__bar');

  function fillBar(bar) {
    var target = bar.getAttribute('data-level') || '0';
    bar.style.width = target + '%';
  }

  if (bars.length) {
    if ('IntersectionObserver' in window) {
      var barIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            fillBar(entry.target);
            barIO.unobserve(entry.target);
          }
        });
      }, { threshold: 0.4 });
      bars.forEach(function (bar) { barIO.observe(bar); });
    } else {
      bars.forEach(fillBar);
    }
  }

  /* ---------- 4. 作品集筛选 ---------- */
  var filterBtns = document.querySelectorAll('.filter-btn');
  var cards = document.querySelectorAll('[data-category]');

  if (filterBtns.length && cards.length) {
    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var filter = btn.getAttribute('data-filter');

        filterBtns.forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
          b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        });

        var visibleCount = 0;
        cards.forEach(function (card) {
          var match = filter === 'all' || card.getAttribute('data-category') === filter;
          card.classList.toggle('is-hidden', !match);
          if (match) {
            visibleCount++;
            // 重新触发入场动画
            card.classList.remove('is-visible');
            // 强制重排后再加回
            void card.offsetWidth;
            card.classList.add('is-visible');
          }
        });

        // 无结果提示
        var empty = document.getElementById('filter-empty');
        if (empty) {
          empty.hidden = visibleCount > 0;
        }
      });
    });
  }

  /* ---------- 5. 页脚年份 ---------- */
  var yearEls = document.querySelectorAll('[data-current-year]');
  var year = new Date().getFullYear();
  yearEls.forEach(function (el) { el.textContent = String(year); });
})();
