import * as sass from "sass";
import { join } from "node:path";

const chromeSassPath = join(process.cwd(), "src", "app", "app.component.sass");
const toolbarSassPath = join(process.cwd(), "src", "app", "toolbar", "toolbar.component.sass");

/** Compile real app + toolbar Sass for a light-DOM chrome/search harness. */
export function compileChromeSearchLayoutCss(): string {
  const compiled = sass.compile(chromeSassPath, { style: "expanded" }).css
    .replaceAll("::ng-deep", "");
  const toolbar = sass.compile(toolbarSassPath, { style: "expanded" }).css
    .replaceAll("::ng-deep", "")
    .replace(/:host-context\(([^)]+)\)/g, "$1");
  return `
html, body { margin: 0; background: #0b0b0b; color: #fff; }
.app-toolbar {
  display: flex;
  align-items: center;
  height: var(--site-chrome-bar-h, 58px);
  padding: 0 12px;
  background: #111;
  box-sizing: border-box;
}
#site { display: inline-flex; width: 42px; height: 42px; background: #fff; border-radius: 50%; flex-shrink: 0; }
#site img { width: 42px; height: 42px; display: block; border-radius: 50%; }
#socialbuttons { margin-left: auto; display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
#socialbuttons .socialbutton {
  width: 40px; height: 40px; border-radius: 50%; background: #444; display: block; flex-shrink: 0;
}
#menu {
  display: none;
  width: 40px;
  height: 40px;
  margin-left: auto;
  flex-shrink: 0;
  border: 0;
  background: #444;
  border-radius: 8px;
}
@media screen and (max-width: 599.9px) {
  #socialbuttons { display: none !important; }
  #menu { display: flex !important; }
}
@media screen and (min-width: 600px) {
  #menu { display: none !important; }
  #socialbuttons { display: flex !important; }
}
#searchcontainer { margin: 0; }
#searchbar { display: flex; align-items: center; gap: 10px; margin: 0; }
#searchboxwrapper {
  flex: 1 1 auto;
  min-width: 0;
  height: var(--search-bar-control-h, 48px);
  background: #2a2a2a;
  border: 1px solid #666;
  border-radius: 8px;
  pointer-events: auto;
}
#searchcta {
  flex: 0 0 auto;
  height: var(--search-bar-control-h, 48px);
  min-width: 6.5rem;
  pointer-events: auto;
  background: #e8a23a;
  border: 0;
  border-radius: 999px;
  padding: 0 16px;
}
.nflx { min-height: 2400px; background: #1a1a1a; }
${compiled}
${toolbar}
`;
}

export type ChromeSearchShell = "home" | "browse";

export function buildChromeSearchLayoutDocument(
  shell: ChromeSearchShell = "home",
  options: { ssrClasses?: boolean; scripts?: boolean } = {}
): string {
  const css = compileChromeSearchLayoutCss();
  // SSR of a browse route is chrome-stuck with no --docked class; CSS media
  // queries pick compact dock vs the 640px pin before JS runs.
  const bodyClass =
    shell === "browse" ? "browse-shell chrome-stuck" : "home-shell";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Chrome search layout harness</title>
  <style>${css}</style>
</head>
<body>
<section id="body" class="${bodyClass}">
  <div class="site-chrome">
    <div class="site-chrome__bar" id="chromeBar">
      <div class="app-toolbar">
        <a id="site" href="#"><img alt="Cult Podcasts" width="42" height="42" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" /></a>
        <div id="socialbuttons">
          <img class="socialbutton" id="add-podcast" alt="Add Podcast" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" />
          <img class="socialbutton" id="avatar" alt="Profile" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" />
        </div>
        <button id="menu" type="button" aria-label="Open menu"></button>
      </div>
    </div>
    <div class="site-chrome__bar-spacer" aria-hidden="true"></div>
    <div class="chrome-search-slot">
      <div class="chrome-search" id="chromeSearch">
        <section id="searchcontainer">
          <form id="searchbar">
            <div id="searchboxwrapper"></div>
            <button type="button" id="searchcta">Search</button>
          </form>
        </section>
      </div>
    </div>
  </div>
  <div class="nflx"></div>
</section>
${options.scripts === false ? "" : `<script>
(function () {
  const body = document.getElementById("body");
  const bar = document.getElementById("chromeBar");
  const search = document.getElementById("chromeSearch");
  const isBrowse = body.classList.contains("browse-shell");
  let docked = isBrowse;

  // Mirrors src/app/home-chrome-dock.ts (CHROME-DOCK-012): one pin from the CSS
  // variables for both dock and undock, with hysteresis between.
  function cssPx(name, fallback) {
    const value = parseFloat(getComputedStyle(body).getPropertyValue(name));
    return Number.isFinite(value) ? value : fallback;
  }

  function pinAtScrollY() {
    const barH = cssPx("--site-chrome-bar-h", 58);
    const gap = cssPx("--site-chrome-search-gap", 12);
    const searchH = cssPx("--nflx-search-h", 48);
    const slot = search.parentElement;
    const slotTop = slot.getBoundingClientRect().top + window.scrollY;
    return slotTop + barH + gap - Math.max(0, (barH - searchH) / 2);
  }

  function setDocked(next) {
    docked = next;
    body.classList.toggle("chrome-stuck", next);
  }

  function sync() {
    if (isBrowse) {
      return;
    }
    const y = window.scrollY;
    const pin = pinAtScrollY();
    const next = docked ? y >= pin - 3 : y >= pin - 1;
    if (next !== docked) {
      setDocked(next);
    }
  }

  window.addEventListener("scroll", sync, { passive: true });
  window.__chromeSearchSync = sync;
  window.__chromeSearchHit = function () {
    const field = document.getElementById("searchboxwrapper");
    const slot = document.querySelector(".chrome-search-slot");
    const r = field.getBoundingClientRect();
    const cs = getComputedStyle(field);
    if (r.width < 80 || r.height < 16) {
      return { ok: false, reason: "zero-size", width: r.width, height: r.height, top: r.top };
    }
    if (r.bottom < 1 || r.top > window.innerHeight - 1) {
      return { ok: false, reason: "offscreen", top: r.top, bottom: r.bottom };
    }
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    const hit = document.elementFromPoint(x, y);
    const ok = !!(hit && field.contains(hit));
    return {
      ok,
      reason: ok ? "hit" : "covered",
      hit: hit ? (hit.id || hit.className || hit.tagName) : null,
      visibility: cs.visibility,
      opacity: cs.opacity,
      slotZIndex: slot ? getComputedStyle(slot).zIndex : null,
      position: getComputedStyle(search).position,
      width: Math.round(r.width),
      top: Math.round(r.top),
      stuck: body.classList.contains("chrome-stuck"),
      scrollY: Math.round(window.scrollY)
    };
  };
})();
</script>`}
</body>
</html>`;
}
