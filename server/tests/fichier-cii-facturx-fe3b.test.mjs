// Lot FE-3b : Factur-X des pièces émises (PDF/A-3b qui porte le fichier CII de FE-3a). Cadrage : issue #1146, version 2
// (commentaire 8250921090, § 3 « FE-3b »), précisé par le commentaire 8253494251 ; avis de l'expert-comptable sur le cadrage,
// § 2.5 (« lisible complet » : réserve R-FE3-3 et test proposé au point 4). Chaque règle est un choix par défaut, à confirmer,
// sauf mention.
//
// Règles éprouvées :
//  - route `GET /api/factures/:id/factur-x.pdf` (précisions, point 1) : requireAuth, requireGestionFactures, périmètre
//    facturesVisibles (404 « Facture introuvable. » hors périmètre, avant tout autre refus), session seulement (une clé
//    d'intégration reçoit 401, aucune route /api/v1) ; refus 409 du PDF (pièce non émise), puis d'une pièce hors du circuit
//    « B2B France » (particulier, B2B UE, B2B hors UE), puis d'un fichier CII impossible (message du générateur) ; fichier
//    `<numéro>-factur-x.pdf` ; une lecture n'écrit rien ;
//  - PDF/A-3b (point 2) : un seul fichier joint `factur-x.xml`, relation `Alternative`, tableau AF du catalogue, XMP Factur-X
//    (fx:DocumentType INVOICE, fx:DocumentFileName factur-x.xml, fx:Version 1.0, fx:ConformanceLevel EN 16931) avec son schéma
//    d'extension, pdfaid:part 3 et conformance B, lus par scripts/efacture/lire-facturx.mjs, l'outil du travail de CI ; dates de
//    création et de modification à l'instant d'émission (dictionnaire Info, XMP, fichier joint) ; XML joint identique au fichier
//    de FE-3a (fichierCiiDeLaPiece) ;
//  - état d'émission seulement (point 3, R-FE3-3, B5) : ni « Facture réglée… », ni « FACTURE ANNULÉE — … », ni bloc
//    « Règlements et avoirs » ; même XML et même texte avant et après un règlement, un avoir partiel et l'avoir total, et après
//    un changement de la société ou de la fiche du client ; le bloc des totaux dus après la réduction d'un avoir est gardé et ne
//    change pas après un avoir suivant ;
//  - lisible complet (point 4, EX-08 ; avis, § 2.5, point 4 : « pour chaque BT écrit dans le CII, sa valeur ou son libellé se
//    retrouve dans le texte extrait du PDF/A-3 produit ; un BT ajouté au CII sans être imprimé fait échouer le test ») : chaque
//    feuille et chaque attribut du fichier joint est rapproché du texte extrait du PDF (pdf-parse) par la table REPRESENTATIONS,
//    plus bas ; un chemin du fichier absent de cette table fait échouer le test ; les seules données omises sont celles que
//    l'avis permet d'omettre (point 1 : BT-24, identifiants de schéma), les espaces de noms, les codes de format de date (102)
//    et de type de taxe (« VAT »), et l'élément de livraison vide (BG-13) ; la catégorie de TVA à 0 % (BT-118, BT-151) et les
//    caractères hors WinAnsi d'une désignation ont aussi chacun leur test (points A et B du rapport des tests, tranchés par
//    Claude Code le 31-12-2026) ;
//  - PDF ordinaire inchangé (hors périmètre : N-08, #411) : pas de fichier joint, ni XMP Factur-X, ni bloc « Facture
//    électronique » ; même texte que le Factur-X hors ce bloc, pour une facture émise sans règlement ni avoir ; il garde ses
//    mentions de statut et son bloc « Règlements et avoirs » ;
//  - échéance d'un avoir (R-1149-2 ; réponse de Nelson du 31-12-2026, « Imprimer la date au Factur-X seul » ; précisions du
//    cadrage, #1146, commentaire 8267052264) : le bloc « Facture électronique » d'un avoir (BT-3 381) dont le modèle porte BT-9
//    imprime « Date d’échéance : JJ-MM-AAAA », juste avant « Moyen de paiement » ; ni une facture (380) ni un avoir sans BT-9 ;
//    avoir partiel, total et de résiliation : PDF ordinaire sans échéance (RC-10 a), même texte que le Factur-X hors du bloc.
//
// Chaque Factur-X est écrit dans tests/sortie-efacture/ (nom en .pdf), que le travail de CI « Facturation électronique —
// validation » valide (scripts/efacture/valider-factures.mjs : structure, XML joint comme un fichier CII avec et sans note
// BAR, PDF/A-3b par veraPDF). Identifiants fictifs des exemples de la FNFE-MPE (SIREN 100000009 et 200000008), comme FE-3a.
//
// Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc de aides/facture-echeance.mjs, outils de
// aides/lignes-tva-zero.mjs) ; sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite. Les
// fonctions du serveur sont appelées depuis le serveur compilé (dist/).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { before, describe } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot FE-3b : bloc « Facture électronique », pièce jointe et XMP du Factur-X (fonctions du serveur compilé)';
const TITRE = 'Lot FE-3b : Factur-X des pièces émises du circuit « B2B France » (GET /api/factures/:id/factur-x.pdf)';
const SORTIE = join(dirname(fileURLToPath(import.meta.url)), 'sortie-efacture');
const PREFIXE_FICHIER = 'fichier-cii-facturx-fe3b--';
const ROUTE = (id) => `/factures/${id}/factur-x.pdf`;
const REFUS_HORS_CIRCUIT = 'Factur-X indisponible : seule une pièce émise pour un client « B2B France » a un fichier de facture électronique.';
const REFUS_NON_EMISE = 'Le document est disponible uniquement pour une facture émise.';
const INTROUVABLE = 'Facture introuvable.';
const REFUS_GESTION = 'Accès réservé à l’administration et à l’assistante technique.';
// Mentions de statut et bloc de la situation, que le PDF ordinaire calcule à chaque demande (factures/pdf.ts) et que le Factur-X
// ne porte jamais (R-FE3-3).
const SITUATION = ['Facture réglée', 'FACTURE ANNULÉE', 'Règlements et avoirs', 'Reste à payer', 'Trop-perçu', 'Paiement du '];
const TITRE_BLOC = 'Facture électronique';
const TITRE_APRES_REDUCTION = 'Total hors taxes et TVA dus après application de la réduction';

// ---------------------------------------------------------------------------------------------------------------------------
// Lecteur XML minimal (sans dépendance), celui de fichier-cii-fe3a.test.mjs : déclaration, éléments, attributs entre guillemets,
// texte ; refuse un fichier mal formé.
// ---------------------------------------------------------------------------------------------------------------------------
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
const decoder = (texte) => texte.replace(/&(amp|lt|gt|quot|apos);/g, (_, nom) => ENTITES[nom]);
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
    assert.ok(m, `XML mal formé à la position ${position}`);
    position = jeton.lastIndex;
    if (m[1]) {
      assert.equal(pile.pop().nom, m[1], `balise fermante </${m[1]}>`);
    } else if (m[2]) {
      const attributs = {};
      for (const [, nom, valeur] of m[3].matchAll(/\s+([\w:]+)="([^"<>]*)"/g)) attributs[nom] = decoder(valeur);
      const noeud = { nom: m[2], attributs, enfants: [], texte: '' };
      pile[pile.length - 1].enfants.push(noeud);
      if (!m[4]) pile.push(noeud);
    } else if (pile.length > 1) {
      pile[pile.length - 1].texte += decoder(m[5]);
    }
  }
  assert.equal(pile.length, 1, 'élément non fermé');
  assert.equal(document.enfants.length, 1, 'un seul élément racine');
  return document.enfants[0];
}
const enfants = (n, nom) => n.enfants.filter((e) => e.nom === nom);
const chemin = (n, ch) => ch.split('/').reduce((liste, nom) => liste.flatMap((x) => enfants(x, nom)), [n]);
const valOuNul = (n, ch) => chemin(n, ch)[0]?.texte ?? null;

// Feuilles (éléments sans enfant) et attributs du fichier, avec leur chemin depuis la racine (sans indice) et leurs ancêtres.
function feuilles(racine) {
  const liste = [];
  for (const [nom, valeur] of Object.entries(racine.attributs)) liste.push({ chemin: `@${nom}`, valeur, noeud: racine, ancetres: [] });
  const parcourir = (noeud, prefixe, ancetres) => {
    for (const enfant of noeud.enfants) {
      const ch = prefixe ? `${prefixe}/${enfant.nom}` : enfant.nom;
      const suite = [...ancetres, enfant];
      for (const [nom, valeur] of Object.entries(enfant.attributs)) liste.push({ chemin: `${ch}@${nom}`, valeur, noeud: enfant, ancetres: suite });
      if (enfant.enfants.length) parcourir(enfant, ch, suite);
      else liste.push({ chemin: ch, valeur: enfant.texte, noeud: enfant, ancetres: suite });
    }
  };
  parcourir(racine, '', []);
  return liste;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Formes imprimées, écrites ici sans le code du serveur (formats du PDF des factures : montants « 1 234,56 € », dates
// JJ-MM-AAAA, taux « 5,5 % », quantités « 2,333 »). Lectures écartées : « 1234,56 € » ou « 1 234.56 € » (séparateurs), date
// AAAAMMJJ ou AAAA-MM-JJ, taux « 5.50 % », quantité « 2.333 ».
// ---------------------------------------------------------------------------------------------------------------------------
const milliers = (entier) => entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const montantFr = (texte) => {
  const m = /^(\d+)\.(\d{2})$/.exec(texte);
  assert.ok(m, `montant du fichier illisible : ${texte}`);
  return `${milliers(m[1])},${m[2]} €`;
};
const sansZeros = (decimales) => (decimales ?? '').replace(/0+$/, '');
const tauxFr = (texte) => {
  if (texte === null) return '0 %'; // catégorie O : aucun taux écrit (BT-152 omis), « 0 % » imprimé
  const [entier, decimales] = texte.split('.');
  return `${entier}${sansZeros(decimales) ? `,${sansZeros(decimales)}` : ''} %`;
};
const quantiteFr = (texte) => {
  const [entier, decimales] = texte.split('.');
  return `${milliers(entier)}${sansZeros(decimales) ? `,${sansZeros(decimales)}` : ''}`;
};
const dateFr = (aaaammjj) => {
  assert.match(aaaammjj, /^\d{8}$/);
  return `${aaaammjj.slice(6, 8)}-${aaaammjj.slice(4, 6)}-${aaaammjj.slice(0, 4)}`;
};
// Repli d'une désignation dans la colonne de 31 caractères du tableau à chasse fixe (mise en page du PDF des factures, que le
// Factur-X reprend : précisions, point 2) : coupure aux espaces, mot trop long coupé.
function replier(texte, largeur = 31) {
  const lignes = []; let courante = '';
  for (let mot of texte.split(/\s+/).filter(Boolean)) {
    while (mot.length > largeur) { if (courante) { lignes.push(courante); courante = ''; } lignes.push(mot.slice(0, largeur)); mot = mot.slice(largeur); }
    const essai = courante ? `${courante} ${mot}` : mot;
    if (essai.length <= largeur) courante = essai; else { lignes.push(courante); courante = mot; }
  }
  if (courante || !lignes.length) lignes.push(courante);
  return lignes;
}

// Libellés des valeurs de listes de codes (avis, § 2.5, point 1 : « le libellé suffit »). Catégorie d'opération (BT-23, FE-2c :
// LIBELLES_CATEGORIE) ; type de document (BT-3) ; moyen de paiement (BT-81, UNTDID 4461, libellés d'Iris) ; notes (BT-21) ;
// pays (BT-40, BT-55, BT-80 : libellé suivi du code) ; catégories de TVA à 0 % (BT-118, BT-151 : libellés d'Iris des cas de TVA
// à 0 %, tvaZeroUnites/metier.ts).
const CATEGORIES_OPERATION = { B: 'Livraison de biens', S: 'Prestation de services', M: 'Livraison de biens et prestation de services' };
const TITRES_DOCUMENT = { 380: 'FACTURE', 381: 'AVOIR' };
const MOYENS = { 30: 'Virement', 20: 'Chèque', 48: 'Carte', 10: 'Espèces', 49: 'Prélèvement' };
const NOTES = { PMT: 'Indemnité forfaitaire pour frais de recouvrement', PMD: 'Pénalités', AAB: 'Escompte' };
const PAYS = { FR: 'France' };
const paysFr = (code) => `${PAYS[code] ?? assert.fail(`pays ${code} sans libellé dans le test`)} (${code})`;
const CATEGORIES_TVA = { E: 'Exonération', AE: 'Autoliquidation', K: 'Livraison intracommunautaire', G: 'Export', O: 'Hors champ', Z: 'Taux zéro' };

// Texte d'un PDF en lignes (blancs regroupés, séparateurs de page retirés) et aplati.
async function lirePdf(octets) {
  const lecteur = new PDFParse({ data: new Uint8Array(octets) });
  try {
    const { text } = await lecteur.getText();
    const lignes = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !/^-- \d+ of \d+ --$/.test(l));
    return { lignes, texte: lignes.join('\n'), plat: ` ${lignes.join(' ')} ` };
  } finally { await lecteur.destroy(); }
}
const echappe = (texte) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Présence d'un texte, bordé de part et d'autre par autre chose qu'une lettre, un chiffre ou « _ » (le SIREN 200000008 ne se
// retrouve pas dans « 200000008_FACTURES » ni dans le SIRET « 20000000800017 »).
const contient = (pdf, texte) => new RegExp(`(?<![\\p{L}\\p{N}_])${echappe(texte)}(?![\\p{L}\\p{N}_])`, 'u').test(pdf.plat);
// Bloc « Facture électronique » du PDF (titre exclu), jusqu'aux mentions légales ; null s'il manque.
const blocFactureElectronique = (pdf) => {
  const debut = pdf.lignes.indexOf(TITRE_BLOC);
  if (debut < 0) return null;
  const fin = pdf.lignes.findIndex((l, i) => i > debut && l.startsWith('Mentions légales et CGV'));
  return pdf.lignes.slice(debut + 1, fin < 0 ? undefined : fin);
};

// ---------------------------------------------------------------------------------------------------------------------------
// Représentations au lisible de chaque donnée du fichier (avis, § 2.5) : pour chaque chemin, la donnée EN 16931, puis soit la
// raison de l'omission (OMIS), soit les textes attendus dans le PDF (`attendus`), calculés depuis la valeur du fichier ; une
// fonction `verifier` remplace les attendus quand la donnée se lit par sa place (lignes du tableau). Lectures écartées : une
// donnée du fichier absente du PDF ; un code de liste imprimé sans libellé ni valeur ; une donnée imprimée ailleurs que dans
// son bloc (pays du client confondu avec celui de la société).
// ---------------------------------------------------------------------------------------------------------------------------
const CTX = 'rsm:ExchangedDocumentContext';
const DOC = 'rsm:ExchangedDocument';
const TX = 'rsm:SupplyChainTradeTransaction';
const LIGNE = `${TX}/ram:IncludedSupplyChainTradeLineItem`;
const ACCORD = `${TX}/ram:ApplicableHeaderTradeAgreement`;
const VENDEUR = `${ACCORD}/ram:SellerTradeParty`;
const ACHETEUR = `${ACCORD}/ram:BuyerTradeParty`;
const LIVRAISON = `${TX}/ram:ApplicableHeaderTradeDelivery`;
const REGLEMENT = `${TX}/ram:ApplicableHeaderTradeSettlement`;
const OMIS = (raison) => ({ omis: raison });
const ancetre = (f, nom) => [...f.ancetres].reverse().find((n) => n.nom === nom);
const typeDocument = (racine) => valOuNul(racine, `${DOC}/ram:TypeCode`);
const lieuImprime = (adresse) => [valOuNul(adresse, 'ram:LineOne'), valOuNul(adresse, 'ram:LineTwo'),
  [valOuNul(adresse, 'ram:PostcodeCode'), valOuNul(adresse, 'ram:CityName')].filter(Boolean).join(' '), paysFr(valOuNul(adresse, 'ram:CountryID'))].filter(Boolean).join(', ');
const LIEU = `${LIVRAISON}/ram:ShipToTradeParty/ram:PostalTradeAddress`;
// Lieu de livraison (BG-15) : la mise en page l'imprime pour une facture B ou M livrée ailleurs que sur le site de facturation
// (« Adresse de livraison : … », pays omis pour la France ; enTete.ts), et le bloc « Facture électronique » n'en ajoute alors que
// le pays (BT-80) ; sinon le bloc l'imprime entier, pays compris. Lecture écartée : la même adresse imprimée deux fois, sous deux
// noms.
const CHAMPS_ADRESSE = ['ram:LineOne', 'ram:LineTwo', 'ram:PostcodeCode', 'ram:CityName', 'ram:CountryID'];
const livraisonParLaMiseEnPage = (r, lieu) => ['B', 'M'].includes((valOuNul(r, `${CTX}/ram:BusinessProcessSpecifiedDocumentContextParameter/ram:ID`) ?? '')[0])
  && CHAMPS_ADRESSE.some((champ) => (valOuNul(lieu, champ) ?? '') !== (valOuNul(chemin(r, `${ACHETEUR}/ram:PostalTradeAddress`)[0], champ) ?? ''));
const lieuMiseEnPage = (a) => [valOuNul(a, 'ram:LineOne'), valOuNul(a, 'ram:LineTwo'), [valOuNul(a, 'ram:PostcodeCode'), valOuNul(a, 'ram:CityName')].filter(Boolean).join(' '),
  valOuNul(a, 'ram:CountryID') === 'FR' ? null : PAYS[valOuNul(a, 'ram:CountryID')]].filter(Boolean).join(', ');
const lieuAttendu = (f, r) => {
  const lieu = ancetre(f, 'ram:PostalTradeAddress');
  return livraisonParLaMiseEnPage(r, lieu)
    ? [`Adresse de livraison : ${lieuMiseEnPage(lieu)}`, `Pays de livraison : ${paysFr(valOuNul(lieu, 'ram:CountryID'))}`]
    : [`Lieu de livraison : ${lieuImprime(lieu)}`];
};
const ventilation = (f) => {
  const t = ancetre(f, 'ram:ApplicableTradeTax');
  return [`TVA ${tauxFr(valOuNul(t, 'ram:RateApplicablePercent'))} sur ${montantFr(valOuNul(t, 'ram:BasisAmount'))} : ${montantFr(valOuNul(t, 'ram:CalculatedAmount'))}`];
};
const motif = (f) => {
  const t = ancetre(f, 'ram:ApplicableTradeTax');
  const texte = valOuNul(t, 'ram:ExemptionReason');
  const code = valOuNul(t, 'ram:ExemptionReasonCode');
  return [`Motif d’exonération de la TVA : ${[texte, code ? `(${code})` : null].filter(Boolean).join(' ')}`];
};
const periodeLigne = (f) => {
  const p = ancetre(f, 'ram:BillingSpecifiedPeriod');
  return [`du ${dateFr(valOuNul(p, 'ram:StartDateTime/udt:DateTimeString'))} au ${dateFr(valOuNul(p, 'ram:EndDateTime/udt:DateTimeString'))}`];
};
// Ligne du tableau : désignation repliée, quantité et unité (libellé de la ligne, dont le code copié est BT-130), prix unitaire
// net, taux, total HT, à sa place (rang BT-126) ; rangée calculée par ligneAttendue, vérifiée par verifierLignes.
const parLaLigne = (bt) => ({ bt, ligne: true });

export const REPRESENTATIONS = {
  '@xmlns:rsm': OMIS('espace de noms'), '@xmlns:qdt': OMIS('espace de noms'), '@xmlns:ram': OMIS('espace de noms'), '@xmlns:udt': OMIS('espace de noms'),
  // BT-23 : catégorie d'opération suivie de « 1 » (BR-FR-08), imprimée en libellé (lecture : la catégorie en clair, le « 1 »
  // porté par le titre « FACTURE » ou « AVOIR » ; point soumis à Claude Code dans le rapport).
  [`${CTX}/ram:BusinessProcessSpecifiedDocumentContextParameter/ram:ID`]: { bt: 'BT-23', attendus: (f) => [`Catégorie d’opération : ${CATEGORIES_OPERATION[f.valeur[0]]}`] },
  [`${CTX}/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID`]: OMIS('BT-24, identifiant de profil (avis, § 2.5, point 1)'),
  [`${DOC}/ram:ID`]: { bt: 'BT-1', attendus: (f, r) => [`${TITRES_DOCUMENT[typeDocument(r)]} ${f.valeur}`] },
  [`${DOC}/ram:TypeCode`]: { bt: 'BT-3', attendus: (f, r) => [`${TITRES_DOCUMENT[f.valeur]} ${valOuNul(r, `${DOC}/ram:ID`)}`] },
  [`${DOC}/ram:IssueDateTime/udt:DateTimeString`]: { bt: 'BT-2', attendus: (f, r) => [`${typeDocument(r) === '381' ? 'Émis' : 'Émise'} le ${dateFr(f.valeur)}`] },
  [`${DOC}/ram:IssueDateTime/udt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
  [`${DOC}/ram:IncludedNote/ram:Content`]: { bt: 'BT-22', attendus: (f) => [`${NOTES[valOuNul(ancetre(f, 'ram:IncludedNote'), 'ram:SubjectCode')]} : ${f.valeur}`] },
  [`${DOC}/ram:IncludedNote/ram:SubjectCode`]: { bt: 'BT-21', attendus: (f) => [`${NOTES[f.valeur]} : ${valOuNul(ancetre(f, 'ram:IncludedNote'), 'ram:Content')}`] },
  // Lignes (BG-25).
  [`${LIGNE}/ram:AssociatedDocumentLineDocument/ram:LineID`]: parLaLigne('BT-126'),
  [`${LIGNE}/ram:SpecifiedTradeProduct/ram:Name`]: parLaLigne('BT-153'),
  // BT-148 : prix brut ; sur une ligne d'échéance remisée, « Prix de base » de la sous-ligne ; sinon égal au prix net (rangée).
  [`${LIGNE}/ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice/ram:ChargeAmount`]: { bt: 'BT-148', attendus: (f) => (chemin(ancetre(f, 'ram:GrossPriceProductTradePrice'), 'ram:AppliedTradeAllowanceCharge').length ? [`Prix de base ${montantFr(f.valeur)} HT`] : []), ligne: true },
  [`${LIGNE}/ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice/ram:AppliedTradeAllowanceCharge/ram:ChargeIndicator/udt:Indicator`]: { bt: 'BT-147 (indicateur de remise)', attendus: (f) => [`Remise pour paiement d’avance ${montantFr(valOuNul(ancetre(f, 'ram:AppliedTradeAllowanceCharge'), 'ram:ActualAmount'))} HT`] },
  [`${LIGNE}/ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice/ram:AppliedTradeAllowanceCharge/ram:ActualAmount`]: { bt: 'BT-147', attendus: (f) => [`Remise pour paiement d’avance ${montantFr(f.valeur)} HT`] },
  [`${LIGNE}/ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount`]: parLaLigne('BT-146'),
  [`${LIGNE}/ram:SpecifiedLineTradeDelivery/ram:BilledQuantity`]: parLaLigne('BT-129'),
  [`${LIGNE}/ram:SpecifiedLineTradeDelivery/ram:BilledQuantity@unitCode`]: parLaLigne('BT-130'),
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:TypeCode`]: OMIS('code de type de taxe « VAT »'),
  // BT-151 : S (seule catégorie à taux positif d'Iris) se lit par le taux de la rangée ; une autre catégorie, par son libellé.
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:CategoryCode`]: { bt: 'BT-151', attendus: (f) => (f.valeur === 'S' ? [] : [`${CATEGORIES_TVA[f.valeur] ?? f.valeur} (${f.valeur})`]), ligne: true },
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:RateApplicablePercent`]: parLaLigne('BT-152'),
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString`]: { bt: 'BT-134', attendus: periodeLigne },
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:BillingSpecifiedPeriod/ram:EndDateTime/udt:DateTimeString`]: { bt: 'BT-135', attendus: periodeLigne },
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:BillingSpecifiedPeriod/ram:EndDateTime/udt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
  [`${LIGNE}/ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount`]: parLaLigne('BT-131'),
  // Vendeur (BG-4) : en-tête de l'identité figée, et bloc « Facture électronique » pour ce que l'en-tête n'imprime pas.
  [`${VENDEUR}/ram:GlobalID`]: { bt: 'BT-29', attendus: (f) => [`SIRET ${f.valeur}`] },
  [`${VENDEUR}/ram:GlobalID@schemeID`]: OMIS('identifiant de schéma 0009 (avis, § 2.5, point 1)'),
  [`${VENDEUR}/ram:Name`]: { bt: 'BT-27', attendus: (f) => [f.valeur] },
  [`${VENDEUR}/ram:SpecifiedLegalOrganization/ram:ID`]: { bt: 'BT-30', attendus: (f) => [`SIREN du vendeur : ${f.valeur}`] },
  [`${VENDEUR}/ram:SpecifiedLegalOrganization/ram:ID@schemeID`]: OMIS('identifiant de schéma 0002'),
  [`${VENDEUR}/ram:SpecifiedLegalOrganization/ram:TradingBusinessName`]: { bt: 'BT-28', attendus: (f) => [f.valeur] },
  [`${VENDEUR}/ram:PostalTradeAddress/ram:PostcodeCode`]: { bt: 'BT-38', attendus: (f) => [`${f.valeur} ${valOuNul(ancetre(f, 'ram:PostalTradeAddress'), 'ram:CityName')}`] },
  [`${VENDEUR}/ram:PostalTradeAddress/ram:LineOne`]: { bt: 'BT-35', attendus: (f) => [f.valeur] },
  // BT-36 (complément d'adresse du vendeur) : jamais écrit, l'identité figée de la société n'en porte pas (modèle canonique,
  // vendeur à complementAdresse nul) ; s'il l'était un jour, il serait une donnée sans représentation, donc un manque.
  [`${VENDEUR}/ram:PostalTradeAddress/ram:CityName`]: { bt: 'BT-37', attendus: (f) => [`${valOuNul(ancetre(f, 'ram:PostalTradeAddress'), 'ram:PostcodeCode')} ${f.valeur}`] },
  [`${VENDEUR}/ram:PostalTradeAddress/ram:CountryID`]: { bt: 'BT-40', attendus: (f) => [`Pays du vendeur : ${paysFr(f.valeur)}`] },
  [`${VENDEUR}/ram:URIUniversalCommunication/ram:URIID`]: { bt: 'BT-34', attendus: (f) => [`Adresse électronique du vendeur (statuts de la facture) : ${f.valeur}`] },
  [`${VENDEUR}/ram:URIUniversalCommunication/ram:URIID@schemeID`]: OMIS('identifiant de schéma EM ou 0225'),
  [`${VENDEUR}/ram:SpecifiedTaxRegistration/ram:ID`]: { bt: 'BT-31', attendus: (f) => [`TVA intracommunautaire ${f.valeur}`] },
  [`${VENDEUR}/ram:SpecifiedTaxRegistration/ram:ID@schemeID`]: OMIS('identifiant de schéma VA'),
  // Acheteur (BG-7) : bloc « Client » (copies de l'émission), et bloc « Facture électronique ».
  [`${ACHETEUR}/ram:GlobalID`]: { bt: 'BT-46', attendus: (f) => [`SIRET du client : ${f.valeur}`] },
  [`${ACHETEUR}/ram:GlobalID@schemeID`]: OMIS('identifiant de schéma 0009'),
  [`${ACHETEUR}/ram:Name`]: { bt: 'BT-44', attendus: (f) => [f.valeur] },
  [`${ACHETEUR}/ram:SpecifiedLegalOrganization/ram:ID`]: { bt: 'BT-47', attendus: (f) => [`SIREN du client : ${f.valeur}`] },
  [`${ACHETEUR}/ram:SpecifiedLegalOrganization/ram:ID@schemeID`]: OMIS('identifiant de schéma 0002'),
  [`${ACHETEUR}/ram:PostalTradeAddress/ram:PostcodeCode`]: { bt: 'BT-53', attendus: (f) => [`${f.valeur} ${valOuNul(ancetre(f, 'ram:PostalTradeAddress'), 'ram:CityName')}`] },
  [`${ACHETEUR}/ram:PostalTradeAddress/ram:LineOne`]: { bt: 'BT-50', attendus: (f) => [f.valeur] },
  [`${ACHETEUR}/ram:PostalTradeAddress/ram:LineTwo`]: { bt: 'BT-51', attendus: (f) => [f.valeur] },
  [`${ACHETEUR}/ram:PostalTradeAddress/ram:CityName`]: { bt: 'BT-52', attendus: (f) => [`${valOuNul(ancetre(f, 'ram:PostalTradeAddress'), 'ram:PostcodeCode')} ${f.valeur}`] },
  [`${ACHETEUR}/ram:PostalTradeAddress/ram:CountryID`]: { bt: 'BT-55', attendus: (f) => [`Pays du client : ${paysFr(f.valeur)}`] },
  [`${ACHETEUR}/ram:URIUniversalCommunication/ram:URIID`]: { bt: 'BT-49', attendus: (f) => [`Adresse électronique de facturation du client : ${f.valeur}`] },
  [`${ACHETEUR}/ram:URIUniversalCommunication/ram:URIID@schemeID`]: OMIS('identifiant de schéma 0225'),
  [`${ACHETEUR}/ram:SpecifiedTaxRegistration/ram:ID`]: { bt: 'BT-48', attendus: (f) => [`Numéro de TVA intracommunautaire du client : ${f.valeur}`] },
  [`${ACHETEUR}/ram:SpecifiedTaxRegistration/ram:ID@schemeID`]: OMIS('identifiant de schéma VA'),
  [`${ACCORD}/ram:BuyerOrderReferencedDocument/ram:IssuerAssignedID`]: { bt: 'BT-13', attendus: (f) => [`Référence du bon de commande : ${f.valeur}`] },
  // Livraison (BG-13) : lieu (BG-15) dans le bloc « Facture électronique », date de la prestation dans les mentions.
  [`${LIEU}/ram:PostcodeCode`]: { bt: 'BT-78', attendus: lieuAttendu },
  [`${LIEU}/ram:LineOne`]: { bt: 'BT-75', attendus: lieuAttendu },
  [`${LIEU}/ram:LineTwo`]: { bt: 'BT-76', attendus: lieuAttendu },
  [`${LIEU}/ram:CityName`]: { bt: 'BT-77', attendus: lieuAttendu },
  [`${LIEU}/ram:CountryID`]: { bt: 'BT-80', attendus: lieuAttendu },
  // BG-13 : élément obligatoire du schéma CII, vide quand la pièce ne porte ni lieu ni date de livraison ; aucune donnée.
  [LIVRAISON]: OMIS('élément obligatoire du schéma (BG-13), vide sans lieu ni date de livraison'),
  [`${LIVRAISON}/ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime/udt:DateTimeString`]: { bt: 'BT-72', attendus: (f) => [`Date de la prestation : ${dateFr(f.valeur)}`] },
  [`${LIVRAISON}/ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime/udt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
  // Règlement (BG-16, BG-23, BG-14, BT-9, BG-22, BG-3).
  [`${REGLEMENT}/ram:InvoiceCurrencyCode`]: { bt: 'BT-5', attendus: (f, r) => (f.valeur === 'EUR' ? [`Total TTC : ${montantFr(valOuNul(r, `${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:GrandTotalAmount`))}`] : [f.valeur]) },
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans/ram:TypeCode`]: { bt: 'BT-81', attendus: (f) => [`Moyen de paiement : ${MOYENS[f.valeur]}`] },
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans/ram:PayeePartyCreditorFinancialAccount/ram:IBANID`]: { bt: 'BT-84', attendus: (f) => [`IBAN : ${f.valeur}`] },
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans/ram:PayeeSpecifiedCreditorFinancialInstitution/ram:BICID`]: { bt: 'BT-86', attendus: (f) => [`BIC : ${f.valeur}`] },
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:CalculatedAmount`]: { bt: 'BT-117', attendus: ventilation },
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:TypeCode`]: OMIS('code de type de taxe « VAT »'),
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:ExemptionReason`]: { bt: 'BT-120', attendus: motif },
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:BasisAmount`]: { bt: 'BT-116', attendus: ventilation },
  // BT-118 autre que S : ligne « Catégorie de TVA à <taux> : <libellé> (<code>) » du bloc « Facture électronique » (décision de
  // Claude Code du 31-12-2026 sur le point A du rapport des tests ; O sans BT-119 : « à 0 % »).
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:CategoryCode`]: { bt: 'BT-118', attendus: (f) => (f.valeur === 'S' ? ventilation(f)
    : [`Catégorie de TVA à ${tauxFr(valOuNul(ancetre(f, 'ram:ApplicableTradeTax'), 'ram:RateApplicablePercent'))} : ${CATEGORIES_TVA[f.valeur] ?? f.valeur} (${f.valeur})`]) },
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:ExemptionReasonCode`]: { bt: 'BT-121', attendus: motif },
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:DueDateTypeCode`]: { bt: 'BT-8', attendus: (f) => (f.valeur === '5' ? ['Option pour le paiement de la taxe d’après les débits'] : [f.valeur]) },
  [`${REGLEMENT}/ram:ApplicableTradeTax/ram:RateApplicablePercent`]: { bt: 'BT-119', attendus: ventilation },
  [`${REGLEMENT}/ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString`]: { bt: 'BT-73', attendus: (f) => [`Période couverte : du ${dateFr(f.valeur)} au ${dateFr(valOuNul(ancetre(f, 'ram:BillingSpecifiedPeriod'), 'ram:EndDateTime/udt:DateTimeString'))}`] },
  [`${REGLEMENT}/ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
  [`${REGLEMENT}/ram:BillingSpecifiedPeriod/ram:EndDateTime/udt:DateTimeString`]: { bt: 'BT-74', attendus: (f) => [`Période couverte : du ${dateFr(valOuNul(ancetre(f, 'ram:BillingSpecifiedPeriod'), 'ram:StartDateTime/udt:DateTimeString'))} au ${dateFr(f.valeur)}`] },
  [`${REGLEMENT}/ram:BillingSpecifiedPeriod/ram:EndDateTime/udt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
  // BT-9 : « Échéance : » dans l'en-tête d'une facture. L'en-tête d'un avoir n'imprime pas d'échéance (RC-10, réponse « a » de
  // Nelson du 13-12-2026) ; son bloc « Facture électronique » l'imprime sous « Date d’échéance : » (R-1149-2, réponse de Nelson du
  // 31-12-2026, « Imprimer la date au Factur-X seul » ; précisions du cadrage, #1146, commentaire 8267052264). Lecture écartée :
  // BT-9 d'un avoir lu dans « Émis le », qui porte la même date (BT-2 = BT-9 pour un avoir) et resterait vrai sans le lot (T-3 du
  // contrôle de cohérence du cadrage).
  [`${REGLEMENT}/ram:SpecifiedTradePaymentTerms/ram:DueDateDateTime/udt:DateTimeString`]: { bt: 'BT-9', attendus: (f, r) => (typeDocument(r) === '381' ? [`Date d’échéance : ${dateFr(f.valeur)}`] : [`Échéance : ${dateFr(f.valeur)}`]) },
  [`${REGLEMENT}/ram:SpecifiedTradePaymentTerms/ram:DueDateDateTime/udt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:LineTotalAmount`]: { bt: 'BT-106', attendus: (f) => [`Total HT : ${montantFr(f.valeur)}`] },
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:TaxBasisTotalAmount`]: { bt: 'BT-109', attendus: (f) => [`Total HT : ${montantFr(f.valeur)}`] },
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:TaxTotalAmount`]: { bt: 'BT-110', attendus: (f) => [`TVA totale : ${montantFr(f.valeur)}`] },
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:TaxTotalAmount@currencyID`]: { bt: 'BT-110 (devise)', attendus: (f, r) => (f.valeur === 'EUR' ? [`TVA totale : ${montantFr(valOuNul(r, `${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:TaxTotalAmount`))}`] : [f.valeur]) },
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:GrandTotalAmount`]: { bt: 'BT-112', attendus: (f) => [`Total TTC : ${montantFr(f.valeur)}`] },
  // BT-115 = BT-112 (BT-113 absent, avis, question 7) : sa valeur se lit dans « Total TTC ».
  [`${REGLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation/ram:DuePayableAmount`]: { bt: 'BT-115', attendus: (f) => [`Total TTC : ${montantFr(f.valeur)}`] },
  [`${REGLEMENT}/ram:InvoiceReferencedDocument/ram:IssuerAssignedID`]: { bt: 'BT-25', attendus: (f) => [`Facture d’origine : ${f.valeur} du ${dateFr(valOuNul(ancetre(f, 'ram:InvoiceReferencedDocument'), 'ram:FormattedIssueDateTime/qdt:DateTimeString'))}`] },
  [`${REGLEMENT}/ram:InvoiceReferencedDocument/ram:FormattedIssueDateTime/qdt:DateTimeString`]: { bt: 'BT-26', attendus: (f) => [`Facture d’origine : ${valOuNul(ancetre(f, 'ram:InvoiceReferencedDocument'), 'ram:IssuerAssignedID')} du ${dateFr(f.valeur)}`] },
  [`${REGLEMENT}/ram:InvoiceReferencedDocument/ram:FormattedIssueDateTime/qdt:DateTimeString@format`]: OMIS('format de date 102 (syntaxe)'),
};

// Rangée attendue d'une ligne du fichier : `unites` donne, par rang (BT-126), le libellé d'unité et le code copiés de la ligne
// de la pièce (FactureLigne.unite, FactureLigne.uniteCode).
function ligneAttendue(noeud, unites) {
  const rang = valOuNul(noeud, 'ram:AssociatedDocumentLineDocument/ram:LineID');
  const quantite = chemin(noeud, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity')[0];
  const code = quantite.attributs.unitCode ?? null;
  const unite = unites.get(rang);
  assert.ok(unite, `ligne ${rang} : rang inconnu de la pièce`);
  assert.equal(unite.uniteCode, code, `ligne ${rang} : le code d’unité du fichier (BT-130) est celui de la ligne, dont le libellé s’imprime`);
  const [premiere, ...suite] = replier(valOuNul(noeud, 'ram:SpecifiedTradeProduct/ram:Name'));
  const qte = `${quantiteFr(quantite.texte)}${unite.unite ? ` ${unite.unite}` : ''}`;
  const cellules = [premiere, qte, montantFr(valOuNul(noeud, 'ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount')),
    tauxFr(valOuNul(noeud, 'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:RateApplicablePercent')),
    montantFr(valOuNul(noeud, 'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount'))];
  return { rang, rangee: cellules.join(' ').replace(/\s+/g, ' ').trim(), suite };
}

// Lisible complet (avis, § 2.5, point 4) : rend la liste des manques (vide si chaque donnée du fichier est au lisible) et la liste
// des chemins rencontrés.
function manquesDuLisible(xml, pdf, unites) {
  const racine = lireXml(xml);
  const manques = [];
  const rencontres = new Set();
  for (const f of feuilles(racine)) {
    const representation = REPRESENTATIONS[f.chemin];
    if (!representation) { manques.push(`${f.chemin} = « ${f.valeur} » : donnée du fichier sans représentation au lisible (table REPRESENTATIONS)`); continue; }
    rencontres.add(f.chemin);
    if (representation.omis) continue;
    for (const attendu of representation.attendus ? representation.attendus(f, racine) : []) {
      if (!contient(pdf, attendu)) manques.push(`${representation.bt} (${f.chemin} = « ${f.valeur} ») : « ${attendu} » absent du PDF`);
    }
  }
  // Lignes du tableau, dans l'ordre du fichier (BT-126) : rangée complète, puis la suite de la désignation repliée.
  let precedente = -1;
  for (const noeud of chemin(racine, LIGNE)) {
    const { rang, rangee, suite } = ligneAttendue(noeud, unites);
    // La rangée tient sur une ligne du texte, ou se poursuit sur la suivante quand une cellule déborde (unité longue, grand
    // montant) ; la suite de la désignation vient ensuite, une ligne par morceau.
    const attendu = [rangee, ...suite].join(' ');
    let position = -1;
    for (let i = precedente + 1; i < pdf.lignes.length && position < 0; i += 1) {
      let joint = pdf.lignes[i];
      for (let j = i; j < pdf.lignes.length; j += 1) {
        if (j > i) joint = `${joint} ${pdf.lignes[j]}`;
        if (joint === attendu) { position = j; break; }
        if (!attendu.startsWith(`${joint} `)) break;
      }
    }
    if (position < 0) { manques.push(`ligne ${rang} (BT-126, BT-153, BT-129, BT-130, BT-146, BT-152, BT-131) : « ${attendu} » absente du tableau, ou hors de son rang`); continue; }
    precedente = position;
  }
  return { manques, rencontres };
}

// Objets du PDF par leur numéro (dictionnaire ou chaîne), pour les dates du dictionnaire Info.
const objetChaine = (octets, numero) => new RegExp(`(?:^|\\n)${numero} 0 obj\\s*\\(([^)]*)\\)`).exec(octets.toString('latin1'))?.[1] ?? null;
const datePdf = (instant) => `D:${instant.toISOString().slice(0, 19).replace(/[-:T]/g, '')}Z`;

// ---------------------------------------------------------------------------------------------------------------------------
// HTTP sur PostgreSQL jetable : pièces émises par l'API, puis Factur-X par la route.
// ---------------------------------------------------------------------------------------------------------------------------
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe3b');
    const o = outilsFe2b(b);
    let cii; let mc; let lire;
    const IBAN = 'FR7630006000011234567890189';
    const BIC = 'AGRIFRPP';
    const BT34 = '100000009_STATUTS';
    const SOCIETE = {
      raisonSociale: 'TEST Vendeur FE-3b & Fils SAS', nomCommercial: 'TEST Enseigne FE-3b', siret: '10000000900017', siren: '100000009', tvaIntra: 'FR88100000009',
      adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR', adresseReceptionStatuts: BT34,
      optionDebits: false, moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: BIC,
    };
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    let client; let particulier; let clientUe; let clientHorsUe;
    let uniteHeure; let uniteForfait; let casE; let casO; let casZ;
    // Factur-X vérifiés par ce passage : { id, numero, xml, pdf } ; chemins de la table rencontrés.
    const ecrits = [];
    const rencontres = new Set();

    before(async () => {
      cii = await import('../dist/src/domaines/factures/fichierCii.js');
      mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
      lire = await import('../scripts/efacture/lire-facturx.mjs');
      mkdirSync(SORTIE, { recursive: true });
      for (const nom of readdirSync(SORTIE)) if (nom.startsWith(PREFIXE_FICHIER)) rmSync(join(SORTIE, nom));
      await regler(SOCIETE);
      // Libellés courts (base propre au fichier : aucun autre libellé à éviter), qui tiennent dans la colonne « Qté ».
      uniteHeure = 'h';
      uniteForfait = 'forfait';
      await o.creerCorrespondance(uniteHeure, 'HUR');
      await o.creerCorrespondance(uniteForfait, 'C62');
      await o.creerCorrespondance('période', 'C62');
      casE = await o.creerCas('E', { tvaMotifCode: 'VATEX-EU-132' });
      casO = await o.creerCas('O');
      casZ = await o.creerCas('Z');
      client = await nouveauClient({ typeClient: 'B2B_FRANCE', siren: '200000008', siret: '20000000800017', tvaIntra: 'FR37200000008', adresseFacturationElectronique: '200000008_FACTURES' },
        { adresse: '2 rue du Client', complementAdresse: 'Bâtiment B', codePostal: '75008', ville: 'Paris', codePays: 'FR' });
      particulier = await nouveauClient({ typeClient: 'PARTICULIER' }, { adresse: '4 allée du Particulier', codePostal: '14000', ville: 'Caen', codePays: 'FR' });
      clientUe = await nouveauClient({ typeClient: 'B2B_UE', tvaIntra: 'DE123456789' }, { adresse: '7 Lieferstraße', codePostal: '10115', ville: 'Berlin', codePays: 'DE' });
      clientHorsUe = await nouveauClient({ typeClient: 'B2B_HORS_UE' }, { adresse: '9 rue du Lac', codePostal: '1201', ville: 'Genève', codePays: 'CH' });
    });

    async function nouveauClient(identite, site) {
      const fiche = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST FE-3b ${identite.typeClient} ${b.suffixe()}`, ...identite }), 201);
      await b.ok(b.appeler('post', `/clients/${fiche.id}/sites`, { nom: `TEST Facturation FE-3b ${b.suffixe()}`, estSiteFacturation: true, ...site }), 201);
      return fiche;
    }

    // --- Pièces ---
    const L = (extra = {}) => ({ designation: `TEST FE-3b ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteForfait, ...extra });
    const brouillon = (lignes, pour = client, auth = b.par('SA')) => o.brouillon(lignes, auth, pour);
    const emettre = async (lignes, { pour = client, brouillonExtra, auth = b.par('SA') } = {}) => {
      const piece = await brouillon(lignes, pour, auth);
      if (brouillonExtra) await b.ok(b.modifierBrouillon(piece.id, brouillonExtra, auth));
      return b.emise(piece.id, auth);
    };
    // Une route .pdf rend un corps brut, même pour un refus JSON : il est relu en JSON pour que b.refuse lise son message.
    const facturX = async (id, auth = b.par('SA')) => {
      const res = await b.appeler('get', ROUTE(id), undefined, auth);
      if (/application\/json/.test(res.headers['content-type'] ?? '') && Buffer.isBuffer(res.body)) res.body = JSON.parse(res.body.toString('utf8'));
      return res;
    };
    const pdfOrdinaire = async (id) => lirePdf(await b.ok(b.appeler('get', `/factures/${id}/document.pdf`)));
    const unitesDe = async (id) => new Map((await b.sql.query('SELECT "ordre", "unite", "uniteCode" FROM "FactureLigne" WHERE "factureId" = $1', [id])).rows
      .map((l) => [String(l.ordre + 1), { unite: l.unite, uniteCode: l.uniteCode }]));
    const pieceEnBase = (id) => b.sql.query('SELECT "numero", "type", "statut", "emisLe" FROM "Facture" WHERE "id" = $1', [id]).then((r) => r.rows[0]);
    const nomFichier = (numero) => `${PREFIXE_FICHIER}${numero.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`;

    // Dates d'un Factur-X : xmp:CreateDate, CreationDate et ModDate du dictionnaire Info et du fichier joint.
    function datesDu(octets) {
      const objets = lire.objetsPdf(octets);
      const xmp = objets.find((x) => /\/Type \/Metadata/.test(x.dictionnaire)).flux.toString('utf8');
      const info = objets.find((x) => /\/Producer \d+ 0 R/.test(x.dictionnaire) && /\/CreationDate/.test(x.dictionnaire));
      const joint = objets.find((x) => /\/Type \/EmbeddedFile\b/.test(x.dictionnaire));
      return {
        xmp: /<xmp:CreateDate>([^<]*)<\/xmp:CreateDate>/.exec(xmp)?.[1] ?? null,
        info: ['CreationDate', 'ModDate'].map((cle) => objetChaine(octets, new RegExp(`/${cle} (\\d+) 0 R`).exec(info.dictionnaire)?.[1])),
        joint: ['CreationDate', 'ModDate'].map((cle) => new RegExp(`/${cle} \\(([^)]*)\\)`).exec(joint.dictionnaire)?.[1] ?? null),
      };
    }

    // Factur-X d'une pièce émise du circuit, lu par la route puis vérifié : réponse (200, PDF, nom du fichier), structure lue par
    // l'outil du travail de CI, XML joint identique au fichier de FE-3a, dates de l'émission, conformance B, lisible complet,
    // aucune mention de la situation ; écrit dans tests/sortie-efacture/.
    async function facturXVerifie(id, quoi) {
      const res = await facturX(id);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${Buffer.isBuffer(res.body) ? res.body.toString('utf8', 0, 200) : JSON.stringify(res.body)}`);
      const piece = await pieceEnBase(id);
      assert.equal(res.headers['content-type'], 'application/pdf', `${quoi} : type`);
      assert.equal(res.headers['content-disposition'], `inline; filename="${piece.numero}-factur-x.pdf"`, `${quoi} : nom du fichier`);
      const octets = res.body;
      assert.equal(octets.subarray(0, 8).toString('latin1'), '%PDF-1.7', `${quoi} : PDF 1.7`);
      // Structure (outil du travail de CI) : un seul fichier joint factur-x.xml, relation Alternative, AF, XMP Factur-X, PDF/A-3.
      const lu = lire.lireFacturX(octets);
      assert.deepEqual(lu.erreurs, [], `${quoi} : structure du Factur-X`);
      assert.deepEqual([lu.nom, lu.relation], ['factur-x.xml', 'Alternative'], `${quoi} : fichier joint`);
      const xml = await cii.fichierCiiDeLaPiece(b.prisma, id);
      assert.equal(typeof xml, 'string', `${quoi} : pièce du circuit`);
      assert.equal(lu.xml, xml, `${quoi} : XML joint identique au fichier CII de FE-3a`);
      // Dates de création et de modification à l'instant d'émission (précisions, point 2), et PDF/A-3b.
      const objets = lire.objetsPdf(octets);
      const xmp = objets.find((x) => /\/Type \/Metadata/.test(x.dictionnaire)).flux.toString('utf8');
      assert.match(xmp, /<pdfaid:part>3<\/pdfaid:part>\s*<pdfaid:conformance>B<\/pdfaid:conformance>/, `${quoi} : PDF/A-3b`);
      const emis = new Date(piece.emisLe);
      assert.ok(xmp.includes(`<xmp:CreateDate>${emis.toISOString().slice(0, 19)}Z</xmp:CreateDate>`), `${quoi} : xmp:CreateDate à l’émission (${emis.toISOString()})`);
      const info = objets.find((x) => /\/Producer \d+ 0 R/.test(x.dictionnaire) && /\/CreationDate/.test(x.dictionnaire));
      assert.ok(info, `${quoi} : dictionnaire Info`);
      for (const cle of ['CreationDate', 'ModDate']) {
        const numero = new RegExp(`/${cle} (\\d+) 0 R`).exec(info.dictionnaire)?.[1];
        assert.equal(objetChaine(octets, numero), datePdf(emis), `${quoi} : ${cle} du dictionnaire Info à l’émission`);
      }
      const joint = objets.find((x) => /\/Type \/EmbeddedFile\b/.test(x.dictionnaire));
      assert.ok(joint.dictionnaire.includes(`/CreationDate (${datePdf(emis)})`) && joint.dictionnaire.includes(`/ModDate (${datePdf(emis)})`), `${quoi} : dates du fichier joint à l’émission`);
      assert.match(joint.dictionnaire, /\/Subtype \/text#2Fxml/, `${quoi} : type text/xml`);
      // Lisible complet (avis, § 2.5, point 4).
      const pdf = await lirePdf(octets);
      const constat = manquesDuLisible(xml, pdf, await unitesDe(id));
      for (const ch of constat.rencontres) rencontres.add(ch);
      assert.deepEqual(constat.manques, [], `${quoi} : lisible incomplet\n${pdf.texte}`);
      // État d'émission seulement (R-FE3-3).
      for (const texte of SITUATION) assert.ok(!pdf.plat.includes(texte), `${quoi} : « ${texte} » dans le Factur-X\n${pdf.texte}`);
      mkdirSync(SORTIE, { recursive: true });
      writeFileSync(join(SORTIE, nomFichier(piece.numero)), octets);
      ecrits.push({ id, numero: piece.numero, xml, pdf, octets });
      return { octets, pdf, xml, piece };
    }

    // Facture S de deux taux, virement : désignations repliées (caractères à échapper en XML), unités en toutes lettres, montants
    // à séparateur de milliers (1 234,56 €), référence du bon de commande, date de la prestation, notes PMT, PMD et AAB, enseigne,
    // complément d'adresse du client. Lectures écartées au lisible : désignation tronquée à sa première ligne, unité en code
    // (« HUR »), montant sans séparateur de milliers ou à point décimal, SIREN ou SIRET du client absents, pays omis.
    test('facture S de deux taux, virement : Factur-X PDF/A-3b, XML joint identique au fichier CII, chaque donnée du fichier au lisible', async () => {
      const f = await emettre([
        L({ designation: 'TEST FE-3b main d’œuvre <technicien> & "dépannage" l\'après-midi sur l’installation de chauffage', quantite: 2.333, prixUnitaireHt: 33.33, unite: uniteHeure }),
        L({ designation: 'TEST FE-3b chaudière', quantite: 1, prixUnitaireHt: 1234.56 }),
        L({ designation: 'TEST FE-3b fournitures à 10 %', quantite: 3, prixUnitaireHt: 12.5, tauxTva: 10 }),
      ], { brouillonExtra: { referenceAchat: 'BC-FE3b & <12>', datePrestation: fr(b.jour) } });
      const { pdf } = await facturXVerifie(f.id, 'facture S');
      // Témoins du lisible : la désignation repliée l'est bien sur plusieurs lignes, et le montant porte son séparateur.
      assert.ok(pdf.lignes.some((l) => l.startsWith('TEST FE-3b main d’œuvre')), pdf.texte);
      assert.ok(contient(pdf, '1 234,56 €'), `séparateur de milliers\n${pdf.texte}`);
      assert.ok(!/\bHUR\b/.test(pdf.plat), 'code d’unité imprimé au lieu du libellé');
      const blocFe = blocFactureElectronique(pdf);
      assert.ok(blocFe?.length, `bloc « Facture électronique »\n${pdf.texte}`);
    });

    // BT-8 (option pour les débits, S) et cadre B1 (catégorie « Livraison de biens ») ; BT-81 : chèque, carte, espèces,
    // prélèvement, sans moyen ; BT-34 en courriel. Lectures écartées : option imprimée en code « 5 », moyen en code UNTDID.
    test('option pour les débits, facture B, chaque moyen de paiement et adresse de réception en courriel : chaque donnée au lisible', async () => {
      let s; let bien;
      try {
        await regler({ optionDebits: true });
        s = await emettre([L({ designation: 'TEST FE-3b débits à 20 %', quantite: 2, prixUnitaireHt: 45.67 }), L({ designation: 'TEST FE-3b débits à 10 %', quantite: 1, prixUnitaireHt: 19.99, tauxTva: 10 })]);
        bien = await emettre([L({ designation: 'TEST FE-3b article sous l’option', nature: 'ARTICLE', quantite: 4, prixUnitaireHt: 2.5 })]);
      } finally {
        await regler({ optionDebits: false });
      }
      const debits = await facturXVerifie(s.id, 'facture S avec l’option');
      assert.ok(contient(debits.pdf, 'Option pour le paiement de la taxe d’après les débits'), debits.pdf.texte);
      const articles = await facturXVerifie(bien.id, 'facture B avec l’option');
      assert.ok(!articles.pdf.plat.includes('Option pour le paiement'), 'facture B : aucune option imprimée (BT-8 non écrit)');
      for (const moyen of ['CHEQUE', 'CARTE', 'ESPECES', 'PRELEVEMENT', null]) {
        let f;
        try {
          await regler({ moyenPaiementAttendu: moyen });
          f = await emettre([L({ designation: `TEST FE-3b paiement ${moyen ?? 'non renseigné'}`, quantite: 1.5, prixUnitaireHt: 80.01 })]);
        } finally {
          await regler({ moyenPaiementAttendu: 'VIREMENT' });
        }
        const { pdf } = await facturXVerifie(f.id, `paiement ${moyen}`);
        if (!moyen) assert.ok(!pdf.plat.includes('Moyen de paiement'), 'sans moyen de paiement : aucune ligne');
      }
      let courriel;
      try {
        await regler({ adresseReceptionStatuts: 'statuts.fe3b@vendeur.example' });
        courriel = await emettre([L({ designation: 'TEST FE-3b BT-34 courriel' })]);
      } finally {
        await regler({ adresseReceptionStatuts: BT34 });
      }
      await facturXVerifie(courriel.id, 'BT-34 courriel');
    });

    // Lignes à 0 % : exonération (E, motif et code du cas) avec une ligne à 20 %, facture hors champ (O : ni TVA du vendeur ni du
    // client), ligne à taux zéro (Z, sans motif) avec une ligne à 20 %. Chaque donnée au lisible, dont la catégorie (BT-118,
    // BT-151) et son motif ; le test dédié, plus bas, fait le bilan des trois catégories. Lecture écartée : motif d'exonération
    // omis ; catégorie Z perdue faute de motif.
    test('ligne exonérée (E), facture hors champ (O) et ligne à taux zéro (Z) : catégorie, motif et code d’exonération au lisible', async () => {
      const e = await emettre([L({ designation: 'TEST FE-3b prestation taxée', quantite: 1, prixUnitaireHt: 250 }), L({ designation: 'TEST FE-3b formation exonérée', quantite: 2, prixUnitaireHt: 75.5, tauxTva: 0, casTvaZeroId: casE.id })]);
      await facturXVerifie(e.id, 'ligne E');
      const horsChamp = await emettre([L({ designation: 'TEST FE-3b débours hors champ', quantite: 1, prixUnitaireHt: 42.42, tauxTva: 0, casTvaZeroId: casO.id })]);
      await facturXVerifie(horsChamp.id, 'facture O');
      const z = await emettre([L({ designation: 'TEST FE-3b prestation taxée Z', quantite: 1, prixUnitaireHt: 120 }), L({ designation: 'TEST FE-3b ligne à taux zéro', quantite: 3, prixUnitaireHt: 11.11, tauxTva: 0, casTvaZeroId: casZ.id })]);
      await facturXVerifie(z.id, 'ligne Z');
    });

    // Mention copiée du cas de TVA à 0 % (NC-1, FE-2b ; cadrage version 2, § « FE-3b » : « Mentions de NC-1 et de Q12 A (#809) : à
    // placer dans le cadrage de FE-3b » ; précisions, point 2 : même mise en page que le PDF actuel), imprimée sous « TVA 0 % sur … »
    // (une facture porte au plus un cas, correctif FE-2b Q2 A). Le fichier CII ne porte pas la mention, seulement le motif (BT-120,
    // BT-121) : le lisible complet ne la vérifie pas. Lectures écartées : mention retirée du Factur-X, le motif du bloc « Facture
    // électronique » la remplaçant ; mise en page du Factur-X différente de celle du PDF ordinaire hors ce bloc.
    test('mention du cas de TVA à 0 % (NC-1) au Factur-X, sous « TVA 0 % sur … », comme au PDF ordinaire', async () => {
      for (const [lignes, quoi] of [
        [[L({ designation: 'TEST FE-3b NC-1 taxée', quantite: 1, prixUnitaireHt: 90 }), L({ designation: 'TEST FE-3b NC-1 exonérée', quantite: 1, prixUnitaireHt: 30, tauxTva: 0, casTvaZeroId: casE.id })], 'ligne E et ligne à 20 %'],
        [[L({ designation: 'TEST FE-3b NC-1 hors champ', quantite: 2, prixUnitaireHt: 12.5, tauxTva: 0, casTvaZeroId: casO.id })], 'facture O'],
      ]) {
        const piece = await emettre(lignes);
        const { pdf } = await facturXVerifie(piece.id, quoi);
        const mentions = new Set((await b.sql.query('SELECT "tvaMention" FROM "FactureLigne" WHERE "factureId" = $1 AND "tauxTva" = 0', [piece.id])).rows.map((r) => r.tvaMention));
        assert.equal(mentions.size, 1, `${quoi} : une mention copiée`);
        const [mention] = mentions;
        const rang = pdf.lignes.indexOf(mention);
        assert.ok(rang > 0 && pdf.lignes[rang - 1].startsWith('TVA 0 % sur '), `${quoi} : « ${mention} » sous « TVA 0 % sur … »\n${pdf.texte}`);
        const debut = pdf.lignes.indexOf(TITRE_BLOC);
        const fin = pdf.lignes.findIndex((l, i) => i > debut && l.startsWith('Mentions légales et CGV'));
        assert.ok(debut > 0 && fin > debut, `${quoi} : bloc « Facture électronique »`);
        assert.deepEqual((await pdfOrdinaire(piece.id)).lignes, [...pdf.lignes.slice(0, debut), ...pdf.lignes.slice(fin)], `${quoi} : même texte que le PDF ordinaire hors le bloc`);
      }
    });

    // Avis, § 2.5, point 1 : chaque donnée du fichier « en clair ». Une désignation peut porter des caractères que XML 1.0 admet
    // (le fichier CII les écrit tels quels) mais que WinAnsi n'encode pas : Ω (unité de résistance d'un électricien), ł, č. Les
    // polices incorporées du Factur-X (Liberation Sans et Mono 2.1.5) ont ces trois glyphes. Lecture écartée : le texte du
    // PDF ordinaire (texteWinAnsi, documents/gabarit.ts), qui imprime « ? » pour Ω et ł et « c » pour č, soit une autre donnée
    // que celle du fichier (point B du rapport des tests, tranché par Claude Code le 31-12-2026 : le PDF/A garde chaque caractère
    // que ses trois polices dessinent). Le PDF ordinaire, hors périmètre (N-08), garde texteWinAnsi. Un caractère qu'aucune
    // police incorporée ne dessine (⌀, émoji) suit texteWinAnsi, PDF/A interdisant le glyphe .notdef : ce Factur-X est écrit
    // dans le dossier de sortie, pour que veraPDF le juge en CI, mais n'est pas soumis au lisible complet (écart connu).
    test('désignation aux caractères hors WinAnsi que les polices incorporées savent imprimer (Ω, ł, č) : imprimée telle qu’au fichier ; PDF ordinaire inchangé', async () => {
      const designation = 'TEST FE-3b résistance 10 Ω, chantier Łódź et Brno (č)';
      const f = await emettre([L({ designation, quantite: 1, prixUnitaireHt: 64 })]);
      const xml = await cii.fichierCiiDeLaPiece(b.prisma, f.id);
      assert.ok(xml.includes(`<ram:Name>${designation}</ram:Name>`), 'le fichier CII porte la désignation telle que saisie');
      const { pdf } = await facturXVerifie(f.id, 'désignation hors WinAnsi');
      assert.ok(pdf.lignes.some((l) => l.startsWith('TEST FE-3b résistance 10 Ω,')) && pdf.lignes.includes('chantier Łódź et Brno (č)'), pdf.texte);
      const ordinaire = await pdfOrdinaire(f.id);
      assert.ok(ordinaire.lignes.some((l) => l.startsWith('TEST FE-3b résistance 10 ?,')) && ordinaire.lignes.includes('chantier ?ódz et Brno (c)'), `PDF ordinaire inchangé (texteWinAnsi)\n${ordinaire.texte}`);
      // ⌀ (U+2300) et 🔧 : absents des polices incorporées, imprimés « ? » comme dans le PDF ordinaire ; structure et XML vérifiés.
      const g = await emettre([L({ designation: 'TEST FE-3b tube ⌀ 22 🔧', quantite: 1, prixUnitaireHt: 8 })]);
      const res = await facturX(g.id);
      assert.equal(res.status, 200);
      const lu = lire.lireFacturX(res.body);
      const xmlG = await cii.fichierCiiDeLaPiece(b.prisma, g.id);
      assert.deepEqual(lu.erreurs, []);
      assert.equal(lu.xml, xmlG);
      const texteG = await lirePdf(res.body);
      assert.ok(texteG.lignes.some((l) => l.startsWith('TEST FE-3b tube ? 22 ? ')), texteG.texte);
      const pieceG = await pieceEnBase(g.id);
      mkdirSync(SORTIE, { recursive: true });
      writeFileSync(join(SORTIE, nomFichier(pieceG.numero)), res.body);
      ecrits.push({ id: g.id, numero: pieceG.numero, xml: xmlG, pdf: texteG, octets: res.body });
    });

    // BG-15 (lieu de livraison, avec son pays) d'une intervention sur un site en France.
    test('facture d’une intervention sur un site : lieu de livraison et son pays au lisible', async () => {
      const site = await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Site FE-3b ${b.suffixe()}`, adresse: '3 chemin du Site', complementAdresse: 'Entrée B', codePostal: '69001', ville: 'Lyon', codePays: 'FR' }), 201);
      const intervention = await b.ok(b.appeler('post', '/interventions', { clientId: client.id, titre: `TEST FE-3b intervention ${b.suffixe()}`, siteId: site.id }), 201);
      const piece = await b.ok(b.appeler('post', '/factures', {
        clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'INTERVENTION', interventionId: intervention.id,
        lignes: [L({ designation: 'TEST FE-3b dépannage sur site', quantite: 1.25, prixUnitaireHt: 60 })],
      }), 201);
      await b.ok(b.modifierBrouillon(piece.id, { datePrestation: fr(b.jour) }));
      const f = await b.emise(piece.id);
      const { pdf } = await facturXVerifie(f.id, 'intervention');
      assert.ok(contient(pdf, 'Lieu de livraison : 3 chemin du Site, Entrée B, 69001 Lyon, France (FR)'), pdf.texte);
    });

    // Facture de biens (B) livrée ailleurs que sur le site de facturation : la mise en page imprime « Adresse de livraison : … »
    // (lot RI-3, enTete.ts) ; le bloc n'en ajoute que le pays. Lecture écartée : la même adresse imprimée deux fois, sous deux noms.
    test('facture de biens livrée sur un autre site : adresse de livraison imprimée une fois, et son pays au lisible', async () => {
      const site = await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Site B FE-3b ${b.suffixe()}`, adresse: '5 quai des Livraisons', codePostal: '33000', ville: 'Bordeaux', codePays: 'FR' }), 201);
      const intervention = await b.ok(b.appeler('post', '/interventions', { clientId: client.id, titre: `TEST FE-3b livraison ${b.suffixe()}`, siteId: site.id }), 201);
      const piece = await b.ok(b.appeler('post', '/factures', {
        clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'INTERVENTION', interventionId: intervention.id,
        lignes: [L({ designation: 'TEST FE-3b pièces livrées', nature: 'ARTICLE', quantite: 2, prixUnitaireHt: 40 })],
      }), 201);
      await b.ok(b.modifierBrouillon(piece.id, { datePrestation: fr(b.jour) }));
      const f = await b.emise(piece.id);
      const { pdf } = await facturXVerifie(f.id, 'facture B livrée ailleurs');
      assert.deepEqual(pdf.lignes.filter((l) => /^(Adresse|Lieu|Pays) de livraison/.test(l)), ['Adresse de livraison : 5 quai des Livraisons, 33000 Bordeaux', 'Pays de livraison : France (FR)'], pdf.texte);
    });

    // Facture d'échéance d'un abonnement trimestriel remisé (3,33 %) : BT-147 et BT-148 dans la sous-ligne, BG-26 et BG-14 ; puis
    // son avoir total (BG-3). Montants recopiés du fichier, jamais calculés ici.
    test('facture d’échéance remisée et son avoir total : prix de base, remise, période et facture d’origine au lisible', async () => {
      const contrat = await b.creerContrat({ client, type: 'ABONNEMENT', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', tauxRemise: '3.33', lignes: [
        b.ligne({ designation: 'TEST FE-3b abonnement remisé', prixUnitaireHt: '123.45' }),
        b.ligne({ designation: 'TEST FE-3b abonnement plein', prixUnitaireHt: '45.55', tauxTva: '10', prixPeriodeHt: '136.65' }),
      ] });
      const facture = await b.facturer(contrat.id, '2025-04-01');
      const f = await b.emise(facture.id);
      const { pdf } = await facturXVerifie(f.id, 'échéance remisée');
      assert.ok(contient(pdf, 'Prix de base 370,35 € HT'), pdf.texte);
      const avoir = (await b.ok(b.avoirTotal(f.id))).avoir;
      await facturXVerifie(avoir.id, 'avoir total d’une échéance remisée');
    });

    // RC-924-B de #925 : facture complémentaire d'une échéance (ligne ajoutée en cours de mois, période propre à la ligne).
    test('facture complémentaire d’une échéance : période de la ligne ajoutée au lisible', async () => {
      const contrat = await b.creerContrat({ client, lignes: [b.ligne({ designation: 'TEST FE-3b abonnement mensuel', prixUnitaireHt: '100' })] });
      const mai = await b.facturer(contrat.id, '2025-05-01');
      await facturXVerifie((await b.emise(mai.id)).id, 'échéance de mai');
      await b.ok(b.ajouterLigne(contrat.id, b.ligne({ designation: 'TEST FE-3b ligne ajoutée', prixUnitaireHt: '31', dateDebut: '10-05-2025' })), 201);
      const complement = await b.facturer(contrat.id, '2025-05-01');
      await facturXVerifie((await b.emise(complement.id)).id, 'facture complémentaire');
    });

    // Critère du cadrage : « même XML et même texte avant et après un règlement, un avoir partiel et l'avoir total » ; R-FE3-3 :
    // ni mention de statut ni bloc « Règlements et avoirs », alors que le PDF ordinaire les porte ; copie figée : société et
    // fiche du client changées après l'émission. Facture A : avoir partiel, puis règlement du reste (réglée) ; facture B : avoir
    // total (annulée). Lectures écartées : Factur-X recalculé à chaque demande comme le PDF ordinaire (mention « Facture
    // réglée. », bloc « Règlements et avoirs », « FACTURE ANNULÉE — … »), identité ou fiche lues du jour.
    test('état d’émission : même XML et même texte du Factur-X après un avoir partiel, un règlement, l’avoir total et un changement des fiches ; le PDF ordinaire porte, lui, la situation', async () => {
      const a = await emettre([L({ designation: 'TEST FE-3b facture A', quantite: 2, prixUnitaireHt: 123.45 }), L({ designation: 'TEST FE-3b facture A à 10 %', quantite: 1, prixUnitaireHt: 50, tauxTva: 10 })]);
      const initial = await facturXVerifie(a.id, 'facture A émise');
      // Les dates d'un PDF sont à la seconde : relire plus d'une seconde après l'émission prouve qu'elles sont celles de
      // l'émission (précisions, point 2) et non l'instant de la lecture. Lecture écartée : Factur-X daté du jour de sa lecture.
      await new Promise((resolve) => { setTimeout(resolve, 1100); });
      const relu = async (quoi) => {
        const res = await facturX(a.id);
        assert.equal(res.status, 200, quoi);
        assert.deepEqual(datesDu(res.body), datesDu(initial.octets), `${quoi} : dates de l’émission`);
        const lu = lire.lireFacturX(res.body);
        assert.equal(lu.xml, initial.xml, `${quoi} : même XML`);
        const texte = await lirePdf(res.body);
        assert.deepEqual(texte.lignes, initial.pdf.lignes, `${quoi} : même texte`);
        for (const mention of SITUATION) assert.ok(!texte.plat.includes(mention), `${quoi} : « ${mention} » dans le Factur-X`);
      };
      const partiel = await b.ok(o.avoirPartiel(a.id, [{ designation: 'TEST FE-3b geste', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 20, tauxTva: 20, unite: uniteForfait }]), 201);
      await relu('un avoir partiel');
      const apresAvoir = await pdfOrdinaire(a.id);
      assert.ok(apresAvoir.lignes.includes('Règlements et avoirs'), `PDF ordinaire : bloc « Règlements et avoirs »\n${apresAvoir.texte}`);
      assert.ok(apresAvoir.plat.includes(`Avoir ${partiel.numero} du `), apresAvoir.texte);
      const reste = (await b.sql.query('SELECT f."totalTtc" - av."totalTtc" AS reste FROM "Facture" f, "Facture" av WHERE f."id" = $1 AND av."id" = $2', [a.id, partiel.id])).rows[0].reste;
      await b.ok(b.appeler('post', '/reglements', { clientId: client.id, dateReglement: fr(b.jour), montant: Number(reste), moyen: 'VIREMENT', affectations: [{ factureId: a.id, montant: Number(reste) }] }), 201);
      assert.equal((await pieceEnBase(a.id)).statut, 'REGLEE', 'facture A soldée');
      await relu('un règlement qui solde la facture');
      const reglee = await pdfOrdinaire(a.id);
      assert.ok(reglee.lignes.includes('Facture réglée.'), `PDF ordinaire : mention « Facture réglée. »\n${reglee.texte}`);
      try {
        await regler({ raisonSociale: 'TEST Autre raison sociale FE-3b', iban: 'FR1420041010050500013M02606', bic: 'PSSTFRPPPAR', moyenPaiementAttendu: 'CHEQUE', adresseReceptionStatuts: 'autre.fe3b@vendeur.example' });
        await b.ok(b.appeler('put', `/clients/${client.id}`, { adresseFacturationElectronique: '200000008_AUTRE' }));
        await relu('un changement de la société et de la fiche du client');
      } finally {
        await regler(SOCIETE);
        await b.ok(b.appeler('put', `/clients/${client.id}`, { adresseFacturationElectronique: '200000008_FACTURES' }));
      }
      // Facture B : avoir total.
      const fb = await emettre([L({ designation: 'TEST FE-3b facture B à annuler', quantite: 3, prixUnitaireHt: 33.33 })]);
      const avantB = await facturXVerifie(fb.id, 'facture B émise');
      const total = (await b.ok(b.avoirTotal(fb.id))).avoir;
      assert.equal((await pieceEnBase(fb.id)).statut, 'ANNULEE');
      const resB = await facturX(fb.id);
      assert.equal(resB.status, 200, 'une facture annulée garde son Factur-X');
      assert.deepEqual(datesDu(resB.body), datesDu(avantB.octets), 'avoir total : dates de l’émission');
      assert.equal(lire.lireFacturX(resB.body).xml, avantB.xml, 'avoir total : même XML');
      const texteB = await lirePdf(resB.body);
      assert.deepEqual(texteB.lignes, avantB.pdf.lignes, 'avoir total : même texte');
      assert.ok(!texteB.plat.includes('FACTURE ANNULÉE'), 'aucune mention d’annulation dans le Factur-X');
      const annulee = await pdfOrdinaire(fb.id);
      assert.ok(annulee.plat.includes('FACTURE ANNULÉE — ce document ne vaut pas justificatif de créance.'), `PDF ordinaire : mention d’annulation\n${annulee.texte}`);
      // Les avoirs ont aussi leur Factur-X.
      await facturXVerifie(partiel.id, 'avoir partiel de la facture A');
      await facturXVerifie(total.id, 'avoir total de la facture B');
    });

    // Précisions, point 3 : « Le bloc des totaux dus après la réduction d'un avoir est gardé : il ne lit que les avoirs antérieurs
    // ou égaux à celui-ci, donc ne change plus après l'émission. » Lecture écartée : bloc retiré du Factur-X, ou recalculé avec
    // l'avoir suivant.
    test('avoir partiel : le Factur-X garde les totaux dus après la réduction, identiques après un second avoir', async () => {
      const f = await emettre([L({ designation: 'TEST FE-3b facture à deux avoirs', quantite: 4, prixUnitaireHt: 87.65 })]);
      const premier = await b.ok(o.avoirPartiel(f.id, [{ designation: 'TEST FE-3b premier geste', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 30.01, tauxTva: 20, unite: uniteForfait }]), 201);
      const avant = await facturXVerifie(premier.id, 'premier avoir partiel');
      assert.ok(avant.pdf.lignes.includes(TITRE_APRES_REDUCTION), `bloc des totaux dus après la réduction\n${avant.pdf.texte}`);
      await b.ok(o.avoirPartiel(f.id, [{ designation: 'TEST FE-3b second geste', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 40.02, tauxTva: 20, unite: uniteForfait }]), 201);
      const res = await facturX(premier.id);
      assert.equal(res.status, 200);
      assert.deepEqual((await lirePdf(res.body)).lignes, avant.pdf.lignes, 'même texte après le second avoir');
      assert.equal(lire.lireFacturX(res.body).xml, avant.xml, 'même XML après le second avoir');
    });

    // Hors périmètre : le PDF actuel ne change pas (N-08, #411). Pour une facture émise sans règlement ni avoir, il a le même texte
    // que le Factur-X hors le bloc « Facture électronique » (même mise en page), sans fichier joint, XMP Factur-X ni PDF/A ; son
    // nom reste `<numéro>.pdf`. Lectures écartées : bloc « Facture électronique » ou fichier joint ajoutés au PDF ordinaire.
    test('PDF ordinaire inchangé : ni fichier joint, ni XMP Factur-X, ni bloc « Facture électronique » ; même texte que le Factur-X hors ce bloc', async () => {
      const f = await emettre([L({ designation: 'TEST FE-3b comparaison des deux PDF avec une désignation assez longue pour se replier', quantite: 1.5, prixUnitaireHt: 1999.99 })], { brouillonExtra: { referenceAchat: 'BC-FE3b-PDF', datePrestation: fr(b.jour) } });
      const { pdf } = await facturXVerifie(f.id, 'facture comparée');
      const res = await b.ok(b.appeler('get', `/factures/${f.id}/document.pdf`));
      const ordinaire = await lirePdf(res);
      const brut = res.toString('latin1');
      assert.ok(!/\/EmbeddedFile|\/AFRelationship|\/AF \[|fx:DocumentType|pdfaid:part/.test(brut), 'PDF ordinaire : ni fichier joint, ni AF, ni XMP Factur-X, ni PDF/A');
      assert.ok(!ordinaire.lignes.includes(TITRE_BLOC), 'PDF ordinaire : aucun bloc « Facture électronique »');
      const bloc = blocFactureElectronique(pdf);
      const sansBloc = pdf.lignes.filter((l, i) => {
        const debut = pdf.lignes.indexOf(TITRE_BLOC);
        return i < debut || i > debut + bloc.length;
      });
      assert.deepEqual(ordinaire.lignes, sansBloc, 'même texte, hors le bloc « Facture électronique »');
    });

    // R-1149-2 (réponse de Nelson du 31-12-2026, « Imprimer la date au Factur-X seul » ; précisions du cadrage, #1146, commentaire
    // 8267052264, critères observables) : le Factur-X d'un avoir montre « Date d’échéance : <date de l'avoir> » dans son bloc, au
    // format de « Émis le », à sa place dans le bloc, à la date de BT-9 du fichier joint ; le PDF ordinaire du même avoir ne
    // porte ni « Échéance : » ni « Date d’échéance » (RC-10, réponse « a » de Nelson du 13-12-2026) et garde le texte du Factur-X hors
    // du bloc. Le XML joint reste le fichier CII de la pièce (facturXVerifie : fichierCiiDeLaPiece, soit ecrireCii du modèle
    // canonique lu en base), et la table des représentations refuse tout chemin nouveau du fichier. Trois avoirs d'une pièce
    // « B2B France » : avoir partiel, avoir total, avoir de résiliation (exemple de contrats-recurrents-avoir-resiliation.test.mjs :
    // annuel 2026 à 100 € HT par mois, réglé, résilié au 30-06-2026 : 600 € HT, 720 € TTC). Lectures écartées : ligne absente du
    // Factur-X (BT-9 lu dans « Émis le ») ; « Échéance : » ajoutée à l'en-tête de l'avoir ou à son PDF ordinaire ; ligne hors du bloc
    // ou à une autre place ; autre ligne du bloc changée ; date autre que BT-9 ou au format AAAA-MM-JJ ; avoir de résiliation oublié ;
    // échéance de la facture d'origine reprise sur l'avoir (BT-9 et ligne) : chaque facture d'origine échoit à J+30, et non le jour
    // de l'avoir (suivi de l'audit des montants de #1159).
    test('R-1149-2 : avoir partiel, avoir total et avoir de résiliation : « Date d’échéance : <date de l’avoir> » au bloc du Factur-X seul ; PDF ordinaire sans échéance, même texte hors du bloc ; XML joint inchangé', async () => {
      // Libellés d'échéance du critère : « Échéance : » de l'en-tête d'une facture, « Date d’échéance » (toute casse, apostrophe
      // droite ou typographique), comptés dans le texte aplati (une coupure de ligne ne les cache pas).
      const echeances = (pdf) => ({ entete: (pdf.plat.match(/Échéance :/g) ?? []).length, date: (pdf.plat.match(/date d['’]échéance/gi) ?? []).length });
      // Échéance des factures d'origine : J+30, distincte du jour de l'avoir (l'avoir naît émis le jour civil de l'entreprise).
      const j30 = new Date(Date.parse(`${b.jour}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
      // Brouillon hors affaire daté du jour, échéance J+30 (la route du brouillon ne change pas les dates d'une telle facture), émis.
      const emettreJ30 = async (lignes) => b.emise((await b.ok(b.appeler('post', '/factures', {
        clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(j30), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST FE-3b R-1149-2 échéance J+30', lignes,
      }), 201)).id);
      async function avoirVerifie(id, quoi, origineId) {
        const { pdf, xml } = await facturXVerifie(id, quoi);
        const enBase = await b.facture(id);
        assert.equal(enBase.type, 'AVOIR', `${quoi} : avoir`);
        const origine = await b.facture(origineId);
        assert.equal(origine.dateEcheance, j30, `${quoi} : facture d’origine à J+30`);
        assert.notEqual(origine.dateEcheance, enBase.dateEmission, `${quoi} : l’échéance d’origine diffère de la date de l’avoir`);
        assert.equal(enBase.dateEcheance, enBase.dateEmission, `${quoi} : l’échéance d’un avoir est sa date`);
        // Date lue de BT-9 du fichier joint : celle de l'avoir en base, imprimée JJ-MM-AAAA.
        const bt9 = valOuNul(lireXml(xml), `${REGLEMENT}/ram:SpecifiedTradePaymentTerms/ram:DueDateDateTime/udt:DateTimeString`);
        assert.equal(bt9, enBase.dateEcheance.replace(/-/g, ''), `${quoi} : BT-9 du fichier joint`);
        const date = dateFr(bt9);
        const attendue = `Date d’échéance : ${date}`;
        // Bloc entier : un avoir ne porte aucun bloc paiement (FE-2a-2 Q4, A ; copiesEmission.ts, copiesAvoir), donc aucune ligne
        // « Moyen de paiement » ; la ligne suit les données des parties et ferme ici le bloc (avoirs à 20 %, sans option pour les
        // débits ni lieu de livraison). Sa place juste avant « Moyen de paiement » s'éprouve sur le modèle (test sans base, plus bas).
        const blocFe = blocFactureElectronique(pdf);
        assert.deepEqual(blocFe, [
          `SIREN du vendeur : ${SOCIETE.siren}`,
          `Adresse électronique du vendeur (statuts de la facture) : ${BT34}`,
          'Pays du vendeur : France (FR)',
          'SIRET du client : 20000000800017',
          'Adresse électronique de facturation du client : 200000008_FACTURES',
          'Pays du client : France (FR)',
          attendue,
        ], `${quoi} : bloc « Facture électronique »\n${pdf.texte}`);
        assert.deepEqual(echeances(pdf), { entete: 0, date: 1 }, `${quoi} : une seule échéance au Factur-X, celle du bloc\n${pdf.texte}`);
        assert.ok(pdf.lignes.includes(`Émis le ${date}`), `${quoi} : en-tête « Émis le » inchangé\n${pdf.texte}`);
        // PDF ordinaire du même avoir : sans échéance (RC-10 a), même texte que le Factur-X hors du bloc.
        const ordinaire = await pdfOrdinaire(id);
        assert.deepEqual(echeances(ordinaire), { entete: 0, date: 0 }, `${quoi} : PDF ordinaire sans échéance\n${ordinaire.texte}`);
        assert.ok(ordinaire.lignes.includes(`Émis le ${date}`), `${quoi} : PDF ordinaire « Émis le »\n${ordinaire.texte}`);
        const debut = pdf.lignes.indexOf(TITRE_BLOC);
        assert.deepEqual(ordinaire.lignes, [...pdf.lignes.slice(0, debut), ...pdf.lignes.slice(debut + 1 + blocFe.length)], `${quoi} : même texte que le Factur-X, hors le bloc « Facture électronique »`);
      }
      // Avoir partiel, puis avoir total.
      const a = await emettreJ30([L({ designation: 'TEST FE-3b R-1149-2 facture A', quantite: 2, prixUnitaireHt: 61.73 })]);
      const partiel = await b.ok(o.avoirPartiel(a.id, [{ designation: 'TEST FE-3b R-1149-2 geste', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 15.5, tauxTva: 20, unite: uniteForfait }]), 201);
      await avoirVerifie(partiel.id, 'avoir partiel', a.id);
      const fb = await emettreJ30([L({ designation: 'TEST FE-3b R-1149-2 facture B', quantite: 1, prixUnitaireHt: 48.9 })]);
      const total = (await b.ok(b.avoirTotal(fb.id))).avoir;
      await avoirVerifie(total.id, 'avoir total', fb.id);
      // Avoir de résiliation (POST /factures/:id/avoir-resiliation).
      const ct = await b.creerContrat({ client, dateDebut: '01-01-2026', periodiciteFacturationMois: 12, lignes: [b.ligne({ designation: `TEST FE-3b R-1149-2 résiliation ${b.suffixe()}`, prixUnitaireHt: '100', dateDebut: '01-01-2026' })] });
      const echeance = await b.facturer(ct.id, '2026-01-01', { dateEcheance: fr(j30) });
      await b.emise(echeance.id);
      const fr2026 = await b.facture(echeance.id);
      await b.ok(b.appeler('post', '/reglements', {
        clientId: client.id, dateReglement: fr(b.jour), montant: Number(fr2026.totalTtc), moyen: 'VIREMENT', reference: `TEST-FE3B-R11492-${b.suffixe()}`, affectations: [{ factureId: fr2026.id, montant: Number(fr2026.totalTtc) }],
      }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${ct.id}/resiliation`, { initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation FE-3b R-1149-2', canal: 'LETTRE_RECOMMANDEE', dateDemande: '30-05-2026', dateEffet: '30-06-2026' }));
      const resiliation = await b.ok(b.appeler('post', `/factures/${fr2026.id}/avoir-resiliation`, { totalTtcAttendu: 720 }), 201);
      assert.deepEqual([resiliation.avoir.totalHt, resiliation.avoir.totalTtc], [600, 720], 'avoir de résiliation de l’exemple');
      await avoirVerifie(resiliation.avoir.id, 'avoir de résiliation', fr2026.id);
    });

    // --- Refus ---
    // Précisions, point 1 : refus 409 du PDF (pièce non émise), puis 409 pour une pièce hors du circuit « B2B France » ; 404 pour
    // une pièce inconnue ; aucun refus n'écrit. Le PDF ordinaire d'une pièce hors circuit reste servi. Lectures écartées : un
    // Factur-X sans fichier pour un particulier, un client UE ou hors UE ; circuit lu de la fiche du jour.
    test('refus : brouillon (409), pièces hors du circuit « B2B France » (409 : particulier, B2B UE, B2B hors UE, avoir d’un particulier), pièce inconnue (404), sans rien écrire', async () => {
      const prestation = () => [L({ designation: `TEST FE-3b hors circuit ${b.suffixe()}`, quantite: 1, prixUnitaireHt: 10 })];
      const avecDate = { brouillonExtra: { datePrestation: fr(b.jour) } };
      const enCours = await brouillon(prestation());
      await b.refuse(() => facturX(enCours.id), 409, REFUS_NON_EMISE, 'brouillon « B2B France »');
      for (const pour of [particulier, clientUe, clientHorsUe]) {
        const f = await emettre(prestation(), { pour, ...avecDate });
        await b.refuse(() => facturX(f.id), 409, REFUS_HORS_CIRCUIT, `facture ${pour.typeClient}`);
        assert.equal((await b.appeler('get', `/factures/${f.id}/document.pdf`)).status, 200, `${pour.typeClient} : le PDF ordinaire reste servi`);
        if (pour === particulier) {
          const avoir = (await b.ok(b.avoirTotal(f.id))).avoir;
          await b.refuse(() => facturX(avoir.id), 409, REFUS_HORS_CIRCUIT, 'avoir d’un particulier');
        }
      }
      // Fiche passée « B2B France » après l'émission : le circuit est celui de la copie à l'émission.
      const avant = await emettre(prestation(), { pour: clientHorsUe, ...avecDate });
      try {
        await b.ok(b.appeler('put', `/clients/${clientHorsUe.id}`, { typeClient: 'B2B_FRANCE', siren: '300000007', adresseFacturationElectronique: '300000007_HORSUE' }));
        await b.refuse(() => facturX(avant.id), 409, REFUS_HORS_CIRCUIT, 'facture émise hors circuit, fiche passée « B2B France » ensuite');
      } finally {
        await b.ok(b.appeler('put', `/clients/${clientHorsUe.id}`, { typeClient: 'B2B_HORS_UE', siren: null, adresseFacturationElectronique: null }));
      }
      await b.refuse(() => facturX(randomUUID()), 404, INTROUVABLE, 'pièce inconnue');
      await b.refuse(() => facturX('inexistant'), 404, INTROUVABLE, 'identifiant libre');
    });

    // Mutant M14 de #923 (N1 : « un test sera utile quand une route lira le modèle canonique ») : un brouillon d'échéance abandonné
    // (statut ABANDONNEE, sans numéro) n'a ni modèle canonique ni Factur-X. La route le refuse d'abord comme le PDF (409) ; le
    // modèle canonique lu directement est nul. Lecture écartée : lireModeleCanonique sans le statut abandonné.
    test('brouillon d’échéance abandonné (M14 de #923) : 409 du PDF, aucun modèle canonique', async () => {
      const contrat = await b.creerContrat({ client, lignes: [b.ligne({ designation: 'TEST FE-3b abonnement abandonné', prixUnitaireHt: '80' })] });
      const facture = await b.facturer(contrat.id, '2025-07-01');
      await b.ok(b.appeler('post', `/factures/${facture.id}/abandon`, { motif: 'TEST abandon du brouillon FE-3b' }));
      assert.equal((await pieceEnBase(facture.id)).statut, 'ABANDONNEE');
      await b.refuse(() => facturX(facture.id), 409, REFUS_NON_EMISE, 'brouillon abandonné');
      assert.equal(await mc.lireModeleCanonique(b.prisma, facture.id), null, 'brouillon abandonné : aucun modèle canonique');
    });

    // Précisions, point 1 : « fichier CII impossible (message du générateur, par exemple un caractère que XML 1.0 n'admet pas) »
    // : 409 avec le message, sans écrire ; le PDF ordinaire de la pièce reste servi. Lecture écartée : Factur-X rendu avec un
    // XML mal formé, ou le caractère retiré en silence de la copie figée.
    test('fichier CII impossible (U+000B d’une désignation collée) : 409 au message du générateur, sans rien écrire ; le PDF ordinaire reste servi', async () => {
      const f = await emettre([L({ designation: 'TEST FE-3b ligne\u000Bcollée', quantite: 1, prixUnitaireHt: 10 })]);
      await b.refuse(() => facturX(f.id), 409, 'Fichier CII impossible : ram:Name porte un caractère que XML 1.0 n’admet pas (U+000B).', 'désignation avec U+000B');
      assert.equal((await b.appeler('get', `/factures/${f.id}/document.pdf`)).status, 200, 'le PDF ordinaire reste servi');
    });

    // --- Droits (précisions, point 1 ; « mêmes droits que le PDF ») ---
    // Administration (SA, AD, AD-COM, DIR) : 200, même document ; assistante technique (AT, AT2, périmètre du poste) : 200 sur une
    // pièce de son poste, 404 sur toute autre, avant le 409 d'un brouillon ou d'une pièce hors circuit ; autres types : 403 avant
    // tout document, pièce existante ou non. Aucune lecture ni aucun refus n'écrit. Lectures écartées : périmètre de l'assistante
    // technique ignoré (200 sur une pièce de l'administration), 409 rendu avant le 404 du périmètre, 404 rendu avant le 403.
    test('droits : administration 200, assistante technique sur les pièces de son poste seulement (404 avant tout refus), autres types 403 avant tout document, sans rien écrire', async () => {
      const piece = await emettre([L({ designation: 'TEST FE-3b droits administration', quantite: 1, prixUnitaireHt: 12.34 })]);
      const deReference = await facturXVerifie(piece.id, 'pièce de l’administration');
      for (const compte of ['AD', 'AD-COM', 'DIR']) {
        const res = await b.sansEcriture(() => facturX(piece.id, b.par(compte)), 200, compte);
        assert.deepEqual((await lirePdf(res)).lignes, deReference.pdf.lignes, `${compte} : même document`);
        assert.equal(lire.lireFacturX(res).xml, deReference.xml, `${compte} : même XML`);
      }
      // Pièce du poste d'assistante technique : brouillon créé et émis par AT ; lue par AT et AT2 (périmètre du poste).
      const duPoste = await emettre([L({ designation: 'TEST FE-3b droits assistante technique', quantite: 1, prixUnitaireHt: 23.45 })], { auth: b.par('AT') });
      const reference = await facturXVerifie(duPoste.id, 'pièce du poste d’assistante technique');
      for (const compte of ['AT', 'AT2']) {
        const res = await b.sansEcriture(() => facturX(duPoste.id, b.par(compte)), 200, compte);
        assert.equal(lire.lireFacturX(res).xml, reference.xml, `${compte} : même XML`);
      }
      const brouillonAdmin = await brouillon([L({ designation: 'TEST FE-3b brouillon de l’administration' })]);
      const horsCircuitAdmin = await emettre([L({ designation: 'TEST FE-3b hors circuit de l’administration' })], { pour: particulier, brouillonExtra: { datePrestation: fr(b.jour) } });
      for (const compte of ['AT', 'AT2']) {
        for (const [id, quoi] of [[piece.id, 'pièce émise de l’administration'], [brouillonAdmin.id, 'brouillon de l’administration (409 pour elle)'], [horsCircuitAdmin.id, 'pièce hors circuit de l’administration (409 pour elle)'], [randomUUID(), 'pièce inconnue']]) {
          await b.refuse(() => facturX(id, b.par(compte)), 404, INTROUVABLE, `${compte}, ${quoi}`);
        }
      }
      for (const compte of ['CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM']) {
        for (const [id, quoi] of [[piece.id, 'pièce émise'], [duPoste.id, 'pièce du poste d’assistante technique'], [randomUUID(), 'pièce inconnue']]) {
          await b.refuse(() => facturX(id, b.par(compte)), 403, REFUS_GESTION, `${compte}, ${quoi}`);
        }
      }
    });

    // Session seulement (N2 de #895) : sans en-tête, autre schéma, jeton invalide, compte inconnu, clé d'intégration de tous les
    // scopes : 401 avant tout droit et tout document ; aucune route /api/v1 ne sert le Factur-X (404). Lectures écartées : clé
    // admise comme une session, route ouverte sous /api/v1.
    test('session seulement : 401 sans session, avec un autre schéma, un jeton invalide, un compte inconnu ou une clé d’intégration ; aucune route /api/v1', async () => {
      const piece = await emettre([L({ designation: 'TEST FE-3b sans session', quantite: 1, prixUnitaireHt: 9.99 })]);
      const cle = await o.cleIntegration();
      const parCle = b.entete(cle.apiKey);
      assert.equal((await b.request(b.app).get('/api/v1/clients').set(parCle)).status, 200, 'la clé est valide');
      for (const id of [piece.id, randomUUID()]) {
        await b.refuse(() => facturX(id, null), 401, 'Authentification requise', 'sans en-tête');
        await b.refuse(() => facturX(id, { Authorization: `Basic ${Buffer.from('a:b').toString('base64')}` }), 401, 'Authentification requise', 'autre schéma');
        await b.refuse(() => facturX(id, b.entete('jeton-invalide')), 401, 'Session expirée ou invalide', 'jeton invalide');
        await b.refuse(() => facturX(id, b.entete(b.jwt.sign({ id: randomUUID() }, process.env.JWT_SECRET))), 401, 'Compte introuvable ou révoqué', 'compte inconnu');
        await b.refuse(() => facturX(id, parCle), 401, 'Session expirée ou invalide', 'clé d’intégration');
      }
      assert.equal((await b.request(b.app).get(`/api/v1${ROUTE(piece.id)}`).set(parCle)).status, 404, 'aucune route /api/v1');
    });

    // --- Bilan du passage ---
    // Avis, § 2.5, point 1 : « chaque donnée (BT) que FE-3a écrit dans le CII apparaît dans le PDF, en clair », le libellé
    // suffisant pour une valeur de liste de codes. BT-118 et BT-151 (catégorie de TVA) sont écrits pour chaque ventilation et
    // chaque ligne ; à 20 % ou 10 %, S se lit par le taux. Autre catégorie : ligne « Catégorie de TVA à <taux> : <libellé>
    // (<code>) » du bloc « Facture électronique », libellés d'Iris (tvaZeroUnites/metier.ts), décision de Claude Code du
    // 31-12-2026 sur le point A du rapport des tests. Lectures écartées : catégorie lue par le seul taux « 0 % » ; code seul ;
    // catégorie Z (sans motif) omise ; O imprimé sans taux.
    test('catégorie de TVA d’une ventilation à 0 % (BT-118, BT-151 : E, O, Z) : ligne « Catégorie de TVA à 0 % : <libellé> (<code>) » au lisible', () => {
      for (const [categorie, attendu] of [['E', 'Catégorie de TVA à 0 % : Exonération (E)'], ['O', 'Catégorie de TVA à 0 % : Hors champ (O)'], ['Z', 'Catégorie de TVA à 0 % : Taux zéro (Z)']]) {
        const pieces = ecrits.filter((e) => e.xml.includes(`<ram:CategoryCode>${categorie}</ram:CategoryCode>`));
        assert.ok(pieces.length, `aucun Factur-X de catégorie ${categorie} vérifié par ce passage`);
        for (const e of pieces) assert.ok(e.pdf.lignes.includes(attendu), `${e.numero} : « ${attendu} »\n${e.pdf.texte}`);
      }
    });

    // Chaque représentation de la table a été éprouvée sur au moins une pièce (une ligne de la table qui ne serait jamais
    // rencontrée ne prouverait rien), et chaque Factur-X du passage est dans le dossier de sortie, un par pièce.
    test('couverture : chaque chemin de la table des représentations rencontré sur une pièce émise ; dossier de sortie : un Factur-X par pièce', () => {
      assert.ok(ecrits.length >= 18, `Factur-X vérifiés par ce passage : ${ecrits.length}`);
      const jamais = Object.keys(REPRESENTATIONS).filter((ch) => !rencontres.has(ch));
      assert.deepEqual(jamais, [], 'chemins de la table jamais rencontrés');
      const presents = readdirSync(SORTIE).filter((nom) => nom.startsWith(PREFIXE_FICHIER)).sort();
      assert.deepEqual(presents, [...new Set(ecrits.map((e) => nomFichier(e.numero)))].sort());
    });
  });
}

// ---------------------------------------------------------------------------------------------------------------------------
// Fonctions pures du serveur compilé : bloc « Facture électronique » et valeurs de la pièce jointe. Placées après la partie HTTP :
// facturX.js importe la connexion à la base (db.ts), qui doit être chargée après que le banc a posé DATABASE_URL.
// ---------------------------------------------------------------------------------------------------------------------------
describe(TITRE_PUR, () => {
  let fx; let joindre; let mc; let lire; let gabarit;
  before(async () => {
    gabarit = await import('../dist/src/domaines/documents/gabarit.js');
    fx = await import('../dist/src/domaines/factures/facturX.js');
    joindre = await import('../dist/src/domaines/factures/joindreFacturX.js');
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    lire = await import('../scripts/efacture/lire-facturx.mjs');
  });
  const VENDEUR_SOURCE = {
    raisonSociale: 'TEST Vendeur FE-3b SAS', nomCommercial: null, siret: '10000000900017', siren: '100000009', tvaIntra: 'FR88100000009',
    adresseReceptionStatuts: '100000009_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR',
  };
  const ACHETEUR_SOURCE = {
    raisonSociale: 'TEST Acheteur FE-3b SARL', typeClient: 'B2B_FRANCE', siren: '200000008', siret: '20000000800017', tvaIntra: 'FR37200000008',
    adresseFacturationElectronique: '200000008_FACTURES', adresse: '2 rue du Client', complementAdresse: null, codePostal: '75008', ville: 'Paris', codePays: 'FR',
  };
  const source = (extra = {}) => ({
    type: 'FACTURE', numero: 'F2026-0042', origine: 'HORS_AFFAIRE', dateEmission: '2026-12-31', dateEcheance: '2027-01-30', referenceAchat: null, categorieOperation: 'S', optionDebits: 'NON',
    datePrestation: null, periodeDebut: null, periodeFin: null, totalHt: 100, totalTva: 20, totalTtc: 120,
    vendeur: { ...VENDEUR_SOURCE }, acheteur: { ...ACHETEUR_SOURCE },
    lieu: { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null },
    paiement: { moyen: 'VIREMENT', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' },
    mentions: null, factureOrigine: null, ventilation: [{ tauxTva: 20, totalHt: 100, totalTva: 20 }],
    lignes: [{ ordre: 0, designation: 'TEST FE-3b', quantite: 1, prixUnitaireHt: 100, totalHt: 100, tauxTva: 20, uniteCode: 'C62', tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null }],
    ...extra,
  });
  const bloc = (s) => fx.donneesFactureElectronique(mc.modeleCanonique(s, { brouillon: false }));

  // Audit des droits et de la sécurité de #1149, R1 : un caractère que Liberation Mono dessine sans chasse (U+0375, U+037A,
  // U+A717 à U+A71A, U+A720, U+A721) était gardé par le texte du PDF/A : compté pour une colonne par ligneColonnes, il ne
  // faisait rien avancer, et les colonnes qui le suivent (quantité, prix, TVA, total HT) se décalaient d'un caractère vers la
  // gauche. Lecture écartée : rangée plus courte que celle d'une désignation sans ce caractère. Ω, ł et č restent gardés.
  test('texte du PDF/A : une rangée des lignes garde sa largeur avec un caractère que les polices incorporées dessinent sans chasse', async () => {
    const g = await import('../dist/src/domaines/documents/gabarit.js');
    const doc = g.ouvrirDocumentPdf({ titre: 'TEST FE-3b', identite: null, pdfA: { date: new Date('2026-12-31T10:00:00Z') } });
    const largeur = (designation) => doc.pdf.font('Courier').fontSize(9)
      .widthOfString(g.ligneColonnes([designation, '1', '100,00 €', '20 %', '100,00 €'], [33, 12, 16, 8, 16], doc.texte));
    const reference = largeur('TEST désignation');
    for (const code of [0x0375, 0x037A, 0xA717, 0xA718, 0xA719, 0xA71A, 0xA720, 0xA721]) {
      assert.equal(largeur(`TEST désignation ${String.fromCodePoint(code)}`), reference, `U+${code.toString(16).toUpperCase().padStart(4, '0')} : colonnes décalées`);
    }
    assert.equal(doc.texte('Ω ł č'), 'Ω ł č', 'caractères dessinés à pleine chasse : gardés');
    await doc.terminer();
  });

  // Précisions, point 4 : le bloc porte ce que le PDF n'imprime pas, imprimé depuis le modèle canonique, source du CII : SIREN
  // (BT-30) et adresse de réception (BT-34) du vendeur, SIRET (BT-46) et adresse électronique de facturation (BT-49) du client,
  // pays des adresses (BT-40, BT-55, BT-80), moyen de paiement en clair (BT-81), IBAN et BIC (BT-84, BT-86), TVA d'après les
  // débits (BT-8). Lectures écartées : un code (« 30 », « FR » seul) au lieu du libellé, une donnée lue d'une autre partie
  // (SIRET du vendeur pour celui du client), IBAN imprimé pour un chèque, option imprimée pour une facture B.
  test('bloc « Facture électronique » : chaque donnée du fichier que le reste du PDF n’imprime pas, en clair, dans l’ordre du modèle', () => {
    const lieu = { adresse: '3 chemin du Site', complementAdresse: 'Entrée B', codePostal: '69001', ville: 'Lyon', codePays: 'FR', texte: null };
    assert.deepEqual(bloc(source({ optionDebits: 'OUI', lieu, ventilation: [{ tauxTva: 20, totalHt: 60, totalTva: 12 }, { tauxTva: 0, totalHt: 40, totalTva: 0 }], totalTva: 12, totalTtc: 112,
      lignes: [source().lignes[0], { ordre: 1, designation: 'TEST FE-3b exonérée', quantite: 1, prixUnitaireHt: 40, totalHt: 40, tauxTva: 0, uniteCode: 'C62', tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-132', tvaMotifTexte: 'TEST motif E' }] })), [
      'SIREN du vendeur : 100000009',
      'Adresse électronique du vendeur (statuts de la facture) : 100000009_STATUTS',
      'Pays du vendeur : France (FR)',
      'SIRET du client : 20000000800017',
      'Adresse électronique de facturation du client : 200000008_FACTURES',
      'Pays du client : France (FR)',
      'Lieu de livraison : 3 chemin du Site, Entrée B, 69001 Lyon, France (FR)',
      'Moyen de paiement : Virement',
      'IBAN : FR7630006000011234567890189',
      'BIC : AGRIFRPP',
      'Option pour le paiement de la taxe d’après les débits',
      'Catégorie de TVA à 0 % : Exonération (E)',
      'Motif d’exonération de la TVA : TEST motif E (VATEX-EU-132)',
    ]);
    // Catégorie autre que S, suivie de son motif s'il en a un (point A du rapport des tests, décision de Claude Code du
    // 31-12-2026) : Z sans motif garde sa ligne de catégorie ; O, sans taux dans le fichier (BT-119 omis), s'imprime « à 0 % » ;
    // AE avec son motif. Lectures écartées : catégorie omise faute de motif, code seul, « à null % », motif sans sa catégorie.
    const zero = (categorie, motifCode, motifTexte, avecS = true) => {
      const ligneZero = { ordre: 1, designation: `TEST FE-3b ${categorie}`, quantite: 1, prixUnitaireHt: 40, totalHt: 40, tauxTva: 0, uniteCode: 'C62', tvaCategorie: categorie, tvaMotifCode: motifCode, tvaMotifTexte: motifTexte };
      const lignes = avecS ? [source().lignes[0], ligneZero] : [{ ...ligneZero, ordre: 0 }];
      const ventilation = avecS ? [{ tauxTva: 20, totalHt: 60, totalTva: 12 }, { tauxTva: 0, totalHt: 40, totalTva: 0 }] : [{ tauxTva: 0, totalHt: 40, totalTva: 0 }];
      return bloc(source({ ventilation, lignes, totalHt: avecS ? 100 : 40, totalTva: avecS ? 12 : 0, totalTtc: avecS ? 112 : 40 }))
        .filter((l) => l.startsWith('Catégorie de TVA') || l.startsWith('Motif d’exonération'));
    };
    assert.deepEqual(zero('Z', null, null), ['Catégorie de TVA à 0 % : Taux zéro (Z)']);
    assert.deepEqual(zero('O', 'VATEX-EU-O', 'TEST motif O', false), ['Catégorie de TVA à 0 % : Hors champ (O)', 'Motif d’exonération de la TVA : TEST motif O (VATEX-EU-O)']);
    assert.deepEqual(zero('AE', 'VATEX-FR-AE', null), ['Catégorie de TVA à 0 % : Autoliquidation (AE)', 'Motif d’exonération de la TVA : (VATEX-FR-AE)']);
    // Adresse de livraison déjà imprimée par la mise en page (facture B ou M livrée ailleurs) : le bloc n'en garde que le pays.
    const dejaImprimee = fx.donneesFactureElectronique(mc.modeleCanonique(source({ categorieOperation: 'B', lieu }), { brouillon: false }), { adresseLivraisonDejaImprimee: true });
    assert.deepEqual(dejaImprimee.filter((l) => /de livraison/.test(l)), ['Pays de livraison : France (FR)']);
    // Taux normal seul (S) : aucune ligne de catégorie, le taux imprimé la dit.
    assert.deepEqual(bloc(source()).filter((l) => l.startsWith('Catégorie')), []);
    // Chèque : ni IBAN ni BIC (BG-17 réservé au virement) ; facture B sous l'option : aucune mention des débits (BT-8 non écrit).
    const cheque = bloc(source({ categorieOperation: 'B', optionDebits: 'OUI', paiement: { moyen: 'CHEQUE', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' } }));
    assert.ok(cheque.includes('Moyen de paiement : Chèque'), cheque.join('\n'));
    assert.ok(!cheque.some((l) => l.startsWith('Option pour le paiement')), 'facture B : aucune option pour les débits');
    assert.ok(!cheque.some((l) => l.startsWith('IBAN') || l.startsWith('BIC')), `chèque : ni IBAN ni BIC (BG-17 réservé au virement)\n${cheque.join('\n')}`);
    for (const moyen of ['CARTE', 'ESPECES', 'PRELEVEMENT']) {
      const autre = bloc(source({ paiement: { moyen, iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' } }));
      assert.ok(!autre.some((l) => l.startsWith('IBAN') || l.startsWith('BIC')), `${moyen} : ni IBAN ni BIC, absents du fichier`);
    }
    for (const [moyen, libelle] of [['CARTE', 'Carte'], ['ESPECES', 'Espèces'], ['PRELEVEMENT', 'Prélèvement']]) {
      assert.ok(bloc(source({ paiement: { moyen, iban: null, bic: null } })).includes(`Moyen de paiement : ${libelle}`), moyen);
    }
    // Sans moyen de paiement ni donnée propre au fichier : aucune ligne de paiement.
    const vide = bloc(source({ paiement: { moyen: null, iban: null, bic: null }, vendeur: { ...VENDEUR_SOURCE, siren: null, adresseReceptionStatuts: null, codePays: null }, acheteur: { ...ACHETEUR_SOURCE, siret: null, adresseFacturationElectronique: null, codePays: null } }));
    assert.deepEqual(vide, []);
  });

  // R-1149-2 (réponse de Nelson du 31-12-2026, « Imprimer la date au Factur-X seul » ; précisions du cadrage, #1146, commentaire
  // 8267052264) : le bloc d'un avoir (BT-3 381) dont le modèle porte BT-9 imprime « Date d’échéance : JJ-MM-AAAA » (libellé de la
  // carte, apostrophe typographique ; choix d'affichage par défaut, à confirmer), lue du même modèle que le fichier, juste avant
  // « Moyen de paiement ». Une facture (380), dont l'en-tête imprime déjà « Échéance : », et un avoir sans BT-9 n'ont pas cette
  // ligne. Dates choisies pour départager les lectures (un avoir réel porte BT-9 = BT-2, qui ne les départage pas) : échéance
  // 05-01-2027 distincte de la date d'émission 31-12-2026, jour (05) distinct du mois (01) et inférieur à 13. Lectures écartées :
  // date lue de BT-2 (« 31-12-2026 ») ; format AAAA-MM-JJ (« 2027-01-05 ») ou MM-JJ-AAAA (« 01-05-2027 ») ; ligne placée après
  // « Moyen de paiement » ou avant le lieu de livraison ; ligne liée au moyen de paiement (absente sans moyen) ; ligne imprimée pour
  // une facture ; ligne sans BT-9 (« Date d’échéance : » vide ou date de l'avoir) ; autre ligne du bloc changée. Un avoir réel ne
  // porte aucun bloc paiement (FE-2a-2 Q4, A ; copiesEmission.ts) : le cas « sans moyen de paiement » est celui des pièces émises
  // (test HTTP R-1149-2, plus haut) ; le modèle avec un moyen éprouve la place que le cadrage donne à la ligne.
  test('R-1149-2 : bloc « Facture électronique » d’un avoir : « Date d’échéance : JJ-MM-AAAA » lue de BT-9, juste avant « Moyen de paiement » ; aucune ligne pour une facture ni pour un avoir sans échéance', async () => {
    const cii = await import('../dist/src/domaines/factures/fichierCii.js');
    const lieu = { adresse: '3 chemin du Site', complementAdresse: 'Entrée B', codePostal: '69001', ville: 'Lyon', codePays: 'FR', texte: null };
    const avoir = (extra = {}) => source({ type: 'AVOIR', numero: 'A2026-0007', dateEmission: '2026-12-31', dateEcheance: '2027-01-05', factureOrigine: { numero: 'F2026-0042', dateEmission: '2026-12-01' }, lieu, ...extra });
    const DATE = 'Date d’échéance : 05-01-2027';
    const sansDate = (lignes) => lignes.filter((l) => l !== DATE);
    const blocAvoir = bloc(avoir());
    assert.deepEqual(blocAvoir, [
      'SIREN du vendeur : 100000009',
      'Adresse électronique du vendeur (statuts de la facture) : 100000009_STATUTS',
      'Pays du vendeur : France (FR)',
      'SIRET du client : 20000000800017',
      'Adresse électronique de facturation du client : 200000008_FACTURES',
      'Pays du client : France (FR)',
      'Lieu de livraison : 3 chemin du Site, Entrée B, 69001 Lyon, France (FR)',
      DATE,
      'Moyen de paiement : Virement',
      'IBAN : FR7630006000011234567890189',
      'BIC : AGRIFRPP',
    ]);
    // Même date que le fichier : BT-9 écrit par ecrireCii depuis le même modèle (BR-CO-25), imprimé JJ-MM-AAAA.
    const xml = cii.ecrireCii(mc.modeleCanonique(avoir(), { brouillon: false }));
    const racine = lireXml(xml);
    assert.equal(typeDocument(racine), '381');
    const bt9 = valOuNul(racine, `${REGLEMENT}/ram:SpecifiedTradePaymentTerms/ram:DueDateDateTime/udt:DateTimeString`);
    assert.equal(bt9, '20270105', 'BT-9 du fichier');
    assert.equal(`Date d’échéance : ${dateFr(bt9)}`, DATE, 'même date au bloc et au fichier');
    // Sans moyen de paiement (ni IBAN ni BIC) : la ligne reste, dernière du bloc.
    const sansMoyen = bloc(avoir({ paiement: { moyen: null, iban: null, bic: null } }));
    assert.deepEqual(sansMoyen, blocAvoir.slice(0, blocAvoir.indexOf(DATE) + 1), `avoir sans moyen de paiement\n${sansMoyen.join('\n')}`);
    // Facture (380) de même échéance : aucune ligne d'échéance au bloc, le reste identique.
    const facture = bloc(source({ dateEcheance: '2027-01-05', lieu }));
    assert.ok(!facture.some((l) => /échéance/i.test(l)), `facture : aucune échéance au bloc\n${facture.join('\n')}`);
    assert.deepEqual(facture, sansDate(blocAvoir), 'facture : même bloc que l’avoir, sans la ligne');
    // Avoir sans BT-9 : aucune ligne, le reste identique.
    const sansEcheance = bloc(avoir({ dateEcheance: null }));
    assert.ok(!sansEcheance.some((l) => /échéance/i.test(l)), `avoir sans échéance : aucune ligne\n${sansEcheance.join('\n')}`);
    assert.deepEqual(sansEcheance, sansDate(blocAvoir), 'avoir sans échéance : même bloc, sans la ligne');
  });

  // Précisions, point 2 : valeurs de la spécification Factur-X, gardées dans le code (traduction de norme) et recopiées dans
  // l'outil du travail de CI (lire-facturx.mjs, ATTENDU) : un écart entre les deux ferait valider en CI un autre fichier que
  // celui qu'Iris produit. Lectures écartées : relation « Data » ou « Source », nom « factur-x.XML » ou « facture.xml », niveau
  // « EN16931 » ou « BASIC », version « 1.10 », espace de noms d'une autre version.
  test('valeurs Factur-X du serveur et de l’outil de CI : factur-x.xml, Alternative, INVOICE, 1.0, « EN 16931 », espace de noms 1p0, schéma d’extension PDF/A', () => {
    assert.deepEqual([joindre.NOM_FICHIER_FACTURX, joindre.RELATION_FACTURX, joindre.NIVEAU_FACTURX], ['factur-x.xml', 'Alternative', 'EN 16931']);
    assert.deepEqual(lire.ATTENDU, { nomFichier: 'factur-x.xml', relation: 'Alternative', xmp: { DocumentType: 'INVOICE', DocumentFileName: 'factur-x.xml', Version: '1.0', ConformanceLevel: 'EN 16931' } });
    for (const [cle, valeur] of Object.entries(lire.ATTENDU.xmp)) assert.ok(joindre.XMP_FACTURX.includes(`<fx:${cle}>${valeur}</fx:${cle}>`), `fx:${cle}`);
    assert.ok(joindre.XMP_FACTURX.includes('xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"'));
    assert.ok(joindre.XMP_FACTURX.includes('<pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>'));
    assert.ok(joindre.XMP_FACTURX.includes('<pdfaSchema:prefix>fx</pdfaSchema:prefix>'));
    for (const nom of ['DocumentFileName', 'DocumentType', 'Version', 'ConformanceLevel']) assert.ok(joindre.XMP_FACTURX.includes(`<pdfaProperty:name>${nom}</pdfaProperty:name>`), `propriété ${nom} du schéma d’extension`);
    assert.equal(fx.REFUS_HORS_CIRCUIT, REFUS_HORS_CIRCUIT);
  });

  // Colonnes à chasse fixe du PDF/A (gabarit.ts, textePolicesIncorporees) : ligneColonnes et replierTexte comptent un caractère
  // par colonne ; chaque caractère que le texte du PDF/A garde doit donc occuper, dans la police du tableau (Courier, ici Liberation
  // Mono), la chasse de « 0 », sinon les cellules qui le suivent, montants compris, se décalent. Balayage de tout le plan
  // multilingue de base et de quelques caractères hors de ce plan. Chaque caractère imprimé a aussi son glyphe dans les trois
  // polices incorporées (PDF/A interdit le glyphe .notdef). Lectures écartées : un caractère gardé de chasse nulle (ͺ, ꜗ, marque
  // combinante restée seule) ou d'une autre chasse ; un caractère hors du plan de base gardé (deux unités de code comptées) ; un
  // caractère gardé parce que la seule police du texte courant le dessine (∅, absent de Liberation Mono).
  test('chasse fixe du PDF/A : chaque caractère imprimé occupe une colonne de la police du tableau, aucun montant décalé', async () => {
    const document = gabarit.ouvrirDocumentPdf({ titre: 'Chasse', identite: null, pdfA: { date: new Date('2026-12-31T00:00:00Z') } });
    const { pdf, texte } = document;
    const polices = ['Helvetica', 'Helvetica-Bold', 'Courier'].map((nom) => pdf.font(nom)._font.font);
    pdf.font('Courier').fontSize(1);
    const colonne = pdf.widthOfString('0');
    const ecarts = [];
    const codes = [...Array.from({ length: 0x10000 - 0x20 }, (_, i) => 0x20 + i).filter((c) => c < 0xd800 || c > 0xdfff), 0x1d6c0, 0x1f527, 0x1f600, 0x20000];
    for (const code of codes) {
      const imprime = texte(String.fromCodePoint(code)).replace(/\n/g, ' ');
      const largeur = pdf.widthOfString(imprime);
      const sansGlyphe = [...imprime].some((c) => c !== ' ' && !polices.every((police) => police.hasGlyphForCodePoint(c.codePointAt(0))));
      if (sansGlyphe || imprime.length !== [...imprime].length || Math.abs(largeur - imprime.length * colonne) > 1e-9) ecarts.push(`U+${code.toString(16).toUpperCase().padStart(4, '0')} → « ${imprime} » (${(largeur / colonne).toFixed(2)} colonnes pour ${imprime.length})`);
    }
    await document.terminer();
    assert.deepEqual(ecarts, []);
  });
});
