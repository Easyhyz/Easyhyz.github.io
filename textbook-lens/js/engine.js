/**
 * 检索与知识点提炼（全部离线、确定性规则）。
 */

const TERMINAL_RE = /[。！？!?；;]/;
const CUE_DEFINITION = /是指|指的是|定义为|是一种|称为|叫做|简称|就是|定义[：:]/;
const CUE_CORE = /重点|关键|核心|本质|主要|总是|必须|务必/;
const CUE_LIST = /包括|包含|分为|可分为|组成|构成|分类|类型|要素/;
const CUE_FEATURE = /特征|特点|作用|意义|原则|方法|步骤|条件|原因|影响|功能|目的|目标/;
const CUE_NOTE = /注意|切忌|避免|误区|容易|不能|不可|难点|易错|局限/;
const CUE_CONCLUSION = /因此|所以|总之|综上|可见|结论|表明/;
const CUE_FORMULA = /公式|定理|定律|原理|方程/;

export function parseTerms(query) {
  const raw = (query || "").trim();
  if (!raw) return { raw: "", terms: [] };
  const edgePunct = /^[\s"'“”‘’《》〈〉【】（）()\[\]{}<>.,，。；;：:、!?！？·—\-]+|[\s"'“”‘’《》〈〉【】（）()\[\]{}<>.,，。；;：:、!?！？·—\-]+$/g;
  const tokens = raw
    .split(/[\s,，、;；]+/)
    .map((t) => t.replace(edgePunct, "").trim())
    .filter(Boolean);
  const unique = [...new Set(tokens)];
  const terms = [...new Set(unique.map((t) => t.replace(/\s+/g, "").toLowerCase()))].filter(Boolean);
  return { raw, terms };
}

function findSearchLine(page, index) {
  const lines = page.searchLines;
  let lo = 0;
  let hi = lines.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const entry = lines[mid];
    if (index < entry.start) hi = mid - 1;
    else if (index >= entry.end) lo = mid + 1;
    else return entry;
  }
  return null;
}

function findAll(haystack, needle) {
  const positions = [];
  if (!needle) return positions;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    positions.push(idx);
    from = idx + Math.max(1, needle.length);
  }
  return positions;
}

function sectionTitle(model, sectionId) {
  return model.sectionById.get(sectionId)?.title || "";
}

function lineBreadcrumb(model, line) {
  const section = line.sectionId ? model.sectionById.get(line.sectionId) : null;
  if (!section) return [];
  const chain = [];
  let cur = section;
  while (cur) {
    chain.unshift(cur.title);
    cur = cur.parentId ? model.sectionById.get(cur.parentId) : null;
  }
  return chain;
}

function lineContextText(model, lineId) {
  const line = model.lines[lineId];
  if (!line) return "";
  const page = model.pages[line.page - 1];
  if (!page) return line.text;
  const usable = page.lines.filter(
    (l) =>
      !l.furniture &&
      !l.isToc &&
      !l.isHeading &&
      l.text.trim() &&
      l.sectionId === line.sectionId
  );
  const pos = usable.findIndex((l) => l.id === lineId);
  if (pos === -1) return line.text;
  const from = Math.max(0, pos - 1);
  const to = Math.min(usable.length, pos + 2);
  let out = "";
  for (let i = from; i < to; i += 1) {
    const t = usable[i].text.trim();
    if (!t) continue;
    if (out) {
      const prev = out[out.length - 1];
      const next = t[0];
      if (/[A-Za-z0-9]$/.test(prev) && /^[A-Za-z0-9]/.test(next)) out += " ";
    }
    out += t;
  }
  return out.replace(/\s+/g, " ").trim();
}

function makeSnippet(model, hit) {
  const sourceLine = model.lines[hit.lineId];
  if (sourceLine?.isHeading) {
    return (sourceLine.displayText || sourceLine.text).replace(/\s+/g, " ").trim();
  }
  const text = lineContextText(model, hit.lineId);
  if (!text) return "";
  const lower = text.toLowerCase();
  let center = -1;
  for (const term of hit.terms) {
    const idx = lower.indexOf(term);
    if (idx !== -1 && (center === -1 || idx < center)) center = idx;
  }
  if (center === -1) return text.length > 160 ? `${text.slice(0, 160)}…` : text;
  const radius = 72;
  let start = Math.max(0, center - radius);
  let end = Math.min(text.length, center + Math.max(...hit.terms.map((t) => t.length)) + radius);
  let snippet = text.slice(start, end);
  if (start > 0) snippet = `…${snippet}`;
  if (end < text.length) snippet = `${snippet}…`;
  return snippet;
}

/**
 * 全页检索：支持词跨行匹配，按章节聚合。
 */
export function searchModel(model, terms) {
  const normalized = terms.filter(Boolean);
  if (!normalized.length) {
    return {
      terms: [],
      hits: [],
      groups: [],
      total: 0,
      topChapterId: null,
      topHit: null,
    };
  }

  const accumulator = new Map();
  let seq = 0;

  for (const page of model.pages) {
    if (page.isToc || !page.searchText) continue;
    for (const term of normalized) {
      const positions = findAll(page.searchText, term);
      for (const pos of positions) {
        const end = pos + term.length;
        const segments = [];
        let cursor = pos;
        let startEntry = null;
        while (cursor < end) {
          const entry = findSearchLine(page, cursor);
          if (!entry) break;
          if (!startEntry) startEntry = entry;
          const localStart = cursor - entry.start;
          const localEnd = Math.min(entry.end, end) - entry.start;
          const originalStart = entry.line.normMap[localStart];
          const originalEnd =
            localEnd >= entry.line.normText.length
              ? entry.line.text.length
              : entry.line.normMap[localEnd];
          segments.push({
            lineId: entry.line.id,
            start: originalStart,
            end: originalEnd,
          });
          cursor = entry.end;
        }
        if (!segments.length || !startEntry) continue;

        const startLine = startEntry.line;
        const key = startLine.id;
        let item = accumulator.get(key);
        if (!item) {
          item = {
            id: seq,
            lineId: startLine.id,
            page: page.num,
            terms: [],
            occurrences: 0,
            segments: [],
          };
          seq += 1;
          accumulator.set(key, item);
        }
        if (!item.terms.includes(term)) item.terms.push(term);
        item.occurrences += 1;
        item.segments.push(...segments);
      }
    }
  }

  const hits = [...accumulator.values()].map((hit) => {
    const line = model.lines[hit.lineId];
    return {
      ...hit,
      chapterId: line?.chapterId || null,
      sectionId: line?.sectionId || null,
      sectionTitle: sectionTitle(model, line?.sectionId),
      breadcrumb: line ? lineBreadcrumb(model, line) : [],
      snippet: makeSnippet(model, { ...hit, terms: hit.terms }),
      lineText: line?.text || "",
    };
  });

  const groupMap = new Map();
  for (const hit of hits) {
    if (!hit.chapterId) continue;
    let group = groupMap.get(hit.chapterId);
    if (!group) {
      const chapter = model.sectionById.get(hit.chapterId);
      group = {
        chapterId: hit.chapterId,
        title: chapter?.title || "正文",
        page: chapter?.page || hit.page,
        hits: [],
        count: 0,
        titleBoost: 0,
      };
      groupMap.set(hit.chapterId, group);
    }
    group.hits.push(hit);
    group.count += 1;
    const line = model.lines[hit.lineId];
    const section = model.sectionById.get(hit.sectionId);
    if (line?.isHeading && section) {
      // 关键词直接出现在小节标题里，是比“正文里出现很多次”更强的定位信号
      group.titleBoost += section.parentId ? 6 : 1;
    }
  }

  const groups = [...groupMap.values()].sort(
    (a, b) =>
      b.count + b.titleBoost - (a.count + a.titleBoost) ||
      b.count - a.count ||
      a.page - b.page
  );
  for (const group of groups) {
    group.hits.sort((a, b) => a.page - b.page || a.lineId - b.lineId);
  }

  const orderedHits = groups.flatMap((g) => g.hits);
  const topChapterId = groups[0]?.chapterId || null;
  const topHit = orderedHits[0] || null;

  return {
    terms: normalized,
    groups,
    hits: orderedHits,
    total: orderedHits.length,
    topChapterId,
    topHit,
  };
}

/* ----------------------------- 知识点提炼 ----------------------------- */

function typeOf(text) {
  if (CUE_DEFINITION.test(text)) return "definition";
  if (CUE_FORMULA.test(text) || /[=＝]\s*[^=＝\s]/.test(text) || /→|≈/.test(text)) return "formula";
  if (CUE_NOTE.test(text)) return "note";
  if (CUE_CONCLUSION.test(text)) return "conclusion";
  if (/步骤|流程|首先|然后|最后|第一步|第二步/.test(text)) return "method";
  if (CUE_LIST.test(text) || CUE_FEATURE.test(text)) return "point";
  if (CUE_CORE.test(text)) return "note";
  return "point";
}

function scoreSentence(text, options) {
  const { terms = [], related = false, isFirst = false } = options;
  let score = 1;
  if (CUE_DEFINITION.test(text)) score += 8;
  if (CUE_FORMULA.test(text) || /[=＝]\s*[^=＝\s]/.test(text)) score += 6;
  if (CUE_NOTE.test(text)) score += 5;
  if (CUE_CONCLUSION.test(text)) score += 4;
  if (CUE_LIST.test(text)) score += 3;
  if (CUE_FEATURE.test(text)) score += 3;
  if (CUE_CORE.test(text)) score += 4;
  if (related) score += 6;
  score += Math.min(terms.filter((t) => text.toLowerCase().includes(t)).length, 3) * 2;
  if (isFirst) score += 1;
  const len = text.length;
  if (len >= 16 && len <= 120) score += 2;
  else if (len > 190) score -= 3;
  else if (len < 10) score -= 2;
  if (/^[0-9一二三四五六七八九十]+[.、．)）]/.test(text)) score += 1;
  if (/。$/.test(text) === false) score += 0.2;
  return score;
}

function normalizeForCompare(text) {
  return text.replace(/[\s，。！？!?；;：:、“”"'‘’（）()《》【】\[\]—\-,.．·]/g, "").toLowerCase();
}

function bigramSet(text) {
  const set = new Set();
  const n = normalizeForCompare(text);
  for (let i = 0; i < n.length - 1; i += 1) set.add(n.slice(i, i + 2));
  return set;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function buildSectionText(model, section) {
  const segments = [];
  let text = "";
  const end = Math.min(section.endLineId, model.lines.length);
  for (let i = section.startLineId; i < end; i += 1) {
    const line = model.lines[i];
    if (!line || line.furniture || line.isToc || line.isHeading) continue;
    let t = line.text.replace(/\s+/g, " ").trim();
    if (!t) continue;
    const startsItem = /^(?:[•·●▪◦\-*]|[（(]?[0-9一二三四五六七八九十]+[)）、.．])\s*/.test(t);
    const startsNote = /^(定义|注意|要点|关键|核心|提示|小结|结论|重点)[：:]\s*/.test(t);
    if (text && (startsItem || startsNote) && !TERMINAL_RE.test(text.slice(-1)) && text.slice(-1) !== "\n") {
      text += "\n";
    }
    if (text && /[A-Za-z0-9]$/.test(text) && /^[A-Za-z0-9]/.test(t)) text += " ";
    const start = text.length;
    text += t;
    segments.push({ start, end: text.length, lineId: line.id });
  }
  return { text, segments };
}

function segmentLineAt(segments, offset) {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (offset < seg.start) hi = mid - 1;
    else if (offset >= seg.end) lo = mid + 1;
    else return seg.lineId;
  }
  return segments.length ? segments[segments.length - 1].lineId : null;
}

function splitSentences(text) {
  const out = [];
  let start = 0;
  const push = (from, to) => {
    if (to <= from) return;
    const raw = text.slice(from, to);
    const lead = raw.search(/\S/);
    if (lead === -1) return;
    out.push({ raw, offset: from + lead, end: to });
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\n") {
      push(start, i);
      start = i + 1;
      continue;
    }
    if (TERMINAL_RE.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[”’」』）)】》]/.test(text[end])) end += 1;
      push(start, end);
      start = end;
      i = end - 1;
    }
  }
  push(start, text.length);
  return out;
}

function cleanSentence(raw) {
  let text = raw.replace(/\s+/g, " ").trim();
  text = text.replace(/^[•·●▪◦\-*]+\s*/, "");
  text = text.replace(/^[（(]\s*[)）]\s*/, "");
  text = text.replace(/^(定义|注意|要点|关键|核心|提示|小结|结论|重点)[：:]\s*/, "");
  return text.trim();
}

function breadcrumbForSection(model, section) {
  const chain = [];
  let cur = section;
  while (cur) {
    chain.unshift(cur.title);
    cur = cur.parentId ? model.sectionById.get(cur.parentId) : null;
  }
  return chain;
}

/**
 * 从某个章节范围内提取重点/知识点。
 * section 可以是顶层章节，也可以是子节。
 */
export function extractKnowledge(model, section, options = {}) {
  const { terms = [], maxPoints = 9 } = options;
  if (!section) {
    return { section, breadcrumb: [], points: [], total: 0 };
  }
  const { text, segments } = buildSectionText(model, section);
  if (!text.trim()) {
    return {
      section,
      breadcrumb: breadcrumbForSection(model, section),
      points: [],
      total: 0,
    };
  }
  const termSet = terms.map((t) => t.toLowerCase());
  const sentences = splitSentences(text);
  const candidates = [];
  let isFirst = true;

  for (const item of sentences) {
    const textClean = cleanSentence(item.raw);
    if (!textClean) continue;
    if (textClean.length < 8 || textClean.length > 240) continue;
    if (/[：:]$/.test(textClean)) continue;
    if (/^(图|表|figure|table)\s*[\d一二三四五六七八九十]/i.test(textClean)) continue;
    if (/[？?]$/.test(textClean) && /为什么|如何|怎样|什么|吗/.test(textClean)) continue;
    const lower = textClean.toLowerCase();
    const related = termSet.length > 0 && termSet.some((t) => lower.includes(t));
    const score = scoreSentence(item.raw, { terms: termSet, related, isFirst });
    const lineId = segmentLineAt(segments, item.offset);
    if (lineId == null) continue;
    const line = model.lines[lineId];
    candidates.push({
      text: textClean,
      normalized: normalizeForCompare(textClean),
      type: typeOf(item.raw),
      related,
      score,
      lineId,
      page: line?.page || section.page,
      sectionId: line?.sectionId || section.id,
      sectionTitle: sectionTitle(model, line?.sectionId || section.id),
    });
    isFirst = false;
  }

  candidates.sort((a, b) => b.score - a.score);

  const selected = [];
  for (const candidate of candidates) {
    if (selected.length >= maxPoints) break;
    if (!candidate.normalized) continue;
    const tooClose = selected.some(
      (p) =>
        p.normalized === candidate.normalized ||
        (p.normalized.slice(0, 24) === candidate.normalized.slice(0, 24) && p.normalized.length > 20) ||
        jaccard(bigramSet(p.text), bigramSet(candidate.text)) > 0.72
    );
    if (tooClose) continue;
    selected.push(candidate);
  }

  // 让与关键词相关的要点一定有一部分进入结果
  if (termSet.length) {
    const relatedCandidates = candidates.filter((c) => c.related);
    const hasRelated = selected.filter((p) => p.related).length;
    if (hasRelated < 2) {
      for (const rc of relatedCandidates) {
        if (selected.includes(rc)) continue;
        let replaced = -1;
        for (let i = selected.length - 1; i >= 0; i -= 1) {
          if (!selected[i].related) {
            replaced = i;
            break;
          }
        }
        if (replaced === -1) {
          if (selected.length < maxPoints) selected.push(rc);
          else break;
        } else {
          selected[replaced] = rc;
        }
        if (selected.filter((p) => p.related).length >= 2) break;
      }
    }
    selected.sort((a, b) => Number(b.related) - Number(a.related) || b.score - a.score);
  }

  return {
    section,
    breadcrumb: breadcrumbForSection(model, section),
    points: selected,
    total: selected.length,
  };
}

export const TYPE_META = {
  definition: { label: "定义", className: "badge-definition" },
  formula: { label: "公式 / 定理", className: "badge-formula" },
  method: { label: "方法 / 步骤", className: "badge-method" },
  note: { label: "注意", className: "badge-note" },
  conclusion: { label: "结论", className: "badge-conclusion" },
  point: { label: "要点", className: "badge-point" },
};

export function getSectionContentLength(model, section) {
  let n = 0;
  const end = Math.min(section.endLineId, model.lines.length);
  for (let i = section.startLineId; i < end; i += 1) {
    const l = model.lines[i];
    if (l && !l.furniture && !l.isToc && !l.isHeading) n += l.normText.length;
  }
  return n;
}


