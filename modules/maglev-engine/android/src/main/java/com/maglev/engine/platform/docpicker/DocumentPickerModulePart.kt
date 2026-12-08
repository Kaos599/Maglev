package com.maglev.engine.platform.docpicker

import android.app.Activity
import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The document picker's entries. They live out of MaglevEngineModule.definition() for the same
 * reason the other parts do: the JVM caps one method at 64 KB.
 *
 * The picker is a system screen, so the AsyncFunction keeps its promise pending until the
 * activity result comes back through OnActivityResult.
 *
 * AsyncFunction DSL: https://docs.expo.dev/modules/module-api/#asyncfunction
 */
internal fun ModuleDefinitionBuilder.documentPickerFunctions(context: () -> Context?, activity: () -> Activity?) {
    AsyncFunction("documentPickerPick") { types: List<String>, multiple: Boolean, copyToCacheDirectory: Boolean, promise: Promise ->
        DocumentPicker.launch(activity(), types, multiple, copyToCacheDirectory, promise)
    }
    OnActivityResult { _, payload ->
        if (payload.requestCode == DocumentPicker.REQUEST_CODE) {
            DocumentPicker.deliver(context(), payload.resultCode, payload.data)
        }
    }
}
