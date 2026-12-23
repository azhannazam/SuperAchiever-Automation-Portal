# SuperAchiever FAG

A performance portal for the SuperAchiever insurance agency group. The admin uploads the weekly case report (Report 316) and the agent master listing. Every agent then sees their own cases, rankings, contest progress and alerts, on a PC or a phone, in Malaysia time. It runs on free hosting.

![The admin dashboard](docs/screenshots/dashboard.png)

*All screenshots use made-up demo data: "Test Agent" names and example.test emails.*

## 1. What problem does it solve?

The agency tracked cases, rankings and contest targets in spreadsheets. Each week someone filtered the company's Report 316 by hand, added up AFYC per agent, credited it up the leader hierarchy, and checked each contest memo's rules one agent at a time. Agents waited for the numbers and could not check their own progress.

The portal does this once per upload. The admin drops in the report, and every figure is recalculated from the same rules for everyone.

## 2. What makes it different?

- **One set of rules, written down once.**
  - Each case status belongs to exactly one category, and postponed counts as pending.
  - AFYC = approved + pending.
  - Approved cases count on their in-force date, all others on their submission date.
  - Months follow Malaysia time.
  - Transfers credit the new leader from the transfer date.
  - The same functions drive the dashboard, leaderboards, exports and contests, so the pages always agree.
- **Contest rules come from the official memos.** Eight 2026 campaigns are encoded, including eNAC, AIT, All-Stars, Consistent Club and Grow Big. Each requirement shows its target, current value and what is missing. Each card links to its memo PDF.
- **The upload is forgiving.** The importer finds the header row by itself and reads .xlsx, .xls and .xlsb. It understands Malay month names, "RM (200)", trailing minus signs and placeholder codes. Re-uploading the same report never duplicates a case.
- **Agents link their own login.** At sign-up an agent enters their agent code. It links only if their email matches the master listing; otherwise the admin links it by hand.
- **Privacy in the database, not just the screen.** Signed-out visitors can read nothing. Agents cannot read each other's email addresses. Only the admin can upload or change cases and agent records.

## 3. Architecture

```mermaid
flowchart LR
  B["Browser<br/>PC or phone, installable"] -->|pages| V["Vercel<br/>React app"]
  B -->|login, data, files| S[("Supabase<br/>Auth · Postgres with row rules · Storage")]
  B -->|admin uploads, with login token| R["Render<br/>FastAPI importer, one worker"]
  R -->|service key| S
  G["GitHub Actions<br/>every 2 days"] -->|keep-alive| R
  G --> S
```

- The website reads data straight from Supabase. Table permissions and row rules decide what each person may see.
- The importer on Render is only for the admin. Every request must carry an admin's Supabase login token, and other websites cannot call it.
- The importer writes with the service key, so it never runs in the browser.

## 4. Features

- **Dashboard:**
  - Month-to-date and year-to-date cases and AFYC, with the date of the last upload.
  - Live rankings.
  - For the admin, counts of active, terminated and suspended agents.
- **Cases:** Today's Cases plus the full archive, with filters by date, status and frequency, and search. Export to styled Excel or CSV.
- **Leaderboards:** rankings for GAD, AD, AGM and Agent, with production credited up the hierarchy, a production trend chart and team details.
- **Contests and memos:**
  - Each agent's progress in every 2026 campaign, with the reason for each requirement.
  - The memos open, download and print from the app.
  - The admin can upload persistency and CPD figures.
- **NAIS 2026:** tier rankings for the national award.
- **Alerts:** pending-case reminders. The admin can notify an agent directly.
- **Product info:** brochures and slides for each product, uploaded by the admin.
- **Reports (admin):**
  - Upload Report 316 and the master listing, with live progress.
  - Upload history.
  - Link or unlink agent logins.
  - Whole-database exports.

| | |
|---|---|
| ![All cases with filters](docs/screenshots/cases.png) | ![Contest progress for an agent](docs/screenshots/contests.png) |
| ![Leaderboards](docs/screenshots/leaderboards.png) | ![Admin data console](docs/screenshots/reports.png) |

On a phone:

<img src="docs/screenshots/phone-dashboard.png" alt="An agent's dashboard on a phone" width="260"> <img src="docs/screenshots/phone-contests.png" alt="Contests on a phone" width="260"> <img src="docs/screenshots/phone-leaderboards.png" alt="Leaderboards on a phone" width="260">

## 5. Technologies

| Part | Used |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query, Recharts, SheetJS |
| Backend | Python, FastAPI, openpyxl, pyxlsb, xlrd, supabase-py |
| Data and login | Supabase (Postgres, Auth, Storage) |
| Hosting | Vercel (website), Render (importer), GitHub Actions (keep-alive, CI) |
| Quality | Vitest, Testing Library, pytest, ESLint |

Every service is used on its free plan.

## 6. Installation

You need Node.js 22, Python 3.11 to 3.13, and a free [Supabase](https://supabase.com) project.

```bash
git clone https://github.com/azhannazam/SuperAchiever-Automation-Portal.git
cd SuperAchiever-Automation-Portal
cp .env.example .env        # then fill in the Supabase URL and keys
```

1. In Supabase, open the **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql). It creates the tables, functions, row rules and the product storage bucket.
2. Sign up in the app, then run the last line of that file with your email to make yourself the admin.
3. Upload the master listing first, then Report 316.

The files in `supabase/migrations/` are the history of changes made to the original project. A new project needs only `schema.sql`.

## 7. Run it locally

```bash
npm ci
npm run dev                  # website on http://localhost:8080
```

In a second terminal, start the importer (needed only for uploads):

```bash
cd python_engine
python -m venv venv
venv/bin/pip install -r requirements.txt          # Windows: venv\Scripts\pip
venv/bin/python -m uvicorn api:app --port 8000    # Windows: venv\Scripts\python
```

Sign in as the admin and open **Reports** to upload.

<details>
<summary>For development</summary>

- The importer reads the same `.env` as the website. It needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, and **the service key must never be given to the website**.
- `ALLOWED_ORIGINS` lists the websites that may call the importer. The default is the local dev server.
- `ENABLE_API_DOCS=1` shows the API docs at `/docs`.
- `AUTH_DISABLED=1` skips the admin check, for local testing only.

| Check | Command |
|---|---|
| Type check | `npx tsc --noEmit -p tsconfig.app.json` |
| Web tests | `npm test` |
| Lint | `npx eslint .` |
| Production build | `npm run build` |
| Importer tests | `cd python_engine && venv/bin/pip install -r requirements-dev.txt && venv/bin/python -m pytest` |

CI runs the type check, both test suites and the build on every pull request.
</details>

To put it online for free, follow [docs/DEPLOY.md](docs/DEPLOY.md). It takes about 20 minutes.

## 8. Use it on a phone

Open the site's address on the phone and sign in. In Chrome choose **Add to Home screen**; in Safari choose **Share**, then **Add to Home Screen**. It then opens full-screen like an app.

Every page is built for screens from 360 px wide: tables scroll inside their own box, and menus and dialogs fit the screen. If the connection drops, the app shows a Reload button instead of a blank page.

## 9. Testing

Each of the six phases of the rebuild was checked by a separate QA pass before moving on.

| Suite | Result |
|---|---|
| Web unit and page tests | 234 passed (6 skipped by design) |
| Importer tests | 107 passed |
| Layout check in a real browser | Every page at 360, 375, 768 and 1366 px, as admin, agent and signed out: no sideways scrolling, dialogs fit, no console errors |
| Database rules | Checked against the live database as signed-out, agent and admin, inside transactions that were rolled back |

The contest tests check each campaign's rules at its boundary dates against the memos.

## 10. Known limitations and future improvements

- **Persistency and CPD come from a separate upload.** Until the admin uploads them, those contest requirements show N/A. The lapse ratio assumes 0% when the report has no lapsed or surrendered policies.
- **Some campaigns can't be fully checked.**
  - Grow Big's growth target needs 2025 figures, which are not in the data.
  - AIT Summit and AIT Star have no memo yet.
  - Recruit counts for leader tiers use the leader's own introductions.
- **The free importer sleeps.** On Render's free plan it stops after 15 minutes without use, so the first upload after that waits about a minute. Uploads are limited to 100 MB; for a larger report, save it as .xlsb.
- **Agents can see every agent's name, code and rank,** because rankings need them. Emails are hidden from agents.
- The free Supabase project pauses after a week without activity. The keep-alive job prevents this, but GitHub switches it off after 60 days without commits.

---

All rights reserved. No licence has been chosen for this code yet.
