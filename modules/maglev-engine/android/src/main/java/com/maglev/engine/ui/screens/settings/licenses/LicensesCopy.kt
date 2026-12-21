package com.maglev.engine.ui.screens.settings.licenses

/**
 * Every string Settings › Licenses shows, ported 1:1 from app/settings/licenses.tsx and
 * constants/aboutCopy.ts (aboutExtrasCopy.licences), plus the licence URL the page opens
 * (`${REPO_URL}/blob/main/LICENSE`, REPO_URL in components/settings/StarTicket.tsx).
 * scripts/test-compose-licenses.js checks each one against the TypeScript source.
 */
internal object LicensesCopy {
    const val title = "Licenses"
    const val intro = "Maglev is free software under the GNU General Public License v3.0."
    const val read = "Read the license"
    const val readHint = "Opens the license text on GitHub"
    const val builtWith = "Built with"
    const val rowHint = "Opens the project page"

    /** https://github.com/Kaos599/Maglev/blob/main/LICENSE */
    const val licenseUrl = "https://github.com/Kaos599/Maglev/blob/main/LICENSE"
}
