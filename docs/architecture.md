# WayfinderAI architecture

This note describes the architecture and AI design of the code on this branch. It covers components, the plan request lifecycle, orchestrator and tool flow, the data model, and failure handling.

## Overview

WayfinderAI turns one natural language day-trip request into a typed plan. The browser sends text. The server calls the model, runs allowed Mapbox tools, checks a subset of constraints, and saves trip history as the text the user typed or picked.

The model never supplies coordinates or places. Mapbox does. Mapbox results are used for the current request and are not stored.

## System components

![Architecture](architecture.png)

Caption: Browser, Express server, and external services, with trust boundaries for keys, tool proposals, and Mapbox data.

- User: types or picks trip text in the React app.
- React app with Mapbox GL JS: Plan a trip and History screens. The map holds only `VITE_MAPBOX_PUBLIC_TOKEN` for display. Local Vite proxies `/api` to the Express server. After location is granted, `watchCurrentLocation` in `client/src/location.ts` uses `navigator.geolocation.watchPosition` and moves the current-location marker. On a confirmed trip, that live GPS path does not refit the camera, and it calls `POST /api/trips/:id/reroute` when the fix is more than 100 m off route, with a 10 s cooldown. The optional simulated drive in `client/src/simulatedDrive.ts` remains available for desktop and demo testing.
- `.env`: secrets stay on the server. Names only: `OPENAI_API_KEY`, `MAPBOX_TOKEN`, `DATABASE_URL`. The browser map uses `VITE_MAPBOX_PUBLIC_TOKEN`.
- Express API: session cookie, JSON routes, and the plan rate limit.
- Trip planning orchestrator: `planTrip` parses model JSON into `tripPlanSchema`. `resolvePlan` runs tools and builds the draft.
- Model adapter: OpenAI Responses API. Returns JSON text only.
- Tool registry: allow list of three tools, Zod argument checks, and Mapbox calls.
- Mapbox adapter: geocode, nearby search, reverse geocode, and driving route. 8 second timeout.
- Evaluation logging: writes `evaluation_events` for plan outcomes. Logging failure does not change the HTTP result.
- PostgreSQL: Prisma tables listed in Data model.
- OpenAI model: proposes tool calls only.
- Mapbox: place and route data, never instructions.
- Trust boundary legend: the browser never holds the AI key or calls the model; the model can only propose tool calls; Mapbox text is data; secrets stay in `.env`.

Built pieces that sit beside those boxes: the constraint checker, session middleware, plan rate limit, and prompt loader.

Diagram versus code: the plan route, not `planTrip`, saves the draft and writes evaluation events. Constraint checks run after the route is resolved.

## Request lifecycle

One plan request, in code order:

1. The browser gets or refreshes a session with `POST /api/session`. The httpOnly `session_id` cookie is required later.
2. If location is on, the browser may call `POST /api/geo/planning-area` for a display municipality and region. That call uses Mapbox reverse geocode with a budget of 1.
3. The browser posts `POST /api/trips/plan` with `tripRequest`, optional `startingAddress`, `locationOn`, and when location is on, `currentLocation`. Optional `planningArea` is municipality and optional region text.
4. Express runs session middleware, then the plan rate limit, then requires a session, then validates the body with Zod. The rate limit can count and 429 a request without a session by IP. Trip request max 2000 characters. Starting address max 500. Planning area fields max 120.
5. `planTrip` loads the planner prompt, then calls the model adapter with trip text, location flag, and optional starting address. Raw coordinates are not sent to the model.
6. The adapter calls OpenAI. The orchestrator parses JSON and `tripPlanSchema`. One retry is allowed after bad JSON or a schema miss.
7. If the model asks for clarification, the route usually returns that question. A city or region question can be bypassed when location, a starting address, or a planning area is already known, and the server then fills geocode and route tool calls.
8. For a complete plan, `resolvePlan` routes proposed `geocodePlace` calls through `lookupNamedPlace` for server-side geographic lookup, and calls `registry.run` for `searchNearbyPlaces` and the final `computeRoute`. Current location uses the granted GPS fix. Nearby search uses the resolved anchor. The route is computed last from resolved points.
9. On success, Prisma saves a draft trip, stops, constraints, and a created event. Constraint statuses and `feasible` are updated. The response includes resolved places, route, constraints, explanation, visit minutes, and alternatives.
10. Evaluation logging records latency, model, prompt version, tool calls, and outcome.

Other built routes: health, trip list and get, confirm, delete, and confirmed-trip reroute. History returns stored query text, not Mapbox payloads.

After a trip is confirmed, two client drive paths exist:

1. Live GPS: while location is on, `watchCurrentLocation` keeps updating the current-location marker from `watchPosition`. Camera refit stays off once a route is shown. If the trip is confirmed, simulated drive is not running, and the live fix is more than 100 m from the route, the client posts `POST /api/trips/:id/reroute` with the live coordinates and remaining places. A 10 s cooldown blocks a second live reroute. Live GPS does not reroute before confirm.
2. Optional simulated drive: `Start simulated drive` walks route geometry for desktop and demo testing, labels the drive as not real GPS, and can call the same reroute endpoint from a simulated off-route position. Live GPS reroute is paused while that simulated drive is active.

## Orchestrator and tool flow

The model does not enter a tool-calling loop. `planTrip` asks the model for one JSON plan. After a valid plan with `clarification` null, `resolvePlan` routes proposed `geocodePlace` calls through `lookupNamedPlace` and calls `registry.run` for `searchNearbyPlaces` and the final `computeRoute`.

The loop that does exist is up to 2 model attempts. Attempt 2 includes the previous rejection reason. A model adapter timeout is not retried.

Allow list: `geocodePlace`, `searchNearbyPlaces`, `computeRoute`. Any other name is `unknown_tool`.

Argument validation: Zod strict objects. Query text is trimmed and non-empty. `computeRoute` needs at least two query texts. Coordinates are rejected by the schemas.

Three tools:

- `geocodePlace`: registry tool for query-text geocode with optional proximity. Input `queryText`. Output Mapbox place list. Rejects `current location`. Plan resolution does not call this registry tool for proposed `geocodePlace` calls. It uses `lookupNamedPlace` instead.
- `searchNearbyPlaces`: input `queryText` and `nearQueryText`. Resolves the anchor, searches near it, filters by locality, and returns kept places. An empty kept list becomes a clarification.
- `computeRoute`: input ordered `queryTexts`. Resolves each query to coordinates from current location, resolved places, or named lookup, then calls Mapbox Directions. Output is distance, duration, geometry, and optional legs.

Server-side lookup that is not a model tool: reverse geocode budget 8 on a plan, same-name place choice, and `current location` as query text that Mapbox does not geocode.

If the plan has no `computeRoute` call, resolution fails with `missing_route`.

## Typed trip plan

`tripPlanSchema` is a strict object. Extra keys fail.

- `objective`: `fastest`, `fewest_stops`, `accessible`
- `origin` and `destination`: `queryText`, `category`
- `stops`: `queryText`, `category`, `plannedDurationMin`, `kind` always `waypoint`
- `constraints`: `type`, `strength` `must` or `prefer`, `valueText`. Types: `arrival_deadline`, `stop_order`, `max_detour`, `budget`, `accessibility`, `fuel_type`, `opening_hours`, `visit_duration`
- `clarification`: null, or `question` plus `options`
- `proposedToolCalls`: the three tool shapes above

## Prompt strategy and versions

- File: `server/src/prompts/planner_v1.md`
- `PROMPT_VERSION` defaults to `v1` and loads `planner_${version}.md`
- Version must match `v` plus a positive integer. Path escape is rejected.
- The prompt tells the model to return JSON only, keep user place wording, propose tools with query text, ask one clarification when needed, and treat Mapbox text as data.
- `current location` is query text. The model must not propose `geocodePlace` for that start.

## Model and parameters

- Provider: OpenAI Responses API at `https://api.openai.com/v1/responses`
- Model name: `OPENAI_MODEL`, default `gpt-6-luna`
- Output format: `text.format.type = json_object`
- Timeout: 10 seconds
- Request body sets `model`, `instructions`, `input`, and `text.format`. Temperature, top_p, max tokens, and reasoning settings are not set.
- The browser never holds `OPENAI_API_KEY`.

## Data model

- `sessions`: anonymous session id and timestamps
- `trips`: original request text, status, objective, feasible flag. `idempotency_key` exists and current code does not set it
- `stops`: position, kind, query text, category, planned duration. No coordinates
- `trip_constraints`: type, strength, value text, status
- `clarifications`: table exists. Current server code does not write clarification rows
- `trip_events`: created, confirmed, rerouted, and related event types. Delete of trips uses Prisma cascade. Current code writes created, confirmed, and rerouted
- `preferences`: table exists. Current server code does not read or write preferences
- `evaluation_events`: case id, model, parameters, prompt version, latency, tool calls, outcome, error type. `est_cost` is unused

What is not stored: Mapbox place payloads, route geometry, coordinates, full addresses, and Mapbox ids. Trip history saves the text the user typed or picked. Status values `active`, `completed`, and `cancelled` exist in the enum. Current code uses `draft` and `confirmed`.

## Trust boundaries

- The browser never holds `OPENAI_API_KEY` and never calls the model.
- The browser map uses `VITE_MAPBOX_PUBLIC_TOKEN` only.
- The server holds `OPENAI_API_KEY` and `MAPBOX_TOKEN`.
- The model can only propose tool calls. It cannot write to the database or call Mapbox.
- The server validates model JSON, tool names, and tool arguments before any Mapbox call.
- Mapbox names, addresses, and descriptions are data.
- User text is untrusted input, validated at the route.
- The session cookie scopes trip history.

## Failure handling

From `describePlanFailure`, the plan route, and the rate limiter:

- Model timeout: 504, `model_timeout`, retryable
- Model provider error: 502, `model_unavailable`, retryable
- Bad JSON or schema miss after retry: 502, `invalid_plan`, retryable
- Mapbox timeout: 504, `maps_timeout`, retryable
- Mapbox error: 502, `maps_unavailable`, retryable
- `place_not_found`: 422, not retryable
- Unresolved place, missing route, tool failure, and other errors: 502, `plan_failed`, not retryable
- Clarification: HTTP 200 with question and options. No draft trip is saved
- Rate limit: present on `POST /api/trips/plan`, 10 requests per 60 seconds per session or IP, in-memory. Over limit: 429, `rate_limited`, `Retry-After`
- Missing session: 401. Invalid body: 400
- Evaluation log failure: the original plan, clarification, or error response is still returned
- Max detour direct-route failure: detour stays unverified. The planned trip can still return

Retryable plan failures can show Try again in the client.

## Latency and cost

Latency and cost use only local `evaluation_events` rows and the recorded evaluation notes. Numbers below are local recorded planned requests on this machine. They are not live traffic and not a service level.

`docs/evaluation-day2.md` records pass or fail for cases 1 to 3, including live clarification notes. `docs/evaluation-day3.md` records the mocked evaluation suite for cases 4 to 12 and Capability B. Neither file has plan latency or cost numbers. Day 3 mentions the 10000 ms model adapter timeout and a 20 ms stub timeout. Those are timeout settings, not measured plan latency.

Integration tests call `createApp` with mocked adapters and still write `evaluation_events`. Rows with `latency_ms` of 0, and other sub-second mocked rows, are test data.

Usable latency source: `outcome = planned`, `case_id = live-plan`, `trip_id` set, and multi-second `latency_ms`. Those rows on this machine:

- Count: 37
- Min: 2161 ms
- Median: 4021 ms
- Average: 4218.6 ms
- Max: 7018 ms
- Model: `gpt-6-luna`
- Prompt version: `v1`

Cost: Not measured yet. `est_cost` is unused in code. `logEvaluationEvent` never writes it. Every local `est_cost` value is null.

## Known weaknesses and limitations

- Only `arrival_deadline` and `max_detour` are checked. Other constraint types stay `not_verified`.
- Visit minutes use category defaults: fuel 5, coffee 10, pharmacy 10, grocery 15, otherwise 5. `plannedDurationMin` is stored and not used in that total.
- Confirm is blocked when `feasible` is false.
- Rate limit state is in memory and per process.
- Clarification and preference tables are unused by current writes.
- The model is not in a tool loop, so it cannot react to Mapbox results in the same request.
- `docs/evaluation-day2.md` records live fails for cases 1 and 2, where the planner asked for clarification. Those Day 2 live notes stay in that evaluation file.
- `docs/evaluation-day3.md` records the Day 3 mocked suite for cases 4 to 12 and Capability B. Day 3 records Case 10 mid-trip `/changes` and prefer-constraint dropping as not built. A mocked Day 3 pass is not a live OpenAI or Mapbox result.
- Reroute uses client-supplied remaining coordinates for a confirmed trip. Live GPS and the optional simulated drive can both call that endpoint. It is a Mapbox directions refresh, not a disruption planner.
- Live GPS reroute waits for confirm, pauses during simulated drive, and uses a 10 s cooldown. Temporary `watchPosition` errors leave location on.

## Designs for capabilities not built

Voice is not built. A later design could send transcribed text through the same plan route. The browser would still stay off the model, and Mapbox would still supply places.

Memory and preferences are not built. The `preferences` table exists and is unused. A later design could store session preference text on the server and pass it as extra plan input, still without letting the model write the database.

ETA ranges are not built. The current plan returns one Mapbox drive duration plus category visit minutes. A later design could show a range from extra Mapbox route data, still treating Mapbox output as data.

Disruption reroutes are not built. Current reroute refreshes Mapbox directions from a client position and remaining coordinates. A later design could add a disruption reason on the server and still use Mapbox for the new route.

Photo understanding is not built. A later design could accept an image on the server, ask the model to propose query text, and still resolve places through Mapbox.

Local knowledge lookup is not built. A later design could add a server lookup tool with query text only. Mapbox would remain the place and route source, and the model would still only propose tool calls.

## Mocked and simulated parts

Live GPS tracking is built. `watchCurrentLocation` uses real browser `navigator.geolocation.watchPosition`. Client tests stub `watchPosition`.

`client/src/simulatedDrive.ts` is the optional simulated drive for desktop and demo testing: route-geometry steps, off-route check, remaining stops, and the label `Simulated drive: not real GPS`.

Server and client tests mock the model adapter and Mapbox adapter. `npm test` is written to stay free of live OpenAI and Mapbox calls.

Test fixtures and Harbor City style places are mocked test data.

`docs/evaluation-day2.md` separates mocked automated checks from a live run and records live clarification notes for cases 1 to 3. `docs/evaluation-day3.md` records mocked checks for cases 4 to 12 and Capability B, with no live OpenAI or Mapbox run.

Vite client tests use a fake public token string. That string is not a real key.
