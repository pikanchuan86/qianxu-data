(function (global) {
  "use strict";
  var cats = [
    "人工智能",
    "AI 基础设施",
    "半导体与先进制造",
    "机器人",
    "商业航天",
    "生物医药",
    "量子科技",
    "未来能源",
    "新材料",
    "脑机接口",
    "网络安全",
    "消费电子",
    "地缘科技",
  ];

  var pageHooks = {
    onRefresh: null,
    onSearch: null,
    onSelectCategory: null,
    onSelectView: null,
    onSelectScope: null,
    onApplyDatePreset: null,
    onToggleUnread: null,
    onMarkAllRead: null,
    onToggleSaved: null,
    onClearFilters: null,
    onToggleFilterBar: null,
    onSelectMarket: null,
    commands: [],
  };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(s) {
    if (!String(s || "").trim() || s === "#") return "";
    try {
      var base = typeof location !== "undefined" ? location.href : "https://example.com/";
      var u = new URL(s, base);
      return /^https?:$/.test(u.protocol) ? u.href : "";
    } catch (e) {
      return "";
    }
  }

  function icon(name) {
    return (
      '<span class="ui-icon" aria-hidden="true" style="--icon:url(/assets/icons/' +
      name +
      '.svg)"></span>'
    );
  }

  function dateLabel(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    return isNaN(+d)
      ? ""
      : d.toLocaleString("zh-CN", {
          timeZone: "Asia/Shanghai",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });
  }

  function clockLabel(ts) {
    if (!ts) return "--:--";
    var d = new Date(ts);
    if (isNaN(+d)) return "--:--";
    return d.toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }

  function formatChangeText(val) {
    var num = Number(val);
    if (!Number.isFinite(num)) return "平 0.00%";
    if (num > 0) return "涨 +" + num.toFixed(2) + "%";
    if (num < 0) return "跌 " + num.toFixed(2) + "%";
    return "平 0.00%";
  }

  function changeToneClass(val) {
    var num = Number(val);
    if (!Number.isFinite(num) || num === 0) return "flat";
    return num > 0 ? "up" : "down";
  }

  function updateHealth(s, now) {
    var checked = Date.parse(s.checkedAt);
    if (!Number.isFinite(checked) || (now == null ? Date.now() : now) - checked >= 25 * 60000)
      return { state: "stalled", label: "更新停滞" };
    if (s.state === "error" || s.error) return { state: "error", label: "更新异常" };
    if (
      s.stale ||
      s.state === "partial" ||
      s.pendingRetries > 0 ||
      s.exhaustedRetries > 0 ||
      (s.sources || []).some(function (source) {
        return !source.ok;
      })
    )
      return { state: "partial", label: "部分异常" };
    return { state: "ok", label: "检查正常" };
  }

  function relTime(ts) {
    if (!ts) return "";
    var mins = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 60000));
    if (!Number.isFinite(mins)) return "";
    return mins < 1
      ? "刚刚"
      : mins < 60
        ? mins + "分钟前"
        : mins < 1440
          ? Math.floor(mins / 60) + "小时前"
          : dateLabel(ts);
  }

  function readMinutes(body, summary) {
    var chars = String(body || summary || "").replace(/\s+/g, "").length;
    var mins = Math.max(1, Math.round(chars / 380));
    return "约 " + mins + " 分钟";
  }

  function signalBadgeHTML(n) {
    if (!n) return "";
    var imp = Number(n.importance);
    var tier = n.signalTier || (imp >= 5 ? "S" : imp >= 4 ? "A" : "");
    if (tier === "S" || imp >= 5) {
      return '<span class="sig-badge sig-s" title="高信号重磅情报">S 级重磅</span>';
    }
    if (tier === "A" || imp === 4) {
      return '<span class="sig-badge sig-a" title="高价值科技进展">精选</span>';
    }
    return "";
  }

  // === Masking Helper (Requirement 12) ===
  function maskSecret(val) {
    var s = String(val || "").trim();
    if (!s) return "";
    return "••••••••";
  }

  // === Unified Live Feedback / Toast / Status Bar (Requirement 2, 4, 11) ===
  var statusUndoTimer = null;

  function toneMeta(tone) {
    switch (tone) {
      case "ok":
      case "success":
        return { cls: "ok", toastCls: "tone-ok", label: "成功" };
      case "loading":
        return { cls: "warn", toastCls: "tone-warn", label: "加载中" };
      case "warn":
      case "warning":
        return { cls: "warn", toastCls: "tone-warn", label: "提示" };
      case "err":
      case "error":
        return { cls: "err", toastCls: "tone-err", label: "错误" };
      default:
        return { cls: "info", toastCls: "tone-info", label: "已更新" };
    }
  }

  function ensureFeedbackRegions() {
    if (typeof document === "undefined") return null;
    var stack = document.getElementById("aidToastRegion");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "aidToastRegion";
      stack.className = "aid-toast-region";
      stack.innerHTML =
        '<div id="aidStatusLive" role="status" aria-live="polite" aria-atomic="true"></div>' +
        '<div id="aidAlertLive" role="alert" aria-live="assertive" aria-atomic="true"></div>';
      document.body.appendChild(stack);
    }
    return stack;
  }

  function updateInlineStatusBar(message, opts) {
    if (typeof document === "undefined") return;
    var bar = document.getElementById("actionStatusBar");
    if (!bar) return;
    opts = opts || {};
    var meta = toneMeta(opts.tone || "info");
    bar.setAttribute("role", meta.cls === "err" ? "alert" : "status");
    bar.setAttribute("aria-live", meta.cls === "err" ? "assertive" : "polite");
    var badgeEl = bar.querySelector("[data-status-badge]");
    var msgEl = bar.querySelector("[data-status-msg]");
    var undoBtn = bar.querySelector("[data-status-undo]");
    if (badgeEl) {
      badgeEl.className = "status-badge " + meta.cls;
      badgeEl.textContent = opts.badgeText || meta.label;
    }
    if (msgEl) msgEl.textContent = message;
    if (undoBtn) {
      clearTimeout(statusUndoTimer);
      if (opts.onAction && opts.actionLabel) {
        undoBtn.hidden = false;
        undoBtn.textContent = opts.actionLabel;
        undoBtn.onclick = function () {
          undoBtn.hidden = true;
          clearTimeout(statusUndoTimer);
          var fn = opts.onAction;
          opts.onAction = null;
          fn();
        };
        statusUndoTimer = setTimeout(function () {
          undoBtn.hidden = true;
        }, opts.durationMs || 8000);
      } else {
        undoBtn.hidden = true;
        undoBtn.onclick = null;
      }
    }
  }

  function announce(message, opts) {
    if (!message) return;
    opts = opts || {};
    var tone = opts.tone || "info";
    var meta = toneMeta(tone);
    var duration = opts.durationMs || (opts.onAction ? 8000 : 3800);

    updateInlineStatusBar(message, opts);
    if (opts.silentToast) return;

    var stack = ensureFeedbackRegions();
    if (!stack) return;
    var host = document.getElementById(meta.cls === "err" ? "aidAlertLive" : "aidStatusLive");
    if (!host) return;

    // Keep toast list clean and non-overlapping (max 2 visible)
    while (host.children.length >= 2) {
      host.removeChild(host.firstChild);
    }

    var toast = document.createElement("div");
    toast.className = "aid-toast " + meta.toastCls;

    var main = document.createElement("div");
    main.className = "aid-toast-main";
    var badge = document.createElement("span");
    badge.className = "status-badge " + meta.cls;
    badge.textContent = opts.badgeText || meta.label;
    var text = document.createElement("span");
    text.className = "aid-toast-text";
    text.textContent = message;
    main.append(badge, text);

    var actions = document.createElement("div");
    actions.className = "aid-toast-actions";

    var timer = null;
    function dismiss() {
      clearTimeout(timer);
      if (toast.parentElement) toast.remove();
    }

    if (opts.onAction && opts.actionLabel) {
      var actBtn = document.createElement("button");
      actBtn.type = "button";
      actBtn.className = "aid-toast-undo";
      actBtn.textContent = opts.actionLabel;
      actBtn.onclick = function () {
        var fn = opts.onAction;
        opts.onAction = null;
        dismiss();
        var barUndo = document.querySelector("#actionStatusBar [data-status-undo]");
        if (barUndo) barUndo.hidden = true;
        if (fn) fn();
      };
      actions.appendChild(actBtn);
    }

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "aid-toast-dismiss";
    closeBtn.textContent = "关闭";
    closeBtn.setAttribute("aria-label", "关闭提示");
    closeBtn.onclick = dismiss;
    actions.appendChild(closeBtn);

    toast.append(main, actions);
    host.appendChild(toast);

    timer = setTimeout(dismiss, duration);
  }

  // === Native <dialog> Modal Helper with Focus Restore (Requirement 3 & 7) ===
  function openModalDialog(dialog, initialFocusEl) {
    if (!dialog) return;
    dialog._returnFocus = document.activeElement;
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch (e) {
          dialog.setAttribute("open", "");
        }
      }
    } else {
      dialog.setAttribute("open", "");
    }
    document.body.classList.add("modal-open");
    requestAnimationFrame(function () {
      var target =
        initialFocusEl ||
        dialog.querySelector("input:not([hidden]):not([disabled]), textarea:not([hidden]):not([disabled]), button:not([hidden]):not([disabled])");
      if (target && typeof target.focus === "function") target.focus();
    });
  }

  function closeModalDialog(dialog) {
    if (!dialog) return;
    var wasOpen = Boolean(dialog.open);
    if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
    var stillOpen = document.querySelector("dialog.aid-dialog[open]");
    if (!stillOpen) document.body.classList.remove("modal-open");
    if (wasOpen && dialog._returnFocus && dialog._returnFocus.isConnected && typeof dialog._returnFocus.focus === "function") {
      try {
        dialog._returnFocus.focus();
      } catch (e) {}
    }
    dialog._returnFocus = null;
  }

  // === Theme ===
  function syncThemeUI() {
    if (typeof document === "undefined") return;
    var isDark = document.documentElement.dataset.theme === "dark";
    document.querySelectorAll("#themeBtn, [data-theme-toggle]").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(isDark));
      btn.setAttribute("aria-label", isDark ? "当前深色主题，点击切换为浅色主题" : "当前浅色主题，点击切换为深色主题");
      btn.title = isDark ? "切换为浅色主题 (T)" : "切换为深色主题 (T)";
      var lbl = btn.querySelector(".btn-label");
      if (lbl) lbl.textContent = isDark ? "深色" : "浅色";
    });
  }

  function initTheme() {
    if (typeof document === "undefined") return;
    try {
      var s = localStorage.getItem("theme");
      document.documentElement.dataset.theme =
        s || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      var fs = localStorage.getItem("aid-font-scale") || "md";
      document.documentElement.dataset.fontScale = fs;
    } catch (e) {}
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", syncThemeUI, { once: true });
    } else {
      syncThemeUI();
    }
  }

  function toggleTheme() {
    var s = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = s;
    try {
      localStorage.setItem("theme", s);
    } catch (e) {}
    syncThemeUI();
    announce(s === "dark" ? "已切换为深色主题" : "已切换为浅色主题", { tone: "ok" });
  }

  function getFontScale() {
    try {
      return localStorage.getItem("aid-font-scale") || "md";
    } catch (e) {
      return "md";
    }
  }

  function setFontScale(scale) {
    var next = ["sm", "md", "lg"].indexOf(scale) >= 0 ? scale : "md";
    try {
      document.documentElement.dataset.fontScale = next;
      localStorage.setItem("aid-font-scale", next);
    } catch (e) {}
    var map = { sm: "小号", md: "中号", lg: "大号" };
    announce("阅读字号已调整为" + (map[next] || "中号"), { tone: "ok" });
    return next;
  }

  // === Clipboard Copy Helper ===
  async function copyText(text, label) {
    var desc = label || "链接";
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      announce("已复制" + desc, { tone: "ok" });
      return true;
    } catch (e) {
      announce("复制" + desc + "失败，请手动复制地址栏链接", { tone: "error" });
      return false;
    }
  }

  // === Tablist Arrow Keyboard Helper (Requirement 3 & 8) ===
  function bindTablistKeyboard(container) {
    if (!container || container._kbdBound) return;
    container._kbdBound = true;
    container.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
      var tabs = Array.from(container.querySelectorAll('[role="tab"]:not([hidden]):not([disabled])'));
      if (!tabs.length) return;
      var idx = tabs.indexOf(document.activeElement);
      if (idx < 0) return;
      e.preventDefault();
      var nextIdx = idx;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = tabs.length - 1;
      tabs[nextIdx].focus();
      tabs[nextIdx].click();
    });
  }

  // === Native Confirmation <dialog> (Requirement 11) ===
  var confirmResolver = null;

  function ensureConfirmUI() {
    var dlg = document.getElementById("confirmDialog");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "confirmDialog";
    dlg.className = "aid-dialog confirm-dialog";
    dlg.setAttribute("aria-modal", "true");
    dlg.setAttribute("aria-labelledby", "confirmTitle");
    dlg.setAttribute("aria-describedby", "confirmDesc");
    dlg.innerHTML =
      '<div class="dlg-head"><h2 id="confirmTitle">请确认操作</h2>' +
      '<button type="button" class="labeled-btn" id="confirmCloseBtn">' + icon("x") + '<span class="btn-label">关闭</span></button></div>' +
      '<div class="dlg-body"><p id="confirmDesc"></p><div id="confirmDetail" class="dlg-detail" hidden></div></div>' +
      '<div class="dlg-foot">' +
      '<button type="button" class="labeled-btn" id="confirmCancelBtn">取消</button>' +
      '<button type="button" class="labeled-btn primary" id="confirmOkBtn">确认</button>' +
      "</div>";
    document.body.appendChild(dlg);

    function finish(val) {
      var res = confirmResolver;
      confirmResolver = null;
      closeModalDialog(dlg);
      if (res) res(Boolean(val));
    }

    dlg.addEventListener("cancel", function (e) {
      e.preventDefault();
      finish(false);
    });
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) finish(false);
    });
    document.getElementById("confirmCloseBtn").onclick = function () { finish(false); };
    document.getElementById("confirmCancelBtn").onclick = function () { finish(false); };
    document.getElementById("confirmOkBtn").onclick = function () { finish(true); };
    return dlg;
  }

  function confirmAction(opts) {
    opts = opts || {};
    var dlg = ensureConfirmUI();
    if (confirmResolver) {
      confirmResolver(false);
      confirmResolver = null;
    }
    document.getElementById("confirmTitle").textContent = opts.title || "请确认操作";
    document.getElementById("confirmDesc").textContent = opts.description || "请确认是否继续执行此操作。";
    var detailEl = document.getElementById("confirmDetail");
    if (opts.detail) {
      detailEl.textContent = opts.detail;
      detailEl.hidden = false;
    } else {
      detailEl.textContent = "";
      detailEl.hidden = true;
    }
    var cancelBtn = document.getElementById("confirmCancelBtn");
    var okBtn = document.getElementById("confirmOkBtn");
    cancelBtn.textContent = opts.cancelText || "取消";
    okBtn.textContent = opts.confirmText || "确认";
    okBtn.className = "labeled-btn " + (opts.danger ? "danger" : "primary");

    return new Promise(function (resolve) {
      confirmResolver = resolve;
      openModalDialog(dlg, okBtn);
    });
  }

  // === Native Shortcuts Help <dialog> (Requirement 8) ===
  function ensureHelpUI() {
    var dlg = document.getElementById("helpDialog");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "helpDialog";
    dlg.className = "aid-dialog help-dialog";
    dlg.setAttribute("aria-modal", "true");
    dlg.setAttribute("aria-labelledby", "helpDialogTitle");
    dlg.innerHTML =
      '<div class="dlg-head"><h2 id="helpDialogTitle">键盘快捷键与操作说明</h2>' +
      '<button type="button" class="labeled-btn" id="helpCloseBtn">' + icon("x") + '<span class="btn-label">关闭</span></button></div>' +
      '<div class="dlg-body">' +
      '<table class="kbd-table"><thead><tr><th>快捷键</th><th>功能说明</th></tr></thead><tbody>' +
      '<tr><td><kbd class="kbd-key">⌘K</kbd> / <kbd class="kbd-key">Ctrl+K</kbd></td><td>打开或关闭全局命令面板（可搜索全部功能、分类、日期与标的）</td></tr>' +
      '<tr><td><kbd class="kbd-key">/</kbd></td><td>在首页聚焦搜索框；在详情或行情页打开命令面板</td></tr>' +
      '<tr><td><kbd class="kbd-key">J</kbd> / <kbd class="kbd-key">↓</kbd></td><td>下一条情报或标的 / 速览抽屉切换下一篇</td></tr>' +
      '<tr><td><kbd class="kbd-key">K</kbd> / <kbd class="kbd-key">↑</kbd></td><td>上一条情报或标的 / 速览抽屉切换上一篇</td></tr>' +
      '<tr><td><kbd class="kbd-key">Enter</kbd></td><td>打开当前选中的情报速览或标的详情</td></tr>' +
      '<tr><td><kbd class="kbd-key">O</kbd></td><td>在独立页面打开当前情报</td></tr>' +
      '<tr><td><kbd class="kbd-key">S</kbd></td><td>收藏或移除当前情报（移除前确认并支持 8 秒撤销）</td></tr>' +
      '<tr><td><kbd class="kbd-key">A</kbd></td><td>打开 AI 深度追问面板</td></tr>' +
      '<tr><td><kbd class="kbd-key">R</kbd></td><td>重新读取当前页面数据（仅刷新视图，不触发后台抓取）</td></tr>' +
      '<tr><td><kbd class="kbd-key">T</kbd></td><td>切换浅色 / 深色主题</td></tr>' +
      '<tr><td><kbd class="kbd-key">?</kbd></td><td>打开本快捷键帮助窗口</td></tr>' +
      '<tr><td><kbd class="kbd-key">Esc</kbd></td><td>关闭当前弹窗、命令面板或抽屉，并归位焦点</td></tr>' +
      "</tbody></table></div>" +
      '<div class="dlg-foot"><button type="button" class="labeled-btn primary" id="helpDoneBtn">我知道了</button></div>';
    document.body.appendChild(dlg);
    dlg.addEventListener("cancel", function (e) {
      e.preventDefault();
      closeModalDialog(dlg);
    });
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) closeModalDialog(dlg);
    });
    document.getElementById("helpCloseBtn").onclick = function () { closeModalDialog(dlg); };
    document.getElementById("helpDoneBtn").onclick = function () { closeModalDialog(dlg); };
    return dlg;
  }

  function openShortcutsHelp() {
    var dlg = ensureHelpUI();
    openModalDialog(dlg, document.getElementById("helpDoneBtn"));
    announce("已打开键盘快捷键说明", { tone: "info", silentToast: true });
  }

  // === Native Access Credential / Secret Settings <dialog> (Requirement 12) ===
  function ensureTokenUI() {
    var dlg = document.getElementById("tokenDialog");
    if (dlg) return dlg;
    dlg = document.createElement("dialog");
    dlg.id = "tokenDialog";
    dlg.className = "aid-dialog token-dialog";
    dlg.setAttribute("aria-modal", "true");
    dlg.setAttribute("aria-labelledby", "tokenDialogTitle");
    dlg.innerHTML =
      '<div class="dlg-head"><h2 id="tokenDialogTitle">AI 追问访问凭证设置</h2>' +
      '<button type="button" class="labeled-btn" id="tokenCloseBtn">' + icon("x") + '<span class="btn-label">关闭</span></button></div>' +
      '<div class="dlg-body">' +
      '<div class="secret-status-line"><span>当前状态：</span><span id="tokenStatusBadge" class="status-badge info">未配置</span><span id="tokenMaskedPreview"></span></div>' +
      '<label for="tokenInput"><strong>访问口令 / Token（默认以 * 掩码隐藏）</strong></label>' +
      '<div class="secret-field-row">' +
      '<input type="password" id="tokenInput" autocomplete="off" spellcheck="false" placeholder="输入访问凭证（默认掩码隐藏）" aria-describedby="tokenHint" />' +
      '<button type="button" class="labeled-btn" id="tokenToggleBtn" aria-pressed="false">显示</button>' +
      "</div>" +
      '<p id="tokenHint" class="secret-hint">凭证仅保存在当前浏览器本地，不会在页面明文展示或上传至第三方。如服务端未启用口令校验，可留空使用。</p>' +
      "</div>" +
      '<div class="dlg-foot">' +
      '<button type="button" class="labeled-btn danger" id="tokenClearBtn">清除凭证</button>' +
      '<button type="button" class="labeled-btn" id="tokenCancelBtn">取消</button>' +
      '<button type="button" class="labeled-btn primary" id="tokenSaveBtn">保存凭证</button>' +
      "</div>";
    document.body.appendChild(dlg);

    function resetMask() {
      var inp = document.getElementById("tokenInput");
      var tog = document.getElementById("tokenToggleBtn");
      if (inp) inp.type = "password";
      if (tog) {
        tog.textContent = "显示";
        tog.setAttribute("aria-pressed", "false");
      }
    }

    function refreshTokenState() {
      var cur = "";
      try {
        cur = localStorage.getItem("chat_token") || "";
      } catch (e) {}
      var badge = document.getElementById("tokenStatusBadge");
      var preview = document.getElementById("tokenMaskedPreview");
      var inp = document.getElementById("tokenInput");
      var clearBtn = document.getElementById("tokenClearBtn");
      resetMask();
      if (inp) inp.value = cur;
      if (cur) {
        badge.className = "status-badge ok";
        badge.textContent = "已配置";
        preview.textContent = "掩码：" + maskSecret(cur);
        clearBtn.disabled = false;
      } else {
        badge.className = "status-badge info";
        badge.textContent = "未配置";
        preview.textContent = "当前未设置本地访问凭证";
        clearBtn.disabled = true;
      }
    }

    dlg._refreshTokenState = refreshTokenState;
    dlg.addEventListener("cancel", function (e) {
      e.preventDefault();
      resetMask();
      closeModalDialog(dlg);
    });
    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) {
        resetMask();
        closeModalDialog(dlg);
      }
    });
    document.getElementById("tokenCloseBtn").onclick = function () { resetMask(); closeModalDialog(dlg); };
    document.getElementById("tokenCancelBtn").onclick = function () { resetMask(); closeModalDialog(dlg); };
    document.getElementById("tokenToggleBtn").onclick = function () {
      var inp = document.getElementById("tokenInput");
      var tog = document.getElementById("tokenToggleBtn");
      var showing = inp.type === "text";
      inp.type = showing ? "password" : "text";
      tog.textContent = showing ? "显示" : "隐藏";
      tog.setAttribute("aria-pressed", String(!showing));
      announce(showing ? "已重新掩码隐藏访问凭证" : "已临时显示访问凭证原文，关闭窗口将自动恢复掩码", { tone: "info" });
    };
    document.getElementById("tokenSaveBtn").onclick = function () {
      var val = (document.getElementById("tokenInput").value || "").trim();
      try {
        if (val) localStorage.setItem("chat_token", val);
        else localStorage.removeItem("chat_token");
      } catch (e) {}
      resetMask();
      closeModalDialog(dlg);
      announce(val ? "访问凭证已保存（默认掩码保护：" + maskSecret(val) + "）" : "访问凭证已留空", { tone: "ok" });
    };
    document.getElementById("tokenClearBtn").onclick = async function () {
      var prev = "";
      try {
        prev = localStorage.getItem("chat_token") || "";
      } catch (e) {}
      if (!prev) return;
      var ok = await confirmAction({
        title: "确认清除访问凭证？",
        description: "清除后可在 8 秒内点击撤销恢复。",
        detail: "当前凭证：" + maskSecret(prev),
        confirmText: "确认清除",
        cancelText: "保留凭证",
        danger: true,
      });
      if (!ok) return;
      try {
        localStorage.removeItem("chat_token");
      } catch (e) {}
      refreshTokenState();
      announce("已清除本地访问凭证", {
        tone: "warn",
        actionLabel: "撤销",
        durationMs: 8000,
        onAction: function () {
          try {
            localStorage.setItem("chat_token", prev);
          } catch (e) {}
          refreshTokenState();
          announce("已撤销清除，访问凭证已恢复（掩码保护）", { tone: "ok" });
        },
      });
    };
    return dlg;
  }

  function openTokenDialog() {
    var dlg = ensureTokenUI();
    dlg._refreshTokenState();
    openModalDialog(dlg, document.getElementById("tokenInput"));
  }

  // === API Request & Data Helpers ===
  async function request(params, signal) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, 22000);
    if (signal)
      signal.addEventListener(
        "abort",
        function () {
          controller.abort();
        },
        { once: true },
      );
    try {
      var r = await fetch("/api/news?" + new URLSearchParams(params || {}), {
        signal: controller.signal,
      });
      var d = await r.json();
      if (!r.ok) throw new Error(d.error || "资讯加载失败");
      return d;
    } finally {
      clearTimeout(timer);
    }
  }

  var articles = new Map();
  var articlePending = new Map();
  async function getArticle(id) {
    var key = String(id);
    if (articles.has(key)) return articles.get(key);
    if (articlePending.has(key)) return articlePending.get(key);
    var p = request({ id: key })
      .then(function (d) {
        if (d && d.item) articles.set(key, d.item);
        return d && d.item;
      })
      .finally(function () {
        articlePending.delete(key);
      });
    articlePending.set(key, p);
    return p;
  }

  var timelines = new Map();
  async function getTimeline(id) {
    var key = String(id);
    if (timelines.has(key)) return timelines.get(key);
    var d = await request({ timeline: "1", id: key, limit: 8 });
    var list = (d && d.timeline) || [];
    timelines.set(key, list);
    if (d && d.item && !articles.has(key)) articles.set(key, d.item);
    return list;
  }

  var quoteCache = new Map();
  var QUOTE_TTL = 45000;
  async function fetchQuotes(tickers) {
    var clean = Array.from(
      new Set(
        (tickers || [])
          .map(function (t) {
            return String(t || "").trim().toUpperCase();
          })
          .filter(Boolean),
      ),
    );
    var out = {};
    var missing = [];
    var now = Date.now();
    clean.forEach(function (sym) {
      var hit = quoteCache.get(sym);
      if (hit && now - hit.at < QUOTE_TTL) out[sym] = hit.val;
      else missing.push(sym);
    });
    if (!missing.length) return out;
    try {
      var ctrl = new AbortController();
      var tm = setTimeout(function () {
        ctrl.abort();
      }, 6000);
      var res = await fetch("/api/quote?symbol=" + encodeURIComponent(missing.join(",")), {
        signal: ctrl.signal,
      }).finally(function () {
        clearTimeout(tm);
      });
      if (!res.ok) return out;
      var data = await res.json();
      (data.quotes || []).forEach(function (q) {
        if (q && q.symbol) {
          var sym = String(q.symbol).toUpperCase();
          quoteCache.set(sym, { at: Date.now(), val: q });
          out[sym] = q;
        }
      });
    } catch (e) {}
    return out;
  }

  function coverHTML(n, opts) {
    var img = safeUrl(n.image);
    if (!img) return "";
    try {
      if (new URL(img).hostname === "img.ithome.com")
        img = "/api/image?id=" + encodeURIComponent(n.id);
    } catch (e) {}
    return (
      '<div class="cover"><img class="photo" ' +
      (opts && opts.eager ? 'fetchpriority="high"' : 'loading="lazy"') +
      ' decoding="async" src="' +
      esc(img) +
      '" alt="" onerror="this.parentElement.remove()"></div>'
    );
  }

  function strongStocks(n) {
    return (n.stocks || []).filter(function (s) {
      return s && s.name && s.confidence !== "low";
    });
  }

  function highlightNumbers(text) {
    var safe = esc(text);
    return safe.replace(
      /(?:US\$|\$|€|£|¥|HK\$)?\d+(?:[.,]\d+)?(?:\s*(?:%|个百分点|万亿|千亿|百亿|十亿|亿|百万|万|千|倍|nm|μm|GWh|MWh|kWh|MW|GW|kW|GB|TB|PB|MB|GHz|MHz|ms|秒|分钟|小时|天|年|美元|欧元|港元|人民币|元|万台|万辆|万人|家|座|台|颗|公里|伏|°C|℃|马力|牛·米|B|M|K))+/gi,
      function (m) {
        return '<mark class="num-hi">' + m + "</mark>";
      },
    );
  }

  function hydrateInlineQuotes(rootEl) {
    if (!rootEl) return;
    var slots = rootEl.querySelectorAll("[data-inline-q]");
    if (!slots.length) return;
    var tickers = [];
    slots.forEach(function (el) {
      var tk = String(el.dataset.inlineQ || "").trim().toUpperCase();
      if (tk && tickers.indexOf(tk) < 0) tickers.push(tk);
    });
    if (!tickers.length) return;
    fetchQuotes(tickers.slice(0, 30)).then(function (quotes) {
      slots.forEach(function (el) {
        var tk = String(el.dataset.inlineQ || "").trim().toUpperCase();
        var q = quotes[tk];
        if (!q || typeof q.changePercent !== "number") return;
        el.className = "st-chg " + changeToneClass(q.changePercent);
        el.textContent = formatChangeText(q.changePercent);
      });
    });
  }

  function stockImpactMeta(s) {
    var imp = String((s && s.impact) || "").toLowerCase();
    if (imp === "bullish") return { cls: "bullish", label: "利好" };
    if (imp === "bearish") return { cls: "bearish", label: "利空" };
    return { cls: "neutral", label: "相关" };
  }

  function stockTag(s) {
    if (!s || !s.name) return "";
    var meta = stockImpactMeta(s);
    var badge = '<span class="imp-tag ' + meta.cls + '">' + meta.label + "</span>";
    var inner =
      badge +
      '<span class="st-nm">' +
      esc(s.name) +
      "</span>" +
      (s.ticker
        ? ' <span class="tk">' +
          esc(s.ticker) +
          '</span><span class="st-chg" data-inline-q="' +
          esc(s.ticker) +
          '"></span>'
        : "");
    if (!s.ticker) {
      return (
        '<span class="stock-pill ' +
        meta.cls +
        '" title="' +
        esc(s.reason || s.name) +
        '">' +
        inner +
        "</span>"
      );
    }
    return (
      '<a class="stock-pill ' +
      meta.cls +
      '" href="stock.html?symbol=' +
      encodeURIComponent(s.ticker) +
      '" data-ticker="' +
      esc(s.ticker) +
      '" title="' +
      esc((meta.label !== "相关" ? "[" + meta.label + "] " : "") + (s.reason || s.name)) +
      '">' +
      inner +
      "</a>"
    );
  }

  function storage(key, value) {
    try {
      if (arguments.length > 1) localStorage.setItem(key, JSON.stringify(value));
      else return JSON.parse(localStorage.getItem(key) || "null");
    } catch (e) {}
    return null;
  }

  function bookmarks() {
    return storage("aid-bookmarks") || [];
  }

  function setBookmarks(list) {
    storage("aid-bookmarks", (list || []).slice(0, 300));
  }

  function toggleBookmark(n) {
    if (!n || !n.id) return false;
    var list = bookmarks();
    var exists = list.some(function (x) {
      return x.id === n.id;
    });
    list = list.filter(function (x) {
      return x.id !== n.id;
    });
    if (!exists)
      list.unshift({
        id: n.id,
        title: n.title,
        summary: n.summary,
        category: n.category,
        source: n.source,
        ts: n.ts,
        stocks: n.stocks || [],
        importance: n.importance,
        whyItMatters: n.whyItMatters,
        takeaways: n.takeaways,
      });
    setBookmarks(list);
    return !exists;
  }

  function isBookmarked(id) {
    return bookmarks().some(function (n) {
      return n.id === id;
    });
  }

  // Destructive bookmark removal requires confirm + 8s undo (Requirement 11)
  async function requestBookmarkToggle(n, onChanged) {
    if (!n || !n.id) return false;
    var already = isBookmarked(n.id);
    if (!already) {
      toggleBookmark(n);
      if (onChanged) onChanged(true);
      announce("已加入收藏：" + (n.title || "该情报"), { tone: "ok" });
      return true;
    }
    var ok = await confirmAction({
      title: "确认移除收藏？",
      description: "移除后可在 8 秒内点击「撤销」恢复该条收藏。",
      detail: n.title || "",
      confirmText: "确认移除",
      cancelText: "保留收藏",
      danger: true,
    });
    if (!ok) return true;
    var prevSnapshot = bookmarks().slice();
    toggleBookmark(n);
    if (onChanged) onChanged(false);
    announce("已移除收藏：" + (n.title || "该情报"), {
      tone: "warn",
      actionLabel: "撤销",
      durationMs: 8000,
      onAction: function () {
        setBookmarks(prevSnapshot);
        if (onChanged) onChanged(true);
        announce("已撤销移除，收藏已恢复", { tone: "ok" });
      },
    });
    return false;
  }

  async function clearAllBookmarks(onChanged) {
    var prev = bookmarks().slice();
    if (!prev.length) {
      announce("当前收藏夹为空", { tone: "info" });
      return false;
    }
    var ok = await confirmAction({
      title: "确认清空全部收藏？",
      description: "将清空当前全部 " + prev.length + " 条收藏，清空后 8 秒内可撤销恢复。",
      confirmText: "确认清空",
      cancelText: "取消",
      danger: true,
    });
    if (!ok) return false;
    setBookmarks([]);
    if (onChanged) onChanged([]);
    announce("已清空全部 " + prev.length + " 条收藏", {
      tone: "warn",
      actionLabel: "撤销",
      durationMs: 8000,
      onAction: function () {
        setBookmarks(prev);
        if (onChanged) onChanged(prev);
        announce("已撤销清空，已恢复 " + prev.length + " 条收藏", { tone: "ok" });
      },
    });
    return true;
  }

  function readSet() {
    return new Set(storage("aid-read") || []);
  }

  function markRead(id) {
    if (!id) return;
    var list = storage("aid-read") || [];
    if (list.indexOf(id) < 0) list.push(id);
    storage("aid-read", list.slice(-2000));
  }

  function markAllRead(ids) {
    var list = storage("aid-read") || [];
    var set = new Set(list);
    (ids || []).forEach(function (id) {
      if (id && !set.has(id)) {
        set.add(id);
        list.push(id);
      }
    });
    storage("aid-read", list.slice(-2000));
  }

  function setReadList(list) {
    storage("aid-read", (list || []).slice(-2000));
  }

  function getReadList() {
    return (storage("aid-read") || []).slice();
  }

  function isRead(id) {
    return (storage("aid-read") || []).indexOf(id) >= 0;
  }

  function deepDivePrompts(news) {
    var subject = (strongStocks(news)[0] && strongStocks(news)[0].name) || news.category || "这项技术";
    return [
      {
        label: "拆解核心技术突破",
        q: "请用清晰简洁的要点，拆解这篇报道里最核心的技术/事实突破是什么，和此前方案相比有哪些实质变化？",
      },
      {
        label: "产业链与受益标的",
        q: "基于这篇报道，梳理对" + subject + "及上下游产业链的实质影响，涉及哪些关键公司或赛道机会？",
      },
      {
        label: "竞品对比与风险",
        q: "把这篇进展放到全球同行竞争格局里看，目前处于什么位置？落地还面临哪些关键不确定性或风险？",
      },
    ];
  }

  function renderIntelligenceBody(container, news, bodyText, opts) {
    opts = opts || {};
    var rawBody =
      (bodyText && String(bodyText).trim()) || (news.body && String(news.body).trim()) || "";
    if (rawBody) rawBody = rawBody.replace(/\\r\\n|\\n/g, "\n");
    var fallbackBody = news.summary || "这条资讯的正文暂未整理完成，可先查看原文报道。";
    var paras = rawBody ? rawBody.split(/\n+/).filter(function (p) { return p.trim(); }) : [fallbackBody];

    var html = "";
    html += '<div class="intel-header">';
    html += '<div class="article-meta">';
    html += '<span class="chip">' + esc(news.category) + "</span>";
    html += signalBadgeHTML(news);
    if (news.source) html += '<span class="meta-source">' + esc(news.source) + "</span>";
    var timeText = relTime(news.ts) || news.time;
    if (timeText) {
      html +=
        '<span class="dot" aria-hidden="true"></span><time datetime="' +
        esc(news.ts || "") +
        '" title="' +
        esc(dateLabel(news.ts)) +
        '">' +
        esc(timeText) +
        "</time>";
    }
    html += '<span class="dot" aria-hidden="true"></span><span class="read-time">' + esc(readMinutes(rawBody, news.summary)) + "</span>";
    html += "</div>";
    html += "<h1>" + esc(news.title) + "</h1>";
    html += "</div>";

    var takeaways = Array.isArray(news.takeaways) ? news.takeaways.filter(Boolean) : [];
    var why = news.whyItMatters ? String(news.whyItMatters).trim() : "";
    if (why || takeaways.length || news.summary) {
      html += '<section class="intel-brief" aria-label="3秒情报提要">';
      html += '<div class="intel-brief-head"><span class="intel-kicker">3 秒读懂</span>';
      html += '<div class="font-switch" role="group" aria-label="阅读字号调节">';
      var curScale = getFontScale();
      [["sm", "小号"], ["md", "中号"], ["lg", "大号"]].forEach(function (pair) {
        var active = curScale === pair[0];
        html +=
          '<button type="button" class="font-btn' +
          (active ? " active" : "") +
          '" data-scale="' +
          pair[0] +
          '" aria-pressed="' +
          active +
          '">' +
          pair[1] +
          "</button>";
      });
      html += "</div></div>";
      if (why) {
        html += '<div class="intel-why"><strong>核心影响</strong><span>' + esc(why) + "</span></div>";
      }
      if (takeaways.length) {
        html += '<ul class="intel-points">';
        takeaways.forEach(function (pt) {
          html += "<li>" + highlightNumbers(pt) + "</li>";
        });
        html += "</ul>";
      } else if (news.summary) {
        html += '<p class="intel-summary">' + highlightNumbers(news.summary) + "</p>";
      }
      html += "</section>";
    }

    html += coverHTML(news, { eager: true });

    html += '<div class="article-body">';
    if (opts.loadingBody && !rawBody) {
      html +=
        '<div class="skeleton-lines" aria-busy="true"><div class="skel-line"></div><div class="skel-line"></div><div class="skel-line short"></div></div>';
    } else {
      paras.forEach(function (p) {
        html += "<p>" + esc(p.trim()) + "</p>";
      });
    }
    html += "</div>";

    var stocks = strongStocks(news);
    var weak = (news.stocks || []).filter(function (s) {
      return s && s.name && s.confidence === "low";
    });
    if (stocks.length) {
      html += '<section class="stockbox" aria-label="关联标的与行情"><div class="stockbox-head"><h3>关联标的 · 利好利空与实时行情</h3><span class="stockbox-note">AI 推断 · 非投资建议</span></div>';
      stocks.forEach(function (s) {
        var meta = stockImpactMeta(s);
        var href = s.ticker ? "stock.html?symbol=" + encodeURIComponent(s.ticker) : "stock.html";
        html +=
          '<a class="row stock-live-row" href="' +
          href +
          '" data-ticker="' +
          esc(s.ticker || "") +
          '"><div class="stock-live-main"><div class="stock-live-top"><span class="imp-pill ' +
          meta.cls +
          '">' +
          (meta.cls === "neutral" ? "中性" : meta.label) +
          '</span><span class="nm">' +
          esc(s.name) +
          "</span>" +
          (s.ticker ? ' <span class="stock-pill rel">' + esc(s.ticker) + "</span>" : "") +
          "</div>" +
          (s.reason ? '<div class="stock-reason">' + esc(s.reason) + "</div>" : "") +
          '</div><div class="stock-live-quote" data-quote-slot="' +
          esc(s.ticker || "") +
          '">' +
          (s.ticker ? '<span class="q-loading">行情读取中…</span>' : "") +
          "</div></a>";
      });
      html += "</section>";
    }
    if (weak.length) {
      html +=
        '<details class="weak-stocks"><summary>展开弱关联标的（' +
        weak.length +
        ' 个）</summary><div class="stockbox" style="margin-top:8px">';
      weak.forEach(function (s) {
        var href = s.ticker ? "stock.html?symbol=" + encodeURIComponent(s.ticker) : "stock.html";
        html +=
          '<a class="row" href="' +
          href +
          '"><div><span class="nm">' +
          esc(s.name) +
          "</span>" +
          (s.ticker ? ' <span class="stock-pill rel">' + esc(s.ticker) + "</span>" : "") +
          (s.reason ? '<div class="stock-reason">' + esc(s.reason) + "</div>" : "") +
          "</div></a>";
      });
      html += "</div></details>";
    }

    var prompts = deepDivePrompts(news);
    html += '<section class="deepdive-box" aria-label="AI 深度追问">';
    html += '<div class="deepdive-head"><span>AI 深度追问</span><small>点击填入推荐问题，确认后再发送</small></div>';
    html += '<div class="deepdive-chips">';
    prompts.forEach(function (p, i) {
      html +=
        '<button type="button" class="deepdive-chip" data-prompt-idx="' +
        i +
        '">' +
        icon("message-circle") +
        "<span>" +
        esc(p.label) +
        "</span></button>";
    });
    html += "</div></section>";

    var sourceUrl = safeUrl(news.url);
    var savedNow = isBookmarked(news.id);
    html += '<div class="article-actions" role="group" aria-label="情报操作">';
    if (sourceUrl) {
      html +=
        '<a class="action-pill primary" href="' +
        esc(sourceUrl) +
        '" target="_blank" rel="noopener noreferrer">查看原文 ↗</a>';
    }
    html +=
      '<button type="button" class="action-pill' +
      (savedNow ? " selected" : "") +
      '" data-action="save" aria-pressed="' +
      savedNow +
      '">' +
      icon("bookmark") +
      "<span>" +
      (savedNow ? "已收藏" : "收藏") +
      "</span></button>";
    html +=
      '<button type="button" class="action-pill" data-action="copy">' +
      icon("share-2") +
      "<span>复制链接</span></button>";
    html +=
      '<button type="button" class="action-pill" data-action="share">' +
      icon("share-2") +
      "<span>分享</span></button>";
    if (opts.inDrawer) {
      html +=
        '<a class="action-pill" href="detail.html?id=' +
        encodeURIComponent(news.id) +
        '">打开独立页</a>';
    }
    html += "</div>";

    html +=
      '<section class="timeline-section" data-timeline-box hidden aria-label="事件演进时间轴"><div class="timeline-head"><h2>事件演进时间轴</h2><span>检索全库历史脉络</span></div><div class="timeline-list" data-timeline-list></div></section>';

    container.innerHTML = html;

    var cov = container.querySelector(".cover");
    if (cov) {
      cov.style.aspectRatio = "16 / 9";
      cov.style.marginBottom = "18px";
    }

    container.querySelectorAll(".font-btn").forEach(function (btn) {
      btn.onclick = function () {
        var next = setFontScale(btn.dataset.scale);
        container.querySelectorAll(".font-btn").forEach(function (b) {
          var active = b.dataset.scale === next;
          b.classList.toggle("active", active);
          b.setAttribute("aria-pressed", String(active));
        });
      };
    });

    container.querySelectorAll(".deepdive-chip").forEach(function (btn) {
      btn.onclick = function () {
        var p = prompts[Number(btn.dataset.promptIdx)];
        if (p) openChat({ focus: news, prompt: p.q });
      };
    });

    var saveBtn = container.querySelector('[data-action="save"]');
    if (saveBtn) {
      saveBtn.onclick = function () {
        requestBookmarkToggle(news, function (active) {
          saveBtn.classList.toggle("selected", active);
          saveBtn.setAttribute("aria-pressed", String(active));
          var sp = saveBtn.querySelector("span");
          if (sp) sp.textContent = active ? "已收藏" : "收藏";
          if (opts.onBookmarkChange) opts.onBookmarkChange(news.id, active);
        });
      };
    }

    var copyBtn = container.querySelector('[data-action="copy"]');
    if (copyBtn) {
      copyBtn.onclick = function () {
        var shareUrl = new URL("detail.html?id=" + encodeURIComponent(news.id), location.href).href;
        copyText(shareUrl, "情报链接");
      };
    }

    var shareBtn = container.querySelector('[data-action="share"]');
    if (shareBtn) {
      shareBtn.onclick = async function () {
        var shareUrl = new URL("detail.html?id=" + encodeURIComponent(news.id), location.href).href;
        try {
          if (navigator.share) {
            await navigator.share({ title: news.title, url: shareUrl });
            announce("已调起系统分享面板", { tone: "ok" });
          } else {
            await copyText(shareUrl, "情报分享链接");
          }
        } catch (e) {
          if (e && e.name !== "AbortError") {
            await copyText(shareUrl, "情报分享链接");
          }
        }
      };
    }

    var tickers = stocks.map(function (s) { return s.ticker; }).filter(Boolean);
    if (tickers.length) {
      fetchQuotes(tickers).then(function (quotes) {
        container.querySelectorAll("[data-quote-slot]").forEach(function (slot) {
          var sym = String(slot.dataset.quoteSlot || "").toUpperCase();
          var q = quotes[sym];
          if (!q) {
            slot.innerHTML = '<span class="q-na">查看行情 →</span>';
            return;
          }
          slot.innerHTML =
            '<span class="q-p">' +
            esc(q.currency || "") +
            Number(q.price).toFixed(2) +
            '</span><span class="q-c ' +
            changeToneClass(q.changePercent) +
            '">' +
            esc(formatChangeText(q.changePercent)) +
            "</span>";
        });
      });
    }

    var tlBox = container.querySelector("[data-timeline-box]");
    var tlList = container.querySelector("[data-timeline-list]");
    if (tlBox && tlList && news.id) {
      getTimeline(news.id)
        .then(function (rows) {
          if (!rows || !rows.length) {
            tlBox.hidden = true;
            return;
          }
          tlList.innerHTML = rows
            .map(function (r) {
              return (
                '<a class="tl-item" href="detail.html?id=' +
                encodeURIComponent(r.id) +
                '" data-tl-id="' +
                esc(r.id) +
                '"><span class="tl-dot" aria-hidden="true"></span><div class="tl-body"><div class="tl-meta"><time>' +
                esc(dateLabel(r.ts) || "早期归档") +
                "</time><span>" +
                esc(r.source || "") +
                '</span></div><strong class="tl-title">' +
                esc(r.title) +
                "</strong></div></a>"
              );
            })
            .join("");
          tlBox.hidden = false;
          if (opts.onOpenArticle) {
            tlList.querySelectorAll("[data-tl-id]").forEach(function (a) {
              a.onclick = function (e) {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                var target = rows.find(function (x) { return x.id === a.dataset.tlId; });
                if (target) opts.onOpenArticle(target);
              };
            });
          }
        })
        .catch(function () {
          tlBox.hidden = true;
        });
    }
  }

  // === Zero-Latency Quick Reader Native <dialog> ===
  var readerState = { list: [], index: -1, current: null, onStateChange: null, ticket: 0 };

  function ensureReaderUI() {
    var drawer = document.getElementById("readerDrawer");
    if (drawer) return drawer;
    drawer = document.createElement("dialog");
    drawer.id = "readerDrawer";
    drawer.className = "aid-dialog reader-drawer";
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-label", "情报快速阅读");
    drawer.innerHTML =
      '<div class="reader-progress" id="readerProgress" aria-hidden="true"></div>' +
      '<div class="reader-head">' +
      '<div class="reader-nav-group">' +
      '<button type="button" class="labeled-btn" id="readerPrev" title="上一篇 (K)">' + icon("arrow-left") + '<span class="btn-label">上一篇</span></button>' +
      '<span class="reader-counter" id="readerCounter" aria-live="polite"></span>' +
      '<button type="button" class="labeled-btn reader-next-ico" id="readerNext" title="下一篇 (J)"><span class="btn-label">下一篇</span>' + icon("arrow-left") + "</button>" +
      "</div>" +
      '<div class="reader-head-right">' +
      '<button type="button" class="reader-ask-btn" id="readerAsk">' + icon("message-circle") + "<span>问 AI</span></button>" +
      '<button type="button" class="labeled-btn" id="readerClose" title="关闭 (Esc)">' + icon("x") + '<span class="btn-label">关闭</span></button>' +
      "</div></div>" +
      '<div class="reader-scroll" id="readerScroll"><article class="article reader-article" id="readerBody"></article></div>' +
      '<div class="reader-foot">' +
      '<button type="button" class="reader-foot-btn" id="readerFootPrev">← 上一篇</button>' +
      '<span class="reader-kbd-hint">J / K 切换 · A 问 AI · S 收藏 · Esc 关闭</span>' +
      '<button type="button" class="reader-foot-btn primary" id="readerFootNext">下一篇 →</button>' +
      "</div>";
    document.body.appendChild(drawer);

    drawer.addEventListener("cancel", function (e) {
      e.preventDefault();
      closeReader();
    });
    drawer.addEventListener("click", function (e) {
      if (e.target === drawer) closeReader();
    });
    document.getElementById("readerClose").onclick = closeReader;
    document.getElementById("readerPrev").onclick = function () { stepReader(-1); };
    document.getElementById("readerNext").onclick = function () { stepReader(1); };
    document.getElementById("readerFootPrev").onclick = function () { stepReader(-1); };
    document.getElementById("readerFootNext").onclick = function () { stepReader(1); };
    document.getElementById("readerAsk").onclick = function () {
      if (readerState.current) openChat({ focus: readerState.current });
    };
    var scroller = document.getElementById("readerScroll");
    var bar = document.getElementById("readerProgress");
    scroller.addEventListener("scroll", function () {
      var max = scroller.scrollHeight - scroller.clientHeight;
      var pct = max > 0 ? Math.min(100, Math.max(0, (scroller.scrollTop / max) * 100)) : 0;
      bar.style.width = pct + "%";
    });
    return drawer;
  }

  function updateReaderNav() {
    var hasList = readerState.list.length > 0 && readerState.index >= 0;
    var hasPrev = hasList && readerState.index > 0;
    var hasNext = hasList && readerState.index < readerState.list.length - 1;
    ["readerPrev", "readerFootPrev"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.disabled = !hasPrev;
    });
    ["readerNext", "readerFootNext"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.disabled = !hasNext;
    });
    var counter = document.getElementById("readerCounter");
    if (counter) {
      counter.textContent = hasList ? readerState.index + 1 + " / " + readerState.list.length : "";
    }
  }

  function prefetchNeighbors() {
    if (readerState.index < 0) return;
    [readerState.index + 1, readerState.index - 1].forEach(function (idx) {
      var target = readerState.list[idx];
      if (target && target.id) {
        getArticle(target.id).catch(function () {});
      }
    });
  }

  function stepReader(delta) {
    if (readerState.index < 0) return;
    var nextIdx = readerState.index + delta;
    if (nextIdx < 0 || nextIdx >= readerState.list.length) return;
    openReader(readerState.list[nextIdx], {
      list: readerState.list,
      index: nextIdx,
      onStateChange: readerState.onStateChange,
    });
  }

  function openReader(stub, ctx) {
    if (!stub || !stub.id) return;
    var drawer = ensureReaderUI();
    ctx = ctx || {};
    var ticket = ++readerState.ticket;
    if (Array.isArray(ctx.list)) {
      readerState.list = ctx.list;
      readerState.index =
        typeof ctx.index === "number"
          ? ctx.index
          : ctx.list.findIndex(function (x) { return x.id === stub.id; });
    }
    if (ctx.onStateChange) readerState.onStateChange = ctx.onStateChange;
    readerState.current = stub;
    markRead(stub.id);
    if (readerState.onStateChange) readerState.onStateChange("read", stub.id);

    var bodyEl = document.getElementById("readerBody");
    var scroller = document.getElementById("readerScroll");
    document.getElementById("readerProgress").style.width = "0%";
    scroller.scrollTop = 0;

    if (!drawer.open) {
      openModalDialog(drawer, document.getElementById("readerClose"));
    }

    updateReaderNav();
    var cached = articles.get(String(stub.id));
    var initial = cached ? Object.assign({}, stub, cached) : stub;
    renderIntelligenceBody(bodyEl, initial, initial.body || "", {
      inDrawer: true,
      loadingBody: !initial.body,
      onBookmarkChange: function (id, active) {
        if (readerState.onStateChange) readerState.onStateChange("bookmark", id, active);
      },
      onOpenArticle: function (target) {
        openReader(target, { list: readerState.list, index: -1, onStateChange: readerState.onStateChange });
      },
    });
    announce("已打开速览：" + (initial.title || "情报详情"), { tone: "info", silentToast: true });

    if (!initial.body) {
      getArticle(stub.id)
        .then(function (full) {
          if (ticket !== readerState.ticket || !full) return;
          var merged = Object.assign({}, stub, full);
          readerState.current = merged;
          renderIntelligenceBody(bodyEl, merged, merged.body || "", {
            inDrawer: true,
            onBookmarkChange: function (id, active) {
              if (readerState.onStateChange) readerState.onStateChange("bookmark", id, active);
            },
            onOpenArticle: function (target) {
              openReader(target, { list: readerState.list, index: -1, onStateChange: readerState.onStateChange });
            },
          });
        })
        .catch(function () {});
    }
    prefetchNeighbors();
  }

  function closeReader() {
    var drawer = document.getElementById("readerDrawer");
    if (!drawer || !drawer.open) return;
    closeModalDialog(drawer);
    announce("已关闭快速阅读", { tone: "info", silentToast: true });
  }

  function isReaderOpen() {
    var drawer = document.getElementById("readerDrawer");
    return Boolean(drawer && drawer.open);
  }

  // === Global Command Palette Native <dialog> (Requirement 8 & 9) ===
  var cmdState = {
    timer: null,
    serial: 0,
    symbols: [],
    hotTags: [],
    hotStocks: [],
    onSelectArticle: null,
    onApplyQuery: null,
    activeIdx: 0,
    visibleActions: [],
  };

  function getUniversalCommands() {
    var list = [
      {
        id: "cmd-refresh",
        group: "核心操作",
        title: "刷新当前数据",
        subtitle: "仅重新读取当前视图数据，不触发后台抓取",
        keywords: "刷新 refresh reload 更新 重新读取",
        kbd: "R",
        run: function () {
          if (pageHooks.onRefresh) pageHooks.onRefresh();
          else location.reload();
        },
      },
      {
        id: "cmd-theme",
        group: "核心操作",
        title: "切换深浅主题",
        subtitle: "在浅色与深色阅读模式间切换",
        keywords: "主题 theme dark light 夜间 浅色 深色",
        kbd: "T",
        run: function () { toggleTheme(); },
      },
      {
        id: "cmd-chat",
        group: "核心操作",
        title: "打开 AI 深度追问",
        subtitle: "结合站内情报归档进行对话分析",
        keywords: "ai 问ai 追问 对话 chat 助手",
        kbd: "A",
        run: function () { openChat(); },
      },
      {
        id: "cmd-token",
        group: "安全与设置",
        title: "配置 AI 访问凭证（掩码保护）",
        subtitle: "设置或清除本地 AI 访问 Token，默认 * 隐藏",
        keywords: "凭证 token key 密钥 密码 password 设置 鉴权",
        kbd: "",
        run: function () { openTokenDialog(); },
      },
      {
        id: "cmd-help",
        group: "核心操作",
        title: "查看键盘快捷键帮助",
        subtitle: "查看全站所有键盘快捷键列表",
        keywords: "快捷键 help shortcuts 键盘 帮助 ?",
        kbd: "?",
        run: function () { openShortcutsHelp(); },
      },
      {
        id: "cmd-home",
        group: "页面导航",
        title: "前往情报首页",
        subtitle: "浏览最新科技情报与重磅简报",
        keywords: "首页 情报 index home news",
        kbd: "",
        run: function () {
          if (location.pathname.endsWith("/index.html") || location.pathname === "/") {
            if (pageHooks.onSelectCategory) pageHooks.onSelectCategory("");
          } else {
            location.href = "index.html";
          }
        },
      },
      {
        id: "cmd-stock",
        group: "页面导航",
        title: "前往关联标的实时行情",
        subtitle: "查看美股 / 港股 / A股关联科技标的波动",
        keywords: "行情 股票 标的 stock market 美股 港股 a股",
        kbd: "",
        run: function () { location.href = "stock.html"; },
      },
      {
        id: "cmd-saved",
        group: "核心操作",
        title: "查看我的收藏",
        subtitle: "打开本地收藏的情报列表",
        keywords: "收藏 bookmark saved 夹",
        kbd: "",
        run: function () {
          if (pageHooks.onToggleSaved) pageHooks.onToggleSaved(true);
          else location.href = "index.html?saved=1";
        },
      },
      {
        id: "cmd-view-latest",
        group: "视图与筛选",
        title: "切换视图：最新情报",
        subtitle: "按时间倒序查看最新科技动态",
        keywords: "最新 latest 视图",
        kbd: "",
        run: function () {
          if (pageHooks.onSelectView) pageHooks.onSelectView("latest");
          else location.href = "index.html?view=latest";
        },
      },
      {
        id: "cmd-view-signal",
        group: "视图与筛选",
        title: "切换视图：重磅精选",
        subtitle: "优先展示高信号、一手前沿突破",
        keywords: "重磅 精选 signal 视图",
        kbd: "",
        run: function () {
          if (pageHooks.onSelectView) pageHooks.onSelectView("signal");
          else location.href = "index.html?view=signal";
        },
      },
      {
        id: "cmd-view-global",
        group: "视图与筛选",
        title: "切换视图：海外一手",
        subtitle: "聚焦全球主流科技与科研一手源",
        keywords: "海外 global 英文 一手 视图",
        kbd: "",
        run: function () {
          if (pageHooks.onSelectView) pageHooks.onSelectView("global");
          else location.href = "index.html?view=global";
        },
      },
      {
        id: "cmd-scope-recent",
        group: "视图与筛选",
        title: "切换范围：近期情报",
        subtitle: "仅浏览近期高热科技资讯",
        keywords: "近期 recent 范围",
        kbd: "",
        run: function () {
          if (pageHooks.onSelectScope) pageHooks.onSelectScope(false);
          else location.href = "index.html";
        },
      },
      {
        id: "cmd-scope-archive",
        group: "视图与筛选",
        title: "切换范围：全库归档",
        subtitle: "浏览全部 35,000+ 历史归档时间轴",
        keywords: "全库 归档 历史 archive 范围",
        kbd: "",
        run: function () {
          if (pageHooks.onSelectScope) pageHooks.onSelectScope(true);
          else location.href = "index.html?archive=1";
        },
      },
      {
        id: "cmd-date-today",
        group: "按日期筛选",
        title: "按日期筛选：今天（北京时间）",
        subtitle: "仅查看今日发布的前沿情报",
        keywords: "日期 今天 today 筛选 date",
        kbd: "",
        run: function () {
          if (pageHooks.onApplyDatePreset) pageHooks.onApplyDatePreset(0);
          else {
            var d = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
            location.href = "index.html?from=" + d + "&to=" + d + "&search=1";
          }
        },
      },
      {
        id: "cmd-date-3d",
        group: "按日期筛选",
        title: "按日期筛选：最近 3 天",
        subtitle: "查看近 3 日北京时间归档情报",
        keywords: "日期 最近3天 三天 3d 筛选 date",
        kbd: "",
        run: function () {
          if (pageHooks.onApplyDatePreset) pageHooks.onApplyDatePreset(2);
          else {
            var now = new Date();
            var start = new Date(now.getTime() - 2 * 86400000).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
            var end = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
            location.href = "index.html?from=" + start + "&to=" + end + "&search=1";
          }
        },
      },
      {
        id: "cmd-date-7d",
        group: "按日期筛选",
        title: "按日期筛选：最近 7 天",
        subtitle: "查看近 7 日北京时间归档情报",
        keywords: "日期 最近7天 一周 7d 筛选 date",
        kbd: "",
        run: function () {
          if (pageHooks.onApplyDatePreset) pageHooks.onApplyDatePreset(6);
          else {
            var now = new Date();
            var start = new Date(now.getTime() - 6 * 86400000).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
            var end = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
            location.href = "index.html?from=" + start + "&to=" + end + "&search=1";
          }
        },
      },
      {
        id: "cmd-font-sm",
        group: "安全与设置",
        title: "阅读字号：小号",
        subtitle: "紧凑排版，适合单屏浏览更多内容",
        keywords: "字号 字体 font small 小",
        kbd: "",
        run: function () { setFontScale("sm"); },
      },
      {
        id: "cmd-font-md",
        group: "安全与设置",
        title: "阅读字号：中号（默认）",
        subtitle: "均衡舒适的标准正文大小",
        keywords: "字号 字体 font medium 中",
        kbd: "",
        run: function () { setFontScale("md"); },
      },
      {
        id: "cmd-font-lg",
        group: "安全与设置",
        title: "阅读字号：大号",
        subtitle: "放大正文，提升无障碍可读性",
        keywords: "字号 字体 font large 大",
        kbd: "",
        run: function () { setFontScale("lg"); },
      },
    ];

    if (pageHooks.onToggleUnread) {
      list.push({
        id: "cmd-unread",
        group: "视图与筛选",
        title: "切换「仅看未读」",
        subtitle: "过滤已读条目，专注新情报",
        keywords: "未读 unread 过滤",
        kbd: "",
        run: function () { pageHooks.onToggleUnread(); },
      });
    }
    if (pageHooks.onToggleFilterBar) {
      list.push({
        id: "cmd-filterbar",
        group: "视图与筛选",
        title: "展开 / 收起高级筛选栏",
        subtitle: "按来源、起止日期或关键词组合检索",
        keywords: "筛选 filter 搜索 高级 来源 日期",
        kbd: "/",
        run: function () { pageHooks.onToggleFilterBar(); },
      });
    }
    if (pageHooks.onClearFilters) {
      list.push({
        id: "cmd-clear-filters",
        group: "视图与筛选",
        title: "清除搜索与筛选条件",
        subtitle: "确认后重置筛选，支持 8 秒撤销",
        keywords: "清除 重置 clear reset 筛选 搜索",
        kbd: "",
        run: function () { pageHooks.onClearFilters(); },
      });
    }
    if (pageHooks.onMarkAllRead) {
      list.push({
        id: "cmd-mark-read",
        group: "视图与筛选",
        title: "将当前列表全部标为已读",
        subtitle: "确认后标记已读，支持 8 秒撤销",
        keywords: "已读 mark read 全已读",
        kbd: "",
        run: function () { pageHooks.onMarkAllRead(); },
      });
    }
    if (pageHooks.onSelectMarket) {
      [
        ["ALL", "全部市场标的"],
        ["US", "美股关联标的"],
        ["HK", "港股关联标的"],
        ["CN", "A股关联标的"],
      ].forEach(function (pair) {
        list.push({
          id: "cmd-mkt-" + pair[0],
          group: "行情市场筛选",
          title: "筛选行情：" + pair[1],
          subtitle: "在行情页快速切换市场标签",
          keywords: "行情 市场 " + pair[1] + " " + pair[0],
          kbd: "",
          run: function () { pageHooks.onSelectMarket(pair[0]); },
        });
      });
    }

    // Categories
    list.push({
      id: "cmd-cat-all",
      group: "切换频道 / 分类",
      title: "频道：全部情报",
      subtitle: "显示所有前沿科技分类",
      keywords: "全部 分类 频道 all category",
      kbd: "",
      run: function () {
        if (pageHooks.onSelectCategory) pageHooks.onSelectCategory("");
        else location.href = "index.html";
      },
    });
    cats.forEach(function (cat) {
      list.push({
        id: "cmd-cat-" + cat,
        group: "切换频道 / 分类",
        title: "频道：" + cat,
        subtitle: "切换到「" + cat + "」科技情报流",
        keywords: "频道 分类 category " + cat,
        kbd: "",
        run: function () {
          if (pageHooks.onSelectCategory) pageHooks.onSelectCategory(cat);
          else location.href = "index.html?category=" + encodeURIComponent(cat);
        },
      });
    });

    return list.concat(pageHooks.commands || []);
  }

  function ensureCmdUI() {
    var box = document.getElementById("cmdDialog");
    if (box) return box;
    box = document.createElement("dialog");
    box.id = "cmdDialog";
    box.className = "aid-dialog cmd-dialog";
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "cmdDialogTitle");
    box.innerHTML =
      '<div class="cmd-top"><strong id="cmdDialogTitle">命令面板 · 功能与全库检索</strong>' +
      '<button type="button" class="labeled-btn" id="cmdClose" title="关闭 (Esc)">' + icon("x") + '<span class="btn-label">关闭</span></button></div>' +
      '<div class="cmd-input-row">' +
      icon("search") +
      '<input type="search" id="cmdInput" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="cmdBody" placeholder="输入命令、频道、日期、股票代码或情报关键词（如：主题 / 人工智能 / 今天 / NVDA）" autocomplete="off" />' +
      "</div>" +
      '<div class="cmd-body" id="cmdBody" role="listbox" aria-label="命令与搜索结果"></div>' +
      '<div class="cmd-foot"><span>↑ / ↓ 选择 · Enter 执行</span><span>⌘K 切换 · Esc 关闭</span></div>';
    document.body.appendChild(box);

    box.addEventListener("cancel", function (e) {
      e.preventDefault();
      closeCommandPalette();
    });
    box.addEventListener("click", function (e) {
      if (e.target === box) closeCommandPalette();
    });
    document.getElementById("cmdClose").onclick = closeCommandPalette;

    var input = document.getElementById("cmdInput");
    input.oninput = function () {
      clearTimeout(cmdState.timer);
      var q = input.value.trim();
      renderCmdList(q, null);
      if (q) {
        cmdState.timer = setTimeout(function () {
          runCmdSearch(q);
        }, 180);
      }
    };
    input.onkeydown = function (e) {
      var items = Array.from(document.querySelectorAll("#cmdBody .cmd-action-item"));
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (items.length) setCmdActive((cmdState.activeIdx + 1) % items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (items.length) setCmdActive((cmdState.activeIdx - 1 + items.length) % items.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        var active = items[cmdState.activeIdx];
        if (active) {
          active.click();
        } else {
          var q = input.value.trim();
          if (q) {
            closeCommandPalette();
            if (cmdState.onApplyQuery) cmdState.onApplyQuery(q);
            else location.href = "index.html?q=" + encodeURIComponent(q) + "&search=1";
          }
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeCommandPalette();
      }
    };
    return box;
  }

  function setCmdActive(idx) {
    var items = Array.from(document.querySelectorAll("#cmdBody .cmd-action-item"));
    if (!items.length) {
      cmdState.activeIdx = -1;
      return;
    }
    var bounded = Math.max(0, Math.min(idx, items.length - 1));
    cmdState.activeIdx = bounded;
    var input = document.getElementById("cmdInput");
    items.forEach(function (el, i) {
      var active = i === bounded;
      el.classList.toggle("cmd-active", active);
      el.setAttribute("aria-selected", String(active));
      if (active) {
        if (!el.id) el.id = "cmd-opt-" + i;
        if (input) input.setAttribute("aria-activedescendant", el.id);
        el.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function renderCmdList(q, remoteArticles) {
    var body = document.getElementById("cmdBody");
    if (!body) return;
    var needle = String(q || "").trim().toLowerCase();
    var allCmds = getUniversalCommands();
    var matchedCmds = needle
      ? allCmds.filter(function (c) {
          var hay = (c.title + " " + c.subtitle + " " + c.keywords + " " + c.group).toLowerCase();
          return hay.indexOf(needle) >= 0;
        })
      : allCmds.slice(0, 10);

    var upper = needle.toUpperCase();
    var matchedStocks = cmdState.hotStocks
      .filter(function (s) {
        return !needle || String(s.ticker || "").toUpperCase().includes(upper) || String(s.name || "").toLowerCase().includes(needle);
      })
      .slice(0, needle ? 6 : 5);
    if (needle && matchedStocks.length < 4 && cmdState.symbols.length) {
      cmdState.symbols
        .filter(function (sym) {
          return sym.toUpperCase().includes(upper) && !matchedStocks.some(function (s) { return s.ticker === sym; });
        })
        .slice(0, 4 - matchedStocks.length)
        .forEach(function (sym) {
          matchedStocks.push({ ticker: sym, name: sym });
        });
    }

    var actionRegistry = [];
    var html = "";

    function pushAction(item) {
      var idx = actionRegistry.length;
      actionRegistry.push(item);
      return idx;
    }

    if (needle) {
      var searchIdx = pushAction({
        run: function () {
          closeCommandPalette();
          if (cmdState.onApplyQuery) cmdState.onApplyQuery(q);
          else location.href = "index.html?q=" + encodeURIComponent(q) + "&search=1";
        },
      });
      html +=
        '<div class="cmd-group"><div class="cmd-group-title">全库检索</div><div class="cmd-list">' +
        '<button type="button" role="option" class="cmd-action-item" data-cmd-act="' +
        searchIdx +
        '"><span class="cmd-item-main"><span class="cmd-item-title">在首页搜索全部归档：「' +
        esc(q) +
        '」</span><span class="cmd-item-sub">按关键词检索 35,000+ 历史情报</span></span><kbd class="cmd-item-kbd">Enter</kbd></button></div></div>';
    }

    if (matchedCmds.length) {
      var grouped = {};
      matchedCmds.slice(0, 14).forEach(function (c) {
        if (!grouped[c.group]) grouped[c.group] = [];
        grouped[c.group].push(c);
      });
      Object.keys(grouped).forEach(function (g) {
        html += '<div class="cmd-group"><div class="cmd-group-title">' + esc(g) + '</div><div class="cmd-list">';
        grouped[g].forEach(function (c) {
          var idx = pushAction(c);
          html +=
            '<button type="button" role="option" class="cmd-action-item" data-cmd-act="' +
            idx +
            '"><span class="cmd-item-main"><span class="cmd-item-title">' +
            esc(c.title) +
            '</span><span class="cmd-item-sub">' +
            esc(c.subtitle || "") +
            "</span></span>" +
            (c.kbd ? '<kbd class="cmd-item-kbd">' + esc(c.kbd) + "</kbd>" : "") +
            "</button>";
        });
        html += "</div></div>";
      });
    }

    if (matchedStocks.length) {
      html += '<div class="cmd-group"><div class="cmd-group-title">热议标的与行情直达</div><div class="cmd-list">';
      matchedStocks.forEach(function (s) {
        var idx = pushAction({
          run: function () {
            closeCommandPalette();
            location.href = "stock.html?symbol=" + encodeURIComponent(s.ticker);
          },
        });
        html +=
          '<button type="button" role="option" class="cmd-action-item" data-cmd-act="' +
          idx +
          '"><span class="cmd-item-main"><span class="cmd-item-title">' +
          esc(s.name) +
          "（" +
          esc(s.ticker) +
          '）</span><span class="cmd-item-sub">查看实时行情与关联科技情报</span></span><span class="cmd-item-kbd">行情</span></button>';
      });
      html += "</div></div>";
    }

    if (!needle && cmdState.hotTags.length) {
      html += '<div class="cmd-group"><div class="cmd-group-title">高频热词检索</div><div class="cmd-list">';
      cmdState.hotTags.slice(0, 6).forEach(function (t) {
        var idx = pushAction({
          run: function () {
            document.getElementById("cmdInput").value = t.tag;
            runCmdSearch(t.tag);
          },
        });
        html +=
          '<button type="button" role="option" class="cmd-action-item" data-cmd-act="' +
          idx +
          '"><span class="cmd-item-main"><span class="cmd-item-title">热词：#' +
          esc(t.tag) +
          '</span><span class="cmd-item-sub">快速搜索相关报道</span></span><span class="cmd-item-kbd">热词</span></button>';
      });
      html += "</div></div>";
    }

    if (remoteArticles && remoteArticles.loading) {
      html += '<div class="cmd-empty">正在检索全库归档情报…</div>';
    } else if (remoteArticles && Array.isArray(remoteArticles.items)) {
      html +=
        '<div class="cmd-group"><div class="cmd-group-title">匹配情报（共 ' +
        (remoteArticles.total || 0) +
        ' 条）</div><div class="cmd-list">';
      if (!remoteArticles.items.length) {
        html += '<div class="cmd-empty">未找到包含「' + esc(q) + "」的历史情报</div>";
      } else {
        remoteArticles.items.forEach(function (it) {
          var idx = pushAction({
            run: function () {
              closeCommandPalette();
              if (cmdState.onSelectArticle) cmdState.onSelectArticle(it, remoteArticles.items);
              else location.href = "detail.html?id=" + encodeURIComponent(it.id);
            },
          });
          html +=
            '<button type="button" role="option" class="cmd-action-item" data-cmd-act="' +
            idx +
            '"><span class="cmd-item-main"><span class="cmd-item-title">' +
            esc(it.title) +
            '</span><span class="cmd-item-sub">' +
            esc([it.category, it.source, dateLabel(it.ts)].filter(Boolean).join(" · ")) +
            '</span></span><span class="cmd-item-kbd">情报</span></button>';
        });
      }
      html += "</div></div>";
    }

    if (!html) {
      html = '<div class="cmd-empty">未找到匹配功能或情报，请尝试其他关键词</div>';
    }
    body.innerHTML = html;
    cmdState.visibleActions = actionRegistry;

    body.querySelectorAll("[data-cmd-act]").forEach(function (btn, idx) {
      btn.onclick = function () {
        var act = cmdState.visibleActions[Number(btn.dataset.cmdAct)];
        if (act && act.run) {
          closeCommandPalette();
          act.run();
        }
      };
      btn.onmouseenter = function () {
        setCmdActive(idx);
      };
    });
    setCmdActive(0);
  }

  async function runCmdSearch(q) {
    var ticket = ++cmdState.serial;
    renderCmdList(q, { loading: true });
    try {
      var res = await request({ q: q, limit: 6 });
      if (ticket !== cmdState.serial) return;
      renderCmdList(q, { items: res.items || [], total: res.total || 0 });
    } catch (e) {
      if (ticket === cmdState.serial) {
        renderCmdList(q, { items: [], total: 0 });
      }
    }
  }

  function openCommandPalette(opts) {
    var dialog = ensureCmdUI();
    opts = opts || {};
    if (opts.hotStocks) cmdState.hotStocks = opts.hotStocks;
    if (opts.hotTags) cmdState.hotTags = opts.hotTags;
    if (opts.onSelectArticle) cmdState.onSelectArticle = opts.onSelectArticle;
    if (opts.onApplyQuery) cmdState.onApplyQuery = opts.onApplyQuery;
    if (!cmdState.symbols.length) {
      request({ symbols: "1" })
        .then(function (d) {
          cmdState.symbols = (d && d.symbols) || [];
        })
        .catch(function () {});
    }
    var input = document.getElementById("cmdInput");
    input.value = opts.initialQuery || "";
    openModalDialog(dialog, input);
    if (input.value.trim()) runCmdSearch(input.value.trim());
    else renderCmdList("", null);
  }

  function closeCommandPalette() {
    var dialog = document.getElementById("cmdDialog");
    if (!dialog || !dialog.open) return;
    closeModalDialog(dialog);
  }

  function isCmdOpen() {
    var dialog = document.getElementById("cmdDialog");
    return Boolean(dialog && dialog.open);
  }

  // === Streaming AI Chat Native <dialog> (Requirement 1, 2, 3, 11, 12) ===
  var busy = false,
    seed = null,
    history = [],
    controller = null,
    lastQuestion = "",
    activeSendUndoContext = null;

  function markdown(el, text) {
    if (global.marked && global.DOMPurify) {
      el.innerHTML = DOMPurify.sanitize(marked.parse(text), {
        FORBID_TAGS: ["img", "style", "iframe", "form", "input"],
      });
      el.querySelectorAll("a").forEach(function (a) {
        if (!safeUrl(a.getAttribute("href"))) a.removeAttribute("href");
        else {
          a.target = "_blank";
          a.rel = "noopener noreferrer";
        }
      });
    } else el.textContent = text;
  }

  function addMsg(cls, text) {
    var d = document.createElement("div");
    d.className = "chat-msg " + cls;
    d.textContent = text;
    document.getElementById("chatMsgs").appendChild(d);
    return d;
  }

  function scrollChat() {
    var box = document.getElementById("chatMsgs");
    if (box) box.scrollTop = box.scrollHeight;
  }

  function setChatStatus(text, tone) {
    var status = document.getElementById("chatStatus");
    if (!status) return;
    status.textContent = text || "";
    status.className = "chat-status" + (tone ? " " + tone : "");
    status.setAttribute("role", tone === "err" ? "alert" : "status");
  }

  function resetChatImmediate() {
    if (controller) controller.abort();
    history = [];
    var msgs = document.getElementById("chatMsgs");
    if (msgs) msgs.replaceChildren();
    lastQuestion = "";
    activeSendUndoContext = null;
    var retryBtn = document.getElementById("chatRetry");
    if (retryBtn) retryBtn.hidden = true;
    var undoBtn = document.getElementById("chatUndoSend");
    if (undoBtn) undoBtn.hidden = true;
    setChatStatus("", "");
  }

  async function requestResetChat() {
    var msgs = document.getElementById("chatMsgs");
    if (!msgs || (!msgs.children.length && !history.length)) {
      announce("当前 AI 对话为空，无需清空", { tone: "info" });
      return;
    }
    var ok = await confirmAction({
      title: "确认清空当前 AI 对话？",
      description: "将清空当前全部对话记录，清空后 8 秒内可点击「撤销」恢复。",
      confirmText: "确认清空",
      cancelText: "取消",
      danger: true,
    });
    if (!ok) return;
    var prevHistory = history.slice();
    var prevHtml = msgs.innerHTML;
    var prevQuestion = lastQuestion;
    resetChatImmediate();
    announce("已清空当前 AI 对话", {
      tone: "warn",
      actionLabel: "撤销",
      durationMs: 8000,
      onAction: function () {
        history = prevHistory;
        msgs.innerHTML = prevHtml;
        lastQuestion = prevQuestion;
        scrollChat();
        announce("已撤销清空，AI 对话已恢复", { tone: "ok" });
      },
    });
  }

  function undoActiveOrLastSend() {
    if (!activeSendUndoContext) return;
    var ctx = activeSendUndoContext;
    activeSendUndoContext = null;
    if (controller) {
      ctx.abortedByUndo = true;
      controller.abort();
    }
    history = ctx.prevHistory.slice();
    if (ctx.userEl && ctx.userEl.parentElement) ctx.userEl.remove();
    if (ctx.replyEl && ctx.replyEl.parentElement) ctx.replyEl.remove();
    var input = document.getElementById("chatInput");
    if (input) {
      input.value = ctx.question;
      input.focus();
    }
    var undoBtn = document.getElementById("chatUndoSend");
    if (undoBtn) undoBtn.hidden = true;
    var retryBtn = document.getElementById("chatRetry");
    if (retryBtn) retryBtn.hidden = true;
    setChatStatus("已撤销发送，原问题已回填至输入框", "warn");
    announce("已撤销本次 AI 追问，原问题已回填至输入框", { tone: "warn" });
  }

  function ensureChatUI() {
    var panel = document.getElementById("chatPanel");
    if (panel) return panel;
    panel = document.createElement("dialog");
    panel.id = "chatPanel";
    panel.className = "aid-dialog chat-panel";
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "chatTitle");
    panel.innerHTML =
      '<div class="chat-head">' +
      '<div class="chat-head-meta"><strong id="chatTitle">问 AI</strong><span id="chatFocus" class="sub"></span></div>' +
      '<div class="chat-head-btns">' +
      '<button type="button" class="labeled-btn" id="chatTokenBtn" title="配置 AI 访问凭证（掩码保护）"><span class="btn-label">访问凭证</span></button>' +
      '<button type="button" class="labeled-btn" id="chatNew" title="清空对话（需确认，可撤销）">' + icon("rotate-ccw") + '<span class="btn-label">清空对话</span></button>' +
      '<button type="button" class="labeled-btn" id="chatClose" title="关闭 (Esc)">' + icon("x") + '<span class="btn-label">关闭</span></button>' +
      "</div></div>" +
      '<div class="chat-msgs" id="chatMsgs" aria-live="polite"></div>' +
      '<div class="chat-status-row"><div class="chat-status" id="chatStatus" role="status" aria-live="polite"></div>' +
      '<div class="chat-status-actions">' +
      '<button id="chatUndoSend" type="button" class="mini-pill" hidden>撤销并回填</button>' +
      '<button id="chatRetry" type="button" class="mini-pill" hidden>重试</button>' +
      "</div></div>" +
      '<form class="chat-input" id="chatForm">' +
      '<textarea id="chatInput" rows="2" maxlength="1000" placeholder="输入问题，点击「发送」前将弹出确认，支持随时停止并回填" aria-label="向 AI 提问"></textarea>' +
      '<button id="chatSend" class="labeled-btn send" type="submit" title="发送问题">' + icon("arrow-up") + '<span class="btn-label">发送</span></button>' +
      '<button id="chatStop" class="labeled-btn" type="button" title="停止生成并回填原问题" hidden>' + icon("square") + '<span class="btn-label">停止</span></button>' +
      "</form>";
    document.body.appendChild(panel);

    panel.addEventListener("cancel", function (e) {
      e.preventDefault();
      closeChat();
    });
    panel.addEventListener("click", function (e) {
      if (e.target === panel) closeChat();
    });
    document.getElementById("chatClose").onclick = closeChat;
    document.getElementById("chatNew").onclick = requestResetChat;
    document.getElementById("chatTokenBtn").onclick = openTokenDialog;
    document.getElementById("chatUndoSend").onclick = undoActiveOrLastSend;
    document.getElementById("chatStop").onclick = function () {
      if (controller) controller.abort();
    };
    document.getElementById("chatRetry").onclick = function () {
      sendChat(lastQuestion, { skipConfirm: false });
    };
    document.getElementById("chatForm").onsubmit = function (e) {
      e.preventDefault();
      sendChat();
    };
    document.getElementById("chatInput").onkeydown = function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendChat();
      }
    };
    return panel;
  }

  async function sendChat(retry, opts) {
    if (busy) return;
    opts = opts || {};
    var input = document.getElementById("chatInput");
    var q = retry || input.value.trim();
    if (!q) {
      announce("请先输入想要追问的问题", { tone: "warn" });
      input.focus();
      return;
    }

    if (!opts.skipConfirm) {
      var previewDetail = (seed ? "聚焦报道：" + seed.title + "\n" : "") + "问题内容：" + q;
      var ok = await confirmAction({
        title: "确认发送 AI 追问？",
        description: "发送后可随时点击「停止」或「撤销并回填」中止并将原问题还原至输入框。",
        detail: previewDetail,
        confirmText: "确认发送",
        cancelText: "返回编辑",
        danger: false,
      });
      if (!ok) {
        input.focus();
        announce("已取消发送，问题仍保留在输入框中", { tone: "info" });
        return;
      }
    }

    var preceding = history.slice();
    lastQuestion = q;
    var userEl = !retry ? addMsg("me", q) : null;
    input.value = "";
    busy = true;
    controller = new AbortController();
    document.getElementById("chatSend").hidden = true;
    document.getElementById("chatStop").hidden = false;
    document.getElementById("chatRetry").hidden = true;
    document.getElementById("chatUndoSend").hidden = false;
    setChatStatus("加载中：正在连接 AI 服务…", "warn");
    announce("已发送 AI 追问，正在生成回答…", { tone: "loading", silentToast: true });

    var reply = addMsg("ai", "");
    var sendCtx = {
      question: q,
      prevHistory: preceding,
      userEl: userEl,
      replyEl: reply,
      abortedByUndo: false,
    };
    activeSendUndoContext = sendCtx;

    var answer = "",
      completed = false;
    try {
      var headers = {
        "content-type": "application/json",
        accept: "text/event-stream",
      };
      try {
        var token = localStorage.getItem("chat_token");
        if (token) headers["x-chat-token"] = token;
      } catch (e) {}
      var r = await fetch("/api/chat", {
        method: "POST",
        headers: headers,
        signal: controller.signal,
        body: JSON.stringify({
          question: q,
          focusId: seed && seed.id,
          history: preceding,
        }),
      });
      if (!r.ok) {
        var error = await r.json();
        throw new Error(error.error || "请求失败");
      }
      if (!String(r.headers.get("content-type")).includes("text/event-stream")) {
        var data = await r.json();
        if (!data.answer) throw new Error(data.error || "未收到回答");
        answer = data.answer;
        completed = true;
        markdown(reply, answer);
      } else {
        var reader = r.body.getReader(),
          decoder = new TextDecoder(),
          buffer = "";
        function event(chunk) {
          var lines = chunk.split("\n");
          var type = (lines.find(function (l) { return l.startsWith("event:"); }) || "").slice(6).trim();
          var payload = lines
            .filter(function (l) { return l.startsWith("data:"); })
            .map(function (l) { return l.slice(5).trim(); })
            .join("\n");
          if (!payload) return;
          var d = JSON.parse(payload);
          if (type === "status") setChatStatus("处理中：" + d.text, "warn");
          if (type === "delta") {
            answer += d.text;
            markdown(reply, answer);
            scrollChat();
          }
          if (type === "error") throw new Error(d.error);
          if (type === "done") {
            completed = true;
            answer = d.answer;
            markdown(reply, answer);
          }
        }
        while (true) {
          var piece = await reader.read();
          if (piece.done) break;
          buffer += decoder.decode(piece.value, { stream: true });
          buffer = buffer.replace(/\r\n/g, "\n");
          var pos;
          while ((pos = buffer.indexOf("\n\n")) >= 0) {
            event(buffer.slice(0, pos));
            buffer = buffer.slice(pos + 2);
          }
        }
        if (buffer.trim()) event(buffer);
        if (!completed) throw new Error("连接中断，请重试。");
      }
      history = preceding
        .concat([
          { role: "user", content: q },
          { role: "assistant", content: answer },
        ])
        .slice(-8);
      setChatStatus("已完成回答", "ok");
      announce("AI 回答已生成", {
        tone: "ok",
        actionLabel: "撤销并回填",
        durationMs: 8000,
        onAction: undoActiveOrLastSend,
      });
    } catch (e) {
      if (sendCtx.abortedByUndo) {
        return;
      }
      if (!answer) reply.remove();
      if (e.name === "AbortError") {
        input.value = q;
        input.focus();
        setChatStatus("已停止生成，原问题已回填输入框", "warn");
        announce("已停止生成，原问题已回填输入框", { tone: "warn" });
      } else {
        setChatStatus("错误：" + e.message, "err");
        announce("AI 追问失败：" + e.message, { tone: "error" });
      }
      document.getElementById("chatRetry").hidden = false;
    } finally {
      busy = false;
      controller = null;
      document.getElementById("chatSend").hidden = false;
      document.getElementById("chatStop").hidden = true;
      scrollChat();
    }
  }

  function openChat(opts) {
    var panel = ensureChatUI();
    opts = opts || {};
    var next = opts.focus || null;
    if (seed && next && seed.id !== next.id) resetChatImmediate();
    seed = next;
    document.getElementById("chatFocus").textContent = seed ? "当前聚焦：" + seed.title : "全库科技情报助手";
    var input = document.getElementById("chatInput");
    if (opts.prompt) {
      input.value = opts.prompt;
    }
    if (!panel.open) {
      openModalDialog(panel, input);
    } else {
      input.focus();
    }
    if (opts.prompt) {
      setChatStatus("已填入推荐问题，可编辑后点击「发送」确认提交", "info");
      announce("已填入推荐追问，确认后点击「发送」提交", { tone: "info" });
    }
  }

  function closeChat() {
    var panel = document.getElementById("chatPanel");
    if (!panel || !panel.open) return;
    closeModalDialog(panel);
  }

  function isChatOpen() {
    var panel = document.getElementById("chatPanel");
    return Boolean(panel && panel.open);
  }

  function registerPageHooks(hooks) {
    Object.assign(pageHooks, hooks || {});
  }

  // === Global Keyboard Shortcuts (Requirement 8) ===
  if (typeof document !== "undefined") {
    document.addEventListener("keydown", function (e) {
      var tag = (e.target && e.target.tagName) || "";
      var typing =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target && e.target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isCmdOpen()) closeCommandPalette();
        else openCommandPalette();
        return;
      }

      if (typing) return;

      var confirmOpen = document.getElementById("confirmDialog") && document.getElementById("confirmDialog").open;
      var tokenOpen = document.getElementById("tokenDialog") && document.getElementById("tokenDialog").open;
      var helpOpen = document.getElementById("helpDialog") && document.getElementById("helpDialog").open;
      if (confirmOpen || tokenOpen || helpOpen || isCmdOpen() || isChatOpen()) return;

      if (e.key === "?") {
        e.preventDefault();
        openShortcutsHelp();
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        if (pageHooks.onSearch) pageHooks.onSearch();
        else openCommandPalette();
        return;
      }
      if ((e.key === "t" || e.key === "T") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleTheme();
        return;
      }
      if ((e.key === "r" || e.key === "R") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (pageHooks.onRefresh) pageHooks.onRefresh();
        return;
      }
      if (isReaderOpen()) {
        if (e.key === "j" || e.key === "J" || e.key === "ArrowDown") {
          e.preventDefault();
          stepReader(1);
        } else if (e.key === "k" || e.key === "K" || e.key === "ArrowUp") {
          e.preventDefault();
          stepReader(-1);
        } else if (e.key === "a" || e.key === "A") {
          e.preventDefault();
          if (readerState.current) openChat({ focus: readerState.current });
        } else if (e.key === "s" || e.key === "S") {
          e.preventDefault();
          if (readerState.current) {
            requestBookmarkToggle(readerState.current, function (active) {
              var sb = document.querySelector('#readerBody [data-action="save"]');
              if (sb) {
                sb.classList.toggle("selected", active);
                sb.setAttribute("aria-pressed", String(active));
                if (sb.querySelector("span")) sb.querySelector("span").textContent = active ? "已收藏" : "收藏";
              }
              if (readerState.onStateChange) readerState.onStateChange("bookmark", readerState.current.id, active);
            });
          }
        } else if (e.key === "o" || e.key === "O") {
          if (readerState.current) location.href = "detail.html?id=" + encodeURIComponent(readerState.current.id);
        }
      }
    });
  }

  global.AID = {
    esc: esc,
    highlightNumbers: highlightNumbers,
    hydrateInlineQuotes: hydrateInlineQuotes,
    safeUrl: safeUrl,
    icon: icon,
    relTime: relTime,
    dateLabel: dateLabel,
    clockLabel: clockLabel,
    formatChangeText: formatChangeText,
    changeToneClass: changeToneClass,
    readMinutes: readMinutes,
    signalBadgeHTML: signalBadgeHTML,
    updateHealth: updateHealth,
    maskSecret: maskSecret,
    catOrder: cats,
    initTheme: initTheme,
    syncThemeUI: syncThemeUI,
    toggleTheme: toggleTheme,
    getFontScale: getFontScale,
    setFontScale: setFontScale,
    announce: announce,
    copyText: copyText,
    bindTablistKeyboard: bindTablistKeyboard,
    confirmAction: confirmAction,
    openShortcutsHelp: openShortcutsHelp,
    openTokenDialog: openTokenDialog,
    registerPageHooks: registerPageHooks,
    request: request,
    getArticle: getArticle,
    getTimeline: getTimeline,
    fetchQuotes: fetchQuotes,
    coverHTML: coverHTML,
    strongStocks: strongStocks,
    stockTag: stockTag,
    bookmarks: bookmarks,
    setBookmarks: setBookmarks,
    toggleBookmark: toggleBookmark,
    requestBookmarkToggle: requestBookmarkToggle,
    clearAllBookmarks: clearAllBookmarks,
    isBookmarked: isBookmarked,
    readSet: readSet,
    markRead: markRead,
    markAllRead: markAllRead,
    getReadList: getReadList,
    setReadList: setReadList,
    isRead: isRead,
    renderIntelligenceBody: renderIntelligenceBody,
    openReader: openReader,
    closeReader: closeReader,
    isReaderOpen: isReaderOpen,
    openCommandPalette: openCommandPalette,
    closeCommandPalette: closeCommandPalette,
    isCmdOpen: isCmdOpen,
    openChat: openChat,
    closeChat: closeChat,
    isChatOpen: isChatOpen,
    bindChatControls: ensureChatUI,
    getParam: function (key) {
      return new URLSearchParams(location.search).get(key);
    },
    loadNews: function (_, cb) {
      request({ limit: 60 })
        .then(function (d) {
          cb(d.items, d.digest);
        })
        .catch(function () {
          cb([], null);
        });
    },
    loadBody: function (id) {
      return getArticle(id).then(function (n) {
        return n.body || "";
      });
    },
    findNewsById: function (_, id, cb) {
      getArticle(id)
        .then(cb)
        .catch(function () {
          cb(null);
        });
    },
  };
  initTheme();
})(window);
