(function () {
  var A = window.AID,
    items = [],
    category = "",
    query = "",
    view = "latest",
    unreadOnly = false,
    offset = 0,
    next = null,
    busy = false,
    version = "",
    saved = false,
    archive = false,
    source = "",
    from = "",
    to = "",
    viewData = null,
    feedMeta = null,
    pulseData = null,
    serial = 0,
    kbdIndex = -1;

  var feed = document.getElementById("feed"),
    more = document.getElementById("more");
  var $ = function (id) {
    return document.getElementById(id);
  };

  function bjDateString(daysAgo) {
    var d = new Date(Date.now() - (daysAgo || 0) * 86400000);
    return d.toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  }

  function readLocation() {
    var p = new URLSearchParams(location.search);
    category = p.get("category") || "";
    query = p.get("q") || "";
    source = p.get("source") || "";
    from = p.get("from") || "";
    to = p.get("to") || "";
    archive = p.get("archive") === "1";
    saved = p.get("saved") === "1";
    var urlView = p.get("view");
    if (urlView === "latest" || urlView === "signal" || urlView === "global" || urlView === "wire") {
      view = urlView === "wire" ? "latest" : urlView;
    } else {
      try {
        view = localStorage.getItem("aid-view-v2") || "latest";
      } catch (e) {
        view = "latest";
      }
    }
    unreadOnly = p.get("unread") === "1";
    $("searchInput").value = query;
    $("fromFilter").value = from;
    $("toFilter").value = to;
    $("sourceFilter").value = source;
    var showSearch = Boolean(p.get("search") === "1" || query || source || from || to);
    $("searchBar").hidden = !showSearch;
    $("searchBtn").setAttribute("aria-expanded", String(showSearch));
  }

  function saveView() {
    var url = new URL(location.href);
    var values = {
      category: category,
      q: query,
      source: source,
      from: from,
      to: to,
      view: view !== "latest" ? view : "",
      unread: unreadOnly ? "1" : "",
      archive: archive ? "1" : "",
      saved: saved ? "1" : "",
      search: $("searchBar").hidden ? "" : "1",
    };
    Object.keys(values).forEach(function (key) {
      if (values[key]) url.searchParams.set(key, values[key]);
      else url.searchParams.delete(key);
    });
    var state = Object.assign({}, history.state, { aidFeed: null });
    if (viewData)
      state.aidFeed = {
        url: url.href,
        data: Object.assign({}, viewData, { items: items, nextOffset: next }),
        offset: offset,
        scrollY: window.scrollY,
      };
    try {
      history.replaceState(state, "", url);
    } catch (e) {
      history.replaceState({ aidFeed: null }, "", url);
    }
  }

  function restoreView() {
    readLocation();
    var snapshot = history.state && history.state.aidFeed;
    if (snapshot && snapshot.url === location.href && snapshot.data) {
      serial++;
      busy = false;
      offset = snapshot.offset || 0;
      applyData(snapshot.data, false);
      feed.setAttribute("aria-busy", "false");
      more.disabled = false;
      $("refreshBtn").disabled = false;
      A.announce("已恢复当前归档情报（共 " + (snapshot.data.total || items.length) + " 条）", {
        tone: "ok",
        silentToast: true,
      });
      requestAnimationFrame(function () {
        window.scrollTo(0, snapshot.scrollY || 0);
      });
    } else {
      load(false, { silentNotice: true });
    }
  }

  function skeletonHTML() {
    var rows = [];
    for (var i = 0; i < 6; i++) {
      rows.push(
        '<div class="skel-card"><div class="skel-main"><div class="skel-line title"></div><div class="skel-line"></div><div class="skel-line short"></div></div><div class="skel-thumb"></div></div>',
      );
    }
    return rows.join("");
  }

  function visibleItems() {
    if (!unreadOnly) return items;
    var read = A.readSet();
    return items.filter(function (n) {
      return !read.has(n.id);
    });
  }

  function itemHTML(n, idx) {
    var read = A.isRead(n.id);
    var tierClass = n.signalTier === "S" ? " tier-s" : n.signalTier === "A" ? " tier-a" : "";
    var bookmarked = A.isBookmarked(n.id);
    var stocks = A.strongStocks(n).slice(0, 3);
    var takeaways = Array.isArray(n.takeaways) ? n.takeaways.filter(Boolean).slice(0, 2) : [];
    var takeawaysHTML = takeaways.length
      ? '<ul class="item-facts">' +
        takeaways
          .map(function (pt) {
            return "<li>" + A.highlightNumbers(pt) + "</li>";
          })
          .join("") +
        "</ul>"
      : "";
    var timeClock = n.ts ? A.clockLabel(n.ts) : "";
    var timeRel = A.relTime(n.ts) || n.time || "";
    var detailHref = "detail.html?id=" + encodeURIComponent(n.id);

    return (
      '<article class="item' +
      tierClass +
      (read ? " read" : "") +
      (idx === kbdIndex ? " kbd-active" : "") +
      '" data-id="' +
      A.esc(n.id) +
      '" data-idx="' +
      idx +
      '"><div class="item-head"><div class="item-kicker-row">' +
      (timeClock
        ? '<time class="item-clock" datetime="' +
          A.esc(n.ts || "") +
          '" title="' +
          A.esc(A.dateLabel(n.ts)) +
          '">' +
          A.esc(timeClock) +
          "</time>"
        : "") +
      (timeRel ? '<span class="item-rel">' + A.esc(timeRel) + "</span>" : "") +
      '<span class="chip">' +
      A.esc(n.category) +
      "</span>" +
      A.signalBadgeHTML(n) +
      '<span class="meta-src">' +
      A.esc(n.source) +
      "</span></div></div>" +
      '<div class="item-copy"><a class="item-title" href="' +
      detailHref +
      '" data-open-id="' +
      A.esc(n.id) +
      '">' +
      A.esc(n.title) +
      "</a>" +
      (!takeaways.length && !n.whyItMatters && n.summary
        ? '<p class="item-summary">' + A.highlightNumbers(n.summary) + "</p>"
        : "") +
      "</div>" +
      A.coverHTML(n) +
      takeawaysHTML +
      (n.whyItMatters
        ? '<p class="item-why"><strong>洞察</strong> ' + A.highlightNumbers(n.whyItMatters) + "</p>"
        : "") +
      (stocks.length
        ? '<div class="item-stocks">' + stocks.map(A.stockTag).join("") + "</div>"
        : "") +
      '<div class="item-actions-bar" role="group" aria-label="条目操作">' +
      '<button type="button" class="card-act-btn" data-quick-id="' + A.esc(n.id) + '">' + A.icon("newspaper") + "<span>速览</span></button>" +
      '<a class="card-act-btn" href="' + detailHref + '">独立页</a>' +
      '<button type="button" class="card-act-btn" data-copy-id="' + A.esc(n.id) + '">' + A.icon("share-2") + "<span>复制链接</span></button>" +
      '<button type="button" class="card-ask-btn" data-ask-id="' + A.esc(n.id) + '">' + A.icon("message-circle") + "<span>问 AI</span></button>" +
      '<button type="button" class="save-btn' + (bookmarked ? " selected" : "") + '" data-id="' + A.esc(n.id) + '" aria-pressed="' + bookmarked + '">' + A.icon("bookmark") + "<span>" + (bookmarked ? "已收藏" : "收藏") + "</span></button>" +
      "</div></article>"
    );
  }

  function handleReaderSync(kind, id, active) {
    if (kind === "read") {
      var card = feed.querySelector('.item[data-id="' + id + '"]');
      if (card) card.classList.add("read");
      if (unreadOnly) render();
    } else if (kind === "bookmark") {
      var btn = feed.querySelector('.save-btn[data-id="' + id + '"]');
      if (btn) {
        btn.classList.toggle("selected", Boolean(active));
        btn.setAttribute("aria-pressed", String(Boolean(active)));
        var sp = btn.querySelector("span");
        if (sp) sp.textContent = active ? "已收藏" : "收藏";
      }
      if (saved) {
        items = A.bookmarks();
        $("resultCount").textContent = items.length + " 条";
        render();
      }
    }
  }

  function setActiveCard(nextIdx) {
    var list = visibleItems();
    if (!list.length) {
      kbdIndex = -1;
      return;
    }
    kbdIndex = Math.max(0, Math.min(nextIdx, list.length - 1));
    var cards = feed.querySelectorAll("article.item");
    cards.forEach(function (card, i) {
      var active = i === kbdIndex;
      card.classList.toggle("kbd-active", active);
      if (active) {
        card.scrollIntoView({ block: "nearest", behavior: "smooth" });
        var titleLink = card.querySelector(".item-title");
        if (titleLink) titleLink.focus({ preventScroll: true });
      }
    });
  }

  function render() {
    var list = visibleItems();
    if (kbdIndex >= list.length) kbdIndex = list.length - 1;
    feed.innerHTML = list.length
      ? list
          .map(function (n, idx) {
            return itemHTML(n, idx);
          })
          .join("")
      : '<div class="empty">' +
        (saved
          ? "当前尚未收藏情报，可点击任意条目上的「收藏」加入"
          : unreadOnly
            ? "当前列表已全部读完"
            : "没有匹配的资讯") +
        "</div>";
    more.hidden = next == null || saved;

    feed.querySelectorAll(".save-btn").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var n = items.find(function (x) {
          return x.id === b.dataset.id;
        });
        if (!n) return;
        A.requestBookmarkToggle(n, function (selected) {
          b.classList.toggle("selected", selected);
          b.setAttribute("aria-pressed", String(selected));
          var sp = b.querySelector("span");
          if (sp) sp.textContent = selected ? "已收藏" : "收藏";
          if (saved) {
            items = A.bookmarks();
            $("resultCount").textContent = items.length + " 条";
            render();
          }
          saveView();
        });
      };
    });

    feed.querySelectorAll("[data-copy-id]").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var url = new URL("detail.html?id=" + encodeURIComponent(b.dataset.copyId), location.href).href;
        A.copyText(url, "情报链接");
      };
    });

    feed.querySelectorAll("[data-quick-id]").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var id = b.dataset.quickId;
        var idx = list.findIndex(function (x) { return x.id === id; });
        if (idx >= 0) {
          kbdIndex = idx;
          A.openReader(list[idx], { list: list, index: idx, onStateChange: handleReaderSync });
        }
      };
    });

    feed.querySelectorAll(".card-ask-btn").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var n = list.find(function (x) {
          return x.id === b.dataset.askId;
        });
        if (n) {
          A.openChat({
            focus: n,
            prompt: "请用最精炼的要点解读这篇情报的核心突破、对相关上市公司的利好/利空逻辑，以及接下来最值得关注的催化。",
          });
        }
      };
    });

    feed.querySelectorAll("a[data-open-id]").forEach(function (link) {
      link.onclick = function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        var id = link.dataset.openId;
        var idx = list.findIndex(function (x) { return x.id === id; });
        if (idx >= 0) {
          kbdIndex = idx;
          A.openReader(list[idx], { list: list, index: idx, onStateChange: handleReaderSync });
        }
      };
    });

    A.hydrateInlineQuotes(feed);
  }

  function showStatus(s) {
    if (!s) return;
    var health = A.updateHealth(s);
    var btn = $("updateStatus");
    var txt = btn.querySelector(".status-text");
    var label =
      health.state === "error" || health.state === "stalled"
        ? health.label
        : health.state === "partial"
          ? "部分波动"
          : (s.checkedAt ? "正常 " + A.clockLabel(s.checkedAt) : "已同步");
    if (txt) txt.textContent = label;
    else btn.textContent = label;
    btn.dataset.state = health.state;
    btn.classList.toggle("warning", health.state === "error" || health.state === "stalled");
    btn.title =
      health.label +
      " · " +
      (s.checkedAt ? A.dateLabel(s.checkedAt) : "") +
      " · 本轮新增 " +
      (s.added || 0) +
      " 条（点击展开或收起详情）";

    var failed = (s.sources || []).filter(function (x) {
      return !x.ok;
    });
    var okCount = (s.sources || []).length - failed.length;
    var stateBadgeCls =
      health.state === "ok" ? "ok" : health.state === "partial" ? "warn" : "err";
    var detailsHTML =
      '<p>数据状态 <span class="status-badge ' +
      stateBadgeCls +
      '">' +
      A.esc(health.label) +
      "</span></p>" +
      "<p>最后检查 <strong>" +
      A.esc(A.dateLabel(s.checkedAt) || "暂无") +
      "</strong></p><p>最后入库 <strong>" +
      A.esc(A.dateLabel(s.lastIngestedAt) || "暂无") +
      "</strong></p><p>最新报道 <strong>" +
      A.esc(A.dateLabel(s.latestPublishedAt) || "暂无") +
      "</strong></p><p>本轮新增 <strong>" +
      (s.added || 0) +
      " 条</strong></p>" +
      ((s.sources || []).length
        ? "<p>信源在线 <strong>" + okCount + " / " + s.sources.length + "</strong></p>"
        : "") +
      "<p>待重试 <strong>" +
      (s.pendingRetries || 0) +
      "</strong></p><p>拦截归档 <strong>" +
      (s.exhaustedRetries || 0) +
      "</strong></p>" +
      (s.stale ? '<p class="warning">提示：当前使用缓存归档数据</p>' : "") +
      (s.error ? '<p class="warning">更新错误：' + A.esc(s.error) + "</p>" : "") +
      (failed.length
        ? '<p class="warning">来源波动：' +
          failed
            .map(function (x) {
              return A.esc(x.source);
            })
            .join("、") +
          "</p>"
        : "");
    $("updateDetails").innerHTML = detailsHTML;
    $("updateInfo").innerHTML = detailsHTML;
  }

  function renderDigest(d, pulse, archiveTotal) {
    var showHero = !saved && !query && !source && !from && !to && !category && !archive;
    $("heroSection").hidden = !showHero;
    if (!showHero) return;

    var genTime = d && d.generatedAt ? A.dateLabel(d.generatedAt) : "";
    var globalBadge =
      pulse && typeof pulse.globalRatio === "number"
        ? '<span class="hero-stat">海外一手 ' + pulse.globalRatio + "%</span>"
        : "";
    var totalBadge = archiveTotal
      ? '<span class="hero-stat">归档 ' + Number(archiveTotal).toLocaleString("zh-CN") + " 篇</span>"
      : "";

    $("digest").innerHTML =
      d && d.text
        ? '<div class="digest-hero"><div class="digest-hero-head"><div class="digest-hero-title"><span class="digest-pill">今日简报</span>' +
          (genTime ? '<time class="digest-time">' + A.esc(genTime) + "</time>" : "") +
          '</div><div class="digest-hero-stats">' +
          totalBadge +
          globalBadge +
          '</div></div><p class="digest-hero-text">' +
          A.highlightNumbers(d.text) +
          '</p><div class="digest-hero-foot"><button type="button" class="digest-ask-btn" id="digestAskBtn">' +
          A.icon("message-circle") +
          "<span>AI 深度解读今日主线</span></button></div></div>"
        : "";

    var askBtn = $("digestAskBtn");
    if (askBtn) {
      askBtn.onclick = function () {
        A.openChat({
          prompt: "结合今天的最新科技要闻，用结构化要点总结今日最值得关注的 3 条主线、背后推动力及涉及的核心上市公司。",
        });
      };
    }

    var ids = (d && d.highlights) || [];
    if (!ids.length) {
      $("spotlightWrap").hidden = true;
    } else {
      Promise.all(
        ids.slice(0, 5).map(function (id) {
          return A.getArticle(id).catch(function () {
            return null;
          });
        }),
      ).then(function (ns) {
        var valid = ns.filter(Boolean);
        $("spotlightWrap").hidden = !valid.length;
        if (!valid.length) return;
        $("highlights").innerHTML = valid
          .map(function (n, idx) {
            return (
              '<a class="spotlight-card" href="detail.html?id=' +
              encodeURIComponent(n.id) +
              '" data-spot-idx="' +
              idx +
              '"><div class="spot-top"><span class="chip">' +
              A.esc(n.category) +
              '</span><span class="spot-src">' +
              A.esc(n.source) +
              '</span></div><strong class="spot-title">' +
              A.esc(n.title) +
              "</strong>" +
              (n.whyItMatters
                ? '<span class="spot-why">' + A.esc(n.whyItMatters) + "</span>"
                : '<span class="spot-time">' + A.esc(A.relTime(n.ts) || A.dateLabel(n.ts)) + "</span>") +
              "</a>"
            );
          })
          .join("");
        $("highlights").querySelectorAll("[data-spot-idx]").forEach(function (a) {
          a.onclick = function (e) {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            var idx = Number(a.dataset.spotIdx);
            A.openReader(valid[idx], {
              list: valid,
              index: idx,
              onStateChange: handleReaderSync,
            });
          };
        });
      });
    }

    if (pulse && (pulse.hotStocks.length || pulse.hotTags.length)) {
      var parts = [];
      pulse.hotStocks.slice(0, 8).forEach(function (s) {
        var impCls = s.impact === "bullish" ? "bullish" : s.impact === "bearish" ? "bearish" : "neutral";
        var impTxt = s.impact === "bullish" ? "利好" : s.impact === "bearish" ? "利空" : "热议";
        parts.push(
          '<a class="pulse-chip stock ' +
            impCls +
            '" href="stock.html?symbol=' +
            encodeURIComponent(s.ticker) +
            '"><span class="imp-tag ' +
            impCls +
            '">' +
            impTxt +
            '</span><span>' +
            A.esc(s.name) +
            '</span><small>' +
            A.esc(s.ticker) +
            '</small><span class="st-chg" data-inline-q="' +
            A.esc(s.ticker) +
            '"></span></a>',
        );
      });
      pulse.hotTags.slice(0, 5).forEach(function (t) {
        parts.push(
          '<button type="button" class="pulse-chip tag" data-pulse-tag="' +
            A.esc(t.tag) +
            '">#' +
            A.esc(t.tag) +
            "</button>",
        );
      });
      $("pulseStrip").innerHTML =
        '<span class="pulse-label">多空风向</span><div class="pulse-chips">' +
        parts.join("") +
        "</div>";
      $("pulseStrip").hidden = false;
      $("pulseStrip").querySelectorAll("[data-pulse-tag]").forEach(function (btn) {
        btn.onclick = function () {
          applySearchQuery(btn.dataset.pulseTag);
        };
      });
      A.hydrateInlineQuotes($("pulseStrip"));
    } else {
      $("pulseStrip").hidden = true;
    }
  }

  function renderSidebarPulse(pulse) {
    if (!pulse) return;
    if (pulse.hotCategories && pulse.hotCategories.length) {
      $("sectorCard").hidden = false;
      $("sectorBars").innerHTML = pulse.hotCategories
        .map(function (c) {
          return (
            '<button type="button" class="sector-row" data-sector="' +
            A.esc(c.category) +
            '"><div class="sector-row-top"><span>' +
            A.esc(c.category) +
            "</span><strong>" +
            c.pct +
            '%</strong></div><progress class="sector-progress" max="100" value="' +
            Math.max(4, Math.min(100, Number(c.pct) || 0)) +
            '" aria-label="' +
            A.esc(c.category + " 占比 " + c.pct + "%") +
            '"></progress></button>'
          );
        })
        .join("");
      $("sectorBars").querySelectorAll("[data-sector]").forEach(function (btn) {
        btn.onclick = function () {
          selectCategory(btn.dataset.sector);
        };
      });
    }
    if (pulse.hotStocks && pulse.hotStocks.length) {
      $("stockCard").hidden = false;
      $("hotStocksList").innerHTML = pulse.hotStocks
        .slice(0, 8)
        .map(function (s) {
          return (
            '<a class="hot-stock-row" href="stock.html?symbol=' +
            encodeURIComponent(s.ticker) +
            '" data-side-ticker="' +
            A.esc(s.ticker) +
            '"><div><strong>' +
            A.esc(s.name) +
            '</strong><small>' +
            A.esc(s.ticker) +
            " · " +
            s.count +
            ' 篇提及</small></div><span class="hot-stock-q" data-side-q="' +
            A.esc(s.ticker) +
            '">行情读取中…</span></a>'
          );
        })
        .join("");
      A.fetchQuotes(
        pulse.hotStocks.slice(0, 8).map(function (s) {
          return s.ticker;
        }),
      ).then(function (quotes) {
        $("hotStocksList")
          .querySelectorAll("[data-side-q]")
          .forEach(function (el) {
            var q = quotes[String(el.dataset.sideQ || "").toUpperCase()];
            if (!q) {
              el.textContent = "查看 →";
              return;
            }
            el.className = "hot-stock-q " + A.changeToneClass(q.changePercent);
            el.textContent = A.formatChangeText(q.changePercent);
          });
      });
    }
  }

  function applySearchQuery(q) {
    saved = false;
    query = String(q || "").trim();
    $("searchInput").value = query;
    $("searchBar").hidden = false;
    $("searchBtn").setAttribute("aria-expanded", "true");
    A.announce(query ? "正在搜索「" + query + "」…" : "已清空搜索词", { tone: "loading", silentToast: true });
    load(false, { reason: query ? "搜索「" + query + "」" : "恢复列表" });
  }

  function selectCategory(cat) {
    saved = false;
    category = cat || "";
    load(false, { reason: "切换分类「" + (category || "全部") + "」" });
  }

  function selectView(nextView) {
    view = nextView;
    try {
      localStorage.setItem("aid-view-v2", view);
    } catch (e) {}
    saved = false;
    var map = { latest: "最新", signal: "重磅", global: "海外" };
    load(false, { reason: "切换至「" + (map[view] || view) + "」视图" });
  }

  function selectScope(isArchive) {
    archive = Boolean(isArchive);
    saved = false;
    load(false, { reason: archive ? "切换至「全库归档」" : "切换至「近期情报」" });
  }

  function applyDatePreset(daysAgo) {
    saved = false;
    from = bjDateString(daysAgo);
    to = bjDateString(0);
    $("fromFilter").value = from;
    $("toFilter").value = to;
    $("searchBar").hidden = false;
    $("searchBtn").setAttribute("aria-expanded", "true");
    load(false, { reason: "按日期筛选（" + from + " 至 " + to + "）" });
  }

  function syncToolbarState() {
    $("viewSwitch")
      .querySelectorAll("button")
      .forEach(function (btn) {
        var active = btn.dataset.view === view;
        btn.setAttribute("aria-selected", String(active));
        btn.classList.toggle("active", active);
      });
    $("unreadBtn").setAttribute("aria-pressed", String(unreadOnly));
    $("unreadBtn").classList.toggle("active", unreadOnly);
    $("scopeFilter")
      .querySelectorAll("button")
      .forEach(function (button) {
        button.setAttribute("aria-pressed", String(button.dataset.archive === (archive ? "1" : "0")));
      });
    $("scopeFilter").hidden = Boolean(saved || query || source || from || to);
    $("viewSwitch").hidden = Boolean(saved);
    $("clearSavedBtn").hidden = !saved;
    $("savedBtn").classList.toggle("active", saved);
    $("savedBtn").setAttribute("aria-pressed", String(saved));

    $("tabs")
      .querySelectorAll("button[role='tab']")
      .forEach(function (button) {
        var active = !saved && button.dataset.cat === category;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
      });
  }

  function bindCategoryTabs() {
    $("tabs")
      .querySelectorAll("button[role='tab']")
      .forEach(function (button) {
        button.onclick = function () {
          selectCategory(button.dataset.cat || "");
        };
      });
    A.bindTablistKeyboard($("tabs"));
    A.bindTablistKeyboard($("viewSwitch"));
  }

  function applyData(d, append) {
    feedMeta = d;
    version = d.version;
    if (d.pulse) pulseData = d.pulse;
    items = saved ? A.bookmarks() : append ? items.concat(d.items) : d.items;
    next = saved ? null : d.nextOffset;
    viewData = d;

    var viewTitle =
      view === "signal" ? "重磅精选" : view === "global" ? "海外一手" : "最新情报";
    $("feedTitle").textContent = saved
      ? "我的收藏"
      : query
        ? "搜索：" + query
        : category || (d.scope === "archive" ? "全库归档" : viewTitle);
    $("resultCount").textContent = saved
      ? items.length + " 条收藏"
      : d.total +
        " 条" +
        (d.scope === "recent" && d.categoryTotal
          ? " · 归档 " + Number(d.categoryTotal).toLocaleString("zh-CN") + " 条"
          : "");

    syncToolbarState();
    showStatus(d.status);
    render();

    if (!append) {
      renderDigest(d.digest, pulseData, d.archiveTotal || (d.status && d.status.total));
      if (pulseData) renderSidebarPulse(pulseData);
      $("newNews").hidden = true;
    }

    if ($("sourceFilter").options.length === 1) {
      Object.keys(d.sources || {})
        .sort()
        .forEach(function (name) {
          var option = document.createElement("option");
          option.value = option.textContent = name;
          $("sourceFilter").appendChild(option);
        });
    }
    $("sourceFilter").value = source;
  }

  async function load(append, meta) {
    meta = meta || {};
    var ticket = ++serial;
    busy = true;
    feed.setAttribute("aria-busy", "true");
    more.disabled = true;
    $("refreshBtn").disabled = true;
    if (!append) {
      viewData = null;
      offset = 0;
      items = [];
      kbdIndex = -1;
      feed.innerHTML = skeletonHTML();
    }
    if (meta.reason) {
      A.announce("正在加载：" + meta.reason + "…", { tone: "loading", silentToast: true });
    }
    saveView();
    try {
      if (saved) {
        applyData(
          feedMeta || {
            items: [],
            nextOffset: null,
            version: "",
            sources: {},
            categories: Object.fromEntries(
              A.catOrder.map(function (name) {
                return [name, 1];
              }),
            ),
          },
          false,
        );
        saveView();
        A.announce("已打开「我的收藏」，共 " + items.length + " 条", { tone: "ok" });
        return;
      }
      var params = { limit: 40, offset: offset, view: view };
      if (category) params.category = category;
      if (query) params.q = query;
      if (archive) params.archive = "1";
      if (source) params.source = source;
      if (from) params.from = from;
      if (to) params.to = to;
      var d = await A.request(params);
      if (ticket !== serial) return;
      applyData(d, append);
      saveView();
      if (append) {
        A.announce("已加载更多，当前共展示 " + items.length + " 条情报", { tone: "ok" });
      } else if (meta.reason) {
        A.announce(meta.reason + "完成，共 " + d.total + " 条情报", { tone: "ok" });
      } else if (meta.silentNotice) {
        A.announce("已加载当前归档情报（共 " + d.total + " 条）", { tone: "ok", silentToast: true });
      }
    } catch (e) {
      if (ticket === serial) {
        feed.innerHTML =
          '<div class="empty" role="alert">加载失败：' +
          A.esc(e.message) +
          '<br><button type="button" class="text-btn" id="retryNews">重试加载</button></div>';
        $("retryNews").onclick = function () {
          load(false, { reason: "重新读取数据" });
        };
        A.announce("情报读取失败：" + e.message, { tone: "error" });
      }
    } finally {
      if (ticket === serial) {
        busy = false;
        feed.setAttribute("aria-busy", "false");
        more.disabled = false;
        $("refreshBtn").disabled = false;
      }
    }
  }

  function openSearchPalette() {
    A.openCommandPalette({
      hotStocks: (pulseData && pulseData.hotStocks) || [],
      hotTags: (pulseData && pulseData.hotTags) || [],
      initialQuery: query,
      onApplyQuery: applySearchQuery,
      onSelectArticle: function (target, list) {
        A.openReader(target, {
          list: list || [target],
          index: (list || []).findIndex(function (x) {
            return x.id === target.id;
          }),
          onStateChange: handleReaderSync,
        });
      },
    });
  }

  async function handleClearFilters() {
    var hasCriteria = Boolean(query || source || from || to);
    if (!hasCriteria) {
      $("searchBar").hidden = true;
      $("searchBtn").setAttribute("aria-expanded", "false");
      saveView();
      A.announce("已收起高级筛选栏", { tone: "info" });
      return;
    }
    var prev = { query: query, source: source, from: from, to: to };
    var ok = await A.confirmAction({
      title: "确认清除搜索与筛选条件？",
      description: "清除后将恢复默认列表，8 秒内可点击「撤销」恢复刚才的筛选条件。",
      detail: [
        prev.query ? "关键词：" + prev.query : "",
        prev.source ? "来源：" + prev.source : "",
        prev.from || prev.to ? "日期：" + (prev.from || "不限") + " 至 " + (prev.to || "不限") : "",
      ]
        .filter(Boolean)
        .join(" · "),
      confirmText: "确认清除",
      cancelText: "保留筛选",
      danger: true,
    });
    if (!ok) return;
    $("searchBar").hidden = true;
    $("searchBtn").setAttribute("aria-expanded", "false");
    $("searchInput").value = "";
    $("sourceFilter").value = "";
    $("fromFilter").value = "";
    $("toFilter").value = "";
    query = "";
    source = from = to = "";
    await load(false, { silentNotice: true });
    A.announce("已清除全部搜索与筛选条件", {
      tone: "warn",
      actionLabel: "撤销",
      durationMs: 8000,
      onAction: function () {
        query = prev.query;
        source = prev.source;
        from = prev.from;
        to = prev.to;
        $("searchInput").value = query;
        $("sourceFilter").value = source;
        $("fromFilter").value = from;
        $("toFilter").value = to;
        $("searchBar").hidden = false;
        $("searchBtn").setAttribute("aria-expanded", "true");
        load(false, { reason: "已撤销清除并恢复筛选" });
      },
    });
  }

  async function handleMarkAllRead() {
    var list = visibleItems();
    if (!list.length) {
      A.announce("当前列表没有可标记的条目", { tone: "info" });
      return;
    }
    var ok = await A.confirmAction({
      title: "确认将当前列表全部标为已读？",
      description: "将标记当前 " + list.length + " 条情报为已读，8 秒内可点击「撤销」恢复。",
      confirmText: "确认全部已读",
      cancelText: "取消",
      danger: false,
    });
    if (!ok) return;
    var prevRead = A.getReadList();
    A.markAllRead(
      list.map(function (n) {
        return n.id;
      }),
    );
    render();
    A.announce("已将当前 " + list.length + " 条情报标为已读", {
      tone: "ok",
      actionLabel: "撤销",
      durationMs: 8000,
      onAction: function () {
        A.setReadList(prevRead);
        render();
        A.announce("已撤销「全部已读」操作", { tone: "ok" });
      },
    });
  }

  function handleRefreshReadOnly() {
    // Strictly read-only reload of existing data API; never triggers backend scraping
    saved = false;
    load(false, { reason: "重新读取当前数据" });
  }

  // Bind UI Controls
  bindCategoryTabs();

  $("tabsExpandBtn").onclick = function () {
    var expanded = $("tabs").classList.toggle("expanded");
    this.setAttribute("aria-expanded", String(expanded));
    this.querySelector(".btn-label").textContent = expanded ? "收起分类" : "展开分类";
    A.announce(expanded ? "已展开全部 14 个分类标签" : "已收起分类标签栏", { tone: "info", silentToast: true });
  };

  more.onclick = function () {
    if (!busy && next != null) {
      offset = next;
      load(true);
    }
  };
  $("refreshBtn").onclick = handleRefreshReadOnly;
  $("newNews").onclick = handleRefreshReadOnly;
  $("updateStatus").onclick = function () {
    var open = $("updateInfo").hidden;
    $("updateInfo").hidden = !open;
    this.setAttribute("aria-expanded", String(open));
    A.announce(open ? "已展开系统运行状态详情" : "已收起系统运行状态详情", { tone: "info", silentToast: true });
  };
  $("themeBtn").onclick = A.toggleTheme;
  $("helpBtn").onclick = A.openShortcutsHelp;
  $("chatBtn").onclick = function () {
    A.openChat();
  };
  $("savedBtn").onclick = function () {
    saved = !saved;
    load(false, { reason: saved ? "查看收藏" : "返回情报列表" });
  };
  $("clearSavedBtn").onclick = function () {
    A.clearAllBookmarks(function (nextList) {
      items = nextList;
      $("resultCount").textContent = items.length + " 条收藏";
      render();
      saveView();
    });
  };
  $("cmdTrigger").onclick = openSearchPalette;
  $("searchBtn").onclick = function () {
    var nextOpen = $("searchBar").hidden;
    $("searchBar").hidden = !nextOpen;
    this.setAttribute("aria-expanded", String(nextOpen));
    if (nextOpen) $("searchInput").focus();
    saveView();
    A.announce(nextOpen ? "已展开高级筛选栏" : "已收起高级筛选栏", { tone: "info", silentToast: true });
  };
  $("searchClear").onclick = handleClearFilters;

  $("unreadBtn").onclick = function () {
    unreadOnly = !unreadOnly;
    syncToolbarState();
    render();
    saveView();
    var count = visibleItems().length;
    A.announce(unreadOnly ? "已开启「仅看未读」（当前 " + count + " 条）" : "已显示全部情报（当前 " + count + " 条）", { tone: "ok" });
  };
  $("markAllReadBtn").onclick = handleMarkAllRead;

  $("viewSwitch")
    .querySelectorAll("button")
    .forEach(function (btn) {
      btn.onclick = function () {
        selectView(btn.dataset.view);
      };
    });

  document.querySelectorAll("[data-date-preset]").forEach(function (btn) {
    btn.onclick = function () {
      applyDatePreset(Number(btn.dataset.datePreset));
    };
  });

  var timer;
  $("searchInput").oninput = function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      saved = false;
      query = $("searchInput").value.trim();
      load(false, { reason: query ? "搜索「" + query + "」" : "恢复默认情报" });
    }, 280);
  };
  ["sourceFilter", "fromFilter", "toFilter"].forEach(function (id) {
    $(id).onchange = function () {
      saved = false;
      source = $("sourceFilter").value;
      from = $("fromFilter").value;
      to = $("toFilter").value;
      var desc = [];
      if (source) desc.push("来源：" + source);
      if (from || to) desc.push("日期：" + (from || "不限") + " 至 " + (to || "不限"));
      load(false, { reason: desc.length ? "按" + desc.join("、") + "筛选" : "更新筛选结果" });
    };
  });
  $("scopeFilter")
    .querySelectorAll("button")
    .forEach(function (button) {
      button.onclick = function () {
        selectScope(button.dataset.archive === "1");
      };
    });

  // Register page hooks for Command Palette & global keyboard shortcuts
  A.registerPageHooks({
    onRefresh: handleRefreshReadOnly,
    onSearch: function () {
      $("searchBar").hidden = false;
      $("searchBtn").setAttribute("aria-expanded", "true");
      $("searchInput").focus();
      A.announce("已聚焦搜索输入框", { tone: "info", silentToast: true });
    },
    onSelectCategory: selectCategory,
    onSelectView: selectView,
    onSelectScope: selectScope,
    onApplyDatePreset: applyDatePreset,
    onToggleUnread: function () { $("unreadBtn").click(); },
    onMarkAllRead: handleMarkAllRead,
    onToggleSaved: function (wantSaved) {
      saved = typeof wantSaved === "boolean" ? wantSaved : !saved;
      load(false, { reason: saved ? "查看收藏" : "返回情报列表" });
    },
    onClearFilters: handleClearFilters,
    onToggleFilterBar: function () { $("searchBtn").click(); },
  });

  // Home list keyboard navigation (J/K/Enter/O/S/A/Esc)
  document.addEventListener("keydown", function (e) {
    var tag = (e.target && e.target.tagName) || "";
    var typing =
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      (e.target && e.target.isContentEditable);
    if (typing) return;
    if (document.querySelector("dialog.aid-dialog[open]")) return;

    var list = visibleItems();
    if (e.key === "j" || e.key === "J") {
      e.preventDefault();
      setActiveCard(kbdIndex < 0 ? 0 : kbdIndex + 1);
    } else if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      setActiveCard(kbdIndex <= 0 ? 0 : kbdIndex - 1);
    } else if (e.key === "Enter" && kbdIndex >= 0 && list[kbdIndex] && document.activeElement.tagName !== "BUTTON" && document.activeElement.tagName !== "A") {
      e.preventDefault();
      A.openReader(list[kbdIndex], { list: list, index: kbdIndex, onStateChange: handleReaderSync });
    } else if ((e.key === "o" || e.key === "O") && kbdIndex >= 0 && list[kbdIndex]) {
      e.preventDefault();
      location.href = "detail.html?id=" + encodeURIComponent(list[kbdIndex].id);
    } else if ((e.key === "s" || e.key === "S") && kbdIndex >= 0 && list[kbdIndex]) {
      e.preventDefault();
      var target = list[kbdIndex];
      A.requestBookmarkToggle(target, function (active) {
        handleReaderSync("bookmark", target.id, active);
        saveView();
      });
    } else if (e.key === "a" || e.key === "A") {
      e.preventDefault();
      A.openChat(kbdIndex >= 0 && list[kbdIndex] ? { focus: list[kbdIndex] } : {});
    } else if (e.key === "Escape") {
      if (!$("updateInfo").hidden) {
        $("updateInfo").hidden = true;
        $("updateStatus").setAttribute("aria-expanded", "false");
        $("updateStatus").focus();
      }
    }
  });

  // Read-only status poll (never triggers scraping)
  async function poll() {
    if (document.hidden || busy) return;
    try {
      var s = await A.request({ status: 1 });
      if (viewData) viewData.status = s;
      showStatus(s);
      if (version && s.version && s.version !== version) {
        $("newNews").textContent = "归档有新版本可读取，点击刷新当前视图";
        $("newNews").hidden = false;
      }
    } catch (e) {}
  }
  setInterval(poll, 30000);
  document.addEventListener("visibilitychange", poll);

  history.scrollRestoration = "manual";
  window.addEventListener("pagehide", saveView);
  window.addEventListener("popstate", restoreView);
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) restoreView();
  });
  document.addEventListener(
    "click",
    function (event) {
      if (event.target.closest("a[href]")) saveView();
    },
    true,
  );

  restoreView();
  if (A.getParam("chat") === "1") A.openChat();
})();
