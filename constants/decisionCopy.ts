import { defineCopy } from '../utils/i18n/defineCopy.ts';

/**
 * "Cancel" for questions about deleting, replacing or clearing something.
 * Why each has its own: until a native speaker approves such a question, every language shows all of it in English.
 * A "Cancel" shared with other sheets would be translated under an English question.
 * The questions are listed in SENSITIVE_FLOWS in scripts/check-translation-batch.js.
 */
export const decisionCopy = defineCopy('decision', {
  cancel: {
    assistantChange: 'Cancel',
    assistantChat: 'Cancel',
    clearFinished: 'Cancel',
    clearSite: 'Cancel',
    duplicate: 'Cancel',
    existingFiles: 'Cancel',
    feed: 'Cancel',
    robotChecks: 'Cancel',
    rule: 'Cancel',
    sourceList: 'Cancel',
    tabGroup: 'Cancel',
    tracker: 'Cancel',
    watch: 'Cancel',
    webSource: 'Cancel',
  },
} as const);
