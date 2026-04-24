import { initDb } from "@/lib/db";
import { processConversationTurn } from "@/lib/voiceFlow";

export const runtime = "nodejs";

export async function POST(req: Request) {
  await initDb();
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;

  const callSid = (body.callSid as string) || "";
  const fromNumber = (body.fromNumber as string) || "browser-webrtc";
  const transcript = String(body.transcript || "").trim();

  if (!callSid) {
    return Response.json({ error: "callSid is required" }, { status: 400 });
  }
  if (!transcript) {
    return Response.json({ error: "transcript is required" }, { status: 400 });
  }

  const result = await processConversationTurn({ callSid, fromNumber, transcript });
  return Response.json(result);
}