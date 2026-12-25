# Orbit AI | Interview demo

[Start a meeting](https://main.d1cs2d8yko93xs.amplifyapp.com/). Use headphones and sample material you can share.

1. Open Orbit AI at the top left. Guests request access once. The host can grant or revoke access in People. Start private Orbit.
2. Add “Mira will demo the checkout flow on Friday” as a note. Ask “Who owns the demo?” and compare the timestamp with the transcript.
3. Unmute, allow English transcription and enable “Hey Orbit”. Say “Hey Orbit, who owns the demo?” Try “Hey Orbit stop” or click Stop. Recognition waits for a speech boundary. Closing Orbit stops transcription.
4. In Memory, unlock a passkey workspace and save a short checklist about checkout. Draw the checkout flow on the whiteboard, select Whiteboard in Orbit and inspect the preview. Enable Memory for this question and ask “Which checkout steps from the checklist are missing?” Expand the excerpts to check the answer.
5. Try Screen snapshot with a sample tab. Capture stops after one frame. Discard it or explicitly send it. Save or download notes before leaving.

## How it works

Amplify serves the Next.js export. Socket.IO on EC2 checks membership and host grants. A random server-side channel binds the passkey session to a socket. Replies go to the requesting socket. Meeting media travels over WebRTC. Opt-in microphone audio also goes to Vosk in Stockholm. Wake detection runs on finalized English text, so it requires transcription. Polly in Ireland reads the first 1,000 characters of a selected or voice-triggered reply. Playback is local and can still leak through speakers or shared system audio.

The local FastAPI service combines a previewed JPEG and a question with up to five optional, owner-filtered excerpts. Retrieval uses Titan embeddings, BM25, reciprocal rank fusion and reranking. Nova Lite processes the image in the EU. Nova Micro handles text questions. The live endpoint does not archive images or MP3s. Saved Memory sources persist in SQLite until removed. Model citations still need human review.

## Operations and limits

- One EC2 instance runs Node and one Uvicorn worker. Blocking inference runs in a thread pool. Memory and live requests share two slots. SQLite transactions reserve 40 vision attempts and 20,000 Polly characters per UTC day across all rooms, including failed calls. These limits do not cap the entire AWS bill.
- Inspect the orbit systemd journal for orbit_live events with action, status and milliseconds. Amplify checks gateway and Python syntax before building. Backend updates require a separate idle deployment. Stop cancels local playback and discards late results. An AWS request already submitted can still be billed.
- An idle-instance loopback check with four clients and 40 synthetic locked-workspace requests returned 40 rejections (locked or busy), p50 4.91 ms and p95 16.21 ms. Single successful service samples took 243 ms for a short Polly reply and 493 ms for a solid-color Nova Lite image. These measurements exclude browser and internet latency. Meeting capacity remains unmeasured.
- A single instance keeps session ownership simple. Horizontal scaling would require shared session coordination, persistent storage and distributed quotas. No Redis deployment is needed for the current single worker.

## Résumé bullet

Built a private WebRTC meeting assistant with FastAPI, Socket.IO and AWS Bedrock, combining passkey-protected hybrid retrieval, whiteboard analysis, voice commands and interruptible Amazon Polly playback.
