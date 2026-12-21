package com.maglev.engine.ui.screens.settings.backup

/**
 * What the Backup screen needs from the device, apart from its saved preferences:
 * the folder picker and file writer (Export), the document picker and parser (Restore),
 * the backup stack that applies a file, and the engine that resumes what it added.
 *
 * The backup stack is still TypeScript (utils/backup/io.ts, export.ts, import.ts), so no
 * Kotlin implementation exists yet: the interface is the seam a Kotlin host implements, and
 * the React Native screen keeps serving the route until then. Everything the screen decides
 * on its own is in BackupLogic.kt, which is pure and tested.
 */
internal interface BackupHost {
    /** Builds the backup and writes it to a folder the person picks. */
    suspend fun export(includeStats: Boolean): ExportOutcome

    /** Lets the person pick a backup file and reads it. */
    suspend fun pick(): ReadOutcome

    /** Applies the chosen parts to this phone. Never throws: a failed item is counted. */
    suspend fun restore(backup: BackupFile, parts: Set<BackupPart>): RestoreSummary

    /** Resumes exactly what a restore added; returns how many started. */
    suspend fun startAdded(result: RestoreSummary): Int
}

/** SaveOutcome in utils/backup/io.ts. */
internal sealed interface ExportOutcome {
    /** The person backed out of the folder picker. */
    data object Cancelled : ExportOutcome

    data class Saved(val fileName: String) : ExportOutcome

    /** [folder] when making or writing the file failed (the folder moved or its drive is gone). */
    data class Failed(val folder: Boolean) : ExportOutcome
}

/** ReadOutcome in utils/backup/io.ts, with the parse result split out. */
internal sealed interface ReadOutcome {
    data object Cancelled : ReadOutcome

    /** The file could not be read at all. */
    data object Unreadable : ReadOutcome

    /** The file was read but is not a usable backup; [message] is the parser's plain-English reason. */
    data class Invalid(val message: String) : ReadOutcome

    data class Parsed(val backup: BackupFile) : ReadOutcome
}
