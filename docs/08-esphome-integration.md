# 08 — ESPHome integration (current approach, session 2)

## Decision: reuse a mature component instead of writing a new decoder

Rather than developing our own ESPHome component from scratch, the integration uses
**[elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser)** (pinned to **`v1.0.0`**,
GPL-3.0). Reasons:

- It is built on **ESPHome's official [`sx126x` component](https://esphome.io/components/sx126x/)**
  (FSK capable), so it works with the default ESP-IDF framework — no Arduino framework, no RadioLib.
- Its decoder is a C++ port of rtl_433's `bresser_7in1.c`, **validated by its author against rtl_433
  on 1556 payloads and tested on a real 7-in-1 station** — re-implementing this ourselves would
  duplicate that work with strictly higher risk.
- It exposes exactly the entities we want (all 7-in-1 fields plus RSSI, battery, online, last_seen,
  transmitter_id and an `unknown_devices` helper) and requires **ESPHome 2026.10+**.

If we ever need custom behaviour inside the decoder, the component can be forked/vendored into this
repo (GPL-3.0, license text must be kept). Day-to-day customisation — derived values, alerts,
dashboards — is done in YAML and needs no fork (see `06-local-web-page.md`).

## Architecture

```
Bresser 7-in-1 sensor ──868.3 MHz FSK (~12 s)──> XIAO ESP32-S3 + Wio-SX1262
                                                    │  ESPHome firmware
                                                    ├─ sx126x (official) : radio packet engine
                                                    ├─ bresser (external) : digest check + decode
                                                    ├─ native API :6053 ──> openHAB ESPHome binding
                                                    ├─ web_server :80 ────> local web page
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

From the component's [radio-settings.md](https://github.com/elemakil/esphome-bresser/blob/main/docs/radio-settings.md),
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
- [`esphome/secrets.yaml.example`](../esphome/secrets.yaml.example) — copy to `secrets.yaml`, fill in
  (git-ignored). Generate the API key with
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
- **Fallback (older openHAB):** add ESPHome's `mqtt:` component to the YAML and use the openHAB MQTT
  binding. Zigbee2MQTT is not involved in either variant.
- **Nice 5.3 extras for later:** voice satellites with ESPHome hardware, follow-up listening, and
  bring-your-own-LLM (ChatGPT binding/Ollama, MCP add-on) — e.g. a spoken morning weather briefing
  from our own sensor data.

## Optional add-ons (prepared, not enabled by default)

Shared I²C bus `bus_a` (GPIO5/GPIO6) is already defined in the main YAML. Enable add-ons by
uncommenting the `packages:` block at the bottom of `esphome/bresser-xiao-esp32s3.yaml`:

- [`esphome/optional/oled-ssd1306.yaml`](../esphome/optional/oled-ssd1306.yaml) — SSD1306 128x64
  display (address 0x3C) showing temp/RH, dew point + Beaufort, wind/gust, rain/UV.
  **Planned purchase, not needed now.**
- Pressure is **not** measured on the XIAO: your existing **BME680 ESPHome nodes** provide it in
  openHAB (tendency/storm alerts via persistence — see `09-visualization.md`).

The OLED package was validated together with the base config (`esphome config` on the merged
configuration).

## Local web page & derived values

- `web_server: port: 80` serves a local page with **all entities** — the "own dashboard" idea without
  custom code.
- The YAML already computes **dew point** (Magnus formula) and **wind force in Beaufort** from the
  received values via template sensors. More ideas: `06-local-web-page.md`.

## Verification performed (research sandbox)

- `esphome config` on **ESPHome 2026.12.3**: **valid** for the base config (including the sniffing
  diagnostics) and for the merged config with the optional OLED package enabled.
- **Sniffing entities:** `Frames Received` (template sensor + global counter) and `Last Raw Frame`
  (template text sensor) are published from the radio's `on_packet` trigger — raw 868 MHz traffic
  visible in openHAB and the local web page.
- One schema issue found and fixed during validation: `esphome: devices:` sub-devices now require a
  `relation` option in current ESPHome; they were removed (Home Assistant cosmetic, unused by openHAB).
- Full `esphome compile` on ESPHome 2026.12.3 / ESP-IDF 6.1.1: **SUCCESS** — latest build includes
  the shared I²C bus and the sniffing diagnostics (flash 46.3 %, RAM 31.4 %). Details in `05`
  (§ Verification). Visualization: ESPHome web page + openHAB Main UI widget template
  (`openhab/mainui-bresser-widget.yaml`) with built-in persistence for charts — see `09`.
- Not yet verified: actual RF reception and the GPIO38/RXEN question — hardware bring-up required
  (`07-next-steps.md`).

## Licensing

- `elemakil/esphome-bresser`: GPL-3.0; its decoder derives from rtl_433 (GPL-2.0-or-later).
  Referenced from YAML, not vendored. If we fork/vendor it, keep the license and attribution.
- Product photo in `docs/images/`: © Bresser GmbH (product 7002582), used for documentation only.
- Configuration, documentation and diagrams in this repo: original work for this project.
