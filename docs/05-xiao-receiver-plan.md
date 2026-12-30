# 05 — XIAO receiver build plan

## Hardware

- **Board:** Seeed **XIAO ESP32-S3** + **Wio-SX1262 868 MHz** on the board-to-board connector
  (originally bought as a Meshtastic node).
- The SX1262 is a LoRa **and** (G)FSK transceiver. Meshtastic uses LoRa mode; the Bresser sensor
  uses **FSK at 868.3 MHz** — same hardware, different firmware. Flashing ESPHome **replaces
  Meshtastic** (it can be reflashed later).

## Pin mapping (XIAO ESP32-S3 + Wio-SX1262 kit)

| Signal | GPIO | Notes |
|---|---|---|
| SPI SCK / MISO / MOSI | 7 / 8 / 9 | B2B connector |
| CS | 41 | |
| RST | 42 | |
| BUSY | 40 | |
| DIO1 (IRQ) | 39 | |
| DIO2 (antenna switch) | 38 net | `rf_switch: true` |
| TCXO | DIO3, 1.8 V | `tcxo_voltage: 1_8V`, `tcxo_delay: 5ms` |
| RX enable | GPIO38 | Meshtastic `SX126X_RXEN`; no ESPHome option — see `08` caveat |

Sources: Meshtastic `seeed_xiao_s3` variant, Seeed B2B documentation,
`matthias-bs/BresserWeatherSensorReceiver/src/WeatherSensorCfg.h` (CS/IRQ/GPIO/RST match).

## Firmware: ESPHome (current) — Arduino fallback (session 1)

- **Current:** ESPHome config [`esphome/bresser-xiao-esp32s3.yaml`](../esphome/bresser-xiao-esp32s3.yaml)
  with the external `bresser` decoder component on ESPHome's official `sx126x` radio. Appears in the
  **ESPHome dashboard**, exposes the **native API** for the openHAB ESPHome binding, and serves a
  **Bresser weather dashboard** with embedded CSS/JS assets. Full rationale:
  `08-esphome-integration.md` and `06-local-web-page.md`.
- **Fallback (session 1):** Arduino sketch using `BresserWeatherSensorReceiver` + MQTT. Kept as a
  plan-B only; not needed if the ESPHome route works.

## Verification

- **Session 1 (Arduino path):** `arduino-cli compile --fqbn esp32:esp32:XIAO_ESP32S3` on example
  `BresserWeatherSensorBasic` (arduino-cli 1.6.1, esp32 core 4.0.0, RadioLib +
  BresserWeatherSensorReceiver): **SUCCESS, no errors** (329767 bytes flash, 23980 bytes RAM). Build
  log confirmed auto-config: `Receiver chip: [SX1262]`, pins `RST->42, CS->41, IRQ->39, GPIO->40`.
- **Session 2 (ESPHome path):** `esphome config` on **ESPHome 2026.12.3**: **Configuration is valid**
  (external component cloned, full schema check). One issue found and fixed: `esphome: devices:`
  sub-devices removed (new required `relation` option; HA-only cosmetic).
- **Full `esphome compile` (session 2):** **SUCCESS** on ESPHome 2026.12.3 / ESP-IDF 6.1.1 —
  `firmware.factory.bin`, `firmware.ota.bin` and `.elf` created; flash 45.5 % (834175 / 1835008
  bytes), RAM 31.1 % (106315 / 341760 bytes), 55 % of the app partition free.
- **Session 3/4:** base config re-validated after adding the shared I²C bus, sensor IDs and sniffing
  diagnostics; merged config with the optional OLED package also **valid**. BME280 add-on dropped
  (existing BME680 nodes used instead). **Full compile with sniffing diagnostics: SUCCESS** —
  flash 46.3 % (850195 / 1835008 bytes), RAM 31.4 % (107287 / 341760 bytes).
- **Session 8 (Bresser dashboard):** base and OLED-inclusive configs **valid** on ESPHome 2026.12.3;
  full compile **SUCCESS** with embedded dashboard assets — flash **47.0 % (863007 / 1835008 bytes)**,
  RAM **31.4 % (107303 / 341760 bytes)**. Generated HTML uses only local `/0.css` and `/0.js`;
  JavaScript syntax and simulated-SSE browser smoke tests pass.
- **Session 9 (self-contained decoder):** the unchanged `esphome-bresser` v1.0.0 snapshot is vendored
  under `esphome/vendor/`; the active YAML uses its local component path without a GitHub clone.
  Upstream golden tests pass **1556/1556**. GPL-3.0, rtl_433 GPL-2.0-or-later, license texts and
  attribution are preserved in `THIRD_PARTY_NOTICES.md` and the snapshot.
- **Session 10 (analytics + pressure + expanded dashboard):** base and OLED-inclusive configs **valid**
  on ESPHome 2026.12.3; final full compile **SUCCESS** on ESP-IDF 6.1.1 — flash **55.5%
  (1018207 / 1835008 bytes)**, RAM **48.0% (163879 / 341760 bytes)**, with **45%** of the smallest app
  partition free. Host analytics tests and ASan/UBSan pass, including wrapped-ring JSON. Dashboard
  SSE/REST/raw-only regressions and simulated analytics/history checks pass. Generated HTML uses only
  local `/0.css` and `/0.js`; the history handler and MQTT pressure topic are present.
- **Session 11 (manual features + exact mockup):** base and OLED-inclusive configs **valid** on
  ESPHome 2026.12.3; full compile **SUCCESS** on ESP-IDF 6.1.1 — flash **56.6%
  (1037947 / 1835008 bytes)**, RAM **49.9% (170407 / 341760 bytes)**, with **43%** of the smallest app
  partition free. IRAM reports 100% but linking succeeds. New host/dashboard/mockup/control checks pass;
  decoded embedded CSS/JS matches the repository byte-for-byte and the index uses only local assets.
- **Session 12 (dynamic dashboard layout):** base and OLED-inclusive configs **valid** on ESPHome
  2026.12.3; full compile **SUCCESS** on ESP-IDF 6.1.1 — flash **56.7% (1041163 / 1835008 bytes)**,
  RAM **49.9% (170407 / 341760 bytes)**, with **43%** of the smallest app partition free. IRAM reports
  100% but linking succeeds. Five collapsible sections support pointer/touch and keyboard reordering;
  browser-local layout state survives OTA updates on the same origin without flash writes. Static/jsdom,
  desktop/touch browser, host analytics, and 1556/1556 decoder checks pass. Decoded embedded CSS/JS matches
  the repository byte-for-byte (19746 / 72391 source bytes), and the index uses only local assets.
- **Session 13 (moisture + RF dashboard insights):** added native absolute humidity and dew-point
  spread entities using the same Magnus approximation as dew point, plus transmitter-change status
  since boot. Added dual-axis moisture and RSSI/estimated-loss browser charts and clear rising/steady/
  falling pressure-tendency labels. Rain regression tests cover the decoder's 0.1 mm resolution,
  minimum coverage and counter reconciliation; no rain production change was needed. Base and OLED
  configs validate on ESPHome 2026.12.3; full compile succeeds on ESP-IDF 6.1.1 at **57.0% flash
  (1045151 / 1835008 bytes)** and **50.0% RAM (170727 / 341760 bytes)**, with 43% of the smallest
  app partition free. Embedded CSS/JS matches the
  repository byte-for-byte (19746 / 78371 source bytes). Deferred forecasting, battery prediction,
  extra history and openHAB automation remain out of scope.
- **Not yet verified on hardware:** RF reception through the roof, GPIO38/RXEN behaviour, TCXO settings,
  MQTT/openHAB calendar rules and persistence, dashboard rendering, dynamic layout controls, and
  offset/reset controls on the physical receiver.

## Placement & power — recommendation and alternatives

**Recommended (confirmed session 3): indoors, directly below the roof-mounted sensor, USB-powered.**
- The station is on the roof and the XIAO sits inside the home right under it — **no outdoor
  hardening or special power hardware needed**. Verify reception through the roof at bring-up;
  868 MHz penetrates buildings well, and the base station's spot is the fallback if it is marginal.
- Continuous FSK reception + Wi-Fi is roughly a 50–150 mA load — fine on USB, wrong for a small
  battery. Deep-sleep tricks are unreliable because the sensor's ~12 s transmissions have no
  predictable phase; the receiver must listen continuously (or accept missed packets).

**Not recommended: soldering the XIAO to the outdoor sensor's battery leads.**
- 3x AA gives **~4.5 V** (3.3–4.8 V over discharge); the XIAO expects 3.3 V on its 3V3 pin or 5 V on
  VBUS — a **regulator is mandatory**, direct connection would damage the board.
- It shares the sensor's power budget: the small solar panel and charge controller are sized for the
  sensor alone, and winter input is already marginal. Extra load risks brownouts and missed
  transmissions of the *original* sensor.
- Common-ground noise, warranty loss, and a single point of failure for both devices.

**If an outdoor node is ever required:** its **own** battery + low-quiescent-current buck converter +
own solar panel, ASA/PETG (UV-resistant) printed case with cable glands and conformal coating, and a
proper 868 MHz whip instead of the paper antenna. Backhaul is then the hard problem: the S3 has only
Wi-Fi/BLE, so without Wi-Fi at the mast you would need custom firmware that also *transmits*.

## Antenna, screen, case

- **Antenna:** the flexible paper/PCB (IPEX FPC) antenna supplied with the kit is fine indoors.
  Connect it before powering the radio. Keep it away from metal; try orientations. If reception is
  marginal, check the exact carrier frequency (both sensor and module can be off 868.300 MHz).
- **Screen:** a small **SSD1306 OLED (I²C, GPIO5/GPIO6)** is a **planned purchase, not needed now** —
  the ready-to-enable package `esphome/optional/oled-ssd1306.yaml` shows temp/RH, dew point +
  Beaufort, wind/gust and rain/UV. ~10–20 mA, can be switched off.
- **Case:** any 3D print is fine indoors (PLA OK). Outdoors use ASA/PC and re-seal properly.

## Legal / radio

Receive-only on 868 MHz is license-free. EU duty-cycle rules apply only if the module is later used
to **transmit** (e.g. reused for Meshtastic/LoRa).
