/**
 * Single entry point (APP_CREATION_GUIDE §3.2).
 *
 * - `?embedded=1` (or legacy `?embed=1`): we are inside the host iframe,
 *   the robot is picked and connected. Boot the app in robot mode.
 * - `?webcam=1`: no robot. Boot the app with the laptop camera and mic.
 * - otherwise: render the host shell (HF sign-in, robot picker, top bar).
 */
import { ReachyMini } from "@pollen-robotics/reachy-mini-sdk";

window.ReachyMini = ReachyMini;
window.dispatchEvent(new Event("reachymini:ready"));

const params = new URLSearchParams(window.location.search);
const isEmbed = params.get("embedded") === "1" || params.get("embed") === "1";
const isWebcam = params.get("webcam") === "1";

if (isEmbed || isWebcam) {
  import("./main.js").then(({ start }) => start({ mode: isEmbed ? "robot" : "webcam" }));
} else {
  import("@pollen-robotics/reachy-mini-sdk/host/auto").then(({ mountHost }) => {
    const env = import.meta.env;
    mountHost({
      appName: "Hụnụ",
      appIconUrl: "/icon.svg",
      appEmoji: "🤟",
      // Robot mic arrives without this flag. We do not send the user's mic to the robot.
      enableMicrophone: false,
      clientId: env.VITE_HF_OAUTH_CLIENT_ID,
      devToken:
        env.VITE_HF_TOKEN && env.VITE_HF_USERNAME
          ? { token: env.VITE_HF_TOKEN, userName: env.VITE_HF_USERNAME }
          : undefined,
    });
    addWebcamLink();
  });
}

/** Small escape hatch on the host shell page for people without a robot. */
function addWebcamLink() {
  const a = document.createElement("a");
  a.href = "?webcam=1";
  a.className = "hunu-webcam-link";
  a.textContent = "No robot? Use this device's camera";
  Object.assign(a.style, {
    position: "fixed",
    left: "50%",
    bottom: "12px",
    transform: "translateX(-50%)",
    padding: "10px 16px",
    borderRadius: "999px",
    background: "rgba(0,0,0,0.65)",
    color: "#fff",
    font: "600 14px/1.2 system-ui, sans-serif",
    textDecoration: "none",
    zIndex: "2147483647",
  });
  document.body.appendChild(a);
  // Hide it once the host mounts the app iframe (robot picked).
  const sync = () => (a.style.display = document.querySelector("iframe") ? "none" : "");
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
}
