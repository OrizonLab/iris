import type { Prisma, PrismaClient } from '@prisma/client';
import { dansLeCircuit } from './controleFactureElectronique';
import { lireModeleCanonique, type LigneCanonique, type ModeleCanonique } from './modeleCanonique';

// Fichier structuré d'une pièce émise, syntaxe CII D22B, profil EN 16931 (lot FE-3a ; cadrage v2 de #1146, § 2 et § 3 ;
// avis de l'expert-comptable sur la version 1, réserves R-FE3-2, R-FE3-5 et R-FE3-6). Fonction pure du modèle canonique
// (./modeleCanonique.ts), seule entrée des sorties (§ 4.3 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md) : chaque valeur est une
// copie figée de la pièce, sans calcul ni déduction, et aucune donnée n'est ajoutée pour passer un schematron (§ 2 du
// cadrage). Aucune route ni émission ne l'appelle avant FE-3b et FE-3c : les tests l'écrivent et le job de CI
// « Facturation électronique — validation » le valide (scripts/efacture/valider-factures.mjs).
//
// Traductions de norme, gardées dans le code avec leurs sources (règle permanente 1 : traduction, et non règle d'entreprise) :
// - BT-24 : urn:cen.eu:en16931:2017 (profil EN 16931 de Factur-X ; cadrage, § 1).
// - BT-8 : code 5 de la syntaxe CII (UNTDID 2475 : date d'émission de la facture) quand la pièce porte l'option pour les
//   débits (avis sur le cadrage, tableau des points, ligne 12 ; BR-FR-MAP-03).
// - BT-81 : CODES_MOYEN_PAIEMENT, UNTDID 4461 (avis, question 1, R-FE3-2 ; code du virement : réponse de Nelson).
//   Sans moyen de paiement, aucun BG-16.
// - Identifiants de schéma (R-FE3-2) : BT-29 et BT-46 (SIRET) en 0009 (BR-FR-09) ; BT-30 et BT-47 (SIREN) en 0002 (BR-FR-10,
//   BR-FR-11, BR-FR-32) ; BT-49 en 0225 (BR-FR-21, BR-FR-23 ; format contrôlé à la saisie de la fiche client) ; BT-34 en EM
//   pour un courriel, sinon 0225 (BR-FR-13, liste EAS ; l'adresse de réception des statuts n'est pas contrôlée à la saisie).
// - Montants en décimal fixe à deux décimales (« 12.20 », N1 de #895 ; BR-FR-DEC-01), prix à deux décimales (échelle de la colonne ;
//   BR-FR-DEC-03 en admet six),
//   quantités à trois (échelle de la colonne ; BR-FR-DEC-02 en admet quatre), taux à deux (BR-FR-DEC-04).
// - BT-148 sur chaque ligne (R-FE3-5) : le prix brut copié de l'échéance remisée, sinon le prix net ; BT-147 seulement pour
//   la remise d'une ligne d'échéance (R-A de FE-2b).
// - Ni BG-20 ni BG-21 (aucune remise ni charge de document dans Iris), BT-106 = BT-109, BT-113 absent donc BT-115 = BT-112
//   (avis, question 7) ; ni TVA ni TTC de ligne.
// - BG-15 (lieu de livraison) seulement avec son pays (BR-57) : jamais déduit d'un lieu nul (R-FE3-6) ; pour une ligne K,
//   BT-80 reste un manque (donneesObligatoiresManquantes).
// - BG-3 seulement pour un avoir (381) ; une facture complémentaire d'échéance reste une facture 380 sans BG-3 (RC-924-B de
//   #925).

export const PROFIL_EN16931 = 'urn:cen.eu:en16931:2017';
export const CODE_BT8_DEBITS = '5';
// UNTDID 4461 : 30 virement (réponse de Nelson du 31-12-2026, 10:45:32 UTC, carte « Code 30, virement », recommandation de
// l'avis de l'expert-comptable ; #1146), 20 chèque, 48 carte, 10 espèces, 49 prélèvement (et non 59 : la référence du mandat
// BT-89 et l'identifiant du créancier BT-90 manquent). Avec 30, BT-84 est exigé (BR-61) : manque de
// donneesObligatoiresManquantes.
export const CODES_MOYEN_PAIEMENT: Readonly<Record<string, string>> = { VIREMENT: '30', CHEQUE: '20', CARTE: '48', ESPECES: '10', PRELEVEMENT: '49' };
export const CODES_VIREMENT = ['30', '58'];

const NS = [
  'xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"',
  'xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"',
  'xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"',
  'xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"',
].join(' ');

// XML 1.0 (production Char) n'admet ni les caractères de contrôle autres que la tabulation et les fins de ligne (U+0000 à
// U+0008, U+000B, U+000C, U+000E à U+001F), ni U+FFFE et U+FFFF, ni une moitié de paire de substitution : aucun échappement ne
// les représente, et un fichier qui en porte est mal formé, refusé par tout lecteur avant tout schematron. La saisie d'une
// ligne les admet (une tabulation verticale vient d'un texte collé d'un traitement de texte) : le générateur refuse d'écrire,
// comme pour un moyen de paiement sans code, plutôt que de rendre un fichier mal formé ou de retirer en silence un caractère
// d'une copie figée (audit droits et sécurité de #1147, R1).
const HORS_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;
const echapper = (valeur: string, ou: string) => {
  const interdit = HORS_XML.exec(valeur);
  if (interdit) throw new FichierCiiImpossible(`Fichier CII impossible : ${ou} porte un caractère que XML 1.0 n’admet pas (U+${interdit[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}).`);
  return valeur.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
};
const fixe = (valeur: number, decimales: number) => valeur.toFixed(decimales);
const montant = (valeur: number) => fixe(valeur, 2);
const jour = (valeur: string) => valeur.replace(/-/g, ''); // AAAA-MM-JJ → AAAAMMJJ (format 102)

// Élément simple, omis sans valeur ; le texte est échappé.
const el = (nom: string, valeur: string | null | undefined, attributs = '') => (valeur === null || valeur === undefined || valeur === '' ? '' : `<${nom}${attributs}>${echapper(valeur, nom)}</${nom}>`);
// Élément composé, omis si son contenu est vide.
const bloc = (nom: string, ...contenu: string[]) => (contenu.join('') ? `<${nom}>${contenu.join('')}</${nom}>` : '');
const date = (nom: string, valeur: string | null, prefixe: 'udt' | 'qdt' = 'udt') => (valeur ? `<${nom}><${prefixe}:DateTimeString format="102">${jour(valeur)}</${prefixe}:DateTimeString></${nom}>` : '');
const schema = (code: string) => ` schemeID="${code}"`;

type Adresse = ModeleCanonique['acheteur']['adresse'];
const adressePostale = (a: Adresse) => bloc('ram:PostalTradeAddress',
  el('ram:PostcodeCode', a.codePostal), el('ram:LineOne', a.ligne1), el('ram:LineTwo', a.ligne2), el('ram:CityName', a.ville), el('ram:CountryID', a.codePays));

// BT-34 : EM pour un courriel, sinon 0225 (R-FE3-2).
export const schemaAdresseVendeur = (adresse: string) => (adresse.includes('@') ? 'EM' : '0225');

function vendeur(v: NonNullable<ModeleCanonique['vendeur']>): string {
  return bloc('ram:SellerTradeParty',
    el('ram:GlobalID', v.siret, schema('0009')),
    el('ram:Name', v.raisonSociale),
    bloc('ram:SpecifiedLegalOrganization', el('ram:ID', v.siren, schema('0002')), el('ram:TradingBusinessName', v.nomCommercial)),
    adressePostale(v.adresse),
    v.adresseElectronique ? bloc('ram:URIUniversalCommunication', el('ram:URIID', v.adresseElectronique, schema(schemaAdresseVendeur(v.adresseElectronique)))) : '',
    bloc('ram:SpecifiedTaxRegistration', el('ram:ID', v.tvaIntra, schema('VA'))));
}

function acheteur(a: ModeleCanonique['acheteur']): string {
  return bloc('ram:BuyerTradeParty',
    el('ram:GlobalID', a.siret, schema('0009')),
    el('ram:Name', a.raisonSociale),
    bloc('ram:SpecifiedLegalOrganization', el('ram:ID', a.siren, schema('0002'))),
    adressePostale(a.adresse),
    bloc('ram:URIUniversalCommunication', el('ram:URIID', a.adresseElectronique, schema('0225'))),
    bloc('ram:SpecifiedTaxRegistration', el('ram:ID', a.tvaIntra, schema('VA'))));
}

const taxeLigne = (l: LigneCanonique) => bloc('ram:ApplicableTradeTax',
  '<ram:TypeCode>VAT</ram:TypeCode>', el('ram:CategoryCode', l.categorie), el('ram:RateApplicablePercent', l.taux === null ? null : fixe(l.taux, 2)));

function ligne(l: LigneCanonique): string {
  const remise = l.remisePrix !== null && l.prixBrut !== null;
  const prixBrut = remise ? l.prixBrut! : l.prixNet;
  return bloc('ram:IncludedSupplyChainTradeLineItem',
    bloc('ram:AssociatedDocumentLineDocument', el('ram:LineID', String(l.rang))),
    bloc('ram:SpecifiedTradeProduct', el('ram:Name', l.designation)),
    bloc('ram:SpecifiedLineTradeAgreement',
      bloc('ram:GrossPriceProductTradePrice', el('ram:ChargeAmount', fixe(prixBrut, 2)),
        remise ? bloc('ram:AppliedTradeAllowanceCharge', '<ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>', el('ram:ActualAmount', fixe(l.remisePrix!, 2))) : ''),
      bloc('ram:NetPriceProductTradePrice', el('ram:ChargeAmount', fixe(l.prixNet, 2)))),
    bloc('ram:SpecifiedLineTradeDelivery', el('ram:BilledQuantity', fixe(l.quantite, 3), l.codeUnite ? ` unitCode="${echapper(l.codeUnite, 'unitCode')}"` : '')),
    bloc('ram:SpecifiedLineTradeSettlement',
      taxeLigne(l),
      l.periode && (l.periode.debut || l.periode.fin) ? bloc('ram:BillingSpecifiedPeriod', date('ram:StartDateTime', l.periode.debut), date('ram:EndDateTime', l.periode.fin)) : '',
      bloc('ram:SpecifiedTradeSettlementLineMonetarySummation', el('ram:LineTotalAmount', montant(l.montantNet)))));
}

function paiement(m: ModeleCanonique): string {
  if (!m.paiement) return '';
  const code = CODES_MOYEN_PAIEMENT[m.paiement.moyen];
  if (!code) throw new FichierCiiImpossible(`Moyen de paiement sans code UNTDID 4461 : ${m.paiement.moyen}`);
  const virement = CODES_VIREMENT.includes(code);
  return bloc('ram:SpecifiedTradeSettlementPaymentMeans',
    el('ram:TypeCode', code),
    virement ? bloc('ram:PayeePartyCreditorFinancialAccount', el('ram:IBANID', m.paiement.iban)) : '',
    virement ? bloc('ram:PayeeSpecifiedCreditorFinancialInstitution', el('ram:BICID', m.paiement.bic)) : '');
}

const taxesEntete = (m: ModeleCanonique) => (m.ventilation ?? []).map((e) => bloc('ram:ApplicableTradeTax',
  el('ram:CalculatedAmount', montant(e.montant)),
  '<ram:TypeCode>VAT</ram:TypeCode>',
  el('ram:ExemptionReason', e.motifTexte),
  el('ram:BasisAmount', montant(e.base)),
  el('ram:CategoryCode', e.categorie),
  el('ram:ExemptionReasonCode', e.motifCode),
  m.exigibiliteDebits ? el('ram:DueDateTypeCode', CODE_BT8_DEBITS) : '',
  el('ram:RateApplicablePercent', e.taux === null ? null : fixe(e.taux, 2)))).join('');

// Le fichier CII d'une pièce émise. Exige un numéro (une pièce émise en porte toujours un) ; l'appartenance au circuit est
// vérifiée par fichierCiiDeLaPiece, et non ici (les tests écrivent aussi un modèle construit à la main).
export function ecrireCii(m: ModeleCanonique): string {
  if (!m.numero || m.contexte.brouillon) throw new Error('Fichier CII d’une pièce sans numéro : seule une pièce émise a un fichier.');
  const t = m.totaux;
  const lieu = m.livraison.lieu?.codePays ? m.livraison.lieu : null;
  const corps = [
    bloc('rsm:ExchangedDocumentContext',
      m.cadre ? bloc('ram:BusinessProcessSpecifiedDocumentContextParameter', el('ram:ID', m.cadre)) : '',
      bloc('ram:GuidelineSpecifiedDocumentContextParameter', el('ram:ID', PROFIL_EN16931))),
    bloc('rsm:ExchangedDocument',
      el('ram:ID', m.numero),
      el('ram:TypeCode', m.codeType),
      date('ram:IssueDateTime', m.dateEmission),
      ...m.notes.map((n) => bloc('ram:IncludedNote', el('ram:Content', n.texte), el('ram:SubjectCode', n.code)))),
    bloc('rsm:SupplyChainTradeTransaction',
      ...m.lignes.map(ligne),
      bloc('ram:ApplicableHeaderTradeAgreement',
        m.vendeur ? vendeur(m.vendeur) : '',
        acheteur(m.acheteur),
        bloc('ram:BuyerOrderReferencedDocument', el('ram:IssuerAssignedID', m.referenceAchat))),
      // Élément obligatoire du schéma, même vide.
      `<ram:ApplicableHeaderTradeDelivery>${[
        lieu ? bloc('ram:ShipToTradeParty', adressePostale(lieu)) : '',
        m.livraison.datePrestation ? bloc('ram:ActualDeliverySupplyChainEvent', date('ram:OccurrenceDateTime', m.livraison.datePrestation)) : '',
      ].join('')}</ram:ApplicableHeaderTradeDelivery>`,
      bloc('ram:ApplicableHeaderTradeSettlement',
        el('ram:InvoiceCurrencyCode', m.devise),
        paiement(m),
        taxesEntete(m),
        m.livraison.periode ? bloc('ram:BillingSpecifiedPeriod', date('ram:StartDateTime', m.livraison.periode.debut), date('ram:EndDateTime', m.livraison.periode.fin)) : '',
        m.dateEcheance ? bloc('ram:SpecifiedTradePaymentTerms', date('ram:DueDateDateTime', m.dateEcheance)) : '',
        bloc('ram:SpecifiedTradeSettlementHeaderMonetarySummation',
          el('ram:LineTotalAmount', montant(t.sommeLignes)),
          el('ram:TaxBasisTotalAmount', montant(t.totalHt)),
          el('ram:TaxTotalAmount', montant(t.totalTva), ` currencyID="${m.devise}"`),
          el('ram:GrandTotalAmount', montant(t.totalTtc)),
          el('ram:DuePayableAmount', montant(t.netAPayer))),
        m.codeType === '381' && m.factureAnterieure?.numero
          ? bloc('ram:InvoiceReferencedDocument', el('ram:IssuerAssignedID', m.factureAnterieure.numero), date('ram:FormattedIssueDateTime', m.factureAnterieure.date, 'qdt'))
          : '')),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice ${NS}>${corps.join('')}</rsm:CrossIndustryInvoice>\n`;
}

// Le fichier d'une pièce émise, lu de ses copies figées ; null pour un brouillon, une pièce inconnue ou une pièce hors du
// circuit de la facture électronique (même borne que le contrôle avant le numéro : type de client copié « B2B France » ;
// cadrage, § 2 : un particulier, un client B2B UE ou hors UE n'a pas de fichier).
export async function fichierCiiDeLaPiece(db: Prisma.TransactionClient | PrismaClient, factureId: string): Promise<string | null> {
  const modele = await lireModeleCanonique(db, factureId);
  if (!modele || !dansLeCircuit(modele)) return null;
  return ecrireCii(modele);
}

// Refus du générateur (caractère que XML 1.0 n'admet pas, moyen de paiement sans code UNTDID 4461) : une donnée de la
// pièce empêche d'écrire le fichier. Toute autre exception est un défaut d'Iris (lot FE-3c-2 : le contrôle à l'émission
// ne traite que ces refus en 409 ; précisions v2 de FE-3c, C1, et #1150, droits N1).
export class FichierCiiImpossible extends Error {
  constructor(message: string) { super(message); this.name = 'FichierCiiImpossible'; }
}
