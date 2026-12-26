/** The system picker was closed: expo-file-system rejects then, and that is no error to show. */
export function pickerCancelled(e: unknown): boolean {
  return /cancel/i.test(String((e as { code?: string } | null)?.code ?? '') + String((e as Error | null)?.message ?? ''));
}
