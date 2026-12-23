# WayfinderAI

WayfinderAI is a day of event trip planning app for the Hariat assessment.

## Requirements

- Node.js 24. GitHub Actions uses Node 24. This repo has no `engines` field and no `.nvmrc`.
- Homebrew.
- PostgreSQL 16 from Homebrew.

## Install

Clone the repository and change into it:

```sh
git clone <repository-url>
cd wayfinderai
```

Install dependencies from the repo root:

```sh
npm install
```

## Database

Install PostgreSQL 16 if it is not already installed:

```sh
brew install postgresql@16
```

Start the database:

```sh
brew services start postgresql@16
```

Create the local role and database that `.env.example` expects: role `wayfinder`, database `wayfinderai`, host `127.0.0.1`, and port `5432`.

Homebrew installs PostgreSQL 16 as keg-only, so `psql`, `createuser`, and `createdb` may not be on `PATH`. If those commands are missing, use the Homebrew prefix:

```sh
"$(brew --prefix postgresql@16)/bin/createuser" --createdb wayfinder
"$(brew --prefix postgresql@16)/bin/createdb" --owner=wayfinder wayfinderai
```

If `createuser` and `createdb` are already on `PATH`, the same commands work without the prefix. The `wayfinder` role needs permission to create databases because `npm test` creates a local migrate-test database.

These create steps are required before migrate and before `npm test`.

## Environment

Copy the example file and fill in values locally. Do not commit `.env`.

```sh
cp .env.example .env
```

Secret values stay in `.env`. This README lists names only:

- `VITE_MAPBOX_PUBLIC_TOKEN`: public Mapbox token used by the browser map.
- `MAPBOX_TOKEN`: server-only Mapbox token.
- `OPENAI_API_KEY`: server-only model key. The browser never holds this key.

Non-secret settings:

- `DATABASE_URL`: local PostgreSQL URL. `.env.example` uses `postgresql://wayfinder@127.0.0.1:5432/wayfinderai`.
- `OPENAI_MODEL`: defaults to `gpt-6-luna`.
- `PROMPT_VERSION`: defaults to `v1`.
- `PORT`: server port. Defaults to `3000`. `.env.example` does not list `PORT`.

The server requires `DATABASE_URL`, `MAPBOX_TOKEN`, and `OPENAI_API_KEY`. The client map reads only `VITE_MAPBOX_PUBLIC_TOKEN`.

## Migrate

After `.env` exists and PostgreSQL is running, apply migrations from the repo root:

```sh
npx prisma migrate dev
```

## Start the app

Use two terminals, both in the repo root.

Start the server:

```sh
npm start -w server
```

The server listens on `http://127.0.0.1:3000` by default. Health is `GET /api/health`.

Start the client:

```sh
npm run dev:client
```

Vite prints `http://localhost:5173/` by default.

If `VITE_MAPBOX_PUBLIC_TOKEN` is missing, the map stays in the missing-token state and shows `Mapbox public token is missing.`

## Features

These features are built on this branch. Each item is one capability a user can try on Plan a trip or History.

- Location with denial fallback: The browser asks for location. If it is denied or unavailable, the screen shows `Location is off` and asks for a starting address plus city or town and province or region. When location is granted, `watchCurrentLocation` in `client/src/location.ts` uses `navigator.geolocation.watchPosition` to keep live browser GPS updated. On a confirmed trip, if the live position is more than 100 m off the route, the app reroutes automatically, with a 10 s cooldown between live reroutes. The optional simulated drive and off route demo remain available for desktop and demo testing and are labeled `Simulated drive: not real GPS`.

- Natural language planning with clarification: The user types a trip request. If a place or constraint is ambiguous, the planner returns a question and options instead of inventing a place. Bare unnamed places such as `the mall` need one clarification. The planner must not invent a mall name for that request.

- Mapbox geocoding and routing: Mapbox supplies place lookups and routes. The server looks up named places, nearby category stops, and driving routes through Mapbox. The model does not supply coordinates or places. Open drafts display resolved place names. Trip history stores the text the user typed or picked.

- Multi stop route with distance and ETA: A draft trip lists origin, stops, and destination, with total distance, ETA, and per-leg times when legs are present. The map draws the driving route after a successful plan.

- Trip history with view and delete: History lists saved trips for the session, opens one trip, deletes one trip, or deletes all trips. History is scoped to the current session cookie.

- AI failure fallback: A model or map outage shows a readable error. Retryable failures also show Try again and keep the request text. Non-retryable failures show the error without Try again.

- Constraints and trade offs: The draft shows each constraint as Met, Not met, or Not verified, plus a route explanation. A missed must arrival deadline can list alternatives such as leaving earlier or dropping a stop. The draft also shows a must-constraint alert when the trip cannot meet a must constraint.

## Acceptance scenarios

Each scenario names the feature that satisfies it. All three features exist on this branch.

1. Ambiguous request `Take me to the mall and stop for gas`: natural language planning with clarification. The planner prompt requires one clarification for a bare unnamed place such as `the mall`, and it must not invent a mall name. Existing tests cover `Take me to the mall.` This exact combined sentence is not in the test files. This README names the clarification feature and does not claim a recorded live run of that exact sentence.

2. Provider or model outage: AI failure fallback. `describePlanFailure` returns retryable messages for model timeout, model unavailable, maps timeout, and maps unavailable. The plan screen shows the error and Try again. Try again keeps the typed request text.

3. Constraint conflict `Visit gas, pharmacy and coffee, and arrive in 20 minutes`: constraints and trade offs. `tests/route-explanation.test.ts` covers `visit gas, pharmacy and coffee, arrive in 20 minutes` as not met and infeasible. The screen shows the must-constraint alert, the Constraints panel, the explanation, and alternatives when a must arrival deadline is missed.

## API

These routes are registered in `server/src/app.ts` and `server/src/routes/`. `POST /api/trips/plan` is rate limited to 10 requests per 60 seconds.

Most trip and geo routes require a session. Health does not. `POST /api/session` creates or refreshes the session cookie.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Return `{ status: "ok" }` when the server is up. |
| POST | `/api/session` | Create or refresh the session cookie used by later trip routes. |
| POST | `/api/geo/planning-area` | Reverse geocode the current location into municipality, region, and country for the planning-area fields. |
| POST | `/api/trips/plan` | Plan a trip from the typed request. May return a draft, a clarification, or a failure. Rate limited. |
| GET | `/api/trips` | List saved trips for the current session. |
| DELETE | `/api/trips` | Delete every saved trip for the current session. |
| GET | `/api/trips/:id` | Return one saved trip for the current session. |
| DELETE | `/api/trips/:id` | Delete one saved trip for the current session. |
| POST | `/api/trips/:id/confirm` | Confirm a draft trip so it can be driven. |
| POST | `/api/trips/:id/reroute` | Recompute a driving route from a current point through remaining stops on a confirmed trip. |

## Simulated movement

Confirmed trips have two movement behaviors.

Live GPS uses real browser location. `watchCurrentLocation` in `client/src/location.ts` calls `navigator.geolocation.watchPosition`. On a confirmed trip, `PlanTripScreen.tsx` reroutes automatically when the live position is more than 100 m off route, with a 10 s cooldown. A live reroute is labeled `Rerouted from your current location`. Live GPS watching can continue while location is on, and live reroute is paused while the simulated drive is active.

The simulated drive is optional. `client/src/simulatedDrive.ts` and `PlanTripScreen.tsx` provide a simulated drive and off route demo for desktop and demo testing. After a trip is confirmed, the screen can start a simulated drive, simulate going off route, and reroute from the simulated position. This demo uses simulated location, not real GPS. The screen labels it with `Simulated drive: not real GPS`. A simulated reroute is labeled `Rerouted from the simulated position`.

## How this was built

What I designed, implemented and verified: I designed the architecture, security and privacy boundaries, database schema, ticket breakdown, and test scenarios, reviewed every implementation plan and pull request before merging, and manually verified live planning, clarification, constraint trade offs, simulated driving, and live GPS rerouting in the browser.

AI coding tools used: I used Cursor Pro and KanDev to orchestrate AI workflows across small, scoped tickets, with manual plan reviews, code reviews, automated Vitest and Playwright suites, and live browser verification on every change. The app itself calls OpenAI GPT-6 Luna (`gpt-6-luna`) through the Responses API for natural language trip planning.

## Tests

`npm test` runs the Vitest unit and integration tests. It needs local PostgreSQL, a `.env` file with `DATABASE_URL`, and a migrated app database.

```sh
npm test
```

Playwright browser tests are separate. `npm test` does not run Playwright.

Playwright starts its own client on port 5173, so stop `npm run dev:client` before `npm run test:e2e`.

Install the Chromium browser Playwright uses:

```sh
npx playwright install chromium
```

Then run the browser tests:

```sh
npm run test:e2e
```

The location-denial Playwright test does not need a real Mapbox token, an OpenAI key, or PostgreSQL.

## Documentation

- [Architecture](docs/architecture.md)
- [Security and privacy](docs/security-privacy.md)
- [Day 2 evaluation](docs/evaluation-day2.md)
- [Day 3 evaluation](docs/evaluation-day3.md)
