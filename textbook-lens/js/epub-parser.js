import {
  cleanSpaces,
  repairDoubledTitle,
  buildPageTextIndex,
  buildSectionsFromHeadings,
  buildSuggestions,
} from "./pdf-parser.js";

const HEADING_TAGS = {
  h1: 1,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6,
};

const CANDIDATE_TAGS = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "li",
  "blockquote",
  "pre",
  "figcaption",
  "td",
  "th",
  "dt",
  "dd",
  "div",
]);

const SKIP_TAGS = new Set(["script", "style", "noscript", "template", "nav"]);

const SKIP_TOC_TITLES =
  /^(封面|封底|扉页|版权|目录|contents|table\s+of\s+contents|cover|title\s+page|copyright|版权页|书名页)$/i;

function localName(node) {
  return (node?.localName || node?.nodeName || "").toLowerCase();
}

function getAttrLocal(element, name) {
  if (!element?.attributes) return null;
  for (const attr of element.attributes) {
    if ((attr.localName || attr.name || "").toLowerCase() === name) return attr.value;
  }
  return null;
}

function findFirst(root, names) {
  const set = Array.isArray(names) ? names.map((n) => n.toLowerCase()) : [names.toLowerCase()];
  for (const el of root.getElementsByTagName("*")) {
    if (set.includes(localName(el))) return el;
  }
  return null;
}

function findChildren(root, name) {
  const target = name.toLowerCase();
  return [...root.children].filter((el) => localName(el) === target);
}

function normalizeZipPath(value) {
  const raw = String(value || "").replace(/\\/g, "/");
  const parts = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join("/");
}

function buildZipIndex(zip) {
  const index = new Map();
  for (const [name, file] of Object.entries(zip.files || {})) {
    if (!file || file.dir) continue;
    const normalized = normalizeZipPath(name);
    index.set(normalized, file);
    index.set(normalized.toLowerCase(), file);
    try {
      const decoded = normalizeZipPath(decodeURIComponent(normalized));
      index.set(decoded, file);
      index.set(decoded.toLowerCase(), file);
    } catch {
      /* ignore malformed escapes */
    }
  }
  return index;
}

function getZipEntry(index, path) {
  const normalized = normalizeZipPath(path);
  const variants = [normalized, normalized.toLowerCase()];
  try {
    const decoded = normalizeZipPath(decodeURIComponent(normalized));
    variants.push(decoded, decoded.toLowerCase());
  } catch {
    /* ignore malformed escapes */
  }
  for (const variant of variants) {
    const found = index.get(variant);
    if (found) return found;
  }
  return null;
}

function resolveHref(baseFilePath, href) {
  if (!href) return { path: baseFilePath, anchor: null, external: false };
  let value = String(href).trim();
  let anchor = null;
  const hashIndex = value.indexOf("#");
  if (hashIndex >= 0) {
    const rawAnchor = value.slice(hashIndex + 1);
    try {
      anchor = decodeURIComponent(rawAnchor);
    } catch {
      anchor = rawAnchor;
    }
    value = value.slice(0, hashIndex);
  }
  const queryIndex = value.indexOf("?");
  if (queryIndex >= 0) value = value.slice(0, queryIndex);
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) {
    return { path: null, anchor, external: true };
  }
  if (!value) return { path: baseFilePath, anchor, external: false };
  let combined;
  if (value.startsWith("/")) combined = value.slice(1);
  else {
    const dir = baseFilePath.split("/").slice(0, -1).join("/");
    combined = dir ? `${dir}/${value}` : value;
  }
  return { path: normalizeZipPath(combined), anchor, external: false };
}

function parseMarkup(text) {
  const parser = new DOMParser();
  let doc = parser.parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) {
    doc = parser.parseFromString(text, "text/html");
  }
  return doc;
}

function extractText(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const tag = localName(node);
  if (tag === "script" || tag === "style" || tag === "rt" || tag === "rp") return "";
  if (tag === "br") return " ";
  let out = "";
  for (const child of node.childNodes) out += extractText(child);
  return out;
}

function hasSkippedAncestor(element, body) {
  let cur = element;
  while (cur && cur !== body) {
    if (SKIP_TAGS.has(localName(cur))) return true;
    cur = cur.parentElement;
  }
  return false;
}

function hasCandidateAncestor(element, candidateSet, body) {
  let cur = element.parentElement;
  while (cur && cur !== body) {
    if (candidateSet.has(cur)) return true;
    cur = cur.parentElement;
  }
  return false;
}

function makeNorm(text) {
  const normChars = [];
  const normMap = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (/\s/.test(ch)) continue;
    const lower = ch.toLowerCase();
    for (let k = 0; k < lower.length; k += 1) {
      normChars.push(lower[k]);
      normMap.push(i);
    }
  }
  return { normText: normChars.join(""), normMap };
}

function makeLine({ text, page, kind, headingLevel = null }) {
  const normalized = makeNorm(text);
  return {
    id: -1,
    page,
    index: 0,
    text,
    normText: normalized.normText,
    normMap: normalized.normMap,
    parts: [],
    x: 0,
    y: 0,
    fontSize: 15,
    height: 0,
    furniture: false,
    isToc: false,
    isHeading: false,
    sectionId: null,
    chapterId: null,
    blockKind: kind,
    headingLevel,
  };
}

function extractPageBlocks(doc) {
  const body = findFirst(doc, "body") || doc.documentElement;
  if (!body) return { blocks: [], title: "" };
  const all = [...body.getElementsByTagName("*")];
  const candidates = all.filter(
    (el) => CANDIDATE_TAGS.has(localName(el)) && !hasSkippedAncestor(el, body)
  );
  const candidateSet = new Set(candidates);
  const leafBlocks = candidates.filter((el) => !hasCandidateAncestor(el, candidateSet, body));
  const blocks = [];
  let firstHeading = "";

  for (const element of leafBlocks) {
    const tag = localName(element);
    const rawText = cleanSpaces(extractText(element));
    if (!rawText) continue;
    const isHeading = tag in HEADING_TAGS;
    let text = cleanSpaces(rawText);
    let headingLevel = null;
    if (isHeading) {
      text = repairDoubledTitle(text);
      headingLevel = HEADING_TAGS[tag];
      if (!firstHeading) firstHeading = text;
    }
    let kind = "p";
    if (isHeading) kind = "heading";
    else if (tag === "li") kind = "li";
    else if (tag === "pre") kind = "pre";
    else if (tag === "blockquote") kind = "quote";
    else if (tag === "figcaption") kind = "caption";
    else if (tag === "td" || tag === "th") kind = "cell";
    blocks.push({ element, text, kind, headingLevel });
  }

  // 极少数 EPUB 把正文直接放在 body / div 里而没有段落元素；
  // 如果完全没有抽到块，就连同正文兜底。
  if (!blocks.length) {
    const text = cleanSpaces(extractText(body));
    if (text) {
      blocks.push({
        element: body,
        text,
        kind: "p",
        headingLevel: null,
      });
    }
  }

  return { blocks, title: firstHeading };
}

function buildPageFromBlocks(blocks, pageNumber) {
  const lines = [];
  const idToLine = new Map();
  const headingLines = [];
  let firstHeadingLineId = null;

  blocks.forEach((block, index) => {
    const line = makeLine({
      text: block.text,
      page: pageNumber,
      kind: block.kind,
      headingLevel: block.headingLevel,
    });
    line.index = index;
    line.id = -1; // assigned globally later
    line.element = block.element;
    lines.push(line);
    if (block.kind === "heading") {
      headingLines.push({
        line,
        title: block.text,
        level: block.headingLevel,
      });
      if (firstHeadingLineId === null) firstHeadingLineId = line;
    }
  });

  return { lines, idToLine, headingLines, firstHeadingLineId, title: blocks[0]?.text || "" };
}

async function readTocFromNav(index, navPath) {
  const file = getZipEntry(index, navPath);
  if (!file) return [];
  const doc = parseMarkup(await file.async("string"));
  const navs = [...doc.getElementsByTagName("*")].filter((el) => localName(el) === "nav");
  let nav = navs.find((el) => /toc/i.test(getAttrLocal(el, "type") || ""));
  if (!nav) nav = navs.find((el) => (getAttrLocal(el, "role") || "") === "doc-toc");
  if (!nav) nav = navs.find((el) => el.getElementsByTagName("ol").length);
  if (!nav) return [];

  const entries = [];
  const walkList = (list, depth) => {
    for (const item of findChildren(list, "li")) {
      const label =
        [...item.children].find((el) => ["a", "span"].includes(localName(el))) || null;
      if (label) {
        const title = repairDoubledTitle(label.textContent || "");
        const href = getAttrLocal(label, "href") || getAttrLocal(label, "src");
        if (title) entries.push({ title, href, depth });
      }
      const nested = [...item.children].find((el) => ["ol", "ul"].includes(localName(el)));
      if (nested) walkList(nested, depth + 1);
    }
  };

  const rootList =
    [...nav.children].find((el) => ["ol", "ul"].includes(localName(el))) ||
    [...nav.getElementsByTagName("*")].find((el) => ["ol", "ul"].includes(localName(el))) ||
    nav;
  walkList(rootList, 0);
  return entries;
}

async function readTocFromNcx(index, ncxPath) {
  const file = getZipEntry(index, ncxPath);
  if (!file) return [];
  const doc = parseMarkup(await file.async("string"));
  const navMap = findFirst(doc, "navMap");
  if (!navMap) return [];
  const entries = [];

  const walkPoints = (parent, depth) => {
    for (const point of findChildren(parent, "navPoint")) {
      const labelEl = findChildren(point, "navLabel")[0];
      let title = "";
      if (labelEl) {
        const textEl = [...labelEl.getElementsByTagName("*")].find((el) => localName(el) === "text");
        title = repairDoubledTitle((textEl || labelEl).textContent || "");
      }
      const contentEl = findChildren(point, "content")[0];
      const href = contentEl ? getAttrLocal(contentEl, "src") : null;
      if (title) entries.push({ title, href, depth });
      walkPoints(point, depth + 1);
    }
  };
  walkPoints(navMap, 0);
  return entries;
}

function normalizeHeadingLevels(headings) {
  const valid = headings.filter((h) => h.line && h.line.normText);
  if (!valid.length) return valid;
  const minLevel = Math.min(...valid.map((h) => h.line.headingLevel || 1));
  return valid.map((h) => ({
    ...h,
    level: Math.max(0, (h.line.headingLevel || 1) - minLevel),
  }));
}

/**
 * 解析 EPUB：ZIP -> container.xml -> OPF -> spine -> 章节文本。
 */
export async function parseEpub(arrayBuffer, options = {}) {
  const { onProgress, fileName = "未命名教材.epub" } = options;
  const JSZip = window.JSZip;
  if (!JSZip) throw new Error("EPUB 解析组件未加载");

  let zip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error("无法解析这个 EPUB 文件，文件可能已损坏。");
  }
  const zipIndex = buildZipIndex(zip);

  const containerFile = getZipEntry(zipIndex, "META-INF/container.xml");
  if (!containerFile) throw new Error("这个 EPUB 缺少 META-INF/container.xml。");
  const containerDoc = parseMarkup(await containerFile.async("string"));
  const rootfile = findFirst(containerDoc, "rootfile");
  const opfPath = rootfile ? getAttrLocal(rootfile, "full-path") : null;
  if (!opfPath) throw new Error("这个 EPUB 没有声明 content.opf。");
  const opfFile = getZipEntry(zipIndex, opfPath);
  if (!opfFile) throw new Error("无法在 EPUB 内找到 content.opf。");
  const opfDoc = parseMarkup(await opfFile.async("string"));

  const metadata = findFirst(opfDoc, "metadata");
  const metaTitle = metadata
    ? cleanSpaces((findFirst(metadata, "title") || {}).textContent || "")
    : "";
  const metaAuthor = metadata
    ? cleanSpaces((findFirst(metadata, "creator") || {}).textContent || "")
    : "";
  const language = metadata
    ? cleanSpaces((findFirst(metadata, "language") || {}).textContent || "")
    : "";

  const manifestEl = findFirst(opfDoc, "manifest");
  const manifest = new Map();
  const items = manifestEl
    ? [...manifestEl.getElementsByTagName("*")].filter((el) => localName(el) === "item")
    : [];
  for (const item of items) {
    const id = getAttrLocal(item, "id");
    const href = getAttrLocal(item, "href");
    if (!id || !href) continue;
    const resolved = resolveHref(opfPath, href);
    manifest.set(id, {
      id,
      href: resolved.path,
      mediaType: getAttrLocal(item, "media-type") || "",
      properties: getAttrLocal(item, "properties") || "",
      path: resolved.path,
    });
  }

  const spineEl = findFirst(opfDoc, "spine");
  const itemRefs = spineEl
    ? [...spineEl.children].filter((el) => localName(el) === "itemref")
    : [];
  let spineIds = itemRefs
    .filter((ref) => (getAttrLocal(ref, "linear") || "yes") !== "no")
    .map((ref) => getAttrLocal(ref, "idref"))
    .filter(Boolean);
  if (!spineIds.length) {
    spineIds = itemRefs.map((ref) => getAttrLocal(ref, "idref")).filter(Boolean);
  }

  const spine = [];
  for (const id of spineIds) {
    const item = manifest.get(id);
    if (!item || !item.path) continue;
    if (!/^(application\/xhtml\+xml|text\/html)$/i.test(item.mediaType) && !/\.(xhtml|html?)$/i.test(item.path)) {
      continue;
    }
    spine.push(item);
  }
  if (!spine.length) throw new Error("这个 EPUB 里没有可读取的正文页面。");

  const navItem = [...manifest.values()].find((item) => /\bnav\b/.test(item.properties));
  const tocAttr = spineEl ? getAttrLocal(spineEl, "toc") : null;
  const ncxItem =
    [...manifest.values()].find(
      (item) => item.id === tocAttr || /application\/x-dtbncx\+xml/i.test(item.mediaType)
    ) || null;

  let toc = null;
  if (navItem) {
    try {
      const entries = await readTocFromNav(zipIndex, navItem.path);
      if (entries.length) toc = { entries, basePath: navItem.path, path: navItem.path };
    } catch {
      /* 继续尝试 NCX */
    }
  }
  if (ncxItem) {
    try {
      const entries = await readTocFromNcx(zipIndex, ncxItem.path);
      if (entries.length && (!toc || entries.length > toc.entries.length)) {
        toc = { entries, basePath: ncxItem.path, path: ncxItem.path };
      }
    } catch {
      /* 使用已有结果 */
    }
  }

  const pages = [];
  let allLines = [];
  const spineIndexByPath = new Map();

  for (let i = 0; i < spine.length; i += 1) {
    const item = spine[i];
    const file = getZipEntry(zipIndex, item.path);
    if (!file) continue;
    let doc;
    try {
      doc = parseMarkup(await file.async("string"));
    } catch {
      continue;
    }
    const { blocks } = extractPageBlocks(doc);
    const pageNumber = pages.length + 1;
    const pageData = buildPageFromBlocks(blocks, pageNumber);
    pageData.lines.forEach((line) => {
      line.id = allLines.length;
      allLines.push(line);
    });
    pageData.lines.forEach((line) => {
      if (line.index === 0) pageData.firstLineId = line.id;
    });
    const page = {
      num: pageNumber,
      width: 0,
      height: 0,
      rotation: 0,
      lines: pageData.lines,
      headingLines: pageData.headingLines,
      firstHeadingLineId: pageData.firstHeadingLineId,
      firstLineId: pageData.firstLineId || pageData.lines[0]?.id || null,
      idToLine: new Map(),
      isToc: navItem ? item.path === navItem.path : false,
      searchLines: [],
      searchText: "",
      title: pageData.lines.find((l) => l.headingLevel)?.text || "",
    };
    if (page.isToc) for (const line of page.lines) line.isToc = true;

    // 把每个 id 元素映射到它内部（或它本身）的第一个文本块
    for (const line of page.lines) {
      if (line.id == null) continue;
      let cur = line.element || null;
      while (cur && cur !== doc.documentElement) {
        const id = cur.id || getAttrLocal(cur, "id");
        if (id && !page.idToLine.has(id)) page.idToLine.set(id, line.id);
        cur = cur.parentElement;
      }
      delete line.element;
    }

    pages.push(page);
    const pathVariants = new Set([item.path, item.path.toLowerCase()]);
    try {
      const decoded = normalizeZipPath(decodeURIComponent(item.path));
      pathVariants.add(decoded);
      pathVariants.add(decoded.toLowerCase());
    } catch {
      /* ignore malformed escapes */
    }
    for (const variant of pathVariants) spineIndexByPath.set(variant, page.num);
    if (typeof onProgress === "function") {
      onProgress({ page: i + 1, total: spine.length });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (!pages.length || !allLines.length) {
    throw new Error("这本 EPUB 没有读取到正文文字。");
  }

  const findPageByPath = (path) => {
    if (!path) return null;
    const variants = [path, path.toLowerCase()];
    try {
      const decoded = normalizeZipPath(decodeURIComponent(path));
      variants.push(decoded, decoded.toLowerCase());
    } catch {
      /* ignore malformed escapes */
    }
    for (const variant of variants) {
      const pageNum = spineIndexByPath.get(variant);
      if (pageNum) return pageNum;
    }
    return null;
  };

  let usedToc = false;
  let headingList = [];

  if (toc && toc.entries.length) {
    const usable = [];
    for (const entry of toc.entries) {
      if (!entry.title || SKIP_TOC_TITLES.test(entry.title)) continue;
      const resolved = resolveHref(toc.basePath, entry.href);
      if (!resolved.path || resolved.external) continue;
      const pageNum = findPageByPath(resolved.path);
      if (!pageNum) continue;
      const page = pages[pageNum - 1];
      let lineId = resolved.anchor ? page.idToLine.get(resolved.anchor) : null;
      if (lineId == null) {
        const titleNorm = entry.title.replace(/\s+/g, "").toLowerCase();
        const heading = page.headingLines.find((h) => {
          const n = h.title.replace(/\s+/g, "").toLowerCase();
          return n === titleNorm || n.includes(titleNorm) || titleNorm.includes(n);
        });
        lineId = heading?.line.id ?? null;
      }
      if (lineId == null) lineId = page.firstHeadingLineId?.id ?? page.firstLineId ?? null;
      if (lineId == null) continue;
      usable.push({ line: allLines[lineId], level: entry.depth, title: entry.title });
    }
    if (usable.length >= 2) {
      headingList = usable;
      usedToc = true;
    }
  }

  if (!headingList.length) {
    const headingBlocks = [];
    for (const page of pages) {
      for (const line of page.lines) {
        if (line.headingLevel) {
          headingBlocks.push({
            line,
            title: line.text,
            level: line.headingLevel,
          });
        }
      }
    }
    headingList = normalizeHeadingLevels(headingBlocks);
  }

  if (!headingList.length) {
    for (const page of pages) {
      const line = page.lines.find((l) => l.isToc || l.normText) || page.lines[0];
      if (!line) continue;
      headingList.push({
        line,
        title: `第 ${page.num} 节`,
        level: 0,
      });
    }
  }

  let built = buildSectionsFromHeadings(headingList, allLines, pages);
  let sections = built.sections;
  if (!sections.length) {
    const fallbackPage = pages.find((p) => p.lines.length);
    if (fallbackPage) {
      built = buildSectionsFromHeadings(
        [{ line: fallbackPage.lines[0], title: metaTitle || "正文", level: 0 }],
        allLines,
        pages
      );
      sections = built.sections;
    }
  }
  for (const section of sections) {
    if (!section.endLineId || section.endLineId > allLines.length) {
      section.endLineId = allLines.length;
    }
  }

  // 标题标签都按标题处理（不仅 TOC 中列出的那些）
  for (const line of allLines) {
    if (line.headingLevel) line.isHeading = true;
  }

  for (const page of pages) buildPageTextIndex(page);

  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const chapters = sections.filter((s) => !s.parentId);
  const totalChars = allLines.reduce((sum, line) => sum + line.normText.length, 0);
  const firstHeadingTitle = allLines.find((l) => l.headingLevel)?.text || "";

  const model = {
    format: "epub",
    title: metaTitle || firstHeadingTitle || fileName.replace(/\.epub$/i, ""),
    fileName,
    author: metaAuthor,
    subject: "",
    language,
    pageCount: pages.length,
    pages,
    lines: allLines,
    sections,
    chapters,
    sectionById,
    bodyFont: 15,
    scanned: false,
    hasOutline: usedToc,
    suggestions: buildSuggestions(sections),
    stats: {
      chars: totalChars,
      chapters: chapters.length,
      sections: sections.length,
      pages: pages.length,
    },
  };

  return { model };
}
