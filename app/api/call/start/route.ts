import { initDb } from "@/lib/db";
import { clinicProfile } from "@/lib/clinicProfile";
import { ensureCallLog } from "@/lib/voiceFlow";

export const runtime = "nodejs";

export async function POST(req: Request) {
  await initDb();
  const body = await req.json().catch(() => ({}) as Record<string, unknown>);

  const callSid = (body.callSid as string) || `WEBRTC-${Date.now()}`;
  const fromNumber = (body.fromNumber as string) || "browser-webrtc";

  await ensureCallLog(callSid, fromNumber);

  return Response.json({
    callSid,
    greeting: `Hi, welcome to ${clinicProfile.businessName}. I can help you book an appointment, reschedule, or check clinic hours. What would you like to do?`
  });
}