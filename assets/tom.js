/* ============================================================
   TOM live displays — shared logic for pairings / standings / tap view
   Reads the Firebase snapshot at tournaments/{tournamentId}. The snapshot
   shape is the contract (tombridge/sample-snapshot.json) — read from it,
   never assume a different shape. Nothing here writes to Firebase or TOM.
   ============================================================ */
(function (global) {
  "use strict";

  // Physical NFC tag number → TOM table number. Empty = identity (tag N = table N),
  // which is how this store's tags (?tbl=1..16) line up with TOM. Add entries here
  // only if the floor layout ever stops matching TOM's numbering.
  var TAG_TO_TABLE = {};

  var POLL_MS = 2500;              // board refresh cadence
  var LIVE_WINDOW_MS = 12 * 3600 * 1000; // "a tournament is live" if updated within this

  function qp(name) { return new URLSearchParams(location.search).get(name); }
  function h(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function divClass(id) { return (id === "MA" || id === "SR" || id === "JR" || id === "JR_SR") ? id : ""; }
  function accentVar(id) { var c = divClass(id); return c ? ("var(--" + c + ")") : "var(--gold)"; }

  // ---- Snapshot loading ------------------------------------------------
  // ?demo → load the bundled sample offline. ?t=ID → pin a tournament.
  // Otherwise pick the most recently updated tournament under /tournaments.
  var resolvedPath = null;

  // Fetch ONLY the latest tournament, not the whole /tournaments pile — a weak
  // kiosk (Fire Stick) can time out reading every past event at once. Get a tiny
  // shallow list of keys, pick the newest TOM id (sanctioning numbers increase
  // over time), then read just that one snapshot. Falls back to the old full
  // scan if the shallow read or id-pick doesn't pan out.
  function fullScanLatest() {
    return BGF.fbGet("tournaments").then(function (all) {
      if (!all) return null;
      var bestKey = null, best = null;
      Object.keys(all).forEach(function (k) {
        var t = all[k];
        if (t && t.meta && (!best || (t.meta.updatedMs || 0) > (best.meta.updatedMs || 0))) { best = t; bestKey = k; }
      });
      if (bestKey) resolvedPath = "tournaments/" + bestKey;
      return best;
    });
  }
  function loadLatestTom() {
    if (!BGF.fbShallow) return fullScanLatest();
    return BGF.fbShallow("tournaments").then(function (keys) {
      var ks = keys ? Object.keys(keys) : [];
      var tom = ks.filter(function (k) { return /^\d{2}-\d{2}-\d+$/.test(k); }).sort();
      if (!tom.length) return fullScanLatest();
      var latest = tom[tom.length - 1];
      resolvedPath = "tournaments/" + latest;
      return BGF.fbGet(resolvedPath);
    }).catch(function () { return fullScanLatest(); });
  }

  // Other games (One Piece / Riftbound / Magic) arrive from the Balance Live
  // Standings browser extension as tournaments/x-<game>-<id>, with a tiny pointer
  // at tournaments/_live naming the newest one. Show whichever of the newest TOM
  // event and that pointer was updated most recently.
  //
  // ?game=<code> scopes the board to ONE game so a toggle for one game never
  // shows another game's live board: "pokemon" (TOM) ignores the _live pointer
  // entirely, and "mtg"/"onepiece"/"riftbound" use ONLY an _live pointer whose
  // key carries that game's x-<prefix>- (ignoring TOM and other extension games).
  // With no ?game, behavior is unchanged: newest across every source.
  var GAME_PREFIX = { mtg: "x-mtg-", onepiece: "x-one-", riftbound: "x-rft-" };  // ?game → extension key prefix
  function loadLatest() {
    var game = qp("game"), pfx = GAME_PREFIX[game];
    // Pokémon is TOM-only: skip the _live pointer so an extension game can't leak in.
    if (game === "pokemon") return loadLatestTom();
    var liveP = BGF.fbGet("tournaments/_live").catch(function () { return null; });
    // An extension game (mtg/onepiece/riftbound) is _live-only: never fall back to
    // a TOM (Pokémon) event, and only accept the pointer when it matches this game.
    if (pfx) {
      return liveP.then(function (live) {
        if (live && typeof live.key === "string" && live.key.indexOf(pfx) === 0) {
          resolvedPath = "tournaments/" + live.key;
          return BGF.fbGet(resolvedPath);
        }
        resolvedPath = null;
        return null;
      });
    }
    return Promise.all([loadLatestTom(), liveP]).then(function (res) {
      var tomSnap = res[0], live = res[1], tomPath = resolvedPath;
      var tomMs = (tomSnap && tomSnap.meta && tomSnap.meta.updatedMs) || 0;
      if (live && live.key && /^x-[a-z]+-[A-Za-z0-9_-]+$/.test(live.key) && (live.updatedMs || 0) > tomMs) {
        resolvedPath = "tournaments/" + live.key;
        return BGF.fbGet(resolvedPath);
      }
      resolvedPath = tomPath;
      return tomSnap;
    });
  }

  // A board re-checks which event is newest once a minute (it used to lock onto
  // the first event it found until the hourly reload), so a second event that
  // starts later in the day takes over the TV on its own.
  var resolvedAt = 0, RESOLVE_MS = 60 * 1000;
  function isPin(v) { return !!v && (/^\d{2}-\d{2}-\d+$/.test(v) || /^x-[a-z]+-[A-Za-z0-9_-]+$/.test(v)); }

  function fetchSnapshot() {
    if (qp("demo") != null) {
      return fetch("tombridge/sample-snapshot.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    }
    // Only treat "t" as a tournament PIN when it looks like a real TOM id
    // (MM-DD-number) or an extension id (x-<game>-<id>). A bare number is a
    // cache-buster, not a tournament — reading tournaments/<timestamp> returned
    // nothing and idled the board.
    var pin = qp("t");
    if (isPin(pin)) { resolvedPath = "tournaments/" + pin; return BGF.fbGet(resolvedPath); }
    if (resolvedPath && Date.now() - resolvedAt < RESOLVE_MS) return BGF.fbGet(resolvedPath);
    resolvedAt = Date.now();
    return loadLatest();
  }

  function poll(renderFn) {
    var run = function () { fetchSnapshot().then(renderFn); };
    run();
    setInterval(run, POLL_MS);
  }

  // ---- Header / footer -------------------------------------------------
  function fillHeader(hdr, snap, roundText) {
    hdr.innerHTML = "";
    var logo = h("img", "logo"); logo.src = "assets/logo.png"; logo.alt = "Balance Gaming FL";
    hdr.appendChild(logo);
    var ev = h("div", "ev");
    ev.appendChild(h("div", "name", (snap && snap.meta && snap.meta.name) || "Tournament"));
    var mode = [snap && snap.meta && snap.meta.mode, snap && snap.meta && snap.meta.pairingType].filter(Boolean).join(" · ");
    if (mode) ev.appendChild(h("div", "mode", mode));
    hdr.appendChild(ev);
    var rd = h("div", "round");
    var round = snap && snap.meta ? snap.meta.round : "—";
    rd.appendChild(h("div", "r", String(round != null ? round : "—")));
    rd.appendChild(h("div", "rl", roundText || "Round"));
    hdr.appendChild(rd);
  }

  function fillFooter(foot, snap) {
    foot.innerHTML = "";
    var fresh = h("div", "fresh");
    fresh.appendChild(document.createTextNode("Posted "));
    var b = h("b", null, (snap && snap.meta && snap.meta.generatedAt) || "—");
    fresh.appendChild(b);
    foot.appendChild(fresh);
    // League Pass check-in chip (middle of the footer) on a league night — in
    // the footer flow so it never covers pairings, even on a full board.
    if (global.BGFG && BGFG.makeLeagueQrChip && global.__bgfBoardGame) {
      try { var chip = BGFG.makeLeagueQrChip(global.__bgfBoardGame); if (chip) foot.appendChild(chip); } catch (e) {}
    }
    var live = h("div", "live");
    live.appendChild(h("span", "pulse"));
    live.appendChild(h("span", null, (snap && snap.meta && snap.meta.sourceLabel) || "Auto-updating from TOM"));
    foot.appendChild(live);
  }

  function emptyState(title, body) {
    var e = h("div", "tom-empty");
    e.appendChild(h("h2", null, title));
    e.appendChild(h("p", null, body));
    return e;
  }

  // ---- Records ---------------------------------------------------------
  function recText(rec) { return (rec && (rec.text || ((rec.w != null) ? (rec.w + "/" + rec.l + "/" + rec.t + " (" + rec.points + ")") : ""))) || ""; }

  // ---- Pairings board --------------------------------------------------
  function renderPairings(snap, boardEl) {
    var board = boardEl || document.getElementById("board");
    // In split mode the caller owns the shared header/footer — don't touch them.
    if (!boardEl) { fillHeader(document.getElementById("hdr"), snap, "Round"); fillFooter(document.getElementById("foot"), snap); }
    board.innerHTML = "";
    var groups = snap && snap.pairings && snap.pairings.groups;
    if (!groups || !Object.keys(groups).length) { board.appendChild(emptyState("Waiting for pairings…", "Pairings will appear here when TOM posts the round.")); return; }

    var sections = h("div", "sections");
    Object.keys(groups).forEach(function (gid) {
      var g = groups[gid];
      var acc = accentVar(gid);
      var sec = h("div", "section"); sec.style.setProperty("--acc", acc);
      var st = h("div", "stitle");
      st.appendChild(h("div", "t", g.label || gid));
      var tcount = (g.tables || []).length;
      st.appendChild(h("div", "meta", tcount + (tcount === 1 ? " table" : " tables")));
      sec.appendChild(st);

      var tables = (g.tables || []).slice().sort(function (a, b) { return a.table - b.table; });
      var two = tables.length > 8;
      var cols = h("div", "pcols" + (two ? " two" : ""));
      if (two) {
        var half = Math.ceil(tables.length / 2);
        cols.appendChild(pairColumn(tables.slice(0, half)));
        cols.appendChild(pairColumn(tables.slice(half)));
      } else {
        cols.appendChild(pairColumn(tables));
      }
      sec.appendChild(cols);

      if (g.byes && g.byes.length) {
        var by = h("div", "byes");
        by.appendChild(h("div", "bt", "Byes"));
        g.byes.forEach(function (p, i) {
          var span = h("span", "bn", p.name + (p.division ? (" (" + p.division + ")") : ""));
          by.appendChild(span);
          if (i < g.byes.length - 1) by.appendChild(document.createTextNode(",  "));
        });
        sec.appendChild(by);
      }
      sections.appendChild(sec);
    });
    board.appendChild(sections);
  }

  function pairColumn(tables) {
    var col = h("div", "pcol");
    tables.forEach(function (t) {
      var row = h("div", "prow");
      var badge = h("div", "tbadge", String(t.table)); row.appendChild(badge);
      var m = h("div", "pmatch");
      var p1 = t.players[0], p2 = t.players[1];
      // A decided match (one side flagged .win by the reader) highlights the
      // winner and dims the loser, even before records fill in at round close.
      var decided = !!((p1 && p1.win) || (p2 && p2.win));
      m.appendChild(playerCell(p1, false, decided));
      m.appendChild(h("div", "vsep", "vs"));
      m.appendChild(playerCell(p2, true, decided));
      row.appendChild(m);
      var dot = h("div", "sdot " + (t.status || "paired")); row.appendChild(dot);
      col.appendChild(row);
    });
    return col;
  }

  function playerCell(p, right, decided) {
    var won = !!(p && p.win);
    var lost = !!(decided && p && !p.win);
    var c = h("div", "pl" + (right ? " right" : "") + (won ? " winner" : "") + (lost ? " loser" : ""));
    if (!p) { c.appendChild(h("div", "pn", "—")); return c; }
    var nm = h("div", "pn");
    var pill = won ? h("span", "winpill", "W") : null;
    if (pill && right) nm.appendChild(pill);          // pill toward the center "vs"
    nm.appendChild(document.createTextNode(p.name));
    if (pill && !right) nm.appendChild(pill);
    c.appendChild(nm);
    var sub = h("div", "pr");
    if (p.division) { var d = h("span", "pdiv", p.division + " "); sub.appendChild(d); }
    sub.appendChild(document.createTextNode(recText(p.record)));
    c.appendChild(sub);
    return c;
  }

  // ---- Standings board -------------------------------------------------
  function renderStandings(snap, boardEl) {
    var board = boardEl || document.getElementById("board");
    if (!boardEl) { fillHeader(document.getElementById("hdr"), snap, "After rd"); fillFooter(document.getElementById("foot"), snap); }
    board.innerHTML = "";
    var st = snap && snap.standings;
    if (!st || !Object.keys(st).length) { board.appendChild(emptyState("Waiting for standings…", "Standings appear here after each round is posted.")); return; }

    // Order divisions largest-first so a big one (Masters) leads.
    var ids = Object.keys(st).sort(function (a, b) { return (st[b].rows || []).length - (st[a].rows || []).length; });
    var sections = h("div", "sections");
    ids.forEach(function (id) {
      var d = st[id];
      var sec = h("div", "section"); sec.style.setProperty("--acc", accentVar(id));
      var title = h("div", "stitle");
      title.appendChild(h("div", "t", d.label || id));
      var cutTxt = (d.cutSize && d.cutSize > 0) ? ("top " + d.cutSize) : "no top cut";
      title.appendChild(h("div", "meta", (d.rows || []).length + " players · " + cutTxt));
      sec.appendChild(title);

      var scroller = h("div", "scroller");
      var inner = h("div", "inner");
      var head = h("div", "srow head");
      ["#", "Player", "Record", "Pts", "OMW", "OOMW"].forEach(function (t, i) {
        head.appendChild(h("span", ["rk", "nm", "rec", "pt", "om", "oom"][i], t));
      });
      inner.appendChild(head);

      (d.rows || []).forEach(function (r) {
        var row = h("div", "srow" + (r.dropRound != null ? " dropped" : ""));
        // Once players lock into the top cut, TOM's report drops their standalone
        // Points/OMW/OOMW columns (tiebreakers no longer matter). Fall back to the
        // points inside the record so the Pts column is never blank/"undefined".
        var pts = (r.points != null) ? r.points : (r.record && r.record.points);
        row.appendChild(h("span", "rk", (r.rank != null ? String(r.rank) : "")));
        row.appendChild(h("span", "nm", (r.name || "") + (r.dropRound != null ? " (drop)" : "")));
        row.appendChild(h("span", "rec", recText(r.record)));
        row.appendChild(h("span", "pt", (pts != null ? String(pts) : "—")));
        row.appendChild(h("span", "om", fmtPct(r.omw)));
        row.appendChild(h("span", "oom", fmtPct(r.oomw)));
        inner.appendChild(row);
        // cut line only when a cut applies
        if (d.cutSize > 0 && r.cut === true) {
          var next = (d.rows || [])[r.rank]; // rank is 1-based; next row
          if (!next || next.cut !== true) inner.appendChild(h("div", "cutline"));
        }
      });
      scroller.appendChild(inner);
      sec.appendChild(scroller);
      sections.appendChild(sec);
      autoScroll(scroller, inner);
    });
    board.appendChild(sections);
  }

  function fmtPct(v) { return (v == null) ? "—" : (Number(v).toFixed(1) + "%"); }

  // Gentle vertical auto-scroll when a column overflows its max height.
  function autoScroll(scroller, inner) {
    requestAnimationFrame(function () {
      var overflow = inner.scrollHeight - scroller.clientHeight;
      if (overflow <= 8) { inner.style.transform = "none"; return; }
      var dur = Math.max(12, overflow / 22); // ~22px/sec
      inner.style.animation = "none";
      var name = "tomscroll_" + Math.floor(overflow);
      ensureKeyframes(name, overflow);
      inner.style.animation = name + " " + (dur * 2) + "s ease-in-out infinite";
    });
  }
  var kf = {};
  function ensureKeyframes(name, overflow) {
    if (kf[name]) return; kf[name] = true;
    var css = "@keyframes " + name + "{0%,12%{transform:translateY(0)}50%,62%{transform:translateY(-" + overflow + "px)}100%{transform:translateY(0)}}";
    var s = document.createElement("style"); s.textContent = css; document.head.appendChild(s);
  }

  // ---- NFC tap view (phone) -------------------------------------------
  function renderTable(snap) {
    var root = document.getElementById("tapRoot");
    var rawTbl = qp("table") || qp("tbl") || BGF.getTable && BGF.getTable();
    var tomTable = mapTable(rawTbl);
    document.getElementById("hdrEv").textContent = snap && snap.meta ? (snap.meta.name + (snap.meta.round != null ? " · Round " + snap.meta.round : "")) : "Tournament";

    root.innerHTML = "";
    if (!snap) { root.appendChild(emptyState("No tournament running", "When a tournament is live, scan your table to see your match.")); setFoot(snap); return; }
    var byTable = snap.pairings && snap.pairings.byTable;
    var match = (byTable && tomTable != null) ? byTable[String(tomTable)] : null;

    // table number badge
    var num = h("div", "tap-num");
    num.appendChild(h("div", "lbl", "Table"));
    num.appendChild(h("div", "n", tomTable != null ? String(tomTable) : "—"));
    root.appendChild(num);

    if (!match) {
      root.appendChild(msgPanel("No match at this table", "There's no pairing on table " + (tomTable != null ? tomTable : "?") + " this round. If you have a bye, relax — you'll be paired next round."));
      root.appendChild(boardLinks());
      setFoot(snap);
      return;
    }

    // set page accent to the group's color
    document.body.style.setProperty("--acc", accentVar(match.group));

    var card = h("div", "tap-card");
    var vs = h("div", "tap-vs");
    vs.appendChild(tapPlayer(match.players[0]));
    vs.appendChild(h("div", "mid", "vs"));
    vs.appendChild(tapPlayer(match.players[1]));
    card.appendChild(vs);
    var status = h("div", "tap-status");
    status.appendChild(h("span", "sdot " + (match.status || "paired")));
    status.appendChild(document.createTextNode(statusLabel(match.status)));
    card.appendChild(status);
    root.appendChild(card);

    // standings peek scoped to the division(s) at this table
    var divs = uniqueDivs(match.players);
    // Extension events (One Piece / Riftbound / Magic) have one standings list and no
    // per-player division — peek at that list.
    if (!divs.length && snap.standings) divs = Object.keys(snap.standings).slice(0, 1);
    divs.forEach(function (dvid) {
      var d = snap.standings && snap.standings[dvid];
      if (!d) return;
      root.appendChild(h("div", "peek-title", (d.label || dvid) + " standings"));
      root.appendChild(peekTable(d, match.players));
    });

    root.appendChild(boardLinks());
    setFoot(snap);
  }

  function tapPlayer(p) {
    var c = h("div");
    if (!p) { c.appendChild(h("div", "pn", "—")); return c; }
    c.appendChild(h("div", "pn", p.name));
    if (p.division) c.appendChild(h("div", "pdiv", p.division));
    c.appendChild(h("div", "pr", recText(p.record)));
    return c;
  }
  function statusLabel(s) { return ({ paired: "Match in progress", done: "Result posted", waiting: "Waiting", bye: "Bye" })[s] || "Paired"; }
  function uniqueDivs(players) {
    var seen = {}, out = [];
    (players || []).forEach(function (p) { if (p && p.division && !seen[p.division]) { seen[p.division] = 1; out.push(p.division); } });
    return out;
  }
  function peekTable(d, tablePlayers) {
    var names = {}; (tablePlayers || []).forEach(function (p) { if (p) names[p.name] = 1; });
    var wrap = h("div", "tap-card"); wrap.style.padding = "6px 10px";
    (d.rows || []).slice(0, 8).forEach(function (r) {
      var row = h("div", "srow" + (names[r.name] ? " me" : ""));
      row.style.gridTemplateColumns = "34px 1fr 74px 40px";
      row.appendChild(h("span", "rk", String(r.rank)));
      row.appendChild(h("span", "nm", r.name));
      row.appendChild(h("span", "rec", recText(r.record)));
      row.appendChild(h("span", "pt", String(r.points)));
      wrap.appendChild(row);
    });
    return wrap;
  }
  function msgPanel(title, body) {
    var c = h("div", "tap-card"); c.style.textAlign = "center";
    c.appendChild(h("div", "pn", title));
    c.appendChild(h("div", "pr", body)); c.querySelector(".pr").style.marginTop = "6px";
    return c;
  }
  function boardLinks() {
    var a = h("div", "tap-actions");
    var l1 = h("a", "tap-btn", "Full standings →"); l1.href = "standings.html" + (qp("t") ? ("?t=" + qp("t")) : "");
    var l2 = h("a", "tap-btn", "All pairings →"); l2.href = "pairings.html" + (qp("t") ? ("?t=" + qp("t")) : "");
    a.appendChild(l1); a.appendChild(l2);
    return a;
  }
  function setFoot(snap) {
    var f = document.getElementById("tapFoot");
    f.textContent = snap && snap.meta ? ("Posted " + snap.meta.generatedAt + " · updates on scan") : "";
  }
  function mapTable(raw) {
    if (raw == null) return null;
    var key = String(raw).trim();
    if (TAG_TO_TABLE[key] != null) return TAG_TO_TABLE[key];
    var n = parseInt(key, 10);
    return isNaN(n) ? null : n;
  }

  // ---- Rotating board (DakBoard / signage) -----------------------------
  // Alternates pairings ↔ standings on a timer, and shows a branded idle slate
  // when no tournament is fresh — safe to leave running 24/7 on an ad display.
  function renderIdle() {
    var hdr = document.getElementById("hdr"), board = document.getElementById("board"), foot = document.getElementById("foot");
    if (hdr) hdr.innerHTML = ""; if (foot) foot.innerHTML = "";
    board.innerHTML = "";
    var wrap = h("div", "idle");
    var img = h("img", "idle-logo"); img.src = "assets/logo.png"; img.alt = "Balance Gaming FL";
    wrap.appendChild(img);
    wrap.appendChild(h("div", "idle-title", "Tournament Boards"));
    wrap.appendChild(h("div", "idle-sub", "Live pairings & standings show here during events."));
    board.appendChild(wrap);
  }

  function initBoard() {
    var secs = parseInt(qp("rotate"), 10); if (!secs || secs < 5) secs = 20;
    var demo = qp("demo") != null;
    var views = [renderPairings, renderStandings];
    var idx = 0;

    function fresh(snap) {
      if (demo) return true;                       // demo always shows the sample
      if (!snap || !snap.meta) return false;
      return (Date.now() - (snap.meta.updatedMs || 0)) < LIVE_WINDOW_MS;
    }
    function draw() {
      fetchSnapshot().then(function (snap) { if (fresh(snap)) views[idx](snap); else renderIdle(); });
    }
    draw();
    setInterval(draw, POLL_MS);
    setInterval(function () { idx = (idx + 1) % views.length; draw(); }, secs * 1000);
  }

  // ---- Split board -----------------------------------------------------
  // Pairings (left) and standings (right) on screen at once — no flipping.
  // Shared by board.html (initBoardSplit) and overlay.html (initOverlay).
  function isFresh(snap) {
    if (qp("demo") != null) return true;
    if (!snap || !snap.meta) return false;
    // Show whenever there's real tournament content. We deliberately do NOT gate
    // on the device clock — a wrong kiosk clock was false-idling LIVE events
    // (the board judged fresh data as "too old"). loadLatest already returns only
    // the newest event, so content-present == show it.
    var hasPairings = snap.pairings && snap.pairings.groups && Object.keys(snap.pairings.groups).length > 0;
    var hasStandings = snap.standings && Object.keys(snap.standings).length > 0;
    return !!(hasPairings || hasStandings);
  }
  // Auto-scroll each split column when its content is taller than the column.
  // A generation counter supersedes old loops on the next rebuild (no leaks).
  var scrollGen = 0, lastSplitMs = -1;
  function stopAutoScroll() { scrollGen++; }
  function startAutoScroll(root) {
    scrollGen++; var myGen = scrollGen;
    Array.prototype.forEach.call(root.querySelectorAll(".split-board"), function (vp) {
      var content = vp.firstElementChild;
      if (!content) return;
      content.style.transform = "translateY(0)";
      var overflow = content.scrollHeight - vp.clientHeight;
      if (overflow <= 4) { vp.classList.remove("is-scrolling"); return; }   // fits — no scroll, no fade
      vp.classList.add("is-scrolling");           // bottom fade (CSS) so the last row doesn't hard-cut at the ad bar
      overflow += 30;                             // overshoot so the final row clears the bottom fade
      var pos = 0, dir = 1, pause = 110;          // ~1.8s pause at each end
      function step() {
        if (myGen !== scrollGen) return;          // superseded by a rebuild
        if (pause > 0) { pause--; }
        else {
          pos += dir * 0.5;                        // ~30 px/s
          if (pos >= overflow) { pos = overflow; dir = -1; pause = 140; }
          else if (pos <= 0) { pos = 0; dir = 1; pause = 140; }
        }
        content.style.transform = "translateY(" + (-pos) + "px)";
        requestAnimationFrame(step);
      }
      step();
    });
  }

  function renderSplit(snap) {
    var host = document.getElementById("board");
    var ms = (snap && snap.meta && snap.meta.updatedMs) || 0;
    var haveShell = !!host.querySelector(".split-col.left .split-board");
    if (haveShell && ms === lastSplitMs) return;  // unchanged — keep auto-scroll running
    lastSplitMs = ms;
    document.body.classList.add("tomsplit");
    fillHeader(document.getElementById("hdr"), snap, "Round");
    fillFooter(document.getElementById("foot"), snap);
    var lb = host.querySelector(".split-col.left .split-board");
    var rb = host.querySelector(".split-col.right .split-board");
    if (!lb || !rb) {                       // build the two-column shell once
      host.classList.add("split"); host.innerHTML = "";
      var L = h("div", "split-col left"); L.appendChild(h("div", "split-h", "Pairings")); lb = h("div", "split-board"); L.appendChild(lb);
      var R = h("div", "split-col right"); R.appendChild(h("div", "split-h", "Standings")); rb = h("div", "split-board"); R.appendChild(rb);
      host.appendChild(L); host.appendChild(R);
    }
    renderPairings(snap, lb);
    renderStandings(snap, rb);
    requestAnimationFrame(function () { startAutoScroll(host); });
  }

  function leaveSplit() {
    document.body.classList.remove("tomsplit");
    document.getElementById("board").classList.remove("split");
    stopAutoScroll(); lastSplitMs = -1;
  }

  function initBoardSplit() {
    function draw() {
      fetchSnapshot().then(function (snap) {
        if (!isFresh(snap)) { leaveSplit(); renderIdle(); return; }
        renderSplit(snap);
      });
    }
    draw();
    setInterval(draw, POLL_MS);
  }

  // ---- Overlay for DakBoard (transparent when off) ---------------------
  // Embedded as a full-screen Web Frame ON TOP of the store's DakBoard design.
  // Shows the split board only when the staff toggle (/display/board) is on AND
  // a tournament is live; otherwise the page is fully transparent so the
  // DakBoard design shows through. Instant switch, no DakBoard API.
  function initOverlay() {
    var demo = qp("demo") != null;
    function clear() {
      document.body.classList.remove("showing");
      leaveSplit();
      var hd = document.getElementById("hdr"), bd = document.getElementById("board"), ft = document.getElementById("foot");
      if (hd) hd.innerHTML = ""; if (ft) ft.innerHTML = ""; if (bd) bd.innerHTML = "";
    }
    function draw() {
      var wanted = demo ? Promise.resolve(true) : BGF.fbGet("display/board");
      wanted.then(function (on) {
        if (on !== true) { clear(); return; }
        fetchSnapshot().then(function (snap) {
          if (!isFresh(snap)) { clear(); return; }   // armed, but nothing live yet → stay see-through
          document.body.classList.add("showing");
          renderSplit(snap);
        });
      });
    }
    draw();
    setInterval(draw, POLL_MS);
  }

  // ---- public inits ----------------------------------------------------
  function initPairings() { poll(renderPairings); }
  function initStandings() { poll(renderStandings); }
  function initTable() { poll(renderTable); }

  global.TOM = {
    TAG_TO_TABLE: TAG_TO_TABLE, LIVE_WINDOW_MS: LIVE_WINDOW_MS,
    initPairings: initPairings, initStandings: initStandings, initTable: initTable,
    initBoard: initBoard, initBoardSplit: initBoardSplit, initOverlay: initOverlay, loadLatest: loadLatest,
    // Which tournament the board is showing (e.g. "tournaments/x-one-123") — the
    // shelf bar uses it to pick that game's in-stock products.
    currentPath: function () { return resolvedPath; }
  };
  if (typeof module !== "undefined" && module.exports) module.exports = global.TOM;

})(typeof window !== "undefined" ? window : globalThis);
