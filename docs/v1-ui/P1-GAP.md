# V1 UI change — P1 gap report

Reference branch: `origin/V1_UI_Change_P1` (856b4e55). Its parent is `origin/main` fc82896c (PR #135), so
`git diff origin/main origin/V1_UI_Change_P1` is exactly what P1 changes: 201 files, +20,174 / −7,229.
It already contains main's managed-AI programme (#123–#131) and Instagram AI Phases 1–3 (#133–#135).

How this was checked (2026-12-06, System A):
- Every hunk in scope read against main; every API the new UI calls looked up on main (`src/app/api/**`,
  data-client contracts), with its role check.
- The P1 build run read-only in `..\v1-read` against the local Docker test database only (all migrations,
  `scripts/dev/seed-demo.ts`, all 9 demo modules seeded cleanly). Screens opened: Inbox (list + thread),
  Contacts People/Lists/Tags, Home, Broadcasts list + New broadcast, Ads, Settings, AI (Agents), Notifications,
  Instagram Basics. **No API call failed on any screen.** Dark mode and 320 px checked on Inbox and Home:
  no horizontal overflow.
- Nothing was run as tests yet; "breaks" below means found by reading.

## Headline

1. **P1 adds no API route and changes nothing under `src/app/api`.** The only backend change is
   message delivery times (one migration + `ingest.ts`). Everything else the UI shows already has a
   role-checked API on main.
2. **Three things work only in the browser** (localStorage): pinned chats, the Away switch, the
   Contacts column choice. Each needs your decision (keep local, or store per member).
3. **Four pieces point at P3 pages that don't exist yet** (would 404 or half-work if landed now):
   Instagram Basics redirect, Analytics link to `/automation/sequences`, Home carousel "See all"
   (`?new=1`), and the `basic` tab lines in two shell tests. Plan: keep main's behaviour for these until P3.
4. **One AI regression**: P1 deletes the locale key `Settings.aiConfig.behaviour` in all four
   languages, but main's `ai-config.tsx:567` (AI › Setup "Behaviour" group) still uses it. Fix: keep the key.
   Everything else from the managed-AI and Instagram AI work passes (see "AI module check").
5. **Module order needs file moves, not a reorder.** Inbox files import files the runbook places in
   later modules (e.g. `contacts/lead-score-cell.tsx`, `agents/khaga-icon.tsx`). Per runbook §9, those
   files move into the earliest PR that needs them (listed per module below).

## Module order (runbook §4) with the file moves

| # | Branch | Adds | Files moved in from later modules |
|---|---|---|---|
| 1 | `feat/v1-p1-shell-ui-kit` | shell, UI kit, notifications, login, interactive builder | Nothing moved. Shell tests taken by hunk **without** the P3 `basic` lines; Contacts Lists/Tags tab lines wait for #3 |
| 2 | `feat/v1-p1-inbox` | delivery-times migration + ingest, inbox UI | `contacts/lead-score-cell.tsx`, `agents/khaga-icon.tsx` + `.module.css`, `appointments/contact-appointments-card.tsx`, `contacts/instagram-facts.tsx`, `commerce/catalog/send-product-dialog.tsx` + `product-picker.tsx`, `commerce/orders/new-order-dialog.tsx`, `settings/page.tsx` inbox heading hunk (so Settings › Inbox keeps a heading) |
| 3 | `feat/v1-p1-contacts` | Lists + Tags tabs, people table, deal form | Contacts tab lines in `sections.ts` |
| 4 | `feat/v1-p1-home` | Home, health strip, checklist | — |
| 5 | `feat/v1-p1-campaigns-templates` | broadcasts, wizard, templates, template library | — |
| 6 | `feat/v1-p1-ads-commerce` | Ads, Forms, catalogue preview | (commerce dialogs already landed in #2) |
| 7 | `feat/v1-p1-settings-ai` | Settings, AI pages, channel pages | — |
| 8 | `feat/v1-p1-demo-data` | local demo seeder | STOP: ask before merging |

Locale and doc files go by hunk with the module that uses the keys (e.g. the `Sidebar` lists/tags labels
travel with #3, `TemplateLibrary` new slugs with #5). Docs (`bodhinox-functionality.md`, `user-guide.md`)
on P1 also carry P3 text: only the lines for each module go in.

## Feature table

Status values: **ready** (API exists on main) · **UI only** · **needs backend** · **local-only (decision)** ·
**hold for P3** · **regression?** (something main shows that P1 removes; decision).

### P1.1 Shell and UI kit

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Shell | Account menu in the top bar at every size (workspace switcher, profile, settings, sign out, role chip) | account-menu, header, sidebar | profile, account, role, workspaces | Yes (same hooks as main) | — | No | header/sidebar tests updated; fix `e2e/workspace-switcher.spec.ts` (expects workspace name on the trigger) | ready |
| Shell | Available / Away switch + dot on avatar | account-menu, presence-manual.ts, presence-heartbeat | localStorage `wacrm:presence:manual-away` (not scoped to user/account); heartbeat sends `touch_presence('away')` | RPC yes | Per-member field if stored | Only if stored | unit test; if stored: tenancy + auto-assign test | local-only (decision D2) |
| Shell | Bell opens a popover (30 newest, filters, mark read, expand) | notifications-panel, notification-meta, header | `notifications` rows; writes `read_at` | Yes: data client, server scopes per user, browser may set only `read_at` | — | No | unit test for notification-meta; e2e popover | ready |
| Notifications page | Filter chips, Today/Yesterday/Earlier groups | notifications/page, notification-meta | same | Yes | — | No | render test | UI only |
| Shell | Section tabs in the top bar on desktop; last breadcrumb hidden when tabs show | section-tabs, header, dashboard-shell | — | n/a | — | No | header test updated | UI only |
| Shell | Global search Spotlight look; button hidden on inbox pages (Ctrl/Cmd+K only) | page-search, header | `/api/search` | Yes | — | No | — | regression? (no tap target on inbox pages on phones; decision D7) |
| Shell | Collapsed-rail hover labels | sidebar, rail-tip | — | n/a | — | No | sidebar test | UI only |
| Shell | App tooltips replace `title=` | title-tooltips, dashboard-shell | — | n/a | — | No | unit test; e2e that read `title` while hovering may break | UI only |
| UI kit | Toasts, dropdown/select restyle, PageHeader folds subtitles > 32 chars into an info button | themed-toaster, dropdown-menu, select, page-header, info-hint, phone-frame | — | n/a | — | No | design-kit test updated; e2e asserting long subtitles may break | UI only |
| Login | MFA code field appears only after the server answers `mfa_required` | login/page | login error code | Yes | — | No | e2e: MFA user sees field after first submit | ready |
| Interactive builder | Restyled editor + phone preview | interactive-builder, interactive-preview, flows/phone-frame | `/api/quick-replies/options` | Yes | — | No | — | UI only |

### P1.2 Inbox

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Thread | Message info: sent / delivered / read times | message-bubble | `messages.sent_at/delivered_at/read_at` | Read path yes (`messages` resource) | Columns + ingest write (built on P1) | **Yes**: re-create `message_delivery_times` after `20270118000000` | ingest integration: out-of-order (on P1), other tenant's wamid untouched, Instagram unaffected, failed status writes nothing | needs backend |
| List | Folder rail (All, Unassigned, Mine, Reminders, team, labels, tags, saved views) with counts | inbox-folder-rail, inbox-folder-bar, conversation-list | list counts, `/api/inbox/labels`, `/reminders`, `/favourites`; fold state in localStorage (UI state, fine) | Yes | — | No | inbox-parity tests on P1 | ready |
| List | Create / delete **label** from the rail | conversation-list, rail-create-dialog, label-picker | POST / DELETE `/api/inbox/labels` | Yes: agent + rate limit; other tenant = 404 | — | No | add "viewer cannot delete" if missing | ready (decision D3: any agent can delete a workspace label) |
| List | Create / delete **tag** from the rail | conversation-list, rail-create-dialog | data client `tags` | Yes: admin (settings resource); shown only to admins | — | No | agent refused (contract test) | ready |
| List | Pin chat to top (limit 10) | pinned-chats.ts, conversation-list | localStorage `wacrm:inbox:pins:{account}:{user}`; a pinned chat not on the loaded page doesn't show | None | `conversation_pins` + route if stored | Only if stored | unit (parse/toggle); if stored: tenancy, visibility, limit | local-only (decision D1) |
| List | Status/channel tabs → rail, channel menu, saved-filters menu | conversation-list, saved-filters-menu, inbox-filter-picker | same filters, `/api/inbox/saved-filters` | Yes | — | No | check `e2e/channel-inboxes.spec.ts` | UI only (moved) |
| List | Bulk select / assign / resolve / label / read | conversation-list | `/api/inbox/conversations/bulk` | Yes | — | No | — | ready |
| List | In-list search restyle | search/inbox-search | `/api/inbox/search` | Yes | — | No | test updated on P1 | ready |
| Thread header | Chips beside the name removed (number/account badge, consent, lifecycle, SLA, ad referral) | message-thread | moved to contact panel / list rows | n/a | — | No | `inbox-layout.spec.ts` asserts none | regression? (decision D6) |
| Thread header | 24-hour / 7-day window chip, closed-window chip | message-thread | computed in browser | Yes (existing libs) | — | No | unit for chip states | ready |
| Thread header | AI lead chip ("Hot 82") | header-lead-chip | `/api/ai/assess/conversation/[id]` | Yes: agent + `ai.assist` | — | No | unit: hidden for viewer | ready (note: refetches per new message and duplicates the panel's call; dedupe while building) |
| Thread header | Resolve/Reopen button; assign menu under the name; Refresh item removed | message-thread, inbox-view | `conversations.update` | Yes (agent) | — | No | e2e for resolve | ready (Refresh removal: D6) |
| Thread menu | Favourite, unread, reminder, pause automation, notes, export, block | message-thread, label-picker | existing routes | Yes | — | No | — | ready |
| Thread | System event lines + "Hide system events"; "X stepped in" line | message-thread, handling-history | `/api/conversations/[id]/handling` (viewer); toggle in localStorage | Yes | — | No | parity tests on P1 | ready |
| Thread | AI banner with "catch up" summary and takeover | ai-thread-banner | `/api/ai/config`, `/api/ai/autoreply/[id]`, `/api/ai/assist/summary` | Yes | — | No | banner state test; check pause-after-Instagram-reply + typing indicator unchanged | ready |
| Composer | Tools in one menu; custom date/time pickers | message-composer, month-calendar, time-wheels, follow-up-bar | AI draft/assist, reminders, scheduled replies, send | Yes | — | No | short-ago test on P1 | ready |
| Contact panel | Khaga AI section replaces Assessment + Summary panels | khaga-section, assessment-panel, ai-summary-panel, contact-sidebar | assess + summary routes | Yes | — | No | assessment-panel test | ready |
| Contact panel | Lead stage picker | lead-stage-section, sidebar-commerce | `deals`, `pipeline_stages`; `deals.update({stage_id})` | Yes (agent; same call as pipeline board) | — | No | integration: viewer refused, other tenant refused | ready (see risk R6) |
| Contact panel / dialogs | Consent, bot pause, handling, notes, commerce, appointments, new message, quick replies, templates, form/payment/storefront dialogs restyled | consent, bot-pause-control, panel-records, send-*-dialog, … | unchanged calls | Yes | — | No | — | UI only |
| Settings › Inbox | Jump-link heading, away-message anchor | inbox-settings, working-hours-card, automation-pause-card | `/api/account/inbox`, `/api/inbox/settings` (admin) | Yes | — | No | — | UI only |

### P1.3 Contacts and Pipelines

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Contacts › Lists | List cards with count, View, Export, Delete, New list | contacts/lists/page, lists-tab, new-list-dialog | `{id,name,member_count}` | Yes: `api/lists` (agent), `api/lists/[id]` DELETE (agent), export (admin) | — | No | unit for ListsTab (role-gated menu); e2e path | ready |
| Contacts › Tags | Settings tag manager under Contacts | contacts/tags/page → settings/tag-manager | tags | Yes (admin writes) | Per-tag counts not shown anywhere | No | layout e2e | ready (decision D8: counts) |
| People | Filter picker (owner, consent, channel, subscription, tags) | contacts/page, inbox-filter-picker | `api/contacts/bulk/view` | Yes | — | No | unit for filter categories | UI only |
| People | Save filters as segment | contacts/page, segment-builder-dialog | `api/segments` | Yes | — | No | unit: filters → conditions | ready |
| People | Column picker (email, company, created) | contact-columns, contacts/page | localStorage `contacts.columns.v1` | Yes (fields returned) | Per-member storage if wanted | No | unit for parseContactColumns | local-only (decision D1) |
| People | Bulk bar: secondary actions under "More actions" | contacts/page | `api/contacts/bulk`, list members | Yes (agent) | — | No | e2e one bulk action via the menu | UI only (moved) |
| People | `?list=` deep link | contacts/page | — | Yes | — | No | e2e | UI only |
| Contact profile | Instagram facts as pills | instagram-facts | `api/contacts/[id]/identities` | Yes | — | No | — | UI only |
| Contacts table | Lead score chip with temperature icon | lead-score-cell | `api/ai/assess/contacts` | Yes | — | No | — | UI only |
| Pipelines | Deal form restyle, inline calendar with clear | deal-form | `saveField`, `api/deals/[id]/notes` | Yes | — | No | unit: pick/clear date | UI only |

### P1.4 Home

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Home | WhatsApp health strip | whatsapp-health-strip, dashboard/page | `api/whatsapp/health` | Yes | — | No | test ships | ready |
| Home | Checklist with channel switch and next moves | onboarding-checklist | same reads as main; dismissal in localStorage (as on main) | Yes | — | No | tests rewritten on P1 | ready |
| Home | "Start from a template" carousel | template-carousel | static list → `automationNew?template=` | n/a | "See all" uses `?new=1`, read only by P3's flow list | No | home-checklist test asserts the href | hold for P3 ("See all" keeps main's target until P3) |
| Home | Quick actions on top; AI workspace row removed; empty tiles hidden during setup | dashboard/page, quick-actions | profile name | Yes | — | No | — | regression? (AI shortcut row gone from Home; sidebar keeps it — D9) |
| Home | Operations panel: health moved to strip; "Workspace setup" list removed | operations-panel | `api/dashboard/operations` `setup` no longer shown | Yes | — | No | test rewritten on P1 | regression? ("first conversation" setup item has no new home — D9) |
| Analytics › Campaigns | Sequence link → `/automation/sequences` | campaigns-tab | link | Page exists only on P3 | — | No | — | hold for P3 |
| Inbox panel | Appointments card compact mode | contact-appointments-card | bookings | Yes | — | No | — | UI only (lands in #2) |

### P1.5 Campaigns and Templates

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Broadcasts | "New broadcast" menu: Broadcast, From CSV, API campaign | broadcasts/page, new-broadcast-menu | links + existing dialog | Yes | — | No | `campaign-schedule.spec.ts` (P1 version) | UI only |
| Wizard | `?audience=csv`; sticky phone preview with recipient count, filled from newest contact | broadcasts/new, step2, wizard-preview, use-sample-contact, template-phone-preview | `contacts`, `contact_custom_values` (same reads main's step 3 made) | Yes | — | No | wizard-preview test ships | ready |
| Wizard step 1 | Write a new template from the wizard; "waiting for review" list; check status | step1-choose-template | `api/whatsapp/templates/draft` + `/submit` (admin); only APPROVED + `templateSendRefusal` pass | Yes | — | No | unit: non-approved never selectable | ready |
| Wizard steps 1/3, Instagram steps | Inline previews removed (moved to the sticky phone) | step1, step3-personalize, instagram-steps | — | — | — | No | — | UI only |
| Campaign report | Six cards + funnel merged into one strip | broadcasts/[id], broadcast-display | same counters | Yes | — | No | unit for `campaignFunnel` | regression? (Delivered/Read/Replied now % of sent, were % of recipients — D10) |
| Templates page | Title from tab; "Browse library" in empty state; "N variables · N buttons" line removed | template-manager | — | Yes | — | No | — | regression? (minor — D10) |
| Template library | Use-case chips, industry select, phone preview | template-library-dialog, template-studio-helpers | `api/whatsapp/templates/library` (`use_case` passes through) | Yes | — | No | helper test ships | regression? (Marketing/Utility filter chips removed — D10) |
| Template library data | `use_case` on every entry; 3 new entries (flash_sale, cart_offer, festival_greeting) | template-library.ts, -booking.ts | static | n/a | — | No | test ships; needs `TemplateLibrary` locale hunks in the same PR | ready |
| Template editor | Phone preview, wider dialog, sticky footer | template-editor-dialog, template-preview | same draft/submit | Yes | — | No | — | UI only |

### P1.6 Ads, Forms and Commerce

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Ads | Setup checklist is the page until Meta is connected (7 steps, locked steps); replaces "not enabled" | ads/page, ads-setup-checklist (`ads-not-enabled.tsx` deleted) | `api/meta-ads/status`, `api/whatsapp/numbers`; "hide" in localStorage (as on main) | Yes | — | No | tests ship; e2e hunk 1 (fix h1 "Ads") | ready (D11: WhatsApp step on Instagram-only workspaces) |
| Ads | Chats-from-ads count (30 days) | ads-referral-count | `api/meta-ads/referrals/summary` | Yes | — | No | — | ready |
| Ads | Forms tab: Meta instant forms, View leads, New form | lead-forms-panel, leads-table | `api/meta-ads/leads/forms`; POST `api/meta-ads/leadforms` (origin, plan, rate limit) | Yes | — | No | unit for panel; e2e tab | ready |
| Ads | Tab order, title "Ads" | ads/page | localStorage tab (as on main) | n/a | — | No | e2e heading | UI only |
| Create ad | Wizard → accordion with sticky preview; Publish enabled once sections 1–3 valid | create-ad-dialog | same payload (`images`, `drafts`) | Yes | — | No | unit: disabled until valid | UI only (D12: Review no longer required) |
| Forms / Templates | Page title is the tab name | forms/page, template-manager | — | n/a | — | No | e2e asserting "Campaigns" h1 | UI only |
| Commerce | Send product sheet, product form live preview, new order / quote sheet restyled | send-product-dialog, product-picker, product-form, product-message-preview, new-order-dialog | same calls | Yes | — | No | small preview render test | UI only |

### P1.7 Settings, AI and channel pages

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Settings › Channels | STOP/START keywords card (read only; edit link to Instagram subscription) | consent-keywords-card, channels-section | `api/instagram/consent-settings` (viewer); built-in WhatsApp list | Yes | — | No | render test | ready |
| Settings › Channels | Shortcuts at the end of each channel page | channel-shortcuts | links | n/a | — | No | settings-grid test | UI only (Instagram "Basics" link: hold for P3) |
| Instagram › Basics | Page replaced by redirect to `/automation/basic?channel=instagram` | instagram/basics/page | — | Target exists only on P3 | P3 Basic page | No | — | **hold for P3** (keep main's page; seen live: dead-ends today) |
| Instagram / WhatsApp automations | Redirect to `/automation?channel=…` | both page.tsx | unified list already reads `?channel` | Yes | — | No | shell tests | ready (moved) |
| Settings › Integrations | Card grid; Meta ads + API keys cards; status dot | integrations-section, settings/page | `api/integrations/health` | Yes | — | No | settings-grid test; `integrations.spec.ts` | UI only |
| Settings › Overview | Grouped rows; Integrations row with counts | settings-overview | same health route | Yes | — | No | settings-grid test | ready |
| Settings (all) | Long helper text behind an info button; new search anchors | settings-row, settings-panel-head, settings-index | — | n/a | — | No | settings-row test ships | UI only |
| AI › Agents | Start a new agent from one sentence (local keyword match, no AI call) | agent-dialog, agent-view | normal agent save | Yes | — | No | ai-views test ships | UI only |
| AI › Agents | Test chat in the shared phone frame; On/Off badge removed (switch stays) | agent-test-panel, agents-panel | `/api/ai/playground` | Yes | — | No | — | UI only |
| App-wide | AI labels renamed to "Khaga" ("AI Agents" → "Khaga AI", "AI activity" → "Khaga activity", …) | locales `Agents`, `AiAssist`, `AiFallback`, `AiInsights`, `AiAssessment`, `AiQuality`, `AiAssistantSettings`, … | — | n/a | — | No | ai-activity test updated | UI only (decision D5) |
| AI › Setup | "Behaviour" group title | settings/ai-config (unchanged) | — | — | — | No | locale completeness | **regression: keep `Settings.aiConfig.behaviour` in all 4 locales** |
| Khaga icon | Rotating rays, optional headset (reduced-motion respected) | khaga-icon (+css) | — | n/a | — | No | — | UI only (lands in #2) |

### P1.8 Demo data

| Screen | Feature | UI files | Data it shows / saves | Existing API? | Missing backend | Migration? | Tests needed | Status |
|---|---|---|---|---|---|---|---|---|
| Local dev | `seed-demo.ts` + 9 modules (core, automation, campaigns, ads, commerce, sales, ai, instagram, workspace) | scripts/dev/** | ~120 tables in the local Docker test DB | n/a | — | No | covered by tsc/eslint; ran cleanly here | local-only (D4: merge or keep out) |

Safety: reads only `MIGRATION_DATABASE_URL` from `.env.test.docker`, refuses unless host is loopback, port
55432 and the database name contains "test". Nothing in `package.json`, CI, Dockerfile or deploy calls it.
It sets the demo account's currency to INR and inserts a fake "connected" WhatsApp number and demo API keys
(local only).

## AI module check (managed AI #123–#131, Instagram AI #133–#135)

| Check | Result |
|---|---|
| `/agents` tabs Agents / Knowledge / Channels / Usage / Activity / Setup | pass (seen live) |
| Instagram quick replies (#135) in `agent-dialog.tsx`; `e2e/ai-quick-replies.spec.ts` selectors | pass |
| One-sentence start kept alongside quick replies | pass |
| Per-account agent bindings, Bodhinox AI vs own key, platform key, embeddings, usage, knowledge, hybrid search, activity | pass (no code diff) |
| Test chat → `/api/ai/playground` unchanged | pass |
| `settings-index.ts` AI entries | pass |
| `Settings.aiConfig.behaviour` locale key | **fail — keep main's key** |
| Pause after Instagram-app reply, typing indicator (inbox AI banner) | to re-test in the Inbox PR (`ai-thread-banner.tsx` is rewritten) |

## Decisions for you

- **D1 Browser-only state.** Pinned chats, and Contacts column choice: keep per browser, or store per member
  in the database? (Pins in the DB = `conversation_pins(account_id, user_id, conversation_id, pinned_at)`,
  FORCE RLS, unique, limit 10, `PUT/DELETE /api/conversations/[id]/pin`, tenancy + visibility tests.)
- **D2 Away switch.** Keep per browser (another device still shows the member online and can receive
  auto-assigned chats; the key is shared by anyone on that browser profile), or store on the member
  (flag on `member_presence`, honoured by `touch_presence` and auto-assignment, small route + tests)?
  Recommended: store it — it affects who gets assigned chats.
- **D3 Label delete.** Any agent can delete a workspace label (main's rule), now one click from the rail.
  Keep, or raise to admin (tags already need admin)?
- **D4 Demo data.** Merge the seeder into main (local only), or keep it out?
- **D5 Khaga renames.** Rename the AI labels app-wide to "Khaga" now?
- **D6 Thread header.** Accept moving lifecycle/SLA/consent/number/ad-referral chips out of the thread
  header and removing the Refresh item?
- **D7 Search on inbox pages.** Accept hiding the search button there (shortcut only)?
- **D8 Tags tab counts.** Accept no contact counts, or add a count query?
- **D9 Home.** Accept dropping the AI workspace row and the "first conversation" setup item?
- **D10 Campaigns/templates.** Accept: report percentages based on sent (not recipients); template cards
  without the variables/buttons count; library without Marketing/Utility filter?
- **D11 Ads checklist.** Keep the "WhatsApp number" step for Instagram-only workspaces, or make it optional?
- **D12 Create ad.** Accept publishing without opening Review?
- **P3 holds.** Agree to keep main's behaviour for the four P3-dependent pieces until P3?

## Risks and tests found by reading

- R1 Shell tests on P1 (`sections.test.ts`, `page-search-navigation.test.ts`) expect `/automation/basic`:
  take by hunk without those lines.
- R2 `e2e/workspace-switcher.spec.ts` expects the workspace name on the account-menu trigger: update.
- R3 `e2e/ads.spec.ts`: hunk 1 still expects h1 "Campaigns" (now "Ads"); hunk 2 uses P3-only
  `editor-more`: take hunk 1 only, fixed.
- R4 Inbox-related e2e not updated on P1: `channel-inboxes.spec.ts`, `consent.spec.ts`,
  `app-shell-sidebar.spec.ts` — run and fix in #2.
- R5 Locale keys P1 removes that main code still uses if files land piecemeal (`Ads.notEnabled.*`,
  `Ads.create.back`, `SettingsRedesign.integrations.setUp`, `AiStudio.agents.statusOn/Off`, …):
  remove each only with its component.
- R6 Lead stage update sends only `stage_id`; the "stage belongs to the deal's pipeline" check runs
  only when `pipeline_id` is sent too. Same as main's pipeline board (pre-existing): add a tenancy/
  pipeline integration test in #2 and fix if it fails.
- R7 Delivery-time columns: readable by every role through the `messages` resource (fine); the public
  v1 API maps through `serializeMessage`, so they are not exposed there unless added.
- R8 Header lead chip and panel both fetch the assessment, and the chip refetches on every message: dedupe.
- R9 New code with no tests on P1: pinned-chats, presence-manual, notification-meta, lead-stage-section,
  title-tooltips, account-menu, lists-tab, new-list-dialog, contact-columns, campaignFunnel,
  new-broadcast-menu, create-ad-dialog: tests added in their module PRs.
- R10 Home at 320 px: the ₹ value in "Open leads value" wraps mid-number (seen live): fix in #4.

## Progress

| Phase | Module | Branch | PR | Migration | Tests | Merged |
|---|---|---|---|---|---|---|
| P1 | Gap report | docs/v1-p1-gap-report | (this PR) | – | – | |
| P1 | Shell and UI kit | feat/v1-p1-shell-ui-kit | | – | | |
| P1 | Inbox | feat/v1-p1-inbox | | delivery times (+ pins / away if D1/D2 yes) | | |
| P1 | Contacts | feat/v1-p1-contacts | | – | | |
| P1 | Home | feat/v1-p1-home | | – | | |
| P1 | Campaigns/Templates | feat/v1-p1-campaigns-templates | | – | | |
| P1 | Ads/Commerce | feat/v1-p1-ads-commerce | | – | | |
| P1 | Settings/AI | feat/v1-p1-settings-ai | | – | | |
| P1 | Demo data | feat/v1-p1-demo-data | | – | | |
