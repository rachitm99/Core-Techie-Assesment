import dayjs from "dayjs";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ ok: true, timestamp: dayjs().toISOString() });
}