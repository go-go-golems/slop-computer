// Loaded only by Electron main. Node-API keeps the binding independent of V8.
#include <node_api.h>
#include <stdlib.h>

extern int slop_publish(const char *bytes, size_t length);

static napi_value publish(napi_env env, napi_callback_info info) {
    size_t argc = 1, length;
    napi_value arg;
    if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok ||
        argc != 1 || napi_get_value_string_utf8(env, arg, NULL, 0, &length) != napi_ok) {
        napi_throw_type_error(env, NULL, "expected widget catalog JSON");
        return NULL;
    }
    char *buffer = malloc(length + 1);
    int ok = buffer &&
        napi_get_value_string_utf8(env, arg, buffer, length + 1, &length) == napi_ok &&
        slop_publish(buffer, length);
    free(buffer);
    if (!ok) napi_throw_error(env, NULL, "could not write widget catalog in App Group");
    return NULL;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "publish", NAPI_AUTO_LENGTH, publish, NULL, &fn) != napi_ok ||
        napi_set_named_property(env, exports, "publish", fn) != napi_ok) return NULL;
    return exports;
}
