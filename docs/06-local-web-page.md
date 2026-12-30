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
- The interface includes live metric cards, a wind-direction compass, UV and RSSI gauges, rain
  counter/session delta, heat index in warm conditions, cardinal wind direction, weather indicators,
  frame-rate estimation, receiver uptime, transmitter/last-seen information, and the last raw frame.
- **No demo data is generated.** Every displayed measurement comes from an ESPHome entity update.

Copy the complete `esphome/` configuration directory, including **`web/` and `vendor/`**, when
installing the firmware. The includes and local decoder path are relative to the YAML file; no
GitHub fetch is needed for the vendored decoder. The `bresser-dashboard.*` names identify this
node's assets; another node can use its own CSS/JS pair without overwriting these files. Each
device serves its includes at `/0.css` and `/0.js`, so the URLs do not need to change.

## Charts and history

Three dependency-free Canvas charts show real samples:

1. Temperature and dew point (°C).
2. Wind average and gust (m/s).
3. Relative humidity (%).

The range selector offers **15 minutes**, **1 hour**, and **all available samples**. Samples are
stored in the browser's `localStorage`, capped at **720 points** (about 2.4 hours at one frame every
12 seconds), and can be cleared from the diagnostics panel. History is therefore **per browser and
per device**, not a multi-user or device-side time series. A reload in the same browser retains it;
another browser starts with its own history.

**openHAB remains the long-term history and alerting system.** Its built-in persistence and Main UI
widgets are still the right place for days/weeks of trends, rain totals, pressure tendency from the
existing BME680 nodes, and notifications.

## Derived values and diagnostics

- **Dew point** and **Beaufort wind force** are template sensors computed on the receiver, so they are
  available to the dashboard, ESPHome, and openHAB alike.
- Heat index, cardinal direction, UV category, signal quality, recent frame rate, and browser-local
  rain delta are presentation-layer calculations in `bresser-dashboard.js`; they do not create new native
  API entities.
- `Frames Received` and `Last Raw Frame` remain native entities for RF bring-up and openHAB
  diagnostics. The dashboard also exposes them directly.
- The optional [`esphome/optional/oled-ssd1306.yaml`](../esphome/optional/oled-ssd1306.yaml) package
  remains disabled until the planned display is installed.

## Backlog: additional computing

- **Pressure tendency → storm warning:** use the existing BME680 pressure entities in openHAB;
  the outdoor station has no barometer.
- Daily min/max, maximum gust today, and rain-event detection in openHAB using persisted history and
  `total_increasing` semantics.
- Missed-frame/stale-data alerts in openHAB using `online`, `last_seen`, and the frame-counter
  derivative. The dashboard's recent-rate estimate is a visual aid, not a persistent alarm.
- Device-side history only if a future requirement needs charts independent of a browser; it would
  require additional firmware storage and is intentionally not added now.

## Constraints

- The dashboard needs **Wi-Fi** and a JavaScript-capable browser; this fits the confirmed indoor,
  USB-powered receiver placement.
- Browser-local charts are not a backup or a substitute for openHAB persistence.
- The SX1262 packet engine cannot provide a spectrum/waterfall view; use an RTL-SDR with `rtl_433`
  for that separate diagnostic.
- LAN hardening (`web_server` authentication and OTA encryption) remains a separate hardening task.

## Verification performed

- `esphome config` on **ESPHome 2026.12.3**: valid for the base configuration and the configuration
  with the optional OLED package.
- Full `esphome compile` on **ESP-IDF 6.1.1**: successful; dashboard build uses **47.0% flash**
  (863007 / 1835008 bytes) and **31.4% RAM** (107303 / 341760 bytes).
- Generated C++ contains the embedded index, CSS, and JavaScript resources and no `oi.esphome.io`
  asset reference.
- `node --check` passes; jsdom smoke tests with simulated SSE and REST-fallback frames verified live
  cards, UV/rain panels, compass, online status, raw frame, uptime, and history sampling. A raw-only
  frame without decoded weather updates correctly adds no chart point.
- The locally vendored decoder passes **1556/1556** upstream golden vectors. Its GPL-3.0 and
  rtl_433 GPL-2.0-or-later notices are preserved; see [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).
- Hardware RF reception and browser testing on the physical XIAO remain pending.
