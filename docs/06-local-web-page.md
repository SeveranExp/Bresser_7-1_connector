# 06 — Bresser dashboard & local computing

## Current implementation: a self-contained ESPHome dashboard

The stock ESPHome frontend is replaced by the custom, responsive Bresser dashboard served directly
from the XIAO on **port 80**. It needs no CDN, cloud service, separate web server, or openHAB
connection to render.

- [`esphome/bresser-xiao-esp32s3.yaml`](../esphome/bresser-xiao-esp32s3.yaml) sets `web_server`
  version 2 with empty `css_url`/`js_url` values and embeds
  [`esphome/web/bresser-dashboard.css`](../esphome/web/bresser-dashboard.css) and
  [`esphome/web/bresser-dashboard.js`](../esphome/web/bresser-dashboard.js) using ESPHome's `css_include` and
  `js_include` options. The generated firmware HTML references only `/0.css` and `/0.js`.
- The JavaScript consumes ESPHome's **`/events` server-sent event stream** for initial states and
  live updates. If the stream is unavailable, it falls back to the documented REST entity endpoints.
- The interface includes live metric cards, Feels Like, a wind-direction compass and five-minute wind
  rose, UV and RSSI gauges, full-window rain totals, rolling wind statistics, absolute/relative pressure
  and offset control, timestamped records, RF-link health, plausibility flags, weather indicators,
  receiver uptime, transmitter/last-seen information, and raw frames.
- **No demo data is generated on the receiver.** Every live measurement comes from an ESPHome entity
  update or the device history API. Representative data exists only in the explicitly labeled mockup.

Copy the complete `esphome/` configuration directory, including **`includes/`, `web/`, and `vendor/`**, when
installing the firmware. The includes and local decoder path are relative to the YAML file; no
GitHub fetch is needed for the vendored decoder. The `bresser-dashboard.*` names identify this
node's assets; another node can use its own CSS/JS pair without overwriting these files. Each
device serves its includes at `/0.css` and `/0.js`, so the URLs do not need to change.

## Charts and history

Five dependency-free Canvas trend charts plus a wind rose show real samples:

1. Temperature, Feels Like, and dew point (°C), from browser history.
2. Wind average and gust (m/s), from browser history.
3. Relative humidity (%), from browser history.
4. Absolute and relative pressure (hPa), from the XIAO's five-minute aggregates.
5. Rain per five-minute bucket (mm), from the XIAO's aggregates.
6. A sixteen-sector direction distribution for the past five minutes, from the XIAO's raw history.

The range selector offers **15 minutes**, **1 hour**, and **all available samples**. Browser samples
are stored in `localStorage`, capped at **720 points**, and can be cleared from diagnostics. The XIAO
independently keeps **720 raw samples** and **288 five-minute aggregates** in RAM, exposed through
`/api/bresser/history`. Device history requires valid SNTP time for JSON timestamps and is cleared on
reboot. Neither buffer replaces openHAB persistence.

## Exact design mockup

[`docs/bresser-dashboard-mockup.html`](bresser-dashboard-mockup.html) renders this same CSS, JavaScript,
and DOM with representative data. It is explicitly labeled **Mockup**, makes zero network requests,
and never reads or writes browser history. Its controls demonstrate local behavior only. Keep the
repository directory layout so its relative links resolve to the firmware assets. See
[`13 — Manual features and mockup`](13-manual-features-and-mockup.md) for the complete specification.

**openHAB remains the long-term history and alerting system.** Its built-in persistence and Main UI
widgets are the right place for days/weeks of trends, rain totals, notifications, and cross-node
automation.

## Derived values and diagnostics

- **Dew point**, **Beaufort wind force**, **Wind Chill**, **Heat Index**, and **Feels Like** are native
  receiver entities, available to the dashboard, ESPHome, and openHAB alike.
- Cardinal direction, UV category, signal quality, recent frame rate, and browser-local rain delta are
  presentation-layer calculations in `bresser-dashboard.js`; they do not create new native API entities.
- `Frames Received` and `Last Raw Frame` remain native entities for RF bring-up and openHAB
  diagnostics. The dashboard also exposes them directly.
- The optional [`esphome/optional/oled-ssd1306.yaml`](../esphome/optional/oled-ssd1306.yaml) package
  remains disabled until the planned display is installed.

## Implemented analytics and remaining work

Rain rates/totals/events, circular wind statistics and direction history, gust factor/lull,
decoded-frame loss/jitter/offline timing, pressure offset/regression/tendency, timestamped records,
plausibility flags, Feels Like, storm watch, and bounded device history are implemented. See
[`12 — On-device analytics and pressure`](12-analytics-and-pressure.md) for MQTT source selection and
[`13 — Manual features and mockup`](13-manual-features-and-mockup.md) for the new formulas, ranges,
calendar rules, and dashboard specification.

Remaining work is physical validation: RF reception, MQTT/openHAB delivery, the history endpoint and
controls on the device, and browser rendering on the XIAO. Calendar reporting and notification delivery
stay in openHAB.

## Constraints

- The dashboard needs **Wi-Fi** and a JavaScript-capable browser; this fits the confirmed indoor,
  USB-powered receiver placement.
- Browser and XIAO RAM buffers are not backups or substitutes for openHAB persistence.
- The SX1262 packet engine cannot provide a spectrum/waterfall view; use an RTL-SDR with `rtl_433`
  for that separate diagnostic.
- LAN hardening (`web_server` authentication and OTA encryption) remains a separate hardening task.

## Verification performed

- `esphome config` on **ESPHome 2026.12.3**: valid for the base configuration and the configuration
  with the optional OLED package.
- Full `esphome compile` on **ESP-IDF 6.1.1**: successful; final analytics/dashboard build uses
  **56.6% flash** (1037947 / 1835008 bytes) and **49.9% RAM** (170407 / 341760 bytes), with 43% of
  the smallest app partition free. IRAM reports 100% but linking succeeds.
- Generated C++ contains the embedded index, CSS, and JavaScript resources and no `oi.esphome.io`
  asset reference. Decoding the generated arrays confirmed byte-for-byte equality with the repository
  CSS (16422 bytes) and JavaScript (61287 bytes); the index references only local `/0.css` and `/0.js`.
- `tests/run_dashboard_tests.sh` passes: JavaScript syntax, 54 entity mappings, 105 unique/referenced
  IDs, complete mockup coverage, local-only assets, and CSS balance. jsdom tests cover SSE, REST
  fallback, raw-only history suppression, analytics, new records/wind rose/controls, and zero-network
  mockup behavior. Host C++ tests and ASan/UBSan also pass.
- The locally vendored decoder passes **1556/1556** upstream golden vectors. Its GPL-3.0 and
  rtl_433 GPL-2.0-or-later notices are preserved; see [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).
- Hardware RF reception and browser testing on the physical XIAO remain pending.
