import * as SecureStore from 'expo-secure-store';
import { httpAuthStore } from './httpAuth';

// Tabs and both clear actions must use the same queue.
export const savedSignIns = httpAuthStore(SecureStore);
