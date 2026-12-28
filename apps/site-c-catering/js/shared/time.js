// Copied from apps/shared/time.js by scripts/sync-shared.mjs. Edit that file, not this one.
// Dates are "YYYY-MM-DD", times are minutes from midnight, money is whole rupees.

// The demo's "now": Thursday 14 January 2027, 6:00 PM. It is fixed so that the 48 and
// 72 hour fees, and every total in the demo, are the same on any day it is opened.
export const DEMO_NOW = { date: "2027-01-14", min: 1080 };

const DAY = 86400000;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const utc = (date) => Date.parse(`${date}T00:00:00Z`);

export function isDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const ms = utc(date);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}
export const isMinute = (m) => Number.isInteger(m) && m >= 0 && m <= 1440;
export const dayOfWeek = (date) => new Date(utc(date)).getUTCDay();
export const addDays = (date, n) => new Date(utc(date) + n * DAY).toISOString().slice(0, 10);
export const hoursBetween = (a, b) => (utc(b.date) - utc(a.date)) / 3600000 + (b.min - a.min) / 60;
export const hoursUntil = (date, min) => hoursBetween(DEMO_NOW, { date, min });

export const inr = (n) => `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN")}`;
export function clock(min) {
  const hour = Math.floor(min / 60) % 24;
  return `${hour % 12 || 12}:${String(min % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
export const timeRange = (a, b) => `${clock(a)} – ${clock(b)}`;
export function longDate(date) {
  const d = new Date(utc(date));
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
export const shortDate = (date) => longDate(date).replace(/^(\w{3})\w*/, "$1").replace(/ (\w{3})\w*$/, " $1");

/** "2–5 PM", or "10 AM – 1 PM" when the halves differ. */
export function shortRange(a, b) {
  // The invisible joiners stop a line from breaking inside the range.
  const brief = (m) => clock(m).replace(":00", "").replace(" ", "\u00a0");
  const [from, to] = [brief(a), brief(b)];
  return from.slice(-2) === to.slice(-2) ? `${from.slice(0, -3)}\u2060–\u2060${to}` : `${from} – ${to}`;
}
