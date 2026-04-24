import fs from "node:fs";
import path from "node:path";
import sqlite3 from "sqlite3";

const dataDir = path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "clinic.db");
const sqlite = sqlite3.verbose();
const db = new sqlite.Database(dbPath);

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

export function run(sql: string, params: unknown[] = []): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

export function get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row as T | undefined);
    });
  });
}

export function all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows as T[]);
    });
  });
}

let initialized = false;
export async function initDb(): Promise<void> {
  if (initialized) return;

  await run(`
    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);

  await run(`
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

  await run(`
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