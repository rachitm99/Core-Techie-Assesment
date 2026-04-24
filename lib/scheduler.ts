import dayjs, { Dayjs } from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import customParseFormat from "dayjs/plugin/customParseFormat";
import { clinicProfile } from "@/lib/clinicProfile";

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

export function isWithinClinicHours(dateTime: Dayjs | null): boolean {
  if (!dateTime || !dateTime.isValid()) return false;
  const isOpenDay = clinicProfile.openDays.includes(dateTime.day());
  const hour = dateTime.hour();
  return isOpenDay && hour >= clinicProfile.openHour24 && hour < clinicProfile.closeHour24;
}

export function parsePreferredDateTime(input: string | null, tz?: string): Dayjs | null {
  if (!input) return null;
  const normalized = String(input).trim();

  if (/^\+?[\d\s().-]{10,}$/.test(normalized)) {
    return null;
  }

  if (/asap|right now|urgent|immediately/i.test(normalized)) {
    return dayjs().add(1, "hour").minute(0).second(0);
  }

  let now: Dayjs;
  try {
    now = dayjs().tz(tz ?? clinicProfile.timezone);
  } catch {
    now = dayjs();
  }

  const weekdayMap: Record<string, number> = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6
  };

  const weekdayMatch = normalized.match(
    /(?:on\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?:\s+at)?(?:\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/i
  );

  if (weekdayMatch) {
    const targetWeekday = weekdayMap[String(weekdayMatch[1]).toLowerCase()];
    const hourRaw = weekdayMatch[2] ? Number(weekdayMatch[2]) : 10;
    const minuteRaw = weekdayMatch[3] ? Number(weekdayMatch[3]) : 0;
    const ampm = weekdayMatch[4] ? String(weekdayMatch[4]).toLowerCase() : null;

    let hour = hourRaw;
    if (ampm === "pm" && hour < 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;

    let diff = (targetWeekday - now.day() + 7) % 7;
    if (diff === 0) {
      diff = 7;
    }

    return now
      .add(diff, "day")
      .hour(hour)
      .minute(minuteRaw)
      .second(0)
      .millisecond(0);
  }

  const normalizedForFormats = normalized.replace(/^on\s+/i, "");

  const knownFormats = [
    "YYYY-MM-DD HH:mm",
    "YYYY-MM-DD h:mm A",
    "YYYY-MM-DD",
    "MM/DD/YYYY h:mm A",
    "MM/DD/YYYY",
    "MMM D h:mm A",
    "MMMM D h:mm A"
  ];

  for (const format of knownFormats) {
    try {
      const parsed = dayjs.tz(normalizedForFormats, format, tz ?? clinicProfile.timezone);
      if (parsed.isValid()) return parsed;
    } catch {
      // Keep trying other formats.
    }
  }

  if (/tomorrow/i.test(normalizedForFormats)) {
    const withTime = normalizedForFormats.match(/(\d{1,2})(?::(\d{2}))?\s?(am|pm)/i);
    let dt = now.add(1, "day").hour(10).minute(0).second(0);
    if (withTime) {
      let hour = Number(withTime[1]);
      const minute = Number(withTime[2] || 0);
      const ampm = withTime[3].toLowerCase();
      if (ampm === "pm" && hour < 12) hour += 12;
      if (ampm === "am" && hour === 12) hour = 0;
      dt = dt.hour(hour).minute(minute);
    }
    return dt;
  }

  return null;
}

export function nextAvailableSlots({ count = 3, emergency = false, preferredRange = null }: { count?: number; emergency?: boolean; preferredRange?: { start: number; end: number } } = {}): string[] {
  const tz = clinicProfile.timezone;
  const slots: string[] = [];
  let cursor = dayjs().tz(tz).minute(0).second(0);
  if (cursor.minute() > 0) cursor = cursor.add(1, "hour").minute(0);

  const maxLookAhead = emergency ? 5 : 14;
  const end = cursor.add(maxLookAhead, "day");

  while (cursor.isBefore(end) && slots.length < count) {
    if (isWithinClinicHours(cursor)) {
      // If user gave a preferred time range, only add slots within that range
      if (preferredRange && preferredRange.start && preferredRange.end) {
        const hour = cursor.hour();
        if (hour >= preferredRange.start && hour < preferredRange.end) {
          slots.push(cursor.format("YYYY-MM-DD h:mm A"));
        }
        cursor = cursor.add(1, "hour");
      } else {
        slots.push(cursor.format("YYYY-MM-DD h:mm A"));
        cursor = cursor.add(emergency ? 1 : 2, "hour");
      }
    } else {
      cursor = cursor.add(1, "hour");
    }
  }

  return slots;
}