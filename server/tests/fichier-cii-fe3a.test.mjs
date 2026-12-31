// Lot FE-3a : fichier structuré CII (syntaxe D22B, profil EN 16931) d'une pièce émise du circuit de la facture électronique
// (cadrage v2 de FE-3, issue #1146, § 2 « Circuit » et § 3 « FE-3a » ; avis de l'expert-comptable sur la version 1 :
// réserves R-FE3-2, R-FE3-5, R-FE3-6 et question 7).
//
// Règles éprouvées (cadrage v2, § 2 et § 3, FE-3a ; chaque règle est un choix par défaut, à confirmer, sauf mention) :
//  - circuit (§ 2) : seule une pièce émise dont le type de client copié est « B2B France » a un fichier ; un particulier, un
//    client B2B UE ou hors UE n'en a pas (fichierCiiDeLaPiece rend null), ni un brouillon ni une pièce inconnue ;
//  - source unique (§ 3, « Source unique ») : le fichier s'écrit depuis le modèle canonique de la pièce émise, copies figées
//    seules : le même fichier avant et après un règlement, un avoir partiel, et après tout changement de la société, de la
//    fiche du client, d'un cas de TVA à 0 %, d'une correspondance d'unité ou des mentions légales ;
//  - traductions (§ 3, « Traductions ») : BT-24 urn:cen.eu:en16931:2017 ; BT-8 code 5 sur chaque ventilation d'en-tête quand
//    la pièce porte l'option pour les débits ; BT-81 VIREMENT 30 (réponse de Nelson du 31-12-2026, carte « Code 30, virement »), CHEQUE 20,
//    CARTE 48, ESPECES 10, PRELEVEMENT 49, sans moyen aucun BG-16 ; BG-17 (IBAN, BIC) pour le seul virement ; BT-147 et BT-148
//    pour la remise d'une ligne d'échéance, BT-148 sur toute ligne, égal à BT-146 sans rabais ; schémas 0009 (BT-29, BT-46),
//    0002 (BT-30, BT-47), 0225 (BT-49), EM ou 0225 (BT-34), VA (BT-31, BT-48) ; montants à deux décimales, quantités à trois,
//    taux à deux ; BT-106 = BT-109 ; ni BG-20 ni BG-21 ; BT-113 absent, donc BT-115 = BT-112 ; facture complémentaire d'une
//    échéance : 380 sans BG-3 (RC-924-B de #925) ; avoir : 381 avec BG-3 (BT-25, BT-26) ; BG-15 seulement avec son pays ;
//    BT-23 = catégorie d'opération suivie de « 1 » (BR-FR-08) ;
//  - montants (question 7 de l'avis, « Q8 : A » de FE-2) : aucun montant n'est calculé, chaque montant du fichier est la copie
//    de la pièce ; test de CI recommandé par l'avis, sans refus : |BT-129 × BT-146 − BT-131| ≤ 0,01 € sur chaque ligne de
//    chaque fichier écrit, égalité exacte sur les lignes d'échéance, et BT-146 = BT-148 − BT-147 au centime.
//
// Chaque fichier d'une pièce complète (donneesObligatoiresManquantes vide) est écrit dans tests/sortie-efacture/, déposé en
// artefact par « Backend — tests » et validé par le travail de CI « Facturation électronique — validation » (XSD Factur-X,
// EN 16931, Factur-X, BR-FR : scripts/efacture/valider-factures.mjs). Les identifiants sont fictifs, ceux des exemples de la
// FNFE-MPE : SIREN 100000009 pour la société et 200000008 pour le client (aucun SIREN d'entreprise réelle n'est écrit dans un
// fichier).
//
// Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc de aides/facture-echeance.mjs, outils de
// aides/lignes-tva-zero.mjs) ; sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite. Les
// fonctions du générateur sont appelées depuis le serveur compilé (dist/). Les factures émises sont datées du jour de la société
// (chronologie de la numérotation) ; les périodes d'échéance sont de 2025. Aucun XML n'est lu par une dépendance nouvelle : un
// petit lecteur, plus bas, vérifie aussi que le fichier est bien formé.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { before, describe } from 'node:test';
import { banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot FE-3a : fichier CII écrit depuis un modèle canonique construit à la main (ecrireCii, traductions de norme, échappement)';
const TITRE = 'Lot FE-3a : fichier CII des pièces émises du circuit « B2B France » (fichierCiiDeLaPiece), écrit pour la validation officielle';
const SORTIE = join(dirname(fileURLToPath(import.meta.url)), 'sortie-efacture');
const PREFIXE_FICHIER = 'fichier-cii-fe3a--';

// ---------------------------------------------------------------------------------------------------------------------------
// Lecteur XML minimal (sans dépendance) : déclaration, éléments, attributs entre guillemets, texte ; ni commentaire, ni CDATA,
// ni instruction de traitement après la déclaration (le générateur n'en écrit pas). Refuse un fichier mal formé : balise
// fermante qui ne correspond pas, élément non fermé, esperluette non échappée, chevron dans un texte, contenu mêlé.
// ---------------------------------------------------------------------------------------------------------------------------
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
const decoder = (texte) => texte.replace(/&(amp|lt|gt|quot|apos);/g, (_, nom) => ENTITES[nom]);
function lireAttributs(source) {
  const attributs = {};
  for (const [, nom, valeur] of source.matchAll(/\s+([\w:]+)="([^"<>]*)"/g)) {
    assert.ok(!(nom in attributs), `attribut ${nom} en double`);
    assert.doesNotMatch(valeur, /&(?!(amp|lt|gt|quot|apos);)/, `attribut ${nom} : esperluette non échappée`);
    attributs[nom] = decoder(valeur);
  }
  return attributs;
}
function lireXml(xml) {
  const declaration = '<?xml version="1.0" encoding="UTF-8"?>\n';
  assert.ok(xml.startsWith(declaration), `déclaration XML attendue en tête : ${xml.slice(0, 60)}`);
  const source = xml.slice(declaration.length);
  const document = { nom: '#document', attributs: {}, enfants: [], texte: '' };
  const pile = [document];
  const jeton = /<\/([\w:]+)>|<([\w:]+)((?:\s+[\w:]+="[^"<>]*")*)\s*(\/?)>|([^<]+)/y;
  let position = 0;
  while (position < source.length) {
    jeton.lastIndex = position;
    const m = jeton.exec(source);
    assert.ok(m, `XML mal formé à la position ${position} : ${source.slice(position, position + 80)}`);
    position = jeton.lastIndex;
    if (m[1]) {
      const ouvert = pile.pop();
      assert.equal(ouvert.nom, m[1], `balise fermante </${m[1]}> pour <${ouvert.nom}>`);
    } else if (m[2]) {
      const noeud = { nom: m[2], attributs: lireAttributs(m[3]), enfants: [], texte: '' };
      pile[pile.length - 1].enfants.push(noeud);
      if (!m[4]) pile.push(noeud);
    } else {
      const brut = m[5];
      const parent = pile[pile.length - 1];
      if (parent === document) { assert.match(brut, /^\s*$/, 'texte hors de l’élément racine'); continue; }
      assert.doesNotMatch(brut, /&(?!(amp|lt|gt|quot|apos);)/, `esperluette non échappée dans <${parent.nom}> : ${brut}`);
      assert.ok(!brut.includes('>'), `chevron fermant non échappé dans <${parent.nom}> : ${brut}`);
      parent.texte += decoder(brut);
    }
  }
  assert.equal(pile.length, 1, `élément non fermé : <${pile[pile.length - 1].nom}>`);
  assert.equal(document.enfants.length, 1, 'un seul élément racine');
  const sansMelange = (n) => {
    assert.ok(!(n.enfants.length && n.texte.trim()), `contenu mêlé dans <${n.nom}>`);
    n.enfants.forEach(sansMelange);
  };
  sansMelange(document.enfants[0]);
  return document;
}
const enfants = (n, nom) => n.enfants.filter((e) => e.nom === nom);
const chemin = (n, ch) => ch.split('/').reduce((liste, nom) => liste.flatMap((x) => enfants(x, nom)), [n]);
const un = (n, ch) => {
  const liste = chemin(n, ch);
  assert.equal(liste.length, 1, `${ch} : ${liste.length} élément(s) au lieu d’un`);
  return liste[0];
};
const val = (n, ch) => un(n, ch).texte;
const valOuNul = (n, ch) => {
  const liste = chemin(n, ch);
  assert.ok(liste.length <= 1, `${ch} : ${liste.length} éléments`);
  return liste.length ? liste[0].texte : null;
};
const descendants = (n, nom) => n.enfants.flatMap((e) => [...(e.nom === nom ? [e] : []), ...descendants(e, nom)]);

// Chemins des groupes de l'en-tête (profil EN 16931 de Factur-X, syntaxe CII D22B).
const TX = 'rsm:SupplyChainTradeTransaction';
const ACCORD = `${TX}/ram:ApplicableHeaderTradeAgreement`;
const LIVRAISON = `${TX}/ram:ApplicableHeaderTradeDelivery`;
const REGLEMENT = `${TX}/ram:ApplicableHeaderTradeSettlement`;
const TOTAUX = `${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation`;
const PAIEMENT = `${REGLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans`;
const MONTANTS = ['ram:ChargeAmount', 'ram:ActualAmount', 'ram:LineTotalAmount', 'ram:CalculatedAmount', 'ram:BasisAmount', 'ram:TaxBasisTotalAmount',
  'ram:TaxTotalAmount', 'ram:GrandTotalAmount', 'ram:DuePayableAmount'];
// Données absentes d'un fichier d'Iris (avis, question 7 ; cadrage, § 3) : BT-113 (TotalPrepaidAmount), BT-107 et BT-108
// (AllowanceTotalAmount, ChargeTotalAmount), BG-20 et BG-21 d'en-tête (SpecifiedTradeAllowanceCharge), BT-114 (RoundingAmount).
const ABSENTS = ['ram:TotalPrepaidAmount', 'ram:AllowanceTotalAmount', 'ram:ChargeTotalAmount', 'ram:SpecifiedTradeAllowanceCharge', 'ram:RoundingAmount'];

const adresseLue = (a) => ({
  codePostal: valOuNul(a, 'ram:PostcodeCode'), ligne1: valOuNul(a, 'ram:LineOne'), ligne2: valOuNul(a, 'ram:LineTwo'),
  ville: valOuNul(a, 'ram:CityName'), pays: valOuNul(a, 'ram:CountryID'),
});
function partenaire(n) {
  const globalId = chemin(n, 'ram:GlobalID');
  assert.ok(globalId.length <= 1);
  const legal = chemin(n, 'ram:SpecifiedLegalOrganization/ram:ID');
  const uri = chemin(n, 'ram:URIUniversalCommunication/ram:URIID');
  const tva = chemin(n, 'ram:SpecifiedTaxRegistration/ram:ID');
  return {
    siretSchema: globalId[0]?.attributs.schemeID ?? null, siret: globalId[0]?.texte ?? null,
    nom: val(n, 'ram:Name'),
    sirenSchema: legal[0]?.attributs.schemeID ?? null, siren: legal[0]?.texte ?? null,
    nomCommercial: valOuNul(n, 'ram:SpecifiedLegalOrganization/ram:TradingBusinessName'),
    adresseElectroniqueSchema: uri[0]?.attributs.schemeID ?? null, adresseElectronique: uri[0]?.texte ?? null,
    tvaSchema: tva[0]?.attributs.schemeID ?? null, tva: tva[0]?.texte ?? null,
    adresse: adresseLue(un(n, 'ram:PostalTradeAddress')),
  };
}
const dateDe = (n, ch) => {
  const liste = chemin(n, ch);
  if (!liste.length) return null;
  const chaine = enfants(liste[0], 'udt:DateTimeString')[0] ?? enfants(liste[0], 'qdt:DateTimeString')[0];
  assert.ok(chaine, `${ch} : DateTimeString attendu`);
  assert.equal(chaine.attributs.format, '102', `${ch} : format 102`);
  assert.match(chaine.texte, /^\d{8}$/, `${ch} : AAAAMMJJ`);
  return chaine.texte;
};
function ligneLue(n) {
  const brut = un(n, 'ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice');
  const remises = chemin(brut, 'ram:AppliedTradeAllowanceCharge');
  assert.ok(remises.length <= 1, 'au plus une remise de prix (BT-147)');
  if (remises.length) assert.equal(val(remises[0], 'ram:ChargeIndicator/udt:Indicator'), 'false', 'BT-147 : rabais (indicateur false)');
  const quantite = un(n, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity');
  const taxe = un(n, 'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax');
  const periode = chemin(n, 'ram:SpecifiedLineTradeSettlement/ram:BillingSpecifiedPeriod');
  return {
    rang: val(n, 'ram:AssociatedDocumentLineDocument/ram:LineID'),
    nom: val(n, 'ram:SpecifiedTradeProduct/ram:Name'),
    prixBrut: val(brut, 'ram:ChargeAmount'),
    remise: remises.length ? val(remises[0], 'ram:ActualAmount') : null,
    prixNet: val(n, 'ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount'),
    quantite: quantite.texte, unite: quantite.attributs.unitCode ?? null,
    taxe: { type: val(taxe, 'ram:TypeCode'), categorie: val(taxe, 'ram:CategoryCode'), taux: valOuNul(taxe, 'ram:RateApplicablePercent') },
    periode: periode.length ? { debut: dateDe(periode[0], 'ram:StartDateTime'), fin: dateDe(periode[0], 'ram:EndDateTime') } : null,
    total: val(n, 'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount'),
  };
}
// Lecture structurée d'un fichier : chaque donnée EN 16931 sous un nom français, la donnée en commentaire.
function lecture(xml) {
  const document = lireXml(xml);
  const r = un(document, 'rsm:CrossIndustryInvoice');
  assert.deepEqual(Object.keys(r.attributs).sort(), ['xmlns:qdt', 'xmlns:ram', 'xmlns:rsm', 'xmlns:udt']);
  assert.equal(r.attributs['xmlns:rsm'], 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100');
  assert.equal(r.attributs['xmlns:ram'], 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100');
  assert.equal(r.attributs['xmlns:udt'], 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100');
  assert.equal(r.attributs['xmlns:qdt'], 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100');
  const paiement = chemin(r, PAIEMENT);
  assert.ok(paiement.length <= 1, 'au plus un BG-16');
  const anterieure = chemin(r, `${REGLEMENT}/ram:InvoiceReferencedDocument`);
  const lieu = chemin(r, `${LIVRAISON}/ram:ShipToTradeParty`);
  const periode = chemin(r, `${REGLEMENT}/ram:BillingSpecifiedPeriod`);
  return {
    racine: r,
    profil: val(r, 'rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID'), // BT-24
    cadre: valOuNul(r, 'rsm:ExchangedDocumentContext/ram:BusinessProcessSpecifiedDocumentContextParameter/ram:ID'), // BT-23
    numero: val(r, 'rsm:ExchangedDocument/ram:ID'), // BT-1
    codeType: val(r, 'rsm:ExchangedDocument/ram:TypeCode'), // BT-3
    dateEmission: dateDe(r, 'rsm:ExchangedDocument/ram:IssueDateTime'), // BT-2
    notes: chemin(r, 'rsm:ExchangedDocument/ram:IncludedNote').map((n) => [val(n, 'ram:SubjectCode'), val(n, 'ram:Content')]), // BG-1
    lignes: chemin(r, `${TX}/ram:IncludedSupplyChainTradeLineItem`).map(ligneLue), // BG-25
    vendeur: partenaire(un(r, `${ACCORD}/ram:SellerTradeParty`)), // BG-4
    acheteur: partenaire(un(r, `${ACCORD}/ram:BuyerTradeParty`)), // BG-7
    referenceAchat: valOuNul(r, `${ACCORD}/ram:BuyerOrderReferencedDocument/ram:IssuerAssignedID`), // BT-13
    lieu: lieu.length ? adresseLue(un(lieu[0], 'ram:PostalTradeAddress')) : null, // BG-15
    datePrestation: dateDe(r, `${LIVRAISON}/ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime`), // BT-72
    devise: val(r, `${REGLEMENT}/ram:InvoiceCurrencyCode`), // BT-5
    paiement: paiement.length ? { // BG-16
      code: val(paiement[0], 'ram:TypeCode'), // BT-81
      iban: valOuNul(paiement[0], 'ram:PayeePartyCreditorFinancialAccount/ram:IBANID'), // BT-84
      bic: valOuNul(paiement[0], 'ram:PayeeSpecifiedCreditorFinancialInstitution/ram:BICID'), // BT-86
      blocs: paiement[0].enfants.map((e) => e.nom),
    } : null,
    ventilation: chemin(r, `${REGLEMENT}/ram:ApplicableTradeTax`).map((t) => ({ // BG-23
      montant: val(t, 'ram:CalculatedAmount'), type: val(t, 'ram:TypeCode'), motif: valOuNul(t, 'ram:ExemptionReason'), base: val(t, 'ram:BasisAmount'),
      categorie: val(t, 'ram:CategoryCode'), motifCode: valOuNul(t, 'ram:ExemptionReasonCode'), exigibilite: valOuNul(t, 'ram:DueDateTypeCode'),
      taux: valOuNul(t, 'ram:RateApplicablePercent'),
    })),
    periode: periode.length ? { debut: dateDe(periode[0], 'ram:StartDateTime'), fin: dateDe(periode[0], 'ram:EndDateTime') } : null, // BG-14
    dateEcheance: dateDe(r, `${REGLEMENT}/ram:SpecifiedTradePaymentTerms/ram:DueDateDateTime`), // BT-9
    totaux: { // BG-22
      sommeLignes: val(r, `${TOTAUX}/ram:LineTotalAmount`), // BT-106
      totalHt: val(r, `${TOTAUX}/ram:TaxBasisTotalAmount`), // BT-109
      totalTva: val(r, `${TOTAUX}/ram:TaxTotalAmount`), // BT-110
      deviseTva: un(r, `${TOTAUX}/ram:TaxTotalAmount`).attributs.currencyID,
      totalTtc: val(r, `${TOTAUX}/ram:GrandTotalAmount`), // BT-112
      netAPayer: val(r, `${TOTAUX}/ram:DuePayableAmount`), // BT-115
    },
    factureAnterieure: anterieure.length ? { numero: val(anterieure[0], 'ram:IssuerAssignedID'), date: dateDe(anterieure[0], 'ram:FormattedIssueDateTime') } : null, // BG-3
  };
}

// Formats de la syntaxe (cadrage, § 3 ; N1 de #895 ; BR-FR-DEC-01 à 04) : montants en décimal fixe à deux décimales
// (« 12.20 »), quantités à trois, taux à deux, sans séparateur de milliers ni exposant ; données absentes d'Iris jamais écrites ;
// une seule TVA totale (BT-110, sans BT-111), en euros. Lectures écartées : « 12.2 » (String), « 12,20 » ou « 1 000,00 »
// (format français), « 1e+21 », quantité à deux décimales, taux entier.
function verifierFormats(lu) {
  const r = lu.racine;
  for (const nom of MONTANTS) {
    for (const n of descendants(r, nom)) assert.match(n.texte, /^\d+\.\d{2}$/, `${nom} : décimal fixe à deux décimales (« ${n.texte} »)`);
  }
  const quantites = descendants(r, 'ram:BilledQuantity');
  assert.ok(quantites.length >= 1);
  for (const n of quantites) assert.match(n.texte, /^\d+\.\d{3}$/, `BT-129 : trois décimales (« ${n.texte} »)`);
  for (const n of descendants(r, 'ram:RateApplicablePercent')) assert.match(n.texte, /^\d+\.\d{2}$/, `taux : deux décimales (« ${n.texte} »)`);
  for (const nom of ABSENTS) assert.deepEqual(descendants(r, nom), [], `${nom} : jamais écrit`);
  assert.equal(descendants(r, 'ram:TaxTotalAmount').length, 1, 'une seule TVA totale (BT-110)');
  assert.equal(lu.totaux.deviseTva, 'EUR');
  assert.equal(lu.devise, 'EUR');
  // Avis, question 7 : BT-106 = BT-109 (aucune remise ni charge de document) ; BT-113 absent, donc BT-115 = BT-112.
  assert.equal(lu.totaux.sommeLignes, lu.totaux.totalHt, 'BT-106 = BT-109');
  assert.equal(lu.totaux.netAPayer, lu.totaux.totalTtc, 'BT-115 = BT-112');
  // BT-148 sur chaque ligne (R-FE3-5).
  for (const l of lu.lignes) assert.ok(l.prixBrut, `ligne ${l.rang} : BT-148 présent`);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Montants exacts, sans flottant : texte décimal → entier de l'échelle demandée.
// ---------------------------------------------------------------------------------------------------------------------------
const entier = (texte, echelle) => {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(texte);
  assert.ok(m, `montant illisible : ${texte}`);
  assert.ok((m[2] ?? '').length <= echelle, `${texte} : plus de ${echelle} décimales`);
  return BigInt(m[1]) * 10n ** BigInt(echelle) + BigInt((m[2] ?? '').padEnd(echelle, '0') || '0');
};
const absolu = (n) => (n < 0n ? -n : n);

// Test de l'avis, question 7, sur une ligne lue : écart, en cent-millièmes d'euro, entre BT-129 × BT-146 (millièmes × centimes)
// et BT-131 (centimes × 1 000) ; et BT-146 = BT-148 − BT-147 au centime.
const ecartLigne = (l) => absolu(entier(l.quantite, 3) * entier(l.prixNet, 2) - entier(l.total, 2) * 1000n);
const UN_CENTIME = 1000n; // 0,01 € en cent-millièmes d'euro

// Source d'une pièce pour les fonctions pures (forme SourcePiece de modeleCanonique.ts), avec les identifiants fictifs des
// exemples de la FNFE-MPE ; chaque valeur est distincte, pour qu'une donnée écrite depuis un autre champ se voie.
const VENDEUR = {
  raisonSociale: 'TEST Vendeur FE-3a SAS', nomCommercial: 'TEST Enseigne FE-3a', siret: '10000000900017', siren: '100000009', tvaIntra: 'FR88100000009',
  adresseReceptionStatuts: '100000009_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR',
};
const ACHETEUR = {
  raisonSociale: 'TEST Acheteur FE-3a SARL', typeClient: 'B2B_FRANCE', siren: '200000008', siret: '20000000800017', tvaIntra: 'FR37200000008',
  adresseFacturationElectronique: '200000008_FACTURES', adresse: '2 rue du Client', complementAdresse: 'Bâtiment B', codePostal: '75008', ville: 'Paris', codePays: 'FR',
};
const LIEU_VIDE = { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null };
const MENTIONS = { penalites: 'TEST pénalités FE-3a', escompte: 'TEST pas d’escompte FE-3a', indemniteForfaitaire: 'TEST indemnité de 40 € FE-3a' };
const ligneSource = (extra = {}) => ({
  ordre: 0, designation: 'TEST FE-3a main d’œuvre', quantite: 2.5, prixUnitaireHt: 64.2, totalHt: 160.5, tauxTva: 20, uniteCode: 'HUR',
  tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null, ...extra,
});
const sourceComplete = (extra = {}) => ({
  type: 'FACTURE', numero: 'F2026-0001', origine: 'HORS_AFFAIRE',
  dateEmission: '2026-12-31', dateEcheance: '2027-01-30', referenceAchat: 'BC-12', categorieOperation: 'S', optionDebits: 'NON',
  datePrestation: '2026-12-15', periodeDebut: null, periodeFin: null,
  totalHt: 160.5, totalTva: 32.1, totalTtc: 192.6,
  vendeur: { ...VENDEUR }, acheteur: { ...ACHETEUR }, lieu: { ...LIEU_VIDE },
  paiement: { moyen: 'VIREMENT', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' },
  mentions: { ...MENTIONS }, factureOrigine: null,
  ventilation: [{ tauxTva: 20, totalHt: 160.5, totalTva: 32.1 }],
  lignes: [ligneSource()],
  ...extra,
});

describe(TITRE_PUR, () => {
  let cii; let mc; let controle; let reglements;
  before(async () => {
    cii = await import('../dist/src/domaines/factures/fichierCii.js');
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    controle = await import('../dist/src/domaines/factures/controleFactureElectronique.js');
    reglements = await import('../dist/src/domaines/reglements/metier.js');
  });
  const modele = (source, brouillon = false) => mc.modeleCanonique(source, { brouillon });
  const fichier = (source) => cii.ecrireCii(modele(source));

  // Cadrage, § 3 : traductions de norme gardées dans le code avec leurs sources. Valeurs écrites ici en dur : un code changé
  // (58 pour le virement, 59 pour le prélèvement, autre code de BT-8, autre profil) fait échouer le test.
  test('traductions de norme : profil EN 16931, code 5 de BT-8 et table UNTDID 4461 de BT-81, qui couvre chaque moyen de paiement d’Iris', () => {
    assert.equal(cii.PROFIL_EN16931, 'urn:cen.eu:en16931:2017');
    assert.equal(cii.CODE_BT8_DEBITS, '5');
    assert.deepEqual({ ...cii.CODES_MOYEN_PAIEMENT }, { VIREMENT: '30', CHEQUE: '20', CARTE: '48', ESPECES: '10', PRELEVEMENT: '49' });
    // Chaque moyen que la société peut choisir (MOYENS_REGLEMENT) a un code : aucune pièce émise ne fait échouer le générateur.
    assert.deepEqual([...reglements.MOYENS_REGLEMENT].sort(), Object.keys(cii.CODES_MOYEN_PAIEMENT).sort());
  });

  // § 3 (BT-34, R-FE3-2) : EM pour un courriel, sinon 0225. Lectures écartées : EM pour tout, 0225 pour tout, un « @ » cherché
  // en tête seulement.
  test('schéma de l’adresse de réception des statuts (BT-34) : EM pour un courriel, 0225 sinon', () => {
    assert.equal(cii.schemaAdresseVendeur('statuts.fe3a@vendeur.example'), 'EM');
    assert.equal(cii.schemaAdresseVendeur('a@b'), 'EM');
    assert.equal(cii.schemaAdresseVendeur('100000009_STATUTS'), '0225');
    assert.equal(cii.schemaAdresseVendeur('100000009'), '0225');
  });

  // § 2 : même borne que le contrôle avant le numéro, type de client copié « B2B France ».
  test('circuit : dansLeCircuit ne retient que le type de client copié « B2B France »', () => {
    assert.equal(controle.dansLeCircuit(modele(sourceComplete())), true);
    for (const typeClient of ['PARTICULIER', 'B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', null]) {
      assert.equal(controle.dansLeCircuit(modele(sourceComplete({ acheteur: { ...ACHETEUR, typeClient } }))), false, String(typeClient));
    }
  });

  // § 3 : seule une pièce émise, qui porte un numéro, a un fichier. Lectures écartées : un fichier sans BT-1, un fichier écrit
  // pour la préfiguration d'un brouillon.
  test('refus : un modèle sans numéro, ou celui d’un brouillon, n’a pas de fichier', () => {
    const message = 'Fichier CII d’une pièce sans numéro : seule une pièce émise a un fichier.';
    assert.throws(() => cii.ecrireCii(modele(sourceComplete({ numero: null }))), { message });
    assert.throws(() => cii.ecrireCii(modele(sourceComplete(), true)), { message });
    assert.throws(() => cii.ecrireCii(modele(sourceComplete({ numero: null }), true)), { message });
  });

  // § 3 (BT-81) : la table reste dans le code ; un moyen sans code n'est jamais écrit tel quel (BT-81 doit être un code UNTDID
  // 4461). Lecture écartée : la valeur d'Iris recopiée dans TypeCode.
  test('refus : un moyen de paiement sans code UNTDID 4461 fait échouer l’écriture, sans fichier partiel', () => {
    for (const moyen of ['TRAITE', 'virement', 'VIREMENT_SEPA']) {
      assert.throws(() => fichier(sourceComplete({ paiement: { moyen, iban: null, bic: null } })), { message: `Moyen de paiement sans code UNTDID 4461 : ${moyen}` });
    }
  });

  // § 3 : décimal fixe, quantités à trois décimales, taux à deux, profil, cadre, schémas, BT-106 = BT-109, BT-115 = BT-112. Le
  // fichier attendu est relu donnée par donnée ; chaque valeur source est distincte. Lectures écartées : SIRET et SIREN
  // échangés (0009 et 0002), TVA du vendeur et de l'acheteur échangées, BT-34 et BT-49 échangés, prix et total confondus,
  // quantité « 2.5 », taux « 20 », BT-23 sans « 1 », date au format AAAA-MM-JJ.
  test('modèle complet : chaque donnée est écrite à sa place, avec son schéma et son format', () => {
    const lu = lecture(fichier(sourceComplete()));
    verifierFormats(lu);
    assert.deepEqual([lu.profil, lu.cadre, lu.numero, lu.codeType, lu.dateEmission, lu.dateEcheance, lu.datePrestation, lu.referenceAchat, lu.periode],
      ['urn:cen.eu:en16931:2017', 'S1', 'F2026-0001', '380', '20261231', '20270130', '20261215', 'BC-12', null]);
    assert.deepEqual(lu.notes, [['PMT', MENTIONS.indemniteForfaitaire], ['PMD', MENTIONS.penalites], ['AAB', MENTIONS.escompte]]);
    assert.deepEqual(lu.vendeur, {
      siretSchema: '0009', siret: '10000000900017', nom: 'TEST Vendeur FE-3a SAS', sirenSchema: '0002', siren: '100000009', nomCommercial: 'TEST Enseigne FE-3a',
      adresseElectroniqueSchema: '0225', adresseElectronique: '100000009_STATUTS', tvaSchema: 'VA', tva: 'FR88100000009',
      adresse: { codePostal: '14000', ligne1: '1 place des Contrats', ligne2: null, ville: 'Caen', pays: 'FR' },
    });
    assert.deepEqual(lu.acheteur, {
      siretSchema: '0009', siret: '20000000800017', nom: 'TEST Acheteur FE-3a SARL', sirenSchema: '0002', siren: '200000008', nomCommercial: null,
      adresseElectroniqueSchema: '0225', adresseElectronique: '200000008_FACTURES', tvaSchema: 'VA', tva: 'FR37200000008',
      adresse: { codePostal: '75008', ligne1: '2 rue du Client', ligne2: 'Bâtiment B', ville: 'Paris', pays: 'FR' },
    });
    assert.deepEqual(lu.lignes, [{
      rang: '1', nom: 'TEST FE-3a main d’œuvre', prixBrut: '64.20', remise: null, prixNet: '64.20', quantite: '2.500', unite: 'HUR',
      taxe: { type: 'VAT', categorie: 'S', taux: '20.00' }, periode: null, total: '160.50',
    }]);
    assert.deepEqual(lu.ventilation, [{ montant: '32.10', type: 'VAT', motif: null, base: '160.50', categorie: 'S', motifCode: null, exigibilite: null, taux: '20.00' }]);
    assert.deepEqual(lu.totaux, { sommeLignes: '160.50', totalHt: '160.50', totalTva: '32.10', deviseTva: 'EUR', totalTtc: '192.60', netAPayer: '192.60' });
    assert.deepEqual(lu.paiement, { code: '30', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP', blocs: ['ram:TypeCode', 'ram:PayeePartyCreditorFinancialAccount', 'ram:PayeeSpecifiedCreditorFinancialInstitution'] });
    assert.equal(lu.lieu, null, 'aucun lieu : aucun BG-15');
    assert.equal(lu.factureAnterieure, null, 'facture : aucun BG-3');
    // Le fichier est une fonction pure du modèle : même modèle, même texte, et le modèle n'est pas modifié.
    const m = modele(sourceComplete());
    const copie = structuredClone(m);
    assert.equal(cii.ecrireCii(m), cii.ecrireCii(m));
    assert.deepEqual(m, copie, 'ecrireCii ne modifie pas le modèle');
  });

  // Échappement (§ 3 : aucune donnée n'est altérée) : & < > " et ' d'une désignation, d'une raison sociale, d'un motif et d'une
  // référence sont échappés, et relus à l'identique. Lectures écartées : texte brut (XML mal formé), double échappement
  // (« &amp;amp; »), caractère retiré.
  test('échappement : & < > " et apostrophe droite d’une désignation, d’une raison sociale, d’une référence et d’un motif sont échappés et relus à l’identique', () => {
    const designation = 'TEST FE-3a <technicien> & "dépannage" l\'après-midi';
    const raison = 'TEST Vendeur & Fils <SAS>';
    const motif = 'TEST motif « E » & <exonération>';
    const reference = 'BC "12" & <A>';
    const xml = fichier(sourceComplete({
      referenceAchat: reference, vendeur: { ...VENDEUR, raisonSociale: raison },
      totalHt: 260.5, totalTva: 32.1, totalTtc: 292.6,
      ventilation: [{ tauxTva: 20, totalHt: 160.5, totalTva: 32.1 }, { tauxTva: 0, totalHt: 100, totalTva: 0 }],
      lignes: [ligneSource({ designation }), ligneSource({ ordre: 1, designation: 'TEST FE-3a exonérée', quantite: 1, prixUnitaireHt: 100, totalHt: 100, tauxTva: 0, uniteCode: 'C62', tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-132', tvaMotifTexte: motif })],
    }));
    assert.ok(xml.includes('TEST FE-3a &lt;technicien&gt; &amp; &quot;dépannage&quot; l&apos;après-midi'), 'désignation échappée');
    assert.ok(xml.includes('TEST Vendeur &amp; Fils &lt;SAS&gt;'), 'raison sociale échappée');
    assert.ok(!xml.includes('&amp;amp;') && !xml.includes('&amp;lt;'), 'aucun double échappement');
    const lu = lecture(xml);
    assert.equal(lu.lignes[0].nom, designation);
    assert.equal(lu.vendeur.nom, raison);
    assert.equal(lu.referenceAchat, reference);
    assert.equal(lu.ventilation.find((v) => v.categorie === 'E').motif, motif);
  });

  // Audit droits et sécurité de #1147 (R1) : XML 1.0 n'admet ni U+0000 à U+0008, U+000B, U+000C, U+000E à U+001F, ni U+FFFE,
  // U+FFFF, ni une moitié de paire de substitution, alors que la saisie d'une ligne ou d'une fiche les admet (tabulation
  // verticale d'un texte collé). Le générateur refuse d'écrire, sans fichier mal formé ; la tabulation, les fins de ligne et les
  // caractères hors du plan de base restent écrits tels quels. Lecture écartée : un fichier rendu avec le caractère brut (mal
  // formé : « PCDATA invalid Char value 11 »), ou le caractère retiré en silence d'une copie figée.
  test('caractère que XML 1.0 n’admet pas (U+000B d’un texte collé) : écriture refusée, sans fichier mal formé ; tabulation, fin de ligne et emoji écrits', () => {
    for (const interdit of ['\u0001', '\u000B', '\u000C', '\u001F', '\uFFFE', '\uFFFF', '\uD800']) {
      assert.throws(() => fichier(sourceComplete({ lignes: [ligneSource({ designation: `TEST FE-3a ligne${interdit}collée` })] })), /ram:Name porte un caractère que XML 1\.0 n’admet pas/, JSON.stringify(interdit));
      assert.throws(() => fichier(sourceComplete({ acheteur: { ...ACHETEUR, raisonSociale: `TEST Acheteur${interdit}FE-3a` } })), /XML 1\.0/, JSON.stringify(interdit));
      assert.throws(() => fichier(sourceComplete({ referenceAchat: `BC${interdit}12` })), /XML 1\.0/, JSON.stringify(interdit));
    }
    const admis = 'TEST FE-3a\tligne\nsur deux lignes 🔧';
    const lu = lecture(fichier(sourceComplete({ lignes: [ligneSource({ designation: admis })] })));
    assert.equal(lu.lignes[0].nom, admis);
  });

  // § 3, BT-8 (avis, question 1) : code 5 sur chaque ApplicableTradeTax d'en-tête quand la pièce porte l'option pour les débits
  // (catégorie S ou M) ; jamais sur une taxe de ligne ; jamais sans l'option, ni pour une facture B (EX-15). Lectures écartées :
  // code posé sur la seule première ventilation, sur les lignes, pour l'option « Non », pour B.
  test('BT-8 : code 5 sur chaque ventilation d’en-tête avec l’option pour les débits (S ou M), jamais sur une ligne, ni sans l’option, ni pour B', () => {
    const deuxTaux = {
      totalHt: 210.5, totalTva: 37.1, totalTtc: 247.6,
      ventilation: [{ tauxTva: 20, totalHt: 160.5, totalTva: 32.1 }, { tauxTva: 10, totalHt: 50, totalTva: 5 }],
      lignes: [ligneSource(), ligneSource({ ordre: 1, designation: 'TEST FE-3a à 10 %', quantite: 1, prixUnitaireHt: 50, totalHt: 50, tauxTva: 10, uniteCode: 'C62' })],
    };
    for (const categorieOperation of ['S', 'M']) {
      const lu = lecture(fichier(sourceComplete({ ...deuxTaux, categorieOperation, optionDebits: 'OUI' })));
      assert.deepEqual(lu.ventilation.map((v) => [v.taux, v.exigibilite]), [['20.00', '5'], ['10.00', '5']], `${categorieOperation} : BT-8 sur chaque ventilation`);
      assert.equal(lu.cadre, `${categorieOperation}1`);
      assert.deepEqual(descendants(un(lu.racine, TX), 'ram:IncludedSupplyChainTradeLineItem').flatMap((l) => descendants(l, 'ram:DueDateTypeCode')), [], 'jamais sur une ligne');
    }
    for (const [categorieOperation, optionDebits] of [['S', 'NON'], ['S', 'NON_RENSEIGNE'], ['B', 'OUI'], ['M', 'NON']]) {
      const lu = lecture(fichier(sourceComplete({ ...deuxTaux, categorieOperation, optionDebits })));
      assert.deepEqual(descendants(lu.racine, 'ram:DueDateTypeCode'), [], `${categorieOperation}, option ${optionDebits} : aucun BT-8`);
    }
  });

  // § 3, BT-81 et BG-17 (avis, questions 2 et 3) : chaque moyen a son code ; IBAN et BIC pour le seul virement ; sans moyen,
  // aucun BG-16. Lectures écartées : 58 ou 59 ; IBAN écrit pour un chèque ; un BG-16 vide sans moyen.
  test('BT-81 : 30 avec IBANID et BICID pour le virement, 20, 48, 10 et 49 sans BG-17 ; sans moyen de paiement, aucun BG-16', () => {
    for (const [moyen, code] of [['CHEQUE', '20'], ['CARTE', '48'], ['ESPECES', '10'], ['PRELEVEMENT', '49']]) {
      const lu = lecture(fichier(sourceComplete({ paiement: { moyen, iban: null, bic: null } })));
      assert.deepEqual(lu.paiement, { code, iban: null, bic: null, blocs: ['ram:TypeCode'] }, moyen);
    }
    // Un IBAN resté dans la source d'un autre moyen n'est pas écrit (BG-17 réservé aux codes 30 et 58).
    assert.deepEqual(lecture(fichier(sourceComplete({ paiement: { moyen: 'CHEQUE', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' } }))).paiement,
      { code: '20', iban: null, bic: null, blocs: ['ram:TypeCode'] });
    assert.deepEqual(lecture(fichier(sourceComplete({ paiement: { moyen: null, iban: null, bic: null } }))).paiement, null);
    assert.deepEqual(descendants(lecture(fichier(sourceComplete({ paiement: { moyen: null, iban: null, bic: null } }))).racine, 'ram:SpecifiedTradeSettlementPaymentMeans'), []);
  });

  // § 3, R-FE3-5 et R-A de FE-2b : BT-147 et BT-148 pour la remise d'une ligne d'échéance ; BT-148 = BT-146 sur toute autre
  // ligne ; BG-26 sur une ligne d'échéance. Montants : base 370,35 €, remise 12,33 €, net 358,02 € (copiés, jamais calculés).
  // Lectures écartées : BT-148 = prix net sur la ligne remisée (358,02), BT-147 omis, BT-147 écrit à 0,00 sur une ligne sans
  // remise, BT-146 = prix brut (370,35).
  test('remise d’une ligne d’échéance : BT-147 et BT-148 copiés, BT-146 = BT-148 − BT-147 ; sans remise, BT-148 = BT-146 et aucun BT-147 ; BG-26 par ligne', () => {
    const remisee = ligneSource({ designation: 'TEST FE-3a abonnement remisé', quantite: 1, prixUnitaireHt: 358.02, totalHt: 358.02, uniteCode: 'C62', echeance: { montantBaseHt: 370.35, remiseHt: 12.33, montantHt: 358.02, debut: '2025-04-01', fin: '2025-06-30' } });
    const pleine = ligneSource({ ordre: 1, designation: 'TEST FE-3a abonnement plein', quantite: 1, prixUnitaireHt: 136.65, totalHt: 136.65, tauxTva: 10, uniteCode: 'C62', echeance: { montantBaseHt: 136.65, remiseHt: 0, montantHt: 136.65, debut: '2025-04-01', fin: '2025-06-30' } });
    const lu = lecture(fichier(sourceComplete({
      origine: 'CONTRAT_RECURRENT', periodeDebut: '2025-04-01', periodeFin: '2025-06-30', datePrestation: '2025-06-30',
      totalHt: 494.67, totalTva: 85.27, totalTtc: 579.94,
      ventilation: [{ tauxTva: 20, totalHt: 358.02, totalTva: 71.6 }, { tauxTva: 10, totalHt: 136.65, totalTva: 13.67 }],
      lignes: [remisee, pleine],
    })));
    verifierFormats(lu);
    assert.deepEqual(lu.lignes.map((l) => [l.prixBrut, l.remise, l.prixNet, l.total, l.periode]), [
      ['370.35', '12.33', '358.02', '358.02', { debut: '20250401', fin: '20250630' }],
      ['136.65', null, '136.65', '136.65', { debut: '20250401', fin: '20250630' }],
    ]);
    assert.deepEqual(lu.periode, { debut: '20250401', fin: '20250630' }, 'BG-14');
  });

  // § 3, BG-15 (R-FE3-6, BR-57) : écrit seulement avec son pays, jamais déduit d'un lieu sans pays. Lectures écartées : BG-15
  // sans CountryID, pays « FR » inventé.
  test('BG-15 : le lieu de livraison n’est écrit qu’avec son pays', () => {
    const lieu = { adresse: '3 chemin du Site', complementAdresse: null, codePostal: '69001', ville: 'Lyon', codePays: 'FR', texte: null };
    assert.deepEqual(lecture(fichier(sourceComplete({ lieu }))).lieu, { codePostal: '69001', ligne1: '3 chemin du Site', ligne2: null, ville: 'Lyon', pays: 'FR' });
    const sansPays = lecture(fichier(sourceComplete({ lieu: { ...lieu, codePays: null } })));
    assert.equal(sansPays.lieu, null);
    assert.deepEqual(descendants(sansPays.racine, 'ram:ShipToTradeParty'), []);
    // Élément de livraison d'en-tête toujours présent (obligatoire au schéma), même vide.
    const vide = lecture(fichier(sourceComplete({ datePrestation: null })));
    assert.deepEqual(un(vide.racine, LIVRAISON).enfants, []);
  });

  // § 3 (BG-3 ; RC-924-B de #925) : avoir 381 avec BT-25 et BT-26 ; facture, même complémentaire d'une échéance, 380 sans BG-3.
  // Lectures écartées : BG-3 écrit pour une facture complémentaire, BT-26 au format udt, avoir 380.
  test('BG-3 : avoir 381 avec le numéro et la date de la facture d’origine ; une facture complémentaire d’échéance reste 380 sans BG-3', () => {
    const avoir = lecture(fichier(sourceComplete({ type: 'AVOIR', numero: 'AV2026-0001', paiement: { moyen: null, iban: null, bic: null }, factureOrigine: { numero: 'F2026-0001', dateEmission: '2026-12-30' } })));
    assert.equal(avoir.codeType, '381');
    assert.deepEqual(avoir.factureAnterieure, { numero: 'F2026-0001', date: '20261230' });
    const document = un(avoir.racine, `${REGLEMENT}/ram:InvoiceReferencedDocument/ram:FormattedIssueDateTime`);
    assert.deepEqual(document.enfants.map((e) => e.nom), ['qdt:DateTimeString'], 'BT-26 en qdt:DateTimeString');
    const complementaire = lecture(fichier(sourceComplete({ origine: 'CONTRAT_RECURRENT', factureOrigine: null })));
    assert.equal(complementaire.codeType, '380');
    assert.equal(complementaire.factureAnterieure, null);
    // Une facture dont la source porterait une origine n'a pas de BG-3 (seul un avoir en a).
    assert.equal(lecture(fichier(sourceComplete({ factureOrigine: { numero: 'F2026-0000', dateEmission: '2026-12-01' } }))).factureAnterieure, null);
  });

  // BR-O-02 : hors champ (O), ni BT-31 ni BT-48 ; motif écrit ; taux omis (BT-119 et BT-152). Lectures écartées : TVA du
  // vendeur ou du client écrite, taux « 0.00 » écrit pour O.
  test('hors champ (O) : ni BT-31 ni BT-48, motif écrit, aucun taux', () => {
    const lu = lecture(fichier(sourceComplete({
      totalHt: 100, totalTva: 0, totalTtc: 100, ventilation: [{ tauxTva: 0, totalHt: 100, totalTva: 0 }],
      lignes: [ligneSource({ quantite: 1, prixUnitaireHt: 100, totalHt: 100, tauxTva: 0, uniteCode: 'C62', tvaCategorie: 'O', tvaMotifCode: 'VATEX-EU-O', tvaMotifTexte: 'TEST hors champ' })],
    })));
    assert.deepEqual([lu.vendeur.tva, lu.acheteur.tva], [null, null]);
    assert.deepEqual(lu.ventilation, [{ montant: '0.00', type: 'VAT', motif: 'TEST hors champ', base: '100.00', categorie: 'O', motifCode: 'VATEX-EU-O', exigibilite: null, taux: null }]);
    assert.deepEqual(lu.lignes[0].taxe, { type: 'VAT', categorie: 'O', taux: null });
  });

  // Avis, question 7 (première condition) et en-tête de fichierCii.ts : chaque montant du fichier est la copie de la pièce,
  // jamais une somme ni un produit recalculés. Le modèle est construit à la main avec des copies qui ne suivent pas les sommes
  // (une pièce émise ne peut pas les porter : contrainte facture_verification_coherence), pour que chaque recalcul se voie ;
  // taux de 2,1 % (taux français non entier). Lectures écartées : BT-106 = Σ BT-131 (160,50 + 10,00 = 170,50, et non 170,51),
  // BT-110 = Σ BT-117 (32,13 + 0,21 = 32,34, et non 32,35), BT-112 = BT-109 + BT-110 (170,51 + 32,35 = 202,86, et non
  // 202,87), BT-117 = BT-116 × BT-119 (160,52 × 20 % = 32,10, et non 32,13), taux tronqué à l'entier (« 2.00 »).
  test('copie sans calcul : BT-106, BT-109, BT-110, BT-112, BT-115, BT-116 et BT-117 recopiés de la pièce même quand ils ne suivent pas les sommes ; taux de 2,1 % écrit « 2.10 »', () => {
    const lu = lecture(fichier(sourceComplete({
      totalHt: 170.51, totalTva: 32.35, totalTtc: 202.87,
      ventilation: [{ tauxTva: 20, totalHt: 160.52, totalTva: 32.13 }, { tauxTva: 2.1, totalHt: 10, totalTva: 0.21 }],
      lignes: [ligneSource(), ligneSource({ ordre: 1, designation: 'TEST FE-3a à 2,1 %', quantite: 1, prixUnitaireHt: 10, totalHt: 10, tauxTva: 2.1, uniteCode: 'C62' })],
    })));
    assert.deepEqual(lu.lignes.map((l) => [l.total, l.taxe.taux]), [['160.50', '20.00'], ['10.00', '2.10']]);
    assert.deepEqual(lu.ventilation.map((v) => [v.taux, v.base, v.montant]), [['20.00', '160.52', '32.13'], ['2.10', '10.00', '0.21']]);
    assert.deepEqual(lu.totaux, { sommeLignes: '170.51', totalHt: '170.51', totalTva: '32.35', deviseTva: 'EUR', totalTtc: '202.87', netAPayer: '202.87' });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// HTTP sur PostgreSQL jetable : pièces émises par l'API, puis fichier lu par fichierCiiDeLaPiece
// ---------------------------------------------------------------------------------------------------------------------------
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe3a');
    const o = outilsFe2b(b);
    let cii; let mc; let controle;
    // Identité de la société : identifiants fictifs des exemples de la FNFE-MPE (SIREN 100000009, SIRET 10000000900017, TVA
    // FR88100000009, clé calculée) ; BT-34 non courriel par défaut ; virement avec IBAN et BIC de test.
    const IBAN = 'FR7630006000011234567890189';
    const BIC = 'AGRIFRPP';
    const BT34 = '100000009_STATUTS';
    const BT34_COURRIEL = 'statuts.fe3a@vendeur.example';
    const SOCIETE = {
      raisonSociale: 'TEST Vendeur FE-3a & Fils SAS', nomCommercial: 'TEST Enseigne FE-3a', siret: '10000000900017', siren: '100000009', tvaIntra: 'FR88100000009',
      adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR', adresseReceptionStatuts: BT34,
      optionDebits: false, moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: BIC,
    };
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    let client; let particulier; let clientUe; let clientHorsUe;
    let uniteHeure; let uniteForfait; let casE; let casO;
    // Fichiers écrits par ce passage : { id, numero, origine, xml, lu } ; relus par le test des montants (question 7).
    const ecrits = [];

    before(async () => {
      cii = await import('../dist/src/domaines/factures/fichierCii.js');
      mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
      controle = await import('../dist/src/domaines/factures/controleFactureElectronique.js');
      // Les fichiers de ce fichier de tests, d'un passage précédent, sont retirés : seuls ceux de ce passage sont validés.
      mkdirSync(SORTIE, { recursive: true });
      for (const nom of readdirSync(SORTIE)) if (nom.startsWith(PREFIXE_FICHIER)) rmSync(join(SORTIE, nom));
      await regler(SOCIETE);
      // Unités et leur correspondance (codes de la liste officielle), dont celle des lignes d'échéance (« période »).
      uniteHeure = o.unite('heure FE-3a');
      uniteForfait = o.unite('forfait FE-3a');
      await o.creerCorrespondance(uniteHeure, 'HUR');
      await o.creerCorrespondance(uniteForfait, 'C62');
      await o.creerCorrespondance('période', 'C62');
      // Cas de TVA à 0 % : exonération (E) au code VATEX-EU-132 de la liste CEF, hors champ (O) au code VATEX-EU-O.
      casE = await o.creerCas('E', { tvaMotifCode: 'VATEX-EU-132' });
      casO = await o.creerCas('O');
      // Client « B2B France » complet : SIREN 200000008, SIRET 20000000800017, TVA FR37200000008, BT-49 SIREN_…, site en France.
      client = await nouveauClient({ typeClient: 'B2B_FRANCE', siren: '200000008', siret: '20000000800017', tvaIntra: 'FR37200000008', adresseFacturationElectronique: '200000008_FACTURES' },
        { adresse: '2 rue du Client', complementAdresse: 'Bâtiment B', codePostal: '75008', ville: 'Paris', codePays: 'FR' });
      particulier = await nouveauClient({ typeClient: 'PARTICULIER' }, { adresse: '4 allée du Particulier', codePostal: '14000', ville: 'Caen', codePays: 'FR' });
      clientUe = await nouveauClient({ typeClient: 'B2B_UE', tvaIntra: 'DE123456789' }, { adresse: '7 Lieferstraße', codePostal: '10115', ville: 'Berlin', codePays: 'DE' });
      clientHorsUe = await nouveauClient({ typeClient: 'B2B_HORS_UE' }, { adresse: '9 rue du Lac', codePostal: '1201', ville: 'Genève', codePays: 'CH' });
    });

    async function nouveauClient(identite, site) {
      const fiche = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST FE-3a ${identite.typeClient} ${b.suffixe()}`, ...identite }), 201);
      await b.ok(b.appeler('post', `/clients/${fiche.id}/sites`, { nom: `TEST Facturation FE-3a ${b.suffixe()}`, estSiteFacturation: true, ...site }), 201);
      return fiche;
    }

    // --- Pièces ---
    const L = (extra = {}) => ({ designation: `TEST FE-3a ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteForfait, ...extra });
    const brouillon = (lignes, pour = client) => o.brouillon(lignes, b.par('SA'), pour);
    const emettre = async (lignes, { pour = client, brouillonExtra } = {}) => {
      const piece = await brouillon(lignes, pour);
      if (brouillonExtra) await b.ok(b.modifierBrouillon(piece.id, brouillonExtra));
      return b.emise(piece.id);
    };
    const lignesDe = (id) => b.sql.query(`SELECT "ordre", "designation", "quantite"::text, "prixUnitaireHt"::text, "tauxTva"::text, "totalHt"::text, "uniteCode", "tvaCategorie", "tvaMotifCode", "tvaMotifTexte"
      FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"`, [id]).then((r) => r.rows);
    const pieceEnBase = (id) => b.sql.query(`SELECT "id", "type", "statut", "numero", "origine", "dateEmission"::date::text AS "dateEmission", "dateEcheance"::date::text AS "dateEcheance",
      "categorieOperation", "optionDebitsEmission", "totalHt"::text, "totalTva"::text, "totalTtc"::text, "clientTypeClient", "paiementMoyenAttendu", "paiementIban", "paiementBic",
      "factureOrigineId", "identiteEmetteurId" FROM "Facture" WHERE "id" = $1`, [id]).then((r) => r.rows[0]);
    const ventilationEnBase = (id) => b.sql.query('SELECT "tauxTva"::text, "totalHt"::text, "totalTva"::text FROM "FactureVentilationTva" WHERE "factureId" = $1 ORDER BY "tauxTva" DESC', [id]).then((r) => r.rows);
    const sansSeparateur = (jour) => (jour ? jour.replace(/-/g, '') : null);
    const nomFichier = (numero) => `${PREFIXE_FICHIER}${numero.replace(/[^A-Za-z0-9._-]/g, '_')}.xml`;

    // Fichier d'une pièce émise du circuit, vérifié puis écrit : modèle complet (aucune donnée obligatoire manquante), même texte
    // que ecrireCii du modèle et dans une transaction, formats, chaque montant égal à la copie en base, identifiants copiés.
    async function fichierVerifie(id, quoi) {
      const modele = await mc.lireModeleCanonique(b.prisma, id);
      assert.ok(modele, `${quoi} : modèle canonique d’une pièce émise`);
      assert.equal(controle.dansLeCircuit(modele), true, `${quoi} : pièce du circuit`);
      assert.deepEqual(mc.donneesObligatoiresManquantes(modele), [], `${quoi} : pièce complète`);
      const xml = await cii.fichierCiiDeLaPiece(b.prisma, id);
      assert.equal(typeof xml, 'string', `${quoi} : fichier écrit`);
      assert.equal(xml, cii.ecrireCii(modele), `${quoi} : fichier = ecrireCii(modèle canonique)`);
      assert.equal(await b.prisma.$transaction((tx) => cii.fichierCiiDeLaPiece(tx, id)), xml, `${quoi} : même fichier lu dans une transaction`);
      const lu = lecture(xml);
      verifierFormats(lu);
      const piece = await pieceEnBase(id);
      const lignes = await lignesDe(id);
      const ventilation = await ventilationEnBase(id);
      assert.equal(lu.profil, 'urn:cen.eu:en16931:2017', `${quoi} : BT-24`);
      assert.deepEqual([lu.numero, lu.codeType, lu.dateEmission, lu.cadre], [piece.numero, piece.type === 'AVOIR' ? '381' : '380', sansSeparateur(piece.dateEmission), `${piece.categorieOperation}1`], `${quoi} : BT-1, BT-3, BT-2, BT-23`);
      // Montants copiés de la pièce, au centime (aucun recalcul).
      assert.deepEqual([lu.totaux.sommeLignes, lu.totaux.totalHt, lu.totaux.totalTva, lu.totaux.totalTtc, lu.totaux.netAPayer], [piece.totalHt, piece.totalHt, piece.totalTva, piece.totalTtc, piece.totalTtc], `${quoi} : BG-22`);
      assert.equal(lu.lignes.length, lignes.length, `${quoi} : une ligne par ligne de la pièce`);
      lu.lignes.forEach((l, i) => {
        const e = lignes[i];
        assert.deepEqual([l.rang, l.nom, l.quantite, l.prixNet, l.total, l.unite], [String(e.ordre + 1), e.designation, e.quantite, e.prixUnitaireHt, e.totalHt, e.uniteCode], `${quoi} : ligne ${i + 1}`);
      });
      assert.deepEqual(lu.ventilation.map((v) => [v.base, v.montant]), ventilation.map((v) => [v.totalHt, v.totalTva]), `${quoi} : BG-23 copiée`);
      // Identifiants : société (copie figée IdentiteEmetteur) et client (copies de la pièce).
      const identite = (await b.sql.query('SELECT "siret", "siren", "tvaIntra", "adresseReceptionStatuts" FROM "IdentiteEmetteur" WHERE "id" = $1', [piece.identiteEmetteurId])).rows[0];
      assert.deepEqual([lu.vendeur.siretSchema, lu.vendeur.siret, lu.vendeur.sirenSchema, lu.vendeur.siren], ['0009', identite.siret, '0002', identite.siren], `${quoi} : BT-29 et BT-30`);
      assert.deepEqual([lu.vendeur.adresseElectroniqueSchema, lu.vendeur.adresseElectronique], [cii.schemaAdresseVendeur(identite.adresseReceptionStatuts), identite.adresseReceptionStatuts], `${quoi} : BT-34`);
      assert.deepEqual([lu.acheteur.siretSchema, lu.acheteur.siret, lu.acheteur.sirenSchema, lu.acheteur.siren, lu.acheteur.adresseElectroniqueSchema, lu.acheteur.adresseElectronique],
        ['0009', '20000000800017', '0002', '200000008', '0225', '200000008_FACTURES'], `${quoi} : BT-46, BT-47, BT-49`);
      const horsChamp = lignes.some((e) => e.tvaCategorie === 'O');
      assert.deepEqual([lu.vendeur.tvaSchema, lu.vendeur.tva, lu.acheteur.tvaSchema, lu.acheteur.tva], horsChamp ? [null, null, null, null] : ['VA', identite.tvaIntra, 'VA', 'FR37200000008'], `${quoi} : BT-31 et BT-48`);
      mkdirSync(SORTIE, { recursive: true });
      writeFileSync(join(SORTIE, nomFichier(piece.numero)), xml);
      ecrits.push({ id, numero: piece.numero, origine: piece.origine, type: piece.type, xml, lu });
      return { xml, lu, piece, lignes };
    }
    const sansFichier = async (id, quoi) => assert.equal(await cii.fichierCiiDeLaPiece(b.prisma, id), null, `${quoi} : aucun fichier`);

    // Facture S de deux taux, virement, sans option pour les débits ; quantités à trois décimales et demi-centime de ligne.
    // Montants (centimes, calcul d'Iris : arrondi de ligne « moitié vers le haut » en entiers exacts, TVA par taux sur la base
    // cumulée) : L1 2,333 × 33,33 = 77,75889 → 77,76 ; L2 1,005 × 1,00 = 1,005 → 1,01 ; L3 3 × 12,50 = 37,50 (10 %). Base 20 %
    // 78,77, TVA 15,754 → 15,75 ; base 10 % 37,50, TVA 3,75 ; HT 116,27, TVA 19,50, TTC 135,77.
    // Lectures écartées dans le fichier : un total de ligne recalculé par flottant (1,005.toFixed(2) = « 1.00 », 77,75889
    // tronqué « 77.75 »), une quantité à deux décimales (« 2.33 », écart de 0,10 € au test de la question 7), BT-8 posé pour
    // l'option « Non ». Non écartés ici (même valeur sur une pièce émise) : BT-106 ou BT-109 recalculés (test « copie sans
    // calcul »), TVA par ligne (15,55 + 0,20 = 15,75).
    test('facture S de deux taux, virement, sans option pour les débits : profil, cadre S1, schémas, montants copiés, 30 avec IBANID et BICID, aucun BT-8 ni BG-15', async () => {
      const designation = 'TEST FE-3a main d’œuvre <technicien> & "dépannage"';
      const f = await emettre([
        L({ designation, quantite: 2.333, prixUnitaireHt: 33.33, unite: uniteHeure }),
        L({ designation: 'TEST FE-3a demi-centime', quantite: 1.005, prixUnitaireHt: 1 }),
        L({ designation: 'TEST FE-3a fournitures à 10 %', quantite: 3, prixUnitaireHt: 12.5, tauxTva: 10 }),
      ], { brouillonExtra: { referenceAchat: 'BC-FE3a & <12>', datePrestation: fr(b.jour) } });
      const { xml, lu, piece } = await fichierVerifie(f.id, 'facture S');
      assert.deepEqual([piece.totalHt, piece.totalTva, piece.totalTtc], ['116.27', '19.50', '135.77'], 'montants de la pièce (calcul d’Iris)');
      assert.deepEqual(lu.lignes.map((l) => [l.quantite, l.prixNet, l.prixBrut, l.remise, l.total, l.unite, l.taxe.categorie, l.taxe.taux]), [
        ['2.333', '33.33', '33.33', null, '77.76', 'HUR', 'S', '20.00'],
        ['1.005', '1.00', '1.00', null, '1.01', 'C62', 'S', '20.00'],
        ['3.000', '12.50', '12.50', null, '37.50', 'C62', 'S', '10.00'],
      ]);
      assert.deepEqual(lu.ventilation.map((v) => [v.categorie, v.taux, v.base, v.montant, v.exigibilite]), [['S', '20.00', '78.77', '15.75', null], ['S', '10.00', '37.50', '3.75', null]]);
      assert.deepEqual(lu.totaux, { sommeLignes: '116.27', totalHt: '116.27', totalTva: '19.50', deviseTva: 'EUR', totalTtc: '135.77', netAPayer: '135.77' });
      assert.equal(lu.cadre, 'S1');
      assert.deepEqual(lu.paiement, { code: '30', iban: IBAN, bic: BIC, blocs: ['ram:TypeCode', 'ram:PayeePartyCreditorFinancialAccount', 'ram:PayeeSpecifiedCreditorFinancialInstitution'] });
      assert.deepEqual(descendants(lu.racine, 'ram:DueDateTypeCode'), [], 'option « Non » : aucun BT-8');
      assert.equal(lu.lieu, null, 'hors affaire, sans lieu : aucun BG-15');
      assert.equal(lu.factureAnterieure, null);
      assert.deepEqual([lu.referenceAchat, lu.datePrestation, lu.dateEcheance], ['BC-FE3a & <12>', sansSeparateur(b.jour), sansSeparateur(piece.dateEcheance)]);
      assert.equal(lu.lignes[0].nom, designation);
      assert.ok(xml.includes('TEST FE-3a main d’œuvre &lt;technicien&gt; &amp; &quot;dépannage&quot;'), 'désignation échappée');
      assert.ok(xml.includes('TEST Vendeur FE-3a &amp; Fils SAS'), 'raison sociale de la société échappée');
      assert.deepEqual(lu.notes.map(([code]) => code), ['PMT', 'PMD', 'AAB'], 'notes des mentions légales publiées');
      assert.deepEqual([lu.vendeur.adresseElectroniqueSchema, lu.vendeur.adresseElectronique], ['0225', BT34], 'BT-34 non courriel : 0225');
    });

    // BT-8 (avis, question 1 ; EX-15) : option « Oui » copiée à l'émission, code 5 sur chaque ventilation d'en-tête d'une facture
    // S, jamais sur une ligne ; une facture B émise sous la même option n'en porte aucun. Lectures écartées : code sur la seule
    // première ventilation, sur une ligne, pour B ; option lue des réglages du jour au lieu de la copie (la facture S garde son
    // BT-8 une fois l'option revenue à « Non »).
    test('option pour les débits copiée « Oui » : facture S, BT-8 = 5 sur chaque ventilation d’en-tête et jamais sur une ligne ; facture B sous la même option, aucun BT-8', async () => {
      let s; let bien;
      try {
        await regler({ optionDebits: true });
        s = await emettre([L({ designation: 'TEST FE-3a débits à 20 %', quantite: 2, prixUnitaireHt: 45.67 }), L({ designation: 'TEST FE-3a débits à 10 %', quantite: 1, prixUnitaireHt: 19.99, tauxTva: 10 })]);
        bien = await emettre([L({ designation: 'TEST FE-3a article sous l’option', nature: 'ARTICLE', quantite: 4, prixUnitaireHt: 2.5 })]);
      } finally {
        await regler({ optionDebits: false });
      }
      const debits = await fichierVerifie(s.id, 'facture S avec l’option');
      assert.equal(debits.piece.optionDebitsEmission, 'OUI');
      assert.deepEqual(debits.lu.ventilation.map((v) => [v.taux, v.exigibilite]), [['20.00', '5'], ['10.00', '5']]);
      for (const ligne of chemin(debits.lu.racine, `${TX}/ram:IncludedSupplyChainTradeLineItem`)) assert.deepEqual(descendants(ligne, 'ram:DueDateTypeCode'), [], 'jamais sur une ligne');
      const articles = await fichierVerifie(bien.id, 'facture B avec l’option');
      assert.deepEqual([articles.piece.optionDebitsEmission, articles.lu.cadre], ['OUI', 'B1']);
      assert.deepEqual(descendants(articles.lu.racine, 'ram:DueDateTypeCode'), [], 'facture B : aucun BT-8');
      // Copie figée : l'option revenue à « Non » ne retire pas le BT-8 de la facture S.
      assert.equal(await cii.fichierCiiDeLaPiece(b.prisma, s.id), debits.xml);
    });

    // BT-81 (avis, questions 2 et 3) : chèque 20 sans BG-17, même avec un IBAN dans les réglages ; facture B (articles), cadre B1 ;
    // grand montant écrit sans séparateur ni exposant. Montant : 999,999 × 9 999,99 = 9 999 980,00001 → 9 999 980,00 € HT ; TVA
    // 1 999 996,00 € ; TTC 11 999 976,00 €. Lectures écartées : « 9 999 980,00 » ou « 9.99998e6 », IBAN écrit pour un chèque.
    test('facture B payée par chèque : code 20 sans IBAN ni BIC, cadre B1, grand montant en décimal fixe', async () => {
      let f;
      try {
        await regler({ moyenPaiementAttendu: 'CHEQUE' });
        f = await emettre([L({ designation: 'TEST FE-3a matériel', nature: 'ARTICLE', quantite: 999.999, prixUnitaireHt: 9999.99 })]);
      } finally {
        await regler({ moyenPaiementAttendu: 'VIREMENT' });
      }
      const { lu, piece } = await fichierVerifie(f.id, 'facture B, chèque');
      assert.deepEqual([piece.paiementMoyenAttendu, piece.paiementIban, piece.paiementBic], ['CHEQUE', null, null]);
      assert.deepEqual(lu.paiement, { code: '20', iban: null, bic: null, blocs: ['ram:TypeCode'] });
      assert.equal(lu.cadre, 'B1');
      assert.deepEqual([lu.lignes[0].quantite, lu.lignes[0].prixNet, lu.lignes[0].total], ['999.999', '9999.99', '9999980.00']);
      assert.deepEqual([lu.totaux.totalHt, lu.totaux.totalTva, lu.totaux.totalTtc], ['9999980.00', '1999996.00', '11999976.00']);
    });

    // BT-81 : carte 48, espèces 10, prélèvement 49 (et non 59, BT-89 et BT-90 manquent), chacun sans BG-17 ; sans moyen de
    // paiement dans les réglages, aucun BG-16 (cadrage, § 3).
    test('cartes, espèces, prélèvement : codes 48, 10 et 49 sans BG-17 ; sans moyen de paiement, aucun BG-16', async () => {
      for (const [moyen, code] of [['CARTE', '48'], ['ESPECES', '10'], ['PRELEVEMENT', '49'], [null, null]]) {
        let f;
        try {
          await regler({ moyenPaiementAttendu: moyen });
          f = await emettre([L({ designation: `TEST FE-3a paiement ${moyen ?? 'non renseigné'}`, quantite: 1.5, prixUnitaireHt: 80.01 })]);
        } finally {
          await regler({ moyenPaiementAttendu: 'VIREMENT' });
        }
        const { lu, piece } = await fichierVerifie(f.id, `paiement ${moyen}`);
        assert.equal(piece.paiementMoyenAttendu, moyen);
        assert.deepEqual(lu.paiement, code ? { code, iban: null, bic: null, blocs: ['ram:TypeCode'] } : null, `${moyen} : BG-16`);
      }
    });

    // Ligne à 0 % E d'un cas de TVA à 0 % au code VATEX-EU-132, avec une ligne S : ventilation E avec motif (BT-120, BT-121) et
    // taux 0.00, TVA du vendeur et du client présentes. Lectures écartées : motif omis, taux omis pour E, catégorie S sur la
    // ligne à 0 %.
    test('ligne à 0 % exonérée (E, VATEX-EU-132) et ligne à 20 % : deux ventilations, motif et code du cas copiés, taux 0.00', async () => {
      const f = await emettre([L({ designation: 'TEST FE-3a prestation taxée', quantite: 1, prixUnitaireHt: 250 }), L({ designation: 'TEST FE-3a formation exonérée', quantite: 2, prixUnitaireHt: 75.5, tauxTva: 0, casTvaZeroId: casE.id })]);
      const { lu } = await fichierVerifie(f.id, 'ligne E');
      assert.deepEqual(lu.ventilation.map((v) => [v.categorie, v.taux, v.base, v.montant, v.motifCode, v.motif]), [
        ['S', '20.00', '250.00', '50.00', null, null],
        ['E', '0.00', '151.00', '0.00', 'VATEX-EU-132', casE.tvaMotifTexte],
      ]);
      assert.deepEqual(lu.lignes.map((l) => [l.taxe.categorie, l.taxe.taux]), [['S', '20.00'], ['E', '0.00']]);
    });

    // BR-O-02 : facture hors champ (O) ; ni BT-31 ni BT-48 ; motif écrit ; taux omis.
    test('facture hors champ (O) : ni TVA du vendeur (BT-31) ni du client (BT-48), motif du cas écrit, aucun taux', async () => {
      const f = await emettre([L({ designation: 'TEST FE-3a débours hors champ', quantite: 1, prixUnitaireHt: 42.42, tauxTva: 0, casTvaZeroId: casO.id })]);
      const { lu } = await fichierVerifie(f.id, 'facture O');
      assert.deepEqual(lu.ventilation, [{ montant: '0.00', type: 'VAT', motif: casO.tvaMotifTexte, base: '42.42', categorie: 'O', motifCode: 'VATEX-EU-O', exigibilite: null, taux: null }]);
      assert.deepEqual(descendants(lu.racine, 'ram:SpecifiedTaxRegistration'), [], 'aucun numéro de TVA');
    });

    // BT-34 (R-FE3-2) : courriel, schéma EM ; la facture émise avant le changement garde 0225 (copie figée de l'identité).
    test('adresse de réception des statuts (BT-34) en courriel : schéma EM ; une facture émise avant garde 0225', async () => {
      const avant = await emettre([L({ designation: 'TEST FE-3a BT-34 non courriel' })]);
      const fichierAvant = await fichierVerifie(avant.id, 'BT-34 0225');
      assert.deepEqual([fichierAvant.lu.vendeur.adresseElectroniqueSchema, fichierAvant.lu.vendeur.adresseElectronique], ['0225', BT34]);
      let f;
      try {
        await regler({ adresseReceptionStatuts: BT34_COURRIEL });
        f = await emettre([L({ designation: 'TEST FE-3a BT-34 courriel' })]);
      } finally {
        await regler({ adresseReceptionStatuts: BT34 });
      }
      const { lu } = await fichierVerifie(f.id, 'BT-34 EM');
      assert.deepEqual([lu.vendeur.adresseElectroniqueSchema, lu.vendeur.adresseElectronique], ['EM', BT34_COURRIEL]);
      assert.equal(await cii.fichierCiiDeLaPiece(b.prisma, avant.id), fichierAvant.xml, 'facture émise avant : inchangée');
    });

    // BG-15 (R-FE3-6) : facture d'une intervention sur un site en France, lieu copié avec son pays.
    test('facture d’une intervention sur un site : BG-15 écrit avec le pays du site', async () => {
      const site = await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Site FE-3a ${b.suffixe()}`, adresse: '3 chemin du Site', codePostal: '69001', ville: 'Lyon', codePays: 'FR' }), 201);
      const intervention = await b.ok(b.appeler('post', '/interventions', { clientId: client.id, titre: `TEST FE-3a intervention ${b.suffixe()}`, siteId: site.id }), 201);
      const piece = await b.ok(b.appeler('post', '/factures', {
        clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'INTERVENTION', interventionId: intervention.id,
        lignes: [L({ designation: 'TEST FE-3a dépannage sur site', quantite: 1.25, prixUnitaireHt: 60 })],
      }), 201);
      await b.ok(b.modifierBrouillon(piece.id, { datePrestation: fr(b.jour) }));
      const f = await b.emise(piece.id);
      const { lu } = await fichierVerifie(f.id, 'intervention');
      assert.deepEqual(lu.lieu, { codePostal: '69001', ligne1: '3 chemin du Site', ligne2: null, ville: 'Lyon', pays: 'FR' });
    });

    // BG-3 (EX-21) : avoir partiel d'une facture de deux taux, puis avoir total d'une autre : 381, BT-25 et BT-26 de la facture
    // d'origine, montants de l'avoir copiés (positifs), aucun BG-16 (l'avoir n'a pas de bloc paiement, FE-2a-2 Q4 A). Avoir
    // partiel : 1 × 40,00 € à 20 % et 1 × 10,00 € à 10 % : HT 50,00, TVA 8,00 + 1,00 = 9,00, TTC 59,00. Lectures écartées : 380,
    // BG-3 absent ou au numéro de l'avoir, date de l'avoir en BT-26, montants négatifs.
    test('avoirs partiel et total : 381 avec BG-3 (numéro et date de la facture d’origine), montants positifs copiés, aucun BG-16', async () => {
      const origine = await emettre([L({ designation: 'TEST FE-3a origine à 20 %', quantite: 2, prixUnitaireHt: 50 }), L({ designation: 'TEST FE-3a origine à 10 %', quantite: 1, prixUnitaireHt: 30, tauxTva: 10 })]);
      const partiel = await b.ok(o.avoirPartiel(origine.id, [
        { designation: 'TEST FE-3a geste à 20 %', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 40, tauxTva: 20, unite: uniteForfait },
        { designation: 'TEST FE-3a geste à 10 %', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 10, unite: uniteForfait },
      ]), 201);
      const lu = (await fichierVerifie(partiel.id, 'avoir partiel')).lu;
      assert.deepEqual([lu.codeType, lu.factureAnterieure], ['381', { numero: origine.numero, date: sansSeparateur((await pieceEnBase(origine.id)).dateEmission) }]);
      assert.deepEqual([lu.totaux.totalHt, lu.totaux.totalTva, lu.totaux.totalTtc], ['50.00', '9.00', '59.00']);
      assert.equal(lu.paiement, null, 'avoir : aucun BG-16');
      const autre = await emettre([L({ designation: 'TEST FE-3a à annuler', quantite: 3, prixUnitaireHt: 33.33 }), L({ designation: 'TEST FE-3a exonérée à annuler', quantite: 1, prixUnitaireHt: 20, tauxTva: 0, casTvaZeroId: casE.id })]);
      const total = (await b.ok(b.avoirTotal(autre.id))).avoir;
      const luTotal = (await fichierVerifie(total.id, 'avoir total')).lu;
      const origineTotal = await pieceEnBase(autre.id);
      assert.deepEqual([luTotal.codeType, luTotal.factureAnterieure], ['381', { numero: autre.numero, date: sansSeparateur(origineTotal.dateEmission) }]);
      assert.deepEqual([luTotal.totaux.totalHt, luTotal.totaux.totalTva, luTotal.totaux.totalTtc], [origineTotal.totalHt, origineTotal.totalTva, origineTotal.totalTtc], 'avoir total : montants de la facture');
      assert.deepEqual(luTotal.ventilation.map((v) => [v.categorie, v.motifCode]), [['S', null], ['E', 'VATEX-EU-132']]);
    });

    // Cadrage, § 6 (« TVA différentielle d'un avoir partiel de #522 à 1 centime au plus ») et exemple de l'avis sur le cadrage,
    // § 3 : facture 1 × 10,03 € HT à 5,5 % (TVA 0,55 €) ; avoir partiel 1 × 5,01 € (TVA 0,28 €), puis 1 × 5,02 € (TVA
    // différentielle 0,55 − 0,28 = 0,27 €, contre 0,28 € par le calcul direct 5,02 × 5,5 % = 0,2761). Le fichier du second avoir
    // recopie la TVA figée 0,27 € (BT-117 et BT-110) ; il est écrit pour la validation officielle (BR-S-09 et BR-CO-17 tolèrent
    // une unité). Lectures écartées : BT-117 recalculé (0,28 € ; BR-CO-14 en échec), taux tronqué à l'entier (« 5.00 » : BR-S-09
    // le laisse passer, BR-FR-16 le refuse, pourvu qu'un fichier à 5,5 % soit écrit).
    test('avoirs partiels successifs d’une facture à 5,5 % (#522) : TVA différentielle 0,27 € du second avoir copiée, taux « 5.50 »', async () => {
      // Compte de TVA du taux de 5,5 % (le banc ne paramètre que 20 % et 10 %).
      const tva55 = await b.ok(b.appeler('post', '/comptabilite/comptes', { code: '445715', libelle: 'TEST TVA 5,5 FE-3a', nature: 'TVA' }), 201);
      await b.ok(b.appeler('put', '/comptabilite/tva/5.5', { compteId: tva55.id, motif: 'TEST paramétrage comptable du taux de 5,5 % (FE-3a)' }));
      const origine = await emettre([L({ designation: 'TEST FE-3a à 5,5 %', quantite: 1, prixUnitaireHt: 10.03, tauxTva: 5.5 })]);
      const luOrigine = (await fichierVerifie(origine.id, 'facture à 5,5 %')).lu;
      assert.deepEqual(luOrigine.ventilation.map((v) => [v.categorie, v.taux, v.base, v.montant]), [['S', '5.50', '10.03', '0.55']]);
      assert.deepEqual(luOrigine.lignes.map((l) => l.taxe.taux), ['5.50']);
      const geste = (prixUnitaireHt) => [{ designation: `TEST FE-3a geste à 5,5 % ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt, tauxTva: 5.5, unite: uniteForfait }];
      const premier = await b.ok(o.avoirPartiel(origine.id, geste(5.01)), 201);
      const luPremier = (await fichierVerifie(premier.id, 'premier avoir à 5,5 %')).lu;
      assert.deepEqual(luPremier.ventilation.map((v) => [v.taux, v.base, v.montant]), [['5.50', '5.01', '0.28']]);
      const second = await b.ok(o.avoirPartiel(origine.id, geste(5.02)), 201);
      const luSecond = (await fichierVerifie(second.id, 'second avoir à 5,5 %, TVA différentielle')).lu;
      assert.deepEqual(luSecond.ventilation.map((v) => [v.taux, v.base, v.montant]), [['5.50', '5.02', '0.27']]);
      assert.deepEqual([luSecond.totaux.totalHt, luSecond.totaux.totalTva, luSecond.totaux.totalTtc, luSecond.totaux.netAPayer], ['5.02', '0.27', '5.29', '5.29']);
      assert.deepEqual(luSecond.lignes.map((l) => [l.prixNet, l.total, l.taxe.taux]), [['5.02', '5.02', '5.50']]);
    });

    // R-FE3-5 et R-A de FE-2b : facture d'échéance d'un abonnement trimestriel remisé (3,33 %), 2e trimestre 2025. L1 : 1 ×
    // 123,45 € par mois à 20 % : base 370,35 €, net arrondi(370,35 × 0,9667) = arrondi(358,017345) = 358,02 €, remise 12,33 € ;
    // L2 : 1 × 45,55 € par mois à 10 %, prix de période saisi 136,65 € (= 3 × 45,55) : net 136,65 €, sans remise. Chaque montant
    // du fichier est la copie de l'échéance facturée. Lectures écartées : BT-148 = BT-146 sur L1 (358,02), BT-147 écrit 0.00 sur
    // L2, BT-146 = prix brut (370,35), période de ligne absente, quantité autre que 1.
    test('facture d’échéance d’un abonnement remisé : BT-147 et BT-148 sur la ligne remisée seule, BT-148 = BT-146 sur l’autre, BG-26 sur chaque ligne, BG-14', async () => {
      const contrat = await b.creerContrat({ client, type: 'ABONNEMENT', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', tauxRemise: '3.33', lignes: [
        b.ligne({ designation: 'TEST FE-3a abonnement remisé', prixUnitaireHt: '123.45' }),
        b.ligne({ designation: 'TEST FE-3a abonnement plein', prixUnitaireHt: '45.55', tauxTva: '10', prixPeriodeHt: '136.65' }),
      ] });
      const facture = await b.facturer(contrat.id, '2025-04-01');
      const echeances = await b.echeancesDeFacture(facture.id);
      assert.deepEqual(echeances.map((e) => [e.montantBaseHt, e.remiseHt, e.montantHt]).sort(), [['136.65', '0.00', '136.65'], ['370.35', '12.33', '358.02']], 'échéances figées (calcul d’Iris)');
      const f = await b.emise(facture.id);
      const { lu } = await fichierVerifie(f.id, 'échéance remisée');
      const parNom = Object.fromEntries(lu.lignes.map((l) => [l.nom.startsWith('TEST FE-3a abonnement remisé') ? 'remisee' : 'pleine', l]));
      assert.deepEqual([parNom.remisee.quantite, parNom.remisee.prixBrut, parNom.remisee.remise, parNom.remisee.prixNet, parNom.remisee.total], ['1.000', '370.35', '12.33', '358.02', '358.02']);
      assert.deepEqual([parNom.pleine.quantite, parNom.pleine.prixBrut, parNom.pleine.remise, parNom.pleine.prixNet, parNom.pleine.total], ['1.000', '136.65', null, '136.65', '136.65']);
      for (const l of lu.lignes) assert.deepEqual([l.periode, l.unite], [{ debut: '20250401', fin: '20250630' }, 'C62'], `ligne ${l.rang} : BG-26`);
      assert.deepEqual(lu.periode, { debut: '20250401', fin: '20250630' }, 'BG-14');
      assert.equal(lu.factureAnterieure, null);
      assert.equal(lu.codeType, '380');
      // V-6 de l'avis du 14-12-2026 (avis sur le cadrage, § 2.2) : l'avoir total de cette facture ne recopie que le net, sans
      // BT-147, avec BT-148 = BT-146 (R-FE3-5). Lecture écartée : BT-147 et BT-148 de l'échéance reportés sur l'avoir.
      const avoir = (await b.ok(b.avoirTotal(f.id))).avoir;
      const luAvoir = (await fichierVerifie(avoir.id, 'avoir total d’une échéance remisée')).lu;
      const avoirParNom = Object.fromEntries(luAvoir.lignes.map((l) => [l.nom.startsWith('TEST FE-3a abonnement remisé') ? 'remisee' : 'pleine', l]));
      assert.deepEqual([avoirParNom.remisee.prixBrut, avoirParNom.remisee.remise, avoirParNom.remisee.prixNet, avoirParNom.remisee.total], ['358.02', null, '358.02', '358.02']);
      assert.deepEqual([luAvoir.codeType, luAvoir.totaux.totalHt], ['381', '494.67']);
    });

    // RC-924-B de #925 : facture complémentaire d'une échéance (lot CR-S3) : 380, sans BG-3 ni mention de l'origine. Abonnement
    // mensuel, L1 1 × 100,00 € par mois ; mai 2025 facturé et émis ; L2 1 × 31,00 € par mois ajoutée au 10-05-2025 : part de mai
    // 31,00 × 22/31 = 22,00 € HT. Lectures écartées : BG-3 vers la facture de mai, 381, période de ligne du mois entier.
    test('facture complémentaire d’une échéance : 380 sans BG-3, période de la ligne ajoutée', async () => {
      const contrat = await b.creerContrat({ client, lignes: [b.ligne({ designation: 'TEST FE-3a abonnement mensuel', prixUnitaireHt: '100' })] });
      const mai = await b.facturer(contrat.id, '2025-05-01');
      const maiEmise = await b.emise(mai.id);
      await fichierVerifie(maiEmise.id, 'échéance de mai');
      await b.ok(b.ajouterLigne(contrat.id, b.ligne({ designation: 'TEST FE-3a ligne ajoutée', prixUnitaireHt: '31', dateDebut: '10-05-2025' })), 201);
      const apercu = await b.ok(b.apercu(contrat.id, '2025-05-01'));
      assert.equal(apercu.complementaire, true, 'aperçu d’une facture complémentaire');
      const complement = await b.facturer(contrat.id, '2025-05-01');
      const f = await b.emise(complement.id);
      const { lu, piece } = await fichierVerifie(f.id, 'facture complémentaire');
      assert.deepEqual([lu.codeType, lu.factureAnterieure, piece.factureOrigineId], ['380', null, null]);
      assert.deepEqual(lu.lignes.map((l) => [l.total, l.periode]), [['22.00', { debut: '20250510', fin: '20250531' }]]);
      assert.deepEqual(descendants(lu.racine, 'ram:InvoiceReferencedDocument'), []);
    });

    // § 2 : hors du circuit, aucun fichier : facture d'un particulier, d'un client B2B UE ou hors UE, leur avoir, un brouillon
    // « B2B France », une pièce inconnue. Lectures écartées : circuit lu de la fiche du jour, fichier écrit pour un brouillon.
    test('hors du circuit : particulier, B2B UE, B2B hors UE (factures et avoir), brouillon « B2B France » et pièce inconnue n’ont aucun fichier', async () => {
      const prestation = () => [L({ designation: `TEST FE-3a hors circuit ${b.suffixe()}`, quantite: 1, prixUnitaireHt: 10 })];
      const avecDate = { brouillonExtra: { datePrestation: fr(b.jour) } };
      const fParticulier = await emettre(prestation(), { pour: particulier, ...avecDate });
      const fUe = await emettre(prestation(), { pour: clientUe, ...avecDate });
      const fHorsUe = await emettre(prestation(), { pour: clientHorsUe, ...avecDate });
      for (const [f, type] of [[fParticulier, 'PARTICULIER'], [fUe, 'B2B_UE'], [fHorsUe, 'B2B_HORS_UE']]) {
        assert.equal((await pieceEnBase(f.id)).clientTypeClient, type, `type copié ${type}`);
        assert.ok(await mc.lireModeleCanonique(b.prisma, f.id), `${type} : modèle d’une pièce émise`);
        await sansFichier(f.id, `facture ${type}`);
      }
      const avoir = (await b.ok(b.avoirTotal(fParticulier.id))).avoir;
      await sansFichier(avoir.id, 'avoir d’un particulier');
      const enCours = await brouillon(prestation());
      assert.equal(await mc.lireModeleCanonique(b.prisma, enCours.id), null, 'brouillon : aucun modèle de pièce émise');
      await sansFichier(enCours.id, 'brouillon « B2B France »');
      await sansFichier(randomUUID(), 'pièce inconnue');
    });

    // § 3, « Source unique », et règle des documents figés : le fichier d'une facture est le même avant et après un règlement,
    // après un avoir partiel, et après tout changement de la société (raison sociale, BT-34, IBAN, moyen de paiement, option pour
    // les débits), de la fiche du client (raison sociale, BT-49, type de client, adresse), du cas de TVA à 0 %, de la
    // correspondance d'unité et des mentions légales. Une facture émise pendant que le client n'est plus « B2B France » n'a pas
    // de fichier (circuit lu de la copie à l'émission). Lectures écartées : fichier lu des réglages ou de la fiche du jour, BT-115
    // diminué des règlements ou des avoirs, BT-113 écrit après un règlement.
    test('copie figée : le fichier est identique après un règlement, un avoir partiel et tout changement de la société, de la fiche du client, d’un cas de TVA à 0 %, d’une unité ou des mentions légales', async () => {
      const uniteCopiee = o.unite('jour FE-3a');
      const correspondance = await o.creerCorrespondance(uniteCopiee, 'DAY');
      const f = await emettre([
        L({ designation: 'TEST FE-3a copie figée', quantite: 2, prixUnitaireHt: 123.45, unite: uniteCopiee }),
        L({ designation: 'TEST FE-3a copie figée exonérée', quantite: 1, prixUnitaireHt: 10, tauxTva: 0, casTvaZeroId: casE.id }),
      ]);
      const { xml } = await fichierVerifie(f.id, 'facture de la copie figée');
      const relu = async (quoi) => assert.equal(await cii.fichierCiiDeLaPiece(b.prisma, f.id), xml, `fichier inchangé après ${quoi}`);
      await b.ok(b.appeler('post', '/reglements', { clientId: client.id, dateReglement: fr(b.jour), montant: 100, moyen: 'VIREMENT', affectations: [{ factureId: f.id, montant: 100 }] }), 201);
      await relu('un règlement de 100,00 €');
      await b.ok(o.avoirPartiel(f.id, [{ designation: 'TEST FE-3a geste copie figée', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 20, tauxTva: 20, unite: uniteForfait }]), 201);
      await relu('un avoir partiel');
      try {
        await regler({ raisonSociale: 'TEST Autre raison sociale FE-3a', adresseReceptionStatuts: BT34_COURRIEL, iban: 'FR1420041010050500013M02606', bic: 'PSSTFRPPPAR', moyenPaiementAttendu: 'CHEQUE', optionDebits: true, nomCommercial: 'TEST Autre enseigne' });
        await relu('un changement de la société');
      } finally {
        await regler(SOCIETE);
      }
      await b.ok(b.appeler('put', `/clients/${client.id}`, { raisonSociale: 'TEST Autre client FE-3a', adresseFacturationElectronique: '200000008_AUTRE' }));
      await relu('un changement de la fiche du client');
      casE = await o.modifierCas(casE, { tvaMotifTexte: 'TEST motif modifié FE-3a', tvaMotifCode: 'VATEX-EU-132-1A' });
      await relu('un changement du cas de TVA à 0 %');
      await b.ok(o.modifierCorrespondance(correspondance.id, uniteCopiee, 'HUR'));
      await relu('un changement de la correspondance d’unité');
      await b.publierMentions({ nom: 'mentions FE-3a modifiées' });
      await relu('une nouvelle version des mentions légales');
      // Type de client changé après l'émission : la facture garde son fichier ; une facture émise sous le nouveau type n'en a pas.
      try {
        await b.ok(b.appeler('put', `/clients/${client.id}`, { typeClient: 'B2B_HORS_UE' }));
        await relu('un changement du type de client');
        const horsCircuit = await emettre([L({ designation: 'TEST FE-3a émise hors circuit' })], { brouillonExtra: { datePrestation: fr(b.jour) } });
        assert.equal((await pieceEnBase(horsCircuit.id)).clientTypeClient, 'B2B_HORS_UE');
        await sansFichier(horsCircuit.id, 'facture émise pour le client devenu « B2B hors UE »');
      } finally {
        await b.ok(b.appeler('put', `/clients/${client.id}`, { typeClient: 'B2B_FRANCE', raisonSociale: `TEST FE-3a B2B_FRANCE ${b.suffixe()}`, adresseFacturationElectronique: '200000008_FACTURES' }));
      }
      await relu('le retour de la fiche du client');
    });

    // Avis de l'expert-comptable sur le cadrage, question 7 (test de CI recommandé, sans refus) : sur chaque ligne de chaque
    // fichier écrit par ce passage, |BT-129 × BT-146 − BT-131| ≤ 0,01 € ; égalité exacte sur les lignes d'échéance (quantité 1) ;
    // BT-146 = BT-148 − BT-147 au centime (BT-147 absent vaut 0) ; et, au centime, Σ BT-131 = BT-106, Σ BT-116 = BT-109,
    // Σ BT-117 = BT-110, BT-109 + BT-110 = BT-112. Lectures écartées : quantité écrite à deux décimales (2,33 × 33,33 = 77,66,
    // écart 0,10 €), prix brut écrit en BT-146 sur une ligne remisée (370,35 au lieu de 358,02), BT-147 omis (358,02 ≠ 370,35),
    // BT-148 = prix net sur une ligne remisée (358,02 − 12,33 ≠ 358,02), total de ligne TTC en BT-131.
    test('montants (avis, question 7) : sur chaque ligne de chaque fichier écrit, |BT-129 × BT-146 − BT-131| ≤ 0,01 €, égalité exacte sur les lignes d’échéance, BT-146 = BT-148 − BT-147, et totaux d’en-tête égaux aux sommes', () => {
      assert.ok(ecrits.length >= 15, `fichiers écrits par ce passage : ${ecrits.length}`);
      const origines = new Set(ecrits.map((e) => e.origine));
      assert.ok(origines.has('CONTRAT_RECURRENT') && origines.has('HORS_AFFAIRE') && origines.has('INTERVENTION'), `origines couvertes : ${[...origines].join(', ')}`);
      assert.ok(ecrits.some((e) => e.type === 'AVOIR'), 'au moins un avoir');
      let lignesEcheance = 0; let lignesRemisees = 0;
      for (const { numero, origine, lu } of ecrits) {
        for (const l of lu.lignes) {
          const quoi = `${numero}, ligne ${l.rang}`;
          assert.ok(ecartLigne(l) <= UN_CENTIME, `${quoi} : |${l.quantite} × ${l.prixNet} − ${l.total}| > 0,01 €`);
          if (origine === 'CONTRAT_RECURRENT') {
            lignesEcheance += 1;
            assert.equal(ecartLigne(l), 0n, `${quoi} : ligne d’échéance, égalité exacte`);
          }
          if (l.remise !== null) lignesRemisees += 1;
          assert.equal(entier(l.prixNet, 2), entier(l.prixBrut, 2) - (l.remise === null ? 0n : entier(l.remise, 2)), `${quoi} : BT-146 = BT-148 − BT-147`);
        }
        const somme = (valeurs) => valeurs.reduce((s, v) => s + entier(v, 2), 0n);
        assert.equal(somme(lu.lignes.map((l) => l.total)), entier(lu.totaux.sommeLignes, 2), `${numero} : Σ BT-131 = BT-106`);
        assert.equal(somme(lu.ventilation.map((v) => v.base)), entier(lu.totaux.totalHt, 2), `${numero} : Σ BT-116 = BT-109`);
        assert.equal(somme(lu.ventilation.map((v) => v.montant)), entier(lu.totaux.totalTva, 2), `${numero} : Σ BT-117 = BT-110`);
        assert.equal(entier(lu.totaux.totalHt, 2) + entier(lu.totaux.totalTva, 2), entier(lu.totaux.totalTtc, 2), `${numero} : BT-109 + BT-110 = BT-112`);
      }
      assert.ok(lignesEcheance >= 4, `lignes d’échéance éprouvées : ${lignesEcheance}`);
      assert.ok(lignesRemisees >= 1, 'au moins une ligne remisée éprouvée');
      // Le témoin du test : une ligne lue avec une quantité à deux décimales s'écarte de plus de 0,01 €.
      assert.ok(ecartLigne({ quantite: '2.33', prixNet: '33.33', total: '77.76' }) > UN_CENTIME, 'témoin : quantité tronquée refusée');
      assert.equal(ecartLigne({ quantite: '2.333', prixNet: '33.33', total: '77.76' }), 111n, 'témoin : 0,00111 € d’écart (111 cent-millièmes) admis');
    });

    // Les fichiers écrits sont ceux de ce passage, un par pièce émise complète, et le dossier ne contient d'eux que des pièces
    // du circuit (le travail de CI valide chaque fichier du dossier).
    test('dossier de sortie : un fichier par pièce écrite, nommé d’après son numéro', () => {
      const presents = readdirSync(SORTIE).filter((nom) => nom.startsWith(PREFIXE_FICHIER)).sort();
      assert.deepEqual(presents, [...new Set(ecrits.map((e) => nomFichier(e.numero)))].sort());
      assert.equal(presents.length, ecrits.length, 'un numéro par fichier, sans doublon');
    });
  });
}
