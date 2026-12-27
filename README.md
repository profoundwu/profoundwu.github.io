# Bo · 技术与思考

基于 Jekyll + Chirpy 7.6。顶部导航包含首页、专题、归档和搜索。桌面首页使用带插画的欢迎区和文章列表；手机首页使用两侧留白的卡片。星舰头像及轻盈白配色保留。右上角太阳/月亮按钮可切换全站明亮或黑暗模式，首次跟随系统，手动选择后在当前浏览器记住；手机同样可用。

首页每页最多显示 5 篇真实文章；文章底部使用去重的相关推荐列表，最多 5 条。代码窗口使用红、黄、绿圆点，页脚提供 GitHub 与 RSS。

站点地址：https://profoundwu.github.io

## 日常写作

文章存放在 `_posts/`，图片放在 `assets/img/`。可以在本地编辑，也可以直接在 GitHub 网页中新建 Markdown 文件。

创建文章：

```sh
python3 tools/new-post.py "重新理解 Go 接口" --slug go-interface-design --category 编程与设计 --tags Go,接口设计
```

先写草稿则加 `--draft`，文章会保存到 `_drafts/`，正式发布不会包含草稿。完成后，将它移到 `_posts/` 并按 `YYYY-MM-DD-slug.md` 命名。

文章格式：

```yaml
---
title: "文章标题"
date: 2026-10-23 15:00:00 +0800
description: "一两句话概括文章内容。"
categories: [编程与设计]
tags: [Go, 接口设计]
toc: true
---
```

在上述元数据之后写 Markdown 正文，使用二级标题自动生成目录。代码块写明语言，例如 `go`。文章图片可引用 `/assets/img/example.jpg`。

## 本地预览

安装 Ruby 3.4 和 Bundler 后，在仓库根目录运行：

```sh
bundle config set --local path vendor/bundle
bundle install
bundle exec jekyll serve
```

然后打开 http://127.0.0.1:4000 。要查看草稿，运行 `bundle exec jekyll serve --drafts`。

也可以使用隔离的 Docker 环境：

```sh
docker compose up --build
```

打开相同地址，按 Ctrl+C 停止。首次运行需要下载 Ruby 镜像和依赖。

## 发布到 GitHub Pages

仓库使用 `profoundwu.github.io`，默认分支为 `main`。在 Settings → Pages → Source 选择 GitHub Actions。以后将文章提交到 `main`，工作流会自动构建、检查内部链接并发布。

手动检查：

```sh
JEKYLL_ENV=production bundle exec jekyll build
bundle exec htmlproofer _site --disable-external --allow-hash-href
```

`.github/workflows/check.yml` 检查 PR；`pages-deploy.yml` 负责正式部署。构建产物 `_site/` 不提交到仓库。

## 浏览器回归检查

安装 Node.js 22，用浏览器测试配置构建站点后运行：

```sh
JEKYLL_ENV=production bundle exec jekyll build --config _config.yml,tests/browser/jekyll.yml
npm ci
npx playwright install chromium webkit
npm run test:e2e
```

测试使用 Chromium 检查桌面和手机页面，覆盖页面初始化、明暗模式与刷新记忆、搜索、目录跳转及关键配色。正文链接另用 WebKit 手机环境检查，并模拟旧版 Safari 忽略组合下划线声明的解析行为。测试会自动在本机启动和关闭静态预览，不会访问正式站点。

Ruby 通过 Docker 运行时，可先构建，再在宿主机运行上述 npm 命令：

```sh
docker run --rm -v "$PWD:/site" -w /site -e BUNDLE_PATH=/site/vendor/bundle -e JEKYLL_ENV=production ruby:3.4-bookworm bundle exec jekyll build --config _config.yml,tests/browser/jekyll.yml
```

默认检查 `_site/`。使用其他构建目录可设置 `E2E_SITE_DIR`；构建使用非空 `baseurl` 时，还须将相同前缀传给测试，例如 `E2E_BASE_PATH=/blog npm run test:e2e`。测试使用本机 4173 端口，端口被占用时会停止，避免误测其他站点。

本地下载浏览器较慢时，可以将 `E2E_CHROMIUM_EXECUTABLE_PATH` 设为已有 Chrome / Chromium 可执行文件的绝对路径。CI 默认安装与锁定的 Playwright 版本匹配的浏览器。

PR 和正式部署前均执行同一套检查，失败会阻止发布。失败的截图、浏览器异常和 trace 保存在 `test-results/`，HTML 报告位于 `playwright-report/`；CI 会将这些文件作为 artifact 保留 7 天。本地可运行 `npx playwright show-report` 查看报告。

## 修改外观和内容

- `_config.yml`：姓名、签名、站点地址和头像。
- `assets/css/themes.css`：统一的明暗配色变量，包含正文、导航、表面及交互状态的颜色。
- 修改 `--main-bg` 时，同步 `_includes/head.html` 中明暗两种 `theme-color`。主题按钮直接复用这些颜色，避免初始化时强制计算整页样式；浏览器测试会检查两者一致。
- `assets/css/light-air.css`：字体、正文排版与目录交互样式，通过变量使用配色。
- 正文链接的下划线类型、颜色和粗细使用独立属性，兼容不支持完整 `text-decoration` 简写的 Safari。每份运行时 CSS 的 URL 使用自身内容的 SHA-256 版本号。
- 代码块随正文一次排版，避免滚动时用实际内容替换占位高度。Markdown 示例保持自动换行。手机目录浮栏显隐不改变正文位置，浏览器回归检查实际文章和多代码块长文的滚动高度稳定性。
- 可复制的自然语言输入示例统一使用 `text` 代码围栏，无需额外 HTML 或类名。`text` / `plaintext` / `markdown` 与程序代码共用窗口外框、三色圆点、居中语言标签和复制按钮；自然语言内容自动换行且隐藏行号，程序代码继续标注实际语言并按需横向滚动。
- `assets/css/code-theme.css`：全站代码窗口的明暗配色及 Rouge 语法颜色。浅色参考 Josh W. Comeau 的代码主题，深色采用 Dracula，注释、行号和顶部控件提亮以保证可读性。使用实际语言的代码围栏会自动着色，不需要额外高亮脚本；`text` 保持纯文本。配色只作用于文章代码窗口，不改变行内代码及正文配色。
- `assets/css/journal.css`：页面容器、导航、首页、文章外框及其桌面与手机布局。
- `assets/css/runtime/`：公共、索引和文章的样式产物。`_data/style_bundles.json` 定义页面和编译器共同使用的加载条件。编译器用 Jekyll 生成的 HTML 和站点脚本判定上游选择器是否可达，并按使用位置分配配色变量。新增依赖上游样式的正文标记时也要检查分包产物。
- 修改样式后，先执行生产 Jekyll 构建以编译主题，再运行 `npm run build:css`，由 `tools/build-styles.mjs` 生成精简样式和 `_data/style_versions.json`。重新执行同一条 Jekyll 构建命令，使页面引用新生成的版本。将精简样式和版本清单随源码一同提交。CI 在生产构建后用 `npm run check:css` 核对版本清单、已提交的 CSS 与发布目录中的 CSS。重新使用旧控件时，构建会要求恢复其样式，防止静默缺失。
- `_layouts/home.html`：首页横幅、空状态和文章列表，保留每页 5 篇的分页。
- `_includes/topbar.html`：顶部导航与搜索。
- `assets/css/icons.css`：轻量 SVG 图标，保留 Chirpy 的图标类名以兼容交互。
- `_includes/head.html`、`_includes/js-selector.html`：基于 Chirpy 7.6 覆写资源入口。主题升级时对照上游检查。生成的正文含可放大图片链接时，页面才加载灯箱样式和脚本。
- `_includes/datetime.html`：按站点时区在构建时生成日期、完整时间提示和 `datetime` 属性。格式在 `_data/locales/zh-CN.yml` 中配置；页面不再请求 Day.js 或在初始化时改写日期。
- `_javascript/common.js`、`_javascript/article.js`：公共页面与文章的脚本入口，只导入实际使用的行为；Bootstrap 仅保留文章提示所需的 Tooltip，不再加载继承主题的整页脚本。
- `_javascript/clipboard.js`：代码和分享链接共用原生剪贴板写入；不可用或失败时尝试选区复制，随后恢复焦点与选区，失败则提示手动复制。页面不再请求 Clipboard.js。
- “返回顶部”用 50px 位置标记和 IntersectionObserver 更新，不在初始化及每次滚动时同步读取布局。手机目录首次打开时生成，桌面目录在首帧后生成；日期与分享提示使用委托事件，复制提示首次使用时创建。
- `assets/js/runtime/`：已生成并纳入版本库的精简脚本，Ruby 本地预览和 Docker 可直接使用。修改入口或相关脚本后，运行 `npm ci`、`npm run build:js`，并一并提交生成文件；CI 用 `npm run check:js` 检查源码与产物一致。
- `_javascript/search.js`：统一处理桌面和移动端搜索交互。首次聚焦时读取 `assets/js/data/search.json`，匹配标题、分类、标签和最多 200 字的摘要。
- `_layouts/categories.html`、`_data/topics.yml`：专题折叠列表与可选简介，点击整行展开全部文章；`assets/js/topics-toggle.js` 提供可中断动画，无脚本时保留原生展开功能。
- `docs/design-review/index.html`：本轮同尺寸的修改前后截图与资源对比，不发布到正式站点。
- `_includes/related-posts.html`：合并相关文章与相邻文章，去重后最多 5 条。
- `_includes/sidebar.html`：手机端 80px 图标侧栏，44px 头像；只显示彩色导航图标，保留无障碍名称。
- `assets/js/toc-navigation.js`：统一管理目录生成、断点切换、弹窗开关、章节跳转、滚动恢复和高亮清理，通过文章入口构建后加载。
- `_tabs/about.md`：关于页。
- `assets/img/README.md`：星舰图片来源。
- `_drafts/writing-example.md`：写作模板，不发布为正式文章。

正式站点不包含原型切换器，也不发布演示文章。最初没有文章时显示空状态，发布第一篇 Markdown 后自动出现文章列表、分类和标签。

主题使用 MIT 许可。星舰照片来自 SpaceX / The Planetary Society，来源页注明属于公共领域。第三方前端资源位于 `assets/lib/`，保留其上游许可文件。

已确认原型保存在独立分支 `codex/prototype-journal-layout`，正式分支不包含原型代码和演示内容。
