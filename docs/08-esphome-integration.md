# 08 — ESPHome integration (current approach, session 2)

## Decision: reuse a mature component instead of writing a new decoder

Rather than developing our own ESPHome component from scratch, the integration uses the upstream
**[elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser)** component
(tag **`v1.0.0`**, commit `a415909a4973306ce429d46db9863c211161a778`, GPL-3.0), fetched from GitHub
at build time via `external_components` (pinned to the `v1.0.0` tag). Reasons:

- It is built on **ESPHome's official [`sx126x` component](https://esphome.io/components/sx126x/)**
  (FSK capable), so it works with the default ESP-IDF framework — no Arduino framework, no RadioLib.
- Its decoder is a C++ port of rtl_433's `bresser_7in1.c`, **validated by its author against rtl_433
  on 1556 payloads and tested on a real 7-in-1 station** — re-implementing this ourselves would
  duplicate that work with strictly higher risk.
- It exposes exactly the entities we want (all 7-in-1 fields plus RSSI, battery, online, last_seen,
  transmitter_id and an `unknown_devices` helper) and requires **ESPHome 2026.10+**.

The component is fetched unchanged from upstream at build time. A read-only snapshot is kept under
`esphome/vendor/esphome-bresser/` for attribution and reference. If custom decoder behaviour is
ever needed, make that a separately marked modification while retaining the upstream licenses and
attribution. Derived values and automations remain YAML; the Bresser dashboard uses embedded CSS/JS
assets and needs no decoder fork (see `06-local-web-page.md`).

## Architecture

```
Bresser 7-in-1 sensor ──868.3 MHz FSK (~12 s)──> XIAO ESP32-S3 + Wio-SX1262
                                                    │  ESPHome firmware
                                                    ├─ sx126x (official) : radio packet engine
                                                    ├─ bresser (GitHub v1.0.0) : digest check + decode
                                                    ├─ analytics (local C++) : rain/wind/RF/pressure + history
                                                    ├─ native API :6053 ──> openHAB ESPHome binding
                                                    ├─ MQTT subscription <── selected pressure from openHAB
                                                    ├─ web_server :80 ────> Bresser dashboard
                                                    └─ dashboard ────────> logs, OTA, config
```

## Pin mapping — XIAO ESP32-S3 + Wio-SX1262 kit (868 MHz)

| Signal | GPIO | Source |
|---|---|---|
| SPI SCK | 7 | Meshtastic `seeed_xiao_s3` variant (`LORA_SCK`) |
| SPI MISO | 8 | same (`LORA_MISO`) |
| SPI MOSI | 9 | same (`LORA_MOSI`) |
| CS (NSS) | 41 | same (`LORA_CS`), matches `WeatherSensorCfg.h` |
| Reset | 42 | same (`LORA_RESET`) |
| BUSY | 40 | same (`SX126X_BUSY`) |
| DIO1 (IRQ) | 39 | same (`LORA_DIO1`) |
| DIO2 → antenna switch | 38 net | `SX126X_DIO2_AS_RF_SWITCH` → `rf_switch: true` |
| TCXO supply | DIO3, 1.8 V | `SX126X_DIO3_TCXO_VOLTAGE 1.8` → `tcxo_voltage: 1_8V` |
| RX enable | GPIO38 | `SX126X_RXEN 38` — see caveat below |

Sources: [Meshtastic `variants/esp32s3/seeed_xiao_s3/variant.h`](https://github.com/meshtastic/firmware/blob/master/variants/esp32s3/seeed_xiao_s3/variant.h),
[Seeed kit wiki (B2B mapping)](https://wiki.seeedstudio.com/xiao_esp32s3_&_wio_SX1262_kit_for_meshtastic/),
`matthias-bs/BresserWeatherSensorReceiver/src/WeatherSensorCfg.h`.

**Bring-up caveat:** Meshtastic's variant also defines `SX126X_RXEN = GPIO38` (shared net with
`LORA_DIO2`). ESPHome's `sx126x` component has **no RXEN option**. The YAML therefore starts with
`rf_switch: true` only; if the radio hears nothing at all, uncomment the included always-on GPIO38
switch block in `esphome/bresser-xiao-esp32s3.yaml` and reflash. This is the first thing to check,
together with `tcxo_voltage` and the antenna.

## Radio settings (Bresser FSK profile)

From the upstream component's [radio-settings.md](https://github.com/elemakil/esphome-bresser/blob/v1.0.0/docs/radio-settings.md),
validated on SX1262 hardware with a real station:

| Setting | Value |
|---|---|
| `modulation` / `frequency` | `FSK` / `868.3MHz` |
| `bitrate` / `deviation` / `bandwidth` | `8210` / `57.1kHz` / `234_3kHz` |
| `shaping` | `NONE` |
| `sync_value` | `[0xAA, 0xAA, 0x2D, 0xD4]` (2 preamble bytes + sync word) |
| `preamble_size` / `preamble_detect` | `2` / `1` |
| `payload_length` | `32` (decoder needs ≥ 25) |
| `crc_enable` / `whitening_enable` | `false` / `false` (decoder does its own XOR-0xAA + LFSR-16 digest) |
| `rx_start` | `true` |

## Files

- [`esphome/bresser-xiao-esp32s3.yaml`](../esphome/bresser-xiao-esp32s3.yaml) — complete device config
- [`esphome/includes/](../esphome/includes/) — project-original analytics engine and history handler
- [`esphome/secrets.yaml.example`](../esphome/secrets.yaml.example) — copy to `secrets.yaml`, fill in
  Wi-Fi, API, OTA, and MQTT values (git-ignored). Generate the API key with
  `python3 -c "import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())"`.

## openHAB integration (openHAB 5.3, released 22 Dec 2026)

- **Binding:** the **ESPHome binding from the Community Marketplace**
  ([seime/openhab-esphome](https://github.com/seime/openhab-esphome)) speaks ESPHome's native API.
  The [openHAB 5.3 release blog](https://www.openhab.org/blog/2026-12-22-openhab-5-3-release.html)
  explicitly states this binding is **"ready for openHAB 5.3"**. Add the device with its hostname/IP,
  port **6053** (default) and the API encryption key from `secrets.yaml`; channels are generated
  automatically from the device configuration. The same `api:` block serves the ESPHome dashboard.
- **5.3 upgrade notes that matter here** (from the [official 5.3.0 release notes](https://github.com/openhab/openhab-distro/releases/tag/5.3.0)):
  the runtime moved to **Apache Karaf 4.5, Jetty 12 and Jakarta EE 10**, and **Java 21** is required.
  **Marketplace add-ons need a build compiled for 5.3** — so install/update the ESPHome binding from
  the Marketplace *after* upgrading openHAB, and don't reuse an older manually installed .jar.
- **MQTT pressure input:** already enabled alongside the native API for the selected openHAB pressure
  source. Discovery is disabled; Zigbee2MQTT is not involved. See `12-analytics-and-pressure.md`.
- **Nice 5.3 extras for later:** voice satellites with ESPHome hardware, follow-up listening, and
  bring-your-own-LLM (ChatGPT binding/Ollama, MCP add-on) — e.g. a spoken morning weather briefing
  from our own sensor data.

## Optional add-ons (prepared, not enabled by default)

Shared I²C bus `bus_a` (GPIO5/GPIO6) is already defined in the main YAML. Enable add-ons by
uncommenting the `packages:` block at the bottom of `esphome/bresser-xiao-esp32s3.yaml`:

- [`esphome/optional/oled-ssd1306.yaml`](../esphome/optional/oled-ssd1306.yaml) — SSD1306 128x64
  display (address 0x3C) showing temp/RH, dew point + Beaufort, wind/gust, rain/UV.
  **Planned purchase, not needed now.**
- Pressure is **not** measured by a new sensor on the XIAO: openHAB publishes one selected
  **BME680/BME688/BME690** or **OpenWeatherMap** value over MQTT. The receiver computes rate,
  tendency, staleness, and experimental storm watch — see `12-analytics-and-pressure.md`.

The OLED package was validated together with the base config (`esphome config` on the merged
configuration).

## Local dashboard & derived values

- `web_server` on port 80 uses **local embedded assets** (`esphome/web/bresser-dashboard.css` and
  `esphome/web/bresser-dashboard.js`) with the hosted frontend URLs disabled. There is no CDN or separate
  web server; copy the whole `esphome/` directory so the relative includes resolve.
- The dashboard consumes **`/events` SSE** for live entity states and falls back to the REST API.
  It provides responsive metric cards, absolute humidity and dew-point spread, a wind compass and wind
  rose, UV/RSSI gauges, rain totals, absolute/relative pressure with tendency labels, timestamped
  records, weather indicators, transmitter-change status, raw-frame diagnostics, and Canvas trend
  charts—including dual-axis moisture and RF-history views. Five sections support collapse/expand,
  pointer/touch drag reordering, and keyboard arrow reordering; layout state persists in browser
  `localStorage` across firmware updates on the same origin.
  [`docs/bresser-dashboard-mockup.html`](bresser-dashboard-mockup.html) renders the same assets
  with explicitly labeled representative data.
- Browser charts use up to 720 real samples, including the new moisture and RF series. Pressure/rain
  charts also use the XIAO's bounded five-minute aggregates from `/api/bresser/history`; **openHAB
  persistence** remains the long-term store. No new device-history buffers were added.
- The YAML computes **dew point**, **absolute humidity**, **dew-point spread**, **Beaufort**, **Wind Chill**,
  **Heat Index**, and **Feels Like** and exposes the local C++ analytics as native entities: rain
  rates/totals/events, rolling wind statistics and direction history, RF health/offline timing,
  transmitter-change status, pressure offset/tendency, records, plausibility, and alerts. Cardinal
  direction, UV category, signal quality, pressure-tendency labels, and the dual-axis charts remain
  dashboard calculations.
  Details: `06-local-web-page.md`, `09-visualization.md`, `12-analytics-and-pressure.md`, and `13`.

## Verification performed (research sandbox)

- `esphome config` on **ESPHome 2026.12.3**: **valid** for the base config (including the sniffing
  diagnostics) and for the merged config with the optional OLED package enabled. The active config
  resolves `bresser` from this repository's `esphome/vendor/esphome-bresser/components` via `external_components` (git source = this repo).
- **Upstream decoder tests:** `python3 tests/run_golden.py` in the reference snapshot passes **1556/1556**
  vectors against the recorded rtl_433 outputs.
- **Sniffing entities:** `Frames Received` (template sensor + global counter) and `Last Raw Frame`
  (template text sensor) are published from the radio's `on_packet` trigger — raw 868 MHz traffic
  visible in openHAB and the Bresser dashboard.
- One schema issue found and fixed during validation: `esphome: devices:` sub-devices now require a
  `relation` option in current ESPHome; they were removed (Home Assistant cosmetic, unused by openHAB).
- Full `esphome compile` on ESPHome 2026.12.3 / ESP-IDF 6.1.1: **SUCCESS** — latest build includes
  the shared I²C bus, sniffing diagnostics, the GitHub-fetched decoder, MQTT pressure input, analytics,
  history handler, manual-inspired records/controls, dynamic dashboard layout, moisture/RF insights,
  and embedded dashboard assets (flash **57.0 %**, RAM **50.0 %**, 43% of the smallest app partition
  free). Details in `05`
  (§ Verification). Visualization: Bresser dashboard + openHAB Main UI widget template
  (`openhab/mainui-bresser-widget.yaml`) with built-in persistence for long-term charts — see `09`.
- Dashboard checks: `tests/run_dashboard_tests.sh` passes with 57 entity mappings and 121 unique/
  referenced IDs plus dynamic-layout invariants; generated HTML contains only local `/0.css` and `/0.js`
  assets, and decoded embedded CSS/JS matches the repository. jsdom tests cover SSE, REST fallback,
  raw-only history suppression, analytics, records/wind rose/controls, and zero-network mockup behavior.
  Headless Chromium desktop/mobile-touch checks cover layout collapse, drag/keyboard reordering, reset,
  and persistence. Focused browser checks cover moisture values, dual-axis charts, transmitter status
  and pressure labels. Host analytics tests and ASan/UBSan pass. Physical RF/broker/browser/control
  testing remains pending.
- The Main UI widget YAML parses successfully, and static checks cover its new read-only moisture and
  transmitter labels. Importing the template and confirming generated item names remains a user-side
  openHAB validation step; no rules were added.
- Not yet verified: actual RF reception and the GPIO38/RXEN question — hardware bring-up required
  (`07-next-steps.md`).

## Licensing and attribution

- **Component:** `elemakil/esphome-bresser` (v1.0.0,
  commit `a415909a4973306ce429d46db9863c211161a778`) is vendored unchanged under
  `esphome/vendor/esphome-bresser/` in this repository, and the firmware fetches it from this repo
  at build time via `external_components`.
  Its upstream project identifies `elemakil` as maintainer and Fabian Wilk in the initial commit
  metadata. The complete **GPL-3.0** text is retained at `esphome/vendor/esphome-bresser/LICENSE`.
- **Original decoder:** `bresser_decoder.cpp` preserves the notice for **Christian W. Zuckschwerdt
  (2019)** and identifies the work as a port of rtl_433's `bresser_7in1.c`, **GPL-2.0-or-later**.
  The rtl_433 contributors and test-vector commit are documented in the snapshot; the complete
  GPL-2.0 text is at `esphome/vendor/rtl_433-COPYING`.
- **Notices:** see [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) for exact source URLs,
  provenance, modification status, and distribution notes. No upstream copyright or license notice
  has been removed or rewritten.
- Product photo in `docs/images/`: © Bresser GmbH (product 7002582), used for documentation only.
- Configuration, documentation, dashboard assets and diagrams in this repo: original work for this
  project, except for the explicitly attributed third-party material above.
