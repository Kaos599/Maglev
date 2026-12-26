import { createContext, useContext } from 'react';
import { english } from '../utils/uiLanguage';

export const LanguageContext = createContext(english);
export const useLabel = () => useContext(LanguageContext);
