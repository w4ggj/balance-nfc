/* ============================================================
   Balance Martial Arts & Gaming — game info pages
   Renders the per-game tap page: tonight's event (pulled live from
   Shopify), the pairings app pointer, and quick links. Read-only.
   ============================================================ */
(function (global) {
  "use strict";

  var SHOP = "https://balancegamingfl.com";

  var LINKS = {
    events:      SHOP + "/collections/events",
    buylist:     SHOP + "/pages/buylist",
    deckbuilder: SHOP + "/pages/deck-builder",
    elite:       SHOP + "/products/elite-membership",
    shop:        SHOP + "/",
    discord:     "https://discord.gg/TSaCprrsTB",
    facebook:    "https://www.facebook.com/balance.martialarts.gaming",
    instagram:   "https://www.instagram.com/balancegamingfl",
    tiktok:      "https://www.tiktok.com/@balancegamingfl.com"
  };

  // Each game has its own Shopify events collection. The game name isn't always
  // in the title, so we filter by COLLECTION (reliable), not keyword. Titles are
  // "YYYY/MM/DD <Event Name>"; we match today's date. `app` = the pairings app.
  // ── Confirm each eventsHandle against the store's collection URLs. ──
  var GAMES = {
    pokemon:   { label: "Pokémon TCG",         short: "Pokémon",  singles: SHOP + "/collections/all-pokemon-singles", eventsHandle: "pokemon-events",   app: null, deck: true },
    mtg:       { label: "Magic: The Gathering", short: "Magic",    singles: SHOP + "/collections/all-mtg-singles",     eventsHandle: "mtg-events",       app: { name: "Magic Companion", url: "https://magic.wizards.com/en/companion-app" }, deck: true },
    onepiece:  { label: "One Piece TCG",        short: "One Piece", singles: SHOP + "/collections/one-piece-singles-1", eventsHandle: "one-piece-events", app: { name: "Bandai TCG+", url: "https://www.bandai-tcg-plus.com/" }, deck: false, checkin: true },
    riftbound: { label: "Riftbound",            short: "Riftbound", singles: null,                                      eventsHandle: "riftbound-events", app: null, deck: false },
    cyberpunk: { label: "Cyberpunk TCG",        short: "Cyberpunk", singles: null,                                      eventsHandle: "cyberpunk-events", app: { name: "melee.gg", url: "https://melee.gg" }, deck: false }
  };

  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function linkBtn(label, href, opts) {
    var a = el("a", "gl" + (opts && opts.cls ? " " + opts.cls : ""));
    a.href = href;
    if (opts && opts.blank) { a.target = "_blank"; a.rel = "noopener"; }
    a.appendChild(el("span", "gl-t", label));
    if (opts && opts.sub) a.appendChild(el("span", "gl-s", opts.sub));
    return a;
  }

  // ---- League Pass night check (keep in sync with GAMES in league.js) ---
  // League check-in runs on the game's weekday, store time (Eastern), from noon.
  // We show the check-in button on the tap page then, pointing at the same
  // league.html sign-in the TV QR uses.
  var LEAGUE_DOW = { pokemon: 1, onepiece: 2, riftbound: 4, mtg: [3, 5, 6] };   // Mon / Tue / Thu / Magic: Wed+Fri+Sat
  var LEAGUE_OPEN_HOUR = 12;                       // self check-in opens at noon
  function easternNowParts() {
    try {
      var o = {};
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23", weekday: "short" })
        .formatToParts(new Date()).forEach(function (p) { o[p.type] = p.value; });
      var DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      return { hour: (+o.hour) % 24, dow: DOW[o.weekday] };
    } catch (e) { var d = new Date(); return { hour: d.getHours(), dow: d.getDay() }; }
  }
  function leagueCheckinOpen(game) {
    if (!(game in LEAGUE_DOW)) return false;
    var days = LEAGUE_DOW[game]; if (!Array.isArray(days)) days = [days];
    var e = easternNowParts();
    return days.indexOf(e.dow) >= 0 && e.hour >= LEAGUE_OPEN_HOUR;
  }

  // ---- "tonight" date matching -----------------------------------------
  // Events are products whose TITLE STARTS WITH the event date. We build the
  // likely string forms of today and match a title that begins with one.
  function todayForms() {
    var d = new Date();
    var m = d.getMonth() + 1, day = d.getDate(), y = d.getFullYear(), yy = String(y).slice(-2);
    var p = function (n) { return String(n).length < 2 ? "0" + n : String(n); };
    var months = ["january","february","march","april","may","june","july","august","september","october","november","december"];
    var mon = months[d.getMonth()], mon3 = mon.slice(0, 3);
    return [
      m + "/" + day + "/" + y, m + "/" + day + "/" + yy, p(m) + "/" + p(day) + "/" + y, p(m) + "/" + p(day) + "/" + yy,
      m + "/" + day, p(m) + "/" + p(day),
      y + "-" + p(m) + "-" + p(day), y + "/" + p(m) + "/" + p(day),
      m + "-" + day + "-" + yy, m + "-" + day + "-" + y, p(m) + "-" + p(day),
      mon + " " + day, mon3 + " " + day, day + " " + mon, day + " " + mon3,
      mon + " " + day + ", " + y, mon3 + " " + day + ", " + y
    ].map(function (s) { return s.toLowerCase(); });
  }
  function isTonight(title) {
    var t = (title || "").toLowerCase().trim();
    return todayForms().some(function (f) { return t.indexOf(f) === 0; });
  }
  function stripDate(title) {
    // remove a leading date + separator so the card shows just the event name
    return (title || "").replace(/^\s*[a-z]*\.?\s*[\d]{1,4}[\d./,\- ]*[-–—:]?\s*/i, "").trim() || title;
  }

  // ---- Is there an event tonight for this game? ------------------------
  // Same source and date match as the event-tv card, so callers (the signage
  // TV) only defer to the event card when it will actually have an event to
  // show. Cached per game (~4 min) so the unattended TVs don't hammer Shopify.
  var _tonightCache = {};   // game -> { at: ms, val: bool }
  var TONIGHT_TTL = 4 * 60 * 1000;
  function hasEventTonight(game) {
    var G = GAMES[game];
    if (!G || !G.eventsHandle) return Promise.resolve(false);
    var c = _tonightCache[game];
    if (c && (Date.now() - c.at < TONIGHT_TTL)) return Promise.resolve(c.val);
    var url = SHOP + "/collections/" + G.eventsHandle + "/products.json?limit=250";
    return fetch(url, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        var list = (data && data.products) || [];
        var val = list.some(function (p) { return isTonight(p.title); });
        _tonightCache[game] = { at: Date.now(), val: val };
        return val;
      })
      // On a network/CORS error keep the last known value; else assume no event
      // (so a league night still falls back to the roster rather than going blank).
      .catch(function () { return c ? c.val : false; });
  }

  // ---- tonight's event (Shopify) ---------------------------------------
  function loadTonight(game, host) {
    var G = GAMES[game];
    host.appendChild(loadingCard());
    var url = SHOP + "/collections/" + G.eventsHandle + "/products.json?limit=250";
    fetch(url, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        var list = (data && data.products) || [];
        renderTonight(game, host, list.filter(function (p) { return isTonight(p.title); }));
      })
      .catch(function () { renderTonight(game, host, null); }); // network/CORS/404 → graceful fallback
  }
  function loadingCard() { var c = el("div", "event-card muted"); c.appendChild(el("div", "ec-title", "Checking tonight's event…")); return c; }
  function renderTonight(game, host, events) {
    host.innerHTML = "";
    var G = GAMES[game];
    if (events === null || (events && !events.length)) {
      var msg = (events === null) ? "See the schedule for today's games." : "No " + G.short + " event listed for today.";
      var card = el("div", "event-card");
      card.appendChild(el("div", "ec-title", "Tonight at Balance"));
      card.appendChild(el("p", "ec-sub", msg));
      card.appendChild(linkBtn("See all events", LINKS.events, { cls: "wide", blank: true }));
      host.appendChild(card);
      return;
    }
    var tbl = (global.BGF && BGF.getTable) ? BGF.getTable() : null;
    events.forEach(function (p) {
      var card = el("div", "event-card live");
      card.appendChild(el("span", "ec-tag", "Tonight"));
      card.appendChild(el("h2", "ec-title", stripDate(p.title)));
      var price = (p.variants && p.variants[0] && p.variants[0].price != null) ? p.variants[0].price : null;
      if (price != null && Number(price) > 0) card.appendChild(el("div", "ec-sub", "Entry $" + price));
      // Check-in games (e.g. One Piece): ANY event listed in Shopify for
      // registration gets check-in — free or paid. (Official events can be free
      // registration.) Casual open-play / league nights aren't registration
      // listings, so they don't appear here. "Register / details" drops to a
      // secondary link for anyone not signed up yet.
      if (G.checkin) {
        card.appendChild(linkBtn("✅ Check in for tonight's event", "checkin.html?game=" + game + (tbl ? "&tbl=" + encodeURIComponent(tbl) : ""), { cls: "wide primary" }));
        card.appendChild(linkBtn("Not registered? Sign up / details", SHOP + "/products/" + p.handle, { cls: "wide", blank: true }));
      } else {
        card.appendChild(linkBtn("Register / details", SHOP + "/products/" + p.handle, { cls: "wide primary", blank: true }));
      }
      host.appendChild(card);
    });
  }

  // ---- page ------------------------------------------------------------
  function initGame(game) {
    var G = GAMES[game] || GAMES.pokemon;
    var titleEl = document.querySelector(".event-title"), subEl = document.querySelector(".event-sub");
    if (titleEl) titleEl.textContent = G.label;
    if (subEl) subEl.textContent = "Everything for tonight — right at your table.";
    var body = document.getElementById("gameBody");
    body.innerHTML = "";

    // 1) tonight's event
    var tonight = el("div"); body.appendChild(tonight); loadTonight(game, tonight);

    // 1a) League Pass check-in — on this game's league night (Pokémon Mon /
    // One Piece Tue, from noon), tapping a tag should also offer the league
    // sign-in for points, the same one the TV QR points to. Shows alongside
    // tonight's event, not instead of it.
    if (leagueCheckinOpen(game)) {
      var lcard = el("div", "event-card live");
      lcard.appendChild(el("span", "ec-tag", "League night"));
      lcard.appendChild(el("h2", "ec-title", G.short + " League check-in"));
      lcard.appendChild(el("p", "ec-sub", "Check in to earn a league point — 4 points = 1 entry in this month's drawing."));
      lcard.appendChild(linkBtn("⭐ Check in for league points", "league.html?game=" + game, { cls: "wide primary" }));
      body.appendChild(lcard);
    }

    // 1b) "Share your photos" — shows only when a link is set in the control
    // panel (/photoUpload). Customers who scanned a table tag are already on this
    // page on their phone, so it's a tap, not a QR. Per-game link if one is set,
    // otherwise the shared link.
    var photoWrap = el("div"); body.appendChild(photoWrap);
    if (global.BGF && BGF.fbGet) {
      BGF.fbGet("photoUpload").then(function (p) {
        var url = "";
        if (typeof p === "string") url = p;
        else if (p && typeof p === "object") url = p[game] || p.all || p.url || "";
        url = (url || "").trim();
        if (!url) return;
        photoWrap.appendChild(sec("Share your photos"));
        var note = el("p", "hint"); note.style.margin = "0 2px 10px";
        note.textContent = "Got a great shot tonight? Send it our way — we might feature it.";
        photoWrap.appendChild(note);
        var act = el("div", "event-actions");
        act.appendChild(linkBtn("📸 Share your photos", url, { cls: "primary wide", blank: true }));
        photoWrap.appendChild(act);
      }).catch(function () {});
    }

    // 2) pairings app pointer (Magic / One Piece)
    if (G.app) {
      var note = el("div", "notice");
      note.innerHTML = "Pairings &amp; standings are in the <b style=\"color:var(--text)\">" + G.app.name + "</b> app — make sure you're checked in.";
      note.style.marginTop = "16px";
      body.appendChild(note);
      var act = el("div", "event-actions");
      act.appendChild(linkBtn("Open " + G.app.name + " ↗", G.app.url, { cls: "primary", blank: true }));
      body.appendChild(act);
    }

    // 3) quick links
    body.appendChild(sec("Quick links"));
    var grid = el("div", "glinks");
    if (G.singles) grid.appendChild(linkBtn("Search " + G.short + " Singles", G.singles, { sub: "Find that card", blank: true }));
    if (G.deck) grid.appendChild(linkBtn("Deck Builder", LINKS.deckbuilder, { sub: "Build & price a list", blank: true }));
    grid.appendChild(linkBtn("Sell / Trade — Buylist", LINKS.buylist, { sub: "What we're buying", blank: true }));
    grid.appendChild(linkBtn("Upcoming Events", LINKS.events, { sub: "This week & beyond", blank: true }));
    grid.appendChild(linkBtn("Join our Discord", LINKS.discord, { sub: "Community & announcements", blank: true }));
    grid.appendChild(linkBtn("Elite Membership", LINKS.elite, { sub: "Perks & discounts", blank: true }));
    body.appendChild(grid);

    // 4) socials
    body.appendChild(sec("Follow us"));
    var soc = el("div", "gsocial");
    soc.appendChild(socialLink("Facebook", LINKS.facebook));
    soc.appendChild(socialLink("Instagram", LINKS.instagram));
    soc.appendChild(socialLink("TikTok", LINKS.tiktok));
    body.appendChild(soc);
  }

  function sec(t) { return el("p", "section-label", t); }
  function socialLink(label, href) { var a = el("a", "gsoc"); a.href = href; a.target = "_blank"; a.rel = "noopener"; a.textContent = label; return a; }

  // Build a QR code SVG string (needs assets/qrcode.js loaded on the page).
  function qrSvg(url, cell) {
    if (typeof global.qrcode !== "function") return "";
    try { var q = global.qrcode(0, "M"); q.addData(url); q.make(); return q.createSvgTag({ cellSize: cell || 6, margin: 1, scalable: true }); }
    catch (e) { return ""; }
  }
  var CHECKIN_BASE = "https://nfc.balancegamingfl.com/checkin.html?game=";
  var LEAGUE_CHECKIN_BASE = "https://nfc.balancegamingfl.com/league.html?game=";   // League Pass points sign-in (same as the roster board QR)

  function isLeagueNightToday(game) {
    if (!(game in LEAGUE_DOW)) return false;
    var days = LEAGUE_DOW[game]; if (!Array.isArray(days)) days = [days];
    return days.indexOf(easternNowParts().dow) >= 0;
  }
  // A small always-on check-in QR in the corner of the event card, so on a
  // league night players not in the event can still scan to earn their League
  // Pass point while the event splash is up. Singleton (id), toggled each
  // render; inline styles so a stylesheet cache can't strand it on a TV.
  function ensureLeagueQrCorner(game, show, opts) {
    opts = opts || {};
    var id = "evtvLeagueQr", box = document.getElementById(id);
    if (!show) { if (box) box.style.display = "none"; return; }
    var svg = qrSvg(LEAGUE_CHECKIN_BASE + game, 6);
    if (!svg) { if (box) box.style.display = "none"; return; }
    // Default corner: bottom-right (event card has nothing there). The live
    // board passes opts to sit lower-left, clear of its shelf bar + footer.
    var pos = "right:" + (opts.right || "2.4vw") + ";" + (opts.left ? "left:" + opts.left + ";" : "") +
      "bottom:" + (opts.bottom || "3vh") + ";";
    var size = opts.size || "14vh";
    if (!box) {
      box = el("div"); box.id = id;
      var qr = el("div"); qr.id = id + "Svg"; qr.style.cssText = "width:" + size + ";height:" + size + ";margin:0 auto;";
      box.appendChild(qr);
      var cap = el("div"); cap.style.cssText = "font-size:1.7vh;font-weight:800;margin-top:.6vh;line-height:1.1;";
      cap.textContent = "Scan to check in";
      box.appendChild(cap);
      var sub = el("div"); sub.style.cssText = "font-size:1.25vh;font-weight:600;color:#555;margin-top:.15vh;";
      sub.textContent = "League Pass · 1 point";
      box.appendChild(sub);
      document.body.appendChild(box);
    }
    box.style.cssText = "position:fixed;" + pos + "z-index:40;background:#fff;color:#111;" +
      "border-radius:1.2vh;padding:1.1vh 1.2vh .8vh;text-align:center;box-shadow:0 1vh 3vh rgba(0,0,0,.45);" +
      "font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:20vh;";
    document.getElementById(id + "Svg").innerHTML = svg;
    box.style.display = "block";
  }
  // Public: show the League Pass check-in QR on this page if it's the game's
  // league night. Used by the event card (floating corner).
  function showLeagueQr(game, opts) { ensureLeagueQrCorner(game, isLeagueNightToday(game), opts); }

  // A compact horizontal check-in chip for the live board's FOOTER (QR + label),
  // so it never covers pairings even on a full board. Returns null off a league
  // night. The live board rebuilds its footer each refresh, so this is rebuilt
  // with it. Needs qrcode.js on the page.
  function makeLeagueQrChip(game) {
    if (!isLeagueNightToday(game)) return null;
    var svg = qrSvg(LEAGUE_CHECKIN_BASE + game, 4);
    if (!svg) return null;
    var chip = el("div"); chip.className = "league-chip";
    chip.style.cssText = "display:flex;align-items:center;gap:.9vw;background:#fff;color:#111;border-radius:1vh;padding:.55vh .9vh;";
    var q = el("div"); q.style.cssText = "width:5.4vh;height:5.4vh;flex:0 0 auto;"; q.innerHTML = svg;
    chip.appendChild(q);
    var txt = el("div");
    var t1 = el("div"); t1.style.cssText = "font-size:1.5vh;font-weight:800;line-height:1.15;"; t1.textContent = "Scan to check in";
    var t2 = el("div"); t2.style.cssText = "font-size:1.2vh;font-weight:600;color:#555;line-height:1.15;"; t2.textContent = "League Pass · 1 point";
    txt.appendChild(t1); txt.appendChild(t2); chip.appendChild(txt);
    return chip;
  }

  // ---- TV / wall version (event-tv.html?game=…) ------------------------
  // Big-screen "tonight's event" for the advertising display. Same Shopify
  // pull as the tap page, rendered large. Auto-refreshes so it stays live.
  function loadTonightTv(game, host) {
    var G = GAMES[game];
    var url = SHOP + "/collections/" + G.eventsHandle + "/products.json?limit=250";
    fetch(url, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        var list = (data && data.products) || [];
        renderTonightTv(game, host, list.filter(function (p) { return isTonight(p.title); }));
      })
      .catch(function () { renderTonightTv(game, host, null); });
  }
  function renderTonightTv(game, host, events) {
    var G = GAMES[game];
    host.innerHTML = "";
    // League night: keep a check-in QR in the corner even while the event card
    // is up, so non-event players can still earn their League Pass point.
    ensureLeagueQrCorner(game, isLeagueNightToday(game));
    if (events === null || (events && !events.length)) {
      host.appendChild(el("div", "evtv-kicker", "Tonight at Balance"));
      host.appendChild(el("div", "evtv-title", (events === null) ? "See tonight's schedule" : "No " + G.short + " event tonight"));
      host.appendChild(el("div", "evtv-meta", "Ask the counter or check our events page for what's on."));
      return;
    }
    events.forEach(function (p) {
      var card = el("div", "evtv-card");
      card.appendChild(el("div", "evtv-kicker", "Tonight · " + G.short));
      card.appendChild(el("div", "evtv-title", stripDate(p.title)));
      var price = (p.variants && p.variants[0] && p.variants[0].price != null) ? p.variants[0].price : null;
      if (price != null && Number(price) > 0) { card.appendChild(el("div", "evtv-meta", "Entry $" + price +" · register at the counter")); }
      else card.appendChild(el("div", "evtv-meta", "Register at the counter"));
      host.appendChild(card);
    });
    // Check-in games (One Piece): show a "Scan to check in" QR for ANY event
    // listed in Shopify for registration (free or paid). Open-play / league
    // nights aren't registration listings, so they don't reach here.
    if (G.checkin) {
      var svg = qrSvg(CHECKIN_BASE + game, 6);
      if (svg) {
        var box = el("div", "evtv-checkin");
        var qr = el("div", "evtv-qr"); qr.innerHTML = svg; box.appendChild(qr);
        box.appendChild(el("div", "evtv-qr-cap", "Scan to check in"));
        host.appendChild(box);
      }
    }
  }
  function initGameTv(game) {
    game = (GAMES[game] ? game : "pokemon");
    var G = GAMES[game];
    document.body.setAttribute("data-game", game);
    var nameEl = document.getElementById("evtvGame");
    if (nameEl) nameEl.textContent = G.label;
    var host = document.getElementById("evtvBody");
    loadTonightTv(game, host);
    setInterval(function () { loadTonightTv(game, host); }, 60000); // stay live
  }

  global.BGFG = { GAMES: GAMES, LINKS: LINKS, initGame: initGame, initGameTv: initGameTv, isTonight: isTonight, stripDate: stripDate, hasEventTonight: hasEventTonight, showLeagueQr: showLeagueQr, makeLeagueQrChip: makeLeagueQrChip };
  if (typeof module !== "undefined" && module.exports) module.exports = global.BGFG;
})(typeof window !== "undefined" ? window : globalThis);
