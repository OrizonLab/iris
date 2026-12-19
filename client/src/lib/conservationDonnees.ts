// Onglet « Conservation » de l'Administration, partie en lecture (C-4 de l'avis de l'expert-comptable du 18-12-2026, issue
// #953, section 7, point 4 : « chaque durée, son plancher légal (en lecture) et sa source, les paramètres ; avertissement tant
// qu'aucun exercice n'est saisi » ; QN-C7 A, réponse de Nelson du 18-12-2026 « Oui, toutes les recommandations » : écran en
// lecture avant la mise en service ; lot choisi par Nelson le 19-12-2026, « Écran Conservation en lecture »). Textes tirés du
// tableau de docs/CONSERVATION-DONNEES.md, sans nom de table ni code interne. Partie pure, testée sous tsx --test : aucun
// import d'api.ts ni d'import.meta.env.
import { dureeEnAns, LIBELLES_TYPES_JOURNAL, nomTypeProtege } from './conservationJournal';

/** Valeurs lues de GET /api/journal-administration : seules sources des durées affichées (aucune écrite ici). */
export type ValeursConservation = {
  conservationJours: number;
  conservationSansLienComptableAns: number;
  conservationReferentielsAns: number;
  typesReferentielsFacturation: readonly string[];
};

export type LigneConservation = {
  donnee: string;
  duree: string;
  depart: string;
  nature: string;
  source: string;
  application: string;
};

export const TITRE_CONSERVATION = 'Durées de conservation des données';

export const COLONNES_CONSERVATION = ['Donnée', 'Durée', 'Point de départ', 'Nature', 'Source', 'Application'] as const;

// États d'application d'une durée : appliquée par la purge quotidienne, pas encore (rien n'est supprimé d'ici là), ou jamais.
export const APPLICATION_APPLIQUEE = 'Appliquée : supprimées chaque jour une fois la durée échue';
export const APPLICATION_A_VENIR = 'Pas encore appliquée : conservées sans limite pour l’instant';
export const APPLICATION_JAMAIS = 'Jamais supprimées';

export const NATURE_LEGALE = 'Règle légale, fixée dans le code';

export const INTRODUCTION_CONSERVATION =
  'Durées pendant lesquelles Iris conserve les entrées de ses journaux et les comptes rendus signés, qu’il supprime à leur échéance. '
  + 'Les factures, avoirs, devis, clients, chantiers et interventions ne sont jamais supprimés par cette purge ; la durée de conservation des autres données reste à fixer par la société pour son registre des traitements.';

/** Règle des dix ans, écrite une fois au-dessus du tableau ; durée reçue de l'API. */
export function texteRegleDixAns(ans: number): string {
  return `Règle des ${dureeEnAns(ans)} (règle légale, fixée dans le code ; LPF art. L102 B, dans la rédaction de l’art. 36 de la loi n° 2026-534 du 25-06-2026, et C. com. art. L123-22) : ${dureeEnAns(ans)} comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient ; tant que cet exercice n’est pas connu, rien n’est supprimé.`;
}

export const TEXTE_REGLAGES_CONSERVATION =
  'Les deux durées réglables se modifient dans l’onglet « Journal », par le super administrateur ; chaque changement est journalisé. Les durées légales ne se modifient pas.';

/** Avertissement tant qu'aucun exercice comptable n'est saisi (GET /api/company/exercices, renseigne === false). */
export const AVERTISSEMENT_CONSERVATION_SANS_EXERCICE =
  'Aucune donnée liée à la comptabilité n’est supprimée : la date de clôture de l’exercice n’est pas renseignée. Le super administrateur la saisit dans la page Société (menu « Réglages »), bloc « Exercice comptable ». Une entrée antérieure au premier exercice n’est pas supprimée non plus.';

export const TEXTE_VALIDATION_JURISTE =
  'La durée des données sans lien comptable, la qualification des signatures et l’information des salariés et des clients restent à faire valider par le juriste ou le délégué à la protection des données de la société.';

export const MESSAGE_CONSERVATION_IMPOSSIBLE = 'Les durées de conservation n’ont pas pu être chargées. Rechargez la page pour réessayer.';

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

function liste(noms: readonly string[]): string {
  if (noms.length <= 1) return noms.join('');
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

/** Lignes du tableau, dans l'ordre de docs/CONSERVATION-DONNEES.md ; durées reçues de l'API. */
export function lignesConservation(valeurs: ValeursConservation): LigneConservation[] {
  const dix = dureeEnAns(valeurs.conservationReferentielsAns);
  const regleDix = `${majuscule(dix)} (règle des ${dix})`;
  const sansLien = dureeEnAns(valeurs.conservationSansLienComptableAns);
  const jours = `${valeurs.conservationJours} ${valeurs.conservationJours === 1 ? 'jour' : 'jours'}`;
  const proteges = valeurs.typesReferentielsFacturation;
  const autresTypes = Object.keys(LIBELLES_TYPES_JOURNAL).filter((type) => !proteges.includes(type));
  return [
    {
      donnee: 'Compte rendu d’intervention signé : tracé de la signature, nom du signataire, texte du compte rendu et ses entrées du journal des chantiers, gardés ensemble',
      duree: regleDix,
      depart: 'Plus tardive de la signature et des factures ou avoirs émis pour l’intervention',
      nature: NATURE_LEGALE,
      source: 'Piste d’audit fiable, comme un bon de livraison : BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490',
      application: APPLICATION_A_VENIR,
    },
    {
      donnee: 'Journal des factures et des avoirs, du plan comptable et des règles comptables',
      duree: `${regleDix} ; jamais pour l’annulation d’une facture annulée sans avoir`,
      depart: 'Date de l’entrée',
      nature: NATURE_LEGALE,
      source: 'BOI-BIC-DECLA-30-10-20-40 § 220 et 480',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Envois des factures, avoirs, devis et contrats de maintenance',
      duree: regleDix,
      depart: 'Date de l’envoi',
      nature: NATURE_LEGALE,
      source: 'BOI-TVA-DECLA-30-20-30-20 § 70 et 120 ; BOI-BIC-DECLA-30-10-20-40 § 490',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Envois des comptes rendus d’intervention et des rapports de chantier',
      duree: 'Celle du compte rendu signé',
      depart: 'Celui du compte rendu signé',
      nature: 'Suit le compte rendu signé',
      source: 'Celle du compte rendu signé (première ligne)',
      application: APPLICATION_A_VENIR,
    },
    {
      donnee: 'Journal des chantiers : heures, achats, coûts des interventions, contrats de maintenance, contrats récurrents, chantiers et devis',
      duree: regleDix,
      depart: 'Date de l’entrée',
      nature: NATURE_LEGALE,
      source: 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 70, 90 et 130',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Journal des chantiers : changement de l’identité fiscale ou du pays de facturation d’un client',
      duree: regleDix,
      depart: 'Date de l’entrée',
      nature: NATURE_LEGALE,
      source: 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 120',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Journal des chantiers : interventions, comptes rendus et signatures',
      duree: `${regleDix} si une facture ou un avoir émis porte l’intervention, sa suite, son chantier ou son contrat de maintenance ; sinon, celle des données sans lien comptable (${sansLien})`,
      depart: 'Date de l’entrée',
      nature: 'Règle légale ou réglage de la société, selon la facturation',
      source: 'Donnée liée à la comptabilité : BOI-BIC-DECLA-30-10-20-40 § 210 à 240',
      application: APPLICATION_A_VENIR,
    },
    {
      donnee: 'Désactivations et réactivations de fiches clients ; passages de la génération des visites',
      duree: `${majuscule(sansLien)} (réglage de un à cinq ans ; cinq ans à l’installation), comptés depuis le 31-12 de l’année de l’entrée`,
      depart: 'Date de l’entrée ; jour du passage pour la génération des visites',
      nature: `Réglage de la société (valeur actuelle : ${sansLien})`,
      source: 'Aucune durée légale. Cinq ans : contrats et correspondance commerciale (C. com. art. L110-4 ; C. civ. art. 2224 ; fiche F10029 de service-public.fr). Un ou trois ans : recommandations de la CNIL sur la journalisation',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Journal des chantiers : toute autre entrée',
      duree: 'Sans limite',
      depart: '—',
      nature: 'Règle de prudence, fixée dans le code',
      source: 'Aucun texte : entrée non classée, gardée par prudence',
      application: APPLICATION_JAMAIS,
    },
    {
      donnee: `Journal des paramètres et des droits : ${liste(proteges.map(nomTypeProtege))}`,
      duree: regleDix,
      depart: 'Date de l’entrée',
      nature: NATURE_LEGALE,
      source: 'LPF art. L102 B, I, al. 1 : référentiels de facturation',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: `Journal des paramètres et des droits : autres entrées (${liste(autresTypes.map(nomTypeProtege))})`,
      duree: `${jours} (réglage de 1 à 90 jours ; 90 à l’installation)`,
      depart: 'Date de l’entrée',
      nature: `Réglage de la société (valeur actuelle : ${jours}) ; classement de la fiche intervenant, de la rémunération commerciale et de la prime mensuelle encore à confirmer`,
      source: 'Aucune durée légale ; la CNIL recommande six mois à un an pour la journalisation, au-delà du plafond de 90 jours (à faire valider)',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Signature d’un devis : nom saisi, empreinte et copies d’identité',
      duree: `${regleDix} pour un devis qui a conduit à une facture (à confirmer)`,
      depart: 'À confirmer avec la qualification ; pour le devis d’un particulier conclu par voie électronique, à partir de 120 € : livraison ou prestation',
      nature: 'Règle légale, qualification à confirmer par un juriste',
      source: 'BOI-TVA-DECLA-30-20-30-20 § 70 ; C. consom. art. L213-1, D213-1 et D213-2 ; fiche F10029 de service-public.fr',
      application: APPLICATION_A_VENIR,
    },
  ];
}
