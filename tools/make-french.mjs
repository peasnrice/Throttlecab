/* Builds app/fr/index.html from app/index.html, so the two can't drift apart.
   Run after changing index.html:  node tools/make-french.mjs
   It stops if a phrase below is no longer in the page. */
import fs from 'node:fs';
const app = new URL('../app/', import.meta.url);
let page = fs.readFileSync(new URL('index.html', app), 'utf8');
const TITLE = 'Throttle : télécommande Bluetooth pour trains LionChief, dans le navigateur';
const ABOUT = 'Télécommande web gratuite pour les trains Bluetooth LionChief de Lionel. Vitesse, klaxon, cloche, fumée, attelages et vos propres sons. Rien à installer.';
const T = [
  ['<html lang="en">', '<html lang="fr">'],
  ['Throttle: LionChief Bluetooth train controller for your browser', TITLE],
  ['Free web controller for Lionel LionChief Bluetooth trains. Run the throttle, horn, bell, smoke and couplers, and play your own sounds. No app to install.', ABOUT],
  ['<link rel="canonical" href="https://throttlecab.com/">', '<link rel="canonical" href="https://throttlecab.com/fr/">'],
  ['<meta property="og:url" content="https://throttlecab.com/">', '<meta property="og:url" content="https://throttlecab.com/fr/">\n<meta property="og:locale" content="fr_CA">'],
  ['"url": "https://throttlecab.com/"', '"url": "https://throttlecab.com/fr/",\n "inLanguage": "fr"'],
  ['https://throttlecab.com/share.png', 'https://throttlecab.com/fr/share.png'],
  ['Throttle’s driving screen, with a speed dial, horn button and vertical throttle', 'L’écran de conduite de Throttle, avec un cadran de vitesse, un klaxon et une manette verticale'],
  ['Needs Web Bluetooth: Chrome or Edge', 'Nécessite le Bluetooth web : Chrome ou Edge'],
  ['"Speed and direction control"', '"Vitesse et direction"'], ['"Horn and bell"', '"Klaxon et cloche"'], ['"Smoke on and off"', '"Fumée"'],
  ['"Front and rear couplers"', '"Attelages avant et arrière"'], ['"Sound board and voice recordings through the train\'s speaker"', '"Sons et enregistrements vocaux dans le haut-parleur du train"'],
  ['"Names, buttons and volume saved for each train"', '"Nom, boutons et volume mémorisés pour chaque train"'], ['"Automatic reconnection in Chrome"', '"Reconnexion automatique dans Chrome"'],
  ['href="/manifest.webmanifest"', 'href="/fr/manifest.webmanifest"'],
  ['<a class="lang" href="/fr/" hreflang="fr" lang="fr">Français</a>', '<a class="lang" href="/" hreflang="en" lang="en">English</a>'],
  ['Connect another engine', 'Connecter une autre locomotive'],
  ['>Drive</button>', '>Conduite</button>'], ['>Sounds</button>', '>Sons</button>'], ['aria-label="Drive"', 'aria-label="Conduite"'], ['aria-label="Sounds"', 'aria-label="Sons"'],
  ['Drive your LionChief train from your browser', 'Conduisez votre train LionChief dans votre navigateur'],
  ['>Connect engine<', '>Connecter la locomotive<'], ['>Try the demo<', '>Essayer la démo<'],
  ['<a href="/faq">Help and known issues</a>', '<a href="/fr/faq">Aide et problèmes connus</a>'],
  ['/preview.webp', '/fr/preview.webp'],
  ['Throttle’s driving screen, with a speed dial, direction switch, horn, bell, smoke and coupler buttons, and a vertical throttle', 'L’écran de conduite de Throttle : cadran de vitesse, direction, klaxon, cloche, fumée, attelages et manette verticale'],
  ['id="engName">Engine<', 'id="engName">Locomotive<'], ['>Stopped<', '>Arrêté<'], ['>Forward<', '>Avant<'], ['>Reverse<', '>Arrière<'],
  ['Hold for horn', 'Maintenir : klaxon'], ['</svg>Bell<', '</svg>Cloche<'], ['>Smoke<', '>Fumée<'], ['</svg>Settings<', '</svg>Réglages<'],
  ['</svg>Front coupler<', '</svg>Attelage avant<'], ['</svg>Rear coupler<', '</svg>Attelage arrière<'], ['>Jingle Bells<', '>Vive le vent<'],
  ['aria-label="Throttle"', 'aria-label="Manette de vitesse"'], ['>Tap to record<', '>Toucher pour enregistrer<'], ['>Microphone <', '>Micro <'], ['>Default<', '>Par défaut<'],
  ['>STOP<', '>ARRÊT<'],
  ['Throttle is an independent hobby project. It is not made, endorsed or supported by Lionel. Lionel and LionChief are trademarks of their owner.', 'Throttle est un projet amateur indépendant. Il n’est ni créé, ni approuvé, ni soutenu par Lionel. Lionel et LionChief sont des marques de commerce de leur propriétaire.'],
  ['<a href="/about">About Throttle</a>', '<a href="/fr/about">À propos de Throttle</a>'], ['>Sound credits<', '>Crédits des sons<'],
  ['>Engine settings<', '>Réglages de la locomotive<'], ['>Done<', '>Terminé<'], ['>Train name<', '>Nom du train<'],
  ['"top">Master volume ', '"top">Volume général '], ['aria-label="Master volume"', 'aria-label="Volume général"'], ['"top">Horn ', '"top">Klaxon '], ['aria-label="Horn volume"', 'aria-label="Volume du klaxon"'],
  ['"top">Bell ', '"top">Cloche '], ['aria-label="Bell volume"', 'aria-label="Volume de la cloche"'], ['"top">Announcements ', '"top">Annonces '], ['aria-label="Announcement volume"', 'aria-label="Volume des annonces"'],
  ['"top">Engine sounds ', '"top">Sons de la locomotive '], ['aria-label="Engine sound volume"', 'aria-label="Volume des sons de la locomotive"'],
  ['>Buttons to show<', '>Boutons à afficher<'], ['>Disconnect this engine<', '>Déconnecter cette locomotive<'],
  ['<script src="/app.js"></script>', '<script src="/fr/strings.js"></script>\n<script src="/app.js"></script>'],
];
for (const [from, to] of T){
  if (!page.includes(from)) throw new Error('No longer in index.html: ' + from);
  page = page.replaceAll(from, to);
}
page = page.replace(/([\p{L})]) :(?=[\s<])/gu, '$1\u00a0:');      // French puts a non-breaking space before a colon
page = page.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n<!-- Made from ../index.html by tools/make-french.mjs. Change those, not this file. -->');
fs.writeFileSync(new URL('fr/index.html', app), page);

/* Every piece of text the scripts can show should have a translation */
globalThis.THROTTLE_STRINGS = null; await import(new URL('fr/strings.js', app));
const code = ['app.js', 'sounds.js'].map(f => fs.readFileSync(new URL(f, app), 'utf8')).join('\n');
const used = [...code.matchAll(/(?:\btr|errorText)\((?:e, )?'([^']+)'/g), ...code.matchAll(/\bname:'([^']+)'/g)].map(m => m[1]);
const missing = [...new Set(used)].filter(s => !(s in THROTTLE_STRINGS));
if (missing.length){ console.error('Not translated in fr/strings.js:', missing); process.exit(1); }
console.log('French page made;', new Set(used).size, 'phrases checked');
