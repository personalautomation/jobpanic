// tg-bridge: the only way JobPanic talks to Telegram. A thin pipe to TDLib (Telegram's own library, libtdjson) that
// lets through only the requests below: login, reading, and one kind of message (a document with a caption: the
// application), and the "read" mark in the chat of Hirify's bot only (its alerts are the queue of vacancies: a vacancy
// gone through is marked read there; the user's decision, 2026-12-02). Everything else (other messages, edits,
// deletions, forwards, "read" marks in any other chat, joining chats...) is refused here, whatever the companion asks.
//
// Protocol: one JSON request per line on stdin, written by the companion as
//   {"@type":"<method>","@extra":"<id>", ...}
// (the method's type first, then its id: the companion's JSON.stringify keeps that order). Every answer and update of
// TDLib is a line on stdout. A refused request gets {"@type":"error","code":403,"message":"tg-bridge refused: ...",
// "@extra":"<id>"}. EOF on stdin closes TDLib and the bridge.
//
// What is checked, so that nothing else can be smuggled through: the first "@type" is an allowed method; every other
// "@type" in the line is an allowed object; no \u escape anywhere (it could spell "@type" in a way not seen here);
// "@type" is always followed by ":" and a string at once.
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <td/telegram/td_json_client.h>

static const char *METHODS[] = {
    // login
    "getAuthorizationState", "setTdlibParameters", "setAuthenticationPhoneNumber", "checkAuthenticationCode",
    "checkAuthenticationPassword", "logOut", "close",
    // reading (never openChat, and viewMessages only as VIEW below: the other side sees no "read" marks)
    "getMe", "getUser", "loadChats", "getChats", "getChat", "getChatHistory", "getMessage", "searchPublicChat",
    "getSupergroup", "getBasicGroup",
    // the one write: the application, a document with a caption (inputMessageDocument is the only content allowed)
    "sendMessage", NULL};

static const char *OBJECTS[] = {"chatListMain", "chatListArchive", "phoneNumberAuthenticationSettings", "inputMessageDocument",
                                "inputDocument", "inputFileLocal", "formattedText", "textEntity",
                                "textEntityTypeTextUrl", NULL};

// @hirifyme_bot: the id of a private chat is the user id of the other side, which never changes.
#define HIRIFY_BOT_CHAT "7132934089"

/** The one viewMessages let through: exactly this shape (an id of the companion's own), in the bot's chat, message ids only. */
static int hirify_view(const char *extra, size_t extra_len) {
  if (!extra_len || extra_len > 64) return 0;
  for (size_t i = 0; i < extra_len; i++) {
    char c = extra[i];
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-')) return 0;
  }
  const char *after_extra = extra + extra_len;
  static const char HEAD[] = "\",\"chat_id\":" HIRIFY_BOT_CHAT ",\"message_ids\":[";
  static const char TAIL[] = "],\"force_read\":true}";
  if (strncmp(after_extra, HEAD, sizeof HEAD - 1) != 0) return 0;
  const char *p = after_extra + sizeof HEAD - 1;
  if (*p < '0' || *p > '9') return 0;
  while ((*p >= '0' && *p <= '9') || (*p == ',' && p[1] >= '0' && p[1] <= '9')) p++;
  return strcmp(p, TAIL) == 0;
}

static int listed(const char *name, size_t len, const char **list) {
  for (int i = 0; list[i]; i++)
    if (strlen(list[i]) == len && strncmp(list[i], name, len) == 0) return 1;
  return 0;
}

static pthread_mutex_t out = PTHREAD_MUTEX_INITIALIZER;

static void say(const char *line) {
  pthread_mutex_lock(&out);
  fputs(line, stdout);
  fputc('\n', stdout);
  fflush(stdout);
  pthread_mutex_unlock(&out);
}

static void refuse(const char *extra, size_t extra_len, const char *why) {
  char buf[512];
  // The id is the companion's own (letters, digits, '-'), copied only when it is one.
  for (size_t i = 0; i < extra_len; i++) {
    char c = extra[i];
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-')) {
      extra_len = 0;
      break;
    }
  }
  if (extra_len > 64) extra_len = 0;
  snprintf(buf, sizeof buf, "{\"@type\":\"error\",\"code\":403,\"message\":\"tg-bridge refused: %s\",\"@extra\":\"%.*s\"}",
           why, (int)extra_len, extra);
  say(buf);
}

/** Returns NULL when the line may go to TDLib, else why not (and the id of the request). */
static const char *check(const char *line, const char **extra, size_t *extra_len) {
  static const char HEAD[] = "{\"@type\":\"";
  static const char TAG[] = "\"@type\"";
  *extra = "";
  *extra_len = 0;
  if (strncmp(line, HEAD, sizeof HEAD - 1) != 0) return "the line must start with its @type";
  const char *name = line + sizeof HEAD - 1;
  const char *end = strchr(name, '"');
  if (!end) return "bad @type";
  const char *ex = end + 1;
  static const char EXTRA[] = ",\"@extra\":\"";
  if (strncmp(ex, EXTRA, sizeof EXTRA - 1) == 0) {
    *extra = ex + sizeof EXTRA - 1;
    const char *q = strchr(*extra, '"');
    *extra_len = q ? (size_t)(q - *extra) : 0;
  }
  static const char VIEW[] = "viewMessages";
  if ((size_t)(end - name) == sizeof VIEW - 1 && strncmp(name, VIEW, sizeof VIEW - 1) == 0)
    return hirify_view(*extra, *extra_len) ? NULL : "viewMessages only in the chat of Hirify's bot";
  if (!listed(name, (size_t)(end - name), METHODS)) return "this method is not allowed";
  // A \u escape could hide a name from the checks below; an escaped backslash (\\) followed by u is no escape.
  for (const char *p = line; *p; p++)
    if (*p == '\\') {
      if (p[1] == 'u') return "\\u escapes are not allowed";
      if (p[1]) p++; // the escaped character, a backslash too, is skipped
    }
  for (const char *p = strstr(end, TAG); p; p = strstr(p + 1, TAG)) {
    const char *v = p + sizeof TAG - 1;
    if (strncmp(v, ":\"", 2) != 0) return "@type must be followed by :\"";
    v += 2;
    const char *e = strchr(v, '"');
    if (!e || !listed(v, (size_t)(e - v), OBJECTS)) return "this object is not allowed";
  }
  return NULL;
}

static int client;

static void *reader(void *arg) {
  (void)arg;
  size_t cap = 0;
  char *line = NULL;
  ssize_t n;
  while ((n = getline(&line, &cap, stdin)) != -1) {
    while (n > 0 && (line[n - 1] == '\n' || line[n - 1] == '\r')) line[--n] = 0;
    if (!n) continue;
    const char *extra;
    size_t extra_len;
    const char *why = check(line, &extra, &extra_len);
    if (why) refuse(extra, extra_len, why);
    else td_send(client, line);
  }
  free(line);
  td_send(client, "{\"@type\":\"close\"}");
  return NULL;
}

int main(void) {
  td_execute("{\"@type\":\"setLogVerbosityLevel\",\"new_verbosity_level\":1}");
  client = td_create_client_id();
  // The first request starts the client; its updates (the authorization state) follow.
  td_send(client, "{\"@type\":\"getOption\",\"name\":\"version\"}");
  pthread_t t;
  if (pthread_create(&t, NULL, reader, NULL) != 0) return 1;
  for (;;) {
    const char *r = td_receive(1.0);
    if (!r) continue;
    say(r);
    if (strstr(r, "\"authorizationStateClosed\"")) break;
  }
  return 0;
}
