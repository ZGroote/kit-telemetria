# Website telemetry kit

**Know where your customers come from and where your marketing spend is paying back — cookie-free, with all data in your own database.** · **Português:** [README.md](README.md)

> **1-click live demo:** [https://zgroote.github.io/kit-telemetria/](https://zgroote.github.io/kit-telemetria/) — full dashboard with mock data, nothing to install *(offline: `painel/index.html?demo`)*.

[![Essential tab of the dashboard: summary with changes, visits by day against the previous period, and points of attention](docs/painel.png)](https://zgroote.github.io/kit-telemetria/)

- **Real privacy:** no cookies, no IP stored, and no personal data by default.
- **Conversion and forms:** shows reach and progression through the funnel and where people stop in each form.
- **Campaigns and return on your own data:** spend → contacts → CRM deals → revenue and return per $ (ROAS) by campaign.

| Option | What you get and the trade-off |
|---|---|
| **Google Analytics** | Full-featured and free. Uses cookies by default, keeps data with Google, and tying closed CRM deals back takes separate setup; complex when you only want the essentials. |
| **Plausible** | Simple and cookie-free. The hosted service is paid (the self-hosted edition is free); tracks revenue from on-site goals, but not closed CRM deals per campaign. |
| **Spreadsheet + gut feeling** | The real alternative for small businesses: costs nothing, but cannot tell where each customer came from. |
| **This kit** | Privacy + campaign → revenue (ROAS) on your own data. In return, you set it up ([15 min](#quick-start)) and run it on your free [Supabase](https://supabase.com) tier or VPS; misses visitors who block scripts. |

*Comparison written in December 2026; other products change.*

[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE) ![No cookies](https://img.shields.io/badge/cookies-none-brightgreen) ![No IP stored](https://img.shields.io/badge/IP-not%20stored-brightgreen) ![Free Supabase](https://img.shields.io/badge/cost-free%20Supabase%20tier-3ecf8e)

## Why use it

- **Privacy by default.** The script waits for valid project settings before sending events. Pending events stay in the tab, so a single-page visit that ends before the settings arrive is not counted. No cookies or stored IP addresses. To count visitors, the server uses a daily hash calculated with a random salt that is wiped the next day. In the default configuration, no one is tracked across days.
- **Your data, your database.** Everything lives in a Postgres database that belongs to you. You can query via SQL, export to CSV, or read via the API ([guide, in Portuguese](docs/api.md): Google Sheets, Excel, Metabase, Looker Studio).
- **Answers, not just numbers.** Goals and conversion rates by source, the largest drop in progression between SDK steps, buttons that appeared on screen that nobody clicked ("Ninguém clicou" / nobody clicked), and page sections that nobody reaches.
- **Knows where visitors came from, even when apps hide it.** Clicking a bio link on Instagram opens the website inside the app's in-app browser, which often arrives as "direct". The kit recognizes this case, as well as `utm` parameters, ads (`gclid`, `fbclid`…), search engines, social networks, and AI tools like ChatGPT.
- **Speed measured the way Google measures it.** LCP, INP, and CLS at p75, per site and per page, with zero configuration.
- **Lightweight and dependency-free.** A single script file, compatible with plain HTML, WordPress, React, Next.js, and Vue (route changes count as new pages automatically).
- **Production-ready.** Bot filter, rate limiting per visitor and per IP, allowed domains whitelist, text masking before storage (emails, Brazilian CPFs, tokens), and automatic cleanup of old data. Includes end-to-end tests and script tests in a real browser.

<table>
  <tr>
    <td width="68%"><img src="docs/painel-origem.png" alt="Volume × conversion: each source by visits and conversion rate, with the site average"></td>
    <td rowspan="2"><img src="docs/painel-celular.png" alt="Mobile dashboard"></td>
  </tr>
  <tr>
    <td><img src="docs/painel-funil.png" alt="Screenshot of an earlier version of the funnel view"></td>
  </tr>
</table>

## What you get

| Area | What it shows |
|---|---|
| **Audience** | Visits, unique daily visitors, pages viewed, active time, visits that left after the first page, devices, browsers, and network quality |
| **Acquisition** | Source and medium (search, social, paid, email, AI, referral, direct), `utm` campaigns, conversion by source and by landing page |
| **Content** | Pages with time, scroll depth, and exits; reach of each page section; most clicked (with the destination domain of links) and "Ninguém clicou" (nobody clicked) |
| **Conversion** | Goals with conversion rate and total value, funnel reach and progression, the largest progression drop between SDK steps, time for confirmed advances, reach by landing page, and form field analysis |
| **Quality** | LCP, INP, and CLS at p75 per page and per device × network, load time, JavaScript errors, and failed assets |
| **Heatmap** | Where people click on each page, by device, including outside buttons, overlaid on the website page, which scrolls along with the map |
| **Compare** | Two periods of your choice side by side, each with its own filters or a saved segment (a named filter combination kept in the browser), showing length, filters, and what is incomplete on each side. When the key opens more than one site, it also compares visits, contacts, and cost per contact site by site, never adding up different currencies |
| **Screens** | A button in the menu picks which screen opens first (My dashboard included), the order, and which ones stay in the menu, per site and in that browser only; the ones left out still open from the list or a link |
| **CRM** | Your CRM reports what a visit turned into (proposal, contract) and its value; it counts as a goal of that visit, by source and campaign |
| **Campaigns** | Spend (typed in, or pulled daily from Meta Ads and Google Ads) → contacts → CRM deals → revenue and return per $1 (ROAS) for each campaign, with a 10-second summary that keeps small-base and still-maturing warnings on the return itself, spend × revenue charts, attribution coverage, ad sync status, and **Print / PDF** for whoever decides the budget |
| **Alerts** | A message in Slack, Discord, Google Chat, n8n, Make, or Zapier when conversions drop, a page gets slow, a new error appears, or a paid campaign brings no visits, contacts, or revenue |
| **Privacy mode at a glance** | The dashboard shows which mode the site runs in (anonymous, maximum privacy, or recognizing those who consented) and what is turned off; every option in Settings has a risk label |
| **Transparency** | A section for the site's privacy page (in Portuguese), built from the real settings: what is measured, how many days it is kept, the current mode, and buttons to opt out and to revoke |
| **Dashboard** | Opens on an Essential tab (a summary with the numbers you choose, top sources, conversions, and value, plus first steps until the first useful number), with the rest in linkable tabs; built-in "How it works" guide; comparison with previous period for key metrics, filters by page, source, and device, custom date range, CSV export, light and dark themes, mobile-friendly |
| **My dashboard** | A tab to build your own dashboard from cards, no coding: metrics with targets, charts, rankings, funnel, formulas and notes, with themes and branding; saved in the browser, exported and imported as JSON ([guide, in Portuguese](docs/EDITOR.md), [templates](modelos/)) |
| **Settings** | Per site, without code: toggle each collector on/off, allowed domains, and retention period in days |
| **Desktop app** | The same dashboard as a desktop app (Windows, Mac, and Linux) or installed from Chrome and Edge |
| **Optional** | Returning visitor recognition (browser token or device fingerprinting), disabled by default and only with explicit consent |

## How it works

The SDK discards project settings that arrive after 10 seconds, even if the page is still open. If the request
fails or times out, that page sends no events and makes no further attempt. The next page in the same visit
tries again.

The limits of 120 events and 64,000 bytes (UTF-8 JSON) apply to all pending events accumulated in the tab over
the visit. When either limit is exceeded, the oldest pending events are dropped to make room for new ones,
including events from later pages.

In the funnel, **reach** counts visits that did a step in any order. **Progression** counts visits that completed every step through that point in order. Both use the visits in the report summary. Each advance rate uses progression through the previous step as its denominator. The table includes the transition from the site visit to the first SDK step. The largest-drop highlight compares transitions between SDK steps with at least 30 eligible visits.

```
your website ── telemetria.js ──POST──> "coletar" function ──> "eventos" table (Postgres)
                                          │ bot? registered site? rate limit exceeded?
                                          │ where did it come from? daily visitor hash
dashboard (1 HTML file) ──GET + key───> "relatorio" function ──> summary computed in SQL
```

## Quick start

1. Create a free project on Supabase and run the migrations from `supabase/migrations/` (`npx supabase db push`).
2. Deploy the `coletar` and `relatorio` functions and create the dashboard key (`RELATORIO_CHAVE`).
3. Register the site with every address it opens from, **with and without `www`** (README in Portuguese, section 4):
   `insert into projetos (id, nome, origens) values ('meu-site', 'My site', array['https://example.com', 'https://www.example.com']);`
   An address outside the list is refused: in the site's DevTools, the `coletar` request answers **403**.
4. Add `<script src="telemetria.js" data-projeto="meu-site" data-endpoint="https://YOUR-ID.supabase.co/functions/v1/coletar"></script>` into the `<head>` of your website.
5. Open a page of the site in a normal tab (no blocker), wait about 5 seconds and switch tabs.
6. Open `painel/index.html`, enter your project URL and key. Check the **Last event received** line: with the current
   time, collection works. "None yet" means the installation is ready but the site has not sent anything: check
   that the script loads, the `data-projeto` exists (404) and the address is registered (403).

Next, when you want:
- mark a goal on the site (`window.Telemetria?.goal('contact')`) and see the visit under **Conversion**;
- create your first campaign link under **Campaigns → Create link or QR** and open it once;
- to test the CRM connection, send a fictitious deal to a separate project (e.g. `teste-crm`, registered as in
  step 3), not to the site's: real numbers stay clean.

No kit files need to be edited: the server endpoint is provided in the `<script>` tag and upon dashboard login.

### Dashboard as a desktop app (Windows, Mac, and Linux)

If you prefer opening the dashboard outside browser tabs, there are two options (both wrap the exact same single-file dashboard):

- **Install from the browser (simplest):** open the hosted dashboard in Chrome or Edge and click **Install** (icon in the address bar). It becomes an app with its own icon, opens in its own window, and updates automatically whenever the hosted dashboard changes.
- **Standalone executable:** download from the repository's [Releases](https://github.com/ZGroote/kit-telemetria/releases) page:
  - **Windows:** `.msi` or `.exe`
  - **Mac:** `.dmg`
  - **Linux:** `.AppImage`, `.deb`, or `.rpm`

Because the files are not signed with a paid certificate (open-source project), each OS shows a notice on **first launch**:
- **Windows (SmartScreen):** click *More info* → *Run anyway*.
- **Mac:** try to open it once, then go to *System Settings* → *Privacy & Security* → *Open Anyway* (on older macOS,
  right-click → *Open* also works). If it says the app is "damaged", run `xattr -dr com.apple.quarantine /Applications/Telemetria.app` in Terminal.
- **Linux (`.AppImage`):** make it executable before opening (`chmod +x` on the file).

The app stores the project URL and key **only on that computer**, just like the browser. When handing it to a client, use a read-only key for that client's project (`LEITURA_CHAVE` with `project:key`, several separated by commas; see section 6 of [README.md](README.md)): it only views that project's report and cannot change settings.

## Documentation

The full documentation and operational manual (step-by-step setup, privacy, maintenance, troubleshooting, and configuration details) is available in Portuguese in [README.md](README.md).

All commands, file paths, SQL scripts, and API payloads are identical across languages.

- `instalar.mjs`: automatic server setup with `node instalar.mjs` (Node.js 23.6+). It registers the site, applies the migrations, creates the dashboard key if needed, deploys both functions, and ends with everything ready to copy: the site tag, the dashboard address, and the end-to-end test command. Safe to re-run (same data reuses the site registration); `--testar` runs the end-to-end test at the end; `--simular` shows what it would do without changing anything. See section 3C of the manual.
- Promo links (dashboard, Origem e público → Links de divulgação): pick where you will share it (Instagram bio, stories, WhatsApp, Google Business Profile, QR code…) and the page it opens; get the full link with the source (utm) the dashboard reads, ready to copy, and a short one on your own domain (`yoursite.com/ig`), downloaded as a small page for the site's root folder, with the link preview copied from the destination page, plus a QR code (PNG or print-ready SVG) generated in the dashboard itself. See "Links de divulgação" in section 5 of the manual.
- `teste-*.mjs`: serverless tests: the script in Chrome, Firefox, Safari (WebKit), and simulated phones with a performance budget; the dashboard; the transparency page; the database in in-memory Postgres; the collection rules, including privacy; and the installer in dry-run. How to run them: [AGENTS.md](AGENTS.md).
- `sdk/transparencia.js`: a plain-language transparency section for the site's privacy page (Portuguese or English, following the visitor's browser; `data-idioma="en"` pins English), built from the project's real settings: what is measured, retention days, current mode, and opt-out/revoke buttons. See section 7 of the manual.
- `servidor/`: the option without Supabase. The same functions and migrations on your own server (VPS: Oracle Cloud free tier, Hetzner, DigitalOcean…) with plain Postgres and automatic HTTPS, via `docker compose`. No free-tier pause or call limits; script, dashboard and API work unchanged. See section 3D of the manual.
- Alerts via webhook (Settings → Alertas): a message in Slack, Discord, Google Chat or any n8n/Make/Zapier flow when the conversion rate drops, a page becomes slow (LCP p75 above 2.5 s, sustained) or a new JavaScript error appears, and for campaigns: spend with no visits (untagged link), visits with no contacts when the rest of the site makes zero unlikely (5% or less), and attributed revenue below spend in a matured cohort with 30+ won deals. Noise guards: at least 100 visits and 7 days per period, compared with the previous period of the same length, and each problem alerts once until it clears. No extra server or scheduler. See "Alertas" in section 6 of the manual.
- Self-monitoring ([examples/monitorar/](examples/monitorar/)): a GitHub Actions job that checks the system from the outside every 6 hours (collector and report respond; no site that usually has visits went silent) and fails, so GitHub emails you, when something stops. Copy the two files into your dashboard repository's `.github/` and set the `TEL_URL` and `TEL_CHAVE` secrets. See "Monitorar o próprio sistema" in section 6 of the manual.
- [examples/](examples/): installation on plain HTML, WordPress, Next.js, React, Vue, and a consent banner.
- [AGENTS.md](AGENTS.md): code map, privacy rules, and how to extend the kit (for coding agents and contributors).
- [CHANGELOG.md](CHANGELOG.md): version history.

## License

This project is licensed under the [MIT License](LICENSE).
