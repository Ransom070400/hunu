---
title: Hụnụ
emoji: 🤟
colorFrom: yellow
colorTo: red
sdk: static
app_build_command: npm ci && npm run build
app_file: dist/index.html
pinned: false
hf_oauth: true
hf_oauth_expiration_minutes: 43200
short_description: Live captions and taught sign phrases for Reachy Mini
tags:
  - reachy_mini
  - reachy_mini_js_app
---

# Hụnụ

"Hụnụ" is Igbo for "see and hear". **See the signs, hear the words.**

A two-way interpreter helper for Reachy Mini: live captions of speech for a Deaf
person, and recognition of sign phrases that you teach it, spoken aloud for a
hearing person. It recognizes taught phrases only; full sign language
translation is future work.

Work in progress. Full usage, limits and privacy notes come with v0.

## Local dev

```bash
npm install
cp .env.example .env.local   # add your HF token + username
npm run dev                  # http://localhost:5173
```

- `http://localhost:5173/`: host shell (sign in, pick a robot).
- `http://localhost:5173/?webcam=1`: no robot, uses this device's camera and mic.
