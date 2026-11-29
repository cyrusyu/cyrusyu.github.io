const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09" -> { year: 2026, month: 9 } */
export function parseMonth(value) {
  const [year, month] = value.split("-").map(Number);
  return { year, month };
}

/** Months since year 0, handy for comparisons and differences. */
export function monthIndex(value) {
  const { year, month } = parseMonth(value);
  return year * 12 + (month - 1);
}

/** "2026-09" -> "Sep 2026" */
export function formatMonth(value) {
  const { year, month } = parseMonth(value);
  return `${MONTHS[month - 1]} ${year}`;
}

/** Today's month as "YYYY-MM". */
export function currentMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** True when today falls inside the job's start..end range. */
export function isCurrent(job, now = new Date()) {
  const today = monthIndex(currentMonth(now));
  return monthIndex(job.start) <= today && today <= monthIndex(job.end ?? job.start);
}

/** 64 -> "5y 4m" */
export function formatSpan(months) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${rest}m`;
  return rest === 0 ? `${years}y` : `${years}y ${rest}m`;
}
