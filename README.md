# MedicalCAD

A hospital command centre that runs entirely in the browser: ambulance dispatch, ED track board, beds, patient charts, orders, medications, surgery, code recorder, handoff, logbook, reports and an audit log.

Plain HTML, CSS and JavaScript. No build step, server, account or external request.

> **Demonstration and training software. Not a medical device.** All patients are fictional. Don't enter real patient information: there is no login security, and anyone who opens the browser can read the data. The clinical rules are simplified and need review by clinicians before any real use.

## Put it on GitHub Pages

1. Go to **Settings → Pages** in this repository.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Pick the branch that holds these files and the **/ (root)** folder, then **Save**.

The site appears at `https://<your-username>.github.io/medicalcad/` after a minute or two. You can also just open `index.html` on your computer.

## What's in it

| Area | What it does |
|---|---|
| Overview | One queue of everything that needs a person, worst first, with the fix one click away |
| Dispatch | Call queue, moving map, closest-unit suggestions, typed commands, timestamps from call to handover |
| ED board | Triage with ESI suggestion, inbound ambulances, a strip showing where each patient's time went |
| Beds | Drag patients to beds; cleaning, closures and isolation |
| Chart | Vitals trends with NEWS2, orders and results, medications, signed notes, timeline |
| Orders | Order sets, allergy stops, interaction hints, co-signature, department worklists |
| Medications | Wristband match, second checker for high-alert drugs, early and overdue doses |
| Surgery | Room schedule with sign in, time out and sign out |
| Code recorder | One-tap events, CPR and epinephrine timers, metronome, record filed to the chart |
| Handoff | I-PASS with say-back by the receiver |
| Logbook | Signed shift entries, follow-ups, CSV export |
| Audit log | Every action, hash-chained so that edits made outside the app show up |

### Dispatch commands

Press `/` on the Dispatch page.

| Command | Meaning |
|---|---|
| `N D3 Chest pain / Alder Street 4` | New call in map square D3 |
| `A M2 1021` | Assign unit M2 to incident 1021 |
| `EN` `OS` `TR` `AH` `AV` `OOS` + unit | En route, on scene, transporting, at hospital, clear, out of service |
| `C 1021 text` | Add a note |
| `X 1021` | Close |

`Ctrl K` (or `⌘ K`) finds patients, pages and actions anywhere.

## Limits

- **Data stays in one browser.** Tabs in that browser stay in sync, but other people and devices don't see it. Sharing between devices needs a server, which GitHub Pages doesn't provide. Move data with **Settings → Download backup**.
- **Roles guide people; they are not security.** Anyone can switch user.
- **The audit chain catches casual edits.** Someone able to run code in the browser could rebuild it.
- **Storage is about 5 MB.** Settings shows the use. Other sites on the same `github.io` address share it.
- **The allergy and interaction lists cover common classes only.** The app says when something was not checked.

## Code

`js/core.js` holds storage and the audit log, `js/clinical.js` the scoring, lab ranges and drug rules, `js/seed.js` the demo data, `js/views/` the pages. With Playwright installed, `node tests/smoke.js` runs the main workflows in a real browser.

The typeface is Atkinson Hyperlegible, made by the Braille Institute so that look-alike characters such as 0/O and 1/l/I stay distinct (SIL Open Font License, `fonts/OFL.txt`).
