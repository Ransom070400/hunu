/**
 * Hụnụ app entry (the guide's "embed" role). Booted by dispatch.js with
 * mode "robot" (inside the host iframe) or "webcam" (no robot).
 */
import "./ui.css";
import { renderShell } from "./ui.js";

const MODE_LABEL = { robot: "Reachy Mini", webcam: "Webcam fallback" };

export function start({ mode }) {
  const root = document.getElementById("root");
  const ui = renderShell(root);
  ui.source.textContent = MODE_LABEL[mode] ?? mode;
  console.info("[hunu] booted", { mode });
  return ui;
}
