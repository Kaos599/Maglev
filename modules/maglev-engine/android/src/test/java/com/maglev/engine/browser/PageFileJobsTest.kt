package com.maglev.engine.browser

import android.content.Context
import android.content.ContextWrapper
import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PageFileJobsTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun navigationDuringBlobCompletionDiscardsTheCopyBeforeOffer() {
        val phone = object : ContextWrapper(null) {
            override fun getCacheDir(): File = folder.root
        }
        lateinit var jobs: PageFileJobs
        var ready: ReadyFile? = null
        var secret: String? = null
        val id = "12345678"
        val host = object : PageFileHost {
            override val context: Context = phone
            override fun alive() = true
            override fun userAsked(consume: Boolean) = true
            override fun runJs(js: String, done: ((String?) -> Unit)?) {
                secret = Regex("""true,"([a-f0-9]{32})"\)""").find(js)?.groupValues?.get(1)
            }
            override fun ready(f: ReadyFile) { ready = f }
            override fun note(kind: String) = Unit
            override fun post(r: () -> Unit) = r()
            override fun trace(line: String) {
                if (line.startsWith("blob copied:")) jobs.abortAll()
            }
        }
        jobs = PageFileJobs(host) { Long.MAX_VALUE }
        val key = checkNotNull(Regex("""\}\)\('([a-f0-9]{32})'\);""").find(jobs.script())).groupValues[1]
        jobs.begin(JSONObject().put("k", key).put("id", id).put("url", "blob:https://example.org/file")
            .put("name", "file.bin").put("mime", "application/octet-stream").put("size", 1).toString())
        val copySecret = checkNotNull(secret)
        assertTrue(jobs.chunk(id, copySecret, "YQ=="))
        jobs.end(id, copySecret, "1")
        assertNull(ready)
        assertTrue(HandOver.folder(phone).listFiles().orEmpty().isEmpty())
    }
}
