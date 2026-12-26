import {
  extractTrackingIds,
  analyzeImageUrl,
  analyzeSchemas,
  evaluateSeoAudit,
  redactUrl,
  getCompareDeltaMeta
} from "./lib/rules.js";
import { generateMarkdownReport } from "./lib/report.js";

const HIGHLIGHT_CSS = `
  .mi-hl-item {
    outline: 2px dashed #FFE600 !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 6px #111111 !important;
  }
  .mi-heading-outline {
    outline: 2px dashed #FFE600 !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 6px #111111 !important;
  }
  .mi-hl-active {
    outline: 3px solid #FFE600 !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 7px #111111 !important;
  }
  .mi-jump-target {
    outline: 3px solid #FFE600 !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 7px #111111 !important;
  }
  #mi-heading-overlay .mi-h-pill {
    position: absolute !important;
    display: inline-block !important;
    font: 700 10px/1.2 "Segoe UI", Arial, sans-serif !important;
    padding: 1px 5px !important;
    border-radius: 4px !important;
    color: #FFFFFF !important;
    background: #B84A62 !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35) !important;
    white-space: nowrap !important;
    z-index: 2147483647 !important;
  }
  #mi-heading-overlay .mi-h-h1 { background: #C2255C !important; }
  #mi-heading-overlay .mi-h-h2 { background: #9C36B5 !important; }
  #mi-heading-overlay .mi-h-h3 { background: #3B5BDB !important; }
  #mi-heading-overlay .mi-h-h4 { background: #0B7285 !important; }
  #mi-heading-overlay .mi-h-h5 { background: #2B8A3E !important; }
  #mi-heading-overlay .mi-h-h6 { background: #5C5F66 !important; }
`;

const state = {
  tabId: null,
  tabUrl: "",
  scan: null,
  tracking: null,
  trackingError: false,
  schemas: null,
  audit: null,
  titlePx: 0,
  descPx: 0,
  previewMode: "google",
  imgFilter: "all",
  headingsHighlighted: false,
  deadDrawerOpen: false,
  pinnedPage: null,
  userThemePref: null
};

let toastTimer = null;

// ===== HELPERS =====
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

function safeHttpUrl(url) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : "";
}

function getSitePrefix(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
    const parts = host.split(".").filter(Boolean);
    const name = (parts[0] || "image").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    return name || "image";
  } catch {
    return "image";
  }
}

function shortHostPath(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const p = u.pathname === "/" ? "" : u.pathname;
    return `${u.hostname}${p}`;
  } catch {
    return rawUrl || "";
  }
}

function measureTextPx(text, font) {
  if (!text) return 0;
  try {
    const canvas = measureTextPx._canvas || (measureTextPx._canvas = document.createElement("canvas"));
    const ctx = canvas.getContext("2d");
    if (!ctx) return Math.round(text.length * 8);
    ctx.font = font;
    return Math.round(ctx.measureText(text).width);
  } catch {
    return Math.round(text.length * 8);
  }
}

function showToast(msg, type = "info", duration = 2600) {
  const el = document.getElementById("toast");
  if (!el) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  el.textContent = msg;
  el.className = "toast";
  if (type === "error") el.classList.add("error");
  if (type === "success") el.classList.add("success");
  toastTimer = setTimeout(() => {
    el.classList.add("hidden");
    toastTimer = null;
  }, duration);
}

async function copyText(text, successMsg = "Đã copy!") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, "success");
  } catch {
    showToast("Không thể truy cập clipboard.", "error");
  }
}

// ===== THEME (SYSTEM DEFAULT + STORAGE) =====
const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  const sun = document.getElementById("themeIconSun");
  const moon = document.getElementById("themeIconMoon");
  if (sun && moon) {
    sun.classList.toggle("hidden", !isDark);
    moon.classList.toggle("hidden", isDark);
  }
}

async function initTheme() {
  const res = await chrome.storage.local.get(["theme_pref"]);
  if (res.theme_pref === "dark" || res.theme_pref === "light") {
    state.userThemePref = res.theme_pref;
    applyTheme(res.theme_pref);
  } else {
    state.userThemePref = null;
    applyTheme(darkMedia.matches ? "dark" : "light");
  }
}

darkMedia.addEventListener("change", (ev) => {
  if (!state.userThemePref) {
    applyTheme(ev.matches ? "dark" : "light");
  }
});

document.getElementById("themeBtn").addEventListener("click", async () => {
  const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  const next = current === "dark" ? "light" : "dark";
  state.userThemePref = next;
  applyTheme(next);
  await chrome.storage.local.set({ theme_pref: next });
  showToast(next === "dark" ? "Đã bật Dark Mode" : "Đã bật Light Mode");
});

// ===== TABS (PERSISTED) =====
function switchTab(tabName) {
  const valid = ["overview", "audit", "images"].includes(tabName) ? tabName : "overview";
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    const isActive = btn.dataset.tab === valid;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", isActive ? "true" : "false");
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `panel-${valid}`);
  });
  const scrollArea = document.getElementById("scrollArea");
  if (scrollArea) scrollArea.scrollTop = 0;
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const tab = btn.dataset.tab;
    switchTab(tab);
    await chrome.storage.local.set({ active_tab: tab });
  });
});

async function initActiveTab() {
  const res = await chrome.storage.local.get(["active_tab"]);
  if (res.active_tab) switchTab(res.active_tab);
}

// ===== COMPACT COLOR PICKER =====
function renderColors(colors = []) {
  const box = document.getElementById("colorPalette");
  const clearBtn = document.getElementById("clearColorsBtn");
  if (!colors.length) {
    box.innerHTML = `<span class="muted">Chưa có màu nào</span>`;
    clearBtn.classList.add("hidden");
    return;
  }
  clearBtn.classList.remove("hidden");
  box.innerHTML = colors
    .filter((hex) => /^#[0-9A-Fa-f]{6}$/.test(hex))
    .map(
      (hex) => `
      <div class="swatch-dot-wrap">
        <button type="button" class="swatch-dot" data-hex="${esc(hex)}" style="background:${esc(hex)}" title="Copy ${esc(hex)}"></button>
        <button type="button" class="swatch-x" data-del="${esc(hex)}" title="Xóa ${esc(hex)}">x</button>
      </div>`
    )
    .join("");

  box.querySelectorAll("[data-hex]").forEach((el) => {
    el.addEventListener("click", () => copyText(el.dataset.hex, `Đã copy ${el.dataset.hex}`));
  });

  box.querySelectorAll("[data-del]").forEach((el) => {
    el.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const target = el.dataset.del;
      const { picked_colors = [] } = await chrome.storage.local.get(["picked_colors"]);
      const updated = picked_colors.filter((c) => c !== target);
      await chrome.storage.local.set({ picked_colors: updated });
      renderColors(updated);
      showToast(`Đã xóa màu ${target}`);
    });
  });
}

document.getElementById("clearColorsBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ picked_colors: [] });
  renderColors([]);
  showToast("Đã xóa sạch bảng màu", "success");
});

document.getElementById("pickColorBtn").addEventListener("click", async () => {
  if (!window.EyeDropper) {
    showToast("Trình duyệt không hỗ trợ EyeDropper.", "error");
    return;
  }
  try {
    const picker = new EyeDropper();
    const { sRGBHex } = await picker.open();
    const hex = sRGBHex.toUpperCase();
    const { picked_colors = [] } = await chrome.storage.local.get(["picked_colors"]);
    const updated = [hex, ...picked_colors.filter((c) => c !== hex)].slice(0, 8);
    await chrome.storage.local.set({ picked_colors: updated });
    renderColors(updated);
    await copyText(hex, `Đã hút & copy ${hex}`);
  } catch {
    // User cancelled EyeDropper
  }
});

// ===== RENDERING =====
function renderKpi() {
  const scoreEl = document.getElementById("kpiScore");
  const scoreBox = document.getElementById("kpiScoreBox");
  const headEl = document.getElementById("kpiHeadings");
  const wordsEl = document.getElementById("kpiWords");
  const linksEl = document.getElementById("kpiLinks");
  const imgsEl = document.getElementById("kpiImages");

  scoreBox.classList.remove("score-pass", "score-warn", "score-err");
  if (!state.audit || !state.scan) {
    scoreEl.textContent = "--";
    headEl.textContent = "0/0/0";
    wordsEl.textContent = "0";
    linksEl.textContent = "0/0";
    imgsEl.textContent = "0";
    return;
  }

  const s = state.audit.score;
  scoreEl.textContent = `${s}/100`;
  if (state.audit.isNoindex || s < 50) scoreBox.classList.add("score-err");
  else if (s < 80) scoreBox.classList.add("score-warn");
  else scoreBox.classList.add("score-pass");

  const st = state.audit.stats;
  headEl.textContent = `${st.h1Count}/${st.h2Count}/${st.h3Count}`;
  wordsEl.textContent = String(state.scan.wordCount || 0);
  linksEl.textContent = `${state.scan.internalLinks || 0}/${state.scan.externalLinks || 0}`;
  imgsEl.textContent = String((state.scan.images || []).length);

  const issueBadge = document.getElementById("tabIssueBadge");
  const issueCount = state.audit.issues.length;
  issueBadge.textContent = String(issueCount);
  issueBadge.classList.toggle("hidden", issueCount === 0);

  document.getElementById("tabImgBadge").textContent = String((state.scan.images || []).length);
}

function renderMeta() {
  const el = document.getElementById("metaContent");
  const scan = state.scan;
  if (!scan) return;

  const tLen = (scan.title || "").length;
  const dLen = (scan.description || "").length;
  const tClass = tLen === 0 ? "error" : tLen < 30 || state.titlePx > 580 ? "warn" : "";
  const dClass = dLen === 0 ? "error" : dLen < 70 || state.descPx > 920 ? "warn" : "";

  el.innerHTML = `
    <div class="meta-row">
      <div class="meta-k">Heading Font</div>
      <div class="meta-v"><strong>${esc(scan.headingFont)}</strong></div>
    </div>
    <div class="meta-row">
      <div class="meta-k">Body Font</div>
      <div class="meta-v">${esc(scan.bodyFont)}</div>
    </div>
    <div class="meta-row">
      <div class="meta-k">Title</div>
      <div class="meta-v">${esc(scan.title || "(Trống)")}<span class="tag-pill ${tClass}">${tLen} kt - ~${state.titlePx}px</span></div>
    </div>
    <div class="meta-row">
      <div class="meta-k">Meta Desc</div>
      <div class="meta-v">${esc(scan.description || "(Trống)")}<span class="tag-pill ${dClass}">${dLen} kt - ~${state.descPx}px</span></div>
    </div>
    <div class="meta-row">
      <div class="meta-k">Canonical</div>
      <div class="meta-v">${esc(scan.canonical || "(Thiếu)")}</div>
    </div>
    <div class="meta-row">
      <div class="meta-k">Robots</div>
      <div class="meta-v">${esc(scan.robots || "index (mặc định)")}${scan.googlebot ? ` - Googlebot: ${esc(scan.googlebot)}` : ""}</div>
    </div>
    <div class="meta-row">
      <div class="meta-k">Lang / VP</div>
      <div class="meta-v">${esc(scan.lang || "-")} - ${esc(scan.viewport ? "Có viewport" : "Thiếu viewport")}</div>
    </div>
  `;
}

function renderTracking() {
  const el = document.getElementById("trackingContent");
  const warnEl = document.getElementById("trackingWarn");
  const tr = state.tracking;
  if (!tr) return;

  const groups = [
    { label: "GA4", ids: tr.ga4, detectedOnly: false },
    { label: "Google Ads", ids: tr.gads, detectedOnly: false },
    { label: "GTM", ids: tr.gtm, detectedOnly: false },
    { label: "Meta Pixel", ids: tr.meta, detectedOnly: Boolean(tr.detectedOnly?.meta) },
    { label: "TikTok", ids: tr.tiktok, detectedOnly: Boolean(tr.detectedOnly?.tiktok) }
  ];

  const html = [];
  for (const g of groups) {
    if (g.ids && g.ids.length > 0) {
      g.ids.forEach((id) => {
        html.push(
          `<button type="button" class="track-pill on" data-copy-id="${esc(id)}" title="Bấm để copy ${esc(id)}">
            <span>${esc(g.label)}:</span>
            <span class="tid">${esc(id)}</span>
          </button>`
        );
      });
    } else if (g.detectedOnly) {
      html.push(
        `<span class="track-pill detected-only">${esc(g.label)}: Có script (chưa rõ ID)</span>`
      );
    } else {
      html.push(`<span class="track-pill">${esc(g.label)}: -</span>`);
    }
  }

  el.innerHTML = html.join("");
  el.querySelectorAll("[data-copy-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      copyText(btn.dataset.copyId, `Đã copy ID ${btn.dataset.copyId}`);
    });
  });

  if (state.trackingError) {
    warnEl.textContent = "Lưu ý: Không đọc được MAIN world trên trang này, kết quả chỉ tách từ thẻ <script>.";
    warnEl.classList.remove("hidden");
  } else {
    warnEl.classList.add("hidden");
  }
}

function renderPreview() {
  const box = document.getElementById("previewBox");
  const scan = state.scan;
  if (!scan) return;

  if (state.previewMode === "google") {
    const title = scan.title || "(Chưa có Meta Title)";
    const desc = scan.description || "(Chưa có Meta Description - Google sẽ tự trích nội dung trên trang)";
    const urlStr = shortHostPath(scan.url);
    box.innerHTML = `
      <div class="serp-url">${esc(urlStr)}</div>
      <div class="serp-title">${esc(title)}</div>
      <div class="serp-desc">${esc(desc)}</div>
    `;
  } else {
    const ogTitle = scan.ogTitle || scan.title || "(Chưa có tiêu đề)";
    const ogDesc = scan.ogDescription || scan.description || "(Chưa có mô tả chia sẻ)";
    const ogImg = safeHttpUrl(scan.ogImage);
    let host = "";
    try {
      host = new URL(scan.url).hostname;
    } catch {
      host = "";
    }
    box.innerHTML = `
      <div class="social-card">
        <div class="social-img-wrap">
          ${ogImg ? `<img src="${esc(ogImg)}" alt="og:image preview" loading="lazy" />` : `<span class="muted">Thiếu og:image</span>`}
        </div>
        <div class="social-meta">
          <div class="social-domain">${esc(host)}</div>
          <div class="social-title">${esc(ogTitle)}</div>
          <div class="social-desc">${esc(ogDesc)}</div>
        </div>
      </div>
    `;
  }
}

document.querySelectorAll(".seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.previewMode = btn.dataset.preview;
    document.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.preview === state.previewMode);
    });
    renderPreview();
  });
});

function renderAudit() {
  const audit = state.audit;
  const scan = state.scan;
  if (!audit || !scan) return;

  // Noindex red banner
  const banner = document.getElementById("noindexBanner");
  const detail = document.getElementById("noindexDetail");
  if (audit.isNoindex) {
    banner.classList.remove("hidden");
    detail.textContent = audit.cappedByNoindex
      ? `Phát hiện ở ${audit.noindexSource}. Điểm tổng bị giới hạn 40/100 (trước giới hạn: ${audit.unCappedScore}/100).`
      : `Phát hiện ở ${audit.noindexSource}. Điểm tổng tối đa bị giới hạn 40/100.`;
  } else {
    banner.classList.add("hidden");
  }

  // Score pill
  const scorePill = document.getElementById("auditScorePill");
  scorePill.textContent = `${audit.score}/100`;
  scorePill.className = "score-pill";
  if (audit.isNoindex || audit.score < 50) scorePill.classList.add("error");
  else if (audit.score < 80) scorePill.classList.add("warn");
  else scorePill.classList.add("pass");

  // 9 Checks
  const checksEl = document.getElementById("auditChecks");
  checksEl.innerHTML = audit.checks
    .map(
      (c) => `
      <div class="check-item ${esc(c.status)}" title="${esc(c.note)}">
        <span class="check-name">${esc(c.label)}</span>
        <span class="check-pts">${c.points}/${c.weight}</span>
      </div>`
    )
    .join("");

  // Issues list with "Soi tất cả (N)" & collapsible dead-links drawer
  document.getElementById("issueCountPill").textContent = String(audit.issues.length);
  const issuesEl = document.getElementById("issuesList");
  const deadLinks = Array.isArray(scan.deadLinks) ? scan.deadLinks : [];
  const allDeadMiIds = deadLinks.map((dl) => dl.miId).filter(Boolean);
  const hiddenDeadCount = Number(scan.hiddenDeadLinksCount || 0);
  const jsActionCount = Number(scan.jsActionLinksCount || 0);

  if (!audit.issues.length) {
    issuesEl.innerHTML = `<div class="muted">Không phát hiện lỗi hay cảnh báo SEO nào.</div>`;
  } else {
    issuesEl.innerHTML = audit.issues
      .map((issue, idx) => {
        const miIds = Array.isArray(issue.miIds) && issue.miIds.length
          ? issue.miIds
          : issue.miId
            ? [issue.miId]
            : [];
        const isDeadExpandable = issue.expandableType === "deadLinks" && deadLinks.length > 0;
        const btnLabel = miIds.length > 1 ? `Soi tất cả (${miIds.length})` : "Soi trên trang";

        const drawerHtml = isDeadExpandable
          ? `<div class="issue-drawer${state.deadDrawerOpen ? "" : " hidden"}" id="deadLinksDrawer">
              ${deadLinks
                .map(
                  (dl, dlIdx) => `
                  <button type="button" class="dead-row" data-dead-idx="${dlIdx}" title="${esc(dl.href)}">
                    <span class="dead-idx">${dlIdx + 1}.</span>
                    <span class="dead-text">${esc(dl.text)}</span>
                    <span class="dead-reason">${esc(dl.reason)}</span>
                  </button>`
                )
                .join("")}
            </div>`
          : "";

        return `
          <div class="issue-card ${esc(issue.severity)}">
            <div class="issue-item">
              <div class="issue-body${isDeadExpandable ? " issue-toggle" : ""}"${isDeadExpandable ? ' data-toggle-dead="1" role="button" tabindex="0"' : ""}>
                <div class="issue-title">${esc(issue.title)}</div>
                <div class="issue-detail">${esc(issue.detail)}</div>
                ${
                  isDeadExpandable
                    ? `<span class="issue-expand-hint" id="deadExpandHint">${state.deadDrawerOpen ? "Ẩn chi tiết ▲" : `Xem chi tiết (${deadLinks.length}) ▼`}</span>`
                    : ""
                }
              </div>
              ${
                miIds.length > 0
                  ? `<button type="button" class="jump-btn" data-inspect-idx="${idx}">${esc(btnLabel)}</button>`
                  : ""
              }
            </div>
            ${drawerHtml}
          </div>`;
      })
      .join("");

    issuesEl.querySelectorAll("[data-inspect-idx]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const issue = audit.issues[Number(btn.dataset.inspectIdx)];
        if (!issue) return;
        const miIds = Array.isArray(issue.miIds) && issue.miIds.length
          ? issue.miIds
          : issue.miId
            ? [issue.miId]
            : [];
        inspectGroupOnPage({
          title: issue.groupTitle || "Phần tử lỗi",
          miIds,
          startIndex: 0
        });
      });
    });

    const toggleEl = issuesEl.querySelector("[data-toggle-dead]");
    if (toggleEl) {
      const doToggle = () => {
        state.deadDrawerOpen = !state.deadDrawerOpen;
        const drawer = document.getElementById("deadLinksDrawer");
        const hint = document.getElementById("deadExpandHint");
        if (drawer) drawer.classList.toggle("hidden", !state.deadDrawerOpen);
        if (hint) {
          hint.textContent = state.deadDrawerOpen
            ? "Ẩn chi tiết ▲"
            : `Xem chi tiết (${deadLinks.length}) ▼`;
        }
      };
      toggleEl.addEventListener("click", doToggle);
      toggleEl.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          doToggle();
        }
      });
    }

    issuesEl.querySelectorAll("[data-dead-idx]").forEach((row) => {
      row.addEventListener("click", () => {
        const dlIdx = Number(row.dataset.deadIdx) || 0;
        inspectGroupOnPage({
          title: "Link chưa có URL",
          miIds: allDeadMiIds,
          startIndex: dlIdx
        });
      });
    });
  }

  if (hiddenDeadCount > 0) {
    const note = document.createElement("div");
    note.className = "hidden-dead-note";
    note.textContent = `${hiddenDeadCount} link chưa có URL đang ẩn (menu mobile, dropdown)`;
    issuesEl.appendChild(note);
  }

  if (jsActionCount > 0) {
    const jsNote = document.createElement("div");
    jsNote.className = "hidden-dead-note";
    jsNote.textContent = `${jsActionCount} nút dùng JS onclick (không có URL chuẩn SEO)`;
    issuesEl.appendChild(jsNote);
  }

  // Headings tree
  const toggleBtn = document.getElementById("toggleHeadingsBtn");
  toggleBtn.textContent = state.headingsHighlighted ? "Tắt soi Heading" : "Bật soi Heading";
  toggleBtn.classList.toggle("active", state.headingsHighlighted);

  const treeEl = document.getElementById("headingTree");
  const headings = scan.headings || [];
  const visibleHeadings = headings.filter((h) => !h.hidden);
  if (!headings.length) {
    treeEl.innerHTML = `<div class="muted">Không tìm thấy thẻ Heading (H1-H6).</div>`;
  } else {
    treeEl.innerHTML = headings
      .slice(0, 120)
      .map((h, rawIdx) => {
        const pad = Math.max(0, (h.level - 1) * 10);
        return `
          <div class="h-row" style="padding-left:${pad}px" data-h-idx="${rawIdx}" title="Bấm để soi heading trên trang">
            <span class="h-tag h${h.level}">${esc(h.tag)}</span>
            <span class="h-text">${esc(h.text || "(Trống)")}</span>
            ${h.hidden ? `<span class="h-hidden">(ẩn)</span>` : ""}
          </div>`;
      })
      .join("");
    treeEl.querySelectorAll("[data-h-idx]").forEach((row) => {
      row.addEventListener("click", async () => {
        const h = headings[Number(row.dataset.hIdx)];
        if (!h) return;
        if (h.hidden) {
          showToast("Heading này đang bị ẩn trên trang", "error");
          return;
        }
        const visIdx = Math.max(0, visibleHeadings.indexOf(h));
        await runToggleHeadings(true, visIdx);
      });
    });
  }

  // Schema summary
  const schema = state.schemas || { totalBlocks: 0, validBlocks: 0, invalidBlocks: 0, types: [], errors: [] };
  document.getElementById("schemaCountPill").textContent = String(schema.totalBlocks);
  const schemaEl = document.getElementById("schemaContent");
  if (schema.totalBlocks === 0) {
    schemaEl.innerHTML = `<div class="muted">Chưa có thẻ Schema JSON-LD nào trên trang.</div>`;
  } else {
    const typeHtml = schema.types.length
      ? `<div class="schema-tags">${schema.types.map((t) => `<span class="schema-tag">${esc(t)}</span>`).join("")}</div>`
      : `<div class="muted">Không tách được thuộc tính @type.</div>`;
    const errHtml = schema.errors
      .slice(0, 5)
      .map((e) => `<div class="schema-err">${esc(e)}</div>`)
      .join("");
    schemaEl.innerHTML = `
      <div class="muted">Hợp lệ: <strong>${schema.validBlocks}</strong> - Lỗi JSON: <strong>${schema.invalidBlocks}</strong></div>
      ${typeHtml}
      ${errHtml}
    `;
  }

  renderCompare();
}

function makeSnapshot() {
  if (!state.scan || !state.audit) return null;
  const safeUrl = redactUrl(state.scan.url);
  return {
    url: safeUrl,
    host: shortHostPath(safeUrl).slice(0, 38),
    score: state.audit.score,
    words: state.scan.wordCount || 0,
    titleLen: state.audit.stats.titleLen,
    descLen: state.audit.stats.descLen,
    h1: state.audit.stats.h1Count,
    missingAlt: state.audit.stats.missingAltCount,
    deadLinks: state.audit.stats.deadLinkCount,
    schemaCount: state.schemas?.validBlocks || 0
  };
}

function renderDelta(key, curr, prev) {
  const meta = getCompareDeltaMeta(key, curr, prev);
  if (!meta.text) return "";
  const cls =
    meta.tone === "up" ? "cmp-up" : meta.tone === "down" ? "cmp-down" : "cmp-neutral";
  return ` <span class="${cls}">${esc(meta.text)}</span>`;
}

function renderCompare() {
  const box = document.getElementById("compareContent");
  const unpinBtn = document.getElementById("unpinBtn");
  const pinBtn = document.getElementById("pinBtn");
  const pinned = state.pinnedPage;

  unpinBtn.classList.toggle("hidden", !pinned);
  pinBtn.classList.toggle("active", Boolean(pinned));

  if (!pinned) {
    box.innerHTML = `<div class="muted">Bấm "Ghim trang này", sau đó mở trang khác để so sánh chỉ số SEO.</div>`;
    return;
  }

  const curr = makeSnapshot();
  if (!curr) {
    box.innerHTML = `<div class="muted">Đã ghim: <strong>${esc(pinned.host)}</strong> (${pinned.score}/100).</div>`;
    return;
  }

  const rows = [
    ["score", "Điểm SEO", curr.score, pinned.score],
    ["words", "Số từ", curr.words, pinned.words],
    ["titleLen", "Độ dài Title", curr.titleLen, pinned.titleLen],
    ["descLen", "Độ dài Desc", curr.descLen, pinned.descLen],
    ["h1", "Số H1", curr.h1, pinned.h1],
    ["missingAlt", "Ảnh thiếu Alt", curr.missingAlt, pinned.missingAlt],
    ["deadLinks", "Link chưa có URL", curr.deadLinks, pinned.deadLinks],
    ["schemaCount", "Schema hợp lệ", curr.schemaCount, pinned.schemaCount]
  ];

  box.innerHTML = `
    <div class="muted" style="margin-bottom:4px;">Đã ghim: <strong>${esc(pinned.host)}</strong></div>
    <table class="compare-table">
      <thead>
        <tr>
          <th>Chỉ số</th>
          <th>Ghim</th>
          <th>Hiện tại</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(([key, label, curVal, pinVal]) => {
            const valClass = key === "h1" && curVal !== 1 ? ' class="cmp-down"' : "";
            return `
            <tr>
              <td>${esc(label)}</td>
              <td>${pinVal}</td>
              <td><strong${valClass}>${curVal}</strong>${renderDelta(key, curVal, pinVal)}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>
  `;
}

async function pinCurrentPage() {
  const snap = makeSnapshot();
  if (!snap) {
    showToast("Chưa có dữ liệu trang để ghim.", "error");
    return;
  }
  state.pinnedPage = snap;
  await chrome.storage.local.set({ pinned_page: snap });
  renderCompare();
  showToast("Đã ghim trang này để so sánh!", "success");
}

document.getElementById("pinBtn").addEventListener("click", pinCurrentPage);
document.getElementById("pinCurrentBtn").addEventListener("click", pinCurrentPage);
document.getElementById("unpinBtn").addEventListener("click", async () => {
  state.pinnedPage = null;
  await chrome.storage.local.remove(["pinned_page"]);
  renderCompare();
  showToast("Đã bỏ ghim trang so sánh.");
});

function imageMatchesFilter(im, filter) {
  if (filter === "all") return true;
  if (filter === "missing") return im.isDomImg && im.altStatus === "missing";
  if (filter === "empty") return im.isDomImg && im.altStatus === "empty";
  if (filter === "cssbg") return Boolean(im.isCssBg);
  if (filter === "accents") return Boolean(im.hasAccents || im.hasSpaces);
  if (filter === "oversized") return Boolean(im.oversized);
  return true;
}

function renderImages() {
  const grid = document.getElementById("imgGrid");
  const trunc = document.getElementById("bgTruncNote");
  const scan = state.scan;
  if (!scan) return;

  trunc.classList.toggle("hidden", !scan.bgScanTruncated);

  const allImages = scan.images || [];
  const filtered = allImages.filter((im) => imageMatchesFilter(im, state.imgFilter));

  if (!filtered.length) {
    grid.innerHTML = `<div class="muted" style="grid-column:1/-1;">Không có ảnh nào khớp bộ lọc này.</div>`;
    return;
  }

  const sitePrefix = getSitePrefix(scan.url);

  grid.innerHTML = filtered
    .map((im, idx) => {
      const safeUrl = safeHttpUrl(im.src);
      if (!safeUrl) return "";

      const srcLabel = im.isCssBg ? "CSS" : im.isOg && !im.isDomImg ? "OG" : im.isLazy ? "Lazy" : "IMG";
      const dimLabel =
        im.naturalWidth && im.naturalHeight
          ? `${im.naturalWidth}x${im.naturalHeight}`
          : im.renderedWidth && im.renderedHeight
            ? `~${im.renderedWidth}x${im.renderedHeight}`
            : "-";

      const badges = [];
      if (im.altStatus === "missing") badges.push(`<span class="mini-badge err">Thiếu Alt</span>`);
      else if (im.altStatus === "empty" && im.linkedEmptyAlt) badges.push(`<span class="mini-badge warn">Link alt rỗng</span>`);
      else if (im.altStatus === "empty") badges.push(`<span class="mini-badge warn">Alt rỗng</span>`);
      else if (im.altStatus === "ok") badges.push(`<span class="mini-badge ok">Alt OK</span>`);
      if (im.oversized) badges.push(`<span class="mini-badge warn">Quá khổ</span>`);
      if (im.hasAccents) badges.push(`<span class="mini-badge warn">Có dấu</span>`);
      else if (im.hasSpaces) badges.push(`<span class="mini-badge warn">Dấu cách</span>`);

      return `
        <div class="img-card">
          <button type="button" class="thumb-btn" data-dl-src="${esc(safeUrl)}" data-dl-idx="${idx + 1}" title="Bấm để tải ảnh: ${esc(im.filename || safeUrl)}">
            <img src="${esc(safeUrl)}" loading="lazy" alt="" />
            <span class="thumb-src">${srcLabel}</span>
            <span class="thumb-dim">${esc(dimLabel)}</span>
          </button>
          <div class="img-meta">
            <div class="img-badges">${badges.join("") || `<span class="mini-badge">${srcLabel}</span>`}</div>
            <div class="img-actions">
              <button type="button" class="img-act-btn" data-copy-url="${esc(safeUrl)}" title="Copy URL ảnh">Copy</button>
              ${im.miId ? `<button type="button" class="img-act-btn" data-jump-img="${esc(im.miId)}" title="Soi ảnh trên trang">Soi</button>` : ""}
            </div>
          </div>
        </div>`;
    })
    .join("");

  grid.querySelectorAll("[data-dl-src]").forEach((btn) => {
    btn.addEventListener("click", () => {
      downloadImageSafely(btn.dataset.dlSrc, sitePrefix, btn.dataset.dlIdx);
    });
  });

  grid.querySelectorAll("[data-copy-url]").forEach((btn) => {
    btn.addEventListener("click", () => copyText(btn.dataset.copyUrl, "Đã copy URL ảnh"));
  });

  grid.querySelectorAll(".thumb-btn img").forEach((imgEl) => {
    imgEl.addEventListener("error", () => {
      const btn = imgEl.closest(".thumb-btn");
      if (!btn || btn.classList.contains("img-broken")) return;
      imgEl.classList.add("hidden");
      btn.classList.add("img-broken");
      const errSpan = document.createElement("span");
      errSpan.className = "thumb-err";
      errSpan.textContent = "Không tải được ảnh xem trước";
      btn.insertBefore(errSpan, btn.firstChild);
    });
  });

  grid.querySelectorAll("[data-jump-img]").forEach((btn) => {
    btn.addEventListener("click", () => {
      inspectGroupOnPage({
        title: "Ảnh",
        miIds: [btn.dataset.jumpImg],
        startIndex: 0
      });
    });
  });
}

document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    state.imgFilter = chip.dataset.filter;
    document.querySelectorAll(".filter-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.filter === state.imgFilter);
    });
    renderImages();
  });
});

// ===== SAFE IMAGE DOWNLOAD =====
const ALLOWED_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif", "svg", "bmp", "ico"]);

function sanitizeFilename(sitePrefix, idx, rawUrl, mimeType = "") {
  let ext = "";
  if (mimeType && mimeType.startsWith("image/")) {
    const sub = mimeType.split("/")[1].split(";")[0].split("+")[0].toLowerCase();
    if (sub === "jpeg") ext = "jpg";
    else if (ALLOWED_EXTS.has(sub)) ext = sub;
  }
  if (!ext) {
    try {
      const pathname = new URL(rawUrl).pathname;
      const last = pathname.split("/").pop() || "";
      const match = last.match(/\.([a-z0-9]{2,5})$/i);
      if (match && ALLOWED_EXTS.has(match[1].toLowerCase())) {
        ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
      }
    } catch {
      ext = "";
    }
  }
  if (!ext) ext = "jpg";
  const safePrefix = String(sitePrefix || "image").replace(/[^a-z0-9_-]/gi, "-").slice(0, 32) || "image";
  const safeIdx = String(idx || 1).replace(/[^0-9]/g, "") || "1";
  return `${safePrefix}-${safeIdx}.${ext}`;
}

async function fallbackFetchImage(url, sitePrefix, idx) {
  let objectUrl = "";
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const contentType = (resp.headers.get("content-type") || "").toLowerCase();
    if (!contentType.startsWith("image/")) {
      throw new Error("Không phải dữ liệu ảnh");
    }
    const blob = await resp.blob();
    const filename = sanitizeFilename(sitePrefix, idx, url, blob.type || contentType);
    objectUrl = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();

    showToast(`Đã tải dự phòng: ${filename}`, "success");
    setTimeout(() => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }, 4000);
  } catch {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
    chrome.tabs.create({ url });
    showToast("Không tải trực tiếp được, đã mở ảnh ở tab mới.", "error", 3200);
  }
}

async function downloadImageSafely(url, sitePrefix, idx) {
  if (!safeHttpUrl(url)) {
    showToast("URL ảnh không hợp lệ.", "error");
    return;
  }

  const filename = sanitizeFilename(sitePrefix, idx, url);
  showToast("Đang tải ảnh...");

  let targetDownloadId = null;
  let settled = false;
  let timeoutId = null;
  const earlyEvents = new Map();

  const cleanup = () => {
    chrome.downloads.onChanged.removeListener(onChanged);
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  };

  const finishState = (stateCurrent) => {
    if (settled) return;
    if (stateCurrent === "complete") {
      settled = true;
      cleanup();
      showToast(`Đã tải ${filename}`, "success");
    } else if (stateCurrent === "interrupted") {
      settled = true;
      cleanup();
      showToast("Tải bị gián đoạn, đang thử cách dự phòng...");
      fallbackFetchImage(url, sitePrefix, idx);
    }
  };

  const onChanged = (delta) => {
    if (!delta || !delta.state || !delta.state.current) return;
    if (targetDownloadId === null) {
      earlyEvents.set(delta.id, delta.state.current);
      return;
    }
    if (delta.id === targetDownloadId) {
      finishState(delta.state.current);
    }
  };

  // Attach listener BEFORE calling downloads.download to never miss fast errors.
  chrome.downloads.onChanged.addListener(onChanged);

  timeoutId = setTimeout(() => {
    if (!settled) {
      settled = true;
      cleanup();
    }
  }, 20000);

  try {
    targetDownloadId = await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
      conflictAction: "uniquify"
    });

    if (earlyEvents.has(targetDownloadId)) {
      finishState(earlyEvents.get(targetDownloadId));
      return;
    }

    const items = await chrome.downloads.search({ id: targetDownloadId });
    if (items && items[0] && (items[0].state === "complete" || items[0].state === "interrupted")) {
      finishState(items[0].state);
    }
  } catch {
    settled = true;
    cleanup();
    await fallbackFetchImage(url, sitePrefix, idx);
  }
}

// ===== HIGHLIGHT & JUMP =====
async function ensureHighlightReady(tabId) {
  try {
    await chrome.scripting.removeCSS({
      target: { tabId },
      css: HIGHLIGHT_CSS
    });
  } catch {
    // CSS may not exist yet
  }
  await chrome.scripting.insertCSS({
    target: { tabId },
    css: HIGHLIGHT_CSS
  });
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["inject/highlight.js"]
  });
}

async function inspectGroupOnPage({ title = "Phần tử", miIds = [], startIndex = 0 } = {}) {
  if (!state.tabId || !Array.isArray(miIds) || !miIds.length) {
    showToast("Trang đã thay đổi, bấm Quét lại", "error");
    return;
  }
  try {
    await ensureHighlightReady(state.tabId);
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId },
      func: (payload) => {
        if (!globalThis.__miHighlight || typeof globalThis.__miHighlight.inspectGroup !== "function") {
          return { found: 0 };
        }
        return globalThis.__miHighlight.inspectGroup(payload);
      },
      args: [{ title, miIds, startIndex }]
    });

    if (!result || !result.found) {
      showToast("Trang đã thay đổi, bấm Quét lại", "error");
      return;
    }
    window.close();
  } catch {
    showToast("Không thể soi phần tử trên trang này.", "error");
  }
}

async function runToggleHeadings(enable, startIndex = 0) {
  if (!state.tabId) return;
  try {
    await ensureHighlightReady(state.tabId);
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId },
      func: (en, idx) => {
        if (!globalThis.__miHighlight || typeof globalThis.__miHighlight.toggleHeadings !== "function") {
          return { active: false, found: 0 };
        }
        return globalThis.__miHighlight.toggleHeadings(en, idx);
      },
      args: [enable, startIndex]
    });

    state.headingsHighlighted = Boolean(result?.active);
    const btn = document.getElementById("toggleHeadingsBtn");
    btn.textContent = state.headingsHighlighted ? "Tắt soi Heading" : "Bật soi Heading";
    btn.classList.toggle("active", state.headingsHighlighted);

    if (enable) {
      if (result && result.found > 0) {
        window.close();
      } else {
        showToast("Không có Heading hiển thị trên trang này.", "error");
      }
    } else {
      showToast("Đã tắt soi Heading");
    }
  } catch {
    showToast("Không thể bật soi Heading trên trang này.", "error");
  }
}

document.getElementById("toggleHeadingsBtn").addEventListener("click", () => {
  runToggleHeadings(!state.headingsHighlighted, 0);
});

// ===== EXPORT MARKDOWN & COPY SEO =====
document.getElementById("copySeoBtn").addEventListener("click", () => {
  if (!state.scan || !state.audit || !state.tracking) {
    showToast("Chưa có dữ liệu để copy.", "error");
    return;
  }
  const s = state.scan;
  const tr = state.tracking;
  const summary =
    `URL: ${s.url}\n` +
    `Điểm SEO: ${state.audit.score}/100${state.audit.isNoindex ? " (NOINDEX)" : ""}\n` +
    `Heading Font: ${s.headingFont}\n` +
    `Body Font: ${s.bodyFont}\n` +
    `Title (${(s.title || "").length} kt, ~${state.titlePx}px): ${s.title}\n` +
    `Meta Desc (${(s.description || "").length} kt, ~${state.descPx}px): ${s.description || "(Trống)"}\n` +
    `Canonical: ${s.canonical || "(Thiếu)"}\n` +
    `H1/H2/H3: ${state.audit.stats.h1Count}/${state.audit.stats.h2Count}/${state.audit.stats.h3Count}\n` +
    `Tracking: GA4 [${tr.ga4.join(", ") || "-"}] | Ads [${tr.gads.join(", ") || "-"}] | GTM [${tr.gtm.join(", ") || "-"}] | Meta [${tr.meta.join(", ") || "-"}] | TikTok [${tr.tiktok.join(", ") || "-"}]`;
  copyText(summary, "Đã copy tóm tắt SEO!");
});

document.getElementById("exportMdBtn").addEventListener("click", async () => {
  if (!state.scan || !state.audit || !state.tracking) {
    showToast("Chưa có dữ liệu để xuất .md.", "error");
    return;
  }
  const md = generateMarkdownReport({
    scan: state.scan,
    tracking: state.tracking,
    audit: state.audit,
    schemas: state.schemas,
    titlePx: state.titlePx,
    descPx: state.descPx
  });

  const prefix = getSitePrefix(state.scan.url);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `seo-report-${prefix}-${dateStamp}.md`;

  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);

  try {
    await chrome.downloads.download({
      url: blobUrl,
      filename,
      saveAs: false,
      conflictAction: "uniquify"
    });
    showToast(`Đã xuất ${filename}`, "success");
  } catch {
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Đã xuất ${filename}`, "success");
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  }
});

// ===== SCAN ACTIVE TAB (WITH ERROR ISOLATION) =====
async function scanActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:\/\//i.test(tab.url || "")) {
    state.tabId = null;
    state.scan = null;
    state.audit = null;
    state.tracking = null;
    renderKpi();
    document.getElementById("metaContent").innerHTML = `<div class="muted">Chỉ quét được trên trang web http/https.</div>`;
    document.getElementById("trackingContent").innerHTML = `<div class="muted">Không hỗ trợ trang hệ thống.</div>`;
    document.getElementById("previewBox").innerHTML = `<div class="muted">Không có dữ liệu mô phỏng.</div>`;
    document.getElementById("auditChecks").innerHTML = `<div class="muted">Không hỗ trợ trang hệ thống.</div>`;
    document.getElementById("issuesList").innerHTML = `<div class="muted">Không hỗ trợ trang hệ thống.</div>`;
    document.getElementById("headingTree").innerHTML = `<div class="muted">Không hỗ trợ trang hệ thống.</div>`;
    document.getElementById("schemaContent").innerHTML = `<div class="muted">Không hỗ trợ trang hệ thống.</div>`;
    document.getElementById("imgGrid").innerHTML = `<div class="muted" style="grid-column:1/-1;">Không có ảnh trên trang này.</div>`;
    return;
  }

  state.tabId = tab.id;
  state.tabUrl = tab.url;

  // 1. Scan DOM in isolated world (isolated try/catch)
  let scanResult = null;
  try {
    const [scanRes] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["inject/scan.js"]
    });
    scanResult = scanRes?.result || null;
  } catch {
    scanResult = null;
  }

  if (!scanResult) {
    showToast("Không thể đọc nội dung trang này.", "error");
    document.getElementById("metaContent").innerHTML = `<div class="muted">Không thể quét trang hiện tại.</div>`;
    return;
  }

  // 2. Scan Tracking IDs in MAIN world (separate try/catch so errors never break popup)
  let mainWorldIds = {};
  state.trackingError = false;
  try {
    const [trackRes] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      files: ["inject/tracking.js"]
    });
    mainWorldIds = trackRes?.result || {};
  } catch {
    state.trackingError = true;
    mainWorldIds = {};
  }

  // Enrich images with SEO filename analysis
  scanResult.images = (scanResult.images || []).map((im) => ({
    ...im,
    ...analyzeImageUrl(im.src)
  }));

  state.scan = scanResult;
  state.headingsHighlighted = Boolean(scanResult.headingsHighlighted);
  state.titlePx = measureTextPx(scanResult.title || "", "20px Arial");
  state.descPx = measureTextPx(scanResult.description || "", "14px Arial");
  state.tracking = extractTrackingIds({
    mainWorld: mainWorldIds,
    scriptSrcs: scanResult.scriptSrcs || [],
    inlineScripts: scanResult.inlineScripts || []
  });
  state.schemas = analyzeSchemas(scanResult.jsonLdRaw || []);
  state.audit = evaluateSeoAudit(scanResult, {
    titlePx: state.titlePx,
    descPx: state.descPx,
    schemas: state.schemas
  });

  renderKpi();
  renderMeta();
  renderTracking();
  renderPreview();
  renderAudit();
  renderImages();
}

document.getElementById("rescanBtn").addEventListener("click", async () => {
  await scanActiveTab();
  if (state.scan) showToast("Đã quét lại trang!", "success");
});

// ===== BOOT =====
(async function boot() {
  await Promise.all([initTheme(), initActiveTab()]);
  const stored = await chrome.storage.local.get(["picked_colors", "pinned_page"]);
  renderColors(Array.isArray(stored.picked_colors) ? stored.picked_colors : []);
  state.pinnedPage = stored.pinned_page || null;
  renderCompare();
  await scanActiveTab();
})();
