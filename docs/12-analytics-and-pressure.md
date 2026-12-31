# 12 — On-device analytics and pressure input

## What is implemented

The XIAO now computes analytics from validated Bresser 7-in-1 readings while leaving the vendored
decoder unchanged. Results are ordinary ESPHome entities, so they are available to the Bresser
dashboard, the native openHAB ESPHome binding, logs, and automations. Manual-inspired records, full-window
rain totals, Feels Like, plausibility ranges, and the exact dashboard mockup are documented in
[`13 — Manual features and mockup`](13-manual-features-and-mockup.md).

| Area | Receiver calculation | Important boundary |
|---|---|---|
| Rain | Positive counter deltas over 5 minutes, 10 minutes and 1 hour; full-window 10 min rate and past-60-minute total; event and since-reset totals | Full-window values require complete coverage and a counter no older than 24 s; the existing 1 h average rate waits for 5 minutes; counter resets never become negative rain; an event clears after 10 dry minutes |
| Wind | 10 min mean speed, maximum gust, circular mean direction, gust factor, lull, and 5 min sixteen-sector direction histogram | Direction uses `atan2(mean(sin θ), mean(cos θ))`, not an arithmetic angle average; gust factor is maximum gust ÷ mean wind |
| RF health | Decoded-frame count, estimated loss, mean interval, interval jitter, rolling RSSI, stale state, and transmitter-change status | Uses decoded 7-in-1 frames and a nominal 12 s cadence over 15 minutes; it is not a raw RF packet-error measurement or a battery-life prediction. Transmitter status is since boot and retains only the latest previous ID |
| Moisture | Dew point, absolute humidity (g/m³), and dew-point spread (°C) | Uses the latest temperature/RH sample and Magnus-form saturation vapor pressure; invalid inputs or values outside the documented formula domain produce no derived value. Spread is temperature minus dew point, not a standalone fog forecast |
| Pressure | Latest absolute/relative hPa, restored configurable offset, least-squares hPa/h slope, estimated 3 h tendency, stale state | Rate needs 30 minutes and 3 samples; tendency needs 2 hours and 4 samples; stale input disables tendency and storm watch; offset never blends pressure sources |
| Records and derived air temperature | Timestamped extrema since boot/manual reset, wind chill, heat index, Feels Like, and configurable plausibility flags | Records and history are RAM-only; only the offset preference is saved when changed; formula domains and model-range caveats are in `13` |
| History | 720 raw weather samples and 288 five-minute aggregates in RAM, plus records and wind-direction metadata | About 2.4 hours raw at 12 s/frame and 24 hours of aggregates; reboot clears the buffers; no history flash writes |

The binary outputs are `Rain Active`, `Wind Lull`, `Decoded Link Stale`, `Decoded Link Offline`,
`Measurement Plausibility Warning`, `Pressure Input Stale`, `Pressure Falling Fast`, and `Storm Watch`.
They are published every five seconds rather than recomputed in ESPHome's every-loop
template-binary_sensor callback. See `13` for records, rain totals, formulas, and range configuration.

The dashboard labels estimated three-hour tendency as **Rising** at or above +1.5 hPa, **Falling** at
or below −1.5 hPa, and **Steady** between those values. These labels and their chart colors are
presentation only; they do not change the native tendency calculation or storm-watch thresholds.

### Alert thresholds

- **Wind lull:** two consecutive samples at or below 50% of the recent 5 min mean; recovery at 75%
  clears it. A mean below 1 m/s does not trigger the detector.
- **Decoded link stale:** no accepted 7-in-1 frame for more than 45 seconds; diagnostic only.
- **Decoded link offline:** no accepted frame for more than 15 minutes; used for openHAB notifications.
- **Measurement plausibility warning:** any latest field is outside its configurable range; values are flagged, not discarded.
- **Pressure input stale:** no valid pressure payload for more than 15 minutes.
- **Pressure falling fast:** estimated 3 h tendency at or below −3 hPa.
- **Storm watch:** falling-fast pressure plus a 10 min gust of at least 10.8 m/s or a 5 min rain
  rate of at least 2.5 mm/h. Hysteresis clears it at higher pressure/lower gust/rain thresholds.

**Storm watch is an experimental local indicator, not an official weather warning or a forecast.**
It needs real hardware validation before being used for safety-critical automation.

## Pressure sources: both work, but do not blend them

Bosch documents pressure measurement on all three sensor families you already have:

- [BME680](https://www.bosch-sensortec.com/en/products/environmental-sensors/gas-sensors/bme680)
- [BME688](https://www.bosch-sensortec.com/en/products/environmental-sensors/gas-sensors/bme688)
- [BME690](https://www.bosch-sensortec.com/en/products/environmental-sensors/gas-sensors/bme690)

Their documented pressure range is 300–1100 hPa. The receiver accepts values in that range.
An indoor BME68x is still an indoor measurement: its absolute pressure is affected by placement,
height, calibration, and enclosure, although its short-term tendency can be useful for weather
analysis.

The [openHAB OpenWeatherMap binding](https://www.openhab.org/addons/bindings/openweathermap/)
officially provides a `current` channel group with a `pressure` channel of type `Number:Pressure`.
OpenWeatherMap is remote model/observation data, not a second local barometer. It can be a fallback
or comparison source, but it should not be averaged with a BME68x sample. OpenWeatherMap may also
report sea-level pressure rather than station pressure; use one consistent source and reference for
the whole tendency window.

**Recommended default:** use one suitable local BME68x item. Switch to OpenWeatherMap only when the
local source is unavailable. Do not alternate sources during a tendency window.

`Pressure Offset` is a restored −100 to +100 hPa number entity for a manual absolute-to-relative
reference adjustment. It changes only `Pressure Relative` and newly stored relative samples; it does
not change the absolute input, regression, tendency, or source selection. Set it against a trusted
observatory/reference rather than alternating between references. The dashboard and openHAB can edit
the same native number entity.

## Transport architecture

```mermaid
flowchart LR
  B["BME680 / BME688 / BME690"] --> O["openHAB source selector"]
  W["OpenWeatherMap current pressure"] --> O
  O -->|"plain numeric hPa · retained MQTT · every 5 min and on change"| M["MQTT broker"]
  M -->|"openhab/bresser/pressure"| R["XIAO ESP32-S3 analytics"]
  S["Bresser 7-in-1"] -->|"868.3 MHz FSK"| R
  R -->|"native API :6053"| H["openHAB ESPHome binding"]
  R -->|"HTTP :80 + /api/bresser/history"| D["Bresser dashboard"]
```

The native API remains enabled for openHAB. MQTT is an additional input transport, not a replacement
for that binding. ESPHome MQTT discovery and discover-IP are disabled; ordinary ESPHome MQTT state
topics remain enabled, so do not also import those state topics into openHAB and create duplicate
items. ESPHome's official documentation currently labels MQTT on ESP-IDF as experimental; the config
and firmware compile here, but your broker and physical receiver still need an end-to-end test.

Official transport references:

- [ESPHome MQTT client](https://esphome.io/components/mqtt/), including `on_message` and coexistence
  with the native API.
- [openHAB MQTT rule actions](https://www.openhab.org/addons/bindings/mqtt/#rule-actions), including
  `getActions("mqtt", "mqtt:broker:myBroker")` and `publishMQTT(topic, value, retained)`.

## Install and select a pressure source

1. Copy the complete `esphome/` configuration directory, including **`includes/`**, **`web/`**, and
   **`vendor/`**. Fill in the `mqtt_broker`, `mqtt_username`, and `mqtt_password` substitutions at the top
   of `bresser-xiao-esp32s3.yaml` (or override them in your local package yaml).
2. Copy [`openhab/bresser-pressure.items`](../openhab/bresser-pressure.items) into your openHAB items
   configuration or recreate the items in Main UI.
3. Link `BresserPressureLocal` to your chosen BME68x pressure item/channel. Link
   `BresserPressureOpenWeatherMap` to the OpenWeatherMap `current#pressure` channel if you want the
   fallback. `BresserPressureInput` and `BresserPressureUseOpenWeatherMap` are selector/proxy items;
   they do not need binding channels.
4. Copy [`openhab/bresser-pressure.rules`](../openhab/bresser-pressure.rules) and replace
   `mqtt:broker:myBroker` with your actual MQTT broker Thing UID. The rules publish on selected-item
   changes and every five minutes, retaining the latest value for receiver reconnects.
5. Leave `BresserPressureUseOpenWeatherMap` **OFF** for the local BME68x source or turn it **ON** for
   OpenWeatherMap. Switching sources starts a new consistent input stream; for a clean tendency
   window, wait at least two hours after a source change.
6. Flash the receiver and confirm `Pressure` changes and `Pressure Input Stale` is OFF. Tendency is
   intentionally unavailable until enough fresh samples exist.

A manual broker test can use a placeholder like this, substituting your own credentials:

```bash
mosquitto_pub -h 192.168.1.10 -u YourMqttUsername -P YourMqttPassword \
  -t openhab/bresser/pressure -m '1001.25' -r
```

The payload must be one complete numeric hPa value, optionally surrounded by whitespace. The example
publisher uses `Locale.ROOT` so decimal commas cannot be produced by the server locale. JSON, `NULL`,
`NaN`, trailing text, and values outside 300–1100 hPa are rejected. A retained value can
survive a broker restart, but the receiver still marks it stale after 15 minutes without a fresh
publish.

## Transmitter filtering

Set `transmitter_id` in the YAML substitutions to your station's numeric ID to restrict analytics to
that transmitter. Also set `sensor_id:` on every Bresser entity block, as described in the bring-up
guide, so the underlying weather entities cannot mix neighboring stations. Leave `transmitter_id:
-1` only while deliberately accepting every 7-in-1 transmitter.

Frame-loss estimation compares the number of accepted frames with the count expected from the first
and last frame in the 15-minute window at 12-second spacing. Interval jitter is the population
standard deviation of accepted inter-frame intervals. Startup, changed transmit cadence, filtering,
and neighboring transmitters can affect the estimate.

## Device history API

`GET /api/bresser/history` returns up to 288 five-minute aggregates. Optional parameters:

- `?resolution=raw&limit=180` returns the latest raw samples; raw output is capped at 360 per request.
- `?limit=48` limits aggregate output to 48 buckets.

The endpoint is same-origin, registered through ESPHome's normal web-server authentication/origin
middleware, and sends `Cache-Control: no-store`. JSON timestamps are Unix epoch milliseconds, so
SNTP must be valid for history export. Monotonic `millis()` time still drives the rolling calculations
before SNTP synchronizes. Missing numeric values are JSON `null`, never invented zeroes.

Responses also carry `pressure_offset`, `rain_total_since_reset`, timestamped `records`, a sixteen-bin
`wind_direction_5m` histogram, and `pressure_relative` in raw/aggregate samples. Relative samples use
the offset in effect when stored; older samples are not rewritten. The dashboard's offset and record
reset controls use ESPHome's normal same-origin number/button POST routes.

The browser retains its existing independent 720-sample history for high-resolution temperature,
wind, and humidity charts. Pressure and rain charts use the XIAO aggregates. openHAB persistence
remains the long-term, multi-user history and alerting layer.

## openHAB widgets and alerts

[`openhab/mainui-bresser-widget.yaml`](../openhab/mainui-bresser-widget.yaml) includes example items
for the new analytics. Item names are generated by your ESPHome binding and may differ; adjust them
in the widget editor.

[`openhab/bresser-alerts.rules`](../openhab/bresser-alerts.rules) is an adaptable Rules DSL example
that maintains Main UI alert strings and log messages for storm watch, 15-minute decoded-link offline,
stale pressure, measurement plausibility, and heavy rain. It uses hysteresis for heavy rain: ON at
10 mm/h and clear below 5 mm/h. [`openhab/bresser-calendar.rules`](../openhab/bresser-calendar.rules)
adds calendar rain totals and daily extrema; its persistence requirements are in `13`.
Add your own email/push/notification action if wanted; no notification service is assumed or called
by the example. These rules have not been run against your openHAB instance.

## Verification and validation boundary

- Host C++ tests cover circular wind averaging and histogram expiry, gust factor and lull, full-window
  rain totals/rates and resets, 0.1 mm quantization/coverage/counter reconciliation, decoded-frame
  loss/interval jitter/RSSI/offline timing, transmitter changes, moisture reference values and invalid
  inputs, pressure offset/regression/staleness, NOAA formula values, records/timestamps, plausibility
  flags, storm watch, JSON output, and bounded buffers. Run `tests/run_analytics_tests.sh`.
- `tests/run_dashboard_tests.sh` covers JavaScript syntax, 57 entity mappings, 121 unique/referenced
  IDs, dynamic-layout invariants, mockup entity coverage, local-only assets, and CSS balance. Browser-domain
  checks cover SSE, REST fallback, raw-only history suppression, analytics, records/wind rose/controls,
  and zero-network mockup behavior; desktop and mobile-touch Chromium checks cover the dynamic layout,
  moisture values, RF charts, transmitter status and pressure labels.
- ESPHome **2026.12.3** base and OLED-inclusive configurations are valid. Final ESP-IDF **6.1.1**
  compilation succeeds with temporary random secrets outside the repository: **1045151 bytes flash
  (57.0%)**, **170727 bytes RAM (50.0%)**, and 43% of the smallest app partition free. IRAM reports
  100% but linking succeeds. Generated HTML uses only local assets, and decoded CSS/JS arrays match
  the repository byte-for-byte (19746 / 78371 source bytes). Host tests also pass under ASan/UBSan.
  The vendored decoder remains byte-for-byte unchanged and its 1556 golden vectors pass.
- **Still requires your hardware:** RF reception, GPIO38/RXEN behavior, MQTT broker authentication and
  retained delivery, openHAB Rules DSL/item generation/persistence, pressure-source behavior, history
  endpoint and offset/reset controls on the device, and dashboard rendering/dynamic layout controls on the
  physical XIAO.
