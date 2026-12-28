import { createStateApi } from "./shared/state-api.js";
import { ORIGINS, USE_MOCK, getSession } from "./shared/config.js";

export const api = createStateApi({ ns: "catering", session: getSession(), baseUrl: ORIGINS.api, useMock: USE_MOCK });
