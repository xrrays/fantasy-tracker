# Dashboard Operations

The owner maintains README.md; this is the implementation-maintained setup guide.

## Fresh checkout
1. Create a Python virtual environment: `python -m venv .venv`.
2. Install `backend/requirements.txt` using that environment's Python.
3. Copy `backend/keys.example.py` to ignored `backend/keys.py` and enter your league key and optional favorite team key.
4. Place the owner's approved Yahoo OAuth configuration in ignored `backend/oauth2.json`. Never put it in frontend/public or commit it. A fresh clone does not provision Yahoo approval or account authorization.
5. Run `npm ci` from frontend, then `npm run dev`. UI binds to 127.0.0.1:5174 and API to 127.0.0.1:8001. An existing API is reused; stopping this launcher only stops a backend it started.

`npm run dev:ui` starts UI only. `npm run build` checks TypeScript/builds production files. `npm run preview` previews that build and requires the API separately. These commands run from frontend.

Run offline checks from root: `.venv/Scripts/python.exe -m unittest discover -s test -p "test_*.py"`. On Unix use `.venv/bin/python`. The synthetic preview is `python test/preview_dashboard.py --port 8002`; Vite must be explicitly configured to proxy that port. Never substitute demo data for real results.

## Windows Desktop shortcut

From the project root, run `powershell.exe -NoProfile -File .\scripts\install-desktop-shortcut.ps1` to install or recreate **RAY FANTASY LOCAL**. The separate **RAY FANTASY** shortcut opens the hosted Chrome app. Double-click the local shortcut to start the local app and open your default browser. It reuses an already responding dashboard. When the shortcut starts the servers, the minimized launcher window keeps them running. Open that window and use Ctrl+C to stop them.

The app opens the last saved database snapshot immediately once the API is ready. Use Refresh to request fresh league data. An empty database starts the initial import automatically.

## Private state
The SQLite cache and manual/AI editorial editions live under ignored data/. They survive restarts and are not in a clean checkout. Run `.venv/Scripts/python.exe scripts/backup-dashboard.py` from the root to create an integrity-checked SQLite snapshot in ignored `data/backups/`. SQLite's backup API can take this copy while the app is running. Carry over editorial files separately if needed. Credentials require a separate protected backup; do not store their values in logs or database exports.

Monthly Jordog editions are JSON month-to-team-key arrays at data/editorial/jordog/{league}/editions.json; every edition must rank each team exactly once. DRAKE context/publish commands are `python -m backend.editorial context` and `python -m backend.editorial publish path/to/draft.json`; they read the cache only. Publishing does not itself schedule anything.

The request budget is an application safeguard, not Yahoo's documented quota. Paused imports resume from retained facts. Do not clear the database or counters to restart an import. The API is read-only upstream; local POST refresh endpoints coordinate cache work.

## Local Group Chat archive

Group Chat is available only through the local dashboard. Keep all exports, media, bookmarks and indexes under ignored `data/`. Never bundle them with the frontend or upload them in the league snapshot.

Optional display names are read from `data/group chat/sender_labels.json`, an ignored JSON object mapping exported names to display names. Changing labels takes effect on the next request. Rebuild an older index to recover reaction authors from the original JSON.

Chat Stats counts archived messages in Calgary time. Search Term counts messages containing the word or phrase, once per message. Bookmarks live in the separate ignored `data/group_chat_bookmarks.sqlite3` file. Keep that file when moving the archive or making a backup to preserve bookmark titles, summaries and message links.

Put the exported group chat photos and MP4 videos in flat `data/group chat/photos/` and `data/group chat/videos/` directories, then rerun the archive import to link them by filename. Photos and videos open in the same in-page viewer. Video playback starts on demand and supports seeking. Keep both media folders alongside the archive. Video references without a local match show as unavailable.

Place one Instagram group chat's numbered JSON parts in `data/group chat/messages/` and the original voice-note files in `data/group chat/audio/`. From the project root, run `.venv/Scripts/python.exe -m backend.group_chat` to build or rebuild the search index, then open **Group Chat**. The import reads the originals and replaces `data/group_chat.sqlite3` after validation. Keep the export and audio files for rebuilds and playback. Both folders and the index are Git-ignored. The dashboard cache backup does not include them.

## Private beta

Vercel serves the static hosted frontend. Supabase Auth handles sign-in and league membership controls access to `league_snapshot`. Hosted refresh checks for a newer publication. Only the local backend fetches Yahoo data. Keep Vite and FastAPI on loopback.

- From `frontend/`, run `npm run build -- --mode hosted --outDir dist/hosted` with the project URL and publishable key in ignored `frontend/.env.hosted.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`. Never put a privileged key in client configuration.
- For an approved static deployment, copy `frontend/vercel.json` into the hosted output for security headers. Verify the output excludes private files and Group Chat code. Deploy only the hosted output.
- A clean checkout does not provision Supabase tables, membership policies, the publishing function or private credentials. The uploader uses the same frontend configuration and a separate Windows account-protected secret in `data/publish.key`.

## Scheduled updates

The publishing PC must be available with the owner signed in. Check the following jobs in local time.

| When | Job | Action |
| --- | --- | --- |
| Daily 8 AM and 11 PM | Windows - RAY Fantasy Publish | Refresh Yahoo and upload the private snapshot |
| Monday 9 AM | Codex - PUBLISH DRAKE | Validate the morning snapshot and write the weekly edition locally |
| Monday 10 AM | Windows - RAY Fantasy Monday Edition | Upload the snapshot with the latest edition |

`scripts/install-publisher.ps1` defines the two Windows jobs. The Codex schedule is managed separately. Check Last Run Result in Windows Task Scheduler and the latest Codex run when troubleshooting.

Run `.venv/Scripts/python.exe -m backend.editorial weekly-context` from the project root to check the latest completed Sunday. Skip an already published week. If the snapshot is stale or incomplete, check the morning refresh before writing an edition. Verify a new local edition with `backend.editorial context`. A missed Monday upload can be picked up by the next successful daily publication.

## Source map

- `backend/server.py` handles local HTTP access. `service.py`, `yahoo_client.py`, `normalize.py` and `cache.py` handle refreshes, Yahoo requests, normalization and storage.
- `backend/editorial.py` writes local editions. `backend/publish.py` prepares and uploads the hosted snapshot. The `group_chat*` modules handle the local archive.
- `frontend/src/` contains the views, shared components, types and CSS. `Hosted.tsx` handles hosted sign-in and snapshot loading.
- `scripts/` contains installers, backups and live diagnostics. `test/` contains offline checks and the synthetic preview.
