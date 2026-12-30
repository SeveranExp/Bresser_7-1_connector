# 01 — System architecture

## How a Bresser 7-in-1 station works

- The **outdoor 7-in-1 sensor** measures temperature, humidity, wind speed/direction, rain, UV and light intensity, and transmits everything to the base station over **868.3 MHz RF** (EU version), roughly **every 12 seconds**.
- The **base station** receives the RF signal, shows it on a display, and — only on *some* models — has **Wi-Fi** for uploading to WeatherUnderground / Weathercloud / AWEKAS / ProWeatherLive.
- Consequence: **the radio link between sensor and base is identical on RF-only and Wi-Fi models.** The linked product page (7002582, Wi-Fi TB 7-in-1) uses the same 868 MHz sensor link as an older RF-only base. "Upgrading" therefore means either (a) listening to that RF link ourselves, or (b) replacing the sensor's electronics/radio.

Sources: [Bresser 7002582 product page](https://www.bresser.com/p/bresser-wi-fi-tb-7-in-1-rc-weather-station-7002582), [Bresser 7002586 page ("transmits ... via 868 MHz")](https://www.bresser.com/p/bresser-wi-fi-clearview-weather-station-with-7-in-1-sensor-7002586), transmit interval observed in [rtl_433 issue #1492](https://github.com/merbanan/rtl_433/issues/1492).

## Implications for this project

1. **The sensor's signal can be decoded without opening anything** — the protocol is fully reverse-engineered (see `02-protocol-and-decoders.md`).
2. **The base station's location proves indoor reception works.** A receiver placed next to the existing base station will hear the sensor at least as well as the base does. There is no technical need to put a receiver up at the mast.
3. **A 2.4 GHz radio (ESP32-C6/H2 Zigbee, ESP32-S3 Wi-Fi/BLE) cannot hear the sensor.** The XIAO's 868 MHz SX1262 *can* — that is why it is the right hardware for option A.
4. The Elektroda thread that inspired this project ([BK7231N Bresser 7in1 ClimateConnect](https://www.elektroda.com/rtvforum/topic4046039.html)) concerns the **mains-powered indoor base** of a Tuya-based model (CB3S Wi-Fi module, TuyaMCU dpIDs), **not** the battery outdoor sensor. Its flashing approach does not apply to our sensor.

## Our setup

- openHAB + Zigbee2MQTT (MQTT broker available).
- Older RF-only Bresser base station + 7-in-1 outdoor sensor on 3x AA + small solar panel.
- Seeed **XIAO ESP32-S3 + Wio-SX1262 868 MHz** (bought for Meshtastic) — available as the receiver hardware.
