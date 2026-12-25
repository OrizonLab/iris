// Lot 4 suite (décisions de Nelson des 22 et 23-10-2026) : un devis se convertit au plus deux fois,
// en deux cibles de types différents parmi chantier, intervention et contrat de maintenance, et son
// annulation annule ce qu'il a créé. Le serveur en reste juge ; l'écran n'en tire que les boutons
// à proposer et les textes à afficher. Depuis le lot K-5a-2 (décisions de Nelson du 24-12-2026, #1033), un devis
// peut aussi créer un abonnement (cible ABONNEMENT, proposée par l'écran depuis le lot K-5b quand le devis en porte un), et
// se convertit alors au plus trois fois.
export type CibleDevis = 'CHANTIER' | 'INTERVENTION' | 'CONTRAT' | 'ABONNEMENT';
export type ConversionEnregistree = { cibleType: string; cibleId: string; rang: number };

const CIBLES: CibleDevis[] = ['CHANTIER', 'INTERVENTION', 'CONTRAT'];
const CONVERSIONS_PAR_AFFAIRE = 2;
const CONVERSIONS_AVEC_ABONNEMENT = 3;

// Cibles encore possibles pour un devis convertible : celles qu'il n'a pas créées, tant qu'il n'en a
// pas créé deux, ou trois quand l'une est un abonnement.
export function ciblesEncorePossibles(conversions: ConversionEnregistree[]): CibleDevis[] {
  const limite = conversions.some(c => c.cibleType === 'ABONNEMENT') ? CONVERSIONS_AVEC_ABONNEMENT : CONVERSIONS_PAR_AFFAIRE;
  if (conversions.length >= limite) return [];
  return CIBLES.filter(cible => !conversions.some(c => c.cibleType === cible));
}

// Devis tel que l'écran le lit, réduit à ce qui décide des conversions proposées.
export type DevisAConvertir = {
  statut: string; signature: object | null; acompteExige: boolean; acompteRecuLe: string | null;
  conversions: ConversionEnregistree[];
  // Lignes à prix unique : un devis qui ne porte que son abonnement n'ouvre pas de chantier (lot K-5a-2, comme le serveur).
  lignes?: unknown[];
  // Abonnement porté par le devis (lot K-5a-1) : seul un devis qui en porte un crée un abonnement.
  abonnement?: object | null;
};

// Abonnement encore possible (lot K-5b) : le devis en porte un, ne l'a pas déjà créé et compte moins de trois conversions
// (l'abonnement peut être la troisième, « Oui, trois avec un abonnement », décision de Nelson du 24-12-2026).
const abonnementEncorePossible = (devis: DevisAConvertir) =>
  !!devis.abonnement && !devis.conversions.some(c => c.cibleType === 'ABONNEMENT') && devis.conversions.length < CONVERSIONS_AVEC_ABONNEMENT;

// Cibles proposées pour un devis signé, dernière version non annulée de son dossier, parmi celles encore
// possibles. L'acompte ne bloque que le chantier (décision de Nelson du 17-11-2026, « L'acompte ne
// bloque que le chantier ») : l'intervention, le contrat et l'abonnement se créent depuis un devis accepté ou en
// attente de son acompte ; le chantier, depuis un devis accepté dont l'acompte n'est pas exigé ou a été constaté.
export function ciblesProposees(devis: DevisAConvertir, derniereVersion: boolean): CibleDevis[] {
  if (!devis.signature || !derniereVersion) return [];
  const possibles: CibleDevis[] = [...ciblesEncorePossibles(devis.conversions), ...(abonnementEncorePossible(devis) ? ['ABONNEMENT' as const] : [])];
  return possibles.filter(cible => cible === 'CHANTIER'
    ? devis.statut === 'ACCEPTE' && (!devis.acompteExige || !!devis.acompteRecuLe) && (devis.lignes === undefined || devis.lignes.length > 0)
    : devis.statut === 'ACCEPTE' || devis.statut === 'EN_ATTENTE_ACOMPTE');
}

// Question posée avant l'annulation : elle dit ce qui sera annulé avec le devis.
export function questionAnnulation(conversions: ConversionEnregistree[]): string {
  const effets = [
    conversions.some(c => c.cibleType === 'CHANTIER') && 'son chantier',
    conversions.some(c => c.cibleType === 'CONTRAT') && 'son contrat de maintenance et les visites non réalisées de ce contrat',
    conversions.some(c => c.cibleType === 'INTERVENTION') && 'son intervention',
    conversions.some(c => c.cibleType === 'ABONNEMENT') && 'son abonnement',
  ].filter(Boolean);
  const annonce = effets.length ? `L’annulation de ce devis annule aussi ${effets.join(', ')}.\n` : '';
  return `${annonce}Motif de l’annulation de ce devis ?`;
}

// Ligne affichée pour une cible créée par le devis, annulé ou non.
export function texteCible(cibleType: string, annule: boolean): string {
  if (cibleType === 'CHANTIER') return annule ? 'Chantier annulé avec le devis' : 'Chantier issu de ce devis';
  if (cibleType === 'INTERVENTION') return annule ? 'Intervention issue de ce devis, annulée' : 'Intervention issue de ce devis';
  if (cibleType === 'ABONNEMENT') return annule ? 'Abonnement annulé avec le devis' : 'Abonnement issu de ce devis';
  return annule ? 'Contrat de maintenance annulé avec le devis' : 'Contrat de maintenance issu de ce devis';
}
