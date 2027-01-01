import { engineFailureCopy, linkBatchCopy, shareLinkCopy } from '../constants/copy.ts';
import { catalogFor } from './i18n/catalogs.ts';
import { uiLocale } from './i18n/locale.ts';

interface EngineProblem {
  code?: string;
  /** The engine's own sentence, always in English. */
  debugMessage?: string;
  message?: string;
  httpStatus?: number | null;
}

/** The app's words for an engine code, which every language has. */
function copyFor({ code, httpStatus }: EngineProblem): string | undefined {
  const key = code === 'HTTP_STATUS' && (httpStatus === 404 || httpStatus === 410) ? 'HTTP_404' : code;
  const texts: Readonly<Record<string, string>> = { ...linkBatchCopy.failures, ...engineFailureCopy, ...shareLinkCopy };
  return key && Object.prototype.hasOwnProperty.call(texts, key) ? texts[key] : undefined;
}

/**
 * What a screen says about an engine failure. The engine writes English only and is often more exact than the app's
 * copy, so English keeps its words. Any other language gets the copy for the code, then the caller's own line. Inside a
 * `question` that still shows in English (`inLanguageOf`) the engine's words fit, and say more.
 */
export function engineText(problem: EngineProblem | null | undefined, fallback: string, question?: string): string {
  const locale = uiLocale();
  if (locale === 'en' || (question && !catalogFor(locale)?.[question])) return problem?.debugMessage || problem?.message || fallback;
  return (problem && copyFor(problem)) || fallback;
}
