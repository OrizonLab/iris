import type { Prisma } from '@prisma/client';
import { TYPE_CLIENT_PARTICULIER } from '../clients/metier';
import { A_COMPLETER, categorieManquante, donneesObligatoiresManquantes, ecartsDuFormat, lireModeleCanonique, ri1Manquant, type Ecart, type Manque, type ModeleCanonique } from './modeleCanonique';
import { FichierCiiImpossible, ecrireCii } from './fichierCii';
import { REFUS_FICHIER_TROP_VOLUMINEUX, refusFichierImpossible, refusValidateur, validerAupresDuValidateur } from './validateurOfficiel';
import { refusSignes, signesPropres, type TexteImprime } from './signesFacturX';

// Contrôle de la facture électronique avant le numéro (lot FE-2d-3b ; cadrage du 14-12-2026, B1 et B2 du contrôle de
// cohérence appliquées). Appelé dans la transaction de l'émission d'une facture (POST /api/factures/:id/emettre), de l'avoir
// total (POST …/annuler) et de l'avoir partiel (POST …/avoirs), après les copies et la prise du numéro, avant la validation :
// il relit la pièce telle qu'elle serait figée (lireModeleCanonique) et lève une erreur qui annule toute la transaction. La
// séquence étant une table (SequenceFacture, SequenceAvoir), un refus ne consomme aucun numéro ; aucune copie, écriture ni
// entrée de journal ne reste (fiche FE de docs/FACTURATION-ELECTRONIQUE-CIBLE.md, § 4.2 : « numéro candidat pris dans la
// transaction d'émission » ; « échec → refus, transaction annulée, aucun numéro consommé »).
//
// - Réglage de la société activé (CompanySettings.controleFactureElectronique, FE-2 Q1 A : « Le refus avant le numéro
//   n'agit que si un réglage de la société est activé (désactivé par défaut, journalisé) ») : refus d'une pièce dont le type
//   de client copié est « B2B France » (périmètre du signal de FE-2d-3a ; « Entité publique » et « Association » exclues,
//   choix par défaut, à confirmer ; B2 du contrôle de cohérence) à laquelle manque une donnée de donneesObligatoiresManquantes
//   ou qui porte un écart du format (ecartsDuFormat : BR-CO-17 à 0,01 € près, BR-O-11, BR-O-12). Le code d'unité manquant
//   (BT-130) est dans la liste : l'unité sans code est refusée avec elle (report de FE-2b-1).
// - Toujours, sans réglage (RI-1, correctif 1 de l'avis de l'expert-comptable sur #888) : refus d'une pièce d'un client
//   « B2B UE » qui porte une ligne K ou AE sans numéro de TVA du client. Réponse de Nelson du 14-12-2026 (15:00:36 UTC),
//   carte « Refus toujours actif », par exception à Q1 A, comme FE-2d-1 et QF-4. RI-1/K (FE-2d-3c, réponse de Nelson du
//   14-12-2026, 19:25:40 UTC, carte « Oui, toute ligne K ») : refus de toute pièce qui porte une ligne K sans numéro de TVA du client, quel que
//   soit le type de client (ri1Manquant) ; un particulier reçoit REFUS_INCOHERENCE_PARTICULIER_K.
// - Toujours, sans réglage (lot RI-2/C, réserve RI-2/C de l'avis de l'expert-comptable sur #906, option (a) ; réponse de
//   Nelson du 15-12-2026 (10:10:53 UTC) à la carte « Refuser d'émettre une facture sans catégorie d'opération, quel que soit
//   le client ? » : « Refus toujours actif », par exception à Q1 A) : refus de toute pièce sans catégorie d'opération
//   (categorieManquante : natures mêlées sans choix, ou aucune ligne), quel que soit le type de client. Mention obligatoire
//   (FAQ DGFiP Q 3.4) ; une catégorie M d'office, déconseillée par l'avis, n'est pas attribuée. Après RI-1 : les deux textes
//   se suivent quand les deux manquent ; l'un ou l'autre présent, le réglage n'est pas évalué. Même place que RI-1 (après les
//   refus de la route et la prise du numéro, annulée par le refus), bien que la catégorie se connaisse avant le numéro.
// - Avoir (point lié de Q1 A : « une fois le réglage activé, l'avoir d'une facture émise avant l'activation n'est refusé que
//   pour un manque qui lui est propre, pour que cette facture reste corrigeable ») : un manque ou un écart de l'avoir n'est
//   propre que si son identifiant (BT ou règle) est absent de la liste calculée sur sa facture d'origine ; le libellé n'est
//   pas comparé, ses rangs de ligne changeant d'une pièce à l'autre (B1 du contrôle de cohérence). Lecture retenue, choix
//   par défaut, à confirmer : une donnée absente de l'origine reste tolérée sur l'avoir même quand il la prend du jour
//   (identité de la société, code d'unité d'un avoir partiel). RI-1 et RI-2/C suivent la même règle : l'avoir recopiant la
//   catégorie de sa facture, il n'est jamais refusé pour elle, et l'avoir d'une facture émise sans catégorie avant le lot
//   RI-2/C reste possible. Le type de client de l'avoir est celui de son origine, qu'il recopie.
// - Validateur officiel (lot FE-3c-2, ./validateurOfficiel.ts ; réponse de Nelson à N-15) : réglage activé et pièce du
//   circuit, une fois les refus ci-dessus passés, le fichier CII de la pièce figée (ecrireCii) est soumis au service
//   `efacture-validateur`, qui le juge avec sa variante à note BAR « B2B ». Une règle en échec : refus 409 nommant les
//   règles ; service muet : ValidateurOfficielMuet (503) ; fichier impossible à écrire (caractère hors XML 1.0, moyen de
//   paiement sans code) : refus 409 (#1150, droits N1). Même place que les refus du réglage : sous le verrou de la
//   numérotation, dans la transaction, qui rend le rang si elle est annulée. Pour un avoir, la règle de Q1 A s'applique aux
//   règles : l'avoir n'est refusé que pour une règle absente de la validation de sa facture d'origine, qui n'est demandée
//   que si l'avoir est en échec (R1) ; une erreur du générateur qui frappe aussi l'origine ne lui est pas propre (C1). Le
//   signal du brouillon et « Prêt à facturer » n'interrogent jamais le service (M11).
// - Signes que le Factur-X n'imprime pas (lot FE-3c-3, ./signesFacturX.ts ; réponse de Nelson à la carte R-1149-1, « Refus
//   à l'émission avec remplacement » ; cadrage v2, N2 : il suit le réglage) : le fichier écrit, avant l'appel au service, un
//   signe que le normaliseur du Factur-X imprimerait « ? » (⌀, ℃, ㎡, émoji) donne un refus 409 qui le nomme et propose son
//   remplacement. Un avoir n'est refusé que pour un signe absent de sa facture d'origine (règle de Q1 A).
export class ControleFactureElectroniqueRefuse extends Error {
  constructor(message: string) { super(message); this.name = 'ControleFactureElectroniqueRefuse'; }
}

export const REFUS_RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre : renseignez-le sur la fiche client avant d’émettre.';
// Client particulier avec une ligne K (RI-1/K, B2 du contrôle de cohérence du cadrage de FE-2d-3c) : Iris refuse tout
// numéro de TVA à un particulier (clients/metier.ts, Q4 A) ; le refus renvoie donc au cas de TVA de la ligne. Texte de la
// réserve R-T de l'avis de l'expert-comptable sur #899 (BOI-TVA-CHAMP-30-20-10, § 10 et 100) : l'exonération exige le numéro
// de TVA de l'acquéreur ; un moyen de transport neuf (art. 298 sexies du CGI) n'est pas pris en charge (point F-MTN).
export const REFUS_INCOHERENCE_PARTICULIER_K = 'Catégorie de TVA incohérente : une ligne porte la catégorie « Livraison intracommunautaire (K) », dont l’exonération exige le numéro de TVA intracommunautaire du client ; un client particulier n’en a pas : vérifiez le cas de TVA à 0 % de cette ligne avant d’émettre.';
// Catégorie d'opération manquante (lot RI-2/C ; texte : choix par défaut, à confirmer).
export const REFUS_CATEGORIE = 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer : choisissez-la sur le brouillon (livraison de biens, prestation de services, ou livraison de biens et prestation de services) avant d’émettre.';
export const PREFIXE_REFUS_CONTROLE = 'Contrôle de la facture électronique : émission refusée';
const TYPE_CLIENT_CONTROLE = 'B2B_FRANCE';
// Circuit de la facture électronique : type de client copié « B2B France ». Même borne pour le refus avant le numéro et pour
// le fichier structuré (./fichierCii.ts ; cadrage v2 de FE-3, § 2, à revoir avec FE-8 selon N-6 de #897).
export const dansLeCircuit = (modele: ModeleCanonique) => modele.contexte.typeClient === TYPE_CLIENT_CONTROLE;

// Un avoir naît émis, sans brouillon : le code d'unité d'une ligne d'avoir partiel se complète sur le formulaire de l'avoir
// (C1 du contrôle de cohérence avant fusion ; texte : choix par défaut, à confirmer).
export const A_COMPLETER_UNITES_AVOIR = 'unités des lignes de l’avoir et leur correspondance (« TVA à 0 % et unités », administration)';

// Message du refus (choix par défaut, à confirmer) : les données manquantes, avec qui les complète, puis les écarts ; aucune
// valeur.
export function messageRefusControle(manques: Manque[], ecarts: Ecart[], avoir = false): string {
  const parties: string[] = [];
  if (manques.length) parties.push(`données manquantes : ${manques.map((x) => `${x.libelle} (${x.bt})`).join(' ; ')}`);
  if (ecarts.length) parties.push(`incohérences : ${ecarts.map((x) => `${x.libelle} (${x.bt})`).join(' ; ')}`);
  const qui = [...new Set(manques.map((x) => (avoir && x.aCompleter === A_COMPLETER.UNITES ? A_COMPLETER_UNITES_AVOIR : x.aCompleter)))];
  return `${PREFIXE_REFUS_CONTROLE}, ${parties.join(' ; ')}.${qui.length ? ` À compléter : ${qui.join(' ; ')}.` : ''}`;
}

// Fonction pure du contrôle : le message du refus, ou null. `origine` : le modèle de la facture d'origine d'un avoir.
export function refusControle(modele: ModeleCanonique, origine: ModeleCanonique | null, controleActive: boolean): string | null {
  const toujours: string[] = [];
  if (ri1Manquant(modele) && !(origine && ri1Manquant(origine))) toujours.push(modele.contexte.typeClient === TYPE_CLIENT_PARTICULIER ? REFUS_INCOHERENCE_PARTICULIER_K : REFUS_RI1);
  if (categorieManquante(modele) && !(origine && categorieManquante(origine))) toujours.push(REFUS_CATEGORIE);
  if (toujours.length) return toujours.join(' ');
  if (!controleActive || !dansLeCircuit(modele)) return null;
  const propres = <T extends { bt: string }>(liste: T[], deLOrigine: T[]) => {
    const connus = new Set(deLOrigine.map((x) => x.bt));
    return liste.filter((x) => !connus.has(x.bt));
  };
  const manques = propres(donneesObligatoiresManquantes(modele), origine ? donneesObligatoiresManquantes(origine) : []);
  const ecarts = propres(ecartsDuFormat(modele), origine ? ecartsDuFormat(origine) : []);
  return manques.length || ecarts.length ? messageRefusControle(manques, ecarts, modele.codeType === '381') : null;
}

// Dans la transaction, la pièce passée à EMISE (facture) ou créée émise (avoir) : lit le réglage (la société est déjà sous
// le verrou partagé pris par l'émission ; pour un avoir, la lecture suit celle de l'identité figée) puis les modèles.
// `brouillonReste` : émission manuelle d'un brouillon, qui reste brouillon après un refus ; le refus d'un signe renvoie alors à
// son abandon (lot V1 de #352). Faux pour un avoir (créé émis) et pour la facturation automatique, dont la transaction annule
// la création du brouillon.
export async function controlerPieceFigee(tx: Prisma.TransactionClient, pieceId: string, origineId: string | null, brouillonReste = false): Promise<void> {
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { controleFactureElectronique: true } });
  const modele = await lireModeleCanonique(tx, pieceId);
  if (!modele) return;
  const origine = origineId ? await lireModeleCanonique(tx, origineId) : null;
  const refus = refusControle(modele, origine, societe?.controleFactureElectronique === true);
  if (refus) throw new ControleFactureElectroniqueRefuse(refus);
  if (societe?.controleFactureElectronique === true && dansLeCircuit(modele)) {
    const unites = await unitesImprimees(tx, pieceId);
    const unitesOrigine = origineId ? await unitesImprimees(tx, origineId) : [];
    await validerParLeValidateurOfficiel(modele, origine, unites, unitesOrigine, brouillonReste);
  }
}

// Libellés d'unité des lignes, que le Factur-X imprime pour BT-130 (lot FE-3c-3 : « ㎡ » s'imprimerait « ? »).
async function unitesImprimees(tx: Prisma.TransactionClient, factureId: string): Promise<TexteImprime[]> {
  const lignes = await tx.factureLigne.findMany({ where: { factureId }, orderBy: { ordre: 'asc' }, select: { ordre: true, unite: true } });
  return lignes.flatMap((ligne) => (ligne.unite ? [{ texte: ligne.unite, lieu: `ligne ${ligne.ordre + 1}` }] : []));
}

// Fichier CII de la pièce, ou le message du générateur s'il refuse de l'écrire (FichierCiiImpossible) ; toute autre
// exception remonte (erreur technique, 500 : la transaction est annulée et le rang rendu).
function fichierOuErreur(modele: ModeleCanonique): { xml: string } | { erreur: string } {
  try {
    return { xml: ecrireCii(modele) };
  } catch (error) {
    if (error instanceof FichierCiiImpossible) return { erreur: error.message };
    throw error;
  }
}

// Lecture retenue (choix par défaut, à confirmer) : une facture d'origine dont le fichier ne peut être écrit, ou que le
// service refuse pour sa taille (413), n'apporte aucune règle connue ; l'avoir qui, lui, s'écrit reste refusé pour
// chacune de ses règles en échec (option la plus restrictive). Le refus du générateur sur l'avoir n'est toléré que s'il frappe aussi sa facture d'origine, au même
// message (précisions v2, C1 : « une erreur […] qui frappe aussi sa facture d'origine ») ; un identifiant de règle
// assaini en « ? » n'est jamais tenu pour connu de l'origine.
async function validerParLeValidateurOfficiel(modele: ModeleCanonique, origine: ModeleCanonique | null, unites: TexteImprime[], unitesOrigine: TexteImprime[], brouillonReste: boolean): Promise<void> {
  const fichier = fichierOuErreur(modele);
  if ('erreur' in fichier) {
    const fichierOrigine = origine ? fichierOuErreur(origine) : null;
    if (fichierOrigine && 'erreur' in fichierOrigine && fichierOrigine.erreur === fichier.erreur) return;
    throw new ControleFactureElectroniqueRefuse(refusFichierImpossible(fichier.erreur));
  }
  const signes = signesPropres(modele, origine, unites, unitesOrigine);
  if (signes.size) throw new ControleFactureElectroniqueRefuse(refusSignes(signes, brouillonReste));
  const verdict = await validerAupresDuValidateur(fichier.xml);
  if (verdict === 'TROP_VOLUMINEUX') throw new ControleFactureElectroniqueRefuse(REFUS_FICHIER_TROP_VOLUMINEUX);
  if (!verdict.codes.length) return;
  let propres = verdict.codes;
  if (origine) {
    const fichierOrigine = fichierOuErreur(origine);
    if ('xml' in fichierOrigine) {
      const verdictOrigine = await validerAupresDuValidateur(fichierOrigine.xml);
      if (verdictOrigine !== 'TROP_VOLUMINEUX') {
        const connues = new Set(verdictOrigine.codes);
        propres = verdict.codes.filter((code) => code === '?' || !connues.has(code));
      }
    }
  }
  if (propres.length) throw new ControleFactureElectroniqueRefuse(refusValidateur(propres));
}
