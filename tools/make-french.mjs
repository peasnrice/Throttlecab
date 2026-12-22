/* Keeps the French site in step with the English one.

     node tools/make-french.mjs                 rebuild app/fr/index.html and check everything
     node tools/make-french.mjs --done about    record that fr/about.html matches the current about.html

   - app/fr/index.html is built here from app/index.html. Its translations are the list T below.
   - Text shown by app.js and sounds.js is translated in app/fr/strings.js.
   - Other pages are translated by hand. french-done.json remembers which English version each one
     was translated from, so a change to the English page is noticed.

   Run by tools/git-hooks/pre-commit, and by Claude Code's Stop hook (--hook). */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const app = new URL('../app/', import.meta.url), doneFile = new URL('french-done.json', import.meta.url);
const read = f => fs.readFileSync(new URL(f, app), 'utf8');
const problems = [];
let page = read('index.html');
const TITLE = 'Throttlecab : télécommande Bluetooth pour trains LionChief, dans le navigateur';
const ABOUT = 'Télécommande web gratuite pour les trains Bluetooth LionChief de Lionel. Vitesse, klaxon, cloche, fumée, attelages et vos propres sons. Rien à installer.';
const T = [
  ['<html lang="en">', '<html lang="fr">'],
  ['Throttlecab: LionChief Bluetooth train controller for your browser', TITLE],
  ['Free web controller for Lionel LionChief Bluetooth trains. Run the throttle, horn, bell, smoke and couplers, and play your own sounds. No app to install.', ABOUT],
  ['<link rel="canonical" href="https://throttlecab.com/">', '<link rel="canonical" href="https://throttlecab.com/fr/">'],
  ['<meta property="og:url" content="https://throttlecab.com/">', '<meta property="og:url" content="https://throttlecab.com/fr/">\n<meta property="og:locale" content="fr_CA">'],
  ['"url": "https://throttlecab.com/"', '"url": "https://throttlecab.com/fr/",\n "inLanguage": "fr"'],
  ['https://throttlecab.com/share.png', 'https://throttlecab.com/fr/share.png'],
  ['Throttlecab’s driving screen, with a speed dial, horn button and vertical throttle', 'L’écran de conduite de Throttlecab, avec un cadran de vitesse, un klaxon et une manette verticale'],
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
  ['Throttlecab’s driving screen, with a speed dial, direction switch, horn, bell, smoke and coupler buttons, and a vertical throttle', 'L’écran de conduite de Throttlecab : cadran de vitesse, direction, klaxon, cloche, fumée, attelages et manette verticale'],
  ['id="engName">Engine<', 'id="engName">Locomotive<'], ['>Stopped<', '>Arrêté<'], ['>Forward<', '>Avant<'], ['>Reverse<', '>Arrière<'],
  ['Hold for horn', 'Maintenir : klaxon'], ['</svg>Bell<', '</svg>Cloche<'], ['>Smoke<', '>Fumée<'], ['</svg>Settings<', '</svg>Réglages<'],
  ['</svg>Front coupler<', '</svg>Attelage avant<'], ['</svg>Rear coupler<', '</svg>Attelage arrière<'], ['>Jingle Bells<', '>Vive le vent<'],
  ['aria-label="Throttle"', 'aria-label="Manette de vitesse"'], ['>Tap to record<', '>Toucher pour enregistrer<'], ['>Microphone <', '>Micro <'], ['>Default<', '>Par défaut<'],
  ['>STOP<', '>ARRÊT<'],
  ['Throttlecab is an independent hobby project. It is not made, endorsed or supported by Lionel. Lionel and LionChief are trademarks of their owner.', 'Throttlecab est un projet amateur indépendant. Il n’est ni créé, ni approuvé, ni soutenu par Lionel. Lionel et LionChief sont des marques de commerce de leur propriétaire.'],
  ['<a href="/about">About Throttlecab</a>', '<a href="/fr/about">À propos de Throttlecab</a>'], ['>Sound credits<', '>Crédits des sons<'],
  ['>Engine settings<', '>Réglages de la locomotive<'], ['>Done<', '>Terminé<'], ['>Train name<', '>Nom du train<'],
  ['"top">Master volume ', '"top">Volume général '], ['aria-label="Master volume"', 'aria-label="Volume général"'], ['"top">Horn ', '"top">Klaxon '], ['aria-label="Horn volume"', 'aria-label="Volume du klaxon"'],
  ['"top">Bell ', '"top">Cloche '], ['aria-label="Bell volume"', 'aria-label="Volume de la cloche"'], ['"top">Announcements ', '"top">Annonces '], ['aria-label="Announcement volume"', 'aria-label="Volume des annonces"'],
  ['"top">Engine sounds ', '"top">Sons de la locomotive '], ['aria-label="Engine sound volume"', 'aria-label="Volume des sons de la locomotive"'],
  ['>Buttons to show<', '>Boutons à afficher<'], ['>Disconnect this engine<', '>Déconnecter cette locomotive<'],
  ['<script src="/app.js?v=26"></script>', '<script src="/fr/strings.js?v=26"></script>\n<script src="/app.js?v=26"></script>'],
];
for (const [from, to] of T){
  if (!page.includes(from)) problems.push(`app/index.html no longer contains "${from}". Update its entry in T in tools/make-french.mjs.`);
  page = page.replaceAll(from, to);
}
page = page.replace(/([\p{L})]) :(?=[\s<])/gu, '$1\u00a0:');      // French puts a non-breaking space before a colon

/* English left over in the French page: text that is the same in both */
const words = html => {
  const clean = html.replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, '');
  return new Set([...[...clean.matchAll(/>([^<]+)</g)], ...clean.matchAll(/\b(?:alt|title|placeholder|aria-label|content)="([^"]+)"/g)]
    .map(m => m[1].trim()).filter(t => /\p{L}{2}/u.test(t)));
};
const SAME = /^(Throttlecab|website|summary_large_image|yes|#\w+|https?:\S+|black-translucent|width=.*)$/;
const english = words(read('index.html'));
for (const t of words(page)) if (english.has(t) && !SAME.test(t)) problems.push(`"${t}" in app/index.html has no French. Add it to T in tools/make-french.mjs.`);

/* Every piece of text the scripts can show */
globalThis.THROTTLE_STRINGS = null; await import(new URL('fr/strings.js', app));
const code = read('app.js') + read('sounds.js'), used = new Set();
const literals = text => { for (const m of text.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) if (/\p{L}{2}/u.test(m[1])) used.add(m[1]); };
for (const m of code.matchAll(/\b(?:tr|errorText)\(/g)){        // the first argument, up to its comma or closing bracket
  let i = m.index + m[0].length, depth = 0, quoted = false; const start = i;
  if (m[0] === 'errorText(') i = code.indexOf(',', i) + 1;
  for (const from = i; ; i++){
    const ch = code[i];
    if (ch === "'") quoted = !quoted;
    else if (!quoted && '([{'.includes(ch)) depth++;
    else if (!quoted && (')]}'.includes(ch) || ch === ',') && depth-- === 0 || i - start > 1000){ literals(code.slice(from, i)); break; }
    else if (!quoted && ch === ',') depth++;
  }
}
for (const m of code.matchAll(/^const (?:CONTROLS|ENGINE_KINDS|PITCH_LABELS) = .*$/gm)) literals(m[0]);
for (const m of code.matchAll(/\{ id:'\w+',\s+name:('[^']+')/g)) literals(m[1]);
for (const t of used) if (!(t in THROTTLE_STRINGS)) problems.push(`"${t}" in the scripts has no French. Add it to app/fr/strings.js.`);

/* Pages translated by hand */
const done = JSON.parse(fs.existsSync(doneFile) ? fs.readFileSync(doneFile, 'utf8') : '{}');
const version = html => createHash('sha256').update([...words(html)].filter(t => !SAME.test(t)).join('\n')).digest('hex').slice(0, 16);
const pages = fs.readdirSync(app).filter(f => f.endsWith('.html') && !['index.html', 'stats.html'].includes(f)).map(f => f.slice(0, -5));
const finished = process.argv[2] === '--done' ? process.argv.slice(3) : [];
for (const p of finished) if (!pages.includes(p)) problems.push(`There is no app/${p}.html.`);
for (const p of pages){
  if (!fs.existsSync(new URL(`fr/${p}.html`, app))){ problems.push(`app/${p}.html has no French page. Write app/fr/${p}.html, then run: node tools/make-french.mjs --done ${p}`); continue; }
  if (finished.includes(p)) done[p] = version(read(p + '.html'));
  else if (done[p] !== version(read(p + '.html'))) problems.push(`app/${p}.html has changed. Make the same change in app/fr/${p}.html, then run: node tools/make-french.mjs --done ${p}`);
}
if (finished.length) fs.writeFileSync(doneFile, JSON.stringify(done, null, 2) + '\n');

page = page.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n<!-- Made from ../index.html by tools/make-french.mjs. Change those, not this file. -->');
if (page !== read('fr/index.html')) fs.writeFileSync(new URL('fr/index.html', app), page);

if (!problems.length){ if (process.argv[2] !== '--hook') console.log(`French site is up to date (${used.size} phrases, ${pages.length + 1} pages).`); }
else {
  const report = 'The French site needs updating to match the English one:\n- ' + problems.join('\n- ');
  if (process.argv[2] === '--hook'){
    // Ask Claude once per turn. If it's still not right after that, tell the user instead of going round in circles.
    let again = false; try{ again = JSON.parse(fs.readFileSync(0, 'utf8')).stop_hook_active; }catch{}
    if (again){ console.log(JSON.stringify({ systemMessage: report })); process.exit(0); }
    console.error(report + '\nTranslate into Canadian French, in the same impersonal voice as the rest of the site.'); process.exit(2);
  }
  console.error(report); process.exit(1);
}
