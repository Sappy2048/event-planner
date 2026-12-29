// Copied from api/src/validators.js by scripts/sync-shared.mjs. Edit that file, not this one.
/**
 * Pure domain validation functions for Venue bookings and Catering orders.
 * Zero Cloudflare, HTTP, or I/O imports.
 *
 * Every validator returns either:
 *   { ok: true }
 *   { ok: false, error: "<ERROR_CODE>", message: "<human-readable reason>" }
 */

const BUFFER_MINUTES = 60;
const SUNDAY_HOT_SETUP_OPEN_MIN = 750; // 12:30 PM
const FRIDAY_HOT_SETUP_CUTOFF_MIN = 1230; // 8:30 PM

/**
 * Verify a "YYYY-MM-DD" string represents a real calendar date and return its
 * UTC day of week (0 = Sunday, ..., 6 = Saturday), or null if invalid.
 */
function getUtcDayOfWeek(dateStr) {
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return null;
  }
  const [year, month, day] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt.getUTCDay();
}

function isValidMinute(value) {
  return Number.isInteger(value) && value >= 0 && value <= 1440;
}

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function formatClock(min) {
  const hour = Math.floor(min / 60) % 24;
  const suffix = hour < 12 ? "AM" : "PM";
  const displayHour = hour % 12 || 12;
  const displayMin = String(min % 60).padStart(2, "0");
  return `${displayHour}:${displayMin} ${suffix}`;
}

function fail(error, message) {
  return { ok: false, error, message };
}

/**
 * Validate a venue booking draft against input format rules, room capacity,
 * and existing confirmed bookings (with a 60-minute setup/teardown buffer).
 *
 * @param {object} state - Venue namespace state ({ rooms, bookings })
 * @param {object} draft - Candidate booking fields
 * @param {string|null} ignoreBookingId - Optional booking ID to ignore when rescheduling
 */
export function validateVenueBooking(state, draft, ignoreBookingId = null) {
  const room = state.rooms.find((r) => r.id === draft.roomId);
  if (!room) {
    return fail("INVALID_ROOM", `Room "${draft.roomId}" does not exist.`);
  }

  if (getUtcDayOfWeek(draft.date) === null) {
    return fail("INVALID_DATE", "Please provide a valid date in YYYY-MM-DD format.");
  }

  if (
    !isValidMinute(draft.startMin) ||
    !isValidMinute(draft.endMin) ||
    draft.startMin >= draft.endMin
  ) {
    return fail(
      "INVALID_TIME_RANGE",
      "Please provide valid whole-minute start and end times within the day, with start before end."
    );
  }

  if (!isPositiveInteger(draft.headcount)) {
    return fail(
      "INVALID_HEADCOUNT",
      "Headcount must be a whole number greater than 0."
    );
  }

  if (draft.headcount > room.maxGuests) {
    return fail(
      "CAPACITY_EXCEEDED",
      `${room.name} holds at most ${room.maxGuests} guests (requested ${draft.headcount}).`
    );
  }

  for (const b of state.bookings) {
    if (b.status !== "CONFIRMED") continue;
    if (ignoreBookingId && b.id === ignoreBookingId) continue;
    if (b.roomId !== draft.roomId || b.date !== draft.date) continue;

    const conflicts =
      draft.startMin < b.endMin + BUFFER_MINUTES &&
      draft.endMin + BUFFER_MINUTES > b.startMin;

    if (conflicts) {
      return fail(
        "SLOT_BUFFER_CONFLICT",
        `${room.name} on ${draft.date} conflicts with ${b.id} (${formatClock(b.startMin)}–${formatClock(b.endMin)}), which needs a ${BUFFER_MINUTES}-minute setup and teardown buffer.`
      );
    }
  }

  return { ok: true };
}

/**
 * Validate a catering order draft against input format rules, tier minimums,
 * and day-of-week delivery windows for tiers that require hot setup.
 *
 * @param {object} state - Catering namespace state ({ tiers, orders })
 * @param {object} draft - Candidate order fields
 */
export function validateCateringOrder(state, draft) {
  const tier = state.tiers.find((t) => t.id === draft.tierId);
  if (!tier) {
    return fail("INVALID_TIER", `Catering tier "${draft.tierId}" does not exist.`);
  }

  const dayOfWeek = getUtcDayOfWeek(draft.date);
  if (dayOfWeek === null) {
    return fail("INVALID_DATE", "Please provide a valid date in YYYY-MM-DD format.");
  }

  if (!isValidMinute(draft.deliveryMin)) {
    return fail(
      "INVALID_DELIVERY_TIME",
      "Please provide a valid whole-minute delivery time within the day."
    );
  }

  if (!isPositiveInteger(draft.plates)) {
    return fail(
      "INVALID_PLATES",
      "Plate count must be a whole number greater than 0."
    );
  }

  if (draft.plates < tier.minPlates) {
    return fail(
      "BELOW_MIN_PLATES",
      `${tier.name} requires at least ${tier.minPlates} plates (requested ${draft.plates}).`
    );
  }

  if (tier.hotSetupRequired) {
    // 0 = Sunday
    if (dayOfWeek === 0 && draft.deliveryMin < SUNDAY_HOT_SETUP_OPEN_MIN) {
      return fail(
        "SUNDAY_WINDOW_VIOLATION",
        `${tier.name} requires hot setup and cannot be delivered before 12:30 PM on Sundays.`
      );
    }

    // 5 = Friday
    if (dayOfWeek === 5 && draft.deliveryMin > FRIDAY_HOT_SETUP_CUTOFF_MIN) {
      return fail(
        "FRIDAY_CUTOFF_VIOLATION",
        `${tier.name} requires hot setup and cannot be delivered after 8:30 PM on Fridays.`
      );
    }
  }

  return { ok: true };
}
