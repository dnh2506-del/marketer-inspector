(() => {
  // Runs in world: "MAIN".
  // MUST return ONLY arrays of string IDs (never raw dataLayer/fbq/ttq objects).
  const GA4_RE = /(?<![A-Za-z0-9-])(G-[A-Z0-9]{8,12})(?![A-Za-z0-9-])/g;
  const GADS_RE = /(?<![A-Za-z0-9-])(AW-[0-9]{8,12})(?![A-Za-z0-9-])/g;
  const GTM_RE = /(?<![A-Za-z0-9-])(GTM-[A-Z0-9]{5,10})(?![A-Za-z0-9-])/g;
  const META_EXACT_RE = /^\d{8,20}$/;
  const TIKTOK_EXACT_RE = /^[A-Za-z0-9]{8,36}$/;

  const ga4 = new Set();
  const gads = new Set();
  const gtm = new Set();
  const meta = new Set();
  const tiktok = new Set();

  const collectGoogleFromString = (str) => {
    if (typeof str !== "string" || !str) return;
    let m;
    GA4_RE.lastIndex = 0;
    while ((m = GA4_RE.exec(str)) !== null) {
      if (m[1]) ga4.add(m[1]);
    }
    GADS_RE.lastIndex = 0;
    while ((m = GADS_RE.exec(str)) !== null) {
      if (m[1]) gads.add(m[1]);
    }
    GTM_RE.lastIndex = 0;
    while ((m = GTM_RE.exec(str)) !== null) {
      if (m[1]) gtm.add(m[1]);
    }
  };

  const addMeta = (val) => {
    if (typeof val === "number") val = String(val);
    if (typeof val === "string") {
      const s = val.trim();
      if (META_EXACT_RE.test(s)) meta.add(s);
    }
  };

  const addTiktok = (val) => {
    if (typeof val === "string") {
      const s = val.trim();
      if (TIKTOK_EXACT_RE.test(s)) tiktok.add(s);
    }
  };

  // 1. window.google_tag_manager keys
  try {
    const gtmObj = window.google_tag_manager;
    if (gtmObj && typeof gtmObj === "object") {
      const keys = Object.keys(gtmObj);
      for (let i = 0; i < keys.length && i < 200; i += 1) {
        collectGoogleFromString(keys[i]);
      }
    }
  } catch {
    // Ignore inaccessible property
  }

  // 2. window.dataLayer entries (capped safely at 500)
  try {
    const dl = window.dataLayer;
    if (Array.isArray(dl)) {
      const limit = Math.min(dl.length, 500);
      const idFields = ["send_to", "measurement_id", "containerId", "gtm_container_id", "trackingId"];
      for (let i = 0; i < limit; i += 1) {
        const item = dl[i];
        if (!item) continue;
        // gtag('config', 'G-...') pushes an Arguments object or array-like
        if (typeof item === "object" && typeof item.length === "number") {
          if (item[0] === "config" || item[0] === "event") {
            const val = item[1];
            if (typeof val === "string") collectGoogleFromString(val);
            const params = item[2];
            if (params && typeof params === "object") {
              for (const field of idFields) {
                const fVal = params[field];
                if (typeof fVal === "string") collectGoogleFromString(fVal);
                else if (Array.isArray(fVal)) {
                  fVal.forEach((entry) => collectGoogleFromString(entry));
                }
              }
            }
          }
          continue;
        }
        if (typeof item === "object") {
          for (const field of idFields) {
            const fVal = item[field];
            if (typeof fVal === "string") collectGoogleFromString(fVal);
            else if (Array.isArray(fVal)) {
              fVal.forEach((entry) => collectGoogleFromString(entry));
            }
          }
          if (typeof item.gtm === "object" && item.gtm && typeof item.gtm.uniqueEventId === "number") {
            // Skip numeric noise
          }
        }
      }
    }
  } catch {
    // Ignore dataLayer read errors
  }

  // 3. window.fbq
  try {
    const fbq = window.fbq;
    if (fbq) {
      if (fbq._pixelById && typeof fbq._pixelById === "object") {
        Object.keys(fbq._pixelById).forEach(addMeta);
      }
      if (typeof fbq.getState === "function") {
        const state = fbq.getState();
        if (state && Array.isArray(state.pixels)) {
          state.pixels.forEach((p) => {
            if (p && p.id) addMeta(p.id);
          });
        }
      }
      if (Array.isArray(fbq.queue)) {
        const qLimit = Math.min(fbq.queue.length, 200);
        for (let i = 0; i < qLimit; i += 1) {
          const entry = fbq.queue[i];
          if (entry && entry[0] === "init" && entry[1]) addMeta(entry[1]);
        }
      }
    }
  } catch {
    // Ignore fbq errors
  }

  // 4. window.ttq
  try {
    const ttq = window.ttq;
    if (ttq) {
      if (ttq._i && typeof ttq._i === "object") {
        Object.keys(ttq._i).forEach(addTiktok);
      }
      if (ttq.instances && typeof ttq.instances === "object") {
        Object.keys(ttq.instances).forEach(addTiktok);
      }
      if (Array.isArray(ttq._q)) {
        const qLimit = Math.min(ttq._q.length, 200);
        for (let i = 0; i < qLimit; i += 1) {
          const entry = ttq._q[i];
          if (entry && entry[0] === "load" && entry[1]) addTiktok(entry[1]);
        }
      }
    }
  } catch {
    // Ignore ttq errors
  }

  return {
    ga4: Array.from(ga4).sort(),
    gads: Array.from(gads).sort(),
    gtm: Array.from(gtm).sort(),
    meta: Array.from(meta).sort(),
    tiktok: Array.from(tiktok).sort()
  };
})();
