import dayjs from "dayjs";
import { initDb, get, run } from "@/lib/db";
import { processConversationTurn } from "@/lib/voiceFlow";

export const runtime = "nodejs";

interface CallLogRow {
  id: number;
  call_sid: string;
  from_number: string | null;
  state_json: string | null;
  last_transcript: string | null;
  last_reply: string | null;
  created_at: string;
  updated_at: string;
}

export async function POST(req: Request) {
  await initDb();
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;

  const callSid = (body.callSid as string) || `SIM-${Date.now()}`;
  const fromNumber = (body.fromNumber as string) || "+10000000000";
  const transcript = body.transcript as string;

  if (!transcript) {
    return Response.json({ error: "transcript is required" }, { status: 400 });
  }

  const existing = await get<CallLogRow>("SELECT * FROM call_logs WHERE call_sid = ?", [callSid]);
  if (!existing) {
    const now = dayjs().toISOString();
    await run(
      `INSERT INTO call_logs (call_sid, from_number, state_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [callSid, fromNumber, JSON.stringify({}), now, now]
    );
  }

  const result = await processConversationTurn({ callSid, fromNumber, transcript });
  const call = await get<CallLogRow>("SELECT * FROM call_logs WHERE call_sid = ?", [callSid]);
  const state = call?.state_json ? JSON.parse(call.state_json) : {};

  return Response.json({
    callSid,
    reply: result.reply,
    action: result.action,
    state
  });
}