# HyperDeliv — All-in-One Smart Delivery Platform

HyperDeliv unifies **home-cooked food delivery**, **local courier/parcel delivery**, and **online document printing** inside a single platform with dedicated workspaces for **Customers**, **Food Kitchens**, **Print Shops**, **Delivery Agents**, and **Administrators**.

## Tech Stack
- **Frontend:** HTML5, plain CSS3 (`src/styles/`), React 18 (JavaScript/JSX, Vite bundler, React Router)
- **Backend:** Node.js 22, Express.js 4 (JavaScript ESM), JWT, bcryptjs, Multer
- **Database:** MySQL 8.0 (`server/db/schema.sql`, `server/db/seed.sql`, `mysql2/promise`)
- **Containerization:** Docker & Docker Compose (MySQL + Node/Express API + Nginx-served React app)

## Quick Start with Docker (Recommended)
```bash
docker compose up --build
```
- **Web App:** http://localhost:8080
- **API Health:** http://localhost:4000/health (also proxied at http://localhost:8080/health)
- **MySQL:** `localhost:3308` (container internal port `3306`, `hyperdeliv` database, auto-initialized and seeded on first startup; override with `DB_PORT`)

To stop containers:
```bash
docker compose down
```
To reset the database volume completely:
```bash
docker compose down -v
```

## Razorpay Payment Gateway Setup
Online payments (UPI / GPay / PhonePe / Paytm / Cards / NetBanking) use **Razorpay Checkout** with server-side order creation and HMAC-SHA256 signature verification (`/api/payments/create-order`, `/api/payments/verify`, `/api/payments/failed`, and optional webhook `/api/payments/webhook`).

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/), switch to **Test Mode**, and generate API keys under **Account & Settings → API Keys**.
2. Add your keys:
   - **Docker Compose:** put them in the root `HyperDeliv/.env` file:
     ```env
     RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxx
     RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxx
     # Optional webhook secret if you expose /api/payments/webhook
     RAZORPAY_WEBHOOK_SECRET=
     ```
     Then restart the backend container: `docker compose up -d --build backend`.
   - **Local non-Docker dev:** put the same variables in `HyperDeliv/server/.env` and restart `npm run dev`.
3. Never commit or expose `RAZORPAY_KEY_SECRET` in frontend code—only `RAZORPAY_KEY_ID` is sent to the browser Checkout modal. Until valid keys are added, online checkout clearly prompts to configure keys while **Cash on Delivery** continues working.

## Free Email OTP Delivery Setup (Gmail SMTP — Recommended)
Handover OTPs are **never** exposed in API responses or shown directly inside the app UI. To send real 4-digit OTPs (plus assignment & delivery confirmation emails) for **free** to any email address:

1. On your Google Account, turn on **2-Step Verification**, then create a 16-character **App Password** under **Security → App passwords** (choose "Mail").
2. Add these variables to root `HyperDeliv/.env` (Docker) or `HyperDeliv/server/.env` (local dev):
   ```env
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=yourgmail@gmail.com
   SMTP_PASS=abcd efgh ijkl mnop
   SMTP_FROM=HyperDeliv <yourgmail@gmail.com>
   ```
3. Restart the backend container: `docker compose up -d --build backend`.

## SMS OTP Delivery Setup (Twilio — Optional Paid)
Handover OTPs are **never** exposed in API responses or shown directly inside the app UI. To deliver the 4-digit OTP (and optional assignment/delivery alerts) via normal SMS:

1. Create a Twilio account (trial works for verified numbers) and copy your **Account SID**, **Auth Token**, and **Twilio phone number**.
2. Add them to root `HyperDeliv/.env` (Docker) or `HyperDeliv/server/.env` (local dev):
   ```env
   TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWILIO_FROM_NUMBER=+1xxxxxxxxxx
   ```
3. Restart the backend container: `docker compose up -d --build backend`.

## Demo Accounts (Seeded Automatically)
| Role | Email | Password |
| --- | --- | --- |
| Customer | `user@demo.com` | `user123` |
| Food Kitchen (`Amma's Home Kitchen`) | `foodvendor@demo.com` | `vendor123` |
| Food Kitchen (`Spice Box Tiffins`) | `kitchen2@demo.com` | `vendor123` |
| Print Shop (`Campus Quick Print`) | `printvendor@demo.com` | `print123` |
| Print Shop (`Metro Copy Hub`) | `print2@demo.com` | `print123` |
| Delivery Agent (`Ramesh Kumar`) | `agent@demo.com` | `agent123` |
| Admin (`Kiran Patel`) | `admin@demo.com` | `admin123` |
| Pending Vendor (for testing approval) | `pendingvendor@demo.com` | `vendor123` |

## Local Development (Without Docker)
Requires a running MySQL 8 server.

1. Configure `server/.env` from `server/.env.example` (set `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=hyperdeliv`, `JWT_SECRET`).
2. Start backend:
   ```bash
   cd server
   npm install
   npm run dev
   ```
   On startup, the backend initializes `server/db/schema.sql` and seeds demo records idempotently.
3. Start frontend (in the root `HyperDeliv/` folder):
   ```bash
   npm install
   npm run dev
   ```
   Opens at http://localhost:5173 (proxies `/api` and `/health` to `http://localhost:4000`).

## Multi-Page Navigation Flows
- **Food Delivery:** `/food` (Kitchens) → `/food/kitchen/:kitchenId` (Menu) → `/food/cart` (Cart) → `/checkout/delivery` (Address & Schedule) → `/checkout/payment` (Bill & Payment) → `/checkout/success/:orderCode` (Confirmation & OTP) → `/tracking/:orderCode`
- **Courier & Parcels:** `/courier` (Pickup & Drop) → `/courier/parcel` (Size & Details) → `/checkout/delivery` (Schedule) → `/checkout/payment` → `/checkout/success/:orderCode`
- **Online Printing:** `/print` (Print Shops) → `/print/upload` (Upload & Print Options) → `/checkout/delivery` → `/checkout/payment` → `/checkout/success/:orderCode`
- **Customer Account & Orders:** `/dashboard`, `/orders`, `/tracking`, `/account`, `/account/addresses`, `/account/security`
- **Vendor Portal:** `/vendor` (Queue), `/vendor/menu` (Food Kitchens), `/vendor/rates` (Print Shops), `/vendor/earnings`
- **Delivery Agent Portal:** `/agent` (Active Deliveries), `/agent/available` (Available Pickups), `/agent/earnings`
- **Admin Control Center:** `/admin` (Overview), `/admin/users` (Users & Approvals), `/admin/orders` (All Orders & Agent Assignment), `/admin/settings` (Platform Settings)

## Project Structure
```text
HyperDeliv/
├── index.html
├── package.json
├── vite.config.js
├── Dockerfile
├── nginx.conf
├── docker-compose.yml
├── src/
│   ├── main.jsx
│   ├── App.jsx
│   ├── styles/        # Plain CSS3 design system (base, layout, components, pages)
│   ├── context/       # Auth, Theme, Toast contexts
│   ├── lib/           # API client + formatters
│   ├── components/    # Navbar, Sidebar, StatusBadge, OtpModal, RouteVisualizer
│   └── pages/         # Home, Login, Register, Dashboard, Food, Courier, Print, Orders, Tracking, Account, Vendor, Agent, Admin
└── server/
    ├── package.json
    ├── Dockerfile
    ├── db/
    │   ├── schema.sql
    │   └── seed.sql
    └── src/
        ├── index.js
        ├── env.js
        ├── db.js
        ├── seed.js
        ├── middleware/auth.js
        ├── utils/helpers.js
        └── routes/    # auth, catalog, addresses, vendor, agent, uploads, orders, payments, admin
```
