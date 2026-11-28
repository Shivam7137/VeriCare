"use client";
import { useEffect, useRef, useState } from "react";
import type { VoiceMonitorSnapshot } from "@prc/contracts";
import { callTurns, pickCall, type BridgeCall } from "../../lib/call-bridge";
import { callGates, type Gates } from "../../lib/showcase";
import { api } from "../../lib/ui";
import { Icon } from "../journey-icons";

// The live phone call on the showcase stage (the pitch site's live-app slide): Alex's checks and
// the conversation as it is spoken, read from the same call monitor the staff use. It shows only
// while a phone call is on, or ended in the last 15 minutes, so the stage is unchanged otherwise.

const LIVE = ["in_progress", "awaiting_verification", "transferring"];
const request = <T,>(path: string) =>
  api<T>(`/api/backend/voice/${path}`, undefined, undefined, "professional");
const CHECKS: [keyof Omit<Gates, "refused">, string][] = [
  ["patient", "Patient found"],
  ["contact", "Caller on her list"],
  ["otp", "8-digit code"],
  ["privacy", "Location shared"],
];
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.floor(seconds % 60))).padStart(2, "0")}`;

export default function StageCall({ onShow }: { onShow: (shown: boolean) => void }) {
  const [call, setCall] = useState<BridgeCall | null>(null);
  const [snapshot, setSnapshot] = useState<VoiceMonitorSnapshot | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const feed = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      try {
        const { calls } = await request<{ calls: BridgeCall[] }>("calls");
        const next = pickCall(calls, Date.now());
        const data = next
          ? await request<VoiceMonitorSnapshot>(`calls/${encodeURIComponent(next.id)}/monitor`)
          : null;
        if (stopped) return;
        setCall(next);
        setSnapshot(data);
      } catch {
        /* No voice line on this server: the panel stays hidden. */
      }
      if (!stopped) timer = window.setTimeout(tick, 1000);
    };
    void tick();
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(clockTimer);
    };
  }, []);

  const shown = call !== null;
  useEffect(() => onShow(shown), [shown, onShow]);
  const entries = snapshot?.entries ?? [];
  const turns = callTurns(entries);
  const lastText = turns[turns.length - 1]?.text ?? "";
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [turns.length, lastText]);
  if (!call) return null;

  const live = LIVE.includes(call.status);
  const gates = callGates(entries);
  const started = Date.parse(entries[0]?.at ?? call.createdAt);
  const ended = Date.parse(entries[entries.length - 1]?.at ?? call.createdAt);
  const speaking = live ? turns[turns.length - 1]?.speaker : undefined;

  return (
    <section className="scx-panel scx-call" data-live={live || undefined} aria-label="Live call">
      <h2>
        <Icon name="phone" size={18} /> {live ? "Live call" : "Call ended"}
        <small>Twilio · Alex</small>
        <span className="scx-call-time">{clock(((live ? now : ended) - started) / 1000)}</span>
      </h2>
      <div className="scx-call-body">
        <p className="scx-call-who">
          <span className="scx-call-dot" aria-hidden="true" />
          {call.maskedNumber ? `Caller ${call.maskedNumber}` : "Caller"}
          <b>
            {live
              ? call.status === "awaiting_verification"
                ? "checking the code"
                : "on the line"
              : "hung up"}
          </b>
        </p>
        <ol className="scx-call-checks" aria-label="What Alex checked">
          {CHECKS.map(([key, label]) => (
            <li key={key} data-gate={gates[key]}>
              {label}
            </li>
          ))}
          {gates.refused && <li data-gate="fail">Refused · one polite sentence</li>}
        </ol>
        <ol className="scx-call-turns" ref={feed} aria-live="polite" aria-label="The conversation">
          {turns.length ? (
            turns.map((turn, index) => (
              <li
                key={`${turn.at}-${index}`}
                data-speaker={turn.speaker}
                data-speaking={
                  (index === turns.length - 1 && speaking === turn.speaker) || undefined
                }
              >
                <b>{turn.speaker === "caller" ? "Caller" : "Alex"}</b>
                {turn.text}
              </li>
            ))
          ) : (
            <li className="scx-call-empty">Alex is answering…</li>
          )}
        </ol>
      </div>
    </section>
  );
}
