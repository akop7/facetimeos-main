# FaceTimeOS · WebRTC meetings with Orbit AI

[Open FaceTimeOS](https://main.d1cs2d8yko93xs.amplifyapp.com/) · [Orbit demo, architecture and performance notes](ORBIT.md)

> **AWS Builder Hackathon Submission — "Ship it" Track**  
> A high-performance, real-time collaborative video conferencing operating system featuring WebRTC peer-to-peer audio/video streaming, persistent collaborative workspaces (code editor, canvas, shared notes), and a resilient, cloud-native AWS backend.

---

## 🏗️ AWS Cloud Architecture

Browsers exchange WebRTC media directly. CloudFront routes signaling to Node on EC2. Orbit processes a separate opt-in microphone stream on that instance. The App Runner deployment instructions below describe an alternative signaling setup and omit the local AI service.

### Architecture Overview Diagram

```mermaid
flowchart TB
    Host["Host browser"] <-->|WebRTC audio, video and screen sharing| Guest["Guest browser"]
    Host -->|Load app| UI
    Guest -->|Load app| UI
    Host <-->|HTTPS and WSS| Edge
    Guest <-->|HTTPS and WSS| Edge

    subgraph AWS["FaceTimeOS on AWS"]
        UI["Amplify Hosting<br/>Next.js static export"]
        Edge["CloudFront<br/>Meeting API and Socket.IO"]
        subgraph EC2["EC2 · Stockholm"]
            Gateway["Node.js<br/>Signaling, membership and Orbit access"]
            Assistant["Orbit · FastAPI<br/>Private requests and usage limits"]
            Speech["Vosk<br/>Opt-in English transcription"]
            Library[("SQLite<br/>Passkey-protected sources and usage")]
            Dev["LangGraph and MCP<br/>Code analysis"]
            Gateway <-->|Loopback HTTP and WebSocket| Assistant
            Assistant <-->|Microphone stream and transcript| Speech
            Assistant <-->|Private retrieval| Library
            Assistant <-->|Selected code| Dev
        end
        Edge <--> Gateway
        Gateway <-->|Room state| Rooms[("DynamoDB<br/>facetimeos-rooms")]
        subgraph AI["Amazon Bedrock · EU"]
            Micro["Nova Micro<br/>Chat and minutes"]
            Lite["Nova Lite<br/>Image questions"]
            Titan["Titan Text Embeddings V2<br/>Semantic search"]
        end
        Assistant <-->|Text and meeting context| Micro
        Assistant <-->|Approved frame and optional excerpts| Lite
        Assistant <-->|Text and vectors| Titan
        Assistant <-->|Answer text and MP3| Polly["Amazon Polly · Ireland"]
    end
```

### Text overview

```text
Browser <-------- WebRTC media --------> Browser
  ├── Amplify                         Web application
  └── CloudFront → Node.js on EC2      Meeting API and signaling
                     ├── DynamoDB     Room state
                     └── Orbit        Private FastAPI service
                          ├── Vosk    Opt-in transcription
                          ├── SQLite  Memory and usage counters
                          ├── MCP     Code tools coordinated by LangGraph
                          ├── Bedrock Nova Micro, Nova Lite and Titan
                          └── Polly   Spoken answers
```

### How Orbit handles meeting data

- The host grants Orbit access per participant. The gateway returns answers to the requesting socket. Each participant decides whether to transcribe their own microphone.
- The browser previews a single screen or whiteboard image before submission. Searching saved sources alongside an image requires a separate selection and an unlocked workspace.
- Orbit ranks excerpts using BM25 and Titan embeddings. Nova Lite can compare those excerpts with the image. Polly playback happens in the requesting browser.
- Amplify builds the web client. The Node.js and Python services deploy separately. See the [Orbit guide](ORBIT.md) for limits, data handling and an interview demo.

---

## 📋 Environment Variables Reference

### Backend Server (`server/`)

| Variable | Description | Default | Required in Production |
| :--- | :--- | :--- | :--- |
| `DYNAMODB_TABLE_NAME` | DynamoDB table name for room lifecycle | `facetimeos-rooms` | No (defaults applied) |
| `AWS_REGION` | AWS Region for AWS SDK calls | `us-east-1` | Yes |
| `AWS_ACCESS_KEY_ID` | AWS Access Key (if not using IAM roles) | *None* | Required for local dev against AWS |
| `AWS_SECRET_ACCESS_KEY` | AWS Secret Key (if not using IAM roles) | *None* | Required for local dev against AWS |
| `PORT` | Listening port for Express / Socket.io | `3001` | No |
| `JWT_SECRET` | Secret key for signing host and session JWTs | *Random (dev)* | **Yes (>= 32 chars)** |
| `CLIENT_ORIGIN` | Comma-separated allowlist of client origins | `null` (reflects) | **Yes** (e.g. Amplify URL) |
| `DYNAMODB_ENDPOINT` | Optional custom endpoint (e.g. LocalStack) | *None* | No |

### Frontend Client (`client/`)

| Variable | Description | Default |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SIGNALING_URL` | Public signaling URL through CloudFront | `http://localhost:3001` |

---

## Alternative App Runner setup

This historical setup covers the web client and signaling only. The live EC2 deployment also runs Orbit as a separate local service.

### Step 1: Create Amazon DynamoDB Table

You can create the table using the AWS CLI or the AWS Management Console:

```bash
aws dynamodb create-table \
    --table-name facetimeos-rooms \
    --attribute-definitions AttributeName=roomId,AttributeType=S \
    --key-schema AttributeName=roomId,KeyType=HASH \
    --billing-mode PAY_PER_REQUEST \
    --region us-east-1

# Enable Time-to-Live (TTL) on the 'ttl' attribute
aws dynamodb update-time-to-live \
    --table-name facetimeos-rooms \
    --time-to-live-specification "Enabled=true, AttributeName=ttl" \
    --region us-east-1
```

### Step 2: Deploy Signaling Backend to AWS App Runner

1. Open the **AWS App Runner Console** and select **Create service**.
2. **Source**: Choose **Source code repository** (link this GitHub repo) or push the image built from [`server/Dockerfile`](server/Dockerfile) to **Amazon ECR**.
3. **Build settings** (if building from source):
   - Runtime: `Nodejs 22` (or use Container / Dockerfile mode with context `server/`)
   - Build command: `npm ci --omit=dev`
   - Start command: `node src/index.js`
   - Port: `3001`
4. **Environment Variables**:
   - `NODE_ENV`: `production`
   - `DYNAMODB_TABLE_NAME`: `facetimeos-rooms`
   - `AWS_REGION`: `us-east-1`
   - `JWT_SECRET`: `<generated-32-char-random-secret>`
   - `CLIENT_ORIGIN`: `https://main.<app-id>.amplifyapp.com` (your Amplify domain)
5. **Security / Instance Role**:
   - Attach an IAM role with the following DynamoDB policy:
     ```json
     {
       "Version": "2012-10-17",
       "Statement": [
         {
           "Effect": "Allow",
           "Action": [
             "dynamodb:PutItem",
             "dynamodb:GetItem",
             "dynamodb:UpdateItem",
             "dynamodb:DeleteItem"
           ],
           "Resource": "arn:aws:dynamodb:*:*:table/facetimeos-rooms"
         }
       ]
     }
     ```
6. **Health Check**:
   - Protocol: `HTTP`
   - Path: `/health`
   - Interval: `10` seconds, Timeout: `5` seconds
7. Note down the deployed App Runner Service URL (e.g., `https://xxxxxx.us-east-1.awsapprunner.com`).

### Step 3: Deploy Frontend to AWS Amplify Hosting

1. Open the **AWS Amplify Console** and click **Host web app**.
2. Connect your Git repository.
3. Amplify automatically detects [`amplify.yml`](amplify.yml) at the root of the repository.
4. Under **Environment Variables**, add:
   - `NEXT_PUBLIC_SIGNALING_URL`: `https://xxxxxx.us-east-1.awsapprunner.com` (your App Runner URL)
5. Click **Save and Deploy**.
6. Once deployed, open your Amplify URL (e.g., `https://main.xxxxxx.amplifyapp.com`), create a room, and begin your call!

---

## 💻 Local Development & Offline Testing

FaceTimeOS features built-in fallback logic so that developers can test the entire stack locally without requiring active AWS accounts:

```bash
# 1. Start the backend signaling server
cd server
npm install
npm run dev

# 2. In another terminal, start the Next.js client
cd client
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The server detects when DynamoDB is offline and automatically activates the in-memory fallback room manager, providing a zero-friction development experience.

---

## 🧪 Testing

Run backend tests (including the DynamoDB room manager test suite):

```bash
cd server
npm test
```

All room manager tests verify:
- Meeting room creation (`createRoom`)
- Room state lookups (`getRoom`)
- Participant presence tracking (`updateParticipantState`)
- Room lifecycle termination (`closeRoom`)
- Automatic degradation to in-memory fallback on network or credential faults

---

## 📜 License

MIT License. Built for the AWS Builder Hackathon 2026.
