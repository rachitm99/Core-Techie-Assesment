import dayjs from "dayjs";
import { clinicProfile } from "@/lib/clinicProfile";
import { get, run, Patient } from "@/lib/db";
import { llmAgent, mergeState, AgentState } from "@/lib/agent";
import { parsePreferredDateTime, isWithinClinicHours, nextAvailableSlots } from "@/lib/scheduler";

function parseTimeRange(text: string): { start: number; end: number } | null {
  const rangeMatch = text.match(/between\s+(\d{1,2})\s*(am|pm)?\s*(?:to|-)\s*(\d{1,2})\s*(am|pm)?/i);
  if (rangeMatch) {
    let startHour = parseInt(rangeMatch[1]);
    let endHour = parseInt(rangeMatch[3] || rangeMatch[1]);
    const startAmpm = rangeMatch[2]?.toLowerCase();
    const endAmpm = rangeMatch[4]?.toLowerCase() || startAmpm;
    
    if (startAmpm === "pm" && startHour < 12) startHour += 12;
    if (startAmpm === "am" && startHour === 12) startHour = 0;
    if (endAmpm === "pm" && endHour < 12) endHour += 12;
    if (endAmpm === "am" && endHour === 12) endHour = 0;
    
    return { start: startHour, end: endHour };
  }
  return null;
}

export async function ensureCallLog(callSid: string, fromNumber: string | null) {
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

async function upsertPatient(fullName: string, phone: string): Promise<Patient> {
  const existing = await get<Patient>(
    "SELECT * FROM patients WHERE full_name = ? AND phone = ? ORDER BY id DESC LIMIT 1",
    [fullName, phone]
  );
  if (existing) return existing;

  await run("INSERT INTO patients (full_name, phone, created_at) VALUES (?, ?, ?)", [
    fullName,
    phone,
    dayjs().toISOString()
  ]);
  return (await get<Patient>("SELECT * FROM patients WHERE full_name = ? AND phone = ? ORDER BY id DESC LIMIT 1", [
    fullName,
    phone
  ]))!;
}

export async function bookAppointment(state: AgentState, callSid: string) {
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
  let guidance = "";
  const timeRange = parseTimeRange(preferredDateTimeRaw || "");
  
  if (parsed && isWithinClinicHours(parsed)) {
    finalSlot = parsed.format("YYYY-MM-DD h:mm A");
  } else if (timeRange) {
    const suggestions = nextAvailableSlots({ emergency: urgency === "high", preferredRange: timeRange });
    if (suggestions.length > 0) {
      finalSlot = suggestions[0];
      guidance = `I found a slot within your availability. I've booked you for ${finalSlot}. `;
    } else {
      const altSuggestions = nextAvailableSlots({ emergency: urgency === "high" });
      finalSlot = altSuggestions[0] || "";
      guidance = `We don't have slots available between ${timeRange.start}:00 and ${timeRange.end}:00. Here are our earliest options: ${altSuggestions.join(", ")}. `;
    }
  } else {
    const suggestions = nextAvailableSlots({ emergency: urgency === "high" });
    finalSlot = suggestions[0] || "";
    guidance = suggestions.length
      ? `Closest available slots are ${suggestions.join(", ")}. I have held ${finalSlot}. `
      : "I could not find an immediate slot, so our receptionist will call you shortly. ";
  }

  const now = dayjs().toISOString();
  const patientId = patient?.id || null;
  await run(
    `INSERT INTO appointments (
      patient_id, type, status, reason_for_visit, service_requested,
      preferred_datetime, scheduled_datetime, urgency_level, notes,
      source_call_sid, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      patientId,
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
      ? `${guidance}Your appointment request is booked under ${patientName}.`
      : `Your appointment is booked for ${finalSlot} under ${patientName}.`
  };
}

export async function rescheduleAppointment(state: AgentState, callSid: string) {
  const patientName = state.patient?.patientFullName;
  const phone = state.patient?.phoneNumber;
  const preferredDateTimeRaw = state.patient?.preferredDateTime;

  if (!patientName || !phone || !preferredDateTimeRaw) {
    return {
      ok: false,
      message: "To reschedule, please share your full name, phone number, and preferred new date and time."
    };
  }

  const patient: any = await get(
    "SELECT * FROM patients WHERE full_name = ? AND phone = ? ORDER BY id DESC LIMIT 1",
    [patientName, phone]
  );

  if (!patient) {
    return {
      ok: false,
      message: "I could not find an existing appointment with those details."
    };
  }

  const appt: any = await get(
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

function faqResponse(transcript: string): string {
  const text = (transcript || "").toLowerCase();

  if (text.includes("hour") || text.includes("open")) {
    return "We're open Monday through Saturday from 9 AM to 7 PM, and closed on Sunday.";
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

export async function processConversationTurn({ callSid, fromNumber, transcript }: {
  callSid: string;
  fromNumber: string | null;
  transcript: string;
}) {
  const call: any = await ensureCallLog(callSid, fromNumber);
  const state = call?.state_json ? JSON.parse(call.state_json) : {};

  const urgentKeywords = /(asap|right now|immediately|emergency|urgent|something hurting|too much pain|severe pain|bleeding|swelling|broken tooth|chipped tooth|knocked out|tooth pain|dental pain)/i.test(transcript);
  
  const agentResult = await llmAgent({ transcript, state: state || {} });
  const nextState = mergeState(state || {}, agentResult, fromNumber ?? "", transcript);

  if (urgentKeywords && !nextState.patient?.urgencyLevel) {
    nextState.patient = { ...nextState.patient, urgencyLevel: "high" };
  }
  
  let finalReply = agentResult.reply;
  const isUrgent = agentResult.isUrgentDental || urgentKeywords;

  if (agentResult.action === "faq") {
    finalReply = faqResponse(transcript);
  }
  else if (agentResult.action === "offer_options") {
    finalReply = agentResult.reply;
    const optionMatch = transcript.match(/^(\d+)$/);
    if (optionMatch && nextState.lastAction === "offer_options") {
      const option = parseInt(optionMatch[1]);
      if (option === 1) nextState.patient.serviceRequested = "General checkups";
      else if (option === 2) nextState.patient.serviceRequested = "Tooth pain consultation";
      else if (option === 3) nextState.patient.serviceRequested = "Cavity treatment";
      else if (option === 4) nextState.patient.serviceRequested = "Crowns";
      
      if (nextState.patient.serviceRequested) {
        nextState.lastAction = "service_selected";
        finalReply = `Great! ${nextState.patient.serviceRequested} it is. What's your full name so we can book your appointment?`;
      }
    }
  }
  else if (agentResult.action === "book" || agentResult.action === "book_urgent" || (agentResult.action === "collect_details" && isUrgent)) {
    const name = nextState.patient?.patientFullName;
    const phone = nextState.patient?.phoneNumber;
    const service = nextState.patient?.serviceRequested;
    const dateTime = nextState.patient?.preferredDateTime;
    
    const isFullyReady = isUrgent 
      ? (name && phone) 
      : (name && phone && service);
    
    if (!isFullyReady) {
      if (!name) {
        finalReply = "I'd be happy to help book your appointment. What is your full name?";
      } else if (!phone) {
        finalReply = `Thanks ${name}. What's your phone number so we can reach you?`;
      } else if (!service && !isUrgent) {
        finalReply = `${name}, what brings you in today - checkup, cleaning, tooth pain, or something else?`;
      }
    } else {
      if (!dateTime) {
        nextState.patient.preferredDateTime = "ASAP";
      }
      const result = await bookAppointment(nextState, callSid);
      finalReply = result.message;
      if ((isUrgent || urgentKeywords) && result.ok) {
        finalReply = "I've booked you for an emergency appointment. " + finalReply + " Our team will call you shortly to confirm.";
      }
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