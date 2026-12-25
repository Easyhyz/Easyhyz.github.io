/* ============================================================
   黄益智 · Easy — 交互脚本
   1. 移动端导航
   2. 入场滚动动画
   3. 技能条动画
   4. 作品集筛选
   5. 页脚年份
   6. 星空画布（星点 + 闪烁 + 流星）
   7. 复制 QQ / 微信号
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

  /* ---------- 6. 星空画布 ---------- */
  var canvas = document.getElementById('stars');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (canvas && canvas.getContext) {
    var ctx = canvas.getContext('2d');
    var stars = [];
    var shooting = [];
    var w = 0;
    var h = 0;
    var rafId = 0;

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function seedStars() {
      stars = [];
      /* 繁星：按面积铺满，约每 2600px² 一颗，手机上也有 240+ 颗 */
      var count = Math.max(240, Math.round((w * h) / 2600));
      for (var i = 0; i < count; i++) {
        var roll = Math.random();
        var isBig = roll > 0.95;
        var isMid = roll > 0.78;
        stars.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: isBig ? Math.random() * 1.6 + 1.6 : (isMid ? Math.random() * 0.9 + 0.85 : Math.random() * 0.75 + 0.4),
          base: Math.random() * 0.5 + 0.35,
          phase: Math.random() * Math.PI * 2,
          speed: Math.random() * 0.9 + 0.25,
          /* 少数亮星带十字芒与光晕 */
          flare: isBig,
          hue: Math.random() < 0.14 ? '255, 90, 110' : (Math.random() < 0.3 ? '120, 220, 255' : '224, 234, 255')
        });
      }
    }

    function spawnShooting() {
      shooting.push({
        x: Math.random() * w * 0.9,
        y: Math.random() * h * 0.35,
        len: Math.random() * 120 + 90,
        ang: Math.PI * 0.24 + Math.random() * 0.14,
        life: 1,
        decay: 0.012 + Math.random() * 0.012,
        speed: 520 + Math.random() * 260
      });
    }

    function draw(now) {
      ctx.clearRect(0, 0, w, h);
      var t = now / 1000;

      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        var a = s.base + Math.sin(t * s.speed + s.phase) * 0.28;
        if (a < 0.08) a = 0.08;
        var color = 'rgba(' + s.hue + ',' + a.toFixed(3) + ')';
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();

        if (s.flare) {
          /* 十字星芒 + 柔和光晕，让亮星更像「星」而不是圆点 */
          ctx.save();
          ctx.globalAlpha = Math.min(1, a * 0.9);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          var len = s.r * (2.6 + Math.sin(t * s.speed * 0.7 + s.phase) * 0.8);
          ctx.beginPath();
          ctx.moveTo(s.x - len, s.y);
          ctx.lineTo(s.x + len, s.y);
          ctx.moveTo(s.x, s.y - len);
          ctx.lineTo(s.x, s.y + len);
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.globalAlpha = Math.min(0.35, a * 0.35);
          var g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 4.5);
          g.addColorStop(0, 'rgba(' + s.hue + ',0.9)');
          g.addColorStop(1, 'rgba(' + s.hue + ',0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r * 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      if (!reduced) {
        if (shooting.length < 4 && Math.random() < 0.009) spawnShooting();
        for (var j = shooting.length - 1; j >= 0; j--) {
          var sh = shooting[j];
          var dx = Math.cos(sh.ang);
          var dy = Math.sin(sh.ang);
          var grad = ctx.createLinearGradient(sh.x, sh.y, sh.x - dx * sh.len, sh.y - dy * sh.len);
          grad.addColorStop(0, 'rgba(255, 255, 255, ' + sh.life.toFixed(3) + ')');
          grad.addColorStop(1, 'rgba(255, 42, 69, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(sh.x, sh.y);
          ctx.lineTo(sh.x - dx * sh.len, sh.y - dy * sh.len);
          ctx.stroke();
          sh.x += dx * sh.speed * 0.016;
          sh.y += dy * sh.speed * 0.016;
          sh.life -= sh.decay;
          if (sh.life <= 0) shooting.splice(j, 1);
        }
      }

      if (!reduced) rafId = requestAnimationFrame(draw);
    }

    function start() {
      cancelAnimationFrame(rafId);
      resize();
      seedStars();
      draw(performance.now());
    }

    start();
    window.addEventListener('resize', function () {
      resize();
      seedStars();
      if (reduced) draw(performance.now());
    });
  }

  /* ---------- 7. 复制联系方式 ---------- */
  var copyBtns = document.querySelectorAll('[data-copy]');
  copyBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = document.querySelector(btn.getAttribute('data-copy'));
      if (!target) return;
      var text = target.textContent.trim();
      var done = function () {
        var old = btn.textContent;
        btn.textContent = '已复制';
        btn.classList.add('is-copied');
        setTimeout(function () {
          btn.textContent = old;
          btn.classList.remove('is-copied');
        }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
      } else {
        fallbackCopy(text, done);
      }
    });
  });

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }
})();
