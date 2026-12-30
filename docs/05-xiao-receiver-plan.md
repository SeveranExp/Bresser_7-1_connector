# 05 — XIAO receiver build plan

## Hardware

- **Board:** Seeed **XIAO ESP32-S3** + **Wio-SX1262 868 MHz** on the board-to-board (b2b) connector (originally bought as a Meshtastic node).
- The SX1262 is a LoRa **and** (G)FSK transceiver. Meshtastic uses it in LoRa mode; the Bresser sensor uses **FSK at 868.3 MHz** — same hardware, different firmware. Reception of the weather sensor therefore works with this board.
- **Pin mapping (auto-configured by the library when the board is `XIAO_ESP32S3`):**

| Signal | GPIO |
|---|---|
| SX1262 CS | 41 |
| SX1262 IRQ (DIO0) | 39 |
| SX1262 GPIO (DIO2/busy) | 40 |
| SX1262 RST | 42 |

Source: `WeatherSensorCfg.h` — `ARDUINO_XIAO_ESP32S3 defined; assuming Wio-SX1262 will be used (b2b connector)`, `USE_SX1262`.

## Firmware: Arduino, not ESPHome

- The decoder is the Arduino/RadioLib library [BresserWeatherSensorReceiver](https://github.com/matthias-bs/BresserWeatherSensorReceiver). **ESPHome has no SX1262/Bresser component**, so ESPHome is not an option for the 868 MHz reception itself.
- Data reaches openHAB via **MQTT** (example `BresserWeatherSensorMQTT`), which is the same integration path ESPHome would use anyway.
- Flashing **replaces Meshtastic**; it can be reflashed later.

## Compile test (done in the research sandbox)

Toolchain: `arduino-cli 1.6.1`, `esp32:esp32@4.0.0`, libraries `RadioLib` + `BresserWeatherSensorReceiver` (main branch), sketch `BresserWeatherSensorBasic`.

```
arduino-cli compile --fqbn esp32:esp32:XIAO_ESP32S3 <sketch>
```

**Result: SUCCESS, no errors.**
- Build output confirmed the automatic board configuration:
  - `ARDUINO_XIAO_ESP32S3 defined; assuming Wio-SX1262 will be used (b2b connector)`
  - `Receiver chip: [SX1262]`
  - `Pin config: RST->42, CS->41, GD0/G0/IRQ->39, GDO2/G1/GPIO->40`
- `Sketch uses 329767 bytes (9%) of program storage space. Maximum is 3342336 bytes.`
- `Global variables use 23980 bytes (7%) of dynamic memory ... Maximum is 327680 bytes.`

Caveat: this validates compilation and pin/radio selection only — **RF reception can only be tested on the real hardware** (bring-up checklist in `07-next-steps.md`).

## MQTT topics (example firmware)

`<base_topic>/<ID|name>/data` (JSON per sensor), `<base_topic>/combined`, `<base_topic>/extra` (calculated values), `<base_topic>/<ID>/rssi`, `<base_topic>/radio`, `<base_topic>/status`; optional Home Assistant discovery can be disabled. Exact JSON keys will be captured from a real payload during bring-up before writing openHAB transformations.

## Placement & power — recommendation and alternatives

**Recommended: indoors, next to the existing base station, USB-powered.**
- The base station already receives the sensor from that spot, so the XIAO will too.
- Continuous FSK reception + ESP32-S3 Wi-Fi is roughly a 50–150 mA load — fine on USB, wrong for a small battery. Deep-sleep tricks are unreliable here because the sensor's ~12 s transmissions have no predictable phase; the receiver must listen continuously (or accept missed packets).

**Not recommended: soldering the XIAO to the outdoor sensor's battery leads.**
- 3x AA gives **~4.5 V** (3.3–4.8 V over discharge); the XIAO expects 3.3 V on its 3V3 pin or 5 V on VBUS — a **regulator is mandatory**, direct connection would damage the board.
- It shares the sensor's power budget: the small solar panel and charge controller are sized for the sensor alone, and winter input is already marginal. Extra load risks brownouts and missed transmissions of the *original* sensor.
- Common-ground noise, warranty loss, and a single point of failure for both devices.

**If an outdoor node is ever required:** give it its **own** battery + low-quiescent-current buck converter + its own solar panel, an ASA/PETG (UV-resistant) printed case with cable glands and conformal coating, and a proper 868 MHz whip instead of the paper antenna. Backhaul is then the hard problem: the S3 only has Wi-Fi/BLE, so without Wi-Fi at the mast you would need custom firmware that also *transmits* (e.g. LoRa) — possible later, not the easy path.

## Antenna, screen, case

- **Antenna:** the flexible paper/PCB antenna supplied with the kit is fine indoors. Keep it away from metal; try orientations. If reception is marginal, use `BresserWeatherSensorFreqTest` to trim the carrier offset.
- **Screen:** a small **SSD1306 OLED (I²C)** makes sense **indoors** — live values + RSSI without opening openHAB or a serial console; the library ships an `...OLED` example. ~10–20 mA, can be switched off. Outdoors a display is a bad idea (power, condensation, UV).
- **Case:** any 3D print is fine indoors (PLA OK). Outdoors use ASA/PC and re-seal properly.

## Legal / radio

Receive-only on 868 MHz is license-free. EU duty-cycle rules apply only if the module is later used to **transmit** (e.g. reused for Meshtastic/LoRa).
