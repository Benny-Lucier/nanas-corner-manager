# Nana's Corner Manager

A local dashboard for running the Nana's Corner party-planning business —
bookings, planning, inventory, costs, and supply orders — all on your own
computer. No accounts, no cloud, no monthly fee.

![Calendar view](https://img.shields.io/badge/Node.js-18%2B-5e7d9c)

## What it does

- **Calendar view** — month grid with every booking on its preferred date,
  color-coded by status (New / Confirmed / Completed / Declined). Click a date
  to see that day's bookings; click a booking to open its planning page.
- **Booking planning page** — contact details, dates, party size, and notes,
  plus the tools you need to prepare: a planning checklist, inventory needed
  (item + quantity + checked off), costs (estimated / deposit / paid with the
  balance due worked out), vendor notes, and internal notes.
- **Bookings list** — search and filter by status and offering, add new
  bookings, edit or delete them.
- **Orders** — supply and vendor orders with item, vendor, quantity, cost,
  status (Needed / Ordered / Received), due date, and an optional link to a
  booking.
- **CSV import** — bring in bookings exported from the Google Sheet the
  website booking form writes to. Duplicates (same email + preferred date)
  are skipped.

## Install

### Prerequisites

- **Node.js 18 or newer** — download it from <https://nodejs.org> and run the
  installer (the LTS version is fine). No other software is needed: the app
  uses only Node.js built-in features, so there is nothing else to install.
- A computer that stays on while you use the dashboard (a laptop works fine).

Check Node.js is ready:

```sh
node --version
```

You should see `v18` or higher.

### Get the app

```sh
git clone https://github.com/Benny-Lucier/nanas-corner-manager.git
cd nanas-corner-manager
```

(Or download the ZIP from GitHub and unzip it.)

### Start it

```sh
node server.js
```

You should see:

```text
Nana's Corner Manager running at http://localhost:3000
```

The dashboard opens in your default browser automatically. If it doesn't,
open <http://localhost:3000> yourself.

Stop it with `Ctrl+C` in the terminal. Your bookings and orders are saved in
the `data` folder and are still there the next time you start it.

**On Windows** you can instead double-click `start-windows.cmd` (or a desktop
shortcut to it). It starts the server and opens the dashboard; if the
dashboard is already running it just opens it. Close its window to stop.

## Configuration

| Setting | How | Default |
| --- | --- | --- |
| Port | `PORT=4000 node server.js` | `3000` |
| Who can connect | `HOST=0.0.0.0 node server.js` | `127.0.0.1` (this computer only) |

By default only the computer running the app can open the dashboard. To reach
it from another device on the same Wi-Fi (for example a tablet), start it with
`HOST=0.0.0.0` and open `http://<your-computer's-IP>:3000` on that device.
Only do this on your home network: there is no login screen, so anyone on the
same network could see your bookings.

The server also refuses requests from other websites open in your browser, so
a webpage can't read or change your data behind your back.

## Your data

- `data/bookings.json` — every booking, including its checklist, inventory,
  costs, and notes.
- `data/orders.json` — every supply/vendor order.

These are plain JSON files, created the first time the app starts. They are
listed in `.gitignore`, so customer details never get committed to this
(public) repository. Back them up by copying the `data` folder
somewhere safe. If you ever need to move to a new computer, copy the whole
app folder — data included — and start it there.

## CSV import format

Export the **Bookings** tab of your Google Sheet as CSV, then use **Import
from CSV** on the Bookings page. The header row must contain these columns
(exact names, in any order):

```text
Received, Status, Offering, Preferred date, Backup date, Time of day,
People, Name, Email, Phone, Notes
```

- Dates can be `YYYY-MM-DD` (for example `2026-12-05`), `MM/DD/YYYY`, or a
  spelled-out date like `December 5, 2026`.
- `Status` should be New, Confirmed, Completed, or Declined; anything else
  comes in as New.
- A row is skipped if it has no Name or no usable Preferred date, or if a
  booking with the same email and preferred date already exists.

## Troubleshooting

**"node: command not found"** — Node.js isn't installed, or the installer
didn't add it to your PATH. Reinstall from <https://nodejs.org> (LTS), then
close and reopen the terminal and try `node --version` again.

**"Port 3000 is already in use"** — something else is already using port
3000, or the app is already running in another terminal. Either stop the
other copy, or start on a different port: `PORT=4000 node server.js` and open
<http://localhost:4000>.

**The page won't load / "Could not reach the server"** — make sure the
terminal running `node server.js` is still open and shows the "running at"
line. If the terminal was closed, the server stopped; start it again.

**The browser didn't open automatically** — that's fine, just open
<http://localhost:3000> yourself. On a computer without a browser opener
(headless / remote), this is expected.

**My bookings disappeared** — check that you started the app from the same
folder as before. The data lives in `data/bookings.json` next to `server.js`;
starting a second copy of the app from a different folder shows that copy's
(empty) data instead.

**The page looks unstyled / fonts look plain** — the app loads its fonts
from Google Fonts. Without internet it falls back to your computer's default
serif and sans-serif fonts; everything still works.
