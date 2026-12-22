// Mécanique orbitale et calendrier du ciel : portage de OrbitalEngine.swift et SkyEvents.swift.
// Repère : écliptique = plan XZ, nord = +Y. Vérifié contre la version Swift par test.mjs.
export const UA_KM = 149_597_870.7;
const J2000 = 946_728_000, PI = Math.PI, DEG = PI / 180;
const { sin, cos, abs, sqrt, atan2, min, max } = Math;

export const jours = date => (date.getTime() / 1000 - J2000) / 86_400;
export const dateDe = j => new Date((J2000 + j * 86_400) * 1000);
/** Comme `remainder` en C : résultat dans [−n/2, n/2]. */
export const reste = (x, n) => x - n * Math.round(x / n);
export const longueur = v => Math.hypot(v[0], v[1], v[2]);
const sous = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const fois = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const scalaire = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export let astres = [], villes = [], parId = {};
export function charger(donnees) {
  astres = donnees.bodies; villes = donnees.cities;
  parId = Object.fromEntries(astres.map(a => [a.id, a]));
}

// MARK: Orbites

export function positionExcentrique(o, E) {
  const x = o.a * (cos(E) - o.e), y = o.a * sqrt(1 - o.e * o.e) * sin(E);
  const w = (o.peri - o.node) * DEG, n = o.node * DEG, i = o.i * DEG;
  const x1 = x * cos(w) - y * sin(w), y1 = x * sin(w) + y * cos(w);
  return [x1 * cos(n) - y1 * cos(i) * sin(n), y1 * sin(i), -(x1 * sin(n) + y1 * cos(i) * cos(n))];
}
export function position(o, j) {
  const m = reste((o.L - o.peri) * DEG + 2 * PI * j / o.period, 2 * PI);
  let E = m + o.e * sin(m);
  for (let k = 0; k < 8; k++) {
    const pas = (E - o.e * sin(E) - m) / (1 - o.e * cos(E));
    E -= pas;
    if (abs(pas) < 1e-12) break;
  }
  return positionExcentrique(o, E);
}
/** Vecteur Terre → astre en UA ; null pour la Terre. */
export function depuisTerre(id, j) {
  if (id === 'earth') return null;
  const terre = position(parId.earth.orbit, j);
  if (id === 'sun') return fois(terre, -1);
  if (id === 'moon') return position(parId.moon.orbit, j);
  return sous(position(parId[id].orbit, j), terre);
}
/** Distance en km et écart au Soleil en degrés (positif le soir). */
export function observation(id, j) {
  const cible = depuisTerre(id, j);
  if (!cible) return null;
  const lon = v => atan2(-v[2], v[0]);
  return { distance: longueur(cible) * UA_KM, elongation: reste(lon(cible) - lon(depuisTerre('sun', j)), 2 * PI) / DEG };
}
export function rayonAffiche(a, melange) {
  const log = 0.085 * Math.log(1 + a.radiusKm / 1200);
  return a.cinemaRadius + (log - a.cinemaRadius) * melange;
}
export function afficher(ua, a, melange) {
  const d = longueur(ua), cinema = a.cinemaOrbit * d / a.orbit.a;
  const log = a.id === 'moon' ? 1.75 * rayonAffiche(parId.earth, 1) * d / a.orbit.a : 2.6 * Math.log(1 + d / 0.35);
  return fois(ua, (cinema + (log - cinema) * melange) / d);
}
export function positionsAffichees(j, melange) {
  const r = { sun: [0, 0, 0] };
  for (const a of astres) if (a.orbit) r[a.id] = afficher(position(a.orbit, j), a, melange);
  r.moon = r.moon.map((v, k) => v + r.earth[k]);
  return r;
}

// MARK: Calendrier du ciel (Meeus, « Astronomical Algorithms », chapitres 25, 27, 47, 49 et 54)

const DELTA_T = 70;
const rad = d => reste(d, 360) * DEG;
const dateJulienne = jde => new Date(((jde - 2_440_587.5) * 86_400 - DELTA_T) * 1000);
const jourJulien = date => date.getTime() / 86_400_000 + 2_440_587.5;
const lunaison = date => (jourJulien(date) - 2_451_550.09766) / 29.530588861;

function parametres(k) {
  const t = k / 1236.85;
  return {
    k, e: 1 - 0.002516 * t - 0.0000074 * t * t,
    m: rad(2.5534 + 29.10535670 * k - 0.0000014 * t * t),
    n: rad(201.5643 + 385.81693528 * k + 0.0107582 * t * t),
    f: rad(160.7108 + 390.67050284 * k - 0.0016118 * t * t),
    noeud: rad(124.7746 - 1.56375588 * k + 0.0020672 * t * t),
    moyen: 2_451_550.09766 + 29.530588861 * k + 0.00015437 * t * t,
  };
}
/** phase : 0 nouvelle, 1 premier quartier, 2 pleine, 3 dernier quartier. */
function instant(phase, lune) {
  const a = parametres(lune + phase / 4), { e, m, n, f } = a;
  let j = a.moyen - 0.00017 * sin(a.noeud) + 0.000325 * sin(rad(299.77 + 0.107408 * a.k));
  if (phase % 2 === 0) {
    const c = phase === 0 ? [-0.40720, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208]
      : [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209];
    j += c[0] * sin(n) + c[1] * e * sin(m) + c[2] * sin(2 * n) + c[3] * sin(2 * f);
    j += c[4] * e * sin(n - m) + c[5] * e * sin(n + m) + c[6] * e * e * sin(2 * m);
    j += -0.00111 * sin(n - 2 * f) - 0.00057 * sin(n + 2 * f) + 0.00056 * e * sin(2 * n + m);
    j += -0.00042 * sin(3 * n) + 0.00042 * e * sin(m + 2 * f) + 0.00038 * e * sin(m - 2 * f) - 0.00024 * e * sin(2 * n - m);
  } else {
    j += -0.62801 * sin(n) + 0.17172 * e * sin(m) - 0.01183 * e * sin(n + m) + 0.00862 * sin(2 * n);
    j += 0.00804 * sin(2 * f) + 0.00454 * e * sin(n - m) + 0.00204 * e * e * sin(2 * m) - 0.00180 * sin(n - 2 * f);
    j += -0.00070 * sin(n + 2 * f) - 0.00040 * sin(3 * n) - 0.00034 * e * sin(2 * n - m) + 0.00032 * e * sin(m + 2 * f);
    j += 0.00032 * e * sin(m - 2 * f) - 0.00028 * e * e * sin(n + 2 * m) + 0.00027 * e * sin(2 * n + m);
    const w = 0.00306 - 0.00038 * e * cos(m) + 0.00026 * cos(n) + 0.00002 * (cos(n + m) - cos(n - m) + cos(2 * f));
    j += phase === 1 ? w : -w;
  }
  return dateJulienne(j);
}

function lieu(longitude, latitude, distance) {
  const l = rad(longitude), b = rad(latitude), i = rad(23.4367);
  const v = [cos(b) * cos(l), cos(b) * sin(l), sin(b)];
  return { longitude, distance, direction: [v[0], v[1] * cos(i) - v[2] * sin(i), v[1] * sin(i) + v[2] * cos(i)] };
}
function soleil(jde) {
  const t = (jde - 2_451_545) / 36_525, m = rad(357.52911 + 35_999.05029 * t), e = 0.016708634 - 0.000042037 * t;
  const c = (1.914602 - 0.004817 * t) * sin(m) + 0.019993 * sin(2 * m) + 0.000289 * sin(3 * m);
  return lieu(280.46646 + 36_000.76983 * t + c - 0.00569, 0, UA_KM * 1.000001018 * (1 - e * e) / (1 + e * cos(m + c * DEG)));
}
// Termes principaux : multiples de (D, M, M', F) puis coefficient. Copiés de SkyEvents.swift.
const LONGITUDE = [
  [0,0,1,0,6.288774],[2,0,-1,0,1.274027],[2,0,0,0,0.658314],[0,0,2,0,0.213618],[0,1,0,0,-0.185116],[0,0,0,2,-0.114332],
  [2,0,-2,0,0.058793],[2,-1,-1,0,0.057066],[2,0,1,0,0.053322],[2,-1,0,0,0.045758],[0,1,-1,0,-0.040923],[1,0,0,0,-0.034720],
  [0,1,1,0,-0.030383],[2,0,0,-2,0.015327],[0,0,1,2,-0.012528],[0,0,1,-2,0.010980],[4,0,-1,0,0.010675],[0,0,3,0,0.010034],
  [4,0,-2,0,0.008548],[2,1,-1,0,-0.007888],[2,1,0,0,-0.006766],[1,0,-1,0,-0.005163],[1,1,0,0,0.004987],[2,-1,1,0,0.004036],
  [2,0,2,0,0.003994],[4,0,0,0,0.003861],[2,0,-3,0,0.003665],[0,1,-2,0,-0.002689],[2,0,-1,2,-0.002602],[2,-1,-2,0,0.002390],
  [1,0,1,0,-0.002348],[2,-2,0,0,0.002236],[0,1,2,0,-0.002120],[0,2,0,0,-0.002069],[2,-2,-1,0,0.002048],[2,0,1,-2,-0.001773],
  [2,0,0,2,-0.001595],[4,-1,-1,0,0.001215],[0,0,2,2,-0.001110],
];
const LATITUDE = [
  [0,0,0,1,5.128122],[0,0,1,1,0.280602],[0,0,1,-1,0.277693],[2,0,0,-1,0.173237],[2,0,-1,1,0.055413],[2,0,-1,-1,0.046271],
  [2,0,0,1,0.032573],[0,0,2,1,0.017198],[2,0,1,-1,0.009266],[0,0,2,-1,0.008822],[2,-1,0,-1,0.008216],[2,0,-2,-1,0.004324],[2,0,1,1,0.004200],
  [2,1,0,-1,-0.003359],[2,-1,-1,1,0.002463],[2,-1,0,1,0.002211],[2,-1,-1,-1,0.002065],[0,1,-1,-1,-0.001870],[4,0,-1,-1,0.001828],
  [0,1,0,1,-0.001794],[0,0,0,3,-0.001749],[0,1,-1,1,-0.001565],[1,0,0,1,-0.001491],[0,1,1,1,-0.001475],[0,1,1,-1,-0.001410],
  [0,1,0,-1,-0.001344],[1,0,0,-1,-0.001335],[0,0,3,1,0.001107],[4,0,0,-1,0.001021],
];
const DISTANCE = [
  [0,0,1,0,-20905.355],[2,0,-1,0,-3699.111],[2,0,0,0,-2955.968],[0,0,2,0,-569.925],[0,1,0,0,48.888],[2,0,-2,0,246.158],
  [2,-1,-1,0,-152.138],[2,0,1,0,-170.733],[2,-1,0,0,-204.586],[0,1,-1,0,-129.620],[1,0,0,0,108.743],[0,1,1,0,104.755],
];
function lune(jde) {
  const t = (jde - 2_451_545) / 36_525;
  const a = [297.8501921 + 445_267.1114034 * t, 357.5291092 + 35_999.0502909 * t,
    134.9633964 + 477_198.8675055 * t, 93.2720950 + 483_202.0175233 * t].map(rad);
  const somme = (termes, onde) => termes.reduce((s, q) => s + q[4] * onde(q[0] * a[0] + q[1] * a[1] + q[2] * a[2] + q[3] * a[3]), 0);
  const moyenne = 218.3164477 + 481_267.88123421 * t;
  const lon = moyenne + somme(LONGITUDE, sin) + 0.003958 * sin(rad(119.75 + 131.849 * t)) + 0.001962 * sin(rad(moyenne) - a[3]);
  return lieu(lon, somme(LATITUDE, sin) - 0.002235 * sin(rad(moyenne)), 385_000.56 + somme(DISTANCE, cos));
}
function observateur(ville, jde) {
  const s = rad(280.46061837 + 360.98564736629 * (jde - DELTA_T / 86_400 - 2_451_545) + ville.lon);
  const l = Math.atan(0.99330562 * Math.tan(rad(ville.lat)));
  return [cos(l) * cos(s), cos(l) * sin(s), sin(l)];
}
const hauteur = (d, ville, jde) => Math.asin(scalaire(fois(d, 1 / longueur(d)), observateur(ville, jde))) / DEG;

/** Plus grande part du diamètre solaire cachée dans la ville, Soleil levé, à 4 h près du maximum mondial. */
function magnitudeSolaire(ville, jde) {
  let mieux = { magnitude: 0, date: dateJulienne(jde) };
  for (let minute = -240; minute <= 240; minute += 2) {
    const t = jde + minute / 1440;
    const o = fois(observateur(ville, t), 6378.14 - 21.39 * sin(rad(ville.lat)) ** 2);
    const s = soleil(t), l = lune(t);
    const vs = sous(fois(s.direction, s.distance), o), vl = sous(fois(l.direction, l.distance), o);
    if (hauteur(vs, ville, t) <= -0.5) continue;
    const ds = longueur(vs), dl = longueur(vl);
    const ecart = Math.acos(min(scalaire(vs, vl) / (ds * dl), 1)), rs = 695_700 / ds, rl = 1737.4 / dl;
    const magnitude = (rs + rl - ecart) / (2 * rs);
    if (magnitude > mieux.magnitude) mieux = { magnitude, date: dateJulienne(t) };
  }
  return { magnitude: min(mieux.magnitude, 1), date: mieux.date };
}

/** Fraction éclairée (0…1), sens et nom (clé de traduction). */
export function aspectLune(date) {
  const jd = jourJulien(date) + DELTA_T / 86_400;
  const ecart = reste(lune(jd).longitude - soleil(jd).longitude, 360);
  const f = (1 - cos(ecart * DEG)) / 2, croit = ecart > 0;
  const nom = f < 0.02 ? 'Nouvelle lune' : f < 0.45 ? (croit ? 'Premier croissant' : 'Dernier croissant')
    : f < 0.55 ? (croit ? 'Premier quartier' : 'Dernier quartier')
      : f < 0.98 ? (croit ? 'Gibbeuse croissante' : 'Gibbeuse décroissante') : 'Pleine lune';
  return { fraction: f, croit, nom };
}

function eclipse(k, solaire, ville, t, heure) {
  const a = parametres(k), { e, m, n } = a;
  if (abs(sin(a.f)) >= 0.36) return null;
  const f = a.f - rad(0.02665 * sin(a.noeud));
  let j = a.moyen + (solaire ? -0.4075 : -0.4065) * sin(n) + (solaire ? 0.1721 : 0.1727) * e * sin(m);
  j += 0.0161 * sin(2 * n) - 0.0097 * sin(2 * f) + 0.0073 * e * sin(n - m) - 0.0050 * e * sin(n + m);
  j += -0.0023 * sin(n - 2 * f) + 0.0021 * e * sin(2 * m) + 0.0012 * sin(n + 2 * f) + 0.0006 * e * sin(2 * n + m);
  j += -0.0004 * sin(3 * n) - 0.0003 * e * sin(m + 2 * f) + 0.0003 * sin(rad(299.77 + 0.107408 * k));
  j += -0.0002 * e * sin(m - 2 * f) - 0.0002 * e * sin(2 * n - m) - 0.0002 * sin(a.noeud);
  let p = 0.2070 * e * sin(m) + 0.0024 * e * sin(2 * m) - 0.0392 * sin(n) + 0.0116 * sin(2 * n);
  p += -0.0073 * e * sin(n + m) + 0.0067 * e * sin(n - m) + 0.0118 * sin(2 * f);
  const q = 5.2207 - 0.0048 * e * cos(m) + 0.0020 * e * cos(2 * m) - 0.3299 * cos(n) - 0.0060 * e * cos(n + m) + 0.0041 * e * cos(n - m);
  const gamma = abs((p * cos(f) + q * sin(f)) * (1 - 0.0048 * abs(cos(f))));
  const u = 0.0059 + 0.0046 * e * cos(m) - 0.0182 * cos(n) + 0.0004 * cos(2 * n) - 0.0005 * cos(m + n);
  const date = dateJulienne(j);
  if (solaire) {
    if (gamma >= 1.5433 + u) return null;
    const cle = gamma > 0.9972 + abs(u) ? 'Éclipse de Soleil partielle' : u < 0 ? 'Éclipse de Soleil totale'
      : u < 0.00464 * sqrt(max(1 - gamma * gamma, 0)) ? 'Éclipse de Soleil hybride' : 'Éclipse de Soleil annulaire';
    const local = magnitudeSolaire(ville, j), visible = local.magnitude > 0.01;
    return {
      date, categorie: 'eclipse', titre: t(cle), visible, solaire: true, heure: true,
      detail: visible ? t("%@ : environ %lld %% du diamètre du Soleil caché, vers %@ (heure locale). Lunettes d'éclipse obligatoires.",
        ville.name, Math.round(local.magnitude * 100), heure(local.date, ville)) : t("Maximum mondial à l'heure indiquée."),
    };
  }
  const penombre = (1.5573 + u - gamma) / 0.5450, ombre = (1.0128 - u - gamma) / 0.5450;
  if (penombre <= 0) return null;
  const [titre, detail] = ombre >= 1 ? [t('Éclipse de Lune totale'), t('La Lune devient rouge cuivré. Sans danger pour les yeux.')]
    : ombre > 0 ? [t('Éclipse de Lune partielle'), t("%lld %% du diamètre de la Lune dans l'ombre.", max(Math.round(ombre * 100), 1))]
      : [t('Éclipse de Lune par la pénombre'), t('Assombrissement très discret.')];
  return { date, categorie: 'eclipse', titre, detail, heure: true, visible: hauteur(lune(j).direction, ville, j) > 0 };
}

function oppositions(debut, fin, t) {
  const lon = (o, j) => { const p = position(o, j); return atan2(-p[2], p[0]); };
  return ['mars', 'jupiter', 'saturn', 'uranus', 'neptune'].flatMap(id => {
    const a = parId[id], trouve = [], ecart = j => reste(lon(parId.earth.orbit, j) - lon(a.orbit, j), 2 * PI);
    let avant = ecart(jours(debut));
    for (let j = jours(debut); j < jours(fin); j++) {
      const apres = ecart(j + 1);
      if (avant < 0 && apres >= 0 && apres - avant < 1) {
        trouve.push({
          date: dateDe(j - avant / (apres - avant)), categorie: 'planet', titre: t("%@ à l'opposition", t(a.name)),
          detail: t(id === 'uranus' || id === 'neptune' ? "Meilleure période pour l'observer, avec jumelles ou télescope."
            : "Meilleure période pour l'observer : visible toute la nuit, à l'œil nu."),
        });
      }
      avant = apres;
    }
    return trouve;
  });
}

const SAISONS = [
  ['Équinoxe de printemps', 'Le jour et la nuit ont presque la même durée.', 2_451_623.80984, 365_242.37404, 0.05169],
  ["Solstice d'été", "Le jour le plus long de l'année dans l'hémisphère nord.", 2_451_716.56767, 365_241.62603, 0.00325],
  ["Équinoxe d'automne", 'Le jour et la nuit ont presque la même durée.', 2_451_810.21715, 365_242.01767, -0.11575],
  ["Solstice d'hiver", "La nuit la plus longue de l'année dans l'hémisphère nord.", 2_451_900.05952, 365_242.74049, -0.06223],
];
/** Maximums habituels, à un jour près. Heure UTC de 23 h à Paris : 21 h en été, 22 h en hiver. */
const ESSAIMS = [['Quadrantides', 0, 3, 22], ['Lyrides', 3, 22, 21], ['Êta aquarides', 4, 6, 21], ['Perséides', 7, 12, 21],
  ['Orionides', 9, 21, 21], ['Léonides', 10, 17, 22], ['Géminides', 11, 14, 22]];

/** `t` traduit une clé française ; `heure` écrit une heure dans le fuseau d'une ville. */
export function evenements(debut, annees, ville, t = x => x, heure = d => d.toISOString()) {
  const fin = new Date(debut.getTime() + annees * 365.25 * 86_400_000), tous = [];
  for (let k = Math.floor(lunaison(debut)) - 1; k <= Math.ceil(lunaison(fin)); k++) {
    for (let phase = 0; phase < 4; phase++) {
      const date = instant(phase, k), e = { date, categorie: 'moon', heure: true };
      if (phase === 2) {
        const km = lune(jourJulien(date) + DELTA_T / 86_400).distance, proche = km < 360_000, rond = Math.round(km / 1000) * 1000;
        e.titre = t(proche ? 'Pleine lune (super lune)' : 'Pleine lune');
        e.detail = t(proche ? 'Lune à environ %lld km : elle paraît plus grande.' : 'Lune à environ %lld km.', rond);
        e.pleine = true;
      } else {
        [e.titre, e.detail] = [['Nouvelle lune', 'Ciel bien noir : idéal pour les étoiles.'], ['Premier quartier', "Visible l'après-midi et en soirée."], ,
          ['Dernier quartier', 'Visible en fin de nuit et le matin.']][phase].map(x => t(x));
      }
      tous.push(e);
    }
    tous.push(eclipse(k, true, ville, t, heure), eclipse(k + 0.5, false, ville, t, heure));
  }
  tous.push(...oppositions(debut, fin, t));
  for (let an = debut.getUTCFullYear(); an <= fin.getUTCFullYear(); an++) {
    const y = (an - 2000) / 1000;
    for (const [nom, detail, base, l, c] of SAISONS) tous.push({ date: dateJulienne(base + l * y + c * y * y), categorie: 'other', titre: t(nom), detail: t(detail) });
    for (const [nom, mois, jour, h] of ESSAIMS) {
      const date = new Date(Date.UTC(an, mois, jour, h));
      tous.push({
        date, categorie: 'other', titre: t('Étoiles filantes : %@', t(nom)),
        detail: t(aspectLune(date).fraction > 0.6 ? 'Maximum vers cette nuit. Lune gênante cette année.' : 'Maximum vers cette nuit, avec un ciel assez sombre.'),
      });
    }
  }
  return tous.filter(e => e && e.date >= debut && e.date <= fin).sort((a, b) => a.date - b.date);
}
