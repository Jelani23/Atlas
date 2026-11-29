# ESPN fantasy knowledge foundation



## Architecture audit and verified inventory (2026-11-27)



Existing `espnFantasy.js` invokes the installed `espn-api` Python bridge. Credentials stay in backend environment variables. The existing semantic fantasy interpreter, tool executor/permissions, deterministic analysis, presenters, Response Builder and Personality Engine remain in place. Existing analysis covers weekly optimization, forecasts, waiver and trade scenarios.



A successful live snapshot returned 10 teams, 118 rostered players, 48 bounded available-player candidates, 1,200 NBA games and 95 fantasy schedule entries. Expanded snapshot validation verified 11 scoring weights, `FIRSTGAME_WEEKLY`, and PG/SG/SF/PF/C/G/F/UTIL/UTIL plus two bench and one IR slots. Successful collection proves these views worked for the configured league/season at audit time, not that every field or future request is guaranteed.



| Category | Existing source/parameters | Verification and limits |

|---|---|---|

| League identity/settings | `get_league` mSettings view, leagueId/season/private cookies | Live verified. Scoring settings were omitted by the old adapter; now included with ESPN stat labels. Unknown numeric commissioner codes are not guessed. |

| Rosters/standings/eligibility/locks | league teams / roster entries | Live verified all 10 teams and 118 players. IDs and current fantasy ownership are separate from NBA team identity. |

| Current matchups | `box_scores`, configured current period | Live verified. Existing analysis preserves weekly lock constraints. |

| NBA calendar | library pro_schedule | 1,200 entries live verified. Scheduled appearance is not confirmed participation. |

| Fantasy schedule/history | league raw schedule, selected safe fields | 95 entries live verified; no claim of complete historical rosters before installation. |

| Available players | `free_agents(size=50)` | 48 after owned-player exclusion in audit. Bounded sample, never a complete waiver pool. |

| Injuries | fantasy flags plus public ESPN NBA injury endpoint | Adapter implemented, season checked; public enrichment can fail independently and carries a notice/source timestamp. |

| Transactions | Implemented in the November 28–29 acquisition increment | Authenticated ESPN activity feed verified; source-reported records are stored separately from inferred roster changes. Bounded recent coverage, not a complete archive. |

| Daily forecasts | Implemented November 28 from stored verified inputs | Current matchup, recorded starters, future games only; no weekly-total substitution. |



Supabase connection was verified. Existing World Model is one JSON record; Knowledge Library and Procedural Memory are separate general-purpose stores. Fantasy tables were absent before migration. Private, rapidly changing league data stays in dedicated storage rather than being copied into general semantic memories.



## Implemented integration



The Python snapshot includes scoring rules, coverage metadata and fantasy schedule entries. Validation rejects wrong league/season, incomplete team inventories/rosters, duplicate owned players, missing scoring configuration and invalid timestamps. Empty team rosters are conservatively rejected until a completeness policy for genuinely empty teams is added.



Migration `backend/src/database/migrations/018_fantasy_knowledge.sql` creates:



- `fantasy_current`: one latest verified structured snapshot per league/season.

- `fantasy_history`: baseline, daily and meaningful-change snapshot versions.

- `fantasy_events`: stable, deduplicated observed changes with before/after values and detection intervals.

- `fantasy_sync_state`: last success, attempts, failures and distributed worker lease.



Snapshot documents retain stable ESPN team/player/game IDs and relationships. This first schema deliberately uses validated domain documents instead of ten partially synchronized relational tables; indexes support scope/time retrieval. Large-scale per-player SQL analytics can add projections later. Snapshot, history, events and sync status commit atomically in one SQL transaction with lease and expected-revision checks. A failed collection does not delete or replace current state. Anonymous and browser-authenticated roles have no access; only the existing backend service role can read/write.



The reusable boundary is an acquisition worker with injected fetch/repository/clock, normalization/change detection, and a repository commit contract. No model calls occur in synchronization. One backend process timer plus a three-minute database lease prevents local overlap and competing host workers. Retries use bounded exponential backoff; process termination releases ownership after lease expiry.



The host server starts the worker after initialization, with a 15-second startup delay. Clients never start their own worker. It silently collects one shared snapshot every five minutes by default. This bundles settings, rosters, schedules and player candidates rather than adding independent request-heavy category timers. The interval can be tuned, but live one-minute score polling and separate per-category schedules are not implemented yet.



Context Builder fetches fantasy knowledge only for relevant domain requests/contextual continuations. It includes scoped roster ownership, verified rules when relevant, selected player references, schedule counts and recent events when requested. Stored observations are labeled with retrieval time/freshness and treated as data, not instructions. It does not inject fantasy data into unrelated chat. On-demand legacy tools remain available; supported failed reads can return explicitly labeled last-known stored data.



The existing Response Builder receives these tools through its compatibility adapter; deterministic values are not reworded by an extra model call. Ordinary conversation uses its existing generation/personality path. This is not a guarantee that free-form opinions are hallucination-free.



## Setup and controls



Run migration 018 in the Supabase SQL Editor using the existing project. No new ESPN cookies or Supabase key are required if the old integration works. Never paste credentials into chat.



In `backend/.env`:



```dotenv

ATLAS_FANTASY_SYNC_ENABLED=true

ATLAS_FANTASY_SYNC_INTERVAL_MS=300000

```



Disable automatic and stale-context-triggered refreshes with `ATLAS_FANTASY_SYNC_ENABLED=false`, then restart the host. Explicit manual sync remains available. Valid interval range is clamped to 60 seconds–one hour; repeated failures back off up to one hour. Existing source process timeout is 45 seconds; database calls are bounded to 3–10 seconds.



From the repository root:



```powershell

node backend/scripts/fantasyKnowledge.js sync

node backend/scripts/fantasyKnowledge.js sync_status

node backend/scripts/fantasyKnowledge.js settings

node backend/scripts/fantasyKnowledge.js knowledge

node backend/scripts/fantasyKnowledge.js history

```



Conversation supports `Fantasy NBA: settings`, `knowledge`, `history`, `sync status`, and `sync`, plus semantic requests routed to these actions. Questions about remembered league rules can also use the ordinary conversation path with verified context. History is the most recent 30 recorded events, not an exhaustive historical search.



## Validation and remaining work



Offline JS tests cover scope/completeness checks, baseline suppression, event IDs, membership changes, overlap prevention, failure retention, restart and domain isolation. PGlite executes the migration twice and tests SQL leases, atomic state updates, stale-write rejection and role grants. Existing Python and ESPN integration/intent/analysis/conversation tests are retained.



Live API verification does not establish that Supabase migration or first persistent sync has completed; check CLI status after applying migration. Test passive acquisition with the host idle, then restart and inspect stored knowledge. No roster transactions are performed by these tests or this implementation.



Remaining after the November 28–29 acquisition increment: historical coverage beyond the bounded ESPN feed, user-confirmed rule overrides with conflict handling, scans beyond the configured player cap, persisted/versioned issued-projection records, user-defined nickname aliases, watchlists/notifications, and dashboard controls. ESPN activity acquisition, bounded player pagination and optional-category scheduling are now implemented. Named/date-filtered observations, archived rosters, daily projections and forecast reconstruction are now implemented as described below. Existing procedural algorithms are reused rather than having an LLM write executable procedures. General Knowledge Library and User Profile remain authoritative for concepts and user preferences; this worker does not overwrite them.





## November 27 conversational reliability update



- `backend/src/models/promptBudget.js`, the Ollama provider, and the context builder now bound prompt assembly. Whole optional context sections and oversized old dialogue are omitted before sending a request; current user text and system messages are never silently sliced. The provider reserves response capacity and caps generation to the remaining estimated window. Estimates use UTF-8 size, not the model tokenizer; unusually large current requests receive a readable limitation. This adds no model call and does not increase the configured context window.

- Fantasy context excludes irrelevant full matchup calendars and historical before/after settings blobs. Healthy players carry no misleading return-date fields. Matchup follow-ups can retain both teams. Stored timestamps are unchanged, while model-facing fantasy context and deterministic response paths use readable local dates. `ATLAS_TIMEZONE` defaults to `America/Chicago`; invalid zones fall back to UTC.

- `fantasy_lineup_rules` extends the existing semantic parser and verified factual response adapter. Weekly lock interpretation is deterministic; it does not assume Sunday deadlines or claim a particular lineup is still editable. Unknown lock codes are reported as unverified. No write permissions changed.

- Request failures retain technical server logs but return one friendly error through the existing delivery path.



Validation: 16 targeted regression scripts passed (fantasy facts/knowledge/presentation/intent/analysis/conversation, provider payloads, response builder/usability/recovery, input interpretation, screen conversation, context retrieval, analysis context, source routing, personality). Synthetic league-sized context plus oversized history retained evidence within an 8192-token configured window; budgeting measured about 1.6–2.1 ms locally. A real Ollama composition with oversized history completed in 8.65 seconds without HTTP 400 but misinterpreted weekly locks, motivating the deterministic lineup adapter. Live semantic routing then selected that adapter in 5.49 seconds and 4.15 seconds. One intervening paraphrase hit the existing 6-second interpreter deadline; the successful 4.15-second diagnostic rerun used a 30-second test-only deadline. Production timeout remains unchanged. These are isolated fixture tests, not proof of full live ESPN conversation accuracy or a latency improvement across all inputs.



Next live check: restart the Windows host, ask naturally about roster, scoring, daily versus weekly starters, matchup outlook and what could change it, then refresh and ask when the information was checked. No additional SQL migration is required by this update. Broader roadmap items listed above remain pending.



## November 28 historical and future awareness

Implemented through the existing ESPN tool, semantic interpreter, permission boundary, and Response Builder compatibility adapter:

- Filtered observed history by fantasy team, player and detection day/range. Supabase filters before applying the result limit; current output is capped at 30 matching records with a truncation notice. Empty matches never imply no real transactions. Observations retain before/after ownership and detection intervals, plus recording-baseline coverage.
- Archived roster retrieval on or before a requested day. It identifies the actual saved observation time and resolves the opponent from that historical snapshot. It never substitutes today's roster for missing archives.
- Deterministic schedule counts for individual players and league/team comparisons, for current/next matchup periods or individual days. Total and not-yet-started counts are separated; bench/IR and unknown calendar data are explicit.
- Daily production scenarios from recorded starters for a day within the current matchup. Already-started games are excluded from remaining production. Missing rates/schedules prevent a complete points estimate. Injury estimates remain conditional. The daily calculation does not optimize or modify the lineup and does not claim a weekly final score.
- Forecast history reconstructed from archived inputs using the current calculation code, with same-matchup/opponent checks, missing-input rejection, score/game-count changes, and observed input-change categories. This is not a record of forecasts originally issued or a numerical attribution of each cause.
- Name resolution supports full names, unique surnames, accent/punctuation normalization, and ambiguity questions. It does not guess arbitrary nicknames. Historical player filters currently resolve identities from the current roster/candidate pool; a player no longer present may require an archived roster lookup instead.
- Date resolution uses local calendar boundaries with DST handling for history. Schedules use the NBA calendar in Eastern time. Supported dates: today/tomorrow/yesterday, explicit YYYY-MM-DD dates, named weekdays and this/next/last weekday qualifiers. History also supports recent/past-seven-day windows. Other calendar wording requires clarification. Unqualified weekdays mean the upcoming occurrence including today; qualified weekdays use Monday-Sunday calendar weeks.
- Opportunistic stale refreshes respect worker freshness/backoff and automatic-sync disablement. Stored knowledge queries return available data with stale labels instead of waiting for a full ESPN collection. Explicit sync remains a foreground refresh.

New modules in `backend/src/integrations/fantasyKnowledge`: `references.js`, `timeWindow.js`, `queryParameters.js`, `historicalQueries.js`, `scheduleQueries.js`, and `projectionHistory.js`. Extended `repository.js`, `runtime.js`, `capabilities.js`, ESPN action/intent definitions, tool descriptions, the input interpretation prompt, and capability guidance. The existing projection cache now distinguishes daily and weekly windows. The host CLI accepts the new actions and an optional parameters JSON argument. No additional SQL migration or credentials are required.

Validation: all 19 selected regression scripts passed, including the two new temporal query/routing suites, original ESPN calculations, parser, Response Builder, personality, screens, source routing, context retrieval, provider payloads and PGlite SQL tests. New coverage includes DST days, ambiguous/accented names, team ownership, filtered queries before limits, unknown/pre-baseline history, day versus week cache isolation, missing projection data, injury scenarios, already-started games, and same-matchup archive comparisons. Read-only production Supabase verification succeeded for stored current state (10 teams), team/player event filters, archived snapshot selection and baseline retrieval. Zero matches for those event filters were treated as zero recorded observations, not proof of no transactions.

Performance: on a two-team/nine-game fixture, combined schedule plus daily calculation took a median 9.18 ms (maximum 27.34 ms across ten runs), with no model calls. This is not a full-league or end-to-end latency measurement. Local Ollama returned ECONNREFUSED during this session, so real-model semantic accuracy and conversational latency for these additions remain unverified; fixture-based routing tests passed. No ESPN roster changes or trade submissions were performed.

This completes another substantial implementation increment, not the full workflow. Optional dashboards/notifications and the remaining acquisition/analytics work above are still pending. User live testing can remain deferred until the next integrated checkpoint.


## November 28–29 acquisition completion

The agreed acquisition batch is implemented and verified against ESPN and existing Supabase storage. No new migration, credentials, or dependency installation is needed.

### Source transactions

The authenticated communication endpoint used by the installed espn-api client is read directly so stable source identity is preserved. Only normalized player identity, known fantasy team IDs/names, action, occurrence time and hashed identity are retained; raw message text, account identifiers and credentials are excluded. Adds, waiver adds, drops and trades are supported. The first successful scan returned 116 ESPN-reported activity records. They were persisted as `espn_transaction` events; a later successful repeat sync left the total at 116, verifying deduplication. Inferred changes remain a separate event class and are excluded from transaction reports. Transaction queries filter by ESPN occurrence time, not discovery time.

The semantic interpreter exposes transactions through natural requests, using the existing tool permission and Response Builder compatibility paths. Its metadata states the last successful source check and bounded coverage. Empty results do not prove no real transactions occurred. Activity pagination is bounded by topic count, and message sets can themselves be limited; reaching the end of returned pages is not proof of a complete season archive.

Source references: [espn-api league implementation](https://github.com/cwendt94/espn-api/blob/master/espn_api/basketball/league.py) and [basketball client documentation](https://github.com/cwendt94/espn-api/wiki/League-Class-Basketball). Installed client code and actual authenticated requests were checked rather than assuming every documented field was available.

### Broader player coverage

Available players and waivers are paginated with offsets, stable-ID deduplication, an owned-player exclusion, and explicit coverage metadata. Default cap: 500 source entries; configurable range: 50–2000. A repeated/overlapping page stops the scan and marks coverage partial. A failed scan retains the previous successful pool and its timestamp during background sync. The verified scan returned 497 unowned candidates after filtering, versus the earlier 48-candidate sample. It reached the configured cap, so full-pool coverage is NOT claimed.

To keep lineup calculations bounded, waiver scouting ranks the acquired pool by scheduled projected production and optimizes up to 80 candidates. Its report discloses both the acquired pool size and shortlist size. This is broader acquisition plus bounded analysis, not a claim of exhaustive optimal scouting. The legacy concise free-agent listing remains a limited display; the broad pool feeds stored knowledge and snapshot-based analysis.

### Refresh cadence and failure behavior

One host worker and the existing database lease remain responsible for synchronization. Core scores, rosters, settings and schedule data are collected together by the existing league snapshot call. They do not have independently configurable timers. Separating those tightly coupled upstream views would require another acquisition change; the current choice preserves a consistent core snapshot.

Optional categories have independent due times and exponential failure backoff, persisted inside snapshot acquisition metadata. Checks are evaluated on core-worker ticks, so a category cannot refresh faster than the core tick. Explicit manual sync forces all categories. Automatic refreshes honor stored freshness/backoff and `ATLAS_FANTASY_SYNC_ENABLED=false`.

Optional backend environment settings (existing defaults work without edits):

```dotenv
ATLAS_FANTASY_SYNC_INTERVAL_MS=300000
ATLAS_FANTASY_PLAYERS_INTERVAL_MS=900000
ATLAS_FANTASY_TRANSACTIONS_INTERVAL_MS=300000
ATLAS_FANTASY_INJURIES_INTERVAL_MS=300000
ATLAS_FANTASY_PLAYER_LIMIT=500
ATLAS_FANTASY_ACTIVITY_LIMIT=100
```

Player interval defaults to 15 minutes; transactions and injury enrichment default to 5 minutes. Optional intervals are clamped to 1 minute–24 hours; failure backoff caps at 24 hours. Activity topic cap is 25–250. Skipped or failed categories retain their original successful-check timestamps. Players now owned in the fresh core snapshot are removed from retained available-player data. Optional failures are disclosed by sync replies rather than claiming all knowledge is up to date.

### Changed files and validation

New acquisition modules: `backend/integrations/espn/acquisition.py`, `backend/src/integrations/fantasyKnowledge/acquisitionPolicy.js`, and `transactionEvents.js`. Extended snapshot/bridge collection, sync/runtime/repository validation and queries, semantic tool descriptions, capability guidance, presenters and tests. Reused the existing private `fantasy_events` and snapshot tables. Also corrected mixed text encoding in the factual response module/test and reused a date formatter in deterministic analysis to avoid repeated formatter construction.

Validation completed: 20 targeted JavaScript regression scripts and 16 Python unit tests passed. Coverage includes pagination end/cap/repeat handling, ownership exclusion, transaction source identity and field minimization, category scheduling/backoff, retained data timestamps, source-versus-observed history filters, partial failure presentation, SQL deduplication, existing analysis, parser, Response Builder, personality and screen paths. `git diff --check` was checked separately.

Live verification: a full read-only source collection took about 7.5 seconds; a later collect/persist/count verification took about 12.7 seconds. Ten teams, 497 available-player candidates and 116 source activity records were retained. Both syncs succeeded with no unavailable optional sources; player coverage remained explicitly partial due to its cap. No ESPN roster moves, pickups, drops or trade submissions occurred. Ollama still returned ECONNREFUSED at the final availability check, so real-model interpretation accuracy and total conversational latency remain for user live testing after restarting the host. Offline semantic fixtures passed; they are not a replacement for that live test.
