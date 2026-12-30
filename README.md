<p align="center">
  <img src="docs/images/bresser-7in1-station.jpg" alt="Bresser 7-in-1 weather station: outdoor sensor and base station" width="520"/>
</p>

<h1 align="center">🌦️ Bresser 7-in-1 → ESPHome → openHAB</h1>

<p align="center">
  <em>Receiving a Bresser 7-in-1 RF weather station (868.3 MHz) with a Seeed XIAO ESP32-S3 + Wio-SX1262,<br/>
  decoded by ESPHome and delivered to openHAB over the native API — no cloud, no sensor modification.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/ESPHome-2026.10%2B-1e88e5?style=for-the-badge" alt="ESPHome 2026.10+"/>
  <img src="https://img.shields.io/badge/Radio-SX1262%20%C2%B7%20868.3%20MHz%20FSK-0c5460?style=for-the-badge" alt="SX1262 868.3 MHz FSK"/>
  <img src="https://img.shields.io/badge/Decoder-esphome--bresser%20v1.0.0-6f42c1?style=for-the-badge" alt="Decoder component"/>
  <img src="https://img.shields.io/badge/openHAB%205.3-native%20API%20%3A6053-155724?style=for-the-badge" alt="openHAB 5.3 native API"/>
  <img src="https://img.shields.io/badge/Board-XIAO%20ESP32--S3%20%2B%20Wio--SX1262-e0a800?style=for-the-badge" alt="Board"/>
</p>

---

## 📡 Architecture

```mermaid
flowchart LR
  S["🌡️ Bresser 7-in-1 outdoor sensor<br/>3× AA + small solar panel"] -->|"868.3 MHz FSK · every ~12 s"| R["📡 XIAO ESP32-S3 + Wio-SX1262<br/>ESPHome receiver (indoors, below roof sensor)"]
  R -->|"native API :6053"| O["🏠 openHAB<br/>ESPHome binding"]
  R -->|"HTTP :80"| W["🌐 Local web page<br/>all entities + derived values"]
  R -->|"logs · OTA · config"| D["🛠️ ESPHome dashboard"]
  R -.->|"optional fallback"| M["📨 MQTT → openHAB"]

  classDef sensor fill:#fff3cd,stroke:#e0a800,stroke-width:2px,color:#333;
  classDef radio fill:#d1ecf1,stroke:#0c5460,stroke-width:2px,color:#333;
  classDef hub fill:#d4edda,stroke:#155724,stroke-width:2px,color:#333;
  classDef misc fill:#e2d9f3,stroke:#6f42c1,stroke-width:2px,color:#333;
  class S sensor;
  class R radio;
  class O,W hub;
  class D,M misc;
```

**How it works:** the outdoor sensor's 868.3 MHz FSK frames are captured by ESPHome's official
`sx126x` radio component, decoded by the external
[`esphome-bresser`](https://github.com/elemakil/esphome-bresser) component (digest-checked, validated
against rtl_433), and published as ordinary ESPHome entities — temperature, humidity, wind
speed/gust/direction, rain, UV, illuminance, RSSI, battery, online status — plus derived **dew point**
and **Beaufort** values computed on the device. Raw **sniffing diagnostics** — frame counter,
last raw frame as hex, RSSI — are exposed as entities for RF analysis, and history charts run on **openHAB's built-in persistence** with a ready-made **Main UI widget**
(`openhab/mainui-bresser-widget.yaml`) — no Grafana needed.

## ⚡ Quick start

1. **Hardware:** XIAO ESP32-S3 + Wio-SX1262 **868 MHz** kit, antenna attached, powered by USB
   **indoors, directly below the roof-mounted sensor** (fallback: next to the base station).
2. **Config:** copy [`esphome/bresser-xiao-esp32s3.yaml`](esphome/bresser-xiao-esp32s3.yaml) and
   [`esphome/secrets.yaml.example`](esphome/secrets.yaml.example) → `secrets.yaml` into your ESPHome
   config directory and fill in the secrets.
3. **Flash & integrate:** flash via the ESPHome dashboard/USB, then add the device in openHAB's
   **ESPHome binding** (openHAB ≥ 5.1, port `6053`, API key from `secrets.yaml`) or open the local
   web page on port `80`.

📖 Full walkthrough, pin tables and troubleshooting: **[docs/08-esphome-integration.md](docs/08-esphome-integration.md)**
· Bring-up checklist: **[docs/07-next-steps.md](docs/07-next-steps.md)**

## ✅ Status

- [x] Research: protocol, decoders, teardown information, upgrade options (PR #1, merged)
- [x] Hardware pin mapping verified (Meshtastic `seeed_xiao_s3` variant + Seeed docs)
- [x] ESPHome configuration written and **validated** (`esphome config`, ESPHome 2026.12.3)
- [x] Optional OLED package prepared and config-validated
- [x] 868 MHz sniffing diagnostics (raw frame hex + frame counter) added
- [x] Visualization guide (`09`) + Main UI widget template + feature catalog (`10`)
- [x] Sensor & solar upgrade evaluation (`11`)
- [x] Lightning detector (7009976) protocol + integration options evaluated (`11`) — user priority
- [x] openHAB **5.3** release notes reviewed; binding requirements documented
- [x] Full firmware **compile** (ESPHome 2026.12.3 / ESP-IDF 6.1.1 — factory + OTA images built)
- [ ] Flash on the real XIAO + RF reception test + openHAB binding setup
- [ ] Optional: OLED display, alert automations, Main UI dashboard pages

## 📚 Documentation

| File | Contents |
|---|---|
| [01-system-architecture.md](docs/01-system-architecture.md) | How the Bresser 7-in-1 radio link works; implications for upgrades |
| [02-protocol-and-decoders.md](docs/02-protocol-and-decoders.md) | 868.3 MHz FSK air interface, packet format, existing decoders |
| [03-hardware-teardown.md](docs/03-hardware-teardown.md) | Disassembly guides, internal photos, sensor interfaces documented by others |
| [04-options-analysis.md](docs/04-options-analysis.md) | Upgrade options compared, power budgets, platform decisions |
| [05-xiao-receiver-plan.md](docs/05-xiao-receiver-plan.md) | XIAO build plan: pins, firmware, power, antenna, screen, verification |
| [06-local-web-page.md](docs/06-local-web-page.md) | Local web UI and derived/computed values (current + backlog) |
| [07-next-steps.md](docs/07-next-steps.md) | Bring-up checklist, open questions, decision log |
| [08-esphome-integration.md](docs/08-esphome-integration.md) | **Current approach:** ESPHome component, radio settings, openHAB binding |
| [09-visualization.md](docs/09-visualization.md) | ESPHome web page + openHAB Main UI widgets (built-in persistence) |
| [10-feature-brainstorm.md](docs/10-feature-brainstorm.md) | Feature catalog: sniffing value, alerts, automations, voice/LLM |
| [11-sensor-and-solar-upgrades.md](docs/11-sensor-and-solar-upgrades.md) | Extra sensors (decoder support matrix), **lightning detector integration options**, bigger solar panel |
| [esphome/](esphome/) | Ready-to-flash YAML + secrets example + optional OLED package |
| [openhab/](openhab/) | Main UI widget template for the station |

## 🧭 Key recommendations

- **Indoor, USB-powered receiver** directly below the roof-mounted sensor (confirmed) — not a
  battery node soldered to the sensor's AA leads (voltage mismatch, shared solar power budget,
  warranty; see `05`).
- **ESPHome firmware** (session 2 decision) instead of a plain Arduino sketch: dashboard integration,
  native API for openHAB, local web page, YAML-only derived values.
- **Visualization** (session 5 decision): ESPHome web page for live/raw data + openHAB Main UI
  widgets with built-in persistence — no Grafana/InfluxDB.
- **Reuse the validated decoder component** rather than writing a new one; fork/vendor it later only
  if custom decoder behaviour is needed (GPL-3.0).

## 🙏 Credits

- Protocol reverse engineering: [rtl_433](https://github.com/merbanan/rtl_433) contributors.
- Radio settings & Arduino reference library: [matthias-bs/BresserWeatherSensorReceiver](https://github.com/matthias-bs/BresserWeatherSensorReceiver).
- ESPHome decoder component: [elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser) (GPL-3.0).
- ESPHome `sx126x` radio component and `seeed_xiao_esp32s3` board support: [ESPHome](https://esphome.io).
- Pin mapping cross-check: [Meshtastic firmware](https://github.com/meshtastic/firmware) `seeed_xiao_s3` variant, [Seeed Studio wiki](https://wiki.seeedstudio.com/xiao_esp32s3_&_wio_SX1262_kit_for_meshtastic/).
- openHAB ESPHome binding: [seime/openhab-esphome](https://github.com/seime/openhab-esphome).
- 📷 Hero image: © **Bresser GmbH** (product 7002582), used for documentation only — replace with your
  own station photo if you prefer.
