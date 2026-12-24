import { StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { App } from "./App.tsx";
import type { LabData } from "./labs.ts";
import { parsePage } from "./site.ts";
import "./styles.css";

const root = document.getElementById("root");
// The study of a lab is in the page that was sent, written by our own build.
const data = document.getElementById("study")?.textContent;
if (root) hydrateRoot(root, <StrictMode><App page={parsePage(root.dataset.page)} data={data ? JSON.parse(data) as LabData : null} /></StrictMode>);
