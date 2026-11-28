#!/usr/bin/env node
// Drives the demo department from a terminal, so screen recordings show only the product.
// It sends the same actions as the floating demo bar (POST /journey/demo/act) as the demo staff
// account, so every change still flows through the hospital feed. Local demo mode only.
//
//   npm run demo:cli -- status            what the department and Maya look like now
//   npm run demo:cli -- watch             status every 2 s (Ctrl+C to stop)
//   npm run demo:cli -- reset --yes       start over: fresh department, Maya at the front desk
//   npm run demo:cli -- start | pause     run or stop the department clock
//   npm run demo:cli -- speed 10          1, 10, 60 or 300 simulated minutes per real minute
//   npm run demo:cli -- next [name]       move Maya (or the named patient) to the next step
//   npm run demo:cli -- surge             five urgent arrivals at once
//   npm run demo:cli -- add 3 [2]         three walk-ins, already triaged (optionally at level 2)
//   npm run demo:cli -- skip 60           play 60 simulated minutes forward
//   npm run demo:cli -- walkins off|normal|busy   staff low|normal|high
//   npm run demo:cli -- keep              postpone the 30-minute idle restart
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API = process.env.DEMO_CLI_API ?? "http://127.0.0.1:4100";

async function token() {
  const sessions = JSON.parse(await readFile(resolve(root, ".env.sessions.json"), "utf8"));
  const staff = sessions["synthetic-staff-001"];
  if (!staff?.token) throw new Error("No demo staff session. Run: npm run demo:credentials");
  if (Date.parse(staff.expiresAt) <= Date.now())
    throw new Error(
      "The demo sessions have expired. Move .env.sessions.json aside, then run: npm run demo:credentials",
    );
  return staff.token;
}

async function call(path, body) {
  const response = await fetch(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${await token()}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path} → ${response.status} ${data.error ?? ""}`.trim());
  return data;
}

const act = async (action) => (await call("/journey/demo/act", action)).state;
const state = () => call("/journey/demo/state");

const time = (iso) =>
  new Date(iso).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
const mins = (n) => (n == null ? "–" : n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`);

function print(s) {
  if (!s?.active) return console.log("No demo department yet. Run: npm run demo:cli -- reset --yes");
  const c = s.counts;
  console.log(
    `${time(s.clock)} · ${s.running ? `running ×${s.speed}` : "paused"}` +
      `${s.skipping ? ` · skipping ${s.skipping} min` : ""} · walk-ins ${s.arrivals} · staff ${s.staffing}`,
  );
  console.log(
    `In department ${c.inDepartment} · waiting ${c.waiting} · being seen ${c.beingSeen} · boarding ${c.boarding} · finished ${c.finished}`,
  );
  console.log(`Wait model: typical wait to be seen ${mins(s.model.medianMinutes)} (${s.model.version})`);
  const f = s.focus;
  if (f) {
    const est = f.estimate ? ` · estimate ${f.estimate.low}–${f.estimate.high} min (typical ${f.estimate.typical})` : "";
    console.log(`Focus: ${f.name} · ${f.step}${f.waitMinutes != null ? ` · waited ${mins(f.waitMinutes)}` : ""}${est}${f.next ? ` · next: ${f.next}` : ""}`);
  }
  for (const item of s.recent.slice(0, 4)) console.log(`  ${time(item.at)}  ${item.text}`);
}

async function patientId(name) {
  const s = await state();
  if (!name) {
    if (!s.focus) throw new Error("No focus patient. Name one: next <name>");
    return s.focus.id;
  }
  const hit = s.patients.find((p) => p.name.toLowerCase().includes(name.toLowerCase()));
  if (!hit) throw new Error(`No open visit matches "${name}".`);
  if (hit.scripted) throw new Error(`${hit.name} follows a fixed script and cannot be moved.`);
  return hit.id;
}

const [command = "status", ...rest] = process.argv.slice(2);
const n = (value, label) => {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`${label} must be a positive number`);
  return v;
};

try {
  switch (command) {
    case "status":
      print(await state());
      break;
    case "watch":
      for (;;) {
        console.clear();
        print(await state());
        await new Promise((r) => setTimeout(r, 2000));
      }
    case "start":
    case "play":
      print(await act({ type: "play" }));
      break;
    case "pause":
      print(await act({ type: "pause" }));
      break;
    case "speed":
      print(await act({ type: "speed", value: n(rest[0], "speed") }));
      break;
    case "next":
      print(await act({ type: "next", patientId: await patientId(rest.join(" ")) }));
      break;
    case "surge":
      print(await act({ type: "surge" }));
      break;
    case "add":
      // add <count> [triage level 1-5]
      print(
        await act({
          type: "add",
          count: n(rest[0] ?? 1, "count"),
          ...(rest[1] ? { ctas: n(rest[1], "triage level") } : {}),
        }),
      );
      break;
    case "skip":
      print(await act({ type: "skip", minutes: n(rest[0], "minutes") }));
      break;
    case "walkins":
      print(await act({ type: "arrivals", value: rest[0] }));
      break;
    case "staff":
      print(await act({ type: "staffing", value: rest[0] }));
      break;
    case "keep":
      // Counts as use, so the demo does not start over by itself for another 30 minutes.
      print(await act({ type: "keep" }));
      break;
    case "reset":
      if (!rest.includes("--yes"))
        throw new Error("Reset wipes every fictional ER visit. Run again with --yes to confirm.");
      print(await act({ type: "reset" }));
      break;
    default:
      throw new Error(`Unknown command "${command}". See the top of scripts/demo-cli.mjs.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
