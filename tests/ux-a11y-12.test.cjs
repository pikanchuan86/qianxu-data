const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const indexHtml = read("index.html");
const detailHtml = read("detail.html");
const stockHtml = read("stock.html");
const appJs = read("assets/app.js");
const homeJs = read("assets/home.js");
const themeCss = read("assets/theme.css");

function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

test("1. All static buttons across index/detail/stock carry visible text labels", () => {
  for (const [name, html] of [
    ["index.html", indexHtml],
    ["detail.html", detailHtml],
    ["stock.html", stockHtml],
  ]) {
    const matches = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)];
    assert(matches.length >= 4, `${name} should contain standard buttons`);
    for (const [, attrs, inner] of matches) {
      if (/\bid="newNews"/.test(attrs)) continue; // dynamically populated banner button
      const text = stripTags(inner);
      assert(
        text.length > 0,
        `${name} has icon-only button without visible text: <button ${attrs}>${inner}</button>`,
      );
    }
  }
  // Dynamic dialog/drawer buttons in app.js also carry visible text
  for (const label of ["上一篇", "下一篇", "关闭", "清空对话", "访问凭证", "发送", "停止", "显示"]) {
    assert(appJs.includes(label), `app.js missing visible button label: ${label}`);
  }
  for (const label of ["速览", "独立页", "复制链接", "问 AI", "收藏"]) {
    assert(homeJs.includes(label), `home.js missing visible card button label: ${label}`);
  }
});

test("2. Immediate feedback regions (role=status polite & role=alert assertive) exist on all pages", () => {
  for (const [name, html] of [
    ["index.html", indexHtml],
    ["detail.html", detailHtml],
    ["stock.html", stockHtml],
  ]) {
    assert(html.includes('id="actionStatusBar"'), `${name} missing actionStatusBar`);
    assert(html.includes('role="status"'), `${name} missing role=status`);
    assert(html.includes('aria-live="polite"'), `${name} missing aria-live=polite`);
  }
  assert(appJs.includes('id="aidAlertLive" role="alert" aria-live="assertive"'));
  assert(appJs.includes("function announce("));
});

test("3. Semantic landmarks, ARIA states, focus-visible ring, and dialog focus restore exist", () => {
  for (const [name, html] of [
    ["index.html", indexHtml],
    ["detail.html", detailHtml],
    ["stock.html", stockHtml],
  ]) {
    assert(html.includes('class="skip-link"'), `${name} missing skip-link`);
    assert(html.includes("<header"), `${name} missing <header>`);
    assert(html.includes("<main"), `${name} missing <main>`);
    assert(html.includes("<nav"), `${name} missing <nav>`);
    assert(html.includes("aria-pressed"), `${name} missing aria-pressed`);
    assert(html.includes("aria-busy"), `${name} missing aria-busy`);
  }
  assert(indexHtml.includes('aria-current="page"'));
  assert(stockHtml.includes('aria-current="page"'));
  assert(indexHtml.includes('role="tablist"'));
  assert(stockHtml.includes('role="tablist"'));
  assert(themeCss.includes(":focus-visible"));
  assert(appJs.includes("dialog._returnFocus"));
  assert(appJs.includes("dialog.showModal"));
});

test("4. Status colors use semantic tokens with mandatory text labels even on mobile", () => {
  for (const token of ["--status-ok", "--status-warn", "--status-err", "--status-info"]) {
    assert(themeCss.includes(token), `theme.css missing ${token}`);
  }
  assert(
    !themeCss.includes(".status-pill .status-text {\n    display: none"),
    "Mobile CSS must never hide status pill text",
  );
  assert(
    !themeCss.includes(".cmd-trigger-text,\n  .cmd-kbd {\n    display: none"),
    "Mobile CSS must never hide command trigger text",
  );
  assert(appJs.includes('"涨 +"') && appJs.includes('"跌 "') && appJs.includes('"平 0.00%"'));
});

test("5. Important text is not truncated with text-overflow: ellipsis or -webkit-line-clamp", () => {
  assert(!themeCss.includes("text-overflow: ellipsis"), "theme.css should not truncate text with ellipsis");
  assert(!themeCss.includes("-webkit-line-clamp"), "theme.css should not clamp text lines");
});

test("6. Anti-layout-shift structure: pre-rendered tabs/toolbar before hero and skeletons", () => {
  assert(indexHtml.indexOf('class="feed-toolbar"') < indexHtml.indexOf('id="heroSection"'));
  assert(indexHtml.includes('data-cat="人工智能"'), "index.html should pre-render category tabs");
  assert(indexHtml.includes('class="skel-card"'), "index.html should include initial skeleton cards");
  assert(stockHtml.includes('id="mktTabs"'), "stock.html should pre-render market tabs");
  assert(stockHtml.includes('class="skel-quote-row"'), "stock.html should include initial quote skeletons");
});

test("7. Standard native HTML controls only: zero <canvas> and zero div onclick pseudo-buttons", () => {
  for (const [name, content] of [
    ["index.html", indexHtml],
    ["detail.html", detailHtml],
    ["stock.html", stockHtml],
    ["assets/app.js", appJs],
    ["assets/home.js", homeJs],
  ]) {
    assert(!/<canvas\b/i.test(content), `${name} must not contain <canvas>`);
    assert(!/<div\b[^>]*onclick=/i.test(content), `${name} must not contain <div onclick> pseudo-buttons`);
  }
  assert(stockHtml.includes('<a class="q-row"'), "stock.html rows must be native <a> links");
  assert(appJs.includes('document.createElement("dialog")'), "app.js modals must use native <dialog>");
});

test("8 & 9. Keyboard shortcuts, help dialog, and searchable native <dialog> command palette", () => {
  assert(appJs.includes('id = "cmdDialog"'));
  assert(appJs.includes('id = "helpDialog"'));
  assert(appJs.includes("ArrowDown") && appJs.includes("ArrowUp"));
  assert(appJs.includes('e.key.toLowerCase() === "k"'));
  assert(appJs.includes('e.key === "?"'));
  assert(appJs.includes('e.key === "/"'));
  assert(appJs.includes('e.key === "r"') && appJs.includes('e.key === "t"'));
  assert(homeJs.includes('e.key === "j"') && homeJs.includes('e.key === "k"'));
  for (const cmd of ["切换深浅主题", "刷新当前数据", "查看键盘快捷键帮助", "配置 AI 访问凭证", "按日期筛选：今天"]) {
    assert(appJs.includes(cmd), `Command palette missing command: ${cmd}`);
  }
});

test("10. Explicit buttons replace swipe/hover/context-menu-only interactions", () => {
  assert(indexHtml.includes('id="tabsExpandBtn"'));
  assert(homeJs.includes("data-copy-id") && homeJs.includes("data-quick-id"));
  assert(appJs.includes('data-action="copy"'));
  assert(stockHtml.includes('id="copyStockBtn"'));
});

test("11. Confirm dialog + 8-second Undo for destructive and AI submit actions", () => {
  assert(appJs.includes('id = "confirmDialog"'));
  assert(appJs.includes("function confirmAction("));
  assert(appJs.includes("确认移除收藏？"));
  assert(appJs.includes("确认清空当前 AI 对话？"));
  assert(appJs.includes("确认发送 AI 追问？"));
  assert(appJs.includes("undoActiveOrLastSend"));
  assert(appJs.includes("durationMs: 8000"));
  assert(homeJs.includes("确认清除搜索与筛选条件？"));
  assert(homeJs.includes("确认将当前列表全部标为已读？"));
});

test("12. Secret/token input defaults to password mask with visible show/hide toggle", () => {
  assert(appJs.includes('type="password" id="tokenInput"'));
  assert(appJs.includes('id="tokenToggleBtn"'));
  assert(appJs.includes("function maskSecret("));
  assert(appJs.includes("••••••••"));
  // Verify alpha_vantage_api.js is not loaded by any page and contains only placeholder
  for (const html of [indexHtml, detailHtml, stockHtml]) {
    assert(!html.includes("alpha_vantage_api.js"), "Pages must not load unused alpha_vantage_api.js");
  }
  const alphaJs = read("alpha_vantage_api.js");
  assert(alphaJs.includes("YOUR_API_KEY_HERE"), "alpha_vantage_api.js should only hold placeholder key");
});

test("Read-only refresh boundary: frontend never invokes background scraping/update endpoints", () => {
  for (const content of [indexHtml, detailHtml, stockHtml, appJs, homeJs]) {
    assert(!content.includes("/api/update-news"), "Frontend must not call /api/update-news");
    assert(!content.includes("fetch_rss"), "Frontend must not reference scraper scripts");
  }
});
