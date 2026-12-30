# Digidoost — Personal Digital Companion Platform (Production Guide)

> **Live Website (Viewer / Customer Web App & PWA):** https://digidoost.com/
> **Download Android App (APK — Direct 1-Tap):** https://digidoost.com/downloads/digidoost.apk
> **GitHub Release Mirror (Android APK):** https://github.com/Biswajit1610/digidoost/releases/latest/download/digidoost-android.apk
> **Private Admin Console (Hidden — zero links inside Viewer):** https://digidoost.com/admin/
> **Repository:** `https://github.com/Biswajit1610/digidoost`

Digidoost is a multilingual (**Bengali / Hindi / English**), installable **Web App & PWA** that acts as an all-day personal companion: notes & multi-date alarms, daily income/expense khata & budgets, debts & repayments ledger, medicine & routine alarms, day-by-day calendar, tasks, family/elder/child care hub, encrypted health vault, personal circle CRM, wellness & live phone step counter, neural voice assistant (`bn-IN` / `hi-IN` / `en-IN`), live web search, instant translation, and a completely separate SaaS Admin Control Console with live CMS, subscription plans, UPI approval workflow, referral commission ledger, and CSV/Excel/Unicode-PDF exports.

Core principle: **AI understands. Backend executes. MySQL 8.0+ stores. Scheduler reminds.**

---

## 1. Security Notice About Passwords & Secrets

> **IMPORTANT:** Real production passwords, VPS root credentials, registrar passwords, API keys, and `.env` secrets are **intentionally NOT stored in this repository or Git history** (even though this repo is private).
> Store actual credentials only in your **password manager** and inside **`/srv/digidoost/.env`** (`chmod 600`) on the VPS.

### Credentials & Access Reference Table (Fill Locally in Your Password Manager)

| Service | URL / Host | Account / Login ID | Password / Secret Location |
|---|---|---|---|
| **Viewer App (Customer)** | `https://digidoost.com/` | Register via `/register` | Per-user bcrypt hash in MySQL |
| **Admin Console** | `https://digidoost.com/admin/` | `admin@digidoost.app` | Change immediately on first login (stored hashed in `admin_users`) |
| **VPS Server (SSH)** | `165.99.53.160` (Ubuntu 24.04) | `root` | `<PASSWORD_MANAGER_VPS_ROOT_PASSWORD>` *(rotate after launch)* |
| **VPS Project Folder** | `/srv/digidoost` | — | Production `.env` at `/srv/digidoost/.env` (`chmod 600`) |
| **Reverse Proxy (Caddy)** | `/srv/proxy/Caddyfile` | Docker container `caddy` | Backup: `/srv/proxy/Caddyfile.bak-digidoost` |
| **Domain Registrar (ThePowerHost)** | `https://my.thepowerhost.in/login` | `<YOUR_THEPOWERHOST_EMAIL>` | `<PASSWORD_MANAGER_REGISTRAR_PASSWORD>` *(rotate after launch)* |
| **DNS / Cloudflare** | `https://dash.cloudflare.com/` | Cloudflare Account (`free` plan) | Nameservers: `rachel.ns.cloudflare.com`, `woz.ns.cloudflare.com` |
| **AI Provider API Keys** | Admin Console -> `AI API Keys` | Managed per provider | Encrypted at rest in `site_settings.global_ai_providers` using `ENCRYPTION_MASTER_KEY` |

---

## 2. How to Open & Use Digidoost

### A. Customer Web App (`https://digidoost.com/`)
1. Open **`https://digidoost.com/`** on mobile or desktop browser.
2. Click **Create a free account** (`/register`) to register a real user account (starts on the 30-day Free Trial plan by default; clean production DB has zero demo users).
3. **Install as a Native Android App (Capacitor APK) — Direct Download:**
   - **Direct Link:** [Download Digidoost.apk](https://digidoost.com/downloads/digidoost.apk) *(Mirror: [GitHub Release APK](https://github.com/Biswajit1610/digidoost/releases/latest/download/digidoost-android.apk))*
   - Tap the downloaded `Digidoost.apk` on your Android phone, allow **"Install unknown apps"** when prompted, and install.
   - Open **Settings → Phone Access & Ringtone** inside the app to see **`Android App (Capacitor)`** mode, tap **Allow All Android Permissions** (Notifications/Exact Alarms, Vibration, GPS, Contacts, Camera), and press **Test Real Android OS Alarm (5 sec)**.
   - *(Note: Play-Store-friendly debug APK; excludes `READ_CALL_LOG` and private WhatsApp chat reads due to OS/Play Store policies.)*
4. **Or Install as a Web App (PWA):**
   - **Android (Chrome / Edge):** Tap the **`Install App`** banner at the top (or browser menu -> `Install app` / `Add to Home Screen`).
   - **iPhone (Safari):** Tap **Share** -> **`Add to Home Screen`**.
   - **Desktop (Chrome / Edge):** Click the install icon in the address bar -> **`Install`**.
   - Once installed, it launches full-screen (`display: standalone`) with proper PNG icons (`192x192`, `512x512`, `apple-touch-icon`).

### B. Private Admin Console (`https://digidoost.com/admin/`)
1. Open **`https://digidoost.com/admin/`** directly in your browser (there are **zero** links to `/admin/` anywhere inside the customer app).
2. Sign in with `admin@digidoost.app` (use the **eye icon** on the password field to show/hide your password while typing).
3. **First-time launch checklist inside Admin Console:**
   - Change your admin password.
   - Go to **`Live Viewer CMS`** -> set your real **UPI ID**, payee name, payment instructions, hero phrases, and navigation toggles.
   - Go to **`Plans & Features`** -> review/customize pricing, duration, limits, and the 14 module toggles.
   - Go to **`AI API Keys`** -> optionally add an active AI provider key (`GEMINI`, `OPENAI`, `ANTHROPIC`, `OLLAMA`, or `CUSTOM_OPENAI`) to unlock general-knowledge Q&A for all users.

---

## 3. Complete Feature Overview

### Customer App (`frontend/` — served at `/`)
- **Authentication & Privacy:** Register, Login, Logout, Email Verification, Forgot/Reset Password, JWT Access + Refresh Token Rotation, Active Device Sessions (`Revoke` + `Clear All`), Data Export (JSON + **Printable Life Summary PDF**), Account Deletion.
- **Today Command Center (`/dashboard`):** Branded hero card, day progress ring, water glass `+` tracker, focus timer, quick-add studio (`Note + Alarm`, `₹ Entry`, `Quick Alarm`), daily rotating phrases (live editable from Admin CMS), 8-card quick-access hub.
- **Notes & Alarms Book (`/notes`) & Multi-Date Alarms (`/reminders`):** Notes with attached one-time or recurring alarms, snooze/complete tracking, timezone-aware scheduling, notification bell with **`Unread / All`**, per-item **Mark Read / Delete**, and **`Clear All`**.
- **Relative & Absolute Natural Time Parser (bn / hi / en):** Supports both digits and words (`"এক মিনিট পর একটা অ্যালার্ম দাও"`, `"দশ মিনিট পর"`, `"পঞ্চাশ মিনিট পর"`, `"set alarm in one minute"`, `"दस मिनट बाद"`), plus a **Live Clock & Alarm Offset Preview** (`+1 min`, `+5 min`, `+10 min`, `+30 min`, `+1 hr`) inside `Settings -> Profile & Language`.
- **Day-by-Day Calendar (`/calendar`) & Tasks (`/tasks`):** Click any date to see its complete morning-to-evening schedule, task priorities, statuses, and due dates.
- **Personal Finance / Khata (`/finance`) & Debts Ledger (`/debts`):** Strict `DECIMAL(19,4)` MySQL money precision, monthly limits, income/expense tracking, budgets, charts, receipt uploads, contact-wise lent/borrowed debts, auditable partial repayments, and `upi://pay` deep links.
- **Medicines (`/medicines`) & Daily Routines (`/routines`):** Morning/afternoon/night medicine schedules, meal/water/sleep habits, and 1-tap completion logs.
- **Family, Elder & Child Care (`/family-care`), Circle CRM (`/circle`), Mobile Hub (`/mobile-hub`):** Care profiles, Zero-UI elder one-tap link, encrypted health vault, relationship catch-up alerts, `.vcf` phonebook import, WhatsApp (`wa.me/`), `tel:`, `sms:`, and Google Maps links.
- **Wellness & Live Step Counter (`/wellness`):** Sleep/work/stress correlation chart + **live phone accelerometer step counter** (`DeviceMotionEvent` peak detection on HTTPS mobile screens while open; manual entry available on desktops without motion sensors).
- **Neural Voice Assistant & Optional Chat (`/chat` + floating `Voice / Quick-Add`):**
  - Studio-grade server-side **Neural TTS** via `edge-tts` (Bengali `bn-IN-TanishaaNeural` / `bn-IN-BashkarNeural`, Hindi `hi-IN-SwaraNeural` / `hi-IN-MadhurNeural`, English `en-IN-NeerjaNeural` / `en-IN-PrabhatNeural`) with `Female`/`Male` toggle and Google TTS MP3 fallback.
  - Multi-source **Live Web Search** (Wikipedia `bn/hi/en` + Google News RSS India + DuckDuckGo Instant Answer API) with clickable markdown links.
  - Instant **Bengali <-> Hindi <-> English Translation** engine.
  - Animated live voice waveform, independent speech language selector (`বাংলা` / `हिन्दी` / `English`), and Android duplicate-transcript guard.
- **Themes, Languages & Responsive Navigation:** Dark/Light theme and `EN`/`BN`/`HI` persist across refreshes (`localStorage` + server sync). Mobile footer shows **5 clean icons only** (`More` drawer shows full labels; desktop sidebar shows full labels).

### Private Admin Console (`admin-panel/` — served at `/admin/`)
- **Smart Platform Analyzer & Revenue:** 8 clickable KPI cards (`Total Revenue` -> Approved Payments, `Paid Subscribers` -> Active Paid Users, `Conversion Rate`, `ARPU`, `Pending Approvals`, `Discounts Given` -> Coupons, `Pending Payouts` -> Referrals, `Rejected Payments`) + 8 clickable module engagement tiles -> Data Explorer + Bar/Donut charts + Top Active AI Search Users + Executive PDF/Excel/CSV export.
- **Plans & Features Matrix:** Create/edit plans, prices, duration, alarm/family/receipt limits, referral commission %, and 14 module toggles.
- **Payment Approvals:** Verify UPI UTR + screenshot proofs, approve/reject, auto-generate invoices, live KPI pills, search, and **CSV / Multi-Sheet Excel / Unicode PDF** export (`Summary`, `All`, `Approved`, `Pending`, `Rejected`).
- **Subscribers & Custom Overrides:** Filter/search users, extend/reduce validity, suspend/reactivate, per-user limits & feature overrides, plus per-row **Full Dossier Excel & PDF** exports.
- **Promo Coupons & Referrals / Payouts:** Manage coupons; track strict cutoff referral rules, mark payouts paid with UTR, and export **All** or **Per-Partner PDF** statements.
- **AI API Keys:** Add/test/enable/disable/delete global encrypted provider keys (viewer auto-uses enabled providers with zero user key setup required).
- **Live Viewer CMS:** Edit app name, badge, colors, footer, UPI payment info, navigation items, hero text, and rotating dashboard phrases live.
- **A-to-Z Data Explorer:** Default tab `AI Searches & Chats` shows every user's queries & replies, live search, role filter, `All CSV/Excel/PDF`, `User CSV/Excel/PDF`, and **15-module Full User Dossier Excel/PDF**.
- **Immutable Audit Logs:** Searchable action history with CSV/Excel/PDF export.
- **Unicode-Safe Exports:** UTF-8 BOM CSV, multi-sheet `.xlsx` (SheetJS), and styled A4 print-to-PDF with `Hind Siliguri` + `Noto Sans Bengali` + `Noto Sans Devanagari` fonts (crisp Bengali, Hindi, English, and `₹` rendering).

---

## 4. Architecture & Project Structure

```text
digidoost/
├── frontend/                   # React 18 + Vite + Tailwind + PWA (served at /)
├── admin-panel/                # Isolated SaaS Admin & Live CMS SPA (served at /admin/)
├── backend/                    # Express + TypeScript + Prisma ORM + BullMQ API (/api/v1/)
│   ├── prisma/
│   │   ├── schema.prisma       # Strict MySQL 8.0+ InnoDB utf8mb4 schema (binaryTargets incl. linux-musl-openssl-3.0.x)
│   │   └── migrations/         # 8 sequential MySQL migrations + migration_lock.toml
│   └── src/
│       ├── ai/                 # Orchestrator, providers, translator, live webSearch, tool registry
│       ├── modules/            # Auth, Users, Notes, Reminders, Calendar, Tasks, Finance, Debts, Family, Circle, Wellness, Notifications, Admin
│       ├── queues/ & workers/  # Redis + BullMQ scheduler + MySQL recovery ticker fallback
│       └── app.ts / server.ts  # Single unified Express server serving /, /admin/, and /api/v1/
├── ai-engine/                  # Python 3 HTTP sidecar: trilingual intent + Edge Neural TTS (/tts)
├── infrastructure/
│   ├── docker/                 # Dockerfile.unified, Dockerfile.backend, Dockerfile.python
│   ├── nginx/                  # Nginx template
│   └── scripts/                # Ops scripts
├── docker-compose.yml          # Local/reference Compose stack
└── .env.example                # Safe environment variable template
```

---

## 5. Production VPS Deployment (`/srv/digidoost` on `165.99.53.160`)

### Running Docker Containers
| Container | Role | Network |
|---|---|---|
| `digidoost-app` | Unified Express server (Viewer `/`, Admin `/admin/`, API `/api/v1/`) | `digidoost_internal`, `proxy` |
| `digidoost-worker` | BullMQ background reminder & recovery worker | `digidoost_internal` |
| `digidoost-ai-engine` | Python Neural TTS (`edge-tts`) + NLU sidecar (`:8001`) | `digidoost_internal` |
| `digidoost-mysql` | MySQL 8.0 (`InnoDB`, `utf8mb4`, `digidoost_mysql_data` volume) | `digidoost_internal` |
| `digidoost-redis` | Redis 7 (`AOF`, `digidoost_redis_data` volume) | `digidoost_internal` |
| `caddy` | Existing shared HTTPS reverse proxy (`80`/`443`, Let's Encrypt auto-SSL) | `proxy` |

### DNS & SSL Setup (Live)
- **Cloudflare DNS (`free` plan):**
  - `digidoost.com` -> `A` -> `165.99.53.160` (`DNS only`)
  - `www.digidoost.com` -> `A` -> `165.99.53.160` (`DNS only`)
- **Nameservers:** `rachel.ns.cloudflare.com`, `woz.ns.cloudflare.com`
- **SSL:** Caddy automatically obtains & renews Let's Encrypt certificates for `digidoost.com` and `www.digidoost.com`. (`https://www.digidoost.com/` redirects `301` -> `https://digidoost.com/`.)

### Useful Server Commands (SSH as `root@165.99.53.160`)
```bash
# Check container health
cd /srv/digidoost && docker compose ps

# View logs
docker logs digidoost-app --tail 100
docker logs digidoost-worker --tail 50
docker logs digidoost-ai-engine --tail 50

# Live health check
curl -sS https://digidoost.com/api/v1/health

# Rebuild & redeploy after uploading updated code
cd /srv/digidoost && docker compose up -d --build

# Database backup (run regularly!)
docker exec digidoost-mysql mysqldump -u root -p"$(grep '^MYSQL_ROOT_PASSWORD=' /srv/digidoost/.env | cut -d= -f2)" digidoost | gzip > /srv/backups/digidoost-$(date +%F).sql.gz

# Reload Caddy reverse proxy after editing /srv/proxy/Caddyfile
docker exec caddy caddy validate --config /etc/caddy/Caddyfile
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```

### Required Keys in `/srv/digidoost/.env` (Server Only — Never Committed)
```env
MYSQL_DATABASE=digidoost
MYSQL_USER=digidoost
MYSQL_PASSWORD=<random-strong-password>
MYSQL_ROOT_PASSWORD=<random-strong-password>
JWT_ACCESS_SECRET=<64-hex-random>
JWT_REFRESH_SECRET=<64-hex-random>
JWT_ADMIN_SECRET=<64-hex-random>
ENCRYPTION_MASTER_KEY=<64-hex-random>
```

---

## 6. Local Development Setup

```bash
# 1. Environment
cp .env.example backend/.env
# Set DATABASE_URL="mysql://root@127.0.0.1:3307/digidoost?charset=utf8mb4"

# 2. Backend & MySQL migrations
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npm run build

# 3. Python Neural TTS engine
cd ../ai-engine
pip install -r requirements.txt
python app.py

# 4. Build Viewer + Admin bundles (served together by Express)
cd ../admin-panel && npm install && npm run build
cd ../frontend && npm install && npm run build

# 5. Start unified server
cd ../backend
PORT=5174 node dist/server.js
```
Open **`http://localhost:5174/`** (Viewer) and **`http://localhost:5174/admin/`** (Admin Console).

---

## 7. Known Browser & OS Limits (Honest Notes)
- **PWA Installation:** Browsers require a single user tap (`Install App` / `Add to Home Screen`) — websites cannot force-install silently.
- **Step Counter:** Uses the phone's `DeviceMotionEvent` accelerometer over HTTPS while the Wellness screen is open; background step tracking with screen off requires a native Android/iOS wrapper.
- **Background Alarms:** Browser tabs/PWAs may be throttled when closed by OS battery policies; configure Web Push VAPID, SMTP Email, WhatsApp Business API, or SMS credentials for out-of-app delivery.
- **Security Rotation:** Rotate any VPS, registrar, admin password, or AI API keys periodically and never commit `.env` files to Git.
