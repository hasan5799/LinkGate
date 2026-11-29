# LinkGate — WiFi Captive Portal & RADIUS Controller for Cudy WR1500

A self-contained WiFi Captive Portal, Member Expiry Manager, and built-in CoovaChilli RADIUS Server (UDP 1812/1813 + CoA 3799) designed for **Cudy WR1500** routers.

## Features
- **Member Access by Phone Number:** Add paid or family numbers with 1, 2, 3, 4, 6, 12-month, or Lifetime validity.
- **Timed Free WiFi + Cooldown:** Unregistered users can claim a configurable free session (e.g., 5, 10, or 20 minutes). When time expires, the session disconnects automatically and enforces a configurable cooldown (e.g., 2–3 hours).
- **Built-in RADIUS Server:** No separate FreeRADIUS setup needed. Node.js handles UDP `1812` (Auth), UDP `1813` (Accounting), and UDP `3799` (CoA Disconnect).
- **Bilingual Portal (বাংলা / EN):** Instant language toggle on the user login page.
- **PC Test Mode + Real Cudy Mode:** Test every flow locally on your PC before connecting your router.

## Run Locally on Windows PC
```bash
npm install
npm start
```
Then open:
- **Captive Portal (User View):** `http://localhost:3000/portal`
- **Admin Console:** `http://localhost:3000/admin`
- **Default Admin Login:** `admin` / `admin1234`

## Connect to Cudy WR1500
1. Open `http://cudy.net` → **General Settings** → **Captive Portal**.
2. Set **Profile** to **`Manual`**.
3. Open LinkGate **Admin Console → Cudy setup** and copy each value (`UAM Server`, `UAM Secret`, `RADIUS server 1`, `RADIUS Secret`, `CoA Port`, `UAM Allowed`) into your Cudy WR1500.
4. Click **Save & Apply**.

## Deploy 24/7 on Ubuntu VPS
Upload this folder to any Ubuntu Linux VPS and run:
```bash
chmod +x deploy.sh
./deploy.sh
```
