import { agentLab } from "./agent/index.ts";
import { apiLab } from "./api/index.ts";
import { gameLab } from "./game/index.ts";
import type { Lab, LabId } from "./lab.ts";
import { soundLab } from "./sound/index.ts";
import { systemLab } from "./system/index.ts";

export { labIdSchema, type Lab as AnyLab, type LabFile, type LabId, type Reading, type Study, studySchema } from "./lab.ts";
export { demoTranscript } from "./agent/demo.ts";
export { readAgent } from "./agent/read.ts";
export { type AgentSpec, agentSpecSchema } from "./agent/spec.ts";
export { readTranscript } from "./agent/transcript.ts";
export { writeAgent } from "./agent/write.ts";
export { demoHar } from "./api/demo.ts";
export { readHar } from "./api/har.ts";
export { readApi } from "./api/read.ts";
export { type ApiSpec, apiSpecSchema } from "./api/spec.ts";
export { writeApi } from "./api/write.ts";
export { demoTrace } from "./game/demo.ts";
export { readGame, readTrace } from "./game/read.ts";
export { type GameSpec, gameSpecSchema } from "./game/spec.ts";
export { writeGame } from "./game/write.ts";
export { demoSounds } from "./sound/demo.ts";
export { readSounds } from "./sound/read.ts";
export { type SoundSpec, soundSpecSchema } from "./sound/spec.ts";
export { readWav } from "./sound/wave.ts";
export { writeSounds } from "./sound/write.ts";
export { demoStylesheet } from "./system/demo.ts";
export { readSystem } from "./system/read.ts";
export { type SystemSpec, systemSpecSchema } from "./system/spec.ts";
export { writeSystem } from "./system/write.ts";

/** Every lab that works. One that does not is in ROADMAP.md, and not here. */
export const LABS: Partial<Record<LabId, Lab>> = { api: apiLab, agent: agentLab, game: gameLab, sound: soundLab, system: systemLab };
