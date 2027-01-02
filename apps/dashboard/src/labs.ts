import type { Tally } from "@clonelab/core";
import summary from "./generated/labs.json";

export type LabName = "agent" | "api" | "game" | "sound" | "system" | "product";
export interface LabText {
  id: LabName;
  title: string;
  /** What it was made from, in a few words, under its name. */
  from: string;
  heading: string;
  /** What someone who does not know CloneLab would type in a search engine: the title of the page there. */
  search?: string;
  /** One sentence: what goes in, and what comes out. */
  summary: string;
  /** How somebody gets the thing to show. */
  how: string[];
  command: string;
  /** What a person can try in the page. */
  hint: string;
  /** What it cannot do. */
  limits: string[];
}

export const LABS: readonly LabText[] = [
  {
    id: "agent", title: "Agent", from: "from one conversation",
    heading: "From one conversation to an agent harness you own",
    search: "AI agent harness in TypeScript, from one conversation",
    summary: "Show a conversation with an agent, with its tool calls. You get the loop around the model: tools with typed inputs, approvals, limits, retries, summaries, saved runs, an API with live events, and a console.",
    how: ["Save a conversation of an agent as JSON or JSONL. Claude Code keeps its own in a folder of your home. A list of tools from an MCP server works too.", "Run the command on that file.", "Open demo.html. A script plays the model, so it runs without a key and costs nothing."],
    command: "clonelab analyze conversation.jsonl",
    hint: "It works alone until it wants to change something. Then it waits for you.",
    limits: ["The instructions of the original are never kept, even when the file holds them. You write yours.", "Tools that reach a private service come as typed examples to fill in.", "The model is yours to choose. One with the official Anthropic SDK is included, and used only with your own key."],
  },
  {
    id: "api", title: "API", from: "from a recording of the network",
    heading: "From a recording of the network to a backend that answers",
    search: "HAR to OpenAPI, typed client and mock server",
    summary: "Show what a browser recorded while you used a product. You get the routes, the types, the sign-in, the pages, the long jobs and the live streams, as a typed client, an OpenAPI file and a backend that runs.",
    how: ["Open the Network tab of your browser, use the product for a minute, then save everything as a HAR file.", "Run the command on that file. It is read on your computer, and keys, names and messages are left out.", "Open explorer.html, or start the backend: node server.ts."],
    command: "clonelab analyze product.har",
    hint: "Choose a route, change a field, and send. The backend runs inside this page.",
    limits: ["It only knows the calls that were recorded. The page of evidence says which routes were seen once.", "The backend keeps invented examples in memory. It has no database.", "GraphQL is answered with examples. WebSocket messages are described, and not rebuilt."],
  },
  {
    id: "game", title: "Game", from: "from the path of a jump",
    heading: "From the path of a jump to a game that feels the same",
    summary: "Show a recording of a platform game, or the path of its character. You get the numbers behind the feel, such as gravity, short presses and speed, inside a new game with its own level, drawings and sounds.",
    how: ["Record the screen while the character runs and jumps, with a view that stands still. A list of positions works too, as CSV or JSON.", "Run the command on that file.", "Open game.html, and change the feel while you play."],
    command: "clonelab analyze jump.mp4 --as game",
    hint: "Arrow keys to run, space to jump. Hold it to jump higher. Sound starts with the game.",
    limits: ["Platform games seen from the side, with one character.", "A view that follows the character has to be given as positions, because a recording alone cannot tell the two movements apart.", "No level, drawing or sound of the original is taken. This street, its lamps and its sounds were made here."],
  },
  {
    id: "sound", title: "Sound", from: "from a recording",
    heading: "From a recording to sounds made of code",
    search: "Interface sounds to Web Audio code, from a recording",
    summary: "Show a recording of the sounds of an interface. Each one is taken apart into notes, slides and noise, then written again for Web Audio: no audio file to load, and every sound can be tuned.",
    how: ["Record the sounds one after the other, with a short silence between them, as WAV, MP3 or a video.", "Run the command on that file.", "Open sounds.html to play and tune them, or call the player from your own buttons."],
    command: "clonelab analyze clicks.wav --as sound",
    hint: "Play them with the keys 1 to 6, then move a slider.",
    limits: ["Short sounds of an interface. Voices and music are too rich to be described by a few notes.", "It does not know what a sound means. You say which one goes with which action.", "A sound that identifies a brand can be protected. Tune yours until it is yours."],
  },
  {
    id: "system", title: "Design system", from: "from a stylesheet",
    heading: "From a stylesheet to a design system you can read",
    search: "CSS to design tokens and a design system for Tailwind",
    summary: "Show a stylesheet, or any page that you analysed. You get one seed of twenty values, and everything that follows from it: two themes, readable colours, type, spacing, sixteen components, and tokens for Tailwind, React Native and design tools.",
    how: ["Save a stylesheet, or analyse a page first and use its id.", "Run the command. The page tells more than the stylesheet, because it shows how much each colour is used.", "Change a value in seed.ts, run node build.ts, and every file follows."],
    command: "clonelab analyze https://example.com --as system",
    hint: "Change the seed. Every pair of colours is measured again while you do.",
    limits: ["Typefaces are described and never copied. A free family of the same kind stands in for them.", "The theme that you show is measured. The other one is worked out, even when the original has its own.", "The React Native file holds the tokens, and not whole screens. Nothing is written for SwiftUI yet."],
  },
  {
    id: "product", title: "All together", from: "the agent uses the API",
    heading: "From several studies to one product that starts",
    summary: "Study the parts of a product one by one. CloneLab puts them in one folder, turns each route of the API into a tool of the agent, and runs both. It also writes the plan: what is connected, what is left, and what nobody knows yet.",
    how: ["Study each part: its API, its agent, its interface, its look.", "Run the blueprint command.", "Start the folder with npm start. There is nothing to install."],
    command: "clonelab blueprint --name \"My product\"",
    hint: "Start the agent, say yes or no, and look at what reaches the API.",
    limits: ["It is a start and not a finished product: no accounts, no payments, and data in memory.", "Only the agent and the API are connected for you. The interface is left to you, with the way to do it.", "An API made of GraphQL only needs tools written by hand."],
  },
];

export interface LabSummary { given: string | null; facts: string[]; score: number; files: number; tally: Tally | null }
export const SUMMARY = summary as Record<LabName, LabSummary>;
export const findLab = (id: string) => LABS.find((lab) => lab.id === id);

export type Proof = "holds" | "partly" | "fails" | "not judged" | null;
export interface LabClaim { says: string; basis: "seen" | "worked out" | "assumed"; because: string[]; proof: Proof }
export interface LabData extends LabSummary {
  categories: { id: string; label: string; score: number | null; checks: { name: string; status: "pass" | "partly" | "fail" | "skipped"; points: number; outOf: number; detail: string }[] }[];
  claims: LabClaim[];
  unknowns: { question: string; find: string }[];
  start: string;
  written: { path: string; lines: number }[];
  first: { path: string; html: string } | null;
}
export const labFrame = (id: LabName) => `/frames/labs/${id}`;
