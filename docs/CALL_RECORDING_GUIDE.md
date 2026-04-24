# Call Recording / Test Video Guide

The assignment asks for at least 3 sample call recordings or test videos.

## Option A: Browser WebRTC call recordings (recommended)
1. Start app and open `http://localhost:3000`.
2. Click `Call AI Agent` and allow microphone access.
3. Complete three scenarios live in voice mode:
- New booking
- Reschedule
- Urgent escalation
4. Record with Loom/OBS or browser screen recorder.

## Option B: Screen-record WebRTC browser call
1. Start app (`npm run dev`) and open `http://localhost:3000`.
2. Click `Initialize Device` then `Call AI Agent`.
3. Speak live with the AI agent and complete target scenarios.
4. End call and show saved records in dashboard.
5. Record this flow with Loom/OBS.

## Option C: Screen-record simulation dashboard
1. Start local server and open dashboard (`http://localhost:3000`).
2. Use the simulation panel to run scenario turns.
3. Record your screen with Loom/OBS.

## Suggested recording set
1. New patient booking with service + date capture.
2. Existing patient reschedule flow.
3. Severe tooth pain urgent case triggering escalation.

## What to show in each video
- Caller utterance (or transcript input)
- Agent response quality
- Saved record in dashboard/API
- Escalation row for urgent/human-required cases
