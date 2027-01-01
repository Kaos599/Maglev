import { defineCopy } from '../utils/i18n/defineCopy.ts';

/**
 * Buttons for questions where a wrong word could cost files, money, an account or privacy.
 * Why each has its own: until a native speaker approves such a question, every language shows all of it in English.
 * A button shared with other sheets would be translated under an English question, or English on a translated sheet.
 * The questions are listed in SENSITIVE_FLOWS in scripts/check-translation-batch.js.
 */
export const decisionCopy = defineCopy('decision', {
  confirm: {
    cookiesFile: 'Remove',
    debridAccount: 'Disconnect',
    password: 'Delete',
  },
  cancel: {
    addAnyway: 'Cancel',
    assistantChange: 'Cancel',
    assistantChat: 'Cancel',
    backup: 'Cancel',
    clearFinished: 'Cancel',
    clearSite: 'Cancel',
    cookiesFile: 'Cancel',
    debridAccount: 'Cancel',
    duplicate: 'Cancel',
    existingFiles: 'Cancel',
    password: 'Cancel',
    robotChecks: 'Cancel',
    siteAccount: 'Cancel',
  },
} as const);
