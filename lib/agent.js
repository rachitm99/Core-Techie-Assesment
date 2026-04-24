import Groq from "groq-sdk";
import { clinicProfile } from "@/lib/clinicProfile";

const groqApiKey = process.env.GROQ_API_KEY;
const groqModel = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
const groq = groqApiKey ? new Groq({ apiKey: groqApiKey }) : null;

function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

function looksLikePhone(value) {
  return Boolean(value && /^\+?[\d\s().-]{10,}$/.test(String(value).trim()));
}

function extractPhoneNumber(text) {
  const match = String(text || "").match(/(?:\+?\d[\d\s().-]{8,}\d)/);
  return normalizePhone(match?.[0]);
}

function sanitizeFields(fields = {}) {
  const next = { ...fields };
  const candidatePhone = normalizePhone(next.phoneNumber) || extractPhoneNumber(next.phoneNumber);
  if (candidatePhone) {
    next.phoneNumber = candidatePhone;
  }

  if (looksLikePhone(next.preferredDateTime)) {
    if (!next.phoneNumber) {
      next.phoneNumber = normalizePhone(next.preferredDateTime);
    }
    next.preferredDateTime = null;
  }

  return next;
}

function extractPatientFullName(text) {
  const patterns = [
    /(?:my name is|i am|this is)\s+([a-z]+(?:\s+[a-z]+){0,2})/i,
    /name\s*[:\-]\s*([a-z]+(?:\s+[a-z]+){0,2})/i
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1]
        .trim()
        .split(/\s+/)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join(" ");
    }
  }
  return null;
}

function extractPreferredDateTime(text) {
  const candidates = [
    text.match(/(tomorrow(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)/i)?.[1],
    text.match(/(next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+\d{1,2}(?::\d{2})?\s*(?:am|pm))?)/i)?.[1],
    text.match(/((?:on\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+at\s+|\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm))/i)?.[1],
    text.match(/((?:on\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))/i)?.[1],
    text.match(/(today(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)/i)?.[1],
    text.match(/(at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm))/i)?.[1],
    text.match(/(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?:\s+\d{1,2}(?::\d{2})?\s*(?:am|pm))?)/i)?.[1],
    text.match(/((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm))?)/i)?.[1]
  ];

  return candidates.find(Boolean) || null;
}

function extractService(text) {
  const t = text.toLowerCase();
  if (/(checkup|routine|general|new patient|first time)/i.test(text)) return "General checkups";
  if (/(clean|cleaning)/i.test(text)) return "Teeth cleaning";
  if (/(root canal)/i.test(text)) return "Root canal consultation";
  if (/(cavity|cavities|fill|filling)/i.test(text)) return "Cavity treatment";
  if (/(crown|crowns|cap)/i.test(text)) return "Crowns";
  if (/(dental emergency|emergency|urgent|right now|asap|soon|too much pain|severe pain|swelling|swollen|broken tooth|chipped tooth|knocked out|bleeding)/i.test(t)) return "Dental emergencies";
  if (/(pain|tooth pain|toothache|hurt|hurting|ache)/i.test(t)) return "Tooth pain consultation";
  if (/(reschedule|move|change|reschedule my appointment)/i.test(text)) return "Appointment rescheduling";
  return null;
}

function fallbackAgent(transcript, state = {}) {
  const text = (transcript || "").toLowerCase();
  const urgent = /(severe pain|too much pain|bleeding|swelling|swollen|broken tooth|chipped tooth|knocked out|dental emergency|emergency|urgent|asap|right now)/i.test(text);
  const isReschedule = /(reschedule|move my appointment|change appointment)/i.test(text);
  const isBooking = /(book|schedule|appointment|checkup|cleaning|tooth pain|root canal|cavity|crown|need to see|want to|looking for)/i.test(text);
  const hasDateTimeOnly = Boolean(extractPreferredDateTime(transcript || ""));
  const continuingBooking = state?.lastAction === "book" && hasDateTimeOnly;
  const continuingReschedule = state?.lastAction === "reschedule" && hasDateTimeOnly;
  const isFirstTurn = (state?.turns || 0) < 1;

  let action = "collect_details";
  if (isReschedule) action = "reschedule";
  else if (isBooking || continuingBooking) action = "book";
  else if (continuingReschedule) action = "reschedule";
  else if (/(hours|open|location|area|service)/i.test(text)) action = "faq";

  const extractedName = extractPatientFullName(transcript || "");
  const extractedDateTime = extractPreferredDateTime(transcript || "");
  const extractedService = extractService(transcript || "");
  const extractedPhone = extractPhoneNumber(transcript || "");
  const isPhoneCorrection = /(wrong|incorrect|change|different|updated|new number|number is|it's|it is)/i.test(text) && Boolean(extractedPhone);
  const isVagueBookingRequest = action === "book" && !extractedService;

  let reply = "I can help. You can say: book appointment, reschedule, clinic hours, or services.";
  if (isPhoneCorrection) {
    reply = `Thanks for correcting that. I have updated your callback number to ${extractedPhone}. Please share your preferred date and time.`;
  } else if (action === "book") {
    if (urgent && !extractedService) {
      reply = "I understand you're experiencing an urgent dental issue. We do offer emergency appointments. Let me get your details to book you in as soon as possible. What is your full name?";
    } else if (isVagueBookingRequest) {
      reply = "Absolutely, I can help book that. We offer these services: general checkup, teeth cleaning, tooth pain consultation, cavity treatment, root canal consultation, crowns, and emergency appointments. Which service do you need?";
    } else if (!extractedName) {
      reply = "Sure, I can book that for you. Please share your full name.";
    } else if (!extractedDateTime) {
      if (urgent) {
        reply = `Thanks ${extractedName}. Since this is urgent, we can prioritize your visit. What date and time works best, or would you like the earliest available slot?`;
      } else {
        reply = `Thanks ${extractedName}. What date and time do you prefer for your appointment?`;
      }
    } else {
      reply = `Thanks ${extractedName}. I'll book your ${extractedService || "appointment"} for ${extractedDateTime}.`;
    }
  } else if (action === "reschedule") {
    reply = "I can help reschedule. Please share your full name and the new preferred date and time.";
  } else if (isFirstTurn) {
    reply = "Welcome to Bright Smile Dental Clinic. I can help you book an appointment, reschedule, check hours, or learn about our services.";
  }

  return {
    reply,
    action,
    fields: sanitizeFields({
      patientFullName: extractedName,
      phoneNumber: extractedPhone,
      preferredDateTime: extractedDateTime,
      serviceRequested: extractedService,
      reasonForVisit: transcript || null,
      urgencyLevel: urgent ? "high" : "normal"
    }),
    isUrgentDental: urgent,
    confidence: 0.55
  };
}

function buildSystemPrompt() {
  return [
    "You are a friendly voice front-desk agent for Bright Smile Dental Clinic.",
    "Output strict JSON only with schema:",
    '{"reply":"string","action":"book|reschedule|faq|collect_details|close","fields":{"patientFullName":string|null,"phoneNumber":string|null,"reasonForVisit":string|null,"preferredDateTime":string|null,"serviceRequested":string|null,"urgencyLevel":"low|normal|high"|null,"notes":string|null},"isUrgentDental":boolean,"confidence":number}',
    "Be concise and natural for voice calls.",
    "No diagnosis; stay in front-desk scope.",
    "If caller has pain, swelling, broken tooth, bleeding, or emergency - offer emergency appointment and prioritize booking.",
    "If the caller asks for an appointment but is vague, guide them with clear service options before asking for details.",
    `Clinic hours: ${JSON.stringify(clinicProfile.hours)}`,
    `Service areas: ${clinicProfile.serviceAreas.join(", ")}`,
    `Services: ${clinicProfile.services.join(", ")}`,
    "Emergency appointments are available same-day."
  ].join("\n");
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function llmAgent({ transcript, state }) {
  if (!groq) return fallbackAgent(transcript, state);

  try {
    const completion = await groq.chat.completions.create({
      model: groqModel,
      temperature: 0.2,
      messages: [
        { role: "system", content: buildSystemPrompt() },
        { role: "user", content: JSON.stringify({ transcript, currentState: state }) }
      ]
    });

    const content = completion.choices?.[0]?.message?.content || "";
    const parsed = safeJsonParse(content);
    if (!parsed?.reply || !parsed?.action) return fallbackAgent(transcript, state);

    return {
      reply: parsed.reply,
      action: parsed.action,
      fields: sanitizeFields(parsed.fields || {}),
      isUrgentDental: Boolean(parsed.isUrgentDental),
      confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.6
    };
  } catch {
    return fallbackAgent(transcript, state);
  }
}

export function mergeState(state, agentResult, callerNumber) {
  const next = { ...(state || {}) };
  next.patient = {
    ...(next.patient || {}),
    ...(agentResult.fields || {})
  };

  if (!next.patient.phoneNumber && callerNumber) {
    next.patient.phoneNumber = callerNumber;
  }

  next.lastAction = agentResult.action;
  next.lastConfidence = agentResult.confidence;
  next.turns = (next.turns || 0) + 1;

  return next;
}
