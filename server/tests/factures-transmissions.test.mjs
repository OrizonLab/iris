// Lot K-2d : transmission d'une facture ou d'un avoir émis faite hors d'Iris, notée avec sa date et son canal (PR #989).
//
// Sources appliquées :
// - réponse de Nelson du 22-12-2026 à 10:34:07 UTC à Q-981-5, carte « Pouvoir noter dans Iris une facture remise hors d'Iris
//   (courrier, Chorus Pro) ? », mot pour mot : « Oui, date et canal » ;
// - huit choix prudents du commentaire 7953976007 de #980, retenus par Nelson le 22-12-2026 à 15:07:33 UTC, « Oui, les huit choix prudents » :
//   1 canaux en liste fermée (plateforme agréée, Chorus Pro, courrier, remise en main propre, courriel envoyé hors d'Iris), sans
//   « autre » ; 2 date en JJ-MM-AAAA, au plus tôt la date d'émission de la pièce, au plus tard aujourd'hui, une date postérieure
//   au jour d'émission admise et signalée ; auteur et heure de la saisie gardés à part ; 3 toute facture ou tout avoir émis ; la
//   liste « à transmettre » reste limitée aux factures émises par Iris ; 4 plusieurs transmissions d'une même pièce, la première
//   sort la facture de la liste et éteint l'alerte ; 5 annulation motivée, sans rien effacer, la transmission annulée reste
//   visible avec son motif, la facture revient dans la liste s'il ne lui reste ni envoi ni transmission ; 6 avertissement à
//   confirmer (client « B2B France » après la date d'obligation de la société, canal hors plateforme ; client « Entité
//   publique » hors Chorus Pro ou plateforme), journalisé, et non un refus ; 7 droits de l'envoi d'une facture (administration ;
//   assistante technique sur les pièces de son périmètre), saisie comme annulation, en session seulement ; 8 conservation dix
//   ans, règle (d), comme les envois, gel compris ;
// - corps de la PR #989, choix par défaut C1 à C6, à confirmer : C1 route de lecture dédiée ; C2 la date d'obligation se compare
//   à la date d'émission de la pièce (avertissement dès la pièce émise à partir de cette date) ; C3 avertissement « Entité
//   publique » ; C4 avertissement sans date d'obligation renseignée ; C5 toute pièce numérotée, annulée comprise ; C6
//   avertissement confirmé gardé avec la transmission ;
// - avis de l'expert-comptable sur #989 : textes des trois avertissements (R-989-1 pour « Entité publique », N-989-2 pour
//   « B2B France » daté, N-989-3 sans date d'obligation) ;
// - ordre des refus écrit dans server/src/domaines/factures/transmissions.ts : garde (401, 403), saisie (400), pièce introuvable
//   ou hors périmètre (404), pièce non émise (409), date hors bornes (400), avertissement non confirmé (409, code
//   AVERTISSEMENT_A_CONFIRMER) ; textes des avertissements et des refus relus dans ce fichier et dans la migration
//   20261222160000_transmission_facture_hors_iris (PostgreSQL : apostrophe droite).
//
// Méthode : application montée en mémoire, requêtes HTTP réelles (supertest), base PostgreSQL jetable propre au fichier, copiée
// du modèle migré (banc d'aides/facture-echeance.mjs) ; chaque refus : statut, message exact et empreinte de toute la base
// inchangée ; chaque écriture relue en base (SQL brut). Gardes en base, fonction d'échéance et purge sur des transmissions
// antidatées (déclencheur suspendu le temps d'une seule transaction), comme conservation-journaux.test.mjs, dont les exercices
// sont repris (premier exercice du 01-07-2010 au 30-06-2011, puis clos chaque 30-06).
//
// Dates : tout se déduit du jour civil J de la société (Europe/Paris) ; les factures « d'avant » sont datées de J − 10 et émises
// les premières (chronologie de la numérotation), toutes les autres de J.
//
// Lot K-2e (bloc « Lot K-2e », en fin de fichier) : raison obligatoire quand un avertissement de transmission est confirmé.
// - Réponse de Nelson du 22-12-2026 à 18:25:20 UTC à Q-989-1, carte « Exiger une raison quand un avertissement de transmission
//   est confirmé ? », mot pour mot : « Oui, une raison obligatoire » ; elle retient l'option (c) de Q-989-1 de l'avis de
//   l'expert-comptable sur #989 (N-989-6) : « une précision obligatoire, de 3 à 500 caractères, gardée avec la transmission et
//   conservée de même » (bornes : lecture retenue, commentaire de #990).
// - Cadrage du lot : avec avertissement, la confirmation exacte d'abord (409 inchangé), puis la raison de 3 à 500 caractères sans
//   caractère de contrôle (400) ; raison d'un autre type qu'un texte : 400 avant la transaction ; sans avertissement, la raison
//   est ignorée et non enregistrée (D1, choix par défaut, à confirmer) ; forme exposée `raisonAvertissement` (nulle sans
//   avertissement) ; en base (migration 20261222190000_raison_avertissement_transmission) : CHECK « raison nulle, ou avertissement
//   et 3 à 500 caractères après btrim », ajout d'un avertissement sans raison refusé, raison inchangée à l'annulation ; les
//   transmissions déjà notées ne sont pas reprises (règle 4).
// - Textes relus dans server/src/domaines/factures/transmissions.ts (REFUS_RAISON_AVERTISSEMENT) et dans la migration.
//
// Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, fr, lendemain, veille } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';
import { routesDeLApplication, tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-2d : transmission d’une facture ou d’un avoir émis notée hors d’Iris (date et canal) — droits, saisie, avertissements, annulation motivée, liste « à transmettre », gardes en base, conservation';
const TABLE = 'TransmissionFacture';
const CANAUX = ['PLATEFORME_AGREEE', 'CHORUS_PRO', 'COURRIER', 'REMISE_EN_MAIN_PROPRE', 'COURRIEL_HORS_IRIS'];
const CODE_AVERTISSEMENT = 'AVERTISSEMENT_A_CONFIRMER';
// Clés d'une transmission rendue (POST, GET, annulation), triées : ni l'identifiant de l'auteur ni celui de l'auteur de
// l'annulation (corps de la PR : « Lecture… sans auteurId »). Lot K-2e : la raison de l'avertissement, nulle sans lui.
const CLES_TRANSMISSION = ['annulation', 'apresEmission', 'auteurNom', 'avertissement', 'canal', 'createdAt', 'dateTransmission', 'id', 'raisonAvertissement'];
const CLES_ANNULATION = ['le', 'motif', 'parNom'];

// Messages des routes (apostrophe typographique), relus dans server/src/domaines/factures/transmissions.ts.
const MSG = {
  canal: 'Choisissez le canal de la transmission : plateforme agréée, Chorus Pro, courrier, remise en main propre ou courriel envoyé hors d’Iris.',
  date: 'La date de la transmission doit être valide au format JJ-MM-AAAA.',
  nonEmise: 'Seule une facture ou un avoir émis se transmet.',
  avantEmission: (emissionFr) => `La transmission ne peut pas précéder l’émission de la pièce, le ${emissionFr}.`,
  future: (aujourdhuiFr) => `La transmission ne peut pas être datée après aujourd’hui, le ${aujourdhuiFr}.`,
  motif: 'Indiquez le motif de l’annulation de la transmission (3 à 500 caractères, sans caractère de contrôle).',
  transmissionIntrouvable: 'Transmission introuvable.',
  dejaAnnulee: 'Cette transmission est déjà annulée.',
  confirmation: 'Confirmation de l’avertissement invalide : rouvrez le formulaire.',
  // Lot K-2e (REFUS_RAISON_AVERTISSEMENT).
  raison: 'Indiquez la raison de la transmission malgré l’avertissement (3 à 500 caractères, sans caractère de contrôle).',
};
// Messages de la base (migration 20261222160000 ; PostgreSQL, apostrophe droite).
const BASE = {
  annulationSeule: 'Transmission d\'une facture : seule l\'annulation motivée d\'une transmission non annulée est permise.',
  sansAnnulation: 'Transmission d\'une facture : une transmission est notée sans annulation ; l\'annulation est une modification à part.',
  pieceEmise: 'Transmission d\'une facture : seule une facture ou un avoir émis se transmet.',
  date: 'Transmission d\'une facture : la date est comprise entre la date d\'émission de la pièce et aujourd\'hui.',
  suppression: 'Transmission d\'une facture : une transmission ne se supprime qu\'une fois sa durée de conservation échue.',
  vidage: 'Vidage de « TransmissionFacture » interdit (TRUNCATE) : une entrée ne se supprime qu\'une fois sa durée de conservation échue.',
  // Lot K-2e (migration 20261222190000).
  raisonExigee: 'Transmission d\'une facture : un avertissement confirmé exige la raison de la transmission.',
};
// Lot K-2e : contrainte de la raison (migration 20261222190000) ; raison valide jointe à toute confirmation d'un avertissement.
const CONTRAINTE_RAISON = 'TransmissionFacture_raison_avertissement_check';
const RAISON = 'TEST K-2e : plateforme agréée du client indisponible, facture remise en main propre au comptable';
// Avertissements (choix 6), textes de l'avis de l'expert-comptable sur #989, recopiés mot pour mot (apostrophe typographique) :
// « B2B France » daté, N-989-2 (guide pratique de la DGFiP, réponses 9, 10, 13 et 14 : Chorus Pro cité parmi les autres canaux,
// copie de continuité) ; sans date d'obligation, N-989-3 (réponse 21 : avant la date, l'envoi habituel reste admis ; invite à
// renseigner la date) ; « Entité publique », R-989-1 (réponse 17 : Chorus Pro, directement ou, pour une facture simple, par la
// plateforme agréée ; module « facture de travaux »). Un changement de texte se voit ici. Textes écartés : ceux de K-2d avant
// l'avis (« un envoi direct … n'est plus conforme », le texte au conditionnel, « par Chorus Pro ou par une plateforme agréée »),
// gardés dans ANCIENS_AVERTISSEMENTS pour prouver qu'ils ne sont plus confirmables.
const AVERTISSEMENT = {
  b2b: (obligationFr) => `Depuis le ${obligationFr}, date à laquelle la société doit émettre ses factures électroniques, une facture à un client assujetti établi en France se transmet par une plateforme agréée : une transmission par un autre canal (Chorus Pro, courrier, courriel, remise en main propre) ne satisfait plus à cette obligation, même quand elle sert à assurer la continuité (plateforme indisponible, facture rejetée, destinataire introuvable). Vérifiez le canal, ou le type du client s’il n’est pas un assujetti établi en France.`,
  b2bSansDate: 'La date à laquelle la société doit émettre ses factures électroniques n’est pas renseignée dans Iris. À partir de cette date, une facture à un client assujetti établi en France se transmet par une plateforme agréée, et une transmission par un autre canal (Chorus Pro, courrier, courriel, remise en main propre) ne satisfait plus à cette obligation ; avant elle, l’envoi habituel reste admis. Vérifiez le canal, ou le type du client s’il n’est pas un assujetti établi en France, et faites renseigner cette date dans l’écran Société (section « Identité fiscale »).',
  entitePublique: 'Une facture à une entité publique (services de l’État, collectivités locales, établissements publics) se transmet par Chorus Pro : par dépôt direct sur Chorus Pro ou, pour une facture simple, par la plateforme agréée de la société, qui l’achemine vers Chorus Pro. Une demande de paiement d’un marché de travaux passe par le module « facture de travaux » de Chorus Pro. Un envoi direct (courrier, courriel, remise en main propre) n’est pas conforme. Vérifiez le canal, ou le type du client s’il n’est pas une entité publique.',
};
// Textes d'avant l'avis sur #989 : une confirmation par l'un d'eux est refusée (409, texte en vigueur), sans écriture.
const ANCIENS_AVERTISSEMENTS = {
  b2b: (obligationFr) => `Depuis le ${obligationFr}, date à laquelle la société doit émettre ses factures électroniques, une facture à un client assujetti établi en France se transmet par une plateforme agréée : un envoi direct (courrier, courriel, remise en main propre) n’est plus conforme. Vérifiez le canal, ou le type du client s’il n’est pas un assujetti établi en France.`,
  b2bSansDate: 'Dès la date à laquelle la société doit émettre ses factures électroniques (date d’obligation non renseignée dans Iris), une facture à un client assujetti établi en France se transmet par une plateforme agréée : un envoi direct (courrier, courriel, remise en main propre) ne serait plus conforme. Vérifiez le canal, ou le type du client s’il n’est pas un assujetti établi en France.',
  entitePublique: 'Une facture à une entité publique se transmet par Chorus Pro ou par une plateforme agréée : un envoi direct (courrier, courriel, remise en main propre) n’est pas conforme. Vérifiez le canal, ou le type du client s’il n’est pas une entité publique.',
};
// Alerte des factures émises par Iris non transmises le jour de leur émission (K-2b, R-981-5 ; facturationAutomatique.ts).
const ALERTE_UNE = 'Une facture émise par Iris n’a pas été transmise au client le jour de son émission : transmettez-la sans attendre, par le canal exigé pour ce client.';
const COMPTE_SYSTEME = { id: '00000000-0000-4000-8000-000000000001', type: 'SYSTEME' };

// Jours AAAA-MM-JJ.
const decaler = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const jourDans = (fuseau, instant = new Date()) => {
  const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const v = (t) => parties.find((p) => p.type === t).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
};
const trie = (liste) => [...liste].sort();
// Instant d'une colonne TIMESTAMPTZ(3) (arrondi à la milliseconde par PostgreSQL) compris entre deux lectures de clock_timestamp()
// (tronquées à la milliseconde par le pilote) : une milliseconde de tolérance de chaque côté.
const entre = (instant, debut, fin) => instant.getTime() >= debut.getTime() - 1 && instant.getTime() <= fin.getTime() + 1;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k2d');
    const o = outilsFe2c(b);
    let fa; let conservation; let Y;
    const J = () => b.jour;
    const JM10 = () => decaler(b.jour, -10);
    // Clients (`typeClient`) et pièces du fichier.
    const c = {};
    const f = {};
    // Dates des transmissions antidatées (UTC), comme conservation-journaux.test.mjs : vieux, échue depuis le 01-07 de l'an
    // dernier (exercice clos le 30-06 de l'année suivante, dix ans) ; recent, échue le 01-07 de l'an prochain ; inconnu, avant le
    // premier exercice.
    const D = {};

    // --- Appels ---
    const chemin = (factureId) => `/factures/${factureId}/transmissions`;
    const cheminAnnulation = (factureId, transmissionId) => `/factures/${factureId}/transmissions/${transmissionId}/annulation`;
    const noter = (factureId, corps, auth = b.par('SA')) => b.appeler('post', chemin(factureId), corps, auth);
    const lire = (factureId, auth = b.par('SA')) => b.appeler('get', chemin(factureId), undefined, auth);
    const annuler = (factureId, transmissionId, corps, auth = b.par('SA')) => b.appeler('post', cheminAnnulation(factureId, transmissionId), corps, auth);
    const notee = async (factureId, corps, auth = b.par('SA')) => b.ok(noter(factureId, corps, auth), 201);
    const lues = async (factureId, auth = b.par('SA')) => (await b.sansEcriture(() => lire(factureId, auth), 200, `lecture des transmissions de ${factureId}`)).transmissions;

    // --- Lecture en base (SQL brut, dates en texte) ---
    const enBase = async (factureId) => (await b.sql.query(`SELECT "id", "factureId", "canal", "dateTransmission"::text AS "dateTransmission", "avertissement",
      "raisonAvertissement", "auteurId", "auteurNom", "createdAt", "motifAnnulation", "annuleeLe", "annuleeParId", "annuleeParNom"
      FROM "${TABLE}" WHERE "factureId" = $1 ORDER BY "createdAt", "id"`, [factureId])).rows;
    const uneEnBase = async (id) => (await b.sql.query(`SELECT "id", "factureId", "canal", "dateTransmission"::text AS "dateTransmission", "avertissement",
      "raisonAvertissement", "auteurId", "auteurNom", "createdAt", "motifAnnulation", "annuleeLe", "annuleeParId", "annuleeParNom" FROM "${TABLE}" WHERE "id" = $1`, [id])).rows[0];
    const horlogeBase = async () => (await b.sql.query('SELECT clock_timestamp() AS t')).rows[0].t;
    const pieceEnBase = async (id) => (await b.sql.query('SELECT "statut", "type", "numero", "dateEmission"::date::text AS "dateEmission", "clientTypeClient", "creeParType" FROM "Facture" WHERE "id" = $1', [id])).rows[0];

    // --- Clients et pièces ---
    const clientDeType = async (typeClient, libelle) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const res = await b.appeler('post', '/clients', { raisonSociale: `TEST K-2d ${libelle} ${b.suffixe()}`, typeClient, ...(['B2B_FRANCE', 'ENTITE_PUBLIQUE'].includes(typeClient) ? { siren: b.sirenLibre() } : {}) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      assert.equal(client.typeClient, typeClient, `${libelle} : type du client`);
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '4 rue des Transmissions', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      return client;
    };
    const emise = async (client, { jour = J(), auth = b.par('SA') } = {}) => {
      const brouillon = await o.brouillon({ client, dateEmission: fr(jour), auth });
      await o.emise(brouillon.id, auth);
      const piece = await pieceEnBase(brouillon.id);
      assert.deepEqual([piece.statut, piece.type, piece.dateEmission], ['EMISE', 'FACTURE', jour], 'témoin : facture émise à la date demandée');
      return { id: brouillon.id, numero: piece.numero, client, jour };
    };
    const reglerObligation = (jour) => b.ok(b.appeler('put', '/company', { dateObligation: jour ? fr(jour) : null }));

    // --- Transmissions antidatées (déclencheur suspendu le temps d'une seule transaction ; témoins : horodatages écrits,
    // déclencheur réactivé) ---
    const antidatee = (facture, createdAt, annulation = null) => ({
      id: randomUUID(), factureId: facture.id, canal: 'COURRIER', dateTransmission: facture.jour, auteurId: b.secours.id, auteurNom: 'TEST K-2d antidatée',
      createdAt: `${createdAt}+00`,
      ...(annulation ? { motifAnnulation: 'TEST annulation antidatée', annuleeLe: `${annulation}+00`, annuleeParId: b.secours.id, annuleeParNom: 'TEST K-2d annulation' } : {}),
    });
    const insererAntidatees = async (lignes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query(`ALTER TABLE "${TABLE}" DISABLE TRIGGER "transmission_facture_protegee"`);
        for (const ligne of lignes) {
          const colonnes = Object.keys(ligne);
          await cx.query(`INSERT INTO "${TABLE}" (${colonnes.map((col) => `"${col}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(ligne));
        }
        await cx.query(`ALTER TABLE "${TABLE}" ENABLE TRIGGER "transmission_facture_protegee"`);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        cx.release();
      }
      const { rows } = await b.sql.query(`SELECT "id", to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS cree,
        to_char("annuleeLe" AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS annulee FROM "${TABLE}" WHERE "id" = ANY($1::text[])`, [lignes.map((l) => l.id)]);
      assert.deepEqual(Object.fromEntries(rows.map((r) => [r.id, [r.cree, r.annulee]])),
        Object.fromEntries(lignes.map((l) => [l.id, [l.createdAt.replace('+00', ''), l.annuleeLe ? l.annuleeLe.replace('+00', '') : null]])), 'transmissions écrites aux horodatages demandés');
      const { rows: etats } = await b.sql.query('SELECT tgname::text AS nom, tgenabled::text AS etat FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal ORDER BY 1', [`"${TABLE}"`]);
      assert.deepEqual(etats.map((e) => [e.nom, e.etat]), [['transmission_facture_protegee', 'O'], ['transmission_facture_sans_vidage', 'O']], 'déclencheurs réactivés');
      return lignes;
    };
    const presentes = async (lignes) => new Set((await b.sql.query(`SELECT "id" FROM "${TABLE}" WHERE "id" = ANY($1::text[])`, [lignes.map((l) => l.id)])).rows.map((r) => r.id));
    // Requêtes dans une transaction toujours annulée ; rend ce que rend `corps`.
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
    const gelerSql = (cx, client) => cx.query('INSERT INTO "GelConservation" ("id", "clientId", "motif", "poseParId", "poseParNom") VALUES ($1, $2, $3, $4, $5)',
      [randomUUID(), client.id, 'TEST gel K-2d', b.secours.id, 'TEST secours']);

    before(async () => {
      const module = await import('../dist/src/domaines/contratsRecurrents/facturationAutomatique.js');
      fa = module.default ?? module;
      const moduleConservation = await import('../dist/src/commun/conservation.js');
      conservation = moduleConservation.default ?? moduleConservation;
      Y = Number(jourDans('Europe/Paris').slice(0, 4));
      Object.assign(D, { vieux: `${Y - 12}-08-01 10:00:00`, recent: `${Y - 10}-08-01 10:00:00`, inconnu: '2009-05-10 10:00:00', annuleeVieux: `${Y - 12}-09-01 10:00:00` });
      // Exercices écrits en SQL direct (conservation-journaux.test.mjs) : premier exercice du 01-07-2010 au 30-06-2011, les suivants
      // déduits (clos chaque 30-06).
      await b.sql.query('DELETE FROM "ExerciceComptable"');
      await b.sql.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, \'2010-07-01\', \'2011-06-30\', NULL, CURRENT_TIMESTAMP)', [randomUUID()]);
      // Facturation automatique : tous les jours ouvrés, aucun jour férié (le fichier ne dépend pas du jour où il tourne).
      await b.sql.query('UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[] WHERE "id" = \'singleton\'', [[1, 2, 3, 4, 5, 6, 7], []]);
      const societe = (await b.sql.query('SELECT "dateObligation", "fuseauHoraire" FROM "CompanySettings" WHERE "id" = \'singleton\'')).rows[0];
      assert.deepEqual([societe.dateObligation, societe.fuseauHoraire], [null, 'Europe/Paris'], 'témoin : date d’obligation non renseignée, fuseau de Paris');

      // Clients : « Association » (aucun avertissement), « B2B France » (le type par défaut d'une fiche : le client du banc),
      // « Entité publique » ; un client de chaque sorte dont le type change après l'émission (copie figée) ; un client à geler.
      assert.equal(b.client.typeClient, 'B2B_FRANCE', 'témoin : le client du banc est « B2B France » (type par défaut)');
      c.asso = await clientDeType('ASSOCIATION', 'association');
      c.b2b = b.client;
      c.public = await clientDeType('ENTITE_PUBLIQUE', 'entité publique');
      c.b2bChange = await clientDeType('B2B_FRANCE', 'B2B France devenu association');
      c.assoChange = await clientDeType('ASSOCIATION', 'association devenue B2B France');
      c.b2bSansCopie = await clientDeType('ASSOCIATION', 'pièce sans copie du type');
      c.gel = await clientDeType('ASSOCIATION', 'à geler');

      // Pièces datées de J − 10, émises les premières (chronologie de la numérotation).
      f.passe = await emise(c.asso, { jour: JM10() });
      f.b2b = await emise(c.b2b, { jour: JM10() });
      f.b2bChange = await emise(c.b2bChange, { jour: JM10() });
      f.assoChange = await emise(c.assoChange, { jour: JM10() });
      f.sansCopie = await emise(c.b2bSansCopie, { jour: JM10() });
      f.gel = await emise(c.gel, { jour: JM10() });
      // Pièces du jour.
      f.asso = await emise(c.asso);
      f.droits = await emise(c.asso);
      f.annulations = await emise(c.asso);
      f.liste = await emise(c.asso);
      f.gardes = await emise(c.asso);
      f.public = await emise(c.public);
      f.b2bJour = await emise(c.b2b);
      // Pièce de l'assistante technique (créée et émise par elle : périmètre de son poste, AT-3).
      f.at = await emise(c.asso, { auth: b.par('AT') });
      assert.equal((await pieceEnBase(f.at.id)).creeParType, 'ASSISTANTE_TECHNIQUE', 'témoin : pièce du poste d’assistante technique');
      // Facture annulée par son avoir total (avoir émis), facture réglée, brouillon.
      f.annulee = await emise(c.asso);
      const avoir = await o.avoirTotal(f.annulee.id);
      f.avoir = { id: avoir.id, numero: avoir.numero, client: c.asso, jour: (await pieceEnBase(avoir.id)).dateEmission };
      f.reglee = await emise(c.asso);
      await b.ok(b.appeler('post', '/reglements', { clientId: c.asso.id, dateReglement: fr(J()), montant: 12, moyen: 'VIREMENT', reference: `TEST-K2D-${b.suffixe()}`, affectations: [{ factureId: f.reglee.id, montant: 12 }] }), 201);
      f.brouillon = { id: (await o.brouillon({ client: c.asso })).id };
      const statuts = await Promise.all([f.annulee, f.avoir, f.reglee, f.brouillon].map((p) => pieceEnBase(p.id)));
      assert.deepEqual(statuts.map((p) => [p.type, p.statut, p.numero !== null]), [['FACTURE', 'ANNULEE', true], ['AVOIR', 'EMISE', true], ['FACTURE', 'REGLEE', true], ['FACTURE', 'BROUILLON', false]], 'témoins : statuts des pièces');

      // Facture émise par Iris (compte système) : passage de la facturation automatique lancé à la main, réglage actif depuis J,
      // contrat d'abonnement mensuel à échoir commencé le jour même pour le client « Association » (aucun signal du brouillon).
      await b.sql.query('UPDATE "Parametres" SET "facturationAutomatiqueDepuis" = $1::date WHERE "id" = \'singleton\'', [J()]);
      const contrat = await b.creerContrat({ client: c.asso, libelle: `TEST K-2d contrat ${b.suffixe()}`, dateDebut: fr(J()), lignes: [{ designation: `TEST K-2d ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(J()) }] });
      await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}), 201);
      const iris = (await b.sql.query('SELECT "id", "numero" FROM "Facture" WHERE "creeParType" = $1 AND "contratRecurrentId" = $2', [COMPTE_SYSTEME.type, contrat.id])).rows;
      assert.equal(iris.length, 1, 'témoin : une facture émise par Iris');
      f.iris = { id: iris[0].id, numero: iris[0].numero, client: c.asso, jour: J() };
      // Réglage remis à vide : l'alerte du passage automatique absent se tait, seule reste celle des factures non transmises (K-2a).
      await b.sql.query('UPDATE "Parametres" SET "facturationAutomatiqueDepuis" = NULL WHERE "id" = \'singleton\'');
    });

    // ==================================================================================================================
    // Droits (choix 7 : ceux de l'envoi d'une facture, en session seulement)
    // ==================================================================================================================

    // Sans session, avec un jeton invalide ou une clé d'intégration : 401 sur les trois routes, rien d'écrit ; aucune route
    // /api/v1 des transmissions. Lectures écartées : une route ouverte sans session ; une porte /api/v1 ajoutée.
    test('droits : 401 sans session, avec un jeton invalide ou une clé d’intégration (routes de session seulement, aucune route /api/v1), sans écriture', async () => {
      const existante = await notee(f.droits.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      const cle = await o.cleIntegration();
      const appels = (auth) => [
        ['lecture', () => lire(f.droits.id, auth)],
        ['saisie', () => noter(f.droits.id, { canal: 'COURRIER', dateTransmission: fr(J()) }, auth)],
        ['annulation', () => annuler(f.droits.id, existante.id, { motif: 'TEST motif valide' }, auth)],
      ];
      for (const [quoi, appel] of appels(null)) await b.refuse(appel, 401, REFUS.authentification, `${quoi} sans session`);
      for (const [quoi, appel] of appels({ Authorization: 'Bearer jeton-invalide' })) await b.refuse(appel, 401, REFUS.session, `${quoi}, jeton invalide`);
      for (const [quoi, appel] of appels(b.entete(cle.apiKey))) await b.refuse(appel, 401, REFUS.session, `${quoi} par une clé d’intégration`);
      const routes = routesDeLApplication(b.app).filter((r) => r.chemin.includes('transmissions'));
      assert.deepEqual(trie(routes.map((r) => `${r.methode} ${r.chemin}`)), trie([
        'GET /api/factures/:id/transmissions', 'POST /api/factures/:id/transmissions', 'POST /api/factures/:id/transmissions/:transmissionId/annulation',
      ]), 'trois routes de session, aucune porte /api/v1');
      for (const r of routes) assert.deepEqual(r.gestionnaires.slice(0, 2), ['requireAuth', 'requireGestionFactures'], `${r.methode} ${r.chemin} : gardes`);
      await b.refuse(() => b.request(b.app).get(`/api/v1/factures/${f.droits.id}/transmissions`).set(b.entete(cle.apiKey)), 404, undefined, 'aucune lecture /api/v1');
    });

    // Les sept autres types de compte : 403 au message de la garde des factures, sur les trois routes, rien d'écrit.
    test('droits : les sept types de compte sans gestion des factures reçoivent 403 « Accès réservé à l’administration et à l’assistante technique. » sur la lecture, la saisie et l’annulation, sans écriture', async () => {
      const existante = await notee(f.droits.id, { canal: 'CHORUS_PRO', dateTransmission: fr(J()) });
      const avant = await b.empreinte();
      for (const code of AUTRES_TYPES) {
        for (const [quoi, appel] of [
          ['lecture', () => lire(f.droits.id, b.par(code))],
          ['saisie', () => noter(f.droits.id, { canal: 'COURRIER', dateTransmission: fr(J()) }, b.par(code))],
          ['annulation', () => annuler(f.droits.id, existante.id, { motif: 'TEST motif valide' }, b.par(code))],
        ]) {
          const res = await appel();
          assert.deepEqual([res.status, res.body?.error], [403, REFUS.garde], `${code}, ${quoi}`);
        }
      }
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], 'aucune écriture');
    });

    // L'administration (super administrateur, administrateur, administrateur aussi commercial, directeur) note, lit et annule ;
    // l'auteur est le compte de la session, son nom copié. Lecture écartée : un droit réservé au seul super administrateur.
    test('droits : chaque compte de l’administration note, lit et annule une transmission, à son nom', async () => {
      for (const code of ADMINISTRATION) {
        const compte = code === 'SA' ? b.secours : b.comptes[code];
        const t = await notee(f.droits.id, { canal: 'PLATEFORME_AGREEE', dateTransmission: fr(J()) }, b.par(code));
        assert.equal(t.auteurNom, compte.name.trim(), `${code} : nom de l’auteur`);
        assert.equal((await uneEnBase(t.id)).auteurId, compte.id, `${code} : auteur en base`);
        assert.ok((await lues(f.droits.id, b.par(code))).some((x) => x.id === t.id), `${code} : lecture`);
        const annulee = await b.ok(annuler(f.droits.id, t.id, { motif: `TEST annulée par ${code}` }, b.par(code)));
        assert.equal(annulee.annulation.parNom, compte.name.trim(), `${code} : auteur de l’annulation`);
        assert.equal((await uneEnBase(t.id)).annuleeParId, compte.id, `${code} : auteur de l’annulation en base`);
      }
    });

    // Assistante technique (AT-3 ; choix 7) : sur une pièce de l'administration, 404 « Facture introuvable. » en lecture, en
    // saisie et en annulation, sans écriture ; sur une pièce de son poste (non nominatif : l'autre assistante la voit aussi) et
    // sur une facture émise par Iris (C4 de K-2a), elle note, lit et annule. Lectures écartées : un 403 qui révélerait la pièce ;
    // un périmètre nominatif ; un périmètre qui oublierait les factures d'Iris.
    test('droits : l’assistante technique reçoit 404 « Facture introuvable. » sur une pièce hors de son périmètre (lecture, saisie, annulation), et note, lit et annule sur une pièce de son poste et sur une facture émise par Iris', async () => {
      const deLAdministration = await notee(f.droits.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      for (const code of ASSISTANTES) {
        await b.refuse(() => lire(f.droits.id, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : lecture hors périmètre`);
        await b.refuse(() => noter(f.droits.id, { canal: 'COURRIER', dateTransmission: fr(J()) }, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : saisie hors périmètre`);
        await b.refuse(() => annuler(f.droits.id, deLAdministration.id, { motif: 'TEST motif valide' }, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : annulation hors périmètre`);
      }
      const t = await notee(f.at.id, { canal: 'REMISE_EN_MAIN_PROPRE', dateTransmission: fr(J()) }, b.par('AT'));
      assert.equal(t.auteurNom, b.comptes.AT.name.trim());
      assert.deepEqual((await lues(f.at.id, b.par('AT2'))).map((x) => x.id), [t.id], 'l’autre assistante technique la lit (périmètre du poste)');
      const annulee = await b.ok(annuler(f.at.id, t.id, { motif: 'TEST annulée par l’autre assistante' }, b.par('AT2')));
      assert.equal(annulee.annulation.parNom, b.comptes.AT2.name.trim());
      assert.deepEqual((await uneEnBase(t.id)).annuleeParId, b.comptes.AT2.id);
      // L'administration voit aussi la pièce du poste d'assistante technique.
      assert.deepEqual((await lues(f.at.id)).map((x) => x.id), [t.id]);
    });

    // ==================================================================================================================
    // Saisie : refus
    // ==================================================================================================================

    // Canal absent, inconnu, mal écrit ou non texte (liste fermée, choix 1 : pas de canal « autre ») ; date absente, invalide ou
    // non texte ; confirmation non texte ou trop longue : 400, sans écriture. Ces refus de saisie précèdent le 404 (pièce
    // inexistante) et le 409 (brouillon). Lectures écartées : un canal « AUTRE » admis ; une casse tolérée ; une date au format
    // JJ/MM/AAAA ou impossible (31-02) admise ; une confirmation booléenne valant accord.
    test('saisie : canal absent, inconnu ou mal écrit, date absente ou invalide, confirmation non texte ou de plus de 1 000 caractères : 400 au message exact, avant le 404 de la pièce et le 409 du brouillon, sans écriture', async () => {
      const valide = { canal: 'COURRIER', dateTransmission: fr(J()) };
      const cas = [
        ['canal absent', { dateTransmission: fr(J()) }, MSG.canal],
        ['canal inconnu', { ...valide, canal: 'AUTRE' }, MSG.canal],
        ['canal en minuscules', { ...valide, canal: 'courrier' }, MSG.canal],
        ['canal par son libellé', { ...valide, canal: 'Courrier' }, MSG.canal],
        ['canal non texte', { ...valide, canal: 3 }, MSG.canal],
        ['canal dans une liste', { ...valide, canal: ['COURRIER'] }, MSG.canal],
        ['date absente', { canal: 'COURRIER' }, MSG.date],
        ['date vide', { ...valide, dateTransmission: '' }, MSG.date],
        ['date impossible', { ...valide, dateTransmission: `31-02-${Y}` }, MSG.date],
        ['date à barres obliques', { ...valide, dateTransmission: fr(J()).replaceAll('-', '/') }, MSG.date],
        ['date non texte', { ...valide, dateTransmission: 20261222 }, MSG.date],
        ['confirmation booléenne', { ...valide, avertissementConfirme: true }, MSG.confirmation],
        ['confirmation nombre', { ...valide, avertissementConfirme: 1 }, MSG.confirmation],
        ['confirmation nulle', { ...valide, avertissementConfirme: null }, MSG.confirmation],
        ['confirmation objet', { ...valide, avertissementConfirme: { texte: AVERTISSEMENT.b2bSansDate } }, MSG.confirmation],
        ['confirmation de 1 001 caractères', { ...valide, avertissementConfirme: 'x'.repeat(1001) }, MSG.confirmation],
      ];
      for (const [quoi, corps, message] of cas) {
        await b.refuse(() => noter(f.asso.id, corps), 400, message, `${quoi}, pièce émise`);
        await b.refuse(() => noter(randomUUID(), corps), 400, message, `${quoi}, pièce inexistante (400 avant 404)`);
        await b.refuse(() => noter(f.brouillon.id, corps), 400, message, `${quoi}, brouillon (400 avant 409)`);
      }
      // Témoin : une confirmation de 1 000 caractères passe la saisie (aucun avertissement pour un client « Association »).
      const mille = await notee(f.asso.id, { ...valide, avertissementConfirme: 'x'.repeat(1000) });
      assert.equal(mille.avertissement, null, 'confirmation sans avertissement : rien de gardé');
    });

    // Pièce inexistante : 404 « Facture introuvable. » ; brouillon (non numéroté) : 409, avant la date (une date antérieure à sa
    // date prévue d'émission n'y change rien), sans écriture (choix 3, C5 : toute pièce numérotée, et elle seule).
    test('saisie : 404 pour une pièce inexistante ; 409 « Seule une facture ou un avoir émis se transmet. » pour un brouillon, avant le contrôle de la date, sans écriture', async () => {
      await b.refuse(() => noter(randomUUID(), { canal: 'COURRIER', dateTransmission: fr(J()) }), 404, REFUS.factureIntrouvable, 'pièce inexistante');
      await b.refuse(() => noter(f.brouillon.id, { canal: 'COURRIER', dateTransmission: fr(J()) }), 409, MSG.nonEmise, 'brouillon');
      await b.refuse(() => noter(f.brouillon.id, { canal: 'COURRIER', dateTransmission: fr(decaler(J(), -400)) }), 409, MSG.nonEmise, 'brouillon, date ancienne');
      await b.refuse(() => noter(f.brouillon.id, { canal: 'COURRIER', dateTransmission: fr(decaler(J(), 3)) }), 409, MSG.nonEmise, 'brouillon, date future');
    });

    // Choix 2 : date au plus tôt celle de l'émission de la pièce. La veille de l'émission : 400, le message donne la date
    // d'émission en JJ-MM-AAAA ; même règle pour un avoir (sa propre date d'émission). Lecture écartée : une borne au jour de la
    // saisie, ou à la date de la facture d'origine pour un avoir.
    test('saisie : une date antérieure à l’émission de la pièce est refusée (400), le message donne la date d’émission en JJ-MM-AAAA, pour une facture comme pour un avoir', async () => {
      await b.refuse(() => noter(f.passe.id, { canal: 'COURRIER', dateTransmission: fr(veille(JM10())) }), 400, MSG.avantEmission(fr(JM10())), 'veille de l’émission');
      await b.refuse(() => noter(f.passe.id, { canal: 'COURRIER', dateTransmission: veille(JM10()) }), 400, MSG.avantEmission(fr(JM10())), 'veille de l’émission, écrite AAAA-MM-JJ');
      await b.refuse(() => noter(f.avoir.id, { canal: 'COURRIER', dateTransmission: fr(veille(f.avoir.jour)) }), 400, MSG.avantEmission(fr(f.avoir.jour)), 'avoir, veille de son émission');
      // L'ordre : la date est contrôlée avant l'avertissement (client « B2B France », canal courrier).
      await b.refuse(() => noter(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(veille(JM10())) }), 400, MSG.avantEmission(fr(JM10())), 'B2B France : date avant l’avertissement');
    });

    // Choix 2 : au plus tard aujourd'hui, au fuseau de la société (CLAUDE.md : « fuseau d'entreprise pour la date civile »). Fuseau
    // de Wallis (UTC+12) : le jour de Wallis est admis, même quand il est le lendemain à Paris. Fuseau de Tahiti (UTC−10) : le
    // lendemain de Tahiti est refusé, le message donne le jour de Tahiti, même quand c'est le jour de Paris. Les trois jours ne
    // coïncident qu'entre 10 h et 12 h UTC : hors de cette plage, une lecture au fuseau de Paris ou en UTC échoue à l'un des
    // deux cas (Wallis refusé, ou lendemain de Tahiti admis). La base (déclencheur) lit le même fuseau : sinon, 500.
    test('saisie : une date future au fuseau de la société est refusée (400, jour de la société dans le message) ; le jour de la société est admis (Wallis, UTC+12 ; Tahiti, UTC−10)', async () => {
      // Pas de passage de minuit à Wallis ni à Tahiti pendant le test.
      for (;;) {
        const maintenant = new Date();
        const plusTard = new Date(maintenant.getTime() + 60_000);
        if (jourDans('Pacific/Wallis', maintenant) === jourDans('Pacific/Wallis', plusTard) && jourDans('Pacific/Tahiti', maintenant) === jourDans('Pacific/Tahiti', plusTard)) break;
        await new Promise((fin) => setTimeout(fin, 61_000));
      }
      try {
        await o.fuseau('Pacific/Wallis');
        const wallis = jourDans('Pacific/Wallis');
        const t = await notee(f.passe.id, { canal: 'COURRIER', dateTransmission: fr(wallis) });
        assert.equal(t.dateTransmission, wallis, 'jour de Wallis admis');
        await b.refuse(() => noter(f.passe.id, { canal: 'COURRIER', dateTransmission: fr(lendemain(wallis)) }), 400, MSG.future(fr(wallis)), 'lendemain de Wallis');
        await o.fuseau('Pacific/Tahiti');
        const tahiti = jourDans('Pacific/Tahiti');
        await b.refuse(() => noter(f.passe.id, { canal: 'COURRIER', dateTransmission: fr(lendemain(tahiti)) }), 400, MSG.future(fr(tahiti)), 'lendemain de Tahiti');
        assert.equal((await notee(f.passe.id, { canal: 'COURRIER', dateTransmission: fr(tahiti) })).dateTransmission, tahiti, 'jour de Tahiti admis');
      } finally {
        await o.fuseau('Europe/Paris');
      }
      // Paris : le lendemain refusé, le jour même admis.
      await b.refuse(() => noter(f.passe.id, { canal: 'COURRIER', dateTransmission: fr(lendemain(jourDans('Europe/Paris'))) }), 400, MSG.future(fr(jourDans('Europe/Paris'))), 'lendemain à Paris');
    });

    // ==================================================================================================================
    // Saisie admise, lecture
    // ==================================================================================================================

    // Choix 1, 2 et 4 : chaque canal de la liste fermée, la date d'émission et le jour même admis, en JJ-MM-AAAA comme en
    // AAAA-MM-JJ ; `apresEmission` vrai dès le lendemain de l'émission (pastille « Transmise après le jour de son émission ») ;
    // auteur et horodatage imposés par la base gardés à part ; plusieurs transmissions d'une même pièce. Lectures écartées :
    // `apresEmission` calculé « au plus tôt le jour d'émission » (>=), ou sur l'horodatage de la saisie (toujours vrai ici) ;
    // une date déclarée remplacée par le jour de la saisie ; une seule transmission par pièce.
    test('saisie : chaque canal admis ; date d’émission et jour même admis (JJ-MM-AAAA ou AAAA-MM-JJ) ; « après l’émission » vrai dès le lendemain de l’émission seulement ; auteur et horodatage gardés à part ; plusieurs transmissions d’une même pièce', async () => {
      const t0 = await horlogeBase();
      const cas = [
        ['COURRIER', fr(JM10()), JM10(), false],
        ['REMISE_EN_MAIN_PROPRE', decaler(JM10(), 1), decaler(JM10(), 1), true],
        ['COURRIEL_HORS_IRIS', fr(J()), J(), true],
        ['PLATEFORME_AGREEE', JM10(), JM10(), false],
        ['CHORUS_PRO', fr(decaler(JM10(), 5)), decaler(JM10(), 5), true],
      ];
      const creees = [];
      for (const [canal, envoyee, jour, apres] of cas) {
        const t = await notee(f.passe.id, { canal, dateTransmission: envoyee });
        assert.deepEqual(trie(Object.keys(t)), CLES_TRANSMISSION, `${canal} : clés de la réponse`);
        assert.deepEqual([t.canal, t.dateTransmission, t.apresEmission, t.avertissement, t.annulation, t.auteurNom], [canal, jour, apres, null, null, b.secours.name.trim()], `${canal} : réponse`);
        creees.push(t);
      }
      const t1 = await horlogeBase();
      const lignes = (await enBase(f.passe.id)).filter((l) => creees.some((t) => t.id === l.id));
      assert.equal(lignes.length, cas.length, 'une ligne par transmission');
      for (const [rang, t] of creees.entries()) {
        const l = lignes.find((x) => x.id === t.id);
        assert.deepEqual([l.factureId, l.canal, l.dateTransmission, l.avertissement, l.auteurId, l.auteurNom, l.motifAnnulation, l.annuleeLe, l.annuleeParId, l.annuleeParNom],
          [f.passe.id, cas[rang][0], cas[rang][2], null, b.secours.id, b.secours.name.trim(), null, null, null, null], `${t.canal} : ligne en base`);
        assert.ok(entre(l.createdAt, t0, t1), `${t.canal} : horodatage de la saisie, posé par la base`);
        assert.equal(new Date(t.createdAt).getTime(), l.createdAt.getTime(), `${t.canal} : horodatage rendu`);
      }
    });

    // Corps de la PR : « GET /api/factures/:id/transmissions », de la plus récente à la plus ancienne, annulées comprises, sans
    // identifiant d'auteur ; la lecture n'écrit rien. Lectures écartées : un tri par date déclarée (la plus récente saisie porte ici
    // la date la plus ancienne) ; une transmission annulée retirée de la liste ; `auteurId` ou `annuleeParId` exposés.
    test('lecture : transmissions de la pièce seule, de la plus récente saisie à la plus ancienne (et non par date déclarée), annulées comprises, sans identifiant d’auteur, sans écriture', async () => {
      const piece = await emise(c.asso);
      const premiere = await notee(piece.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      const seconde = await notee(piece.id, { canal: 'CHORUS_PRO', dateTransmission: fr(J()) });
      const troisieme = await notee(piece.id, { canal: 'REMISE_EN_MAIN_PROPRE', dateTransmission: fr(J()) });
      await b.ok(annuler(piece.id, seconde.id, { motif: 'TEST saisie en double' }));
      const lu = await b.sansEcriture(() => lire(piece.id), 200, 'lecture');
      assert.deepEqual(Object.keys(lu), ['transmissions']);
      assert.deepEqual(lu.transmissions.map((t) => t.id), [troisieme.id, seconde.id, premiere.id], 'plus récente d’abord');
      for (const t of lu.transmissions) {
        assert.deepEqual(trie(Object.keys(t)), CLES_TRANSMISSION, 'clés de chaque transmission');
        if (t.annulation) assert.deepEqual(trie(Object.keys(t.annulation)), CLES_ANNULATION, 'clés de l’annulation');
      }
      assert.ok(!JSON.stringify(lu).includes(b.secours.id), 'aucun identifiant de compte dans la lecture');
      assert.deepEqual(lu.transmissions[2], premiere, 'la transmission relue est celle rendue à la saisie');
      // Une autre pièce n'a pas ces transmissions.
      assert.deepEqual(await lues(f.b2bJour.id), []);
    });

    // Choix 3 et C5 : un avoir émis, une facture annulée par son avoir et une facture réglée se transmettent ; la date d'un avoir
    // est bornée par sa propre émission. Lecture écartée : la seule facture « émise » admise.
    test('pièces : un avoir émis, une facture annulée et une facture réglée se transmettent (C5) ; un brouillon, non (409)', async () => {
      for (const [quoi, piece] of [['avoir émis', f.avoir], ['facture annulée', f.annulee], ['facture réglée', f.reglee]]) {
        const t = await notee(piece.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
        assert.deepEqual((await enBase(piece.id)).map((l) => l.id), [t.id], `${quoi} : transmission notée`);
      }
      await b.refuse(() => noter(f.brouillon.id, { canal: 'PLATEFORME_AGREEE', dateTransmission: fr(J()) }), 409, MSG.nonEmise, 'brouillon');
      assert.deepEqual(await enBase(f.brouillon.id), []);
    });

    // ==================================================================================================================
    // Avertissement à confirmer (choix 6, C2 à C4, C6)
    // ==================================================================================================================

    // Client « B2B France », canal hors plateforme : sans date d'obligation, 409 au code AVERTISSEMENT_A_CONFIRMER avec le texte
    // sans date (C4, N-989-3 de l'avis sur #989), sans écriture ; confirmé par son texte exact, 201, texte gardé avec la
    // transmission (C6) ; confirmé par un autre texte (celui d'une autre situation, ou le texte d'avant l'avis), de nouveau 409,
    // sans écriture ; plateforme agréée : aucun avertissement.
    // Lectures écartées : un refus définitif (choix 6 : « et non un refus ») ; une confirmation booléenne ou approximative ;
    // l'avertissement perdu une fois confirmé ; un avertissement pour la plateforme agréée.
    test('avertissement « B2B France » sans date d’obligation : 409 AVERTISSEMENT_A_CONFIRMER au texte qui invite à renseigner la date, sans écriture ; confirmé par le texte exact, 201 et texte gardé ; un autre texte ou celui d’avant l’avis, 409 ; plateforme agréée, aucun', async () => {
      const avertissement = await b.refuse(() => noter(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()) }), 409, AVERTISSEMENT.b2bSansDate, 'courrier, sans date d’obligation');
      assert.deepEqual(avertissement.body, { error: AVERTISSEMENT.b2bSansDate, code: CODE_AVERTISSEMENT, avertissement: AVERTISSEMENT.b2bSansDate }, 'corps de la réponse');
      // Une raison valide jointe n'y change rien (K-2e, D3 : la confirmation exacte d'abord).
      for (const autre of [AVERTISSEMENT.b2b(fr(JM10())), AVERTISSEMENT.entitePublique, `${AVERTISSEMENT.b2bSansDate} `, AVERTISSEMENT.b2bSansDate.replaceAll('’', '\''), ANCIENS_AVERTISSEMENTS.b2bSansDate, '']) {
        const res = await b.refuse(() => noter(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: autre, raisonAvertissement: RAISON }), 409, AVERTISSEMENT.b2bSansDate, `confirmation d’un autre texte : ${autre.slice(0, 30)}`);
        assert.equal(res.body.code, CODE_AVERTISSEMENT);
      }
      const confirmee = await notee(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.b2bSansDate, raisonAvertissement: RAISON });
      assert.equal(confirmee.avertissement, AVERTISSEMENT.b2bSansDate, 'texte confirmé rendu');
      assert.equal((await uneEnBase(confirmee.id)).avertissement, AVERTISSEMENT.b2bSansDate, 'texte confirmé gardé en base');
      // Les autres canaux hors plateforme, Chorus Pro compris (choix 6 : « canal hors plateforme »).
      for (const canal of ['CHORUS_PRO', 'REMISE_EN_MAIN_PROPRE', 'COURRIEL_HORS_IRIS']) {
        await b.refuse(() => noter(f.b2b.id, { canal, dateTransmission: fr(J()) }), 409, AVERTISSEMENT.b2bSansDate, `${canal}, sans date d’obligation`);
      }
      const plateforme = await notee(f.b2b.id, { canal: 'PLATEFORME_AGREEE', dateTransmission: fr(J()) });
      assert.equal(plateforme.avertissement, null, 'plateforme agréée : aucun avertissement');
      // Une confirmation envoyée sans avertissement n'est pas gardée.
      const superflue = await notee(f.b2b.id, { canal: 'PLATEFORME_AGREEE', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.b2bSansDate });
      assert.equal((await uneEnBase(superflue.id)).avertissement, null, 'confirmation sans avertissement : rien de gardé');
    });

    // C2 : la date d'obligation se compare à la date d'émission de la pièce (J − 10). Date d'obligation égale à l'émission :
    // avertissement daté (texte de l'avis sur #986) ; date d'obligation au lendemain de l'émission : aucun ; la date de la
    // transmission n'y entre pas (transmission datée de J, après une obligation au lendemain de l'émission : toujours aucun).
    // Lectures écartées : une comparaison stricte (« après » la date d'obligation : J − 10 = obligation, pas d'avertissement) ;
    // une comparaison à la date de la transmission ou au jour de la saisie (avertissement pour l'obligation à J − 9) ; le texte
    // sans date gardé alors que la date est renseignée ; le texte daté d'avant l'avis sur #989 encore confirmable.
    test('avertissement « B2B France » avec date d’obligation (C2) : pièce émise le jour même de l’obligation, texte daté en JJ-MM-AAAA ; obligation au lendemain de l’émission, aucun avertissement, quelle que soit la date de transmission', async () => {
      try {
        await reglerObligation(JM10());
        const res = await b.refuse(() => noter(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()) }), 409, AVERTISSEMENT.b2b(fr(JM10())), 'obligation le jour de l’émission');
        assert.deepEqual([res.body.code, res.body.avertissement], [CODE_AVERTISSEMENT, AVERTISSEMENT.b2b(fr(JM10()))]);
        // Le texte sans date ne vaut plus une fois la date renseignée, ni le texte daté d'avant l'avis sur #989.
        await b.refuse(() => noter(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.b2bSansDate }), 409, AVERTISSEMENT.b2b(fr(JM10())), 'texte sans date confirmé');
        await b.refuse(() => noter(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: ANCIENS_AVERTISSEMENTS.b2b(fr(JM10())) }), 409, AVERTISSEMENT.b2b(fr(JM10())), 'texte daté d’avant l’avis confirmé');
        // Chorus Pro, cité par le texte daté parmi les autres canaux (N-989-2), est averti du même texte.
        await b.refuse(() => noter(f.b2b.id, { canal: 'CHORUS_PRO', dateTransmission: fr(J()) }), 409, AVERTISSEMENT.b2b(fr(JM10())), 'Chorus Pro, obligation le jour de l’émission');
        const confirmee = await notee(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.b2b(fr(JM10())), raisonAvertissement: RAISON });
        assert.equal((await uneEnBase(confirmee.id)).avertissement, AVERTISSEMENT.b2b(fr(JM10())));
        // Pièce émise avant l'obligation : J − 10 < J − 9.
        await reglerObligation(decaler(JM10(), 1));
        const sans = await notee(f.b2b.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
        assert.equal(sans.avertissement, null, 'obligation au lendemain de l’émission : aucun avertissement');
        // Une pièce du jour, émise après cette obligation : avertissement daté du lendemain de J − 10.
        await b.refuse(() => noter(f.b2bJour.id, { canal: 'COURRIER', dateTransmission: fr(J()) }), 409, AVERTISSEMENT.b2b(fr(decaler(JM10(), 1))), 'pièce du jour, après l’obligation');
      } finally {
        await reglerObligation(null);
      }
    });

    // C3 : client « Entité publique », canal ni Chorus Pro ni plateforme agréée : avertissement au texte de R-989-1 (avis sur #989),
    // quelle que soit la date d'obligation (renseignée après l'émission, ou non) ; Chorus Pro et plateforme agréée : aucun. Client
    // « Association » : aucun avertissement, quel que soit le canal. Lectures écartées : Chorus Pro averti pour une entité
    // publique ; la règle de la date d'obligation appliquée aux entités publiques ; un avertissement pour un client d'un autre
    // type ; le texte d'avant l'avis (« par Chorus Pro ou par une plateforme agréée ») encore confirmable.
    test('avertissement « Entité publique » (C3) : courrier, remise en main propre et courriel hors d’Iris avertis, quelle que soit la date d’obligation ; Chorus Pro et plateforme agréée admis sans avertissement ; client « Association » jamais averti', async () => {
      try {
        for (const obligation of [null, lendemain(J())]) {
          await reglerObligation(obligation);
          for (const canal of ['COURRIER', 'REMISE_EN_MAIN_PROPRE', 'COURRIEL_HORS_IRIS']) {
            const res = await b.refuse(() => noter(f.public.id, { canal, dateTransmission: fr(J()) }), 409, AVERTISSEMENT.entitePublique, `${canal}, obligation ${obligation ?? 'non renseignée'}`);
            assert.equal(res.body.code, CODE_AVERTISSEMENT);
          }
        }
      } finally {
        await reglerObligation(null);
      }
      for (const canal of ['CHORUS_PRO', 'PLATEFORME_AGREEE']) {
        assert.equal((await notee(f.public.id, { canal, dateTransmission: fr(J()) })).avertissement, null, `${canal} : aucun avertissement`);
      }
      await b.refuse(() => noter(f.public.id, { canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: ANCIENS_AVERTISSEMENTS.entitePublique }), 409, AVERTISSEMENT.entitePublique, 'texte d’avant l’avis (R-989-1) confirmé');
      const confirmee = await notee(f.public.id, { canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.entitePublique, raisonAvertissement: RAISON });
      assert.equal((await uneEnBase(confirmee.id)).avertissement, AVERTISSEMENT.entitePublique, 'texte confirmé gardé');
      try {
        await reglerObligation(JM10());
        for (const canal of CANAUX) assert.equal((await notee(f.asso.id, { canal, dateTransmission: fr(J()) })).avertissement, null, `Association, ${canal}`);
      } finally {
        await reglerObligation(null);
      }
    });

    // Copie figée : le type du client est celui copié à l'émission (clientTypeClient, FE-2a-2), et non celui de la fiche changé
    // depuis ; à défaut de copie (pièce émise avant FE-2a-2, posée en mode réplica), celui de la fiche. Lectures écartées : la fiche
    // relue à la saisie (« B2B France » devenu « Association » ne serait plus averti, et l'inverse le serait) ; une copie nulle
    // valant « aucun avertissement ».
    test('avertissement : le type du client est celui copié à l’émission, et non celui de la fiche modifié depuis ; sans copie (pièce émise avant FE-2a-2), celui de la fiche', async () => {
      assert.deepEqual([(await pieceEnBase(f.b2bChange.id)).clientTypeClient, (await pieceEnBase(f.assoChange.id)).clientTypeClient], ['B2B_FRANCE', 'ASSOCIATION'], 'témoin : types copiés à l’émission');
      await b.ok(b.appeler('put', `/clients/${c.b2bChange.id}`, { typeClient: 'ASSOCIATION' }));
      await b.ok(b.appeler('put', `/clients/${c.assoChange.id}`, { typeClient: 'B2B_FRANCE', siren: b.sirenLibre() }));
      const fiches = (await b.sql.query('SELECT "id", "typeClient" FROM "Client" WHERE "id" = ANY($1::text[])', [[c.b2bChange.id, c.assoChange.id]])).rows;
      assert.deepEqual(Object.fromEntries(fiches.map((x) => [x.id, x.typeClient])), { [c.b2bChange.id]: 'ASSOCIATION', [c.assoChange.id]: 'B2B_FRANCE' }, 'témoin : fiches changées');
      await b.refuse(() => noter(f.b2bChange.id, { canal: 'COURRIER', dateTransmission: fr(J()) }), 409, AVERTISSEMENT.b2bSansDate, 'B2B France à l’émission, Association depuis');
      assert.equal((await notee(f.assoChange.id, { canal: 'COURRIER', dateTransmission: fr(J()) })).avertissement, null, 'Association à l’émission, B2B France depuis');
      // Sans copie du type : la fiche, changée en « B2B France », décide.
      await o.sqlReplica([['UPDATE "Facture" SET "clientTypeClient" = NULL WHERE "id" = $1', [f.sansCopie.id]]]);
      assert.equal((await pieceEnBase(f.sansCopie.id)).clientTypeClient, null, 'témoin : copie nulle');
      assert.equal((await notee(f.sansCopie.id, { canal: 'COURRIER', dateTransmission: fr(J()) })).avertissement, null, 'sans copie, fiche « Association » : aucun avertissement');
      await b.ok(b.appeler('put', `/clients/${c.b2bSansCopie.id}`, { typeClient: 'B2B_FRANCE', siren: b.sirenLibre() }));
      await b.refuse(() => noter(f.sansCopie.id, { canal: 'COURRIER', dateTransmission: fr(J()) }), 409, AVERTISSEMENT.b2bSansDate, 'sans copie, fiche « B2B France »');
    });

    // Copie figée (C6) : l'avertissement confirmé et le nom de l'auteur restent ceux de la saisie, après un changement de la date
    // d'obligation et un changement du nom du compte. Lecture écartée : un avertissement ou un nom recalculés à la lecture. Lot K-2e :
    // la raison confirmée reste aussi celle de la saisie (gardée avec la transmission).
    test('copie figée : l’avertissement confirmé, sa raison et le nom de l’auteur restent ceux de la saisie après un changement de la date d’obligation et du nom du compte', async () => {
      const t = await notee(f.b2bJour.id, { canal: 'REMISE_EN_MAIN_PROPRE', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.b2bSansDate, raisonAvertissement: RAISON }, b.par('AD'));
      const nom = b.comptes.AD.name.trim();
      try {
        await reglerObligation(JM10());
        await b.sql.query('UPDATE "User" SET "name" = $2 WHERE "id" = $1', [b.comptes.AD.id, 'TEST K-2d nom changé']);
        const relue = (await lues(f.b2bJour.id)).find((x) => x.id === t.id);
        assert.deepEqual([relue.avertissement, relue.raisonAvertissement, relue.auteurNom], [AVERTISSEMENT.b2bSansDate, RAISON, nom]);
      } finally {
        await b.sql.query('UPDATE "User" SET "name" = $2 WHERE "id" = $1', [b.comptes.AD.id, b.comptes.AD.name]);
        await reglerObligation(null);
      }
    });

    // Nom de l'auteur copié comme pour un envoi (documents/envois.ts) : son nom, à défaut son adresse électronique. Lecture
    // écartée : un nom vide écrit (la base le refuserait : 500).
    test('auteur sans nom : son adresse électronique est copiée comme nom, à la saisie comme à l’annulation', async () => {
      const compte = await b.prisma.user.create({ data: { email: `k2d.sans.nom.${b.suffixe()}@iris.test`, name: '   ', role: 'ADMIN' } });
      const auth = b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET));
      const t = await notee(f.asso.id, { canal: 'COURRIER', dateTransmission: fr(J()) }, auth);
      assert.equal(t.auteurNom, compte.email);
      const annulee = await b.ok(annuler(f.asso.id, t.id, { motif: 'TEST auteur sans nom' }, auth));
      assert.equal(annulee.annulation.parNom, compte.email);
    });

    // ==================================================================================================================
    // Annulation motivée (choix 5)
    // ==================================================================================================================

    // Motif absent, trop court (2 caractères après retrait des espaces), trop long (501), non texte ou avec un caractère de
    // contrôle : 400, avant le 404 de la pièce et de la transmission ; 3 et 500 caractères admis. Transmission d'une autre pièce
    // ou inexistante : 404 « Transmission introuvable. » ; pièce inexistante : 404 « Facture introuvable. » ; déjà annulée : 409.
    // Lectures écartées : un motif facultatif ; des bornes de 1 ou de 255 caractères ; une transmission annulée par le chemin
    // d'une autre pièce ; une seconde annulation qui réécrirait le motif.
    test('annulation : motif absent, de moins de 3 ou de plus de 500 caractères, non texte ou avec un caractère de contrôle, 400 ; transmission d’une autre pièce ou inexistante, 404 ; pièce inexistante, 404 ; déjà annulée, 409 ; tout sans écriture', async () => {
      const t = await notee(f.annulations.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      const autre = await notee(f.asso.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      for (const [quoi, corps] of [
        ['motif absent', {}], ['motif vide', { motif: '' }], ['deux caractères', { motif: '  ab  ' }], ['501 caractères', { motif: 'm'.repeat(501) }],
        ['motif non texte', { motif: 12345 }], ['caractère de contrôle', { motif: 'TEST\u0007motif' }], ['caractère invisible', { motif: 'TEST\u200bmotif' }],
      ]) {
        await b.refuse(() => annuler(f.annulations.id, t.id, corps), 400, MSG.motif, quoi);
        await b.refuse(() => annuler(randomUUID(), randomUUID(), corps), 400, MSG.motif, `${quoi}, pièce et transmission inexistantes (400 avant 404)`);
      }
      await b.refuse(() => annuler(f.annulations.id, autre.id, { motif: 'TEST motif valide' }), 404, MSG.transmissionIntrouvable, 'transmission d’une autre pièce');
      await b.refuse(() => annuler(f.annulations.id, randomUUID(), { motif: 'TEST motif valide' }), 404, MSG.transmissionIntrouvable, 'transmission inexistante');
      await b.refuse(() => annuler(randomUUID(), t.id, { motif: 'TEST motif valide' }), 404, REFUS.factureIntrouvable, 'pièce inexistante');
      // Bornes admises : 3 caractères (après retrait des espaces) et 500.
      const trois = await b.ok(annuler(f.annulations.id, t.id, { motif: '  abc  ' }));
      assert.equal(trois.annulation.motif, 'abc', 'motif enregistré sans les espaces autour');
      await b.refuse(() => annuler(f.annulations.id, t.id, { motif: 'TEST seconde annulation' }), 409, MSG.dejaAnnulee, 'déjà annulée');
      assert.equal((await uneEnBase(t.id)).motifAnnulation, 'abc', 'premier motif gardé');
      const cinqCents = await b.ok(annuler(f.asso.id, autre.id, { motif: 'é'.repeat(500) }));
      assert.equal([...cinqCents.annulation.motif].length, 500);
    });

    // Choix 5 : l'annulation renseigne une fois le motif, l'instant (posé par la base) et l'auteur ; rien d'autre ne change, rien ne
    // s'efface ; la transmission reste lisible, avec son annulation. Lecture écartée : une suppression ; un instant pris au client.
    test('annulation : motif, instant posé par la base et auteur renseignés, rien d’autre ne change ; la transmission reste lisible avec son annulation', async () => {
      const t = await notee(f.annulations.id, { canal: 'CHORUS_PRO', dateTransmission: fr(J()) }, b.par('DIR'));
      const avant = await uneEnBase(t.id);
      const t0 = await horlogeBase();
      const annulee = await b.ok(annuler(f.annulations.id, t.id, { motif: 'TEST canal saisi par erreur' }, b.par('AD')));
      const t1 = await horlogeBase();
      assert.deepEqual(trie(Object.keys(annulee)), CLES_TRANSMISSION);
      assert.deepEqual(trie(Object.keys(annulee.annulation)), CLES_ANNULATION);
      assert.deepEqual([annulee.id, annulee.canal, annulee.dateTransmission, annulee.auteurNom, annulee.annulation.motif, annulee.annulation.parNom],
        [t.id, 'CHORUS_PRO', t.dateTransmission, b.comptes.DIR.name.trim(), 'TEST canal saisi par erreur', b.comptes.AD.name.trim()]);
      const apres = await uneEnBase(t.id);
      assert.deepEqual({ ...apres, motifAnnulation: null, annuleeLe: null, annuleeParId: null, annuleeParNom: null }, avant, 'rien d’autre ne change');
      assert.deepEqual([apres.motifAnnulation, apres.annuleeParId, apres.annuleeParNom], ['TEST canal saisi par erreur', b.comptes.AD.id, b.comptes.AD.name.trim()]);
      assert.ok(entre(apres.annuleeLe, t0, t1), 'instant de l’annulation posé par la base');
      assert.equal(new Date(annulee.annulation.le).getTime(), apres.annuleeLe.getTime());
      const relue = (await lues(f.annulations.id)).find((x) => x.id === t.id);
      assert.deepEqual(relue, annulee, 'la transmission annulée reste lisible, avec son annulation');
    });

    // Verrou de la transmission (FOR UPDATE) : deux annulations simultanées, une seule réussit, l'autre reçoit 409 ; un seul motif
    // en base. Lecture écartée : deux annulations acceptées, la seconde écrasant la première (la base la refuserait : 500).
    test('annulation : deux annulations simultanées de la même transmission, une seule réussit, l’autre reçoit 409 « déjà annulée »', async () => {
      const t = await notee(f.annulations.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      const reponses = await Promise.all([
        annuler(f.annulations.id, t.id, { motif: 'TEST première annulation' }),
        annuler(f.annulations.id, t.id, { motif: 'TEST seconde annulation' }, b.par('AD')),
      ]);
      assert.deepEqual(reponses.map((r) => r.status).sort(), [200, 409], JSON.stringify(reponses.map((r) => r.body)));
      const refusee = reponses.find((r) => r.status === 409);
      assert.equal(refusee.body.error, MSG.dejaAnnulee);
      const gagnante = reponses.find((r) => r.status === 200);
      assert.equal((await uneEnBase(t.id)).motifAnnulation, gagnante.body.annulation.motif);
    });

    // Audit des droits de #989, T1 : même cas, sans laisser la concurrence au hasard de l'ordonnancement. Une connexion du test
    // tient le verrou de la ligne de la transmission ; les deux annulations l'attendent (deux attentes de verrou vues dans
    // pg_stat_activity), puis il est rendu. Avec le verrou de la route (FOR UPDATE avant la relecture), la seconde relit une
    // transmission annulée : 409. Sans lui, les deux relisent une transmission non annulée et la base refuse la seconde mise à
    // jour : 500. Lecture écartée : un 409 obtenu parce que les deux requêtes se sont suivies sans se croiser.
    test('annulation : deux annulations retenues sur le verrou de la transmission puis libérées ensemble : une seule réussit, l’autre reçoit 409 « déjà annulée »', async () => {
      const t = await notee(f.annulations.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      const cx = await b.pool.connect();
      let reponses;
      try {
        await cx.query('BEGIN');
        await cx.query(`SELECT 1 FROM "${TABLE}" WHERE "id" = $1 FOR UPDATE`, [t.id]);
        const attentes = async () => (await b.sql.query(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> $1`, [cx.processID])).rows[0].n;
        // `then` lance chaque requête tout de suite (supertest n'envoie rien avant).
        const enCours = [
          annuler(f.annulations.id, t.id, { motif: 'TEST première annulation retenue' }).then((r) => r),
          annuler(f.annulations.id, t.id, { motif: 'TEST seconde annulation retenue' }, b.par('AD')).then((r) => r),
        ];
        const limite = Date.now() + 15_000;
        while (await attentes() < 2) {
          assert.ok(Date.now() < limite, 'les deux annulations attendent le verrou de la transmission');
          await new Promise((fin) => setTimeout(fin, 20));
        }
        await cx.query('COMMIT');
        reponses = await Promise.all(enCours);
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        cx.release();
      }
      assert.deepEqual(reponses.map((r) => r.status).sort(), [200, 409], JSON.stringify(reponses.map((r) => r.body)));
      assert.equal(reponses.find((r) => r.status === 409).body.error, MSG.dejaAnnulee);
      assert.equal((await uneEnBase(t.id)).motifAnnulation, reponses.find((r) => r.status === 200).body.annulation.motif);
    });

    // Verrou de l'annulation restreint à la pièce du chemin (N4 de l'audit des droits de #989, appliqué au code : « AND
    // "factureId" = … ») : une connexion du test tient le verrou d'une transmission de la pièce « Association » ; son annulation
    // par le chemin d'une autre pièce, visible, répond 404 « Transmission introuvable. » sans attendre ce verrou (aucune attente de
    // verrou dans pg_stat_activity tant que la réponse n'est pas arrivée), et rien n'est écrit. Lecture écartée : un verrou pris
    // par le seul identifiant de la transmission (la requête attendrait la fin de la transaction du test, attente vue).
    test('annulation : la transmission d’une autre pièce, verrouillée ailleurs, reçoit 404 « Transmission introuvable. » sans attendre son verrou, sans écriture', async () => {
      const t = await notee(f.asso.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      const avant = await b.empreinte();
      const cx = await b.pool.connect();
      let reponse = null;
      try {
        await cx.query('BEGIN');
        await cx.query(`SELECT 1 FROM "${TABLE}" WHERE "id" = $1 FOR UPDATE`, [t.id]);
        const attentes = async () => (await b.sql.query(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> $1`, [cx.processID])).rows[0].n;
        const enCours = annuler(f.annulations.id, t.id, { motif: 'TEST chemin d’une autre pièce' }).then((r) => { reponse = r; });
        const limite = Date.now() + 15_000;
        while (reponse === null) {
          assert.equal(await attentes(), 0, 'l’annulation par le chemin d’une autre pièce n’attend pas le verrou de la transmission');
          assert.ok(Date.now() < limite, 'réponse attendue pendant que le verrou est tenu');
          await new Promise((fin) => setTimeout(fin, 20));
        }
        await enCours;
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        cx.release();
      }
      assert.equal(reponse.status, 404, JSON.stringify(reponse.body));
      assert.equal(reponse.body.error, MSG.transmissionIntrouvable);
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], 'rien n’est écrit');
      assert.equal((await uneEnBase(t.id)).motifAnnulation, null, 'la transmission reste non annulée');
    });

    // ==================================================================================================================
    // Liste « à transmettre » de la facturation automatique (choix 3, 4 et 5)
    // ==================================================================================================================

    // Une facture émise par Iris sort de la liste et de l'alerte (le lendemain) dès qu'une transmission est notée, par
    // l'assistante technique comme par l'administration ; une seconde transmission, puis l'annulation de la première, ne l'y
    // remettent pas (il lui reste une transmission) ; l'annulation de la dernière l'y remet, avec l'alerte. Une transmission notée
    // sur une facture d'une autre origine ne la fait pas entrer dans la liste. Lectures écartées : une transmission annulée qui
    // compterait encore ; une annulation qui remettrait la facture alors qu'une autre transmission reste ; la liste vidée par une
    // seule saisie sur n'importe quelle pièce.
    test('liste « à transmettre » : une facture émise par Iris en sort avec l’alerte dès une transmission notée (par l’assistante technique), y reste sortie tant qu’une transmission non annulée demeure, y revient après l’annulation de la dernière', async () => {
      const demain = new Date(Date.now() + 86_400_000);
      const dansLaListe = async (auth = b.par('SA')) => (await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents/facturation-automatique', undefined, auth), 200, 'état')).facturesAEnvoyer.map((x) => x.id);
      const alerteDemain = async () => (await fa.etatFacturationAutomatique('SUPERADMIN', demain)).alerte;
      assert.deepEqual(await dansLaListe(), [f.iris.id], 'témoin : la facture d’Iris est à transmettre');
      assert.deepEqual(await dansLaListe(b.par('AT')), [f.iris.id], 'témoin : l’assistante technique la voit');
      assert.equal(await alerteDemain(), ALERTE_UNE, 'témoin : alerte le lendemain');

      const premiere = await notee(f.iris.id, { canal: 'COURRIER', dateTransmission: fr(J()) }, b.par('AT'));
      assert.deepEqual(await dansLaListe(), [], 'transmission notée : sortie de la liste');
      assert.equal(await alerteDemain(), null, 'transmission notée : aucune alerte');
      const seconde = await notee(f.iris.id, { canal: 'PLATEFORME_AGREEE', dateTransmission: fr(J()) });
      await b.ok(annuler(f.iris.id, premiere.id, { motif: 'TEST courrier noté par erreur' }, b.par('AT')));
      assert.deepEqual(await dansLaListe(), [], 'une transmission non annulée demeure : toujours sortie');
      await b.ok(annuler(f.iris.id, seconde.id, { motif: 'TEST plateforme notée par erreur' }));
      assert.deepEqual(await dansLaListe(), [f.iris.id], 'plus aucune transmission non annulée : de retour dans la liste');
      assert.equal(await alerteDemain(), ALERTE_UNE, 'de retour dans l’alerte');
      // Une transmission d'une autre pièce ne change rien à la liste ; une nouvelle transmission de la facture d'Iris l'en sort.
      await notee(f.liste.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      assert.deepEqual(await dansLaListe(), [f.iris.id]);
      await notee(f.iris.id, { canal: 'REMISE_EN_MAIN_PROPRE', dateTransmission: fr(J()) }, b.par('AT2'));
      assert.deepEqual(await dansLaListe(), []);
      assert.deepEqual((await lues(f.iris.id)).map((t) => [t.canal, t.annulation !== null]), [['REMISE_EN_MAIN_PROPRE', false], ['PLATEFORME_AGREEE', true], ['COURRIER', true]], 'les annulées restent lisibles');
    });

    // ==================================================================================================================
    // Gardes en base (migration 20261222160000)
    // ==================================================================================================================

    // Seule modification admise : l'annulation d'une transmission non annulée, instant posé par la base ; toute autre colonne, une
    // seconde annulation ou une annulation qui change aussi une colonne : refusées. Lectures écartées : une garde limitée à la route
    // (un client SQL réécrirait le canal ou la date) ; un instant d'annulation choisi par l'appelant.
    test('base : modification refusée hors annulation (chaque colonne, annulation qui change aussi une colonne, seconde annulation) ; annulation admise une fois, instant posé par la base ; CHECK de l’annulation complète', async () => {
      const t = await notee(f.gardes.id, { canal: 'COURRIER', dateTransmission: fr(J()) });
      const annulation = `"motifAnnulation" = 'TEST motif SQL', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST secours'`;
      for (const [quoi, set] of [
        ['canal', '"canal" = \'CHORUS_PRO\''], ['date', '"dateTransmission" = "dateTransmission" - 1'], ['avertissement', '"avertissement" = \'TEST\''],
        ['auteur', `"auteurId" = '${randomUUID()}'`], ['nom de l’auteur', '"auteurNom" = \'TEST autre\''], ['horodatage', '"createdAt" = "createdAt" - interval \'20 years\''],
        ['pièce', `"factureId" = '${f.asso.id}'`], ['identifiant', `"id" = '${randomUUID()}'`],
        ['annulation et canal', `${annulation}, "canal" = 'CHORUS_PRO'`], ['annulation et date', `${annulation}, "dateTransmission" = "dateTransmission" - 1`],
        ['annulation sans motif', `"annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST secours', "annuleeLe" = now()`],
      ]) {
        const erreur = await b.essaiSql([[`UPDATE "${TABLE}" SET ${set} WHERE "id" = $1`, [t.id]]]);
        assert.deepEqual(erreur && [erreur.code, erreur.message], ['P0001', BASE.annulationSeule], quoi);
      }
      // Annulation incomplète ou motif trop court : contrainte de l'annulation.
      for (const [quoi, set] of [['motif de 2 caractères', `"motifAnnulation" = 'ab', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST'`], ['auteur absent', '"motifAnnulation" = \'TEST motif\'']]) {
        const erreur = await b.essaiSql([[`UPDATE "${TABLE}" SET ${set} WHERE "id" = $1`, [t.id]]]);
        assert.deepEqual(erreur && [erreur.code, erreur.constraint], ['23514', 'TransmissionFacture_annulation_check'], quoi);
      }
      // Annulation admise, instant imposé (l'instant demandé, vingt ans plus tôt, est ignoré).
      const annuleeLe = await dansTransactionAnnulee(async (cx) => {
        const { rows: [{ debut }] } = await cx.query('SELECT clock_timestamp() AS debut');
        await cx.query(`UPDATE "${TABLE}" SET ${annulation}, "annuleeLe" = now() - interval '20 years' WHERE "id" = $1`, [t.id]);
        const { rows: [r] } = await cx.query(`SELECT "annuleeLe", clock_timestamp() AS fin FROM "${TABLE}" WHERE "id" = $1`, [t.id]);
        return { ...r, debut };
      });
      assert.ok(entre(annuleeLe.annuleeLe, annuleeLe.debut, annuleeLe.fin), `instant posé par la base : ${annuleeLe.annuleeLe.toISOString()}`);
      // Seconde annulation : refusée.
      await b.ok(annuler(f.gardes.id, t.id, { motif: 'TEST première annulation' }));
      const erreur = await b.essaiSql([[`UPDATE "${TABLE}" SET "motifAnnulation" = 'TEST réécrit' WHERE "id" = $1`, [t.id]]]);
      assert.deepEqual(erreur && [erreur.code, erreur.message], ['P0001', BASE.annulationSeule], 'seconde annulation');
    });

    // À l'ajout : horodatage posé par la base, aucune annulation, pièce numérotée (émise, réglée ou annulée), date comprise entre
    // la date d'émission et le jour civil de la société, canal de la liste, auteur nommé, avertissement non vide. Lectures
    // écartées : un horodatage antidaté par l'appelant ; une transmission d'un brouillon ou hors bornes écrite sans passer par l'API.
    test('base : à l’ajout, horodatage posé par la base, annulation refusée, brouillon refusé, date hors bornes refusée, canal hors liste, auteur sans nom et avertissement vide refusés', async () => {
      const ligne = (extra = {}) => ({ id: randomUUID(), factureId: f.gardes.id, canal: 'COURRIER', dateTransmission: J(), auteurId: b.secours.id, auteurNom: 'TEST SQL', ...extra });
      const inserer = (l) => [`INSERT INTO "${TABLE}" (${Object.keys(l).map((col) => `"${col}"`).join(', ')}) VALUES (${Object.keys(l).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(l)];
      const message = async (l) => {
        const erreur = await b.essaiSql([inserer(l)]);
        return erreur && [erreur.code, erreur.constraint ?? erreur.message];
      };
      assert.equal(await b.essaiSql([inserer(ligne())]), null, 'témoin : ajout valide admis (essai annulé)');
      assert.deepEqual(await message(ligne({ motifAnnulation: 'TEST motif', annuleeParId: b.secours.id, annuleeParNom: 'TEST' })), ['P0001', BASE.sansAnnulation], 'annulation à l’ajout');
      assert.deepEqual(await message(ligne({ annuleeLe: new Date() })), ['P0001', BASE.sansAnnulation], 'instant d’annulation à l’ajout');
      assert.deepEqual(await message(ligne({ factureId: f.brouillon.id })), ['P0001', BASE.pieceEmise], 'brouillon');
      assert.deepEqual(await message(ligne({ dateTransmission: veille(f.gardes.jour) })), ['P0001', BASE.date], 'veille de l’émission');
      assert.deepEqual(await message(ligne({ dateTransmission: lendemain(jourDans('Europe/Paris')) })), ['P0001', BASE.date], 'lendemain');
      assert.deepEqual(await message(ligne({ canal: 'AUTRE' })), ['23514', 'TransmissionFacture_canal_check'], 'canal hors liste');
      assert.deepEqual(await message(ligne({ auteurNom: '   ' })), ['23514', 'TransmissionFacture_auteur_nomme'], 'auteur sans nom');
      // Avec sa raison (K-2e : sans elle, le déclencheur refuse l'ajout avant la contrainte de l'avertissement).
      assert.deepEqual(await message(ligne({ avertissement: '  ', raisonAvertissement: RAISON })), ['23514', 'TransmissionFacture_avertissement_renseigne'], 'avertissement vide');
      for (const piece of [f.annulee, f.avoir, f.reglee]) assert.equal(await b.essaiSql([inserer(ligne({ factureId: piece.id }))]), null, `${piece.id} : pièce numérotée admise`);
      const cree = await dansTransactionAnnulee(async (cx) => {
        const { rows: [{ debut }] } = await cx.query('SELECT clock_timestamp() AS debut');
        const l = ligne({ createdAt: '2001-01-01 00:00:00+00' });
        await cx.query(...inserer(l));
        const { rows: [r] } = await cx.query(`SELECT "createdAt", clock_timestamp() AS fin FROM "${TABLE}" WHERE "id" = $1`, [l.id]);
        return { ...r, debut };
      });
      assert.ok(entre(cree.createdAt, cree.debut, cree.fin), `horodatage posé par la base : ${cree.createdAt.toISOString()}`);
    });

    // Suppression : refusée avant l'échéance (dix ans, règle (d), depuis la saisie ou l'annulation si elle est plus tardive),
    // sans exercice connu et pendant un gel du client ; admise une fois échue ; une suppression qui mêle une échue et une non
    // échue est refusée entière ; vidage refusé. Lectures écartées : une échéance comptée depuis la seule saisie (la transmission
    // saisie il y a douze ans et annulée il y a dix ans partirait) ; une suppression admise pendant un gel ; un vidage admis.
    test('base : suppression refusée avant dix ans (depuis la saisie ou l’annulation plus tardive), sans exercice connu et pendant un gel du client, admise une fois échue ; vidage refusé', async () => {
      const [echue, echueAnnulee, recente, inconnue, annuleeRecemment] = await insererAntidatees([
        antidatee(f.passe, D.vieux), antidatee(f.passe, D.vieux, D.annuleeVieux), antidatee(f.passe, D.recent), antidatee(f.passe, D.inconnu), antidatee(f.passe, D.vieux, D.recent),
      ]);
      const [echueGelee] = await insererAntidatees([antidatee(f.gel, D.vieux)]);
      const supprimer = (ids) => [`DELETE FROM "${TABLE}" WHERE "id" = ANY($1::text[])`, [ids]];
      for (const [quoi, l] of [['saisie récente', recente], ['exercice inconnu', inconnue], ['annulée il y a dix ans', annuleeRecemment]]) {
        const erreur = await b.essaiSql([supprimer([l.id])]);
        assert.deepEqual(erreur && [erreur.code, erreur.message], ['P0001', BASE.suppression], quoi);
      }
      const melee = await b.essaiSql([supprimer([echue.id, recente.id])]);
      assert.deepEqual(melee && [melee.code, melee.message], ['P0001', BASE.suppression], 'échue avec non échue');
      const geleeRefusee = await dansTransactionAnnulee(async (cx) => {
        await gelerSql(cx, c.gel);
        try { await cx.query(...supprimer([echueGelee.id])); return null; } catch (e) { return [e.code, e.message]; }
      });
      assert.deepEqual(geleeRefusee, ['P0001', BASE.suppression], 'client gelé');
      const vidage = await b.essaiSql([[`TRUNCATE "${TABLE}"`, []]]);
      assert.deepEqual(vidage && [vidage.code, vidage.message], ['P0001', BASE.vidage], 'vidage');
      assert.equal((await presentes([echue, echueAnnulee, recente, inconnue, annuleeRecemment, echueGelee])).size, 6, 'rien de supprimé par les refus');
      const res = await b.sql.query(...supprimer([echue.id, echueAnnulee.id, echueGelee.id]));
      assert.equal(res.rowCount, 3, 'échues supprimées (client non gelé)');
      assert.deepEqual([...await presentes([echue, echueAnnulee, recente, inconnue, annuleeRecemment, echueGelee])].sort(), [recente.id, inconnue.id, annuleeRecemment.id].sort());
    });

    // Fonction d'échéance, « maintenant » injecté : la plus tardive de la saisie et de l'annulation, jamais pendant un gel du
    // client de la pièce. Lectures écartées : la plus ancienne des deux (LEAST) ; l'annulation seule (nulle : jamais échue) ;
    // « maintenant » ignoré.
    test('base : transmission_facture_echue compte dix ans depuis la plus tardive de la saisie et de l’annulation, lit « maintenant » injecté, et rend faux pendant un gel du client de la pièce', async () => {
      const echue = (facture, notee, annulee, maintenant, cx = b.sql) => cx.query('SELECT "transmission_facture_echue"($1::text, $2::timestamptz, $3::timestamptz, $4::timestamptz) AS r',
        [facture.id, `${notee}+00`, annulee ? `${annulee}+00` : null, maintenant]).then((r) => r.rows[0].r);
      const maintenant = new Date().toISOString();
      assert.equal(await echue(f.passe, D.vieux, null, maintenant), true, 'saisie vieille');
      assert.equal(await echue(f.passe, D.vieux, D.annuleeVieux, maintenant), true, 'saisie et annulation vieilles');
      assert.equal(await echue(f.passe, D.vieux, D.recent, maintenant), false, 'annulation récente : plus tardive que la saisie');
      assert.equal(await echue(f.passe, D.recent, D.vieux, maintenant), false, 'saisie récente : plus tardive que l’annulation');
      assert.equal(await echue(f.passe, D.recent, null, maintenant), false, 'saisie récente');
      assert.equal(await echue(f.passe, D.inconnu, null, maintenant), false, 'exercice inconnu');
      assert.equal(await echue(f.passe, D.vieux, null, '2015-01-01T00:00:00Z'), false, '« maintenant » injecté en 2015');
      assert.equal(await echue(f.passe, D.recent, null, `${Y + 3}-01-01T00:00:00Z`), true, '« maintenant » injecté dans trois ans');
      const souGel = await dansTransactionAnnulee(async (cx) => {
        await gelerSql(cx, c.gel);
        return [await echue(f.gel, D.vieux, null, maintenant, cx), await echue(f.passe, D.vieux, null, maintenant, cx)];
      });
      assert.deepEqual(souGel, [false, true], 'gel : faux pour le client gelé seul');
    });

    // ==================================================================================================================
    // Purge (choix 8)
    // ==================================================================================================================

    // Un seul point de purge (purgerDonneesEchues) : la table rejoint les autres, après les envois ; elle supprime les seules
    // transmissions échues, garde les récentes, celles sans exercice connu, celles annulées depuis moins de dix ans et celles d'un
    // client gelé ; à la levée du gel, la transmission échue du client part à la purge suivante. Lectures écartées : une table
    // oubliée par la purge ; une purge qui ignorerait l'annulation ou le gel.
    test('purge : purgerDonneesEchues supprime les transmissions échues (après les envois), garde les récentes, sans exercice connu, annulées depuis moins de dix ans et celles d’un client gelé ; la levée du gel les rend à la purge suivante', async () => {
      await conservation.purgerDonneesEchues();
      const purgees = await insererAntidatees([antidatee(f.passe, D.vieux), antidatee(f.passe, D.vieux, D.annuleeVieux)]);
      const gardees = await insererAntidatees([antidatee(f.passe, D.recent), antidatee(f.passe, D.inconnu), antidatee(f.passe, D.vieux, D.recent)]);
      const [gelee] = await insererAntidatees([antidatee(f.gel, D.vieux)]);
      const gel = randomUUID();
      await b.sql.query('INSERT INTO "GelConservation" ("id", "clientId", "motif", "poseParId", "poseParNom") VALUES ($1, $2, $3, $4, $5)', [gel, c.gel.id, 'TEST gel K-2d (purge)', b.secours.id, 'TEST secours']);
      let supprimees;
      try {
        supprimees = await conservation.purgerDonneesEchues();
      } finally {
        await b.sql.query('DELETE FROM "GelConservation" WHERE "id" = $1', [gel]);
      }
      const tables = Object.keys(supprimees);
      assert.equal(tables[tables.indexOf('EnvoiDocument') + 1], TABLE, `table purgée après les envois : ${tables.join(', ')}`);
      assert.equal(supprimees[TABLE], 2, `deux transmissions purgées : ${JSON.stringify(supprimees)}`);
      const restent = await presentes([...purgees, ...gardees, gelee]);
      assert.deepEqual(purgees.filter((l) => restent.has(l.id)), [], 'échues supprimées');
      assert.deepEqual([...gardees, gelee].filter((l) => !restent.has(l.id)).map((l) => l.createdAt), [], 'non échues et gelée gardées');
      const apresLevee = await conservation.purgerDonneesEchues();
      assert.equal(apresLevee[TABLE], 1, 'gel levé : la transmission échue du client part');
      assert.equal((await presentes([gelee])).size, 0);
      assert.equal((await presentes(gardees)).size, gardees.length);
      assert.equal((await conservation.purgerDonneesEchues())[TABLE], 0, 'une seconde purge ne supprime rien');
    });

    // ==================================================================================================================
    // Lot K-2e : raison obligatoire quand un avertissement de transmission est confirmé (sources : en-tête du fichier)
    // ==================================================================================================================

    describe('Lot K-2e : raison obligatoire quand un avertissement de transmission est confirmé (réponse de Nelson du 22-12-2026 à Q-989-1, « Oui, une raison obligatoire » ; 3 à 500 caractères, option (c) de l’avis sur #989)', () => {
      // Saisie confirmée type : courrier daté du jour, avertissement « B2B France » sans date d'obligation (la société n'en a pas,
      // témoin du `before`), confirmé par son texte exact ; `extra` ajoute ou remplace la raison et la confirmation.
      const confirmee = (extra = {}) => ({ canal: 'COURRIER', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.b2bSansDate, ...extra });

      // Raison absente, vide, faite d'espaces, ou de deux caractères après retrait des espaces, avec la confirmation exacte de
      // l'avertissement « B2B France » comme de l'avertissement « Entité publique » : 400 au message exact, rien d'écrit (empreinte
      // de toute la base). Lectures écartées : une raison facultative (option « Une raison facultative » de la carte, non retenue) ;
      // une raison exigée pour un seul des deux avertissements ; une borne basse de 1 ou 2 caractères ; une longueur comptée avant
      // le retrait des espaces (« ␣␣ab␣␣ » en compte 6) ; une longueur en unités UTF-16 (deux émojis en font 4).
      test('K-2e : avec la confirmation exacte de l’avertissement, une raison absente, vide, faite d’espaces ou de deux caractères après retrait des espaces est refusée (400 « Indiquez la raison… »), sans écriture, pour l’avertissement « B2B France » comme « Entité publique »', async () => {
        const pieceB2b = await emise(c.b2b);
        const piecePublique = await emise(c.public);
        for (const [quoi, extra] of [
          ['raison absente', {}], ['raison vide', { raisonAvertissement: '' }], ['espaces seuls', { raisonAvertissement: '     ' }],
          ['deux caractères', { raisonAvertissement: 'ab' }], ['deux caractères entourés d’espaces', { raisonAvertissement: '  ab  ' }],
          ['deux émojis (quatre unités UTF-16)', { raisonAvertissement: '😀😀' }],
        ]) {
          await b.refuse(() => noter(pieceB2b.id, confirmee(extra)), 400, MSG.raison, `B2B France, ${quoi}`);
          await b.refuse(() => noter(piecePublique.id, { canal: 'REMISE_EN_MAIN_PROPRE', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.entitePublique, ...extra }), 400, MSG.raison, `Entité publique, ${quoi}`);
        }
        assert.deepEqual([await enBase(pieceB2b.id), await enBase(piecePublique.id)], [[], []], 'aucune transmission écrite');
        // Témoin : les mêmes saisies, avec une raison, sont notées avec leur avertissement et leur raison.
        const b2b = await notee(pieceB2b.id, confirmee({ raisonAvertissement: RAISON }));
        const publique = await notee(piecePublique.id, { canal: 'REMISE_EN_MAIN_PROPRE', dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.entitePublique, raisonAvertissement: RAISON });
        assert.deepEqual([b2b.avertissement, b2b.raisonAvertissement], [AVERTISSEMENT.b2bSansDate, RAISON], 'B2B France : réponse');
        assert.deepEqual([publique.avertissement, publique.raisonAvertissement], [AVERTISSEMENT.entitePublique, RAISON], 'Entité publique : réponse');
        assert.deepEqual((await enBase(pieceB2b.id)).map((l) => [l.id, l.avertissement, l.raisonAvertissement]), [[b2b.id, AVERTISSEMENT.b2bSansDate, RAISON]], 'B2B France : en base');
        assert.deepEqual((await enBase(piecePublique.id)).map((l) => [l.id, l.avertissement, l.raisonAvertissement]), [[publique.id, AVERTISSEMENT.entitePublique, RAISON]], 'Entité publique : en base');
      });

      // Bornes (option (c) de l'avis sur #989 : 3 à 500 caractères), comptées en points de code après retrait des espaces de bord,
      // comme le motif d'une annulation et comme la contrainte en base (char_length(btrim(…))) : 3 et 500 admis, 501 refusé ; 500
      // émojis (1 000 unités UTF-16) admis, 501 refusés ; 500 caractères entourés d'espaces admis, enregistrés sans eux.
      // Lectures écartées : une borne haute de 255 ou de 1 000 ; une longueur en unités UTF-16 (`.length` : 500 émojis en font
      // 1 000, et seraient refusés) ; la longueur brute (500 caractères et 4 espaces refusés) ; les espaces de bord gardés ; une
      // raison tronquée à 500 au lieu d'être refusée ; l'espace insécable (Zs) prise pour un caractère de contrôle.
      test('K-2e : raison de 3 et de 500 caractères admise, de 501 refusée (400, sans écriture) ; longueur en points de code après retrait des espaces de bord ; raison enregistrée et rendue sans ces espaces', async () => {
        const piece = await emise(c.b2b);
        for (const [quoi, envoyee, gardee] of [
          ['trois caractères entourés d’espaces', '  abc  ', 'abc'],
          ['trois émojis', '😀😀😀', '😀😀😀'],
          ['500 caractères accentués', 'é'.repeat(500), 'é'.repeat(500)],
          ['500 émojis (1 000 unités UTF-16)', '😀'.repeat(500), '😀'.repeat(500)],
          ['500 caractères entourés d’espaces', `  ${'r'.repeat(500)}  `, 'r'.repeat(500)],
          ['espace insécable intérieure', 'Plateforme\u00a0indisponible', 'Plateforme\u00a0indisponible'],
        ]) {
          const t = await notee(piece.id, confirmee({ raisonAvertissement: envoyee }));
          assert.equal(t.raisonAvertissement, gardee, `${quoi} : raison rendue`);
          const l = await uneEnBase(t.id);
          assert.deepEqual([l.avertissement, l.raisonAvertissement], [AVERTISSEMENT.b2bSansDate, gardee], `${quoi} : en base`);
        }
        for (const [quoi, envoyee] of [['501 caractères', 'é'.repeat(501)], ['501 émojis', '😀'.repeat(501)], ['501 caractères entourés d’espaces', `  ${'r'.repeat(501)}  `]]) {
          await b.refuse(() => noter(piece.id, confirmee({ raisonAvertissement: envoyee })), 400, MSG.raison, quoi);
        }
      });

      // Sans caractère de contrôle ni de format (texteSansControle : \p{Cc} et \p{Cf}), comme le motif d'une annulation : retour à
      // la ligne, tabulation, sonnerie, espace sans chasse, trait d'union conditionnel, inversion de sens : 400, sans écriture.
      // Lectures écartées : une raison sur plusieurs lignes admise ; un texte masqué par un caractère invisible ou une inversion de
      // sens (la raison doit rester lisible dans la piste d'audit).
      test('K-2e : une raison qui porte un caractère de contrôle ou de format (retour à la ligne, tabulation, sonnerie, espace sans chasse, trait d’union conditionnel, inversion de sens) est refusée (400), sans écriture', async () => {
        const piece = await emise(c.b2b);
        for (const raison of ['Plateforme\nindisponible', 'Plateforme\tindisponible', 'Plateforme\u0007indisponible', 'Plateforme\u200bindisponible', 'Plateforme\u00adindisponible', 'Plateforme\u202eindisponible']) {
          await b.refuse(() => noter(piece.id, confirmee({ raisonAvertissement: raison })), 400, MSG.raison, JSON.stringify(raison));
        }
        assert.deepEqual(await enBase(piece.id), [], 'aucune transmission écrite');
      });

      // Cadrage, point 2 : une raison d'un autre type qu'un texte est refusée avant la transaction (comme une confirmation non texte) ;
      // le code borne aussi la taille reçue à 2 000 caractères. Donc 400 au message de la raison avant le 404 d'une pièce
      // inexistante, avant le 409 d'un brouillon, avant le contrôle de la date, et même sans avertissement ; 2 000 caractères
      // passent ce contrôle (et sont ignorés sans avertissement, D1). Lectures écartées : une raison nulle valant « pas de raison »
      // (nulle comprise : refus) ; un nombre converti en texte ; une liste dont le premier élément serait pris.
      test('K-2e : raison nulle, nombre, booléen, liste, objet ou de plus de 2 000 caractères : 400 « Indiquez la raison… » avant le 404 d’une pièce inexistante, le 409 d’un brouillon et la date, même sans avertissement, sans écriture ; 2 000 caractères passent ce contrôle', async () => {
        const piece = await emise(c.b2b);
        for (const [quoi, raison] of [['nulle', null], ['nombre', 12345], ['booléen', true], ['liste', [RAISON]], ['objet', { texte: RAISON }], ['2 001 caractères', 'x'.repeat(2001)]]) {
          await b.refuse(() => noter(piece.id, confirmee({ raisonAvertissement: raison })), 400, MSG.raison, `${quoi}, avertissement confirmé`);
          await b.refuse(() => noter(f.asso.id, { canal: 'COURRIER', dateTransmission: fr(J()), raisonAvertissement: raison }), 400, MSG.raison, `${quoi}, sans avertissement`);
          await b.refuse(() => noter(randomUUID(), confirmee({ raisonAvertissement: raison })), 400, MSG.raison, `${quoi}, pièce inexistante (400 avant 404)`);
          await b.refuse(() => noter(f.brouillon.id, confirmee({ raisonAvertissement: raison })), 400, MSG.raison, `${quoi}, brouillon (400 avant 409)`);
          await b.refuse(() => noter(f.b2b.id, confirmee({ dateTransmission: fr(veille(JM10())), raisonAvertissement: raison })), 400, MSG.raison, `${quoi}, date avant l’émission (400 de la saisie avant celui de la date)`);
        }
        assert.deepEqual(await enBase(piece.id), [], 'aucune transmission écrite');
        // Témoin de la borne : 2 000 caractères passent le contrôle de la saisie ; sans avertissement, la raison est ignorée.
        const deuxMille = await notee(f.asso.id, { canal: 'COURRIER', dateTransmission: fr(J()), raisonAvertissement: 'x'.repeat(2000) });
        assert.deepEqual([deuxMille.avertissement, deuxMille.raisonAvertissement], [null, null], '2 000 caractères sans avertissement : rien de gardé');
        assert.equal((await uneEnBase(deuxMille.id)).raisonAvertissement, null);
        // Avec l'avertissement, 2 000 caractères dépassent les 500 de la raison : 400.
        await b.refuse(() => noter(piece.id, confirmee({ raisonAvertissement: 'x'.repeat(2000) })), 400, MSG.raison, '2 000 caractères, avertissement confirmé');
      });

      // D3 (cadrage, choix par défaut, à confirmer) : la confirmation exacte se contrôle avant la raison. Une confirmation absente ou
      // fausse, avec une raison absente, invalide ou valide, reçoit le 409 de l'avertissement (son texte en vigueur), et non le 400 de
      // la raison ; la date hors bornes et la pièce non émise passent avant les deux. Lectures écartées : la raison contrôlée avant
      // la confirmation (400 au lieu de 409, l'écran n'afficherait jamais l'avertissement) ; une raison valide qui dispenserait de la
      // confirmation exacte.
      test('K-2e (D3) : confirmation absente ou fausse, avec ou sans raison valide : 409 AVERTISSEMENT_A_CONFIRMER (et non 400) ; date hors bornes et brouillon refusés avant la confirmation et la raison ; sans écriture', async () => {
        const piece = await emise(c.b2b);
        for (const [quoi, extra] of [
          ['sans confirmation, raison invalide', { avertissementConfirme: undefined, raisonAvertissement: 'ab' }],
          ['sans confirmation, raison valide', { avertissementConfirme: undefined, raisonAvertissement: RAISON }],
          ['confirmation d’avant l’avis, raison absente', { avertissementConfirme: ANCIENS_AVERTISSEMENTS.b2bSansDate }],
          ['confirmation d’un autre avertissement, raison invalide', { avertissementConfirme: AVERTISSEMENT.entitePublique, raisonAvertissement: ' a ' }],
          ['confirmation d’un autre avertissement, raison valide', { avertissementConfirme: AVERTISSEMENT.entitePublique, raisonAvertissement: RAISON }],
        ]) {
          const res = await b.refuse(() => noter(piece.id, confirmee(extra)), 409, AVERTISSEMENT.b2bSansDate, quoi);
          assert.deepEqual(res.body, { error: AVERTISSEMENT.b2bSansDate, code: CODE_AVERTISSEMENT, avertissement: AVERTISSEMENT.b2bSansDate }, `${quoi} : corps de la réponse`);
        }
        await b.refuse(() => noter(f.b2b.id, confirmee({ dateTransmission: fr(veille(JM10())), raisonAvertissement: 'ab' })), 400, MSG.avantEmission(fr(JM10())), 'date avant l’émission, raison invalide : la date d’abord');
        await b.refuse(() => noter(f.brouillon.id, confirmee({ raisonAvertissement: 'ab' })), 409, MSG.nonEmise, 'brouillon, raison invalide : la pièce d’abord');
        assert.deepEqual(await enBase(piece.id), [], 'aucune transmission écrite');
      });

      // D1 (cadrage, choix par défaut, à confirmer) : sans avertissement, une raison envoyée est ignorée et non enregistrée, comme la
      // confirmation, même une raison qui serait refusée avec un avertissement (deux caractères, caractère de contrôle, 501
      // caractères). Client « Association » (jamais averti) et plateforme agréée d'un client « B2B France ». Lectures écartées : une
      // raison gardée sans avertissement (la contrainte la refuserait : 500) ; un refus (400) d'une raison superflue.
      test('K-2e (D1) : sans avertissement (client « Association » ; plateforme agréée d’un client « B2B France »), une raison envoyée, valide ou non, est ignorée : 201, raison nulle dans la réponse et en base', async () => {
        for (const [quoi, piece, canal] of [['Association, courrier', f.asso, 'COURRIER'], ['B2B France, plateforme agréée', f.b2b, 'PLATEFORME_AGREEE']]) {
          for (const raison of [RAISON, 'ab', 'Plateforme\u0007indisponible', 'é'.repeat(501)]) {
            const t = await notee(piece.id, { canal, dateTransmission: fr(J()), avertissementConfirme: AVERTISSEMENT.b2bSansDate, raisonAvertissement: raison });
            assert.deepEqual([t.avertissement, t.raisonAvertissement], [null, null], `${quoi}, ${JSON.stringify(raison.slice(0, 30))} : réponse`);
            const l = await uneEnBase(t.id);
            assert.deepEqual([l.avertissement, l.raisonAvertissement], [null, null], `${quoi}, ${JSON.stringify(raison.slice(0, 30))} : en base`);
          }
        }
      });

      // Forme exposée (cadrage, point 3) : `raisonAvertissement` dans la réponse de la saisie, de la lecture et de l'annulation,
      // nulle sans avertissement ; l'annulation motivée d'une transmission avertie garde sa raison, en base comme dans la réponse ;
      // rien d'autre ne change. Lectures écartées : une raison rendue à la saisie seulement ; une raison effacée, ou remplacée par
      // le motif, à l'annulation.
      test('K-2e : la saisie, la lecture et l’annulation exposent la raison (nulle sans avertissement) ; l’annulation d’une transmission avertie la garde, rien d’autre ne change', async () => {
        const piece = await emise(c.b2b);
        const avertie = await notee(piece.id, confirmee({ raisonAvertissement: `  ${RAISON}  ` }));
        assert.equal(avertie.raisonAvertissement, RAISON, 'raison rendue sans ses espaces de bord');
        const simple = await notee(piece.id, { canal: 'PLATEFORME_AGREEE', dateTransmission: fr(J()) });
        assert.equal(simple.raisonAvertissement, null, 'sans avertissement : raison nulle');
        const lu = await lues(piece.id);
        for (const t of lu) assert.deepEqual(trie(Object.keys(t)), CLES_TRANSMISSION, 'clés de chaque transmission lue');
        assert.deepEqual(lu.map((t) => [t.id, t.avertissement, t.raisonAvertissement]), [[simple.id, null, null], [avertie.id, AVERTISSEMENT.b2bSansDate, RAISON]], 'lecture');
        assert.deepEqual(lu[1], avertie, 'la transmission relue est celle rendue à la saisie');
        const avant = await uneEnBase(avertie.id);
        const annulee = await b.ok(annuler(piece.id, avertie.id, { motif: 'TEST K-2e canal saisi par erreur' }));
        assert.deepEqual(trie(Object.keys(annulee)), CLES_TRANSMISSION, 'clés de la réponse de l’annulation');
        assert.deepEqual([annulee.avertissement, annulee.raisonAvertissement, annulee.annulation.motif], [AVERTISSEMENT.b2bSansDate, RAISON, 'TEST K-2e canal saisi par erreur'], 'réponse de l’annulation');
        const apres = await uneEnBase(avertie.id);
        assert.deepEqual({ ...apres, motifAnnulation: null, annuleeLe: null, annuleeParId: null, annuleeParNom: null }, avant, 'rien d’autre ne change, raison comprise');
        assert.deepEqual((await lues(piece.id)).find((t) => t.id === avertie.id), annulee, 'relue après l’annulation, avec sa raison');
      });

      // Droits inchangés (cadrage : « aucun droit nouveau », droits de K-2d : requireGestionFactures et pieceVisible). L'assistante
      // technique confirme un avertissement avec sa raison sur une pièce de son poste (l'autre assistante la lit) ; sur une pièce de
      // l'administration, 404 même avec une raison trop courte (la pièce se contrôle avant la raison : le refus ne la révèle pas) ;
      // les sept autres types de compte, 403 ; une clé d'intégration et l'absence de session, 401, même avec une raison non texte
      // (les gardes passent avant la saisie). Lectures écartées : un 400 de la raison qui révélerait une pièce hors périmètre ; un
      // droit nouveau pour confirmer un avertissement.
      test('K-2e, droits : l’assistante technique confirme un avertissement avec sa raison sur une pièce de son poste ; hors périmètre, 404 même avec une raison trop courte ; les sept autres types de compte 403, une clé d’intégration ou l’absence de session 401, même avec une raison non texte ; sans écriture', async () => {
        const pieceAt = await emise(c.b2b, { auth: b.par('AT') });
        assert.equal((await pieceEnBase(pieceAt.id)).creeParType, 'ASSISTANTE_TECHNIQUE', 'témoin : pièce du poste d’assistante technique');
        await b.refuse(() => noter(pieceAt.id, confirmee({ raisonAvertissement: 'ab' }), b.par('AT')), 400, MSG.raison, 'AT, pièce de son poste, raison trop courte');
        const t = await notee(pieceAt.id, confirmee({ raisonAvertissement: RAISON }), b.par('AT'));
        assert.deepEqual([t.avertissement, t.raisonAvertissement, t.auteurNom], [AVERTISSEMENT.b2bSansDate, RAISON, b.comptes.AT.name.trim()]);
        assert.deepEqual((await lues(pieceAt.id, b.par('AT2'))).map((x) => [x.id, x.raisonAvertissement]), [[t.id, RAISON]], 'l’autre assistante technique la lit, avec sa raison');
        const pieceAdmin = await emise(c.b2b);
        for (const code of ASSISTANTES) {
          await b.refuse(() => noter(pieceAdmin.id, confirmee({ raisonAvertissement: 'ab' }), b.par(code)), 404, REFUS.factureIntrouvable, `${code} : hors périmètre, raison trop courte`);
          await b.refuse(() => noter(pieceAdmin.id, confirmee({ raisonAvertissement: RAISON }), b.par(code)), 404, REFUS.factureIntrouvable, `${code} : hors périmètre, raison valide`);
        }
        const avant = await b.empreinte();
        for (const code of AUTRES_TYPES) {
          for (const raison of [null, 'ab', RAISON]) {
            const res = await noter(pieceAdmin.id, confirmee({ raisonAvertissement: raison }), b.par(code));
            assert.deepEqual([res.status, res.body?.error], [403, REFUS.garde], `${code}, raison ${JSON.stringify(raison)}`);
          }
        }
        assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], 'aucune écriture par les sept autres types de compte');
        const cle = await o.cleIntegration();
        await b.refuse(() => noter(pieceAdmin.id, confirmee({ raisonAvertissement: null }), b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration, raison nulle');
        await b.refuse(() => noter(pieceAdmin.id, confirmee({ raisonAvertissement: RAISON }), b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration, raison valide');
        await b.refuse(() => noter(pieceAdmin.id, confirmee({ raisonAvertissement: null }), null), 401, REFUS.authentification, 'sans session, raison nulle');
        assert.deepEqual(await enBase(pieceAdmin.id), [], 'aucune transmission sur la pièce de l’administration');
      });

      // Gardes en base (migration 20261222190000). À l'ajout : un avertissement sans raison est refusé par le déclencheur (colonne
      // omise ou nulle) ; une raison sans avertissement, ou de moins de 3 ou de plus de 500 caractères après btrim, par la
      // contrainte ; 3 et 500 caractères (émojis compris), espaces de bord autour, admis. À la modification : la raison ne change ni
      // seule, ni avec l'annulation (réécrite, effacée ou ajoutée à une transmission sans avertissement) ; l'annulation qui la
      // garde est admise. Lectures écartées : une raison exigée par la seule route (un client SQL noterait un avertissement sans
      // raison) ; une raison réécrite ou effacée après coup ; une contrainte qui compterait les espaces de bord ou les octets.
      test('K-2e, base : ajout d’un avertissement sans raison refusé (déclencheur) ; raison sans avertissement, vide, de 2 ou de 501 caractères refusée (contrainte) ; 3 et 500 admis ; raison inchangeable, seule ou avec l’annulation ; annulation qui la garde admise', async () => {
        const ligne = (extra = {}) => ({ id: randomUUID(), factureId: f.gardes.id, canal: 'COURRIER', dateTransmission: J(), auteurId: b.secours.id, auteurNom: 'TEST SQL K-2e', ...extra });
        const averti = (extra = {}) => ligne({ avertissement: 'TEST avertissement SQL K-2e', ...extra });
        const inserer = (l) => [`INSERT INTO "${TABLE}" (${Object.keys(l).map((col) => `"${col}"`).join(', ')}) VALUES (${Object.keys(l).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(l)];
        const erreurDe = async (l) => {
          const erreur = await b.essaiSql([inserer(l)]);
          return erreur && [erreur.code, erreur.constraint ?? erreur.message];
        };
        assert.deepEqual(await erreurDe(averti()), ['P0001', BASE.raisonExigee], 'avertissement, colonne de la raison omise');
        assert.deepEqual(await erreurDe(averti({ raisonAvertissement: null })), ['P0001', BASE.raisonExigee], 'avertissement, raison nulle');
        assert.deepEqual(await erreurDe(ligne({ raisonAvertissement: RAISON })), ['23514', CONTRAINTE_RAISON], 'raison sans avertissement');
        for (const [quoi, raison] of [
          ['vide', ''], ['espaces seuls', '     '], ['deux caractères', 'ab'], ['deux caractères entourés d’espaces', '   ab   '],
          ['501 caractères', 'é'.repeat(501)], ['501 émojis', '😀'.repeat(501)],
        ]) {
          assert.deepEqual(await erreurDe(averti({ raisonAvertissement: raison })), ['23514', CONTRAINTE_RAISON], quoi);
        }
        for (const [quoi, raison] of [
          ['trois caractères', 'abc'], ['trois caractères entourés d’espaces', '  abc  '], ['500 caractères accentués', 'é'.repeat(500)],
          ['500 émojis', '😀'.repeat(500)], ['500 caractères entourés d’espaces', ` ${'r'.repeat(500)} `],
        ]) {
          assert.equal(await b.essaiSql([inserer(averti({ raisonAvertissement: raison }))]), null, `${quoi} : admis (essai annulé)`);
        }

        // Modification : une transmission avertie (raison posée par l'API) et une sans avertissement, sur une pièce « B2B France ».
        const piece = await emise(c.b2b);
        const avertie = await notee(piece.id, confirmee({ raisonAvertissement: RAISON }));
        const simple = await notee(piece.id, { canal: 'PLATEFORME_AGREEE', dateTransmission: fr(J()) });
        const annulation = `"motifAnnulation" = 'TEST motif SQL K-2e', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST secours'`;
        for (const [quoi, id, set] of [
          ['raison réécrite', avertie.id, '"raisonAvertissement" = \'TEST raison réécrite\''],
          ['raison effacée', avertie.id, '"raisonAvertissement" = NULL'],
          ['raison complétée d’espaces', avertie.id, '"raisonAvertissement" = "raisonAvertissement" || \'  \''],
          ['annulation et raison réécrite', avertie.id, `${annulation}, "raisonAvertissement" = 'TEST raison réécrite'`],
          ['annulation et raison effacée', avertie.id, `${annulation}, "raisonAvertissement" = NULL`],
          ['raison ajoutée sans avertissement', simple.id, '"raisonAvertissement" = \'TEST raison ajoutée\''],
          ['annulation et raison ajoutée sans avertissement', simple.id, `${annulation}, "raisonAvertissement" = 'TEST raison ajoutée'`],
          ['avertissement et raison ajoutés avec l’annulation', simple.id, `${annulation}, "avertissement" = 'TEST', "raisonAvertissement" = 'TEST raison ajoutée'`],
        ]) {
          const erreur = await b.essaiSql([[`UPDATE "${TABLE}" SET ${set} WHERE "id" = $1`, [id]]]);
          assert.deepEqual(erreur && [erreur.code, erreur.message], ['P0001', BASE.annulationSeule], quoi);
        }
        // L'annulation qui garde la raison est admise (essai annulé) ; rien n'a changé ensuite.
        const gardee = await dansTransactionAnnulee(async (cx) => {
          await cx.query(`UPDATE "${TABLE}" SET ${annulation} WHERE "id" = $1`, [avertie.id]);
          return (await cx.query(`SELECT "avertissement", "raisonAvertissement", "motifAnnulation" FROM "${TABLE}" WHERE "id" = $1`, [avertie.id])).rows[0];
        });
        assert.deepEqual(gardee, { avertissement: AVERTISSEMENT.b2bSansDate, raisonAvertissement: RAISON, motifAnnulation: 'TEST motif SQL K-2e' }, 'annulation SQL qui garde la raison');
        const relue = await uneEnBase(avertie.id);
        assert.deepEqual([relue.raisonAvertissement, relue.motifAnnulation], [RAISON, null], 'essais annulés : rien n’a changé');
      });

      // Cadrage, point 1, et règle 4 de la méthode : les transmissions averties notées avant le lot, sans raison, ne sont pas
      // reprises. La contrainte les admet (raison nulle) ; elles se lisent avec une raison nulle et s'annulent encore, sans raison
      // ajoutée. Ligne posée déclencheur suspendu, comme les transmissions antidatées. Lecture écartée : une contrainte
      // « avertissement ⇒ raison » qui rendrait ces lignes impossibles à annuler (la base refuserait l'annulation : 500).
      test('K-2e, règle 4 : une transmission avertie notée avant le lot, sans raison, se lit avec une raison nulle et s’annule encore, sans raison ajoutée', async () => {
        const piece = await emise(c.b2b);
        const [ancienne] = await insererAntidatees([{ ...antidatee(piece, D.recent), avertissement: AVERTISSEMENT.b2bSansDate }]);
        const lue = (await lues(piece.id)).find((t) => t.id === ancienne.id);
        assert.deepEqual([lue.avertissement, lue.raisonAvertissement], [AVERTISSEMENT.b2bSansDate, null], 'lecture : raison nulle');
        const annulee = await b.ok(annuler(piece.id, ancienne.id, { motif: 'TEST K-2e transmission d’avant le lot annulée' }));
        assert.deepEqual([annulee.avertissement, annulee.raisonAvertissement, annulee.annulation.motif], [AVERTISSEMENT.b2bSansDate, null, 'TEST K-2e transmission d’avant le lot annulée']);
        const l = await uneEnBase(ancienne.id);
        assert.deepEqual([l.avertissement, l.raisonAvertissement, l.motifAnnulation], [AVERTISSEMENT.b2bSansDate, null, 'TEST K-2e transmission d’avant le lot annulée']);
      });
    });
  });
}
