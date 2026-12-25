package com.maglev.engine.storage

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Runs every vector in scripts/fixtures/admission-vectors.json. The file is read from the repository (found by
 * walking up from the working directory), so the TypeScript and Kotlin ports share one copy.
 */
class AdmissionTest {
    @Test fun torrentLimitsApplyPerFileAndSpaceUsesTheTotal() {
        val gib = 1L shl 30
        val files = List(2) { mapOf("length" to 3 * gib) }
        val largest = Admission.largestFile(files)
        assertEquals(3 * gib, largest)
        assertEquals(false, Admission.tooBigForCard(largest, true))
        assertTrue(Admission.tooBigForCard(Admission.largestFile(files + mapOf("length" to 4 * gib)), true))
        assertEquals(null, Admission.largestFile(emptyList()))
        assertEquals(Admission.Result.DoesntFit, Admission.admit(5 * gib, 0L, 1, 6 * gib).result)
    }


    private fun fixture(): File {
        var dir: File? = File(System.getProperty("user.dir")).absoluteFile
        while (dir != null) {
            val f = File(dir, "scripts/fixtures/admission-vectors.json")
            if (f.isFile) return f
            dir = dir.parentFile
        }
        throw AssertionError("scripts/fixtures/admission-vectors.json not found above ${System.getProperty("user.dir")}")
    }

    @Test fun allVectors() {
        val arr = JSONArray(fixture().readText())
        assertTrue("fixture is empty", arr.length() >= 10)
        for (i in 0 until arr.length()) {
            val v = arr.getJSONObject(i)
            if (v.has("drives")) {
                drivesVector(i, v)
                continue
            }
            // A vector gives either a ready pendingNeed or the torrents and link downloads it is computed from.
            val pending = if (v.has("pendingNeed")) v.getLong("pendingNeed") else {
                var need = 0L
                val ts = v.getJSONArray("torrents")
                for (j in 0 until ts.length()) {
                    val t = ts.getJSONObject(j)
                    need += Admission.torrentNeed(
                        t.getBoolean("finished"), t.getLong("includedBytes"), t.getLong("downloadedBytes"),
                        if (!t.has("pausedBy") || t.isNull("pausedBy")) null else t.getString("pausedBy"),
                    )
                }
                val ds = v.getJSONArray("downloads")
                for (j in 0 until ds.length()) {
                    val d = ds.getJSONObject(j)
                    need += Admission.downloadNeed(
                        d.getString("state"),
                        if (d.isNull("size")) null else d.getLong("size"),
                        d.getLong("downloaded"),
                        if (d.isNull("errorCode")) null else d.getString("errorCode"),
                        if (d.isNull("httpStatus")) null else d.getInt("httpStatus"),
                        if (d.isNull("pausedBy")) null else d.getString("pausedBy"),
                    )
                }
                assertEquals("vector $i (${v.getString("name")}) pending need", v.getLong("expectPendingNeed"), need)
                need
            }
            // A vector gives either a ready stagingFactor or the free-space answer it is computed from.
            val factor = if (v.has("stagingFactor")) v.getInt("stagingFactor") else {
                val s = v.getJSONObject("space")
                fun str(k: String) = if (!s.has(k) || s.isNull(k)) null else s.getString(k)
                val f = Admission.stagingFactorOf(
                    mapOf(
                        "mode" to str("mode"), "path" to str("path"), "stagingRoot" to str("stagingRoot"),
                        "targetPath" to str("targetPath"),
                        "targetFreeBytes" to (if (!s.has("targetFreeBytes") || s.isNull("targetFreeBytes")) null else s.getLong("targetFreeBytes")),
                    ),
                )
                assertEquals("vector $i (${v.getString("name")}) staging factor", v.getInt("expectStagingFactor"), f)
                f
            }
            val out = Admission.admit(
                v.getLong("freeBytes"), pending, factor, v.getLong("selectionBytes"),
            )
            assertEquals("vector $i (${v.getString("name")})", v.getString("expect"), out.result.name)
        }
    }

    private fun opt(o: JSONObject, k: String): Any? = if (!o.has(k) || o.isNull(k)) null else o.get(k)

    /**
     * A staged-to-a-card vector: the rows become the engine's list (snake case, with Kotlin's copy flags), and the
     * phone and the card are judged apart, as `EngineHost.admitNew` does.
     */
    private fun drivesVector(i: Int, v: JSONObject) {
        val name = "vector $i (${v.getString("name")})"
        val s = v.getJSONObject("drives")
        val torrents = v.getJSONArray("torrents").let { ts ->
            (0 until ts.length()).map { j ->
                val t = ts.getJSONObject(j)
                mapOf(
                    "finished" to t.getBoolean("finished"), "total_bytes" to t.getLong("includedBytes"),
                    "progress_bytes" to t.getLong("downloadedBytes"), "paused_by" to opt(t, "pausedBy"),
                    "output_folder" to opt(t, "outputFolder"), "copy_pending" to opt(t, "copyPending"),
                    "copy_failed" to opt(t, "copyFailed"), "copy_failed_reason" to opt(t, "copyFailedReason"),
                ) + (if (t.has("copyTargetPath")) mapOf("copy_target_path" to opt(t, "copyTargetPath")) else emptyMap())
            }
        }
        val downloads = v.getJSONArray("downloads").let { ds ->
            (0 until ds.length()).map { j ->
                val d = ds.getJSONObject(j)
                val code = opt(d, "errorCode")
                mapOf(
                    "state" to d.getString("state"), "size" to (opt(d, "size") as? Number)?.toLong(),
                    "downloaded" to d.getLong("downloaded"), "paused_by" to opt(d, "pausedBy"),
                    "copy_progress" to opt(d, "copyProgress"),
                    "folder" to opt(d, "folder"), "copy_pending" to opt(d, "copyPending"),
                    "copy_failed" to opt(d, "copyFailed"), "copy_failed_reason" to opt(d, "copyFailedReason"),
                    "error" to code?.let { mapOf("code" to it, "http_status" to opt(d, "httpStatus")) },
                ) + (if (d.has("copyTargetPath")) mapOf("copy_target_path" to opt(d, "copyTargetPath")) else emptyMap())
            }
        }
        val list = mapOf<String, Any?>("ok" to true, "torrents" to torrents, "downloads" to downloads)
        val pending = Admission.pendingNeedFromList(list, opt(s, "path") as? String)
        assertEquals("$name pending need", v.getLong("expectPendingNeed"), pending)
        val owed = Admission.cardOwedFromList(list, opt(s, "stagingRoot") as? String, opt(s, "targetPath") as? String)
        assertEquals("$name card owed", v.getLong("expectCardOwed"), owed)
        val space = mapOf(
            "mode" to opt(s, "mode"), "path" to opt(s, "path"), "stagingRoot" to opt(s, "stagingRoot"),
            "targetPath" to opt(s, "targetPath"), "targetFreeBytes" to (opt(s, "targetFreeBytes") as? Number)?.toLong(),
        )
        val total = s.getLong("totalBytes")
        val phone = com.maglev.engine.service.StorageGuard.shareCardFree(s.getLong("freeBytes"), total)
        val card = (opt(s, "targetFreeBytes") as? Number)?.toLong()?.let { com.maglev.engine.service.StorageGuard.shareCardFree(it, total) }
        val sp = Admission.spaceFor(Admission.stagingFactorOf(space), phone, card, pending, owed)
        val out = Admission.admit(sp.free, sp.pending, sp.factor, v.getLong("selectionBytes"))
        assertEquals(name, v.getString("expect"), out.result.name)
    }

    @Test fun fat32CardsAreToldFromTheMountTable() {
        val mounts = """
            /dev/block/vold/public:7,425 /mnt/media_rw/6BB2-130E vfat rw,dirsync,nosuid 0 0
            /dev/fuse /storage/6BB2-130E fuse rw,lazytime,nosuid 0 0
            /dev/block/vold/public:8,1 /mnt/media_rw/1A2B-3C4D exfat rw 0 0
            /dev/block/vold/public:179,65 /mnt/media_rw/0F0E-1A2B sdfat rw 0 0
            /dev/block/dm-5 /data ext4 rw 0 0
        """.trimIndent()
        // The card is seen through FUSE at /storage/<id>; its own type is on the /mnt/media_rw/<id> line.
        assertTrue(Admission.cardIsFat("/storage/6BB2-130E/Download/Maglev", mounts))
        assertEquals(false, Admission.cardIsFat("/storage/0F0E-1A2B/Download", mounts))
        assertEquals("exfat", Admission.cardFsType("/storage/1A2B-3C4D/Movies", mounts))
        assertEquals(false, Admission.cardIsFat("/storage/1A2B-3C4D/Movies", mounts))
        assertEquals(false, Admission.cardIsFat("/storage/emulated/0/Download", mounts))
        assertEquals(false, Admission.cardIsFat("/storage/9999-0000/Download", mounts))
        assertEquals(false, Admission.cardIsFat(null, mounts))
        // FAT32 holds 4 GiB less one byte; anything on another drive is never refused for it.
        assertEquals(false, Admission.tooBigForCard(Admission.FAT32_MAX_FILE, true))
        assertTrue(Admission.tooBigForCard(Admission.FAT32_MAX_FILE + 1, true))
        assertEquals(false, Admission.tooBigForCard(10 * Admission.FAT32_MAX_FILE, false))
        assertEquals(false, Admission.tooBigForCard(null, true))
    }

    @Test fun pendingNeedFromNativeList() {
        val gb = 1024L * 1024 * 1024
        val list = mapOf<String, Any?>(
            "ok" to true,
            "torrents" to listOf(
                mapOf("finished" to false, "total_bytes" to 4 * gb, "progress_bytes" to 1 * gb),
                mapOf("finished" to true, "total_bytes" to 9 * gb, "progress_bytes" to 9 * gb),
                // No `finished` flag: judged by progress.
                mapOf("total_bytes" to 2 * gb, "progress_bytes" to 2 * gb),
            ),
            "downloads" to listOf(
                mapOf("state" to "downloading", "size" to 5 * gb, "downloaded" to 1 * gb),
                mapOf("state" to "paused", "size" to 3 * gb, "downloaded" to 0L),
                mapOf("state" to "finished", "size" to 7 * gb, "downloaded" to 7 * gb),
                mapOf("state" to "needs_link", "size" to 7 * gb, "downloaded" to 1 * gb),
                mapOf("state" to "downloading", "size" to null, "downloaded" to 1 * gb),
                mapOf("state" to "error", "size" to 6 * gb, "downloaded" to 0L, "error" to mapOf("code" to "HTTP_STATUS", "http_status" to 404)),
                mapOf("state" to "error", "size" to 1 * gb, "downloaded" to 0L, "error" to mapOf("code" to "HTTP_STATUS", "http_status" to 503)),
                // Paused by the user: holds nothing. Paused by the storage rule: still holds its bytes.
                mapOf("state" to "paused", "paused_by" to "user", "size" to 8 * gb, "downloaded" to 0L),
                mapOf("state" to "paused", "paused_by" to "storage_full", "size" to 2 * gb, "downloaded" to 0L),
            ),
        )
        // 3 (torrent) + 4 + 3 (links) + 1 (503 retry) + 2 (storage pause)
        assertEquals(13 * gb, Admission.pendingNeedFromList(list))
        val userPausedTorrent = mapOf<String, Any?>(
            "ok" to true,
            "torrents" to listOf(mapOf("finished" to false, "paused_by" to "user", "total_bytes" to 4 * gb, "progress_bytes" to 1 * gb)),
        )
        // A torrent the user paused holds nothing: the engine checks its resume for space.
        assertEquals(0L, Admission.pendingNeedFromList(userPausedTorrent))
        val ruleHeldTorrent = mapOf<String, Any?>(
            "ok" to true,
            "torrents" to listOf(mapOf("finished" to false, "paused_by" to "storage_full", "total_bytes" to 4 * gb, "progress_bytes" to 1 * gb)),
        )
        // Held by a rule it goes on by itself, so its room stays counted.
        assertEquals(3 * gb, Admission.pendingNeedFromList(ruleHeldTorrent))
        assertEquals(0L, Admission.pendingNeedFromList(mapOf("ok" to true)))
    }

    @Test fun budgetAndLeftAfter() {
        val gb = 1024L * 1024 * 1024
        val o = Admission.admit(10 * gb, 0, 1, gb)
        assertEquals(10 * gb - 200L * 1024 * 1024, o.budget)
        assertEquals(o.budget - o.need, o.leftAfter)
    }
}
