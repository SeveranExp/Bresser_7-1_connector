# 06 — Local web page & own computing (ESPHome-native now)

## Current state: solved with standard ESPHome features

The "own local web page instead of a bland standard UI" idea needs **no custom development**:

- **`web_server:` (port 80)** in `esphome/bresser-xiao-esp32s3.yaml` serves a local web page with
  **all entities** — live temperature, humidity, wind, rain, UV, illuminance, RSSI, battery, online,
  last seen, plus the derived values below. It works stand-alone on the LAN, independently of openHAB.
- **Derived values as template sensors** (computed on the receiver, visible in the web page, the
  ESPHome dashboard and openHAB alike). Already included in the YAML:
  - **Dew point** — Magnus formula from temperature + humidity.
  - **Wind force (Beaufort)** — from average wind speed.
- **`bresser: on_reading:` automations** can trigger actions per frame (e.g. a storm log entry when
  gusts exceed a threshold) without any C++.
- **Optional hardware package** (prepared, disabled by default): `esphome/optional/oled-ssd1306.yaml`
  (display, planned purchase). Enable via the commented `packages:` block in the main YAML.
- **Sniffing diagnostics** (new): `Frames Received` counter and `Last Raw Frame` hex text sensor —
  raw 868 MHz traffic visible in openHAB and the web page.

openHAB remains the primary UI and automation engine; the local page is for stand-alone viewing,
bring-up diagnostics and quick glances. MQTT can be added in parallel if ever needed.

## Backlog: additional computing (prioritize during/after bring-up)

- **Pressure tendency → storm warning.** No new hardware needed: use the **existing BME680 nodes'**
  pressure entities in openHAB (persist history, compute 3 h tendency, alert on rapid drops).
  The outdoor station itself has no barometer.
- Daily min/max, maximum gust today, rain-event detection (template sensors + `total_increasing`).
- **Data-quality diagnostics:** packet rate, RSSI trend, missed-frame alert (the component already
  provides `online` with timeout, `rssi`, `last_seen`, `unknown_devices`).
- Local history/trend graphs (ESPHome has no long-term storage; keep history in openHAB or add an
  SD card via ESPHome's `sd_card` component).
- Frost/ice warning from temperature + humidity; heat index in summer (template sensors).

## Constraints

- The web page needs **Wi-Fi**, i.e. it only makes sense with the receiver **indoors** (another
  argument against a battery node at the mast).
- History and alerting logic belong in openHAB where possible; keep the receiver firmware simple.
