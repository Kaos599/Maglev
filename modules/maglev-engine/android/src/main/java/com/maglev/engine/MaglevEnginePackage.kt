package com.maglev.engine

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import com.maglev.engine.browser.MaglevBrowserViewManager
import com.maglev.engine.debug.MaglevDebugModule
import com.maglev.engine.share.MaglevQuickShareModule
import com.maglev.engine.watch.MaglevWatchModule

/**
 * Registers the engine's native modules and the browser view manager with React Native.
 *
 * React Native's autolinking finds this class because it is a `ReactPackage` in a
 * `*Package.kt` file, so MainApplication's PackageList carries it with no hand edit.
 */
class MaglevEnginePackage : BaseReactPackage() {
    override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = when (name) {
        MaglevEngineModule.NAME -> MaglevEngineModule(reactContext)
        "MaglevDebug" -> MaglevDebugModule(reactContext)
        "MaglevQuickShare" -> MaglevQuickShareModule(reactContext)
        "MaglevWatch" -> MaglevWatchModule(reactContext)
        else -> null
    }

    override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {
        listOf(
            ReactModuleInfo(MaglevEngineModule.NAME, MaglevEngineModule::class.java.name, false, false, false, false),
            ReactModuleInfo("MaglevDebug", MaglevDebugModule::class.java.name, false, false, false, false),
            ReactModuleInfo("MaglevQuickShare", MaglevQuickShareModule::class.java.name, false, false, false, false),
            ReactModuleInfo("MaglevWatch", MaglevWatchModule::class.java.name, false, false, false, false),
        ).associateBy { it.name }
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        listOf(MaglevBrowserViewManager())
}
