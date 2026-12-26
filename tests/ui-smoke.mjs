/**
 * 本地夹具冒烟测试：验证点击状态机，不访问真实学习平台。
 * 运行：node tests/ui-smoke.mjs
 */
import http from 'node:http';
import { chromium } from 'playwright-core';

process.env.PAGE_DWELL_MIN_MS = '1200';
process.env.PAGE_DWELL_MAX_MS = '1800';
process.env.CLICK_PAUSE_MIN_MS = '120';
process.env.CLICK_PAUSE_MAX_MS = '260';

const { CFG, findNextCourse, stepInteractive, handleCompletionPopup, scrollArticleSlowly, pageSignature } =
  await import('../weiban-ui-autoplay.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pages = new Map();

pages.set(
  '/outer.html',
  `<!doctype html><html><head><meta charset="utf-8"><style>
    .hidden { display:none; }
    .van-tab { display:inline-block; padding:10px 20px; border:1px solid #ccc; }
    .van-collapse-item__title { padding:12px; background:#eee; }
    .img-texts-item { padding:12px; border:1px solid #ddd; margin:6px; list-style:none; }
  </style></head><body>
    <div class="van-tabs">
      <div class="van-tab van-tab--active">课程学习</div>
      <div class="van-tab">在线考试</div>
    </div>
    <div class="van-collapse-item">
      <div class="van-collapse-item__title">分类A 0/2</div>
      <div class="van-collapse-item__content hidden">
        <ul class="img-texts-list">
          <li class="img-texts-item passed"><h5 class="title">已完成课程</h5></li>
          <li class="img-texts-item passed"><h5 class="title">已完成课程2</h5></li>
          <li class="img-texts-item"><h5 class="title">测试课程A</h5></li>
        </ul>
      </div>
    </div>
    <script>
      document.querySelector('.van-collapse-item__title').addEventListener('click', () => {
        document.querySelector('.van-collapse-item__content').classList.remove('hidden');
      });
    </script>
  </body></html>`,
);

pages.set(
  '/course.html',
  `<!doctype html><html><head><meta charset="utf-8"><style>
    body { font-family: sans-serif; padding: 20px; }
    .page-item { display:none; padding:20px; border:1px solid #aaa; margin:20px; }
    .page-item.page-active { display:block; }
    .ques-list-item, .aq-item-label, .page-radio, .p0502, .p0503, .p0511 { display:block; margin:12px; padding:12px; border:1px solid #ccc; cursor:pointer; }
    .btn, [class*="-btn"] { display:inline-block; margin:12px; padding:12px 24px; background:#1677ff; color:#fff; cursor:pointer; }
    .pop-jsv { position:fixed; inset:0; background:rgba(0,0,0,.5); display:none; }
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
      const order = ['.page-1', '.page-qs01', '.page-3', '.page-4', '.page-5', '.page-6'];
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
        document.querySelectorAll('.ques-list-item').forEach(x => x.style.background = '');
        el.style.background = '#e6f4ff';
      }));
      document.querySelectorAll('.page-radio').forEach((el) => el.addEventListener('click', () => {
        window.radioSelected = true;
      }));
      window.finish = () => {
        document.querySelector('.pop-jsv').classList.add('show');
        window.finished = true;
      };
    </script>
  </body></html>`,
);

pages.set(
  '/article.html',
  `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin: 0 auto; max-width: 760px; font-size: 18px; line-height: 1.8; }
  </style></head><body>
    <h1>长文测试</h1>
    ${Array.from({ length: 30 }, (_, i) => `<p>这是第 ${i + 1} 段，用于测试模拟阅读滚动。安全微伴图文课程需要自然滚动到底部。</p>`).join('\n')}
    <script>
      window.atBottom = false;
      window.addEventListener('scroll', () => {
        if (window.scrollY >= document.documentElement.scrollHeight - innerHeight - 20) window.atBottom = true;
      });
    </script>
  </body></html>`,
);

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const body = pages.get(pathname);
  if (!body) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const browser = await chromium.connectOverCDP(process.env.WEIBAN_CDP_URL || 'http://127.0.0.1:9224');
const context = browser.contexts()[0];
const testPage = await context.newPage();

function assert(cond, msg) {
  if (!cond) throw new Error('断言失败：' + msg);
  console.log('  ✓ ' + msg);
}

let exitCode = 0;
try {
  // 1) 课程列表选择：跳过已完成，找到未完成的“测试课程A”
  await testPage.goto(`${base}/outer.html`, { waitUntil: 'domcontentloaded' });
  const picked = await findNextCourse(testPage, new Set());
  assert(picked && picked.name === '测试课程A', '能展开分类并找到未完成课程');
  assert(picked.category.includes('分类A'), '识别出所属分类');

  // 2) 交互课件状态机：开始 -> 列表题 -> 单选 -> 互动热点 -> 微测验 -> 结束
  await testPage.goto(`${base}/course.html`, { waitUntil: 'domcontentloaded' });
  const frame = testPage.mainFrame();
  const session = { outerPage: testPage, workPage: testPage, isPopupPage: false, page: testPage, name: '夹具课程' };
  const state = {
    sig: '',
    since: Date.now(),
    hotspots: new Set(),
    tried: new Set(),
    dwell: CFG.pageDwellMinMs,
    answers: { choice: { q5: { answers: ['B'] } }, quest: { '02': 1 } },
  };

  for (let i = 0; i < 300; i++) {
    if (await testPage.evaluate(() => Boolean(window.popupClicked))) break;
    if (await handleCompletionPopup(context, session)) continue;
    await stepInteractive(context, session, frame, state);
    await sleep(120);
  }
  const result = await testPage.evaluate(() => ({
    page: window.currentPage,
    hot1: Boolean(window.hot1),
    hot2: Boolean(window.hot2),
    finished: Boolean(window.finished),
    popupClicked: Boolean(window.popupClicked),
    selectedAnswer: document.querySelector('input[name=q5]:checked')?.value || null,
  }));
  console.log('  状态机结果：', result);
  assert(result.hot1 && result.hot2, '两个互动热点都已点击');
  assert(result.selectedAnswer === 'B', '微测验按答案表选择了 B');
  assert(result.finished, '到达结束页并点击了完成按钮');
  assert(result.popupClicked, '完成弹窗被点击并确认返回');

  // 3) 长文滚动：滚轮滚到底部，触发页面自己的滚动结算
  await testPage.goto(`${base}/article.html`, { waitUntil: 'domcontentloaded' });
  await scrollArticleSlowly(context, session, testPage.mainFrame());
  const bottom = await testPage.evaluate(() => window.atBottom);
  assert(bottom, '长文页被滚动到底部并触发完成事件');

  console.log('\n全部夹具测试通过。');
} catch (err) {
  exitCode = 1;
  console.error('\n测试失败：', err?.stack || err);
} finally {
  await testPage.close().catch(() => {});
  server.close();
  process.exit(exitCode);
}
