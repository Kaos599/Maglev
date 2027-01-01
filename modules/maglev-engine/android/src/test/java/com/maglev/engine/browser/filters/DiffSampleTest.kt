package com.maglev.engine.browser.filters

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

class DiffSampleTest {
    @Test fun comparesDistinctRulesInBothDirections() {
        val dir = Files.createTempDirectory("filter-diff").toFile()
        try {
            val old = dir.resolve("old").apply { writeText("! comment\n \nshared\nremoved\nremoved\n") }
            val new = dir.resolve("new").apply { writeText("! other\n\u00a0\nshared\nadded\nadded\n") }
            assertEquals(listOf("added"), DiffSample.between(new, old, 50))
            assertEquals(listOf("removed"), DiffSample.between(old, new, 50))
            assertTrue(DiffSample.between(new, old, 0).isEmpty())
            assertTrue(DiffSample.between(new, new, 50).isEmpty())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun comparesLargeListsExactlyEvenWithMatchingHashes() {
        val dir = Files.createTempDirectory("filter-diff").toFile()
        try {
            val old = dir.resolve("old").apply { writeText("Aa\n" + "present\n".repeat(140_000)) }
            val new = dir.resolve("new").apply { writeText("present\nBB\nBB\n") }
            assertEquals(listOf("BB"), DiffSample.between(new, old, 50))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun boundsSampleAndSkipsDuplicates() {
        val dir = Files.createTempDirectory("filter-diff-limit").toFile()
        try {
            val old = dir.resolve("old").apply { writeText((0 until 5000).joinToString("\n") { "shared$it" }) }
            val new = dir.resolve("new").apply {
                writeText("shared4999\n" + (0 until 100).joinToString("\n") { "changed$it\nchanged$it" })
            }
            assertEquals((0 until 50).map { "changed$it" }, DiffSample.between(new, old, 50))
        } finally {
            dir.deleteRecursively()
        }
    }
}
