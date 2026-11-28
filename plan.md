# Hụnụ plan

"Hụnụ" is Igbo for "see and hear". Tagline: "See the signs, hear the words."

## What we are building (v0)

A browser app, deployed as a Hugging Face Space (`sdk: static`), that helps a
Deaf person and a hearing person talk through a Reachy Mini robot:

1. Live captions of what the hearing person says (robot mic), in big text.
2. The head turns toward whoever is speaking (mic array direction of arrival).
3. Recognition of about 10 sign phrases the user teaches live (teach mode),
   with "I understood: PHRASE" and ✓ / ✗ confirmation. ✓ speaks the phrase.
4. Antennas show whose turn it is.
5. Fallback mode with the laptop webcam and mic when no robot is connected.

It recognizes taught phrases only. Full sign language translation is future work.

## Technical approach

- Structure follows `ts/APP_CREATION_GUIDE.md` (bundled Vite path, §11.1):
  `index.html` + `src/dispatch.js` (host shell vs embed) + `src/main.js`
  (the app, in the guide's "embed" role) + `public/icon.svg` + README front matter.
- Plain JavaScript ES modules, no framework. Vite is used because the app has
  more than 10 modules and npm deps beyond the SDK (guide §11.5 "When to graduate").
- SDK pinned to `@pollen-robotics/reachy-mini-sdk@1.15.1`, the latest stable
  release and the one the `emotions` and `telepresence` reference apps pin.
- Hands: MediaPipe Tasks Vision `HandLandmarker` (optional `PoseLandmarker`).
- Speech to text (M2 decision): Chrome's default SpeechRecognition sends audio
  to Google, which would break the privacy promise. So "Auto" uses Chrome
  on-device recognition (`processLocally`, Chrome 139+) on the mic track, else
  Whisper tiny.en in a Web Worker (WebGPU fp32, or WASM q8). Google cloud
  recognition is an explicit opt-in and the page says audio goes to Google.
- Text to speech: `speechSynthesis` (stretch: kokoro-js through the robot speaker).
- Signs: features, resampling, DTW, k-NN (k=3) with rejection, as pure
  functions in `src/signs/`, unit tested with vitest.
- Webcam fallback: `?webcam=1` boots the app without the host shell, using
  `getUserMedia` for camera and mic.

## Milestones

M0 scaffold, M1 video + fallback, M2 captions, M3 turn to speaker + antennas,
M4 teach + recognize, M5 confirm + speak, M6 polish + deploy + README.
Stop after each one for a "go".

## Open questions

- Robot type (Lite or Wireless)? Answer:
- HF username / Space name for deploy (default `<you>/hunu`)? Answer:
- Sign language used for testing (e.g. ASL, BSL, Nigerian SL)? Only affects
  README wording. Answer:
