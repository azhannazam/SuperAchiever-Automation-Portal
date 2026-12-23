# Deploying SuperAchiever FAG for free

Three free services:
- **Vercel** hosts the website.
- **Render** runs the upload backend, which reads the Excel reports.
- **Supabase** holds the database and logins. It is already set up.

A scheduled GitHub job keeps the free Supabase database from pausing.

It takes about 20 minutes. Do the steps in this order, because each one needs an address from the step before.

---

## 1. Render: the upload backend

1. Go to <https://render.com> and choose **Get Started**, then **GitHub**. Sign in with the GitHub account that owns this repository. No card is needed for the free plan.
2. In the dashboard, choose **New +**, then **Blueprint**, and connect the `SuperAchiever-Automation-Portal` repository. Render reads `render.yaml` and proposes one service, `superachiever-api`.
3. Render asks for the values marked secret:

   | Name | Where to find it |
   |---|---|
   | `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role` key (**secret: never put it anywhere else**) |
   | `ALLOWED_ORIGINS` | Leave as `http://localhost:8080` for now. You'll change it in step 3. |

4. Choose **Apply**. The first build takes about 5 minutes.
5. Copy the service address, for example `https://superachiever-api.onrender.com`. Open `<address>/api/health` in a browser. It should show `"status":"healthy"`.

On the free plan the backend falls asleep after 15 minutes with no visits. The first upload after that waits about a minute while it wakes up.

Uploads can be up to 100 MB. If a very large report fails, save it as **Excel Binary (.xlsb)** in Excel and upload that instead. The file is much smaller.

## 2. Vercel: the website

1. Go to <https://vercel.com/signup> and choose **Continue with GitHub**. Choose the **Hobby** (free) plan.
2. Choose **Add New…**, then **Project**, and **Import** the `SuperAchiever-Automation-Portal` repository. Vercel detects Vite by itself.
3. Open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | Supabase Project URL |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase `anon` / publishable key (this one is safe to share) |
   | `VITE_API_BASE_URL` | The Render address from step 1, with no slash at the end |

4. Choose **Deploy**. When it finishes, copy the site address, for example `https://superachiever-fag.vercel.app`.

## 3. Connect the pieces

1. **Render** → `superachiever-api` → **Environment**. Set `ALLOWED_ORIGINS` to the Vercel address (no slash at the end), then save. Render restarts the backend by itself.
2. **Supabase** → Authentication → **URL Configuration**:
   - **Site URL**: the Vercel address.
   - **Redirect URLs**: add `<vercel address>/auth` and `<vercel address>/reset-password`.
3. **Supabase** → Authentication → **Providers** → Email: turn on **Secure password change**. This makes a signed-in person re-confirm before changing their password.

## 4. GitHub: keep-alive

Free Supabase projects pause after 7 days with no activity. The `keep-alive` workflow pings the site every two days.

1. On GitHub, open the repository's **Settings**, then **Secrets and variables**, then **Actions**, then **New repository secret**. Add three secrets:
   - `BACKEND_URL`: the Render address.
   - `SUPABASE_URL`: the Supabase Project URL.
   - `SUPABASE_ANON_KEY`: the `anon` / publishable key.
2. Open the **Actions** tab, then **keep-alive**, then **Run workflow**, to check that it passes.

GitHub switches scheduled jobs off after **60 days with no commits** to the repository, and emails you before it does. If that happens, open **Actions**, then **keep-alive**, then **Enable workflow**.

## 5. Check it works

- Open the Vercel address on a phone. Sign in, then add the site to your home screen.
- As the admin, open **Reports** and upload a small report. The status should move to "Complete".
- Sign in as an agent. **Reports** should not be available, and other agents' emails are not shown anywhere.

## Preview links

Vercel also makes a preview link for every branch. On those links you can sign in, but uploads are refused and email links (sign-up confirmation, password reset) open the main address. Only the main address is in `ALLOWED_ORIGINS` and the Supabase redirect list. Test uploads on the main address.

## Updating later

Merge to `main` and push. Vercel and Render both redeploy by themselves. Database changes live in `supabase/migrations/`. Apply new ones in Supabase → SQL Editor, oldest first.
