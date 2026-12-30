# 04 — Upgrade options compared

## Option A — Indoor 868.3 MHz receiver → openHAB (IMPLEMENTED)

XIAO ESP32-S3 + Wio-SX1262 next to the existing base station, decoding the sensor's FSK packets.

- **Pros:** no modification of the outdoor sensor; full data every ~12 s; original base station keeps
  working; hardware already owned; local-first (no cloud); receiver sits where reception is proven.
- **Cons:** needs Wi-Fi at the receiver location; continuous FSK reception + Wi-Fi is a mains/USB
  load (not battery-friendly); receive-only.

## Option B — ESP32-C6 / ESP32-H2 as a Zigbee sleepy end device at the sensor

- **Pros:** native Zigbee device in Zigbee2MQTT; ESPHome has a native Zigbee component (2026.5+) for
  C6/H2/C5 that pairs with ZHA and Zigbee2MQTT (≥ 2.8.0).
- **Cons / risks:**
  - Deep reverse engineering of the sensor front end (`03-hardware-teardown.md`); the C6/H2 **cannot**
    receive the existing 868 MHz link, so the original base station goes deaf unless the original
    transmitter is kept running in parallel.
  - **Power:** measured ~**74 mA** awake/commissioning on a C6 ([tutoduino](https://tutoduino.fr/en/tutorials/esp32c6-zigbee/));
    deep sleep ~15 µA on a XIAO C6 board. On 3x AA (~2000 mAh usable): ~4 s awake every **10 min** →
    ~0.5 mA average → **~5 months**; every **30 min** → **~1–1.5 years**. The original sensor sends
    every 12 s for *years* because sub-GHz FSK is far cheaper per message than 2.4 GHz Zigbee; the
    small solar panel will not cover the difference in winter.
  - Wind gusts and rain need **continuous pulse counting** (LP core / RTC GPIO in deep sleep).
  - **Range:** 2.4 GHz through exterior walls is much worse than 868 MHz; coordinator + usually a
    mains-powered router near the sensor required. Community reports call the **H2 more reliable**
    than the C6.
  - Zigbee sleepy devices must honour keep-alive / end-device timeouts
    ([esp-zigbee-sdk FAQ](https://docs.espressif.com/projects/esp-zigbee-sdk/en/latest/esp32c6/faq.html)).

## Option C — Replace the base station with a Bresser Wi-Fi base

Cloud-dependent (WeatherUnderground/Weathercloud/AWEKAS), not local-first — rejected.

## ESPHome as the firmware platform (session 2 decision)

Initially assumed impossible ("ESPHome has no SX1262/Bresser component"). Research then found:

- **ESPHome now has an official [`sx126x` component](https://esphome.io/components/sx126x/)** with
  **FSK** support (bitrate, deviation, bandwidth, sync word, preamble detect, CRC/whitening toggles,
  `on_packet` trigger) — exactly the radio features the Bresser protocol needs.
- **[elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser)** already implements the
  Bresser decoder on top of it (SX126x/SX127x/CC1101), validated against rtl_433 on 1556 frames and
  on real hardware.

**Decision (session 2, supersedes session 1):** firmware = **ESPHome** with the `bresser`
component, tailored YAML for the XIAO, native API → openHAB ESPHome binding, local `web_server`,
derived values as template sensors. The plain-Arduino sketch path is kept only as a fallback
(compile-tested in session 1, see `05-xiao-receiver-plan.md`). Details: `08-esphome-integration.md`.

**Session 9 update:** the validated `v1.0.0` component is now vendored unchanged under
`esphome/vendor/esphome-bresser/`; the active YAML loads that local copy. Upstream licenses and
attribution are preserved in `THIRD_PARTY_NOTICES.md`.

**Decision (session 1, historical):** option A with Arduino `BresserWeatherSensorReceiver` + MQTT.
