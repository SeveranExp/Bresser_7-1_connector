#pragma once

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <mutex>
#include <string>

#include "bresser_analytics.h"
#include "esphome/core/log.h"
#include "esphome/components/web_server_base/web_server_base.h"

#ifdef USE_ESP32
#include <nvs.h>
#include <nvs_flash.h>
#endif

class BresserHistoryHandler : public AsyncWebHandler {
 public:
  static constexpr size_t PREFS_MAX_BYTES = 2048;
  void set_analytics(BresserAnalytics *analytics) { analytics_ = analytics; }

  bool register_handler() {
    if (registered_) return true;
    if (analytics_ == nullptr) return false;
    auto *base = esphome::web_server_base::global_web_server_base;
    if (base == nullptr) return false;
    base->add_handler(this);
    registered_ = true;
    return true;
  }

  // Called once from on_boot: load persisted dashboard prefs from NVS.
  void load_prefs() {
#ifdef USE_ESP32
    std::lock_guard<std::mutex> lock(prefs_mutex_);
    nvs_handle_t handle;
    if (nvs_open("bresser_ui", NVS_READONLY, &handle) != ESP_OK) return;
    size_t length = 0;
    // nvs_get_str reports the length including the NUL terminator.
    if (nvs_get_str(handle, "prefs", nullptr, &length) == ESP_OK && length > 1 && length <= PREFS_MAX_BYTES + 1) {
      std::string value(length, '\0');
      if (nvs_get_str(handle, "prefs", value.data(), &length) == ESP_OK) {
        value.resize(length > 0 ? length - 1 : 0);
        prefs_json_ = value;
      }
    }
    nvs_close(handle);
#endif
  }

  // Called from a 60 s interval: flush dirty prefs to NVS outside the lock.
  void flush_prefs() {
#ifdef USE_ESP32
    std::string pending;
    {
      std::lock_guard<std::mutex> lock(prefs_mutex_);
      if (!prefs_dirty_) return;
      pending = prefs_json_;
      prefs_dirty_ = false;
    }
    nvs_handle_t handle;
    if (nvs_open("bresser_ui", NVS_READWRITE, &handle) != ESP_OK) {
      std::lock_guard<std::mutex> lock(prefs_mutex_);
      prefs_dirty_ = true;
      return;
    }
    const esp_err_t set_result = nvs_set_str(handle, "prefs", pending.c_str());
    const esp_err_t commit_result = nvs_commit(handle);
    nvs_close(handle);
    if (set_result != ESP_OK || commit_result != ESP_OK) {
      ESP_LOGW("bresser_history", "NVS prefs write failed (set=%d commit=%d)", set_result, commit_result);
      std::lock_guard<std::mutex> lock(prefs_mutex_);
      prefs_dirty_ = true;
    }
#endif
  }

  bool canHandle(AsyncWebServerRequest *request) const override {
    if (request->method() == HTTP_GET && url_is(request, "/api/bresser/history")) return true;
    if (request->method() == HTTP_GET || request->method() == HTTP_POST) {
      if (url_is(request, "/api/bresser/prefs")) return true;
    }
    return false;
  }

  void handleBody(AsyncWebServerRequest *request, uint8_t *data, size_t len, size_t index, size_t total) override {
    if (request->method() != HTTP_POST || !url_is(request, "/api/bresser/prefs")) return;
    std::lock_guard<std::mutex> lock(prefs_mutex_);
    if (index == 0) {
      body_.clear();
      active_post_ = request;
      body_overflow_ = false;
    }
    if (active_post_ != request) return;
    if (total > PREFS_MAX_BYTES || body_.size() + len > PREFS_MAX_BYTES) {
      body_overflow_ = true;
      return;
    }
    body_.append(reinterpret_cast<const char *>(data), len);
  }

  void handleRequest(AsyncWebServerRequest *request) override {
    if (url_is(request, "/api/bresser/prefs")) {
      handle_prefs(request);
      return;
    }
    handle_history(request);
  }

  bool isRequestHandlerTrivial() const override { return false; }

 private:

  static bool url_is(AsyncWebServerRequest *request, const char *path) {
#ifdef USE_ESP32
    char url_buffer[AsyncWebServerRequest::URL_BUF_SIZE];
    return request->url_to(url_buffer) == path;
#else
    return request->url() == path;
#endif
  }

  void handle_prefs(AsyncWebServerRequest *request) {
    if (request->method() == HTTP_POST) {
      std::string payload;
      bool overflow = false;
      bool stale = false;
      {
        std::lock_guard<std::mutex> lock(prefs_mutex_);
        overflow = body_overflow_;
        stale = active_post_ != request;
        if (!stale && !overflow) payload = body_;
        if (!stale) {
          body_.clear();
          active_post_ = nullptr;
          body_overflow_ = false;
        }
      }
      if (stale) {
        request->send(409, "application/json", "{\"error\":\"superseded request\"}");
        return;
      }
      if (overflow) {
        request->send(413, "application/json", "{\"error\":\"prefs payload too large\"}");
        return;
      }
      while (!payload.empty() && (payload.back() == ' ' || payload.back() == '\n' || payload.back() == '\r' || payload.back() == '\t')) payload.pop_back();
      if (payload.size() < 2 || payload.front() != '{' || payload.back() != '}') {
        request->send(400, "application/json", "{\"error\":\"invalid prefs payload\"}");
        return;
      }
      {
        std::lock_guard<std::mutex> lock(prefs_mutex_);
        prefs_json_ = payload;
        prefs_dirty_ = true;
      }
      request->send(200, "application/json", "{\"ok\":true}");
      return;
    }
    std::string current;
    {
      std::lock_guard<std::mutex> lock(prefs_mutex_);
      current = prefs_json_;
    }
    if (current.empty()) current = "{}";
    AsyncWebServerResponse *response = request->beginResponse(200, "application/json", current);
    response->addHeader("Cache-Control", "no-store");
    request->send(response);
  }

  void handle_history(AsyncWebServerRequest *request) {
    if (analytics_ == nullptr) {
      request->send(503, "application/json", "{\"error\":\"analytics unavailable\"}");
      return;
    }
    const bool raw = request->hasParam("resolution") && request->arg("resolution") == "raw";
    size_t limit = raw ? 180 : BresserAnalytics::AGGREGATE_CAPACITY;
    if (request->hasParam("limit")) {
      const long requested = std::strtol(request->arg("limit").c_str(), nullptr, 10);
      if (requested > 0) limit = static_cast<size_t>(requested);
    }
    limit = std::min(limit, raw ? BresserAnalytics::RAW_CAPACITY : BresserAnalytics::AGGREGATE_CAPACITY);

    AsyncResponseStream *response = request->beginResponseStream("application/json");
    response->addHeader("Cache-Control", "no-store");
    analytics_->write_history_json(raw, limit, [response](const std::string &chunk) {
      response->print(chunk.c_str());
    });
    request->send(response);
  }

  BresserAnalytics *analytics_{nullptr};
  std::mutex prefs_mutex_;
  std::string prefs_json_;
  bool prefs_dirty_{false};
  std::string body_;
  AsyncWebServerRequest *active_post_{nullptr};
  bool body_overflow_{false};
  bool registered_{false};
};

inline BresserHistoryHandler bresser_history_handler;
