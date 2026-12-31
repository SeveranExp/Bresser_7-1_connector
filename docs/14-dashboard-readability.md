# 14 — Dashboard v3 readability redesign

Goal: make the port-80 dashboard useful and easy to read at a glance for the whole family,
not just a telemetry console for the operator.

## Data-point triage

| Tier | Content | Treatment |
|---|---|---|
| Hero (top, large numerals) | Temperature (+ feels-like, dew point, humidity), Wind (compass, avg, gust, direction, Beaufort), Rain (5-min rate, 1 h total, event), Pressure (relative, 3 h tendency, absolute, storm watch) | Always visible, largest type on the page |
| Status strip | Outdoor sensor online, battery, last seen, transmitter, pressure input, decoded link | Compact strip under the hero |
| Current conditions (grouped) | **Climate** (temp, feels like, humidity, dew point, absolute humidity, dew-point spread) · **Wind** (avg, gust, force) · **Rain & light** (rain counter, UV, illuminance) · **Signal** (RF RSSI, frames) · **Rates & pressure** (rain rate 5 m, wind mean 10 m, gust factor, frame loss, pressure) | 19 former flat numbered tiles wrapped into 5 labeled `.metric-group` rows |
| Trends | 7 charts (climate, wind, humidity, moisture dual-axis, pressure, rain history, RF) | Unchanged, cleaner grid |
| Details | Weather indicators stay visible; the 18 receiver-diagnostic rows, RSSI gauge, raw frame and clear-history button collapse behind `<details class="diagnostics-details">` | Collapsed by default |

Nothing was removed — every entity keeps its DOM id, so openHAB, the layout drag/reorder,
and `tests/check_dashboard.py` all keep working.

## Visual organization

Page flow: **hero → status → current conditions (grouped) → analytics → trends → alerts/details**.
Softer 1 px card borders with 6 px radius, accent kept as a top border on metric cards, larger
hero numerals (`clamp(48px, 6vw, 84px)`), wider shell padding, clearer section titles.

## Day/night theme

`html[data-theme]` switches between the dark `:root` palette and the `html[data-theme="light"]`
override palette. A ☀️/🌙 toggle in the topbar flips dark/light; Settings → Theme offers
dark / light / auto (auto follows `prefers-color-scheme`). Choice persists in `localStorage`
(`bresser-dashboard-prefs-v1`). Both palettes are contrast-checked to WCAG AA (≥ 4.5:1) for all
text/accent tokens on all four surface tokens in `tests/check_dashboard.py`.

## Version

`DASHBOARD_VERSION` bumped to `3.0.0`; the footer shows it so you can confirm which build a
receiver is serving.

## On-device settings (v3.1)

Dashboard settings (theme, chart range, density, hidden sections, active layout
order/collapsed) are stored **on the ESP32-S3 itself**, not only in the browser: a
flash-backed `dashboard_prefs` global (254-byte cap, so the JS persists a compact
document — prefs + active layout profile) served by the custom web handler at
`/api/bresser/prefs` (GET/POST). The browser keeps a localStorage copy as an offline
cache; the ESP is the source of truth, so settings survive browser wipes, other
devices and firmware updates. Writes are debounced 750 ms and batched to flash once a
minute (`preferences: flash_write_interval: 1min`).

## v3.2 defect fixes

- **Mobile**: viewport meta injected at bootstrap if the web_server shell lacks one;
  CSS v3 block moved above all `@media` blocks so media queries are no longer clobbered;
  layout toolbar unstuck; header connection + theme toggle grouped in one row;
  metric rows use `auto-fit minmax(175px, 1fr)` (2 columns ≤600px) with no dead voids.
- **Charts**: per-chart `minFloor/maxCeiling/minSpan` (+right-axis) scaling, tick decimals
  derived from tick step, left/right-aligned edge X labels, shared time window for
  15 min/1 h ranges, gap breaking via `gapMs`, rain history as bars, MAX·MIN band only
  for single-series charts, `--grid-minor` gridlines, `--violet` dashed secondary series.
- **Runtime**: gauge colors resolve from the live palette (theme-safe), settings panel
  closes on Escape/outside click and re-syncs from ESP-loaded state, profile save deep-clones,
  SSE errors no longer trigger a 57-request poll storm (fallback poll 60 s, early-exit when
  SSE is open), charts redraw only when dirty instead of on every SSE burst.
- **Copy/polish**: 24 h timestamps everywhere, last-seen shows HH:mm:ss with raw ISO in the
  tooltip, duplicate UV scale removed, pressure tendency bar is center-zero diverging,
  metric number badges removed, `current` section default-collapsed.

## v3.2 backend fixes (NVS prefs, analytics hardening, publish churn)

- **Prefs storage moved from a 254-byte flash global to NVS** (`bresser_ui/prefs`,
  2048-byte cap): the global truncated mid-JSON on reboot. The handler now guards
  `prefs_json_`/`body_` with a mutex, tracks the active POST request, rejects
  oversized payloads with 413, validates the JSON braces with 400, loads at boot
  (`load_prefs()` in `on_boot` with `priority: -100` so the web server exists),
  and flushes dirty prefs to NVS from a 60 s interval.
- **Analytics**: `process_pressure` pushes minute-spaced samples regardless of value
  jitter (tendency/storm-watch no longer starve at 10–15 s MQTT rates); small
  backward SNTP steps (<=1 h) reuse the latest aggregate bucket instead of wiping
  24 h of history; `rain_total_` freshness relaxed to the 45 s link-stale threshold;
  `rain_rate_10m` uses the shared rate path with 2 min minimum coverage; rain deltas
  below 0.05 mm are ignored; `reset_records` also clears the rain event state;
  `write_history_json` snapshots under the mutex and serializes after unlocking;
  record pressure min/max are serialized with the pressure offset applied;
  `RAW_CAPACITY` 720 -> 360 (frees ~16 KB SRAM, RAM 50.0% -> 45.2%).
- **Publish churn**: derived template sensors poll at 15 s with a
  `delta 0.001 / heartbeat 60s` filter; the two diagnostic text sensors dedupe via
  a static last-value; the eight derived binary sensors publish only on change.

## v4.1 design rewrite (accepted)

The dashboard UI was redesigned as a compact card grid (hero cards for
temperature/moisture, wind, barometer, precipitation, UV, records; trends and
health sections below). Kept from v3: ESP-side settings sync (/api/bresser/prefs),
day/night toggle, MOCKUP mode, all 57 entity bindings. Dropped: the drag-to-reorder
layout profiles (static section order now). Test suite updated to the v4 contracts;
both theme palettes re-checked to WCAG AA (faint/cyan/amber/orange tokens adjusted).

## v4.2 on-device forecasting (Sager + Zambretti fallback, nowcasts)

- Cloud cover arrives over MQTT (`openhab/bresser/cloud_cover`, 90 min staleness).
- Sager Weathercaster runs when pressure history >= 2.5 h and cloud cover is
  fresh; otherwise Zambretti (wind-corrected, season-aware, calm-vane gated,
  +/-1.5 hPa/3h deadband, 0.3 hPa / 10 min anti-chatter hysteresis) is the fallback.
- Nowcasts: fog risk (low dew spread + calm + flat/cooling) and radiation frost
  risk (<=5 degC, dp <=1, calm, cooling >=0.5 degC/h, clear/stale sky).
- Exposed to openHAB as Cloud Cover, Forecast Code, Weather Forecast, Forecast
  Source, Cloud Cover Stale, Fog Risk, Frost Risk; dashboard v4.2.0 shows the
  outlook in the Barometer card, fog/frost alerts, and diagnostics rows.
