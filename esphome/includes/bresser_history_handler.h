#pragma once

#include <algorithm>
#include <cstdlib>
#include <string>

#include "bresser_analytics.h"
#include "esphome/components/web_server_base/web_server_base.h"

class BresserHistoryHandler : public AsyncWebHandler {
 public:
  void set_analytics(BresserAnalytics *analytics) { analytics_ = analytics; }
  void set_prefs(std::string *prefs) { prefs_ = prefs; }

  bool register_handler() {
    if (registered_) return true;
    if (analytics_ == nullptr) return false;
    auto *base = esphome::web_server_base::global_web_server_base;
    if (base == nullptr) return false;
    base->add_handler(this);
    registered_ = true;
    return true;
  }

  bool canHandle(AsyncWebServerRequest *request) const override {
    if (request->method() == HTTP_GET && url_is(request, "/api/bresser/history")) return true;
    if (request->method() == HTTP_GET || request->method() == HTTP_POST) {
      if (url_is(request, "/api/bresser/prefs")) return true;
    }
    return false;
  }

  void handleBody(AsyncWebServerRequest *request, uint8_t *data, size_t len, size_t index, size_t total) override {
    if (request->method() == HTTP_POST && url_is(request, "/api/bresser/prefs")) {
      if (index == 0) body_.clear();
      if (body_.size() + len < 8192) body_.append(reinterpret_cast<const char *>(data), len);
    }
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
      if (prefs_ == nullptr || body_.empty() || body_.front() != '{') {
        request->send(400, "application/json", "{\"error\":\"invalid prefs payload\"}");
        body_.clear();
        return;
      }
      *prefs_ = body_;
      body_.clear();
      request->send(200, "application/json", "{\"ok\":true}");
      return;
    }
    const std::string current = prefs_ != nullptr ? *prefs_ : std::string("{}");
    request->send(200, "application/json", current.empty() ? "{}" : current.c_str());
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
    limit = std::min(limit, raw ? static_cast<size_t>(360) : BresserAnalytics::AGGREGATE_CAPACITY);

    AsyncResponseStream *response = request->beginResponseStream("application/json");
    response->addHeader("Cache-Control", "no-store");
    analytics_->write_history_json(raw, limit, [response](const std::string &chunk) {
      response->print(chunk.c_str());
    });
    request->send(response);
  }

 private:
  BresserAnalytics *analytics_{nullptr};
  std::string *prefs_{nullptr};
  std::string body_;
  bool registered_{false};
};

inline BresserHistoryHandler bresser_history_handler;
