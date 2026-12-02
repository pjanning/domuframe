# ADR 0009 — Weather forecast via `weather.get_forecasts`
Status: Accepted
Date: 2026-12-02

## Context
Home Assistant no longer provides forecasts as weather entity attributes;
the supported mechanism is the service `weather.get_forecasts` with a
response (`POST /api/services/weather/get_forecasts?return_response`).
PRODUCT.md §5 allows only approved GET endpoints plus exactly validated
actions, and forbids generic proxies.

## Decision
- One additional, **read-only** call is allowed: `weather.get_forecasts`
  with the fixed body `{"entity_id": <configured weather entity>, "type":
  "daily"}`. The adapter exposes it only as `getDailyForecast(entity)`; no
  other service can be called, no client input reaches the request.
- The response is validated and reduced to at most 7 days of date,
  condition, high, low and precipitation probability.
- Polled with the weather job (default 300 s). A forecast failure does not
  invalidate the current weather; the last good forecast is kept and marked
  stale like other data.
- `weather.forecastDays` (0–5, default 3) controls the display; `0`
  disables the call entirely.

## Alternatives
- Template sensors exposing the forecast as attributes: works without a
  POST, but requires the user to write templates.
- Reading deprecated `forecast` attributes: not available in current HA.

## Consequences and risks
- The Supervisor token can call services in general; the restriction is
  enforced in DomuFrame's adapter (single function, fixed service, entity
  validated as `weather.*`) and covered by tests asserting the exact request.
- Requires a Home Assistant version supporting `return_response` on the
  REST service endpoint (verified on Core 2026.11 by the live installation
  once deployed; see docs/STATUS.md).

## Validation and rollback
Tests assert method, path, query and body of the request and the parsing of
valid/invalid responses. Rollback: `forecastDays: 0`.
