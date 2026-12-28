import { createContext, useContext } from "react";
import { safeTranslations } from "./journal";

export const LanguageContext = createContext({});

export function Label({ children }) {
  const translations = useContext(LanguageContext);
  const translated = translations?.labels?.[children];
  return translated ? <span>{translated}<span className="block text-xs font-normal normal-case tracking-normal opacity-70">{children}</span></span> : children;
}

export function ReflectionText({ entry, field }) {
  const translated = safeTranslations(entry).reflection?.[field];
  return translated ? <span>{translated}<span className="block text-sm text-stone-500">{entry[field]}</span></span> : entry[field];
}
