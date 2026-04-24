import { initDb, all } from "@/lib/db";

export const runtime = "nodejs";

interface AppointmentRow {
  id: number;
  patient_id: number;
  type: string;
  status: string;
  reason_for_visit: string | null;
  service_requested: string | null;
  preferred_datetime: string | null;
  scheduled_datetime: string | null;
  urgency_level: string | null;
  notes: string | null;
  source_call_sid: string | null;
  created_at: string;
  updated_at: string;
  full_name: string;
  phone: string;
}

export async function GET() {
  await initDb();
  const rows = await all<AppointmentRow>(
    `SELECT a.*, p.full_name, p.phone
     FROM appointments a
     JOIN patients p ON p.id = a.patient_id
     ORDER BY a.id DESC`
  );
  return Response.json(rows);
}