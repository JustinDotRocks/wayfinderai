# WayfinderAI

WayfinderAI is the Hariat Technologies assessment app: a day of trip planning app that turns a natural language request into a trip plan.

## Stack

* Frontend: React, TypeScript, Vite, Mapbox GL JS
* Backend: Node.js, Express, TypeScript
* Database: PostgreSQL with Prisma
* Validation: Zod
* Tests: Vitest and Playwright
* Model: OpenAI GPT-6 Luna (`gpt-6-luna`) through the Responses API, behind a model adapter

## Folders

* `client/` React app
* `server/src/routes/` REST endpoints
* `server/src/constraints/` constraint checker, stop ordering and explanations
* `server/src/orchestrator/` planner loop and schemas
* `server/src/prompts/` versioned prompt files
* `server/src/tools/` tool registry and tools
* `server/src/maps/` Mapbox adapter
* `server/src/models/` model adapter
* `server/src/db/` Prisma client
* `server/src/middleware/` validation, errors and session
* `server/src/config/` environment variables checked with Zod
* `prisma/` schema and migrations
* `tests/` unit, integration and end to end tests
* `docs/` architecture diagram and notes

## Commands

These commands are added by later cards. Until then, do not invent scripts.

* Install: `npm install`
* Start the database: `brew services start postgresql@16`
* Migrate: `npx prisma migrate dev`
* Start the client and server: added when those apps exist
* Tests: `npm test`

## App rules

* The model never supplies coordinates or places. Mapbox does.
* Mapbox results are used and not stored. Trip history saves the text the user typed or picked.
* Secrets stay in `.env`.
* The browser never holds the AI key. Model calls and tool runs stay on the server.
* The model can only propose tool calls. It cannot write to the database or call Mapbox directly.

## Testing

* Tests are written on the same day as each feature.
* `npm test` must pass before pushing, once that command exists.

## Safety and scope

* Never log, commit, print or paste secrets.
* Never commit `.env`.
* Stay within the task. No unrelated changes.
* Validate untrusted input at trust boundaries.
* Stop and report when something is unclear.

## KanDev

* Work branches start from `dev`, and pull requests go to `dev`.
* `main` is only updated by Justin. Never open or merge pull requests to `main`.
* Backlog: plan only, then stop. No code edits, branches, commits or pushes while planning.
* Ready: Justin moving the card to Ready approves the Backlog plan.
* In Progress: implement the approved plan only, run the card's Verify commands, then commit, push and open a draft pull request.
* Review: fixes Justin sends are committed on the same pull request branch.
* Never merge, approve, close or retarget pull requests, and never create or move cards.
* If a card has no Backlog plan when work starts, or something is unclear, stop and report what is missing.
* Stacked cards: follow a `Depends on: WF-N` line in the card prompt, and base the branch on the parent branch.
