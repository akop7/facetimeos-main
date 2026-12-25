#!/bin/bash
set -euo pipefail
cd /home/meeting
dnf install -y python3.11 python3.11-pip libatomic
runuser -u meeting -- python3.11 -m venv .orbit-env
runuser -u meeting -- .orbit-env/bin/pip install -q fastapi uvicorn boto3 websockets vosk==0.3.45 'webauthn>=2.5,<3' 'pypdf>=6,<8' langgraph==1.3.6 mcp==1.30.0
if [ ! -d vosk-model-small-en-us-0.15 ]; then
  runuser -u meeting -- curl -fsSL https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip -o vosk.zip
  echo '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498  vosk.zip' | sha256sum -c -
  runuser -u meeting -- .orbit-env/bin/python -m zipfile -e vosk.zip .
fi
runuser -u meeting -- npm-22 install --omit=dev --no-audit --no-fund --ignore-scripts
cat >/etc/systemd/system/orbit.service <<'UNIT'
[Unit]
After=network-online.target
[Service]
User=meeting
WorkingDirectory=/home/meeting
Environment=REPORT_BUCKET=facetimeos-orbit-379755567794-eu-north-1
ExecStart=/home/meeting/.orbit-env/bin/uvicorn orbit.app:app --host 127.0.0.1 --port 8011 --no-access-log
NoNewPrivileges=true
Restart=on-failure
RestartSec=4
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable orbit
systemctl restart orbit
sleep 4
curl -fsS http://localhost:8011/analyze -H 'Content-Type: application/json' -d '{"room":"00000000-0000-4000-8000-000000000001","lines":["10:00 Demo: We agreed on blue. Sam will send the design by Friday."],"finish":true}'
systemctl restart meeting
sleep 4
curl -fsS http://localhost:3001/rtc/health
