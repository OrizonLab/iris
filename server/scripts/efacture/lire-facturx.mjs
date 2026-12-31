// Lecture d'un Factur-X d'Iris (lot FE-3b), sans dépendance : le travail de CI « Facturation électronique — validation » ne lance
// pas `npm ci`. Le PDF est celui de PDFKit (objets à plat, sans flux d'objets) : chaque objet est lu avec son dictionnaire et
// son flux, décompressé s'il est en FlateDecode. Valeurs attendues : celles de src/domaines/factures/joindreFacturX.ts
// (spécification Factur-X), recopiées ici parce que l'outil ne compile pas le serveur.
import { inflateSync } from 'node:zlib';

export const ATTENDU = {
  nomFichier: 'factur-x.xml',
  relation: 'Alternative',
  xmp: { DocumentType: 'INVOICE', DocumentFileName: 'factur-x.xml', Version: '1.0', ConformanceLevel: 'EN 16931' },
};

// Objets du PDF : numéro, dictionnaire (texte latin-1) et flux décompressé, ou null sans flux.
export function objetsPdf(octets) {
  const texte = octets.toString('latin1');
  const objets = [];
  const motif = /(\d+) 0 obj\s*<<([\s\S]*?)>>\s*(stream\r?\n|endobj)/g;
  for (let m = motif.exec(texte); m; m = motif.exec(texte)) {
    const [, numero, dictionnaire, suite] = m;
    let flux = null;
    if (suite.startsWith('stream')) {
      const longueur = /\/Length (\d+)/.exec(dictionnaire);
      const debut = m.index + m[0].length;
      if (longueur) {
        const brut = octets.subarray(debut, debut + Number(longueur[1]));
        flux = /\/Filter \/FlateDecode/.test(dictionnaire) ? inflateSync(brut) : brut;
        motif.lastIndex = debut + Number(longueur[1]);
      }
    }
    objets.push({ numero: Number(numero), dictionnaire, flux });
  }
  return objets;
}

const chaine = (dictionnaire, cle) => {
  const m = new RegExp(`/${cle} \\(([^)]*)\\)`).exec(dictionnaire);
  return m ? m[1] : null;
};

// Fichier joint, relation et métadonnées XMP d'un Factur-X ; erreurs : écarts à la spécification, en français.
export function lireFacturX(octets) {
  const objets = objetsPdf(octets);
  const erreurs = [];
  const fichiers = objets.filter((o) => /\/Type \/Filespec/.test(o.dictionnaire));
  const joints = objets.filter((o) => /\/Type \/EmbeddedFile\b/.test(o.dictionnaire));
  if (fichiers.length !== 1 || joints.length !== 1) erreurs.push(`un seul fichier joint attendu (${fichiers.length} déclaré(s), ${joints.length} flux)`);
  const fichier = fichiers[0] ?? null;
  const nom = fichier ? chaine(fichier.dictionnaire, 'F') : null;
  const relation = fichier ? (/\/AFRelationship \/(\w+)/.exec(fichier.dictionnaire)?.[1] ?? null) : null;
  if (nom !== ATTENDU.nomFichier) erreurs.push(`fichier joint « ${nom} » au lieu de « ${ATTENDU.nomFichier} »`);
  if (relation !== ATTENDU.relation) erreurs.push(`relation « ${relation} » au lieu de « ${ATTENDU.relation} »`);
  if (!objets.some((o) => /\/Type \/Catalog/.test(o.dictionnaire) && /\/AF \[/.test(o.dictionnaire))) erreurs.push('catalogue sans tableau AF');
  const metadonnees = objets.find((o) => /\/Type \/Metadata/.test(o.dictionnaire) && o.flux);
  const xmp = metadonnees ? metadonnees.flux.toString('utf8') : '';
  for (const [cle, valeur] of Object.entries(ATTENDU.xmp)) {
    if (!xmp.includes(`<fx:${cle}>${valeur}</fx:${cle}>`)) erreurs.push(`XMP : fx:${cle} différent de « ${valeur} »`);
  }
  if (!xmp.includes('<pdfaid:part>3</pdfaid:part>')) erreurs.push('XMP : pdfaid:part différent de 3');
  if (!xmp.includes('<pdfaSchema:prefix>fx</pdfaSchema:prefix>')) erreurs.push('XMP : schéma d’extension Factur-X absent');
  return { xml: joints[0]?.flux ? joints[0].flux.toString('utf8') : null, nom, relation, erreurs };
}
