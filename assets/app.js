/* ==========================================================================
   오늘의 줍줍 캘린더 — app.js
   - data/calendar.json 하나만 읽어서 리스트 / 주간 / 월간 세 화면을 그립니다.
   - 날짜 계산은 모두 '한국 시간 기준 날짜 문자열(YYYY-MM-DD)' 비교로 합니다.
   - 데이터 직독 구조: GitHub Pages의 최신 calendar.json을 먼저 읽고,
     실패하면 같은 사이트의 ./data/calendar.json(마지막 배포 사본)으로 대체합니다.
   ========================================================================== */
(function () {
  "use strict";

  /* 데이터만 갱신하는 커밋은 Netlify 빌드를 건너뛰므로, 화면은 GitHub Pages 원본을 먼저 봐야 최신입니다. */
  var DATA_PRIMARY = "https://wodnr2295-design.github.io/ipo-apptech-calendar/data/calendar.json";
  var DATA_FALLBACK = "data/calendar.json";
  var WEEK = ["일", "월", "화", "수", "목", "금", "토"];
  var state = { filter: "all", view: "list", month: null, selected: null };
  var DATA = null;
  var TODAY = null;

  /* ------------------------------------------------------------ utils */
  function pad(n) { return n < 10 ? "0" + n : "" + n; }

  function todayKST() {
    // 브라우저 시간대와 무관하게 한국 날짜를 씁니다.
    var now = new Date();
    var utc = now.getTime() + now.getTimezoneOffset() * 60000;
    var kst = new Date(utc + 9 * 3600000);
    return kst.getFullYear() + "-" + pad(kst.getMonth() + 1) + "-" + pad(kst.getDate());
  }

  function toDate(iso) {
    if (!iso) return null;
    var p = iso.split("-");
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }

  function iso(d) { return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }

  function addDays(isoStr, n) {
    var d = toDate(isoStr);
    d.setUTCDate(d.getUTCDate() + n);
    return iso(d);
  }

  function diffDays(from, to) {
    return Math.round((toDate(to) - toDate(from)) / 86400000);
  }

  function weekday(isoStr) { return WEEK[toDate(isoStr).getUTCDay()]; }

  function md(isoStr) {
    if (!isoStr) return "";
    var p = isoStr.split("-");
    return +p[1] + "." + (+p[2] < 10 ? "0" + (+p[2]) : +p[2]);
  }

  function mdn(isoStr) { return md(isoStr) + "(" + weekday(isoStr) + ")"; }

  // 시작~끝 기간 표기. 한쪽만 있으면 그 날짜만, 같은 날이면 하나만 씁니다.
  function periodText(start, end) {
    if (!start) return "";
    if (!end || end === start) return md(start);
    return md(start) + "~" + md(end);
  }

  function won(n) {
    return typeof n === "number" ? n.toLocaleString("ko-KR") + "원" : "";
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function ddayBadge(target, prefix) {
    if (!target) return el("span", "badge badge-muted", "일정 미정");
    var d = diffDays(TODAY, target);
    var b;
    if (d === 0) b = el("span", "badge badge-today", (prefix || "") + "오늘");
    else if (d > 0) b = el("span", "badge badge-dday", (prefix || "") + "D-" + d);
    else b = el("span", "badge badge-muted", "D+" + Math.abs(d));
    return b;
  }

  /* ------------------------------------------------------------ data → events */
  function isUpcomingIpo(x) { return !!x.applyEnd && diffDays(TODAY, x.applyEnd) >= 0; }

  function ipoStatus(x) {
    if (diffDays(TODAY, x.applyStart) > 0) return "예정";
    if (diffDays(TODAY, x.applyEnd) >= 0) return "청약중";
    return "마감";
  }

  // 필터는 리스트뿐 아니라 주간·월간 화면에도 그대로 적용합니다.
  function passesFilter(e) {
    switch (state.filter) {
      case "applying": return !!e.ipo && ipoStatus(e.ipo) === "청약중";
      case "upcoming": return !!e.ipo && ipoStatus(e.ipo) === "예정";
      case "listing": return e.kind === "listing";
      case "benefit": return e.kind === "deadline";
      case "closing": return e.kind === "deadline" && diffDays(TODAY, e.date) >= 0 && diffDays(TODAY, e.date) <= 7;
      default: return true;
    }
  }

  function buildEvents() {
    var events = [];
    var horizon = function (d) { return d && diffDays(TODAY, d) >= -45; }; // 월간에서 지난 일정도 보이게
    DATA.ipos.forEach(function (x) {
      var status = ipoStatus(x);
      if (status === "청약중") {
        events.push({ kind: "apply", label: "청약중", date: TODAY, ipo: x });
      } else if (status === "예정") {
        events.push({ kind: "apply", label: "청약 시작", date: x.applyStart, ipo: x });
      } else if (horizon(x.applyStart)) {
        events.push({ kind: "apply", label: "청약(지난)", date: x.applyStart, ipo: x, past: true });
      }
      if (x.applyEnd && horizon(x.applyEnd)) {
        events.push({ kind: "applyEnd", label: "청약 마감", date: x.applyEnd, ipo: x, past: diffDays(TODAY, x.applyEnd) < 0 });
      }
      if (x.supplyDemandEnd && horizon(x.supplyDemandEnd) && diffDays(TODAY, x.supplyDemandStart) <= 0) {
        events.push({ kind: "supply", label: "수요예측 마감", date: x.supplyDemandEnd, ipo: x, past: diffDays(TODAY, x.supplyDemandEnd) < 0 });
      }
      if (x.refundDate && horizon(x.refundDate)) {
        events.push({ kind: "refund", label: "환불·납입", date: x.refundDate, ipo: x, past: diffDays(TODAY, x.refundDate) < 0 });
      }
      if (x.listingDate && horizon(x.listingDate)) {
        events.push({ kind: "listing", label: "상장", date: x.listingDate, ipo: x, past: diffDays(TODAY, x.listingDate) < 0 });
      }
    });
    DATA.apptech.forEach(function (a) {
      if (a.deadline && horizon(a.deadline)) {
        events.push({ kind: "deadline", label: a.kind === "apptech" ? "이벤트 마감" : "신청 마감", date: a.deadline, item: a, past: diffDays(TODAY, a.deadline) < 0 });
      }
    });
    return events.filter(passesFilter);
  }

  function count(filter) {
    var n = listRows(filter).length;
    if (filter === "all" || filter === "benefit") {
      n += DATA.apptech.filter(function (a) { return !a.deadline; }).length;
    }
    return n;
  }

  function filteredIpos() {
    var list = DATA.ipos.slice();
    if (state.filter === "applying") list = list.filter(function (x) { return ipoStatus(x) === "청약중"; });
    else if (state.filter === "upcoming") list = list.filter(function (x) { return ipoStatus(x) === "예정"; });
    else if (state.filter === "listing") list = list.filter(function (x) { return x.listingDate && diffDays(TODAY, x.listingDate) >= 0; });
    else if (state.filter === "benefit" || state.filter === "closing") list = [];
    return list;
  }

  function filteredApptech() {
    var list = DATA.apptech.slice();
    if (state.filter === "applying" || state.filter === "upcoming" || state.filter === "listing") return [];
    if (state.filter === "closing") {
      return list.filter(function (a) { return a.deadline && diffDays(TODAY, a.deadline) >= 0 && diffDays(TODAY, a.deadline) <= 7; });
    }
    return list;
  }

  /* ------------------------------------------------------------ renderers */
  function renderTopbar() {
    var updated = document.getElementById("updatedAt");
    if (updated) {
      var t = DATA.updatedAt || "";
      updated.textContent = t ? t.slice(0, 10).replace(/-/g, ".") + " " + t.slice(11, 16) + " 갱신" : "";
    }
    var ds = document.getElementById("todayLabel");
    if (ds) ds.textContent = mdn(TODAY);
    var yr = document.getElementById("year");
    if (yr) yr.textContent = TODAY.slice(0, 4);
  }

  function renderHero() {
    var statToday = document.getElementById("statToday");
    var statWeek = document.getElementById("statWeek");
    var statListing = document.getElementById("statListing");
    var statClosing = document.getElementById("statClosing");

    var applying = DATA.ipos.filter(function (x) { return ipoStatus(x) === "청약중"; });
    statToday.innerHTML = "";
    statToday.appendChild(document.createTextNode(applying.length));
    statToday.appendChild(el("span", null, "종목"));

    var weekEnd = addDays(TODAY, 7);
    var weekStart = DATA.ipos.filter(function (x) { return x.applyStart >= TODAY && x.applyStart <= weekEnd; });
    statWeek.innerHTML = "";
    statWeek.appendChild(document.createTextNode(weekStart.length));
    statWeek.appendChild(el("span", null, "건 시작"));

    var listings = DATA.ipos.filter(function (x) { return x.listingDate && x.listingDate >= TODAY && x.listingDate <= weekEnd; });
    statListing.innerHTML = "";
    statListing.appendChild(document.createTextNode(listings.length));
    statListing.appendChild(el("span", null, "건 상장"));

    var closing = DATA.apptech.filter(function (a) {
      return a.deadline && diffDays(TODAY, a.deadline) >= 0 && diffDays(TODAY, a.deadline) <= 7;
    });
    statClosing.innerHTML = "";
    statClosing.appendChild(document.createTextNode(closing.length));
    statClosing.appendChild(el("span", null, "건 마감"));
  }

  function renderHighlights() {
    var box = document.getElementById("highlights-list") || document.getElementById("highlights");
    if (!box) return;
    box.innerHTML = "";
    var cards = [];

    // 1) 오늘 청약 가능 → 없으면 가장 가까운 청약
    var applying = DATA.ipos.filter(function (x) { return ipoStatus(x) === "청약중"; });
    if (applying.length) {
      var a = applying[0];
      cards.push({ tone: "", kind: "청약중", title: a.name, meta: ["청약 " + periodText(a.applyStart, a.applyEnd), bandText(a), (a.bookrunners || []).join("·")], target: "#ipo-" + a.id, badge: "오늘 청약 가능" });
    } else {
      var next = DATA.ipos.filter(function (x) { return ipoStatus(x) === "예정"; })
        .sort(function (p, q) { return p.applyStart < q.applyStart ? -1 : 1; })[0];
      if (next) {
        cards.push({ tone: "is-info", kind: "다음 청약", title: next.name, meta: [mdn(next.applyStart) + " 시작", bandText(next), (next.bookrunners || []).join("·")], target: "#ipo-" + next.id, badge: ddayShort(next.applyStart) });
      }
    }

    // 2) 가장 가까운 상장
    var nextListing = DATA.ipos.filter(function (x) { return x.listingDate && x.listingDate >= TODAY; })
      .sort(function (p, q) { return p.listingDate < q.listingDate ? -1 : 1; })[0];
    if (nextListing) {
      cards.push({ tone: "is-info", kind: "상장", title: nextListing.name, meta: [mdn(nextListing.listingDate) + " 상장", priceText(nextListing), nextListing.market || ""], target: "#ipo-" + nextListing.id, badge: ddayShort(nextListing.listingDate) });
    }

    // 3) 7일 내 마감 (혜택·앱테크)
    var soon = DATA.apptech.filter(function (a) {
      return a.deadline && diffDays(TODAY, a.deadline) >= 0 && diffDays(TODAY, a.deadline) <= 7;
    }).sort(function (p, q) { return p.deadline < q.deadline ? -1 : 1; })[0];
    if (soon) {
      cards.push({ tone: "is-signal", kind: "마감 임박", title: soon.title, meta: [soon.deadlineLabel || mdn(soon.deadline) + "까지", soon.org], target: "#item-" + soon.id, badge: ddayShort(soon.deadline) });
    } else {
      var far = DATA.apptech.filter(function (a) { return a.deadline && diffDays(TODAY, a.deadline) >= 0; })
        .sort(function (p, q) { return p.deadline < q.deadline ? -1 : 1; })[0];
      if (far) cards.push({ tone: "", kind: "다음 마감", title: far.title, meta: [far.deadlineLabel || mdn(far.deadline), far.org], target: "#item-" + far.id, badge: ddayShort(far.deadline) });
    }

    if (!cards.length) {
      box.appendChild(el("div", "hl-empty", "지금은 보여 드릴 일정이 없습니다. 잠시 뒤 다시 확인해 주세요."));
      return;
    }

    cards.slice(0, 3).forEach(function (c) {
      var a = document.createElement("a");
      a.className = "hl " + c.tone;
      a.href = c.target;
      a.addEventListener("click", function (ev) {
        // 앵커로 이동만 하고, 화면 전환 중이면 리스트 뷰로 바꿔 찾을 수 있게 합니다.
        // 지금 고른 필터에 가려진 항목이면 전체 보기로 되돌립니다.
        if (state.view !== "list") state.view = "list";
        if (!document.querySelector(c.target)) state.filter = "all";
        syncViewButtons();
        render();
        var target = document.querySelector(c.target);
        if (target) { ev.preventDefault(); target.scrollIntoView({ behavior: "smooth", block: "center" }); target.classList.add("flash"); }
      });
      var top = el("div", "hl-top");
      top.appendChild(el("span", "hl-kind", c.kind));
      top.appendChild(el("span", "badge " + (c.badge === "오늘" || /^D-\d+$/.test(c.badge) ? "badge-dday" : "badge-soft"), c.badge));
      a.appendChild(top);
      a.appendChild(el("div", "hl-title", c.title));
      var meta = el("div", "hl-meta");
      c.meta.filter(Boolean).forEach(function (m) { meta.appendChild(el("span", null, m)); });
      a.appendChild(meta);
      box.appendChild(a);
    });
  }

  function ddayShort(target) {
    var d = diffDays(TODAY, target);
    if (d === 0) return "오늘";
    if (d > 0) return "D-" + d;
    return "D+" + Math.abs(d);
  }

  function bandText(x) {
    if (x.priceFixed) return "확정 " + won(x.priceFixed);
    if (x.bandLow && x.bandHigh && x.bandLow !== x.bandHigh) return "희망 " + won(x.bandLow) + "~" + won(x.bandHigh);
    if (x.bandLow) return "공모가 " + won(x.bandLow);
    return "공모가 미정";
  }

  function priceText(x) {
    return x.priceFixed ? won(x.priceFixed) : bandText(x);
  }

  /* ------------------------------------------------------------ list view */
  function ipoCard(x, mode) {
    var card = el("article", "card");
    card.id = "ipo-" + x.id;

    var head = el("div", "card-head");
    var title = el("h3", "card-title", x.name);
    if (x.sector) title.appendChild(el("span", "sub", x.sector));
    head.appendChild(title);
    var badges = el("div", "card-badges");
    if (x.market) badges.appendChild(el("span", "badge badge-market", x.market));
    var st = ipoStatus(x);
    if (mode === "listing") {
      badges.appendChild(x.listingDate ? ddayBadge(x.listingDate, "상장 ") : el("span", "badge badge-muted", "상장일 미정"));
    } else if (st === "청약중") badges.appendChild(el("span", "badge badge-open", "청약중"));
    else if (st === "예정") badges.appendChild(ddayBadge(x.applyStart, "청약 "));
    else badges.appendChild(el("span", "badge badge-muted", "청약 마감"));
    head.appendChild(badges);
    card.appendChild(head);

    var price = el("div", "card-price");
    price.appendChild(el("span", "label", x.priceFixed ? "확정공모가" : "희망공모가"));
    var val;
    if (x.priceFixed) {
      val = el("span", "value fixed", won(x.priceFixed));
    } else if (x.bandLow && x.bandHigh) {
      val = el("span", "value", x.bandLow === x.bandHigh ? won(x.bandLow) : won(x.bandLow) + " ~ " + won(x.bandHigh));
    } else {
      val = el("span", "value unknown", "수요예측 후 확정");
    }
    price.appendChild(val);
    if (!x.priceFixed && x.bandLow) price.appendChild(el("span", "note", "확정 전"));
    card.appendChild(price);

    var facts = el("dl", "facts");
    function fact(label, value, badge) {
      var wrap2 = el("div", "fact");
      wrap2.appendChild(el("dt", null, label));
      var dd = el("dd");
      if (value) dd.appendChild(document.createTextNode(value));
      else dd.appendChild(el("span", "unknown", "미정"));
      if (badge) dd.appendChild(badge);
      wrap2.appendChild(dd);
      facts.appendChild(wrap2);
    }
    fact("수요예측", periodText(x.supplyDemandStart, x.supplyDemandEnd));
    fact("청약", periodText(x.applyStart, x.applyEnd), st === "마감" ? null : ddayBadge(x.applyStart > TODAY ? x.applyStart : x.applyEnd));
    fact("환불·납입", x.refundDate ? mdn(x.refundDate) : "");
    fact("상장", x.listingDate ? mdn(x.listingDate) : "", x.listingDate ? ddayBadge(x.listingDate) : null);
    card.appendChild(facts);

    var foot = el("div", "card-foot");
    foot.appendChild(el("span", null, "주관 " + (x.bookrunners.length ? x.bookrunners.join("·") : "확인 필요")));
    if (x.competition) foot.appendChild(el("span", null, "기관경쟁률 " + x.competition.toLocaleString("ko-KR") + ":1"));
    if (x.totalShares) foot.appendChild(el("span", null, "공모 " + x.totalShares.toLocaleString("ko-KR") + "주"));
    var src = el("a", "src", "출처 보기");
    src.href = x.sourceUrl;
    src.target = "_blank";
    src.rel = "noopener nofollow";
    src.setAttribute("aria-label", x.name + " 공모 일정 출처 (새 창)");
    foot.appendChild(src);
    card.appendChild(foot);
    return card;
  }

  function apptechCard(a) {
    var card = el("article", "card is-" + (a.kind === "benefit" ? "benefit" : a.kind === "apptech" ? "apptech" : "support"));
    card.id = "item-" + a.id;
    var done = a.deadline && diffDays(TODAY, a.deadline) < 0;
    if (done) card.classList.add("is-done");

    var head = el("div", "card-head");
    head.appendChild(el("h3", "card-title", a.title));
    var badges = el("div", "card-badges");
    badges.appendChild(el("span", "badge badge-soft", a.kind === "apptech" ? "앱테크" : a.kind === "benefit" ? "지원금" : "제도"));
    if (a.deadline) {
      if (done) badges.appendChild(el("span", "badge badge-muted", "지남"));
      else badges.appendChild(ddayBadge(a.deadline));
    } else {
      badges.appendChild(el("span", "badge badge-up", a.badge || "상시"));
    }
    head.appendChild(badges);
    card.appendChild(head);

    if (a.amount) {
      var price = el("div", "card-price");
      price.appendChild(el("span", "label", "지원·혜택"));
      price.appendChild(el("span", "benefit-amount", a.amount));
      price.appendChild(el("span", "note", a.org || ""));
      card.appendChild(price);
    }

    if (a.summary) card.appendChild(el("p", "desc", a.summary));

    var tags = el("div", "tag-row");
    if (a.audience) tags.appendChild(el("span", "tag", a.audience));
    if (a.deadlineLabel) tags.appendChild(el("span", "tag", a.deadlineLabel));
    card.appendChild(tags);

    var foot = el("div", "card-foot");
    foot.appendChild(el("span", null, a.sourceName || ""));
    if (a.link) {
      var link = el("a", "src", a.linkLabel || "자세히");
      link.href = a.link;
      link.target = "_blank";
      link.rel = "noopener nofollow";
      foot.appendChild(link);
    }
    card.appendChild(foot);
    return card;
  }

  /* ------------------------------------------------------------ list rows (필터·개수 공통) */
  function listRows(filter) {
    var rows = [];
    var save = state.filter;
    state.filter = filter;
    var ipos = filteredIpos();
    var apps = filteredApptech();
    state.filter = save;

    ipos.forEach(function (x) {
      var st = ipoStatus(x);
      var d, label;
      if (filter === "listing") {
        // 상장일 필터에서는 청약일이 아니라 상장일 기준으로 놓습니다.
        if (!x.listingDate) return;
        d = x.listingDate;
        label = "상장";
      } else {
        // 청약중인 종목은 오늘 날짜에 놓아야 목록에서 빠지지 않습니다.
        d = st === "청약중" ? TODAY : st === "예정" ? x.applyStart : x.listingDate;
        label = st === "청약중" ? "청약중" : st === "예정" ? "청약 시작" : "상장";
      }
      if (!d || d < TODAY) return;
      rows.push({ date: d, label: label + " · " + (x.market || "코스닥"), ipo: x, order: st === "마감" ? 1 : 0 });
    });
    apps.forEach(function (a) {
      if (!a.deadline) return;
      if (a.deadline < TODAY) return;
      var label = (a.kind === "apptech" ? "앱테크" : a.kind === "benefit" ? "지원금" : "제도") + " · 신청 마감";
      rows.push({ date: a.deadline, label: label, item: a, order: 2 });
    });
    return rows;
  }

  function renderList(container) {
    // 리스트 화면은 '카드 한 장 = 종목/제도 하나'로 그립니다.
    // 공모주는 청약 시작일(청약이 끝났으면 상장일)에 한 번만 놓습니다.
    var rows = listRows(state.filter);

    if (!rows.length) {
      container.appendChild(el("div", "empty", "조건에 맞는 일정이 없습니다. 다른 필터를 눌러 보세요."));
      return;
    }

    rows.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.order !== b.order) return a.order - b.order;
      var an = a.ipo ? a.ipo.name : a.item.title;
      var bn = b.ipo ? b.ipo.name : b.item.title;
      return an < bn ? -1 : 1;
    });

    var currentMonth = "";
    var currentDate = "";
    var group = null;
    var items = null;

    rows.forEach(function (r) {
      var mKey = r.date.slice(0, 7);
      if (mKey !== currentMonth) {
        currentMonth = mKey;
        container.appendChild(el("div", "month-label", (+mKey.split("-")[0]) + "년 " + (+mKey.split("-")[1]) + "월"));
        currentDate = "";
      }
      if (r.date !== currentDate) {
        currentDate = r.date;
        group = el("div", "day-group");
        var rail = el("div", "day-rail" + (r.date === TODAY ? " is-today" : ""));
        rail.appendChild(el("div", "d", "" + (+r.date.split("-")[2])));
        rail.appendChild(el("div", "w", weekday(r.date)));
        group.appendChild(rail);
        items = el("div", "day-items");
        group.appendChild(items);
        container.appendChild(group);
      }
      var cell = el("div");
      cell.appendChild(el("div", "hl-kind", r.label));
      cell.appendChild(r.ipo ? ipoCard(r.ipo, state.filter === "listing" ? "listing" : null) : apptechCard(r.item));
      items.appendChild(cell);
    });

    // 상시·수시 항목
    var always = DATA.apptech.filter(function (a) {
      return !a.deadline && (state.filter === "all" || state.filter === "benefit");
    });
    if (always.length) {
      container.appendChild(el("div", "month-label", "상시 · 수시"));
      var g = el("div", "day-group");
      g.appendChild(el("div", "day-rail"));
      var it = el("div", "day-items");
      always.forEach(function (a) { it.appendChild(apptechCard(a)); });
      g.appendChild(it);
      container.appendChild(g);
    }
  }

  /* ------------------------------------------------------------ week view */
  function startOfWeek(isoStr) {
    var dow = toDate(isoStr).getUTCDay(); // 0=일
    var shift = dow === 0 ? -6 : 1 - dow;  // 월요일 시작
    return addDays(isoStr, shift);
  }

  function renderWeek(container) {
    var events = buildEvents();
    var start = startOfWeek(TODAY);
    var shell = el("div", "week-shell");
    var grid = el("div", "week-grid");
    var kinds = { apply: "t-apply", applyEnd: "t-apply", supply: "t-refund", listing: "t-listing", refund: "t-refund", deadline: "t-deadline" };

    for (var i = 0; i < 7; i++) {
      var d = addDays(start, i);
      var col = el("div", "week-col" + (d === TODAY ? " is-today" : ""));
      var h = el("h3");
      h.appendChild(el("b", null, "" + (+d.split("-")[2])));
      h.appendChild(document.createTextNode(WEEK[toDate(d).getUTCDay()] + (d === TODAY ? " · 오늘" : "")));
      col.appendChild(h);

      var dayEvents = events.filter(function (e) { return e.date === d && !(e.past && e.kind === "apply"); }).sort(function (a, b) {
        return (a.ipo ? a.ipo.name : a.item.title) < (b.ipo ? b.ipo.name : b.item.title) ? -1 : 1;
      });
      if (!dayEvents.length) col.appendChild(el("div", "week-empty", "일정 없음"));
      dayEvents.forEach(function (e) {
        var label = el("div", "week-ev " + (kinds[e.kind] || ""));
        label.textContent = e.label;
        col.appendChild(label);
        var it = el("a", "week-item", e.ipo ? e.ipo.name : e.item.title);
        it.href = e.ipo ? "#ipo-" + e.ipo.id : "#item-" + e.item.id;
        it.addEventListener("click", function (ev) {
          ev.preventDefault();
          state.view = "list";
          syncViewButtons();
          render();
          var t = document.querySelector(it.getAttribute("href"));
          if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); }
        });
        col.appendChild(it);
        if (e.ipo && e.kind === "apply" && e.ipo.priceFixed) {
          col.appendChild(el("div", "week-item", won(e.ipo.priceFixed)));
        }
      });
      grid.appendChild(col);
    }
    shell.appendChild(grid);
    container.appendChild(shell);
    container.appendChild(el("div", "month-legend", "주간 화면은 이번 주(월~일) 일정만 보여 줍니다. 화면이 좁으면 표를 옆으로 넘겨 보세요. 지난·다음 주는 월간에서 확인할 수 있습니다."));
  }

  /* ------------------------------------------------------------ month view */
  function renderMonth(container) {
    if (!state.month) state.month = TODAY.slice(0, 7);
    var y = +state.month.split("-")[0], m = +state.month.split("-")[1];
    var first = new Date(Date.UTC(y, m - 1, 1));
    var last = new Date(Date.UTC(y, m, 0));
    var startPad = first.getUTCDay();
    var events = buildEvents();

    var head = el("div", "month-head");
    var prev = el("button", "month-nav", "‹");
    prev.type = "button";
    prev.setAttribute("aria-label", "이전 달");
    prev.addEventListener("click", function () {
      var pm = m - 1, py = y;
      if (pm < 1) { pm = 12; py -= 1; }
      state.month = py + "-" + pad(pm);
      render();
    });
    var next = el("button", "month-nav", "›");
    next.type = "button";
    next.setAttribute("aria-label", "다음 달");
    next.addEventListener("click", function () {
      var nm = m + 1, ny = y;
      if (nm > 12) { nm = 1; ny += 1; }
      state.month = ny + "-" + pad(nm);
      render();
    });
    var title = el("h3", null, y + "년 " + m + "월");
    head.appendChild(prev);
    head.appendChild(title);
    head.appendChild(next);
    container.appendChild(head);

    var grid = el("div", "month-grid");
    var dow = el("div", "month-dow");
    WEEK.forEach(function (w, i) {
      var d = el("div", i === 0 ? "sun" : "", w);
      dow.appendChild(d);
    });
    grid.appendChild(dow);

    var days = el("div", "month-days");
    var totalCells = Math.ceil((startPad + last.getUTCDate()) / 7) * 7;
    for (var i = 0; i < totalCells; i++) {
      var dayNum = i - startPad + 1;
      var inMonth = dayNum >= 1 && dayNum <= last.getUTCDate();
      var cellIso = inMonth ? y + "-" + pad(m) + "-" + pad(dayNum) : "";
      var cell = el(inMonth ? "button" : "div", "month-cell" + (inMonth ? "" : " out") + (cellIso === TODAY ? " is-today" : "") + (cellIso && cellIso === state.selected ? " sel" : ""));
      if (inMonth) {
        cell.type = "button";
        cell.dataset.date = cellIso;
        cell.appendChild(el("span", "cd", "" + dayNum));
        var dayEvents = events.filter(function (e) { return e.date === cellIso; });
        dayEvents.slice(0, 3).forEach(function (e) {
          var cls = { apply: "k-apply", applyEnd: "k-apply", supply: "k-supply", listing: "k-listing", refund: "k-refund", deadline: "k-deadline" }[e.kind];
          var chipMini = el("span", "mpe " + cls + (e.past ? " is-past" : ""), e.ipo ? e.ipo.name : e.item.title);
          chipMini.title = e.label + " · " + (e.ipo ? e.ipo.name : e.item.title);
          cell.appendChild(chipMini);
        });
        if (dayEvents.length > 3) cell.appendChild(el("span", "mpe k-supply", "+" + (dayEvents.length - 3) + "건"));
        cell.addEventListener("click", function () {
          state.selected = this.dataset.date;
          render();
        });
      } else {
        cell.appendChild(el("span", "cd", ""));
      }
      days.appendChild(cell);
    }
    grid.appendChild(days);
    container.appendChild(grid);

    var legend = el("div", "month-legend");
    [["k-apply", "청약"], ["k-listing", "상장"], ["k-refund", "환불·납입"], ["k-deadline", "신청 마감"], ["k-supply", "수요예측"]].forEach(function (p) {
      var s = el("span");
      var sw = el("i");
      sw.style.background = { "k-apply": "#d9e7d7", "k-listing": "#dbe5f2", "k-refund": "#e8e3d7", "k-deadline": "#f7d9d0", "k-supply": "#ece7db" }[p[0]];
      s.appendChild(sw);
      s.appendChild(document.createTextNode(p[1]));
      legend.appendChild(s);
    });
    container.appendChild(legend);

    // 선택한 날 상세
    if (state.selected) {
      var detail = el("div", "day-detail");
      detail.appendChild(el("h4", null, mdn(state.selected) + " 일정"));
      var list = events.filter(function (e) { return e.date === state.selected; });
      if (!list.length) {
        detail.appendChild(el("div", "empty", "이 날은 공모주·앱테크 일정이 없습니다."));
      } else {
        var items = el("div", "day-items");
        list.forEach(function (e) {
          items.appendChild(el("div", "hl-kind", e.label));
          items.appendChild(e.ipo ? ipoCard(e.ipo, state.filter === "listing" ? "listing" : null) : apptechCard(e.item));
        });
        detail.appendChild(items);
      }
      container.appendChild(detail);
    }
  }

  /* ------------------------------------------------------------ orchestration */
  function render() {
    var view = document.getElementById("view");
    view.innerHTML = "";
    if (state.view === "list") renderList(view);
    else if (state.view === "week") renderWeek(view);
    else renderMonth(view);
    renderHero();
    renderHighlights();
    syncChips();
  }

  function syncChips() {
    document.querySelectorAll("[data-filter]").forEach(function (btn) {
      var f = btn.dataset.filter;
      btn.setAttribute("aria-pressed", f === state.filter ? "true" : "false");
      var c = btn.querySelector(".count");
      if (c) c.textContent = count(f);
    });
  }

  function syncViewButtons() {
    document.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.setAttribute("aria-pressed", btn.dataset.view === state.view ? "true" : "false");
    });
  }

  function bind() {
    document.querySelectorAll("[data-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.filter = btn.dataset.filter;
        state.selected = null;
        render();
      });
    });
    document.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.view = btn.dataset.view;
        syncViewButtons();
        render();
      });
    });
  }

  function fail(msg) {
    var view = document.getElementById("view");
    if (!view) return;
    view.innerHTML = "";
    view.appendChild(el("div", "empty", msg));
  }

  /* 캐시 방지용 query 를 붙여 JSON 을 읽습니다. */
  function fetchJSON(url) {
    var bust = url + (url.indexOf("?") < 0 ? "?" : "&") + "v=" + Date.now();
    return fetch(bust, { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status + " — " + url);
      return res.json();
    });
  }

  /* GitHub Pages 우선 → 실패 시 로컬 사본. */
  function loadData() {
    return fetchJSON(DATA_PRIMARY).catch(function (err) {
      console.warn("[줍줍캘린더] GitHub Pages 데이터를 읽지 못해 로컬 사본을 씁니다.", err);
      return fetchJSON(DATA_FALLBACK);
    });
  }

  function boot() {
    TODAY = todayKST();
    var view = document.getElementById("view");
    view.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    loadData()
      .then(function (data) {
        DATA = { ipos: data.ipos || [], apptech: data.apptech || [], updatedAt: data.updatedAt, site: data.site || {} };
        // 데이터 기준일이 브라우저 날짜보다 미래면(시계 오차) 데이터 기준일을 따릅니다.
        if (data.baseDate && data.baseDate > TODAY) TODAY = data.baseDate;
        bind();
        syncViewButtons();
        renderTopbar();
        render();
        document.body.dataset.ready = "true";
      })
      .catch(function (err) {
        fail("일정을 불러오지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 새로고침해 주세요.");
        console.error(err);
      });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
