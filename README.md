# 漫画风个人网站

一个纯静态、零依赖、可直接部署的个人网站模板，包含作品集、简历页和博客。

## 预览

没有构建步骤，直接用浏览器打开 `index.html` 即可。想用本地服务器（推荐，路径行为与线上一致）：

```bash
# 任选其一
python -m http.server 5173
npx serve .
```

然后访问 <http://localhost:5173>。

## 目录结构

```
personal-site/
├── index.html            # 首页
├── works.html            # 作品集（带分类筛选）
├── about.html            # 关于 / 简历（技能条 + 时间线）
├── blog.html             # 博客列表
├── 404.html              # 404 页面
├── favicon.svg
├── assets/
│   ├── css/style.css     # 设计系统与全部样式
│   ├── js/main.js        # 导航、滚动动画、技能条、筛选
│   └── img/
│       ├── avatar.svg    # 头像插画
│       └── covers/       # 各项目的 SVG 封面
└── posts/
    ├── post-1.html       # 示例文章 1
    └── post-2.html       # 示例文章 2
```

校验 HTML 结构和内部链接（需要 Python + lxml）：

```bash
python tools/validate.py
```

## 改成你自己的

1. **名字与文案**：全局搜索替换 `黄益智`、`hello@example.com`、GitHub / X 链接。
2. **颜色**：修改 `assets/css/style.css` 顶部的 `:root` 变量（`--ink`、`--paper`、`--yellow`、`--red`、`--blue`）。
3. **头像**：替换 `assets/img/avatar.svg`，或在 HTML 里换成自己的图片（建议 1:1）。
4. **作品**：在 `works.html` 里复制一张 `.manga-card`，修改 `data-category`（可选 `web` / `design` / `game` / `tool`）与内容。
5. **文章**：在 `posts/` 下新增 HTML 文件，照抄 `post-1.html` 的结构，然后在 `blog.html` 和首页里加上链接。
6. **字体**：当前优先使用系统中文字体（幼圆 / 华文琥珀 / Comic Sans）。
   想用更统一的漫画字体，可在 `<head>` 里引入 Google Fonts 的 `ZCOOL KuaiLe`，再确认 CSS 变量 `--font-display` 里的字体名。

## 部署

### GitHub Pages
1. 在 GitHub 新建仓库，把本目录内容推到 `main` 分支（确保 `index.html` 在根目录）。
2. Settings → Pages → Source 选 `main` / `(root)`。
3. 访问 `https://<用户名>.github.io/<仓库名>/`。

### Vercel / Netlify
- 新建项目 → 关联仓库 → Framework 选 **Other** → Build command 留空 → Output directory 填 `.` → 部署。

### 自定义域名
在托管平台填写域名，然后加一条 CNAME 记录指向平台给的地址，证书会自动签发。

## 无障碍与性能

- 语义化标签、`skip-link`、`aria` 属性、键盘可见焦点
- 尊重 `prefers-reduced-motion`，关闭动画与平滑滚动
- 纯 HTML/CSS/JS，无框架无构建，首屏只加载一张 SVG 头像
- 图片均为内联 SVG，体积小、任意缩放不失真

## 许可

内容与插画可自由用于个人项目，替换为自己的即可。
