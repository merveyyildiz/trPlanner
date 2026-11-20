# ADR 0014 — Places search provider

- **Status:** Accepted
- **Date:** 2026-11-20
- **Phase:** 6 — Places & daily map

## Context

Phase 6 needs place search (`GET /v1/places/search`) behind a backend proxy (ADR 0001: key stays on
the server, provider swappable, cacheable). Constraints that matter more than usual here:

- **Offline-first.** A chosen result becomes a row in `places` (ADR 0015) and is synced to the
  device so the map and list work abroad without internet. So the provider's terms must allow us
  to **persist name, address and coordinates indefinitely** — not just display them.
- Personal scale: one user, maybe tens of searches per trip, a few hundred per month at most.
- Coverage: Turkey, Europe, Asia (Japan, SE Asia) — cities and tourist POIs, cafes, restaurants.
- No AI (AGENTS rule 1): plain text search only; no "recommended" or ranked-for-you endpoints.

Verification status is stated per provider. "Not verified" means the claim comes from memory or a
third-party page and must be rechecked by the backend engineer before signing up.

## Options

### Option A — Google Places API (New): Autocomplete (New) + Place Details / Text Search

- **Cost:** since 2025-03-01 a free monthly cap per SKU: Essentials 10,000, Pro 5,000, Enterprise
  1,000 requests; Autocomplete Requests is Essentials, then ~$2.83 / 1,000 (verified:
  [March 2025 changes](https://developers.google.com/maps/billing-and-pricing/march-2025)). Details
  SKUs with name/address/location are Pro-tier (exact tier per field **not verified**). Personal
  scale fits the free caps. Requires a billing account.
- **Storage terms (verified,
  [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies)):**
  place IDs may be stored indefinitely; lat/lng may be cached **max 30 consecutive days, then
  deleted**; copying and saving business names and addresses is prohibited. Attribution ("Google
  Maps" logo or text) required when shown on a non-Google map (iOS uses Apple Maps).
- **Coverage/quality:** best POI coverage in Turkey and Asia (not measured by us).
- **Cons:** the storage terms directly conflict with offline-first: a saved place's coordinates
  would have to expire after 30 days and be re-fetched online, and the name/address could not
  legitimately sit in our DB. Workarounds (treating the user-confirmed name as user content) are a
  legal grey area we should not build on.

### Option B — Mapbox Search Box API (suggest/retrieve) or Geocoding v6

- **Cost:** Geocoding temporary ~100k free/month; permanent storage endpoint from ~$5 / 1,000;
  Search Box free tier figures conflict between sources (500–25,000 sessions) — **not verified**.
- **Storage terms (verified,
  [temporary vs permanent](https://docs.mapbox.com/help/dive-deeper/understand-temporary-vs-permanent-geocoding/)):**
  temporary results must be shown in real time and discarded; storing requires **permanent**
  geocoding (paid). Whether Search Box POI results may be stored: **not verified**.
- **Coverage:** good addresses globally; POI depth in Turkey/Asia weaker than Google (not measured).
- **Cons:** the storable path is paid from request one; terms split across two products.

### Option C — Geoapify (Autocomplete + Places API, OpenStreetMap data) — recommended

- **Cost (verified, [pricing details](https://www.geoapify.com/pricing-details)):** free plan
  3,000 credits/day; 1 autocomplete request = 1 credit; Places request ≤ 20 results = 1 credit.
  No credit card. Personal use stays far below the cap.
- **Terms (verified, [terms](https://www.geoapify.com/term-and-conditions)):** OpenStreetMap
  attribution always required; Geoapify attribution mandatory on the free plan; free plan
  "commercial use … allowed in development and, with some limitations, in production" (limits not
  specified). The terms page is **silent on caching/storage**. The data is OSM (ODbL), which permits
  storing and reuse with attribution — our basis for persisting name/address/coords. **To confirm
  by email with Geoapify before Phase 10 release** (not blocking development).
- **Coverage:** OSM — strong in European and Turkish cities, uneven for small businesses in parts of
  Asia (not measured). Manual entry (ADR 0015) covers gaps.
- **Cons:** POI quality below Google; small vendor (business risk mitigated by the adapter).

### Option D — LocationIQ (OSM)

- 5,000 requests/day, 2 req/s on free (third-party sources, **not verified** on the official page);
  free plan caching limited to 48 h per its help centre, storage of output described as allowed
  ([help article](https://help.locationiq.com/support/solutions/articles/36000216111-can-i-save-addresses-from-api-output-)).
  Autocomplete availability on the free plan unclear. Viable fallback adapter; less clear than C.

### Rejected outright

- **Nominatim (public OSM):** usage policy forbids autocomplete and caps at 1 req/s (verified,
  [policy](https://operations.osmfoundation.org/policies/nominatim/)).
- **Photon (komoot public) / self-hosted Photon:** public instance is best-effort with no SLA;
  self-hosting a planet index is overengineering for one user.

## Recommendation

**Option C — Geoapify**, behind an adapter so B/D/Google can replace it. It is the only option
where persisting the selected place for offline use is clearly compatible with the data licence at
zero cost. Revisit if: (1) the Phase 6 query check (below) finds POI quality unusable for the
user's real destinations, or (2) Geoapify states storage is not allowed.

Why this matters: in an offline-first app "search results" are not ephemeral UI — they become
synced records. Provider terms about storage are therefore a data-model constraint, not a legal
footnote.

### Adapter (apps/api/src/modules/places/)

```ts
// packages/shared/src/contracts/places.ts — the only shape mobile sees
PlaceSearchQuery = { q: string (2..100, trimmed); lat?: number; lng?: number; lang?: 'tr' | 'en' }
PlaceSearchResult = { provider: 'geoapify' | 'fake'; providerPlaceId: string; name: string;
  address: string | null; lat: number; lng: number; category: PlaceCategory }
PlaceSearchResponse = { results: PlaceSearchResult[] (≤ 10); attribution: string }

// apps/api/src/modules/places/provider.ts
interface PlaceSearchProvider {
  readonly id: 'geoapify' | 'fake';
  readonly attribution: string;              // e.g. "© OpenStreetMap contributors · Geoapify"
  search(input: { q: string; near: { lat: number; lng: number } | null; lang: 'tr' | 'en';
    limit: number; signal: AbortSignal }): Promise<PlaceSearchResult[]>;
}
```

- `geoapify-provider.ts` maps provider categories to our `PlaceCategory` enum (unknown → `other`)
  and drops results without coordinates. `fake-provider.ts` returns fixtures and can be told to
  fail/time out; tests and `PLACES_PROVIDER=fake` dev mode use it.
- Config (`config.ts`, Zod): `PLACES_PROVIDER = geoapify | fake` (default `fake` outside
  production), `GEOAPIFY_API_KEY` required when provider is `geoapify`. Key never leaves the server
  and is never logged (add to pino redaction).
- Timeout 3 s via `AbortSignal.timeout`; provider error/timeout → `503 PLACES_UNAVAILABLE`.
- **Rate limit:** `@fastify/rate-limit` (already installed) on this route, keyed by `request.user.id`,
  30 requests/minute → `429 RATE_LIMITED`.
- **Cache:** in-process `Map` with 10-minute TTL and ~500-entry cap (evict oldest), key =
  `provider|lang|normalised q|lat,lng rounded to 2 decimals`. No Redis (overengineering for one
  API instance). Mobile debounces 300 ms, min 2 chars.
- No place-details endpoint: the search result already carries what we store.

## Decision

User choice (2026-11-20): **Geoapify.** Google is rejected because its terms forbid storing place
names/addresses and limit coordinates to 30 days, which conflicts with offline saved places. The
API key stays on the server only (never in the mobile bundle). Open item, to confirm with Geoapify
by email before release: caching/storage terms and the free plan's "production" limits were not
verifiable from their published terms. The provider sits behind the `PlaceSearchProvider` adapter,
so switching later is a small change. The user must create a free Geoapify account and supply
`GEOAPIFY_API_KEY` in `apps/api/.env` (git-ignored).

## Consequences

- New module `places` (routes/service/provider), new env vars in `.env.example`, new error codes.
- Mobile must show the attribution string in the search sheet (and in an "about data" line).
- A 20-query quality check with the real key (Istanbul, Ankara, Rome, Budapest, Tokyo, Bangkok POIs)
  is recorded in the Phase 6 report.
- Before release: written confirmation of storage rights and free-plan production limits.
