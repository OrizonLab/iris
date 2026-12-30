import { randomInt } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Sous-lot I-4b-1 : calcul des commissions sur contrats récurrents, en lecture (cadrage d'I-4, version 2, #1080, règles 4 à 10, 12,
// 15 et 16 ; avis de l'expert-comptable sur le cadrage, § 4 et § 5, textes T19, T21, T22 et T25). Réponses de Nelson du
// 30-12-2026 : C-1, « Celles du début, tout l'engagement » (base en développé : lignes en vigueur au début du contrat, sur tout
// l'engagement) ; C-5, « Selon une case du plan » (case de la version, décochée par défaut).
//
// Parcours critique (règle 2 de la méthode : montants, rémunération), dans Chromium, en un test qui crée toutes ses données (préfixe
// TEST, suffixe unique) et ne dépend d'aucun autre fichier :
//  1. Le super administrateur crée par l'écran un plan dont la version règle les abonnements « En développé » à 5 %, la case « La
//     rétractation du client annule la commission » cochée (aide affichée) : la case part dans le corps envoyé et la version la lit
//     « oui ». La version, créée au lendemain par l'écran, est ramenée au jour même en SQL, et le plan attribué ce jour-là à un
//     nouveau commercial (même procédé que plans-commerciaux.spec.ts) : un contrat signé aujourd'hui tombe sous elle.
//  2. Quatre abonnements du commercial, créés par l'API : C1 signé aujourd'hui, engagement de 36 mois, compté ; C2 signé aujourd'hui,
//     sans engagement (T22) ; C3 sans date de signature (T21, listé au seul mois du jour) ; C4 signé aujourd'hui puis rétracté avant
//     son début, case cochée : non compté, listé « rétractation du client, selon le plan » (recommandation 2 de l'avis de
//     l'expert-comptable sur #1134).
//  3. Relevé de l'administration, écran « Commissions », au mois de commission du jour (mois civil : fait générateur « Commande »,
//     sans jour de coupure ; un mois ouvert, qui ne peut être arrêté avant d'être terminé) : « Contrats du mois », tables « Contrats
//     comptés » et « Contrats sans montant », note T25, totaux.
//  4. « Mes commissions » du commercial, sur un téléphone (375 px) : le même relevé, sans débordement horizontal de la page ; tuiles
//     du « Résultat commercial » (commission de la période avec le contrat, chiffre d'affaires sans lui).
//
// Montant (C1 : 3 × 19,90 € + 1 × 45,00 € par mois, périodicité mensuelle, engagement de 36 mois, 5 % en développé) :
//  prix de la période 59,70 + 45,00 = 104,70 € ; base 104,70 × 36 = 3 769,20 € ; commission 5 % × 3 769,20 = 188,46 €, seule
//  commission du mois (aucune affaire) : montant dû 188,46 €.
//  Lectures écartées : quantité ignorée ((19,90 + 45,00) × 36 = 2 336,40 €, 116,82 €) ; une seule ligne (2 149,20 €, 107,46 €) ;
//  engagement compté sur 35 périodes (3 664,50 €, 183,23 €) ou sur une année (1 256,40 €, 62,82 €) ; taux lu comme un pourcentage
//  du montant mensuel (5,24 €) ; contrat hors du montant dû (0,00 €) ; contrat sans engagement ou sans signature compté ; contrat
//  rétracté compté malgré la case (376,92 €).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier se rejoue sur une base conservée. Les
// contrats sont au mois du jour, que nul parcours n'arrête (commissions-ecran.spec.ts) ; aucun n'est signé avant 2001, mois du
// premier arrêté des autres fichiers. Le fait générateur et le jour de coupure, réglages de la société, sont rendus à leur valeur
// d'avant après le parcours. L'écran de l'administration s'ouvre au prochain mois à arrêter et rejoint le mois du jour par
// « Mois suivant », un mois par clic (borné par le mois du jour), comme mes-commissions.spec.ts remonte par « Mois précédent ».

type Compte = { id: string; name: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null };
type Version = { id: string; dateEffet: string; recurrentAbonnementMode: string; recurrentAbonnementValeur: number | null; recurrentLocationMode: string; retractationAnnuleCommission: boolean };
type Etat = { jour: string; reglages: Reglages; plans: { id: string; nom: string; versions: Version[] }[] };
type Prochain = { mois: string; premierJour: string; dernierJour: string; termine: boolean; moisDuJour: string; premier: boolean };
type Contrat = { id: string; libelle: string };
type ReleveApi = {
  commercial: { id: string }; montantCalcule: number; totalContrats: number; montantDu: number;
  contrats: Array<{ contratId: string; commission: number; mode: string; valeur: number; detail: { base: number | null; periodes: number | null; prixPeriode: number } }>;
  contratsSansMontant: Array<{ contratId: string; motif: string; levable: boolean }>;
};

// Textes de l'écran (lib/plansCommerciaux.ts, lib/commissionsContrats.ts), recopiés mot pour mot : case de la carte C-5 et son aide
// (avis de l'expert-comptable sur #1134, R-1134-2), T21 corrigé par le même avis, T22 avec le motif de la rétractation
// (recommandation 2), T25.
const LIBELLE_RETRACTATION = 'La rétractation du client annule la commission';
const AIDE_RETRACTATION = 'À cocher seulement si le plan écrit, remis au commercial et accepté par lui, le prévoit. Décochée, une rétractation vaut résiliation : la commission du contrat reste due.';
const T21_SIGNATURE = 'Commission non calculée : date de signature à saisir. Elle sera comptée après la saisie, dans le mois de commission de la signature s’il est encore ouvert, sinon au premier mois ouvert.';
const T22_RETRACTATION = 'Aucune commission : rétractation du client, selon le plan.';
const T22_SANS_ENGAGEMENT = 'Aucune commission : contrat sans engagement, mode en développé.';
const T25 = 'Une commission de contrat est arrondie au centime, contrat par contrat, puis ajoutée au montant dû du mois.';
const LIGNE_ABONNEMENTS = 'Commissions sur contrats : abonnements (location de matériel en propre comprise)';

const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactement = (texte: string) => new RegExp(`^${echapper(texte)}$`);
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
const fr = (iso: string) => iso.split('-').reverse().join('-');
const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const finDuMois = (cle: string) => new Date(Date.UTC(Number(cle.slice(0, 4)), Number(cle.slice(5, 7)), 0)).toISOString().slice(0, 10);
const premierDuMoisSuivant = (iso: string) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 1)).toISOString().slice(0, 10);
const ecartMois = (a: string, b: string) => (Number(a.slice(0, 4)) - Number(b.slice(0, 4))) * 12 + (Number(a.slice(5, 7)) - Number(b.slice(5, 7)));
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
const valeur = (portee: Locator, libelle: string) => portee.locator('dt').filter({ hasText: exactement(libelle) }).locator('xpath=following-sibling::dd[1]');
const sectionPlan = (page: Page, nom: string) => page.getByRole('region', { name: `Plan ${nom}`, exact: true });
const ligneVersion = (section: Locator, jour: string) => section.locator('li').filter({ hasText: `À partir du ${fr(jour)}` });
const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
// Montant d'un total du relevé (« Montant dû (brut) », « Commissions sur contrats »…) : libellé exact et montant voisin.
const total = (portee: Locator, libelle: string) => portee.locator('span').filter({ hasText: exactement(libelle) }).locator('xpath=following-sibling::span[1]');

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (reponse.status() === 204 ? null : await reponse.json()) as T;
  };
}

// Version ramenée au jour même et attribution du jour : SQL direct sur la base des parcours, pilote PostgreSQL du serveur, mode
// réplica limité à la transaction (une version et une attribution se créent au plus tôt le lendemain par l'API ; même procédé que
// plans-commerciaux.spec.ts).
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<{ rowCount: number | null }>; end(): Promise<void> };
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function enReplica(texte: string, valeurs: unknown[]) {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL session_replication_role = replica');
    const { rowCount } = await pg.query(texte, valeurs);
    expect(rowCount, texte).toBe(1);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  } finally {
    await pg.end();
  }
}

// Rangées d'une table : texte de chaque cellule, espaces ASCII réduites (les espaces insécables du format monétaire restent).
async function rangees(table: Locator) {
  const lignes = table.locator('tr');
  const n = await lignes.count();
  const resultat: string[][] = [];
  for (let i = 0; i < n; i += 1) {
    const cellules = await lignes.nth(i).locator('th, td').allTextContents();
    resultat.push(cellules.map((c) => c.replace(/[ \t\n]+/g, ' ').trim()));
  }
  return resultat;
}

test.describe('Commissions sur contrats, calcul en lecture (sous-lot I-4b-1)', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    const appel = clientApi(request, session.token);
    reglagesInitiaux = (await appel<Etat>('get', '/plans-commerciaux')).reglages;
    await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await clientApi(request, session.token)('put', '/plans-commerciaux/reglages', { faitGenerateur: reglagesInitiaux.faitGenerateur, jourCoupure: reglagesInitiaux.jourCoupure });
    reglagesInitiaux = null;
  });

  test('version de plan à 5 % en développé, case de la rétractation cochée ; abonnement d’un commercial signé au mois du jour : 3 769,20 € de base, 188,46 € de commission, au relevé de l’administration (contrats comptés, sans montant, rétractation selon le plan, T21, T22, T25, totaux) et dans « Mes commissions » du commercial à 375 px', async ({ request, session, connexion, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    const j0 = (await secours<Etat>('get', '/plans-commerciaux')).jour;
    expect(j0, 'jour de la société, celui des parcours').toBe(fr(dateDuJour()));
    const M = j0.slice(0, 7);
    const nom = `TEST Plan contrats calcul ${s}`;

    // 1. Plan créé par l'écran : abonnements « En développé » à 5 %, case de la rétractation cochée, avec son aide.
    const page = await connexion('SA');
    await page.goto('/admin', { waitUntil: 'networkidle' });
    const chargement = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/plans-commerciaux' && r.request().method() === 'GET');
    await page.getByRole('button', { name: 'Plans commerciaux', exact: true }).click();
    expect((await chargement).ok()).toBeTruthy();
    await page.getByRole('button', { name: 'Nouveau plan', exact: true }).click();
    const formulaire = page.getByRole('form', { name: 'Nouveau plan' });
    await formulaire.getByLabel('Nom du plan', { exact: true }).fill(nom);
    const reglages = formulaire.getByRole('group', { name: 'Commissions sur contrats' });
    const caseRetractation = reglages.getByRole('checkbox', { name: LIBELLE_RETRACTATION, exact: true });
    // Décochée par défaut (C-5).
    await expect(caseRetractation).not.toBeChecked();
    await expect(reglages.getByText(AIDE_RETRACTATION, { exact: true })).toBeVisible();
    await liste(reglages, 'Abonnements (location de matériel en propre comprise)').selectOption({ label: 'En développé' });
    await reglages.locator('#plan-recurrentAbonnement-valeur').fill('5');
    await caseRetractation.check();
    const envoi = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/plans-commerciaux' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    const reponse = await envoi;
    expect(reponse.status(), await reponse.text()).toBe(201);
    expect(reponse.request().postDataJSON().version).toMatchObject({
      recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: '5', recurrentLocationMode: 'AUCUNE', recurrentLocationValeur: null, retractationAnnuleCommission: true,
    });
    await expect(page.getByRole('form', { name: 'Nouveau plan' })).toHaveCount(0);
    const plan = (await secours<Etat>('get', '/plans-commerciaux')).plans.find((p) => p.nom === nom)!;
    expect(plan.versions.map(({ dateEffet, recurrentAbonnementMode, recurrentAbonnementValeur, recurrentLocationMode, retractationAnnuleCommission }) => ({ dateEffet: dateEffet.slice(0, 10), recurrentAbonnementMode, recurrentAbonnementValeur, recurrentLocationMode, retractationAnnuleCommission })))
      .toEqual([{ dateEffet: decaler(j0, 1), recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: 5, recurrentLocationMode: 'AUCUNE', retractationAnnuleCommission: true }]);
    const ligne = ligneVersion(sectionPlan(page, nom), decaler(j0, 1));
    await expect(valeur(ligne, LIGNE_ABONNEMENTS)).toHaveText(exactement('En développé : 5 % des paiements prévus'));
    await expect(valeur(ligne, LIBELLE_RETRACTATION)).toHaveText(exactement('oui'));

    // Version au jour même, commercial attribué ce jour-là.
    await enReplica('UPDATE "VersionPlanCommercial" SET "dateEffet" = $2::date WHERE "id" = $1', [plan.versions[0].id, j0]);
    const commercial = await secours<Compte>('post', '/users', { email: `test.i4b1.com.${s}@iris.test`, name: `TEST Commercial contrats calcul ${s}`, role: 'COMMERCIAL' });
    await enReplica(
      'INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") SELECT gen_random_uuid(), $1, $2, $3::date, "createdById" FROM "PlanCommercial" WHERE "id" = $2',
      [commercial.id, plan.id, j0],
    );

    // 2. Quatre abonnements du commercial (début au 1er du mois suivant, lignes datées de ce début).
    const client = await creerClient(`contrats calcul ${s}`, false);
    const debut = premierDuMoisSuivant(j0);
    const ligneContrat = (designation: string, quantite: string, prix: string) => ({
      designation, nature: 'PRESTATION', quantite, prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut),
    });
    const abonnement = (libelle: string, extra: object) => secours<Contrat>('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: fr(debut), periodiciteFacturationMois: 1, terme: 'A_ECHOIR', tauxRemise: null,
      tauxAugmentation: '0', preavisMois: 1, regimeConsommateur: false, commercialId: commercial.id, ...extra,
    });
    const c1 = await abonnement(`TEST Télésurveillance engagée ${s}`, {
      dateSignature: fr(j0), dureeEngagementMois: 36, reconductionTacite: false,
      lignes: [ligneContrat('Détecteur de mouvement', '3', '19,90'), ligneContrat('Télésurveillance', '1', '45')],
    });
    const c2 = await abonnement(`TEST Télésurveillance sans engagement ${s}`, { dateSignature: fr(j0), dureeEngagementMois: null, lignes: [ligneContrat('Télésurveillance', '1', '45')] });
    const c3 = await abonnement(`TEST Télésurveillance à signer ${s}`, { dateSignature: null, dureeEngagementMois: 12, reconductionTacite: false, lignes: [ligneContrat('Télésurveillance', '1', '45')] });
    const c4 = await abonnement(`TEST Télésurveillance rétractée ${s}`, {
      dateSignature: fr(j0), dureeEngagementMois: 36, reconductionTacite: false,
      lignes: [ligneContrat('Détecteur de mouvement', '3', '19,90'), ligneContrat('Télésurveillance', '1', '45')],
    });
    // Rétractation reçue avant le début : effet la veille du début (rien n'est dû).
    await secours('post', `/contrats-recurrents/${c4.id}/resiliation`, {
      initiative: 'CLIENT', nature: 'RETRACTATION', motif: 'TEST rétractation du client', canal: 'LETTRE_RECOMMANDEE', dateDemande: fr(j0), dateEffet: fr(decaler(debut, -1)),
    });

    // Lecture du serveur, que l'écran affiche tel quel (aucun montant calculé à l'écran).
    const mois = await secours<{ commerciaux: ReleveApi[] }>('get', `/commissions?mois=${M}`);
    const releveApi = mois.commerciaux.find((c) => c.commercial.id === commercial.id)!;
    expect(releveApi, 'commercial au relevé du mois du jour').toBeTruthy();
    expect({
      contrats: releveApi.contrats.map((c) => ({ id: c.contratId, mode: c.mode, valeur: c.valeur, base: c.detail.base, periodes: c.detail.periodes, prixPeriode: c.detail.prixPeriode, commission: c.commission })),
      sansMontant: releveApi.contratsSansMontant.map((c) => [c.contratId, c.motif, c.levable]),
      montantCalcule: releveApi.montantCalcule, totalContrats: releveApi.totalContrats, montantDu: releveApi.montantDu,
    }).toEqual({
      contrats: [{ id: c1.id, mode: 'DEVELOPPE', valeur: 5, base: 3769.2, periodes: 36, prixPeriode: 104.7, commission: 188.46 }],
      // Contrats signés par libellé (« rétractée » avant « sans engagement »), puis le contrat sans signature.
      sansMontant: [[c4.id, 'RETRACTATION', false], [c2.id, 'SANS_ENGAGEMENT', false], [c3.id, 'SIGNATURE_A_SAISIR', true]],
      montantCalcule: 0, totalContrats: 188.46, montantDu: 188.46,
    });

    // Rangées attendues des deux tables, communes à l'administration et au commercial (T19 rempli par l'écran ; lignes retenues).
    const contratCellule = (c: Contrat) => `${client.raisonSociale}Abonnement · ${c.libelle}`;
    const attenduComptes = [
      ['Signature', 'Contrat', 'Plan', 'Base', 'Commission'],
      [fr(j0), contratCellule(c1), `${nom}Version du ${fr(j0)}`,
        `Contrat ${c1.libelle}, signé le ${fr(j0)} : 5 % de ${eur('3 769,20')} ; base : ${eur('104,70')} par période de 1 mois × 36 périodes (engagement de 36 mois).`
        + `Lignes en vigueur au début du contrat (${fr(debut)}), au prix de la période affiché sur le contrat : Détecteur de mouvement (quantité 3) : ${eur('59,70')} ; Télésurveillance (quantité 1) : ${eur('45,00')}.`,
        eur('188,46')],
    ];
    const attenduSansMontant = [
      ['Signature', 'Contrat', 'Sans montant'],
      [fr(j0), contratCellule(c4), T22_RETRACTATION],
      [fr(j0), contratCellule(c2), T22_SANS_ENGAGEMENT],
      ['à saisir', contratCellule(c3), T21_SIGNATURE],
    ];
    const verifierReleve = async (portee: Locator) => {
      await expect(portee.getByRole('heading', { level: 4, name: 'Contrats du mois', exact: true })).toBeVisible();
      await expect(portee.getByText('Aucune affaire ce mois-ci.', { exact: true })).toBeVisible();
      expect(await rangees(portee.getByRole('table', { name: 'Contrats comptés', exact: true }))).toEqual(attenduComptes);
      expect(await rangees(portee.getByRole('table', { name: 'Contrats sans montant', exact: true }))).toEqual(attenduSansMontant);
      await expect(portee.getByRole('note').filter({ hasText: exactement(T25) })).toHaveCount(1);
      await expect(total(portee, 'Montant calculé (commission et primes)')).toHaveText(exactement(eur('0,00')));
      await expect(total(portee, 'Commissions sur contrats')).toHaveText(exactement(eur('188,46')));
      await expect(total(portee, 'Montant dû (brut)')).toHaveText(exactement(eur('188,46')));
      // Aucune date technique ni code du serveur à l'écran.
      expect((await portee.textContent()) ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}|DEVELOPPE|SANS_ENGAGEMENT|SIGNATURE_A_SAISIR|RETRACTATION|ABONNEMENT|3769\.2|188\.46/);
    };

    // 3. Relevé de l'administration : de l'ouverture (prochain mois à arrêter) au mois du jour, un mois par clic.
    const prochain = await secours<Prochain>('get', '/commissions/prochain-arrete');
    expect(prochain.moisDuJour, 'mois de commission du jour : mois civil, sans jour de coupure').toBe(M);
    expect(prochain.mois <= M, 'le mois du jour n’est pas arrêté').toBe(true);
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    const bandeau = page.locator('div.rounded-lg.border.bg-gray-50');
    await expect(bandeau).toContainText(`mois de commission ${libelleMois(prochain.mois)}`);
    const suivant = page.getByTitle('Mois suivant');
    for (let i = 0; i < ecartMois(M, prochain.mois); i += 1) await suivant.click();
    await expect(suivant).toBeDisabled();
    await expect(bandeau).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(M)} (du ${fr(`${M}-01`)} au ${fr(finDuMois(M))})`, { timeout: 90_000 });
    const releve = page.locator('details').filter({ has: page.locator('summary', { hasText: commercial.name }) });
    await expect(releve.locator(':scope > summary')).toContainText(`Montant dû : ${eur('188,46')}`);
    await releve.locator(':scope > summary').click();
    await expect(releve).toHaveAttribute('open', '');
    await verifierReleve(releve);

    // 4. « Mes commissions » du commercial, sur un téléphone : même relevé, sans débordement horizontal de la page.
    const pageCommercial = await connexion(commercial, { viewport: { width: 375, height: 812 } });
    await pageCommercial.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    const carte = pageCommercial.getByRole('region', { name: 'Mes commissions' });
    await expect(carte.locator('div.rounded-lg.border.bg-gray-50')).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(M)} (du ${fr(`${M}-01`)} au ${fr(finDuMois(M))})`);
    await expect(carte.getByText('Montant dû à ce jour', { exact: true }).locator('xpath=following-sibling::span')).toHaveText(exactement(eur('188,46')));
    await verifierReleve(carte);
    const commission = carte.getByRole('table', { name: 'Contrats comptés', exact: true }).locator('tbody td').last();
    await commission.scrollIntoViewIfNeeded();
    await expect(commission).toBeVisible();
    expect(await pageCommercial.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'aucun débordement horizontal de la page').toBe(true);
    // Lecture seule : ni case, ni bouton d'arrêté.
    await expect(pageCommercial.getByRole('checkbox')).toHaveCount(0);
    await expect(pageCommercial.getByRole('button', { name: /^Arrêter le mois/ })).toHaveCount(0);
    // Tuiles de la période (règles 15 et 16) : la commission du contrat compte au montant dû, et non au chiffre d'affaires.
    // Écarte : contrat hors de la commission de la période (0,00 €) ; contrat compté au chiffre d'affaires (3 769,20 €).
    const tuile = (libelle: string) => pageCommercial.locator('div.bg-gray-50.rounded-xl', { hasText: libelle }).locator('div.text-2xl');
    await expect(tuile('Commission (période)')).toHaveText(exactement(eur('188,46')));
    await expect(tuile('Chiffre d\'affaires (période)')).toHaveText(exactement(eur('0,00')));
  });
});
