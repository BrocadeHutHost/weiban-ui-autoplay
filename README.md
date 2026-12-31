# 安全微伴 · 页面点击版自动学习脚本

仅提供脚本猫 / Tampermonkey 可用的用户脚本版本。

**脚本文件：** [`weiban-ui-autoplay.user.js`](./weiban-ui-autoplay.user.js)

**在线安装地址：**
https://github.com/BrocadeHutHost/weiban-ui-autoplay/raw/main/weiban-ui-autoplay.user.js

**项目主页：**
https://brocadehuthost.github.io/weiban-ui-autoplay/

---

## 安装与使用

1. 安装脚本猫（ScriptCat）或 Tampermonkey；
2. 打开在线安装地址，按提示安装脚本（也可以新建脚本后粘贴 `weiban-ui-autoplay.user.js` 全文）；
3. 打开安全微伴课程页面，手动登录并完成登录验证码；
4. 页面右下角出现“安全微伴 · 页面点击版”面板，点击 **开始刷课**；
5. 保持课程窗口在前台，不要最小化；暂停或继续都使用面板按钮。

---

## 当前节奏

- 当前页动画停止后，再等 **3 秒** 继续；
- 两门课之间只等 **5 秒**；
- 默认不安排长休息；
- 点击之间保留较短随机停顿；
- 视频默认 **6 倍速** 播放（只改 `playbackRate`，不修改 `currentTime`、不跳进度）；
- 支持 xgplayer / HLS 播放器：自动点击 `.xgplayer-start` / 播放器播放按钮，自动播放被拦截时会静音后继续；
- 不调用 `/pharos/...` 接口，不修改 `fetch` / `XMLHttpRequest`，不调用 `finishWxCourse()` 等内部函数。

---

## 页面点击逻辑

- 课程列表：跳过文字包含“考试”的标签，展开未完成分类，跳过 `.passed` 课程，点击未完成课程卡片；
- 交互课件：识别 `.page-item.page-active`，点击 `.btn-start`、`.btn-next`、`.btn-next-end`、`.page-end-button` 等翻页和完成控件；
- 可展开内容：支持 `.p26bg`、`.grid*`、`.box*`、`*imgfile`、`.dtfil` 等带 `cursor:pointer` 的可点内容，并优先处理已经打开的 `.boxbg`；
- 微测验：识别 `.aq-item-label`、`.ques-list-item`、`.page-radio`，优先按页面内嵌答案表选择；
- 结算与返回：识别完成弹窗、`#/wk/comment` 结算页和“返回列表”按钮。

---

## 最新修复（v1.2.5）

- 针对“要求向上滑动”的课件：
  - 自动查找当前页所有可滚动容器（包括 `.article-scroll-container`、SimpleBar、`.case` 内部和整页滚动容器）；
  - 不只改 `scrollTop`，同时模拟 pointer / mouse / touch 的向上滑动手势；
  - 每次滑动后触发 `scroll` 和 `wheel` 事件，兼容只监听手势的课件；
  - 当前页完全找不到按钮时，兜底对当前页模拟向上滑动。

## 历史修复（v1.2.4）

- 修复“认为没有控件”：
  - 个别课件不使用 `.page-active`，现在会在只有一个 `.page-item` 可见时自动把它当作当前页；
  - 翻页按钮的 `<a>` 若自身尺寸为 0、尺寸在子图片上，也会被识别为可点击；
  - `.page-5` / `.page-6` 这类“案例 + 内嵌滚动文章”页面：
    - 自动点击 `.case` 打开案例；
    - 自动滚动 `.article-scroll-container` / SimpleBar 内部滚动区域，直到到底；
    - 支持 `.p0_next`、`.p1_next` 等 `_next` 可点热点。

## 历史修复（v1.2.3）

- 修复 `A15015` 这类题目识别不到：
  - 先定位当前页，再在页面内查找 `.aq-item-label`，不再只依赖 label 自身是否可见；
  - 自定义选项优先点击 label 里的可见 `span`，更容易触发课件绑定的事件；
  - 保留 `.btn-at` / `.btn-af` 反馈页继续按钮识别，答错后换选项重试；
- 支持老版 CreateJS / Flash 画布课件（例如“改装POS机是什么鬼？”）：
  - 识别 `<canvas>`，读取页面暴露的 `exportRoot` / `stage`；
  - 找到名为 `Dian` / `Continue` / `Next` 等继续对象，按它在画布上的真实坐标点击；
  - 找不到导出对象时，兜底点击画布底部中间、中心等常见“点击继续”位置；
  - 只在画布动画暂停时点击，避免打断播放中的动画。

## 历史修复（v1.2.2）

- 修复多选被当成单选：
  - `.aq-item-label` 中只要有 `input[type="checkbox"]`，就按多选处理，不再只选第一个；
  - 没有页面答案表时，多选第一次先全选，答错后记录错误组合并依次尝试其他组合；
  - `.page-option` 支持 `data-choice` 为 `multiple` / `multi` / `checkbox` / `多选`；
  - `.page-radio` 所在页面带 `data-choice="multiple"` 时，点击全部选项后提交；
  - 单选仍按原逻辑只选一个。

## 历史修复（v1.2.0）

- 修复 xgplayer / `#mse` 视频页进度一直显示 0 秒、无法自动播放：
  - 自动识别并点击 `.xgplayer-start`、`.xgplayer-play` 等播放按钮；
  - 点击视频和点击播放器按钮仍无法播放时，调用页面本地 `video.play()`；
  - 浏览器仍拦截时，自动静音后继续播放；
  - 进度改为读取真实 `video.currentTime` / `video.duration`，时长未加载时显示“已播放 m:ss（时长加载中）”，不再误报 0 秒；
- 视频默认 6 倍速播放，并在 xgplayer 切换清晰度/重置倍速时自动恢复；
- 修复答错反馈页卡住：
  - 识别 `.page-af*` 和 `.btn-af`；
  - 记录已经答错的选项，返回题目后自动换下一个选项，避免反复选同一个错误答案；
- 支持 `A11016` 这类选择题：
  - 识别 `.page-options`、`.page-option[data-answer]`、`.page-commit[data-all-answer]`；
  - 按 `data-all-answer` 自动点击对应选项并提交；
  - 识别 `.page-fail-button` 重试和 `.page-success-button` 完成；
- 保留 `A11001` 的“上一页”误点修复：可展开内容点击会排除按钮祖先和普通图片。

## 历史修复

- 修复“一直点上一步进入死循环”：
  - 某些课件把翻页按钮写成 `<a class="base-an btn-base btn-prev"><img ...></a>`；
  - 之前会误把按钮里的 `<img>` 当成可展开内容点击；
  - 现在点击可展开内容时会排除 `.base-an`、`.btn-base` 及包含 `prev / next / back / close / start / end` 等按钮祖先，普通图片不再参与展开点击。
- 去掉面板右上角的“脚本猫”字样，只保留“安全微伴 · 页面点击版”标题。

---

## 验证码与异常提示

### 出现验证码

控制台和面板会提示：

```text
检测到安全验证：请在页面中手动完成拼图，脚本暂停等待。
```

当前版本不自动破解验证码。手动完成后脚本会自动继续。

### 出现“学习行为异常 / 账号暂停学习 / 701”

脚本会立即停止，不再操作页面：

- 请关闭旧的请求型“安全微伴助手”面板；
- 等待平台限制自动解除（通常 1 小时）；
- 解除后刷新课程页面，再点击“开始刷课”。

---

## 注意事项

- 不要把本脚本与接口型刷课脚本、倍速插件同时运行；
- 窗口最小化可能导致浏览器节流，影响动画检测和视频播放；
- 平台 UI 改版后，如果某个按钮或内容热点识别不到，可打开浏览器控制台查看 `[微伴UI]` 日志，或在项目 Issues 中贴出对应页面 HTML。

---

## 文件说明

| 文件 | 说明 |
| --- | --- |
| `weiban-ui-autoplay.user.js` | 脚本猫 / Tampermonkey 用户脚本（唯一发布版本） |
| `docs/index.html` | GitHub Pages 项目主页 |
| `README.md` | 使用说明 |
| `LICENSE` | MIT License |
