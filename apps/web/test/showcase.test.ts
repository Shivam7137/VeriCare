import assert from "node:assert/strict";
import test from "node:test";
import type { VoiceMonitorEntry } from "@prc/contracts";
import type { AgentRun } from "../lib/journey";
import { agentChoice, callGates, rangeText, sameRange } from "../lib/showcase";

const run = (plan: AgentRun["plan"]): AgentRun => ({
  id: "r",
  wake: "estimate_shift",
  planner: "rules",
  model: null,
  fallbackReason: null,
  plan,
  latencyMs: 4,
  at: "2030-01-07T12:00:00.000Z",
  patientName: "Maya Chen",
});
const tool = (label: string, status: string): VoiceMonitorEntry => ({
  id: `tool-${label}`,
  kind: "tool",
  label,
  at: "2030-01-07T12:00:00.000Z",
  status: "complete",
  details: { result: { status } },
});

test("the showcase counts a sent update as notify and restraint as held back", () => {
  assert.equal(
    agentChoice(run([{ tool: "notify", args: {}, verdict: "done", why: "" }])),
    "notify",
  );
  assert.equal(
    agentChoice(run([{ tool: "do_nothing", args: {}, verdict: "done", why: "" }])),
    "hold",
  );
  // The Guardian refused the update: nothing went out, so it was held back.
  assert.equal(
    agentChoice(run([{ tool: "notify", args: {}, verdict: "denied", why: "" }])),
    "hold",
  );
  assert.equal(
    agentChoice(run([{ tool: "open_staff_task", args: {}, verdict: "done", why: "" }])),
    "other",
  );
});

test("call gates light up from the call's own tool results", () => {
  const verified = callGates([
    tool("identify_emergency_patient", "details_recorded"),
    tool("send_emergency_contact_code", "authorization_required"),
    tool("verify_emergency_contact_code", "verified"),
    tool("get_emergency_patient_location", "location_available"),
  ]);
  assert.deepEqual(verified, {
    patient: "pass",
    privacy: "pass",
    contact: "pass",
    otp: "pass",
    refused: false,
  });
  const refused = callGates([
    tool("identify_emergency_patient", "details_recorded"),
    tool("send_emergency_contact_code", "cannot_share"),
  ]);
  assert.equal(refused.contact, "fail");
  assert.equal(refused.otp, "wait");
  assert.equal(refused.refused, true);
});

test("ranges compare and print plainly", () => {
  assert.equal(rangeText({ low: 40, high: 95 }), "40–95 min");
  assert.equal(rangeText(null), "—");
  assert.ok(sameRange({ low: 1, high: 2 }, { low: 1, high: 2 }));
  assert.ok(!sameRange({ low: 1, high: 2 }, null));
});
