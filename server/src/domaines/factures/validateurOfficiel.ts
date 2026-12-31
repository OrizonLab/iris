// Appel du validateur officiel de la facture électronique à l'émission (lot FE-3c-2 ; #1146 : précisions du cadrage de
// FE-3c v1 et v2, commentaires 8257231683 et 8257512119, points de l'avis sur FE-3c-1, commentaire 8259818927).
//
// Réponse de Nelson du 31-12-2026 (10:45:17 UTC) à N-15, « Service dédié, refus si absent » : « Un service de validation
// officiel tourne à côté d'Iris. Contrôle activé et service muet : la facture n'est pas émise et aucun numéro n'est pris. »
// Réponse de Nelson du 31-12-2026 (18:18:58 UTC) à la carte « Que faire si le validateur officiel tombe en panne ? » :
// « Suspendre l'émission B2B » : aucun interrupteur de secours ; pendant une panne, les pièces du circuit sont refusées
// (procédure : deploy_guide.md et docs/FACTURATION-ELECTRONIQUE-DEPLOIEMENT.md, § 4.4).
//
// Le service `efacture-validateur` (server/scripts/efacture/ValiderFactures.java --service, lot FE-3c-1) juge le fichier
// CII et sa variante à note BAR « B2B ». Ce module lui envoie le fichier et rend les identifiants des règles en échec :
// - EFACTURE_VALIDATEUR_URL : adresse de POST /valider (http ou https, sans identifiants) ; absente, toute pièce du circuit
//   est refusée en 503 quand le réglage est activé ; mal formée, le démarrage est refusé (demarrage.ts, comme
//   MICROSOFT_GRAPH_URL ; précisions v2, N10).
// - EFACTURE_VALIDATEUR_DELAI_MS : délai d'attente de chaque appel, entier de 500 à 10 000 ms, 5 000 par défaut (R1) ;
//   hors bornes ou illisible, le démarrage est refusé.
// Les deux sont lues à chaque appel, et non figées au chargement (les tests les changent en cours de route).
//
// Service muet (adresse absente, refus de connexion, délai dépassé, réponse autre que 200 ou 413, corps illisible,
// incomplet ou incohérent, référentiels différents de ceux attendus) : ValidateurOfficielMuet, rendu en 503 sans numéro.
// La pièce n'est émise que si `valide` vaut exactement true (P-1152-4). Les référentiels annoncés par le service doivent
// être ceux de cette version d'Iris : une image non reconstruite après une mise à jour est tenue pour muette (P-1152-3).

export const REFERENTIELS_VALIDATEUR = 'XSD-Factur-X-1.09.2,EN16931-1.3.17,EN16931-1.3.16,Factur-X-1.09.2,BR-FR-1.4.0.04';
export const DELAI_VALIDATEUR_PAR_DEFAUT_MS = 5000;
export const DELAI_VALIDATEUR_MIN_MS = 500;
export const DELAI_VALIDATEUR_MAX_MS = 10000;
// Règles nommées dans un refus : au plus ce nombre, chacune d'au plus 80 caractères sûrs (un identifiant de règle venu du
// service n'est pas recopié tel quel s'il porte d'autres caractères).
const CODES_AFFICHES_MAX = 20;
const CODE_SUR = /^[A-Za-z0-9_.@:-]{1,80}$/;

export const REFUS_VALIDATEUR_MUET = 'Contrôle de la facture électronique : le validateur officiel ne répond pas ; la pièce n’est pas émise et aucun numéro n’est pris.';
export const REFUS_DELAI_EMISSION = 'Contrôle de la facture électronique : le délai de l’émission est dépassé ; la pièce n’est pas émise et aucun numéro n’est pris : réessayez.';
export const REFUS_FICHIER_TROP_VOLUMINEUX = 'Contrôle de la facture électronique : émission refusée, le fichier de facture électronique est trop volumineux pour le validateur officiel (10 Mio au plus).';

export class ValidateurOfficielMuet extends Error {}

// Délai de chaque appel ; null si la valeur est hors bornes ou illisible (refusée au démarrage).
export function delaiValidateur(): number | null {
  const valeur = process.env.EFACTURE_VALIDATEUR_DELAI_MS?.trim() ?? '';
  if (valeur === '') return DELAI_VALIDATEUR_PAR_DEFAUT_MS;
  if (!/^[1-9][0-9]*$/.test(valeur)) return null;
  const delai = Number(valeur);
  return delai >= DELAI_VALIDATEUR_MIN_MS && delai <= DELAI_VALIDATEUR_MAX_MS ? delai : null;
}

// Adresse du service : undefined si absente, null si mal formée (refusée au démarrage).
export function adresseValidateur(): string | null | undefined {
  const valeur = process.env.EFACTURE_VALIDATEUR_URL?.trim() ?? '';
  if (valeur === '') return undefined;
  try {
    const url = new URL(valeur);
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

// Délai des transactions qui émettent une pièce (R1) : deux appels au plus (un avoir en échec, puis sa facture d'origine),
// plus une marge pour l'attente du verrou de la numérotation et le reste de la transaction.
export const timeoutTransactionEmission = () => 2 * (delaiValidateur() ?? DELAI_VALIDATEUR_PAR_DEFAUT_MS) + 10000;

// Transaction expirée (Prisma P2028) : 503, « réessayez » (R1), jamais 500.
export const estTransactionExpiree = (error: unknown) => (error as { code?: string } | null)?.code === 'P2028';

// Résultat d'un appel : les identifiants des règles en échec (vide : valide), ou le refus de taille du service (413).
export type VerdictValidateur = { codes: string[] } | 'TROP_VOLUMINEUX';

export async function validerAupresDuValidateur(xml: string): Promise<VerdictValidateur> {
  const adresse = adresseValidateur();
  if (!adresse) throw new ValidateurOfficielMuet(REFUS_VALIDATEUR_MUET);
  const delai = delaiValidateur() ?? DELAI_VALIDATEUR_PAR_DEFAUT_MS;
  let corps: unknown;
  try {
    // Le délai couvre la connexion, la réponse et la lecture du corps ; aucune redirection n'est suivie.
    const reponse = await fetch(adresse, { method: 'POST', headers: { 'Content-Type': 'application/xml' }, body: xml, signal: AbortSignal.timeout(delai), redirect: 'error' });
    if (reponse.status === 413) return 'TROP_VOLUMINEUX';
    if (reponse.status !== 200) throw new ValidateurOfficielMuet(REFUS_VALIDATEUR_MUET);
    corps = await reponse.json();
  } catch (error) {
    if (error instanceof ValidateurOfficielMuet) throw error;
    throw new ValidateurOfficielMuet(REFUS_VALIDATEUR_MUET);
  }
  const lu = corps as { valide?: unknown; erreurs?: unknown; referentiels?: unknown } | null;
  if (!lu || lu.referentiels !== REFERENTIELS_VALIDATEUR || typeof lu.valide !== 'boolean' || !Array.isArray(lu.erreurs)) throw new ValidateurOfficielMuet(REFUS_VALIDATEUR_MUET);
  const codes = [...new Set(lu.erreurs.map((erreur) => {
    const regle = (erreur as { regle?: unknown } | null)?.regle;
    return typeof regle === 'string' && CODE_SUR.test(regle) ? regle : '?';
  }))];
  // Réponse incohérente (valide avec des erreurs, ou refus sans règle) : tenue pour muette.
  if (lu.valide === true ? codes.length > 0 : codes.length === 0) throw new ValidateurOfficielMuet(REFUS_VALIDATEUR_MUET);
  return { codes: lu.valide === true ? [] : codes };
}

// Texte du refus 409 (précisions v2, N3) : codes dédoublonnés, dans l'ordre du service ; une erreur du schéma porte « XSD ».
export function refusValidateur(codes: string[]): string {
  const affiches = codes.slice(0, CODES_AFFICHES_MAX).join(', ') + (codes.length > CODES_AFFICHES_MAX ? ', …' : '');
  return `Contrôle de la facture électronique : émission refusée, le fichier de facture électronique enfreint ${codes.length > 1 ? 'les règles' : 'la règle'} ${affiches} du validateur officiel ; transmettez ${codes.length > 1 ? 'ces codes' : 'ce code'} à l’administrateur.`;
}

// Texte du refus 409 quand le fichier ne peut être écrit (#1150, droits N1 ; précisions v2, C1) : le message du générateur
// (caractère hors XML 1.0, moyen de paiement sans code), qui ne porte aucune valeur de la pièce hors un point de code.
export function refusFichierImpossible(detail: string): string {
  const cause = detail.replace(/^Fichier CII impossible : /, '').replace(/\.?$/, '.');
  return `Contrôle de la facture électronique : émission refusée, le fichier de facture électronique ne peut être écrit : ${cause}`;
}
