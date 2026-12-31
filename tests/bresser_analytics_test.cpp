#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <optional>
#include <string>

#include "bresser_analytics.h"

struct FakeReading {
  uint16_t id{1};
  uint8_t type{1};
  float rssi{-60.0f};
  std::optional<float> temperature{20.0f};
  std::optional<float> humidity{50.0f};
  std::optional<float> wind_gust{5.0f};
  std::optional<float> wind_speed{2.0f};
  std::optional<float> wind_direction{0.0f};
  std::optional<float> rain{0.0f};
  std::optional<float> illuminance_lux{1000.0f};
  std::optional<float> uv_index{1.0f};
};

int failures = 0;

void expect(bool condition, const std::string &message) {
  if (condition) return;
  std::cerr << "FAIL: " << message << '\n';
  failures++;
}

void near(float actual, float expected, float tolerance, const std::string &message) {
  expect(std::isfinite(actual) && std::fabs(actual - expected) <= tolerance,
         message + " (actual=" + std::to_string(actual) + ", expected=" + std::to_string(expected) + ")");
}

void process(BresserAnalytics &analytics, const FakeReading &reading, uint32_t time_s, uint32_t epoch_s) {
  analytics.process_reading(reading, time_s * 1000, epoch_s);
}

void test_wind_statistics() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  const float directions[] = {350, 350, 10, 10};
  for (uint32_t i = 0; i < 4; i++) {
    FakeReading reading;
    reading.wind_speed = 2.0f + 2.0f * i;
    reading.wind_gust = 6.0f + 2.0f * i;
    reading.wind_direction = directions[i];
    process(analytics, reading, i * 30, epoch + i * 30);
  }
  analytics.tick(90000, epoch + 90);
  near(analytics.wind_speed_average(), 5.0f, 0.001f, "wind arithmetic mean");
  near(analytics.wind_gust_maximum(), 12.0f, 0.001f, "wind rolling gust maximum");
  near(analytics.wind_gust_factor(), 2.4f, 0.001f, "wind gust factor");
  const float direction = analytics.wind_direction_average();
  expect(std::isfinite(direction) && (direction < 0.001f || direction > 359.999f),
         "circular wind direction wraps across north");
}

void test_wind_lull() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  for (uint32_t i = 0; i < 3; i++) {
    FakeReading reading;
    reading.wind_speed = 4.0f;
    process(analytics, reading, i * 30, epoch + i * 30);
  }
  FakeReading reading;
  reading.wind_speed = 1.0f;
  process(analytics, reading, 90, epoch + 90);
  expect(!analytics.wind_lull(), "first low wind sample does not trigger lull");
  process(analytics, reading, 120, epoch + 120);
  expect(analytics.wind_lull(), "second low wind sample triggers lull");
  reading.wind_speed = 4.0f;
  process(analytics, reading, 150, epoch + 150);
  expect(!analytics.wind_lull(), "recovered wind clears lull");
}

void test_rain_rate_event_and_reset() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  for (uint32_t i = 0; i < 3; i++) {
    FakeReading reading;
    reading.rain = 100.0f + i;
    process(analytics, reading, i * 60, epoch + i * 60);
  }
  analytics.tick(120000, epoch + 120);
  near(analytics.rain_rate_5m(), 60.0f, 0.01f, "five-minute rain rate");
  expect(!std::isfinite(analytics.rain_rate_1h()), "one-hour rain rate waits for coverage");
  near(analytics.rain_event_total(), 2.0f, 0.001f, "rain event total");
  expect(analytics.rain_active(), "rain event active");
  analytics.tick(720001, epoch + 720);
  expect(!analytics.rain_active(), "rain event clears after dry interval");
  near(analytics.rain_event_total(), 2.0f, 0.001f, "last rain event total retained");
  expect(!std::isfinite(analytics.rain_rate_5m()), "old rain samples leave the rate window");

  BresserAnalytics reset;
  FakeReading reading;
  reading.rain = 100.0f;
  process(reset, reading, 0, epoch);
  reading.rain = 0.0f;
  process(reset, reading, 12, epoch + 12);
  reading.rain = 0.5f;
  process(reset, reading, 24, epoch + 24);
  reset.tick(60000, epoch + 60);
  near(reset.rain_event_total(), 0.5f, 0.001f, "counter reset never creates negative rain");
  near(reset.rain_rate_5m(), 30.0f, 0.01f, "rain rate after counter reset");
}

void test_link_statistics() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  const uint32_t times[] = {0, 12, 36};
  const float rssi[] = {-60, -70, -80};
  for (size_t i = 0; i < 3; i++) {
    FakeReading reading;
    reading.rssi = rssi[i];
    process(analytics, reading, times[i], epoch + times[i]);
  }
  analytics.tick(36000, epoch + 36);
  near(analytics.decoded_frames(), 3.0f, 0.0f, "decoded frame counter");
  near(analytics.frame_loss_percent(), 25.0f, 0.01f, "estimated decoded frame loss");
  near(analytics.frame_interval_average(), 18.0f, 0.01f, "mean frame interval");
  near(analytics.frame_jitter(), 6.0f, 0.01f, "frame interval jitter");
  near(analytics.rssi_average(), -70.0f, 0.01f, "average RSSI");
  near(analytics.rssi_minimum(), -80.0f, 0.01f, "minimum RSSI");
  expect(!analytics.link_stale(), "recent decoded frame is not stale");
  analytics.tick(81001, epoch + 81);
  expect(analytics.link_stale(), "missing decoded frames become stale");
}

void test_moisture_metrics() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  expect(!std::isfinite(analytics.dew_point()), "dew point waits for a weather sample");
  expect(!std::isfinite(analytics.absolute_humidity()), "absolute humidity waits for a weather sample");
  expect(!std::isfinite(analytics.dew_point_spread()), "dew-point spread waits for a weather sample");

  FakeReading reading;
  reading.temperature = 20.0f;
  reading.humidity = 50.0f;
  process(analytics, reading, 0, epoch);
  near(analytics.dew_point(), 9.254f, 0.002f, "Magnus dew point");
  near(analytics.absolute_humidity(), 8.630f, 0.002f, "absolute humidity reference value");
  near(analytics.dew_point_spread(), 10.746f, 0.002f, "temperature minus dew point");

  reading.temperature = 0.0f;
  reading.humidity = 100.0f;
  process(analytics, reading, 12, epoch + 12);
  near(analytics.dew_point(), 0.0f, 0.001f, "saturation dew point");
  near(analytics.absolute_humidity(), 4.849f, 0.002f, "saturation absolute humidity");
  near(analytics.dew_point_spread(), 0.0f, 0.001f, "zero spread at saturation");

  reading.humidity = 0.0f;
  process(analytics, reading, 24, epoch + 24);
  expect(!std::isfinite(analytics.dew_point()), "zero humidity invalidates dew point");
  expect(!std::isfinite(analytics.absolute_humidity()), "zero humidity invalidates absolute humidity");
  expect(!std::isfinite(analytics.dew_point_spread()), "zero humidity invalidates spread");
  reading.humidity = 101.0f;
  process(analytics, reading, 36, epoch + 36);
  expect(!std::isfinite(analytics.absolute_humidity()), "humidity above saturation is rejected for derived metrics");
}

void test_transmitter_change_status() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  expect(analytics.transmitter_status() == "Waiting for transmitter", "transmitter status waits for the first frame");
  FakeReading reading;
  reading.id = 42;
  process(analytics, reading, 0, epoch);
  near(analytics.transmitter_changes(), 0.0f, 0.0f, "first transmitter is not a change");
  expect(analytics.transmitter_status().find("ID 42") != std::string::npos, "status contains current transmitter");
  expect(analytics.transmitter_status().find("no change") != std::string::npos, "stable transmitter status");
  reading.id = 43;
  process(analytics, reading, 12, epoch + 12);
  near(analytics.transmitter_changes(), 1.0f, 0.0f, "transmitter change counter");
  expect(analytics.transmitter_status().find("previous 42") != std::string::npos, "status retains previous transmitter");
  process(analytics, reading, 24, epoch + 24);
  near(analytics.transmitter_changes(), 1.0f, 0.0f, "unchanged ID does not increment counter");
  reading.id = 44;
  process(analytics, reading, 36, epoch + 36);
  near(analytics.transmitter_changes(), 2.0f, 0.0f, "multiple transmitter changes are counted");
  expect(analytics.transmitter_status().find("2 changes") != std::string::npos, "status pluralizes changes");
}

void test_rain_quantization_and_reconciliation() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  FakeReading reading;
  reading.rain = 100.0f;
  process(analytics, reading, 0, epoch);
  reading.rain = 100.1f;
  process(analytics, reading, 12, epoch + 12);
  analytics.tick(12000, epoch + 12);
  expect(!std::isfinite(analytics.rain_rate_5m()), "short coverage suppresses quantized rain rate");
  analytics.tick(60000, epoch + 60);
  near(analytics.rain_rate_5m(), 6.0f, 0.01f, "one 0.1 mm tip uses the actual coverage window");
  near(analytics.rain_event_total(), 0.1f, 0.001f, "event total reconciles with one tip");
  near(analytics.rain_total_since_reset(), analytics.rain_event_total(), 0.001f,
       "since-reset and active-event totals reconcile");
  reading.rain = 100.1f;
  process(analytics, reading, 72, epoch + 72);
  analytics.tick(120000, epoch + 120);
  near(analytics.rain_rate_5m(), 3.0f, 0.01f, "rate falls as the same tip ages across the window");
  near(analytics.rain_total_since_reset(), 0.1f, 0.001f, "unchanged counter does not create rain");
}

void test_pressure_and_storm_watch() {
  BresserAnalytics rising;
  const uint32_t epoch = 1700000000;
  for (uint32_t i = 0; i < 5; i++) {
    rising.process_pressure(1000.0f + i, i * 1800 * 1000, epoch + i * 1800);
  }
  rising.tick(120 * 60 * 1000, epoch + 120 * 60);
  near(rising.pressure(), 1004.0f, 0.001f, "latest pressure");
  near(rising.pressure_rate(), 2.0f, 0.01f, "pressure regression slope");
  near(rising.pressure_tendency(), 6.0f, 0.02f, "three-hour pressure tendency");
  expect(!rising.pressure_falling_fast(), "rising pressure is not a falling alert");
  rising.process_pressure(NAN, 121 * 60 * 1000, epoch + 121 * 60);
  rising.process_pressure(100.0f, 121 * 60 * 1000, epoch + 121 * 60);
  near(rising.pressure(), 1004.0f, 0.001f, "invalid pressure is rejected");
  rising.tick(135 * 60 * 1000 + 1, epoch + 135 * 60 + 1);
  expect(rising.pressure_stale(), "old pressure becomes stale");
  expect(!std::isfinite(rising.pressure_tendency()), "stale pressure disables tendency");

  BresserAnalytics falling;
  for (uint32_t i = 0; i < 5; i++) {
    const uint32_t time_s = i * 1800;
    FakeReading reading;
    reading.wind_speed = 6.0f;
    reading.wind_gust = 12.0f;
    if (i == 4) {
      for (uint32_t j = 0; j < 5; j++) {
        const uint32_t recent_time = time_s - 60 + j * 12;
        process(falling, reading, recent_time, epoch + recent_time);
      }
    }
    falling.process_pressure(1010.0f - 2.0f * i, time_s * 1000, epoch + time_s);
    process(falling, reading, time_s, epoch + time_s);
  }
  falling.tick(120 * 60 * 1000, epoch + 120 * 60);
  near(falling.pressure_tendency(), -12.0f, 0.02f, "falling pressure tendency");
  expect(falling.pressure_falling_fast(), "fast pressure drop alert");
  expect(falling.storm_watch(), "pressure drop plus gust confirmation triggers storm watch");
  falling.tick(135 * 60 * 1000 + 1, epoch + 135 * 60 + 1);
  expect(!falling.storm_watch(), "stale pressure clears storm watch");
}

void test_pressure_offset_and_feels_like() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  analytics.set_pressure_offset(7.25f);
  analytics.process_pressure(1000.0f, 0, epoch);
  near(analytics.pressure(), 1000.0f, 0.001f, "absolute pressure remains unchanged");
  near(analytics.pressure_offset(), 7.25f, 0.001f, "configured pressure offset");
  near(analytics.pressure_relative(), 1007.25f, 0.001f, "relative pressure uses configured offset");
  analytics.set_pressure_offset(NAN);
  analytics.set_pressure_offset(100.1f);
  near(analytics.pressure_offset(), 7.25f, 0.001f, "invalid pressure offsets are rejected");

  FakeReading reading;
  reading.temperature = 9.0f;
  reading.humidity = 50.0f;
  reading.wind_speed = 3.0f;
  process(analytics, reading, 0, epoch);
  const double power = std::pow(10.8, 0.16);
  const float expected_chill = static_cast<float>(13.12 + 0.6215 * 9.0 - 11.37 * power + 0.3965 * 9.0 * power);
  near(analytics.wind_chill(), expected_chill, 0.001f, "standard metric wind chill");
  near(analytics.feels_like(), expected_chill, 0.001f, "wind chill drives cold feels-like");

  reading.temperature = 30.0f;
  reading.humidity = 60.0f;
  reading.wind_speed = 2.0f;
  process(analytics, reading, 12, epoch + 12);
  expect(std::isfinite(analytics.heat_index()), "heat index is available in its valid domain");
  near(analytics.feels_like(), analytics.heat_index(), 0.001f, "heat index drives warm feels-like");
  expect(!std::isfinite(analytics.wind_chill()), "wind chill is unavailable above 10 C");

  reading.temperature = 37.777778f;
  reading.humidity = 55.0f;
  process(analytics, reading, 18, epoch + 18);
  near(analytics.heat_index(), 50.91f, 0.02f, "NOAA Rothfusz heat-index regression");
  reading.temperature = 30.0f;
  reading.humidity = 90.0f;
  process(analytics, reading, 24, epoch + 24);
  near(analytics.heat_index(), 40.77f, 0.02f, "NOAA high-humidity heat-index adjustment");

  reading.temperature = 20.0f;
  reading.humidity = 50.0f;
  process(analytics, reading, 30, epoch + 30);
  near(analytics.feels_like(), 20.0f, 0.001f, "feels-like falls back to actual temperature");
  expect(!std::isfinite(analytics.heat_index()), "heat index is unavailable in mild conditions");
}

void test_rain_windows_and_reset_total() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  for (uint32_t i = 0; i <= 60; i++) {
    FakeReading reading;
    reading.rain = 100.0f + 0.1f * i;
    process(analytics, reading, i * 60, epoch + i * 60);
    if (i == 1) expect(!std::isfinite(analytics.rain_rate_10m()), "ten-minute rate waits for minimum coverage");
  }
  near(analytics.rain_rate_10m(), 6.6f, 0.02f, "ten-minute rain rate normalizes by actual coverage");
  near(analytics.rain_total_1h(), 6.0f, 0.02f, "one-hour rain total uses a complete window");
  near(analytics.rain_total_since_reset(), 6.0f, 0.02f, "rain total accumulates positive deltas");
  analytics.reset_records();
  near(analytics.rain_total_since_reset(), 0.0f, 0.001f, "manual record reset clears rain total");
  FakeReading reading;
  reading.rain = 106.1f;
  process(analytics, reading, 3660, epoch + 3660);
  near(analytics.rain_total_since_reset(), 0.1f, 0.001f, "rain accumulates from the previous counter after reset");
}

void test_records_and_wind_histogram() {
  BresserAnalytics analytics;
  analytics.set_pressure_offset(2.0f);
  const uint32_t epoch = 1700000100;  // aligned to a 5-minute aggregate bucket
  const float temperatures[] = {10, 12, 11, 13};
  const float directions[] = {350, 10, 90, 350};
  for (uint32_t i = 0; i < 4; i++) {
    FakeReading reading;
    reading.temperature = temperatures[i];
    reading.humidity = 40.0f + i * 5.0f;
    reading.wind_gust = 5.0f + i;
    reading.wind_direction = directions[i];
    reading.uv_index = 1.0f + i;
    process(analytics, reading, i * 12, epoch + i * 12);
    analytics.process_pressure(1000.0f + i, i * 60 * 1000, epoch + i * 60);
  }
  analytics.tick(36000, epoch + 36);
  const BresserAnalytics::Records records = analytics.records();
  near(records.temperature_min.value, 10.0f, 0.001f, "minimum temperature record");
  near(records.temperature_max.value, 13.0f, 0.001f, "maximum temperature record");
  near(records.humidity_min.value, 40.0f, 0.001f, "minimum humidity record");
  near(records.humidity_max.value, 55.0f, 0.001f, "maximum humidity record");
  near(records.wind_gust_max.value, 8.0f, 0.001f, "maximum gust record");
  near(records.pressure_min.value, 1000.0f, 0.001f, "minimum pressure record");
  near(records.pressure_max.value, 1003.0f, 0.001f, "maximum pressure record");
  near(records.uv_max.value, 4.0f, 0.001f, "maximum UV record");
  expect(records.temperature_max.epoch_s == epoch + 36, "record timestamps use valid SNTP epoch");

  BresserAnalytics::WindDirectionHistogram histogram = analytics.wind_direction_histogram();
  expect(histogram.samples == 4, "wind histogram sample count");
  expect(histogram.bins[0] == 3 && histogram.bins[4] == 1, "wind histogram wraps north and bins east");
  const std::string json = analytics.history_json(false);
  expect(json.find("\"wind_direction_5m\"") != std::string::npos, "history JSON contains wind histogram");
  expect(json.find("\"pressure_relative\":1003.500") != std::string::npos, "history JSON contains relative pressure");
  expect(json.find("\"temperature_max\":{\"value\":13.000") != std::string::npos, "history JSON contains records");

  analytics.tick(400000, epoch + 400);
  histogram = analytics.wind_direction_histogram();
  expect(histogram.samples == 0, "old direction samples leave the five-minute histogram");
  analytics.reset_records();
  expect(!std::isfinite(analytics.records().temperature_max.value), "manual reset clears extrema");
}

void test_plausibility_and_offline() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000;
  FakeReading reading;
  reading.temperature = 61.0f;
  process(analytics, reading, 0, epoch);
  expect(analytics.plausibility_warning(), "out-of-range value raises a plausibility flag");
  expect(analytics.plausibility_issues().find("temperature") != std::string::npos, "plausibility issue names the field");
  expect(analytics.raw_sample_count() == 1.0f, "plausibility flags never discard measurements");
  BresserAnalytics::PlausibilityLimits limits;
  limits.temperature_max = 70.0f;
  analytics.set_plausibility_limits(limits);
  expect(!analytics.plausibility_warning(), "configured ranges can be adapted to the exact station model");

  BresserAnalytics link;
  link.tick(0, epoch);
  link.tick(45001, epoch + 45);
  expect(link.link_stale(), "startup link becomes diagnostically stale");
  expect(!link.link_offline(), "startup link is not yet sustained offline");
  link.tick(900001, epoch + 900);
  expect(link.link_offline(), "startup link becomes sustained offline after fifteen minutes");
}

void test_history_and_capacity() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000000 - (1700000000 % 300);
  for (uint32_t i = 0; i < 10; i++) {
    FakeReading reading;
    reading.temperature = 20.0f + i;
    reading.rain = 100.0f + 0.1f * i;
    process(analytics, reading, i * 12, epoch + i * 12);
    analytics.process_pressure(1000.0f + 0.1f * i, i * 12 * 1000, epoch + i * 12);
  }
  expect(analytics.raw_sample_count() == 10.0f, "raw history count");
  expect(analytics.aggregate_sample_count() == 1.0f, "five-minute aggregate count");
  const std::string aggregate = analytics.history_json(false);
  const std::string raw = analytics.history_json(true, 3);
  expect(aggregate.find("\"resolution\":\"5m\"") != std::string::npos, "aggregate JSON resolution");
  expect(aggregate.find("\"samples\":10") != std::string::npos, "aggregate JSON sample count");
  expect(raw.find("\"resolution\":\"raw\"") != std::string::npos, "raw JSON resolution");
  size_t time_fields = 0;
  size_t position = raw.find("\"samples\":[");
  expect(position != std::string::npos, "raw JSON contains a samples array");
  while (position != std::string::npos && (position = raw.find("\"time\":", position)) != std::string::npos) {
    time_fields++;
    position += 7;
  }
  expect(time_fields == 3, "raw JSON limit returns latest three samples");
  expect(raw.find(std::to_string(static_cast<uint64_t>(epoch + 108) * 1000ULL)) != std::string::npos,
         "raw JSON contains latest epoch timestamp");
  std::ofstream("/tmp/bresser-analytics-aggregate.json") << aggregate;
  std::ofstream("/tmp/bresser-analytics-raw.json") << raw;

  BresserAnalytics bounded;
  for (uint32_t i = 0; i < 730; i++) {
    FakeReading reading;
    process(bounded, reading, i * 12, epoch + i * 12);
  }
  expect(bounded.raw_sample_count() == 360.0f, "raw history remains bounded");
  expect(bounded.aggregate_sample_count() <= 288.0f, "aggregate history remains bounded");
  const std::string bounded_raw = bounded.history_json(true, 360);
  const std::string bounded_aggregate = bounded.history_json(false);
  expect(bounded_raw.find("\"resolution\":\"raw\"") != std::string::npos, "wrapped raw ring serializes");
  expect(bounded_aggregate.find("\"resolution\":\"5m\"") != std::string::npos, "wrapped aggregate ring serializes");
  std::ofstream("/tmp/bresser-analytics-bounded-raw.json") << bounded_raw;
  std::ofstream("/tmp/bresser-analytics-bounded-aggregate.json") << bounded_aggregate;
}


void test_high_frequency_pressure_updates() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000100;
  // BME68x publishing every 10 s with ±0.02 hPa jitter for 3 h.
  for (uint32_t i = 0; i <= 1080; i++) {
    const float jitter = (i % 2 == 0) ? 0.02f : -0.02f;
    analytics.process_pressure(1010.0f + 0.001f * i + jitter, i * 10 * 1000, epoch + i * 10);
  }
  analytics.tick(1080 * 10 * 1000, epoch + 10800);
  // 256-slot minute-spaced buffer covers ~4.26 h: tendency window (3 h) is satisfied.
  near(analytics.pressure_tendency(), 1.08f, 0.2f, "high-frequency pressure still yields a 3 h tendency");
  expect(std::isfinite(analytics.pressure_tendency()), "tendency is valid despite jitter");
}

void test_small_backward_sntp_jump_preserves_history() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000100;
  FakeReading reading;
  for (uint32_t i = 0; i < 6; i++) process(analytics, reading, i * 60, epoch + i * 60);  // buckets 0..1
  expect(analytics.aggregate_sample_count() == 2.0f, "two aggregates before clock step");
  // NTP steps the clock back into the previous 5-minute bucket.
  for (uint32_t i = 0; i < 2; i++) process(analytics, reading, 360 + i * 10, epoch + 240 + i * 10);
  expect(analytics.aggregate_sample_count() == 2.0f, "small backward NTP step keeps aggregate history");
  const std::string json = analytics.history_json(false);
  expect(json.find("\"samples\":3") != std::string::npos, "stepped-back samples reuse the latest aggregate bucket");
}

void test_single_dropped_rf_frame_keeps_rain_windows() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000100;
  FakeReading reading;
  reading.rain = 50.0f;
  process(analytics, reading, 0, epoch);
  for (uint32_t i = 1; i <= 310; i++) {
    const uint32_t t = (i == 150) ? i * 12 + 14 : i * 12;  // one 26 s gap at i=150
    reading.rain = 50.0f + 0.1f * (i % 100);
    if (i == 100 || i == 200 || i == 300) reading.rain = 50.0f;  // counter wraps stay monotonic-safe
    process(analytics, reading, t, epoch + t);
  }
  analytics.tick(310 * 12 * 1000, epoch + 3720);
  expect(std::isfinite(analytics.rain_total_1h()), "single dropped frame does not NaN the 1 h rain total");
  expect(std::isfinite(analytics.rain_rate_10m()), "single dropped frame does not NaN the 10 m rain rate");
}

void test_reset_records_clears_rain_event() {
  BresserAnalytics analytics;
  const uint32_t epoch = 1700000100;
  FakeReading reading;
  reading.rain = 10.0f;
  process(analytics, reading, 0, epoch);
  reading.rain = 10.3f;
  process(analytics, reading, 12, epoch + 12);
  expect(analytics.rain_event_total() > 0.0f, "rain event accumulates before reset");
  expect(analytics.rain_active(), "rain is active before reset");
  analytics.reset_records();
  near(analytics.rain_event_total(), 0.0f, 0.0001f, "reset clears rain event total");
  expect(!analytics.rain_active(), "reset clears rain active flag");
}


// ---------- forecasting & nowcasts ----------

static void feed_pressure_history(BresserAnalytics &a, uint32_t start_epoch, uint32_t minutes, float base_hpa, float slope_per_h) {
  for (uint32_t i = 0; i <= minutes; i++) {
    const uint32_t t_ms = i * 60 * 1000;
    a.process_pressure(base_hpa + slope_per_h * (i / 60.0f), t_ms, start_epoch + i * 60);
  }
  a.tick(minutes * 60 * 1000, start_epoch + minutes * 60);
}

static void feed_weather(BresserAnalytics &a, uint32_t start_epoch, uint32_t count, float temp, float humidity,
                         float wind_speed, float wind_dir, float rain_counter) {
  for (uint32_t i = 0; i < count; i++) {
    FakeReading reading;
    reading.temperature = temp;
    reading.humidity = humidity;
    reading.wind_speed = wind_speed;
    reading.wind_direction = wind_dir;
    reading.rain = rain_counter;
    process(a, reading, i * 12, start_epoch + i * 12);
  }
  a.tick(count * 12 * 1000, start_epoch + count * 12);
}

void test_forecast_calibrating() {
  BresserAnalytics a;
  expect(a.weather_forecast() == "Calibrating", "fresh device reports Calibrating");
  expect(a.forecast_source() == "Calibrating", "fresh device source is Calibrating");
  expect(std::isnan(a.forecast_code()), "forecast code is NAN while calibrating");
  // < 2.5 h of pressure history still calibrating
  feed_pressure_history(a, 1700000100, 120, 1010.0f, 0.0f);
  expect(a.weather_forecast() == "Calibrating", "under 2.5 h pressure history stays Calibrating");
  expect(std::isnan(a.forecast_code()), "code stays NAN under 2.5 h");
}

void test_barometric_deadband_and_hysteresis() {
  BresserAnalytics a;
  feed_pressure_history(a, 1700000100, 200, 1010.0f, 1.0f / 3.0f);  // +1.0 hPa/3h -> Steady tier
  const std::string first = a.weather_forecast();
  expect(a.forecast_source() == "Zambretti", "no cloud cover -> Zambretti fallback");
  // oscillate ±0.1 hPa across the boundary; forecast must not chatter
  for (uint32_t i = 0; i < 12; i++) {
    const float jitter = (i % 2 == 0) ? 0.1f : -0.1f;
    a.process_pressure(1010.0f + jitter, (200 + i * 5) * 60 * 1000, 1700000100 + (200 + i * 5) * 60);
    a.tick((200 + i * 5) * 60 * 1000, 1700000100 + (200 + i * 5) * 60);
    expect(a.weather_forecast() == first, "±0.1 hPa oscillation does not flip the forecast");
  }
}

void test_calm_wind_gating() {
  const uint32_t epoch = 1700000100;
  auto build = [&](float wind_speed, float wind_dir) {
    BresserAnalytics a;
    feed_pressure_history(a, epoch, 200, 1010.0f, 0.0f);
    // weather samples continue after the pressure history (monotonic clock)
    for (uint32_t i = 0; i < 20; i++) {
      FakeReading reading;
      reading.temperature = 10.0f;
      reading.humidity = 50.0f;
      reading.wind_speed = wind_speed;
      reading.wind_direction = wind_dir;
      reading.rain = 100.0f;
      process(a, reading, (200 * 60 + i * 12), epoch + 200 * 60 + i * 12);
    }
    a.tick((200 * 60 + 20 * 12) * 1000, epoch + 200 * 60 + 20 * 12);
    return a.forecast_code();
  };
  const float calm_south = build(0.0f, 180.0f);
  const float calm_north = build(0.0f, 0.0f);
  near(calm_south, calm_north, 0.0001f, "calm wind: parked vane has zero effect on Zambretti code");
  const float wind_north = build(3.0f, 0.0f);
  const float wind_south = build(3.0f, 180.0f);
  expect(std::fabs(wind_north - wind_south) >= 1.0f, "3 m/s N vs S shifts the Zambretti code");
}

void test_sager_and_zambretti_fallback() {
  BresserAnalytics a;
  const uint32_t epoch = 1700000100;
  feed_pressure_history(a, epoch, 200, 1000.0f, -1.0f);  // falling: Sager and Zambretti disagree here
  a.process_cloud_cover(90.0f, 200 * 60 * 1000, epoch + 200 * 60);
  expect(a.forecast_source() == "Sager", "fresh cloud cover activates Sager");
  expect(!a.cloud_cover_stale(), "cloud cover fresh right after sample");
  // advance past the 90-minute cloud staleness window; pressure keeps flowing (live device)
  for (uint32_t m = 201; m <= 291; m++) {
    a.process_pressure(1000.0f - 1.0f * (m / 60.0f), m * 60 * 1000, epoch + m * 60);
  }
  a.tick(291 * 60 * 1000, epoch + 291 * 60);
  expect(a.cloud_cover_stale(), "cloud cover stale after 90 min");
  expect(std::isnan(a.cloud_cover()), "cloud_cover() NAN when stale");
  expect(a.forecast_source() == "Zambretti", "stale cloud cover falls back to Zambretti");
  expect(a.weather_forecast() != "Calibrating", "forecast still available via fallback");
}

void test_fog_risk() {
  const uint32_t epoch = 1700000100;
  {
    BresserAnalytics a;
    feed_weather(a, epoch, 10, 10.0f, 100.0f, 1.0f, 0.0f, 50.0f);  // spread ~0, calm, flat
    a.tick(10 * 12 * 1000, epoch + 120);
    expect(a.fog_risk(), "fog risk with low spread, calm wind, flat temperature");
  }
  {
    BresserAnalytics a;
    feed_weather(a, epoch, 10, 10.0f, 100.0f, 3.0f, 0.0f, 50.0f);  // wind >= 3.0 suppresses
    a.tick(10 * 12 * 1000, epoch + 120);
    expect(!a.fog_risk(), "wind >= 3.0 m/s suppresses fog risk");
  }
  {
    BresserAnalytics a;
    feed_weather(a, epoch, 5, 10.0f, 100.0f, 1.0f, 0.0f, 50.0f);
    FakeReading rain;
    rain.temperature = 10.0f; rain.humidity = 100.0f; rain.wind_speed = 1.0f; rain.rain = 50.3f;
    process(a, rain, 60, epoch + 60);
    a.tick(60 * 1000, epoch + 60);
    expect(a.rain_active(), "rain active after counter increases");
    expect(!a.fog_risk(), "rain_active suppresses fog risk");
  }
}

void test_frost_risk() {
  const uint32_t epoch = 1700000100;
  auto build = [&](float cloud) {
    BresserAnalytics a;
    // 1 °C/h cooling: 5 readings over 60 min from 5.0 down to 4.0
    for (uint32_t i = 0; i < 5; i++) {
      FakeReading reading;
      reading.temperature = 5.0f - 0.25f * i;
      reading.humidity = 76.0f;  // dew point ~0.5 °C at 4 °C
      reading.wind_speed = 1.0f;
      reading.wind_direction = 0.0f;
      reading.rain = 50.0f;
      process(a, reading, i * 15 * 60, epoch + i * 15 * 60);
    }
    a.process_cloud_cover(cloud, 4 * 15 * 60 * 1000, epoch + 900);
    a.tick(4 * 15 * 60 * 1000, epoch + 900);
    return a.frost_risk();
  };
  expect(build(15.0f), "frost risk with 4 °C, dp 0.5, calm, -1 °C/h, 15% cloud");
  expect(!build(80.0f), "overcast 80% suppresses radiation frost");
}

int main() {
  test_wind_statistics();
  test_wind_lull();
  test_rain_rate_event_and_reset();
  test_link_statistics();
  test_moisture_metrics();
  test_transmitter_change_status();
  test_rain_quantization_and_reconciliation();
  test_pressure_and_storm_watch();
  test_pressure_offset_and_feels_like();
  test_rain_windows_and_reset_total();
  test_records_and_wind_histogram();
  test_plausibility_and_offline();
  test_history_and_capacity();
  test_high_frequency_pressure_updates();
  test_small_backward_sntp_jump_preserves_history();
  test_single_dropped_rf_frame_keeps_rain_windows();
  test_reset_records_clears_rain_event();
  test_forecast_calibrating();
  test_barometric_deadband_and_hysteresis();
  test_calm_wind_gating();
  test_sager_and_zambretti_fallback();
  test_fog_risk();
  test_frost_risk();
  if (failures != 0) {
    std::cerr << failures << " analytics test(s) failed\n";
    return 1;
  }
  std::cout << "All Bresser analytics tests passed\n";
  return 0;
}
