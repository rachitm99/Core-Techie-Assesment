import { initDb, all } from "@/lib/db";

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

export async function GET() {
  await initDb();
  const rows = await all<CallLogRow>("SELECT * FROM call_logs ORDER BY id DESC");
  return Response.json(rows);
}