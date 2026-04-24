import { initDb } from "@/lib/db";
import { clinicProfile } from "@/lib/clinicProfile";
import { ensureCallLog } from "@/lib/voiceFlow";

export const runtime = "nodejs";

export async function POST(req) {
  await initDb();
  const body = await req.json().catch(() => ({}));

  const callSid = body.callSid || `WEBRTC-${Date.now()}`;
  const fromNumber = body.fromNumber || "browser-webrtc";

  await ensureCallLog(callSid, fromNumber);

  return Response.json({
    callSid,
    greeting: `Hi, welcome to ${clinicProfile.businessName}. I can help you book an appointment, reschedule, check clinic hours, confirm services, or connect you to a receptionist. What would you like to do?`
  });
}
