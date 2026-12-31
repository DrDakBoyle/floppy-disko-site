(() => {
const logo = document.querySelector("pre.ascii");if (!logo) return;const root = document.documentElement, reduced = matchMedia("(prefers-reduced-motion: reduce)");const q = new URLSearchParams(location.search).get("motion");const mode = /^(shimmer|spin|combo|off)$/.test(q) ? q : "wobble";let off = false;try { off = localStorage.getItem("fd-motion") === "off" } catch (e) {}
const original = logo.innerHTML;const wobbles = /^(wobble|combo)$/.test(mode), shimmers = /^(shimmer|combo)$/.test(mode);let visible = true, timer = 0, active = 0, paused = 0, dots = [], record = null, tick = 0;
function wrapRows() {
if (logo.querySelector(".fd-row")) return;const frag = document.createDocumentFragment();let row, y = 0;const fresh = () => { row = document.createElement("span"); row.className = "fd-row"; row.style.setProperty("--y", y++); };fresh();(function walk(src, dst) {
src.childNodes.forEach(c => {
if (c.nodeType !== 3) { const copy = c.cloneNode(false); dst.append(copy); return walk(c, copy); }
c.textContent.split("\n").forEach((part, i) => {
if (i) { dst = row; frag.append(row, "\n"); fresh(); }
if (part) dst.append(part);});});})(logo, row);frag.append(row);logo.replaceChildren(frag);}
function wrapDots() {
if (dots.length) return;logo.querySelectorAll("i").forEach(i => {
const text = i.textContent;i.textContent = "";for (const ch of text) {
const s = document.createElement("span");s.textContent = ch;i.append(s);if (ch === ":") dots.push(s);}
});}
function makeRecord() {
if (record) return;record = document.createElement("pre");record.className = "fd-record";record.ariaHidden = "true";record.frames = Array.from({ length: 12 }, (_, f) => {
let out = "";for (let y = 0; y < 8; y++) {
let line = "";for (let x = 0; x < 16; x++) {
const nx = (x - 7.5) / 7.8, ny = (y - 3.5) / 3.9, d = Math.hypot(nx, ny);if (d > 1) { line += " "; continue; }
const rel = ((Math.atan2(ny, nx) - f / 12 * Math.PI * 2) % 6.2832 + 6.2832) % 6.2832;const bite = d > .5 && ((rel > .35 && rel < 1.05) || (rel > 3.49 && rel < 4.19));const groove = d > .62 && d < .8 && ((rel > 1.7 && rel < 2.6) || (rel > 4.84 && rel < 5.74));line += d < .1 ? "." : d < .36 ? "@" : bite ? "%" : groove ? "*" : "#";}
out += line.trimEnd() + (y < 7 ? "\n" : "");}
return out.replace(/[#@%*.]/g, ch => '<b class="r-' + { "#": "p", "@": "y", "%": "w", "*": "g", ".": "k" }[ch] + '">' + ch + "</b>");});logo.after(record);}
const introBusy = () => root.classList.contains("fd-title-wait") || root.classList.contains("fd-boot") || !!(window.FDTitle && window.FDTitle.running);const allowed = () => !off && mode !== "off" && !reduced.matches;
function shimmerStep() {
const t = tick++ / 20, band = (t * .12) % 1.6 - .3;dots.forEach((d, i) => {
const p = (i * 37 % 101) / 101 * .7 + (i * 53 % 29) / 29 * .3;const r = Math.sin(i * 13 + Math.floor(t * 3) * 78) * 43758, rnd = r - Math.floor(r);const cls = Math.abs(p - band) < .07 && rnd > .25 ? "fd-tw-y" : rnd > .965 ? "fd-tw-c" : "";if (d.className !== cls) d.className = cls;});}
function startTimer() {
clearInterval(timer);timer = setInterval(() => {
if (shimmers) shimmerStep();if (mode === "spin") {
const f = Math.floor(performance.now() / 161.3) % 12;if (record.dataset.f != f) { record.innerHTML = record.frames[f]; record.dataset.f = f; }
}
}, mode === "spin" ? 100 : 50);}
function clear() {
clearInterval(timer);timer = 0;active = paused = false;logo.classList.remove("fd-wobble");dots.forEach(d => { d.className = ""; });root.classList.remove("fd-motion-paused");}
function restore() {
clear();if (logo.querySelector(".fd-row, .ascii i span")) logo.innerHTML = original;dots = [];if (record) record.remove();record = null;}
function sync() {
if (!allowed() || introBusy()) { if (active || record) restore(); return; }
if (!visible || document.hidden) {
if (active && !paused) { clearInterval(timer); timer = 0; paused = true; root.classList.add("fd-motion-paused"); }
return;}
if (active && paused) {
paused = false;root.classList.remove("fd-motion-paused");if (shimmers || mode === "spin") startTimer();return;}
if (active && (mode === "spin" || logo.querySelector(".fd-row, .ascii i span"))) return;active = true;if (wobbles) { wrapRows(); logo.classList.add("fd-wobble"); }
if (shimmers) { wrapDots(); shimmerStep(); }
if (mode === "spin") { makeRecord(); record.hidden = false; }
if (shimmers || mode === "spin") startTimer();}

new IntersectionObserver(e => { visible = e[e.length - 1].isIntersecting; sync(); }).observe(logo);document.addEventListener("visibilitychange", sync);reduced.addEventListener("change", sync);new MutationObserver(() => sync()).observe(logo, { childList: true });
window.FDMotion = {
mode,
set(on) {
off = !on;try { localStorage.setItem("fd-motion", on ? "on" : "off"); } catch (e) {}
sync();},
get on() { return !off && mode !== "off" },
get active() { return active ? mode : ""; }
};document.fonts.ready.then(sync);})();