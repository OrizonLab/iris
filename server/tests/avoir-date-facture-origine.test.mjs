// Correctif NC-A : date de la facture d'origine sur le PDF d'un avoir (cadrage v2 du correctif, § Périmètre 1 à 4 ; contrôle de
// cohérence de mode 1, T1 à T3).
//
// Règles appliquées :
//  - NC-A (avis de l'expert-comptable sur #821, reportée à #809) : un avoir cite le « numéro et date de la facture » d'origine
//    (BOI-TVA-DECLA-30-20-20-20 § 220, règle légale gardée dans le code). Le PDF d'un avoir imprime la ligne
//    « Facture d’origine : <numéro> du <JJ-MM-AAAA> », la date étant la date d'émission (`dateEmission`) figée de la facture
//    d'origine, au format de `formatDateFacture` (cadrage v2, § Périmètre 1) ;
//  - la date n'est lue que pour le PDF (`lireFacturePdf`) : `factureInclude` et les réponses de l'API ne changent pas, et
//    `factureOrigine` d'un avoir garde les seules clés `id` et `numero` (§ Périmètre 2 ; T3) ;
//  - accord pour un avoir (#540 N4, #661 N5, N8 de #821 ; micro-arbitrage d'affichage, choix par défaut, à confirmer) :
//    « Émis le <date> » pour un avoir, « Émise le <date> » pour une facture ; titre du document « Avoir <numéro> » pour un
//    avoir, « Facture <numéro> » pour une facture (§ Périmètre 3).
//
// Témoins des lectures écartées (T1) : la chronologie des factures est commune à toute la base (`derniereDateFactureNumerotee`,
// sur les seules pièces de type FACTURE). Ce fichier a donc sa propre base, où les factures d'origine sont émises les premières,
// datées de J-3 (J : jour de la société), avec une échéance à J+27. Elles sont émises sous une horloge figée à J-1, 11 h UTC
// (`mock.timers`, `Date` seulement, ni les minuteries ni la base ; l'horloge ne part jamais dans le futur, où la session de
// secours serait expirée : modèle prefixes-numerotation.test.mjs), si bien que leur `emisLe` tombe à J-1, à Paris comme en UTC.
// Les avoirs sont créés ensuite, à l'heure réelle : ils sont datés de J. Le test témoin vérifie, en relisant la base, que la date
// de la facture d'origine (J-3), le jour de son `emisLe` (J-1, le même à Paris et en UTC), la date de l'avoir (J) et l'échéance
// d'origine (J+27) sont deux à deux distincts, et que le jour de création des pièces (J) se distingue de la date de la facture
// d'origine ; sans quoi les attendus des PDF ne départageraient pas les lectures suivantes :
//  - la date de l'avoir (J) à la place de celle de la facture d'origine ;
//  - le jour de l'`emisLe` de la facture d'origine (J-1) ;
//  - l'échéance de la facture d'origine (J+27) ;
//  - le jour de création des pièces (`createdAt`, J) ;
//  - le numéro seul, sans date (code de main avant le correctif).
//
// Le banc commun des factures d'échéance (aides/facture-echeance.mjs) fournit la base jetable propre au fichier (« test » comme
// mot, suffixe tiré au hasard, migrée puis supprimée), l'application montée en mémoire, les comptes de chaque type, la société,
// le paramétrage comptable, les mentions légales et le client. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP
// n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe, mock } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { REFUS, ROUTES, banc, fr, jourSociete, randomUUID } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Correctif NC-A : date de la facture d’origine sur le PDF d’un avoir, « Émis le » et titre « Avoir » (cadrage v2)';

// Jour AAAA-MM-JJ décalé d'un nombre de jours.
const decaler = (jourIso, jours) => new Date(Date.parse(`${jourIso}T00:00:00.000Z`) + jours * 86_400_000).toISOString().slice(0, 10);
// Libellés attendus, apostrophe typographique comprise.
const ligneOrigine = (numero, jourIso) => `Facture d’origine : ${numero} du ${fr(jourIso)}`;
// Depuis le lot « PDF des factures et des avoirs » (RC-10, réponse « a » de Nelson du 13-12-2026) : l'avoir imprime « Émis le
// <date> » seul, sans « · Échéance : <date> » (sa date d'échéance reste en base) ; la facture garde son échéance.
const ligneEmisAvoir = (emission) => `Émis le ${fr(emission)}`;
const ligneEmiseFacture = (emission, echeance) => `Émise le ${fr(emission)} · Échéance : ${fr(echeance)}`;

// Replis de la ligne de la facture d'origine, inatteignables par l'API (un avoir a toujours une facture d'origine, émise,
// numérotée et datée : contrainte CHECK, `onDelete: Restrict`, déclencheurs des pièces émises), éprouvés sur la fonction de rendu
// compilée, appelée directement, sans base ; la pièce passée a la forme que lui donne `rendreFichierFacturePdf` :
//  - référence absente (cadrage v2, § Périmètre 1 : « Si la référence est indisponible, la ligne garde son repli actuel,
//    « référence indisponible », sans date ») : « Facture d’origine : référence indisponible », sans date ni « (date
//    indisponible) », que la facture d'origine manque ou qu'elle n'ait pas de numéro ;
//  - numéro présent, date absente (suite du point 2 du compte rendu des tests, choix de Claude Code : le cas n'est plus tu) :
//    « Facture d’origine : <numéro> (date indisponible) », une seule fois. Lectures écartées : le numéro seul (le document se
//    tairait sur la date, ligne non conforme), « référence indisponible » (le numéro connu serait perdu), une date inventée
//    (« du <JJ-MM-AAAA> », par exemple celle de l'avoir).
describe('Correctif NC-A : replis de la ligne de la facture d’origine du PDF d’un avoir (rendu appelé directement, sans base)', () => {
  test('référence absente : « Facture d’origine : référence indisponible », sans date ; numéro sans date : « Facture d’origine : <numéro> (date indisponible) » ; « Émis le » et titre « Avoir <numéro> »', async () => {
    const { rendreDocumentFacturePdf } = await import('../dist/src/domaines/factures/pdf.js');
    const jourAvoir = new Date('2026-12-10T00:00:00.000Z');
    const DATE_IMPRIMEE = /\bdu \d{2}-\d{2}-\d{4}\b/u;
    const cas = [
      ['facture d’origine absente', null, 'Facture d’origine : référence indisponible'],
      ['facture d’origine sans numéro, datée', { id: 'TEST-ORIGINE-NCA', dateEmission: new Date('2026-12-07T00:00:00.000Z') }, 'Facture d’origine : référence indisponible'],
      ['numéro sans date d’émission', { id: 'TEST-ORIGINE-NCA', numero: 'TEST-F-NCA-0001' }, 'Facture d’origine : TEST-F-NCA-0001 (date indisponible)'],
      ['numéro avec une date d’émission nulle', { id: 'TEST-ORIGINE-NCA', numero: 'TEST-F-NCA-0001', dateEmission: null }, 'Facture d’origine : TEST-F-NCA-0001 (date indisponible)'],
    ];
    for (const [quoi, factureOrigine, attendue] of cas) {
      const octets = await rendreDocumentFacturePdf({
        type: 'AVOIR', numero: 'TEST-A-NCA-0001', statut: 'EMISE', dateEmission: jourAvoir, dateEcheance: jourAvoir, factureOrigine,
        identiteEmetteur: null, mentionsLegalesVersion: { version: 1, mentions: 'TEST mentions NC-A', cgv: 'TEST CGV NC-A', penalites: 'TEST pénalités NC-A', escompte: null },
        clientRaisonSociale: 'TEST Client NC-A', clientAdresse: '1 rue du Repli\n14000 Caen',
        lignes: [{ designation: 'TEST Ligne du repli', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, totalHt: 10, totalTtc: 12, echeanceFacturee: null }],
        ventilationTva: [{ tauxTva: 20, totalHt: 10, totalTva: 2, totalTtc: 12 }], totalHt: 10, totalTva: 2, totalTtc: 12,
      });
      const lecteur = new PDFParse({ data: new Uint8Array(octets) });
      try {
        const lignes = (await lecteur.getText()).text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
        const { info } = await lecteur.getInfo();
        const texte = lignes.join('\n');
        const enTete = lignes.indexOf('AVOIR TEST-A-NCA-0001');
        assert.ok(enTete >= 0, `${quoi}\n${texte}`);
        assert.deepEqual(lignes.slice(enTete + 1, enTete + 3), ['Émis le 10-12-2026', attendue], `${quoi} : sous le titre\n${texte}`);
        // RC-10 a : aucune échéance imprimée sur un avoir, bien que la pièce rendue en porte une.
        assert.deepEqual(lignes.filter((l) => /Échéance :/u.test(l)), [], `${quoi} : aucune « Échéance : » sur un avoir (RC-10 a)\n${texte}`);
        assert.deepEqual(lignes.filter((l) => l.startsWith('Facture d’origine') || /Émise le/u.test(l)), [attendue], `${quoi} : une seule ligne de la facture d’origine, sans « Émise le »\n${texte}`);
        // Aucune date imprimée pour la facture d'origine, et un seul des deux replis.
        assert.deepEqual(lignes.filter((l) => DATE_IMPRIMEE.test(l)), [], `${quoi} : aucune date « du <JJ-MM-AAAA> »\n${texte}`);
        const replis = ['référence indisponible', '(date indisponible)'].filter((repli) => texte.includes(repli));
        assert.deepEqual(replis, [attendue.endsWith('(date indisponible)') ? '(date indisponible)' : 'référence indisponible'], `${quoi} : un seul repli\n${texte}`);
        assert.equal(info?.Title, 'Avoir TEST-A-NCA-0001', `${quoi} : titre du document`);
      } finally { await lecteur.destroy(); }
    }
  });
});

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('nca');
    // Jours (AAAA-MM-JJ) relatifs au jour de la société, posés avant les pièces.
    const j = {};
    // Pièces : factures d'origine (F1 à F4), avoirs (A1 à A4), réponses de leur création.
    const p = {};

    // --- Aides propres au fichier ---
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: instant });
      try { return await corps(); } finally { mock.timers.reset(); }
    };
    const brouillonHorsAffaire = (motif, lignes, auth = b.par('SA')) => b.ok(b.appeler('post', '/factures', {
      clientId: b.client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST NC-A ${motif} ${b.suffixe()}`,
      dateEmission: fr(j.origine), dateEcheance: fr(j.echeanceOrigine), lignes,
    }, auth), 201);
    const ligneFacture = (designation, prixUnitaireHt) => ({ designation: `TEST NC-A ${designation}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt, tauxTva: 20 });
    // PDF d'une pièce, lu sans écriture (empreinte de toute la base inchangée) : lignes du texte (espaces regroupées, sans les
    // séparateurs de page) et titre du document (métadonnée Title).
    const lirePdf = async (id, quoi, auth = b.par('SA')) => {
      const octets = await b.sansEcriture(() => b.appeler('get', ROUTES.pdf(id), undefined, auth), 200, `PDF ${quoi}`);
      const lecteur = new PDFParse({ data: new Uint8Array(octets) });
      try {
        const { text } = await lecteur.getText();
        const { info } = await lecteur.getInfo();
        const lignes = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !/^-- \d+ of \d+ --$/.test(l));
        return { lignes, titre: info?.Title, texte: lignes.join('\n') };
      } finally { await lecteur.destroy(); }
    };
    // Le PDF d'un avoir : titre « AVOIR <numéro> » en tête, « Émis le » avec sa seule date (RC-10 a), puis la seule ligne
    // « Facture d’origine : <numéro> du <JJ-MM-AAAA> », entière, avec la date d'émission de la facture d'origine relue en base ;
    // aucune ligne « Émise le » ; titre du document « Avoir <numéro> ».
    const verifierPdfAvoir = async (avoirId, origineId, quoi, auth = b.par('SA')) => {
      const avoir = await b.facture(avoirId);
      const origine = await b.facture(origineId);
      assert.deepEqual([avoir.type, avoir.factureOrigineId, origine.type, origine.dateEmission], ['AVOIR', origineId, 'FACTURE', j.origine], `${quoi} : pièces en base`);
      const pdf = await lirePdf(avoirId, quoi, auth);
      const attendue = ligneOrigine(origine.numero, origine.dateEmission);
      const enTete = pdf.lignes.indexOf(`AVOIR ${avoir.numero}`);
      assert.ok(enTete >= 0, `${quoi} : titre « AVOIR ${avoir.numero} » absent\n${pdf.texte}`);
      assert.deepEqual(pdf.lignes.slice(enTete + 1, enTete + 3), [ligneEmisAvoir(avoir.dateEmission), attendue], `${quoi} : « Émis le … », puis la facture d’origine, sous le titre\n${pdf.texte}`);
      // RC-10 a : l'échéance de l'avoir, en base, n'est imprimée nulle part (l'adresse du client de ce banc contient « Échéances »).
      assert.ok(avoir.dateEcheance, `${quoi} : l’avoir garde sa date d’échéance en base`);
      assert.deepEqual(pdf.lignes.filter((l) => /Échéance :/u.test(l)), [], `${quoi} : aucune « Échéance : » sur un avoir (RC-10 a)\n${pdf.texte}`);
      assert.deepEqual(pdf.lignes.filter((l) => l.startsWith('Facture d’origine')), [attendue], `${quoi} : une seule ligne « Facture d’origine », entière\n${pdf.texte}`);
      assert.deepEqual(pdf.lignes.filter((l) => /Émise le/u.test(l)), [], `${quoi} : aucune ligne « Émise le » sur un avoir\n${pdf.texte}`);
      assert.equal(pdf.titre, `Avoir ${avoir.numero}`, `${quoi} : titre du document`);
      return { pdf, avoir, origine, attendue };
    };

    before(async () => {
      j.jour = b.jour;
      j.origine = decaler(j.jour, -3);
      j.echeanceOrigine = decaler(j.jour, 27);
      j.emisLe = decaler(j.jour, -1);
      // J-1 à 11 h UTC, 12 h à Paris : le même jour dans les deux fuseaux, toujours dans le passé.
      j.instantEmission = Date.parse(`${j.emisLe}T11:00:00.000Z`);
      assert.ok(j.instantEmission < Date.now(), 'l’horloge figée est dans le passé');

      // Brouillons à l'heure réelle, datés de J-3, échéance J+27 : F1 (avoir partiel de l'administration), F2 (annulée par son avoir
      // total), F3 (facture d'échéance d'un contrat récurrent, annulée par son avoir total), F4 (de l'assistante technique, avoir
      // partiel par elle).
      p.F1 = await brouillonHorsAffaire('avoir partiel', [ligneFacture('Prestation à créditer en partie', 100)]);
      p.F2 = await brouillonHorsAffaire('avoir total', [ligneFacture('Prestation annulée', 80)]);
      p.contrat = await b.creerContrat({ lignes: [b.ligne({ designation: 'TEST NC-A Abonnement', prixUnitaireHt: '100' })] });
      p.F3 = await b.facturer(p.contrat.id, '2025-04-01', { dateEmission: fr(j.origine), dateEcheance: fr(j.echeanceOrigine) });
      p.F4 = await brouillonHorsAffaire('facture de l’assistante technique', [ligneFacture('Prestation du poste', 60)], b.par('AT'));

      // Émissions sous l'horloge figée à J-1 : les factures d'origine sont les premières factures numérotées de la base.
      await sousHorloge(j.instantEmission, async () => {
        for (const cle of ['F1', 'F2', 'F3']) p[cle] = await b.emise(p[cle].id);
        p.F4 = await b.emise(p.F4.id, b.par('AT'));
      });

      // Avoirs, à l'heure réelle : datés du jour de la société.
      p.cleA1 = randomUUID();
      p.lignesA1 = [{ ordre: 0, ...ligneFacture('Geste commercial', 40) }];
      p.reponseA1 = await b.ok(b.appeler('post', `/factures/${p.F1.id}/avoirs`, { lignes: p.lignesA1, cleEnvoi: p.cleA1 }), 201);
      p.A1 = p.reponseA1;
      p.reponseAnnulationF2 = await b.ok(b.avoirTotal(p.F2.id));
      p.A2 = p.reponseAnnulationF2.avoir;
      p.reponseAnnulationF3 = await b.ok(b.avoirTotal(p.F3.id));
      p.A3 = p.reponseAnnulationF3.avoir;
      p.reponseA4 = await b.ok(b.avoirPartiel(p.F4.id, [{ ordre: 0, ...ligneFacture('Reprise du poste', 10) }], b.par('AT')), 201);
      p.A4 = p.reponseA4;
      p.paires = [['avoir partiel de l’administration', p.A1, p.F1], ['avoir total (annulation)', p.A2, p.F2], ['avoir total d’une facture d’échéance', p.A3, p.F3], ['avoir partiel de l’assistante technique', p.A4, p.F4]];
    });

    // T1 : témoin. Pour chaque avoir, relus en base : la date d'émission de la facture d'origine (J-3), le jour de son `emisLe`
    // (J-1, le même à Paris et en UTC), la date de l'avoir (J) et l'échéance de la facture d'origine (J+27) sont deux à deux
    // distincts (six comparaisons, chacune pour le jour de l'`emisLe` à Paris et en UTC) ; le jour de création de la facture
    // d'origine (J) se distingue de sa date d'émission. Sans quoi un PDF qui imprimerait l'une à la place de l'autre passerait les
    // tests suivants. Audit des montants de #824, N5 : le jour de l'`emisLe` est aussi comparé à l'échéance d'origine.
    test('témoin : date de la facture d’origine (J-3), jour de son émission effective (J-1), date de l’avoir (J) et échéance d’origine (J+27), relus en base, deux à deux distincts', async () => {
      for (const [quoi, avoir, origine] of p.paires) {
        const o = await b.facture(origine.id);
        const a = await b.facture(avoir.id);
        const { emisLe, createdAt } = await b.prisma.facture.findUniqueOrThrow({ where: { id: origine.id }, select: { emisLe: true, createdAt: true } });
        assert.deepEqual([o.type, o.statut === 'EMISE' || o.statut === 'ANNULEE', a.type, a.statut, a.factureOrigineId], ['FACTURE', true, 'AVOIR', 'EMISE', origine.id], `${quoi} : pièces`);
        assert.deepEqual([o.dateEmission, o.dateEcheance], [j.origine, j.echeanceOrigine], `${quoi} : dates de la facture d’origine, telles qu’envoyées`);
        assert.equal(emisLe.getTime(), j.instantEmission, `${quoi} : émise sous l’horloge figée`);
        const dates = {
          origine: o.dateEmission, emisLeUtc: emisLe.toISOString().slice(0, 10), emisLeParis: jourSociete(emisLe),
          avoir: a.dateEmission, echeanceOrigine: o.dateEcheance, creationOrigine: jourSociete(createdAt),
        };
        assert.deepEqual([dates.emisLeUtc, dates.emisLeParis], [j.emisLe, j.emisLe], `${quoi} : jour de l’émission effective`);
        for (const autre of ['emisLeUtc', 'emisLeParis', 'avoir', 'echeanceOrigine', 'creationOrigine']) {
          assert.notEqual(dates.origine, dates[autre], `${quoi} : la date de la facture d’origine se distingue de ${autre} (${JSON.stringify(dates)})`);
        }
        for (const autre of ['emisLeUtc', 'emisLeParis', 'echeanceOrigine']) {
          assert.notEqual(dates.avoir, dates[autre], `${quoi} : la date de l’avoir se distingue de ${autre} (${JSON.stringify(dates)})`);
        }
        for (const emis of ['emisLeUtc', 'emisLeParis']) {
          assert.notEqual(dates[emis], dates.echeanceOrigine, `${quoi} : le jour de l’émission effective (${emis}) se distingue de l’échéance d’origine (${JSON.stringify(dates)})`);
        }
      }
    });

    // Cadrage v2, § Périmètre 1 et 3 ; T1 et T3. Avoir partiel et avoir total d'une facture hors affaire : la ligne entière
    // « Facture d’origine : <numéro> du <J-3> », juste sous « Émis le <J> » (sans échéance depuis RC-10 a). Lectures écartées : « du <J> »
    // (date de l'avoir, ou jour de création), « du <J-1> » (jour de l'`emisLe`), « du <J+27> » (échéance de la facture d'origine),
    // le numéro seul (code d'avant le correctif), une date en AAAA-MM-JJ ou JJ/MM/AAAA ; « Émise le » sur un avoir ; titre du
    // document « Facture <numéro> ».
    test('PDF d’un avoir partiel et d’un avoir total : ligne entière « Facture d’origine : <numéro> du <JJ-MM-AAAA> » à la date d’émission de la facture d’origine, « Émis le » et titre « Avoir <numéro> »', async () => {
      for (const [quoi, avoir, origine] of p.paires.slice(0, 2)) {
        const { pdf, origine: o } = await verifierPdfAvoir(avoir.id, origine.id, quoi);
        for (const ecarte of [j.jour, j.emisLe, j.echeanceOrigine]) {
          assert.ok(!pdf.lignes.includes(ligneOrigine(o.numero, ecarte)), `${quoi} : lecture écartée, « ${ligneOrigine(o.numero, ecarte)} »`);
        }
        assert.ok(!pdf.lignes.includes(`Facture d’origine : ${o.numero}`), `${quoi} : lecture écartée, le numéro seul`);
      }
    });

    // Cadrage v2, § Périmètre 3 : la facture garde « Émise le » et son titre « Facture <numéro> », émise comme annulée ; elle ne
    // porte ni « Émis le » ni ligne « Facture d’origine ».
    test('PDF de la facture d’origine, émise ou annulée : « Émise le <J-3> · Échéance : <J+27> », titre « Facture <numéro> », sans « Émis le » ni « Facture d’origine »', async () => {
      for (const [quoi, origine, statut] of [['facture émise créditée en partie', p.F1, 'EMISE'], ['facture annulée', p.F2, 'ANNULEE'], ['facture d’échéance annulée', p.F3, 'ANNULEE']]) {
        const o = await b.facture(origine.id);
        assert.equal(o.statut, statut, quoi);
        const pdf = await lirePdf(origine.id, quoi);
        const enTete = pdf.lignes.indexOf(`FACTURE ${o.numero}`);
        assert.ok(enTete >= 0, `${quoi} : titre « FACTURE ${o.numero} » absent\n${pdf.texte}`);
        assert.equal(pdf.lignes[enTete + 1], ligneEmiseFacture(j.origine, j.echeanceOrigine), `${quoi} : « Émise le … » sous le titre\n${pdf.texte}`);
        assert.deepEqual(pdf.lignes.filter((l) => /^Émis le |Facture d’origine/u.test(l)), [], `${quoi} : ni « Émis le » ni « Facture d’origine »\n${pdf.texte}`);
        assert.equal(pdf.titre, `Facture ${o.numero}`, `${quoi} : titre du document`);
      }
    });

    // Consigne 5 de la demande (cadrage v2, § Périmètre 4) : l'avoir total d'une facture d'échéance d'un contrat récurrent porte la
    // même mention, à la date de la facture d'échéance (J-3, et non la date prévue de l'échéance, 01-04-2025, ni le début de la
    // période facturée, lecture écartée).
    test('PDF de l’avoir total d’une facture d’échéance d’un contrat récurrent : même ligne entière, à la date d’émission de la facture d’échéance', async () => {
      const [quoi, avoir, origine] = p.paires[2];
      const o = await b.facture(origine.id);
      assert.deepEqual([o.origine, o.contratRecurrentId, o.echeanceDebut, o.statut], ['CONTRAT_RECURRENT', p.contrat.id, '2025-04-01', 'ANNULEE'], `${quoi} : facture d’échéance annulée`);
      const { pdf } = await verifierPdfAvoir(avoir.id, origine.id, quoi);
      assert.ok(!pdf.lignes.includes(ligneOrigine(o.numero, '2025-04-01')), `${quoi} : lecture écartée, date prévue de l’échéance`);
    });

    // Chaque type de compte qui lit le PDF d'un avoir (requireGestionFactures) : l'administration, et l'assistante technique sur les
    // pièces de son poste (AT-3, AT-4). Son avoir partiel porte la même ligne, lue par elle et par l'administration ; l'avoir d'une
    // facture de l'administration lui reste introuvable (404 exact, sans écriture) : la lecture de la date ne change pas le périmètre.
    test('assistante technique : son avoir partiel imprime la même ligne, lue par elle et par l’administration ; l’avoir d’une facture de l’administration lui reste introuvable (404), sans écriture', async () => {
      const [quoi, avoir, origine] = p.paires[3];
      const o = await b.facture(origine.id);
      assert.equal(o.creeParType, 'ASSISTANTE_TECHNIQUE', `${quoi} : facture de son poste`);
      const parElle = await verifierPdfAvoir(avoir.id, origine.id, `${quoi}, lu par elle`, b.par('AT'));
      const parAdministration = await verifierPdfAvoir(avoir.id, origine.id, `${quoi}, lu par l’administration`);
      assert.deepEqual(parElle.pdf.lignes, parAdministration.pdf.lignes, `${quoi} : le même document pour elle et pour l’administration`);
      for (const [cle, piece] of [['A1', p.A1], ['A2', p.A2]]) {
        const avant = await b.empreinte();
        const res = await b.appeler('get', ROUTES.pdf(piece.id), undefined, b.par('AT'));
        assert.equal(res.status, 404, `${cle} : ${res.status}`);
        assert.deepEqual(JSON.parse(res.body.toString('utf8')), { error: REFUS.factureIntrouvable }, `${cle} : refus exact`);
        assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], `${cle} : rien ne doit être écrit`);
      }
    });

    // Cadrage v2, § Périmètre 2, et T3 : la forme JSON des réponses qui rendent un avoir est inchangée. `factureOrigine` n'a que les
    // clés `id` et `numero` (lecture écartée : la date d'émission lue pour le PDF ajoutée à `factureInclude`) : liste des factures,
    // complète et paginée, pour l'administration et pour l'assistante technique ; réponse de l'annulation (son avoir total ; la
    // facture annulée, elle, sans facture d'origine) ; création d'un avoir partiel en 201, et son rejeu par la même clé d'envoi en
    // 200, sans écriture. Aucune route d'intégration (`/api/v1`) ne rend les factures.
    test('API : `factureOrigine` d’un avoir garde les seules clés `id` et `numero` (liste complète et paginée, annulation, avoir partiel en 201 et au rejeu en 200)', async () => {
      const attenduDe = (origine) => ({ id: origine.id, numero: origine.numero });
      const verifier = (avoirRendu, origine, quoi) => {
        assert.deepEqual(Object.keys(avoirRendu.factureOrigine ?? {}).sort(), ['id', 'numero'], `${quoi} : clés de factureOrigine`);
        assert.deepEqual(avoirRendu.factureOrigine, attenduDe(origine), `${quoi} : factureOrigine`);
      };
      // Liste complète et paginée.
      for (const [lecteur, auth, paires] of [['administration', b.par('SA'), p.paires], ['assistante technique', b.par('AT'), p.paires.slice(3)]]) {
        const complete = await b.ok(b.appeler('get', '/factures', undefined, auth));
        const paginee = await b.ok(b.appeler('get', '/factures?page=1&pageSize=100', undefined, auth));
        assert.ok(paginee.total <= 100, `${lecteur} : une seule page`);
        for (const [quoi, avoir, origine] of paires) {
          for (const [forme, liste] of [['liste complète', complete], ['liste paginée', paginee.items]]) {
            const rendu = liste.find((x) => x.id === avoir.id);
            assert.ok(rendu, `${lecteur}, ${forme} : ${quoi} absent`);
            verifier(rendu, origine, `${lecteur}, ${forme}, ${quoi}`);
          }
        }
        if (lecteur === 'assistante technique') {
          assert.ok(!complete.some((x) => [p.A1.id, p.A2.id, p.A3.id].includes(x.id)), 'assistante technique : les avoirs de l’administration hors de sa liste');
        }
      }
      // Annulation : l'avoir total rendu, et la facture annulée sans facture d'origine.
      for (const [quoi, reponse, origine] of [['annulation hors affaire', p.reponseAnnulationF2, p.F2], ['annulation d’une facture d’échéance', p.reponseAnnulationF3, p.F3]]) {
        assert.deepEqual([reponse.id, reponse.statut, reponse.factureOrigine], [origine.id, 'ANNULEE', null], `${quoi} : facture annulée`);
        verifier(reponse.avoir, origine, `${quoi}, avoir rendu`);
      }
      // Avoir partiel : 201, puis rejeu par la même clé d'envoi, 200, sans écriture.
      verifier(p.reponseA1, p.F1, 'avoir partiel, 201');
      verifier(p.reponseA4, p.F4, 'avoir partiel de l’assistante technique, 201');
      const avant = await b.empreinte();
      const rejeu = await b.appeler('post', `/factures/${p.F1.id}/avoirs`, { lignes: p.lignesA1, cleEnvoi: p.cleA1 });
      assert.equal(rejeu.status, 200, JSON.stringify(rejeu.body));
      assert.deepEqual([rejeu.body.id, rejeu.body.dejaEnregistre], [p.A1.id, true], 'rejeu : l’avoir déjà émis');
      verifier(rejeu.body, p.F1, 'avoir partiel, rejeu en 200');
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], 'rejeu : rien ne doit être écrit');
    });
  });
}
