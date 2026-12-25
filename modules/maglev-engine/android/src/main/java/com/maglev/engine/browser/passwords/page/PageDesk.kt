package com.maglev.engine.browser.passwords.page

import android.content.Context
import com.maglev.engine.EngineHost
import com.maglev.engine.browser.passwords.PasswordDesk
import com.maglev.engine.browser.passwords.Passwords
import com.maglev.engine.browser.passwords.Secret
import com.maglev.engine.browser.passwords.SentForm
import com.maglev.engine.browser.passwords.Spot
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch

/** What [PasswordPage] uses of [PasswordDesk]. An interface, so that its test needs no store. */
internal interface PageDesk {
    fun pageChanged(tab: Int)
    fun named(tab: Int, page: String, username: String)
    fun sent(form: SentForm)
    fun accepted(tab: Int)
    fun refused(tab: Int)
    /** [names] gets the fields of onPasswordFill, or null when this site has nothing saved. Later and on any thread. */
    fun boxShown(spot: Spot, names: (Map<String, Any?>?) -> Unit)
    /** No box of [tab] can be filled any more. */
    fun boxGone(tab: Int)
    fun closed(tab: Int)
}

/** The store's own desk. It is made with the first page that needs it. */
internal class StorePageDesk(private val context: Context) : PageDesk {
    private val desk: PasswordDesk get() = Passwords.desk(context)

    override fun pageChanged(tab: Int) = desk.pageChanged(tab)
    // A page with Maglev in charge never comes from a private tab here: PasswordPage drops what one types.
    override fun named(tab: Int, page: String, username: String) = desk.formNamed(tab, page, false, username)
    override fun sent(form: SentForm) = desk.formSent(form)
    override fun accepted(tab: Int) = desk.formAccepted(tab)
    override fun refused(tab: Int) = desk.formRefused(tab)
    override fun boxShown(spot: Spot, names: (Map<String, Any?>?) -> Unit) {
        // Starts at once, so that the desk hears of boxes in the order they got the focus. The store is read elsewhere.
        EngineHost.ioScope.launch(start = CoroutineStart.UNDISPATCHED) { names(desk.boxShown(spot)) }
    }
    override fun boxGone(tab: Int) = desk.fills.gone(tab)
    override fun closed(tab: Int) = desk.tabClosed(tab)
}
