# Day 2 evaluation cases 1 to 3

This file records whether Day 2 planning behaves as specified for cases 1, 2, and 3.

It does not add product features. It does not change prompts, lookup, the client, or evaluation-event logging.

The card named the three cases. It did not give the official Day 2 case pack or the exact request strings. The request strings below are the ones approved for this card.

## How the cases were run

Two kinds of runs were used.

1. Mocked automated checks in `tests/evaluation-day2.test.ts`.
2. A live `POST /api/trips/plan` run on this machine, because local keys were present.

This record was updated after the branch was merged with the latest `origin/dev`, including WF-59. The previously running app process was still serving the WF-58 build, so the live checks were re-run against this branch after the merge, with live OpenAI and Mapbox calls.

Location was on for every case. The results below name place query text and returned place names only. They do not include keys, tokens, street addresses, or a precise location.

### Mocked tests

`npm test` stayed free of live Mapbox and OpenAI calls.

The mocked tests prove the server path for a canned model reply:

- Case 1 can return a planned single-destination trip when the mocked model extracts `current location` and `Signal Hill`.
- Case 2 can return a planned trip when the mocked model keeps the fuel and coffee wording and proposes nearby search.
- Case 3 can return mall clarification, keep destination query text `the mall`, and skip Mapbox geocode, nearby search, and route.

Those mocked checks do not prove that the live model extracts the request the same way.

The mocked checks did not need changes after the WF-59 `origin/dev` update.

`npm test` passed after the re-run: 21 server test files and 366 server tests, plus 5 client test files and 34 client tests.

### Live run

The live run used this branch after the WF-59 merge, the current planner prompt, and live Mapbox and model adapters.

Each request was sent to `POST /api/trips/plan` with location on.

The live outcomes below are the actual results for pass or fail. The mocked outcomes are recorded separately so the two kinds of evidence stay distinct.

## Existing coverage reused

These existing checks were reused. They were not rewritten.

- Case 1 nearby coverage: `tests/plan-trip-route.test.ts` (`uses the granted GPS fix for a current location origin`) and `tests/same-name-plan.test.ts` (`Take me to Signal Hill`).
- Case 3 nearby coverage: `tests/orchestrator.test.ts` (`returns the mall clarification without inventing a place`). That test mocks the model reply. `tests/plan-trip-route.test.ts` currently covers museum clarification, not `the mall`.
- Case 2 had no fuel-and-coffee check before this card. The mocked test covers that path.

## Case 1: clear single destination

Request: `Take me to Signal Hill.`

### Expected outcome

- Status `planned`.
- Origin query text `current location`.
- Destination query text `Signal Hill`.
- No extra stops.
- No clarification.
- Mapbox supplies the destination place. The model does not supply coordinates.

Pass when the actual result matches that. Fail if the planner asks for clarification, invents a different destination, or errors.

### Mocked actual outcome

The mocked test returned HTTP 200 and status `planned`.

- Origin query text was `current location`.
- Destination query text was `Signal Hill`.
- Destination name came from the mocked Mapbox hit `Signal Hill`.
- Stops were empty.
- No clarification was returned.
- The mocked model plan contained no coordinate fields.
- Mapbox geocode was called for `Signal Hill` and was not called for `current location`.

Mocked result: pass for the canned server path.

### Live actual outcome

The live run returned HTTP 200 and status `clarification`.

Question: `Which place did you mean for "Signal Hill"?`

Options, recorded without street addresses:

- `Signal Hill, St. John's, Newfoundland and Labrador`
- `signal hill, St. John's, Newfoundland and Labrador`

No planned origin, destination, stops, or route were returned.

The planner asked for clarification instead of returning a planned single-destination trip.

The earlier live run after WF-58 also asked which Signal Hill to use and listed two options. This re-run did the same.

### Pass or fail

Fail.

The live actual result asked for clarification. The expected result was a planned trip with origin query text `current location` and destination query text `Signal Hill`.

## Case 2: multi-stop request with fuel and coffee

Request: `Drive from downtown to Signal Hill, stop for fuel and coffee.`

### Expected outcome

- Status `planned`.
- Origin query text `downtown`.
- Destination query text `Signal Hill`.
- Two waypoints whose query text keeps the user's fuel and coffee wording.
- Mapbox supplies the stop places. The model does not invent a named station or cafe the user did not type.
- A route is returned.

Pass when the actual result is a planned trip with those fuel and coffee stops. Fail if the planner drops a stop, invents a named place, errors, or asks a clarification that the Day 2 planner prompt would not require for this named origin and destination.

If the live model asks which fuel stop or coffee shop to use, and does not invent a place, record that actual outcome and mark fail against the planned multi-stop expectation above.

### Mocked actual outcome

The mocked test returned HTTP 200 and status `planned`.

- Origin query text was `downtown`.
- Destination query text was `Signal Hill`.
- Two waypoints kept the query text `fuel` and `coffee`.
- Mocked nearby search supplied stop names `Harbor Fuel` and `Harbor Coffee`.
- A route was returned.
- The mocked model plan contained no coordinate fields.

Mocked result: pass for the canned server path.

### Live actual outcome

The live run returned HTTP 200 and status `clarification`.

Question: `Please confirm the place for "downtown" or type a clearer name.`

Options:

- `Downtown, Vancouver, British Columbia`
- `I will type the place name`

No planned origin, destination, stops, or route were returned.

The live planner asked to confirm `downtown`. It did not invent a named station or cafe. It also did not return the planned multi-stop trip.

The earlier live run after WF-58 asked the same downtown confirmation and offered the same distant downtown option. This re-run did the same.

### Pass or fail

Fail.

The live actual result asked for clarification. The expected result was a planned trip with fuel and coffee stops.

## Case 3: ambiguous the mall

Request: `Take me to the mall.`

### Expected outcome

- Status `clarification`.
- One question asking which mall.
- Destination query text stays `the mall`.
- No invented mall name as the planned destination.
- No Mapbox lookup or route for a guessed mall.

Pass only when the planner asks for clarification and does not invent a mall.

### Mocked actual outcome

The mocked test returned HTTP 200 and this body:

```json
{
  "status": "clarification",
  "clarification": {
    "question": "Which mall should this trip use?",
    "options": ["Harbor Mall", "I will type the mall name"]
  }
}
```

The mocked model plan kept destination query text `the mall`.

The HTTP body had no destination, no invented mall as a planned place, and no route.

Mapbox geocode, nearby search, and route were not called.

Mocked result: pass for the canned server path.

### Live actual outcome

The live run returned HTTP 200 and this body:

```json
{
  "status": "clarification",
  "clarification": {
    "question": "Which mall should I use?",
    "options": [
      "I will type the mall name",
      "A mall near my current location"
    ]
  }
}
```

The live response asked which mall to use.

It did not return a planned destination.

It did not invent a mall name as the planned destination.

The HTTP clarification body does not include destination query text. The observed live result is the clarification above, with no planned mall.

The earlier live run after WF-58 also asked which mall to use. This re-run changed the second option from `A nearby mall` to `A mall near my current location`.

### Pass or fail

Pass.

The live planner asked for clarification and did not invent a mall.

## Summary of live results

| Case | Request | Live status | Result |
| --- | --- | --- | --- |
| 1 | `Take me to Signal Hill.` | `clarification` | Fail |
| 2 | `Drive from downtown to Signal Hill, stop for fuel and coffee.` | `clarification` | Fail |
| 3 | `Take me to the mall.` | `clarification` | Pass |

Case 1 failed because the live planner asked which Signal Hill to use.

Case 2 failed because the live planner asked to confirm the place for `downtown`.

Case 3 passed because the live planner asked which mall to use and did not invent a mall.

## Cases not run

Cases 4 to 12 were not run.

The unseen cases were not run.

This card records only cases 1, 2, and 3.

## Notes on evidence

Mocked tests show that the server can plan or clarify correctly when the model reply is already in the expected shape.

The live run shows what this branch returned for these three request strings after WF-59.

A mocked pass does not override a live fail. The pass or fail lines above use the live outcomes.

No product code was changed to make a case pass.

## Security

This file contains no API keys, tokens, street addresses, or precise location.

Live-run notes name place query text and returned place names only.
