# ISO Tracker

Log daily works, track hours per project on a dashboard, and make the monthly
ISO audit document: the **D&D/D/01 Design & Development Timing Plan**, exported
as an Excel file in the same layout as the paper form.

One Ionic + Angular code base runs as a **web app** (browser) and as an
**Android app** (Capacitor).

## Run it

```bash
cd ~/Projects/ISO/iso-tracker
nvm use              # Node 24, from .nvmrc (Angular 22 needs Node 22.22+ or 24.15+)
npm run tracker      # builds the app, starts the sync agent, opens http://localhost:4321
```

Use the app at **http://localhost:4321** every day. Each browser address keeps
its own data, so stay on one address.

A public copy is deployed to **https://bjsuresh.github.io/iso-tracker/** by
`.github/workflows/deploy-pages.yml` on every push to `main`. Sync from Claude
Code doesn't work there: the sync agent only answers the app it serves on this
computer.

## Cloud sync

Each device keeps its own data until you sign in to **cloud sync** (Settings →
Cloud sync) with the same account on each: then the phone app, localhost and the
public site all have the same works, projects, ISO docs and settings. The server
is in [`server/`](server/README.md); see there to run it and deploy it for free.

The first time a device with data signs in to an account that has data, the app
asks: **Merge** keeps both, and where the same item was changed in both places
the later change wins; **Use cloud data** replaces the device's data. While
signed in, deleting deletes everywhere; Settings → Delete all data offers
*This device only*, which signs the device out first.

For development, `npm start` runs the dev server at http://localhost:4200. It
forwards `/api` to the agent, so run `npm run agent` in a second terminal to
test Sync there.

## Sync from Claude Code

Tap **Sync** on the Dashboard or Daily works. The sync agent
(`tools/sync-agent.mjs`) reads two things on this computer:

- **Claude Code sessions:** `~/.claude/projects`, plus the Windows drive's
  `C:\Users\Suresh\.claude\projects` when it is mounted.
- **Git commits:** your commits in the project folders those sessions worked in.

It makes **one work for each project folder you worked in each day**:

- **Hours:** the time between Claude messages. A pause up to 30 minutes counts
  as work, and you can change that limit in Settings. Hours are rounded to a
  quarter hour. A day with commits but no Claude session counts 1 hour per
  commit, at most 4 hours.
- **Work done:** the session titles, else the commit subjects. The commits go
  in the comment.
- **ISO activity:** *Program development*, or *Design validation including
  testing* when most prompts are about testing.

The review screen lists what was found. For each item you can:

- choose a project (or add a new one, or ignore the folder)
- fix the hours, activity and text
- tick the items to add

The project you choose for a folder is remembered. After that, **Sync runs by
itself when the app opens** and adds those folders' work without asking. New
folders wait for you, shown as a count on the Sync button.

What Sync does with works already in Daily works:

| You did this | Next sync |
|---|---|
| Nothing | Updates the hours if more work was found |
| Changed a synced work | Keeps your version |
| Deleted a synced work | Doesn't add it again (you can still tick it) |
| Added works by hand | Leaves them alone |

The agent sends the app only session titles, commit subjects, times and
counts. Your prompts never leave the computer. It listens only on this
computer unless you start it with `--lan`.

Settings live in `tools/sync-agent.config.json`, made on first run:

- `claudeDirs`: the folders with Claude sessions
- `driveMap`: where the Windows drives are mounted
- `gitAuthors`: which commit authors are you (empty means your git name and email)
- `extraRepos`: more repos to read commits from

On Windows, run `npm run tracker` the same way. `driveMap` isn't needed there.

**Phone:** run `npm run tracker:lan` on the computer. It prints the address
(for example `192.168.1.20:4321`) and a token. Enter both in the phone app
under Settings → Sync from Claude Code. The phone must be on the same Wi-Fi.

## Monthly workflow

1. **Every day:** Daily works → **+** → date, project, ISO activity, what you
   did, hours, In progress / Completed. "Recent" chips refill a task you
   logged before.
2. **Dashboard:** hours this month, a calendar of daily hours, hours by project
   and by ISO activity, and 12 months of hours. The "ISO docs for <month>" card
   lists each project you worked on and whether its doc is made.
3. **Month end:** tap **Make doc** (or ISO docs → **+**). The doc is built from
   the daily works:
   - one row per ISO activity, with the tasks as the second line
   - start and end dates from the first and last work
   - week columns set to InProgress, or Completed for a week where a work was
     marked Completed
   - actual development and testing hours added up
4. Check the doc, edit any field, and tap a week cell to change it. Then tap
   **Excel** for the D&D/D/01 file, or the printer icon for a PDF. Set the doc
   to Submitted and then Approved as it moves through the audit.

## Where data is kept

Only on the device: IndexedDB in the browser, or the app's storage on the phone.
The web app and the phone app each keep their own data.

- **Settings → Export backup file** saves everything as one JSON file. Export
  one often.
- **Import backup file → Merge** brings data from the other device (for
  example the phone's works into the web app). **Replace** makes the file your
  only data.
- **Export all daily works (CSV)** opens in Excel.

## Past ISO sheets

The 17 sheets in `~/Projects/ISO` (2025 and 2026) are in
`public/seed/history.json` and load on first start. They show under ISO docs as
*Submitted* and feed the "Hours per month" chart.

The **SAMA Website Nov 2026** sheet had Jun/Jul/Aug month headers but
November dates. It was imported as Sep/Oct/Nov, and the doc carries a note
saying so.

To add new sheets to that history file:

```bash
PY=~/Projects/Supra_Web_Reporter/venv/bin/python   # any Python with openpyxl
cd ~/Projects/ISO
$PY iso-tracker/tools/import_history.py iso-tracker/public/seed/history.json 2025/*.xlsx 2026/*/*.xlsx
```

Then use **Settings → Load past ISO sheets** in the app. It adds only sheets
that aren't there yet.

`tools/build_template.py` rebuilds `public/templates/dd-plan-template.xlsx`,
the blank form the Excel export fills, from any filled 2026 sheet.

## Android app

**On this laptop:**

```bash
npm run android:apk      # builds the web app, syncs it into android/, builds the APK
```

The result is `ISO-Tracker-<version>-debug.apk` in this folder.

The tools it needs are in `~/Android`:

- JDK 21 in `jdk-21`
- Android SDK 37 and build-tools 37.0.0 in `Sdk`

Gradle keeps its downloads in `~/.gradle`. Java here times out on IPv6, so the
script makes Gradle use IPv4.

**Install on a phone:**

1. Copy the APK to the phone (USB, Drive or WhatsApp to yourself) and open it.
2. Allow "Install unknown apps" for the app you opened it from.

The phone needs Android 8.0 or later. This is a debug build, signed with this
laptop's debug key (`~/.android/debug.keystore`). A newer APK from this laptop
installs over the old one and keeps the data. An APK built on another computer
has a different key, so you would have to uninstall first, which deletes the
app's data. Export a backup before you do that.

**On Windows with Android Studio:** run `npm run android:open`, then use
**Build → Build App Bundle(s) / APK(s) → Build APK(s)**.

On the phone, **Excel** and **Export backup** open the share sheet, so you can
save to Drive or send by mail or WhatsApp. To use **Sync** on the phone:

1. Run `npm run tracker:lan` on the laptop.
2. In the phone app, go to Settings → Sync from Claude Code and enter the
   address and token it prints.

## Code map

| Path | What |
|---|---|
| `src/app/core/models.ts` | Data types: Project, Work, IsoDoc, Settings |
| `src/app/core/iso.ts` | Builds a doc from works; print layout |
| `src/app/core/excel-export.ts` | Fills the D&D/D/01 Excel template (ExcelJS) |
| `src/app/core/store.service.ts` | All data, saved to IndexedDB; backup import/export |
| `src/app/core/sync.service.ts` | Sync: asks the agent, matches folders to projects, writes works |
| `src/app/pages/sync.modal.ts` | Sync review screen |
| `tools/sync-agent.mjs` | Sync agent: reads Claude sessions and git commits, serves the app |
| `src/app/pages/` | Dashboard, Daily works, ISO docs, doc editor, Projects, Settings |
| `tools/*.py` | Import past sheets, rebuild the Excel template |
