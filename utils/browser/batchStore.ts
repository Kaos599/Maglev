import Storage from 'expo-sqlite/kv-store';
import { createBatchJournal } from './batchJournal';

/** The one journal of the app (batchJournal.ts). */
export const batchJournal = createBatchJournal(Storage);
