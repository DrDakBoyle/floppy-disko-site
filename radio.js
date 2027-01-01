/* RADIO.EXE - Floppy Disko Radio.
   Pseudo-live stations: each station is a looping playlist of mixes. Its "live" position is
   (clock - EPOCH - station offset) mod total playlist length, mapped to a mix and an offset,
   so everyone who tunes in at the same moment lands at the same point.
   Per-listener station memory carries skips, stalls and end-of-mix advances forward for
   STATION_MEMORY_MS (10 min) in memory + sessionStorage before snapping back to the live clock.
   Audio comes from the platforms' own embedded players (SoundCloud, YouTube, Mixcloud),
   kept visible and credited, with out-of-scope playback guards. Tuning & loading static is
   generated with the Web Audio API. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);

  /* ---------- Constants ---------- */
  const STATION_MEMORY_MS = 10 * 60 * 1000; // 10 minutes away before resetting to global live clock
  const MEMORY_STORAGE_KEY = "fd_radio_station_memory_v1";
  const HOLD_STATIC_MAX_MS = 12000;         // cap holding static at 12 s before error/skip fallback
  const IS_MOBILE = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || "") || (navigator.maxTouchPoints > 1 && window.innerWidth <= 900);
  const IS_TOUCH = IS_MOBILE || (navigator.maxTouchPoints > 0 && matchMedia("(any-pointer: coarse)").matches);
  let userGesture = false;
  const startUI = { ready: false };
  const LOAD_TIMEOUT_MS = IS_MOBILE ? 24000 : 16000; // more headroom on mobile/cellular before timing out
  const INIT_TIMEOUT_MS = IS_MOBILE ? 15000 : 12000; // guard against wedged widget READY
  const TUNING_BLIP_MS = 280;               // short tuning blip; loading starts immediately in parallel
  const BLEND_MS = 700;                     // player volume rises while static fades out

  /* ---------- Stations ---------- */
  // Durations are seconds, read from SoundCloud / YouTube / Mixcloud metadata on Dec 31, 2026.
  // Every URL is a single track/video/cloudcast (no playlists, sets or user feeds).
  // Trailing number on each item = gain (0-1, linear amplitude): per-mix volume trim so mixes play at
  // about the same loudness. Measured Dec 31, 2026 (integrated LUFS, full mixes); target -16 LUFS.
  // Embeds can only turn down, so mixes quieter than -16 LUFS play at full volume (gain 1).
  const sc = (url, title, artist, duration, by, gain) => { if (typeof by === "number") { gain = by; by = null; } return { platform: "soundcloud", url, title, artist, duration, by: by || artist, gain: gain == null ? 1 : gain }; };
  const yt = (id, title, artist, duration, by, gain) => { if (typeof by === "number") { gain = by; by = null; } return { platform: "youtube", id, url: "https://www.youtube.com/watch?v=" + id, title, artist, duration, by: by || "Floppy Disko", gain: gain == null ? 1 : gain }; };
  const mc = (feed, title, artist, duration, gain) => ({ platform: "mixcloud", feed, url: "https://www.mixcloud.com" + feed, title, artist, duration, by: artist, gain: gain == null ? 1 : gain });
  const FD = "https://soundcloud.com/floppy_disko/";

  const STATIONS = [
    { freq: 88.1, name: "FLOPPY FM", tag: "All Floppy Disko", offset: 0, items: [
      sc(FD + "floppy-family-mix-1-groovy-disko-house", "Floppy Family Mix #1 - Groovy & Disco House", "Floppy Disko", 7228, 1.000),
      sc(FD + "floppy-disko-studio-mix", "Floppy Disko - Studio Mix - Episode #2", "Floppy Disko", 5459, 1.000),
      yt("eGpmJFs29zI", "Floppy Disko at Ice House Radio", "Floppy Disko", 7110, 0.944),
      sc(FD + "floppy-disko-jazz-house-mix", "Floppy Disko - Jazz House Mix", "Floppy Disko", 3755, 1.000),
      sc(FD + "floppy-disko-home-sessions-may", "Floppy Disko Studio Mix - May 2026", "Floppy Disko", 3796, 0.912),
      sc(FD + "floppy-disko-studio-mix-nov", "Floppy Disko Studio Mix - Nov 2026", "Floppy Disko", 4257, 1.000),
      sc(FD + "floppy-disko-mix-invites-pelon", "Floppy Disko Mix Invites - Pelon (Disco de Brasil Set)", "Pelon", 1971, 0.367),
      sc(FD + "floppy-family-mix-4-pedro-mcknight", "Floppy Family Mix #4 - Pedro McKnight", "Pedro McKnight", 3409, 0.484),
      sc(FD + "floppy-family-mix-2", "Floppy Family Mix #3 - Evrgrn", "Evrgrn", 3673, 0.427),
      yt("3hfAZaQnkHw", "Funky Fred", "Floppy Disko", 3347, 0.684)
    ] },
    { freq: 91.7, name: "DR. DAK", tag: "Dr. Dak", offset: 1234, items: [
      // OFF-AIR until re-upload (loudness/one-sided, Dec 31): sc(FD + "floppy-studio-mix-dak-episode", "Dr. Dak - Studio Mix Nov '26 - Ep 3", "Dr. Dak", 3921, 1.000)
      sc(FD + "dr-dak-studio-mix-nov-26", "Dr. Dak - Studio Mix Nov '26 - Ep 2", "Dr. Dak", 4221, 1.000),
      // OFF-AIR until re-upload (loudness/one-sided, Dec 31): sc(FD + "dak-studio-mix-neo-soul", "Dak Studio Mix - Neo Soul", "Dr. Dak", 3573, 1.000)
      sc(FD + "dr-dak-deep-house-piano-house-mix-mixing-floppy-disko-hq-ep-1", "Dr. Dak - Deep House & Piano House Mix, Floppy HQ Ep. 1", "Dr. Dak", 3840, 1.000),
      // OFF-AIR until re-upload (loudness/one-sided, Dec 31): sc(FD + "floppy-hq-episode-2", "Dr. Dak - Electronic, House & Disco Mix, Floppy HQ Ep. 2", "Dr. Dak", 3718, 1.000)
      // OFF-AIR until re-upload (loudness/one-sided, Dec 31): sc(FD + "dr-dak-2025-selectinos", "Dr. Dak - 2025 Recap", "Dr. Dak", 4098, 1.000)
      sc(FD + "dr-dak-floppy-x-art-island", "Dr. Dak - Floppy x Art Island @ Skycandy", "Dr. Dak", 3744, 0.733)
    ] },
    { freq: 94.5, name: "AITCHDUB", tag: "Aitchdub", offset: 2718, items: [
      sc("https://soundcloud.com/aitchdub/aitchdub-bday-mix-8-20-26", "Aitchdub Bday Mix 8.20.26", "Aitchdub", 3894, "aitchdub", 0.776),
      sc("https://soundcloud.com/aitchdub/aitchdub-house-set-8-28-26", "Aitchdub House Set 8.28.26", "Aitchdub", 3804, "aitchdub", 1.000),
      sc(FD + "aitchdub-floppy-disko-sxsw", "Aitchdub - Floppy Disko SXSW Showcase, Neon Grotto", "Aitchdub", 4933, 0.596),
      sc(FD + "fete-de-la-musqiue-2026-austin", "Fête de la Musique 2026 - Aitchdub and Dr. Dak", "Aitchdub & Dr. Dak", 6930, 1.000)
    ] },
    { freq: 96.3, name: "HUBBBLE", tag: "Hubbble", offset: 3141, items: [
      sc("https://soundcloud.com/hubbble/mix-hubbble-fue-en-un-jardin", "[MIX] Hubbble - fue en un jardín", "Hubbble", 4818, "Hubbble", 0.596),
      sc("https://soundcloud.com/hubbble/mix-past-saturday-night", "[MIX] Past Saturday Night", "Hubbble", 4634, "Hubbble", 0.708),
      sc(FD + "floppy-family-mix-2-hubbble", "Floppy Family Mix #2 - Hubbble", "Hubbble", 3629, 0.708),
      mc("/davidhuber9083/mix-everythings-alright-kind-of/", "[MIX] Everything's Alright, Kind of...", "Hubbble", 3822, 0.367),
      mc("/davidhuber9083/m-i-x-before-you-slip-into/", "Before You Slip Into... [Groovy House Mix]", "Hubbble", 3714, 0.495),
      sc(FD + "dr-dak-x-hubbble-live-vinyl-set-at-marlow-fall-2025", "Dr. Dak x Hubbble - Live Vinyl Set at Marlow", "Dr. Dak x Hubbble", 3877, 1.000),
      yt("NawqZ7Naxgc", "Live on 37th Street - Hubbble & Dr. Dak (Vinyl Mix)", "Hubbble & Dr. Dak", 3500, 1.000)
    ] },
    { freq: 99.9, name: "LUMONICS", tag: "Lumonics", offset: 1618, items: [
      sc(FD + "lumonics001", "Lumonics - Hypnotic Deep House Sessions @ Floppy Disko HQ", "Lumonics", 5281, 0.513),
      sc("https://soundcloud.com/ph7records/artist-mix-045-lumonics-ft", "PH7 Artist Mix 045 - Lumonics", "Lumonics", 4071, "PH7 Records", 1.000),
      sc(FD + "floppy-disko-family-mix-5-lumonics", "Floppy Disko Family Mix #5 - Lumonics", "Lumonics", 5896, 1.000),
      yt("irrMF3DRgpg", "Deep Steep Series @ Snake Island", "Lumonics", 3601, "Lucid Harmonics", 0.543)
    ] },
    { freq: 101.9, name: "MMUNOZ", tag: "MMUNOZ", offset: 4242, items: [
      sc("https://soundcloud.com/djmmunoz/01-boat-mix", "Disco Pa Pi", "MMUNOZ", 3656, "MMUNOZ", 0.427),
      sc("https://soundcloud.com/djmmunoz/techno-papi", "TECHNO PAPI", "MMUNOZ", 2448, "MMUNOZ", 0.398)
    ] },
    { freq: 104.5, name: "DAN TENDER", tag: "Dan Tender", offset: 5772, items: [
      yt("2NyGMkwgYs8", "You and I DJ Mix", "Dan Tender", 3456, "Dan Tender", 0.610),
      yt("vFtHWfySYbM", "Heal Me DJ Mix", "Dan Tender", 3078, "Dan Tender", 0.700),
      yt("Rsc3nlGTHdw", "Time to Let Go DJ Mix", "Dan Tender", 3164, "Dan Tender", 0.653),
      yt("15JSjct2rqI", "Dan Tender B2B Jaggy P", "Dan Tender B2B Jaggy P", 3930, "Dan Tender", 0.525)
    ] },
    { freq: 107.7, name: "SYNCHROLYST", tag: "Synchrolyst", offset: 8128, offAir: true, items: [
      mc("/synchrolyst/ccon-debut/", "Cosmic Connection '22", "Synchrolyst", 3342, 0.733)
    ] }
  ];
  STATIONS.forEach(s => { s.total = s.items.reduce((a, i) => a + i.duration, 0); });

  /* ---------- Allowed-content sets (prevent out-of-scope playlists/autoplay) ---------- */
  const normPath = u => {
    try { return new URL(u, "https://example.invalid").pathname.replace(/\/+$/, "").toLowerCase(); }
    catch { return String(u || "").replace(/\/+$/, "").toLowerCase(); }
  };
  const ALLOWED_SC = new Set();
  const ALLOWED_YT = new Set();
  const ALLOWED_MC = new Set();
  STATIONS.forEach(s => s.items.forEach(it => {
    if (it.platform === "soundcloud") ALLOWED_SC.add(normPath(it.url));
    if (it.platform === "youtube") ALLOWED_YT.add(it.id);
    if (it.platform === "mixcloud") ALLOWED_MC.add(normPath(it.feed));
  }));

  function isExpectedItem(item, reported) {
    if (!item || !reported) return true;
    if (item.platform === "soundcloud") {
      const p = normPath(reported);
      return p === normPath(item.url) && ALLOWED_SC.has(p);
    }
    if (item.platform === "youtube") {
      return reported === item.id && ALLOWED_YT.has(reported);
    }
    if (item.platform === "mixcloud") {
      const p = normPath(reported);
      return p === normPath(item.feed) && ALLOWED_MC.has(p);
    }
    return true;
  }

  // Fixed epoch: 2026-01-01 00:00:00 CT. Offsets are seconds.
  const EPOCH = Date.UTC(2026, 0, 1, 6, 0, 0);

  /* ---------- Debug clock (?t=) ----------
     ?t=3600   -> pretend the clock is 3600 s ahead
     ?t=-90    -> 90 s behind
     ?t=2026-12-31T23:59:00-06:00 -> pretend "now" is that instant (keeps running) */
  const params = new URLSearchParams(location.search);
  // FLOPPY-20: phones = touch devices or narrow windows (<= 700px). Desktop stays unchanged.
  const NARROW_MQ = matchMedia("(max-width: 700px)");
  const IS_PHONE = IS_TOUCH || IS_MOBILE || NARROW_MQ.matches;
  const PREFER_YT = params.get("prefer") === "yt";
  // Start-at-0 on phones (Carlos, Dec 31): tuning plays the station's current mix from 0:00.
  // ?live=1 forces the mid-mix "always on air" behavior on phones; ?start0=1 forces start-at-0 on desktop.
  const START_AT_ZERO = params.get("live") === "1" ? false : params.get("start0") === "1" ? true : IS_PHONE;

  // Preview override for this page visit only: ?onair=synchrolyst or ?onair=all.
  // The station definitions above remain off air by default; nothing is stored.
  const onAirPreview = params.get("onair");
  if (onAirPreview === "synchrolyst" || onAirPreview === "all") {
    STATIONS.forEach(s => {
      if (s.offAir && (onAirPreview === "all" || s.name === "SYNCHROLYST")) s.offAir = false;
    });
  }
  let clockShift = 0;
  (function parseT() {
    const t = params.get("t");
    if (!t) return;
    if (/^[+-]?\d+(\.\d+)?$/.test(t)) { clockShift = Number(t) * 1000; return; }
    const abs = Date.parse(t);
    if (!isNaN(abs)) clockShift = abs - Date.now();
  })();
  const now = () => Date.now() + clockShift;

  function livePosition(stationIndex, atMs) {
    const s = STATIONS[stationIndex];
    const t = (atMs == null ? now() : atMs);
    let pos = ((t - EPOCH) / 1000 - s.offset) % s.total;
    if (pos < 0) pos += s.total;
    let acc = 0;
    for (let i = 0; i < s.items.length; i++) {
      if (pos < acc + s.items[i].duration) return { station: stationIndex, item: i, offset: pos - acc, pos, total: s.total, source: "live" };
      acc += s.items[i].duration;
    }
    return { station: stationIndex, item: 0, offset: 0, pos: 0, total: s.total, source: "live" };
  }

  /* ---------- Per-listener station memory (memory + sessionStorage) ---------- */
  let stationMemory = {};
  (function loadMemory() {
    try {
      const raw = sessionStorage.getItem(MEMORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") stationMemory = parsed;
      }
    } catch {}
  })();
  function persistMemory() {
    try { sessionStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(stationMemory)); } catch {}
  }
  function saveStationMemory(stIdx, itemIdx, posSec) {
    const s = STATIONS[stIdx];
    if (!s || s.offAir) return;
    stationMemory[stIdx] = {
      item: ((itemIdx % s.items.length) + s.items.length) % s.items.length,
      pos: Math.max(0, Number(posSec) || 0),
      leftAt: now()
    };
    persistMemory();
  }
  function clearStationMemory(stIdx) {
    if (stIdx == null) stationMemory = {};
    else delete stationMemory[stIdx];
    persistMemory();
  }
  function resolveStationPosition(stIdx, atMs) {
    const s = STATIONS[stIdx];
    const t = (atMs == null ? now() : atMs);
    const mem = stationMemory[stIdx];
    if (mem && typeof mem.leftAt === "number") {
      const awayMs = t - mem.leftAt;
      if (awayMs >= 0 && awayMs < STATION_MEMORY_MS) {
        let idx = ((mem.item % s.items.length) + s.items.length) % s.items.length;
        let rem = Math.max(0, (Number(mem.pos) || 0) + awayMs / 1000);
        // Roll forward into subsequent mixes if time passed crossed the end of the mix.
        rem = rem % s.total;
        while (rem >= s.items[idx].duration) {
          rem -= s.items[idx].duration;
          idx = (idx + 1) % s.items.length;
        }
        return { station: stIdx, item: idx, offset: rem, total: s.total, source: "memory" };
      }
      // Expired or clock moved backwards: drop memory and return to shared live clock.
      delete stationMemory[stIdx];
      persistMemory();
    }
    return livePosition(stIdx, t);
  }

  // On phones in start-at-0 mode, a fresh tune begins at 0:00; only a recent station memory resumes mid-mix.
  function phoneOffset(rp) {
    if (!rp) return 0;
    return START_AT_ZERO && rp.source !== "memory" ? 0 : rp.offset;
  }

  function nextOnAirStation(fromIdx, dir) {
    const step = dir < 0 ? -1 : 1;
    for (let k = 1; k <= STATIONS.length; k++) {
      const idx = (fromIdx + step * k + STATIONS.length) % STATIONS.length;
      if (!STATIONS[idx].offAir) return idx;
    }
    return fromIdx;
  }

  /* ---------- Elements ---------- */
  const radio = $("#radio");
  const powerBtn = $("#rd-power"), liveEl = $("#rd-live"), clockEl = $("#rd-clock");
  const freqEl = $("#rd-freq"), stationEl = $("#rd-station"), titleEl = $("#rd-title"), artistEl = $("#rd-artist");
  const barEl = $("#rd-bar"), elapsedEl = $("#rd-elapsed"), remainEl = $("#rd-remain"), snowEl = $("#rd-snow");
  const dial = $("#rd-dial"), scaleEl = $("#rd-scale");
  const prevBtn = $("#rd-prev"), nextBtn = $("#rd-next"), presetsEl = $("#rd-presets");
  const statusEl = $("#rd-status"), errorEl = $("#rd-error");
  const sourceSection = $("#rd-source") || $(".rd-source");
  const framesEl = $("#rd-frames"), sourceName = $("#rd-source-name"), mixLink = $("#rd-mixlink");
  const slots = { soundcloud: $("#rd-slot-soundcloud"), youtube: $("#rd-slot-youtube"), mixcloud: $("#rd-slot-mixcloud") };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

  let state = "off";          // off | loading | playing | tuning | paused | off-air | dragging
  let station = 0;            // committed station
  let dialPos = 0;            // needle position (may be fractional while dragging)
  let current = null;         // { station, item, platform, targetOffset, startedAt }
  let tuneToken = 0, loadToken = 0;
  let muted = false;
  let lastReport = { pos: 0, at: 0 };
  let failures = 0;
  let lastScopeCheckAt = 0;
  const log = [];

  function setState(s) {
    state = s; radio.dataset.state = s;
    if (startUI.ready) syncStartUI();
  }
  function note(ev, data) { log.push(Object.assign({ ev, t: Math.round(performance.now()) }, data || {})); if (log.length > 300) log.shift(); }
  const fmt = sec => { sec = Math.max(0, Math.floor(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };

  function estimatedCurrentPos() {
    if (!current) return 0;
    const base = lastReport.at ? lastReport.pos + (state === "playing" ? (performance.now() - lastReport.at) / 1000 : 0) : (current.targetOffset || 0);
    return Math.max(0, base);
  }
  function snapshotCurrentStation() {
    if (!current || STATIONS[current.station].offAir) return;
    if (state === "playing" || state === "paused" || state === "loading") {
      saveStationMemory(current.station, current.item, estimatedCurrentPos());
    }
  }

  /* ---------- Presets ---------- */
  STATIONS.forEach((s, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "rd-preset" + (s.offAir ? " is-off-air" : "");
    b.dataset.station = i;
    b.setAttribute("aria-pressed", i === 0 && !s.offAir ? "true" : "false");
    if (s.offAir) b.setAttribute("aria-disabled", "true");
    const f = document.createElement("b"); f.textContent = s.freq.toFixed(1);
    const n = document.createElement("span"); n.textContent = s.name;
    b.append(f, n);
    if (s.offAir) {
      const oa = document.createElement("small"); oa.textContent = "OFF AIR";
      b.append(oa);
      b.setAttribute("aria-label", "Preset " + s.freq.toFixed(1) + " FM, " + s.name + ", off air");
    } else {
      b.setAttribute("aria-label", "Preset " + s.freq.toFixed(1) + " FM, " + s.name);
    }
    b.addEventListener("click", () => {
      if (s.offAir) {
        statusEl.textContent = s.freq.toFixed(1) + " " + s.name + " — OFF AIR.";
        return;
      }
      requestStation(i);
    });
    presetsEl.append(b);
  });

  /* ---------- Dial drawing ---------- */
  const FMIN = 87.5, FMAX = 108.5;
  function freqAt(p) {
    const i = Math.max(0, Math.min(STATIONS.length - 1, p));
    const lo = Math.floor(i), hi = Math.ceil(i);
    return STATIONS[lo].freq + (STATIONS[hi].freq - STATIONS[lo].freq) * (i - lo);
  }
  function drawDial() {
    const w = Math.max(24, Math.floor(dial.clientWidth / charWidth()) - 2);
    const x = f => Math.round((f - FMIN) / (FMAX - FMIN) * (w - 1));
    const labels = Array(w).fill(" "), ticks = Array(w).fill("─"), marks = Array(w).fill(" ");
    const offCols = new Set();
    for (let f = 88; f <= 108; f += 2) {
      const c = x(f); const s = String(f);
      const start = Math.max(0, Math.min(w - s.length, c - Math.floor(s.length / 2)));
      for (let k = 0; k < s.length; k++) labels[start + k] = s[k];
      ticks[c] = "┬";
    }
    STATIONS.forEach(s => { const c = x(s.freq); marks[c] = s.offAir ? "▽" : "▼"; if (s.offAir) offCols.add(c); });
    const needle = Array(w).fill(" "); needle[x(freqAt(dialPos))] = "▲";
    scaleEl.innerHTML = "";
    scaleEl.append(labels.join("") + "\n");
    const tickLine = document.createElement("span"); tickLine.textContent = ticks.join("") + "\n";
    const markWrap = document.createElement("span");
    let run = "", runOff = false;
    const flush = () => {
      if (!run) return;
      const sp = document.createElement("span");
      sp.className = runOff ? "tick-off" : "tick-st";
      sp.textContent = run;
      markWrap.append(sp);
      run = "";
    };
    for (let c = 0; c < w; c++) {
      const isOff = offCols.has(c);
      if (run && isOff !== runOff) flush();
      runOff = isOff;
      run += marks[c];
    }
    flush();
    markWrap.append("\n");
    const needleLine = document.createElement("span"); needleLine.className = "needle"; needleLine.textContent = needle.join("");
    scaleEl.append(tickLine, markWrap, needleLine);
  }
  let cw = 0;
  function charWidth() {
    if (cw) return cw;
    const probe = document.createElement("span"); probe.textContent = "0000000000"; probe.style.visibility = "hidden";
    scaleEl.append(probe); cw = probe.getBoundingClientRect().width / 10 || 8; probe.remove(); return cw;
  }
  new ResizeObserver(() => { cw = 0; snowCw = 0; drawDial(); }).observe(dial);

  function showDialReadout() {
    const near = Math.round(dialPos);
    const st = STATIONS[near];
    freqEl.textContent = freqAt(dialPos).toFixed(1);
    if (state === "tuning" || dragging) {
      const onStation = Math.abs(dialPos - near) < 0.08;
      stationEl.textContent = onStation ? (st.offAir ? st.name + " — OFF AIR" : st.name) : "· · · tuning · · ·";
    }
    dial.setAttribute("aria-valuenow", String(near));
    dial.setAttribute("aria-valuetext", freqAt(dialPos).toFixed(1) + " FM, " + (Math.abs(dialPos - near) < 0.08 ? (st.name + (st.offAir ? ", off air" : "")) : "between stations"));
    [...presetsEl.children].forEach((b, i) => b.setAttribute("aria-pressed", i === station && state !== "off" && !STATIONS[i].offAir ? "true" : "false"));
  }

  /* ---------- Holding static (Web Audio, generated, varied) ----------
     Stays alive while tuning/loading until the stream reports real progress, then crossfades out.
     Drifting bandpass filter + gentle volume swells + occasional crackle + faint detuned carrier.
     Hard-capped at HOLD_STATIC_MAX_MS, respects mute, and stops when the tab is hidden. */
  let actx = null, noiseBuf = null, crackleBuf = null;
  function audio() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
      const sr = actx.sampleRate;
      // 3 s pink-ish noise buffer (warmer radio hiss than raw white noise)
      const len = sr * 3;
      noiseBuf = actx.createBuffer(1, len, sr);
      const d = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.03;
        b1 = 0.985 * b1 + w * 0.08;
        b2 = 0.950 * b2 + w * 0.18;
        d[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.45) * 0.75));
      }
      // 0.12 s crackle impulse buffer
      const clen = Math.floor(sr * 0.12);
      crackleBuf = actx.createBuffer(1, clen, sr);
      const cd = crackleBuf.getChannelData(0);
      for (let i = 0; i < clen; i++) {
        cd[i] = (Math.random() < 0.035 ? (Math.random() * 2 - 1) : 0) * (1 - i / clen);
      }
    }
    if (actx.state !== "running") actx.resume().catch(() => {});
    return actx;
  }

  let holding = null; // { stop, fadeOut, capTimer, modTimer, startedAt, nodes }
  const fadingStatics = new Set();
  function startHoldingStatic(opts) {
    const o = opts || {};
    const maxMs = o.maxMs == null ? HOLD_STATIC_MAX_MS : o.maxMs;
    const onCap = o.onCap || null;
    stopStatic();
    const c = audio();
    if (!c || muted || document.hidden) {
      note("static-hold", { audible: false, maxMs });
      if (maxMs > 0 && onCap) {
        const capTimer = setTimeout(() => { holding = null; onCap(); }, maxMs);
        holding = { startedAt: performance.now(), capTimer, modTimer: 0, stop: () => { clearTimeout(capTimer); holding = null; }, fadeOut: () => { clearTimeout(capTimer); holding = null; } };
      }
      return;
    }

    const t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.setValueAtTime(1400, t); bp.Q.setValueAtTime(0.9, t);
    const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.setValueAtTime(320, t);

    // Slow LFO drifting bandpass cutoff (~900..3100 Hz)
    const fLfo = c.createOscillator(); fLfo.type = "sine"; fLfo.frequency.setValueAtTime(0.32 + Math.random() * 0.25, t);
    const fDepth = c.createGain(); fDepth.gain.setValueAtTime(950, t);
    fLfo.connect(fDepth); fDepth.connect(bp.frequency);

    // Gentle volume swell LFO (~0.24..0.34)
    const swell = c.createGain(); swell.gain.setValueAtTime(0.28, t);
    const gLfo = c.createOscillator(); gLfo.type = "sine"; gLfo.frequency.setValueAtTime(0.55 + Math.random() * 0.3, t);
    const gDepth = c.createGain(); gDepth.gain.setValueAtTime(0.06, t);
    gLfo.connect(gDepth); gDepth.connect(swell.gain);

    // Faint detuned carrier whistle (drifts gently like tuning past a weak station)
    const carrier = c.createOscillator(); carrier.type = "sine"; carrier.frequency.setValueAtTime(1150 + Math.random() * 700, t);
    const carrierGain = c.createGain(); carrierGain.gain.setValueAtTime(0.0001, t);

    // Master static gain for clean fade-in & crossfade-out
    const master = c.createGain();
    master.gain.setValueAtTime(0.0001, t);
    master.gain.exponentialRampToValueAtTime(1.0, t + 0.05);

    src.connect(bp); bp.connect(hp); hp.connect(swell); swell.connect(master);
    carrier.connect(carrierGain); carrierGain.connect(master);
    master.connect(c.destination);

    src.start(t); fLfo.start(t); gLfo.start(t); carrier.start(t);

    // Periodic crackle / squelch / carrier drift while holding
    const modTimer = setInterval(() => {
      if (!holding || muted || document.hidden || c.state !== "running") return;
      const nowT = c.currentTime;
      // Occasional bandpass squelch sweep
      if (Math.random() < 0.45) {
        const targetF = 850 + Math.random() * 2900;
        bp.frequency.setTargetAtTime(targetF, nowT, 0.18);
        bp.Q.setTargetAtTime(0.6 + Math.random() * 1.6, nowT, 0.15);
      }
      // Occasional faint detuned carrier blip
      if (Math.random() < 0.35) {
        carrier.frequency.setTargetAtTime(950 + Math.random() * 1300, nowT, 0.25);
        carrierGain.gain.setTargetAtTime(0.014 + Math.random() * 0.014, nowT, 0.08);
        carrierGain.gain.setTargetAtTime(0.0001, nowT + 0.35, 0.12);
      }
      // Occasional crackle pop
      if (Math.random() < 0.55 && crackleBuf) {
        const cs = c.createBufferSource(); cs.buffer = crackleBuf;
        const cg = c.createGain(); cg.gain.setValueAtTime(0.18 + Math.random() * 0.16, nowT);
        cs.connect(cg); cg.connect(master);
        cs.start(nowT);
      }
    }, 450);

    const teardown = () => {
      clearInterval(modTimer);
      clearTimeout(capTimer);
      [src, fLfo, gLfo, carrier].forEach(n => { try { n.stop(); } catch {} try { n.disconnect(); } catch {} });
      [bp, hp, fDepth, swell, gDepth, carrierGain, master].forEach(n => { try { n.disconnect(); } catch {} });
    };

    let stopped = false;
    let fadeTimer = 0, tornDown = false;
    const began = performance.now();
    const finish = () => {
      if (tornDown) return; tornDown = true;
      clearTimeout(fadeTimer);
      fadingStatics.delete(entry);
      teardown();
      note("static-gone", { durationMs: Math.round(performance.now() - began) });
    };
    const stopNow = () => {
      if (holding === entry) holding = null;
      stopped = true;
      finish();
    };
    const fadeOut = (fadeSec = 0.28) => {
      if (stopped) return; stopped = true;
      if (holding === entry) holding = null;
      clearInterval(modTimer);
      clearTimeout(capTimer);
      fadingStatics.add(entry);
      try {
        const ft = c.currentTime;
        const level = master.gain.value;
        master.gain.cancelScheduledValues(ft);
        const curve = new Float32Array(32);
        for (let i = 0; i < curve.length; i++) curve[i] = level * Math.cos((i / (curve.length - 1)) * Math.PI / 2);
        master.gain.setValueCurveAtTime(curve, ft, fadeSec);
        note("static-fade", { afterMs: Math.round(performance.now() - began), fadeMs: Math.round(fadeSec * 1000) });
        fadeTimer = setTimeout(finish, Math.round((fadeSec + 0.02) * 1000));
      } catch { finish(); }
    };
    const entry = { startedAt: began, stop: stopNow, fadeOut: fadeOut };

    const capTimer = maxMs > 0 ? setTimeout(() => {
      fadeOut(0.25);
      note("static-cap", { maxMs });
      if (onCap) onCap();
    }, maxMs) : 0;

    holding = entry;
    note("static-hold", { audible: true, maxMs });
  }
  function fadeOutStatic(fadeSec) { if (holding) holding.fadeOut(fadeSec); }
  function stopStatic() { if (holding) holding.stop(); [...fadingStatics].forEach(f => f.stop()); }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { stopStatic(); if (blend) completeBlend(); }
  });

  /* ---------- Per-mix volume trims ----------
     Each item's gain (0-1) scales every target volume sent to its player, including the blend ramp,
     so louder mixes are turned down to the target loudness. Mute and loading silence stay at 0. */
  const GAIN_FLOOR = 0.05;
  function itemGain(item) {
    const g = item && Number.isFinite(item.gain) ? item.gain : 1;
    return Math.max(GAIN_FLOOR, Math.min(1, g));
  }

  /* ---------- Blend: music rises from silence while static fades ---------- */
  let blend = null;
  function cancelBlend() {
    if (!blend) return;
    clearInterval(blend.timer);
    blend = null;
  }
  function setAdapterLevel(platform, level) {
    const a = adapters[platform];
    try { return !!(a && a.setLevel && a.setLevel(muted ? 0 : level)); }
    catch { return false; }
  }
  function completeBlend() {
    if (!blend) return;
    const b = blend;
    cancelBlend();
    if (b.token === loadToken) setAdapterLevel(b.platform, 1);
    note("blend-end", { platform: b.platform, muted });
  }
  function startBlend(platform, token) {
    cancelBlend();
    if (muted) {
      setAdapterLevel(platform, 0);
      stopStatic();
      note("blend-skipped", { platform, reason: "muted" });
      return;
    }
    const elapsed = holding ? performance.now() - holding.startedAt : BLEND_MS;
    // A prewarmed station that was ready almost at once gets the quickest blend.
    const duration = elapsed < 500 ? 600 : BLEND_MS;
    const canRamp = setAdapterLevel(platform, 0);
    fadeOutStatic(duration / 1000);
    snowStop();
    note("blend-start", { platform, durationMs: duration, volumeRamp: canRamp });
    if (!canRamp) return;
    blend = { platform, token, start: performance.now(), duration, timer: 0 };
    const b = blend;
    b.timer = setInterval(() => {
      if (blend !== b) return;
      if (token !== loadToken || state === "off") { cancelBlend(); return; }
      if (muted) { cancelBlend(); setAdapterLevel(platform, 0); return; }
      const k = Math.min(1, (performance.now() - b.start) / b.duration);
      if (k >= 1) { completeBlend(); return; }
      setAdapterLevel(platform, Math.sin(k * Math.PI / 2));
    }, 70);
  }

  /* ---------- Snow ---------- */
  let snowTimer = 0, snowCw = 0;
  const SNOW = "░▒▓█▓▒░ ▒▓░█ ▓░▒";
  function snowCharWidth() {
    if (snowCw) return snowCw;
    const probe = document.createElement("span");
    probe.textContent = "██████████";
    probe.style.visibility = "hidden";
    probe.style.position = "absolute";
    snowEl.append(probe);
    snowCw = probe.getBoundingClientRect().width / 10 || 8;
    probe.remove();
    return snowCw;
  }
  // FLOPPY-20: on phones draw snow on a canvas at a low frame rate instead of rebuilding the <pre> text.
  let snowCanvas = null, snowOn = false;
  const SNOW_COLORS = ["#050008", "#3a3326", "#6f6550", "#a89a78", "#d8ccaa", "#f2e8c8", "#b9a6e0"];
  function snowCanvasFrame() {
    if (!snowCanvas) {
      snowCanvas = document.createElement("canvas");
      snowCanvas.className = "rd-snow-canvas";
      snowEl.textContent = "";
      snowEl.append(snowCanvas);
    }
    const w = Math.max(1, snowEl.clientWidth), h = Math.max(1, snowEl.clientHeight);
    const cw = 7, ch = 7; // chunky DOS pixels
    const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
    if (snowCanvas.width !== cols || snowCanvas.height !== rows) { snowCanvas.width = cols; snowCanvas.height = rows; }
    const ctx = snowCanvas.getContext("2d");
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      ctx.fillStyle = SNOW_COLORS[Math.floor(Math.random() * SNOW_COLORS.length)];
      ctx.fillRect(c, r, 1, 1);
    }
  }
  function snowPaused() {
    // Collapsed panel hides the screen, hidden tabs and reduced motion don't need animation.
    return document.hidden || reduceMotion.matches || (radio.classList.contains("is-compact") && radio.classList.contains("is-collapsed"));
  }
  function snowFrame() {
    if (IS_PHONE) { snowCanvasFrame(); return; }
    const cwNow = snowCharWidth();
    const cols = Math.max(1, Math.ceil(snowEl.clientWidth / cwNow));
    const rows = Math.ceil(snowEl.clientHeight / 14);
    let out = "";
    for (let r = 0; r < rows; r++) { let line = ""; for (let c = 0; c < cols; c++) line += SNOW[Math.floor(Math.random() * SNOW.length)]; out += line + "\n"; }
    snowEl.textContent = out;
  }
  function snowRun() {
    clearInterval(snowTimer); snowTimer = 0;
    if (!snowOn || snowPaused()) return;
    snowTimer = setInterval(snowFrame, IS_PHONE ? 250 : 80); // ~4 fps on phones
  }
  function snowStart() {
    snowOn = true;
    snowEl.hidden = false; snowFrame();
    snowRun();
  }
  function snowStop() { snowOn = false; clearInterval(snowTimer); snowTimer = 0; snowEl.hidden = true; }
  document.addEventListener("visibilitychange", () => {
    if (!snowOn) return;
    if (document.hidden) { clearInterval(snowTimer); snowTimer = 0; }
    else { snowFrame(); snowRun(); }
  });

  /* ---------- Players ---------- */
  const scripts = {};
  function loadScript(src) {
    if (scripts[src]) return scripts[src];
    scripts[src] = new Promise((resolve, reject) => {
      const s = document.createElement("script"); s.src = src; s.async = true;
      s.onload = resolve; s.onerror = () => { delete scripts[src]; reject(new Error("script " + src)); };
      document.head.append(s);
    });
    return scripts[src];
  }
  // FLOPPY-20: on phones keep ONE persistent SoundCloud (and Mixcloud) iframe for the session.
  // iOS tends to keep a media element unlocked once a real tap happened inside that frame, so mixes
  // are switched with widget.load() in the same iframe instead of creating a new one.
  const KEEP_FRAMES = IS_PHONE;
  function makeFrame(slot, src, attrs) {
    const existing = KEEP_FRAMES ? slot.querySelector("iframe") : null;
    if (existing) return existing;
    slot.innerHTML = "";
    const f = document.createElement("iframe");
    f.src = src; f.setAttribute("frameborder", "no"); f.setAttribute("scrolling", "no");
    Object.entries(attrs || {}).forEach(([k, v]) => f.setAttribute(k, v));
    slot.append(f); return f;
  }
  function showSlot(platform) {
    Object.entries(slots).forEach(([k, el]) => el.classList.toggle("is-active", k === platform));
    framesEl.classList.toggle("has-source", !!platform);
  }
  function setAutoplayHint(show) {
    if (sourceSection) sourceSection.classList.toggle("needs-tap", !!show);
    if (startUI.ready) {
      const entering = !!show && !startUI.blocked;
      startUI.blocked = !!show;
      if (!show) restoreDirect();
      syncStartUI();
      if (entering && startUI.blocked && !startPanelHidden()) {
        const r = document.getElementById("rd-start").getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) {
          document.getElementById("rd-start").scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth", block: "center" });
        }
      }
    }
  }
  function startPanelHidden() { const el = document.getElementById("rd-start"); return !el || el.hidden; }

  function scUrl(trackUrl, autoPlay) {
    return "https://w.soundcloud.com/player/?url=" + encodeURIComponent(trackUrl) +
      "&auto_play=" + (autoPlay ? "true" : "false") +
      "&visual=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&buying=false&sharing=false&download=false";
  }

  function handleOutOfScope(platform, got, expected) {
    note("out-of-scope", { platform, got, expected });
    pauseAll();
    if (!current || state === "off") return;
    const s = STATIONS[current.station];
    const nextItem = (current.item + 1) % s.items.length;
    errorEl.hidden = false;
    errorEl.textContent = "OUT OF BAND: skipped unrelated track. Moving to " + s.items[nextItem].title + ".";
    saveStationMemory(current.station, nextItem, 0);
    playStation(current.station, { forcedItem: nextItem, forcedOffset: 0, keepStatic: true });
  }

  // Each adapter: load(item, offsetSec, token) -> resolves when playing at (about) the offset and advancing.
  const adapters = {
    soundcloud: {
      widget: null, frame: null, ready: null, isReady: false, loadedUrl: null, binds: [], gain: 1,
      reset() {
        if (KEEP_FRAMES && this.frame && this.frame.isConnected && this.widget && this.isReady && window.SC) {
          // Keep the unlocked iframe and its widget; the next load() switches tracks with widget.load().
          this.loadedUrl = null;
          note("sc-keep-frame");
          return;
        }
        this.ready = null; this.widget = null; this.isReady = false; this.loadedUrl = null;
        if (KEEP_FRAMES && this.frame && this.frame.isConnected) { note("sc-keep-frame-not-ready"); return; }
        this.frame = null;
        slots.soundcloud.innerHTML = "";
      },
      init(initialItem) {
        if (this.ready) return this.ready;
        const firstUrl = (initialItem && initialItem.url) || STATIONS[0].items[0].url;
        this.loadedUrl = firstUrl;
        this.isReady = false;
        this.frame = makeFrame(slots.soundcloud, scUrl(firstUrl, false), {
          allow: "autoplay; encrypted-media", title: "SoundCloud player"
        });
        this.ready = loadScript("https://w.soundcloud.com/player/api.js").then(() => new Promise((resolve, reject) => {
          let done = false;
          const initTimer = setTimeout(() => { if (!done) { done = true; reject(new Error("soundcloud init timeout")); } }, INIT_TIMEOUT_MS);
          this.widget = SC.Widget(this.frame);
          this.widget.bind(SC.Widget.Events.READY, () => {
            if (done) return;
            done = true; clearTimeout(initTimer);
            this.isReady = true;
            this.binds.forEach(([ev, cb]) => this.widget.bind(SC.Widget.Events[ev], cb));
            this.listenForDirectPlay();
            resolve();
          });
        }));
        // Script blocked or init timed out: mark handled, allow a clean retry later.
        this.ready.catch(() => { this.reset(); });
        return this.ready;
      },
      // SoundCloud only posts PLAY events after the parent subscribes to them.
      listenForDirectPlay() {
        if (!IS_TOUCH || !this.widget || !this.isReady || !window.SC) return;
        try {
          this.frame.contentWindow.postMessage(JSON.stringify({ method: "addEventListener", value: "play" }), "https://w.soundcloud.com");
        } catch (e) {}
      },
      // Fast synchronous play inside user click when prewarmed with the exact mix!
      canSyncPlay(item) { return !!(this.isReady && this.widget && this.loadedUrl === item.url); },
      load(item, offset, token) {
        this.gain = itemGain(item);
        const fast = this.canSyncPlay(item);
        // Kick play synchronously inside the user tap gesture when already prewarmed
        if (fast) {
          try { this.widget.setVolume(0); this.widget.play(); } catch (e) {}
        }
        const startPromise = fast ? Promise.resolve() : this.init(item);
        return startPromise.then(() => new Promise((resolve, reject) => {
          const w = this.widget, E = SC.Widget.Events;
          if (!w) return reject(new Error("soundcloud unavailable"));
          let playing = false, seekSent = false, tries = 0, settled = false, hintTimer = 0, prevPos = null, lastSeekAt = performance.now();
          let timer = 0;
          const cleanup = () => {
            w.unbind(E.PLAY); w.unbind(E.ERROR); w.unbind(E.PLAY_PROGRESS);
            if (this.widget === w) this.listenForDirectPlay();
            clearTimeout(timer); clearTimeout(hintTimer);
          };
          const onTimeout = () => {
            if (settled) return;
            if (IS_PHONE && !playing && token === loadToken) {
              // Never silently time out on phones: keep waiting and show the tap target.
              note("sc-timeout-wait-tap");
              fadeOutStatic(0.25);
              snowStop();
              setAutoplayHint(true);
              statusEl.textContent = "SoundCloud needs a tap — tap the big SoundCloud play button to start.";
              timer = setTimeout(onTimeout, LOAD_TIMEOUT_MS);
              return;
            }
            settled = true; cleanup(); reject(new Error("timeout"));
          };
          timer = setTimeout(onTimeout, LOAD_TIMEOUT_MS);
          const verify = () => w.getPosition(p => {
            if (settled) return;
            if (token !== loadToken) { settled = true; cleanup(); resolve(false); return; }
            const want = targetOffsetFor(item) * 1000;
            const noReseek = !!(current && current.startAtZero);
            if (!noReseek && Math.abs(p - want) > 6000 && tries < 3) {
              prevPos = null;
              if (performance.now() - lastSeekAt > 1500) { tries++; lastSeekAt = performance.now(); w.seekTo(Math.round(want)); }
              setTimeout(verify, 150); return;
            }
            if (prevPos == null || p <= prevPos + 20) {
              if (prevPos == null || p < prevPos) prevPos = p;
              setTimeout(verify, 100); return;
            }
            note("sc-position", { pos: Math.round(p), want: Math.round(want) });
            // Guard: verify SoundCloud is playing our track, not a related track
            w.getCurrentSound(sound => {
              if (settled) return;
              if (sound && sound.permalink_url && !isExpectedItem(item, sound.permalink_url)) {
                settled = true; cleanup();
                handleOutOfScope("soundcloud", sound.permalink_url, item.url);
                resolve(false); return;
              }
              settled = true; cleanup(); setAutoplayHint(false);
              lastReport = { pos: p / 1000, at: performance.now() };
              resolve({ pos: p / 1000, want: want / 1000 });
            });
          });
          w.bind(E.ERROR, () => { if (!settled) { settled = true; cleanup(); reject(new Error("soundcloud error")); } });
          const onPlayStart = () => {
            if (playing || settled) return; playing = true;
            setAutoplayHint(false);
            clearTimeout(hintTimer);
            // Restart load timer once playback actually begins so seeking/buffering has a clean window
            clearTimeout(timer);
            timer = setTimeout(onTimeout, LOAD_TIMEOUT_MS);
            if (!seekSent) {
              seekSent = true;
              const targetMs = Math.round(targetOffsetFor(item) * 1000);
              if (targetMs > 1000 && !(current && current.startAtZero)) w.seekTo(targetMs);
              lastSeekAt = performance.now();
              setTimeout(verify, 100);
            }
          };
          w.bind(E.PLAY, onPlayStart);
          const directStarted = !!this.directStarted;
          this.directStarted = false;
          const kickPlay = () => {
            if (token !== loadToken) return;
            w.setVolume(0);
            w.play();
            if (directStarted) { onPlayStart(); return; }
            hintTimer = setTimeout(() => {
              if (!playing && !settled && token === loadToken) {
                w.isPaused(paused => {
                  if (paused && !settled && token === loadToken) {
                    // Browser blocked cross-origin autoplay (common on iOS Safari): wait for user tap instead of falsely skipping with SECTOR NOT FOUND.
                    clearTimeout(timer);
                    fadeOutStatic(0.25);
                    setAutoplayHint(true);
                    statusEl.textContent = "Browser paused audio — tap Play in SoundCloud in the TAP TO PLAY panel to start.";
                  }
                });
              }
            }, 3500);
          };
          if (this.loadedUrl === item.url && this.isReady) {
            kickPlay();
          } else {
            this.loadedUrl = item.url;
            w.setVolume(0);
            w.load(item.url, {
              auto_play: true, show_teaser: false, visual: false, hide_related: true,
              show_comments: false, show_user: true, show_reposts: false, buying: false,
              sharing: false, download: false,
              callback: () => {
                // Re-attach persistent binds (FINISH) after widget reload
                this.binds.forEach(([ev, cb]) => w.bind(E[ev], cb));
                if (this.widget === w) this.listenForDirectPlay();
                kickPlay();
              }
            });
          }
        }));
      },
      checkScope(item) {
        if (!this.widget || !item) return;
        this.widget.getCurrentSound(sound => {
          if (sound && sound.permalink_url && !isExpectedItem(item, sound.permalink_url)) {
            handleOutOfScope("soundcloud", sound.permalink_url, item.url);
          }
        });
      },
      pause() { if (this.widget) this.widget.pause(); },
      play() { if (this.widget) { this.widget.setVolume(muted ? 0 : (state === "loading" ? 0 : Math.round(100 * this.gain))); this.widget.play(); } },
      setLevel(level) { if (!this.widget || !this.isReady || typeof this.widget.setVolume !== "function") return false; this.widget.setVolume(Math.round(level * 100 * this.gain)); return true; },
      seek(sec) { if (this.widget) this.widget.seekTo(Math.round(sec * 1000)); },
      setMuted(m) { if (this.widget) this.widget.setVolume(m || state === "loading" ? 0 : Math.round(100 * this.gain)); },
      position(cb) { if (this.widget && this.isReady) this.widget.getPosition(p => cb(p / 1000)); else cb(null); },
      duration(cb) { if (this.widget && this.isReady) this.widget.getDuration(d => cb(d / 1000)); else cb(null); },
      _on(ev, cb) { this.binds.push([ev, cb]); if (this.widget && this.isReady && window.SC) this.widget.bind(SC.Widget.Events[ev], cb); },
      onEnd(cb) { this._on("FINISH", () => { this.pause(); cb(); }); },
      onPause(cb) { this._on("PAUSE", cb); },
      onPlay(cb) { this._on("PLAY", cb); }
    },
    youtube: {
      player: null, ready: null, isReady: false, loadedId: null, endCb: null, stateCb: null, errCb: null, expectedItem: null, gain: 1,
      reset() {
        clearTimeout(this.prebufferTimer);
        this.prebuffering = false;
        this.gestureUnlocked = false;
        try { if (this.player && this.player.destroy) this.player.destroy(); } catch (e) {}
        this.player = null; this.ready = null; this.isReady = false; this.loadedId = null; this.stateCb = null; this.errCb = null;
        slots.youtube.innerHTML = "";
      },
      init(initialItem) {
        if (this.ready) return this.ready;
        const firstId = (initialItem && initialItem.id) || STATIONS[6].items[0].id;
        this.loadedId = firstId;
        this.isReady = false;
        const holder = document.createElement("div"); slots.youtube.append(holder);
        this.ready = loadScript("https://www.youtube.com/iframe_api").then(() => new Promise((resolve, reject) => {
          let initDone = false;
          const initTimer = setTimeout(() => { if (!initDone) { initDone = true; reject(new Error("youtube init timeout")); } }, INIT_TIMEOUT_MS);
          const make = () => {
            const small = IS_MOBILE || matchMedia("(max-width: 560px)").matches;
            const rp0 = state === "off" && !STATIONS[station].offAir ? resolveStationPosition(station) : null;
            const startAt = rp0 && STATIONS[station].items[rp0.item].id === firstId ? Math.max(0, Math.floor(phoneOffset(rp0))) : 0;
            this.player = new YT.Player(holder, {
              width: small ? 200 : 320, height: small ? 113 : 200, videoId: firstId,
              playerVars: Object.assign({ playsinline: 1, rel: 0, autoplay: 1, mute: 1, origin: location.origin }, startAt > 1 ? { start: startAt } : {}),
              events: {
                onReady: () => {
                  if (initDone) return;
                  initDone = true; clearTimeout(initTimer);
                  const ifr = this.player.getIframe();
                  if (ifr) { ifr.title = "YouTube player"; ifr.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture"); }
                  this.isReady = true;
                  this.player.mute();
                  this.player.setVolume(0);
                  if (small && this.player.setSize) this.player.setSize(200, 113);
                  if (state === "off") this.prebuffer();
                  resolve();
                },
                onAutoplayBlocked: () => {
                  note("yt-autoplay-blocked");
                  if (state === "loading" && current && current.platform === "youtube") {
                    setAutoplayHint(true);
                    statusEl.textContent = "Browser paused audio — open the TAP TO PLAY panel above to start YouTube.";
                  }
                },
                onStateChange: e => {
                  // Guard against YouTube loading any out-of-scope video
                  if (this.expectedItem && (e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING || e.data === YT.PlayerState.CUED)) {
                    const vd = this.player && this.player.getVideoData && this.player.getVideoData();
                    if (vd && vd.video_id && !isExpectedItem(this.expectedItem, vd.video_id)) {
                      try { this.player.stopVideo(); } catch {}
                      handleOutOfScope("youtube", vd.video_id, this.expectedItem.id);
                      return;
                    }
                  }
                  if (e.data === YT.PlayerState.ENDED) {
                    try { this.player.stopVideo(); } catch {}
                    if (this.endCb) this.endCb();
                    return;
                  }
                  if (this.stateCb) this.stateCb(e.data);
                },
                onError: e => { note("yt-error-code", { code: e.data }); if (this.errCb) this.errCb(); }
              }
            });
          };
          if (window.YT && YT.Player) make();
          else { const prev = window.onYouTubeIframeAPIReady; window.onYouTubeIframeAPIReady = () => { prev && prev(); make(); }; }
        }));
        this.ready.catch(() => { this.reset(); });
        return this.ready;
      },
      prebuffer() {
        if (!this.isReady || !this.player || state !== "off" || document.hidden) return;
        const s = STATIONS[station];
        if (!s || s.offAir) return;
        const rp = resolveStationPosition(station), item = s.items[rp.item];
        if (!item || item.platform !== "youtube" || item.id !== this.loadedId) return;
        clearTimeout(this.prebufferTimer);
        this.gain = itemGain(item);
        this.player.mute();
        this.player.setVolume(0);
        showSlot("youtube");
        sourceName.textContent = "YouTube · " + item.by;
        const pbOffset = phoneOffset(rp);
        if (Math.abs(this.player.getCurrentTime() - pbOffset) > 3) this.player.seekTo(Math.max(0, pbOffset), true);
        this.player.playVideo();
        this.prebuffering = true;
        note("yt-prebuffer", { id: item.id });
        // Limit data used by listeners who open the page but never start the radio.
        this.prebufferTimer = setTimeout(() => {
          if (state === "off" && this.player && this.player.pauseVideo) {
            this.player.pauseVideo();
            this.prebuffering = false;
          }
        }, 30000);
      },
      unlockSound() {
        if (!this.isReady || !this.player || !this.player.unMute || state === "off") return;
        if (muted) { this.player.mute(); this.player.setVolume(0); return; }
        if (userGesture || (navigator.userActivation && navigator.userActivation.hasBeenActive)) {
          this.player.unMute();
          this.player.setVolume(Math.round(100 * this.gain));
          note("yt-unmute", { gain: this.gain });
        }
      },
      load(item, offset, token) {
        clearTimeout(this.prebufferTimer);
        this.gain = itemGain(item);
        this.expectedItem = item;
        return this.init(item).then(() => new Promise((resolve, reject) => {
          let tries = 0, done = false, seeked = false, prevPos = null, lastSeekAt = performance.now();
          const onTimeout = () => {
            if (done) return;
            const st = this.player && this.player.getPlayerState ? this.player.getPlayerState() : -1;
            if (IS_PHONE && !seeked && token === loadToken && st !== YT.PlayerState.PLAYING) {
              note("yt-timeout-wait-tap");
              fadeOutStatic(0.25);
              snowStop();
              setAutoplayHint(true);
              statusEl.textContent = "YouTube needs a tap — tap PLAY in the TAP TO PLAY panel to start.";
              timer = setTimeout(onTimeout, LOAD_TIMEOUT_MS);
              return;
            }
            done = true; clearTimeout(hintTimer); this.errCb = null; reject(new Error("timeout"));
          };
          let timer = setTimeout(onTimeout, LOAD_TIMEOUT_MS);
          const hintTimer = setTimeout(() => {
            if (!done && !seeked && token === loadToken && this.player && this.player.getPlayerState) {
              const st = this.player.getPlayerState();
              if (st === YT.PlayerState.UNSTARTED || st === YT.PlayerState.CUED || st === YT.PlayerState.PAUSED) {
                clearTimeout(timer);
                fadeOutStatic(0.25);
                setAutoplayHint(true);
                statusEl.textContent = "Browser paused audio — open the TAP TO PLAY panel above to start YouTube.";
              }
            }
          }, 4000);
          this.errCb = () => {
            if (!done) { done = true; clearTimeout(timer); clearTimeout(hintTimer); reject(new Error("youtube error")); return; }
            if (state === "playing" && current && current.platform === "youtube") stall("youtube error");
          };
          const verify = () => {
            if (done) return;
            if (token !== loadToken) { done = true; clearTimeout(timer); clearTimeout(hintTimer); resolve(false); return; }
            const vd = this.player.getVideoData && this.player.getVideoData();
            if (vd && vd.video_id && !isExpectedItem(item, vd.video_id)) {
              done = true; clearTimeout(timer); clearTimeout(hintTimer);
              try { this.player.stopVideo(); } catch {}
              handleOutOfScope("youtube", vd.video_id, item.id);
              resolve(false); return;
            }
            const p = this.player.getCurrentTime(), want = targetOffsetFor(item);
            if (!(current && current.startAtZero) && Math.abs(p - want) > 6 && tries < 3) {
              prevPos = null;
              if (performance.now() - lastSeekAt > 1500) { tries++; lastSeekAt = performance.now(); this.player.seekTo(want, true); }
              setTimeout(verify, 150); return;
            }
            if (prevPos == null || p <= prevPos + 0.02) {
              if (prevPos == null || p < prevPos) prevPos = p;
              setTimeout(verify, 100); return;
            }
            note("yt-position", { pos: Math.round(p), want: Math.round(want) });
            done = true; clearTimeout(timer); clearTimeout(hintTimer); setAutoplayHint(false);
            lastReport = { pos: p, at: performance.now() };
            resolve({ pos: p, want });
          };
          this.stateCb = st => {
            if (st === YT.PlayerState.PLAYING && !seeked) {
              seeked = true;
              if (token === loadToken && state !== "off" && !muted && (userGesture || (navigator.userActivation && navigator.userActivation.hasBeenActive))) {
                this.unlockSound();
              }
              clearTimeout(hintTimer);
              clearTimeout(timer);
              timer = setTimeout(() => { if (!done) { done = true; this.errCb = null; reject(new Error("timeout")); } }, LOAD_TIMEOUT_MS);
              const want = targetOffsetFor(item);
              if (want > 1 && !(current && current.startAtZero)) this.player.seekTo(want, true);
              lastSeekAt = performance.now();
              setTimeout(verify, 100);
            }
          };
          if (token !== loadToken) { done = true; clearTimeout(timer); clearTimeout(hintTimer); resolve(false); return; }
          const same = this.loadedId === item.id && this.isReady;
          const alreadyPlaying = same && this.player.getPlayerState && this.player.getPlayerState() === YT.PlayerState.PLAYING;
          this.prebuffering = false;
          if (same && this.gestureUnlocked) {
            this.unlockSound();
            this.player.playVideo();
          } else {
            // Begin muted so mobile browsers allow playback and buffering.
            this.player.mute();
            this.player.setVolume(0);
            if (same) {
              this.player.playVideo();
            } else {
              this.loadedId = item.id;
              this.player.loadVideoById({ videoId: item.id, startSeconds: Math.max(0, Math.floor(targetOffsetFor(item))) });
              this.player.playVideo();
            }
          }
          this.gestureUnlocked = false;
          if (alreadyPlaying) this.stateCb(YT.PlayerState.PLAYING);
        }));
      },
      checkScope(item) {
        if (!this.player || !this.player.getVideoData || !item) return;
        const vd = this.player.getVideoData();
        if (vd && vd.video_id && !isExpectedItem(item, vd.video_id)) {
          try { this.player.stopVideo(); } catch {}
          handleOutOfScope("youtube", vd.video_id, item.id);
        }
      },
      pause() { if (this.player && this.player.pauseVideo) this.player.pauseVideo(); },
      play() { if (this.player && this.player.playVideo) { if (!muted) { this.player.unMute(); this.player.setVolume(Math.round(100 * this.gain)); } this.player.playVideo(); } },
      seek(sec) { if (this.player && this.player.seekTo) this.player.seekTo(sec, true); },
      setMuted(m) { if (this.player) { if (m) this.player.mute(); else { this.player.unMute(); this.player.setVolume(state === "loading" ? 0 : Math.round(100 * this.gain)); } } },
      setLevel(level) { if (!this.player || !this.isReady || typeof this.player.setVolume !== "function") return false; this.player.setVolume(Math.round(level * 100 * this.gain)); return true; },
      position(cb) { cb(this.player && this.player.getCurrentTime ? this.player.getCurrentTime() : null); },
      duration(cb) { cb(this.player && this.player.getDuration ? this.player.getDuration() : null); },
      onEnd(cb) { this.endCb = cb; },
      onPause(cb) {}, onPlay(cb) {}
    },
    mixcloud: {
      widget: null, ready: null, isReady: false, loadedFeed: null, endCb: null, endBound: false, gain: 1,
      init(initialItem) {
        if (this.ready) return this.ready;
        const firstFeed = (initialItem && initialItem.feed) || "/davidhuber9083/mix-everythings-alright-kind-of/";
        this.loadedFeed = firstFeed;
        this.isReady = false;
        // allow="autoplay; encrypted-media" is required by modern Chrome/Safari for programmatic play()
        const frame = makeFrame(slots.mixcloud, "https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&light=0&feed=" + encodeURIComponent(firstFeed), {
          allow: "autoplay; encrypted-media", title: "Mixcloud player"
        });
        this.ready = loadScript("https://widget.mixcloud.com/media/js/widgetApi.js")
          .then(() => Mixcloud.PlayerWidget(frame))
          .then(w => Promise.race([
            w.ready.then(() => {
              this.widget = w;
              this.isReady = true;
              if (w.events.ended && this.endCb && !this.endBound) {
                this.endBound = true;
                w.events.ended.on(() => { try { w.pause(); } catch {} this.endCb(); });
              }
              return w;
            }),
            new Promise((_, rej) => setTimeout(() => rej(new Error("mixcloud init timeout")), INIT_TIMEOUT_MS))
          ]));
        this.ready.catch(() => { this.reset(); });
        return this.ready;
      },
      reset() {
        const f = slots.mixcloud.querySelector("iframe");
        if (KEEP_FRAMES && f && this.widget && this.isReady) {
          this.loadedFeed = null;
          note("mc-keep-frame");
          return;
        }
        this.ready = null; this.widget = null; this.isReady = false; this.loadedFeed = null; this.endBound = false;
        if (KEEP_FRAMES && f) { note("mc-keep-frame-not-ready"); return; }
        slots.mixcloud.innerHTML = "";
      },
      load(item, offset, token) {
        this.gain = itemGain(item);
        return this.init(item).then(() => new Promise((resolve, reject) => {
          const w = this.widget;
          if (!w || !this.isReady) return reject(new Error("mixcloud unavailable"));
          let done = false, tries = 0, prevPos = null, lastSeekAt = performance.now();
          const onTimeout = () => {
            if (done) return;
            if (IS_PHONE && token === loadToken) {
              note("mc-timeout-wait-tap");
              fadeOutStatic(0.25);
              snowStop();
              setAutoplayHint(true);
              statusEl.textContent = "Mixcloud needs a tap — tap the Mixcloud play button to start.";
              timer = setTimeout(onTimeout, LOAD_TIMEOUT_MS);
              return;
            }
            done = true; reject(new Error("timeout"));
          };
          let timer = setTimeout(onTimeout, LOAD_TIMEOUT_MS);
          const verify = async () => {
            if (done) return;
            if (token !== loadToken) { done = true; clearTimeout(timer); resolve(false); return; }
            try {
              const [p, isPaused, volume] = await Promise.all([
                w.getPosition(),
                w.getIsPaused ? w.getIsPaused() : Promise.resolve(false),
                w.getVolume ? Promise.resolve(w.getVolume()).catch(() => null) : Promise.resolve(null)
              ]);
              if (!done && token === loadToken && w.setVolume && volume != null && volume > 0) {
                await Promise.resolve(w.setVolume(0)).catch(() => {});
              }
              const want = targetOffsetFor(item);
              if (done) return;
              if (token !== loadToken) { done = true; clearTimeout(timer); resolve(false); return; }
              if (isPaused) {
                setAutoplayHint(true);
                statusEl.textContent = "Browser paused Mixcloud — tap Play in Mixcloud in the TAP TO PLAY panel to start.";
                if (tries < 2) { tries++; await w.play(); setTimeout(verify, 800); return; }
                // Wait for user tap in the Mixcloud embed instead of falsely skipping with SECTOR NOT FOUND
                clearTimeout(timer);
                fadeOutStatic(0.25);
                setTimeout(verify, 1000); return;
              }
              if (!(current && current.startAtZero) && Math.abs(p - want) > 6 && tries < 3) {
                prevPos = null;
                if (performance.now() - lastSeekAt > 1500) { tries++; lastSeekAt = performance.now(); await w.seek(want); }
                setTimeout(verify, 150); return;
              }
              if (prevPos == null || p <= prevPos + 0.02) {
                if (prevPos == null || p < prevPos) prevPos = p;
                setTimeout(verify, 100); return;
              }
              note("mc-position", { pos: Math.round(p), want: Math.round(want), paused: isPaused });
              if (w.getCurrentKey) {
                const key = await w.getCurrentKey();
                if (key && !isExpectedItem(item, key)) {
                  done = true; clearTimeout(timer);
                  handleOutOfScope("mixcloud", key, item.feed);
                  resolve(false); return;
                }
              }
              done = true; clearTimeout(timer); setAutoplayHint(false);
              lastReport = { pos: p, at: performance.now() };
              resolve({ pos: p, want });
            } catch (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } }
          };
          (async () => {
            try {
              if (this.loadedFeed !== item.feed) {
                this.loadedFeed = item.feed;
                await w.load(item.feed, false);
              }
              if (w.setVolume) {
                if (token !== loadToken) return;
                await Promise.resolve(w.setVolume(0)).catch(() => {});
              }
              // Wait for Mixcloud to actually emit "play" before seeking, or it drops the seek and starts at 0.
              // Cold Mixcloud widgets ignore setVolume until their audio element exists.
              const silence = () => {
                if (!done && token === loadToken && w.setVolume) Promise.resolve(w.setVolume(0)).catch(() => {});
              };
              let finishStart;
              const started = new Promise(res => {
                let finDone = false;
                finishStart = () => { if (!finDone) { finDone = true; silence(); res(); } };
                if (w.events.play) w.events.play.on(finishStart);
                setTimeout(finishStart, 5000);
              });
              const directStarted = !!this.directStarted && this.loadedFeed === item.feed && token === loadToken;
              this.directStarted = false;
              if (directStarted) finishStart();
              else await w.play();
              await started;
              await new Promise(r => setTimeout(r, 250));
              const want = targetOffsetFor(item);
              if (want > 1 && !(current && current.startAtZero)) await w.seek(want);
              silence();
              lastSeekAt = performance.now();
              setTimeout(verify, 100);
            } catch (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } }
          })();
        }));
      },
      checkScope(item) {
        if (!this.widget || !this.isReady || !this.widget.getCurrentKey || !item) return;
        this.widget.getCurrentKey().then(key => {
          if (key && !isExpectedItem(item, key)) handleOutOfScope("mixcloud", key, item.feed);
        }, () => {});
      },
      pause() { if (this.widget && this.isReady && this.widget.pause) this.widget.pause(); },
      play() { if (this.widget && this.isReady && this.widget.play) { if (!muted && this.widget.setVolume) this.widget.setVolume(this.gain); this.widget.play(); } },
      seek(sec) { if (this.widget && this.isReady && this.widget.seek) this.widget.seek(sec); },
      setMuted(m) { if (this.widget && this.isReady && this.widget.setVolume) Promise.resolve(this.widget.setVolume(m || state === "loading" ? 0 : this.gain)).catch(() => {}); },
      setLevel(level) { if (!this.widget || !this.isReady || typeof this.widget.setVolume !== "function") return false; Promise.resolve(this.widget.setVolume(level * this.gain)).catch(() => {}); return true; },
      position(cb) { if (this.widget && this.isReady && this.widget.getPosition) this.widget.getPosition().then(cb, () => cb(null)); else cb(null); },
      duration(cb) { if (this.widget && this.isReady && this.widget.getDuration) this.widget.getDuration().then(cb, () => cb(null)); else cb(null); },
      onEnd(cb) {
        this.endCb = cb;
        if (this.widget && this.isReady && this.widget.events.ended && !this.endBound) {
          this.endBound = true;
          this.widget.events.ended.on(() => { try { this.widget.pause(); } catch {} cb(); });
        }
      },
      onPause(cb) {}, onPlay(cb) {}
    }
  };

  // Target offset for the currently loading item (accounts for memory, skips, or live clock).
  function targetOffsetFor(item) {
    if (current && current.startAtZero) return 0;
    if (current && current.forcedOffset != null) {
      const elapsed = (now() - current.startedAt) / 1000;
      return Math.min(item.duration - 1, Math.max(0, current.forcedOffset + elapsed));
    }
    const rp = resolveStationPosition(station);
    const it = STATIONS[station].items[rp.item];
    return it === item ? rp.offset : 0;
  }

  /* ---------- Prewarming (zero audio before tap; silent on blocked scripts) ---------- */
  const prewarmed = new Set();
  function prewarmStation(stIdx, withIframe) {
    const s = STATIONS[stIdx];
    if (!s || s.offAir) return;
    const rp = resolveStationPosition(stIdx);
    const item = s.items[rp.item];
    if (!item) return;
    const key = item.platform + (withIframe ? ":frame" : ":script");
    if (prewarmed.has(key)) return;
    prewarmed.add(key);
    if (withIframe && !IS_MOBILE && item.platform !== "mixcloud") {
      adapters[item.platform].init(item).catch(() => {});
    } else {
      const url = item.platform === "soundcloud" ? "https://w.soundcloud.com/player/api.js"
        : item.platform === "youtube" ? "https://www.youtube.com/iframe_api"
        : "https://widget.mixcloud.com/media/js/widgetApi.js";
      loadScript(url).catch(() => {});
    }
  }
  function prewarmCurrentAndAdjacent() {
    if (startUI.ready && IS_TOUCH && state === "off") {
      prepareTouchStart(true);
      prewarmStation(nextOnAirStation(station, 1), false);
      prewarmStation(nextOnAirStation(station, -1), false);
      return;
    }
    if (startUI.ready && state === "off") {
      const s = STATIONS[station];
      const item = s && !s.offAir ? s.items[resolveStationPosition(station).item] : null;
      if (item && item.platform === "youtube" && !adapters.youtube.ready && !startUI.desktopYtStarted) {
        startUI.desktopYtStarted = true;
        adapters.youtube.init(item).catch(() => {});
      }
    }
    prewarmStation(station, true);
    prewarmStation(nextOnAirStation(station, 1), false);
    prewarmStation(nextOnAirStation(station, -1), false);
  }

  /* ---------- Tuning ---------- */
  function requestStation(i, opts) {
    i = ((i % STATIONS.length) + STATIONS.length) % STATIONS.length;
    const s = STATIONS[i];
    if (state === "off") {
      if (s.offAir && !(opts && opts.allowOffAir)) i = nextOnAirStation(i, 1);
      station = i; dialPos = i; drawDial(); showDialReadout(); showStationIdle();
      prewarmCurrentAndAdjacent();
      return;
    }
    if (s.offAir) {
      if (opts && opts.allowOffAir) { enterOffAirStation(i); return; }
      i = nextOnAirStation(i, (opts && opts.dir) || 1);
    }
    if (i === station && state !== "tuning" && state !== "off-air" && !(opts && opts.force)) return;
    tuneTo(i);
  }

  function stepStation(dir) {
    const base = state === "tuning" ? Math.round(dialPos) : station;
    requestStation(nextOnAirStation(base, dir), { dir });
  }

  function enterOffAirStation(i) {
    snapshotCurrentStation();
    tuneToken++; loadToken++;
    pauseAll();
    station = i; dialPos = i;
    setState("off-air");
    const s = STATIONS[i];
    drawDial(); showDialReadout();
    freqEl.textContent = s.freq.toFixed(1);
    stationEl.textContent = s.name + " — OFF AIR";
    titleEl.textContent = "OFF AIR";
    artistEl.textContent = "—";
    barEl.style.width = "0%";
    elapsedEl.textContent = "0:00"; remainEl.textContent = "-0:00";
    sourceName.textContent = "OFF AIR";
    showSlot(null);
    setAutoplayHint(false);
    errorEl.hidden = true;
    statusEl.textContent = s.freq.toFixed(1) + " " + s.name + " — OFF AIR";
    snowStart();
    startHoldingStatic({ maxMs: HOLD_STATIC_MAX_MS });
    note("off-air", { station: i });
  }

  function tuneTo(i) {
    snapshotCurrentStation();
    const token = ++tuneToken;
    loadToken++;
    const from = dialPos;
    cancelBlend();
    setState("tuning");
    pauseAll();
    setAutoplayHint(false);
    const sweepMs = TUNING_BLIP_MS;
    // Start holding static right inside the user gesture; it stays up until the stream plays.
    startHoldingStatic({ maxMs: HOLD_STATIC_MAX_MS });
    snowStart();
    const start = performance.now(), span = i - from;
    const animate = t => {
      if (token !== tuneToken) return;
      const k = Math.min(1, (t - start) / sweepMs);
      dialPos = from + span * k;
      drawDial(); showDialReadout();
      if (k < 1 && !reduceMotion.matches) requestAnimationFrame(animate);
    };
    station = i;
    if (reduceMotion.matches) { dialPos = i; drawDial(); } else requestAnimationFrame(animate);
    setTimeout(() => {
      if (token !== tuneToken) return;
      dialPos = i; drawDial();
    }, sweepMs);
    // Load the next station during the tuning blip instead of waiting for it to finish.
    playStation(i, { keepStatic: true, gesture: !!(navigator.userActivation ? navigator.userActivation.isActive : userGesture) });
  }

  function pauseAll() { cancelBlend(); Object.values(adapters).forEach(a => { try { a.pause(); } catch (e) {} }); }

  function playStation(i, opts) {
    const o = opts || {};
    if (startUI.ready && startUI.blocked) setAutoplayHint(false);
    const skip = o.skip || 0;
    const retry = o.retry || 0;
    const token = ++loadToken;
    const s = STATIONS[i];
    if (s.offAir) { enterOffAirStation(i); return; }

    let idx, offset, forcedOffset = null, source = "live";
    if (o.forcedItem != null) {
      idx = ((o.forcedItem % s.items.length) + s.items.length) % s.items.length;
      offset = o.forcedOffset || 0;
      forcedOffset = offset;
      source = "forced";
    } else {
      const rp = resolveStationPosition(i);
      idx = (rp.item + skip) % s.items.length;
      offset = skip ? 0 : rp.offset;
      forcedOffset = skip ? 0 : null;
      source = skip ? "skip" : rp.source;
      if (START_AT_ZERO && !skip) {
        if (rp.source === "memory") {
          // Returning within 10 min: resume where the listener left off (advances with the time away).
          forcedOffset = offset;
          source = "memory-resume";
        } else {
          offset = 0;
          forcedOffset = 0;
          source = "start0";
        }
      }
      if (PREFER_YT && IS_PHONE && s.items[idx].platform !== "youtube") {
        const y = s.items.findIndex(it => it.platform === "youtube");
        if (y >= 0) { idx = y; offset = 0; forcedOffset = 0; source = "prefer-yt"; }
      }
    }

    const item = s.items[idx];

    cancelBlend();
    setState("loading");
    current = { station: i, item: idx, platform: item.platform, targetOffset: offset, forcedOffset, startedAt: now(), source,
      startAtZero: START_AT_ZERO && forcedOffset === 0 && offset === 0 };
    lastReport = { pos: offset, at: 0 };
    showStation(i, idx);
    statusEl.textContent = "Loading " + item.title + "...";
    note("load", { station: i, item: idx, offset: Math.round(offset), skip, source });
    showSlot(item.platform);
    Object.entries(adapters).forEach(([k, a]) => { if (k !== item.platform) { try { a.pause(); } catch (e) {} } });

    if (!o.keepStatic || !holding) {
      startHoldingStatic({ maxMs: HOLD_STATIC_MAX_MS });
      snowStart();
    }

    if (item.platform === "youtube" && userGesture && o.gesture) {
      const yt = adapters.youtube;
      if (yt.isReady && yt.player && yt.loadedId === item.id) {
        yt.gain = itemGain(item);
        yt.unlockSound();
        yt.player.playVideo();
        yt.gestureUnlocked = true;
      } else if (yt.isReady && yt.player && !muted) {
        // Unlock the existing player during the station-change gesture; load() buffers the new video muted.
        yt.gain = itemGain(item);
        yt.unlockSound();
      }
    }
    const loadingPromise = adapters[item.platform].load(item, offset, token);
    if (item.platform === "mixcloud" && startUI.ready) syncMixLoading();
    loadingPromise.then(res => {
      if (token !== loadToken || res === false) return;
      const finishPlay = () => {
        if (token !== loadToken) return;
        failures = 0;
        snowStop();
        setState("playing");
        startBlend(item.platform, token);
        errorEl.hidden = true;
        setAutoplayHint(false);
        statusEl.textContent = "Tuned to " + s.freq.toFixed(1) + " FM, " + s.name + ". Now playing: " + item.title + " by " + item.artist + ", " + fmt(res.pos) + " in.";
        note("playing", { station: i, item: idx, pos: Math.round(res.pos), want: Math.round(res.want), source });
        current.result = res;
        saveStationMemory(i, idx, res.pos);
        // Prewarm adjacent stations' scripts for faster next tune
        prewarmStation(nextOnAirStation(i, 1), false);
        prewarmStation(nextOnAirStation(i, -1), false);
      };
      // Only preserve a brief tuning blip; otherwise blend in as soon as real progress is reported.
      const audibleAge = holding && holding.startedAt ? performance.now() - holding.startedAt : TUNING_BLIP_MS;
      const waitMore = !muted && holding ? Math.max(0, TUNING_BLIP_MS - audibleAge) : 0;
      if (waitMore > 0) setTimeout(finishPlay, waitMore);
      else finishPlay();
    }).catch(err => {
      if (token !== loadToken) return;
      const msg = String(err && err.message || err);
      note("error", { station: i, item: idx, retry, message: msg });
      // Retry once with a fresh widget before declaring SECTOR NOT FOUND and skipping
      if (retry < 1) {
        if (adapters[item.platform].reset) adapters[item.platform].reset();
        statusEl.textContent = "Retrying " + item.title + "...";
        setTimeout(() => {
          if (token === loadToken) {
            playStation(i, { forcedItem: idx, forcedOffset: targetOffsetFor(item), keepStatic: true, retry: retry + 1 });
          }
        }, 900);
        return;
      }
      failures++;
      errorEl.hidden = false;
      errorEl.textContent = "SECTOR NOT FOUND: " + item.title + ". Skipping to the next mix.";
      if (failures >= s.items.length) {
        failures = 0;
        const nextSt = nextOnAirStation(i, 1);
        if (nextSt !== i) {
          statusEl.textContent = "DRIVE NOT READY on " + s.name + ". Auto-tuning to " + STATIONS[nextSt].name + "...";
          note("auto-tune", { from: i, to: nextSt });
          setTimeout(() => { if (token === loadToken) tuneTo(nextSt); }, 1000);
        } else {
          snowStop(); fadeOutStatic(0.25); setState("paused");
          statusEl.textContent = "DRIVE NOT READY: this station can't play right now.";
        }
        return;
      }
      const nextItem = (idx + 1) % s.items.length;
      saveStationMemory(i, nextItem, 0);
      setTimeout(() => { if (token === loadToken) playStation(i, { forcedItem: nextItem, forcedOffset: 0, keepStatic: true }); }, 1000);
    });
  }

  function showStation(i, idx) {
    const s = STATIONS[i], item = s.items[idx];
    freqEl.textContent = s.freq.toFixed(1);
    stationEl.textContent = s.name;
    titleEl.textContent = item.title;
    artistEl.textContent = item.artist;
    const plat = { soundcloud: "SoundCloud", youtube: "YouTube", mixcloud: "Mixcloud" }[item.platform];
    sourceName.textContent = plat + " · " + item.by;
    mixLink.href = item.url;
    mixLink.textContent = "Open this mix on " + plat;
    showDialReadout();
  }
  function showStationIdle() {
    const s = STATIONS[station];
    freqEl.textContent = s.freq.toFixed(1);
    if (s.offAir) {
      stationEl.textContent = s.name + " — OFF AIR";
      titleEl.textContent = "OFF AIR"; artistEl.textContent = "—";
      statusEl.textContent = s.freq.toFixed(1) + " " + s.name + " — OFF AIR. Pick another station.";
      return;
    }
    stationEl.textContent = s.name;
    const rp = resolveStationPosition(station), item = s.items[rp.item];
    titleEl.textContent = item.title; artistEl.textContent = item.artist;
    statusEl.textContent = "Radio off. Press POWER ON to tune in to " + s.freq.toFixed(1) + " FM, " + s.name + ".";
  }

  /* ---------- Power ---------- */
  function powerOn(directItem) {
    userGesture = true;
    audio(); // unlock Web Audio synchronously inside user gesture
    clearTimeout(adapters.youtube.prebufferTimer);
    if (!STATIONS[station].offAir) {
      const rp = resolveStationPosition(station);
      const item = directItem || STATIONS[station].items[rp.item];
      const yt = adapters.youtube;
      if (item.platform === "youtube" && yt.isReady && yt.player && yt.loadedId === item.id) {
        // This runs before playStation, while state is still off.
        yt.gain = itemGain(item);
        if (!muted) {
          yt.player.unMute();
          yt.player.setVolume(Math.round(100 * yt.gain));
          note("yt-unmute", { gain: yt.gain, gesture: true });
        } else yt.player.mute();
        yt.player.playVideo();
        yt.gestureUnlocked = true;
      }
    }
    powerBtn.textContent = "[ POWER OFF ]"; powerBtn.setAttribute("aria-pressed", "true");
    liveEl.textContent = "● LIVE";
    if (STATIONS[station].offAir) { enterOffAirStation(station); return; }
    restoreDirect();
    startHoldingStatic({ maxMs: HOLD_STATIC_MAX_MS });
    snowStart();
    const directIdx = directItem ? STATIONS[station].items.indexOf(directItem) : -1;
    if (directIdx >= 0) {
      const rp = resolveStationPosition(station);
      if (rp.item === directIdx) playStation(station, { keepStatic: true });
      else playStation(station, { forcedItem: directIdx, forcedOffset: 0, keepStatic: true });
    } else playStation(station, { keepStatic: true });
    syncStartUI();
  }
  function powerOff() {
    snapshotCurrentStation();
    tuneToken++; loadToken++;
    pauseAll(); stopStatic(); snowStop();
    setAutoplayHint(false);
    setState("off");
    powerBtn.textContent = "[ POWER ON ]"; powerBtn.setAttribute("aria-pressed", "false");
    liveEl.textContent = "○ OFF AIR";
    showStationIdle();
    startUI.key = "";
    syncStartUI();
    if (IS_TOUCH) prepareTouchStart(false);
  }
  powerBtn.addEventListener("click", () => { if (state === "off") powerOn(); else powerOff(); });
  powerBtn.addEventListener("pointerenter", prewarmCurrentAndAdjacent, { once: true });
  powerBtn.addEventListener("focus", prewarmCurrentAndAdjacent, { once: true });
  window.addEventListener("pagehide", snapshotCurrentStation);

  prevBtn.addEventListener("click", () => stepStation(-1));
  nextBtn.addEventListener("click", () => stepStation(1));

  dial.addEventListener("keydown", e => {
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowUp") { e.preventDefault(); stepStation(1); }
    else if (k === "ArrowLeft" || k === "ArrowDown") { e.preventDefault(); stepStation(-1); }
    else if (k === "Home") { e.preventDefault(); requestStation(0); }
    else if (k === "End") { e.preventDefault(); requestStation(nextOnAirStation(0, -1)); }
  });
  document.addEventListener("keydown", e => {
    if (e.target.closest && e.target.closest("input, textarea, [contenteditable]")) return;
    if (e.key === "m" || e.key === "M") {
      muted = !muted;
      cancelBlend();
      Object.values(adapters).forEach(a => a.setMuted(muted));
      if (muted) stopStatic();
      statusEl.textContent = muted ? "Muted." : "Unmuted.";
    } else if (e.key === "p" || e.key === "P") {
      if (state === "off") powerOn(); else powerOff();
    }
  });

  // Drag the dial: needle follows, holding static plays while moving, release snaps to nearest station.
  let dragging = false, dragStartX = 0, moved = false;
  const posFromX = x => {
    const r = dial.getBoundingClientRect();
    const f = FMIN + (x - r.left) / r.width * (FMAX - FMIN);
    for (let i = 0; i < STATIONS.length - 1; i++) {
      if (f <= STATIONS[i + 1].freq) return i + Math.max(0, (f - STATIONS[i].freq) / (STATIONS[i + 1].freq - STATIONS[i].freq));
    }
    return STATIONS.length - 1;
  };
  dial.addEventListener("pointerdown", e => {
    dragging = true; moved = false; dragStartX = e.clientX;
    try { dial.setPointerCapture(e.pointerId); } catch (err) {}
  });
  dial.addEventListener("pointermove", e => {
    if (!dragging) return;
    if (Math.abs(e.clientX - dragStartX) > 6) moved = true;
    if (!moved) return;
    dialPos = Math.max(0, Math.min(STATIONS.length - 1, posFromX(e.clientX)));
    if (state !== "off" && state !== "tuning") {
      if (state !== "dragging") {
        snapshotCurrentStation();
        pauseAll();
        setState("dragging");
        startHoldingStatic({ maxMs: HOLD_STATIC_MAX_MS });
        snowStart();
      }
    }
    drawDial(); showDialReadout();
  });
  const endDrag = e => {
    if (!dragging) return;
    dragging = false;
    const target = moved ? Math.round(dialPos) : Math.round(posFromX(e.clientX));
    if (state === "dragging") setState("playing");
    if (STATIONS[target].offAir) {
      if (state === "off") { station = target; dialPos = target; drawDial(); showStationIdle(); }
      else enterOffAirStation(target);
      return;
    }
    if (target === station && state !== "off") {
      snowStop(); fadeOutStatic(0.2);
      dialPos = station; drawDial(); showDialReadout();
      if (!moved) return;
      if (current) adapters[current.platform].play();
      return;
    }
    requestStation(target, { allowOffAir: true });
  };
  dial.addEventListener("pointerup", endDrag);
  dial.addEventListener("pointercancel", () => { dragging = false; snowStop(); fadeOutStatic(0.2); dialPos = station; drawDial(); });
  let wheelAcc = 0, wheelTimer = 0;
  dial.addEventListener("wheel", e => {
    e.preventDefault();
    wheelAcc += e.deltaY + e.deltaX;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelAcc = 0; }, 400);
    if (Math.abs(wheelAcc) > 40) { stepStation(wheelAcc > 0 ? 1 : -1); wheelAcc = 0; }
  }, { passive: false });

  /* ---------- End of mix: brief static break, then next mix from 0:00 ---------- */
  function onEnded() {
    if (state !== "playing" || !current) return;
    const s = STATIONS[current.station];
    const nextItem = (current.item + 1) % s.items.length;
    note("ended", { station: current.station, fromItem: current.item, nextItem });
    pauseAll();
    saveStationMemory(current.station, nextItem, 0);
    startHoldingStatic({ maxMs: HOLD_STATIC_MAX_MS });
    snowStart();
    statusEl.textContent = "Mix ended. Tuning to next mix: " + s.items[nextItem].title + "...";
    playStation(current.station, { forcedItem: nextItem, forcedOffset: 0, keepStatic: true });
  }
  Object.values(adapters).forEach(a => a.onEnd(onEnded));

  /* ---------- Stall recovery ---------- */
  let stallTries = 0, healthy = 0, lastAdvance = { pos: -1, at: 0 };
  function stall(why) {
    if (state !== "playing" || !current) return;
    const s = STATIONS[current.station];
    note("stall", { why, station: current.station, item: current.item, tries: stallTries });
    stallTries++;
    errorEl.hidden = false;
    if (stallTries <= 1) {
      errorEl.textContent = "SIGNAL LOST: rejoining " + s.name + " at the live position...";
      clearStationMemory(current.station);
      playStation(current.station, {});
    } else {
      const item = s.items[current.item];
      const nextItem = (current.item + 1) % s.items.length;
      errorEl.textContent = "SECTOR NOT FOUND: " + item.title + ". Skipping to the next mix.";
      stallTries = 0;
      saveStationMemory(current.station, nextItem, 0);
      playStation(current.station, { forcedItem: nextItem, forcedOffset: 0 });
    }
  }
  function watchdog() {
    if (state !== "playing" || !current || document.hidden) { lastAdvance = { pos: -1, at: performance.now() }; return; }
    adapters[current.platform].position(p => {
      if (p == null || state !== "playing" || !current) return;
      const t = performance.now();
      if (lastAdvance.pos < 0 || Math.abs(p - lastAdvance.pos) > 0.5) {
        if (lastAdvance.pos >= 0 && p > lastAdvance.pos) healthy += 3;
        if (healthy > 30) stallTries = 0;
        lastAdvance = { pos: p, at: t };
        return;
      }
      if (t - lastAdvance.at > 15000) { lastAdvance = { pos: -1, at: t }; stall("no progress for 15 s"); }
    });
  }
  setInterval(watchdog, 3000);

  /* ---------- Display loop ---------- */
  function tick() {
    const d = new Date(now());
    clockEl.textContent = d.toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }) + " CT" + (clockShift ? " (debug)" : "");
    if (current && state === "playing") {
      adapters[current.platform].position(p => {
        if (p == null || state !== "playing" || !current) return;
        const item = STATIONS[current.station].items[current.item];
        const dur = item.duration;
        lastReport = { pos: p, at: performance.now() };
        elapsedEl.textContent = fmt(p);
        remainEl.textContent = "-" + fmt(dur - p);
        barEl.style.width = Math.max(0, Math.min(100, p / dur * 100)).toFixed(1) + "%";
        // Periodic out-of-scope check every ~3 s
        if (performance.now() - lastScopeCheckAt > 3000) {
          lastScopeCheckAt = performance.now();
          adapters[current.platform].checkScope(item);
        }
      });
    } else if (state === "off") {
      const s = STATIONS[station];
      if (startUI.ready && startUI.started && IS_TOUCH) prepareTouchStart(!userGesture);
      syncStartUI();
      if (!s.offAir) {
        const rp = resolveStationPosition(station), item = s.items[rp.item];
        const idleOff = phoneOffset(rp);
        elapsedEl.textContent = fmt(idleOff); remainEl.textContent = "-" + fmt(item.duration - idleOff);
        barEl.style.width = (idleOff / item.duration * 100).toFixed(1) + "%";
      }
    }
  }
  setInterval(tick, 1000);


  /* ---------- Touch start: expose the embed's own play button without moving its iframe ---------- */
  const startPanel = $("#rd-start"), startBtn = $("#rd-start-btn"), startHole = $("#rd-start-hole");
  const startMain = $("#rd-start-main"), startSub = $("#rd-start-sub"), startNote = $("#rd-start-note"), startStation = $("#rd-start-station");
  // Measured player controls with a 320 x 166 embed.
  const DIRECT_CONTROLS = {
    soundcloud: { x: 9, y: 12, size: 41 },
    mixcloud: { x: 182, y: 42, size: 33 }
  };

  function adapterMatches(platform, item) {
    const a = adapters[platform];
    if (!a || !item || !a.isReady) return false;
    if (platform === "soundcloud") return a.loadedUrl === item.url;
    if (platform === "mixcloud") return a.loadedFeed === item.feed;
    return a.loadedId === item.id;
  }
  function itemKey(item) { return item ? item.platform + ":" + item.url : ""; }

  function clearMixLoading() {
    const slot = slots.mixcloud;
    if (!slot.classList.contains("rd-mix-loading")) return;
    slot.classList.remove("rd-mix-loading");
    if (!slot.classList.contains("rd-direct")) slot.removeAttribute("style");
  }

  function restoreDirect() {
    Object.values(slots).forEach(slot => {
      if (!slot.classList.contains("rd-direct")) return;
      slot.classList.remove("rd-direct");
      slot.removeAttribute("style");
      const f = slot.querySelector("iframe");
      if (f) f.removeAttribute("style");
    });
    framesEl.style.removeProperty("min-height");
    if (startPanel) startPanel.classList.remove("is-direct");
  }

  function placeDirect(platform) {
    if (platform === "mixcloud") clearMixLoading();
    const slot = slots[platform], f = slot && slot.querySelector("iframe"), ctl = DIRECT_CONTROLS[platform];
    if (!f || !ctl || startPanel.hidden) { restoreDirect(); return; }
    Object.entries(slots).forEach(([k, el]) => {
      if (k !== platform && el.classList.contains("rd-direct")) {
        el.classList.remove("rd-direct"); el.removeAttribute("style");
        const other = el.querySelector("iframe"); if (other) other.removeAttribute("style");
      }
    });
    // .rd-frames is positioned, so absolute slots are placed relative to it, not to #radio.
    const rr = framesEl.getBoundingClientRect(), hr = startHole.getBoundingClientRect();
    const size = hr.width, scale = size / ctl.size;
    if (!slot.classList.contains("rd-direct")) {
      const h = f.getBoundingClientRect().height;
      if (slot.classList.contains("is-active") && h > 0) framesEl.style.minHeight = h + "px";
    }
    slot.classList.add("rd-direct");
    Object.assign(slot.style, {
      left: (hr.left - rr.left - framesEl.clientLeft + framesEl.scrollLeft) + "px",
      top: (hr.top - rr.top - framesEl.clientTop + framesEl.scrollTop) + "px",
      width: size + "px", height: size + "px"
    });
    f.style.setProperty("transform", "scale(" + scale + ")");
    f.style.setProperty("left", (-ctl.x * scale) + "px");
    f.style.setProperty("top", (-ctl.y * scale) + "px");
    startPanel.classList.add("is-direct");
  }

  function prepareTouchStart(prebuffer) {
    if (!startUI.ready || !IS_TOUCH || state !== "off") return;
    const s = STATIONS[station];
    if (!s || s.offAir) { restoreDirect(); syncStartUI(); return; }
    const rp = resolveStationPosition(station), item = s.items[rp.item];
    if (!item) return;
    const key = station + "|" + itemKey(item);
    if (startUI.key === key) { syncStartUI(); return; }

    const a = adapters[item.platform];
    const alreadyLoadingOther = a.ready && !a.isReady;
    // Wait for an existing initialization to finish before changing its track.
    if (alreadyLoadingOther) {
      restoreDirect();
      const pending = a.ready;
      if (startUI.pending !== pending) {
        startUI.pending = pending;
        pending.then(() => { startUI.pending = null; syncStartUI(); if (state === "off") prepareTouchStart(prebuffer); },
          () => { startUI.pending = null; syncStartUI(); });
      }
      return;
    }

    Object.entries(adapters).forEach(([k, other]) => {
      if (k !== item.platform && other.isReady) { try { other.pause(); } catch (e) {} }
    });
    restoreDirect();
    startUI.key = key;
    startUI.item = item;
    showSlot(item.platform);
    sourceName.textContent = ({ soundcloud: "SoundCloud", youtube: "YouTube", mixcloud: "Mixcloud" })[item.platform] + " · " + item.by;
    mixLink.href = item.url;
    mixLink.textContent = "Open this mix on " + ({ soundcloud: "SoundCloud", youtube: "YouTube", mixcloud: "Mixcloud" })[item.platform];

    let ready;
    if (!a.ready) {
      ready = a.init(item);
      if (item.platform === "youtube" && !prebuffer) {
        // A newly created player starts muted prebuffering itself; stop it after an explicit power-off.
        ready.then(() => { if (state === "off") { clearTimeout(a.prebufferTimer); a.pause(); } }, () => {});
      }
    } else if (adapterMatches(item.platform, item)) {
      ready = Promise.resolve();
      if (item.platform === "youtube" && prebuffer) a.prebuffer();
    } else if (item.platform === "soundcloud") {
      a.loadedUrl = item.url;
      ready = new Promise(resolve => {
        a.widget.load(item.url, {
          auto_play: false, show_teaser: false, visual: false, hide_related: true,
          show_comments: false, show_user: true, show_reposts: false, buying: false,
          sharing: false, download: false,
          callback: () => {
            if (window.SC) a.binds.forEach(([ev, cb]) => a.widget.bind(SC.Widget.Events[ev], cb));
            a.listenForDirectPlay();
            resolve();
          }
        });
      });
      startUI.changing = ready;
      ready.then(() => { if (startUI.changing === ready) startUI.changing = null; syncStartUI(); });
    } else if (item.platform === "mixcloud") {
      a.loadedFeed = item.feed;
      ready = Promise.resolve(a.widget.load(item.feed, false));
      startUI.changing = ready;
      ready.then(() => { if (startUI.changing === ready) startUI.changing = null; syncStartUI(); },
        () => { if (startUI.changing === ready) startUI.changing = null; syncStartUI(); });
    } else {
      a.loadedId = item.id;
      ready = Promise.resolve();
      if (prebuffer) {
        a.player.mute();
        a.player.loadVideoById({ videoId: item.id, startSeconds: Math.max(0, Math.floor(phoneOffset(rp))) });
        a.prebuffer();
      } else if (a.player.cueVideoById) a.player.cueVideoById(item.id);
    }
    Promise.resolve(ready).then(() => {
      if (state !== "off" || startUI.key !== key) return;
      if (item.platform === "soundcloud" && a.widget) a.widget.setVolume(0);
      syncStartUI();
      // The embed may finish its own layout shortly after reporting ready.
      setTimeout(syncStartUI, 300);
    }, () => { if (startUI.key === key) { restoreDirect(); syncStartUI(); } });
    syncStartUI();
  }

  function syncMixLoading() {
    const slot = slots.mixcloud, a = adapters.mixcloud;
    const loading = IS_TOUCH && state === "loading" && current && current.platform === "mixcloud" && !startUI.blocked;
    if (!loading) { clearMixLoading(); return; }
    if (slot.classList.contains("rd-mix-loading")) return;
    const f = slot.querySelector("iframe");
    if (!f || slot.classList.contains("rd-direct")) return;
    const r = f.getBoundingClientRect();
    if (r.bottom > 0 && r.top < window.innerHeight && r.height > 0) return;
    slot.classList.add("rd-mix-loading");
  }

  function syncStartUI() {
    if (!startUI.ready || !startPanel) return;
    const blocked = !!startUI.blocked && state !== "off" && state !== "playing" && !!current;
    const initial = state === "off" && IS_TOUCH;
    const visible = initial || blocked;
    syncMixLoading();
    startPanel.hidden = !visible;
    radio.classList.toggle("has-start", visible);
    startPanel.classList.toggle("is-blocked", blocked);
    if (compactEl) updateCompactText();
    if (!visible) { restoreDirect(); return; }

    const s = STATIONS[station];
    if (!s) return;
    const item = blocked ? STATIONS[current.station].items[current.item] : (!s.offAir ? s.items[resolveStationPosition(station).item] : null);
    startMain.textContent = blocked ? "TAP TO PLAY" : "POWER ON";
    startSub.textContent = blocked ? "TAP TO TUNE IN" : "TAP TO TUNE IN";
    startStation.textContent = "A:\\RADIO> " + s.freq.toFixed(1) + " FM  " + s.name;

    const direct = item && DIRECT_CONTROLS[item.platform] && adapterMatches(item.platform, item) && (blocked || !startUI.changing);
    startUI.directItem = direct ? item : null;
    // Mixcloud waits until its embed is in the viewport before initializing.
    const waitingMix = item && item.platform === "mixcloud" && adapters.mixcloud.ready &&
      !adapters.mixcloud.isReady && adapters.mixcloud.loadedFeed === item.feed &&
      slots.mixcloud.querySelector("iframe");
    if (!direct && waitingMix) {
      placeDirect("mixcloud");
      startNote.textContent = "Loading Mixcloud...";
    } else if (direct) {
      placeDirect(item.platform);
      const name = item.platform === "soundcloud" ? "SoundCloud" : "Mixcloud";
      startNote.textContent = "Tap the " + name + " play button.";
    } else {
      restoreDirect();
      startNote.textContent = item ? item.title : "Choose a station to tune in.";
    }
  }

  window.addEventListener("message", e => {
    if (!startUI.ready) return;
    let data = e.data;
    if (typeof data === "string") { try { data = JSON.parse(data); } catch { return; } }
    if (!data || typeof data !== "object") return;
    let platform = null;
    const scFrame = slots.soundcloud.querySelector("iframe"), mcFrame = slots.mixcloud.querySelector("iframe");
    if (scFrame && e.source === scFrame.contentWindow && /^https:\/\/(w|wt)\.soundcloud\.com$/.test(e.origin) && data.method === "play") platform = "soundcloud";
    if (mcFrame && e.source === mcFrame.contentWindow && e.origin === "https://player-widget.mixcloud.com" &&
        data.mixcloud === "playerWidget" && data.type === "event" && data.data && data.data.eventName === "play") platform = "mixcloud";
    if (!platform) {
      // The existing SoundCloud source panel is also a valid direct start.
      return;
    }
    acceptDirectPlay(platform);
  });

  function acceptDirectPlay(platform) {
    if (state === "off" && IS_TOUCH) {
      const shown = slots[platform].classList.contains("rd-direct") || slots[platform].classList.contains("is-active");
      const item = startUI.item;
      if (!shown || !item || item.platform !== platform || !adapterMatches(platform, item)) return;
      adapters[platform].directStarted = true;
      note("direct-start", { platform });
      powerOn(item);
    } else if (startUI.blocked && current && current.platform === platform) {
      userGesture = true;
      audio();
      note("direct-resume", { platform });
      setAutoplayHint(false);
    }
  }

  // Fallback if a provider omits its play event: poll only while waiting for a direct start.
  let directPollBusy = { soundcloud: false, mixcloud: false };
  setInterval(() => {
    if (!startUI.ready || startPanel.hidden) return;
    const off = state === "off" && IS_TOUCH;
    const blocked = startUI.blocked && current && state !== "off";
    if (!off && !blocked) return;
    const item = off ? startUI.item : STATIONS[current.station].items[current.item];
    if (!item || !DIRECT_CONTROLS[item.platform] || !adapterMatches(item.platform, item)) return;
    if (off && startUI.changing) return;
    const platform = item.platform, a = adapters[platform], token = loadToken, widget = a.widget;
    if (directPollBusy[platform]) return;
    directPollBusy[platform] = true;
    const check = paused => {
      directPollBusy[platform] = false;
      if (paused !== false || token !== loadToken || widget !== a.widget || startPanel.hidden) return;
      const nowItem = state === "off" ? startUI.item : (current && STATIONS[current.station].items[current.item]);
      if (nowItem !== item || !adapterMatches(platform, item) || (state === "off" && startUI.changing)) return;
      acceptDirectPlay(platform);
    };
    try {
      if (platform === "soundcloud") widget.isPaused(check);
      else Promise.resolve(widget.getIsPaused()).then(check, () => { directPollBusy[platform] = false; });
    } catch (e) { directPollBusy[platform] = false; }
  }, 600);

  if (startBtn) startBtn.addEventListener("click", () => {
    if (state === "off") { powerOn(); return; }
    if (current && startUI.blocked) {
      userGesture = true;
      audio();
      const a = adapters[current.platform];
      try {
        if (current.platform === "youtube") {
          a.unlockSound();
          if (a.player && a.player.playVideo) a.player.playVideo();
        } else a.play();
      } catch (e) {}
    }
  });

  // Reuse existing players on station changes and send play within the listener's gesture.
  ["click", "keydown", "pointerup"].forEach(type => radio.addEventListener(type, e => {
    if (!e.isTrusted) return;
    if (type === "keydown" && !["ArrowLeft", "ArrowRight", "Home", "End", "p", "P", "Enter", " "].includes(e.key)) return;
    if (state !== "off") {
      userGesture = true;
      if (actx && actx.state !== "running") actx.resume().catch(() => {});
    }
  }, true));

  /* ---------- FLOPPY-20: compact strip on phones ---------- */
  const compactEl = $("#rd-compact"), compactStation = $("#rd-compact-station"), compactTitle = $("#rd-compact-title");
  const playerToggle = $("#rd-player-toggle"), introEl = $("#rd-intro");
  const PLAYER_OPEN_KEY = "fd_radio_show_player_v1";
  let playerOpen = false;
  try { playerOpen = localStorage.getItem(PLAYER_OPEN_KEY) === "1"; } catch (e) {}
  function compactActive() { return IS_TOUCH || IS_MOBILE || NARROW_MQ.matches || window.innerWidth <= 700; }
  function updateCompactText() {
    if (!compactStation) return;
    const blocked = !!startUI.blocked && state !== "off" && state !== "playing" && !!current;
    const freq = freqEl.textContent, name = stationEl.textContent;
    compactStation.textContent = blocked ? "TAP THE PLAY BUTTON TO START" : freq + " FM · " + name;
    compactTitle.textContent = titleEl.textContent;
    compactEl.classList.toggle("is-blocked", blocked);
  }
  function applyCompact() {
    if (!compactEl) return;
    const on = compactActive();
    radio.classList.toggle("is-compact", on);
    compactEl.hidden = !on;
    const collapsed = on && !playerOpen;
    radio.classList.toggle("is-collapsed", collapsed);
    if (playerToggle) {
      playerToggle.textContent = playerOpen ? "[- HIDE PLAYER]" : "[+ SHOW PLAYER]";
      playerToggle.setAttribute("aria-expanded", playerOpen ? "true" : "false");
    }
    updateCompactText();
    if (snowOn) { if (!snowPaused()) snowFrame(); snowRun(); }
    if (startUI.ready) syncStartUI();
  }
  if (playerToggle) playerToggle.addEventListener("click", () => {
    playerOpen = !playerOpen;
    try { localStorage.setItem(PLAYER_OPEN_KEY, playerOpen ? "1" : "0"); } catch (e) {}
    applyCompact();
  });
  if (introEl && START_AT_ZERO) {
    introEl.textContent = "Pick a station and its current mix starts from the beginning. Come back to a station within 10 minutes and it picks up where you left off.";
  }
  // Keep the strip in sync with the readout without polling.
  if (compactEl && window.MutationObserver) {
    const mo = new MutationObserver(updateCompactText);
    [freqEl, stationEl, titleEl].forEach(el => mo.observe(el, { childList: true, characterData: true, subtree: true }));
  }
  const onNarrow = () => applyCompact();
  if (NARROW_MQ.addEventListener) NARROW_MQ.addEventListener("change", onNarrow); else window.addEventListener("resize", onNarrow);

  /* ---------- Init ---------- */
  setState("off");
  if (params.get("station")) {
    const n = parseInt(params.get("station"), 10);
    if (n >= 1 && n <= STATIONS.length) { station = n - 1; dialPos = station; }
  }
  drawDial(); showStationIdle(); tick();
  startUI.ready = true;
  radio.classList.toggle("is-mobile", IS_MOBILE);
  if (startPanel && window.ResizeObserver) {
    const ro = new ResizeObserver(() => syncStartUI());
    ro.observe(radio); ro.observe(startPanel);
  }
  window.addEventListener("resize", syncStartUI);
  window.addEventListener("load", syncStartUI);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncStartUI);
  document.addEventListener("visibilitychange", () => {
    if (state !== "off") return;
    const yt = adapters.youtube;
    if (document.hidden && yt.prebuffering) {
      clearTimeout(yt.prebufferTimer);
      yt.pause(); yt.prebuffering = false;
    }
  });
  syncStartUI();
  applyCompact();
  // Warm current station player + adjacent scripts shortly after load (silent, zero audio).
  setTimeout(() => { startUI.started = true; prewarmCurrentAndAdjacent(); }, 150);

  window.FDRadio = {
    stations: STATIONS, epoch: EPOCH, livePosition, resolveStationPosition, now,
    state: () => state, station: () => station, current: () => current, log: () => log.slice(),
    memory: () => ({ ttlMs: STATION_MEMORY_MS, entries: Object.assign({}, stationMemory) }),
    clearMemory: clearStationMemory,
    saveMemory: saveStationMemory,
    position: cb => { if (current) adapters[current.platform].position(cb); else cb(null); },
    duration: cb => { if (current) adapters[current.platform].duration(cb); else cb(null); },
    tune: (i, opts) => requestStation(i, opts),
    _triggerEnded: onEnded
  };
})();
