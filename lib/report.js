// Pure ES module for generating escaped Markdown SEO reports.
// Uses only ASCII hyphen "-" and standard double quotes '"' in Vietnamese text.
import { redactUrl } from "./rules.js";

export function escapeMdCell(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/\r\n|\r|\n/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function statusLabel(status) {
  if (status === "pass") return "Đạt";
  if (status === "warn") return "Cảnh báo";
  if (status === "error") return "Lỗi";
  return status || "";
}

function formatTrackingValue(ids, detectedOnly = false) {
  if (Array.isArray(ids) && ids.length > 0) {
    return ids.map((id) => `\`${escapeMdCell(id)}\``).join(", ");
  }
  if (detectedOnly) return "Có script (chưa tách được ID)";
  return "Không phát hiện";
}

export function generateMarkdownReport({
  scan = {},
  tracking = {},
  audit = {},
  schemas = {},
  titlePx = 0,
  descPx = 0,
  generatedAt = new Date().toISOString()
} = {}) {
  const lines = [];
  const scoreText = audit.cappedByNoindex
    ? `${audit.score}/100 (giới hạn tối đa 40 do noindex; điểm trước khi giới hạn: ${audit.unCappedScore}/100)`
    : `${audit.score ?? 0}/100`;

  lines.push(`# Báo cáo SEO - Marketer Inspector v3.2`);
  lines.push("");
  lines.push(`- **URL:** ${redactUrl(scan.url || "")}`);
  lines.push(`- **Thời gian quét:** ${generatedAt}`);
  lines.push(`- **Điểm SEO:** ${scoreText}`);
  if (audit.isNoindex) {
    lines.push(`- **Cảnh báo nghiêm trọng:** Trang đang bật \`noindex\` (${audit.noindexSource || "robots"}).`);
  }
  lines.push(`- *Lưu ý: Ngưỡng chấm điểm và độ rộng pixel là quy ước ước lượng của tool, không phải chuẩn chính thức của Google.*`);
  lines.push("");

  // 1. Overview & Meta
  lines.push(`## 1. Tổng quan & Meta`);
  lines.push("");
  lines.push(`| Hạng mục | Giá trị | Ghi chú |`);
  lines.push(`| --- | --- | --- |`);
  lines.push(`| Heading Font | ${escapeMdCell(scan.headingFont || "-")} | |`);
  lines.push(`| Body Font | ${escapeMdCell(scan.bodyFont || "-")} | |`);
  lines.push(`| Title | ${escapeMdCell(scan.title || "(Trống)")} | ${(scan.title || "").length} ký tự (~${titlePx}px ước lượng) |`);
  lines.push(`| Meta Description | ${escapeMdCell(scan.description || "(Trống)")} | ${(scan.description || "").length} ký tự (~${descPx}px ước lượng) |`);
  lines.push(`| Canonical | ${escapeMdCell(redactUrl(scan.canonical || "") || "(Thiếu)")} | ${Array.isArray(scan.canonicals) ? `${scan.canonicals.length} thẻ` : "0 thẻ"} |`);
  lines.push(`| Robots | ${escapeMdCell(scan.robots || "(Mặc định index)")} | Googlebot: ${escapeMdCell(scan.googlebot || "-")} |`);
  lines.push(`| Lang / Viewport | ${escapeMdCell(scan.lang || "-")} | ${escapeMdCell(scan.viewport || "(Thiếu)")} |`);
  lines.push(`| og:title | ${escapeMdCell(scan.ogTitle || "(Thiếu)")} | |`);
  lines.push(`| og:description | ${escapeMdCell(scan.ogDescription || "(Thiếu)")} | |`);
  lines.push(`| og:image | ${escapeMdCell(redactUrl(scan.ogImage || "") || "(Thiếu)")} | |`);
  lines.push(`| Số từ (Words) | ${escapeMdCell(scan.wordCount ?? 0)} | Nội bộ: ${scan.internalLinks ?? 0} - Ngoài: ${scan.externalLinks ?? 0} |`);
  lines.push("");

  // 2. Tracking
  lines.push(`## 2. Mã Tracking`);
  lines.push("");
  lines.push(`| Nền tảng | ID / Trạng thái |`);
  lines.push(`| --- | --- |`);
  lines.push(`| GA4 | ${formatTrackingValue(tracking.ga4)} |`);
  lines.push(`| Google Ads | ${formatTrackingValue(tracking.gads)} |`);
  lines.push(`| GTM | ${formatTrackingValue(tracking.gtm)} |`);
  lines.push(`| Meta Pixel | ${formatTrackingValue(tracking.meta, tracking.detectedOnly?.meta)} |`);
  lines.push(`| TikTok Pixel | ${formatTrackingValue(tracking.tiktok, tracking.detectedOnly?.tiktok)} |`);
  lines.push("");

  // 3. SEO Audit
  lines.push(`## 3. Chi tiết chấm điểm SEO`);
  lines.push("");
  lines.push(`| Tiêu chí | Trạng thái | Điểm | Chi tiết |`);
  lines.push(`| --- | --- | --- | --- |`);
  (audit.checks || []).forEach((c) => {
    lines.push(
      `| ${escapeMdCell(c.label)} | ${statusLabel(c.status)} | ${c.points}/${c.weight} | ${escapeMdCell(c.note)} |`
    );
  });
  lines.push("");

  if (Array.isArray(audit.issues) && audit.issues.length > 0) {
    lines.push(`### Danh sách vấn đề ưu tiên`);
    lines.push("");
    audit.issues.forEach((issue) => {
      const tag = issue.severity === "error" ? "[LỖI]" : "[CẢNH BÁO]";
      lines.push(`- ${tag} **${escapeMdCell(issue.title)}**: ${escapeMdCell(issue.detail)}`);
    });
    lines.push("");
  }

  // 4. Headings
  lines.push(`## 4. Cấu trúc Heading`);
  lines.push("");
  const headings = Array.isArray(scan.headings) ? scan.headings : [];
  if (headings.length === 0) {
    lines.push(`Không tìm thấy thẻ Heading nào (H1-H6).`);
  } else {
    lines.push(`| Thẻ | Nội dung | Hiển thị |`);
    lines.push(`| --- | --- | --- |`);
    headings.slice(0, 120).forEach((h) => {
      lines.push(
        `| ${escapeMdCell(h.tag)} | ${escapeMdCell(h.text || "(Trống)")} | ${h.hidden ? "Ẩn" : "Hiện"} |`
      );
    });
  }
  lines.push("");

  // 5. Schema JSON-LD
  lines.push(`## 5. Schema JSON-LD`);
  lines.push("");
  lines.push(
    `- Tổng số block: ${schemas.totalBlocks ?? 0} (Hợp lệ: ${schemas.validBlocks ?? 0}, Lỗi: ${schemas.invalidBlocks ?? 0})`
  );
  if (Array.isArray(schemas.types) && schemas.types.length > 0) {
    lines.push(`- Loại schema: ${schemas.types.map((t) => `\`${escapeMdCell(t)}\``).join(", ")}`);
  }
  if (Array.isArray(schemas.errors) && schemas.errors.length > 0) {
    schemas.errors.forEach((e) => lines.push(`- Lỗi: ${escapeMdCell(e)}`));
  }
  lines.push("");

  // 6. Unlinked <a> & Images
  lines.push(`## 6. Link chưa có URL & Ảnh`);
  lines.push("");
  const deadLinks = Array.isArray(scan.deadLinks) ? scan.deadLinks : [];
  lines.push(`- Tổng link chưa có URL hiển thị: ${scan.deadLinkCount ?? deadLinks.length}`);
  lines.push(`- *Lưu ý: có thể vẫn chạy bằng JavaScript; tool không kiểm tra trang đích sống hay lỗi.*`);
  if (Number(scan.hiddenDeadLinksCount || 0) > 0) {
    lines.push(`- Link chưa có URL đang ẩn (không trừ điểm): ${scan.hiddenDeadLinksCount} (menu mobile, dropdown)`);
  }
  if (Number(scan.jsActionLinksCount || 0) > 0) {
    lines.push(`- Nút dùng JS onclick (không có URL chuẩn SEO, không trừ điểm): ${scan.jsActionLinksCount}`);
  }
  if (deadLinks.length > 0) {
    lines.push("");
    lines.push(`| Text | Href | Lý do |`);
    lines.push(`| --- | --- | --- |`);
    deadLinks.slice(0, 50).forEach((dl) => {
      lines.push(
        `| ${escapeMdCell(dl.text || "(Không có chữ)")} | ${escapeMdCell(redactUrl(dl.href || "") || "(Thiếu)")} | ${escapeMdCell(dl.reason)} |`
      );
    });
  }
  lines.push("");

  const images = Array.isArray(scan.images) ? scan.images : [];
  const issueImages = images.filter(
    (im) => im.altStatus === "missing" || im.linkedEmptyAlt || im.oversized || im.hasAccents || im.hasSpaces
  );
  lines.push(`- Tổng ảnh quét được: ${images.length}`);
  if (scan.bgScanTruncated) {
    lines.push(`- *Lưu ý: Trang có quá nhiều phần tử DOM, quá trình quét CSS background-image dừng ở 8000 phần tử.*`);
  }
  if (issueImages.length > 0) {
    lines.push("");
    lines.push(`| Nguồn | Kích thước | Alt | Vấn đề | URL |`);
    lines.push(`| --- | --- | --- | --- | --- |`);
    issueImages.slice(0, 60).forEach((im) => {
      const source = im.isCssBg ? "CSS" : im.isOg && !im.isDomImg ? "OG" : im.isLazy ? "Lazy" : "IMG";
      const dim =
        im.naturalWidth && im.naturalHeight
          ? `${im.naturalWidth}x${im.naturalHeight}`
          : im.renderedWidth && im.renderedHeight
            ? `~${im.renderedWidth}x${im.renderedHeight}`
            : "-";
      const flags = [];
      if (im.altStatus === "missing") flags.push("Thiếu Alt");
      if (im.linkedEmptyAlt) flags.push("Ảnh link alt rỗng");
      if (im.oversized) flags.push("Quá khổ");
      if (im.hasAccents) flags.push("Tên có dấu");
      if (im.hasSpaces) flags.push("Tên có khoảng trắng");
      lines.push(
        `| ${source} | ${escapeMdCell(dim)} | ${escapeMdCell(im.altStatus)} | ${escapeMdCell(flags.join(", "))} | ${escapeMdCell(redactUrl(im.src))} |`
      );
    });
  }
  lines.push("");

  return lines.join("\n");
}
