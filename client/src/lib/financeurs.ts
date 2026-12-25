// Financeurs et location financée (lot K-6, écrans K-6b ; réponses de Nelson du 25-12-2026 aux questions Q-K6-1 à Q-K6-5,
// issue #1049). Le financeur achète le matériel, le loue au client et lui facture les loyers : Iris ne garde que l'essentiel
// du contrat (financeur, numéro de dossier, début, durée, date de fin, loyer et périodicité indicatifs) et ne facture aucun
// loyer. Le serveur (server/src/domaines/contratsRecurrents/location.ts et financeurs.ts) reste la source des règles : l'écran
// affiche ses refus. Types, libellés et corps des requêtes, sans import d'api.ts, pour être testés sous tsx --test.
import { fmtEuroCentime } from './formats';
import { valeurSaisie } from './mainOeuvre';
import { jourDe, libellePeriodicite, LIBELLES_STATUT, LIBELLES_TERME, saisieDe, type ContratRecurrent, type TermeContrat } from './contratsRecurrents';

export type Financeur = {
  id: string; clientId: string; actif: boolean; createdAt: string; updatedAt: string;
  client: { id: string; raisonSociale: string; actif: boolean; typeClient: string };
  _count?: { contratsRecurrents: number };
};

// Libellés (choix par défaut 2 de l'issue #1049, à confirmer) : mêmes mots que les messages du serveur.
export const LIBELLE_LOCATION = 'Location financée';
export const LIBELLE_FINANCEUR = 'Financeur';
export const LIBELLE_NUMERO_DOSSIER = 'Numéro de dossier';
export const LIBELLE_LOYER = 'Loyer indicatif HT';
export const LIBELLE_DUREE_LOCATION = 'Durée de la location';
export const LIBELLE_DATE_FIN = 'Date de fin';
// Condition C-K6-1 de l'avis de l'expert-comptable sur le cadrage (#1049) : le loyer affiché est indicatif et ne se facture
// pas dans Iris.
export const AIDE_LOYER = 'Indicatif, par période : les loyers sont facturés au client par le financeur, pas par Iris.';
export const AIDE_LOCATION = 'Le financeur achète le matériel, le loue au client et lui facture les loyers. Le matériel se facture au financeur par une facture hors affaire, depuis l’écran Factures.';

// Saisie du formulaire d'une location, en texte (JJ-MM-AAAA pour les dates) ; aucune valeur proposée à la création.
export type SaisieLocation = {
  libelle: string; dateSignature: string; numeroDossier: string; loyerHt: string;
  periodiciteFacturationMois: string; terme: TermeContrat | ''; dureeEngagementMois: string;
};

export const saisieLocationVide = (): SaisieLocation => ({
  libelle: '', dateSignature: '', numeroDossier: '', loyerHt: '', periodiciteFacturationMois: '', terme: '', dureeEngagementMois: '',
});

export function saisieLocationDe(contrat: ContratRecurrent): SaisieLocation {
  return {
    libelle: contrat.libelle, dateSignature: saisieDe(contrat.dateSignature), numeroDossier: contrat.numeroDossier ?? '',
    loyerHt: contrat.loyerHt === null || contrat.loyerHt === undefined ? '' : valeurSaisie(contrat.loyerHt),
    periodiciteFacturationMois: String(contrat.periodiciteFacturationMois), terme: contrat.terme,
    dureeEngagementMois: contrat.dureeEngagementMois === null ? '' : String(contrat.dureeEngagementMois),
  };
}

// Corps de la création (POST /api/contrats-recurrents, type LOCATION) : le loyer vide part à null (« non connu »).
export function corpsCreationLocation(entete: { clientId: string; financeurId: string; dateDebut: string }, s: SaisieLocation): Record<string, unknown> {
  const corps: Record<string, unknown> = {
    type: 'LOCATION', clientId: entete.clientId, financeurId: entete.financeurId, dateDebut: entete.dateDebut.trim(),
    libelle: s.libelle, numeroDossier: s.numeroDossier, loyerHt: s.loyerHt.trim() || null,
    periodiciteFacturationMois: s.periodiciteFacturationMois, terme: s.terme, dureeEngagementMois: s.dureeEngagementMois,
  };
  if (s.dateSignature.trim()) corps.dateSignature = s.dateSignature.trim();
  return corps;
}

// Corps de la modification : seuls les champs changés. Le loyer part toujours avec une périodicité changée (le serveur
// l'exige alors : le loyer est celui d'une période).
export function corpsModificationLocation(avant: SaisieLocation, apres: SaisieLocation): Record<string, unknown> {
  const corps: Record<string, unknown> = {};
  if (apres.libelle !== avant.libelle) corps.libelle = apres.libelle;
  if (apres.dateSignature.trim() !== avant.dateSignature.trim()) corps.dateSignature = apres.dateSignature.trim() || null;
  if (apres.numeroDossier !== avant.numeroDossier) corps.numeroDossier = apres.numeroDossier;
  const periodiciteChange = apres.periodiciteFacturationMois !== avant.periodiciteFacturationMois;
  if (periodiciteChange) corps.periodiciteFacturationMois = apres.periodiciteFacturationMois;
  if (periodiciteChange || apres.loyerHt.trim() !== avant.loyerHt.trim()) corps.loyerHt = apres.loyerHt.trim() || null;
  if (apres.terme !== avant.terme) corps.terme = apres.terme;
  if (apres.dureeEngagementMois.trim() !== avant.dureeEngagementMois.trim()) corps.dureeEngagementMois = apres.dureeEngagementMois;
  return corps;
}

// Loyer lisible : « 1 234,56 € HT par mois », ou « Non renseigné ».
export function loyerLisible(contrat: Pick<ContratRecurrent, 'loyerHt' | 'periodiciteFacturationMois'>): string {
  if (contrat.loyerHt === null || contrat.loyerHt === undefined) return 'Non renseigné';
  const periode: Record<number, string> = { 1: 'par mois', 3: 'par trimestre', 6: 'par semestre', 12: 'par an' };
  return `${fmtEuroCentime(contrat.loyerHt)} HT ${periode[contrat.periodiciteFacturationMois] ?? ''}`.trim();
}

export const nomFinanceur = (contrat: Pick<ContratRecurrent, 'financeur'>): string => contrat.financeur?.client.raisonSociale ?? '—';

// Lignes de la fiche d'une location : terme, valeur.
export function lignesFicheLocation(contrat: ContratRecurrent): [string, string][] {
  return [
    ['Client', contrat.client.raisonSociale], ['Type', LIBELLE_LOCATION], ['Statut', LIBELLES_STATUT[contrat.statut]],
    [LIBELLE_FINANCEUR, `${nomFinanceur(contrat)}${contrat.financeur && !contrat.financeur.actif ? ' (désactivé)' : ''}`],
    [LIBELLE_NUMERO_DOSSIER, contrat.numeroDossier ?? '—'],
    ['Date de début', jourDe(contrat.dateDebut)], [LIBELLE_DATE_FIN, jourDe(contrat.dateFinLocation) || '—'],
    [LIBELLE_DUREE_LOCATION, contrat.dureeEngagementMois === null ? '—' : `${contrat.dureeEngagementMois} mois`],
    ['Date de signature', jourDe(contrat.dateSignature) || '—'],
    [LIBELLE_LOYER, loyerLisible(contrat)], ['Périodicité des loyers', libellePeriodicite(contrat.periodiciteFacturationMois)],
    ['Terme des loyers', LIBELLES_TERME[contrat.terme]],
  ];
}

// Ligne du registre d'une location, sous le client et le type.
export function ligneListeLocation(contrat: ContratRecurrent): string {
  const fin = jourDe(contrat.dateFinLocation);
  return `${LIBELLE_FINANCEUR} : ${nomFinanceur(contrat)} · Dossier n° ${contrat.numeroDossier ?? '—'} · Début : ${jourDe(contrat.dateDebut)}${fin ? ` · Fin : ${fin}` : ''}`;
}
