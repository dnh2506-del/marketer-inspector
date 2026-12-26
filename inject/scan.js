(() => {
  // Runs in isolated world.
  // Never reads the full page HTML string; caps inline scripts & bg scan.
  const MAX_INLINE_SCRIPTS = 80;
  const MAX_INLINE_BYTES = 250 * 1024;
  const MAX_BG_ELEMENTS = 8000;
  const MAX_DEAD_LINKS = 100;
  const MAX_JSONLD_BLOCKS = 40;
  const MAX_JSONLD_LEN = 120 * 1024;

  // 1. Ignore WordPress admin bar elements across all scanners
  const isIgnoredAdminEl = (el) => {
    if (!el || typeof el.closest !== "function") return false;
    try {
      return Boolean(el.closest("#wpadminbar"));
    } catch {
      return false;
    }
  };

  // Clean old data-mi-id attributes
  try {
    document.querySelectorAll("[data-mi-id]").forEach((el) => {
      el.removeAttribute("data-mi-id");
    });
  } catch {
    // Ignore cleanup errors
  }

  let miSeq = 0;
  const assignMiId = (el) => {
    if (!el || !el.getAttribute) return null;
    const existing = el.getAttribute("data-mi-id");
    if (existing) return existing;
    miSeq += 1;
    const id = `mi-${miSeq}`;
    try {
      el.setAttribute("data-mi-id", id);
    } catch {
      return null;
    }
    return id;
  };

  const resolveUrl = (raw) => {
    if (!raw || typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed) return "";
    try {
      return new URL(trimmed, location.href).href;
    } catch {
      return "";
    }
  };

  const isHttpUrl = (url) => /^https?:\/\//i.test(url || "");

  const isInsideElementorInvisible = (el) => {
    if (!el || typeof el.closest !== "function") return false;
    try {
      return Boolean(el.closest(".elementor-invisible"));
    } catch {
      return false;
    }
  };

  // Accurate visibility check:
  // - Prefers el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  // - Does NOT treat Elementor scroll-reveal placeholders (.elementor-invisible) as hidden
  const isElementHidden = (el) => {
    if (!el || el.nodeType !== 1) return true;
    try {
      const inElementorInvisible = isInsideElementorInvisible(el);

      if (!inElementorInvisible && typeof el.checkVisibility === "function") {
        const visible = el.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
          contentVisibilityAuto: false
        });
        if (!visible) return true;
        const rect = el.getBoundingClientRect();
        return rect.width <= 0 || rect.height <= 0;
      }

      let cur = el;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 40) {
        if (cur.hidden) return true;
        const st = getComputedStyle(cur);
        if (st.display === "none") return true;

        const isElemInv = cur.classList && cur.classList.contains("elementor-invisible");
        const curInElemInv = isInsideElementorInvisible(cur);

        // Skip visibility:hidden and opacity:0 caused by .elementor-invisible
        if (!curInElemInv && (st.visibility === "hidden" || st.visibility === "collapse")) {
          return true;
        }
        if (!isElemInv && parseFloat(st.opacity) === 0) {
          return true;
        }
        cur = cur.parentElement;
        depth += 1;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return true;
    } catch {
      return false;
    }
    return false;
  };

  const cleanFont = (f) => (f || "").split(",")[0].replace(/['"]/g, "").trim() || "System";

  // 2. Headings (H1..H6) excluding #wpadminbar
  const headings = [];
  let firstVisibleH1El = null;
  document.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((el) => {
    if (isIgnoredAdminEl(el)) return;
    const tag = el.tagName.toUpperCase();
    const level = parseInt(tag.charAt(1), 10) || 1;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const hidden = isElementHidden(el);
    const miId = assignMiId(el);
    if (level === 1 && !hidden && !firstVisibleH1El) firstVisibleH1El = el;
    headings.push({ tag, level, text, miId, hidden });
  });

  // 3. Typography (skip #wpadminbar)
  const firstNonAdmin = (selector) => {
    const list = document.querySelectorAll(selector);
    for (let i = 0; i < list.length; i += 1) {
      if (!isIgnoredAdminEl(list[i])) return list[i];
    }
    return null;
  };

  const hTarget =
    firstVisibleH1El ||
    firstNonAdmin("h1") ||
    firstNonAdmin("h2") ||
    document.body ||
    document.documentElement;
  const bTarget = document.body || document.documentElement;
  const hStyle = hTarget ? getComputedStyle(hTarget) : { fontFamily: "", fontSize: "" };
  const bStyle = bTarget ? getComputedStyle(bTarget) : { fontFamily: "", fontSize: "" };

  const headingFont = `${cleanFont(hStyle.fontFamily)} - ${hStyle.fontSize || "-"}`;
  const bodyFont = `${cleanFont(bStyle.fontFamily)} - ${bStyle.fontSize || "-"}`;

  // 4. Meta tags
  const getMeta = (selector) => {
    const el = document.querySelector(selector);
    return el ? (el.getAttribute("content") || "").trim() : "";
  };

  const title = (document.title || "").trim();
  const description = getMeta('meta[name="description"]');
  const robots = getMeta('meta[name="robots"]');
  const googlebot = getMeta('meta[name="googlebot"]');
  const ogTitle = getMeta('meta[property="og:title"]');
  const ogDescription = getMeta('meta[property="og:description"]');
  const rawOgImage = getMeta('meta[property="og:image"]');
  const ogImageResolved = resolveUrl(rawOgImage);
  const ogImage = isHttpUrl(ogImageResolved) ? ogImageResolved : "";
  const viewport = getMeta('meta[name="viewport"]');
  const lang = (document.documentElement?.getAttribute("lang") || "").trim();

  const canonicals = [];
  document.querySelectorAll('link[rel="canonical"]').forEach((link) => {
    const href = resolveUrl(link.getAttribute("href") || "");
    if (href) canonicals.push(href);
  });

  // 5. Content & Links (subtract #wpadminbar words, skip #wpadminbar links)
  const countWords = (text) => {
    const cleaned = (text || "").trim();
    return cleaned ? cleaned.split(/\s+/).filter(Boolean).length : 0;
  };

  const bodyWords = document.body ? countWords(document.body.innerText || "") : 0;
  const adminBarEl = document.getElementById("wpadminbar");
  const adminWords = adminBarEl ? countWords(adminBarEl.innerText || "") : 0;
  const wordCount = Math.max(0, bodyWords - adminWords);

  let internalLinks = 0;
  let externalLinks = 0;
  let deadLinkCount = 0;
  let hiddenDeadLinksCount = 0;
  let jsActionLinksCount = 0;
  const deadLinks = [];
  const currentHost = location.hostname.toLowerCase();

  const isStubJsBody = (expr) => {
    const cleaned = String(expr || "")
      .replace(/^javascript\s*:/i, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "")
      .trim()
      .replace(/^[\s;]+|[\s;]+$/g, "");
    if (!cleaned) return true;
    const lower = cleaned.toLowerCase();
    if (/^(return\s+)?false$/.test(lower)) return true;
    if (/^(return\s+)?void\s*(\(\s*0\s*\)|0)$/.test(lower)) return true;
    if (/^(return|null|undefined)$/.test(lower)) return true;
    return false;
  };

  const hasRealOnclickAction = (el) => {
    if (!el || !el.hasAttribute || !el.hasAttribute("onclick")) return false;
    const body = el.getAttribute("onclick") || "";
    return !isStubJsBody(body);
  };

  const hasRealJsHrefAction = (rawHref) => {
    const afterProto = String(rawHref || "").replace(/^javascript\s*:/i, "").trim();
    let decoded = afterProto;
    try {
      decoded = decodeURIComponent(afterProto);
    } catch {
      decoded = afterProto;
    }
    if (isStubJsBody(decoded)) return false;
    return /[A-Za-z_$][\w$.]*\s*\(/.test(decoded);
  };

  document.querySelectorAll("a").forEach((a) => {
    if (isIgnoredAdminEl(a)) return;

    const hasHrefAttr = a.hasAttribute("href");
    const rawHref = hasHrefAttr ? (a.getAttribute("href") || "").trim() : "";
    const text = (a.textContent || a.getAttribute("aria-label") || a.getAttribute("title") || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);

    // Skip pure anchor destination targets (<a id="section"></a> or <a name="top"></a>)
    if (!hasHrefAttr && (a.hasAttribute("id") || a.hasAttribute("name"))) {
      return;
    }

    let deadReason = "";
    if (!hasHrefAttr) {
      const cls = String(a.className || "").toLowerCase();
      const role = String(a.getAttribute("role") || "").toLowerCase();
      const looksInteractive =
        role === "button" ||
        /\b(btn|button|cta|icon|social|share|link|nav|fb|facebook|zalo|ig|instagram|tiktok|youtube|twitter|linkedin)\b/.test(cls) ||
        a.querySelector("svg, img, i") !== null ||
        Boolean(text);
      if (looksInteractive) {
        deadReason = "thiếu href";
      } else {
        return;
      }
    } else if (rawHref === "") {
      deadReason = "href rỗng";
    } else if (rawHref === "#" || /^#+$/.test(rawHref)) {
      deadReason = 'href="#"';
    } else if (/^javascript\s*:/i.test(rawHref)) {
      deadReason = "javascript:void(0)";
    }

    if (deadReason) {
      const isJsAction =
        hasRealOnclickAction(a) ||
        (/^javascript\s*:/i.test(rawHref) && hasRealJsHrefAction(rawHref));

      if (isJsAction) {
        if (!isElementHidden(a)) {
          jsActionLinksCount += 1;
        }
        return;
      }

      if (isElementHidden(a)) {
        hiddenDeadLinksCount += 1;
        return;
      }
      deadLinkCount += 1;
      if (deadLinks.length < MAX_DEAD_LINKS) {
        const miId = assignMiId(a);
        deadLinks.push({
          miId,
          href: rawHref || "(thiếu href)",
          text: text || "(Không có chữ)",
          reason: deadReason
        });
      }
      return;
    }

    if (/^(mailto:|tel:|sms:|#)/i.test(rawHref)) return;

    try {
      const u = new URL(rawHref, location.href);
      if (!/^https?:$/i.test(u.protocol)) return;
      if (u.hostname.toLowerCase() === currentHost) {
        internalLinks += 1;
      } else {
        externalLinks += 1;
      }
    } catch {
      // Ignore malformed non-dead URL
    }
  });

  // 6. Schema JSON-LD raw blocks
  const jsonLdRaw = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((sc) => {
    if (jsonLdRaw.length >= MAX_JSONLD_BLOCKS) return;
    const raw = (sc.textContent || "").trim();
    if (raw.length <= MAX_JSONLD_LEN) {
      jsonLdRaw.push(raw);
    } else {
      jsonLdRaw.push("");
    }
  });

  // 7. Tracking script sources (capped)
  const scriptSrcSet = new Set();
  const inlineScripts = [];
  let inlineBytes = 0;

  document.querySelectorAll("script").forEach((sc) => {
    const type = (sc.getAttribute("type") || "").toLowerCase();
    if (type === "application/ld+json") return;

    const src = sc.getAttribute("src") || "";
    if (src.trim()) {
      const resolved = resolveUrl(src);
      scriptSrcSet.add(resolved || src.trim());
      return;
    }

    if (inlineScripts.length >= MAX_INLINE_SCRIPTS || inlineBytes >= MAX_INLINE_BYTES) return;
    const code = sc.textContent || "";
    if (!code.trim()) return;
    const remaining = MAX_INLINE_BYTES - inlineBytes;
    const slice = code.length > remaining ? code.slice(0, remaining) : code;
    inlineScripts.push(slice);
    inlineBytes += slice.length;
  });

  // 8. Images (og:image + <img> + CSS background-image), excluding #wpadminbar
  const parseFirstSrcset = (srcset) => {
    if (!srcset || typeof srcset !== "string") return "";
    const parts = srcset.split(",");
    for (const part of parts) {
      const candidate = part.trim().split(/\s+/)[0];
      if (candidate) return candidate;
    }
    return "";
  };

  const isSoleLinkedEmptyAlt = (imgEl) => {
    const parentLink = typeof imgEl.closest === "function" ? imgEl.closest("a") : null;
    if (!parentLink || isIgnoredAdminEl(parentLink)) return false;

    const ariaLabel = (parentLink.getAttribute("aria-label") || "").trim();
    const titleAttr = (parentLink.getAttribute("title") || "").trim();
    if (ariaLabel || titleAttr) return false;

    const linkText = (parentLink.textContent || "").replace(/\s+/g, " ").trim();
    if (linkText) return false;

    const allImgs = parentLink.querySelectorAll("img");
    let visibleImgCount = 0;
    for (let i = 0; i < allImgs.length; i += 1) {
      if (!isElementHidden(allImgs[i])) visibleImgCount += 1;
    }
    return visibleImgCount === 1 && !isElementHidden(imgEl);
  };

  const imgMap = new Map();
  const images = [];

  const registerImage = (entry) => {
    const key = entry.src;
    if (!key || !isHttpUrl(key)) return;
    if (imgMap.has(key)) {
      const existing = imgMap.get(key);
      if (entry.isOg) existing.isOg = true;
      if (entry.isDomImg) {
        existing.isDomImg = true;
        existing.altStatus = entry.altStatus;
        existing.alt = entry.alt;
        existing.linkedEmptyAlt = Boolean(existing.linkedEmptyAlt || entry.linkedEmptyAlt);
        existing.naturalWidth = entry.naturalWidth || existing.naturalWidth;
        existing.naturalHeight = entry.naturalHeight || existing.naturalHeight;
        existing.renderedWidth = entry.renderedWidth || existing.renderedWidth;
        existing.renderedHeight = entry.renderedHeight || existing.renderedHeight;
        existing.oversized = existing.oversized || entry.oversized;
        existing.isLazy = existing.isLazy || entry.isLazy;
        if (!existing.miId && entry.miId) existing.miId = entry.miId;
      }
      if (entry.isCssBg) {
        existing.isCssBg = true;
        if (!existing.renderedWidth && entry.renderedWidth) {
          existing.renderedWidth = entry.renderedWidth;
          existing.renderedHeight = entry.renderedHeight;
        }
        if (!existing.miId && entry.miId) existing.miId = entry.miId;
      }
      return;
    }
    imgMap.set(key, entry);
    images.push(entry);
  };

  if (ogImage) {
    registerImage({
      src: ogImage,
      isOg: true,
      isDomImg: false,
      isCssBg: false,
      isLazy: false,
      altStatus: "n/a",
      alt: "",
      linkedEmptyAlt: false,
      naturalWidth: 0,
      naturalHeight: 0,
      renderedWidth: 0,
      renderedHeight: 0,
      oversized: false,
      miId: null
    });
  }

  document.querySelectorAll("img").forEach((img) => {
    if (isIgnoredAdminEl(img)) return;

    const dataSrc = img.getAttribute("data-src") || img.dataset?.src || "";
    const dataLazy = img.getAttribute("data-lazy-src") || img.dataset?.lazySrc || "";
    const dataOrig = img.getAttribute("data-original") || img.dataset?.original || "";
    const firstSrcset = parseFirstSrcset(img.getAttribute("srcset") || "");
    const firstDataSrcset = parseFirstSrcset(img.getAttribute("data-srcset") || img.dataset?.srcset || "");

    const rawCandidate =
      img.currentSrc ||
      img.getAttribute("src") ||
      dataSrc ||
      dataLazy ||
      dataOrig ||
      firstSrcset ||
      firstDataSrcset ||
      "";

    let chosenRaw = rawCandidate;
    if (/^data:/i.test(chosenRaw)) {
      chosenRaw = dataSrc || dataLazy || dataOrig || firstDataSrcset || firstSrcset || "";
    }
    const resolved = resolveUrl(chosenRaw);
    if (!isHttpUrl(resolved)) return;

    const naturalWidth = img.naturalWidth || 0;
    const naturalHeight = img.naturalHeight || 0;
    const rect = img.getBoundingClientRect();
    const renderedWidth = Math.round(rect.width || 0);
    const renderedHeight = Math.round(rect.height || 0);

    // Skip loaded 1x1 tracking pixels
    if (naturalWidth > 0 && naturalWidth <= 2 && naturalHeight > 0 && naturalHeight <= 2) {
      return;
    }

    const hasAltAttr = img.hasAttribute("alt");
    const altVal = hasAltAttr ? (img.getAttribute("alt") || "").trim() : "";
    const altStatus = !hasAltAttr ? "missing" : altVal === "" ? "empty" : "ok";
    const linkedEmptyAlt = altStatus === "empty" ? isSoleLinkedEmptyAlt(img) : false;

    const isLazy =
      (img.getAttribute("loading") || "").toLowerCase() === "lazy" ||
      Boolean(dataSrc || dataLazy || dataOrig || firstDataSrcset);

    const oversized =
      naturalWidth >= 300 &&
      renderedWidth > 0 &&
      (naturalWidth > renderedWidth * 2 || (renderedHeight > 0 && naturalHeight > renderedHeight * 2));

    const miId = assignMiId(img);

    registerImage({
      src: resolved,
      isOg: false,
      isDomImg: true,
      isCssBg: false,
      isLazy,
      altStatus,
      alt: altVal.slice(0, 140),
      linkedEmptyAlt,
      naturalWidth,
      naturalHeight,
      renderedWidth,
      renderedHeight,
      oversized,
      miId
    });
  });

  // CSS background-image scan capped at 8000 elements, skipping #wpadminbar
  let bgScanTruncated = false;
  if (document.body) {
    const allEls = document.body.getElementsByTagName("*");
    const totalEls = allEls.length;
    if (totalEls > MAX_BG_ELEMENTS) bgScanTruncated = true;
    const scanLimit = Math.min(totalEls, MAX_BG_ELEMENTS);
    const urlRe = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;

    for (let i = 0; i < scanLimit; i += 1) {
      const el = allEls[i];
      if (isIgnoredAdminEl(el)) continue;
      const tag = el.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "SVG" || tag === "PATH") {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 100) continue;

      let bg = "";
      try {
        bg = getComputedStyle(el).backgroundImage || "";
      } catch {
        continue;
      }
      if (!bg || bg === "none" || !bg.includes("url(")) continue;

      urlRe.lastIndex = 0;
      let m;
      while ((m = urlRe.exec(bg)) !== null) {
        const rawUrl = (m[2] || "").trim();
        if (!rawUrl || /^data:/i.test(rawUrl)) continue;
        const resolved = resolveUrl(rawUrl);
        if (!isHttpUrl(resolved)) continue;
        const miId = assignMiId(el);
        registerImage({
          src: resolved,
          isOg: false,
          isDomImg: false,
          isCssBg: true,
          isLazy: false,
          altStatus: "n/a",
          alt: "",
          linkedEmptyAlt: false,
          naturalWidth: 0,
          naturalHeight: 0,
          renderedWidth: Math.round(rect.width),
          renderedHeight: Math.round(rect.height),
          oversized: false,
          miId
        });
      }
    }
  }

  return {
    url: location.href,
    headingFont,
    bodyFont,
    title,
    description,
    canonicals,
    canonical: canonicals[0] || "",
    robots,
    googlebot,
    ogTitle,
    ogDescription,
    ogImage,
    lang,
    viewport,
    headings,
    wordCount,
    internalLinks,
    externalLinks,
    deadLinkCount,
    hiddenDeadLinksCount,
    jsActionLinksCount,
    deadLinks,
    jsonLdRaw,
    scriptSrcs: Array.from(scriptSrcSet),
    inlineScripts,
    images,
    bgScanTruncated,
    headingsHighlighted:
      document.documentElement.dataset.miHeadingOverlay === "1" ||
      document.documentElement.classList.contains("mi-headings-on")
  };
})();
