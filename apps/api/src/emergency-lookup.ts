import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import {
  emergencyCodeInputSchema,
  emergencyContactInputSchema,
  emergencyPatientInputSchema,
} from "@prc/contracts";
import { BackendError, transaction, type Database } from "./domain.js";
import { callRow, event, hash, mask, requireActiveSession } from "./voice-store-support.js";
import type { SmsProvider } from "./twilio-sms.js";
import { dispatchEmergencySms } from "./emergency-sms.js";

type PatientRecord = {
  patient_id: string;
  display_name: string;
  date_of_birth: string;
  contact_name: string;
  contact_relationship: string;
  contact_number: string | null;
  facility: string;
  department: string;
  area: string;
  visitor_instructions: string;
  location_shareable: boolean;
};
type Session = {
  patient_id: string | null;
  lookup_attempts: number;
  verification_failures: number;
  verified_until: Date | null;
  contact_fingerprint: string | null;
};
type Challenge = {
  sms_id: string;
  patient_id: string;
  code_hash: string;
  contact_fingerprint: string;
  expires_at: Date;
  consumed_at: Date | null;
  invalidated_at: Date | null;
  created_at: Date;
  status: string;
  recipient_number: string | null;
};
const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
/**
 * How a name sounds on the phone: each word keeps its first letter and drops later vowels
 * and repeated letters, so a misheard vowel ("Chen" heard as "Chan") still compares equal.
 * Used only after an exact match fails, and only when exactly one record fits.
 */
export const nameSkeleton = (value: string) =>
  normalize(value)
    .normalize("NFD")
    .replace(/[^a-z ]/g, "")
    .split(" ")
    .filter(Boolean)
    .map(
      (word) =>
        word[0] +
        word
          .slice(1)
          .replace(/[aeiouy]/g, "")
          .replace(/(.)\1+/g, "$1"),
    )
    .join(" ");
const sameName = (spoken: string, recorded: string) =>
  normalize(spoken) === normalize(recorded) || nameSkeleton(spoken) === nameSkeleton(recorded);
const digitWords: Record<string, string> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
};
const fingerprint = (patient: PatientRecord) =>
  hash(
    JSON.stringify([
      patient.patient_id,
      patient.display_name,
      patient.date_of_birth,
      normalize(patient.contact_name),
      normalize(patient.contact_relationship),
      patient.contact_number,
      patient.location_shareable,
    ]),
  );
const locked = () => ({
  status: "verification_locked",
  message:
    "The code could not be verified after five attempts. Please contact the hospital reception team for help.",
});
/**
 * The one sentence a caller hears whenever anything stops the lookup: a name or birth date
 * that matches no one, a caller who is not the registered contact, too many attempts, or a
 * record that may not be shared. It is the same words every time, so a refusal never confirms
 * that the patient is in the department, and never names them or the registered contact.
 */
export const EMERGENCY_HANDOFF_LINE =
  "I'm sorry, I can't share any information about that. Please speak with the ER team.";
export const cannotShare = () => ({
  status: "cannot_share",
  say: EMERGENCY_HANDOFF_LINE,
  message: `Say only: "${EMERGENCY_HANDOFF_LINE}" Do not say whether the patient or the contact matched, do not use the patient's name or he, she, him, his or her, and do not mention verification or a location.`,
});
/**
 * The first failed contact check on a call gets one neutral second try: callers often mishear
 * the question or give the relationship backwards ("my sister" for a brother). The words are the
 * same whether or not the patient exists, so the retry reveals nothing. The next failure refuses.
 */
export const contactRetry = () => ({
  status: "contact_retry",
  message:
    "Say briefly that you couldn't confirm that yet. Ask once more for the caller's own full name and how they are related to the person they are calling about, for example 'I'm her brother'. Do not say whether anything matched, and do not mention the registered contact.",
});
const needPatient = () => ({
  status: "patient_details_required",
  message: "Ask for the patient's full name and date of birth before looking up a location.",
});
const needContact = () => ({
  status: "contact_verification_required",
  message:
    "Ask the caller's full name and relationship, then send a code to the registered contact. Do not ask for a staff or portal code.",
});

export class EmergencyLookup {
  readonly now: () => Date;
  constructor(
    readonly pool: Pool,
    readonly options: {
      now?: () => Date;
      provider?: SmsProvider;
      demoEnabled?: boolean;
      /** VOICE_CONCISE_DEMO: refuse on the first contact mismatch, with no second try. */
      concise?: boolean;
    } = {},
  ) {
    this.now = options.now ?? (() => new Date());
  }
  private async active(db: Database, callId: string) {
    const call = await callRow(db, callId, true);
    await requireActiveSession(db, call, this.now());
    if (!call.department_id) throw new BackendError("emergency_department_required", 409);
    return call;
  }
  private async session(db: Database, callId: string) {
    return (
      await db.query<Session>("SELECT * FROM voice_emergency_sessions WHERE call_id=$1", [callId])
    ).rows[0];
  }
  private async patient(db: Database, patientId: string, departmentId: string) {
    return (
      await db.query<PatientRecord>(
        `SELECT r.*,r.date_of_birth::text,p.display_name FROM emergency_patient_records r
       JOIN patients p ON p.id=r.patient_id WHERE r.patient_id=$1 AND p.department_id=$2`,
        [patientId, departmentId],
      )
    ).rows[0];
  }
  private async challenge(db: Database, callId: string, smsId?: string) {
    return (
      await db.query<Challenge>(
        `SELECT c.*,s.status,s.recipient_number FROM voice_emergency_codes c JOIN voice_sms s ON s.id=c.sms_id
       WHERE c.call_id=$1 ${smsId ? "AND c.sms_id=$2" : ""} ORDER BY c.created_at DESC,c.sms_id DESC LIMIT 1`,
        smsId ? [callId, smsId] : [callId],
      )
    ).rows[0];
  }
  private async clearVerification(db: Database, callId: string, clearPatient = false) {
    await db.query(
      `UPDATE voice_emergency_sessions SET verified_until=NULL,contact_fingerprint=NULL,
       patient_id=CASE WHEN $3 THEN NULL ELSE patient_id END,updated_at=$2 WHERE call_id=$1`,
      [callId, this.now(), clearPatient],
    );
    await db.query(
      "UPDATE voice_emergency_codes SET invalidated_at=$2 WHERE call_id=$1 AND invalidated_at IS NULL",
      [callId, this.now()],
    );
  }
  private codeResult(challenge: Challenge) {
    if (challenge.status === "failed")
      return {
        status: "code_send_failed",
        message:
          "The verification text could not be sent. Do not claim it was delivered. Offer a requested resend or help from hospital reception.",
      };
    if (challenge.invalidated_at || challenge.expires_at <= this.now())
      return {
        status: "code_expired",
        message: "That code has expired. Ask whether the caller wants a new verification text.",
      };
    return {
      status: "authorization_required",
      scope: "emergency_contact",
      method: "speech_or_keypad",
      digits: 8,
      smsStatus: challenge.status,
      maskedRecipient: challenge.recipient_number ? mask(challenge.recipient_number) : null,
      message:
        challenge.status === "unknown"
          ? "The text's sending status is uncertain. If a code arrives, read its eight digits aloud one at a time or enter them on the keypad. Do not send again automatically."
          : `The verification text is ${challenge.status === "delivered" ? "delivered" : "queued"} to the registered phone ending ${challenge.recipient_number?.slice(-4)}. Ask the caller to read the eight digits aloud one at a time or use the keypad. Do not ask for a portal or staff code.`,
    };
  }
  async identify(callId: string, raw: unknown) {
    const input = emergencyPatientInputSchema.parse(raw);
    return transaction(this.pool, async (db) => {
      const call = await this.active(db, callId);
      const prior = await this.session(db, callId);
      if (prior && prior.lookup_attempts >= 10) {
        await this.clearVerification(db, callId, true);
        return cannotShare();
      }
      const rows = (
        await db.query<{ patient_id: string }>(
          `SELECT r.patient_id FROM emergency_patient_records r JOIN patients p ON p.id=r.patient_id
         WHERE p.department_id=$1 AND lower(regexp_replace(btrim(p.display_name),'[[:space:]]+',' ','g'))=$2
         AND r.date_of_birth=$3::date LIMIT 2`,
          [call.department_id, normalize(input.patientName), input.dateOfBirth],
        )
      ).rows;
      let patientId = rows.length === 1 ? rows[0]!.patient_id : null;
      let approximate = false;
      if (!rows.length) {
        // Speech recognition often mishears a vowel in a surname. With the birthday exact,
        // accept a name that sounds the same, but only when it fits exactly one record.
        const sameDay = (
          await db.query<{ patient_id: string; display_name: string }>(
            `SELECT r.patient_id, p.display_name FROM emergency_patient_records r
             JOIN patients p ON p.id=r.patient_id
             WHERE p.department_id=$1 AND r.date_of_birth=$2::date LIMIT 20`,
            [call.department_id, input.dateOfBirth],
          )
        ).rows.filter((row) => nameSkeleton(row.display_name) === nameSkeleton(input.patientName));
        if (sameDay.length === 1) {
          patientId = sameDay[0]!.patient_id;
          approximate = true;
        }
      }
      const changed = !patientId || patientId !== prior?.patient_id;
      await db.query(
        `INSERT INTO voice_emergency_sessions(call_id,patient_id,lookup_attempts,updated_at) VALUES ($1,$2,1,$3)
        ON CONFLICT(call_id) DO UPDATE SET patient_id=$2,lookup_attempts=voice_emergency_sessions.lookup_attempts+1,
        verified_until=CASE WHEN $4 THEN NULL ELSE voice_emergency_sessions.verified_until END,
        contact_fingerprint=CASE WHEN $4 THEN NULL ELSE voice_emergency_sessions.contact_fingerprint END,updated_at=$3`,
        [callId, patientId, this.now(), changed],
      );
      if (changed)
        await db.query(
          "UPDATE voice_emergency_codes SET invalidated_at=$2 WHERE call_id=$1 AND invalidated_at IS NULL",
          [callId, this.now()],
        );
      await event(db, callId, "emergency_patient_match", this.now(), {
        status: patientId ? "matched" : "not_matched",
        ...(approximate ? { match: "sounds_alike" } : {}),
      });
      // The caller hears the same next step whether or not a record matched: telling them
      // "no match" (or "match") would confirm who is or is not in the department.
      return {
        status: "details_recorded",
        message:
          "Thank the caller, then ask for their own full name and their relationship to the person they are calling about. Do not say whether anything matched, and do not mention a location or the registered contact.",
      };
    });
  }
  /**
   * A contact check failed: one neutral retry per call, then the standard refusal. Stage mode
   * (concise) refuses at once, so an unlisted caller hears the refusal in one exchange.
   */
  private async refuseContact(db: Database, callId: string) {
    const prior = (
      await db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM voice_events WHERE call_id=$1 AND kind='emergency_contact_refused'",
        [callId],
      )
    ).rows[0]!.n;
    await event(db, callId, "emergency_contact_refused", this.now(), { attempt: prior + 1 });
    return prior === 0 && !this.options.concise ? contactRetry() : cannotShare();
  }
  async sendCode(callId: string, toolCallId: string, raw: unknown) {
    const input = emergencyContactInputSchema.parse(raw);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(toolCallId)) throw new BackendError("invalid_input", 400);
    const prepared = await transaction(this.pool, async (db) => {
      const call = await this.active(db, callId),
        session = await this.session(db, callId);
      if (!session) return { result: needPatient() };
      if (!session.patient_id) return { result: await this.refuseContact(db, callId) };
      if (session.verification_failures >= 5) return { result: locked() };
      const patient = await this.patient(db, session.patient_id, call.department_id!);
      if (!patient) return { result: await this.refuseContact(db, callId) };
      if (
        !sameName(input.contactName, patient.contact_name) ||
        normalize(input.relationship) !== normalize(patient.contact_relationship)
      ) {
        await this.clearVerification(db, callId);
        return { result: await this.refuseContact(db, callId) };
      }
      if (!patient.contact_number || !this.options.provider || call.mode !== "twilio")
        return {
          result: {
            status: "code_unavailable",
            message:
              "Verification texts are not configured for this call. Do not claim a code was sent.",
          },
        };
      const contactFingerprint = fingerprint(patient);
      if (
        session.verified_until &&
        session.verified_until > this.now() &&
        session.contact_fingerprint === contactFingerprint
      )
        return {
          result: {
            status: "verified",
            role: "emergency_contact",
            message:
              "This contact is already verified for this patient. Call get_emergency_patient_location.",
          },
        };
      const replay = (
        await db.query<{ id: string }>(
          "SELECT id FROM voice_sms WHERE call_id=$1 AND tool_call_id=$2",
          [callId, toolCallId],
        )
      ).rows[0];
      if (replay) {
        const challenge = await this.challenge(db, callId, replay.id);
        if (
          !challenge ||
          challenge.patient_id !== patient.patient_id ||
          challenge.contact_fingerprint !== contactFingerprint
        )
          throw new BackendError("sms_tool_conflict", 409);
        return { result: this.codeResult(challenge) };
      }
      const existing = await this.challenge(db, callId);
      if (
        existing &&
        !input.resend &&
        !existing.invalidated_at &&
        existing.contact_fingerprint === contactFingerprint
      )
        return { result: this.codeResult(existing) };
      // Serialize sends to the registered destination across calls without exposing it.
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [patient.contact_number]);
      const recent = (
        await db.query<{ created_at: Date }>(
          "SELECT created_at FROM voice_sms WHERE template='emergency_verification' AND recipient_number=$1 AND created_at>$2 ORDER BY created_at DESC",
          [patient.contact_number, new Date(this.now().getTime() - 900_000)],
        )
      ).rows;
      if (recent[0] && this.now().getTime() - recent[0].created_at.getTime() < 60_000)
        return {
          result: {
            status: "code_resend_wait",
            message:
              "Please allow a minute before requesting another code. Use the most recent text if it arrives.",
          },
        };
      const count = (
        await db.query(
          "SELECT count(*)::int AS total FROM voice_emergency_codes WHERE call_id=$1",
          [callId],
        )
      ).rows[0].total;
      if (count >= 3 || recent.length >= 5)
        return {
          result: {
            status: "code_send_limit",
            message:
              "The verification text limit has been reached. Please contact hospital reception for help.",
          },
        };
      const smsId = randomUUID(),
        code = randomInt(100_000_000).toString().padStart(8, "0");
      const expires = new Date(this.now().getTime() + 300_000);
      await db.query(
        "UPDATE voice_emergency_codes SET invalidated_at=$2 WHERE call_id=$1 AND invalidated_at IS NULL",
        [callId, this.now()],
      );
      await db.query(
        "UPDATE voice_emergency_sessions SET verified_until=NULL,contact_fingerprint=NULL,updated_at=$2 WHERE call_id=$1",
        [callId, this.now()],
      );
      await db.query(
        `INSERT INTO voice_sms(id,call_id,tool_call_id,template,mode,recipient_number,body,content_fingerprint,status,expires_at,created_at,updated_at,confirmed_at)
        VALUES ($1,$2,$3,'emergency_verification','twilio',$4,'VeriCare demo: one-time verification code [redacted].',$5,'dispatching',$6,$7,$7,$7)`,
        [
          smsId,
          callId,
          toolCallId,
          patient.contact_number,
          contactFingerprint,
          expires,
          this.now(),
        ],
      );
      await db.query(
        `INSERT INTO voice_emergency_codes(sms_id,call_id,patient_id,code_hash,contact_fingerprint,expires_at,created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          smsId,
          callId,
          patient.patient_id,
          hash(`${smsId}:${code}`),
          contactFingerprint,
          expires,
          this.now(),
        ],
      );
      await event(
        db,
        callId,
        "emergency_code_requested",
        this.now(),
        { actionId: smsId },
        `emergency_code:${smsId}`,
      );
      return {
        send: {
          smsId,
          callId,
          to: patient.contact_number,
          body: `VeriCare demo: your verification code is ${code}. It expires in 5 minutes. Read the digits aloud or enter them on the keypad during your current call. Reply STOP to opt out.`,
        },
      };
    });
    if (prepared.result) return prepared.result;
    await dispatchEmergencySms(this.pool, this.options.provider!, prepared.send!, this.now);
    return this.codeResult((await this.challenge(this.pool, callId, prepared.send!.smsId))!);
  }
  async verifySpokenCode(callId: string, raw: unknown) {
    const input = emergencyCodeInputSchema.parse(raw);
    const parts = input.code
      .toLowerCase()
      .split(/[\s,.-]+/)
      .filter(Boolean);
    const digits = parts.map((part) => (/^\d+$/.test(part) ? part : digitWords[part]));
    const code = digits.join("");
    if (digits.some((digit) => digit === undefined) || !/^\d{8}$/.test(code))
      return {
        status: "spoken_code_unclear",
        message:
          "I need all eight digits. Ask the caller to repeat the latest SMS code slowly, one digit at a time, or use the keypad. Never guess missing digits or try alternatives.",
      };
    // Spoken SMS codes use only the emergency scope, never the portal-code fallback.
    return (await this.verifyCode(callId, code)) ?? needPatient();
  }
  async verifyCode(callId: string, code: string) {
    const demoOverride = this.options.demoEnabled === true && code === "12345678";
    return transaction(this.pool, async (db) => {
      // Read verification state only after obtaining the shared call lock.
      await callRow(db, callId, true);
      const session = await this.session(db, callId);
      if (!session) return null;
      const call = await this.active(db, callId);
      if (!session.patient_id) return needContact();
      if (session.verification_failures >= 5 && !demoOverride) return locked();
      const challenge = await this.challenge(db, callId);
      if (!challenge || challenge.invalidated_at || (challenge.consumed_at && !demoOverride))
        return {
          status: "verification_failed",
          message:
            "There is no unused code for this patient on this call. Ask for a new verification text if needed.",
        };
      if (challenge.expires_at <= this.now() && !demoOverride)
        return {
          status: "code_expired",
          message: "That code expired. Ask whether the caller wants a new verification text.",
        };
      const patient = await this.patient(db, session.patient_id, call.department_id!);
      const valid =
        /^\d{8}$/.test(code) &&
        patient &&
        challenge.patient_id === patient.patient_id &&
        challenge.contact_fingerprint === fingerprint(patient) &&
        (demoOverride ||
          (challenge.status !== "failed" &&
            timingSafeEqual(
              Buffer.from(challenge.code_hash, "hex"),
              Buffer.from(hash(`${challenge.sms_id}:${code}`), "hex"),
            )));
      if (!valid) {
        await db.query(
          "UPDATE voice_emergency_sessions SET verification_failures=verification_failures+1,updated_at=$2 WHERE call_id=$1",
          [callId, this.now()],
        );
        await event(db, callId, "emergency_code_rejected", this.now(), {
          attempts: session.verification_failures + 1,
        });
        return session.verification_failures >= 4
          ? locked()
          : {
              status: "verification_failed",
              message:
                "That code didn't match. Ask the caller to repeat all eight digits from the latest text, one at a time, or use the keypad. Never guess or try alternative codes. Press star to clear partial keypad digits.",
            };
      }
      await db.query("UPDATE voice_emergency_codes SET consumed_at=$2 WHERE sms_id=$1", [
        challenge.sms_id,
        this.now(),
      ]);
      await db.query(
        "UPDATE voice_emergency_sessions SET verified_until=$2,contact_fingerprint=$3,updated_at=$4,verification_failures=0 WHERE call_id=$1",
        [
          callId,
          new Date(this.now().getTime() + 900_000),
          challenge.contact_fingerprint,
          this.now(),
        ],
      );
      await event(db, callId, "emergency_contact_verified", this.now(), {
        actionId: challenge.sms_id,
        ...(demoOverride ? { mode: "demo_override" } : {}),
      });
      return {
        status: "verified",
        role: "emergency_contact",
        message:
          "Emergency contact verified for this patient only. Call get_emergency_patient_location now; do not ask for a staff or portal code.",
      };
    });
  }
  /** The patient this call is verified for, or the step the caller still has to complete. */
  private async authorized(db: Database, callId: string) {
    const call = await this.active(db, callId),
      session = await this.session(db, callId);
    if (!session) return { gate: needPatient() };
    // Details were given but matched no one: ask for the caller's identity exactly as after a
    // match, so the next step does not reveal the result. send_emergency_contact_code refuses.
    if (!session.patient_id) return { gate: needContact() };
    const patient = await this.patient(db, session.patient_id, call.department_id!);
    if (
      !patient ||
      !session.verified_until ||
      session.verified_until <= this.now() ||
      session.contact_fingerprint !== fingerprint(patient)
    ) {
      const challenge = await this.challenge(db, callId);
      if (
        patient &&
        challenge &&
        !challenge.invalidated_at &&
        !challenge.consumed_at &&
        challenge.patient_id === patient.patient_id &&
        challenge.contact_fingerprint === fingerprint(patient) &&
        session.verification_failures < 5
      )
        return { gate: this.codeResult(challenge) };
      return { gate: needContact() };
    }
    return { patient };
  }
  /**
   * For tools that unlock only after the one-time code: who the verified contact is and
   * which patient they were verified for. Anything else returns the step still required.
   */
  async verifiedContact(callId: string) {
    return transaction(this.pool, async (db) => {
      const result = await this.authorized(db, callId);
      if (!result.patient) return { gate: result.gate };
      return {
        patientId: result.patient.patient_id,
        patientName: result.patient.display_name,
        relationship: result.patient.contact_relationship,
        contactNumber: result.patient.contact_number,
      };
    });
  }
  async location(callId: string) {
    return transaction(this.pool, async (db) => {
      const result = await this.authorized(db, callId);
      if (!result.patient) return result.gate;
      const { patient } = result;
      if (!patient.location_shareable) return { ...cannotShare(), status: "location_unavailable" };
      await event(db, callId, "emergency_location_shared", this.now(), { status: "authorized" });
      return {
        status: "location_available",
        synthetic: true,
        patientName: patient.display_name,
        location: {
          facility: patient.facility,
          department: patient.department,
          area: patient.area,
          visitorInstructions: patient.visitor_instructions,
        },
        message:
          "Share the recorded demo location clearly and briefly. Do not infer the patient's condition, diagnosis or treatment.",
      };
    });
  }
}
