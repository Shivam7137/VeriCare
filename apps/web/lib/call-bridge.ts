import type { VoiceMonitorSnapshot } from "@prc/contracts";

// What the call bridge (components/call-bridge.tsx) sends the pitch site. Pure, so tests can
// check it.

export type BridgeCall = {
  id: string;
  mode: string;
  status: string;
  createdAt: string;
  maskedNumber: string | null;
};
export type BridgeEntry = {
  kind: string;
  speaker: string | null;
  label: string;
  status: string;
  text: string | null;
  at: string;
  /** For a tool: the status field of its result, such as "verified" or "cannot_share". */
  result: string | null;
};

const LIVE = ["in_progress", "awaiting_verification", "transferring"];
/** An older call would show the room a conversation that is not happening. */
const RECENT_MS = 15 * 60_000;

/** The call the slide shows: a live phone call from the last 15 minutes, else the newest one. */
export function pickCall<T extends BridgeCall>(calls: readonly T[], now: number): T | null {
  const recent = calls.filter(
    (call) => call.mode === "twilio" && now - Date.parse(call.createdAt) < RECENT_MS,
  );
  return recent.find((call) => LIVE.includes(call.status)) ?? recent[0] ?? null;
}

export type CallTurn = { speaker: "caller" | "assistant"; text: string; at: string };

/**
 * The conversation as turns: pieces in time order, consecutive pieces from one speaker joined,
 * a spoken code (stored redacted) shown as dots.
 */
export function callTurns(
  entries: readonly { kind: string; speaker?: string | null; text?: string | null; at: string }[],
): CallTurn[] {
  const turns: CallTurn[] = [];
  [...entries]
    .filter((entry) => entry.kind === "transcript" && entry.text?.trim())
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .forEach((entry) => {
      const speaker = entry.speaker === "caller" ? "caller" : "assistant";
      const text = entry
        .text!.trim()
        .replace(/\s*\[code redacted\]/g, " •")
        .trim();
      const last = turns[turns.length - 1];
      if (last && last.speaker === speaker) last.text = `${last.text} ${text}`;
      else turns.push({ speaker, text, at: entry.at });
    });
  return turns;
}

/**
 * The transcript, each tool's outcome status, and each text the caller was sent (its body as the
 * monitor stores it, code already redacted, and its delivery status). Never a tool's inputs or
 * full result.
 */
export function bridgeEntries(snapshot: VoiceMonitorSnapshot): BridgeEntry[] {
  return snapshot.entries
    .filter((entry) => ["transcript", "tool", "session"].includes(entry.kind))
    .map((entry) => {
      if (entry.id.startsWith("sms-")) {
        const sms = (entry.details ?? {}) as { body?: unknown; status?: unknown };
        return {
          kind: "sms",
          speaker: null,
          label: entry.label,
          status: entry.status,
          text: typeof sms.body === "string" ? sms.body : (entry.text ?? null),
          at: entry.at,
          result: typeof sms.status === "string" ? sms.status : null,
        };
      }
      const result = (entry.details?.result ?? null) as { status?: unknown } | null;
      return {
        kind: entry.kind,
        speaker: entry.speaker ?? null,
        label: entry.label,
        status: entry.status,
        text: entry.kind === "transcript" ? (entry.text ?? "").trim() : null,
        at: entry.at,
        result: entry.kind === "tool" && typeof result?.status === "string" ? result.status : null,
      };
    });
}
