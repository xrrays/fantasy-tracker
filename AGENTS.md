# Agent Context - Fantasy Hockey Dashboard

Maintained December 14, 2026. Applies to the whole repository. Keep this concise and current. Never record credentials, real league/team identifiers, manager names or raw API responses here.

## Ownership and scope
- README.md belongs to the owner: do not edit without an explicit request.
- AGENTS.md is agent maintained. TODO.md is shared; preserve the owner's Requirements/Features wording. Keep its roadmap shallow.
- Preserve unrelated working changes, credentials and the ignored runtime cache. Never reset/delete the database to fix an import.
- Yahoo access is read-only. Do not send league mutations or contact other people.
- Owner-reported Yahoo support guidance permits this private, noncommercial, single-league friends dashboard and its cache. This is reported guidance, not a verified contract amendment. Do not reopen the same blanket permission objection. Revisit public/paid/mass distribution or contrary guidance.
- The private beta uses Vercel for the static frontend and Supabase for authentication and member-only snapshots. Keep FastAPI and Vite on loopback. Deploy only an approved hosted build, never the checkout or local build.

## Structure and commands
- backend/: FastAPI HTTP layer, paced Yahoo adapter, normalization, pure analytics, SQLite cache, player periods, current/credited roster analysis, trade production, editorial publishing.
- frontend/src/ contains the React/TypeScript dashboard and plain CSS. Shared tabs are Home, Standings, Rosters, Transactions, Players, History and Editorial. Group Chat is local only. Preserve hash aliases.
- scripts/discover_leagues.py: intentionally invoked live diagnostic; never run during tests or import into the server. Its output includes private identifiers; do not publish it.
- test/: offline unittest suite and explicitly synthetic preview server. No live Yahoo in test discovery.
- concept/: selected Flat Precision reference and branding. archive/: ignored prior designs, legacy CLI and unused artwork. These are local reference material, not required application code.
- docs/: current operations, architecture/privacy notes and review report. README remains owner controlled.
- data/: ignored SQLite cache, private manual/AI editions and diagnostics. Secrets remain separately in backend/keys.py and backend/oauth2.json, both ignored. Configure from backend/keys.example.py; OAuth provisioning is a separate owner step.
- From frontend: npm ci; npm run dev (API + UI on 127.0.0.1:8001 / 5174); npm run build; npm run preview (built UI only, API separately).
- Python setup: python -m venv .venv; .venv/Scripts/python.exe -m pip install -r backend/requirements.txt.
- Windows shortcuts on the owner PC are RAY FANTASY (Chrome app) and RAY FANTASY LOCAL (local dashboard with Group Chat). The local launcher runs npm run dev -- --open from frontend. Use scripts/install-desktop-shortcut.ps1 to recreate RAY FANTASY LOCAL. Leave the Chrome shortcut intact.
- From frontend, run npm run build -- --mode hosted --outDir dist/hosted to test the member build. Verify Group Chat and private files are absent and include frontend/vercel.json for security headers when deploying static output. Test both modes after shared UI changes.

## Private beta and scheduled publishing
- Hosted.tsx reads the compressed league_snapshot through Supabase Auth and league_members access controls. Hosted refresh checks for a newer publication. Yahoo access stays on the local backend. Keep the publisher secret protected by Windows DPAPI in ignored data/publish.key.
- Windows Task Scheduler runs RAY Fantasy Publish at 8 AM and 11 PM local time with python -m backend.publish --refresh --upload. RAY Fantasy Monday Edition runs --upload only at 10 AM Monday. The PC must be available with the owner signed in. Check actual run results separately from scripts/install-publisher.ps1.
- The external PUBLISH DRAKE Codex task runs Mondays at 9 AM. Use python -m backend.editorial weekly-context against the saved morning snapshot. It checks freshness, the latest completed Sunday, eight final regular-season matchups and 16 teams. Skip an existing edition. If data is incomplete, preserve the last edition and check the Windows refresh. Avoid a second Yahoo refresh.
- Publish a validated private draft with python -m backend.editorial publish <draft-path>. Verify with context. The Monday upload distributes the edition. The revised schedule still needs an unattended end-to-end check.
- Database backup: `scripts/backup-dashboard.py` saves an integrity-checked SQLite copy in ignored data/backups/.
- Offline checks: .venv/Scripts/python.exe -m unittest discover -s test -p "test_*.py".

## Current shipped behavior
- Home: current scoreboard, Mon-Sun cumulative trends through yesterday, signed lead strip, season profile, record book and seven other matchups. Daily scores do not reconstruct live intraday history. Current-week live totals are a separate source.
- Standings: official record/PF/PA plus completed-regular-season averages and all-play xWins. FP/GP uses credited starting-lineup points and NHL player games over the same uninterrupted dates from season start for all teams. Missing values stay unknown. xWins sums weekly (opponents beaten + half ties)/opponents compared; it is descriptive, not a forecast. Schedule strength = average PA over the same complete weeks.
- Players: shared FAN PTS/FP-per-game/draft/production columns with individual Rosters, roster/NHL/position/availability filters and name search. SH% uses goals/shots times 100; GP aliases deduplicate; HIT/BLK follow SOG; TOI/GP is minutes:seconds. Excluded categories follow owner UI choices. Coverage is the loaded player pool, not the entire NHL universe.
- Rosters CURRENT: current players' entire selected-period production, including before acquisition and bench/IR. TOTALS rank uses total FP; AVERAGES uses FP per player. Four equal-height leader cards match the table and show total/average leaders.
- Rosters CREDITED: historical dated starting lineups, excluding bench/IR and pre-acquisition days while retaining former contributors. Averages use unique players who actually appeared. Top 100 and average positional ranks refer to team-player contributions. Individual team detail remains CURRENT mode and expands vertically.
- Daily credited totals have previously agreed with Yahoo within 0.15 while some weekly scorecards differed. Preserve live coverage and validation indicators. Do not assume corrections or goalie minimums explain discrepancies.
- Transactions: full completed history with manager filters and independent 15-item pages. Best Pickups includes active spells (*), stops at ownership exits, and shows partial known sums with a dagger. Pickup/trade production is not starting-lineup credit; trade totals continue after subsequent moves. Trade receiving cards show each player's own signed production beside their name in a fixed right-aligned, tabular-number column, plus the large receiving-side total. Per-player sums reuse saved daily FP and share the same processed-date/yesterday window and partial-data markers. At narrower widths the player list spans the card below the heading/total to preserve readable names. Best Draft Picks compares pick to drafted-pool season production, with draft/current owners.
- Waiver Claims shows completed awards only. Sampled feed does not expose losing offers or historical priorities; do not invent these from current team priorities.
- History and the lower player card show UNDER CONSTRUCTION. Player cards retain the headshot, name and fantasy points. Older league keys are pending.
- Group Chat uses a separate Git-ignored SQLite index of one local Instagram export. Preserve paged search, filters, context, bookmarks, statistics and audio/photo/video roulette. See docs/OPERATIONS.md. Keep the full archive local and exclude chat from the shared snapshot.
- Editorial loads private monthly JORDOG editions from data/editorial/jordog/{league}/editions.json and the newest two frozen DRAKE editions for weekly movement. Validate full team coverage. Keep editions out of frontend source and localStorage.
- RAY uses #101010 backgrounds, #1b1b1b cards and #f47c26 accents. Preserve the themed Editorial artwork, OVO chain and unobstructed text. No em dashes in website text.
- Preserve mobile safe areas, standalone iOS spacing, scrolling text tabs, compact filters, keyboard focus and touch-safe hover rules. Keep the font and settings menus on both layouts.

## Engineering and privacy boundaries
- The FETCHING button displays backend progress_percent, an estimated overall percentage based on completed fetch stages and batch/date work. It is monotonic within a job, resets on a new job, stays below 100 while running and does not report completion on error/budget pause. Existing local status polling carries it; no extra Yahoo calls.
- Frontend never handles Yahoo credentials. Navigation, sorting and filtering reuse loaded data. Local startup loads the saved snapshot or starts the first import on an empty database. Local Refresh starts a shared background job.
- One backend process owns OAuth refresh. Serialized GETs, two-second minimum spacing, 25-second timeout, paced 401 retry, 15-minute minimum pause on 429/999, 60-second refresh cooldown. Normal application budget is 900/day, not a verified Yahoo quota. Prior explicitly authorized bounded imports exceeded it; retain usage and resume ordinary fetching after reset, never silently reset counters or raise the normal ceiling.
- Cache survives restarts: normalized snapshot/checkpoints, daily player FP/stats, selected lineup slots, request usage. No raw responses or OAuth secrets in SQLite. It is rebuildable but expensive to recreate; back up private state deliberately before migrations. Seven-day request bookkeeping retention; other runtime data retained until owner clears it.
- Game-context stats fill GP/non-scoring categories; league FP remains authoritative when present. Older missing credited FP uses verified scoring modifiers; missing applicable categories remain unknown. NHL stat 33 is seconds and converts to minutes for aggregate TOI/GP.
- Explicit zero FP plus an entirely blank returned stat line normalizes counting stats to zero. Missing rows, partial lines, nonzero/unknown FP and undefined rates are not zero-filled. Keep this boundary tested.
- Vite dev and preview disable CORS. The local API checks Host and browser Origin, requires the local header for POSTs, and sends no-store responses. Origin-free local publisher requests still work. These controls do not authenticate league members. Do not expose Vite or the API to the internet.
- Keep private configuration, rankings and user data out of Git. Use the publisher field allowlist and enforce hosted access in Supabase. Never rely on hidden tabs for authorization. Do not claim old Git history or the owner README was redacted.
- Keep fetch orchestration separate from pure metrics, persistence, HTTP and rendering. Avoid importing legacy archived code. No Redis/Celery/ORM/microservices needed at this size.

## Next work
1. Plan a one-time import of text and voice notes with separate chat authorization, private audio storage, paged search and mobile layouts. Hosted photo/video roulette tabs should say UNDER CONSTRUCTION. Show "Photo/Video Unavailable" inline. No archive upload has been approved.
2. Import older league keys when supplied, map managers across seasons and build League History.
3. Check historical ownership availability early. Build player trends, transactions and comparisons, then Goon Corner and advanced analytics per TODO.md.
4. Continue scoring reconciliation, automated tests, backup/restore checks and publishing verification.
