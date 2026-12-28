// MetroSpace's published rules and prices. No page or network code in here.
import { dayOfWeek, hoursUntil, inr, clock } from "./shared/time.js";

export const POLICIES = [
  ["Capacity", "Room limits follow the fire code and are never exceeded. A larger group needs a larger room."],
  ["Setup and teardown", "We keep 60 minutes clear before and after every booking in the same room."],
  ["Slots", "Rooms are let for up to 3 hours at the listed price."],
  ["Evening and weekend staffing", "Friday bookings starting at 5:00 PM or later, and Sunday bookings starting at noon or later, carry a flat ₹1,500 staffing charge."],
  ["Rescheduling", "Moving a booking less than 48 hours before it starts costs 15% of the original room price. We waive this when you move to a higher-priced room."],
  ["Cancellation", "Cancelling less than 48 hours before the start costs 25% of the booking total. Earlier cancellations are free."],
];
export const POLICY_TEXT = POLICIES.map(([name, text]) => `${name}: ${text}`).join("\n");

export const ROOM_DETAILS = {
  "studio-a": { semiCovered: false, blurb: "Flat floor, daylight on two sides. Suits workshops." },
  "main-hall-b": { semiCovered: false, blurb: "Our largest indoor room, with a stage end." },
  "terrace-lounge": { semiCovered: true, blurb: "Semi-covered rooftop. Open to the weather on one side." },
};

export const SLOT_MINUTES = 180;
const STAFFING = 1500;

export function quoteRoom({ rooms, bookings }, draft, existing = null) {
  const room = rooms.find((r) => r.id === draft.roomId);
  const moved = existing && ["roomId", "date", "startMin", "endMin"].some((k) => existing[k] !== draft[k]);
  // Nothing about the room is changing, so what was agreed (fees included) still stands.
  if (existing && !moved) return { items: [{ label: `${room.name}, as booked`, amountInr: existing.totalInr }], notes: [], totalInr: existing.totalInr };

  const items = [{ label: `${room.name}, up to 3 hours`, amountInr: room.basePrice }];
  const notes = [];

  const day = dayOfWeek(draft.date);
  if (day === 5 && draft.startMin >= 1020) items.push({ label: "Friday evening staffing", amountInr: STAFFING });
  if (day === 0 && draft.startMin >= 720) items.push({ label: "Sunday afternoon staffing", amountInr: STAFFING });

  if (moved && hoursUntil(existing.date, existing.startMin) < 48) {
    const oldRoom = rooms.find((r) => r.id === existing.roomId);
    const fee = Math.round(oldRoom.basePrice * 0.15);
    if (room.basePrice > oldRoom.basePrice) {
      notes.push(`Moving up to ${room.name} waives the ${inr(fee)} late reschedule fee.`);
    } else {
      items.push({ label: "Late reschedule fee (15%)", amountInr: fee });
      notes.push(`The move is less than 48 hours before the original start, so a ${inr(fee)} reschedule fee applies.`);
    }
  }

  const before = bookings
    .filter((b) => b.status === "CONFIRMED" && b.id !== existing?.id && b.roomId === room.id && b.date === draft.date && b.endMin <= draft.startMin)
    .sort((a, b) => b.endMin - a.endMin)[0];
  if (before) notes.push(`${room.name} has a booking until ${clock(before.endMin)}. The 60-minute gap clears at ${clock(before.endMin + 60)}, before your ${clock(draft.startMin)} start.`);
  if (ROOM_DETAILS[room.id]?.semiCovered) notes.push(`${room.name} is semi-covered, so plan for the weather.`);

  return { items, notes, totalInr: items.reduce((sum, i) => sum + i.amountInr, 0) };
}

export function quoteCancel(booking) {
  const feeInr = hoursUntil(booking.date, booking.startMin) < 48 ? Math.round(booking.totalInr * 0.25) : 0;
  return { feeInr, refundInr: booking.totalInr - feeInr, note: feeInr ? "25% fee, less than 48 hours before the start" : "Free, more than 48 hours before the start" };
}
