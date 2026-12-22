// Lot (k), sous-lot K-2a : facturation automatique des contrats récurrents, côté serveur (conception de K-2a du 22-12-2026 ;
// cadrage et décisions : issue #980, corps et commentaire 7940746532). Écrans et parcours de bout en bout : sous-lot K-2b.
// K-2b (PR #984) change aussi le serveur : texte de l'alerte des factures non transmises le jour de leur émission (R-981-5 de
// l'avis de l'expert-comptable sur #981 ; TEXTES.alerteNonEnvoyees) et champ `repriseAutomatique` de chaque période due sans
// facture (N4 du contrôle avant fusion de #981 ; dernier test du fichier). Parcours des écrans :
// client/tests/e2e/contrats-recurrents-facturation-automatique.spec.ts.
//
// Lot K-2c (PR #986) : règles du passage. Réponses de Nelson du 22-12-2026 (issue #980, commentaire 7948021876), mot pour mot :
// 10:32:22 UTC, Q-981-1 « Quand émettre la facture d'une période prévue un week-end ou un jour férié ? » : « Le jour ouvré
// suivant » ; 10:32:11 UTC, Q-981-3 « Que faire quand une facture préparée par Iris porte un signal à vérifier ? » : « Ne pas
// l'émettre, la lister » ; 10:32:15 UTC, Q-981-4 « Combien de temps garder l'historique des passages de la facturation
// automatique ? » : « Dix ans, comme les factures ». Choix par défaut du corps de la PR, à confirmer : C1 (jours ouvrés réglables,
// du lundi au vendredi à l'installation), C2 (liste fermée de treize jours fériés), C3 (passage manuel refusé un jour non ouvré,
// passage automatique consigné sans facture), C4 (motif « Iris n’émet pas une facture dont le brouillon porte un signal ; à
// corriger : » suivi du texte du signal, texte de N-986-7 de l'avis de l'expert-comptable sur #986 ;
// le signal de la facture électronique compte même contrôle désactivé), C5 (passages gardés selon la règle (d) depuis leur
// début), C6 (calendrier lu par l'assistante technique dans l'état, modifié par l'administration seule). Client désactivé (N2
// de #985) : motif propre, `clientDesactive`, `repriseAutomatique` faux.
// Le fichier ne dépend jamais du jour où il tourne (la CI tourne aussi le week-end et les jours fériés) : `before` rend ouvrés
// les sept jours de la semaine et ne retient aucun jour férié ; un test qui éprouve un jour non ouvré retire de la liste le
// jour de la semaine en cause, puis la rétablit. La société et le client du banc sont complétés pour la facture électronique
// (SIREN, numéro de TVA et adresse de réception des statuts de la société, adresse électronique de facturation du client, code
// d'unité de « période ») : sans quoi chaque brouillon porterait un signal et K-2c refuserait chaque période (constaté sur la
// tête a8a1153 avant cette préparation). Les refus de l'émission (critère 8) passent par un client « Association », qui ne
// porte aucun signal ; un client « B2B France » y montre que le signal, lu avant l'émission, donne le motif. Les déclencheurs
// de la table des passages (K-2c) refusent la suppression d'un passage non échu : le test du minuteur ne supprime plus le
// passage du jour, il fige l'horloge du processus (`mock.timers`, `Date` seulement) à un jour passé rendu non ouvré. La purge à
// dix ans et le fuseau de la Martinique (B1 du contrôle) sont éprouvés par conservation-journaux.test.mjs, qui a des exercices.
//
// Décisions de Nelson du 22-12-2026 appliquées (cartes du cadrage, mot pour mot) :
//  - 07:06:41 UTC, « Que doit faire Iris à la date de facturation d'un contrat récurrent ? » : « Préparer et émettre » (Iris
//    crée et émet la facture, numérotée, sans relecture ; aucun brouillon laissé) ;
//  - 07:06:48 UTC, « Quand Iris doit-il préparer la facture d'une période ? » : « Le jour de la date prévue » ;
//  - 07:07:01 UTC, « Quelle date porte une facture préparée par Iris puis émise un autre jour ? » : « La date du jour de
//    l'émission » (ici : la facture est datée du jour du passage, où elle est créée et émise) ;
//  - 07:07:06 UTC, « Quels contrats Iris doit-il facturer automatiquement ? » : « Tous les contrats récurrents »
//    (abonnements et maintenances, un seul réglage, vide à l'installation) ;
//  - 07:07:11 UTC, « Que faire des périodes dues avant l'activation de la facturation automatique ? » : « Les lister, à
//    facturer à la main ».
// Choix par défaut de la conception, à confirmer : C1 (une période qui a porté une facture, de quelque statut que ce soit, ne
// se facture plus par Iris), C2 (échéance de paiement = jour du passage + délai de paiement des paramètres), C3 (facture
// complémentaire à la main), C4 (l'assistante technique voit, envoie et annule les factures émises par Iris), C5 (un refus
// ne crée rien et ne consomme aucun numéro), C6 (réglage par l'administration ; état et passage à la main, administration et
// assistante technique), V-K2-8 (passages purgés comme ceux de la génération des visites).
//
// Critères de la conception couverts, un test au moins chacun (titres en tête de chaque test) : 1 réglage vide ; 2 réglage
// booléen strict, journal, droits ; 3 facture créée et émise, montants de l'aperçu ; 4 période avant l'activation ; 5 brouillon
// abandonné, facture annulée par avoir ; 6 brouillon, facture émise, période en partie facturée ; 7 contrat annulé, client
// désactivé ; 8 refus à l'émission sans facture ni numéro ; 9 un passage automatique par jour, idempotence ; 10 augmentation
// posée avant la facture ; 11 droits ; 12 état ; 13 gardes en base ; 14 concurrence ; 15 purge. Plus : le jour de la date
// prévue (décision 2 : facturée le jour même, pas la veille ni d'avance), contraintes de la table des passages, erreur technique
// (échec, alerte), variable FACTURATION_AUTOMATIQUE. Réponses de Claude Code du 22-12-2026 sur les points ambigus, appliquées :
// (a) client désactivé, période refusée « Client introuvable. » ; (b) passage manuel au nom de son auteur, factures au nom du
// compte système ; (c) période facturée par un autre entre la lecture et le verrou : ignorée, ni facture ni refus ; (d) 201 rend
// { execution, etat } ; (e) date d'activation en ISO au journal d'administration, AAAA-MM-JJ dans GET et PUT /api/parametres ;
// (f) échéances figées au nom du compte système ; (g) textes du refus du réglage et des alertes relus dans le code.
//
// Montants (règle 2 de la méthode) : chaque attendu est recalculé par le témoin en décimal exact (BigInt, aides/
// facture-echeance.mjs, hors de l'application) et choisi pour qu'une autre lecture plausible donne un autre résultat ; le
// premier test vérifie que chaque lecture écartée, nommée en commentaire, donne bien un autre montant ou une autre date.
//
// Dates : tout se déduit du jour civil J de la société (Europe/Paris) : M0 est le premier jour du mois de J, M-1 celui du mois
// précédent ; les contrats commencent dans le passé, et la date d'activation passée est écrite directement en base
// (Parametres.facturationAutomatiqueDepuis), comme le permet la demande de rédaction. Chaque facture émise par ce fichier est
// datée de J : la chronologie de la numérotation n'est jamais en cause.
//
// Passages : un passage traite tous les contrats de la base. Chaque test annule à sa fin les contrats qu'il laisse avec une
// période refusée, pour que les compteurs des passages suivants restent exacts ; le passage automatique n'a lieu qu'une fois
// par jour civil (clé du jour unique) : il est joué par le test du critère 3, les autres tests lancent des passages manuels.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, par le banc d'aides/facture-echeance.mjs) ; sans
// TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, centimes, exact, fr, jourDe, jourSociete } from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-2a : facturation automatique des contrats récurrents (décisions de Nelson du 22-12-2026) — réglage, passage, factures émises par Iris, refus, état, droits, gardes en base, concurrence, purge';

// Compte système (décision de Nelson du 22-10-2026) : auteur des écritures automatiques ; type porté par une facture d'Iris.
const COMPTE_SYSTEME = { id: '00000000-0000-4000-8000-000000000001', nom: 'Iris (automatique)', type: 'SYSTEME' };
const CHEMINS = { etat: '/contrats-recurrents/facturation-automatique', passages: '/contrats-recurrents/facturation-automatique/passages' };
const REFUS_ADMINISTRATEURS = 'Accès réservé aux administrateurs';
const TABLE_PASSAGES = 'ExecutionFacturationAutomatique';
const DELAI_PAIEMENT = 45;
// Textes du lot (conception : « motif (texte du refus de la route manuelle) ») ; à aligner sur le code s'il les écrit autrement.
// Relance proposée par une alerte d'échec ou d'interruption (lot K-2c) : un jour non ouvré, le prochain jour ouvré, en JJ-MM-AAAA.
const relance = (prochainFr) => (prochainFr ? `relancez-la le ${prochainFr}, prochain jour ouvré` : 'relancez-la');
const TEXTES = {
  // Motif d'une période dont le client est désactivé, au passage (lot K-2c, N2 de #985 ; texte de N-986-6 de l'avis de
  // l'expert-comptable sur #986, relu dans MOTIF_CLIENT_DESACTIVE). La création à la main garde son refus (404 « Client
  // introuvable. », REFUS.clientIntrouvable). Lectures écartées : « Client introuvable. », motif de K-2a ; « Iris facturera
  // cette période une fois le client réactivé. », texte d'avant l'avis.
  clientDesactive: 'Client désactivé : réactivez-le pour qu’Iris facture cette période ; une prestation due se facture sans attendre.',
  // Suite d'écran de la même période (client/src/lib/facturationAutomatique.ts, suitePeriode) : relue par les tests du client.
  // Passage manuel un jour non ouvré (K-2c, C3) : 409, texte qui donne le prochain jour ouvré (refusJourNonOuvre ; « la
  // facturation automatique n’émet aucune facture » : N-986-4 de l'avis de l'expert-comptable sur #986).
  jourNonOuvre: (jourFr, prochainFr) => `Aujourd’hui, ${jourFr}, n’est pas un jour ouvré : la facturation automatique n’émet aucune facture ce jour-là. Prochain jour ouvré : ${prochainFr}.`,
  // Motif d'une période refusée pour un signal du brouillon (K-2c, C4 ; préfixe de N-986-7 de l'avis de l'expert-comptable sur
  // #986) : préfixe, puis les signaux dans l'ordre de la liste des factures (lieu des travaux, type de client et pays, facture
  // électronique), séparés par une espace.
  signal: (...signaux) => `Iris n’émet pas une facture dont le brouillon porte un signal ; à corriger : ${signaux.join(' ')}`,
  // Refus du réglage du calendrier (PUT /api/parametres ; server/src/commun/calendrier.ts).
  refusJoursOuvres: 'Les jours ouvrés se choisissent parmi les jours de la semaine (au moins un).',
  refusJoursFeries: 'Les jours fériés se choisissent dans la liste proposée par Iris.',
  // Refus de l'émission sans version publiée active des mentions légales (refus rendu par emettreBrouillon, factures/emission.ts).
  mentionsAbsentes: 'Aucune version publiée des mentions légales et CGV n’est active : l’administration doit en publier une (écran Mentions & CGV) avant d’émettre une facture.',
  // Refus de l'émission d'un client sans site de facturation (exigerIdentiteClient, documents/identiteClient.ts).
  identiteSansAdresse: 'Identité du client incomplète : renseignez adresse de facturation sur la fiche client avant d’émettre une facture.',
  // Motif de l'entrée AUGMENTATION_LIGNE posée par le passage (conception : « motif « posée par la facturation automatique » »).
  motifAugmentation: (taux, jourFr) => `Augmentation annuelle de ${taux} % au ${jourFr} (taux du contrat), posée par la facturation automatique.`,
  // Alertes de l'état, par ordre de priorité (conception : échec, interruption, passage automatique absent, factures non envoyées
  // le jour de leur émission) ; textes relus dans alerteFacturationAutomatique (facturationAutomatique.ts).
  // Lot K-2c : « Une fois la cause corrigée, relancez-la. » (texte de K-2a : « Relancez-la une fois la cause corrigée. ») ; un
  // jour non ouvré, « relancez-la le JJ-MM-AAAA, prochain jour ouvré » (le passage manuel est refusé ce jour-là).
  alerteEchec: (jourFr, n, prochainFr = null) => `La facturation automatique du ${jourFr} est en échec (${n} erreur${n > 1 ? 's' : ''}) : des factures peuvent manquer. Une fois la cause corrigée, ${relance(prochainFr)}.`,
  alerteInterrompu: (jourFr, prochainFr = null) => `La facturation automatique du ${jourFr} s’est interrompue avant la fin : ${relance(prochainFr)}.`,
  alerteAbsent: (jourFr) => `La facturation automatique n’a pas tourné depuis le ${jourFr} : vérifiez que le serveur fonctionne.`,
  // Texte de K-2b (PR #984, choix C4) : « transmettre », « par le canal exigé pour ce client », et non « envoyer » (réserve
  // R-981-5 de l'avis de l'expert-comptable sur #981, texte qu'il proposait). Mot pour mot, singulier et pluriel ; écarte
  // l'ancien texte de K-2a (« n’ont pas été envoyées […] : envoyez-les sans attendre. »).
  alerteNonEnvoyees: (n) => (n > 1
    ? `${n} factures émises par Iris n’ont pas été transmises au client le jour de leur émission : transmettez-les sans attendre, par le canal exigé pour chaque client.`
    : 'Une facture émise par Iris n’a pas été transmise au client le jour de son émission : transmettez-la sans attendre, par le canal exigé pour ce client.'),
};
// Clés de l'état, triées (les clés lues sont comparées triées).
// `calendrier`, `jourOuvre` et `prochainJourOuvre` : ajoutées par K-2c (PR #986 ; C6 et N2 du contrôle avant le code).
const CLES_ETAT = ['alerte', 'aujourdhui', 'calendrier', 'derniereExecution', 'derniereExecutionAutomatique', 'facturationAutomatiqueDepuis', 'facturesAEnvoyer', 'jourOuvre', 'minuteurActif', 'periodesSansFacture', 'prochainJourOuvre'];
const CLES_A_ENVOYER = ['client', 'contrat', 'dateEmission', 'enRetard', 'id', 'numero', 'totalTtc'];
// `repriseAutomatique` : ajoutée par K-2b (PR #984 ; N4 du contrôle avant fusion de #981) ; `clientDesactive` : par K-2c (N2 de #985).
const CLES_SANS_FACTURE = ['avantActivation', 'client', 'clientDesactive', 'contrat', 'dateFacturationPrevue', 'periodeDebut', 'periodeFin', 'repriseAutomatique', 'statutFacturation', 'totalHt'];
// Calendrier de la société (K-2c) : jours de la semaine numérotés comme la norme ISO (1 = lundi … 7 = dimanche).
const TOUS_LES_JOURS = [1, 2, 3, 4, 5, 6, 7];
// Les onze jours fériés légaux, retenus à l'installation (C2), et les treize de la liste fermée, dans l'ordre de la liste.
const FERIES_LEGAUX = ['JOUR_DE_L_AN', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'ASCENSION', 'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL'];
const FERIES_TOUS = ['JOUR_DE_L_AN', 'VENDREDI_SAINT', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'ASCENSION', 'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL', 'SAINT_ETIENNE'];
const trie = (liste) => [...liste].sort();

// Contrats et lignes (chaque champ écrit ; dates en AAAA-MM-JJ, envoyées en JJ-MM-AAAA).
const ABO = (debut, extra = {}) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', tauxRemise: null, dateDebut: fr(debut), ...extra });
const MAINT = (debut, extra = {}) => ({ type: 'MAINTENANCE', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', tauxRemise: null, dateDebut: fr(debut), ...extra });
const ligne = (designation, prix, debut, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut), ...extra });
const an = (designation, prix, debut, extra = {}) => ligne(designation, prix, debut, { periodePrix: 'AN', ...extra });

// Dates (AAAA-MM-JJ).
const ajouterJours = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const premierDuMois = (iso, decalage = 0) => {
  const [a, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + decalage, 1)).toISOString().slice(0, 10);
};
const finDuMois = (iso) => {
  const [a, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};
const jourDuMois = (premier, jour) => `${premier.slice(0, 8)}${String(jour).padStart(2, '0')}`;
const joursDuMois = (iso) => Number(finDuMois(iso).slice(8, 10));
const rang = (numero) => Number(String(numero).split('-').at(-1));

// Témoin : HT de chaque ligne, TVA par taux sur la base cumulée du taux (règle existante des factures), TTC = HT + TVA.
const attenduPiece = (lignes) => {
  const parTaux = new Map();
  for (const l of lignes) parTaux.set(l.taux, (parTaux.get(l.taux) ?? 0n) + l.ht);
  const ht = lignes.reduce((s, l) => s + l.ht, 0n);
  const ventilation = [...parTaux].sort(([a], [b]) => Number(a) - Number(b)).map(([taux, base]) => [taux, base, exact.tva(base, taux), base + exact.tva(base, taux)]);
  const tva = ventilation.reduce((s, v) => s + v[2], 0n);
  return { ht, tva, ttc: ht + tva, ventilation };
};

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k2a');
    let fa; let conservation; let refusReglage; let enTete;
    // Calendrier relu en base à l'ouverture du fichier, avant que `before` ne le règle : valeurs de l'installation (C1, C2).
    let calendrierInstallation;
    before(async () => {
      // Même module que celui de l'application montée par le banc (cache des modules CommonJS) : même client Prisma, même base.
      fa = await import('../dist/src/domaines/contratsRecurrents/facturationAutomatique.js');
      const parametres = await import('../dist/src/domaines/parametres/routes.js');
      refusReglage = parametres.REFUS_FACTURATION_AUTOMATIQUE ?? parametres.default?.REFUS_FACTURATION_AUTOMATIQUE;
      assert.equal(typeof refusReglage, 'string', 'texte du refus du réglage exporté');
      const module = await import('../dist/src/commun/conservation.js');
      conservation = module.default ?? module;
      const db = await import('../dist/src/db.js');
      assert.equal(db.prisma, b.appPrisma, 'le passage écrit dans la base du banc');
      assert.equal(typeof fa.executerFacturationAutomatique, 'function', 'executerFacturationAutomatique exportée');
      assert.equal(typeof fa.etatFacturationAutomatique, 'function', 'etatFacturationAutomatique exportée');
      enTete = await import('../dist/src/domaines/factures/enTete.js');
      assert.equal(typeof enTete.SIGNAL_LIEU_TRAVAUX?.ECHEANCE_SANS_CONTRAT_MAINTENANCE, 'string', 'texte du signal du lieu des travaux exporté');
      // Lot K-2c : valeurs de l'installation relues, puis sept jours ouvrés et aucun jour férié (le fichier ne dépend pas du jour où
      // il tourne).
      calendrierInstallation = await calendrierEnBase();
      await reglerCalendrierSql(TOUS_LES_JOURS, []);
      // Facture électronique complète pour la société du banc (SIRET 73282932000074, d'où le SIREN), le client du banc et l'unité
      // des lignes d'échéance (modèle : fe2d3c-pret-a-facturer.test.mjs) : sans quoi chaque brouillon porterait un signal.
      await b.ok(b.appeler('put', '/company', { siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` }));
      await completerFe(b.client);
      await b.ok(b.appeler('post', '/correspondances-unites', { unite: 'période', uniteCode: 'C62' }), 201);
      const societe = await b.ok(b.appeler('get', '/company'));
      assert.equal(societe.controleFactureElectronique, false, 'témoin : contrôle de la facture électronique désactivé (C4 : le signal compte quand même)');
    });

    // --- Calendrier de la société (lot K-2c) et facture électronique ---
    const SIREN_SOCIETE = '732829320';
    const calendrierEnBase = async () => {
      const { rows } = await b.sql.query('SELECT "joursOuvres", "joursFeries" FROM "Parametres" WHERE "id" = \'singleton\'');
      return { joursOuvres: rows[0].joursOuvres.map(Number), joursFeries: rows[0].joursFeries };
    };
    const reglerCalendrierSql = (joursOuvres, joursFeries) => b.sql.query(
      'UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[] WHERE "id" = \'singleton\'', [joursOuvres, joursFeries]);
    // Jour de la semaine ISO (1 = lundi … 7 = dimanche) d'un jour AAAA-MM-JJ, recalculé ici (et non importé du code).
    const jourSemaine = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
    // Les sept jours, sauf celui de la semaine de chacun des jours donnés.
    const sauf = (...jours) => TOUS_LES_JOURS.filter((j) => !jours.map(jourSemaine).includes(j));
    // Midi à Paris (11 h UTC en hiver, 10 h UTC en été) : même jour civil à Paris et en UTC.
    const midi = (iso) => new Date(`${iso}T11:00:00.000Z`);
    // Calendrier réglé le temps d'un parcours, puis remis à sept jours ouvrés sans jour férié, même en cas d'échec.
    const sousCalendrier = async (joursOuvres, joursFeries, parcours) => {
      await reglerCalendrierSql(joursOuvres, joursFeries);
      try { return await parcours(); } finally { await reglerCalendrierSql(TOUS_LES_JOURS, []); }
    };
    // Adresse électronique de facturation (BT-49) d'un client « B2B France » : son SIREN, comme fe2d3c-pret-a-facturer.test.mjs.
    const completerFe = (client) => b.ok(b.appeler('put', `/clients/${client.id}`, { adresseFacturationElectronique: client.siren }));
    const nouveauClientFe = async (libelle) => {
      const client = await b.nouveauClient(libelle);
      await completerFe(client);
      return client;
    };
    // Client du type donné, avec un site de facturation (pays : France, sauf `codePays`) ou sans (`site: false`) ; un SIREN tiré
    // au hasard pour le type « B2B France », qui l'exige.
    const clientDeType = async (typeClient, libelle, { site = true, codePays } = {}) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const res = await b.appeler('post', '/clients', { raisonSociale: `TEST K-2c ${libelle} ${b.suffixe()}`, typeClient, ...(typeClient === 'B2B_FRANCE' ? { siren: b.sirenLibre() } : {}) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      if (site) {
        client.site = await b.ok(b.appeler('post', `/clients/${client.id}/sites`, {
          nom: `TEST Facturation ${libelle}`, adresse: '5 rue des Passages', codePostal: codePays === 'BE' ? '1000' : '14000', ville: codePays === 'BE' ? 'Bruxelles' : 'Caen',
          estSiteFacturation: true, ...(codePays ? { codePays } : {}),
        }), 201);
      }
      return client;
    };
    // Signaux d'un brouillon, tels que les montre la liste des factures (même lecture que le passage), dans l'ordre du motif.
    const signauxDeLaListe = async (factureId) => {
      const f = (await b.ok(b.appeler('get', '/factures'))).find((x) => x.id === factureId);
      assert.ok(f, `brouillon ${factureId} dans la liste`);
      return [f.signalLieuTravaux, f.signalTypePays, f.signalFactureElectronique].filter(Boolean);
    };
    const compterPassages = async () => Number((await b.sql.query(`SELECT count(*)::int AS n FROM "${TABLE_PASSAGES}"`)).rows[0].n);

    // --- Jours, déduits du jour civil J de la société ---
    const J = () => b.jour;
    const A = () => Number(b.jour.slice(0, 4));
    const M0 = () => premierDuMois(b.jour);
    const Mm1 = () => premierDuMois(b.jour, -1);

    // --- Réglage ---
    const reglerDepuis = (jour) => b.sql.query('UPDATE "Parametres" SET "facturationAutomatiqueDepuis" = $1::date WHERE "id" = \'singleton\'', [jour]);
    const depuisEnBase = async () => (await b.sql.query(`SELECT to_char("facturationAutomatiqueDepuis", 'YYYY-MM-DD') AS d FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0]?.d ?? null;
    const reglage = (valeur, auth = b.par('SA')) => b.appeler('put', '/parametres', { facturationAutomatique: valeur }, auth);
    const journalReglage = async () => (await b.sql.query(`SELECT "id", "auteurId", "domaine", "type", "action", "avant", "apres" FROM "JournalAdministration"
      WHERE "type" = 'PARAMETRES' AND ("apres" ? 'facturationAutomatiqueDepuis' OR "avant" ? 'facturationAutomatiqueDepuis') ORDER BY "createdAt", "id"`)).rows;

    // --- Passages ---
    // Passage tel que le rend la route manuelle (201) : { execution, etat }, comme la génération des visites, ou le passage seul.
    const passageDe = (corps) => corps?.execution ?? corps;
    const normaliser = (p) => ({ ...p, jour: jourDe(p.jour), debut: p.debut ? new Date(p.debut) : null, fin: p.fin ? new Date(p.fin) : null });
    const automatique = (instant) => fa.executerFacturationAutomatique({ type: 'AUTOMATIQUE' }, ...(instant ? [instant] : []));
    const lancer = (auth = b.par('SA')) => b.appeler('post', CHEMINS.passages, {}, auth);
    const passageManuel = async (auth = b.par('SA')) => normaliser(passageDe(await b.ok(lancer(auth), 201)));
    const etat = (auth = b.par('SA')) => b.appeler('get', CHEMINS.etat, undefined, auth);
    const lireEtat = async (auth = b.par('SA')) => b.sansEcriture(() => etat(auth), 200, 'état de la facturation automatique');
    const passageEnBase = async (id) => (await b.sql.query(`SELECT "id", to_char("jour", 'YYYY-MM-DD') AS "jour", "declenchement", "cleJourAutomatique"::text AS "cleJourAutomatique", "auteurId", "auteurNom",
      "statut", "facturesEmises", "periodesRefusees", "erreurs", "debut", "fin" FROM "${TABLE_PASSAGES}" WHERE "id" = $1`, [id])).rows[0];
    const passagesDuJour = async (jour) => Number((await b.sql.query(`SELECT count(*)::int AS n FROM "${TABLE_PASSAGES}" WHERE "cleJourAutomatique" = $1`, [jour])).rows[0].n);
    const refuseesDe = (passage, contratId) => passage.periodesRefusees.filter((p) => p.contratId === contratId);

    // --- Factures ---
    const facturesSysteme = async () => (await b.sql.query(`SELECT "id" FROM "Facture" WHERE "creeParType" = 'SYSTEME' ORDER BY "createdAt", "id"`)).rows.map((r) => r.id);
    const toutesFacturesDuContrat = async (contratId) => (await b.sql.query(`SELECT "id", "type", "statut", "numero", "creeParType", "createdById", "echeanceDebut"::text AS "echeanceDebut"
      FROM "Facture" WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"`, [contratId])).rows;
    const factureEnBase = async (id) => (await b.sql.query(`SELECT "id", "type", "statut", "origine", "numero", "annee", "contratRecurrentId", "echeanceDebut"::text, "periodeDebut"::text,
      "periodeFin"::text, "datePrestation"::text, "dateEmission"::date::text AS "dateEmission", "dateEcheance"::date::text AS "dateEcheance", "totalHt"::text, "totalTva"::text,
      "totalTtc"::text, "creeParType", "createdById", "ecrituresScellees", "optionDebitsEmission", "mentionsLegalesVersionId", "emisLe" FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const ecritures = async (id) => (await b.sql.query(`SELECT count(*)::int AS n, coalesce(sum("debit"), 0)::text AS debit, coalesce(sum("credit"), 0)::text AS credit
      FROM "EcritureFacture" WHERE "factureId" = $1`, [id])).rows[0];
    const factureDePeriode = async (contratId, debut) => (await b.sql.query(`SELECT "id" FROM "Facture" WHERE "contratRecurrentId" = $1 AND "type" = 'FACTURE'
      AND "echeanceDebut" = $2::date AND "statut" <> 'ABANDONNEE' ORDER BY "createdAt", "id"`, [contratId, debut])).rows.map((r) => r.id);
    const annee = () => Number(b.jour.slice(0, 4));
    const annuler = (contrat) => b.ok(b.changerStatut(contrat.id, 'ANNULE'));

    // Écriture SQL déclencheurs suspendus (date de création figée en base, journal en ajout seul), le temps d'une transaction,
    // comme contrats-recurrents-augmentation-pose.test.mjs.
    const sousReplica = async (requetes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        for (const [texte, valeurs] of requetes) await cx.query(texte, valeurs);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally { cx.release(); }
    };
    const vieillir = (contratId, horodatage) => sousReplica([
      ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [contratId, horodatage]],
      ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contratId, horodatage]],
      ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contratId, horodatage]],
    ]);

    // Contrôle complet d'une facture émise par Iris (critère 3) : pièce, dates, auteur, totaux du témoin et de l'aperçu, lignes,
    // ventilation, échéances figées, écritures scellées, journal au nom du compte système.
    const verifierFactureIris = async (id, { contrat, debut, fin, prevue, lignes, apercu, quoi }) => {
      const f = await factureEnBase(id);
      const t = attenduPiece(lignes);
      assert.deepEqual(
        [f.type, f.statut, f.origine, f.contratRecurrentId, f.echeanceDebut, f.periodeDebut, f.periodeFin, f.datePrestation],
        ['FACTURE', 'EMISE', 'CONTRAT_RECURRENT', contrat.id, debut, debut, fin, fin], `${quoi} : pièce`,
      );
      // Décision 3 (« La date du jour de l'émission ») et C2 : datée du jour du passage, échéance au jour du passage plus le délai.
      assert.deepEqual([f.dateEmission, f.dateEcheance], [J(), ajouterJours(J(), DELAI_PAIEMENT)], `${quoi} : date de la facture et échéance de paiement`);
      assert.deepEqual([f.creeParType, f.createdById], [COMPTE_SYSTEME.type, COMPTE_SYSTEME.id], `${quoi} : créée au nom du compte système`);
      assert.deepEqual([f.annee, f.ecrituresScellees, f.optionDebitsEmission, f.mentionsLegalesVersionId], [annee(), true, 'NON', b.mentions.id], `${quoi} : copies de l’émission`);
      assert.ok(f.emisLe, `${quoi} : horodatage de l’émission`);
      assert.match(f.numero, new RegExp(`${annee()}-\\d{4}$`), `${quoi} : numéro de la séquence`);
      assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc)], [t.ht, t.tva, t.ttc], `${quoi} : totaux HT, TVA, TTC du témoin`);
      assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc)], [centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc)], `${quoi} : totaux de l’aperçu de la création manuelle`);
      const lignesF = await b.lignesFacture(id);
      assert.deepEqual(
        lignesF.map((x, i) => [x.designation.endsWith(` du ${fr(lignes[i].debut)} au ${fr(lignes[i].fin)}`), x.quantite, centimes(x.prixUnitaireHt), centimes(x.totalHt), exact.unites(x.tauxTva, 2)]),
        lignes.map((l) => [true, '1.000', l.ht, l.ht, exact.unites(l.taux, 2)]), `${quoi} : lignes (période dans la désignation, quantité 1, prix unitaire = montant de l’échéance) : ${lignesF.map((x) => x.designation).join(' | ')}`,
      );
      const ventilation = await b.ventilation(id);
      assert.deepEqual(ventilation.map((v) => [String(Number(v.tauxTva)), centimes(v.totalHt), centimes(v.totalTva), centimes(v.totalTtc)]), t.ventilation.map(([taux, ...m]) => [String(Number(taux)), ...m]), `${quoi} : ventilation par taux`);
      // Une échéance figée par ligne (l'ordre des échéances d'un même jour suit l'identifiant de la ligne : comparées triées).
      const echeances = await b.echeancesDeFacture(id);
      const texte = (valeurs) => valeurs.map(String).join(' | ');
      assert.deepEqual(
        trie(echeances.map((e) => texte([e.contratRecurrentId, e.periodeDebut, e.periodeFin, e.dateFacturationPrevue, e.debut, e.fin, centimes(e.montantHt), e.annulee, e.createdById]))),
        trie(lignes.map((l) => texte([contrat.id, debut, fin, prevue, l.debut, l.fin, l.ht, false, COMPTE_SYSTEME.id]))), `${quoi} : échéances figées, au nom du compte système`,
      );
      const e = await ecritures(id);
      assert.ok(e.n >= 2, `${quoi} : écritures comptables`);
      assert.deepEqual([centimes(e.debit), centimes(e.credit)], [t.ttc, t.ttc], `${quoi} : écritures équilibrées au TTC`);
      const journal = await b.journalEnBase(id);
      assert.deepEqual(journal.map((x) => [x.action, x.acteurId]), [['CREATION_BROUILLON', COMPTE_SYSTEME.id], ['EMISSION', COMPTE_SYSTEME.id]], `${quoi} : journal de la facture`);
      return f;
    };

    // PDF demandé sans l'analyseur binaire du banc : un refus se relit en JSON (message exact).
    const pdfRefuse = (id, auth) => b.request(b.app).get(`/api/factures/${id}/document.pdf`).set(auth);

    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-2a ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };

    // Contrats et factures du test du critère 3, repris par les tests suivants (droits, état, idempotence).
    const nominal = {};
    // Contrat du critère 1, annulé à la fin de son test (critère 7 : un contrat annulé n'est jamais facturé).
    let contratAnnule = null;

    // ==================================================================================================================
    // Témoin
    // ==================================================================================================================

    // Les attendus du critère 3 et du critère 10 recalculés en décimal exact pour les dates du jour, et chaque lecture écartée
    // vérifiée distincte : sans cela, le test ne prouverait rien contre elle.
    test('témoin en décimal exact : chaque lecture écartée des montants et des dates du passage donne un autre résultat', () => {
      const activation = jourDuMois(Mm1(), 10);
      const finM1 = finDuMois(Mm1());
      // Période entière du mois M0 du contrat N1 : 3 × 33,33 = 99,99 € et 0,03 € à 20 %, 10,05 € à 10 %. TVA par taux sur la base
      // cumulée : 100,02 × 20 % = 20,004 → 20,00 € ; 10,05 × 10 % = 1,005 → 1,01 € (demi au-dessus) ; total 21,01 €, TTC 131,08 €.
      const m0 = attenduPiece([{ ht: 9999n, taux: '20' }, { ht: 3n, taux: '20' }, { ht: 1005n, taux: '10' }]);
      assert.deepEqual([m0.ht, m0.tva, m0.ttc], [11007n, 2101n, 13108n]);
      // Écarte la TVA arrondie ligne par ligne (20,00 + 0,01 + 1,01 = 21,02 €).
      assert.equal(exact.tva(9999n, '20') + exact.tva(3n, '20') + exact.tva(1005n, '10'), 2102n);
      // Écarte la troncature et l'arrondi au pair du demi-centime de TVA à 10 % (1,00 €).
      assert.equal(exact.tva(1005n, '10', exact.tronque), 100n);
      assert.equal(exact.tva(1005n, '10', exact.auPair), 100n);
      assert.equal(exact.tva(1005n, '10'), 101n);
      // Période partielle du 10 au dernier jour de M-1 : prorata des jours du mois (q × pu × F), et non des jours de l'année.
      const p1 = exact.abonnement({ quantite: '3', prix: '33,33', debut: activation, fin: finM1 }).ht;
      const jours = BigInt(joursDuMois(Mm1()) - 9);
      assert.notEqual(p1, exact.arrondi(9999n * 12n * jours, 365n), 'prorata des jours de l’année écarté');
      assert.notEqual(p1, 9999n, 'période partielle facturée entière écartée');
      const maint = exact.partAnnuelle({ prix: '1200', debut: activation, fin: finM1 });
      assert.notEqual(maint, exact.arrondi(120000n * jours, 365n), 'maintenance : année au jour écartée');
      assert.notEqual(maint, 10000n, 'maintenance : part mensuelle entière écartée');
      // Dates : la facture de la période du 10 de M-1 est datée de J, et non de sa date prévue (activation, toujours avant J) ;
      // l'échéance est J + 45 jours, et non J + 30 (délai d'installation), ni la date prévue + 45, ni J.
      assert.notEqual(activation, J());
      const echeance = ajouterJours(J(), DELAI_PAIEMENT);
      for (const lecture of [ajouterJours(J(), 30), ajouterJours(activation, DELAI_PAIEMENT), J(), finDuMois(J())]) assert.notEqual(lecture, echeance);
      // Critère 10 : 49,90 × 1,025 = 51,1475 → 51,15 € (TVA 10,23 €, TTC 61,38 €). Écarte l'ancien prix (49,90 €), la troncature
      // (51,14 €) et une augmentation au taux des paramètres (0 % : 49,90 €).
      const augmente = exact.arrondi(4990n * 1025n, 1000n);
      assert.equal(augmente, 5115n);
      assert.equal(exact.tronque(4990n * 1025n, 1000n), 5114n);
      assert.deepEqual(Object.values(attenduPiece([{ ht: augmente, taux: '20' }])).slice(0, 3), [5115n, 1023n, 6138n]);
    });

    // ==================================================================================================================
    // Critère 1 : réglage vide.
    // ==================================================================================================================

    // Réglage vide à l'installation (décision 4 : « un seul réglage, vide à l'installation ») : le passage automatique ne fait rien,
    // pas même une ligne de passage ; le passage manuel est refusé (409), sans écriture, pour l'administration comme pour
    // l'assistante technique ; l'état ne signale rien et liste la période due comme « avant l'activation ». Écarte un passage
    // qui tournerait quand même (factures émises sans réglage), ou qui consommerait la clé du jour.
    test('réglage vide : aucun passage automatique (ni ligne de passage, ni facture, ni numéro), passage manuel refusé en 409 sans écriture, état sans alerte, période due listée « avant l’activation »', async () => {
      assert.equal(await depuisEnBase(), null, 'vide à l’installation');
      const parametres = await b.ok(b.appeler('get', '/parametres'));
      assert.equal(parametres.facturationAutomatiqueDepuis, null, 'GET /api/parametres : vide à l’installation');
      const contrat = await b.creerContrat({ ...ABO(Mm1()), libelle: `TEST K-2a réglage vide ${b.suffixe()}`, lignes: [ligne(`TEST Réglage vide ${b.suffixe()}`, '100', Mm1())] });
      const avant = await b.empreinte();
      assert.equal(await automatique(), null, 'passage automatique sans réglage : null');
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], 'rien n’est écrit, pas même la ligne du passage');
      assert.equal(await passagesDuJour(J()), 0, 'la clé du jour n’est pas consommée');
      assert.equal(typeof fa.REFUS_FACTURATION_AUTOMATIQUE_DESACTIVEE, 'string', 'texte du refus exporté');
      assert.match(fa.REFUS_FACTURATION_AUTOMATIQUE_DESACTIVEE, /désactivée/);
      for (const code of ['SA', 'AD', 'AT']) {
        await b.refuse(() => lancer(b.par(code)), 409, fa.REFUS_FACTURATION_AUTOMATIQUE_DESACTIVEE, `${code} : passage manuel sans réglage`);
      }
      const lu = await lireEtat();
      assert.deepEqual(trie(Object.keys(lu)), CLES_ETAT, 'clés de l’état');
      assert.deepEqual([lu.aujourdhui, lu.facturationAutomatiqueDepuis, lu.alerte, lu.derniereExecution, lu.derniereExecutionAutomatique, lu.facturesAEnvoyer], [J(), null, null, null, null, []]);
      // K-2c : calendrier réglé par `before` (sept jours ouvrés, aucun jour férié) : aujourd'hui est ouvré.
      assert.deepEqual([lu.jourOuvre, lu.prochainJourOuvre, lu.calendrier], [true, null, { joursOuvres: TOUS_LES_JOURS, joursFeries: [] }], 'K-2c : calendrier de l’état');
      const dues = lu.periodesSansFacture.filter((p) => p.contrat.id === contrat.id);
      assert.ok(dues.some((p) => p.periodeDebut === Mm1()), `période de M-1 listée : ${JSON.stringify(dues)}`);
      for (const p of dues) {
        assert.deepEqual(trie(Object.keys(p)), CLES_SANS_FACTURE, 'clés d’une période sans facture');
        assert.deepEqual([p.statutFacturation, p.avantActivation, p.contrat.type], ['A_FACTURER', true, 'ABONNEMENT'], `réglage vide : ${p.periodeDebut} avant l’activation`);
      }
      // Critère 7 : annulé, ce contrat ne sera ni facturé ni listé par les passages suivants.
      await annuler(contrat);
      contratAnnule = contrat;
      assert.equal((await lireEtat()).periodesSansFacture.filter((p) => p.contrat.id === contrat.id).length, 0, 'un contrat annulé n’est plus listé');
    });

    // ==================================================================================================================
    // Critère 2 : réglage.
    // ==================================================================================================================

    // `PUT /api/parametres` accepte `facturationAutomatique` en booléen strict (400 sinon, sans écriture) ; `true` pose le jour civil
    // de la société si le réglage était vide, et garde la date posée sinon ; `false` le vide ; chaque changement effectif est
    // journalisé (REGLAGES/PARAMETRES/MODIFICATION), un `true` qui ne change rien ne l'est pas ; administration seule (requireAdmin) :
    // l'assistante technique et les autres types reçoivent 403, une clé d'intégration 401, sans écriture. Écarte : une chaîne
    // « true » lue vraie ; un second `true` qui ramènerait la date au jour (les périodes entre-temps seraient perdues, ou au
    // contraire rattrapées) ; un réglage ouvert à l'assistante technique.
    test('réglage : booléen strict (400 sans écriture), true pose le jour civil puis garde la date, false vide, journal d’administration, administration seule (403, 401 par clé)', async () => {
      for (const valeur of ['true', 'false', 1, 0, 'oui', null, '', {}, []]) {
        await b.refuse(() => reglage(valeur), 400, refusReglage, `facturationAutomatique ${JSON.stringify(valeur)}`);
      }
      for (const code of [...ASSISTANTES, ...AUTRES_TYPES]) {
        await b.refuse(() => reglage(true, b.par(code)), 403, REFUS_ADMINISTRATEURS, `${code} : réglage`);
      }
      const cleAuth = await cle();
      await b.refuse(() => b.appeler('put', '/parametres', { facturationAutomatique: true }, cleAuth), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('put', '/parametres', { facturationAutomatique: true }, null), 401, REFUS.authentification, 'sans session');
      assert.equal(await depuisEnBase(), null);

      const journalAvant = (await journalReglage()).length;
      await b.ok(reglage(true));
      assert.equal(await depuisEnBase(), J(), 'true pose le jour civil de la société');
      assert.equal((await b.ok(b.appeler('get', '/parametres'))).facturationAutomatiqueDepuis, J(), 'GET /api/parametres : AAAA-MM-JJ');
      let journal = await journalReglage();
      assert.equal(journal.length, journalAvant + 1, 'activation journalisée');
      const activation = journal.at(-1);
      assert.deepEqual([activation.domaine, activation.type, activation.action, activation.auteurId], ['REGLAGES', 'PARAMETRES', 'MODIFICATION', b.secours.id]);
      assert.equal(activation.avant.facturationAutomatiqueDepuis, null);
      assert.equal(String(activation.apres.facturationAutomatiqueDepuis).slice(0, 10), J(), 'date d’activation journalisée (R-K2-2)');

      // Un second true garde la date déjà posée (ici, dix jours plus tôt), sans entrée au journal.
      const posee = ajouterJours(J(), -10);
      await reglerDepuis(posee);
      await b.ok(reglage(true, b.par('AD')));
      assert.equal(await depuisEnBase(), posee, 'un second true garde la date');
      assert.equal((await journalReglage()).length, journalAvant + 1, 'rien à journaliser');

      await b.ok(reglage(false, b.par('DIR')));
      assert.equal(await depuisEnBase(), null, 'false vide le réglage');
      journal = await journalReglage();
      assert.equal(journal.length, journalAvant + 2, 'désactivation journalisée');
      assert.deepEqual([String(journal.at(-1).avant.facturationAutomatiqueDepuis).slice(0, 10), journal.at(-1).apres.facturationAutomatiqueDepuis, journal.at(-1).auteurId], [posee, null, b.comptes.DIR.id]);
      // Chaque compte de l'administration règle (AD-COM compris), et le réglage finit vide.
      await b.ok(reglage(true, b.par('AD-COM')));
      assert.equal(await depuisEnBase(), J());
      await b.ok(reglage(false, b.par('AD-COM')));
      assert.equal(await depuisEnBase(), null);
    });

    // ==================================================================================================================
    // Critères 3, 4, 7 (contrat annulé), 10 : passage automatique du jour.
    // ==================================================================================================================

    // Activation au 10 de M-1 (écrite en base). Contrats :
    //  - N1, abonnement mensuel à échoir du 10 de M-1 : 3 × 33,33 € et 0,03 € à 20 %, 10,05 € à 10 % ; période partielle du 10 de M-1
    //    (date prévue = activation : bord admis, « ≥ ») et période entière de M0 (110,07 € HT, TVA 21,01 €, TTC 131,08 €) ;
    //  - N0, même abonnement commencé le 9 de M-1 : sa première période (date prévue la veille de l'activation) n'est pas facturée
    //    et reste listée « avant l'activation » (décision 5 ; écarte « > » ou une activation comptée en mois) ; sa période de M0 l'est ;
    //  - T1, maintenance à 1 200 € par an, du 10 de M-1, ligne close à la fin de M-1, contrat terminé : facturée (« Tous les
    //    contrats récurrents », ACTIF ou TERMINE ; écarte les abonnements seuls, ou les contrats actifs seuls) ;
    //  - AUG, abonnement à 2,5 % du 01-01 de l'année précédente, vieilli : l'augmentation du 01-01 est posée par le passage, au nom
    //    du compte système, avant la facture de M0, qui porte 51,15 € (critère 10 ; écarte l'ancien prix, 49,90 €) ;
    //  - le contrat annulé du critère 1 : rien.
    // Chaque facture : créée et émise au nom du compte système (décision 1), datée de J (décision 3), échéance J + 45 jours (C2,
    // délai des paramètres réglé à 45), totaux du témoin et de l'aperçu lu avant le passage, échéances figées, écritures scellées,
    // journal CREATION_BROUILLON puis EMISSION ; numéros consécutifs de la séquence, dans l'ordre des dates prévues.
    test('passage automatique : chaque période due depuis l’activation (bord compris) créée et émise par Iris, datée du jour, échéance au délai des paramètres, montants de l’aperçu, journal du compte système ; abonnement et maintenance terminée ; augmentation posée d’abord ; période d’avant l’activation listée ; contrat annulé ignoré', async () => {
      const activation = jourDuMois(Mm1(), 10);
      const finM1 = finDuMois(Mm1());
      const finM0 = finDuMois(M0());
      await b.ok(b.appeler('put', '/parametres', { delaiPaiementJours: DELAI_PAIEMENT }));
      const s = b.suffixe();
      const lignesN = (debut) => [
        ligne(`TEST Télésurveillance ${s}`, '33,33', debut, { quantite: '3' }),
        ligne(`TEST Option ${s}`, '0,03', debut),
        ligne(`TEST Maintenance du site ${s}`, '10,05', debut, { tauxTva: '10' }),
      ];
      const n1 = await b.creerContrat({ ...ABO(activation), libelle: `TEST K-2a N1 ${s}`, lignes: lignesN(activation) });
      const veille = jourDuMois(Mm1(), 9);
      const n0 = await b.creerContrat({ ...ABO(veille), libelle: `TEST K-2a N0 ${s}`, lignes: lignesN(veille) });
      const t1 = await b.creerContrat({ ...MAINT(activation), libelle: `TEST K-2a T1 ${s}`, lignes: [an(`TEST Maintenance annuelle ${s}`, '1200', activation)] });
      await b.ok(b.cloturerLigne(t1.id, t1.lignes[0].id, fr(finM1)));
      await b.ok(b.changerStatut(t1.id, 'TERMINE'));
      const aug = await b.creerContrat({ ...ABO(`${A() - 1}-01-01`), tauxAugmentation: '2,5', libelle: `TEST K-2a AUG ${s}`, lignes: [ligne(`TEST Abonnement augmenté ${s}`, '49,90', `${A() - 1}-01-01`)] });
      await vieillir(aug.id, `${A() - 1}-06-01 10:00:00`);
      const ligneAug = (await b.sql.query('SELECT "id", "prixUnitaireHt"::text FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1', [aug.id])).rows;
      assert.deepEqual(ligneAug.map((l) => l.prixUnitaireHt), ['49.90']);

      // Attendus (témoin) et aperçus de la création manuelle, lus avant le passage, sans écriture.
      const lignesAttendues = (debut, fin) => [
        { ht: exact.abonnement({ quantite: '3', prix: '33,33', debut, fin }).ht, taux: '20', debut, fin },
        { ht: exact.abonnement({ prix: '0,03', debut, fin }).ht, taux: '20', debut, fin },
        { ht: exact.abonnement({ prix: '10,05', debut, fin }).ht, taux: '10', debut, fin },
      ];
      const attendues = [
        { cle: 'n1-p1', contrat: n1, debut: activation, fin: finM1, prevue: activation, lignes: lignesAttendues(activation, finM1) },
        { cle: 't1-p1', contrat: t1, debut: activation, fin: finM1, prevue: activation, lignes: [{ ht: exact.partAnnuelle({ prix: '1200', debut: activation, fin: finM1 }), taux: '20', debut: activation, fin: finM1 }] },
        { cle: 'n1-p2', contrat: n1, debut: M0(), fin: finM0, prevue: M0(), lignes: lignesAttendues(M0(), finM0) },
        { cle: 'n0-p2', contrat: n0, debut: M0(), fin: finM0, prevue: M0(), lignes: lignesAttendues(M0(), finM0) },
        { cle: 'aug-p', contrat: aug, debut: M0(), fin: finM0, prevue: M0(), lignes: [{ ht: 5115n, taux: '20', debut: M0(), fin: finM0 }] },
      ];
      for (const a of attendues) a.apercu = await b.sansEcriture(() => b.apercu(a.contrat.id, a.debut), 200, `aperçu ${a.cle}`);
      assert.equal(centimes(attendues.find((a) => a.cle === 'n1-p2').apercu.totalTtc), 13108n, 'aperçu de M0 : 131,08 € TTC');

      await reglerDepuis(activation);
      const sequenceAvant = await b.sequence(annee());
      const avantSysteme = await facturesSysteme();
      assert.deepEqual(avantSysteme, [], 'aucune facture d’Iris avant le passage');
      const brut = await automatique();
      assert.ok(brut, 'premier passage automatique du jour');
      const passage = normaliser(brut);
      assert.deepEqual(
        [passage.declenchement, jourDe(passage.cleJourAutomatique), passage.jour, passage.auteurId, passage.auteurNom, passage.statut, passage.facturesEmises],
        ['AUTOMATIQUE', J(), J(), COMPTE_SYSTEME.id, COMPTE_SYSTEME.nom, 'REUSSIE', 5],
      );
      assert.deepEqual([passage.periodesRefusees, passage.erreurs], [[], []]);
      assert.ok(passage.fin && passage.fin >= passage.debut, 'passage clos');
      const enBase = await passageEnBase(passage.id);
      assert.deepEqual([enBase.jour, enBase.declenchement, enBase.cleJourAutomatique, enBase.auteurId, enBase.statut, enBase.facturesEmises, enBase.periodesRefusees, enBase.erreurs],
        [J(), 'AUTOMATIQUE', J(), COMPTE_SYSTEME.id, 'REUSSIE', 5, [], []], 'passage consigné en base');
      nominal.passageAutomatique = passage;

      // Cinq factures, numérotées à la suite de la séquence, sans trou.
      const systeme = await facturesSysteme();
      assert.equal(systeme.length, 5, 'cinq factures émises par Iris');
      assert.equal(await b.sequence(annee()), sequenceAvant + 5, 'cinq numéros consommés');
      const factures = {};
      for (const a of attendues) {
        const ids = await factureDePeriode(a.contrat.id, a.debut);
        assert.equal(ids.length, 1, `${a.cle} : une seule facture pour la période`);
        factures[a.cle] = await verifierFactureIris(ids[0], { ...a, quoi: a.cle });
      }
      const rangs = Object.values(factures).map((f) => rang(f.numero));
      assert.deepEqual(trie(rangs.map(String)), trie([1, 2, 3, 4, 5].map((i) => String(sequenceAvant + i))), 'numéros consécutifs de la séquence');
      // Ordre : par date prévue croissante (les périodes du 10 de M-1 avant celles de M0).
      assert.ok(Math.max(rang(factures['n1-p1'].numero), rang(factures['t1-p1'].numero)) < Math.min(rang(factures['n1-p2'].numero), rang(factures['n0-p2'].numero), rang(factures['aug-p'].numero)), 'ordre des dates prévues');
      nominal.factures = factures;
      nominal.contrats = { n1, n0, t1, aug };

      // Critère 4 : la période du 9 de M-1 de N0 n'a aucune facture, et reste listée « avant l'activation ».
      assert.deepEqual(await factureDePeriode(n0.id, veille), [], 'période d’avant l’activation : rien');
      const lu = await lireEtat();
      const avantActivation = lu.periodesSansFacture.find((p) => p.contrat.id === n0.id && p.periodeDebut === veille);
      assert.ok(avantActivation, 'période du 9 de M-1 listée');
      assert.deepEqual([avantActivation.periodeFin, avantActivation.dateFacturationPrevue, avantActivation.statutFacturation, avantActivation.avantActivation, avantActivation.contrat.libelle],
        [finM1, veille, 'A_FACTURER', true, n0.libelle]);
      assert.equal(centimes(avantActivation.totalHt), attenduPiece(lignesAttendues(veille, finM1)).ht, 'total HT de la période listée');
      for (const a of attendues) assert.equal(lu.periodesSansFacture.some((p) => p.contrat.id === a.contrat.id && p.periodeDebut === a.debut), false, `${a.cle} : facturée, plus listée`);
      // Les périodes de l'abonnement augmenté d'avant l'activation restent listées.
      assert.ok(lu.periodesSansFacture.some((p) => p.contrat.id === aug.id && p.periodeDebut === Mm1() && p.avantActivation === true), 'AUG : M-1 listée avant l’activation');

      // Critère 10 : augmentation du 01-01 posée par le passage, au nom du compte système, avant la facture (nouveau prix).
      const lignesAug = (await b.sql.query(`SELECT "prixUnitaireHt"::text AS prix, to_char("dateDebut", 'YYYY-MM-DD') AS debut, to_char("dateFin", 'YYYY-MM-DD') AS fin, "createdById"
        FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [aug.id])).rows;
      assert.deepEqual(lignesAug.map((l) => [l.prix, l.debut, l.fin]), [['49.90', `${A() - 1}-01-01`, `${A() - 1}-12-31`], ['51.15', `${A()}-01-01`, null]], 'ligne close la veille, nouvelle ligne au nouveau prix');
      assert.equal(lignesAug[1].createdById, COMPTE_SYSTEME.id);
      const poses = (await b.sql.query(`SELECT "auteurId", "auteurNom", "motif" FROM "JournalSaisieChantier" WHERE "contratRecurrentId" = $1 AND "action" = 'AUGMENTATION_LIGNE'`, [aug.id])).rows;
      assert.deepEqual(poses, [{ auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom, motif: TEXTES.motifAugmentation('2,5', `01-01-${A()}`) }], 'entrée AUGMENTATION_LIGNE du compte système');

      // Critère 7 : le contrat annulé du critère 1 n'a aucune facture, et n'est ni refusé ni listé.
      assert.deepEqual(await toutesFacturesDuContrat(contratAnnule.id), []);
      assert.equal(lu.periodesSansFacture.some((p) => p.contrat.id === contratAnnule.id), false);
      // Iris n'a laissé aucun brouillon (décision 1).
      assert.equal(Number((await b.sql.query(`SELECT count(*)::int AS n FROM "Facture" WHERE "creeParType" = 'SYSTEME' AND "statut" <> 'EMISE'`)).rows[0].n), 0, 'aucun brouillon d’Iris');
    });

    // ==================================================================================================================
    // Critère 12, montant de l'état : total HT d'une période due sans facture.
    // ==================================================================================================================

    // R-K2-6 : l'état liste chaque période due sans facture avec le total HT que porterait sa facture, augmentation due de
    // l'année comprise (avecAugmentationsDues, comme l'aperçu et la création, qui la pose d'abord), sans rien écrire. Abonnement à
    // 2,5 % du 01-01 de l'année précédente, vieilli : la période du 01-01 de l'année est listée à 51,15 € (49,90 × 1,025 =
    // 51,1475, au centime le plus proche), celle de décembre de l'année précédente à 49,90 €. Écarte un état calculé sur les
    // lignes en base, au prix d'avant l'augmentation (49,90 € pour la période du 01-01), qui contredirait l'aperçu et la facture ;
    // une augmentation appliquée aussi aux périodes d'avant le 01-01 (51,15 € en décembre) ; la troncature (51,14 €).
    test('état : total HT d’une période due sans facture, augmentation due de l’année comprise, égal à l’aperçu, sans écriture', async () => {
      const s = b.suffixe();
      const debutAn = `${A()}-01-01`;
      const decembre = `${A() - 1}-12-01`;
      const contrat = await b.creerContrat({ ...ABO(`${A() - 1}-01-01`), tauxAugmentation: '2,5', libelle: `TEST K-2a état augmenté ${s}`, lignes: [ligne(`TEST État augmenté ${s}`, '49,90', `${A() - 1}-01-01`)] });
      await vieillir(contrat.id, `${A() - 1}-06-01 10:00:00`);
      try {
        const listees = new Map((await lireEtat()).periodesSansFacture.filter((p) => p.contrat.id === contrat.id).map((p) => [p.periodeDebut, p]));
        assert.ok(listees.has(debutAn) && listees.has(decembre), `périodes listées : ${[...listees.keys()].join(', ')}`);
        assert.deepEqual([centimes(listees.get(decembre).totalHt), centimes(listees.get(debutAn).totalHt)], [4990n, exact.arrondi(4990n * 1025n, 1000n)], 'décembre au prix d’avant, janvier augmenté (51,15 €)');
        const apercu = await b.sansEcriture(() => b.apercu(contrat.id, debutAn), 200, 'aperçu de la période du 01-01');
        assert.equal(centimes(listees.get(debutAn).totalHt), centimes(apercu.totalHt), 'même total HT que l’aperçu de la création manuelle');
        const prix = (await b.sql.query('SELECT "prixUnitaireHt"::text AS prix FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1', [contrat.id])).rows.map((l) => l.prix);
        assert.deepEqual(prix, ['49.90'], 'l’état ne pose pas l’augmentation');
      } finally {
        await annuler(contrat);
      }
    });

    // ==================================================================================================================
    // Critère 9 : un passage automatique par jour, idempotence.
    // ==================================================================================================================

    // Le même jour civil, un second passage automatique rend null sans rien écrire (clé du jour unique) ; un passage manuel reste
    // possible ensuite, au nom de son auteur, et n'émet rien de plus (idempotence : chaque période facturée par Iris porte une
    // facture) ; un second passage manuel non plus. Écarte une facture en double d'une période, et un passage automatique refait.
    test('un seul passage automatique par jour (second appel : null, sans écriture) ; passage manuel ensuite au nom de son auteur, 0 facture ; idempotent', async () => {
      assert.ok(nominal.passageAutomatique, 'dépend du passage automatique du critère 3');
      const avant = await b.empreinte();
      assert.equal(await automatique(), null, 'second passage automatique du jour');
      assert.equal(await automatique(new Date(Date.now() + 60_000)), null, 'une minute plus tard, même jour civil');
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], 'rien n’est écrit');
      assert.equal(await passagesDuJour(J()), 1);
      const systemeAvant = await facturesSysteme();
      const sequence = await b.sequence(annee());
      for (const code of ['AD', 'AT']) {
        const passage = await passageManuel(b.par(code));
        assert.deepEqual([passage.declenchement, passage.cleJourAutomatique ?? null, passage.jour, passage.auteurId, passage.auteurNom, passage.statut, passage.facturesEmises, passage.periodesRefusees, passage.erreurs],
          ['MANUEL', null, J(), b.comptes[code].id, b.comptes[code].name, 'REUSSIE', 0, [], []], `${code} : passage manuel`);
        const enBase = await passageEnBase(passage.id);
        assert.deepEqual([enBase.declenchement, enBase.cleJourAutomatique, enBase.auteurId, enBase.auteurNom, enBase.facturesEmises], ['MANUEL', null, b.comptes[code].id, b.comptes[code].name, 0]);
      }
      assert.deepEqual(await facturesSysteme(), systemeAvant, 'aucune facture de plus');
      assert.equal(await b.sequence(annee()), sequence, 'aucun numéro de plus');
    });

    // ==================================================================================================================
    // Critères 5 et 6 : périodes qui ont déjà porté une facture.
    // ==================================================================================================================

    // C1 (une période qui a porté une facture, de quelque statut que ce soit, reste à la main) et C3 (complément à la main) :
    // brouillon abandonné (« À facturer »), facture annulée par un avoir total (« Annulée à refacturer »), brouillon en cours,
    // facture émise, période en partie facturée (« Complément à facturer ») : le passage n'émet rien pour elles et ne les refuse
    // pas ; l'état liste les trois premières (statut de facturation), pas le brouillon ni la facture émise. Témoin : un contrat
    // voisin sans facture, dans le même passage, est facturé. Écarte une refacturation automatique après un abandon ou un avoir
    // (lecture « période sans facture vivante »), et une facture complémentaire émise par Iris.
    test('périodes déjà facturées : brouillon abandonné, facture annulée par avoir, brouillon, facture émise, période en partie facturée — rien n’est émis ni refusé, les périodes à reprendre à la main sont listées ; un contrat voisin est facturé', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const nouveau = async (nom) => b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2a ${nom} ${s}`, lignes: [ligne(`TEST ${nom} ${s}`, '100', M0())] });
      const abandonne = await nouveau('abandonné');
      const brouillonAbandonne = await b.facturer(abandonne.id, M0());
      await b.ok(b.appeler('post', `/factures/${brouillonAbandonne.id}/abandon`, { motif: 'TEST abandon du brouillon' }));
      const annuleParAvoir = await nouveau('annulé par avoir');
      const emiseAnnulee = await b.facturer(annuleParAvoir.id, M0());
      await b.emise(emiseAnnulee.id);
      // Avoir de l'administration sur sa propre facture d'échéance : hors du poste d'assistante technique (critère 11).
      nominal.avoirEcheanceAdministration = (await b.ok(b.avoirTotal(emiseAnnulee.id))).avoir.id;
      const brouillon = await nouveau('brouillon');
      await b.facturer(brouillon.id, M0());
      const emise = await nouveau('émise');
      const factureEmise = await b.facturer(emise.id, M0());
      await b.emise(factureEmise.id);
      // Facture d'échéance créée et émise par l'administration : hors du poste d'assistante technique (critère 11).
      nominal.factureEcheanceAdministration = factureEmise.id;
      const partielle = await nouveau('partielle');
      await b.emise((await b.facturer(partielle.id, M0())).id);
      await b.ok(b.ajouterLigne(partielle.id, ligne(`TEST Ligne ajoutée ${s}`, '20', M0())), 201);
      const voisin = await nouveau('voisin');

      const statuts = new Map((await lireEtat()).periodesSansFacture.filter((p) => p.periodeDebut === M0()).map((p) => [p.contrat.id, p.statutFacturation]));
      assert.deepEqual([statuts.get(abandonne.id), statuts.get(annuleParAvoir.id), statuts.get(partielle.id), statuts.get(brouillon.id), statuts.get(emise.id), statuts.get(voisin.id)],
        ['A_FACTURER', 'ANNULEE_A_REFACTURER', 'COMPLEMENT_A_FACTURER', undefined, undefined, 'A_FACTURER'], 'statuts avant le passage');
      const avant = {};
      for (const c of [abandonne, annuleParAvoir, brouillon, emise, partielle]) avant[c.id] = await toutesFacturesDuContrat(c.id);
      const sequence = await b.sequence(annee());
      const passage = await passageManuel();
      assert.deepEqual([passage.statut, passage.facturesEmises, passage.periodesRefusees, passage.erreurs], ['REUSSIE', 1, [], []], 'seul le voisin est facturé');
      for (const c of [abandonne, annuleParAvoir, brouillon, emise, partielle]) {
        assert.deepEqual(await toutesFacturesDuContrat(c.id), avant[c.id], `${c.libelle} : aucune facture de plus`);
        assert.deepEqual(refuseesDe(passage, c.id), [], `${c.libelle} : non refusé`);
      }
      assert.equal(await b.sequence(annee()), sequence + 1);
      const [factureVoisin] = await factureDePeriode(voisin.id, M0());
      assert.deepEqual([(await factureEnBase(factureVoisin)).creeParType, (await factureEnBase(factureVoisin)).statut], [COMPTE_SYSTEME.type, 'EMISE']);
      const apres = (await lireEtat()).periodesSansFacture.filter((p) => p.periodeDebut === M0());
      const listees = new Map(apres.map((p) => [p.contrat.id, p]));
      assert.deepEqual([abandonne, annuleParAvoir, partielle].map((c) => [listees.get(c.id)?.statutFacturation, listees.get(c.id)?.avantActivation]),
        [['A_FACTURER', false], ['ANNULEE_A_REFACTURER', false], ['COMPLEMENT_A_FACTURER', false]], 'à facturer à la main, listées (R-K2-6)');
      assert.deepEqual([listees.has(brouillon.id), listees.has(emise.id), listees.has(voisin.id)], [false, false, false]);
      // La facture complémentaire reste possible à la main : ligne ajoutée seule, 20,00 € HT.
      const complement = await b.facturer(partielle.id, M0());
      assert.equal(centimes((await factureEnBase(complement.id)).totalHt), 2000n);
    });

    // ==================================================================================================================
    // Critère 7 : client désactivé.
    // ==================================================================================================================

    // C5 : la période d'un contrat dont le client est désactivé est refusée, consignée avec son motif, sans facture ; le passage
    // est réussi et facture le contrat voisin. Lot K-2c (N2 de #985) : motif propre (« Client désactivé : Iris facturera cette
    // période une fois le client réactivé. », et non plus « Client introuvable. », que garde la création à la main) ; l'état
    // liste la période avec `clientDesactive` vrai et `repriseAutomatique` faux ; le client réactivé, l'état l'annonce reprise
    // et le passage suivant la facture, au numéro suivant. Écarte un passage en échec, ou arrêté, pour un client désactivé ; une
    // facture émise à un client désactivé ; une période annoncée « reprise » tant que le client est désactivé (le passage la
    // refuserait) ; une période perdue après la réactivation.
    test('client désactivé : période refusée avec son motif propre, sans facture ni numéro ; état « client désactivé », non reprise ; passage réussi, contrat voisin facturé ; client réactivé, période reprise puis facturée', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const client = await nouveauClientFe('désactivé K-2a');
      const contrat = await b.creerContrat({ ...ABO(M0()), client, libelle: `TEST K-2a client désactivé ${s}`, lignes: [ligne(`TEST Client désactivé ${s}`, '100', M0())] });
      const voisin = await b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2a voisin ${s}`, lignes: [ligne(`TEST Voisin ${s}`, '100', M0())] });
      await b.ok(b.appeler('delete', `/clients/${client.id}`));
      await b.refuse(() => b.creer(contrat.id, M0(), { totalHtAttendu: 100 }), 404, REFUS.clientIntrouvable, 'création manuelle : texte du refus (inchangé)');
      const listee = async (code = 'SA') => (await lireEtat(b.par(code))).periodesSansFacture.filter((p) => p.contrat.id === contrat.id && p.periodeDebut === M0())
        .map((p) => [p.client.id, p.client.raisonSociale, p.clientDesactive, p.avantActivation, p.statutFacturation, p.repriseAutomatique]);
      for (const code of ['SA', 'AT']) {
        assert.deepEqual(await listee(code), [[client.id, client.raisonSociale, true, false, 'A_FACTURER', false]], `${code} : client désactivé, période non reprise par Iris`);
      }
      const sequence = await b.sequence(annee());
      const passage = await passageManuel();
      assert.deepEqual([passage.statut, passage.facturesEmises, passage.erreurs], ['REUSSIE', 1, []]);
      const refusees = refuseesDe(passage, contrat.id);
      assert.equal(refusees.length, 1, JSON.stringify(passage.periodesRefusees));
      assert.deepEqual([refusees[0].periodeDebut, refusees[0].libelle, refusees[0].client, refusees[0].motif], [M0(), contrat.libelle, client.raisonSociale, TEXTES.clientDesactive]);
      assert.equal(fa.MOTIF_CLIENT_DESACTIVE, TEXTES.clientDesactive, 'texte exporté');
      assert.deepEqual(await toutesFacturesDuContrat(contrat.id), [], 'aucune facture, pas même un brouillon');
      assert.equal((await factureDePeriode(voisin.id, M0())).length, 1, 'voisin facturé');
      assert.equal(await b.sequence(annee()), sequence + 1, 'un seul numéro, celui du voisin');
      assert.deepEqual((await passageEnBase(passage.id)).periodesRefusees.filter((p) => p.contratId === contrat.id).map((p) => p.motif), [TEXTES.clientDesactive], 'refus consigné en base');

      // Client réactivé : la période redevient reprise, et le passage suivant la facture (« réactivez-le pour qu’Iris facture
      // cette période »).
      await b.ok(b.appeler('put', `/clients/${client.id}`, { actif: true }));
      assert.deepEqual(await listee(), [[client.id, client.raisonSociale, false, false, 'A_FACTURER', true]], 'client réactivé : période reprise par Iris');
      const relance = await passageManuel();
      assert.deepEqual([relance.statut, relance.facturesEmises, refuseesDe(relance, contrat.id), relance.erreurs], ['REUSSIE', 1, [], []], 'client réactivé : facturé');
      const [id] = await factureDePeriode(contrat.id, M0());
      const f = await factureEnBase(id);
      assert.deepEqual([f.statut, f.creeParType, f.dateEmission, rang(f.numero)], ['EMISE', COMPTE_SYSTEME.type, J(), sequence + 2], 'facture d’Iris, datée du jour, numéro suivant');
      assert.deepEqual(await listee(), [], 'facturée : plus listée');
    });

    // ==================================================================================================================
    // Décision 2 : le jour de la date prévue.
    // ==================================================================================================================

    // Décision 2 (« Le jour de la date prévue ») : la période dont la date de facturation prévue est le jour même du passage est
    // facturée ce jour-là (abonnement à échoir commencé ce jour : date prévue = début de la période) ; celle dont la date prévue
    // est le lendemain n'est ni facturée, ni refusée, ni listée (elle n'est pas encore due). Écarte une sélection stricte
    // (« date prévue < jour » : la période du jour attendrait le lendemain) et une facture préparée d'avance (« ≤ lendemain »).
    test('le jour de la date prévue : période prévue le jour du passage facturée ce jour-là ; période prévue le lendemain ni facturée, ni refusée, ni listée', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const lendemain = ajouterJours(J(), 1);
      const duJour = await b.creerContrat({ ...ABO(J()), libelle: `TEST K-2a du jour ${s}`, lignes: [ligne(`TEST Du jour ${s}`, '100', J())] });
      const duLendemain = await b.creerContrat({ ...ABO(lendemain), libelle: `TEST K-2a du lendemain ${s}`, lignes: [ligne(`TEST Du lendemain ${s}`, '100', lendemain)] });
      const sequence = await b.sequence(annee());
      const passage = await passageManuel();
      assert.deepEqual([passage.statut, passage.facturesEmises, passage.periodesRefusees, passage.erreurs], ['REUSSIE', 1, [], []], 'seule la période du jour est facturée');
      const ids = await factureDePeriode(duJour.id, J());
      assert.equal(ids.length, 1, 'période prévue le jour même : facturée');
      const f = await factureEnBase(ids[0]);
      assert.deepEqual([f.statut, f.creeParType, f.dateEmission, f.periodeDebut], ['EMISE', COMPTE_SYSTEME.type, J(), J()]);
      assert.equal(rang(f.numero), sequence + 1);
      assert.deepEqual(await toutesFacturesDuContrat(duLendemain.id), [], 'période prévue le lendemain : rien');
      const lu = await lireEtat();
      assert.equal(lu.periodesSansFacture.some((p) => p.contrat.id === duLendemain.id), false, 'pas encore due : non listée');
      assert.equal(lu.periodesSansFacture.some((p) => p.contrat.id === duJour.id && p.periodeDebut === J()), false, 'facturée : plus listée');
      await annuler(duLendemain);
    });

    // ==================================================================================================================
    // C2, bord : délai de paiement à 0 jour.
    // ==================================================================================================================

    // C2 : échéance de paiement = jour de la facture + délai des paramètres ; un délai de 0 jour (paiement comptant, admis par le
    // réglage, de 0 à 365) donne une échéance le jour même. Écarte un délai nul lu comme absent (« || 30 » : échéance à J + 30).
    test('délai de paiement à 0 jour : échéance de paiement le jour de la facture émise par Iris', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const delaiAvant = (await b.ok(b.appeler('get', '/parametres'))).delaiPaiementJours;
      assert.notEqual(delaiAvant, 0, 'témoin : délai non nul avant le test');
      await b.ok(b.appeler('put', '/parametres', { delaiPaiementJours: 0 }));
      try {
        const contrat = await b.creerContrat({ ...ABO(J()), libelle: `TEST K-2a comptant ${s}`, lignes: [ligne(`TEST Comptant ${s}`, '100', J())] });
        const passage = await passageManuel();
        assert.deepEqual([passage.statut, passage.facturesEmises, passage.periodesRefusees, passage.erreurs], ['REUSSIE', 1, [], []]);
        const [id] = await factureDePeriode(contrat.id, J());
        const f = await factureEnBase(id);
        assert.deepEqual([f.statut, f.dateEmission, f.dateEcheance], ['EMISE', J(), J()], 'échéance le jour de la facture');
      } finally {
        await b.ok(b.appeler('put', '/parametres', { delaiPaiementJours: delaiAvant }));
      }
    });

    // ==================================================================================================================
    // Critère 8 : refus à l'émission.
    // ==================================================================================================================

    // R-K2-3 et C5 : un refus de l'émission annule toute la transaction de la période : ni facture (pas même un brouillon ou un
    // brouillon abandonné), ni échéance figée, ni journal, ni numéro ; la seule écriture du passage est sa propre ligne. La période
    // est consignée avec le texte du refus de l'émission manuelle. Trois refus : mentions légales sans conditions d'escompte,
    // option pour les débits non renseignée, identité du client incomplète. Le refus levé, le passage suivant facture la période
    // au numéro suivant, sans trou ; une émission manuelle prend aussi le numéro suivant. Écarte un brouillon laissé par Iris, un
    // numéro consommé par un refus (trou dans la numérotation), un refus qui arrêterait le passage.
    // Lot K-2c : le signal du brouillon est lu avant l'émission (C4) ; pour un client « B2B France », les mentions sans escompte,
    // l'option pour les débits non renseignée, ou l'adresse absente donnent un signal de la facture électronique, qui devient le
    // motif. Les quatre refus de l'émission passent donc par un client « Association » (aucun signal : ni SIREN exigé, ni données
    // de la facture électronique, ni lieu des travaux, ni incohérence du type et du pays) ; le cas « escompte absent » porte en
    // plus un contrat du client « B2B France » du banc, refusé avec le texte du signal, celui que la liste des factures montre sur
    // un brouillon jumeau (écarte une émission tentée avant la lecture du signal, dont le refus deviendrait le motif).
    test('refus à l’émission (escompte absent, mentions légales absentes, option pour les débits non renseignée, identité du client incomplète) : aucune facture ni numéro, période consignée avec le motif ; refus levé, numéro suivant sans trou ; client « B2B France » : le signal du brouillon, lu d’abord, donne le motif', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const association = await clientDeType('ASSOCIATION', 'association refus');
      const seulRefus = async (attendus, quoi) => {
        const sequence = await b.sequence(annee());
        const avant = await b.empreinte();
        const passage = await passageManuel();
        assert.deepEqual(tablesChangees(avant, await b.empreinte()), [TABLE_PASSAGES], `${quoi} : seule la ligne du passage est écrite`);
        assert.deepEqual([passage.statut, passage.facturesEmises, passage.erreurs], ['REUSSIE', 0, []], `${quoi} : passage`);
        for (const [contrat, motif] of attendus) {
          assert.deepEqual(refuseesDe(passage, contrat.id).map((p) => [p.periodeDebut, p.libelle, p.motif]), [[M0(), contrat.libelle, motif]], `${quoi} : période consignée`);
          assert.deepEqual(await toutesFacturesDuContrat(contrat.id), [], `${quoi} : aucune facture`);
        }
        assert.equal(await b.sequence(annee()), sequence, `${quoi} : aucun numéro consommé`);
        return sequence;
      };

      // 1. Mentions légales sans conditions d'escompte.
      const escompte = await b.creerContrat({ ...ABO(M0()), client: association, libelle: `TEST K-2a escompte ${s}`, lignes: [ligne(`TEST Escompte ${s}`, '100', M0())] });
      const escompteB2b = await b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2c escompte B2B France ${s}`, lignes: [ligne(`TEST Escompte B2B ${s}`, '100', M0())] });
      const jumeau = await b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2c jumeau escompte ${s}`, lignes: [ligne(`TEST Jumeau escompte ${s}`, '100', M0())] });
      await b.publierMentions({ escompte: null, nom: 'sans escompte K-2a' });
      let sequence;
      try {
        // Brouillon jumeau (même client, même période, créé à la main) : les signaux que montre la liste des factures.
        const brouillonJumeau = await b.facturer(jumeau.id, M0());
        const signaux = await signauxDeLaListe(brouillonJumeau.id);
        assert.equal(signaux.length, 1, `un seul signal, celui de la facture électronique : ${JSON.stringify(signaux)}`);
        assert.match(signaux[0], /conditions d’escompte \(note AAB\)/, 'le signal nomme les conditions d’escompte');
        await b.ok(b.appeler('post', `/factures/${brouillonJumeau.id}/abandon`, { motif: 'TEST abandon du brouillon jumeau K-2c' }));
        sequence = await seulRefus([[escompte, REFUS.escompte], [escompteB2b, TEXTES.signal(...signaux)]], 'escompte absent');
      } finally {
        await b.republier(b.mentions);
      }
      let passage = await passageManuel();
      assert.deepEqual([passage.statut, passage.facturesEmises, passage.periodesRefusees], ['REUSSIE', 2, []]);
      let [id] = await factureDePeriode(escompte.id, M0());
      const [idB2b] = await factureDePeriode(escompteB2b.id, M0());
      assert.deepEqual(trie([rang((await factureEnBase(id)).numero), rang((await factureEnBase(idB2b)).numero)].map(String)), trie([sequence + 1, sequence + 2].map(String)), 'escompte : numéros suivants, sans trou');

      // 1 bis. Aucune version publiée active des mentions légales : refus rendu (et non levé) par l'émission, après la création du
      // brouillon dans la même transaction. Écarte un brouillon laissé par Iris quand l'émission refuse sans lever d'erreur.
      const sansMentions = await b.creerContrat({ ...ABO(M0()), client: association, libelle: `TEST K-2a mentions absentes ${s}`, lignes: [ligne(`TEST Mentions absentes ${s}`, '100', M0())] });
      const actives = (await b.sql.query('SELECT "id" FROM "MentionsLegalesVersion" WHERE "actif"')).rows.map((r) => r.id);
      assert.ok(actives.length, 'témoin : une version publiée est active avant le refus');
      await b.sql.query('UPDATE "MentionsLegalesVersion" SET "actif" = false WHERE "actif"');
      try {
        sequence = await seulRefus([[sansMentions, TEXTES.mentionsAbsentes]], 'mentions légales absentes');
      } finally {
        await b.sql.query('UPDATE "MentionsLegalesVersion" SET "actif" = true WHERE "id" = ANY($1::text[])', [actives]);
      }
      passage = await passageManuel();
      assert.deepEqual([passage.statut, passage.facturesEmises], ['REUSSIE', 1]);
      [id] = await factureDePeriode(sansMentions.id, M0());
      assert.equal(rang((await factureEnBase(id)).numero), sequence + 1, 'mentions : numéro suivant, sans trou');

      // 2. Option pour les débits non renseignée.
      const debits = await b.creerContrat({ ...ABO(M0()), client: association, libelle: `TEST K-2a débits ${s}`, lignes: [ligne(`TEST Débits ${s}`, '100', M0())] });
      await b.reglerDebits(null);
      try {
        sequence = await seulRefus([[debits, REFUS.debitsNonRenseigne]], 'option pour les débits non renseignée');
      } finally {
        await b.reglerDebits(false);
      }
      passage = await passageManuel();
      assert.deepEqual([passage.statut, passage.facturesEmises], ['REUSSIE', 1]);
      [id] = await factureDePeriode(debits.id, M0());
      assert.equal(rang((await factureEnBase(id)).numero), sequence + 1, 'débits : numéro suivant, sans trou');

      // 3. Identité du client incomplète (aucun site de facturation) ; le texte est celui de l'émission manuelle.
      const sansSite = await clientDeType('ASSOCIATION', 'client sans site', { site: false });
      // Abonnement à 2,5 % commencé le 01-01 de l'année précédente, vieilli : l'augmentation du 01-01 est due. Le refus de l'émission
      // annule aussi sa pose, faite dans la même transaction (seulRefus : seule la ligne du passage est écrite).
      const identite = await b.creerContrat({ ...ABO(`${A() - 1}-01-01`), tauxAugmentation: '2,5', client: sansSite, libelle: `TEST K-2a identité ${s}`, lignes: [ligne(`TEST Identité ${s}`, '100', `${A() - 1}-01-01`)] });
      await vieillir(identite.id, `${A() - 1}-06-01 10:00:00`);
      sequence = await seulRefus([[identite, TEXTES.identiteSansAdresse]], 'identité du client incomplète');
      const lignesIdentite = (await b.sql.query('SELECT "prixUnitaireHt"::text AS prix, "dateFin" FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1', [identite.id])).rows;
      assert.deepEqual(lignesIdentite.map((l) => [l.prix, l.dateFin]), [['100.00', null]], 'augmentation due non posée : le refus l’a annulée');
      // Le numéro suivant d'une émission manuelle reste continu.
      const horsAffaire = await b.factureHorsAffaire();
      const emiseHorsAffaire = await b.emise(horsAffaire.id);
      assert.equal(rang(emiseHorsAffaire.numero), sequence + 1, 'émission manuelle : numéro suivant, sans trou');
      await annuler(identite);
    });

    // ==================================================================================================================
    // Erreur technique : passage en échec, alerte, relance.
    // ==================================================================================================================

    // Comme la génération des visites : une erreur technique sur une période est consignée sans son détail, n'empêche pas les
    // autres, met le passage en échec et lève l'alerte ; rien de la transaction en échec ne reste (ni facture, ni numéro) ; la
    // relance, la cause corrigée, réussit et éteint l'alerte. Écarte un détail technique montré, un passage arrêté au premier échec,
    // un échec compté comme refus métier (passage « réussi »).
    test('erreur technique sur une période : consignée sans détail, autres périodes facturées, passage en échec et alerte ; relance réussie, alerte éteinte', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const piege = await b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2a piégé ${s}`, lignes: [ligne(`TEST Piégé ${s}`, '100', M0())] });
      const voisin = await b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2a voisin piégé ${s}`, lignes: [ligne(`TEST Voisin piégé ${s}`, '100', M0())] });
      await b.sql.query(`CREATE OR REPLACE FUNCTION test_k2a_pieger() RETURNS trigger AS $$
        BEGIN
          IF NEW."contratRecurrentId" = '${piege.id}' THEN RAISE EXCEPTION 'détail technique K-2a à ne pas montrer'; END IF;
          RETURN NEW;
        END; $$ LANGUAGE plpgsql`);
      await b.sql.query('CREATE TRIGGER test_k2a_pieger BEFORE INSERT ON "Facture" FOR EACH ROW EXECUTE FUNCTION test_k2a_pieger()');
      let sequence; let echec; let corps;
      try {
        sequence = await b.sequence(annee());
        corps = await b.ok(lancer(), 201);
        echec = normaliser(passageDe(corps));
      } finally {
        await b.sql.query('DROP TRIGGER IF EXISTS test_k2a_pieger ON "Facture"');
        await b.sql.query('DROP FUNCTION IF EXISTS test_k2a_pieger()');
      }
      assert.equal(echec.statut, 'ECHEC');
      assert.equal(echec.facturesEmises, 1, 'le voisin est facturé');
      assert.ok(echec.erreurs.length >= 1, JSON.stringify(echec.erreurs));
      assert.ok(JSON.stringify(echec.erreurs).includes(piege.id), 'l’erreur nomme le contrat');
      assert.doesNotMatch(JSON.stringify(corps), /détail technique/, 'aucun détail technique rendu');
      assert.doesNotMatch(JSON.stringify((await passageEnBase(echec.id)).erreurs), /détail technique/, 'aucun détail technique consigné');
      assert.deepEqual(refuseesDe(echec, piege.id), [], 'une erreur technique n’est pas un refus');
      assert.deepEqual(await toutesFacturesDuContrat(piege.id), [], 'rien de la transaction en échec ne reste');
      assert.equal((await factureDePeriode(voisin.id, M0())).length, 1);
      assert.equal(await b.sequence(annee()), sequence + 1, 'seul le numéro du voisin est consommé');
      const lu = await lireEtat();
      assert.equal(lu.derniereExecution.id, echec.id);
      assert.equal(lu.alerte, TEXTES.alerteEchec(fr(J()), echec.erreurs.length), 'alerte d’échec, datée du passage, avec le nombre d’erreurs');

      const relance = await passageManuel();
      assert.deepEqual([relance.statut, relance.facturesEmises, relance.erreurs], ['REUSSIE', 1, []]);
      assert.equal((await factureDePeriode(piege.id, M0())).length, 1, 'relance : la période est facturée');
      assert.equal((await lireEtat()).alerte, null, 'alerte éteinte');
    });

    // ==================================================================================================================
    // Critère 11 : droits.
    // ==================================================================================================================

    // C4 (micro-arbitrage, à confirmer) : l'assistante technique voit, ouvre (PDF, journal), envoie et annule (avoir partiel) une
    // facture émise par Iris, et voit l'avoir que l'administration porte sur une autre ; elle ne voit toujours pas une facture
    // créée par l'administration (404, hors liste). C6 : état et passage à la main pour l'administration et l'assistante technique ;
    // 403 aux sept autres types, 401 sans session ou par clé d'intégration, sans écriture ; aucune route /api/v1. Écarte un
    // périmètre de l'assistante technique élargi à toutes les factures (celle de l'administration) ou resté sans celles d'Iris.
    test('droits : l’assistante technique voit, ouvre, envoie une facture d’Iris, en fait un avoir, voit l’avoir de l’administration ; pas une facture de l’administration ; état et passage manuel pour l’administration et l’assistante technique, 403 aux autres, 401 sans session ou par clé', async () => {
      assert.ok(nominal.factures, 'dépend des factures du critère 3');
      assert.ok(nominal.factureEcheanceAdministration, 'dépend de la facture d’échéance de l’administration (critères 5 et 6)');
      const [f1, f2] = [nominal.factures['n1-p2'], nominal.factures['n0-p2']];
      const deAdministration = await b.emise((await b.factureHorsAffaire(b.par('AD'))).id, b.par('AD'));
      // Écarte un périmètre élargi à toutes les factures d'échéance (origine CONTRAT_RECURRENT), au lieu de celles d'Iris.
      const echeanceAdministration = nominal.factureEcheanceAdministration;
      assert.deepEqual([(await factureEnBase(echeanceAdministration)).origine, (await factureEnBase(echeanceAdministration)).statut], ['CONTRAT_RECURRENT', 'EMISE'], 'témoin : facture d’échéance émise');
      for (const code of ASSISTANTES) {
        const at = b.par(code);
        const liste = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, at), 200, `${code} : liste des factures`);
        const ids = new Set(liste.map((f) => f.id));
        assert.ok(ids.has(f1.id) && ids.has(f2.id), `${code} : factures d’Iris dans sa liste`);
        assert.equal(ids.has(deAdministration.id), false, `${code} : facture de l’administration hors de sa liste`);
        assert.equal(ids.has(echeanceAdministration), false, `${code} : facture d’échéance de l’administration hors de sa liste`);
        // Écarte des avoirs visibles sur toute facture d'échéance, au lieu des seules factures d'Iris.
        assert.ok(nominal.avoirEcheanceAdministration, 'témoin : avoir de l’administration sur sa facture d’échéance');
        assert.equal(ids.has(nominal.avoirEcheanceAdministration), false, `${code} : avoir de l’administration sur sa facture d’échéance hors de sa liste`);
        await b.refuse(() => pdfRefuse(echeanceAdministration, at), 404, REFUS.factureIntrouvable, `${code} : PDF d’une facture d’échéance de l’administration`);
        const pdf = await b.pdf(f1.id, at);
        assert.match(pdf, new RegExp(f1.numero), `${code} : PDF de la facture d’Iris`);
        assert.deepEqual((await b.journal(f1.id, at)).map((e) => e.action), ['CREATION_BROUILLON', 'EMISSION'], `${code} : journal de la facture d’Iris`);
        await b.refuse(() => pdfRefuse(deAdministration.id, at), 404, REFUS.factureIntrouvable, `${code} : PDF d’une facture de l’administration`);
        await b.refuse(() => b.appeler('get', `/factures/${deAdministration.id}/journal`, undefined, at), 404, REFUS.factureIntrouvable, `${code} : journal d’une facture de l’administration`);
      }
      const at = b.par('AT');
      const envoi = await b.ok(b.appeler('post', `/factures/${f1.id}/envois`, { destinataire: 'compta@client-k2a.test', canal: 'MESSAGERIE' }, at), 201);
      assert.ok(envoi, 'envoi préparé par l’assistante technique');
      const notes = (await b.sql.query('SELECT "auteurId", "destinataire" FROM "EnvoiDocument" WHERE "factureId" = $1', [f1.id])).rows;
      assert.deepEqual(notes, [{ auteurId: b.comptes.AT.id, destinataire: 'compta@client-k2a.test' }], 'envoi enregistré au nom de l’assistante technique');
      const avoirAt = await b.ok(b.avoirPartiel(f2.id, [{ ordre: 0, designation: 'TEST Geste commercial K-2a', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1, tauxTva: 20 }], at), 201);
      const idAvoirAt = avoirAt.id;
      assert.ok(idAvoirAt, `avoir partiel de l’assistante technique : ${JSON.stringify(avoirAt)}`);
      // Avoir total de l'administration sur la facture d'Iris de T1 : l'assistante technique le voit.
      const avoirAdministration = await b.ok(b.avoirTotal(nominal.factures['t1-p1'].id, b.par('AD')));
      // Annulation (avoir total) d'une facture d'Iris par l'assistante technique, comme une des siennes (C4 ; AT-4).
      const annulationAt = await b.ok(b.avoirTotal(nominal.factures['aug-p'].id, at));
      assert.ok(annulationAt.avoir?.id, `annulation par l’assistante technique : ${JSON.stringify(annulationAt)}`);
      assert.equal((await factureEnBase(nominal.factures['aug-p'].id)).statut, 'ANNULEE', 'facture d’Iris annulée par l’assistante technique');
      const listeAt = new Set((await b.ok(b.appeler('get', '/factures', undefined, at))).map((f) => f.id));
      assert.ok(listeAt.has(idAvoirAt), 'son avoir');
      assert.ok(listeAt.has(annulationAt.avoir.id), 'son avoir d’annulation');
      assert.ok(listeAt.has(avoirAdministration.avoir.id), 'l’avoir de l’administration sur une facture d’Iris');
      await b.refuse(() => b.avoirTotal(deAdministration.id, at), 404, REFUS.factureIntrouvable, 'annulation d’une facture de l’administration par l’assistante technique');

      // État et passage à la main.
      for (const code of [...ADMINISTRATION, ...ASSISTANTES]) {
        const lu = await lireEtat(b.par(code));
        assert.deepEqual(trie(Object.keys(lu)), CLES_ETAT, `${code} : état`);
      }
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => etat(b.par(code)), 403, REFUS.garde, `${code} : état`);
        await b.refuse(() => lancer(b.par(code)), 403, REFUS.garde, `${code} : passage manuel`);
        await b.refuse(() => pdfRefuse(f1.id, b.par(code)), 403, REFUS.garde, `${code} : PDF d’une facture d’Iris`);
      }
      for (const [quoi, auth] of [['sans session', null], ['jeton invalide', b.entete('jeton-invalide')], ['clé d’intégration', await cle()]]) {
        const message = auth === null ? REFUS.authentification : REFUS.session;
        await b.refuse(() => etat(auth), 401, message, `${quoi} : état`);
        await b.refuse(() => lancer(auth), 401, message, `${quoi} : passage manuel`);
      }
      const cleAuth = await cle();
      for (const [methode, chemin] of [['get', CHEMINS.etat], ['post', CHEMINS.passages]]) {
        const res = await b.request(b.app)[methode](`/api/v1${chemin}`).set(cleAuth).send({});
        assert.equal(res.status, 404, `/api/v1${chemin} : aucune route (${res.status} ${JSON.stringify(res.body)})`);
      }
    });

    // Audit des droits de #981 (T1) : le périmètre de l'assistante technique ne s'étend qu'aux factures d'échéance du compte système ;
    // une facture d'échéance créée et émise par chaque compte de l'administration (et non par le seul super administrateur du banc)
    // reste hors de son poste : liste, PDF et annulation répondent comme pour une pièce absente (404), sans écriture. Écarte un
    // périmètre ouvert aux factures d'échéance d'un type de compte de l'administration (ADMIN, DIRECTEUR) en plus de SYSTEME.
    test('droits (suite) : facture d’échéance créée et émise par AD, AD-COM et DIR hors du poste d’assistante technique', async () => {
      const s = b.suffixe();
      for (const code of ['AD', 'AD-COM', 'DIR']) {
        const auth = b.par(code);
        const contrat = await b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2a droits ${code} ${s}`, auth, lignes: [ligne(`TEST droits ${code} ${s}`, '100', M0())] });
        const facture = await b.facturer(contrat.id, M0(), { auth });
        await b.emise(facture.id, auth);
        const enBase = await factureEnBase(facture.id);
        assert.deepEqual([enBase.origine, enBase.statut, enBase.creeParType, enBase.createdById], ['CONTRAT_RECURRENT', 'EMISE', b.comptes[code].role, b.comptes[code].id], `${code} : facture d’échéance émise à son nom (témoin)`);
        for (const at of ASSISTANTES) {
          const liste = new Set((await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(at)), 200, `${at} : liste des factures`)).map((x) => x.id));
          assert.equal(liste.has(facture.id), false, `${at} : facture d’échéance de ${code} hors de sa liste`);
          await b.refuse(() => pdfRefuse(facture.id, b.par(at)), 404, REFUS.factureIntrouvable, `${at} : PDF de la facture d’échéance de ${code}`);
          await b.refuse(() => b.avoirTotal(facture.id, b.par(at)), 404, REFUS.factureIntrouvable, `${at} : annulation de la facture d’échéance de ${code}`);
        }
      }
    });

    // ==================================================================================================================
    // Critère 12 : état.
    // ==================================================================================================================

    // R-K2-3 et V-K2-7 : l'état liste les factures émises par Iris sans envoi enregistré (identifiant, numéro, date, client,
    // contrat, TTC, en retard), qui en sortent après un envoi enregistré ou une annulation ; « en retard » et l'alerte des factures
    // non envoyées le jour de leur émission viennent le lendemain ; l'alerte d'un passage interrompu (plus d'une heure en cours),
    // puis celle d'un passage automatique absent depuis la veille. Écarte une facture annulée, ou envoyée, encore à envoyer ; un
    // retard compté le jour même ; une alerte d'envoi alors que tout est envoyé.
    test('état : factures émises par Iris à envoyer (sortent après un envoi ou une annulation), en retard le lendemain avec alerte, passage interrompu, passage automatique absent depuis la veille', async () => {
      assert.ok(nominal.factures, 'dépend des factures du critère 3');
      const lu = await lireEtat();
      assert.deepEqual([lu.aujourdhui, lu.minuteurActif, lu.derniereExecutionAutomatique?.id], [J(), process.env.FACTURATION_AUTOMATIQUE?.trim() !== '0', nominal.passageAutomatique.id]);
      const aEnvoyer = new Map(lu.facturesAEnvoyer.map((f) => [f.id, f]));
      const n0p2 = nominal.factures['n0-p2'];
      const ligneN0 = aEnvoyer.get(n0p2.id);
      assert.ok(ligneN0, 'facture d’Iris non envoyée : à envoyer');
      assert.deepEqual(trie(Object.keys(ligneN0)), CLES_A_ENVOYER);
      assert.deepEqual([ligneN0.numero, jourDe(ligneN0.dateEmission), ligneN0.client.id, ligneN0.client.raisonSociale, ligneN0.contrat.id, ligneN0.contrat.libelle, centimes(ligneN0.totalTtc), ligneN0.enRetard],
        [n0p2.numero, J(), b.client.id, b.client.raisonSociale, nominal.contrats.n0.id, nominal.contrats.n0.libelle, centimes(n0p2.totalTtc), false]);
      assert.equal(aEnvoyer.has(nominal.factures['n1-p2'].id), false, 'envoyée par l’assistante technique (critère 11) : sortie de la liste');
      assert.equal(aEnvoyer.has(nominal.factures['t1-p1'].id), false, 'annulée par un avoir total : sortie de la liste');
      for (const f of lu.facturesAEnvoyer) assert.equal(f.enRetard, false, 'le jour même, rien en retard');
      const systemes = new Set(await facturesSysteme());
      for (const f of lu.facturesAEnvoyer) assert.ok(systemes.has(f.id), 'seules les factures émises par Iris');
      assert.equal(aEnvoyer.has(nominal.factures['aug-p'].id), false, 'annulée par l’assistante technique : sortie de la liste');
      // C4 : l'assistante technique voit les mêmes factures d'Iris à envoyer.
      for (const code of ASSISTANTES) {
        assert.deepEqual((await lireEtat(b.par(code))).facturesAEnvoyer.map((f) => f.id), lu.facturesAEnvoyer.map((f) => f.id), `${code} : factures d’Iris à envoyer`);
      }
      assert.equal(lu.alerte, null, 'le jour même : pas d’alerte d’envoi');

      // Le lendemain (état calculé à l'instant de demain) : en retard, et alerte.
      const demain = new Date(Date.now() + 86_400_000);
      const etatDemain = await fa.etatFacturationAutomatique('SUPERADMIN', demain);
      const ligneDemain = etatDemain.facturesAEnvoyer.find((f) => f.id === n0p2.id);
      assert.equal(ligneDemain?.enRetard, true, 'le lendemain : en retard');
      assert.ok(lu.facturesAEnvoyer.length >= 2, `plusieurs factures à envoyer : ${lu.facturesAEnvoyer.length}`);
      assert.equal(etatDemain.facturesAEnvoyer.filter((f) => f.enRetard).length, lu.facturesAEnvoyer.length, 'le lendemain : toutes en retard');
      assert.equal(etatDemain.alerte, TEXTES.alerteNonEnvoyees(lu.facturesAEnvoyer.length), 'alerte des factures non envoyées le jour de leur émission, avec leur nombre');

      // Après un envoi enregistré, elle sort de la liste.
      const envoyer = (id) => b.ok(b.appeler('post', `/factures/${id}/envois`, { destinataire: 'compta@client-k2a.test', canal: 'MESSAGERIE' }), 201);
      await envoyer(n0p2.id);
      assert.equal((await lireEtat()).facturesAEnvoyer.some((f) => f.id === n0p2.id), false, 'envoyée : sortie de la liste');
      // Toutes envoyées sauf une : alerte au singulier ; toutes : plus d'alerte d'envoi le lendemain.
      const restantes = (await lireEtat()).facturesAEnvoyer;
      for (const f of restantes.slice(1)) await envoyer(f.id);
      assert.equal((await fa.etatFacturationAutomatique('SUPERADMIN', demain)).alerte, TEXTES.alerteNonEnvoyees(1), 'une seule facture non envoyée : alerte au singulier');
      // Conception : « Rien si le réglage est vide, sauf les factures non envoyées » : réglage vide, trois jours plus tard, l'alerte
      // du passage absent se tait, celle de la facture non envoyée reste.
      await reglerDepuis(null);
      try {
        const vide = await fa.etatFacturationAutomatique('SUPERADMIN', new Date(Date.now() + 3 * 86_400_000));
        assert.deepEqual([vide.facturationAutomatiqueDepuis, vide.alerte], [null, TEXTES.alerteNonEnvoyees(1)], 'réglage vide : l’alerte des factures non envoyées reste');
      } finally {
        await reglerDepuis(M0());
      }
      await envoyer(restantes[0].id);
      assert.deepEqual((await lireEtat()).facturesAEnvoyer, []);
      assert.equal((await fa.etatFacturationAutomatique('SUPERADMIN', demain)).alerte, null, 'tout est envoyé : aucune alerte');

      // Passage automatique absent depuis la veille (minuteur actif) : trois jours plus tard, alerte.
      const dans3Jours = await fa.etatFacturationAutomatique('SUPERADMIN', new Date(Date.now() + 3 * 86_400_000));
      if (process.env.FACTURATION_AUTOMATIQUE?.trim() !== '0') {
        assert.equal(dans3Jours.alerte, TEXTES.alerteAbsent(fr(J())), 'passage automatique absent depuis la veille : alerte datée du dernier');
        // Le lendemain, le passage de la veille suffit : pas d'alerte (écarte un seuil d'un jour au lieu de « ni aujourd'hui ni hier »).
        assert.equal((await fa.etatFacturationAutomatique('SUPERADMIN', demain)).alerte, null, 'le lendemain : passage de la veille, pas d’alerte');
      } else {
        assert.equal(dans3Jours.alerte, null, 'minuteur arrêté : pas d’alerte de passage absent');
      }

      // Passage interrompu : une ligne EN_COURS commencée maintenant, lue deux heures plus tard.
      const interrompu = randomUUID();
      await b.sql.query(`INSERT INTO "${TABLE_PASSAGES}" ("id", "jour", "declenchement", "auteurId", "auteurNom", "statut") VALUES ($1, $2::date, 'MANUEL', $3, $4, 'EN_COURS')`, [interrompu, J(), b.secours.id, b.secours.name]);
      const plusTard = await fa.etatFacturationAutomatique('SUPERADMIN', new Date(Date.now() + 2 * 3_600_000));
      assert.equal(plusTard.derniereExecution?.id, interrompu);
      assert.equal(plusTard.alerte, TEXTES.alerteInterrompu(fr(J())), 'passage interrompu');
      assert.equal((await fa.etatFacturationAutomatique('SUPERADMIN', new Date(Date.now() + 30 * 60_000))).alerte, null, 'en cours depuis moins d’une heure : pas d’alerte');
      // Un passage suivant le remplace comme dernier passage.
      await passageManuel();
      assert.equal((await lireEtat()).alerte, null);

      // Réglage vide : plus d'alerte de passage (ni absent, ni interrompu), l'état reste lisible.
      await reglerDepuis(null);
      try {
        const vide = await fa.etatFacturationAutomatique('SUPERADMIN', new Date(Date.now() + 3 * 86_400_000));
        assert.deepEqual([vide.facturationAutomatiqueDepuis, vide.alerte], [null, null], 'réglage vide : aucune alerte de passage');
        assert.ok(vide.periodesSansFacture.every((p) => p.avantActivation === true), 'réglage vide : toute période due est « avant l’activation »');
      } finally {
        await reglerDepuis(M0());
      }
    });

    // ==================================================================================================================
    // Critère 13 : gardes en base ; contraintes de la table des passages.
    // ==================================================================================================================

    // N5 : une facture « SYSTEME » est créée par le compte système, et seulement par lui ; une facture du compte système est une
    // facture (et non un avoir) d'origine CONTRAT_RECURRENT ; au journal d'une facture, le compte système n'écrit que
    // CREATION_BROUILLON et EMISSION. Chaque refus a son témoin admis, qui ne diffère que par la valeur éprouvée (une insertion
    // refusée pour une autre raison ne prouverait rien). Écarte une garde à sens unique (type sans compte, ou compte sans type),
    // une garde qui ignorerait l'origine, et un journal ouvert au compte système pour toute action.
    test('gardes en base : facture « SYSTEME » du seul compte système, d’origine CONTRAT_RECURRENT ; journal du compte système limité à CREATION_BROUILLON et EMISSION ; chaque refus a son témoin admis', async () => {
      assert.ok(nominal.contrats, 'dépend des contrats du critère 3');
      const contrat = nominal.contrats.n1;
      const echeance = premierDuMois(b.jour, 1);
      const facture = (creeParType, createdById, origine = 'CONTRAT_RECURRENT') => [origine === 'CONTRAT_RECURRENT'
        ? `INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc",
          "origine", "contratRecurrentId", "echeanceDebut", "periodeDebut", "periodeFin", "datePrestation", "creeParType", "createdById", "updatedAt")
          VALUES ($1, $2, 'TEST SQL K-2a', 'BROUILLON', 'FACTURE', $3::date, $3::date, 100, 20, 120, 'CONTRAT_RECURRENT', $4, $5::date, $5::date, $5::date, $5::date, $6, $7, now())`
        : `INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc",
          "origine", "motifHorsAffaire", "creeParType", "createdById", "updatedAt", "contratRecurrentId", "echeanceDebut")
          VALUES ($1, $2, 'TEST SQL K-2a', 'BROUILLON', 'FACTURE', $3::date, $3::date, 100, 20, 120, 'HORS_AFFAIRE', 'TEST hors affaire K-2a', $6, $7, now(), $4, $5::date)`,
      [randomUUID(), b.client.id, J(), origine === 'CONTRAT_RECURRENT' ? contrat.id : null, origine === 'CONTRAT_RECURRENT' ? echeance : null, creeParType, createdById]];
      const essai = (requete) => b.essaiSql([requete], { immediat: false });
      // Témoins admis.
      assert.equal(await essai(facture('SYSTEME', COMPTE_SYSTEME.id)), null, 'facture d’échéance du compte système : admise');
      assert.equal(await essai(facture('SUPERADMIN', b.secours.id)), null, 'facture d’échéance d’un compte : admise');
      assert.equal(await essai(facture('SUPERADMIN', b.secours.id, 'HORS_AFFAIRE')), null, 'facture hors affaire d’un compte : admise');
      // Refus.
      for (const [quoi, requete] of [
        ['type SYSTEME par un autre compte', facture('SYSTEME', b.secours.id)],
        ['compte système sous un autre type', facture('SUPERADMIN', COMPTE_SYSTEME.id)],
        ['compte système sans type', facture(null, COMPTE_SYSTEME.id)],
        ['type SYSTEME sans compte', facture('SYSTEME', null)],
        ['facture du compte système d’une autre origine', facture('SYSTEME', COMPTE_SYSTEME.id, 'HORS_AFFAIRE')],
      ]) {
        const refus = await essai(requete);
        assert.ok(refus, `${quoi} : refusée en base`);
        assert.notEqual(refus.code, '23505', `${quoi} : refusée par la garde, et non par un index (${JSON.stringify(refus)})`);
        assert.notEqual(refus.code, '23502', `${quoi} : refusée par la garde, et non par une colonne obligatoire (${JSON.stringify(refus)})`);
      }
      // Avoir du compte système : refusé ; même avoir d'un compte : admis (témoin).
      const factureOrigine = nominal.factures['n1-p1'];
      const avoir = (creeParType, createdById) => [`INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "statut", "type", "factureOrigineId", "dateEmission", "dateEcheance",
        "totalHt", "totalTva", "totalTtc", "origine", "contratRecurrentId", "creeParType", "createdById", "updatedAt")
        VALUES ($1, $2, 'TEST SQL K-2a', 'BROUILLON', 'AVOIR', $3, $4::date, $4::date, 1, 0.2, 1.2, 'CONTRAT_RECURRENT', $5, $6, $7, now())`,
      [randomUUID(), b.client.id, factureOrigine.id, J(), contrat.id, creeParType, createdById]];
      const avoirTemoin = await essai(avoir('SUPERADMIN', b.secours.id));
      const avoirSysteme = await essai(avoir('SYSTEME', COMPTE_SYSTEME.id));
      assert.ok(avoirSysteme, 'avoir du compte système : refusé');
      assert.ok(avoirTemoin === null || avoirTemoin.message !== avoirSysteme.message, `avoir : refusé pour une autre raison que son témoin (${JSON.stringify(avoirTemoin)} / ${JSON.stringify(avoirSysteme)})`);

      // Journal d'une facture : le compte système n'écrit que CREATION_BROUILLON et EMISSION ; un compte, toute action (témoin).
      const journal = (acteurId, action) => [`INSERT INTO "JournalFacture" ("id", "factureId", "acteurId", "action", "detail") VALUES ($1, $2, $3, $4, 'TEST K-2a')`, [randomUUID(), factureOrigine.id, acteurId, action]];
      const ACTIONS = ['CREATION_BROUILLON', 'EMISSION', 'ANNULATION', 'CREATION_AVOIR', 'CREATION_AVOIR_PARTIEL', 'REGLEMENT_AFFECTE', 'REGLEMENT_CONTREPASSE',
        'MODIFICATION_BROUILLON', 'MODIFICATION_BROUILLON_ECHEANCE', 'MODIFICATION_BROUILLON_LIGNE', 'ABANDON_BROUILLON'];
      for (const action of ACTIONS) {
        const admise = ['CREATION_BROUILLON', 'EMISSION'].includes(action);
        const systeme = await essai(journal(COMPTE_SYSTEME.id, action));
        if (admise) assert.equal(systeme, null, `compte système, ${action} : admise`);
        else assert.ok(systeme, `compte système, ${action} : refusée`);
        assert.equal(await essai(journal(b.secours.id, action)), null, `compte de secours, ${action} : admise (témoin)`);
      }
    });

    // Table des passages (comme ExecutionGenerationVisites) : un passage automatique est au nom du compte système, avec la clé de
    // son jour ; un passage manuel au nom d'un compte autre que le compte système, sans clé ; compteur positif ou nul ; statut
    // connu ; clé du jour unique ; aucune clé étrangère vers les comptes (un compte supprimé ne fait pas perdre la trace).
    test('table des passages : cohérence du déclenchement, de la clé du jour, de l’auteur, du compteur et du statut ; clé du jour unique ; aucune clé étrangère vers les comptes', async () => {
      const passage = ({ declenchement = 'MANUEL', cle = null, auteurId = 'un-compte', auteurNom = 'Quelqu’un', statut = 'REUSSIE', facturesEmises = 0, jour = '2001-02-03' } = {}) => [
        `INSERT INTO "${TABLE_PASSAGES}" ("id", "jour", "declenchement", "cleJourAutomatique", "auteurId", "auteurNom", "statut", "facturesEmises") VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8)`,
        [randomUUID(), jour, declenchement, cle, auteurId, auteurNom, statut, facturesEmises]];
      const essai = (...requetes) => b.essaiSql(requetes);
      assert.equal(await essai(passage()), null, 'passage manuel : admis');
      assert.equal(await essai(passage({ declenchement: 'AUTOMATIQUE', cle: '2001-02-03', auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom })), null, 'passage automatique : admis');
      for (const [quoi, extra] of [
        ['automatique, clé d’un autre jour', { declenchement: 'AUTOMATIQUE', cle: '2001-02-04', auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom }],
        ['automatique sans clé', { declenchement: 'AUTOMATIQUE', cle: null, auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom }],
        ['automatique par un compte', { declenchement: 'AUTOMATIQUE', cle: '2001-02-03' }],
        ['automatique sans compte', { declenchement: 'AUTOMATIQUE', cle: '2001-02-03', auteurId: null, auteurNom: COMPTE_SYSTEME.nom }],
        ['manuel par le compte système', { auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom }],
        ['manuel avec une clé', { cle: '2001-02-03' }],
        ['manuel sans compte', { auteurId: null }],
        ['compteur négatif', { facturesEmises: -1 }],
        ['statut inconnu', { statut: 'INCONNU' }],
        ['déclenchement inconnu', { declenchement: 'AUTRE' }],
      ]) {
        const refus = await essai(passage(extra));
        assert.ok(refus, `${quoi} : refusé`);
        assert.notEqual(refus.code, '23505', `${quoi} : refusé par la cohérence, et non par l’index (${JSON.stringify(refus)})`);
      }
      const automatiqueDuJour = passage({ declenchement: 'AUTOMATIQUE', cle: '2001-02-03', auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom });
      const double = await essai(automatiqueDuJour, passage({ declenchement: 'AUTOMATIQUE', cle: '2001-02-03', auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom }));
      assert.equal(double?.code, '23505', `clé du jour en double : ${JSON.stringify(double)}`);
      const { rows } = await b.sql.query(`SELECT conname FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'f'`, [`"${TABLE_PASSAGES}"`]);
      assert.deepEqual(rows, [], 'aucune clé étrangère');
    });

    // ==================================================================================================================
    // Critère 14 : concurrence.
    // ==================================================================================================================

    // Une création manuelle de la même période pendant le passage : une seule facture. Le verrou du contrat est tenu par le test ;
    // le passage et la création l'attendent tous deux, dans un ordre puis dans l'autre. Quel que soit celui qui passe d'abord, la
    // période n'a qu'une facture ; l'autre reçoit le refus « déjà facturée » (création manuelle 409) ou laisse la période (passage
    // réussi, période non émise par Iris, sans échec technique). Écarte deux factures pour une période, un 500, un passage en échec
    // sur la course.
    for (const ordre of ['passage d’abord', 'création manuelle d’abord']) {
      test(`concurrence (${ordre}) : création manuelle de la même période pendant le passage, une seule facture ; l’autre reçoit « déjà facturée » ou laisse la période, sans échec`, async () => {
        await reglerDepuis(M0());
        const s = b.suffixe();
        const contrat = await b.creerContrat({ ...ABO(M0()), libelle: `TEST K-2a course ${s}`, lignes: [ligne(`TEST Course ${s}`, '100', M0())] });
        const apercu = await b.ok(b.apercu(contrat.id, M0()));
        const sequence = await b.sequence(annee());
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${contrat.id} FOR UPDATE`, { contexte: 'verrou du contrat tenu par le test' });
        let rPassage; let rCreation;
        try {
          const lancerCreation = () => b.creer(contrat.id, M0(), { totalHtAttendu: apercu.totalHt }, b.par('AD')).then((r) => r);
          const lancerPassage = () => lancer(b.par('AT')).then((r) => r);
          const premier = ordre === 'passage d’abord' ? lancerPassage() : lancerCreation();
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'le premier attend le verrou du contrat');
          const second = ordre === 'passage d’abord' ? lancerCreation() : lancerPassage();
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'le second attend aussi');
          tenue.liberer();
          await tenue.fin;
          const [r1, r2] = await Promise.all([premier, second]);
          [rPassage, rCreation] = ordre === 'passage d’abord' ? [r1, r2] : [r2, r1];
        } finally {
          tenue.liberer();
          await tenue.fin.catch(() => {});
        }
        assert.equal(rPassage.status, 201, JSON.stringify(rPassage.body));
        const passage = normaliser(passageDe(rPassage.body));
        assert.deepEqual([passage.statut, passage.erreurs], ['REUSSIE', []], 'la course n’est pas une erreur technique');
        const ids = await factureDePeriode(contrat.id, M0());
        assert.equal(ids.length, 1, 'une seule facture pour la période');
        const f = await factureEnBase(ids[0]);
        if (f.creeParType === COMPTE_SYSTEME.type) {
          assert.equal(f.statut, 'EMISE');
          assert.deepEqual([rCreation.status, rCreation.body?.error], [409, REFUS.dejaFacturee], 'création manuelle : déjà facturée');
          assert.equal(await b.sequence(annee()), sequence + 1);
        } else {
          assert.equal(rCreation.status, 201, JSON.stringify(rCreation.body));
          assert.deepEqual([f.statut, f.createdById], ['BROUILLON', b.comptes.AD.id]);
          // Réponse (c) de Claude Code du 22-12-2026 : une période facturée par un autre entre la lecture et le verrou est ignorée,
          // ni facture ni refus.
          assert.deepEqual(refuseesDe(passage, contrat.id), [], `passage : période ignorée, sans refus : ${JSON.stringify(passage.periodesRefusees)}`);
          assert.equal(await b.sequence(annee()), sequence, 'aucun numéro consommé');
        }
        assert.equal((await b.echeancesDuContrat(contrat.id)).length, 1, 'une seule échéance figée');
      });
    }

    // Audit des droits de #981 (T2) : ordre des verrous du passage (paramétrage comptable, puis contrat) face à l'émission à la
    // demande d'un brouillon du même contrat (paramétrage comptable, facture, société, puis contrat en partage). Le test tient le
    // verrou du paramétrage comptable ; l'émission l'attend la première, puis le passage. Libérés, l'émission passe, puis le
    // passage : aucun interblocage, chacun réussit. Écarte un passage qui prendrait le verrou du contrat avant celui du
    // paramétrage comptable (interblocage avec l'émission, qui tient le second et attend le premier).
    test('verrous : émission à la demande d’un brouillon du contrat pendant le passage, sans interblocage ; les deux réussissent', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const contrat = await b.creerContrat({ ...ABO(Mm1()), libelle: `TEST K-2a verrous ${s}`, lignes: [ligne(`TEST Verrous ${s}`, '100', Mm1())] });
      const brouillon = await b.facturer(contrat.id, Mm1(), { auth: b.par('AD') });
      const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT pg_advisory_xact_lock(814086)::text`, { contexte: 'verrou du paramétrage comptable tenu par le test' });
      let rEmission; let rPassage;
      try {
        const emission = b.emettre(brouillon.id, b.par('AD')).then((r) => r);
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'l’émission attend le verrou du paramétrage comptable');
        const passage = lancer(b.par('AD')).then((r) => r);
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'le passage attend aussi');
        tenue.liberer();
        await tenue.fin;
        [rEmission, rPassage] = await Promise.all([emission, passage]);
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.equal(rEmission.status, 200, `émission à la demande : ${JSON.stringify(rEmission.body)}`);
      assert.equal(rPassage.status, 201, `passage : ${JSON.stringify(rPassage.body)}`);
      const p = normaliser(passageDe(rPassage.body));
      assert.deepEqual([p.statut, p.erreurs], ['REUSSIE', []], 'aucun interblocage ni erreur technique');
      const ids = await factureDePeriode(contrat.id, M0());
      assert.equal(ids.length, 1, 'une facture pour la période du mois');
      const f = await factureEnBase(ids[0]);
      assert.deepEqual([f.creeParType, f.statut], [COMPTE_SYSTEME.type, 'EMISE'], 'facture du mois émise par Iris');
      assert.equal((await factureEnBase(brouillon.id)).statut, 'EMISE', 'brouillon du mois précédent émis à la demande');
    });

    // ==================================================================================================================
    // Critère 15 : purge.
    // ==================================================================================================================

    // Lot K-2c (réponse de Nelson du 22-12-2026 à Q-981-4, 10:32:15 UTC : « Dix ans, comme les factures » ; C5 : règle (d),
    // comptée depuis le début du passage) : un passage n'est plus purgé selon la durée des données sans lien comptable (V-K2-8 de
    // K-2a, remplacé). Sa conservation de dix ans se compte comme celle du journal des factures (conservation_dix_ans_echue) :
    // elle n'échoit jamais tant que l'exercice de son jour n'est pas connu. La base de ce fichier n'a aucun exercice comptable :
    // ni un passage de l'année A-6 (purgé par la règle de K-2a), ni un passage de l'année A-12 (purgé par une règle de dix ans
    // qui se passerait de l'exercice) ne sont purgés, et chacun refuse sa suppression en base. Les déclencheurs de K-2c sont
    // éprouvés ici sur des passages réels : un passage terminé ne se modifie plus ; un passage en cours ne reçoit que sa fin, son
    // statut et son bilan ; la table ne se vide pas. La purge à dix ans, avec des exercices, et le fuseau de la Martinique (B1 du
    // contrôle avant le code) : conservation-journaux.test.mjs.
    test('purge (K-2c) : sans exercice comptable connu, aucun passage n’est échu, ni de l’année A-6 (règle de K-2a écartée) ni de l’année A-12 ; suppression refusée en base ; passage terminé non modifiable, passage en cours limité à sa fin, son statut et son bilan ; table non vidable', async () => {
      assert.ok(nominal.passageAutomatique, 'dépend du passage automatique du critère 3');
      assert.equal(Number((await b.sql.query('SELECT count(*)::int AS n FROM "ExerciceComptable"')).rows[0].n), 0, 'témoin : aucun exercice comptable dans la base du banc');
      const inserer = async (jour, statut = 'REUSSIE') => {
        const id = randomUUID();
        await b.sql.query(`INSERT INTO "${TABLE_PASSAGES}" ("id", "jour", "declenchement", "auteurId", "auteurNom", "statut", "debut", "fin")
          VALUES ($1, $2::date, 'MANUEL', $3, $4, $5, $6::timestamp, $7::timestamp)`, [id, jour, b.secours.id, b.secours.name, statut, `${jour} 06:00:00`, statut === 'EN_COURS' ? null : `${jour} 06:05:00`]);
        return id;
      };
      const a6 = await inserer(`${A() - 6}-06-15`);
      const a12 = await inserer(`${A() - 12}-06-15`);
      const enCours = await inserer(`${A() - 12}-03-01`, 'EN_COURS');
      const ids = [a6, a12, enCours, nominal.passageAutomatique.id];
      const echus = (await b.sql.query(`SELECT "id", "conservation_dix_ans_echue"("debut") AS echu FROM "${TABLE_PASSAGES}" WHERE "id" = ANY($1::text[])`, [ids])).rows;
      assert.deepEqual(echus.map((r) => r.echu), ids.map(() => false), 'exercice inconnu : conservation non échue');
      const supprimees = await conservation.purgerDonneesEchues();
      assert.equal(supprimees[TABLE_PASSAGES], 0, `aucun passage purgé : ${JSON.stringify(supprimees)}`);
      const presents = (await b.sql.query(`SELECT "id" FROM "${TABLE_PASSAGES}" WHERE "id" = ANY($1::text[])`, [ids])).rows.map((r) => r.id);
      assert.deepEqual(trie(presents), trie(ids), 'tous gardés');

      // Déclencheurs (essais annulés : rien ne reste).
      const refus = async (requete, valeurs, message, quoi) => {
        const r = await b.essaiSql([[requete, valeurs]]);
        assert.ok(r, `${quoi} : refusé`);
        assert.deepEqual([r.code, r.message], ['P0001', message], `${quoi} : refusé par le déclencheur`);
      };
      const SUPPRESSION = 'Passage de la facturation automatique : il ne se supprime qu\'une fois sa durée de conservation échue.';
      const TERMINE = 'Passage de la facturation automatique terminé : il ne se modifie plus.';
      const IDENTITE = 'Passage de la facturation automatique : seuls sa fin, son statut et son bilan se renseignent.';
      for (const id of ids) await refus(`DELETE FROM "${TABLE_PASSAGES}" WHERE "id" = $1`, [id], SUPPRESSION, `suppression de ${id}`);
      for (const [quoi, set] of [['statut', '"statut" = \'ECHEC\''], ['bilan', '"facturesEmises" = 9'], ['refus', '"periodesRefusees" = \'[]\'::jsonb'], ['fin', '"fin" = now()']]) {
        await refus(`UPDATE "${TABLE_PASSAGES}" SET ${set} WHERE "id" = $1`, [nominal.passageAutomatique.id], TERMINE, `passage terminé, ${quoi}`);
      }
      // Passage en cours : sa fin, son statut et son bilan se renseignent (témoin admis) ; ce qui l'identifie, non.
      assert.equal(await b.essaiSql([[`UPDATE "${TABLE_PASSAGES}" SET "fin" = now(), "statut" = 'ECHEC', "facturesEmises" = 2,
        "periodesRefusees" = '[{"motif":"TEST"}]'::jsonb, "erreurs" = '[{"message":"TEST"}]'::jsonb WHERE "id" = $1`, [enCours]]]), null, 'passage en cours : fin, statut et bilan admis');
      for (const [quoi, set] of [['jour', `"jour" = '${A() - 12}-03-02'::date`], ['auteur', '"auteurId" = \'un-autre\''], ['nom de l’auteur', '"auteurNom" = \'Un autre\''],
        ['début', '"debut" = now()'], ['identifiant', `"id" = '${randomUUID()}'`], ['déclenchement', `"declenchement" = 'AUTOMATIQUE', "cleJourAutomatique" = '${A() - 12}-03-01', "auteurId" = '${COMPTE_SYSTEME.id}'`]]) {
        await refus(`UPDATE "${TABLE_PASSAGES}" SET ${set} WHERE "id" = $1`, [enCours], IDENTITE, `passage en cours, ${quoi}`);
      }
      const vidage = await b.essaiSql([[`TRUNCATE "${TABLE_PASSAGES}"`, []]]);
      assert.equal(vidage?.code, 'P0001', `vidage refusé par le déclencheur : ${JSON.stringify(vidage)}`);
      assert.match(vidage.message, new RegExp(`Vidage de « ${TABLE_PASSAGES} » interdit`));
      assert.equal((await passageEnBase(enCours)).statut, 'EN_COURS', 'essais annulés');
      assert.equal((await conservation.purgerDonneesEchues())[TABLE_PASSAGES], 0, 'seconde purge : rien');
    });

    // ==================================================================================================================
    // Variable FACTURATION_AUTOMATIQUE et minuteur.
    // ==================================================================================================================

    // Règle permanente 3 et conception : `FACTURATION_AUTOMATIQUE=0` arrête le minuteur sur ce serveur (E2E, outil de rendu), et
    // l'état le dit ; le passage manuel reste possible. Sans la variable, le minuteur fait une vérification dès son démarrage :
    // le passage automatique du jour est enregistré. Écarte un minuteur qui tournerait malgré la variable, et une variable qui
    // bloquerait aussi le passage manuel.
    // Lot K-2c : le passage automatique du jour J (critère 3) ne se supprime plus (déclencheur : conservation de dix ans non échue).
    // Le minuteur est donc démarré sous une horloge figée (`mock.timers`, `Date` seulement : les minuteries et la base restent
    // réelles) au midi de J-2, jour rendu non ouvré le temps du test : sa vérification immédiate consigne le passage automatique
    // de J-2, sans rien émettre (une facture datée de J-2 après celles de J romprait la chronologie de la numérotation).
    test('FACTURATION_AUTOMATIQUE=0 : minuteur arrêté (aucun passage automatique), état « minuteur inactif », passage manuel possible ; sans elle, passage automatique dès le démarrage du minuteur', async () => {
      const variable = process.env.FACTURATION_AUTOMATIQUE;
      const j2 = ajouterJours(J(), -2);
      await reglerDepuis(M0());
      try {
        process.env.FACTURATION_AUTOMATIQUE = '0';
        assert.equal(fa.minuteurFacturationActif(), false);
        assert.equal((await lireEtat()).minuteurActif, false);
        const passagesAvant = await compterPassages();
        assert.equal(fa.demarrerFacturationAutomatique(), null, 'aucun minuteur');
        await new Promise((fin) => setTimeout(fin, 300));
        assert.equal(await compterPassages(), passagesAvant, 'aucun passage automatique');
        const manuel = await passageManuel();
        assert.equal(manuel.statut, 'REUSSIE', 'passage manuel possible');
        process.env.FACTURATION_AUTOMATIQUE = ' 1 ';
        assert.equal(fa.minuteurFacturationActif(), true, 'toute autre valeur : minuteur actif');
        delete process.env.FACTURATION_AUTOMATIQUE;
        assert.equal(fa.minuteurFacturationActif(), true);
        assert.equal((await lireEtat()).minuteurActif, true);
        assert.equal(await passagesDuJour(j2), 0, 'témoin : aucun passage automatique de J-2');
        const sequence = await b.sequence(annee());
        await sousCalendrier(sauf(j2), [], async () => {
          let minuteur = null;
          mock.timers.enable({ apis: ['Date'], now: midi(j2) });
          try {
            minuteur = fa.demarrerFacturationAutomatique();
            assert.ok(minuteur, 'minuteur démarré');
            let passage = null;
            for (let tour = 0; tour < 200 && !passage?.fin; tour += 1) {
              await new Promise((fin) => setTimeout(fin, 50));
              passage = (await b.sql.query(`SELECT "declenchement", "statut", "facturesEmises", "fin" FROM "${TABLE_PASSAGES}" WHERE "cleJourAutomatique" = $1`, [j2])).rows[0] ?? null;
            }
            assert.deepEqual([passage?.declenchement, passage?.statut, passage?.facturesEmises], ['AUTOMATIQUE', 'JOUR_NON_OUVRE', 0], 'passage du jour enregistré dès le démarrage');
          } finally {
            if (minuteur) clearInterval(minuteur);
            mock.timers.reset();
          }
        });
        assert.equal(await b.sequence(annee()), sequence, 'aucun numéro consommé');
      } finally {
        if (variable === undefined) delete process.env.FACTURATION_AUTOMATIQUE; else process.env.FACTURATION_AUTOMATIQUE = variable;
      }
    });

    // ==================================================================================================================
    // Lot K-2b (PR #984) : suite de chaque période due sans facture (`repriseAutomatique`).
    // ==================================================================================================================

    // Cadrage de K-2b (corps de la PR #984, « Serveur » ; N4 du contrôle avant fusion de #981) : chaque période due sans facture de
    // l'état porte `repriseAutomatique`, vrai si le passage la facturera (réglage actif, date prévue au plus tôt le jour
    // d'activation, statut « À facturer », aucune facture de tout statut sur la période : même lecture que la sélection du
    // passage), faux sinon, à facturer à la main (réponse de Nelson du 22-12-2026, 07:07:11 UTC : « Les lister, à facturer à la
    // main » ; choix C1 et C3 de K-2). Contrats du test, tous abonnements mensuels à échoir à 100 € :
    //  - BORD, du dernier jour de M-1 : sa première période (un jour), prévue la veille de l'activation, reste à la main ; sa période
    //    de M0, prévue le jour même de l'activation (M0), est reprise par Iris (bord admis) ;
    //  - ABANDONNÉ : brouillon de M0 abandonné, statut « À facturer », jamais repris (une facture a existé) ;
    //  - ANNULÉ : facture de M0 émise puis annulée par un avoir total, « Annulée, à refacturer » ;
    //  - PARTIELLE : facture de M0 émise puis ligne ajoutée, « Complément à facturer » ;
    //  - BROUILLON : brouillon de M0 en cours, non listé (ni repris).
    // L'état est lu avant le passage, réglage vide puis réglage au premier jour de M0, par l'administration et par chaque
    // assistante technique (même lecture : `repriseAutomatique` ne dépend pas du périmètre du lecteur) ; puis un passage manuel
    // facture exactement les périodes annoncées « reprises », et aucune autre de ces contrats.
    // Lectures écartées (chacune ferait échouer un attendu) : `!avantActivation` seul (ABANDONNÉ, ANNULÉ et PARTIELLE seraient
    // repris) ; le statut « À facturer » sans la recherche d'une facture de tout statut (ABANDONNÉ repris) ; une comparaison
    // stricte à la date d'activation (BORD M0 non repris) ou large dans l'autre sens (BORD du dernier jour de M-1 repris) ; un
    // réglage vide lu comme une activation sans date (toute période reprise).
    test('K-2b — état : « repriseAutomatique » vraie pour une période « À facturer » prévue au plus tôt le jour d’activation (bord compris) et jamais facturée, fausse sinon (réglage vide, prévue avant l’activation, brouillon abandonné, « Annulée, à refacturer », « Complément à facturer ») ; même lecture pour l’assistante technique ; le passage suivant facture exactement les périodes annoncées reprises', async () => {
      const s = b.suffixe();
      const veilleM0 = ajouterJours(M0(), -1);
      const nouveau = (nom, debut = M0()) => b.creerContrat({ ...ABO(debut), libelle: `TEST K-2b ${nom} ${s}`, lignes: [ligne(`TEST K-2b ${nom} ${s}`, '100', debut)] });
      const bord = await nouveau('bord', veilleM0);
      const abandonne = await nouveau('abandonné');
      const brouillonAbandonne = await b.facturer(abandonne.id, M0());
      await b.ok(b.appeler('post', `/factures/${brouillonAbandonne.id}/abandon`, { motif: 'TEST abandon du brouillon K-2b' }));
      const annule = await nouveau('annulé');
      const emiseAnnulee = await b.facturer(annule.id, M0());
      await b.emise(emiseAnnulee.id);
      await b.ok(b.avoirTotal(emiseAnnulee.id));
      const partielle = await nouveau('partielle');
      await b.emise((await b.facturer(partielle.id, M0())).id);
      await b.ok(b.ajouterLigne(partielle.id, ligne(`TEST K-2b ligne ajoutée ${s}`, '20', M0())), 201);
      const brouillon = await nouveau('brouillon');
      await b.facturer(brouillon.id, M0());
      const noms = new Map([[bord.id, 'BORD'], [abandonne.id, 'ABANDONNÉ'], [annule.id, 'ANNULÉ'], [partielle.id, 'PARTIELLE'], [brouillon.id, 'BROUILLON']]);
      const contrats = [bord, abandonne, annule, partielle, brouillon];
      // [contrat, début, date prévue, statut, avant l'activation, reprise automatique], triées par contrat puis début.
      const cle = (p) => `${p[0]} ${p[1]}`;
      const lire = async (auth) => (await lireEtat(auth)).periodesSansFacture.filter((p) => noms.has(p.contrat.id))
        .map((p) => [noms.get(p.contrat.id), p.periodeDebut, p.dateFacturationPrevue, p.statutFacturation, p.avantActivation, p.repriseAutomatique])
        .sort((x, y) => (cle(x) < cle(y) ? -1 : cle(x) > cle(y) ? 1 : 0));
      const ligneAttendue = (nom, debut, statut, avant, reprise) => [nom, debut, debut, statut, avant, reprise];
      try {
        // 1. Réglage vide : rien n'est repris, tout est « avant l'activation ».
        await reglerDepuis(null);
        const attenduVide = [
          ligneAttendue('ABANDONNÉ', M0(), 'A_FACTURER', true, false),
          ligneAttendue('ANNULÉ', M0(), 'ANNULEE_A_REFACTURER', true, false),
          ligneAttendue('BORD', veilleM0, 'A_FACTURER', true, false),
          ligneAttendue('BORD', M0(), 'A_FACTURER', true, false),
          ligneAttendue('PARTIELLE', M0(), 'COMPLEMENT_A_FACTURER', true, false),
        ];
        assert.deepEqual(await lire(), attenduVide, 'réglage vide : aucune période reprise par Iris');
        for (const code of ASSISTANTES) assert.deepEqual(await lire(b.par(code)), attenduVide, `${code} : réglage vide`);

        // 2. Réglage au premier jour de M0 : seule la période de M0 de BORD (prévue le jour d'activation, jamais facturée) est reprise.
        await reglerDepuis(M0());
        const attenduActif = [
          ligneAttendue('ABANDONNÉ', M0(), 'A_FACTURER', false, false),
          ligneAttendue('ANNULÉ', M0(), 'ANNULEE_A_REFACTURER', false, false),
          ligneAttendue('BORD', veilleM0, 'A_FACTURER', true, false),
          ligneAttendue('BORD', M0(), 'A_FACTURER', false, true),
          ligneAttendue('PARTIELLE', M0(), 'COMPLEMENT_A_FACTURER', false, false),
        ];
        assert.deepEqual(await lire(), attenduActif, 'réglage actif depuis M0 : seule BORD de M0 est reprise');
        for (const code of ASSISTANTES) assert.deepEqual(await lire(b.par(code)), attenduActif, `${code} : même lecture que l’administration`);

        // 3. Le passage facture exactement les périodes annoncées reprises (BORD de M0), sans refus ni erreur pour ces contrats.
        const avant = new Map();
        for (const c of contrats) avant.set(c.id, await toutesFacturesDuContrat(c.id));
        assert.equal(avant.get(bord.id).length, 0, 'BORD : aucune facture avant le passage');
        const passage = await passageManuel();
        assert.equal(passage.statut, 'REUSSIE', `passage réussi : ${JSON.stringify(passage.erreurs)}`);
        for (const c of contrats) {
          assert.deepEqual(refuseesDe(passage, c.id), [], `${noms.get(c.id)} : non refusé`);
          assert.deepEqual(passage.erreurs.filter((e) => e.contratId === c.id), [], `${noms.get(c.id)} : sans erreur`);
        }
        const facturesBord = await toutesFacturesDuContrat(bord.id);
        assert.deepEqual(facturesBord.map((f) => [f.type, f.statut, f.creeParType, f.createdById, jourDe(f.echeanceDebut)]),
          [['FACTURE', 'EMISE', COMPTE_SYSTEME.type, COMPTE_SYSTEME.id, M0()]], 'BORD : une seule facture, celle de M0, créée et émise par Iris ; rien pour le dernier jour de M-1');
        for (const c of [abandonne, annule, partielle, brouillon]) {
          assert.deepEqual(await toutesFacturesDuContrat(c.id), avant.get(c.id), `${noms.get(c.id)} : aucune facture de plus`);
        }

        // 4. Après le passage : BORD de M0 n'est plus listée ; les autres restent à facturer à la main.
        assert.deepEqual(await lire(), attenduActif.filter((p) => !(p[0] === 'BORD' && p[1] === M0())), 'après le passage');
      } finally {
        // Réglage des tests précédents. Les contrats restent : aucun n'a de période refusée, et ceux qui portent une facture ne
        // s'annulent pas (REFUS_ANNULATION_FACTUREE).
        await reglerDepuis(M0());
      }
    });

    // K-2b, audit des montants de #984 (T1) : une période « d'avant l'activation » se lit sur sa date prévue, comme la sélection
    // du passage (periodesAFacturer : date prévue au plus tôt le jour d'activation), et non sur son début. Abonnement mensuel à
    // terme échu commencé le premier jour de M-1 : sa période de M-1 commence avant l'activation, réglée ici au dernier jour de
    // M-1, mais elle est prévue ce jour-là (terme échu : date prévue = fin de période). L'état l'annonce reprise et le passage la
    // facture. Lecture écartée : « avant l'activation » lu sur le début de la période (période annoncée « à facturer à la main »,
    // et facturée quand même par Iris). Seule la période de M-1 est relue (le dernier jour du mois, celle de M0 est due aussi).
    test('K-2b — état : une période à terme échu commencée avant l’activation et prévue le jour d’activation est annoncée reprise, et le passage la facture', async () => {
      const s = b.suffixe();
      const finMm1 = ajouterJours(M0(), -1);
      const echu = await b.creerContrat({ ...ABO(Mm1(), { terme: 'ECHU' }), libelle: `TEST K-2b échu ${s}`, lignes: [ligne(`TEST K-2b échu ${s}`, '100', Mm1())] });
      const periodeMm1 = async () => (await lireEtat()).periodesSansFacture.filter((p) => p.contrat.id === echu.id && p.periodeDebut === Mm1())
        .map((p) => [p.periodeDebut, p.dateFacturationPrevue, p.statutFacturation, p.avantActivation, p.repriseAutomatique]);
      try {
        await reglerDepuis(finMm1);
        assert.deepEqual(await periodeMm1(), [[Mm1(), finMm1, 'A_FACTURER', false, true]], 'période de M-1, prévue le jour d’activation : reprise par Iris');
        const passage = await passageManuel();
        assert.deepEqual(refuseesDe(passage, echu.id), [], 'échu : non refusé');
        const facturees = (await toutesFacturesDuContrat(echu.id)).filter((f) => jourDe(f.echeanceDebut) === Mm1());
        assert.deepEqual(facturees.map((f) => [f.type, f.statut, f.creeParType, f.createdById]), [['FACTURE', 'EMISE', COMPTE_SYSTEME.type, COMPTE_SYSTEME.id]], 'période de M-1 facturée par Iris');
        assert.deepEqual(await periodeMm1(), [], 'période de M-1 sortie des périodes dues sans facture');
      } finally {
        await reglerDepuis(M0());
      }
    });

    // ==================================================================================================================
    // Lot K-2c (PR #986) : calendrier de la société, jour non ouvré, signal du brouillon, alertes.
    // ==================================================================================================================

    // C1 et C2 (choix par défaut, à confirmer) : à l'installation, du lundi au vendredi et les onze jours fériés légaux (relus en
    // base par `before`, avant le réglage du fichier) ; `PUT /api/parametres` accepte `joursOuvres` (au moins un jour, entiers de
    // 1 à 7) et `joursFeries` (codes de la liste fermée, liste vide admise), rangés dans l'ordre de la semaine et de la liste, sans
    // doublon ; chaque refus en 400 avec son texte, sans écriture ; administration seule (403 à l'assistante technique et aux
    // autres types, 401 par clé ou sans session) ; chaque changement journalisé avec sa valeur d'avant et d'après
    // (REGLAGES/PARAMETRES/MODIFICATION), rien si rien ne change ; CHECK en base. Écarte : une liste vide de jours ouvrés admise
    // (plus aucune facture ne s'émettrait) ; un jour 0 ou 8, une chaîne « 1 », un nombre décimal ; un code de jour férié inventé
    // ou en minuscules ; l'ordre ou les doublons de la saisie gardés (et journalisés comme un changement) ; un réglage ouvert à
    // l'assistante technique.
    test('K-2c — calendrier : valeurs de l’installation ; réglage par l’administration seule (400 hors liste, sans écriture ; 403 ; 401) ; rangé sans doublon ; liste vide de jours fériés admise ; journal avant et après ; CHECK en base', async () => {
      assert.deepEqual(calendrierInstallation, { joursOuvres: [1, 2, 3, 4, 5], joursFeries: FERIES_LEGAUX }, 'installation : du lundi au vendredi, onze jours fériés légaux');
      const calendrierLu = async () => {
        const p = await b.ok(b.appeler('get', '/parametres'));
        return { joursOuvres: p.joursOuvres, joursFeries: p.joursFeries };
      };
      assert.deepEqual(await calendrierLu(), { joursOuvres: TOUS_LES_JOURS, joursFeries: [] }, 'GET /api/parametres');
      const regler = (corps, auth = b.par('SA')) => b.appeler('put', '/parametres', corps, auth);
      for (const valeur of [[], [0], [8], [1, 8], ['1'], [1.5], [null], [1, '2'], '1', 1, null, {}, true]) {
        await b.refuse(() => regler({ joursOuvres: valeur }), 400, TEXTES.refusJoursOuvres, `joursOuvres ${JSON.stringify(valeur)}`);
      }
      for (const valeur of [['PAQUES'], ['NOEL', 'noel'], [null], [1], ['JOUR_DE_L_AN', 'FETE_DES_MERES'], 'NOEL', null, {}, true]) {
        await b.refuse(() => regler({ joursFeries: valeur }), 400, TEXTES.refusJoursFeries, `joursFeries ${JSON.stringify(valeur)}`);
      }
      // Un champ refusé annule aussi l'autre champ du même corps.
      await b.refuse(() => regler({ joursOuvres: [1, 2], joursFeries: ['INCONNU'] }), 400, TEXTES.refusJoursFeries, 'jours ouvrés admis, jours fériés refusés');
      for (const code of [...ASSISTANTES, ...AUTRES_TYPES]) {
        await b.refuse(() => regler({ joursOuvres: [1, 2, 3] }, b.par(code)), 403, REFUS_ADMINISTRATEURS, `${code} : réglage du calendrier`);
      }
      const cleAuth = await cle();
      await b.refuse(() => regler({ joursOuvres: [1, 2, 3] }, cleAuth), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => regler({ joursOuvres: [1, 2, 3] }, null), 401, REFUS.authentification, 'sans session');
      // C6 : les paramètres restent fermés à l'assistante technique, qui lit le calendrier dans l'état (test suivant).
      await b.refuse(() => b.appeler('get', '/parametres', undefined, b.par('AT')), 403, REFUS_ADMINISTRATEURS, 'AT : lecture des paramètres');
      assert.deepEqual(await calendrierEnBase(), { joursOuvres: TOUS_LES_JOURS, joursFeries: [] }, 'rien n’a changé');

      const journalCalendrier = async () => (await b.sql.query(`SELECT "auteurId", "domaine", "type", "action", "avant", "apres" FROM "JournalAdministration"
        WHERE "type" = 'PARAMETRES' AND ("apres" ? 'joursOuvres' OR "apres" ? 'joursFeries') ORDER BY "createdAt", "id"`)).rows;
      const nombre = (await journalCalendrier()).length;
      try {
        // Saisie dans le désordre, avec doublons : rangée et dédoublonnée, rendue, écrite et journalisée ainsi.
        const rendu = await b.ok(regler({ joursOuvres: [5, 1, 3, 3], joursFeries: ['NOEL', 'JOUR_DE_L_AN', 'NOEL', 'SAINT_ETIENNE'] }, b.par('AD')));
        const range = { joursOuvres: [1, 3, 5], joursFeries: ['JOUR_DE_L_AN', 'NOEL', 'SAINT_ETIENNE'] };
        assert.deepEqual({ joursOuvres: rendu.joursOuvres, joursFeries: rendu.joursFeries }, range, 'réponse : rangée, sans doublon');
        assert.deepEqual(await calendrierEnBase(), range, 'en base');
        assert.deepEqual(await calendrierLu(), range, 'GET /api/parametres');
        let journal = await journalCalendrier();
        assert.equal(journal.length, nombre + 1, 'changement journalisé');
        assert.deepEqual(journal.at(-1), { auteurId: b.comptes.AD.id, domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION',
          avant: { joursOuvres: TOUS_LES_JOURS, joursFeries: [] }, apres: range }, 'avant et après');
        // La même valeur, saisie autrement : rien ne change, rien n'est journalisé.
        await b.ok(regler({ joursOuvres: [3, 5, 1], joursFeries: ['SAINT_ETIENNE', 'NOEL', 'JOUR_DE_L_AN'] }, b.par('DIR')));
        assert.equal((await journalCalendrier()).length, nombre + 1, 'rien ne change : rien au journal');
        // Un seul champ : l'autre garde sa valeur ; aucun jour férié : admis ; seul le champ changé est journalisé.
        await b.ok(regler({ joursFeries: [] }, b.par('AD-COM')));
        assert.deepEqual(await calendrierEnBase(), { joursOuvres: [1, 3, 5], joursFeries: [] });
        journal = await journalCalendrier();
        assert.deepEqual([journal.length, journal.at(-1).auteurId, journal.at(-1).avant, journal.at(-1).apres],
          [nombre + 2, b.comptes['AD-COM'].id, { joursFeries: range.joursFeries }, { joursFeries: [] }], 'aucun jour férié : journalisé');
        // Un seul jour ouvré, puis les sept et les treize jours fériés : admis.
        await b.ok(regler({ joursOuvres: [7] }));
        assert.deepEqual((await calendrierEnBase()).joursOuvres, [7], 'un seul jour ouvré (le dimanche)');
        await b.ok(regler({ joursOuvres: [7, 6, 5, 4, 3, 2, 1], joursFeries: [...FERIES_TOUS].reverse() }));
        assert.deepEqual(await calendrierEnBase(), { joursOuvres: TOUS_LES_JOURS, joursFeries: FERIES_TOUS }, 'sept jours, treize jours fériés, rangés');
      } finally {
        await reglerCalendrierSql(TOUS_LES_JOURS, []);
      }

      // CHECK en base : témoin admis, puis chaque valeur hors règle refusée par la contrainte du calendrier (et non par une autre).
      const essai = (ouvres, feries) => b.essaiSql([['UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[] WHERE "id" = \'singleton\'', [ouvres, feries]]]);
      assert.equal(await essai([1], FERIES_TOUS), null, 'témoin : un jour ouvré, les treize jours fériés');
      assert.equal(await essai(TOUS_LES_JOURS, []), null, 'témoin : sept jours ouvrés, aucun jour férié');
      for (const [quoi, ouvres, feries] of [
        ['aucun jour ouvré', [], []], ['jour 0', [0, 1], []], ['jour 8', [1, 8], []], ['jour nul', [1, null], []], ['huit jours (doublon)', [1, 1, 2, 3, 4, 5, 6, 7], []],
        ['jour férié inventé', [1], ['PAQUES']], ['jour férié en minuscules', [1], ['noel']], ['jour férié nul', [1], [null]],
      ]) {
        const refus = await essai(ouvres, feries);
        assert.equal(refus?.constraint, 'Parametres_calendrier_check', `${quoi} : refusé par la contrainte du calendrier (${JSON.stringify(refus)})`);
      }
    });

    // C3 (choix par défaut, à confirmer) et C6 : un jour non ouvré, le passage manuel est refusé en 409, avec le texte qui donne le
    // prochain jour ouvré, sans rien écrire (pas même la ligne du passage), pour chaque compte qui peut le lancer ; l'état dit
    // « jour non ouvré », donne le prochain jour ouvré et le calendrier, à l'administration comme aux assistantes techniques, qui
    // le lisent là (les paramètres leur restent fermés). Aujourd'hui est rendu non ouvré en retirant son jour de la semaine, puis
    // aussi celui du lendemain (le prochain jour ouvré est alors le surlendemain). Écarte un passage manuel admis un jour non
    // ouvré (factures émises un dimanche) ; un refus qui écrirait la ligne du passage ; un prochain jour ouvré pris au lendemain
    // sans lire le calendrier.
    test('K-2c — jour non ouvré : passage manuel refusé en 409 avec le prochain jour ouvré, sans écriture (administration, assistantes techniques) ; état « jour non ouvré », prochain jour ouvré et calendrier lus par chacun', async () => {
      await reglerDepuis(M0());
      const demain = ajouterJours(J(), 1);
      const surlendemain = ajouterJours(J(), 2);
      for (const [ouvres, prochain] of [[sauf(J()), demain], [sauf(J(), demain), surlendemain]]) {
        await sousCalendrier(ouvres, [], async () => {
          for (const code of [...ADMINISTRATION, ...ASSISTANTES]) {
            await b.refuse(() => lancer(b.par(code)), 409, TEXTES.jourNonOuvre(fr(J()), fr(prochain)), `${code} : passage manuel un jour non ouvré`);
            const lu = await lireEtat(b.par(code));
            assert.deepEqual([lu.aujourdhui, lu.jourOuvre, lu.prochainJourOuvre, lu.calendrier], [J(), false, prochain, { joursOuvres: ouvres, joursFeries: [] }], `${code} : état d’un jour non ouvré`);
          }
        });
      }
      // De nouveau ouvré : passage manuel admis, état « ouvré ».
      const lu = await lireEtat(b.par('AT'));
      assert.deepEqual([lu.jourOuvre, lu.prochainJourOuvre], [true, null]);
      assert.equal((await passageManuel(b.par('AT'))).statut, 'REUSSIE', 'jour ouvré : passage manuel admis');
    });

    // Q-981-1 (« Le jour ouvré suivant ») et C3 : un jour non ouvré, le passage automatique est consigné (statut JOUR_NON_OUVRE, au
    // nom du compte système, clé du jour consommée, clos, sans bilan : ni facture, ni refus, ni erreur), sans rien écrire d'autre ;
    // un second appel ce jour-là ne fait rien. La période prévue ce jour-là est facturée au passage du jour ouvré suivant, et datée
    // de ce jour (décision 3, « La date du jour de l'émission »). Ici, J-1 est rendu non ouvré (comme un samedi) et J reste ouvré
    // (comme le lundi) ; le passage automatique de J-1 est joué maintenant, avec l'instant de midi de J-1 en argument ; celui du
    // jour ouvré est un passage manuel (la clé de J est consommée par le critère 3), qui facture exactement les périodes que l'état
    // annonce reprises, dont celle de J-1. Écarte une facture émise le jour non ouvré ; une facture datée de sa date prévue (J-1) ;
    // une période d'un jour non ouvré jamais facturée ; un passage du jour non ouvré non consigné (l'alerte du minuteur sonnerait)
    // ou laissé « en cours » (alerte d'interruption).
    test('K-2c — jour non ouvré : passage automatique consigné sans bilan ni facture (« jour non ouvré », clé du jour consommée, clos) ; la période prévue ce jour-là est facturée au jour ouvré suivant, datée de ce jour', async () => {
      const veille = ajouterJours(J(), -1);
      const s = b.suffixe();
      const contrat = await b.creerContrat({ ...ABO(veille), libelle: `TEST K-2c période du jour non ouvré ${s}`, lignes: [ligne(`TEST K-2c jour non ouvré ${s}`, '100', veille)] });
      try {
        // Activation la veille : la période prévue la veille est due, même si J est le premier jour du mois.
        await reglerDepuis(veille);
        const sequence = await b.sequence(annee());
        assert.equal(await passagesDuJour(veille), 0, 'témoin : aucun passage automatique de J-1');
        await sousCalendrier(sauf(veille), [], async () => {
          const avant = await b.empreinte();
          const passage = normaliser(await automatique(midi(veille)));
          assert.deepEqual(tablesChangees(avant, await b.empreinte()), [TABLE_PASSAGES], 'seule la ligne du passage est écrite');
          assert.deepEqual(
            [passage.declenchement, jourDe(passage.cleJourAutomatique), passage.jour, passage.auteurId, passage.auteurNom, passage.statut, passage.facturesEmises, passage.periodesRefusees, passage.erreurs],
            ['AUTOMATIQUE', veille, veille, COMPTE_SYSTEME.id, COMPTE_SYSTEME.nom, 'JOUR_NON_OUVRE', 0, [], []], 'passage consigné sans bilan');
          assert.ok(passage.fin && passage.debut && passage.fin >= passage.debut, 'passage clos (jamais « interrompu »)');
          const enBase = await passageEnBase(passage.id);
          assert.deepEqual([enBase.statut, enBase.cleJourAutomatique, enBase.facturesEmises, enBase.periodesRefusees, enBase.erreurs, !!enBase.fin], ['JOUR_NON_OUVRE', veille, 0, [], [], true], 'consigné en base');
          const apres = await b.empreinte();
          assert.equal(await automatique(midi(veille)), null, 'second appel du jour : rien');
          assert.equal(await automatique(new Date(midi(veille).getTime() + 3_600_000)), null, 'une heure plus tard : rien');
          assert.deepEqual(tablesChangees(apres, await b.empreinte()), [], 'rien n’est écrit');
        });
        assert.deepEqual(await toutesFacturesDuContrat(contrat.id), [], 'rien le jour non ouvré');
        assert.equal(await b.sequence(annee()), sequence, 'aucun numéro consommé le jour non ouvré');
        // Jour ouvré suivant (J) : la période de J-1 est annoncée reprise, puis facturée, datée de J.
        const annoncees = (await lireEtat()).periodesSansFacture.filter((p) => p.repriseAutomatique);
        assert.ok(annoncees.some((p) => p.contrat.id === contrat.id && p.periodeDebut === veille && p.dateFacturationPrevue === veille), `période de J-1 annoncée reprise : ${JSON.stringify(annoncees.map((p) => [p.contrat.libelle, p.periodeDebut]))}`);
        const suivant = await passageManuel();
        assert.deepEqual([suivant.statut, suivant.facturesEmises, suivant.periodesRefusees, suivant.erreurs], ['REUSSIE', annoncees.length, [], []], 'le passage du jour ouvré facture les périodes annoncées');
        assert.equal(await b.sequence(annee()), sequence + annoncees.length);
        const [id] = await factureDePeriode(contrat.id, veille);
        assert.ok(id, 'période de J-1 facturée');
        const f = await factureEnBase(id);
        assert.deepEqual([f.statut, f.creeParType, f.periodeDebut, f.dateEmission, f.dateEcheance], ['EMISE', COMPTE_SYSTEME.type, veille, J(), ajouterJours(J(), DELAI_PAIEMENT)], 'facture du jour ouvré suivant, datée de ce jour');
      } finally {
        await reglerDepuis(M0());
      }
    });

    // C2 (choix par défaut, à confirmer) : un jour férié retenu n'est pas ouvré, même un jour ouvré de la semaine ; un jour férié
    // non retenu l'est. Passage automatique du 11-11 de l'année précédente (instant de midi passé en argument), « Armistice »
    // retenu : consigné « jour non ouvré » (non retenu, il serait ouvré : témoin lu dans l'état, sans passage, qui émettrait des
    // factures datées de ce jour passé). Jours de 2027 et 2028 lus par l'état (instant passé en argument, lecture seule), au
    // calendrier de l'installation (Pâques 2027 : dimanche 28-03), puis aux treize jours fériés (Alsace-Moselle). Écarte : les
    // jours fériés ignorés, ou les mobiles calculés sur une autre date de Pâques ; le vendredi saint retenu hors Alsace-Moselle ;
    // un prochain jour ouvré qui ne saute que le week-end (lundi de Pâques, 29-03-2027) ou que le jour férié (Noël le lundi
    // 25-12-2028, suivi de la Saint-Étienne).
    test('K-2c — jours fériés : un jour férié retenu n’est pas ouvré (passage automatique du 11-11 consigné « jour non ouvré ») ; jours mobiles de Pâques, jours fixes, Alsace-Moselle ; prochain jour ouvré au-delà d’un week-end et d’un jour férié', async () => {
      await reglerDepuis(M0());
      const armistice = `${A() - 1}-11-11`;
      const lire = async (iso) => {
        const e = await fa.etatFacturationAutomatique('SUPERADMIN', midi(iso));
        return [e.aujourdhui, e.jourOuvre, e.prochainJourOuvre];
      };
      assert.deepEqual(await lire(armistice), [armistice, true, null], 'témoin : Armistice non retenu, jour ouvré');
      await sousCalendrier(TOUS_LES_JOURS, ['ARMISTICE'], async () => {
        assert.deepEqual(await lire(armistice), [armistice, false, ajouterJours(armistice, 1)], 'Armistice retenu : non ouvré');
        assert.equal(await passagesDuJour(armistice), 0, 'témoin : aucun passage de ce jour');
        const avant = await b.empreinte();
        const p = normaliser(await automatique(midi(armistice)));
        assert.deepEqual(tablesChangees(avant, await b.empreinte()), [TABLE_PASSAGES], 'seule la ligne du passage est écrite');
        assert.deepEqual([p.statut, p.jour, jourDe(p.cleJourAutomatique), p.facturesEmises, p.periodesRefusees, p.erreurs], ['JOUR_NON_OUVRE', armistice, armistice, 0, [], []], 'passage du jour férié consigné');
      });
      await sousCalendrier([1, 2, 3, 4, 5], FERIES_LEGAUX, async () => {
        for (const [jour, ouvre, prochain, quoi] of [
          ['2027-03-26', true, null, 'vendredi saint : non retenu à l’installation'],
          ['2027-03-27', false, '2027-03-30', 'samedi : prochain jour ouvré après le lundi de Pâques'],
          ['2027-05-06', false, '2027-05-07', 'Ascension (jeudi 06-05-2027)'],
          ['2027-05-17', false, '2027-05-18', 'lundi de Pentecôte (17-05-2027)'],
          ['2027-07-14', false, '2027-07-15', '14 juillet (mercredi)'],
          ['2027-12-24', true, null, 'vendredi 24-12-2027 : ouvré'],
          ['2027-12-25', false, '2027-12-27', 'Noël, un samedi'],
          ['2027-01-01', false, '2027-01-04', '1er janvier, un vendredi'],
          ['2028-12-25', false, '2028-12-26', 'Noël, un lundi : la Saint-Étienne n’est pas retenue'],
        ]) assert.deepEqual(await lire(jour), [jour, ouvre, prochain], quoi);
      });
      await sousCalendrier([1, 2, 3, 4, 5], FERIES_TOUS, async () => {
        assert.deepEqual(await lire('2027-03-26'), ['2027-03-26', false, '2027-03-30'], 'Alsace-Moselle : vendredi saint retenu');
        assert.deepEqual(await lire('2028-12-25'), ['2028-12-25', false, '2028-12-27'], 'Alsace-Moselle : Noël, puis Saint-Étienne');
      });
      assert.deepEqual(await lire('2028-12-25'), ['2028-12-25', true, null], 'sept jours ouvrés, aucun jour férié : Noël ouvré');
    });

    // Q-981-3 (« Ne pas l'émettre, la lister ») et C4 : le passage lit les signaux du brouillon qu'il vient de créer, avec les
    // fonctions de la liste des factures (lieu des travaux, type de client et pays, facture électronique) ; s'il en porte un, il
    // ne l'émet pas : la période est refusée, motif « Iris n’émet pas une facture dont le brouillon porte un signal ; à
    // corriger : » (N-986-7 de l'avis de l'expert-comptable sur #986) suivi des signaux, dans cet ordre, séparés par une
    // espace ; rien n'est écrit que la ligne du passage (ni brouillon, ni numéro) ; le passage est réussi ; l'état liste la
    // période, reprise (le passage suivant la retentera), pour l'administration comme pour l'assistante
    // technique ; un second passage la refuse encore. Le signal levé (contrat de maintenance rattaché, adresse électronique de
    // facturation renseignée), le passage suivant émet la facture, au numéro suivant. Le signal de la facture électronique compte
    // même contrôle désactivé (témoin de `before`). Le signal ne bloque pas la facture émise à la main. Contrats mensuels à échoir
    // du jour J, 100 € HT :
    //  - LIEU : maintenance d'un client particulier, sans contrat de maintenance rattaché (signal du lieu des travaux seul) ;
    //  - PAYS : client « B2B UE » dont le site de facturation est en France (signal du type et du pays seul) ;
    //  - FE : client « B2B France » sans adresse électronique de facturation (signal de la facture électronique seul, BT-49) ;
    //  - DEUX : client « B2B France » sans BT-49, site en Belgique (type et pays, puis facture électronique).
    // Chaque motif attendu est comparé aux signaux que la liste des factures montre sur un brouillon jumeau (même client, même
    // période, créé à la main puis abandonné). Écarte : une facture émise malgré le signal ; un brouillon laissé par Iris ; un
    // numéro consommé ; le seul premier signal, ou un autre ordre ; le signal de la facture électronique ignoré quand le contrôle
    // est désactivé ; un passage en échec ; une période sortie de la liste (perdue) ou annoncée « à la main ».
    test('K-2c — signal du brouillon : période refusée sans facture ni numéro, motif « Iris n’émet pas une facture dont le brouillon porte un signal ; à corriger : » suivi des signaux dans l’ordre de la liste ; passage réussi ; période listée, reprise, refusée de nouveau ; signal levé, facturée au numéro suivant ; facture à la main non bloquée', async () => {
      await reglerDepuis(M0());
      const s = b.suffixe();
      const particulier = await clientDeType('PARTICULIER', 'particulier signal');
      const b2bUe = await clientDeType('B2B_UE', 'B2B UE site en France');
      const sansBt49 = await clientDeType('B2B_FRANCE', 'B2B France sans BT-49');
      const belge = await clientDeType('B2B_FRANCE', 'B2B France site en Belgique', { codePays: 'BE' });
      const contrat = (nom, client, type = ABO) => b.creerContrat({ ...type(J()), client, libelle: `TEST K-2c ${nom} ${s}`, lignes: [ligne(`TEST K-2c ${nom} ${s}`, '100', J())] });
      const signauxJumeau = async (nom, client, type) => {
        const jumeau = await contrat(`jumeau ${nom}`, client, type);
        const brouillon = await b.facturer(jumeau.id, J());
        const signaux = await signauxDeLaListe(brouillon.id);
        await b.ok(b.appeler('post', `/factures/${brouillon.id}/abandon`, { motif: 'TEST abandon du brouillon jumeau K-2c' }));
        return signaux;
      };
      const typePays = (type, pays) => `Type de client « ${type} » et pays du site de facturation « ${pays} » incohérents : vérifiez la fiche client avant d’émettre.`;
      const signaux = {
        lieu: await signauxJumeau('lieu', particulier, MAINT),
        pays: await signauxJumeau('pays', b2bUe),
        fe: await signauxJumeau('FE', sansBt49),
        deux: await signauxJumeau('deux signaux', belge),
      };
      assert.deepEqual(signaux.lieu, [enTete.SIGNAL_LIEU_TRAVAUX.ECHEANCE_SANS_CONTRAT_MAINTENANCE], 'LIEU : signal du lieu des travaux seul');
      assert.deepEqual(signaux.pays, [typePays('B2B UE', 'France')], 'PAYS : signal du type et du pays seul');
      assert.equal(signaux.fe.length, 1, `FE : un signal : ${JSON.stringify(signaux.fe)}`);
      assert.match(signaux.fe[0], /^Données manquantes pour la facture électronique : adresse électronique de facturation du client \(BT-49\)\./, 'FE : BT-49 seule');
      assert.equal(signaux.deux.length, 2, `DEUX : deux signaux : ${JSON.stringify(signaux.deux)}`);
      assert.equal(signaux.deux[0], typePays('B2B France', 'Belgique'), 'DEUX : type et pays d’abord');
      assert.match(signaux.deux[1], /^Données manquantes pour la facture électronique : adresse électronique de facturation du client \(BT-49\)/, 'DEUX : facture électronique ensuite');

      const lieu = await contrat('lieu', particulier, MAINT);
      const pays = await contrat('pays', b2bUe);
      const fe = await contrat('FE', sansBt49);
      const deux = await contrat('deux signaux', belge);
      const attendus = [
        [lieu, TEXTES.signal(...signaux.lieu)],
        [pays, TEXTES.signal(...signaux.pays)],
        [fe, TEXTES.signal(...signaux.fe)],
        [deux, `Iris n’émet pas une facture dont le brouillon porte un signal ; à corriger : ${signaux.deux[0]} ${signaux.deux[1]}`],
      ];
      const sequence = await b.sequence(annee());
      const verifierRefus = async (passage, quoi) => {
        assert.deepEqual([passage.statut, passage.facturesEmises, passage.erreurs], ['REUSSIE', 0, []], `${quoi} : passage réussi, rien d’émis`);
        for (const [c, motif] of attendus) {
          assert.deepEqual(refuseesDe(passage, c.id).map((p) => [p.periodeDebut, p.libelle, p.motif]), [[J(), c.libelle, motif]], `${quoi} : ${c.libelle}`);
          assert.deepEqual(await toutesFacturesDuContrat(c.id), [], `${quoi} : ${c.libelle}, aucune facture, pas même un brouillon`);
        }
        assert.deepEqual((await passageEnBase(passage.id)).periodesRefusees.filter((p) => attendus.some(([c]) => c.id === p.contratId)).map((p) => p.motif).sort(),
          attendus.map(([, motif]) => motif).sort(), `${quoi} : motifs consignés en base`);
        assert.equal(await b.sequence(annee()), sequence, `${quoi} : aucun numéro consommé`);
      };
      const avant = await b.empreinte();
      await verifierRefus(await passageManuel(b.par('AT')), 'premier passage');
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [TABLE_PASSAGES], 'seule la ligne du passage est écrite');
      for (const code of ['SA', 'AT']) {
        const listees = (await lireEtat(b.par(code))).periodesSansFacture.filter((p) => attendus.some(([c]) => c.id === p.contrat.id));
        assert.deepEqual(trie(listees.map((p) => [p.contrat.id, p.periodeDebut, p.statutFacturation, p.avantActivation, p.clientDesactive, p.repriseAutomatique].join(' '))),
          trie(attendus.map(([c]) => [c.id, J(), 'A_FACTURER', false, false, true].join(' '))), `${code} : périodes listées, reprises au passage suivant`);
      }
      await verifierRefus(await passageManuel(), 'second passage');

      // Signaux levés : contrat de maintenance rattaché (site du particulier) ; adresse électronique de facturation renseignée.
      const maintenance = await b.ok(b.appeler('post', '/contrats-maintenance', {
        clientId: particulier.id, titre: `TEST K-2c contrat de maintenance ${s}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025', siteId: particulier.site.id,
      }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${lieu.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST K-2c rattachement du contrat de maintenance' }));
      await completerFe(sansBt49);
      // PAYS : facturé à la main malgré le signal (il n'empêche que la facture émise par Iris) ; DEUX : annulé.
      const aLaMain = await b.emise((await b.facturer(pays.id, J())).id);
      assert.equal(rang(aLaMain.numero), sequence + 1, 'PAYS : émise à la main, numéro suivant');
      await annuler(deux);
      const leve = await passageManuel();
      assert.deepEqual([leve.statut, leve.facturesEmises, leve.periodesRefusees, leve.erreurs], ['REUSSIE', 2, [], []], 'signaux levés : LIEU et FE facturés');
      const rangs = [];
      for (const c of [lieu, fe]) {
        const ids = await factureDePeriode(c.id, J());
        assert.equal(ids.length, 1, `${c.libelle} : une facture`);
        const f = await factureEnBase(ids[0]);
        assert.deepEqual([f.statut, f.creeParType, f.dateEmission], ['EMISE', COMPTE_SYSTEME.type, J()], `${c.libelle} : émise par Iris, datée du jour`);
        rangs.push(String(rang(f.numero)));
      }
      assert.deepEqual(trie(rangs), trie([sequence + 2, sequence + 3].map(String)), 'numéros suivants, sans trou');
    });

    // Contrainte de cohérence de la table des passages (migration de K-2c) : le statut « jour non ouvré » n'est admis que pour un
    // passage automatique sans bilan (aucune facture, aucune période refusée, aucune erreur) ; jamais pour un passage manuel (C3 :
    // refusé ce jour-là). Chaque refus a son témoin admis, qui ne diffère que par le statut ou le déclenchement. Écarte un passage
    // « jour non ouvré » qui porterait des factures (bilan d'un jour où rien ne s'émet).
    test('K-2c — table des passages : « jour non ouvré » admis pour un passage automatique sans bilan ; refusé avec une facture, une période refusée ou une erreur, ou pour un passage manuel', async () => {
      const jour = '2001-03-04';
      const passage = ({ declenchement = 'AUTOMATIQUE', statut = 'JOUR_NON_OUVRE', facturesEmises = 0, periodesRefusees = '[]', erreurs = '[]' } = {}) => {
        const auto = declenchement === 'AUTOMATIQUE';
        return [`INSERT INTO "${TABLE_PASSAGES}" ("id", "jour", "declenchement", "cleJourAutomatique", "auteurId", "auteurNom", "statut", "facturesEmises", "periodesRefusees", "erreurs", "fin")
          VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, now())`,
        [randomUUID(), jour, declenchement, auto ? jour : null, auto ? COMPTE_SYSTEME.id : b.secours.id, auto ? COMPTE_SYSTEME.nom : b.secours.name, statut, facturesEmises, periodesRefusees, erreurs]];
      };
      const refusee = '[{"contratId":"x","motif":"TEST"}]';
      const erreur = '[{"contratId":"x","message":"TEST"}]';
      assert.equal(await b.essaiSql([passage()]), null, 'jour non ouvré, passage automatique sans bilan : admis');
      for (const [quoi, extra] of [['avec une facture', { facturesEmises: 1 }], ['avec une période refusée', { periodesRefusees: refusee }], ['avec une erreur', { erreurs: erreur }], ['passage manuel', { declenchement: 'MANUEL' }]]) {
        assert.equal(await b.essaiSql([passage({ ...extra, statut: extra.declenchement ? 'REUSSIE' : 'ECHEC' })]), null, `${quoi} : témoin admis sous un autre statut`);
        const refus = await b.essaiSql([passage(extra)]);
        assert.equal(refus?.constraint, 'ExecutionFacturationAutomatique_coherence_check', `${quoi} : refusé par la contrainte de cohérence (${JSON.stringify(refus)})`);
      }
    });

    // Lot K-2c : un jour non ouvré, le passage manuel est refusé ; l'alerte d'un passage en échec ou interrompu propose donc la
    // relance le prochain jour ouvré (« relancez-la le JJ-MM-AAAA, prochain jour ouvré »), et non le jour même ; un jour ouvré,
    // « relancez-la ». Passage interrompu : ligne « en cours » écrite en base, lue deux heures plus tard (instant passé à l'état) ;
    // passage en échec : ligne « échec » à deux erreurs écrite en base, devenue le dernier passage. Le jour lu est rendu non
    // ouvré, ainsi que son lendemain (le prochain jour ouvré n'est pas le lendemain). Écarte une alerte qui propose une relance
    // que le passage manuel refuserait ; un prochain jour ouvré pris au lendemain ; une date au format AAAA-MM-JJ.
    test('K-2c — alertes un jour non ouvré : échec et interruption proposent la relance le prochain jour ouvré (JJ-MM-AAAA) ; un jour ouvré, « relancez-la »', async () => {
      await reglerDepuis(M0());
      const interrompu = randomUUID();
      await b.sql.query(`INSERT INTO "${TABLE_PASSAGES}" ("id", "jour", "declenchement", "auteurId", "auteurNom", "statut") VALUES ($1, $2::date, 'MANUEL', $3, $4, 'EN_COURS')`, [interrompu, J(), b.secours.id, b.secours.name]);
      const plusTard = new Date(Date.now() + 2 * 3_600_000);
      const jourLu = jourSociete(plusTard);
      let lu = await fa.etatFacturationAutomatique('SUPERADMIN', plusTard);
      assert.deepEqual([lu.derniereExecution?.id, lu.jourOuvre, lu.alerte], [interrompu, true, TEXTES.alerteInterrompu(fr(J()))], 'jour ouvré : « relancez-la »');
      await sousCalendrier(sauf(jourLu, ajouterJours(jourLu, 1)), [], async () => {
        lu = await fa.etatFacturationAutomatique('SUPERADMIN', plusTard);
        const prochain = ajouterJours(jourLu, 2);
        assert.deepEqual([lu.jourOuvre, lu.prochainJourOuvre, lu.alerte], [false, prochain, TEXTES.alerteInterrompu(fr(J()), fr(prochain))], 'jour non ouvré : relance le prochain jour ouvré');
      });

      const echec = randomUUID();
      await b.sql.query(`INSERT INTO "${TABLE_PASSAGES}" ("id", "jour", "declenchement", "auteurId", "auteurNom", "statut", "fin", "erreurs")
        VALUES ($1, $2::date, 'MANUEL', $3, $4, 'ECHEC', now(), $5::jsonb)`, [echec, J(), b.secours.id, b.secours.name, JSON.stringify([
        { contratId: null, libelle: null, periodeDebut: null, message: 'TEST erreur 1' }, { contratId: null, libelle: null, periodeDebut: null, message: 'TEST erreur 2' }])]);
      lu = await lireEtat();
      assert.deepEqual([lu.derniereExecution?.id, lu.alerte], [echec, TEXTES.alerteEchec(fr(J()), 2)], 'jour ouvré : « Une fois la cause corrigée, relancez-la. »');
      await sousCalendrier(sauf(J(), ajouterJours(J(), 1)), [], async () => {
        const prochain = ajouterJours(J(), 2);
        for (const code of ['SA', 'AT']) {
          lu = await lireEtat(b.par(code));
          assert.deepEqual([lu.jourOuvre, lu.prochainJourOuvre, lu.alerte], [false, prochain, TEXTES.alerteEchec(fr(J()), 2, fr(prochain))], `${code} : jour non ouvré, relance le prochain jour ouvré`);
        }
      });
      // Un passage suivant devient le dernier passage : plus d'alerte.
      await passageManuel();
      assert.equal((await lireEtat()).alerte, null);
    });

    // B2 du contrôle avant le code de K-2c : le passage consigné d'un jour non ouvré n'est jamais le « dernier passage » affiché
    // (il n'a rien tenté : son bilan vide masquerait un échec ou des refus), même s'il est le plus récent ; il compte en revanche
    // comme passage automatique pour l'alerte du minuteur (sinon, chaque lundi, l'alerte « n'a pas tourné depuis » sonnerait pour
    // le vendredi). Passage automatique de J+2, jour rendu non ouvré, joué maintenant (instant de midi de J+2 en argument) : sa
    // ligne est la plus récente de la table. Le lendemain (J+3), aucune alerte de passage manquant (seule reste, le cas échéant,
    // celle des factures non transmises) ; le surlendemain (J+4), l'alerte date du jour non ouvré. Dernier test du fichier : la clé
    // de J+2 reste consommée. Écarte un dernier passage lu sans exclure ce statut ; un passage du jour non ouvré ignoré par
    // l'alerte du minuteur (alerte datée de J dès J+3).
    test('K-2c — passage d’un jour non ouvré : jamais affiché comme dernier passage, même le plus récent ; compté comme passage automatique pour l’alerte du minuteur', async () => {
      await reglerDepuis(M0());
      const dernier = await passageManuel();
      const j2 = ajouterJours(J(), 2);
      let jno;
      await sousCalendrier(sauf(j2), [], async () => {
        jno = normaliser(await automatique(midi(j2)));
      });
      assert.deepEqual([jno.statut, jno.jour, jno.declenchement], ['JOUR_NON_OUVRE', j2, 'AUTOMATIQUE'], 'passage du jour non ouvré consigné');
      assert.ok(jno.debut >= dernier.debut, 'témoin : la ligne du jour non ouvré est la plus récente');
      for (const code of ['SA', 'AT']) {
        const lu = await lireEtat(b.par(code));
        assert.equal(lu.derniereExecution?.id, dernier.id, `${code} : dernier passage affiché, celui qui a tenté de facturer`);
        assert.equal(lu.derniereExecutionAutomatique?.id, jno.id, `${code} : dernier passage automatique, jour non ouvré compris`);
      }
      const nonTransmises = (await lireEtat()).facturesAEnvoyer.length;
      const auJour = async (iso) => fa.etatFacturationAutomatique('SUPERADMIN', midi(iso));
      const j3 = await auJour(ajouterJours(J(), 3));
      assert.equal(j3.alerte, nonTransmises ? TEXTES.alerteNonEnvoyees(nonTransmises) : null, 'lendemain du jour non ouvré : aucune alerte de passage manquant');
      const j4 = await auJour(ajouterJours(J(), 4));
      if (process.env.FACTURATION_AUTOMATIQUE?.trim() !== '0') {
        assert.equal(j4.alerte, TEXTES.alerteAbsent(fr(j2)), 'surlendemain : alerte datée du jour non ouvré');
      } else {
        assert.equal(j4.alerte, nonTransmises ? TEXTES.alerteNonEnvoyees(nonTransmises) : null, 'minuteur arrêté : pas d’alerte de passage manquant');
      }
    });

    // Audit des montants de #986 (remarque T1) : le jour ouvré se lit au jour civil de la société (fuseau de CompanySettings), et
    // non sur la date UTC de l'instant. Deux fuseaux où les deux dates diffèrent : Kiritimati (UTC+14 ; 12 h UTC le mardi
    // 07-01-2020 est le mercredi 08-01-2020 à 2 h, heure locale) et la Martinique (UTC−4 ; 2 h UTC le mercredi 15-01-2020 est le
    // mardi 14-01-2020 à 22 h, heure locale). Le jour de la semaine local est retiré du calendrier, celui de la date UTC reste
    // ouvré : l'état dit « jour non ouvré » au jour local, et le passage automatique de cet instant est consigné « jour non ouvré »
    // pour ce jour local, sans rien écrire d'autre. Jours passés (2020), sans période due : aucune clé du jour récente n'est
    // consommée. Écarte un jour ouvré lu sur la date UTC (passage « réussi » qui chercherait des périodes à facturer un jour non
    // ouvré ; état « ouvré »), en avance (UTC+14) comme en retard (UTC−4, fuseau négatif).
    test('K-2c — jour ouvré lu au fuseau de la société (Kiritimati, UTC+14 ; Martinique, UTC−4), et non sur la date UTC : état « jour non ouvré » et passage automatique consigné « jour non ouvré » au jour local', async () => {
      await reglerDepuis(M0());
      const { rows: [societe] } = await b.sql.query('SELECT "fuseauHoraire" FROM "CompanySettings" WHERE "id" = \'singleton\'');
      try {
        for (const [fuseau, instantIso, jourLocal, jourUtc] of [
          ['Pacific/Kiritimati', '2020-01-07T12:00:00.000Z', '2020-01-08', '2020-01-07'],
          ['America/Martinique', '2020-01-15T02:00:00.000Z', '2020-01-14', '2020-01-15'],
        ]) {
          await b.sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [fuseau]);
          const instant = new Date(instantIso);
          assert.equal(instant.toISOString().slice(0, 10), jourUtc, `${fuseau} : témoin, date UTC`);
          assert.notEqual(jourSemaine(jourLocal), jourSemaine(jourUtc), `${fuseau} : témoin, jours de la semaine différents`);
          await sousCalendrier(sauf(jourLocal), [], async () => {
            const e = await fa.etatFacturationAutomatique('SUPERADMIN', instant);
            assert.deepEqual([e.aujourdhui, e.jourOuvre, e.prochainJourOuvre], [jourLocal, false, ajouterJours(jourLocal, 1)], `${fuseau} : état au jour local, non ouvré`);
            assert.equal(await passagesDuJour(jourLocal), 0, `${fuseau} : témoin, aucun passage automatique de ce jour`);
            const avant = await b.empreinte();
            const p = normaliser(await automatique(instant));
            assert.deepEqual(tablesChangees(avant, await b.empreinte()), [TABLE_PASSAGES], `${fuseau} : seule la ligne du passage est écrite`);
            assert.deepEqual([p.statut, p.jour, jourDe(p.cleJourAutomatique), p.facturesEmises, p.periodesRefusees, p.erreurs],
              ['JOUR_NON_OUVRE', jourLocal, jourLocal, 0, [], []], `${fuseau} : passage du jour local consigné « jour non ouvré »`);
          });
        }
      } finally {
        await b.sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [societe.fuseauHoraire]);
      }
    });
  });
}
