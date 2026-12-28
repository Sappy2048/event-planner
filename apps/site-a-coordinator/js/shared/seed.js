// Copied from api/src/seed.js by scripts/sync-shared.mjs. Edit that file, not this one.
/**
 * Pure seed factory functions for the three isolated KV namespaces:
 *   - venue    (MetroSpace Venues)
 *   - catering (Saffron & Spice Catering)
 *   - coord    (Event Coordinator Dashboard)
 *
 * Each factory returns a brand-new deep object so mutating the returned
 * state never leaks across requests, sessions, or tests.
 *
 * Time convention:
 *   - Dates are stored as "YYYY-MM-DD" strings.
 *   - Times are stored as minutes from midnight (e.g., 14:00 = 840, 17:00 = 1020).
 */

export function createVenueSeed() {
  return {
    rooms: [
      {
        id: "studio-a",
        name: "Studio A",
        maxGuests: 50,
        basePrice: 17000,
      },
      {
        id: "main-hall-b",
        name: "Main Hall B",
        maxGuests: 100,
        basePrice: 18000,
      },
      {
        id: "terrace-lounge",
        name: "Terrace Lounge",
        maxGuests: 75,
        basePrice: 14500,
      },
    ],
    bookings: [
      {
        id: "VEN-101",
        eventName: "Product Design Workshop",
        roomId: "studio-a",
        date: "2027-01-16", // Saturday
        startMin: 840, // 2:00 PM
        endMin: 1020, // 5:00 PM
        headcount: 40,
        totalInr: 17000,
        status: "CONFIRMED",
        idempotencyKey: "seed-ven-101",
      },
      {
        id: "VEN-102",
        eventName: "FinTech Seminar",
        roomId: "main-hall-b",
        date: "2027-01-15", // Friday
        startMin: 780, // 1:00 PM
        endMin: 990, // 4:30 PM
        headcount: 80,
        totalInr: 18000,
        status: "CONFIRMED",
      },
      {
        id: "VEN-103",
        eventName: "Startup Pitch Practice",
        roomId: "studio-a",
        date: "2027-01-15", // Friday
        startMin: 1020, // 5:00 PM
        endMin: 1200, // 8:00 PM
        headcount: 35,
        totalInr: 17000,
        status: "CONFIRMED",
      },
    ],
  };
}

export function createCateringSeed() {
  return {
    tiers: [
      {
        id: "snack-box",
        name: "Executive Snack Box",
        pricePerPlate: 300,
        minPlates: 25,
        hotSetupRequired: false,
      },
      {
        id: "working-buffet",
        name: "Working Lunch / Dinner Buffet",
        pricePerPlate: 450,
        bulkThreshold: 65,
        bulkPricePerPlate: 360,
        minPlates: 40,
        hotSetupRequired: true,
      },
      {
        id: "premium-plated",
        name: "Premium Plated Service",
        pricePerPlate: 680,
        minPlates: 30,
        hotSetupRequired: true,
      },
    ],
    orders: [
      {
        id: "CAT-101",
        eventName: "Product Design Workshop",
        tierId: "working-buffet",
        date: "2027-01-16", // Saturday
        deliveryMin: 810, // 1:30 PM
        plates: 40,
        totalInr: 18000,
        status: "CONFIRMED",
        idempotencyKey: "seed-cat-101",
      },
    ],
  };
}

export function createCoordSeed() {
  return {
    events: [
      {
        id: "EVT-101",
        eventName: "Product Design Workshop",
        date: "2027-01-16", // Saturday
        startMin: 840, // 2:00 PM
        endMin: 1020, // 5:00 PM
        headcount: 40,
        totalInr: 35000,
        status: "CONFIRMED",
        venueBookingId: "VEN-101",
        cateringOrderId: "CAT-101",
      },
    ],
  };
}
