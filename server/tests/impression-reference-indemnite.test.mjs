// Lot FE-2c-1b : impression de la référence du bon de commande et de l'indemnité forfaitaire pour frais de recouvrement au PDF
// des factures et des avoirs (cadrage FE-2c-1b v2 du 13-12-2026, périmètre 2 et critères métier observables).
//
// Réponse et choix appliqués :
//  - « QF-1: A » de Nelson du 13-12-2026 (option A : « les deux, quand elles sont remplies ; l'indemnité, sauf sur la facture
//    d'un particulier ») ;
//  - indemnité : le texte de la version des mentions légales figée sur la pièce, tel quel, sous le libellé de l'écran des
//    mentions, dans le bloc des mentions, en dernier, après « Pénalités » et « Escompte » (MC-20) ; rien quand la copie
//    `clientTypeClient` vaut PARTICULIER ; une copie nulle (pièce émise avant FE-2a-2) vaut professionnel (MC-17) ; un avoir
//    l'imprime comme une facture, sauf pour un particulier (MC-14) ;
//  - référence : « Référence du bon de commande : … » (libellé de la norme, MC-11) pour tout client, en tête du groupe « période,
//    date de la prestation, lieu des travaux » (MC-15) ; un avoir l'imprime aussi ;
//  - le PDF lit les copies figées : la fiche du client changée après l'émission ne change rien (le type lu est celui de la
//    copie) ; aucune pièce émise ne change de contenu stocké.
// Tous ces choix sont des choix par défaut, à confirmer.
//
// Texte du PDF extrait par l'aide existante (texteDuPdf, espaces regroupées). Les factures d'un particulier reçoivent leur date
// de la prestation par PATCH …/brouillon avant l'émission (« Qf-4: A », « QB-1: B »). Fichier propre au lot, avec sa base
// jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { TEXTES, banc } from './aides/facture-echeance.mjs';
import { LIBELLE_INDEMNITE, LIEU_DES_TRAVAUX, ligneIndemnite, ligneReference, outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'Lot FE-2c-1b : référence du bon de commande et indemnité forfaitaire au PDF des factures et des avoirs (QF-1 A)';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2c1b_impression');
    const o = outilsFe2c(b);
    // Version des mentions légales du fichier : des textes qui ne contiennent pas le libellé de l'indemnité, pour qu'une ligne
    // absente se prouve par l'absence du libellé comme du texte.
    const TEXTES_VERSION = {
      mentions: 'TEST mentions FE-2c-1b', cgv: 'TEST CGV FE-2c-1b', penalites: 'TEST pénalités FE-2c-1b', escompte: 'TEST escompte FE-2c-1b',
      indemniteForfaitaire: 'TEST texte de l’indemnité FE-2c-1b',
    };
    const INDEMNITE = ligneIndemnite(TEXTES_VERSION.indemniteForfaitaire);
    const PENALITES = `Pénalités : ${TEXTES_VERSION.penalites}`;
    const ESCOMPTE = TEXTES.escompte(TEXTES_VERSION.escompte);
    const PERIODE = TEXTES.periodeCouverte('01-03-2025', '31-03-2025');
    const DATE = TEXTES.datePrestation('15-03-2025');
    const PARTIEL = [{ ordre: 0, designation: 'TEST Reprise FE-2c-1b', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }];
    let version;
    const c = {};
    before(async () => {
      version = await b.ok(b.appeler('post', '/mentions-legales', TEXTES_VERSION), 201);
      await b.republier(version);
      c.pro = (await o.client({ libelle: 'professionnel impression', sites: [o.SITE_FACTURATION] })).client;
      const part = await o.client({ particulier: true, libelle: 'particulier impression', sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_BE] });
      c.part = part.client;
      [, c.partBe] = part.sites;
    });

    // Facture émise : intervention (sur le site de travaux d'un particulier, qui imprime le lieu), en-tête saisi par
    // PATCH …/brouillon (référence, période, date) avant l'émission.
    let rang = 0;
    const emise = async (client, { reference = `BC-QF1-${(rang += 1)}`, periode = true } = {}) => {
      const intervention = await o.intervention(client, { siteId: client.id === c.part.id ? c.partBe.id : null });
      const f = await o.brouillon({ client, affaire: { origine: 'INTERVENTION', id: intervention.id } });
      await b.ok(o.patch(f.id, { ...(reference ? { referenceAchat: reference } : {}), ...(periode ? { periodeDebut: '01-03-2025', periodeFin: '31-03-2025' } : {}), datePrestation: '15-03-2025' }));
      const res = await o.emise(f.id);
      assert.equal(res.mentionsLegalesVersion?.version, version.version, 'témoin : émise sous la version du fichier');
      return { id: f.id, reference };
    };
    const occurrences = (texte, morceau) => texte.split(morceau).length - 1;
    const position = (texte, morceau, quoi) => {
      const i = texte.indexOf(morceau);
      assert.ok(i >= 0, `${quoi} : « ${morceau} » absent de ${texte}`);
      assert.equal(occurrences(texte, morceau), 1, `${quoi} : « ${morceau} » imprimé une fois`);
      return i;
    };
    // Les deux lignes et leur place : la référence après les totaux, avant la période, la date, le lieu et le bloc des mentions
    // (MC-15) ; l'indemnité dans le bloc des mentions, après « Pénalités » et « Escompte » (MC-20).
    const avecLesDeux = (texte, reference, quoi, { lieu = false } = {}) => {
      const ref = position(texte, ligneReference(reference), `${quoi}, référence`);
      assert.ok(ref > position(texte, 'Total TTC', `${quoi}, totaux`), `${quoi} : la référence suit les totaux`);
      assert.ok(ref < position(texte, PERIODE, `${quoi}, période`), `${quoi} : la référence précède la période`);
      assert.ok(ref < position(texte, DATE, `${quoi}, date`), `${quoi} : la référence précède la date de la prestation`);
      if (lieu) assert.ok(ref < position(texte, LIEU_DES_TRAVAUX, `${quoi}, lieu`), `${quoi} : la référence précède le lieu des travaux`);
      const blocMentions = position(texte, `Mentions légales et CGV — version ${version.version}`, `${quoi}, bloc des mentions`);
      assert.ok(ref < blocMentions, `${quoi} : la référence précède le bloc des mentions`);
      const indemnite = position(texte, INDEMNITE, `${quoi}, indemnité`);
      assert.ok(indemnite > position(texte, PENALITES, `${quoi}, pénalités`), `${quoi} : l’indemnité suit les pénalités`);
      assert.ok(indemnite > position(texte, ESCOMPTE, `${quoi}, escompte`), `${quoi} : l’indemnité suit l’escompte`);
      assert.equal(occurrences(texte, LIBELLE_INDEMNITE), 1, `${quoi} : libellé de l’indemnité imprimé une fois`);
    };
    // La référence seule (particulier) : aucun libellé ni texte de l'indemnité ; le bloc des mentions est bien imprimé.
    const referenceSeule = (texte, reference, quoi) => {
      const ref = position(texte, ligneReference(reference), `${quoi}, référence`);
      assert.ok(ref < position(texte, DATE, `${quoi}, date`), `${quoi} : la référence précède la date de la prestation`);
      assert.ok(ref < position(texte, LIEU_DES_TRAVAUX, `${quoi}, lieu`), `${quoi} : la référence précède le lieu des travaux`);
      position(texte, ESCOMPTE, `${quoi}, témoin : bloc des mentions imprimé`);
      assert.ok(!texte.includes(LIBELLE_INDEMNITE), `${quoi} : aucun libellé de l’indemnité`);
      assert.ok(!texte.includes(TEXTES_VERSION.indemniteForfaitaire), `${quoi} : aucun texte de l’indemnité`);
    };
    const copieType = async (id) => (await b.sql.query('SELECT "clientTypeClient" FROM "Facture" WHERE "id" = $1', [id])).rows[0].clientTypeClient;
    // Copie du type effacée en mode réplica (déclencheur de figement coupé), comme une pièce émise avant FE-2a-2.
    const copieNulle = async (id) => {
      await o.sqlReplica([['UPDATE "Facture" SET "clientTypeClient" = NULL WHERE "id" = $1', [id]]]);
      assert.equal(await copieType(id), null, 'témoin : copie du type nulle');
    };

    // Critère : « Le PDF d'une facture émise pour un client professionnel, avec une indemnité remplie et une référence saisie,
    // imprime les deux lignes ». Écarte : l'impression d'avant le lot (ni l'une ni l'autre), la référence dans l'en-tête du
    // document ou après la période, l'indemnité avant l'escompte ou hors du bloc des mentions, un libellé autre que ceux de
    // MC-11 et de MC-20, une ligne imprimée deux fois.
    test('professionnel : la référence en tête du groupe période et date (MC-15), l’indemnité en dernier après « Pénalités » et « Escompte » (MC-20)', async () => {
      const f = await emise(c.pro);
      assert.equal(await copieType(f.id), 'B2B_FRANCE', 'témoin : copie du type d’un professionnel');
      avecLesDeux(await b.pdf(f.id), f.reference, 'facture d’un professionnel');
    });

    // Critère : « pour un particulier, la référence seule » (QF-1 A : l'indemnité, « sauf sur la facture d'un particulier » ; la
    // référence, pour tout client). Écarte : l'indemnité imprimée pour tout client, la référence réservée aux professionnels.
    test('particulier : la référence seule, en tête du groupe date et lieu des travaux ; aucune indemnité', async () => {
      const f = await emise(c.part);
      assert.equal(await copieType(f.id), 'PARTICULIER', 'témoin : copie du type d’un particulier');
      referenceSeule(await b.pdf(f.id), f.reference, 'facture d’un particulier');
    });

    // MC-17 : une copie nulle vaut professionnel, l'indemnité s'imprime ; la facture d'un client aujourd'hui particulier, sa copie
    // effacée en SQL (aucune route ne pose une copie nulle), le montre : la fiche n'est pas relue. Écarte : une copie nulle lue
    // comme un particulier, le type relu sur la fiche du client.
    test('copie du type nulle (pièce émise avant FE-2a-2, posée en SQL) : la référence et l’indemnité (MC-17), même pour un client aujourd’hui particulier', async () => {
      const f = await emise(c.part);
      referenceSeule(await b.pdf(f.id), f.reference, 'témoin : avant l’effacement de la copie');
      await copieNulle(f.id);
      const texte = await b.pdf(f.id);
      avecLesDeux(texte, f.reference, 'copie nulle');
      assert.ok(!texte.includes(LIEU_DES_TRAVAUX), 'copie nulle : pas de lieu des travaux, réservé à la copie PARTICULIER (MC-7, inchangé)');
    });

    // Le PDF lit la copie figée du type, et non la fiche : un particulier devenu professionnel sur sa fiche après l'émission
    // garde sa facture sans indemnité ; un professionnel devenu particulier garde la sienne avec. Écarte le type relu sur la fiche.
    test('le type imprimé est celui de la copie figée : la fiche du client changée après l’émission ne change pas le PDF', async () => {
      const { client: part } = await o.client({ particulier: true, libelle: 'particulier devenu professionnel', sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_BE] });
      const intervention = await o.intervention(part);
      const fp = await o.brouillon({ client: part, affaire: { origine: 'INTERVENTION', id: intervention.id } });
      await b.ok(o.patch(fp.id, { referenceAchat: 'BC-FICHE-1', datePrestation: '15-03-2025' }));
      await o.emise(fp.id);
      let devenu;
      for (let essai = 1; ; essai += 1) {
        const res = await b.appeler('put', `/clients/${part.id}`, { typeClient: 'B2B_FRANCE', siren: b.sirenLibre() });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 200, JSON.stringify(res.body));
        devenu = res.body;
        break;
      }
      assert.equal(devenu.typeClient, 'B2B_FRANCE', 'témoin : la fiche est devenue professionnelle');
      const textePart = await b.pdf(fp.id);
      assert.ok(textePart.includes(ligneReference('BC-FICHE-1')), 'référence imprimée');
      assert.ok(!textePart.includes(LIBELLE_INDEMNITE), 'copie PARTICULIER : aucune indemnité malgré la fiche professionnelle');
      const { client: pro } = await o.client({ libelle: 'professionnel devenu particulier', sites: [o.SITE_FACTURATION] });
      const fpro = await emise(pro);
      const devenuPart = await b.ok(b.appeler('put', `/clients/${pro.id}`, { typeClient: 'PARTICULIER', siren: '' }));
      assert.equal(devenuPart.typeClient, 'PARTICULIER', 'témoin : la fiche est devenue particulière');
      avecLesDeux(await b.pdf(fpro.id), fpro.reference, 'copie B2B_FRANCE, fiche devenue particulière');
    });

    // Critère : « un avoir de chacune fait de même » (MC-14 pour l'indemnité ; la référence recopiée par l'avoir s'imprime aussi).
    // Avoirs partiel et total d'une facture d'un professionnel (les deux lignes), d'un particulier (la référence seule) et d'une
    // facture à la copie nulle (les deux, la copie nulle recopiée). Écarte : un avoir sans les lignes de sa facture, une
    // indemnité imprimée sur l'avoir d'un particulier, une copie nulle de l'avoir lue comme un particulier.
    test('avoirs partiel et total : mêmes lignes que leur facture — professionnel les deux, particulier la référence seule, copie nulle les deux (MC-14, MC-17)', async () => {
      const cas = [
        ['professionnel', c.pro, false, avecLesDeux],
        ['particulier', c.part, false, referenceSeule],
        ['copie nulle', c.part, true, avecLesDeux],
      ];
      for (const [quoi, client, nulle, attendu] of cas) {
        for (const [genre, creer] of [['avoir partiel', (id) => o.avoirPartiel(id, PARTIEL)], ['avoir total', (id) => o.avoirTotal(id)]]) {
          const f = await emise(client);
          if (nulle) await copieNulle(f.id);
          const avoir = await creer(f.id);
          assert.equal(await copieType(avoir.id), await copieType(f.id), `${quoi}, ${genre} : copie du type recopiée`);
          assert.equal((await o.enTete(avoir.id)).referenceAchat, f.reference, `${quoi}, ${genre} : référence recopiée`);
          attendu(await b.pdf(avoir.id), f.reference, `${quoi}, ${genre}`);
        }
      }
    });

    // QF-1 A : « quand elles sont remplies ». Indemnité absente (version d'avant le lot, écrite en base) ou vide (chaîne vide,
    // écrite en base : aucune contrainte ne l'interdit) : aucune ligne, ni libellé seul ; référence absente : aucune ligne. Les
    // avoirs de même. La version du fichier est republiée à la fin. Écarte un libellé imprimé sans texte, « null » ou une ligne
    // vide imprimés.
    test('indemnité absente ou vide sur la version figée, référence absente : aucune ligne, sur la facture comme sur ses avoirs', async () => {
      try {
        for (const [quoi, indemniteForfaitaire] of [['indemnité absente', null], ['indemnité vide', '']]) {
          const derniere = await b.prisma.mentionsLegalesVersion.aggregate({ _max: { version: true } });
          const v = await b.prisma.mentionsLegalesVersion.create({ data: {
            version: (derniere._max.version || 0) + 1, mentions: `TEST mentions ${quoi}`, cgv: `TEST CGV ${quoi}`, penalites: `TEST pénalités ${quoi}`, escompte: `TEST escompte ${quoi}`, indemniteForfaitaire,
          } });
          await b.republier(v);
          const intervention = await o.intervention(c.pro);
          const f = await o.brouillon({ client: c.pro, affaire: { origine: 'INTERVENTION', id: intervention.id } });
          await b.ok(o.patch(f.id, { referenceAchat: `BC-${quoi === 'indemnité vide' ? 'VIDE' : 'ABSENTE'}` }));
          const res = await o.emise(f.id);
          assert.deepEqual([res.mentionsLegalesVersion?.version, res.mentionsLegalesVersion?.indemniteForfaitaire], [v.version, indemniteForfaitaire], `${quoi} : témoin de la version figée`);
          const partiel = await o.avoirPartiel(f.id, PARTIEL);
          for (const [piece, id] of [['facture', f.id], ['avoir partiel', partiel.id]]) {
            const texte = await b.pdf(id);
            assert.ok(texte.includes(`TEST escompte ${quoi}`), `${quoi}, ${piece} : témoin, bloc des mentions imprimé`);
            assert.ok(!texte.includes(LIBELLE_INDEMNITE), `${quoi}, ${piece} : aucune ligne de l’indemnité`);
            assert.ok(texte.includes(ligneReference(`BC-${quoi === 'indemnité vide' ? 'VIDE' : 'ABSENTE'}`)), `${quoi}, ${piece} : la référence reste imprimée`);
          }
        }
      } finally {
        await b.republier(version);
      }
      const sansReference = await emise(c.pro, { reference: null, periode: false });
      const total = await o.avoirTotal(sansReference.id);
      for (const [piece, id] of [['facture', sansReference.id], ['avoir total', total.id]]) {
        const texte = await b.pdf(id);
        assert.ok(!texte.includes('Référence du bon de commande'), `référence absente, ${piece} : aucune ligne`);
        assert.ok(texte.includes(INDEMNITE), `référence absente, ${piece} : l’indemnité reste imprimée`);
        assert.ok(texte.includes(DATE), `référence absente, ${piece} : témoin, date imprimée`);
      }
    });
  });
}
