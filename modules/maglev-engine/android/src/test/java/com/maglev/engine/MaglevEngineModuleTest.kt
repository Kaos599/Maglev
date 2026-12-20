package com.maglev.engine

import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.Dynamic
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.maglev.engine.debug.MaglevDebugModule
import com.maglev.engine.share.MaglevQuickShareModule
import com.maglev.engine.watch.MaglevWatchModule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The host's method surface, checked without an Android runtime. React Native's TurboModule
 * interop reads these methods by reflection and refuses the whole module at app start when one
 * breaks its rules (an async method that returns a value, a sync method that returns nothing,
 * a parameter the bridge cannot pass), so the rules are checked here first.
 */
class MaglevEngineModuleTest {
    private val modules: List<Class<out NativeModule>> = listOf(
        MaglevEngineModule::class.java,
        MaglevDebugModule::class.java,
        MaglevQuickShareModule::class.java,
        MaglevWatchModule::class.java,
    )

    private fun methodsOf(module: Class<out NativeModule>) =
        module.declaredMethods.filter { it.isAnnotationPresent(ReactMethod::class.java) }

    private val bridgeParams = setOf(
        Boolean::class.javaPrimitiveType, Boolean::class.javaObjectType,
        Int::class.javaPrimitiveType, Int::class.javaObjectType,
        Double::class.javaPrimitiveType, Double::class.javaObjectType,
        Float::class.javaPrimitiveType, Float::class.javaObjectType,
        String::class.java, Callback::class.java, Promise::class.java,
        ReadableMap::class.java, ReadableArray::class.java, Dynamic::class.java,
    )

    private val syncReturns = setOf(
        Boolean::class.javaPrimitiveType, Boolean::class.javaObjectType,
        Int::class.javaPrimitiveType, Int::class.javaObjectType,
        Double::class.javaPrimitiveType, Double::class.javaObjectType,
        Float::class.javaPrimitiveType, Float::class.javaObjectType,
        String::class.java, WritableMap::class.java, WritableArray::class.java, Map::class.java,
    )

    @Test
    fun `every bridge method has a unique name`() {
        for (module in modules) {
            val names = methodsOf(module).map { it.name }
            assertEquals("${module.simpleName}: duplicate bridge method", names.toSet().size, names.size)
        }
    }

    @Test
    fun `every parameter is a bridge type`() {
        for (module in modules) {
            for (method in methodsOf(module)) {
                for (param in method.parameterTypes) {
                    assertTrue("${module.simpleName}.${method.name}: unsupported parameter ${param.name}", param in bridgeParams)
                }
            }
        }
    }

    @Test
    fun `a promise is the last parameter only`() {
        for (module in modules) {
            for (method in methodsOf(module)) {
                val params = method.parameterTypes
                params.forEachIndexed { i, param ->
                    if (param == Promise::class.java) {
                        assertEquals("${module.simpleName}.${method.name}: promise must be last", params.size - 1, i)
                    }
                }
            }
        }
    }

    @Test
    fun `asynchronous methods return nothing`() {
        for (module in modules) {
            for (method in methodsOf(module)) {
                if (!method.getAnnotation(ReactMethod::class.java)!!.isBlockingSynchronousMethod) {
                    assertEquals("${module.simpleName}.${method.name}: async method must return void", Void.TYPE, method.returnType)
                }
            }
        }
    }

    @Test
    fun `synchronous methods return a bridge value`() {
        for (module in modules) {
            for (method in methodsOf(module)) {
                if (method.getAnnotation(ReactMethod::class.java)!!.isBlockingSynchronousMethod) {
                    assertTrue("${module.simpleName}.${method.name}: unsupported sync return ${method.returnType.name}", method.returnType in syncReturns)
                }
            }
        }
    }

    @Test
    fun `the engine and the platform host are both on the surface`() {
        val names = methodsOf(MaglevEngineModule::class.java).map { it.name }.toSet()
        for (name in listOf(
            "init", "listTorrents", "browserCommand", "setNetworkObserving",
            "clipboardGet", "sqliteAll", "streamFetchStart", "debridAccounts", "videoWorkResume",
        )) {
            assertTrue("$name missing", name in names)
        }
        assertEquals("MaglevEngine", MaglevEngineModule.NAME)
    }
}
