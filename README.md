# Nana's Corner Manager

A Windows app for running the Nana's Corner party-planning business:
bookings, planning, inventory, costs and supply orders, all on your own
computer. New bookings from the website arrive automatically. No accounts,
no monthly fee.

## What it does

- **Calendar view:** month grid with every booking on its preferred date,
  color-coded by status (New / Confirmed / Completed / Declined). Click a date
  to see that day's bookings; click a booking to open its planning page.
- **Booking planning page:** contact details, dates, party size and notes,
  plus a planning checklist, inventory needed (item, quantity, checked off),
  costs (estimated / deposit / paid, with the balance due worked out), vendor
  notes and internal notes.
- **Bookings list:** search and filter by status and offering, add, edit or
  delete bookings.
- **Orders:** supply and vendor orders with item, vendor, quantity, cost,
  status (Needed / Ordered / Received), due date, and an optional link to a
  booking.
- **Google Sheet sync:** new bookings from the website's booking form are
  added automatically, every 5 minutes while the app is open.
- **Blackout dates:** mark vacations, holidays or any days you're unavailable
  (under the calendar). They're shaded on the calendar, and the website's
  booking form shows them as unavailable and refuses requests for them. Your
  notes about why stay on this computer; the website only gets the dates.
  Manage blackout dates from one computer: the app's list replaces what the
  website has.
- **CSV import:** bring in bookings from a CSV file by hand, if you prefer.
- **Updates itself:** when a new version comes out, the app asks whether to
  update. Click **Update now** and it downloads, installs and reopens by
  itself.

## Install (Windows)

No other software is needed.

1. Go to the **[latest release](https://github.com/Benny-Lucier/nanas-corner-manager/releases/latest)**.
2. Under **Assets**, download **`NanasCornerManager-Setup-<version>.exe`**.
3. Double-click the downloaded file. It installs in a few seconds and opens
   the app. No administrator password is needed.

   Windows may show **"Windows protected your PC"**, because the app isn't
   signed with a paid certificate. Click **More info → Run anyway**.

4. From now on, open it with the **Nana's Corner Manager** shortcut on your
   desktop or in the Start menu. Close the window to quit.

**Updating:** the app checks for a new version when it opens and every few
hours. When there is one, it asks first: click **Update now** and the app
closes, installs the update and reopens in about a minute, or click **Later**.
To check yourself, click **Check for updates** at the bottom of any page.
Your data is kept either way. (Version 1.2.0 and older can't update
themselves: install 1.3.0 or newer once from the releases page.)

**Uninstalling:** Windows **Settings → Apps → Installed apps → Nana's Corner
Manager → Uninstall**. Your data folder is left in place.

## Connect the website's Google Sheet

The website's booking form saves each request to a Google Sheet through a
small Google Apps Script (see `google-apps-script/` in the
[website repo](https://github.com/Benny-Lucier/thenanascorner)). The app reads
new bookings from that script, protected by a passcode only the app and your
script know.

1. **In the app:** open **Bookings**, scroll to **Google Sheet sync** and open
   **Settings**.
   - Paste the script's **web app URL** (it ends in `/exec`).
   - Click **Make a passcode**. It's copied for you.
   - Click **Save and check**.
2. **In Apps Script** (open your Bookings Sheet → **Extensions → Apps Script**):
   - Make sure `Code.gs` is the latest version from the website repo
     (it must include `listBookings_`). If not, paste it in and **Save**.
   - Go to **Project Settings** (gear icon) → **Script Properties** →
     **Add script property**. Name: `BOARD_KEY`, value: paste the passcode.
     Click **Save script properties**.
   - **Deploy → Manage deployments**, click the pencil, set **Version** to
     **New version**, click **Deploy**. The URL stays the same.
3. **Back in the app:** click **Check now**. It should say *Connected*.

The sync only **adds new bookings**. It never changes or deletes bookings
already in the app, so your planning notes are safe. Bookings already in the
app (same email and preferred date) are skipped.

Keep the passcode private: anyone with it and the URL could read your
customers' details. If you think it has leaked, click **Make a new passcode**
and update `BOARD_KEY` in Apps Script.

## Your data

Everything is saved in **Documents\Nana's Corner Manager**:

- `bookings.json`: every booking, with its checklist, inventory, costs and notes.
- `orders.json`: every supply/vendor order.
- `blackouts.json`: blackout dates and their notes.
- `sync.json`: the Google Sheet URL and passcode.

Back up by copying that folder somewhere safe (a USB stick, or OneDrive if
your Documents folder isn't synced already). To move to a new computer,
install the app there and copy the folder into its Documents.

Only this computer can open the app's data; other devices on your network
and other websites can't reach it.

## Troubleshooting

**Sync says "Google asked for a sign-in"**: in Apps Script, open **Deploy →
Manage deployments**, edit the deployment and set **Who has access** to
**Anyone**, then deploy a new version.

**Sync says "Wrong passcode" or "BOARD_KEY not set"**: the passcode in the app
and `BOARD_KEY` in Apps Script must match exactly. Copy it again with **Copy
passcode**, paste it into Script Properties, and deploy a new version.

**Sync says "older version without syncing"**, or blackout dates say **"older
version without blackout dates"**: paste the latest `Code.gs` into Apps Script
and deploy a new version.

**"Update check failed"** at the bottom of the page: usually no internet
connection. Click **Try again**, or download the newest installer from the
[releases page](https://github.com/Benny-Lucier/nanas-corner-manager/releases/latest).

**Fonts look plain**: the app loads its fonts from Google Fonts. Without
internet it uses your computer's default fonts; everything still works.

---

## For developers

Requires [Node.js](https://nodejs.org) 18 or newer.

```sh
git clone https://github.com/Benny-Lucier/nanas-corner-manager.git
cd nanas-corner-manager
npm install
npm run app      # run the desktop app from source
npm run dist     # build the Windows installer into dist/
```

The dashboard itself is a dependency-free Node server (`server.js`) with a
plain HTML/JS front end (`public/`). The desktop app (`electron/main.js`) runs
that server inside the app on a random local port and shows it in its own
window.

You can also run just the server, with no `npm install`:

```sh
node server.js   # opens http://localhost:3000 in your browser
```

On Windows, `start-windows.cmd` does the same. In this mode data is stored in
`data/` next to `server.js` (ignored by git, so customer details are never
committed). Settings: `PORT=4000` to change the port, `HOST=0.0.0.0` to let
other devices on your network connect (there's no login, so home Wi-Fi only).

### CSV import format

The header row must contain these columns (exact names, any order):

```text
Received, Status, Offering, Preferred date, Backup date, Time of day,
People, Name, Email, Phone, Notes
```

Dates can be `YYYY-MM-DD`, `MM/DD/YYYY`, or spelled out (`December 5, 2026`).
Status must be New, Confirmed, Completed or Declined; anything else comes in
as New. Rows with no Name or no usable Preferred date are skipped.

### Releasing a new version

1. Bump `version` in `package.json`.
2. `npm run dist`
3. Create a GitHub release with the installer **and** `latest.yml` and the
   `.blockmap`. Installed apps read `latest.yml` to find updates, so a release
   without it isn't offered to anyone:

   ```sh
   gh release create v<version> dist/NanasCornerManager-Setup-<version>.exe dist/NanasCornerManager-Setup-<version>.exe.blockmap dist/latest.yml --title "v<version>" --notes "What changed"
   ```

   The release notes are shown in the app's update popup, so write them for
   the people using the app. Don't mark it as a draft or pre-release.
