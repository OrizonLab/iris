// Registre des contrats récurrents (lot (k), écran K-1a-3) : types, libellés français, formats et règles
// d'affichage. Le serveur (server/src/domaines/contratsRecurrents/) reste la source de toutes les règles : l'écran
// n'en duplique aucune, il affiche ses refus. Aucun montant n'est calculé ici : un prix est affiché tel que saisi,
// « par mois » ou « par an », sans total ni équivalent ; l'échéancier de facturation prévisionnel (K-1a-4) est calculé
// par le serveur et affiché tel qu'il le rend.
import { fmtEuroCentime, fmtPourcentage, fmtQuantite, toDateFrancaise } from './formats';
import { formatCompanyDateTime, jourCivilEntrepriseIso, jourFrancais } from './dateFormatting';
import type { FamilleCatalogue, FicheCatalogueDevis } from './catalogueDevis';

export type TypeContratRecurrent = 'ABONNEMENT' | 'MAINTENANCE';
export type StatutContratRecurrent = 'ACTIF' | 'TERMINE' | 'ANNULE';
export type TermeContrat = 'ECHU' | 'A_ECHOIR';
export type PeriodePrix = 'MOIS' | 'AN';
export type NatureLigneContrat = 'PRESTATION' | 'ARTICLE';

export type LigneContratRecurrent = {
  id: string; ordre: number; designation: string; nature: NatureLigneContrat; quantite: number; prixUnitaireHt: number;
  periodePrix: PeriodePrix; tauxTva: number; unite: string | null; reference: string | null;
  catalogueFamille: FamilleCatalogue | null; catalogueId: string | null; dateDebut: string; dateFin: string | null;
};

export type MaintenanceRattachee = { id: string; titre: string; statut: string };

export type ContratRecurrent = {
  id: string; clientId: string; client: { id: string; raisonSociale: string }; type: TypeContratRecurrent;
  statut: StatutContratRecurrent; libelle: string; dateSignature: string | null; dateDebut: string;
  periodiciteFacturationMois: number; terme: TermeContrat; dureeEngagementMois: number | null;
  reconductionTacite: boolean | null; contratMaintenance: MaintenanceRattachee | null; lignes?: LigneContratRecurrent[];
  updatedAt: string;
};

// Échéancier de facturation prévisionnel rendu par le serveur (lot K-1a-4) : montants HT au centime, dates seules.
export type LigneEcheance = { ligneId: string; ordre: number; designation: string; debut: string; fin: string; montantHt: number; tauxTva: number; rattrapage: boolean };
export type PeriodeEcheancier = { debut: string; fin: string; dateFacturationPrevue: string; lignes: LigneEcheance[]; totalHt: number };
export type Echeancier = {
  aujourdhui: string; finEngagement: string | null; finFacturation: string | null; calculeJusquAu: string | null;
  sansFinConnue: boolean; periodes: PeriodeEcheancier[];
};

export type EntreeJournalContrat = {
  id: string; action: string; auteurNom: string; motif: string | null; avant: unknown; apres: unknown; createdAt: string;
};

// Libellés : mêmes mots que les messages du serveur (« Abonnement » ou « Maintenance », « mensuelle, trimestrielle,
// semestrielle ou annuelle », « à échoir ou échu », « par mois ou par an », « prestation ou article »).
export const LIBELLES_TYPE: Record<TypeContratRecurrent, string> = { ABONNEMENT: 'Abonnement', MAINTENANCE: 'Maintenance' };
export const LIBELLES_STATUT: Record<StatutContratRecurrent, string> = { ACTIF: 'Actif', TERMINE: 'Terminé', ANNULE: 'Annulé' };
export const LIBELLES_PERIODICITE: Record<number, string> = { 1: 'Mensuelle', 3: 'Trimestrielle', 6: 'Semestrielle', 12: 'Annuelle' };
export const LIBELLES_TERME: Record<TermeContrat, string> = { A_ECHOIR: 'À échoir', ECHU: 'Échu' };
export const LIBELLES_PERIODE_PRIX: Record<PeriodePrix, string> = { MOIS: 'par mois', AN: 'par an' };
export const LIBELLES_NATURE: Record<NatureLigneContrat, string> = { PRESTATION: 'Prestation', ARTICLE: 'Article' };
export const LIBELLES_ACTION: Record<string, string> = {
  CREATION: 'Création', MODIFICATION: 'Modification', CLOTURE: 'Clôture', ANNULATION: 'Annulation',
  RATTACHEMENT_MAINTENANCE: 'Rattachement d’un contrat de maintenance', DETACHEMENT_MAINTENANCE: 'Détachement du contrat de maintenance',
  AJOUT_LIGNE: 'Ajout d’une ligne', CLOTURE_LIGNE: 'Clôture d’une ligne',
};
// Statuts d'un contrat de maintenance (visites), affichés à côté du contrat récurrent qui le facture.
export const LIBELLES_STATUT_MAINTENANCE: Record<string, string> = {
  BROUILLON: 'Brouillon', ACTIF: 'Actif', SUSPENDU: 'Suspendu', TERMINE: 'Terminé', ANNULE: 'Annulé avec son devis',
};

// Dates seules renvoyées par l'API (« 2026-12-01T00:00:00.000Z ») : le jour écrit, en JJ-MM-AAAA.
export const jourDe = (iso: string | null | undefined) => (iso ? toDateFrancaise(iso.slice(0, 10)) : '');
// Même jour, prêt à resaisir (JJ-MM-AAAA), jamais en ISO.
export const saisieDe = (iso: string | null | undefined) => jourDe(iso);

export const libelleEngagement = (c: Pick<ContratRecurrent, 'dureeEngagementMois'>) =>
  c.dureeEngagementMois === null ? 'Sans engagement' : `${c.dureeEngagementMois} mois`;
// La reconduction tacite n'existe qu'avec un engagement.
export const libelleReconduction = (c: Pick<ContratRecurrent, 'dureeEngagementMois' | 'reconductionTacite'>) =>
  c.dureeEngagementMois === null ? '—' : c.reconductionTacite ? 'Oui' : 'Non';
export const libellePeriodicite = (mois: number) => LIBELLES_PERIODICITE[mois] ?? `${mois} mois`;

// Prix unitaire HT tel que saisi : « 1 234,56 € par an ». Jamais multiplié par la quantité ni converti.
export const prixUnitaireLisible = (l: Pick<LigneContratRecurrent, 'prixUnitaireHt' | 'periodePrix'>) =>
  `${fmtEuroCentime(l.prixUnitaireHt)} ${LIBELLES_PERIODE_PRIX[l.periodePrix]}`;
export const tvaLisible = (taux: number) => fmtPourcentage(taux, 2);
export const quantiteLisible = (l: Pick<LigneContratRecurrent, 'quantite' | 'unite'>) =>
  `${fmtQuantite(l.quantite)}${l.unite ? ` ${l.unite}` : ''}`;

// Fin d'une ligne : la date de fin est le dernier jour couvert, inclus (confirmé par Nelson le 29-11-2026) ; la
// veille du début retire une ligne saisie par erreur, sans aucun jour couvert.
// Sans date de fin : « À venir » avant son premier jour, « Sans suite (contrat annulé) » sur un contrat annulé, qui
// n'est pas facturé, sinon « En cours » (#716, N5 de l'audit des montants de #715 ; choix d'affichage par défaut, à
// confirmer). `aujourdhui` est le jour civil de l'entreprise rendu par le serveur ; sans lui, « En cours ».
export function finDeLigne(l: Pick<LigneContratRecurrent, 'dateDebut' | 'dateFin'>, contexte: { aujourdhui?: string; contratAnnule?: boolean } = {}): string {
  if (!l.dateFin && contexte.contratAnnule) return 'Sans suite (contrat annulé)';
  if (!l.dateFin && contexte.aujourdhui && l.dateDebut.slice(0, 10) > contexte.aujourdhui) return 'À venir';
  if (!l.dateFin) return 'En cours';
  if (l.dateFin.slice(0, 10) < l.dateDebut.slice(0, 10)) return 'Retirée (aucun jour couvert)';
  return `Jusqu’au ${jourDe(l.dateFin)} inclus`;
}

// Période d'un échéancier : « du 15-03-2027 au 31-03-2027 », ou « le 01-03-2028 » sur un seul jour.
export const periodeLisible = (debut: string, fin: string) =>
  (debut === fin ? `le ${jourDe(debut)}` : `du ${jourDe(debut)} au ${jourDe(fin)}`);

export const contratActif = (c: Pick<ContratRecurrent, 'statut'>) => c.statut === 'ACTIF';
// Un contrat de maintenance annulé avec son devis ne se modifie plus : le serveur refuse son détachement.
export const detachementPossible = (c: Pick<ContratRecurrent, 'statut' | 'contratMaintenance'>) =>
  contratActif(c) && !!c.contratMaintenance && c.contratMaintenance.statut !== 'ANNULE';

// Reprise du catalogue : une prestation donne une prestation, un article ou un équipement un article (règle du
// serveur) ; une main d'œuvre n'est pas proposée (refusée sur une ligne de contrat, confirmé par Nelson le
// 29-11-2026). Le prix, la base du prix, le taux de TVA et la quantité ne sont pas repris : le prix de vente d'une
// fiche n'est pas un prix d'abonnement, et aucune valeur n'est préremplie.
export const natureDeFamille = (famille: FamilleCatalogue): NatureLigneContrat => (famille === 'prestations' ? 'PRESTATION' : 'ARTICLE');
export const fichesProposables = (fiches: FicheCatalogueDevis[]) => fiches.filter((f) => !f.estMainOeuvre);

// Ligne en cours de saisie : chaque champ part vide (lecture retenue de « pas de valeurs par defaut »).
export type LigneSaisie = {
  designation: string; nature: NatureLigneContrat | ''; quantite: string; prixUnitaireHt: string; periodePrix: PeriodePrix | '';
  tauxTva: string; unite: string; dateDebut: string; catalogue: { famille: FamilleCatalogue; id: string; reference: string } | null;
};
export const ligneVide = (): LigneSaisie => ({ designation: '', nature: '', quantite: '', prixUnitaireHt: '', periodePrix: '', tauxTva: '', unite: '', dateDebut: '', catalogue: null });
export const ligneDepuisFiche = (ligne: LigneSaisie, fiche: FicheCatalogueDevis): LigneSaisie => ({
  ...ligne, designation: fiche.nom, unite: fiche.unite ?? '', nature: natureDeFamille(fiche.famille),
  catalogue: { famille: fiche.famille, id: fiche.id, reference: fiche.reference },
});
// Corps envoyé pour une ligne : les saisies telles que tapées (le serveur lit la virgule) ; la référence n'est pas
// envoyée, le serveur la recopie de la fiche.
export function corpsLigne(l: LigneSaisie): Record<string, unknown> {
  const corps: Record<string, unknown> = {
    designation: l.designation, nature: l.nature, quantite: l.quantite, prixUnitaireHt: l.prixUnitaireHt,
    periodePrix: l.periodePrix, tauxTva: l.tauxTva, dateDebut: l.dateDebut,
  };
  if (l.unite.trim()) corps.unite = l.unite;
  if (l.catalogue) { corps.catalogueFamille = l.catalogue.famille; corps.catalogueId = l.catalogue.id; }
  return corps;
}

// Options du contrat en cours de saisie : vides à la création ; en modification, les valeurs en place.
export type OptionsSaisies = {
  libelle: string; dateSignature: string; periodiciteFacturationMois: string; terme: TermeContrat | '';
  engagement: 'SANS' | 'AVEC' | ''; dureeEngagementMois: string; reconductionTacite: 'OUI' | 'NON' | '';
};
export const optionsVides = (): OptionsSaisies => ({ libelle: '', dateSignature: '', periodiciteFacturationMois: '', terme: '', engagement: '', dureeEngagementMois: '', reconductionTacite: '' });
export const optionsDe = (c: ContratRecurrent): OptionsSaisies => ({
  libelle: c.libelle, dateSignature: saisieDe(c.dateSignature), periodiciteFacturationMois: String(c.periodiciteFacturationMois),
  terme: c.terme, engagement: c.dureeEngagementMois === null ? 'SANS' : 'AVEC',
  dureeEngagementMois: c.dureeEngagementMois === null ? '' : String(c.dureeEngagementMois),
  reconductionTacite: c.reconductionTacite === null ? '' : c.reconductionTacite ? 'OUI' : 'NON',
});

// Valeurs envoyées pour l'engagement et la reconduction : null pour « sans engagement ».
function engagementEnvoye(o: OptionsSaisies): { dureeEngagementMois: string | null; reconductionTacite: boolean | null } {
  if (o.engagement === 'SANS') return { dureeEngagementMois: null, reconductionTacite: null };
  return { dureeEngagementMois: o.dureeEngagementMois, reconductionTacite: o.reconductionTacite === '' ? null : o.reconductionTacite === 'OUI' };
}

// Corps de la création : la durée d'engagement est toujours écrite (null pour sans engagement), comme l'exige le
// serveur ; un champ non choisi part vide et le serveur dit lequel manque.
export function corpsCreation(entete: { clientId: string; type: TypeContratRecurrent | ''; dateDebut: string }, o: OptionsSaisies, lignes: LigneSaisie[]) {
  const corps: Record<string, unknown> = {
    clientId: entete.clientId, type: entete.type, libelle: o.libelle, dateDebut: entete.dateDebut,
    periodiciteFacturationMois: o.periodiciteFacturationMois, terme: o.terme,
  };
  if (o.dateSignature.trim()) corps.dateSignature = o.dateSignature;
  if (o.engagement === 'SANS') corps.dureeEngagementMois = null;
  else if (o.engagement === 'AVEC') {
    corps.dureeEngagementMois = o.dureeEngagementMois;
    if (o.reconductionTacite) corps.reconductionTacite = o.reconductionTacite === 'OUI';
  }
  if (lignes.length) corps.lignes = lignes.map(corpsLigne);
  return corps;
}

// Corps de la modification : seuls les champs changés sont envoyés (le serveur revérifie une durée d'engagement
// envoyée, même inchangée, contre les bornes en vigueur).
export function corpsModification(avant: OptionsSaisies, apres: OptionsSaisies): Record<string, unknown> {
  const corps: Record<string, unknown> = {};
  if (apres.libelle !== avant.libelle) corps.libelle = apres.libelle;
  if (apres.dateSignature !== avant.dateSignature) corps.dateSignature = apres.dateSignature.trim() ? apres.dateSignature : null;
  if (apres.periodiciteFacturationMois !== avant.periodiciteFacturationMois) corps.periodiciteFacturationMois = apres.periodiciteFacturationMois;
  if (apres.terme !== avant.terme) corps.terme = apres.terme;
  const e1 = engagementEnvoye(avant);
  const e2 = engagementEnvoye(apres);
  if (e2.dureeEngagementMois !== e1.dureeEngagementMois || apres.engagement !== avant.engagement) corps.dureeEngagementMois = e2.dureeEngagementMois;
  if (apres.engagement === 'AVEC' && (e2.reconductionTacite !== e1.reconductionTacite || apres.engagement !== avant.engagement) && e2.reconductionTacite !== null) {
    corps.reconductionTacite = e2.reconductionTacite;
  }
  return corps;
}

// --- Historique (journal des saisies du contrat) : tout en français, jamais de JSON brut ---
type Instantane = Record<string, unknown> | null;
const objet = (v: unknown): Instantane => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const texte = (v: unknown) => (typeof v === 'string' ? v : '');

function valeurOption(cle: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  switch (cle) {
    case 'dateSignature': return jourDe(texte(v)) || '—';
    case 'periodiciteFacturationMois': return libellePeriodicite(Number(v));
    case 'terme': return LIBELLES_TERME[v as TermeContrat] ?? String(v);
    case 'dureeEngagementMois': return `${Number(v)} mois`;
    case 'reconductionTacite': return v === true ? 'Oui' : 'Non';
    default: return String(v);
  }
}
const LIBELLES_OPTION: Record<string, string> = {
  libelle: 'Libellé', dateSignature: 'Date de signature', periodiciteFacturationMois: 'Périodicité de facturation',
  terme: 'Terme', dureeEngagementMois: 'Engagement', reconductionTacite: 'Reconduction tacite',
};

function ligneLisible(l: Instantane): string {
  if (!l) return '';
  const nature = LIBELLES_NATURE[l.nature as NatureLigneContrat] ?? '';
  const prix = typeof l.prixUnitaireHt === 'number' && (l.periodePrix === 'MOIS' || l.periodePrix === 'AN')
    ? prixUnitaireLisible({ prixUnitaireHt: l.prixUnitaireHt, periodePrix: l.periodePrix }) : '';
  const quantite = typeof l.quantite === 'number' ? fmtQuantite(l.quantite) : '';
  const tva = typeof l.tauxTva === 'number' ? tvaLisible(l.tauxTva) : '';
  const debut = jourDe(texte(l.dateDebut));
  return [texte(l.designation), nature, quantite && `quantité ${quantite}`, prix && `prix unitaire HT ${prix}`, tva && `TVA ${tva}`, debut && `à partir du ${debut}`]
    .filter(Boolean).join(' · ');
}

export function resumeEntree(e: EntreeJournalContrat): string[] {
  const avant = objet(e.avant);
  const apres = objet(e.apres);
  switch (e.action) {
    case 'CREATION': {
      const lignes = Array.isArray(apres?.lignes) ? (apres!.lignes as unknown[]).length : 0;
      return [`Contrat « ${texte(apres?.libelle)} » créé${lignes ? `, avec ${lignes} ligne${lignes > 1 ? 's' : ''}` : ', sans ligne'}.`];
    }
    case 'MODIFICATION':
      return Object.keys(LIBELLES_OPTION)
        .filter((cle) => avant && apres && JSON.stringify(avant[cle] ?? null) !== JSON.stringify(apres[cle] ?? null))
        .map((cle) => cle === 'dureeEngagementMois' && (apres![cle] === null || avant![cle] === null)
          ? `${LIBELLES_OPTION[cle]} : ${avant![cle] === null ? 'Sans engagement' : valeurOption(cle, avant![cle])} → ${apres![cle] === null ? 'Sans engagement' : valeurOption(cle, apres![cle])}`
          : `${LIBELLES_OPTION[cle]} : ${valeurOption(cle, avant![cle])} → ${valeurOption(cle, apres![cle])}`);
    case 'CLOTURE':
    case 'ANNULATION':
      return [`Statut : ${LIBELLES_STATUT[avant?.statut as StatutContratRecurrent] ?? '—'} → ${LIBELLES_STATUT[apres?.statut as StatutContratRecurrent] ?? '—'}`];
    case 'RATTACHEMENT_MAINTENANCE':
      return [`Contrat de maintenance rattaché : ${texte(objet(apres?.contratMaintenance)?.titre)}`];
    case 'DETACHEMENT_MAINTENANCE':
      return [`Contrat de maintenance détaché : ${texte(objet(avant?.contratMaintenance)?.titre)}`];
    case 'AJOUT_LIGNE':
      return [`Ligne ajoutée : ${ligneLisible(apres)}`];
    case 'CLOTURE_LIGNE':
      return [`Ligne « ${texte(apres?.designation)} » : ${finDeLigne({ dateDebut: texte(apres?.dateDebut), dateFin: texte(apres?.dateFin) || null }).toLowerCase()}`];
    default:
      return [];
  }
}

// Date et heure d'une entrée, au fuseau de la société.
export function horodatageEntree(e: Pick<EntreeJournalContrat, 'createdAt'>, fuseau: string): string {
  const instant = new Date(e.createdAt);
  if (Number.isNaN(instant.getTime())) return '';
  return `${jourFrancais(jourCivilEntrepriseIso(fuseau, instant))} ${formatCompanyDateTime(instant, fuseau, { hour: '2-digit', minute: '2-digit' })}`;
}
