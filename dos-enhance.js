/* Optional DOS enhancements; pages also work without JavaScript. */
(() => {
  "use strict";
  const base = new URL(".", document.currentScript.src).href;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const on = (n, t, f) => n.addEventListener(t, f);
  const el = (tag, cls, children = [], attrs = {}) => {
    const n = document.createElement(tag);
    n.className = cls;
    n.append(...[].concat(children));
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  const btn = (cls, text, f) => {
    const b = el("button", cls, text, { type: "button" });
    on(b, "click", f);
    return b;
  };
  const link = (text, href) => el("a", "", text, { href });
  const live = (tag, cls = "") => el(tag, cls, [], { "aria-live": "polite" });
  const url = p => new URL(p, base).href;
  const B = "\\";
  /* Sound: shareable sets */
  const videos = $(".video-list");
  if (videos) {
    const sets = $$("a", videos), frame = $(".video-embed iframe");
    const status = live("div"), shared = link("", "");
    const copy = btn("dos-button", "[Copy link]", () => {
      const fallback = () => {
        shared.textContent = shared.href;
        getSelection().selectAllChildren(shared);
        copy.textContent = "[Select and copy the link]";
      };
      if (!navigator.clipboard) return fallback();
      navigator.clipboard.writeText(shared.href).then(() => {
        copy.textContent = "[Copied]";
      }, fallback);
    });
    const bar = el("div", "now-playing", [status, shared, " ", copy]);
    videos.after(bar);
    const idOf = a => a.href.split("/embed/")[1].split("?")[0];
    const select = a => {
      sets.forEach(s => s === a ? s.setAttribute("aria-current", "true") : s.removeAttribute("aria-current"));
      status.textContent = "NOW PLAYING: " + [$(".video-list-title", a), $(".video-list-meta", a)].map(n => n.textContent).join(" · ");
      shared.href = location.pathname + location.search + "#" + a.id;
      shared.textContent = "floppydisko.com/sound#" + a.id;
      copy.textContent = "[Copy link]";
      bar.classList.add("is-active");
    };
    sets.forEach(a => on(a, "click", e => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      select(a);
      if (location.hash !== "#" + a.id) history.pushState(null, "", "#" + a.id);
    }));
    const fromHash = () => sets.forEach(a => {
      const h = location.hash.slice(1);
      if (h !== a.id && h !== idOf(a)) return;
      select(a);
      const src = "https://www.youtube.com/embed/" + idOf(a);
      if (frame.src !== src) frame.src = src;
      videos.scrollTop += a.getBoundingClientRect().top - videos.getBoundingClientRect().top - 2;
      a.scrollIntoView({ block: "center", behavior: "instant" });
    });
    on(window, "hashchange", fromHash);
    fromHash();
    if (!bar.classList.contains("is-active")) select(sets[0]);
  }
  /* Homepage: archive and viewer */
  const posters = $(".posters");
  if (posters && window.HTMLDialogElement) {
    const flyers = $$(".event img, .posters img");
    let current = 0, opener, touch;
    let webpSupport = null;
    const supportsWebp = () => {
      if (webpSupport === null) {
        try { webpSupport = document.createElement("canvas").toDataURL("image/webp").indexOf("data:image/webp") === 0; }
        catch (e) { webpSupport = false; }
      }
      return webpSupport;
    };
    const title = el("h2", "", [], { id: "view-title" }), caption = live("p"), image = el("img", "");
    const counter = el("span", "view-count");
    caption.id = "view-caption";
    const show = i => {
      current = (i + flyers.length) % flyers.length;
      const f = flyers[current], item = f.closest("li");
      title.textContent = "VIEW.EXE — " + (item ? item.dataset.event : $(".event h3").textContent);
      if (f.dataset.viewWebp && supportsWebp()) image.src = f.dataset.viewWebp;
      else image.src = f.dataset.viewFallback || f.src;
      image.alt = f.alt;
      const name = f.dataset.file || decodeURIComponent(f.src.split("/").pop());
      const m = name.match(/^(\d\d)(\d\d)(\d\d)-/);
      const date = m ? m[2] + "-" + m[3] + "-" + m[1] : item ? item.lastElementChild.textContent : "";
      counter.textContent = String(item ? current : 1).padStart(2, "0") + "/" + String(item ? flyers.length - 1 : flyers.length).padStart(2, "0");
      caption.replaceChildren(
        (item ? counter.textContent + " · " + item.dataset.venue : "Pershing") + " · " + date,
        el("span", "sr", ". " + f.alt)
      );
    };
    const keyButton = (key, label, accessible, fn, reverse = false) => {
      const b = btn("dos-button", "", fn);
      const cap = el("span", "keycap", key);
      if (reverse) b.append(label, cap);
      else b.append(cap, label);
      b.setAttribute("aria-label", accessible);
      return b;
    };
    const dialog = el("dialog", "view-exe", [title, image, caption, el("div", "dos-actions", [
      keyButton("◄", "Prev", "Previous flyer", () => show(current - 1)),
      keyButton("►", "Next", "Next flyer", () => show(current + 1), true),
      keyButton("Esc", "Exit", "Esc=Exit", () => dialog.close()),
      counter
    ])], { "aria-labelledby": "view-title", "aria-describedby": "view-caption" });
    document.body.append(dialog);
    on(dialog, "keydown", e => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        show(current + (e.key === "ArrowRight" ? 1 : -1));
      }
    });
    on(dialog, "close", () => opener.focus({ preventScroll: true }));
    on(dialog, "touchstart", e => { touch = e.touches.length === 1 ? e.touches[0] : null; });
    on(dialog, "touchend", e => {
      if (!touch) return;
      const dx = e.changedTouches[0].clientX - touch.clientX;
      const dy = e.changedTouches[0].clientY - touch.clientY;
      touch = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) show(current + (dx < 0 ? 1 : -1));
    });
    posters.id = "poster-strip";
    const archive = el("ul", "archive-list", [], { id: "archive-list", hidden: "", "aria-label": "Event history list" });
    const row = cells => el("button", "archive-row", cells.map(t => el("span", "", t)));
    flyers.forEach((f, i) => {
      const viewer = b => {
        b.type = "button";
        b.setAttribute("aria-haspopup", "dialog");
        on(b, "click", () => {
          opener = b;
          $$(".posters .flyer-button.color").forEach(n => n.classList.remove("color"));
          if (b.classList.contains("flyer-button")) b.classList.add("color");
          show(i);
          dialog.showModal();
        });
        return b;
      };
      const b = viewer(el("button", "flyer-button"));
      const target = f.parentElement && f.parentElement.tagName === "PICTURE" ? f.parentElement : f;
      target.before(b);
      b.append(target);
      const item = f.closest("li");
      if (!item) return;
      const name = (f.dataset.file || decodeURIComponent(f.src.split("/").pop()));
      const m = name.match(/^(\d\d)(\d\d)(\d\d)-/);
      archive.append(el("li", "", viewer(row([
        name, m ? "20" + m[1] + "-" + m[2] + "-" + m[3] : item.lastElementChild.textContent,
        item.dataset.event || f.alt, item.dataset.venue || ""
      ]))));
    });
    posters.after(archive);
    const heading = posters.previousElementSibling;
    const toggle = btn("dos-button history-toggle", "[List view]", () => {
      const isList = archive.hidden;
      archive.hidden = !isList;
      posters.hidden = isList;
      toggle.setAttribute("aria-pressed", String(isList));
      $("b", heading).textContent = isList ? "dir history" : "dir history /w";
    });
    toggle.setAttribute("aria-pressed", "false");
    toggle.setAttribute("aria-controls", "poster-strip archive-list");
    heading.append(" ", toggle);
  }
  /* Footer command prompt */
  const cursor = $(".footer .cursor");
  if (cursor) {
    const line = cursor.parentElement, output = live("div", "dos-output");
    output.id = "dos-output";
    const input = el("input", "dos-input", [], {
      id: "dos-command", autocomplete: "off", autocapitalize: "characters",
      spellcheck: "false", enterkeyhint: "go", "aria-controls": output.id
    });
    line.removeAttribute("aria-hidden");
    line.classList.add("dos-line");
    $$("span", line).forEach(n => n.setAttribute("aria-hidden", "true"));
    line.append(el("label", "sr", "DOS command; enter HELP for available commands", { for: input.id }), input);
    line.after(output);
    const sync = () => line.classList.toggle("is-active", document.activeElement === input || !!input.value);
    ["focus", "blur", "input"].forEach(t => on(input, t, sync));
    on(line, "click", () => input.focus());
    const pages = { home: "", about: "about-us.html", sound: "sound.html", artists: "artists.html",
      booking: "booking.html", radio: "radio.html", shop: "https://floppydisko.bandcamp.com" };
    const artists = "dr-dak hubbble aitchdub mmunoz synchrolyst dan-tender lumonics dro".split(" ");
    artists.forEach(a => pages[a.replace("-", "")] = "epk/" + a + "/");
    const dest = k => new URL(pages[k], base).href;
    const action = c => {
      const a = link(c, "#dos-output");
      on(a, "click", e => { e.preventDefault(); run(c); input.focus({ preventScroll: true }); });
      return a;
    };
    const list = entries => el("ul", "dos-links", entries.map(n => el("li", "", n)));
    const home = "CD " + B;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let disco = null, discoRequest = 0, discoLoad = null, waveTimer = 0;
    function stopDisco() {
      discoRequest++;
      if (disco) { disco.dispose(); disco = null; }
    }
    function loadDisco() {
      if (window.FDDisco) return Promise.resolve();
      if (!discoLoad) discoLoad = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = url("disco.js");
        script.onload = resolve;
        script.onerror = () => { script.remove(); discoLoad = null; reject(new Error("DISCO.EXE unavailable")); };
        document.head.append(script);
      });
      return discoLoad;
    }
    const logo = $(".ascii");
    function wave() {
      if (!logo || motion.matches) return;
      if (!logo.dataset.wave) {
        const walker = document.createTreeWalker(logo, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        let col = 0;
        nodes.forEach(node => {
          const chars = [...node.textContent];
          const frag = document.createDocumentFragment();
          const decoration = !!node.parentElement.closest(".ascii i");
          chars.forEach(ch => {
            if (decoration && ch === ":") {
              const span = el("span", "wave-char", ch);
              span.style.animationDelay = Math.round(Math.min(col, 100) / 100 * 600) + "ms";
              frag.append(span);
            } else frag.append(ch);
            col = ch === "\n" ? 0 : col + 1;
          });
          if (decoration) node.replaceWith(frag);
        });
        logo.dataset.wave = "1";
      }
      clearTimeout(waveTimer);
      logo.classList.remove("wave");
      void logo.offsetWidth;
      logo.classList.add("wave");
      logo.scrollIntoView({ block: "start", behavior: "instant" });
      waveTimer = setTimeout(() => logo.classList.remove("wave"), 1100);
    }
    on(motion, "change", () => {
      if (motion.matches && logo) { clearTimeout(waveTimer); logo.classList.remove("wave"); }
    });

    function run(raw) {
      const c = raw.trim().replace(/\s+/g, " ").toUpperCase();
      if (!c) return;
      input.value = "";
      sync();
      if (c === "CLS") { stopDisco(); output.textContent = ""; return; }
      if (c === "STOP") { stopDisco(); return; }
      if (c === "DISCO.EXE" || c === "DISCO") stopDisco();
      const out = el("div", "", el("div", "dos-echo", "A:" + B + ">" + c));
      let key = c.replace(/^(TYPE|CD) /, "").replace(/\.(TXT|EXE|BAT|HTM)$/, "").toLowerCase().replace(/ø/g, "o").replace(/[^a-z0-9]/g, "");
      if (c === home || c === "CD /") key = "home";
      if (c === "HELP" || c === "?") {
        const commands = [
          ["DIR", "List pages"], ["DIR /A", "Show hidden files"],
          ["TYPE ABOUT.TXT", "About us"], ["SOUND", "Mixes and sets"],
          ["RADIO", "Tune in to Floppy Disko Radio"], ["ARTISTS", "Meet the artists"], ["BOOKING", "Book a DJ"],
          ["SHOP", "Our Bandcamp"], ["HOME", "Homepage"],
          [home, "Homepage"], ["DISCO.EXE", "Spin the disco ball"],
          ["STOP", "Close the disco ball"], ["FORMAT A:", "Keep it floppy"],
          ["CLS", "Clear output"], ["TITLE", "Replay the title animation"], ["MOTION", "Turn logo motion on or off"]
        ];
        out.append(el("ul", "dos-links dos-help", commands.map(([c, d]) =>
          el("li", "", [action(c), el("span", "", d)]))),
          el("div", "dos-help-label", "ARTISTS" + B),
          list(artists.map(a => action(a === "dro" ? "DRØ" : a.replace("-", " ").toUpperCase()))));
      } else if (c === "DIR") {
        out.append(el("div", "dir-head", "Volume in drive A is FLOPPY DISKO"),
          el("ul", "dos-links dos-directory", [
            ["ABOUT.TXT", "about"], ["SOUND.EXE", "sound"], ["ARTISTS <DIR>", "artists"],
            ["BOOKING.BAT", "booking"], ["SHOP.COM", "shop"]
          ].map(([name, k]) => el("li", "", link(name, dest(k))))),
          el("div", "dir-foot", "6 item(s)    1,457,664 bytes free"));
      } else if (c === "DIR /A") {
        out.append(el("div", "", "You found a disk someone left under the dance floor."),
          link("SECRET.DSK", "https://posh.vip/e/new-years-eve-at-pershing"),
          " — Secret Disco: Electric Rodeo · NYE at Pershing (12/31)",
          el("div", "", ["More secret shows: ", link("@floppy_disko", "https://instagram.com/floppy_disko")]));
      } else if (c === "MOTION" || c === "MOTION ON" || c === "MOTION OFF") {
        const m = window.FDMotion;
        if (!logo || !m) out.append("Logo motion is on the homepage.");
        else if (motion.matches) out.append("Reduced motion is on: the logo stays still.");
        else {
          const on = c === "MOTION ON" || (c === "MOTION" && !m.on);
          m.set(on);
          out.append(on ? "Logo motion on." : "Logo motion off.");
        }
      } else if (c === "TITLE" || c === "TITLE.ANS" || c === "LOGO") {
        if (logo && window.FDTitle) {
          out.append(motion.matches ? "Reduced motion is on: showing the title." : "Loading TITLE.ANS...");
          window.FDTitle.play();
        } else out.append("TITLE.ANS is on the homepage: ", link("HOME", dest("home")));
      } else if (c === "FORMAT A:") {
        out.append("Keep it floppy, never sloppy.");
        wave();
      } else if (c === "DISCO.EXE" || c === "DISCO") {
        const request = discoRequest;
        loadDisco().then(() => {
          if (request !== discoRequest || !out.isConnected) return;
          disco = window.FDDisco(out);
          const instance = disco;
          disco.close.addEventListener("click", () => {
            instance.dispose();
            if (disco === instance) disco = null;
            input.focus({ preventScroll: true });
          });
          out.scrollIntoView({ block: "nearest", behavior: "instant" });
        }).catch(() => {
          if (request === discoRequest && out.isConnected) out.append("DISCO.EXE could not load. Try again.");
        });
      }else if (Object.prototype.hasOwnProperty.call(pages, key)) return location.assign(dest(key));
      else out.append("Bad command or file name. Try ", action("HELP"), ".");
      output.append(out);
      if ((c !== "FORMAT A:" && c !== "TITLE" && c !== "TITLE.ANS" && c !== "LOGO") || !logo || motion.matches) out.scrollIntoView({ block: "nearest" });
    }
    on(input, "keydown", e => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); run(input.value); }
    });
  }
})();
