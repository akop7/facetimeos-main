# Orbit meeting assistant

Open **People → Orbit AI**. The host can grant access to any current participant or respond to their request. Once approved, each person starts their own session and can use it without further approvals. The host can revoke access but cannot read another person's notes through Orbit.

Use **Add note**, **Ask Orbit** and **Summarize** for private work. **Finish Orbit** creates personal minutes. Download your notes before leaving. Closing the panel, muting or leaving stops your transcription. Only the consenting participant's own microphone and typed notes supply context.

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

The instance role needs bedrock:InvokeModel for the EU Nova Micro inference profile and its foundation model, with no S3 permission required for private sessions. It needs no microphone access or AWS Transcribe permission.

Limits per server process include four concurrent speech streams, 15 minutes per opt-in, a shared daily allowance of 3,600 streaming seconds including 15 seconds per start, 100 daily analysis requests and 400 transcript entries per meeting. These counters reset on restart and are not billing guarantees. The room link controls access. Avoid sensitive discussions until workspace authentication is enabled.
