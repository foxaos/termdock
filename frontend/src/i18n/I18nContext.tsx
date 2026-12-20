import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ConnectionAPI, WindowAPI } from '../api/wailsBridge';
import type { Language } from '../types';
import {
  type TranslationSchema,
  translateBackendText,
  translateGroupName,
  translations,
} from './translations';

const STORAGE_KEY = 'termdock.language';

function detectInitialLanguage(): Language {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'zh') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'zh';
}

interface I18nContextValue {
  lang: Language;
  t: TranslationSchema;
  setLang: (next: Language) => void;
  toggleLang: () => void;
  trMsg: (backendMsg: string | undefined) => string;
  trGroup: (group: string | undefined) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'zh',
  t: translations.zh,
  setLang: () => {},
  toggleLang: () => {},
  trMsg: (m) => m || '',
  trGroup: (g) => g || '默认分组',
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(detectInitialLanguage);

  const applyDomAndNativeLang = useCallback((target: Language) => {
    const schema = translations[target];
    document.documentElement.lang = target === 'en' ? 'en' : 'zh-CN';
    document.title = schema.windowTitle;
    WindowAPI.setTitle(schema.windowTitle);
  }, []);

  // Sync persisted backend language on startup if localStorage wasn't explicitly set yet
  useEffect(() => {
    let hasLocal = false;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      hasLocal = saved === 'zh' || saved === 'en';
    } catch {
      // Ignore
    }

    if (hasLocal) {
      applyDomAndNativeLang(lang);
      ConnectionAPI.setLanguage(lang).catch(() => {});
      return;
    }

    ConnectionAPI.getLanguage()
      .then((remoteLang) => {
        const normalized: Language = remoteLang === 'en' ? 'en' : 'zh';
        setLangState(normalized);
        try {
          window.localStorage.setItem(STORAGE_KEY, normalized);
        } catch {
          // Ignore
        }
        applyDomAndNativeLang(normalized);
      })
      .catch(() => {
        applyDomAndNativeLang(lang);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setLang = useCallback(
    (next: Language) => {
      setLangState(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore
      }
      applyDomAndNativeLang(next);
      ConnectionAPI.setLanguage(next).catch(() => {});
    },
    [applyDomAndNativeLang]
  );

  const toggleLang = useCallback(() => {
    setLang(lang === 'zh' ? 'en' : 'zh');
  }, [lang, setLang]);

  const trMsg = useCallback(
    (backendMsg: string | undefined) => translateBackendText(backendMsg, lang),
    [lang]
  );

  const trGroup = useCallback(
    (group: string | undefined) => translateGroupName(group, lang),
    [lang]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      t: translations[lang],
      setLang,
      toggleLang,
      trMsg,
      trGroup,
    }),
    [lang, setLang, toggleLang, trMsg, trGroup]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
