export type ThemePreference = "dark" | "light";

const THEME_STORAGE_KEY = "wb-switch.theme";
const LEGACY_DARK_STORAGE_KEY = "wb-switch.dark";

export function getThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
    if (stored === null && localStorage.getItem(LEGACY_DARK_STORAGE_KEY) === "0") return "light";
  } catch {
    // 读取失败、旧版系统选项和未知值均使用深色。
  }
  return "dark";
}

export function applyTheme(preference: ThemePreference) {
  document.documentElement.classList.toggle("dark", preference === "dark");
}

export function setThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
    localStorage.removeItem(LEGACY_DARK_STORAGE_KEY);
  } catch {
    // 存储不可用时仍立即应用当前选择。
  }
  applyTheme(preference);
}
