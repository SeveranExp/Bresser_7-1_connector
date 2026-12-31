<p align="center">
  <img src="docs/images/bresser-7in1-station.jpg" alt="Bresser x-in-1 weather station: outdoor sensor and base station" width="720"/>
</p>

<h1 align="center">🌦️ Bresser x-in-1 → ESPHome → openHAB</h1>

<p align="center">
  <strong>Turn an RF-only weather station into a local analytics node and live dashboard.</strong><br/>
  A Seeed XIAO ESP32-S3 + Wio-SX1262 listens on <strong>868.3 MHz</strong>, ESPHome decodes the
  Bresser frames, and openHAB receives everything over the <strong>native API</strong>.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/ESPHome-2026.10%2B-1e88e5?style=for-the-badge" alt="ESPHome 2026.10+"/>
  <img src="https://img.shields.io/badge/Radio-SX1262%20%C2%B7%20868.3%20MHz%20FSK-0c5460?style=for-the-badge" alt="SX1262 868.3 MHz FSK"/>
  <img src="https://img.shields.io/badge/Decoder-esphome--bresser%20v1.0.0-6f42c1?style=for-the-badge" alt="Decoder component"/>
  <img src="https://img.shields.io/badge/openHAB%205.3-native%20API%20%3A6053-155724?style=for-the-badge" alt="openHAB 5.3 native API"/>
  <img src="https://img.shields.io/badge/Local--first-no%20cloud-2e7d32?style=for-the-badge" alt="Local-first, no cloud"/>
</p>

> **No cloud. No modification of the outdoor station. No Grafana or InfluxDB required.**
> The receiver sits indoors on USB; openHAB provides dashboards and built-in persistence.

---

## ⚡ Project at a glance

| 📡 Radio link | 🔁 Frame cadence | 📍 Receiver placement | 🔌 Receiver power | ☁️ Cloud dependency |
|---|---|---|---|---|
| **868.3 MHz FSK** | **~12 seconds** | **Indoors, below the roof sensor** | **USB** | **None by default** · optional OpenWeatherMap |

## 📡 Architecture

```mermaid
flowchart LR
  S["🌡️ Bresser 7-in-1 outdoor sensor<br/>3× AA + small solar panel"] -->|"868.3 MHz FSK · every ~12 s"| R["📡 XIAO ESP32-S3 + Wio-SX1262<br/>ESPHome receiver · indoors"]
  R -->|"native API :6053"| O["🏠 openHAB 5.3<br/>ESPHome binding"]
  O -->|"dashboards · alerts · history"| U["📊 Main UI widgets<br/>built-in persistence"]
  R -->|"HTTP :80"| W["🌐 Bresser dashboard<br/>live values · analytics · charts · raw frames"]
  R -->|"OTA · logs · config"| D["🛠️ ESPHome dashboard"]
  B["🌡️ Existing BME68x nodes"] --> O
  Q["🌐 OpenWeatherMap · optional"] --> O
  O -->|"selected pressure · MQTT"| R

  classDef sensor fill:#fff3cd,stroke:#e0a800,stroke-width:2px,color:#333;
  classDef radio fill:#d1ecf1,stroke:#0c5460,stroke-width:2px,color:#333;
  classDef hub fill:#d4edda,stroke:#155724,stroke-width:2px,color:#333;
  classDef misc fill:#e2d9f3,stroke:#6f42c1,stroke-width:2px,color:#333;
  class S sensor;
  class R radio;
  class O,U,W hub;
  class D misc;
```

The outdoor sensor's frames are captured by ESPHome's official `sx126x` radio component and decoded
by [`esphome-bresser`](https://github.com/elemakil/esphome-bresser), vendored in this repository and
fetched from it at build time via `external_components`. The result is ordinary
ESPHome entities in openHAB — plus derived values and RF diagnostics computed on the device.

## 🌡️ What you get

| 🌡️ Climate | 💨 Wind | 🌧️ Rain & light | 📶 Radio health |
|---|---|---|---|
| Temperature<br/>Humidity<br/>**Dew point · absolute humidity · dew-point spread**<br/>**Wind chill · heat index · Feels Like**<br/>**Absolute/relative pressure + offset + 3 h tendency** | Average speed + gust<br/>Direction<br/>**10 min mean + circular direction**<br/>**5 min wind rose · gust factor + lull** | **5/10 min rates · 60 min/event/since-reset totals**<br/>**openHAB daily/weekly/monthly totals**<br/>UV index · illuminance (lux) | RSSI + estimated-loss timeline<br/>**Transmitter-change status**<br/>**45 s stale / 15 min offline**<br/>Raw frames · plausibility flags |

**Sniffing is part of the feature set.** The raw-frame and frame-counter entities make it possible to
verify reception, inspect the actual Bresser payload, and diagnose RF problems before building
dashboards or automations.

The port-80 page is the **Bresser dashboard**, not the stock ESPHome list: live cards, Feels Like,
absolute humidity and dew-point spread, a wind compass and five-minute wind rose, UV/RSSI gauges,
full-window rain totals, absolute/relative pressure with an offset editor and tendency labels,
timestamped records and reset, plausibility/weather indicators, transmitter-change status, raw
diagnostics, and real-data Canvas charts—including dual-axis moisture and RF-history views.
Five sections can be collapsed and reordered with pointer/touch dragging or keyboard arrows;
**Edit layout** enables dragging, while **Expand all**, **Collapse all**, and
**Reset layout** provide bulk controls. Layout preferences save in browser `localStorage` under
`bresser-weather-dashboard-layout-v1`, so they survive OTA/firmware updates when the dashboard origin
(scheme/hostname/IP/port) stays unchanged; no ESP32 flash is written. The page uses embedded local CSS/JS
with SSE updates and REST fallback—no CDN or extra server. The XIAO computes rain, wind, RF-link, pressure,
and record analytics and keeps bounded raw/five-minute history. Browser charts retain 720 samples; openHAB
remains the long-term history and alerting layer.

**[Open the exact HTML dashboard mockup](docs/bresser-dashboard-mockup.html)** to review the complete
layout with representative data. It renders the same CSS/JS/DOM as the firmware page, is explicitly
labeled **Mockup**, makes zero network requests, and never changes device or browser weather-history data.
Layout preferences are saved separately in the same browser for design review.

| Rendered overview (night) | Rendered trends (night) | Rendered diagnostics (night) |
|---|---|---|
| [1440 × 2523](docs/images/bresser-dashboard-mockup-overview-dark.png) | [1440 × 1376](docs/images/bresser-dashboard-mockup-trends-dark.png) | [1440 × 205](docs/images/bresser-dashboard-mockup-diagnostics-dark.png) |

| Rendered overview (day) | Rendered trends (day) | Rendered diagnostics (day) |
|---|---|---|
| [1440 × 2523](docs/images/bresser-dashboard-mockup-overview-light.png) | [1440 × 1376](docs/images/bresser-dashboard-mockup-trends-light.png) | [1440 × 205](docs/images/bresser-dashboard-mockup-diagnostics-light.png) |

Day/night theme toggles from the ☀️ button in the topbar (also in Settings → Theme: dark / light / auto); both palettes pass WCAG AA contrast. Current conditions are grouped into labeled categories and receiver diagnostics collapse behind “Show all signal & decoder details”.

[Open the full-page rendered capture, night theme (1440 × 4267)](docs/images/bresser-dashboard-mockup-full-dark.png) or [day theme (1440 × 4267)](docs/images/bresser-dashboard-mockup-full-light.png):

<p align="center">
  <img src="docs/images/bresser-dashboard-mockup-full-dark.png" alt="Bresser dashboard — full-page capture of the live receiver UI, night theme" width="1000"/>
</p>

## 🚀 Quick start

### 1️⃣ Prepare the receiver
Use a **XIAO ESP32-S3 + Wio-SX1262 868 MHz** kit with the antenna attached. Place it **indoors,
directly below the roof-mounted sensor**, and power it over USB.

### 2️⃣ Add the ESPHome configuration
The repo is public, so you can reference it remotely or vendor everything locally.

**Option A — one-line remote config (recommended).** Create a single file `bresser-xiao.yaml` in your
ESPHome configuration directory:

```yaml
packages:
  bresser: github://SeveranExp/Bresser_7-1_connector/esphome/bresser-xiao-esp32s3.yaml@main

# No secrets.yaml needed: credentials are substitutions with placeholder defaults.
# Override them here — keep this file out of git if it holds real values.
substitutions:
  wifi_ssid: "YourWiFiSSID"
  wifi_password: "YourWiFiPassword"
  api_encryption_key: "PASTE_BASE64_32BYTE_KEY"   # openssl rand -base64 32
  ota_password: "YourOtaPassword"
  mqtt_broker: "192.168.1.10"
  mqtt_username: "YourMqttUser"
  mqtt_password: "YourMqttPassword"

esphome:
  name: bresser-receiver
```

That is all — ESPHome clones this repo into its package cache
and resolves the custom headers (`includes/`) and the dashboard
assets (`web/`) inside the clone; the decoder component is fetched from this same repository
(`esphome/vendor/esphome-bresser/components`) at build time. Pin a release tag or commit instead of `@main` for reproducible
builds.

**Option B — full local copy (offline-friendly).** Copy the complete [`esphome/`](esphome/) folder —
[`bresser-xiao-esp32s3.yaml`](esphome/bresser-xiao-esp32s3.yaml), [`includes/`](esphome/includes/),
[`web/`](esphome/web/) — into your ESPHome configuration directory,
preserving the relative paths, and edit the `substitutions:` block at the top of the yaml with your
Wi-Fi/API/OTA/MQTT values. The
decoder component is fetched automatically from this repository's `esphome/vendor/` at build time. The dashboard
assets are named `bresser-dashboard.css` and `bresser-dashboard.js` so other ESPHome nodes can use
different names.

If you keep your own local yaml and point `external_components` at this repository instead:

```yaml
external_components:
  - source:
      type: git
      url: https://github.com/SeveranExp/Bresser_7-1_connector
      ref: main
      path: esphome/vendor/esphome-bresser/components
    components: [bresser]
```

then only `vendor/` can be dropped — `includes/` and `web/` must stay next to your yaml, because
`esphome: includes:` and the `web_server` `css_include`/`js_include` resolve against the local config
directory, not the git clone.

### 3️⃣ Flash and explore
Flash through the ESPHome dashboard or USB. Open the Bresser dashboard on **port 80** and watch
**Frames Received** and **Last Raw Frame** — a frame should arrive roughly every 12 seconds. The
charts start recording real samples in that browser; use openHAB for long-term history. The page footer
shows the **dashboard version** (e.g. `dashboard v2.0.0`) — compare it with `DASHBOARD_VERSION` in
[`esphome/web/bresser-dashboard.js`](esphome/web/bresser-dashboard.js) to confirm which build your
receiver is serving. Review the layout first with the [exact HTML mockup](docs/bresser-dashboard-mockup.html),
then verify the live pressure-offset and record-reset controls on your LAN.

### 4️⃣ Connect openHAB
Add the device through openHAB's **ESPHome binding** using the native API on **port 6053**. Import
[`openhab/mainui-bresser-widget.yaml`](openhab/mainui-bresser-widget.yaml) as a starting point for
Main UI widgets, then adjust the item names in the widget editor. To feed pressure back to the XIAO,
follow [analytics and pressure setup](docs/12-analytics-and-pressure.md) and select one BME68x or
OpenWeatherMap source in openHAB. For calendar rain totals and daily extrema, install the templates
and persistence settings in [manual features and mockup](docs/13-manual-features-and-mockup.md).

📖 **Next:** [full ESPHome walkthrough](docs/08-esphome-integration.md) ·
[bring-up checklist](docs/07-next-steps.md) · [visualization guide](docs/09-visualization.md)

## ✅ Build status

| Area | State | Evidence / next action |
|---|---|---|
| ESPHome configuration | ✅ **Valid** | `esphome config` passed on **ESPHome 2026.12.3**, including the optional OLED package |
| Decoder supply | ✅ **Self-contained** | `esphome-bresser` v1.0.0 vendored under `esphome/vendor/`, fetched from this repo at build time via `external_components`; **1556/1556** golden vectors pass upstream |
| Firmware build | ✅ **Compiled** | ESP-IDF **6.1.1**; final build: **58.5% flash**, **49.5% RAM**; dashboard assets carry a version (`DASHBOARD_VERSION`, shown in the page footer) so you can confirm which build a receiver is serving |
| On-device analytics | ✅ **Tested** | Host C++ tests, ESPHome validation, embedded-asset comparisons, and simulated dashboard analytics/history/layout/control checks pass |
| RF hardware bring-up | ✅ **Receiving** | XIAO ESP32-S3 + SX1262 flashed and live: Bresser 7-in-1 `id=43746` frames decode every ~12 s at ≈ −76 dBm through the roof-mounted station |
| openHAB integration | ✅ **Connected** | Device added via the native **ESPHome binding on port `6053`** — all sensors/binary sensors/number/button entities appear as items; MQTT discovery topics also publish for other consumers |
| OLED display | ⚪ **Optional** | SSD1306 package is ready but disabled by default |

> **Validation boundary:** configuration, compilation, host analytics, simulated dashboard/layout/control
> checks, RF reception, and the openHAB native-API integration are verified on hardware. Remaining:
> openHAB Rules DSL, calendar persistence and alert behavior on the openHAB side.

## 🗺️ Documentation

| 🛠️ Build & operate | 📡 Understand the radio link | 📈 Visualize & expand |
|---|---|---|
| [08 — ESPHome integration](docs/08-esphome-integration.md)<br/>[07 — Next steps & decisions](docs/07-next-steps.md)<br/>[`esphome/` — firmware and dashboard assets](esphome/)<br/>[`openhab/` — Main UI widget](openhab/) | [01 — System architecture](docs/01-system-architecture.md)<br/>[02 — Protocol & decoders](docs/02-protocol-and-decoders.md)<br/>[03 — Hardware teardown](docs/03-hardware-teardown.md)<br/>[04 — Options analysis](docs/04-options-analysis.md)<br/>[05 — XIAO receiver plan](docs/05-xiao-receiver-plan.md) | [06 — Local dashboard](docs/06-local-web-page.md)<br/>[09 — Visualization](docs/09-visualization.md)<br/>[10 — Feature brainstorm](docs/10-feature-brainstorm.md)<br/>[11 — Sensors & solar upgrades](docs/11-sensor-and-solar-upgrades.md)<br/>[12 — Analytics & pressure](docs/12-analytics-and-pressure.md)<br/>[13 — Manual features & exact mockup](docs/13-manual-features-and-mockup.md) |

## 🧭 Design decisions

| Decision | Why |
|---|---|
| **Indoor, USB-powered receiver** | Avoids battery/voltage changes to the outdoor station and keeps the receiver easy to flash and debug |
| **ESPHome firmware** | Dashboard management, OTA, local web entities, and a native API that fits the openHAB binding |
| **Validated decoder reuse** | Uses the unchanged, vendored `elemakil/esphome-bresser` snapshot in this repo instead of maintaining a new decoder; upstream licenses and attribution are preserved |
| **Bresser dashboard + Main UI widgets** | Live/raw data and browser-local charts locally, with openHAB dashboards and built-in persistence for long-term history — no separate metrics stack |
| **On-device analytics + openHAB pressure selector** | Rolling weather/RF calculations, records and bounded history run on the S3; one consistent BME68x or OpenWeatherMap pressure source arrives over MQTT, with a separate relative-pressure offset |
| **Exact shared-asset mockup** | The HTML specimen renders the firmware's real CSS/JS/DOM with isolated representative data, so design review does not require flashing or a web server |
| **Dedicated DIY nodes for expansion** | Additional measurements stay independent of the sealed outdoor station and its power budget |

## 🙏 Credits

- Original Bresser protocol decoder: **Christian W. Zuckschwerdt (2019)** and the
  [rtl_433](https://github.com/merbanan/rtl_433) contributors (GPL-2.0-or-later), as preserved in the
  vendored decoder header.
- Radio settings and Arduino reference library: [matthias-bs/BresserWeatherSensorReceiver](https://github.com/matthias-bs/BresserWeatherSensorReceiver).
- ESPHome decoder component: [elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser)
  (upstream maintainer `elemakil`; initial commit author Fabian Wilk), vendored unchanged at v1.0.0,
  commit `a415909a4973306ce429d46db9863c211161a778` (GPL-3.0).
- **Licenses and full attribution:** [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), including
  the upstream GPL-3.0 text and the separate rtl_433 GPL-2.0 text.
- ESPHome `sx126x` radio component and `seeed_xiao_esp32s3` board support: [ESPHome](https://esphome.io).
- Formula references: [NWS wind chill](https://www.weather.gov/safety/cold-wind-chill-chart) and
  [NOAA/NWS heat-index equation](https://www.wpc.ncep.noaa.gov/html/heatindex_equation.shtml), used
  only within the documented domains. Manual feature concepts: user-supplied Bresser documentation;
  no manual artwork is redistributed.
- Pin mapping cross-check: [Meshtastic firmware](https://github.com/meshtastic/firmware) `seeed_xiao_s3` variant and the [Seeed Studio wiki](https://wiki.seeedstudio.com/xiao_esp32s3_&_wio_SX1262_kit_for_meshtastic/).
- openHAB ESPHome binding: [seime/openhab-esphome](https://github.com/seime/openhab-esphome).
- 📷 Hero image: © **Bresser GmbH** (product 7002582), used for documentation only — replace it with
  your own station photo if you prefer.
