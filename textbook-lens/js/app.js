import { parsePdf } from "./pdf-parser.js";
import { parseEpub } from "./epub-parser.js";
import {
  parseTerms,
  searchModel,
  extractKnowledge,
  TYPE_META,
  getSectionContentLength,
} from "./engine.js";
import {
  bookIdForFile,
  listBooks,
  getBook,
  getBookBuffer,
  saveBookFile,
  patchBook,
  deleteBook,
} from "./library.js";

const $ = (id) => document.getElementById(id);

const metaWithSource = {
  ...TYPE_META,
  source: { label: "原文", className: "badge-source" },
};

const state = {
  pdf: null,
  model: null,
  currentPage: 1,
  renderedPage: 0,
  renderToken: 0,
  renderTask: null,
  cssViewport: null,
  zoom: 1,
  activeSectionId: null,
  activeChapterId: null,
  knowledgeScopeId: null,
  knowledgePoints: [],
  knowledgeCache: new Map(),
  currentScope: null,
  query: "",
  terms: [],
  search: null,
  activeHitId: null,
  activeHitIndex: -1,
  hitsByPage: new Map(),
  sideTab: "outline",
  collapsed: new Set(),
  focusLineId: null,
  pendingScroll: false,
  loading: false,
  resizeTimer: 0,
  drawerOpen: false,
  bookId: null,
  restoreScrollRatio: null,
  positionTimer: 0,
};

const refs = {
  topbar: $("topbar"),
  landing: $("landing"),
  workspace: $("workspace"),
  docChip: $("docChip"),
  docChipTitle: $("docChipTitle"),
  docChipMeta: $("docChipMeta"),
  btnUpload: $("btnUpload"),
  btnSample: $("btnSample"),
  btnSampleHero: $("btnSampleHero"),
  btnSampleEpubHero: $("btnSampleEpubHero"),
  dropzone: $("dropzone"),
  fileInput: $("fileInput"),
  loadingOverlay: $("loadingOverlay"),
  loadingTitle: $("loadingTitle"),
  loadingFile: $("loadingFile"),
  progressBar: $("progressBar"),
  loadingDetail: $("loadingDetail"),
  toast: $("toast"),
  sideTitle: $("sideTitle"),
  sideMeta: $("sideMeta"),
  tabOutline: $("tabOutline"),
  tabResults: $("tabResults"),
  tabResultCount: $("tabResultCount"),
  outlinePanel: $("outlinePanel"),
  resultsPanel: $("resultsPanel"),
  btnCloseSidebar: $("btnCloseSidebar"),
  searchForm: $("searchForm"),
  searchInput: $("searchInput"),
  searchClear: $("searchClear"),
  searchSub: $("searchSub"),
  suggestions: $("suggestions"),
  searchHint: $("searchHint"),
  resultBar: $("resultBar"),
  locateText: $("locateText"),
  hitCounter: $("hitCounter"),
  btnPrevHit: $("btnPrevHit"),
  btnNextHit: $("btnNextHit"),
  resultNav: $("resultNav"),
  readerCrumb: $("readerCrumb"),
  pageIndicator: $("pageIndicator"),
  btnPrevPage: $("btnPrevPage"),
  btnNextPage: $("btnNextPage"),
  btnZoomOut: $("btnZoomOut"),
  btnZoomIn: $("btnZoomIn"),
  zoomIndicator: $("zoomIndicator"),
  btnFit: $("btnFit"),
  viewerScroll: $("viewerScroll"),
  viewerLoading: $("viewerLoading"),
  pdfPage: $("pdfPage"),
  epubPage: $("epubPage"),
  pdfCanvas: $("pdfCanvas"),
  highlightLayer: $("highlightLayer"),
  zoomNav: $("zoomNav"),
  viewerStatus: $("viewerStatus"),
  insightsPanel: $("insightsPanel"),
  insightsContext: $("insightsContext"),
  knowledgeList: $("knowledgeList"),
  btnCopyPoints: $("btnCopyPoints"),
  drawerBackdrop: $("drawerBackdrop"),
  btnOpenSidebar: $("btnOpenSidebar"),
  btnOpenInsights: $("btnOpenInsights"),
  btnCloseInsights: $("btnCloseInsights"),
  sidebar: $("sidebar"),
  btnLibrary: $("btnLibrary"),
  librarySection: $("librarySection"),
  libraryList: $("libraryList"),
};

/* ------------------------------- utils ------------------------------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function formatNumber(n) {
  return new Intl.NumberFormat("zh-CN").format(n || 0);
}

function pageUnit() {
  return state.model?.format === "epub" ? "节" : "页";
}

function pageBadge(pageNumber) {
  return state.model?.format === "epub" ? `§${pageNumber}` : `P.${pageNumber}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightText(text, terms) {
  const cleaned = [...new Set((terms || []).filter(Boolean))].sort(
    (a, b) => b.length - a.length
  );
  if (!cleaned.length) return escapeHtml(text);
  const regex = new RegExp(`(${cleaned.map(escapeRegExp).join("|")})`, "gi");
  return String(text)
    .split(regex)
    .map((part, index) => (index % 2 === 1 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join("");
}

let toastTimer = 0;
function showToast(message, isError = false, duration = 2800) {
  if (!refs.toast) return;
  clearTimeout(toastTimer);
  refs.toast.textContent = message;
  refs.toast.classList.toggle("error", isError);
  refs.toast.classList.add("show");
  toastTimer = window.setTimeout(() => refs.toast.classList.remove("show"), duration);
}

function debounce(fn, wait) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), wait);
  };
}

function formatBytes(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatRelativeTime(timestamp) {
  if (!timestamp) return "";
  const diff = Date.now() - timestamp;
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)} 天前`;
  return new Date(timestamp).toLocaleDateString("zh-CN");
}

/* ------------------------- 阅读位置：记住 & 恢复 ------------------------- */

function currentPosition() {
  const container = refs.viewerScroll;
  const max = container.scrollHeight - container.clientHeight;
  return {
    page: state.currentPage,
    zoom: state.zoom,
    sectionId: state.activeSectionId || null,
    scrollRatio: max > 0 ? clamp(container.scrollTop / max, 0, 1) : 0,
    updatedAt: Date.now(),
  };
}

function schedulePositionSave() {
  if (!state.bookId || !state.model) return;
  clearTimeout(state.positionTimer);
  state.positionTimer = window.setTimeout(savePositionNow, 350);
}

async function savePositionNow() {
  if (!state.bookId || !state.model) return;
  clearTimeout(state.positionTimer);
  try {
    await patchBook(state.bookId, {
      position: currentPosition(),
      lastOpenedAt: Date.now(),
    });
  } catch {
    /* 存储不可用时不影响阅读 */
  }
}

function applyPosition(position) {
  if (!position || !state.model) return false;
  const model = state.model;
  state.currentPage = clamp(Number(position.page) || 1, 1, model.pageCount);
  state.zoom = clamp(Number(position.zoom) || 1, 0.6, 2.4);
  const section = position.sectionId
    ? model.sectionById.get(position.sectionId)
    : null;
  const active = section || currentPageSection();
  if (active) {
    state.activeSectionId = active.id;
    state.activeChapterId = active.chapterId ?? active.id;
    state.knowledgeScopeId = active.id;
    expandAncestors(active);
  }
  state.focusLineId = null;
  state.pendingScroll = false;
  state.restoreScrollRatio =
    typeof position.scrollRatio === "number" ? clamp(position.scrollRatio, 0, 1) : 0;
  return true;
}

function applyRestoreScroll() {
  if (state.restoreScrollRatio == null) return;
  const ratio = state.restoreScrollRatio;
  state.restoreScrollRatio = null;
  requestAnimationFrame(() => {
    if (!state.model) return;
    const container = refs.viewerScroll;
    const max = container.scrollHeight - container.clientHeight;
    container.scrollTop = max > 0 ? Math.round(max * ratio) : 0;
  });
}

/* ------------------------------- loading ------------------------------- */

function showLoading(fileName, title = "正在读懂这本教材…") {
  state.loading = true;
  refs.loadingTitle.textContent = title;
  refs.loadingFile.textContent = fileName || "";
  refs.progressBar.style.width = "0%";
  refs.loadingDetail.textContent = "准备解析";
  refs.loadingOverlay.hidden = false;
}

function setLoadingProgress(percent, detail) {
  refs.progressBar.style.width = `${clamp(percent, 0, 100)}%`;
  if (detail) refs.loadingDetail.textContent = detail;
}

function hideLoading() {
  state.loading = false;
  refs.loadingOverlay.hidden = true;
}

/* ------------------------------- document ------------------------------- */

function chainForSection(section) {
  const chain = [];
  let cur = section;
  while (cur) {
    chain.unshift(cur.title);
    cur = cur.parentId ? state.model.sectionById.get(cur.parentId) : null;
  }
  return chain;
}

function topChapterOf(section) {
  let cur = section;
  while (cur && cur.parentId) {
    cur = state.model.sectionById.get(cur.parentId);
  }
  return cur;
}

function currentPageSection() {
  if (!state.model) return null;
  for (let pageNum = state.currentPage; pageNum >= 1; pageNum -= 1) {
    const page = state.model.pages[pageNum - 1];
    if (!page) continue;
    const line = page.lines.find((l) => !l.furniture && !l.isToc && l.sectionId);
    if (line) return state.model.sectionById.get(line.sectionId) || null;
  }
  return null;
}

function expandAncestors(section) {
  let cur = section;
  while (cur) {
    state.collapsed.delete(cur.id);
    cur = cur.parentId ? state.model.sectionById.get(cur.parentId) : null;
  }
}

function rebuildHitsByPage() {
  const map = new Map();
  if (state.search && state.search.hits) {
    for (const hit of state.search.hits) {
      if (!map.has(hit.page)) map.set(hit.page, []);
      map.get(hit.page).push(hit);
    }
  }
  state.hitsByPage = map;
}

function resetSearchState() {
  state.query = "";
  state.terms = [];
  state.search = null;
  state.activeHitId = null;
  state.activeHitIndex = -1;
  state.hitsByPage = new Map();
  state.focusLineId = null;
  state.pendingScroll = false;
  refs.searchInput.value = "";
  refs.searchClear.hidden = true;
}

function resetDocumentState() {
  state.currentPage = 1;
  state.renderedPage = 0;
  state.restoreScrollRatio = null;
  state.renderToken += 1;
  if (state.renderTask) {
    try {
      state.renderTask.cancel();
    } catch {
      /* ignore */
    }
    state.renderTask = null;
  }
  state.cssViewport = null;
  state.zoom = 1;
  state.activeSectionId = null;
  state.activeChapterId = null;
  state.knowledgeScopeId = null;
  state.knowledgePoints = [];
  state.knowledgeCache = new Map();
  state.currentScope = null;
  state.focusLineId = null;
  state.pendingScroll = false;
  state.sideTab = "outline";
  state.collapsed = new Set(
    (state.model?.sections || []).filter((s) => s.level >= 2).map((s) => s.id)
  );
  state.query = "";
  state.terms = [];
  state.search = null;
  state.activeHitId = null;
  state.activeHitIndex = -1;
  state.hitsByPage = new Map();
  refs.searchInput.value = "";
  refs.searchClear.hidden = true;
  refs.resultBar.hidden = true;
  refs.searchSub.hidden = false;
  refs.knowledgeList.replaceChildren();
  refs.insightsContext.textContent = "";
  refs.btnCopyPoints.disabled = true;
  refs.highlightLayer.replaceChildren();
  refs.pdfPage.hidden = true;
  refs.epubPage.hidden = true;
  refs.epubPage.replaceChildren();
  refs.pdfCanvas.width = 0;
  refs.pdfCanvas.height = 0;
  refs.viewerLoading.hidden = false;
  refs.viewerLoading.textContent = "正在呈现页面…";
}

function setSideTab(tab, opts = {}) {
  state.sideTab = tab;
  const isOutline = tab === "outline";
  refs.tabOutline.classList.toggle("active", isOutline);
  refs.tabResults.classList.toggle("active", !isOutline);
  refs.tabOutline.setAttribute("aria-selected", String(isOutline));
  refs.tabResults.setAttribute("aria-selected", String(!isOutline));
  refs.outlinePanel.hidden = !isOutline;
  refs.resultsPanel.hidden = isOutline;
  if (!opts.silent) {
    if (isOutline) {
      requestAnimationFrame(() => {
        const active = refs.outlinePanel.querySelector(".toc-row.active");
        if (active) active.scrollIntoView({ block: "nearest" });
      });
    } else {
      requestAnimationFrame(() => {
        const active = refs.resultsPanel.querySelector(".result-hit.active");
        if (active) active.scrollIntoView({ block: "nearest" });
      });
    }
  }
}

function renderDocumentMeta() {
  const model = state.model;
  if (!model) return;
  const chapters = model.chapters || [];
  const numbered = chapters.filter((c) =>
    /^(第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章篇部]|chapter\s+\d+|part\s+\d+)/i.test(c.title)
  ).length;
  const chapterCount = numbered || chapters.length;
  const sectionCount = (model.sections || []).filter((s) => s.level > 0).length;
  const chars = formatNumber(model.stats.chars);
  const pages = model.stats.pages;
  const isEpub = model.format === "epub";

  refs.sideTitle.textContent = model.title;
  refs.sideMeta.textContent = model.scanned
    ? `${pages} 页 · 可能为扫描版 · 未识别到文字层`
    : isEpub
      ? `${chapterCount} 章 · ${sectionCount} 节 · ${chars} 字`
      : `${pages} 页 · ${chapterCount} 章 · ${sectionCount} 节 · ${chars} 字`;
  refs.docChipTitle.textContent = model.title;
  refs.docChipMeta.textContent = model.scanned
    ? `${pages} 页 · 扫描版`
    : isEpub
      ? `EPUB · ${chars} 字`
      : `${pages} 页 · ${chars} 字`;
  refs.docChip.hidden = false;
  refs.topbar.classList.add("is-doc");
  document.title = `${model.title} · 书镜`;

  refs.searchInput.disabled = Boolean(model.scanned);
  refs.searchInput.placeholder = model.scanned
    ? "扫描版 PDF 暂不支持文字检索"
    : "输入关键词，定位到原文所在章节…";
  const searchBtn = refs.searchForm.querySelector(".btn-search");
  if (searchBtn) searchBtn.disabled = Boolean(model.scanned);
  refs.searchHint.textContent = model.scanned
    ? "未检测到可提取的文字层，可能是扫描版 PDF；当前版本暂不支持 OCR。"
    : "支持中文或英文关键词；多个词用空格分隔，如“心流 反馈”。";

  if (refs.zoomNav) refs.zoomNav.hidden = isEpub;
  const unit = pageUnit();
  refs.btnPrevPage.title = `上一${unit} (←)`;
  refs.btnPrevPage.setAttribute("aria-label", `上一${unit}`);
  refs.btnNextPage.title = `下一${unit} (→)`;
  refs.btnNextPage.setAttribute("aria-label", `下一${unit}`);
}

function renderSuggestions() {
  refs.suggestions.replaceChildren();
  const model = state.model;
  if (!model || model.scanned || !model.suggestions.length) {
    refs.suggestions.hidden = true;
    return;
  }
  refs.suggestions.hidden = false;
  refs.suggestions.appendChild(el("span", "sugg-label", "试 搜"));
  for (const term of model.suggestions) {
    const btn = el("button", "", term);
    btn.type = "button";
    btn.dataset.suggestion = term;
    refs.suggestions.appendChild(btn);
  }
}

function renderOutline() {
  refs.outlinePanel.replaceChildren();
  const model = state.model;
  if (!model) return;
  if (model.scanned) {
    const box = el("div", "side-empty", "这本教材没有可提取的文字层，可能是扫描版 PDF。");
    const sub = el("div", "side-empty", "暂不支持 OCR，检索与知识点提炼不可用，但仍可浏览原文。");
    sub.style.paddingTop = "0";
    refs.outlinePanel.append(box, sub);
    return;
  }
  if (!model.chapters.length) {
    refs.outlinePanel.appendChild(
      el("div", "side-empty", "没有识别到章节标题。可以在上方输入关键词检索整本教材。")
    );
    return;
  }

  const counts = new Map();
  if (state.search?.total) {
    for (const hit of state.search.hits) {
      let cur = hit.sectionId ? model.sectionById.get(hit.sectionId) : null;
      while (cur) {
        counts.set(cur.id, (counts.get(cur.id) || 0) + 1);
        cur = cur.parentId ? model.sectionById.get(cur.parentId) : null;
      }
    }
  }

  const activeChain = new Set();
  let activeCur = state.activeSectionId ? model.sectionById.get(state.activeSectionId) : null;
  while (activeCur) {
    activeChain.add(activeCur.id);
    activeCur = activeCur.parentId ? model.sectionById.get(activeCur.parentId) : null;
  }

  const renderNode = (section) => {
    const group = el("div", "toc-group");
    group.dataset.sectionId = section.id;
    if (state.collapsed.has(section.id)) group.classList.add("is-collapsed");
    const children = (section.childrenIds || [])
      .map((id) => model.sectionById.get(id))
      .filter(Boolean);

    const row = el(
      "div",
      `toc-row toc-level-${Math.min(section.level, 2)}${activeChain.has(section.id) ? " active" : ""}`
    );

    const caret = el(
      "button",
      `toc-caret${children.length ? "" : " is-placeholder"}`
    );
    caret.type = "button";
    caret.innerHTML = "▾";
    caret.setAttribute("aria-label", children.length ? `折叠或展开 ${section.title}` : "");
    if (children.length) {
      caret.addEventListener("click", (event) => {
        event.stopPropagation();
        if (state.collapsed.has(section.id)) state.collapsed.delete(section.id);
        else state.collapsed.add(section.id);
        renderOutline();
      });
    }
    row.appendChild(caret);

    const label = el("button", "toc-label");
    label.type = "button";
    label.title = section.title;
    label.appendChild(el("span", "toc-title", section.title));
    label.appendChild(el("span", "toc-page", String(section.page)));
    const hitCount = counts.get(section.id) || 0;
    if (hitCount) label.appendChild(el("span", "toc-hits", String(hitCount)));
    label.addEventListener("click", () => selectSection(section.id));
    row.appendChild(label);

    group.appendChild(row);
    if (children.length && !state.collapsed.has(section.id)) {
      const childWrap = el("div", "toc-children");
      for (const child of children) childWrap.appendChild(renderNode(child));
      group.appendChild(childWrap);
    }
    return group;
  };

  for (const chapter of model.chapters) {
    refs.outlinePanel.appendChild(renderNode(chapter));
  }
}

function renderResults() {
  refs.resultsPanel.replaceChildren();
  const model = state.model;
  if (!model) return;
  if (!state.query) {
    refs.resultsPanel.appendChild(
      el("div", "side-empty", "在搜索框输入关键词，按「定位」开始检索。命中结果会按章节排列在这里。")
    );
    return;
  }
  if (!state.search || !state.search.total) {
    const box = el("div", "no-results");
    box.appendChild(el("strong", "", `没有找到「${state.query}」`));
    box.appendChild(el("div", "", "试试更短的关键词，或点击下面的词直接定位："));
    if (model.suggestions?.length && !model.scanned) {
      const list = el("div", "suggestion-list");
      for (const term of model.suggestions) {
        const btn = el("button", "", term);
        btn.type = "button";
        btn.dataset.suggestion = term;
        list.appendChild(btn);
      }
      box.appendChild(list);
    }
    refs.resultsPanel.appendChild(box);
    return;
  }

  const meta = el("div", "results-meta");
  const left = document.createElement("span");
  left.innerHTML = `共 <b>${state.search.total}</b> 处命中 · <b>${state.search.groups.length}</b> 个章节`;
  meta.appendChild(left);
  const right = el("span", "", "按章节相关度排序");
  meta.appendChild(right);
  refs.resultsPanel.appendChild(meta);

  for (const group of state.search.groups) {
    const groupEl = el("div", "result-group");
    const head = el("div", "result-group-head");
    head.appendChild(el("span", "result-group-title", group.title));
    head.appendChild(el("span", "count", `${group.count} 处`));
    groupEl.appendChild(head);

    const hitsEl = el("div", "result-hits");
    for (const hit of group.hits) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `result-hit${state.activeHitId === hit.id ? " active" : ""}`;
      btn.dataset.hitId = String(hit.id);

      const hitMeta = el("div", "result-hit-meta");
      hitMeta.appendChild(el("span", "page-pill", pageBadge(hit.page)));
      const path = hit.breadcrumb?.slice(1)?.join(" › ") || hit.sectionTitle || "";
      hitMeta.appendChild(el("span", "result-hit-path", path));
      btn.appendChild(hitMeta);

      const snippet = document.createElement("div");
      snippet.className = "result-snippet";
      snippet.innerHTML = highlightText(hit.snippet, state.terms);
      btn.appendChild(snippet);
      hitsEl.appendChild(btn);
    }
    groupEl.appendChild(hitsEl);
    refs.resultsPanel.appendChild(groupEl);
  }
}

/* ------------------------------- knowledge ------------------------------- */

function renderEmptyKnowledge(title, text) {
  const box = el("div", "insights-empty");
  const glyph = el("div", "empty-glyph", "✦");
  box.appendChild(glyph);
  box.appendChild(el("strong", "", title));
  box.appendChild(el("span", "", text));
  refs.knowledgeList.replaceChildren(box);
  state.knowledgePoints = [];
  refs.btnCopyPoints.disabled = true;
}

function renderInsightsContext(scope, queryMode, queryNotFound = false) {
  refs.insightsContext.replaceChildren();
  const main = el("span", "ctx-main");
  const sub = el("span", "");
  const sep = el("span", "ctx-sep", "·");
  const chain = scope ? chainForSection(scope) : [];
  main.textContent = chain[0] || "教材要点";
  if (chain.length > 1) {
    sub.textContent = chain.slice(1).join(" › ");
    sub.className = "ctx-section";
  } else {
    sub.textContent = "本章重点";
    sub.className = "ctx-section";
  }
  refs.insightsContext.append(main, sep, sub);
  if (queryMode) {
    const q = el("span", "ctx-query");
    q.textContent = queryNotFound
      ? `未找到「${state.query}」`
      : `围绕「${state.query}」`;
    const sep2 = el("span", "ctx-sep", "·");
    refs.insightsContext.append(sep2, q);
  }
}

function renderKnowledge() {
  const model = state.model;
  if (!model) {
    renderEmptyKnowledge("还没有教材", "上传一本 PDF 或 EPUB，即可开始定位与提炼。");
    return;
  }
  if (model.scanned) {
    refs.insightsContext.textContent = "扫描版 PDF · 暂不可用";
    renderEmptyKnowledge("没有可提取的文字", "当前版本不支持扫描件 OCR，知识点提炼暂不可用。");
    return;
  }

  const hasQuery = Boolean(state.query);
  const queryHasHits = Boolean(hasQuery && state.search && state.search.total);
  let terms = queryHasHits ? state.terms : [];
  let scope = null;

  if (queryHasHits) {
    scope = model.sectionById.get(state.knowledgeScopeId) || model.sectionById.get(state.search.topChapterId);
  } else {
    scope = model.sectionById.get(state.knowledgeScopeId) || currentPageSection();
    if (scope && scope.parentId) {
      // 节的内容太少时，回退到所在章，避免右栏过于零碎
      if (getSectionContentLength(model, scope) < 220) scope = topChapterOf(scope);
    }
  }

  if (!scope) {
    renderInsightsContext(null, false);
    renderEmptyKnowledge("还没有定位到章节", "从左侧目录选择一个章节，或在上方输入关键词检索。");
    return;
  }

  const cacheKey = `${scope.id}|${terms.join("|")}`;
  let result = state.knowledgeCache.get(cacheKey);
  if (!result) {
    result = extractKnowledge(model, scope, { terms });
    state.knowledgeCache.set(cacheKey, result);
  }

  if (!result.points.length && scope.parentId) {
    const parent = topChapterOf(scope);
    scope = parent;
    const parentKey = `${scope.id}|${terms.join("|")}`;
    result = state.knowledgeCache.get(parentKey);
    if (!result) {
      result = extractKnowledge(model, scope, { terms });
      state.knowledgeCache.set(parentKey, result);
    }
  }

  if (!result.points.length) {
    state.currentScope = scope;
    renderInsightsContext(scope, queryHasHits);
    renderEmptyKnowledge("这里没有明显的定义或要点", "可以试试切换到其他章节，或直接用关键词检索原文。");
    return;
  }

  let points = result.points.map((p) => ({ ...p }));
  if (queryHasHits && !points.some((p) => p.related)) {
    const hit = state.search.hits.find((h) => h.id === state.activeHitId) || state.search.topHit;
    if (hit) {
      points.unshift({
        text: hit.lineText.trim(),
        type: "source",
        related: true,
        page: hit.page,
        lineId: hit.lineId,
        sectionId: hit.sectionId,
        sectionTitle: hit.sectionTitle,
        score: 99,
      });
    }
  }

  state.currentScope = scope;
  state.knowledgePoints = points;
  renderInsightsContext(scope, hasQuery, hasQuery && !queryHasHits);

  const groups = [];
  if (queryHasHits) {
    const related = points.filter((p) => p.related);
    const others = points.filter((p) => !p.related);
    if (related.length) {
      groups.push({ title: `与「${state.query}」相关`, points: related });
    }
    if (others.length) {
      groups.push({ title: scope.parentId ? "本节其他要点" : "本章其他要点", points: others });
    }
  } else {
    groups.push({ title: scope.parentId ? "本节重点" : "本章重点", points });
  }

  const frag = document.createDocumentFragment();
  let pointIndex = 0;
  for (const group of groups) {
    const groupEl = el("section", "kn-group");
    const title = el("div", "kn-group-title");
    const titleText = el("span", "", group.title);
    titleText.title = group.title;
    title.appendChild(titleText);
    title.appendChild(el("b", "", String(group.points.length)));
    groupEl.appendChild(title);

    for (const point of group.points) {
      const idx = pointIndex;
      pointIndex += 1;
      const meta = metaWithSource[point.type] || metaWithSource.point;
      const card = el("article", `k-card${queryHasHits && point.related ? " related" : ""}`);
      card.dataset.pointIndex = String(idx);

      const head = el("div", "k-head");
      head.appendChild(el("span", `badge ${meta.className}`, meta.label));
      if (queryHasHits && point.related) {
        head.appendChild(el("span", "related-mark", "相关"));
      }
      head.appendChild(el("span", "k-page", pageBadge(point.page)));
      card.appendChild(head);

      const text = el("p", "k-text");
      text.innerHTML = highlightText(point.text, terms);
      card.appendChild(text);

      const chain = point.sectionId
        ? chainForSection(model.sectionById.get(point.sectionId))
        : [];
      const path = chain.length ? chain.join(" › ") : point.sectionTitle || scope.title;
      const footer = el("div", "k-source");
      const source = el("span", "k-source-title", path);
      source.title = path;
      footer.appendChild(source);
      const jump = el("button", "k-jump", "原文 →");
      jump.type = "button";
      jump.dataset.pointIndex = String(idx);
      footer.appendChild(jump);
      card.appendChild(footer);
      groupEl.appendChild(card);
    }
    frag.appendChild(groupEl);
  }

  refs.knowledgeList.replaceChildren(frag);
  refs.btnCopyPoints.disabled = false;
}

/* ------------------------------- search ------------------------------- */

function updateHitCounter() {
  if (!state.search || !state.search.total) {
    refs.hitCounter.textContent = "";
    refs.btnPrevHit.disabled = true;
    refs.btnNextHit.disabled = true;
    return;
  }
  refs.hitCounter.textContent = `${state.activeHitIndex + 1} / ${state.search.total}`;
  const disabled = state.search.total <= 1;
  refs.btnPrevHit.disabled = disabled;
  refs.btnNextHit.disabled = disabled;
}

function renderSearchChrome() {
  const hasQuery = Boolean(state.query);
  refs.searchSub.hidden = hasQuery;
  refs.resultBar.hidden = !hasQuery;
  refs.searchClear.hidden = !(refs.searchInput.value || hasQuery);
  refs.tabResultCount.textContent = String(state.search?.total || 0);

  if (!hasQuery) {
    refs.locateText.textContent = "";
    updateHitCounter();
    renderSuggestions();
    return;
  }

  if (state.search && state.search.total) {
    const hit =
      state.search.hits.find((h) => h.id === state.activeHitId) || state.search.topHit;
    refs.resultNav.hidden = false;
    if (hit) {
      const chain = hit.breadcrumb?.length
        ? hit.breadcrumb
        : [modelTitleForHit(hit)];
      const chapter = escapeHtml(chain[0] || "正文");
      const section = chain.length > 1 ? chain[chain.length - 1] : "";
      refs.locateText.innerHTML = `定位到 <b>${chapter}</b>${
        section ? ` › ${escapeHtml(section)}` : ""
      } · 第 ${hit.page} ${pageUnit()}`;
    }
    updateHitCounter();
  } else {
    refs.resultNav.hidden = true;
    refs.locateText.innerHTML = `没有找到「<b>${escapeHtml(state.query)}</b>」`;
    refs.hitCounter.textContent = "";
    refs.btnPrevHit.disabled = true;
    refs.btnNextHit.disabled = true;
  }
}

function modelTitleForHit(hit) {
  const section = state.model?.sectionById.get(hit.chapterId);
  return section?.title || "正文";
}

function pickPrimaryHit(model, result, terms) {
  if (!result || !result.total) return null;
  const topGroup = result.groups.find((g) => g.chapterId === result.topChapterId);
  const pool = topGroup ? topGroup.hits : result.hits;
  if (!pool.length) return result.topHit;

  // 优先选择“标题里就包含关键词”的小节中的正文命中
  for (const hit of pool) {
    const section = model.sectionById.get(hit.sectionId);
    const line = model.lines[hit.lineId];
    if (!section || !section.parentId || !line || line.isHeading) continue;
    const sectionTitle = section.title.toLowerCase();
    if (terms.some((t) => sectionTitle.includes(t))) return hit;
  }
  // 其次是这类小节的标题命中
  for (const hit of pool) {
    const section = model.sectionById.get(hit.sectionId);
    if (!section || !section.parentId) continue;
    const sectionTitle = section.title.toLowerCase();
    if (terms.some((t) => sectionTitle.includes(t))) return hit;
  }
  // 再退而求其次：正文里的第一处命中，而不是章标题
  const nonHeading = pool.find((hit) => !model.lines[hit.lineId]?.isHeading);
  return nonHeading || pool[0];
}

function runSearch(rawQuery) {
  const model = state.model;
  if (!model) return;
  if (model.scanned) {
    showToast("扫描版 PDF 暂不支持文字检索", true);
    return;
  }
  const raw = (rawQuery || "").trim();
  if (!raw) {
    clearSearch();
    return;
  }
  const { terms } = parseTerms(raw);
  if (!terms.length) {
    clearSearch();
    return;
  }

  state.query = raw;
  state.terms = terms;
  state.search = searchModel(model, terms);
  rebuildHitsByPage();
  refs.searchInput.value = raw;
  refs.searchClear.hidden = false;
  state.focusLineId = null;

  if (state.search.total) {
    const primary = pickPrimaryHit(model, state.search, terms) || state.search.topHit;
    state.activeHitId = primary.id;
    state.activeHitIndex = Math.max(
      0,
      state.search.hits.findIndex((h) => h.id === primary.id)
    );
    state.activeChapterId = primary.chapterId;
    state.knowledgeScopeId = primary.chapterId;
    state.activeSectionId = primary.sectionId;
    state.currentPage = primary.page;
    state.pendingScroll = true;
    const hitSection = model.sectionById.get(primary.sectionId);
    if (hitSection) expandAncestors(hitSection);
  } else {
    state.activeHitId = null;
    state.activeHitIndex = -1;
    state.pendingScroll = false;
    const section = currentPageSection();
    if (section) state.knowledgeScopeId = section.id;
  }

  setSideTab("results");
  renderOutline();
  renderResults();
  renderKnowledge();
  renderSearchChrome();
  renderViewerChrome();
  renderViewer();
  closeDrawersIfMobile();
}

function clearSearch(opts = {}) {
  if (!state.model) return;
  resetSearchState();
  const section = currentPageSection();
  if (section) {
    state.activeSectionId = section.id;
    state.activeChapterId = section.chapterId;
    state.knowledgeScopeId = section.id;
  }
  state.focusLineId = null;
  setSideTab("outline");
  renderOutline();
  renderResults();
  renderKnowledge();
  renderSearchChrome();
  renderViewerChrome();
  renderViewer();
  if (opts.focus) refs.searchInput.focus();
}

function activateHitById(hitId) {
  if (!state.search) return;
  const hit = state.search.hits.find((h) => h.id === hitId);
  if (!hit) return;
  const model = state.model;
  state.activeHitId = hit.id;
  state.activeHitIndex = state.search.hits.findIndex((h) => h.id === hit.id);
  state.activeChapterId = hit.chapterId;
  state.knowledgeScopeId = hit.chapterId;
  state.activeSectionId = hit.sectionId;
  state.currentPage = hit.page;
  state.focusLineId = null;
  state.pendingScroll = true;
  state.restoreScrollRatio = null;
  const section = model.sectionById.get(hit.sectionId);
  if (section) expandAncestors(section);
  setSideTab("results");
  renderOutline();
  renderResults();
  renderKnowledge();
  renderSearchChrome();
  renderViewerChrome();
  renderViewer();
  closeDrawersIfMobile();
  schedulePositionSave();
}

function stepHit(delta) {
  if (!state.search || state.search.total <= 1) return;
  const total = state.search.total;
  const nextIndex = (state.activeHitIndex + delta + total) % total;
  activateHitById(state.search.hits[nextIndex].id);
}

/* ------------------------------- view ------------------------------- */

function renderViewerChrome() {
  const model = state.model;
  if (!model) return;
  const activeSection = state.model.sectionById.get(state.activeSectionId);
  const section = state.query
    ? activeSection && activeSection.page === state.currentPage
      ? activeSection
      : currentPageSection()
    : activeSection || currentPageSection();
  const chain = section ? chainForSection(section) : [];
  const crumb = chain.length ? chain.join(" › ") : "正文";
  refs.readerCrumb.textContent = crumb;
  refs.readerCrumb.title = crumb;
  refs.pageIndicator.textContent = `${state.currentPage} / ${model.pageCount}`;
  refs.btnPrevPage.disabled = state.currentPage <= 1;
  refs.btnNextPage.disabled = state.currentPage >= model.pageCount;
  refs.zoomIndicator.textContent = `${Math.round(state.zoom * 100)}%`;

  const pageHits = state.hitsByPage.get(state.currentPage)?.length || 0;
  const isEpub = model.format === "epub";
  if (model.scanned) {
    refs.viewerStatus.textContent = "扫描版 PDF · 检索不可用";
  } else if (state.search?.total) {
    refs.viewerStatus.textContent = `本${pageUnit()} ${pageHits} 处 · 全文 ${state.search.total} 处 · ← → ${isEpub ? "切换" : "翻页"}`;
  } else {
    refs.viewerStatus.textContent = isEpub
      ? "EPUB 正文 · 本地解析 · ← → 切换"
      : "原文预览 · 本地解析 · ← → 翻页";
  }
}

async function renderViewerPage() {
  const model = state.model;
  if (!model) return;
  if (model.format === "epub") {
    renderEpubPage();
    return;
  }
  const pdf = state.pdf;
  if (!pdf) return;
  const pageNum = state.currentPage;
  const token = ++state.renderToken;

  if (state.renderTask) {
    try {
      state.renderTask.cancel();
    } catch {
      /* ignore */
    }
    state.renderTask = null;
  }

  state.renderedPage = 0;
  state.cssViewport = null;
  refs.pdfPage.hidden = true;
  refs.epubPage.hidden = true;
  refs.highlightLayer.replaceChildren();
  refs.viewerLoading.hidden = false;
  refs.viewerLoading.textContent = "正在呈现页面…";

  try {
    const page = await pdf.getPage(pageNum);
    if (token !== state.renderToken) return;

    const style = getComputedStyle(refs.viewerScroll);
    const horizontalPadding =
      parseFloat(style.paddingLeft || "0") + parseFloat(style.paddingRight || "0");
    const available = Math.max(
      200,
      refs.viewerScroll.clientWidth - horizontalPadding - 8
    );
    const baseViewport = page.getViewport({ scale: 1 });
    const fitScale = Math.min(available / baseViewport.width, 2.0);
    const cssScale = fitScale * state.zoom;
    const cssViewport = page.getViewport({ scale: cssScale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelViewport = page.getViewport({ scale: cssScale * dpr });

    const canvas = refs.pdfCanvas;
    canvas.width = Math.max(1, Math.floor(pixelViewport.width));
    canvas.height = Math.max(1, Math.floor(pixelViewport.height));
    canvas.style.width = `${cssViewport.width}px`;
    canvas.style.height = `${cssViewport.height}px`;
    refs.pdfPage.style.width = `${cssViewport.width}px`;
    refs.pdfPage.style.height = `${cssViewport.height}px`;

    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const task = page.render({ canvasContext: ctx, viewport: pixelViewport });
    state.renderTask = task;
    await task.promise;
    if (token !== state.renderToken) return;
    state.renderTask = null;
    state.cssViewport = cssViewport;
    state.renderedPage = pageNum;
    refs.pdfPage.hidden = false;
    refs.viewerLoading.hidden = true;
    drawHighlights();
    applyRestoreScroll();
  } catch (error) {
    if (error?.name === "RenderingCancelledException") return;
    if (token !== state.renderToken) return;
    console.error("[viewer]", error);
    refs.viewerLoading.hidden = false;
    refs.viewerLoading.textContent = "页面呈现失败，请刷新后重试";
  }
}

function mergeEpubSegments(segments, length) {
  const cleaned = segments
    .map((seg) => ({
      start: clamp(seg.start, 0, length),
      end: clamp(seg.end, 0, length),
      active: Boolean(seg.active),
    }))
    .filter((seg) => seg.end > seg.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const seg of cleaned) {
    const last = merged[merged.length - 1];
    if (last && seg.start <= last.end) {
      last.end = Math.max(last.end, seg.end);
      last.active = last.active || seg.active;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

function appendEpubMarkedText(parent, line, segments) {
  if (!segments.length) {
    parent.textContent = line.text;
    return;
  }
  let cursor = 0;
  for (const seg of segments) {
    if (seg.start > cursor) {
      parent.appendChild(document.createTextNode(line.text.slice(cursor, seg.start)));
    }
    const mark = document.createElement("mark");
    mark.className = `epub-hit${seg.active ? " active" : ""}`;
    mark.textContent = line.text.slice(seg.start, seg.end);
    parent.appendChild(mark);
    cursor = seg.end;
  }
  if (cursor < line.text.length) {
    parent.appendChild(document.createTextNode(line.text.slice(cursor)));
  }
}

function renderEpubPage() {
  const model = state.model;
  if (!model) return;
  const page = model.pages[state.currentPage - 1];
  refs.pdfPage.hidden = true;
  refs.epubPage.hidden = false;
  refs.epubPage.replaceChildren();
  refs.viewerLoading.hidden = true;
  state.cssViewport = null;
  state.renderedPage = state.currentPage;

  if (!page) return;
  const segmentsByLine = new Map();
  const hits = state.hitsByPage.get(state.currentPage) || [];
  for (const hit of hits) {
    const active = hit.id === state.activeHitId;
    for (const segment of hit.segments) {
      if (segment.lineId == null) continue;
      const line = model.lines[segment.lineId];
      if (!line || line.page !== state.currentPage) continue;
      if (!segmentsByLine.has(segment.lineId)) segmentsByLine.set(segment.lineId, []);
      segmentsByLine.get(segment.lineId).push({
        start: segment.start,
        end: segment.end,
        active,
      });
    }
  }

  const visibleLines = page.lines.filter((line) => line.text && line.text.trim());
  if (!visibleLines.length) {
    refs.epubPage.appendChild(
      el("div", "epub-empty", "这一节没有可显示的文字内容（可能只包含图片）。")
    );
    state.pendingScroll = false;
    applyRestoreScroll();
    return;
  }

  const frag = document.createDocumentFragment();
  for (const line of visibleLines) {
    let tag = "p";
    if (line.headingLevel) tag = `h${clamp(line.headingLevel, 1, 6)}`;
    else if (line.blockKind === "pre") tag = "pre";
    else if (line.blockKind === "quote") tag = "blockquote";

    const node = document.createElement(tag);
    let className = "epub-line";
    if (line.headingLevel) className += " epub-heading";
    if (line.blockKind) className += ` epub-${line.blockKind}`;
    if (line.id === state.focusLineId) className += " is-focus";
    node.className = className;
    node.dataset.lineId = String(line.id);

    const segments = mergeEpubSegments(
      segmentsByLine.get(line.id) || [],
      line.text.length
    );
    appendEpubMarkedText(node, line, segments);
    frag.appendChild(node);
  }
  refs.epubPage.appendChild(frag);

  if (state.pendingScroll) {
    const target =
      refs.epubPage.querySelector(".epub-hit.active") ||
      refs.epubPage.querySelector(".epub-line.is-focus");
    requestAnimationFrame(() => {
      if (target) scrollBoxIntoView(target);
      else refs.viewerScroll.scrollTop = 0;
    });
    state.pendingScroll = false;
  }
  applyRestoreScroll();
}

function drawHighlights() {
  refs.highlightLayer.replaceChildren();
  const model = state.model;
  const viewport = state.cssViewport;
  if (!model || !viewport) return;

  const hits = state.hitsByPage.get(state.currentPage) || [];
  for (const hit of hits) {
    const active = hit.id === state.activeHitId;
    for (const segment of hit.segments) {
      if (segment.lineId == null) continue;
      const line = model.lines[segment.lineId];
      if (!line || line.page !== state.currentPage) continue;
      addHighlightBoxes(line, segment.start, segment.end, active ? "hl-box active" : "hl-box");
    }
  }

  if (state.focusLineId != null) {
    const line = model.lines[state.focusLineId];
    if (line && line.page === state.currentPage) {
      addHighlightBoxes(line, 0, line.text.length, "hl-box focus");
    }
  }

  if (state.pendingScroll) {
    state.pendingScroll = false;
    requestAnimationFrame(() => {
      const target =
        refs.highlightLayer.querySelector(".hl-box.focus") ||
        refs.highlightLayer.querySelector(".hl-box.active");
      if (target) scrollBoxIntoView(target);
    });
  }
}

function addHighlightBoxes(line, start, end, className) {
  const viewport = state.cssViewport;
  if (!viewport || !line.parts) return;
  for (const part of line.parts) {
    const partStart = part.start;
    const partEnd = partStart + part.text.length;
    if (partEnd <= start || partStart >= end) continue;
    const localStart = Math.max(start, partStart) - partStart;
    const localEnd = Math.min(end, partEnd) - partStart;
    const len = part.text.length;
    if (!len || localEnd <= localStart) continue;
    const charWidth = part.width / len;
    const x1 = part.x + charWidth * localStart;
    const x2 = part.x + charWidth * localEnd;
    const yBottom = part.y - part.fontSize * 0.18;
    const yTop = part.y + part.fontSize * 0.8;
    const p1 = viewport.convertToViewportPoint(x1, yBottom);
    const p2 = viewport.convertToViewportPoint(x2, yTop);
    const left = Math.min(p1[0], p2[0]);
    const top = Math.min(p1[1], p2[1]);
    const width = Math.abs(p2[0] - p1[0]);
    const height = Math.abs(p2[1] - p1[1]);
    if (width < 0.3 || height < 0.3) continue;
    const box = document.createElement("div");
    box.className = className;
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;
    refs.highlightLayer.appendChild(box);
  }
}

function scrollBoxIntoView(box) {
  const container = refs.viewerScroll;
  const cRect = container.getBoundingClientRect();
  const bRect = box.getBoundingClientRect();
  const delta =
    bRect.top + bRect.height / 2 - (cRect.top + cRect.height / 2);
  container.scrollTo({
    top: Math.max(0, container.scrollTop + delta),
    behavior: "smooth",
  });
}

function renderViewer(force = false) {
  renderViewerChrome();
  if (!state.model) return;
  if (
    state.model.format === "pdf" &&
    !force &&
    state.renderedPage === state.currentPage &&
    state.cssViewport
  ) {
    drawHighlights();
    return;
  }
  renderViewerPage();
}

function syncContextToPage() {
  if (!state.model || state.model.scanned) return;
  const section = currentPageSection();
  if (!section) return;
  if (state.activeSectionId === section.id && state.knowledgeScopeId === section.id) return;
  state.activeSectionId = section.id;
  state.activeChapterId = section.chapterId;
  state.knowledgeScopeId = section.id;
  renderOutline();
  renderKnowledge();
}

function goToPage(pageNum) {
  if (!state.model) return;
  const target = clamp(pageNum, 1, state.model.pageCount);
  if (target === state.currentPage) return;
  state.currentPage = target;
  state.focusLineId = null;
  state.pendingScroll = false;
  state.restoreScrollRatio = null;
  const searching = Boolean(state.search?.total);
  if (!searching) syncContextToPage();
  refs.viewerScroll.scrollTop = 0;
  renderViewerChrome();
  renderViewer();
  schedulePositionSave();
}

function selectSection(sectionId) {
  if (!state.model) return;
  const section = state.model.sectionById.get(sectionId);
  if (!section) return;
  resetSearchState();
  state.activeSectionId = section.id;
  state.activeChapterId = section.chapterId;
  state.knowledgeScopeId = section.id;
  state.currentPage = section.page;
  state.focusLineId = section.startLineId;
  state.pendingScroll = true;
  state.restoreScrollRatio = null;
  expandAncestors(section);
  state.sideTab = "outline";
  refs.viewerScroll.scrollTop = 0;
  setSideTab("outline");
  renderOutline();
  renderResults();
  renderKnowledge();
  renderSearchChrome();
  renderViewerChrome();
  renderViewer();
  closeDrawersIfMobile();
  schedulePositionSave();
}

function jumpToPoint(pointIndex) {
  const point = state.knowledgePoints[pointIndex];
  const model = state.model;
  if (!point || !model) return;
  const line = model.lines[point.lineId];
  if (!line) return;
  state.currentPage = line.page;
  state.focusLineId = point.lineId;
  state.pendingScroll = true;
  state.restoreScrollRatio = null;
  if (point.sectionId && model.sectionById.has(point.sectionId)) {
    state.activeSectionId = point.sectionId;
    state.activeChapterId = model.sectionById.get(point.sectionId).chapterId;
  }
  refs.viewerScroll.scrollTop = 0;
  renderOutline();
  renderViewerChrome();
  renderViewer();
  closeDrawersIfMobile();
  schedulePositionSave();
}

/* ------------------------------- copy ------------------------------- */

function copyKnowledge() {
  const points = state.knowledgePoints;
  if (!points.length) {
    showToast("没有可复制的知识点");
    return;
  }
  const scope = state.currentScope;
  const lines = [];
  if (state.model) lines.push(`# ${state.model.title}`);
  if (scope) lines.push(`## ${chainForSection(scope).join(" › ")}`);
  if (state.query) lines.push(`关键词：${state.query}`);
  lines.push("");
  points.forEach((point, index) => {
    const meta = metaWithSource[point.type] || metaWithSource.point;
    lines.push(`${index + 1}. [${meta.label}] ${point.text}`);
    const chain = point.sectionId
      ? chainForSection(state.model.sectionById.get(point.sectionId))
      : [];
    const path = chain.length ? chain.join(" › ") : "";
    lines.push(`   —— 第 ${point.page} ${pageUnit()}${path ? ` · ${path}` : ""}`);
  });
  const text = lines.join("\n");

  const done = () => showToast(`已复制 ${points.length} 条知识点`);
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, done) {
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand("copy");
    done();
  } catch {
    showToast("复制失败，请手动选择要点复制", true);
  } finally {
    area.remove();
  }
}

/* ------------------------------- drawers ------------------------------- */

function closeDrawers() {
  refs.sidebar.classList.remove("is-open");
  refs.insightsPanel.classList.remove("is-open");
  refs.drawerBackdrop.hidden = true;
  state.drawerOpen = false;
}

function closeDrawersIfMobile() {
  if (window.matchMedia("(max-width: 1024px)").matches) closeDrawers();
}

function openSidebar() {
  closeDrawers();
  refs.sidebar.classList.add("is-open");
  refs.drawerBackdrop.hidden = false;
  state.drawerOpen = true;
}

function openInsights() {
  closeDrawers();
  refs.insightsPanel.classList.add("is-open");
  refs.drawerBackdrop.hidden = false;
  state.drawerOpen = true;
}

/* ------------------------------- events ------------------------------- */

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

function bindEvents() {
  refs.btnUpload.addEventListener("click", () => refs.fileInput.click());
  refs.fileInput.addEventListener("change", () => {
    const file = refs.fileInput.files?.[0];
    refs.fileInput.value = "";
    if (file) handleFile(file);
  });

  refs.btnSample.addEventListener("click", () => loadSample("pdf"));
  refs.btnSampleHero.addEventListener("click", () => loadSample("pdf"));
  if (refs.btnSampleEpubHero) {
    refs.btnSampleEpubHero.addEventListener("click", () => loadSample("epub"));
  }
  refs.dropzone.addEventListener("click", () => refs.fileInput.click());
  refs.dropzone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      refs.fileInput.click();
    }
  });

  const hasFiles = (event) =>
    Array.from(event.dataTransfer?.types || []).includes("Files");

  window.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (!refs.landing.hidden) refs.dropzone.classList.add("is-over");
  });
  window.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
  });
  window.addEventListener("dragleave", (event) => {
    if (event.relatedTarget === null) refs.dropzone.classList.remove("is-over");
  });
  window.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    refs.dropzone.classList.remove("is-over");
    const file = event.dataTransfer.files?.[0];
    if (file) handleFile(file);
  });

  refs.searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    runSearch(refs.searchInput.value);
  });
  refs.searchInput.addEventListener("input", () => {
    refs.searchClear.hidden = !refs.searchInput.value;
    if (!refs.searchInput.value.trim() && state.query) {
      clearSearch();
    }
  });
  refs.searchClear.addEventListener("click", () => {
    clearSearch({ focus: true });
  });

  refs.suggestions.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-suggestion]");
    if (!btn) return;
    refs.searchInput.value = btn.dataset.suggestion;
    runSearch(btn.dataset.suggestion);
  });
  refs.resultsPanel.addEventListener("click", (event) => {
    const suggestion = event.target.closest("button[data-suggestion]");
    if (suggestion) {
      refs.searchInput.value = suggestion.dataset.suggestion;
      runSearch(suggestion.dataset.suggestion);
      return;
    }
    const hitBtn = event.target.closest(".result-hit");
    if (hitBtn) activateHitById(Number(hitBtn.dataset.hitId));
  });

  refs.outlinePanel.addEventListener("click", (event) => {
    const label = event.target.closest(".toc-label");
    if (!label) return;
    const sectionId = label.closest(".toc-group")?.dataset.sectionId;
    if (sectionId) selectSection(sectionId);
  });

  refs.tabOutline.addEventListener("click", () => setSideTab("outline"));
  refs.tabResults.addEventListener("click", () => setSideTab("results"));

  refs.btnPrevPage.addEventListener("click", () => goToPage(state.currentPage - 1));
  refs.btnNextPage.addEventListener("click", () => goToPage(state.currentPage + 1));
  refs.btnPrevHit.addEventListener("click", () => stepHit(-1));
  refs.btnNextHit.addEventListener("click", () => stepHit(1));

  refs.btnZoomOut.addEventListener("click", () => {
    state.zoom = clamp(Math.round((state.zoom - 0.1) * 10) / 10, 0.6, 2.4);
    state.pendingScroll = Boolean(
      state.activeHitId || state.focusLineId
    );
    renderViewer(true);
    schedulePositionSave();
  });
  refs.btnZoomIn.addEventListener("click", () => {
    state.zoom = clamp(Math.round((state.zoom + 0.1) * 10) / 10, 0.6, 2.4);
    state.pendingScroll = Boolean(
      state.activeHitId || state.focusLineId
    );
    renderViewer(true);
    schedulePositionSave();
  });
  refs.btnFit.addEventListener("click", () => {
    state.zoom = 1;
    state.pendingScroll = Boolean(
      state.activeHitId || state.focusLineId
    );
    renderViewer(true);
    schedulePositionSave();
  });

  refs.knowledgeList.addEventListener("click", (event) => {
    const jump = event.target.closest(".k-jump");
    if (!jump) return;
    jumpToPoint(Number(jump.dataset.pointIndex));
  });
  refs.btnCopyPoints.addEventListener("click", copyKnowledge);

  refs.btnOpenSidebar.addEventListener("click", openSidebar);
  refs.btnOpenInsights.addEventListener("click", openInsights);
  refs.btnCloseSidebar.addEventListener("click", closeDrawers);
  refs.btnCloseInsights.addEventListener("click", closeDrawers);
  refs.drawerBackdrop.addEventListener("click", closeDrawers);

  refs.viewerScroll.addEventListener(
    "scroll",
    () => {
      if (state.bookId) schedulePositionSave();
    },
    { passive: true }
  );

  window.addEventListener("pagehide", () => {
    savePositionNow();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) savePositionNow();
  });

  if (refs.btnLibrary) {
    refs.btnLibrary.addEventListener("click", async () => {
      await savePositionNow();
      state.bookId = null;
      refs.workspace.hidden = true;
      refs.landing.hidden = false;
      refs.topbar.classList.remove("is-doc");
      refs.docChip.hidden = true;
      refs.btnLibrary.hidden = true;
      document.body.classList.remove("is-reading");
      document.title = "书镜 · 把关键词放回教材原文";
      window.scrollTo({ top: 0 });
      refreshLibrary();
    });
  }

  if (refs.libraryList) {
    refs.libraryList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-library-action]");
      if (!button) return;
      const id = button.dataset.bookId;
      const action = button.dataset.libraryAction;
      if (action === "open") openLibraryBook(id, false);
      else if (action === "restart") openLibraryBook(id, true);
      else if (action === "delete") {
        const title = button.dataset.bookTitle || "这本书";
        if (window.confirm(`从本地书库删除《${title}》？`)) {
          deleteBook(id)
            .catch(() => showToast("删除失败，请重试", true))
            .finally(() => refreshLibrary());
        }
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (refs.workspace.hidden) return;
    const typing = isTypingTarget(event.target);
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      refs.searchInput.focus();
      refs.searchInput.select();
      return;
    }
    if (event.key === "/" && !typing) {
      event.preventDefault();
      refs.searchInput.focus();
      return;
    }
    if (event.key === "Escape") {
      if (state.query) clearSearch();
      else if (state.drawerOpen) closeDrawers();
      if (typing) refs.searchInput.blur();
      return;
    }
    if (typing) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goToPage(state.currentPage - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goToPage(state.currentPage + 1);
    }
  });

  window.addEventListener(
    "resize",
    debounce(() => {
      if (!state.model || refs.workspace.hidden) return;
      if (window.innerWidth > 1024) closeDrawers();
      state.pendingScroll = Boolean(state.activeHitId || state.focusLineId);
      renderViewer(true);
    }, 180)
  );
}

/* ------------------------------- loading flow ------------------------------- */

function handleFile(file) {
  if (!file) return;
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const isEpub =
    file.type === "application/epub+zip" || /\.epub$/i.test(file.name);
  if (!isPdf && !isEpub) {
    showToast("请选择 PDF 或 EPUB 格式的教材文件", true);
    return;
  }
  showLoading(file.name);
  (async () => {
    try {
      setLoadingProgress(2, "正在读取文件…");
      const buffer = await file.arrayBuffer();
      const format = isEpub ? "epub" : "pdf";
      const bookId = bookIdForFile(file);
      let previous = null;
      let saved = false;
      try {
        previous = await getBook(bookId);
        await saveBookFile(bookId, buffer, {
          name: file.name,
          title: previous?.title || file.name,
          size: file.size,
          format,
          addedAt: previous?.addedAt || Date.now(),
          lastOpenedAt: Date.now(),
          pageCount: previous?.pageCount || 0,
          chars: previous?.chars || 0,
          position: previous?.position || null,
        });
        saved = true;
      } catch (error) {
        console.warn("[library] 保存失败", error);
      }
      const ok = await openBookBuffer(
        buffer,
        file.name,
        file.size,
        false,
        format,
        {
          bookId: saved ? bookId : null,
          restorePosition: previous?.position || null,
          savedToLibrary: saved,
        }
      );
      if (!ok && saved && !previous) {
        await deleteBook(bookId).catch(() => {});
      }
    } catch (error) {
      hideLoading();
      showToast(error?.message || "读取教材失败，请重试", true, 5200);
    }
  })();
}

async function loadSample(format = "pdf") {
  if (state.loading) return;
  const isEpub = format === "epub";
  const fileName = isEpub
    ? "游戏设计基础（示例教材）.epub"
    : "游戏设计基础（示例教材）.pdf";
  showLoading(fileName, "正在加载示例教材…");
  try {
    setLoadingProgress(6, isEpub ? "正在获取示例 EPUB…" : "正在获取示例 PDF…");
    const response = await fetch(
      isEpub ? "./samples/sample-textbook.epub" : "./samples/sample-textbook.pdf",
      { cache: "no-store" }
    );
    if (!response.ok) throw new Error("示例教材暂时不可用");
    const buffer = await response.arrayBuffer();
    await openBookBuffer(
      buffer,
      fileName,
      buffer.byteLength,
      true,
      isEpub ? "epub" : "pdf"
    );
  } catch (error) {
    hideLoading();
    showToast(error?.message || "示例教材加载失败", true, 5200);
  }
}

async function openBookBuffer(
  buffer,
  fileName,
  size,
  isSample = false,
  formatHint = null,
  options = {}
) {
  try {
    const isEpub = formatHint
      ? formatHint === "epub"
      : /\.epub$/i.test(fileName);
    setLoadingProgress(10, isEpub ? "正在读取 EPUB 结构…" : "正在读取 PDF 结构…");
    const result = isEpub
      ? await parseEpub(buffer, {
          fileName,
          onProgress: ({ page, total }) => {
            setLoadingProgress(10 + (page / total) * 82, `解析第 ${page} / ${total} 节`);
          },
        })
      : await parsePdf(buffer, {
          fileName,
          onProgress: ({ page, total }) => {
            setLoadingProgress(10 + (page / total) * 82, `解析第 ${page} / ${total} 页`);
          },
        });
    setLoadingProgress(96, "整理章节与重点…");

    state.pdf = result.pdf || null;
    state.model = result.model;
    resetDocumentState();
    defineInitialContext(state.model);
    state.bookId = options.bookId || null;
    const restored = Boolean(
      options.restorePosition && applyPosition(options.restorePosition)
    );

    refs.landing.hidden = true;
    refs.workspace.hidden = false;
    refs.topbar.classList.add("is-doc");
    document.body.classList.add("is-reading");
    if (refs.btnLibrary) refs.btnLibrary.hidden = false;
    closeDrawersIfMobile();

    renderDocumentMeta();
    renderOutline();
    renderResults();
    renderKnowledge();
    renderSearchChrome();
    renderViewerChrome();
    setSideTab("outline", { silent: true });
    refs.viewerScroll.scrollTop = 0;

    setLoadingProgress(100, "准备就绪");
    await new Promise((resolve) => setTimeout(resolve, 180));
    hideLoading();
    renderViewer();

    if (state.bookId) {
      patchBook(state.bookId, {
        title: state.model.title,
        pageCount: state.model.pageCount,
        stats: state.model.stats || null,
        format: state.model.format,
        size,
        lastOpenedAt: Date.now(),
      }).catch(() => {});
      if (!restored) schedulePositionSave();
    }
    if (restored) {
      showToast(
        `已回到上次阅读：第 ${state.currentPage} ${pageUnit()}`,
        false,
        3200
      );
    } else if (options.savedToLibrary) {
      showToast("已保存到本地书库，下次可直接继续阅读", false, 3200);
    }
    if (isSample) {
      showToast(
        isEpub
          ? "示例 EPUB 已载入，试试搜索「心流」"
          : "示例教材已载入，试试搜索「心流」"
      );
      if (window.matchMedia("(min-width: 1025px)").matches) refs.searchInput.focus();
    }
    return true;
  } catch (error) {
    hideLoading();
    showToast(error?.message || "解析教材失败，请确认文件完好", true, 5200);
    return false;
  }
}

function defineInitialContext(model) {
  const top = model.chapters || [];
  const preferred =
    top.find((c) =>
      /^(第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章篇部]|chapter\s+\d+|part\s+\d+)/i.test(c.title)
    ) ||
    top[0] ||
    model.sections?.[0] ||
    null;

  state.currentPage = preferred?.page || 1;
  state.activeSectionId = preferred?.id || null;
  state.knowledgeScopeId = preferred?.id || null;
  state.activeChapterId = preferred?.chapterId || preferred?.id || null;
  state.focusLineId = null;
  state.pendingScroll = false;
  state.zoom = 1;
}

/* ------------------------------- library ------------------------------- */

async function refreshLibrary() {
  if (!refs.librarySection || !refs.libraryList) return;
  const books = await listBooks();
  if (!books.length) {
    refs.librarySection.hidden = true;
    refs.libraryList.replaceChildren();
    return;
  }
  refs.librarySection.hidden = false;
  refs.libraryList.replaceChildren();
  for (const book of books) {
    const unit = book.format === "epub" ? "节" : "页";
    const card = el("article", "lib-card");
    const top = el("div", "lib-top");
    top.append(
      el("span", "lib-format", book.format === "epub" ? "EPUB" : "PDF"),
      el("span", "lib-time", formatRelativeTime(book.lastOpenedAt || book.addedAt))
    );
    const title = el("h3", "lib-title", book.title || book.name || "未命名教材");

    const position = book.position || null;
    const page = position
      ? clamp(Number(position.page) || 1, 1, book.pageCount || 1)
      : 1;
    const metaBits = [];
    if (book.pageCount) metaBits.push(`${book.pageCount} ${unit}`);
    if (book.size) metaBits.push(formatBytes(book.size));
    if (position?.page) metaBits.push(`上次读到第 ${page} ${unit}`);
    const meta = el("p", "lib-meta", metaBits.join(" · "));

    const progress = el("div", "lib-progress");
    const fill = el("i");
    const percent = book.pageCount
      ? clamp(Math.round((page / book.pageCount) * 100), 0, 100)
      : 0;
    fill.style.width = `${percent}%`;
    progress.append(fill);

    const actions = el("div", "lib-actions");
    const openButton = el(
      "button",
      "btn btn-primary lib-open",
      position?.page ? "继续阅读" : "打开阅读"
    );
    openButton.type = "button";
    openButton.dataset.libraryAction = "open";
    openButton.dataset.bookId = book.id;
    actions.append(openButton);
    if (position?.page) {
      const restartButton = el("button", "btn btn-ghost", "从头开始");
      restartButton.type = "button";
      restartButton.dataset.libraryAction = "restart";
      restartButton.dataset.bookId = book.id;
      actions.append(restartButton);
    }
    const deleteButton = el("button", "icon-btn lib-delete", "×");
    deleteButton.type = "button";
    deleteButton.title = "从本地书库删除";
    deleteButton.setAttribute(
      "aria-label",
      `从本地书库删除《${book.title || book.name || "教材"}》`
    );
    deleteButton.dataset.libraryAction = "delete";
    deleteButton.dataset.bookId = book.id;
    deleteButton.dataset.bookTitle = book.title || book.name || "";
    actions.append(deleteButton);

    card.append(top, title, meta, progress, actions);
    refs.libraryList.append(card);
  }
}

async function openLibraryBook(id, restart = false) {
  if (state.loading) return;
  const book = await getBook(id);
  if (!book) {
    showToast("没有找到这本书", true);
    return;
  }
  const buffer = await getBookBuffer(id);
  if (!buffer) {
    showToast("本地书库里的教材文件丢失了，请重新上传", true, 4200);
    refreshLibrary();
    return;
  }
  showLoading(book.name, "正在打开本地书库…");
  try {
    setLoadingProgress(4, "正在读取本地书库…");
    await openBookBuffer(
      buffer,
      book.name,
      book.size || buffer.byteLength,
      false,
      book.format,
      {
        bookId: id,
        restorePosition: restart ? null : book.position || null,
      }
    );
  } catch (error) {
    hideLoading();
    showToast(error?.message || "打开教材失败", true, 5200);
  }
}

/* ------------------------------- init ------------------------------- */

async function init() {
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      "./vendor/pdfjs/pdf.worker.min.js",
      window.location.href
    ).href;
  }
  bindEvents();
  renderSuggestions();
  renderResults();
  renderKnowledge();
  showLoading("", "正在准备…");
  hideLoading();

  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
  refreshLibrary();

  // 允许通过 ?sample=1 / ?sample=epub 直接载入示例教材，方便分享演示链接
  const params = new URLSearchParams(window.location.search);
  const sample = params.get("sample");
  if (sample === "epub") loadSample("epub");
  else if (sample === "1") loadSample("pdf");
}

init();
