/* ============================================================
   Balance Gaming FL — Bingo (75-ball) caller + winner tracking
   Players use PAPER cards. This system is the caller + scoreboard:
     • players sign up by name (NFC tag / QR → bingo.html, or the host adds them)
     • the host draws balls (random, no repeats) from bingo-admin.html
     • the main TV (bingo-board.html) shows: players + win tallies on the left
       1/3, the current ball big on the right 2/3, and every ball called this
       round across the bottom.
   State lives in Firebase under /bingo (REST via window.BGF — no Auth needed):
     bingo/round            current round number
     bingo/current          { letter, n, ts } — the last ball drawn this round
     bingo/called/<n>       draw order (1..) for balls called THIS round
     bingo/players/<pid>    { name, wins, ts } — wins is the cumulative tally
     bingo/winners/<pid>    true — winners of the CURRENT round (cleared each round)
     bingo/show             true → the signage main TV overlays the board
   ============================================================ */
(function (global) {
  "use strict";
  var BGF = global.BGF;

  // ---- engine (pure) ---------------------------------------------------
  var COLS = ["B", "I", "N", "G", "O"];
  var COLOR = { B: "#1e6fd0", I: "#e03131", N: "#f1a800", G: "#2f9e44", O: "#e8590c" };
  function letterOf(n) { return n <= 15 ? "B" : n <= 30 ? "I" : n <= 45 ? "N" : n <= 60 ? "G" : "O"; }
  function colRange(c) { var i = COLS.indexOf(c); return { lo: i * 15 + 1, hi: i * 15 + 15 }; }
  function remaining(called) { var o = []; for (var n = 1; n <= 75; n++) { if (!called || called[n] == null) o.push(n); } return o; }
  function pickNext(called) { var r = remaining(called); if (!r.length) return null; var n = r[Math.floor(Math.random() * r.length)]; return { n: n, letter: letterOf(n) }; }

  // ---- shared helpers --------------------------------------------------
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function norm(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function slug(s) { return norm(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "x"; }
  function calledCount(b) { return (b && b.called) ? Object.keys(b.called).length : 0; }
  function playersByWins(b) {
    var p = (b && b.players) || {};
    return Object.keys(p).map(function (id) { return { id: id, name: p[id].name || "Player", wins: p[id].wins || 0, ts: p[id].ts || 0 }; })
      .sort(function (a, b2) { return (b2.wins - a.wins) || (a.ts - b2.ts); });
  }

  // ---- player sign-up (bingo.html) -------------------------------------
  function initPlayer() {
    var tbl = (BGF && BGF.getTable && BGF.getTable()) || null;
    var root = document.getElementById("bgBody");
    var sub = document.querySelector(".bg-sub");
    if (sub) sub.textContent = "Add your name to tonight's bingo" + (tbl ? " · Table " + tbl : "");
    root.innerHTML = "";
    var card = el("div", "event-card");
    card.appendChild(el("h2", "ec-title", "Join Bingo"));
    card.appendChild(el("p", "ec-sub", "Enter your name so the board can track your wins. You'll still play on your paper card."));
    var form = el("form", "bg-form");
    var input = el("input", "bg-input"); input.type = "text"; input.autocomplete = "name"; input.placeholder = "Your name"; input.setAttribute("aria-label", "Your name");
    var btn = el("button", "gl primary wide"); btn.type = "submit"; btn.appendChild(el("span", "gl-t", "I'm in"));
    form.appendChild(input); form.appendChild(btn); card.appendChild(form);
    var out = el("div", "bg-out"); out.setAttribute("aria-live", "polite"); card.appendChild(out);
    root.appendChild(card);
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 150);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = norm(input.value); if (!name) { input.focus(); return; }
      btn.disabled = true;
      var pid = slug(name);
      // Don't clobber an existing player's win tally — merge in name only.
      BGF.fbGet("bingo/players/" + pid).then(function (ex) {
        var rec = ex && typeof ex === "object" ? { name: name, wins: ex.wins || 0, ts: ex.ts || Date.now() } : { name: name, wins: 0, ts: Date.now() };
        return BGF.fbSet("bingo/players/" + pid, rec);
      }).then(function () {
        out.innerHTML = "";
        var ok = el("div", "bg-ok");
        ok.appendChild(el("div", "bg-ok-ico", "✓"));
        ok.appendChild(el("div", "bg-ok-main", "You're in, " + name + "!"));
        ok.appendChild(el("div", "bg-ok-note", "Watch the big screen — good luck!"));
        out.appendChild(ok);
      }).catch(function () { out.innerHTML = ""; out.appendChild(el("p", "bg-err", "Couldn't add you — try again or see the host.")); btn.disabled = false; });
    });
  }

  // ---- shared audio: spoken ball call-outs -----------------------------
  // The store TVs run Fully Kiosk with media autoplay on (same as the signage
  // video player), and WebView/TVs usually have no speech-synthesis voice —
  // so instead of Web Speech we play pre-rendered clips through an <audio>
  // element, exactly like a <video>. That needs NO tap and no device voice.
  // Clips live at assets/bingo-audio/<n>.mp3 (1..75) + on.mp3 ("Sound on").
  function createCaller() {
    var a = null, ready = false;
    function audio() {
      if (!a) {
        a = document.createElement("audio");
        // Mirror the signage video element: Fully Kiosk honors autoplay for
        // media elements set up this way, and WebViews need play() retried on
        // canplay/loadedmetadata because a bare play() right after a src swap
        // fires before the clip has loaded and is silently dropped.
        a.autoplay = true; a.preload = "auto";
        a.setAttribute("playsinline", ""); a.setAttribute("webkit-playsinline", "");
        a.style.cssText = "position:absolute;width:0;height:0;opacity:0;pointer-events:none;";
        var kick = function () { try { var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} };
        a.addEventListener("canplay", kick);
        a.addEventListener("loadedmetadata", kick);
        (document.body || document.documentElement).appendChild(a);
      }
      return a;
    }
    function play(file) {
      try {
        var el = audio();
        el.muted = false;
        el.src = "assets/bingo-audio/" + file + ".mp3";
        try { el.load(); } catch (e) {}          // reset + load the new clip, then play on canplay
        var p = el.play();
        if (p && p.then) return p.then(function () { ready = true; }).catch(function () { return false; });
      } catch (e) {}
      return null;
    }
    return {
      call: function (n) { return play(n); },     // speak ball n
      confirm: function () { return play("on"); }, // "Sound on"
      preload: function () { audio(); },
      isReady: function () { return ready; }
    };
  }

  // ---- host console (bingo-admin.html) ---------------------------------
  function initAdmin() {
    var root = document.getElementById("bgAdmin");
    root.innerHTML = "";

    // static controls (built once)
    var top = el("div", "bg-admin-top");
    var roundLbl = el("div", "bg-round", "Round 1");
    var current = el("div", "bg-cur-mini", "—");
    var count = el("div", "bg-count", "0 / 75 called");
    top.appendChild(roundLbl); top.appendChild(current); top.appendChild(count);
    root.appendChild(top);

    var callBtn = el("button", "btn primary bg-call", "Call next ball");
    root.appendChild(callBtn);

    // ball call-outs on THIS device (the host's phone/tablet reliably has a
    // voice, and tapping "Call next ball" is the gesture that unlocks audio)
    var A = createCaller();
    var sndOn = true; try { sndOn = localStorage.getItem("bgSound") !== "0"; } catch (e) {}
    function sndLabel() { return sndOn ? "🔊 Calling balls aloud" : "🔇 Call-outs off"; }

    var ctl = el("div", "bg-ctl");
    var sndBtn = el("button", "btn ghost sm", sndLabel());
    sndBtn.addEventListener("click", function () {
      sndOn = !sndOn; try { localStorage.setItem("bgSound", sndOn ? "1" : "0"); } catch (e) {}
      sndBtn.textContent = sndLabel();
      if (sndOn) A.confirm();                 // "Sound on" — also unlocks audio on this tap
    });
    var undoBtn = el("button", "btn ghost sm", "Undo last ball");
    var roundBtn = el("button", "btn ghost sm", "New round");
    var resetBtn = el("button", "btn ghost sm", "Reset game");
    var tvWrap = el("label", "bg-tv"); var tv = el("input"); tv.type = "checkbox"; tvWrap.appendChild(tv); tvWrap.appendChild(el("span", null, " Show board on main TV"));
    ctl.appendChild(sndBtn); ctl.appendChild(undoBtn); ctl.appendChild(roundBtn); ctl.appendChild(resetBtn); ctl.appendChild(tvWrap);
    root.appendChild(ctl);

    // add player (persistent — never rebuilt by the poll)
    var addForm = el("form", "bg-form");
    var addIn = el("input", "bg-input"); addIn.type = "text"; addIn.placeholder = "Add a player by name"; addIn.setAttribute("aria-label", "Add a player");
    var addBtn = el("button", "btn primary sm", "Add"); addBtn.type = "submit";
    addForm.appendChild(addIn); addForm.appendChild(addBtn);
    root.appendChild(addForm);

    var listWrap = el("div"); root.appendChild(listWrap);

    // --- actions ---
    function load() { return BGF.fbGet("bingo"); }
    var busy = false;
    callBtn.addEventListener("click", function () {
      if (sndOn) A.preload();                  // ensure the <audio> exists on this gesture
      if (busy) return; busy = true; callBtn.disabled = true;
      load().then(function (b) {
        var next = pickNext(b && b.called);
        if (!next) { busy = false; callBtn.disabled = false; return; }  // all 75 called
        var order = calledCount(b) + 1;
        var up = { current: { letter: next.letter, n: next.n, ts: Date.now() } };
        up["called/" + next.n] = order;
        return BGF.fbUpdate("bingo", up);
      }).then(function () { busy = false; callBtn.disabled = false; tick(); })
        .catch(function () { busy = false; callBtn.disabled = false; });
    });
    undoBtn.addEventListener("click", function () {
      load().then(function (b) {
        var called = (b && b.called) || {}; var keys = Object.keys(called);
        if (!keys.length) return;
        // remove the highest-order ball
        var lastN = keys.sort(function (a, c) { return called[a] - called[c]; }).pop();
        var up = {}; up["called/" + lastN] = null;
        // set current to the new last ball (or clear)
        var rest = keys.filter(function (k) { return k !== lastN; });
        if (rest.length) { var pn = rest.sort(function (a, c) { return called[a] - called[c]; }).pop(); up.current = { letter: letterOf(+pn), n: +pn, ts: Date.now() }; }
        else up.current = null;
        return BGF.fbUpdate("bingo", up);
      }).then(tick).catch(function () {});
    });
    roundBtn.addEventListener("click", function () {
      load().then(function (b) {
        var round = ((b && b.round) || 1) + 1;
        return BGF.fbUpdate("bingo", { round: round, called: null, current: null, winners: null });
      }).then(tick).catch(function () {});
    });
    resetBtn.addEventListener("click", function () {
      if (!confirm("Reset the whole bingo game? This clears players, wins, and all balls.")) return;
      BGF.fbSet("bingo", { round: 1 }).then(tick).catch(function () {});
    });
    tv.addEventListener("change", function () { BGF.fbSet("bingo/show", tv.checked ? true : null); });
    addForm.addEventListener("submit", function (e) {
      e.preventDefault(); var name = norm(addIn.value); if (!name) { addIn.focus(); return; }
      var pid = slug(name);
      BGF.fbGet("bingo/players/" + pid).then(function (ex) {
        var rec = ex && typeof ex === "object" ? { name: name, wins: ex.wins || 0, ts: ex.ts || Date.now() } : { name: name, wins: 0, ts: Date.now() };
        return BGF.fbSet("bingo/players/" + pid, rec);
      }).then(function () { addIn.value = ""; addIn.focus(); tick(); }).catch(function () {});
    });

    // --- render dynamic bits only when data changed (keeps inputs stable) ---
    var lastSig = null, lastBallKey = null, firstBall = true;
    function draw(b) {
      b = b || {};
      var sig = JSON.stringify([b.round, b.current, b.called, b.players, b.winners, b.show]);
      if (sig === lastSig) return; lastSig = sig;

      // speak a newly-drawn ball (skip first render + new-round/reset clear)
      var ballKey = b.current ? (b.round + ":" + b.current.n + ":" + (b.current.ts || "")) : null;
      if (firstBall) { lastBallKey = ballKey; firstBall = false; }
      else if (ballKey && ballKey !== lastBallKey) { if (sndOn) A.call(b.current.n); lastBallKey = ballKey; }
      else { lastBallKey = ballKey; }

      roundLbl.textContent = "Round " + (b.round || 1);
      current.textContent = b.current ? (b.current.letter + " " + b.current.n) : "—";
      current.style.color = b.current ? COLOR[b.current.letter] : "";
      count.textContent = calledCount(b) + " / 75 called";
      tv.checked = b.show === true;

      var winners = b.winners || {};
      listWrap.innerHTML = "";
      var players = playersByWins(b);
      listWrap.appendChild(el("p", "section-label", "Players (" + players.length + ")"));
      if (!players.length) listWrap.appendChild(el("p", "hint", "No players yet — add names or have them scan the bingo QR."));
      players.forEach(function (p) {
        var row = el("div", "bg-prow" + (winners[p.id] ? " won" : ""));
        var main = el("div", "bg-prow-main");
        main.appendChild(el("div", "bg-prow-nm", p.name));
        main.appendChild(el("div", "bg-prow-meta", p.wins === 1 ? "1 win" : p.wins + " wins"));
        row.appendChild(main);
        var acts = el("div", "bg-prow-acts");
        var winBtn = el("button", "btn sm " + (winners[p.id] ? "ghost" : "primary"), winners[p.id] ? "Won ✓" : "🏆 Win");
        winBtn.addEventListener("click", function () { toggleWin(p.id, !winners[p.id]); });
        var rm = el("button", "btn ghost sm", "✕");
        rm.addEventListener("click", function () { BGF.fbSet("bingo/players/" + p.id, null).then(tick); });
        acts.appendChild(winBtn); acts.appendChild(rm); row.appendChild(acts);
        listWrap.appendChild(row);
      });
    }
    function toggleWin(pid, win) {
      BGF.fbGet("bingo").then(function (b) {
        var cur = (b && b.players && b.players[pid] && b.players[pid].wins) || 0;
        var up = {};
        up["players/" + pid + "/wins"] = Math.max(0, win ? cur + 1 : cur - 1);
        up["winners/" + pid] = win ? true : null;
        return BGF.fbUpdate("bingo", up);
      }).then(tick).catch(function () {});
    }

    function tick() { load().then(draw).catch(function () {}); }
    tick(); setInterval(tick, 2000);
  }

  // ---- TV board (bingo-board.html) -------------------------------------
  function initBoard() {
    var root = document.getElementById("bgBoard");
    var lastSig = null, lastBallKey = null, firstBall = true;

    // ---- Ball call-outs -------------------------------------------------
    // The store TVs run Fully Kiosk with media autoplay on, so the board plays
    // pre-rendered voice clips through an <audio> element (like the signage
    // video player) — no tap and no device voice needed. ?sound=0 silences it.
    // Fully Kiosk autoplays with no gesture; a plain browser (the mini-PC TV)
    // blocks audio until one click — Chrome's per-site "Sound: Allow" does NOT
    // grant autoplay. So: if autoplay isn't allowed, show a big click-to-enable
    // banner; any click/key also unlocks. The kiosk TV never shows the banner.
    var sound = new URLSearchParams(location.search).get("sound") !== "0";
    var A = createCaller();
    var enabled = false, banner = null;
    function showBanner(on) {
      if (on && !banner) {
        banner = el("div", "bgb-sound-cta", "🔊 Click here once to turn on bingo call-outs");
        banner.addEventListener("click", enable);
        (document.body || root).appendChild(banner);
      }
      if (banner) banner.style.display = on ? "" : "none";
    }
    function enable() {
      if (enabled) return; enabled = true;
      A.confirm();                 // plays "Sound on" inside the gesture → unlocks audio
      showBanner(false);
    }
    function autoplayAllowed() {
      try { if (navigator.getAutoplayPolicy) return navigator.getAutoplayPolicy("mediaelement") === "allowed"; } catch (e) {}
      return null;                 // unknown (older browser)
    }
    if (sound) {
      A.preload();
      ["pointerdown", "click", "keydown", "touchstart"].forEach(function (ev) { document.addEventListener(ev, enable, { once: true }); });
      var ap = autoplayAllowed();
      if (ap === false) showBanner(true);                 // definitely blocked → prompt a click
      else if (ap === null) { var pr = A.confirm(); if (pr && pr.then) pr.then(function (ok) { if (ok === false) showBanner(true); }); } // probe
      // ap === true → kiosk autoplay works; stay quiet
    }
    function announce(letter, n) {
      if (!sound) return;
      var p = A.call(n);
      if (p && p.then) p.then(function (ok) { if (ok === false) showBanner(true); }); // blocked → prompt a click
    }

    function draw(b) {
      b = b || {};
      var sig = JSON.stringify([b.round, b.current, b.called, b.players]);
      if (sig === lastSig) return; lastSig = sig;

      // Announce a newly-drawn ball. Skip the first render after a page load and
      // the new-round/reset clear, so a reload doesn't call out the last ball.
      var ballKey = b.current ? (b.round + ":" + b.current.n + ":" + (b.current.ts || "")) : null;
      if (firstBall) { lastBallKey = ballKey; firstBall = false; }
      else if (ballKey && ballKey !== lastBallKey) { announce(b.current.letter, b.current.n); lastBallKey = ballKey; }
      else { lastBallKey = ballKey; }

      root.innerHTML = "";

      // LEFT 1/3 — players + win tallies
      var left = el("div", "bgb-left");
      left.appendChild(el("div", "bgb-h", "Players"));
      var plist = el("div", "bgb-players");
      var players = playersByWins(b);
      if (!players.length) plist.appendChild(el("div", "bgb-empty", "Scan the bingo QR to join"));
      players.forEach(function (p, i) {
        var r = el("div", "bgb-prow" + (p.wins > 0 ? " has" : ""));
        r.appendChild(el("span", "bgb-rank", String(i + 1)));
        r.appendChild(el("span", "bgb-nm", p.name));
        r.appendChild(el("span", "bgb-wins", p.wins > 0 ? ("🏆 " + p.wins) : ""));
        plist.appendChild(r);
      });
      left.appendChild(plist);

      // RIGHT 2/3 — current ball (top) + all called this round (bottom)
      var right = el("div", "bgb-right");
      var top = el("div", "bgb-call");
      top.appendChild(el("div", "bgb-round", "Round " + (b.round || 1)));
      var ball = el("div", "bgb-ball");
      if (b.current) {
        ball.style.setProperty("--bc", COLOR[b.current.letter]);
        ball.appendChild(el("div", "bgb-ball-l", b.current.letter));
        ball.appendChild(el("div", "bgb-ball-n", String(b.current.n)));
        ball.classList.add("live");
      } else {
        ball.classList.add("empty");
        ball.appendChild(el("div", "bgb-ball-wait", "Waiting for the first ball…"));
      }
      top.appendChild(ball);
      top.appendChild(el("div", "bgb-count", calledCount(b) + " of 75 called"));
      right.appendChild(top);

      // bottom — the full 75 board, B-I-N-G-O rows, called highlighted
      var called = b.called || {}, curN = b.current ? b.current.n : null;
      var grid = el("div", "bgb-grid");
      COLS.forEach(function (c) {
        var row = el("div", "bgb-grow");
        var head = el("div", "bgb-gh"); head.textContent = c; head.style.background = COLOR[c]; row.appendChild(head);
        var rg = colRange(c);
        for (var n = rg.lo; n <= rg.hi; n++) {
          var cell = el("div", "bgb-cell" + (called[n] != null ? " on" : "") + (n === curN ? " cur" : ""), String(n));
          if (called[n] != null) cell.style.background = COLOR[c];
          row.appendChild(cell);
        }
        grid.appendChild(row);
      });
      right.appendChild(grid);

      root.appendChild(left); root.appendChild(right);
    }
    function tick() { BGF.fbGet("bingo").then(draw).catch(function () {}); }
    tick(); setInterval(tick, 1200);
    // unattended kiosk: reload ~20 min to free memory / pull updates
    setTimeout(function () { try { location.reload(); } catch (e) {} }, 20 * 60 * 1000);
  }

  global.BGFBINGO = { initPlayer: initPlayer, initAdmin: initAdmin, initBoard: initBoard, letterOf: letterOf, pickNext: pickNext, COLS: COLS, COLOR: COLOR };
  if (typeof module !== "undefined" && module.exports) module.exports = global.BGFBINGO;
})(typeof window !== "undefined" ? window : globalThis);
