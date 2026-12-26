# Marketer Inspector v3.2

A Chrome Manifest V3 extension for instant On-Page SEO auditing, live tracking ID detection, on-page element highlighting, image and `alt` auditing, side-by-side page comparison, and redacted Markdown report export.

*Note: The extension popup UI and exported Markdown reports are currently in Vietnamese.*

## Key Features

- **100-Point Weighted On-Page SEO Audit**: Evaluates 9 weighted criteria totaling 100 points: Title (15), Meta Description (15), H1 (15), Heading Order (10), Canonical (10), `og:image` (10), Image `alt` (10), Unlinked `<a>` tags (10), and Schema JSON-LD (5). Scoring thresholds and Canvas-estimated pixel widths (`~580px` at 20px Arial for Title, `~920px` at 14px Arial for Description) are heuristic tool conventions, not official Google rules. Pages with `noindex` in `meta robots` or `meta googlebot` trigger a critical warning and cap the total score at `<= 40/100`. Pages with 0 visible headings score `0/10` on Heading Order. Decorative empty `alt=""` does not deduct points unless it is the sole visible image inside an `<a>` link lacking `aria-label`, `title`, and link text.
- **Live Tracking ID Detection**: Detects GA4 (`G-...`), Google Ads (`AW-...`), GTM (`GTM-...`), Meta Pixel (`fbq`), and TikTok Pixel (`ttq`) by combining `MAIN`-world runtime inspection (`window.google_tag_manager`, `window.dataLayer`, `window.fbq`, `window.ttq`, returning string IDs only) with case-sensitive `<script>` `src` and inline script scanning (capped at 80 inline scripts / 250 KB) to prevent false positives. Flags script-only detection when an ID cannot be extracted, with one-click ID copy.
- **Interactive On-Page Highlighter**: Applies a high-contrast double-ring outline (`#FFE600` outline + `#111111` outer shadow ring) visible on light, dark, and red backgrounds without modifying `position` on target elements. Includes a Shadow DOM floating Mini-Bar with automatic corner dodging (`bottom-left` -> `bottom-right` -> `top-right`), keyboard navigation (`ArrowLeft`, `ArrowRight`, `Escape`), and a Heading Overlay mode (`H1`-`H6` badges).
- **Link & Image Inspector**: Separates JavaScript action links (`onclick` or `javascript:` function calls) and hidden unlinked `<a>` elements from visible unlinked `<a>` tags; excludes WordPress `#wpadminbar` across scanners and handles Elementor `.elementor-invisible` elements. Scans `<img>` (including lazy-loaded `data-src`, `data-lazy-src`, `data-original`, `srcset`, and `data-srcset`), `og:image`, and CSS `background-image` (capped at 8,000 DOM elements), flagging missing `alt`, linked empty `alt`, oversized images, and accented/spaced filenames, with filters and one-click Copy URL, Download (with `fetch` blob and new-tab fallbacks), and Highlight on page.
- **Typography, SERP/Social Preview, Color Picker & Schema JSON-LD**: Displays computed Heading and Body fonts, one-click SEO summary copy, simulated Google SERP and Facebook/Zalo share previews, a built-in EyeDropper color picker (up to 8 recent HEX swatches), and JSON-LD schema parsing/validation with `@type` summary.
- **Pin & Compare**: Pin any page snapshot locally to compare 8 key SEO metrics side-by-side against another page with directional deltas.
- **Privacy-First Markdown Export**: Exports structured `seo-report-<site>-<YYYY-MM-DD>.md` audit reports with automatic `redactUrl` masking (`***`) for sensitive query and key=value hash parameters (`session`, `token`, `key`, `auth`, `sid`, `user`, `password`) while preserving plain `#anchor` fragments.
- **Theme & Quick Toggle**: Supports Dark and Light themes (follows system preference by default, persisted locally) and the `Alt+Shift+M` quick toggle shortcut.

## Screenshots

| Light Mode | Dark Mode |
| :---: | :---: |
| <img height="480" alt="Marketer Inspector v3.2 Audit tab (Light Mode)" src="https://github.com/user-attachments/assets/970bde25-d921-4d2b-9831-c2b2a368e0b4" /> | <img height="480" alt="Marketer Inspector v3.2 Audit tab (Dark Mode)" src="https://github.com/user-attachments/assets/7f95f1cb-5733-4f70-b263-0d8433257c09" /> |

## Permissions & Privacy

| Permission | Purpose |
| --- | --- |
| `activeTab` | Grants temporary access to the currently active `http://` or `https://` tab when you open the extension. |
| `scripting` | Injects the DOM scanner, `MAIN`-world tracking ID reader, and on-page highlight overlay/CSS into the active tab. |
| `storage` | Persists theme preference, active tab selection, recent EyeDropper color swatches, and the pinned comparison snapshot locally via `chrome.storage.local`. |
| `downloads` | Saves downloaded images and exported `seo-report-<site>-<YYYY-MM-DD>.md` audit reports. |

**Privacy note:** All page analysis, tracking ID extraction, SEO scoring, and Markdown report generation run locally in your browser. This extension has no backend server, does not call third-party APIs, and collects no analytics or telemetry. However, rendering image previews (in the Images tab and Social `og:image` preview) and downloading images still send normal browser requests directly to the servers hosting those images.

## Installation (Load Unpacked)

1. Clone or download this repository.
2. Open `chrome://extensions/` in Google Chrome (or another Chromium-based browser).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the project root folder (the folder containing `manifest.json`).
5. Navigate to any `http://` or `https://` page and click the Marketer Inspector toolbar icon or press `Alt+Shift+M`.

## Project Structure

```text
marketer-inspector/
├── .gitignore
├── LICENSE
├── README.md
├── manifest.json
├── popup.html
├── popup.css
├── popup.js
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── inject/
│   ├── highlight.js
│   ├── scan.js
│   └── tracking.js
└── lib/
    ├── report.js
    └── rules.js
```

## License

Released under the [MIT License](LICENSE).
