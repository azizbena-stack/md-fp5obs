// Scène 3D : portage de SolarScene.swift et de CameraRig (SolarSceneView.swift) avec Three.js.
import * as THREE from 'three';
import { astres, parId, jours, dateDe, reste, depuisTerre, positionExcentrique, afficher, rayonAffiche, positionsAffichees } from './moteur.js';

export const VITESSES = [1 / 86_400, 1 / 24, 1, 7, 30.44, 121.75];
/** État partagé avec l'interface. selection null = vue d'ensemble ; regard non nul = visite guidée. */
export const etat = { mode: 'cinema', vitesse: 2, pause: false, orbites: true, selection: null, regard: null, jours: jours(new Date()), melange: 0 };
export const dateAffichee = () => dateDe(etat.jours);

const borne = (x, a, b) => Math.min(Math.max(x, a), b);
const couleur = ([r, g, b], k = 1) => new THREE.Color().setRGB(r * k, g * k, b * k, THREE.SRGBColorSpace);
/** Générateur à graine fixe : la même galaxie à chaque lancement. */
function hasard(graine) {
  return () => {
    graine = graine + 0x6D2B79F5 | 0;
    let t = Math.imul(graine ^ graine >>> 15, 1 | graine);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function direction(r) {
  const y = r() * 2 - 1, a = r() * 2 * Math.PI, k = Math.sqrt(1 - y * y);
  return new THREE.Vector3(k * Math.cos(a), y, k * Math.sin(a));
}

/** Caméra en orbite autour de l'origine, avec amorti indépendant de la fréquence d'image. */
class Camera {
  pose = { lacet: 0.5, tangage: 1, log: Math.log(70), hausse: 0, glisse: 0 };
  but = { ...this.pose };
  elan = [0, 0]; elanGlisse = 0; mini = 1.6;
  get distance() { return Math.exp(this.pose.log); }
  avancer(dt) {
    const { pose, but } = this;
    but.lacet += this.elan[0] * dt;
    but.tangage = borne(but.tangage + this.elan[1] * dt, -1.45, 1.45);
    but.glisse = borne(but.glisse + this.elanGlisse * dt, -16, 16);
    const frein = Math.exp(-3.5 * dt), k = 1 - Math.exp(-7 * dt);
    this.elan = this.elan.map(v => v * frein); this.elanGlisse *= frein;
    for (const c of ['lacet', 'tangage', 'hausse', 'glisse']) pose[c] += (but[c] - pose[c]) * k;
    pose.log += (but.log - pose.log) * (1 - Math.exp(-4 * dt));
  }
  arreter() { this.elan = [0, 0]; this.elanGlisse = 0; }
  ensemble() { this.mini = 1.6; this.arreter(); this.but = { lacet: this.but.lacet, tangage: 0.55, log: Math.log(25), hausse: 0, glisse: 0 }; }
  cadrer(id, rayon, azimut, regard) {
    this.mini = rayon * 1.7; this.arreter();
    const s = id === 'saturn';
    const d = rayon * (regard === 'astronaut' ? (s ? 5.2 : 4.1) : regard === 'telescope' ? (s ? 14 : 8) : (s ? 11.5 : 6.5));
    const lacet = id === 'sun' ? this.but.lacet : this.but.lacet + reste(azimut - this.but.lacet, 2 * Math.PI);
    this.but = { lacet, tangage: s ? 0.32 : regard === 'telescope' ? 0.02 : 0.2, log: Math.log(d), hausse: 0.15, glisse: 0 };
  }
  tourner(a) { this.pose.lacet += a; this.but.lacet += a; }
  glisser(dx, dy, parPoint) {
    this.arreter();
    if (parPoint) this.but.glisse = borne(this.but.glisse - dx * parPoint, -16, 16); else this.but.lacet -= dx * 0.006;
    this.but.tangage = borne(this.but.tangage + dy * 0.006, -1.45, 1.45);
  }
  lancer(vx, vy, parPoint) {
    this.elan = [parPoint ? 0 : borne(-vx * 0.0022, -3, 3), borne(vy * 0.0022, -3, 3)];
    this.elanGlisse = parPoint ? -vx * parPoint * 0.4 : 0;
  }
  zoomer(k) { if (k > 0) this.but.log = borne(this.but.log - Math.log(k), Math.log(this.mini), Math.log(75)); }
}

const SOMMET = 'varying vec2 vUv; varying vec3 vN; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/** Nuit et terminateur doux, comme la coque « shade » de l'iPhone, mais dans la même passe : aucun scintillement de loin. */
const GLOBE = `uniform sampler2D map; uniform vec3 soleil; uniform float nuit; varying vec2 vUv; varying vec3 vN;
void main() {
  float jour = 0.010 + 0.990 * pow(smoothstep(-0.14, 1.0, dot(normalize(vN), soleil)), 0.62);
  gl_FragColor = vec4(texture2D(map, vUv).rgb * mix(1.0, jour, nuit), 1.0);
  #include <colorspace_fragment>
}`;
/** Halo : l'iPhone mélange en lumière linéaire, le navigateur en sRGB ; la puissance rapproche les dégradés, le seuil efface le bord. */
const HALO = `uniform sampler2D map; uniform vec3 teinte; uniform float force; varying vec2 vUv;
void main() { gl_FragColor = vec4(teinte, pow(max(texture2D(map, vUv).g - 0.02, 0.0) * force, 0.65)); }`;

export async function creerScene(toile, auChoix) {
  const rendu = new THREE.WebGLRenderer({ canvas: toile, antialias: true, powerPreference: 'high-performance' });
  rendu.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene(), oeil = new THREE.PerspectiveCamera(50, 1, 0.02, 200), rig = new Camera();
  scene.background = new THREE.Color(0);
  const chargeur = new THREE.TextureLoader();
  const image = async (nom, coloree) => {
    const t = await chargeur.loadAsync(`donnees/textures/${nom}`);
    if (coloree) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const [ciel, etoile, anneaux, halo, couronne, ...peaux] = await Promise.all([
    image('sky.jpg', true), image('star.png'), image('rings.png', true), image('halo.png'), image('corona.png'), ...astres.map(a => image(`${a.id}.jpg`, true))]);

  // Longitude 0 de la texture vers +Z, comme sur iPhone.
  const sphere = new THREE.SphereGeometry(1, 96, 48).rotateY(-Math.PI / 2), carre = new THREE.PlaneGeometry(2, 2);
  const noeuds = astres.map((a, k) => {
    const n = { a, support: new THREE.Group(), axe: new THREE.Group(), tour: a.id.length };
    n.globe = new THREE.Mesh(sphere, new THREE.ShaderMaterial({
      vertexShader: SOMMET, fragmentShader: GLOBE, uniforms: { map: { value: peaux[k] }, soleil: { value: new THREE.Vector3(0, 1, 0) }, nuit: { value: a.id === 'sun' ? 0 : 1 } },
    }));
    n.axe.rotation.x = a.axialTilt * Math.PI / 180;
    n.axe.add(n.globe); n.support.add(n.axe);
    if (a.id === 'sun' || a.glow > 0) {
      const teinte = a.id === 'sun' ? [1, 0.74, 0.36] : a.accent;
      n.halo = new THREE.Mesh(carre, new THREE.ShaderMaterial({
        vertexShader: SOMMET, fragmentShader: HALO, transparent: true, depthWrite: false,
        uniforms: { map: { value: a.id === 'sun' ? couronne : halo }, teinte: { value: new THREE.Vector3(...teinte) }, force: { value: a.id === 'sun' ? 1 : a.glow } },
      }));
      n.support.add(n.halo);
    }
    if (a.id === 'saturn') {
      const g = new THREE.RingGeometry(1.24, 2.27, 180, 1), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - 1.24) / 1.03, 0.5);
      n.axe.add(new THREE.Mesh(g.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: anneaux, alphaTest: 0.5, side: THREE.DoubleSide })));
    }
    scene.add(n.support);
    return n;
  });
  const noeud = Object.fromEntries(noeuds.map(n => [n.a.id, n]));

  const fond = new THREE.Group();
  fond.add(new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), new THREE.MeshBasicMaterial({ map: ciel, side: THREE.BackSide, depthWrite: false, depthTest: false })));
  for (const [i, [nombre, taille, teinte]] of [[2600, 0.42, [0.9, 0.9, 0.9]], [260, 0.80, [0.75, 0.85, 1]], [120, 0.90, [1, 0.86, 0.68]]].entries()) {
    const r = hasard(100 + i), g = new THREE.BufferGeometry().setFromPoints(Array.from({ length: nombre }, () => direction(r).multiplyScalar(80)));
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: nombre }, () => couleur(teinte, 0.55 + 0.45 * r()).toArray()).flat(), 3));
    fond.add(new THREE.Points(g, new THREE.PointsMaterial({ size: taille, alphaMap: etoile, vertexColors: true, transparent: true, depthWrite: false, depthTest: false })));
  }
  fond.children.forEach((c, i) => { c.renderOrder = i - 10; c.frustumCulled = false; });
  // Le fond transparent doit passer avant les astres opaques : il a son propre rendu.
  const sceneFond = new THREE.Scene(); sceneFond.add(fond);

  const orbites = [0, 1].flatMap(melange => [true, false].map(large => {
    const m = new THREE.Mesh(tubes(melange, large), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    scene.add(m);
    return { m, melange, large };
  }));
  const ceintures = [[1500, 5.18, 5.50, 1], [1900, 5.42, 5.76, 2]].map(([periode, a, b, graine]) => {
    const m = new THREE.Mesh(asteroides(900, a, b, graine), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    scene.add(m);
    return { m, periode };
  });

  // MARK: Boucle

  let positions = positionsAffichees(etat.jours, etat.melange), suivi = 'sun', ecart = [0, 0, 0], cadre = null, cadreRegard = null, dernier = null, avant = 0;
  const v = new THREE.Vector3(), versSoleil = new THREE.Vector3(), versOeil = new THREE.Vector3();
  const azimut = () => {
    if (etat.regard === 'telescope') { const w = depuisTerre(suivi, etat.jours); if (w) return Math.atan2(-w[0], -w[2]); }
    return (suivi === 'sun' ? 0 : Math.atan2(-positions[suivi][0], -positions[suivi][2])) + 0.85;
  };

  function image3D(maintenant) {
    requestAnimationFrame(image3D);
    const dt = Math.min((maintenant - avant) / 1000, 0.1); avant = maintenant;
    if (dt <= 0) return;
    const parSeconde = etat.pause ? 0 : VITESSES[etat.vitesse];
    etat.jours += dt * parSeconde;
    etat.melange += borne((etat.mode === 'cinema' ? 0 : 1) - etat.melange, -dt / 1.2, dt / 1.2);
    rig.avancer(dt);
    oeil.quaternion.setFromEuler(new THREE.Euler(-rig.pose.tangage, rig.pose.lacet, 0, 'YXZ'));
    oeil.position.set(rig.pose.glisse, -rig.pose.hausse * rig.distance, rig.distance).applyQuaternion(oeil.quaternion);
    oeil.near = borne(rig.distance * 0.02, 0.005, 0.5); oeil.updateProjectionMatrix();

    positions = positionsAffichees(etat.jours, etat.melange);
    const but = etat.selection ?? 'sun';
    if (but !== suivi) { ecart = ecart.map((e, k) => e + positions[suivi][k] - positions[but][k]); suivi = but; }
    ecart = ecart.map(e => e * Math.exp(-dt * 4.5));
    const centre = positions[suivi].map((p, k) => p + ecart[k]);

    for (const n of noeuds) {
      const { id } = n.a, r = rayonAffiche(n.a, etat.melange), p = positions[id];
      n.support.position.set(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]);
      const derriere = suivi === 'sun' || oeil.position.distanceTo(n.support.position) - r * 1.2 > oeil.position.length();
      n.support.visible = id === suivi || (!etat.regard && derriere);
      n.axe.scale.setScalar(r);
      if (id === 'moon') n.axe.rotation.set(0, Math.atan2(positions.earth[0] - p[0], positions.earth[2] - p[2]), 0);
      else {
        n.tour = (n.tour + Math.max(Math.min(parSeconde * 0.8, 0.35), etat.regard ? 0.05 : 0) * dt) % (2 * Math.PI);
        n.globe.rotation.y = n.tour;
      }
      if (id !== 'sun') n.globe.material.uniforms.soleil.value.copy(versSoleil.set(-p[0], -p[1], -p[2]).normalize());
      if (n.halo) {
        n.halo.quaternion.copy(oeil.quaternion);
        n.halo.scale.setScalar(r * (id === 'sun' ? 4 : 1.16));
        if (id !== 'sun') {
          versOeil.copy(oeil.position).sub(n.support.position).normalize();
          n.halo.position.copy(versSoleil).addScaledVector(versOeil, -versSoleil.dot(versOeil)).multiplyScalar(0.045).addScaledVector(versOeil, -0.03).multiplyScalar(r);
        }
      }
    }
    for (const o of orbites) {
      o.m.position.set(-centre[0], -centre[1], -centre[2]);
      o.m.visible = etat.orbites && !etat.regard && suivi !== 'moon' && o.melange === etat.melange && o.large === oeil.position.length() > 9;
    }
    for (const c of ceintures) {
      c.m.position.set(-centre[0], -centre[1], -centre[2]);
      c.m.visible = suivi === 'sun' && etat.regard !== 'telescope';
      c.m.rotation.y = (etat.jours / c.periode % 1) * 2 * Math.PI;
    }
    fond.position.copy(oeil.position);

    if (etat.selection !== cadre || etat.regard !== cadreRegard) {
      cadre = etat.selection; cadreRegard = etat.regard; dernier = null;
      if (cadre) rig.cadrer(cadre, rayonAffiche(parId[cadre], etat.melange), azimut(), cadreRegard); else rig.ensemble();
    }
    // La caméra accompagne l'astre dans sa révolution : le côté éclairé reste face à nous.
    if (cadre) { const a = azimut(); if (dernier !== null) rig.tourner(reste(a - dernier, 2 * Math.PI)); dernier = a; }
    dessiner();
  }
  function dessiner() {
    rendu.autoClear = true; rendu.render(sceneFond, oeil);
    rendu.autoClear = false; rendu.clearDepth(); 
    const f = scene.background; scene.background = null; rendu.render(scene, oeil); scene.background = f;
  }

  // MARK: Gestes. En vue d'ensemble, un doigt déplace la vue ; deux doigts tournent et zooment.

  const doigts = new Map();
  let bouge = 0, vitesse = [0, 0], quand = 0, deux = false;
  const parPoint = () => etat.selection === null && !deux ? 2 * rig.distance * Math.tan(25 * Math.PI / 180) / Math.max(toile.clientHeight, 1) : 0;
  const milieu = () => {
    const d = [...doigts.values()], x = d.reduce((s, p) => s + p[0], 0) / d.length, y = d.reduce((s, p) => s + p[1], 0) / d.length;
    return [x, y, d.length > 1 ? Math.hypot(d[0][0] - d[1][0], d[0][1] - d[1][1]) : 0];
  };
  toile.addEventListener('pointerdown', e => {
    toile.setPointerCapture(e.pointerId);
    if (!doigts.size) { bouge = 0; deux = e.button === 2; vitesse = [0, 0]; }
    doigts.set(e.pointerId, [e.clientX, e.clientY]);
    if (doigts.size > 1) deux = true;
  });
  toile.addEventListener('pointermove', e => {
    if (!doigts.has(e.pointerId)) return;
    const [x0, y0, d0] = milieu();
    doigts.set(e.pointerId, [e.clientX, e.clientY]);
    const [x, y, d] = milieu(), dx = x - x0, dy = y - y0, dt = Math.max(e.timeStamp - quand, 1) / 1000;
    quand = e.timeStamp; bouge += Math.hypot(dx, dy) + Math.abs(d - d0);
    if (bouge < 6) return;
    rig.glisser(dx, dy, parPoint());
    if (d0 && d) rig.zoomer(d / d0);
    vitesse = [0.6 * vitesse[0] + 0.4 * dx / dt, 0.6 * vitesse[1] + 0.4 * dy / dt];
  });
  const lever = e => {
    if (!doigts.delete(e.pointerId) || doigts.size) return;
    if (e.type === 'pointerup' && bouge < 6) { const id = viser(e.clientX, e.clientY); if (id) auChoix(id); }
    else if (e.timeStamp - quand < 80) rig.lancer(...vitesse, parPoint());
  };
  toile.addEventListener('pointerup', lever);
  toile.addEventListener('pointercancel', lever);
  toile.addEventListener('contextmenu', e => e.preventDefault());
  toile.addEventListener('dblclick', () => auChoix(null));
  toile.addEventListener('wheel', e => { e.preventDefault(); rig.zoomer(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });

  /** Astre sous le doigt, sinon le plus proche à moins de 32 points : Mercure ne fait que quelques pixels. */
  function viser(x, y) {
    let mieux = null;
    for (const n of noeuds) {
      if (!n.support.visible) continue;
      v.copy(n.support.position).project(oeil);
      if (v.z > 1) continue;
      const loin = oeil.position.distanceTo(n.support.position);
      const rayon = n.axe.scale.x / loin / Math.tan(25 * Math.PI / 180) * toile.clientHeight / 2;
      const d = Math.hypot((v.x + 1) / 2 * toile.clientWidth - x, (1 - v.y) / 2 * toile.clientHeight - y);
      const note = d < rayon ? loin / 1e3 : d < 32 ? 1 + d : Infinity;
      if (note < (mieux?.note ?? Infinity)) mieux = { id: n.a.id, note };
    }
    return mieux?.id;
  }

  const ajuster = () => { rendu.setSize(innerWidth, innerHeight, false); oeil.aspect = innerWidth / innerHeight; oeil.updateProjectionMatrix(); };
  addEventListener('resize', ajuster); ajuster();
  rig.ensemble();
  requestAnimationFrame(image3D);
}

/** Les huit orbites en un maillage : tubes à section triangulaire, larges de loin, fins de près. */
function tubes(melange, large) {
  const pos = [], teintes = [], index = [], N = 256, p = new THREE.Vector3(), dehors = new THREE.Vector3();
  for (const a of astres) {
    if (!a.orbit || a.id === 'moon') continue;
    const base = pos.length / 3, c = couleur(a.accent, 0.62).toArray();
    for (let k = 0; k <= N; k++) {
      p.fromArray(afficher(positionExcentrique(a.orbit, k % N / N * 2 * Math.PI), a, melange));
      dehors.copy(p).normalize();
      const e = large ? Math.max(0.008, 0.0016 * p.length()) : 0.0014;
      for (let s = 0; s < 3; s++) {
        const t = s / 3 * 2 * Math.PI, x = Math.cos(t) * e;
        pos.push(p.x + dehors.x * x, p.y + dehors.y * x + Math.sin(t) * e, p.z + dehors.z * x); teintes.push(...c);
        if (k < N) { const i = base + k * 3 + s, j = base + k * 3 + (s + 1) % 3; index.push(i, i + 3, j, j, i + 3, j + 3); }
      }
    }
  }
  return maillage(pos, teintes, index);
}

/** Octaèdres irréguliers, éclairage du Soleil figé par facette. */
function asteroides(nombre, a, b, graine) {
  const pos = [], teintes = [], r = hasard(graine), q = new THREE.Quaternion();
  const coins = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];
  const faces = [[0, 1, 2], [2, 1, 3], [3, 1, 5], [5, 1, 0], [2, 4, 0], [3, 4, 2], [5, 4, 3], [0, 4, 5]];
  for (let k = 0; k < nombre; k++) {
    const t = r() * 2 * Math.PI, d = a + (b - a) * r(), centre = new THREE.Vector3(Math.cos(t) * d, (r() + r() - 1) * 0.16, Math.sin(t) * d);
    const taille = 0.007 + 0.022 * r() ** 4;
    q.setFromAxisAngle(direction(r), r() * 2 * Math.PI);
    const forme = coins.map(c => new THREE.Vector3(...c).multiplyScalar((0.65 + 0.5 * r()) * taille).applyQuaternion(q));
    for (const f of faces) {
      const [x, y, z] = f.map(i => forme[i]), normale = y.clone().sub(x).cross(z.clone().sub(x)).normalize();
      const lumiere = 0.1 + 0.9 * Math.max(-normale.dot(centre) / centre.length(), 0.06) * (0.7 + 0.3 * r()), c = couleur([0.80, 0.74, 0.67], lumiere).toArray();
      for (const s of [x, y, z]) { pos.push(s.x + centre.x, s.y + centre.y, s.z + centre.z); teintes.push(...c); }
    }
  }
  return maillage(pos, teintes);
}
function maillage(pos, teintes, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(teintes, 3));
  if (index) g.setIndex(index);
  return g;
}
