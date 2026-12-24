import { defineLab } from "../lab.ts";
import { gameFacts, gameReport } from "./report.ts";
import { gameSpecSchema } from "./spec.ts";
import { writeGame } from "./write.ts";

export const gameLab = defineLab({
  id: "game", title: "Game", schema: gameSpecSchema, write: writeGame, report: gameReport, facts: gameFacts, start: "node serve.ts", page: "game.html",
});
