// Pure ES module for Marketer Inspector v3.0
// No DOM or chrome.* dependencies - runs identically in browser and Node.js.

export const GA4_RE = /(?<![A-Za-z0-9-])(G-[A-Z0-9]{8,12})(?![A-Za-z0-9-])/g;
export const GADS_RE = /(?<![A-Za-z0-9-])(AW-[0-9]{8,12})(?![A-Za-z0-9-])/g;
export const GTM_RE = /(?<![A-Za-z0-9-])(GTM-[A-Z0-9]{5,10})(?![A-Za-z0-9-])/g;

const GA4_EXACT_RE = /^G-[A-Z0-9]{8,12}$/;
const GADS_EXACT_RE = /^AW-[0-9]{8,12}$/;
const GTM_EXACT_RE = /^GTM-[A-Z0-9]{5,10}$/;
const META_ID_EXACT_RE = /^\d{8,20}$/;
const TIKTOK_ID_EXACT_RE = /^[A-Za-z0-9]{8,36}$/;

const FBQ_INIT_RE = /fbq\s*\(\s*['"]init['"]\s*,\s*['"](\d{8,20})['"]/g;
const FB_TR_RE = /facebook\.com\/tr\b[^"'()\s]*?[?&]id=(\d{8,20})(?![0-9])/g;
const TTQ_LOAD_RE = /ttq\.load\s*\(\s*['"]([A-Za-z0-9]{8,36})['"]/g;
const TT_SDKID_RE = /[?&]sdkid=([A-Za-z0-9]{8,36})(?![A-Za-z0-9])/g;

const SENSITIVE_PARAM_RE = /(session|token|key|auth|sid|user|password)/i;

function redactKvString(kvStr) {
  if (!kvStr || typeof kvStr !== "string" || !kvStr.includes("=")) return kvStr;
  return kvStr
    .split("&")
    .map((part) => {
      const eqIdx = part.indexOf("=");
      if (eqIdx === -1) return part;
      const rawKey = part.slice(0, eqIdx);
      let decodedKey = rawKey;
      try {
        decodedKey = decodeURIComponent(rawKey);
      } catch {
        decodedKey = rawKey;
      }
      if (SENSITIVE_PARAM_RE.test(decodedKey) || SENSITIVE_PARAM_RE.test(rawKey)) {
        return `${rawKey}=***`;
      }
      return part;
    })
    .join("&");
}

/**
 * Redact sensitive query/hash parameter values (session, token, key, auth, sid, user, password).
 * Hash is redacted ONLY when it contains key=value pairs; plain anchors (e.g. #footer) stay intact.
 */
export function redactUrl(rawUrl) {
  if (rawUrl === null || rawUrl === undefined) return "";
  const input = String(rawUrl);
  if (!input.trim()) return input;
  try {
    const hashIdx = input.indexOf("#");
    const beforeHash = hashIdx >= 0 ? input.slice(0, hashIdx) : input;
    const rawHash = hashIdx >= 0 ? input.slice(hashIdx + 1) : "";

    const qIdx = beforeHash.indexOf("?");
    let baseAndQuery = beforeHash;
    if (qIdx >= 0) {
      const base = beforeHash.slice(0, qIdx);
      const query = beforeHash.slice(qIdx + 1);
      baseAndQuery = `${base}?${redactKvString(query)}`;
    }

    if (hashIdx < 0) return baseAndQuery;

    if (rawHash.includes("=")) {
      const hqIdx = rawHash.indexOf("?");
      if (hqIdx >= 0) {
        const hPrefix = rawHash.slice(0, hqIdx);
        const hQuery = rawHash.slice(hqIdx + 1);
        return `${baseAndQuery}#${hPrefix}?${redactKvString(hQuery)}`;
      }
      return `${baseAndQuery}#${redactKvString(rawHash)}`;
    }

    return `${baseAndQuery}#${rawHash}`;
  } catch {
    return input;
  }
}

/**
 * Compute display tone for the "Compare 2 Pages" table.
 * tone: "up" (green) | "down" (red) | "neutral" (muted)
 */
export function getCompareDeltaMeta(key, curr, prev) {
  const diff = Number(curr) - Number(prev);
  const sign = diff > 0 ? "+" : "";
  const text = diff === 0 ? "" : `(${sign}${diff})`;

  if (key === "titleLen" || key === "descLen") {
    return { diff, text, tone: "neutral" };
  }

  if (key === "h1") {
    if (curr === 1 && prev === 1) return { diff, text, tone: "neutral" };
    if (curr === 1 && prev !== 1) return { diff, text, tone: "up" };
    return { diff, text, tone: "down" };
  }

  if (diff === 0) return { diff, text: "", tone: "neutral" };

  const lowerIsBetter = key === "missingAlt" || key === "deadLinks";
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  return { diff, text, tone: good ? "up" : "down" };
}

export const WEIGHTS = Object.freeze({
  title: 15,
  description: 15,
  h1: 15,
  headingOrder: 10,
  canonical: 10,
  ogImage: 10,
  imgAlt: 10,
  deadLinks: 10,
  schema: 5
});

function addMatches(text, regex, targetSet) {
  if (typeof text !== "string" || !text) return;
  regex.lastIndex = 0;
  let match;
  while ((match = regex.exec(text)) !== null) {
    if (match[1]) targetSet.add(match[1]);
  }
}

function addValidatedList(list, exactRegex, targetSet) {
  if (!Array.isArray(list)) return;
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const val = raw.trim();
    if (exactRegex.test(val)) targetSet.add(val);
  }
}

function sortSet(set) {
  return Array.from(set).sort();
}

/**
 * Extract accurate, case-sensitive Tracking IDs from MAIN world IDs,
 * script src URLs, and inline script bodies.
 */
export function extractTrackingIds({
  mainWorld = {},
  scriptSrcs = [],
  inlineScripts = []
} = {}) {
  const ga4 = new Set();
  const gads = new Set();
  const gtm = new Set();
  const meta = new Set();
  const tiktok = new Set();

  if (mainWorld && typeof mainWorld === "object") {
    addValidatedList(mainWorld.ga4, GA4_EXACT_RE, ga4);
    addValidatedList(mainWorld.gads, GADS_EXACT_RE, gads);
    addValidatedList(mainWorld.gtm, GTM_EXACT_RE, gtm);
    addValidatedList(mainWorld.meta, META_ID_EXACT_RE, meta);
    addValidatedList(mainWorld.tiktok, TIKTOK_ID_EXACT_RE, tiktok);
  }

  let sawFbevents = false;
  let sawTiktokSdk = false;

  const safeSrcs = Array.isArray(scriptSrcs) ? scriptSrcs : [];
  for (const src of safeSrcs) {
    if (typeof src !== "string" || !src) continue;
    addMatches(src, GA4_RE, ga4);
    addMatches(src, GADS_RE, gads);
    addMatches(src, GTM_RE, gtm);
    addMatches(src, FB_TR_RE, meta);
    addMatches(src, TT_SDKID_RE, tiktok);

    if (/fbevents\.js/i.test(src)) sawFbevents = true;
    if (/analytics\.tiktok\.com/i.test(src)) sawTiktokSdk = true;
  }

  const safeInline = Array.isArray(inlineScripts) ? inlineScripts : [];
  for (const code of safeInline) {
    if (typeof code !== "string" || !code) continue;
    addMatches(code, GA4_RE, ga4);
    addMatches(code, GADS_RE, gads);
    addMatches(code, GTM_RE, gtm);
    addMatches(code, FBQ_INIT_RE, meta);
    addMatches(code, TTQ_LOAD_RE, tiktok);

    if (/connect\.facebook\.net\/[^"'\s]*fbevents\.js/i.test(code)) sawFbevents = true;
    if (/analytics\.tiktok\.com/i.test(code)) sawTiktokSdk = true;
  }

  const metaList = sortSet(meta);
  const tiktokList = sortSet(tiktok);

  return {
    ga4: sortSet(ga4),
    gads: sortSet(gads),
    gtm: sortSet(gtm),
    meta: metaList,
    tiktok: tiktokList,
    detectedOnly: {
      meta: sawFbevents && metaList.length === 0,
      tiktok: sawTiktokSdk && tiktokList.length === 0
    }
  };
}

function hasUnicodeAccent(str) {
  if (!str) return false;
  if (/[\u0110\u0111]/.test(str)) return true; // Đ, đ
  if (/[\u0300-\u036f]/.test(str)) return true; // Combining marks
  try {
    const normalized = str.normalize("NFD");
    if (/[\u0300-\u036f]/.test(normalized)) return true;
  } catch {
    // Fallback if normalize unavailable
  }
  return /[^\x00-\x7F]/.test(str);
}

/**
 * Analyze an image URL for SEO filename hygiene (accents, spaces).
 */
export function analyzeImageUrl(url) {
  if (typeof url !== "string" || !url.trim()) {
    return {
      filename: "",
      hasAccents: false,
      hasSpaces: false,
      isBadSeoFilename: false
    };
  }

  let pathname = url.trim();
  try {
    const parsed = new URL(url.trim());
    pathname = parsed.pathname || "";
  } catch {
    pathname = url.trim().split("?")[0].split("#")[0];
  }

  const segments = pathname.split("/").filter(Boolean);
  const rawFilename = segments.length ? segments[segments.length - 1] : "";
  let decodedFilename = rawFilename;
  try {
    decodedFilename = decodeURIComponent(rawFilename);
  } catch {
    decodedFilename = rawFilename;
  }

  const hasAccents = hasUnicodeAccent(rawFilename) || hasUnicodeAccent(decodedFilename);
  const hasSpaces = /\s|%20/i.test(rawFilename) || /\s/.test(decodedFilename);

  return {
    filename: decodedFilename || rawFilename,
    hasAccents,
    hasSpaces,
    isBadSeoFilename: hasAccents || hasSpaces
  };
}

function collectSchemaTypes(node, typesSet, items) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const entry of node) collectSchemaTypes(entry, typesSet, items);
    return;
  }

  const rawType = node["@type"];
  const foundTypes = [];
  if (typeof rawType === "string" && rawType.trim()) {
    foundTypes.push(rawType.trim());
  } else if (Array.isArray(rawType)) {
    for (const t of rawType) {
      if (typeof t === "string" && t.trim()) foundTypes.push(t.trim());
    }
  }

  if (foundTypes.length) {
    for (const t of foundTypes) typesSet.add(t);
    items.push({
      type: foundTypes.join(", "),
      name: typeof node.name === "string" ? node.name.slice(0, 80) : ""
    });
  }

  if (Array.isArray(node["@graph"])) {
    for (const g of node["@graph"]) {
      collectSchemaTypes(g, typesSet, items);
    }
  }
}

/**
 * Safely parse and summarize JSON-LD schema blocks.
 */
export function analyzeSchemas(jsonLdRaw = []) {
  const blocks = Array.isArray(jsonLdRaw) ? jsonLdRaw : [];
  let validBlocks = 0;
  let invalidBlocks = 0;
  const errors = [];
  const typesSet = new Set();
  const items = [];

  blocks.forEach((raw, idx) => {
    if (typeof raw !== "string" || !raw.trim()) {
      invalidBlocks += 1;
      errors.push(`Block #${idx + 1}: nội dung trống`);
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      validBlocks += 1;
      collectSchemaTypes(parsed, typesSet, items);
    } catch (err) {
      invalidBlocks += 1;
      const msg = err && err.message ? err.message : "JSON không hợp lệ";
      errors.push(`Block #${idx + 1}: ${msg}`);
    }
  });

  return {
    totalBlocks: blocks.length,
    validBlocks,
    invalidBlocks,
    errors,
    types: sortSet(typesSet),
    items: items.slice(0, 50)
  };
}

/**
 * Check robots / googlebot meta values for noindex directive.
 */
export function hasNoindexDirective(robots = "", googlebot = "") {
  const rMatch = typeof robots === "string" && /\bnoindex\b/i.test(robots);
  const gMatch = typeof googlebot === "string" && /\bnoindex\b/i.test(googlebot);
  if (rMatch && gMatch) {
    return { isNoindex: true, source: "meta robots & googlebot" };
  }
  if (rMatch) {
    return { isNoindex: true, source: "meta robots" };
  }
  if (gMatch) {
    return { isNoindex: true, source: "meta googlebot" };
  }
  return { isNoindex: false, source: "" };
}

function normalizeUrlForCompare(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    const origin = u.origin.toLowerCase();
    let pathname = u.pathname || "/";
    if (pathname.length > 1 && pathname.endsWith("/")) {
      pathname = pathname.slice(0, -1);
    }
    return `${origin}${pathname}${u.search}`;
  } catch {
    return raw.trim().split("#")[0];
  }
}

function statusPoints(status, weight) {
  if (status === "pass") return weight;
  if (status === "warn") return weight / 2;
  return 0;
}

/**
 * Evaluate SEO audit score (100 points total, sum raw floats then Math.round).
 * Thresholds are tool conventions (not official Google guarantees).
 */
export function evaluateSeoAudit(scanData = {}, options = {}) {
  const title = typeof scanData.title === "string" ? scanData.title.trim() : "";
  const description = typeof scanData.description === "string" ? scanData.description.trim() : "";
  const titleLen = title.length;
  const descLen = description.length;
  const titlePx = typeof options.titlePx === "number" ? options.titlePx : Math.round(titleLen * 10);
  const descPx = typeof options.descPx === "number" ? options.descPx : Math.round(descLen * 6.2);

  const headings = Array.isArray(scanData.headings) ? scanData.headings : [];
  const images = Array.isArray(scanData.images) ? scanData.images : [];
  const deadLinks = Array.isArray(scanData.deadLinks) ? scanData.deadLinks : [];
  const deadLinkCount =
    typeof scanData.deadLinkCount === "number" ? scanData.deadLinkCount : deadLinks.length;

  const canonicals = Array.isArray(scanData.canonicals)
    ? scanData.canonicals.filter((c) => typeof c === "string" && c.trim())
    : scanData.canonical
      ? [scanData.canonical]
      : [];

  const schemaSummary = options.schemas || analyzeSchemas(scanData.jsonLdRaw || []);
  const noindexInfo = hasNoindexDirective(scanData.robots, scanData.googlebot);

  const checks = [];
  const issues = [];

  if (noindexInfo.isNoindex) {
    issues.push({
      id: "noindex",
      severity: "error",
      title: "Trang đang bật noindex",
      detail: `Phát hiện noindex trong ${noindexInfo.source}. Google sẽ không lập chỉ mục trang này (điểm tối đa bị giới hạn 40/100).`,
      miId: null
    });
  }

  // 1. Title (15)
  let titleStatus = "pass";
  let titleNote = `${titleLen} ký tự (~${titlePx}px)`;
  if (!titleLen) {
    titleStatus = "error";
    titleNote = "Thiếu thẻ <title>";
    issues.push({
      id: "title-missing",
      severity: "error",
      title: "Thiếu Meta Title",
      detail: "Trang chưa có nội dung thẻ <title>.",
      miId: null
    });
  } else if (titleLen < 30 || titlePx > 580) {
    titleStatus = "warn";
    if (titleLen < 30) {
      titleNote = `${titleLen} ký tự (< 30 ký tự)`;
      issues.push({
        id: "title-short",
        severity: "warn",
        title: "Meta Title hơi ngắn",
        detail: `Hiện có ${titleLen} ký tự (quy ước tool: >= 30 ký tự).`,
        miId: null
      });
    } else {
      titleNote = `~${titlePx}px (> 580px ước lượng)`;
      issues.push({
        id: "title-long",
        severity: "warn",
        title: "Meta Title có thể bị cắt trên SERP",
        detail: `Độ rộng ước lượng ~${titlePx}px (> 580px ở font 20px Arial).`,
        miId: null
      });
    }
  }
  checks.push({
    key: "title",
    label: "Title",
    weight: WEIGHTS.title,
    status: titleStatus,
    points: statusPoints(titleStatus, WEIGHTS.title),
    note: titleNote
  });

  // 2. Meta Description (15)
  let descStatus = "pass";
  let descNote = `${descLen} ký tự (~${descPx}px)`;
  if (!descLen) {
    descStatus = "error";
    descNote = "Thiếu Meta Description";
    issues.push({
      id: "desc-missing",
      severity: "error",
      title: "Thiếu Meta Description",
      detail: "Chưa khai báo thẻ <meta name=\"description\">.",
      miId: null
    });
  } else if (descLen < 70 || descPx > 920) {
    descStatus = "warn";
    if (descLen < 70) {
      descNote = `${descLen} ký tự (< 70 ký tự)`;
      issues.push({
        id: "desc-short",
        severity: "warn",
        title: "Meta Description hơi ngắn",
        detail: `Hiện có ${descLen} ký tự (quy ước tool: >= 70 ký tự).`,
        miId: null
      });
    } else {
      descNote = `~${descPx}px (> 920px ước lượng)`;
      issues.push({
        id: "desc-long",
        severity: "warn",
        title: "Meta Description có thể bị cắt",
        detail: `Độ rộng ước lượng ~${descPx}px (> 920px ở font 14px Arial).`,
        miId: null
      });
    }
  }
  checks.push({
    key: "description",
    label: "Meta Description",
    weight: WEIGHTS.description,
    status: descStatus,
    points: statusPoints(descStatus, WEIGHTS.description),
    note: descNote
  });

  // 3. H1 (15)
  const h1List = headings.filter((h) => Number(h.level) === 1 || String(h.tag).toUpperCase() === "H1");
  let h1Status = "pass";
  let h1Note = "1 thẻ H1 hiển thị";
  if (h1List.length === 0) {
    h1Status = "error";
    h1Note = "Không có thẻ H1";
    issues.push({
      id: "h1-missing",
      severity: "error",
      title: "Không tìm thấy thẻ H1",
      detail: "Trang nên có đúng 1 thẻ H1 chính mô tả nội dung.",
      miId: null
    });
  } else if (h1List.length > 1) {
    h1Status = "warn";
    h1Note = `Có ${h1List.length} thẻ H1`;
    const h1Ids = h1List.map((h) => h.miId).filter(Boolean);
    issues.push({
      id: "h1-multiple",
      severity: "warn",
      title: `Có ${h1List.length} thẻ H1 trên trang`,
      detail: "Nên giữ 1 thẻ H1 duy nhất để rõ cấu trúc nội dung.",
      miId: h1Ids[1] || h1Ids[0] || null,
      miIds: h1Ids,
      groupTitle: "Thẻ H1"
    });
  } else if (h1List[0].hidden) {
    h1Status = "warn";
    h1Note = "Thẻ H1 đang bị ẩn";
    issues.push({
      id: "h1-hidden",
      severity: "warn",
      title: "Thẻ H1 đang bị ẩn",
      detail: `H1 "${(h1List[0].text || "").slice(0, 60)}" không hiển thị với người dùng.`,
      miId: h1List[0]?.miId || null,
      miIds: h1List[0]?.miId ? [h1List[0].miId] : [],
      groupTitle: "Thẻ H1 ẩn"
    });
  }
  checks.push({
    key: "h1",
    label: "H1",
    weight: WEIGHTS.h1,
    status: h1Status,
    points: statusPoints(h1Status, WEIGHTS.h1),
    note: h1Note
  });

  // 4. Heading Order (10) - skip hidden headings
  const visibleHeadings = headings.filter((h) => !h.hidden);
  const skipped = [];
  let prevLevel = 0;
  for (const h of visibleHeadings) {
    const level = Number(h.level) || parseInt(String(h.tag).replace(/\D/g, ""), 10) || 0;
    if (!level) continue;
    if (prevLevel > 0 && level > prevLevel + 1) {
      skipped.push({ from: prevLevel, to: level, text: h.text || "", miId: h.miId || null });
    }
    prevLevel = level;
  }
  let orderStatus = "pass";
  let orderNote = "Thứ tự cấp hợp lệ";
  if (visibleHeadings.length === 0) {
    orderStatus = "error";
    orderNote = "Không có thẻ Heading hiển thị";
    issues.push({
      id: "heading-none",
      severity: "error",
      title: "Trang chưa có thẻ Heading nào (H1-H6)",
      detail: "Không tìm thấy thẻ Heading (H1-H6) đang hiển thị trên trang.",
      miId: null,
      miIds: []
    });
  } else if (skipped.length > 0) {
    orderStatus = "warn";
    orderNote = `${skipped.length} chỗ nhảy cấp`;
    skipped.slice(0, 5).forEach((s, idx) => {
      issues.push({
        id: `heading-skip-${idx}`,
        severity: "warn",
        title: `Nhảy cấp Heading: H${s.from} -> H${s.to}`,
        detail: s.text ? `Tại "${s.text.slice(0, 60)}"` : "Heading bị nhảy cấp thứ tự.",
        miId: s.miId,
        miIds: s.miId ? [s.miId] : [],
        groupTitle: `Heading H${s.to}`
      });
    });
  }
  checks.push({
    key: "headingOrder",
    label: "Thứ tự Heading",
    weight: WEIGHTS.headingOrder,
    status: orderStatus,
    points: statusPoints(orderStatus, WEIGHTS.headingOrder),
    note: orderNote
  });

  // 5. Canonical (10)
  let canonicalStatus = "pass";
  let canonicalNote = "Canonical tự trỏ hợp lệ";
  const pageNorm = normalizeUrlForCompare(scanData.url || "");
  if (canonicals.length === 0) {
    canonicalStatus = "warn";
    canonicalNote = "Thiếu thẻ canonical";
    issues.push({
      id: "canonical-missing",
      severity: "warn",
      title: "Thiếu thẻ Canonical",
      detail: "Chưa khai báo <link rel=\"canonical\">.",
      miId: null
    });
  } else if (canonicals.length > 1) {
    canonicalStatus = "warn";
    canonicalNote = `Có ${canonicals.length} thẻ canonical`;
    issues.push({
      id: "canonical-multiple",
      severity: "warn",
      title: `Có ${canonicals.length} thẻ Canonical`,
      detail: "Một trang chỉ nên có duy nhất 1 thẻ canonical.",
      miId: null
    });
  } else {
    const canonNorm = normalizeUrlForCompare(canonicals[0]);
    if (pageNorm && canonNorm && canonNorm !== pageNorm) {
      canonicalStatus = "warn";
      canonicalNote = "Canonical trỏ sang URL khác";
      issues.push({
        id: "canonical-mismatch",
        severity: "warn",
        title: "Canonical trỏ sang URL khác",
        detail: `Canonical: ${redactUrl(canonicals[0])}`,
        miId: null
      });
    }
  }
  checks.push({
    key: "canonical",
    label: "Canonical",
    weight: WEIGHTS.canonical,
    status: canonicalStatus,
    points: statusPoints(canonicalStatus, WEIGHTS.canonical),
    note: canonicalNote
  });

  // 6. og:image (10)
  const hasOgImage = typeof scanData.ogImage === "string" && scanData.ogImage.trim().length > 0;
  const ogStatus = hasOgImage ? "pass" : "error";
  const ogNote = hasOgImage ? "Đã khai báo og:image" : "Thiếu og:image";
  if (!hasOgImage) {
    issues.push({
      id: "og-image-missing",
      severity: "error",
      title: "Thiếu thẻ og:image",
      detail: "Khi chia sẻ Facebook/Zalo sẽ không có ảnh đại diện chuẩn.",
      miId: null
    });
  }
  checks.push({
    key: "ogImage",
    label: "og:image",
    weight: WEIGHTS.ogImage,
    status: ogStatus,
    points: statusPoints(ogStatus, WEIGHTS.ogImage),
    note: ogNote
  });

  // 7. Alt ảnh (10) - decorative empty alt="" does NOT deduct points,
  //    EXCEPT sole empty-alt <img> inside an <a> without aria-label/title (warn).
  const contentImgs = images.filter(
    (im) => !im.isCssBg && im.altStatus !== "n/a" && !(im.isOg && !im.isDomImg)
  );
  const missingAltImgs = contentImgs.filter((im) => im.altStatus === "missing");
  const linkedEmptyAltImgs = contentImgs.filter(
    (im) => im.altStatus === "empty" && im.linkedEmptyAlt === true
  );
  const emptyAltCount = contentImgs.filter((im) => im.altStatus === "empty").length;
  const totalImgChecked = contentImgs.length;
  const missingAltRatio = totalImgChecked > 0 ? missingAltImgs.length / totalImgChecked : 0;

  let altStatus = "pass";
  let altNote = totalImgChecked
    ? `0/${totalImgChecked} thiếu Alt (${emptyAltCount} Alt rỗng)`
    : "Không có ảnh <img> cần kiểm tra";

  if (missingAltImgs.length > 0) {
    const pct = Math.round(missingAltRatio * 100);
    const missingIds = missingAltImgs.map((im) => im.miId).filter(Boolean);
    if (missingAltRatio > 0.5) {
      altStatus = "error";
      altNote = `${missingAltImgs.length}/${totalImgChecked} thiếu Alt (${pct}%)`;
      issues.push({
        id: "img-alt-error",
        severity: "error",
        title: `Nhiều ảnh thiếu thuộc tính alt (${missingAltImgs.length}/${totalImgChecked})`,
        detail: `Có ${pct}% ảnh nội dung thiếu alt (> 50%). Alt rỗng trang trí không bị trừ điểm.`,
        miId: missingIds[0] || null,
        miIds: missingIds,
        groupTitle: "Ảnh thiếu Alt"
      });
    } else {
      altStatus = "warn";
      altNote = `${missingAltImgs.length}/${totalImgChecked} thiếu Alt (${pct}%)`;
      issues.push({
        id: "img-alt-warn",
        severity: "warn",
        title: `Có ${missingAltImgs.length} ảnh thiếu thuộc tính alt`,
        detail: `Trên tổng số ${totalImgChecked} ảnh <img>. Alt rỗng trang trí không bị trừ điểm.`,
        miId: missingIds[0] || null,
        miIds: missingIds,
        groupTitle: "Ảnh thiếu Alt"
      });
    }
  }

  if (linkedEmptyAltImgs.length > 0) {
    const linkedIds = linkedEmptyAltImgs.map((im) => im.miId).filter(Boolean);
    if (altStatus === "pass") {
      altStatus = "warn";
      altNote = `${linkedEmptyAltImgs.length} ảnh link alt rỗng`;
    }
    issues.push({
      id: "img-linked-empty-alt",
      severity: "warn",
      title: `Có ${linkedEmptyAltImgs.length} ảnh làm link bị alt rỗng`,
      detail: 'Ảnh <img> có alt="" là nội dung duy nhất trong <a> nhưng thẻ <a> thiếu aria-label/title.',
      miId: linkedIds[0] || null,
      miIds: linkedIds,
      groupTitle: "Ảnh link alt rỗng"
    });
  }
  checks.push({
    key: "imgAlt",
    label: "Alt ảnh",
    weight: WEIGHTS.imgAlt,
    status: altStatus,
    points: statusPoints(altStatus, WEIGHTS.imgAlt),
    note: altNote
  });

  // 8. Link chưa có URL (10)
  const deadMiIds = deadLinks.map((dl) => dl.miId).filter(Boolean);
  let deadStatus = "pass";
  let deadNote = "Không có link chưa có URL";
  if (deadLinkCount > 5) {
    deadStatus = "error";
    deadNote = `${deadLinkCount} link chưa có URL (> 5)`;
    issues.push({
      id: "dead-links-error",
      severity: "error",
      title: `Phát hiện ${deadLinkCount} link chưa có URL`,
      detail: 'Vượt ngưỡng 5 link (href="#", rỗng, javascript:void(0) hoặc thiếu href) - có thể vẫn chạy bằng JavaScript; tool không kiểm tra trang đích sống hay lỗi.',
      miId: deadMiIds[0] || null,
      miIds: deadMiIds,
      groupTitle: "Link chưa có URL",
      expandableType: "deadLinks"
    });
  } else if (deadLinkCount >= 1) {
    deadStatus = "warn";
    deadNote = `${deadLinkCount} link chưa có URL (1-5)`;
    issues.push({
      id: "dead-links-warn",
      severity: "warn",
      title: `Phát hiện ${deadLinkCount} link chưa có URL`,
      detail: 'Các thẻ <a> có href="#", rỗng hoặc thiếu href - có thể vẫn chạy bằng JavaScript; tool không kiểm tra trang đích sống hay lỗi.',
      miId: deadMiIds[0] || null,
      miIds: deadMiIds,
      groupTitle: "Link chưa có URL",
      expandableType: "deadLinks"
    });
  }
  checks.push({
    key: "deadLinks",
    label: "Link chưa có URL",
    weight: WEIGHTS.deadLinks,
    status: deadStatus,
    points: statusPoints(deadStatus, WEIGHTS.deadLinks),
    note: deadNote
  });

  // 9. Schema JSON-LD (5)
  let schemaStatus = "pass";
  let schemaNote = `${schemaSummary.validBlocks} block hợp lệ`;
  if (schemaSummary.invalidBlocks > 0) {
    schemaStatus = "warn";
    schemaNote = `${schemaSummary.invalidBlocks} block JSON lỗi`;
    issues.push({
      id: "schema-invalid",
      severity: "warn",
      title: `Có ${schemaSummary.invalidBlocks} Schema JSON-LD lỗi cú pháp`,
      detail: schemaSummary.errors[0] || "Không thể parse JSON-LD.",
      miId: null
    });
  } else if (schemaSummary.validBlocks === 0) {
    schemaStatus = "warn";
    schemaNote = "Chưa có Schema JSON-LD";
    issues.push({
      id: "schema-missing",
      severity: "warn",
      title: "Chưa khai báo Schema JSON-LD",
      detail: "Nên bổ sung dữ liệu có cấu trúc phù hợp với loại trang.",
      miId: null
    });
  }
  checks.push({
    key: "schema",
    label: "Schema JSON-LD",
    weight: WEIGHTS.schema,
    status: schemaStatus,
    points: statusPoints(schemaStatus, WEIGHTS.schema),
    note: schemaNote
  });

  // Sum raw floats first, then Math.round once at the end.
  const rawSum = checks.reduce((acc, c) => acc + c.points, 0);
  const roundedScore = Math.round(rawSum);
  const score = noindexInfo.isNoindex ? Math.min(roundedScore, 40) : roundedScore;

  return {
    score,
    maxScore: 100,
    rawScore: rawSum,
    unCappedScore: roundedScore,
    isNoindex: noindexInfo.isNoindex,
    noindexSource: noindexInfo.source,
    cappedByNoindex: noindexInfo.isNoindex && roundedScore > 40,
    checks,
    issues,
    stats: {
      titleLen,
      descLen,
      titlePx,
      descPx,
      h1Count: h1List.length,
      h2Count: headings.filter((h) => Number(h.level) === 2 || String(h.tag).toUpperCase() === "H2").length,
      h3Count: headings.filter((h) => Number(h.level) === 3 || String(h.tag).toUpperCase() === "H3").length,
      totalImgChecked,
      missingAltCount: missingAltImgs.length,
      linkedEmptyAltCount: linkedEmptyAltImgs.length,
      emptyAltCount,
      deadLinkCount,
      hiddenDeadLinksCount: Number(scanData.hiddenDeadLinksCount || 0),
      jsActionLinksCount: Number(scanData.jsActionLinksCount || 0),
      skippedHeadingCount: skipped.length
    }
  };
}
