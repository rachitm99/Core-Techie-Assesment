const path = require("node:path");
const fs = require("node:fs");
const dayjs = require("dayjs");
const sqlite3 = require("sqlite3").verbose();

const dataDir = path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new sqlite3.Database(path.join(dataDir, "clinic.db"));

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      resolve(this);
    });
  });
}

async function seed() {
  const now = dayjs().toISOString();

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
      updated_at TEXT NOT NULL
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS escalations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      call_sid TEXT,
      patient_name TEXT,
      phone TEXT,
      reason TEXT NOT NULL,
      urgency_level TEXT,
      notes TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);

  await run("INSERT INTO patients (full_name, phone, created_at) VALUES (?, ?, ?)", [
    "Emma Johnson",
    "+12145550101",
    now
  ]);

  await run("INSERT INTO patients (full_name, phone, created_at) VALUES (?, ?, ?)", [
    "Daniel Brooks",
    "+12145550102",
    now
  ]);

  await run(
    `INSERT INTO appointments (
      patient_id, type, status, reason_for_visit, service_requested,
      preferred_datetime, scheduled_datetime, urgency_level, notes,
      source_call_sid, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      1,
      "new_booking",
      "scheduled",
      "Routine checkup",
      "General checkups",
      "2026-04-24 10:00 AM",
      "2026-04-24 10:00 AM",
      "normal",
      "First-time patient",
      "SIM-BOOTSTRAP",
      now,
      now
    ]
  );

  await run(
    "INSERT INTO escalations (call_sid, patient_name, phone, reason, urgency_level, notes, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [
      "SIM-URGENT-1",
      "Daniel Brooks",
      "+12145550102",
      "urgent_dental_case",
      "high",
      "Severe tooth pain and swelling",
      "open",
      now
    ]
  );

  console.log("Demo data seeded successfully.");
  db.close();
}

seed().catch((err) => {
  console.error(err);
  db.close();
  process.exit(1);
});
