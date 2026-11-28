import assert from "node:assert/strict";
import test from "node:test";
import type { VoiceMonitorSnapshot } from "@prc/contracts";
import { bridgeEntries, callTurns, pickCall } from "../lib/call-bridge";

test("the conversation reads as turns in time order, with a spoken code as dots", () => {
  const piece = (speaker: string, text: string, second: number) => ({
    kind: "transcript",
    speaker,
    text,
    at: `2026-11-28T15:00:${String(second).padStart(2, "0")}Z`,
  });
  const turns = callTurns([
    piece("assistant", " Hi, I'm Alex. ", 1),
    piece("caller", "So it's [code redacted] [code redacted]", 9),
    piece("caller", "Hi, I just", 4),
    piece("caller", "want to check on my sister", 5),
    { kind: "tool", speaker: null, text: null, at: "2026-11-28T15:00:06Z" },
    piece("assistant", "  ", 7),
  ]);
  assert.deepEqual(
    turns.map((turn) => [turn.speaker, turn.text]),
    [
      ["assistant", "Hi, I'm Alex."],
      ["caller", "Hi, I just want to check on my sister So it's • •"],
    ],
  );
});

const now = Date.parse("2026-11-28T15:00:00Z");
const call = (id: string, minutesAgo: number, status: string, mode = "twilio") => ({
  id,
  mode,
  status,
  createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
  maskedNumber: "***0123",
});

test("the slide follows a live phone call from the last 15 minutes", () => {
  const calls = [call("ended", 1, "completed"), call("live", 3, "in_progress")];
  assert.equal(pickCall(calls, now)?.id, "live");
});

test("a just-ended call stays on the slide; an old stuck call never shows", () => {
  const calls = [call("ended", 2, "completed"), call("stuck", 70_000, "awaiting_verification")];
  assert.equal(pickCall(calls, now)?.id, "ended");
  assert.equal(pickCall([call("stuck", 70_000, "awaiting_verification")], now), null);
  assert.equal(pickCall([call("sim", 1, "in_progress", "simulated")], now), null);
});

test("a text to the caller leaves as its redacted body and delivery status", () => {
  const snapshot = {
    entries: [
      {
        id: "sms-b3216ae7",
        kind: "tool",
        label: "SMS · delivered",
        status: "complete",
        at: "2026-11-28T15:00:00Z",
        text: "ignored",
        details: {
          body: "VeriCare demo: one-time verification code [redacted].",
          status: "delivered",
          maskedRecipient: "***0123",
        },
      },
    ],
    captureWarning: null,
    persisted: true,
    streamConnected: true,
  } as unknown as VoiceMonitorSnapshot;
  const [sms] = bridgeEntries(snapshot);
  assert.equal(sms?.kind, "sms");
  assert.equal(sms?.text, "VeriCare demo: one-time verification code [redacted].");
  assert.equal(sms?.result, "delivered");
  assert.equal(JSON.stringify(sms).includes("0123"), false);
});

test("only a tool's outcome status leaves the bridge, never its inputs", () => {
  const snapshot = {
    entries: [
      {
        id: "t1",
        kind: "tool",
        label: "send_emergency_contact_code",
        status: "complete",
        at: "2026-11-28T15:00:00Z",
        details: { arguments: { callerName: "Jordan Lee" }, result: { status: "cannot_share" } },
      },
      {
        id: "s1",
        kind: "transcript",
        speaker: "caller",
        label: "Caller",
        status: "complete",
        text: " Okay. Thank you ",
        at: "2026-11-28T15:00:05Z",
      },
      { id: "r1", kind: "response", label: "Model response", status: "complete", at: "x" },
    ],
    captureWarning: null,
    persisted: true,
    streamConnected: true,
  } as unknown as VoiceMonitorSnapshot;
  const sent = bridgeEntries(snapshot);
  assert.equal(sent.length, 2);
  assert.equal(sent[0]?.result, "cannot_share");
  assert.equal(JSON.stringify(sent).includes("Jordan"), false);
  assert.equal(sent[1]?.text, "Okay. Thank you");
});
