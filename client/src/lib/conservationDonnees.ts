// Onglet « Conservation » de l'Administration, partie en lecture (C-4 de l'avis de l'expert-comptable du 18-12-2026, issue
// #953, section 7, point 4 : « chaque durée, son plancher légal (en lecture) et sa source, les paramètres ; avertissement tant
// qu'aucun exercice n'est saisi » ; QN-C7 A, réponse de Nelson du 18-12-2026 « Oui, toutes les recommandations » : écran en
// lecture avant la mise en service ; lot choisi par Nelson le 19-12-2026, « Écran Conservation en lecture »). Textes tirés du
// tableau de docs/CONSERVATION-DONNEES.md, sans nom de table ni code interne. Partie pure, testée sous tsx --test : aucun
// import d'api.ts ni d'import.meta.env.
import { dureeEnAns, LIBELLES_TYPES_JOURNAL, nomTypeProtege, TYPE_JOURNAL_GEL } from './conservationJournal';

/** Valeurs lues de GET /api/journal-administration : seules sources des durées affichées (aucune écrite ici). */
export type ValeursConservation = {
  conservationJours: number;
  conservationSansLienComptableAns: number;
  conservationComptesRendusSupplementAns: number;
  conservationReferentielsAns: number;
  typesReferentielsFacturation: readonly string[];
  typesRemuneration?: readonly string[];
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
// Gel en cas de litige (lot C-b) : la purge quotidienne saute les données d'un client gelé.
export const APPLICATION_GEL = 'Appliqué : la purge ne supprime aucune de ces données d’un client gelé';

// « Non réglable » plutôt que « fixée dans le code » : certaines de ces règles (lot C) ne sont pas encore codées (N7 de la
// relecture de l'expert-comptable du 19-12-2026 sur #958).
export const NATURE_LEGALE = 'Règle légale, non réglable';

// Introduction : C-1 de l'audit des droits de #958 (aucune suppression annoncée pour les lignes « Pas encore appliquée ») et E9 de
// la relecture de l'expert-comptable du 19-12-2026 (pièces : durée légale à sourcer par la société, et non librement fixée).
export const INTRODUCTION_CONSERVATION =
  'Durées pendant lesquelles Iris conserve les entrées de ses journaux, les comptes rendus d’intervention et les signatures des devis. La colonne « Application » dit lesquelles Iris supprime déjà chaque jour à leur échéance ; les autres sont conservées sans limite pour l’instant. Un gel en cas de litige suspend la suppression, à leur échéance, des données d’un client (dernière ligne). '
  + 'Les factures, avoirs, devis, contrats, clients, chantiers et interventions eux-mêmes ne sont jamais supprimés par cette purge ; leurs durées de conservation, comme celles des autres données d’Iris, restent à sourcer et à écrire par la société dans son registre des traitements.';

/** Règle des dix ans, écrite une fois au-dessus du tableau ; durée reçue de l'API (texte : N1 de la relecture de l'expert-comptable). */
export function texteRegleDixAns(ans: number): string {
  return `Règle des ${dureeEnAns(ans)} (durée légale, fixée dans le code : LPF art. L102 B, dans la rédaction de l’art. 36 de la loi n° 2026-534 du 25-06-2026, et C. com. art. L123-22) : ${dureeEnAns(ans)} comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient, au fuseau de la société (le plus prudent des points de départ possibles) ; tant que cet exercice n’est pas connu, rien n’est supprimé.`;
}

// N-V6 de #959 et N12 du contrôle de cohérence du cadrage du lot C-a : trois réglages, et la durée supplémentaire des comptes
// rendus s'ajoute au plancher légal sans le réduire ; le gel en cas de litige se pose au même endroit (lot C-b).
export const TEXTE_REGLAGES_CONSERVATION =
  'Les trois durées réglables (autres entrées du journal des paramètres et des droits, données sans lien comptable, durée supplémentaire des comptes rendus) se modifient dans l’onglet « Journal », par le super administrateur, qui y pose et lève aussi les gels en cas de litige ; chaque changement est journalisé. Les durées légales ne se réduisent pas.';

/** Avertissement tant qu'aucun exercice comptable n'est saisi (GET /api/company/exercices, renseigne === false). */
export const AVERTISSEMENT_CONSERVATION_SANS_EXERCICE =
  'Aucune donnée liée à la comptabilité n’est supprimée : la date de clôture de l’exercice n’est pas renseignée. Le super administrateur la saisit dans la page Société (menu « Réglages »), bloc « Exercice comptable ». Une entrée antérieure au premier exercice n’est pas supprimée non plus.';

// E10 de la relecture de l'expert-comptable : réserves R-C2 à R-C5, points 12, 15 et 16 de l'avis de #953.
export const TEXTE_VALIDATION_JURISTE =
  'Restent à faire valider par le juriste ou le délégué à la protection des données de la société : la durée des données sans lien comptable et celle des autres entrées du journal des paramètres et des droits ; la qualification des comptes rendus et des devis signés et du tracé de la signature ; la durée des comptes rendus non signés d’une intervention non facturée ; l’usage du gel en cas de litige (quand le poser et le lever, son unité, les données sans client qu’il ne couvre pas), l’accès aux données gelées, l’information de la personne avant la levée d’un gel posé à sa demande, le contenu du motif et la durée de la trace d’un gel ; la conservation, pendant la durée légale, du nom et de l’identifiant des salariés dans les entrées liées à la comptabilité ; les obligations de conservation propres aux métiers de la société ; le registre des traitements et l’information des salariés et des clients.';

export const MESSAGE_CONSERVATION_IMPOSSIBLE = 'Les durées de conservation n’ont pas pu être chargées. Rechargez la page pour réessayer.';

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

function liste(noms: readonly string[]): string {
  if (noms.length <= 1) return noms.join('');
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

/**
 * Lignes du tableau, dans l'ordre de docs/CONSERVATION-DONNEES.md ; durées reçues de l'API. Textes corrigés par la relecture de
 * l'expert-comptable du 19-12-2026 sur #958 (réserve RT-958-1 : E1 à E3 ; E4 à E8, N2, N4 à N6, N8).
 */
export function lignesConservation(valeurs: ValeursConservation): LigneConservation[] {
  const dix = dureeEnAns(valeurs.conservationReferentielsAns);
  const regleDix = `${majuscule(dix)} (règle des ${dix})`;
  const sansLien = dureeEnAns(valeurs.conservationSansLienComptableAns);
  const comptes = valeurs.conservationSansLienComptableAns === 1 ? 'compté' : 'comptés';
  const supplement = valeurs.conservationComptesRendusSupplementAns;
  const rattachements = 'par l’intervention ou une intervention de sa chaîne de suites, son chantier ou le chantier ouvert par le même devis, ou son contrat de maintenance (y compris les échéances d’un contrat récurrent auquel ce contrat est ou a été rattaché, toutes périodes du contrat confondues)';
  const jours = `${valeurs.conservationJours} ${valeurs.conservationJours === 1 ? 'jour' : 'jours'}`;
  const dureeComptesRendus = supplement > 0 ? `${regleDix}, plus ${dureeEnAns(supplement)} de durée supplémentaire réglée` : `${regleDix} ; aucune durée supplémentaire réglée`;
  const proteges = valeurs.typesReferentielsFacturation;
  // Les entrées d'un gel en cas de litige suivent la ligne des données sans lien comptable (réponse de Nelson du 21-12-2026,
  // « Cinq ans, gardée pendant le gel ») : elles sortent des autres entrées.
  // Les entrées de la rémunération des commerciaux suivent la règle des dix ans (cadrage de l'arrêté des commissions, R-C6).
  const remuneration = valeurs.typesRemuneration ?? [];
  const autresTypes = Object.keys(LIBELLES_TYPES_JOURNAL).filter((type) => !proteges.includes(type) && !remuneration.includes(type) && type !== TYPE_JOURNAL_GEL);
  return [
    {
      donnee: 'Compte rendu d’intervention signé : tracé de la signature, nom du signataire, empreinte, compte qui enregistre la signature, texte et auteur du compte rendu, et leurs entrées du journal des chantiers, gardés ensemble',
      duree: dureeComptesRendus,
      depart: `Plus tardive de la signature et des factures ou avoirs émis rattachés à l’intervention, ${rattachements}`,
      nature: 'Règle légale pour une intervention facturée ; même durée, par choix de la société, pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)',
      source: 'Piste d’audit fiable, comme un bon de livraison : BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Compte rendu d’intervention non signé : texte et auteur, et son entrée du journal des chantiers',
      duree: dureeComptesRendus,
      depart: `Plus tardive de la création du compte rendu et des factures ou avoirs émis rattachés à l’intervention, ${rattachements}`,
      nature: 'Règle légale pour une intervention facturée ; même durée que le compte rendu signé, par choix de la société (décision du 19-12-2026), pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)',
      source: 'Intervention facturée : piste d’audit fiable, comme le compte rendu signé (BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490) ; intervention non facturée : aucune durée légale, durée choisie par la société (règlement général sur la protection des données, art. 5, 1, e), à valider par le juriste',
      application: APPLICATION_APPLIQUEE,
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
      // Lot K-2d : transmissions faites hors d'Iris, notées à la main (choix 8 du commentaire 7953976007 de #980 : dix ans,
      // règle (d), comme les envois, gel compris ; section 7, point 4, de l'avis de l'expert-comptable sur #986). Lot K-2e : la
      // raison de l'avertissement, gardée avec la transmission (réponse de Nelson du 22-12-2026 à Q-989-1).
      donnee: 'Transmissions des factures et des avoirs faites hors d’Iris (canal, date, avertissement confirmé et sa raison, annulation et son motif)',
      duree: regleDix,
      depart: 'Date de la saisie ou, pour une transmission annulée, de son annulation',
      nature: NATURE_LEGALE,
      source: 'BOI-TVA-DECLA-30-20-30-20 § 120 et 220 ; Livre des procédures fiscales, art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20)',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Passages de la facturation automatique des contrats récurrents (factures émises, périodes refusées et leur motif)',
      duree: regleDix,
      depart: 'Jour du début du passage',
      nature: 'Règle légale, non réglable (piste d’audit fiable) ; durée retenue le 22-12-2026 : celle du journal des factures',
      source: `Livre des procédures fiscales, art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20) ; ${dix}, comme le journal des factures`,
      application: APPLICATION_APPLIQUEE,
    },
    {
      // Lot K-3b-2 : envois de l'information avant reconduction notés (code de la consommation, art. L215-1). Durée : décision de
      // Nelson du 23-12-2026 à 06:49:02 UTC, carte « Combien de temps garder la trace des courriers d'information avant
      // reconduction ? », réponse « Fin du contrat plus 5 ans » (section A4 de l'avis de l'expert-comptable sur K-3b-2, option (b)).
      // Aucune purge n'est encore écrite : suppression refusée en base.
      donnee: 'Informations avant reconduction des contrats récurrents notées (date, canal, référence, avertissement confirmé, annulation et son motif)',
      duree: `Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins ${dix} après l’envoi ou son annulation ; jamais pendant un gel`,
      depart: 'Fin du contrat ; date de l’envoi ou de son annulation',
      nature: 'Choix de la société, au-dessus du minimum légal (preuve de l’information du client) ; durée décidée le 23-12-2026',
      source: 'Code de la consommation, art. L215-1 ; fiche F10029 de Service Public Entreprendre (contrats et correspondance commerciale : cinq ans) ; BOI-BIC-DECLA-30-10-20-40 § 490',
      application: APPLICATION_A_VENIR,
    },
    {
      // Lot K-3b-3 : confirmations de la résiliation au client notées (code de la consommation, art. L215-1-1). Durée : question
      // posée à Nelson le 24-12-2026, « Combien de temps garder la trace des confirmations de résiliation ? », sans réponse à
      // l'écriture du lot ; option recommandée appliquée, même durée que l'information avant reconduction (choix par défaut, à
      // confirmer). Aucune purge n'est encore écrite : suppression refusée en base.
      donnee: 'Confirmations de la résiliation des contrats récurrents notées (date, canal, référence, dernier jour annoncé, annulation et son motif)',
      duree: `Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins ${dix} après l’envoi ou son annulation ; jamais pendant un gel`,
      depart: 'Fin du contrat ; date de l’envoi ou de son annulation',
      nature: 'Choix de la société, au-dessus du minimum légal (preuve de la confirmation donnée au client) ; choix par défaut, à confirmer',
      source: 'Code de la consommation, art. L215-1-1 ; fiche F10029 de Service Public Entreprendre (contrats et correspondance commerciale : cinq ans) ; BOI-BIC-DECLA-30-10-20-40 § 490',
      application: APPLICATION_A_VENIR,
    },
    {
      donnee: 'Envois des comptes rendus d’intervention et des rapports de chantier',
      duree: `Envoi d’un compte rendu : celle des entrées de sa chaîne d’interventions (ligne du journal des interventions), et pas avant la suppression des comptes rendus de l’intervention ; envoi d’un rapport de chantier : ${dix} (règle des ${dix}), et pas avant la suppression des comptes rendus des interventions du chantier`,
      depart: 'Compte rendu : celui de sa chaîne d’interventions ; rapport de chantier : date de l’envoi',
      nature: 'Choix de la société, qui suit les comptes rendus',
      source: 'Celle des comptes rendus (deux premières lignes), qu’elle suit',
      application: APPLICATION_APPLIQUEE,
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
      duree: `${regleDix} si une facture ou un avoir émis est rattaché à l’intervention, ${rattachements} ; sinon, celle des données sans lien comptable (${sansLien}, ${comptes} depuis le 31-12 de l’année). Entrées d’un compte rendu et de sa signature : celle du compte rendu (deux premières lignes)`,
      depart: 'Dernière activité de la chaîne d’interventions, ou, si elle est plus tardive, dernière facture ou dernier avoir émis rattaché ; suppression d’un bloc, une fois toutes les interventions de la chaîne terminées ou annulées, aucune à suivre, aucune facture en brouillon, et ses chantiers et contrats terminés ou annulés ; entrées d’un compte rendu : celui du compte rendu',
      nature: 'Règle légale ou réglage de la société, selon la facturation',
      source: 'Donnée liée à la comptabilité : BOI-BIC-DECLA-30-10-20-40 § 210 à 240',
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Désactivations et réactivations de fiches clients ; passages de la génération des visites ; entrées d’un gel en cas de litige du journal des paramètres et des droits (pose, motif, levée), jamais supprimées tant que le client est gelé',
      duree: `${majuscule(sansLien)} (réglage de un à cinq ans ; cinq ans à l’installation), ${comptes} depuis le 31-12 de l’année de l’entrée`,
      depart: 'Date de l’entrée ; jour du passage pour la génération des visites',
      nature: `Réglage de la société (valeur actuelle : ${sansLien})`,
      source: 'Aucune durée légale. Cinq ans : contrats et correspondance commerciale (fiche F10029 de Service Public Entreprendre, qui renvoie à C. com. art. L110-1 à L110-4 et C. civ. art. 2224). Un ou trois ans : recommandations de la CNIL sur la journalisation. Entrées d’un gel : la société doit pouvoir démontrer qu’elle a gardé puis supprimé des données pour un litige (règlement général sur la protection des données, art. 5, 2)',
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
      source: 'Tables de paramétrage et fichiers référentiels liés à la facture : BOI-BIC-DECLA-30-10-20-40 § 230, 490 et 590',
      application: APPLICATION_APPLIQUEE,
    },
    ...(remuneration.length ? [{
      donnee: `Journal des paramètres et des droits : ${liste(remuneration.map(nomTypeProtege))}`,
      duree: regleDix,
      depart: 'Date de l’entrée',
      nature: 'Commissions préparées pour la paie depuis Iris (arrêté des commissions) ; plancher non réglable',
      source: 'Commissions versées depuis Iris : BOI-BIC-DECLA-30-10-20-40 § 230 (point 11 de l’avis de l’expert-comptable du 18-12-2026, réserve R-C6)',
      application: APPLICATION_APPLIQUEE,
    }] : []),
    {
      donnee: `Journal des paramètres et des droits : autres entrées (${liste(autresTypes.map(nomTypeProtege))})`,
      duree: `${jours} (réglage de 1 à 90 jours ; 90 à l’installation)`,
      depart: 'Date de l’entrée',
      nature: `Réglage de la société (valeur actuelle : ${jours}) ; classement de la fiche intervenant encore à confirmer`,
      source: `Comptes, droits, modules, clés d’intégration et partage du planning : aucune durée légale ; la CNIL recommande de six mois à un an pour la traçabilité des actions des utilisateurs, au-dessus du plafond de 90 jours (à faire valider). Fiche intervenant : ${dix} si la société valorise ses travaux en cours avec les coûts d’Iris (BOI-BIC-DECLA-30-10-20-40 § 230), à confirmer`,
      application: APPLICATION_APPLIQUEE,
    },
    {
      donnee: 'Signature d’un devis : nom saisi du signataire, empreinte, compte qui l’enregistre, identité de l’émetteur et nom et adresse du client recopiés à la signature',
      duree: `${regleDix} pour un devis qui a conduit à une facture (à confirmer) ; sans facture, à fixer avec la qualification`,
      depart: 'À confirmer avec la qualification ; pour un devis conclu par voie électronique avec un consommateur, à partir de 120 € : livraison ou prestation',
      nature: 'Règle légale, qualification à confirmer par un juriste',
      source: 'BOI-TVA-DECLA-30-20-30-20 § 70 ; C. consom. art. L213-1, D213-1 et D213-2 ; fiche F10029 de Service Public Entreprendre',
      application: APPLICATION_A_VENIR,
    },
    {
      donnee: 'Gel en cas de litige : données d’un client gelé que la purge supprimerait (comptes rendus et leurs signatures, entrées du journal des chantiers et du journal des factures, envois, transmissions notées hors d’Iris)',
      duree: 'Aucune suppression tant que le gel n’est pas levé ; à la levée, chaque donnée retrouve son échéance, sans délai ajouté : celles dont l’échéance est passée sont supprimées aussitôt',
      depart: 'Pose du gel par le super administrateur, dans l’onglet « Journal »',
      nature: 'Choix de la société : gel posé et levé à la main par le super administrateur, journalisé (pose et levée gardées comme les données sans lien comptable, et tant que le client est gelé)',
      source: 'Règlement général sur la protection des données, art. 17, 3, e (constatation, exercice ou défense de droits en justice)',
      application: APPLICATION_GEL,
    },
  ];
}
