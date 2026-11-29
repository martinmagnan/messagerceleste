#!/usr/bin/env node
// Pose un champ provisoire sur la carte du ciel pour chaque fiche de la galerie qui n'en a pas encore :
// centre et échelle tirés de la liste CIBLES de scripts/pixinsight/carte_solve.js, taille de l'image
// d'origine, sans rotation (nord en haut). Les fiches DSW (site de développement seulement) vont dans
// src/data/galerie-champs-dsw.json, hors git ; les autres dans src/data/galerie-champs.json.
// Les champs exacts viennent ensuite de PixInsight (scripts/importer-champs.mjs), qui les remplace.
//
//   node scripts/champs-provisoires.mjs

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FICHIER = path.join(ROOT, 'src/data/galerie-champs.json');
const FICHIER_DSW = path.join(ROOT, 'src/data/galerie-champs-dsw.json');
const lire = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const champs = lire(FICHIER);
const champsDsw = lire(FICHIER_DSW);

// { slug: "x", ra: 1.2, dec: -3.4, res: 0.0006 } : res = degrés par pixel de la version 2200 px.
const solve = readFileSync(path.join(ROOT, 'scripts/pixinsight/carte_solve.js'), 'utf8');
const cibles = Object.fromEntries([...solve.matchAll(/slug:\s*"([^"]+)",\s*ra:\s*([-\d.]+),\s*dec:\s*([-\d.]+),\s*res:\s*([-\d.]+)/g)]
  .map(([, slug, ra, dec, res]) => [slug, { ra: +ra, dec: +dec, res: +res }]));

const rad = Math.PI / 180;
const arrondi = (v) => Math.round(v * 10000) / 10000;
// Projection gnomonique inverse : décalage (est, nord) en degrés sur le plan tangent → [ad, déc].
function versCiel(ra0, dec0, est, nord) {
  const x = est * rad, y = nord * rad, d0 = dec0 * rad;
  const rho = Math.hypot(x, y);
  if (!rho) return [arrondi(ra0), arrondi(dec0)];
  const c = Math.atan(rho);
  const dec = Math.asin(Math.cos(c) * Math.sin(d0) + (y * Math.sin(c) * Math.cos(d0)) / rho);
  const ra = ra0 + Math.atan2(x * Math.sin(c), rho * Math.cos(d0) * Math.cos(c) - y * Math.sin(d0) * Math.sin(c)) / rad;
  return [arrondi(((ra % 360) + 360) % 360), arrondi(dec / rad)];
}

const PAS = 8; // points par côté, comme champs_galerie.js
let n = 0;
const sansCible = [];
for (const f of readdirSync(path.join(ROOT, 'src/data/galerie')).filter((f) => f.endsWith('.json'))) {
  const g = JSON.parse(readFileSync(path.join(ROOT, 'src/data/galerie', f), 'utf8'));
  const cible = g.dev ? champsDsw : champs;
  if (cible[g.slug]) continue;
  const c = cibles[g.slug];
  const img = g.images?.find((i) => i.kind === 'image');
  if (!c || !img?.width) { sansCible.push(g.slug); continue; }
  const L = c.res * 2200, H = (L * img.height) / img.width; // champ en degrés
  // Point de l'image (u, v de 0 à 1, origine en haut à gauche) ; l'est est à gauche.
  const pt = (u, v) => versCiel(c.ra, c.dec, (0.5 - u) * L, (0.5 - v) * H);
  const contour = [];
  for (let k = 0; k < PAS; k++) contour.push(pt(k / PAS, 0));
  for (let k = 0; k < PAS; k++) contour.push(pt(1, k / PAS));
  for (let k = 0; k < PAS; k++) contour.push(pt(1 - k / PAS, 1));
  for (let k = 0; k < PAS; k++) contour.push(pt(0, 1 - k / PAS));
  cible[g.slug] = { provisoire: true, centre: [c.ra, c.dec], coins: [pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 1)], contour };
  n++;
}
writeFileSync(FICHIER, JSON.stringify(champs, null, 1) + '\n');
if (Object.keys(champsDsw).length) writeFileSync(FICHIER_DSW, JSON.stringify(champsDsw, null, 1) + '\n');
console.log(`${n} champs provisoires ajoutés.` + (sansCible.length ? ` Sans centre dans carte_solve.js : ${sansCible.join(', ')}` : ''));
