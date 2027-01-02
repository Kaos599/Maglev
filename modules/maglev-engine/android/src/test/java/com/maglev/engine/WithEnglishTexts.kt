package com.maglev.engine

import org.junit.Before
import org.w3c.dom.Element
import java.io.File
import java.util.Locale
import javax.xml.parsers.DocumentBuilderFactory

/** Plain JVM tests have no Android Resources. Resolve the actual generated IDs against the default XML. */
abstract class WithEnglishTexts {
    @Before fun bindDefaults() {
        engineTexts = EnglishTexts
    }
}

private object EnglishTexts : Texts {
    private val strings = mutableMapOf<Int, String>()
    private val plurals = mutableMapOf<Int, Map<String, String>>()

    init {
        val file = File("src/main/res/values/strings.xml")
        val entries = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(file).documentElement.childNodes
        for (i in 0 until entries.length) {
            val entry = entries.item(i) as? Element ?: continue
            val name = entry.getAttribute("name")
            when (entry.tagName) {
                "string" -> strings[R.string::class.java.getField(name).getInt(null)] = value(entry)
                "plurals" -> {
                    val items = entry.getElementsByTagName("item")
                    plurals[R.plurals::class.java.getField(name).getInt(null)] = (0 until items.length).associate {
                        val item = items.item(it) as Element
                        item.getAttribute("quantity") to value(item)
                    }
                }
            }
        }
    }

    private fun value(entry: Element) = entry.textContent.removeSurrounding("\"")
        .replace("\\'", "'").replace("\\\"", "\"").replace("\\n", "\n")

    override fun string(id: Int, args: Array<out Any>): String {
        val template = strings.getValue(id)
        return if (args.isEmpty()) template else template.format(Locale.US, *args)
    }

    override fun plural(id: Int, count: Int, args: Array<out Any>): String =
        plurals.getValue(id).getValue(if (count == 1) "one" else "other").format(Locale.US, *args)
}
