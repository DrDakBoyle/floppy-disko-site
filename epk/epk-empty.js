/* Floppy Disko artist pages: hide content blocks until they have real content. */
(() => {
  'use strict';
  const MARK = 'data-epk-hidden';
  const SKIP = 'script,style,template,noscript,.placeholder,.placeholder-row';
  const HEAD = 'h1,h2,h3,h4,h5,h6';
  const failed = new WeakMap();
  let timer = null;
  let running = false;

  const clean = s => (s || '').replace(/[\u00a0\u200b-\u200d\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  const placeholder = /^(?:[-–—•·.…]+|todo|tbd|tba|n\/a|placeholder|coming soon|content coming soon|pr[oó]ximamente|muy pronto)[.!…]*$/i;
  const meaningful = s => { const t = clean(s); return !!t && !placeholder.test(t); };
  const valid = v => {
    const t = clean(v);
    return !!t && t !== '#' && !/^(?:about:blank|javascript:)/i.test(t);
  };

  function excluded(el) {
    return el.hidden || el.matches(SKIP) || el.style.display === 'none' || el.getAttribute('aria-hidden') === 'true';
  }
  function inactive(el, root) {
    for (let n = el; n; n = n.parentElement) {
      if (excluded(n)) return true;
      if (n === root) break;
    }
    return false;
  }
  function hide(el) {
    if (!el.hidden) {
      el.hidden = true;
      el.setAttribute(MARK, '');
    }
  }
  function imageOK(img) {
    const src = clean(img.getAttribute('src'));
    const srcset = clean(img.getAttribute('srcset'));
    const picture = img.parentElement && img.parentElement.tagName === 'PICTURE';
    const sources = picture && [...img.parentElement.querySelectorAll('source')].some(s => valid(s.getAttribute('srcset')));
    if (!valid(src) && !valid(srcset) && !sources) return false;
    if (/^data:(?:image\/(?:gif|png|svg\+xml))?[,;]?$/i.test(src) && !srcset && !sources) return false;
    return failed.get(img) !== (img.getAttribute('src') || '') ;
  }
  function embedOK(el) {
    if (el.tagName === 'IFRAME') return valid(el.getAttribute('src')) || !!clean(el.getAttribute('srcdoc'));
    if (el.tagName === 'OBJECT') return valid(el.getAttribute('data'));
    return valid(el.getAttribute('src')) || [...el.querySelectorAll('source')].some(s => valid(s.getAttribute('src')));
  }

  // Collect meaningful content from one or more roots.
  function content(...roots) {
    const result = {text:[], images:0, embeds:0, links:0, items:0, quotes:0};
    function visit(el, root) {
      if (el.nodeType === 3) {
        const t = clean(el.nodeValue);
        if (t) result.text.push(t);
        return;
      }
      if (el.nodeType !== 1) return;
      if (excluded(el) || el.matches(HEAD) || el.matches('figcaption,thead')) return;
      if (el.matches('p,li,blockquote,q') && placeholder.test(clean(el.textContent)) && !el.querySelector('img,iframe,video,audio')) return;
      if (el.tagName === 'IMG') {
        if (imageOK(el)) result.images++;
        return;
      }
      if (el.matches('iframe,video,audio,embed,object')) {
        if (embedOK(el)) result.embeds++;
        return;
      }
      if (el.tagName === 'A' && valid(el.getAttribute('href'))) {
        const t = clean(el.textContent);
        if (meaningful(t) || el.getAttribute('aria-label')) result.links++;
      }
      if (el.matches('li,tr,.next')) {
        if (meaningful(el.textContent)) result.items++;
      }
      if (el.matches('blockquote,q') && meaningful(el.textContent)) result.quotes++;
      [...el.childNodes].forEach(n => visit(n, root));
    }
    roots.forEach(r => {
      // The root of a section may itself be hidden by us only after evaluation.
      if (r.nodeType === 1 && r.matches('section,main > .posters')) {
        if (r.hidden) return;
        [...r.childNodes].forEach(n => visit(n, r));
      } else visit(r, r);
    });
    result.hasText = meaningful(result.text.join(' '));
    result.any = !!(result.hasText || result.images || result.embeds || result.links);
    return result;
  }

  function dateValue(v, endOfDay) {
    v = clean(v);
    if (!v) return NaN;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return Date.parse(v);
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return NaN;
    if (endOfDay) dt.setDate(dt.getDate() + 1);
    return dt.getTime();
  }
  function expiry(el) {
    if (el.hasAttribute('data-expires')) return dateValue(el.getAttribute('data-expires'), false);
    if (el.hasAttribute('data-date')) return dateValue(el.getAttribute('data-date'), true);
    if (el.tagName === 'TIME' && el.hasAttribute('datetime')) return dateValue(el.getAttribute('datetime'), true);
    return null;
  }
  const dated = '[data-expires],[data-date],time[datetime]';
  function gigExpiry(gig) {
    const own = expiry(gig);
    if (own !== null) return own;
    const child = gig.querySelector(dated);
    return child ? expiry(child) : null;
  }

  function typeOf(sec) {
    const id = sec.id.toLowerCase();
    const h = [...sec.children].find(e => e.matches(HEAD));
    const title = clean(h && h.textContent).toLowerCase();
    if (id === 'next-up' || id === 'upcoming' || title === 'next up') return 'next';
    if (['photos','gallery'].includes(id)) return 'photos';
    if (['shows','venues','gigs'].includes(id)) return 'shows';
    if (id === 'discography' || (id === 'mixes' && ['discography','discografía'].includes(title))) return 'discography';
    if (['mixes','videos'].includes(id)) return 'media';
    if (id === 'press') return 'press';
    return 'generic';
  }

  let observer;
  function update() {
    const main = document.querySelector('main');
    if (!main || running) return;
    running = true;
    if (observer) observer.disconnect();
    const now = Date.now();
    let nextAt = Infinity;
    const track = at => { if (at !== null && Number.isFinite(at) && at > now) nextAt = Math.min(nextAt, at); };

    try {
      document.querySelectorAll('[' + MARK + ']').forEach(el => {
        el.hidden = false;
        el.removeAttribute(MARK);
      });

      // Tech rider remains controlled by its existing availability check.
      document.querySelectorAll('[data-rider-pending]').forEach(el => { el.hidden = true; });

      document.querySelectorAll(dated).forEach(el => track(expiry(el)));

      main.querySelectorAll('.next, li, tr, article').forEach(el => {
        const sec = el.closest('section');
        if (!sec || typeOf(sec) !== 'next') return;
        const at = gigExpiry(el);
        if (at !== null && (!Number.isFinite(at) || now >= at)) hide(el);
      });

      main.querySelectorAll('img').forEach(img => {
        if (!imageOK(img)) hide(img);
      });
      main.querySelectorAll('figure').forEach(fig => {
        const sec = fig.closest('section');
        const imgs = [...fig.querySelectorAll('img')];
        if (sec && typeOf(sec) === 'photos') {
          if (!imgs.some(img => !inactive(img, fig.parentElement) && imageOK(img))) hide(fig);
        } else if (!content(fig).any) hide(fig);
      });

      main.querySelectorAll('li,tbody tr').forEach(el => {
        if (!content(el).any) hide(el);
      });
      main.querySelectorAll('ul,ol').forEach(el => {
        if (!content(el).any) hide(el);
      });
      main.querySelectorAll('p,blockquote,q').forEach(el => {
        if (!content(el).any) hide(el);
      });

      // Subheadings with nothing before the next heading of the same or higher level.
      [...main.querySelectorAll('h3,h4,h5,h6')].reverse().forEach(h => {
        const level = Number(h.tagName[1]);
        const group = [];
        for (let n = h.nextSibling; n; n = n.nextSibling) {
          if (n.nodeType === 1 && n.matches(HEAD) && Number(n.tagName[1]) <= level) break;
          group.push(n);
        }
        if (!content(...group).any) hide(h);
      });

      main.querySelectorAll('section, :scope > .posters').forEach(sec => {
        if (sec.id === 'tech-rider' || sec.hasAttribute('data-rider-pending') || sec.hasAttribute('data-rider')) return;
        if (sec.hidden) return;
        const c = content(sec);
        let show = c.any;
        switch (typeOf(sec)) {
          case 'photos':
            show = c.images > 0;
            break;
          case 'shows':
            show = c.items > 0 || (!sec.querySelector('ul,ol,table') && (c.links > 0 || c.embeds > 0));
            break;
          case 'discography':
            // Keep additional, separately headed content (for example DRØ's genres).
            show = c.items > 0 || c.embeds > 0 || [...sec.querySelectorAll('h3,h4')].some(h => !h.hidden);
            break;
          case 'media':
            show = c.embeds > 0 || c.items > 0 || c.links > 0;
            break;
          case 'press':
            show = c.quotes > 0 || c.items > 0 || c.links > 0 || (c.hasText && !!sec.querySelector('p'));
            break;
          case 'next': {
            const own = expiry(sec);
            if (own !== null) {
              show = Number.isFinite(own) && now < own && c.any;
            } else {
              const gigs = [...sec.querySelectorAll('.next,li,tr,article,' + dated)];
              show = gigs.some(g => {
                if (inactive(g, sec)) return false;
                const at = gigExpiry(g);
                return at !== null && Number.isFinite(at) && now < at && content(g).any;
              }) || (sec.hasAttribute('data-date') && false);
            }
            break;
          }
        }
        if (!show) hide(sec);
      });

      // Remove the divider from the first visible section when earlier ones are hidden.
      let first = true;
      [...main.children].filter(el => el.matches('.row')).forEach(row => {
        row.removeAttribute('data-epk-first');
        if (!row.hidden && first) {
          if (row.previousElementSibling && row.previousElementSibling.hidden) row.setAttribute('data-epk-first', '');
          first = false;
        }
      });

      const normalize = p => p.replace(/index\.html$/, '').replace(/\/$/, '') || '/';
      document.querySelectorAll('a[href*="#"]').forEach(a => {
        if (a.closest('.langs')) return;
        const raw = a.getAttribute('href') || '';
        let url;
        try { url = new URL(raw, location.href); } catch (e) { return; }
        if (url.origin !== location.origin || !url.hash || url.hash === '#') return;
        const samePath = raw.startsWith('#') || normalize(url.pathname) === normalize(location.pathname);
        if (!samePath) return;
        let id;
        try { id = decodeURIComponent(url.hash.slice(1)); } catch (e) { id = url.hash.slice(1); }
        const target = document.getElementById(id);
        if (!target) return;
        for (let n = target; n && n !== document.body; n = n.parentElement) {
          if (n.hidden || n.style.display === 'none') {
            hide(a);
            const li = a.parentElement;
            if (li && li.tagName === 'LI' && [...li.children].length === 1 && clean(li.textContent) === clean(a.textContent)) hide(li);
            break;
          }
        }
      });
    } finally {
      running = false;
      if (observer) observe();
    }

    clearTimeout(timer);
    if (Number.isFinite(nextAt)) {
      timer = setTimeout(update, Math.min(Math.max(nextAt - Date.now() + 10, 10), 2147483647));
    }
  }

  function observe() {
    observer.observe(document.body, {
      subtree:true, childList:true, characterData:true, attributes:true,
      attributeFilter:['hidden','src','srcset','href','data','datetime','data-expires','data-date','class','style']
    });
  }
  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  }
  function init() {
    document.querySelectorAll('main img').forEach(img => {
      if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) failed.set(img, img.getAttribute('src'));
    });
    observer = new MutationObserver(records => {
      // Ignore our own border marker and unrelated class/style changes outside content if possible.
      if (records.some(r => r.type !== 'attributes' || r.attributeName !== 'class' || r.target.closest('main'))) schedule();
    });
    update();
    window.addEventListener('pageshow', schedule);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
  }
  document.addEventListener('error', e => {
    if (e.target instanceof HTMLImageElement) {
      failed.set(e.target, e.target.getAttribute('src') || '');
      if (observer) schedule();
    }
  }, true);
  document.addEventListener('load', e => {
    if (e.target instanceof HTMLImageElement && failed.has(e.target)) {
      failed.delete(e.target);
      if (observer) schedule();
    }
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
