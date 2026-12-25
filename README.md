# 黄益智 · Easy

零依赖的纯静态个人网站：项目、关于、文章。**星空 × 机械（Mecha / HUD）**主题，全部手写 HTML / CSS / JS，无构建步骤。

线上地址：<https://easyhyz.github.io/>

## 预览

直接用浏览器打开 `index.html`，或起一个本地服务器（推荐，路径行为与线上一致）：

```powershell
cd D:\code\GitHub\project\Easyhyz.github.io
python -m http.server 5173
# 打开 http://localhost:5173
```

## 目录结构

```
Easyhyz.github.io/
├── index.html            # 首页（星空 Hero + 星环头像）
├── works.html            # 项目（带分类筛选）
├── about.html            # 关于我（技能条 + 时间线）
├── blog.html             # 文章列表
├── 404.html              # 404 页面
├── favicon.svg           # 站点图标：六边形红底白 ∞
├── assets/
│   ├── css/style.css     # 全部样式（配色变量在文件顶部）
│   ├── js/main.js        # 导航、滚动动画、技能条、筛选、星空画布、复制联系方式
│   ├── js/weather.js     # 进入时问候 + 今日天气（Open-Meteo）
│   └── img/
│       ├── avatar.jpg    # 头像（正方形照片，首页与关于页共用）
│       ├── ring.svg      # 头像外的机械星环（缓慢旋转）
│       └── covers/       # 各项目的 SVG 封面
├── posts/
│   └── first-site.html   # 文章模板（照抄它写新文章）
├── textbook-lens/        # 书镜（子项目，独立页面，从 public/ 拷贝而来）
│   ├── index.html
│   ├── css/ js/ samples/ vendor/
├── genshin-chronicle/    # 提瓦特编年史（公开静态版，Vue 构建产物）
│   ├── index.html
│   ├── assets/ data/
├── tools/
│   └── validate.py       # HTML 结构与链接校验
```

## 子项目：书镜 Textbook Lens

线上访问：<https://easyhyz.github.io/textbook-lens/>

书镜是纯前端应用（PDF/EPUB 在浏览器本地解析，不上传服务器），因此可以直接作为静态子目录
放到本站，无需后端。它原本的入口在 `D:\code\GitHub\project\textbook-lens\public\`。

**重新同步（本地改了书镜之后）**：

```powershell
cd D:\code\GitHub\project\textbook-lens

# 只同步文件（会跑本站校验，但不提交）
node scripts/sync-site.mjs

# 同步 + 提交 + 推送到本站仓库
node scripts/sync-site.mjs --push
```

脚本会把书镜的 `public/` 整个镜像到本站的 `textbook-lens/`，并只提交这个子目录，不会带上其他未跟踪文件。详细说明见书镜仓库的 README。

**顶部返回条**：现在由书镜自身的 `js/site-bar.js` 在运行时注入，只在 `/textbook-lens/` 子路径下显示
（左侧 `< 返回 Easy.dev` 指向 `../index.html`，右侧 `TEXTBOOK LENS · ONLINE`）。同步不会再覆盖它，本地直接运行书镜时也不会显示。

所有资源都是相对路径（`./css`、`./vendor`、`./samples`），所以挂在 `/textbook-lens/` 子路径下正常。书镜还支持本地书库：上传过的教材与上次阅读位置保存在浏览器 IndexedDB 中，首页可继续上次阅读。

## 子项目：提瓦特编年史

线上访问：<https://easyhyz.github.io/genshin-chronicle/>

这是原神编年史知识图谱的**纯静态公开版**：星图、主控台与编年史都在浏览器里读取 JSON 快照，不需要 Python 后端。公开版不提供导入、上传、扫描与模型设置；对需要人工确认的数据所做的修订只写当前浏览器的 `localStorage`，不会修改源数据，也不会显示给其他访问者。侧栏可以「一键重置本地修订」。

源项目在 `D:\code\GitHub\project\genshin_chronicle_KG\`。

**重新同步（源图谱更新后）**：

```powershell
# 1) 在 KG 仓库根目录导出只读 JSON
cd D:\code\GitHub\project\genshin_chronicle_KG
python scripts\export_public.py

# 2) 构建公开静态版（base=/genshin-chronicle/，hash 路由）
cd web
npm run build:static

# 3) 覆盖到本站子目录（先删旧目录，避免残留旧 hash 资源）
$dst = 'D:\code\GitHub\project\Easyhyz.github.io\genshin-chronicle'
if (Test-Path -LiteralPath $dst) { Remove-Item -LiteralPath $dst -Recurse -Force }
Copy-Item -LiteralPath 'D:\code\GitHub\project\genshin_chronicle_KG\web\dist-static' -Destination $dst -Recurse -Force
```

说明：

- `index.html` 使用 `/genshin-chronicle/` 作为 base，路由是 hash 路由（`#/starmap`、`#/dashboard`、`#/timeline`）；
- 公开数据位于 `genshin-chronicle/data/`，由 `scripts/export_public.py` 生成；
- 公开版只注册星图 / 主控台 / 编年史三个页面，构建产物里没有导入或设置页；
- 访问者首次保存本机修订时会记录源 revision，源数据更新后侧栏会提示重置旧修订；
- 编辑权限只对 `candidate` / `disputed`（需要人工确认）的源数据开放。

## 主题要点

| 元素 | 做法 |
|---|---|
| 星空背景 | 每个页面都有 `<canvas class="stars" id="stars">`，JS 绘制密集繁星（约每 2600px² 一颗）+ 呼吸闪烁 + 十字星芒亮星 + 偶发流星 |
| 机械 HUD | 卡片/面板四角有红青 L 形角标（纯 CSS 多重背景），按钮与日期块是斜切角 |
| 头像 | 圆形照片 + 缓慢旋转的机械星环 `ring.svg` + 红色辉光 |
| 配色 | 深空 `#05060f` / 面板 `#0c1329` / 主红 `#ff2a45` / 青 `#4de3ff` |
| 网格 | 页面底层有 64px 细网格 + 顶部 Hero 区域有径向渐隐网格 |
| 联系方式 | 首页底部「建立通讯连接」：QQ、微信两张卡片各带「复制」按钮，外加邮件与 GitHub |
| 问候与天气 | 每次进入页面，右上角弹出时段问候 + 今日天气提醒（9 秒自动收起）；左下角固定天气胶囊，点开可看未来 3 天预报 |

## 问候与天气（weather.js）

- 数据源：**Open-Meteo**（`api.open-meteo.com`），免注册、免 API key，浏览器直接请求
- 定位：默认杭州（浙江理工大学坐标），改顶部 `LOCATION` 即可换城市
- 问候：按本地时间自动切换「早上好 / 上午好 / 中午好 / 下午好 / 晚上好 / 夜深了」+ 日期星期
- 天气：当前温度、体感、今日最低/最高、降水概率，并给出带伞 / 保暖 / 防暑提示
- 缓存：本地缓存 10 分钟，翻页不重复请求；问候同一标签页 20 分钟内只弹一次
- 降级：接口超时或断网时问候照常出现（显示「天气暂时获取不到」），胶囊显示「天气不可用」，不影响任何其它功能
- 关闭：问候右上角 × 或按 Esc；点胶囊外部或按 Esc 收起面板
- 想去掉：删掉各 HTML 底部的 `<script src="assets/js/weather.js"></script>` 即可

## 添加一个项目

1. 复制一张卡片，粘贴进 `works.html` 的 `<div class="manga-grid manga-grid--3">` 里。
2. 改 `id`（例如 `id="project-xxx"`，首页链接可指向 `works.html#project-xxx`）、`data-category`、编号、封面、标题、描述与标签。
3. 封面图放 `assets/img/covers/`，命名如 `cover-xxx.svg`。
4. 想加新的筛选分类：在筛选按钮区加一个
   `<button class="filter-btn" data-filter="xxx">分类名</button>`，卡片上写 `data-category="xxx"` 即可。

```html
<article class="manga-card reveal" id="project-xxx" data-category="web">
  <div class="manga-card__cover manga-card__cover--red">
    <span class="manga-card__num" aria-hidden="true">07</span>
    <img src="assets/img/covers/cover-xxx.svg" alt="项目封面描述" loading="lazy" />
  </div>
  <div class="manga-card__body">
    <h3 class="manga-card__title">项目名</h3>
    <p class="manga-card__desc">一两句话说明它做了什么。</p>
    <div class="manga-card__meta">
      <span class="tag tag--red">分类标签</span>
      <span class="tag">技术栈</span>
    </div>
    <a class="manga-card__arrow" href="https://github.com/Easyhyz/仓库名" target="_blank" rel="noopener">在 GitHub 查看 →</a>
  </div>
</article>
```

封面底色可选 `--red` / `--crimson` / `--black` / `--ember`（不写则默认深空色）。

## 添加一篇文章

1. 复制 `posts/first-site.html` 为 `posts/新文件名.html`（英文短横线命名）。
2. 改 `<title>`、`<meta name="description">`、`<h1>`、日期与标签；正文从 `<div class="post-body">` 开始写。
3. 正文支持：`<h2>`、`<h3>`、`<p>`、`<ul>/<ol>`、`<blockquote>`、`<pre><code>`（代码块）、`<code>`（行内代码）。
4. 在 `blog.html` 和 `index.html` 的文章列表里各加一张 `.post-card`：

```html
<a class="post-card reveal" href="posts/新文件名.html">
  <div class="post-card__date"><strong>05</strong><span>2027 · 01</span></div>
  <div>
    <h3 class="post-card__title">文章标题</h3>
    <p class="post-card__excerpt">一句话摘要。</p>
    <div class="post-card__meta">
      <span class="tag tag--line">标签</span>
    </div>
  </div>
</a>
```

## 编辑页面

- 每个页面都是独立的 HTML，顶部是导航，中间是 `<main>`，底部是页脚。
- 想改首页文案：打开 `index.html`，直接改对应标签里的文字。
- 导航项在所有页面各有一份；改导航要 6 个 HTML 文件一起改。
- 改完运行校验：

```powershell
python tools/validate.py   # 检查标签闭合、链接、图片 alt
```

## 修改联系方式

首页 `index.html` 的 `<section class="contact-band" id="contact">` 里：

```html
<span class="contact-item__value" id="qq-value">2546419945</span>
...
<span class="contact-item__value" id="wx-value">h2408358386</span>
```

直接改这两个 `<span>` 里的文字即可，「复制」按钮会自动跟着复制新内容。
邮箱在 `mailto:` 链接里，同样直接改。`data-copy="#qq-value"` 指向要复制的元素 id。

## 修改配色

全部颜色在 `assets/css/style.css` 顶部的 `:root` 里：

```css
:root {
  --bg: #05060f;          /* 深空底色 */
  --card: #0c1329;        /* 面板底色 */
  --text: #e9efff;        /* 主文字 */
  --dim: #93a3c9;         /* 次要文字 */
  --red: #ff2a45;         /* 主红：按钮、强调 */
  --cyan: #4de3ff;        /* 青色：HUD 角标、数据 */
  --line: #2a3a66;        /* 边框线 */
}
```

改这几个变量，全站配色一起变。发光强度看 `--glow-red` / `--glow-cyan`。

## 修改符号与装饰

| 元素 | 位置 | 改法 |
|---|---|---|
| 左上角 logo 的 ∞ | 各 HTML 的 `<span class="logo-mark">` | 改文字/符号，或换成 `<img>` |
| 章节编号「壹 / 贰」 | `index.html` 的 `.badge-num` | 改文字（六边形徽章，CSS 画的） |
| 头像外机械星环 | `index.html` 的 `.hero-ring` | 换 `assets/img/ring.svg` 或删掉该 `<img>` |
| 星空背景 | 各页面的 `<canvas id="stars">` + `main.js` 第 6 节 | 改星点密度、闪烁速度、流星概率 |
| 站点图标 | `favicon.svg` | 六边形红底白 ∞，可直接编辑 SVG |
| 跑马灯文字 | `.marquee-track` | 改 `<span>` 里的词 |
| 状态贴纸 | `.sticker` | 改文字（如 `SYSTEM · ONLINE`） |
| 卡片四角角标 | CSS `.panel` 等规则里的多重背景 | 改 `background-size` 里的 14px 长度 |

## 部署

GitHub Pages，当前发布源是 `main` 分支 `/ (root)`：

```powershell
git add -A
git commit -m "更新内容"
git push
```

推完约一两分钟线上自动更新。以后买域名，在 Settings → Pages 的 Custom domain 填域名并配 DNS 即可。

## 无障碍与性能

- 语义化标签、`skip-link`、`aria` 属性、键盘可见焦点
- 尊重 `prefers-reduced-motion`：关闭动画与滚动，星空只画一次静态星点
- 星空用 `requestAnimationFrame` 按需重绘，`devicePixelRatio` 最高取 2，窗口 resize 时重建
- 纯 HTML/CSS/JS，无框架无构建
- 插画全部是 SVG，体积小、缩放不失真
