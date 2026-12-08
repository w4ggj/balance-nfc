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

    var ctl = el("div", "bg-ctl");
    var undoBtn = el("button", "btn ghost sm", "Undo last ball");
    var roundBtn = el("button", "btn ghost sm", "New round");
    var resetBtn = el("button", "btn ghost sm", "Reset game");
    var tvWrap = el("label", "bg-tv"); var tv = el("input"); tv.type = "checkbox"; tvWrap.appendChild(tv); tvWrap.appendChild(el("span", null, " Show board on main TV"));
    ctl.appendChild(undoBtn); ctl.appendChild(roundBtn); ctl.appendChild(resetBtn); ctl.appendChild(tvWrap);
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
    var lastSig = null;
    function draw(b) {
      b = b || {};
      var sig = JSON.stringify([b.round, b.current, b.called, b.players, b.winners, b.show]);
      if (sig === lastSig) return; lastSig = sig;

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
    // Browsers block audio until the screen gets a user gesture, so we show a
    // status chip and arm EVERY tap/click/key/remote press to unlock. Two cues
    // play per ball: a short chime via Web Audio (works on almost any browser,
    // incl. TVs with no TTS) and a spoken "I 25" via speech synthesis (needs a
    // voice installed, which many smart-TV / streaming-stick browsers lack).
    // The chip reports what the screen can actually do. ?sound=0 silences it.
    var sound = new URLSearchParams(location.search).get("sound") !== "0";
    var chip = null, unlocked = false, actx = null, voice = null;
    var synth = global.speechSynthesis || null;

    function setChip(txt, keep) {
      if (!chip) { chip = el("div", "bgb-audiohint"); document.body.appendChild(chip); }
      chip.textContent = txt; chip.style.display = "";
      clearTimeout(chip._t);
      if (!keep) chip._t = setTimeout(function () { if (chip) chip.style.display = "none"; }, 4000);
    }
    function pickVoice() {
      if (!synth) return null;
      var vs = (synth.getVoices && synth.getVoices()) || [];
      if (!vs.length) return null;
      var en = vs.filter(function (v) { return /^en[-_]?/i.test(v.lang || ""); });
      return en[0] || vs[0];
    }
    function resumeAudio() {
      try { if (actx && actx.state === "suspended") actx.resume(); } catch (e) {}
      try { if (synth) synth.resume(); } catch (e) {}
    }
    function unlock() {
      resumeAudio();
      if (unlocked) return;
      unlocked = true;
      try { actx = actx || new (global.AudioContext || global.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) {}
      if (synth) { try { var w = new SpeechSynthesisUtterance("Sound on"); voice = pickVoice(); if (voice) { w.voice = voice; w.lang = voice.lang || "en-US"; } synth.speak(w); } catch (e) {} }
      // report what this screen can do, once voices have had a moment to load
      setTimeout(function () {
        voice = voice || pickVoice();
        var hasTTS = !!(synth && (voice || ((synth.getVoices && synth.getVoices()) || []).length));
        if (hasTTS) setChip("🔊 Sound on — balls will be called out", false);
        else if (actx) setChip("🔉 Sound on (chime only — this screen has no voice)", true);
        else setChip("⚠️ This screen can’t play sound — try a laptop or mini-PC", true);
      }, 700);
    }
    if (sound) {
      setChip("🔊 Tap this screen once to turn on ball call-outs", true);
      ["pointerdown", "click", "keydown", "touchstart"].forEach(function (ev) {
        document.addEventListener(ev, unlock);
      });
      if (synth && "onvoiceschanged" in synth) synth.onvoiceschanged = function () { voice = pickVoice(); };
    }
    function chime() {
      if (!actx) return;
      try {
        var t = actx.currentTime;
        [784, 1175].forEach(function (f, i) {
          var o = actx.createOscillator(), g = actx.createGain(), s = t + i * 0.15;
          o.type = "sine"; o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, s);
          g.gain.exponentialRampToValueAtTime(0.5, s + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, s + 0.16);
          o.connect(g); g.connect(actx.destination); o.start(s); o.stop(s + 0.17);
        });
      } catch (e) {}
    }
    function announce(letter, n) {
      if (!sound || !unlocked) return;
      resumeAudio();
      chime();
      if (!synth) return;
      try {
        voice = voice || pickVoice();
        var u = new SpeechSynthesisUtterance(letter + " " + n);
        if (voice) { u.voice = voice; u.lang = voice.lang || "en-US"; } else { u.lang = "en-US"; }
        u.rate = 0.9; u.volume = 1;
        synth.cancel();                        // drop any queued call so they don't pile up
        setTimeout(function () { try { synth.speak(u); } catch (e) {} }, 220); // let the chime ring first
      } catch (e) {}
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
