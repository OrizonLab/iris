// Jeu de données et cibles nommées des matrices de droits (lot D1a, cadrage version 3, §2.3 ; CIBLE §7.1,
// « Données couvertes »).
//
// Le jeu de données est construit UNE fois, par l'API quand une route existe (session du super administrateur,
// sauf mention), sinon en base avec la raison en commentaire. Les cibles sont absolues et nommées : la référence
// porte le nom de la cible, jamais son identifiant. Chaque famille a sa table de cibles (FAMILLES, plus bas), avec
// la relation que chaque cible incarne pour chaque compte joué ; un compte absent de `relations` n'a aucune
// relation avec la cible. Le constructeur vérifie en base les faits qui portent ces relations (titulaire,
// commercial, statut, affectation, créateur), pour que la table ne puisse pas mentir.
//
// Chaque famille a aussi la cible `inexistant` : un identifiant de forme valide, absent de la base. C'est la seule
// cible des écritures de la famille (b) (cadrage §2.4) et des refus à l'authentification.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SANS_CIBLE, adresseDeLApplication, appeler } from './outils.mjs';

export const INEXISTANT = 'inexistant';
// Identifiant de forme valide (UUID v4), absent de la base : tiré une fois par exécution.
export const ID_INEXISTANT = randomUUID();

// Valeurs fixes des paramètres qui ne désignent aucun dossier (cadrage §2.3) : nommées ici, jamais tirées.
export const VALEURS_FIXES = {
  family: 'prestations',   // famille du catalogue (catalogue/metier.ts : prestations, articles, equipements)
  cle: 'CLIENT',           // règle comptable du compte client, posée par le paramétrage du jeu de données
  taux: '20',              // taux de TVA dont le compte est posé par le paramétrage
  version: '999',          // version des mentions légales : inexistante (publication = écriture de la famille (b))
  type: 'heures',          // coûts SAV : les heures du technicien
  action: 'archiver',      // action sur un coût SAV
  // Facture d'une échéance (K-1b-1) : début de période sans échéance, pour la cible inexistante ; contrat-recurrent-actif porte
  // le début de sa première période (ids.periodeDebut).
  periodeDebut: '2025-01-01',
  // Annulation d'une transmission notée hors d'Iris (lot K-2d) : identifiant absent, sous chaque pièce de la famille.
  transmissionId: '00000000-0000-4000-8000-00000000d2d0',
  // Annulation d'un envoi noté de l'information avant reconduction (lot K-3b-2) : identifiant absent, sous chaque contrat récurrent
  // de la famille.
  envoiId: '00000000-0000-4000-8000-00000000b3b2',
  // Annulation d'une confirmation de la résiliation notée (lot K-3b-3) : identifiant absent, sous chaque contrat récurrent de la
  // famille.
  confirmationId: '00000000-0000-4000-8000-00000000b3b3',
};

// Société du jeu de données (identité complète : un devis ne se signe et une facture ne s'émet qu'avec elle).
export const SOCIETE = {
  raisonSociale: 'TEST Société matrice des droits', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '1 rue des Droits', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 01',
  email: 'societe-matrice@iris.test', siteWeb: '', piedFacture: 'TEST Pied matrice', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};

// Jour civil JJ-MM-AAAA de la société à l'instant donné (l'instant de l'appel par défaut), décalé de `jours` jours du calendrier.
// #700 (C4 du contrôle de cohérence du 30-11-2026) : le décalage se compte en jours du calendrier, à partir du jour civil de la
// société (modèle : api.test.mjs, « Lendemain calendaire »), et non en tranches de 24 heures (`instant + jours × 86 400 000`) : le
// jour du passage à l'heure d'hiver dure 25 heures, la veille du passage à l'heure d'été 23, si bien que l'ancien calcul rendait
// « demain » égal à aujourd'hui entre 00:00 et 01:00 le 25-10-2026, « hier » égal à aujourd'hui entre 23:00 et minuit le même jour,
// et sautait un jour autour du 28-03-2027. Le jour se lit à l'appel : une date qui doit être relative au moment où un cas est joué
// est calculée dans le corps du cas, et non une fois pour toute la table des cas.
export function jourSociete(jours = 0, fuseau = SOCIETE.fuseauHoraire, instant = new Date()) {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const valeur = (type) => Number(parties.find((partie) => partie.type === type).value);
  const jour = new Date(Date.UTC(valeur('year'), valeur('month') - 1, valeur('day') + jours));
  const deux = (n) => String(n).padStart(2, '0');
  return `${deux(jour.getUTCDate())}-${deux(jour.getUTCMonth() + 1)}-${jour.getUTCFullYear()}`;
}

// Jour (JJ-MM-AAAA) et heure (HH:MM) dans le fuseau de la société de l'instant présent décalé d'un nombre d'heures, à la minute :
// corps du remplacement d'une astreinte en cours de période (lot J-2b), joué par les matrices des écritures et des journaux.
export function jourEtHeureSociete(decalageHeures = 0, fuseau = SOCIETE.fuseauHoraire) {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(Date.now() + decalageHeures * 3_600_000));
  const v = (type) => parties.find((partie) => partie.type === type).value;
  return { jour: `${v('day')}-${v('month')}-${v('year')}`, heure: `${v('hour')}:${v('minute')}` };
}

// Veille, jour et lendemain de la société, lus sur une seule lecture de l'horloge (#700) : un passage de minuit entre deux lectures
// ne peut pas rendre la veille égale au jour. À appeler au moment où le cas est joué.
export function joursDuMoment(instant = new Date(), fuseau = SOCIETE.fuseauHoraire) {
  return { hier: jourSociete(-1, fuseau, instant), aujourdhui: jourSociete(0, fuseau, instant), demain: jourSociete(1, fuseau, instant) };
}

// Millisecondes qui restent avant le prochain minuit de la société, si elles sont moins que `margeMs` ; 0 sinon (#700, audit des
// droits de la PR #735). Une lecture sans paramètre daté qui répond selon le jour du serveur, GET /api/interventions/journee
// (« à faire » le jour même, « restées ouvertes » avant), ne suit pas l'instant du jeu de données : passé minuit après la
// construction, ses éléments changent de liste. Le fichier qui la compare attend donc minuit avant de construire son jeu s'il en est
// trop près, et se déroule tout entier dans un même jour (même garde que les parcours du navigateur, horsDuPassageDeMinuit, #366).
// Le reste du jour vaut 24 h moins l'heure locale : en Europe/Paris, aucun changement d'heure n'a lieu entre 03:00 et minuit.
export function attenteAvantMinuit(margeMs, instant = new Date(), fuseau = SOCIETE.fuseauHoraire) {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(instant);
  const valeur = (type) => Number(parties.find((partie) => partie.type === type).value);
  const ecoule = ((valeur('hour') * 60 + valeur('minute')) * 60 + valeur('second')) * 1000 + instant.getUTCMilliseconds();
  const reste = 86_400_000 - ecoule;
  return reste < margeMs ? reste : 0;
}

// --- Tables des familles ---
// Chaque famille : le paramètre de chemin qu'elle remplit, et ses cibles. Une cible : nom, description, relations
// par compte (clé du compte → relation), et `ids` (rempli par le constructeur : identifiant de chaque paramètre).
// Les familles « site, contact et équipement », « facture, avoir et règlement », « affectation et type du
// planning », « catégorie et fournisseur » et « achat et heure » du cadrage sont scindées par paramètre de chemin,
// une route ne prenant qu'un genre d'identifiant. « Compte comptable » et « fiche du catalogue » s'ajoutent à la
// liste du cadrage : des routes de session les prennent en paramètre.
const C = (nom, description, relations = {}) => ({ nom, description, relations });

export const FAMILLES = {
  chantier: {
    libelle: 'chantier',
    cibles: [
      C('chantier-ct', 'en cours, titulaire CT, sans commercial', { CT: 'titulaire', 'CT-N1': 'N+1 du titulaire (conducteur, sans branche)' }),
      C('chantier-ct-branche-resp', 'en cours, titulaire CT-BRANCHE (conducteur de la branche de RESP)', { RESP: 'titulaire dans sa branche' }),
      C('chantier-tech-branche-resp', 'en cours, titulaire TECH (technicien de la branche de RESP)', { TECH: 'titulaire', RESP: 'titulaire dans sa branche' }),
      C('chantier-resp', 'en cours, titulaire RESP', { RESP: 'titulaire' }),
      C('chantier-com', 'en cours, titulaire CT-TIERS, commercial COM', { COM: 'commercial' }),
      C('chantier-com-titulaire', 'en cours, titulaire COM, sans commercial', { COM: 'titulaire' }),
      C('chantier-ad', 'en cours, titulaire AD, commercial AD-COM', { AD: 'titulaire', 'AD-COM': 'commercial' }),
      C('chantier-dir', 'en cours, titulaire DIR', { DIR: 'titulaire' }),
      C('chantier-dc', 'en cours, titulaire DC', { DC: 'titulaire' }),
      C('chantier-ac', 'en cours, titulaire AC', { AC: 'titulaire' }),
      C('chantier-cpt', 'en cours, titulaire CPT', { CPT: 'titulaire' }),
      C('chantier-autre', 'en cours, titulaire CT-TIERS (hors de tout périmètre), sans commercial'),
      C('chantier-termine', 'terminé, titulaire CT', { CT: 'titulaire', 'CT-N1': 'N+1 du titulaire' }),
      C('chantier-annule', 'annulé avec son devis, titulaire CT', { CT: 'titulaire', 'CT-N1': 'N+1 du titulaire' }),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  intervention: {
    libelle: 'intervention',
    cibles: [
      C('intervention-affectee-tech', 'curative en cours, chantier chantier-tech-branche-resp, affectée à TECH, projection du jour (« Ma journée »), heures du technicien, matériel, compte rendu non signé', { TECH: 'affecté', RESP: 'chantier lié dans sa branche' }),
      C('curative-sans-chantier-branche', 'curative planifiée sans chantier, affectée à TECH (membre de la branche de RESP), projection du lendemain', { TECH: 'affecté', RESP: 'affectée à un membre de sa branche, sans chantier (hors périmètre)' }),
      C('intervention-creee-ct', 'à planifier, sans chantier, créée par CT', { CT: 'créateur', 'CT-N1': 'N+1 du créateur' }),
      // Lot « Périmètre des curatives » (#167 ; réponse de Nelson du 04-12-2026, « #167 : oui » ; T1 du contrôle de cohérence) :
      // curative sans chantier ni contrat créée par un conducteur de la branche de RESP, avec son matériel (montant HT au
      // journal SAV, lisible de RESP par la règle D2), pour que le changement de droit se lise au diff des références.
      C('curative-creee-ct-branche', 'à planifier, sans chantier ni contrat, créée par CT-BRANCHE (conducteur de la branche de RESP), matériel saisi par l’administration', { RESP: 'créateur dans sa branche, sans chantier (#167)' }),
      C('intervention-chantier-ct', 'planifiée, chantier chantier-ct, affectée à la fiche libre, projection du lendemain', { CT: 'titulaire du chantier lié' }),
      // Lot « Intervention d'une affaire annulée » (réponse 4 de Nelson du 05-12-2026 et précisions du même jour ; T du
      // contrôle de cohérence) : deux interventions ajoutées à chantier-annule pendant qu'il était en cours, puis laissées
      // dans leur état par l'annulation de son devis (lot 4). La planifiée montre le refus du démarrage et de la remise
      // « à planifier » ; l'en cours, celui de la clôture, du compte rendu, de l'envoi et des coûts ; l'annulation reste
      // permise. Le titulaire du chantier annulé n'y a plus de périmètre (getInterventionFilterForUser).
      C('intervention-affaire-annulee', 'planifiée, ajoutée à chantier-annule avant l’annulation de son devis, affectée à TECH, projection du jour', { TECH: 'affecté', CT: 'titulaire du chantier lié, annulé (hors périmètre)' }),
      C('intervention-affaire-annulee-en-cours', 'en cours, ajoutée à chantier-annule avant l’annulation de son devis, affectée à TECH, projection du jour, heures du technicien, matériel, compte rendu non signé', { TECH: 'affecté, auteur du compte rendu', CT: 'titulaire du chantier lié, annulé (hors périmètre)' }),
      C('intervention-terminee-signee', 'terminée, chantier chantier-ct, affectée à TECH, compte rendu signé', { TECH: 'affecté', CT: 'titulaire du chantier lié' }),
      C('intervention-terminee-motif', 'terminée sans signature (motif « client absent »), sans chantier, affectée à TECH', { TECH: 'affecté', RESP: 'affectée à un membre de sa branche, sans chantier (hors périmètre)' }),
      C('intervention-annulee', 'annulée (motif), sans chantier, affectée à TECH avant l’annulation', { TECH: 'affecté avant l’annulation (affectation retirée)' }),
      C('intervention-autre', 'à planifier, sans chantier, créée par AD, sans affectation'),
      C('visite-contrat', 'visite à planifier du contrat contrat-actif'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  'compte-rendu': {
    libelle: 'compte rendu',
    cibles: [
      C('rapport-non-signe', 'compte rendu non signé de intervention-affectee-tech', { TECH: 'auteur, affecté', RESP: 'chantier lié dans sa branche' }),
      C('rapport-signe', 'compte rendu signé de intervention-terminee-signee', { TECH: 'affecté', CT: 'titulaire du chantier lié' }),
      C('rapport-cloture-motif', 'compte rendu de intervention-terminee-motif (clôture avec motif)', { TECH: 'affecté' }),
      C('rapport-affaire-annulee', 'compte rendu non signé de intervention-affaire-annulee-en-cours (affaire annulée)', { TECH: 'auteur, affecté', CT: 'titulaire du chantier lié, annulé (hors périmètre)' }),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  client: {
    libelle: 'client',
    cibles: [
      C('client-actif', 'client actif, identifié (SIREN, site de facturation)'),
      C('client-desactive', 'client désactivé'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  contact: {
    libelle: 'site, contact et équipement (contact) : couple client et contact',
    cibles: [
      C('contact-client-actif', 'contact de client-actif, sous client-actif'),
      C('contact-autre-client', 'contact de client-desactive, sous client-actif (couple incohérent)'),
      C(INEXISTANT, 'client-actif et contact absent'),
    ],
  },
  site: {
    libelle: 'site, contact et équipement (site) : couple client et site',
    cibles: [
      C('site-client-actif', 'site de facturation de client-actif, sous client-actif'),
      C('site-autre-client', 'site de client-desactive, sous client-actif (couple incohérent)'),
      C(INEXISTANT, 'client-actif et site absent'),
    ],
  },
  equipement: {
    libelle: 'site, contact et équipement (équipement) : couple client et équipement',
    cibles: [
      C('equipement-client-actif', 'équipement installé chez client-actif, sous client-actif'),
      C('equipement-autre-client', 'équipement de client-desactive, sous client-actif (couple incohérent)'),
      C(INEXISTANT, 'client-actif et équipement absent'),
    ],
  },
  devis: {
    libelle: 'devis',
    cibles: [
      C('devis-brouillon', 'devis brouillon, non signé'),
      C('devis-signe', 'devis accepté et signé, non converti'),
      C('devis-converti', 'devis signé, converti en chantier (chantier-ct)'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  facture: {
    libelle: 'facture, avoir et règlement (pièce)',
    cibles: [
      C('facture-brouillon', 'facture brouillon hors affaire'),
      C('facture-emise', 'facture émise, réglée en partie'),
      C('avoir-emis', 'avoir émis sur facture-avoir'),
      // AT-3 (cadrage AT-3 v2, T6 du contrôle de cohérence de mode 1) : pièces du poste de l'assistante technique (type du compte
      // créateur figé, Facture.creeParType), pour que les matrices enregistrent ses lectures et ses écritures, et pas seulement
      // des 404 sur celles de l'administration.
      C('facture-at-brouillon', 'facture brouillon hors affaire créée par AT', { AT: 'pièce de son poste (créée par AT)' }),
      C('facture-at-emise', 'facture créée et émise par AT, réglée en partie par l’administration', { AT: 'pièce de son poste (créée et émise par AT)' }),
      C('avoir-facture-at', 'avoir émis par l’administration sur facture-at-avoir (créée par AT, émise par l’administration)', { AT: 'avoir d’une pièce de son poste' }),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  reglement: {
    libelle: 'facture, avoir et règlement (règlement)',
    cibles: [
      C('reglement', 'règlement partiel de facture-emise'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  contrat: {
    libelle: 'contrat',
    cibles: [
      C('contrat-actif', 'contrat de maintenance actif de client-actif, avec sa visite'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  // Registre des contrats récurrents (lot (k), K-1a-1) : un contrat actif, sans contrat de maintenance rattaché (le
  // rattachement de contrat-actif s'y joue avec un corps valide, matrice des modifications).
  'contrat-recurrent': {
    libelle: 'contrat récurrent',
    cibles: [
      C('contrat-recurrent-actif', 'contrat récurrent actif de client-actif (abonnement), sans contrat de maintenance rattaché, une ligne de prix close'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  // Lignes de prix des contrats récurrents (lot (k), K-1a-2) : couple contrat récurrent et ligne, comme les coûts SAV.
  // contrat-recurrent-actif ne porte qu'une ligne close (sa clôture, jouée par les matrices des écritures et des
  // journaux, reste admise : « Clôturez d'abord les lignes du contrat ») ; la ligne ouverte est portée par un second
  // contrat de client-actif, « TEST Abonnement à ligne matrice », qui n'est pas une cible (nommé par son libellé).
  'ligne-contrat-recurrent': {
    libelle: 'contrat récurrent (ligne de prix) : couple contrat récurrent et ligne',
    cibles: [
      C('ligne-contrat-recurrent-ouverte', 'ligne ouverte du contrat « TEST Abonnement à ligne matrice » (client-actif), sous ce contrat'),
      C('ligne-contrat-recurrent-close', 'ligne close de contrat-recurrent-actif, sous ce contrat'),
      C('ligne-autre-contrat-recurrent', 'ligne ouverte du contrat « TEST Abonnement à ligne matrice », sous contrat-recurrent-actif (couple incohérent)'),
      C(INEXISTANT, 'contrat-recurrent-actif et ligne absente'),
    ],
  },
  compte: {
    libelle: 'compte',
    cibles: [
      C('compte-superadmin', 'le super administrateur de l’accès de secours', { SA: 'lui-même' }),
      C('compte-administrateur', 'le compte AD', { AD: 'lui-même' }),
      C('compte-commercial', 'le compte COM', { COM: 'lui-même' }),
      C('compte-technicien', 'le compte TECH, relié à fiche-tech, dans la branche de RESP', { TECH: 'lui-même', RESP: 'dans sa branche' }),
      C('compte-systeme', 'le compte système (migration)'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  'fiche-intervenant': {
    libelle: 'fiche intervenant',
    cibles: [
      C('fiche-tech', 'fiche reliée au compte TECH', { TECH: 'sa fiche' }),
      C('fiche-libre', 'fiche sans compte'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  affectation: {
    libelle: 'affectation et type du planning (affectation)',
    cibles: [
      C('affectation-evenement', 'événement libre (type type-planning), fiche libre'),
      C('affectation-chantier-ct', 'affectation de chantier-ct, fiche libre', { CT: 'titulaire du chantier' }),
      C('projection-intervention-chantier-ct', 'projection au planning de intervention-chantier-ct', { CT: 'titulaire du chantier lié' }),
      // Seule projection SAV dont la suppression est permise (lot « Intervention d'une affaire annulée ») : elle retire
      // l'événement et les affectations, et s'écrit au journal SAV.
      C('projection-intervention-affaire-annulee', 'projection au planning de intervention-affaire-annulee (affaire annulée)', { TECH: 'affecté', CT: 'titulaire du chantier lié, annulé (hors périmètre)' }),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  'type-planning': {
    libelle: 'affectation et type du planning (type)',
    cibles: [
      C('type-planning', 'type d’événement, utilisé par affectation-evenement'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  categorie: {
    libelle: 'catégorie et fournisseur (catégorie)',
    cibles: [C('categorie', 'catégorie d’achat'), C(INEXISTANT, 'identifiant absent')],
  },
  fournisseur: {
    libelle: 'catégorie et fournisseur (fournisseur)',
    cibles: [C('fournisseur', 'fournisseur'), C(INEXISTANT, 'identifiant absent')],
  },
  achat: {
    libelle: 'achat et heure (achat)',
    cibles: [
      C('achat-chantier-ct', 'achat actif de chantier-ct', { CT: 'titulaire du chantier' }),
      C('achat-chantier-ct-branche-resp', 'achat actif de chantier-ct-branche-resp', { RESP: 'chantier dans sa branche' }),
      C('achat-chantier-autre', 'achat actif de chantier-autre'),
      C('achat-chantier-termine', 'achat actif de chantier-termine', { CT: 'titulaire du chantier (terminé)' }),
      C('achat-archive-chantier-ct', 'achat archivé de chantier-ct', { CT: 'titulaire du chantier' }),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  heure: {
    libelle: 'achat et heure (heure)',
    cibles: [
      C('heure-chantier-ct', 'heures actives de chantier-ct', { CT: 'titulaire du chantier' }),
      C('heure-chantier-ct-branche-resp', 'heures actives de chantier-ct-branche-resp', { RESP: 'chantier dans sa branche' }),
      C('heure-chantier-autre', 'heures actives de chantier-autre'),
      C('heure-chantier-termine', 'heures actives de chantier-termine', { CT: 'titulaire du chantier (terminé)' }),
      C('heure-archivee-chantier-ct', 'heures archivées de chantier-ct', { CT: 'titulaire du chantier' }),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  'cout-sav': {
    libelle: 'intervention (coût SAV) : couple intervention et coût',
    cibles: [
      C('heures-tech-intervention-affectee', 'heures de TECH sur intervention-affectee-tech', { TECH: 'auteur, affecté', RESP: 'chantier lié dans sa branche' }),
      C('heures-tech-sous-intervention-autre', 'heures de TECH, sous intervention-autre (couple incohérent)'),
      // Matériel (type « achats ») : sa correction est réservée à l'encadrement, celle des heures au technicien
      // affecté (interventions/routes.ts) ; la cible porte son type de coût, qui remplace la valeur fixe.
      C('materiel-intervention-chantier-ct', 'matériel de intervention-chantier-ct (type achats)', { CT: 'titulaire du chantier lié' }),
      C('materiel-intervention-affectee', 'matériel de intervention-affectee-tech (type achats)', { TECH: 'affecté', RESP: 'chantier lié dans sa branche' }),
      // Coûts saisis avant l'annulation de l'affaire : leur correction, leur archivage et leur restauration sont refusés
      // (lot « Intervention d'une affaire annulée », règle 4 du cadrage : coût SAV figé).
      C('heures-tech-intervention-affaire-annulee', 'heures de TECH sur intervention-affaire-annulee-en-cours (affaire annulée)', { TECH: 'auteur, affecté', CT: 'titulaire du chantier lié, annulé (hors périmètre)' }),
      C('materiel-intervention-affaire-annulee', 'matériel de intervention-affaire-annulee-en-cours (type achats, affaire annulée)', { TECH: 'affecté', CT: 'titulaire du chantier lié, annulé (hors périmètre)' }),
      C(INEXISTANT, 'intervention-affectee-tech et coût absent', { TECH: 'affecté' }),
    ],
  },
  cle: {
    libelle: 'clé',
    cibles: [C('cle-active', 'clé d’intégration active (clients:read)'), C(INEXISTANT, 'identifiant absent')],
  },
  'compte-comptable': {
    libelle: 'compte comptable',
    cibles: [C('compte-comptable-clients', 'compte 411000 du paramétrage'), C(INEXISTANT, 'identifiant absent')],
  },
  'fiche-catalogue': {
    libelle: 'fiche du catalogue (famille prestations)',
    cibles: [C('prestation-catalogue', 'fiche active de la famille prestations'), C(INEXISTANT, 'identifiant absent')],
  },
  // Lot FE-2b-1 : cas de TVA à 0 % et correspondance des unités, posés en base par le jeu de données (sans entrée au journal
  // d'administration : les lectures du journal restent celles d'avant le lot) ; lignes de facture, couple pièce et ligne,
  // comme les lignes de prix des contrats récurrents.
  'cas-tva-zero': {
    libelle: 'cas de TVA à 0 %',
    cibles: [C('cas-tva-zero-actif', 'cas actif « TEST Cas AE matrice » (autoliquidation), porté par aucune ligne'), C(INEXISTANT, 'identifiant absent')],
  },
  'correspondance-unite': {
    libelle: 'correspondance d’unité',
    cibles: [C('correspondance-unite', 'correspondance « TEST heure matrice » → HUR'), C(INEXISTANT, 'identifiant absent')],
  },
  // Lot C-b de la conservation (cadrage, points 9 et 10, B7) : gel en cas de litige. Sa levée est une écriture (b) : la cible
  // inexistant à l'entrée (D1a-1), et le gel réel du jeu de données pour les écritures réelles (D1a-5a), posé par le super
  // administrateur sur le client désactivé (un client désactivé se gèle, B7), après sa désactivation. Le client actif reste sans
  // gel : la pose de D1a-5b le gèle. Le gel ne change rien aux autres cas : aucune donnée du jeu, daté de sa construction, n'est
  // échue.
  'gel-conservation': {
    libelle: 'gel en cas de litige',
    cibles: [C('gel-client-desactive', 'gel posé sur le client désactivé'), C(INEXISTANT, 'identifiant absent')],
  },
  // Lot K-6a : un financeur actif, posé en base par le jeu de données (référentiel vide à l'installation ; aucune entrée au
  // journal d'administration, que les lectures du journal ne voient donc pas), sur la fiche de client-desactive, désactivée après
  // son ajout : sa désactivation reste admise, et la fiche de client-actif, qui n'est pas financeur, sert au corps valide de
  // l'ajout (matrices des modifications et des journaux).
  financeur: {
    libelle: 'financeur',
    cibles: [C('financeur-actif', 'financeur actif sur la fiche de client-desactive (désactivée après son ajout), sans contrat'), C(INEXISTANT, 'identifiant absent')],
  },
  // Lot J-2a (astreintes, #1065) : le module est désactivé à l'installation ; le jeu de données l'active, règle la relève (lundi
  // 08:00) et la liste du roulement (fiche-tech, puis fiche-libre), et pose trois astreintes autour de l'instant du jeu, en base
  // (aucune entrée au journal d'administration, dont les libellés des astreintes portent leurs dates) : une finie, publiée, de
  // la fiche libre ; une publiée en cours, de la fiche du technicien (seule que TECH lit) ; une proposée à venir, de la fiche
  // libre. La plage du planning du jeu (veille de l'avant-veille au surlendemain du lendemain) les montre toutes trois.
  astreinte: {
    libelle: 'astreinte',
    cibles: [
      C('astreinte-publiee-tech', 'astreinte publiée en cours, de fiche-tech', { TECH: 'son astreinte publiée' }),
      C('astreinte-proposee', 'astreinte proposée à venir, de fiche-libre'),
      C('astreinte-finie', 'astreinte finie, publiée, de fiche-libre'),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  // Lot (i), sous-lot I-1a (plans commerciaux, #1080) : un plan posé en base par le jeu de données (aucune entrée au journal
  // d'administration, que les lectures du journal ne voient donc pas), avec deux versions, l'une du jour du jeu (la première),
  // l'autre à cinq jours ; attribué à AD-COM le jour du jeu, puis retiré à trois jours (AD-COM n'est la cible d'aucune route des
  // comptes : sa désactivation, qui annulerait ses attributions à venir, n'est jamais jouée). Version : couple plan et version ;
  // attribution : son identifiant.
  'plan-commercial': {
    libelle: 'plan commercial',
    cibles: [C('plan-commercial', 'plan actif, attribué à AD-COM le jour du jeu, versions du jour et à cinq jours', { 'AD-COM': 'son plan en vigueur' }), C(INEXISTANT, 'identifiant absent')],
  },
  'version-plan-commercial': {
    libelle: 'version d’un plan commercial : couple plan et version',
    cibles: [
      C('version-plan-du-jour', 'première version de plan-commercial, en vigueur depuis le jour du jeu'),
      C('version-plan-a-venir', 'seconde version de plan-commercial, à cinq jours'),
      C(INEXISTANT, 'plan-commercial et version absente'),
    ],
  },
  'attribution-plan-commercial': {
    libelle: 'attribution d’un plan commercial',
    cibles: [
      C('attribution-plan-du-jour', 'plan-commercial attribué à AD-COM le jour du jeu', { 'AD-COM': 'son attribution' }),
      C('attribution-plan-a-venir', 'retrait du plan d’AD-COM à trois jours', { 'AD-COM': 'son attribution' }),
      C(INEXISTANT, 'identifiant absent'),
    ],
  },
  // Sous-lot I-2b-2a (régularisations motivées des commissions, #1080 ; cadrage d'I-2b, version 4, choix 1 et 4) : une
  // régularisation d'AD-COM, non figée et non annulée, posée en base par le jeu de données, comme le plan commercial (aucune entrée
  // au journal d'administration ; l'API exige un arrêté, que le jeu ne passe pas). Elle n'est la régularisation d'aucun compte joué
  // en cible des routes des comptes (AD-COM n'en est pas une) ; son auteur, le super administrateur, a déjà créé le plan du jeu.
  // L'alerte, le figement, les refus sur soi-même et après l'arrêté sont éprouvés par commissions-regularisations.test.mjs.
  'regularisation-commission': {
    libelle: 'régularisation des commissions',
    cibles: [C('regularisation-ad-com', 'régularisation d’AD-COM, non figée, non annulée', { 'AD-COM': 'sa régularisation' }), C(INEXISTANT, 'identifiant absent')],
  },
  'ligne-facture': {
    libelle: 'ligne de facture : couple pièce et ligne',
    cibles: [
      C('ligne-facture-brouillon', 'ligne de facture-brouillon, sous cette pièce'),
      C('ligne-facture-emise', 'ligne de facture-emise, sous cette pièce'),
      C('ligne-facture-at-brouillon', 'ligne de facture-at-brouillon, sous cette pièce', { AT: 'pièce de son poste (créée par AT)' }),
      C('ligne-autre-facture', 'ligne de facture-at-brouillon, sous facture-brouillon (couple incohérent)'),
      C(INEXISTANT, 'facture-brouillon et ligne absente'),
    ],
  },
};

// Cible d'une famille, par son nom.
export function cibleDe(famille, nom) {
  const cible = FAMILLES[famille]?.cibles.find((c) => c.nom === nom);
  assert.ok(cible, `cible inconnue : ${famille} / ${nom}`);
  return cible;
}

// Chemin d'une route pour une cible : chaque paramètre de dossier reçoit l'identifiant de la cible, chaque autre
// paramètre sa valeur fixe (cadrage §2.3). Partagé par les matrices des sessions (D1a-1) et des clés (D1a-2).
export function cheminPour(chemin, famille, cible) {
  return chemin.replace(/:([A-Za-z]+)/g, (_, nom) => {
    if (famille && cible) {
      const ids = cible.ids;
      if (nom === 'coutId') return ids.coutId;
      if (nom === 'ligneId') return ids.ligneId;
      // Version d'un plan commercial (lot I-1a) : couple plan et version.
      if (nom === 'versionId') return ids.versionId;
      if (nom === 'periodeDebut' && ids.periodeDebut) return ids.periodeDebut;
      // Type de coût porté par la cible (matériel) ; sinon, la valeur fixe (heures).
      if (nom === 'type' && ids.type) return ids.type;
      if (nom === 'clientId') return ids.clientId ?? ids.id;
      if (nom === 'id' || nom === 'rapportId') return ids.id;
    }
    assert.ok(Object.hasOwn(VALEURS_FIXES, nom), `paramètre sans valeur : ${nom} (${chemin})`);
    return VALEURS_FIXES[nom];
  });
}
// Cible d'une route sans paramètre de dossier : « — », ou ses valeurs fixes (par exemple « cle=CLIENT »).
export function cibleSansFamille(chemin) {
  const noms = [...chemin.matchAll(/:([A-Za-z]+)/g)].map(([, nom]) => nom);
  return noms.length ? noms.map((nom) => `${nom}=${VALEURS_FIXES[nom]}`).join(',') : SANS_CIBLE;
}
// Cibles jouées pour une route : toutes celles de sa famille (lecture, écriture (a)), la seule cible `inexistant`
// (écriture (b)), aucune cible nommée pour une route sans paramètre de dossier.
export function ciblesDe(definition, chemin) {
  if (!definition.famille) return [{ nom: cibleSansFamille(chemin) }];
  const cibles = FAMILLES[definition.famille].cibles;
  return definition.ecriture === 'b' ? cibles.filter((c) => c.nom === INEXISTANT) : cibles;
}

// --- Construction ---
// `api(compte, methode, chemin, corps, statut)` : appel HTTP par la session d'un compte, qui exige le statut donné
// (200 par défaut) et rend le corps. `comptes` : clés → { id }. Rend l'objet `ids` de chaque cible, rangé dans
// FAMILLES[f].cibles[i].ids, et un résumé des objets du jeu de données, avec l'instant qui le date (`instantDuJeu`) : une lecture
// qui vise un jour du jeu (veille des saisies, plage du planning) le compte depuis cet instant, et non depuis le moment où elle
// est jouée (#700).
export async function construireJeuDeDonnees({ prisma, api, comptes, donnees }) {
  const ids = {};
  const fixer = (famille, nom, valeurs) => { cibleDe(famille, nom).ids = valeurs; ids[`${famille}/${nom}`] = valeurs; };
  const SA = 'SA';
  // Dates relatives au jour de la société : le jeu de données a le même sens quel que soit le jour d'exécution. Elles datent les
  // objets du jeu, construits ensemble : lues sur une seule lecture de l'horloge, en jours du calendrier (#700).
  const instantDuJeu = new Date();
  const { aujourdhui, hier, demain } = joursDuMoment(instantDuJeu);
  const ilYAUnMois = jourSociete(-30, SOCIETE.fuseauHoraire, instantDuJeu);
  const ilYADeuxMois = jourSociete(-60, SOCIETE.fuseauHoraire, instantDuJeu);

  // Société et facturation (mêmes prérequis que production-pdf.test.mjs).
  await api(SA, 'PUT', '/api/company', SOCIETE);
  const compteComptable = async (code, libelle, nature) => api(SA, 'POST', '/api/comptabilite/comptes', { code, libelle, nature }, 201);
  const clients411 = await compteComptable('411000', 'TEST Clients matrice', 'ACTIF');
  const prestations706 = await compteComptable('706000', 'TEST Prestations matrice', 'PRODUIT');
  const articles707 = await compteComptable('707000', 'TEST Articles matrice', 'PRODUIT');
  const tva445 = await compteComptable('445710', 'TEST TVA collectée matrice', 'TVA');
  const motifParametrage = 'TEST paramétrage comptable de la matrice';
  for (const [cle, valeurs] of [['CLIENT', { compteId: clients411.id }], ['VENTE_PRESTATION', { compteId: prestations706.id }], ['VENTE_ARTICLE', { compteId: articles707.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
    await api(SA, 'PUT', `/api/comptabilite/regles/${cle}`, { ...valeurs, motif: motifParametrage }, [200, 201]);
  }
  await api(SA, 'PUT', '/api/comptabilite/tva/20', { compteId: tva445.id, motif: motifParametrage }, [200, 201]);
  const mentions = await api(SA, 'POST', '/api/mentions-legales', { mentions: 'TEST mentions matrice v1', cgv: 'TEST CGV matrice v1', penalites: 'TEST pénalités matrice v1', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }, 201);
  await api(SA, 'POST', `/api/mentions-legales/${mentions.version}/publier`, {});
  fixer('compte-comptable', 'compte-comptable-clients', { id: clients411.id });

  // Clients : actif et désactivé, identifiés (SIREN fixe : base propre au fichier).
  const creerClient = async (raisonSociale, siren) => {
    const client = await api(SA, 'POST', '/api/clients', { raisonSociale, siren }, 201);
    const site = await api(SA, 'POST', `/api/clients/${client.id}/sites`, { nom: `TEST Facturation ${raisonSociale}`, adresse: '5 rue de la Facturation', codePostal: '75002', ville: 'Paris', estSiteFacturation: true }, 201);
    const contact = await api(SA, 'POST', `/api/clients/${client.id}/contacts`, { nom: `TEST Contact ${raisonSociale}`, email: 'contact-matrice@iris.test', principal: true }, 201);
    return { ...client, site, contact };
  };
  const clientActif = await creerClient('TEST Client actif matrice', '552100554');
  const clientDesactive = await creerClient('TEST Client désactivé matrice', '552081317');
  const modeleEquipement = await api(SA, 'POST', '/api/catalogue/equipements', { reference: 'TEST-MATRICE-EQ', nom: 'TEST Modèle d’équipement', fabricant: 'TEST', prixVenteHt: '100' }, 201);
  const equipementActif = await api(SA, 'POST', `/api/clients/${clientActif.id}/equipements`, { catalogueEquipementId: modeleEquipement.id, clientSiteId: clientActif.site.id, numeroSerie: 'TEST-SN-ACTIF' }, 201);
  const equipementDesactive = await api(SA, 'POST', `/api/clients/${clientDesactive.id}/equipements`, { catalogueEquipementId: modeleEquipement.id, clientSiteId: clientDesactive.site.id, numeroSerie: 'TEST-SN-DESACTIVE' }, 201);
  const prestation = await api(SA, 'POST', '/api/catalogue/prestations', { reference: 'TEST-MATRICE-PRE', nom: 'TEST Prestation catalogue matrice', unite: 'forfait', prixVenteHt: '100', tauxTva: '20' }, 201);
  fixer('fiche-catalogue', 'prestation-catalogue', { id: prestation.id });
  fixer('client', 'client-actif', { id: clientActif.id });
  fixer('client', 'client-desactive', { id: clientDesactive.id });
  fixer('contact', 'contact-client-actif', { clientId: clientActif.id, id: clientActif.contact.id });
  fixer('contact', 'contact-autre-client', { clientId: clientActif.id, id: clientDesactive.contact.id });
  fixer('site', 'site-client-actif', { clientId: clientActif.id, id: clientActif.site.id });
  fixer('site', 'site-autre-client', { clientId: clientActif.id, id: clientDesactive.site.id });
  fixer('equipement', 'equipement-client-actif', { clientId: clientActif.id, id: equipementActif.id });
  fixer('equipement', 'equipement-autre-client', { clientId: clientActif.id, id: equipementDesactive.id });

  // Devis : chaque chantier naît de la conversion d'un devis signé (POST /api/chantiers répond 410).
  const creerDevis = (objet) => api(SA, 'POST', '/api/devis', { clientId: clientActif.id, objet, lignes: [{ designation: `TEST Ligne ${objet}`, nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 1000, tauxTva: 20 }] }, 201);
  const signer = async (devis) => {
    await api(SA, 'PUT', `/api/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await api(SA, 'POST', `/api/devis/${devis.id}/signature`, { signataire: 'TEST Signataire matrice', confirme: true }, 201);
    return devis;
  };
  const devisBrouillon = await creerDevis('TEST Devis brouillon matrice');
  const devisSigne = await signer(await creerDevis('TEST Devis signé matrice'));
  fixer('devis', 'devis-brouillon', { id: devisBrouillon.id });
  fixer('devis', 'devis-signe', { id: devisSigne.id });

  // Chantiers : titulaire et commercial fixés à l'ouverture (session d'administration, seule admise).
  const CHANTIERS = [
    ['chantier-ct', comptes.CT.id, null],
    ['chantier-ct-branche-resp', donnees.CT_BRANCHE.id, null],
    ['chantier-tech-branche-resp', comptes.TECH.id, null],
    ['chantier-resp', comptes.RESP.id, null],
    ['chantier-com', donnees.CT_TIERS.id, comptes.COM.id],
    ['chantier-com-titulaire', comptes.COM.id, null],
    ['chantier-ad', comptes.AD.id, comptes['AD-COM'].id],
    ['chantier-dir', comptes.DIR.id, null],
    ['chantier-dc', comptes.DC.id, null],
    ['chantier-ac', comptes.AC.id, null],
    ['chantier-cpt', comptes.CPT.id, null],
    ['chantier-autre', donnees.CT_TIERS.id, null],
    ['chantier-termine', comptes.CT.id, null],
    ['chantier-annule', comptes.CT.id, null],
  ];
  const chantiers = {};
  const devisDuChantier = {};
  for (const [nom, responsableId, commercialId] of CHANTIERS) {
    const devis = await signer(await creerDevis(`TEST Devis de ${nom}`));
    const corps = { cible: 'CHANTIER', responsableId, dateDebut: ilYAUnMois, ...(commercialId ? { commercialId } : {}) };
    const conversion = await api(SA, 'POST', `/api/devis/${devis.id}/convertir`, corps, 201);
    const chantierId = conversion.chantier?.id ?? conversion.chantierId ?? conversion.id;
    assert.ok(chantierId, `conversion de ${nom} : ${JSON.stringify(conversion).slice(0, 300)}`);
    chantiers[nom] = chantierId;
    devisDuChantier[nom] = devis;
    fixer('chantier', nom, { id: chantierId });
  }
  fixer('devis', 'devis-converti', { id: devisDuChantier['chantier-ct'].id });

  // Référentiels des achats, fiches intervenant.
  const categorie = await api(SA, 'POST', '/api/categories', { nom: 'TEST Catégorie matrice' }, [200, 201]);
  const fournisseur = await api(SA, 'POST', '/api/fournisseurs', { nom: 'TEST Fournisseur matrice' }, [200, 201]);
  fixer('categorie', 'categorie', { id: categorie.id });
  fixer('fournisseur', 'fournisseur', { id: fournisseur.id });
  const ficheTech = await api(SA, 'POST', '/api/intervenants', { nom: 'TEST Fiche du technicien', role: 'Technicien', tauxHoraireCharge: 40 });
  await api(SA, 'PUT', `/api/intervenants/${ficheTech.id}/compte`, { userId: comptes.TECH.id });
  const ficheLibre = await api(SA, 'POST', '/api/intervenants', { nom: 'TEST Fiche libre', role: 'Technicien', tauxHoraireCharge: 35 });
  fixer('fiche-intervenant', 'fiche-tech', { id: ficheTech.id });
  fixer('fiche-intervenant', 'fiche-libre', { id: ficheLibre.id });

  // Achats et heures des chantiers (saisis par l'administration, qui écrit sur tout chantier en cours).
  const saisirAchat = (chantierId, description) => api(SA, 'POST', '/api/achats', { chantierId, categorieId: categorie.id, fournisseurId: fournisseur.id, date: hier, description, montantHT: 100 });
  const saisirHeures = (chantierId) => api(SA, 'POST', '/api/heures', { chantierId, intervenantId: ficheLibre.id, date: hier, nbrHeures: 2 });
  for (const [cible, chantier] of [['chantier-ct', 'chantier-ct'], ['chantier-ct-branche-resp', 'chantier-ct-branche-resp'], ['chantier-autre', 'chantier-autre'], ['chantier-termine', 'chantier-termine']]) {
    fixer('achat', `achat-${cible}`, { id: (await saisirAchat(chantiers[chantier], `TEST Achat ${cible}`)).id });
    fixer('heure', `heure-${cible}`, { id: (await saisirHeures(chantiers[chantier])).id });
  }
  const achatArchive = await saisirAchat(chantiers['chantier-ct'], 'TEST Achat archivé');
  await api(SA, 'DELETE', `/api/achats/${achatArchive.id}`, { motifArchivage: 'TEST archivage pour la matrice' });
  fixer('achat', 'achat-archive-chantier-ct', { id: achatArchive.id });
  const heureArchivee = await saisirHeures(chantiers['chantier-ct']);
  await api(SA, 'DELETE', `/api/heures/${heureArchivee.id}`, { motifArchivage: 'TEST archivage pour la matrice' });
  fixer('heure', 'heure-archivee-chantier-ct', { id: heureArchivee.id });

  // Statuts des chantiers : terminé (clôture par l'administration) ; annulé plus bas, après l'ajout de ses interventions.
  await api(SA, 'PATCH', `/api/chantiers/${chantiers['chantier-termine']}/statut`, { statut: 'TERMINE' });

  // Interventions. Placement au planning : projection et affectation de la fiche (PUT …/planning).
  const creerIntervention = (titre, extra = {}, compte = SA) => api(compte, 'POST', '/api/interventions', { clientId: clientActif.id, titre, ...extra }, 201);
  const placer = (id, jour, ficheId) => api(SA, 'PUT', `/api/interventions/${id}/planning`, { dateDebut: jour, creneau: 'JOURNEE', intervenantIds: [ficheId] }, [200, 201]);
  const statut = (id, valeur, extra = {}, compte = SA) => api(compte, 'PATCH', `/api/interventions/${id}/statut`, { statut: valeur, ...extra });
  const statutDe = async (id) => (await prisma.intervention.findUniqueOrThrow({ where: { id }, select: { statut: true } })).statut;
  const demarrer = async (id) => { if (await statutDe(id) === 'A_PLANIFIER') await statut(id, 'PLANIFIEE'); await statut(id, 'EN_COURS'); };
  const compteRendu = (id, contenu, compte = SA) => api(compte, 'POST', `/api/interventions/${id}/rapports`, { contenu, cleEnvoi: randomUUID() }, 201);
  const TRACE = { ratio: 2, traits: [[[0.1, 0.6], [0.25, 0.3], [0.4, 0.7], [0.6, 0.35]]] };

  const affecteeTech = await creerIntervention('TEST Intervention affectée au technicien', { chantierId: chantiers['chantier-tech-branche-resp'] });
  await placer(affecteeTech.id, aujourdhui, ficheTech.id);
  await demarrer(affecteeTech.id);
  const heuresTech = await api('TECH', 'POST', `/api/interventions/${affecteeTech.id}/couts/heures`, { date: aujourdhui, nbrHeures: 1.5 }, 201);
  const materielAffectee = await api(SA, 'POST', `/api/interventions/${affecteeTech.id}/couts/achats`, { date: aujourdhui, montantHT: 30, description: 'TEST Matériel SAV', fournisseurId: fournisseur.id }, 201);
  const rapportNonSigne = await compteRendu(affecteeTech.id, 'TEST Compte rendu non signé.', 'TECH');

  const sansChantierBranche = await creerIntervention('TEST Curative sans chantier de la branche');
  await placer(sansChantierBranche.id, demain, ficheTech.id);

  const creeeCt = await creerIntervention('TEST Intervention créée par le conducteur', {}, 'CT');

  // #167 (T1) : curative créée par CT-BRANCHE, compte de données que l'aide `api` des fichiers ne joue pas : par sa propre
  // session (POST /api/interventions, encadrement SAV), à l'adresse de l'application chargée (outils.mjs). Son matériel est
  // saisi par le super administrateur (encadrement) : son montant HT est au journal SAV de la curative.
  const parCtBranche = await appeler(adresseDeLApplication(), 'POST', '/api/interventions', { jeton: donnees.CT_BRANCHE.jeton, corps: { clientId: clientActif.id, titre: 'TEST Curative créée par le conducteur de la branche' } });
  assert.equal(parCtBranche.status, 201, `POST /api/interventions (CT-BRANCHE) : ${parCtBranche.status} ${JSON.stringify(parCtBranche.body)?.slice(0, 400)}`);
  const creeeCtBranche = parCtBranche.body;
  await api(SA, 'POST', `/api/interventions/${creeeCtBranche.id}/couts/achats`, { date: aujourdhui, montantHT: 40, description: 'TEST Matériel SAV de la curative de la branche', fournisseurId: fournisseur.id }, 201);

  const chantierCt = await creerIntervention('TEST Intervention du chantier du conducteur', { chantierId: chantiers['chantier-ct'] });
  const projection = await placer(chantierCt.id, demain, ficheLibre.id);
  const materielChantierCt = await api(SA, 'POST', `/api/interventions/${chantierCt.id}/couts/achats`, { date: aujourdhui, montantHT: 20, description: 'TEST Matériel SAV du chantier du conducteur', fournisseurId: fournisseur.id }, 201);

  const termineeSignee = await creerIntervention('TEST Intervention terminée et signée', { chantierId: chantiers['chantier-ct'] });
  await placer(termineeSignee.id, hier, ficheTech.id);
  await demarrer(termineeSignee.id);
  const rapportSigne = await compteRendu(termineeSignee.id, 'TEST Compte rendu signé.', 'TECH');
  await api(SA, 'POST', `/api/interventions/rapports/${rapportSigne.id}/signature`, { signataire: 'TEST Client signataire', confirme: true, trace: TRACE }, 201);
  await statut(termineeSignee.id, 'TERMINEE');

  const termineeMotif = await creerIntervention('TEST Intervention terminée sans signature');
  await placer(termineeMotif.id, hier, ficheTech.id);
  await demarrer(termineeMotif.id);
  const rapportMotif = await compteRendu(termineeMotif.id, 'TEST Compte rendu sans signature.', 'TECH');
  await statut(termineeMotif.id, 'TERMINEE', { motifSansSignature: 'CLIENT_ABSENT' });

  const annulee = await creerIntervention('TEST Intervention annulée');
  await placer(annulee.id, demain, ficheTech.id);
  await statut(annulee.id, 'ANNULEE', { motif: 'TEST annulation de l’intervention' });

  const autre = await creerIntervention('TEST Intervention hors de tout périmètre');

  // Interventions d'une affaire annulée (lot « Intervention d'une affaire annulée ») : ajoutées à chantier-annule pendant
  // qu'il est en cours, affectées à TECH et placées aujourd'hui ; l'en cours reçoit les heures du technicien, le matériel
  // de l'administration et un compte rendu. Puis chantier-annule est annulé avec son devis (motif obligatoire ; refusée si
  // le chantier porte des heures ou des achats : il n'en porte aucun ; les coûts d'une intervention ajoutée ensuite au
  // chantier, hors de sa marge, ne la bloquent pas), ce qui les laisse dans leur état (lot 4).
  const affaireAnnulee = await creerIntervention('TEST Intervention planifiée d’une affaire annulée', { chantierId: chantiers['chantier-annule'] });
  const projectionAffaireAnnulee = await placer(affaireAnnulee.id, aujourdhui, ficheTech.id);
  const affaireAnnuleeEnCours = await creerIntervention('TEST Intervention en cours d’une affaire annulée', { chantierId: chantiers['chantier-annule'] });
  await placer(affaireAnnuleeEnCours.id, aujourdhui, ficheTech.id);
  await demarrer(affaireAnnuleeEnCours.id);
  const heuresAffaireAnnulee = await api('TECH', 'POST', `/api/interventions/${affaireAnnuleeEnCours.id}/couts/heures`, { date: aujourdhui, nbrHeures: 1.25 }, 201);
  const materielAffaireAnnulee = await api(SA, 'POST', `/api/interventions/${affaireAnnuleeEnCours.id}/couts/achats`, { date: aujourdhui, montantHT: 15, description: 'TEST Matériel SAV d’une affaire annulée', fournisseurId: fournisseur.id }, 201);
  const rapportAffaireAnnulee = await compteRendu(affaireAnnuleeEnCours.id, 'TEST Compte rendu d’une affaire annulée.', 'TECH');
  await api(SA, 'POST', `/api/devis/${devisDuChantier['chantier-annule'].id}/annulation`, { motif: 'TEST annulation pour la matrice' });

  // Contrat et sa visite.
  const contrat = await api(SA, 'POST', '/api/contrats-maintenance', { clientId: clientActif.id, titre: 'TEST Contrat matrice', periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: ilYADeuxMois }, 201);
  const visite = await api(SA, 'POST', `/api/contrats-maintenance/${contrat.id}/generer-intervention`, {}, 201);
  fixer('contrat', 'contrat-actif', { id: contrat.id });
  // Contrat récurrent (lot (k), K-1a-1) : abonnement actif de client-actif, mensuel, à échoir, engagé 12 mois sans
  // reconduction tacite, sans contrat de maintenance rattaché. Lot K-1a-2 : créé avec une ligne de prix, close ensuite
  // (dernier jour couvert : hier) ; un second contrat de client-actif porte une ligne ouverte. Lot K-3a-1 : préavis et régime du
  // client (une entreprise) exigés à la création.
  const contratRecurrent = await api(SA, 'POST', '/api/contrats-recurrents', {
    clientId: clientActif.id, type: 'ABONNEMENT', libelle: 'TEST Abonnement matrice', dateDebut: ilYAUnMois,
    periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: false, preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation: 'TEST Ligne close matrice', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 25, periodePrix: 'MOIS', tauxTva: 20, dateDebut: ilYAUnMois }],
  }, 201);
  const ligneClose = contratRecurrent.lignes[0];
  await api(SA, 'POST', `/api/contrats-recurrents/${contratRecurrent.id}/lignes/${ligneClose.id}/cloture`, { dateFin: hier, motif: 'TEST clôture de la ligne de la matrice' });
  // Facture d'une échéance (K-1b-1) : le début de la première période de l'échéancier, dont la date de facturation prévue
  // (à échoir : son début, il y a un mois) est passée ; l'aperçu de cette échéance rend donc ses montants.
  const echeancierRecurrent = await api(SA, 'GET', `/api/contrats-recurrents/${contratRecurrent.id}/echeancier`);
  assert.ok(echeancierRecurrent.periodes[0]?.dateFacturationPrevue <= aujourdhui.split('-').reverse().join('-'), 'première échéance de contrat-recurrent-actif à facturer');
  fixer('contrat-recurrent', 'contrat-recurrent-actif', { id: contratRecurrent.id, periodeDebut: echeancierRecurrent.periodes[0].debut });
  const contratALigne = await api(SA, 'POST', '/api/contrats-recurrents', {
    clientId: clientActif.id, type: 'ABONNEMENT', libelle: 'TEST Abonnement à ligne matrice', dateDebut: ilYAUnMois,
    periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 1, regimeConsommateur: false,
    // Correctif des montants (ordre de Nelson du 05-12-2026 : « Le choix « par an » disparaît pour les abonnements. ») : la
    // ligne ouverte de cet abonnement passe de « par an » à « par mois » (une ligne « par an » d'abonnement est refusée, 400).
    lignes: [{ designation: 'TEST Ligne ouverte matrice', nature: 'ARTICLE', quantite: 2, prixUnitaireHt: 12.5, periodePrix: 'MOIS', tauxTva: 10, unite: 'licence', dateDebut: ilYAUnMois }],
  }, 201);
  const ligneOuverte = contratALigne.lignes[0];
  fixer('ligne-contrat-recurrent', 'ligne-contrat-recurrent-ouverte', { id: contratALigne.id, ligneId: ligneOuverte.id });
  fixer('ligne-contrat-recurrent', 'ligne-contrat-recurrent-close', { id: contratRecurrent.id, ligneId: ligneClose.id });
  fixer('ligne-contrat-recurrent', 'ligne-autre-contrat-recurrent', { id: contratRecurrent.id, ligneId: ligneOuverte.id });

  for (const [nom, intervention] of [
    ['intervention-affectee-tech', affecteeTech], ['curative-sans-chantier-branche', sansChantierBranche], ['intervention-creee-ct', creeeCt],
    ['curative-creee-ct-branche', creeeCtBranche],
    ['intervention-chantier-ct', chantierCt], ['intervention-terminee-signee', termineeSignee], ['intervention-terminee-motif', termineeMotif],
    ['intervention-annulee', annulee], ['intervention-autre', autre], ['visite-contrat', visite],
    ['intervention-affaire-annulee', affaireAnnulee], ['intervention-affaire-annulee-en-cours', affaireAnnuleeEnCours],
  ]) fixer('intervention', nom, { id: intervention.id });
  fixer('compte-rendu', 'rapport-affaire-annulee', { id: rapportAffaireAnnulee.id });
  fixer('cout-sav', 'heures-tech-intervention-affaire-annulee', { id: affaireAnnuleeEnCours.id, coutId: heuresAffaireAnnulee.id });
  fixer('cout-sav', 'materiel-intervention-affaire-annulee', { id: affaireAnnuleeEnCours.id, coutId: materielAffaireAnnulee.id, type: 'achats' });
  fixer('compte-rendu', 'rapport-non-signe', { id: rapportNonSigne.id });
  fixer('compte-rendu', 'rapport-signe', { id: rapportSigne.id });
  fixer('compte-rendu', 'rapport-cloture-motif', { id: rapportMotif.id });
  fixer('cout-sav', 'heures-tech-intervention-affectee', { id: affecteeTech.id, coutId: heuresTech.id });
  fixer('cout-sav', 'heures-tech-sous-intervention-autre', { id: autre.id, coutId: heuresTech.id });
  fixer('cout-sav', 'materiel-intervention-chantier-ct', { id: chantierCt.id, coutId: materielChantierCt.id, type: 'achats' });
  fixer('cout-sav', 'materiel-intervention-affectee', { id: affecteeTech.id, coutId: materielAffectee.id, type: 'achats' });

  // Planning : type, événement libre, affectation de chantier ; la projection vient du placement ci-dessus.
  const type = await api(SA, 'POST', '/api/planning/types', { nom: 'TEST Type matrice', couleur: '#123456' }, 201);
  const evenement = await api(SA, 'POST', '/api/planning/events', { categorie: 'EVENEMENT', typeEventId: type.id, dateDebut: aujourdhui, intervenantIds: [ficheLibre.id] }, 201);
  const affectationChantier = await api(SA, 'POST', '/api/planning/events', { categorie: 'CHANTIER', chantierId: chantiers['chantier-ct'], dateDebut: aujourdhui, intervenantIds: [ficheLibre.id] }, 201);
  const projectionId = projection?.id ?? (await prisma.planningEvent.findFirstOrThrow({ where: { interventionId: chantierCt.id }, select: { id: true } })).id;
  fixer('type-planning', 'type-planning', { id: type.id });
  fixer('affectation', 'affectation-evenement', { id: evenement.id });
  fixer('affectation', 'affectation-chantier-ct', { id: affectationChantier.id });
  fixer('affectation', 'projection-intervention-chantier-ct', { id: projectionId });
  fixer('affectation', 'projection-intervention-affaire-annulee', { id: projectionAffaireAnnulee?.id ?? (await prisma.planningEvent.findFirstOrThrow({ where: { interventionId: affaireAnnulee.id }, select: { id: true } })).id });
  // Lien public du planning, publié (table à part du cadrage §2.1).
  const partage = await api(SA, 'POST', '/api/planning/share', {});

  // Factures : brouillon ; émise et réglée en partie ; émise puis portant un avoir émis.
  const brouillonFacture = (motif, prix) => api(SA, 'POST', '/api/factures', {
    clientId: clientActif.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: aujourdhui, dateEcheance: aujourdhui,
    lignes: [{ designation: `TEST ${motif}`, quantite: 1, prixUnitaireHt: prix, tauxTva: 20 }],
  }, 201);
  const factureBrouillon = await brouillonFacture('TEST facture brouillon matrice', 10);
  const factureEmise = await api(SA, 'POST', `/api/factures/${(await brouillonFacture('TEST facture émise matrice', 100)).id}/emettre`, {});
  const reglement = await api(SA, 'POST', '/api/reglements', { clientId: clientActif.id, dateReglement: aujourdhui, montant: 50, moyen: 'VIREMENT', affectations: [{ factureId: factureEmise.id, montant: 50 }] }, 201);
  const factureAvoir = await api(SA, 'POST', `/api/factures/${(await brouillonFacture('TEST facture avoir matrice', 80)).id}/emettre`, {});
  const avoir = await api(SA, 'POST', `/api/factures/${factureAvoir.id}/avoirs`, { lignes: [{ designation: 'TEST avoir matrice', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }] }, 201);
  const avoirId = avoir.avoir?.id ?? avoir.id;
  fixer('facture', 'facture-brouillon', { id: factureBrouillon.id });
  fixer('facture', 'facture-emise', { id: factureEmise.id });
  fixer('facture', 'avoir-emis', { id: avoirId });
  fixer('reglement', 'reglement', { id: reglement.id ?? reglement.reglement?.id });
  // AT-3 : pièces de l'assistante technique, créées par sa session (POST /api/factures, type ASSISTANTE_TECHNIQUE posé et figé) :
  // un brouillon ; une facture qu'elle émet, réglée en partie par l'administration ; une facture qu'elle crée et que
  // l'administration émet (réponse 1 du 09-11-2026), qui reçoit un avoir de l'administration. Montants HT distincts de ceux des
  // pièces de l'administration (10, 100, 80).
  const brouillonAt = (motif, prix) => api('AT', 'POST', '/api/factures', {
    clientId: clientActif.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: aujourdhui, dateEcheance: aujourdhui,
    lignes: [{ designation: `TEST ${motif}`, quantite: 1, prixUnitaireHt: prix, tauxTva: 20 }],
  }, 201);
  const factureAtBrouillon = await brouillonAt('TEST facture brouillon de l’assistante matrice', 15);
  const factureAtEmise = await api('AT', 'POST', `/api/factures/${(await brouillonAt('TEST facture émise de l’assistante matrice', 150)).id}/emettre`, {});
  await api(SA, 'POST', '/api/reglements', { clientId: clientActif.id, dateReglement: aujourdhui, montant: 60, moyen: 'VIREMENT', affectations: [{ factureId: factureAtEmise.id, montant: 60 }] }, 201);
  const factureAtAvoir = await api(SA, 'POST', `/api/factures/${(await brouillonAt('TEST facture avoir de l’assistante matrice', 90)).id}/emettre`, {});
  const avoirAt = await api(SA, 'POST', `/api/factures/${factureAtAvoir.id}/avoirs`, { lignes: [{ designation: 'TEST avoir de l’assistante matrice', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 15, tauxTva: 20 }] }, 201);
  fixer('facture', 'facture-at-brouillon', { id: factureAtBrouillon.id });
  fixer('facture', 'facture-at-emise', { id: factureAtEmise.id });
  fixer('facture', 'avoir-facture-at', { id: avoirAt.avoir?.id ?? avoirAt.id });
  // Lot K-2d : transmissions notées hors d'Iris, pour que la matrice des données enregistre les clés d'une transmission et de son
  // annulation (sans l'identifiant de l'auteur). Une transmission annulée et une en vigueur sur la facture émise de
  // l'administration ; une en vigueur, notée par l'assistante, sur la sienne. Canal : la plateforme agréée, qui ne déclenche
  // jamais l'avertissement ; date : le jour de la société, jour d'émission des deux pièces.
  const transmissionAnnulee = await api(SA, 'POST', `/api/factures/${factureEmise.id}/transmissions`, { canal: 'PLATEFORME_AGREEE', dateTransmission: aujourdhui }, 201);
  await api(SA, 'POST', `/api/factures/${factureEmise.id}/transmissions/${transmissionAnnulee.id}/annulation`, { motif: 'TEST transmission saisie par erreur (matrice)' });
  await api(SA, 'POST', `/api/factures/${factureEmise.id}/transmissions`, { canal: 'PLATEFORME_AGREEE', dateTransmission: aujourdhui }, 201);
  await api('AT', 'POST', `/api/factures/${factureAtEmise.id}/transmissions`, { canal: 'PLATEFORME_AGREEE', dateTransmission: aujourdhui }, 201);
  // Lot FE-2b-1 : lignes des pièces (couple pièce et ligne) ; un cas de TVA à 0 % et une correspondance d'unité, posés en base
  // (les deux listes sont vides à l'installation ; aucune entrée au journal d'administration, que les lectures du journal ne
  // voient donc pas). La version du cas (updatedAt) sert au corps valide de sa modification.
  const ligneDe = async (factureId) => (await prisma.factureLigne.findFirstOrThrow({ where: { factureId }, orderBy: { ordre: 'asc' }, select: { id: true } })).id;
  fixer('ligne-facture', 'ligne-facture-brouillon', { id: factureBrouillon.id, ligneId: await ligneDe(factureBrouillon.id) });
  fixer('ligne-facture', 'ligne-facture-emise', { id: factureEmise.id, ligneId: await ligneDe(factureEmise.id) });
  fixer('ligne-facture', 'ligne-facture-at-brouillon', { id: factureAtBrouillon.id, ligneId: await ligneDe(factureAtBrouillon.id) });
  fixer('ligne-facture', 'ligne-autre-facture', { id: factureBrouillon.id, ligneId: await ligneDe(factureAtBrouillon.id) });
  const casTvaZero = await prisma.casTvaZero.create({ data: {
    libelle: 'TEST Cas AE matrice', tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: 'TEST Motif d’autoliquidation de la matrice', tvaMention: 'TEST Autoliquidation : mention de la matrice',
  }, select: { id: true, updatedAt: true } });
  fixer('cas-tva-zero', 'cas-tva-zero-actif', { id: casTvaZero.id, version: casTvaZero.updatedAt.toISOString() });
  const correspondance = await prisma.correspondanceUnite.create({ data: { unite: 'TEST heure matrice', uniteCode: 'HUR' }, select: { id: true } });
  fixer('correspondance-unite', 'correspondance-unite', { id: correspondance.id });
  // Lot K-6a : financeur posé en base sur la fiche de client-desactive, encore active ici (désactivée plus bas, en dernier).
  const financeur = await prisma.financeur.create({ data: { clientId: clientDesactive.id }, select: { id: true } });
  fixer('financeur', 'financeur-actif', { id: financeur.id });

  // Lot J-2a : module Astreintes activé, relève lundi 08:00, roulement et trois astreintes, en base (voir la famille astreinte).
  // Instants à l'heure près, comptés depuis l'instant du jeu : la finie s'achève deux jours avant lui, la publiée court de deux
  // jours avant à un jour après, la proposée la suit d'un jour.
  await prisma.parametres.upsert({ where: { id: 'singleton' }, update: { astreintesActives: true, releveAstreinteJour: 1, releveAstreinteHeure: '08:00' }, create: { id: 'singleton', astreintesActives: true, releveAstreinteJour: 1, releveAstreinteHeure: '08:00' } });
  await prisma.astreinteRoulement.createMany({ data: [{ intervenantId: ficheTech.id, rang: 1 }, { intervenantId: ficheLibre.id, rang: 2 }] });
  const heurePleine = new Date(Math.floor(instantDuJeu.getTime() / 3_600_000) * 3_600_000);
  const jours = (n) => new Date(heurePleine.getTime() + n * 86_400_000);
  const poserAstreinte = (debut, fin, intervenantId, publiee) => prisma.astreinte.create({ data: { debut, fin, intervenantId, publiee }, select: { id: true } });
  fixer('astreinte', 'astreinte-finie', { id: (await poserAstreinte(jours(-9), jours(-2), ficheLibre.id, true)).id });
  fixer('astreinte', 'astreinte-publiee-tech', { id: (await poserAstreinte(jours(-2), jours(1), ficheTech.id, true)).id });
  fixer('astreinte', 'astreinte-proposee', { id: (await poserAstreinte(jours(1), jours(2), ficheLibre.id, false)).id });

  // Lot (i), sous-lot I-1a : plan commercial posé en base (voir la famille plan-commercial), sans entrée au journal
  // d'administration. Dates d'effet comptées en jours du calendrier depuis le jour du jeu, au fuseau de la société (colonnes DATE,
  // lues par Prisma à minuit UTC).
  // Sous-lot I-2a-1 (réponse de Nelson du 27-12-2026 à Q-I-15, « Non, au plus tôt le lendemain » ; cadrage d'I-2a sur #1080) : les
  // déclencheurs refusent désormais une date d'effet du jour. La version et l'attribution du jour du jeu figurent des éléments
  // enregistrés avant le lot, qui restent (règle 4 de la méthode) : elles sont écrites déclencheurs de garde éteints, dans la seule
  // transaction qui les pose (ALTER TABLE … DISABLE TRIGGER puis ENABLE TRIGGER avant la validation : une autre connexion ne voit
  // jamais la garde éteinte). Le rôle propriétaire des tables le peut sans autre droit, alors que session_replication_role
  // exigerait le super-utilisateur, que les fichiers de la matrice des données ne demandent pas. Les éléments à venir passent par
  // les gardes, allumées.
  const jourDuJeu = (jours) => {
    const [jour, mois, annee] = jourSociete(jours, SOCIETE.fuseauHoraire, instantDuJeu).split('-');
    return new Date(`${annee}-${mois}-${jour}T00:00:00.000Z`);
  };
  const planCommercial = await prisma.planCommercial.create({ data: { nom: 'TEST Plan commercial matrice', createdById: comptes.SA.id }, select: { id: true } });
  const versionPlan = (client, jours) => client.versionPlanCommercial.create({
    data: { planId: planCommercial.id, dateEffet: jourDuJeu(jours), baremeStandard: [{ plafond: null, taux: 5 }], baremeReduit: [], objectifCaMensuel: 1000, createdById: comptes.SA.id },
    select: { id: true },
  });
  const attributionPlan = (client, planId, jours) => client.attributionPlanCommercial.create({
    data: { commercialId: comptes['AD-COM'].id, planId, dateEffet: jourDuJeu(jours), createdById: comptes.SA.id }, select: { id: true },
  });
  const [versionDuJour, attributionDuJour] = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('ALTER TABLE "VersionPlanCommercial" DISABLE TRIGGER "VersionPlanCommercial_garde"');
    await tx.$executeRawUnsafe('ALTER TABLE "AttributionPlanCommercial" DISABLE TRIGGER "AttributionPlanCommercial_garde"');
    const version = await versionPlan(tx, 0);
    const attribution = await attributionPlan(tx, planCommercial.id, 0);
    await tx.$executeRawUnsafe('ALTER TABLE "VersionPlanCommercial" ENABLE TRIGGER "VersionPlanCommercial_garde"');
    await tx.$executeRawUnsafe('ALTER TABLE "AttributionPlanCommercial" ENABLE TRIGGER "AttributionPlanCommercial_garde"');
    return [version, attribution];
  });
  const versionAVenir = await versionPlan(prisma, 5);
  fixer('plan-commercial', 'plan-commercial', { id: planCommercial.id });
  fixer('version-plan-commercial', 'version-plan-du-jour', { id: planCommercial.id, versionId: versionDuJour.id });
  fixer('version-plan-commercial', 'version-plan-a-venir', { id: planCommercial.id, versionId: versionAVenir.id });
  fixer('attribution-plan-commercial', 'attribution-plan-du-jour', { id: attributionDuJour.id });
  fixer('attribution-plan-commercial', 'attribution-plan-a-venir', { id: (await attributionPlan(prisma, null, 3)).id });
  // Sous-lot I-2b-2a : régularisation d'AD-COM, posée en base (noms copiés comme le ferait la saisie), datée de la veille du jeu.
  const comptesRegularisation = await prisma.user.findMany({ where: { id: { in: [comptes['AD-COM'].id, comptes.SA.id] } }, select: { id: true, name: true } });
  const nomDe = (id) => comptesRegularisation.find((c) => c.id === id).name;
  const regularisation = await prisma.regularisationCommission.create({
    data: {
      commercialId: comptes['AD-COM'].id, commercialNom: nomDe(comptes['AD-COM'].id), montant: '10.00', motif: 'TEST régularisation du jeu de la matrice',
      jour: jourDuJeu(-1), auteurId: comptes.SA.id, auteurNom: nomDe(comptes.SA.id),
    },
    select: { id: true },
  });
  fixer('regularisation-commission', 'regularisation-ad-com', { id: regularisation.id });

  // Clé d'intégration active.
  const cle = await api(SA, 'POST', '/api/admin/api-keys', { nom: 'TEST Clé matrice', scopes: ['clients:read'] }, 201);
  fixer('cle', 'cle-active', { id: cle.key.id });

  // Comptes en cible.
  fixer('compte', 'compte-superadmin', { id: comptes.SA.id });
  fixer('compte', 'compte-administrateur', { id: comptes.AD.id });
  fixer('compte', 'compte-commercial', { id: comptes.COM.id });
  fixer('compte', 'compte-technicien', { id: comptes.TECH.id });
  fixer('compte', 'compte-systeme', { id: '00000000-0000-4000-8000-000000000001' });

  // Cibles « inexistant » : un identifiant absent, couplé à un vrai client ou à une vraie intervention pour les
  // routes à deux paramètres (le second paramètre seul est absent).
  for (const [famille, { cibles }] of Object.entries(FAMILLES)) {
    for (const c of cibles) if (c.nom === INEXISTANT) {
      if (['contact', 'site', 'equipement'].includes(famille)) fixer(famille, INEXISTANT, { clientId: clientActif.id, id: ID_INEXISTANT });
      else if (famille === 'cout-sav') fixer(famille, INEXISTANT, { id: affecteeTech.id, coutId: ID_INEXISTANT });
      else if (famille === 'ligne-contrat-recurrent') fixer(famille, INEXISTANT, { id: contratRecurrent.id, ligneId: ID_INEXISTANT });
      else if (famille === 'ligne-facture') fixer(famille, INEXISTANT, { id: factureBrouillon.id, ligneId: ID_INEXISTANT });
      else if (famille === 'version-plan-commercial') fixer(famille, INEXISTANT, { id: planCommercial.id, versionId: ID_INEXISTANT });
      else fixer(famille, INEXISTANT, { id: ID_INEXISTANT });
    }
  }

  // Désactivation du client en dernier : ses contact, site et équipement ont été créés avant.
  await api(SA, 'DELETE', `/api/clients/${clientDesactive.id}`, {});
  // Lot C-b : gel en cas de litige du client désactivé (B7), posé par la route du super administrateur, après la désactivation.
  const gel = await api(SA, 'POST', '/api/journal-administration/gels-conservation', { clientId: clientDesactive.id, motif: 'TEST Litige du jeu de données de la matrice' }, 201);
  fixer('gel-conservation', 'gel-client-desactive', { id: gel.gel.id });

  // Chaque cible de chaque famille a ses identifiants.
  for (const [famille, { cibles }] of Object.entries(FAMILLES)) for (const c of cibles) assert.ok(c.ids?.id, `cible sans identifiant : ${famille} / ${c.nom}`);

  await verifierFaits({ prisma, comptes, donnees, ids: (famille, nom) => cibleDe(famille, nom).ids, intervenants: { ficheTech: ficheTech.id, ficheLibre: ficheLibre.id } });
  return { partage, clientActif, clientDesactive, instantDuJeu };
}

// Les faits qui portent les relations de la table, relus en base : une table qui ne dirait plus le vrai fait échouer
// la construction.
async function verifierFaits({ prisma, comptes, donnees, ids, intervenants }) {
  const chantier = async (nom) => prisma.chantier.findUniqueOrThrow({ where: { id: ids('chantier', nom).id }, select: { responsableId: true, commercialId: true, statut: true } });
  const attendus = {
    'chantier-ct': [comptes.CT.id, null, 'EN_COURS'],
    'chantier-ct-branche-resp': [donnees.CT_BRANCHE.id, null, 'EN_COURS'],
    'chantier-tech-branche-resp': [comptes.TECH.id, null, 'EN_COURS'],
    'chantier-resp': [comptes.RESP.id, null, 'EN_COURS'],
    'chantier-com': [donnees.CT_TIERS.id, comptes.COM.id, 'EN_COURS'],
    'chantier-com-titulaire': [comptes.COM.id, null, 'EN_COURS'],
    'chantier-ad': [comptes.AD.id, comptes['AD-COM'].id, 'EN_COURS'],
    'chantier-dir': [comptes.DIR.id, null, 'EN_COURS'],
    'chantier-dc': [comptes.DC.id, null, 'EN_COURS'],
    'chantier-ac': [comptes.AC.id, null, 'EN_COURS'],
    'chantier-cpt': [comptes.CPT.id, null, 'EN_COURS'],
    'chantier-autre': [donnees.CT_TIERS.id, null, 'EN_COURS'],
    'chantier-termine': [comptes.CT.id, null, 'TERMINE'],
    'chantier-annule': [comptes.CT.id, null, 'ANNULE'],
  };
  for (const [nom, [responsableId, commercialId, statut]] of Object.entries(attendus)) {
    assert.deepEqual(await chantier(nom), { responsableId, commercialId, statut }, `faits de ${nom}`);
  }
  const branche = await prisma.user.findMany({ where: { responsableHierarchiqueId: comptes.RESP.id }, select: { id: true } });
  assert.deepEqual(branche.map((u) => u.id).sort(), [comptes.TECH.id, donnees.CT_BRANCHE.id].sort(), 'branche de RESP');
  assert.equal(await prisma.user.count({ where: { responsableHierarchiqueId: comptes['RESP-SANS-BRANCHE'].id } }), 0, 'RESP-SANS-BRANCHE sans branche');
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: comptes.CT.id } })).responsableHierarchiqueId, comptes['CT-N1'].id, 'CT rattaché à CT-N1');
  assert.equal((await prisma.intervenant.findUniqueOrThrow({ where: { id: intervenants.ficheTech } })).userId, comptes.TECH.id, 'fiche du technicien reliée');
  assert.equal(await prisma.intervenant.count({ where: { userId: comptes['TECH-SANS-FICHE'].id } }), 0, 'TECH-SANS-FICHE sans fiche');
  // Lot K-6a : financeur-actif, actif, sans contrat, sur la fiche de client-desactive, désactivée ; seul financeur du jeu.
  const financeur = await prisma.financeur.findUniqueOrThrow({ where: { id: ids('financeur', 'financeur-actif').id }, select: { actif: true, clientId: true, client: { select: { actif: true } }, _count: { select: { contratsRecurrents: true } } } });
  assert.deepEqual(financeur, { actif: true, clientId: ids('client', 'client-desactive').id, client: { actif: false }, _count: { contratsRecurrents: 0 } }, 'faits de financeur-actif');
  assert.equal(await prisma.financeur.count(), 1, 'un seul financeur dans le jeu');
  // Lot J-2a : module activé, relève réglée, roulement de deux fiches, trois astreintes (finie, en cours, à venir) ; la seule de
  // fiche-tech est publiée et en cours.
  const reglage = await prisma.parametres.findUniqueOrThrow({ where: { id: 'singleton' }, select: { astreintesActives: true, releveAstreinteJour: true, releveAstreinteHeure: true } });
  assert.deepEqual(reglage, { astreintesActives: true, releveAstreinteJour: 1, releveAstreinteHeure: '08:00' }, 'module Astreintes et relève');
  assert.deepEqual((await prisma.astreinteRoulement.findMany({ orderBy: { rang: 'asc' }, select: { intervenantId: true } })).map((l) => l.intervenantId), [intervenants.ficheTech, intervenants.ficheLibre], 'liste du roulement');
  const maintenant = new Date();
  const astreinte = (nom) => prisma.astreinte.findUniqueOrThrow({ where: { id: ids('astreinte', nom).id }, select: { debut: true, fin: true, publiee: true, intervenantId: true } });
  const faitsAstreinte = (a) => [a.intervenantId, a.publiee, a.fin <= maintenant ? 'finie' : a.debut <= maintenant ? 'en cours' : 'à venir'];
  assert.deepEqual(faitsAstreinte(await astreinte('astreinte-finie')), [intervenants.ficheLibre, true, 'finie'], 'faits de astreinte-finie');
  assert.deepEqual(faitsAstreinte(await astreinte('astreinte-publiee-tech')), [intervenants.ficheTech, true, 'en cours'], 'faits de astreinte-publiee-tech');
  assert.deepEqual(faitsAstreinte(await astreinte('astreinte-proposee')), [intervenants.ficheLibre, false, 'à venir'], 'faits de astreinte-proposee');
  assert.equal(await prisma.astreinte.count(), 3, 'trois astreintes dans le jeu');
  const intervention = async (nom) => prisma.intervention.findUniqueOrThrow({
    where: { id: ids('intervention', nom).id },
    select: { statut: true, chantierId: true, createdById: true, contratMaintenanceId: true, affectations: { select: { intervenantId: true } } },
  });
  const faitsIntervention = {
    'intervention-affectee-tech': ['EN_COURS', ids('chantier', 'chantier-tech-branche-resp').id, [intervenants.ficheTech]],
    'curative-sans-chantier-branche': ['PLANIFIEE', null, [intervenants.ficheTech]],
    'intervention-creee-ct': ['A_PLANIFIER', null, []],
    'curative-creee-ct-branche': ['A_PLANIFIER', null, []],
    'intervention-chantier-ct': ['PLANIFIEE', ids('chantier', 'chantier-ct').id, [intervenants.ficheLibre]],
    'intervention-terminee-signee': ['TERMINEE', ids('chantier', 'chantier-ct').id, [intervenants.ficheTech]],
    'intervention-terminee-motif': ['TERMINEE', null, [intervenants.ficheTech]],
    'intervention-annulee': ['ANNULEE', null, []],
    'intervention-autre': ['A_PLANIFIER', null, []],
    'intervention-affaire-annulee': ['PLANIFIEE', ids('chantier', 'chantier-annule').id, [intervenants.ficheTech]],
    'intervention-affaire-annulee-en-cours': ['EN_COURS', ids('chantier', 'chantier-annule').id, [intervenants.ficheTech]],
  };
  for (const [nom, [statut, chantierId, affectes]] of Object.entries(faitsIntervention)) {
    const lue = await intervention(nom);
    assert.deepEqual({ statut: lue.statut, chantierId: lue.chantierId, affectes: lue.affectations.map((a) => a.intervenantId).sort() }, { statut, chantierId, affectes: [...affectes].sort() }, `faits de ${nom}`);
  }
  assert.equal((await intervention('intervention-creee-ct')).createdById, comptes.CT.id, 'intervention-creee-ct créée par CT');
  // Lot « Intervention d'une affaire annulée » : la projection, le compte rendu non signé et les coûts vivants des deux
  // interventions de chantier-annule (annulé, vérifié plus haut), créées par l'administration (CT n'en est ni créateur
  // ni affecté : son seul lien, le titulaire du chantier, ne vaut plus une fois l'affaire annulée).
  for (const nom of ['intervention-affaire-annulee', 'intervention-affaire-annulee-en-cours']) {
    assert.equal((await intervention(nom)).createdById, comptes.SA.id, `${nom} créée par l’administration`);
  }
  assert.equal((await prisma.planningEvent.findUniqueOrThrow({ where: { id: ids('affectation', 'projection-intervention-affaire-annulee').id }, select: { interventionId: true } })).interventionId, ids('intervention', 'intervention-affaire-annulee').id, 'projection de intervention-affaire-annulee');
  const rapportAnnulee = await prisma.interventionRapport.findUniqueOrThrow({ where: { id: ids('compte-rendu', 'rapport-affaire-annulee').id }, select: { interventionId: true, signature: { select: { id: true } } } });
  assert.deepEqual([rapportAnnulee.interventionId, rapportAnnulee.signature], [ids('intervention', 'intervention-affaire-annulee-en-cours').id, null], 'rapport-affaire-annulee non signé, de l’intervention en cours');
  const enCoursAnnulee = ids('intervention', 'intervention-affaire-annulee-en-cours').id;
  assert.deepEqual([
    await prisma.coutInterventionHeure.count({ where: { id: ids('cout-sav', 'heures-tech-intervention-affaire-annulee').coutId, interventionId: enCoursAnnulee, archivedAt: null } }),
    await prisma.coutInterventionAchat.count({ where: { id: ids('cout-sav', 'materiel-intervention-affaire-annulee').coutId, interventionId: enCoursAnnulee, archivedAt: null } }),
  ], [1, 1], 'coûts vivants de intervention-affaire-annulee-en-cours');
  // #167 (T1) : créée par CT-BRANCHE, conducteur de la branche de RESP, sans contrat (le chantier nul est vérifié ci-dessus),
  // avec un seul achat de matériel non archivé.
  const creeeBranche = await intervention('curative-creee-ct-branche');
  assert.deepEqual([creeeBranche.createdById, creeeBranche.contratMaintenanceId], [donnees.CT_BRANCHE.id, null], 'curative-creee-ct-branche créée par CT-BRANCHE, sans contrat');
  assert.equal(await prisma.coutInterventionAchat.count({ where: { interventionId: ids('intervention', 'curative-creee-ct-branche').id, archivedAt: null } }), 1, 'matériel de curative-creee-ct-branche');
  const visite = await intervention('visite-contrat');
  assert.deepEqual({ statut: visite.statut, contrat: visite.contratMaintenanceId }, { statut: 'A_PLANIFIER', contrat: ids('contrat', 'contrat-actif').id }, 'faits de visite-contrat');
  const recurrent = await prisma.contratRecurrent.findUniqueOrThrow({ where: { id: ids('contrat-recurrent', 'contrat-recurrent-actif').id }, select: { statut: true, clientId: true, createdById: true, contratMaintenance: { select: { id: true } } } });
  assert.deepEqual(recurrent, { statut: 'ACTIF', clientId: ids('client', 'client-actif').id, createdById: comptes.SA.id, contratMaintenance: null }, 'faits de contrat-recurrent-actif');
  // Lignes de prix (lot K-1a-2) : contrat-recurrent-actif sans ligne ouverte (sa clôture reste jouée) ; la ligne close sous
  // lui ; la ligne ouverte sous le second contrat ; le couple incohérent, la ligne ouverte sous contrat-recurrent-actif.
  const idRecurrent = ids('contrat-recurrent', 'contrat-recurrent-actif').id;
  const ligneDe = (nom) => prisma.contratRecurrentLigne.findUniqueOrThrow({ where: { id: ids('ligne-contrat-recurrent', nom).ligneId }, select: { contratRecurrentId: true, dateFin: true } });
  const close = await ligneDe('ligne-contrat-recurrent-close');
  assert.ok(close.contratRecurrentId === idRecurrent && close.dateFin !== null, 'faits de ligne-contrat-recurrent-close');
  const ouverte = await ligneDe('ligne-contrat-recurrent-ouverte');
  assert.ok(ouverte.contratRecurrentId === ids('ligne-contrat-recurrent', 'ligne-contrat-recurrent-ouverte').id && ouverte.contratRecurrentId !== idRecurrent && ouverte.dateFin === null, 'faits de ligne-contrat-recurrent-ouverte');
  assert.deepEqual(ids('ligne-contrat-recurrent', 'ligne-autre-contrat-recurrent'), { id: idRecurrent, ligneId: ids('ligne-contrat-recurrent', 'ligne-contrat-recurrent-ouverte').ligneId }, 'faits de ligne-autre-contrat-recurrent');
  assert.equal(await prisma.contratRecurrentLigne.count({ where: { contratRecurrentId: idRecurrent, dateFin: null } }), 0, 'contrat-recurrent-actif sans ligne ouverte');
  const signature = await prisma.interventionSignature.count({ where: { rapportId: ids('compte-rendu', 'rapport-signe').id } });
  assert.equal(signature, 1, 'rapport-signe signé');
  assert.equal(await prisma.interventionSignature.count({ where: { rapportId: ids('compte-rendu', 'rapport-non-signe').id } }), 0, 'rapport-non-signe non signé');
  const client = await prisma.client.findUniqueOrThrow({ where: { id: ids('client', 'client-desactive').id }, select: { actif: true } });
  assert.equal(client.actif, false, 'client-desactive désactivé');
  // AT-3 : type du compte créateur de chaque pièce, figé (Facture.creeParType) ; statut, type et facture d'origine.
  const piece = async (nom) => prisma.facture.findUniqueOrThrow({ where: { id: ids('facture', nom).id }, select: { type: true, statut: true, creeParType: true, createdById: true, factureOrigine: { select: { creeParType: true } } } });
  const faitsPieces = {
    'facture-brouillon': ['FACTURE', 'BROUILLON', 'SUPERADMIN', comptes.SA.id, null],
    'facture-emise': ['FACTURE', 'EMISE', 'SUPERADMIN', comptes.SA.id, null],
    'avoir-emis': ['AVOIR', 'EMISE', 'SUPERADMIN', comptes.SA.id, 'SUPERADMIN'],
    'facture-at-brouillon': ['FACTURE', 'BROUILLON', 'ASSISTANTE_TECHNIQUE', comptes.AT.id, null],
    'facture-at-emise': ['FACTURE', 'EMISE', 'ASSISTANTE_TECHNIQUE', comptes.AT.id, null],
    'avoir-facture-at': ['AVOIR', 'EMISE', 'SUPERADMIN', comptes.SA.id, 'ASSISTANTE_TECHNIQUE'],
  };
  for (const [nom, attendu] of Object.entries(faitsPieces)) {
    const p = await piece(nom);
    assert.deepEqual([p.type, p.statut, p.creeParType, p.createdById, p.factureOrigine?.creeParType ?? null], attendu, `faits de ${nom}`);
  }
}
