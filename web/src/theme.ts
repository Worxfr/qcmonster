// PROPOSITION DESIGN V2 (a retirer apres le choix du proprietaire): trois directions visuelles, choisies par
// l'adresse (?theme=a|b|c, retenu dans localStorage) ou par VITE_THEME. Sans choix: l'apparence actuelle.
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import '@fontsource/fredoka/latin-400.css';
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-800.css';
import './theme.css';
import './theme-a.css';
import './theme-b.css';
import './theme-c.css';

const OK = ['a', 'b', 'c'];
export function applyTheme() {
  let t: string | null = null;
  try {
    t = new URLSearchParams(location.search).get('theme') ?? localStorage.getItem('qcm-theme') ?? (import.meta.env.VITE_THEME as string | undefined) ?? null;
    if (t && OK.includes(t)) localStorage.setItem('qcm-theme', t);
    else if (t === 'none') localStorage.removeItem('qcm-theme');
  } catch { /* stockage indisponible */ }
  if (t && OK.includes(t)) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
