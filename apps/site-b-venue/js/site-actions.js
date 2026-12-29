// What an agent, the coordinator site, or this page's own buttons can do here.
// Every action returns { ok: true, ... } or { ok: false, reason }. A thrown error means
// the outcome is unknown.
import { validateVenueBooking } from "./shared/validators.js";
import { ApiRefusal } from "./shared/state-api.js";
import { isDate, isMinute, inr, longDate, clock } from "./shared/time.js";
import { withFaults, NO_FAULTS } from "./shared/faults.js";
import { quoteRoom, quoteCancel, ROOM_DETAILS, POLICY_TEXT, SLOT_MINUTES } from "./policies.js";

const no = (reason, extra) => ({ ok: false, reason, ...extra });

function badInput({ date, startMin, endMin, headcount }) {
  if (!isDate(date)) return "Give the date as YYYY-MM-DD.";
  if (!isMinute(startMin) || !isMinute(endMin) || startMin >= endMin) return "Give a start time that is before the end time.";
  if (endMin - startMin > SLOT_MINUTES) return "Rooms are let for up to 3 hours at a time.";
  if (!Number.isInteger(headcount) || headcount < 1) return "Give the headcount as a whole number.";
  return null;
}
/** The API's reasons, reworded for people. */
function explain(check, state, { roomId, date, headcount }) {
  const room = state.rooms.find((r) => r.id === roomId);
  if (check.error === "CAPACITY_EXCEEDED") return `${room.name} holds ${room.maxGuests} people at most, not ${headcount}.`;
  if (check.error === "SLOT_BUFFER_CONFLICT") {
    const busy = state.bookings.filter((b) => b.status === "CONFIRMED" && b.roomId === roomId && b.date === date).map((b) => `${clock(b.startMin)} to ${clock(b.endMin)}`);
    return `${room.name} is booked ${busy.join(" and ")} on ${longDate(date)}, and needs an hour clear either side.`;
  }
  return check.message;
}
const pick = ({ roomId, date, startMin, endMin, headcount }) => ({ roomId, date, startMin, endMin, headcount });

export function createVenueActions({ api, getFaults = () => NO_FAULTS }) {
  const undo = new Map();

  async function write(run) {
    try {
      return { ok: true, booking: (await run()).record };
    } catch (error) {
      if (error instanceof ApiRefusal) return no(error.message, { code: error.code });
      throw error;
    }
  }

  /** Check a draft against the rules and price it, using the bookings as they are now. */
  async function assess(args, existingId) {
    const problem = badInput(args);
    if (problem) return no(problem);
    const state = await api.getState();
    const existing = existingId ? state.bookings.find((b) => b.id === existingId) : null;
    if (existingId && existing?.status !== "CONFIRMED") return no(`There is no confirmed booking ${existingId}.`);
    const check = validateVenueBooking(state, args, existingId);
    if (!check.ok) return no(explain(check, state, args), { code: check.error });
    return { ok: true, existing, ...quoteRoom(state, args, existing) };
  }

  const reads = {
    /** How this site introduces itself to a site that connects to it. */
    async get_site_info() {
      const { rooms } = await api.getState();
      return {
        ok: true, name: "MetroSpace Venues", about: "Event rooms in one building", icon: "/icon.svg",
        offers: rooms.map((r) => r.name),
        can: ["Check which rooms are free", "Give a price", "Book, move or cancel a room"],
      };
    },
    async check_availability({ ignoreBookingId, ...args }) {
      const problem = badInput(args);
      if (problem) return no(problem);
      const state = await api.getState();
      return {
        ok: true,
        rooms: state.rooms.map((room) => {
          const check = validateVenueBooking(state, { ...args, roomId: room.id }, ignoreBookingId);
          return { id: room.id, name: room.name, maxGuests: room.maxGuests, semiCovered: !!ROOM_DETAILS[room.id]?.semiCovered, available: check.ok, code: check.error, reason: check.ok ? undefined : explain(check, state, { ...args, roomId: room.id }) };
        }),
      };
    },
    /** When each room is taken on a day. Times only: who booked is the venue's business. */
    async get_day({ date }) {
      if (!isDate(date)) return no("Give the date as YYYY-MM-DD.");
      const { rooms, bookings } = await api.getState();
      return {
        ok: true, bufferMin: 60,
        rooms: rooms.map((r) => ({
          id: r.id, name: r.name, maxGuests: r.maxGuests, basePrice: r.basePrice,
          busy: bookings.filter((b) => b.status === "CONFIRMED" && b.roomId === r.id && b.date === date).map(({ id, startMin, endMin }) => ({ id, startMin, endMin })),
        })),
      };
    },
    async quote_event({ existingBookingId, ...args }) {
      const { existing, ...quote } = await assess(args, existingBookingId);
      return quote;
    },
    async get_booking({ id }) {
      const state = await api.getState();
      const booking = state.bookings.find((b) => b.id === id);
      if (!booking) return no(`There is no booking ${id}.`);
      return { ok: true, booking, roomName: state.rooms.find((r) => r.id === booking.roomId).name };
    },
    async quote_cancellation({ id }) {
      const booking = (await api.getState()).bookings.find((b) => b.id === id);
      if (booking?.status !== "CONFIRMED") return no(`There is no confirmed booking ${id}.`);
      return { ok: true, ...quoteCancel(booking) };
    },
  };

  const writes = {
    async create_booking({ eventName, expectedTotalInr, idempotencyKey, ...args }) {
      const quote = await assess(args);
      if (!quote.ok) return quote;
      if (quote.totalInr !== expectedTotalInr) return no(`The price is now ${inr(quote.totalInr)}, not the amount you approved.`);
      const name = String(eventName || "Private event").slice(0, 80);
      const result = await write(() => api.createRecord({ eventName: name, ...pick(args), totalInr: quote.totalInr, idempotencyKey }));
      if (result.ok) undo.set(result.booking.id, () => api.cancelRecord(result.booking.id));
      return result;
    },
    async reschedule_booking({ id, expectedTotalInr, ...args }) {
      const quote = await assess(args, id);
      if (!quote.ok) return quote;
      if (quote.totalInr !== expectedTotalInr) return no(`The price is now ${inr(quote.totalInr)}, not the amount you approved.`);
      const result = await write(() => api.updateRecord(id, { ...pick(args), totalInr: quote.totalInr }));
      if (result.ok) undo.set(id, () => api.updateRecord(id, { ...pick(quote.existing), totalInr: quote.existing.totalInr }));
      return result;
    },
    async cancel_booking({ id }) {
      const result = await write(() => api.cancelRecord(id));
      if (result.ok) undo.set(id, () => api.updateRecord(id, { status: "CONFIRMED" }));
      return result;
    },
    /** Reverse the last change made here, when another vendor could not go ahead. */
    async undo_change({ id }) {
      if (!undo.has(id)) return no(`There is no recent change to ${id} to undo.`);
      const result = await write(undo.get(id));
      if (result.ok) undo.delete(id);
      return result;
    },
  };

  return { ...withFaults(reads, getFaults, POLICY_TEXT), ...writes };
}
