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
  **local web page**. Full rationale: `08-esphome-integration.md`.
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
- **Not yet verified on hardware:** RF reception, GPIO38/RXEN behaviour, TCXO settings.

## Placement & power — recommendation and alternatives

**Recommended: indoors, next to the existing base station, USB-powered.**
- The base station already receives the sensor from that spot, so the XIAO will too.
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
- **Screen:** a small **SSD1306 OLED (I²C, GPIO5/GPIO6 on the XIAO)** makes sense **indoors** — live
  values + RSSI without opening openHAB; ESPHome has native `display` support. ~10–20 mA, can be
  switched off. Outdoors a display is a bad idea (power, condensation, UV).
- **Case:** any 3D print is fine indoors (PLA OK). Outdoors use ASA/PC and re-seal properly.

## Legal / radio

Receive-only on 868 MHz is license-free. EU duty-cycle rules apply only if the module is later used
to **transmit** (e.g. reused for Meshtastic/LoRa).
