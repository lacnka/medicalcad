# CairnMEDICAD

A hospital command centre that runs in the browser: ambulance dispatch on a street map, emergency department board, beds, patient charts, orders, medications, surgery, code recorder, handoff, logbook, reports and an audit log.

It starts empty. You create the hospital and its first administrator, then add your own wards, beds, ambulances and staff.

> **Not a certified medical device.** Real patient records need a system approved for that where you work. The scoring, dose and allergy rules are simplified and need clinical review.

## Put it on GitHub Pages

1. Go to **Settings → Pages** in this repository.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Pick the branch that holds these files and the **/ (root)** folder, then **Save**.

The site appears at `https://<your-username>.github.io/<repository-name>/` after a minute or two. You can also just open `index.html` on your computer.

## First run

1. Open the site and create the hospital: its name, your name, a username and a password.
2. **Write down the recovery code.** It is the only way back in if every administrator forgets their password.
3. Follow the checklist: hospital location, beds, ambulances, staff.
4. Give each person their username and temporary password. They choose their own at first sign-in.

To train people first, use **Settings → Add practice data**. It adds fictional patients and calls beside your own setup, and removes them again in one step.

## Moving from another CAD

Go to **Import data** (administrators only) and drop in the CSV files your old system exports, all at once if you like.

- **What it takes:** patients and visits, allergies, problems, medications, vitals, lab and imaging results, notes, calls, ambulances, beds, staff accounts, surgery cases and logbook entries.
- **Column names don't have to match.** Common ones are recognised and you can correct the rest. Columns with no place of their own can be kept as extra details.
- **Nothing is saved until you press Import.** First you see how many records each file adds, which are already here, and which rows have problems and why. Problem rows can be downloaded, fixed and imported again.
- **Dates like 03/04/2024** can be read two ways. The page says how it is reading them and lets you switch.
- **Charts are matched by MRN,** or by name with date of birth. A row that matches nobody, or more than one person, is left out rather than guessed.
- **Staff get new temporary passwords,** which you download once. Old passwords are never imported.
- **Importing a file twice** doesn't add its records twice, and any import can be undone.

Files are read in the browser and never uploaded. Excel workbooks need saving as CSV first, one sheet per file.

## What's in it

| Area | What it does |
|---|---|
| Accounts | Username and password for each person, seven roles, automatic sign-out |
| Overview | One queue of everything that needs a person, worst first, with the fix one click away |
| Dispatch | Call queue, street map with address search, closest-unit suggestions, typed commands, timestamps from call to handover |
| My unit | The ambulance crew's screen: their call, directions, one large button for the next status |
| ED board | Triage with ESI suggestion, inbound ambulances, a strip showing where each patient's time went |
| Beds | Drag patients to beds; cleaning, closures and isolation |
| Chart | Vitals trends with NEWS2, orders and results, medications, signed notes, timeline |
| Orders | Order sets, allergy stops, interaction hints, co-signature, department worklists |
| Medications | Wristband match, a second person's password for high-alert drugs, early and overdue doses |
| Surgery | Room schedule with sign in, time out and sign out |
| Code recorder | One-tap events, CPR and epinephrine timers, metronome, record filed to the chart |
| Handoff | I-PASS with say-back by the receiver |
| Logbook | Signed shift entries, follow-ups, CSV export |
| Audit log | Every action, hash-chained so that edits made outside the app show up |

### Dispatch commands

Press `/` on the Dispatch page.

| Command | Meaning |
|---|---|
| `N Chest pain / 4 Alder Street` | New call |
| `A M2 1021` | Assign unit M2 to incident 1021 |
| `EN` `OS` `TR` `AH` `AV` `OOS` + unit | En route, on scene, transporting, at hospital, clear, out of service |
| `C 1021 text` | Add a note |
| `X 1021` | Close |

`Ctrl K` (or `⌘ K`) finds patients, pages and actions anywhere.

## How accounts protect the data

- Records are compressed and encrypted (XChaCha20-Poly1305) before they reach the browser's localStorage.
- The key is stored only in locked form, once per account. Each copy opens with that person's password, stretched with PBKDF2 (600,000 rounds). A wrong password can't open anything.
- Repeated wrong guesses slow the sign-in screen down and appear in the audit log.
- Backups stay encrypted and open with the accounts they were saved with.

## Limits

- **Data stays in one browser on one device.** Tabs stay in sync, but other devices don't see it. Sharing needs a server, which GitHub Pages doesn't provide.
- **Clearing site data erases everything.** Download backups from Settings; the overview reminds administrators weekly.
- **Roles shape the screens.** Someone signed in who knows how to use browser developer tools could get around them, because there is no server to refuse. The audit chain likewise reveals ordinary tampering, not a determined insider.
- **Turning an account off** blocks new sign-ins here. It does not lock backups that person already has.
- **Map and address search use OpenStreetMap**, so the areas viewed and the addresses searched go to its servers. Nothing else leaves the browser. Travel times are estimates from distance, not routes or traffic.
- **Storage is about 5 MB** after compression. Settings shows the use. Other sites on the same `github.io` address share it.
- **Allergy and interaction checks cover common classes only.** The app says when something was not checked.

## Code

Plain HTML, CSS and JavaScript with no build step. `js/core.js` holds encryption, accounts, storage and the audit log; `js/clinical.js` the scoring, lab ranges and drug rules; `js/map.js` the map; `js/import.js` the CSV import; `js/seed.js` the practice data; `js/views/` the pages. `vendor/` holds noble-ciphers, fflate and Leaflet (licences in `vendor/LICENSES.txt`).

With Playwright installed, run the browser tests with `PART=1 node tests/smoke.js`, and the same with `PART=2` and `PART=3`.

The typeface is Atkinson Hyperlegible, made by the Braille Institute so that look-alike characters such as 0/O and 1/l/I stay distinct (SIL Open Font License, `fonts/OFL.txt`).
