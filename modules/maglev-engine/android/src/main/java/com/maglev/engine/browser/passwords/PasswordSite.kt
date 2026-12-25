package com.maglev.engine.browser.passwords

import com.maglev.engine.browser.HttpAuthRules
import com.maglev.engine.browser.passwords.file.FileAddress
import com.maglev.engine.browser.passwords.file.FileAddresses
import com.maglev.engine.browser.passwords.file.LeftOutReason

/**
 * Which address a password belongs to: https, host and port. No guess about "the same company": without a list of
 * public suffixes a page on shared hosting would get its neighbour's password. Only `www.` in front makes no difference.
 * One set of rules for pages, typed addresses and password files: [FileAddresses].
 */
internal object PasswordSite {
    private const val HTTPS = "https://"

    /** `https://host[:port]` of an address, null for anything that isn't plain https. */
    fun of(url: String?): String? = url?.trim()?.takeIf { it.startsWith(HTTPS, ignoreCase = true) }?.let(FileAddresses::secureOrigin)

    fun isHttp(url: String?) = HttpAuthRules.originOf(url?.trim())?.startsWith("http://") == true

    /** What a person typed as an address. */
    fun typed(address: String): String = when (val read = FileAddresses.read(address)) {
        is FileAddress.Site -> read.origin
        is FileAddress.Refused -> fail(if (read.reason == LeftOutReason.HTTP) PwCode.NOT_SECURE else PwCode.BAD_ADDRESS)
    }

    /** What the person reads: the address without https://. */
    fun host(origin: String) = origin.removePrefix(HTTPS)

    /** Two addresses with the same key are one site. [origin] comes from [of]. */
    fun key(origin: String): String = FileAddresses.siteKey(origin)

    fun same(a: String?, b: String?): Boolean {
        val x = of(a) ?: return false
        val y = of(b) ?: return false
        return key(x) == key(y)
    }
}
