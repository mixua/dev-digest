# notify — outbound webhook notifications

Sends DevDigest events (review finished, finding accepted) to subscriber URLs.

- `POST /notify/preview` — send a sample event to a URL and show the response.
- `POST /notify/redeliver` — manually re-deliver the last event.
- Deliveries time out after `timeoutMs` and are signed with HMAC-SHA256.

Not registered in `modules/index.ts` yet — wiring lands in a follow-up PR.
