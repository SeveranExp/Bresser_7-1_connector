# 04 — Upgrade options compared

## Option A — Indoor 868.3 MHz → MQTT receiver (RECOMMENDED)

XIAO ESP32-S3 + Wio-SX1262 next to the existing base station, decoding the sensor's FSK packets and publishing JSON via MQTT to openHAB.

- **Pros:** no modification of the outdoor sensor; full data every ~12 s; original base station keeps working; hardware already owned; local-first (no cloud); openHAB integrates via the MQTT binding; optional local web page/OLED.
- **Cons:** needs Wi-Fi at the receiver location; continuous FSK reception + Wi-Fi is a mains/USB-powered load (not battery-friendly); receive-only.

## Option B — ESP32-C6 / ESP32-H2 as a Zigbee sleepy end device at the sensor

- **Pros:** native Zigbee device in Zigbee2MQTT; ESPHome has a native Zigbee component (2026.5+) for C6/H2/C5 that pairs with ZHA and Zigbee2MQTT (≥ 2.8.0).
- **Cons / risks:**
  - Deep reverse engineering of the sensor front end (see `03-hardware-teardown.md`); the C6/H2 **cannot** receive the existing 868 MHz link, so the original base station goes deaf unless the original transmitter is kept running in parallel.
  - **Power:** measured ~**74 mA** while awake/commissioning on a C6 ([tutoduino build](https://tutoduino.fr/en/tutorials/esp32c6-zigbee/)); deep sleep ~15 µA on a XIAO C6 board. On 3x AA (~2000 mAh usable): ~4 s awake every **10 min** → ~0.5 mA average → **~5 months**; every **30 min** → **~1–1.5 years**. The original sensor transmits every 12 s for *years* because sub-GHz FSK is far cheaper per message than 2.4 GHz Zigbee. The small solar panel will not cover the difference in winter.
  - Wind gusts and rain need **continuous pulse counting** — only possible via the LP core / RTC GPIO during deep sleep, otherwise samples are missed.
  - **Range:** 2.4 GHz Zigbee through exterior walls to a mast is much worse than 868 MHz; a coordinator *and* usually a mains-powered router near the sensor are needed. ESPHome docs warn some C6 boards only work next to the coordinator; community reports call the **H2 more reliable**.
  - Zigbee sleepy devices must honour keep-alive / end-device timeouts ([esp-zigbee-sdk FAQ](https://docs.espressif.com/projects/esp-zigbee-sdk/en/latest/esp32c6/faq.html)); rejoin storms after deep sleep can dominate consumption.

## Option C — Replace the base station with a Bresser Wi-Fi base

Sensor pairs with the new base and uploads to weather portals. Cheapest "smart" path but cloud-dependent and not local-first — not aligned with the openHAB goal.

## ESPHome notes

- **ESPHome has no component for the SX1262 or the Bresser FSK protocol.** The decoder is an Arduino/RadioLib library. On the XIAO ESP32-S3, ESPHome would only make sense for *wired* sensors over Wi-Fi/MQTT — not for receiving the 868 MHz link.
- The ESP32-**S3 has no 802.15.4 radio**, so no Zigbee on this board at all (Wi-Fi + BLE only).
- If a native-Zigbee sensor node is ever built, use an **ESP32-H2** (or C6) with ESPHome's Zigbee component or the Arduino Zigbee examples.

## Decision (session 1)

**Option A on the XIAO ESP32-S3 + Wio-SX1262**, firmware from `BresserWeatherSensorReceiver`, MQTT → openHAB. Revisit option B only if native Zigbee sensors become a hard requirement.
