import { normaliseurFacturX, type Normaliseur } from '../documents/gabarit';
import type { ModeleCanonique } from './modeleCanonique';

// Refus des signes que le Factur-X n'imprime pas (lot FE-3c-3 ; #1146 : précisions du cadrage de FE-3c-3, commentaire
// 8265591217 ; cadrage de FE-3c v2, N2 : le refus suit le réglage).
//
// Réponse de Nelson du 31-12-2026 (18:18:46 UTC) à la carte R-1149-1 « Refuser l'émission d'une facture B2B portant un signe
// que le Factur-X n'imprime pas ? » : « Refus à l'émission avec remplacement » : FE-3c refuse avant le numéro une pièce B2B
// portant ⌀, ℃, ㎡ ou un émoji et propose Ø, °C, m² ; le fichier et le PDF restent identiques.
//
// Avis de l'expert-comptable sur FE-3b (#1149, § 2.5) : un « ? » imprimé ne porte pas l'information du fichier CII (R-1149-1,
// non conforme dans ce cas limite) ; les équivalents de même sens (≤ en <=, μ en µ) sont acceptables. Un signe est donc
// refusé quand le normaliseur du Factur-X (normaliseurFacturX, celui de l'impression) le remplace par « ? » ; un groupe de
// caractères (émoji composé, drapeau, lettre et marque combinante) est jugé et nommé entier.

// Remplacements proposés : ceux de l'avis, § 2.5. Pour un autre signe, le refus dit de le retirer ou de l'écrire en lettres.
export const REMPLACEMENTS_SIGNES = new Map<string, string>([['⌀', 'Ø'], ['∅', 'Ø'], ['℃', '°C'], ['㎡', 'm²'], ['㎥', 'm³']]);
const SIGNES_NOMMES_MAX = 10;
const LIEUX_NOMMES_MAX = 3;
const segmenteur = new Intl.Segmenter('fr', { granularity: 'grapheme' });

// Lieu d'un texte du modèle canonique, dit comme à l'écran (référence du bon de commande : libellé de l'en-tête du brouillon,
// EnTeteFacture.tsx, et du PDF, enTete.ts). La consigne finale ne promet pas une correction sur le brouillon de ce qui y est
// copié à sa création (désignation d'une ligne, raison sociale du client ; routesBrouillon.ts, routesLignes.ts).
// Une ligne est nommée par son rang (BT-126, ordre + 1), comme ses libellés d'unité et les refus de FE-2d-3b ; une note par le
// libellé de son champ à l'écran « Mentions légales et CGV » (PMT, PMD, AAB : modeleCanonique.ts).
const NOTES: Record<string, string> = { PMT: 'indemnité forfaitaire pour frais de recouvrement', PMD: 'pénalités de retard', AAB: 'conditions d’escompte' };
function lieu(chemin: (string | number)[], modele: ModeleCanonique): string {
  const [tete, rang] = chemin;
  if (tete === 'lignes' && typeof rang === 'number') return `ligne ${modele.lignes[rang]?.rang ?? rang + 1}`;
  if (tete === 'notes' && typeof rang === 'number') return NOTES[modele.notes[rang]?.code] ?? 'mentions légales';
  const lieux: Record<string, string> = {
    acheteur: 'client', vendeur: 'société', livraison: 'lieu de livraison', referenceAchat: 'référence du bon de commande',
    paiement: 'paiement', factureAnterieure: 'facture d’origine', cadre: 'catégorie d’opération', ventilation: 'ventilation de la TVA',
  };
  return lieux[String(tete)] ?? 'pièce';
}

// Chaque texte du modèle, hors du contexte interne d'Iris (type de client, origine), qui n'est ni écrit ni imprimé.
function parcourir(valeur: unknown, chemin: (string | number)[], rappel: (texte: string, chemin: (string | number)[]) => void) {
  if (typeof valeur === 'string') rappel(valeur, chemin);
  else if (Array.isArray(valeur)) valeur.forEach((element, rang) => parcourir(element, [...chemin, rang], rappel));
  else if (valeur && typeof valeur === 'object') {
    for (const [cle, sous] of Object.entries(valeur)) if (!(chemin.length === 0 && cle === 'contexte')) parcourir(sous, [...chemin, cle], rappel);
  }
}

// Texte imprimé au Factur-X pour une donnée du fichier sans y être écrit tel quel : le libellé d'unité d'une ligne, qui
// représente BT-130 dans le lisible de FE-3b (le modèle ne porte que son code UN/ECE).
export type TexteImprime = { texte: string; lieu: string };

// Signes qu'un normaliseur d'impression remplace par « ? », chacun avec ses lieux, dans l'ordre des textes. Commun au refus
// du Factur-X (ci-dessous) et au signal des signes du PDF ordinaire sur le brouillon (./signalSignesPdf.ts, R-1157-2).
// `memo` (propre à un normaliseur) garde les signes d'un texte déjà parcouru, dans leur ordre de rencontre : le signal d'une
// liste ne reparcourt pas, pour chaque brouillon, les textes communs à tous (société, mentions légales et CGV, régularisation).
export function signesDesTextes(textes: TexteImprime[], normaliser: Normaliseur, memo?: Map<string, string[]>): Map<string, string[]> {
  const signes = new Map<string, string[]>();
  for (const { texte, lieu: ou } of textes) {
    let trouves = memo?.get(texte);
    if (!trouves) {
      const vus = new Set<string>();
      for (const { segment } of segmenteur.segment(texte.normalize('NFC').replace(/\r\n?/g, '\n'))) {
        if (segment === '?' || vus.has(segment) || !normaliser(segment).includes('?')) continue;
        vus.add(segment);
      }
      trouves = [...vus];
      memo?.set(texte, trouves);
    }
    for (const segment of trouves) {
      const lieux = signes.get(segment) ?? [];
      if (!lieux.includes(ou)) lieux.push(ou);
      signes.set(segment, lieux);
    }
  }
  return signes;
}

// Signes que le Factur-X imprimerait « ? », chacun avec ses lieux, dans l'ordre du modèle, puis des autres textes imprimés.
export function signesNonImprimes(modele: ModeleCanonique, autres: TexteImprime[] = []): Map<string, string[]> {
  const textes: TexteImprime[] = [];
  parcourir(modele, [], (texte, chemin) => textes.push({ texte, lieu: lieu(chemin, modele) }));
  return signesDesTextes([...textes, ...autres], normaliseurFacturX());
}

// Un signe invisible (contrôle, mise en forme, séparateur, marque combinante seule) est nommé par ses points de code.
export const signeInvisible = (signe: string) => /^[\p{C}\p{Z}\p{M}]+$/u.test(signe);
const invisible = signeInvisible;
export const nomSigne = (signe: string) => (invisible(signe)
  ? [...signe].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ')
  : `« ${signe} »`);
export const consigneSigne = (signe: string) => {
  const remplacement = REMPLACEMENTS_SIGNES.get(signe);
  if (remplacement) return `à remplacer par « ${remplacement} »`;
  return invisible(signe) ? 'à retirer' : 'à retirer ou à écrire en toutes lettres';
};

// Liste des signes, dix au plus, chacun avec trois lieux au plus et sa consigne, suivie d'une marque éventuelle (le signal du
// brouillon, ./signalSignesPdf.ts, y marque les signes que ce refus relèverait).
export function listeSignes(signes: Map<string, string[]>, marque: (signe: string) => string = () => ''): string {
  const entrees = [...signes].slice(0, SIGNES_NOMMES_MAX).map(([signe, lieux]) => {
    const ou = lieux.slice(0, LIEUX_NOMMES_MAX).join(', ') + (lieux.length > LIEUX_NOMMES_MAX ? ', …' : '');
    return `${nomSigne(signe)} (${invisible(signe) ? 'caractère invisible, ' : ''}${ou}), ${consigneSigne(signe)}${marque(signe)}`;
  });
  const suite = signes.size > SIGNES_NOMMES_MAX ? ' ; …' : '';
  return `${entrees.join(' ; ')}${suite}`;
}

// Brouillon émis à la main, qui reste brouillon après le refus (ni avoir, créé émis, ni facturation automatique, qui annule
// la création) : renvoi à l'abandon du brouillon (lot V1 de #352), sans promettre que recréer la facture corrige une désignation reprise d'un devis signé (C1 du contrôle du cadrage, R-352-2 de l'avis de l'expert).
export const SUITE_SIGNES_ABANDON = ' : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle';
export function refusSignes(signes: Map<string, string[]>, brouillonReste = false): string {
  return `Contrôle de la facture électronique : émission refusée, le Factur-X n’imprimerait pas ${signes.size > 1 ? 'ces signes' : 'ce signe'} : ${listeSignes(signes)}. Corrigez le texte là où il se saisit, puis émettez de nouveau ; sur un brouillon, la désignation d’une ligne et la raison sociale du client, copiées à sa création, ne se corrigent pas${brouillonReste ? SUITE_SIGNES_ABANDON : ''}.`;
}

// Signes de la pièce absents de sa facture d'origine (règle de Q1 A pour un avoir) ; tous, sans origine.
export function signesPropres(modele: ModeleCanonique, origine: ModeleCanonique | null, autres: TexteImprime[] = [], autresOrigine: TexteImprime[] = []): Map<string, string[]> {
  const signes = signesNonImprimes(modele, autres);
  if (!origine || !signes.size) return signes;
  const connus = signesNonImprimes(origine, autresOrigine);
  return new Map([...signes].filter(([signe]) => !connus.has(signe)));
}
