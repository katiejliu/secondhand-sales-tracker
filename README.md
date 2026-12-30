# Secondhand sales tracker

Secondhand is a mobile-friendly ledger for marketplace sales and clothing purchases. It runs locally with fictional records or syncs across devices using your own Supabase account. No sales data is included in this repository: you choose what goes into your tracker.

## Live site

**https://katiejliu.github.io/secondhand-sales-tracker/** is built from `main` by `.github/workflows/pages.yml`.

Anyone can create a free account there with an email and a password. The app adds no password rules; Supabase itself requires at least 6 characters. Each account starts blank, and its sales, purchases, photos and workbook archives are readable only by that account (Supabase row-level security). Sign in with the same account on your phone and computer to sync. Accounts are created immediately without a confirmation email, because Supabase's built-in email only reaches the project's own team: addresses aren't verified, and **password reset emails only work for the project owner** until a custom SMTP provider is configured (see "Optional: open registration" below). There is no CAPTCHA; Supabase's built-in auth rate limits are the only abuse protection.

On sign-in, **Stay signed in on this device** is optional. When checked, Supabase's session is kept across browser restarts and refreshed until sign-out or expiration; use it only on a device you trust. When unchecked, the session is limited to the current browser tab's session (including reloads). Signing out removes the active stored session. Browsers may restore session tabs after restarting; clear browser site data if using a shared device. Existing sessions from before this option remain signed in until sign-out or expiration. No password is stored by the tracker.

Sales can be tracked in two separate views with their own totals: **Sales** (resale) and **Paintings & ornaments**. Choose the view with **Track in** when adding a sale or mapping a sheet; you can move a sale later by editing it. Signed-in users can change their password under **Backup and accounts**.

If you used the earlier browser-only version of the site, your records are still in that browser. Sign in, open **Backup and accounts**, and choose **Move this browser's records into my account**. Duplicates are skipped and nothing is deleted from the browser.

## Try it locally without an account

Install [Node.js](https://nodejs.org/) 22.12 or newer, unzip the archive, open a terminal in `sales-tracker`, then run:

```sh
npm ci
npm run dev
```

Open the loopback address printed in the terminal (normally `http://127.0.0.1:5173`). With no `.env.local` file, the site starts in **Local demo** mode with fictional entries. Demo edits, imports and photos stay in that browser's local storage; they won't sync or carry into a cloud account. Clearing site data removes those edits. Don't use demo storage as the only copy of your real records.

The separate `secondhand-demo.html` is a quick preview you can download and open in a browser without Node.js. Some browsers restrict saving changes for locally opened HTML files; use the local server steps above for a full demo. Don't deploy the demo HTML or import personal records into it.

### Start a blank local ledger without a cloud account

On a computer and browser profile you don't share, run this from the source folder with no Supabase settings in `.env.local`:

```sh
VITE_LOCAL_PRIVATE=true npm run dev -- --port 4177 --strictPort
```

Open `http://127.0.0.1:4177` in that same browser profile. The **Private local** view starts blank and stores edits, photos, and workbook archives only in that browser. It has no sign-in or sync. Always use the same address, port and browser profile for that ledger. Browser storage limits are smaller than cloud limits, and clearing site data removes these records; keep the original workbook and don't rely on this as your only copy.

## Use the tracker

- **Add entry** opens one form with a choice of **Sale** or **Clothing purchase**. Pick a category suggestion or type your own. Sales ask for one amount: **Amount you made**, meaning what you got after any platform fees. Add what you paid for the item in the optional notes if you want to remember it. Sales also support a platform, date, quantity, currency and one photo. Paintings & ornaments entries can also store a customer name.
- In **Paintings & ornaments**, Add entry and Edit use Item (Painting, Ornament or Other), Description, Size, Customer name, Date and Price, with an optional item photo. Existing photos are kept unless replaced or removed. New entries use the selected dashboard currency. Older entries retain their original name and other recorded details and costs, including unknown dates; the item type remains unrecorded unless it is clear from the old name or you choose one. Size and item type are searchable and included in the art Excel export.
- **Review older artwork fields** previews suggested changes for recognizable legacy imports before applying them. Existing notes, customer, date, amounts and original provenance are retained; ambiguous types remain unrecorded. Entries changed elsewhere since the preview are skipped rather than overwritten. Review the suggestions before applying.
- **Platform** suggests Vinted, Facebook Marketplace - Local, Facebook Marketplace - Shipping, Facebook Group, Depop and others. Recognized names are capitalized for display without changing stored entries; custom names remain as typed. Differently recorded names stay in separate groups, with their recorded spelling shown if needed to distinguish them. Older entries recorded only as "Facebook Marketplace" are shown as "Facebook Marketplace (local or shipping not recorded)" until you edit them.
- **Search** is separate for Sales, Paintings & ornaments and Clothing purchases. It searches names and descriptions; sales also search platform, category and notes, paintings include customer names, and purchases include store and category. Searches ignore letter case and update the displayed totals. Use **Reset filters** to clear the active sales search, or **Clear search** for purchases.
- The art tab's **Item** filter offers Painting, Ornament, Other and Not recorded; All items includes older entries with no known type. Other is distinct from Not recorded. Sales-specific platform, category and location filters do not restrict artwork.
- **Items in this sale** defaults to 1. When an imported row has no quantity, it's set to 1 and the note "Quantity assumed 1 (not recorded)" is added so the assumption stays visible.
- **Sold from North Carolina** is an optional checkbox on each sale. Older entries show as "not recorded" until you tick or untick it, so they aren't counted as not-NC by mistake. On the Sales tab, the Sold from NC summary shows amount made and known item count for explicitly marked entries matching the current report filters; it notes unknown quantities and amounts. Use **Show only NC sales** or the Sale location filter to see and edit those entries, or include only them in filtered exports. The location filter does not apply to Paintings & ornaments. Reset filters on Sales returns to all locations.
- The app suggests a category when it finds a clear keyword in the item name or description. It does this in the browser, without AI credits or a request to an outside service. Manual categories take precedence. Review the suggestion or choose a category yourself when there is no clear match.
- Paste an optional HTTPS marketplace listing URL into a sale. Edit or remove it anytime; the **Listing** link opens the original page in a new tab. No marketplace account is connected and the site does not read listing details automatically.
- **Amount made** adds up the sale amounts you entered. It is not profit unless you've subtracted what you paid. Older entries keep any fees, item costs or linked purchase costs recorded earlier, and those are still subtracted; the dashboard shows how much. It is not a tax calculation. Amounts are reported in one currency at a time, without conversion. The period filter defaults to **This year**; year-only records for the current year are included.
- **Clothing purchases** tracks purchase spending separately. The top of the tab shows the selected year (this year by default): money spent, items bought and that year's purchases, each with Edit. Purchases linked to a sale are highlighted **✓ Resold** with what they sold for and a **View sale** button; an unlinked purchase may still have been resold. **All years** shows items bought and money spent per year, newest first; purchases have no quantity field, so each entry counts as one item (a haul entered as one line counts once), and entries with an unknown cost are counted but not added to spending. Click **Resell** next to a purchase to start a sale with that purchase already linked, or choose it from the optional purchase field on a sale. The purchase's cost replaces manual item cost so it is counted once. A purchase can link to one single-item sale in the same currency. Updating the purchase cost also updates the linked sale's amount made. Unlink the sale before deleting a purchase or changing its currency.
- **Reuse activity** reports known clothing and shoe quantities given a new home, overall and **per year** (newest first), plus how many tracked purchases were resold. Year-range rows such as 2014–2015 stay as their own range instead of being split. Sales with an unknown quantity are listed separately rather than guessed. These are counts, not water, carbon, or waste savings: resale may not displace a new purchase, and many entries are bundles without garment types or weights, so there isn't enough data for a defensible estimate.
- Listing photos are not pulled from links automatically. Marketplaces don't offer a supported way for a free static site to fetch them (sign-in, bot protection, terms of service and browser CORS rules), and a server-side fetcher would add cost and security risk. Save the photo from the listing and upload it as the item photo.
- **Reports**: earnings over time are listed newest first. Click a category, platform or period in **Earnings over time** to see its sales; each one has an **Edit** button. On Sales, category and platform lists also have **Show in sales log** to filter the log. **By platform** shows the average amount per item and per clothing item, using known quantities only. **Reset filters** restores This year and clears the active search and filters.
- Negative amounts (for example money paid back) are kept as entered and shown in red. Rows that only have a year range (for example 2014–2015) count only in All time or in a custom period covering the whole range.
- Paintings & ornaments stay in their own tab and are not included in the Sales totals, log, or platform averages.
- Photos are resized to a maximum of 960 pixels on the longest side and stored as compressed JPEGs. Use JPEG, PNG or WebP if your browser cannot decode an original photo format, such as HEIC.

## Optional: import your Sales.xlsx

In the Sales view, select **Import workbook**, then choose the file. **Review source worksheet rows** shows cell values, row numbers, and Excel formulas without running them. In synced mode, **Archive the complete workbook privately** preserves the original bytes, including every sheet, formula and unsupported record. You can reopen or download that exact copy later. This does not add anything to your sales totals. A workbook is limited to 5 MB; don't archive a file that contains unrelated information you don't want in your account.

**Import sales** is a separate step. The app reads the workbook locally and does not change it. Before turning rows into tracked sales:

- Confirm the currency and whether `price` is the **gross total** or the **payout after fees** for the whole row. The importer suggests USD and payout for this layout. It marks each Excel sale **Needs review** and leaves unreviewed rows out of reports by default. Review exceptions in the sales log, correct the amount type, and uncheck **Still needs review** when you trust the row. Confirm whether to include rows marked `mine = no`. Add missing quantities when known.
- Only the `2025` and `2026` tabs with the supported marketplace layout import automatically. To bring in **any other sheet**, open **Review source worksheet rows**, pick the sheet, and use **Add rows from this sheet**. Choose whether rows are sales or purchases, the amount and description columns, and a fixed year or a column of year headings (plus an optional date or month column). Suggestions come only from the sheet's own whole-column `SUM` formulas, and **Preview mapping** compares the result with that total. Rows that look like totals, have text, negative or (optionally) zero amounts, or have no year are skipped and listed by row number. Running totals, cost lists and notes outside the chosen columns are not imported. Every added row is marked **Needs review** and kept out of reports until you use **Mark shown as reviewed** or edit it. Re-adding the same sheet and amount column skips rows already added.
- Clothing is mapped to **Clothing**. If column F contains item descriptions, verify it in the source preview and opt in to copy those descriptions and suggest categories for non-clothing rows. Unclear matches are filed under **Misc**. The app gives sales a sheet/row label you can replace. Worksheet summaries are not counted. Price formulas use their saved numeric results; the importer never evaluates formulas. No costs, photos, or exact dates are inferred. Find year-only rows with **All time** or a date range covering the full year, and edit them to add actual dates and costs.
- Re-importing the same workbook skips matching sheet/row keys without updating prior entries. Do not use this importer for unrelated workbooks or after inserting, removing, or reordering source rows. It is an initial migration, not a live spreadsheet sync. Real entries are not included in the demo or archive.

Other users can download the **sales CSV template** from the same dialog, copy in their own rows and import up to 500 records per CSV. Use ISO dates (`YYYY-MM-DD`), a currency code for each row, and gross totals without currency symbols. Keep the header row. Blank optional costs count as zero. Invalid records are reported and skipped. Re-importing the same CSV bytes skips duplicate rows; changed files are treated as new imports.

## Backups and moving to an account

Each tab has an **Export … to Excel** button at the top: Sales and Paintings & ornaments export entries matching their current filters and search; both Clothing purchases exports respect purchase search. The full **Export to Excel** at the bottom offers **All my records** (ignores searches), or the filtered option (uses the current tab's filters and each sales tab's own search; tab-specific filters apply only to their tab, and all purchases are included). Files have an About sheet. Unknown amounts and dates stay blank rather than 0, negative amounts and year ranges like 2014–2015 are kept, and text is stored as plain text so it cannot run as a formula. Photos are not included; a "Has photo" column marks which entries have one.

In the browser-only ledger, **Download a backup file** saves your sales, purchases, photos and workbook archives as JSON. Keep it private. After accounts are set up, sign in on the same site in the same browser and choose **Move this browser’s records into my account**, or use **Add records from a backup file** with a backup from another device. Moving copies records and keeps purchase links. Records already moved are skipped, so it’s safe to repeat. Nothing is deleted from the browser.

## Private phone and computer sync on free tiers

### 1. Set up Supabase

1. Create a project on the [Supabase Free plan](https://supabase.com/pricing). Keep the Data API enabled.
2. In your project's **SQL Editor**, paste and run the complete `schema.sql` from this archive against a fresh database. It creates private sales, purchases, and workbook archive tables with row-level security. Photos are part of a sale and have no public storage URL. The contents are readable and writable only by their owners through the authenticated app API. Archive copies and photos count toward the database limit.
   Existing installations must run `scripts/art-fields-migration.sql` before deploying the art form update. It adds nullable art fields without changing existing records. After that, run `scripts/art-other-migration.sql` before deploying the version that adds Other; it widens the item-type constraint without changing existing records.
3. Keep the **Email** auth provider enabled. In **Authentication → Users**, create your user with a strong password and mark the email as confirmed if your dashboard offers that option (or confirm it before signing in). Disable public signup under **Authentication**; there is no public signup screen in the app. Manage new accounts or reset passwords through Supabase.
4. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` to the project URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to its `sb_publishable_…` key. The URL and publishable key are public client configuration. **Never use a secret or service-role key.** Leave Supabase's Data API max rows at the default (or at least 250).
5. Restart `npm run dev`. The app should show a sign-in screen rather than the local demo. Sign in, add a fictional sale and a purchase first, then reload. Use a second account to check it cannot see the first account's records. Delete those sample entries when done.

### 2. Host the site

Build locally with the same `.env.local` file:

```sh
npm run build
```

Use [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/#drag-and-drop) on its Free plan: choose a Pages Direct Upload project and upload **only the `dist` folder**. Do not upload `.env.local`, the workbook, or the source archive. Open the assigned HTTPS `pages.dev` address on your phone and computer and sign in with the same account. Use **Refresh** or reopen the site to see changes from your other device. Your phone's browser can add the site to its home screen if you want a shortcut. Writes require an internet connection; the synced app is not an offline editor or real-time multi-user app. The hosted login page is public, not the records.

### 3. Optional: open registration to other people

Each account starts blank. Sign in to your own account and archive or import your workbook there; another user can only see and import data into their own account. The hosted build and the demo never include your actual data.

1. In Supabase **Authentication → URL Configuration**, set the Site URL to your deployed root URL and allow that exact URL as a redirect. Keep email confirmations enabled. Configure email delivery for real users: [Supabase's default SMTP is not intended for public production signup](https://supabase.com/docs/guides/auth/auth-smtp). Check any provider's terms and quotas before choosing a no-cost email service.
2. Set up [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) for your deployed hostname. In Supabase, enable CAPTCHA protection and configure the Turnstile **secret** there only. Put only its **site key** in `VITE_TURNSTILE_SITE_KEY`. Set `VITE_PUBLIC_SIGNUP=true` in `.env.local` (Turnstile is recommended but optional; without it the signup button still appears). Enable public signup in Supabase, rebuild and redeploy `dist`. Do not make the Supabase or Turnstile secret public.
3. Before sharing the URL, test sign-up and password recovery with two different email accounts. Verify a new account starts blank and can't view the other account's sales, photos, purchases, or archives. For an invite-only site, leave Supabase public signup off and `VITE_PUBLIC_SIGNUP=false`. Password reset emails still require working email delivery and the correct redirect configuration.

Supabase's free storage and bandwidth are shared across your users, not provided separately per account. Public traffic and photo/workbook uploads can exceed those limits. The tracker does not include per-account storage quotas or admin moderation tools. Accounts are isolated from one another, but project administrators and infrastructure providers can access stored data; this is not end-to-end encryption.

### Know the limits

The app itself has no subscription or paid API. The providers may change or end their free tiers. Check [Supabase pricing](https://supabase.com/pricing) and [Cloudflare's Pages limits](https://developers.cloudflare.com/pages/platform/limits/) before setting up; don't enable a paid plan if you want to avoid charges. Supabase Free currently lists 500 MB database space per project, 5 GB of egress and pausing after a week of inactivity. Compressed photos count toward the **database** size (not Supabase's separate file-storage quota). Keep the original workbook and make periodic backups through Supabase; don't treat the free tier as your only backup.

## Developer commands

```sh
npm test
npm run build
npm run preview
npm run build:demo
```
