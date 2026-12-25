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

## Meeting sessions

Open **People → Orbit AI**. The host can grant access to any current participant or respond to their request. Once approved, each person starts their own session and can use it without further approvals. The host can revoke access but cannot read another person's notes through Orbit.

Use **Add note**, **Ask Orbit** and **Summarize** for private work. **Finish Orbit** creates personal minutes. Download your notes before leaving. Closing the panel, muting or leaving stops your transcription. Meeting transcripts use only the consenting participant's own microphone and typed notes.

## Data flow

- Each participant opts in separately. The browser reads only their local microphone. Muting stops transcription and unmuting requires another opt-in. An AudioWorklet sends 16 kHz mono PCM in 100 ms frames over Socket.IO.
- The signaling server checks current room membership. The local FastAPI service runs Vosk on each stream. Attribution uses meeting display names, not verified identities. English recognition can miss names, overlapping speech and words cut off when stopping. Review before relying on assignments.
- The server checks the socket identity against the active roster and stores each person's state separately. Only that socket receives their transcript and results. A host can see access requests and grants.
- Private sessions use temporary server memory. They do not use the earlier shared S3 archive. Previous reports expire under their existing seven-day lifecycle. Amazon Nova Micro receives the last 20,000 characters of context. Review generated minutes for mistakes.

## Developer tools

Under **Orbit AI → Developer**, select the shared editor or browse a public GitHub repository. Select up to five files from its default branch. The browser reads GitHub without credentials and fetches the selected blobs by SHA. Unauthenticated GitHub rate limits apply. The browser sends selected source and the question to the meeting server. Including the last 20 private transcript lines is optional.

LangGraph coordinates a local MCP reader over stdio, retrieval and a Nova Micro tool call. The MCP tools extract Python AST definitions, declaration hints for other languages and line ranges. For 6–40 passages the service ranks excerpts using Titan vectors and BM25. Smaller selections, highly fragmented files and editor replacements use full context. This is per-request retrieval, with no persistent repository index. References show which sections informed the answer.

**Review code** supports optional automatic reviews of edits after four seconds of inactivity, limited to once per minute. It consumes the shared Orbit budget. Close Developer to disable it. **Suggest an edit** previews a whole-file replacement up to 6,000 input characters. The room must grant edit rights and the original must still match. Generated code is never executed automatically. **Map architecture** previews a diagram before adding shapes to the shared board. **Write documentation** exports Markdown. **Draft GitHub issue** opens an editable GitHub form after review. Opening the link sends the title and body to GitHub in the URL. Remove confidential details first. Final submission is in GitHub.

## Operations

### Personal memory

In an approved Orbit session, expand **Memory → Create a workspace**. Give the workspace a name and create a discoverable passkey on the production Amplify domain. On later visits choose **Unlock with passkey**. Use a synced passkey or keep access to the authenticator. A workspace name cannot recover a lost key. Creating a second key here creates a separate workspace. The passkey authenticates the library, not admission to a meeting.

Save a snapshot of your own finalized transcript lines, or import a searchable PDF, Markdown or plain text file. The import limit is 1 MiB, 30 PDF pages, 30,000 characters and 60 chunks. Scanned pages require OCR elsewhere. Each library holds up to 40 sources. Use **Ask memory** for saved content, and **Ask Orbit** for the live session. Expand numbered references to inspect the source text. Document contents are untrusted, and citation numbers do not guarantee factual accuracy.

The server verifies passkeys against the configured production origin. The gateway binds a random channel to a live authorized socket and discards it on lock, disconnect or revocation. Unlock lasts up to 30 minutes. Library text and vector data persist separately from ephemeral room state in the meeting user's SQLite database on the instance. Keep copies of important originals. There is no managed backup, cross-instance replication or automatic expiration for this library. Deleting an entry removes it from future searches. Uploaded PDF bytes are parsed in a resource-limited process and are not archived. Text goes to Titan Text Embeddings V2 and selected excerpts go to Nova Micro for answers.

### Retrieval evaluation

Run `python -m orbit.evaluate` from the server folder in the Orbit environment with Titan invocation rights. Five synthetic sources and five questions exercise exact and paraphrased queries. The script reports the rank of each labeled source, top-one accuracy and recall at three. It makes ten embedding calls. This small benchmark measures retrieval only.

The Node service uses the local websocket at /speech and POST /analyze on loopback port 8011. The Python service runs under systemd as orbit. The deployment script in server/orbit assumes Amazon Linux 2023, Node 22, a meeting user and an existing meeting service.  Deployment of the server is separate from Amplify.

The instance role needs bedrock:InvokeModel for the EU Nova Micro and Lite profiles and their destination models, Titan Text Embeddings V2 for retrieval and polly:SynthesizeSpeech in Ireland for playback. Private sessions require neither S3 nor AWS Transcribe. The gateway calls POST /live over loopback for speech synthesis and image questions.

Limits per server process include four concurrent speech streams, 15 minutes per opt-in, a shared daily allowance of 3,600 streaming seconds including 15 seconds per start, 100 daily analysis requests and 400 transcript entries per meeting. These counters reset on restart and are not billing guarantees. The room link controls access. Avoid sensitive discussions until workspace authentication is enabled.
