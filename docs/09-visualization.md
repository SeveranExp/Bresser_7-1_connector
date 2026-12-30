# 09 — Visualization: Bresser dashboard + openHAB Main UI (no Grafana)

Decision (session 5): **no Grafana, no InfluxDB**. openHAB's own dashboards and built-in
persistence (rrd4j by default) are mature enough. Session 8 added the Bresser dashboard;
the two views are complementary:

## 1. Bresser dashboard (live values, diagnostics, browser and XIAO trends)

- `web_server` on port 80 serves embedded local CSS/JS from `esphome/web/`; the hosted frontend is
  disabled, so the page works without internet or a second server.
- Live entity updates arrive through **`/events` SSE**, with REST polling as a fallback. The page
  shows temperature, humidity, dew point, absolute humidity, dew-point spread, Feels Like, wind
  speed/gust/direction, Beaufort, rain, UV, illuminance, RSSI, battery/online status, last seen,
  transmitter ID/change status, frame counter, raw-frame hex, rain rates/totals/events, rolling wind
  statistics, frame loss/jitter/offline timing, records, plausibility flags, and absolute/relative
  pressure/tendency.
- Weather-focused tools include a wind compass and five-minute/sixteen-sector wind rose, UV exposure
  scale, signal-quality meter, valid-domain wind chill/heat index, frost/gust/UV indicators, recent
  frame-rate estimate, rain-counter delta, timestamped records, pressure-offset/record controls,
  pressure-tendency labels, and dual-axis moisture/RF-history charts.
- Seven Canvas trend charts plot **real samples**: temperature/Feels Like/dew point, wind, relative
  humidity, absolute humidity/dew-point spread, absolute/relative pressure, rain, and RSSI/estimated
  frame loss. Moisture and RF charts use independent left/right axes; pressure and rain use the XIAO's
  bounded aggregates, while the other charts use browser history. A separate wind rose uses device
  history. Range buttons select 15 minutes, 1 hour, or all available samples.
- Browser history uses `localStorage`, capped at **720 samples**. The XIAO separately exposes 720 raw
  samples and 288 five-minute aggregates through `/api/bresser/history`; pressure/rain charts use those
  aggregates. Neither RAM/browser buffer is a long-term multi-user store.
- Five dashboard sections can be collapsed and reordered without reflashing. **Edit layout** enables
  mouse/touch dragging; focused handles also accept **Arrow Up**/**Arrow Down**. Order and collapsed state
  use the separate `bresser-weather-dashboard-layout-v1` browser key, survive OTA updates on the same
  origin, and never write ESP32 flash. Changed origins, browsers, private browsing, or cleared site data
  do not retain the layout.
- Best for bring-up, antenna placement, quick local viewing, and raw RF inspection. Physical
  browser/RF testing on the XIAO is still pending.

See [`06-local-web-page.md`](06-local-web-page.md),
[`12-analytics-and-pressure.md`](12-analytics-and-pressure.md), and the
[`exact HTML mockup`](bresser-dashboard-mockup.html) for implementation and setup details.

## 2. openHAB Main UI widgets (integrated with the rest of the home)

- Ready-to-import widget template: [`openhab/mainui-bresser-widget.yaml`](../openhab/mainui-bresser-widget.yaml)
  — read-only labels for measurements, including absolute humidity/dew-point spread and transmitter
  status, plus wind gauges, sniffing diagnostics, and optional history charts. It adds no rules.
- **History/charts use openHAB's built-in persistence** (rrd4j by default): label items with
  `action: analyze` open the analysis window, and `oh-chart` renders persisted history. No InfluxDB,
  no Grafana required. If you later want longer retention or different storage, openHAB persistence
  services can be swapped without touching the receiver.
- Import: Main UI → Developer Tools → Widgets → "+" → paste the YAML → add the widget to a page.
  **Replace the example item names with yours** (table below). The chart block is a starting point —
  the widget editor validates it; adjust `items`/`period`/`service` there.

## Item mapping (ESPHome entity → example openHAB item)

| ESPHome entity | Example item | Notes |
|---|---|---|
| Temperature | `bresser_temperature` | analyze/chart |
| Humidity | `bresser_humidity` | analyze/chart |
| Dew Point / Absolute Humidity / Dew-Point Spread | `bresser_dew_point` / `bresser_absolute_humidity` / `bresser_dew_point_spread` | computed on the XIAO from the latest temperature/RH sample; spread is °C and absolute humidity is g/m³ |
| Wind Chill / Heat Index / Feels Like | `bresser_wind_chill` / `bresser_heat_index` / `bresser_feels_like` | computed on the XIAO within documented formula domains |
| Wind Speed / Gust | `bresser_wind_speed` / `bresser_wind_gust` | gauges + chart |
| Wind Force (template) | `bresser_wind_bft` | Beaufort |
| Wind Direction | `bresser_wind_direction` | degrees; dashboard also shows cardinal direction |
| Rain | `bresser_rain` | `total_increasing` counter; resets on sensor battery change |
| Rain Rate 5m / 1h / 10m | `bresser_rain_rate_5m` / `bresser_rain_rate_1h` / `bresser_rain_rate_10m` | 10m requires a complete window |
| Rain Total 1h / Since Reset / Event Total | `bresser_rain_total_1h` / `bresser_rain_total_since_reset` / `bresser_rain_event_total` | full-window total, manual-reset total, and event total |
| Wind Average 10m / Gust Max / Direction Average / Gust Factor | `bresser_wind_speed_average_10m` / `bresser_wind_gust_max_10m` / `bresser_wind_direction_average_10m` / `bresser_wind_gust_factor` | rolling/circular calculations; dashboard also shows the 5 min direction histogram |
| Estimated Frame Loss / Interval / Jitter | `bresser_frame_loss_percent` / `bresser_frame_interval_average` / `bresser_frame_jitter` | decoded-frame diagnostics |
| Pressure / Relative / Offset / Rate / Tendency 3h | `bresser_pressure_input` / `bresser_pressure_relative` / `bresser_pressure_offset` / `bresser_pressure_rate` / `bresser_pressure_tendency_3h` | selected openHAB source via MQTT; restored configurable offset |
| Rain Active / Wind Lull / Link Stale / Link Offline / Pressure Stale / Storm Watch | `bresser_rain_active` / `bresser_wind_lull` / `bresser_decoded_link_stale` / `bresser_decoded_link_offline` / `bresser_pressure_input_stale` / `bresser_storm_watch` | binary analytics/alerts; openHAB link notifications use 15 min offline |
| Plausibility Warning / Issues | `bresser_measurement_plausibility_warning` / `bresser_plausibility_issues` | configurable flags; values are not discarded |
| Calendar rain and daily extrema | `BresserRainDaily` / `BresserRainWeekly` / `BresserRainMonthly` and `Bresser*Daily*` | openHAB rules/timezone/persistence; see `13` |
| UV Index / Illuminance | `bresser_uv_index` / `bresser_illuminance` | |
| Signal (RSSI) | `bresser_rssi` | sniffing diagnostic |
| Frames Received (template) | `bresser_frames_received` | counter since boot; ~5 frames/min per station |
| Last Raw Frame (template text) | `bresser_last_raw_frame` | raw hex, live only |
| Battery Low / Online / Startup | `bresser_battery_low` / `bresser_online` / `bresser_startup` | status |
| Last Seen / Transmitter ID / Transmitter Status | `bresser_last_seen` / `bresser_transmitter_id` / `bresser_transmitter_status` | current ID plus changes since boot and latest previous ID; inspection only, not automatic rebinding |
| Unknown devices | `bresser_unknown_devices` | other Bresser transmitters in range |
| Pressure source items | `BresserPressureLocal` or `BresserPressureOpenWeatherMap` | openHAB selector; see `12-analytics-and-pressure.md` |

## Query / data notes

- **Rain** remains a counter at source. The XIAO now computes rolling rates/event totals from positive
  deltas and excludes counter resets; openHAB remains responsible for long-term totals.
- **Frames Received** is a counter since boot: its derivative = frames/min (~5/min expected from one
  7-in-1). A dropping rate means reception problems or interference — useful alert.
- **Last Raw Frame** is a string: keep it live in Main UI / the Bresser dashboard.
- **Spectrum/waterfall views are not possible** with the SX1262 packet engine. For real spectrum
  analysis use an RTL-SDR with `rtl_433` side by side (`02-protocol-and-decoders.md`).
