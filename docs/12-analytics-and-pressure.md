# 12 — On-device analytics and pressure input

## What is implemented

The XIAO now computes analytics from validated Bresser 7-in-1 readings while leaving the vendored
decoder unchanged. Results are ordinary ESPHome entities, so they are available to the Bresser
dashboard, the native openHAB ESPHome binding, logs, and automations.

| Area | Receiver calculation | Important boundary |
|---|---|---|
| Rain | Positive counter deltas over 5 minutes and 1 hour, current/last event total, active event | The 1 h rate waits for 5 minutes of coverage; counter resets never become negative rain; an event clears after 10 dry minutes |
| Wind | 10 min mean speed, maximum gust, circular mean direction, gust factor, lull | Direction uses `atan2(mean(sin θ), mean(cos θ))`, not an arithmetic angle average; gust factor is maximum gust ÷ mean wind |
| RF health | Decoded-frame count, estimated loss, mean interval, interval jitter, rolling RSSI, stale state | Uses decoded 7-in-1 frames and a nominal 12 s cadence over 15 minutes; it is not a raw RF packet-error measurement |
| Pressure | Latest hPa, least-squares hPa/h slope, estimated 3 h tendency, stale state | Rate needs 30 minutes and 3 samples; tendency needs 2 hours and 4 samples; stale input disables tendency and storm watch |
| History | 720 raw weather samples and 288 five-minute aggregates in RAM | About 2.4 hours raw at 12 s/frame and 24 hours of aggregates; reboot clears the buffers; no flash writes |

The binary outputs are `Rain Active`, `Wind Lull`, `Decoded Link Stale`, `Pressure Input Stale`,
`Pressure Falling Fast`, and `Storm Watch`. They are published every five seconds rather than
recomputed in ESPHome's every-loop template-binary_sensor callback.

### Alert thresholds

- **Wind lull:** two consecutive samples at or below 50% of the recent 5 min mean; recovery at 75%
  clears it. A mean below 1 m/s does not trigger the detector.
- **Decoded link stale:** no accepted 7-in-1 frame for more than 45 seconds.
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
   **`vendor/`**. Fill in `mqtt_broker`, `mqtt_username`, and `mqtt_password` in `secrets.yaml`.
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

The browser retains its existing independent 720-sample history for high-resolution temperature,
wind, and humidity charts. Pressure and rain charts use the XIAO aggregates. openHAB persistence
remains the long-term, multi-user history and alerting layer.

## openHAB widgets and alerts

[`openhab/mainui-bresser-widget.yaml`](../openhab/mainui-bresser-widget.yaml) includes example items
for the new analytics. Item names are generated by your ESPHome binding and may differ; adjust them
in the widget editor.

[`openhab/bresser-alerts.rules`](../openhab/bresser-alerts.rules) is an adaptable Rules DSL example
that maintains Main UI alert strings and log messages for storm watch, stale decoded link, stale
pressure, and heavy rain. It uses hysteresis for heavy rain: ON at 10 mm/h and clear below 5 mm/h.
Add your own email/push/notification action if wanted; no notification service is assumed or called
by the example. These rules have not been run against your openHAB instance.

## Verification and validation boundary

- Host C++ tests cover circular wind averaging, gust factor and lull, rain rate/event/reset handling,
  decoded-frame loss/interval jitter/RSSI, pressure regression and staleness, storm watch, JSON output,
  and bounded buffers. Run `tests/run_analytics_tests.sh`.
- Dashboard checks cover JavaScript syntax, local IDs/links, SSE, REST fallback, raw-only history
  suppression, new analytics entities, and simulated XIAO history responses.
- ESPHome **2026.12.3** base and OLED-inclusive configurations are valid. Final ESP-IDF **6.1.1**
  compilation succeeds with temporary random secrets outside the repository: **1018207 bytes flash
  (55.5%)**, **163879 bytes RAM (48.0%)**, and 45% of the smallest app partition free. Generated HTML
  uses only local assets. Host tests also pass under ASan/UBSan. The vendored decoder remains
  byte-for-byte unchanged and its 1556 golden vectors pass.
- **Still requires your hardware:** RF reception, GPIO38/RXEN behavior, MQTT broker authentication and
  retained delivery, openHAB Rules DSL/item generation, pressure-source behavior, history endpoint on
  the device, and dashboard rendering on the physical XIAO.
