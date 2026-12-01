export function applyTheme(t: string) {
  try {
    localStorage.setItem("tablins.theme", t);
  } catch {}
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}
export const theme = () => {
  try {
    return localStorage.getItem("tablins.theme") ?? "system";
  } catch {
    return "system";
  }
};
