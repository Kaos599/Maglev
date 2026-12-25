package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** The external-storage document id for a path, as the folder and picker actions build it. */
class SafStorageManagerPathTest {
    @get:Rule val temporaryFolder = TemporaryFolder()

    private val primary = "/storage/emulated/0"

    @Test
    fun primaryStorageIsThePrimaryRoot() {
        assertEquals("primary:Download/Maglev/Other", SafStorageManager.documentIdForPath("$primary/Download/Maglev/Other", primary))
        assertEquals("primary:", SafStorageManager.documentIdForPath(primary, primary))
        assertEquals("primary:Download", SafStorageManager.documentIdForPath("$primary/Download/", primary))
    }

    @Test
    fun aWorkProfileHasItsOwnPrimaryRoot() {
        assertEquals(
            "primary:Download/Maglev",
            SafStorageManager.documentIdForPath("/storage/emulated/10/Download/Maglev", "/storage/emulated/10"),
        )
    }

    @Test
    fun aCardOrUsbDriveKeepsItsVolume() {
        assertEquals("1234-ABCD:Movies/a.mkv", SafStorageManager.documentIdForPath("/storage/1234-ABCD/Movies/a.mkv", primary))
    }

    @Test
    fun aPathOnNoSharedVolumeHasNoDocument() {
        assertNull(SafStorageManager.documentIdForPath("/data/user/0/com.maglev/files/Download/x", primary))
        assertNull(SafStorageManager.documentIdForPath("/storage/self/primary/Download/x", primary))
    }

    @Test fun privateStagingAndTraversalNeverProduceSharedDocuments() {
        for (rel in listOf("Android/data/com.maglev/files/Download/Staging/.picked/id", "Android/obb/game", "Download/../Android/data")) {
            assertNull(SafStorageManager.documentIdForPath("$primary/$rel", primary))
            assertNull(SafStorageManager.documentIdForPath("/storage/CARD/$rel", primary))
        }
    }

    @Test fun nestedNamesStayLiteralUntilAndroidEncodesTheDocumentId() {
        val rel = "Movies/A #1 + 50%/日本語 %2F"
        assertEquals("CARD:$rel", SafStorageManager.documentIdForPath("/storage/CARD/$rel/", primary))
        assertEquals("primary:$rel", SafStorageManager.documentIdForPath("$primary/$rel", primary))
    }

    @Test fun bothDirectionsUseTheSameProfileAndOnlyExternalDocumentIds() {
        val profile = "/storage/emulated/10"
        val folder = SafStorageManager.pathForDocumentId("primary:Download/Apps", profile)
        assertEquals("$profile/Download/Apps", folder)
        assertEquals("primary:Download/Apps", SafStorageManager.documentIdForPath(folder!!, profile))
        assertEquals("$profile/Documents/Test", SafStorageManager.pathForDocumentId("home:Test", profile))
        assertEquals("/storage/CARD/Movies", SafStorageManager.pathForDocumentId("CARD:Movies", profile))
        assertNull(SafStorageManager.pathForDocumentId("primary:Download/../other", profile))
    }

    @Test fun aRecordedTreeWinsAndMissingBindingsNeverUseSettings() {
        val root = "/data/Staging"
        fun resolve(dir: String, record: String? = null) =
            FileActions.stagedFolder(root, dir, record, { if (it == "a") "A" else null }, { "B" }, { "" })?.uri
        assertEquals("original", resolve(root, "original"))
        assertEquals("A", resolve("$root/.picked/a/sub"))
        assertEquals("B", resolve("$root/Apps"))
        assertNull(resolve("$root/.picked/unbound"))
        assertNull(resolve("$root/.picked"))
        assertNull(resolve("$root/.picked/"))
    }

    @Test fun recordedParentsKeepRenamesAndNeverGuessASibling() {
        assertEquals("Movies (1)/Series", FileActions.commonParent(listOf("Movies (1)/Series/a", "Movies (1)/Series/b")))
        assertEquals("Mix", FileActions.commonParent(listOf("Mix/one/a", "Mix/two/b")))
        assertEquals("", FileActions.commonParent(listOf("a", "other/b")))
        assertEquals("A #1/%2F", FileActions.commonParent(listOf("A #1/%2F/file")))
        assertNull(FileActions.commonParent(listOf("../outside/file")))
    }

    @Test fun missingDirectoryNeverOpensACaseVariant() {
        fun resolve(path: String) = FileActions.exactDirectory("root", path) { dir, name ->
            val names = if (dir == "root") listOf("Movies", "movies") else listOf("shows")
            names.firstOrNull { it == name }
        }
        assertEquals("root", resolve(""))
        assertEquals("shows", resolve("Movies/shows"))
        assertNull(resolve("Movies/Shows"))
        assertNull(resolve("MOVIES"))
        assertNull(resolve("Movies//shows"))
        assertNull(resolve("Movies/../shows"))
    }

    @Test fun handoffOrderKeepsLegacyAndDoesNotRequestNewPermissions() {
        fun attempts(api: Int, success: String, target: String? = "Apps"): List<String> {
            val tried = mutableListOf<String>()
            fun attempt(name: String): Boolean { tried.add(name); return name == success }
            val opened = FileActions.reveal(api, { tried.add("resolve"); target },
                { attempt("view $it") }, { attempt("picker $it") }, { attempt("downloads") })
            assertEquals(success != "none", opened)
            return tried
        }
        for (api in listOf(24, 27, 28)) assertEquals(listOf("downloads"), attempts(api, "downloads"))
        assertEquals(listOf("resolve","view Apps"), attempts(29, "view Apps"))
        assertEquals(listOf("resolve","view Apps","picker Apps"), attempts(36, "picker Apps"))
        assertEquals(listOf("resolve","view Apps","picker Apps","downloads"), attempts(36, "none"))
        assertEquals(listOf("resolve","downloads"), attempts(36, "downloads", null))
    }

    @Test fun publishedDestinationSurvivesSettingsChangeAndPickerUsesTheSameDirectory() {
        val staging = "/data/Staging"
        val location = FileActions.stagedFolder(staging, staging, recorded = "A",
            binding = { null }, defaultTree = { "B" },
            parent = { tree -> if (tree == "A") "Apps (1)" else error("Read paths in the wrong tree") })
        val attempts = revealFolder(location, grants = setOf("A", "B"))
        assertEquals(listOf("query A/Apps (1)", "view A/Apps (1)", "picker A/Apps (1)"), attempts)
    }

    @Test fun revokedPublishedTreeFallsThroughToDownloadsEvenWhenSettingsTreeIsGranted() {
        val staging = "/data/Staging"
        val location = FileActions.stagedFolder(staging, staging, recorded = "A",
            binding = { null }, defaultTree = { "B" }, parent = { "Apps" })
        assertEquals(listOf("downloads"), revealFolder(location, grants = setOf("B")))
    }

    @Test fun aFlatDebridFileOpensWhereItWasSavedAndNeverTodaysDefault() {
        val staging = "/data/Staging"
        val folder = "$staging/.debrid/receipt"
        fun place(copied: String?, prefix: String, admitted: String?) = FileActions.stagedFolder(staging, folder, copied,
            binding = { null },
            defaultTree = { DebridDestination.admittedTree(staging, folder, "today") { if (it == "receipt") admitted else null } },
            parent = { tree -> if (tree == copied) prefix else "" })
        assertEquals(FileActions.FolderLocation.Tree("card", "Video"), place("card", "Video", "phone"))
        assertEquals(FileActions.FolderLocation.Tree("card", ""), place("card", "", null))
        assertEquals("not copied yet", FileActions.FolderLocation.Tree("phone", ""), place(null, "", "phone"))
        assertNull("the picked folder is not on record", place(null, "", null))
        assertEquals("access taken back", listOf("downloads"), revealFolder(place("card", "Video", "phone"), grants = setOf("phone", "today")))
    }

    @Test fun ordinaryStagingCapturesSettingsBeforeHandoff() {
        val staging = "/data/Staging"
        var settings = "A"
        val location = FileActions.stagedFolder(staging, staging, recorded = null,
            binding = { null }, defaultTree = { settings }, parent = { "" })
        settings = "B"
        assertEquals(listOf("query A/", "view A/", "picker A/"), revealFolder(location, grants = setOf("A", "B")))
    }

    @Test fun aDirectoryDeletedAfterCaptureFallsThroughToDownloads() {
        val dir = temporaryFolder.newFolder("download")
        val location = FileActions.FolderLocation.Local(dir.path)
        assertEquals(listOf("view ${dir.path}", "picker ${dir.path}"), revealFolder(location))
        check(dir.delete())
        assertEquals(listOf("downloads"), revealFolder(location))
        check(dir.createNewFile())
        assertEquals(listOf("downloads"), revealFolder(location))
    }

    @Test fun onlyADownloadsOwnDeletedFolderIsSaidToBeGone() {
        val own = FileActions.FolderLocation.Tree("A", "Show", "doc", own = true)
        fun gone(location: FileActions.FolderLocation?, grants: Set<String> = setOf("A"), directory: (String, String) -> Any? = { _, _ -> null }) =
            FileActions.folderGone(location, { it in grants }, directory)
        assertEquals(true, gone(own))
        assertEquals("still there", false, gone(own) { tree, parent -> "$tree/$parent" })
        assertEquals("access lost: nobody can tell", false, gone(own, grants = setOf("B")))
        assertEquals("the folder couldn't be read", false, gone(own) { _, _ -> throw SecurityException() })
        assertEquals("a shared folder still falls back", false, gone(own.copy(own = false)))
        assertEquals(false, gone(null))
    }

    private fun revealFolder(location: FileActions.FolderLocation?, grants: Set<String> = emptySet()): List<String> {
        val attempts = mutableListOf<String>()
        val opened = FileActions.revealFolder(
            api = 36, location = location, localUri = { it }, granted = { it in grants },
            directory = { tree, parent -> "$tree/$parent".also { attempts.add("query $it") } },
            view = { attempts.add("view $it"); false },
            picker = { attempts.add("picker $it"); true },
            downloads = { attempts.add("downloads"); true },
        )
        assertEquals(true, opened)
        return attempts
    }
}
