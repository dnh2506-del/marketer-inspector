let lastSeoReport = "";

const SVG_CHECK = `<svg class="ico-sm" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`;

function getSitePrefix(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
    const parts = host.split(".").filter(Boolean);
    if (!parts.length) return "image";
    const name = parts[0].replace(/[^a-z0-9-]+/g, "-");
    return name || "image";
  } catch {
    return "image";
  }
}

function setStatus(id, text, withCheck = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = withCheck ? `${SVG_CHECK}<span>${text}</span>` : text;
}

// ===== 1. COLOR PICKER =====
function renderColors(colors) {
  const box = document.getElementById("colorPalette");
  const clearBtn = document.getElementById("clearColorsBtn");
  if (!colors.length) {
    box.classList.add("hidden");
    clearBtn.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  box.classList.remove("hidden");
  clearBtn.classList.remove("hidden");

  box.innerHTML = colors
    .map(
      (hex) => `
      <div class="swatch-item">
        <button type="button" class="swatch-del" data-del="${hex}" title="Xóa ${hex}">×</button>
        <div class="swatch-circle" data-hex="${hex}" style="background:${hex}" title="Bấm để copy ${hex}"></div>
        <span class="swatch-hex" data-hex="${hex}">${hex}</span>
      </div>`
    )
    .join("");

  box.querySelectorAll("[data-hex]").forEach((el) => {
    el.addEventListener("click", async () => {
      await navigator.clipboard.writeText(el.dataset.hex);
      setStatus("colorStatus", `Đã copy ${el.dataset.hex}`, true);
    });
  });

  box.querySelectorAll(".swatch-del").forEach((el) => {
    el.addEventListener("click", async () => {
      const target = el.dataset.del;
      const { picked_colors = [] } = await chrome.storage.local.get(["picked_colors"]);
      const updated = picked_colors.filter((c) => c !== target);
      await chrome.storage.local.set({ picked_colors: updated });
      renderColors(updated);
      setStatus("colorStatus", `Đã xóa ${target}`);
    });
  });
}

chrome.storage.local.get(["picked_colors"], (res) => {
  if (Array.isArray(res.picked_colors) && res.picked_colors.length) {
    renderColors(res.picked_colors);
  }
});

document.getElementById("clearColorsBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ picked_colors: [] });
  renderColors([]);
  setStatus("colorStatus", "Đã xóa sạch bảng màu!", true);
});

document.getElementById("pickColorBtn").addEventListener("click", async () => {
  if (!window.EyeDropper) {
    setStatus("colorStatus", "Trình duyệt không hỗ trợ EyeDropper.");
    return;
  }
  try {
    const picker = new EyeDropper();
    const { sRGBHex } = await picker.open();
    const hex = sRGBHex.toUpperCase();
    await navigator.clipboard.writeText(hex);
    setStatus("colorStatus", `Đã hút & copy ${hex}`, true);

    const { picked_colors = [] } = await chrome.storage.local.get(["picked_colors"]);
    const updated = [hex, ...picked_colors.filter((c) => c !== hex)].slice(0, 8);
    await chrome.storage.local.set({ picked_colors: updated });
    renderColors(updated);
  } catch {
    // User cancelled
  }
});

// ===== 2. TYPOGRAPHY, SEO & IMAGES =====
function esc(s) {
  return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

async function scanActiveTab() {
  const seoEl = document.getElementById("seoContent");
  const imgGrid = document.getElementById("imgGrid");
  const imgCount = document.getElementById("imgCount");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !/^https?:\/\//i.test(tab.url || "")) {
    seoEl.innerHTML = `<div class="muted">Chỉ quét được trên trang web http/https.</div>`;
    imgGrid.innerHTML = `<div class="muted">Không có ảnh trên trang này.</div>`;
    imgCount.textContent = "0";
    return;
  }

  const sitePrefix = getSitePrefix(tab.url);

  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const cleanFont = (f) => (f || "").split(",")[0].replace(/['"]/g, "").trim();
        const hEl = document.querySelector("h1") || document.querySelector("h2") || document.body;
        const hStyle = getComputedStyle(hEl);
        const bStyle = getComputedStyle(document.body);

        const title = document.title || "";
        const desc = document.querySelector('meta[name="description"]')?.content || "";
        const h1Count = document.querySelectorAll("h1").length;
        const h2Count = document.querySelectorAll("h2").length;

        const html = document.documentElement.innerHTML;
        const hasPixel = !!window.fbq || /fbevents\.js/i.test(html);
        const hasGtm = /googletagmanager\.com\/gtm\.js/i.test(html);
        const hasGa4 = /googletagmanager\.com\/gtag\/js|G-[A-Z0-9]{6,}/i.test(html);

        const seen = new Set();
        const images = [];
        const ogImg = document.querySelector('meta[property="og:image"]')?.content;
        if (ogImg && /^https?:\/\//i.test(ogImg)) {
          seen.add(ogImg);
          images.push({ src: ogImg, w: "OG", h: "" });
        }
        document.querySelectorAll("img").forEach((img) => {
          const src = img.currentSrc || img.src || "";
          if (!/^https?:\/\//i.test(src) || seen.has(src)) return;
          if (img.naturalWidth >= 100 && img.naturalHeight >= 80) {
            seen.add(src);
            images.push({ src, w: img.naturalWidth, h: img.naturalHeight });
          }
        });

        return {
          url: location.href,
          headingFont: `${cleanFont(hStyle.fontFamily)} • ${hStyle.fontSize}`,
          bodyFont: `${cleanFont(bStyle.fontFamily)} • ${bStyle.fontSize}`,
          title,
          desc,
          h1Count,
          h2Count,
          hasPixel,
          hasGa4,
          hasGtm,
          images: images.slice(0, 24)
        };
      }
    });

    const tLen = result.title.length;
    const dLen = result.desc.length;

    lastSeoReport =
      `URL: ${result.url}\n` +
      `Heading Font: ${result.headingFont}\n` +
      `Body Font: ${result.bodyFont}\n` +
      `Title (${tLen}): ${result.title}\n` +
      `Description (${dLen}): ${result.desc || "(Trống)"}\n` +
      `H1: ${result.h1Count} | H2: ${result.h2Count}\n` +
      `Tracking: Meta Pixel (${result.hasPixel ? "Có" : "Không"}), GA4 (${result.hasGa4 ? "Có" : "Không"}), GTM (${result.hasGtm ? "Có" : "Không"})`;

    seoEl.innerHTML = `
      <div class="seo-row">
        <div class="seo-k">Heading Font</div>
        <div class="seo-v"><strong>${esc(result.headingFont)}</strong></div>
      </div>
      <div class="seo-row">
        <div class="seo-k">Body Font</div>
        <div class="seo-v">${esc(result.bodyFont)}</div>
      </div>
      <div class="seo-row">
        <div class="seo-k">Meta Title</div>
        <div class="seo-v">${esc(result.title || "(Trống)")}<span class="len-tag ${tLen < 20 || tLen > 65 ? "warn" : ""}">${tLen}</span></div>
      </div>
      <div class="seo-row">
        <div class="seo-k">Meta Desc</div>
        <div class="seo-v">${esc(result.desc || "(Chưa có)")}<span class="len-tag ${dLen < 50 || dLen > 165 ? "warn" : ""}">${dLen}</span></div>
      </div>
      <div class="seo-row">
        <div class="seo-k">Headings</div>
        <div class="seo-v">H1: <strong>${result.h1Count}</strong> &nbsp;•&nbsp; H2: <strong>${result.h2Count}</strong></div>
      </div>
      <div class="seo-row">
        <div class="seo-k">Tracking</div>
        <div class="seo-v tags-row">
          <span class="track-pill ${result.hasPixel ? "on" : ""}">Meta Pixel</span>
          <span class="track-pill ${result.hasGa4 ? "on" : ""}">GA4</span>
          <span class="track-pill ${result.hasGtm ? "on" : ""}">GTM</span>
        </div>
      </div>
    `;

    imgCount.textContent = String(result.images.length);
    if (!result.images.length) {
      imgGrid.innerHTML = `<div class="muted">Không tìm thấy ảnh đủ nét trên trang này.</div>`;
    } else {
      imgGrid.innerHTML = result.images
        .map(
          (im, idx) => `
          <button type="button" class="thumb-btn" data-src="${esc(im.src)}" data-idx="${idx + 1}" title="Bấm để tải ảnh">
            <img src="${esc(im.src)}" loading="lazy" />
            <span class="thumb-dim">${im.w === "OG" ? "OG" : `${im.w}×${im.h}`}</span>
          </button>`
        )
        .join("");

      imgGrid.querySelectorAll(".thumb-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const src = btn.dataset.src;
          setStatus("imgStatus", "Đang tải ảnh...");
          try {
            const resp = await fetch(src);
            const blob = await resp.blob();
            let ext = (blob.type.split("/")[1] || "png").split(";")[0].split("+")[0];
            if (!/^[a-z0-9]{2,5}$/i.test(ext)) ext = "png";
            const fileName = `${sitePrefix}-${btn.dataset.idx}.${ext}`;
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = fileName;
            a.click();
            setStatus("imgStatus", `Đã tải ${fileName}`, true);
          } catch {
            chrome.tabs.create({ url: src });
            setStatus("imgStatus", "Đã mở ảnh ở tab mới để bạn lưu!");
          }
        });
      });
    }
  } catch (err) {
    seoEl.innerHTML = `<div class="muted">Không thể đọc nội dung trang này.</div>`;
  }
}

document.getElementById("rescanBtn").addEventListener("click", scanActiveTab);
document.getElementById("copySeoBtn").addEventListener("click", async () => {
  if (!lastSeoReport) return;
  await navigator.clipboard.writeText(lastSeoReport);
  setStatus("colorStatus", "Đã copy báo cáo Font & SEO!", true);
});

scanActiveTab();
