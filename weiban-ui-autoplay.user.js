// ==UserScript==
// @name         安全微伴 · 页面点击版自动学习
// @namespace    local.weiban.ui.autoplay
// @version      1.2.6
// @description  只通过页面点击/滚动自动学习安全微伴课程：不调用接口、视频默认 6 倍速自动播放、动画停止后等 3 秒、课程间等 5 秒、人工验证码暂停、异常提示立即停止。
// @author       local
// @match        https://weiban.mycourse.cn/*
// @match        https://mcwk.mycourse.cn/*
// @match        https://wkzy.mycourse.cn/*
// @match        https://moon.mycourse.cn/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // ───────────────────────────────────────────────────────────
  // 基本配置（要更保守可把时间继续调大）
  // ───────────────────────────────────────────────────────────
  const CONFIG = {
    // 页面动画停止后，再等 3 秒就继续（不再固定等 15~38 秒）
    postAnimationWaitMs: 3000,
    animationQuietMs: 600,
    animationSettleTimeoutMs: 6000,
    clickPauseMinMs: 250,
    clickPauseMaxMs: 600,
    courseGapMinMs: 5000,
    courseGapMaxMs: 5000,
    longBreakEvery: 0,
    longBreakMinMs: 0,
    longBreakMaxMs: 0,
    // 视频默认 6 倍速播放（只改播放速度，不改进度条、不跳时间）
    videoPlaybackRate: 6,
    maxCourseMinutes: 180,
    manualVideoWaitMs: 30 * 60 * 1000,
  };

  const HOST = location.hostname.toLowerCase();
  const IS_WEIBAN = HOST === 'weiban.mycourse.cn';
  const IS_COURSE_DOMAIN = /(^|\.)mycourse\.cn$/.test(HOST) && !IS_WEIBAN;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  const rand = (min, max) => min + Math.random() * (max - min);
  const randInt = (min, max) => Math.floor(rand(min, max + 1));
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const cleanText = (value) => String(value || '').replace(/\s+/g, ' ').trim();

  if (!IS_WEIBAN && !IS_COURSE_DOMAIN) return;

  // ───────────────────────────────────────────────────────────
  // DOM 工具
  // ───────────────────────────────────────────────────────────
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      const style = win.getComputedStyle(el);
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        style.visibility !== 'collapse' &&
        Number(style.opacity) !== 0
      );
    } catch {
      return false;
    }
  }

  function visibleAll(selector, root = document) {
    try {
      return [...root.querySelectorAll(selector)].filter(isVisible);
    } catch {
      return [];
    }
  }

  function firstVisible(selector, root = document) {
    return visibleAll(selector, root)[0] || null;
  }

  function isDisabled(el) {
    if (!el) return true;
    if (el.disabled) return true;
    if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return true;
    return /\bdisabled\b/.test(String(el.className || ''));
  }

  function dispatchMouseSequence(el) {
    const doc = el.ownerDocument || document;
    const win = doc.defaultView || window;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    const rect = el.getBoundingClientRect();
    const clientX = rect.left + rect.width * rand(0.34, 0.66);
    const clientY = rect.top + rect.height * rand(0.34, 0.66);
    const base = {
      bubbles: true,
      cancelable: true,
      view: win,
      clientX,
      clientY,
      screenX: win.screenX + clientX,
      screenY: win.screenY + clientY,
      button: 0,
    };

    try {
      if (win.PointerEvent) {
        el.dispatchEvent(new win.PointerEvent('pointerover', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      }
      el.dispatchEvent(new win.MouseEvent('mouseover', base));
      if (win.PointerEvent) {
        el.dispatchEvent(new win.PointerEvent('pointermove', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      }
      el.dispatchEvent(new win.MouseEvent('mousemove', base));
    } catch {}

    // 返回 Promise：在真正的 el.click() 触发后才 resolve，调用方不会提前进入下一步
    return new Promise((resolve) => {
      setTimeout(() => {
        try {
          if (win.PointerEvent) {
            el.dispatchEvent(new win.PointerEvent('pointerdown', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 1 }));
          }
          el.dispatchEvent(new win.MouseEvent('mousedown', { ...base, buttons: 1 }));
        } catch {}
      }, randInt(70, 160));

      setTimeout(() => {
        try {
          if (win.PointerEvent) {
            el.dispatchEvent(new win.PointerEvent('pointerup', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0 }));
          }
          el.dispatchEvent(new win.MouseEvent('mouseup', { ...base, buttons: 0 }));
        } catch {}
      }, randInt(170, 300));

      setTimeout(() => {
        try {
          el.click();
        } catch {}
        resolve();
      }, randInt(320, 460));
    });
  }

  async function humanClick(el, label = '') {
    if (!el) throw new Error('要点击的元素不存在');
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    await sleep(randInt(350, 800));
    await dispatchMouseSequence(el);
    await sleep(randInt(350, 650));
    if (label) console.log('[微伴UI] 点击：' + label);
  }

  async function moveMouseSynthetically(targetDoc = document) {
    try {
      const win = targetDoc.defaultView || window;
      const x = win.innerWidth * rand(0.25, 0.75);
      const y = win.innerHeight * rand(0.25, 0.75);
      const evt = new win.MouseEvent('mousemove', {
        bubbles: true,
        cancelable: true,
        view: win,
        clientX: x,
        clientY: y,
        screenX: win.screenX + x,
        screenY: win.screenY + y,
      });
      (targetDoc.elementFromPoint(x, y) || targetDoc.documentElement).dispatchEvent(evt);
    } catch {}
  }

  function isCaptchaVisibleInDoc(doc) {
    try {
      const win = doc.defaultView;
      if (!win) return false;
      const visible = (el) => {
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return false;
        const style = win.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0;
      };

      // 关键：不能只看元素“存在且非 display:none”。
      // 平台可能在顶层页面预加载/遗留验证码容器，而用户实际只看到课程 iframe。
      // 这里要求验证码中心点确实位于最上层（elementFromPoint 命中它或它的子元素），
      // 才认为用户现在能看到并手动完成验证码。
      const isTopmostAt = (el, rect) => {
        const points = [
          [0.5, 0.5],
          [0.35, 0.35],
          [0.65, 0.65],
        ];
        for (const [rx, ry] of points) {
          const x = rect.left + rect.width * rx;
          const y = rect.top + rect.height * ry;
          if (x < 0 || y < 0 || x > win.innerWidth || y > win.innerHeight) continue;
          let topEl = null;
          try {
            topEl = doc.elementFromPoint(x, y);
          } catch {}
          if (!topEl) continue;
          if (topEl === el || el.contains(topEl) || topEl.contains(el)) return true;
        }
        return false;
      };

      const candidates = [...doc.querySelectorAll(
        '#tCaptchaDyContent, #tcaptcha_transform_dy, .tencent-captcha-dy__warp, ' +
          '.tencent-captcha-dy__full-header-wrap, iframe[src*="captcha"], iframe[src*="turing"]'
      )];

      for (const el of candidates) {
        if (!visible(el)) continue;
        const rect = el.getBoundingClientRect();
        // 真正的验证码弹层/iframe 通常是有一定面积的；过滤预加载的小节点
        const isCaptchaIframe = el.tagName === 'IFRAME';
        if (!isCaptchaIframe && (rect.width < 180 || rect.height < 80)) continue;
        // 必须与当前视口相交
        if (
          rect.bottom <= 0 ||
          rect.right <= 0 ||
          rect.top >= win.innerHeight ||
          rect.left >= win.innerWidth
        ) {
          continue;
        }
        if (!isTopmostAt(el, rect)) continue;
        // 进一步确认页面上存在验证码提示文字
        const text = doc.body ? doc.body.innerText || '' : '';
        if (/拖动下方拼图完成验证|安全验证|请完成验证/.test(text)) return true;
      }

      return false;
    } catch {
      return false;
    }
  }

  function bodyHasAbnormalText(doc) {
    try {
      const text = doc.body ? doc.body.innerText.slice(0, 6000) : '';
      return /系统检测到你的学习行为异常|账号将暂停学习|学习行为异常.*暂停/.test(text) ||
        /Status:\s*701\b|请求失败!\s*Status:\s*701/i.test(text);
    } catch {
      return false;
    }
  }

  function getAccessibleDocs(rootWin = window, depth = 0) {
    const docs = [];
    try {
      if (rootWin.document) docs.push({ win: rootWin, doc: rootWin.document });
    } catch {
      return docs;
    }
    if (depth >= 2) return docs;
    let count = 0;
    try {
      count = rootWin.frames.length;
    } catch {}
    for (let i = 0; i < count; i++) {
      try {
        const child = rootWin.frames[i];
        if (child && child.document) docs.push(...getAccessibleDocs(child, depth + 1));
      } catch {}
    }
    return docs;
  }

  // ───────────────────────────────────────────────────────────
  // 小浮层：状态显示 / iframe 内提示
  // ───────────────────────────────────────────────────────────
  function createShadowHost(cssText) {
    const host = document.createElement('div');
    host.style.cssText =
      'position:fixed;z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = cssText;
    shadow.appendChild(style);
    document.documentElement.appendChild(host);
    return { host, shadow };
  }

  function createWeibanPanel(onToggle, onReset) {
    const { host, shadow } = createShadowHost(`
      :host { all: initial; }
      .panel {
        pointer-events: auto;
        width: 310px;
        box-sizing: border-box;
        padding: 12px 13px 11px;
        border-radius: 14px;
        background: #111827;
        color: #f9fafb;
        box-shadow: 0 12px 36px rgba(0,0,0,.32);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        line-height: 1.5;
        border: 1px solid rgba(255,255,255,.12);
      }
      .title { display:flex; align-items:center; justify-content:space-between; font-weight:700; font-size:14px; margin-bottom:6px; }
      .status { min-height:42px; color:#d1d5db; word-break:break-word; }
      .row { display:flex; gap:8px; margin-top:10px; }
      button {
        border:0; border-radius:8px; padding:8px 12px; font-size:13px; font-weight:600;
        cursor:pointer; font-family:inherit;
      }
      #toggle { flex:1; background:#22c55e; color:#052e16; }
      #toggle.running { background:#f59e0b; color:#451a03; }
      #reset { background:#374151; color:#e5e7eb; }
      button:active { transform:translateY(1px); }
      .hint { margin-top:8px; font-size:11px; color:#9ca3af; }
    `);
    host.style.right = '16px';
    host.style.bottom = '16px';
    host.id = 'wb-ui-helper-panel';

    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.innerHTML = `
      <div class="title"><span>安全微伴 · 页面点击版</span></div>
      <div class="status" id="status">正在初始化…</div>
      <div class="row">
        <button id="toggle" type="button">开始刷课</button>
        <button id="reset" type="button">重置</button>
      </div>
      <div class="hint">登录/拼图请手动完成；窗口保持前台。</div>
    `;
    shadow.appendChild(panel);

    const statusEl = panel.querySelector('#status');
    const toggleBtn = panel.querySelector('#toggle');
    toggleBtn.addEventListener('click', () => onToggle());
    panel.querySelector('#reset').addEventListener('click', () => onReset());

    return {
      host,
      setStatus(text) {
        statusEl.textContent = text;
      },
      setRunning(running) {
        toggleBtn.classList.toggle('running', running);
        toggleBtn.textContent = running ? '暂停刷课' : '开始刷课';
      },
    };
  }

  function createCourseBubble() {
    const { host, shadow } = createShadowHost(`
      :host { all: initial; }
      .bubble {
        pointer-events: none;
        max-width: 760px;
        box-sizing: border-box;
        padding: 8px 14px;
        border-radius: 999px;
        background: rgba(17,24,39,.92);
        color: #f9fafb;
        box-shadow: 0 6px 22px rgba(0,0,0,.25);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        line-height: 1.4;
        text-align: center;
        border: 1px solid rgba(255,255,255,.14);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .bubble.warn { background: rgba(146,64,14,.95); }
      .bubble.ok { background: rgba(6,95,70,.95); }
      .bubble.err { background: rgba(127,29,29,.96); }
    `);
    host.style.top = '10px';
    host.style.left = '50%';
    host.style.transform = 'translateX(-50%)';
    host.style.maxWidth = '90vw';

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = '安全微伴页面点击版已加载';
    shadow.appendChild(bubble);
    host.style.display = 'none';

    return {
      host,
      set(text, tone = '') {
        bubble.textContent = text;
        bubble.className = 'bubble' + (tone ? ' ' + tone : '');
        host.style.display = 'block';
      },
      hide() {
        host.style.display = 'none';
      },
    };
  }

  // ═══════════════════════════════════════════════════════════
  // 1) weiban.mycourse.cn：课程列表 + 父页面调度
  // ═══════════════════════════════════════════════════════════
  if (IS_WEIBAN) {
    initWeibanPage();
  }

  function initWeibanPage() {
    const RUN_KEY = 'WEIBAN_UI_RUN_V1';
    const ATTEMPT_KEY = 'WEIBAN_UI_ATTEMPTED_V1';
    const PROJECT_KEY = 'WEIBAN_UI_PROJECT_V1';
    const COMPLETED_KEY = 'WEIBAN_UI_COMPLETED_V1';
    const COOLDOWN_KEY = 'WEIBAN_UI_COOLDOWN_V1';

    const safeParse = (raw, fallback) => {
      try {
        const value = JSON.parse(raw);
        return value ?? fallback;
      } catch {
        return fallback;
      }
    };

    const S = {
      running: sessionStorage.getItem(RUN_KEY) === '1',
      phase: 'idle', // idle | scan | waitingCourse | returning | resting
      busy: false,
      attempted: new Set(safeParse(sessionStorage.getItem(ATTEMPT_KEY) || '[]', [])),
      currentCourse: '',
      phaseAt: Date.now(),
      doneAt: 0,
      cooldownUntil: Number(sessionStorage.getItem(COOLDOWN_KEY) || 0) || 0,
      completed: Number(sessionStorage.getItem(COMPLETED_KEY) || 0) || 0,
      project: safeParse(sessionStorage.getItem(PROJECT_KEY) || 'null', null),
      // 本轮结束后的去向：done = 正常完成计入累计；failed = 课件超时/异常，返回后跳过该课程
      pendingOutcome: 'done',
      lastReturnTry: 0,
      lastPing: 0,
      lastStatusAt: 0,
      childCaptcha: false,
      abnormal: false,
      panel: null,
    };

    // 从 hash 里保存 projectId / projectType，兼容 #@command:course 与 #/course 两种入口
    (function captureProjectFromUrl() {
      try {
        const hash = location.hash || '';
        const qIndex = hash.indexOf('?');
        if (qIndex < 0) return;
        const params = new URLSearchParams(hash.slice(qIndex + 1));
        const projectId = params.get('projectId');
        if (!projectId) return;
        const projectType = params.get('projectType') || 'special';
        const project = { projectId, projectType };
        if (JSON.stringify(project) !== JSON.stringify(S.project)) {
          S.project = project;
          sessionStorage.setItem(PROJECT_KEY, JSON.stringify(project));
        }
      } catch {}
    })();

    const listHash = () => {
      if (!S.project) return '#/course';
      return `#/course?projectId=${encodeURIComponent(S.project.projectId)}&projectType=${encodeURIComponent(S.project.projectType)}`;
    };

    const listUrl = () => location.origin + '/' + listHash();

    const isLoginPage = () => {
      if (/^#\/login/i.test(location.hash)) return true;
      const inputs = visibleAll('input');
      const text = cleanText(document.body ? document.body.innerText.slice(0, 1200) : '');
      return inputs.length > 0 && /登录|账号|密码/.test(text);
    };

    const isOnListRoute = () => /^#\/course(?:\?|$)/.test(location.hash || '');
    const isOnDetailRoute = () => /^#\/course\/detail/.test(location.hash || '');
    const isOnCommentRoute = () => /#\/wk\/comment/i.test(location.hash || '');
    const isOnCommandCourseRoute = () => /^#@?\/?command:course/i.test(location.hash || '') || /^#@command:course/i.test(location.hash || '');

    function courseListVisible() {
      return (
        visibleAll('.van-tab').some((el) => /课程|必修|选修|学习|考试/.test(cleanText(el.innerText))) &&
        true
      ) || visibleAll('.img-texts-item').length > 0;
    }

    function topCaptchaVisible() {
      return isCaptchaVisibleInDoc(document);
    }

    function topAbnormalDetected() {
      if (/access-denial/i.test(location.href) || /status=701\b/i.test(location.href)) return true;
      return bodyHasAbnormalText(document);
    }

    function setStatus(text) {
      S.lastStatusAt = Date.now();
      if (S.panel) S.panel.setStatus(text);
    }

    function syncPanel() {
      if (!S.panel) return;
      S.panel.setRunning(S.running);
    }

    function saveAttempted() {
      sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify([...S.attempted]));
    }

    // 运行期间尽量保持屏幕常亮，减少系统休眠导致页面定时器被节流
    let screenWakeLock = null;
    async function acquireWakeLock() {
      try {
        if (!S.running || screenWakeLock || !navigator.wakeLock) return;
        if (document.visibilityState !== 'visible') return;
        const lock = await navigator.wakeLock.request('screen');
        if (!S.running) {
          try { lock.release(); } catch {}
          return;
        }
        screenWakeLock = lock;
        lock.addEventListener('release', () => {
          if (screenWakeLock === lock) screenWakeLock = null;
        });
      } catch {}
    }
    function releaseWakeLock() {
      try {
        if (screenWakeLock) screenWakeLock.release();
      } catch {}
      screenWakeLock = null;
    }

    function hardStop(reason) {
      S.running = false;
      sessionStorage.setItem(RUN_KEY, '0');
      S.abnormal = true;
      releaseWakeLock();
      syncPanel();
      setStatus(reason);
      broadcastToCourseFrames({ type: 'WEIBAN_UI_STOP' });
    }

    function toggleRunning() {
      if (S.running) {
        S.running = false;
        sessionStorage.setItem(RUN_KEY, '0');
        releaseWakeLock();
        syncPanel();
        setStatus('已暂停。点击“开始刷课”继续。');
        broadcastToCourseFrames({ type: 'WEIBAN_UI_STOP' });
        return;
      }

      S.abnormal = false;
      S.running = true;
      sessionStorage.setItem(RUN_KEY, '1');
      syncPanel();
      acquireWakeLock();
      S.phase = 'idle';
      S.phaseAt = Date.now();

      if (!isOnListRoute() && !isOnDetailRoute() && !isOnCommentRoute()) {
        if (S.project) {
          location.hash = listHash();
        } else if (!isOnCommandCourseRoute()) {
          setStatus('请先打开某个项目的课程列表，再点击开始。');
          S.running = false;
          sessionStorage.setItem(RUN_KEY, '0');
          releaseWakeLock();
          syncPanel();
          return;
        }
      }

      setStatus('已开始，正在等待课程列表 / 登录完成…');
      // 如果暂停时正停留在课件页，立即通知课件继续；有可见验证码时等验证通过后再恢复
      if (!topCaptchaVisible()) {
        broadcastToCourseFrames({ type: 'WEIBAN_UI_RUN' });
      }
      setTimeout(tick, 500);
    }

    function resetProgress() {
      S.running = false;
      S.abnormal = false;
      sessionStorage.setItem(RUN_KEY, '0');
      S.attempted.clear();
      S.currentCourse = '';
      S.completed = 0;
      S.phase = 'idle';
      S.pendingOutcome = 'done';
      S.cooldownUntil = 0;
      releaseWakeLock();
      sessionStorage.removeItem(ATTEMPT_KEY);
      sessionStorage.removeItem(COMPLETED_KEY);
      sessionStorage.removeItem(COOLDOWN_KEY);
      syncPanel();
      setStatus('已重置进度。点击“开始刷课”重新扫描。');
      broadcastToCourseFrames({ type: 'WEIBAN_UI_STOP' });
    }

    function isCourseOrigin(origin) {
      try {
        const host = new URL(origin).hostname.toLowerCase();
        return /(^|\.)mycourse\.cn$/.test(host) && host !== 'weiban.mycourse.cn';
      } catch {
        return false;
      }
    }

    function courseIframes() {
      const out = [];
      for (const iframe of document.querySelectorAll('iframe')) {
        if (!iframe.src) continue;
        try {
          const url = new URL(iframe.src, location.href);
          if (isCourseOrigin(url.origin)) out.push({ iframe, url });
        } catch {}
      }
      return out;
    }

    function broadcastToCourseFrames(message) {
      for (const { iframe, url } of courseIframes()) {
        try {
          iframe.contentWindow.postMessage(message, url.origin);
        } catch {}
      }
    }

    function pingCourseFrames() {
      if (Date.now() - S.lastPing < 1800) return;
      S.lastPing = Date.now();
      broadcastToCourseFrames({ type: 'WEIBAN_UI_RUN' });
    }

    // 子页面（mcwk）通过 postMessage 与父页面通信
    window.addEventListener('message', (event) => {
      if (!isCourseOrigin(event.origin)) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'WEIBAN_UI_READY') {
        if (S.running) {
          try {
            event.source && event.source.postMessage({ type: 'WEIBAN_UI_RUN' }, event.origin);
          } catch {}
        }
        return;
      }

      if (data.type === 'WEIBAN_UI_CAPTCHA_START') {
        S.childCaptcha = true;
        setStatus('课件页出现安全验证：请到课件里手动完成拼图，脚本暂停中。');
        return;
      }

      if (data.type === 'WEIBAN_UI_CAPTCHA_END') {
        S.childCaptcha = false;
        setStatus('验证已通过，继续学习。');
        return;
      }

      if (data.type === 'WEIBAN_UI_STATUS') {
        if (S.running && data.text) setStatus(String(data.text));
        return;
      }

      if (data.type === 'WEIBAN_UI_ABNORMAL') {
        hardStop('课件页检测到“学习行为异常 / 701”，脚本已停止。');
        return;
      }

      // 课件端可能比父页面更早进入等待态（或父页面刚恢复运行），只要在运行中且不在返回/休息阶段就接受
      if (data.type === 'WEIBAN_UI_COURSE_DONE') {
        if (!S.running) return;
        if (S.phase === 'returning' || S.phase === 'resting') return;
        S.doneAt = Date.now();
        S.pendingOutcome = 'done';
        S.phase = 'returning';
        S.phaseAt = Date.now();
        setStatus(`《${S.currentCourse || '当前课程'}》学习完成，准备返回列表…`);
        return;
      }

      // 课件端超时/连续异常：不计入完成数，返回列表后跳过该课程继续下一门
      if (data.type === 'WEIBAN_UI_COURSE_FAILED') {
        if (!S.running) return;
        if (S.phase === 'returning' || S.phase === 'resting') return;
        S.doneAt = Date.now();
        S.pendingOutcome = 'failed';
        S.phase = 'returning';
        S.phaseAt = Date.now();
        setStatus(`《${S.currentCourse || '当前课程'}》未能自动完成（${cleanText(data.reason || '课件超时')}），跳过该课程…`);
        return;
      }
    });

    // 简化版 findNextCourse：全部通过 DOM 查找，不接触接口
    async function findNextCourseDom() {
      const tabs = visibleAll('.van-tab').filter((el) =>
        /课程|必修|选修|学习|考试/.test(cleanText(el.innerText))
      );

      for (const tab of tabs) {
        if (S.phase !== 'scan' || !S.running) return null;
        const tabText = cleanText(tab.innerText);
        if (/考试/.test(tabText)) continue;

        if (!tab.classList.contains('van-tab--active')) {
          setStatus(`切换标签：${tabText}`);
          await humanClick(tab, `标签 ${tabText}`);
          await sleep(randInt(1500, 2800));
        }

        // 等待标签数据渲染
        for (let w = 0; w < 12; w++) {
          if (visibleAll('.img-texts-item, .van-collapse-item, .van-list__finished-text').length) break;
          await sleep(500);
        }

        const pick = (root) => {
          const items = visibleAll('.img-texts-item:not(.passed)', root);
          for (const el of items) {
            const titleEl = el.querySelector('h5.title') || el.querySelector('.title');
            const name = cleanText(titleEl ? titleEl.textContent : el.textContent).slice(0, 120);
            if (!name || S.attempted.has(name)) continue;
            return { el, name };
          }
          return null;
        };

        // 平铺模式
        let picked = pick(document);
        if (picked) return picked;

        // 折叠分类模式
        const cats = visibleAll('.van-collapse-item');
        for (const cat of cats) {
          if (S.phase !== 'scan' || !S.running) return null;
          const title = cat.querySelector('.van-collapse-item__title');
          if (!title || !isVisible(title)) continue;
          const titleText = cleanText(title.innerText);
          const countMatch = titleText.match(/(\d+)\s*\/\s*(\d+)/);
          // 没有“已完成/总数”的折叠项一般是“学习目标”，跳过
          if (!countMatch) continue;
          if (Number(countMatch[1]) >= Number(countMatch[2])) continue;

          const content = cat.querySelector('.van-collapse-item__content');
          if (!content || !isVisible(content)) {
            setStatus(`展开分类：${titleText}`);
            await humanClick(title, `分类 ${titleText}`);
            await sleep(randInt(1600, 3000));
          }

          for (let w = 0; w < 12; w++) {
            picked = pick(cat);
            if (picked) return picked;
            await sleep(500);
          }
        }

        // 分页列表：轻轻向下滚一下，等待 van-list 加载
        const before = document.querySelectorAll('.img-texts-item').length;
        window.scrollBy({ top: 900, behavior: 'smooth' });
        await sleep(1800);
        if (document.querySelectorAll('.img-texts-item').length > before) {
          picked = pick(document);
          if (picked) return picked;
        }
      }

      return null;
    }

    function navToCourseList(reason = '') {
      if (Date.now() - S.lastReturnTry < 4500) return;
      S.lastReturnTry = Date.now();
      const reasonText = reason ? `（${reason}）` : '';
      console.log('[微伴UI] 返回课程列表' + reasonText);

      if (courseListVisible()) return;

      // 优先按浏览器后退，保留原有标签/分类状态
      if (isOnDetailRoute() || isOnCommentRoute()) {
        window.history.back();
        return;
      }

      if (S.project) {
        location.hash = listHash();
        return;
      }

      location.href = listUrl();
    }

    async function handleCommentPage() {
      if (!isOnCommentRoute()) return false;
      const back = firstVisible('.comment-footer-button');
      if (back) {
        setStatus('正在返回课程列表…');
        await humanClick(back, '结算页返回列表');
        await sleep(randInt(2200, 3600));
        S.phase = 'returning';
        return true;
      }
      setStatus('已进入课程结算页，等待“返回列表”按钮…');
      await sleep(1200);
      return true;
    }

    async function finishReturn() {
      const old = S.currentCourse;
      const failed = S.pendingOutcome === 'failed';
      S.pendingOutcome = 'done';
      if (!failed) {
        S.completed += 1;
        sessionStorage.setItem(COMPLETED_KEY, String(S.completed));
      }

      let gap = randInt(CONFIG.courseGapMinMs, CONFIG.courseGapMaxMs);
      let longBreak = false;
      if (CONFIG.longBreakEvery > 0 && S.completed > 0 && S.completed % CONFIG.longBreakEvery === 0) {
        gap += randInt(CONFIG.longBreakMinMs, CONFIG.longBreakMaxMs);
        longBreak = true;
      }

      S.cooldownUntil = Date.now() + gap;
      sessionStorage.setItem(COOLDOWN_KEY, String(S.cooldownUntil));
      S.phase = 'resting';
      S.phaseAt = Date.now();
      S.currentCourse = '';
      S.lastReturnTry = 0;
      setStatus(
        failed
          ? `《${old || '课程'}》未能自动完成，已跳过（累计完成 ${S.completed} 门）。休息 ${Math.round(gap / 1000)} 秒…`
          : `《${old || '课程'}》已完成（累计 ${S.completed} 门）。${longBreak ? '长休息' : '休息'} ${Math.round(gap / 1000)} 秒…`
      );
    }

    async function ensureOnList() {
      if (isLoginPage()) {
        if (Date.now() - S.lastStatusAt > 15000) {
          setStatus('请先在浏览器里手动登录并完成登录验证码，脚本会等待。');
        }
        await sleep(1200);
        return false;
      }

      if (courseListVisible()) return true;

      if (S.phase === 'waitingCourse' && !courseListVisible()) return false;

      if (S.project && Date.now() - S.phaseAt > 2500) {
        if (isOnCommandCourseRoute() || (!isOnListRoute() && !isOnDetailRoute() && !isOnCommentRoute())) {
          setStatus('打开课程列表…');
          location.hash = listHash();
          await sleep(2200);
        }
      }

      return courseListVisible();
    }

    async function tick() {
      if (!S.running || S.busy) return;
      S.busy = true;
      try {
        if (topAbnormalDetected()) {
          hardStop('检测到“学习行为异常 / 账号暂停学习 / 701”，脚本已停止。');
          return;
        }

        if (topCaptchaVisible()) {
          if (Date.now() - S.lastStatusAt > 4000) {
            setStatus('检测到安全验证：请在页面中手动完成拼图，脚本暂停等待。');
          }
          return;
        }

        if (isLoginPage()) {
          if (Date.now() - S.lastStatusAt > 15000) {
            setStatus('请先在浏览器里手动登录并完成登录验证码，脚本会等待。');
          }
          return;
        }

        if (S.phase === 'idle') {
          if (isOnCommentRoute()) S.phase = 'returning';
          else if (isOnDetailRoute()) S.phase = 'waitingCourse';
          else if (S.cooldownUntil > Date.now()) S.phase = 'resting';
          else if (courseListVisible()) S.phase = 'scan';
          else S.phase = 'scan';
          S.phaseAt = Date.now();
        }

        if (S.phase === 'returning' || (S.phase === 'waitingCourse' && isOnCommentRoute())) {
          if (await handleCommentPage()) {
            if (courseListVisible()) await finishReturn();
            return;
          }

          if (courseListVisible()) {
            await finishReturn();
            return;
          }

          // 完成后至少先等 3~6 秒，再后退
          if (S.doneAt && Date.now() - S.doneAt < randInt(3000, 6000)) {
            setStatus(`《${S.currentCourse || '当前课程'}》完成，等待页面结算…`);
            return;
          }

          if (Date.now() - S.lastReturnTry > 5000) {
            S.lastReturnTry = Date.now();
            if (S.phase === 'returning' || isOnDetailRoute() || !courseListVisible()) {
              setStatus('返回课程列表…');
              window.history.back();
            }
          }

          if (S.phase === 'returning' && Date.now() - S.phaseAt > 22000 && S.project) {
            setStatus('后退未回到列表，重新打开课程列表…');
            location.hash = listHash();
            S.phaseAt = Date.now();
          }
          return;
        }

        if (S.phase === 'waitingCourse') {
          if (courseListVisible()) {
            await finishReturn();
            return;
          }

          if (!isOnDetailRoute() && !courseIframes().length) {
            if (Date.now() - S.phaseAt > 8000) {
              if (S.currentCourse) {
                S.attempted.delete(S.currentCourse);
                saveAttempted();
              }
              S.currentCourse = '';
              S.phase = 'scan';
              setStatus('进入课程失败，重新尝试选择课程…');
            }
            return;
          }

          pingCourseFrames();

          if (Date.now() - S.phaseAt > 4 * 60 * 60 * 1000) {
            setStatus('等待课件完成超时，请检查课件页面。');
          } else if (Date.now() - S.lastStatusAt > 12000) {
            setStatus(`正在学习：${S.currentCourse || '当前课程'}（保持窗口在前台，验证码需手动完成）`);
            await sleep(800);
          }
          return;
        }

        if (S.phase === 'resting') {
          if (Date.now() < S.cooldownUntil) {
            const sec = Math.ceil((S.cooldownUntil - Date.now()) / 1000);
            if (Date.now() - S.lastStatusAt > 5000) {
              setStatus(`《${S.currentCourse || '上一门'}》已完成。休息中，约 ${sec} 秒后继续下一门…`);
            }
            return;
          }
          S.phase = 'scan';
          S.phaseAt = Date.now();
        }

        if (S.phase === 'scan') {
          const ready = await ensureOnList();
          if (!ready) return;

          if (S.attempted.size > 0 && Date.now() - S.phaseAt > 1) {
            S.phaseAt = Date.now();
          }

          setStatus('正在扫描未完成课程…');
          const course = await findNextCourseDom();
          if (!course) {
            setStatus(`没有发现新的未完成课程（本次已尝试 ${S.attempted.size} 门）。`);
            S.running = false;
            sessionStorage.setItem(RUN_KEY, '0');
            syncPanel();
            return;
          }

          S.attempted.add(course.name);
          saveAttempted();
          S.currentCourse = course.name;
          S.phase = 'waitingCourse';
          S.phaseAt = Date.now();
          S.doneAt = 0;
          setStatus(`点击进入课程：${course.name}`);
          console.log('[微伴UI] 进入课程：' + course.name);

          await humanClick(course.el, `课程 ${course.name}`);
          await sleep(randInt(1400, 2600));

          if (courseListVisible() && !isOnDetailRoute() && !courseIframes().length) {
            // 点击未生效：把课程放回去，下次再试
            S.attempted.delete(course.name);
            saveAttempted();
            S.currentCourse = '';
            S.phase = 'scan';
            setStatus('点击课程后页面没有变化，稍后重试。');
            await sleep(randInt(3000, 6000));
          }
          return;
        }
      } catch (err) {
        console.error('[微伴UI] 循环异常：', err);
        setStatus('脚本异常：' + (err && err.message ? err.message : String(err)));
        await sleep(2000);
      } finally {
        S.busy = false;
      }
    }

    // 初始化 UI 与循环
    S.panel = createWeibanPanel(toggleRunning, resetProgress);
    S.panel.setRunning(S.running);

    if (S.running) {
      setStatus('检测到上次运行状态，自动继续…');
      acquireWakeLock();
    } else {
      setStatus('已加载。登录后点击“开始刷课”。');
    }

    document.addEventListener('visibilitychange', () => {
      if (!S.running) return;
      if (document.visibilityState === 'visible') {
        acquireWakeLock();
      } else if (Date.now() - S.lastStatusAt > 3000) {
        setStatus('页面已切到后台，浏览器可能节流；请保持课程窗口在前台。');
      }
    });

    // 自动根据当前路由初始化 phase
    if (S.running) {
      if (isOnCommentRoute()) S.phase = 'returning';
      else if (isOnDetailRoute()) S.phase = 'waitingCourse';
      else if (S.cooldownUntil > Date.now()) S.phase = 'resting';
      else S.phase = 'scan';
      S.phaseAt = Date.now();
    }

    window.addEventListener('hashchange', () => {
      if (!S.running) return;
      if (isOnDetailRoute()) {
        S.phase = 'waitingCourse';
        S.phaseAt = Date.now();
      } else if (isOnCommentRoute()) {
        S.phase = 'returning';
        S.phaseAt = Date.now();
      } else if (courseListVisible() && S.phase === 'returning') {
        // tick 会处理
      }
      setTimeout(tick, 300);
    });

    setInterval(tick, 1000);
    setTimeout(tick, 1200);
  }

  // ═══════════════════════════════════════════════════════════
  // 2) 课件域名（mcwk / wkzy / moon ...）：视频、图文、互动页
  // ═══════════════════════════════════════════════════════════
  if (IS_COURSE_DOMAIN) {
    initCourseware();
  }

  function initCourseware() {
    // 嵌套的同源 iframe（例如 videoPlayer.html）不跑完整状态机，由最上层课件 frame 处理
    function parentIsSameCourseware() {
      if (window.top === window) return false;
      try {
        const parentHost = String(window.parent.location.hostname || '').toLowerCase();
        return /(^|\.)mycourse\.cn$/.test(parentHost) && parentHost !== 'weiban.mycourse.cn';
      } catch {
        return false;
      }
    }

    if (parentIsSameCourseware()) return;

    const isTop = window.top === window;
    const weibanOrigin = 'https://weiban.mycourse.cn';
    const isWeibanCourse = (() => {
      try {
        const q = new URLSearchParams(location.search);
        return (
          q.get('weiban') === 'weiban' ||
          q.has('userProjectId') ||
          /weiban\.mycourse\.cn/i.test(document.referrer || '')
        );
      } catch {
        return false;
      }
    })();

    // 非 Weiban 的普通公开课件不自动运行
    if (isTop && !isWeibanCourse) return;

    const bubble = createCourseBubble();
    let STARTED = false;
    let ACTIVE = false;
    let FINISHED = false;
    let startedAt = 0;
    let captchaShown = false;
    let lastStatusToParent = 0;
    let lastDonePostAt = 0;

    const isCourseOrigin = (origin) => {
      try {
        const host = new URL(origin).hostname.toLowerCase();
        return /(^|\.)mycourse\.cn$/.test(host) && host !== 'weiban.mycourse.cn';
      } catch {
        return false;
      }
    };

    function messageTargets() {
      const targets = [];
      try {
        if (window.top !== window) targets.push(window.top);
      } catch {}
      try {
        if (window.opener && !window.opener.closed) targets.push(window.opener);
      } catch {}
      return targets;
    }

    function postToParents(message) {
      for (const target of messageTargets()) {
        try {
          target.postMessage(message, weibanOrigin);
        } catch {}
      }
    }

    function isEmbeddedInWeiban() {
      return window.top !== window || messageTargets().length > 0;
    }

    function notifyStatus(text, force = false) {
      if (!isEmbeddedInWeiban()) return;
      if (!force && Date.now() - lastStatusToParent < 5000) return;
      lastStatusToParent = Date.now();
      postToParents({ type: 'WEIBAN_UI_STATUS', text });
    }

    function showBubble(text, tone = '') {
      bubble.set(text, tone);
      notifyStatus(text);
    }

    // 完成通知可能早于父页面进入等待态而丢失；父页面每次 ping（WEIBAN_UI_RUN）时补发一次
    function announceDone() {
      if (!isEmbeddedInWeiban()) return;
      if (Date.now() - lastDonePostAt < 1200) return;
      lastDonePostAt = Date.now();
      postToParents({ type: 'WEIBAN_UI_COURSE_DONE' });
    }

    function isRunActive() {
      return STARTED && ACTIVE && !FINISHED;
    }

    function stopCourseware() {
      if (FINISHED) return;
      ACTIVE = false;
      showBubble('已暂停。点击外层“开始刷课”继续。', 'warn');
    }

    function resumeCourseware() {
      if (FINISHED) return;
      ACTIVE = true;
      startCourseware();
    }

    // 等待父页面确认运行；不自动运行未授权的普通课件
    window.addEventListener('message', (event) => {
      if (!event.data || typeof event.data !== 'object') return;
      const fromParent = event.origin === weibanOrigin || isCourseOrigin(event.origin);
      if (!fromParent) return;

      if (event.data.type === 'WEIBAN_UI_RUN') {
        if (FINISHED) {
          // 已完成的课件仍被父页面 ping：说明父页面还没收到完成通知，补发
          announceDone();
          return;
        }
        resumeCourseware();
      } else if (event.data.type === 'WEIBAN_UI_STOP') {
        stopCourseware();
      }
    });

    async function waitForRunSignal() {
      let tries = 0;
      while (!STARTED) {
        // 顶层独立打开（从 Weiban 整页跳转过来）直接开始
        if (isTop && !isEmbeddedInWeiban()) {
          resumeCourseware();
          return;
        }
        postToParents({ type: 'WEIBAN_UI_READY' });
        await sleep(1200);
        tries++;
        if (tries === 150) {
          bubble.set('等待外层“开始刷课”…', 'warn');
        }
      }
    }

    function startCourseware() {
      if (STARTED) return;
      STARTED = true;
      ACTIVE = true;
      startedAt = Date.now();
      runCoursewareLoop().catch((err) => {
        if (err && err.name === 'AbnormalError') return;
        console.error('[微伴UI] 课件脚本异常：', err);
        showBubble('课件脚本异常：' + (err && err.message ? err.message : String(err)), 'err');
      });
    }

    // 页面自身的完成提示：优先认完成按钮，个别课件弹窗结构不同时按完成文案识别
    function completionPopupVisible() {
      if (firstVisible('.pop-jsv-prev') || firstVisible('.pop-jsv .pop-jsv-prev')) return true;
      const pop = firstVisible('.pop-jsv');
      return Boolean(pop && /恭喜.*完成本微课|本微课学习完成|已完成本微课/.test(pop.innerText || ''));
    }

    async function handleCompletionPopup() {
      if (!completionPopupVisible()) return false;
      if (FINISHED) return true;

      const title = cleanText(
        (firstVisible('.pop-jsv-title') || {}).textContent ||
          (document.body ? document.body.innerText.includes('恭喜你完成本微课学习') ? '恭喜你完成本微课学习！' : '' : '')
      );

      FINISHED = true;
      ACTIVE = false;
      showBubble(`已检测到完成：${title || '本微课学习完成'}`, 'ok');
      notifyStatus(`已检测到完成：${title || '本微课学习完成'}`, true);

      if (isEmbeddedInWeiban()) {
        lastDonePostAt = 0;
        announceDone();
        // 弹窗先不点，等父页面/主窗口返回列表；父页面若还没进入等待态，会在 ping 时再次通知
        setTimeout(announceDone, 1500);
        return true;
      }

      // 独立整页模式：点击页面自己的“返回列表”，然后兜底后退
      const back = firstVisible('.pop-jsv-prev') || firstVisible('.pop-jsv button, .pop-jsv .van-button');
      if (back) await humanClick(back, '课件返回列表');
      await sleep(randInt(2000, 3600));

      if (/weiban\.mycourse\.cn/i.test(location.hostname)) return true;

      if (document.referrer && /weiban\.mycourse\.cn/i.test(document.referrer)) {
        window.history.back();
        await sleep(2200);
      }

      if (!/weiban\.mycourse\.cn/i.test(location.hostname)) {
        try {
          const q = new URLSearchParams(location.search);
          const userProjectId = q.get('userProjectId');
          const projectType = q.get('projectType') || 'special';
          if (userProjectId) {
            location.href = `https://weiban.mycourse.cn/#/course?projectId=${encodeURIComponent(
              userProjectId
            )}&projectType=${encodeURIComponent(projectType)}`;
          } else {
            window.history.back();
          }
        } catch {
          window.history.back();
        }
      }
      return true;
    }

    // ── 安全验证 / 异常检测 ──────────────────────────────────
    async function guardCourseware() {
      if (isTop && (bodyHasAbnormalText(document) || /access-denial/i.test(location.href))) {
        showBubble('检测到学习异常/701，脚本已停止。', 'err');
        postToParents({ type: 'WEIBAN_UI_ABNORMAL' });
        FINISHED = true;
        ACTIVE = false;
        throw Object.assign(new Error('平台学习行为异常'), { name: 'AbnormalError' });
      }

      for (const { doc } of getAccessibleDocs()) {
        if (bodyHasAbnormalText(doc)) {
          showBubble('检测到学习异常/701，脚本已停止。', 'err');
          postToParents({ type: 'WEIBAN_UI_ABNORMAL' });
          FINISHED = true;
          ACTIVE = false;
          throw Object.assign(new Error('平台学习行为异常'), { name: 'AbnormalError' });
        }
      }

      let captcha = false;
      for (const { doc } of getAccessibleDocs()) {
        if (isCaptchaVisibleInDoc(doc)) {
          captcha = true;
          break;
        }
      }

      if (captcha) {
        if (!captchaShown) {
          captchaShown = true;
          showBubble('检测到安全验证：请在课件页手动拖动拼图，脚本暂停中。', 'warn');
          postToParents({ type: 'WEIBAN_UI_CAPTCHA_START' });
          notifyStatus('课件页出现安全验证：请手动完成拼图，脚本暂停中。', true);
        }
        await sleep(1500);
        return false;
      }

      if (captchaShown) {
        captchaShown = false;
        showBubble('验证已通过，继续学习。', 'ok');
        postToParents({ type: 'WEIBAN_UI_CAPTCHA_END' });
        await sleep(1500);
      }
      return true;
    }

    // ── 视频 ────────────────────────────────────────────────
    function findVisibleVideo() {
      for (const { win, doc } of getAccessibleDocs()) {
        let videos = [];
        try {
          videos = [...doc.querySelectorAll('video')];
        } catch {}
        const hit = videos.find((v) => {
          if (!isVisible(v)) return false;
          const rect = v.getBoundingClientRect();
          return rect.width >= 140 && rect.height >= 80;
        });
        if (hit) return { video: hit, win, doc };
      }
      return null;
    }

    function readVideo(video) {
      try {
        return {
          paused: Boolean(video.paused),
          ended: Boolean(video.ended),
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          currentTime: video.currentTime || 0,
          readyState: video.readyState,
          muted: video.muted,
        };
      } catch {
        return null;
      }
    }

    function formatPlaybackTime(sec) {
      const total = Math.max(0, Math.round(Number(sec) || 0));
      const m = Math.floor(total / 60);
      const s = total % 60;
      return `${m}:${String(s).padStart(2, '0')}`;
    }

    function findPlayerPlayButton(doc) {
      const selectors = [
        '.xgplayer-start',
        '.xgplayer-start-btn',
        '.xgplayer-play',
        '.xgplayer .xgplayer-start',
        '.xgplayer-controls [class*="play"]',
        '.prism-play-btn',
        '[class*="xgplayer"] [class*="play"]',
      ];
      for (const selector of selectors) {
        let els = [];
        try {
          els = [...doc.querySelectorAll(selector)];
        } catch {}
        const hit = els.find((el) => isVisible(el) && !isDisabled(el));
        if (hit) return hit;
      }
      return null;
    }

    // ── 老版 CreateJS / Flash 画布课件 ──────────────────────────
    // 这类课件把“点击继续”画在 <canvas> 里，DOM 中没有可点的 HTML 元素。
    // CreateJS 页面通常暴露 window.exportRoot / window.stage，
    // 其中的 Dian（“点”）对象就是继续按钮。这里按对象坐标点击画布。
    function findVisibleCanvas() {
      const canvases = [...document.querySelectorAll('canvas')].filter((c) => {
        if (!isVisible(c)) return false;
        const rect = c.getBoundingClientRect();
        return rect.width >= 200 && rect.height >= 200;
      });
      return canvases[0] || null;
    }

    function getCreateJSRoot() {
      try {
        if (window.exportRoot) return window.exportRoot;
        if (window.stage && window.stage.children && window.stage.children.length) return window.stage.children[0];
      } catch {}
      return null;
    }

    function findCreateJSContinueTarget(root) {
      if (!root) return null;
      const queue = [root];
      let fallback = null;
      let guard = 0;

      while (queue.length && guard++ < 8000) {
        const node = queue.shift();
        if (!node) continue;
        if (node.visible === false) continue;
        if (typeof node.alpha === 'number' && node.alpha <= 0.01) continue;

        const name = String(node.name || '');
        const ctor = String((node.constructor && node.constructor.name) || '');
        const id = name + ' ' + ctor;

        if (/^dian\d*$/i.test(name) || /^(dian|continue|jixu|goon|next|btnnext|nextbtn|nextbtn\d*)$/i.test(name)) {
          if (/^dian$/i.test(name)) return node;
          if (!fallback) fallback = node;
        } else if (/\b(dian|continue|jixu|goon|nextbtn)\b/i.test(id) || /继续|下一步|下一页/.test(name)) {
          if (!fallback) fallback = node;
        }

        const children = node.children || [];
        for (const child of children) queue.push(child);
      }
      return fallback;
    }

    function getCreateJSPoint(node) {
      try {
        const bounds = node.getBounds && node.getBounds();
        if (bounds && isFinite(bounds.x) && isFinite(bounds.y) && isFinite(bounds.width) && isFinite(bounds.height)) {
          const p = node.localToGlobal(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
          if (p && isFinite(p.x) && isFinite(p.y)) return { x: p.x, y: p.y };
        }
      } catch {}
      try {
        if (isFinite(node.x) && isFinite(node.y)) return { x: node.x, y: node.y };
      } catch {}
      return null;
    }

    async function clickCanvasPoint(canvas, nx, ny, label) {
      const doc = canvas.ownerDocument || document;
      const win = (doc && doc.defaultView) || window;
      try {
        canvas.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      } catch {}
      await sleep(randInt(350, 700));
      const rect = canvas.getBoundingClientRect();
      const clientX = rect.left + rect.width * nx;
      const clientY = rect.top + rect.height * ny;
      const base = {
        bubbles: true,
        cancelable: true,
        view: win,
        clientX,
        clientY,
        screenX: (win.screenX || 0) + clientX,
        screenY: (win.screenY || 0) + clientY,
        button: 0,
      };
      const target = doc.elementFromPoint(clientX, clientY) || canvas;

      try {
        if (win.PointerEvent) {
          target.dispatchEvent(new win.PointerEvent('pointerover', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        }
        target.dispatchEvent(new win.MouseEvent('mouseover', base));
        target.dispatchEvent(new win.MouseEvent('mousemove', base));
        await sleep(randInt(80, 160));
        if (win.PointerEvent) {
          target.dispatchEvent(new win.PointerEvent('pointerdown', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 1 }));
        }
        target.dispatchEvent(new win.MouseEvent('mousedown', { ...base, buttons: 1 }));
        await sleep(randInt(60, 130));
        if (win.PointerEvent) {
          target.dispatchEvent(new win.PointerEvent('pointerup', { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0 }));
        }
        target.dispatchEvent(new win.MouseEvent('mouseup', { ...base, buttons: 0 }));
        target.dispatchEvent(new win.MouseEvent('click', base));
      } catch {}
      console.log('[微伴UI] 画布点击：' + label);
    }

    let lastCanvasClickAt = 0;
    // 已经挂过 ratechange 监听的 video（同一元素只挂一次）
    const rateHookedVideos = new WeakSet();

    async function clickCreateJSContinue() {
      const canvas = findVisibleCanvas();
      if (!canvas) return false;
      if (Date.now() - lastCanvasClickAt < 2500) return false;

      const root = getCreateJSRoot();
      // CreateJS 正在播放动画时先等它停到“点击继续”帧
      if (root && root.paused === false) return false;

      if (root) {
        const target = findCreateJSContinueTarget(root);
        if (target) {
          const p = getCreateJSPoint(target);
          if (p) {
            const nx = clamp(p.x / (canvas.width || 800), 0, 1);
            const ny = clamp(p.y / (canvas.height || 1000), 0, 1);
            await clickCanvasPoint(canvas, nx, ny, `CreateJS ${target.name || target.constructor?.name || '继续'}`);
            lastCanvasClickAt = Date.now();
            await sleep(randInt(900, 1500));
            return true;
          }
        }
      }

      // 找不到导出对象时的兜底：点击画布底部中间/中心等常见“继续”位置
      const fallbackPoints = [
        [0.5, 0.9],
        [0.5, 0.5],
        [0.5, 0.82],
        [0.82, 0.9],
      ];
      const idx = clickCreateJSContinue.fallbackIndex || 0;
      clickCreateJSContinue.fallbackIndex = (idx + 1) % fallbackPoints.length;
      const [nx, ny] = fallbackPoints[idx];
      await clickCanvasPoint(canvas, nx, ny, `画布兜底 ${idx + 1}`);
      lastCanvasClickAt = Date.now();
      await sleep(randInt(900, 1500));
      return true;
    }

    async function watchVideo(videoInfo) {
      const video = videoInfo.video;
      const videoDoc = videoInfo.doc;
      let info = readVideo(video);
      if (!info) throw new Error('无法读取视频状态');

      showBubble(`发现视频：${info.duration ? '约 ' + Math.round(info.duration) + ' 秒' : '时长加载中'}，默认 6 倍速播放`);
      console.log('[微伴UI] 视频开始', info);

      try {
        video.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      } catch {}
      await sleep(randInt(600, 1400));

      // 等元数据；HLS/xgplayer 初始 duration 可能是 NaN/0
      const loadDeadline = Date.now() + 25000;
      while (info && info.readyState === 0 && Date.now() < loadDeadline) {
        await sleep(1000);
        info = readVideo(video);
      }

      const targetRate = clamp(Number(CONFIG.videoPlaybackRate) || 1, 0.25, 16);
      const applyRate = () => {
        try {
          if (Number(video.playbackRate) !== targetRate) {
            video.playbackRate = targetRate;
          }
        } catch {}
      };
      // xgplayer 切换清晰度/重新加载时会立刻把倍速重置回 1x，这里在 ratechange 事件里马上改回，不等下一轮轮询
      if (!rateHookedVideos.has(video)) {
        rateHookedVideos.add(video);
        try {
          video.addEventListener('ratechange', () => {
            try {
              if (Number(video.playbackRate) !== targetRate) video.playbackRate = targetRate;
            } catch {}
          });
        } catch {}
      }
      applyRate();

      if (!info.ended) {
        // 1) 先点视频画面
        try {
          await humanClick(video, '视频画面');
        } catch {}
        await sleep(1400);
        info = readVideo(video);

        // 2) 点 xgplayer 自带的播放按钮/遮罩（这个课件用 #mse 初始化 xgplayer）
        if (info && info.paused && !info.ended) {
          const playBtn = findPlayerPlayButton(videoDoc);
          if (playBtn) {
            showBubble('点击播放器播放按钮…');
            try {
              await humanClick(playBtn, 'xgplayer 播放按钮');
            } catch {}
            await sleep(1600);
            info = readVideo(video);
          }
        }

        // 3) 调用页面本地 video.play()（不改进度、不跳时间）
        if (info && info.paused && !info.ended) {
          try {
            const p = video.play();
            if (p && p.catch) await p.catch(() => {});
          } catch {}
          await sleep(1800);
          info = readVideo(video);
        }

        // 4) 仍被自动播放策略拦截时，尝试静音后自动播放
        if (info && info.paused && !info.ended) {
          try {
            video.muted = true;
            video.volume = 0;
            applyRate();
            const p = video.play();
            if (p && p.catch) await p.catch(() => {});
          } catch {}
          await sleep(1800);
          info = readVideo(video);
          if (info && !info.paused) {
            showBubble('自动播放被浏览器限制，已静音并继续播放（6 倍速）');
          }
        }

        if (info && info.paused && !info.ended) {
          showBubble('浏览器拦截了自动播放：请手动点击视频画面，播放开始后脚本自动继续。', 'warn');
          notifyStatus('请手动点击视频画面播放，脚本会继续等待。', true);
          const manualDeadline = Date.now() + CONFIG.manualVideoWaitMs;
          while (Date.now() < manualDeadline) {
            await sleep(1500);
            if (!isRunActive()) {
              await sleep(500);
              continue;
            }
            const ok = await guardCourseware();
            if (!ok) continue;
            info = readVideo(video);
            if (!info || !info.paused || info.ended) break;
            if (FINISHED) break;
          }
          if (info && info.paused && !info.ended) {
            // 等待人工点击超时：继续重试只会无限等待，直接标记为不可恢复
            throw Object.assign(new Error('等待手动点击视频播放超时'), { fatal: true });
          }
        }
      }

      info = readVideo(video);
      if (!info) throw new Error('视频元素已消失');
      if (info.paused && !info.ended) throw new Error('视频没有开始播放');

      applyRate();
      showBubble(`视频播放中：默认 ${CONFIG.videoPlaybackRate} 倍速，等待播放结束…`);
      const maxWait = Math.max(
        CONFIG.maxCourseMinutes * 60 * 1000,
        ((info.duration || 600) / Math.max(1, CONFIG.videoPlaybackRate)) * 1000 + 5 * 60 * 1000
      );
      const begin = Date.now();
      let lastReport = 0;
      let lastKick = 0;
      let lastJitter = Date.now();
      let lastProgressTime = Date.now();
      let lastCurrentTime = info.currentTime;

      while (Date.now() - begin < maxWait) {
        if (!ACTIVE) {
          await sleep(500);
          continue;
        }
        const ok = await guardCourseware();
        if (!ok) continue;

        // xgplayer 在加载/切换清晰度时可能重置倍速，这里每轮检查一次
        applyRate();

        info = readVideo(video);
        if (!info) throw new Error('视频元素已消失');

        if (info.ended || (info.duration > 0 && info.currentTime >= info.duration - 0.35)) {
          showBubble(`视频已播放结束（${formatPlaybackTime(info.currentTime)} / ${formatPlaybackTime(info.duration)}）`, 'ok');
          await sleep(randInt(1500, 3000));
          return;
        }

        if (info.currentTime > lastCurrentTime + 0.05) {
          lastCurrentTime = info.currentTime;
          lastProgressTime = Date.now();
        }

        // 中途暂停时恢复播放，不改时间轴；不要对正在缓冲的视频点播放键，避免变成暂停
        if (info.paused && Date.now() - lastKick > 10000) {
          const playBtn = findPlayerPlayButton(videoDoc);
          if (playBtn) {
            await humanClick(playBtn, '播放器恢复播放').catch(() => {});
          } else {
            try {
              const p = video.play();
              if (p && p.catch) p.catch(() => {});
            } catch {}
          }
          lastKick = Date.now();
        }

        if (Date.now() - lastReport > 8000) {
          const cur = formatPlaybackTime(info.currentTime);
          if (info.duration > 0) {
            const pct = Math.round((info.currentTime / info.duration) * 100);
            showBubble(`视频播放中：${cur} / ${formatPlaybackTime(info.duration)}（${pct}%）· ${CONFIG.videoPlaybackRate}x`);
          } else {
            showBubble(`视频播放中：已播放 ${cur}（时长加载中）· ${CONFIG.videoPlaybackRate}x`);
          }
          lastReport = Date.now();
        }

        if (Date.now() - lastJitter > randInt(20000, 35000)) {
          moveMouseSynthetically(videoDoc);
          lastJitter = Date.now();
        }

        await sleep(1500);
      }

      throw Object.assign(new Error('等待视频播放结束超时'), { fatal: true });
    }

    // ── 长文滚动 ─────────────────────────────────────────────
    function scrollInfo() {
      const se = document.scrollingElement || document.documentElement;
      const max = Math.max(
        se.scrollHeight,
        document.body ? document.body.scrollHeight : 0
      ) - window.innerHeight;
      return {
        y: window.scrollY || se.scrollTop || 0,
        max: Math.max(0, max),
        height: Math.max(se.scrollHeight, document.body ? document.body.scrollHeight : 0),
        textLen: document.body ? (document.body.innerText || '').length : 0,
      };
    }

    function articleScrollable() {
      const info = scrollInfo();
      return info.max > 300 && info.textLen > 300;
    }

    async function scrollArticleSlowly() {
      let info = scrollInfo();
      showBubble(`开始模拟阅读并滚动长文（约 ${Math.round(info.height)} px）`);
      console.log('[微伴UI] 滚动长文', info);
      let stagnant = 0;
      let lastY = info.y;

      for (let i = 0; i < 180; i++) {
        if (!ACTIVE) {
          await sleep(500);
          continue;
        }
        const ok = await guardCourseware();
        if (!ok) continue;
        if (completionPopupVisible()) return;

        if (info.y >= info.max - 12) break;

        const remain = info.max - info.y;
        const delta = Math.min(remain, randInt(220, 560));
        window.scrollBy({ top: delta, behavior: 'smooth' });

        // 模拟阅读：每段停 1.6~4.5 秒
        const wait = info.textLen > 5000 ? randInt(2200, 4800) : randInt(1600, 3200);
        const slices = Math.ceil(wait / 800);
        for (let s = 0; s < slices; s++) {
          await sleep(wait / slices);
          if (completionPopupVisible()) return;
        }

        info = scrollInfo();
        if (Math.abs(info.y - lastY) < 2) stagnant++;
        else stagnant = 0;
        lastY = info.y;
        if (stagnant >= 4) break;
      }

      info = scrollInfo();
      showBubble(`长文滚动结束（${Math.round(info.y)} / ${Math.round(info.max)} px），等待页面结算…`);
      await sleep(randInt(3000, 6000));
    }

    // ── 交互式课件 ───────────────────────────────────────────
    const HOTSPOT_CLASSES = [
      'p0502', 'p0503', 'p0504', 'p0505', 'p0506',
      'p0103', 'p0104', 'p0105', 'p0106', 'p0107', 'p0108',
      'p13_1', 'p13_2', 'p13_3', 'p13_4', 'p13_5', 'p13_6',
      'mbg13',
    ];

    const FORWARD_CLASS_HINTS = [
      'btn-start', 'page-start-btn', 'pri-start-btn', 'pub-test-btn',
      'btn-ce', 'btn-at', 'btn-ti', 'question-continue', 'p14btn', 'p15btn', 'p16btn',
      'btn-next', 'page-next-btn', 'answer-btn-next', '_next', 'next10',
      'test-btn', 'success-button', 'btn-next-end', 'page-end-button', 'btn-next1',
    ];

    function getVisibleActivePage() {
      // 同一时刻可能残留多个带 page-active 的节点（旧页没清掉类名），优先取真正可见的那个
      const primary = [...document.querySelectorAll('.page-item.page-active')];
      const secondary = [...document.querySelectorAll('.page-active')];
      const pool = primary.length ? primary : secondary;
      if (pool.length) {
        return pool.find(isVisible) || secondary.find(isVisible) || pool[0];
      }
      // 个别课件不用 .page-active，只保留当前 .page-item 可见；
      // 此时如果刚好只有一个当前页可见，就把它当作当前页。
      const visiblePages = [...document.querySelectorAll('.page-item')].filter(
        (el) => !el.classList.contains('btn-next-prev') && isVisible(el)
      );
      if (visiblePages.length === 1) return visiblePages[0];
      return null;
    }

    function pageSignature() {
      const active = getVisibleActivePage() || document.querySelector('.page-end');
      if (active) {
        const cls = String(active.className || '');
        const txt = cleanText(active.innerText || '').slice(0, 60);
        const rec = document.querySelector('.page-reciprocal');
        const num = rec ? cleanText(rec.innerText) : '';
        return `${cls}|${num}|${txt}`;
      }
      const start = document.querySelector('.btn-start, .page-start-btn, .pri-start-btn');
      if (start) return `start|${cleanText(start.innerText)}|${location.hash}`;
      return `misc|${cleanText(document.body ? document.body.innerText : '').slice(0, 80)}|${location.hash}`;
    }

    function isInteractivePage() {
      return [
        '.page-item', '.page-active', '.btn-start', '.page-start-btn',
        '.page-radio', '.aq-item-label', '.ques-list-item', '.page-end',
      ].some((selector) => firstVisible(selector));
    }

    function currentActiveClass() {
      const active = getVisibleActivePage();
      return active ? String(active.className || '') : '';
    }

    function currentPageKey() {
      return currentActiveClass() || (firstVisible('.page-start-btn') ? 'start-page' : 'misc');
    }

    function isEndPage() {
      if (firstVisible('.page-end.page-active')) return true;
      return visibleAll('.page-end, .page-success').length > 0;
    }

    function findFinishButton() {
      const selectors = [
        '.page-active .btn-next-end',
        '.page-active .page-end-button',
        '.page-active .success-button',
        '.btn-next-end',
        '.page-end-button',
        '.success-button',
        '.page-end [class*="btn"]',
        '.page-success [class*="btn"]',
        '.page-success-button',
        '.page-end .back-list',
        '.page-end-back',
      ];
      for (const selector of selectors) {
        const el = firstVisible(selector);
        if (el && !isDisabled(el)) return el;
      }
      return null;
    }

    async function clickFinishButtonIfAny() {
      const btn = findFinishButton();
      if (!btn) return false;
      await humanClick(btn, '完成按钮');
      await sleep(randInt(1200, 2600));
      return true;
    }

    function parseAnswerTable(source) {
      const table = {};
      const marker = 'slFn(';
      let from = 0;
      for (;;) {
        const at = source.indexOf(marker, from);
        if (at < 0) break;
        from = at + marker.length;

        let depth = 0;
        let i = at + marker.length - 1;
        let end = -1;
        for (; i < source.length; i++) {
          const ch = source[i];
          if (ch === '(') depth++;
          else if (ch === ')') {
            depth--;
            if (depth === 0) {
              end = i;
              break;
            }
          }
        }
        if (end < 0) break;

        const argStr = source.slice(at + marker.length, end);
        const args = [];
        let buf = '';
        let quote = null;
        let bracket = 0;
        for (const ch of argStr) {
          if (quote) {
            buf += ch;
            if (ch === quote) quote = null;
            continue;
          }
          if (ch === '"' || ch === "'") {
            quote = ch;
            buf += ch;
            continue;
          }
          if (ch === '[' || ch === '(' || ch === '{') {
            bracket++;
            buf += ch;
            continue;
          }
          if (ch === ']' || ch === ')' || ch === '}') {
            bracket--;
            buf += ch;
            continue;
          }
          if (ch === ',' && bracket === 0) {
            args.push(buf.trim());
            buf = '';
            continue;
          }
          buf += ch;
        }
        if (buf.trim()) args.push(buf.trim());
        if (args.length < 5) continue;

        const nameMatch = /name\s*=\s*['"]([^'"]+)['"]/.exec(args[1]);
        if (!nameMatch) continue;
        const answers = [...args[4].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
        if (!answers.length) continue;
        table[nameMatch[1].trim()] = {
          answers,
          atPage: args[2].replace(/['"]/g, '').trim(),
          afPage: args[3].replace(/['"]/g, '').trim(),
        };
      }
      return table;
    }

    function parseQuestAnswers(source) {
      const map = {};
      const re = /\$\("\.btn-ti-(\d+)"\)\.click\(function\(\)\s*\{[\s\S]*?if\s*\(\s*\w+\s*==\s*(\d+)\s*\)/g;
      let m;
      while ((m = re.exec(source))) map[m[1]] = Number(m[2]);
      return map;
    }

    function buildAnswerTables() {
      const choice = {};
      const quest = {};
      const scripts = [...document.querySelectorAll('script:not([src])')]
        .map((s) => s.textContent || '')
        .filter(Boolean);
      for (const src of scripts) {
        Object.assign(choice, parseAnswerTable(src));
        Object.assign(quest, parseQuestAnswers(src));
      }
      return { choice, quest };
    }

    async function handleFeedbackPage(state) {
      const activeCls = currentActiveClass();
      if (!/page-(at|af)\d/.test(activeCls)) return false;
      if (state.feedbackTried) return false;
      state.feedbackTried = true;

      // 记住答错的选项，返回题目后换下一个选项，避免一直选同一个错误答案
      if (/page-af\d/.test(activeCls) && state.lastQuiz) {
        const group = state.lastQuiz.group;
        if (state.lastQuiz.multiple) {
          // 多选记录整组错误组合，不能把每个选项都当成“永远错误”
          if (!state.attemptedCombos) state.attemptedCombos = new Map();
          const tried = state.attemptedCombos.get(group) || new Set();
          tried.add(comboKey(state.lastQuiz.values));
          state.attemptedCombos.set(group, tried);
          showBubble('答错反馈页：已记录错误组合，点击继续重试…', 'warn');
        } else {
          if (!state.wrongAnswers) state.wrongAnswers = new Map();
          const wrong = state.wrongAnswers.get(group) || new Set();
          for (const value of state.lastQuiz.values || []) wrong.add(String(value).toUpperCase());
          state.wrongAnswers.set(group, wrong);
          showBubble('答错反馈页：已记录错误选项，点击继续重试…', 'warn');
        }
        state.lastQuiz = null;
      } else {
        showBubble('答题反馈页：点击继续…');
      }
      await sleep(randInt(1200, 2600));
      for (const selector of [
        '.page-active .btn-at', '.page-active .btn-af', '.page-active .btn-ce', '.page-active .question-continue',
        '.page-active .btn-next', '.btn-at', '.btn-af', '.btn-ce',
      ]) {
        const el = firstVisible(selector);
        if (el && !isDisabled(el)) {
          await humanClick(el, '答题反馈继续');
          return true;
        }
      }
      return false;
    }

    // A11016 这类课件：.page-option + .page-commit，正确选项写在 data-all-answer="abcd"
    async function handleOptionQuiz(state) {
      if (state.optionQuizTried) return false;
      const active = getVisibleActivePage();
      if (!active) return false;

      const optionsRoot = active.querySelector('.page-options');
      const commit = active.querySelector('.page-commit') || firstVisible('.page-commit');
      const options = [...active.querySelectorAll('.page-option')].filter(isVisible);
      if (!options.length || !commit) return false;

      state.optionQuizTried = true;
      const answerRaw = String(commit.getAttribute('data-all-answer') || '').toLowerCase();
      const answerLetters = new Set(answerRaw.replace(/[^a-z]/g, '').split('').filter(Boolean));
      let targets = options.filter((el) =>
        answerLetters.has(String(el.getAttribute('data-answer') || '').toLowerCase())
      );

      const choiceMode = [
        optionsRoot && optionsRoot.getAttribute('data-choice'),
        active.getAttribute('data-choice'),
        getChoiceMode(active),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const isMultipleOption = /multi|checkbox|多选/.test(choiceMode);

      if (!targets.length) {
        // 没有 data-all-answer 时：多选题先尝试全选，单选题先选第一个
        targets = isMultipleOption ? options : [options[0]];
        showBubble('选择题未找到 data-all-answer，先按当前策略尝试。', 'warn');
      } else {
        const letters = targets
          .map((el) => String(el.getAttribute('data-answer') || '').toUpperCase())
          .join('');
        showBubble(`选择题：点击选项 ${letters} 并提交`);
      }

      for (const opt of targets) {
        const letter = String(opt.getAttribute('data-answer') || '').toUpperCase();
        await humanClick(opt, '选择题选项 ' + letter);
        await sleep(randInt(300, 650));
      }

      await sleep(randInt(450, 900));
      await humanClick(commit, '提交选择题');
      await sleep(randInt(1400, 2400));
      return true;
    }

    async function handleResultPage(state) {
      const active = getVisibleActivePage();
      if (!active) return false;
      const activeCls = String(active.className || '');

      if (/page-fail/.test(activeCls)) {
        if (state.resultTried) return false;
        state.resultTried = true;
        const btn = active.querySelector('.page-fail-button') || firstVisible('.page-fail-button');
        if (btn) {
          showBubble('答错结果页：点击重试', 'warn');
          await humanClick(btn, '答错重试');
          await sleep(randInt(1200, 2200));
          return true;
        }
      }
      return false;
    }

    function getChoiceMode(active) {
      try {
        const holder = (active && active.querySelector('[data-choice]')) || active;
        const attr = String((holder && holder.getAttribute && holder.getAttribute('data-choice')) || '').toLowerCase();
        if (/multi|checkbox|多选/.test(attr)) return 'multiple';
        if (/single|radio|单选/.test(attr)) return 'single';
        const cls = String((active && active.className) || '').toLowerCase();
        if (/multiple|multi|多选|checkbox/.test(cls)) return 'multiple';
      } catch {}
      return '';
    }

    function comboKey(values) {
      return [...new Set((values || []).map((v) => String(v).toUpperCase()))].sort().join(',');
    }

    // 多选题没有答案表时的兜底：优先尝试“全选”，再依次尝试少选一个、两个……
    function allCombinations(items) {
      const out = [];
      const n = items.length;
      const walk = (start, size, chosen) => {
        if (chosen.length === size) {
          out.push([...chosen]);
          return;
        }
        for (let i = start; i < n; i++) {
          chosen.push(items[i]);
          walk(i + 1, size, chosen);
          chosen.pop();
        }
      };
      for (let size = n; size >= 1; size--) walk(0, size, []);
      return out;
    }

    function aqLabelTarget(label) {
      if (!label) return null;
      // 这类型课件的可见圆点/文字通常画在 label 里的 span 上，
      // 直接点 span 更容易触发绑定在自定义选项上的事件。
      const child = [...label.querySelectorAll('span, i')].find(isVisible);
      return child || label;
    }

    async function handleAqQuiz(state) {
      if (state.quizTried) return false;
      const active = getVisibleActivePage();
      const scope = active || document;
      const scopedLabels = [...scope.querySelectorAll('.aq-item-label')].filter(
        (label) => isVisible(label) || [...label.querySelectorAll('span, i')].some(isVisible)
      );
      const labels = scopedLabels.length ? scopedLabels : visibleAll('.aq-item-label');
      const items = [];
      labels.forEach((label, idx) => {
        const input = label.querySelector('input[type="checkbox"], input[type="radio"]');
        if (!input) return;
        items.push({
          idx,
          name: input.name || '',
          value: String(input.value || ''),
          type: input.type || '',
          checked: Boolean(input.checked),
        });
      });
      if (!items.length) return false;

      state.quizTried = true;
      const groupName = (items.find((x) => x.name) || {}).name || '';
      const answer = groupName && state.answers.choice[groupName] ? state.answers.choice[groupName].answers : [];
      const wrong = state.wrongAnswers && groupName ? state.wrongAnswers.get(groupName) || new Set() : new Set();
      const pageMode = getChoiceMode(active);
      // 关键：checkbox 就是多选；即使没有答案表也不能只点第一个选项
      const isMultiple = items.some((it) => it.type === 'checkbox') || /multi|checkbox|多选/.test(pageMode);

      let targets = answer.length
        ? items.filter((it) => answer.some((a) => String(a).toUpperCase() === it.value.toUpperCase()))
        : [];

      if (targets.length) {
        showBubble(`微测验：按页面答案选择 ${answer.join(',')}`);
      } else if (isMultiple) {
        // 多选没有现成答案：按 UI 反馈逐个组合尝试，第一次先全选
        if (!state.attemptedCombos) state.attemptedCombos = new Map();
        const tried = state.attemptedCombos.get(groupName) || new Set();
        const combos = allCombinations(items);
        const nextCombo = combos.find((combo) => !tried.has(comboKey(combo.map((x) => x.value))));
        targets = nextCombo || items;
        showBubble(
          `多选题：点击 ${targets.length} 个选项（${targets.map((t) => t.value).join(',')}）`
        );
      } else {
        // 单选没有答案表：按反馈换一个还没答错过的选项
        const untouched = items.filter((it) => !wrong.has(String(it.value).toUpperCase()));
        targets = [untouched[0] || items[0]];
        if (wrong.size) {
          showBubble(`微测验：上次答错，改选下一个选项 ${targets[0].value}`);
        } else {
          showBubble('微测验：未找到页面答案，先选择第一个选项。', 'warn');
        }
      }
      state.lastQuiz = { group: groupName, values: targets.map((t) => t.value), multiple: isMultiple };

      // 取消旧选项（多选）
      for (const it of items) {
        if (it.checked && !targets.some((t) => t.idx === it.idx)) {
          await humanClick(aqLabelTarget(labels[it.idx]), '取消选项');
          await sleep(randInt(300, 800));
        }
      }

      for (const t of targets) {
        if (t.checked) continue;
        await humanClick(aqLabelTarget(labels[t.idx]), `选项 ${t.value}`);
        await sleep(randInt(550, 1300));
      }

      await sleep(randInt(900, 1900));
      const submit = firstVisible('[class*="btn-aq"]');
      if (submit) {
        await humanClick(submit, '提交选择题');
        await sleep(randInt(1800, 3600));
      }
      return true;
    }

    async function handleQuestList(state) {
      if (state.questTried) return false;
      const active = document.querySelector('.page-item.page-active');
      if (!active) return false;
      const cls = String(active.className || '');
      if (!/page-qs\d+/.test(cls)) return false;
      const items = [...active.querySelectorAll('.ques-list-item')].filter(isVisible);
      const btn = [...active.querySelectorAll('[class*="btn-ti"]')].find(isVisible);
      if (!items.length || !btn) return false;

      state.questTried = true;
      const qsNo = (/page-qs(\d+)/.exec(cls) || [])[1] || '';
      const btnNo = (/btn-ti-(\d+)/.exec(String(btn.className || '')) || [])[1] || String(Number(qsNo) + 1).padStart(2, '0');
      const idx = clamp(state.answers.quest[btnNo] ?? state.answers.quest[qsNo] ?? 0, 0, items.length - 1);
      showBubble(`列表题：选择第 ${idx + 1} 项`);
      await humanClick(items[idx], '列表题选项');
      await sleep(randInt(500, 1200));
      const submit = [...active.querySelectorAll('[class*="btn-ti"]')].find(isVisible);
      if (submit) {
        await humanClick(submit, '提交列表题');
        await sleep(randInt(1800, 3400));
      }
      return true;
    }

    async function handleCustomRadio(state) {
      if (state.radioTried) return false;
      const radios = visibleAll('.page-radio');
      if (!radios.length) return false;
      state.radioTried = true;

      const active = getVisibleActivePage();
      const mode = getChoiceMode(active);
      const isMultiple =
        /multi|checkbox|多选/.test(mode) ||
        Boolean(active && active.querySelector('input[type="checkbox"]'));

      const targets = isMultiple ? radios : [radios[0]];
      if (isMultiple) {
        showBubble(`自定义多选：点击全部 ${targets.length} 个选项`);
      } else {
        showBubble('自定义单选：选择第一个选项');
      }
      for (const radio of targets) {
        await humanClick(radio, isMultiple ? '多选选项' : '单选选项');
        await sleep(randInt(350, 800));
      }
      await sleep(randInt(450, 900));

      let submit = null;
      const pageNo = (/(?:^|\s)page-(\d+)(?:\s|$)/.exec(currentActiveClass()) || [])[1];
      if (pageNo) submit = firstVisible(`.page-${pageNo}-btn`);
      if (!submit) submit = firstVisible('.page-active [class*="-btn"]:not([class*="prev"])');
      if (submit && !isDisabled(submit)) {
        await humanClick(submit, isMultiple ? '提交多选' : '提交单选');
        await sleep(randInt(1600, 3000));
      }
      return true;
    }

    async function handleHotspots(state) {
      const submit = firstVisible('.p0511');
      if (submit && !state.hotspotSubmitTried) {
        state.hotspotSubmitTried = true;
        showBubble('点击互动题提交');
        await humanClick(submit, '互动提交');
        await sleep(randInt(1200, 2600));
        return true;
      }

      for (const cls of HOTSPOT_CLASSES) {
        if (state.hotspots.has(cls)) continue;
        const el = firstVisible('.' + cls);
        // 如果是隐藏的提交按钮，跳过
        if (cls === 'p0511') continue;
        if (!el) continue;
        state.hotspots.add(cls);
        showBubble(`点击互动元素：${cls}`);
        await humanClick(el, cls);
        await sleep(randInt(700, 1600));

        const innerBack = firstVisible('.pagebox_active .btn-prev1, .pagebox_active .btn-prev');
        if (innerBack) {
          await sleep(randInt(600, 1200));
          await humanClick(innerBack, '互动内页返回');
          await sleep(randInt(500, 1000));
        }
        return true;
      }
      return false;
    }

    // 通用的“可点内容展开控件”点击：
    // 有些课件（例如 A11085 粮食安全）不是用 p0502 这种固定热点，而是用
    // .p26bg / .box1imgfile / .dtfil 等带 cursor:pointer 的 span 展开内容。
    // 这里优先处理已经打开的 .boxbg 里的内容，再处理当前页的 pointer 叶节点。
    async function swipeUpOnElement(el) {
      if (!el) return;
      const doc = el.ownerDocument || document;
      const win = (doc && doc.defaultView) || window;
      let rect;
      try {
        rect = el.getBoundingClientRect();
      } catch {
        return;
      }
      if (!rect || rect.width < 2 || rect.height < 2) return;

      const innerH = win.innerHeight || 800;
      const innerW = win.innerWidth || 400;
      // 元素比视口高很多时，按视口范围模拟手势
      const top = rect.height > innerH * 1.5 ? 0 : Math.max(0, rect.top);
      const bottom = rect.height > innerH * 1.5 ? innerH : Math.min(innerH, rect.bottom);
      const span = Math.max(80, bottom - top);
      const startX = clamp(rect.left + rect.width * 0.5, 10, innerW - 10);
      const startY = clamp(top + span * 0.8, 10, innerH - 10);
      const endY = clamp(top + span * 0.2, 10, innerH - 10);
      const target = doc.elementFromPoint(startX, startY) || el;

      const touch = (type, y) => {
        if (!win.TouchEvent || !win.Touch) return;
        try {
          const t = new win.Touch({
            identifier: Date.now(),
            target,
            clientX: startX,
            clientY: y,
            pageX: startX + (win.scrollX || 0),
            pageY: y + (win.scrollY || 0),
            screenX: startX,
            screenY: y,
          });
          const list = type === 'touchend' ? [] : [t];
          target.dispatchEvent(
            new win.TouchEvent(type, {
              bubbles: true,
              cancelable: true,
              view: win,
              touches: list,
              targetTouches: list,
              changedTouches: [t],
            })
          );
        } catch {}
      };

      const pointer = (type, y, buttons) => {
        const base = {
          bubbles: true,
          cancelable: true,
          view: win,
          clientX: startX,
          clientY: y,
          screenX: (win.screenX || 0) + startX,
          screenY: (win.screenY || 0) + y,
          button: 0,
          buttons,
        };
        try {
          if (win.PointerEvent) {
            target.dispatchEvent(new win.PointerEvent(type, { ...base, pointerId: 1, pointerType: 'touch', isPrimary: true }));
          }
        } catch {}
        const mouseType = type === 'pointerdown' ? 'mousedown' : type === 'pointermove' ? 'mousemove' : 'mouseup';
        try {
          target.dispatchEvent(new win.MouseEvent(mouseType, base));
        } catch {}
      };

      pointer('pointerdown', startY, 1);
      touch('touchstart', startY);
      await sleep(randInt(50, 110));
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const y = startY + ((endY - startY) * i) / steps;
        pointer('pointermove', y, 1);
        touch('touchmove', y);
        await sleep(randInt(28, 65));
      }
      pointer('pointerup', endY, 0);
      touch('touchend', endY);
      await sleep(randInt(120, 240));
    }

    async function scrollInnerContainer(el) {
      const max = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));
      if (max < 20) return false;
      showBubble(`向上滑动案例内容（${Math.round(max)} px）…`);
      let y = 0;
      let guard = 0;
      while (y < max && guard++ < 80) {
        // 先模拟一次向上的触摸/鼠标滑动，兼容只监听 touch/pointer 手势的课件
        await swipeUpOnElement(el);
        y = Math.min(max, y + randInt(90, 220));
        el.scrollTop = y;
        try {
          el.dispatchEvent(new Event('scroll', { bubbles: true }));
          el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));
        } catch {}
        await sleep(randInt(350, 750));
      }
      try {
        el.scrollTop = max;
        el.dispatchEvent(new Event('scroll', { bubbles: true }));
      } catch {}
      await sleep(randInt(900, 1600));
      return true;
    }

    async function handleContentExpanders(state) {
      const active = getVisibleActivePage();
      if (!active) return false;

      if (!state.contentClicked) state.contentClicked = new WeakSet();
      if (!state.scrolledContainers) state.scrolledContainers = new WeakSet();

      // 只要当前页有内容超出容器高度，就向上滑动/滚动它；
      // 覆盖 .article-scroll-container、SimpleBar，以及整页滚动容器。
      const scrollerCandidates = [];
      const scrollerSeen = new Set();
      const isRootScroller = (el) =>
        el === document.scrollingElement || el === document.documentElement || el === document.body;
      const addScroller = (el) => {
        if (!el || scrollerSeen.has(el)) return;
        scrollerSeen.add(el);
        try {
          if (!isVisible(el)) return;
          const max = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));
          if (max < 20) return;
          // 只滚动真正可滚动的容器；
          // overflow:hidden 的裁切容器（幻灯片、装饰卡片）一旦被改 scrollTop，会把整页内容顶偏、错位
          if (!isRootScroller(el)) {
            const style = getComputedStyle(el);
            const scrollable = /auto|scroll|overlay/.test(style.overflowY);
            const hinted = /article-scroll|simplebar|scroll|(?:^|\s)case(?:\s|$)/i.test(String(el.className || ''));
            if (!scrollable && !hinted) return;
            const rect = el.getBoundingClientRect();
            if (rect.height < 60 || rect.width < 60) return;
          }
          scrollerCandidates.push({ el, max });
        } catch {}
      };
      addScroller(document.scrollingElement);
      addScroller(document.documentElement);
      addScroller(document.body);
      for (const el of active.querySelectorAll('*')) addScroller(el);
      scrollerCandidates.sort((a, b) => b.max - a.max);

      for (const item of scrollerCandidates.slice(0, 10)) {
        const scroller = item.el;
        if (state.scrolledContainers.has(scroller)) continue;
        state.scrolledContainers.add(scroller);
        if (await scrollInnerContainer(scroller)) return true;
      }

      for (const caseEl of visibleAll('.case', active)) {
        if (state.contentClicked.has(caseEl)) continue;
        state.contentClicked.add(caseEl);
        showBubble('打开案例内容…');
        await humanClick(caseEl, '案例内容');
        await sleep(randInt(1000, 1800));
        return true;
      }

      const badClass = /btn|prev|back|close|start|end|finish|submit|confirm|cancel|play|pause|audio|sound|music|icon/i;
      const badText = /上一|下一|返回|关闭|开始|完成|提交|确定|取消|继续/;

      const tryClickLeaf = async (el, mode) => {
        if (!el || !isVisible(el)) return false;
        if (state.contentClicked.has(el)) return false;
        if (el.children && el.children.length > 0) return false; // 只点叶子节点，避免点整个页容器
        const cls = String(el.className || '');
        if (badClass.test(cls)) return false;
        const text = cleanText(el.innerText);
        if (badText.test(text)) return false;
        if (el.closest('.btn-next-prev, .page-end, .aq-item-label, .ques-list-item, .page-radio')) return false;

        // 关键：不能点“上一页/下一页”按钮里面的图片。
        // 这类型课件把按钮写成 <a class="base-an btn-base btn-prev"><img ...></a>，
        // 图片自身没有 class，但会继承 cursor:pointer，必须连同祖先按钮一起排除。
        if (el.closest('.base-an, .btn-base')) return false;
        const clickableAncestor = el.closest('a, button, [role="button"]');
        if (clickableAncestor) {
          const ancCls = String(clickableAncestor.className || '');
          const ancText = cleanText(clickableAncestor.innerText);
          if (badClass.test(ancCls) || badText.test(ancText)) return false;
        }

        const known = /p26bg|grid\d|box\d|imgfile|dtfil|hotspot|expand|click|open|flip|_next\b/i.test(cls);
        // 普通图片/背景图不参与“展开内容”点击，避免误点翻页箭头、装饰图标
        if (el.tagName === 'IMG' && !known) return false;
        let cursor = '';
        try {
          cursor = getComputedStyle(el).cursor;
        } catch {}
        if (!known && cursor !== 'pointer' && el.getAttribute('role') !== 'button' && !el.onclick) {
          return false;
        }
        if (!known && !/^(SPAN|A|I|BUTTON|DIV)$/.test(el.tagName)) return false;

        state.contentClicked.add(el);
        showBubble(`点击可展开内容：${cls || el.tagName}`);
        await humanClick(el, '可展开内容 ' + (cls || el.tagName));
        await sleep(randInt(700, 1600));
        return true;
      };

      // 1) 已展开的盒子/弹层优先
      for (const box of visibleAll('.boxbg')) {
        const leaves = [...box.querySelectorAll('*')].filter(isVisible).reverse(); // 先点更内层/靠后的叶子
        for (const el of leaves) {
          if (await tryClickLeaf(el, 'box')) return true;
        }
      }

      // 2) 当前页的 pointer 叶节点 / 已知内容类
      const leaves = [...active.querySelectorAll('*')].filter(isVisible);
      for (const el of leaves) {
        if (await tryClickLeaf(el, 'page')) return true;
      }
      return false;
    }

    function isActionableVisible(el) {
      if (!el) return false;
      if (isVisible(el)) return true;
      // 有些翻页按钮把尺寸放在子图片上，<a> 自身可能是 0×0
      try {
        return [...el.querySelectorAll('img, svg, i, span')].some(isVisible);
      } catch {
        return false;
      }
    }

    function findForwardCandidate(state) {
      const activeEl = getVisibleActivePage();
      const selectors = [];
      for (const hint of FORWARD_CLASS_HINTS) selectors.push(`[class*="${hint}"]`);
      selectors.push('[class*="btn-next1"]', '[class*="-btn"]');

      const globalSelectors = [
        '.btn-next-prev .btn-next',
        '.page-start-btn',
        '.page-start .page-start-btn',
        '.btn-start',
        '.page-end .page-end-button',
      ];

      const badClass = /prev|back|close|cancel|exit|return|home|sound|music|pause|play|full|share|like|collect|fresh|refresh/i;
      const badText = /上一|返回|关闭|退出|重学|重做|取消|暂停|静音|分享|点赞|收藏/i;
      const seen = new Set();

      const consider = (el) => {
        if (!el || seen.has(el)) return null;
        seen.add(el);
        if (!isActionableVisible(el) || isDisabled(el)) return null;
        const cls = String(el.className || '');
        const text = cleanText(el.innerText);
        const key = `${cls}|${text}`;
        if (state.tried.has(key)) return null;
        if (badClass.test(cls) || badText.test(text)) return null;
        if (/btn-aq|btn-ti/.test(cls)) return null;
        return { el, key, label: cls || text || '按钮' };
      };

      if (activeEl) {
        for (const selector of selectors) {
          let els = [];
          try {
            els = [...activeEl.querySelectorAll(selector)];
          } catch {
            continue;
          }
          for (const el of els) {
            const hit = consider(el);
            if (hit) return hit;
          }
        }
      }

      for (const selector of globalSelectors) {
        let els = [];
        try {
          els = [...document.querySelectorAll(selector)];
        } catch {
          continue;
        }
        for (const el of els) {
          const hit = consider(el);
          if (hit) return hit;
        }
      }
      return null;
    }

    function findButtonByFunctionText() {
      const re = /^(开始学习|开始|继续学习|继续|下一页|下一步|完成学习|完成|确定|知道了)$/;
      try {
        const els = [...document.querySelectorAll('a, button, [role="button"], .van-button, div, span, p, li, label')].filter(
          (el) => isVisible(el) && !isDisabled(el)
        );
        const textOf = (el) => cleanText(el.innerText || el.value || '');
        const matches = els.filter((el) => {
          const text = textOf(el);
          return re.test(text) && !/关闭|取消|返回/.test(text);
        });
        if (!matches.length) return null;
        // 容器 div 包着按钮时，点容器不会触发按钮上的事件：真正的按钮/链接优先，并取最内层的那个
        const natives = matches.filter((el) => /^(A|BUTTON|INPUT)$/.test(el.tagName) || el.getAttribute('role') === 'button');
        const innermostNative = natives.find((el) => !natives.some((other) => other !== el && el.contains(other)));
        if (innermostNative) return innermostNative;
        const innermost = matches.find((el) => !matches.some((other) => other !== el && el.contains(other)));
        return innermost || matches[0];
      } catch {
        return null;
      }
    }

    // 等待当前页的动画/过渡停止（含 WAAPI 动画与 DOM 变动），最多等 timeoutMs
    async function waitForPageAnimationsToStop(pageKey, timeoutMs = CONFIG.animationSettleTimeoutMs) {
      const started = Date.now();
      let lastChange = Date.now();
      let observer = null;
      const active = getVisibleActivePage();

      if (active && window.MutationObserver) {
        observer = new MutationObserver(() => {
          lastChange = Date.now();
        });
        try {
          observer.observe(active, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
            attributeFilter: ['class', 'style'],
          });
        } catch {}
      }

      try {
        while (Date.now() - started < timeoutMs) {
          if (currentPageKey() !== pageKey) return 'changed';

          let running = 0;
          try {
            const anims = document.getAnimations ? document.getAnimations() : [];
            running = anims.filter((anim) => {
              if (!anim || anim.playState !== 'running') return false;
              let target = null;
              try {
                target = anim.effect && anim.effect.target;
              } catch {}
              if (!target) return false;
              if (!active) return true;
              return target === active || active.contains(target);
            }).length;
          } catch {}

          if (running === 0 && Date.now() - lastChange >= CONFIG.animationQuietMs) return 'quiet';
          await sleep(250);
        }
        return 'timeout';
      } finally {
        if (observer) observer.disconnect();
      }
    }

    async function stepInteractive(state) {
      const sig = pageSignature();
      const now = Date.now();
      const pageKey = currentPageKey();
      // 只在“当前页”真正变化时重置点击记录；
      // 页面内文字变化（展开内容、选中选项、弹出盒子）不再重复点同一个控件。
      if (pageKey !== state.pageKey || sig !== state.sig) {
        if (pageKey !== state.pageKey) {
          state.pageKey = pageKey;
          state.since = now;
          state.animDone = false;
          state.hotspots = new Set();
          state.tried = new Set();
          state.quizTried = false;
          state.optionQuizTried = false;
          state.resultTried = false;
          state.questTried = false;
          state.radioTried = false;
          state.feedbackTried = false;
          state.hotspotSubmitTried = false;
          state.contentClicked = new WeakSet();
          state.scrolledContainers = new WeakSet();
          // 部分课件切页后才注入题目脚本：每次换页补读一次内嵌答案表
          try {
            const fresh = buildAnswerTables();
            Object.assign(state.answers.choice, fresh.choice);
            Object.assign(state.answers.quest, fresh.quest);
          } catch {}
          const activeEl = getVisibleActivePage();
          showBubble(`当前页面：${cleanText((activeEl || {}).innerText || '').slice(0, 30)}（等待动画停止）`);
          console.log('[微伴UI] 课件页面：', pageKey, sig.slice(0, 80));
        }
        state.sig = sig;
      }

      // 当前页动画停止后，再等 3 秒
      if (!state.animDone) {
        const animResult = await waitForPageAnimationsToStop(pageKey, CONFIG.animationSettleTimeoutMs);
        if (animResult === 'changed' || currentPageKey() !== pageKey) return true;
        state.animDone = true;
        state.since = Date.now();
        showBubble(
          animResult === 'timeout'
            ? '动画等待超时，再等 3 秒后继续…'
            : '页面动画已停止，等待 3 秒后继续…'
        );
        await sleep(CONFIG.postAnimationWaitMs);
        return true;
      }

      // 阅读停顿中随机移动指针
      if (now - (state.lastMove || 0) > randInt(4500, 8500)) {
        moveMouseSynthetically(document);
        state.lastMove = now;
      }

      if (await handleFeedbackPage(state)) return true;
      if (await handleResultPage(state)) return true;
      if (await handleOptionQuiz(state)) return true;
      if (await handleAqQuiz(state)) return true;
      if (await handleQuestList(state)) return true;
      if (await handleCustomRadio(state)) return true;
      if (now - state.since > 2500 && (await handleHotspots(state))) return true;
      // 点开当前页的“可点内容展开控件”（p26bg / box1imgfile / dtfil / cursor:pointer 叶节点等）
      if (now - state.since > 2500 && (await handleContentExpanders(state))) return true;

      if (isEndPage()) {
        if (await clickFinishButtonIfAny()) return true;
        showBubble('已到结束页，但没有可点击的完成按钮，等待页面反馈…', 'warn');
        return false;
      }

      const beforeSig = sig;
      const candidate = findForwardCandidate(state);
      if (candidate) {
        state.tried.add(candidate.key);
        showBubble(`点击前进控件：${candidate.label}`);
        await humanClick(candidate.el, '前进：' + candidate.label);
        await sleep(randInt(800, 1400));
        if (pageSignature() !== beforeSig) {
          await sleep(randInt(CONFIG.clickPauseMinMs, CONFIG.clickPauseMaxMs));
          return true;
        }
        return true;
      }

      const textBtn = findButtonByFunctionText();
      if (textBtn) {
        showBubble(`点击功能按钮：${cleanText(textBtn.innerText)}`);
        await humanClick(textBtn, cleanText(textBtn.innerText));
        await sleep(randInt(900, 2000));
        return true;
      }

      // 没有任何按钮时，兜底模拟一次“向上滑动”，兼容只认滑动/手势的课件
      if (Date.now() - (state.lastSwipe || 0) > 2500) {
        const activeEl = getVisibleActivePage();
        if (activeEl) {
          state.lastSwipe = Date.now();
          showBubble('没有找到按钮，尝试向上滑动页面…');
          await swipeUpOnElement(activeEl);
          await sleep(randInt(900, 1600));
          return true;
        }
      }

      return false;
    }

    // ── 课件主循环 ───────────────────────────────────────────
    // 课件超时或连续异常：停止本课件并通知父页面跳过它，避免父页面一直空等
    function failCourse(reason) {
      if (FINISHED) return;
      FINISHED = true;
      ACTIVE = false;
      showBubble(reason, 'err');
      notifyStatus(reason, true);
      postToParents({ type: 'WEIBAN_UI_COURSE_FAILED', reason });
    }

    async function runCoursewareLoop() {
      console.log('[微伴UI] 课件自动化启动');
      const state = {
        sig: '',
        pageKey: '',
        since: Date.now(),
        animDone: false,
        contentClicked: new WeakSet(),
        scrolledContainers: new WeakSet(),
        hotspots: new Set(),
        tried: new Set(),
        quizTried: false,
        optionQuizTried: false,
        resultTried: false,
        questTried: false,
        radioTried: false,
        feedbackTried: false,
        hotspotSubmitTried: false,
        wrongAnswers: new Map(),
        attemptedCombos: new Map(),
        lastQuiz: null,
        lastMove: 0,
        answers: buildAnswerTables(),
      };

      // 同一门课里可能有多个视频（或多个 <video> 元素）：每个元素只自动看完一次
      const finishedVideos = new WeakSet();
      const nextVideo = () => {
        const info = findVisibleVideo();
        return info && !finishedVideos.has(info.video) ? info : null;
      };
      let scrollDone = false;
      let idle = 0;
      let lastCompletionCheck = 0;
      let errorCount = 0;
      let lastErrorAt = 0;
      // 单门课超时只统计“实际在学”的时间：手动暂停的时长不计入，避免暂停回来立刻被判超时
      let activeMs = 0;
      let activeSince = 0;

      for (;;) {
        if (FINISHED) return;
        if (!ACTIVE) {
          if (activeSince) {
            activeMs += Date.now() - activeSince;
            activeSince = 0;
          }
          await sleep(500);
          continue;
        }
        if (!activeSince) activeSince = Date.now();
        if (activeMs + (Date.now() - activeSince) > CONFIG.maxCourseMinutes * 60 * 1000) {
          failCourse('单门课学习超时，已停止自动操作并跳过该课程。');
          return;
        }

        try {
          const ok = await guardCourseware();
          if (!ok) continue;
          if (FINISHED) return;

          if (Date.now() - lastCompletionCheck > 2000) {
            if (await handleCompletionPopup()) return;
            lastCompletionCheck = Date.now();
          }

          // 1. 视频
          const videoInfo = nextVideo();
          if (videoInfo) {
            await watchVideo(videoInfo);
            finishedVideos.add(videoInfo.video);
            scrollDone = false;
            idle = 0;
            continue;
          }

          // 2. 交互式幻灯片 / 微测验
          if (isInteractivePage()) {
            const progressed = await stepInteractive(state);
            if (progressed) {
              idle = 0;
              continue;
            }
          }

          // 2.5 老版 CreateJS / Flash 画布课件：点击画布里的“点击继续”
          const canvasClicked = await clickCreateJSContinue();
          if (canvasClicked) {
            idle = 0;
            continue;
          }

          // 3. 长文（还有没看完的视频时先不滚走）
          if (!scrollDone && articleScrollable() && !nextVideo()) {
            await scrollArticleSlowly();
            scrollDone = true;
            idle = 0;
            continue;
          }

          // 4. 按文字找“开始/继续/完成”
          const textBtn = findButtonByFunctionText();
          if (textBtn) {
            showBubble(`点击功能按钮：${cleanText(textBtn.innerText)}`);
            await humanClick(textBtn, cleanText(textBtn.innerText));
            idle = 0;
            await sleep(randInt(900, 1800));
            continue;
          }

          await sleep(1600);
          idle++;
          if (idle === 12) showBubble('当前页面没有可点控件，等待页面变化…', 'warn');
          if (idle === 40) {
            showBubble('长时间没有可操作控件，请手动查看课件。', 'warn');
            idle = 0;
            await sleep(10000);
          }
        } catch (err) {
          // 平台异常（701 等）继续向上抛，由 startCourseware 的 catch 统一收尾
          if (err && err.name === 'AbnormalError') throw err;
          // 只统计 90 秒内接连出现的错误；偶发一次（例如切页瞬间视频元素消失）重试即可
          const nowErr = Date.now();
          errorCount = nowErr - lastErrorAt < 90000 ? errorCount + 1 : 1;
          lastErrorAt = nowErr;
          console.error('[微伴UI] 课件步骤异常：', err);
          const message = err && err.message ? err.message : String(err);
          if ((err && err.fatal) || errorCount >= 6) {
            failCourse(`课件自动学习中断：${message}`);
            return;
          }
          showBubble(`课件步骤异常，稍后重试：${message}`, 'warn');
          await sleep(2500);
        }
      }
    }

    // 启动握手
    if (isTop && !isEmbeddedInWeiban()) {
      // 整页跳转：直接开始
      startCourseware();
    } else {
      bubble.set('等待外层“开始刷课”…');
      waitForRunSignal();
    }
  }
})();
