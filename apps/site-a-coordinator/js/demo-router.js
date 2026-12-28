// Zero-key demo mode: reads a request with fixed patterns instead of an AI model. It
// understands day, time, guests, budget and menu. Live mode will use the agent network.
import { DEMO_NOW, addDays, dayOfWeek, isDate } from "./shared/time.js";

export const PRESETS = [
  { id: "sunday", label: "Move the workshop to Sunday, 70 people", on: "event", text: "Move Saturday's workshop to Sunday afternoon (2–5 PM), bump headcount to 70, keep under ₹45,000." },
  { id: "tight", label: "Same move, under ₹40,000", on: "event", text: "Move Saturday's workshop to Sunday afternoon (2–5 PM), 70 guests, keep under ₹40,000." },
  { id: "friday", label: "Friday meetup for 60", on: "new", text: "Book a Friday evening tech meetup (6–9 PM) for 60 guests with hot dinner under ₹47,000." },
  { id: "offsite", label: "Budget team offsite", on: "new", text: "Plan a Saturday morning team offsite, 10 AM–1 PM, for 45 people with snack boxes under ₹32,000." },
  { id: "impossible", label: "Sunday 10 AM brunch for 90", on: "new", text: "Book a Sunday brunch at 10 AM for 90 guests with hot buffet under ₹25,000." },
];

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const PARTS = { morning: [600, 780], afternoon: [840, 1020], evening: [1080, 1260], night: [1080, 1260] };

function readDate(text) {
  const iso = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (iso) return isDate(iso) ? iso : null;
  const months = MONTH_NAMES.join("|");
  const dm = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${months})[a-z]*`));
  const md = text.match(new RegExp(`\\b(${months})[a-z]*\\s+(\\d{1,2})\\b`));
  if (dm || md) {
    const day = Number(dm ? dm[1] : md[2]);
    const month = MONTH_NAMES.indexOf(dm ? dm[2] : md[1]) + 1;
    for (const year of [2027, 2028]) {
      const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (isDate(date) && date >= DEMO_NOW.date) return date;
    }
    return null;
  }
  if (/\btomorrow\b/.test(text)) return addDays(DEMO_NOW.date, 1);
  // "Saturday's workshop" names the event being moved, not the day it moves to.
  const named = [...text.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?s?\b(?!['’]s)/g)].map((m) => m[1]);
  if (!named.length) return undefined;
  const target = text.match(/\bto\s+(?:next\s+|this\s+)?(sun|mon|tue|wed|thu|fri|sat)/)?.[1] ?? named.at(-1);
  const ahead = (DAY_NAMES.indexOf(target) - dayOfWeek(DEMO_NOW.date) + 7) % 7 || 7;
  return addDays(DEMO_NOW.date, ahead);
}

const toMin = (hour, minute, half) => ((Number(hour) % 12) + (half === "pm" ? 12 : 0)) * 60 + Number(minute || 0);

function readTime(text) {
  const range = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (range) {
    const [, h1, m1, half1, h2, m2, half2] = range;
    const endMin = toMin(h2, m2, half2);
    let startMin = toMin(h1, m1, half1 ?? half2);
    if (!half1 && startMin >= endMin) startMin -= 720; // "11–2 PM" starts in the morning
    return { startMin, endMin };
  }
  const single = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (single) return { startMin: toMin(single[1], single[2], single[3]) };
  if (/\bnoon\b/.test(text)) return { startMin: 720 };
  const part = text.match(/\b(morning|afternoon|evening|night)\b/)?.[1];
  return part ? { startMin: PARTS[part][0], endMin: PARTS[part][1] } : {};
}

function readHeadcount(text) {
  const byUnit = [...text.matchAll(/\b(\d{1,4})[\s-]*(?:guests?|people|persons?|pax|attendees|students|heads|plates)\b/g)].at(-1);
  const byWord = text.match(/\bhead\s?count\s*(?:from\s+\d+\s*)?(?:to|of|is|at|:)?\s*(\d{1,4})\b/);
  const found = byWord ?? byUnit;
  return found ? Number(found[1]) : undefined;
}

function readBudget(text) {
  const match = text.match(/(?:₹|\brs\.?|\binr)\s*([\d,]+(?:\.\d+)?)\s*(k|lakh)?\b/) ?? text.match(/(?:\bunder|\bbelow|\bwithin|\bmax|\bbudget(?:\s+(?:of|to|is))?|\bup to|≤|<=)\s*([\d,]+(?:\.\d+)?)\s*(k|lakh)?\b/);
  if (!match) return undefined;
  const amount = Number(match[1].replaceAll(",", "")) * ({ k: 1000, lakh: 100000 }[match[2]] ?? 1);
  return amount >= 1000 ? Math.round(amount) : undefined;
}

function readMenu(text) {
  if (/\bsnacks?\b|\bsnack box/.test(text)) return { tierId: "snack-box", only: true };
  if (/\bplated\b|\bpremium\b/.test(text)) return { tierId: "premium-plated", only: true };
  if (/\bbuffet\b/.test(text)) return { tierId: "working-buffet", only: true };
  if (/\bhot\b|\bdinner\b|\blunch\b/.test(text)) return { tierId: "working-buffet", hot: true };
  return undefined;
}

const EVENT_WORDS = /\b((?:[a-z]+\s)?(?:meetup|workshop|offsite|seminar|conference|party|training|hackathon|reception|talk|breakfast|brunch))\b/;
export function readName(input) {
  const words = input.toLowerCase().match(EVENT_WORDS)?.[1].replace(/^(?:a|an|the|my|our|new|for|(?:sun|mon|tues|wednes|thurs|fri|satur)day|evening|morning|afternoon|person|people|guest|guests)\s/, "");
  return words ? words.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
}

/**
 * Turn a sentence into a request. `event` is the event being changed, or null for a new
 * one. Returns { request } or { missing: "what to add" } or { cancel: true }.
 */
export function readPrompt(input, event) {
  const text = input.toLowerCase();
  if (event && /\b(cancel|call off|scrap)\b/.test(text)) return { cancel: true };

  const date = readDate(text);
  if (date === null) return { missing: "That date doesn't exist or has passed. Try a day like Sunday, or 17 January." };
  const time = readTime(text);
  const headcount = readHeadcount(text);
  const budgetInr = readBudget(text);
  const menu = readMenu(text);

  if (event) {
    if (date === undefined && time.startMin === undefined && !headcount && !budgetInr && !menu) {
      return { missing: "Say what should change: the day, time, number of guests, budget or menu." };
    }
    const length = event.endMin - event.startMin;
    const startMin = time.startMin ?? event.startMin;
    return {
      request: {
        event, eventName: event.eventName, date: date ?? event.date, startMin, endMin: time.endMin ?? startMin + length,
        headcount: headcount ?? event.headcount, budgetInr: budgetInr ?? null, menu: menu ?? null,
        needs: { venue: !!event.venueBookingId, catering: !!event.cateringOrderId },
      },
    };
  }

  const gaps = [!date && "a day", time.startMin === undefined && "a start time", !headcount && "the number of guests"].filter(Boolean);
  if (gaps.length) return { missing: `Add ${new Intl.ListFormat("en").format(gaps)}, for example "Friday 6–9 PM for 60 guests".` };
  return {
    request: {
      event: null, eventName: readName(text) ?? "New Event", date, startMin: time.startMin, endMin: time.endMin ?? time.startMin + 180,
      headcount, budgetInr: budgetInr ?? null, menu: menu ?? { tierId: "working-buffet" }, needs: { venue: true, catering: true },
    },
  };
}

/** Whatever can be made out so far, so the picture can follow along while someone types. */
export function peek(input) {
  const text = input.toLowerCase();
  const { startMin } = readTime(text);
  const found = { startMin, guests: readHeadcount(text), tierId: readMenu(text)?.tierId };
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined));
}
