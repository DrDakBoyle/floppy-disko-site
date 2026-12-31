/* FLOPPY DISKO intro: a BBS "baud-rate" draw-in of the ASCII logo.
   The logo prints row by row, top to bottom, with a block cursor leading each row,
   then settles into the original static logo (original markup restored exactly).
   Plays once per session; click or any key skips; the footer command TITLE replays it. */
(() => {
  "use strict";
  const logo = document.querySelector("pre.ascii");
  const root = document.documentElement;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const KEY = "fd-title-played";
  const DRAW = 2600;                    /* ms to print all rows */
  const unhide = () => root.classList.remove("fd-title-wait");
  if (!logo) return unhide();

  const original = logo.innerHTML;
  const lead = logo.textContent.startsWith("\n") ? "\n" : "";
  /* Character grid: each cell is [purple, char]; purple marks the dotted shading held in <i>. */
  const rows = [[]];
  (function walk(n, purple) {
    n.childNodes.forEach(c => {
      if (c.nodeType === 3) {
        for (const ch of c.textContent) {
          if (ch === "\n") rows.push([]);
          else rows[rows.length - 1].push([purple, ch]);
        }
      } else walk(c, purple || c.matches("i"));
    });
  })(logo, false);
  if (!rows[rows.length - 1].length) rows.pop();
  const H = rows.length, W = Math.max(...rows.map(r => r.length));
  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /* Build one frame: rows above the current one are printed, the current row up to the cursor,
     everything else is spaces, so the logo box never changes size. */
  function frame(t) {
    const per = DRAW / H, ry = Math.max(0, Math.min(H - 1, Math.floor(t / per)));
    const cx = Math.floor((t % per) / per * (W + 1));
    let html = lead;
    rows.forEach((row, y) => {
      if (y) html += "\n";
      const cells = row.map(([purple, ch], x) =>
        y < ry || (y === ry && x < cx) ? [ch, purple ? "i" : ""] : [" ", ""]);
      if (y === ry) {
        while (cells.length < cx) cells.push([" ", ""]);
        cells[cx] = ["\u2588", "c"];
      }
      let run = "", cls = "";
      const flush = () => {
        if (!run) return;
        html += cls === "i" ? "<i>" + esc(run) + "</i>" : cls === "c" ? '<b class="t-cursor">' + run + "</b>" : esc(run);
        run = "";
      };
      cells.forEach(([ch, c]) => {
        if (c !== cls) { flush(); cls = c; }
        run += ch;
      });
      flush();
    });
    return html;
  }

  const motto = document.querySelector(".motto");
  const cmd = document.querySelector(".cmd");
  const dir = cmd.querySelector("b");
  const dirHead = document.querySelector(".dir-head");
  const nav = document.querySelector('nav[aria-label="Main"]');
  const dirFoot = nav.nextElementSibling;
  const saved = [motto, dir, dirHead].map(n => [n, n.innerHTML]);
  const mottoText = motto.textContent, dirText = dir.textContent;
  const headText = dirHead.innerHTML.split(/<br\s*\/?>/i);
  const rest = [...document.body.children].filter(n => logo.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);

  const show = n => {
    n.classList.remove("fd-hide");
    if (n.getAttribute("class") === "") n.removeAttribute("class");
  };
  function typed(n, text, count, caret) {
    let h = esc(text.slice(0, count));
    if (count < text.length) {
      if (caret) h += '<b class="fd-caret">' + esc(text[count]) + "</b>";
      h += '<b class="fd-ghost">' + esc(text.slice(count + (caret ? 1 : 0))) + "</b>";
    } else if (caret) h += '<b class="fd-caret fd-after"></b>';
    n.innerHTML = h;
  }
  const steps = [];
  const step = (ms, fn) => steps.push([ms, fn]);
  const mottoChunks = 8;
  for (let i = 1; i <= mottoChunks; i++) step(120 + (i - 1) * 50, () => {
    show(motto);
    const count = Math.ceil(mottoText.length * i / mottoChunks);
    /* The intro cursor ends on the full motto; at 1000 ms the saved persistent cursor takes over. */
    motto.innerHTML = esc(mottoText.slice(0, count)) +
      '<b class="fd-caret motto-intro-cursor" aria-hidden="true"></b>' +
      (count < mottoText.length ? '<b class="fd-ghost">' + esc(mottoText.slice(count)) + "</b>" : "");
  });
  step(1000, () => {motto.innerHTML = saved[0][1]; show(cmd); typed(dir, dirText, 0, true); });
  step(1200, () => typed(dir, dirText, 1, true));
  step(1320, () => typed(dir, dirText, 2, true));
  step(1440, () => typed(dir, dirText, 3, true));
  step(1620, () => {
    dir.innerHTML = saved[1][1];
    dirHead.innerHTML = '<span>' + headText[0] + '</span><br><span class="fd-hide">' + headText[1] + "</span>";
    show(dirHead);
  });
  step(1740, () => show(dirHead.lastElementChild));
  [...nav.querySelectorAll(".dir > li")].forEach((li, i) => step(1860 + i * 120, () => show(li)));
  step(2460, () => show(dirFoot));
  const BOOT = 2700;


  let raf = 0, running = false, start = 0, settled = false, next = 0;
  const guard = () => { if (window.fdGuard) window.fdGuard(true); };
  let lastGuard = 0;
  function finish() {
    cancelAnimationFrame(raf);
    running = false;
    logo.innerHTML = original;
    saved.forEach(([n, html]) => { if (n.innerHTML !== html) n.innerHTML = html; });
    document.querySelectorAll(".fd-hide").forEach(show);
    root.classList.remove("fd-boot");
    removeEventListener("pointerdown", skip, true);
    removeEventListener("keydown", skip, true);
    removeEventListener("focusin", focus, true);
    if (window.fdGuard) window.fdGuard(false);
    unhide();
  }
  function skip(e) {
    if (e.type === "keydown" && ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
    finish();
  }
  function focus(e) {
    const t = e.target;
    if (t && t.id !== "dos-command" && t.closest && (t.closest(".fd-hide") || nav.contains(t))) finish();
  }
  function tick(now) {
    try {
      const t = Math.max(0, now - start);
      if (t - lastGuard > 500) { lastGuard = t; guard(); }
      if (t < DRAW) logo.innerHTML = frame(t);
      else {
        if (!settled) { settled = true; logo.innerHTML = original; }
        const b = t - DRAW;
        while (next < steps.length && steps[next][0] <= b) steps[next++][1]();
        if (b >= BOOT) return finish();
      }
      raf = requestAnimationFrame(tick);
    } catch (e) {
      finish();
      throw e;
    }
  }
  function play(scroll) {
    if (motion.matches) { finish(); return false; }
    cancelAnimationFrame(raf);
    try {
      if (running) {
        saved.forEach(([n, html]) => { n.innerHTML = html; });
      }
      logo.innerHTML = frame(0);
      rest.forEach(n => n.classList.add("fd-hide"));
      nav.querySelectorAll(".dir > li").forEach(li => li.classList.add("fd-hide"));
      show(nav);
      root.classList.add("fd-boot");
      running = true;
      settled = false;
      next = 0;
      lastGuard = 0;
      try { sessionStorage.setItem(KEY, "1"); } catch (e) {}
      unhide();
      start = performance.now();
      addEventListener("pointerdown", skip, true);
      addEventListener("keydown", skip, true);
      addEventListener("focusin", focus, true);
      guard();
      raf = requestAnimationFrame(tick);
      if (scroll) logo.scrollIntoView({ block: "start", behavior: "instant" });
      return true;
    } catch (e) {
      finish();
      throw e;
    }
  }
  motion.addEventListener("change", () => { if (motion.matches) finish(); });
  window.FDTitle = { play: () => play(true), finish, get running() { return running; } };

  let played = false;
  try { played = sessionStorage.getItem(KEY) === "1"; } catch (e) {}
  if (played || motion.matches) return unhide();
  /* Start once the VGA font is ready so glyph widths are final. */
  const go = () => { if (root.classList.contains("fd-title-wait") || !window.fdExpired) play(false); };
  if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(go);
  else go();
})();
