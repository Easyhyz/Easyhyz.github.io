/**
 * PDF 解析：提取带坐标的文本行，并构建章节结构。
 * 依赖全局 pdfjsLib（由 index.html 中的 UMD 脚本提供）。
 */

const CJK_RE = /[\u3000-\u9fff\uf900-\ufaff]/;

function isCjk(ch) {
  return !!ch && CJK_RE.test(ch);
}

function cleanSpaces(text) {
  return text.replace(/\s+/g, " ").trim();
}

function buildPageTextIndex(page) {
  const searchLines = [];
  let text = "";
  for (const line of page.lines) {
    if (line.furniture || line.isToc || !line.normText || !line.sectionId) continue;
    const start = text.length;
    text += line.normText;
    searchLines.push({ line, start, end: text.length });
  }
  page.searchLines = searchLines;
  page.searchText = text;
}

/**
 * 把 PDF 的一页文本项拼成视觉行。
 */
function buildLinesFromPage(textContent, pageNumber) {
  const raw = [];
  for (const item of textContent.items || []) {
    if (!item || typeof item.str !== "string" || !item.str.trim()) continue;
    const t = item.transform || [1, 0, 0, 1, 0, 0];
    const fontSize = Math.hypot(t[2], t[3]) || item.height || 10;
    raw.push({
      str: item.str.replace(/\r?\n/g, " "),
      x: t[4],
      y: t[5],
      width: item.width || 0,
      height: item.height || fontSize,
      fontSize,
    });
  }

  raw.sort((a, b) => b.y - a.y || a.x - b.x);

  const groups = [];
  for (const item of raw) {
    const last = groups[groups.length - 1];
    const tolerance = last
      ? Math.max(2, 0.38 * Math.max(last.fontSize, item.fontSize))
      : 0;
    if (last && Math.abs(item.y - last.y) <= tolerance) {
      last.items.push(item);
      last.fontSize = Math.max(last.fontSize, item.fontSize);
    } else {
      groups.push({ y: item.y, items: [item], fontSize: item.fontSize });
    }
  }
  groups.sort((a, b) => b.y - a.y);

  const lines = [];
  for (const group of groups) {
    const items = group.items.sort((a, b) => a.x - b.x);
    let text = "";
    const parts = [];
    let prev = null;

    for (const item of items) {
      const str = item.str;
      if (!str) continue;
      if (prev) {
        const gap = item.x - (prev.x + prev.width);
        const prevChar = text.slice(-1);
        const nextChar = str[0];
        const threshold = Math.max(1.2, 0.2 * Math.max(prev.fontSize, item.fontSize));
        const shouldSpace =
          gap > threshold &&
          prevChar &&
          nextChar &&
          !/\s/.test(prevChar) &&
          !/\s/.test(nextChar) &&
          !(isCjk(prevChar) && isCjk(nextChar));
        if (shouldSpace) text += " ";
      }
      const start = text.length;
      text += str;
      parts.push({
        text: str,
        start,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        fontSize: item.fontSize,
      });
      prev = item;
    }

    if (!text.trim()) continue;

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

    lines.push({
      id: -1,
      page: pageNumber,
      index: lines.length,
      text,
      normText: normChars.join(""),
      normMap,
      parts,
      x: Math.min(...items.map((it) => it.x)),
      y: group.y,
      fontSize: group.fontSize,
      height: Math.max(...items.map((it) => it.height || it.fontSize)),
      furniture: false,
      isToc: false,
      isHeading: false,
      sectionId: null,
      chapterId: null,
    });
  }

  return lines;
}

function edgeTextInfo(text) {
  let value = cleanSpaces(text);
  const numbers = [];
  let match = value.match(/^(\d{1,4})\s+/);
  if (match) {
    numbers.push(match[1]);
    value = value.slice(match[0].length).trim();
  }
  match = value.match(/\s+(\d{1,4})[\s·•\-—–]*$/);
  if (match) {
    numbers.push(match[1]);
    value = value.slice(0, match.index).trim();
  }
  return { base: value.replace(/\s+/g, "").toLowerCase(), numbers };
}

function hasConsecutivePages(pageSet) {
  const pages = [...pageSet].sort((a, b) => a - b);
  for (let i = 1; i < pages.length; i += 1) {
    if (pages[i] - pages[i - 1] === 1) return true;
  }
  return false;
}

function detectFurniture(pages, bodyFont) {
  const pageCount = pages.length;
  const edgeGroups = new Map();

  for (const page of pages) {
    for (const line of page.lines) {
      const nearEdge = line.y > page.height * 0.87 || line.y < page.height * 0.13;
      if (!nearEdge) continue;
      const trimmed = line.text.trim();
      if (!trimmed || trimmed.length > 120) continue;
      const fontBucket = Math.round(line.fontSize);
      const { base, numbers } = edgeTextInfo(trimmed);
      const key = `${base}@${fontBucket}`;
      const info = edgeGroups.get(key) || {
        pages: new Set(),
        numbers: new Set(),
      };
      info.pages.add(page.num);
      for (const number of numbers) info.numbers.add(number);
      edgeGroups.set(key, info);
    }
  }

  // 页眉常把“章节标题 + 页码”放在页边，而且奇偶页会交换页码的左右位置。
  // 同一段文字在不同页面带着不同页码出现，就是 running header。
  const headerKeys = new Set();
  for (const [key, info] of edgeGroups) {
    if (info.pages.size < 2) continue;
    const fontSize = Number(key.split("@").pop());
    const small = Number.isFinite(fontSize) && fontSize <= bodyFont * 1.16;
    const bookWide = info.pages.size >= Math.max(3, Math.ceil(pageCount * 0.15));
    const numbered = info.numbers.size >= 2;
    if (numbered || (small && (bookWide || hasConsecutivePages(info.pages)))) {
      headerKeys.add(key);
    }
  }

  for (const page of pages) {
    for (const line of page.lines) {
      const nearEdge = line.y > page.height * 0.87 || line.y < page.height * 0.13;
      if (!nearEdge) continue;
      const trimmed = line.text.trim();
      if (!trimmed) {
        line.furniture = true;
        continue;
      }
      const pageNumber = /^[\s—–\-·•]*\d{1,4}[\s—–\-·•]*$/.test(trimmed);
      const pageLabel = /^第\s*\d{1,4}\s*页$/.test(trimmed);
      const fontBucket = Math.round(line.fontSize);
      const { base, numbers } = edgeTextInfo(trimmed);
      const pageHeader = headerKeys.has(`${base}@${fontBucket}`);
      // 顶部只有“小节标题 + 页码”而该小节只占一页时，重复次数不足以统计；
      // 但“标题 + 页码”同时出现在页眉位置、且字号较小，本身就是 running header 的强特征。
      const topNumberedHeader =
        line.y > page.height * 0.87 &&
        numbers.length > 0 &&
        Boolean(base) &&
        line.fontSize <= bodyFont * 1.16;
      if (pageNumber || pageLabel || pageHeader || topNumberedHeader) {
        line.furniture = true;
      }
    }
  }
}

function detectTocPages(pages) {
  for (const page of pages) {
    const visible = page.lines.filter((l) => !l.furniture);
    const head = visible.slice(0, 8);
    const hasTitle = head.some((l) =>
      /^(目\s*录|contents|table\s+of\s+contents)$/i.test(cleanSpaces(l.text))
    );
    const leaderLines = visible.filter((l) =>
      /(?:\.{2,}|…{2,}|·{2,})\s*\d{1,4}\s*$/.test(l.text) ||
      /^\S.{0,80}?\s{2,}\d{1,4}$/.test(l.text)
    ).length;
    page.isToc = hasTitle || leaderLines >= 4;
    if (page.isToc) {
      for (const line of page.lines) line.isToc = true;
    }
  }
}

function normalizeTitle(text) {
  return cleanSpaces(text).replace(/\s+/g, "").toLowerCase();
}

function findTitleLine(page, title) {
  if (!page) return null;
  const target = normalizeTitle(title);
  const candidates = page.lines.filter((l) => !l.furniture && !l.isToc && l.normText);
  if (!target) return null;
  let best = null;
  let bestScore = 0;
  for (const line of candidates) {
    const repairedNorm = normalizeTitle(repairDoubledTitle(line.text));
    const variants = [line.normText, repairedNorm].filter(Boolean);
    let score = 0;
    for (const n of variants) {
      if (n === target) {
        score = Math.max(score, 100);
      } else if (n.includes(target) || target.includes(n)) {
        const shorter = Math.min(n.length, target.length);
        const longer = Math.max(n.length, target.length);
        score = Math.max(score, (shorter / longer) * 60);
      }
    }
    if (score > bestScore) {
      best = line;
      bestScore = score;
    }
  }
  return bestScore >= 28 ? best : null;
}

async function resolveOutline(pdf) {
  let outline = null;
  try {
    outline = await pdf.getOutline();
  } catch {
    outline = null;
  }
  if (!outline || !outline.length) return [];

  const entries = [];
  async function walk(items, depth) {
    for (const item of items) {
      if (!item) continue;
      let pageNum = null;
      try {
        let dest = item.dest;
        if (typeof dest === "string") dest = await pdf.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) {
          const pageIndex = await pdf.getPageIndex(dest[0]);
          pageNum = pageIndex + 1;
        }
      } catch {
        pageNum = null;
      }
      const title = repairDoubledTitle(item.title || "");
      entries.push({ title, depth, page: pageNum });
      if (item.items && item.items.length) await walk(item.items, depth + 1);
    }
  }
  await walk(outline, 0);
  return entries;
}

function normalizeHeadingTitle(text) {
  let t = cleanSpaces(text);
  t = t.replace(
    /^(第)\s*([0-9一二三四五六七八九十百千零〇两]+)\s*([章篇部节])\s*/,
    (_, a, b, c) => `${a}${b}${c} `
  );
  return t.replace(/\s+/g, " ").trim();
}

function collapseStutterTokens(tokens) {
  const out = [];
  const kept = [];
  let i = 0;
  while (i < tokens.length) {
    let chunk = 0;
    const maxChunk = Math.floor((tokens.length - i) / 2);
    for (let size = maxChunk; size >= 1; size -= 1) {
      let same = true;
      for (let offset = 0; offset < size; offset += 1) {
        if (tokens[i + offset] !== tokens[i + size + offset]) {
          same = false;
          break;
        }
      }
      if (same) {
        chunk = size;
        break;
      }
    }
    if (chunk) {
      for (let offset = 0; offset < chunk; offset += 1) {
        out.push(tokens[i + offset]);
        kept.push(i + offset);
      }
      i += chunk * 2;
    } else {
      out.push(tokens[i]);
      kept.push(i);
      i += 1;
    }
  }
  return { out, kept };
}

function collapseStutter(compact) {
  return collapseStutterTokens(compact.split("")).out.join("");
}

function isStructuralTitle(text) {
  return /^(第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章篇部节]|\d+(?:\.\d+)+|前言|序言|目录|致谢|附录|参考文献|索引|后记|结语|小结|总结|练习|习题|思考题|术语表|内容简介|译者序|版权页|chapter\b|part\b|unit\b|section\b|appendix\b|preface\b|contents\b)/i.test(
    text
  );
}

/**
 * 有些 PDF 用两层错位的文字绘制“伪粗体”，提取出来的标题会变成
 * “第第 11 章章关于关于本本书书的的对对话话”。这里把重复的字符块折叠掉，
 * 同时只对确实像章节/小节标题的文本动手，避免误伤“常常”“形形色色”等正常叠词。
 */
function analyzeStutter(text) {
  const raw = cleanSpaces(text);
  const compact = raw.replace(/\s+/g, "");
  if (!compact) {
    return { raw, compact, collapsed: "", kept: [], accepted: false };
  }
  const { out, kept } = collapseStutterTokens(compact.split(""));
  const collapsed = out.join("");
  if (collapsed === compact) {
    return { raw, compact, collapsed, kept, accepted: false };
  }
  const removedRatio = (compact.length - collapsed.length) / compact.length;
  const hasPrefixEvidence =
    /第\s*第|第\s*\d+\s*章\s*章|前\s*前|目\s*目|序\s*序|附\s*附|致\s*致|参\s*参|索\s*索|结\s*结|小\s*小|总\s*总|译\s*译|内\s*内|后\s*后/.test(
      raw
    );
  const accepted =
    (removedRatio >= 0.4 || hasPrefixEvidence) && isStructuralTitle(collapsed);
  return { raw, compact, collapsed, kept, accepted };
}

function repairDoubledTitle(text) {
  const info = analyzeStutter(text);
  return normalizeHeadingTitle(info.accepted ? info.collapsed : info.raw);
}

/**
 * 标题行仍保留原文字（用于 PDF 上的高亮），但搜索索引改用去重后的文字，
 * 这样“第2章 操作系统介绍”这类被伪粗体重复的标题也能被关键词命中。
 */
function cleanStutteredHeadingLine(line) {
  if (!line?.isHeading) return;
  const info = analyzeStutter(line.text);
  if (!info.accepted) return;
  if (info.compact.length !== line.normText.length) return;
  const chars = [];
  const map = [];
  for (const index of info.kept) {
    chars.push(line.normText[index]);
    map.push(line.normMap[index]);
  }
  line.normText = chars.join("");
  line.normMap = map;
  line.displayText = normalizeHeadingTitle(info.collapsed);
}

function extractHeuristicHeadings(pages, bodyFont) {
  const candidates = [];
  const page1 = pages[0];
  const page1Content = page1
    ? page1.lines.filter((l) => !l.furniture && !l.isToc)
    : [];
  const coverLike =
    page1Content.length < 14 &&
    page1Content.some((l) => l.fontSize > bodyFont * 1.8);

  const patterns = [
    { re: /^第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章篇部]/, level: 0 },
    { re: /^第\s*[0-9一二三四五六七八九十百千零〇两]+\s*节/, level: 1 },
    { re: /^(?:chapter|part|unit)\s+[0-9ivxlcdm]+/i, level: 0 },
    { re: /^section\s+[0-9]+(\.[0-9]+)*/i, level: 1 },
    { re: /^[一二三四五六七八九十]+\s*[、.．]\s*\S/, level: 1 },
    { re: /^[（(]\s*[一二三四五六七八九十]+\s*[)）]\s*\S/, level: 2 },
  ];

  for (const page of pages) {
    if (page.isToc) continue;
    for (const line of page.lines) {
      if (line.furniture || line.isToc) continue;
      const raw = cleanSpaces(line.text);
      if (raw.length < 2 || raw.length > 60) continue;
      if (/[。！？!?；;，,、]$/.test(raw)) continue;
      if (/^[•·●▪◦\-*]\s*/.test(raw)) continue;

      let level = null;
      let explicit = false;

      if (page === page1 && coverLike) continue;

      for (const p of patterns) {
        if (p.re.test(raw)) {
          level = p.level;
          explicit = true;
          break;
        }
      }

      if (!explicit) {
        const numbered = raw.match(/^(\d+(?:\.\d+){1,3})\s*[\s　.．、]*[\u4e00-\u9fa5A-Za-z]/);
        if (numbered) {
          level = (numbered[1].match(/\./g) || []).length;
          explicit = true;
        }
      }

      if (!explicit && raw.length <= 30 && line.fontSize >= bodyFont * 1.16) {
        const ratio = line.fontSize / bodyFont;
        level = ratio >= 1.55 ? 0 : ratio >= 1.28 ? 1 : 2;
        explicit = true;
      }

      if (!explicit) continue;
      candidates.push({ line, level, title: repairDoubledTitle(raw) });
    }
  }
  return candidates;
}

function computeBodyFont(pages) {
  const sizes = [];
  for (const page of pages) {
    for (const line of page.lines) {
      if (line.furniture || line.isToc) continue;
      const len = line.normText.length;
      if (len < 6) continue;
      const count = Math.min(len, 80);
      for (let i = 0; i < count; i += 1) sizes.push(line.fontSize);
    }
  }
  if (!sizes.length) return 11;
  sizes.sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)];
}

function buildSectionsFromHeadings(headings, allLines, pages) {
  const sorted = headings
    .filter((h) => h && h.line)
    .map((h) => ({ ...h, lineId: h.line.id }))
    .sort((a, b) => a.lineId - b.lineId)
    .filter((h, i, arr) => i === 0 || h.lineId !== arr[i - 1].lineId);

  if (!sorted.length) {
    return { sections: [], headings: [] };
  }

  const sections = [];
  const stack = [];
  const lineCount = allLines.length;
  const idByLine = new Map();
  sorted.forEach((h, index) => {
    const section = {
      id: `s${index}`,
      title: h.title,
      level: h.level,
      page: h.line.page,
      startLineId: h.lineId,
      endLineId: lineCount,
      parentId: null,
      childrenIds: [],
      chapterId: null,
      order: index,
      source: h.source || "heuristic",
    };
    while (stack.length && stack[stack.length - 1].level >= section.level) {
      stack.pop();
    }
    if (stack.length) {
      section.parentId = stack[stack.length - 1].id;
      stack[stack.length - 1].childrenIds.push(section.id);
    }
    sections.push(section);
    stack.push(section);
    idByLine.set(section.startLineId, section);
  });

  // 每个 section 覆盖到下一个层级不高于它的标题
  for (const section of sections) {
    const next = sections.find(
      (s) => s.order > section.order && s.level <= section.level
    );
    if (next) section.endLineId = next.startLineId;
  }

  // 计算 chapterId（顶层祖先）
  const byId = new Map(sections.map((s) => [s.id, s]));
  for (const section of sections) {
    let cur = section;
    while (cur.parentId) cur = byId.get(cur.parentId);
    section.chapterId = cur.id;
  }

  // 逐行归入当前最深的 section
  let current = null;
  for (const line of allLines) {
    if (idByLine.has(line.id)) {
      current = idByLine.get(line.id);
      line.isHeading = true;
      line.sectionId = current.id;
    } else if (current) {
      line.sectionId = current.id;
    }
    if (current) line.chapterId = current.chapterId;
  }

  return { sections, headings: sorted };
}

/**
 * 解析 PDF，返回 { pdf, model }。
 */
function buildSuggestions(sections) {
  const genericTitle = /^(前言|序言|目录|附录|参考文献|索引|后记|致谢|术语表|本章小结|本章总结|思考题|习题|练习|contents?|tableofcontents)$/i;
  const suggestionCandidates = [];
  for (const s of sections) {
    let t = cleanSpaces(s.title);
    t = t.replace(/^第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章节篇部]\s*/u, "");
    t = t.replace(/^\d+(?:\.\d+)*\s*[、.．]?\s*/u, "");
    t = t.replace(/^[一二三四五六七八九十]+\s*[、.．]\s*/u, "");
    t = t.replace(/^[（(]\s*[一二三四五六七八九十]+\s*[)）]\s*/u, "");
    const compact = t.replace(/\s+/g, "");
    if (
      compact.length >= 2 &&
      compact.length <= 10 &&
      !genericTitle.test(compact) &&
      !/术语表/.test(compact)
    ) {
      suggestionCandidates.push({ text: t, order: suggestionCandidates.length });
    }
  }
  const suggested = [];
  const seen = new Set();
  for (const item of suggestionCandidates
    .slice()
    .sort((a, b) => a.text.length - b.text.length || a.order - b.order)) {
    if (seen.has(item.text)) continue;
    seen.add(item.text);
    suggested.push(item.text);
    if (suggested.length >= 8) break;
  }
  return suggested;
}

export async function parsePdf(arrayBuffer, options = {}) {
  const pdfjsLib = window.pdfjsLib;
  if (!pdfjsLib) throw new Error("PDF 解析组件未加载");

  const { onProgress, fileName = "未命名教材.pdf", useOutline = true } = options;

  const task = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    cMapUrl: new URL("./vendor/pdfjs/cmaps/", window.location.href).href,
    cMapPacked: true,
    standardFontDataUrl: new URL(
      "./vendor/pdfjs/standard_fonts/",
      window.location.href
    ).href,
    isEvalSupported: false,
  });

  let pdf;
  try {
    pdf = await task.promise;
  } catch (error) {
    if (error && error.name === "PasswordException") {
      throw new Error("这个 PDF 受密码保护，请先解除密码后再上传。");
    }
    if (error && error.name === "InvalidPDFException") {
      throw new Error("无法解析这个 PDF，文件可能已损坏。");
    }
    throw new Error(error?.message || "无法打开这个 PDF 文件。");
  }

  const pages = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent({
      includeMarkedContent: false,
      disableCombineTextItems: false,
    });
    const lines = buildLinesFromPage(textContent, n);
    pages.push({
      num: n,
      width: viewport.width,
      height: viewport.height,
      rotation: viewport.rotation || 0,
      lines,
      isToc: false,
      searchLines: [],
      searchText: "",
    });
    if (typeof onProgress === "function") {
      onProgress({ page: n, total: pdf.numPages });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const bodyFontEstimate = computeBodyFont(pages);
  detectFurniture(pages, bodyFontEstimate);
  detectTocPages(pages);

  const allLines = [];
  for (const page of pages) {
    for (const line of page.lines) {
      line.id = allLines.length;
      allLines.push(line);
    }
  }

  let meta = {};
  try {
    const info = (await pdf.getMetadata())?.info || {};
    meta = {
      title: cleanSpaces(info.Title || ""),
      author: cleanSpaces(info.Author || ""),
      subject: cleanSpaces(info.Subject || ""),
    };
  } catch {
    meta = {};
  }

  const totalChars = allLines
    .filter((l) => !l.furniture && !l.isToc)
    .reduce((sum, l) => sum + l.normText.length, 0);
  const scanned = totalChars < Math.max(80, pages.length * 18);

  // 章节目录优先使用 PDF 书签，其次使用字重/字号/编号启发式识别
  const outlineEntries = await resolveOutline(pdf);
  const usableOutline = outlineEntries.filter(
    (e) =>
      e.title &&
      e.page &&
      e.page >= 1 &&
      e.page <= pages.length &&
      !/^(封\s*面|封底|扉页|版权|目\s*录|contents|table\s+of\s+contents)$/i.test(e.title) &&
      !pages[e.page - 1]?.isToc
  );

  let headings = [];
  let bodyFont = computeBodyFont(pages);

  if (!scanned && useOutline && usableOutline.length >= 2) {
    for (const entry of usableOutline) {
      const page = pages[entry.page - 1];
      const found = findTitleLine(page, entry.title);
      const line = found || page.lines.find((l) => !l.furniture && !l.isToc);
      if (!line) continue;
      headings.push({
        line,
        level: entry.depth,
        title: entry.title,
        source: "outline",
      });
    }
  } else if (!scanned) {
    headings = extractHeuristicHeadings(pages, bodyFont);
  }

  let built = buildSectionsFromHeadings(headings, allLines, pages);
  let sections = built.sections;
  if (!scanned && sections.length === 0) {
    // 没有任何标题时，退化为“全文”单节
    const contentLines = allLines.filter((l) => !l.furniture && !l.isToc);
    if (contentLines.length) {
      const coverLike =
        pages[0] &&
        pages[0].lines.filter((l) => !l.furniture && !l.isToc).length < 14 &&
        contentLines.some((l) => l.fontSize > bodyFont * 1.8);
      const firstBody = contentLines.find((l) => !coverLike || l.page > 1);
      if (firstBody) {
        const pseudoLine = firstBody;
        const headingList = [
          {
            line: pseudoLine,
            level: 0,
            title: "全文",
            source: "fallback",
          },
        ];
        built = buildSectionsFromHeadings(headingList, allLines, pages);
        sections = built.sections;
        if (sections[0]) {
          sections[0].endLineId = allLines.length;
        }
      }
    }
  }

  // 对 section 的结尾兜底
  for (const s of sections) {
    if (!s.endLineId || s.endLineId > allLines.length) s.endLineId = allLines.length;
  }

  for (const line of allLines) {
    if (line.isHeading) cleanStutteredHeadingLine(line);
  }

  for (const page of pages) buildPageTextIndex(page);

  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const chapters = sections.filter((s) => !s.parentId);

  const model = {
    format: "pdf",
    title: meta.title || fileName.replace(/\.pdf$/i, ""),
    fileName,
    author: meta.author || "",
    subject: meta.subject || "",
    pageCount: pages.length,
    pages,
    lines: allLines,
    sections,
    chapters,
    sectionById,
    bodyFont,
    scanned,
    hasOutline: useOutline && usableOutline.length > 0,
    suggestions: buildSuggestions(sections),
    stats: {
      chars: totalChars,
      chapters: chapters.length,
      sections: sections.length,
      pages: pages.length,
    },
  };

  return { pdf, model };
}

export {
  cleanSpaces,
  normalizeHeadingTitle,
  repairDoubledTitle,
  cleanStutteredHeadingLine,
  detectFurniture,
  buildPageTextIndex,
  buildSectionsFromHeadings,
  buildSuggestions,
  computeBodyFont,
};
