# In-store signage — TV kiosk setup

Runs the two shop TVs on the in-store signage board. Each TV needs one small
device that boots into a full-screen browser pointed at one URL. Any of these
work — pick per screen:

- **Amazon Fire TV Stick** + Fully Kiosk Browser — cheapest, easiest (Option A)
- **Mini PC / old laptop** (Windows or Linux) + Chrome kiosk — most reliable, and
  the right choice for the **portrait** screen because it rotates in one click
- **Raspberry Pi** — works, but **only the Pi Zero 2 W / Pi 3 / Pi 4** (Option B).
  The original **Pi Zero W (ARMv6, no NEON) can NOT run this** — modern Chromium
  won't install and the page won't render.

> **The URLs (no tokens, no Worker):**
> - **75″ landscape** → `https://nfc.balancegamingfl.com/signage.html?screen=main`
> - **40″ portrait**  → `https://nfc.balancegamingfl.com/signage.html?screen=entrance`
> - **Lounge TV (portrait)** → `https://nfc.balancegamingfl.com/lounge.html?rotate=ccw`
>   A **standalone** image screen — its own rotating images, set in the control
>   panel (**config.html → Lounge TV**), independent of the game/entrance boards.
>   Drop `?rotate=ccw` (or `cw`) for a portrait TV on a Fire Stick; add `&fit=cover`
>   to fill edge-to-edge instead of letterboxing. Needs a one-time Firebase rule:
>   `"lounge": { ".read": true, ".write": true }`.
>
> **Portrait TV on a landscape-only device (Fire Stick)?** Add `&rotate=ccw` to
> rotate the whole board 90° counter-clockwise in the browser, so a device that
> can't rotate at the OS level still fills a portrait-mounted screen:
> `…signage.html?screen=entrance&rotate=ccw` (use `&rotate=cw` if it comes out
> upside-down). Devices that rotate at the OS level (mini PC / Pi) don't need this.
>
> These are plain pages on GitHub Pages. Anything like `…workers.dev/display/TOKEN`
> is a **different project** — not this system — and will show a blank screen.

The page already self-reloads every ~20 minutes with a cache-buster, so once a
device is running it keeps itself current (and frees browser memory) with no
maintenance.

---

## Classroom presentation on the main TV (no relaunch)

The main 75″ board can show slides **on top of the normal signage** without ever
leaving Fully Kiosk — you drive it live from your phone. Good for when you use
the gaming space as a classroom.

**How it works:** the board watches Firebase `/present`. When you turn it on, a
full-screen slide overlays the board; tap ◀/▶ on your phone and the TV follows in
about a second. Turn it off and the board goes right back to events/standings.
Nothing to relaunch, no HDMI cable, no input switching.

**One-time Firebase rule.** Add this alongside the other top-level rules
(`active`, `display`, `signage`, `commander`, …) — don't replace the ruleset:

```json
"present": {
  ".read": true,
  ".write": true
}
```

(Open read/write like `/signage` and `/display` — it only holds a slide list, an
on/off flag, and the current slide number. No player or account data.)

**Prepare a deck — two ways.**

*Easiest — a PDF from the deck library (recommended, needs a real-browser TV like
the Linux PC).*
1. In PowerPoint: *File → Save As → PDF* (one file, all slides). Only the slides
   show on the TV; if you export notes as comments they'll be pulled to the phone
   remote (see Speaker notes below).
2. Upload the PDF to the **education repo's `presentations/` folder** on GitHub
   (drag-and-drop via github.com — no git needed).
3. Open **`config.html` → Presentation** and pick the deck from the **dropdown**
   (it auto-lists that folder; tap ↻ after a new upload). Selecting it loads the
   deck on the TV and pulls its notes — done.

> Prefer another host? Paste any public, CORS-friendly PDF link into the **PDF box**
> below the dropdown and click **Save PDF** instead.

*Or images (works on any device, including the old Fire Stick).*
1. Export your slides as **PNGs** — in PowerPoint, *File → Export → Change File
   Type → PNG → All Slides*.
2. Upload the PNGs to Shopify Files (or any public host) and copy each URL.
3. In **config.html → Presentation**, paste the URLs **one per line in order** in
   the images box and click **Save slides**. (Used only when no PDF is set.)

> The board renders the PDF with pdf.js, loaded on demand. The PDF host must allow
> cross-origin fetches (Shopify Files does). If a PDF ever shows a black screen,
> it's almost always the host blocking CORS — re-host it or fall back to images.

**Speaker notes (optional, phone-only).** In **config.html → Presentation** there's
a *Speaker notes* box. They show **only on the phone remote**, synced to the
slide/page you're on, and never appear on the TV. Two ways to fill it:
- **Auto (recommended):** if you exported the PDF with your PowerPoint notes *as
  comments* (each slide's notes become a PDF comment annotation), tap **Pull notes
  from PDF** — it reads the comments and fills the box for you, aligned to slides.
- **Manual:** type them, separating each slide with a line containing just `---`
  (three dashes) — slide 1's notes, then `---`, then slide 2's, etc.

> A plain *Save As → PDF* usually drops notes entirely (nothing to pull). Export
> with notes as comments/annotations (some tools call it "export comments" or
> "presenter notes as comments") for the auto-pull to find them.

**Run it during class.**
1. On your phone open **`present-remote.html`** (there's an *Open phone remote ↗*
   button in the Presentation card — bookmark it). It shows the current slide's
   speaker notes under the controls.
2. Flip **Show on the big TV** on. The board switches to slide 1.
3. Tap **Next ▶ / ◀ Prev** to move through the deck — the TV follows live. A
   Bluetooth presenter clicker works too (arrow / page keys).
4. Flip it **off** when you're done and the board returns to normal.

> The Fire Stick is never touched — Fully Kiosk stays on `?screen=main` the whole
> time and just overlays the slides. If Wi-Fi hiccups, the last slide stays up and
> the next tap re-syncs.

---

## Video background on the main TV (YouTube)

The main board can also play a **YouTube** video, playlist, or a channel's live
stream — fail reels, trailers, anything between events — toggled from the control
panel, again without leaving Fully Kiosk. It plays **in the main panel** (where
standings / leaderboards show); the weekly-events column on the left and the
ticker along the bottom stay on screen.

**Two kinds of link work — and which one matters on a Fire Stick:**

- **A direct video file** — a URL ending in **`.mp4`** (or `.webm`). This is the
  **recommended source for the Fire Stick**: it plays through the native video
  player and renders reliably. Export/upload a clip (e.g. a fail reel) to
  **Shopify → Content → Files** and paste its link.
- **A YouTube link** — a video, `playlist?list=…`, `/live/…`, `/shorts/…`,
  `youtu.be/…`, or a `youtube.com/channel/UC…/live` URL for a channel's current
  broadcast. All of those forms are understood.

### Why a YouTube link shows a white/pale panel

There are two completely different causes, and they need different fixes.

**1. The channel blocks playback off YouTube (most common).** If the panel shows
YouTube's *own* screen — the video title, the channel name and avatar, and a
**“More videos”** button — then the embed loaded fine and **YouTube refused to
play it**. The uploader has turned off playback on other sites. Official brand
channels and 24/7 live channels (Pokémon TV, most TV networks, music labels) do
this as a rule.

> **No setting fixes this** — not in Fully Kiosk, not on the Fire Stick, not in
> this board. YouTube is enforcing the uploader's choice. Use a channel that
> allows embedding, or upload the clip yourself and paste the **`.mp4`** link.

The board now detects this and prints the reason in the panel instead of sitting
blank, **and reports it back to `config.html`** — so you see “⚠ The TV couldn't
play this: …” on your phone, under the link box, without walking to the TV.

**2. The video plays — you can hear it — but its area is white.** This is the
Fire Stick one, and the tell is that **sound works** and **older videos on the
same stick are fine**. It's a **codec** problem, not a link problem:

- Older uploads still carry an **H.264** rendition, which the Fire OS WebView can
  decode *and* paint.
- Newer uploads and live streams are served as **VP9 / AV1**. The WebView decodes
  the audio happily and leaves the video plane blank — hence sound with a white
  rectangle.

That's also why the same link plays fine in the **Preview 75″ board** on a
computer: a desktop browser handles VP9/AV1 without blinking. The link, the board
and the embed are all fine — only the Fire Stick's decoder is short.

Try these in order:

1. **Ask YouTube for a lower resolution — add `&vq=medium` to the start URL:**
   `…signage.html?screen=main&vq=medium`
   Lower resolutions are much likelier to have an H.264 rendition, which is the
   one this WebView can paint. Try `&vq=large` (480p) first if 360p looks soft,
   or `&vq=small` (240p) if `medium` still whites out. It re-asserts the cap
   during playback, since YouTube otherwise climbs back up on its own.
   **This is the one to try first — it's just a URL change on the Fire Stick.**
2. **Update the WebView.** Fire OS ships an old **Android System WebView**, and
   that is what renders YouTube inside Fully Kiosk. A newer one may add the
   missing codec support. Check for a Fire OS system update.
3. **Fully Kiosk → Settings → Web Content Settings** — try flipping **hardware
   acceleration** (there's a toggle for it; try it both ways, since either state
   fixes it on some builds).
4. **Use a direct `.mp4`.** Guaranteed — it plays through the native player,
   never the YouTube embed. This is why `.mp4` is the recommended Fire Stick
   source.

> **Note:** the board can't *detect* this one. YouTube reports the video as
> playing — because it is — so `config.html` will show “✓ Playing on the big TV”
> even while the panel looks white. If you have sound but no picture, it's this,
> and the reporting can't see it.

**What can't play at all:** the linear **“FailArmy TV” / FAST channels** (Pluto
TV, Samsung TV Plus, Roku, Freevee) don't expose an embeddable stream. Use the
creator's **YouTube** channel — or, for that true channel with sound, run the
FailArmy app on a dedicated Fire Stick.

**One-time Firebase rule** (alongside the others, don't replace the ruleset):

```json
"video": {
  ".read": true,
  ".write": true
}
```

**Use it.** Open **`config.html` → Video background**, paste a YouTube link, and
flip it on. It fills the standings panel and loops; flip it off and the panel
goes right back to standings/events.

> **Sound:** it plays **muted** by default (that's what browsers reliably
> autoplay). To get audio, tick **Play with sound** *and* turn on audio autoplay
> in **Fully Kiosk → Settings → Web Content → Enable Autoplay / audio**. If sound
> doesn't come through, the screen is fine — the browser just blocked audio
> autoplay; the Fully Kiosk setting is what unblocks it.

---

## Refresh all TVs from your phone

When you push an update, or a screen gets stuck showing old content, you don't
need to physically reach it (handy for a ceiling-mounted TV with no keyboard).

Open **`config.html` → Board & signage → `↻ Refresh all TVs`**. Every screen —
both signage boards **and** the lounge TV — reloads itself within a few seconds,
pulling the newest code with a cache-buster.

**How it works:** the button bumps `/display/reloadAt` in Firebase to the current
time; each kiosk page watches that value and reloads when it increases. It's
loop-safe — a screen reloads only when you tap the button, never on its own.

**One catch:** the button can only reload screens already running the code that
contains the listener. After any screen's next automatic 20-minute reload (or a
manual reload) it has the listener, and from then on the button works on it. A
brand-new screen therefore needs one reload the old-fashioned way before the
button can drive it.

No Firebase rule change is needed — `/display` is already open read/write (the
same rule the "Live event on TV" toggle uses).

---

## Live Trivia (Kahoot-style)

A phone-played trivia game that runs on a TV. Three pages, all under `/trivia/`:
- **`nfc.balancegamingfl.com/trivia/config.html`** — host: write the question bank and run the game.
- **`nfc.balancegamingfl.com/trivia/board.html`** — the TV screen: question, timer, join QR, leaderboard.
- **`nfc.balancegamingfl.com/trivia/play.html`** — a player's phone (this is what the join QR / NFC tag points to).

**One-time Firebase rule.** Add alongside the other top-level rules (don't replace the ruleset):

```json
"trivia": {
  ".read": true,
  ".write": true
}
```

**Set up the questions (banks):** open `trivia/config.html` → **Question banks**. Make a **bank per round or category** — pick **➕ New bank…**, name it (e.g. "Round 1 — Pokémon"), **Add question**, then **Save bank**. Each question is either **Multiple choice** (up to four answers; click the dot next to the correct one) or **Fill in the blank** (players type their answer — enter the accepted answer(s), comma-separated; matching ignores case, spacing and punctuation). Set the seconds to answer per question. Switch banks anytime from the dropdown. When you're ready to play a bank, **Load onto board** sends it to the game, then use **Start questions**. To run multiple rounds in one night, load and play each bank back-to-back **without** tapping **New game** — scores carry across rounds; the bank name shows on the TV.

**Putting it on the main 75″ TV:** you don't need to open `board.html` on that TV yourself — flip **Show on the main TV** on the host page and the trivia board overlays the signage board automatically (like the tournament/presentation modes). Turn it off to go back to normal signage. (You can still open `board.html` directly on a separate screen if you prefer.)

**Run a game:**
1. On the host page, flip **Show on the main TV** on (or put `trivia/board.html` on a screen).
2. On the host page tap **New game / open lobby** — the TV shows a **QR code** (and a room code). Point an NFC tag at `trivia/play.html` if you want tap-to-join.
3. Players scan/tap, enter a name, and appear in the lobby.
4. **Start questions** → each question goes live on the TV and on phones. Tap **Reveal answer** to show the correct one and score everyone, then **Next question ▶**.
5. After the last question (or **End game**) the TV shows the final leaderboard.

> Scoring is Kahoot-style: a correct answer is worth 500 points plus a speed bonus up to 500 (faster = more). Scores are computed by the host on "Reveal," so players can't pad their own.

---

## Option A — Amazon Fire TV Stick (easiest)

The signage page is just a website, so a Fire Stick + a kiosk browser runs it.

### 1. Enable sideloading
1. **Settings → My Fire TV → About** → highlight the device name, press **Select 7×**
   → "You are now a developer."
2. **My Fire TV → Developer options** → **Apps from Unknown Sources** ON (newer Fire
   OS approves per-app — you'll allow Downloader in the next step).

### 2. Install Downloader + Fully Kiosk
3. Home → search 🔍 → **Downloader** (orange, by AFTVnews) → install → open.
4. In Downloader's URL box, type the **direct APK link** (skips hunting the site):
   ```
   https://www.fully-kiosk.com/files/2025/10/Fully-Kiosk-Browser-v1.59.1.apk
   ```
   If that version 404s, grab the newest `.apk` from the Download box on
   **fully-kiosk.com** (same folder, higher version number).
5. **Go** → **Install** (approve unknown apps for Downloader if prompted).

> Fire OS notes: Fully Kiosk is built mainly for tablets and "may have a
> restricted feature set or issues" on Fire TV — fine for showing a URL, but
> test it. The free build works; a cheap one-time **PLUS single-device license**
> removes the branding and firms up auto-start for a permanent install.

### 3. Configure Fully Kiosk
6. Open **Fully Kiosk Browser** → set:
   - **Start URL** → `https://nfc.balancegamingfl.com/signage.html?screen=main`
   - **Start on Boot** → ON  ← makes it auto-open after power-up
   - **Keep Screen On** → ON
   - **Fullscreen Mode** → ON
   - Kiosk lock / "bring to front" → ON (snaps back if the home screen appears)
7. **Settings → Display & Sounds → Screensaver → Start Time → Never** (so Amazon's
   screensaver doesn't drift over the board).
8. Reopen Fully Kiosk settings later with the remote's **Menu (☰)** button.

> **Where those toggles live:** *Start on Boot* is under **Settings → Device
> Management**; a *Keep Screen On* type option is under **Power Settings**. They're
> in sub-menus, not the top list. On Fire OS these can be **PLUS-gated or hidden**
> (Fully's own note: Fire OS "may have a restricted feature set").
> - For *keep awake*, you don't actually need Fully's setting — set **Fire TV →
>   Display & Sounds → Screensaver → Never** (that's what blanks a Fire TV).
> - If *Start on Boot* is missing, either buy the cheap one-time **PLUS single-
>   device license** (unlocks it), or sideload a helper like **"Autostart - No
>   root"** and point it at Fully Kiosk.
>
> **Can't find the app after a reboot?** Sideloaded apps don't show on the Fire
> TV home. Go to **Your Apps & Channels → See All**, scroll to the **bottom** —
> Fully Kiosk is there. Highlight it, press the **☰** remote button → **Move** →
> pin it to the front row so it's one click next time. (Or **Settings →
> Applications → Manage Installed Applications → Fully Kiosk → Launch**.)
>
> **Boot behavior:** on power-up the stick shows the Fire TV home for a few
> seconds, then (with auto-start set) Fully Kiosk launches the URL. A store
> display stays powered, so reboots only happen on a power blip.
>
> **Portrait 40″ screen on a Fire Stick:** Fire OS can't rotate the display, so
> use the page's built-in rotation instead — set the Start URL to
> `https://nfc.balancegamingfl.com/signage.html?screen=entrance&rotate=ccw`
> (or `&rotate=cw` if it's upside-down). Mount the TV in portrait and it reads
> upright — no mini PC required.

---

## Option B — Raspberry Pi (Zero 2 W / 3 / 4 only)

## Hardware per unit
- Raspberry Pi Zero 2 W  (note: **512 MB RAM** — the steps below keep Chromium stable on it)
- 16 GB microSD card
- Mini-HDMI → HDMI cable
- Micro-USB 5 V / 2.5 A power supply

## 1. Flash the SD card (Raspberry Pi Imager)
- OS: **Raspberry Pi OS Lite (32-bit)**
- Gear ⚙️ settings:
  - Hostname: `signage1` (increment per unit)
  - Enable SSH ✓
  - Username `pi` + a password
  - WiFi SSID + password, country **US**

## 2. First boot + SSH (~90 s)
```
ssh pi@signage1.local
```

## 3. Install packages
```
sudo apt update && sudo apt install -y --no-install-recommends \
  xserver-xorg x11-xserver-utils xinit openbox chromium-browser unclutter
```

## 4. Prevent out-of-memory blanking (important on 512 MB)
Chromium can run out of RAM on the Zero 2 W and the screen goes black. Add a
1 GB swapfile (simple and reliable — zram-tools is finicky on Pi OS):
```
sudo fallocate -l 1G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h        # confirm the Swap line shows ~1.0 Gi
```

## 4b. Silence the "less than 1 GB RAM" Chromium popup (Zero 2 W)
The 512 MB Zero 2 W triggers Chromium's low-memory warning on every boot,
which blocks an unattended kiosk. Suppress it with the `--no-memcheck` flag,
added globally so it applies however Chromium is launched:
```
echo 'CHROMIUM_FLAGS="$CHROMIUM_FLAGS --no-memcheck"' | sudo tee /etc/chromium.d/00-nomemcheck
sudo reboot
```
If it still appears, find the launch script (`grep -rl chromium ~/ /etc/xdg /opt`)
and add `--no-memcheck` to its `chromium-browser` line.

## 5. Stop the display and console from blanking
Append `consoleblank=0` to the kernel cmdline (keep it all on one line):
```
sudo sed -i 's/$/ consoleblank=0/' /boot/cmdline.txt
```
(`xset` in the autostart below handles X screen-blanking / DPMS.)

## 6. Kiosk autostart
```
mkdir -p ~/.config/openbox
nano ~/.config/openbox/autostart
```

Paste this. **Set the URL** to this screen's URL (main or entrance), and for
the **portrait** TV also uncomment the rotate line:

```sh
# --- display: never blank / sleep ---
xset s off
xset s noblank
xset -dpms
unclutter -idle 0 &

# --- portrait (40") only: rotate the screen ---
# xrandr --output HDMI-1 --rotate right      # use 'left' if it's upside down

# --- wait for the network before launching, so the page actually loads ---
until ping -c1 -W2 nfc.balancegamingfl.com >/dev/null 2>&1; do sleep 2; done

# --- kiosk browser (flags tuned for the Zero 2 W) ---
chromium-browser --kiosk --noerrdialogs --disable-infobars \
  --disable-session-crashed-bubble --disable-features=TranslateUI \
  --no-first-run --check-for-update-interval=31536000 \
  --disable-dev-shm-usage --disk-cache-dir=/tmp/chromium-cache \
  --disable-pinch --overscroll-history-navigation=0 \
  --autoplay-policy=no-user-gesture-required \
  'https://nfc.balancegamingfl.com/signage.html?screen=main' &
```

> **`--autoplay-policy=no-user-gesture-required` is required for the bingo
> call-outs to speak.** A kiosk TV has no one to click it, and Chromium
> otherwise blocks a page from playing audio on its own. With this flag the
> bingo board plays sound automatically. If an existing box is silent during
> bingo, add this one flag to wherever that box launches chromium/chrome — the
> `~/.config/openbox/autostart` line on a Pi, or the Chrome/Chromium shortcut,
> `.desktop` autostart entry, or launch script on a Linux PC — then relaunch
> the browser (or reboot). Verify with `chrome://media-engagement` or just by
> calling a ball.

`Ctrl+X` → `Y` → Enter.

> **If the screen is black right after Chromium starts (GPU issue),** add
> `--disable-gpu` to the chromium line and reboot. The board is mostly text,
> so software rendering runs fine on the Zero 2 W.

## 7. Auto-launch X on boot
```
sudo raspi-config nonint do_boot_behaviour B2
echo '[[ -z $DISPLAY && $XDG_VTNR -eq 1 ]] && startx' >> ~/.bash_profile
sudo reboot
```

## To change the URL later
```
ssh pi@signage1.local
nano ~/.config/openbox/autostart
sudo reboot
```

---

## Troubleshooting — figure out *which* blank you have

SSH in while it's blank and work down this list.

| What you see | Likely cause | Fix |
|---|---|---|
| **Chromium error page** ("can't be reached"), or blank that never loads | Network wasn't up when Chromium launched | The wait-for-network loop (step 6) fixes it. Test: `ping nfc.balancegamingfl.com` |
| **Black immediately** after Chromium starts | GPU/compositing on Lite OS | Add `--disable-gpu` to the chromium line |
| **Was fine, went black after a while** | Screen blanking / DPMS, or **OOM crash** | Confirm `consoleblank=0` + the `xset` lines ran; add zram (step 4). Check `dmesg \| grep -i -E "oom\|killed"` |
| **Wrong / unrelated content** | URL points at another system | Must be `nfc.balancegamingfl.com/signage.html?screen=main` (or `=entrance`) — **not** a `workers.dev/display/…` URL |
| **"No signal" on the TV** | TV powered on after the Pi booted | Set `hdmi_force_hotplug=1` in `/boot/config.txt`, or power the TV on before the Pi |

Quick health checks over SSH:
```
free -h                                   # is RAM/swap exhausted?
dmesg | grep -i -E "oom|killed"           # did the kernel kill Chromium?
DISPLAY=:0 xset q | grep -A1 "Monitor"    # is DPMS actually disabled?
curl -sI https://nfc.balancegamingfl.com/signage.html | head -1   # page reachable? (expect 200)
```

To see the page's own state, open either URL in a normal desktop browser —
it renders identically there, so if it looks right on a laptop the issue is
the Pi/display, not the page.

---

## Keeping the screens up 24/7 (stability)

The boards self-reload **every ~20 minutes** (cache-busted), which frees browser
memory before it builds up. That helps low-RAM devices, but the two cheapest
options still have hard limits — here's how to squeeze the most out of each, and
when to just upgrade.

> **The real fix for constant crashes/reboots is more RAM.** A **Fire Stick** and
> a **512 MB Pi (Zero / Zero 2 W)** are at their ceiling running a browser all
> day. A **Pi 4 (2 GB+)**, a **mini PC (~$120)**, or an **Onn/Google TV 4K box
> (~$30–50)** running Chrome/Fully Kiosk is set-and-forget. If a screen keeps
> dying, that upgrade ends it for good — the tips below only stretch weak hardware.

### Fire TV Stick keeps dropping to the Fire TV home screen
Fully Kiosk is being backgrounded or killed (usually low memory). In **Fully
Kiosk → Settings**, turn on:
- **Kiosk Mode** → ON
- **Device Management → Restart on Crash / Auto-Restart** → ON (relaunches if it dies)
- **Advanced Web / Kiosk → Keep in Foreground / Bring to Front** → ON (snaps back
  if the home screen appears)
- **Web Content Settings → Reload on Screen On / low memory** if present
- **Fire TV → Settings → Display & Sounds → Screensaver → Start time → Never**

The cheap one-time **PLUS single-device license** firms up auto-start and
foreground locking — worth it for a permanent install. If it still drops out,
the stick is running out of memory (especially with a video background running) —
that's a hardware ceiling, not a setting.

### Raspberry Pi shows "not recommended … less than 1GB of RAM" and goes blank
That popup means this Pi has **512 MB** (a Zero / Zero 2 W). Chromium slowly eats
memory until the tab crashes → blank screen → you reboot. Stretch it as far as it
goes, but a 512 MB Pi will always be fragile:

**Add swap** (buys headroom before an OOM crash):
```
sudo dphys-swapfile swapoff
sudo sed -i 's/^CONF_SWAPSIZE=.*/CONF_SWAPSIZE=1024/' /etc/dphys-swapfile
sudo dphys-swapfile setup && sudo dphys-swapfile swapon
free -h        # confirm ~1.0 Gi of swap
```

**Trim Chromium's memory** — on **FullPageOS**, add flags in `/boot/fullpageos.txt`
(or the Chromium launch config); on a manual Pi setup, add them to the
`chromium-browser` line:
```
--disable-gpu --disable-dev-shm-usage --process-per-site --renderer-process-limit=1 --disable-features=Translate --no-memcheck
```
`--no-memcheck` also suppresses that "<1GB RAM" popup so an unattended boot
doesn't wait on it.

**Refresh more often:** the page already reloads every ~20 min on its own, which
helps. FullPageOS also has its own periodic-refresh setting — set it to ~15–20 min
as a backstop.

If it still blanks within an hour after all that, it's simply out of RAM — move
that screen to a **Pi 4 / mini PC** and the reboots stop.
