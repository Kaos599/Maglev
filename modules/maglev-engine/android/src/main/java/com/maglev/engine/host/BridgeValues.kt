package com.maglev.engine.host

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap

/**
 * The values that cross the React Native bridge, converted between JS shapes (ReadableMap,
 * ReadableArray) and the Kotlin ones the engine code works with (Map, List).
 *
 * React Native's promise takes only bridge values: a Kotlin Map, List or Long resolved as it is
 * fails at runtime. Every answer goes through [toJsValue] first.
 */

/** A JS object as a Kotlin map. Null becomes an empty map; nested objects and arrays are converted. */
internal fun ReadableMap?.toKotlinMap(): Map<String, Any?> = this?.toHashMap() ?: emptyMap()

/** A JS array as a Kotlin list. Nested objects are maps and nested arrays are lists. */
internal fun ReadableArray?.toKotlinList(): List<Any?> = this?.toArrayList() ?: emptyList()

internal fun ReadableArray?.toMapList(): List<Map<String, Any?>> =
    toKotlinList().map { (it as? Map<*, *>)?.entries?.associate { e -> e.key.toString() to e.value } ?: emptyMap() }

internal fun ReadableArray?.toStringList(): List<String> = toKotlinList().mapNotNull { it as? String }

internal fun ReadableArray?.toIntList(): List<Int> = toKotlinList().mapNotNull { (it as? Number)?.toInt() }

internal fun ReadableMap?.toStringMap(): Map<String, String> =
    toKotlinMap().mapNotNull { (k, v) -> (v as? String)?.let { k to it } }.toMap()

/** A Kotlin answer as the JS value a promise or an event payload can carry. */
internal fun toJsValue(value: Any?): Any? = when (value) {
    null -> null
    is WritableMap, is WritableArray -> value
    is Map<*, *> -> Arguments.makeNativeMap(value.entries.associate { it.key.toString() to toJsValue(it.value) })
    is List<*> -> Arguments.makeNativeArray(value.map { toJsValue(it) })
    // JS numbers are doubles; a Long in a list is refused by Arguments.makeNativeArray.
    is Long -> value.toDouble()
    is Float -> value.toDouble()
    else -> value
}

/**
 * Expo's Promise had `resolve(Any?)`, so the ported call sites still resolve Kotlin maps and
 * lists. This keeps that shape over React Native's promise, converting the answer first.
 */
class JsPromise(private val promise: Promise) {
    fun resolve(value: Any?) {
        promise.resolve(toJsValue(value))
    }

    fun reject(code: String, message: String, cause: Throwable?) {
        promise.reject(code, message, cause)
    }
}

/** Sends a module event to JS listeners; the same RCTDeviceEventEmitter path Expo's sendEvent used. */
internal fun ReactApplicationContext.emitJsEvent(name: String, body: Map<String, Any?>) {
    if (!hasActiveReactInstance()) return
    emitDeviceEvent(name, Arguments.makeNativeMap(body.mapValues { toJsValue(it.value) }))
}
