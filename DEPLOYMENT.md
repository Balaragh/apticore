# AptiCore Production Deployment Guide

This guide provides end-to-end instructions for deploying the **AptiCore** platform to production:

- **Frontend**: [Vercel](https://vercel.com) (React 19, Vite, TypeScript)
- **Backend**: [Render](https://render.com) (Node.js, Express, Socket.IO, TypeScript)
- **Database**: [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) (Managed Cloud Database)
- **Object Storage**: [Amazon S3](https://aws.amazon.com/s3) or S3-Compatible Storage (Cloudflare R2, MinIO, Wasabi)
- **Email Service**: [Resend](https://resend.com) or Custom SMTP (SendGrid, Postmark, AWS SES)

---

## 🏗️ Architecture & Deployment Overview

```text
                                  +-------------------------------------+
                                  |       Candidate / Interviewer       |
                                  |            Web Browser              |
                                  +-------------------------------------+
                                         |                       |
                           HTTPS Requests|                       | Socket.IO
                            (with Cookie)|                       | (WebSockets)
                                         v                       v
                   +---------------------------+   +---------------------------+
                   |          Vercel           |   |          Render           |
                   |      Frontend (SPA)       |   |       Backend (API)       |
                   |   https://app.example.com |   |   https://api.example.com |
                   +---------------------------+   +---------------------------+
                                                                 |
                                       +-------------------------+-------------------------+
                                       |                         |                         |
                                       v                         v                         v
                          +------------------------+ +------------------------+ +------------------------+
                          |     MongoDB Atlas      | |       Amazon S3        | |    Resend / SMTP       |
                          |  Encrypted DB Cluster  | |  Private Resume Bucket | | Transactional Emails   |
                          +------------------------+ +------------------------+ +------------------------+
```

---

## 1. Vercel Frontend Configuration

### Project Settings

- **Framework Preset**: `Vite`
- **Root Directory**: `./` (repository root)
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Install Command**: `npm install`
- **Routing**: Single Page Application rewrite rules are pre-configured in `vercel.json`:

  ```json
  {
    "framework": "vite",
    "buildCommand": "npm run build",
    "outputDirectory": "dist",
    "rewrites": [
      {
        "source": "/(.*)",
        "destination": "/index.html"
      }
    ]
  }
  ```

### Vercel Environment Variables

Configure these variables under **Vercel Project Settings > Environment Variables**:

| Variable Name | Required? | Allowed Environments | Description | How to Obtain / Configure |
| :--- | :---: | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | **Yes** | Production, Preview | Full base URL of your deployed Render backend ending in `/api`. Must use `https://`. Never use `localhost` in production. | Render Dashboard > Service Details URL. Example: `https://apticore-api.onrender.com/api` |
| `VITE_DEMO_MODE` | **Yes** | Production, Preview | Boolean string indicating whether demo session bypass is allowed. | Set strictly to `false`. Production builds enforce `false` regardless, but this ensures runtime consistency. |

> **SECURITY WARNING**:
>
> - All `VITE_*` variables are statically bundled into browser-accessible JavaScript.
> - **NEVER** add `MONGODB_URI`, `SESSION_SECRET`, `AWS_SECRET_ACCESS_KEY`, or `RESEND_API_KEY` to Vercel variables.

---

## 2. Render Backend Configuration

### Blueprint Deployment (Recommended)

A pre-configured [`render.yaml`](./render.yaml) is included in the repository root. You can deploy directly via **Render Dashboard > Blueprints > Connect Repository**.

### Manual Service Settings (Alternative)

- **Service Type**: `Web Service`
- **Environment**: `Node`
- **Root Directory**: `server`
- **Build Command**: `npm install && npm run build`
- **Start Command**: `npm start` (executes `node dist/server.js`)
- **Health Check Path**: `/api/health`
- **Auto-Deploy**: Enabled on `main` branch

### Render Environment Variables

Configure these variables under **Render Service > Environment**:

| Variable Name | Required? | Example Value | Description & Instructions |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | **Yes** | `production` | Enforces production security checks (rejects default secrets, ephemeral storage, and console email). |
| `PORT` | Auto | `10000` | Port for Express and Socket.IO. Automatically provided by Render. |
| `MONGODB_URI` | **Yes** | `mongodb+srv://user:pass@cluster0.abcde.mongodb.net/apticore?retryWrites=true&w=majority` | Production MongoDB Atlas connection string. Default localhost URI is strictly rejected at startup. |
| `FRONTEND_ORIGIN` | **Yes** | `https://app.example.com` | Exact frontend URL permitted by CORS. No trailing slashes. Wildcards (`*`) are prohibited because credentials/cookies are enabled. |
| `SESSION_SECRET` | **Yes** | *[64-character hex string]* | Random key of at least 32 characters for session signing. Generate via: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SESSION_COOKIE_NAME` | No | `apticore_session` | Name of the HttpOnly session cookie dispatched to users. |
| `SESSION_COOKIE_SAME_SITE` | No | `lax` | Use `lax` when frontend (`app.yourdomain.com`) and backend (`api.yourdomain.com`) share the same root domain; use `none` only if separate cross-site origins are required. |
| `SESSION_COOKIE_DOMAIN` | No | *(empty)* | Leave empty for host-only cookies bound strictly to the API hostname. |
| `SESSION_MAX_AGE_DAYS` | No | `7` | Session lifespan in days before expiration (default: 7). |
| `RESUME_STORAGE_PROVIDER` | **Yes** | `s3` | Must be `s3` in production. Local storage is prohibited because Render containers are ephemeral. |
| `AWS_REGION` | **Yes** | `us-east-1` | AWS region where the private resume S3 bucket is located. |
| `S3_BUCKET_NAME` | **Yes** | `apticore-resumes-prod` | Name of your private S3 bucket. |
| `AWS_ACCESS_KEY_ID` | **Yes** | `AKIA...` | IAM access key with permissions scoped to `arn:aws:s3:::<bucket>/resumes/*`. |
| `AWS_SECRET_ACCESS_KEY` | **Yes** | *[AWS Secret Key]* | IAM secret access key. |
| `S3_ENDPOINT` | No | *(Empty for standard AWS)* | Optional endpoint for S3-compatible alternatives (Cloudflare R2, MinIO, Wasabi). |
| `S3_FORCE_PATH_STYLE` | No | `false` | Set to `true` for MinIO or local S3 gateways requiring path-style URLs. |
| `EMAIL_PROVIDER` | **Yes** | `resend` (or `smtp`) | Must be `resend` or `smtp`. `console` delivery is prohibited in production. |
| `EMAIL_FROM` | **Yes** | `AptiCore Support <noreply@yourdomain.com>` | Verified sender address on a domain you own with SPF, DKIM, and DMARC configured for Gmail inbox delivery. |
| `APP_PUBLIC_URL` | No | `https://app.yourdomain.com` | Canonical frontend URL used inside verification & password-reset email links (defaults to first entry of `FRONTEND_ORIGIN`). |
| `RESEND_API_KEY` | If Resend | `re_...` | API key from [Resend API Keys](https://resend.com/api-keys). Required when `EMAIL_PROVIDER=resend`. |
| `SMTP_HOST` | If SMTP | `smtp.sendgrid.net` | Outgoing SMTP server hostname. Required when `EMAIL_PROVIDER=smtp`. |
| `SMTP_PORT` | If SMTP | `587` | Outgoing SMTP port (587 for TLS, 465 for SSL). |
| `SMTP_USER` | If SMTP | `apikey` | SMTP username. |
| `SMTP_PASS` | If SMTP | *[SMTP Password]* | SMTP password or API token. |
| `AI_PROVIDER` | No | `mock` | `mock` (no API key required) or `gemini`, `openai`, `groq`. |
| `AI_API_KEY` | If AI | *[AI Provider Key]* | Required only when `AI_PROVIDER` is set to `gemini`, `openai`, or `groq`. |
| `ICE_SERVERS_JSON` | No | `[{"urls":"stun:stun.l.google.com:19302"}]` | STUN/TURN servers for WebRTC peer-to-peer live video negotiation. |

---

## 3. Critical Production Architecture: Cookies & Custom Domains

### The Third-Party Cookie Problem

When the frontend is hosted on `*.vercel.app` (e.g., `https://apticore.vercel.app`) and the backend is on `*.onrender.com` (e.g., `https://apticore.onrender.com`):

- From the browser's perspective, these are **different registrable domains** (different eTLD+1).
- While the backend sends `SameSite=None; Secure`, modern privacy protections (**Safari Intelligent Tracking Prevention (ITP)**, **Chrome Third-Party Cookie Phaseout**, **Brave Shields**, and mobile browsers) **block third-party cookies by default**.
- **Symptom**: A user logs in, but on the next request or on page refresh, the browser refuses to send the cookie. The user appears logged out, and authenticated resume uploads fail.

### The Production Solution: Shared Custom Domain (Same-Site Subdomains)

To guarantee 100% reliable `HttpOnly` session cookies and Socket.IO WebSocket connections across Safari ITP, Chrome, Firefox ETP, Brave, and Edge without storing session tokens in JavaScript/localStorage or hardcoding Vercel proxy destinations:

1. **DNS Configuration (at your DNS registrar, e.g., Cloudflare / Namecheap / Route 53)**:
   - Point `app.yourdomain.com` (CNAME) -> Vercel target (`cname.vercel-dns.com`).
   - Point `api.yourdomain.com` (CNAME) -> Render target (`<your-service>.onrender.com`, proxy disabled/DNS-only during TLS issuance).
2. **Vercel Dashboard (`Project > Settings`)**:
   - **Domains**: Add and verify `app.yourdomain.com`.
   - **Environment Variables** (Production):
     - `VITE_API_BASE_URL=https://api.yourdomain.com/api`
     - `VITE_DEMO_MODE=false`
   - Trigger a production redeploy so `VITE_API_BASE_URL` is compiled into the bundle.
3. **Render Dashboard (`Service > Settings` & `Environment`)**:
   - **Custom Domains**: Add and verify `api.yourdomain.com` (TLS certificate active).
   - **Environment Variables**:
     - `FRONTEND_ORIGIN=https://app.yourdomain.com`
     - `SESSION_COOKIE_SAME_SITE=lax` (same-site subdomain cookies resist CSRF and bypass third-party cookie blocking)
     - Leave `SESSION_COOKIE_DOMAIN` empty (host-only cookie bound to `api.yourdomain.com`).
4. **Why This Works**:
   - Because `app.yourdomain.com` and `api.yourdomain.com` share the same eTLD+1 (`yourdomain.com`), browsers treat REST `fetch(..., { credentials: 'include' })` and Socket.IO `withCredentials: true` handshakes as **first-party / same-site**.
   - **Note on Staging Previews (`*.vercel.app` -> `*.onrender.com`)**: Only if you deploy without custom domains, set `SESSION_COOKIE_SAME_SITE=none` in Render and add the exact `https://<app>.vercel.app` origin to `FRONTEND_ORIGIN`, understanding browsers with strict third-party cookie blocking (Safari ITP, Brave Shields, Firefox ETP Strict) will block `*.onrender.com` cookies from `*.vercel.app`.

---

## 4. Socket.IO & Live Interview Signaling Considerations

1. **WebSocket Protocol Upgrade**:
   Render Web Services natively support HTTP-to-WebSocket upgrades. Socket.IO will negotiate WebSocket transport over HTTPS.
2. **Render Plan Requirements**:
   - The **Free Tier** spins down after 15 minutes of inactivity and drops active WebSockets.
   - For reliable live video interviews, a **Starter plan ($7/mo)** with an always-on instance is strongly recommended.
3. **Multi-Instance Horizontal Scaling**:
   - By default, Socket.IO manages WebRTC room signaling (`join-room`, `signal-offer`, `signal-answer`) in the single server instance's memory.
   - If the Render service is scaled horizontally to 2 or more instances, an external **Redis Pub/Sub adapter** (`@socket.io/redis-adapter`) and sticky sessions are required to bridge signaling between instances. Single-instance deployments require no extra configuration.

---

## 5. End-to-End Deployment Smoke-Test Checklist

Perform these verification steps after deploying to staging or production:

### Phase A: Automated Local Verification (Completed)

- [x] Backend TypeScript compilation: `npm run build` in `server/` (0 errors).
- [x] Backend automated test suite: `npm test` in `server/` (158/158 tests passing).
- [x] Frontend TypeScript & Vite bundle: `npm run build` at root (0 errors).
- [x] Configuration validation: All Zod environment rules verified.

### Phase B: Live Deployment Smoke Tests

#### 1. Backend Health Check

- Open `https://YOUR-BACKEND.onrender.com/api/health` in your browser.
- **Expected**: `200 OK` with JSON `{ "success": true, "data": { "status": "healthy" } }`.
- Open `https://YOUR-BACKEND.onrender.com/api/ready`.
- **Expected**: `200 OK` with `{ "status": "ready", "database": "connected" }`.

#### 2. User Registration & Email Delivery

- Navigate to `https://YOUR-FRONTEND.vercel.app/register`.
- Register with a real, accessible email address.
- Verify:

  - Account is created as **unverified**.
  - A verification email arrives in your inbox from your configured `EMAIL_FROM`.
  - The verification link matches `https://YOUR-FRONTEND.vercel.app/verify-email?token=<token>`.

- Click the link; confirm the page verifies your email and unlocks candidate features.

#### 3. Session Persistence & Page Refresh

- Log into the candidate account.
- Refresh the browser (`F5` or `Ctrl+R`).
- Inspect Developer Tools > **Application > Cookies**:

  - Cookie `apticore_session` exists with `HttpOnly`, `Secure`, and `SameSite=None` (or `Lax` on shared domain).

- Verify the candidate dashboard loads without being redirected to `/login`.

#### 4. Password Reset Lifecycle

- Navigate to `/forgot-password`, enter your email, and submit.
- Confirm receipt of the password-reset email with a 1-hour expiry token.
- Follow the link to `/reset-password?token=...`, set a new password.
- Verify:

  - Old session cookie is invalidated across all devices.
  - Logging in with the new password succeeds.

#### 5. Persistent Resume Upload & S3 Storage

- Navigate to `/resume` and upload a genuine PDF or DOCX file (under 5MB).
- Verify:

  - Upload succeeds (`201 Created`).
  - File is stored in S3 at `resumes/<userId>/<uuid>-<timestamp>.pdf`.
  - Resume parser extracts text and calculates skills score.

- Trigger re-analysis via `/resume-practice`.
- Restart the Render backend service, then trigger re-analysis again:

  - Confirm re-analysis succeeds by downloading the file from S3 without relying on local disk files.

#### 6. Ownership & Access Protection

- Log in as a different user in an incognito window.
- Attempt to download or delete the first user's resume using its ID.
- Verify the server returns `403 Forbidden` (`FORBIDDEN`).

#### 7. Live Interview WebRTC Signalling

- Log in as Candidate in one browser and Interviewer in another.
- Open the same live room code (e.g. `apti-meet-801`).
- Verify Developer Tools > **Network > WS**:

  - Socket.IO connection status is `101 Switching Protocols`.
  - Audio/video streams negotiate peer-to-peer connection.
