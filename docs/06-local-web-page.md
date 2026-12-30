# 06 — Local web page on the receiver (idea: live data + own computing)

## Concept

Instead of (or alongside) openHAB dashboards, the XIAO itself hosts a small web page on the LAN showing the incoming weather data live, plus derived values we compute ourselves. **MQTT to openHAB continues in parallel** — the web page is an addition, not a replacement.

## Existing starting points in the library

- **`BresserWeatherSensorCanvasGauges`** — example that serves a web page with **live gauges updated via Server-Sent Events (SSE)**, based on Rui Santos' "ESP32 Web Server: Display Sensor Readings in Gauges" tutorial. Best base for our own page.
- **`BresserWeatherSensorOLED`** — local display variant (SSD1306-class OLEDs).
- **`BresserWeatherSensorSDCard`** — logging to SD for history/trends.
- **`BresserWeatherSensorMQTT`** — publishes a JSON `data` topic per sensor plus an **`extra` topic with calculated values** and a `radio` topic with RSSI/status.

## Derived values already computed by the library

In `WeatherUtils.h` / `RainGauge.h` (published via the MQTT `extra` topic): dew point, absolute humidity, heat index, wind chill, **Beaufort (bft)** wind scale, and rain-gauge statistics (e.g. past 60 minutes, daily totals). Exact list to be confirmed against the source during bring-up.

## Ideas for additional computing (backlog, prioritize later)

- **Pressure tendency → storm warning.** The outdoor sensor has no barometer, but the receiver is indoors: adding a cheap **BME280/BMP280** on the XIAO's I²C bus gives pressure + trend, enabling storm/frost alerts the original base computes internally.
- Daily min/max, maximum gust today, rain event detection.
- **Data-quality diagnostics:** packet count, RSSI trend, missed-packet alert — useful during bring-up and for antenna placement.
- Local history in LittleFS/SD with trend graphs on the web page.
- If the receiver ever monitors the sensor's supply: battery voltage / solar charge state watchdog.

## Constraints

- The web page needs **Wi-Fi**, i.e. it only makes sense with the receiver **indoors** (another argument against a battery node at the mast).
- openHAB remains the primary UI and automation engine; the local page is for stand-alone viewing, debugging and fun.
