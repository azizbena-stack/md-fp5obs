// Interface de L'Univers pour Android et PC. Les textes sont en français dans le code : ce sont les clés de traduction.
import { charger, astres, parId, villes, UA_KM, observation, evenements, aspectLune, jours } from './moteur.js';
import { creerScene, etat, dateAffichee, VITESSES } from './scene.js';

const VERSION_CONDITIONS = 2;
const VOIX = { off: 'Sans voix', F1: 'Luna', M1: 'Orion', F3: 'Stella', M5: 'Atlas', device: "Voix de l'appareil" };
const LANGUES = { fr: 'Français', en: 'English', es: 'Español' };
const NOMS_VITESSE = ['Temps réel', '1 h/s', '1 jour/s', '1 semaine/s', '1 mois/s', '4 mois/s'];
const $ = s => document.querySelector(s);
const lire = (cle, defaut) => { try { return localStorage.getItem(cle) ?? defaut; } catch { return defaut; } };
const garder = (cle, valeur) => { try { localStorage.setItem(cle, valeur); } catch { /* stockage refusé : réglage perdu à la fermeture */ } };
const natif = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins : null;

const langue = LANGUES[lire('langue')] ? lire('langue') : Object.keys(LANGUES).find(l => navigator.language.startsWith(l)) ?? 'en';
const [donnees, textes] = await Promise.all(['donnees/donnees.json', `donnees/${langue}.json`].map(u => fetch(u).then(r => r.json())));
charger(donnees);
/** Traduit une clé française et remplace %@ et %lld dans l'ordre. */
const t = (cle, ...v) => { const s = textes[cle] ?? cle; return v.length ? s.replace(/%(?:\d\$)?(?:lld|@)/g, () => { const x = v.shift(); return typeof x === 'number' ? nombre(x) : x; }).replaceAll('%%', '%') : s; };
const nombre = (x, d = 0) => x.toLocaleString(langue, { minimumFractionDigits: d, maximumFractionDigits: d });
const sur = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const icone = nom => `<svg aria-hidden="true"><use href="#i-${nom}"/></svg>`;
const teinte = a => `rgb(${a.accent.map(v => Math.round(v * 255))})`;
const bouton = (action, nom, ic, extra = '') => `<button data-action="${action}" aria-label="${sur(t(nom))}" title="${sur(t(nom))}" ${extra}>${icone(ic)}</button>`;
const faits = lignes => `<dl class="faits">${lignes.map(([a, b, c]) => `<div class="${c ?? ''}"><dt>${sur(a)}</dt><dd>${sur(b)}</dd></div>`).join('')}</dl>`;

document.documentElement.lang = langue;
for (const e of document.querySelectorAll('[data-label]')) { e.setAttribute('aria-label', t(e.dataset.label)); if (e.tagName === 'BUTTON') e.title = t(e.dataset.label); }
document.title = $('h1').textContent = t("L'Univers en 3D");
$('#toile').setAttribute('aria-label', t('Système solaire en 3D'));

// MARK: Fiche, liste et commandes

let montreFiche = true, automatique = false;
let voix = VOIX[lire('voix')] ? lire('voix') : 'off', poids = Number(lire('poids', 70));
const ordre = astres.map(a => a.id);

function choisir(id) {
  if (id === etat.selection && !etat.regard) montreFiche = !montreFiche; else montreFiche = true;
  etat.selection = id;
  if (id === null && etat.regard) return finirVisite();
  afficher();
}

function fiche(a) {
  const o = a.orbit, lune = a.id === 'moon';
  const lignes = [[t('Diamètre'), `${nombre(a.radiusKm * 2)} km`], [t('Rotation'), t(a.rotation)], [t('Température'), t(a.temperature)]];
  if (o) {
    lignes.push(lune ? [t('Distance à la Terre'), `${nombre(Math.round(o.a * UA_KM / 1000) * 1000)} km`] : [t('Distance au Soleil'), t('%@ millions de km', nombre(o.a * UA_KM / 1e6))]);
    lignes.push([t(lune ? 'Révolution' : 'Année'), o.period < 800 ? t('%@ jours', nombre(o.period, lune ? 1 : 0)) : t('%@ ans', nombre(o.period / 365.25, 1))]);
  }
  if (!lune) lignes.push([t(a.id === 'sun' ? 'Famille' : 'Lunes connues'), t(a.moons)]);
  return `<div class="tete"><div><h2>${sur(t(a.name))}</h2><p class="sous" style="color:${teinte(a)}">${sur(t(a.kind))}</p></div>${bouton('fermer-fiche', 'Fermer la fiche', 'croix')}</div>
    ${faits(lignes)}<p>${sur(t(a.fact))}</p>`;
}

function afficher() {
  const a = parId[etat.selection], visite = !!etat.regard;
  $('#fiche').hidden = !a || visite || !montreFiche;
  if (a && !visite) $('#fiche').innerHTML = fiche(a);
  $('#commandes').hidden = visite;
  $('[data-action=orbites]').hidden = visite;
  $('[data-action=orbites]').setAttribute('aria-pressed', etat.orbites);
  $('#astres').querySelectorAll('[data-astre]').forEach(b => {
    const choisi = b.dataset.astre === etat.selection;
    b.setAttribute('aria-pressed', choisi);
    if (choisi) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  });
  $('#echelle').innerHTML = [['cinema', 'Cinéma'], ['log', 'Log']].map(([m, nom]) => `<button data-mode="${m}" aria-pressed="${etat.mode === m}">${sur(t(nom))}</button>`).join('');
  $('#pause').innerHTML = `${icone(etat.pause ? 'lire' : 'pause')}${sur(t(etat.pause ? 'En pause' : NOMS_VITESSE[etat.vitesse]))}`;
  $('#pause').setAttribute('aria-label', `${t(etat.pause ? 'Reprendre le temps' : 'Mettre en pause')}, ${t(NOMS_VITESSE[etat.vitesse])}`);
  $('[data-action=ralentir]').disabled = etat.vitesse === 0;
  $('[data-action=accelerer]').disabled = etat.vitesse === VITESSES.length - 1;
  afficherVisite();
}
$('#astres').innerHTML = `<button class="depart" data-action="visite">${icone('lire')}${sur(t('Visite'))}</button>`
  + astres.map(a => `<button data-astre="${a.id}"><i style="background:${teinte(a)}"></i>${sur(t(a.name))}</button>`).join('');

// MARK: Visite guidée

let etape = '', minuteur = 0;
const piste = new Audio();
const synthese = window.speechSynthesis; // absente des WebView Android : l'option disparaît alors du menu
const voixPossibles = Object.keys(VOIX).filter(v => v !== 'device' || synthese);
const parle = () => (!piste.paused && !piste.ended) || !!synthese?.speaking;
function taire() { clearTimeout(minuteur); piste.pause(); synthese?.cancel(); }

function conseil(e) {
  return t(Math.abs(e) < 15 ? 'Trop près du Soleil en ce moment : patience.' : Math.abs(e) >= 150 ? 'Toute la nuit.'
    : e > 0 ? 'Le soir, après le coucher du Soleil.' : 'En fin de nuit, avant le lever du Soleil.');
}
function duree(s) {
  const u = (n, unite) => n.toLocaleString(langue, { style: 'unit', unit: unite, unitDisplay: 'short', maximumFractionDigits: 0 });
  if (s < 60) return u(Math.max(Math.round(s), 1), 'second');
  if (s < 3600) return `${u(Math.floor(s / 60), 'minute')} ${u(Math.floor(s % 60), 'second')}`;
  return `${u(Math.floor(s / 3600), 'hour')} ${u(Math.floor(s % 3600 / 60), 'minute')}`;
}
function afficherVisite() {
  const { regard, selection: id } = etat, section = $('#visite');
  $('#regard').className = regard ?? '';
  section.hidden = !regard;
  const nouvelle = regard ? [id, regard, automatique, voix].join() : '';
  if (nouvelle === etape) return;
  const change = nouvelle.split(',').slice(0, 2).join() !== etape.split(',').slice(0, 2).join();
  etape = nouvelle;
  taire();
  if (!regard) return;
  const a = parId[id], rang = ordre.indexOf(id), dernier = rang === ordre.length - 1;
  let details;
  if (regard === 'astronaut') {
    details = `<dl class="faits"><div><dt>${sur(t('Ton poids ressenti ici'))}</dt><dd id="ressenti"></dd></div>
      <div class="poids"><div><dt>${sur(t('Sur Terre'))}</dt><dd id="poids"></dd></div><button data-action="moins" aria-label="${sur(t('Sur Terre'))} −">−</button><button data-action="plus" aria-label="${sur(t('Sur Terre'))} +">+</button></div></dl>`;
  } else {
    const vue = observation(id, etat.jours), lignes = [];
    if (vue) {
      lignes.push([t('Distance de la Terre'), vue.distance < 1e6 ? `${nombre(Math.round(vue.distance / 1000) * 1000)} km` : t('%@ millions de km', nombre(vue.distance / 1e6))]);
      lignes.push([t('Sa lumière met'), duree(vue.distance / 299_792.458)]);
      if (id !== 'sun') lignes.push([t('Quand regarder'), conseil(vue.elongation), 'large']);
    }
    details = faits([...lignes, [t('Il te faut'), t(a.instrument), 'large']]);
  }
  section.innerHTML = `<div class="tete"><div><h2>${sur(t(a.name))}</h2><p class="sous" style="color:${teinte(a)}">${sur(t('Étape %lld sur %lld', rang + 1, ordre.length))}</p></div>
      <div class="tete"><select id="voix" aria-label="${sur(t('Voix'))}">${voixPossibles.map(v => `<option value="${v}" ${v === voix ? 'selected' : ''}>${sur(t(VOIX[v]))}</option>`).join('')}</select>${bouton('retour', 'Terminer la visite', 'croix')}</div></div>
    <div class="choix" role="group" aria-label="${sur(t('Regard'))}">${[['astronaut', 'Astronaute'], ['telescope', 'Télescope']].map(([r, nom]) => `<button data-regard="${r}" aria-pressed="${r === regard}">${sur(t(nom))}</button>`).join('')}</div>
    <p>${sur(t(a[regard]))}</p>${details}
    <div class="ligne">${bouton('precedente', 'Étape précédente', 'prec', rang ? '' : 'disabled')}${bouton('automatique', automatique ? 'Arrêter la lecture automatique' : 'Lecture automatique', automatique ? 'pause' : 'lire', 'class="gros"')}${bouton('suivante', 'Étape suivante', 'suiv', dernier ? 'disabled' : '')}</div>`;
  if (regard === 'astronaut') peser();
  if (change && regard === 'astronaut') sauter();
  minuteur = setTimeout(() => {
    raconter(a, regard);
    if (automatique) minuteur = setTimeout(function suite() {
      if (parle()) minuteur = setTimeout(suite, 400);
      else if (dernier) { automatique = false; afficher(); } else choisir(ordre[rang + 1]);
    }, 12_000);
  }, 1200); // le temps d'arriver
}
function peser() {
  $('#poids').textContent = `${poids} kg`;
  $('#ressenti').textContent = `${nombre(poids * parId[etat.selection].gravity)} kg`;
}
function raconter(a, regard) {
  if (voix === 'off') return;
  const dire = () => {
    if (!synthese) return;
    const phrase = new SpeechSynthesisUtterance(`${t(a.name)}. ${t(a[regard])}`);
    phrase.lang = { fr: 'fr-FR', es: 'es-ES' }[langue] ?? 'en-US';
    synthese.speak(phrase);
  };
  if (voix === 'device') return dire();
  piste.src = `voix/${voix}-${langue}-${a.id}-${regard}.m4a`;
  piste.play().catch(e => { if (e.name !== 'AbortError') dire(); });
}
function commencerVisite() {
  Object.assign(etat, { jours: jours(new Date()), vitesse: 0, pause: false, selection: etat.selection ?? 'sun', regard: 'astronaut' });
  history.pushState({ visite: true }, '');
  afficher();
}
function finirVisite() { automatique = false; Object.assign(etat, { vitesse: 2, regard: null, selection: null }); afficher(); }

/** Saut entre deux astres : les étoiles s'étirent depuis le point de fuite, puis un éclair annonce l'arrivée. */
let saut = 0;
function sauter() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const toile = $('#regard canvas'), c = toile.getContext('2d'), l = toile.width = innerWidth, h = toile.height = innerHeight;
  const x = l / 2, y = h * 0.34, portee = Math.hypot(l, h), debut = performance.now(), moi = ++saut;
  const traits = Array.from({ length: 150 }, () => [Math.random() * 2 * Math.PI, Math.random(), 0.7 + 0.9 * Math.random(), Math.random() < 0.5]);
  (function image() {
    if (moi !== saut) return;
    const p = Math.min((performance.now() - debut) / 1300, 1), force = Math.sin(p * Math.PI);
    c.clearRect(0, 0, l, h);
    if (p === 1) return;
    c.fillStyle = `rgba(0,0,0,${0.55 * force})`; c.fillRect(0, 0, l, h); c.lineCap = 'round';
    for (const [angle, depart, allure, chaud] of traits) {
      const v = (depart + p * allure) % 1, pres = v * v * portee, loin = pres + force * (20 + v * 260);
      c.strokeStyle = `rgba(${chaud ? '255,230,191' : '178,217,255'},${force * Math.min(v * 3, 1)})`; c.lineWidth = 0.6 + v * 2;
      c.beginPath(); c.moveTo(x + Math.cos(angle) * pres, y + Math.sin(angle) * pres); c.lineTo(x + Math.cos(angle) * loin, y + Math.sin(angle) * loin); c.stroke();
    }
    const eclair = Math.max(0, 1 - Math.abs(p - 0.8) / 0.2), g = c.createRadialGradient(x, y, 0, x, y, portee * 0.45);
    g.addColorStop(0, `rgba(255,255,255,${0.4 * eclair})`); g.addColorStop(1, 'transparent'); c.fillStyle = g; c.fillRect(0, 0, l, h);
    requestAnimationFrame(image);
  })();
}

// MARK: Fenêtres. Le bouton retour d'Android et la touche Échap les ferment, puis terminent la visite.

function ouvrir(id, html) {
  const d = $(id);
  d.innerHTML = html;
  if (!d.open) { d.showModal(); history.pushState({}, ''); }
}
const entete = titre => `<div class="tete"><h2>${sur(t(titre))}</h2>${bouton('retour', 'Fermer', 'croix')}</div>`;
addEventListener('popstate', () => {
  const ouverte = document.querySelector('dialog[open]');
  if (ouverte) ouverte.close(); else if (etat.regard) finirVisite();
});
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('cancel', e => { e.preventDefault(); if (d.dataset.obligatoire !== 'oui') history.back(); });
  d.addEventListener('click', e => { if (e.target === d && d.dataset.obligatoire !== 'oui') history.back(); });
}
addEventListener('keydown', e => { if (e.key === 'Escape' && etat.regard && !document.querySelector('dialog[open]')) history.back(); });

function options() {
  ouvrir('#options', `${entete("Plus d'options")}<div class="corps">
    <div class="reglage"><span>${sur(t('Langue'))}</span><select id="langue">${Object.entries(LANGUES).map(([l, n]) => `<option value="${l}" ${l === langue ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="reglage"><button data-action="ambiance">${sur(t(ambiance ? "Couper l'ambiance sonore" : "Activer l'ambiance sonore"))}</button></div>
    <div class="reglage"><button data-action="aujourdhui">${sur(t("Revenir à aujourd'hui"))}</button></div>
    <div class="reglage"><button data-action="conditions">${sur(t('Conditions et confidentialité'))}</button></div></div>`);
}

async function conditions(obligatoire) {
  const texte = await fetch(`donnees/conditions-${langue}.md`).then(r => r.ok ? r.text() : '', () => '') || t('Texte indisponible. Écris à appspourtous.chloe@gmail.com pour le recevoir.');
  const corps = texte.split('\n').filter(l => l && !l.startsWith('# ')).map(l => l.startsWith('## ') ? `<h3>${sur(l.slice(3))}</h3>` : `<p class="texte">${sur(l)}</p>`).join('');
  const d = $('#conditions');
  d.dataset.obligatoire = obligatoire ? 'oui' : 'non';
  if (!obligatoire) return ouvrir('#conditions', `${entete('Conditions générales')}<div class="corps">${corps}</div>`);
  d.innerHTML = `<div class="tete"><h2>${sur(t('Conditions générales'))}</h2></div><div class="corps" tabindex="0">${corps}</div>
    <div class="pied"><label class="case"><input type="checkbox" id="accord">${sur(t("J'accepte les conditions générales et j'ai lu la partie confidentialité."))}</label>
    <button class="primaire" data-action="entrer" disabled>${sur(t('Entrer dans le système solaire'))}</button></div>`;
  d.showModal();
}

// MARK: Calendrier du ciel

const COULEURS = { moon: '#fff', eclipse: '#ffa63d', planet: '#5fd4f4', other: '#b58cff' };
const FILTRES = { '': 'Tout', moon: 'Phases de la Lune', eclipse: 'Éclipses', planet: 'Planètes', other: 'Saisons et étoiles filantes' };
let liste = [], filtre = '', rappels = lire('rappels') === 'oui', refus = false;
const fuseau = Intl.DateTimeFormat().resolvedOptions().timeZone;
let ville = villes.find(v => v.id === lire('ville')) ?? villes.find(v => v.tz === fuseau) ?? villes[0];
const heureLocale = (d, v) => d.toLocaleTimeString(langue, { hour: 'numeric', minute: '2-digit', timeZone: v.tz });

function dans(date) {
  const j = (date - Date.now()) / 86_400_000, f = new Intl.RelativeTimeFormat(langue);
  return j < 1 ? f.format(Math.max(Math.round(j * 24), 0), 'hour') : j < 60 ? f.format(Math.round(j), 'day') : j < 700 ? f.format(Math.round(j / 30.44), 'month') : f.format(Math.round(j / 365.25), 'year');
}
function ligne(e, compte) {
  const quand = e.date.toLocaleString(langue, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', ...(e.heure && { hour: 'numeric', minute: '2-digit' }) });
  return `<div class="evenement"><i style="background:${COULEURS[e.categorie]}"></i><div><b>${sur(e.titre)}</b><span class="quand">${sur(quand)}</span>
    ${compte ? `<span class="compte">${sur(dans(e.date))}</span>` : ''}<span>${sur(e.detail)}</span>
    ${e.visible === undefined ? '' : `<span class="${e.visible ? 'oui' : ''}">${sur(t(e.visible ? 'Visible : %@' : 'Pas visible : %@', ville.name))}</span>`}</div>
    ${bouton('voir', 'Voir en 3D', '3d', `data-rang="${liste.indexOf(e)}"`)}</div>`;
}
function ciel() {
  liste = evenements(new Date(), 3, ville, t, heureLocale);
  const vus = [liste.find(e => e.pleine), liste.find(e => e.categorie === 'eclipse'), liste.find(e => e.categorie === 'eclipse' && e.visible), liste.find(e => e.solaire && e.visible), liste.find(e => e.categorie === 'planet')];
  const forts = liste.filter(e => vus.includes(e)), lune = aspectLune(new Date());
  // Demi-disque éclairé, fermé par la demi-ellipse du terminateur.
  const rx = Math.abs(1 - 2 * lune.fraction) * 32, dessin = `M32 0A32 32 0 0 1 32 64A${rx} 32 0 0 ${lune.fraction < 0.5 ? 0 : 1} 32 0`;
  ouvrir('#ciel', `${entete('Ciel')}<div class="corps">
    <div class="lunejour"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="#292929"/><path d="${dessin}" fill="#ebebeb" ${lune.croit ? '' : 'transform="matrix(-1 0 0 1 64 0)"'}/></svg>
      <div><span class="note">${sur(t('Ce soir'))}</span><b>${sur(t(lune.nom))}</b><span class="note">${sur(t('Éclairée à %lld %%', Math.round(lune.fraction * 100)))}</span></div></div>
    <h3>${sur(t('À ne pas manquer'))}</h3>${forts.map(e => ligne(e, true)).join('')}
    <div class="reglage"><label for="ville">${sur(t('Ville'))}</label><select id="ville">${villes.map(v => `<option value="${v.id}" ${v === ville ? 'selected' : ''}>${sur(v.name)}</option>`).join('')}</select></div>
    ${natif ? `<label class="reglage case">${sur(t('Rappels la veille'))}<input type="checkbox" id="rappels" ${rappels ? 'checked' : ''}></label>` : ''}
    ${refus ? `<p class="note">${sur(t("Les notifications sont désactivées pour L'Univers dans Réglages."))}</p>` : ''}
    <p class="note">${sur(t("La ville sert à savoir si une éclipse y est visible. Ta position n'est jamais demandée. Heures affichées : celles de l'appareil."))}</p>
    <h3>${sur(t('Tout le programme'))}</h3>
    <select id="filtre" aria-label="${sur(t('Filtre'))}">${Object.entries(FILTRES).map(([v, n]) => `<option value="${v}">${sur(t(n))}</option>`).join('')}</select><div id="programme"></div></div>`);
  programme();
  if (rappels) programmerRappels();
}
function programme() {
  $('#filtre').value = filtre;
  $('#programme').innerHTML = liste.filter(e => !filtre || e.categorie === filtre).map(e => ligne(e)).join('');
}

/** Notifications locales la veille à 18 h, sans serveur ; replanifiées à chaque ouverture du calendrier. */
async function programmerRappels() {
  const { LocalNotifications: n } = natif ?? {};
  if (!n) return;
  const attente = (await n.getPending()).notifications;
  if (attente.length) await n.cancel({ notifications: attente.map(({ id }) => ({ id })) });
  if (!rappels) return;
  refus = (await n.requestPermissions()).display !== 'granted';
  if (refus) { rappels = false; garder('rappels', 'non'); return ciel(); }
  const notifications = liste.filter(e => e.pleine || e.visible || e.categorie === 'planet' || e.categorie === 'other').slice(0, 60).flatMap((e, id) => {
    const at = new Date(e.date); at.setDate(at.getDate() - 1); at.setHours(18, 0, 0, 0);
    return at > new Date() ? [{ id: id + 1, title: t('Demain : %@', e.titre), body: e.detail, schedule: { at } }] : [];
  });
  await n.schedule({ notifications });
}

// MARK: Ambiance : trois notes tenues qui respirent, comme sur iPhone.

let ambiance = null;
function basculerAmbiance() {
  if (ambiance) { ambiance.close(); ambiance = null; return; }
  ambiance = new AudioContext();
  const sortie = ambiance.createGain();
  sortie.gain.setValueAtTime(0, ambiance.currentTime); sortie.gain.linearRampToValueAtTime(0.11, ambiance.currentTime + 3);
  sortie.connect(ambiance.destination);
  for (const [f, cote] of [[55, 0], [82.6, -0.7], [110.35, 0.7]]) {
    const o = ambiance.createOscillator(), g = ambiance.createGain(), lent = ambiance.createOscillator(), ampleur = ambiance.createGain(), p = ambiance.createStereoPanner();
    o.setPeriodicWave(ambiance.createPeriodicWave(new Float32Array(4), new Float32Array([0, 1, 0.23, 0.12]), { disableNormalization: true }));
    o.frequency.value = f; g.gain.value = 0.65; ampleur.gain.value = 0.35; lent.frequency.value = 0.03 + f / 4000; p.pan.value = cote;
    lent.connect(ampleur).connect(g.gain); o.connect(g).connect(p).connect(sortie); o.start(); lent.start();
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { piste.pause(); synthese?.cancel(); ambiance?.suspend(); } else ambiance?.resume();
});

// MARK: Actions

const actions = {
  ensemble() { if (etat.regard) history.back(); else choisir(null); },
  orbites() { etat.orbites = !etat.orbites; afficher(); },
  ciel, options, visite: commencerVisite,
  'fermer-fiche'() { montreFiche = false; afficher(); },
  ralentir() { etat.vitesse--; afficher(); },
  accelerer() { etat.vitesse++; afficher(); },
  pause() { etat.pause = !etat.pause; afficher(); },
  precedente() { choisir(ordre[ordre.indexOf(etat.selection) - 1]); },
  suivante() { choisir(ordre[ordre.indexOf(etat.selection) + 1]); },
  automatique() { automatique = !automatique; afficher(); },
  moins() { poids = Math.max(poids - 1, 10); garder('poids', poids); peser(); },
  plus() { poids = Math.min(poids + 1, 200); garder('poids', poids); peser(); },
  ambiance() { basculerAmbiance(); options(); },
  aujourdhui() { etat.jours = jours(new Date()); history.back(); },
  conditions() { conditions(false); },
  retour() { history.back(); },
  entrer() { garder('conditions', VERSION_CONDITIONS); $('#conditions').close(); },
  voir(b) {
    const e = liste[b.dataset.rang];
    Object.assign(etat, { jours: jours(e.date), pause: true, regard: null, selection: e.categorie === 'moon' || e.categorie === 'eclipse' ? 'earth' : null });
    montreFiche = true; afficher(); history.back();
  },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.action) actions[b.dataset.action](b);
  else if (b.dataset.astre) choisir(b.dataset.astre);
  else if (b.dataset.mode) { etat.mode = b.dataset.mode; afficher(); }
  else if (b.dataset.regard) { etat.regard = b.dataset.regard; afficher(); }
});
document.addEventListener('change', ({ target: c }) => {
  if (c.id === 'voix') { voix = c.value; garder('voix', voix); afficher(); }
  if (c.id === 'langue') { garder('langue', c.value); location.reload(); }
  if (c.id === 'ville') { ville = villes.find(v => v.id === c.value); garder('ville', c.value); ciel(); }
  if (c.id === 'filtre') { filtre = c.value; programme(); }
  if (c.id === 'rappels') { rappels = c.checked; garder('rappels', rappels ? 'oui' : 'non'); programmerRappels(); }
  if (c.id === 'accord') $('[data-action=entrer]').disabled = !c.checked;
});

setInterval(() => { $('#date').textContent = dateAffichee().toLocaleDateString(langue, { day: 'numeric', month: 'long', year: 'numeric' }); }, 500);
afficher();
if (Number(lire('conditions', 0)) < VERSION_CONDITIONS) conditions(true);
$('#attente').textContent = t('Création des planètes…');
try {
  await creerScene($('#toile'), choisir);
  $('#attente').remove();
} catch (e) {
  $('#attente').textContent = t('Impossible de créer la scène 3D : %@', e.message);
}
if ('serviceWorker' in navigator && !natif && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
