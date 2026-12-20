package com.maglev.engine.platform.docpicker

import android.app.Activity
import android.content.Context
import com.maglev.engine.host.JsPromise

/**
 * The document picker's entries.
 *
 * The picker is a system screen, so the ReactMethod promise stays pending until the activity
 * result comes back; the module hands that result to [DocumentPicker.deliver].
 */
internal class DocumentPickerPart(
    private val context: () -> Context?,
    private val activity: () -> Activity?,
) {
    fun documentPickerPick(types: List<String>, multiple: Boolean, copyToCacheDirectory: Boolean, promise: JsPromise) {
        DocumentPicker.launch(activity(), types, multiple, copyToCacheDirectory, promise)
    }

    fun deliver(resultCode: Int, data: android.content.Intent?) {
        DocumentPicker.deliver(context(), resultCode, data)
    }
}
