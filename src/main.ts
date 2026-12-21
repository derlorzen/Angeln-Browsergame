import "@fontsource/alegreya/latin-400.css";
import "@fontsource/alegreya/latin-700.css";
import "@fontsource/cinzel/latin-600.css";
// Einstiegspunkt: Hauptmenü starten.
import { AI } from './ai/ai';
import { Menu } from './ui/menu';
import { installSkin } from './ui/skin';

// Stets dieselbe Version wie package.json anzeigen – ohne hardcodierte Menütexte.
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
const versionEl = document.getElementById('app-version');
if (versionEl) {
  const commit = versionEl.dataset.commit || __APP_COMMIT__;
  versionEl.textContent = `Angeln v${__APP_VERSION__}` + (commit ? ` · ${commit}` : '');
  versionEl.title = `Angeln – Fürsten der Schlei · Version ${__APP_VERSION__}` + (commit ? ` · Build ${commit}` : '');
}

installSkin(); // Holz- und Pergamenttexturen der Oberfläche
const menu = new Menu();
menu.start();
// Für automatisierte Tests (Playwright) zugänglich; im Spiel ohne Wirkung.
(window as unknown as { __menu: Menu; __debug: unknown }).__menu = menu;
(window as unknown as { __debug: unknown }).__debug = { AI };
