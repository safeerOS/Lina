# OpenLine

**Your Android phone's SIM, as a voice API.** OpenLine is an open-source, self-hosted alternative
to Twilio Voice: an Android phone places and answers real phone calls on its SIM, and your code or
AI voice agent controls them over REST and talks through WebSockets.

**[Documentation](https://manohar-k-reddy.github.io/openline/)** ·
[Quickstart](https://manohar-k-reddy.github.io/openline/start/quickstart/) ·
[Connect an AI agent](https://manohar-k-reddy.github.io/openline/guides/agent-streams/) ·
[API reference](https://manohar-k-reddy.github.io/openline/api/) ·
[llms.txt](https://manohar-k-reddy.github.io/openline/llms.txt)

[![OpenLine in 30 seconds (video)](docs-site/public/media/openline-explainer-thumb.jpg)](https://manohar-k-reddy.github.io/openline/media/openline-explainer.mp4)

```bash
curl -X POST https://<server-address>:8787/v1/calls \
  -H "Authorization: Bearer $OPENLINE_KEY" -H "content-type: application/json" \
  -d '{"deviceId":"phone-7f3a91c2","to":"+99955501001",
       "stream":{"url":"wss://localhost:9443/ws","format":"twilio"}}'
```

The phone dials. When the call is answered, OpenLine connects it to your agent's WebSocket and
streams the conversation both ways. Your agent hangs up by closing the socket. In this fork the
server, the agent stream and webhooks are accepted only on localhost or a private home-network
address (`server/src/lan.ts`, `server/src/schemas.ts`).

> **This is the Safeer fork.** The phone app is **Lina** (`si.safeer.lina`): call takeover plus the
> Lina assistant in one app. What works, what is switched off and what is still unverified is listed
> in [Status in this fork](#status-in-this-fork). Links to the documentation site and releases below
> point to the upstream OpenLine project and describe upstream behaviour.

## Features

- **Calls API:** place, answer, reject, hang up, hold and send DTMF with plain HTTP requests.
  Every call, event and transcript is stored and queryable.
- **AI agents on real calls:** the server streams calls to your agent's WebSocket as raw 16 kHz
  PCM or in Twilio Media Streams format, so Pipecat and other Twilio-ready agents work as they are.
  Outgoing and incoming calls.
- **Webhooks:** signed (HMAC-SHA256) call events with retries and a delivery log.
- **Receptionist:** the server's built-in Gemini agent is **switched off** in this fork; incoming
  calls go to Lina instead (on the computer, or Gemini Live on the phone - see the status table).
- **Phone without root:** the phone routes the call and call audio goes through an ADB shell on the
  phone (wireless debugging). Whether the handset stays silent depends on the phone maker.
- **Console:** sign in, pair phones by QR code, watch phone health, test calls from the browser,
  manage API keys and settings.
- **Self-hosted:** one Node.js process and one SQLite file, always over TLS, listening only on
  127.0.0.1 or a private home-network address. Public exposure (tunnels, `0.0.0.0`) is refused.

## How it works

```text
 Caller ── mobile network ── Android phone (OpenLine app)
                                   │  WebSocket: commands, events, call audio
                                   ▼
                            OpenLine server ── webhooks ──▶ your backend
                                   │
                    REST + WebSocket
                                   ▼
                  your code / AI agent (Pipecat, LiveKit worker, custom)
```

## Quick start

Needs Node.js 22.13+ and an Android 11+ phone with a SIM.

```bash
# from a checkout of this repository
cd openline/server
cp .env.example .env          # set HTTP_GATEWAY_API_KEY to a long random string
npm ci && npm run build && npm start
```

On Windows, double-click `run-server.bat` instead. Then:

1. Open `https://localhost:8787/` (self-signed certificate; the app pins its SHA-256 fingerprint)
   and create your account.
2. Keep the server on localhost or a private home-network address (`HOST`); public addresses are
   refused.
3. Install the Lina app on the phone, open **Connection** in the console and scan the QR code with
   the app.
4. Create an API key in **Settings** and place a call.

The [Quickstart](https://manohar-k-reddy.github.io/openline/start/quickstart/) walks through every
step.

## Repository

| Folder | What's in it |
|---|---|
| [`server/`](server/) | Node.js + TypeScript server: REST API, WebSockets, console, SQLite |
| [`android/`](android/) | The OpenLine Android app (Kotlin) |
| [`docs-site/`](docs-site/) | Documentation site (Astro Starlight), API spec, llms.txt |
| [`simulator/`](simulator/) | Mock phone, media client and an example echo agent |
| [`docs/notes/`](docs/notes/) | Historical development notes |

## Status in this fork

Checked against the code on 30. 11. 2026. "Tested" means automated tests in this repository; no
item below has been verified with real carrier calls in this fork (real calls stay disabled until an
independent review is clean).

**Works (server, automated tests)**

| Feature | Where |
|---|---|
| Calls API: place, answer, reject, hang up, hold, DTMF | `server/src/app.ts`, `server/tests/server.test.ts` |
| Call stream to an agent (raw 16 kHz PCM or Twilio format), private address only | `server/src/stream/`, `server/tests/stream.test.ts` |
| Signed webhooks with retries (https on a private address only) | `server/src/events.ts`, `server/tests/server.test.ts` |
| Console and QR pairing | `server/src/app.ts`, `server/src/pairing.ts`, `server/tests/pairing.test.ts` |

**Implemented but switched off**

| Feature | Why / where |
|---|---|
| Built-in Gemini agent on the server | `AgentManager.configured` is always `false` and take-over throws; `POST /v1/calls/:id/agent` answers 409 (`server/src/agent/agent-manager.ts`). A stored Gemini key is not used. |
| Incoming calls to Lina on the computer | Off until `LINA_STREAM_TOKEN` and `LINA_CERT_SHA256` are set. Only numbers on `LINA_ALLOWLIST` are taken (empty list: none); `LINA_ALLOWLIST_MODE=off` takes every incoming call except emergency numbers (`server/src/index.ts`, `server/src/lina.ts`). |

**In development (code and unit tests, not verified on a device)**

| Feature | Where |
|---|---|
| Receptionist on the phone (Gemini Live, used when the computer is not connected; needs a Gemini key or Google sign-in) | `android/app/.../telecom/SamostojnaPripravljenost.kt`, `android/samostojna/.../live/` |
| Lina assistant (chat with Lina on the computer), inner circle, relay (Global Link), key sync, receptionist health, in-app updates | `android/app/.../asistent/`, `android/podpis/`, `android/app/.../shell/TajnicaZdravje.kt` |
| AI disclosure in the first sentence of every call | prompt rule in `android/samostojna/.../ImeTozilnik.kt`; spoken by the model, so it still needs a real-call check |

**Depends on the phone**

| Feature | Condition |
|---|---|
| Call audio | Android 11+, wireless debugging enabled and the ADB key paired (`android/app/.../audio/CallAudioBridge.kt`) |
| Silent handset | Phone maker: where the phone does not report `AUDIO_PROCESSING`, audio starts only when the call is active (`GatewayInCallService.kt`) |
| Taking calls at all | Lina must be the default phone app, and the SIM line must be chosen (or be the only active one) |

Not included: SMS, conferencing, TwiML-style call flows. Call recording is not planned: Lina never
records call audio and deletes old audio captures at start-up (`PosnetkiZvoka.kt`).

## Responsible use

You're responsible for the calls you place. Follow local laws on automated calls, telling people
they're talking to an AI, and recording consent.

## License

[MIT](LICENSE)
