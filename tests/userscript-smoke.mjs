/**
 * 脚本猫用户脚本的本地夹具测试（不访问真实平台）。
 * 运行前先启动测试浏览器：powershell -File .\start-edge.ps1 -Port 9226
 * 运行：WEIBAN_CDP_URL=http://127.0.0.1:9226 node tests/userscript-smoke.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CDP = process.env.WEIBAN_CDP_URL || 'http://127.0.0.1:9226';
const TEST_USERSCRIPT = path.resolve(process.cwd(), 'weiban-ui-autoplay.user.js');
let userScript = await fs.readFile(TEST_USERSCRIPT, 'utf8');

// 仅测试时把停留/停顿时间缩短，其他逻辑不变
userScript = userScript
  .replace('postAnimationWaitMs: 3000', 'postAnimationWaitMs: 300')
  .replace('animationQuietMs: 600', 'animationQuietMs: 100')
  .replace('animationSettleTimeoutMs: 6000', 'animationSettleTimeoutMs: 3000')
  .replace('clickPauseMinMs: 250', 'clickPauseMinMs: 80')
  .replace('clickPauseMaxMs: 600', 'clickPauseMaxMs: 160');

const loadDelay = (code) => `window.addEventListener('DOMContentLoaded', () => {\n${code}\n}, { once: true });`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const courseHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: sans-serif; padding: 20px; }
  .page-item { display:none; padding:20px; border:1px solid #aaa; margin:20px; }
  .page-item.page-active { display:block; }
  .ques-list-item, .aq-item-label, .page-radio, .p0502, .p0503, .p0511 { display:block; margin:12px; padding:12px; border:1px solid #ccc; cursor:pointer; }
  .btn, [class*="-btn"] { display:inline-block; margin:12px; padding:12px 24px; background:#1677ff; color:#fff; cursor:pointer; }
  .pop-jsv { position:fixed; inset:0; background:rgba(0,0,0,.5); display:none; z-index:9999; }
  .pop-jsv.show { display:block; }
  .pop-jsv-content { background:#fff; margin:120px auto; padding:30px; width:320px; text-align:center; }
  .pop-jsv-prev { display:inline-block; padding:12px 24px; background:#1677ff; color:#fff; cursor:pointer; }
</style></head><body>
  <div class="page-item page-active page-1">
    <h2>开始页</h2>
    <a class="btn btn-start" onclick="go(2)">开始学习</a>
  </div>

  <div class="page-item page-qs01">
    <h2>列表题</h2>
    <div class="ques-list-item">选项 A</div>
    <div class="ques-list-item">选项 B</div>
    <div class="ques-list-item">选项 C</div>
    <a class="btn-ti-02" onclick="if(window.selected) go(3)">提交</a>
  </div>

  <div class="page-item page-3">
    <h2>单选题</h2>
    <div class="page-radio">选项一</div>
    <div class="page-radio">选项二</div>
    <a class="page-3-btn" onclick="if(window.radioSelected) go(4)">提交</a>
  </div>

  <div class="page-item page-4">
    <h2>互动题</h2>
    <div class="p0502" onclick="this.classList.add('over');window.hot1=true;checkHot()">热点一</div>
    <div class="p0503" onclick="this.classList.add('over');window.hot2=true;checkHot()">热点二</div>
    <div class="p0511" style="display:none" onclick="if(window.hot1 && window.hot2) go(5)">提交互动</div>
  </div>

  <div class="page-item page-5">
    <h2>微测验</h2>
    <label class="aq-item-label"><input type="radio" name="q5" value="A">A</label>
    <label class="aq-item-label"><input type="radio" name="q5" value="B">B</label>
    <a class="btn-aq-0" onclick="if(document.querySelector('input[name=q5]:checked')) go(6)">提交</a>
  </div>

  <div class="page-item page-end page-6">
    <h2>结束页</h2>
    <a class="page-end-button" onclick="finish()">完成学习</a>
  </div>

  <div class="pop-jsv">
    <div class="pop-jsv-content">
      <h3 class="pop-jsv-title">恭喜你完成本微课学习！</h3>
      <a class="pop-jsv-prev" onclick="window.popupClicked=true;document.querySelector('.pop-jsv').classList.remove('show')">返回列表</a>
    </div>
  </div>

  <script>
    window.currentPage = 1;
    window.checkHot = () => {
      if (window.hot1 && window.hot2) document.querySelector('.p0511').style.display = 'block';
    };
    window.go = (n) => {
      document.querySelectorAll('.page-item').forEach(e => e.classList.remove('page-active'));
      document.querySelector('.page-' + (n === 2 ? 'qs01' : n)).classList.add('page-active');
      window.currentPage = n;
    };
    document.querySelectorAll('.ques-list-item').forEach((el, i) => el.addEventListener('click', () => {
      window.selected = i + 1;
    }));
    document.querySelectorAll('.page-radio').forEach((el) => el.addEventListener('click', () => {
      window.radioSelected = true;
    }));
    window.finish = () => {
      document.querySelector('.pop-jsv').classList.add('show');
      window.finished = true;
    };
    // 模拟页面内嵌答案表（真实课件也把答案以 slFn 形式写在页面脚本里）
    function slFn() {}
    (function () {
      let name;
      slFn(1, name = "q5", ".page-at5", ".page-af5", ["B"]);
    })();
  </script>
</body></html>`;

const outerHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
  .van-tab { display:inline-block; padding:10px 20px; border:1px solid #ccc; cursor:pointer; }
  .van-collapse-item__title { padding:12px; background:#eee; cursor:pointer; }
  .img-texts-item { padding:12px; border:1px solid #ddd; margin:6px; list-style:none; cursor:pointer; }
  .img-texts-list { padding:0; }
</style></head><body>
  <div class="van-tabs">
    <div class="van-tab van-tab--active">课程学习</div>
    <div class="van-tab">在线考试</div>
  </div>
  <div class="van-collapse-item">
    <div class="van-collapse-item__title"><span class="text">分类A</span> <span class="count"><span class="active">0</span>/2</span></div>
    <div class="van-collapse-item__content" style="display:none">
      <ul class="img-texts-list">
        <li class="img-texts-item passed"><h5 class="title">已学完课程</h5></li>
        <li class="img-texts-item" id="courseA"><h5 class="title">测试课程A</h5></li>
      </ul>
    </div>
  </div>
  <script>
    document.querySelector('.van-collapse-item__title').addEventListener('click', () => {
      document.querySelector('.van-collapse-item__content').style.display = 'block';
    });
    document.querySelector('#courseA').addEventListener('click', () => {
      document.querySelector('.van-tabs').style.display = 'none';
      document.querySelector('.van-collapse-item').style.display = 'none';
      location.hash = '#/course/detail?courseId=test';
      const f = document.createElement('iframe');
      f.id = 'courseFrame';
      f.src = 'https://mcwk.mycourse.cn/mock-course.html?weiban=weiban&userProjectId=test&projectType=special&courseId=test';
      f.style = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:10;';
      document.body.appendChild(f);
    });
    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'WEIBAN_UI_COURSE_DONE') window.__sawDone = true;
    });
  </script>
</body></html>`;

const browser = await chromium.connectOverCDP(CDP);
const context = browser.contexts()[0];
await context.route('https://weiban.mycourse.cn/mock-outer.html*', (route) =>
  route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: outerHtml })
);
await context.route('https://mcwk.mycourse.cn/mock-course.html*', (route) =>
  route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: courseHtml })
);

function assert(cond, msg) {
  if (!cond) throw new Error('断言失败：' + msg);
  console.log('  ✓ ' + msg);
}

async function waitUntil(fn, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = await fn();
    if (v) return v;
    await sleep(200);
  }
  throw new Error(`等待超时：${label}`);
}

let exitCode = 0;

// ── 1) 独立整页课件模式 ──────────────────────────────────────
let standalone;
let iframeTest;
try {
  console.log('\n[1] 独立整页课件模式');
  standalone = await context.newPage();
  await standalone.addInitScript({ content: loadDelay(userScript) });
  await standalone.goto(
    'https://mcwk.mycourse.cn/mock-course.html?weiban=weiban&userProjectId=test&projectType=special',
    { waitUntil: 'domcontentloaded' }
  );

  await waitUntil(() => standalone.evaluate(() => Boolean(window.popupClicked)), 90000, '独立课件完成并点击弹窗');
  const standaloneState = await standalone.evaluate(() => ({
    page: window.currentPage,
    hot1: Boolean(window.hot1),
    hot2: Boolean(window.hot2),
    selected: document.querySelector('input[name=q5]:checked')?.value || null,
    popupClicked: Boolean(window.popupClicked),
  }));
  console.log('  独立模式状态：', standaloneState);
  assert(standaloneState.hot1 && standaloneState.hot2, '两个互动热点都被点击');
  assert(standaloneState.selected === 'B', '微测验按答案表选择 B');
  assert(standaloneState.popupClicked, '独立模式点击了完成弹窗的“返回列表”');
  await standalone.close().catch(() => {});
} catch (err) {
  exitCode = 1;
  console.error('  [1] 失败：', err?.stack || err);
  await standalone?.close().catch(() => {});
}

// ── 2) 父页面 + 跨域 iframe 课件模式 ─────────────────────────
try {
  console.log('\n[2] 父页面 + iframe 课件模式');
  iframeTest = await context.newPage();
  await iframeTest.addInitScript({ content: loadDelay(userScript) });
  await iframeTest.goto(
    'https://weiban.mycourse.cn/mock-outer.html#/course?projectId=test&projectType=special',
    { waitUntil: 'domcontentloaded' }
  );

  await iframeTest.locator('#toggle').waitFor({ state: 'visible', timeout: 15000 });
  await iframeTest.locator('#toggle').click();

  // 等待子课件完成并给父页面发 DONE
  await waitUntil(
    () => iframeTest.evaluate(() => Boolean(window.__sawDone)),
    120000,
    '父页面收到 iframe 完成消息'
  );

  const courseFrame = iframeTest
    .frames()
    .find((f) => /mcwk\.mycourse\.cn\/mock-course\.html/.test(f.url()));
  assert(Boolean(courseFrame), '找到了跨域课件 iframe');
  const childState = await courseFrame.evaluate(() => ({
    page: window.currentPage,
    hot1: Boolean(window.hot1),
    hot2: Boolean(window.hot2),
    selected: document.querySelector('input[name=q5]:checked')?.value || null,
    popupClicked: Boolean(window.popupClicked),
  }));
  console.log('  iframe 子页面状态：', childState);
  assert(childState.page === 6, 'iframe 内的课件推进到结束页');
  assert(childState.selected === 'B', 'iframe 内微测验选择了 B');
  assert(childState.popupClicked === false, 'iframe 模式下不自行点弹窗，交给父页面返回列表');

  const panelText = await iframeTest.locator('#wb-ui-helper-panel').evaluate((host) => host.shadowRoot?.textContent || '');
  console.log('  父页面面板状态片段：', panelText.replace(/\s+/g, ' ').slice(0, 160));
  assert(/完成|返回|列表/.test(panelText), '父页面面板已更新为完成/返回状态');

  await iframeTest.close().catch(() => {});
} catch (err) {
  exitCode = 1;
  console.error('  [2] 失败：', err?.stack || err);
  await iframeTest?.close().catch(() => {});
}

console.log(exitCode === 0 ? '\n全部脚本猫夹具测试通过。' : '\n存在失败用例。');
process.exit(exitCode);
