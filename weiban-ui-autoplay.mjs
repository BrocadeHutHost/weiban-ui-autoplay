#!/usr/bin/env node
/**
 * 安全微伴 · 页面级 UI 自动学习脚本
 *
 * 设计原则：
 *   1. 只通过真实鼠标/键盘事件操作页面（Playwright 的 locator.click / page.mouse）。
 *   2. 不调用 fetch/XHR、不伪造接口、不调用 finishWxCourse 等内部函数。
 *   3. 视频按正常速度播完；图文页按阅读节奏滚动；每一页保留停留时间；课程之间随机休息。
 *   4. 遇到腾讯验证码/拼图时暂停，等人工手动完成后自动继续。
 *   5. 检测到“学习行为异常 / 账号暂停学习 / 701”时立即停止。
 *
 * 运行方式见 README.md。
 */

import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ─────────────────────────────────────────────────────────────
// 配置（可用环境变量覆盖）
// ─────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(name);
const numEnv = (name, fallback) => {
  const v = process.env[name];
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const CFG = {
  cdpUrl: process.env.WEIBAN_CDP_URL || 'http://127.0.0.1:9222',
  startUrl:
    process.env.WEIBAN_URL ||
    'https://weiban.mycourse.cn/#@command:course?projectId=b1db400c-29cb-46e6-9161-97ea28673f5c&projectType=special',

  // 0 = 不限制，直到列表里没有新的未完成课程
  maxCourses: numEnv('MAX_COURSES', 0),

  // 每一页的等待时间（脚本猫版会在动画停止后再等 3 秒；Node 版直接等 3 秒）
  pageDwellMinMs: numEnv('PAGE_DWELL_MIN_MS', 3000),
  pageDwellMaxMs: numEnv('PAGE_DWELL_MAX_MS', 3000),

  // 两次点击之间的随机停顿时长
  clickPauseMinMs: numEnv('CLICK_PAUSE_MIN_MS', 250),
  clickPauseMaxMs: numEnv('CLICK_PAUSE_MAX_MS', 600),

  // 两门课之间的休息
  courseGapMinMs: numEnv('COURSE_GAP_MIN_MS', 5000),
  courseGapMaxMs: numEnv('COURSE_GAP_MAX_MS', 5000),

  // 每完成几门课安排一次长休息（0 = 关闭长休息）
  longBreakEvery: numEnv('LONG_BREAK_EVERY', 0),
  longBreakMinMs: numEnv('LONG_BREAK_MIN_MS', 0),
  longBreakMaxMs: numEnv('LONG_BREAK_MAX_MS', 0),

  // 等待人工登录 / 验证码的最长时间
  loginWaitMs: numEnv('LOGIN_WAIT_MINUTES', 20) * 60 * 1000,
  captchaWaitMs: numEnv('CAPTCHA_WAIT_MINUTES', 10) * 60 * 1000,

  // 单门课最长自动操作时间（视频很长时默认按视频长度再宽限）
  maxCourseMinutes: numEnv('MAX_COURSE_MINUTES', 120),

  debugDir: path.resolve(process.cwd(), 'debug'),
  inspect: hasFlag('--inspect'),
};

// ─────────────────────────────────────────────────────────────
// 基础工具
// ─────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
const rand = (min, max) => min + Math.random() * (max - min);
const randInt = (min, max) => Math.floor(rand(min, max + 1));
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  info: '\x1b[36m',
  ok: '\x1b[32m',
  warn: '\x1b[33m',
  err: '\x1b[31m',
  magenta: '\x1b[35m',
};

function log(level, ...args) {
  const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const color = COLORS[level] || COLORS.reset;
  const tag = level === 'ok' ? 'OK  ' : level === 'warn' ? 'WARN' : level === 'err' ? 'ERR ' : 'INFO';
  console.log(`${COLORS.dim}${time}${COLORS.reset} ${color}${tag}${COLORS.reset} ${args.join(' ')}`);
}

class AbnormalLockError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AbnormalLockError';
  }
}

class CancelledError extends Error {
  constructor(message = '已取消') {
    super(message);
    this.name = 'CancelledError';
  }
}

// ─────────────────────────────────────────────────────────────
// 真实鼠标移动与点击
// ─────────────────────────────────────────────────────────────

const mouseState = new WeakMap(); // page -> {x, y}

async function humanMove(page, x, y, { quick = false } = {}) {
  const from = mouseState.get(page) || { x: x + rand(-140, 140), y: y + rand(-100, 100) };
  const steps = quick ? randInt(6, 10) : randInt(14, 26);
  const cp1 = {
    x: from.x + (x - from.x) * rand(0.2, 0.42) + rand(-35, 35),
    y: from.y + (y - from.y) * rand(0.2, 0.42) + rand(-35, 35),
  };
  const cp2 = {
    x: from.x + (x - from.x) * rand(0.58, 0.82) + rand(-25, 25),
    y: from.y + (y - from.y) * rand(0.58, 0.82) + rand(-25, 25),
  };

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const u = 1 - e;
    const px = u * u * u * from.x + 3 * u * u * e * cp1.x + 3 * u * e * e * cp2.x + e * e * e * x;
    const py = u * u * u * from.y + 3 * u * u * e * cp1.y + 3 * u * e * e * cp2.y + e * e * e * y;
    await page.mouse.move(px + rand(-1.2, 1.2), py + rand(-1.2, 1.2));
    await sleep(randInt(8, 22));
  }
  await page.mouse.move(x, y);
  mouseState.set(page, { x, y });
}

async function pauseClick() {
  await sleep(randInt(CFG.clickPauseMinMs, CFG.clickPauseMaxMs));
}

async function trustedClick(page, locator, { label = '' } = {}) {
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  await sleep(randInt(350, 900));

  const box = await locator.boundingBox();
  if (!box || box.width < 1 || box.height < 1) {
    throw new Error(`元素没有可点击区域：${label || locator}`);
  }

  // 随机点元素中部，避免每次都精准命中几何中心
  const pos = {
    x: box.width * rand(0.34, 0.66),
    y: box.height * rand(0.34, 0.66),
  };

  await humanMove(page, box.x + pos.x, box.y + pos.y);
  await sleep(randInt(120, 380));

  // locator.click 使用浏览器级鼠标事件（isTrusted = true）
  await locator.click({ position: pos, delay: randInt(55, 150), timeout: 12000 });

  await sleep(randInt(140, 340));
  // 点击后轻微移开
  await humanMove(page, box.x + box.width + rand(-25, 30), box.y + box.height + rand(-18, 25), { quick: true })
    .catch(() => {});
}

async function trustedClickAt(page, x, y, { label = '' } = {}) {
  await humanMove(page, x, y);
  await sleep(randInt(100, 260));
  await page.mouse.down();
  await sleep(randInt(55, 150));
  await page.mouse.up();
  await sleep(randInt(150, 380));
  log('info', `点击坐标：${label || `${Math.round(x)},${Math.round(y)}`}`);
}

async function humanWheel(page, deltaY, { chunks = 0 } = {}) {
  const total = Math.abs(deltaY);
  if (!total) return;
  const count = chunks || Math.max(1, Math.ceil(total / randInt(180, 420)));
  const sign = Math.sign(deltaY);
  const each = total / count;
  for (let i = 0; i < count; i++) {
    await page.mouse.wheel(0, sign * each);
    await sleep(randInt(140, 360));
  }
}

async function viewportSize(page) {
  return page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })).catch(() => ({
    width: 1280,
    height: 800,
  }));
}

// ─────────────────────────────────────────────────────────────
// 安全验证 / 异常状态检测
// ─────────────────────────────────────────────────────────────

function isElementVisibleInFrame() {
  // 该函数只会在浏览器页面里执行（通过 evaluate 传入）
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0;
  };

  const text = document.body ? document.body.innerText || '' : '';
  if (/拖动下方拼图完成验证|请完成安全验证|安全验证\s*$/m.test(text.slice(-1500))) {
    const captchaish = [...document.querySelectorAll('div,section,iframe')].some((el) => {
      const id = String(el.id || '');
      const cls = String(el.className || '');
      return /captcha|tCaptcha|tencent-captcha/i.test(id + ' ' + cls) && visible(el);
    });
    if (captchaish) return true;
  }

  return [...document.querySelectorAll(
    '#tCaptchaDyContent, #tcaptcha_transform_dy, .tencent-captcha-dy__warp, ' +
      '.tencent-captcha-dy__full-header-wrap, iframe[src*="captcha"], iframe[src*="turing"]',
  )].some(visible);
}

function scopedPages(context, pages) {
  const list = pages == null ? context.pages() : Array.isArray(pages) ? pages : [pages];
  return [...new Set(list.filter((p) => p && !p.isClosed()))];
}

async function captchaVisible(context, pages = null) {
  for (const page of scopedPages(context, pages)) {
    for (const frame of page.frames()) {
      try {
        const hit = await frame.evaluate(isElementVisibleInFrame);
        if (hit) return true;
      } catch {
        // 跨域导航中的 frame 可能短暂不可用
      }
    }
  }
  return false;
}

async function abnormalDetected(context, pages = null) {
  for (const page of scopedPages(context, pages)) {
    try {
      const url = page.url();
      if (/access-denial/i.test(url) || /status=701\b/i.test(url)) return true;
    } catch {}

    for (const frame of page.frames()) {
      try {
        const text = await frame.evaluate(() => (document.body ? document.body.innerText.slice(0, 5000) : ''));
        if (/系统检测到你的学习行为异常|账号将暂停学习|学习行为异常.*暂停/i.test(text)) return true;
        if (/Status:\s*701\b|请求失败!\s*Status:\s*701/i.test(text)) return true;
      } catch {}
    }
  }
  return false;
}

async function notifyManualCaptcha(context, pages = null) {
  try {
    const list = scopedPages(context, pages);
    if (list[0]) await list[0].bringToFront().catch(() => {});
  } catch {}
}

async function guardContext(context, { action = '', pages = null } = {}) {
  const scope = scopedPages(context, pages);
  if (await abnormalDetected(context, scope)) {
    throw new AbnormalLockError('检测到平台异常学习提示（学习行为异常 / 账号暂停学习 / 701）');
  }

  if (!(await captchaVisible(context, scope))) return;

  log('warn', `检测到安全验证${action ? `（${action}）` : ''}：请在浏览器里手动拖动拼图/完成验证。`);
  log('warn', '脚本已暂停，不会操作验证码；验证通过后会自动继续。');
  await notifyManualCaptcha(context, scope);

  const started = Date.now();
  while (Date.now() - started < CFG.captchaWaitMs) {
    await sleep(1500);
    if (await abnormalDetected(context, scope)) {
      throw new AbnormalLockError('等待验证码期间出现异常学习提示');
    }
    if (!(await captchaVisible(context, scope))) {
      log('ok', '安全验证已通过，继续执行。');
      await sleep(randInt(1200, 2600));
      return;
    }
  }
  throw new Error('等待人工完成安全验证超时');
}

async function saveDebugScreenshot(page, prefix) {
  try {
    await fs.mkdir(CFG.debugDir, { recursive: true });
    const name = `${prefix}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    const target = path.join(CFG.debugDir, name);
    await page.screenshot({ path: target, fullPage: false, timeout: 15000 });
    log('info', `已保存截图：${target}`);
    return target;
  } catch (err) {
    log('warn', `保存截图失败：${err.message}`);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// 页面导航：课程列表、登录、验证码
// ─────────────────────────────────────────────────────────────

function deriveUrls(startUrl) {
  try {
    const u = new URL(startUrl);
    const hash = u.hash || '';
    const q = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
    const params = new URLSearchParams(q);
    const projectId = params.get('projectId');
    const projectType = params.get('projectType');

    let listUrl = startUrl;
    if (projectId && projectType) {
      listUrl = `${u.origin}/#/course?projectId=${encodeURIComponent(projectId)}&projectType=${encodeURIComponent(
        projectType,
      )}`;
    }
    return { listUrl, projectId, projectType };
  } catch {
    return { listUrl: startUrl, projectId: null, projectType: null };
  }
}

async function isCourseListVisible(page) {
  try {
    return await page.evaluate(() => {
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden';
      };
      const tabs = [...document.querySelectorAll('.van-tab')].filter(
        (el) => visible(el) && /课程|必修|选修|学习|考试/.test(el.innerText || ''),
      );
      const cards = [...document.querySelectorAll('.img-texts-item')].filter(visible);
      return tabs.length > 0 || cards.length > 0;
    });
  } catch {
    return false;
  }
}

async function isLoginVisible(page) {
  try {
    return await page.evaluate(() => {
      if (/\/login/i.test(location.hash) || /\/login/i.test(location.pathname)) return true;
      const txt = document.body ? document.body.innerText.slice(0, 1500) : '';
      const visible = (el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden';
      };
      if (/登录|学号|账号/.test(txt) && [...document.querySelectorAll('input')].some(visible)) return true;
      return false;
    });
  } catch {
    return false;
  }
}

async function ensureCourseList(context, page) {
  const { listUrl } = deriveUrls(CFG.startUrl);
  const deadline = Date.now() + CFG.loginWaitMs;
  let lastHint = 0;
  let lastNav = 0;
  let navigatedList = false;

  while (Date.now() < deadline) {
    await guardContext(context, { action: '进入课程列表', pages: [page] });

    if (await isCourseListVisible(page)) {
      log('ok', '课程列表已就绪。');
      return listUrl;
    }

    if (await isLoginVisible(page)) {
      if (Date.now() - lastHint > 15000) {
        log('warn', '请在浏览器窗口中手动登录并完成登录验证码，脚本会等待。');
        lastHint = Date.now();
      }
      await sleep(1200);
      continue;
    }

    // 不在登录页但还没出现课程列表：可能是登录成功后跳到了首页，或者 hash 命令没有被解析
    if (Date.now() - lastNav > 6000) {
      const target = navigatedList ? CFG.startUrl : listUrl;
      log('info', `打开课程列表：${target}`);
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((err) => {
        log('warn', `打开页面失败：${err.message}`);
      });
      lastNav = Date.now();
      navigatedList = true;
      await sleep(2000);
      continue;
    }

    await sleep(900);
  }

  throw new Error('等待课程列表/登录超时');
}

// ─────────────────────────────────────────────────────────────
// 课程列表：选择未完成课程
// ─────────────────────────────────────────────────────────────

async function findNextCourse(page, attempted) {
  const tabs = page.locator('.van-tab');
  const tabCount = await tabs.count().catch(() => 0);

  for (let ti = 0; ti < tabCount; ti++) {
    const tab = tabs.nth(ti);
    if (!(await tab.isVisible().catch(() => false))) continue;

    const tabLabel = ((await tab.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (/考试/.test(tabLabel)) continue;

    const active = await tab.evaluate((el) => el.classList.contains('van-tab--active')).catch(() => false);
    if (!active) {
      log('info', `切换到标签：${tabLabel}`);
      await trustedClick(page, tab, { label: `标签 ${tabLabel}` });
      await sleep(randInt(1500, 2800));
    }

    // 等当前标签的数据渲染
    for (let w = 0; w < 12; w++) {
      if (await page.locator('.img-texts-item, .van-collapse-item, .van-empty, .van-list__finished-text').count()) {
        break;
      }
      await sleep(500);
    }

    // 1) 平铺列表模式（projectMode != 1）
    const flat = await pickFromItems(page, page.locator('.img-texts-item:not(.passed)'), attempted);
    if (flat) return { ...flat, tabLabel };

    // 2) 折叠分类模式
    const categories = page.locator('.van-collapse-item');
    const categoryCount = await categories.count().catch(() => 0);

    for (let ci = 0; ci < categoryCount; ci++) {
      const cat = categories.nth(ci);
      if (!(await cat.isVisible().catch(() => false))) continue;

      const title = cat.locator('.van-collapse-item__title').first();
      if (!(await title.isVisible().catch(() => false))) continue;

      const titleText = ((await title.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      const countMatch = titleText.match(/(\d+)\s*\/\s*(\d+)/);
      if (countMatch && Number(countMatch[1]) >= Number(countMatch[2])) continue;

      // 展开分类
      const content = cat.locator('.van-collapse-item__content').first();
      const contentVisible = await content.isVisible().catch(() => false);
      if (!contentVisible) {
        log('info', `展开分类：${titleText || `#${ci + 1}`}`);
        await trustedClick(page, title, { label: `分类 ${titleText}` });
        await sleep(randInt(1600, 3000));
      }

      // 等待课程条目
      for (let w = 0; w < 10; w++) {
        const picked = await pickFromItems(page, cat.locator('.img-texts-item:not(.passed)'), attempted);
        if (picked) return { ...picked, tabLabel, category: titleText };
        if (await cat.locator('.van-list, .van-list__loading').count()) {
          await humanWheel(page, 700);
          await sleep(1200);
        } else {
          await sleep(400);
        }
      }
    }

    // 3) 若该标签是分页列表，向下滚动尝试加载更多
    const beforeCount = await page.locator('.img-texts-item').count().catch(() => 0);
    await humanWheel(page, 1200);
    await sleep(1800);
    const afterCount = await page.locator('.img-texts-item').count().catch(() => 0);
    if (afterCount > beforeCount) {
      const picked = await pickFromItems(page, page.locator('.img-texts-item:not(.passed)'), attempted);
      if (picked) return { ...picked, tabLabel };
    }
  }

  return null;
}

async function pickFromItems(page, items, attempted) {
  const count = await items.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const item = items.nth(i);
    if (!(await item.isVisible().catch(() => false))) continue;
    const name = ((await item.locator('h5.title').innerText().catch(() => '')) || '').trim();
    if (!name) continue;
    if (attempted.has(name)) continue;
    return { locator: item, name };
  }
  return null;
}

// ─────────────────────────────────────────────────────────────
// 进入课程 / 等待课件
// ─────────────────────────────────────────────────────────────

function isCourseFrameUrl(url) {
  try {
    const u = new URL(url);
    return /(^|\.)mycourse\.cn$/i.test(u.hostname) && !/weiban\.mycourse\.cn/i.test(u.hostname);
  } catch {
    return false;
  }
}

async function waitForCourseOpen(context, outerPage, existingPages) {
  const deadline = Date.now() + 45000;

  while (Date.now() < deadline) {
    await guardContext(context, {
      action: '打开课程',
      pages: [outerPage, ...context.pages().filter((p) => !existingPages.has(p))],
    });

    // 少数课程会直接整页跳转到课件域名
    if (isCourseFrameUrl(outerPage.url())) {
      log('info', `课件在当前标签页打开：${outerPage.url()}`);
      return { workPage: outerPage, isPopupPage: false };
    }

    const newPage = context.pages().find((p) => !existingPages.has(p) && !p.isClosed());
    if (newPage) {
      await newPage.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
      log('info', `课件在新标签页打开：${newPage.url()}`);
      await newPage.bringToFront().catch(() => {});
      return { workPage: newPage, isPopupPage: true };
    }

    const frames = outerPage.frames().filter((f) => isCourseFrameUrl(f.url()));
    if (frames.length) {
      const frame = frames[0];
      log('info', `课件 iframe 已加载：${frame.url()}`);
      await outerPage.bringToFront().catch(() => {});
      return { workPage: outerPage, isPopupPage: false };
    }

    await sleep(1000);
  }

  throw new Error('点击课程后没有等到课件页面');
}

function courseFramesOf(session) {
  const frames = session.workPage.frames();
  const out = frames.filter((f) => isCourseFrameUrl(f.url()));
  if (!out.length && session.isPopupPage) return frames;
  return out;
}

async function frameBodyText(frame) {
  try {
    return await frame.evaluate(() => (document.body ? document.body.innerText : ''));
  } catch {
    return '';
  }
}

async function waitForCoursewareReady(context, session) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    await guardContext(context, { action: '等待课件加载', pages: [session.outerPage, session.workPage] });

    const frames = courseFramesOf(session);
    for (const frame of frames) {
      try {
        const ready = await frame.evaluate(() => {
          const visible = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return r.width > 5 && r.height > 5 && cs.display !== 'none' && cs.visibility !== 'hidden';
          };
          if (document.querySelector('.page-item, .page-active, .btn-start, .page-start-btn')) return true;
          if ([...document.querySelectorAll('video')].some(visible)) return true;
          if (document.querySelector('.pop-jsv, .page-end')) return true;
          return false;
        });
        if (ready) {
          log('ok', '课件界面已就绪。');
          return frame;
        }
      } catch {}
    }
    await sleep(800);
  }
  // 有些页面是纯长文，没有上述控件，只要 frame 有内容也继续
  const frames = courseFramesOf(session);
  return frames[0] || null;
}

// ─────────────────────────────────────────────────────────────
// 脚本缓存与答案解析（只读页面已加载的 JS，不额外发请求）
// ─────────────────────────────────────────────────────────────

const scriptTextByUrl = new Map();

function attachPageBasics(page) {
  page.on('response', (response) => {
    try {
      const url = response.url();
      if (!/\.js(\?|$)/i.test(url)) return;
      const headers = response.headers();
      const len = Number(headers['content-length'] || 0);
      if (len > 5 * 1024 * 1024) return;
      response
        .text()
        .then((text) => {
          if (text && text.length < 5 * 1024 * 1024) scriptTextByUrl.set(url, text);
        })
        .catch(() => {});
    } catch {}
  });

  page.on('dialog', async (dialog) => {
    const msg = dialog.message();
    log('warn', `页面弹窗：${msg}`);
    try {
      await dialog.accept();
    } catch {}
  });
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

async function buildAnswerTables(frames) {
  const choice = {};
  const quest = {};
  const chunks = [];

  for (const frame of frames) {
    try {
      const inlineScripts = await frame
        .locator('script:not([src])')
        .evaluateAll((els) => els.map((e) => e.textContent || '').filter(Boolean));
      chunks.push(...inlineScripts);
    } catch {}
  }

  // 页面已加载过的同源课程脚本
  for (const [url, text] of scriptTextByUrl.entries()) {
    if (/mycourse\.cn/i.test(url)) chunks.push(text);
  }

  for (const src of chunks) {
    Object.assign(choice, parseAnswerTable(src));
    Object.assign(quest, parseQuestAnswers(src));
  }
  return { choice, quest };
}

// ─────────────────────────────────────────────────────────────
// 课件：视频
// ─────────────────────────────────────────────────────────────

function visibleVideoProbe() {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 140 || r.height < 80) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0;
  };
  return [...document.querySelectorAll('video')].map((v, i) => ({
    i,
    visible: visible(v),
    paused: v.paused,
    ended: v.ended,
    duration: Number.isFinite(v.duration) ? v.duration : 0,
    currentTime: v.currentTime || 0,
    readyState: v.readyState,
  }));
}

async function findVisibleVideo(frames) {
  for (const frame of frames) {
    try {
      const probes = await frame.evaluate(visibleVideoProbe);
      // 优先使用已加载元数据的视频；有些课件初始 readyState 为 0，也要识别出来。
      const hit = probes.find((p) => p.visible && p.readyState > 0) || probes.find((p) => p.visible);
      if (hit) return { frame, locator: frame.locator('video').nth(hit.i), probe: hit };
    } catch {}
  }
  return null;
}

async function readVideo(locator) {
  return locator
    .evaluate((v) => ({
      paused: v.paused,
      ended: v.ended,
      duration: Number.isFinite(v.duration) ? v.duration : 0,
      currentTime: v.currentTime || 0,
      readyState: v.readyState,
      muted: v.muted,
      volume: v.volume,
    }))
    .catch(() => null);
}

async function watchVideo(context, session, video) {
  const { page } = session;
  const { frame, locator } = video;
  let info = await readVideo(locator);
  if (!info) throw new Error('视频元素不可读取');

  log('info', `发现视频：时长约 ${info.duration ? Math.round(info.duration) + ' 秒' : '未知'}，正常速度播放。`);

  // 先滚到视频区域，等待视频加载出元数据，再点击视频画面中央播放
  await locator.scrollIntoViewIfNeeded({ timeout: 8000 }).catch(() => {});
  await sleep(randInt(1000, 2200));

  const loadDeadline = Date.now() + 25000;
  while (info && info.readyState === 0 && Date.now() < loadDeadline) {
    await sleep(1000);
    info = await readVideo(locator);
  }
  if (info && info.readyState === 0) {
    log('warn', '视频尚未加载出元数据，仍尝试点击播放。');
  }

  if (!info.ended) {
    await trustedClick(page, locator, { label: '视频画面' });
    await sleep(1800);
    info = await readVideo(locator);

    if (info && info.paused && !info.ended) {
      log('info', '视频仍未播放，尝试聚焦后按空格。');
      await page.keyboard.press('Space');
      await sleep(1600);
      info = await readVideo(locator);
    }

    if (info && info.paused && !info.ended) {
      const box = await locator.boundingBox();
      if (box) {
        // 悬停到视频底部左侧，唤起原生控件后点击播放按钮
        await humanMove(page, box.x + 24, box.y + box.height - 22);
        await sleep(500);
        await trustedClickAt(page, box.x + 24, box.y + box.height - 24, { label: '视频播放按钮' });
        await sleep(1800);
        info = await readVideo(locator);
      }
    }

    // 有些课件使用自定义播放遮罩
    if (info && info.paused && !info.ended) {
      const candidates = [
        frame.locator('[class*="play"]:visible').first(),
        frame.locator('[class*="video-btn"]:visible').first(),
        frame.locator('text=点击播放').first(),
      ];
      for (const c of candidates) {
        if (!(await c.isVisible().catch(() => false))) continue;
        await trustedClick(page, c, { label: '播放按钮' }).catch(() => {});
        await sleep(1500);
        info = await readVideo(locator);
        if (!info || !info.paused || info.ended) break;
      }
    }
  }

  info = await readVideo(locator);
  if (!info) throw new Error('视频播放状态读取失败');
  if (info.paused && !info.ended) {
    throw new Error('视频未能开始播放（可能需要更强的人工交互）');
  }

  const maxWait = Math.max(
    CFG.maxCourseMinutes * 60 * 1000,
    (info.duration || 600) * 1000 + 5 * 60 * 1000,
  );
  const started = Date.now();
  let lastReport = 0;
  let lastKick = 0;
  let lastJitter = Date.now();

  while (Date.now() - started < maxWait) {
    await guardContext(context, { action: '视频播放中', pages: [session.outerPage, session.workPage] });
    info = await readVideo(locator);
    if (!info) throw new Error('视频元素已消失');
    if (info.ended || (info.duration > 0 && info.currentTime >= info.duration - 0.35)) {
      log('ok', `视频已播放结束（${Math.round(info.currentTime)} / ${Math.round(info.duration)} 秒）。`);
      await sleep(randInt(2500, 5500));
      return;
    }

    // 正常播放时只等待，不切倍速、不跳进度
    if (info.paused && info.currentTime > 0.5 && Date.now() - lastKick > 15000) {
      log('warn', '视频中途暂停，点击画面继续。');
      await trustedClick(page, locator, { label: '继续播放' }).catch(() => {});
      lastKick = Date.now();
    }

    if (Date.now() - lastReport > 60000) {
      const pct = info.duration ? Math.round((info.currentTime / info.duration) * 100) : 0;
      log('info', `视频进度：${Math.round(info.currentTime)} 秒${info.duration ? ` / ${Math.round(info.duration)} 秒（${pct}%）` : ''}`);
      lastReport = Date.now();
    }

    // 视频播放期间偶尔移动一下鼠标，但不要点击暂停
    if (Date.now() - lastJitter > randInt(22000, 45000)) {
      const size = await viewportSize(page);
      await humanMove(page, size.width * rand(0.15, 0.85), size.height * rand(0.12, 0.25), { quick: true }).catch(() => {});
      lastJitter = Date.now();
    }

    await sleep(2000);
  }
  throw new Error('等待视频播放结束超时');
}

// ─────────────────────────────────────────────────────────────
// 课件：长文滚动
// ─────────────────────────────────────────────────────────────

async function frameScrollInfo(frame) {
  return frame
    .evaluate(() => {
      const se = document.scrollingElement || document.documentElement;
      const max = Math.max(se.scrollHeight, document.body ? document.body.scrollHeight : 0) - window.innerHeight;
      return {
        y: window.scrollY || se.scrollTop || 0,
        max: Math.max(0, max),
        height: Math.max(se.scrollHeight, document.body ? document.body.scrollHeight : 0),
        viewport: window.innerHeight,
        textLen: document.body ? (document.body.innerText || '').length : 0,
      };
    })
    .catch(() => ({ y: 0, max: 0, height: 0, viewport: 0, textLen: 0 }));
}

async function articleScrollable(frames) {
  let best = null;
  for (const frame of frames) {
    const info = await frameScrollInfo(frame);
    if (info.max > 300 && info.textLen > 300) {
      if (!best || info.max > best.info.max) best = { frame, info };
    }
  }
  return best;
}

async function scrollArticleSlowly(context, session, frame) {
  const { page } = session;
  let info = await frameScrollInfo(frame);
  log('info', `开始模拟阅读并滚动长文（约 ${Math.round(info.height)} px，剩余 ${Math.round(info.max)} px）。`);

  // 鼠标放到页面中下部，滚动鼠标滚轮
  const size = await viewportSize(page);
  await humanMove(page, size.width * rand(0.45, 0.55), size.height * rand(0.62, 0.76));

  let stagnant = 0;
  let lastY = info.y;
  for (let i = 0; i < 160; i++) {
    await guardContext(context, { action: '阅读长文', pages: [session.outerPage, session.workPage] });
    if (info.y >= info.max - 12) break;

    const remain = info.max - info.y;
    const delta = Math.min(remain, randInt(220, 560));
    await page.mouse.wheel(0, delta);

    // 模拟阅读停顿：每屏 1.8–4.5 秒
    const wait = info.textLen > 5000 ? randInt(2200, 4800) : randInt(1600, 3200);
    const slices = Math.ceil(wait / 900);
    for (let s = 0; s < slices; s++) await sleep(wait / slices);

    info = await frameScrollInfo(frame);
    if (Math.abs(info.y - lastY) < 2) stagnant++;
    else stagnant = 0;
    lastY = info.y;
    if (stagnant >= 4) break;
  }

  info = await frameScrollInfo(frame);
  log('info', `长文滚动结束（${Math.round(info.y)} / ${Math.round(info.max)} px），等待页面自身结算。`);
  await sleep(randInt(3000, 6000));
}

// ─────────────────────────────────────────────────────────────
// 课件：交互式页面（翻页、微测验、互动热点）
// ─────────────────────────────────────────────────────────────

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

async function pageSignature(frame) {
  return frame
    .evaluate(() => {
      const active =
        document.querySelector('.page-item.page-active') ||
        document.querySelector('.page-active') ||
        document.querySelector('.page-end');
      if (active) {
        const cls = String(active.className || '');
        const txt = (active.innerText || '').replace(/\s+/g, ' ').slice(0, 60);
        const rec = document.querySelector('.page-reciprocal');
        const num = rec ? (rec.innerText || '').replace(/\s+/g, ' ').trim() : '';
        return `${cls}|${num}|${txt}`;
      }
      const start = document.querySelector('.btn-start, .page-start-btn, .pri-start-btn');
      if (start) return `start|${(start.innerText || '').trim()}|${location.hash}`;
      return `misc|${(document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 80)}|${location.hash}`;
    })
    .catch(() => '');
}

async function bodyTextLength(frame) {
  try {
    return await frame.evaluate(() => (document.body ? (document.body.innerText || '').replace(/\s+/g, '').length : 0));
  } catch {
    return 0;
  }
}

function dwellForTextLength(len) {
  const desired = 7000 + len * 50 + randInt(0, 3000);
  return clamp(desired, CFG.pageDwellMinMs, CFG.pageDwellMaxMs);
}

async function isInteractiveFrame(frame) {
  try {
    return await frame.evaluate(() => {
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0;
      };
      const selectors = [
        '.page-item', '.page-active', '.btn-start', '.page-start-btn',
        '.page-radio', '.aq-item-label', '.ques-list-item', '.page-end',
      ];
      return selectors.some((sel) => [...document.querySelectorAll(sel)].some(visible));
    });
  } catch {
    return false;
  }
}

async function findInteractiveFrame(frames) {
  for (const frame of frames) {
    if (await isInteractiveFrame(frame)) return frame;
  }
  return null;
}

async function visibleLocator(frame, selector) {
  let loc;
  try {
    loc = frame.locator(selector);
    const count = await loc.count();
    for (let i = 0; i < count; i++) {
      const one = loc.nth(i);
      if (await one.isVisible().catch(() => false)) return one;
    }
  } catch {}
  return null;
}

async function visibleInside(frame, activeSelector, classHint) {
  return visibleLocator(frame, `${activeSelector} [class*="${classHint}"]`);
}

async function isEndPage(frame) {
  try {
    return await frame.evaluate(() => {
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden';
      };
      const end = document.querySelector('.page-end.page-active');
      if (end && visible(end)) return true;
      return [...document.querySelectorAll('.page-end, .page-success')].some(visible);
    });
  } catch {
    return false;
  }
}

async function clickFinishButtonIfAny(page, frame) {
  const selectors = [
    '.page-active .btn-next-end',
    '.page-active .page-end-button',
    '.page-active .success-button',
    '.btn-next-end',
    '.page-end-button',
    '.success-button',
    '.page-end [class*="btn"]',
    '.page-success [class*="btn"]',
  ];
  for (const sel of selectors) {
    const loc = await visibleLocator(frame, sel);
    if (!loc) continue;
    await trustedClick(page, loc, { label: '完成按钮' });
    await sleep(randInt(1200, 2600));
    return true;
  }
  return false;
}

async function handleFeedbackPage(page, frame) {
  const activeClass = await frame
    .evaluate(() => {
      const a = document.querySelector('.page-item.page-active') || document.querySelector('.page-active');
      return a ? String(a.className || '') : '';
    })
    .catch(() => '');
  if (!/page-(at|af)\d/.test(activeClass)) return false;

  log('info', '答题反馈页，点击继续。');
  await sleep(randInt(1500, 3200));
  for (const sel of ['.page-active .btn-at', '.page-active .btn-ce', '.page-active .question-continue', '.page-active .btn-next', '.btn-at', '.btn-ce']) {
    const loc = await visibleLocator(frame, sel);
    if (!loc) continue;
    await trustedClick(page, loc, { label: '继续' });
    return true;
  }
  return false;
}

async function handleAqQuiz(page, frame, answers) {
  let info;
  try {
    info = await frame.evaluate(() => {
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0;
      };
      const labels = [...document.querySelectorAll('.aq-item-label')];
      const items = [];
      labels.forEach((label, idx) => {
        if (!visible(label)) return;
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
      const submit = [...document.querySelectorAll('[class*="btn-aq"]')].some(visible);
      return { items, submit };
    });
  } catch {
    return false;
  }

  if (!info.items.length) return false;

  const groupName = info.items.find((x) => x.name)?.name || '';
  const answer = groupName ? answers.choice[groupName]?.answers || [] : [];
  let targets = answer.length
    ? info.items.filter((it) => answer.some((a) => a.toUpperCase() === it.value.toUpperCase()))
    : [];

  if (!targets.length) {
    // 没有答案表时只选第一个，避免全选造成异常
    targets = [info.items[0]];
    log('warn', '微测验未找到页面答案表，先选择第一个选项。');
  } else {
    log('info', `微测验按页面答案选择：${answer.join(',')}`);
  }

  // 取消旧选项（主要针对多选）
  for (const it of info.items) {
    if (it.checked && !targets.some((t) => t.idx === it.idx)) {
      const label = frame.locator('.aq-item-label').nth(it.idx);
      await trustedClick(page, label, { label: '取消选项' }).catch(() => {});
      await sleep(randInt(300, 800));
    }
  }

  for (const t of targets) {
    if (t.checked) continue;
    const label = frame.locator('.aq-item-label').nth(t.idx);
    await trustedClick(page, label, { label: `选项 ${t.value}` });
    await sleep(randInt(550, 1300));
  }

  await sleep(randInt(900, 1900));
  const submit = await visibleLocator(frame, '[class*="btn-aq"]');
  if (submit) {
    await trustedClick(page, submit, { label: '提交选择题' });
    await sleep(randInt(1800, 3600));
  }
  return true;
}

async function handleQuestList(page, frame, answers) {
  let info;
  try {
    info = await frame.evaluate(() => {
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0;
      };
      const active = document.querySelector('.page-item.page-active');
      if (!active) return null;
      const cls = String(active.className || '');
      if (!/page-qs\d+/.test(cls)) return null;
      const items = [...active.querySelectorAll('.ques-list-item')].filter(visible);
      const btn = [...active.querySelectorAll('[class*="btn-ti"]')].find(visible);
      if (!items.length || !btn) return null;
      return {
        count: items.length,
        btnClass: String(btn.className || ''),
        activeClass: cls,
      };
    });
  } catch {
    return false;
  }
  if (!info) return false;

  const qsNo = /page-qs(\d+)/.exec(info.activeClass)?.[1] || '';
  const btnNo = /btn-ti-(\d+)/.exec(info.btnClass)?.[1] || String(Number(qsNo) + 1).padStart(2, '0');
  const idx = clamp(answers.quest[btnNo] ?? answers.quest[qsNo] ?? 0, 0, info.count - 1);

  log('info', `列表题：选择第 ${idx + 1} 项。`);
  const item = frame.locator('.page-item.page-active .ques-list-item').nth(idx);
  await trustedClick(page, item, { label: '列表题选项' });
  await sleep(randInt(500, 1200));
  const btn = await visibleLocator(frame, '.page-item.page-active [class*="btn-ti"]');
  if (btn) {
    await trustedClick(page, btn, { label: '提交列表题' });
    await sleep(randInt(1800, 3400));
  }
  return true;
}

async function handleCustomRadio(page, frame) {
  const radio = await visibleLocator(frame, '.page-radio');
  if (!radio) return false;

  log('info', '发现自定义单选，选择第一个选项。');
  await trustedClick(page, radio, { label: '单选选项' });
  await sleep(randInt(500, 1200));

  let submit = null;
  try {
    const pageNo = await frame.evaluate(() => {
      const el = document.querySelector('.page-active');
      const m = /(?:^|\s)page-(\d+)(?:\s|$)/.exec(String(el?.className || ''));
      return m ? m[1] : null;
    });
    if (pageNo) submit = await visibleLocator(frame, `.page-${pageNo}-btn`);
  } catch {}
  if (!submit) {
    submit = (await visibleLocator(frame, '.page-active [class*="-btn"]:not([class*="prev"])')) || null;
  }
  if (submit) {
    await trustedClick(page, submit, { label: '提交单选' });
    await sleep(randInt(1800, 3400));
  }
  return true;
}

async function handleHotspots(page, frame, state) {
  // 若互动提交按钮已出现，优先点击
  const submit = await visibleLocator(frame, '.p0511');
  if (submit) {
    log('info', '点击互动题提交。');
    await trustedClick(page, submit, { label: '互动提交' });
    await sleep(randInt(1200, 2600));
    return true;
  }

  for (const cls of HOTSPOT_CLASSES) {
    if (state.hotspots.has(cls)) continue;
    const loc = await visibleLocator(frame, `.${cls}`);
    if (!loc) continue;
    state.hotspots.add(cls);
    log('info', `点击互动元素：${cls}`);
    await trustedClick(page, loc, { label: cls });
    await sleep(randInt(700, 1600));

    // 部分互动页点击后会出现内层返回按钮
    const innerBack = await visibleLocator(frame, '.pagebox_active .btn-prev1, .pagebox_active .btn-prev');
    if (innerBack) {
      await sleep(randInt(600, 1200));
      await trustedClick(page, innerBack, { label: '互动内页返回' });
      await sleep(randInt(500, 1000));
    }
    return true;
  }
  return false;
}

async function clickForwardCandidate(page, frame, state) {
  const active = '.page-active';
  const selectors = [];
  for (const hint of FORWARD_CLASS_HINTS) {
    selectors.push(`${active} [class*="${hint}"]`);
  }
  selectors.push('.btn-next-prev .btn-next', '.page-active .btn-next1');
  selectors.push(`${active} [class*="-btn"]`);

  const badClass = /prev|back|close|cancel|exit|return|home|sound|music|pause|play|full|share|like|collect|fresh|refresh/i;
  const badText = /上一|返回|关闭|退出|重学|重做|取消|暂停|静音|分享|点赞|收藏/i;
  const seen = new Set();

  for (const sel of selectors) {
    let locs;
    try {
      locs = frame.locator(sel);
      const count = await locs.count();
      for (let i = 0; i < count; i++) {
        const loc = locs.nth(i);
        if (seen.has(loc)) continue;
        seen.add(loc);
        if (!(await loc.isVisible().catch(() => false))) continue;
        if (!(await loc.isEnabled().catch(() => true))) continue;
        const meta = await loc
          .evaluate((el) => ({ cls: String(el.className || ''), text: (el.innerText || '').trim() }))
          .catch(() => ({ cls: '', text: '' }));
        const key = `${meta.cls}|${meta.text}`;
        if (state?.tried?.has(key)) continue;
        if (badClass.test(meta.cls)) continue;
        if (badText.test(meta.text)) continue;
        // 答题提交类不在这里点，交给专门的题目处理
        if (/btn-aq|btn-ti/.test(meta.cls)) continue;
        return { loc, meta, key };
      }
    } catch {}
  }
  return null;
}

async function clickByFunctionText(page, frame) {
  // 通过按钮文字预测功能（“继续 / 下一页 / 开始 / 完成学习”等）
  let locs;
  try {
    locs = frame.locator('a, button, div[role="button"], span[role="button"], .van-button');
    const count = await locs.count();
    const re = /^(开始学习|开始|继续学习|继续|下一页|下一步|完成学习|完成|确定|知道了)$/;
    for (let i = 0; i < count; i++) {
      const loc = locs.nth(i);
      if (!(await loc.isVisible().catch(() => false))) continue;
      const text = ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      if (!re.test(text)) continue;
      if (/关闭|取消|返回/.test(text)) continue;
      return loc;
    }
  } catch {}
  return null;
}

async function stepInteractive(context, session, frame, state) {
  const { page } = session;
  await guardContext(context, { action: '课件学习中', pages: [session.outerPage, session.workPage] });

  const sig = await pageSignature(frame);
  if (sig !== state.sig) {
    state.sig = sig;
    state.since = Date.now();
    state.hotspots = new Set();
    state.tried = new Set();
    state.dwell = dwellForTextLength(await bodyTextLength(frame));
    log('info', `当前课件页面：${sig.slice(0, 80)}（预计停留 ${Math.round(state.dwell / 1000)} 秒）`);
  }

  // 阅读停顿时偶尔轻微移动鼠标，避免页面长时间完全没有指针活动
  if (Date.now() - (state.lastMove || 0) > randInt(4500, 8500)) {
    const size = await viewportSize(page);
    await humanMove(page, size.width * rand(0.28, 0.72), size.height * rand(0.28, 0.72), { quick: true }).catch(() => {});
    state.lastMove = Date.now();
  }

  // 新页面先给出阅读/观察时间，不急着答题和点击
  if (Date.now() - state.since < 3000) {
    await sleep(randInt(1100, 1800));
    return true;
  }

  // 1) 答题反馈页
  if (await handleFeedbackPage(page, frame)) return true;

  // 2) 微测验
  if (await handleAqQuiz(page, frame, state.answers)) return true;
  if (await handleQuestList(page, frame, state.answers)) return true;
  if (await handleCustomRadio(page, frame)) return true;

  // 3) 互动热点（满足条件才会点）
  if (Date.now() - state.since > 2500 && (await handleHotspots(page, frame, state))) return true;

  const elapsed = Date.now() - state.since;
  const remaining = state.dwell - elapsed;

  // 4) 结束页
  if (await isEndPage(frame)) {
    if (remaining > 0) {
      await sleep(Math.min(remaining, 1500));
      return true;
    }
    if (await clickFinishButtonIfAny(page, frame)) return true;
    log('warn', '已到结束页，但没有找到可点击的完成按钮，等待页面自身变化。');
    return false;
  }

  // 5) 普通翻页：先继续等待，直到本页阅读时间满足
  if (remaining > 0) {
    await sleep(Math.min(remaining, 1500));
    return true;
  }

  const beforeSig = sig;
  const candidate = await clickForwardCandidate(page, frame, state);
  if (candidate) {
    state.tried.add(candidate.key);
    log('info', `点击前进控件（${candidate.meta.cls || candidate.meta.text || '按钮'}）`);
    await trustedClick(page, candidate.loc, { label: '前进' });
    await sleep(randInt(1600, 2800));
    const afterSig = await pageSignature(frame);
    if (afterSig !== beforeSig) {
      await pauseClick();
      return true;
    }
    return true;
  }

  // 6) 按功能文字兜底
  const textBtn = await clickByFunctionText(page, frame);
  if (textBtn) {
    const text = ((await textBtn.innerText().catch(() => '')) || '').trim();
    log('info', `点击功能按钮：${text}`);
    await trustedClick(page, textBtn, { label: text });
    await sleep(randInt(900, 2000));
    return true;
  }

  return false;
}

// ─────────────────────────────────────────────────────────────
// 课件：完成提示 / 返回列表
// ─────────────────────────────────────────────────────────────

async function handleCompletionPopup(context, session) {
  const { workPage } = session;
  const pages = [...new Set([workPage, ...workPage.context().pages()])];

  // 1) 评分页（#/wk/comment）
  for (const page of pages) {
    if (page.isClosed()) continue;
    try {
      if (/#\/wk\/comment/.test(page.url())) {
        const back = page.locator('.comment-footer-button');
        if (await back.isVisible().catch(() => false)) {
          log('ok', '进入课程结算页，点击“返回列表”。');
          await trustedClick(page, back, { label: '返回列表' });
          await sleep(randInt(1800, 3200));
          return true;
        }
      }
    } catch {}
  }

  // 2) 课件内的完成弹窗
  for (const frame of workPage.frames()) {
    const popup = frame.locator('.pop-jsv-prev');
    if (await popup.isVisible().catch(() => false)) {
      const title = (await frame.locator('.pop-jsv-title').first().innerText().catch(() => '恭喜你完成本微课学习！')).trim();
      log('ok', `课件完成提示：${title}`);
      await trustedClick(workPage, popup, { label: '课件返回列表' });
      await sleep(randInt(2000, 3600));
      return true;
    }
  }

  // 3) Vant 弹窗里的确定/完成
  for (const frame of [workPage.mainFrame(), ...workPage.frames()]) {
    const confirm = frame.locator('.van-dialog__confirm');
    if (await confirm.isVisible().catch(() => false)) {
      const txt = (await frame.locator('.van-dialog__message').first().innerText().catch(() => '')).trim();
      if (/完成|学完|返回|继续/.test(txt)) {
        log('info', `页面弹窗提示：${txt}，点击确认。`);
        await trustedClick(workPage, confirm, { label: '弹窗确认' });
        await sleep(randInt(1500, 3000));
        return true;
      }
    }
  }

  return false;
}

async function returnToCourseList(context, session) {
  const { outerPage, workPage, isPopupPage } = session;

  // 先等页面自身结算（完成后一般会出现弹窗/结算页）
  log('info', '等待课程结算页面出现...');
  for (let i = 0; i < 20; i++) {
    await guardContext(context, { action: '等待课程结算', pages: [session.outerPage, session.workPage] });
    if (await handleCompletionPopup(context, session)) break;
    if (await isCourseListVisible(outerPage)) break;
    if (workPage.isClosed()) break;
    await sleep(1500);
  }

  // 新标签页关闭后，回到原列表页
  if (isPopupPage && !workPage.isClosed()) {
    const stillCourse = /mycourse\.cn/i.test(workPage.url()) && !/weiban\.mycourse\.cn/i.test(workPage.url());
    if (stillCourse) {
      // 有些课件点击“返回列表”也只是在标签页内后退，最后再关闭标签页
      await workPage.close().catch(() => {});
      log('info', '已关闭课件标签页，回到课程列表。');
    } else {
      await workPage.close().catch(() => {});
    }
  }

  await outerPage.bringToFront().catch(() => {});
  await sleep(randInt(1200, 2400));

  if (await isCourseListVisible(outerPage)) return;

  // 如果仍在课程详情页，用浏览器后退按钮（Alt+Left）模拟人工返回
  log('info', '使用 Alt+Left 返回上一页。');
  await outerPage.keyboard.press('Alt+ArrowLeft').catch(() => {});
  await sleep(randInt(2000, 3500));

  if (await isCourseListVisible(outerPage)) return;

  // 最后兜底：正常打开课程列表路由（不是接口模拟）
  const { listUrl } = deriveUrls(CFG.startUrl);
  log('warn', `页面未回到列表，重新打开课程列表：${listUrl}`);
  await outerPage.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(2000);

  if (!(await isCourseListVisible(outerPage))) {
    throw new Error('返回课程列表失败');
  }
}

// ─────────────────────────────────────────────────────────────
// 单门课主流程
// ─────────────────────────────────────────────────────────────

async function studyOneCourse(context, outerPage, course) {
  const existingPages = new Set(context.pages());
  log('info', `准备进入课程：${course.name}`);

  await trustedClick(outerPage, course.locator, { label: `课程 ${course.name}` });

  const opened = await waitForCourseOpen(context, outerPage, existingPages);
  const session = {
    outerPage,
    workPage: opened.workPage,
    isPopupPage: opened.isPopupPage,
    page: opened.workPage,
    name: course.name,
  };

  try {
    await session.workPage.bringToFront().catch(() => {});

    await guardContext(context, { action: '课件加载', pages: [outerPage, session.workPage] });
    await waitForCoursewareReady(context, session);

    const frames = courseFramesOf(session);
    const answers = await buildAnswerTables(frames);

    const state = {
      sig: '',
      since: Date.now(),
      hotspots: new Set(),
      tried: new Set(),
      dwell: CFG.pageDwellMinMs,
      answers,
    };

    const started = Date.now();
    let videoDone = false;
    let scrollDone = false;
    let idle = 0;
    let lastCompletionCheck = 0;
    let completedSeen = false;

    for (let guard = 0; guard < 3000; guard++) {
      if (session.workPage.isClosed()) {
        log('warn', '课件页面已关闭。');
        break;
      }
      await guardContext(context, { action: '自动学习', pages: [outerPage, session.workPage] });

      // 页面可能已经跳到结算页或弹出完成提示
      if (Date.now() - lastCompletionCheck > 2500) {
        if (await handleCompletionPopup(context, session)) {
          completedSeen = true;
          log('ok', `课程《${course.name}》已完成。`);
          break;
        }
        lastCompletionCheck = Date.now();
      }

      const liveFrames = courseFramesOf(session);
      if (!liveFrames.length) {
        await sleep(1000);
        continue;
      }

      // 1) 视频（正常速度播放，不碰倍速/时间轴）
      if (!videoDone) {
        const video = await findVisibleVideo(liveFrames);
        if (video) {
          await watchVideo(context, session, video);
          videoDone = true;
          scrollDone = false;
          idle = 0;
          continue;
        }
      }

      // 2) 交互式页面
      const interactive = await findInteractiveFrame(liveFrames);
      if (interactive) {
        const progressed = await stepInteractive(context, session, interactive, state);
        if (progressed) {
          idle = 0;
          continue;
        }
      }

      // 3) 长文页：视频播完后按阅读节奏滚动到底部
      if (!scrollDone) {
        const scrollable = await articleScrollable(liveFrames);
        const hasVisibleVideo = await findVisibleVideo(liveFrames);
        if (scrollable && (videoDone || !hasVisibleVideo)) {
          await scrollArticleSlowly(context, session, scrollable.frame);
          scrollDone = true;
          idle = 0;
          continue;
        }
      }

      // 4) 没有识别到控件时，尝试通过功能文字找“继续/完成”等按钮
      let clickedText = false;
      for (const frame of liveFrames) {
        const btn = await clickByFunctionText(session.workPage, frame);
        if (btn) {
          const text = ((await btn.innerText().catch(() => '')) || '').trim();
          log('info', `尝试点击功能按钮：${text || '按钮'}`);
          await trustedClick(session.workPage, btn, { label: text || '按钮' }).catch(() => {});
          clickedText = true;
          break;
        }
      }
      if (clickedText) {
        idle = 0;
        await sleep(randInt(900, 1800));
        continue;
      }

      // 5) 等待页面自行变化
      await sleep(1800);
      idle++;
      if (idle === 10) log('info', '当前页面没有可点控件，继续等待页面变化…');
      if (idle > 40) {
        await saveDebugScreenshot(session.workPage, 'stuck');
        throw new Error(`课程《${course.name}》长时间没有可操作控件`);
      }

      // 粗略保护：单门课不要无限跑
      if (Date.now() - started > CFG.maxCourseMinutes * 60 * 1000) {
        throw new Error(`课程《${course.name}》超过单门课时间限制`);
      }
    }

    if (!completedSeen) {
      throw new Error(`课程《${course.name}》没有出现完成提示或结算页`);
    }

    await sleep(randInt(1500, 3000));
    await returnToCourseList(context, session);
    return true;
  } finally {
    if (session.isPopupPage && !session.workPage.isClosed()) {
      await session.workPage.close().catch(() => {});
    }
  }
}

// ─────────────────────────────────────────────────────────────
// 主循环
// ─────────────────────────────────────────────────────────────

async function connectBrowser() {
  let browser;
  try {
    browser = await chromium.connectOverCDP(CFG.cdpUrl);
  } catch (err) {
    throw new Error(
      `连接浏览器失败（${CFG.cdpUrl}）：${err.message}\n` +
        '请先运行：powershell -ExecutionPolicy Bypass -File .\\start-edge.ps1',
    );
  }

  const context = browser.contexts()[0];
  if (!context) throw new Error('浏览器没有可用的上下文');

  for (const p of context.pages()) attachPageBasics(p);
  context.on('page', attachPageBasics);

  return { browser, context };
}

async function getWeibanPage(context) {
  let page = context.pages().find((p) => !p.isClosed() && /weiban\.mycourse\.cn/i.test(p.url()));
  if (!page) {
    page = await context.newPage();
    const { listUrl } = deriveUrls(CFG.startUrl);
    await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  }
  await page.bringToFront().catch(() => {});
  return page;
}

async function inspectAll(context) {
  const pages = context.pages().filter((p) => !p.isClosed());
  for (const page of pages) {
    console.log(`\n页面：${page.url()}`);
    for (const frame of page.frames()) {
      const info = await frame
        .evaluate(() => {
          const visible = (el) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden';
          };
          const count = (sel) => [...document.querySelectorAll(sel)].filter(visible).length;
          return {
            url: location.href,
            title: document.title,
            body: (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 180),
            counts: {
              '.img-texts-item': count('.img-texts-item'),
              '.van-collapse-item': count('.van-collapse-item'),
              '.page-item': count('.page-item'),
              '.page-active': count('.page-active'),
              'video': count('video'),
              '.btn-next': count('.btn-next'),
              '.btn-start': count('.btn-start'),
              '.aq-item-label': count('.aq-item-label'),
              '.pop-jsv': count('.pop-jsv'),
              'captcha': count('#tCaptchaDyContent, .tencent-captcha-dy__warp'),
            },
          };
        })
        .catch((e) => ({ error: e.message }));
      console.log(JSON.stringify({ frame: frame.url(), ...info }, null, 2));
    }
    await saveDebugScreenshot(page, 'inspect');
  }
}

async function main() {
  log('info', '安全微伴 UI 自动学习脚本启动（页面点击版，不调用接口）。');
  log('info', `连接浏览器：${CFG.cdpUrl}`);
  const { browser, context } = await connectBrowser();

  const page = await getWeibanPage(context);
  const { listUrl } = deriveUrls(CFG.startUrl);

  log('info', `课程列表地址：${listUrl}`);
  await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});

  if (CFG.inspect) {
    await inspectAll(context);
    return;
  }

  // 登录/验证码等待
  await ensureCourseList(context, page);

  const attempted = new Set();
  let completed = 0;
  let failures = 0;
  const runStart = Date.now();

  while (true) {
    if (CFG.maxCourses > 0 && attempted.size >= CFG.maxCourses) {
      log('info', `已达到 MAX_COURSES=${CFG.maxCourses}，结束。`);
      break;
    }

    await guardContext(context, { action: '准备选择下一门课', pages: [page] });
    await ensureCourseList(context, page);

    const course = await findNextCourse(page, attempted);
    if (!course) {
      log('ok', '没有发现新的未完成课程。');
      break;
    }

    attempted.add(course.name);
    log('info', `──────── 第 ${attempted.size} 门：${course.name} ────────`);

    try {
      await studyOneCourse(context, page, course);
      completed++;
      log('ok', `进度：已完成 ${completed} 门，失败 ${failures} 门，本次已尝试 ${attempted.size} 门。`);
    } catch (err) {
      if (err instanceof AbnormalLockError) throw err;
      failures++;
      log('err', `课程《${course.name}》处理失败：${err.message}`);
      await saveDebugScreenshot(page, 'course-error');
      // 尝试恢复到列表，继续下一门
      try {
        await page.keyboard.press('Alt+ArrowLeft').catch(() => {});
        await sleep(2000);
        if (!(await isCourseListVisible(page))) {
          await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await sleep(2000);
        }
      } catch {}
      await guardContext(context, { action: '失败后恢复', pages: [page] });
      await ensureCourseList(context, page);
    }

    // 每门课之后随机休息
    const gap = randInt(CFG.courseGapMinMs, CFG.courseGapMaxMs);
    log('info', `休息 ${Math.round(gap / 1000)} 秒后继续下一门…`);
    await sleep(gap);

    // 长休息
    if (CFG.longBreakEvery > 0 && completed > 0 && completed % CFG.longBreakEvery === 0) {
      const longGap = randInt(CFG.longBreakMinMs, CFG.longBreakMaxMs);
      log('magenta', `已连续完成 ${completed} 门，长休息 ${Math.round(longGap / 1000)} 秒，请保持窗口在前台。`);
      const until = Date.now() + longGap;
      while (Date.now() < until) {
        await sleep(Math.min(60000, until - Date.now()));
        log('info', `长休息剩余约 ${Math.max(0, Math.ceil((until - Date.now()) / 1000))} 秒`);
      }
    }
  }

  const mins = Math.round((Date.now() - runStart) / 60000);
  log('ok', `本次运行结束：完成 ${completed} 门，失败 ${failures} 门，尝试 ${attempted.size} 门，用时约 ${mins} 分钟。`);
  log('info', '浏览器保持打开，可手动检查课程列表中的完成标记。');
}

process.on('unhandledRejection', (err) => {
  log('err', `未处理的 Promise 错误：${err?.stack || err}`);
});

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  main()
    .then(() => {
      // 断开 CDP 连接并退出脚本；浏览器窗口与登录状态保持不动
      process.exit(0);
    })
    .catch((err) => {
      if (err instanceof AbnormalLockError) {
        log('err', '检测到平台“学习行为异常 / 账号暂停学习”提示，脚本立即停止，不再继续操作。');
        log('err', '请等待平台限制自动解除（通常 1 小时）后再运行。');
        process.exit(2);
      }
      log('err', `运行失败：${err.message}`);
      if (process.env.DEBUG) console.error(err.stack);
      process.exit(1);
    });
}

export {
  CFG,
  trustedClick,
  humanMove,
  pageSignature,
  stepInteractive,
  findNextCourse,
  courseFramesOf,
  handleCompletionPopup,
  scrollArticleSlowly,
  findVisibleVideo,
  watchVideo,
  abnormalDetected,
  captchaVisible,
  deriveUrls,
};
