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
  size_t position = 0;
  while ((position = raw.find("\"time\":", position)) != std::string::npos) {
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
  expect(bounded.raw_sample_count() == 720.0f, "raw history remains bounded");
  expect(bounded.aggregate_sample_count() <= 288.0f, "aggregate history remains bounded");
  const std::string bounded_raw = bounded.history_json(true, 360);
  const std::string bounded_aggregate = bounded.history_json(false);
  expect(bounded_raw.find("\"resolution\":\"raw\"") != std::string::npos, "wrapped raw ring serializes");
  expect(bounded_aggregate.find("\"resolution\":\"5m\"") != std::string::npos, "wrapped aggregate ring serializes");
  std::ofstream("/tmp/bresser-analytics-bounded-raw.json") << bounded_raw;
  std::ofstream("/tmp/bresser-analytics-bounded-aggregate.json") << bounded_aggregate;
}

int main() {
  test_wind_statistics();
  test_wind_lull();
  test_rain_rate_event_and_reset();
  test_link_statistics();
  test_pressure_and_storm_watch();
  test_history_and_capacity();
  if (failures != 0) {
    std::cerr << failures << " analytics test(s) failed\n";
    return 1;
  }
  std::cout << "All Bresser analytics tests passed\n";
  return 0;
}
