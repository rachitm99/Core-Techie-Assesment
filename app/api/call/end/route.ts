export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  return Response.json({
    ok: true,
    callSid: (body.callSid as string) || null,
    message: "Call ended"
  });
}