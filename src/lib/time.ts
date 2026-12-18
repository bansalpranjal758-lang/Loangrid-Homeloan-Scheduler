export const IST_OFFSET_MIN = 330; // +05:30

export function toIstParts(date: Date): {
  dateStr: string;
  timeStr: string;
  dayOfWeek: number;
  minutesFromMidnight: number;
} {
  const istMs = date.getTime() + IST_OFFSET_MIN * 60_000;
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  const hours = ist.getUTCHours();
  const mins = ist.getUTCMinutes();
  return {
    dateStr: `${year}-${month}-${day}`,
    timeStr: `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`,
    dayOfWeek: ist.getUTCDay(),
    minutesFromMidnight: hours * 60 + mins,
  };
}

export function istDateTimeToUtc(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0) - IST_OFFSET_MIN * 60_000;
  return new Date(utcMs);
}

export function addDaysIst(dateStr: string, days: number): string {
  const base = istDateTimeToUtc(dateStr, "12:00");
  base.setUTCDate(base.getUTCDate() + days);
  return toIstParts(base).dateStr;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatTime12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatIstDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0));
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "short",
  }).format(dt);
}
