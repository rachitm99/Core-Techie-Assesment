import { createClient } from "@libsql/client";

const tursoUrl = process.env.TURSO_DATABASE_URL || "libsql://core-techie-rachitm99.aws-ap-south-1.turso.io";
const tursoAuthToken = process.env.TURSO_AUTH_TOKEN;

let client: ReturnType<typeof createClient> | null = null;

function getClient() {
  if (!client) {
    client = createClient({
      url: tursoUrl,
      authToken: tursoAuthToken
    });
  }
  return client;
}

export interface RunResult {
  lastID: number;
  changes: number;
}

export interface Patient {
  id: number;
  full_name: string;
  phone: string;
  created_at: string;
}

export interface Appointment {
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
}

export interface CallLog {
  id: number;
  call_sid: string;
  from_number: string | null;
  state_json: string | null;
  last_transcript: string | null;
  last_reply: string | null;
  created_at: string;
  updated_at: string;
}

export async function run(sql: string, params: unknown[] = []): Promise<RunResult> {
  const c = getClient();
  const result = await c.execute({
    sql: sql,
    args: params as (string | number | Uint8Array | null)[]
  });
  return { lastID: Number(result.lastInsertRowid), changes: result.rowsAffected };
}

export async function get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  const c = getClient();
  const result = await c.execute({
    sql: sql,
    args: params as (string | number | Uint8Array | null)[]
  });
  return result.rows[0] as T | undefined;
}

export async function all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = getClient();
  const result = await c.execute({
    sql: sql,
    args: params as (string | number | Uint8Array | null)[]
  });
  return result.rows as T[];
}

let initialized = false;
export async function initDb(): Promise<void> {
  if (initialized) return;

  const c = getClient();

  await c.execute(`
    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);

  await c.execute(`
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      reason_for_visit TEXT,
      service_requested TEXT,
      preferred_datetime TEXT,
      scheduled_datetime TEXT,
      urgency_level TEXT,
      notes TEXT,
      source_call_sid TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (patient_id) REFERENCES patients(id)
    )
  `);

  await c.execute(`
    CREATE TABLE IF NOT EXISTS call_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      call_sid TEXT NOT NULL UNIQUE,
      from_number TEXT,
      state_json TEXT,
      last_transcript TEXT,
      last_reply TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  initialized = true;
}