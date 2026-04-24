import dayjs from "dayjs";
import { clinicProfile } from "@/lib/clinicProfile";
import { get, run } from "@/lib/db";
import { llmAgent, mergeState } from "@/lib/agent";
import { parsePreferredDateTime, isWithinClinicHours, nextAvailableSlots } from "@/lib/scheduler";

export async function ensureCallLog(callSid, fromNumber) {
  const existing = await get("SELECT * FROM call_logs WHERE call_sid = ?", [callSid]);
  if (existing) return existing;

  const now = dayjs().toISOString();
  await run(
    `INSERT INTO call_logs (call_sid, from_number, state_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [callSid, fromNumber || null, JSON.stringify({}), now, now]
  );
  return get("SELECT * FROM call_logs WHERE call_sid = ?", [callSid]);
}

async function upsertPatient(fullName, phone) {
  const existing = await get(
    "SELECT * FROM patients WHERE full_name = ? AND phone = ? ORDER BY id DESC LIMIT 1",
    [fullName, phone]
  );
  if (existing) return existing;

  await run("INSERT INTO patients (full_name, phone, created_at) VALUES (?, ?, ?)", [
    fullName,
    phone,
    dayjs().toISOString()
  ]);
  return get("SELECT * FROM patients WHERE full_name = ? AND phone = ? ORDER BY id DESC LIMIT 1", [
    fullName,
    phone
  ]);
}

async function bookAppointment(state, callSid) {
  const patientName = state.patient?.patientFullName;
  const phone = state.patient?.phoneNumber;
  const preferredDateTimeRaw = state.patient?.preferredDateTime;
  const urgency = state.patient?.urgencyLevel || "normal";

  if (!patientName || !phone) {
    return { ok: false, message: "Before booking, may I have your full name and callback number?" };
  }

  const patient = await upsertPatient(patientName, phone);
  let parsed = null;
  if (preferredDateTimeRaw) {
    try {
      parsed = parsePreferredDateTime(preferredDateTimeRaw);
    } catch {
      parsed = null;
    }
  }

  if (!preferredDateTimeRaw) {
    return {
      ok: false,
      message: "Thanks. What date and time works best for your appointment?"
    };
  }

  let finalSlot;
  let guidance;
  if (parsed && isWithinClinicHours(parsed)) {
    finalSlot = parsed.format("YYYY-MM-DD h:mm A");
  } else {
    const suggestions = nextAvailableSlots({ emergency: urgency === "high" || urgency === "critical" });
    finalSlot = suggestions[0] || null;
    guidance = suggestions.length
      ? `Closest available slots are ${suggestions.join(", ")}. I have held ${finalSlot}.`
      : "I could not find an immediate slot, so our receptionist will call you shortly.";
  }

  const now = dayjs().toISOString();
  await run(
    `INSERT INTO appointments (
      patient_id, type, status, reason_for_visit, service_requested,
      preferred_datetime, scheduled_datetime, urgency_level, notes,
      source_call_sid, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      patient.id,
      "new_booking",
      "scheduled",
      state.patient?.reasonForVisit || null,
      state.patient?.serviceRequested || null,
      preferredDateTimeRaw || null,
      finalSlot,
      urgency,
      state.patient?.notes || null,
      callSid,
      now,
      now
    ]
  );

  return {
    ok: true,
    message: guidance
      ? `${guidance} Your appointment request is booked under ${patientName}.`
      : `Your appointment is booked for ${finalSlot} under ${patientName}.`
  };
}

async function rescheduleAppointment(state, callSid) {
  const patientName = state.patient?.patientFullName;
  const phone = state.patient?.phoneNumber;
  const preferredDateTimeRaw = state.patient?.preferredDateTime;

  if (!patientName || !phone || !preferredDateTimeRaw) {
    return {
      ok: false,
      message: "To reschedule, please share your full name, phone number, and preferred new date and time."
    };
  }

  const patient = await get(
    "SELECT * FROM patients WHERE full_name = ? AND phone = ? ORDER BY id DESC LIMIT 1",
    [patientName, phone]
  );

  if (!patient) {
    return {
      ok: false,
      message: "I could not find an existing appointment with those details. I can connect you to our receptionist."
    };
  }

  const appt = await get(
    "SELECT * FROM appointments WHERE patient_id = ? AND status = 'scheduled' ORDER BY id DESC LIMIT 1",
    [patient.id]
  );

  if (!appt) {
    return { ok: false, message: "I did not find a scheduled appointment to reschedule." };
  }

  let parsed = null;
  try {
    parsed = parsePreferredDateTime(preferredDateTimeRaw);
  } catch {
    parsed = null;
  }
  const target = parsed && isWithinClinicHours(parsed)
    ? parsed.format("YYYY-MM-DD h:mm A")
    : nextAvailableSlots({ count: 1 })[0];

  await run(
    `UPDATE appointments
     SET type = ?, preferred_datetime = ?, scheduled_datetime = ?, updated_at = ?, source_call_sid = ?
     WHERE id = ?`,
    ["rescheduled", preferredDateTimeRaw, target, dayjs().toISOString(), callSid, appt.id]
  );

  return { ok: true, message: `Your appointment has been rescheduled to ${target}.` };
}

function faqResponse(transcript) {
  const text = (transcript || "").toLowerCase();

  if (text.includes("hour") || text.includes("open")) {
    return "We are open Monday to Saturday from 9 AM to 7 PM, and closed on Sunday.";
  }
  if (text.includes("emergency") || text.includes("urgent")) {
    return "Yes, we support emergency appointments and can prioritize the earliest slot.";
  }
  if (/(dallas|irving|plano|richardson|area)/i.test(text)) {
    return `We serve ${clinicProfile.serviceAreas.join(", ")}.`;
  }
  if (/(service|root canal|pain|clean|cavity|crowns)/i.test(text)) {
    return `We offer ${clinicProfile.services.join(", ")}.`;
  }
  return "I can help with clinic hours, services, area coverage, bookings, or rescheduling.";
}

export async function processConversationTurn({ callSid, fromNumber, transcript }) {
  const call = await ensureCallLog(callSid, fromNumber);
  const state = call?.state_json ? JSON.parse(call.state_json) : {};

  const agentResult = await llmAgent({ transcript, state });
  const nextState = mergeState(state, agentResult, fromNumber);

  let finalReply = agentResult.reply;
  let isUrgent = agentResult.isUrgentDental || false;

  if (agentResult.action === "faq") {
    finalReply = faqResponse(transcript);
  }
  if (agentResult.action === "book") {
    const result = await bookAppointment(nextState, callSid);
    finalReply = result.message;
    if (isUrgent && result.ok) {
      finalReply = "I've booked you for an emergency appointment. " + finalReply + " Our team will call you shortly to confirm.";
    }
  }
  if (agentResult.action === "reschedule") {
    finalReply = (await rescheduleAppointment(nextState, callSid)).message;
  }

  await run(
    `UPDATE call_logs
     SET state_json = ?, last_transcript = ?, last_reply = ?, updated_at = ?
     WHERE call_sid = ?`,
    [
      JSON.stringify(nextState),
      transcript,
      finalReply,
      dayjs().toISOString(),
      callSid
    ]
  );

  return {
    action: agentResult.action,
    reply: finalReply
  };
}
