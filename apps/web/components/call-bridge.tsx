"use client";

import { useEffect, useState } from "react";
import type { VoiceMonitorSnapshot } from "@prc/contracts";
import { bridgeEntries, pickCall, type BridgeCall as Call } from "../lib/call-bridge";
import { journey } from "../lib/journey";
import { api } from "../lib/ui";
import { enterWorkspace } from "../lib/workspace";

// Feeds the pitch site's call slide in real time. The site frames this page (hidden) and gets
// the current phone call, as the call monitor sees it, by postMessage: its transcript and each
// tool's outcome. Only the outcome status of a tool goes out, never its inputs or full result,
// and only to a pitch site running on this computer.

/** Only a pitch site on this computer may receive the call. */
function parentOrigin(): string | null {
  try {
    const origin = new URL(document.referrer).origin;
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "127.0.0.1" ? origin : null;
  } catch {
    return null;
  }
}

const request = <T,>(path: string) =>
  api<T>(`/api/backend/voice/${path}`, undefined, undefined, "professional");

export default function CallBridge() {
  const [note, setNote] = useState("Connecting…");
  useEffect(() => {
    const target = parentOrigin();
    if (!target || window.parent === window) {
      setNote("Open the pitch site: this page only feeds its call slide.");
      return;
    }
    let stopped = false;
    let timer = 0;
    let signedIn = false;
    const tick = async () => {
      try {
        if (!signedIn) {
          await enterWorkspace("professional");
          signedIn = true;
        }
        const { calls } = await request<{ calls: Call[] }>("calls");
        const call = pickCall(calls, Date.now());
        const snapshot = call
          ? await request<VoiceMonitorSnapshot>(`calls/${encodeURIComponent(call.id)}/monitor`)
          : null;
        if (stopped) return;
        window.parent.postMessage(
          {
            source: "vericare-call",
            call: call && {
              id: call.id,
              status: call.status,
              createdAt: call.createdAt,
              maskedNumber: call.maskedNumber,
            },
            live: snapshot?.streamConnected ?? false,
            entries: snapshot ? bridgeEntries(snapshot) : [],
          },
          target,
        );
        setNote(call ? `Feeding call ${call.id.slice(0, 8)}` : "No call in the last 15 minutes");
      } catch {
        signedIn = false;
        if (!stopped) setNote("Reconnecting…");
      }
      if (!stopped) timer = window.setTimeout(tick, 1000);
    };
    void tick();
    // The Guardian slide's live counts: department totals only, never a patient or a message.
    let totalsTimer = 0;
    const totals = async () => {
      try {
        if (signedIn) {
          const { totals: t } = await journey.mission();
          if (!stopped)
            window.parent.postMessage(
              {
                source: "vericare-totals",
                totals: {
                  decisions: t.runs,
                  modelDecisions: t.modelRuns,
                  stopped: t.denied,
                  heldBack: t.held,
                  messages: t.messages,
                  staffTasks: t.tasks,
                  openVisits: t.open,
                },
              },
              target,
            );
        }
      } catch {
        /* Mission control unavailable: the slide keeps its last counts. */
      }
      if (!stopped) totalsTimer = window.setTimeout(totals, 3000);
    };
    void totals();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearTimeout(totalsTimer);
    };
  }, []);
  return (
    <main style={{ padding: 16, fontFamily: "system-ui", fontSize: 13 }}>
      <p>VeriCare call bridge · {note}</p>
    </main>
  );
}
