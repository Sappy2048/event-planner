// The coordinator's own record of events. Vendor bookings are never written from here:
// they go through each vendor's site (vendor-client.js).
import { createStateApi } from "./shared/state-api.js";
import { ORIGINS, USE_MOCK } from "./shared/config.js";

export const createCoordApi = (session) => createStateApi({ ns: "coord", session, baseUrl: ORIGINS.api, useMock: USE_MOCK });
