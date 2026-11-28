"use client";
import { useEffect, useRef, useState } from "react";
import type { VoiceMonitorSnapshot } from "@prc/contracts";
import type { DeskTask } from "../../lib/journey";
import {
  agentChoice,
  callGates,
  rangeOf,
  rangeText,
  sameRange,
  type Gates,
  type MonitorCall,
  type Range,
} from "../../lib/showcase";
import { api } from "../../lib/ui";
import { Icon } from "../journey-icons";
import { useDesk } from "./desk-context";
import StageCall from "./stage-call";

// The finale's one-screen stage: Maya's phone, the nurse queue and a third panel (Board, Call
// monitor or Live feed) side by side, so the operator never juggles tabs. Each panel is the real
// app in a frame; the strip on top reads the same Desk the nurses see. It only reads: every
// change still goes through the demo bar docked below, and through the hospital feed.

const MAYA = "Maya Chen";
const PHONE = { w: 390, h: 844 };
type Pane = "board" | "monitor" | "feed";
const PANES: Record<Pane, { label: string; src: string }> = {
  board: { label: "Board", src: "/professional/ed/board" },
  monitor: { label: "Call monitor", src: "/professional/monitor" },
  feed: { label: "Live feed", src: "/professional/ed/mission" },
};
const TASK_TITLE: Record<DeskTask["kind"], string> = {
  recheck: "Priority 1 recheck · no AI in this path",
  question: "Family question relayed to the nurses",
  leaving: "Patient may be leaving",
  interpreter: "Interpreter requested",
  comfort: "Comfort request",
};

export default function Showcase() {
  const { desk } = useDesk();
  const [pane, setPane] = useState<Pane>("board");
  const [opened, setOpened] = useState<Set<Pane>>(() => new Set(["board"]));
  const [reloads, setReloads] = useState<Record<string, number>>({});
  const [shift, setShift] = useState<{ before: Range; key: string } | null>(null);
  const [choices, setChoices] = useState<{ notify: number; hold: number } | null>(null);
  const [popup, setPopup] = useState<DeskTask | null>(null);
  const [gates, setGates] = useState<Gates | null>(null);
  const lastRange = useRef<Range>(null);
  const baseline = useRef<Set<string> | null>(null);
  const counted = useRef(new Map<string, "notify" | "hold" | "other">());
  const knownTasks = useRef<Set<string> | null>(null);
  // ?stage=1: the pitch site's slide. Only Maya's phone and the live feed; the demo bar drives it.
  const [stage, setStage] = useState(false);
  // A phone call (live, or ended in the last 15 minutes) adds its panel to the stage.
  const [callShown, setCallShown] = useState(false);
  useEffect(() => setStage(new URLSearchParams(window.location.search).get("stage") === "1"), []);
  // On the stage the phone page renders at a real phone's size and is scaled to fit its frame.
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = screen.current;
    const panel = box?.closest(".scx-phone");
    if (!stage || !box || !panel) return;
    const root = document.documentElement;
    // The phone runs full height; the demo bar docks beside it (showcase.css reads the width).
    const fit = () => {
      box.style.setProperty("--scx-scale", String(box.clientHeight / PHONE.h));
      root.style.setProperty("--scx-phone-w", `${panel.getBoundingClientRect().right}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--scx-phone-w");
    };
  }, [stage]);

  const maya = desk?.patients.find((patient) => patient.name === MAYA);
  const range = rangeOf(maya);

  // Maya's range just before a demo action is the "before" of the shift we show.
  useEffect(() => {
    const listen = (event: Event) => {
      const { key, phase } = (event as CustomEvent<{ key: string; phase: string }>).detail;
      if (phase !== "start" || !/^(urgent-3|surge|add|level|next|maya-next)/.test(key)) return;
      setShift({ before: lastRange.current, key });
      baseline.current = new Set(desk?.agent.runs.map((run) => run.id) ?? []);
      counted.current = new Map();
      setChoices({ notify: 0, hold: 0 });
    };
    window.addEventListener("vc-demo-action", listen);
    return () => window.removeEventListener("vc-demo-action", listen);
  }, [desk]);

  useEffect(() => {
    if (!desk) return;
    lastRange.current = range;
    // Count each wake the agent made since the action, once, across polls.
    if (baseline.current) {
      for (const run of desk.agent.runs)
        if (!baseline.current.has(run.id) && !counted.current.has(run.id))
          counted.current.set(run.id, agentChoice(run));
      const all = [...counted.current.values()];
      setChoices({
        notify: all.filter((value) => value === "notify").length,
        hold: all.filter((value) => value === "hold").length,
      });
    }
    // A new nurse task pops up for a few seconds: "I feel worse", or a question from a call.
    const ids = new Set(desk.tasks.map((task) => task.id));
    if (knownTasks.current) {
      const fresh = desk.tasks.find((task) => !knownTasks.current!.has(task.id));
      if (fresh) setPopup(fresh);
    }
    knownTasks.current = ids;
  }, [desk]);
  useEffect(() => {
    if (!popup) return;
    const timer = window.setTimeout(() => setPopup(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [popup]);

  // The newest phone call's gates, while the monitor is open or a call is live.
  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      try {
        const { calls } = await api<{ calls: MonitorCall[] }>(
          "/api/backend/voice/calls",
          undefined,
          undefined,
          "professional",
        );
        // Only a call from the last ten minutes: an old call's checks would mislead the room.
        const newest =
          calls.find(
            (call) => call.mode === "twilio" && Date.now() - Date.parse(call.createdAt) < 600_000,
          ) ?? null;
        if (!newest && !stopped) setGates(null);
        if (newest) {
          const snapshot = await api<VoiceMonitorSnapshot>(
            `/api/backend/voice/calls/${encodeURIComponent(newest.id)}/monitor`,
            undefined,
            undefined,
            "professional",
          );
          if (!stopped) setGates(callGates(snapshot.entries));
        }
      } catch {
        /* No voice line on this server: the strip stays idle. */
      }
      if (!stopped) timer = window.setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);

  const choose = (next: Pane) => {
    setPane(next);
    setOpened((current) => new Set(current).add(next));
  };
  const reload = (key: string) =>
    setReloads((current) => ({ ...current, [key]: (current[key] ?? 0) + 1 }));
  const frame = (key: string, src: string, title: string, hidden = false) => (
    <iframe
      key={`${key}-${reloads[key] ?? 0}`}
      className="scx-frame"
      src={src}
      title={title}
      hidden={hidden}
    />
  );

  const held = desk
    ? Math.round((100 * desk.accuracy.inside) / Math.max(1, desk.accuracy.total))
    : null;
  const moved = shift && !sameRange(shift.before, range);
  const gateList: [keyof Omit<Gates, "refused">, string][] = [
    ["patient", "Patient"],
    ["privacy", "Privacy"],
    ["contact", "Contact"],
    ["otp", "OTP"],
  ];

  const phone = (
    <section className="scx-panel scx-phone" aria-label="Maya's phone">
      <h2>
        <Icon name="phone" size={18} /> Maya&rsquo;s phone <small>/patient/visit</small>
        <button type="button" onClick={() => reload("phone")} aria-label="Reload Maya's phone">
          ↻
        </button>
      </h2>
      <div className="scx-device">
        {stage ? (
          <div className="scx-screen" ref={screen}>
            {frame("phone", "/patient/visit", "Maya's visit page")}
          </div>
        ) : (
          frame("phone", "/patient/visit", "Maya's visit page")
        )}
      </div>
    </section>
  );

  if (stage)
    return (
      <div className="scx" data-stage aria-label="Live showcase">
        <div className="scx-panels" data-call={callShown || undefined}>
          {phone}
          <StageCall onShow={setCallShown} />
          <section className="scx-panel" aria-label={PANES.feed.label}>
            <h2>
              <Icon name="spark" size={18} /> {PANES.feed.label}
              <small>every event the hospital sends</small>
              <button
                type="button"
                onClick={() => reload("feed")}
                aria-label="Reload the live feed"
              >
                ↻
              </button>
            </h2>
            {frame("feed", PANES.feed.src, PANES.feed.label)}
          </section>
        </div>
      </div>
    );

  return (
    <div className="scx" aria-label="Live showcase">
      <header className="scx-head">
        <span className="scx-brand">
          <Icon name="heart" size={22} />
          <b>
            <i>Veri</i>Care
          </b>
          <small>Live showcase</small>
        </span>

        <span className="scx-pill" data-tone={moved ? "care" : undefined} aria-live="polite">
          <Icon name="forecast" size={18} />
          Maya
          <b>{maya ? rangeText(range) : "not in the ER"}</b>
          {moved && <s>{rangeText(shift.before)}</s>}
        </span>

        <span className="scx-pill" title="Stage-time wait model">
          <Icon name="spark" size={18} />
          {desk?.model ? (
            <>
              Wait model <b>{desk.model.version}</b> · 15 quantile trees
            </>
          ) : (
            <>Queue formula</>
          )}
        </span>

        {choices && (
          <>
            <span className="scx-pill" data-tone="teal" aria-live="polite">
              notify <b>{choices.notify}</b>
            </span>
            <span className="scx-pill" data-tone="quiet" aria-live="polite">
              do_nothing <b>{choices.hold}</b> held back
            </span>
          </>
        )}

        <span
          className="scx-pill"
          data-tone="ok"
          title="Share of published ranges the outcome fell inside"
        >
          <Icon name="target" size={18} />
          80% target · auto-calibrating
          {held !== null && desk!.accuracy.total > 0 ? ` · ${held}% held` : ""}
        </span>

        <ol className="scx-gates" aria-label="Family call checks">
          {gateList.map(([key, label]) => (
            <li key={key} data-gate={gates?.[key] ?? "wait"}>
              {label}
            </li>
          ))}
          {gates?.refused && <li data-gate="fail">Refused · same sentence</li>}
        </ol>
      </header>

      {popup && (
        <div className="scx-pop" data-kind={popup.kind} role="status">
          <Icon name={popup.kind === "recheck" ? "alert" : "inbox"} size={22} />
          <span>
            <b>{TASK_TITLE[popup.kind]}</b>
            <small>
              {popup.patientName} · {popup.summary}
            </small>
          </span>
        </div>
      )}

      <div className="scx-panels">
        {phone}

        <section className="scx-panel" aria-label="Nurse queue">
          <h2>
            <Icon name="inbox" size={18} /> Nurse queue <small>Now · priority first</small>
            <button type="button" onClick={() => reload("now")} aria-label="Reload the nurse queue">
              ↻
            </button>
          </h2>
          {frame("now", "/professional/ed", "Nurse queue")}
        </section>

        <section className="scx-panel" aria-label={PANES[pane].label}>
          <h2>
            <span className="scx-tabs" role="group" aria-label="Third panel">
              {(Object.keys(PANES) as Pane[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={pane === key}
                  onClick={() => choose(key)}
                >
                  {PANES[key].label}
                </button>
              ))}
            </span>
            <button
              type="button"
              onClick={() => reload(pane)}
              aria-label={`Reload ${PANES[pane].label}`}
            >
              ↻
            </button>
          </h2>
          {(Object.keys(PANES) as Pane[]).map((key) =>
            opened.has(key) ? frame(key, PANES[key].src, PANES[key].label, pane !== key) : null,
          )}
        </section>
      </div>
    </div>
  );
}
