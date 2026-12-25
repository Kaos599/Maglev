import * as SecureStore from 'expo-secure-store';
import { httpAuthStore } from './httpAuth';

// Tabs and the Saved sign-ins page must use the same queue. That page is the only place that deletes a sign-in:
// clearing cookies or a site's data never opens this store.
export const savedSignIns = httpAuthStore(SecureStore);
