# Memoir — Personal Discipline & Maintenance Assistant

**Making life simpler.**  
Zero-local-install cloud architecture: Pure Kotlin Android shell (no Expo) + Instant Web OTA + Cloudflare Workers & D1.

## Bundle Contents
- `/web`: Minimal light-theme UI with animated ribbon-fold splash screen, Universal Quick-Add, Today's Tasks, Horizon Radar, Routine Checkers, Memoir Proof Log, and Offline Queue.
- `/api`: Cloudflare Worker REST API + D1 SQLite `schema.sql` + nightly Roll Over cron.
- `/android`: Pure Kotlin WebView shell with 13 custom Notification Channels, 8 synthesized acoustic `.wav` chimes, 2-swipe snooze `deleteIntent`, `Yes/No` Completion Check, `RemoteInput` Everyday Chore reply, and reboot recovery.
- `/.github/workflows`: Cloud CI/CD for compiling the `.apk` on GitHub Actions and deploying `/web` + `/api`.

## Quick Cloud Setup (Zero Local Install)
1. **Cloudflare D1 & Worker:** Create a D1 database (`memoir-db`), run `api/schema.sql` in the Cloudflare D1 console, paste your `database_id` into `api/wrangler.toml`, and set an `API_TOKEN` secret.
2. **GitHub Repo:** Push this entire folder to a private GitHub repository. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to GitHub Secrets.
3. **Update Web URL:** Set your live Cloudflare Pages URL in `android/app/build.gradle.kts` (`WEB_APP_URL`).
4. **Download APK:** Run the **Build Memoir Android APK** workflow in GitHub Actions and install the generated `.apk` on your phone. Every future push to `/web` updates your app over-the-air in ~30 seconds.
