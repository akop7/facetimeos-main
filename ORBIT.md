# Orbit meeting assistant

Open **People → Orbit AI**. The host can grant access to any current participant or respond to their request. Once approved, each person starts their own session and can use it without further approvals. The host can revoke access but cannot read another person's notes through Orbit.

Use **Add note**, **Ask Orbit** and **Summarize** for private work. **Finish Orbit** creates personal minutes. Download your notes before leaving. Closing the panel, muting or leaving stops your transcription. Only the consenting participant's own microphone and typed notes supply context.

## Data flow

- Each participant opts in separately. The browser reads only their local microphone. Muting stops transcription and unmuting requires another opt-in. An AudioWorklet sends 16 kHz mono PCM in 100 ms frames over Socket.IO.
- The signaling server checks current room membership. The local FastAPI service runs Vosk on each stream. Attribution uses meeting display names, not verified identities. English recognition can miss names, overlapping speech and words cut off when stopping. Review before relying on assignments.
- The server checks the socket identity against the active roster and stores each person's state separately. Only that socket receives their transcript and results. A host can see access requests and grants.
- Private sessions use temporary server memory. They do not use the earlier shared S3 archive. Previous reports expire under their existing seven-day lifecycle. Amazon Nova Micro receives the last 20,000 characters of context. Review generated minutes for mistakes.

## Operations

The Node service uses the local websocket at /speech and POST /analyze on loopback port 8011. The Python service runs under systemd as orbit. The deployment script in server/orbit assumes Amazon Linux 2023, Node 22, a meeting user and an existing meeting service.  Deployment of the server is separate from Amplify.

The instance role needs bedrock:InvokeModel for the EU Nova Micro inference profile and its foundation model, with no S3 permission required for private sessions. It needs no microphone access or AWS Transcribe permission.

Limits per server process include four concurrent speech streams, 15 minutes per opt-in, a shared daily allowance of 3,600 streaming seconds including 15 seconds per start, 100 daily analysis requests and 400 transcript entries per meeting. These counters reset on restart and are not billing guarantees. The room link controls access. Avoid sensitive discussions until workspace authentication is enabled.
