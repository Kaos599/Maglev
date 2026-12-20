package com.maglev.engine.browser

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.RCTEventEmitter

/**
 * Hosts [MaglevBrowserView] for React Native: creates it, forwards its props, exports its events
 * and drops it when the tab closes. The view's commands run through MaglevEngineModule's
 * `browserCommand`, because a ViewManager command cannot carry the promise the commands return.
 */
class MaglevBrowserViewManager : SimpleViewManager<MaglevBrowserView>() {
    override fun getName(): String = "MaglevBrowser"

    override fun createViewInstance(reactContext: ThemedReactContext): MaglevBrowserView =
        MaglevBrowserView(reactContext).also { view ->
            view.eventSink = { name, body ->
                val dispatch: () -> Unit = {
                    UIManagerHelper.getEventDispatcherForReactTag(reactContext, view.id)
                        ?.dispatchEvent(MaglevBrowserEvent(UIManagerHelper.getSurfaceId(view), view.id, name, Arguments.makeNativeMap(body)))
                }
                if (UiThreadUtil.isOnUiThread()) dispatch() else UiThreadUtil.runOnUiThread(dispatch)
            }
        }

    override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
        MaglevBrowserView.EVENT_NAMES.associateWith { mapOf("registrationName" to it) as Any }.toMutableMap()

    // The view takes every prop of one update together: it loads the url only after the others are set.
    override fun onAfterUpdateTransaction(view: MaglevBrowserView) {
        super.onAfterUpdateTransaction(view)
        view.applyProps()
    }

    override fun onDropViewInstance(view: MaglevBrowserView) {
        super.onDropViewInstance(view)
        view.destroyBrowser()
    }

    @ReactProp(name = "url")
    fun setUrl(view: MaglevBrowserView, value: String) = view.setUrl(value)

    @ReactProp(name = "urlSource")
    fun setUrlSource(view: MaglevBrowserView, value: String) = view.setUrlSource(value)

    @ReactProp(name = "referrer")
    fun setReferrer(view: MaglevBrowserView, value: String?) = view.setReferrer(value)

    @ReactProp(name = "tabId")
    fun setTabId(view: MaglevBrowserView, value: String) = view.setTabId(value)

    @ReactProp(name = "adBlock")
    fun setAdBlock(view: MaglevBrowserView, value: Boolean) = view.setAdBlock(value)

    @ReactProp(name = "allowAdsHosts")
    fun setAllowAdsHosts(view: MaglevBrowserView, value: ReadableArray) = view.setAllowAdsHosts(toStringList(value))

    @ReactProp(name = "desktopMode")
    fun setDesktopMode(view: MaglevBrowserView, value: Boolean) = view.setDesktopMode(value)

    @ReactProp(name = "active")
    fun setActive(view: MaglevBrowserView, value: Boolean) = view.setActive(value)

    @ReactProp(name = "popupPolicy")
    fun setPopupPolicy(view: MaglevBrowserView, value: String) = view.setPopupPolicy(value)

    @ReactProp(name = "popupAllowHosts")
    fun setPopupAllowHosts(view: MaglevBrowserView, value: ReadableArray) = view.setPopupAllowHosts(toStringList(value))

    @ReactProp(name = "popupBlockHosts")
    fun setPopupBlockHosts(view: MaglevBrowserView, value: ReadableArray) = view.setPopupBlockHosts(toStringList(value))

    @ReactProp(name = "redirectBlockHosts")
    fun setRedirectBlockHosts(view: MaglevBrowserView, value: ReadableArray) = view.setRedirectBlockHosts(toStringList(value))

    @ReactProp(name = "redirectAllowPairs")
    fun setRedirectAllowPairs(view: MaglevBrowserView, value: ReadableArray) {
        view.setRedirectAllowPairs(
            (0 until value.size()).map { i ->
                val pair = value.getArray(i) ?: return@map emptyList()
                (0 until pair.size()).mapNotNull { j -> pair.getString(j) }
            },
        )
    }

    @ReactProp(name = "textZoom")
    fun setTextZoom(view: MaglevBrowserView, value: Int) = view.setTextZoom(value)

    @ReactProp(name = "privateMode")
    fun setPrivateMode(view: MaglevBrowserView, value: Boolean) = view.setPrivateMode(value)

    @ReactProp(name = "pullToRefresh")
    fun setPullToRefresh(view: MaglevBrowserView, value: Boolean) = view.setPullToRefresh(value)

    @ReactProp(name = "blockThirdPartyCookies")
    fun setBlockThirdPartyCookies(view: MaglevBrowserView, value: Boolean) = view.setBlockThirdPartyCookies(value)

    @ReactProp(name = "httpsFirst")
    fun setHttpsFirst(view: MaglevBrowserView, value: Boolean) = view.setHttpsFirst(value)

    @ReactProp(name = "globalPrivacyControl")
    fun setGlobalPrivacyControl(view: MaglevBrowserView, value: Boolean) = view.setGlobalPrivacyControl(value)

    @ReactProp(name = "refreshColor")
    fun setRefreshColor(view: MaglevBrowserView, value: String) = view.setRefreshColor(value)

    @ReactProp(name = "refreshBackground")
    fun setRefreshBackground(view: MaglevBrowserView, value: String) = view.setRefreshBackground(value)

    @ReactProp(name = "appDark")
    fun setAppDark(view: MaglevBrowserView, value: Boolean) = view.setAppDark(value)

    @ReactProp(name = "darkPages")
    fun setDarkPages(view: MaglevBrowserView, value: Boolean) = view.setDarkPages(value)

    @ReactProp(name = "mediaHitScript")
    fun setMediaHitScript(view: MaglevBrowserView, value: String) = view.setMediaHitScript(value)

    private fun toStringList(array: ReadableArray): List<String> =
        (0 until array.size()).mapNotNull { array.getString(it) }
}

/**
 * One direct event of the browser view. The name is the JS prop name, and the manager exports the
 * same name as its registration name.
 */
class MaglevBrowserEvent(
    surfaceId: Int,
    viewTag: Int,
    private val name: String,
    private val body: WritableMap,
) : Event<MaglevBrowserEvent>(surfaceId, viewTag) {
    override fun getEventName(): String = name

    override fun canCoalesce(): Boolean = false

    override fun getCoalescingKey(): Short = 0

    override fun dispatch(rctEventEmitter: RCTEventEmitter) {
        rctEventEmitter.receiveEvent(viewTag, name, body)
    }
}
