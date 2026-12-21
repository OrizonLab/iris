// Lot (k), sous-lot K-4b : pose des augmentations annuelles des abonnements, aperçu et création d'une facture d'échéance,
// échéancier et liste des augmentations à venir, côté serveur et base. Le calcul pur (arrondi, date d'effet, chaque branche de
// l'évaluation, plafond du prix de la période) est éprouvé par contrats-recurrents-augmentation-calcul.test.mjs.
//
// Décisions appliquées, mot pour mot (issue #971) :
//  - NK-16, réponse de Nelson du 13-12-2026 : « pour les abonnement et non les financement , un pourcentage a parametrer sera
//    dans les parametre. Si 0 pas d'augmentation automatique » ;
//  - réponses de Nelson du 21-12-2026 : « Copié sur chaque contrat » (taux propre au contrat, K-4a), « 1er janvier, après 12 mois
//    au moins », « Prix en cours + %, centime proche » ; à 13:21:39 UTC, « Oui, les huit choix prudents » (commentaire 7909002125
//    de #971) : 1. aucune augmentation rétroactive (création de la ligne, dernier changement de taux, jour civil de la société),
//    et, réponse de Nelson du 21-12-2026 à 15:37:45 UTC à la carte « Augmenter le 1er janvier une ligne d'abonnement saisie ce
//    jour-là ? », mot pour mot : « Non, pas le jour de sa saisie » (la date d'effet doit être postérieure au jour de saisie de
//    la ligne ; un taux changé le jour même de la date d'effet reste admis) ;
//    2. délai de douze mois ligne par ligne, une ligne issue d'une augmentation repart pour douze mois ; 3. lignes sans date de
//    fin seulement, rien après la fin d'un engagement sans reconduction (alerte) ; 4. période déjà facturée à l'ancien prix : pas
//    d'augmentation cette année, alerte, aucune pièce émise touchée ; 5. pose par une tâche dès le 01-01 et à la création d'une
//    facture d'échéance, l'aperçu et l'échéancier calculent sans rien écrire ; 6. prix que l'arrondi laisse inchangé : pas
//    d'augmentation (alerte) ; 7. centime le plus proche, demi au-dessus ; 8. pas de nouvelle table : la ligne est close la
//    veille de la date d'effet, une ligne nouvelle la reprend au nouveau prix (désignation, nature, quantité, TVA, unité,
//    référence, fiche du catalogue recopiées), entrée AUGMENTATION_LIGNE au journal du contrat, auteur « Iris (automatique) »
//    pour la tâche, le compte qui crée la facture sinon.
// Contrat de l'API pris dans la demande de rédaction des tests de Claude Code (code au commit b3d5cd2f) : tâche
// `poserAugmentationsDues({ aujourdhui })` (paramètre prévu pour les tests), clé `augmentation` de l'échéancier, liste
// `GET /api/contrats-recurrents/augmentations` (états A_POSER, PREVUE, NON_POSEE, SANS_AUGMENTATION ; mêmes droits que le
// registre, session seulement), motifs écrits par Iris.
//
// Date du jour : la tâche, l'aperçu, la création et la liste prennent le jour civil de la société (Europe/Paris). Pour ne
// dépendre ni de la date réelle ni de l'ordre des fichiers, les dates se déduisent de l'année réelle A de la société : lignes
// commencées le 01-01-(A-1), contrat, lignes et journal vieillis par SQL au 01-06-(A-1) (déclencheurs suspendus le temps de
// l'écriture, session_replication_role, comme conservation-gel-litige.test.mjs), si bien que l'augmentation du 01-01-A est due,
// même le 1er janvier. Les cas de bord de la rétroactivité appellent la tâche avec un jour d'une année passée.
//
// Montants (règle 2 de la méthode) : chaque prix attendu est relu en texte décimal dans la base et choisi pour qu'une autre
// lecture plausible donne un autre résultat ; le commentaire « Écarte » de chaque test nomme ces lectures.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, par le banc d'aides/facture-echeance.mjs) ; sans
// TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc } from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-4b : pose des augmentations annuelles des abonnements (réponses de Nelson du 21-12-2026, dont « Oui, les huit choix prudents ») — tâche, facture d’échéance, échéancier, liste, droits, concurrence';

const COMPTE_SYSTEME = { id: '00000000-0000-4000-8000-000000000001', nom: 'Iris (automatique)' };
const ACTION = 'AUGMENTATION_LIGNE';
// Messages et motifs exacts (apostrophe typographique), relevés dans le code du lot (augmentation.ts, augmentationsPose.ts) et
// confrontés à la demande de rédaction des tests.
const MESSAGES = {
  DATE_DE_FIN: 'Ligne avec une date de fin : elle n’est pas augmentée.',
  FIN_ENGAGEMENT: 'Le contrat s’arrête à la fin de son engagement, sans reconduction tacite : aucune augmentation après cette date.',
  PERIODE_FACTUREE: 'Une période qui commence à la date d’effet ou après est déjà facturée à l’ancien prix (facture émise ou brouillon) : l’augmentation n’est pas posée cette année sur cette ligne, toutes ses périodes de l’année restent à l’ancien prix, et l’augmentation suivante partira de ce prix. Si le contrat prévoit l’augmentation et que vous souhaitez l’appliquer, facturez l’écart par une facture distincte qui renvoie à la facture initiale (numéro et date) ; aucune facture émise n’est modifiée.',
  PRIX_INCHANGE: 'L’arrondi au centime laisse le prix inchangé : aucune augmentation.',
};
const A_POSER = 'Augmentation due, posée au prochain passage de la tâche ou à la prochaine facture.';
const motifTache = (taux, jourFr) => `Augmentation annuelle de ${taux} % au ${jourFr} (taux du contrat), posée par la tâche des augmentations.`;
const motifFacture = (taux, jourFr) => `Augmentation annuelle de ${taux} % au ${jourFr} (taux du contrat), posée à la création d’une facture d’échéance.`;
const totalChange = (calcule, attendu) => `L’échéance a changé depuis l’aperçu (total HT ${calcule} au lieu de ${attendu}) : relisez l’aperçu.`;
const CLES_INFO = ['alertes', 'dues', 'prochaineDateEffet', 'tauxAugmentation'];
const CLES_PREVUE = ['client', 'contrat', 'dateEffet', 'etat', 'ligne', 'message', 'nouveauPrixPeriodeHt', 'nouveauPrixUnitaireHt', 'prixPeriodeHt', 'prixUnitaireHt', 'tauxAugmentation'];
const CLES_EXCLUE = ['client', 'contrat', 'dateEffet', 'etat', 'ligne', 'message', 'raison'];
const trie = (liste) => [...liste].sort();

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k4b');
    let pose;
    before(async () => {
      // Même module que celui de l'application montée par le banc (cache des modules CommonJS) : même client Prisma, même base.
      pose = await import('../dist/src/domaines/contratsRecurrents/augmentationsPose.js');
      const db = await import('../dist/src/db.js');
      assert.equal(db.prisma, b.appPrisma, 'la tâche écrit dans la base du banc');
    });

    // --- Années, déduites du jour civil de la société ---
    const A = () => Number(b.jour.slice(0, 4));
    const janvier = (annee) => `${annee}-01-01`;
    const VIEILLI = () => `${A() - 1}-06-01 10:00:00`;

    // --- Données ---
    const abonnement = async (lignes, extra = {}) => b.creerContrat({ tauxAugmentation: '2,5', dateDebut: `01-01-${A() - 1}`, lignes, ...extra });
    const ligne = (designation, prix, extra = {}) => b.ligne({ designation: `${designation} ${b.suffixe()}`, prixUnitaireHt: prix, dateDebut: `01-01-${A() - 1}`, ...extra });
    // Écriture SQL déclencheurs suspendus (la date de création d'un contrat ou d'une ligne est figée en base, le journal est en
    // ajout seul) : le temps d'une transaction.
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
    // Contrat, lignes et entrées du journal du contrat créés à l'horodatage donné (UTC, comme les colonnes timestamp(3)).
    const vieillir = (contratId, horodatage = VIEILLI()) => sousReplica([
      ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [contratId, horodatage]],
      ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contratId, horodatage]],
      ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contratId, horodatage]],
    ]);
    const abonnementVieilli = async (lignes, extra = {}) => {
      const contrat = await abonnement(lignes, extra);
      await vieillir(contrat.id);
      return contrat;
    };
    const changerTaux = (id, taux, motif = 'TEST changement du taux prévu au contrat', auth = b.par('SA')) => b.ok(b.appeler('patch', `/contrats-recurrents/${id}/taux-augmentation`, { tauxAugmentation: taux, motif }, auth));

    // --- Lecture directe en base (texte décimal, dates en AAAA-MM-JJ) ---
    const lignesEnBase = async (contratId) => (await b.sql.query(`SELECT "id", "ordre", "designation", "nature", "quantite"::text, "prixUnitaireHt"::text, "periodePrix",
      "prixPeriodeHt"::text, "tauxTva"::text, "unite", "reference", "catalogueFamille", "catalogueId", to_char("dateDebut", 'YYYY-MM-DD') AS "dateDebut",
      to_char("dateFin", 'YYYY-MM-DD') AS "dateFin", "createdById"
      FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [contratId])).rows;
    const journalContrat = (contratId, action) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contratId, ...(action ? { action } : {}) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Ligne telle que le journal l'écrit (valeurJournal : décimaux en nombres, dates en texte ISO).
    const commeAuJournal = (v) => JSON.parse(JSON.stringify(v, function remplacer(cle, valeur) {
      const brut = this[cle];
      return brut !== null && typeof brut === 'object' && typeof brut.toFixed === 'function' && typeof brut.isZero === 'function' ? Number(brut.toString()) : valeur;
    }));
    const lignePrisma = (id) => b.prisma.contratRecurrentLigne.findUniqueOrThrow({ where: { id } });

    // Écriture : tables changées, et entrées nouvelles du journal.
    const ecriture = async (appel) => {
      const avant = await b.empreinte();
      const anciennes = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const resultat = await appel();
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !anciennes.has(e.id));
      return { resultat, tables, nouvelles };
    };
    const liste = (auth = b.par('SA')) => b.appeler('get', '/contrats-recurrents/augmentations', undefined, auth);
    const listeDe = async (contratId, auth) => (await b.sansEcriture(() => liste(auth), 200, 'liste des augmentations')).lignes.filter((l) => l.contrat.id === contratId);
    const periodeDe = (echeancier, debut) => {
      const p = echeancier.periodes.find((x) => x.debut === debut);
      assert.ok(p, `période du ${debut} absente : ${echeancier.periodes.map((x) => x.debut).join(', ')}`);
      return p;
    };
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-4b ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };

    // ==================================================================================================================
    // Pose par la tâche (choix 5 et 8).
    // ==================================================================================================================

    // Abonnement mensuel à 2,5 % (taux du contrat ; le paramètre de la société est mis à 4 % pendant la pose), lignes commencées le
    // 01-01-(A-1) : 49,90 € × 2, reprise d'une prestation du catalogue (unité « mois », TVA 20 %), puis la fiche renommée, son prix
    // changé et désactivée ; 49,80 € × 1, article, TVA 10 % ; une troisième ligne du 15-03-(A-1), qui n'a pas douze mois au 01-01-A.
    // Montants : 51,15 € (49,90 × 1,025 = 51,1475) ; 51,05 € (49,80 × 1,025 = 51,045, demi-centime monté). Écarte : la troncature ou
    // le flottant (51,14 € ; 51,04 €) ; l'arrondi au pair (51,04 €) ; le taux des paramètres (4 % : 51,90 € et 51,79 €) ; un prix de
    // la ligne multiplié par la quantité avant l'arrondi ; une ligne réécrite en place (l'ancien prix perdu) ; les valeurs de la
    // fiche du catalogue relues (référence renommée, fiche désactivée) ; une ligne trop récente augmentée ; un auteur humain.
    // Puis : second passage sans effet (idempotence), et l'année suivante, chaque ligne nouvelle repart de son prix en cours (51,15 →
    // 52,43 € ; 51,05 → 52,33 €, écarte le cumul depuis le prix d'origine, 49,80 × 1,025² = 52,321125 → 52,32 €) et la troisième
    // ligne, désormais âgée de douze mois, passe à 51,15 €.
    test('tâche : ligne close au 31-12, ligne nouvelle au 01-01 au nouveau prix (51,15 € et 51,05 €), champs recopiés sans relire le catalogue, ordre suivant, auteur « Iris (automatique) », entrée AUGMENTATION_LIGNE ; taux du contrat et non des paramètres ; second passage sans effet ; l’année suivante, nouvelle augmentation depuis le prix en cours', async () => {
      const s = b.suffixe();
      const fiche = await b.ok(b.appeler('post', '/catalogue/prestations', { reference: `TEST-K4B-${s}`, nom: `TEST Fiche K-4b ${s}`, prixVenteHt: '80', tauxTva: '20' }), 201);
      const contrat = await abonnement([
        ligne('TEST Télésurveillance', '49,90', { quantite: '2', unite: 'mois', catalogueFamille: 'prestations', catalogueId: fiche.id }),
        ligne('TEST Maintenance du site', '49,80', { nature: 'ARTICLE', tauxTva: '10' }),
        ligne('TEST Option récente', '49,90', { dateDebut: `15-03-${A() - 1}` }),
      ]);
      await vieillir(contrat.id);
      await b.ok(b.appeler('put', `/catalogue/prestations/${fiche.id}`, { reference: `TEST-K4B-${s}-RENOMMEE`, nom: `TEST Fiche renommée ${s}`, prixVenteHt: '999.99', tauxTva: '5.5', unite: 'heure' }));
      await b.ok(b.appeler('delete', `/catalogue/prestations/${fiche.id}`));
      const [l1, l2, l3] = contrat.lignes;
      const anciennes = await Promise.all([lignePrisma(l1.id), lignePrisma(l2.id)]);
      const avant = await lignesEnBase(contrat.id);
      await b.ok(b.appeler('put', '/parametres', { tauxAugmentationAbonnements: '4' }));
      try {
        // Premier passage, au jour de la société (sans paramètre).
        const { resultat: bilan, tables, nouvelles } = await ecriture(() => pose.poserAugmentationsDues());
        assert.deepEqual(bilan, { lignes: 2, contrats: 1, erreurs: 0 }, 'deux lignes d’un seul abonnement');
        assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier'], 'seules les lignes et le journal du contrat sont écrits');
        const apres = await lignesEnBase(contrat.id);
        const veilleFr = `${A() - 1}-12-31`;
        assert.equal(apres.length, 5, 'deux lignes nouvelles');
        assert.deepEqual(apres.slice(0, 3), [{ ...avant[0], dateFin: veilleFr }, { ...avant[1], dateFin: veilleFr }, avant[2]], 'lignes augmentées closes la veille, la ligne récente intacte');
        const [n1, n2] = apres.slice(3);
        const commun = { periodePrix: 'MOIS', prixPeriodeHt: null, dateDebut: janvier(A()), dateFin: null, createdById: COMPTE_SYSTEME.id };
        assert.deepEqual(n1, { ...avant[0], ...commun, id: n1.id, ordre: 3, prixUnitaireHt: '51.15' }, 'ligne nouvelle de la télésurveillance');
        assert.deepEqual(n2, { ...avant[1], ...commun, id: n2.id, ordre: 4, prixUnitaireHt: '51.05' }, 'ligne nouvelle de la maintenance');
        assert.deepEqual([n1.reference, n1.catalogueFamille, n1.catalogueId, n1.unite, n1.quantite, n1.tauxTva, n1.nature], [`TEST-K4B-${s}`, 'prestations', fiche.id, 'mois', '2.000', '20.00', 'PRESTATION'], 'fiche du catalogue recopiée de la ligne, et non relue');
        assert.deepEqual([n2.quantite, n2.tauxTva, n2.nature], ['1.000', '10.00', 'ARTICLE']);
        // Journal : une entrée par ligne, au nom du compte système, avec l'ancienne ligne avant et la ligne close et la nouvelle après.
        assert.equal(nouvelles.length, 2, 'deux entrées');
        for (const [entree, ancienne, nouvelle, ligneId] of [[nouvelles[0], anciennes[0], n1, l1.id], [nouvelles[1], anciennes[1], n2, l2.id]]) {
          assert.deepEqual([entree.action, entree.cible, entree.cibleId, entree.contratRecurrentId, entree.auteurId, entree.auteurNom, entree.motif],
            [ACTION, 'CONTRAT_RECURRENT', contrat.id, contrat.id, COMPTE_SYSTEME.id, COMPTE_SYSTEME.nom, motifTache('2,5', `01-01-${A()}`)], `${ligneId} : entrée`);
          assert.deepEqual(entree.avant, commeAuJournal(ancienne), 'avant : la ligne telle qu’elle était');
          assert.deepEqual(trie(Object.keys(entree.apres)), ['dateEffet', 'ligneCloturee', 'nouvelleLigne', 'tauxAugmentation']);
          assert.deepEqual([entree.apres.tauxAugmentation, entree.apres.dateEffet], [2.5, janvier(A())]);
          assert.deepEqual(entree.apres.ligneCloturee, commeAuJournal(await lignePrisma(ligneId)), 'après : la ligne close');
          assert.deepEqual(entree.apres.nouvelleLigne, commeAuJournal(await lignePrisma(nouvelle.id)), 'après : la ligne nouvelle');
        }
        assert.deepEqual(nouvelles.map((e) => e.apres.nouvelleLigne.prixUnitaireHt), [51.15, 51.05]);
        assert.equal(avant[2].id, l3.id, 'la ligne récente reste la troisième');

        // Second passage, puis un passage au dernier jour de l'année : rien à poser (lignes closes ; lignes nouvelles trop récentes).
        for (const aujourdhui of [undefined, `${A()}-12-31`]) {
          const second = await ecriture(() => pose.poserAugmentationsDues(aujourdhui ? { aujourdhui } : {}));
          assert.deepEqual([second.resultat, second.tables, second.nouvelles.length], [{ lignes: 0, contrats: 0, erreurs: 0 }, [], 0], `passage ${aujourdhui ?? 'du jour'} : sans effet`);
        }

        // L'année suivante : chaque ligne nouvelle repart pour douze mois depuis son prix en cours ; la ligne récente y arrive.
        const suivante = await ecriture(() => pose.poserAugmentationsDues({ aujourdhui: `${A() + 1}-01-01` }));
        assert.deepEqual(suivante.resultat, { lignes: 3, contrats: 1, erreurs: 0 });
        const finale = await lignesEnBase(contrat.id);
        assert.deepEqual(finale.map((l) => [l.ordre, l.prixUnitaireHt, l.dateDebut, l.dateFin]), [
          [0, '49.90', janvier(A() - 1), `${A() - 1}-12-31`],
          [1, '49.80', janvier(A() - 1), `${A() - 1}-12-31`],
          [2, '49.90', `${A() - 1}-03-15`, `${A()}-12-31`],
          [3, '51.15', janvier(A()), `${A()}-12-31`],
          [4, '51.05', janvier(A()), `${A()}-12-31`],
          [5, '51.15', janvier(A() + 1), null],
          [6, '52.43', janvier(A() + 1), null],
          [7, '52.33', janvier(A() + 1), null],
        ]);
        assert.deepEqual(suivante.nouvelles.map((e) => e.motif), Array(3).fill(motifTache('2,5', `01-01-${A() + 1}`)));
      } finally {
        await b.ok(b.appeler('put', '/parametres', { tauxAugmentationAbonnements: 0 }));
      }
    });

    // Choix 5 (« un contrat en échec est signalé sans empêcher les autres ») : un déclencheur de test, posé sur la base jetable,
    // refuse la ligne nouvelle du premier abonnement (le plus ancien, traité le premier). Écarte : une tâche qui s'arrête au premier
    // échec (le second abonnement resterait au prix d'avant) ; une pose à moitié écrite (ligne close sans ligne nouvelle, entrée sans
    // ligne) ; un échec non compté. Le déclencheur retiré, le passage suivant pose l'abonnement en échec.
    test('tâche : un abonnement en échec (ligne nouvelle refusée en base) est compté et laissé intact, sans empêcher la pose des suivants ; repris au passage suivant', async () => {
      const enEchec = await abonnement([ligne('TEST Ligne en échec', '49,80')]);
      await vieillir(enEchec.id, `${A() - 1}-05-01 10:00:00`);
      const suivant = await abonnementVieilli([ligne('TEST Ligne du suivant', '49,90')]);
      const avantEchec = await lignesEnBase(enEchec.id);
      const fonction = `test_k4b_refus_${b.suffixe().replace(/[^a-z0-9]/g, '')}`;
      await b.sql.query(`CREATE FUNCTION ${fonction}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW."contratRecurrentId" = '${enEchec.id}' THEN RAISE EXCEPTION 'TEST K-4b : ligne nouvelle refusée'; END IF; RETURN NEW; END $$`);
      try {
        await b.sql.query(`CREATE TRIGGER ${fonction} BEFORE INSERT ON "ContratRecurrentLigne" FOR EACH ROW EXECUTE FUNCTION ${fonction}()`);
        const bilan = await pose.poserAugmentationsDues({ aujourdhui: b.jour });
        assert.deepEqual(bilan, { lignes: 1, contrats: 1, erreurs: 1 }, 'un échec compté, l’abonnement suivant posé');
        assert.deepEqual(await lignesEnBase(enEchec.id), avantEchec, 'abonnement en échec : aucune ligne close ni créée');
        assert.deepEqual(await journalContrat(enEchec.id, ACTION), [], 'abonnement en échec : aucune entrée');
        assert.deepEqual((await lignesEnBase(suivant.id)).map((l) => l.prixUnitaireHt), ['49.90', '51.15'], 'abonnement suivant posé');
      } finally {
        await b.sql.query(`DROP TRIGGER IF EXISTS ${fonction} ON "ContratRecurrentLigne"`);
        await b.sql.query(`DROP FUNCTION IF EXISTS ${fonction}()`);
      }
      const reprise = await pose.poserAugmentationsDues({ aujourdhui: b.jour });
      assert.equal(reprise.erreurs, 0);
      assert.deepEqual((await lignesEnBase(enEchec.id)).map((l) => [l.prixUnitaireHt, l.dateFin]), [['49.80', `${A() - 1}-12-31`], ['51.05', null]], 'repris au passage suivant');
    });

    // ==================================================================================================================
    // Aperçu et création d'une facture d'échéance (choix 5) ; échéancier (lignes provisoires).
    // ==================================================================================================================

    // Abonnement mensuel à 2,5 %, une ligne de 3 × 49,80 € HT par mois, TVA 20 %. Avant toute pose : l'échéancier et l'aperçu de la
    // période de janvier A montrent 3 × 51,05 = 153,15 € HT (TVA 30,63 €, TTC 183,78 €) sur une ligne provisoire
    // « augmentation:<id> », décembre A-1 reste à 149,40 € ; rien n'est écrit. Une création refusée plus bas (total de l'aperçu
    // périmé, 149,40 €) n'écrit rien, pose comprise. La création de décembre par l'assistante technique pose l'augmentation (auteur :
    // elle ; motif de la facture) puis facture décembre à l'ancien prix ; celle de janvier, par l'administrateur, ne pose rien de
    // plus et rend le total de l'aperçu. Montants : 153,15 € écarte l'arrondi sur le total de la ligne (3 × 49,80 × 1,025 = 153,135 →
    // 153,14 €), la troncature (3 × 51,04 = 153,12 €) et l'aperçu sans augmentation (149,40 €) ; 149,40 € pour décembre écarte une
    // augmentation appliquée avant sa date d'effet (153,15 €) ; 30,63 € de TVA écarte la TVA de l'ancien prix (29,88 €).
    test('facture d’échéance : l’échéancier et l’aperçu montrent 153,15 € HT sur une ligne provisoire sans rien écrire ; une création refusée n’écrit rien ; la création pose l’augmentation au nom de son auteur, décembre reste à 149,40 €, janvier rend le total de l’aperçu', async () => {
      const contrat = await abonnementVieilli([ligne('TEST Télésurveillance facturée', '49,80', { quantite: '3' })]);
      const [l] = contrat.lignes;
      const debut = janvier(A());
      const decembre = `${A() - 1}-12-01`;
      // Échéancier et aperçus : lecture seule, pour un administrateur comme pour l'assistante technique.
      for (const code of ['SA', 'AT']) {
        const echeancier = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${contrat.id}/echeancier`, undefined, b.par(code)), 200, `${code} : échéancier`);
        assert.deepEqual(echeancier.augmentation, { tauxAugmentation: 2.5, prochaineDateEffet: janvier(A() + 1), dues: [{ ligneId: l.id, dateEffet: debut }], alertes: [] }, `${code} : augmentation`);
        assert.deepEqual(periodeDe(echeancier, debut).lignes.map((x) => [x.ligneId, x.montantHt]), [[`augmentation:${l.id}`, 153.15]], `${code} : janvier, ligne provisoire`);
        assert.deepEqual(periodeDe(echeancier, decembre).lignes.map((x) => [x.ligneId, x.montantHt]), [[l.id, 149.4]], `${code} : décembre, ancienne ligne`);
        const apercu = await b.sansEcriture(() => b.apercu(contrat.id, debut, b.par(code)), 200, `${code} : aperçu de janvier`);
        assert.deepEqual([apercu.totalHt, apercu.totalTva, apercu.totalTtc], [153.15, 30.63, 183.78], `${code} : aperçu de janvier`);
        const apercuDecembre = await b.sansEcriture(() => b.apercu(contrat.id, decembre, b.par(code)), 200, `${code} : aperçu de décembre`);
        assert.equal(apercuDecembre.totalHt, 149.4);
      }
      assert.deepEqual(await journalContrat(contrat.id, ACTION), [], 'aucune pose par la lecture');
      // Création refusée après la pose (total de l'aperçu périmé) : la pose est annulée avec elle.
      await b.refuse(() => b.creer(contrat.id, debut, { totalHtAttendu: 149.4 }, b.par('AT')), 409, totalChange('153,15 €', '149,40 €'), 'total de l’aperçu périmé');
      // Création de décembre par l'assistante technique : pose, puis facture à l'ancien prix.
      const { resultat: factureDecembre, tables, nouvelles } = await ecriture(() => b.facturer(contrat.id, decembre, { auth: b.par('AT') }));
      assert.ok(tables.includes('ContratRecurrentLigne') && tables.includes('Facture') && tables.includes('EcheanceFacturee'), tables.join(', '));
      const augmentations = nouvelles.filter((e) => e.action === ACTION);
      assert.equal(augmentations.length, 1, 'une pose');
      assert.deepEqual([augmentations[0].auteurId, augmentations[0].auteurNom, augmentations[0].motif], [b.comptes.AT.id, b.comptes.AT.name, motifFacture('2,5', `01-01-${A()}`)]);
      const lignes = await lignesEnBase(contrat.id);
      assert.deepEqual(lignes.map((x) => [x.id === l.id, x.quantite, x.prixUnitaireHt, x.dateDebut, x.dateFin, x.createdById]), [
        [true, '3.000', '49.80', janvier(A() - 1), `${A() - 1}-12-31`, b.secours.id],
        [false, '3.000', '51.05', debut, null, b.comptes.AT.id],
      ]);
      assert.equal((await b.facture(factureDecembre.id)).totalHt, '149.40');
      assert.deepEqual((await b.echeancesDeFacture(factureDecembre.id)).map((e) => [e.contratRecurrentLigneId, e.prixUnitaireHt, e.quantite, e.montantHt]), [[l.id, '49.80', '3.000', '149.40']]);
      // Après la pose : l'échéancier montre la ligne réelle, sans augmentation due.
      const echeancierPose = await b.echeancier(contrat.id);
      assert.deepEqual(periodeDe(echeancierPose, debut).lignes.map((x) => [x.ligneId, x.montantHt]), [[lignes[1].id, 153.15]]);
      assert.deepEqual(echeancierPose.augmentation.dues, []);
      // Création de janvier par l'administrateur : aucune nouvelle pose, total de l'aperçu lu avant toute pose.
      const { resultat: factureJanvier, nouvelles: suite } = await ecriture(() => b.facturer(contrat.id, debut, { auth: b.par('AD') }));
      assert.equal(suite.filter((e) => e.action === ACTION).length, 0, 'aucune seconde pose');
      const enBase = await b.facture(factureJanvier.id);
      assert.deepEqual([enBase.totalHt, enBase.totalTva, enBase.totalTtc], ['153.15', '30.63', '183.78']);
      assert.deepEqual((await b.echeancesDeFacture(factureJanvier.id)).map((e) => [e.contratRecurrentLigneId, e.prixUnitaireHt, e.quantite, e.montantHt]), [[lignes[1].id, '51.05', '3.000', '153.15']]);
      assert.equal((await lignesEnBase(contrat.id)).length, 2);
    });

    // ==================================================================================================================
    // Exclusions avec alerte (choix 3, 4 et 6) : échéancier, liste, tâche ; aucune pièce émise touchée.
    // ==================================================================================================================

    // Abonnement 1 : une ligne close au 30-06-A (date de fin), une ligne à 0,10 € (0,1025 → 0,10 €, prix inchangé), une ligne due
    // (49,90 €). Abonnement 2 : engagement de 12 mois sans reconduction, fini le 31-12-(A-1). Abonnement 3 (état d'avant K-4b) :
    // créé à 0 %, facture de janvier A émise, puis taux de 2,5 % posé par SQL sans entrée au journal (le taux s'appliquerait
    // depuis la création) : la période de janvier est déjà facturée à l'ancien prix. Écarte : une ligne close, un engagement fini
    // ou une période facturée augmentés ; un prix inchangé « augmenté » (ligne nouvelle au même prix) ; une alerte sans message,
    // sans désignation ou à une autre date ; une facture émise ou ses échéances retouchées.
    test('exclusions : date de fin, fin d’engagement sans reconduction, période déjà facturée (état d’avant le lot), prix inchangé — alertes de l’échéancier et liste NON_POSEE ; la tâche ne pose que la ligne due ; facture émise intacte', async () => {
      const c1 = await abonnement([ligne('TEST Ligne close', '49,80'), ligne('TEST Petit prix', '0,10'), ligne('TEST Ligne due', '49,90')]);
      await b.ok(b.cloturerLigne(c1.id, c1.lignes[0].id, `30-06-${A()}`));
      await vieillir(c1.id);
      const c2 = await abonnementVieilli([ligne('TEST Ligne engagée', '49,90')], { dureeEngagementMois: 12, reconductionTacite: false });
      const c3 = await abonnementVieilli([ligne('TEST Ligne facturée', '49,90')], { tauxAugmentation: '0' });
      const facture = await b.facturer(c3.id, janvier(A()));
      await b.emise(facture.id);
      await b.sql.query('UPDATE "ContratRecurrent" SET "tauxAugmentation" = 2.5 WHERE "id" = $1', [c3.id]);
      assert.deepEqual(await journalContrat(c3.id, 'MODIFICATION_TAUX_AUGMENTATION'), []);
      const alerte = (contrat, i, raison) => ({ ligneId: contrat.lignes[i].id, designation: contrat.lignes[i].designation, dateEffet: janvier(A()), message: MESSAGES[raison] });
      const attendu = {
        [c1.id]: { dues: [{ ligneId: c1.lignes[2].id, dateEffet: janvier(A()) }], alertes: [alerte(c1, 0, 'DATE_DE_FIN'), alerte(c1, 1, 'PRIX_INCHANGE')] },
        [c2.id]: { dues: [], alertes: [alerte(c2, 0, 'FIN_ENGAGEMENT')] },
        [c3.id]: { dues: [], alertes: [alerte(c3, 0, 'PERIODE_FACTUREE')] },
      };
      const verifier = async (quand) => {
        for (const [id, { dues, alertes }] of Object.entries(attendu)) {
          const echeancier = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${id}/echeancier`), 200, `${quand} : échéancier`);
          assert.deepEqual(echeancier.augmentation, { tauxAugmentation: 2.5, prochaineDateEffet: janvier(A() + 1), dues: quand === 'après la tâche' ? [] : dues, alertes }, `${quand} : ${id}`);
        }
        // Liste : les exclusions de l'année, NON_POSEE, avec leur raison et le message du serveur. La période facturée n'exclut
        // que cette année : l'an prochain, l'augmentation est prévue au prix en cours (49,90 → 51,15 €). La date de fin, le prix
        // inchangé et la fin d'engagement excluent aussi l'an prochain, sans seconde entrée.
        for (const [contrat, i, raison, suite] of [[c1, 0, 'DATE_DE_FIN', []], [c1, 1, 'PRIX_INCHANGE', []], [c2, 0, 'FIN_ENGAGEMENT', []],
          [c3, 0, 'PERIODE_FACTUREE', [['PREVUE', janvier(A() + 1), 2.5, 49.9, 51.15, null]]]]) {
          const entrees = (await listeDe(contrat.id)).filter((x) => x.ligne.id === contrat.lignes[i].id);
          assert.deepEqual(entrees.map((x) => (x.etat === 'NON_POSEE' ? [x.etat, x.dateEffet, x.raison, x.message] : [x.etat, x.dateEffet, x.tauxAugmentation, x.prixUnitaireHt, x.nouveauPrixUnitaireHt, x.message])),
            [['NON_POSEE', janvier(A()), raison, MESSAGES[raison]], ...suite], `${quand} : liste, ${raison}`);
          assert.deepEqual(trie(Object.keys(entrees[0])), CLES_EXCLUE);
        }
      };
      await verifier('avant la tâche');
      const factureAvant = await b.facture(facture.id);
      const lignesFactureAvant = await b.lignesFacture(facture.id);
      const echeancesAvant = await b.echeancesDuContrat(c3.id);
      const lignesAvant = { [c2.id]: await lignesEnBase(c2.id), [c3.id]: await lignesEnBase(c3.id) };
      await pose.poserAugmentationsDues({ aujourdhui: b.jour });
      assert.deepEqual((await lignesEnBase(c1.id)).map((l) => [l.designation, l.prixUnitaireHt, l.dateFin]), [
        [c1.lignes[0].designation, '49.80', `${A()}-06-30`], [c1.lignes[1].designation, '0.10', null], [c1.lignes[2].designation, '49.90', `${A() - 1}-12-31`],
        [c1.lignes[2].designation, '51.15', null],
      ], 'seule la ligne due est posée');
      assert.deepEqual([await lignesEnBase(c2.id), await lignesEnBase(c3.id)], [lignesAvant[c2.id], lignesAvant[c3.id]], 'engagement fini et période facturée : lignes intactes');
      assert.deepEqual([(await journalContrat(c1.id, ACTION)).length, (await journalContrat(c2.id, ACTION)).length, (await journalContrat(c3.id, ACTION)).length], [1, 0, 0]);
      assert.deepEqual([await b.facture(facture.id), await b.lignesFacture(facture.id), await b.echeancesDuContrat(c3.id)], [factureAvant, lignesFactureAvant, echeancesAvant], 'facture émise, ses lignes et ses échéances intactes');
      assert.deepEqual([factureAvant.statut, factureAvant.totalHt], ['EMISE', '49.90']);
      await verifier('après la tâche');
    });

    // ==================================================================================================================
    // Échéancier : clé `augmentation`.
    // ==================================================================================================================

    // Écarte : une information d'augmentation pour une maintenance (sans taux), un abonnement à 0 % (NK-16), un contrat terminé ou
    // annulé (même avec une ligne qui serait due) ; des lignes provisoires sur un contrat annulé.
    test('échéancier : `augmentation` null pour une maintenance, un abonnement à 0 %, un abonnement terminé ou annulé ; renseignée pour un abonnement actif à taux non nul, même sans ligne', async () => {
      const maintenance = await b.creerContrat({ type: 'MAINTENANCE', dateDebut: `01-01-${A() - 1}`, lignes: [b.ligne({ dateDebut: `01-01-${A() - 1}` })] });
      const aZero = await abonnementVieilli([ligne('TEST Ligne à 0 %', '49,90')], { tauxAugmentation: '0' });
      const termine = await abonnement([]);
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      const annule = await abonnementVieilli([ligne('TEST Ligne annulée', '49,90')]);
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const sansLigne = await abonnement([]);
      for (const [quoi, contrat] of [['maintenance', maintenance], ['abonnement à 0 %', aZero], ['abonnement terminé', termine], ['abonnement annulé', annule]]) {
        for (const code of ['SA', 'AT']) {
          const e = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${contrat.id}/echeancier`, undefined, b.par(code)), 200, `${quoi} (${code})`);
          assert.equal(e.augmentation, null, `${quoi} (${code})`);
          assert.ok(e.periodes.every((p) => p.lignes.every((x) => !String(x.ligneId).startsWith('augmentation:'))), `${quoi} : aucune ligne provisoire`);
        }
      }
      const e = await b.echeancier(sansLigne.id);
      assert.deepEqual(trie(Object.keys(e.augmentation)), CLES_INFO);
      assert.deepEqual(e.augmentation, { tauxAugmentation: 2.5, prochaineDateEffet: janvier(A() + 1), dues: [], alertes: [] });
    });

    // ==================================================================================================================
    // Liste des augmentations à venir : droits, états, lecture seule.
    // ==================================================================================================================

    // Écarte : une liste ouverte à tout compte connecté ou réservée à l'administration (réponse « 10.A » du 28-11-2026 : le
    // registre est à l'assistante technique aussi) ; un 404 au lieu du 403 ; une liste ouverte sans session, avec un jeton
    // d'un autre secret ou avec une clé d'intégration portant tous les scopes ; une route /api/v1 ; une lecture qui écrirait.
    test('liste des augmentations : administration et assistantes techniques 200 sans écriture ; sept autres types 403 ; 401 sans session, jeton invalide ou clé d’intégration ; aucune route /api/v1', async () => {
      for (const code of [...ADMINISTRATION, ...ASSISTANTES]) {
        const corps = await b.sansEcriture(() => liste(b.par(code)), 200, code);
        assert.deepEqual([trie(Object.keys(corps)), corps.aujourdhui, Array.isArray(corps.lignes)], [['aujourdhui', 'lignes'], b.jour, true], code);
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => liste(b.par(code)), 403, REFUS.garde, code);
      await b.refuse(() => liste(null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => liste(b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      const parCle = await cle();
      await b.refuse(() => liste(parCle), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('get', '/v1/contrats-recurrents/augmentations', undefined, parCle), 404, undefined, 'clé d’intégration sur /api/v1 : route absente');
    });

    // Abonnement à 2,5 % commencé le 01-01-(A-1), six lignes : A 49,80 € du 01-01-(A-1) (due cette année) ; B 49,90 € du
    // 15-03-(A-1) (douze mois au 01-01-(A+1) seulement) ; C 0,10 € du 01-01-(A-1) (prix inchangé cette année) ; D 0,10 € du
    // 15-03-(A-1) (prix inchangé l'an prochain) ; E close au 31-12-(A-1) (absente) ; F close au 30-06-A (date de fin). Attendu :
    // A → A_POSER au 01-01-A (49,80 → 51,05 €) puis PREVUE au 01-01-(A+1) depuis le nouveau prix (51,05 → 52,33 €) ; B → PREVUE au
    // 01-01-(A+1) (49,90 → 51,15 €) ; C → NON_POSEE ; D → SANS_AUGMENTATION au 01-01-(A+1) ; F → NON_POSEE. Après la tâche : A
    // posée, sa ligne nouvelle en PREVUE au même prix (51,05 → 52,33 €). Une maintenance, un abonnement à 0 % et un abonnement
    // annulé n'y figurent pas. Écarte : la prochaine augmentation calculée sur l'ancien prix (51,05 € au lieu de 52,33 €) ou en
    // cumul depuis le prix d'origine (49,80 × 1,025² = 52,321125 → 52,32 €) ou en hausse simple sur deux ans (49,80 × 1,05 = 52,29 €) ;
    // une ligne close avant l'année listée ; une ligne trop récente mise « à poser » ; une exclusion répétée l'année suivante.
    test('liste des augmentations : états A_POSER (puis PREVUE depuis le nouveau prix), PREVUE, NON_POSEE et SANS_AUGMENTATION, aux montants exacts ; contrats sans augmentation absents ; après la pose, la ligne nouvelle en PREVUE', async () => {
      const contrat = await abonnement([
        ligne('TEST A due', '49,80'), ligne('TEST B récente', '49,90', { dateDebut: `15-03-${A() - 1}` }), ligne('TEST C petit prix', '0,10'),
        ligne('TEST D petit prix récent', '0,10', { dateDebut: `15-03-${A() - 1}` }), ligne('TEST E close', '49,90'), ligne('TEST F date de fin', '49,90'),
      ]);
      const [la, lb, lc, ld, le, lf] = contrat.lignes;
      await b.ok(b.cloturerLigne(contrat.id, le.id, `31-12-${A() - 1}`));
      await b.ok(b.cloturerLigne(contrat.id, lf.id, `30-06-${A()}`));
      await vieillir(contrat.id);
      const aZero = await abonnementVieilli([ligne('TEST Ligne à 0 %', '49,90')], { tauxAugmentation: '0' });
      const annule = await abonnementVieilli([ligne('TEST Ligne annulée', '49,90')]);
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const maintenance = await b.creerContrat({ type: 'MAINTENANCE', dateDebut: `01-01-${A() - 1}`, lignes: [b.ligne({ dateDebut: `01-01-${A() - 1}` })] });
      const client = await b.ok(b.appeler('get', `/clients/${b.client.id}`));
      const base = (l, prix) => ({
        contrat: { id: contrat.id, libelle: contrat.libelle, tauxAugmentation: 2.5 }, client: { id: b.client.id, raisonSociale: b.client.raisonSociale, typeClient: client.typeClient },
        ligne: { id: l.id, designation: l.designation, quantite: 1, prixUnitaireHt: prix, prixPeriodeHt: null },
      });
      const prevue = (l, prixLigne, dateEffet, prix, nouveau, etat = 'PREVUE', message = null) => ({
        ...base(l, prixLigne), dateEffet, tauxAugmentation: 2.5, prixUnitaireHt: prix, nouveauPrixUnitaireHt: nouveau, prixPeriodeHt: null, nouveauPrixPeriodeHt: null, etat, message,
      });
      const exclue = (l, prixLigne, dateEffet, etat, raison) => ({ ...base(l, prixLigne), dateEffet, etat, raison, message: MESSAGES[raison] });
      const ceteAnnee = janvier(A());
      const anProchain = janvier(A() + 1);
      for (const code of ['SA', 'AT']) {
        const lignes = await listeDe(contrat.id, b.par(code));
        assert.deepEqual(lignes, [
          prevue(la, 49.8, ceteAnnee, 49.8, 51.05, 'A_POSER', A_POSER),
          prevue(la, 49.8, anProchain, 51.05, 52.33),
          prevue(lb, 49.9, anProchain, 49.9, 51.15),
          exclue(lc, 0.1, ceteAnnee, 'NON_POSEE', 'PRIX_INCHANGE'),
          exclue(ld, 0.1, anProchain, 'SANS_AUGMENTATION', 'PRIX_INCHANGE'),
          exclue(lf, 49.9, ceteAnnee, 'NON_POSEE', 'DATE_DE_FIN'),
        ], code);
        for (const l of lignes) assert.deepEqual(trie(Object.keys(l)), ['A_POSER', 'PREVUE'].includes(l.etat) ? CLES_PREVUE : CLES_EXCLUE, `${l.etat} : clés`);
      }
      for (const absent of [aZero, annule, maintenance]) assert.deepEqual(await listeDe(absent.id), [], `${absent.libelle} : absent`);
      // Après la pose : A close au 31-12-(A-1) n'apparaît plus ; sa ligne nouvelle est PREVUE l'an prochain, au même prix.
      await pose.poserAugmentationsDues({ aujourdhui: b.jour });
      const nouvelle = (await lignesEnBase(contrat.id)).find((l) => l.dateDebut === ceteAnnee);
      assert.ok(nouvelle && nouvelle.prixUnitaireHt === '51.05', 'A posée');
      assert.deepEqual(await listeDe(contrat.id), [
        prevue(lb, 49.9, anProchain, 49.9, 51.15),
        exclue(lc, 0.1, ceteAnnee, 'NON_POSEE', 'PRIX_INCHANGE'),
        exclue(ld, 0.1, anProchain, 'SANS_AUGMENTATION', 'PRIX_INCHANGE'),
        exclue(lf, 49.9, ceteAnnee, 'NON_POSEE', 'DATE_DE_FIN'),
        { ...prevue({ id: nouvelle.id, designation: la.designation }, 51.05, anProchain, 51.05, 52.33) },
      ]);
    });

    // ==================================================================================================================
    // Rétroactivité (choix 1), au jour civil de la société : tâche appelée pour une année passée P = A-1 (date d'effet 01-01-P).
    // ==================================================================================================================

    // Abonnements commencés le 01-01-(A-2), une ligne de 49,80 €, créés (contrat, lignes, journal) le 01-06-(A-2). Témoin : sans
    // changement de taux, posé (51,05 €). Taux changé (2,5 → 3 %) : aujourd'hui → rien ; entrée datée du 01-01-P à 23 h 30 UTC (le
    // 02-01-P à Paris) → rien ; entrée du 31-12-(P-1) à 23 h 30 UTC (le 01-01-P à Paris, le jour même) → posé au taux en vigueur, 3 %
    // (49,80 × 1,03 = 51,294 → 51,29 €) : le taux garde sa règle, le jour même est admis. Lignes (réponse de Nelson du 21-12-2026 à
    // 15:37:45 UTC à la carte « Augmenter le 1er janvier une ligne d'abonnement saisie ce jour-là ? », mot pour mot : « Non, pas le
    // jour de sa saisie ») : une ligne créée le 01-01-P à 23 h 30 UTC (le 02-01-P à Paris) → rien ; une créée le 31-12-(P-1) à
    // 23 h 30 UTC (le 01-01-P à 00 h 30 à Paris, le jour même) → rien ; une créée le 01-01-P à 10 h UTC (le 01-01-P à Paris comme
    // en UTC) → rien ; une créée le 31-12-(P-1) à 22 h 30 UTC (le 31-12-(P-1) à 23 h 30 à Paris, la veille) → posée (51,05 €).
    // Écarte : une augmentation rétroactive à un taux posé après la date d'effet ; le jour UTC au lieu du jour de la société
    // (l'entrée et la ligne du 02-01-P à Paris seraient du 01-01-P, la ligne du 01-01-P à 00 h 30 à Paris serait de la veille et
    // posée) ; un décalage fixe de deux heures (la ligne de 23 h 30 à Paris la veille serait du jour même et refusée) ; l'ancien
    // taux (51,05 € au lieu de 51,29 €) ; un taux changé le jour même refusé ; une ligne saisie le jour même augmentée (règle
    // d'avant la réponse) ; une ligne saisie la veille refusée (borne décalée d'un jour).
    test('aucune augmentation rétroactive : taux changé après la date d’effet (aujourd’hui, ou le 02-01 à Paris) ou ligne créée le 02-01 à Paris, rien ; taux changé le 01-01 à Paris (31-12 en UTC), posée au taux du contrat ; ligne saisie le 01-01 à Paris (même à 23 h 30 UTC le 31-12), rien (« Non, pas le jour de sa saisie ») ; ligne saisie le 31-12 à Paris, posée', async () => {
      const P = A() - 1;
      const cree = `${A() - 2}-06-01 10:00:00`;
      const abonnementAncien = async (lignes = 1) => {
        const contrat = await b.creerContrat({ tauxAugmentation: '2,5', dateDebut: `01-01-${A() - 2}`, lignes: Array.from({ length: lignes }, (_, i) => b.ligne({ designation: `TEST Rétroactivité ${i} ${b.suffixe()}`, prixUnitaireHt: '49,80', dateDebut: `01-01-${A() - 2}` })) });
        await vieillir(contrat.id, cree);
        return contrat;
      };
      const temoin = await abonnementAncien();
      const aujourdhui = await abonnementAncien();
      await changerTaux(aujourdhui.id, '3');
      const lendemainParis = await abonnementAncien();
      await changerTaux(lendemainParis.id, '3');
      const jourMemeParis = await abonnementAncien();
      await changerTaux(jourMemeParis.id, '3');
      const [entreeLendemain] = await journalContrat(lendemainParis.id, 'MODIFICATION_TAUX_AUGMENTATION');
      const [entreeJourMeme] = await journalContrat(jourMemeParis.id, 'MODIFICATION_TAUX_AUGMENTATION');
      const lignesDatees = await abonnementAncien(4);
      // Ordre des lignes = ordre de saisie : [0] 02-01-P à Paris ; [1] 01-01-P à 00 h 30 à Paris ; [2] 01-01-P à 11 h à Paris ;
      // [3] 31-12-(P-1) à 23 h 30 à Paris.
      await sousReplica([
        ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "id" = $1', [entreeLendemain.id, `${P}-01-01 23:30:00`]],
        ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "id" = $1', [entreeJourMeme.id, `${P - 1}-12-31 23:30:00`]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "id" = $1', [lignesDatees.lignes[0].id, `${P}-01-01 23:30:00`]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "id" = $1', [lignesDatees.lignes[1].id, `${P - 1}-12-31 23:30:00`]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "id" = $1', [lignesDatees.lignes[2].id, `${P}-01-01 10:00:00`]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "id" = $1', [lignesDatees.lignes[3].id, `${P - 1}-12-31 22:30:00`]],
      ]);
      await pose.poserAugmentationsDues({ aujourdhui: `${P}-06-15` });
      const prix = async (contrat) => (await lignesEnBase(contrat.id)).map((l) => [l.prixUnitaireHt, l.dateDebut, l.dateFin]);
      const ancienne = ['49.80', janvier(A() - 2), null];
      const close = ['49.80', janvier(A() - 2), `${P - 1}-12-31`];
      assert.deepEqual(await prix(temoin), [close, ['51.05', janvier(P), null]], 'témoin : posé à 2,5 %');
      assert.deepEqual(await prix(aujourdhui), [ancienne], 'taux changé aujourd’hui : rien');
      assert.deepEqual(await prix(lendemainParis), [ancienne], 'taux changé le 02-01-P à Paris (01-01-P en UTC) : rien');
      assert.deepEqual(await prix(jourMemeParis), [close, ['51.29', janvier(P), null]], 'taux changé le 01-01-P à Paris : posé à 3 %');
      assert.deepEqual((await journalContrat(jourMemeParis.id, ACTION)).map((e) => [e.apres.tauxAugmentation, e.motif]), [[3, motifTache('3', `01-01-${P}`)]]);
      assert.deepEqual(await prix(lignesDatees), [ancienne, ancienne, ancienne, close, ['51.05', janvier(P), null]],
        'lignes créées le 02-01-P à Paris, le 01-01-P à 00 h 30 et à 11 h à Paris : rien ; le 31-12-(P-1) à 23 h 30 à Paris : posée');
      const augmentees = await journalContrat(lignesDatees.id, ACTION);
      assert.deepEqual(augmentees.map((e) => [e.avant.id, e.motif]), [[lignesDatees.lignes[3].id, motifTache('2,5', `01-01-${P}`)]], 'une seule entrée, pour la ligne de la veille');
    });

    // ==================================================================================================================
    // Concurrence : tâche et création d'une facture en même temps (verrou du contrat).
    // ==================================================================================================================

    // Le test tient le verrou du contrat jusqu'à ce que la tâche et la création l'attendent toutes deux : leur ordre ne dépend
    // pas de la charge. Écarte : une pose hors du verrou (deux lignes nouvelles, deux entrées, ou une facture au total de l'ancien
    // prix) ; une création refusée parce que la tâche a posé entre l'aperçu et la création (le total de l'aperçu comprend déjà
    // l'augmentation).
    test('concurrence : la tâche et la création d’une facture d’échéance, simultanées, sont sérialisées par le verrou du contrat : une seule pose, une facture au total de l’aperçu', async () => {
      const contrat = await abonnementVieilli([ligne('TEST Ligne disputée', '49,80')]);
      const debut = janvier(A());
      const apercu = await b.ok(b.apercu(contrat.id, debut));
      assert.equal(apercu.totalHt, 51.05);
      const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${contrat.id} FOR UPDATE`, { contexte: 'verrou du contrat tenu par le test' });
      let bilan; let creation;
      try {
        const tache = pose.poserAugmentationsDues({ aujourdhui: b.jour });
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la tâche attend le verrou du contrat');
        const demande = b.creer(contrat.id, debut, { totalHtAttendu: apercu.totalHt }, b.par('AD')).then((r) => r);
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'la création attend aussi');
        assert.deepEqual(await journalContrat(contrat.id, ACTION), [], 'pendant l’attente : rien de posé');
        tenue.liberer();
        await tenue.fin;
        [bilan, creation] = await Promise.all([tache, demande]);
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.equal(bilan.erreurs, 0, JSON.stringify(bilan));
      assert.equal(creation.status, 201, JSON.stringify(creation.body));
      const entrees = await journalContrat(contrat.id, ACTION);
      assert.equal(entrees.length, 1, 'une seule pose');
      const parLaTache = entrees[0].auteurId === COMPTE_SYSTEME.id;
      assert.deepEqual([entrees[0].auteurId, entrees[0].motif], parLaTache ? [COMPTE_SYSTEME.id, motifTache('2,5', `01-01-${A()}`)] : [b.comptes.AD.id, motifFacture('2,5', `01-01-${A()}`)]);
      assert.deepEqual((await lignesEnBase(contrat.id)).map((l) => [l.prixUnitaireHt, l.dateFin]), [['49.80', `${A() - 1}-12-31`], ['51.05', null]]);
      assert.equal((await b.facture(creation.body.id)).totalHt, '51.05');
    });

    // ==================================================================================================================
    // Ajouts de l'audit des montants de #976 (premier passage) : prix de la période saisi et remise à la pose, période
    // facturée puis annulée, brouillon, borne des colonnes des prix.
    // ==================================================================================================================

    // Abonnement annuel à échoir, remise du contrat de 5 %, à 2,5 % ; lignes du 01-01-(A-1) : L1 10,19 € par mois, prix de la
    // période saisi 110,00 € ; L2 49,90 € par mois, sans prix saisi ; L3 10,19 € par mois, prix saisi au plafond 122,28 €. Au
    // 01-01-A : L1 → 10,44 € et 112,75 € (110 × 1,025) ; L2 → 51,15 €, année 51,15 × 12 × 0,95 = 583,11 € (exemple de l'avis de
    // l'expert-comptable, #971) ; L3 → 10,44 € et 125,28 € (122,28 × 1,025 = 125,337 → 125,34 €, plafonné à 10,44 × 12). Aperçu de
    // l'année A et création par l'assistante technique : 821,14 € HT ; chaque ligne nouvelle porte en base le prix de la période
    // augmenté. Écarte, à la pose : le prix de la période gardé tel quel (option (c) de l'avis : 110,00 € et 122,28 €, refus de la
    // création, total 815,39 € au lieu de celui de l'aperçu) ou abandonné (option (b) : remise du contrat, 10,44 × 12 × 0,95 =
    // 119,02 €, total 821,15 €) ; la remise appliquée au prix de l'année déjà remisé puis augmenté (568,86 × 1,025 = 583,08 €).
    test('prix de la période saisi et remise : la pose écrit 112,75 € et 125,28 € (plafond), l’année se facture 112,75 + 583,11 + 125,28 = 821,14 € HT, aperçu égal à la création', async () => {
      const contrat = await abonnement([
        ligne('TEST L1 prix saisi', '10,19', { prixPeriodeHt: '110,00' }),
        ligne('TEST L2 remise du contrat', '49,90'),
        ligne('TEST L3 prix saisi au plafond', '10,19', { prixPeriodeHt: '122,28' }),
      ], { periodiciteFacturationMois: 12, tauxRemise: '5' });
      await vieillir(contrat.id);
      const debut = janvier(A());
      const apercu = await b.sansEcriture(() => b.apercu(contrat.id, debut, b.par('AT')), 200, 'aperçu de l’année A');
      assert.deepEqual(apercu.lignes.map((x) => [x.ligneId, x.montantHt]),
        contrat.lignes.map((l, i) => [`augmentation:${l.id}`, [112.75, 583.11, 125.28][i]]), 'aperçu : lignes provisoires');
      assert.equal(apercu.totalHt, 821.14);
      const facture = await b.facturer(contrat.id, debut, { auth: b.par('AT') });
      assert.equal((await b.facture(facture.id)).totalHt, '821.14', 'création : total de l’aperçu');
      const lignes = await lignesEnBase(contrat.id);
      assert.deepEqual(lignes.map((x) => [x.prixUnitaireHt, x.prixPeriodeHt, x.dateDebut, x.dateFin]), [
        ['10.19', '110.00', janvier(A() - 1), `${A() - 1}-12-31`],
        ['49.90', null, janvier(A() - 1), `${A() - 1}-12-31`],
        ['10.19', '122.28', janvier(A() - 1), `${A() - 1}-12-31`],
        ['10.44', '112.75', debut, null],
        ['51.15', null, debut, null],
        ['10.44', '125.28', debut, null],
      ]);
      assert.deepEqual((await b.echeancesDeFacture(facture.id)).map((e) => e.montantHt).sort(), ['112.75', '125.28', '583.11']);
    });

    // Choix 4, période facturée puis annulée : abonnement mensuel créé à 0 % (état d'avant K-4b, comme l'abonnement 3 des
    // exclusions), facture de janvier A émise à 49,90 € puis annulée par son avoir total (« Annulée, à refacturer ») ; taux de
    // 2,5 % posé par SQL sans entrée au journal. La période n'est plus facturée : aucune alerte, la tâche pose l'augmentation,
    // la facture et son avoir restent intacts, et janvier se refacture à 51,15 €. Écarte : une échéance annulée comptée comme
    // facturée (alerte PERIODE_FACTUREE, rien de posé, janvier refacturé à 49,90 €).
    test('période facturée puis annulée par l’avoir total : aucune alerte, augmentation posée, janvier refacturé à 51,15 € ; facture et avoir intacts', async () => {
      const contrat = await abonnementVieilli([ligne('TEST Ligne refacturée', '49,90')], { tauxAugmentation: '0' });
      const facture = await b.facturer(contrat.id, janvier(A()));
      await b.emise(facture.id);
      await b.ok(b.avoirTotal(facture.id));
      await b.sql.query('UPDATE "ContratRecurrent" SET "tauxAugmentation" = 2.5 WHERE "id" = $1', [contrat.id]);
      const avant = [await b.facture(facture.id), await b.lignesFacture(facture.id), await b.facturesDuContrat(contrat.id)];
      const echeancier = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${contrat.id}/echeancier`), 200, 'échéancier');
      assert.deepEqual([echeancier.augmentation.dues.length, echeancier.augmentation.alertes], [1, []]);
      const bilan = await pose.poserAugmentationsDues({ aujourdhui: b.jour });
      assert.equal(bilan.erreurs, 0, JSON.stringify(bilan));
      assert.deepEqual((await lignesEnBase(contrat.id)).map((l) => [l.prixUnitaireHt, l.dateFin]), [['49.90', `${A() - 1}-12-31`], ['51.15', null]]);
      assert.deepEqual([await b.facture(facture.id), await b.lignesFacture(facture.id), await b.facturesDuContrat(contrat.id)], avant, 'facture et avoir intacts');
      const refacturee = await b.facturer(contrat.id, janvier(A()));
      assert.equal((await b.facture(refacturee.id)).totalHt, '51.15');
    });

    // Choix 4, brouillons compris : même état d'avant K-4b, mais la facture de janvier A reste un brouillon (49,90 €). Alerte
    // PERIODE_FACTUREE ; la tâche ne pose rien et ne compte aucune erreur ; le brouillon s'émet à 49,90 €. Écarte : les seules
    // factures émises comptées (la tâche tenterait de clore une ligne facturée jusqu'au 31-01-A, refusée par la base à chaque
    // passage, et l'échéancier montrerait un écart de concordance).
    test('période en brouillon à l’ancien prix : alerte PERIODE_FACTUREE, rien de posé, aucune erreur de la tâche ; le brouillon s’émet à 49,90 €', async () => {
      const contrat = await abonnementVieilli([ligne('TEST Ligne en brouillon', '49,90')], { tauxAugmentation: '0' });
      const brouillon = await b.facturer(contrat.id, janvier(A()));
      await b.sql.query('UPDATE "ContratRecurrent" SET "tauxAugmentation" = 2.5 WHERE "id" = $1', [contrat.id]);
      const echeancier = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${contrat.id}/echeancier`), 200, 'échéancier');
      assert.deepEqual([echeancier.augmentation.dues, echeancier.augmentation.alertes.map((a) => a.message), echeancier.ecartConcordance], [[], [MESSAGES.PERIODE_FACTUREE], null]);
      const lignesAvant = await lignesEnBase(contrat.id);
      const bilan = await pose.poserAugmentationsDues({ aujourdhui: b.jour });
      assert.equal(bilan.erreurs, 0, JSON.stringify(bilan));
      assert.deepEqual(await lignesEnBase(contrat.id), lignesAvant, 'rien de posé');
      await b.emise(brouillon.id);
      assert.deepEqual([(await b.facture(brouillon.id)).statut, (await b.facture(brouillon.id)).totalHt], ['EMISE', '49.90']);
    });

    // Borne des colonnes DECIMAL(12,2) des prix (R1 de l'audit) : abonnement mensuel à 2,5 %, une ligne de 0,5 × 9 800 000 000,00 €
    // HT par mois, TVA 20 % (4 900 000 000,00 € HT par mois, 5 880 000 000,00 € TTC, sous le plafond de 9 999 999 999,99 €). Le
    // nouveau prix unitaire, 10 045 000 000,00 €, ne tient pas dans la colonne : aucune augmentation, alerte PRIX_HORS_LIMITES ;
    // décembre A-1 et janvier A se facturent à l'ancien prix ; la tâche ne compte aucune erreur. Écarte : une pose tentée (débordement
    // numérique en base : 500 à la création de toute facture du contrat, erreur de la tâche à chaque passage, aperçu de janvier à
    // 5 022 500 000,00 € que la création ne peut pas rendre).
    test('plafond des montants : nouveau prix au-delà de 9 999 999 999,99 €, aucune augmentation, alerte PRIX_HORS_LIMITES ; décembre et janvier facturés à l’ancien prix ; tâche sans erreur', async () => {
      const contrat = await abonnementVieilli([ligne('TEST Très grand prix', '9800000000', { quantite: '0,5' })]);
      const [l] = contrat.lignes;
      const message = 'Le nouveau prix dépasserait le plus grand montant admis (9 999 999 999,99 €) : aucune augmentation.';
      const echeancier = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${contrat.id}/echeancier`), 200, 'échéancier');
      assert.deepEqual([echeancier.augmentation.dues, echeancier.augmentation.alertes.map((a) => [a.ligneId, a.message])], [[], [[l.id, message]]]);
      assert.equal((await b.ok(b.apercu(contrat.id, janvier(A())))).totalHt, 4900000000);
      assert.deepEqual((await listeDe(contrat.id)).map((x) => [x.etat, x.raison, x.message]), [['NON_POSEE', 'PRIX_HORS_LIMITES', message]]);
      const bilan = await pose.poserAugmentationsDues({ aujourdhui: b.jour });
      assert.equal(bilan.erreurs, 0, JSON.stringify(bilan));
      for (const debut of [`${A() - 1}-12-01`, janvier(A())]) {
        const facture = await b.facturer(contrat.id, debut);
        assert.equal((await b.facture(facture.id)).totalHt, '4900000000.00', debut);
      }
      assert.deepEqual((await lignesEnBase(contrat.id)).map((x) => [x.prixUnitaireHt, x.dateFin]), [['9800000000.00', null]]);
    });

    // La tâche prend le verrou du contrat avant de lire ses lignes : une clôture faite sous ce verrou par une autre
    // transaction est lue telle qu'elle est validée. Écarte : une tâche qui lit les lignes hors du verrou (elle tenterait de
    // clore une ligne déjà close et échouerait sur le déclencheur des lignes, ou poserait sur un état périmé).
    test('concurrence : la tâche lit les lignes sous le verrou du contrat (ligne close pendant l’attente : rien de posé, aucune erreur)', async () => {
      const contrat = await abonnementVieilli([ligne('TEST Ligne close pendant l’attente', '49,80')]);
      const [l] = contrat.lignes;
      const tenue = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${contrat.id} FOR UPDATE`;
        await tx.$executeRaw`UPDATE "ContratRecurrentLigne" SET "dateFin" = ${`${A() - 1}-12-31`}::timestamp WHERE "id" = ${l.id}`;
      }, { contexte: 'verrou du contrat tenu par le test, ligne close' });
      let bilan;
      try {
        const tache = pose.poserAugmentationsDues({ aujourdhui: b.jour });
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la tâche attend le verrou du contrat');
        tenue.liberer();
        await tenue.fin;
        bilan = await tache;
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.equal(bilan.erreurs, 0, JSON.stringify(bilan));
      assert.deepEqual(await journalContrat(contrat.id, ACTION), [], 'rien de posé');
      assert.deepEqual((await lignesEnBase(contrat.id)).map((x) => [x.prixUnitaireHt, x.dateFin]), [['49.80', `${A() - 1}-12-31`]]);
    });

    // ==================================================================================================================
    // Base : ce que le compte système écrit au journal (migration 20261221150000_journal_compte_systeme_augmentation).
    // ==================================================================================================================

    // Au journal d'un contrat récurrent, le compte système n'écrit que AUGMENTATION_LIGNE ; il ne l'écrit sous aucune autre
    // cible. Écarte : une contrainte élargie à toute action d'un contrat récurrent, à ses autres écritures (lignes, taux) ou à
    // l'action AUGMENTATION_LIGNE sous une autre cible (le refus doit venir de auteur_check, et non d'une autre contrainte).
    test('base : au nom du compte système, le journal d’un contrat récurrent n’admet que AUGMENTATION_LIGNE, refusée sous toute autre cible (auteur_check)', async () => {
      const contrat = await abonnement([ligne('TEST Contrainte du compte système', '49,90')]);
      const inserer = async (valeurs) => {
        const ligneJournal = {
          id: randomUUID(), chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: contrat.id, cible: 'CONTRAT_RECURRENT', cibleId: contrat.id,
          action: 'AUGMENTATION_LIGNE', auteurId: COMPTE_SYSTEME.id, auteurNom: COMPTE_SYSTEME.nom, motif: 'TEST motif SQL', ...valeurs,
        };
        const colonnes = Object.keys(ligneJournal);
        try {
          await b.sql.query(`INSERT INTO "JournalSaisieChantier" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => ligneJournal[c]));
          return null;
        } catch (erreur) {
          return { code: erreur.code, contrainte: erreur.constraint, message: erreur.message };
        }
      };
      assert.equal(await inserer({}), null, 'AUGMENTATION_LIGNE au nom du compte système admise');
      for (const action of ['CREATION', 'MODIFICATION', 'CLOTURE', 'ANNULATION', 'RATTACHEMENT_MAINTENANCE', 'DETACHEMENT_MAINTENANCE', 'AJOUT_LIGNE', 'CLOTURE_LIGNE', 'MODIFICATION_TAUX_AUGMENTATION']) {
        const erreur = await inserer({ action, motif: action === 'CREATION' ? null : 'TEST motif SQL' });
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'JournalSaisieChantier_auteur_check'], `${action} : ${erreur?.message}`);
      }
      const autreCible = await inserer({ contratRecurrentId: null, clientId: b.client.id, cible: 'CLIENT', cibleId: b.client.id });
      assert.deepEqual([autreCible?.code, autreCible?.contrainte], ['23514', 'JournalSaisieChantier_auteur_check'], `AUGMENTATION_LIGNE sous la cible CLIENT : ${autreCible?.message}`);
      const parUnCompte = await inserer({ auteurId: b.comptes.AD.id, auteurNom: b.comptes.AD.name, action: 'AJOUT_LIGNE' });
      assert.equal(parUnCompte, null, 'témoin : la même écriture au nom d’un compte est admise');
    });
  });
}
