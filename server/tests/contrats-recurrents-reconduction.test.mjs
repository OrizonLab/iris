// Lot (k), sous-lot K-3b-2 : information avant reconduction d'un contrat récurrent (code de la consommation, art. L215-1 ;
// issue #995). Spécification telle qu'implémentée au commit 5ca6c795 de la branche feat/k3b2-information-reconduction, lue avec
// son cadrage (/tmp/k3b2/cadrage.md), les corrections C1 à C6 et les notes N1 à N15 du contrôle de cohérence avant le code, qui
// priment sur le cadrage, et l'avis de l'expert-comptable du 23-12-2026 sur K-3b-2 (textes T-A2, T-A3, T-A6 et T-N1, statuts S1
// à S4, alerte, exemples E1a à E1d, L1 à L5 et F33991, réserves R-K3b2-2 à R-K3b2-4).
//
// Décision appliquée, mot pour mot : réponse de Nelson du 22-12-2026 (21:00:33 UTC) au choix 8, « Oui, liste et envoi noté »
// (commentaire 7967525427 de #995) : « Information avant reconduction, pour un particulier ou un non-professionnel seulement :
// Iris affiche la date de reconduction, la date limite de non-reconduction et la fenêtre légale d'information (de 3 mois à 1 mois
// avant la date limite), liste les contrats à informer dans cette fenêtre et note l'envoi (date, canal, compte) en ajout seul,
// avec une alerte s'il manque. »
//
// Choix retenus dans le code, testés tels quels (choix par défaut, à confirmer, corps de la PR) :
//  - reconductions suivies : la dernière atteinte (jusqu'à la suivante), les suivantes dont la fenêtre est ouverte, et toujours la
//    première à venir ; aucune après la date d'effet d'une résiliation notée qui la précède ;
//  - date limite : fonction unique de la résiliation (preavis.ts). Lot K-3 « préavis veille » : réponse de Nelson du 23-12-2026 à
//    06:48:57 UTC à la carte « Comment compter un préavis en mois, sachant qu'il fixe aussi la date limite de non-reconduction ? »,
//    « La veille du même jour » (commentaire 7983657576 de #995 ; « Date limite comme la fiche officielle (reconduction le 15-03,
//    préavis 1 mois : le 15-02) ») ; les exemples de l'avis sont écrits sous cette convention (sa colonne F33991), et « de date à
//    date », règle d'avant ce lot, est nommée comme lecture écartée ; dates recalculées à part (/tmp/k3pv/ctrl/verif_dates.py,
//    section 2 du contrôle de cohérence) ;
//  - aucune entrée au journal du contrat (C3, option A : la table en ajout seul est la trace) ;
//  - date d'envoi au plus tôt le plus ancien du début du contrat et de l'ouverture de la fenêtre, au plus tard aujourd'hui ;
//    référence facultative, de 3 à 100 caractères ; avertissement hors fenêtre confirmé par son texte exact (409
//    AVERTISSEMENT_A_CONFIRMER, comme K-2d) ; saisie et annulation refusées (409) sur un contrat non actif ; client « Particulier »
//    traité en consommateur même au régime « Non » (A5).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - droits : les six comptes de l'administration et de l'assistante technique ; 403 au message de la garde pour les sept autres
//    types ; 401 sans session, par un jeton d'un autre secret et par une clé d'intégration ; aucune route /api/v1 ;
//  - calendrier : exemples de l'avis au jour près (E1a à E1d, F33991, L1 à L5, bornes prudentes de R-K3b2-2), préavis long
//    (N-K3b2-3), reconductions suivies, résiliation qui arrête le calendrier, contrats concernés ou non, options incomplètes ;
//  - statuts S1 à S4, alerte et liste des reconductions à informer (R-K3b2-3 : seuls les envois non annulés datés dans la
//    fenêtre valent information ; R-1006-1 de l'avis de l'expert-comptable sur la PR #1006, option (a) : et seulement s'ils
//    annonçaient la date limite en vigueur, sinon mention « date limite annoncée … : à renouveler ») ;
//  - saisie : chaque refus et son ordre, avertissements T-A2 à confirmer, copie figée de la date limite et de la fenêtre ;
//    annulation motivée ; aucune entrée au journal ;
//  - résiliation : avertissement T-N1 (N-K3b2-1) et son inverse pour le défaut d'information ;
//  - base : déclencheur et contraintes de la migration 20261223060000_information_reconduction, en SQL direct.
//
// Dates : le jour de la société est figé par mock.timers (Date seulement), à midi à Paris ; une écriture n'est jouée qu'à des
// dates passées (le déclencheur compare la date d'envoi à l'horloge réelle de la base). Chaque date attendue est écrite en dur
// d'après l'avis, et comparée aussi à un témoin indépendant du code (règles de l'avis, section 4, recherchées jour par jour) ; le
// commentaire « Écarte » de chaque test nomme les lectures dont le résultat diffère.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, fr, jourSociete, lendemain } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-3b-2 : information avant reconduction d’un contrat récurrent (L215-1) — calendrier, envois notés, liste, alertes, gardes en base (réponse de Nelson du 22-12-2026, « Oui, liste et envoi noté »)';
const TABLE = 'InformationReconduction';

// Messages exacts (apostrophe typographique), relevés dans le code du lot au commit 5ca6c795 (contratsRecurrents/reconduction.ts,
// et la migration, apostrophe droite du SQL).
const REFUS = {
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  introuvable: 'Contrat récurrent introuvable.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  nonConcerne: 'L’information avant reconduction (code de la consommation, art. L215-1) ne vaut que pour un contrat actif à reconduction tacite d’un client consommateur ou non-professionnel.',
  canal: 'Choisissez le canal de l’envoi : lettre nominative dédiée ou courrier électronique dédié.',
  dateEnvoi: 'La date de l’envoi doit être valide au format JJ-MM-AAAA.',
  dateReconduction: 'Indiquez la date de la reconduction visée par l’envoi (JJ-MM-AAAA).',
  reference: 'La référence de l’envoi compte de 3 à 100 caractères, sans caractère de contrôle (ou laissez-la vide).',
  motif: 'Indiquez le motif de l’annulation de l’envoi (3 à 500 caractères, sans caractère de contrôle).',
  envoiIntrouvable: 'Envoi introuvable.',
  dejaAnnule: 'Cet envoi est déjà annulé.',
  confirmation: 'Confirmation de l’avertissement invalide : rouvrez le formulaire.',
  nonSuivie: (admises) => `Cette date n’est pas une reconduction suivie du contrat${admises.length ? ` : choisissez ${admises.length > 1 ? 'parmi ' : ''}${admises.join(', ')}` : ''}.`,
  future: (jourFr) => `L’envoi ne peut pas être daté après aujourd’hui, le ${jourFr}.`,
  avantDebut: (jourFr) => `L’envoi ne peut pas précéder le ${jourFr} (date de début du contrat ou ouverture de la fenêtre d’information).`,
  // Refus de la résiliation (resiliation.ts, lot K-3 « préavis veille »).
  effetAvantPreavis: (jourFr, mois) => `La date d’effet est au plus tôt le ${jourFr} (veille du même jour, ${mois} mois après la réception de la résiliation).`,
};
// Alertes des options incomplètes (R-K3b2-4 ; texte de l'avis pour le préavis).
const ALERTE = {
  preavis: 'Préavis non renseigné : la date limite de non-reconduction et la fenêtre d’information ne peuvent pas être calculées. Renseignez les options du contrat.',
  duree: 'Durée de reconduction non renseignée : les reconductions suivantes ne peuvent pas être calculées. Renseignez les options du contrat.',
};
// Textes de l'avis de l'expert-comptable du 23-12-2026, section 5, dates en JJ-MM-AAAA.
const TEXTES = {
  // T-A2-1 : trop tôt, fenêtre encore ouverte ou à venir.
  prematuree: (debut, fin, limite) => `L’information est prématurée : elle doit être adressée au plus tôt le ${debut}, trois mois avant la date limite de non-reconduction du ${limite} (code de la consommation, art. L215-1). Envoyez une nouvelle information entre le ${debut} et le ${fin}. Confirmez pour noter cet envoi tel qu’il a eu lieu.`,
  // T-A2-1 bis : trop tôt, fenêtre déjà close au moment de la saisie.
  prematureeClose: (debut, fin, limite, reconduction) => `L’information est prématurée : elle devait être adressée entre le ${debut} et le ${fin}, de trois mois à un mois avant la date limite de non-reconduction du ${limite} (code de la consommation, art. L215-1). Le client peut mettre fin gratuitement au contrat, à tout moment à compter du ${reconduction}, date de sa reconduction (même article, al. 2). Confirmez pour noter cet envoi tel qu’il a eu lieu.`,
  // T-A2-2 : trop tard, avant la date limite.
  tardive: (fin, limite, reconduction) => `L’information est tardive : elle devait être adressée au plus tard le ${fin}, un mois avant la date limite de non-reconduction du ${limite} (code de la consommation, art. L215-1). Le client peut mettre fin gratuitement au contrat, à tout moment à compter du ${reconduction}, date de sa reconduction (même article, al. 2). Confirmez pour noter cet envoi tel qu’il a eu lieu.`,
  // T-A2-3 : après la date limite.
  apresLimite: (limite, fin, reconduction) => `L’information est tardive : elle est adressée après la date limite de non-reconduction du ${limite}, alors qu’elle devait l’être au plus tard le ${fin} (code de la consommation, art. L215-1). Le client peut mettre fin gratuitement au contrat, à tout moment à compter du ${reconduction}, date de sa reconduction (même article, al. 2). Confirmez pour noter cet envoi tel qu’il a eu lieu.`,
  // Statuts S1 à S4 et alerte de la liste.
  aInformer: (debut, fin, prematuree) => `À informer entre le ${debut} et le ${fin}${prematuree ? ` (envoi du ${prematuree} prématuré : à renouveler)` : ''}`,
  informe: (jour) => `Informé le ${jour}`,
  tardiveStatut: (envoi, reconduction) => `Information tardive (envoi du ${envoi}) : le client peut mettre fin gratuitement au contrat, à tout moment à compter du ${reconduction}`,
  nonInforme: (fin) => `Aucune information conforme notée (délai passé le ${fin})`,
  alerte: (reconduction) => `Aucune information conforme n’est notée pour la reconduction du ${reconduction} : le client peut mettre fin gratuitement au contrat, à tout moment à compter de cette date (code de la consommation, art. L215-1, al. 2).`,
  // T-N1 (N-K3b2-1), et son inverse pour un défaut d'information noté alors qu'un envoi conforme existe (texte du code).
  tN1: (reconduction) => `Aucune information conforme n’est notée avant la reconduction du ${reconduction} : le client peut mettre fin gratuitement au contrat, à tout moment à compter de cette date (code de la consommation, art. L215-1, al. 2). S’il l’invoque, notez le motif « défaut d’information », sans préavis.`,
  defautInformationInforme: (reconduction) => `Un envoi conforme de l’information est noté pour la reconduction du ${reconduction} : vérifiez que le défaut d’information invoqué par le client est fondé.`,
};
// Messages du déclencheur (migration 20261223060000) et de la fonction commune du vidage (20261218170000).
const BASE = {
  sansAnnulation: 'Information avant reconduction : un envoi est noté sans annulation ; l\'annulation est une modification à part.',
  dateFuture: 'Information avant reconduction : la date d\'envoi est au plus tard aujourd\'hui.',
  annulationSeule: 'Information avant reconduction : seule l\'annulation motivée d\'un envoi non annulé est permise.',
  suppression: 'Information avant reconduction : un envoi noté ne se supprime pas (durée de conservation non décidée).',
  vidage: 'Vidage de « InformationReconduction » interdit (TRUNCATE) : une entrée ne se supprime qu\'une fois sa durée de conservation échue.',
};
const CLES_ENVOI = ['annulation', 'auteurNom', 'avertissement', 'canal', 'createdAt', 'dateEnvoi', 'dateLimite', 'dateReconduction', 'fenetreDebut', 'fenetreFin', 'id', 'reference'];
const CLES_RECONDUCTION = ['alerte', 'code', 'dateLimite', 'dateReconduction', 'fenetreDebut', 'fenetreFin', 'fenetreOuverte', 'libelle'];
const CLES_CALENDRIER = ['alerteOptions', 'aujourdhui', 'concerne', 'envois', 'reconductions'];
// Audit des droits de #1006, T1 : clés exactes d'une ligne « à informer » de la liste (la matrice des données n'y voit aucun
// élément) ; aucune autre donnée du contrat, du client ni des envois.
const CLES_LIGNE_A_INFORMER = ['alerte', 'client', 'code', 'contratId', 'dateLimite', 'dateReconduction', 'fenetreDebut', 'fenetreFin', 'fenetreOuverte', 'libelle', 'statut'];

// --- Témoin indépendant du code : règles de l'avis (section 4), recherchées jour par jour ---
const ajouterJours = (jourIso, n) => new Date(Date.parse(`${jourIso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// Ajout de n mois au même quantième, plafonné au dernier jour du mois (convention de l'avis, comme les autres calculs d'Iris).
const ajouterMois = (jourIso, n) => {
  const [a, m, j] = jourIso.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  const annee = Math.floor(total / 12); const mois = total % 12;
  const dernier = new Date(Date.UTC(annee, mois + 1, 0)).getUTCDate();
  return `${String(annee).padStart(4, '0')}-${String(mois + 1).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`;
};
// Effet au plus tôt d'une résiliation ordinaire reçue le jour `d` : « la veille du même jour » (réponse de Nelson du 23-12-2026),
// d + préavis (jour ramené au dernier jour du mois) − 1 jour ; sans préavis, d.
const effetVeilleDuMemeJour = (d, preavis) => (preavis === 0 ? d : ajouterJours(ajouterMois(d, preavis), -1));
// Lecture écartée (« de date à date », règle d'avant ce lot, R-1000-3) : d + préavis.
const effetDeDateADate = (d, preavis) => (preavis === 0 ? d : ajouterMois(d, preavis));
// Date limite : dernier jour de réception d'une demande dont l'effet tombe au plus tard la veille de la reconduction (A1).
function dateLimiteTemoin(reconduction, preavis, effet = effetVeilleDuMemeJour) {
  const borne = ajouterJours(reconduction, -1);
  let jour = borne;
  while (effet(jour, preavis) > borne) jour = ajouterJours(jour, -1);
  return jour;
}
// Fenêtre : premier jour s dont s + 3 mois atteint la date limite (R-K3b2-2), jusqu'à la date limite − 1 mois, plafonnée (P5).
function fenetreTemoin(limite) {
  let debut = ajouterJours(limite, -125);
  while (ajouterMois(debut, 3) < limite) debut = ajouterJours(debut, 1);
  return { debut, fin: ajouterMois(limite, -1) };
}
const temoin = (reconduction, preavis) => {
  const dateLimite = dateLimiteTemoin(reconduction, preavis);
  const { debut, fin } = fenetreTemoin(dateLimite);
  return { dateReconduction: reconduction, dateLimite, fenetreDebut: debut, fenetreFin: fin };
};
const jfr = (jourIso) => fr(jourIso);
// Instant figé : midi à Paris (10:00 UTC en été, 11:00 en hiver ; même jour civil dans les deux cas).
const midi = (jourIso) => Date.parse(`${jourIso}T10:00:00Z`);
// Reconduction suivie attendue, avec son statut.
const suivie = (dates, code, libelle, fenetreOuverte, alerte = null) => ({ ...dates, code, libelle, fenetreOuverte, alerte });
// Instant posé par la base entre deux lectures de son horloge ; une milliseconde de marge, les colonnes étant en TIMESTAMPTZ(3)
// (arrondi) et les instants lus par pg tronqués à la milliseconde (même aide que factures-transmissions.test.mjs).
const entre = (instant, debut, fin) => instant.getTime() >= debut.getTime() - 1 && instant.getTime() <= fin.getTime() + 1;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3b2');
    const auteur = (code) => (code === 'SA' ? { ...b.secours, email: 'secours@iris.test' } : b.comptes[code]);
    const nomCopie = (code) => auteur(code).name?.trim() || auteur(code).email;
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];

    // --- Horloge figée (mock.timers sur Date seulement), remise dans un finally ; les jetons du banc sont sans expiration ---
    const sousHorloge = async (jourIso, corps) => {
      mock.timers.enable({ apis: ['Date'], now: midi(jourIso) });
      try { return await corps(); } finally { mock.timers.reset(); }
    };

    // --- Données ---
    const nouveauClient = async (typeClient, libelle) => b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-3b-2 ${libelle} ${b.suffixe()}`, ...(typeClient ? { typeClient } : {}) }), 201);
    let clientConsommateur = null;
    // Contrat récurrent à reconduction tacite (abonnement mensuel à échoir, sans ligne) ; par défaut : engagement et reconduction de
    // 12 mois, régime « Oui » d'un client entreprise (contrat concerné), préavis à donner.
    const contrat = async ({ client = null, debut, engagement = 12, tacite = true, reconduction, preavis, regime = true, libelle } = {}) => {
      const pour = client ?? (clientConsommateur ??= await nouveauClient('B2B_FRANCE', 'régime oui'));
      const corps = { client: pour, libelle: libelle ?? `TEST Contrat K-3b-2 ${b.suffixe()}`, dateDebut: fr(debut), dureeEngagementMois: engagement };
      if (engagement !== null) corps.reconductionTacite = tacite;
      if (engagement !== null && tacite && reconduction !== undefined) corps.dureeReconductionMois = reconduction;
      if (preavis !== undefined) corps.preavisMois = preavis;
      if (pour.typeClient !== 'PARTICULIER') corps.regimeConsommateur = regime;
      return b.creerContrat(corps);
    };
    // Contrat de la fiche F33991 (avis, section 4) : signé et commencé le 31-03-2025, 12 mois, préavis de 3 mois.
    // R1 le 31-03-2026 : date limite le 31-12-2025, fenêtre du 01-10-2025 au 30-11-2025 (la veille du même jour ; « de date à
    // date » donnait le 30-12-2025 et une fenêtre du 30-09-2025 au 30-11-2025). R2 de même, un an plus tard.
    const F = { reconduction: '2026-03-31', dateLimite: '2025-12-31', fenetreDebut: '2025-10-01', fenetreFin: '2025-11-30' };
    const F2 = { reconduction: '2027-03-31', dateLimite: '2026-12-31', fenetreDebut: '2026-10-01', fenetreFin: '2026-11-30' };
    const contratF = (extra = {}) => contrat({ debut: '2025-03-31', preavis: 3, ...extra });
    const datesF = { dateReconduction: F.reconduction, dateLimite: F.dateLimite, fenetreDebut: F.fenetreDebut, fenetreFin: F.fenetreFin };
    const datesF2 = { dateReconduction: F2.reconduction, dateLimite: F2.dateLimite, fenetreDebut: F2.fenetreDebut, fenetreFin: F2.fenetreFin };

    // --- Appels ---
    // Jeton du compte de secours sans expiration : celui de sa connexion vaut une heure, et l'horloge figée va jusqu'en 2030.
    let jetonSecours = null;
    const parSA = () => (jetonSecours ??= b.entete(b.jwt.sign({ id: b.secours.id }, process.env.JWT_SECRET)));
    const calendrier = (id, auth = parSA()) => b.ok(b.appeler('get', `/contrats-recurrents/${id}/reconduction`, undefined, auth));
    const liste = (auth = parSA()) => b.ok(b.appeler('get', '/contrats-recurrents/reconductions', undefined, auth));
    const noter = (id, corps, auth = parSA()) => b.appeler('post', `/contrats-recurrents/${id}/reconduction/envois`, corps, auth);
    const corpsEnvoi = (extra = {}) => ({ dateReconduction: fr(F.reconduction), dateEnvoi: '10-10-2025', canal: 'LETTRE_NOMINATIVE', ...extra });
    const note = async (id, extra = {}, auth = parSA()) => b.ok(noter(id, corpsEnvoi(extra), auth), 201);
    const annuler = (id, envoiId, corps = { motif: 'TEST envoi noté par erreur' }, auth = parSA()) => b.appeler('post', `/contrats-recurrents/${id}/reconduction/envois/${envoiId}/annulation`, corps, auth);
    // Envois relus en base : dates en AAAA-MM-JJ.
    const envoisEnBase = async (contratId) => (await b.sql.query(`SELECT "id", "contratRecurrentId", to_char("dateReconduction", 'YYYY-MM-DD') AS "dateReconduction",
      to_char("dateLimite", 'YYYY-MM-DD') AS "dateLimite", to_char("fenetreDebut", 'YYYY-MM-DD') AS "fenetreDebut", to_char("fenetreFin", 'YYYY-MM-DD') AS "fenetreFin",
      to_char("dateEnvoi", 'YYYY-MM-DD') AS "dateEnvoi", "canal", "reference", "avertissement", "auteurId", "auteurNom", "createdAt", "motifAnnulation", "annuleeLe",
      "annuleeParId", "annuleeParNom" FROM "${TABLE}" WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"`, [contratId])).rows;
    const horlogeBase = async () => (await b.sql.query('SELECT clock_timestamp() AS t')).rows[0].t;
    // Écriture admise : statut, tables changées, entrées nouvelles du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const journalAvant = (await b.sql.query('SELECT count(*)::int AS n FROM "JournalSaisieChantier"')).rows[0].n;
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const journalApres = (await b.sql.query('SELECT count(*)::int AS n FROM "JournalSaisieChantier"')).rows[0].n;
      return { res, tables, journal: journalApres - journalAvant };
    };
    const reconductionDe = (cal, dateReconduction) => cal.reconductions.find((r) => r.dateReconduction === dateReconduction);
    const duContrat = (lu, id) => ({ aInformer: lu.aInformer.filter((l) => l.contratId === id), alertes: lu.alertes.filter((l) => l.contratId === id) });
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3b-2 ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    const dansTransactionAnnulee = async (corps) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        return await corps(cx);
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        cx.release();
      }
    };

    // ==================================================================================================================
    // Témoin et modèle.
    // ==================================================================================================================

    // Le témoin redonne les valeurs de l'avis (section 4, colonne F33991, « la veille du même jour ») et celles du contrôle de
    // cohérence (section 2 et N4 : reconductions le 28-02-2029 et le 30-04-2028), et sa lecture écartée « de date à date » les
    // siennes : s'il dérivait, les attendus ci-dessous, comparés à lui, ne prouveraient plus rien. Écarte aussi la date limite
    // de la fiche, Rk − préavis, là où elle diffère (reconduction le dernier jour d'un mois de 28 à 30 jours : 28-01-2029 et
    // 30-03-2028, plus tôt que la date que la règle donne).
    test('témoin des dates : la veille du même jour redonne chaque exemple de l’avis (E1a à E1d, F33991, L1 à L5) et ceux du contrôle (28-02-2029 : 31-01-2029 ; 30-04-2028 : 31-03-2028) ; « de date à date » redonne ses dates, un jour plus tôt, jusqu’à quatre en fin de février, sauf E1c, E1d et L2', () => {
      const cas = [
        // [nom, reconduction, préavis, date limite, début et fin de la fenêtre, date limite « de date à date »]
        ['E1a', '2028-03-15', 1, '2028-02-15', '2027-11-15', '2028-01-15', '2028-02-14'],
        ['E1a R2', '2029-03-15', 1, '2029-02-15', '2028-11-15', '2029-01-15', '2029-02-14'],
        ['E1b', '2028-03-15', 3, '2027-12-15', '2027-09-15', '2027-11-15', '2027-12-14'],
        ['E1c', '2028-05-31', 3, '2028-02-29', '2027-11-29', '2028-01-29', '2028-02-29'],
        ['E1c R2', '2029-05-31', 3, '2029-02-28', '2028-11-28', '2029-01-28', '2029-02-28'],
        ['E1d', '2028-05-31', 0, '2028-05-30', '2028-03-01', '2028-04-30', '2028-05-30'],
        ['F33991', '2026-03-31', 3, '2025-12-31', '2025-10-01', '2025-11-30', '2025-12-30'],
        ['L1', '2028-03-01', 1, '2028-02-01', '2027-11-01', '2028-01-01', '2028-01-31'],
        ['L2', '2028-03-31', 1, '2028-02-29', '2027-11-29', '2028-01-29', '2028-02-29'],
        ['L3', '2028-02-15', 1, '2028-01-15', '2027-10-15', '2027-12-15', '2028-01-14'],
        ['L4', '2028-06-01', 1, '2028-05-01', '2028-02-01', '2028-04-01', '2028-04-30'],
        ['L5', '2030-03-15', 1, '2030-02-15', '2029-11-15', '2030-01-15', '2030-02-14'],
        ['fin de février', '2029-02-28', 1, '2029-01-31', '2028-10-31', '2028-12-31', '2029-01-27'],
        ['30-04', '2028-04-30', 1, '2028-03-31', '2027-12-31', '2028-02-29', '2028-03-29'],
      ];
      for (const [nom, r, p, limite, debut, fin, deDateADate] of cas) {
        assert.deepEqual(temoin(r, p), { dateReconduction: r, dateLimite: limite, fenetreDebut: debut, fenetreFin: fin }, nom);
        assert.equal(dateLimiteTemoin(r, p, effetDeDateADate), deDateADate, `${nom} : lecture « de date à date »`);
        // Bornes de A1 : reçue à la date limite, effet au plus tard la veille de la reconduction ; reçue le lendemain, elle l'entame.
        assert.ok(effetVeilleDuMemeJour(limite, p) < r && effetVeilleDuMemeJour(lendemain(limite), p) >= r, `${nom} : bornes de A1`);
      }
      assert.deepEqual([ajouterMois('2029-02-28', -1), ajouterMois('2028-04-30', -1)], ['2029-01-28', '2028-03-30'], 'fiche (Rk − préavis) écartée en fin de mois');
      // Bornes « au plus tôt » prudentes de R-K3b2-2 (date limite en fin de mois), et non le calcul à rebours plafonné.
      for (const [limite, prudente, aRebours] of [['2028-05-30', '2028-03-01', '2028-02-29'], ['2028-05-31', '2028-03-01', '2028-02-29'], ['2027-05-29', '2027-03-01', '2027-02-28'],
        ['2028-07-31', '2028-05-01', '2028-04-30'], ['2028-12-31', '2028-10-01', '2028-09-30']]) {
        assert.equal(fenetreTemoin(limite).debut, prudente, limite);
        assert.equal(ajouterMois(limite, -3), aRebours, `${limite} : calcul à rebours écarté`);
        assert.ok(ajouterMois(aRebours, 3) < limite, `${limite} : un envoi le ${aRebours} est fait plus de trois mois avant`);
      }
    });

    // Écarte : une migration absente ou annulée ; une date de type horodatage (décalée d'un jour par un fuseau) ; un instant sans
    // fuseau ; une colonne d'annulation obligatoire ; un déclencheur absent ou désactivé ; une clé étrangère CASCADE (supprimer le
    // contrat effacerait la preuve).
    test('modèle : migration enregistrée ; table InformationReconduction (dates civiles, instants avec fuseau, annulation facultative), clé étrangère RESTRICT vers le contrat, déclencheurs de protection et de vidage actifs', async () => {
      const { rows: migration } = await b.sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261223060000_information_reconduction'`);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await b.sql.query(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name`, [TABLE])).rows;
      const T = 'text'; const D = 'date'; const I = 'timestamp with time zone';
      assert.deepEqual(colonnes.map((c) => [c.column_name, c.data_type, c.is_nullable]), [
        ['annuleeLe', I, 'YES'], ['annuleeParId', T, 'YES'], ['annuleeParNom', T, 'YES'], ['auteurId', T, 'NO'], ['auteurNom', T, 'NO'], ['avertissement', T, 'YES'],
        ['canal', T, 'NO'], ['contratRecurrentId', T, 'NO'], ['createdAt', I, 'NO'], ['dateEnvoi', D, 'NO'], ['dateLimite', D, 'NO'], ['dateReconduction', D, 'NO'],
        ['fenetreDebut', D, 'NO'], ['fenetreFin', D, 'NO'], ['id', T, 'NO'], ['motifAnnulation', T, 'YES'], ['reference', T, 'YES'],
      ]);
      const { rows: fk } = await b.sql.query(`SELECT confdeltype FROM pg_constraint WHERE conname = 'InformationReconduction_contratRecurrentId_fkey'`);
      assert.deepEqual(fk.map((r) => r.confdeltype), ['r'], 'ON DELETE RESTRICT');
      const { rows: declencheurs } = await b.sql.query(`SELECT t.tgname::text AS nom, f.proname::text AS fonction, t.tgenabled::text AS etat FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc f ON f.oid = t.tgfoid WHERE NOT t.tgisinternal AND c.relname = $1 ORDER BY 1`, [TABLE]);
      // Lot K-6a (migration 20261225200000_location_financee) : une location financée n'a pas d'information avant reconduction,
      // refusée à l'insertion (déclencheur éprouvé en SQL direct par contrats-recurrents-location.test.mjs).
      assert.deepEqual(declencheurs.map((d) => [d.nom, d.fonction, d.etat]), [
        ['information_reconduction_location', 'garder_information_reconduction_location', 'O'],
        ['information_reconduction_protegee', 'proteger_information_reconduction', 'O'],
        ['information_reconduction_sans_vidage', 'refuser_vidage_journal_conserve', 'O'],
      ]);
    });

    // ==================================================================================================================
    // Droits.
    // ==================================================================================================================

    // Mêmes droits que le registre (choix par défaut, à confirmer). Chaque compte admis lit, note et annule, à son nom. Écarte : un
    // compte du registre refusé ; un auteur pris ailleurs que dans la session ; l'identifiant de l'auteur rendu ; une écriture hors
    // de la table des envois ; une entrée au journal du contrat (C3, option A : aucune) ; un horodatage pris de l'horloge du serveur
    // d'application (figée ici au 15-10-2025) plutôt que de la base.
    test('droits : les six comptes de l’administration et de l’assistante technique lisent la liste et le calendrier, notent et annulent un envoi à leur nom (nom copié, identifiant gardé en base, jamais rendu) ; seule la table des envois est écrite, sans entrée au journal', async () => {
      for (const code of ADMIS) {
        const c = await contratF();
        await sousHorloge('2025-10-15', async () => {
          const lu = await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents/reconductions', undefined, b.par(code)), 200, `${code} : liste`);
          assert.equal(duContrat(lu, c.id).aInformer.length, 1, `${code} : contrat listé`);
          const cal = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${c.id}/reconduction`, undefined, b.par(code)), 200, `${code} : calendrier`);
          assert.deepEqual(Object.keys(cal).sort(), CLES_CALENDRIER, `${code} : clés du calendrier`);
          const avantAppel = await horlogeBase();
          const { res, tables, journal } = await ecriture(() => noter(c.id, corpsEnvoi({ reference: `TEST LR ${code}` }), b.par(code)), 201, `${code} : noter`);
          const apresAppel = await horlogeBase();
          assert.deepEqual(tables, [TABLE], `${code} : seule la table des envois est écrite`);
          assert.equal(journal, 0, `${code} : aucune entrée au journal`);
          assert.deepEqual(Object.keys(res.body).sort(), CLES_ENVOI, `${code} : clés de l’envoi (sans identifiant d’auteur)`);
          const { id, createdAt, ...reste } = res.body;
          assert.deepEqual(reste, { ...datesF, dateEnvoi: '2025-10-10', canal: 'LETTRE_NOMINATIVE', reference: `TEST LR ${code}`, avertissement: null, auteurNom: nomCopie(code), annulation: null }, `${code} : réponse`);
          const [enBase] = await envoisEnBase(c.id);
          assert.equal(enBase.id, id);
          assert.equal(enBase.auteurId, auteur(code).id, `${code} : auteur de la session`);
          assert.equal(enBase.auteurNom, nomCopie(code));
          assert.ok(entre(enBase.createdAt, avantAppel, apresAppel), `${code} : horodatage de la base (${enBase.createdAt.toISOString()})`);
          assert.equal(createdAt, enBase.createdAt.toISOString(), `${code} : horodatage rendu`);
          const annule = await ecriture(() => annuler(c.id, id, { motif: `TEST annulation par ${code}` }, b.par(code)), 200, `${code} : annuler`);
          assert.deepEqual(annule.tables, [TABLE], `${code} : annulation, seule la table des envois est écrite`);
          assert.equal(annule.journal, 0, `${code} : annulation, aucune entrée au journal`);
          assert.deepEqual(annule.res.body.annulation && [annule.res.body.annulation.motif, annule.res.body.annulation.parNom], [`TEST annulation par ${code}`, nomCopie(code)], `${code} : annulation rendue`);
          const [annuleEnBase] = await envoisEnBase(c.id);
          assert.deepEqual([annuleEnBase.annuleeParId, annuleEnBase.annuleeParNom], [auteur(code).id, nomCopie(code)], `${code} : auteur de l’annulation`);
        });
      }
    });

    // Écarte : une garde ouverte par le lot à un autre type de compte (comptable, commercial, technicien…) ; un refus de droit écrit
    // après une lecture du contrat (un 404 servi à un compte refusé) ; une clé d'intégration admise ; une route /api/v1.
    test('droits des quatre routes : 403 au message de la garde pour les sept autres types de compte (contrat inexistant compris), 401 sans session, par un jeton d’un autre secret et par une clé d’intégration ; aucune route /api/v1 (404) ; rien d’écrit', async () => {
      const c = await contratF();
      const envoi = await sousHorloge('2025-10-15', () => note(c.id));
      const parCle = await cle();
      const routes = [
        ['liste', () => '/contrats-recurrents/reconductions', 'get', undefined],
        ['calendrier', (id) => `/contrats-recurrents/${id}/reconduction`, 'get', undefined],
        ['saisie', (id) => `/contrats-recurrents/${id}/reconduction/envois`, 'post', corpsEnvoi()],
        ['annulation', (id) => `/contrats-recurrents/${id}/reconduction/envois/${envoi.id}/annulation`, 'post', { motif: 'TEST motif refusé' }],
      ];
      for (const [nom, chemin, methode, corps] of routes) {
        for (const code of AUTRES_TYPES) {
          await b.refuse(() => b.appeler(methode, chemin(c.id), corps, b.par(code)), 403, REFUS.garde, `${nom} par ${code}`);
          await b.refuse(() => b.appeler(methode, chemin(randomUUID()), corps, b.par(code)), 403, REFUS.garde, `${nom} par ${code}, contrat inexistant`);
        }
        await b.refuse(() => b.appeler(methode, chemin(c.id), corps, null), 401, REFUS.authentification, `${nom} sans session`);
        await b.refuse(() => b.appeler(methode, chemin(c.id), corps, b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, `${nom} par un jeton d’un autre secret`);
        await b.refuse(() => b.appeler(methode, chemin(c.id), corps, parCle), 401, REFUS.session, `${nom} par une clé d’intégration`);
        await b.refuse(() => b.appeler(methode, `/v1${chemin(c.id)}`, corps, parCle), 404, undefined, `${nom} par une clé d’intégration sur /api/v1 : route absente`);
      }
      const [enBase] = await envoisEnBase(c.id);
      assert.equal(enBase.motifAnnulation, null, 'l’envoi n’est pas annulé');
    });

    // ==================================================================================================================
    // Calendrier : exemples de l'avis.
    // ==================================================================================================================

    // E1a : début 15-03-2027, 12 mois, préavis de 1 mois ; exemple de la carte du préavis (« reconduction le 15-03, préavis 1
    // mois : le 15-02 », comme la fiche) : une demande reçue le 15-02-2028 prend effet au plus tôt le 14-03-2028, veille de la
    // reconduction. Écarte : « de date à date » (14-02-2028, fenêtre du 14-11-2027 au 14-01-2028) ; une fenêtre comptée depuis la
    // reconduction (15-12-2027 au 15-02-2028) ; R2 enchaîné sur R1 plutôt que compté depuis le début (même date ici ; E1c le
    // départage) ; la dernière reconduction atteinte oubliée (R1, le 20-11-2028, sans envoi : alerte jusqu'à R2).
    test('E1a : reconduction le 15-03-2028, date limite le 15-02-2028 (la veille du même jour, comme la fiche ; et non le 14-02-2028 de date à date), fenêtre du 15-11-2027 au 15-01-2028 ; R2 : date limite le 15-02-2029, fenêtre du 15-11-2028 au 15-01-2029, suivie avec R1 atteinte', async () => {
      const c = await contrat({ debut: '2027-03-15', preavis: 1 });
      const r1 = { dateReconduction: '2028-03-15', dateLimite: '2028-02-15', fenetreDebut: '2027-11-15', fenetreFin: '2028-01-15' };
      const r2 = { dateReconduction: '2029-03-15', dateLimite: '2029-02-15', fenetreDebut: '2028-11-15', fenetreFin: '2029-01-15' };
      assert.deepEqual([temoin(r1.dateReconduction, 1), temoin(r2.dateReconduction, 1)], [r1, r2], 'témoin');
      await sousHorloge('2027-12-01', async () => {
        const cal = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${c.id}/reconduction`, undefined, parSA()), 200, 'E1a, 01-12-2027');
        assert.deepEqual(cal, { aujourdhui: '2027-12-01', concerne: true, alerteOptions: null, envois: [],
          reconductions: [suivie(r1, 'A_INFORMER', TEXTES.aInformer('15-11-2027', '15-01-2028'), true)] });
      });
      await sousHorloge('2028-11-20', async () => {
        const cal = await calendrier(c.id);
        assert.deepEqual(cal.reconductions, [
          suivie(r1, 'NON_INFORME', TEXTES.nonInforme('15-01-2028'), false, TEXTES.alerte('15-03-2028')),
          suivie(r2, 'A_INFORMER', TEXTES.aInformer('15-11-2028', '15-01-2029'), true),
        ]);
      });
    });

    // E1b : préavis de 3 mois. Écarte : « de date à date » (date limite le 14-12-2027, fenêtre du 14-09-2027 au 14-11-2027, ouverte
    // dès le 14-09).
    test('E1b : préavis de 3 mois — date limite le 15-12-2027, fenêtre du 15-09-2027 au 15-11-2027 : fermée le 14-09, ouverte le jour de son début', async () => {
      const c = await contrat({ debut: '2027-03-15', preavis: 3 });
      const r1 = { dateReconduction: '2028-03-15', dateLimite: '2027-12-15', fenetreDebut: '2027-09-15', fenetreFin: '2027-11-15' };
      assert.deepEqual(r1, temoin('2028-03-15', 3));
      const aInformer = TEXTES.aInformer('15-09-2027', '15-11-2027');
      await sousHorloge('2027-09-14', async () => {
        assert.deepEqual((await calendrier(c.id)).reconductions, [suivie(r1, 'A_INFORMER', aInformer, false)], 'veille de la fenêtre : fermée');
      });
      await sousHorloge('2027-09-15', async () => {
        assert.deepEqual((await calendrier(c.id)).reconductions, [suivie(r1, 'A_INFORMER', aInformer, true)], 'fenêtre ouverte le jour de son début');
      });
    });

    // E1c : début 31-05-2027, préavis de 3 mois ; et un contrat du 31-01-2027 à 13 mois dont R1 tombe le 29-02-2028. Écarte : des
    // reconductions enchaînées sur une date plafonnée (31-01-2027 + 13 mois = 29-02-2028, + 13 mois = 29-03-2029, au lieu du
    // 31-03-2029 compté depuis le début, choix 7 et N-K3-1) ; une borne « au plus tard » de la fenêtre comptée vers l'avant
    // (31-01-2028 au lieu du 29-01-2028, avis : la plus prudente est à rebours, plafonnée).
    test('E1c : R1 le 31-05-2028, date limite le 29-02-2028, fenêtre du 29-11-2027 au 29-01-2028 ; R2 le 31-05-2029, date limite le 28-02-2029, fenêtre du 28-11-2028 au 28-01-2029 ; reconductions toujours comptées depuis la date de début (31-01-2027, 13 mois : R2 le 31-03-2029, et non le 29-03-2029)', async () => {
      const c = await contrat({ debut: '2027-05-31', preavis: 3 });
      const r1 = { dateReconduction: '2028-05-31', dateLimite: '2028-02-29', fenetreDebut: '2027-11-29', fenetreFin: '2028-01-29' };
      const r2 = { dateReconduction: '2029-05-31', dateLimite: '2029-02-28', fenetreDebut: '2028-11-28', fenetreFin: '2029-01-28' };
      assert.deepEqual([temoin(r1.dateReconduction, 3), temoin(r2.dateReconduction, 3)], [r1, r2]);
      await sousHorloge('2028-12-01', async () => {
        assert.deepEqual((await calendrier(c.id)).reconductions, [
          suivie(r1, 'NON_INFORME', TEXTES.nonInforme('29-01-2028'), false, TEXTES.alerte('31-05-2028')),
          suivie(r2, 'A_INFORMER', TEXTES.aInformer('28-11-2028', '28-01-2029'), true),
        ]);
      });
      const plafonne = await contrat({ debut: '2027-01-31', engagement: 13, reconduction: 13, preavis: 1 });
      await sousHorloge('2028-12-31', async () => {
        const dates = (await calendrier(plafonne.id)).reconductions.map((r) => r.dateReconduction);
        assert.deepEqual(dates, ['2028-02-29', '2029-03-31'], 'R1 plafonnée, R2 depuis le début');
        assert.deepEqual(reconductionDe(await calendrier(plafonne.id), '2029-03-31'), suivie(temoin('2029-03-31', 1), 'A_INFORMER', TEXTES.aInformer('28-11-2028', '28-01-2029'), true));
      });
    });

    // E1d : préavis nul. R-K3b2-2 : la borne « au plus tôt » est le 01-03-2028 (29-02-2028 + 3 mois = 29-05-2028, avant la date
    // limite du 30-05-2028 : un envoi ce jour-là serait fait plus de trois mois avant). Écarte : la borne à rebours plafonnée du
    // cadrage (29-02-2028) ; une fenêtre ouverte la veille de son début ou fermée le jour de sa fin ; une date limite égale à la
    // reconduction (31-05-2028) ou comptée un mois avant.
    test('E1d : préavis nul — date limite la veille de la reconduction, le 30-05-2028 ; fenêtre du 01-03-2028 (borne prudente, et non le 29-02-2028) au 30-04-2028 : fermée le 29-02, ouverte le 01-03 et le 30-04, close le 01-05 (alerte)', async () => {
      const c = await contrat({ debut: '2027-05-31', preavis: 0 });
      const r1 = { dateReconduction: '2028-05-31', dateLimite: '2028-05-30', fenetreDebut: '2028-03-01', fenetreFin: '2028-04-30' };
      assert.deepEqual(temoin('2028-05-31', 0), r1);
      const etat = async (jour) => sousHorloge(jour, async () => {
        const cal = await calendrier(c.id);
        const lu = duContrat(await liste(), c.id);
        return { r: cal.reconductions, listee: lu.aInformer.length, alertes: lu.alertes.length };
      });
      const aInformer = TEXTES.aInformer('01-03-2028', '30-04-2028');
      assert.deepEqual(await etat('2028-02-29'), { r: [suivie(r1, 'A_INFORMER', aInformer, false)], listee: 0, alertes: 0 }, 'veille de la fenêtre');
      assert.deepEqual(await etat('2028-03-01'), { r: [suivie(r1, 'A_INFORMER', aInformer, true)], listee: 1, alertes: 0 }, 'premier jour');
      assert.deepEqual(await etat('2028-04-30'), { r: [suivie(r1, 'A_INFORMER', aInformer, true)], listee: 1, alertes: 0 }, 'dernier jour');
      assert.deepEqual(await etat('2028-05-01'), { r: [suivie(r1, 'NON_INFORME', TEXTES.nonInforme('30-04-2028'), false, TEXTES.alerte('31-05-2028'))], listee: 0, alertes: 1 }, 'lendemain de la fin');
    });

    // Exemple de la fiche F33991 (contrat signé le 31-03-2025, préavis de 3 mois), et A1 de l'avis sur K-3b-2 (une seule règle :
    // la date limite annoncée est celle qu'Iris applique à une résiliation reçue ce jour-là), éprouvé par la route de la
    // résiliation et non par le seul témoin. Fenêtre aux bornes (N4 du contrôle de cohérence : elle s'ouvre le 01-10-2025, sa fin
    // ne bouge pas). Écarte : « de date à date » (date limite le 30-12-2025, fenêtre ouverte dès le 30-09-2025 ; une demande reçue
    // le 31-12-2025 n'aurait pu prendre effet que le 31-03-2026, jour de la reconduction) ; une fenêtre du 01-10-2025 au
    // 31-10-2025 ou au 31-12-2025 ; la date de signature prise pour la reconduction.
    test('F33991 : date limite le 31-12-2025 (la veille du même jour, comme la fiche), fenêtre du 01-10-2025 au 30-11-2025 (fermée le 30-09, ouverte le 01-10 et le 30-11, close le 01-12) ; une demande reçue à la date limite prend effet la veille de la reconduction (admise par la route), reçue le lendemain au plus tôt le jour de la reconduction (refus 400)', async () => {
      const c = await contratF();
      assert.deepEqual(temoin(F.reconduction, 3), datesF);
      assert.equal(effetVeilleDuMemeJour(F.dateLimite, 3), '2026-03-30', 'reçue le 31-12-2025 : effet le 30-03-2026, veille de la reconduction');
      assert.equal(effetVeilleDuMemeJour(lendemain(F.dateLimite), 3), F.reconduction, 'reçue le lendemain : effet le jour de la reconduction');
      await sousHorloge('2025-10-15', async () => {
        assert.deepEqual(await calendrier(c.id), { aujourdhui: '2025-10-15', concerne: true, alerteOptions: null, envois: [],
          reconductions: [suivie(datesF, 'A_INFORMER', TEXTES.aInformer('01-10-2025', '30-11-2025'), true)] });
      });
      const aInformer = TEXTES.aInformer('01-10-2025', '30-11-2025');
      for (const [jour, attendu] of [
        ['2025-09-30', suivie(datesF, 'A_INFORMER', aInformer, false)],
        ['2025-10-01', suivie(datesF, 'A_INFORMER', aInformer, true)],
        ['2025-11-30', suivie(datesF, 'A_INFORMER', aInformer, true)],
        ['2025-12-01', suivie(datesF, 'NON_INFORME', TEXTES.nonInforme('30-11-2025'), false, TEXTES.alerte('31-03-2026'))],
      ]) await sousHorloge(jour, async () => assert.deepEqual((await calendrier(c.id)).reconductions, [attendu], `fenêtre, le ${jour}`));
      // La route de la résiliation applique la même règle : reçue à la date limite, effet admis la veille de la reconduction (le
      // calendrier ne suit alors plus R1) ; reçue le lendemain, la veille de la reconduction est refusée, au message exact.
      // Lot K-3b-3 : canal obligatoire pour noter une résiliation (option recommandée appliquée, choix par défaut, à confirmer).
      const corps = (dateDemande) => ({ dateDemande, initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '30-03-2026', motif: 'TEST résiliation à la date limite', canal: 'LETTRE_RECOMMANDEE' });
      const aLaLimite = await contratF();
      const tardive = await contratF();
      await sousHorloge('2026-01-05', async () => {
        const res = await b.ok(b.appeler('post', `/contrats-recurrents/${aLaLimite.id}/resiliation`, corps('31-12-2025'), parSA()));
        assert.equal(res.resiliationEffetLe, '2026-03-30T00:00:00.000Z', 'reçue le 31-12-2025 : effet le 30-03-2026 admis');
        assert.deepEqual((await calendrier(aLaLimite.id)).reconductions, [], 'effet la veille de R1 : aucune reconduction suivie');
        await b.refuse(() => b.appeler('post', `/contrats-recurrents/${tardive.id}/resiliation`, corps('01-01-2026'), parSA()), 400, REFUS.effetAvantPreavis('31-03-2026', 3), 'reçue le 01-01-2026 : effet au plus tôt le jour de R1');
      });
    });

    // Cas limites de la section 4 de l'avis (L1 à L5, colonne F33991), reconductions en fin de mois du contrôle de cohérence (N4 :
    // 28-02-2029 et 30-04-2028) et bornes prudentes de R-K3b2-2 pour d'autres fins de mois. Chaque contrat est lu un jour de sa
    // fenêtre. Écarte, pour chacun, « de date à date » (un jour plus tôt sauf L2 : L1 31-01-2028, L3 14-01-2028, L4 30-04-2028, L5
    // 14-02-2030 ; 27-01-2029 et 29-03-2028 pour N4, quatre et deux jours plus tôt), la date de la fiche Rk − préavis pour N4
    // (28-01-2029, 30-03-2028) et, pour les fins de mois, la borne à rebours plafonnée (veille de la borne prudente).
    test('cas limites L1 à L5 (fin de mois, année bissextile, changement d’année, reconduction de 24 mois), reconductions le 28-02-2029 (date limite le 31-01-2029) et le 30-04-2028 (le 31-03-2028), bornes prudentes de R-K3b2-2 (31-07, 31-12, 29-05) : égaux à l’avis, au contrôle et au témoin', async () => {
      const cas = [
        // [nom, début, engagement, reconduction, préavis, date lue, reconduction visée, attendu de l'avis]
        ['L1', '2027-03-01', 12, 12, 1, '2027-11-15', '2028-03-01', ['2028-02-01', '2027-11-01', '2028-01-01']],
        ['L2', '2027-03-31', 12, 12, 1, '2027-12-01', '2028-03-31', ['2028-02-29', '2027-11-29', '2028-01-29']],
        ['L3', '2027-02-15', 12, 12, 1, '2027-11-01', '2028-02-15', ['2028-01-15', '2027-10-15', '2027-12-15']],
        ['L4', '2027-06-01', 12, 12, 1, '2028-02-15', '2028-06-01', ['2028-05-01', '2028-02-01', '2028-04-01']],
        ['L5', '2027-03-15', 12, 24, 1, '2029-12-01', '2030-03-15', ['2030-02-15', '2029-11-15', '2030-01-15']],
        ['reconduction le 28-02-2029', '2028-02-28', 12, 12, 1, '2028-11-15', '2029-02-28', ['2029-01-31', '2028-10-31', '2028-12-31']],
        ['reconduction le 30-04-2028', '2027-04-30', 12, 12, 1, '2028-01-15', '2028-04-30', ['2028-03-31', '2027-12-31', '2028-02-29']],
        ['date limite 31-07-2028', '2027-08-01', 12, 12, 0, '2028-05-01', '2028-08-01', ['2028-07-31', '2028-05-01', '2028-06-30']],
        ['date limite 31-12-2028', '2028-01-01', 12, 12, 0, '2028-10-01', '2029-01-01', ['2028-12-31', '2028-10-01', '2028-11-30']],
        ['date limite 29-05-2027', '2026-05-30', 12, 12, 0, '2027-03-01', '2027-05-30', ['2027-05-29', '2027-03-01', '2027-04-29']],
      ];
      for (const [nom, debut, engagement, reconduction, preavis, jour, visee, [limite, ouverture, fin]] of cas) {
        const c = await contrat({ debut, engagement, reconduction, preavis });
        const attendu = { dateReconduction: visee, dateLimite: limite, fenetreDebut: ouverture, fenetreFin: fin };
        assert.deepEqual(temoin(visee, preavis), attendu, `${nom} : témoin`);
        const lu = await sousHorloge(jour, () => calendrier(c.id));
        assert.deepEqual(reconductionDe(lu, visee), suivie(attendu, 'A_INFORMER', TEXTES.aInformer(jfr(ouverture), jfr(fin)), true), nom);
        // L5 : la reconduction de 24 mois sépare R1 (15-03-2028, dernière atteinte) de R2 (15-03-2030). Écarte : des reconductions
        // comptées à la durée de l'engagement (R2 le 15-03-2029, atteinte, et R3 le 15-03-2030).
        if (nom === 'L5') assert.deepEqual(lu.reconductions.map((r) => r.dateReconduction), ['2028-03-15', '2030-03-15'], 'L5 : R1 atteinte, puis R2');
      }
      // L4 aux bornes de sa fenêtre (N4) : du 01-02-2028 au 01-04-2028, deux jours plus tard au début et un à la fin que « de date
      // à date » (30-01-2028 au 30-03-2028). Écarte : la fenêtre ouverte le 31-01, ou close le 01-04.
      const l4 = await contrat({ debut: '2027-06-01', preavis: 1 });
      const datesL4 = { dateReconduction: '2028-06-01', dateLimite: '2028-05-01', fenetreDebut: '2028-02-01', fenetreFin: '2028-04-01' };
      const aInformerL4 = TEXTES.aInformer('01-02-2028', '01-04-2028');
      for (const [jour, attendu] of [
        ['2028-01-31', suivie(datesL4, 'A_INFORMER', aInformerL4, false)],
        ['2028-02-01', suivie(datesL4, 'A_INFORMER', aInformerL4, true)],
        ['2028-04-01', suivie(datesL4, 'A_INFORMER', aInformerL4, true)],
        ['2028-04-02', suivie(datesL4, 'NON_INFORME', TEXTES.nonInforme('01-04-2028'), false, TEXTES.alerte('01-06-2028'))],
      ]) await sousHorloge(jour, async () => assert.deepEqual(reconductionDe(await calendrier(l4.id), '2028-06-01'), attendu, `L4, le ${jour}`));
    });

    // N-K3b2-3 : préavis égal à la durée (12 mois pour 12 mois). Date limite de R1 le jour du début (15-03-2025 : une demande reçue
    // ce jour-là prend effet au plus tôt le 14-03-2026, veille de R1), fenêtre avant le contrat (15-12-2024 au 15-02-2025) ; la
    // fenêtre de R2 (date limite le 15-03-2026) s'ouvre le 15-12-2025, avant R1 : R2 est suivie avec R1. Écarte : « de date à
    // date » (date limite de R1 la veille du début, 14-03-2025, fenêtre du 14-12-2024 au 14-02-2025 : un envoi du 14-12-2024 y
    // serait admis) ; la seule « première reconduction à venir » du cadrage (R2 oubliée jusqu'au 15-03-2026, sa fenêtre close
    // entre-temps) ; R3 suivie avant l'ouverture de sa fenêtre ; un envoi refusé avant le début du contrat quand la fenêtre
    // s'ouvre avant lui (date au plus tôt : la plus ancienne des deux).
    test('préavis long (N-K3b2-3) : date limite de R1 le jour du début, fenêtre avant le contrat ; R2, dont la fenêtre s’ouvre avant R1, est suivie avec elle, pas R3 ; un envoi daté dans la fenêtre avant le début du contrat est admis, la veille de la fenêtre refusée', async () => {
      const c = await contrat({ debut: '2025-03-15', preavis: 12 });
      const r1 = { dateReconduction: '2026-03-15', dateLimite: '2025-03-15', fenetreDebut: '2024-12-15', fenetreFin: '2025-02-15' };
      const r2 = { dateReconduction: '2027-03-15', dateLimite: '2026-03-15', fenetreDebut: '2025-12-15', fenetreFin: '2026-02-15' };
      assert.deepEqual([temoin(r1.dateReconduction, 12), temoin(r2.dateReconduction, 12)], [r1, r2]);
      await sousHorloge('2025-02-01', async () => {
        assert.deepEqual((await calendrier(c.id)).reconductions, [suivie(r1, 'A_INFORMER', TEXTES.aInformer('15-12-2024', '15-02-2025'), true)], 'R1 seule, fenêtre ouverte');
        await b.refuse(() => noter(c.id, corpsEnvoi({ dateReconduction: '15-03-2026', dateEnvoi: '14-12-2024' })), 400, REFUS.avantDebut('15-12-2024'), 'veille de la fenêtre');
        const admis = await note(c.id, { dateReconduction: '15-03-2026', dateEnvoi: '15-12-2024' });
        assert.deepEqual([admis.dateEnvoi, admis.avertissement], ['2024-12-15', null], 'premier jour de la fenêtre, avant le début du contrat');
      });
      await sousHorloge('2025-12-20', async () => {
        assert.deepEqual((await calendrier(c.id)).reconductions, [
          suivie(r1, 'INFORME', TEXTES.informe('15-12-2024'), false),
          suivie(r2, 'A_INFORMER', TEXTES.aInformer('15-12-2025', '15-02-2026'), true),
        ], 'R2 suivie avant R1, R3 non');
      });
    });

    // Reconductions suivies (choix par défaut, à confirmer) : la dernière atteinte, jusqu'à la suivante ; toujours la première à
    // venir. Résiliation : aucune reconduction après une date d'effet qui la précède ; une date d'effet le jour même de la
    // reconduction la garde. Écarte : la dernière atteinte oubliée dès son jour passé (l'alerte disparaîtrait) ; deux reconductions
    // atteintes suivies ; une reconduction suivie au-delà d'une résiliation qui l'empêche ; une reconduction dont la veille est la
    // date d'effet gardée.
    test('reconductions suivies : la dernière atteinte (même le jour de la reconduction) et la première à venir, pas davantage ; une résiliation dont l’effet précède une reconduction arrête le calendrier avant elle, un effet le jour même la garde', async () => {
      const c = await contratF();
      const atteinte = (jour) => sousHorloge(jour, async () => (await calendrier(c.id)).reconductions.map((r) => r.dateReconduction));
      assert.deepEqual(await atteinte('2026-03-30'), [F.reconduction], 'veille de R1 : R1 à venir');
      assert.deepEqual(await atteinte('2026-03-31'), [F.reconduction, F2.reconduction], 'jour de R1 : R1 atteinte, R2 à venir');
      assert.deepEqual(await atteinte('2027-03-31'), [F2.reconduction, '2028-03-31'], 'jour de R2 : R1 n’est plus suivie');
      // Résiliations notées le 10-12-2025, d'effet la veille de R1 ou le jour même (préavis de 3 mois : au plus tôt le 09-03-2026).
      for (const [effet, attendu] of [['30-03-2026', []], ['31-03-2026', [F.reconduction]]]) {
        const r = await contratF();
        await sousHorloge('2025-12-10', () => b.ok(b.appeler('post', `/contrats-recurrents/${r.id}/resiliation`, { dateDemande: '10-12-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: effet, motif: 'TEST résiliation K-3b-2', canal: 'LETTRE_RECOMMANDEE' }, parSA())));
        for (const jour of ['2025-12-15', '2026-06-01']) {
          const lu = await sousHorloge(jour, async () => ({ cal: await calendrier(r.id), liste: duContrat(await liste(), r.id) }));
          assert.deepEqual(lu.cal.reconductions.map((x) => x.dateReconduction), attendu, `effet le ${effet}, lu le ${jour}`);
          assert.equal(lu.cal.concerne, true, 'le contrat reste concerné');
          if (!attendu.length) assert.deepEqual(lu.liste, { aInformer: [], alertes: [] }, `effet le ${effet} : ni à informer ni alerte`);
        }
        if (!attendu.length) {
          await sousHorloge('2025-12-15', () => b.refuse(() => noter(r.id, corpsEnvoi({ dateEnvoi: '01-12-2025' })), 400, REFUS.nonSuivie([]), 'aucune reconduction suivie'));
        }
      }
    });

    // ==================================================================================================================
    // Contrats concernés.
    // ==================================================================================================================

    // N-K3-3 (pas de courrier L215-1 à un professionnel) et A5 (client « Particulier » traité en consommateur, même au régime
    // « Non »). Écarte : un régime lu sur le seul contrat (le client devenu particulier oublié) ; le type du client seul (l'entreprise
    // au régime « Oui » oubliée) ; une association au régime « Non » concernée ; un contrat sans reconduction tacite, sans engagement
    // ou non actif concerné ; un refus de saisie qui dirait « non concerné » pour un contrat terminé (le statut d'abord).
    test('contrats concernés : régime « Oui » d’une entreprise, client « Particulier », client devenu « Particulier » au régime « Non » (A5) ; non concernés : entreprise ou association au régime « Non », sans reconduction tacite, sans engagement, terminé, annulé — calendrier vide, absents de la liste, saisie refusée (409)', async () => {
      const particulier = await nouveauClient('PARTICULIER', 'particulier');
      const devenu = await nouveauClient('B2B_FRANCE', 'devenu particulier');
      const association = await nouveauClient('ASSOCIATION', 'association');
      const entreprise = await nouveauClient('B2B_FRANCE', 'entreprise');
      const concernes = {
        'régime oui': await contratF(),
        particulier: await contratF({ client: particulier }),
        'devenu particulier': await contratF({ client: devenu, regime: false }),
      };
      assert.equal(concernes.particulier.regimeConsommateur, true, 'particulier : régime imposé');
      assert.equal((await b.ok(b.appeler('put', `/clients/${devenu.id}`, { typeClient: 'PARTICULIER' }))).typeClient, 'PARTICULIER');
      const nonConcernes = {
        'entreprise, régime non': await contratF({ client: entreprise, regime: false }),
        'association, régime non': await contratF({ client: association, regime: false }),
        'sans reconduction tacite': await contratF({ tacite: false }),
        'sans engagement': await contratF({ engagement: null }),
      };
      const termine = await contratF();
      const annule = await contratF();
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await sousHorloge('2025-10-15', async () => {
        const lu = await liste();
        for (const [quoi, c] of Object.entries(concernes)) {
          assert.deepEqual((await calendrier(c.id)).reconductions, [suivie(datesF, 'A_INFORMER', TEXTES.aInformer('01-10-2025', '30-11-2025'), true)], `${quoi} : calendrier`);
          assert.equal(duContrat(lu, c.id).aInformer.length, 1, `${quoi} : listé`);
        }
        for (const [quoi, c, refus] of [...Object.entries(nonConcernes).map(([q, c]) => [q, c, REFUS.nonConcerne]), ['terminé', termine, REFUS.terminal], ['annulé', annule, REFUS.terminal]]) {
          assert.deepEqual(await calendrier(c.id), { aujourdhui: '2025-10-15', concerne: false, alerteOptions: null, reconductions: [], envois: [] }, `${quoi} : calendrier vide`);
          assert.deepEqual(duContrat(lu, c.id), { aInformer: [], alertes: [] }, `${quoi} : absent de la liste`);
          await b.refuse(() => noter(c.id, corpsEnvoi()), 409, refus, `${quoi} : saisie`);
        }
        // Le client devenu particulier : l'envoi se note.
        assert.equal((await note(concernes['devenu particulier'].id)).dateEnvoi, '2025-10-10');
      });
    });

    // R-K3b2-4 : un contrat concerné aux options incomplètes ne disparaît pas de la liste. Préavis : contrat d'avant K-3a-1 (colonne
    // vide, écrite en SQL faute de route). Durée de reconduction : la seconde reconduction ne se calcule pas. Écarte : un préavis
    // vide lu comme nul (date limite la veille de la reconduction, fenêtre affichée à tort) ; un contrat aux options incomplètes
    // absent de la liste ; une alerte de durée avant que R1 soit atteinte (R1 se suit sans elle) ; une saisie admise sans date limite.
    test('options incomplètes (R-K3b2-4) : préavis non renseigné — aucune reconduction, alerte de la fiche et de la liste au texte exact, saisie refusée (409) ; durée de reconduction non renseignée — R1 suivie seule, alerte une fois R1 atteinte, et non avant', async () => {
      const sansPreavis = await contratF();
      const sansDuree = await contratF();
      assert.equal((await b.sql.query('UPDATE "ContratRecurrent" SET "preavisMois" = NULL WHERE "id" = $1', [sansPreavis.id])).rowCount, 1);
      assert.equal((await b.sql.query('UPDATE "ContratRecurrent" SET "dureeReconductionMois" = NULL WHERE "id" = $1', [sansDuree.id])).rowCount, 1);
      await sousHorloge('2025-10-15', async () => {
        assert.deepEqual(await calendrier(sansPreavis.id), { aujourdhui: '2025-10-15', concerne: true, alerteOptions: ALERTE.preavis, reconductions: [], envois: [] });
        const lu = duContrat(await liste(), sansPreavis.id);
        assert.deepEqual(lu, { aInformer: [], alertes: [{ contratId: sansPreavis.id, libelle: sansPreavis.libelle, client: { id: sansPreavis.client.id, raisonSociale: sansPreavis.client.raisonSociale }, dateReconduction: null, message: ALERTE.preavis }] });
        await b.refuse(() => noter(sansPreavis.id, corpsEnvoi()), 409, ALERTE.preavis, 'saisie sans préavis');
        const avantR1 = await calendrier(sansDuree.id);
        assert.deepEqual([avantR1.alerteOptions, avantR1.reconductions.map((r) => r.dateReconduction)], [null, [F.reconduction]], 'durée vide, R1 à venir : pas d’alerte');
      });
      await sousHorloge('2026-04-15', async () => {
        const cal = await calendrier(sansDuree.id);
        assert.deepEqual([cal.alerteOptions, cal.reconductions.map((r) => r.dateReconduction)], [ALERTE.duree, [F.reconduction]], 'R1 atteinte : alerte de la durée');
        assert.ok(duContrat(await liste(), sansDuree.id).alertes.some((a) => a.dateReconduction === null && a.message === ALERTE.duree), 'alerte de la durée dans la liste');
      });
    });

    // ==================================================================================================================
    // Statuts, alertes et liste (R-K3b2-3 ; S1 à S4 de l'avis).
    // ==================================================================================================================

    // Écarte : un envoi prématuré, tardif ou annulé compté comme information (le contrat sortirait de la liste ou de l'alerte, avis
    // R-K3b2-3) ; « date limite passée » dit pendant le dernier mois (C4) ; le dernier envoi conforme retenu au lieu du premier (S2) ;
    // un statut « informé » d'après un envoi visant une autre reconduction.
    test('statuts S1 à S4 : à informer (fenêtre à venir, ouverte, avec un envoi prématuré à renouveler), informé le jour du premier envoi conforme, information tardive, aucune information conforme ; seuls les envois non annulés datés dans la fenêtre comptent', async () => {
      const aInformer = TEXTES.aInformer('01-10-2025', '30-11-2025');
      // S1, fenêtre à venir puis ouverte ; envoi prématuré (confirmé) : toujours à informer, à renouveler.
      const s1 = await contratF();
      await sousHorloge('2025-09-15', async () => {
        assert.deepEqual((await calendrier(s1.id)).reconductions, [suivie(datesF, 'A_INFORMER', aInformer, false)]);
        await note(s1.id, { dateEnvoi: '10-09-2025', avertissementConfirme: TEXTES.prematuree('01-10-2025', '30-11-2025', '31-12-2025') });
      });
      await sousHorloge('2025-10-15', async () => {
        assert.deepEqual((await calendrier(s1.id)).reconductions, [suivie(datesF, 'A_INFORMER', TEXTES.aInformer('01-10-2025', '30-11-2025', '10-09-2025'), true)]);
      });
      // S2 : deux envois conformes ; le premier par sa date d'envoi est retenu, même noté après l'autre ; un envoi pour une autre
      // reconduction ne compte pas.
      const s2 = await contratF();
      await sousHorloge('2025-11-20', async () => {
        await note(s2.id, { dateEnvoi: '15-11-2025' });
        await note(s2.id, { dateEnvoi: '02-10-2025', canal: 'COURRIEL_DEDIE' });
        assert.deepEqual((await calendrier(s2.id)).reconductions, [suivie(datesF, 'INFORME', TEXTES.informe('02-10-2025'), true)]);
      });
      // S2 aux bornes : un envoi le premier (01-10-2025, et non le 30-09 « de date à date ») ou le dernier jour de la fenêtre est
      // conforme. Écarte : une borne exclue (le statut resterait « à informer », puis l'alerte viendrait malgré l'information faite).
      for (const borne of ['01-10-2025', '30-11-2025']) {
        const c = await contratF();
        await sousHorloge('2025-12-01', async () => {
          await note(c.id, { dateEnvoi: borne });
          assert.deepEqual((await calendrier(c.id)).reconductions, [suivie(datesF, 'INFORME', TEXTES.informe(borne), false)], `envoi du ${borne}`);
        });
      }
      // S3 : envoi tardif (avant la date limite), confirmé.
      const s3 = await contratF();
      await sousHorloge('2025-12-10', async () => {
        await note(s3.id, { dateEnvoi: '05-12-2025', avertissementConfirme: TEXTES.tardive('30-11-2025', '31-12-2025', '31-03-2026') });
        assert.deepEqual((await calendrier(s3.id)).reconductions, [suivie(datesF, 'TARDIVE', TEXTES.tardiveStatut('05-12-2025', '31-03-2026'), false, TEXTES.alerte('31-03-2026'))]);
      });
      // S4 : aucun envoi, le lendemain de la fin de la fenêtre (et non le lendemain de la date limite).
      const s4 = await contratF();
      for (const [jour, attendu] of [
        ['2025-11-30', suivie(datesF, 'A_INFORMER', aInformer, true)],
        ['2025-12-01', suivie(datesF, 'NON_INFORME', TEXTES.nonInforme('30-11-2025'), false, TEXTES.alerte('31-03-2026'))],
      ]) await sousHorloge(jour, async () => assert.deepEqual((await calendrier(s4.id)).reconductions, [attendu], jour));
      // Un envoi conforme annulé ne compte plus ; un envoi prématuré seul, la fenêtre close, laisse l'alerte.
      const annule = await contratF();
      await sousHorloge('2025-10-15', async () => {
        const e = await note(annule.id);
        await b.ok(annuler(annule.id, e.id));
        assert.deepEqual((await calendrier(annule.id)).reconductions, [suivie(datesF, 'A_INFORMER', aInformer, true)], 'envoi conforme annulé');
      });
      await sousHorloge('2026-01-15', async () => {
        assert.deepEqual((await calendrier(s1.id)).reconductions, [suivie(datesF, 'NON_INFORME', TEXTES.nonInforme('30-11-2025'), false, TEXTES.alerte('31-03-2026'))], 'prématuré seul, fenêtre close');
        assert.deepEqual((await calendrier(s2.id)).reconductions[0].code, 'INFORME', 'informé reste informé');
      });
    });

    // Liste « Reconductions à informer » : fenêtre ouverte sans envoi conforme ; alertes (information manquante ou tardive). Écarte :
    // un contrat informé resté dans la liste ; un contrat dont la fenêtre n'est pas ouverte listé ; le libellé du contrat remplacé par
    // le libellé de son statut (l'écran nomme le contrat par ce champ) ; une alerte sans statut ou sans la date de la reconduction ;
    // une lecture qui écrit.
    test('liste : un contrat dans sa fenêtre sans envoi conforme est « à informer » (contrat, client, reconduction, date limite, fenêtre) ; il en sort dès un envoi conforme et y revient après son annulation ; un envoi prématuré l’y laisse ; alerte au texte exact après la fenêtre ; lecture sans écriture', async () => {
      const client = await nouveauClient('PARTICULIER', 'liste');
      const libelle = `TEST Contrat de la liste K-3b-2 ${b.suffixe()}`;
      const c = await contratF({ client, libelle });
      await sousHorloge('2025-10-15', async () => {
        const lu = await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents/reconductions', undefined, parSA()), 200, 'liste');
        assert.deepEqual(Object.keys(lu).sort(), ['aInformer', 'alertes', 'aujourdhui']);
        assert.equal(lu.aujourdhui, '2025-10-15');
        const [ligne, ...autres] = duContrat(lu, c.id).aInformer;
        assert.deepEqual(autres, [], 'une ligne par reconduction');
        assert.deepEqual(Object.keys(ligne).sort(), CLES_LIGNE_A_INFORMER, 'clés exactes de la ligne à informer');
        assert.deepEqual(Object.keys(ligne.client).sort(), ['id', 'raisonSociale'], 'client de la ligne : identifiant et raison sociale seulement');
        assert.deepEqual({ contratId: ligne.contratId, client: ligne.client, ...Object.fromEntries(Object.keys(datesF).map((k) => [k, ligne[k]])) },
          { contratId: c.id, client: { id: client.id, raisonSociale: client.raisonSociale }, ...datesF }, 'ligne à informer : le contrat, son client et ses dates');
        assert.deepEqual(duContrat(lu, c.id).alertes, []);
        await note(c.id, { dateEnvoi: '25-09-2025', avertissementConfirme: TEXTES.prematuree('01-10-2025', '30-11-2025', '31-12-2025') });
        assert.equal(duContrat(await liste(), c.id).aInformer.length, 1, 'envoi prématuré : toujours à informer');
        const conforme = await note(c.id, { dateEnvoi: '14-10-2025' });
        assert.deepEqual(duContrat(await liste(), c.id), { aInformer: [], alertes: [] }, 'envoi conforme : sorti de la liste');
        await b.ok(annuler(c.id, conforme.id));
        assert.equal(duContrat(await liste(), c.id).aInformer.length, 1, 'envoi conforme annulé : de retour dans la liste');
      });
      await sousHorloge('2025-12-01', async () => {
        assert.deepEqual(duContrat(await liste(), c.id), { aInformer: [], alertes: [{
          contratId: c.id, libelle, client: { id: client.id, raisonSociale: client.raisonSociale }, dateReconduction: F.reconduction,
          message: TEXTES.alerte('31-03-2026'), statut: TEXTES.nonInforme('30-11-2025'),
        }] }, 'après la fenêtre : alerte, sans ligne à informer');
      });
      await sousHorloge('2026-06-01', async () => {
        // R1 atteinte (alerte) et R2 à venir, fenêtre pas encore ouverte (ni ligne ni alerte).
        assert.deepEqual(duContrat(await liste(), c.id).alertes.map((a) => [a.dateReconduction, a.message]), [[F.reconduction, TEXTES.alerte('31-03-2026')]]);
        assert.deepEqual(duContrat(await liste(), c.id).aInformer, []);
      });
    });

    // L'écran « Reconductions à informer » nomme le contrat par le champ `libelle` de la ligne, comme l'alerte. Écarte : le libellé
    // du contrat remplacé par celui du statut (« À informer entre le … »), qui ferait afficher le statut à la place du contrat.
    test('liste : la ligne « à informer » porte le libellé du contrat, comme l’alerte, et non le libellé de son statut', async () => {
      const libelle = `TEST Contrat nommé K-3b-2 ${b.suffixe()}`;
      const c = await contratF({ libelle });
      await sousHorloge('2025-10-15', async () => {
        const [ligne] = duContrat(await liste(), c.id).aInformer;
        assert.equal(ligne?.libelle, libelle, 'libellé du contrat');
      });
      await sousHorloge('2025-12-01', async () => {
        const [alerte] = duContrat(await liste(), c.id).alertes;
        assert.equal(alerte?.libelle, libelle, 'libellé du contrat dans l’alerte');
      });
    });

    // ==================================================================================================================
    // Saisie : refus.
    // ==================================================================================================================

    // Chaque champ est lu avant toute lecture du contrat : canal, date d'envoi, reconduction visée, référence, confirmation. Écarte :
    // un canal hors liste admis, ou mal écrit (minuscules) ; une date d'envoi ou de reconduction mal formée admise ; une référence
    // de 2 ou de 101 caractères, ou avec un caractère de contrôle, admise ; un refus de saisie servi après un 404.
    test('saisie : refus 400 de chaque champ au message exact (canal absent, inconnu ou en minuscules ; date d’envoi et reconduction visée absentes ou invalides ; référence de 2 ou 101 caractères, non texte ou avec un caractère de contrôle ; confirmation non texte ou de plus de 2 000 caractères), dans cet ordre, avant le 404 d’un contrat inexistant, sans écriture', async () => {
      const c = await contratF();
      const cas = [
        [{ canal: undefined }, REFUS.canal, 'canal absent'], [{ canal: 'LETTRE' }, REFUS.canal, 'canal inconnu'], [{ canal: 'lettre_nominative' }, REFUS.canal, 'canal en minuscules'],
        [{ dateEnvoi: undefined }, REFUS.dateEnvoi, 'date d’envoi absente'], [{ dateEnvoi: '31-09-2025' }, REFUS.dateEnvoi, 'date d’envoi impossible'],
        [{ dateEnvoi: '10/10/2025' }, REFUS.dateEnvoi, 'date d’envoi avec barres'], [{ dateEnvoi: 20251010 }, REFUS.dateEnvoi, 'date d’envoi en nombre'],
        [{ dateReconduction: undefined }, REFUS.dateReconduction, 'reconduction absente'], [{ dateReconduction: '2026-02-30' }, REFUS.dateReconduction, 'reconduction impossible'],
        [{ reference: 'ab' }, REFUS.reference, 'référence de 2 caractères'], [{ reference: '   ab   ' }, REFUS.reference, 'référence de 2 caractères après rognage'],
        [{ reference: 'x'.repeat(101) }, REFUS.reference, 'référence de 101 caractères'], [{ reference: 'TEST\nLR' }, REFUS.reference, 'référence avec un retour à la ligne'],
        [{ reference: 'TEST\u200bLR' }, REFUS.reference, 'référence avec un espace sans chasse'], [{ reference: 123456 }, REFUS.reference, 'référence en nombre'],
        [{ avertissementConfirme: 12 }, REFUS.confirmation, 'confirmation en nombre'], [{ avertissementConfirme: 'x'.repeat(2001) }, REFUS.confirmation, 'confirmation de 2 001 caractères'],
        // Ordre : le premier champ faux est nommé.
        [{ canal: 'AUTRE', dateEnvoi: 'x', dateReconduction: 'x', reference: 'a' }, REFUS.canal, 'tout faux : le canal d’abord'],
        [{ dateEnvoi: 'x', dateReconduction: 'x', reference: 'a' }, REFUS.dateEnvoi, 'puis la date d’envoi'],
        [{ dateReconduction: 'x', reference: 'a', avertissementConfirme: 1 }, REFUS.dateReconduction, 'puis la reconduction'],
        [{ reference: 'a', avertissementConfirme: 1 }, REFUS.reference, 'puis la référence'],
      ];
      await sousHorloge('2025-10-15', async () => {
        for (const [extra, message, quoi] of cas) {
          const corps = corpsEnvoi(extra);
          for (const k of Object.keys(corps)) if (corps[k] === undefined) delete corps[k];
          await b.refuse(() => noter(c.id, corps), 400, message, quoi);
          await b.refuse(() => noter(randomUUID(), corps), 400, message, `${quoi}, contrat inexistant`);
        }
        await b.refuse(() => noter(randomUUID(), corpsEnvoi()), 404, REFUS.introuvable, 'contrat inexistant, corps valide');
      });
    });

    // Le canal est une valeur de la liste, et non un texte qui s'y lit : un tableau ['COURRIEL_DEDIE'] se lit « COURRIEL_DEDIE » par
    // String(). Écarte : un canal non texte admis par le contrôle puis refusé par Prisma (500 au lieu du refus 400).
    test('saisie : un canal envoyé en liste ou en nombre est refusé (400, message du canal), et non une erreur 500 ; sans écriture', async () => {
      const c = await contratF();
      await sousHorloge('2025-10-15', async () => {
        for (const canal of [['COURRIEL_DEDIE'], ['LETTRE_NOMINATIVE'], 0]) {
          await b.refuse(() => noter(c.id, corpsEnvoi({ canal })), 400, REFUS.canal, `canal ${JSON.stringify(canal)}`);
        }
      });
    });

    // Écarte : une reconduction visée qui n'est pas une date de reconduction suivie admise (le 30-03-2026, veille de R1 ; R2 avant que
    // sa fenêtre ne s'ouvre) ; un message qui ne dit pas les dates admises, ou les dit en AAAA-MM-JJ ; une date d'envoi future
    // admise (refus en base : 500) ; une date d'envoi avant le début du contrat et l'ouverture de la fenêtre admise ; le contrôle
    // de la date avant celui de la reconduction visée.
    test('saisie : reconduction visée non suivie (400, reconductions admises citées en JJ-MM-AAAA) ; date d’envoi future (400) ; date d’envoi avant le début du contrat (400) ; le jour même et le jour du début admis ; sans écriture', async () => {
      const c = await contratF();
      await sousHorloge('2025-10-15', async () => {
        for (const visee of ['30-03-2026', '31-03-2027', '2026-04-01']) {
          await b.refuse(() => noter(c.id, corpsEnvoi({ dateReconduction: visee })), 400, REFUS.nonSuivie(['31-03-2026']), `reconduction ${visee}`);
        }
        await b.refuse(() => noter(c.id, corpsEnvoi({ dateReconduction: '30-03-2026', dateEnvoi: '16-10-2025' })), 400, REFUS.nonSuivie(['31-03-2026']), 'reconduction contrôlée avant la date');
        await b.refuse(() => noter(c.id, corpsEnvoi({ dateEnvoi: '16-10-2025' })), 400, REFUS.future('15-10-2025'), 'lendemain');
        await b.refuse(() => noter(c.id, corpsEnvoi({ dateEnvoi: '30-03-2025', avertissementConfirme: 'x' })), 400, REFUS.avantDebut('31-03-2025'), 'veille du début du contrat');
        // Le jour du début, bien avant la fenêtre : admis, avec l'avertissement prématuré confirmé ; le jour même, dans la fenêtre.
        assert.equal((await note(c.id, { dateEnvoi: '31-03-2025', avertissementConfirme: TEXTES.prematuree('01-10-2025', '30-11-2025', '31-12-2025') })).dateEnvoi, '2025-03-31');
        assert.equal((await note(c.id, { dateEnvoi: '15-10-2025' })).dateEnvoi, '2025-10-15');
      });
      await sousHorloge('2026-06-01', async () => {
        await b.refuse(() => noter(c.id, corpsEnvoi({ dateReconduction: '31-03-2028' })), 400, REFUS.nonSuivie(['31-03-2026', '31-03-2027']), 'deux reconductions suivies');
      });
    });

    // Écarte : un 404 servi avant le statut ; « non concerné » dit d'un contrat annulé (le statut d'abord).
    test('saisie : 404 d’un contrat inexistant ; 409 d’un contrat terminé ou annulé, même non concerné, avant le contrat non concerné ; sans écriture', async () => {
      const annuleNonConcerne = await contratF({ regime: false, client: await nouveauClient('B2B_FRANCE', 'annulé non concerné') });
      await b.ok(b.changerStatut(annuleNonConcerne.id, 'ANNULE'));
      await sousHorloge('2025-10-15', async () => {
        await b.refuse(() => noter(randomUUID(), corpsEnvoi()), 404, REFUS.introuvable, 'inexistant');
        await b.refuse(() => noter(annuleNonConcerne.id, corpsEnvoi()), 409, REFUS.terminal, 'annulé, non concerné');
      });
    });

    // ==================================================================================================================
    // Saisie admise, avertissements.
    // ==================================================================================================================

    // Écarte : une borne de la fenêtre exclue ; un canal refusé ; une date en AAAA-MM-JJ refusée ; une référence non rognée, ou
    // vide gardée vide (« ») au lieu de nulle ; une reconduction visée, une date limite ou une fenêtre recalculées à la lecture
    // au lieu de copiées ; un seul envoi admis par reconduction (choix par défaut : plusieurs).
    test('saisie : envois aux deux bornes de la fenêtre admis sans avertissement (201) ; deux canaux ; dates en JJ-MM-AAAA ou AAAA-MM-JJ ; référence rognée, de 3 et de 100 caractères admise, vide, nulle ou absente gardée nulle ; reconduction visée, date limite et fenêtre copiées ; plusieurs envois pour une même reconduction', async () => {
      const c = await contratF();
      await sousHorloge('2025-12-01', async () => {
        const cas = [
          [{ dateEnvoi: '01-10-2025', canal: 'LETTRE_NOMINATIVE', reference: '  TEST LR 1A 000 000 0001 2  ' }, ['2025-10-01', 'LETTRE_NOMINATIVE', 'TEST LR 1A 000 000 0001 2']],
          [{ dateEnvoi: '2025-11-30', dateReconduction: '2026-03-31', canal: 'COURRIEL_DEDIE', reference: 'abc' }, ['2025-11-30', 'COURRIEL_DEDIE', 'abc']],
          [{ dateEnvoi: '01-11-2025', reference: 'é'.repeat(100) }, ['2025-11-01', 'LETTRE_NOMINATIVE', 'é'.repeat(100)]],
          [{ dateEnvoi: '02-11-2025', reference: '' }, ['2025-11-02', 'LETTRE_NOMINATIVE', null]],
          [{ dateEnvoi: '03-11-2025', reference: null }, ['2025-11-03', 'LETTRE_NOMINATIVE', null]],
          [{ dateEnvoi: '04-11-2025' }, ['2025-11-04', 'LETTRE_NOMINATIVE', null]],
          // Une confirmation envoyée sans avertissement est ignorée.
          [{ dateEnvoi: '05-11-2025', avertissementConfirme: 'TEST confirmation inutile' }, ['2025-11-05', 'LETTRE_NOMINATIVE', null]],
        ];
        for (const [extra, [dateEnvoi, canal, reference]] of cas) {
          const res = await note(c.id, extra);
          assert.deepEqual([res.dateEnvoi, res.canal, res.reference, res.avertissement, res.dateReconduction, res.dateLimite, res.fenetreDebut, res.fenetreFin],
            [dateEnvoi, canal, reference, null, ...Object.values(datesF)], JSON.stringify(extra));
        }
        const enBase = await envoisEnBase(c.id);
        assert.equal(enBase.length, cas.length, 'un envoi par saisie');
        assert.deepEqual(enBase.map((e) => [e.dateEnvoi, e.canal, e.reference, e.avertissement, e.dateReconduction, e.dateLimite, e.fenetreDebut, e.fenetreFin, e.motifAnnulation, e.annuleeLe]),
          cas.map(([, [d, canal, reference]]) => [d, canal, reference, null, ...Object.values(datesF), null, null]));
      });
    });

    // T-A2 de l'avis : hors de la fenêtre, l'envoi se note tel qu'il a eu lieu après confirmation du texte exact. Écarte : un
    // envoi hors fenêtre écrit sans confirmation ; une confirmation par un autre texte (ou le texte d'un autre cas) admise ; le
    // texte « fenêtre ouverte » servi quand elle est close, ou l'inverse ; « tardive » confondue avec « après la date limite » ;
    // un refus (la preuve d'un envoi réel ne se refuse pas) ; le texte confirmé non gardé.
    test('avertissements T-A2 : prématuré, fenêtre ouverte (T-A2-1) ou close (T-A2-1 bis) ; tardif jusqu’à la date limite incluse (T-A2-2) ; après la date limite (T-A2-3) — 409 AVERTISSEMENT_A_CONFIRMER au texte exact, sans écriture ; un autre texte, 409 ; le texte exact, 201 et texte gardé', async () => {
      const cas = [
        // Fenêtre du 01-10-2025 au 30-11-2025, date limite le 31-12-2025 (la veille du même jour). Les envois du 30-09-2025 (veille
        // de la fenêtre) et du 31-12-2025 (date limite) écartent « de date à date » : le premier y serait conforme, sans
        // avertissement (201), le second après la date limite (T-A2-3).
        ['T-A2-1, fenêtre à venir', '2025-09-15', '14-09-2025', TEXTES.prematuree('01-10-2025', '30-11-2025', '31-12-2025')],
        ['T-A2-1, fenêtre ouverte, envoi la veille de son début', '2025-10-15', '30-09-2025', TEXTES.prematuree('01-10-2025', '30-11-2025', '31-12-2025')],
        ['T-A2-1, dernier jour de la fenêtre', '2025-11-30', '30-09-2025', TEXTES.prematuree('01-10-2025', '30-11-2025', '31-12-2025')],
        ['T-A2-1 bis, fenêtre close', '2025-12-01', '30-09-2025', TEXTES.prematureeClose('01-10-2025', '30-11-2025', '31-12-2025', '31-03-2026')],
        ['T-A2-2, lendemain de la fenêtre', '2025-12-01', '01-12-2025', TEXTES.tardive('30-11-2025', '31-12-2025', '31-03-2026')],
        ['T-A2-2, date limite', '2026-01-10', '31-12-2025', TEXTES.tardive('30-11-2025', '31-12-2025', '31-03-2026')],
        ['T-A2-3, lendemain de la date limite', '2026-01-10', '01-01-2026', TEXTES.apresLimite('31-12-2025', '30-11-2025', '31-03-2026')],
        ['T-A2-3, après la reconduction', '2026-04-10', '01-04-2026', TEXTES.apresLimite('31-12-2025', '30-11-2025', '31-03-2026')],
      ];
      const autres = [...new Set(cas.map(([, , , t]) => t))];
      for (const [quoi, jour, dateEnvoi, texte] of cas) {
        const c = await contratF();
        await sousHorloge(jour, async () => {
          const res = await b.refuse(() => noter(c.id, corpsEnvoi({ dateEnvoi })), 409, texte, `${quoi} : sans confirmation`);
          assert.deepEqual(res.body, { error: texte, code: 'AVERTISSEMENT_A_CONFIRMER', avertissement: texte }, `${quoi} : réponse`);
          for (const faux of [...autres.filter((t) => t !== texte), `${texte} `, texte.replace('art. L215-1', 'article L215-1')]) {
            await b.refuse(() => noter(c.id, corpsEnvoi({ dateEnvoi, avertissementConfirme: faux })), 409, texte, `${quoi} : autre texte`);
          }
          const admis = await note(c.id, { dateEnvoi, avertissementConfirme: texte });
          assert.equal(admis.avertissement, texte, `${quoi} : texte rendu`);
          assert.equal((await envoisEnBase(c.id))[0].avertissement, texte, `${quoi} : texte gardé`);
        });
      }
    });

    // Avis, section 5 : « Ils ne s'affichent pas si un envoi conforme non annulé existe déjà pour la même reconduction. » Un second
    // envoi (rappel) après un envoi conforme ne doit pas faire dire au texte que le client peut mettre fin gratuitement au contrat.
    // Écarte : l'avertissement servi malgré l'envoi conforme ; l'envoi conforme annulé compté (l'avertissement revient).
    test('avertissements T-A2 : aucun quand un envoi conforme non annulé existe déjà pour la même reconduction (avis, section 5) ; de retour après l’annulation de cet envoi', async () => {
      const c = await contratF();
      await sousHorloge('2026-01-10', async () => {
        const conforme = await note(c.id, { dateEnvoi: '10-10-2025' });
        const rappel = await noter(c.id, corpsEnvoi({ dateEnvoi: '05-12-2025' }));
        assert.equal(rappel.status, 201, `rappel tardif après un envoi conforme : ${rappel.status} ${JSON.stringify(rappel.body)}`);
        assert.equal(rappel.body.avertissement, null, 'aucun avertissement gardé');
        await b.ok(annuler(c.id, conforme.id));
        await b.refuse(() => noter(c.id, corpsEnvoi({ dateEnvoi: '06-12-2025' })), 409, TEXTES.tardive('30-11-2025', '31-12-2025', '31-03-2026'), 'envoi conforme annulé : avertissement');
      });
    });

    // N-K3b2-2 : la date limite et la fenêtre affichées à la saisie sont gardées avec l'envoi (date de l'encadré du courrier). Écarte :
    // un envoi relu avec la date limite recalculée après le changement du préavis ; un nom d'auteur relu sur le compte renommé ; un
    // statut figé sur l'ancienne fenêtre ou sur la date limite copiée (« Informé le 10-10-2025 ») : choix 9, complété par R-1006-1
    // de l'avis de l'expert-comptable sur la PR #1006 (un envoi ne vaut information que daté dans la fenêtre recalculée et pour la
    // date limite en vigueur).
    test('copie figée (N-K3b2-2) : après le passage du préavis de 3 à 1 mois et le changement du nom de l’auteur, l’envoi garde sa date limite, sa fenêtre et le nom copiés ; le calendrier, lui, est recalculé, et l’envoi, hors de la nouvelle fenêtre, n’informe plus (« à informer », prématuré : à renouveler)', async () => {
      const c = await contratF();
      const compte = await b.prisma.user.create({ data: { email: `k3b2.figee.${b.suffixe()}@iris.test`, name: `TEST Auteur figé ${b.suffixe()}`, role: 'ADMIN' } });
      const parCompte = b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET));
      const envoi = await sousHorloge('2025-10-15', () => note(c.id, {}, parCompte));
      await b.ok(b.modifierContrat(c.id, { preavisMois: 1 }));
      await b.prisma.user.update({ where: { id: compte.id }, data: { name: 'TEST Nom changé après coup' } });
      // Préavis de 1 mois, R1 le 31-03-2026 : date limite le 28-02-2026 (une demande du 28-02 prend effet au plus tôt le 27-03,
      // une demande du 01-03 le 31-03, jour de R1 ; même date sous « de date à date »), fenêtre du 28-11-2025 au 28-01-2026.
      const r1 = temoin(F.reconduction, 1);
      assert.deepEqual(r1, { dateReconduction: F.reconduction, dateLimite: '2026-02-28', fenetreDebut: '2025-11-28', fenetreFin: '2026-01-28' });
      await sousHorloge('2025-12-01', async () => {
        const cal = await calendrier(c.id);
        // Statut lu sur la fenêtre et la date limite recalculées (choix 9 ; R-1006-1, option (a)) : l'envoi du 10-10-2025 précède la
        // nouvelle fenêtre (28-11-2025) ; il est prématuré, et seule cette mention s'écrit (la mention de la date limite annoncée ne
        // vaut que pour un envoi daté dans la fenêtre, avis sur #1006, section 4). Le 01-12-2025, la fenêtre est ouverte.
        assert.deepEqual(cal.reconductions, [suivie(r1, 'A_INFORMER', TEXTES.aInformer('28-11-2025', '28-01-2026', '10-10-2025'), true)], 'calendrier recalculé, envoi prématuré à renouveler');
        const [lu] = cal.envois;
        assert.deepEqual([lu.id, lu.dateLimite, lu.fenetreDebut, lu.fenetreFin, lu.auteurNom], [envoi.id, F.dateLimite, F.fenetreDebut, F.fenetreFin, envoi.auteurNom], 'envoi copié');
      });
    });

    // R-1006-1 de l'avis de l'expert-comptable sur la PR #1006 (option (a), retenue par le code) : l'information « mentionne, dans
    // un encadré apparent, la date limite de non-reconduction » (L215-1, al. 1) ; un envoi ne vaut information que si la date
    // limite qu'il annonçait (copiée à la saisie, N-K3b2-2) est la date limite en vigueur. Sinon, S1 ou S4, avec la mention
    // « (envoi du JJ-MM-AAAA : date limite annoncée le JJ-MM-AAAA, différente de la date limite en vigueur : à renouveler) » ;
    // la liste, l'alerte et T-N1 suivent ce statut. Scénario de l'avis, section 3 : contrat de la fiche F33991 (début le
    // 31-03-2025, R1 le 31-03-2026), préavis passé de 1 à 3 mois après un envoi du 29-11-2025, et l'inverse. Préavis de 1 mois :
    // date limite le 28-02-2026, fenêtre du 28-11-2025 au 28-01-2026 ; de 3 mois : le 31-12-2025, du 01-10-2025 au 30-11-2025 ;
    // le 29-11-2025 est dans les deux fenêtres.
    // Écarte : l'envoi jugé sur sa seule date d'envoi (« Informé le 29-11-2025 », lecture d'avant la correction) ; la mention
    // absente, ou ses deux dates inversées (date annoncée lue sur le calendrier) ; un envoi annulé encore cité ; le premier envoi
    // de la fenêtre retenu malgré sa date limite (« Informé le 29-11-2025 » après le nouvel envoi du 30-11-2025) ; le contrat sorti
    // de la liste à informer ou de l'alerte ; T-N1 tu, ou le signal inverse du défaut d'information servi, après la reconduction.
    test('R-1006-1 : préavis passé de 1 à 3 mois après un envoi du 29-11-2025 (contrat de F33991) — l’envoi, qui annonçait le 28-02-2026, n’informe plus : « à informer » puis « aucune information conforme », avec la mention de la date annoncée, dans la fiche, la liste et l’alerte ; un nouvel envoi conforme rend « Informé » ; T-N1 à une résiliation ordinaire après la reconduction ; de même de 3 à 1 mois', async () => {
      const mention = (envoi, annoncee) => ` (envoi du ${envoi} : date limite annoncée le ${annoncee}, différente de la date limite en vigueur : à renouveler)`;
      const preavis1 = { dateReconduction: F.reconduction, dateLimite: '2026-02-28', fenetreDebut: '2025-11-28', fenetreFin: '2026-01-28' };
      assert.deepEqual(temoin(F.reconduction, 1), preavis1, 'témoin, préavis de 1 mois');
      assert.deepEqual(temoin(F.reconduction, 3), datesF, 'témoin, préavis de 3 mois');
      const client = await nouveauClient('PARTICULIER', 'R-1006-1');
      // Contrat au préavis `avant`, envoi du 29-11-2025 conforme (sans avertissement), puis préavis `apres`.
      const prepare = async (avant, apres, libelle = `TEST Contrat R-1006-1 ${b.suffixe()}`) => {
        const c = await contratF({ client, preavis: avant, libelle });
        const envoi = await sousHorloge('2025-11-29', async () => {
          const e = await note(c.id, { dateEnvoi: '29-11-2025' });
          assert.equal(e.avertissement, null, 'envoi conforme, sans avertissement');
          assert.equal(reconductionDe(await calendrier(c.id), F.reconduction).libelle, TEXTES.informe('29-11-2025'), 'témoin : informé avant le changement du préavis');
          return e;
        });
        await b.ok(b.modifierContrat(c.id, { preavisMois: apres }));
        return { c, envoi, libelle };
      };

      // 1 → 3 mois : l'envoi annonçait le 28-02-2026 ; la date limite en vigueur est le 31-12-2025.
      const { c, envoi, libelle } = await prepare(1, 3);
      assert.deepEqual([envoi.dateLimite, envoi.fenetreDebut, envoi.fenetreFin], [preavis1.dateLimite, preavis1.fenetreDebut, preavis1.fenetreFin], 'date limite annoncée copiée');
      const s1 = TEXTES.aInformer('01-10-2025', '30-11-2025') + mention('29-11-2025', '28-02-2026');
      const s4 = TEXTES.nonInforme('30-11-2025') + mention('29-11-2025', '28-02-2026');
      const resume = { contratId: c.id, libelle, client: { id: client.id, raisonSociale: client.raisonSociale } };
      await sousHorloge('2025-11-30', async () => {
        // S1 : dernier jour de la fenêtre en vigueur, toujours à informer, et listé avec ce statut.
        const cal = await calendrier(c.id);
        assert.deepEqual(cal.reconductions, [suivie(datesF, 'A_INFORMER', s1, true)], 'S1 avec la mention');
        assert.deepEqual(cal.envois.map((e) => [e.id, e.dateLimite]), [[envoi.id, preavis1.dateLimite]], 'l’envoi garde la date annoncée');
        const lu = duContrat(await liste(), c.id);
        assert.deepEqual(lu.alertes, []);
        assert.deepEqual(lu.aInformer.map((l) => [l.code, l.statut, l.libelle, l.dateLimite]), [['A_INFORMER', s1, libelle, F.dateLimite]], 'listé à informer');
      });
      for (const jour of ['2025-12-01', '2026-01-15']) {
        // S4 : lendemain de la fin de la fenêtre en vigueur, et jour de la demande de résiliation de l'avis (15-01-2026, avant la
        // date annoncée au client) : pas « Informé », alerte au texte exact.
        await sousHorloge(jour, async () => {
          assert.deepEqual((await calendrier(c.id)).reconductions, [suivie(datesF, 'NON_INFORME', s4, false, TEXTES.alerte('31-03-2026'))], `S4 avec la mention, le ${jour}`);
          assert.deepEqual(duContrat(await liste(), c.id), { aInformer: [], alertes: [{ ...resume, dateReconduction: F.reconduction, message: TEXTES.alerte('31-03-2026'), statut: s4 }] }, `alerte, le ${jour}`);
        });
      }
      // Envoi annulé : il n'est plus cité ; le statut redevient celui d'une reconduction sans envoi.
      await sousHorloge('2026-01-15', () => b.ok(annuler(c.id, envoi.id)));
      await sousHorloge('2025-11-30', async () => {
        assert.deepEqual((await calendrier(c.id)).reconductions, [suivie(datesF, 'A_INFORMER', TEXTES.aInformer('01-10-2025', '30-11-2025'), true)], 'envoi annulé : sans mention');
      });

      // Nouvel envoi conforme, le 30-11-2025, qui annonce la date en vigueur : « Informé le 30-11-2025 », et non le 29-11-2025.
      const renouvele = await prepare(1, 3);
      await sousHorloge('2025-11-30', async () => {
        const e = await note(renouvele.c.id, { dateEnvoi: '30-11-2025', canal: 'COURRIEL_DEDIE' });
        assert.deepEqual([e.dateLimite, e.avertissement], [F.dateLimite, null]);
        assert.deepEqual((await calendrier(renouvele.c.id)).reconductions, [suivie(datesF, 'INFORME', TEXTES.informe('30-11-2025'), true)], 'renouvelé');
        assert.deepEqual(duContrat(await liste(), renouvele.c.id), { aInformer: [], alertes: [] }, 'renouvelé : sorti de la liste');
      });

      // Inverse, 3 → 1 mois : l'envoi annonçait le 31-12-2025, deux mois trop tôt ; la date limite en vigueur est le 28-02-2026.
      const inverse = await prepare(3, 1);
      assert.equal(inverse.envoi.dateLimite, F.dateLimite);
      await sousHorloge('2025-12-01', async () => {
        assert.deepEqual((await calendrier(inverse.c.id)).reconductions,
          [suivie(preavis1, 'A_INFORMER', TEXTES.aInformer('28-11-2025', '28-01-2026') + mention('29-11-2025', '31-12-2025'), true)], 'inverse : S1 avec la mention');
      });
      await sousHorloge('2026-01-29', async () => {
        assert.deepEqual((await calendrier(inverse.c.id)).reconductions,
          [suivie(preavis1, 'NON_INFORME', TEXTES.nonInforme('28-01-2026') + mention('29-11-2025', '31-12-2025'), false, TEXTES.alerte('31-03-2026'))], 'inverse : S4 avec la mention');
      });

      // T-N1 suit ce statut (N-K3b2-1 : résiliation notée après la reconduction du 31-03-2026). Demande reçue le 01-04-2026 :
      // ordinaire, effet au plus tôt le 30-06-2026 (préavis de 3 mois, la veille du même jour ; le 01-07-2026 « de date à date »,
      // qui refuserait cette date) ; défaut d'information, effet le jour même. Témoin : le même envoi du 29-11-2025 noté sous le
      // préavis de 3 mois, inchangé, informe ; ni T-N1 ni signal inverse ne changent pour lui.
      const resilier = (id, corps) => sousHorloge('2026-04-01', () => b.ok(b.appeler('post', `/contrats-recurrents/${id}/resiliation`, { initiative: 'CLIENT', motif: 'TEST résiliation R-1006-1', dateDemande: '01-04-2026', canal: 'LETTRE_RECOMMANDEE', ...corps }, parSA())));
      const ordinaire = { nature: 'ORDINAIRE', dateEffet: '30-06-2026' };
      const defaut = { nature: 'DEFAUT_INFORMATION', dateEffet: '01-04-2026' };
      assert.deepEqual((await resilier((await prepare(1, 3)).c.id, ordinaire)).avertissements, [TEXTES.tN1('31-03-2026')], 'T-N1 : l’envoi annonçait une autre date limite');
      assert.deepEqual((await resilier((await prepare(1, 3)).c.id, defaut)).avertissements, [], 'défaut d’information : aucun signal inverse');
      for (const [corps, attendus] of [[ordinaire, []], [defaut, [TEXTES.defautInformationInforme('31-03-2026')]]]) {
        const temoinInforme = await contratF({ client });
        await sousHorloge('2025-11-29', () => note(temoinInforme.id, { dateEnvoi: '29-11-2025' }));
        assert.deepEqual((await resilier(temoinInforme.id, corps)).avertissements, attendus, `témoin informé, ${corps.nature}`);
      }
    });

    // Comme une transmission (K-2d) : un compte sans nom est nommé par son adresse. Écarte : un nom vide refusé par la base (500) ;
    // l'identifiant copié au lieu de l'adresse.
    test('auteur sans nom : son adresse électronique est copiée, à la saisie comme à l’annulation', async () => {
      const c = await contratF();
      const email = `k3b2.sans.nom.${b.suffixe()}@iris.test`;
      const compte = await b.prisma.user.create({ data: { email, name: '   ', role: 'ASSISTANTE_TECHNIQUE' } });
      const parCompte = b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET));
      await sousHorloge('2025-10-15', async () => {
        const e = await note(c.id, {}, parCompte);
        assert.equal(e.auteurNom, email);
        const a = await b.ok(annuler(c.id, e.id, { motif: 'TEST annulation sans nom' }, parCompte));
        assert.equal(a.annulation.parNom, email);
      });
    });

    // ==================================================================================================================
    // Annulation et lecture.
    // ==================================================================================================================

    // Écarte : un motif invalide servi après un 404 ; l'envoi d'un autre contrat annulé par cette route ; une seconde annulation qui
    // réécrirait le motif ; l'annulation d'un envoi d'un contrat terminé ou annulé (choix par défaut, le plus restrictif).
    test('annulation : motif absent, de 2 ou de 501 caractères, non texte ou avec un caractère de contrôle (400, avant le 404) ; contrat inexistant (404) ; envoi d’un autre contrat ou inexistant (404) ; déjà annulé (409) ; contrat annulé ou terminé (409) ; sans écriture', async () => {
      const c = await contratF();
      const autre = await contratF();
      const [e, eAutre] = await sousHorloge('2025-10-15', async () => [await note(c.id), await note(autre.id)]);
      for (const [corps, quoi] of [[{}, 'absent'], [{ motif: 'ab' }, '2 caractères'], [{ motif: '  ab  ' }, '2 caractères après rognage'], [{ motif: 'x'.repeat(501) }, '501 caractères'],
        [{ motif: 123 }, 'nombre'], [{ motif: 'TEST\tmotif' }, 'tabulation'], [{ motif: 'TEST\u00admotif' }, 'trait d’union conditionnel']]) {
        await b.refuse(() => annuler(c.id, e.id, corps), 400, REFUS.motif, `motif ${quoi}`);
        await b.refuse(() => annuler(randomUUID(), randomUUID(), corps), 400, REFUS.motif, `motif ${quoi}, avant le 404`);
      }
      await b.refuse(() => annuler(randomUUID(), e.id), 404, REFUS.introuvable, 'contrat inexistant');
      await b.refuse(() => annuler(c.id, eAutre.id), 404, REFUS.envoiIntrouvable, 'envoi d’un autre contrat');
      await b.refuse(() => annuler(c.id, randomUUID()), 404, REFUS.envoiIntrouvable, 'envoi inexistant');
      await b.ok(annuler(c.id, e.id, { motif: 'TEST première annulation' }));
      await b.refuse(() => annuler(c.id, e.id, { motif: 'TEST seconde annulation' }), 409, REFUS.dejaAnnule, 'déjà annulé');
      assert.equal((await envoisEnBase(c.id))[0].motifAnnulation, 'TEST première annulation', 'motif inchangé');
      // Contrat annulé, puis contrat terminé, qui portent chacun un envoi non annulé : l'annulation de l'envoi est refusée ;
      // l'envoi reste lisible.
      const termine = await contratF();
      const eTermine = await sousHorloge('2025-10-15', () => note(termine.id));
      await b.ok(b.changerStatut(autre.id, 'ANNULE'));
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      for (const [quoi, contratId, envoiId] of [['annulé', autre.id, eAutre.id], ['terminé', termine.id, eTermine.id]]) {
        await b.refuse(() => annuler(contratId, envoiId), 409, REFUS.terminal, `contrat ${quoi}`);
        const cal = await calendrier(contratId);
        assert.deepEqual([cal.concerne, cal.reconductions, cal.envois.map((x) => [x.id, x.annulation])], [false, [], [[envoiId, null]]], `contrat ${quoi} : envoi lisible`);
      }
    });

    // Écarte : un motif non rogné ; un instant d'annulation pris à l'horloge figée du serveur (15-10-2025) au lieu de la base ; une
    // autre colonne changée par l'annulation ; un envoi annulé disparu de la lecture.
    test('annulation : motif rogné, instant posé par la base, auteur copié, rien d’autre ne change ; l’envoi annulé reste lisible, marqué annulé avec son motif', async () => {
      const c = await contratF();
      await sousHorloge('2025-10-15', async () => {
        const e = await note(c.id, { reference: 'TEST LR annulée' });
        const [avant] = await envoisEnBase(c.id);
        const debut = await horlogeBase();
        const res = await b.ok(annuler(c.id, e.id, { motif: '  TEST motif entouré d’espaces  ' }, b.par('AT')));
        const fin = await horlogeBase();
        const [apres] = await envoisEnBase(c.id);
        assert.ok(entre(apres.annuleeLe, debut, fin), `instant de la base : ${apres.annuleeLe.toISOString()}`);
        const sansAnnulation = ({ motifAnnulation, annuleeLe, annuleeParId, annuleeParNom, ...reste }) => reste;
        assert.deepEqual(sansAnnulation(apres), sansAnnulation(avant), 'rien d’autre ne change');
        assert.deepEqual([apres.motifAnnulation, apres.annuleeParId, apres.annuleeParNom], ['TEST motif entouré d’espaces', b.comptes.AT.id, b.comptes.AT.name]);
        assert.deepEqual(res, { ...e, annulation: { motif: 'TEST motif entouré d’espaces', le: apres.annuleeLe.toISOString(), parNom: b.comptes.AT.name } }, 'réponse : l’envoi et son annulation');
        assert.deepEqual((await calendrier(c.id)).envois, [res], 'lecture : l’envoi annulé reste');
      });
    });

    // Audit des droits de #1006, T2 (précédent : T1 de l'audit des droits de #989) : une connexion du test tient le verrou de la
    // ligne de l'envoi ; les deux annulations l'attendent (deux attentes de verrou vues dans pg_stat_activity), puis il est rendu.
    // Avec les verrous de la route (contrat, puis envoi FOR UPDATE avant la relecture), la seconde relit un envoi annulé : 409. Sans
    // eux, les deux relisent un envoi non annulé et la base refuse la seconde mise à jour : 500.
    test('annulation : deux annulations retenues sur le verrou de l’envoi puis libérées ensemble : une seule réussit, l’autre reçoit 409 « déjà annulé »', async () => {
      const c = await contratF();
      const e = await sousHorloge('2025-10-15', () => note(c.id));
      const cx = await b.pool.connect();
      let reponses;
      try {
        await cx.query('BEGIN');
        await cx.query(`SELECT 1 FROM "${TABLE}" WHERE "id" = $1 FOR UPDATE`, [e.id]);
        const attentes = async () => (await b.sql.query(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> $1`, [cx.processID])).rows[0].n;
        const enCours = [
          annuler(c.id, e.id, { motif: 'TEST première annulation retenue' }).then((r) => r),
          annuler(c.id, e.id, { motif: 'TEST seconde annulation retenue' }, b.par('AD')).then((r) => r),
        ];
        const limite = Date.now() + 15_000;
        while (await attentes() < 2) {
          assert.ok(Date.now() < limite, 'les deux annulations attendent un verrou');
          await new Promise((fin) => setTimeout(fin, 20));
        }
        await cx.query('COMMIT');
        reponses = await Promise.all(enCours);
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        cx.release();
      }
      assert.deepEqual(reponses.map((r) => r.status).sort(), [200, 409], JSON.stringify(reponses.map((r) => r.body)));
      assert.equal(reponses.find((r) => r.status === 409).body.error, REFUS.dejaAnnule);
      assert.equal((await envoisEnBase(c.id))[0].motifAnnulation, reponses.find((r) => r.status === 200).body.annulation.motif);
    });

    // Écarte : les envois d'un autre contrat ; un ordre par date d'envoi déclarée plutôt que par saisie ; un identifiant d'auteur
    // rendu ; un envoi annulé omis.
    test('lecture : envois du seul contrat, du plus récent au plus ancien saisi (et non par date d’envoi), annulés compris, sans identifiant d’auteur ; 404 d’un contrat inexistant ; sans écriture', async () => {
      const c = await contratF();
      const autre = await contratF();
      await sousHorloge('2025-10-15', async () => {
        const premier = await note(c.id, { dateEnvoi: '14-10-2025' });
        const second = await note(c.id, { dateEnvoi: '01-10-2025' });
        await note(autre.id);
        await b.ok(annuler(c.id, premier.id));
        const cal = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${c.id}/reconduction`, undefined, parSA()), 200, 'calendrier');
        assert.deepEqual(cal.envois.map((e) => [e.id, Boolean(e.annulation)]), [[second.id, false], [premier.id, true]]);
        for (const e of cal.envois) assert.deepEqual(Object.keys(e).sort(), CLES_ENVOI);
        assert.deepEqual(Object.keys(cal.reconductions[0]).sort(), CLES_RECONDUCTION);
        await b.refuse(() => b.appeler('get', `/contrats-recurrents/${randomUUID()}/reconduction`, undefined, parSA()), 404, REFUS.introuvable, 'contrat inexistant');
      });
    });

    // ==================================================================================================================
    // Résiliation : avertissement T-N1 (N-K3b2-1).
    // ==================================================================================================================

    // Résiliation reçue le 10-06-2026, après R1 (31-03-2026). Écarte : T-N1 absent sans envoi conforme ; T-N1 servi malgré un envoi
    // conforme ; un envoi tardif ou annulé compté comme information ; T-N1 servi à une entreprise au régime « Non » ou avant toute
    // reconduction ; le signal inverse oublié (défaut d'information noté malgré un envoi conforme) ou servi sans envoi conforme.
    test('résiliation (N-K3b2-1) : ordinaire, après une reconduction sans envoi conforme noté (aucun, tardif ou annulé) — avertissement T-N1 au texte exact ; avec un envoi conforme, aucun ; défaut d’information noté alors qu’un envoi conforme existe — avertissement ; entreprise au régime « Non » ou avant la reconduction — aucun', async () => {
      const resilier = (id, corps) => b.ok(b.appeler('post', `/contrats-recurrents/${id}/resiliation`, { initiative: 'CLIENT', motif: 'TEST résiliation K-3b-2', canal: 'LETTRE_RECOMMANDEE', ...corps }, parSA()));
      const ordinaire = { dateDemande: '10-06-2026', nature: 'ORDINAIRE', dateEffet: '30-09-2026' };
      const defaut = { dateDemande: '10-06-2026', nature: 'DEFAUT_INFORMATION', dateEffet: '10-06-2026' };
      const prepare = async (envois = [], extra = {}) => {
        const c = await contratF(extra);
        for (const [dateEnvoi, confirme, annule] of envois) {
          const e = await sousHorloge('2026-01-10', () => note(c.id, { dateEnvoi, ...(confirme ? { avertissementConfirme: confirme } : {}) }));
          if (annule) await b.ok(annuler(c.id, e.id));
        }
        return c;
      };
      const tardif = TEXTES.tardive('30-11-2025', '31-12-2025', '31-03-2026');
      const cas = [
        ['sans envoi', [], ordinaire, [TEXTES.tN1('31-03-2026')]],
        ['envoi conforme', [['10-10-2025']], ordinaire, []],
        ['envoi tardif seul', [['05-12-2025', tardif]], ordinaire, [TEXTES.tN1('31-03-2026')]],
        ['envoi conforme annulé', [['10-10-2025', null, true]], ordinaire, [TEXTES.tN1('31-03-2026')]],
        ['défaut d’information, envoi conforme', [['10-10-2025']], defaut, [TEXTES.defautInformationInforme('31-03-2026')]],
        ['défaut d’information, sans envoi', [], defaut, []],
      ];
      for (const [quoi, envois, corps, attendus] of cas) {
        const c = await prepare(envois);
        const res = await sousHorloge('2026-06-10', () => resilier(c.id, corps));
        assert.deepEqual(res.avertissements, attendus, quoi);
      }
      const entreprise = await prepare([], { client: await nouveauClient('B2B_FRANCE', 'résiliation entreprise'), regime: false });
      assert.deepEqual((await sousHorloge('2026-06-10', () => resilier(entreprise.id, ordinaire))).avertissements, [], 'entreprise au régime « Non »');
      const avant = await prepare();
      assert.deepEqual((await sousHorloge('2025-11-15', () => resilier(avant.id, { dateDemande: '10-11-2025', nature: 'ORDINAIRE', dateEffet: '10-02-2026' }))).avertissements, [], 'avant toute reconduction');
    });

    // ==================================================================================================================
    // Gardes en base (migration 20261223060000), en SQL direct.
    // ==================================================================================================================

    // Écarte : un horodatage antidaté par l'appelant ; une ligne écrite déjà annulée ; une date d'envoi future au fuseau de la
    // société écrite sans passer par l'API ; un canal hors liste ; des dates dans le désordre ; une référence de 2 ou de 101
    // caractères ; un auteur sans nom ; un avertissement vide ; un contrat inexistant.
    test('base : à l’ajout, horodatage posé par la base, annulation refusée, date d’envoi future au fuseau de la société refusée (le jour même admis) ; canal, ordre des dates, référence, auteur, avertissement contrôlés ; contrat inexistant refusé', async () => {
      const c = await contratF();
      const ligne = (extra = {}) => ({ id: randomUUID(), contratRecurrentId: c.id, ...datesF, dateEnvoi: '2025-10-10', canal: 'LETTRE_NOMINATIVE', auteurId: b.secours.id, auteurNom: 'TEST SQL', ...extra });
      const inserer = (l) => [`INSERT INTO "${TABLE}" (${Object.keys(l).map((col) => `"${col}"`).join(', ')}) VALUES (${Object.keys(l).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(l)];
      const erreur = async (l) => {
        const e = await b.essaiSql([inserer(l)]);
        return e && [e.code, e.constraint ?? e.message];
      };
      assert.equal(await b.essaiSql([inserer(ligne())]), null, 'témoin : ajout valide admis (essai annulé)');
      const aujourdhui = jourSociete();
      assert.equal(await b.essaiSql([inserer(ligne({ dateEnvoi: aujourdhui }))]), null, 'le jour même de la société admis');
      assert.deepEqual(await erreur(ligne({ dateEnvoi: lendemain(aujourdhui) })), ['P0001', BASE.dateFuture], 'lendemain');
      assert.deepEqual(await erreur(ligne({ motifAnnulation: 'TEST motif', annuleeParId: b.secours.id, annuleeParNom: 'TEST' })), ['P0001', BASE.sansAnnulation], 'annulation à l’ajout');
      assert.deepEqual(await erreur(ligne({ annuleeLe: new Date() })), ['P0001', BASE.sansAnnulation], 'instant d’annulation à l’ajout');
      assert.deepEqual(await erreur(ligne({ canal: 'SMS' })), ['23514', 'InformationReconduction_canal_check'], 'canal hors liste');
      for (const [quoi, extra] of [['fenêtre inversée', { fenetreDebut: '2025-12-01' }], ['fin de fenêtre à la date limite', { fenetreFin: F.dateLimite }], ['date limite à la reconduction', { dateLimite: F.reconduction }]]) {
        assert.deepEqual(await erreur(ligne(extra)), ['23514', 'InformationReconduction_dates_check'], quoi);
      }
      for (const reference of ['ab', '  ab  ', 'x'.repeat(101)]) assert.deepEqual(await erreur(ligne({ reference })), ['23514', 'InformationReconduction_reference_check'], `référence ${JSON.stringify(reference)}`);
      for (const reference of ['abc', 'x'.repeat(100)]) assert.equal(await b.essaiSql([inserer(ligne({ reference }))]), null, `référence de ${reference.length} caractères admise`);
      assert.deepEqual(await erreur(ligne({ auteurNom: '  ' })), ['23514', 'InformationReconduction_auteur_nomme'], 'auteur sans nom');
      assert.deepEqual(await erreur(ligne({ avertissement: '  ' })), ['23514', 'InformationReconduction_avertissement_renseigne'], 'avertissement vide');
      assert.deepEqual(await erreur(ligne({ contratRecurrentId: randomUUID() })), ['23503', 'InformationReconduction_contratRecurrentId_fkey'], 'contrat inexistant');
      const cree = await dansTransactionAnnulee(async (cx) => {
        const { rows: [{ debut }] } = await cx.query('SELECT clock_timestamp() AS debut');
        const l = ligne({ createdAt: '2001-01-01 00:00:00+00' });
        await cx.query(...inserer(l));
        const { rows: [r] } = await cx.query(`SELECT "createdAt", clock_timestamp() AS fin FROM "${TABLE}" WHERE "id" = $1`, [l.id]);
        return { ...r, debut };
      });
      assert.ok(entre(cree.createdAt, cree.debut, cree.fin), `horodatage posé par la base : ${cree.createdAt.toISOString()}`);
    });

    // Écarte : une modification d'une autre colonne admise, seule ou avec l'annulation ; une seconde annulation ; un instant
    // d'annulation choisi par l'appelant ; une annulation incomplète (sans auteur) ; un motif de 2 caractères.
    test('base : modification refusée hors annulation (chaque colonne, annulation qui change aussi une colonne, seconde annulation) ; annulation admise une fois, instant posé par la base ; annulation incomplète ou motif trop court refusés (CHECK)', async () => {
      const c = await contratF();
      const autre = await contratF();
      const e = await sousHorloge('2025-10-15', () => note(c.id, { reference: 'TEST LR SQL' }));
      const annulation = `"motifAnnulation" = 'TEST motif SQL', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST secours'`;
      for (const [quoi, set] of [
        ['identifiant', `"id" = '${randomUUID()}'`], ['contrat', `"contratRecurrentId" = '${autre.id}'`], ['reconduction', '"dateReconduction" = "dateReconduction" + 1'],
        ['date limite', '"dateLimite" = "dateLimite" - 1'], ['début de fenêtre', '"fenetreDebut" = "fenetreDebut" - 1'], ['fin de fenêtre', '"fenetreFin" = "fenetreFin" - 1'],
        ['date d’envoi', '"dateEnvoi" = "dateEnvoi" - 1'], ['canal', '"canal" = \'COURRIEL_DEDIE\''], ['référence', '"reference" = \'TEST autre\''],
        ['avertissement', '"avertissement" = \'TEST\''], ['auteur', `"auteurId" = '${randomUUID()}'`], ['nom de l’auteur', '"auteurNom" = \'TEST autre\''],
        ['horodatage', '"createdAt" = "createdAt" - interval \'1 day\''],
        ['annulation et canal', `${annulation}, "canal" = 'COURRIEL_DEDIE'`], ['annulation et date d’envoi', `${annulation}, "dateEnvoi" = "dateEnvoi" - 1`],
        ['annulation sans motif', `"annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST secours', "annuleeLe" = now()`],
      ]) {
        const err = await b.essaiSql([[`UPDATE "${TABLE}" SET ${set} WHERE "id" = $1`, [e.id]]]);
        assert.deepEqual(err && [err.code, err.message], ['P0001', BASE.annulationSeule], quoi);
      }
      for (const [quoi, set] of [['motif de 2 caractères', `"motifAnnulation" = 'ab', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST'`], ['auteur absent', '"motifAnnulation" = \'TEST motif\''],
        ['nom de l’auteur vide', `"motifAnnulation" = 'TEST motif', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = '  '`]]) {
        const err = await b.essaiSql([[`UPDATE "${TABLE}" SET ${set} WHERE "id" = $1`, [e.id]]]);
        assert.deepEqual(err && [err.code, err.constraint], ['23514', 'InformationReconduction_annulation_check'], quoi);
      }
      const annulee = await dansTransactionAnnulee(async (cx) => {
        const { rows: [{ debut }] } = await cx.query('SELECT clock_timestamp() AS debut');
        await cx.query(`UPDATE "${TABLE}" SET ${annulation}, "annuleeLe" = now() - interval '20 years' WHERE "id" = $1`, [e.id]);
        const { rows: [r] } = await cx.query(`SELECT "annuleeLe", clock_timestamp() AS fin FROM "${TABLE}" WHERE "id" = $1`, [e.id]);
        return { ...r, debut };
      });
      assert.ok(entre(annulee.annuleeLe, annulee.debut, annulee.fin), `instant posé par la base : ${annulee.annuleeLe.toISOString()}`);
      await b.ok(annuler(c.id, e.id, { motif: 'TEST première annulation' }));
      const seconde = await b.essaiSql([[`UPDATE "${TABLE}" SET "motifAnnulation" = 'TEST réécrit' WHERE "id" = $1`, [e.id]]]);
      assert.deepEqual(seconde && [seconde.code, seconde.message], ['P0001', BASE.annulationSeule], 'seconde annulation');
    });

    // Conservation non décidée (C2 : question posée à Nelson le 23-12-2026) : rien ne se supprime. Écarte : une suppression admise
    // (d'un envoi ou d'un envoi annulé) ; un vidage admis ; la suppression d'un contrat qui porte un envoi (clé étrangère RESTRICT).
    test('base : suppression refusée (durée de conservation non décidée), annulé compris ; vidage refusé ; contrat porteur d’un envoi non supprimable ; rien n’est supprimé', async () => {
      const c = await contratF();
      const [e, annule] = await sousHorloge('2025-10-15', async () => [await note(c.id), await note(c.id, { dateEnvoi: '11-10-2025' })]);
      await b.ok(annuler(c.id, annule.id));
      for (const [quoi, id] of [['envoi', e.id], ['envoi annulé', annule.id]]) {
        const err = await b.essaiSql([[`DELETE FROM "${TABLE}" WHERE "id" = $1`, [id]]]);
        assert.deepEqual(err && [err.code, err.message], ['P0001', BASE.suppression], quoi);
      }
      const vidage = await b.essaiSql([[`TRUNCATE "${TABLE}"`, []]]);
      assert.deepEqual(vidage && [vidage.code, vidage.message], ['P0001', BASE.vidage], 'vidage');
      const contratSupprime = await b.essaiSql([['DELETE FROM "ContratRecurrent" WHERE "id" = $1', [c.id]]]);
      assert.notEqual(contratSupprime, null, 'contrat porteur d’un envoi : suppression refusée');
      assert.equal((await envoisEnBase(c.id)).length, 2, 'rien de supprimé');
    });
  });
}
