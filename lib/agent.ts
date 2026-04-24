import Groq from "groq-sdk";
import { clinicProfile } from "@/lib/clinicProfile";

const groqApiKey = process.env.GROQ_API_KEY;
const groqModel = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
const groq = groqApiKey ? new Groq({ apiKey: groqApiKey }) : null;

export interface PatientFields {
  patientFullName: string | null;
  phoneNumber: string | null;
  preferredDateTime: string | null;
  serviceRequested: string | null;
  reasonForVisit: string | null;
  urgencyLevel: string | null;
  notes: string | null;
}

export interface AgentState {
  patient?: PatientFields;
  lastAction?: string;
  lastConfidence?: number;
  turns?: number;
  consecutiveUnclear?: number;
  missingFields?: string[];
}

export type AgentAction = "book" | "book_urgent" | "reschedule" | "faq" | "collect_details" | "close" | "clarify" | "offer_options";

export interface AgentResult {
  reply: string;
  action: AgentAction;
  fields: PatientFields;
  isUrgentDental: boolean;
  confidence: number;
}

function normalizePhone(raw: string | null): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

function looksLikePhone(value: string | null): boolean {
  return Boolean(value && /^\+?[\d\s().-]{10,}$/.test(String(value).trim()));
}

function extractPhoneNumber(text: string): string | null {
  const match = String(text || "").match(/(?:\+?\d[\d\s().-]{8,}\d)/);
  return normalizePhone(match?.[0] ?? null);
}

function sanitizeFields(fields: Partial<PatientFields>): PatientFields {
  const next: PatientFields = {
    patientFullName: fields.patientFullName ?? null,
    phoneNumber: fields.phoneNumber ?? null,
    preferredDateTime: fields.preferredDateTime ?? null,
    serviceRequested: fields.serviceRequested ?? null,
    reasonForVisit: fields.reasonForVisit ?? null,
    urgencyLevel: fields.urgencyLevel ?? null,
    notes: fields.notes ?? null
  };
  const candidatePhone = normalizePhone(next.phoneNumber ?? null) || extractPhoneNumber(next.phoneNumber ?? "");
  if (candidatePhone) {
    next.phoneNumber = candidatePhone;
  }

  if (looksLikePhone(next.preferredDateTime ?? null)) {
    if (!next.phoneNumber) {
      next.phoneNumber = normalizePhone(next.preferredDateTime ?? null) ?? null;
    }
    next.preferredDateTime = null;
  }

  return next;
}

function extractPatientFullName(text: string): string | null {
  const patterns = [
    /(?:my name is|i am|this is)\s+([a-zA-Z]+(?:\s+[a-zA-Z]+){0,2})/i,
    /name\s*[:\-]\s*([a-zA-Z]+(?:\s+[a-zA-Z]+){0,2})/i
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

function extractPreferredDateTime(text: string): string | null {
  const t = text.toLowerCase();
  if (/(asap|right now|urgent|immediately|emergency|as soon as possible)/i.test(text)) return "ASAP";
  
  // Check for time ranges FIRST - before specific times
  const rangeMatch = text.match(/between\s+(\d{1,2})\s*(am|pm)?\s*(?:to|-)\s*(\d{1,2})\s*(am|pm)?/i);
  if (rangeMatch) {
    return text.match(/between\s+(.+?)(?:\s+to|\s*-\s*|\s+until\s+)/i)?.[1] || rangeMatch[0];
  }
  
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

function extractService(text: string): string | null {
  const t = text.toLowerCase();
  if (/(checkup|routine|general|new patient|first time|new patient exam)/i.test(text)) return "General checkups";
  if (/(clean|cleaning)/i.test(text)) return "Teeth cleaning";
  if (/(root canal)/i.test(text)) return "Root canal consultation";
  if (/(cavity|cavities|fill|filling)/i.test(text)) return "Cavity treatment";
  if (/(crown|crowns|cap)/i.test(text)) return "Crowns";
  if (/(dental emergency|emergency|urgent|right now|asap|soon|too much pain|severe pain|swelling|swollen|broken tooth|chipped tooth|knocked out|bleeding)/i.test(t)) return "Dental emergencies";
  if (/(pain|tooth pain|toothache|hurt|hurting|ache)/i.test(t)) return "Tooth pain consultation";
  if (/(reschedule|move|change appointment)/i.test(text)) return "Appointment rescheduling";
  return null;
}

function fallbackAgent(transcript: string, state: AgentState = {}): AgentResult {
  const text = (transcript || "").toLowerCase();
  const turns = state?.turns || 0;
  const lastAction = state?.lastAction;
  const consecutiveUnclear = state?.consecutiveUnclear || 0;
  
  const urgentText = /(severe pain|too much pain|bleeding|swelling|swollen|broken tooth|chipped tooth|knocked out|dental emergency|emergency|urgent|asap|right now|as soon|need it now|now|immediately)/i.test(text);
  const urgent = urgentText || state.patient?.urgencyLevel === "high";
  const reschedule = /(reschedule|move my appointment|change appointment|cancel|late|no longer)/i.test(text);
  const greeting = /^(hi|hello|hey|good morning|good afternoon|good evening)/i.test(text);
  const thankyou = /(thank|thanks|appreciate)/i.test(text);
const goodbye = /(bye|goodbye|see you|later|结束)/i.test(text);
  
  const hasName = state.patient?.patientFullName;
  const hasPhone = state.patient?.phoneNumber;
  const hasService = state.patient?.serviceRequested;
  const hasDateTime = state.patient?.preferredDateTime;
  
  // Check if user is stuck/unsure - immediately offer help
  const isUnclear = /(don't know|not sure|i don't know|no idea|maybe|perhaps|confused|huh|what)/i.test(text) || text.length < 3;
  
  // IMMEDIATELY offer options when user is unclear - don't make them repeat
  if (isUnclear && !hasService) {
    return {
      reply: `No problem! Most people call us for either: (1) regular checkup and cleaning, OR (2) tooth pain or dental emergency. Which one sounds like you? Just say 1 or 2!`,
      action: "offer_options",
      fields: sanitizeFields({}),
      isUrgentDental: false,
      confidence: 0.8
    };
  }
  
  const extractedName = extractPatientFullName(transcript);
  let extractedDateTime = extractPreferredDateTime(transcript);
  let extractedService = extractService(transcript);
  const extractedPhone = extractPhoneNumber(transcript);
  
  // Check if user is selecting an option (1, 2, 3, 4)
  const optionMatch = text.match(/^(\d+)$/);
  if (optionMatch && !extractedService) {
    const option = parseInt(optionMatch[1]);
    if (option === 1) extractedService = "General checkups";
    else if (option === 2) extractedService = "Tooth pain consultation";
    else if (option === 3) extractedService = "Cavity treatment";
    else if (option === 4) extractedService = "Crowns";
  }
  
  // Handle ASAP immediately - use earliest available
  if (extractedDateTime === "ASAP" && !urgent) {
    // Keep it as ASAP for booking
  }
  
  let action: AgentAction = "collect_details";
  let reply = "";
  
  if (goodbye) {
    reply = "Thank you for calling Bright Smile Dental Clinic. We look forward to seeing you soon. Have a great day!";
    action = "close";
  }
  else if (thankyou && lastAction === "close") {
    reply = "You're welcome! Take care.";
    action = "close";
  }
  else if (greeting && turns === 0) {
    reply = "Hi! Welcome to Bright Smile Dental Clinic. How can I help you today? I can book appointments, help with tooth pain, check our hours, or answer any questions.";
  }
  else if (urgent) {
    // URGENT CASE - skip asking for date/time, use ASAP
    action = "book";
    if (!hasName && !extractedName) {
      reply = "I understand this is urgent. Let me get you in right away. What's your full name?";
    } else if (!hasPhone && !extractedPhone) {
      reply = `${extractedName || hasName}, what's your phone number so we can call you?`;
    } else if (!hasService && !extractedService) {
      reply = `${extractedName || hasName}, can you tell me what's wrong - is it pain, swelling, or something else?`;
    } else {
      // Have name/phone/service - book immediately with ASAP
      reply = `I'll get you in right away, ${extractedName || hasName}. Our team will call you shortly with your appointment time.`;
    }
  }
  else if (reschedule) {
    action = "reschedule";
    if (!hasName) {
      reply = "I'd be happy to help reschedule your appointment. What's your full name?";
    } else if (!hasPhone) {
      reply = `Got it, ${hasName}. What's your phone number so I can find your appointment?`;
    } else if (!hasDateTime) {
      reply = `Great. What new date and time works for you?`;
    } else {
      reply = `I'll reschedule your appointment to ${hasDateTime}. Is that correct?`;
    }
  }
  else if (/(hours|when|open|close|time)/i.test(text)) {
    reply = "We're open Monday through Saturday from 9 AM to 7 PM, and closed on Sunday.";
  }
  else if (/(location|address|where|area)/i.test(text)) {
    reply = `We're located in Dallas and serve the areas of ${clinicProfile.serviceAreas.join(", ")}. Is that near you?`;
  }
  else if (/(service|what do you|honey|cost)/i.test(text)) {
    reply = `We offer ${clinicProfile.services.join(", ")}. What do you need help with?`;
  }
  else if (/already|existing/i.test(text) && !hasName) {
    reply = "I'd be happy to help with your existing appointment. What's your full name so I can look it up?";
  }
  else if (lastAction === "collect_details" && !hasName) {
    reply = "I didn't quite catch your name. Could you please tell me your full name?";
  }
  else if (lastAction === "collect_details" && !hasPhone) {
    reply = `Thanks ${hasName}. What's your phone number?`;
  }
  else if (lastAction === "collect_details" && !hasService) {
    reply = `${hasName}, no problem! We offer these services - which one fits you best: a regular checkup, teeth cleaning, tooth pain or emergency visit, cavity treatment, or crowns?`;
  }
  else if (lastAction === "collect_details" && hasService && !hasDateTime) {
    // If stuck twice, offer concrete date/time options
    if (consecutiveUnclear >= 2) {
      reply = `${hasName}, no worries! Here are some quick options: today at 3pm, tomorrow at 10am, tomorrow at 2pm, or Saturday at 9am. Which works best for you?`;
    } else {
      reply = `${hasName}, when would you like to come in? We have availability today and tomorrow.`;
    }
  }
  else if (lastAction === "book" && hasName && hasPhone && hasService && hasDateTime) {
    reply = `Perfect! I have all the details: ${hasName}, ${hasPhone}, ${hasService} on ${hasDateTime}. Should I confirm this appointment?`;
    action = "book";
}
  else if (action === "collect_details") {
    // If user is stuck/unclear for too long (5+ turns asking for service), offer concrete options
    const seemsStuck = turns > 5 && !hasService;
    const dateTimeStuck = turns > 6 && hasService && !hasDateTime;
    
    if (seemsStuck) {
      reply = `No worries! Let me make this easy for you. Which of these fits best: (1) regular checkup and cleaning, (2) tooth pain or emergency, (3) cavity treatment, or (4) crowns? Just say the number or the option!`;
    } else if (dateTimeStuck) {
      reply = `No worries! Here are some quick options: today at 3pm, tomorrow at 10am, tomorrow at 2pm, or Saturday at 9am. Which works best for you?`;
    } else if (!hasName && !extractedName) {
      reply = "I'd be happy to help you book an appointment. What is your full name?";
    } else if (!hasName && extractedName) {
      // Short name - confirm they mean it or ask for full
      if (extractedName.length <= 3) {
        reply = `Got it! Just to confirm, should I use "${extractedName}" as your full name, or could you tell me your full name please?`;
      } else {
        reply = `Nice to meet you, ${extractedName}. What's your phone number?`;
      }
    } else if (!hasPhone && !extractedPhone) {
      reply = `${extractedName || hasName}, what's your phone number so we can reach you?`;
    } else if (!hasService && !extractedService) {
      const unsure = /(don't know|not sure|i don't know|no idea|maybe|perhaps|could|which one|what do you recommend|not sure|confused|help me)/i.test(text);
      if (unsure || text.length < 3) {
        reply = `No problem at all! Most of our patients come for either a general checkup and cleaning, or if you're having tooth pain or any emergency. Which sounds more like you - the checkup/cleaning, or something hurting?`;
      } else {
        reply = `${extractedName || hasName}, what service do you need? We offer checkups, cleanings, tooth pain visits, and more.`;
      }
    } else {
      reply = `Let me confirm: ${extractedName || hasName}, ${extractedPhone || hasPhone}, ${extractedService || hasService} on ${extractedDateTime || hasDateTime}. Is that correct?`;
    }
  }
  else {
    reply = "I want to make sure I understand correctly. Could you tell me what you need help with? You can say 'book appointment', 'tooth pain', 'check hours', or anything else.";
  }

  return {
    reply,
    action,
    fields: sanitizeFields({
      patientFullName: (extractedName || state.patient?.patientFullName) ?? null,
      phoneNumber: (extractedPhone || state.patient?.phoneNumber) ?? null,
      preferredDateTime: (extractedDateTime || state.patient?.preferredDateTime) ?? null,
      serviceRequested: (extractedService || state.patient?.serviceRequested) ?? null,
      reasonForVisit: transcript || undefined,
      urgencyLevel: ((urgent ? "high" : null) || state.patient?.urgencyLevel) ?? null
    }),
    isUrgentDental: urgent,
    confidence: 0.55
  };
}

function buildSystemPrompt(): string {
  return [
    "You are a friendly voice front-desk agent for Bright Smile Dental Clinic.",
    "IMPORTANT: When caller says ASAP, now, immediately, urgent, emergency, or in pain - immediately book without asking for date/time.",
    "For urgent cases, skip asking for preferred date - use 'ASAP' or today's earliest slot.",
    "Output strict JSON only with schema:",
    '{"reply":"string","action":"book|reschedule|faq|collect_details|close|book_urgent|offer_options","fields":{"patientFullName":string|null,"phoneNumber":string|null,"reasonForVisit":string|null,"preferredDateTime":string|null,"serviceRequested":string|null,"urgencyLevel":"low|normal|high"|null,"notes":string|null},"isUrgentDental":boolean,"confidence":number}',
    "IMPORTANT: If user says 'don't know', 'not sure', 'maybe' or is unclear about what they need, immediately use action 'offer_options' withreply giving them numbered choices.",
    "When offering options, say something like: 'No problem! We mainly help with (1) checkup/cleaning or (2) tooth pain. Which fits you?'",
    "Be concise and natural for voice calls.",
    `Clinic hours: ${JSON.stringify(clinicProfile.hours)}`,
    `Service areas: ${clinicProfile.serviceAreas.join(", ")}`,
    `Services: ${clinicProfile.services.join(", ")}`,
    "Emergency appointments are available same-day."
  ].join("\n");
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

interface LLMResponse {
  reply?: string;
  action?: string;
  fields?: Partial<PatientFields>;
  isUrgentDental?: boolean;
  confidence?: number;
}

export async function llmAgent({ transcript, state }: { transcript: string; state: AgentState }): Promise<AgentResult> {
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
    const parsed = safeJsonParse(content) as LLMResponse | null;
    if (!parsed?.reply || !parsed?.action) return fallbackAgent(transcript, state);

    return {
      reply: parsed.reply,
      action: parsed.action as AgentAction,
      fields: sanitizeFields(parsed.fields || {}),
      isUrgentDental: Boolean(parsed.isUrgentDental),
      confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.6
    };
  } catch {
    return fallbackAgent(transcript, state);
  }
}

export function mergeState(state: AgentState, agentResult: AgentResult, callerNumber: string, lastTranscript: string = ""): AgentState {
  const next: AgentState = { ...(state || {}) };
  next.patient = {
    ...(next.patient || {}),
    ...agentResult.fields
  };

  if (!next.patient?.phoneNumber && callerNumber) {
    next.patient.phoneNumber = callerNumber;
  }

  next.lastAction = agentResult.action;
  next.lastConfidence = agentResult.confidence;
  next.turns = (next.turns || 0) + 1;
  
  // Track consecutive unclear responses from USER only
  const userUnclear = /(don't know|not sure|i don't know|no idea|maybe|perhaps|confused|huh|what|stuck)/i.test(lastTranscript.toLowerCase());
  next.consecutiveUnclear = userUnclear ? ((state?.consecutiveUnclear || 0) + 1) : 0;

  return next;
}