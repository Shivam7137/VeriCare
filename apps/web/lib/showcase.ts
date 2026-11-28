import type { VoiceMonitorEntry } from "@prc/contracts";
import type { AgentRun, DeskPatient } from "./journey";

// What the live showcase reads off the Desk and the call monitor. Pure, so tests can check it.

export type Range = { low: number; high: number } | null;
export type Gate = "wait" | "pass" | "fail";
export type Gates = { patient: Gate; privacy: Gate; contact: Gate; otp: Gate; refused: boolean };
export type MonitorCall = { id: string; mode: string; status: string; createdAt: string };

export const rangeOf = (patient?: DeskPatient): Range =>
  patient?.range ? { low: patient.range.lowMinutes, high: patient.range.highMinutes } : null;
export const rangeText = (range: Range) => (range ? `${range.low}–${range.high} min` : "—");
export const sameRange = (a: Range, b: Range) => a?.low === b?.low && a?.high === b?.high;

/** What one Visit Agent wake decided: tell the family, hold back, or something else. */
export function agentChoice(run: AgentRun): "notify" | "hold" | "other" {
  const done = run.plan.filter((step) => step.verdict === "done").map((step) => step.tool);
  if (done.includes("notify")) return "notify";
  if (done.every((tool) => tool === "do_nothing" || tool === "schedule_wake")) return "hold";
  return "other";
}

/** The four checks a family call passes, read from the call's own tool results. */
export function callGates(entries: VoiceMonitorEntry[]): Gates {
  const gates: Gates = {
    patient: "wait",
    privacy: "wait",
    contact: "wait",
    otp: "wait",
    refused: false,
  };
  for (const entry of entries) {
    if (entry.kind !== "tool" || entry.status === "running") continue;
    const result = (entry.details?.result ?? {}) as { status?: string };
    const status = result.status ?? "";
    if (status === "cannot_share") gates.refused = true;
    if (entry.label === "identify_emergency_patient" && status === "details_recorded")
      gates.patient = "pass";
    if (entry.label === "send_emergency_contact_code") {
      if (status === "authorization_required" || status === "verified") gates.contact = "pass";
      else if (status === "cannot_share" || status === "contact_retry") gates.contact = "fail";
    }
    if (entry.label === "verify_emergency_contact_code") {
      if (status === "verified") gates.otp = "pass";
      else if (status === "verification_failed" || status === "verification_locked")
        gates.otp = "fail";
    }
    if (entry.label === "get_emergency_patient_location") {
      if (status === "location_available") {
        gates.privacy = "pass";
        gates.otp = "pass";
        gates.contact = "pass";
      } else if (status === "location_unavailable") gates.privacy = "fail";
    }
  }
  return gates;
}
