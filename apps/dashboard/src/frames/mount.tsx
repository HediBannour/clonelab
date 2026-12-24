import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import "./frame.css";

export function mount(Component: ComponentType): void {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Component />);
}
