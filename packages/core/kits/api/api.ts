/** Only here so that server.ts can be checked on its own. The real file is written from a study. */
import { createApi } from "./runtime.ts";

export const createBackend = (_options: { token?: string; pace?: number } = {}) => createApi({ routes: {} });
