// Compléments de l'audit des droits de #1055 (K-6d-1) : cas non couverts par location-facture-financeur.test.mjs.
//  1. Concurrence : lien d'un brouillon pendant l'annulation de la location. La location est lue en partage (FOR SHARE OF c,
//     exigerLocationDuFinanceur) : le lien attend l'annulation, puis est refusé 409. Sans ce verrou, le lien lu « actif » se
//     validerait vers une location annulée (le déclencheur ne voit pas l'annulation non validée).
//  2. Location clôturée sans site de livraison : le lien est admis (choix par défaut 4), mais la location clôturée ne se
//     modifie plus (409) : le rappel ne propose pas de renseigner le site (SANS_SITE_CLOTUREE, correctif C1 de l'audit).
//     Depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC, « Refuser la clôture sans adresse » ; réserve R-1066-1), l'API et
//     la base refusent cette clôture (location-cloture-sans-site.test.mjs) : l'état n'existe plus qu'hérité ; il est posé ici par
//     une écriture directe en mode réplica (déclencheurs coupés), le code gardant ce rappel pour lui.
//  3. `locationFinanceeId: null` à la création d'un brouillon d'une autre origine : admis sans lien (201), alors que la
//     modification du brouillon le refuse (400, choix par défaut 7) : constat, pas une exigence.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Audit des droits de #1055 (K-6d-1) : compléments — concurrence du lien et de l’annulation, location clôturée sans site, null à la création';
const SITE = { nom: 'TEST Dépôt audit K-6d-1', adresse: '3 rue de l’Audit', codePostal: '75011', ville: 'Paris' };

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => { test('non exécuté', () => {}); });
} else {
  describe(TITRE, () => {
    const b = banc('k6d1aud');
    const o = outilsFe2c(b);
    const dossier = async (libelle) => {
      const financeurClient = await b.nouveauClient(`K-6d-1 audit financeur ${libelle}`);
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient(`K-6d-1 audit locataire ${libelle}`);
      const site = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE), 201);
      return { financeur, financeurClient, locataire, site };
    };
    const creerLocation = (d, extra = {}) => b.ok(b.appeler('post', '/contrats-recurrents', {
      clientId: d.locataire.id, type: 'LOCATION', libelle: `TEST Location audit ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: d.financeur.id, numeroDossier: `TEST-AUD-${b.suffixe()}`, ...extra,
    }), 201);
    const corpsFacture = (client, extra = {}) => ({
      clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST audit K-6d-1 matériel',
      lignes: [{ designation: `TEST audit matériel ${b.suffixe()}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }], ...extra,
    });
    const lienEnBase = async (id) => (await b.sql.query('SELECT "locationFinanceeId" FROM "Facture" WHERE "id" = $1', [id])).rows[0].locationFinanceeId;

    test('concurrence : lien d’un brouillon pendant l’annulation de la location (verrou exclusif tenu) : le lien attend, puis 409 « annulée », sans lien en base', async () => {
      const d = await dossier('concurrence annulation');
      const location = await creerLocation(d);
      const f = await b.ok(b.appeler('post', '/factures', corpsFacture(d.financeurClient)), 201);
      const tenue = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${location.id} FOR UPDATE`;
        await tx.$executeRaw`UPDATE "ContratRecurrent" SET "statut" = 'ANNULE' WHERE "id" = ${location.id}`;
      }, { contexte: 'annulation de la location tenue par le test' });
      let reponse;
      try {
        // `.then` envoie la requête (supertest ne l'envoie qu'à la première lecture de la promesse).
        const p = b.modifierBrouillon(f.id, { locationFinanceeId: location.id }).then((r) => r);
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'le lien attend le verrou de la location');
        tenue.liberer();
        await tenue.fin;
        reponse = await p;
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.deepEqual([reponse.status, reponse.body.error], [409, 'Une location financée annulée ne reçoit pas de facture.'], JSON.stringify(reponse.body));
      assert.equal(await lienEnBase(f.id), null, 'aucun lien vers la location annulée');
    });

    test('location clôturée sans site (état hérité, posé en mode réplica) : lien admis, la location ne se modifie plus (409), rappel propre à la location clôturée (sans « renseignez-le »)', async () => {
      const d = await dossier('clôturée sans site');
      const location = await creerLocation(d);
      // État hérité : l'API refuse désormais cette clôture (réponse de Nelson du 26-12-2026, « Refuser la clôture sans adresse »).
      await o.sqlReplica([['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1', [location.id]]]);
      const f = await b.ok(b.appeler('post', '/factures', corpsFacture(d.financeurClient, { locationFinanceeId: location.id })), 201);
      assert.equal(f.locationFinanceeId, location.id, 'lien admis');
      const piece = (await b.ok(b.appeler('get', '/factures'))).find((x) => x.id === f.id);
      // Texte changé par le lot du refus sans site (réponse de Nelson du 26-12-2026 à CE-1055-1) : il dit le refus de l'émission.
      assert.equal(piece.signalLivraison, 'Adresse de livraison absente : la location financée liée est clôturée sans site de livraison et ne se modifie plus : Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).', 'rappel de la location clôturée');
      const r = await b.appeler('patch', `/contrats-recurrents/${location.id}`, { siteLivraisonId: d.site.id, motif: 'TEST audit renseigner le site' });
      assert.equal(r.status, 409, `site non renseignable sur une location clôturée : ${r.status} ${JSON.stringify(r.body)}`);
      assert.equal((await b.sql.query('SELECT "siteLivraisonId" FROM "ContratRecurrent" WHERE "id" = $1', [location.id])).rows[0].siteLivraisonId, null);
    });

    test('constat : locationFinanceeId null à la création d’un brouillon d’intervention : admis sans lien (201)', async () => {
      const d = await dossier('null autre origine');
      const intervention = await o.intervention(d.financeurClient);
      const r = await b.appeler('post', '/factures', { ...corpsFacture(d.financeurClient), origine: 'INTERVENTION', interventionId: intervention.id, motifHorsAffaire: undefined, locationFinanceeId: null });
      assert.equal(r.status, 201, `${r.status} ${JSON.stringify(r.body)}`);
      assert.equal(await lienEnBase(r.body.id), null);
    });
  });
}
