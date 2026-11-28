/* VeriCare pitch site.
   Reading: the page scrolls, every build shown, the spoken words under each stop.
   Presenting (P): one stop fills the screen; → and ← step through its builds.
   Playing (R): the voiced run-through, timed from finale/pitch.json + pitch-audio.json.
   The words come only from /data/pitch.json (the server maps it to finale/pitch.json). */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const fmt = (s) => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  const STOPS = $$("main > .act");                 // cover + acts 1..7
  const ACTS = STOPS.filter((s) => +s.dataset.act >= 1);
  const state = { stop: 0, build: 0, presenting: false };
  const listeners = [];
  const emit = () => listeners.forEach((fn) => { try { fn(info()); } catch (e) { console.error(e); } });
  function info() {
    const s = STOPS[state.stop];
    return { stop: state.stop, act: +s.dataset.act || 0, name: s.dataset.name, build: state.build, builds: maxB(s), presenting: state.presenting, section: s };
  }
  const maxB = (s) => +(s.dataset.builds || 0);

  /* ================= line maps ================= */
  function makeMap(host, vb, nodes, edges) {
    host.style.aspectRatio = vb[0] + " / " + vb[1];
    const sv = document.createElementNS(NS, "svg");
    sv.setAttribute("class", "edges"); sv.setAttribute("viewBox", "0 0 " + vb.join(" ")); sv.setAttribute("aria-hidden", "true");
    host.appendChild(sv);
    const E = {}, N = {};
    edges.forEach(([id, d, c]) => { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); p.setAttribute("class", "e " + c); sv.appendChild(p); E[id] = p; });
    nodes.forEach((n) => {
      const el = document.createElement("div");
      el.className = "stn" + (n.ai ? " ai" : "") + (n.big ? " big" : "") + (n.up ? " up" : "");
      el.style.left = (100 * n.x / vb[0]) + "%"; el.style.top = (100 * n.y / vb[1]) + "%";
      el.dataset.k = host.id + "." + n.id;
      el.innerHTML = n.img ? `<img src="${n.img}" alt="">` : icon(n.ic);
      const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = n.name;
      if (n.sub) { const sm = document.createElement("small"); sm.textContent = n.sub; nm.appendChild(sm); }
      el.appendChild(nm); host.appendChild(el); N[n.id] = el;
    });
    return {
      E, N,
      show(steps, b, all) {
        const on = new Set(), lit = new Set();
        steps.slice(0, b + 1).forEach((s) => { (s.hot || []).forEach((h) => on.add(h)); (s.cur || []).concat(s.lit || []).forEach((n) => lit.add(n)); });
        const st = steps[Math.min(b, steps.length - 1)];
        host.classList.toggle("all", !!all || !!st.all);
        Object.entries(E).forEach(([id, p]) => { p.classList.toggle("on", all || on.has(id)); p.classList.toggle("hot", !all && (st.hot || []).includes(id)); });
        Object.entries(N).forEach(([id, el]) => {
          el.classList.toggle("lit", all || lit.has(id));
          el.classList.toggle("cur", !all && (st.cur || []).includes(id));
          el.classList.toggle("bad", !all && (st.bad || []).includes(id));
        });
      },
    };
  }
  const chips = (box, list) => { box.textContent = ""; list.forEach((c) => { const s = document.createElement("span"); const m = /^([ok]):(.*)$/.exec(c); if (m) { s.className = m[1]; c = m[2]; } s.textContent = c; box.appendChild(s); }); };

  /* acts 3 and 4: pieces carry data-s = the click they light on; earlier ones stay lit, later ones wait */
  function lightSteps(sec, b, all) {
    $$("[data-s]", sec).forEach((d) => {
      const s = +d.dataset.s;
      if (d.tagName === "path") { d.classList.toggle("on", all || s <= b); d.classList.toggle("cur", !all && s === b); return; }
      d.classList.toggle("off", !all && s > b); d.classList.toggle("cur", !all && s === b);
    });
  }

  /* act 6: the call map, centred on Alex */
  const M6 = makeMap($("#map6"), [1450, 600], [
    { id: "caller", x: 110, y: 320, img: "art/face_lin_worried.png", name: "Caller", sub: "her brother" },
    { id: "line", x: 310, y: 320, ic: "phone", name: "Phone line", sub: "Twilio" },
    { id: "alex", x: 530, y: 320, ic: "spark", ai: 1, big: 1, name: "Alex", sub: "AI voice agent" },
    { id: "sms", x: 310, y: 120, ic: "sms", name: "Texts", sub: "to the number on file" },
    { id: "lookup", x: 780, y: 120, ic: "user", name: "Find patient", sub: "name + birth date" },
    { id: "contact", x: 1000, y: 120, ic: "users", name: "Check caller", sub: "on her list?" },
    { id: "otp", x: 1220, y: 120, ic: "key", name: "8-digit code", sub: "sent by code" },
    { id: "guardian", x: 780, y: 320, ic: "shield", name: "Guardian", sub: "her consent" },
    { id: "state", x: 1000, y: 320, ic: "pin", name: "Visit state", sub: "her step" },
    { id: "model", x: 1220, y: 320, ic: "model", name: "Wait range", sub: "if she shared it" },
    { id: "relay", x: 780, y: 500, ic: "inbox", name: "Relay", sub: "no clinical answers" },
    { id: "desk", x: 1000, y: 500, ic: "desk", name: "Nurse desk", sub: "a question task" },
    { id: "ledger", x: 1220, y: 500, ic: "chain", name: "Audit ledger", sub: "every step" },
  ], [
    ["caller-line", "M110 320H310", "t"], ["line-alex", "M310 320H530", "t"],
    ["alex-lookup", "M530 320C660 320 660 120 780 120", "o"], ["lookup-contact", "M780 120H1000", "t"], ["contact-otp", "M1000 120H1220", "t"],
    ["otp-sms", "M1220 120C1220 -40 310 -40 310 120", "t"], ["sms-caller", "M310 120C200 120 110 210 110 320", "t"], ["contact-alex", "M1000 120C860 120 700 320 530 320", "r"],
    ["alex-guardian", "M530 320H780", "o"], ["guardian-state", "M780 320H1000", "t"], ["state-model", "M1000 320H1220", "t"],
    ["alex-relay", "M530 320C660 320 660 500 780 500", "o"], ["relay-desk", "M780 500H1000", "t"], ["desk-ledger", "M1000 500H1220", "t"],
  ]);
  // the pointer on the map for each click: [icon, what is happening, the stop it points at]
  const PTR6 = [
    ["phone", "Answers on the first ring", "alex"], ["user", "Name + birth date, then who's calling", "contact"],
    ["key", "8-digit code to the number on file", "otp"], ["check", "Code verified", "otp"],
    ["pin", "Where she is + her range", "state"], ["globe", "Language: English → Hindi", "alex"],
    ["inbox", "Clinical question → nurse task", "relay"], ["lock", "Not on her list: one polite refusal", "contact"],
    ["chain", "Both calls on the record", "ledger"],
  ];
  const ptr6 = document.createElement("div"); ptr6.className = "ptr6"; ptr6.hidden = true; $("#map6").appendChild(ptr6);
  const STEPS6 = [
    { hot: ["caller-line", "line-alex"], cur: ["alex"], lit: ["caller", "line"], f: 0 },
    { hot: ["alex-lookup", "lookup-contact"], cur: ["lookup", "contact"], lit: ["caller", "line", "alex"], f: 1 },
    { hot: ["contact-otp", "otp-sms", "sms-caller"], cur: ["otp"], lit: ["contact", "sms", "caller"], f: 2 },
    { hot: ["caller-line", "line-alex"], cur: ["otp"], lit: ["caller", "line", "alex"], f: 2 },
    { hot: ["alex-guardian", "guardian-state", "state-model"], cur: ["guardian"], lit: ["alex", "state", "model"], f: 3 },
    { hot: ["caller-line", "line-alex"], cur: ["alex"], lit: ["caller", "line"], f: 4 },
    { hot: ["alex-relay", "relay-desk"], cur: ["relay"], lit: ["alex", "desk"], f: 5 },
    { hot: ["caller-line", "line-alex", "alex-lookup", "lookup-contact", "contact-alex"], cur: [], bad: ["contact"], lit: ["caller", "line", "alex", "lookup"], f: 6, caller2: true },
    { all: true, hot: ["desk-ledger"], cur: ["ledger"], lit: [], f: 7 },
  ];
  // the caller's phone: a Messages thread with VeriCare. The code is never shown (the monitor
  // stores it redacted); it reads as dots. Redrawn only when the texts change, so nothing re-pops.
  const SMS_CODE = "VeriCare demo: one-time verification code [redacted].";
  const smsTime = (at) => new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit", timeZone: "America/Halifax" }).format(new Date(at));
  function smsThread(list, empty) {
    const box = $("#smsThread");
    const sig = JSON.stringify([list.map((m) => [m.text, m.result, m.at]), empty]);
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig; box.textContent = "";
    if (!list.length) { const e = document.createElement("p"); e.className = "sms-empty"; e.textContent = empty; box.appendChild(e); return; }
    if (list[0].at) { const d = document.createElement("p"); d.className = "sms-day"; d.textContent = "Today " + smsTime(list[0].at); box.appendChild(d); }
    list.forEach((m) => {
      const msg = document.createElement("p"); msg.className = "sms-msg";
      msg.textContent = (m.text || "").replace(/\[redacted\]/g, "•••• ••••");
      const meta = document.createElement("small");
      const st = m.result === "delivered" ? "Delivered" : m.result === "failed" || m.result === "undelivered" ? "Not delivered" : "Sending…";
      meta.textContent = st + (m.at ? " · " + smsTime(m.at) : "");
      if (st === "Not delivered") meta.className = "bad";
      box.append(msg, meta);
    });
  }
  function show6(b, all) {
    const st = all ? STEPS6[STEPS6.length - 1] : STEPS6[Math.min(b, STEPS6.length - 1)];
    const refused = !all && st.caller2;
    smsThread(!refused && (all || b >= 2) ? [{ text: SMS_CODE, result: !all && b === 2 ? "sent" : "delivered", at: null }] : [],
      refused ? "No text. She isn't on Maya's list." : "No messages yet.");
    $("#phoneCap").textContent = (refused ? "Her coworker's" : "Her brother's") + " phone · texts";
    M6.show(STEPS6, all ? STEPS6.length - 1 : b, all);
    const c = M6.N.caller, two = !all && st.caller2;
    c.querySelector("img").src = two ? "art/patient_plain.png" : "art/face_lin_worried.png";
    c.querySelector(".nm").firstChild.textContent = two ? "Caller 2" : "Caller";
    c.querySelector(".nm small").textContent = two ? "a coworker" : "her brother";
    $("#callerImg").src = two ? "art/patient_plain.png" : "art/lin_call_worried.png";
    $("#callerName").textContent = two ? "Her coworker" : "Her brother";
    const p = all ? null : PTR6[Math.min(b, PTR6.length - 1)];
    ptr6.hidden = !p;
    if (p) {
      const at = M6.N[p[2]];
      ptr6.innerHTML = icon(p[0]); ptr6.appendChild(document.createTextNode(p[1]));
      ptr6.style.left = at.style.left; ptr6.style.top = at.style.top;
      ptr6.classList.toggle("bad", p[2] === "contact" && b === 7);
      ptr6.classList.toggle("left", parseFloat(at.style.left) > 75);
      ptr6.classList.remove("pop"); void ptr6.offsetWidth; ptr6.classList.add("pop");
    }
    transcript(all ? -1 : b);
  }

  /* ================= the words (from pitch.json) ================= */
  let PITCH = null, AUDIO = {}, TL = [], TOTAL = 0, actEnd = {};
  const GAP = { line: 0.25, build: 0.4 };
  // sections and pitch acts are matched by name, so a slide without words (yet) can sit between acts
  const pitchFor = (sec) => PITCH && sec && PITCH.acts.find((a) => a.name === sec.dataset.name);
  const secFor = (name) => STOPS.find((s) => s.dataset.name === name);
  function secOf(l) { return (AUDIO[l.id] && AUDIO[l.id].seconds) || l.sec || Math.max(1.5, (l.text || "").split(/\s+/).length / 2.6); }
  function buildTimeline() {
    TL = []; let t = 0;
    PITCH.acts.forEach((pa) => {
      if (!secFor(pa.name)) return;
      pa.builds.forEach((lines, b) => {
        const e = { name: pa.name, b, start: t, lines: [] };
        lines.forEach((l) => {
          if (l.text) { const d = secOf(l); e.lines.push({ ...l, start: t, dur: d }); t += d + GAP.line; }
          if (l.pause) { e.lines.push({ ...l, text: "", start: t, dur: l.pause, stage: true }); t += l.pause; }
        });
        t += GAP.build; e.end = t; TL.push(e);
      });
      actEnd[pa.name] = t;
    });
    TOTAL = t;
  }
  function renderWords() {
    ACTS.forEach((sec) => {
      const pa = pitchFor(sec); if (!pa) return;
      sec.dataset.builds = String(pa.builds.length - 1);
      const box = document.createElement("div"); box.className = "words"; box.dataset.k = sec.id + ".words";
      const h = document.createElement("h3"); h.textContent = "What we say";
      const ol = document.createElement("ol");
      pa.builds.flat().filter((l) => l.text).forEach((l) => {
        const li = document.createElement("li"); if (l.who !== "Shivam" && l.who !== "Tenisha" && l.who !== "Both") li.className = "alt";
        const b = document.createElement("b"); b.textContent = l.who === "Brother" ? "Her brother" : l.who;
        li.append(b, document.createTextNode(l.text));
        if (l.en) { const s = document.createElement("small"); s.textContent = l.en; li.appendChild(s); }
        ol.appendChild(li);
      });
      box.append(h, ol); sec.appendChild(box);
    });
  }
  // the call as a conversation: the caller on the left, Alex on the right, the speaker ringed
  function setSpeaking(who) { $("#call6").dataset.speaking = who || ""; }
  function transcript(b) {
    const tx = $("#tx6"); tx.textContent = "";
    const pa = pitchFor($("#act-6"));
    if (!pa || b < 0) { const e = document.createElement("p"); e.className = "empty"; e.textContent = "Her brother calls, then a coworker. Alex answers both."; tx.appendChild(e); setSpeaking(""); return; }
    const lines = (pa.builds[b] || []).filter((l) => l.text && l.who !== "Shivam");
    lines.forEach((l) => {
      const digits = /^(?:(?:zero|one|two|three|four|five|six|seven|eight|nine)[,.]?\s*){8}$/i.test(l.text.trim());
      const bub = document.createElement("p");
      bub.className = "bub " + (l.who === "Alex" ? (/can't share/.test(l.text) ? "a r" : "a") : "c") + (/[ऀ-ॿ]/.test(l.text) ? " deva" : "");
      bub.textContent = digits ? "• • • • • • • •" : l.text;
      const gloss = digits ? "reads the eight digits from his text" : l.en;
      if (gloss) { const g = document.createElement("small"); g.textContent = gloss; bub.appendChild(g); }
      tx.appendChild(bub);
    });
    const last = lines[lines.length - 1];
    setSpeaking(last ? (last.who === "Alex" ? "alex" : "caller") : "");
  }

  /* act 5: the live app, wired into the slide */
  const appF = $("#appF"), appSel = $("#appSel");
  try { const v = localStorage.getItem("vc-site-app"); if (v && [...appSel.options].some((o) => o.value === v)) appSel.value = v; } catch (e) {}
  let appLoaded = "";
  async function loadApp(force) {
    const base = appSel.value, url = base + (appSel.selectedOptions[0].dataset.path || appF.dataset.path);
    $("#appOpen").href = url; $("#appBase").textContent = base.replace(/^https?:\/\//, "");
    if (appLoaded === url && !force) return;
    appLoaded = url;
    let up = true;
    try { await fetch(base + "/", { mode: "no-cors", cache: "no-store" }); } catch (e) { up = false; }
    $("#appOff").hidden = up;
    if (up) appF.src = url; else appF.removeAttribute("src");
  }
  appSel.addEventListener("change", () => { try { localStorage.setItem("vc-site-app", appSel.value); } catch (e) {} loadApp(true); });
  $("#appRetry").addEventListener("click", () => loadApp(true));

  /* act 6, live: the real Twilio call drives the call map and the dialog. The app's call bridge
     (hidden iframe) posts the current call each second: its transcript and each tool's outcome.
     With no call in the last 15 minutes (or during the voiced run-through) the scripted builds show. */
  const bridge = $("#callBridge");
  let live6 = null, live6Sig = "", live6Step = -1;
  const bridgeBase = () => appSel.value;
  function loadBridge() { bridge.src = bridgeBase() + "/professional/monitor/bridge"; }
  loadBridge();
  appSel.addEventListener("change", loadBridge);
  const live6On = () => !!(live6 && live6.call) && !playing;
  // the order the call map tells the story in; each stop is one of STEPS6
  function milestones(entries, ended) {
    const seen = [];
    const add = (i) => { if (!seen.includes(i)) seen.push(i); };
    entries.forEach((e) => {
      if (e.kind === "session" || (e.kind === "transcript" && e.speaker === "assistant")) add(0);
      if (e.kind === "transcript" && e.speaker === "assistant" && /[ऀ-ॿ]/.test(e.text || "")) add(5);
      if (e.kind !== "tool" || !e.result) return;
      if (e.result === "cannot_share") { add(1); add(7); return; }
      if (e.label === "identify_emergency_patient" && e.result === "details_recorded") add(1);
      if (e.label === "send_emergency_contact_code" && e.result === "authorization_required") add(2);
      if (e.label === "verify_emergency_contact_code" && e.result === "verified") add(3);
      if ((e.label === "get_emergency_patient_location" && e.result === "location_available") || e.label === "get_journey_status") add(4);
      if (e.label === "relay_question") add(6);
    });
    if (ended && seen.includes(7)) add(8);
    return seen.length ? seen : [0];
  }
  // consecutive pieces from one speaker read as one bubble; the newest three show
  function turns(entries) {
    const out = [];
    entries.filter((e) => e.kind === "transcript" && e.text).forEach((e) => {
      const last = out[out.length - 1];
      if (last && last.speaker === e.speaker) { last.text += " " + e.text; last.status = e.status; }
      else out.push({ speaker: e.speaker, text: e.text, status: e.status });
    });
    return out.slice(-3);
  }
  const clip = (t, n) => (t.length > n ? "…" + t.slice(t.length - n).replace(/^\S*\s/, "") : t);
  function showLive6() {
    const { call, entries } = live6;
    $("#act-6").classList.add("is-live"); // first: the dialog's live height applies before it is filled
    const ended = !["in_progress", "awaiting_verification", "transferring"].includes(call.status);
    const seen = milestones(entries, ended), step = seen[seen.length - 1];
    M6.show(seen.map((i) => STEPS6[i]), seen.length - 1, false);
    const two = seen.includes(7);
    const c = M6.N.caller;
    c.querySelector("img").src = two ? "art/patient_plain.png" : "art/face_lin_worried.png";
    c.querySelector(".nm").firstChild.textContent = two ? "Caller 2" : "Caller";
    c.querySelector(".nm small").textContent = two ? "a coworker" : "her brother";
    $("#callerImg").src = two ? "art/patient_plain.png" : "art/lin_call_worried.png";
    $("#callerName").textContent = two ? "Her coworker" : "Her brother";
    const p = step === 8 ? null : PTR6[step];
    ptr6.hidden = !p;
    if (p) {
      const at = M6.N[p[2]];
      ptr6.innerHTML = icon(p[0]); ptr6.appendChild(document.createTextNode(p[1]));
      ptr6.style.left = at.style.left; ptr6.style.top = at.style.top;
      ptr6.classList.toggle("bad", step === 7);
      ptr6.classList.toggle("left", parseFloat(at.style.left) > 75);
      if (step !== live6Step) { ptr6.classList.remove("pop"); void ptr6.offsetWidth; ptr6.classList.add("pop"); }
    }
    live6Step = step;
    // the dialog: what was actually said on the call
    const tx = $("#tx6"); tx.textContent = "";
    const said = turns(entries);
    if (!said.length) { const e = document.createElement("p"); e.className = "empty"; e.textContent = "On the line. Alex is answering…"; tx.appendChild(e); }
    said.forEach((t) => {
      const bub = document.createElement("p");
      bub.className = "bub live " + (t.speaker === "assistant" ? (/can.?t share/i.test(t.text) ? "a r" : "a") : "c") + (/[ऀ-ॿ]/.test(t.text) ? " deva" : "");
      // the monitor never keeps a spoken code: it shows as dots, as in the scripted call
      bub.textContent = clip(t.text.replace(/\s*\[code redacted\]/g, " •").replace(/(?:\s•){2,}/g, (m) => " " + m.trim()), 110);
      tx.appendChild(bub);
    });
    // never a half-cut bubble: the oldest goes until the newest fit
    // (bottom-aligned, so overflow runs upward: the oldest starts above the box; layout, not transforms)
    while (tx.children.length > 1 && tx.firstElementChild.offsetTop < 0) tx.firstElementChild.remove();
    const last = said[said.length - 1];
    setSpeaking(!ended && last ? (last.speaker === "assistant" ? "alex" : "caller") : "");
    $("#live6").textContent = ended ? "Call ended · Twilio" : "Live · Twilio";
    // the caller's phone: the texts Twilio actually sent this caller
    smsThread(entries.filter((e) => e.kind === "sms"), two ? "No text. She isn't on Maya's list." : "Texts from VeriCare appear here.");
    $("#phoneCap").textContent = (two ? "Her coworker's" : "Her brother's") + " phone · texts";
  }
  /* act 8: the Guardian's live counts, department totals from the app's mission control (via the
     same bridge). Counts only, never a patient or a message. Hidden until the first one arrives. */
  window.addEventListener("message", (e) => {
    let origin = ""; try { origin = new URL(bridgeBase()).origin; } catch (err) { return; }
    if (e.origin !== origin || !e.data || e.data.source !== "vericare-totals") return;
    const t = e.data.totals || {};
    $$("[data-total]").forEach((el) => {
      const v = t[el.dataset.total];
      if (typeof v !== "number") return;
      const text = v.toLocaleString("en-CA");
      if (el.textContent !== text) { el.textContent = text; el.classList.remove("tick"); void el.offsetWidth; el.classList.add("tick"); setTimeout(() => el.classList.remove("tick"), 900); }
    });
    $("#gdLive").hidden = false;
  });

  /* act 9: each number counts up from zero when its click reveals it on stage */
  function countText(el, value) {
    const target = el.dataset.count, dec = (target.split(".")[1] || "").length;
    const n = dec ? value.toFixed(dec) : Math.round(value).toLocaleString("en-CA");
    return (el.dataset.prefix || "") + n + (el.dataset.suffix || "");
  }
  function countUps(sec, b, all) {
    $$("[data-count]", sec).forEach((el) => {
      const at = +(el.closest("[data-b]")?.dataset.b || 0), target = parseFloat(el.dataset.count);
      cancelAnimationFrame(+el.dataset.raf || 0);
      if (all || !state.presenting || REDUCE || at !== b) { el.textContent = countText(el, target); return; }
      // data-delay: wait for the scene around it (act 9's before → after) before counting
      const t0 = performance.now() + (+el.dataset.delay || 0), dur = 1100;
      el.textContent = countText(el, 0);
      const step = (now) => {
        if (now < t0) { el.dataset.raf = requestAnimationFrame(step); return; }
        const k = Math.min(1, (now - t0) / dur), eased = 1 - Math.pow(1 - k, 3);
        el.textContent = countText(el, target * eased);
        if (k < 1) el.dataset.raf = requestAnimationFrame(step);
      };
      el.dataset.raf = requestAnimationFrame(step);
    });
  }

  // presenting, no call in the last 15 minutes: say so plainly, nothing scripted
  function showWait6() {
    const sec = $("#act-6");
    sec.classList.remove("is-live"); sec.classList.add("is-wait"); live6Step = -1;
    M6.show([{ hot: [], cur: [], lit: [] }], 0, false);
    ptr6.hidden = true;
    const c = M6.N.caller;
    c.querySelector("img").src = "art/face_lin_worried.png";
    c.querySelector(".nm").firstChild.textContent = "Caller";
    c.querySelector(".nm small").textContent = "her brother";
    $("#callerImg").src = "art/lin_call_worried.png"; $("#callerName").textContent = "Her brother";
    const connected = live6Sig !== "";
    const tx = $("#tx6"); tx.textContent = "";
    const e = document.createElement("p"); e.className = "empty";
    e.textContent = connected
      ? "Waiting for the call. Alex's words appear here as they are spoken."
      : "The live call feed is not connected. Start the app, or press F for the recorded call.";
    tx.appendChild(e);
    setSpeaking("");
    $("#live6").textContent = connected ? "Waiting for the call" : "Call feed offline";
    smsThread([], "No messages yet.");
    $("#phoneCap").textContent = "The caller's phone · texts";
  }
  function renderAct6() {
    const sec = $("#act-6");
    if (state.presenting && STOPS[state.stop] !== sec) return;
    applyBuild(sec, state.presenting ? state.build : maxB(sec), !state.presenting);
  }
  window.addEventListener("message", (e) => {
    let origin = ""; try { origin = new URL(bridgeBase()).origin; } catch (err) { return; }
    if (e.origin !== origin || !e.data || e.data.source !== "vericare-call") return;
    // the monitor can list a late-arriving entry out of place: tell the call in time order
    const entries = (e.data.entries || []).slice().sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
    const next = e.data.call ? { call: e.data.call, entries } : null;
    const sig = JSON.stringify(next);
    if (sig === live6Sig) return;
    live6Sig = sig; live6 = next;
    renderAct6();
  });

  /* ================= render the current stop ================= */
  function applyBuild(sec, b, all) {
    $$("[data-b]", sec).forEach((el) => el.classList.toggle("off", !all && +el.dataset.b > b));
    const a = +sec.dataset.act;
    if (a === 3) lightSteps(sec, b, all);
    if (a === 4) {
      lightSteps(sec, b, all);
    }
    if (a === 5) {
      $$("#beats5 li").forEach((li, i) => { li.className = all ? "" : i < b - 1 ? "done" : i === b - 1 ? "now" : ""; });
      $$(".why li", sec).forEach((li) => { const w = +li.dataset.w; li.classList.toggle("off", !all && b < w); li.classList.toggle("lit", !all && (w === 1 ? b === 1 : b >= w)); });
      if (state.presenting && !all) loadApp();
    }
    if (a === 9) {
      // the scene plays from "before" each time the slide opens on its first click; elsewhere it rests on "after"
      const scene = $("#scene9");
      if (state.presenting && !all && b === 0) { scene.classList.remove("play"); void scene.offsetWidth; scene.classList.add("play"); }
      else if (!state.presenting || all) scene.classList.remove("play");
      countUps(sec, b, all);
    }
    if (a === 6) {
      if (live6On()) { sec.classList.remove("is-wait"); showLive6(); }
      // on stage nothing is pre-written: no call yet means an empty map and an empty dialog
      else if (state.presenting && !all && !playing) showWait6();
      else {
        sec.classList.remove("is-live", "is-wait"); live6Step = -1;
        $("#live6").textContent = "Live call";
        show6(b, all);
      }
    }
  }
  function render() {
    STOPS.forEach((s, i) => s.classList.toggle("cur", state.presenting && i === state.stop));
    if (state.presenting) applyBuild(STOPS[state.stop], state.build, false);
    $$("video", STOPS[state.stop]).forEach((v) => v.play().catch(() => {}));
    if (state.presenting) STOPS.forEach((s, i) => { if (i !== state.stop) $$("video", s).forEach((v) => v.pause()); });
    hud(); emit();
    autoBuild();
  }
  /* one click per slide (team's ask, 28 Nov): on stage each slide plays its own steps, one every
     ~1.8 s, so nobody clicks through them. The voiced run-through (R) keeps its own timing. */
  let autoT = 0;
  const stepMs = (sec) => (+sec.dataset.act === 9 ? 2600 : 1800); // Impact: let the before/after scene land
  function autoBuild() {
    clearTimeout(autoT);
    const sec = STOPS[state.stop];
    if (!state.presenting || playing || body.classList.contains("editing") || state.build >= maxB(sec)) return;
    autoT = setTimeout(() => {
      if (!state.presenting || playing || STOPS[state.stop] !== sec) return;
      state.build++; render(); alignTL();
    }, stepMs(sec));
  }
  function readAll() { STOPS.forEach((s) => applyBuild(s, maxB(s), true)); }

  /* ================= presenting ================= */
  const body = document.body;
  function present(from) {
    if (state.presenting) return;
    state.presenting = true; body.classList.add("presenting", "hud-on");
    $("#hud").hidden = false;
    state.stop = from ?? nearestStop(); state.build = 0;
    try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch (e) {}
    render();
  }
  function unpresent() {
    if (!state.presenting) return;
    stopPlay(); closeFall();
    state.presenting = false; body.classList.remove("presenting", "hud-on");
    $("#hud").hidden = true;
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
    readAll(); render();
    STOPS[state.stop].scrollIntoView({ block: "start", behavior: "auto" });
  }
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && state.presenting && !playing) unpresent(); });
  function next() {
    // presenting: a click is a whole slide; the steps play themselves (autoBuild)
    if (state.presenting && !playing) return nextSlide();
    if (playing) pauseTL();
    const s = STOPS[state.stop];
    if (state.build < maxB(s)) state.build++;
    else if (state.stop < STOPS.length - 1) { state.stop++; state.build = 0; }
    else return;
    if (!clock.run && clock.acc === 0 && state.stop >= 1) startClock();
    render(); alignTL();
  }
  function prev() {
    if (state.presenting && !playing) return prevSlide();
    if (playing) pauseTL();
    if (state.build > 0) state.build--;
    else if (state.stop > 0) { state.stop--; state.build = maxB(STOPS[state.stop]); }
    render(); alignTL();
  }
  // whole slides, skipping the steps in between (the live demo's clicks land in the app, so these
  // are also buttons on the presenter bar). Each lands on the slide's first step, like → would.
  function nextSlide() {
    if (state.stop >= STOPS.length - 1) return;
    if (playing) pauseTL();
    state.stop++; state.build = 0;
    if (!clock.run && clock.acc === 0 && state.stop >= 1) startClock();
    render(); alignTL();
  }
  function prevSlide() {
    if (playing) pauseTL();
    if (state.stop > 0) { state.stop--; state.build = 0; } // the slide before, which plays again
    render(); alignTL();
  }
  function go(stop, b = 0) { if (stop < 0 || stop >= STOPS.length) return; if (playing) pauseTL(); state.stop = stop; state.build = b; render(); alignTL(); }
  function nearestStop() {
    let best = 0, bd = Infinity;
    STOPS.forEach((s, i) => { const r = s.getBoundingClientRect(); const d = Math.abs(r.top - 80); if (r.bottom > 80 && d < bd) { bd = d; best = i; } });
    return best;
  }
  $$(".panel").forEach((p) => p.addEventListener("click", (e) => {
    if (!state.presenting || body.classList.contains("editing")) return;
    if (e.target.closest("a, button, input, select, label, video[controls]")) return;
    next();
  }));

  /* ================= clock and speaker notes ================= */
  const clock = { run: false, t0: 0, acc: 0, raf: 0, live: {} };
  const elapsed = () => clock.acc + (clock.run ? (performance.now() - clock.t0) / 1000 : 0);
  function startClock() { if (clock.run) return; clock.run = true; clock.t0 = performance.now(); $("#hudRun").firstChild.textContent = "Pause clock "; loop(); }
  function pauseClock() { if (!clock.run) return; clock.acc = elapsed(); clock.run = false; $("#hudRun").firstChild.textContent = "Start clock "; tick(); }
  function resetClock() { clock.run = false; clock.acc = 0; clock.live = {}; $("#hudRun").firstChild.textContent = "Start clock "; tick(); }
  function loop() { cancelAnimationFrame(clock.raf); if (!clock.run) return; tick(); clock.raf = requestAnimationFrame(loop); }
  function tick() {
    const e = elapsed(), a = info().act, target = actEnd[info().name] || 300;
    $("#hudT").textContent = fmt(e);
    $("#hudClock").dataset.s = e > 585 || e > target + 8 ? "over" : e > target - 8 ? "warn" : "ok";
    if ((a === 5 || a === 6) && clock.live[a] == null && clock.run) clock.live[a] = e;
    [[5, 75], [6, 55]].forEach(([n, budget]) => {
      const d = clock.live[n] == null ? 0 : e - clock.live[n];
      $$(`[data-clock="${n}"]`).forEach((el) => { el.querySelector("b").textContent = fmt(d); el.classList.toggle("over", d > budget); });
    });
  }
  let notesOn = false;
  function hud() {
    if (!state.presenting) return;
    requestAnimationFrame(() => sepify($("#hud")));
    const i = info();
    $("#hudAct").textContent = i.act ? `Act ${i.stop} · ${i.name} · build ${i.build + 1} of ${i.builds + 1}` : "Cover · before the talk";
    const pa = pitchFor(i.section);
    const lines = pa ? pa.builds[i.build] || [] : [];
    $("#hudWho").textContent = [...new Set(lines.filter((l) => l.text).map((l) => l.who))].join(" + ") || (i.act ? "no line: let the picture land" : "");
    $("#hudTarget").textContent = actEnd[i.name] != null ? fmt(actEnd[i.name]) : "—";
    tick();
    const box = $("#hudNotesBox"); box.textContent = "";
    const add = (cls, label, text) => {
      const p = document.createElement("p"); p.className = cls;
      const l = document.createElement("span"); l.className = "lbl"; l.textContent = label; p.appendChild(l);
      p.appendChild(document.createTextNode(text)); box.appendChild(p); return p;
    };
    lines.forEach((l) => {
      if (l.do) { const p = add("now", "do", ""); const d = document.createElement("i"); d.textContent = l.do; p.appendChild(d); }
      if (l.text) add("now", l.who, l.text);
    });
    if (pa && !lines.some((l) => l.text)) add("now", "click", "No line: let the picture land.");
    let nx = null;
    if (pa && i.build < pa.builds.length - 1) nx = pa.builds[i.build + 1].find((l) => l.text);
    else { for (let k = i.stop + 1; k < STOPS.length && !nx; k++) { const na = pitchFor(STOPS[k]); if (na) nx = na.builds[0].find((l) => l.text); } }
    if (nx) add("next", "next · " + nx.who, nx.text.split(/(?<=[.?!])\s/)[0]);
  }
  function toggleNotes() { notesOn = !notesOn; $("#hudNotesBox").hidden = !notesOn; $("#hudNotes").setAttribute("aria-pressed", String(notesOn)); }

  /* ================= the voiced run-through ================= */
  let playing = false, tlT = 0, tlBase = 0, tlT0 = 0, tlRaf = 0, tlAudio = null, tlLine = null;
  const clips = {};
  const clipOf = (id) => clips[id] || (clips[id] = Object.assign(new Audio("media/pitch/" + id + ".mp3"), { preload: "auto" }));
  const entryAt = (x) => { let e = TL[0]; for (const it of TL) { if (x >= it.start - 1e-6) e = it; else break; } return e; };
  function setCap(who, text, gloss) {
    const c = $("#cap"); c.hidden = !text;
    $("#capW").textContent = who || ""; $("#capT").textContent = text || "";
    if (gloss) { const g = document.createElement("small"); g.textContent = gloss; $("#capT").appendChild(g); }
  }
  function syncTL(x, seeking) {
    tlT = Math.max(0, Math.min(TOTAL, x));
    const e = entryAt(tlT); if (!e) return;
    const stop = STOPS.indexOf(secFor(e.name));
    if (stop !== state.stop || e.b !== state.build) { state.stop = stop; state.build = e.b; render(); }
    const l = e.lines.find((it) => tlT >= it.start && tlT < it.start + it.dur) || null;
    if (l !== tlLine) {
      if (tlAudio) tlAudio.pause();
      tlAudio = null; tlLine = l;
      if (!l) setCap("");
      else if (l.stage) setCap(l.do ? "on stage" : "", l.do || "");
      else if (e.name === "Calls" && !["Shivam", "Tenisha", "Both"].includes(l.who)) { setCap(""); setSpeaking(l.who === "Alex" ? "alex" : "caller"); }
      else setCap(l.who, l.text, l.en);
    }
    if (l && !l.stage) {
      const a = clipOf(l.id), off = tlT - l.start;
      if (tlAudio !== a) { tlAudio = a; try { a.currentTime = Math.max(0, off); } catch (err) {} a.play().catch(() => {}); }
      else if (seeking || Math.abs(a.currentTime - off) > 0.35) { try { a.currentTime = Math.max(0, off); } catch (err) {} }
    }
    $("#plScrub").value = String(tlT); $("#plTime").textContent = fmt(tlT) + " / " + fmt(TOTAL);
  }
  function loopTL() {
    if (!playing) return;
    const x = tlBase + (performance.now() - tlT0) / 1000;
    if (x >= TOTAL) { syncTL(TOTAL); pauseTL(); return; }
    syncTL(x); tlRaf = requestAnimationFrame(loopTL);
  }
  function playTL(from) {
    if (!TL.length) return;
    if (!state.presenting) present(1);
    if (from != null) tlT = from; else if (tlT >= TOTAL - 0.05 || (state.stop === 0)) tlT = 0;
    playing = true; body.classList.add("playing"); tlBase = tlT; tlT0 = performance.now(); tlLine = null;
    $("#player").hidden = false; $("#plBtn").innerHTML = icon("pause"); $("#plBtn").setAttribute("aria-label", "Pause");
    syncTL(tlT, true); tlRaf = requestAnimationFrame(loopTL);
  }
  function pauseTL() {
    if (!playing) return;
    playing = false; cancelAnimationFrame(tlRaf);
    if (tlAudio) tlAudio.pause();
    tlAudio = null; tlLine = null; setCap("");
    $("#plBtn").innerHTML = icon("play"); $("#plBtn").setAttribute("aria-label", "Play");
  }
  function stopPlay() { pauseTL(); body.classList.remove("playing"); $("#player").hidden = true; setCap(""); }
  function toggleTL() { if (playing) pauseTL(); else playTL(); }
  function alignTL() { const e = TL.find((it) => it.name === info().name && it.b === state.build); if (e) { tlT = e.start; $("#plScrub").value = String(tlT); $("#plTime").textContent = fmt(tlT) + " / " + fmt(TOTAL); } }
  $("#plScrub").addEventListener("input", (e) => { const x = +e.target.value; if (playing) { tlBase = x; tlT0 = performance.now(); } if (tlAudio) tlAudio.pause(); tlAudio = null; tlLine = null; syncTL(x, true); });

  /* ================= recorded fallback ================= */
  const FALL = {
    app: { what: "the app, recorded 18 Nov 2026", clips: ["p1", "r1b", "p3", "d2"] },
    call: { what: "her brother's call, recorded", clips: ["c1"], rate: 0.66, audio: [78.79, 137.07] },
  };
  let fallOn = false, fallTimer = 0;
  function openFall() {
    if (fallOn) return;
    const k = STOPS[state.stop].dataset.fall || "app", f = FALL[k];
    fallOn = true; if (playing) pauseTL();
    const v = $("#fallV"), a = $("#fallA"); let i = 0;
    $("#fall").hidden = false; $("#fallWhat").textContent = f.what;
    const playClip = () => { v.src = "clips/" + f.clips[i] + ".mp4"; v.playbackRate = f.rate || 1; v.muted = true; v.play().catch(() => {}); };
    v.onended = () => { if (f.clips.length > 1) { i = (i + 1) % f.clips.length; playClip(); } };
    playClip();
    if (f.audio) { a.currentTime = f.audio[0]; a.play().catch(() => {}); clearInterval(fallTimer); fallTimer = setInterval(() => { if (a.currentTime >= f.audio[1]) a.pause(); }, 250); }
  }
  function closeFall() {
    if (!fallOn) return; fallOn = false;
    const v = $("#fallV"), a = $("#fallA"); v.pause(); v.removeAttribute("src"); v.load(); a.pause(); clearInterval(fallTimer);
    $("#fall").hidden = true;
  }

  /* ================= reading: spine, top nav, videos ================= */
  (() => {
    const ol = $("#spine ol");
    STOPS.forEach((s, i) => {
      const li = document.createElement("li"); const a = document.createElement("a");
      a.href = "#" + s.id; const n = +s.dataset.act ? i : 0; // the slide's position, matching its heading (data-act keeps old numbers for CSS)
      a.innerHTML = n ? String(n) : icon("mark");
      const lab = document.createElement("span"); lab.textContent = n ? s.dataset.name : "Start"; a.appendChild(lab);
      li.appendChild(a); ol.appendChild(li);
    });
  })();
  const spineLinks = $$("#spine a"), navLinks = $$(".topnav a");
  const vis = new Map();
  const io = new IntersectionObserver((ents) => {
    ents.forEach((en) => {
      vis.set(en.target, en.intersectionRatio);
      if (en.target.matches(".act") && !state.presenting) $$("video", en.target).forEach((v) => (en.isIntersecting ? v.play().catch(() => {}) : v.pause()));
      if (en.target.id === "act-5" && en.isIntersecting) loadApp();
    });
    if (state.presenting) return;
    let best = null, br = 0; vis.forEach((r, el) => { if (r > br) { br = r; best = el; } });
    if (!best) return;
    const idx = STOPS.indexOf(best);
    spineLinks.forEach((a, i) => { a.setAttribute("aria-current", i === idx ? "true" : "false"); a.classList.toggle("seen", i < idx); });
    const id = best.id, map = { "act-1": 0, "act-2": 0, "act-3": 1, "act-4": 1, "act-5": 2, "act-6": 2, "act-8": 3, "act-9": 3, "act-10": 4, "act-11": 5 };
    navLinks.forEach((a, i) => a.setAttribute("aria-current", map[id] === i ? "true" : "false"));
  }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
  STOPS.forEach((s) => io.observe(s));
  if (REDUCE) $$("video").forEach((v) => v.removeAttribute("loop"));

  // act 1: the minutes she has waited
  let waited = 178;
  setInterval(() => {
    const on = state.presenting ? info().act === 1 : (vis.get($("#act-1")) || 0) > 0.2;
    if (!on) return;
    waited = waited >= 299 ? 178 : waited + 1;
    $("#waitedN").textContent = Math.floor(waited / 60) + " h " + String(waited % 60).padStart(2, "0") + " min";
  }, 900);

  /* ================= keys and buttons ================= */
  const CMD = {
    play: () => (playing ? pauseTL() : playTL()), present: () => present(), exit: () => unpresent(), stop: () => stopPlay(),
    clock: () => (clock.run ? pauseClock() : startClock()), notes: () => toggleNotes(), fallback: () => openFall(),
    edit: () => window.vcEdit && window.vcEdit.toggle(),
    nextSlide: () => nextSlide(), prevSlide: () => prevSlide(),
  };
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-cmd]"); if (!b) return; e.preventDefault(); (CMD[b.dataset.cmd] || (() => {}))(); });
  window.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t.closest && t.closest("input, textarea, select, [contenteditable]")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (body.classList.contains("editing") && e.key !== "Escape" && e.key.toLowerCase() !== "e") return;
    const k = e.key, digit = /^Digit([0-9])$/.exec(e.code);
    let handled = true;
    if (fallOn) { if (k === "Escape" || k === "f" || k === "F") closeFall(); else handled = false; }
    else if (k === "r" || k === "R") CMD.play();
    else if ((k === "p" || k === "P") && !state.presenting) present();
    else if (k === "e" || k === "E") CMD.edit();
    else if (!state.presenting) handled = false;
    else if (k === "ArrowRight" && e.shiftKey) nextSlide();
    else if (k === "ArrowLeft" && e.shiftKey) prevSlide();
    else if (k === "ArrowRight" || k === " " || k === "PageDown" || k === "Enter") next();
    else if (k === "ArrowLeft" || k === "PageUp" || k === "Backspace") prev();
    else if (digit && e.shiftKey && +digit[1] >= 1 && +digit[1] <= 9) go(+digit[1]);
    else if (digit && !e.shiftKey && digit[1] === "0") go(STOPS.length - 1, maxB(STOPS[STOPS.length - 1]));
    else if (k === "t" || k === "T") { if (e.shiftKey) resetClock(); else CMD.clock(); }
    else if (k === "s" || k === "S") toggleNotes();
    else if (k === "h" || k === "H") { const h = $("#hud"); h.hidden = !h.hidden; body.classList.toggle("hud-on", !h.hidden); }
    else if (k === "f" || k === "F") openFall();
    else if (k === "Escape") { if (playing) stopPlay(); else unpresent(); }
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  });

  new ResizeObserver(() => document.documentElement.style.setProperty("--hud-h", ($("#hud").offsetHeight || 0) + "px")).observe($("#hud"));

  function deepLink() {
    const m = /^#present(?:-(\d+)(?:-(\d+))?)?$/.exec(location.hash);
    if (!m) return;
    const stop = Math.min(+(m[1] || 1), STOPS.length - 1);
    if (!state.presenting) present(stop); else go(stop);
    if (m[2]) { state.build = Math.min(+m[2], maxB(STOPS[state.stop])); render(); }
  }

  /* act 2: each branch lands on its own channel */
  function layoutA2() {
    const svg = $(".a2-lines"); if (!svg || !svg.getBoundingClientRect().width) return;
    const r = svg.getBoundingClientRect(), paths = $$("path", svg), devs = $$("#act-2 .chan .device");
    devs.forEach((d, i) => {
      const b = d.getBoundingClientRect(); if (!paths[i]) return;
      const x = Math.round(((b.left + b.width / 2 - r.left) / r.width) * 1920);
      const y = Math.round(((b.top - r.top) / r.height) * 200) + 4;
      paths[i].setAttribute("d", "M960 0 C 960 " + Math.round(y * 0.6) + " " + x + " " + Math.round(y * 0.35) + " " + x + " " + y);
    });
  }
  new ResizeObserver(layoutA2).observe($("#act-2 .panel"));

  /* the separator dot: Overpass sets it tight, so give it its own even spacing */
  function sepify(root) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.includes(" · ") && !n.parentElement.closest("script, style, .sep, textarea") ? 1 : 2) });
    const hits = []; while (walk.nextNode()) hits.push(walk.currentNode);
    hits.forEach((n) => {
      const frag = document.createElement("span");
      n.nodeValue.split(" · ").forEach((part, i) => {
        if (i) { const d = document.createElement("span"); d.className = "sep"; d.setAttribute("aria-hidden", "true"); d.textContent = "·"; frag.append(d, "\u200b"); }
        frag.append(part);
      });
      n.parentNode.replaceChild(frag, n);
    });
  }
  window.vcSepify = sepify;

  /* ================= boot ================= */
  window.vcSite = { info, on: (fn) => { listeners.push(fn); fn(info()); }, go, present, unpresent, get presenting() { return state.presenting; } };
  readAll();
  Promise.all([fetch("data/pitch.json").then((r) => r.json()), fetch("data/pitch-audio.json").then((r) => r.json()).catch(() => ({}))])
    .then(([p, au]) => {
      PITCH = p; AUDIO = au || {};
      buildTimeline(); renderWords(); readAll(); sepify($("main")); layoutA2();
      $("#plScrub").max = String(TOTAL); $("#plTime").textContent = "0:00 / " + fmt(TOTAL);
      emit();
      deepLink(); addEventListener("hashchange", deepLink);
    })
    .catch((err) => { console.error("Could not load the pitch script", err); $$("[data-cmd=play]").forEach((b) => (b.disabled = true)); });
})();
