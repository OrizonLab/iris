import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (i), sous-lot I-3a : écran des commissions de l'administration. Cadrage d'I-3, version 2 (#1080, commentaire 8157037985),
// § 3 (écran, points 1 à 7, textes repris mot pour mot et textes rédigés par Claude Code) et § 4 (E2E) : le super administrateur
// marque une prime de suivi, arrête un mois et voit le relevé figé (intitulé, montant dû) ; l'administrateur et le directeur voient
// le relevé sans le bouton ; un refus du serveur s'affiche ; libellés de la perte et de l'affaire après la fin du contrat ; dates
// JJ-MM-AAAA, montants au centime (B6). Règle 10 (Q-I-11, « Oui, telles quelles ») : lecture par le super administrateur,
// l'administrateur et le directeur, arrêté par le super administrateur seul. Règle 9 : intitulé, date du fait générateur de chaque
// ligne, tri par cette date, prime de suivi d'un mois arrêté non modifiable. Réserves de l'expert-comptable : R-1102-4 (a) perte,
// R-1102-4 (b) affaire après la fin du contrat (0,00 € affiché « aucun montant »), R-1104-3 (a) note d'une régularisation
// négative, R-1104-3 (b) commercial parti. Q-I-5 (« CA à la commande, marge sinon ») : affaire signée en chiffre d'affaires,
// affaire sans devis en marge.
// Sous-lot I-3b (même cadrage, § 2) : saisie et annulation motivée des régularisations par le super administrateur au mois ouvert
// qui suit le dernier arrêté, aides du serveur, alertes de la saisie et de l'annulation, refus de l'écran et du serveur ; ni
// saisie ni « Annuler » pour l'administrateur et le directeur, ni au mois arrêté.
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier ne dépend d'aucune donnée d'un autre et
// se rejoue sur une base conservée. Un arrêté ne s'annule pas : chaque parcours arrête (ou tente d'arrêter) le prochain mois à
// arrêter que rend le serveur. Sur une base sans arrêté, ses données sont posées en 01-2001, plus ancien que toute donnée des
// autres fichiers (règle du premier arrêté, R-1102-2) ; ensuite, dans le prochain mois à arrêter (02-2001, 03-2001…), toujours
// terminé. Données en SQL, en mode réplica limité à la transaction (affaires signées ou closes à ces jours passés ; plans et
// attributions datés du 01-01-2000), comme plans-commerciaux.spec.ts ; le réglage du fait générateur (Commande, sans jour de
// coupure) est rendu à sa valeur d'avant après chaque parcours. Les arrêtés de ce fichier portent sur 2001 : ni la date de fin
// d'un contrat ni la prime de suivi d'un mois de 2026 (seules gardes hors du domaine des commissions) n'en sont touchées.

type Compte = { id: string; name: string; email: string };
type Reglages = { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean };
type Prochain = { mois: string; premierJour: string; dernierJour: string; termine: boolean; moisDuJour: string; premier: boolean };
type MoisLu = { mois: string; statut: string; intitule?: string; mention?: string; arrete?: { auteur: string; creeLe: string; methode: string } };
type Cible = { mois: string; premierJour: string; dernierJour: string; premier: boolean };

const INTITULE = 'Relevé de commissions : état préparatoire à la paie, ne vaut pas bulletin de paie';
const METHODE = 'Prorata des affaires positives, réponse de Nelson du 28-12-2026 à R-1096-1';
const TEXTE_PERTE = 'réduit la base du mois, sans part';
const TEXTE_APRES_FIN_CONTRAT = 'Montant indicatif, non compté : fait générateur postérieur à la date de fin du contrat.';
// Textes corrigés par l'avis de l'expert-comptable sur #1110 : R-1110-2 (a) calcul seul et (c) confirmation ; recommandations du
// § 7.2 (base figée dans la confirmation, V-I2b-4 au premier arrêté).
const TEXTE_CALCUL_SEUL = 'Chaque montant indicatif d’une affaire postérieure à la fin du contrat est calculé seul, comme si elle était la seule ajoutée au mois. Plusieurs affaires ajoutées ensemble ne donnent pas la somme de leurs montants : davantage par une tranche supérieure ou une prime d’objectif, moins par une affaire en perte ou une tranche à taux plus bas. Une régularisation qui en couvre plusieurs se calcule ensemble.';
const TEXTE_MONTANT_DU_NEGATIF = 'Montant dû négatif : l’arrêté de ce mois sera refusé tant qu’il le reste.';
// Sous-lot I-4b-1 (cadrage d'I-4 v2, règle 12 ; avis de l'expert-comptable sur I-4, T33) : les contrats signés d'un commercial comptent pour le premier arrêté.
const TEXTE_PREMIER_ARRETE = 'Le premier arrêté part du mois le plus ancien qui a une affaire, un contrat signé d’un commercial ou une prime de suivi marquée, même ancienne ; les mois suivants s’arrêtent ensuite un par un, dans l’ordre. Avant ce premier arrêté, vérifiez les commissions de ces mois déjà versées hors d’Iris : le relevé les compterait à nouveau.';
const NOTE_REGULARISATION_NEGATIVE = 'Régularisation négative : à réserver à la correction d\'une erreur ou à l\'application d\'une clause du contrat de travail ; jamais une sanction (C. trav. L. 1331-2). Iris ne vérifie pas les limites des retenues sur salaire, que la paie applique.';
const REFUS_PRIME_SOI = 'Votre propre prime de suivi se marque par un autre administrateur.';
const REFUS_ARRETE_COMMERCIAL_PARTI = 'Commercial parti, sans commission à venir : annulez la régularisation négative ; la société la poursuit hors d\'Iris, dans les limites des retenues et dans le délai de trois ans (C. trav. L. 3245-1).';
// Sous-lot I-3b (régularisations à l'écran ; cadrage d'I-3, version 2, § 2) : les quatre aides du serveur (AIDES_REGULARISATION :
// R-I2b-1, R-1100-2 b, R-1104-2 option B, R-1106-1 option A), la phrase de R-1104-3 (d) (avis sur #1104, § 3.5), le rappel de la
// prescription (texte rédigé par Claude Code), le refus de l'écran pour un mois d'origine mal saisi et celui du serveur pour un
// mois d'origine ouvert (texte sans format depuis I-3b).
const AIDES = [
  NOTE_REGULARISATION_NEGATIVE,
  'Les avoirs partiels émis avant l\'arrêté sur les factures du chantier et de l\'intervention issue de son devis sont déjà déduits de la base. Une régularisation ne sert que pour un autre cas, par exemple un avoir émis après l\'arrêté.',
  'Indiquez le mois d\'origine quand la régularisation corrige un mois arrêté : la paie et la clôture des comptes la rattachent à cette période.',
  'Une affaire tardive en perte ne se régularise pas : elle reste dans le recalcul de son mois d\'origine et réduit les compléments suivants de ce mois. Une régularisation qui reprendrait le trop-versé serait déduite une seconde fois par ces compléments.',
];
const TEXTE_RETENUE = 'Saisissez au plus ce que la paie peut retenir ce mois ; le reste se saisit les mois suivants.';
const TEXTE_PRESCRIPTION = 'L’action en paiement ou en répétition du salaire se prescrit par trois ans à compter du jour où celui qui l’exerce a connu ou aurait dû connaître les faits lui permettant de l’exercer (C. trav. L. 3245-1).';
const TEXTE_MOIS_ORIGINE_INVALIDE = 'Mois d’origine attendu au format MM-AAAA.';
const REFUS_MOIS_ORIGINE = 'Le mois d\'origine doit être un mois arrêté ou réputé arrêté.';
// Refus du serveur pour un montant qui n'est pas au centime (REFUS_REGULARISATION_MONTANT, I-2b-2a) : l'écran envoie le montant tel
// que saisi, sans l'arrondir (audit des montants de #1112).
const REFUS_MONTANT = 'Montant invalide : un montant non nul, positif ou négatif, au centime.';
const alerteNegatif = (nom: string, cle: string, montant: string) => `Le montant dû de ${nom} pour le mois ${libelleMois(cle)} est négatif à ce jour (\u2212${montant} €) : l'arrêté de ce mois sera refusé s'il le reste.`;
// Depuis I-4b-2a : T26 de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5) ajouté à la confirmation.
const confirmationArrete = (cle: string) => `Arrêter les commissions de ${libelleMois(cle)} ? Le relevé de chaque commercial sera figé. La base de chaque affaire est prise à cet instant : les avoirs et coûts saisis ensuite ne la changent plus. Un arrêté ne s’annule pas : une erreur se corrige ensuite par une régularisation motivée ; une affaire de ce mois connue plus tard est reprise dans un complément calculé pour ce mois. La base de chaque contrat est prise de même ; un contrat signé ce mois et connu plus tard est compté au premier mois ouvert.`;

const libelleMois = (cle: string) => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;
const fr = (iso: string) => iso.split('-').reverse().join('-');
const moisPrecedent = (cle: string) => { const [a, m] = cle.split('-').map(Number); return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7); };
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
// Montant au centime tel que l'affiche fmtEuroCentime (fr-FR) : espace fine insécable des milliers, insécable avant « € ».
const eur = (texte: string) => `${texte.replace(/ /g, '\u202f')}\u00a0€`;
// Montant négatif : signe « - » ou « − » selon la version d'ICU du navigateur.
const eurNegatif = (texte: string) => new RegExp(`[-\u2212]${texte.replace(/ /g, '\u202f')}\u00a0€`);
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const suffixe = () => `${Date.now()}${randomInt(1000, 10000)}`;

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (reponse.status() === 204 ? null : await reponse.json()) as T;
  };
}
type Appel = ReturnType<typeof clientApi>;

// Pilote PostgreSQL du serveur, sur la base des parcours (comme plans-commerciaux.spec.ts et astreintes.spec.ts).
type Lignes = { rows: Array<Record<string, unknown>>; rowCount: number | null };
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<Lignes>; end(): Promise<void> };
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function avecBase<T>(travail: (pg: ClientPg) => Promise<T>): Promise<T> {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    return await travail(pg);
  } finally {
    await pg.end();
  }
}
// Écritures en mode réplica (déclencheurs muets : pièces enregistrées à des jours passés), une ligne par requête, en une transaction.
const enReplica = (requetes: Array<[string, unknown[]]>) => avecBase(async (pg) => {
  await pg.query('BEGIN');
  try {
    await pg.query('SET LOCAL session_replication_role = replica');
    for (const [texte, valeurs] of requetes) expect((await pg.query(texte, valeurs)).rowCount, texte).toBe(1);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  }
});
const lire = (texte: string, valeurs: unknown[] = []) => avecBase(async (pg) => (await pg.query(texte, valeurs)).rows);
const nombreArretes = async () => Number((await lire('SELECT count(*)::int AS n FROM "ArreteCommission"'))[0].n);
// Relevés figés d'un commercial : mois de l'arrêté et montant dû.
const relevesFiges = (commercialId: string) => lire(
  'SELECT a."mois", r."montantDu"::text AS "montantDu" FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE r."commercialId" = $1 ORDER BY a."mois"',
  [commercialId],
);

// Données d'un parcours : client, catégorie et fournisseur à lui, plan à barème plat daté du 01-01-2000 et attribué à chaque
// commercial à cette date, affaires (structure des tests du serveur, server/tests/commissions-ecran.test.mjs).
async function preparer(auteurId: string) {
  const s = suffixe();
  const ref = { clientId: randomUUID(), clientNom: `TEST Client écran commissions ${s}`, categorieId: randomUUID(), fournisseurId: randomUUID() };
  await enReplica([
    ['INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())', [ref.clientId, ref.clientNom]],
    ['INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)', [ref.categorieId, `TEST Catégorie écran commissions ${s}`]],
    ['INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())', [ref.fournisseurId, `TEST Fournisseur écran commissions ${s}`]],
  ]);
  const plan = async (taux: number, primeSuiviAdministratif: string, commerciaux: Compte[]) => {
    const p = { id: randomUUID(), nom: `TEST Plan écran commissions ${suffixe()}` };
    await enReplica([
      ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [p.id, p.nom, auteurId]],
      [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
        VALUES ($1, $2, '2000-01-01'::date, $3::jsonb, '[]'::jsonb, 0, 0, 0, 0, $4::numeric, $5)`, [randomUUID(), p.id, JSON.stringify([{ plafond: null, taux }]), primeSuiviAdministratif, auteurId]],
      ...commerciaux.map((c): [string, unknown[]] => ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2000-01-01\'::date, $4)', [randomUUID(), c.id, p.id, auteurId]]),
    ]);
    return p;
  };
  // Affaire : avec `signeLe`, devis accepté et signé ce jour-là (total HT), converti en chantier (chiffre d'affaires à la
  // commande) ; sans devis, chantier terminé, clos le jour `cloture`, vendu et achat de ce jour (base marge, Q-I-5).
  const affaire = async (o: { commercial: Compte; nom: string; signeLe?: string; totalHt?: string; cloture?: string; vendu?: string; achat?: string }) => {
    const n = suffixe();
    const chantier = { id: randomUUID(), nom: `TEST ${o.nom} ${n}`, numeroDevis: o.signeLe ? `TEST-ECR-${n}` : '' };
    const jour = o.signeLe ?? o.cloture!;
    const requetes: Array<[string, unknown[]]> = [[
      `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5::timestamp, $6::timestamp, $6::date, $7, $8::numeric, false, $9, $5::timestamp, now())`,
      [chantier.id, chantier.nom, ref.clientNom, ref.clientId, `${jour}T00:00:00.000Z`, o.cloture ?? null, o.cloture ? 'TERMINE' : 'EN_COURS', o.vendu ?? o.totalHt ?? '0', o.commercial.id],
    ]];
    if (o.signeLe) {
      const devisId = randomUUID(), dossierId = randomUUID();
      requetes.push(
        [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "createdAt", "updatedAt")
          VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, $8::timestamp, now())`,
        [devisId, dossierId, chantier.numeroDevis, ref.clientId, `TEST Devis écran commissions ${n}`, o.totalHt, o.commercial.id, `${o.signeLe}T08:00:00.000Z`]],
        ['INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, \'TEST Signataire écran\', $4, $5::timestamp, \'Europe/Paris\')',
          [randomUUID(), devisId, auteurId, `empreinte-ecran-${n}`, `${o.signeLe}T09:00:00.000Z`]],
        ['INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, \'CHANTIER\', $4, 1)', [randomUUID(), devisId, dossierId, chantier.id]],
      );
    }
    if (o.achat) {
      requetes.push([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
        VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat écran commissions', $7::numeric, now(), $5)`, [randomUUID(), chantier.id, ref.categorieId, ref.fournisseurId, auteurId, `${o.cloture}T00:00:00.000Z`, o.achat]]);
    }
    await enReplica(requetes);
    return chantier;
  };
  return { plan, affaire };
}

const creerCompte = (appel: Appel, libelle: string, role: string, extra: object = {}) => {
  const s = suffixe();
  return appel<Compte>('post', '/users', { email: `test.commissions.ecran.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra });
};

// Mois arrêtable : fait générateur « Commande », sans jour de coupure ; sur une base sans arrêté, 01-2001 (plus ancien que toute
// donnée des autres fichiers), sinon le prochain mois à arrêter rendu par le serveur, qui doit être terminé.
async function moisArretable(appel: Appel): Promise<Cible> {
  await appel('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
  const p = await appel<Prochain>('get', '/commissions/prochain-arrete');
  if (p.premier && p.mois > '2001-01') return { mois: '2001-01', premierJour: '2001-01-01', dernierJour: '2001-01-31', premier: true };
  expect(p.termine, `prochain mois à arrêter ${p.mois} terminé`).toBe(true);
  return { mois: p.mois, premierJour: p.premierJour, dernierJour: p.dernierJour, premier: p.premier };
}

// Le serveur rend bien la cible comme prochain mois à arrêter, terminé, une fois les données posées (point 2 du § 3 ; B1).
async function verifierProchain(appel: Appel, cible: Cible) {
  expect(await appel<Prochain>('get', '/commissions/prochain-arrete')).toMatchObject({ mois: cible.mois, premierJour: cible.premierJour, dernierJour: cible.dernierJour, termine: true, premier: cible.premier });
}

// Au moins un arrêté : sur une base qui n'en a pas, un mois préparé (un commercial, une affaire) est arrêté par l'API.
async function assurerUnArrete(appel: Appel, auteurId: string) {
  const cible = await moisArretable(appel);
  if (!cible.premier) return;
  const { plan, affaire } = await preparer(auteurId);
  const commercial = await creerCompte(appel, 'Commercial premier arrêté', 'COMMERCIAL');
  await plan(10, '0', [commercial]);
  await affaire({ commercial, nom: 'Affaire du premier arrêté', signeLe: decaler(cible.premierJour, 4), totalHt: '100.00' });
  await verifierProchain(appel, cible);
  await appel('post', '/commissions/arretes', { mois: cible.mois });
}

const releveDe = (page: Page, compte: Compte): Locator => page.locator('details').filter({ has: page.locator('summary', { hasText: compte.name }) });
const bandeau = (page: Page) => page.locator('div.rounded-lg.border.bg-gray-50');
// Relevé déplié : les éléments d'un <details> fermé sont masqués, et une absence (case, bouton) ne se prouve qu'une fois ouvert.
// Son propre résumé seulement (:scope > summary) : depuis I-3b, le relevé du super administrateur au mois ouvert contient un second
// <details>, « Saisir une régularisation ».
async function ouvrir(releve: Locator) {
  if ((await releve.getAttribute('open')) === null) await releve.locator(':scope > summary').click();
  await expect(releve).toHaveAttribute('open', '');
}
const messageArrete = (page: Page) => page.getByRole('status').filter({ hasText: /^Commissions de \d{2}-\d{4} arrêtées\.$/ });
const instantSociete = (iso: string) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Paris' })
  .format(new Date(iso)).replace(/(\d{2})\/(\d{2})\/(\d{4})/, '$1-$2-$3');

test.describe('Commissions (I-3a, I-3b) : écran de l’administration', () => {
  let reglagesInitiaux: Reglages | null = null;
  test.beforeEach(async ({ request, session }) => {
    reglagesInitiaux = (await clientApi(request, session.token)<{ reglages: Reglages }>('get', '/plans-commerciaux')).reglages;
  });
  test.afterEach(async ({ request, session }) => {
    if (!reglagesInitiaux) return;
    await clientApi(request, session.token)('put', '/plans-commerciaux/reglages', reglagesInitiaux);
    reglagesInitiaux = null;
  });

  // Montants (barème plat de 10 %, prime de suivi de 45,50 €), lus tels que le serveur les rend (M12), au centime (B6) :
  //  - K : A1, devis de 1 234,50 € HT signé (chiffre d'affaires) ; A2, chantier clos sans devis, vendu 1 000,00 €, achat
  //    1 500,00 € (marge −500,00 €, perte). Commission = 10 % × (1 234,50 − 500,00) = 73,45 €, toute à A1 (seule base positive,
  //    R-1096-1) ; prime cochée : montant dû 118,95 €. Lectures écartées : perte ignorée (123,45 € puis 168,95 €), prime non
  //    comptée (73,45 €), montant arrondi à l'euro (« 119 € », fmtEuro).
  //  - K2, contrat terminé le 15e jour du mois : B1, 2 000,04 € signé le 10e jour, compté (200,004 €, montant dû 200,00 €) ; B2,
  //    500,03 € signé le 20e jour, après la fin : montant indicatif arrondi(250,007) − arrondi(200,004) = 250,01 − 200,00 =
  //    50,01 €, lu du serveur (lectures écartées : B2 compté, 250,01 € dû ; à l'euro, « 50 € » ; la différence exacte 50,003,
  //    affichée 50,00 €) ; B3, clos le 25e jour en perte (vendu 100,00 €, achat 300,00 €) : 180,004 − 200,004 = −20,00 €, plancher
  //    à zéro, « aucun montant » (lecture écartée : « −20,00 € » affiché, ou la perte comptée, 180,00 € dû).
  test('le super administrateur ouvre « Commissions » par le menu, voit le prochain mois à arrêter, marque la prime de suivi, arrête le mois après confirmation et lit le relevé figé (intitulé, montants au centime, dates JJ-MM-AAAA) ; perte et affaires après la fin du contrat libellées', async ({ request, session, connexion }) => {
    test.setTimeout(120_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    const cible = await moisArretable(appel);
    const { plan, affaire } = await preparer(moi.id);
    const K = await creerCompte(appel, 'Commercial principal', 'COMMERCIAL');
    const K2 = await creerCompte(appel, 'Commercial parti', 'COMMERCIAL');
    const lePlan = await plan(10, '45.50', [K, K2]);
    const j = (n: number) => decaler(cible.premierJour, n);
    const A1 = await affaire({ commercial: K, nom: 'Affaire signée', signeLe: j(9), totalHt: '1234.50' });
    const A2 = await affaire({ commercial: K, nom: 'Affaire en perte', cloture: j(14), vendu: '1000.00', achat: '1500.00' });
    await enReplica([['UPDATE "User" SET "dateFinContrat" = $2::date WHERE "id" = $1', [K2.id, j(14)]]]);
    const B1 = await affaire({ commercial: K2, nom: 'Avant la fin', signeLe: j(9), totalHt: '2000.04' });
    const B2 = await affaire({ commercial: K2, nom: 'Après la fin', signeLe: j(19), totalHt: '500.03' });
    const B3 = await affaire({ commercial: K2, nom: 'Perte après la fin', cloture: j(24), vendu: '100.00', achat: '300.00' });
    await verifierProchain(appel, cible);
    const arretesAvant = await nombreArretes();

    const page = await connexion('SA');
    await page.goto('/', { waitUntil: 'networkidle' });
    // Point 1 du § 3 : page séparée, au menu de l'administration (Pilotage › Commissions).
    await page.locator('#menu-principal').getByRole('group', { name: 'Pilotage' }).getByRole('link', { name: 'Commissions', exact: true }).click();
    await expect(page).toHaveURL(/\/commissions$/);
    await expect(page.getByRole('heading', { name: 'Commissions', level: 1 })).toBeVisible();

    // Point 2 : à l'arrivée, le prochain mois à arrêter, MM-AAAA, avec ses bornes JJ-MM-AAAA ; point 3 : mention indicative.
    const bornes = `(du ${fr(cible.premierJour)} au ${fr(cible.dernierJour)})`;
    await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(cible.mois)} ${bornes}`);
    const ouvert = await appel<MoisLu>('get', `/commissions?mois=${cible.mois}`);
    expect(ouvert.statut).toBe('OUVERT');
    await expect(bandeau(page)).toContainText(ouvert.mention!);
    await expect(bandeau(page)).toContainText('Fait générateur : Commande ; jour de coupure : aucun (mois civil).');
    // Point 6 : texte du premier arrêté (N-5) sur une base sans arrêté seulement.
    await expect(page.getByRole('note').filter({ hasText: TEXTE_PREMIER_ARRETE })).toHaveCount(cible.premier ? 1 : 0);
    const bouton = page.getByRole('button', { name: `Arrêter le mois ${libelleMois(cible.mois)}`, exact: true });
    await expect(bouton).toBeVisible();

    // Relevé de K au mois ouvert : affaires triées par date du fait générateur (règle 9, B4), perte libellée (R-1102-4 a).
    const releveK = releveDe(page, K);
    await expect(releveK.locator(':scope > summary')).toContainText(`Montant dû : ${eur('73,45')}`);
    await ouvrir(releveK);
    const lignesK = releveK.locator('table').first().locator('tbody tr');
    await expect(lignesK).toHaveCount(2);
    await expect(lignesK.nth(0)).toContainText(A1.nom);
    await expect(lignesK.nth(0)).toContainText(fr(j(9)));
    await expect(lignesK.nth(0)).toContainText(`Devis ${A1.numeroDevis}`);
    await expect(lignesK.nth(0)).toContainText(`${lePlan.nom}Version du 01-01-2000`);
    await expect(lignesK.nth(0)).toContainText(`Chiffre d’affaires · Barème standard`);
    await expect(lignesK.nth(0).locator('td').nth(3)).toHaveText(eur('1 234,50'));
    await expect(lignesK.nth(0).locator('td').nth(5)).toHaveText(eur('73,45'));
    await expect(lignesK.nth(1)).toContainText(A2.nom);
    await expect(lignesK.nth(1)).toContainText(fr(j(14)));
    await expect(lignesK.nth(1).locator('td').nth(3)).toHaveText(eur('1 000,00'));
    await expect(lignesK.nth(1).locator('td').nth(4)).toContainText(eurNegatif('500,00'));
    await expect(lignesK.nth(1).locator('td').nth(4)).toContainText('Marge · Barème standard');
    await expect(lignesK.nth(1).locator('td').nth(5)).toHaveText(TEXTE_PERTE);
    await releveK.getByRole('button', { name: /Fait générateur/ }).click();
    await expect(lignesK.nth(0)).toContainText(A2.nom);
    await expect(lignesK.nth(1)).toContainText(A1.nom);

    // Relevé de K2 : date de fin, affaire comptée, affaires après la fin du contrat (R-1102-4 b), « aucun montant » pour zéro.
    const releveK2 = releveDe(page, K2);
    await expect(releveK2.locator(':scope > summary')).toContainText(`Montant dû : ${eur('200,00')}`);
    await ouvrir(releveK2);
    await expect(releveK2.getByText(`Date de fin appliquée aux commissions : ${fr(j(14))}.`, { exact: true })).toBeVisible();
    const compteesK2 = releveK2.locator('table').nth(0).locator('tbody tr');
    await expect(compteesK2).toHaveCount(1);
    await expect(compteesK2.first()).toContainText(B1.nom);
    await expect(compteesK2.first().locator('td').nth(5)).toHaveText(eur('200,00'));
    const sansMontantK2 = releveK2.locator('table').nth(1).locator('tbody tr');
    await expect(sansMontantK2).toHaveCount(2);
    await expect(sansMontantK2.nth(0)).toContainText(B2.nom);
    await expect(sansMontantK2.nth(0)).toContainText(fr(j(19)));
    await expect(sansMontantK2.nth(0).locator('td').nth(4)).toHaveText(`${TEXTE_APRES_FIN_CONTRAT}${eur('50,01')}`);
    await expect(sansMontantK2.nth(1)).toContainText(B3.nom);
    await expect(sansMontantK2.nth(1)).toContainText(fr(j(24)));
    await expect(sansMontantK2.nth(1).locator('td').nth(4)).toHaveText(`${TEXTE_APRES_FIN_CONTRAT}aucun montant`);
    await expect(releveK2.getByRole('note').filter({ hasText: TEXTE_CALCUL_SEUL })).toHaveText(TEXTE_CALCUL_SEUL);

    // Point 5 : prime de suivi cochée au mois ouvert (B2) ; le montant dû relu du serveur passe à 118,95 €.
    const caseK = releveK.getByRole('checkbox', { name: `Marquer le suivi administratif de ${libelleMois(cible.mois)}` });
    await expect(caseK).not.toBeChecked();
    // Case contrôlée : elle reste décochée jusqu'à la relecture du relevé, après la réponse du serveur (d'où click et non check).
    await caseK.click();
    await expect(caseK).toBeChecked();
    await expect(releveK.locator(':scope > summary')).toContainText(`Montant dû : ${eur('118,95')}`);
    await expect(releveK.getByText(`Suivi administratif marqué : oui ; prime : ${eur('45,50')}`)).toBeVisible();
    expect(await lire('SELECT "periode", "suiviAdministratif" FROM "PrimeMensuelleCommercial" WHERE "commercialId" = $1', [K.id])).toEqual([{ periode: cible.mois, suiviAdministratif: true }]);
    expect(await nombreArretes()).toBe(arretesAvant);

    // Point 6 : arrêt après la confirmation, texte mot pour mot (texte rédigé par Claude Code, § 3).
    let confirmation = '';
    page.once('dialog', async (dialogue) => { confirmation = dialogue.message(); await dialogue.accept(); });
    await bouton.click();
    await expect(messageArrete(page)).toHaveText(`Commissions de ${libelleMois(cible.mois)} arrêtées.`);
    expect(confirmation).toBe(confirmationArrete(cible.mois));

    // Relevé figé (point 3, règle 9) : intitulé, bornes, auteur, instant JJ-MM-AAAA dans le fuseau de la société, méthode.
    const fige = await appel<MoisLu>('get', `/commissions?mois=${cible.mois}`);
    expect(fige).toMatchObject({ statut: 'ARRETE', intitule: INTITULE, arrete: { auteur: moi.name, methode: METHODE } });
    const instant = instantSociete(fige.arrete!.creeLe);
    expect(instant).toMatch(new RegExp(`^${echapper(dateDuJour())} \\d{2}:\\d{2}:\\d{2}$`));
    await expect(bandeau(page)).toContainText(`Mois arrêté : mois de commission ${libelleMois(cible.mois)} ${bornes}`);
    await expect(bandeau(page)).toContainText(INTITULE);
    await expect(bandeau(page)).toContainText(`Arrêté par ${moi.name} le ${instant} ; méthode de répartition : ${METHODE}.`);
    await expect(bandeau(page)).not.toContainText('Mois ouvert');
    await expect(page.getByRole('button', { name: /^Arrêter le mois/ })).toHaveCount(0);
    await expect(releveK.locator(':scope > summary')).toContainText(`Montant dû : ${eur('118,95')}`);
    await expect(releveK2.locator(':scope > summary')).toContainText(`Montant dû : ${eur('200,00')}`);
    // Prime de suivi d'un mois arrêté non modifiable (règle 9) : plus de case.
    await ouvrir(releveK);
    await ouvrir(releveK2);
    await expect(releveK.getByRole('checkbox')).toHaveCount(0);
    await expect(releveK2.getByRole('checkbox')).toHaveCount(0);
    await expect(releveK.getByText(`Suivi administratif marqué : oui ; prime : ${eur('45,50')}`)).toBeVisible();
    await expect(releveK.getByText(`Montant dû (brut)${eur('118,95')}`)).toBeVisible();
    await expect(releveK.locator('table').first().locator('tbody tr').filter({ hasText: A2.nom }).locator('td').nth(5)).toHaveText(TEXTE_PERTE);
    await expect(releveK2.locator('table').nth(1).locator('tbody tr').filter({ hasText: B3.nom }).locator('td').nth(4)).toHaveText(`${TEXTE_APRES_FIN_CONTRAT}aucun montant`);
    await expect(releveK2.locator('table').nth(1).locator('tbody tr').filter({ hasText: B2.nom }).locator('td').nth(4)).toHaveText(`${TEXTE_APRES_FIN_CONTRAT}${eur('50,01')}`);

    // État de la base : un arrêté de plus, relevés figés de K et K2 au montant dû affiché.
    expect(await nombreArretes()).toBe(arretesAvant + 1);
    expect(await relevesFiges(K.id)).toEqual([{ mois: cible.mois, montantDu: '118.95' }]);
    expect(await relevesFiges(K2.id)).toEqual([{ mois: cible.mois, montantDu: '200.00' }]);

    // Le prochain mois à arrêter devient le suivant ; le bouton y mène.
    const suivant = await appel<Prochain>('get', '/commissions/prochain-arrete');
    expect(suivant).toMatchObject({ premierJour: decaler(cible.dernierJour, 1), premier: false });
    await page.getByRole('button', { name: `Prochain mois à arrêter (${libelleMois(suivant.mois)})`, exact: true }).click();
    await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(suivant.mois)} (du ${fr(suivant.premierJour)} au ${fr(suivant.dernierJour)})`);
    await expect(page.getByRole('note').filter({ hasText: TEXTE_PREMIER_ARRETE })).toHaveCount(0);
  });

  // Règle 10 et point 6 : l'administrateur et le directeur lisent les relevés (mois ouvert et mois arrêté) sans bouton d'arrêt ;
  // point 5 : la case de la prime de suivi leur est ouverte au mois ouvert, et le refus « à soi-même » du serveur s'affiche tel
  // quel pour un administrateur aussi commercial (choix B5 du cadrage d'I-2a, refus REFUS_PRIME_SOI).
  // Montant : K', devis de 845,60 € HT à 10 % : 84,56 € (lecture écartée : arrondi à l'euro, « 85 € »).
  // Sous-lot I-3b (cadrage d'I-3, version 2, § 2 : saisie et annulation par le super administrateur ; règle 10) : R1, + 7,77 €,
  // saisie au mois cible avant son arrêté, figée sur le relevé de K' (montant dû figé 84,56 + 7,77 = 92,33 € ; lecture écartée : la
  // régularisation non comptée, 84,56 €) ; R2, + 12,34 €, au mois ouvert qui suit (montant dû 12,34 €). L'administrateur et le
  // directeur lisent les deux, sans « Annuler » ni formulaire « Saisir une régularisation » ; le super administrateur, témoin, a
  // les deux au mois ouvert, et aucun au mois arrêté. Le parcours commence par un arrêté (sur une base sans arrêté) : une
  // régularisation ne se saisit qu'après le premier.
  test('l’administrateur et le directeur lisent le relevé et ses régularisations au mois ouvert et au mois arrêté, sans le bouton d’arrêt, sans « Annuler » ni saisie ; le super administrateur n’a ni l’un ni l’autre au mois arrêté ; le refus de marquer sa propre prime de suivi s’affiche tel quel', async ({ request, session, connexion }) => {
    test.setTimeout(120_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    await assurerUnArrete(appel, moi.id);
    const cible = await moisArretable(appel);
    expect(cible.premier).toBe(false);
    const { plan, affaire } = await preparer(moi.id);
    const K = await creerCompte(appel, 'Commercial lecture', 'COMMERCIAL');
    const adminCommercial = await creerCompte(appel, 'Administrateur aussi commercial', 'ADMIN', { estCommercial: true });
    await plan(10, '0', [K, adminCommercial]);
    await affaire({ commercial: K, nom: 'Affaire lue', signeLe: decaler(cible.premierJour, 4), totalHt: '845.60' });
    await verifierProchain(appel, cible);
    const motifR1 = `TEST régularisation figée ${suffixe()}`;
    await appel('post', '/commissions/regularisations', { commercialId: K.id, montant: '7.77', motif: motifR1, jour: dateDuJour() });
    await appel('post', '/commissions/arretes', { mois: cible.mois });
    expect(await relevesFiges(K.id)).toEqual([{ mois: cible.mois, montantDu: '92.33' }]);
    const ouvert = await appel<Prochain>('get', '/commissions/prochain-arrete');
    expect(ouvert).toMatchObject({ premierJour: decaler(cible.dernierJour, 1), termine: true, premier: false });
    const motifR2 = `TEST régularisation du mois ouvert ${suffixe()}`;
    await appel('post', '/commissions/regularisations', { commercialId: K.id, montant: '12.34', motif: motifR2, jour: dateDuJour() });
    const administrateur = await creerCompte(appel, 'Administrateur', 'ADMIN');
    const directeur = await creerCompte(appel, 'Directeur', 'DIRECTEUR');

    for (const compte of [administrateur, directeur]) {
      const page = await connexion(compte);
      await page.goto('/', { waitUntil: 'networkidle' });
      await page.locator('#menu-principal').getByRole('group', { name: 'Pilotage' }).getByRole('link', { name: 'Commissions', exact: true }).click();
      await expect(page).toHaveURL(/\/commissions$/);
      // Prochain mois à arrêter, terminé : ni bouton d'arrêt ni annonce de la date d'arrêt, réservés au super administrateur.
      await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(ouvert.mois)} (du ${fr(ouvert.premierJour)} au ${fr(ouvert.dernierJour)})`);
      await expect(page.getByRole('button', { name: /^Arrêter le mois/ })).toHaveCount(0);
      await expect(page.getByText(/pourra être arrêté le lendemain/)).toHaveCount(0);
      await expect(page.getByRole('note').filter({ hasText: TEXTE_PREMIER_ARRETE })).toHaveCount(0);
      const releveOuvert = releveDe(page, K);
      await expect(releveOuvert.locator(':scope > summary')).toContainText(`Montant dû : ${eur('12,34')}`);
      await ouvrir(releveOuvert);
      await expect(releveOuvert.getByRole('checkbox', { name: `Marquer le suivi administratif de ${libelleMois(ouvert.mois)}` })).toBeEnabled();
      await expect(releveOuvert.locator('li').filter({ hasText: motifR2 })).toContainText(`${eur('12,34')} le ${dateDuJour()} : ${motifR2}`);
      await expect(releveOuvert.getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(0);
      await expect(releveOuvert.getByText('Saisir une régularisation')).toHaveCount(0);
      await expect(releveOuvert.getByRole('button', { name: 'Enregistrer la régularisation' })).toHaveCount(0);

      // Mois arrêté : relevé figé lu, sans bouton ni case.
      await page.getByTitle('Mois précédent').click();
      await expect(bandeau(page)).toContainText(`Mois arrêté : mois de commission ${libelleMois(cible.mois)} (du ${fr(cible.premierJour)} au ${fr(cible.dernierJour)})`);
      await expect(bandeau(page)).toContainText(INTITULE);
      await expect(bandeau(page)).toContainText(`Arrêté par ${moi.name} le ${dateDuJour()} `);
      const releveFige = releveDe(page, K);
      await expect(releveFige.locator(':scope > summary')).toContainText(`Montant dû : ${eur('92,33')}`);
      await ouvrir(releveFige);
      await expect(releveFige.locator('table').first().locator('tbody tr').first().locator('td').nth(5)).toHaveText(eur('84,56'));
      await expect(releveFige.getByRole('checkbox')).toHaveCount(0);
      await expect(releveFige.locator('li').filter({ hasText: motifR1 })).toContainText(`${eur('7,77')} le ${dateDuJour()} : ${motifR1}`);
      await expect(releveFige.getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(0);
      await expect(releveFige.getByText('Saisir une régularisation')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Arrêter le mois/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: `Prochain mois à arrêter (${libelleMois(ouvert.mois)})`, exact: true })).toBeVisible();
      await page.close();
    }

    // Super administrateur, témoin : « Annuler » et la saisie au mois ouvert qui suit le dernier arrêté ; ni l'un ni l'autre au mois
    // arrêté (régularisation figée).
    const pageSa = await connexion('SA');
    await pageSa.goto('/commissions', { waitUntil: 'networkidle' });
    await expect(bandeau(pageSa)).toContainText(`mois de commission ${libelleMois(ouvert.mois)}`);
    const releveSaOuvert = releveDe(pageSa, K);
    await ouvrir(releveSaOuvert);
    await expect(releveSaOuvert.locator('li').filter({ hasText: motifR2 }).getByRole('button', { name: 'Annuler', exact: true })).toBeVisible();
    await expect(releveSaOuvert.locator('details').locator(':scope > summary')).toHaveText('Saisir une régularisation');
    await pageSa.getByTitle('Mois précédent').click();
    await expect(bandeau(pageSa)).toContainText(`Mois arrêté : mois de commission ${libelleMois(cible.mois)}`);
    const releveSaFige = releveDe(pageSa, K);
    await ouvrir(releveSaFige);
    await expect(releveSaFige.locator('li').filter({ hasText: motifR1 })).toBeVisible();
    await expect(releveSaFige.getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(0);
    await expect(releveSaFige.getByText('Saisir une régularisation')).toHaveCount(0);
    await pageSa.close();

    // Refus « à soi-même » : l'administrateur aussi commercial ne marque pas sa propre prime ; rien n'est écrit.
    const journalAvant = Number((await lire('SELECT count(*)::int AS n FROM "JournalAdministration"'))[0].n);
    const page = await connexion(adminCommercial);
    await page.goto('/commissions', { waitUntil: 'networkidle' });
    await expect(bandeau(page)).toContainText(`mois de commission ${libelleMois(ouvert.mois)}`);
    const sien = releveDe(page, adminCommercial);
    await ouvrir(sien);
    const caseSienne = sien.getByRole('checkbox', { name: `Marquer le suivi administratif de ${libelleMois(ouvert.mois)}` });
    await caseSienne.click();
    await expect(sien.getByRole('alert')).toHaveText(REFUS_PRIME_SOI);
    await expect(caseSienne).not.toBeChecked();
    expect(await lire('SELECT "periode" FROM "PrimeMensuelleCommercial" WHERE "commercialId" = $1', [adminCommercial.id])).toEqual([]);
    expect(Number((await lire('SELECT count(*)::int AS n FROM "JournalAdministration"'))[0].n)).toBe(journalAvant);
  });

  // Point 6 : refus du serveur affiché tel quel, ici le montant dû négatif d'un commercial parti, avec le texte de R-1104-3 (b).
  // Montants : K3, devis de 1 000,00 € HT à 10 % (100,00 €) et régularisation de −312,40 € : montant dû −212,40 €, excédent
  // 212,40 € (lectures écartées : régularisation ignorée, aucun refus ; commission ignorée, excédent 312,40 €). La régularisation
  // est annulée en fin de parcours, même en cas d'échec : un montant dû négatif laissé au mois ouvert bloquerait les arrêtés
  // des passages suivants sur une base conservée.
  test('le refus de l’arrêté par le serveur (montant dû négatif d’un commercial parti) s’affiche tel quel, l’alerte et la note de la régularisation négative au relevé, et aucun arrêté n’est écrit', async ({ request, session, connexion }) => {
    test.setTimeout(120_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    await assurerUnArrete(appel, moi.id);
    const ouvert = await appel<Prochain>('get', '/commissions/prochain-arrete');
    expect(ouvert).toMatchObject({ termine: true, premier: false });
    const { plan, affaire } = await preparer(moi.id);
    const K3 = await creerCompte(appel, 'Commercial parti régularisé', 'COMMERCIAL');
    await plan(10, '0', [K3]);
    await affaire({ commercial: K3, nom: 'Affaire régularisée', signeLe: decaler(ouvert.premierJour, 4), totalHt: '1000.00' });
    await enReplica([['UPDATE "User" SET "actif" = false WHERE "id" = $1', [K3.id]]]);
    const motif = `TEST trop-perçu à reprendre ${suffixe()}`;
    const saisie = await appel<{ regularisation: { id: string }; alerte: string | null }>('post', '/commissions/regularisations', { commercialId: K3.id, montant: '-312.40', motif, jour: dateDuJour() });
    expect(saisie.alerte).toBe(`Le montant dû de ${K3.name} pour le mois ${libelleMois(ouvert.mois)} est négatif à ce jour (\u2212212,40 €) : l'arrêté de ce mois sera refusé s'il le reste.`);
    try {
      const arretesAvant = await nombreArretes();
      const page = await connexion('SA');
      await page.goto('/commissions', { waitUntil: 'networkidle' });
      await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(ouvert.mois)}`);
      const releve = releveDe(page, K3);
      await expect(releve.locator(':scope > summary')).toContainText(`${K3.name} (inactif)`);
      await expect(releve.locator(':scope > summary')).toContainText(eurNegatif('212,40'));
      await ouvrir(releve);
      await expect(releve.getByRole('alert')).toHaveText(TEXTE_MONTANT_DU_NEGATIF);
      await expect(releve.locator('li').filter({ hasText: motif })).toContainText(new RegExp(`[-\u2212]312,40\u00a0€ le ${echapper(dateDuJour())} : ${echapper(motif)}`));
      await expect(releve.getByRole('note').filter({ hasText: NOTE_REGULARISATION_NEGATIVE })).toHaveText(NOTE_REGULARISATION_NEGATIVE);
      // Totaux du relevé lus tels que le serveur les rend (M12, aucun total calculé à l'écran ; audit des montants de #1110) : montant
      // calculé 100,00 €, régularisations −312,40 €, montant dû −212,40 € (lecture écartée : un montant dû recomposé à l'écran sans
      // les régularisations, 100,00 €).
      await expect(releve.getByText(`Montant calculé (commission et primes)${eur('100,00')}`, { exact: true })).toBeVisible();
      await expect(releve.getByText(new RegExp(`^Régularisations[-\u2212]312,40\u00a0€$`))).toBeVisible();
      await expect(releve.getByText(new RegExp(`^Montant dû \\(brut\\)[-\u2212]212,40\u00a0€$`))).toBeVisible();

      let confirmation = '';
      page.once('dialog', async (dialogue) => { confirmation = dialogue.message(); await dialogue.accept(); });
      await page.getByRole('button', { name: `Arrêter le mois ${libelleMois(ouvert.mois)}`, exact: true }).click();
      const refus = `L'arrêté est refusé : le montant dû serait négatif pour ${K3.name} (excédent de 212,40 €). Annulez la régularisation négative et saisissez-la en plusieurs fois, sur ce mois et les suivants. ${REFUS_ARRETE_COMMERCIAL_PARTI}`;
      await expect(page.locator('p[role="alert"]').filter({ hasText: 'L\'arrêté est refusé' })).toHaveText(refus);
      expect(confirmation).toBe(confirmationArrete(ouvert.mois));
      await expect(messageArrete(page)).toHaveCount(0);
      await expect(bandeau(page)).toContainText('Mois ouvert (montants indicatifs)');
      await expect(page.getByRole('button', { name: `Arrêter le mois ${libelleMois(ouvert.mois)}`, exact: true })).toBeVisible();
      expect(await nombreArretes()).toBe(arretesAvant);
      expect(await relevesFiges(K3.id)).toEqual([]);
      expect(await appel<Prochain>('get', '/commissions/prochain-arrete')).toEqual(ouvert);
    } finally {
      await appel('post', `/commissions/regularisations/${saisie.regularisation.id}/annulation`, { motif: 'TEST fin du parcours de l’écran des commissions' });
    }
  });

  // Sous-lot I-3b : régularisations à l'écran (cadrage d'I-3, version 2, #1080, commentaire 8157037985, § 2 : « Liste, saisie et
  // annulation motivée (super administrateur) ; les quatre aides […] et la phrase de R-1104-3 (d) ; l'alerte à la saisie, et aussi à
  // l'annulation d'une régularisation positive qui rend le montant dû négatif (R-1104-3 c, ajout serveur) ; refus du serveur au
  // format MM-AAAA »). Au mois ouvert qui suit le dernier arrêté (le parcours en assure un sur une base qui n'en a pas). Montants,
  // lus du serveur (M12) : K4, devis de 1 000,00 € HT à 10 % → 100,00 €.
  //  - N1, − 312,40 € : montant dû − 212,40 €, alerte « (−212,40 €) » (lectures écartées : régularisation ignorée, 100,00 € ;
  //    commission ignorée, − 312,40 €) ; note R-I2b-1. Annulée avec un motif : 100,00 €, aucune alerte (négative annulée), ligne
  //    grisée « Annulée par … », note toujours affichée (l'annulée reste au relevé, N5 de la cohérence de #1110).
  //  - P, + 150,00 €, mois d'origine du dernier arrêté (MM-AAAA) : 250,00 € ; N2, − 200,00 € : 50,00 €, sans alerte ; P annulée :
  //    100,00 − 200,00 = − 100,00 €, alerte « (−100,00 €) » (lecture écartée : l'alerte calculée avant l'annulation, 50,00 €).
  //  - Mois d'origine « AAAA-MM » : refusé par l'écran, sans appel ; mois d'origine ouvert (MM-AAAA) : refus du serveur tel quel,
  //    rien d'écrit.
  // Toute régularisation encore active de K4 est annulée en fin de parcours, même en cas d'échec : un montant dû négatif laissé au
  // mois ouvert bloquerait les arrêtés des passages suivants sur une base conservée.
  test('le super administrateur, au mois ouvert après un arrêté, lit les quatre aides et les deux phrases, saisit une régularisation négative (alerte, montant dû relu, note), l’annule avec un motif, saisit une positive puis l’annule (alerte) ; mois d’origine mal saisi refusé par l’écran sans appel ; mois d’origine ouvert refusé par le serveur, tel quel', async ({ request, session, connexion }) => {
    test.setTimeout(120_000);
    await horsDuPassageDeMinuit();
    const appel = clientApi(request, session.token);
    const moi = session.user as { id: string; name: string };
    await assurerUnArrete(appel, moi.id);
    const ouvert = await appel<Prochain>('get', '/commissions/prochain-arrete');
    expect(ouvert).toMatchObject({ termine: true, premier: false });
    const moisArrete = moisPrecedent(ouvert.mois);
    const { plan, affaire } = await preparer(moi.id);
    const K4 = await creerCompte(appel, 'Commercial régularisé à l’écran', 'COMMERCIAL');
    await plan(10, '0', [K4]);
    const A4 = await affaire({ commercial: K4, nom: 'Affaire régularisable', signeLe: decaler(ouvert.premierJour, 4), totalHt: '1000.00' });
    const regularisationsDeK4 = () => lire(
      'SELECT "montant"::text AS "montant", "motif", "chantierId", "moisOrigine", "annuleeLe" IS NOT NULL AS "annulee", "motifAnnulation" FROM "RegularisationCommission" WHERE "commercialId" = $1 ORDER BY "creeLe"',
      [K4.id],
    );
    const s = suffixe();
    const motifs = { N1: `TEST trop-perçu ${s}`, annulationN1: `TEST saisie en trop ${s}`, P: `TEST prime oubliée ${s}`, N2: `TEST avoir après l’arrêté ${s}`, annulationP: `TEST prime déjà versée ${s}` };
    const page = await connexion('SA');
    const ecritures: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname.startsWith('/api/commissions/regularisations')) ecritures.push(new URL(r.url()).pathname); });
    try {
      await page.goto('/commissions', { waitUntil: 'networkidle' });
      await expect(bandeau(page)).toContainText(`Mois ouvert (montants indicatifs) : mois de commission ${libelleMois(ouvert.mois)}`);
      const releve = releveDe(page, K4);
      const resume = releve.locator(':scope > summary');
      await expect(resume).toContainText(`Montant dû : ${eur('100,00')}`);
      await ouvrir(releve);
      await expect(releve.getByText('Aucune régularisation ce mois-ci.', { exact: true })).toBeVisible();

      // Formulaire replié, puis déplié : les quatre aides du serveur, la phrase de la retenue et la prescription, dans l'ordre.
      const formulaire = releve.locator('details');
      await expect(formulaire.locator(':scope > summary')).toHaveText('Saisir une régularisation');
      await ouvrir(formulaire);
      await expect(formulaire.getByRole('note').locator('p')).toHaveText([...AIDES, TEXTE_RETENUE, TEXTE_PRESCRIPTION]);
      const montant = formulaire.getByLabel(/^Montant/);
      const jour = formulaire.getByLabel(/^Date de la régularisation/);
      const motif = formulaire.getByLabel(/^Motif/);
      const chantier = formulaire.getByLabel(/^Chantier/);
      const moisOrigine = formulaire.getByLabel(/^Mois d’origine/);
      const enregistrer = formulaire.getByRole('button', { name: 'Enregistrer la régularisation', exact: true });
      await expect(jour).toHaveValue(dateDuJour());
      await expect(chantier.locator('option')).toHaveText(['Aucun', A4.nom]);
      const alerteServeur = releve.locator('p[role="alert"]').filter({ hasText: 'Le montant dû de' });
      const refus = releve.locator('p[role="alert"].text-red-600');
      const message = releve.getByRole('status');
      const ligne = (texte: string) => releve.locator('li').filter({ hasText: texte });
      const note = releve.locator('p[role="note"]').filter({ hasText: NOTE_REGULARISATION_NEGATIVE });

      // N1 : négative qui rend le montant dû négatif.
      await montant.fill('-312,40');
      await motif.fill(motifs.N1);
      await chantier.selectOption(A4.id);
      await enregistrer.click();
      await expect(message).toHaveText('Régularisation enregistrée.');
      await expect(alerteServeur).toHaveText(alerteNegatif(K4.name, ouvert.mois, '212,40'));
      await expect(resume).toContainText(eurNegatif('212,40'));
      await expect(releve.locator('p[role="alert"]').filter({ hasText: TEXTE_MONTANT_DU_NEGATIF })).toBeVisible();
      await expect(ligne(motifs.N1)).toContainText(new RegExp(`^[-\u2212]312,40\u00a0€ le ${echapper(dateDuJour())} : ${echapper(motifs.N1)} ; chantier ${echapper(A4.nom)} ; saisie par ${echapper(moi.name)} le ${echapper(dateDuJour())} \\d{2}:\\d{2}:\\d{2}`));
      await expect(note).toHaveText(NOTE_REGULARISATION_NEGATIVE);
      await expect(montant).toHaveValue('');
      expect(await regularisationsDeK4()).toEqual([{ montant: '-312.40', motif: motifs.N1, chantierId: A4.id, moisOrigine: null, annulee: false, motifAnnulation: null }]);

      // Annulation de N1 avec un motif : aucune alerte (négative annulée), ligne grisée et « Annulée par … », note gardée.
      await ligne(motifs.N1).getByRole('button', { name: 'Annuler', exact: true }).click();
      await ligne(motifs.N1).getByLabel(/^Motif de l’annulation/).fill(motifs.annulationN1);
      await ligne(motifs.N1).getByRole('button', { name: 'Confirmer l’annulation', exact: true }).click();
      await expect(message).toHaveText('Régularisation annulée.');
      await expect(ligne(motifs.N1)).toContainText(new RegExp(`Annulée par ${echapper(moi.name)} le ${echapper(dateDuJour())} \\d{2}:\\d{2}:\\d{2} : ${echapper(motifs.annulationN1)}`));
      await expect(ligne(motifs.N1)).toHaveClass(/text-gray-400/);
      await expect(ligne(motifs.N1)).toContainText(new RegExp(`^[-\u2212]312,40\u00a0€ \\(annulée, non comptée\\) le `));
      await expect(ligne(motifs.N1).getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(0);
      await expect(alerteServeur).toHaveCount(0);
      await expect(resume).toContainText(`Montant dû : ${eur('100,00')}`);
      await expect(releve.locator('p[role="alert"]').filter({ hasText: TEXTE_MONTANT_DU_NEGATIF })).toHaveCount(0);
      await expect(note).toHaveText(NOTE_REGULARISATION_NEGATIVE);
      expect((await regularisationsDeK4()).map((r) => [r.motif, r.annulee, r.motifAnnulation])).toEqual([[motifs.N1, true, motifs.annulationN1]]);

      // Mois d'origine mal saisi : refus de l'écran, sans appel au serveur.
      await ouvrir(formulaire);
      const appelsAvant = ecritures.length;
      await montant.fill('10,00');
      await motif.fill(`TEST mois mal saisi ${s}`);
      await moisOrigine.fill(moisArrete);
      await enregistrer.click();
      await expect(refus).toHaveText(TEXTE_MOIS_ORIGINE_INVALIDE);
      expect(ecritures.length).toBe(appelsAvant);
      // Mois d'origine ouvert (au bon format) : refus du serveur, affiché tel quel ; rien d'écrit.
      await moisOrigine.fill(libelleMois(ouvert.mois));
      await enregistrer.click();
      await expect(refus).toHaveText(REFUS_MOIS_ORIGINE);
      expect(ecritures.length).toBe(appelsAvant + 1);
      expect(await regularisationsDeK4()).toHaveLength(1);
      // Montant au millième : envoyé tel que saisi, refusé par le serveur et affiché tel quel ; rien d'écrit. Écarte : un montant
      // arrondi par l'écran avant l'envoi (10,005 → 10,00 ou 10,01, enregistré sans que la saisie soit au centime).
      await moisOrigine.fill('');
      await montant.fill('10,005');
      await enregistrer.click();
      await expect(refus).toHaveText(REFUS_MONTANT);
      expect(ecritures.length).toBe(appelsAvant + 2);
      expect(await regularisationsDeK4()).toHaveLength(1);

      // P, positive, mois d'origine du dernier arrêté ; N2, négative qui laisse le montant dû positif : sans alerte.
      await montant.fill('150,00');
      await motif.fill(motifs.P);
      await moisOrigine.fill(libelleMois(moisArrete));
      await enregistrer.click();
      await expect(message).toHaveText('Régularisation enregistrée.');
      await expect(refus).toHaveCount(0);
      await expect(alerteServeur).toHaveCount(0);
      await expect(resume).toContainText(`Montant dû : ${eur('250,00')}`);
      await expect(ligne(motifs.P)).toContainText(`${eur('150,00')} le ${dateDuJour()} : ${motifs.P} (mois d’origine ${libelleMois(moisArrete)})`);
      await montant.fill('-200,00');
      await motif.fill(motifs.N2);
      await enregistrer.click();
      await expect(ligne(motifs.N2)).toBeVisible();
      await expect(resume).toContainText(`Montant dû : ${eur('50,00')}`);
      await expect(alerteServeur).toHaveCount(0);

      // Annulation de P : le montant dû devient négatif, l'alerte du serveur s'affiche.
      await ligne(motifs.P).getByRole('button', { name: 'Annuler', exact: true }).click();
      await ligne(motifs.P).getByLabel(/^Motif de l’annulation/).fill(motifs.annulationP);
      await ligne(motifs.P).getByRole('button', { name: 'Confirmer l’annulation', exact: true }).click();
      await expect(message).toHaveText('Régularisation annulée.');
      await expect(alerteServeur).toHaveText(alerteNegatif(K4.name, ouvert.mois, '100,00'));
      await expect(resume).toContainText(eurNegatif('100,00'));
      expect((await regularisationsDeK4()).map((r) => [r.montant, r.moisOrigine, r.annulee])).toEqual([['-312.40', null, true], ['150.00', moisArrete, true], ['-200.00', null, false]]);
    } finally {
      const { regularisations } = await appel<{ regularisations: { id: string; annulation: unknown; figee: boolean }[] }>('get', `/commissions/regularisations?commercialId=${K4.id}`);
      for (const r of regularisations.filter((g) => !g.annulation && !g.figee)) {
        await appel('post', `/commissions/regularisations/${r.id}/annulation`, { motif: 'TEST fin du parcours des régularisations' });
      }
    }
  });
});
