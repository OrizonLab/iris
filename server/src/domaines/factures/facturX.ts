import type { Prisma } from '@prisma/client';
import { decimalToNumber } from '../../commun/montants';
import { type DonneesPdf, type PdfProduit, estRefusPdf, refusPdf } from '../documents/productionPdf';
import { libellePays } from '../clients/pays';
import { formatDateFacture } from './metier';
import { LIBELLES_MOYEN_REGLEMENT } from '../reglements/metier';
import { dansLeCircuit } from './controleFactureElectronique';
import { CODES_MOYEN_PAIEMENT, CODES_VIREMENT, ecrireCii } from './fichierCii';
import { type ModeleCanonique, lireModeleCanonique } from './modeleCanonique';
import { adresseLivraisonImprimee } from './enTete';
import { libelleCategorie } from '../tvaZeroUnites/metier';
import { tauxImprime } from './lignesTva';
import { rendreDocumentFacturePdf } from './pdf';
import { lireFacturePdf } from './productionPdf';

// Factur-X d'une pièce émise (lot FE-3b ; cadrage version 2 de #1146, § « FE-3b », précisé par le commentaire 8253494251) :
// PDF/A-3b qui reprend la mise en page du PDF de la facture, à l'état d'émission seulement, et joint le fichier CII de FE-3a.
// Comme le PDF (./productionPdf.ts), en deux étapes, sans droit ni verrou : la route garde les siens. La lecture refuse comme le
// PDF (404 hors périmètre, 409 pièce sans document), puis en 409 une pièce hors du circuit de la facture électronique (même
// borne que le fichier CII : type de client copié « B2B France ») et un fichier CII impossible (message du générateur).
export const REFUS_HORS_CIRCUIT = 'Factur-X indisponible : seule une pièce émise pour un client « B2B France » a un fichier de facture électronique.';

export async function lireFacturX(tx: Prisma.TransactionClient, id: string, visibles: Prisma.FactureWhereInput = {}) {
  const lu = await lireFacturePdf(tx, id, visibles);
  if (estRefusPdf(lu)) return lu;
  const modele = await lireModeleCanonique(tx, id);
  if (!modele || !dansLeCircuit(modele)) return refusPdf(409, REFUS_HORS_CIRCUIT);
  try {
    return { ...lu, modele, xml: ecrireCii(modele) };
  } catch (error) {
    return refusPdf(409, error instanceof Error ? error.message : 'Fichier CII impossible.');
  }
}

export type FacturXLu = DonneesPdf<typeof lireFacturX>;

// Catégorie du taux normal ou réduit (UNTDID 5305) : la seule que le taux imprimé suffit à dire.
const CATEGORIE_TAUX_NORMAL = 'S';
const pays = (code: string | null | undefined) => (code ? `${libellePays(code) ?? code} (${code})` : null);
const adresse = (a: NonNullable<ModeleCanonique['livraison']['lieu']>) =>
  [a.ligne1, a.ligne2, [a.codePostal, a.ville].filter(Boolean).join(' '), pays(a.codePays)].filter(Boolean).join(', ');
const moyen = (code: string) => {
  const libelle = LIBELLES_MOYEN_REGLEMENT[code] ?? code;
  return libelle.charAt(0).toUpperCase() + libelle.slice(1);
};

// Bloc « Facture électronique » (EX-08 ; avis de l'expert-comptable sur le cadrage, § 2.5) : les données du fichier CII que le
// reste du document n'imprime pas, lues du même modèle canonique que le fichier, pour qu'une donnée du fichier se retrouve dans
// le lisible. Une valeur de liste s'imprime en clair (moyen de paiement, pays avec son code) ; les identifiants de schéma ne
// portent aucune donnée de facture et ne s'impriment pas (lecture de l'avis, V-FE3-6). Lieu de livraison (BG-15) : quand la mise
// en page l'imprime déjà, « Adresse de livraison : … » (facture B ou M livrée ailleurs que sur le site de facturation ;
// enTete.ts, adresseLivraisonImprimee), le bloc n'en ajoute que le pays (BT-80), que cette ligne omet pour la France, au lieu
// de répéter l'adresse sous un autre nom. Exception décidée par Nelson : l'échéance d'un avoir (BT-9), que le fichier porte
// (BR-CO-25), égale à sa date, et que l'en-tête ne lit que sous « Émis le », s'imprime aussi dans le bloc sous son propre
// libellé (R-1149-2, réponse de Nelson du 31-12-2026, « Imprimer la date au Factur-X seul » ; le PDF ordinaire reste sans
// échéance, RC-10 a).
export function donneesFactureElectronique(m: ModeleCanonique, { adresseLivraisonDejaImprimee = false } = {}): string[] {
  // IBAN et BIC (BG-17 : BT-84, BT-86) : le fichier ne les écrit que pour un virement (./fichierCii.ts) ; le bloc non plus.
  const virement = !!m.paiement && CODES_VIREMENT.includes(CODES_MOYEN_PAIEMENT[m.paiement.moyen]);
  const lignes: (string | null)[] = [
    m.vendeur?.siren ? `SIREN du vendeur : ${m.vendeur.siren}` : null,
    m.vendeur?.adresseElectronique ? `Adresse électronique du vendeur (statuts de la facture) : ${m.vendeur.adresseElectronique}` : null,
    m.vendeur?.adresse.codePays ? `Pays du vendeur : ${pays(m.vendeur.adresse.codePays)}` : null,
    m.acheteur.siret ? `SIRET du client : ${m.acheteur.siret}` : null,
    m.acheteur.adresseElectronique ? `Adresse électronique de facturation du client : ${m.acheteur.adresseElectronique}` : null,
    m.acheteur.adresse.codePays ? `Pays du client : ${pays(m.acheteur.adresse.codePays)}` : null,
    m.livraison.lieu && !adresseLivraisonDejaImprimee ? `Lieu de livraison : ${adresse(m.livraison.lieu)}` : null,
    m.livraison.lieu?.codePays && adresseLivraisonDejaImprimee ? `Pays de livraison : ${pays(m.livraison.lieu.codePays)}` : null,
    // Même condition que le fichier, qui écrit BT-9 dès qu'il est renseigné (./fichierCii.ts) ; même format que « Émis le ».
    m.codeType === '381' && m.dateEcheance ? `Date d’échéance : ${formatDateFacture(m.dateEcheance)}` : null,
    m.paiement ? `Moyen de paiement : ${moyen(m.paiement.moyen)}` : null,
    virement && m.paiement?.iban ? `IBAN : ${m.paiement.iban}` : null,
    virement && m.paiement?.bic ? `BIC : ${m.paiement.bic}` : null,
    // Libellé de référence de l'administration (avis de l'expert-comptable du 12-12-2026 sur #837, N-7 ; QK-R4).
    m.exigibiliteDebits ? 'Option pour le paiement de la taxe d’après les débits' : null,
    // Catégorie de TVA de chaque entrée de la ventilation autre que S (BT-118, et BT-151 de ses lignes : un taux ne réunit qu'une
    // catégorie, modeleCanonique.ts, R-D), en clair avec son code (avis de l'expert-comptable, § 2.5, point 1) ; S se lit par le
    // taux. Puis son motif d'exonération (BT-120, BT-121), que la mention imprimée sous une ligne ou sous « TVA 0 % sur … » ne
    // reprend pas forcément mot pour mot. O n'a pas de taux dans le fichier (BT-119 omis) : il s'imprime au taux de la pièce, 0 %.
    ...(m.ventilation ?? []).filter((v) => v.categorie !== CATEGORIE_TAUX_NORMAL).flatMap((v) => [
      `Catégorie de TVA à ${tauxImprime(v.taux ?? 0)} : ${libelleCategorie(v.categorie)}`,
      v.motifTexte || v.motifCode ? `Motif d’exonération de la TVA : ${[v.motifTexte, v.motifCode ? `(${v.motifCode})` : null].filter(Boolean).join(' ')}` : null,
    ]),
  ];
  return lignes.filter((ligne): ligne is string => ligne !== null);
}

export async function rendreFichierFacturX({ facture, apresReduction, modele, xml }: FacturXLu): Promise<PdfProduit> {
  // Daté de l'instant d'émission : deux lectures de la pièce donnent le même document.
  const { identiteEmetteur, ...piece } = facture;
  const date = new Date(facture.emisLe ?? facture.dateEmission);
  const pdf = await rendreDocumentFacturePdf({ ...decimalToNumber(piece), identiteEmetteur }, null, apresReduction, { xml, date, donnees: donneesFactureElectronique(modele, { adresseLivraisonDejaImprimee: adresseLivraisonImprimee(facture).length > 0 }) });
  return { pdf, nomFichier: `${facture.numero}-factur-x.pdf` };
}
