import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { createVenueSeed, createCateringSeed } from "../src/seed.js";
import {
  validateVenueBooking,
  validateCateringOrder,
} from "../src/validators.js";

describe("validateVenueBooking", () => {
  it("rejects bookings exceeding room capacity", () => {
    const state = createVenueSeed();
    const result = validateVenueBooking(state, {
      roomId: "studio-a", // maxGuests: 50
      date: "2027-01-18",
      startMin: 600,
      endMin: 720,
      headcount: 55,
    });

    assert.equal(result.ok, false);
    assert.equal(result.error, "CAPACITY_EXCEEDED");
  });

  it("enforces the 60-minute buffer after Friday's main-hall-b booking (1:00–4:30 PM)", () => {
    const state = createVenueSeed(); // VEN-102: main-hall-b, 2027-01-15, 780..990

    const tooEarly = validateVenueBooking(state, {
      roomId: "main-hall-b",
      date: "2027-01-15",
      startMin: 1020, // 5:00 PM
      endMin: 1140,
      headcount: 60,
    });
    assert.equal(tooEarly.ok, false);
    assert.equal(tooEarly.error, "SLOT_BUFFER_CONFLICT");
    assert.match(tooEarly.message, /1:00 PM–4:30 PM/);
    assert.doesNotMatch(tooEarly.message, /780|990/);

    const exactBuffer = validateVenueBooking(state, {
      roomId: "main-hall-b",
      date: "2027-01-15",
      startMin: 1050, // 5:30 PM
      endMin: 1170,
      headcount: 60,
    });
    assert.equal(exactBuffer.ok, true);

    const ampleBuffer = validateVenueBooking(state, {
      roomId: "main-hall-b",
      date: "2027-01-15",
      startMin: 1080, // 6:00 PM
      endMin: 1200,
      headcount: 60,
    });
    assert.equal(ampleBuffer.ok, true);
  });

  it("ignores the booking being rescheduled in place (ignoreBookingId)", () => {
    const state = createVenueSeed(); // VEN-101: studio-a, 2027-01-16, 840..1020

    const withoutIgnore = validateVenueBooking(state, {
      roomId: "studio-a",
      date: "2027-01-16",
      startMin: 870,
      endMin: 1050,
      headcount: 40,
    });
    assert.equal(withoutIgnore.ok, false);
    assert.equal(withoutIgnore.error, "SLOT_BUFFER_CONFLICT");

    const withIgnore = validateVenueBooking(
      state,
      {
        roomId: "studio-a",
        date: "2027-01-16",
        startMin: 870,
        endMin: 1050,
        headcount: 40,
      },
      "VEN-101"
    );
    assert.equal(withIgnore.ok, true);
  });

  it("rejects malformed dates, times, and non-integer headcounts", () => {
    const state = createVenueSeed();
    const base = {
      roomId: "terrace-lounge",
      date: "2027-01-20",
      startMin: 600,
      endMin: 720,
      headcount: 20,
    };

    for (const date of [undefined, null, "", "banana", "2027-02-30"]) {
      const res = validateVenueBooking(state, { ...base, date });
      assert.equal(res.ok, false);
      assert.equal(res.error, "INVALID_DATE");
    }

    for (const patch of [
      { startMin: -50 },
      { endMin: 99999 },
      { startMin: 600.5 },
      { startMin: "noon" },
      { startMin: 720, endMin: 600 },
    ]) {
      const res = validateVenueBooking(state, { ...base, ...patch });
      assert.equal(res.ok, false);
      assert.equal(res.error, "INVALID_TIME_RANGE");
    }

    for (const headcount of [0, -5, 60.5, Number.NaN, "40", undefined]) {
      const res = validateVenueBooking(state, { ...base, headcount });
      assert.equal(res.ok, false);
      assert.equal(res.error, "INVALID_HEADCOUNT");
    }
  });
});

describe("validateCateringOrder", () => {
  it("rejects orders below the tier minimum plate count", () => {
    const state = createCateringSeed();
    const result = validateCateringOrder(state, {
      tierId: "working-buffet", // minPlates: 40
      date: "2027-01-16",
      deliveryMin: 810,
      plates: 30,
    });

    assert.equal(result.ok, false);
    assert.equal(result.error, "BELOW_MIN_PLATES");
  });

  it("rejects hot buffet before 12:30 PM on Sunday, but allows Snack Box", () => {
    const state = createCateringSeed(); // 2027-01-17 is a Sunday

    const hotBuffet = validateCateringOrder(state, {
      tierId: "working-buffet",
      date: "2027-01-17",
      deliveryMin: 600, // 10:00 AM
      plates: 40,
    });
    assert.equal(hotBuffet.ok, false);
    assert.equal(hotBuffet.error, "SUNDAY_WINDOW_VIOLATION");
    assert.doesNotMatch(hotBuffet.message, /750/);

    const snackBox = validateCateringOrder(state, {
      tierId: "snack-box",
      date: "2027-01-17",
      deliveryMin: 600, // 10:00 AM
      plates: 30,
    });
    assert.equal(snackBox.ok, true);
  });

  it("rejects hot buffet after 8:30 PM on Friday", () => {
    const state = createCateringSeed(); // 2027-01-15 is a Friday

    const lateBuffet = validateCateringOrder(state, {
      tierId: "working-buffet",
      date: "2027-01-15",
      deliveryMin: 1260, // 9:00 PM
      plates: 40,
    });
    assert.equal(lateBuffet.ok, false);
    assert.equal(lateBuffet.error, "FRIDAY_CUTOFF_VIOLATION");
    assert.doesNotMatch(lateBuffet.message, /1230/);
  });

  it("rejects malformed dates, delivery times, and plate counts", () => {
    const state = createCateringSeed();
    const base = {
      tierId: "working-buffet",
      date: "2027-01-17",
      deliveryMin: 810,
      plates: 40,
    };

    for (const deliveryMin of ["noon", undefined, null, -1, 1441, 810.5]) {
      const res = validateCateringOrder(state, { ...base, deliveryMin });
      assert.equal(res.ok, false);
      assert.equal(res.error, "INVALID_DELIVERY_TIME");
    }

    for (const date of [undefined, "banana", "2027-02-30"]) {
      const res = validateCateringOrder(state, { ...base, date });
      assert.equal(res.ok, false);
      assert.equal(res.error, "INVALID_DATE");
    }

    for (const plates of [0, -10, 40.5, Number.NaN, "40", undefined]) {
      const res = validateCateringOrder(state, { ...base, plates });
      assert.equal(res.ok, false);
      assert.equal(res.error, "INVALID_PLATES");
    }
  });
});
