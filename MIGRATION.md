# Trendulon Newsroom: move off AppDeploy

Target: GitHub (code), Supabase free plan (database, login, backend,
live updates, schedules), Cloudflare Pages (site). No paid services.

## Source
- AppDeploy app ID: trendulon-newsroom-uad92t
- Copy from: environment "production", version 1798051214667 (v100), 44 files
- A newer AppDeploy Preview (1798125310341, 24 Dec 2026) also exists.
  Do NOT copy from it unless the owner says so.

## Rules for every Claude
1. Pull the repo and read this file first. Start at the first unticked task.
2. One Claude works on this file's tasks at a time.
3. Do ONE task, tick it, add a line to the Log, commit, push, then stop
   and tell the owner what is next.
4. Big task? Split it into smaller tasks here and push before starting.
5. Stopping partway: push what is complete and note where you stopped.
6. Before each push, check for keys or passwords. Never commit them.
7. Never change, deploy or delete the AppDeploy app.

## Copying files (tasks 1.x)
- Read with AppDeploy src_read, with the environment and version above.
- Copy exactly, same paths. No fixes or reformatting.
- Files over 400 lines: read and append in chunks of 400 or fewer.
- Check each copied file's line count against total_lines.

## Tasks
### 1. Copy the source
- [x] 1.1 Root files: appdeploy.auth-login.json, cron.json, index.html,
      package.json, postcss.config.js, tailwind.config.js, tsconfig.json,
      vite.config.ts, tests/tests.json
- [x] 1.2 backend/index.ts (over 2000 lines; chunks)
- [x] 1.3 backend/part2.ts
- [x] 1.4 backend/part3.ts
- [x] 1.5 backend/part4.ts
- [ ] 1.6 backend/scriptlab.ts
- [ ] 1.7 backend/bg.ts, realtime.ts, realtime-subscribers.ts
- [ ] 1.8 src/: App.tsx, Root.tsx, index.css, main.tsx, jobs.ts
- [ ] 1.9 src/: kit.tsx, lib.ts, ui.tsx
- [ ] 1.10 src/pages: Automation, Dashboard, LedgerNote, Lists
- [ ] 1.11 src/pages: Measure, MediaPreview, Performance, Pipeline
- [ ] 1.12 src/pages: PublishTab, Published, ResearchTab, ScriptsTab
- [ ] 1.13 src/pages: SelectedStories, SettingsPage, Sources, StoryPage
- [ ] 1.14 src/pages: Team, VisualPlan, VisualsTab
- [ ] 1.15 Confirm all 44 files are present
(All page files end in .tsx)

### 2 onwards (split into small tasks before starting each)
- [ ] 2 List AppDeploy features used; check against free limits
- [ ] 3 Set up Supabase and Cloudflare Pages
- [ ] 4 Database and access rules
- [ ] 5 Supabase Auth with user roles
- [ ] 6 Backend to Edge Functions: index, part2
- [ ] 7 Backend to Edge Functions: part3, part4, scriptlab
- [ ] 8 Replace built-in AI (free tiers only)
- [ ] 9 Supabase Realtime for live updates
- [ ] 10 Supabase Cron: hourly scan, 5-minute runner
- [ ] 11 Connect the frontend
- [ ] 12 Owner deploys and adds secrets (guide them)
- [ ] 13 Export AppDeploy data, import to Supabase
      (ask owner first if this needs any AppDeploy change)
- [ ] 14 Test every page and job
- [ ] 15 Switch over only when the owner approves

## Log
- 2026-12-24: plan created. No source copied yet.
- 2026-12-24: 1.1 done. 9 root files copied from production v100; line counts match.
- 2026-12-25: 1.2 done. backend/index.ts joined from 5 owner-supplied parts plus lines 2001 onward from production v100. Declaration line numbers and non-blank character count (41962) match AppDeploy.
- 2026-12-25: 1.3 done. backend/part2.ts supplied by owner as ZIP from production v100; non-blank character count (38401) matches AppDeploy.
- 2026-12-25: 1.4 done. backend/part3.ts supplied by owner as ZIP from production v100; non-blank character count (40757) matches AppDeploy.
- 2026-12-25: 1.5 done. backend/part4.ts supplied by owner as ZIP from production v100; non-blank character count (18495) matches AppDeploy.
