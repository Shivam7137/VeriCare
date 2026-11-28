/* Act 1: one patient gives up. Plays once each time its build appears (Present) or the scene
   scrolls into view (reading): stands up from the chair, walks to the exit, the door opens,
   they leave, the door shuts, and the empty chair keeps the tag. Reduced motion: the end frame. */
(() => {
  "use strict";
  const scene = document.querySelector(".lwscene");
  if (!scene) return;
  const walker = scene.querySelector(".walker"), door = scene.querySelector(".door"), tag = scene.querySelector(".wtag"), doorway = scene.querySelector(".doorway");
  const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const OUT = "cubic-bezier(0.23, 1, 0.32, 1)", INOUT = "cubic-bezier(0.37, 0, 0.63, 1)";
  let running = [], timers = [], token = 0;

  function clear() {
    running.forEach((a) => a.cancel()); running = [];
    timers.forEach(clearTimeout); timers = [];
    walker.classList.remove("walking");
  }
  const go = (el, kf, opt) => { const a = el.animate(kf, { fill: "forwards", ...opt }); running.push(a); return a; };
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));

  function reset() {
    clear(); token++;
    go(walker, [{ transform: "translate(0, 22px) scaleY(0.94)", opacity: 1 }], { duration: 0 });
    go(door, [{ transform: "rotateY(0deg)" }], { duration: 0 });
    go(tag, [{ opacity: 0 }], { duration: 0 });
  }
  function endFrame() {
    clear();
    go(walker, [{ opacity: 0 }], { duration: 0 });
    go(door, [{ transform: "rotateY(0deg)" }], { duration: 0 });
    go(tag, [{ opacity: 1, transform: "none" }], { duration: 0 });
  }
  function play() {
    reset();
    if (REDUCE) { endFrame(); return; }
    const my = token;
    // distance from where the walker stands to the middle of the doorway, in screen pixels
    const w = walker.getBoundingClientRect(), d = doorway.getBoundingClientRect();
    const dx = d.left + d.width / 2 - (w.left + w.width / 2);
    const walkMs = 2600;
    // 1. stands up
    go(walker, [{ transform: "translate(0, 22px) scaleY(0.94)" }, { transform: "translate(0, 0) scaleY(1)" }], { duration: 480, easing: OUT });
    // 2. walks to the door (the stride runs on CSS while .walking is set)
    at(520, () => {
      if (my !== token) return;
      walker.classList.add("walking");
      go(walker, [{ transform: "translate(0, 0)" }, { transform: `translate(${dx}px, 0)` }], { duration: walkMs, easing: INOUT });
    });
    // 3. the door swings open as they arrive
    at(520 + walkMs - 700, () => { if (my === token) go(door, [{ transform: "rotateY(0deg)" }, { transform: "rotateY(-72deg)" }], { duration: 520, easing: OUT }); });
    // 4. they step through and are gone
    at(520 + walkMs, () => {
      if (my !== token) return;
      go(walker, [{ transform: `translate(${dx}px, 0) scale(1)`, opacity: 1 }, { transform: `translate(${dx + 26}px, -6px) scale(0.9)`, opacity: 0 }], { duration: 560, easing: OUT });
    });
    // 5. the door shuts; the empty chair keeps the tag
    at(520 + walkMs + 520, () => {
      if (my !== token) return;
      walker.classList.remove("walking");
      go(door, [{ transform: "rotateY(-72deg)" }, { transform: "rotateY(0deg)" }], { duration: 620, easing: INOUT });
      go(tag, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 360, delay: 260, easing: OUT });
    });
  }

  // Present mode: play when Act 1 reaches build 2 (index 1); start over if they step back
  let lastKey = "";
  const hook = () => {
    if (!window.vcSite) return setTimeout(hook, 50);
    window.vcSite.on((i) => {
      if (!i.presenting) { lastKey = ""; return; }
      const key = i.act === 1 ? (i.build >= 1 ? "on" : "off") : "away";
      if (key === lastKey) return;
      lastKey = key;
      if (key === "on") requestAnimationFrame(() => requestAnimationFrame(play));
      else reset();
    });
  };
  hook();

  // Reading: play the first time the room is mostly on screen
  let played = false;
  new IntersectionObserver((ents) => {
    ents.forEach((en) => {
      if (document.body.classList.contains("presenting")) return;
      if (en.isIntersecting && en.intersectionRatio > 0.6 && !played) { played = true; play(); }
      if (!en.isIntersecting) played = false;
    });
  }, { threshold: [0, 0.6] }).observe(scene.closest(".a1-room"));

  reset();
})();
