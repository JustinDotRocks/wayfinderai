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
