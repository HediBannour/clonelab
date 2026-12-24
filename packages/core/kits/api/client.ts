/** Only here so that judge.ts can be checked on its own. The real file is written from a study. */
import { createHttp, type HttpOptions } from "./http.ts";

export { ApiError } from "./http.ts";
export const createClient = (options: HttpOptions) => ({ call: createHttp(options, {}).call });
