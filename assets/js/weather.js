/* ============================================================
   黄益智 · Easy — 天气与问候
   进入网站时主动问好，并显示今日天气（数据源：Open-Meteo，免 key）
   - 10 分钟本地缓存，失败自动降级，绝不影响页面其它功能
   - 默认定位：杭州（浙江理工大学）
   ============================================================ */
(function () {
  'use strict';

  var LOCATION = { name: '杭州', latitude: 30.2636, longitude: 120.1405 };
  var CACHE_KEY = 'easy.weather.v1';
  var CACHE_TTL = 10 * 60 * 1000;
  var API = 'https://api.open-meteo.com/v1/forecast';

  /* WMO 天气代码 → 中文 + 图标（与 Open-Meteo 官方说明对应） */
  var WMO = {
    0: ['晴', '☀️'],
    1: ['晴间多云', '🌤️'],
    2: ['多云', '⛅'],
    3: ['阴', '☁️'],
    45: ['有雾', '🌫️'],
    48: ['雾凇', '🌫️'],
    51: ['小毛毛雨', '🌦️'],
    53: ['毛毛雨', '🌦️'],
    55: ['大毛毛雨', '🌦️'],
    56: ['冻毛毛雨', '🌧️'],
    57: ['强冻毛毛雨', '🌧️'],
    61: ['小雨', '🌧️'],
    63: ['中雨', '🌧️'],
    65: ['大雨', '🌧️'],
    66: ['冻雨', '🌧️'],
    67: ['强冻雨', '🌧️'],
    71: ['小雪', '🌨️'],
    73: ['中雪', '🌨️'],
    75: ['大雪', '🌨️'],
    77: ['雪粒', '🌨️'],
    80: ['小阵雨', '🌦️'],
    81: ['阵雨', '🌦️'],
    82: ['强阵雨', '⛈️'],
    85: ['小阵雪', '🌨️'],
    86: ['阵雪', '🌨️'],
    95: ['雷阵雨', '⛈️'],
    96: ['雷阵雨伴冰雹', '⛈️'],
    99: ['强雷暴伴冰雹', '⛈️']
  };

  function describe(code, isDay) {
    var hit = WMO[code] || ['未知', '❓'];
    var text = hit[0];
    var icon = hit[1];
    if (isDay === 0 || isDay === false) {
      if (code === 0) icon = '🌙';
      else if (code === 1) icon = '☾';
    }
    return { text: text, icon: icon };
  }

  var WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  /* ---------- 缓存 ---------- */
  function readCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || !obj.data || !obj.at) return null;
      return obj;
    } catch (e) { return null; }
  }

  function writeCache(data) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: data }));
    } catch (e) { /* 隐私模式禁写时忽略 */ }
  }

  /* ---------- 拉取天气 ---------- */
  function fetchWeather() {
    var cache = readCache();
    if (cache && Date.now() - cache.at < CACHE_TTL) {
      return Promise.resolve({ data: cache.data, stale: false });
    }

    var params = [
      'latitude=' + LOCATION.latitude,
      'longitude=' + LOCATION.longitude,
      'current=temperature_2m,apparent_temperature,is_day,weather_code,relative_humidity_2m,wind_speed_10m',
      'daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      'timezone=Asia%2FShanghai',
      'forecast_days=3'
    ].join('&');

    var controller = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 8000);

    return fetch(API + '?' + params, { signal: controller ? controller.signal : undefined })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (raw) {
        if (!raw || !raw.current || !raw.daily || !raw.daily.time || !raw.daily.time.length) {
          throw new Error('返回结构不符');
        }
        var c = raw.current;
        var d = raw.daily;
        var current = {
          temp: c.temperature_2m,
          feel: c.apparent_temperature,
          isDay: c.is_day === 1,
          code: c.weather_code,
          text: describe(c.weather_code, c.is_day).text,
          icon: describe(c.weather_code, c.is_day).icon,
          humidity: c.relative_humidity_2m,
          wind: c.wind_speed_10m
        };
        var daily = d.time.map(function (date, i) {
          return {
            date: date,
            text: describe(d.weather_code[i], 1).text,
            icon: describe(d.weather_code[i], 1).icon,
            max: d.temperature_2m_max ? d.temperature_2m_max[i] : null,
            min: d.temperature_2m_min ? d.temperature_2m_min[i] : null,
            rain: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null
          };
        });
        var data = { current: current, daily: daily, location: LOCATION.name };
        writeCache(data);
        return { data: data, stale: false };
      })
      .catch(function (err) {
        // 有旧缓存就用旧数据，并标记陈旧
        if (cache) return { data: cache.data, stale: true, error: err.message };
        return { data: null, stale: false, error: err.message };
      })
      .then(function (result) {
        clearTimeout(timer);
        return result;
      });
  }

  /* ---------- 问候语 ---------- */
  function greetByHour(h) {
    if (h < 5) return '夜深了';
    if (h < 9) return '早上好';
    if (h < 12) return '上午好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    if (h < 23) return '晚上好';
    return '夜深了';
  }

  function advice(daily) {
    if (!daily || !daily.length) return '';
    var today = daily[0];
    var tips = [];
    if (today.rain != null && today.rain >= 50) tips.push('降水概率 ' + Math.round(today.rain) + '%，出门记得带伞');
    if (today.max != null && today.max <= 10) tips.push('气温偏低，注意保暖');
    else if (today.max != null && today.max >= 32) tips.push('天气炎热，注意防暑补水');
    return tips.join('；');
  }

  function degree(v) {
    return v == null ? '--' : Math.round(v) + '°C';
  }

  /* ---------- 工具 ---------- */
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* ---------- 问候浮层 ---------- */
  function showGreeting(result) {
    var now = new Date();
    var h = now.getHours();
    var box = el('aside', 'greet');
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');

    var weatherLine = '';
    var tip = '';
    if (result.data) {
      var c = result.data.current;
      var today = result.data.daily[0];
      weatherLine =
        esc(result.data.location) + ' · ' + esc(c.icon) + ' ' + esc(c.text) +
        ' ' + degree(c.temp) + '（体感 ' + degree(c.feel) + '）';
      if (today) {
        weatherLine += ' · 今日 ' + degree(today.min) + '~' + degree(today.max);
      }
      tip = advice(result.data.daily);
      if (result.stale) weatherLine += ' · 缓存';
    } else {
      weatherLine = '天气暂时获取不到，稍后再试';
    }

    var dateText = (now.getMonth() + 1) + ' 月 ' + now.getDate() + ' 日 ' + WEEK_CN[now.getDay()];

    box.innerHTML =
      '<button class="greet__close" type="button" aria-label="关闭问候">×</button>' +
      '<div class="greet__top"><span class="hud-label">incoming transmission</span></div>' +
      '<h2 class="greet__title">' + esc(greetByHour(h)) + '，Easy</h2>' +
      '<p class="greet__date">' + esc(dateText) + '</p>' +
      '<p class="greet__weather">' + weatherLine + '</p>' +
      (tip ? '<p class="greet__tip">' + esc(tip) + '</p>' : '') +
      '<div class="greet__bar"><span></span></div>';

    document.body.appendChild(box);
    requestAnimationFrame(function () { box.classList.add('is-open'); });

    var closing = false;
    function close() {
      if (closing) return;
      closing = true;
      box.classList.remove('is-open');
      box.classList.add('is-closing');
      setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 320);
    }

    box.querySelector('.greet__close').addEventListener('click', close);
    setTimeout(close, 9000);
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); }
    });
  }

  /* ---------- 天气胶囊（固定左下角，可展开 3 天预报） ---------- */
  function mountWidget(result) {
    var wrap = el('div', 'wx');
    var btn = el('button', 'wx__btn');
    btn.type = 'button';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', '查看今日天气与未来三天预报');

    var panel = el('div', 'wx__panel');
    panel.hidden = true;

    if (result.data) {
      var c = result.data.current;
      btn.innerHTML =
        '<span class="wx__icon" aria-hidden="true">' + esc(c.icon) + '</span>' +
        '<span class="wx__text"><strong>' + esc(c.text) + ' ' + degree(c.temp) + '</strong>' +
        '<em>' + esc(result.data.location) + (result.stale ? ' · 缓存' : '') + '</em></span>' +
        '<span class="wx__caret" aria-hidden="true">▾</span>';

      var days = result.data.daily.map(function (d, i) {
        var date = new Date(d.date + 'T00:00:00');
        var label = i === 0 ? '今天' : WEEK_CN[date.getDay()];
        return '<li><span class="wx-day">' + esc(label) + '</span>' +
          '<span class="wx-ico" aria-hidden="true">' + esc(d.icon) + '</span>' +
          '<span class="wx-range">' + degree(d.min) + ' / ' + degree(d.max) + '</span>' +
          '<span class="wx-rain">' + (d.rain == null ? '' : Math.round(d.rain) + '%') + '</span></li>';
      }).join('');

      var tip = advice(result.data.daily);
      panel.innerHTML =
        '<div class="wx__head"><span class="hud-label">weather station</span>' +
        '<span class="wx__src">Open-Meteo</span></div>' +
        '<div class="wx__now"><span class="wx__now-icon" aria-hidden="true">' + esc(c.icon) + '</span>' +
        '<div><strong>' + degree(c.temp) + '</strong>' +
        '<p>' + esc(c.text) + ' · 体感 ' + degree(c.feel) + '</p></div></div>' +
        '<ul class="wx__days">' + days + '</ul>' +
        '<p class="wx__meta">湿度 ' + (c.humidity == null ? '--' : c.humidity + '%') +
        ' · 风速 ' + (c.wind == null ? '--' : c.wind + ' km/h') + '</p>' +
        (tip ? '<p class="wx__tip">' + esc(tip) + '</p>' : '') +
        '<p class="wx__meta">数据来自 Open-Meteo · 每 10 分钟刷新</p>';
    } else {
      btn.innerHTML =
        '<span class="wx__icon" aria-hidden="true">🌐</span>' +
        '<span class="wx__text"><strong>天气不可用</strong><em>点击重试</em></span>';
      btn.title = result.error || '天气数据获取失败';
      panel.innerHTML =
        '<div class="wx__head"><span class="hud-label">weather station</span></div>' +
        '<p class="wx__meta">暂时获取不到天气数据，不影响页面其它功能。</p>';
    }

    btn.addEventListener('click', function () {
      var open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      wrap.classList.toggle('is-open', open);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) {
        panel.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        wrap.classList.remove('is-open');
      }
    });

    document.addEventListener('click', function (e) {
      if (!panel.hidden && !wrap.contains(e.target)) {
        panel.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
        wrap.classList.remove('is-open');
      }
    });

    wrap.appendChild(btn);
    wrap.appendChild(panel);
    document.body.appendChild(wrap);
  }

  /* ---------- 入口 ---------- */
  fetchWeather().then(function (result) {
    mountWidget(result);

    // 同一个标签页里 20 分钟内不重复弹问候，避免站内翻页时反复打扰
    var last = 0;
    try { last = Number(sessionStorage.getItem('easy.greet.at')) || 0; } catch (e) { last = 0; }
    if (Date.now() - last > 20 * 60 * 1000) {
      showGreeting(result);
      try { sessionStorage.setItem('easy.greet.at', String(Date.now())); } catch (e) { /* ignore */ }
    }
  });
})();
