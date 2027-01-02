import { GLOSSARY } from '../utils/assistant/glossary.ts';
import { defineCopy } from '../utils/i18n/defineCopy.ts';

type GlossaryWords = { plain: string; tradeoff?: string; phoneNote?: string };

// The sheet shows these sentences in the app's language. The assistant's model and the word scan keep reading the English
// glossary, and labels stay as they are written in release names.
export const glossaryCopy = defineCopy('glossary', Object.fromEntries(
  Object.entries(GLOSSARY).map(([key, { plain, tradeoff, phoneNote }]): [string, GlossaryWords] => [
    key,
    { plain, ...(tradeoff ? { tradeoff } : {}), ...(phoneNote ? { phoneNote } : {}) },
  ]),
));
