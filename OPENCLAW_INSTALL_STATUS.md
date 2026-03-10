# Install OpenClaw Locally With Gmail + iMessage Verification

Status date: 2026-03-10 (America/Los_Angeles)

## Summary
Goal: install OpenClaw on this Apple Silicon Mac and verify a real workflow (inbound Gmail trigger + outbound iMessage), with Playwright smoke coverage.

Notes:
- The plan was implemented from source checkout.
- For Gmail ingestion, I used OpenClaw's built-in Gmail + `gog` path instead of adding a new custom extension, because the repo already includes this integration path.

## Implementation Changes Status

### 1) Prepare GitHub and local toolchain
- [x] Verify Apple `git` works
- [ ] Configure `git config --global user.name`
- [ ] Configure `git config --global user.email`
- [x] Install GitHub CLI (`gh`)
- [ ] Log in with `gh auth login`
- [x] Install Node (`node@22`)
- [x] Install `pnpm`
- [x] Install Playwright and Chromium browser assets

### 2) Clone and build OpenClaw locally
- [x] Clone `https://github.com/openclaw/openclaw.git` to `~/Documents/openclaw`
- [x] Run `pnpm install`
- [x] Run `pnpm ui:build`
- [x] Run `pnpm build`
- [x] Confirm local CLI runs from repo (`OpenClaw 2026.3.9`)

### 3) Run OpenClaw onboarding for local gateway
- [x] Initialize local OpenClaw state/config (`~/.openclaw/openclaw.json`)
- [x] Configure local gateway mode
- [x] Install LaunchAgent daemon (`ai.openclaw.gateway`)
- [ ] Complete model/provider auth
- [x] Run doctor checks (no blocking install issues; only missing provider auth and optional setup)

### 4) Gmail integration for email workflow
- [x] Install `gogcli`
- [x] Install Google Cloud CLI (`gcloud`)
- [x] Create `~/.openclaw/credentials` directory with secure permissions
- [ ] Provide OAuth client JSON for `gog` (`credentials.json`)
- [ ] Run `gog auth add ...` for Gmail account
- [ ] Configure Gmail API + Pub/Sub in Google Cloud project
- [ ] Run `openclaw webhooks gmail setup ...`
- [ ] Confirm inbound Gmail event reaches OpenClaw
- [x] Send outbound test iMessages to `858-280-1616` and `914-645-9664`

### 5) Playwright smoke path
- [x] Install Chromium via Playwright
- [x] Verify gateway/UI reachable (`http://127.0.0.1:18789`)
- [x] Capture smoke screenshot (`/tmp/openclaw-control.png`)
- [x] Install and wire Playwright MCP
  - Installed `@playwright/mcp` globally
  - Wired in Codex config (`~/.codex/config.toml`, `mcp_servers.playwright`)

## Verification Workflow Status
- [ ] Step 1: Send inbound email to connected Gmail inbox (not ready yet)
- [ ] Step 2: Gmail Pub/Sub triggers OpenClaw (not configured yet)
- [x] Step 3: Send outbound iMessage to `858-280-1616` and `914-645-9664` (sent via AppleScript)
- [ ] Step 4: Confirm same-thread follow-up behavior in iMessage (blocked by steps above)
- [ ] Step 5: Resilience check after restart/reboot (blocked by steps above)
- [x] Step 6: Playwright browser smoke check

## Next Steps (to finish end-to-end)
1. Provide Google OAuth client JSON and place it at:
   - `/Users/kelly/Library/Application Support/gogcli/credentials.json`
2. Authenticate Gmail account for `gog`:
   - `gog auth add yuzhanyuan1995@gmail.com --services gmail`
3. Log into Google Cloud and choose project:
   - `gcloud auth login`
   - `gcloud config set project <YOUR_PROJECT_ID>`
4. Configure Gmail Pub/Sub hook in OpenClaw:
   - `cd ~/Documents/openclaw`
   - `node dist/entry.js webhooks gmail setup --account yuzhanyuan1995@gmail.com --project <YOUR_PROJECT_ID> --tailscale off`
5. Confirm verification iMessages:
   - Verify both conversations (`858-280-1616`, `914-645-9664`) received the outbound test message
6. Optional but recommended cleanup:
   - Set git identity (`git config --global user.name`, `git config --global user.email`)
   - Log into GitHub CLI (`gh auth login`)
   - Install/login Tailscale if you want a remote/public push endpoint path
