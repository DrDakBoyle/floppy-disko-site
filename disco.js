/* DISCO.EXE: eight 3D frames, generated only when first requested. */
(() => {
  let frames;
  function bake() {
    frames = Array.from({ length: 8 }, (_, f) => {
      const t = f / 8 * Math.PI * 2 / 16;
      let text = "";
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 32; x++) {
          const nx = (x + .5) / 16 - 1, ny = (y + .5) / 8 - 1;
          const d = nx * nx + ny * ny;
          if (d > 1) { text += " "; continue; }
          const nz = Math.sqrt(1 - d);
          const u = (Math.atan2(nx, nz) + t) / (Math.PI * 2) * 16;
          const v = (Math.asin(ny) / Math.PI + .5) * 8;
          const col = Math.floor(u), row = Math.floor(v);
          if (u - col < .14) { text += " "; continue; }
          const lon = (col + .5) / 16 * Math.PI * 2 - t;
          const lat = ((row + .5) / 8 - .5) * Math.PI;
          const n = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
          const k = -.45 * 2 * n[2] * n[0] - .55 * 2 * n[2] * n[1] + .7 * (2 * n[2] * n[2] - 1);
          const tile = ((col % 16) + 16) % 16;
          const sparkle = (tile * 5 + row * 3) % 7 === 0;
          if (k > .97) text += u - col < .65 && Math.abs(v - row - .5) < .35 ? "☼" : "*";
          else if (k > .85) text += "*";
          else if (sparkle && k > -.15 && Math.abs(u - col - .5) < .22) text += "*";
          else if (k > .4) text += "@";
          else if (k > 0) text += "%";
          else text += ":";
        }
        if (y < 15) text += "\n";
      }
      return text.replace(/[☼*@%:]+/g, run => {
        const c = run[0];
        const cls = c === "*" || c === "☼" ? "glint" : c === "@" ? "lit" : c === "%" ? "mid" : "shadow";
        return '<span class="' + cls + '">' + run + "</span>";
      });
    });
  }
  window.FDDisco = container => {
    if (!frames) bake();
    const box = document.createElement("div");
    box.className = "disco";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "DISCO.EXE spinning disco ball");
    box.setAttribute("aria-live", "off");
    box.innerHTML = '<div class="window-title" aria-hidden="true">DISCO.EXE</div>' +
      '<div class="disco-chain" aria-hidden="true">│</div>' +
      '<pre class="disco-ball" aria-hidden="true"></pre>' +
      '<button class="dos-button" type="button">[Close]</button>';
    const ball = box.querySelector("pre"), close = box.querySelector("button");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const still = Math.max(0, frames.findIndex(f => f.includes("☼")));
    let current = still, visible = true, timer = 0;
    const render = () => { ball.innerHTML = frames[current]; ball.dataset.frame = String(current); };
    function sync() {
      clearInterval(timer);
      timer = 0;
      if (motion.matches) { current = still; render(); }
      box.dataset.state = motion.matches ? "static" : visible && !document.hidden ? "playing" : "paused";
      if (!motion.matches && visible && !document.hidden) {
        timer = setInterval(() => { current = (current + 1) % 8; render(); }, 80);
      }
    }
    const observer = new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      sync();
    });
    function dispose() {
      clearInterval(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
      container.remove();
    }
    render();
    container.append(box);
    observer.observe(box);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    sync();
    return { close, dispose };
  };
})();
