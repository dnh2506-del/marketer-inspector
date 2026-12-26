(() => {
  // Runs in isolated world. Registers helpers on globalThis.__miHighlight.
  // Never mutates `position` on target page elements.
  const OVERLAY_ID = "mi-heading-overlay";
  const HOST_ID = "mi-floating-bar-host";

  const getState = () => {
    if (!globalThis.__miHighlightState) {
      globalThis.__miHighlightState = {
        elements: [],
        activeIndex: 0,
        title: "",
        keydownHandler: null,
        resizeHandler: null,
        scrollHandler: null,
        barResizeHandler: null,
        repositionTimer: null,
        repositionRaf: null,
        headingsMode: false
      };
    }
    return globalThis.__miHighlightState;
  };

  const isIgnoredAdminEl = (el) => {
    if (!el || typeof el.closest !== "function") return false;
    try {
      return Boolean(el.closest("#wpadminbar"));
    } catch {
      return false;
    }
  };

  const isInsideElementorInvisible = (el) => {
    if (!el || typeof el.closest !== "function") return false;
    try {
      return Boolean(el.closest(".elementor-invisible"));
    } catch {
      return false;
    }
  };

  const isElementHidden = (el) => {
    if (!el || el.nodeType !== 1 || !el.isConnected) return true;
    try {
      const inElemInv = isInsideElementorInvisible(el);
      if (!inElemInv && typeof el.checkVisibility === "function") {
        const vis = el.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
          contentVisibilityAuto: false
        });
        if (!vis) return true;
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
      return rect.width <= 0 || rect.height <= 0;
    } catch {
      return false;
    }
  };

  const isEditableTarget = (target) => {
    const check = (el) => {
      if (!el || el.nodeType !== 1) return false;
      const tag = (el.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (el.isContentEditable) return true;
      const ce = el.getAttribute && el.getAttribute("contenteditable");
      if (ce !== null && ce !== undefined && ce !== "false") return true;
      if (typeof el.closest === "function" && el.closest('[contenteditable=""], [contenteditable="true"]')) {
        return true;
      }
      return false;
    };
    return check(target) || check(document.activeElement);
  };

  const removeOverlay = () => {
    const old = document.getElementById(OVERLAY_ID);
    if (old) old.remove();
  };

  const removeFloatingBar = () => {
    const old = document.getElementById(HOST_ID);
    if (old) old.remove();
  };

  const renderHeadingOverlay = (elements) => {
    removeOverlay();
    const layer = document.createElement("div");
    layer.id = OVERLAY_ID;
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText =
      "position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;z-index:2147483646;";

    const scrollX = window.scrollX || document.documentElement.scrollLeft || 0;
    const scrollY = window.scrollY || document.documentElement.scrollTop || 0;

    elements.forEach((el) => {
      if (!el || !el.isConnected) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;

      const tag = el.tagName.toUpperCase();
      el.classList.add("mi-heading-outline");
      el.setAttribute("data-mi-htag", tag);

      const pill = document.createElement("span");
      pill.className = `mi-h-pill mi-h-${tag.toLowerCase()}`;
      pill.textContent = tag;
      pill.style.left = `${Math.max(0, Math.round(rect.left + scrollX))}px`;
      pill.style.top = `${Math.max(0, Math.round(rect.top + scrollY - 14))}px`;
      layer.appendChild(pill);
    });

    (document.body || document.documentElement).appendChild(layer);
  };

  const BAR_CSS = `
    :host {
      all: initial;
      position: fixed;
      z-index: 2147483647;
      display: block;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    }
    .bar {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 999px;
      background: rgba(36, 23, 27, 0.96);
      color: #F5E6EA;
      border: 1.5px solid #D48B96;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38);
      font-size: 12px;
      line-height: 1.2;
      user-select: none;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #E09BA5;
      flex-shrink: 0;
    }
    .label {
      font-weight: 700;
      color: #FFFDF7;
      padding: 0 4px 0 2px;
      white-space: nowrap;
      max-width: 210px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sep {
      width: 1px;
      height: 16px;
      background: rgba(245, 230, 234, 0.22);
      flex-shrink: 0;
    }
    button {
      all: unset;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 4px 9px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.12s ease, transform 0.08s ease;
    }
    button.nav {
      background: rgba(212, 139, 150, 0.2);
      color: #F5E6EA;
      border: 1px solid rgba(212, 139, 150, 0.45);
    }
    button.nav:hover {
      background: #D48B96;
      color: #1F1518;
    }
    button.close {
      background: #9D2433;
      color: #FFFFFF;
      border: 1px solid #E5A0A6;
    }
    button.close:hover {
      background: #BE2E40;
    }
    button:active {
      transform: scale(0.95);
    }
  `;

  const EDGE_OFFSET = 16;
  const COLLIDE_PAD = 16;

  const rectsOverlap = (a, b) => {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  };

  const applyCorner = (host, corner) => {
    if (!host || !host.style) return;
    if (corner === "bottom-right") {
      host.style.left = "auto";
      host.style.right = `${EDGE_OFFSET}px`;
      host.style.top = "auto";
      host.style.bottom = `${EDGE_OFFSET}px`;
    } else if (corner === "top-right") {
      host.style.left = "auto";
      host.style.right = `${EDGE_OFFSET}px`;
      host.style.top = `${EDGE_OFFSET}px`;
      host.style.bottom = "auto";
    } else {
      corner = "bottom-left";
      host.style.left = `${EDGE_OFFSET}px`;
      host.style.right = "auto";
      host.style.top = "auto";
      host.style.bottom = `${EDGE_OFFSET}px`;
    }
    host.dataset.miCorner = corner;
  };

  // Compute overlap strictly against hypothetical corner rects (real bar size),
  // NEVER against the bar's current screen position, to avoid flip-flopping.
  const repositionMiniBar = (activeEl) => {
    const host = document.getElementById(HOST_ID);
    if (!host || !host.shadowRoot) return null;

    const bar = host.shadowRoot.querySelector(".bar");
    const barW = (bar && bar.offsetWidth) || host.offsetWidth || 280;
    const barH = (bar && bar.offsetHeight) || host.offsetHeight || 38;

    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 720;

    if (!activeEl || !activeEl.isConnected || typeof activeEl.getBoundingClientRect !== "function") {
      applyCorner(host, "bottom-left");
      return "bottom-left";
    }

    const r = activeEl.getBoundingClientRect();
    const targetRect = {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom
    };

    const makeCornerZone = (left, top) => ({
      left: left - COLLIDE_PAD,
      top: top - COLLIDE_PAD,
      right: left + barW + COLLIDE_PAD,
      bottom: top + barH + COLLIDE_PAD
    });

    const bottomLeftZone = makeCornerZone(EDGE_OFFSET, vh - EDGE_OFFSET - barH);
    const bottomRightZone = makeCornerZone(vw - EDGE_OFFSET - barW, vh - EDGE_OFFSET - barH);
    const topRightZone = makeCornerZone(vw - EDGE_OFFSET - barW, EDGE_OFFSET);

    let chosen = "bottom-left";
    if (!rectsOverlap(targetRect, bottomLeftZone)) {
      chosen = "bottom-left";
    } else if (!rectsOverlap(targetRect, bottomRightZone)) {
      chosen = "bottom-right";
    } else if (!rectsOverlap(targetRect, topRightZone)) {
      chosen = "top-right";
    } else {
      // All 3 corners overlapped (very large element) -> keep bottom-left
      chosen = "bottom-left";
    }

    applyCorner(host, chosen);
    return chosen;
  };

  const scheduleReposition = (activeEl) => {
    const st = getState();
    repositionMiniBar(activeEl);
    if (st.repositionTimer) {
      clearTimeout(st.repositionTimer);
      st.repositionTimer = null;
    }
    st.repositionTimer = setTimeout(() => {
      st.repositionTimer = null;
      const cur = getState();
      repositionMiniBar(cur.elements[cur.activeIndex]);
    }, 300);
  };

  const updateBarLabel = () => {
    const host = document.getElementById(HOST_ID);
    if (!host || !host.shadowRoot) return;
    const lbl = host.shadowRoot.querySelector(".label");
    const st = getState();
    if (lbl) {
      lbl.textContent = `${st.title} (${st.activeIndex + 1}/${st.elements.length})`;
    }
  };

  const applyActiveHighlight = (shouldScroll = true) => {
    const st = getState();
    st.elements.forEach((el, idx) => {
      if (!el || !el.isConnected) return;
      el.classList.add("mi-hl-item");
      el.classList.toggle("mi-hl-active", idx === st.activeIndex);
    });
    const activeEl = st.elements[st.activeIndex];
    if (activeEl && activeEl.isConnected && shouldScroll) {
      try {
        activeEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      } catch {
        try {
          activeEl.scrollIntoView(true);
        } catch {
          // Ignore scroll errors
        }
      }
    }
    updateBarLabel();
    scheduleReposition(activeEl);
  };

  const stepActive = (delta) => {
    const st = getState();
    const len = st.elements.length;
    if (len < 2) return;
    for (let tries = 0; tries < len; tries += 1) {
      st.activeIndex = (st.activeIndex + delta + len) % len;
      if (st.elements[st.activeIndex] && st.elements[st.activeIndex].isConnected) {
        break;
      }
    }
    applyActiveHighlight(true);
  };

  const clearAll = () => {
    const st = getState();

    // Remove classes from direct element references first
    if (Array.isArray(st.elements)) {
      st.elements.forEach((el) => {
        if (!el || !el.classList) return;
        el.classList.remove("mi-hl-active", "mi-hl-item", "mi-heading-outline", "mi-jump-target");
        if (el.removeAttribute) el.removeAttribute("data-mi-htag");
      });
    }

    // Defensive document sweep
    document.querySelectorAll(".mi-hl-active, .mi-hl-item, .mi-heading-outline, .mi-jump-target").forEach((el) => {
      el.classList.remove("mi-hl-active", "mi-hl-item", "mi-heading-outline", "mi-jump-target");
      if (el.removeAttribute) el.removeAttribute("data-mi-htag");
    });

    document.documentElement.classList.remove("mi-headings-on");
    delete document.documentElement.dataset.miHeadingOverlay;
    removeOverlay();
    removeFloatingBar();

    if (st.repositionTimer) {
      clearTimeout(st.repositionTimer);
      st.repositionTimer = null;
    }
    if (st.repositionRaf) {
      cancelAnimationFrame(st.repositionRaf);
      st.repositionRaf = null;
    }
    if (st.keydownHandler) {
      window.removeEventListener("keydown", st.keydownHandler, true);
      st.keydownHandler = null;
    }
    if (st.resizeHandler) {
      window.removeEventListener("resize", st.resizeHandler);
      st.resizeHandler = null;
    }
    if (st.scrollHandler) {
      window.removeEventListener("scroll", st.scrollHandler, true);
      st.scrollHandler = null;
    }
    if (st.barResizeHandler) {
      window.removeEventListener("resize", st.barResizeHandler);
      st.barResizeHandler = null;
    }

    st.elements = [];
    st.activeIndex = 0;
    st.title = "";
    st.headingsMode = false;

    return { cleared: true };
  };

  const mountFloatingBar = () => {
    removeFloatingBar();
    const st = getState();
    const host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "all:initial;position:fixed;left:16px;bottom:16px;z-index:2147483647;";

    const shadow = host.attachShadow({ mode: "open" });
    const styleEl = document.createElement("style");
    styleEl.textContent = BAR_CSS;
    shadow.appendChild(styleEl);

    const bar = document.createElement("div");
    bar.className = "bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Thanh điều hướng soi lỗi Marketer Inspector");

    const dot = document.createElement("span");
    dot.className = "dot";
    bar.appendChild(dot);

    const label = document.createElement("span");
    label.className = "label";
    label.textContent = `${st.title} (${st.activeIndex + 1}/${st.elements.length})`;
    bar.appendChild(label);

    if (st.elements.length >= 2) {
      const sep1 = document.createElement("span");
      sep1.className = "sep";
      bar.appendChild(sep1);

      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "nav";
      prevBtn.setAttribute("data-action", "prev");
      prevBtn.textContent = "< Trước";
      prevBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        stepActive(-1);
      });
      bar.appendChild(prevBtn);

      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "nav";
      nextBtn.setAttribute("data-action", "next");
      nextBtn.textContent = "Sau >";
      nextBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        stepActive(1);
      });
      bar.appendChild(nextBtn);
    }

    const sep2 = document.createElement("span");
    sep2.className = "sep";
    bar.appendChild(sep2);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "close";
    closeBtn.setAttribute("data-action", "close");
    closeBtn.textContent = "Tắt khung ×";
    closeBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      clearAll();
    });
    bar.appendChild(closeBtn);

    shadow.appendChild(bar);
    applyCorner(host, "bottom-left");
    document.documentElement.appendChild(host);

    const onViewportChange = () => {
      const cur = getState();
      if (cur.repositionRaf) return;
      cur.repositionRaf = requestAnimationFrame(() => {
        const latest = getState();
        latest.repositionRaf = null;
        repositionMiniBar(latest.elements[latest.activeIndex]);
      });
    };
    st.scrollHandler = onViewportChange;
    st.barResizeHandler = onViewportChange;
    window.addEventListener("scroll", onViewportChange, { capture: true, passive: true });
    window.addEventListener("resize", onViewportChange, { passive: true });

    const onKeyDown = (ev) => {
      if (isEditableTarget(ev.target)) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        clearAll();
      } else if (ev.key === "ArrowLeft") {
        if (getState().elements.length >= 2) {
          ev.preventDefault();
          stepActive(-1);
        }
      } else if (ev.key === "ArrowRight") {
        if (getState().elements.length >= 2) {
          ev.preventDefault();
          stepActive(1);
        }
      }
    };
    st.keydownHandler = onKeyDown;
    window.addEventListener("keydown", onKeyDown, true);
  };

  const resolveUniqueVisibleElements = (miIds) => {
    const seen = new Set();
    const out = [];
    const list = Array.isArray(miIds) ? miIds : [];
    for (let i = 0; i < list.length; i += 1) {
      const id = list[i];
      if (!id || typeof id !== "string") continue;
      const safeId =
        typeof CSS !== "undefined" && CSS.escape
          ? CSS.escape(id)
          : id.replace(/[^a-zA-Z0-9_-]/g, "");
      const el = document.querySelector(`[data-mi-id="${safeId}"]`);
      if (!el || seen.has(el) || isElementHidden(el)) continue;
      seen.add(el);
      out.push(el);
    }
    return out;
  };

  const inspectGroup = ({ title = "Phần tử", miIds = [], startIndex = 0 } = {}) => {
    clearAll();
    const elements = resolveUniqueVisibleElements(miIds);
    if (!elements.length) return { found: 0 };

    const st = getState();
    st.elements = elements;
    st.title = String(title || "Phần tử");
    st.activeIndex = Math.max(0, Math.min(elements.length - 1, Number(startIndex) || 0));
    st.headingsMode = false;

    mountFloatingBar();
    applyActiveHighlight(true);

    return { found: elements.length, activeIndex: st.activeIndex };
  };

  const toggleHeadings = (enable, startIndex = 0) => {
    const currentlyOn =
      document.documentElement.dataset.miHeadingOverlay === "1" ||
      document.documentElement.classList.contains("mi-headings-on");
    const shouldEnable = typeof enable === "boolean" ? enable : !currentlyOn;

    if (!shouldEnable) {
      clearAll();
      return { active: false, found: 0 };
    }

    const elements = [];
    document.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((el) => {
      if (isIgnoredAdminEl(el)) return;
      if (isElementHidden(el)) return;
      elements.push(el);
    });

    if (!elements.length) {
      clearAll();
      return { active: false, found: 0 };
    }

    clearAll();
    const st = getState();
    st.elements = elements;
    st.title = "Heading";
    st.activeIndex = Math.max(0, Math.min(elements.length - 1, Number(startIndex) || 0));
    st.headingsMode = true;

    document.documentElement.classList.add("mi-headings-on");
    document.documentElement.dataset.miHeadingOverlay = "1";

    renderHeadingOverlay(elements);
    mountFloatingBar();
    applyActiveHighlight(true);

    const onResize = () => {
      if (getState().headingsMode && document.documentElement.dataset.miHeadingOverlay === "1") {
        renderHeadingOverlay(getState().elements);
      }
    };
    st.resizeHandler = onResize;
    window.addEventListener("resize", onResize, { passive: true });

    return { active: true, found: elements.length, activeIndex: st.activeIndex };
  };

  const jumpTo = (miId) => {
    return inspectGroup({ title: "Phần tử", miIds: miId ? [miId] : [], startIndex: 0 });
  };

  const isHeadingsOn = () =>
    document.documentElement.dataset.miHeadingOverlay === "1" ||
    document.documentElement.classList.contains("mi-headings-on");

  globalThis.__miHighlight = {
    inspectGroup,
    jumpTo,
    toggleHeadings,
    clearAll,
    isHeadingsOn,
    repositionMiniBar
  };
})();
