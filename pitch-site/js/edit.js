/* Notes mode (E): point at anything on the page, click it, and pin a note to exactly that element.
   Notes are saved by the site's server to pitch-film/site/notes.json, which is what
   "address the notes" reads. Without the server they stay in this browser. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const KINDS = [["tweak", "Tweak"], ["rework", "Rework"], ["add", "Add"], ["cut", "Cut"], ["reminder", "Reminder"]];
  const KL = Object.fromEntries(KINDS);
  const LS = "vericare-site-notes-v1";
  const PICK = "h1,h2,h3,h4,p,li,a,button,img,video,figure,svg.floor,.med,.stn,.chips span,.plaque,.dir,.st,.stop,.beats li,.chan,.device,.tv,.ask,.waited,.calls,.word,.hub,.rule,.impact > div,.safe > div,.cue,.ln-say,.sign > span,.sign,.inspect,[data-k]";
  let notes = {}, api = true, on = false, hoverEl = null, picked = null, kind = "tweak", filter = "open";
  const body = document.body;

  /* ---------- UI ---------- */
  const ui = document.createElement("div");
  ui.className = "ed-root";
  ui.innerHTML = `
    <div class="ed-bar" hidden>
      <b>Notes mode</b><span>Click anything to pin a note to it. <kbd>Alt</kbd>+click picks the block around it. <kbd>Esc</kbd> leaves.</span>
      <span class="ed-sync" data-s="wait">connecting…</span>
      <button type="button" class="ed-list-btn">All notes <b class="ed-count">0</b></button>
      <button type="button" class="ed-done">Done</button>
    </div>
    <div class="ed-hover" hidden><span></span></div>
    <div class="ed-pins" aria-hidden="true"></div>
    <form class="ed-comp" hidden aria-label="New note">
      <p class="ed-target"></p>
      <div class="ed-kinds" role="group" aria-label="Kind of change"></div>
      <textarea id="edText" rows="4" placeholder="What should change here? Words, size, colour, timing, swap the image, cut it…" aria-label="Your note"></textarea>
      <div class="ed-row"><button type="submit" class="ed-save">Pin note</button><button type="button" class="ed-cancel">Cancel</button><span class="ed-msg" role="status"></span><span class="ed-hint">Ctrl+Enter pins</span></div>
    </form>
    <aside class="ed-drawer" hidden aria-label="All notes">
      <div class="ed-dh"><h2>Notes</h2><button type="button" class="ed-close" aria-label="Close the list">Close</button></div>
      <div class="ed-filters"></div>
      <ol class="ed-list"></ol>
      <div class="ed-foot"><button type="button" class="ed-copy">Copy open notes</button><span class="ed-path">Saved to pitch-film/site/notes.json</span></div>
    </aside>`;
  document.body.appendChild(ui);
  const bar = $(".ed-bar", ui), hov = $(".ed-hover", ui), pins = $(".ed-pins", ui), comp = $(".ed-comp", ui), drawer = $(".ed-drawer", ui);
  const kindsEl = $(".ed-kinds", ui);
  KINDS.forEach(([k, l]) => { const b = document.createElement("button"); b.type = "button"; b.dataset.k = k; b.textContent = l; b.setAttribute("aria-pressed", k === kind ? "true" : "false"); kindsEl.appendChild(b); });
  kindsEl.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; kind = b.dataset.k; [...kindsEl.children].forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false")); });

  /* ---------- what was clicked ---------- */
  const inScope = (el) => el && el.closest && el.closest("main, .hud") && !el.closest(".ed-root");
  function pick(el, wider) {
    if (!inScope(el)) return null;
    if (el instanceof SVGElement && !el.matches("svg.floor")) el = el.closest(".stn, .med, button, a, .map, svg") || el;
    let p = el.closest(PICK);
    if (wider && p && p.parentElement) p = p.parentElement.closest(PICK) || p;
    return p && inScope(p) ? p : null;
  }
  function describe(el) {
    const tag = el.tagName.toLowerCase();
    const txt = (el.getAttribute("alt") || el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim();
    const kindName = tag === "img" ? "image" : tag === "video" ? "video clip" : /^h[1-4]$/.test(tag) ? "heading" : tag === "p" ? "text" : tag === "li" ? "list item" : tag === "button" || tag === "a" ? "button" : el.classList.contains("stn") ? "map stop" : el.classList.contains("med") ? "medallion" : "block";
    return { label: kindName + (txt ? ": " + txt.slice(0, 70) : ""), snippet: txt.slice(0, 280) };
  }
  function selectorOf(el) {
    const parts = []; let n = el;
    while (n && n !== document.body) {
      if (n.id && n !== el) { parts.unshift("#" + CSS.escape(n.id)); break; }
      if (n.dataset && n.dataset.k && n !== el) { parts.unshift(`[data-k="${n.dataset.k}"]`); break; }
      if (n.dataset && n.dataset.k) { parts.unshift(`[data-k="${n.dataset.k}"]`); break; }
      const sib = n.parentElement ? [...n.parentElement.children] : [];
      parts.unshift(n.tagName.toLowerCase() + (sib.length > 1 ? `:nth-child(${sib.indexOf(n) + 1})` : ""));
      n = n.parentElement;
    }
    return parts.join(" > ");
  }
  const keyOf = (el) => { const k = el.closest("[data-k]"); return k ? k.dataset.k : null; };
  const findEl = (t) => { if (!t) return null; try { return (t.selector && document.querySelector(t.selector)) || (t.key && document.querySelector(`[data-k="${t.key}"]`)); } catch (e) { return null; } };

  /* ---------- hover and click ---------- */
  function place(box, el, pad = 4) {
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
  }
  document.addEventListener("pointermove", (e) => {
    if (!on || !comp.hidden) return;
    const el = pick(e.target, e.altKey);
    hoverEl = el; hov.hidden = !el;
    if (el) { place(hov, el); $("span", hov).textContent = describe(el).label; }
  }, true);
  document.addEventListener("click", (e) => {
    if (!on || e.target.closest(".ed-root")) return;
    const el = pick(e.target, e.altKey);
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    openComposer(el);
  }, true);
  function openComposer(el) {
    picked = el; hov.hidden = false; place(hov, el); hov.classList.add("locked");
    $(".ed-target", comp).textContent = "Pinned to " + describe(el).label;
    comp.hidden = false; $(".ed-msg", comp).textContent = "";
    const r = el.getBoundingClientRect(), w = Math.min(420, innerWidth - 24);
    let left = Math.min(Math.max(12, r.left), innerWidth - w - 12), top = r.bottom + 10;
    comp.style.width = w + "px";
    if (top + 260 > innerHeight) top = Math.max(12, r.top - 270);
    comp.style.left = left + "px"; comp.style.top = top + "px";
    $("#edText").value = ""; $("#edText").focus();
  }
  function closeComposer() { comp.hidden = true; picked = null; hov.classList.remove("locked"); hov.hidden = true; }
  $(".ed-cancel", comp).addEventListener("click", closeComposer);
  $("#edText").addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); comp.requestSubmit(); } if (e.key === "Escape") { e.stopPropagation(); closeComposer(); } });
  comp.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("#edText").value.trim();
    if (!text) { $(".ed-msg", comp).textContent = "Write the note first."; $("#edText").focus(); return; }
    if (!picked) return;
    const site = window.vcSite ? window.vcSite.info() : { act: 0, name: "", build: 0, presenting: false };
    const d = describe(picked), r = picked.getBoundingClientRect(), sec = picked.closest(".act");
    const note = {
      text, kind,
      target: { key: keyOf(picked), selector: selectorOf(picked), label: d.label, snippet: d.snippet, rect: { x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) } },
      act: +(sec && sec.dataset.act) || 0, actName: sec ? (+sec.dataset.act ? "Act " + sec.dataset.act + " · " + sec.dataset.name : sec.dataset.name || "Cover") : "Presenter bar",
      build: site.presenting ? site.build : null, mode: site.presenting ? "present" : "read", viewport: innerWidth + "x" + innerHeight,
    };
    const saved = await save(note);
    if (saved) { $(".ed-msg", comp).textContent = "Pinned"; setTimeout(closeComposer, 350); }
  });

  /* ---------- storage ---------- */
  const lsRead = () => { try { return JSON.parse(localStorage.getItem(LS) || "{}"); } catch (e) { return {}; } };
  const lsWrite = () => { try { localStorage.setItem(LS, JSON.stringify(notes)); } catch (e) {} };
  function sync(s, t) { const el = $(".ed-sync", ui); el.dataset.s = s; el.textContent = t; }
  async function load() {
    try {
      const r = await fetch("api/notes", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      notes = await r.json(); api = true; sync("ok", "saved to notes.json");
      const carry = lsRead(); const ids = Object.keys(carry).filter((id) => !notes[id]);
      for (const id of ids) await save({ ...carry[id] }, true);
      if (ids.length) { try { localStorage.removeItem(LS); } catch (e) {} }
    } catch (e) { api = false; notes = lsRead(); sync("local", "no server: notes stay in this browser"); }
    renderAll();
  }
  async function save(note, quiet) {
    if (api) {
      try {
        const r = await fetch("api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(note) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.message || r.status);
        notes[j.id] = j.note; renderAll(); return true;
      } catch (e) { if (!quiet) $(".ed-msg", comp).textContent = "Could not save: " + e.message; return false; }
    }
    const id = "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    notes[id] = { ...note, status: "open", createdAt: new Date().toISOString(), by: "person" }; lsWrite(); renderAll(); return true;
  }
  async function patch(id, fields) {
    if (api) {
      const r = await fetch("api/notes/" + id, { method: fields === null ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" }, body: fields === null ? "{}" : JSON.stringify(fields) }).catch(() => null);
      if (!r || !r.ok) { sync("local", "could not save that change"); return; }
    }
    if (fields === null) delete notes[id]; else Object.assign(notes[id], fields, fields.status === "done" ? { doneAt: new Date().toISOString() } : {});
    if (!api) lsWrite();
    renderAll();
  }

  /* ---------- pins and the list ---------- */
  const ordered = () => Object.entries(notes).map(([id, n]) => ({ id, ...n })).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  function renderPins() {
    pins.textContent = "";
    if (!on) return;
    const cur = window.vcSite && window.vcSite.presenting ? window.vcSite.info() : null;
    ordered().forEach((n, i) => {
      if (n.status === "done") return;
      const el = findEl(n.target); if (!el) return;
      if (cur && !cur.section.contains(el)) return;
      const r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
      const p = document.createElement("button"); p.type = "button"; p.className = "ed-pin"; p.dataset.k = n.kind; p.textContent = String(i + 1);
      p.title = (KL[n.kind] || n.kind) + ": " + n.text;
      p.style.left = Math.min(innerWidth - 30, r.right - 12) + "px"; p.style.top = Math.max(4, r.top - 12) + "px";
      p.addEventListener("click", (e) => { e.stopPropagation(); openList(n.id); });
      pins.appendChild(p);
    });
  }
  function renderList(focusId) {
    const all = ordered(), open = all.filter((n) => n.status !== "done"), done = all.filter((n) => n.status === "done");
    $(".ed-count", ui).textContent = String(open.length);
    const fl = $(".ed-filters", ui); fl.textContent = "";
    [["open", "Open", open.length], ["done", "Done", done.length], ["all", "All", all.length]].forEach(([k, l, c]) => {
      const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-pressed", filter === k ? "true" : "false");
      b.textContent = l + " "; const cb = document.createElement("b"); cb.textContent = c; b.appendChild(cb);
      b.addEventListener("click", () => { filter = k; renderList(); }); fl.appendChild(b);
    });
    const list = filter === "all" ? all : filter === "done" ? done : open;
    const ol = $(".ed-list", ui); ol.textContent = "";
    if (!list.length) { const li = document.createElement("li"); li.className = "ed-empty"; li.textContent = all.length ? "Nothing in this view." : "No notes yet. Press E on the page, click anything, and write what should change."; ol.appendChild(li); }
    list.forEach((n) => {
      const li = document.createElement("li"); li.className = "ed-item"; li.dataset.status = n.status || "open"; if (n.id === focusId) li.classList.add("focus");
      const num = all.indexOf(n) + 1;
      const head = document.createElement("div"); head.className = "ed-ih";
      const nb = document.createElement("b"); nb.className = "ed-num"; nb.textContent = String(num);
      const kp = document.createElement("span"); kp.className = "ed-kind"; kp.dataset.k = n.kind; kp.textContent = KL[n.kind] || n.kind;
      const wh = document.createElement("span"); wh.className = "ed-where"; wh.textContent = (n.actName || "") + (n.build != null ? " · build " + (n.build + 1) : "");
      head.append(nb, kp, wh);
      const tg = document.createElement("p"); tg.className = "ed-on"; tg.textContent = n.target ? n.target.label : "";
      const tx = document.createElement("p"); tx.className = "ed-text"; tx.textContent = n.text;
      li.append(head, tg, tx);
      if (n.resolution) { const rs = document.createElement("p"); rs.className = "ed-res"; rs.textContent = "Claude: " + n.resolution; li.appendChild(rs); }
      const act = document.createElement("div"); act.className = "ed-acts";
      const show = document.createElement("button"); show.type = "button"; show.textContent = "Show";
      show.addEventListener("click", () => showNote(n));
      const dn = document.createElement("button"); dn.type = "button"; dn.textContent = n.status === "done" ? "Reopen" : "Mark done";
      dn.addEventListener("click", () => patch(n.id, { status: n.status === "done" ? "open" : "done" }));
      const del = document.createElement("button"); del.type = "button"; del.className = "ghost"; del.textContent = "Delete"; let armed = 0;
      del.addEventListener("click", () => { if (!armed) { del.textContent = "Delete for good?"; armed = setTimeout(() => { armed = 0; del.textContent = "Delete"; }, 3000); return; } clearTimeout(armed); patch(n.id, null); });
      act.append(show, dn, del); li.appendChild(act); ol.appendChild(li);
    });
  }
  function showNote(n) {
    const el = findEl(n.target);
    if (!el) { sync("local", "that element is no longer on the page"); return; }
    const sec = el.closest(".act");
    if (window.vcSite && window.vcSite.presenting && sec) { const idx = [...document.querySelectorAll("main > .act")].indexOf(sec); window.vcSite.go(idx, n.build || 0); }
    else el.scrollIntoView({ block: "center", behavior: "smooth" });
    setTimeout(() => { place(hov, el); hov.hidden = false; hov.classList.add("flash"); $("span", hov).textContent = describe(el).label; setTimeout(() => { hov.classList.remove("flash"); if (!on) hov.hidden = true; }, 1600); }, 450);
  }
  function openList(focusId) { drawer.hidden = false; renderList(focusId); }
  $(".ed-list-btn", ui).addEventListener("click", () => (drawer.hidden ? openList() : (drawer.hidden = true)));
  $(".ed-close", ui).addEventListener("click", () => (drawer.hidden = true));
  $(".ed-done", ui).addEventListener("click", () => toggle(false));
  $(".ed-copy", ui).addEventListener("click", () => {
    const txt = ordered().filter((n) => n.status !== "done").map((n, i) => `${i + 1}. [${n.actName}${n.build != null ? " · build " + (n.build + 1) : ""}] ${KL[n.kind] || n.kind} on ${n.target ? n.target.label : "page"}: ${n.text}`).join("\n");
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => sync("ok", "copied"), () => sync("local", "copy is not available here"));
  });
  function renderAll() { renderList(); renderPins(); }

  /* ---------- on and off ---------- */
  function toggle(force) {
    on = typeof force === "boolean" ? force : !on;
    body.classList.toggle("editing", on);
    bar.hidden = !on; if (!on) { closeComposer(); drawer.hidden = true; }
    document.querySelectorAll("[data-cmd=edit]").forEach((b) => b.setAttribute("aria-pressed", String(on)));
    renderPins();
  }
  window.addEventListener("keydown", (e) => { if (on && e.key === "Escape" && comp.hidden) { e.stopPropagation(); e.preventDefault(); toggle(false); } }, true);
  let raf = 0; const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { renderPins(); if (picked) place(hov, picked); }); };
  addEventListener("scroll", later, { passive: true }); addEventListener("resize", later);
  if (window.vcSite) window.vcSite.on(() => setTimeout(renderPins, 700));
  window.vcEdit = { toggle, reload: load };
  load();
})();
