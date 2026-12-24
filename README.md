# 黄益智 · Easy

零依赖的纯静态个人网站：项目、关于、文章。红黑动漫风，全部手写 HTML / CSS / JS，无构建步骤。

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
├── index.html            # 首页
├── works.html            # 项目（带分类筛选）
├── about.html            # 关于我（技能条 + 时间线）
├── blog.html             # 文章列表
├── 404.html              # 404 页面
├── favicon.svg           # 站点图标：红底白 ∞
├── assets/
│   ├── css/style.css     # 全部样式（配色变量在文件顶部）
│   ├── js/main.js        # 导航、滚动动画、技能条、项目筛选
│   └── img/
│       ├── avatar.jpg    # 头像（正方形照片，首页与关于页共用）
│       ├── chibi.svg     # Q 版小人（联系区右下角装饰）
│       └── covers/       # 各项目的 SVG 封面
├── posts/
│   └── first-site.html   # 文章模板（照抄它写新文章）
└── tools/
    └── validate.py       # HTML 结构与链接校验
```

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

封面配色可选 `--red` / `--crimson` / `--black` / `--ember`（不写则默认黑）。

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

## 修改配色

全部颜色在 `assets/css/style.css` 顶部的 `:root` 里：

```css
:root {
  --ink: #0c0c11;      /* 墨黑：文字、边框、深色底 */
  --paper: #f3f3f7;    /* 底色 */
  --paper-2: #ffffff;  /* 卡片底色 */
  --red: #e01e30;      /* 正红：主强调色 */
  --red-2: #a5111c;    /* 深红：次强调 */
  --red-soft: #ffe3e5; /* 浅红：标签底 */
  --muted: #5b5b69;    /* 次要文字 */
}
```

改这 7 个变量，全站配色一起变。边框粗细和投影在下面的 `--border`、`--shadow`。

## 修改符号与装饰

| 元素 | 位置 | 改法 |
|---|---|---|
| 左上角 logo 的 ∞ | 各 HTML 的 `<span class="logo-mark">` | 改文字/符号，或换成 `<img>` |
| 章节编号「壹 / 贰」 | `index.html` 的 `.badge-num` | 改文字 |
| 联系区 Q 版小人 | `.contact-chibi` | 换 `assets/img/chibi.svg` 或删掉该 `<img>` |
| 站点图标 | `favicon.svg` | 红底白 ∞，可直接编辑 SVG |
| 跑马灯文字 | `.marquee-track` | 改 `<span>` 里的词 |
| 斜切贴纸 | `.sticker` | 改文字；位置在 CSS `.sticker` |
| 标题底线 | CSS `.section-title::after` | 改颜色或高度 |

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
- 尊重 `prefers-reduced-motion`
- 纯 HTML/CSS/JS，无框架无构建
- 插画全部是 SVG，体积小、缩放不失真
