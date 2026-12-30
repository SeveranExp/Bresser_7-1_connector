# 09 — Visualization: custom ESPHome dashboard + openHAB Main UI (no Grafana)

Decision (session 5): **no Grafana, no InfluxDB**. openHAB's own dashboards and built-in
persistence (rrd4j by default) are mature enough. Session 8 added a custom local ESPHome dashboard;
the two views are complementary:

## 1. Custom ESPHome dashboard (live values, diagnostics, browser-local trends)

- `web_server` on port 80 serves embedded local CSS/JS from `esphome/web/`; the hosted frontend is
  disabled, so the page works without internet or a second server.
- Live entity updates arrive through **`/events` SSE**, with REST polling as a fallback. The page
  shows temperature, humidity, dew point, wind speed/gust/direction, Beaufort, rain, UV, illuminance,
  RSSI, battery/online status, last seen, transmitter ID, frame counter, and raw-frame hex.
- Weather-focused tools include a wind compass, UV exposure scale, signal-quality meter, heat index
  in warm conditions, frost/gust/UV indicators, recent frame-rate estimate, and rain-counter delta.
- Three Canvas charts plot **real received samples**: temperature/dew point, wind average/gust, and
  humidity. Range buttons select 15 minutes, 1 hour, or all available samples.
- History is stored in the current browser's `localStorage`, capped at **720 samples** (about 2.4
  hours at one frame per 12 seconds). It is not shared between browsers and is not long-term device
  storage. Use the diagnostics panel to clear it.
- Best for bring-up, antenna placement, quick local viewing, and raw RF inspection. Physical
  browser/RF testing on the XIAO is still pending.

See [`06-local-web-page.md`](06-local-web-page.md) for implementation and setup details.

## 2. openHAB Main UI widgets (integrated with the rest of the home)

- Ready-to-import widget template: [`openhab/mainui-bresser-widget.yaml`](../openhab/mainui-bresser-widget.yaml)
  — label items for all measurements, wind gauges, sniffing diagnostics, and an optional history chart.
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
| Dew Point (template) | `bresser_dew_point` | computed on the XIAO |
| Wind Speed / Gust | `bresser_wind_speed` / `bresser_wind_gust` | gauges + chart |
| Wind Force (template) | `bresser_wind_bft` | Beaufort |
| Wind Direction | `bresser_wind_direction` | degrees; dashboard also shows cardinal direction |
| Rain | `bresser_rain` | `total_increasing` counter; resets on sensor battery change |
| UV Index / Illuminance | `bresser_uv_index` / `bresser_illuminance` | |
| Signal (RSSI) | `bresser_rssi` | sniffing diagnostic |
| Frames Received (template) | `bresser_frames_received` | counter since boot; ~5 frames/min per station |
| Last Raw Frame (template text) | `bresser_last_raw_frame` | raw hex, live only |
| Battery Low / Online / Startup | `bresser_battery_low` / `bresser_online` / `bresser_startup` | status |
| Last Seen / Transmitter ID | `bresser_last_seen` / `bresser_transmitter_id` | ID changes on sensor battery change |
| Unknown devices | `bresser_unknown_devices` | other Bresser transmitters in range |
| Pressure (existing BME680 nodes) | e.g. `bme680_pressure` | for tendency/storm alerts, from your other ESPHome nodes |

## Query / data notes

- **Rain** is a counter: compute rain-per-period in openHAB (persistence + rules) rather than
  charting the raw total. The dashboard's delta is only a browser-local visual aid.
- **Frames Received** is a counter since boot: its derivative = frames/min (~5/min expected from one
  7-in-1). A dropping rate means reception problems or interference — useful alert.
- **Last Raw Frame** is a string: keep it live in Main UI / the custom ESPHome dashboard.
- **Spectrum/waterfall views are not possible** with the SX1262 packet engine. For real spectrum
  analysis use an RTL-SDR with `rtl_433` side by side (`02-protocol-and-decoders.md`).
