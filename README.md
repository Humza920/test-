# WorkLens — Workforce & Application Time Tracker

Windows and Linux workforce tracking in three separately runnable parts:

| Part | Folder | Stack | Port |
|---|---|---|---|
| **Backend** (API + database) | [server/](server/) | Express 5, TypeScript, Mongoose, MongoDB | 4000 |
| **Frontend** (employee portal + admin console) | [web/](web/) | React, TypeScript, Tailwind CSS, Recharts, Lucide | 5173 dev / 4173 preview |
| **Agent** (on every employee laptop) | [agent/](agent/) | Node.js, TypeScript, Win32 helper | 4317 (localhost only) |

```
 employee laptop                                   central
 ┌───────────────────────────────┐  every 30 s  ┌─────────────────────┐
 │ agent (127.0.0.1:4317)        │ ───────────► │ backend (:4000)     │──► MongoDB
 │  · foreground app, idle, lock │ ◄─────────── │  · single source of │    (all data)
 │  · Windows location           │  limits,     │    truth            │
 │  · enforces app limits        │  server time │  · admin API        │
 │  · small outbox (unsent only) │              └──────────▲──────────┘
 └──────────────▲────────────────┘                         │ CORS
                │ own laptop only            ┌─────────────┴─────────┐
                └─────────────────────────── │ frontend              │
                                             │  #/       employee    │
                                             │  #/admin  admin       │
                                             └───────────────────────┘
```

## Two separate portals

**Employee portal: `http://127.0.0.1:5173/#/`**
- Opened with the laptop's **serial number**. It only opens on that laptop, because the serial must match the one registered there, so nobody can view someone else's data with their serial.
- First visit: enter the serial and your name, email and department to register the laptop.
- **Check in / Check out** buttons. The laptop's location is read from the OS (Windows Location, or Wi-Fi positioning on Linux) and must be inside the admin's work place (e.g. STL), otherwise an error is shown. If no position can be read, seeing the office Wi-Fi is accepted instead.
- Shift progress (e.g. 3h 20m of 8h done), app limits and time left, today's activity, apps and timeline.
- No pause and no unlink: **tracking cannot be stopped by the employee**.

**Admin console: `http://127.0.0.1:5173/#/admin`** (separate login with `ADMIN_API_KEY`)

| Section | What the admin can do |
|---|---|
| **Devices** | Look up any laptop by serial number. See owner, model, OS, live app, clock status, security alerts, attendance, limits and the full activity report per day. Disable, release (unlink) or delete a laptop. |
| **Attendance** | All laptops for a day: first check-in, last check-out, hours vs required, status (Complete / Short / Absent / Checked in). |
| **Shifts** | Create flexible shifts, e.g. window **09:00–21:00** with **8 h** to complete, on chosen weekdays. Mark one as default. Assign shifts per laptop. |
| **Locations** | Create work places (name, coordinates or "Use my location", radius, optional office Wi-Fi). Assign a place per laptop, or allow any place. |
| **App limits** | Daily minutes per app or website for all laptops or a single laptop (YouTube 30 min, WhatsApp 20 min…), with how many minutes before to warn and an optional message shown when blocked. |

## Rules enforced

- **Data lives on the server.** The agent records only after the laptop is registered, and deletes every row as soon as the server confirms it. The laptop keeps only unsent data (offline buffer) and today's limit usage.
- **Check-in/out geofence.** The position comes from the OS through the agent (Windows Location; on Linux nearby Wi-Fi looked up in BeaconDB, or GeoClue), not from the browser, and the server checks the distance to the work place (radius + up to 100 m accuracy). Check-in is also refused outside the shift window, on non-working days, while already checked in, or while the laptop clock is wrong. A session left open past its day is closed at that day's shift end.
- **Office Wi-Fi fallback.** When the laptop cannot produce a position (e.g. Linux in an area the public Wi-Fi database does not cover), check-in is accepted if it sees one of the work place's access points (BSSIDs). The admin can paste them on the Locations page (`nmcli -f SSID,BSSID dev wifi` or `netsh wlan show networks mode=bssid`), and they are learned automatically from laptops verified inside the geofence by position. A learned access point is trusted only after 2 different laptops saw it there, and randomised/hotspot MACs are never learned.
- **Server time is the only clock.** Check-in/out times are stamped by the server. On every sync the server compares the laptop clock with its own. If it jumps by more than 2 minutes (the employee changed the date/time), or is more than 5 minutes off, the server:
  - records a **security alert** for the admin,
  - **checks the employee out immediately**,
  - refuses new check-ins until the clock is correct.

  The agent also runs on server-corrected time, so changing the date cannot reset daily app limits.
- **App limits.** Time counts while the app/site is in the foreground (a locked screen does not count). The employee gets a warning N minutes before (admin-set). At the limit, the desktop app is terminated, or the browser tab is closed, until midnight, and a notice shows the admin's message. Limits keep working offline.
- **Tokens.** Device tokens are stored hashed on the server. If the admin releases or deletes a laptop, the agent unlinks itself automatically.

## Setup

```powershell
npm install
```

**`server/.env`** (copy from [server/.env.example](server/.env.example)):

```env
MONGODB_URI="mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/"
MONGODB_DB="worklens"
PORT=4000
ADMIN_API_KEY="change-me-admin-key"      # admin console password: change it
CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
DAILY_TARGET_HOURS=8
```

**`web/.env`** (copy from [web/.env.example](web/.env.example)):

```env
VITE_API_URL="http://localhost:4000"
VITE_AGENT_URL="http://127.0.0.1:4317"
```

**Each laptop:** turn on Windows Settings > Privacy & security > **Location**, and Time & language > **Set time automatically**. On Linux: keep Wi-Fi on (NetworkManager), automatic time on, and see `release/WorkLens-Agent/README.txt` for supported desktops. `WORKLENS_GEOLOCATE_URL` in `agent/.env` can point to another Ichnaea-compatible service (e.g. Google Geolocation with a key).

## Run

| | Development | Production |
|---|---|---|
| All three | `npm run dev` | `npm start` |
| Backend only | `npm run dev:backend` | `npm run start:backend` |
| Frontend only | `npm run dev:frontend` | `npm run start:frontend`, or host `web/dist` |
| Agent only | `npm run dev:agent` | `npm run start:agent` |

**First use:**
1. Admin: open `#/admin`, sign in, add a work place under **Locations** (STL is already there), and create a shift under **Shifts**.
2. Employee: open `#/`, enter the laptop serial, and register.
3. Admin: open the laptop under **Devices** to assign its shift and work place, and add app limits.

`npm run seed:server` adds three `DEMO-…` laptops to preview the admin console. `npm run seed:server -- --clean` removes them.

## API (backend)

| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /api/devices/register` | none (rate limited) | Register a serial number and get a device token |
| `POST /api/ingest` | device token | Segments, events, limit usage, live status, laptop clock. Returns limits + server time. |
| `GET /api/device/summary` · `/timeline` · `/attendance` · `/policy` | device token | Employee's own data (used through the agent) |
| `POST /api/device/attendance/check-in` · `/check-out` | device token | Body `{latitude, longitude, accuracy}`; geofence, shift and clock checks |
| `GET /api/admin/devices` · `/devices/:serial` · `…/summary` · `…/timeline` · `…/incidents` · `…/attendance` | admin key | Lookup and reports |
| `PATCH/DELETE /api/admin/devices/:serial` · `POST …/release` · `PUT …/assignment` | admin key | Manage a laptop, assign shift and work place |
| `GET/POST /api/admin/shifts` · `PUT/DELETE /api/admin/shifts/:id` | admin key | Shifts |
| `GET/POST /api/admin/locations` · `PATCH/DELETE /api/admin/locations/:id` | admin key | Work places |
| `GET /api/admin/attendance?date=` | admin key | Attendance for all laptops |
| `GET/POST /api/admin/limits` · `GET/POST /api/admin/devices/:serial/limits` · `PATCH/DELETE /api/admin/limits/:id` | admin key | App limits |

**MongoDB collections:** `devices`, `segments`, `events`, `attendances`, `shifts`, `locations`, `incidents`, `applimits`, `ruleusages`.

## Privacy

Collected: app names and time per app, active/idle/lock state, IDE project names, and the location at check-in/out only. Not collected: keystrokes, screenshots, URLs or window titles. Browser titles are matched against limit keywords in memory only.

## Known limits of this prototype

- The agent runs as the logged-in Windows user. Someone with admin rights on the laptop could end the process; the admin then sees the laptop go **Offline**. Production would install the agent as a Windows service under SYSTEM with a signed installer.
- Windows Location accuracy depends on Wi-Fi; indoors it is typically 20–100 m, hence the radius plus accuracy tolerance.
- Website limits use the browser tab title, not the URL.
