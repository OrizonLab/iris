// Lot FE-2d-3c, RI-1/K : refus avant le numéro de toute facture qui porte une ligne K (livraison intracommunautaire) sans numéro
// de TVA intracommunautaire du client (BT-48), quel que soit le type de client (cadrage FE-2d-3c du 14-12-2026, section 3,
// point 3 ; critère 3 de la section 5 ; B1, B2 et N12 du contrôle de cohérence du cadrage).
//
// RI-1/K suit l'option recommandée « Oui, toute ligne K » de la carte posée à Nelson le 14-12-2026 (16:27:34 UTC), SANS RÉPONSE
// de Nelson à l'écriture de ce fichier : « Refuser toute livraison intracommunautaire (ligne K) sans numéro de TVA du client, quel
// que soit son type ? » ; texte de l'option : « Une facture avec une ligne K sans numéro de TVA du client est refusée avant le
// numéro, sans réglage, quel que soit le type de client (lot suivant, FE-2d-3c). » Source : avis de l'expert-comptable sur #896
// (BOI-TVA-DECLA-30-20-20-30 § 50, lu). B1 du contrôle du cadrage : RI-1/K est un commit à part, annulé si la réponse n'est pas
// « Oui » ; ce fichier le suit (supprimé avec lui), et aucun test de fe2d3c-pret-a-facturer.test.mjs n'en dépend.
// Décisions et règles reprises : RI-1 (carte du 14-12-2026, réponse « Refus toujours actif », 15:00:36 UTC, #896) : refus sans
// réglage, avoirs tolérés si leur facture d'origine le portait déjà ; pour une ligne AE, le type « B2B UE » reste exigé. B2 du
// contrôle du cadrage : un particulier avec une ligne K est refusé au texte de l'incohérence (Iris refuse tout numéro de TVA à un
// particulier), et son signal d'incohérence dit le refus (K seulement ; une ligne AE d'un particulier reste seulement signalée).
// Choix par défaut, à confirmer, éprouvés tels quels : textes du refus et du signal du particulier (code du lot).
//
// Ce sont des tests de documents figés (règle 2 de la méthode) : chaque refus est prouvé sans aucune écriture (empreinte de toute
// la base : séquence, pièce, lignes, copies, identité figée, écritures, journaux) ; chaque émission admise prend le numéro suivant,
// sans trou. Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc de aides/facture-echeance.mjs) ; sans
// TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot FE-2d-3c, RI-1/K : toute ligne K sans numéro de TVA du client, refus et signal (fonctions pures du serveur compilé)';
const TITRE = 'Lot FE-2d-3c, RI-1/K : une facture qui porte une ligne K sans numéro de TVA du client est refusée avant le numéro, quel que soit le type de client, réglage désactivé ou activé';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes (code du lot, choix par défaut, à confirmer ; apostrophe typographique)
// ---------------------------------------------------------------------------------------------------------------------------
const REFUS_RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre : renseignez-le sur la fiche client avant d’émettre.';
const REFUS_PARTICULIER_K = 'Catégorie de TVA incohérente : une ligne porte la catégorie « Livraison intracommunautaire (K) », dont l’exonération exige le numéro de TVA intracommunautaire du client ; un client particulier n’en a pas : vérifiez le cas de TVA à 0 % de cette ligne avant d’émettre.';
const SIGNAL_RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre ; l’émission sera refusée tant qu’il manque. À compléter : fiche du client.';
const SIGNAL_PARTICULIER = 'Catégorie de TVA incohérente : une ligne porte une autoliquidation, impossible pour un client particulier ; vérifiez le cas de TVA à 0 % de cette ligne.';
const SIGNAL_PARTICULIER_K = 'Catégorie de TVA incohérente : une ligne porte la catégorie « Livraison intracommunautaire (K) », dont l’exonération exige le numéro de TVA intracommunautaire du client ; un client particulier n’en a pas : l’émission sera refusée tant que le cas de TVA à 0 % de cette ligne n’est pas corrigé.';
const PREFIXE = 'Données manquantes pour la facture électronique : ';
const REFUSEE = ' (l’émission sera refusée)';
const PHRASE = 'L’émission sera refusée tant qu’elles demeurent (contrôle de la facture électronique avant le numéro activé).';
const PREFIXE_CONTROLE = 'Contrôle de la facture électronique : émission refusée';
const QUI = { CLIENT: 'fiche du client', BROUILLON: 'brouillon de la facture', AFFAIRE: 'site de l’intervention ou du contrat de maintenance' };
const BT48 = 'numéro de TVA intracommunautaire du client (BT-48)';
const BT72 = 'date de la prestation ou période (BT-72 ou BG-14)';
const BT80 = 'pays du lieu de livraison (BT-80)';
const signalFe = (donnees, qui) => `${PREFIXE}${donnees.join(' ; ')}. À compléter : ${qui.join(' ; ')}.`;
const reglage = (actif) => (actif ? 'Contrôle avant le numéro activé.' : 'Contrôle avant le numéro désactivé (écran Société).');
const detail = (actif, signales, refuses) => (signales === 0
  ? `${reglage(actif)} Aucun brouillon ne porte de signal de la facture électronique.`
  : `${reglage(actif)} ${signales} brouillon(s) portent un signal de la facture électronique, dont ${refuses} seront refusé(s) à l’émission tant que leur signal demeure ; le détail figure sur chaque brouillon.`);
const TYPES_NON_UE = ['B2B_FRANCE', 'ASSOCIATION', 'ENTITE_PUBLIQUE', 'B2B_HORS_UE'];

// ---------------------------------------------------------------------------------------------------------------------------
// Sources de pièce pour les fonctions pures (forme SourcePiece de modeleCanonique.ts ; modèle : controle-fe2d3b.test.mjs)
// ---------------------------------------------------------------------------------------------------------------------------
const VENDEUR = {
  raisonSociale: 'TEST Vendeur RI-1/K', nomCommercial: null, siret: '73282932000074', siren: '732829320', tvaIntra: 'FR44732829320',
  adresseReceptionStatuts: '732829320_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR',
};
const ACHETEUR = {
  raisonSociale: 'TEST Acheteur RI-1/K', typeClient: 'B2B_FRANCE', siren: '845845845', siret: '84584584500017', tvaIntra: null,
  adresseFacturationElectronique: '845845845_FACTURES', adresse: '3 rue des Contrôles', complementAdresse: null, codePostal: '75011', ville: 'Paris', codePays: 'FR',
};
const MENTIONS = { penalites: 'TEST pénalités RI-1/K', escompte: 'TEST pas d’escompte RI-1/K', indemniteForfaitaire: 'TEST indemnité RI-1/K' };
// Pièce d'une ligne de 50,00 € à 0 %, de catégorie `categorie`, livrée en Allemagne à la date de la prestation (BT-72, BT-80
// présents : seul BT-48 peut manquer), unité codée.
const source = (categorie, acheteur = {}, extra = {}) => ({
  type: 'FACTURE', numero: null, origine: 'HORS_AFFAIRE',
  dateEmission: '2026-12-14', dateEcheance: '2027-01-13', referenceAchat: null, categorieOperation: 'S', optionDebits: 'NON',
  datePrestation: '2026-12-10', periodeDebut: null, periodeFin: null, totalHt: 50, totalTva: 0, totalTtc: 50,
  vendeur: { ...VENDEUR }, acheteur: { ...ACHETEUR, ...acheteur },
  lieu: { adresse: '1 Hauptstraße', complementAdresse: null, codePostal: '10115', ville: 'Berlin', codePays: 'DE', texte: null },
  paiement: { moyen: null, iban: null, bic: null }, mentions: { ...MENTIONS }, factureOrigine: null,
  ventilation: [{ tauxTva: 0, totalHt: 50, totalTva: 0 }],
  lignes: [{ ordre: 0, designation: 'TEST Livraison RI-1/K', quantite: 1, prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, uniteCode: 'C62', tvaCategorie: categorie, tvaMotifCode: categorie === 'K' ? 'VATEX-EU-IC' : 'VATEX-EU-AE', tvaMotifTexte: null, echeance: null }],
  ...extra,
});
const sansSiren = { siren: null, siret: null, adresseFacturationElectronique: null };
const acheteurDe = (typeClient, extra = {}) => ({ typeClient, ...(['B2B_FRANCE', 'ENTITE_PUBLIQUE'].includes(typeClient) ? {} : sansSiren), ...extra });

describe(TITRE_PUR, () => {
  let mc; let cfe; let sig;
  before(async () => {
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    cfe = await import('../dist/src/domaines/factures/controleFactureElectronique.js');
    sig = await import('../dist/src/domaines/factures/signalFactureElectronique.js');
  });
  const emise = (s) => mc.modeleCanonique({ ...s, numero: 'F2026-0042' }, { brouillon: false });
  const brouillon = (s) => mc.modeleCanonique(s, { brouillon: true });

  // B2 du contrôle du cadrage : textes du refus et du signal d'un particulier avec une ligne K, mot pour mot ; ils renvoient au cas
  // de TVA de la ligne (et non à un numéro de TVA, qu'Iris refuse à un particulier), le signal dit le refus ; l'incohérence d'une
  // ligne AE garde son texte. Écarte RI-1 donné à un particulier, une apostrophe droite.
  test('textes : refus et signal d’un particulier avec une ligne K, qui renvoient au cas de TVA de la ligne ; incohérence d’une ligne AE inchangée', () => {
    assert.equal(cfe.REFUS_INCOHERENCE_PARTICULIER_K, REFUS_PARTICULIER_K);
    assert.equal(sig.SIGNAL_INCOHERENCE_PARTICULIER_K, SIGNAL_PARTICULIER_K);
    assert.equal(sig.SIGNAL_INCOHERENCE_PARTICULIER, SIGNAL_PARTICULIER);
    assert.equal(cfe.REFUS_RI1, REFUS_RI1);
    for (const texte of [REFUS_PARTICULIER_K, SIGNAL_PARTICULIER_K]) {
      assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
      assert.ok(!texte.includes('BT-48') && !texte.includes('fiche client'), `aucun renvoi au numéro de TVA : ${texte}`);
    }
  });

  // Section 3, point 3 : « ri1Manquant vrai pour toute pièce qui porte une ligne K sans BT-48, quel que soit le type de client ;
  // pour AE, le type « B2B UE » reste exigé ». Chaque type, ligne K ou AE, avec ou sans numéro de TVA. Lectures écartées : RI-1
  // borné au « B2B UE » (avant le lot) ; étendu à une ligne AE d'un autre type (le SIREN y suffit, R-B) ; maintenu malgré le
  // numéro ; posé pour une ligne E.
  test('ri1Manquant : une ligne K sans numéro de TVA, quel que soit le type de client ; une ligne AE, pour un « B2B UE » seulement ; jamais avec le numéro', () => {
    for (const typeClient of [...TYPES_NON_UE, 'B2B_UE', 'PARTICULIER', null]) {
      assert.equal(mc.ri1Manquant(emise(source('K', acheteurDe(typeClient)))), true, `${typeClient}, K sans numéro`);
      assert.equal(mc.ri1Manquant(emise(source('K', acheteurDe(typeClient, { tvaIntra: 'DE123456789' })))), false, `${typeClient}, K avec numéro`);
      assert.equal(mc.ri1Manquant(emise(source('AE', acheteurDe(typeClient)))), typeClient === 'B2B_UE', `${typeClient}, AE sans numéro`);
      assert.equal(mc.ri1Manquant(emise(source('E', acheteurDe(typeClient)))), false, `${typeClient}, E`);
    }
  });

  // Critère 3 et B2 : refusControle refuse une pièce K sans numéro de TVA, réglage désactivé ou activé : texte de RI-1 pour tout
  // type sauf le particulier, qui reçoit l'incohérence ; avec le numéro, aucun refus (la pièce est complète) ; un particulier avec
  // une ligne AE n'est pas refusé. Avoir (règle de #896 inchangée) : toléré si l'origine portait déjà le manque, refusé sinon.
  // Lectures écartées : refus sous le réglage ; texte de RI-1 donné au particulier ; ligne AE d'un particulier refusée ; avoir
  // d'une facture d'avant le lot refusé.
  test('refusControle : une ligne K sans numéro de TVA est refusée pour tout type, réglage désactivé ou activé (texte de RI-1 ; particulier : l’incohérence) ; avoir toléré si l’origine portait le manque', () => {
    for (const actif of [false, true]) {
      for (const typeClient of [...TYPES_NON_UE, 'B2B_UE', null]) {
        assert.equal(cfe.refusControle(emise(source('K', acheteurDe(typeClient))), null, actif), REFUS_RI1, `${typeClient}, réglage ${actif}`);
        assert.equal(cfe.refusControle(emise(source('K', acheteurDe(typeClient, { tvaIntra: 'DE123456789' }))), null, actif), null, `${typeClient} avec numéro, réglage ${actif}`);
      }
      assert.equal(cfe.refusControle(emise(source('K', acheteurDe('PARTICULIER'))), null, actif), REFUS_PARTICULIER_K, `particulier en K, réglage ${actif}`);
      assert.equal(cfe.refusControle(emise(source('AE', acheteurDe('PARTICULIER'))), null, actif), null, `particulier en AE, réglage ${actif}`);
      for (const typeClient of ['B2B_HORS_UE', 'PARTICULIER']) {
        const origine = emise(source('K', acheteurDe(typeClient)));
        const avoir = emise(source('K', acheteurDe(typeClient), { type: 'AVOIR', factureOrigine: { numero: 'F2026-0042', dateEmission: '2026-12-14' } }));
        assert.equal(cfe.refusControle(avoir, origine, actif), null, `avoir toléré, ${typeClient}, réglage ${actif}`);
        const origineAvecNumero = emise(source('K', acheteurDe(typeClient, { tvaIntra: 'DE123456789' })));
        assert.equal(cfe.refusControle(avoir, origineAvecNumero, actif), typeClient === 'PARTICULIER' ? REFUS_PARTICULIER_K : REFUS_RI1, `avoir au manque propre, ${typeClient}, réglage ${actif}`);
      }
    }
  });

  // Section 3, point 3 : « Signal du brouillon pour tout type (un particulier garde son signal d'incohérence) » ; N12 du contrôle
  // du cadrage : un brouillon a un état, compté une fois. « B2B France » avec une ligne K sans numéro : BT-48 marqué « (l’émission
  // sera refusée) » réglage désactivé, sous la phrase finale activé, état « refus » ; autres types : RI-1 ; particulier : son
  // incohérence qui dit le refus en K, l'incohérence sans refus en AE. Décompte : chaque état compte une fois (aucun double
  // compte du « B2B France » en K), l'AE d'un particulier n'est pas un refus. Lectures écartées : BT-48 non marqué alors que
  // l'émission le refuse ; RI-1 nommé deux fois ; un particulier en AE compté refusé.
  test('signal : « B2B France » en K sans numéro, BT-48 marqué ; autres types, RI-1 ; particulier en K, l’incohérence qui dit le refus, en AE sans refus ; décompte d’un état par brouillon', () => {
    const france = brouillon(source('K', acheteurDe('B2B_FRANCE')));
    assert.deepEqual(sig.etatSignalFactureElectronique(france, false), { texte: signalFe([`${BT48}${REFUSEE}`], [QUI.CLIENT]), refus: true });
    assert.deepEqual(sig.etatSignalFactureElectronique(france, true), { texte: `${PREFIXE}${BT48}. ${PHRASE} À compléter : ${QUI.CLIENT}.`, refus: true });
    for (const actif of [false, true]) {
      for (const typeClient of ['ASSOCIATION', 'ENTITE_PUBLIQUE', 'B2B_HORS_UE', 'B2B_UE', null]) {
        assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(source('K', acheteurDe(typeClient))), actif), { texte: SIGNAL_RI1, refus: true }, `${typeClient}, réglage ${actif}`);
      }
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(source('K', acheteurDe('PARTICULIER'))), actif), { texte: SIGNAL_PARTICULIER_K, refus: true }, `particulier en K, réglage ${actif}`);
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(source('AE', acheteurDe('PARTICULIER'))), actif), { texte: SIGNAL_PARTICULIER, refus: false }, `particulier en AE, réglage ${actif}`);
      for (const typeClient of ['ASSOCIATION', 'B2B_HORS_UE']) assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(source('AE', acheteurDe(typeClient))), actif), { texte: null, refus: false }, `${typeClient} en AE, réglage ${actif}`);
      const etats = [france, brouillon(source('K', acheteurDe('PARTICULIER'))), brouillon(source('AE', acheteurDe('PARTICULIER'))), brouillon(source('K', acheteurDe('B2B_HORS_UE')))].map((m) => sig.etatSignalFactureElectronique(m, actif));
      assert.equal(sig.controleFactureElectroniqueDepuisEtats(etats, actif).detail, detail(actif, 4, 3), `décompte, réglage ${actif}`);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// HTTP sur PostgreSQL jetable
// ---------------------------------------------------------------------------------------------------------------------------
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2d3c_ri1k');
    const o = outilsFe2b(b);
    let mc;
    let annee;
    let casK; let casAE;
    let uniteForfait;
    const SIREN_SOCIETE = '732829320';
    const SOCIETE_COMPLETE = {
      raisonSociale: 'TEST Émetteur K-1b-1', siret: '73282932000074', adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR',
      siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS`, optionDebits: false, moyenPaiementAttendu: null, iban: '', bic: '',
    };
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const controle = (valeur) => regler({ controleFactureElectronique: valeur });
    // Parcours joué réglage désactivé puis activé ; réglage remis à « désactivé » même en cas d'échec.
    const deuxReglages = async (parcours) => {
      for (const actif of [false, true]) {
        await controle(actif);
        try { await parcours(actif); } finally { await controle(false); }
      }
    };

    before(async () => {
      mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
      annee = Number(b.jour.slice(0, 4));
      uniteForfait = o.unite('forfait RI-1/K');
      await o.creerCorrespondance(uniteForfait, 'C62');
      await regler(SOCIETE_COMPLETE);
      casK = await o.creerCas('K');
      casAE = await o.creerCas('AE');
    });

    // Client d'un type, son site de facturation (pays `codePays`) ; « B2B France », « Entité publique » et « Association » avec
    // SIREN et BT-49 (le SIREN, permis à une association, lui donne un numéro de TVA français).
    const clientDe = async (typeClient, { codePays = 'FR', libelle = typeClient, tva = null } = {}) => {
      const avecSiren = ['B2B_FRANCE', 'ENTITE_PUBLIQUE', 'ASSOCIATION'].includes(typeClient);
      let client;
      for (let essai = 1; ; essai += 1) {
        const s = avecSiren ? b.sirenLibre() : null;
        const corps = { raisonSociale: `TEST RI-1/K ${libelle} ${b.suffixe()}`, typeClient, ...(s ? { siren: s, adresseFacturationElectronique: s } : {}), ...(tva ? { tvaIntra: tva } : {}) };
        const res = await b.appeler('post', '/clients', corps);
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '5 rue du Contrôle', codePostal: '14000', ville: 'Caen', codePays, estSiteFacturation: true }), 201);
      return client;
    };
    // Numéro de TVA du client : français pour un client à SIREN (ses 9 derniers chiffres), d'un autre État membre sinon.
    const numeroTva = (client) => (client.siren ? `FR12${client.siren}` : 'DE123456789');
    const PAYS = { B2B_HORS_UE: 'CH', B2B_UE: 'DE' };
    const L = (extra = {}) => ({ designation: `TEST RI-1/K ligne ${b.suffixe()}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 50, tauxTva: 20, unite: uniteForfait, ...extra });
    const ligneK = () => L({ tauxTva: 0, casTvaZeroId: casK.id });
    const brouillon = (client, lignes, auth = b.par('SA')) => o.brouillon(lignes, auth, client);
    const piece = async (id) => (await b.sql.query('SELECT "statut", "numero", "identiteEmetteurId", "clientTypeClient", "clientTvaIntra" FROM "Facture" WHERE "id" = $1', [id])).rows[0];
    const numero = (rang) => `F${annee}-${String(rang).padStart(4, '0')}`;
    // Refus de l'émission : 409 au message exact, empreinte de toute la base inchangée (b.refuse), séquence au même rang, brouillon
    // sans numéro ni copie.
    const emissionRefusee = async (id, message, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      await b.refuse(() => b.emettre(id, auth), 409, message, quoi);
      assert.equal(await b.sequence(annee), sequence, `${quoi} : aucun numéro consommé`);
      const apres = await piece(id);
      assert.deepEqual([apres.statut, apres.numero, apres.identiteEmetteurId, apres.clientTypeClient], ['BROUILLON', null, null, null], `${quoi} : brouillon sans numéro ni copie`);
    };
    const emissionAdmise = async (id, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const res = await b.emettre(id, auth);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual([res.body.statut, res.body.numero], ['EMISE', numero(sequence + 1)], `${quoi} : numéro suivant`);
      return res.body;
    };
    const liste = () => b.sansEcriture(() => b.appeler('get', '/factures'), 200, 'liste des factures');
    const signaux = async (ids) => {
      const pieces = await liste();
      return Object.fromEntries(ids.map((id) => [id, pieces.find((f) => f.id === id)?.signalFactureElectronique]));
    };
    const decompteDuSignal = async () => {
      const signales = (await liste()).filter((f) => f.statut === 'BROUILLON' && f.signalFactureElectronique !== null);
      return { signales: signales.length, refuses: signales.filter((f) => /émission sera refusée/i.test(f.signalFactureElectronique)).length };
    };
    const controlePret = async () => (await b.sansEcriture(() => b.appeler('get', '/facturation/prete-a-facturer'), 200, 'Prêt à facturer')).controles.find((c) => c.cle === 'FACTURE_ELECTRONIQUE');

    // Critère 3 : « facture d'un client « B2B France », « Association », « Entité publique » ou « B2B hors UE » avec une ligne K sans
    // TVA du client refusée (réglage désactivé et activé) ; avec la TVA, admise ». Pour chaque type, un brouillon (une ligne à 20 %
    // et une ligne K, unités codées) : refusé (409) au texte de RI-1, sans rien écrire, réglage désactivé puis activé (par chaque
    // compte de l'administration pour le « B2B France ») ; le numéro saisi sur la fiche, réglage désactivé, il s'émet au numéro
    // suivant, la copie du numéro faite. Réglage activé, un type hors « B2B France » s'émet de même ; le « B2B France » n'est plus
    // refusé par RI-1 mais par le contrôle, pour ses seules données de livraison (date et lieu, R-C), comme avant le lot. Lectures
    // écartées : RI-1 borné au « B2B UE » ; refus sous le réglage ; refus restant une fois le numéro saisi.
    test('critère 3 : « B2B France », « Association », « Entité publique » et « B2B hors UE » avec une ligne K sans numéro de TVA du client : refusées (409), réglage désactivé et activé ; avec le numéro, admises', async () => {
      for (const typeClient of TYPES_NON_UE) {
        const client = await clientDe(typeClient, { codePays: PAYS[typeClient] ?? 'FR', libelle: `critère 3 ${typeClient}` });
        const sansNumero = await brouillon(client, [L(), ligneK()]);
        const deuxieme = await brouillon(client, [L(), ligneK()]);
        await deuxReglages(async (actif) => {
          const codes = typeClient === 'B2B_FRANCE' ? ADMINISTRATION : ['SA'];
          for (const code of codes) await emissionRefusee(sansNumero.id, REFUS_RI1, `${typeClient}, réglage ${actif}, par ${code}`, b.par(code));
        });
        await b.ok(b.appeler('put', `/clients/${client.id}`, { tvaIntra: numeroTva(client) }));
        await emissionAdmise(sansNumero.id, `${typeClient} avec numéro, réglage désactivé`);
        assert.equal((await piece(sansNumero.id)).clientTvaIntra, numeroTva(client), 'copie du numéro');
        await controle(true);
        try {
          if (typeClient === 'B2B_FRANCE') {
            await emissionRefusee(deuxieme.id, `${PREFIXE_CONTROLE}, données manquantes : ${BT72} ; ${BT80}. À compléter : ${QUI.BROUILLON} ; ${QUI.AFFAIRE}.`, '« B2B France » avec numéro, réglage activé : contrôle, sans RI-1');
          } else {
            await emissionAdmise(deuxieme.id, `${typeClient} avec numéro, réglage activé`);
          }
        } finally {
          await controle(false);
        }
      }
    });

    // Critère 3 pour le « B2B UE » (RI-1 de #896, inchangé) et pour une ligne AE d'un autre type (le SIREN y suffit, R-B) : le
    // « B2B UE » en K sans numéro reste refusé ; un « Association » ou un « B2B hors UE » en AE sans numéro s'émet, réglage désactivé.
    // Écarte une extension de RI-1 à toute ligne AE.
    test('critère 3 : le « B2B UE » en K sans numéro reste refusé ; une ligne AE d’un « Association » ou d’un « B2B hors UE » sans numéro s’émet', async () => {
      const ue = await clientDe('B2B_UE', { codePays: 'DE', libelle: 'UE' });
      const k = await brouillon(ue, [ligneK()]);
      await deuxReglages((actif) => emissionRefusee(k.id, REFUS_RI1, `« B2B UE » en K, réglage ${actif}`));
      for (const typeClient of ['ASSOCIATION', 'B2B_HORS_UE']) {
        const client = await clientDe(typeClient, { codePays: PAYS[typeClient] ?? 'FR', libelle: `AE ${typeClient}` });
        await emissionAdmise((await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: casAE.id })])).id, `${typeClient} en AE sans numéro`);
      }
    });

    // B2 du contrôle du cadrage : un particulier avec une ligne K est refusé, réglage désactivé et activé, au texte de
    // l'incohérence (Iris lui refuse tout numéro de TVA : le remède est le cas de la ligne), sans rien écrire ; son signal dit le
    // refus. La ligne passée à un cas E (PATCH de la ligne) n'est plus signalée et s'émet. Un particulier avec une ligne AE :
    // signal d'incohérence sans refus, émission admise. Lectures écartées : le texte de RI-1 (« renseignez-le sur la fiche
    // client ») donné à un particulier ; un refus de la ligne AE d'un particulier.
    test('particulier : une ligne K est refusée (409) au texte de l’incohérence, réglage désactivé et activé, et son signal dit le refus ; une ligne AE reste seulement signalée et s’émet', async () => {
      const casE = await o.creerCas('E');
      const particulier = await clientDe('PARTICULIER', { libelle: 'particulier' });
      const k = await brouillon(particulier, [L(), ligneK()]);
      const ae = await brouillon(particulier, [L({ tauxTva: 0, casTvaZeroId: casAE.id })]);
      for (const p of [k, ae]) await b.ok(b.modifierBrouillon(p.id, { datePrestation: fr(b.jour) }));
      await deuxReglages(async (actif) => {
        assert.deepEqual(await signaux([k.id, ae.id]), { [k.id]: SIGNAL_PARTICULIER_K, [ae.id]: SIGNAL_PARTICULIER }, `signaux, réglage ${actif}`);
        for (const code of ADMINISTRATION) await emissionRefusee(k.id, REFUS_PARTICULIER_K, `particulier en K, réglage ${actif}, par ${code}`, b.par(code));
      });
      const [, ligne] = (await b.sql.query('SELECT "id" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [k.id])).rows;
      await b.ok(o.patch(k.id, ligne.id, { casTvaZeroId: casE.id }));
      assert.equal((await signaux([k.id]))[k.id], null, 'cas E : plus de signal');
      await emissionAdmise(k.id, 'particulier, cas E');
      await emissionAdmise(ae.id, 'particulier en AE');
    });

    // RI-1/K pour l'assistante technique (périmètre de son poste) : même refus sur le brouillon de son poste d'un client « B2B hors
    // UE » avec une ligne K. Écarte un refus propre à l'administration.
    test('critère 3 : l’assistante technique reçoit le même refus sur le brouillon de son poste', async () => {
      const client = await clientDe('B2B_HORS_UE', { codePays: 'CH', libelle: 'assistante' });
      const p = await brouillon(client, [ligneK()], b.par('AT'));
      for (const code of ASSISTANTES) await emissionRefusee(p.id, REFUS_RI1, `par ${code}`, b.par(code));
    });

    // Critère 3 : « avoir d'une facture émise avant le lot toléré » (règle de #896 inchangée). Une facture d'un client « B2B France »
    // avec une ligne K sans numéro de TVA copié ne se produit plus par la route : quatre factures sont émises avec le numéro
    // (réglage désactivé), le numéro est effacé de la fiche, puis la copie de chaque facture est effacée en SQL, déclencheurs
    // suspendus (session_replication_role, comme controle-fe2d3b.test.mjs). Réglage désactivé puis activé : l'avoir total de
    // l'une et l'avoir partiel d'une autre (qui reprend le cas K) sont admis, et portent eux-mêmes RI-1/K (modèle lu des copies
    // figées). Écarte un RI-1/K refusé sur l'avoir d'une facture émise avant le lot (elle ne serait plus corrigeable).
    test('critère 3 : l’avoir total et l’avoir partiel d’une facture « B2B France » émise avant le lot avec une ligne K sans numéro de TVA du client sont admis, réglage désactivé et activé', async () => {
      const client = await clientDe('B2B_FRANCE', { libelle: 'avant le lot' });
      await b.ok(b.appeler('put', `/clients/${client.id}`, { tvaIntra: numeroTva(client) }));
      const factures = [];
      for (let rang = 0; rang < 4; rang += 1) {
        const p = await brouillon(client, [L(), ligneK()]);
        await emissionAdmise(p.id, `facture ${rang + 1} avec le numéro`);
        factures.push(p);
      }
      await b.ok(b.appeler('put', `/clients/${client.id}`, { tvaIntra: '' }));
      const connexion = await b.pool.connect();
      try {
        await connexion.query('BEGIN');
        await connexion.query('SET LOCAL session_replication_role = replica');
        await connexion.query('UPDATE "Facture" SET "clientTvaIntra" = NULL WHERE "id" = ANY($1::text[])', [factures.map((f) => f.id)]);
        await connexion.query('COMMIT');
      } catch (erreur) {
        await connexion.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        connexion.release();
      }
      for (const f of factures) assert.equal(mc.ri1Manquant(await mc.lireModeleCanonique(b.prisma, f.id)), true, 'facture d’avant le lot : RI-1/K');
      await deuxReglages(async (actif) => {
        const [f1, f2] = actif ? factures.slice(2) : factures.slice(0, 2);
        const total = await b.ok(b.avoirTotal(f1.id));
        assert.equal(total.statut, 'ANNULEE', `avoir total, réglage ${actif}`);
        assert.equal(mc.ri1Manquant(await mc.lireModeleCanonique(b.prisma, total.avoir.id)), true, `avoir total : RI-1/K recopié, réglage ${actif}`);
        const partiel = await b.ok(o.avoirPartiel(f2.id, [{ designation: 'TEST RI-1/K avoir K', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 50, tauxTva: 0, unite: uniteForfait }]), 201);
        assert.equal(partiel.statut, 'EMISE', `avoir partiel, réglage ${actif}`);
        assert.equal(mc.ri1Manquant(await mc.lireModeleCanonique(b.prisma, partiel.id)), true, `avoir partiel : ligne K reprise, réglage ${actif}`);
      });
    });

    // N12 du contrôle du cadrage : « Prêt à facturer » compte chaque brouillon une fois. Brouillons créés : « B2B France » en K sans
    // numéro (BT-48 et ses données de livraison), « B2B hors UE » en K sans numéro, particulier en K, particulier en AE. Réglage
    // désactivé et activé : 4 signalés de plus, dont 3 refusés. Lectures écartées : le « B2B France » compté deux fois (manque et
    // RI-1 : 5) ; le particulier en AE compté refusé (4 refusés) ; le « B2B hors UE » non compté (RI-1 borné au « B2B UE » : 3 dont
    // 2). Signal du « B2B France » : BT-48 marqué, réglage désactivé ; sous la phrase finale, activé.
    test('N12 : « Prêt à facturer » compte une fois le brouillon « B2B France » en K sans numéro, compte le « B2B hors UE » en K et le particulier en K parmi les refusés, le particulier en AE parmi les seuls signalés', async () => {
      // Base de chaque réglage, lue avant les créations : les brouillons laissés par les tests précédents changent d'état avec le
      // réglage (un « B2B France » à qui ne manquent que la date et le lieu n'est refusé que réglage activé).
      const bases = {};
      await deuxReglages(async (actif) => { bases[actif] = await decompteDuSignal(); });
      const france = await brouillon(await clientDe('B2B_FRANCE', { libelle: 'N12' }), [L(), ligneK()]);
      const horsUe = await brouillon(await clientDe('B2B_HORS_UE', { codePays: 'CH', libelle: 'N12' }), [ligneK()]);
      const particulierK = await brouillon(await clientDe('PARTICULIER', { libelle: 'N12 K' }), [ligneK()]);
      const particulierAe = await brouillon(await clientDe('PARTICULIER', { libelle: 'N12 AE' }), [L({ tauxTva: 0, casTvaZeroId: casAE.id })]);
      await deuxReglages(async (actif) => {
        const lus = await signaux([france.id, horsUe.id, particulierK.id, particulierAe.id]);
        assert.deepEqual(lus, {
          [france.id]: actif ? `${PREFIXE}${BT48} ; ${BT72} ; ${BT80}. ${PHRASE} À compléter : ${QUI.CLIENT} ; ${QUI.BROUILLON} ; ${QUI.AFFAIRE}.` : signalFe([`${BT48}${REFUSEE}`, BT72, BT80], [QUI.CLIENT, QUI.BROUILLON, QUI.AFFAIRE]),
          [horsUe.id]: SIGNAL_RI1, [particulierK.id]: SIGNAL_PARTICULIER_K, [particulierAe.id]: SIGNAL_PARTICULIER,
        }, `signaux, réglage ${actif}`);
        const attendu = { signales: bases[actif].signales + 4, refuses: bases[actif].refuses + 3 };
        assert.deepEqual(await decompteDuSignal(), attendu, `décompte du signal, réglage ${actif}`);
        assert.equal((await controlePret()).detail, detail(actif, attendu.signales, attendu.refuses), `Prêt à facturer, réglage ${actif}`);
      });
    });
  });
}
