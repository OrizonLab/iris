import type { APIRequestContext, Page, Response } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit, jetonPour } from './fixtures';

// Lot « Écran Conservation en lecture » (partie en lecture de C-4). Réponse de Nelson du 19-12-2026 (10:07:26 UTC), carte « Quel
// lot dois-je commencer après le lot B de la conservation ? », option « Écran Conservation en lecture » (« l'administration
// affiche les durées, leurs sources et les réglages, préalable à la mise en service ») ; avis de l'expert-comptable du
// 18-12-2026 (issue 953), section 7, point 4 ; QN-C7 A. Cadrage du lot :
//  - périmètre 1 et B1 du contrôle mode 1 : onglet « Conservation » de l'Administration, à côté de « Journal », ouvert aux mêmes
//    comptes (administrateur, directeur, super administrateur : TYPES_ADMINISTRATION), en lecture seule ; l'assistante technique
//    et les autres comptes qui ouvrent l'Administration réduite ne le voient pas ;
//  - périmètre 2 : introduction, avertissement (role="note") tant qu'aucun exercice n'est saisi (GET /api/company/exercices,
//    renseigne === false), rien si cette lecture échoue (C4) ; tableau d'une ligne par catégorie de docs/CONSERVATION-DONNEES.md ;
//    valeurs actuelles des deux réglages lues de l'API ; renvoi en texte vers l'onglet « Journal » ; phrase du juriste ;
//  - périmètre 3 et C5, N6 : aucune route nouvelle ; GET /api/journal-administration en échec → message role="alert" (message
//    du réseau ou de la réponse illisible, sinon refus du serveur, sinon « Les durées de conservation n’ont pas pu être chargées.
//    Rechargez la page pour réessayer. ») et aucun tableau ;
//  - critères : changer une durée dans « Journal » change la valeur affichée au retour sur l'onglet ; l'avertissement disparaît
//    avec un exercice saisi ; dates « 31-12 » ; aucun nom de table ni code interne (B3) ;
//  - B3 : textes exacts, ceux de client/src/lib/conservationDonnees.ts (prouvés aussi par tests/conservationDonnees.test.ts).
//
// Lot C-a des durées de conservation (cadrage du lot C-a, section 4) : treize lignes, celle du compte rendu non signé (jamais
// supprimé, B1) en deuxième position ; lignes du compte rendu signé, de ses envois et des entrées liées à une intervention
// appliquées, avec leurs rattachements (RB-1) ; valeur actuelle de la durée supplémentaire des comptes rendus signés, lue de l'API ;
// trois durées réglables. Textes : ceux de client/src/lib/conservationDonnees.ts (prouvés aussi par conservationDonnees.test.ts).
//
// Lot C-b des durées de conservation (cadrage du lot C-b, points 4 ter, 5 et 10 ; réponses de Nelson du 19-12-2026 « Lot C-b : gel
// en cas de litige » et « Comme un compte rendu signé ») : quatorze lignes ; le compte rendu non signé prend la règle du signé
// (même durée, départ à sa création, « Appliquée ») ; envois et entrées des comptes rendus sans « signés » ; 14e ligne « Gel en cas
// de litige » (application propre, source en toutes lettres) ; aucune liste de clients gelés dans l'onglet ; la ligne des autres
// entrées du journal des paramètres nomme le gel. Les messages de l'onglet « Journal » se lisent dans la section du journal, hors
// du bloc du gel, dont le sélecteur de clients a ses propres annonces (role="status").
//
// Lot « trace d'un gel gardée cinq ans » (QN-964-1 ; réponse de Nelson du 21-12-2026, « Cinq ans, gardée pendant le gel » ; cadrage
// du lot, périmètre 3 et compléments B2, B6, textes fixés mot pour mot) : le type « Gel en cas de litige » quitte la ligne des autres
// entrées du journal des paramètres et des droits (liste et source) et rejoint la ligne des données sans lien comptable (donnée et
// source complétées) ; la nature de la ligne du gel dit que pose et levée sont gardées comme les données sans lien comptable.
//
// Lot K-2c (PR #986 ; décision de Nelson du 22-12-2026, « Dix ans, comme les factures », question Q-981-4) : quinze lignes ; une
// ligne « Passages de la facturation automatique des contrats récurrents », cinquième, après les envois des pièces (place du
// tableau de docs/CONSERVATION-DONNEES.md), règle des dix ans lue de l'API depuis le jour du début du passage, choix de la société,
// appliquée. Sa source cite « BOI-CF-COM-10-10-30 » : la garde des codes lit une référence BOI d'un bloc (admise par B3). Texte de
// la source : la durée « comme le journal des factures » vient de l'API (N3, seule source), comme sur les autres lignes.
//
// Lot K-2d (transmission d'une facture ou d'un avoir faite hors d'Iris ; choix 8 du commentaire 7953976007 de #980 : dix ans, règle
// (d), comme les envois, gel compris) : seize lignes ; une ligne « Transmissions des factures et des avoirs faites hors d'Iris »,
// cinquième, entre les envois des pièces et les passages de la facturation automatique, règle des dix ans lue de l'API depuis la
// saisie ou l'annulation, nature légale, appliquée ; la ligne du gel nomme les transmissions notées. Textes : ceux du commit du
// code (72ced89).
//
// Lot K-3b-2 (information avant reconduction d'un contrat récurrent, code de la consommation, art. L215-1 ; réponse de Nelson du
// 22-12-2026, « Oui, liste et envoi noté », #995) : dix-sept lignes ; une ligne « Informations avant reconduction des contrats
// récurrents notées », septième, entre les passages de la facturation automatique et les envois des comptes rendus ; durée :
// décision de Nelson du 23-12-2026 (06:49:02 UTC), « Fin du contrat plus 5 ans » (jusqu'au 31-12 de la cinquième année qui suit
// la fin du contrat, et au moins la règle des dix ans, lue de l'API, après l'envoi ou son annulation ; jamais pendant un gel) ; pas
// encore appliquée (aucune purge écrite) ; nature « Choix de la société, au-dessus du minimum légal », qui date la décision.
// Textes : ceux de la copie de travail de la PR #1006 après e14e73ed.
//
// Lot K-3b-3 (confirmation de la résiliation au client, code de la consommation, art. L215-1-1) : dix-huit lignes ; une ligne
// « Confirmations de la résiliation des contrats récurrents notées », huitième, entre les informations avant reconduction et les
// envois des comptes rendus ; durée : carte « Combien de temps garder la trace des confirmations de résiliation ? » posée à Nelson
// le 24-12-2026, sans réponse ; option recommandée appliquée (« Fin du contrat plus 5 ans », même durée que l'information avant
// reconduction, plancher de la règle des dix ans lue de l'API), choix par défaut, à confirmer ; pas encore appliquée. Textes :
// ceux du commit du code (a3123f58).
//
// Sous-lot I-2b-1 (arrêté des commissions ; cadrage d'I-2b, version 3, § 4, #1080, commentaire 8145394636 ; QN-C6 A du 18-12-2026 et
// réserve R-C6) : dix-neuf lignes ; une ligne de la rémunération des commerciaux (rémunération commerciale, prime mensuelle d'un
// commercial), seizième, entre les référentiels de facturation et les autres entrées du journal des paramètres et des droits, qui
// ne la nomment plus : règle des dix ans lue de l'API, appliquée ; liste des types lue de l'API (typesRemuneration). Textes : ceux
// du commit du code (8f655a9b), sauf la source de la nouvelle ligne, attendue sans la parenthèse qui cite l'avis de
// l'expert-comptable et la réserve R-C6 (codesAffiches et la garde du circuit de tests/conservationDonnees.test.ts l'interdisent ;
// correctif proposé, à confirmer).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier ne dépend d'aucune donnée d'un autre.
// Il efface les dates de l'exercice avant et après chaque parcours qui en saisit un (aucune clôture n'y devient passée), comme
// exercice-comptable.spec.ts et archives-catalogue.spec.ts, et rend aux deux durées leur valeur d'avant.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const entete = (token: string) => ({ Authorization: `Bearer ${token}` });

type Valeurs = { conservationJours: number; conservationSansLienComptableAns: number; conservationReferentielsAns: number; conservationComptesRendusSupplementAns: number; typesReferentielsFacturation: string[]; typesRemuneration?: string[] };

// --- Textes attendus (B3 ; mêmes textes que tests/conservationDonnees.test.ts, corrigés après l'audit des droits de la PR 958,
// C-1, et la relecture de l'expert-comptable du 19-12-2026 : réserve RT-958-1 et corrections) ---
const TITRE = 'Durées de conservation des données';
const COLONNES = ['Donnée', 'Durée', 'Point de départ', 'Nature', 'Source', 'Application'];
const INTRODUCTION = 'Durées pendant lesquelles Iris conserve les entrées de ses journaux, les comptes rendus d’intervention et les signatures des devis. La colonne « Application » dit lesquelles Iris supprime déjà chaque jour à leur échéance ; les autres sont conservées sans limite pour l’instant. Un gel en cas de litige suspend la suppression, à leur échéance, des données d’un client (dernière ligne). Les factures, avoirs, devis, contrats, clients, chantiers et interventions eux-mêmes ne sont jamais supprimés par cette purge ; leurs durées de conservation, comme celles des autres données d’Iris, restent à sourcer et à écrire par la société dans son registre des traitements.';
const regle = (duree: string) => `Règle des ${duree} (durée légale, fixée dans le code : LPF art. L102 B, dans la rédaction de l’art. 36 de la loi n° 2026-534 du 25-06-2026, et C. com. art. L123-22) : ${duree} comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient, au fuseau de la société (le plus prudent des points de départ possibles) ; tant que cet exercice n’est pas connu, rien n’est supprimé.`;
const REGLAGES = 'Les trois durées réglables (autres entrées du journal des paramètres et des droits, données sans lien comptable, durée supplémentaire des comptes rendus) se modifient dans l’onglet « Journal », par le super administrateur, qui y pose et lève aussi les gels en cas de litige ; chaque changement est journalisé. Les durées légales ne se réduisent pas.';
const AVERTISSEMENT = 'Aucune donnée liée à la comptabilité n’est supprimée : la date de clôture de l’exercice n’est pas renseignée. Le super administrateur la saisit dans la page Société (menu « Réglages »), bloc « Exercice comptable ». Une entrée antérieure au premier exercice n’est pas supprimée non plus.';
const JURISTE = 'Restent à faire valider par le juriste ou le délégué à la protection des données de la société : la durée des données sans lien comptable et celle des autres entrées du journal des paramètres et des droits ; la qualification des comptes rendus et des devis signés et du tracé de la signature ; la durée des comptes rendus non signés d’une intervention non facturée ; l’usage du gel en cas de litige (quand le poser et le lever, son unité, les données sans client qu’il ne couvre pas), l’accès aux données gelées, l’information de la personne avant la levée d’un gel posé à sa demande, le contenu du motif et la durée de la trace d’un gel ; la conservation, pendant la durée légale, du nom et de l’identifiant des salariés dans les entrées liées à la comptabilité ; les obligations de conservation propres aux métiers de la société ; le registre des traitements et l’information des salariés et des clients.';
const ECHEC = 'Les durées de conservation n’ont pas pu être chargées. Rechargez la page pour réessayer.';
const APPLIQUEE = 'Appliquée : supprimées chaque jour une fois la durée échue';
const A_VENIR = 'Pas encore appliquée : conservées sans limite pour l’instant';
const JAMAIS = 'Jamais supprimées';
// Lot C-b : application de la ligne du gel (APPLICATION_GEL).
const GEL = 'Appliqué : la purge ne supprime aucune de ces données d’un client gelé';
// Rattachements d'une pièce émise à une intervention (RB-1), écrits sur les lignes 1 et 8.
const RATTACHEMENTS = 'par l’intervention ou une intervention de sa chaîne de suites, son chantier ou le chantier ouvert par le même devis, ou son contrat de maintenance (y compris les échéances d’un contrat récurrent auquel ce contrat est ou a été rattaché, toutes périodes du contrat confondues)';
const LEGALE = 'Règle légale, non réglable';
const PROTEGES_INSTALLATION = ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'];
// Sous-lot I-2b-1 : types de la rémunération des commerciaux que rend l'API à l'installation (TYPES_JOURNAL_REMUNERATION).
const REMUNERATION_INSTALLATION = ['REMUNERATION', 'PRIME_COMMERCIAL'];
// Noms des types du journal des paramètres et des droits (lib/conservationJournal.ts), et leur ordre dans la liste du filtre.
const NOMS_TYPES: Record<string, string> = {
  COMPTE: 'droits d’un compte', PARAMETRES: 'paramètres', MODULES: 'modules', REMUNERATION: 'rémunération commerciale',
  PRIME_COMMERCIAL: 'prime mensuelle d’un commercial', SOCIETE: 'identité et exercice comptable de la société', CLE_INTEGRATION: 'clés d’intégration',
  PARTAGE_PLANNING: 'partage public du planning', CONSERVATION_JOURNAL: 'conservation du journal', MAIN_OEUVRE: 'mains d’œuvre', INTERVENANT: 'fiche intervenant',
  GEL_CONSERVATION: 'gel en cas de litige',
  // Lot K-6a : financeurs d'une location financée (type FINANCEUR), dernier type du serveur, parmi les autres entrées. Lot K-6b
  // (N-4 de l'issue #1051, écart E9 du lexique) : « financeurs des locations financées ».
  FINANCEUR: 'financeurs des locations financées',
  // Lot J-2a (astreintes ; cadrage #1065) : type ASTREINTE, dernier type du serveur, parmi les autres entrées.
  ASTREINTE: 'astreintes',
};
const EN_LETTRES = ['', 'un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans', 'six ans', 'sept ans', 'huit ans', 'neuf ans', 'dix ans'];
const ans = (n: number) => EN_LETTRES[n] ?? `${n} ans`;
const jours = (n: number) => `${n} ${n === 1 ? 'jour' : 'jours'}`;
const majuscule = (texte: string) => texte.charAt(0).toUpperCase() + texte.slice(1);
const enFrancais = (noms: string[]) => (noms.length <= 1 ? noms.join('') : `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`);

// Lignes attendues pour les valeurs que l'écran a reçues (ordre de docs/CONSERVATION-DONNEES.md) : dix-neuf depuis le sous-lot
// I-2b-1, dix-huit si l'API ne rend aucun type de la rémunération.
function lignesAttendues(v: Valeurs): string[][] {
  const dix = ans(v.conservationReferentielsAns);
  const regleDix = `${majuscule(dix)} (règle des ${dix})`;
  const sansLien = ans(v.conservationSansLienComptableAns);
  // Accord du participe : « compté » pour un an, « comptés » au-delà (relecture de l'expert-comptable du 19-12-2026).
  const comptes = v.conservationSansLienComptableAns === 1 ? 'compté' : 'comptés';
  const j = jours(v.conservationJours);
  // Lot QN-964-1 : le gel en cas de litige n'est plus parmi les autres entrées (il suit les données sans lien comptable).
  // Sous-lot I-2b-1 : les types de la rémunération que rend l'API non plus (ligne à eux).
  const remuneration = v.typesRemuneration ?? [];
  const autres = Object.keys(NOMS_TYPES).filter((type) => !v.typesReferentielsFacturation.includes(type) && !remuneration.includes(type) && type !== 'GEL_CONSERVATION');
  const supplement = v.conservationComptesRendusSupplementAns;
  // Lot C-b : même durée pour les comptes rendus signé et non signé.
  const dureeComptesRendus = supplement > 0 ? `${regleDix}, plus ${ans(supplement)} de durée supplémentaire réglée` : `${regleDix} ; aucune durée supplémentaire réglée`;
  return [
    ['Compte rendu d’intervention signé : tracé de la signature, nom du signataire, empreinte, compte qui enregistre la signature, texte et auteur du compte rendu, et leurs entrées du journal des chantiers, gardés ensemble', dureeComptesRendus, `Plus tardive de la signature et des factures ou avoirs émis rattachés à l’intervention, ${RATTACHEMENTS}`, 'Règle légale pour une intervention facturée ; même durée, par choix de la société, pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)', 'Piste d’audit fiable, comme un bon de livraison : BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490', APPLIQUEE],
    ['Compte rendu d’intervention non signé : texte et auteur, et son entrée du journal des chantiers', dureeComptesRendus, `Plus tardive de la création du compte rendu et des factures ou avoirs émis rattachés à l’intervention, ${RATTACHEMENTS}`, 'Règle légale pour une intervention facturée ; même durée que le compte rendu signé, par choix de la société (décision du 19-12-2026), pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)', 'Intervention facturée : piste d’audit fiable, comme le compte rendu signé (BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490) ; intervention non facturée : aucune durée légale, durée choisie par la société (règlement général sur la protection des données, art. 5, 1, e), à valider par le juriste', APPLIQUEE],
    ['Journal des factures et des avoirs, du plan comptable et des règles comptables', `${regleDix} ; jamais pour l’annulation d’une facture annulée sans avoir`, 'Date de l’entrée', LEGALE, 'BOI-BIC-DECLA-30-10-20-40 § 220 et 480', APPLIQUEE],
    ['Envois des factures, avoirs, devis et contrats de maintenance', regleDix, 'Date de l’envoi', LEGALE, 'BOI-TVA-DECLA-30-20-30-20 § 70 et 120 ; BOI-BIC-DECLA-30-10-20-40 § 490', APPLIQUEE],
    // Lot K-2d : transmissions notées hors d'Iris, dix ans lus de l'API, depuis la saisie ou l'annulation ; source complétée selon
    // N-989-11 de l'avis de l'expert-comptable sur #989. Lectures écartées : la ligne absente ; « dix ans » écrit en dur quand l'API
    // rend une autre durée (N3) ; un départ à la date de la transmission ; la source d'avant l'avis, sans le Livre des procédures
    // fiscales. Lot K-2e (réponse de Nelson du 22-12-2026 à Q-989-1, « Oui, une raison obligatoire ») : la raison de
    // l'avertissement est nommée ; lecture écartée : la ligne d'avant K-2e, muette sur elle.
    ['Transmissions des factures et des avoirs faites hors d’Iris (canal, date, avertissement confirmé et sa raison, annulation et son motif)', regleDix, 'Date de la saisie ou, pour une transmission annulée, de son annulation', LEGALE, 'BOI-TVA-DECLA-30-20-30-20 § 120 et 220 ; Livre des procédures fiscales, art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20)', APPLIQUEE],
    // Lot K-2c : passages de la facturation automatique ; nature légale (piste d'audit fiable) et durée retenue le 22-12-2026 :
    // R-986-1 de l'avis de l'expert-comptable sur #986. Lectures écartées : la ligne absente ; « Choix de la société (décision du
    // 22-12-2026 : même durée que les factures) », nature d'avant R-986-1 ; un départ à la fin du passage ; « dix ans » écrit en
    // dur dans la source quand l'API rend une autre durée, N3.
    ['Passages de la facturation automatique des contrats récurrents (factures émises, périodes refusées et leur motif)', regleDix, 'Jour du début du passage', `${LEGALE} (piste d’audit fiable) ; durée retenue le 22-12-2026 : celle du journal des factures`, `Livre des procédures fiscales, art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20) ; ${dix}, comme le journal des factures`, APPLIQUEE],
    // Lot K-3b-2 : informations avant reconduction notées ; durée décidée par Nelson le 23-12-2026 (« Fin du contrat plus 5 ans »),
    // plancher de dix ans lu de l'API ; aucune purge encore écrite. Lectures écartées : la ligne absente ; « Dix ans après
    // l'envoi » (réponse non retenue) ; « dix ans » écrit en dur quand l'API rend une autre durée (N3) ; « Appliquée » ou « Jamais
    // supprimées » ; une nature légale non réglable.
    ['Informations avant reconduction des contrats récurrents notées (date, canal, référence, avertissement confirmé, annulation et son motif)', `Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins ${dix} après l’envoi ou son annulation ; jamais pendant un gel`, 'Fin du contrat ; date de l’envoi ou de son annulation', 'Choix de la société, au-dessus du minimum légal (preuve de l’information du client) ; durée décidée le 23-12-2026', 'Code de la consommation, art. L215-1 ; fiche F10029 de Service Public Entreprendre (contrats et correspondance commerciale : cinq ans) ; BOI-BIC-DECLA-30-10-20-40 § 490', A_VENIR],
    // Lot K-3b-3 : confirmations de la résiliation notées ; option recommandée appliquée (carte du 24-12-2026 sans réponse), choix
    // par défaut, à confirmer ; plancher de dix ans lu de l'API ; aucune purge encore écrite. Lectures écartées : la ligne absente ;
    // « dix ans » écrit en dur quand l'API rend une autre durée (N3) ; « Appliquée » ou « Jamais supprimées » ; une nature légale
    // non réglable ; une durée dite « décidée » ; la source de l'information avant reconduction (art. L215-1) reprise telle quelle.
    ['Confirmations de la résiliation des contrats récurrents notées (date, canal, référence, dernier jour annoncé, annulation et son motif)', `Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins ${dix} après l’envoi ou son annulation ; jamais pendant un gel`, 'Fin du contrat ; date de l’envoi ou de son annulation', 'Choix de la société, au-dessus du minimum légal (preuve de la confirmation donnée au client) ; choix par défaut, à confirmer', 'Code de la consommation, art. L215-1-1 ; fiche F10029 de Service Public Entreprendre (contrats et correspondance commerciale : cinq ans) ; BOI-BIC-DECLA-30-10-20-40 § 490', A_VENIR],
    ['Envois des comptes rendus d’intervention et des rapports de chantier', `Envoi d’un compte rendu : celle des entrées de sa chaîne d’interventions (ligne du journal des interventions), et pas avant la suppression des comptes rendus de l’intervention ; envoi d’un rapport de chantier : ${dix} (règle des ${dix}), et pas avant la suppression des comptes rendus des interventions du chantier`, 'Compte rendu : celui de sa chaîne d’interventions ; rapport de chantier : date de l’envoi', 'Choix de la société, qui suit les comptes rendus', 'Celle des comptes rendus (deux premières lignes), qu’elle suit', APPLIQUEE],
    ['Journal des chantiers : heures, achats, coûts des interventions, contrats de maintenance, contrats récurrents, chantiers et devis', regleDix, 'Date de l’entrée', LEGALE, 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 70, 90 et 130', APPLIQUEE],
    ['Journal des chantiers : changement de l’identité fiscale ou du pays de facturation d’un client', regleDix, 'Date de l’entrée', LEGALE, 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 120', APPLIQUEE],
    ['Journal des chantiers : interventions, comptes rendus et signatures', `${regleDix} si une facture ou un avoir émis est rattaché à l’intervention, ${RATTACHEMENTS} ; sinon, celle des données sans lien comptable (${sansLien}, ${comptes} depuis le 31-12 de l’année). Entrées d’un compte rendu et de sa signature : celle du compte rendu (deux premières lignes)`, 'Dernière activité de la chaîne d’interventions, ou, si elle est plus tardive, dernière facture ou dernier avoir émis rattaché ; suppression d’un bloc, une fois toutes les interventions de la chaîne terminées ou annulées, aucune à suivre, aucune facture en brouillon, et ses chantiers et contrats terminés ou annulés ; entrées d’un compte rendu : celui du compte rendu', 'Règle légale ou réglage de la société, selon la facturation', 'Donnée liée à la comptabilité : BOI-BIC-DECLA-30-10-20-40 § 210 à 240', APPLIQUEE],
    ['Désactivations et réactivations de fiches clients ; passages de la génération des visites ; entrées d’un gel en cas de litige du journal des paramètres et des droits (pose, motif, levée), jamais supprimées tant que le client est gelé', `${majuscule(sansLien)} (réglage de un à cinq ans ; cinq ans à l’installation), ${comptes} depuis le 31-12 de l’année de l’entrée`, 'Date de l’entrée ; jour du passage pour la génération des visites', `Réglage de la société (valeur actuelle : ${sansLien})`, 'Aucune durée légale. Cinq ans : contrats et correspondance commerciale (fiche F10029 de Service Public Entreprendre, qui renvoie à C. com. art. L110-1 à L110-4 et C. civ. art. 2224). Un ou trois ans : recommandations de la CNIL sur la journalisation. Entrées d’un gel : la société doit pouvoir démontrer qu’elle a gardé puis supprimé des données pour un litige (règlement général sur la protection des données, art. 5, 2)', APPLIQUEE],
    ['Journal des chantiers : toute autre entrée', 'Sans limite', '—', 'Règle de prudence, fixée dans le code', 'Aucun texte : entrée non classée, gardée par prudence', JAMAIS],
    [`Journal des paramètres et des droits : ${enFrancais(v.typesReferentielsFacturation.map((t) => NOMS_TYPES[t]))}`, regleDix, 'Date de l’entrée', LEGALE, 'Tables de paramétrage et fichiers référentiels liés à la facture : BOI-BIC-DECLA-30-10-20-40 § 230, 490 et 590', APPLIQUEE],
    // Sous-lot I-2b-1 : rémunération des commerciaux, règle des dix ans lue de l'API, appliquée. Lectures écartées : la ligne
    // absente (types laissés parmi les autres entrées, 90 jours) ; « dix ans » écrit en dur quand l'API rend une autre durée (N3).
    ...(remuneration.length ? [[`Journal des paramètres et des droits : ${enFrancais(remuneration.map((t) => NOMS_TYPES[t]))}`, regleDix, 'Date de l’entrée', 'Commissions préparées pour la paie depuis Iris (arrêté des commissions) ; plancher non réglable', 'Commissions versées depuis Iris : BOI-BIC-DECLA-30-10-20-40 § 230', APPLIQUEE]] : []),
    [`Journal des paramètres et des droits : autres entrées (${enFrancais(autres.map((t) => NOMS_TYPES[t]))})`, `${j} (réglage de 1 à 90 jours ; 90 à l’installation)`, 'Date de l’entrée', `Réglage de la société (valeur actuelle : ${j}) ; classement de la fiche intervenant encore à confirmer`, `Comptes, droits, modules, clés d’intégration et partage du planning : aucune durée légale ; la CNIL recommande de six mois à un an pour la traçabilité des actions des utilisateurs, au-dessus du plafond de 90 jours (à faire valider). Fiche intervenant : ${dix} si la société valorise ses travaux en cours avec les coûts d’Iris (BOI-BIC-DECLA-30-10-20-40 § 230), à confirmer`, APPLIQUEE],
    ['Signature d’un devis : nom saisi du signataire, empreinte, compte qui l’enregistre, identité de l’émetteur et nom et adresse du client recopiés à la signature', `${regleDix} pour un devis qui a conduit à une facture (à confirmer) ; sans facture, à fixer avec la qualification`, 'À confirmer avec la qualification ; pour un devis conclu par voie électronique avec un consommateur, à partir de 120 € : livraison ou prestation', 'Règle légale, qualification à confirmer par un juriste', 'BOI-TVA-DECLA-30-20-30-20 § 70 ; C. consom. art. L213-1, D213-1 et D213-2 ; fiche F10029 de Service Public Entreprendre', A_VENIR],
    ['Gel en cas de litige : données d’un client gelé que la purge supprimerait (comptes rendus et leurs signatures, entrées du journal des chantiers et du journal des factures, envois, transmissions notées hors d’Iris)', 'Aucune suppression tant que le gel n’est pas levé ; à la levée, chaque donnée retrouve son échéance, sans délai ajouté : celles dont l’échéance est passée sont supprimées aussitôt', 'Pose du gel par le super administrateur, dans l’onglet « Journal »', 'Choix de la société : gel posé et levé à la main par le super administrateur, journalisé (pose et levée gardées comme les données sans lien comptable, et tant que le client est gelé)', 'Règlement général sur la protection des données, art. 17, 3, e (constatation, exercice ou défense de droits en justice)', GEL],
  ];
}
const RANG_COMPTE_RENDU_SIGNE = 0;
const RANG_COMPTE_RENDU_NON_SIGNE = 1;
// Lot K-2c : la ligne des passages de la facturation automatique, cinquième, décale les suivantes d'un rang.
// Lot K-2d : la ligne des transmissions notées hors d'Iris, cinquième à son tour, les décale d'un rang de plus.
// Lot K-3b-2 : la ligne des informations avant reconduction notées, septième, décale d'un rang les lignes qui la suivent.
// Lot K-3b-2 : rang de la ligne des informations avant reconduction notées (septième).
// Lot K-3b-3 : la ligne des confirmations de la résiliation notées, huitième, décale d'un rang les lignes qui la suivent.
const RANG_INFORMATIONS_RECONDUCTION = 6;
const RANG_CONFIRMATIONS_RESILIATION = 7;
const RANG_INTERVENTIONS = 11;
const RANG_SANS_LIEN = 12;
const RANG_REFERENTIELS = 14;
// Sous-lot I-2b-1 : la ligne de la rémunération des commerciaux, seizième, décale d'un rang les lignes qui la suivent.
const RANG_REMUNERATION = 15;
const RANG_AUTRES_TYPES = 16;

// --- Appels ---
async function lireJournal(request: APIRequestContext, token: string) {
  const reponse = await request.get(`${api}/journal-administration`, { headers: entete(token) });
  expect(reponse.status(), await reponse.text()).toBe(200);
  return reponse.json() as Promise<Valeurs>;
}
async function creerCompte(request: APIRequestContext, token: string, role: string, cle: string) {
  const suffixe = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const reponse = await request.post(`${api}/users`, { headers: entete(token), data: { email: `conservation.${cle}.${suffixe}@iris.test`, name: `TEST Conservation ${cle} ${suffixe}`, role } });
  expect(reponse.status(), await reponse.text()).toBe(201);
  return reponse.json() as Promise<{ id: string }>;
}

// --- Exercice comptable (mêmes aides que exercice-comptable.spec.ts et archives-catalogue.spec.ts) ---
const JOUR_MS = 86_400_000;
const ajouterJours = (jour: string, n: number) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + n * JOUR_MS).toISOString().slice(0, 10);
const ajouterMois = (jour: string, n: number) => {
  const [a, m, j] = jour.split('-').map(Number);
  const premier = new Date(Date.UTC(a, m - 1 + n, 1));
  const dernier = new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth(), Math.min(j, dernier))).toISOString().slice(0, 10);
};
const fr = (jour: string) => `${jour.slice(8, 10)}-${jour.slice(5, 7)}-${jour.slice(0, 4)}`;
// Exercice de douze mois qui contient `jour` : début de quantième 13 à 28 au plus 90 jours avant, clôture hors de février.
function exerciceAutourDe(jour: string) {
  for (let recul = 0; recul <= 90; recul += 1) {
    const debut = ajouterJours(jour, -recul);
    const cloture = ajouterJours(ajouterMois(debut, 12), -1);
    const quantieme = Number(debut.slice(8, 10));
    if (quantieme >= 13 && quantieme <= 28 && Number(cloture.slice(5, 7)) !== 2) return { debut, cloture };
  }
  throw new Error(`aucun exercice de douze mois autour du ${jour}`);
}
async function aujourdhuiSociete(request: APIRequestContext, token: string) {
  const societe = await (await request.get(`${api}/company`, { headers: entete(token) })).json() as { fuseauHoraire?: string | null };
  const parties = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: societe.fuseauHoraire || 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  return `${parties.year}-${parties.month}-${parties.day}`;
}
async function effacerExercices(request: APIRequestContext, token: string) {
  const reponse = await request.delete(`${api}/company/exercices`, { headers: entete(token) });
  // 409 : une clôture est passée dans une base conservée d'un autre jour (rien, dans ce fichier, ne laisse d'exercice clos).
  expect(reponse.status(), `effacement des dates de l’exercice : ${await reponse.text()}`).toBe(200);
}
// Parcours sans exercice au départ, et sans exercice laissé à la fin, même en cas d'échec.
async function sansExercice(request: APIRequestContext, token: string, parcours: () => Promise<void>) {
  await effacerExercices(request, token);
  try {
    await parcours();
  } finally {
    await effacerExercices(request, token);
  }
}

// --- Écran ---
const chemin = (r: Response) => new URL(r.url()).pathname;
const onglet = (page: Page) => page.getByTestId('conservation-donnees');
// Message de l'onglet « Journal » (enregistrement d'une durée) : enfant direct de la section du journal, et non une annonce du
// sélecteur de clients du bloc du gel (lot C-b), qui a les siennes (« Chargement des clients… », limite des 200 premiers clients).
const messageDuJournal = (page: Page) => page.locator('section[aria-labelledby="journal-administration"] > [role="status"]');
const tableau = (page: Page) => page.getByRole('table', { name: TITRE });
// Laisse au navigateur le temps de traiter une réponse déjà reçue (rendu React planifié).
const laisserRendre = (page: Page) => page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)));
// Ouvre l'onglet et rend les deux lectures qu'il fait à son affichage : le journal (durées) et les exercices (avertissement).
async function ouvrirConservation(page: Page) {
  const journal = page.waitForResponse((r) => chemin(r) === '/api/journal-administration' && r.request().method() === 'GET');
  const exercices = page.waitForResponse((r) => chemin(r) === '/api/company/exercices' && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Conservation', exact: true }).click();
  const [lectureJournal, lectureExercices] = await Promise.all([journal, exercices]);
  await expect(onglet(page).getByRole('heading', { name: TITRE })).toBeVisible();
  return { journal: lectureJournal, exercices: lectureExercices };
}
async function lignesAffichees(page: Page) {
  return tableau(page).locator('tbody tr').evaluateAll((rangees) => rangees.map((tr) => [...tr.querySelectorAll('th, td')].map((cellule) => (cellule.textContent ?? '').trim())));
}
// Codes et noms techniques qui ne doivent pas paraître à l'écran (B3 : références admises LPF, C. com., C. civ., C. consom.,
// BOI, CNIL, fiche F10029 ; ni nom de table, ni code interne QN-, RB-, #). Consigne de Claude Code du 19-12-2026 sur la PR 958 :
// ni lot (« lot C »), ni PR, ni issue, ni réserve (« RT-958-1 ») ou remarque (« E10 ») de la relecture.
function codesAffiches(brut: string): string[] {
  // Lot K-2c : une référence BOI (« BOI-CF-COM-10-10-30 ») est admise d'un bloc ; le reste du texte reste contrôlé.
  const texte = brut.replace(/\bBOI(?:-[A-Z0-9]+)+\b/g, 'BOI');
  const admis = new Set(['LPF', 'BOI', 'TVA', 'DECLA', 'BIC', 'CNIL']);
  return [
    ...(texte.match(/#|`|\b(?:QN|QC|QK|RB|RT|NC|R|N|C|E|T)-[A-Z]?\d\S*|\b[A-Z]+_[A-Z_]+\b|\b[a-z]+[A-Z]\w*\b|\b[A-Z][a-z]+[A-Z]\w*\b/g) ?? []),
    ...(texte.match(/\b[A-Z]{3,}\b/g) ?? []).filter((mot) => !admis.has(mot)),
    ...(texte.match(/\b[Ll]ots?\s+[A-Z0-9]\w*|\b(?:PR|issue)\s+(?:n°\s*)?\d+|\b(?:[ENRCT]|RT|RB|QN|QC|QK)\d+\b/g) ?? []),
  ];
}
// Onglet affiché pour les valeurs reçues : titre, textes, tableau complet, lecture seule, sans code.
async function verifierOnglet(page: Page, quoi: string, v: Valeurs) {
  const vue = onglet(page);
  await expect(vue.getByText(INTRODUCTION, { exact: true }), quoi).toBeVisible();
  await expect(vue.getByText(regle(ans(v.conservationReferentielsAns)), { exact: true }), quoi).toBeVisible();
  await expect(vue.getByText(REGLAGES, { exact: true }), quoi).toBeVisible();
  await expect(vue.getByText(JURISTE, { exact: true }), quoi).toBeVisible();
  await expect(tableau(page).getByRole('columnheader'), quoi).toHaveText(COLONNES);
  await expect(tableau(page).getByRole('rowheader'), quoi).toHaveCount(19);
  expect(await lignesAffichees(page), quoi).toEqual(lignesAttendues(v));
  // En lecture seule (C1 : les réglages restent dans l'onglet « Journal ») : aucun champ, aucun bouton, aucun formulaire.
  await expect(vue.locator('input, select, textarea, button, form'), quoi).toHaveCount(0);
  await expect(vue.getByText('Chargement…'), quoi).toHaveCount(0);
  await expect(vue.getByRole('alert'), quoi).toHaveCount(0);
  const texte = await vue.innerText();
  expect(codesAffiches(texte), `${quoi} : code ou nom technique à l’écran`).toEqual([]);
  expect(texte, quoi).toContain('31-12');
  expect(texte, quoi).not.toMatch(/31\/12|31 décembre|\b\d{4}-\d{2}-\d{2}\b/);
}

test.describe('Administration, onglet « Conservation » (en lecture)', () => {
  // Critères : « Un administrateur et un super administrateur voient l'onglet » (B1 : et le directeur, comme l'onglet Journal) ;
  // « Le tableau montre les durées légales […] comme non modifiables, avec leurs sources ; les deux réglages avec leur valeur
  // actuelle (90 jours et 5 ans à l'installation) ; les données encore conservées sans limite ». Lectures écartées : un onglet
  // réservé au super administrateur (comme le réglage), ou fermé au directeur ; un tableau partiel ; un champ de réglage dans
  // l'onglet ; une écriture envoyée au serveur par la simple consultation ; une valeur de réglage autre que celle de l'API.
  test('l’administrateur, le directeur et le super administrateur ouvrent l’onglet « Conservation », juste après « Journal » : dix-neuf lignes, valeurs des réglages lues de l’API, règle des dix ans, renvoi vers « Journal », phrase du juriste, sans champ ni écriture', async ({ connexion, request, session }) => {
    const valeurs = await lireJournal(request, session.token);
    // Témoin : durée légale et types protégés de l'API à l'installation (sources du serveur).
    expect(valeurs.conservationReferentielsAns).toBe(10);
    expect(valeurs.typesReferentielsFacturation).toEqual(PROTEGES_INSTALLATION);
    expect(valeurs.typesRemuneration).toEqual(REMUNERATION_INSTALLATION);
    const administrateur = await creerCompte(request, session.token, 'ADMIN', 'ad');
    const directeur = await creerCompte(request, session.token, 'DIRECTEUR', 'dir');
    for (const [quoi, compte] of [['super administrateur', 'SA'], ['administrateur', administrateur], ['directeur', directeur]] as const) {
      const page = await connexion(compte);
      await page.goto('/admin', { waitUntil: 'networkidle' });
      // Onglet à côté de « Journal » (cadrage, périmètre 1).
      const journal = page.getByRole('button', { name: 'Journal', exact: true });
      await expect(journal.locator('xpath=following-sibling::button[1]'), quoi).toHaveText('Conservation');
      const ecritures: string[] = [];
      page.on('request', (requete) => { if (new URL(requete.url()).pathname.startsWith('/api/') && requete.method() !== 'GET') ecritures.push(`${requete.method()} ${requete.url()}`); });
      const { journal: lecture } = await ouvrirConservation(page);
      expect(lecture.status(), quoi).toBe(200);
      const recues = await lecture.json() as Valeurs;
      expect(recues.conservationJours, `${quoi} : valeur de l’API`).toBe(valeurs.conservationJours);
      expect(recues.conservationSansLienComptableAns, `${quoi} : valeur de l’API`).toBe(valeurs.conservationSansLienComptableAns);
      expect(recues.conservationComptesRendusSupplementAns, `${quoi} : valeur de l’API`).toBe(valeurs.conservationComptesRendusSupplementAns);
      await verifierOnglet(page, quoi, recues);
      // Valeurs actuelles des deux réglages, dans la ligne de chacun.
      const lignes = await lignesAffichees(page);
      expect(lignes[RANG_AUTRES_TYPES][3], quoi).toContain(`valeur actuelle : ${jours(valeurs.conservationJours)})`);
      expect(lignes[RANG_SANS_LIEN][3], quoi).toBe(`Réglage de la société (valeur actuelle : ${ans(valeurs.conservationSansLienComptableAns)})`);
      // Lot C-a : valeur actuelle de la durée supplémentaire des comptes rendus (aucune à l'installation), sur la ligne 1 ; lot C-b :
      // la même sur la ligne 2 (compte rendu non signé).
      for (const rang of [RANG_COMPTE_RENDU_SIGNE, RANG_COMPTE_RENDU_NON_SIGNE]) {
        expect(lignes[rang][1], `${quoi}, ligne ${rang + 1}`).toBe(valeurs.conservationComptesRendusSupplementAns > 0
          ? `Dix ans (règle des dix ans), plus ${ans(valeurs.conservationComptesRendusSupplementAns)} de durée supplémentaire réglée`
          : 'Dix ans (règle des dix ans) ; aucune durée supplémentaire réglée');
      }
      expect(ecritures, `${quoi} : la consultation n’écrit rien`).toEqual([]);
    }
  });

  // Cadrage, « Tests » : « vérifier que la liste des types protégés affichée vient de l'API » ; N3 : toutes les durées de dix ans
  // viennent de conservationReferentielsAns. La réponse du serveur est relue puis rendue au navigateur avec d'autres valeurs (37
  // jours, un an, sept ans, deux types protégés dans un autre ordre), qu'aucune lecture écrite en dur ne donnerait. Un an : accord
  // au singulier, « compté depuis le 31-12 » (relecture de l'expert-comptable du 19-12-2026 sur la PR 958). Lectures écartées :
  // dix ans, 90 jours ou cinq ans écrits dans l'écran ; la liste des quatre types écrite en dur ; un type protégé laissé parmi
  // les autres entrées ; « Un an …, comptés » (pluriel figé).
  // Lot C-a : la durée supplémentaire des comptes rendus vient elle aussi de l'API (trois ans, et non aucune) ; lot C-b : sur les
  // lignes 1 et 2 (lecture écartée : la ligne du compte rendu non signé restée « Sans limite »).
  test('les durées et la liste des types protégés affichées sont celles que rend l’API, et non des valeurs écrites dans l’écran ; un an s’écrit au singulier, « compté » (N3)', async ({ allerSurPageAdmin, page }) => {
    const servies: Valeurs[] = [];
    const modifiees: Valeurs = { conservationJours: 37, conservationSansLienComptableAns: 1, conservationReferentielsAns: 7, conservationComptesRendusSupplementAns: 3, typesReferentielsFacturation: ['CONSERVATION_JOURNAL', 'SOCIETE'], typesRemuneration: ['PRIME_COMMERCIAL', 'REMUNERATION'] };
    await page.route((url) => url.pathname === '/api/journal-administration', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const reponse = await route.fetch();
      const corps = await reponse.json() as Valeurs;
      servies.push(corps);
      await route.fulfill({ response: reponse, json: { ...corps, ...modifiees } });
    });
    const vue = await allerSurPageAdmin('/admin');
    await ouvrirConservation(vue);
    // Témoin : le serveur rend dix ans et les quatre types, que la réponse modifiée remplace.
    expect(servies.length).toBeGreaterThan(0);
    for (const corps of servies) {
      expect(corps.conservationReferentielsAns).toBe(10);
      expect(corps.typesReferentielsFacturation).toEqual(PROTEGES_INSTALLATION);
      expect(corps.conservationComptesRendusSupplementAns).toBe(0);
      expect(corps.typesRemuneration).toEqual(REMUNERATION_INSTALLATION);
    }
    await verifierOnglet(vue, 'valeurs modifiées', modifiees);
    // Sous-lot I-2b-1 : la liste des types de la rémunération vient de l'API (autre ordre que celui du serveur).
    expect((await lignesAffichees(vue))[RANG_REMUNERATION][0]).toBe('Journal des paramètres et des droits : prime mensuelle d’un commercial et rémunération commerciale');
    const lignes = await lignesAffichees(vue);
    expect(lignes[RANG_COMPTE_RENDU_SIGNE][1]).toBe('Sept ans (règle des sept ans), plus trois ans de durée supplémentaire réglée');
    expect(lignes[RANG_COMPTE_RENDU_NON_SIGNE][1]).toBe('Sept ans (règle des sept ans), plus trois ans de durée supplémentaire réglée');
    expect(lignes[RANG_REFERENTIELS][0]).toBe('Journal des paramètres et des droits : conservation du journal et identité et exercice comptable de la société');
    expect(lignes[RANG_AUTRES_TYPES][0]).toContain('paramètres');
    expect(lignes[RANG_AUTRES_TYPES][0]).toContain('mains d’œuvre');
    expect(lignes[RANG_AUTRES_TYPES][1]).toBe('37 jours (réglage de 1 à 90 jours ; 90 à l’installation)');
    expect(lignes[RANG_SANS_LIEN][1]).toBe('Un an (réglage de un à cinq ans ; cinq ans à l’installation), compté depuis le 31-12 de l’année de l’entrée');
    expect(lignes[RANG_SANS_LIEN][3]).toBe('Réglage de la société (valeur actuelle : un an)');
    expect(lignes[RANG_INTERVENTIONS][1]).toContain('; sinon, celle des données sans lien comptable (un an, compté depuis le 31-12 de l’année). Entrées d’un compte rendu et de sa signature');
    expect(lignes[RANG_AUTRES_TYPES][4]).toContain('Fiche intervenant : sept ans si la société');
    // Sous-lot I-2b-1 : la règle des dix ans de la rémunération des commerciaux vient aussi de l'API.
    expect(lignes[RANG_REMUNERATION][1]).toBe('Sept ans (règle des sept ans)');
    // Lot K-3b-2 (décision de Nelson du 23-12-2026, « Fin du contrat plus 5 ans ») : le plancher suit la règle lue de l'API (sept
    // ans) ; la cinquième année est la décision, et non le réglage des données sans lien comptable (un an ici).
    expect(lignes[RANG_INFORMATIONS_RECONDUCTION][1]).toBe('Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins sept ans après l’envoi ou son annulation ; jamais pendant un gel');
    // Lot K-3b-3 : même règle pour les confirmations de la résiliation (option recommandée appliquée, choix par défaut, à confirmer).
    expect(lignes[RANG_CONFIRMATIONS_RESILIATION][1]).toBe('Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins sept ans après l’envoi ou son annulation ; jamais pendant un gel');
    await expect(onglet(vue).getByText(/\bdix ans\b/i)).toHaveCount(0);
  });

  // Cadrage, périmètre 2 : avertissement (role="note") tant qu'aucun exercice n'est saisi ; critère : « avec un exercice saisi, il
  // disparaît ». L'exercice se saisit par l'API (clôture future), puis s'efface. Lectures écartées : un avertissement absent sans
  // exercice ; un avertissement gardé une fois l'exercice saisi ; un avertissement tu à l'administrateur ; un texte qui ne dit pas
  // où saisir la date (N11) ; un tableau masqué par l'avertissement.
  test('sans exercice saisi, l’onglet avertit qu’aucune donnée liée à la comptabilité n’est supprimée et où saisir la date ; une fois un exercice saisi, l’avertissement disparaît au retour sur l’onglet ; pour l’administrateur et le super administrateur', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const administrateur = await creerCompte(request, session.token, 'ADMIN', 'avertissement');
    await sansExercice(request, session.token, async () => {
      for (const [quoi, compte] of [['super administrateur', 'SA'], ['administrateur', administrateur]] as const) {
        const page = await connexion(compte);
        await page.goto('/admin', { waitUntil: 'networkidle' });
        const { exercices } = await ouvrirConservation(page);
        expect((await exercices.json() as { renseigne: boolean }).renseigne, quoi).toBe(false);
        const note = onglet(page).getByRole('note');
        await expect(note, quoi).toHaveText(AVERTISSEMENT);
        await expect(tableau(page).getByRole('rowheader'), quoi).toHaveCount(19);
      }

      const T = await aujourdhuiSociete(request, session.token);
      const { debut, cloture } = exerciceAutourDe(T);
      const saisie = await request.put(`${api}/company/exercice-en-cours`, { headers: entete(session.token), data: { debut: fr(debut), cloture: fr(cloture) } });
      expect(saisie.status(), await saisie.text()).toBe(200);

      const page = await connexion(administrateur);
      await page.goto('/admin', { waitUntil: 'networkidle' });
      let lecture = await ouvrirConservation(page);
      expect((await lecture.exercices.json() as { renseigne: boolean }).renseigne).toBe(true);
      await expect(tableau(page).getByRole('rowheader')).toHaveCount(19);
      await laisserRendre(page);
      await expect(onglet(page).getByRole('note')).toHaveCount(0);
      await expect(page.getByText(AVERTISSEMENT)).toHaveCount(0);
      // Au retour sur l'onglet (passage par « Journal »), l'avertissement reste absent.
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      lecture = await ouvrirConservation(page);
      expect((await lecture.exercices.json() as { renseigne: boolean }).renseigne).toBe(true);
      await laisserRendre(page);
      await expect(onglet(page).getByRole('note')).toHaveCount(0);
    });
  });

  // Choix C4 du cadrage : l'avertissement est absent si la lecture des exercices échoue (comme la page Catalogue). Base sans
  // exercice : sans l'échec, l'avertissement s'afficherait. Lectures écartées : un avertissement affiché par défaut tant que la
  // réponse manque ; un écran bloqué ou un tableau absent parce que cette lecture a échoué.
  test('si la lecture des exercices échoue, l’onglet ne montre pas l’avertissement et garde son tableau (C4)', async ({ allerSurPageAdmin, page, request, session }) => {
    await sansExercice(request, session.token, async () => {
      let refusees = 0;
      const lectureExercices = (url: URL) => url.pathname === '/api/company/exercices';
      await page.route(lectureExercices, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        refusees += 1;
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Lecture des exercices impossible.' }) });
      });
      const vue = await allerSurPageAdmin('/admin');
      const { exercices } = await ouvrirConservation(vue);
      expect(exercices.status()).toBe(500);
      expect(refusees).toBeGreaterThan(0);
      await expect(tableau(vue).getByRole('rowheader')).toHaveCount(19);
      await laisserRendre(vue);
      await expect(onglet(vue).getByRole('note')).toHaveCount(0);
      await expect(onglet(vue).getByRole('alert')).toHaveCount(0);
      // Témoin : la même base, lue sans échec, donne l'avertissement.
      await page.unroute(lectureExercices);
      await vue.getByRole('button', { name: 'Journal', exact: true }).click();
      await ouvrirConservation(vue);
      await expect(onglet(vue).getByRole('note')).toHaveText(AVERTISSEMENT);
    });
  });

  // Critère : « Changer une durée dans l'onglet « Journal » change la valeur affichée dans l'onglet « Conservation » au retour sur
  // l'onglet » (super administrateur, seul à régler). Valeurs choisies différentes de celles d'avant (90 jours et cinq ans à
  // l'installation). Lectures écartées : une valeur lue une fois et gardée (onglet non relu au retour) ; la valeur d'installation
  // écrite en dur ; la durée des entrées liées à une intervention sans lien comptable qui ne suit pas le réglage.
  test('le super administrateur change les deux durées dans l’onglet « Journal » : au retour sur l’onglet « Conservation », les lignes des deux réglages montrent les nouvelles valeurs', async ({ allerSurPageAdmin, request, session }) => {
    const avant = await lireJournal(request, session.token);
    const nouveauxJours = avant.conservationJours === 61 ? 62 : 61;
    const nouveauxAns = avant.conservationSansLienComptableAns === 2 ? 3 : 2;
    try {
      const page = await allerSurPageAdmin('/admin');
      await ouvrirConservation(page);
      await verifierOnglet(page, 'avant le réglage', avant);

      const chargementJournal = page.waitForResponse((r) => chemin(r) === '/api/journal-administration' && r.request().method() === 'GET');
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      await chargementJournal;
      const formulaireJours = page.getByRole('form', { name: 'Conservation du journal' });
      const champJours = formulaireJours.getByLabel(/^Durée de conservation des autres entrées \(jours, 90 au plus\)/);
      const formulaireAns = page.getByRole('form', { name: 'Conservation des entrées sans lien comptable' });
      const champAns = formulaireAns.getByRole('spinbutton');
      // Champs remplis par la lecture du journal avant la saisie : sinon la valeur lue écraserait, ou compléterait, la saisie.
      await expect(champJours).toHaveValue(String(avant.conservationJours));
      await expect(champAns).toHaveValue(String(avant.conservationSansLienComptableAns));
      await champJours.fill(String(nouveauxJours));
      await formulaireJours.getByRole('button', { name: 'Enregistrer la durée' }).click();
      await expect(messageDuJournal(page)).toHaveText(`Durée de conservation : ${nouveauxJours} jours.`);
      await expect(champAns).toHaveValue(String(avant.conservationSansLienComptableAns));
      await champAns.fill(String(nouveauxAns));
      await formulaireAns.getByRole('button', { name: 'Enregistrer la durée' }).click();
      await expect(messageDuJournal(page)).toHaveText(`Conservation des entrées sans lien comptable : ${ans(nouveauxAns)}.`);

      const { journal } = await ouvrirConservation(page);
      const recues = await journal.json() as Valeurs;
      expect([recues.conservationJours, recues.conservationSansLienComptableAns]).toEqual([nouveauxJours, nouveauxAns]);
      await verifierOnglet(page, 'après le réglage', { ...avant, conservationJours: nouveauxJours, conservationSansLienComptableAns: nouveauxAns });
      const lignes = await lignesAffichees(page);
      expect(lignes[RANG_AUTRES_TYPES][1]).toBe(`${nouveauxJours} jours (réglage de 1 à 90 jours ; 90 à l’installation)`);
      expect(lignes[RANG_AUTRES_TYPES][3]).toContain(`(valeur actuelle : ${nouveauxJours} jours)`);
      expect(lignes[RANG_SANS_LIEN][1]).toBe(`${majuscule(ans(nouveauxAns))} (réglage de un à cinq ans ; cinq ans à l’installation), comptés depuis le 31-12 de l’année de l’entrée`);
      expect(lignes[RANG_SANS_LIEN][3]).toBe(`Réglage de la société (valeur actuelle : ${ans(nouveauxAns)})`);
      expect(lignes[RANG_INTERVENTIONS][1]).toContain(`; sinon, celle des données sans lien comptable (${ans(nouveauxAns)}, comptés depuis le 31-12 de l’année). Entrées d’un compte rendu et de sa signature`);
      // Plus aucune trace des valeurs d'avant comme valeur actuelle.
      expect(lignes.flat().filter((cellule) => cellule.includes(`valeur actuelle : ${jours(avant.conservationJours)})`) || cellule.includes(`valeur actuelle : ${ans(avant.conservationSansLienComptableAns)})`))).toEqual([]);
    } finally {
      await request.put(`${api}/journal-administration/conservation`, { headers: entete(session.token), data: { jours: avant.conservationJours } });
      await request.put(`${api}/journal-administration/conservation-sans-lien`, { headers: entete(session.token), data: { ans: avant.conservationSansLienComptableAns } });
    }
  });

  // Critère : « un autre compte ne le voit pas (l'Administration réduite de l'assistante technique et des autres comptes ne le
  // propose pas) » (B1). Comptes qui ouvrent l'Administration réduite : assistante technique, conducteur de travaux, responsable
  // (matrice des écrans) ; comptes que la route renvoie à l'accueil : comptable, commercial. Droits API avant UI : la lecture que
  // l'onglet fait leur est refusée (403). Lectures écartées : l'onglet proposé à l'assistante technique (qui ouvre l'onglet
  // Chantiers), ou au comptable (que la conservation des pièces concerne) ; un refus seulement à l'écran.
  test('l’assistante technique, le conducteur de travaux et le responsable n’ont pas l’onglet « Conservation » dans leur Administration réduite ; le comptable et le commercial n’ouvrent pas l’Administration ; la lecture du journal leur est refusée (403)', async ({ connexion, request, session }) => {
    const reduits = [['assistante technique', 'ASSISTANTE_TECHNIQUE'], ['conducteur de travaux', 'CONDUCTEUR_TRAVAUX'], ['responsable', 'RESPONSABLE']] as const;
    const rediriges = [['comptable', 'COMPTABLE'], ['commercial', 'COMMERCIAL']] as const;
    for (const [quoi, role] of [...reduits, ...rediriges]) {
      const compte = await creerCompte(request, session.token, role, role.toLowerCase());
      const refus = await request.get(`${api}/journal-administration`, { headers: entete(jetonPour(compte.id)) });
      expect(refus.status(), `${quoi} : lecture du journal`).toBe(403);

      const page = await connexion(compte);
      await page.goto('/admin', { waitUntil: 'networkidle' });
      if (reduits.some(([, r]) => r === role)) {
        await expect(page.getByRole('heading', { name: 'Administration & Paramétrage' }), quoi).toBeVisible();
        // Témoin : la barre d'onglets réduite est affichée.
        await expect(page.getByRole('button', { name: 'Fournisseurs', exact: true }), quoi).toBeVisible();
        await expect(page.getByRole('button', { name: 'Journal', exact: true }), quoi).toHaveCount(0);
      } else {
        await expect(page, quoi).not.toHaveURL(/\/admin$/);
        await expect(page.getByRole('heading', { name: 'Administration & Paramétrage' }), quoi).toHaveCount(0);
      }
      await expect(page.getByRole('button', { name: 'Conservation', exact: true }), quoi).toHaveCount(0);
      await expect(onglet(page), quoi).toHaveCount(0);
      await expect(page.getByRole('table', { name: TITRE }), quoi).toHaveCount(0);
    }
  });

  // Cadrage, périmètre 3 et C5 : « Lecture du journal en échec : message role="alert" « Les durées de conservation n'ont pas pu
  // être chargées. Rechargez la page pour réessayer. » et aucun tableau » ; N6 : message de l'erreur du réseau ou de la réponse
  // illisible, sinon le message de refus du serveur, sinon le message du cadrage. Lectures écartées : un écran resté sur
  // « Chargement… » ; un tableau vide ou rempli de valeurs par défaut ; « Failed to fetch » ou « Unexpected token » affichés ; le
  // message du cadrage à la place du refus du serveur ; un refus silencieux.
  test('si la lecture du journal échoue, l’onglet affiche un message d’erreur (role="alert") et aucun tableau : page HTML d’une passerelle, refus du serveur, coupure du réseau, réponse illisible (C5, N6)', async ({ allerSurPageAdmin, page }) => {
    let mode: 'passerelle' | 'refus' | 'coupure' | 'illisible' = 'passerelle';
    const lectureJournal = (url: URL) => url.pathname === '/api/journal-administration';
    await page.route(lectureJournal, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      if (mode === 'coupure') return route.abort('connectionreset');
      if (mode === 'passerelle') return route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body><h1>502 Bad Gateway</h1></body></html>' });
      if (mode === 'refus') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Lecture du journal impossible.' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"conservationJours": 90, "conservationReferentiels' });
    });
    const vue = await allerSurPageAdmin('/admin');
    const attendus = [
      ['passerelle', ECHEC],
      ['refus', 'Lecture du journal impossible.'],
      ['coupure', 'Impossible de joindre le serveur.'],
      ['illisible', 'Réponse du serveur illisible : réessayez.'],
    ] as const;
    for (const [cas, message] of attendus) {
      mode = cas;
      // Changement d'onglet : l'onglet « Conservation » se démonte, puis relit le journal à son retour.
      await vue.getByRole('button', { name: 'Fournisseurs', exact: true }).click();
      await expect(onglet(vue), cas).toHaveCount(0);
      await vue.getByRole('button', { name: 'Conservation', exact: true }).click();
      const alerte = onglet(vue).getByRole('alert');
      await expect(alerte, cas).toHaveText(message);
      await expect(onglet(vue).getByRole('heading', { name: TITRE }), cas).toBeVisible();
      await expect(tableau(vue), cas).toHaveCount(0);
      await expect(onglet(vue).getByText('Chargement…'), cas).toHaveCount(0);
      await expect(onglet(vue).getByText(INTRODUCTION), cas).toHaveCount(0);
      await expect(onglet(vue).getByText(/Failed to fetch|Unexpected token|JSON/), cas).toHaveCount(0);
    }
    // Témoin : sans échec, le tableau revient.
    await page.unroute(lectureJournal);
    await vue.getByRole('button', { name: 'Fournisseurs', exact: true }).click();
    await ouvrirConservation(vue);
    await expect(tableau(vue).getByRole('rowheader')).toHaveCount(19);
    await expect(onglet(vue).getByRole('alert')).toHaveCount(0);
  });
});
