/* ============================================================
   Balance Martial Arts & Gaming — in-store signage board
   Runs on the two shop TVs (kiosk browsers), replacing DakBoard.
     signage.html?screen=main      → 75" landscape: split board
       LEFT  = upcoming events (Worker feed)
       RIGHT = the live board for whatever event is turned on
               (Commander / Swiss standings), + a corner QR
     signage.html?screen=entrance  → 40" portrait: events + big QR
   Shared: header + clock, scrolling ticker (with the special folded in).
   Style mirrors the repo: IIFE module, var, plain fetch, vw/vh sizing.
   ============================================================ */
(function (global) {
  "use strict";

  var TIMEZONE = "America/New_York";
  var CLOSE_HOUR = 22;                 // specials flagged clearAtClose hide after this
  var MAIN_SITE = "https://balancegamingfl.com";
  var EVENTS_URL = MAIN_SITE + "/collections/events";
  var POLL_EVENTS_MS = 60000;          // Worker feed
  var POLL_FB_MS = 15000;              // ticker + special
  var POLL_RIGHT_MS = 5000;            // active event + standings

  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function qp(name) { return new URLSearchParams(location.search).get(name); }

  // ---- date/time helpers (store timezone) ------------------------------
  function fmt(d, opts) { opts = opts || {}; opts.timeZone = TIMEZONE; return new Intl.DateTimeFormat("en-US", opts).format(d); }
  function storeHour() { return parseInt(fmt(new Date(), { hour: "2-digit", hourCycle: "h23" }), 10); }
  function dayKey(d) { return fmt(d, { year: "numeric", month: "2-digit", day: "2-digit" }); }
  function isToday(d) { return dayKey(d) === dayKey(new Date()); }
  // League Pass nights (store time). On these nights the TV roster
  // (league-board.html) replaces the game's "tonight's event" splash whenever
  // no live tournament board is up. Keep in sync with GAMES in league.js.
  var LEAGUE_NIGHTS = { pokemon: "Mon", onepiece: "Tue", riftbound: "Thu", mtg: ["Wed", "Fri", "Sat"] };
  function leagueNight(game) { var d = LEAGUE_NIGHTS[game], today = fmt(new Date(), { weekday: "short" }); return Array.isArray(d) ? d.indexOf(today) >= 0 : d === today; }
  function isTomorrow(d) { var t = new Date(); t.setDate(t.getDate() + 1); return dayKey(d) === dayKey(t); }
  // Parse an event start. All-day events arrive as a date-only string
  // ("2026-08-23"); `new Date()` reads that as UTC midnight, which shows as the
  // day before in US timezones — anchor it at local noon so the date is right.
  function evStart(ev) {
    var s = ev && ev.start;
    if (ev && ev.allDay && typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(s + "T12:00:00");
    return new Date(s);
  }
  function whenLine(ev, d) {
    // Show the calendar date so a recurring event reads as its NEXT occurrence
    // (the Worker expands recurring events, so each listed start is a real date).
    var time = ev.allDay ? "All day" : fmt(d, { hour: "numeric", minute: "2-digit" });
    if (isToday(d)) return "Tonight · " + time;
    if (isTomorrow(d)) return "Tomorrow, " + fmt(d, { month: "short", day: "numeric" }) + " · " + time;
    var wk = fmt(d, { weekday: "short" });
    var date = fmt(d, { month: "short", day: "numeric" }); // e.g. "Aug 22"
    return wk + ", " + date + " · " + time;
  }
  function statusWord(ev) {
    if (ev.status === "sold-out") return "sold out";
    if (ev.status === "almost") return (ev.seatsLeft != null ? ev.seatsLeft + " seats left" : "almost full");
    // Calendar-only paid nights (e.g. Nexus Nights, no online sign-up): the feed
    // sends total seats as `capacity`, not seats left.
    if (ev.seatsLeft == null && ev.capacity) return ev.capacity + " seats";
    return "open";
  }
  function statusCls(ev) { return ev.status === "sold-out" ? "soldout" : (ev.status === "almost" ? "almost" : "open"); }
  function priceWord(ev) {
    if (ev.ticketed && ev.price != null && Number(ev.price) > 0) return "$" + ev.price;
    return "Free";
  }
  // Store-local (Eastern) calendar date — matches how the night is keyed, so the
  // board agrees on "today" no matter the kiosk's own timezone.
  // Event titles sometimes carry a redundant leading date (e.g.
  // "2026/08/02 One Piece …") — the board shows the date separately, so strip it.
  function cleanName(n) {
    var s = (n == null ? "" : String(n)).replace(/^\s*\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}\s*[-–—:]*\s*/, "").trim();
    return s || (n || "Event");
  }
  function todayId() {
    try {
      var parts = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
      var o = {}; parts.forEach(function (x) { o[x.type] = x.value; });
      if (o.year && o.month && o.day) return o.year + "-" + o.month + "-" + o.day;
    } catch (e) { /* fall through */ }
    var p = function (n) { return n < 10 ? "0" + n : "" + n; }; var d = new Date();
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  // The Commander night to feature: the most recent one still running, so pods
  // stay on screen for a late session or after the display's date has rolled.
  function liveNight(c) {
    var nights = (c && c.nights) || {}, keys = Object.keys(nights).sort();
    for (var i = keys.length - 1; i >= 0; i--) {
      var n = nights[keys[i]];
      if (n && (n.status === "checkin" || /^game\d+$/.test(n.status || ""))) return n;
    }
    return null;
  }

  // ---- clock -----------------------------------------------------------
  function startClock() {
    var c = document.getElementById("sgClock");
    if (!c) return;
    function tick() { c.textContent = fmt(new Date(), { hour: "numeric", minute: "2-digit" }); }
    tick(); setInterval(tick, 15000);
  }

  // ---- QR helper -------------------------------------------------------
  function qrSvg(url, cell) {
    if (typeof global.qrcode !== "function") return "";
    try { var q = global.qrcode(0, "M"); q.addData(url); q.make(); return q.createSvgTag({ cellSize: cell || 4, margin: 1, scalable: true }); }
    catch (e) { return ""; }
  }

  // ---- upcoming events (left column, Worker feed) ----------------------
  var lastEvents = [];
  var lastEventsSig = null;
  function loadEvents() {
    var api = (global.BGF && global.BGF.BOARD_API) || "";
    if (!api || /__FILL_IN/.test(api)) { renderEvents(null); return; }
    fetch(api, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        lastEvents = (data && data.events) || [];
        renderEvents(lastEvents);
        // Best-effort: if the feed marked a real paid event as Free (its Shopify
        // product isn't in the "events" collection the Worker reads), look the
        // price up directly in the store's public product list and fill it in.
        enrichFreeEvents(lastEvents);
      })
      .catch(function () { renderEvents(null); });
  }

  // ---- client-side price fallback --------------------------------------
  // The Worker only prices events whose Shopify product lives in the "events"
  // collection. Uncategorized products slip through as "Free". As a safety net
  // the board reads the store's public /products.json (all products, any
  // collection) and matches an un-ticketed event to a product by DATE + name —
  // the same rule the Worker uses. Fully best-effort: any failure (CORS, offline)
  // is swallowed and the board keeps whatever the feed said. No regression.
  var storeProducts = null;      // cached [{title,handle,price,date}] or null
  var storeProductsAt = 0;
  function normName(s) {
    return String(s == null ? "" : s).toLowerCase()
      .replace(/[‘’“”]/g, "")     // curly quotes
      .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  }
  // Pull a yyyy-mm-dd from a handle prefix or a yyyy/mm/dd (or -) in the title.
  function dateFromProduct(p) {
    var h = String(p.handle || "");
    var m = h.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    var t = String(p.title || "").match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (t) { var mo = ("0" + t[2]).slice(-2), da = ("0" + t[3]).slice(-2); return t[1] + "-" + mo + "-" + da; }
    return null;
  }
  function loadStoreProducts() {
    // Refresh at most every 5 min; reuse the cache otherwise.
    if (storeProducts && Date.now() - storeProductsAt < 300000) return Promise.resolve(storeProducts);
    return fetch(MAIN_SITE + "/products.json?limit=250", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        var list = (data && data.products) || [];
        storeProducts = list.map(function (p) {
          var v = (p.variants && p.variants[0]) || {};
          var price = v.price != null ? String(v.price).replace(/\.00$/, "") : null;
          return { title: p.title, handle: p.handle, price: price, date: dateFromProduct(p) };
        });
        storeProductsAt = Date.now();
        return storeProducts;
      });
  }
  function localDay(ev) {
    var d = evStart(ev);
    return isNaN(d) ? null : fmt(d, { year: "numeric", month: "2-digit", day: "2-digit" }).replace(/(\d+)\/(\d+)\/(\d+)/, "$3-$1-$2");
  }
  function matchProduct(ev, products) {
    var evDate = ev.allDay && typeof ev.start === "string" ? String(ev.start).slice(0, 10) : localDay(ev);
    if (!evDate) return null;
    var key = normName(cleanName(ev.name));
    for (var i = 0; i < products.length; i++) {
      var p = products[i];
      if (!p.date || p.date !== evDate) continue;
      if (!p.price || !(Number(p.price) > 0)) continue;
      var pn = normName(cleanName(p.title));
      if (pn && key && (pn.indexOf(key) !== -1 || key.indexOf(pn) !== -1)) return p;
    }
    return null;
  }
  function enrichFreeEvents(events) {
    if (!events || !events.length) return;
    var need = events.filter(function (ev) { return !(ev.ticketed && Number(ev.price) > 0); });
    if (!need.length) return;
    loadStoreProducts().then(function (products) {
      var changed = false;
      need.forEach(function (ev) {
        var p = matchProduct(ev, products);
        if (p) {
          ev.ticketed = true;
          ev.price = p.price;
          if (!ev.registerUrl) ev.registerUrl = MAIN_SITE + "/products/" + p.handle;
          changed = true;
        }
      });
      if (changed) { lastEventsSig = null; renderEvents(lastEvents); if (typeof renderShowcase === "function" && rightLive === false) renderShowcase(); }
    }).catch(function () { /* CORS/offline — keep the feed's values */ });
  }
  function renderEvents(events) {
    var host = document.getElementById("sgEvents");
    if (!host) return;
    if (events !== null) {
      var sig = JSON.stringify(events);
      if (sig === lastEventsSig) return;
      lastEventsSig = sig;
    } else { lastEventsSig = null; }

    host.innerHTML = "";
    var track = el("div", "sg-etrack");
    if (events === null) { track.appendChild(emptyCard("Schedule unavailable", "See the counter for today's games.")); host.appendChild(track); return; }
    if (!events.length) { track.appendChild(emptyCard("No upcoming events", "See the counter for today's schedule.")); host.appendChild(track); return; }

    events.forEach(function (ev) {
      var d = evStart(ev);
      var card = el("div", "sg-ev" + (isToday(d) ? " featured" : ""));
      card.appendChild(el("div", "sg-ev-when", whenLine(ev, d)));
      card.appendChild(el("div", "sg-ev-name", cleanName(ev.name)));
      var meta = el("div", "sg-ev-meta");
      meta.appendChild(el("span", "sg-ev-price", priceWord(ev)));
      meta.appendChild(document.createTextNode(" · "));
      meta.appendChild(el("span", "sg-ev-status " + statusCls(ev), statusWord(ev)));
      card.appendChild(meta);
      track.appendChild(card);
    });
    host.appendChild(track);
    autoScrollEvents(host, track);
    // If the right panel is spotlighting events (toggle off), refresh it now
    // that fresh events are in — avoids a lingering welcome/blank state.
    if (rightLive === false && document.getElementById("sgRight")) renderShowcase();
  }
  function emptyCard(t, b) { var c = el("div", "sg-empty"); c.appendChild(el("h2", null, t)); c.appendChild(el("p", null, b)); return c; }

  var kfMade = {};
  function autoScrollEvents(host, track) {
    requestAnimationFrame(function () {
      track.style.animation = "none"; track.style.transform = "none";
      var overflow = track.scrollHeight - host.clientHeight;
      if (overflow <= 8) return;
      var name = "sgscroll_" + Math.floor(overflow);
      if (!kfMade[name]) {
        kfMade[name] = true;
        var css = "@keyframes " + name + "{0%,8%{transform:translateY(0)}48%,58%{transform:translateY(-" + overflow + "px)}98%,100%{transform:translateY(0)}}";
        var s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
      }
      var dur = Math.max(20, overflow / 18);
      track.style.animation = name + " " + (dur * 2) + "s ease-in-out infinite";
    });
  }

  // ---- RIGHT panel (main mode): the active event's live board ----------
  function setLive(on) {
    var p = document.getElementById("sgLive");
    if (p) p.hidden = !on;
  }
  // The right panel has two modes, gated by the "Live event on TV" toggle
  // (display/board):
  //   LIVE  (toggle ON + an event active) → that event's live board; Commander/
  //         Swiss rotate standings ↔ pairings/pods. The "Live now" pill shows.
  //   SHOWCASE (toggle OFF, or nothing active) → the upcoming Shopify events,
  //         spotlighted one at a time on a rotation.
  var rightActive = null;   // null so the very first render always fires
  var rightData = null;
  var rightView = 0;        // live: 0 standings, 1 pairings/pods
  var rightLive = false;    // is the live board showing?
  var showcaseIdx = 0;
  function loadRight() {
    if (videoOn) return;   // video owns the panel — don't repaint over it
    var right = document.getElementById("sgRight");
    if (!right || !global.BGF) return;
    Promise.all([BGF.fbGet("display/board"), BGF.getConfig()]).then(function (r) {
      var boardOn = r[0] === true;
      var active = (r[1] && r[1].active) || "main";
      // Bingo isn't an event — it has no live "event card". Its full-screen
      // board is drawn by loadBingoOverlay, so keep the right panel in showcase.
      var showLive = boardOn && active !== "main" && active !== "bingo";
      var changed = (showLive !== rightLive) || (active !== rightActive);
      if (changed) rightView = 0;
      rightActive = active; rightLive = showLive;
      setLive(showLive);
      right.style.setProperty("--ev", (BGF.COLORS && BGF.COLORS[showLive ? active : "main"]) || "#a07bff");

      if (!showLive) {
        // Showcase mode: render once on entering; the rotation advances it.
        if (changed) { showcaseIdx = 0; renderShowcase(); }
        return;
      }
      // Live mode: refresh every poll so scores update.
      if (active === "commander-league") { BGF.fbGet("commander").then(function (c) { rightData = c || {}; renderRight(); }); }
      else if (active === "tournament") { BGF.fbGet("tournament").then(function (t) { rightData = t || {}; renderRight(); }); }
      else { rightData = null; paintEventCard(right, active); }
    });
  }
  function renderRight() {
    if (videoOn) return;
    var right = document.getElementById("sgRight");
    if (!right) return;
    try {
      if (!rightLive) { renderShowcase(); return; }
      if (rightActive === "commander-league") {
        // Lead with the pods (who's seated where) — that's the useful in-room
        // info during a night — and rotate to the season standings.
        if (rightView === 1) paintStandings(right, commanderView(rightData || {}), rightActive);
        else paintPods(right, rightData || {});
      } else if (rightActive === "tournament") {
        if (rightView === 1) paintPairings(right, rightData || {});
        else paintStandings(right, swissView(rightData || {}), rightActive);
      } else {
        paintEventCard(right, rightActive);
      }
    } catch (e) {
      // Never leave the panel blank on an unexpected data shape.
      right.innerHTML = "";
      right.appendChild(centerMsg("Live board", "Updating…"));
      if (global.console) global.console.error("[signage] renderRight", e);
    }
  }
  function rotateRight() {
    if (videoOn) return;
    if (rightLive && (rightActive === "commander-league" || rightActive === "tournament")) {
      rightView = rightView ? 0 : 1; renderRight();
    } else if (!rightLive) {
      showcaseIdx++; renderShowcase();
    }
  }
  // Fun rotation (dad jokes / one-liners) mixed into the showcase. Pool =
  // control-panel list (/signage/fun) + the bundled assets/jokes.txt (optional).
  var funOn = false, funLines = [], funFileOn = true, fileJokes = [];
  function shuffleArr(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function loadJokeFile() {
    fetch("assets/jokes.txt", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.text() : ""; })
      .then(function (t) {
        var lines = t.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(function (s) { return s && s.charAt(0) !== "#"; });
        fileJokes = shuffleArr(lines);   // shuffle once per load for variety
      }).catch(function () { fileJokes = []; });
  }
  function loadFun() {
    Promise.all([BGF.fbGet("signage/funOn"), BGF.fbGet("signage/fun"), BGF.fbGet("signage/funFile")]).then(function (r) {
      funOn = r[0] === true;
      funLines = Array.isArray(r[1]) ? r[1].filter(Boolean) : [];
      funFileOn = r[2] !== false;        // default on
    });
  }
  function funPool() { return funLines.concat(funFileOn ? fileJokes : []); }

  // Combined spotlight list: events, with a fun card slipped in after every 3rd
  // event when the fun toggle is on.
  function buildShowcase() {
    var items = lastEvents.map(function (ev) { return { kind: "event", ev: ev }; });
    var pool = funPool();
    if (funOn && pool.length && items.length) {
      var out = [], fi = 0;
      for (var i = 0; i < items.length; i++) {
        out.push(items[i]);
        if ((i + 1) % 3 === 0) { out.push({ kind: "fun", text: pool[fi % pool.length] }); fi++; }
      }
      if (out.length === items.length) out.push({ kind: "fun", text: pool[0] }); // few events → still show one
      items = out;
    }
    // "On the shelf now" (assets/shelf.js): an in-stock product + price after
    // every 2nd card. Joe (Nov 2026): stock and prices only, no discounts.
    if (global.BGFShelf) {
      if (!items.length) items = [{ kind: "shelf" }];
      else {
        var withShelf = [];
        for (var k = 0; k < items.length; k++) {
          withShelf.push(items[k]);
          if ((k + 1) % 2 === 0) withShelf.push({ kind: "shelf" });
        }
        if (withShelf.length === items.length) withShelf.push({ kind: "shelf" });
        items = withShelf;
      }
    }
    // FNM Commander League card (Nov 2026): all week while a season is on,
    // after every 6th card (and at least once).
    if (leagueInfo(leagueData)) {
      var withLg = [];
      for (var q = 0; q < items.length; q++) {
        withLg.push(items[q]);
        if ((q + 1) % 6 === 0) withLg.push({ kind: "league" });
      }
      if (withLg.length === items.length) withLg.push({ kind: "league" });
      items = withLg;
    }
    // Buylist card (Nov 3 2026, Joe "yes"): after the 5th of every 10 cards, so it sits
    // between review cards. Small loops get one in the middle.
    if (items.length >= 4) {
      var withBl = [];
      for (var bi = 0; bi < items.length; bi++) {
        withBl.push(items[bi]);
        if ((bi + 1) % 10 === 5) withBl.push({ kind: "buylist" });
      }
      if (withBl.length === items.length) withBl.splice(Math.floor(withBl.length / 2), 0, { kind: "buylist" });
      items = withBl;
    }
    // Deck builder card (Nov 20 2026): after the 8th of every 10 cards, so it sits between
    // the buylist and review slots. League nights (Mon Pokémon, Tue One Piece) also get one
    // after every 4th card, since those players are the ones it's built for.
    if (items.length >= 4) {
      var league = [1, 2].indexOf(new Date().getDay()) >= 0;
      var withDk = [];
      for (var di = 0; di < items.length; di++) {
        withDk.push(items[di]);
        if ((di + 1) % 10 === 8 || (league && (di + 1) % 4 === 0 && (di + 1) % 10 !== 8)) withDk.push({ kind: "deck" });
      }
      if (withDk.length === items.length) withDk.push({ kind: "deck" });
      items = withDk;
    }
    // Google review card (Nov 2026): the Balance Gaming listing had 0 reviews.
    // After every 10th card, and at least once per loop once there are 4+ cards.
    if (items.length >= 4) {
      var withRv = [];
      for (var v = 0; v < items.length; v++) {
        withRv.push(items[v]);
        if ((v + 1) % 10 === 0) withRv.push({ kind: "review" });
      }
      if (withRv.length === items.length) withRv.push({ kind: "review" });
      items = withRv;
    }
    return items;
  }

  // Spotlight the upcoming events (and fun cards) one at a time.
  var shelfTurn = 0;   // alternates shelf slots: product, snack bar, product...
  // Game nights (Nov 3 2026): every other shelf product slot shows the game that's
  // being played in the store that day, so the players in the room see their own
  // product; the other slots keep the store-wide mix. Mon Pokemon League, Tue One
  // Piece open play, Wed D&D groups + Magic open play, Thu Nexus Nights + D&D groups
  // (Joe, Nov 2026: big D&D groups play Wed/Thu, barely buy), Fri/Sat Magic, Sun One
  // Piece. An empty pool falls back to "all" at the call site.
  var NIGHT_GAMES = { 0: ["onepiece"], 1: ["pokemon"], 2: ["onepiece"], 3: ["dnd", "mtg"],
    4: ["riftbound", "dnd"], 5: ["mtg"], 6: ["mtg", "cyberpunk"] };   // Sat: Magic + Cyberpunk (Night City Brawl, 3pm)
  var nightTurn = 0;
  function shelfGameNow() {
    var list = NIGHT_GAMES[new Date().getDay()] || [];
    if (!list.length) return "all";
    nightTurn++;
    if (nightTurn % 2) return "all";
    return list[Math.floor(nightTurn / 2) % list.length];
  }
  // Prerelease nights (Joe, Nov 3 2026): on the day of a prerelease, 2 of every 3
  // shelf product slots show that set's in-stock product (boosters, Commander decks,
  // sleeves...) because players want more of the set they just opened. The set
  // words come from the event name ("Prerelease - Magic: The Gathering: Star Trek"
  // -> star, trek; "... OP-18 Prerelease" -> op18). If nothing for the set is in
  // stock in Shopify yet, the slot falls back to the normal mix.
  var SET_STOP = { prerelease: 1, prereleases: 1, pre: 1, rift: 1, release: 1, event: 1, magic: 1, the: 1, gathering: 1,
    mtg: 1, one: 1, piece: 1, card: 1, game: 1, pokemon: 1, tcg: 1, riftbound: 1, at: 1, balance: 1, gaming: 1, and: 1,
    cyberpunk: 1, night: 1, city: 1, brawl: 1 };
  var prereleaseTurn = 0;
  function prereleaseFocus() {
    var now = new Date();
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var today = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
    for (var i = 0; i < lastEvents.length; i++) {
      var e = lastEvents[i];
      if (!e || !/prerelease|pre-rift/i.test(e.name || "")) continue;
      if (String(e.start || "").slice(0, 10) !== today) continue;
      var g = String(e.game || "") + " " + String(e.name || "");
      var game = /magic/i.test(g) ? "mtg" : /one piece/i.test(g) ? "onepiece" : /pok/i.test(g) ? "pokemon" : /riftbound/i.test(g) ? "riftbound" : /cyber/i.test(g) ? "cyberpunk" : null;
      if (!game) continue;
      var words = String(e.name || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .split(/[^a-z0-9-]+/).map(function (w) { return w.replace(/-/g, ""); })
        .filter(function (w) { return w && !SET_STOP[w] && !/^\d+$/.test(w); });
      if (words.length) return { game: game, words: words };
    }
    return null;
  }
  function renderShowcase() {
    if (videoOn) return;
    var right = document.getElementById("sgRight");
    if (!right) return;
    var items = buildShowcase();
    if (!items.length) { paintWelcome(right); return; }
    var it = items[showcaseIdx % items.length];
    if (it.kind === "shelf") {
      shelfTurn++;
      var sn = global.BGFShelf && BGFShelf.snacks ? BGFShelf.snacks() : null;
      // Every 6th shelf slot is the Elite membership card (Nov 2026); the other even
      // slots stay the snack bar.
      if (shelfTurn % 6 === 0) { paintEliteCard(right); return; }
      if (sn && shelfTurn % 2 === 0) { paintSnackCard(right, sn); return; }
      var prod = null;
      var fx = prereleaseFocus();
      if (fx && global.BGFShelf && BGFShelf.nextMatching) {
        prereleaseTurn++;
        if (prereleaseTurn % 3 !== 0) prod = BGFShelf.nextMatching(fx.game, fx.words);
      }
      if (!prod) prod = global.BGFShelf ? (BGFShelf.next(shelfGameNow()) || BGFShelf.next("all")) : null;
      if (prod) { paintShelfCard(right, prod); return; }
      // Products not loaded yet (or none in stock): show the next real card instead.
      var alt = null;
      for (var s = 1; s < items.length && !alt; s++) { var c = items[(showcaseIdx + s) % items.length]; if (c.kind !== "shelf") alt = c; }
      if (!alt) { paintWelcome(right); return; }
      it = alt;
    }
    if (it.kind === "review") {
      // The review slot alternates with the event-alerts card (Nov 3 2026, Joe "yes"),
      // so the TV gains the alerts sign-up without adding another promo slot. Nov 6 -
      // Dec 15 it becomes a 3-way with the Toys for Tots drop-off card (Joe, Nov 6 2026).
      reviewTurn++;
      if (toysSeason()) {
        var tm = reviewTurn % 3;
        if (tm === 0) paintAlertsCard(right); else if (tm === 1) paintReviewCard(right); else paintToysCard(right);
      } else {
        if (reviewTurn % 2 === 0) paintAlertsCard(right); else paintReviewCard(right);
      }
      return;
    }
    if (it.kind === "buylist") {
      // Nov 15 - Dec 24 the buylist slot alternates with the holiday gift card (Nov 3 2026),
      // same window as the homepage gift tile, so no extra promo slot is added.
      if (giftSeason()) {
        buylistTurn++;
        if (buylistTurn % 2 === 0) { paintGiftCard(right); return; }
      }
      paintBuylistCard(right);
      return;
    }
    if (it.kind === "deck") { paintDeckCard(right); return; }
    if (it.kind === "league") {
      var li = leagueInfo(leagueData);
      if (li) paintLeagueCard(right, leagueData, li); else paintWelcome(right);
      return;
    }
    if (it.kind === "fun") { paintFunCard(right, it.text); return; }
    right.style.setProperty("--ev", "#a07bff");
    var ev = it.ev, d = evStart(ev);
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", isToday(d) ? "Happening Today" : "Upcoming Event"));
    var evIdx = lastEvents.indexOf(ev);
    head.appendChild(el("div", "sg-r-sub", (evIdx + 1) + " / " + lastEvents.length));
    right.appendChild(head);
    right.appendChild(eventCardEls(ev, d, ev.game));
    addCornerQRUrl(right, ev.registerUrl || MAIN_SITE, ev.registerUrl ? "Scan to register" : "Scan to visit");
  }
  // In-stock product card for the showcase (assets/shelf.js item).
  function paintShelfCard(right, p) {
    right.innerHTML = "";
    right.style.setProperty("--ev", "#f5c518");
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "On the Shelf Now"));
    head.appendChild(el("div", "sg-r-sub", "In stock today"));
    right.appendChild(head);
    var card = el("div", "sg-r-event has-img sg-shelf");
    var box = el("div", "sg-re-img");
    box.style.visibility = "hidden";   // no empty white frame while the photo loads
    var img = new Image(); img.alt = "";
    img.onload = function () { box.style.visibility = ""; };
    img.onerror = function () { box.style.display = "none"; card.classList.remove("has-img"); };
    img.src = p.image;
    box.appendChild(img); card.appendChild(box);
    var info = el("div", "sg-re-info");
    if (p.label) info.appendChild(el("div", "sg-re-kick", p.label));
    info.appendChild(el("div", "sg-re-name", p.title));
    info.appendChild(el("div", "sg-shelf-price", p.price));
    info.appendChild(el("div", "sg-re-when", "Grab it at the counter"));
    card.appendChild(info);
    right.appendChild(card);
  }
  // Elite membership card. Perks and price are the ones on the Elite product page; the
  // 10% only starts after the first renewal, so the card says so.
  var ELITE_URL = "https://balancegamingfl.com/products/elite-membership-1?utm_source=tv&utm_medium=qr&utm_campaign=elite";
  function paintEliteCard(right) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Elite Membership"));
    head.appendChild(el("div", "sg-r-sub", "$10 a month · cancel anytime"));
    right.appendChild(head);
    var box = el("div", "sg-review");
    var txt = el("div", "sg-review-txt");
    txt.appendChild(el("div", "sg-lg-big", "Buy sealed here a lot?"));
    txt.appendChild(el("div", "sg-lg-line", "Elite members get 10% off sealed after their first month, member-only parties, and first word on limited product. Scan to join."));
    box.appendChild(txt);
    var q = el("div", "sg-review-qr");
    var svg = qrSvg(ELITE_URL, 4);
    if (svg) { q.innerHTML = svg; box.appendChild(q); }
    right.appendChild(box);
  }

  // Snack bar card (drinks & snacks prices, Nov 2026). No stock counts: food/drink isn't tracked.
  function paintSnackCard(right, groups) {
    right.innerHTML = "";
    right.style.setProperty("--ev", "#2ec4b6");
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Snack Bar"));
    head.appendChild(el("div", "sg-r-sub", "At the counter"));
    right.appendChild(head);
    var card = el("div", "sg-snacks");
    groups.forEach(function (g) {
      var row = el("div", "sg-snack-row");
      row.appendChild(el("span", "sg-snack-name", g.label));
      row.appendChild(el("span", "sg-snack-price", BGFShelf.snackPrice(g)));
      card.appendChild(row);
    });
    right.appendChild(card);
  }
  function paintFunCard(right, text) {
    right.innerHTML = "";
    right.style.setProperty("--ev", "#f5c518");
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Just for fun"));
    head.appendChild(el("div", "sg-r-sub", "😄"));
    right.appendChild(head);
    var card = el("div", "sg-fun");
    card.appendChild(el("div", "sg-fun-text", text));
    right.appendChild(card);
  }

  // Google review card. Joe OK'd Nov 2 2026. No incentives or "review for a pack"
  // wording (Google policy). The QR opens the Balance Gaming listing's review form
  // (NOT the karate listing).
  var REVIEW_URL = "https://search.google.com/local/writereview?placeid=ChIJreMX16XlwogRAhHh8fQsk-8";
  function paintReviewCard(right) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Google Reviews"));
    head.appendChild(el("div", "sg-r-sub", "Balance Gaming"));
    right.appendChild(head);
    var box = el("div", "sg-review");
    var txt = el("div", "sg-review-txt");
    txt.appendChild(el("div", "sg-lg-big", "Had fun at the tables?"));
    txt.appendChild(el("div", "sg-lg-line", "A Google review helps other players find us. Scan to leave one."));
    box.appendChild(txt);
    var q = el("div", "sg-review-qr");
    var svg = qrSvg(REVIEW_URL, 4);
    if (svg) { q.innerHTML = svg; box.appendChild(q); }
    right.appendChild(box);
  }

  // Event alerts card: email sign-up for new events. src=tv shows up in the Elite
  // worker's alert_signups log so TV sign-ups can be counted.
  var reviewTurn = 0;
  var ALERTS_URL = "https://balancegamingfl.com/pages/event-alerts?src=tv&utm_source=tv&utm_medium=qr&utm_campaign=event-alerts";
  function paintAlertsCard(right) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Event Alerts"));
    head.appendChild(el("div", "sg-r-sub", "Free email sign-up"));
    right.appendChild(head);
    var box = el("div", "sg-review");
    var txt = el("div", "sg-review-txt");
    txt.appendChild(el("div", "sg-lg-big", "Never miss an event"));
    txt.appendChild(el("div", "sg-lg-line", "Get an email when new Pokémon, Magic, One Piece and Riftbound events go up. Scan to sign up."));
    box.appendChild(txt);
    var q = el("div", "sg-review-qr");
    var svg = qrSvg(ALERTS_URL, 4);
    if (svg) { q.innerHTML = svg; box.appendChild(q); }
    right.appendChild(box);
  }

  // Buylist card. Rates are the ones published on /pages/buylist and About (Joe OK'd
  // publishing them Nov 1 2026). If the rates change, change them here too.
  var BUYLIST_URL = "https://balancegamingfl.com/pages/buylist?utm_source=tv&utm_medium=qr&utm_campaign=buylist";
  function paintBuylistCard(right) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "We Buy Cards"));
    head.appendChild(el("div", "sg-r-sub", "Pokémon · Magic · One Piece"));
    right.appendChild(head);
    var box = el("div", "sg-review");
    var txt = el("div", "sg-review-txt");
    txt.appendChild(el("div", "sg-lg-big", "Got cards you don't play?"));
    txt.appendChild(el("div", "sg-lg-line", "We pay 50% of market in cash or 60% in store credit. Ask at the counter."));
    box.appendChild(txt);
    var q = el("div", "sg-review-qr");
    var svg = qrSvg(BUYLIST_URL, 4);
    if (svg) { q.innerHTML = svg; box.appendChild(q); }
    right.appendChild(box);
  }

  // Deck builder card (Nov 20 2026). The page is balancegamingfl.com/pages/build-a-deck:
  // players load their collection, get tournament decks they're closest to (or a fun one
  // built from their cards), and missing cards link to Balance singles. Free with a Balance
  // account. Merge this only once Joe has approved the page for launch.
  var DECK_URL = "https://balancegamingfl.com/pages/build-a-deck?utm_source=tv&utm_medium=qr&utm_campaign=deck-builder";
  function paintDeckCard(right) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Deck Builder"));
    head.appendChild(el("div", "sg-r-sub", "Pokémon · Magic · One Piece"));
    right.appendChild(head);
    var box = el("div", "sg-review");
    var txt = el("div", "sg-review-txt");
    txt.appendChild(el("div", "sg-lg-big", "What can you build with your cards?"));
    txt.appendChild(el("div", "sg-lg-line", "Load your collection and see the tournament decks you're closest to, or get a fun one built from what you own. Free with a Balance account. Scan to start."));
    box.appendChild(txt);
    var q = el("div", "sg-review-qr");
    var svg = qrSvg(DECK_URL, 4);
    if (svg) { q.innerHTML = svg; box.appendChild(q); }
    right.appendChild(box);
  }

  // Holiday gift card card. Gift cards ring up at the counter through SortSwift (Joe,
  // Nov 1 2026) and sell online. QR -> the in-stock gift ideas page. Prices only, no deals.
  var buylistTurn = 0;
  var GIFT_URL = "https://balancegamingfl.com/pages/gift-ideas?utm_source=tv&utm_medium=qr&utm_campaign=gift-ideas";
  function giftSeason() {
    var d = new Date();
    var md = (d.getMonth() + 1) * 100 + d.getDate();
    return md >= 1115 && md <= 1224;
  }
  function paintGiftCard(right) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Holiday Gifts"));
    head.appendChild(el("div", "sg-r-sub", "Gift cards $10 to $300"));
    right.appendChild(head);
    var box = el("div", "sg-review");
    var txt = el("div", "sg-review-txt");
    txt.appendChild(el("div", "sg-lg-big", "Not sure what they play?"));
    txt.appendChild(el("div", "sg-lg-line", "A gift card works on anything in the store. Grab one at the counter, or scan for gift ideas that are in stock now."));
    box.appendChild(txt);
    var q = el("div", "sg-review-qr");
    var svg = qrSvg(GIFT_URL, 4);
    if (svg) { q.innerHTML = svg; box.appendChild(q); }
    right.appendChild(box);
  }

  // Toys for Tots drop-off card. Balance is a drop-off location Nov 6 - Dec 15
  // (Joe, Nov 6 2026). Same date-gate style as the gift card. No deals, and NOT
  // the Toys for Tots logo — store logo only if art is ever added. QR -> the info page.
  var TOYS_URL = "https://balancegamingfl.com/pages/toys-for-tots?utm_source=tv&utm_medium=qr&utm_campaign=toys-for-tots";
  function toysSeason() {
    var d = new Date();
    var md = (d.getMonth() + 1) * 100 + d.getDate();
    return md >= 1106 && md <= 1215;
  }
  function paintToysCard(right) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Toys for Tots"));
    head.appendChild(el("div", "sg-r-sub", "Drop-off location"));
    right.appendChild(head);
    var box = el("div", "sg-review");
    var txt = el("div", "sg-review-txt");
    txt.appendChild(el("div", "sg-lg-big", "Got a toy to give?"));
    txt.appendChild(el("div", "sg-lg-line", "Bring a new, unwrapped toy for a kid 0 to 12 and drop it in the box at the store. Babies and 10 to 12 year olds are the biggest need."));
    box.appendChild(txt);
    var q = el("div", "sg-review-qr");
    var svg = qrSvg(TOYS_URL, 4);
    if (svg) { q.innerHTML = svg; box.appendChild(q); }
    right.appendChild(box);
  }

  // FNM Commander League card (Nov 2026). Shows all week while league.meta says a
  // season is on: before the first night it sells the league (start date, free,
  // prize), once points exist it shows the live top 5. QR -> the join page.
  var LEAGUE_URL = "https://nfc.balancegamingfl.com/commander.html";
  var leagueData = null;
  function loadLeague() {
    if (!global.BGF) return;
    BGF.fbGet("commander").then(function (c) { leagueData = c || null; });
  }
  var LG_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var LG_DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function lgAddDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  // Season window: from 3 weeks before startDate until the day before
  // startDate + 7*weeks. Finale = the last league Friday.
  function leagueInfo(c) {
    var m = c && c.league && c.league.meta;
    if (!m || m.status !== "active" || !m.startDate || !m.weeks) return null;
    var p = String(m.startDate).split("-");
    var start = new Date(+p[0], +p[1] - 1, +p[2]);
    if (isNaN(start.getTime())) return null;
    var now = new Date(); now.setHours(0, 0, 0, 0);
    if (now < lgAddDays(start, -21) || now >= lgAddDays(start, 7 * m.weeks)) return null;
    var days = Math.round((now - start) / 864e5);
    var finale = lgAddDays(start, 7 * (m.weeks - 1));
    return {
      meta: m, start: start, finale: finale, weeks: m.weeks,
      week: days < 0 ? 0 : Math.min(m.weeks, Math.floor(days / 7) + 1),
      pre: days < 0, startsToday: days === 0, over: now > finale
    };
  }
  function paintLeagueCard(right, c, info) {
    right.innerHTML = "";
    var m = info.meta;   // accent stays the store red (loadRight resets --ev each poll)
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", m.name || "Commander League"));
    head.appendChild(el("div", "sg-r-sub", info.pre ? "Fridays · 7pm · Free" : info.over ? "Final standings" : "Week " + info.week + " of " + info.weeks));
    right.appendChild(head);
    var rows = [];
    try { rows = global.BGFCL ? BGFCL.Engine.standings(c) : []; } catch (e) { rows = []; }
    var scored = rows.some(function (s) { return s.points > 0; });
    var prize = info.over ? "" : (m.prize || "Top 3 win prizes") + " on " + LG_MON[info.finale.getMonth()] + " " + info.finale.getDate();
    var box = el("div", "sg-league");
    if (!scored) {
      var s = info.start;
      box.appendChild(el("div", "sg-lg-big", info.startsToday ? "Starts tonight at 7pm" : info.pre ? "Starts " + LG_DOW[s.getDay()] + ", " + LG_MON[s.getMonth()] + " " + s.getDate() : "Every Friday at 7pm"));
      box.appendChild(el("div", "sg-lg-line", "Free to play, points every Friday"));
    } else {
      var tbl = el("div", "sg-stbl");
      var h = el("div", "sg-strow head");
      h.appendChild(el("span", "sg-st-rk", "#"));
      h.appendChild(el("span", "sg-st-nm", "Player"));
      h.appendChild(el("span", "sg-st-pt", "Pts"));
      tbl.appendChild(h);
      rows.slice(0, 5).forEach(function (r) {
        var row = el("div", "sg-strow" + (r.rank === 1 ? " top" : ""));
        row.appendChild(el("span", "sg-st-rk", String(r.rank)));
        row.appendChild(el("span", "sg-st-nm", r.name));
        row.appendChild(el("span", "sg-st-pt", String(r.points)));
        tbl.appendChild(row);
      });
      box.appendChild(tbl);
    }
    if (prize) box.appendChild(el("div", "sg-lg-line sg-lg-prize", prize));
    right.appendChild(box);
    addCornerQRUrl(right, LEAGUE_URL, "Scan to join");
  }

  // Big event card (image + details) for the showcase and live game view. The
  // image comes from the Shopify product (Worker feed); it's hidden if missing
  // or broken so the text still reads.
  function eventCardEls(ev, d, kick) {
    var card = el("div", "sg-r-event" + (ev.image ? " has-img" : ""));
    if (ev.image) {
      var box = el("div", "sg-re-img");
      var img = new Image(); img.src = ev.image; img.alt = "";
      img.onerror = function () { box.style.display = "none"; card.classList.remove("has-img"); };
      box.appendChild(img); card.appendChild(box);
    }
    var info = el("div", "sg-re-info");
    if (kick) info.appendChild(el("div", "sg-re-kick", kick));
    info.appendChild(el("div", "sg-re-name", cleanName(ev.name)));
    info.appendChild(el("div", "sg-re-when", whenLine(ev, d)));
    var meta = el("div", "sg-re-meta");
    meta.appendChild(el("span", "sg-ev-price", priceWord(ev)));
    meta.appendChild(document.createTextNode(" · "));
    meta.appendChild(el("span", "sg-ev-status " + statusCls(ev), statusWord(ev)));
    info.appendChild(meta);
    card.appendChild(info);
    return card;
  }

  function commanderView(c) {
    var rows = (global.BGFCL ? BGFCL.Engine.standings(c) : []).map(function (s) { return { rank: s.rank, name: s.name, pts: s.points }; });
    var night = liveNight(c);
    var round = night ? (night.currentGame || 0) : 0;
    return { title: "Commander League" + (round ? " — Game " + round : ""), rows: rows };
  }
  function swissView(t) {
    var rows = (global.BGFT && t.players ? BGFT.Engine.standings(t.players, t.rounds || {}) : []).map(function (s) { return { rank: s.rank, name: s.name, pts: s.points }; });
    var round = t.currentRound || 0;
    return { title: (t.name || "Tournament") + (round ? " — Round " + round : ""), rows: rows };
  }

  function paintStandings(right, view, active) {
    right.innerHTML = "";
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", view.title));
    head.appendChild(el("div", "sg-r-sub", "Live Standings"));
    right.appendChild(head);

    if (!view.rows.length) {
      right.appendChild(centerMsg("Standings appear as the event runs", "Players and points show here live."));
      addCornerQR(right, active);
      return;
    }
    var tbl = el("div", "sg-stbl");
    var h = el("div", "sg-strow head");
    h.appendChild(el("span", "sg-st-rk", "#"));
    h.appendChild(el("span", "sg-st-nm", "Player"));
    h.appendChild(el("span", "sg-st-pt", "Pts"));
    tbl.appendChild(h);
    view.rows.forEach(function (r) {
      var row = el("div", "sg-strow" + (r.rank === 1 ? " top" : ""));
      row.appendChild(el("span", "sg-st-rk", String(r.rank)));
      row.appendChild(el("span", "sg-st-nm", r.name));
      row.appendChild(el("span", "sg-st-pt", String(r.pts)));
      tbl.appendChild(row);
    });
    right.appendChild(tbl);
    addCornerQR(right, active);
  }

  // Swiss pairings for the current round.
  function paintPairings(right, t) {
    right.innerHTML = "";
    var round = t.currentRound || 0;
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", (t.name || "Tournament") + (round ? " — Round " + round : "")));
    head.appendChild(el("div", "sg-r-sub", "Pairings"));
    right.appendChild(head);

    var matches = (t.rounds && t.rounds[round]) || null;
    if (!matches || !Object.keys(matches).length) {
      right.appendChild(centerMsg("Pairings not posted yet", "They'll appear here when the round is paired."));
      addCornerQR(right, "tournament"); return;
    }
    var name = function (id) { return (t.players && t.players[id] && t.players[id].name) || "—"; };
    var keys = Object.keys(matches).sort(function (a, b) { var ta = matches[a].table, tb = matches[b].table; if (ta == null) return 1; if (tb == null) return -1; return ta - tb; });
    var list = el("div", "sg-plist");
    keys.forEach(function (k) {
      var m = matches[k], row = el("div", "sg-prow");
      row.appendChild(el("span", "sg-p-tbl", m.table != null ? ("T" + m.table) : "BYE"));
      var vs = el("div", "sg-p-vs");
      vs.appendChild(el("span", "sg-p-name" + (m.winner === "p1" ? " won" : ""), name(m.p1)));
      if (m.p2 != null) { vs.appendChild(el("span", "sg-p-x", "vs")); vs.appendChild(el("span", "sg-p-name" + (m.winner === "p2" ? " won" : ""), name(m.p2))); }
      else { vs.appendChild(el("span", "sg-p-x", "·")); vs.appendChild(el("span", "sg-p-name bye", "Bye")); }
      row.appendChild(vs);
      list.appendChild(row);
    });
    right.appendChild(list);
    addCornerQR(right, "tournament");
  }

  // Commander pods for tonight.
  function paintPods(right, c) {
    right.innerHTML = "";
    var night = liveNight(c);
    var round = night ? (night.currentGame || 0) : 0;
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", "Commander League" + (round ? " — Game " + round : "")));
    head.appendChild(el("div", "sg-r-sub", "Tonight's Pods"));
    right.appendChild(head);

    var pods = (night && night.pods) || null;
    if (!pods || !Object.keys(pods).length) {
      right.appendChild(centerMsg("Pods not assigned yet", "Seating shows here once the organizer assigns pods."));
      addCornerQR(right, "commander-league"); return;
    }
    var name = function (uid) { return (c.players && c.players[uid] && c.players[uid].name) || "Player"; };
    var list = el("div", "sg-plist");
    // pods can arrive from Firebase as an array with a null hole at index 0
    // (keys 1,2,… coerce to an array) — skip empty slots so a null doesn't blank
    // the whole panel.
    Object.keys(pods).filter(function (k) { return pods[k]; })
      .sort(function (a, b) { return (pods[a].table || 0) - (pods[b].table || 0); }).forEach(function (pn) {
        var p = pods[pn], row = el("div", "sg-prow");
        row.appendChild(el("span", "sg-p-tbl", "T" + (p.table != null ? p.table : "?")));
        var names = Object.keys(p.members || {}).map(name).join(" · ");
        row.appendChild(el("div", "sg-p-vs", names));
        list.appendChild(row);
      });
    right.appendChild(list);
    addCornerQR(right, "commander-league");
  }

  // A game event is active but has no standings — show its next event card.
  function paintEventCard(right, active) {
    right.innerHTML = "";
    var m = { pokemon: "pok", onepiece: "one piece", riftbound: "rift", mtg: "magic", cyberpunk: "cyber" }[active];
    var match = null;
    for (var i = 0; i < lastEvents.length; i++) {
      var g = (lastEvents[i].game || "").toLowerCase();
      if (m && g.indexOf(m) !== -1) { match = lastEvents[i]; break; }
    }
    var head = el("div", "sg-r-head");
    head.appendChild(el("div", "sg-r-title", (BGF.LABELS && BGF.LABELS[active]) || "Tonight"));
    head.appendChild(el("div", "sg-r-sub", "Now Playing"));
    right.appendChild(head);

    if (match) {
      right.appendChild(eventCardEls(match, evStart(match), match.game));
    } else {
      var card = el("div", "sg-r-event");
      card.appendChild(el("div", "sg-re-name", "See the upcoming events"));
      card.appendChild(el("div", "sg-re-kick", "No scheduled event for this game right now."));
      right.appendChild(card);
    }
    addCornerQR(right, active);
  }

  function paintWelcome(right) {
    right.innerHTML = "";
    var w = el("div", "sg-welcome");
    w.appendChild(el("img", "sg-welcome-logo"));
    w.lastChild.src = "assets/logo.png"; w.lastChild.alt = "";
    w.appendChild(el("div", "sg-welcome-h", "Welcome to Balance Gaming FL"));
    w.appendChild(el("div", "sg-welcome-sub", "Trading cards, tables, and tournaments — see what's on this week."));
    right.appendChild(w);
    addCornerQR(right, "main");
  }

  function centerMsg(t, b) { var c = el("div", "sg-welcome"); c.appendChild(el("div", "sg-welcome-h", t)); c.appendChild(el("div", "sg-welcome-sub", b)); return c; }

  // Corner QR — points at the active event's register link, else the store.
  function addCornerQR(right, active) {
    addCornerQRUrl(right, qrTargetFor(active), active === "main" ? "Scan to visit" : "Scan to register");
  }
  function addCornerQRUrl(right, url, cap) {
    var box = el("div", "sg-corner-qr");
    var svg = qrSvg(url, 4);
    if (!svg) return;
    box.innerHTML = svg;
    box.appendChild(el("div", "sg-corner-cap", cap || "Scan"));
    right.appendChild(box);
  }
  function qrTargetFor(active) {
    if (["pokemon", "onepiece", "riftbound", "mtg", "cyberpunk"].indexOf(active) !== -1) {
      var m = { pokemon: "pok", onepiece: "one piece", riftbound: "rift", mtg: "magic", cyberpunk: "cyber" }[active];
      for (var i = 0; i < lastEvents.length; i++) {
        var g = (lastEvents[i].game || "").toLowerCase();
        if (m && g.indexOf(m) !== -1 && lastEvents[i].registerUrl) return lastEvents[i].registerUrl;
      }
    }
    if (active !== "main") {
      var tonight = tonightRegisterUrl();
      if (tonight) return tonight;
    }
    return MAIN_SITE;
  }
  function tonightRegisterUrl() {
    var soonest = null;
    for (var i = 0; i < lastEvents.length; i++) {
      if (lastEvents[i].registerUrl) { soonest = lastEvents[i].registerUrl; if (isToday(evStart(lastEvents[i]))) return lastEvents[i].registerUrl; }
    }
    return soonest;
  }

  // ---- entrance QR (portrait) ------------------------------------------
  var lastQRUrl = "";
  function renderEntranceQR() {
    var host = document.getElementById("sgQR");
    if (!host || typeof global.qrcode !== "function") return;
    BGF.fbGet("signage/featured").then(function (featured) {
      var url = (function () {
        if (featured && typeof featured === "string") {
          for (var i = 0; i < lastEvents.length; i++) { var ru = lastEvents[i].registerUrl || ""; if (ru.indexOf(featured) !== -1) return ru; }
        }
        return tonightRegisterUrl() || EVENTS_URL;
      })();
      if (url === lastQRUrl) return;
      lastQRUrl = url;
      var svg = qrSvg(url, 6);
      if (svg) host.innerHTML = svg;
    });
  }

  // ---- ticker (with the special folded in) -----------------------------
  var lastTickerSig = "";
  var tickerPxPerSec = 80;
  function loadTicker() {
    Promise.all([BGF.fbGet("signage/ticker"), BGF.fbGet("signage/tickerSpeed"), BGF.fbGet("signage/special")]).then(function (r) {
      var lines = Array.isArray(r[0]) ? r[0].filter(Boolean) : [];
      var speed = Number(r[1]); if (!speed || speed < 10) speed = 80;
      var special = r[2];
      var specialText = special && special.text;
      var specialHidden = special && special.clearAtClose !== false && storeHour() >= CLOSE_HOUR;
      var items = [];
      if (specialText && !specialHidden) items.push({ special: true, text: specialText });
      lines.forEach(function (l) { items.push({ special: false, text: l }); });
      var sig = JSON.stringify(items) + "|" + speed;
      if (sig === lastTickerSig) return;
      lastTickerSig = sig; tickerPxPerSec = speed;
      renderTicker(items);
    });
  }
  function renderTicker(items) {
    var host = document.getElementById("sgTicker");
    if (!host) return;
    host.innerHTML = "";
    if (!items.length) { host.hidden = true; return; }
    host.hidden = false;
    var track = el("div", "sg-ticker-track");
    host.appendChild(track);
    function appendSeq() {
      items.forEach(function (it) {
        if (it.special) {
          var s = el("span", "sg-ticker-item sg-ticker-special");
          s.appendChild(el("b", null, "★ Today's special: "));
          s.appendChild(document.createTextNode(it.text));
          track.appendChild(s);
        } else {
          track.appendChild(el("span", "sg-ticker-item", it.text));
        }
        track.appendChild(el("span", "sg-ticker-dot", "•"));
      });
    }
    appendSeq(); // one sequence, to measure
    requestAnimationFrame(function () {
      var base = track.scrollWidth;
      if (base <= 0) return;
      var vw = host.clientWidth || window.innerWidth || base;
      // Repeat enough that the strip always fills the screen (no gap/pop), then
      // loop by exactly ONE sequence width so the start seamlessly follows the end.
      var repeats = Math.max(2, Math.ceil(vw / base) + 1);
      track.innerHTML = "";
      for (var i = 0; i < repeats; i++) appendSeq();
      var name = "sgmarq_" + Math.floor(base);
      if (!kfMade[name]) {
        kfMade[name] = true;
        var css = "@keyframes " + name + "{from{transform:translateX(0)}to{transform:translateX(-" + base + "px)}}";
        var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
      }
      var dur = Math.max(6, base / tickerPxPerSec);
      track.style.animation = name + " " + dur + "s linear infinite";
    });
  }

  // ---- Presentation mode (phone-controlled slides on the main board) ---
  // Reads /present { on, idx, slides:[imageUrl,...] }. When on, a fullscreen
  // slide overlay covers the board and shows slides[idx]; the phone remote
  // (present-remote.html) advances idx live. Nothing to relaunch — the board
  // just overlays and un-overlays. Main screen only.
  var presentEl = null, presentImg = null, presentCanvas = null, lastPresentSig = "";
  function ensurePresentEl() {
    if (presentEl) return;
    presentEl = document.createElement("div");
    presentEl.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;background:#000;display:none;align-items:center;justify-content:center;z-index:9000;overflow:hidden;";
    presentImg = document.createElement("img");
    presentImg.alt = "";
    presentImg.style.cssText = "max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;display:block;";
    presentEl.appendChild(presentImg);
    document.body.appendChild(presentEl);
  }
  function ensurePresentCanvas() {
    ensurePresentEl();
    if (presentCanvas) return;
    presentCanvas = document.createElement("canvas");
    presentCanvas.style.cssText = "max-width:100%;max-height:100%;width:auto;height:auto;display:block;";
    presentEl.appendChild(presentCanvas);
  }

  // pdf.js is loaded lazily — only when a PDF deck is actually in use — from the
  // CDN (the signage pages aren't under an artifact CSP, so external scripts are
  // fine). UMD 3.x exposes the global `pdfjsLib`.
  var PDFJS_VER = "3.11.174";
  var pdfLib = { state: "idle", api: null, cbs: [] };  // idle | loading | ready | failed
  function ensurePdfLib(cb) {
    if (pdfLib.state === "ready") return cb(pdfLib.api);
    if (pdfLib.state === "failed") return cb(null);
    pdfLib.cbs.push(cb);
    if (pdfLib.state === "loading") return;
    pdfLib.state = "loading";
    var s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/" + PDFJS_VER + "/pdf.min.js";
    s.onload = function () {
      var api = global.pdfjsLib || null;
      if (api) {
        try { api.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/" + PDFJS_VER + "/pdf.worker.min.js"; } catch (e) {}
        pdfLib.state = "ready"; pdfLib.api = api;
      } else { pdfLib.state = "failed"; }
      var cbs = pdfLib.cbs; pdfLib.cbs = []; cbs.forEach(function (f) { f(pdfLib.api); });
    };
    s.onerror = function () {
      pdfLib.state = "failed";
      var cbs = pdfLib.cbs; pdfLib.cbs = []; cbs.forEach(function (f) { f(null); });
    };
    document.head.appendChild(s);
  }

  // One loaded PDF document at a time; re-render only when the page (or deck) changes.
  var pdfDoc = { url: "", doc: null, loading: false, renderedSig: "" };
  function showPdfPage(url, idx) {
    ensurePdfLib(function (api) {
      if (!api) return;                         // pdf.js unavailable — leave the black overlay
      ensurePresentCanvas();
      if (presentImg) presentImg.hidden = true;
      presentCanvas.hidden = false;
      if (pdfDoc.url !== url) {
        if (pdfDoc.loading) return;
        pdfDoc.loading = true; pdfDoc.doc = null; pdfDoc.renderedSig = "";
        api.getDocument(url).promise.then(function (doc) {
          pdfDoc.doc = doc; pdfDoc.url = url; pdfDoc.loading = false;
          if (BGF.fbSet) BGF.fbSet("present/pages", doc.numPages);  // let the phone remote bound its page count
          renderPdfPage(idx);
        }).catch(function () { pdfDoc.loading = false; });
        return;
      }
      renderPdfPage(idx);
    });
  }
  function renderPdfPage(idx) {
    var doc = pdfDoc.doc; if (!doc) return;
    var pageNum = Math.min(Math.max(1, (idx | 0) + 1), doc.numPages);
    var sig = pdfDoc.url + "|" + pageNum;
    if (sig === pdfDoc.renderedSig) return;    // same page already shown — don't re-render every poll
    pdfDoc.renderedSig = sig;
    doc.getPage(pageNum).then(function (page) {
      var base = page.getViewport({ scale: 1 });
      var sw = window.innerWidth || 1920, sh = window.innerHeight || 1080;
      var scale = Math.min(sw / base.width, sh / base.height) * (window.devicePixelRatio || 1);
      if (!isFinite(scale) || scale <= 0) scale = 1.5;
      var vp = page.getViewport({ scale: scale });
      presentCanvas.width = Math.floor(vp.width);
      presentCanvas.height = Math.floor(vp.height);
      page.render({ canvasContext: presentCanvas.getContext("2d"), viewport: vp });
    }).catch(function () { pdfDoc.renderedSig = ""; });  // allow a retry on the next poll
  }

  function loadPresent() {
    if (!global.BGF) return;
    BGF.fbGet("present").then(function (p) {
      p = p || {};
      ensurePresentEl();
      var pdfUrl = (typeof p.pdf === "string" && p.pdf.trim()) ? p.pdf.trim() : "";
      var slides = (p.slides && p.slides.length) ? p.slides.filter(Boolean) : [];
      var on = p.on === true && (pdfUrl || slides.length > 0);
      if (!on) { presentEl.style.display = "none"; lastPresentSig = ""; return; }
      presentEl.style.display = "flex";
      var idx = p.idx || 0; if (idx < 0) idx = 0;
      if (pdfUrl) {                              // PDF deck wins over image slides
        showPdfPage(pdfUrl, idx);
      } else {
        if (idx > slides.length - 1) idx = slides.length - 1;
        if (presentCanvas) presentCanvas.hidden = true;
        presentImg.hidden = false;
        var url = slides[idx], sig = "img|" + idx + "|" + url;
        if (sig !== lastPresentSig) { lastPresentSig = sig; presentImg.src = url; }
      }
    }).catch(function () {});
  }

  // ---- Video background (YouTube in the standings panel) ---------------
  // Reads /video { on, url, sound }. When on, a YouTube video/playlist plays in
  // #sgRight (standings frame) so the events column + ticker stay on screen.
  // Driven through the IFrame Player API — NOT a dumb <iframe> — so a watchdog
  // can catch a stall/blank (flaky Wi-Fi, a YouTube error, the WebView dropping
  // the video surface) and restart playback instead of leaving the panel blank.
  // YouTube is the one embeddable source; the FAST "TV" channels (Pluto/Samsung)
  // don't expose an embeddable stream. Sound needs Fully Kiosk audio-autoplay.

  // Parse any YouTube URL form into { videoId, listId, channelId, live }.
  // Covers the formats the YouTube app hands you today — /shorts/, /live/, and a
  // channel's "live" page — not just /watch?v=. A link this failed to parse used
  // to fall through to the <video> path below and paint a white panel.
  function ytParse(raw) {
    if (!raw) return null;
    raw = String(raw).trim();
    var out = { videoId: "", listId: "", channelId: "", live: false }, m;

    // Playlists: only real, embeddable list ids. An autoplay mix/radio (RD…),
    // Watch Later (WL) or Liked (LL) id cannot be embedded as a playlist — the
    // player loads nothing — so ignore it and use the video id such links carry.
    if ((m = raw.match(/[?&]list=([A-Za-z0-9_-]+)/)) && /^(PL|UU|OL|FL)/.test(m[1])) out.listId = m[1];

    if ((m = raw.match(/youtube\.com\/live\/([A-Za-z0-9_-]{6,})/))) { out.videoId = m[1]; out.live = true; }
    else if ((m = raw.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{6,})/))) out.videoId = m[1];
    else if ((m = raw.match(/[?&]v=([A-Za-z0-9_-]{6,})/))) out.videoId = m[1];
    else if ((m = raw.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/))) out.videoId = m[1];
    else if ((m = raw.match(/youtube(?:-nocookie)?\.com\/(?:embed|v|e)\/([A-Za-z0-9_-]{6,})/)) && m[1] !== "videoseries" && m[1] !== "live_stream") out.videoId = m[1];
    // A channel's live page carries no video id — YouTube resolves the current
    // broadcast from the channel id instead.
    else if ((m = raw.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{10,})\/live/))) { out.channelId = m[1]; out.live = true; }
    else if ((m = raw.match(/youtube\.com\/embed\/live_stream[^#]*[?&]channel=(UC[A-Za-z0-9_-]{10,})/))) { out.channelId = m[1]; out.live = true; }

    if (!out.videoId && !out.listId && !out.channelId) {
      if (/^(PL|UU|OL|FL)[A-Za-z0-9_-]+$/.test(raw)) out.listId = raw;
      else if (/^UC[A-Za-z0-9_-]{10,}$/.test(raw)) { out.channelId = raw; out.live = true; }
      else if (/^[A-Za-z0-9_-]{11}$/.test(raw)) out.videoId = raw;
    }
    return (out.videoId || out.listId || out.channelId) ? out : null;
  }

  // Fire OS decode workaround. The Fire Stick's WebView plays newer uploads and
  // live streams with sound but paints the video area white, while older uploads
  // render fine — the difference is the codec YouTube serves. Newer/live content
  // is VP9/AV1; older content still carries an H.264 rendition, which is what this
  // WebView can actually composite. Lower resolutions are far likelier to have an
  // H.264 rendition, so `?vq=medium` on the TV's start URL asks for one.
  // Values: small (240p) · medium (360p) · large (480p) · hd720. Desktop browsers
  // don't need it — leave the param off there and quality stays automatic.
  var VQ = (function () {
    var v = qp("vq") || "";
    return /^(small|medium|large|hd720|hd1080|default)$/.test(v) ? v : "";
  })();
  function applyVQ(p) {
    if (!VQ || !p) return;
    try { if (p.setPlaybackQuality) p.setPlaybackQuality(VQ); } catch (e) {}
  }

  // Serialize player vars for an iframe src (the live_stream embed below is built
  // as a real iframe, so the API can't apply playerVars for us).
  function ytQuery(vars) {
    var parts = [];
    for (var k in vars) if (Object.prototype.hasOwnProperty.call(vars, k)) {
      parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(vars[k]));
    }
    return parts.join("&");
  }

  // Load the IFrame API once; queue callers until it's ready.
  var ytApiReady = false, ytApiLoading = false, ytApiCbs = [];
  function loadYTApi(cb) {
    if (ytApiReady && global.YT && global.YT.Player) { cb(); return; }
    ytApiCbs.push(cb);
    if (ytApiLoading) return;
    ytApiLoading = true;
    var prev = global.onYouTubeIframeAPIReady;
    global.onYouTubeIframeAPIReady = function () {
      if (typeof prev === "function") { try { prev(); } catch (e) {} }
      ytApiReady = true;
      var cbs = ytApiCbs.slice(); ytApiCbs = [];
      cbs.forEach(function (f) { try { f(); } catch (e) {} });
    };
    var s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    (document.head || document.body).appendChild(s);
  }

  // The video sits INSIDE the right panel (#sgRight); `videoOn` freezes the
  // panel's own repaints so the timer-driven standings refresh won't wipe it.
  var videoEl = null, videoHost = null, videoOn = false;
  var ytPlayer = null, fileVideo = null, ytPlayerReady = false, ytEverPlayed = false;
  var curSig = "", curKind = "", curParsed = null, curFileUrl = "", curSound = false, curBadReason = "";
  var wdTimer = null, wdLastTime = -1, wdStuck = 0, recovering = false;
  var WD_STEP_MS = 10000, WD_STUCK_LIMIT = 30000; // recover after ~30s frozen
  var buildFails = 0, videoFailed = false, MAX_BUILD_FAILS = 3;

  // YouTube IFrame API error codes. These are permanent for a given link — no
  // amount of rebuilding fixes them, so say what's wrong and stop retrying.
  var YT_ERRORS = {
    2: "YouTube rejected that link — the video ID looks wrong. Re-copy it with the Share button.",
    100: "That video isn't available — it may be private, deleted, or region-blocked.",
    101: "The owner doesn't allow this video to be played on other screens. Pick a different video, or upload an .mp4.",
    150: "The owner doesn't allow this video to be played on other screens. Pick a different video, or upload an .mp4."
  };
  // Error 5 is the WebView's HTML5 player giving up — worth a retry, then this.
  var NOTE_WEBVIEW = "This video won't play in this TV's browser. YouTube embeds often fail on the Fire Stick — upload the clip to Shopify Files and paste its .mp4 link instead.";

  function makeVideoEl() {
    var el = document.createElement("div");
    el.className = "sg-videobg";
    // Transparent container centred in the panel — the board's own background
    // shows as blank space around the video, not a black box.
    el.style.cssText = "position:absolute;top:0;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:inherit;";
    // Keep the 16:9 shape; the panel is narrower than 16:9 so it fills the width
    // and leaves blank board space top/bottom. The API replaces this host node.
    videoHost = document.createElement("div");
    videoHost.style.cssText = "width:100%;height:auto;aspect-ratio:16/9;max-height:100%;";
    el.appendChild(videoHost);
    return el;
  }

  // Decide how to play a URL. Embedded YouTube is unreliable inside old kiosk
  // WebViews (Fire OS) — many videos render a white frame with only audio — so a
  // direct video FILE (.mp4/.webm/…) is played through a native <video>, which
  // the WebView renders every time. YouTube links still use the IFrame player.
  function classifyVideo(raw) {
    if (!raw) return null;
    raw = String(raw).trim();
    if (/\.(mp4|m4v|webm|ogv|ogg|mov)(\?|#|$)/i.test(raw)) return { kind: "file", url: raw };
    var yt = ytParse(raw);
    if (yt) return { kind: "yt", parsed: yt };
    // A YouTube link we can't parse must NOT fall through to the <video> path —
    // a page URL in a <video> tag is exactly the white panel with no explanation.
    if (/(^|\/\/|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(raw)) return { kind: "bad", reason: ytHint(raw) };
    if (/^https?:\/\//i.test(raw)) return { kind: "file", url: raw }; // best-effort: treat any other URL as a file
    return null;
  }

  // Why a YouTube link is unusable, phrased so whoever is holding the phone can fix it.
  function ytHint(raw) {
    if (/youtube\.com\/(@|c\/|user\/)[^/?#]+\/live/i.test(raw))
      return "A channel @handle link can't be embedded. Open the live stream itself and copy that link (youtube.com/live/…).";
    if (/[?&]list=(WL|LL)/.test(raw))
      return "Watch Later and Liked playlists are private, so the TV can't play them. Use a public playlist or a single video.";
    if (/[?&]list=/.test(raw))
      return "That link is an autoplay mix, not a real playlist. Copy the video's own link instead.";
    return "Couldn't read a video ID from that YouTube link. Use YouTube's Share button and paste the youtu.be/… link.";
  }

  function buildYT() {
    if (!global.YT || !global.YT.Player || !videoHost || !curParsed) return;
    var vars = {
      autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1,
      iv_load_policy: 3, fs: 0, disablekb: 1, mute: curSound ? 0 : 1
    };
    // `origin` is required by current YouTube embeds for the JS API handshake;
    // without it some builds sit on a blank frame forever.
    try { if (location.origin && location.origin.indexOf("http") === 0) vars.origin = location.origin; } catch (e) {}
    if (curParsed.listId) { vars.listType = "playlist"; vars.list = curParsed.listId; vars.loop = 1; }
    // No loop=1&playlist=<id> hack for a single video: YouTube mishandles it on a
    // live stream (it tries to wrap the broadcast in a one-item playlist and
    // renders nothing at all). Looping is done from onStateChange/ENDED instead.

    var mount, onIframe = false;
    if (curParsed.channelId && !curParsed.videoId) {
      // A channel's live page has no video id, so use YouTube's live_stream embed,
      // which resolves the channel's current broadcast. Building the player on an
      // existing iframe keeps the watchdog working — that needs enablejsapi=1.
      vars.enablejsapi = 1;
      mount = document.createElement("iframe");
      mount.setAttribute("allow", "autoplay; encrypted-media");
      mount.setAttribute("allowfullscreen", "");
      mount.setAttribute("frameborder", "0");
      mount.style.cssText = "width:100%;height:100%;border:0;display:block;";
      mount.src = "https://www.youtube.com/embed/live_stream?channel=" + encodeURIComponent(curParsed.channelId) + "&" + ytQuery(vars);
      onIframe = true;
    } else {
      mount = document.createElement("div");
      mount.style.cssText = "width:100%;height:100%;";
    }
    videoHost.innerHTML = ""; videoHost.appendChild(mount);
    ytPlayerReady = false; ytEverPlayed = false; wdLastTime = -1; wdStuck = 0;

    var opts = {
      events: {
        onReady: function (e) {
          ytPlayerReady = true;
          try { if (curSound) e.target.unMute(); else e.target.mute(); } catch (x) {}
          applyVQ(e.target);
          try { e.target.playVideo(); } catch (x) {}
        },
        onStateChange: function (e) {
          var S = global.YT.PlayerState;
          // Re-assert quality on every start: YouTube renegotiates upward on its own.
          if (e.data === S.PLAYING) { ytEverPlayed = true; buildFails = 0; applyVQ(ytPlayer); reportVideoStatus(true, ""); return; }
          // Loop a finished video by seeking back to the start; nudge a pause.
          if (e.data === S.ENDED) { try { ytPlayer.seekTo(0, true); } catch (x) {} }
          if (e.data === S.ENDED || e.data === S.PAUSED) { try { ytPlayer.playVideo(); } catch (x) {} }
        },
        onError: function (e) {
          var msg = YT_ERRORS[e && e.data];
          if (msg) failVideo(msg); else recoverVideo();
        }
      }
    };
    // On an existing iframe the API ignores these — the src already carries them.
    if (!onIframe) {
      opts.width = "100%"; opts.height = "100%";
      opts.videoId = curParsed.videoId || undefined;
      opts.playerVars = vars;
    }
    try { ytPlayer = new global.YT.Player(mount, opts); }
    catch (e) { recoverVideo(); }
  }

  function buildFile() {
    if (!videoHost || !curFileUrl) return;
    var v = document.createElement("video");
    v.style.cssText = "width:100%;height:auto;aspect-ratio:16/9;max-height:100%;display:block;background:#000;";
    v.autoplay = true; v.loop = true; v.muted = !curSound; v.controls = false;
    v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
    if (!curSound) v.setAttribute("muted", ""); // some webviews need the attribute too
    v.src = curFileUrl;
    videoHost.innerHTML = ""; videoHost.appendChild(v);
    fileVideo = v; ytPlayerReady = true; wdLastTime = -1; wdStuck = 0;
    var play = function () { try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} };
    v.addEventListener("loadedmetadata", play);
    v.addEventListener("canplay", play);
    v.addEventListener("playing", function () { ytEverPlayed = true; buildFails = 0; reportVideoStatus(true, ""); });
    v.addEventListener("ended", play);            // loop should cover it; belt-and-suspenders
    v.addEventListener("error", function () {
      recoverVideo("Couldn't load that video file. Check the link is public and points straight at an .mp4.");
    });
    play();
  }

  function buildActive() {
    if (curKind === "file") buildFile();
    else loadYTApi(function () { if (videoOn && curKind === "yt") buildYT(); });
  }

  function destroyPlayers() {
    try { if (ytPlayer && ytPlayer.destroy) ytPlayer.destroy(); } catch (e) {}
    ytPlayer = null;
    if (fileVideo) { try { fileVideo.pause(); fileVideo.removeAttribute("src"); fileVideo.load(); } catch (e) {} fileVideo = null; }
    ytPlayerReady = false; ytEverPlayed = false;
  }

  // Push the outcome to Firebase so config.html can show it on the phone. The TV
  // is across the room and has no console — without this, every failure mode looks
  // the same from where the link was pasted.
  var lastStatus = null, lastNote = "";
  function reportVideoStatus(ok, msg) {
    var s = ok ? "ok" : ("fail:" + msg);
    if (!ok) lastNote = msg || "";
    if (s === lastStatus || !global.BGF || !BGF.fbSet) return;
    lastStatus = s;
    try { BGF.fbSet("video/status", { ok: !!ok, note: msg || "", at: Date.now() }).catch(function () {}); }
    catch (e) {}
  }

  // Give up on this link and say why, in the panel where the video would be. A
  // white rectangle is indistinguishable from a broken TV; a sentence isn't.
  function failVideo(msg) {
    videoFailed = true;
    reportVideoStatus(false, msg);
    destroyPlayers();
    if (!videoHost) return;
    videoHost.innerHTML = "";
    var box = document.createElement("div");
    box.style.cssText = "width:100%;height:100%;display:flex;align-items:center;justify-content:center;text-align:center;" +
      "padding:5%;box-sizing:border-box;line-height:1.35;font-weight:600;font-size:22px;font-size:clamp(14px,1.7vw,26px);color:#fff;opacity:.92;";
    box.textContent = msg;
    videoHost.appendChild(box);
  }

  function recoverVideo(reason) {
    if (recovering || videoFailed) return;
    // A rebuild loop that never succeeds just holds a blank panel — cap it.
    if (++buildFails > MAX_BUILD_FAILS) { failVideo(reason || NOTE_WEBVIEW); return; }
    recovering = true;
    wdLastTime = -1; wdStuck = 0;
    destroyPlayers();
    setTimeout(function () {
      recovering = false;
      if (videoOn && !videoFailed) buildActive();
    }, 2500);
  }

  // Watchdog: if playback should be advancing but currentTime is frozen (buffering
  // forever / blank surface), rebuild the player; if paused/ended, nudge it.
  function videoWatchdog() {
    if (!videoOn || recovering || videoFailed) return;
    if (curKind === "file") {
      if (!fileVideo) return;
      var ft = fileVideo.currentTime, paused = fileVideo.paused, paused2 = fileVideo.ended;
      if (paused || paused2) { try { fileVideo.play(); } catch (e) {} wdStuck = 0; wdLastTime = -1; return; }
      if (typeof ft === "number" && Math.abs(ft - wdLastTime) < 0.2) wdStuck += WD_STEP_MS; else wdStuck = 0;
      wdLastTime = (typeof ft === "number") ? ft : wdLastTime;
      if (wdStuck >= WD_STUCK_LIMIT) recoverVideo();
      return;
    }
    if (!ytPlayer || !ytPlayerReady || !global.YT) return;
    var S = global.YT.PlayerState, st, t;
    try { st = ytPlayer.getPlayerState(); t = ytPlayer.getCurrentTime(); }
    catch (e) { recoverVideo(); return; }
    if (st === S.PLAYING) { ytEverPlayed = true; applyVQ(ytPlayer); } // ABR climbs back up; hold it down
    if (st === S.PLAYING || st === S.BUFFERING) {
      if (typeof t === "number" && Math.abs(t - wdLastTime) < 0.2) wdStuck += WD_STEP_MS; else wdStuck = 0;
      wdLastTime = (typeof t === "number") ? t : wdLastTime;
      if (wdStuck >= WD_STUCK_LIMIT) recoverVideo(ytEverPlayed ? null : NOTE_WEBVIEW);
    } else {
      // UNSTARTED/CUED/PAUSED/ENDED: nudge it, but keep counting. This branch used
      // to reset the counter, so a player that never started was never rebuilt —
      // it just held a white panel indefinitely.
      wdStuck += WD_STEP_MS; wdLastTime = -1;
      try { ytPlayer.playVideo(); } catch (e) {}
      if (wdStuck >= WD_STUCK_LIMIT) recoverVideo(ytEverPlayed ? null : NOTE_WEBVIEW);
    }
  }

  function teardownVideo() {
    videoOn = false; curSig = ""; curParsed = null; curFileUrl = ""; curKind = ""; curBadReason = "";
    buildFails = 0; videoFailed = false;
    destroyPlayers();
    if (videoEl && videoEl.parentNode) videoEl.parentNode.removeChild(videoEl);
    rightActive = null; // force loadRight to treat this as a change and repaint
    loadRight();        // (the panel was emptied to host the video)
  }

  function loadVideo() {
    if (!global.BGF) return;
    var right = document.getElementById("sgRight");
    if (!right) return;
    BGF.fbGet("video").then(function (v) {
      v = v || {};
      var src = (v.on === true) ? classifyVideo(v.url) : null;
      if (!src) { if (videoOn) teardownVideo(); return; } // off or unrecognized URL
      var sound = (v.sound === true);
      var ident = src.kind === "file" ? src.url
        : src.kind === "bad" ? src.reason
        : (src.parsed.videoId + "|" + src.parsed.listId + "|" + src.parsed.channelId);
      var sig = src.kind + "|" + ident + "|" + (sound ? 1 : 0);
      // Same video already running — leave it completely alone (never reload on poll).
      if (videoOn && sig === curSig && videoEl && videoEl.parentNode === right) {
        // A re-save from the phone clears /video/status; re-publish the verdict we
        // already have so the panel there doesn't sit blank forever.
        if (!v.status && (videoFailed || ytEverPlayed)) {
          lastStatus = null;
          reportVideoStatus(!videoFailed, videoFailed ? lastNote : "");
        }
        return;
      }
      curSig = sig; curKind = src.kind; curSound = sound;
      curParsed = (src.kind === "yt") ? src.parsed : null;
      curFileUrl = (src.kind === "file") ? src.url : "";
      curBadReason = (src.kind === "bad") ? src.reason : "";
      videoOn = true;
      buildFails = 0; videoFailed = false; lastStatus = null; // new link: fresh retries, re-report
      if (!videoEl) videoEl = makeVideoEl();
      if (videoEl.parentNode !== right) { right.innerHTML = ""; right.appendChild(videoEl); }
      destroyPlayers();  // clear any previous player before building the new one
      if (curKind === "bad") { failVideo(curBadReason); return; }
      if (!wdTimer) wdTimer = setInterval(videoWatchdog, WD_STEP_MS);
      buildActive();
    }).catch(function () {});
  }

  // ---- Live tournament overlay (Pokémon / TOM) -------------------------
  // When the "Live event on TV" toggle (display/board) is on AND a Pokémon TOM
  // tournament is live, overlay the full-screen tournament board (board.html —
  // the rotating pairings ↔ standings). Commander/Swiss keep their in-panel
  // standings (handled by loadRight), so this is scoped to Pokémon only.
  var tvOvEl = null, tvOvFrame = null, tvOvSrc = "";
  // Stable per page-load cache-buster so a reload picks up a new board.html,
  // but the src stays constant across polls (no reload loop). Refreshes on the
  // page's hourly self-reload.
  var tvCb = String(Date.now());
  function ensureTvOverlay() {
    if (tvOvEl) return;
    tvOvEl = document.createElement("div");
    tvOvEl.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;background:#0b0d12;display:none;z-index:9500;";
    tvOvFrame = document.createElement("iframe");
    tvOvFrame.setAttribute("scrolling", "no");
    tvOvFrame.setAttribute("title", "Live tournament board");
    tvOvFrame.style.cssText = "width:100%;height:100%;border:0;display:block;";
    tvOvEl.appendChild(tvOvFrame);
    document.body.appendChild(tvOvEl);
  }
  // The live board (board.html) carries its own bottom bars — the shelf/snack ad
  // strip (shelf.js) and the "Posted / Auto-updating" footer — so the overlay is
  // full-bleed and does NOT reserve the signage ticker (that would stack a third
  // bar). To show the signage ticker instead of the shelf bar, pass board.html
  // ?shelf=0 and reserve the band here.
  function applyTvOverlay(src) {
    ensureTvOverlay();
    if (!src) {
      if (tvOvSrc) { tvOvSrc = ""; tvOvFrame.src = "about:blank"; tvOvEl.style.display = "none"; }
      return;
    }
    tvOvEl.style.display = "block";
    if (src !== tvOvSrc) { tvOvSrc = src; tvOvFrame.src = src; }
  }
  // Rotating variant: cycle a list of boards on the Pokémon overlay every
  // GAME_ROTATE_MS (e.g. tonight's event card ↔ the League Pass check-in
  // roster). A one-item list behaves like applyTvOverlay; [] hides it.
  var tvOvList = [], tvOvIdx = 0, tvOvAt = 0;
  function applyTvOverlayList(list) {
    list = (list || []).filter(Boolean);
    if (!list.length) { applyTvOverlay(""); tvOvList = []; return; }
    var key = list.join("|");
    if (key !== tvOvList.join("|")) { tvOvList = list; tvOvIdx = 0; tvOvAt = Date.now(); applyTvOverlay(list[0]); return; }
    if (list.length === 1) { applyTvOverlay(list[0]); return; }
    if (Date.now() - tvOvAt >= GAME_ROTATE_MS) { tvOvIdx = (tvOvIdx + 1) % list.length; tvOvAt = Date.now(); }
    applyTvOverlay(list[tvOvIdx % list.length]);
  }
  // A Pokémon tournament counts as "live" only if its TOM snapshot was updated
  // this recently; otherwise the Pokémon toggle shows the event card, not a
  // stale old board. ~3h: a couple hours after the last round posts the screen
  // reverts to the place card, while a between-rounds lull mid-event (rounds
  // run well under an hour) never trips it.
  var TOURNEY_LIVE_MS = 3 * 3600 * 1000;
  // updatedMs of the newest TOM event — the exact one board.html would show
  // (its lexicographically-last MM-DD/YY-MM key). A tiny shallow read plus one
  // leaf read, so the 5s poll stays cheap on a weak kiosk.
  function latestTomUpdatedMs() {
    if (!BGF.fbShallow) {
      return BGF.fbGet("tournaments").then(function (all) {
        if (!all) return 0;
        var best = 0;
        Object.keys(all).forEach(function (k) {
          var t = all[k];
          if (/^\d{2}-\d{2}-\d+$/.test(k) && t && t.meta) best = Math.max(best, t.meta.updatedMs || 0);
        });
        return best;
      }).catch(function () { return 0; });
    }
    return BGF.fbShallow("tournaments").then(function (keys) {
      var tom = (keys ? Object.keys(keys) : []).filter(function (k) { return /^\d{2}-\d{2}-\d+$/.test(k); }).sort();
      if (!tom.length) return 0;
      return BGF.fbGet("tournaments/" + tom[tom.length - 1] + "/meta/updatedMs").then(function (v) { return v || 0; });
    }).catch(function () { return 0; });
  }
  function loadTourneyOverlay() {
    if (!global.BGF) return;
    Promise.all([BGF.fbGet("display/board"), BGF.getConfig()]).then(function (r) {
      var on = r[0] === true;
      var active = (r[1] && r[1].active) || "main";
      tomOnScreen = (on && active === "pokemon") ? "pokemon" : null;   // the round clock follows this board
      if (on && active === "pokemon") {
        // Show the tournament board whenever the toggle is on and Pokémon is the
        // active game — identical to opening board.html directly. The board page
        // itself renders live pairings/standings when a tournament is posted, or
        // its "Tournament Boards" placeholder until then. Previously this was
        // gated on a tournament updated within the last 12h, so the TV stayed
        // blank while the computer link showed the placeholder — now they match,
        // and the toggle alone controls whether the board is up.
        // Cache-bust with "cb", NOT "t": board.html reads "t" as a tournament
        // PIN, so a "t" cache-buster pinned the board to a nonexistent id and
        // idled it. Forward only params the board uses (rotate/fit for portrait
        // TVs); never forward "t"/"cb" from this page's own URL.
        var p = new URLSearchParams(location.search), extra = "", demo = p.has("demo");
        ["rotate", "fit", "demo"].forEach(function (k) {
          if (p.has(k)) extra += "&" + k + "=" + encodeURIComponent(p.get(k));
        });
        // Show the live board only while a Pokémon tournament is actually
        // running (its TOM snapshot updated within TOURNEY_LIVE_MS). Between
        // events — including before tonight's event is pushed from TOM — show
        // the "tonight's event" card (event-tv.html) so walk-ins see tonight's
        // event instead of a stale old tournament board. The board is scoped to
        // Pokémon (?game=pokemon) so a One Piece / Magic / Riftbound _live
        // pointer from the extension can never surface here. ?demo always
        // previews the board.
        // Monday (League Pass night) with no live tournament: the League Pass
        // roster + check-in QR instead of the event card.
        latestTomUpdatedMs().then(function (ms) {
          var liveNow = demo || (ms > 0 && (Date.now() - ms < TOURNEY_LIVE_MS));
          if (liveNow) { applyTvOverlayList(["board.html?game=pokemon&cb=" + tvCb + extra]); return; }
          // A scheduled event takes the big TV. On a league night with an event
          // the TV rotates the event card and the League Pass roster so players
          // not in the event can still check in; a league night with no event
          // shows the roster; an ordinary night shows the event card.
          eventTonight("pokemon").then(function (hasEv) {
            var ev = "event-tv.html?game=pokemon&t=" + tvCb + extra;
            var roster = "league-board.html?game=pokemon&t=" + tvCb;
            var lg = leagueNight("pokemon");
            applyTvOverlayList(lg ? (hasEv ? [ev, roster] : [roster]) : [ev]);
          });
        }).catch(function () {
          applyTvOverlayList(["board.html?game=pokemon&cb=" + tvCb + extra]);
        });
      } else {
        applyTvOverlay(""); tvOvList = [];
      }
    }).catch(function () {});
  }

  // ---- Live trivia overlay ---------------------------------------------
  // When the trivia host flips "Show on the main TV" (trivia/show === true),
  // overlay the full-screen trivia board over the signage. Off → back to normal.
  var triviaOvEl = null, triviaOvFrame = null, triviaOvSrc = "", triviaCb = String(Date.now());
  function ensureTriviaOverlay() {
    if (triviaOvEl) return;
    triviaOvEl = document.createElement("div");
    triviaOvEl.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;background:#0b1020;display:none;z-index:9600;";
    triviaOvFrame = document.createElement("iframe");
    triviaOvFrame.setAttribute("scrolling", "no");
    triviaOvFrame.setAttribute("title", "Live trivia board");
    triviaOvFrame.style.cssText = "width:100%;height:100%;border:0;display:block;";
    triviaOvEl.appendChild(triviaOvFrame);
    document.body.appendChild(triviaOvEl);
  }
  function loadTriviaOverlay() {
    if (!global.BGF) return;
    BGF.fbGet("trivia/show").then(function (on) {
      ensureTriviaOverlay();
      if (on === true) {
        var src = "trivia/board.html?t=" + triviaCb;
        triviaOvEl.style.display = "block";
        if (src !== triviaOvSrc) { triviaOvSrc = src; triviaOvFrame.src = src; }
      } else if (triviaOvSrc) {
        triviaOvSrc = ""; triviaOvFrame.src = "about:blank"; triviaOvEl.style.display = "none";
      }
    }).catch(function () {});
  }

  // ---- Bingo overlay ---------------------------------------------------
  // When the bingo host flips "Show board on main TV" (bingo/show === true),
  // overlay the full-screen bingo board. Off → back to normal signage.
  var bingoOvEl = null, bingoOvFrame = null, bingoOvSrc = "", bingoCb = String(Date.now());
  function ensureBingoOverlay() {
    if (bingoOvEl) return;
    bingoOvEl = document.createElement("div");
    bingoOvEl.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;background:#0b0d10;display:none;z-index:9650;";
    bingoOvFrame = document.createElement("iframe");
    bingoOvFrame.setAttribute("scrolling", "no");
    bingoOvFrame.setAttribute("title", "Bingo board");
    bingoOvFrame.setAttribute("allow", "autoplay");   // let the board's call-out audio autoplay inside the overlay
    bingoOvFrame.style.cssText = "width:100%;height:100%;border:0;display:block;";
    bingoOvEl.appendChild(bingoOvFrame);
    document.body.appendChild(bingoOvEl);
  }
  function loadBingoOverlay() {
    if (!global.BGF) return;
    // Show the full-screen bingo board when the host flips "Show board on main
    // TV" (bingo/show) OR whenever Bingo is the active mode (active === "bingo").
    // Bingo isn't a marketed event, so turning it on should put the board up —
    // not send the signage hunting for a "bingo event" (which shows "no events").
    Promise.all([BGF.fbGet("bingo/show"), BGF.getConfig()]).then(function (r) {
      var on = r[0] === true || ((r[1] && r[1].active) === "bingo");
      ensureBingoOverlay();
      if (on) {
        var src = "bingo-board.html?t=" + bingoCb;
        bingoOvEl.style.display = "block";
        if (src !== bingoOvSrc) { bingoOvSrc = src; bingoOvFrame.src = src; }
      } else if (bingoOvSrc) {
        bingoOvSrc = ""; bingoOvFrame.src = "about:blank"; bingoOvEl.style.display = "none";
      }
    }).catch(function () {});
  }

  // ---- Game-event overlay (Magic / One Piece / Riftbound) --------------
  // "Live event on TV" should put these games on the big board like Pokémon.
  // When the Balance Live Standings extension is pushing a LIVE board for the
  // active game (tournaments/_live → x-<code>-…), overlay that live board
  // (board.html pinned to it). Otherwise show the game's "tonight's event"
  // splash (event-tv.html) so the screen still promotes the night.
  var GAME_OV = { mtg: 1, onepiece: 1, riftbound: 1, cyberpunk: 1 };
  var GAME_CODE = { mtg: "mtg", onepiece: "one", riftbound: "rft", cyberpunk: "cyb" };  // extension key prefixes
  var GAME_LIVE_MS = 8 * 3600 * 1000;                                 // treat a pushed board as live for 8h
  var gameOvEl = null, gameOvFrame = null, gameOvSrc = "", gameCb = String(Date.now());
  // Rotation across concurrent events (active game + signage/tvRotate extras).
  var gameOvRotList = [], gameOvRotIdx = 0, gameOvRotAt = 0, GAME_ROTATE_MS = 15000;
  // Which game's board is on screen right now, for the round-countdown badge:
  // the game overlay's current rotation entry, and (higher z) the Pokémon board.
  var gameOvOnScreen = null, tomOnScreen = null;
  function ensureGameOverlay() {
    if (gameOvEl) return;
    gameOvEl = document.createElement("div");
    gameOvEl.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;background:#0b0d12;display:none;z-index:9300;";
    gameOvFrame = document.createElement("iframe");
    gameOvFrame.setAttribute("scrolling", "no");
    gameOvFrame.setAttribute("title", "Tonight's event");
    gameOvFrame.style.cssText = "width:100%;height:100%;border:0;display:block;";
    gameOvEl.appendChild(gameOvFrame);
    document.body.appendChild(gameOvEl);
  }
  function showGameOv(item) { gameOvOnScreen = item.game; gameOvEl.style.display = "block"; if (item.url !== gameOvSrc) { gameOvSrc = item.url; gameOvFrame.src = item.url; } }
  function hideGameOv() { gameOvOnScreen = null; if (gameOvSrc) { gameOvSrc = ""; gameOvFrame.src = "about:blank"; gameOvEl.style.display = "none"; } }
  // A game's board for the main TV: its live extension board wins, then its
  // Event-tonight flags (same source as the event-tv card). A scheduled event
  // wins the big TV, so the League Pass roster only shows on a league night
  // with no event tonight. BGFG.hasEventTonight caches per game (~4 min); we
  // keep a synchronous mirror so the board-list build below stays sync.
  var evTonight = {};
  function eventTonight(g) {
    if (!global.BGFG || !BGFG.hasEventTonight) return Promise.resolve(false);
    return BGFG.hasEventTonight(g).then(function (v) { evTonight[g] = v; return v; }).catch(function () { return !!evTonight[g]; });
  }
  // Boards a game contributes to the main-TV rotation, in order. A live
  // extension board wins outright. Otherwise: the active game always shows its
  // event splash; on a league night it also shows the League Pass roster so
  // players not in the event can still check in (both rotate). An extra (a
  // "rotate on the big TV" game that isn't active) joins only on its league
  // night — roster, plus its event splash if an event is scheduled. Returns []
  // when the game has nothing to show right now.
  function boardsForGame(g, live, isActive) {
    var code = GAME_CODE[g];
    var liveForGame = live && typeof live.key === "string" && code &&
      live.key.indexOf("x-" + code + "-") === 0 && (Date.now() - (live.updatedMs || 0) < GAME_LIVE_MS);
    if (liveForGame) return ["board.html?t=" + encodeURIComponent(live.key)];
    var ev = "event-tv.html?game=" + g + "&t=" + gameCb;
    var roster = "league-board.html?game=" + g + "&t=" + gameCb;
    var lg = leagueNight(g);
    if (isActive) {
      if (lg && evTonight[g]) return [ev, roster];   // both: event + check-in roster
      if (lg) return [roster];                        // league night, no event
      return [ev];                                    // ordinary night → event splash
    }
    if (lg) return evTonight[g] ? [ev, roster] : [roster];   // extra only on its league night
    return [];
  }
  function loadGameOverlay() {
    if (!global.BGF) return;
    Promise.all([BGF.fbGet("display/board"), BGF.getConfig(), BGF.fbGet("signage/tvRotate"), BGF.fbGet("tournaments/_live")]).then(function (r) {
      var on = r[0] === true;
      var active = (r[1] && r[1].active) || "main";
      var extras = Array.isArray(r[2]) ? r[2] : [];
      var live = r[3];
      ensureGameOverlay();
      if (!on) { hideGameOv(); gameOvRotList = []; return; }
      // Refresh event-tonight flags for every candidate before deciding, so a
      // scheduled event beats the roster on this game's league night.
      var cand = [active].concat(extras).filter(function (g) { return g && g !== "main" && GAME_OV[g]; });
      Promise.all(cand.map(eventTonight)).then(function () { buildGameOverlay(active, extras, live); }).catch(function () { buildGameOverlay(active, extras, live); });
    }).catch(function () {});
  }
  function buildGameOverlay(active, extras, live) {
      // Build the ordered, de-duplicated list of boards to show. Only GAME_OV
      // games use this overlay (Pokémon has its own). The active game always
      // shows (its event splash when nothing is live/league); an extra only
      // rotates in while it's actually live or on its league night.
      var items = [], seen = {};   // [{ game, url }] — keep the game key so the TV's round clock can follow the board on screen
      [active].concat(extras).forEach(function (g) {
        if (!g || g === "main" || !GAME_OV[g]) return;
        boardsForGame(g, live, g === active).forEach(function (url) {
          if (url && !seen[url]) { seen[url] = 1; items.push({ game: g, url: url }); }
        });
      });
      if (!items.length) { hideGameOv(); gameOvRotList = []; return; }
      var key = items.map(function (it) { return it.url; }).join("|");
      // Set changed → show the first board now and (re)start the rotation clock.
      if (key !== gameOvRotList.map(function (it) { return it.url; }).join("|")) {
        gameOvRotList = items; gameOvRotIdx = 0; gameOvRotAt = Date.now(); showGameOv(items[0]); return;
      }
      if (items.length === 1) { showGameOv(items[0]); return; }
      if (Date.now() - gameOvRotAt >= GAME_ROTATE_MS) {       // flip to the next event
        gameOvRotIdx = (gameOvRotIdx + 1) % items.length; gameOvRotAt = Date.now();
      }
      showGameOv(items[gameOvRotIdx % items.length]);
  }

  // ---- Round countdown badge (display/timer) ---------------------------
  // Top-right clock for the game whose board is on screen. Layered at z 9550:
  // above the game (9300) and Pokémon (9500) boards, below trivia (9600) and
  // bingo (9650) so those cover it. Reads display/timer every 5s and ticks the
  // digits locally every second from startedAt + lengthMs (the kiosk compares
  // its own clock to the server timestamp, so keep the kiosks time-synced).
  var timerBadgeEl = null, timerNode = {}, timerBoardOn = false;
  function ensureTimerBadge() {
    if (timerBadgeEl) return;
    timerBadgeEl = document.createElement("div");
    timerBadgeEl.style.cssText = "position:fixed;top:2.2vh;right:1.6vw;z-index:9550;display:none;text-align:center;" +
      "padding:1.1vh 1.8vw;border-radius:1.4vh;background:rgba(9,11,15,.82);border:.35vh solid #888;" +
      "box-shadow:0 1vh 3vh rgba(0,0,0,.5);font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;";
    timerBadgeEl.innerHTML =
      '<div class="tb-r" style="font-size:1.9vh;font-weight:800;letter-spacing:.09em;text-transform:uppercase;"></div>' +
      '<div class="tb-t" style="font-size:6.4vh;font-weight:900;line-height:1;margin-top:.2vh;font-variant-numeric:tabular-nums;"></div>' +
      '<div class="tb-n" style="font-size:1.7vh;font-weight:700;margin-top:.2vh;height:1.9vh;"></div>';
    document.body.appendChild(timerBadgeEl);
  }
  function timerClock(ms) { var s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60); s = s % 60; return m + ":" + (s < 10 ? "0" : "") + s; }
  function tickTimer() {
    ensureTimerBadge();
    var game = tomOnScreen || gameOvOnScreen;   // the Pokémon board sits above the game overlay
    var t = (game && timerBoardOn) ? timerNode[game] : null;
    if (!t || (t.state !== "running" && t.state !== "paused")) { timerBadgeEl.style.display = "none"; return; }
    var paused = t.state === "paused";
    var remaining = paused ? (t.pausedLeftMs || 0) : ((t.startedAt || 0) + (t.lengthMs || 0) - Date.now());
    if (!paused && remaining < -15 * 60000) { timerBadgeEl.style.display = "none"; return; }   // hide 15 min after time
    var color = (BGF.COLORS && BGF.COLORS[game]) || "#a07bff";
    var over = remaining <= 0;
    var tint = over ? "#ff5a5f" : (remaining < 5 * 60000 ? "#f5a623" : color);   // red at time, amber under 5:00
    timerBadgeEl.style.borderColor = tint;
    var r = timerBadgeEl.querySelector(".tb-r"); r.textContent = "Round " + (t.round || 1); r.style.color = tint;
    var tm = timerBadgeEl.querySelector(".tb-t"); tm.textContent = over ? "Time" : timerClock(remaining); tm.style.color = tint;
    var n = timerBadgeEl.querySelector(".tb-n"); n.textContent = paused ? "Paused" : ""; n.style.color = tint;
    timerBadgeEl.style.display = "block";
  }
  function loadTimer() {
    if (!global.BGF) return;
    Promise.all([BGF.fbGet("display/board"), BGF.fbGet("display/timer")]).then(function (r) {
      timerBoardOn = r[0] === true; timerNode = r[1] || {};
    }).catch(function () {});
  }

  // ---- init ------------------------------------------------------------
  function init() {
    var screen = (qp("screen") === "entrance") ? "entrance" : "main";
    document.body.setAttribute("data-screen", screen);
    // Optional CSS rotation for a portrait-mounted TV driven by a landscape-only
    // device (e.g. a Fire TV Stick): ?rotate=ccw (counter-clockwise) or =cw.
    var rot = qp("rotate");
    if (rot === "cw" || rot === "ccw") document.body.setAttribute("data-rotate", rot);

    startClock();
    if (global.BGF && BGF.initRemoteReload) BGF.initRemoteReload(); // phone → "Refresh all TVs"
    loadEvents(); setInterval(loadEvents, POLL_EVENTS_MS);
    loadTicker(); loadFun(); loadJokeFile();
    setInterval(function () { loadTicker(); loadFun(); }, POLL_FB_MS);

    if (screen === "entrance") {
      renderEntranceQR(); setInterval(renderEntranceQR, POLL_FB_MS);
    } else {
      if (global.BGFShelf) BGFShelf.load("all");   // warm the in-stock product cards (the D&D pool loads on demand Wed/Thu)
      if (global.BGFShelf && BGFShelf.loadSnacks) BGFShelf.loadSnacks();   // and the snack bar prices
      loadLeague(); setInterval(loadLeague, 60000);   // FNM league card in the showcase
      loadRight(); setInterval(loadRight, POLL_RIGHT_MS);
      setInterval(rotateRight, 10000); // live: standings↔pairings/pods · showcase: next event
      // Classroom mode: phone-controlled slides overlay the board when turned on.
      loadPresent(); setInterval(loadPresent, 1500);
      // Video mode: a YouTube background overlays the board when turned on.
      loadVideo(); setInterval(loadVideo, 1500);
      // Live Pokémon tournament: overlay the TOM pairings/standings board.
      loadTourneyOverlay(); setInterval(loadTourneyOverlay, 5000);
      // Live trivia: overlay the trivia board when the host turns it on.
      loadTriviaOverlay(); setInterval(loadTriviaOverlay, 5000);
      // Bingo: overlay the bingo board when the host turns it on.
      loadBingoOverlay(); setInterval(loadBingoOverlay, 4000);
      // Game events (Magic / One Piece / Riftbound): full-screen "tonight's event".
      loadGameOverlay(); setInterval(loadGameOverlay, 5000);
      // Round countdown badge over whichever board is on screen.
      loadTimer(); setInterval(loadTimer, 5000); setInterval(tickTimer, 1000);
    }

    // Unattended signage: reload hourly with a cache-buster so future updates
    // reach the TVs even when the kiosk browser caches aggressively.
    setTimeout(function () {
      try { var u = new URL(location.href); u.searchParams.set("t", String(Date.now())); location.replace(u.toString()); }
      catch (e) { location.reload(); }
    }, 20 * 60 * 1000);  // every ~20 min: frees Chromium memory on low-RAM kiosks (512MB Pi, Fire Stick)
  }

  global.Signage = { init: init };
})(typeof window !== "undefined" ? window : globalThis);
