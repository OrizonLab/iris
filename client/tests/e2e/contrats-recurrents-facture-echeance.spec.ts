import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-1b-3 : écrans de la facture d'une échéance d'un contrat récurrent (cadrage K-1b-3 v2, § 3 et § 7 ;
// tests prévus § 8.3, scénarios 1 à 14 ; scénarios 15 et 16 ajoutés par C1 et T1 de l'audit des montants de #829 ; remise en
// état de l'état partagé, § 8.5 et risque R2). Le serveur est celui de
// K-1b-1 (#821) ; les écrans affichent ses montants et ses messages tels quels (choix C7 et C8, règle « le client ne recompose
// aucun texte de montant »). Décisions appliquées : choix 2 (facture hors périmètre : statut seul, sans numéro ni lien), 5
// (« Montant de l’échéance (HT) »), 6 (origine « Contrat récurrent »), 7 (dates préremplies au jour de la société), 9 (statuts
// des échéances) de la v3 ; K-1b Q1 A (option pour les débits non renseignée : émission refusée) et Q5 C (réponse de Nelson du
// 13-12-2026, lot CR-S1 : « Oui » s'émet, l'aperçu le rappelle sans refus), Q7 A (avertissement sans blocage),
// Q8 A (escompte exigé dans les mentions légales en vigueur) ; QK-R1 et K-1b Q4 A (date de la prestation : dernier jour couvert) ;
// règle des montants de Nelson du 05-12-2026 (remise pour paiement d'avance d'un abonnement à échoir ; régularisation de fin
// d'année d'un contrat de maintenance). Choix d'écran par défaut, à confirmer : C1 à C16 du cadrage (colonne « Facture » en
// dernière position, « Préparer la facture », alertes en deux groupes, avertissement avant la création, rappel de la période
// de l'échéancier, textes des avoirs, réglage du texte de régularisation). Lot CR-S1 (contrats récurrents, suites ; réponses de
// Nelson du 13-12-2026) : rappels de l'aperçu en troisième groupe (B1 du contrôle du cadrage), unité « période » de la ligne
// (FE-2b Q4 A, « Qté » « 1 période » dans l'aperçu et sur le PDF), texte (a') de la mention de régularisation (K-1b Q2), bornes
// de la période couverte (QN-1 A : refus du serveur, refus avant l'envoi hors de l'échéancier, rappel « plus courte » pour
// l'écart admis).
//
// Parcours critiques (montants, factures figées, droits), dans Chromium. Données créées par l'API, libellés suffixés (base
// conservée), dates passées de 2025 ; la date de la facture est le jour de la société (chronologie de la numérotation).
//  - Abonnement trimestriel à échoir, remise du contrat 3 % (donnée de test, saisie sur le contrat : aucun réglage de la
//    société n'est changé pour les taux), une ligne de 1 × 100,00 € HT par mois à 20 %, close au 31-12-2025 : chaque trimestre
//    vaut 291,00 € HT (base 300,00 €, remise 9,00 €), TVA 58,20 €, TTC 349,20 €.
//  - Contrat de maintenance mensuel à terme échu, une ligne de 1 000,00 € HT par an à 20 %, close au 31-12-2025 : 83,33 € HT
//    par mois, et 83,37 € en décembre, qui porte la régularisation de l'année 2025 entièrement couverte (1 000,00 − 11 × 83,33),
//    TVA 16,67 €, TTC 100,04 €.
//
// État partagé de la base conservée (R2) : option pour les débits de la société, version active des mentions légales, texte de
// la mention de régularisation. Chaque parcours qui les change lit leur valeur au début et la rétablit à la fin, même en
// échec : l'option reprend sa valeur, la version active du début est republiée, le texte reprend sa valeur.

const NNBSP = ' '; // espace fine insécable d'Intl, séparateur des milliers en fr-FR (forme des documents)
const TITRE_ECHEANCIER = 'Échéancier de facturation (prévisionnel)';
// Texte d'introduction de l'échéancier (texte de N6 du contrôle de cohérence de K-1b-3, retenu par Claude Code à la place du
// texte C2 du cadrage, § 3.1 d : « brouillon compris » ; « facture non annulée » depuis N2 de l'audit des montants de #829 : la
// facture annulée d'une échéance « Annulée, à refacturer » ne fige plus ses montants, recalculés).
// Lot CR-S2 (cadrage CR-S2 ; réponse de Nelson du 13-12-2026, QN-5 A) : un brouillon abandonné ne fige plus les montants de son
// échéance. Texte d'avant : « …, brouillon compris, sont figés par elle. »
// Lot CR-S3 (K-1b Q3, réponse A de Nelson du 13-12-2026 : « une ligne et une période, une seule facture » ; choix C6, à
// confirmer) : les montants sont figés ligne par ligne. Texte d'avant : « Ceux d’une échéance sans facture … ; ceux d’une
// échéance qui a une facture non annulée, … ».
const MONTANTS_HT = 'Montants hors taxes. Ceux d’une ligne sans facture sont calculés depuis les options et les lignes du contrat ; ceux d’une ligne qui a une facture non annulée, brouillon compris (sauf un brouillon abandonné), sont figés par elle.';
const EN_TETES_ECHEANCIER = ['Période', 'Date de facturation prévue', 'Détail par ligne (HT)', 'Montant de l’échéance (HT)', 'Facture'];
const EN_TETES_APERCU = ['Désignation', 'Qté', 'PU HT', 'TVA', 'Total HT'];
// Lot « PDF des factures et des avoirs » (cadrage v1 du 14-12-2026, § 2.4 ; QN-2, réponse « option 1 » de Nelson du 13-12-2026 ;
// en-tête conditionnel, choix d'affichage par défaut, à confirmer) : quand une ligne porte une échéance remisée, la colonne du prix
// unitaire s'intitule « PU HT net », dans l'aperçu comme sur le PDF ; sinon « PU HT ». En-têtes du PDF tels que pdf-parse les
// lit (colonnes en Courier, blancs réduits).
const EN_TETES_APERCU_REMISE = ['Désignation', 'Qté', 'PU HT net', 'TVA', 'Total HT'];
const EN_TETE_PDF = ' Désignation Qté PU HT TVA Total HT ';
const EN_TETE_PDF_REMISE = ' Désignation Qté PU HT net TVA Total HT ';
// Messages du serveur (server/src/domaines/contratsRecurrents/facturation.ts, facturationCalcul.ts), nommés comme ses
// constantes (risque R8).
// Le refus d'émission sans escompte (K-1b Q8 A) ne se joue plus dans le navigateur : depuis FE-2c-1 (Q10 A), aucune version
// sans escompte ne se crée par l'API ; il reste prouvé par l'API, sur une version écrite en base comme une version d'avant le
// lot (contrats-recurrents-facture-echeance-brouillon.test.mjs).
const REFUS_DEBITS_NON_RENSEIGNE = 'Renseignez le réglage « Option pour les débits » de la société (super administrateur) avant d’émettre une facture d’échéance.';
// Option pour les débits « Oui » (K-1b Q5 C, lot CR-S1) : rappel de l'aperçu, sans refus (RAPPEL_MENTION_DEBITS de facturation.ts).
const RAPPEL_MENTION_DEBITS = 'La société a opté pour le paiement de la TVA d’après les débits : vérifiez que les mentions légales en vigueur portent la mention « Option pour le paiement de la taxe d’après les débits ».';
// Texte du serveur depuis le lot CR-S3 (une période peut avoir plusieurs factures, une par ligne) ; texte d'avant : « Cette
// échéance a déjà une facture (brouillon ou émise). » Il est injecté par le scénario 4, affiché tel quel.
const REFUS_DEJA_FACTUREE = 'Toutes les lignes de cette échéance ont déjà une facture (brouillon ou émise).';
const REFUS_MENTION_REGULARISATION_REPERE = 'Le texte de la mention de régularisation n’admet que le repère {prix annuel}, une fois au plus.';
// Texte (a') de l'avis de l'expert-comptable sur #821 (K-1b Q2, « Q2: a' » de Nelson du 13-12-2026 ; lot CR-S1).
const MENTION_REGULARISATION_PAR_DEFAUT = 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de {prix annuel} HT et les autres échéances de l’année.';
const REFUS_DATES = 'Les dates doivent être valides au format JJ-MM-AAAA.';
const REFUS_PERIODE_INVERSEE = 'La période couverte commence au plus tard le jour où elle finit.';
// QN-1 A (réponse de Nelson du 13-12-2026, lot CR-S1) : refusPeriodeHorsEcheancier et refusPeriodeSansLignes de facturation.ts.
const refusPeriodeHorsEcheancier = (debut: string, fin: string) => `La période couverte doit rester dans celle de l’échéancier (du ${debut} au ${fin}).`;
const refusPeriodeSansLignes = (debut: string, fin: string) => `La période couverte doit contenir les jours facturés de chaque ligne (du ${debut} au ${fin}).`;
const messageConcordance = (designation: string, debut: string) => `Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier (ligne « ${designation} », période commençant le ${debut}) : aucune facture ne peut être créée ni émise. Signalez-le à l’administration.`;
// Textes des écrans (cadrage § 3.2 à § 3.6 ; compte rendu du code, § 3).
const TITRE_ALERTES_CREATION = 'La création sera refusée :';
const TITRE_ALERTES_EMISSION = 'Le brouillon peut être créé, mais son émission sera refusée :';
const TITRE_RAPPELS = 'À vérifier avant l’émission :';
// Colonne « Qté » d'une ligne d'échéance (FE-2b Q4 A, lot CR-S1 : unité « période », imprimée après la quantité).
const QTE = '1 période';
const SUCCES_BROUILLON = 'Brouillon créé : il ne porte aucun numéro tant qu’il n’est pas émis. Ses mentions se modifient et il s’émet depuis Factures.';
// Avertissement C9 depuis CR-S2 (B5 du contrôle du cadrage ; QN-5 A : un brouillon créé par erreur s'abandonne, avec un motif).
// Texte d'avant : « Une fois créé, le brouillon ne se supprime pas, et le contrat ne se modifie plus. »
const AVERTISSEMENT_CREATION = 'Une fois créé, le brouillon fige le contrat, qui ne se modifie plus ; un brouillon créé par erreur s’abandonne depuis l’écran Factures, avec un motif.';
// Rappel permanent de l'écart admis par QN-1 A (lot CR-S1 ; B4 du contrôle du cadrage) : une période plus courte, dans l'échéancier.
const RAPPEL_PERIODE_PLUS_COURTE = 'La période couverte est plus courte que celle de l’échéancier : elle s’imprimera telle quelle sur la facture.';
// Texte de l'avoir partiel (C11), précisé par RC-13 de l'expert-comptable : l'échéance ne se refacture pas, et seuls d'autres
// avoirs partiels restent possibles.
const TEXTE_AVOIR_PARTIEL = 'Un avoir partiel ne libère pas l’échéance : elle reste facturée et ne pourra pas être refacturée ; la facture ne pourra plus être annulée en totalité, seuls d’autres avoirs partiels resteront possibles.';
const SUITE_ECHEANCE = ' ; l’échéance reste facturée';
const AVERTISSEMENT_Q7 = 'Ce contrat est facturé par les échéances du contrat récurrent.';
// Lot « paramètres de facturation » (RC-17, réponse de Nelson du 13-12-2026 : « 30jours par defaut mais reste parametrable » ;
// choix C4 du cadrage) : l'échéance de paiement de l'aperçu est préremplie à la date de la facture plus le délai de paiement par
// défaut, 30 jours à l'installation (valeur que parametres-facturation.spec.ts rétablit), et non plus au jour même.
const DELAI_PAIEMENT_INSTALLATION = 30;
const plusJours = (jour: string, n: number) => {
  const [j, m, a] = jour.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
};

type Client = { id: string; raisonSociale: string };
type Compte = { id: string; name: string };
type Contrat = { id: string; libelle: string; designation: string; lignes: { id: string }[] };
type Facture = { id: string; numero: string | null; statut: string; type: string; origine: string; totalHt: number; totalTva: number; totalTtc: number; contratRecurrentId?: string | null; echeanceDebut?: string | null; periodeDebut?: string | null; periodeFin?: string | null; datePrestation?: string | null };
type Alerte = { code: string; message: string };

// --- Appels à l'API (accès de secours, ou jeton d'un compte) ---
type Api = {
  lire: <T>(path: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number) => Promise<T>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(path: string) => {
      const reponse = await request.get(`${api}${path}`, { headers });
      expect(reponse.ok(), `GET ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number) => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      else expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(attendu);
      return reponse.json() as Promise<T>;
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

// --- État partagé (R2) : lu au début, rétabli à la fin ---
type Etat = { optionDebits: boolean | null; versionActive: number; mentionRegularisation: string };
async function lireEtat(a: Api): Promise<Etat> {
  const societe = await a.lire<Record<string, unknown>>('/company');
  expect(Object.hasOwn(societe, 'optionDebits'), 'GET /api/company rend l’option pour les débits').toBe(true);
  const versions = await a.lire<{ version: number; actif: boolean; publieeLe: string | null }[]>('/mentions-legales');
  const active = versions.find((v) => v.actif && v.publieeLe);
  expect(active, 'une version des mentions légales est active (fixture session)').toBeTruthy();
  const parametres = await a.lire<{ mentionRegularisation: string }>('/parametres');
  expect(typeof parametres.mentionRegularisation).toBe('string');
  return { optionDebits: societe.optionDebits as boolean | null, versionActive: active!.version, mentionRegularisation: parametres.mentionRegularisation };
}
async function retablirEtat(a: Api, etat: Etat) {
  await a.envoyer('put', '/company', { optionDebits: etat.optionDebits });
  await a.envoyer('post', `/mentions-legales/${etat.versionActive}/publier`);
  await a.envoyer('put', '/parametres', { mentionRegularisation: etat.mentionRegularisation });
  const relu = await lireEtat(a);
  expect(relu, 'état partagé rétabli').toEqual(etat);
}
// Version des mentions légales publiée et activée, avec les cinq textes qu'exige toute version nouvelle depuis FE-2c-1 (Q10 A :
// conditions d'escompte et indemnité forfaitaire comprises ; textes de parcours, et non textes légaux proposés).
async function publierMentions(a: Api, escompte: string) {
  const version = await a.envoyer<{ version: number }>('post', '/mentions-legales', {
    mentions: 'IRIS E2E — 1 rue des Tests, 14000 Caen', cgv: 'CGV de parcours', penalites: 'Pénalités de parcours', escompte,
    indemniteForfaitaire: 'Indemnité forfaitaire de parcours',
  }, 201);
  await a.envoyer('post', `/mentions-legales/${version.version}/publier`);
  return version.version;
}
// Émission possible : une version avec escompte et l'option pour les débits à « Non » (K-1b Q8 A, Q1 A).
async function preparerEmission(a: Api, suffixe: string) {
  const escompte = `Conditions d’escompte du parcours E2E ${suffixe}`;
  await publierMentions(a, escompte);
  await a.envoyer('put', '/company', { optionDebits: false });
  return escompte;
}

// --- Contrats et factures, par l'API ---
async function abonnementTrimestriel(a: Api, client: Client, suffixe: string, prixMensuel = '100'): Promise<Contrat> {
  const designation = `Télésurveillance K1B3 ${suffixe}`;
  const contrat = await a.envoyer<Omit<Contrat, 'designation'>>('post', '/contrats-recurrents', {
    clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement trimestriel K1B3 ${suffixe}`, dateDebut: '01-01-2025',
    periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: '3', preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prixMensuel, periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  });
  await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de l’abonnement du parcours' });
  return { ...contrat, designation };
}
async function maintenanceMensuelle(a: Api, client: Client, suffixe: string): Promise<Contrat> {
  const designation = `Maintenance du système K1B3 ${suffixe}`;
  const contrat = await a.envoyer<Omit<Contrat, 'designation'>>('post', '/contrats-recurrents', {
    clientId: client.id, type: 'MAINTENANCE', libelle: `Maintenance mensuelle K1B3 ${suffixe}`, dateDebut: '01-01-2025',
    periodiciteFacturationMois: 1, terme: 'ECHU', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '1000', periodePrix: 'AN', tauxTva: '20', dateDebut: '01-01-2025' }],
  });
  await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de la maintenance du parcours' });
  return { ...contrat, designation };
}
async function brouillonParApi(a: Api, contratId: string, debut: string) {
  const apercu = await a.lire<{ totalHt: number }>(`/contrats-recurrents/${contratId}/echeances/${debut}/apercu-facture`);
  return a.envoyer<Facture>('post', `/contrats-recurrents/${contratId}/echeances/${debut}/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
}
const emettreParApi = (a: Api, factureId: string) => a.envoyer<Facture>('post', `/factures/${factureId}/emettre`);
const facturesDuContrat = async (a: Api, contratId: string) => (await a.lire<Facture[]>('/factures')).filter((f) => f.contratRecurrentId === contratId);
const creerCompte = (a: Api, suffixe: string, cle: string, role: string) =>
  a.envoyer<Compte>('post', '/users', { email: `k1b3.${cle}.${suffixe}@iris.test`, name: `K1B3 ${cle} ${suffixe}`, role });

// --- Fiche du contrat : échéancier et aperçu ---
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE_ECHEANCIER, exact: true }) });
const rangEcheance = (page: Page, periode: string) => sectionEcheancier(page).locator('tbody tr').filter({ hasText: periode });
const celluleMontant = (rang: Locator) => rang.locator('td').nth(3);
const celluleFacture = (rang: Locator) => rang.locator('td').nth(4);
const statutEcheance = (rang: Locator) => celluleFacture(rang).locator('span').first();
const panneauApercu = (page: Page) => page.getByRole('region', { name: 'Préparation de la facture de l’échéance' });
async function ouvrirFiche(page: Page, contratId: string) {
  const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/echeancier`);
  await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
  expect((await lecture).status()).toBe(200);
  await expect(sectionEcheancier(page)).toBeVisible();
}
async function preparer(page: Page, rang: Locator) {
  const lecture = page.waitForResponse((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
  await rang.getByRole('button', { name: 'Préparer la facture', exact: true }).click();
  expect((await lecture).status()).toBe(200);
  const panneau = panneauApercu(page);
  await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeVisible();
  return panneau;
}
// Lignes de l'aperçu : désignation (texte propre de la cellule), textes en petit dessous (sous-ligne, mention de
// régularisation), puis les colonnes Qté, PU HT, TVA, Total HT telles qu'affichées.
const lignesApercu = (panneau: Locator) => panneau.getByRole('table', { name: 'Lignes de la facture de l’échéance' }).locator('tbody tr').evaluateAll((trs) => trs.map((tr) => {
  const td = [...tr.querySelectorAll('td')];
  return {
    designation: [...td[0].childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(''),
    dessous: [...td[0].querySelectorAll('span')].map((s) => s.textContent ?? ''),
    colonnes: td.slice(1).map((c) => c.textContent ?? ''),
  };
}));
const totauxApercu = (panneau: Locator) => panneau.locator('[aria-label="Totaux de la facture de l’échéance"] p').allTextContents();
const alertesEmission = (panneau: Locator) => panneau.getByRole('status', { name: 'Refus de l’émission' });
const alertesCreation = (panneau: Locator) => panneau.getByRole('alert', { name: 'Refus de la création' });
const rappelsApercu = (panneau: Locator) => panneau.getByRole('status', { name: 'Rappels avant l’émission' });

// --- Écran Factures ---
async function ligneDe(page: Page, raisonSociale: string, texte: string | RegExp, sauf?: string): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  let ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte });
  if (sauf) ligne = ligne.filter({ hasNotText: sauf });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce ${String(texte)} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}
// Ligne d'une facture par son numéro (la ligne de son avoir porte « Origine : <numéro> »).
const ligneFacture = (page: Page, client: Client, numero: string) => ligneDe(page, client.raisonSociale, numero, 'Origine :');
// Textes de toutes les lignes du client, page après page.
async function lignesDuClient(page: Page, raisonSociale: string) {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  const textes: string[] = [];
  for (;;) {
    textes.push(...await page.locator('tbody tr', { hasText: raisonSociale }).allInnerTexts());
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    if (!await suivante.isEnabled()) return textes;
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
}
const celluleOrigine = (ligne: Locator) => ligne.locator('td').nth(3);
// Lot FE-2d-3a (cadrage FE-2d-3a v3 du 14-12-2026, section 3, point 4 ; FE-2 Q1 A de Nelson du 06-12-2026, « Les manques sont
// signalés sur le brouillon ») : le brouillon d'un client « B2B France » porte, en dernier texte sous l'origine, le signal des
// données de la facture électronique manquantes (server/src/domaines/factures/signalFactureElectronique.ts). Son texte exact,
// qui dépend de l'identité de la société (état partagé de la base conservée), est éprouvé par signal-facture-electronique.spec.ts ;
// ici, les textes sous l'origine sont comparés sans lui, et sa présence est affirmée à part, avec la cause propre au client de
// parcours (fixtures.ts : « B2B France » créé sans adresse électronique de facturation, BT-49).
const DEBUT_SIGNAL_FE = 'Données manquantes pour la facture électronique : ';
const SIGNAL_FE_SANS_ADRESSE_CLIENT = /^Données manquantes pour la facture électronique : .*adresse électronique de facturation du client \(BT-49\)/;
const sousOrigineSansSignalFe = (ligne: Locator) => celluleOrigine(ligne).locator('span').filter({ hasNotText: DEBUT_SIGNAL_FE });
async function signalFeSousOrigine(ligne: Locator) {
  await expect(celluleOrigine(ligne).locator('span').filter({ hasText: DEBUT_SIGNAL_FE })).toHaveCount(1);
  await expect(celluleOrigine(ligne).locator('span').last()).toHaveText(SIGNAL_FE_SANS_ADRESSE_CLIENT);
}
// Texte de la cellule « Origine » sans le signal FE-2d-3a (retiré d'une copie de la cellule), espaces réduits.
const origineSansSignalFe = (ligne: Locator) => celluleOrigine(ligne).evaluate((cellule, debut) => {
  const copie = cellule.cloneNode(true) as Element;
  copie.querySelectorAll('span').forEach((span) => { if ((span.textContent ?? '').startsWith(debut)) span.remove(); });
  return (copie.textContent ?? '').replace(/\s+/g, ' ').trim();
}, DEBUT_SIGNAL_FE);
const panneauMentions = (page: Page) => page.getByRole('region', { name: 'Mentions de l’échéance' });
const champMention = (panneau: Locator, libelle: string) => panneau.getByRole('textbox', { name: libelle, exact: true });
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
}
async function emettreDepuisLaListe(page: Page, ligne: Locator) {
  const reponse = page.waitForResponse((r) => /^\/api\/factures\/[^/]+\/emettre$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
  return reponse;
}
// Refus de l'émission, en tête de page (Factures.tsx, `erreur`), visible sans défiler.
const refusEnTete = (page: Page, message: string) => page.locator('main p[role="alert"]').filter({ hasText: message });

// --- PDF émis, téléchargé depuis l'écran, lu par pdf-parse (bibliothèque des tests du serveur) ---
type LecteurPdf = { getText: () => Promise<{ text: string }>; destroy: () => Promise<void> };
const { PDFParse } = createRequire(new URL('../../../server/package.json', import.meta.url))('pdf-parse') as { PDFParse: new (options: { data: Buffer }) => LecteurPdf };
// Texte aplati comme `texteDuPdf` des tests du serveur : séparateurs de pages retirés, blancs réduits à une espace.
const aplatir = (texte: string) => texte.replace(/\s+/g, ' ').trim();
async function textePdf(page: Page, ligne: Locator, numero: string) {
  const telechargement = page.waitForEvent('download');
  await ligne.getByRole('button', { name: 'PDF', exact: true }).click();
  const fichier = await telechargement;
  expect(fichier.suggestedFilename()).toBe(`${numero}.pdf`);
  const lecteur = new PDFParse({ data: await readFile(await fichier.path() as string) });
  try {
    const { text } = await lecteur.getText();
    return aplatir(text.split('\n').filter((l) => !/^-- \d+ of \d+ --$/.test(l.trim())).join('\n'));
  } finally { await lecteur.destroy(); }
}
// Suite « Qté PU HT TVA Total HT » d'une ligne de l'aperçu, telle que le PDF l'imprime en colonnes (Courier, blancs réduits ;
// l'espace fine des milliers devient une espace ordinaire en WinAnsi). Vérification de C2 du contrôle en mode 1 : les
// colonnes de l'aperçu sont celles de la ligne de facture imprimée.
const suiteColonnes = (colonnes: string[]) => ` ${colonnes.map(aplatir).join(' ')} `;

test.describe('contrats récurrents : facture d’une échéance, de l’aperçu au PDF (K-1b-3)', () => {
  test.slow();

  // Scénario 1 (§ 8.3), avec le scénario 5 (alerte de l'émission dans l'aperçu : option pour les débits non renseignée ; le
  // refus sans escompte n'est plus jouable par l'API depuis FE-2c-1, voir le commentaire des refus, plus haut), T2 du contrôle
  // en mode 1 (ligne « Brouillon » figée de l'échéancier) et C2 (colonnes de l'aperçu égales à celles du PDF). Critères 1 à 9 du § 7. Montants de l'aperçu, de la liste et du PDF, lectures écartées :
  //  - « PU HT » 291,00 € et « Qté » « 1 période » (unité de FE-2b Q4 A, lot CR-S1) : la ligne de facture porte le montant HT
  //    de l'échéance (choix C7). Écarte le prix mensuel de la ligne du contrat (100,00 €, `prixUnitaireHt` de l'aperçu) et une quantité de 3 mois : l'aperçu ne
  //    montrerait plus ce que le PDF imprime ;
  //  - « Total HT » 291,00 € (et non la base de 300,00 € sans la remise), TVA 58,20 € (et non 60,00 € sur la base), TTC
  //    349,20 € (et non 360,00 €) ;
  //  - sous-ligne « Prix de base 300,00 € HT · Remise pour paiement d’avance 9,00 € HT · Prix net 291,00 € HT », texte du
  //    serveur repris tel quel (aucun texte de montant recomposé par l'écran).
  test('l’administration prépare l’échéance d’un abonnement trimestriel remisé, crée le brouillon, en change la date de la prestation, voit l’émission refusée sans option pour les débits, l’émet, et lit les mêmes montants et mentions dans l’aperçu, la liste, l’échéancier et le PDF', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      const escompte = `Conditions d’escompte du parcours E2E ${suffixe}`;
      await publierMentions(a, escompte);
      await a.envoyer('put', '/company', { optionDebits: null });
      const client = await creerClient(`échéance K1B3 ${suffixe}`);
      const contrat = await abonnementTrimestriel(a, client, suffixe);
      const page = await connexion('SA');
      await ouvrirFiche(page, contrat.id);

      // Échéancier avant toute facture : nouvel en-tête et nouveau texte, quatre trimestres « À facturer », aucun montant figé.
      const section = sectionEcheancier(page);
      await expect(section).toContainText(MONTANTS_HT);
      expect(await section.locator('thead th').allTextContents()).toEqual(EN_TETES_ECHEANCIER);
      const trimestres = [['01-01-2025', '31-03-2025'], ['01-04-2025', '30-06-2025'], ['01-07-2025', '30-09-2025'], ['01-10-2025', '31-12-2025']];
      for (const [debut, fin] of trimestres) {
        const rang = rangEcheance(page, `du ${debut} au ${fin}`);
        await expect(statutEcheance(rang)).toHaveText('À facturer');
        await expect(celluleMontant(rang)).toHaveText('291,00 €');
        await expect(rang.getByRole('button', { name: 'Préparer la facture', exact: true })).toBeVisible();
        await expect(rang.getByRole('link', { name: 'Ouvrir Factures' })).toHaveCount(0);
      }

      // 1.1 et 1.2 : aperçu de l'échéance du 01-01-2025 au 31-03-2025.
      const rangT1 = rangEcheance(page, 'du 01-01-2025 au 31-03-2025');
      await expect(rangT1.getByRole('button', { name: 'Préparer la facture' })).toHaveAttribute('aria-controls', 'preparation-facture-echeance');
      const panneau = await preparer(page, rangT1);
      await expect(rangT1.getByRole('button', { name: 'Préparer la facture' })).toHaveAttribute('aria-expanded', 'true');
      await expect(panneau.getByRole('heading', { level: 3 })).toHaveText('Facture de l’échéance du 01-01-2025 au 31-03-2025');
      // QN-2 (lot « PDF des factures et des avoirs ») : l'échéance est remisée, la colonne s'intitule « PU HT net ».
      expect(await panneau.getByRole('table').locator('thead th').allTextContents()).toEqual(EN_TETES_APERCU_REMISE);
      const lignes = await lignesApercu(panneau);
      expect(lignes).toEqual([{
        designation: `${contrat.designation} du 01-01-2025 au 31-03-2025`,
        dessous: ['Prix de base 300,00 € HT · Remise pour paiement d’avance 9,00 € HT · Prix net 291,00 € HT'],
        colonnes: [QTE, '291,00 €', '20 %', '291,00 €'],
      }]);
      expect(await totauxApercu(panneau)).toEqual(['Total HT : 291,00 €', 'TVA 20 % sur 291,00 € : 58,20 €', 'TVA totale : 58,20 €', 'Total TTC : 349,20 €']);
      await expect(panneau.getByText('Période couverte : du 01-01-2025 au 31-03-2025', { exact: true })).toBeVisible();
      await expect(panneau.getByText('Date de la prestation : 31-03-2025', { exact: true })).toBeVisible();
      await expect(panneau.getByText('Elles se modifient sur le brouillon, depuis Factures.', { exact: true })).toBeVisible();
      // RC-12 de l'expert-comptable (et N3 de l'audit des montants de #829) : l'aperçu ne montre que les lignes et les totaux ; le
      // PDF y ajoute les mentions légales et l'escompte, et imprime le texte de régularisation en vigueur à l'émission.
      await expect(panneau.getByText('Aperçu des lignes et des totaux : les mentions légales et les conditions d’escompte s’y ajouteront, et le texte de régularisation imprimé sera celui en vigueur à l’émission.', { exact: true })).toBeVisible();
      // Scénario 5 : aucune alerte de création ; les deux refus de l'émission, dans l'ordre du serveur, sous leur titre.
      await expect(alertesCreation(panneau)).toHaveCount(0);
      await expect(alertesEmission(panneau).locator('p')).toHaveText(TITRE_ALERTES_EMISSION);
      await expect(alertesEmission(panneau).locator('li')).toHaveText([REFUS_DEBITS_NON_RENSEIGNE]);
      // Dates préremplies au jour de la société (choix 7), l'échéance de paiement à ce jour plus le délai de paiement par défaut
      // (lot « paramètres de facturation », RC-17), avertissement avant la création (C9).
      await expect(panneau.getByRole('textbox', { name: 'Date de la facture', exact: true })).toHaveValue(dateDuJour());
      await expect(panneau.getByRole('textbox', { name: 'Échéance de paiement', exact: true })).toHaveValue(plusJours(dateDuJour(), DELAI_PAIEMENT_INSTALLATION));
      await expect(panneau.getByText(AVERTISSEMENT_CREATION, { exact: true })).toBeVisible();
      await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeEnabled();
      const textePanneau = await panneau.evaluate((e) => (e as HTMLElement).innerText);
      expect(textePanneau).not.toMatch(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|NaN|undefined|null|\d\.\d{2}(?!\d)/);

      // 1.3 : création ; le corps porte le total HT de l'aperçu lu.
      const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponseCreation = await creation;
      expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
      expect(reponseCreation.request().postDataJSON()).toEqual({ dateEmission: dateDuJour(), dateEcheance: plusJours(dateDuJour(), DELAI_PAIEMENT_INSTALLATION), totalHtAttendu: 291 });
      const brouillon = await reponseCreation.json() as Facture;
      expect([brouillon.numero, brouillon.statut, brouillon.totalHt, brouillon.totalTva, brouillon.totalTtc]).toEqual([null, 'BROUILLON', 291, 58.2, 349.2]);
      await expect(panneau.getByRole('status').filter({ hasText: SUCCES_BROUILLON })).toContainText(SUCCES_BROUILLON);
      await expect(panneau.getByRole('status').filter({ hasText: SUCCES_BROUILLON }).getByRole('link', { name: 'Ouvrir Factures' })).toHaveAttribute('href', '/factures');
      await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toHaveCount(0);
      // T2 : l'échéance relue est « Brouillon », son montant est figé par la facture, lien vers Factures, plus de bouton ; les
      // autres trimestres ne sont pas figés.
      await expect(statutEcheance(rangT1)).toHaveText('Brouillon');
      await expect(celluleMontant(rangT1).locator('span')).toHaveText('figé par la facture');
      await expect(rangT1.getByRole('link', { name: 'Ouvrir Factures' })).toHaveAttribute('href', '/factures');
      await expect(rangT1.getByRole('button', { name: 'Préparer la facture' })).toHaveCount(0);
      await expect(celluleMontant(rangEcheance(page, 'du 01-04-2025 au 30-06-2025')).locator('span')).toHaveCount(0);

      // 1.4 : dans Factures, la ligne du brouillon porte l'origine et la période couverte, puis la catégorie d'opération que
      // l'émission retiendrait (FE-2c-2, MC-29 : lignes de prestations, proposition « Prestation de services »).
      await rangT1.getByRole('link', { name: 'Ouvrir Factures' }).click();
      await expect(page).toHaveURL(/\/factures$/);
      const ligneBrouillon = await ligneDe(page, client.raisonSociale, 'Brouillon');
      await expect(ligneBrouillon).toHaveCount(1);
      // Début de la cellule, puis la cellule entière sans le signal FE-2d-3a, ses textes en petit, et le signal à part.
      await expect(celluleOrigine(ligneBrouillon)).toHaveText(/^Contrat récurrent\s*Période couverte : du 01-01-2025 au 31-03-2025\s*Catégorie d’opération : Prestation de services \(proposition\)/);
      await expect.poll(() => origineSansSignalFe(ligneBrouillon)).toMatch(/^Contrat récurrent\s*Période couverte : du 01-01-2025 au 31-03-2025\s*Catégorie d’opération : Prestation de services \(proposition\)$/);
      await expect(sousOrigineSansSignalFe(ligneBrouillon)).toHaveText(['Période couverte : du 01-01-2025 au 31-03-2025', 'Catégorie d’opération : Prestation de services (proposition)']);
      await signalFeSousOrigine(ligneBrouillon);
      await expect(ligneBrouillon.locator('td').nth(4)).toHaveText(/^349,20\s€$/);

      // 1.5 : mentions du brouillon. Rappel de la période de l'échéancier, C10, puis QN-1 A (lot CR-S1) : la fin au 30-03-2025
      // est plus courte que l'échéancier et que les jours facturés (rappel « plus courte » de l'écran), mais la ligne
      // court jusqu'au 31-03-2025 : avec la date de la prestation au 15-03-2025 (dans la période saisie, pour que l'écran envoie),
      // le serveur refuse, message affiché, brouillon inchangé ; la fin rétablie, plus de rappel, et la date de la prestation au
      // 15-03-2025, seul champ envoyé, avec l'avertissement du serveur. L'écart admis (période réduite aux jours facturés) est joué
      // par le scénario QN-1, plus bas.
      const patchs: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PATCH' && /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname)) patchs.push(r.postData() ?? ''); });
      await ligneBrouillon.getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
      const mentions = panneauMentions(page);
      await expect(mentions.getByRole('heading', { name: 'Mentions de l’échéance' })).toBeVisible();
      await expect(mentions.getByText('Période de l’échéancier : du 01-01-2025 au 31-03-2025', { exact: true })).toBeVisible();
      const valeurs = [['Début de la période couverte', '01-01-2025'], ['Fin de la période couverte', '31-03-2025'], ['Date de la prestation', '31-03-2025'], ['Date de la facture', dateDuJour()], ['Échéance de paiement', plusJours(dateDuJour(), DELAI_PAIEMENT_INSTALLATION)]];
      for (const [libelle, valeur] of valeurs) await expect(champMention(mentions, libelle), libelle).toHaveValue(valeur);
      await expect(mentions.getByRole('button', { name: 'Enregistrer les mentions' })).toBeDisabled();
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE)).toHaveCount(0);
      await champMention(mentions, 'Fin de la période couverte').fill('30-03-2025');
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE, { exact: true })).toBeVisible();
      await champMention(mentions, 'Date de la prestation').fill('15-03-2025');
      const refusBorne = page.waitForResponse((r) => /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH');
      await mentions.getByRole('button', { name: 'Enregistrer les mentions' }).click();
      expect((await refusBorne).status()).toBe(400);
      await expect(mentions.getByRole('alert')).toHaveText(refusPeriodeSansLignes('01-01-2025', '31-03-2025'));
      expect((await facturesDuContrat(a, contrat.id)).map((f) => [f.periodeFin?.slice(0, 10), f.datePrestation?.slice(0, 10)])).toEqual([['2025-03-31', '2025-03-31']]);
      await champMention(mentions, 'Fin de la période couverte').fill('31-03-2025');
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE)).toHaveCount(0);
      const modification = page.waitForResponse((r) => /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH');
      await mentions.getByRole('button', { name: 'Enregistrer les mentions' }).click();
      const reponseModification = await modification;
      expect(reponseModification.status(), await reponseModification.text()).toBe(200);
      expect(patchs.map((corps) => JSON.parse(corps))).toEqual([{ periodeFin: '30-03-2025', datePrestation: '15-03-2025' }, { datePrestation: '15-03-2025' }]);
      await expect(mentions.getByRole('status').locator('p')).toHaveText(['Mentions enregistrées.', 'La date de la prestation (15-03-2025) diffère du dernier jour couvert par les lignes (31-03-2025).']);
      await expect(champMention(mentions, 'Date de la prestation')).toHaveValue('15-03-2025');

      // 1.6 et 1.7 : version publiée avec escompte dès le début (FE-2c-1, Q10 A) ; émission refusée tant que l'option pour les
      // débits est vide, message du serveur en tête de page ; rien n'est numéroté.
      const refusDebits = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'));
      expect(refusDebits.status()).toBe(409);
      await expect(refusEnTete(page, REFUS_DEBITS_NON_RENSEIGNE)).toHaveText(REFUS_DEBITS_NON_RENSEIGNE);
      await expect(refusEnTete(page, REFUS_DEBITS_NON_RENSEIGNE)).toBeInViewport();
      expect(await facturesDuContrat(a, contrat.id)).toMatchObject([{ id: brouillon.id, numero: null, statut: 'BROUILLON' }]);
      // 1.8 : option à « Non », émission.
      await a.envoyer('put', '/company', { optionDebits: false });
      const emission = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'));
      expect(emission.status(), await emission.text()).toBe(200);
      const emise = await emission.json() as Facture;
      expect(emise.numero).toBeTruthy();
      await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
      await expect(panneauMentions(page)).toHaveCount(0);

      // 1.9 : le PDF porte la période, la date de la prestation, la sous-ligne, l'escompte publié, les totaux, et la ligne aux
      // mêmes colonnes que l'aperçu (C2).
      const ligneEmise = await ligneFacture(page, client, emise.numero!);
      const pdf = await textePdf(page, ligneEmise, emise.numero!);
      for (const attendu of [
        'Période couverte : du 01-01-2025 au 31-03-2025', 'Date de la prestation : 15-03-2025',
        'Prix de base 300,00 € HT · Remise pour paiement d’avance 9,00 € HT · Prix net 291,00 € HT', `Escompte : ${escompte}`,
        'Total HT : 291,00 €', 'TVA 20 % sur 291,00 € : 58,20 €', 'TVA totale : 58,20 €', 'Total TTC : 349,20 €',
      ]) expect(pdf, attendu).toContain(attendu);
      expect(pdf, 'C2 : Qté, PU HT, TVA et Total HT de l’aperçu, imprimés tels quels').toContain(suiteColonnes(lignes[0].colonnes));
      // QN-2 : le PDF porte le même en-tête « PU HT net » que l'aperçu, une seule fois.
      expect(pdf, 'QN-2 : en-tête « PU HT net » du PDF').toContain(EN_TETE_PDF_REMISE);
      expect(pdf.split('PU HT').length - 1, 'un seul en-tête de prix unitaire').toBe(1);

      // 1.10 : l'échéancier montre « Facturée », le numéro, le lien et le montant figé ; l'en-tête reste « Montant de l’échéance (HT) ».
      await ouvrirFiche(page, contrat.id);
      await expect(statutEcheance(rangT1)).toHaveText(`Facturée ${emise.numero}`);
      await expect(rangT1.getByRole('link', { name: 'Ouvrir Factures' })).toBeVisible();
      await expect(celluleMontant(rangT1)).toHaveText(/^291,00 €\s*figé par la facture$/);
      await expect(rangT1.getByRole('button', { name: 'Préparer la facture' })).toHaveCount(0);
      expect(await sectionEcheancier(page).locator('thead th').allTextContents()).toEqual(EN_TETES_ECHEANCIER);
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 2 (§ 8.3) ; critère 4 du § 7. Deux clics dans la même tâche du navigateur, avant tout nouveau rendu : le verrou
  // synchrone de l'écran n'envoie qu'une demande (écarte un bouton désactivé par l'état seul, qui laisserait partir la seconde,
  // refusée ensuite par le serveur). L'échéancier ne compte qu'un brouillon pour la période, et l'API une seule facture.
  test('un double clic sur « Créer le brouillon » n’envoie qu’une demande et ne crée qu’une facture pour l’échéance', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`double clic K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const page = await connexion('SA');
    const demandes: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname)) demandes.push(r.url()); });
    await ouvrirFiche(page, contrat.id);
    const rang = rangEcheance(page, 'du 01-04-2025 au 30-06-2025');
    const panneau = await preparer(page, rang);
    const bouton = panneau.getByRole('button', { name: 'Créer le brouillon', exact: true });
    await expect(bouton).toBeEnabled();
    const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
    await bouton.evaluate((b) => { (b as HTMLButtonElement).click(); (b as HTMLButtonElement).click(); });
    expect((await creation).status()).toBe(201);
    await expect(panneau.getByRole('status').filter({ hasText: SUCCES_BROUILLON })).toBeVisible();
    await expect(statutEcheance(rang)).toHaveText('Brouillon');
    await page.waitForLoadState('networkidle');
    expect(demandes, 'une seule demande de création').toHaveLength(1);
    await expect(panneau.getByRole('alert')).toHaveCount(0);
    const echeancier = await a.lire<{ periodes: { debut: string; statutFacturation: string }[] }>(`/contrats-recurrents/${contrat.id}/echeancier`);
    expect(echeancier.periodes.map((p) => p.statutFacturation)).toEqual(['A_FACTURER', 'BROUILLON', 'A_FACTURER', 'A_FACTURER']);
    const factures = await facturesDuContrat(a, contrat.id);
    expect(factures.map((f) => [f.type, f.statut, f.echeanceDebut?.slice(0, 10)])).toEqual([['FACTURE', 'BROUILLON', '2025-04-01']]);
  });

  // Scénario 3 (§ 8.3) ; choix 1 (périmètre du poste) et choix 2 (facture hors périmètre : statut seul) ; § 6 du cadrage. La
  // première assistante technique crée le brouillon ; la seconde le voit, en modifie les mentions et l'émet. Le brouillon de
  // l'administration apparaît « Brouillon » dans l'échéancier de l'assistante, sans numéro, ni lien, ni bouton, et reste absent
  // de sa liste des factures ; émis, il devient « Facturée » sans numéro.
  test('deux assistantes techniques : l’une crée le brouillon, l’autre en modifie les mentions et l’émet ; la facture de l’administration reste hors de leur périmètre', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      const client = await creerClient(`assistantes K1B3 ${suffixe}`);
      const contrat = await abonnementTrimestriel(a, client, suffixe);
      const assistante1 = await creerCompte(a, suffixe, 'at1', 'ASSISTANTE_TECHNIQUE');
      const assistante2 = await creerCompte(a, suffixe, 'at2', 'ASSISTANTE_TECHNIQUE');
      const brouillonAdministration = await brouillonParApi(a, contrat.id, '2025-01-01');

      const page1 = await connexion(assistante1);
      await ouvrirFiche(page1, contrat.id);
      const rangT1 = rangEcheance(page1, 'du 01-01-2025 au 31-03-2025');
      await expect(statutEcheance(rangT1)).toHaveText('Brouillon');
      await expect(rangT1.getByRole('link', { name: 'Ouvrir Factures' })).toHaveCount(0);
      await expect(rangT1.getByRole('button', { name: 'Préparer la facture' })).toHaveCount(0);
      await expect(celluleMontant(rangT1).locator('span')).toHaveText('figé par la facture');
      const rangT2 = rangEcheance(page1, 'du 01-04-2025 au 30-06-2025');
      const panneau = await preparer(page1, rangT2);
      expect((await lignesApercu(panneau))[0].colonnes).toEqual([QTE, '291,00 €', '20 %', '291,00 €']);
      const creation = page1.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponse = await creation;
      expect(reponse.status(), await reponse.text()).toBe(201);
      const brouillonAssistante = await reponse.json() as Facture & { creeParType: string };
      expect(brouillonAssistante.creeParType).toBe('ASSISTANTE_TECHNIQUE');
      await expect(statutEcheance(rangT2)).toHaveText('Brouillon');
      await expect(rangT2.getByRole('link', { name: 'Ouvrir Factures' })).toBeVisible();
      // Sa liste : son brouillon seul ; celui de l'administration n'y figure pas.
      await ouvrirFactures(page1);
      const textes1 = await lignesDuClient(page1, client.raisonSociale);
      expect(textes1, JSON.stringify(textes1)).toHaveLength(1);
      expect(textes1[0]).toContain('Période couverte : du 01-04-2025 au 30-06-2025');

      // La seconde assistante modifie les mentions du brouillon de la première, puis l'émet.
      const page2 = await connexion(assistante2);
      await ouvrirFactures(page2);
      const ligne = await ligneDe(page2, client.raisonSociale, 'Brouillon');
      await expect(ligne).toHaveCount(1);
      await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Période couverte : du 01-04-2025 au 30-06-2025', 'Catégorie d’opération : Prestation de services (proposition)']);
      await signalFeSousOrigine(ligne);
      await ligne.getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
      const mentions = panneauMentions(page2);
      await expect(mentions.getByText('Période de l’échéancier : du 01-04-2025 au 30-06-2025', { exact: true })).toBeVisible();
      await champMention(mentions, 'Date de la prestation').fill('15-06-2025');
      const modification = page2.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillonAssistante.id}/brouillon` && r.request().method() === 'PATCH');
      await mentions.getByRole('button', { name: 'Enregistrer les mentions' }).click();
      const reponseModification = await modification;
      expect(reponseModification.status(), await reponseModification.text()).toBe(200);
      expect(reponseModification.request().postDataJSON()).toEqual({ datePrestation: '15-06-2025' });
      await expect(mentions.getByRole('status').locator('p')).toHaveText(['Mentions enregistrées.', 'La date de la prestation (15-06-2025) diffère du dernier jour couvert par les lignes (30-06-2025).']);
      const emission = await emettreDepuisLaListe(page2, await ligneDe(page2, client.raisonSociale, 'Brouillon'));
      expect(emission.status(), await emission.text()).toBe(200);
      const emise = await emission.json() as Facture;
      await expect(page2.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
      expect(emise.id).toBe(brouillonAssistante.id);

      // Le brouillon de l'administration, émis par elle : « Facturée » sans numéro ni lien pour l'assistante ; le sien, avec.
      const emiseAdministration = await emettreParApi(a, brouillonAdministration.id);
      await ouvrirFiche(page1, contrat.id);
      await expect(statutEcheance(rangT1)).toHaveText('Facturée');
      await expect(rangT1.getByRole('link', { name: 'Ouvrir Factures' })).toHaveCount(0);
      await expect(sectionEcheancier(page1)).not.toContainText(emiseAdministration.numero!);
      await expect(statutEcheance(rangT2)).toHaveText(`Facturée ${emise.numero}`);
      await expect(rangT2.getByRole('link', { name: 'Ouvrir Factures' })).toBeVisible();
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 4 (§ 8.3) ; § 3.1 b et choix C4 : « Préparer la facture » seulement sur un contrat non annulé. Un contrat annulé n'a
  // pas d'échéancier (texte de K-1a-4) ; même si une période « À facturer » lui était rendue (réponse simulée), aucun bouton ne
  // s'affiche (écarte un bouton qui ne regarderait que le statut de l'échéance). Un contrat terminé garde ses échéances à
  // facturer et leur bouton (écarte une condition « contrat actif »).
  test('un contrat annulé n’offre jamais « Préparer la facture » ; un contrat terminé l’offre sur ses échéances à facturer', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`statuts K1B3 ${suffixe}`);
    const annule = await abonnementTrimestriel(a, client, `${suffixe} annulé`);
    const termine = await abonnementTrimestriel(a, client, `${suffixe} terminé`);
    const echeancierActif = await a.lire<Record<string, unknown>>(`/contrats-recurrents/${annule.id}/echeancier`);
    await a.envoyer('patch', `/contrats-recurrents/${annule.id}/statut`, { statut: 'ANNULE', motif: 'Annulation du parcours K1B3' });
    await a.envoyer('patch', `/contrats-recurrents/${termine.id}/statut`, { statut: 'TERMINE', motif: 'Clôture du parcours K1B3' });

    const page = await connexion('SA');
    await ouvrirFiche(page, annule.id);
    await expect(sectionEcheancier(page)).toContainText('Contrat annulé : aucune facturation prévue.');
    await expect(page.getByRole('button', { name: 'Préparer la facture' })).toHaveCount(0);
    // Réponse simulée : l'échéancier du contrat encore actif, rendu pour le contrat annulé.
    await page.route(`**/api/contrats-recurrents/${annule.id}/echeancier`, (route) => route.fulfill({ json: echeancierActif }));
    await ouvrirFiche(page, annule.id);
    await expect(statutEcheance(rangEcheance(page, 'du 01-01-2025 au 31-03-2025'))).toHaveText('À facturer');
    await expect(sectionEcheancier(page).locator('tbody tr')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Préparer la facture' })).toHaveCount(0);
    await page.unroute(`**/api/contrats-recurrents/${annule.id}/echeancier`);

    await ouvrirFiche(page, termine.id);
    await expect(sectionEcheancier(page).locator('tbody tr')).toHaveCount(4);
    for (const periode of ['du 01-01-2025 au 31-03-2025', 'du 01-10-2025 au 31-12-2025']) {
      const rang = rangEcheance(page, periode);
      await expect(statutEcheance(rang)).toHaveText('À facturer');
      await expect(rang.getByRole('button', { name: 'Préparer la facture', exact: true })).toBeVisible();
    }
  });

  // Scénario 5 (§ 8.3) ; choix C8 (alertes en groupes, messages du serveur repris mot pour mot) ; K-1b Q1 A et Q5, réponse C de
  // Nelson du 13-12-2026 (lot CR-S1 ; B1 du contrôle du cadrage : « l'aperçu rappelle de vérifier les mentions légales quand il
  // vaut « oui » »). Option pour les débits à « Oui » : le rappel va sous « À vérifier avant l’émission : », aucun refus
  // d'émission n'est annoncé, le brouillon se crée et s'émet, copie `OUI` (test inversé par le lot : il attendait le refus de
  // « Oui » sous « … son émission sera refusée : ») ; l'escompte absent ne se joue plus par l'API depuis FE-2c-1, Q10 A. Une
  // alerte DEJA_FACTUREE (réponse simulée, l'échéancier ne proposant pas le bouton sur une échéance facturée) va sous « La
  // création sera refusée : » et désactive le bouton ; un code inconnu reste affiché, avec l'émission, sans rien bloquer ; le
  // rappel reste à part.
  test('l’aperçu range les alertes du serveur : débits à « Oui » en rappel, sans refus, puis émission réussie ; échéance déjà facturée pour la création, qui désactive le bouton', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await publierMentions(a, `Conditions d’escompte du parcours E2E ${suffixe}`);
      await a.envoyer('put', '/company', { optionDebits: true });
      const client = await creerClient(`alertes K1B3 ${suffixe}`);
      const contrat = await abonnementTrimestriel(a, client, suffixe);
      const page = await connexion('SA');
      await ouvrirFiche(page, contrat.id);
      const panneau = await preparer(page, rangEcheance(page, 'du 01-01-2025 au 31-03-2025'));
      await expect(alertesCreation(panneau)).toHaveCount(0);
      await expect(alertesEmission(panneau)).toHaveCount(0);
      await expect(rappelsApercu(panneau).locator('p')).toHaveText(TITRE_RAPPELS);
      await expect(rappelsApercu(panneau).locator('li')).toHaveText([RAPPEL_MENTION_DEBITS]);
      await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeEnabled();
      const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      expect((await creation).status()).toBe(201);
      await ouvrirFactures(page);
      const emission = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'));
      expect(emission.status(), await emission.text()).toBe(200);
      const emise = await emission.json() as Facture & { optionDebitsEmission: string };
      expect([emise.statut, Boolean(emise.numero), emise.optionDebitsEmission]).toEqual(['EMISE', true, 'OUI']);
      await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
      await expect(refusEnTete(page, 'débits')).toHaveCount(0);
      await ouvrirFiche(page, contrat.id);

      const injectees: Alerte[] = [{ code: 'DEJA_FACTUREE', message: REFUS_DEJA_FACTUREE }, { code: 'CODE_FUTUR', message: 'Alerte future du serveur, affichée telle quelle.' }];
      await page.route(/\/api\/contrats-recurrents\/[^/]+\/echeances\/2025-04-01[^/]*\/apercu-facture$/, async (route) => {
        const reponse = await route.fetch();
        const corps = await reponse.json() as { alertes: Alerte[] };
        await route.fulfill({ response: reponse, json: { ...corps, alertes: [...injectees, ...corps.alertes] } });
      });
      const panneauT2 = await preparer(page, rangEcheance(page, 'du 01-04-2025 au 30-06-2025'));
      await expect(alertesCreation(panneauT2).locator('p')).toHaveText(TITRE_ALERTES_CREATION);
      await expect(alertesCreation(panneauT2).locator('li')).toHaveText([REFUS_DEJA_FACTUREE]);
      await expect(alertesEmission(panneauT2).locator('li')).toHaveText(['Alerte future du serveur, affichée telle quelle.']);
      await expect(rappelsApercu(panneauT2).locator('li')).toHaveText([RAPPEL_MENTION_DEBITS]);
      await expect(panneauT2.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeDisabled();
      expect((await facturesDuContrat(a, contrat.id)).map((f) => [f.statut, f.echeanceDebut?.slice(0, 10)])).toEqual([['EMISE', '2025-01-01']]);
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 6 (§ 8.3) ; critères 2 et 9 du § 7 ; règle des montants du 05-12-2026 (régularisation de fin d'année d'une année
  // entièrement couverte) ; K-1b Q2, défaut (a') du texte (« Q2: a' » de Nelson du 13-12-2026, lot CR-S1, au lieu de (c)). Le
  // texte en vigueur est mis à sa valeur par défaut pendant le parcours.
  // Montants, lectures écartées : novembre 83,33 € et décembre 83,37 € (et non 83,33 € tous les mois, ni la régularisation
  // ailleurs qu'en décembre) ; « PU HT » 83,37 € et « Qté » « 1 période » (et non le prix annuel de 1 000,00 € de la ligne du
  // contrat) ;
  // TVA 16,67 € (16,674 arrondi une fois), TTC 100,04 € ; mention « 1 000,00 € » avec l'espace fine des milliers dans
  // l'aperçu, espace ordinaire dans le PDF (WinAnsi).
  test('l’aperçu de décembre d’un contrat de maintenance montre la régularisation de fin d’année, et le PDF émis l’imprime', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      await a.envoyer('put', '/parametres', { mentionRegularisation: MENTION_REGULARISATION_PAR_DEFAUT });
      const client = await creerClient(`régularisation K1B3 ${suffixe}`);
      const contrat = await maintenanceMensuelle(a, client, suffixe);
      const page = await connexion('SA');
      await ouvrirFiche(page, contrat.id);
      await expect(sectionEcheancier(page).locator('tbody tr')).toHaveCount(12);
      await expect(celluleMontant(rangEcheance(page, 'du 01-11-2025 au 30-11-2025'))).toHaveText('83,33 €');
      await expect(celluleMontant(rangEcheance(page, 'du 01-12-2025 au 31-12-2025'))).toHaveText('83,37 €');
      const panneau = await preparer(page, rangEcheance(page, 'du 01-12-2025 au 31-12-2025'));
      // QN-2 (lot « PDF des factures et des avoirs ») : une échéance de maintenance n'est pas remisée, la colonne reste « PU HT ».
      expect(await panneau.getByRole('table').locator('thead th').allTextContents()).toEqual(EN_TETES_APERCU);
      const lignes = await lignesApercu(panneau);
      expect(lignes).toEqual([{
        designation: `${contrat.designation} du 01-12-2025 au 31-12-2025`,
        dessous: [`Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de 1${NNBSP}000,00 € HT et les autres échéances de l’année.`],
        colonnes: [QTE, '83,37 €', '20 %', '83,37 €'],
      }]);
      expect(await totauxApercu(panneau)).toEqual(['Total HT : 83,37 €', 'TVA 20 % sur 83,37 € : 16,67 €', 'TVA totale : 16,67 €', 'Total TTC : 100,04 €']);
      await expect(panneau.getByText('Date de la prestation : 31-12-2025', { exact: true })).toBeVisible();
      await expect(alertesEmission(panneau)).toHaveCount(0);
      const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponse = await creation;
      expect(reponse.status(), await reponse.text()).toBe(201);
      expect(reponse.request().postDataJSON()).toMatchObject({ totalHtAttendu: 83.37 });

      await ouvrirFactures(page);
      const emission = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'));
      expect(emission.status(), await emission.text()).toBe(200);
      const emise = await emission.json() as Facture;
      await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
      const pdf = await textePdf(page, await ligneFacture(page, client, emise.numero!), emise.numero!);
      for (const attendu of ['Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de 1 000,00 € HT et les autres échéances de l’année.', 'Période couverte : du 01-12-2025 au 31-12-2025', 'Date de la prestation : 31-12-2025', 'Total HT : 83,37 €', 'Total TTC : 100,04 €']) {
        expect(pdf, attendu).toContain(attendu);
      }
      expect(pdf, 'C2 : colonnes de l’aperçu imprimées telles quelles').toContain(suiteColonnes(lignes[0].colonnes));
      // QN-2 : même en-tête « PU HT » que l'aperçu, sans « net ».
      expect(pdf, 'QN-2 : en-tête « PU HT » du PDF').toContain(EN_TETE_PDF);
      expect(pdf).not.toContain('PU HT net');
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 7 (§ 8.3) ; critère 6 du § 7 ; § 3.3 (contrôles avant l'envoi, messages exacts du serveur). Date de la prestation
  // hors période, période inversée, date inexistante, date ISO, et depuis QN-1 A (lot CR-S1 ; B4 du contrôle du cadrage) période
  // qui sort de l'échéancier au début ou à la fin, sans rappel « plus courte » : message affiché, aucune requête PATCH, brouillon
  // inchangé.
  test('les mentions du brouillon refusent avant l’envoi une date de la prestation hors période, une période inversée, une période hors de l’échéancier et une date invalide', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`mentions K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const brouillon = await brouillonParApi(a, contrat.id, '2025-01-01');
    const page = await connexion('SA');
    const patchs: string[] = [];
    page.on('request', (r) => { if (r.method() === 'PATCH' && /\/brouillon$/.test(new URL(r.url()).pathname)) patchs.push(r.postData() ?? ''); });
    await ouvrirFactures(page);
    await (await ligneDe(page, client.raisonSociale, 'Brouillon')).getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
    const mentions = panneauMentions(page);
    await expect(champMention(mentions, 'Date de la prestation')).toHaveValue('31-03-2025');
    // La période de l'échéancier, lue dans la traçabilité, est affichée : le contrôle QN-1 de l'écran la connaît.
    await expect(mentions.getByText('Période de l’échéancier : du 01-01-2025 au 31-03-2025', { exact: true })).toBeVisible();
    const enregistrer = mentions.getByRole('button', { name: 'Enregistrer les mentions' });
    const refus = mentions.getByRole('alert');
    const cas: [string, string, string][] = [
      ['Date de la prestation', '01-04-2025', 'La date de la prestation doit tomber dans la période couverte (du 01-01-2025 au 31-03-2025).'],
      ['Date de la prestation', '31-12-2024', 'La date de la prestation doit tomber dans la période couverte (du 01-01-2025 au 31-03-2025).'],
      ['Date de la prestation', '31-02-2025', REFUS_DATES],
      ['Date de la prestation', '2025-03-15', REFUS_DATES],
      ['Début de la période couverte', '01-04-2025', REFUS_PERIODE_INVERSEE],
      ['Début de la période couverte', '31-12-2024', refusPeriodeHorsEcheancier('01-01-2025', '31-03-2025')],
      ['Fin de la période couverte', '01-04-2025', refusPeriodeHorsEcheancier('01-01-2025', '31-03-2025')],
    ];
    for (const [champ, valeur, message] of cas) {
      await champMention(mentions, 'Date de la prestation').fill('31-03-2025');
      await champMention(mentions, 'Début de la période couverte').fill('01-01-2025');
      await champMention(mentions, 'Fin de la période couverte').fill('31-03-2025');
      await champMention(mentions, champ).fill(valeur);
      await enregistrer.click();
      await expect(refus, `${champ} ${valeur}`).toHaveText(message);
      // Une période hors de l'échéancier n'a pas le rappel « plus courte » (seul l'écart admis l'a).
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE), `${champ} ${valeur} : aucun rappel`).toHaveCount(0);
    }
    expect(patchs, 'aucune requête PATCH').toEqual([]);
    const [relu] = await facturesDuContrat(a, contrat.id);
    expect([relu.id, relu.periodeDebut?.slice(0, 10), relu.periodeFin?.slice(0, 10), relu.datePrestation?.slice(0, 10)]).toEqual([brouillon.id, '2025-01-01', '2025-03-31', '2025-03-31']);
  });

  // QN-1 A (réponse de Nelson du 13-12-2026, lot CR-S1 ; cadrage CR-S1, règle 5 ; B4 du contrôle du cadrage) : la période
  // couverte reste dans celle de l'échéancier et contient les jours facturés de chaque ligne ; l'écart permis est une période
  // plus courte. Abonnement trimestriel : ligne A du 01-01-2025, close au 15-03-2025, ligne B du 01-04-2025 (qui garde le
  // trimestre entier dans l'échéancier) ; jours facturés du trimestre : du 01-01-2025 au 15-03-2025. Fin au 14-03-2025 : rappel
  // de l'écran, refus du serveur, message affiché, brouillon inchangé ; fin au 15-03-2025 : admise, émission, PDF à cette période.
  // Depuis le lot CR-S3 (choix C3 de son cadrage, à confirmer ; B3 de son contrôle) : la période exacte des jours facturés n'a
  // plus ni l'avertissement « plus courte » du serveur ni le rappel de l'écran, qui lit les jours facturés dans la traçabilité
  // (`joursFactures`). Avant CR-S3, ce scénario attendait l'un et l'autre (inversé ici). Écarte un rappel donné pour toute période
  // plus courte que l'échéancier, et un rappel retiré pour toute période (il reste au 14-03-2025).
  test('la période couverte réduite aux jours facturés est admise sans avertissement ni rappel « plus courte » et s’imprime telle quelle ; un jour de moins, avec le rappel, est refusé par le serveur', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      const client = await creerClient(`periode QN1 ${suffixe}`);
      const ligne = (designation: string, dateDebut: string) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut });
      const contrat = await a.envoyer<Omit<Contrat, 'designation'>>('post', '/contrats-recurrents', {
        clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement QN1 ${suffixe}`, dateDebut: '01-01-2025',
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
        lignes: [ligne(`Ligne A QN1 ${suffixe}`, '01-01-2025'), ligne(`Ligne B QN1 ${suffixe}`, '01-04-2025')],
      });
      await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '15-03-2025', motif: 'Fin de la ligne A du parcours' });
      await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[1].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de la ligne B du parcours' });
      const brouillon = await brouillonParApi(a, contrat.id, '2025-01-01');
      const page = await connexion('SA');
      const patchs: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PATCH' && /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname)) patchs.push(r.postData() ?? ''); });
      await ouvrirFactures(page);
      await (await ligneDe(page, client.raisonSociale, 'Brouillon')).getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
      const mentions = panneauMentions(page);
      await expect(mentions.getByText('Période de l’échéancier : du 01-01-2025 au 31-03-2025', { exact: true })).toBeVisible();
      await expect(champMention(mentions, 'Fin de la période couverte')).toHaveValue('31-03-2025');
      await expect(champMention(mentions, 'Date de la prestation')).toHaveValue('15-03-2025');
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE)).toHaveCount(0);
      const enregistrer = mentions.getByRole('button', { name: 'Enregistrer les mentions' });
      const reponsePatch = () => page.waitForResponse((r) => /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH');

      // Un jour de moins que les jours facturés : le rappel de l'écran s'affiche, le serveur refuse, rien n'est écrit.
      await champMention(mentions, 'Fin de la période couverte').fill('14-03-2025');
      await champMention(mentions, 'Date de la prestation').fill('14-03-2025');
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE, { exact: true })).toBeVisible();
      const refus = reponsePatch();
      await enregistrer.click();
      expect((await refus).status()).toBe(400);
      await expect(mentions.getByRole('alert')).toHaveText(refusPeriodeSansLignes('01-01-2025', '15-03-2025'));
      const [inchange] = await facturesDuContrat(a, contrat.id);
      expect([inchange.id, inchange.periodeDebut?.slice(0, 10), inchange.periodeFin?.slice(0, 10), inchange.datePrestation?.slice(0, 10)]).toEqual([brouillon.id, '2025-01-01', '2025-03-31', '2025-03-15']);

      // Les jours facturés exactement : admis, sans l'avertissement du serveur ni le rappel de l'écran (lot CR-S3, C3 et B3) ; la
      // période s'imprimera telle quelle.
      await champMention(mentions, 'Date de la prestation').fill('15-03-2025');
      await champMention(mentions, 'Fin de la période couverte').fill('15-03-2025');
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE)).toHaveCount(0);
      const admis = reponsePatch();
      await enregistrer.click();
      const reponseAdmis = await admis;
      expect(reponseAdmis.status(), await reponseAdmis.text()).toBe(200);
      expect((await reponseAdmis.json() as { avertissements: unknown[] }).avertissements, 'aucun avertissement du serveur').toEqual([]);
      await expect(mentions.getByRole('status').locator('p')).toHaveText(['Mentions enregistrées.']);
      await expect(mentions.getByText(RAPPEL_PERIODE_PLUS_COURTE)).toHaveCount(0);
      expect(patchs.map((corps) => JSON.parse(corps))).toEqual([{ periodeFin: '14-03-2025', datePrestation: '14-03-2025' }, { periodeFin: '15-03-2025' }]);
      const [relu] = await facturesDuContrat(a, contrat.id);
      expect([relu.id, relu.periodeDebut?.slice(0, 10), relu.periodeFin?.slice(0, 10), relu.datePrestation?.slice(0, 10)]).toEqual([brouillon.id, '2025-01-01', '2025-03-15', '2025-03-15']);

      // Émission ; la liste et le PDF portent la période réduite.
      const emission = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'));
      expect(emission.status(), await emission.text()).toBe(200);
      const emise = await emission.json() as Facture;
      await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
      const ligneEmise = await ligneFacture(page, client, emise.numero!);
      await expect(sousOrigineSansSignalFe(ligneEmise).first()).toHaveText('Période couverte : du 01-01-2025 au 15-03-2025');
      const pdf = await textePdf(page, ligneEmise, emise.numero!);
      for (const attendu of ['Période couverte : du 01-01-2025 au 15-03-2025', 'Date de la prestation : 15-03-2025']) expect(pdf, attendu).toContain(attendu);
      expect(pdf).not.toContain('au 31-03-2025');
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 8 (§ 8.3) ; critère 15 du § 7. Depuis le lot CR-S3 (K-1b Q3, réponse A de Nelson du 13-12-2026 ; choix C4 de son
  // cadrage, à confirmer, lecture restrictive de A) : la borne de l'ajout est le premier jour de la dernière période facturée,
  // brouillon compris ; une ligne qui commence dans cette période est admise, et sa part se facture par une facture
  // complémentaire (contrats-recurrents-facture-complementaire.spec.ts). Avant CR-S3 (K-1b Q3 C, fin du bloc civil de la dernière
  // période facturée), ce scénario facturait le 1er trimestre et attendait le refus d'une ligne au 15-03-2025 et son admission au
  // 01-04-2025 ; il facture ici les deux premiers trimestres (brouillons) : une ligne au 31-03-2025, veille de la borne, est
  // refusée avec le message du serveur, sans écriture ; au 01-04-2025, dans le trimestre facturé, elle est admise. Écarte une
  // borne à la fin de la période facturée (01-04-2025 refusé), au jour de la facture ou à la fin du contrat, et une borne au
  // premier jour de la première période facturée (31-03-2025 admis).
  test('ajouter une ligne qui commence avant la dernière période facturée est refusé avec le message du serveur ; au premier jour de cette période, elle est admise', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`ajout K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    await brouillonParApi(a, contrat.id, '2025-01-01');
    await brouillonParApi(a, contrat.id, '2025-04-01');
    const page = await connexion('SA');
    await ouvrirFiche(page, contrat.id);
    const sectionLignes = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lignes de prix', exact: true }) });
    await sectionLignes.getByRole('button', { name: 'Ajouter une ligne', exact: true }).click();
    const ajout = sectionLignes.locator('form').filter({ has: page.getByRole('button', { name: 'Ajouter la ligne' }) });
    const zone = (nom: string) => ajout.getByRole('textbox', { name: nom, exact: true });
    await zone('Désignation').fill(`Option vidéo K1B3 ${suffixe}`);
    await ajout.getByRole('combobox', { name: 'Nature', exact: true }).selectOption({ label: 'Prestation' });
    await zone('Quantité').fill('1');
    await zone('Prix unitaire HT (€)').fill('20');
    await zone('Taux de TVA (%)').fill('20');
    await zone('Date de début (JJ-MM-AAAA)').fill('31-03-2025');
    await zone('Motif de l’ajout (obligatoire)').fill('Option ajoutée au parcours K1B3');
    const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/lignes` && r.request().method() === 'POST');
    await ajout.getByRole('button', { name: 'Ajouter la ligne' }).click();
    expect((await refus).status()).toBe(409);
    await expect(sectionLignes.getByRole('alert')).toHaveText('Le contrat est facturé pour la période qui commence le 01-04-2025 : une ligne nouvelle commence au plus tôt ce jour-là ; sa part de cette période se facture par une facture complémentaire.');
    expect((await a.lire<{ lignes: unknown[] }>(`/contrats-recurrents/${contrat.id}`)).lignes).toHaveLength(1);
    await zone('Date de début (JJ-MM-AAAA)').fill('01-04-2025');
    const admis = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/lignes` && r.request().method() === 'POST');
    await ajout.getByRole('button', { name: 'Ajouter la ligne' }).click();
    expect((await admis).status()).toBe(201);
    expect((await a.lire<{ lignes: unknown[] }>(`/contrats-recurrents/${contrat.id}`)).lignes).toHaveLength(2);
  });

  // Scénario 9 (§ 8.3) ; critères 11 et 12 du § 7 ; N7 de #822 et RC-7, choix C11 (constats, et non règles nouvelles).
  //  - Annulation par l'avoir total : l'échéance redevient « Annulée, à refacturer » et « Préparer la facture » reparaît ; la ligne
  //    de l'avoir montre « Contrat récurrent », sans échéance. Depuis FE-2c-1 (AVO-2, cadrage FE-2c v2, § 2.1 et § 2.6) l'avoir
  //    recopie la période couverte de sa facture d'origine : la liste la montre sous l'origine, comme pour la facture.
  //  - Avoir partiel : le formulaire explique que l'échéance reste facturée ; les trois textes d'annulation impossible (avoir
  //    partiel, règlement reçu, facture à 0,00 €) portent « ; l’échéance reste facturée », et une facture d'une autre origine ne
  //    le porte pas (témoin : écarte un suffixe ajouté à toutes les factures).
  test('avoirs d’une facture d’échéance : l’avoir total rend l’échéance à refacturer ; l’avoir partiel, le règlement et la facture à 0,00 € laissent l’échéance facturée, et l’écran le dit', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      const client = await creerClient(`avoirs K1B3 ${suffixe}`);
      const contrat = await abonnementTrimestriel(a, client, suffixe);
      const gratuit = await abonnementTrimestriel(a, client, `${suffixe} gratuit`, '0');
      const emises: Record<string, Facture> = {};
      for (const debut of ['2025-01-01', '2025-04-01', '2025-07-01']) emises[debut] = await emettreParApi(a, (await brouillonParApi(a, contrat.id, debut)).id);
      const aZero = await emettreParApi(a, (await brouillonParApi(a, gratuit.id, '2025-01-01')).id);
      expect(aZero.totalTtc).toBe(0);
      await a.envoyer('post', '/reglements', { clientId: client.id, dateReglement: dateDuJour(), montant: 10, moyen: 'VIREMENT', reference: `VIR-K1B3-${suffixe}`, affectations: [{ factureId: emises['2025-07-01'].id, montant: 10 }] });
      const temoinBrouillon = await a.envoyer<Facture>('post', '/factures', {
        clientId: client.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), origine: 'HORS_AFFAIRE', motifHorsAffaire: `Témoin hors affaire K1B3 ${suffixe}`,
        lignes: [{ designation: `Prestation témoin ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 20 }],
      }, 201);
      const temoin = await emettreParApi(a, temoinBrouillon.id);
      const avoirLigne = { ordre: 0, designation: `Geste commercial K1B3 ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 };
      await a.envoyer('post', `/factures/${temoin.id}/avoirs`, { lignes: [avoirLigne] }, 201);

      const page = await connexion('SA');
      await ouvrirFactures(page);
      // Formulaire de l'avoir partiel : le texte, pour la facture d'échéance seulement.
      const ligneT2 = await ligneFacture(page, client, emises['2025-04-01'].numero!);
      await ligneT2.getByRole('button', { name: 'Créer un avoir partiel', exact: true }).click();
      const formulaireAvoir = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvel avoir partiel' }) });
      await expect(formulaireAvoir.getByText(TEXTE_AVOIR_PARTIEL, { exact: true })).toBeVisible();
      await formulaireAvoir.getByRole('button', { name: 'Annuler', exact: true }).click();
      await expect(formulaireAvoir).toHaveCount(0);
      await (await ligneFacture(page, client, temoin.numero!)).getByRole('button', { name: 'Créer un avoir partiel', exact: true }).click();
      await expect(formulaireAvoir).toBeVisible();
      await expect(formulaireAvoir.getByText(TEXTE_AVOIR_PARTIEL)).toHaveCount(0);
      await formulaireAvoir.getByRole('button', { name: 'Annuler', exact: true }).click();

      // Avoir partiel émis sur la facture du deuxième trimestre, puis la liste relue.
      await a.envoyer('post', `/factures/${emises['2025-04-01'].id}/avoirs`, { lignes: [avoirLigne] }, 201);
      await ouvrirFactures(page);
      const texteAnnulation = (ligne: Locator) => ligne.locator('span', { hasText: /^(Annulation totale impossible|Aucun avoir possible)/ });
      await expect(texteAnnulation(await ligneFacture(page, client, emises['2025-04-01'].numero!))).toHaveText(`Annulation totale impossible : 1 avoir(s) partiel(s) déjà émis${SUITE_ECHEANCE}`);
      await expect(texteAnnulation(await ligneFacture(page, client, emises['2025-07-01'].numero!))).toHaveText(`Annulation totale impossible : un règlement a été reçu${SUITE_ECHEANCE}`);
      await expect(texteAnnulation(await ligneFacture(page, client, aZero.numero!))).toHaveText(`Aucun avoir possible : facture à 0,00 €${SUITE_ECHEANCE}`);
      await expect(texteAnnulation(await ligneFacture(page, client, temoin.numero!))).toHaveText('Annulation totale impossible : 1 avoir(s) partiel(s) déjà émis');

      // Annulation de la facture du premier trimestre, après confirmation.
      const ligneT1 = await ligneFacture(page, client, emises['2025-01-01'].numero!);
      const confirmations: string[] = [];
      page.once('dialog', (dialogue) => { confirmations.push(dialogue.message()); void dialogue.accept(); });
      const annulation = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${emises['2025-01-01'].id}/annuler` && r.request().method() === 'POST');
      await ligneT1.getByRole('button', { name: 'Annuler la facture', exact: true }).click();
      const reponseAnnulation = await annulation;
      expect(reponseAnnulation.status(), await reponseAnnulation.text()).toBe(200);
      expect(confirmations).toHaveLength(1);
      expect(confirmations[0]).toContain(`Annuler la facture ${emises['2025-01-01'].numero} ?`);
      const annulee = await reponseAnnulation.json() as { numero: string; avoir: { numero: string } };
      await expect(page.getByText(`Facture ${emises['2025-01-01'].numero} annulée ; avoir ${annulee.avoir.numero} disponible.`, { exact: true })).toBeVisible();
      const ligneAvoir = (await ligneDe(page, client.raisonSociale, annulee.avoir.numero)).filter({ hasText: 'Origine :' });
      await expect(celluleOrigine(ligneAvoir)).toHaveText(/^Contrat récurrent\s*Période couverte : du 01-01-2025 au 31-03-2025$/);
      await expect(celluleOrigine(ligneAvoir).locator('span')).toHaveText('Période couverte : du 01-01-2025 au 31-03-2025');

      // L'échéancier : premier trimestre à refacturer, avec son bouton ; les deux autres restent facturés.
      await ouvrirFiche(page, contrat.id);
      const rangT1 = rangEcheance(page, 'du 01-01-2025 au 31-03-2025');
      await expect(statutEcheance(rangT1)).toHaveText('Annulée, à refacturer');
      await expect(rangT1.getByRole('button', { name: 'Préparer la facture', exact: true })).toBeVisible();
      await expect(celluleMontant(rangT1).locator('span')).toHaveCount(0);
      await expect(statutEcheance(rangEcheance(page, 'du 01-04-2025 au 30-06-2025'))).toHaveText(`Facturée ${emises['2025-04-01'].numero}`);
      await expect(statutEcheance(rangEcheance(page, 'du 01-07-2025 au 30-09-2025'))).toHaveText(`Facturée ${emises['2025-07-01'].numero}`);
      await expect(rangEcheance(page, 'du 01-04-2025 au 30-06-2025').getByRole('button', { name: 'Préparer la facture' })).toHaveCount(0);
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 10 (§ 8.3) ; critère 10 du § 7 ; § 3.4 g et § 3.5 (traçabilité étendue : période de l'échéancier, et non période
  // couverte, N5). La période couverte du brouillon est réduite (02-01-2025 au 30-03-2025) : la liste montre la période
  // couverte, le panneau d'origine l'échéance de l'échéancier (01-01-2025 au 31-03-2025). Depuis QN-1 A (réponse de Nelson du
  // 13-12-2026, lot CR-S1), la période couverte contient les jours facturés de chaque ligne : la ligne facturée court du
  // 02-01-2025 au 30-03-2025, et une seconde ligne, du 01-04-2025, garde le trimestre entier dans l'échéancier (contrat repris
  // par le lot : l'abonnement d'une ligne du 01-01-2025 au 31-12-2025 ne permet plus ce déplacement). Le lien ouvre la fiche. L'avoir total
  // ne montre que le contrat dans le panneau d'origine. Depuis FE-2c-1 (AVO-2, cadrage FE-2c v2, § 2.1 et § 2.6), sa ligne de la
  // liste montre la période couverte recopiée de la facture (02-01-2025 au 30-03-2025), et non l'échéance de l'échéancier.
  // Navigateur au fuseau de Los Angeles : aucune date décalée d'un jour (critère 16).
  test('« Voir l’origine » d’une facture d’échéance montre le contrat récurrent en lien et l’échéance de l’échéancier ; celui de son avoir, le contrat seul', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      const client = await creerClient(`origine K1B3 ${suffixe}`);
      const ligneOrigine = (designation: string, dateDebut: string) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut });
      const contrat = await a.envoyer<Omit<Contrat, 'designation'>>('post', '/contrats-recurrents', {
        clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement trimestriel K1B3 ${suffixe}`, dateDebut: '01-01-2025',
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: '3', preavisMois: 1, regimeConsommateur: false,
        lignes: [ligneOrigine(`Télésurveillance K1B3 ${suffixe}`, '02-01-2025'), ligneOrigine(`Télésurveillance suite K1B3 ${suffixe}`, '01-04-2025')],
      });
      await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '30-03-2025', motif: 'Fin de la première ligne du parcours' });
      await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[1].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de l’abonnement du parcours' });
      const brouillon = await brouillonParApi(a, contrat.id, '2025-01-01');
      expect([brouillon.periodeDebut?.slice(0, 10), brouillon.periodeFin?.slice(0, 10), brouillon.datePrestation?.slice(0, 10)]).toEqual(['2025-01-01', '2025-03-31', '2025-03-30']);
      await a.envoyer('patch', `/factures/${brouillon.id}/brouillon`, { periodeDebut: '02-01-2025', periodeFin: '30-03-2025', datePrestation: '30-03-2025' });
      const emise = await emettreParApi(a, brouillon.id);
      const annulation = await a.envoyer<{ avoir: { numero: string } }>('post', `/factures/${emise.id}/annuler`);

      const page = await connexion('SA', { timezoneId: 'America/Los_Angeles' });
      await ouvrirFactures(page);
      const ligne = await ligneFacture(page, client, emise.numero!);
      await expect(celluleOrigine(ligne).locator('span')).toHaveText('Période couverte : du 02-01-2025 au 30-03-2025');
      const lectureTrace = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${emise.id}/tracabilite`);
      await ligne.getByRole('button', { name: 'Voir l’origine', exact: true }).click();
      expect((await lectureTrace).status()).toBe(200);
      const origine = page.getByRole('region', { name: 'Origine de la facture' });
      await expect(origine.locator('p', { hasText: 'Origine :' })).toHaveText('Origine : Contrat récurrent');
      await expect(origine.locator('p', { hasText: 'Contrat récurrent :' })).toHaveText(`Contrat récurrent : ${contrat.libelle} — échéance du 01-01-2025 au 31-03-2025`);
      const lien = origine.getByRole('link', { name: contrat.libelle, exact: true });
      await expect(lien).toHaveAttribute('href', `/contrats-recurrents/${contrat.id}`);
      await lien.click();
      await expect(page).toHaveURL(new RegExp(`/contrats-recurrents/${contrat.id}$`));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(contrat.libelle);
      await expect(statutEcheance(rangEcheance(page, 'du 01-01-2025 au 31-03-2025'))).toHaveText('Annulée, à refacturer');

      await ouvrirFactures(page);
      const ligneAvoir = (await ligneDe(page, client.raisonSociale, annulation.avoir.numero)).filter({ hasText: 'Origine :' });
      await expect(celluleOrigine(ligneAvoir)).toHaveText(/^Contrat récurrent\s*Période couverte : du 02-01-2025 au 30-03-2025$/);
      await expect(celluleOrigine(ligneAvoir).locator('span')).toHaveText('Période couverte : du 02-01-2025 au 30-03-2025');
      await ligneAvoir.getByRole('button', { name: 'Voir l’origine', exact: true }).click();
      await expect(origine.locator('p', { hasText: 'Origine :' })).toHaveText('Origine : Contrat récurrent');
      await expect(origine.locator('p', { hasText: 'Contrat récurrent :' })).toHaveText(`Contrat récurrent : ${contrat.libelle}`);
      await expect(origine).not.toContainText('échéance du');
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 11 (§ 8.3) ; critère 13 du § 7 ; K-1b Q7 A, sans réponse (avertissement sans blocage). Le contrat de maintenance
  // rattaché à un contrat récurrent, choisi dans « Nouvelle facture », affiche l'avertissement ; un contrat non rattaché du même
  // client ne l'affiche pas (témoin) ; la création du brouillon reste possible.
  test('« Nouvelle facture » sur un contrat de maintenance rattaché à un contrat récurrent avertit sans bloquer la création', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`rattachement K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const rattache = await a.envoyer<{ id: string }>('post', '/contrats-maintenance', { clientId: client.id, titre: `Maintenance rattachée K1B3 ${suffixe}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025' });
    const libre = await a.envoyer<{ id: string }>('post', '/contrats-maintenance', { clientId: client.id, titre: `Maintenance libre K1B3 ${suffixe}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025' });
    await a.envoyer('post', `/contrats-recurrents/${contrat.id}/rattachement`, { contratMaintenanceId: rattache.id, motif: 'Rattachement du parcours K1B3' });

    const page = await connexion('SA');
    await ouvrirFactures(page);
    await page.getByRole('button', { name: /Nouvelle facture/ }).click();
    await expect(page.getByRole('heading', { name: 'Nouveau brouillon' })).toBeVisible();
    await choisirClient(page, client);
    await page.locator('select[name="origine"]').selectOption('CONTRAT');
    const rattachement = page.locator('select[name="contratMaintenanceId"]');
    const avertissement = page.getByRole('status').filter({ hasText: AVERTISSEMENT_Q7 });
    await expect(rattachement.locator(`option[value="${rattache.id}"]`)).toHaveCount(1);
    await rattachement.selectOption(rattache.id);
    await expect(avertissement).toHaveText(AVERTISSEMENT_Q7);
    await rattachement.selectOption(libre.id);
    await expect(avertissement).toHaveCount(0);
    await rattachement.selectOption(rattache.id);
    await expect(avertissement).toHaveText(AVERTISSEMENT_Q7);
    await page.getByRole('textbox', { name: 'Désignation ligne 1' }).fill(`Visite hors échéance K1B3 ${suffixe}`);
    await page.getByRole('textbox', { name: 'Quantité ligne 1' }).fill('1');
    await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('80');
    await page.getByRole('textbox', { name: 'TVA ligne 1' }).fill('20');
    const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures' && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
    const reponse = await creation;
    expect(reponse.status(), await reponse.text()).toBe(201);
    expect(await reponse.json()).toMatchObject({ origine: 'CONTRAT', contratMaintenanceId: rattache.id, statut: 'BROUILLON' });
  });

  // Scénario 12 (§ 8.3) ; critère 14 du § 7 ; choix C13 et § 3.6 a (réglage dans « Contrats récurrents » de « Marges &
  // Commissions », son propre formulaire, qui n'envoie que ce texte) ; K-1b Q2 sans réponse, défaut (c) en base. Aperçu à
  // 1 000,00 € (espace fine des milliers) ; repère inconnu refusé avec le message du serveur, sans écriture ; journal
  // d'administration au libellé du champ. Le texte du début est rétabli.
  test('l’administration règle le texte de la mention de régularisation avec un aperçu à 1 000,00 €, voit un repère inconnu refusé, et le journal nomme le champ', async ({ connexion, request, session }) => {
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      const administrateur = await creerCompte(a, suffixe, 'ad', 'ADMIN');
      const page = await connexion(administrateur);
      const envois: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') envois.push(r.postData() ?? ''); });
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
      const formulaire = page.getByRole('form', { name: 'Mention de régularisation de fin d’année' });
      await expect(formulaire.getByRole('heading', { name: 'Mention de régularisation de fin d’année' })).toBeVisible();
      await expect(page.locator('section').filter({ has: page.getByRole('heading', { name: 'Contrats récurrents', exact: true }) }).getByRole('form', { name: 'Mention de régularisation de fin d’année' })).toBeVisible();
      const texte = formulaire.getByRole('textbox', { name: 'Texte de la mention de régularisation de fin d’année' });
      await expect(texte).toHaveValue(etat.mentionRegularisation);
      await expect(formulaire.getByText('{prix annuel} est remplacé par le prix annuel de la ligne.', { exact: true })).toBeVisible();
      // Aide du réglage, revue par RC-15 de l'expert-comptable : la facture de la dernière échéance de l'année, et le texte figé
      // à l'émission (K-1b-1 : l'émission copie le texte en vigueur ; un changement ne touche pas les factures déjà émises).
      await expect(formulaire.getByText('Ce texte s’imprime sous chaque ligne régularisée de la facture de la dernière échéance de l’année. Faites-le valider par votre cabinet comptable.', { exact: true })).toBeVisible();
      await expect(formulaire.getByText('Le texte en vigueur à l’émission est figé sur la facture ; un changement ne touche pas les factures déjà émises.', { exact: true })).toBeVisible();
      await expect(formulaire.locator(`[id="${await texte.getAttribute('aria-describedby')}"] p`)).toHaveText([
        '{prix annuel} est remplacé par le prix annuel de la ligne.',
        'Ce texte s’imprime sous chaque ligne régularisée de la facture de la dernière échéance de l’année. Faites-le valider par votre cabinet comptable.',
        'Le texte en vigueur à l’émission est figé sur la facture ; un changement ne touche pas les factures déjà émises.',
      ]);
      const apercu = formulaire.locator('[aria-label="Aperçu de la mention de régularisation"]');
      const nouveau = `Ajustement annuel du parcours ${suffixe} ({prix annuel} HT)`;
      await texte.fill(nouveau);
      await expect(apercu.locator('p')).toHaveText([`Aperçu pour un prix annuel de 1${NNBSP}000,00 € :`, `Ajustement annuel du parcours ${suffixe} (1${NNBSP}000,00 € HT)`]);
      const enregistrement = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/parametres' && r.request().method() === 'PUT');
      await formulaire.getByRole('button', { name: 'Enregistrer le texte' }).click();
      expect((await enregistrement).status()).toBe(200);
      expect(envois.map((corps) => JSON.parse(corps))).toEqual([{ mentionRegularisation: nouveau }]);
      await expect(formulaire.getByRole('status')).toHaveText('Texte de la mention de régularisation enregistré.');
      expect((await a.lire<{ mentionRegularisation: string }>('/parametres')).mentionRegularisation).toBe(nouveau);

      // Repère inconnu : refus du serveur affiché tel quel, rien d'écrit.
      await texte.fill(`Ajustement {autre} ${suffixe}`);
      await expect(apercu.locator('p').nth(1)).toHaveText(`Ajustement {autre} ${suffixe}`);
      const refus = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/parametres' && r.request().method() === 'PUT');
      await formulaire.getByRole('button', { name: 'Enregistrer le texte' }).click();
      expect((await refus).status()).toBe(400);
      await expect(formulaire.getByRole('alert')).toHaveText(REFUS_MENTION_REGULARISATION_REPERE);
      expect((await a.lire<{ mentionRegularisation: string }>('/parametres')).mentionRegularisation).toBe(nouveau);

      // Journal d'administration : une entrée de l'administrateur, au libellé du champ, avant et après.
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      const entree = page.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: administrateur.name }).filter({ hasText: 'Mention de régularisation de fin d’année' });
      await expect(entree).toHaveCount(1);
      await expect(entree).toContainText(`Mention de régularisation de fin d’année : ${etat.mentionRegularisation}`);
      await expect(entree).toContainText(`Mention de régularisation de fin d’année : ${nouveau}`);
      await expect(entree).not.toContainText('{autre}');
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 13 (§ 8.3) ; § 3.1 e et risque R6 : une concordance rompue ne se provoque pas par l'interface (les gardes figent le
  // contrat après une facture) ; les tests du serveur couvrent le refus. Réponses simulées : l'échéancier porte un
  // `ecartConcordance`, affiché tel quel en `role="alert"` au-dessus du tableau ; l'aperçu porte l'alerte CONCORDANCE, rangée
  // avec la création, qui désactive le bouton.
  test('un écart de concordance rendu par le serveur s’affiche au-dessus du tableau de l’échéancier et bloque la création dans l’aperçu', async ({ connexion, request, session, creerClient }) => {
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`concordance K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const message = messageConcordance(contrat.designation, '01-01-2025');
    const page = await connexion('SA');
    await page.route(`**/api/contrats-recurrents/${contrat.id}/echeancier`, async (route) => {
      const reponse = await route.fetch();
      await route.fulfill({ response: reponse, json: { ...(await reponse.json() as object), ecartConcordance: message } });
    });
    await page.route(/\/apercu-facture$/, async (route) => {
      const reponse = await route.fetch();
      const corps = await reponse.json() as { alertes: Alerte[] };
      await route.fulfill({ response: reponse, json: { ...corps, alertes: [{ code: 'CONCORDANCE', message }, ...corps.alertes] } });
    });
    await ouvrirFiche(page, contrat.id);
    const section = sectionEcheancier(page);
    const alerte = section.getByRole('alert');
    await expect(alerte).toHaveText(message);
    const ordre = await alerte.evaluate((e, tableau) => e.compareDocumentPosition(tableau as Node) & Node.DOCUMENT_POSITION_FOLLOWING, await section.locator('table').elementHandle());
    expect(ordre, 'l’alerte précède le tableau').toBeTruthy();
    const panneau = await preparer(page, rangEcheance(page, 'du 01-01-2025 au 31-03-2025'));
    await expect(alertesCreation(panneau).locator('li')).toHaveText([message]);
    await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeDisabled();
  });

  // Scénario 14 (§ 8.3) ; comme les specs `*-375` : à 375 px, le panneau d'aperçu, puis celui des mentions, tiennent dans la
  // largeur : bords dans l'écran, aucun contenu plus large que le panneau (le tableau des lignes défile dans son cadre) ; leur
  // ouverture n'élargit ni la page ni la zone principale, qui ne défile pas horizontalement. La largeur de toute la page n'est
  // pas exigée à 375 px sur la fiche du contrat : elle y est déjà de 767 px avant toute ouverture, hors du lot (libellé
  // « Actions » en `sr-only`, positionné en absolu, du tableau « Lignes de prix » de K-1a, qui échappe au cadre de défilement ;
  // écart signalé à Claude Code). Navigateur au fuseau de Los Angeles (critère 16) : périodes et dates préremplies au jour de la
  // société, sans décalage ni ISO (une lecture par `Date` au fuseau du navigateur reculerait d'un jour).
  test('à 375 px, l’aperçu de la facture et les mentions du brouillon tiennent dans la largeur, aux dates exactes quel que soit le fuseau du navigateur', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`mobile K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    await brouillonParApi(a, contrat.id, '2025-01-01');
    const page = await connexion('SA', { viewport: { width: 375, height: 800 }, timezoneId: 'America/Los_Angeles' });
    const largeurs = () => page.evaluate(() => {
      const main = document.querySelector('main')!;
      return { page: document.documentElement.scrollWidth, main: main.scrollWidth - main.clientWidth };
    });
    const tientDansLaLargeur = async (panneau: Locator, quoi: string, avant: { page: number; main: number }) => {
      const cadre = await panneau.evaluate((e) => { const r = e.getBoundingClientRect(); return { gauche: r.left, droite: r.right, deborde: e.scrollWidth - e.clientWidth }; });
      expect(cadre.gauche, `${quoi} : bord gauche dans l’écran`).toBeGreaterThanOrEqual(0);
      expect(cadre.droite, `${quoi} : bord droit dans les 375 px`).toBeLessThanOrEqual(375);
      expect(cadre.deborde, `${quoi} : contenu plus large que le panneau`).toBeLessThanOrEqual(0);
      const apres = await largeurs();
      expect(apres.main, `${quoi} : zone principale élargie`).toBeLessThanOrEqual(0);
      expect(apres.page, `${quoi} : page élargie par l’ouverture du panneau`).toBeLessThanOrEqual(Math.max(375, avant.page));
    };
    await ouvrirFiche(page, contrat.id);
    const avantApercu = await largeurs();
    const panneau = await preparer(page, rangEcheance(page, 'du 01-04-2025 au 30-06-2025'));
    await expect(panneau.getByRole('heading', { level: 3 })).toHaveText('Facture de l’échéance du 01-04-2025 au 30-06-2025');
    await expect(panneau.getByText('Période couverte : du 01-04-2025 au 30-06-2025', { exact: true })).toBeVisible();
    await expect(panneau.getByText('Date de la prestation : 30-06-2025', { exact: true })).toBeVisible();
    await expect(panneau.getByRole('textbox', { name: 'Date de la facture', exact: true })).toHaveValue(dateDuJour());
    await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).scrollIntoViewIfNeeded();
    await tientDansLaLargeur(panneau, 'aperçu', avantApercu);

    await ouvrirFactures(page);
    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    const avantMentions = await largeurs();
    await ligne.getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
    const mentions = panneauMentions(page);
    await expect(mentions.getByText('Période de l’échéancier : du 01-01-2025 au 31-03-2025', { exact: true })).toBeVisible();
    await expect(champMention(mentions, 'Début de la période couverte')).toHaveValue('01-01-2025');
    await expect(champMention(mentions, 'Fin de la période couverte')).toHaveValue('31-03-2025');
    await expect(champMention(mentions, 'Date de la facture')).toHaveValue(dateDuJour());
    await mentions.getByRole('button', { name: 'Enregistrer les mentions' }).scrollIntoViewIfNeeded();
    await tientDansLaLargeur(mentions, 'mentions', avantMentions);
  });

  // Scénario 15 (audit des montants de #829) : aperçu de plusieurs lignes, à deux taux, dont une de quantité 2, comparé au PDF
  // émis. Contrat de maintenance mensuel à terme échu, trois lignes à prix annuel, closes au 31-12-2025 : A, 1 × 1 000,00 € HT
  // par an à 20 % ; B, 2 × 500,00 € HT par an à 20 % ; C, 1 × 120,00 € HT par an à 10 %. Janvier 2025 : 83,33 €, 83,33 € et
  // 10,00 € HT, soit 176,66 € HT. Lectures écartées, chacune possible avec les seules données à une ligne et de quantité 1 des
  // scénarios 1 à 14 :
  //  - « Qté » 2 sur la ligne B (quantité de la ligne du contrat, `quantite` de l'aperçu) : la ligne de facture porte 1 et le
  //    montant de l'échéance (choix C7), comme le PDF ;
  //  - une TVA ligne par ligne (16,67 € + 16,67 € + 1,00 € = 34,34 €), ou un TTC égal à la somme des `totalTtc` des lignes
  //    (100,00 € + 100,00 € + 11,00 € = 211,00 €) : la TVA est arrondie sur la base HT cumulée de chaque taux (règle C-07 du
  //    serveur, totauxPiece : 33,33 € à 20 %, 1,00 € à 10 %, 34,33 €, TTC 210,99 €) ;
  //  - une ventilation par ligne : une ligne par taux, dans l'ordre croissant des taux, comme le PDF.
  test('aperçu de trois lignes à deux taux, dont une de quantité 2 : colonnes, ventilation et totaux du serveur, imprimés tels quels sur le PDF émis', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      const client = await creerClient(`trois lignes K1B3 ${suffixe}`);
      const designations = [`Maintenance A K1B3 ${suffixe}`, `Maintenance B K1B3 ${suffixe}`, `Option C K1B3 ${suffixe}`];
      const contrat = await a.envoyer<{ id: string; lignes: { id: string }[] }>('post', '/contrats-recurrents', {
        clientId: client.id, type: 'MAINTENANCE', libelle: `Maintenance à trois lignes K1B3 ${suffixe}`, dateDebut: '01-01-2025',
        periodiciteFacturationMois: 1, terme: 'ECHU', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
        lignes: [
          { designation: designations[0], nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '1000', periodePrix: 'AN', tauxTva: '20', dateDebut: '01-01-2025' },
          { designation: designations[1], nature: 'PRESTATION', quantite: '2', prixUnitaireHt: '500', periodePrix: 'AN', tauxTva: '20', dateDebut: '01-01-2025' },
          { designation: designations[2], nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '120', periodePrix: 'AN', tauxTva: '10', dateDebut: '01-01-2025' },
        ],
      });
      for (const ligne of contrat.lignes) {
        await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${ligne.id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin du parcours à trois lignes' });
      }
      const page = await connexion('SA');
      await ouvrirFiche(page, contrat.id);
      const rang = rangEcheance(page, 'du 01-01-2025 au 31-01-2025');
      await expect(celluleMontant(rang)).toHaveText('176,66 €');
      const panneau = await preparer(page, rang);
      const lignes = await lignesApercu(panneau);
      expect(lignes).toEqual([
        { designation: `${designations[0]} du 01-01-2025 au 31-01-2025`, dessous: [], colonnes: [QTE, '83,33 €', '20 %', '83,33 €'] },
        { designation: `${designations[1]} (2) du 01-01-2025 au 31-01-2025`, dessous: ['2 × 500,00 € HT par an'], colonnes: [QTE, '83,33 €', '20 %', '83,33 €'] },
        { designation: `${designations[2]} du 01-01-2025 au 31-01-2025`, dessous: [], colonnes: [QTE, '10,00 €', '10 %', '10,00 €'] },
      ]);
      expect(await totauxApercu(panneau)).toEqual([
        'Total HT : 176,66 €', 'TVA 10 % sur 10,00 € : 1,00 €', 'TVA 20 % sur 166,66 € : 33,33 €', 'TVA totale : 34,33 €', 'Total TTC : 210,99 €',
      ]);

      const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponse = await creation;
      expect(reponse.status(), await reponse.text()).toBe(201);
      expect(reponse.request().postDataJSON()).toMatchObject({ totalHtAttendu: 176.66 });
      const brouillon = await reponse.json() as Facture;
      expect([brouillon.totalHt, brouillon.totalTva, brouillon.totalTtc]).toEqual([176.66, 34.33, 210.99]);
      await expect(celluleMontant(rang)).toHaveText(/^176,66 €\s*figé par la facture$/);

      await ouvrirFactures(page);
      const emission = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'));
      expect(emission.status(), await emission.text()).toBe(200);
      const emise = await emission.json() as Facture;
      await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
      const pdf = await textePdf(page, await ligneFacture(page, client, emise.numero!), emise.numero!);
      for (const attendu of ['2 × 500,00 € HT par an', 'Total HT : 176,66 €', 'TVA 10 % sur 10,00 € : 1,00 €', 'TVA 20 % sur 166,66 € : 33,33 €', 'TVA totale : 34,33 €', 'Total TTC : 210,99 €']) {
        expect(pdf, attendu).toContain(attendu);
      }
      // C2 : chaque ligne de l'aperçu est imprimée avec les mêmes colonnes (deux fois 83,33 € à 20 %, une fois 10,00 € à 10 %).
      expect(pdf.split(suiteColonnes(lignes[0].colonnes)).length - 1, 'colonnes des lignes A et B').toBe(2);
      expect(pdf.split(suiteColonnes(lignes[2].colonnes)).length - 1, 'colonnes de la ligne C').toBe(1);
    } finally {
      await retablirEtat(a, etat);
    }
  });

  // Scénario 16 (T1 de l'audit des montants de #829, correctif de `relire()` dans PreparationFactureEcheance.tsx) : l'échéance
  // change pendant que l'aperçu est ouvert (une ligne de 1 × 50,00 € HT par mois ajoutée au contrat par l'API) ; la création
  // envoie le total HT lu (291,00 €), que le serveur refuse (409, message affiché tel quel). « Créer le brouillon » reste alors
  // désactivé sans interruption jusqu'à la fin de la relecture de l'aperçu : la relecture est retenue (interception) le temps de
  // le vérifier, et un observateur du DOM relève chaque changement de l'attribut `disabled` depuis le clic. Lectures écartées :
  //  - bouton actif pendant la relecture, sur l'aperçu périmé (mutant CM9 de l'audit : `chargement` retiré de `disabled`) ;
  //  - bouton réactivé le temps d'un rendu, entre la fin de l'envoi et l'effet qui lance la relecture (code d'avant le
  //    correctif : l'observateur relève alors trois changements au lieu d'un).
  // Après la relecture, l'aperçu montre le nouveau total, le bouton se réactive et la création envoie ce total. Ces montants
  // (base 450,00 €, remise de 3 % : 436,50 € HT, TVA 87,30 €, TTC 523,80 €) sont exacts au centime sous toute lecture de
  // l'arrondi : ils prouvent la relecture, et non une règle de calcul (celles-ci sont aux scénarios 1, 6 et 15).
  test('un refus 409 de la création, l’échéance ayant changé depuis l’aperçu, laisse « Créer le brouillon » désactivé jusqu’à la fin de la relecture, puis la création envoie le nouveau total', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`relecture K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const page = await connexion('SA');
    await ouvrirFiche(page, contrat.id);
    const rang = rangEcheance(page, 'du 01-01-2025 au 31-03-2025');
    const panneau = await preparer(page, rang);
    expect(await totauxApercu(panneau)).toEqual(['Total HT : 291,00 €', 'TVA 20 % sur 291,00 € : 58,20 €', 'TVA totale : 58,20 €', 'Total TTC : 349,20 €']);
    const bouton = panneau.getByRole('button', { name: 'Créer le brouillon', exact: true });
    await expect(bouton).toBeEnabled();

    // L'échéance change, l'aperçu ouvert.
    await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes`, {
      designation: `Option ajoutée K1B3 ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '50', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', motif: 'Ligne ajoutée pendant l’aperçu',
    }, 201);

    // Relecture de l'aperçu retenue jusqu'à la vérification ; observateur des changements de `disabled` posé avant le clic
    // (valeur d'avant chaque changement : null quand le bouton était actif).
    let liberer = () => {};
    const retenue = new Promise<void>((resolve) => { liberer = resolve; });
    let relectures = 0;
    await page.route(/\/apercu-facture$/, async (route) => { relectures += 1; await retenue; await route.continue(); });
    try {
      await bouton.evaluate((b) => {
        const w = window as unknown as { changementsDisabled: (string | null)[]; observateurDisabled: MutationObserver };
        w.changementsDisabled = [];
        w.observateurDisabled = new MutationObserver((releves) => { for (const r of releves) w.changementsDisabled.push(r.oldValue); });
        w.observateurDisabled.observe(b, { attributes: true, attributeFilter: ['disabled'], attributeOldValue: true });
      });
      const estCreation = (r: { url: () => string; request: () => { method: () => string } }) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST';
      const premiere = page.waitForResponse(estCreation);
      const relectureDemandee = page.waitForRequest((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
      await bouton.click();
      const refus = await premiere;
      expect(refus.status(), await refus.text()).toBe(409);
      expect(refus.request().postDataJSON()).toMatchObject({ totalHtAttendu: 291 });
      const message = 'L’échéance a changé depuis l’aperçu (total HT 436,50 € au lieu de 291,00 €) : relisez l’aperçu.';
      expect(await refus.json()).toEqual({ error: message });
      await relectureDemandee;

      // Pendant la relecture : refus affiché, aperçu périmé encore visible, bouton désactivé, et jamais réactivé depuis le clic.
      await expect(panneau.getByRole('alert').filter({ hasText: message })).toHaveText(message);
      await expect(panneau.getByRole('status').filter({ hasText: 'Chargement de l’aperçu…' })).toBeVisible();
      expect(await totauxApercu(panneau)).toEqual(['Total HT : 291,00 €', 'TVA 20 % sur 291,00 € : 58,20 €', 'TVA totale : 58,20 €', 'Total TTC : 349,20 €']);
      await expect(bouton).toBeDisabled();
      const changements = await bouton.evaluate(() => {
        const w = window as unknown as { changementsDisabled: (string | null)[]; observateurDisabled: MutationObserver };
        const restants = w.observateurDisabled.takeRecords().map((r) => r.oldValue);
        w.observateurDisabled.disconnect();
        return [...w.changementsDisabled, ...restants];
      });
      expect(changements, 'un seul changement depuis le clic : actif, puis désactivé').toEqual([null]);
      expect(relectures, 'une relecture de l’aperçu').toBe(1);
      expect(await facturesDuContrat(a, contrat.id), 'refus : aucune facture créée').toEqual([]);

      // Fin de la relecture : nouvel aperçu, bouton réactivé ; la création envoie le nouveau total.
      const relue = page.waitForResponse((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
      liberer();
      expect((await relue).status()).toBe(200);
      await page.unroute(/\/apercu-facture$/);
      await expect(panneau.getByRole('status').filter({ hasText: 'Chargement de l’aperçu…' })).toHaveCount(0);
      expect(await totauxApercu(panneau)).toEqual(['Total HT : 436,50 €', 'TVA 20 % sur 436,50 € : 87,30 €', 'TVA totale : 87,30 €', 'Total TTC : 523,80 €']);
      await expect(celluleMontant(rang)).toHaveText('436,50 €');
      await expect(bouton).toBeEnabled();
      const seconde = page.waitForResponse(estCreation);
      await bouton.click();
      const creee = await seconde;
      expect(creee.status(), await creee.text()).toBe(201);
      expect(creee.request().postDataJSON()).toMatchObject({ totalHtAttendu: 436.5 });
      const brouillon = await creee.json() as Facture;
      expect([brouillon.totalHt, brouillon.totalTva, brouillon.totalTtc]).toEqual([436.5, 87.3, 523.8]);
      await expect(panneau.getByRole('status').filter({ hasText: SUCCES_BROUILLON })).toBeVisible();
      await expect(statutEcheance(rang)).toHaveText('Brouillon');
      const factures = await facturesDuContrat(a, contrat.id);
      expect(factures.map((f) => [f.id, f.statut, f.echeanceDebut?.slice(0, 10)])).toEqual([[brouillon.id, 'BROUILLON', '2025-01-01']]);
    } finally {
      liberer(); // jamais de relecture retenue après le test, même en échec
    }
  });

  // Lot FE-2c-2 (cadrage FE-2c-2 v2, critère 7 ; MC-26 et MC-29, choix par défaut, à confirmer ; « Qf-3:A » de Nelson du
  // 13-12-2026 : B, S ou M sur tout brouillon, facture d'échéance comprise ; RF-1a de l'avis de l'expert-comptable sur #876) :
  // le panneau « En-tête de la facture » d'un brouillon d'échéance ne saisit que la catégorie et la référence ; la période et la
  // date restent dans « Mentions de l’échéance », que le panneau nomme. Les lignes de l'abonnement sont des prestations : la
  // proposition est « Prestation de services ». Lectures écartées : un champ de date dans le panneau ; une date envoyée avec la
  // catégorie (le serveur refuserait l'effacement d'une date d'échéance et journaliserait un champ non changé) ; le choix
  // enregistré sans rappel d'écart ni marque « (choix) » sur la ligne.
  test('brouillon d’échéance : le panneau « En-tête » n’offre aucun champ de date et renvoie à « Mentions de l’échéance » ; la catégorie choisie et la référence s’enregistrent seules, les dates restent celles de l’échéance', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const RAPPEL_ECART = 'La catégorie choisie s’écarte de la proposition d’après les lignes : elle sera retenue à l’émission.';
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`en-tête K1B3 ${suffixe}`);
    const contrat = await abonnementTrimestriel(a, client, suffixe);
    const brouillon = await brouillonParApi(a, contrat.id, '2025-01-01');
    const page = await connexion('SA');
    const patchs: unknown[] = [];
    page.on('request', (r) => { if (r.method() === 'PATCH' && /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname)) patchs.push(r.postDataJSON()); });
    await ouvrirFactures(page);
    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(ligne).toHaveCount(1);
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Période couverte : du 01-01-2025 au 31-03-2025', 'Catégorie d’opération : Prestation de services (proposition)']);
    await signalFeSousOrigine(ligne);

    const bouton = ligne.getByRole('button', { name: 'En-tête de la facture', exact: true });
    await bouton.click();
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    const enTete = page.getByRole('region', { name: 'En-tête de la facture', exact: true });
    await expect(enTete.getByRole('heading', { level: 2 })).toHaveText('En-tête de la facture');
    for (const libelle of ['Début de la période couverte', 'Fin de la période couverte', 'Date de la prestation', 'Date de la facture', 'Échéance de paiement']) {
      await expect(enTete.getByRole('textbox', { name: libelle, exact: true }), libelle).toHaveCount(0);
    }
    await expect(enTete.getByPlaceholder('JJ-MM-AAAA')).toHaveCount(0);
    await expect(enTete.getByRole('textbox')).toHaveCount(1);
    await expect(enTete).toContainText('« Mentions de l’échéance »');
    await expect(enTete.getByText('Proposition d’après les lignes : Prestation de services', { exact: true })).toBeVisible();

    const categorie = enTete.getByRole('combobox', { name: 'Catégorie d’opération', exact: true });
    await categorie.selectOption({ label: 'Livraison de biens et prestation de services' });
    await expect(enTete.getByText(RAPPEL_ECART, { exact: true })).toBeVisible();
    const reference = `BC-K1B3-${suffixe}`;
    await enTete.getByRole('textbox', { name: 'Référence du bon de commande', exact: true }).fill(reference);
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/brouillon` && r.request().method() === 'PATCH');
    await enTete.getByRole('button', { name: 'Enregistrer l’en-tête', exact: true }).click();
    const enregistre = await reponse;
    expect(enregistre.status(), await enregistre.text()).toBe(200);
    expect(patchs, 'catégorie et référence seules').toEqual([{ referenceAchat: reference, categorieOperation: 'M' }]);
    await expect(enTete.getByRole('status')).toHaveText('En-tête enregistré.');
    await expect(enTete.getByRole('alert')).toHaveCount(0);
    await expect(categorie).toHaveValue('M');
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Période couverte : du 01-01-2025 au 31-03-2025', 'Catégorie d’opération : Livraison de biens et prestation de services (choix) — s’écarte de la proposition d’après les lignes']);
    await signalFeSousOrigine(ligne);
    await expect(ligne.getByRole('button', { name: 'Mentions de l’échéance', exact: true })).toBeVisible();

    const [relu] = await facturesDuContrat(a, contrat.id) as (Facture & { categorieOperation: string | null; referenceAchat: string | null })[];
    expect([relu.id, relu.statut, relu.categorieOperation, relu.referenceAchat, relu.periodeDebut?.slice(0, 10), relu.periodeFin?.slice(0, 10), relu.datePrestation?.slice(0, 10)])
      .toEqual([brouillon.id, 'BROUILLON', 'M', reference, '2025-01-01', '2025-03-31', '2025-03-31']);
  });
});
