package com.maglev.engine

import android.app.Activity
import com.maglev.engine.browser.passwords.PasswordBoxView
import com.maglev.engine.browser.passwords.PasswordCharge
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/** Maglev's own password boxes and the phone's password app (handbook/engine-boundary.md, "Maglev's own password boxes"). */
internal fun ModuleDefinitionBuilder.passwordBoxFunctions(activity: () -> Activity?) {
    AsyncFunction("finishPhoneSignIn") { worked: Boolean ->
        activity()?.let { PasswordCharge.finishPhone(it, worked) }
        Unit
    }.runOnQueue(Queues.MAIN)

    View(PasswordBoxView::class) {
        Events("onWindowFocus")
        Prop("site") { view: PasswordBoxView, site: String? -> view.site = site }
        Prop("secure") { view: PasswordBoxView, secure: Boolean? -> view.secure = secure == true }
    }
}
