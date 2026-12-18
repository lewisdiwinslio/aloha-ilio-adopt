# Aloha ʻĪlio notifications

A Cloudflare Worker that sends opt-in phone notifications for the Aloha ʻĪlio adoption app. It stands alone: it shares no code, storage or keys with any other app.

- **What it sends** (each visitor chooses):
  - **New dogs:** when a new dog is listed.
  - **Adoption events:** the morning before each event.
  - **Favorites:** when a dog the visitor saved gets an adoption pending or finds a home.
- **How it works:** every 10 minutes it reads the app's public data, the same feed the app shows. The first run only records the current dogs, so existing dogs aren't announced as new.
- **What it stores:** each phone's push address, its chosen notification types, and the IDs of the dogs it saved. No names, emails or phone numbers.
- **Setup in Cloudflare:**
  1. Create one KV namespace, put its ID in `wrangler.toml`, and bind it as `NOTIFY`.
  2. Import this repo as a Worker with the root directory set to `notify`.
  3. The cron schedule comes from `wrangler.toml`. There are no secrets to add.
- **Moving it to the rescue's own Cloudflare account:** repeat the setup there, then change `api` in `NCFG` in `index.html` to the new address. Phones that already turned notifications on will need to turn them on again.
