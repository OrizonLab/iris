import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot J-2b : écrans des astreintes et remplacement en cours de période (cadrage de Claude Code, écrans E1 à E7, règles S1 à S3,
// critères métier observables 1 à 8). Décisions de Nelson du 26-12-2026 (cadrage #1065) : Q-J-1 « Iris montre qui est
// d'astreinte et quand, et propose le roulement. Ni relevé ni montant. » ; Q-J-6 « Un seul » ; Q-J-2 « Une semaine » (d'une
// relève à la suivante, au jour et à l'heure réglés) ; Q-J-3 « Iris propose, vous validez » ; réponse du 26-12-2026 (20:44:12 UTC)
// à la carte « Remplacer un technicien d'astreinte en cours de semaine : que garde le tableau ? » : « Couper la période au
// remplacement » (« le premier technicien garde sa part, le remplaçant prend la suite. Le tableau dit qui a vraiment été
// d'astreinte. »). Choix du contrôle de cohérence repris par le code : la proposition reprend après le technicien de la dernière
// astreinte qui n'est pas née d'un remplacement ; seule la dernière astreinte du tableau, proposée, se supprime (N2 de #1073) ;
// texte du refus « relève absente » à la troisième personne (N5 de #1073).
//
// Parcours critique (droits et périmètres du tableau, publication vers les techniciens et le partage public), dans Chromium. Il
// ne dépend d'aucun autre fichier : le tableau des astreintes est vidé au départ et à la fin par une écriture directe en mode
// réplica (déclencheurs coupés : une astreinte publiée ne se supprime pas par l'API), comme location-facture-financeur.spec.ts ;
// le module, la relève et la liste du roulement sont mis à l'état de l'installation au départ (désactivé, aucune, vide), puis
// rétablis. Le serveur lit l'heure réelle (début de la proposition, astreinte en cours ou finie) : l'horloge du navigateur n'est
// pas figée, et les jours attendus sont calculés depuis le jour de la société. La relève est réglée trois jours après celui-ci,
// à 08:00 : l'astreinte en cours a commencé il y a quatre jours et finit dans trois, et aucune relève ne tombe pendant le parcours,
// qui ne chevauche pas minuit (horsDuPassageDeMinuit). Notations : J0 le jour de la société, Jn le jour J0 + n.
// Étapes :
//  1. le super administrateur active le module dans Administration → Modules (base relue) ;
//  2. l'assistante technique (encadrement du planning, compte non super administrateur) voit le bandeau vide au planning, ouvre
//     « Gérer les astreintes », compose la liste du roulement (ajout, monter, descendre, retrait, enregistrement) ; sans relève, la
//     proposition est refusée avec le texte de N5 et rien n'est écrit ;
//  3. le super administrateur règle la relève dans Administration → Calendrier (jour sans heure refusé par l'écran sans envoi) ;
//  4. l'assistante propose une semaine (astreinte en cours), la publie, puis la coupe au remplacement (jour impossible refusé par
//     l'écran, instant hors de la période refusé par le serveur, rien d'écrit ; puis deux lignes) ; elle propose deux semaines (la
//     première va au technicien qui suit le titulaire, et non la remplaçante) ; seule la dernière proposée se supprime ; elle
//     publie et propose encore une semaine ;
//  5. au planning, le bandeau de la semaine et la mention « d’astreinte » dans la fenêtre d'affectation (jours, et non heures ;
//     « d’astreinte, proposée » pour une astreinte seulement proposée) ;
//  6. sur téléphone (375 px), le technicien relié à la fiche de la remplaçante ne voit que ses astreintes publiées, au bandeau et
//     sur « Mes astreintes », en lecture, sans la liste du roulement (J0 un dimanche, la coupure tombe dans la semaine suivante,
//     où passe son planning) ;
//  7. le partage public montre les astreintes publiées de la semaine, jamais une proposition ;
//  8. le journal d'administration dit le remplacement en français ;
//  9. le super administrateur désactive le module : rien n'est supprimé, le technicien ne voit plus ni le bandeau ni la page.

// Textes du serveur (server/src/domaines/astreintes/metier.ts) et de l'écran (client/src/lib/astreintes.ts), recopiés : un
// changement de texte se voit ici.
const REFUS_RELEVE_ABSENTE = 'La relève des astreintes n’est pas réglée : l’administration règle son jour et son heure (Administration → Calendrier) ; Iris ne propose aucun roulement sans elle.';
const REFUS_REMPLACEMENT_INSTANT = 'Le jour et l’heure du remplacement tombent pendant l’astreinte, après son début et avant sa fin. Avant son début, changez simplement son technicien.';
const RELEVE_NON_REGLEE = 'Relève non réglée : l’administration règle son jour et son heure dans Administration → Calendrier. Iris ne propose aucun roulement sans elle.';
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

type Astreinte = { id: string; debut: string; fin: string; publiee: boolean; remplacement: boolean; intervenant: { id: string; nom: string } };
type Fiche = { id: string; nom: string };
type Ligne = { du: string; au: string; nom: string; remplacement: boolean; etat: string };

// Pilote PostgreSQL du serveur : le client n'en dépend pas (même procédé que location-facture-financeur.spec.ts).
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<{ rowCount: number | null }>; end(): Promise<void> };
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function viderTableau() {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL session_replication_role = replica');
    await pg.query('DELETE FROM "Astreinte"');
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  } finally {
    await pg.end();
  }
}

// Jours civils de la société, au format AAAA-MM-JJ, et leur écriture JJ-MM-AAAA.
function jourSociete(fuseau: string, instant = new Date()) {
  const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const v = (type: string) => parties.find((p) => p.type === type)!.value;
  return `${v('year')}-${v('month')}-${v('day')}`;
}
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
const fr = (iso: string) => iso.split('-').reverse().join('-');
const rangJour = (iso: string) => { const j = new Date(`${iso}T00:00:00.000Z`).getUTCDay(); return j === 0 ? 7 : j; };
const lundiDe = (iso: string) => decaler(iso, 1 - rangJour(iso));
// Instant lu en base, écrit JJ-MM-AAAA HH:MM dans le fuseau de la société.
function dateHeure(fuseau: string, instant: string) {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
  const v = (type: string) => parties.find((p) => p.type === type)!.value;
  return `${v('day')}-${v('month')}-${v('year')} ${v('hour')}:${v('minute')}`;
}

const tableau = (page: Page) => page.getByRole('region', { name: 'Tableau des astreintes' });
const lignes = (page: Page) => tableau(page).locator('tbody tr');
// Lignes du tableau, dans l'ordre (du début le plus tôt au plus tard) : du, au, technicien (« (remplacement) » à la suite du nom
// pour la part du remplaçant), état.
async function verifierLignes(page: Page, attendu: Ligne[]) {
  const rangs = lignes(page);
  await expect(rangs).toHaveCount(attendu.length);
  for (const [i, l] of attendu.entries()) {
    const cases = rangs.nth(i).locator('td');
    await expect(cases.nth(0), `ligne ${i + 1} : du`).toHaveText(l.du);
    await expect(cases.nth(1), `ligne ${i + 1} : au`).toHaveText(l.au);
    await expect(cases.nth(2), `ligne ${i + 1} : technicien`).toHaveText(l.remplacement ? `${l.nom}(remplacement)` : l.nom);
    await expect(cases.nth(3), `ligne ${i + 1} : état`).toHaveText(l.etat);
  }
}
// Les champs de la page sont dans leur libellé : leur nom accessible comprend leur valeur (« Semaines à proposer 4 »), d'où leur
// recherche par le libellé puis l'élément.
// Message de l'écran, rendu comme un statut ou une alerte.
const message = (portee: Page | Locator, texte: string) => portee.getByText(texte, { exact: true });

test('astreintes : le super administrateur active le module et règle la relève ; l’encadrement compose le roulement, propose, publie et coupe une astreinte en cours au remplacement (deux lignes, journal) ; seule la dernière proposée se supprime ; bandeau du planning et mention « d’astreinte » ; le technicien ne voit que ses astreintes publiées, en lecture ; le partage public ne montre jamais une proposition ; module désactivé sans rien supprimer', async ({ connexion, request, session, browser }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const origine = {
    parametres: await envoyer<{ releveAstreinteJour: number | null; releveAstreinteHeure: string | null }>('get', '/parametres'),
    modules: await envoyer<{ astreintesActivesGlobal: boolean }>('get', '/modules'),
    roulement: await envoyer<{ intervenants: Fiche[] }>('get', '/astreintes/roulement'),
    partage: await envoyer<{ published: boolean; active: boolean }>('get', '/planning/share'),
  };
  expect('releveAstreinteJour' in origine.parametres && typeof origine.modules.astreintesActivesGlobal === 'boolean', 'GET /api/parametres et /api/modules rendent la relève et le module').toBe(true);
  const { fuseauHoraire } = await envoyer<{ fuseauHoraire?: string | null }>('get', '/company');
  const fuseau = fuseauHoraire || 'Europe/Paris';
  const J0 = jourSociete(fuseau);
  const J = (n: number) => decaler(J0, n);
  // Relève : le jour de la semaine de J3, à 08:00.
  const releve = ((rangJour(J0) + 2) % 7) + 1;
  expect(rangJour(J(3))).toBe(releve);
  const P0 = { du: `${fr(J(-4))} 08:00`, au: `${fr(J(3))} 08:00` };
  const coupure = `${fr(J(1))} 19:30`;
  // La coupure (J1) tombe dans la semaine de J0 (du lundi au dimanche), sauf quand J0 est un dimanche : J1 est alors le lundi de
  // la semaine suivante, et la part de la remplaçante, de la coupure à J3, n'en chevauche pas la semaine de J0.
  const coupureDansLaSemaine = rangJour(J0) <= 6;
  const lundiJ1 = lundiDe(J(1));
  const P1 = { du: P0.au, au: `${fr(J(10))} 08:00` };
  const P2 = { du: P1.au, au: `${fr(J(17))} 08:00` };
  const lireTableau = async () => (await envoyer<Astreinte[]>('get', `/astreintes?start=${J(-14)}&end=${J(30)}`))
    .map((a) => ({ du: dateHeure(fuseau, a.debut), au: dateHeure(fuseau, a.fin), nom: a.intervenant.nom, publiee: a.publiee, remplacement: a.remplacement }));
  const lireRoulement = async () => (await envoyer<{ intervenants: Fiche[] }>('get', '/astreintes/roulement')).intervenants.map((f) => f.id);
  const contextes: BrowserContext[] = [];
  try {
    await viderTableau();
    await envoyer('put', '/modules', { astreintesActives: false });
    await envoyer('put', '/parametres', { releveAstreinte: null });
    await envoyer('put', '/astreintes/roulement', { intervenantIds: [] });
    const fiche = (prenom: string) => envoyer<Fiche>('post', '/intervenants', { nom: `${prenom} J2b ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
    const A = await fiche('Alice');
    const B = await fiche('Bruno');
    const C = await fiche('Chloé');
    const D = await fiche('Damien');
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `j2b.assistante.${suffixe}@iris.test`, name: `Assistante J2b ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const technicien = await envoyer<{ id: string }>('post', '/users', { email: `j2b.technicien.${suffixe}@iris.test`, name: `Technicien J2b ${suffixe}`, role: 'TECHNICIEN' });
    await envoyer('put', `/intervenants/${C.id}/compte`, { userId: technicien.id });

    // --- 1. Module activé dans Administration → Modules (E4). ---
    const pageSA = await connexion('SA');
    await pageSA.goto('/admin', { waitUntil: 'networkidle' });
    await pageSA.getByRole('button', { name: 'Modules', exact: true }).click();
    const activer = pageSA.getByRole('button', { name: 'Activer les astreintes', exact: true });
    const blocModule = pageSA.locator('div.card', { has: activer }).last();
    await expect(blocModule).toContainText('État actuel : Désactivé (visible du super administrateur uniquement)');
    await expect(blocModule.getByRole('button', { name: 'Désactiver les astreintes', exact: true })).toBeDisabled();
    const reglageModule = pageSA.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/modules');
    await activer.click();
    expect((await reglageModule).status()).toBe(200);
    expect((await reglageModule).request().postDataJSON()).toEqual({ astreintesActives: true });
    await expect(message(blocModule, 'Module Astreintes activé : le tableau des astreintes apparaît au planning.')).toHaveAttribute('role', 'status');
    await expect(blocModule).toContainText('État actuel : Activé (visible par tous les comptes)');
    expect((await envoyer<{ astreintesActivesGlobal: boolean }>('get', '/modules')).astreintesActivesGlobal).toBe(true);

    // --- 2. L'encadrement du planning : bandeau vide, liste du roulement, proposition refusée sans relève (S3). ---
    const pageAT = await connexion(assistante);
    await pageAT.goto('/planning', { waitUntil: 'networkidle' });
    const bandeauAT = pageAT.getByRole('region', { name: 'Astreintes de la semaine' });
    await expect(bandeauAT.getByRole('heading', { name: 'Astreintes de la semaine', exact: true })).toBeVisible();
    await expect(message(bandeauAT, 'Aucune astreinte cette semaine.')).toBeVisible();
    await bandeauAT.getByRole('link', { name: 'Gérer les astreintes', exact: true }).click();
    await expect(pageAT).toHaveURL(/\/planning\/astreintes$/);
    await expect(pageAT.getByRole('heading', { level: 1, name: 'Astreintes', exact: true })).toBeVisible();
    await expect(message(tableau(pageAT), 'Aucune astreinte sur ces semaines.')).toBeVisible();
    const roulement = pageAT.getByRole('region', { name: 'Liste du roulement' });
    await expect(roulement).toContainText(RELEVE_NON_REGLEE);
    await expect(message(roulement, 'La liste est vide : ajoutez les techniciens d’astreinte, dans l’ordre du roulement.')).toBeVisible();
    const ajout = roulement.locator('label', { hasText: 'Ajouter un technicien' }).locator('select');
    for (const f of [C, A, B, D]) {
      await ajout.selectOption(f.id);
      await roulement.getByRole('button', { name: 'Ajouter à la liste', exact: true }).click();
    }
    const noms = roulement.locator('ol > li > span.font-medium');
    await expect(noms).toHaveText([C.nom, A.nom, B.nom, D.nom]);
    await roulement.getByRole('button', { name: `Monter ${A.nom}`, exact: true }).click();
    await expect(noms).toHaveText([A.nom, C.nom, B.nom, D.nom]);
    await roulement.getByRole('button', { name: `Descendre ${C.nom}`, exact: true }).click();
    await expect(noms).toHaveText([A.nom, B.nom, C.nom, D.nom]);
    await roulement.getByRole('button', { name: `Retirer ${D.nom}`, exact: true }).click();
    await expect(noms).toHaveText([A.nom, B.nom, C.nom]);
    // Rien n'est enregistré avant « Enregistrer la liste ».
    expect(await lireRoulement()).toEqual([]);
    const enregistrementListe = pageAT.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/astreintes/roulement');
    await roulement.getByRole('button', { name: 'Enregistrer la liste', exact: true }).click();
    expect((await enregistrementListe).status()).toBe(200);
    expect((await enregistrementListe).request().postDataJSON()).toEqual({ intervenantIds: [A.id, B.id, C.id] });
    await expect(message(roulement, 'Liste du roulement enregistrée.')).toHaveAttribute('role', 'status');
    expect(await lireRoulement()).toEqual([A.id, B.id, C.id]);
    // Sans relève : refus du serveur, au texte de N5 (l'assistante ne règle pas la relève), affiché tel quel ; rien d'écrit.
    const proposerRefuse = pageAT.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/astreintes/propositions');
    await pageAT.getByRole('button', { name: 'Proposer le roulement', exact: true }).click();
    expect((await proposerRefuse).status()).toBe(409);
    await expect(message(pageAT, REFUS_RELEVE_ABSENTE)).toHaveAttribute('role', 'alert');
    expect(await lireTableau()).toEqual([]);

    // --- 3. Relève réglée dans Administration → Calendrier (E3). ---
    await pageSA.getByRole('button', { name: 'Calendrier', exact: true }).click();
    const zone = pageSA.locator('section').filter({ has: pageSA.getByRole('heading', { level: 2, name: 'Calendrier et horaires de la société', exact: true }) });
    await expect(zone.getByRole('heading', { level: 3, name: 'Relève des astreintes', exact: true })).toBeVisible();
    await expect(message(zone, `${RELEVE_NON_REGLEE} Elle sert seulement au module Astreintes.`)).toBeVisible();
    await zone.getByRole('button', { name: 'Modifier la relève', exact: true }).click();
    const jourReleve = zone.locator('select[name="releveJour"]');
    const heureReleve = zone.locator('input[name="releveHeure"]');
    await expect(jourReleve).toHaveValue('');
    await expect(heureReleve).toHaveValue('');
    await expect(jourReleve.locator('option')).toHaveText(['Aucun', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']);
    const reglagesReleve: string[] = [];
    pageSA.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') reglagesReleve.push(r.postData() ?? ''); });
    // Un jour sans heure : refus de l'écran, aucun envoi.
    await jourReleve.selectOption(String(releve));
    await zone.getByRole('button', { name: 'Enregistrer la relève', exact: true }).click();
    await expect(message(zone, 'Choisissez le jour et l’heure de la relève, ou laissez les deux vides.')).toHaveAttribute('role', 'alert');
    expect(reglagesReleve).toEqual([]);
    await heureReleve.fill('08:00');
    const enregistrementReleve = pageSA.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
    await zone.getByRole('button', { name: 'Enregistrer la relève', exact: true }).click();
    expect((await enregistrementReleve).status()).toBe(200);
    expect(reglagesReleve.map((corps) => JSON.parse(corps))).toEqual([{ releveAstreinte: { jour: releve, heure: '08:00' } }]);
    await expect(message(zone, 'Relève des astreintes enregistrée.')).toHaveAttribute('role', 'status');
    await expect(message(zone, `Relève chaque ${JOURS[releve - 1]} à 08:00. Elle sert seulement au module Astreintes.`)).toBeVisible();
    const parametres = await envoyer<{ releveAstreinteJour: number | null; releveAstreinteHeure: string | null }>('get', '/parametres');
    expect([parametres.releveAstreinteJour, parametres.releveAstreinteHeure]).toEqual([releve, '08:00']);

    // --- 4. Proposition, publication, remplacement en cours de période (S1), suppression de la dernière seule (S2). ---
    await pageAT.reload({ waitUntil: 'networkidle' });
    await expect(roulement).toContainText(`Relève chaque ${JOURS[releve - 1]} à 08:00.`);
    await expect(noms).toHaveText([A.nom, B.nom, C.nom]);
    const semaines = pageAT.locator('label', { hasText: 'Semaines à proposer' }).locator('input');
    await expect(semaines).toHaveValue('4');
    const proposer = async (n: number) => {
      await semaines.fill(String(n));
      const reponse = pageAT.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/astreintes/propositions');
      await pageAT.getByRole('button', { name: 'Proposer le roulement', exact: true }).click();
      expect((await reponse).status(), await (await reponse).text()).toBe(201);
      expect((await reponse).request().postDataJSON()).toEqual({ semaines: n });
      await expect(message(pageAT, `${n} astreinte(s) proposée(s) : vérifiez-les, ajustez-les, puis publiez-les.`)).toHaveAttribute('role', 'status');
    };
    const publier = async (n: number) => {
      const reponse = pageAT.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/astreintes/publication');
      await pageAT.getByRole('button', { name: 'Publier toutes les propositions', exact: true }).click();
      expect((await reponse).status()).toBe(200);
      expect(await (await reponse).json()).toEqual({ publiees: n });
      await expect(message(pageAT, `${n} astreinte(s) publiée(s) : les techniciens les voient.`)).toHaveAttribute('role', 'status');
    };
    // Une semaine : l'astreinte en cours, depuis la dernière relève (J-4 à 08:00), au premier de la liste.
    await proposer(1);
    await verifierLignes(pageAT, [{ ...P0, nom: A.nom, remplacement: false, etat: 'Proposée, en cours' }]);
    expect(await lireTableau()).toEqual([{ ...P0, nom: A.nom, publiee: false, remplacement: false }]);
    await publier(1);
    await verifierLignes(pageAT, [{ ...P0, nom: A.nom, remplacement: false, etat: 'Publiée, en cours' }]);
    expect(await lireTableau()).toEqual([{ ...P0, nom: A.nom, publiee: true, remplacement: false }]);

    // Remplacement de l'astreinte publiée en cours.
    const premiere = lignes(pageAT).nth(0);
    await premiere.getByText('Modifier', { exact: true }).click();
    // Astreinte commencée : le changement de toute la période se présente comme la correction d'une erreur de saisie.
    await expect(premiere.getByText('Corriger le technicien de toute la période (erreur de saisie)', { exact: true })).toBeVisible();
    const formulaire = premiere.locator('form').filter({ hasText: 'Remplacer en cours de période' });
    const champJour = formulaire.locator('label', { hasText: 'À partir du' }).locator('input');
    const champHeure = formulaire.locator('label', { hasText: 'Heure' }).locator('input');
    const remplacant = formulaire.locator('label', { hasText: 'Remplaçant' }).locator('select');
    // Jour proposé : celui de la société, en JJ-MM-AAAA ; le remplaçant est un autre technicien que celui de l'astreinte.
    await expect(champJour).toHaveValue(fr(J0));
    await expect(remplacant.locator(`option[value="${A.id}"]`)).toHaveCount(0);
    await expect(remplacant.locator(`option[value="${C.id}"]`)).toHaveText(C.nom);
    const envois: string[] = [];
    pageAT.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/remplacement')) envois.push(r.postData() ?? ''); });
    // Jour impossible : refus de l'écran, aucun envoi.
    await champJour.fill(`30-02-${J0.slice(0, 4)}`);
    await champHeure.fill('19:30');
    await remplacant.selectOption(C.id);
    await formulaire.getByRole('button', { name: 'Remplacer', exact: true }).click();
    await expect(message(premiere, 'Date invalide : saisissez un jour réel au format JJ-MM-AAAA.')).toHaveAttribute('role', 'alert');
    expect(envois).toEqual([]);
    // Instant après la fin de l'astreinte (J5) : refus du serveur affiché, rien d'écrit.
    await champJour.fill(fr(J(5)));
    const refusInstant = pageAT.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/remplacement'));
    await formulaire.getByRole('button', { name: 'Remplacer', exact: true }).click();
    expect((await refusInstant).status()).toBe(400);
    await expect(message(premiere, REFUS_REMPLACEMENT_INSTANT)).toHaveAttribute('role', 'alert');
    expect(await lireTableau()).toEqual([{ ...P0, nom: A.nom, publiee: true, remplacement: false }]);
    // Remplacement par la troisième de la liste à J1, 19:30 : le jour part au serveur en AAAA-MM-JJ, l'heure telle quelle.
    await champJour.fill(fr(J(1)));
    const remplacement = pageAT.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/remplacement'));
    await formulaire.getByRole('button', { name: 'Remplacer', exact: true }).click();
    expect((await remplacement).status()).toBe(201);
    expect(envois.map((corps) => JSON.parse(corps))).toEqual([
      { jour: J(5), heure: '19:30', intervenantId: C.id },
      { jour: J(1), heure: '19:30', intervenantId: C.id },
    ]);
    await expect(message(pageAT, 'Remplacement enregistré : la période est coupée à l’instant choisi.')).toHaveAttribute('role', 'status');
    // Critère 1 : deux lignes, le premier technicien jusqu'à l'instant choisi, la remplaçante ensuite, toutes deux publiées.
    // Lectures écartées : la période entière passée à la remplaçante (une ligne), ou une suite seulement proposée.
    const apresRemplacement: Ligne[] = [
      { du: P0.du, au: coupure, nom: A.nom, remplacement: false, etat: 'Publiée, en cours' },
      { du: coupure, au: P0.au, nom: C.nom, remplacement: true, etat: 'Publiée' },
    ];
    await verifierLignes(pageAT, apresRemplacement);
    expect(await lireTableau()).toEqual([
      { du: P0.du, au: coupure, nom: A.nom, publiee: true, remplacement: false },
      { du: coupure, au: P0.au, nom: C.nom, publiee: true, remplacement: true },
    ]);

    // Deux semaines de plus : la première va au technicien qui suit le titulaire de l'astreinte coupée (Bruno, après Alice), et
    // non à celui qui suit la remplaçante (Alice, après Chloé) ; la seconde à Chloé.
    await proposer(2);
    const avecDeuxPropositions: Ligne[] = [
      ...apresRemplacement,
      { ...P1, nom: B.nom, remplacement: false, etat: 'Proposée' },
      { ...P2, nom: C.nom, remplacement: false, etat: 'Proposée' },
    ];
    await verifierLignes(pageAT, avecDeuxPropositions);
    expect((await lireTableau()).map((a) => [a.du, a.au, a.nom, a.publiee])).toEqual(avecDeuxPropositions.map((l) => [l.du, l.au, l.nom, l.etat.startsWith('Publiée')]));
    // Seule la dernière astreinte, proposée, se supprime : ni la publiée, ni la proposée du milieu n'en offrent le bouton.
    for (const rang of [0, 1, 2]) {
      const ligne = lignes(pageAT).nth(rang);
      await ligne.getByText('Modifier', { exact: true }).click();
      await expect(ligne.getByText('Remplacer en cours de période', { exact: true })).toBeVisible();
      await expect(ligne.getByRole('button', { name: 'Supprimer cette astreinte proposée' }), `ligne ${rang + 1}`).toHaveCount(0);
    }
    const derniere = lignes(pageAT).nth(3);
    await derniere.getByText('Modifier', { exact: true }).click();
    const fenetres: string[] = [];
    pageAT.once('dialog', (dialogue) => { fenetres.push(dialogue.message()); void dialogue.accept(); });
    const suppression = pageAT.waitForResponse((r) => r.request().method() === 'DELETE' && new URL(r.url()).pathname.startsWith('/api/astreintes/'));
    await derniere.getByRole('button', { name: 'Supprimer cette astreinte proposée', exact: true }).click();
    expect((await suppression).ok()).toBe(true);
    expect(fenetres).toEqual([`Supprimer l’astreinte proposée du ${P2.du} au ${P2.au} (${C.nom}) ?`]);
    await expect(message(pageAT, 'Astreinte supprimée.')).toHaveAttribute('role', 'status');
    await verifierLignes(pageAT, avecDeuxPropositions.slice(0, 3));
    expect(await lireTableau()).toHaveLength(3);
    // La publication porte sur la seule astreinte proposée ; une nouvelle semaine va de nouveau à Chloé, laissée proposée.
    await publier(1);
    await proposer(1);
    const tableauFinal: Ligne[] = [
      ...apresRemplacement,
      { ...P1, nom: B.nom, remplacement: false, etat: 'Publiée' },
      { ...P2, nom: C.nom, remplacement: false, etat: 'Proposée' },
    ];
    await verifierLignes(pageAT, tableauFinal);
    const enBase = [
      { du: P0.du, au: coupure, nom: A.nom, publiee: true, remplacement: false },
      { du: coupure, au: P0.au, nom: C.nom, publiee: true, remplacement: true },
      { ...P1, nom: B.nom, publiee: true, remplacement: false },
      { ...P2, nom: C.nom, publiee: false, remplacement: false },
    ];
    expect(await lireTableau()).toEqual(enBase);

    // --- 5. Planning : bandeau de la semaine (E1) et mention « d’astreinte » dans la fenêtre d'affectation (E5). ---
    await pageAT.goto('/planning', { waitUntil: 'networkidle' });
    await expect(pageAT.getByText(`Semaine du ${fr(lundiDe(J0))} au ${fr(decaler(lundiDe(J0), 6))}`, { exact: true })).toBeVisible();
    // Astreintes qui chevauchent la semaine affichée (du lundi au dimanche de J0) : la part d'Alice, celle de Chloé si J1 tombe
    // dans la semaine (J0 du lundi au samedi), et celle de Bruno si J3 y tombe (J0 du lundi au jeudi) ; jamais celle de Chloé de
    // J10, hors de la semaine.
    const bandeauAttendu: Array<{ nom: string; periode: string; remplacement: boolean; etat: string }> = [
      { nom: A.nom, periode: `du ${P0.du} au ${coupure}`, remplacement: false, etat: 'Publiée, en cours' },
      ...(coupureDansLaSemaine ? [{ nom: C.nom, periode: `du ${coupure} au ${P0.au}`, remplacement: true, etat: 'Publiée' }] : []),
      ...(rangJour(J0) <= 4 ? [{ nom: B.nom, periode: `du ${P1.du} au ${P1.au}`, remplacement: false, etat: 'Publiée' }] : []),
    ];
    const elementsAT = bandeauAT.locator('li');
    await expect(elementsAT).toHaveCount(bandeauAttendu.length);
    for (const [i, a] of bandeauAttendu.entries()) {
      const element = elementsAT.nth(i);
      await expect(element.locator('strong')).toHaveText(a.nom);
      await expect(element).toContainText(`${a.nom} ${a.periode}`);
      await expect(element.getByText('(remplacement)', { exact: true })).toHaveCount(a.remplacement ? 1 : 0);
      await expect(element.locator('span.rounded-full')).toHaveText(a.etat);
    }
    // Fenêtre d'affectation ouverte sur la cellule d'Alice du jour J0.
    const ligneAlice = pageAT.locator('tbody tr').filter({ has: pageAT.locator('th', { hasText: A.nom }) });
    await ligneAlice.locator('td').nth(rangJour(J0) - 1).click();
    const dialogue = pageAT.getByRole('dialog', { name: 'Nouvelle affectation' });
    await expect(dialogue).toBeVisible();
    const du = dialogue.locator('input[name="dateDebut"]');
    const au = dialogue.locator('input[name="dateFin"]');
    await expect(du).toHaveValue(fr(J0));
    await expect(au).toHaveValue(fr(J0));
    const mention = (f: Fiche) => dialogue.locator('label').filter({ hasText: f.nom }).locator('span');
    const verifierMentions = async (quand: string, attendu: [Fiche, string | null][]) => {
      for (const [f, texte] of attendu) {
        if (texte) await expect(mention(f), `${quand} : ${f.nom}`).toHaveText(texte);
        else await expect(mention(f), `${quand} : ${f.nom}`).toHaveCount(0);
      }
    };
    // J0 : Alice seule (Chloé ne prend la suite qu'à J1, Bruno à J3).
    await verifierMentions('J0', [[A, '(d’astreinte)'], [B, null], [C, null], [D, null]]);
    // J1 : Alice jusqu'à 19:30 et Chloé ensuite, toutes deux d'astreinte ce jour-là (la mention porte sur les jours, et non sur
    // les heures de l'affectation). Lecture écartée : la seule Alice, d'astreinte au début de la journée.
    await au.fill(fr(J(1)));
    await du.fill(fr(J(1)));
    await verifierMentions('J1', [[A, '(d’astreinte)'], [B, null], [C, '(d’astreinte)'], [D, null]]);
    // J10 : Bruno, dont l'astreinte publiée finit ce jour-là à 08:00, et Chloé, dont l'astreinte de J10 n'est que proposée.
    await au.fill(fr(J(10)));
    await du.fill(fr(J(10)));
    await verifierMentions('J10', [[A, null], [B, '(d’astreinte)'], [C, '(d’astreinte, proposée)'], [D, null]]);
    await dialogue.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(dialogue).toHaveCount(0);

    // --- 6. Le technicien relié à la fiche de Chloé, sur téléphone : ses astreintes publiées seules, en lecture (E1, E2). ---
    const pageTech = await connexion(technicien, { viewport: { width: 375, height: 812 } });
    const requetesTech: string[] = [];
    pageTech.on('request', (r) => requetesTech.push(new URL(r.url()).pathname));
    await pageTech.goto('/planning', { waitUntil: 'networkidle' });
    const bandeauTech = pageTech.getByRole('region', { name: 'Astreintes de la semaine' });
    await expect(bandeauTech.getByRole('heading', { name: 'Vos astreintes de la semaine', exact: true })).toBeVisible();
    await expect(bandeauTech.getByRole('link', { name: 'Gérer les astreintes' })).toHaveCount(0);
    const elementsTech = bandeauTech.locator('li');
    if (!coupureDansLaSemaine) {
      // J0 un dimanche : sa semaine n'a que la part publiée d'Alice, qu'il ne voit pas ; la part de Chloé est dans la semaine
      // suivante, où le planning passe avant de vérifier son bandeau.
      await expect(message(bandeauTech, 'Aucune astreinte publiée pour vous cette semaine.')).toBeVisible();
      await expect(elementsTech).toHaveCount(0);
      await pageTech.getByTitle('Semaine suivante').click();
      await expect(pageTech.getByText(`Semaine du ${fr(lundiJ1)} au ${fr(decaler(lundiJ1, 6))}`, { exact: true })).toBeVisible();
    }
    // Ni l'astreinte d'Alice, ni celle de Bruno, ni sa propre astreinte proposée : sa part publiée de l'astreinte coupée, sans état.
    await expect(elementsTech).toHaveCount(1);
    await expect(elementsTech.locator('strong')).toHaveText(C.nom);
    await expect(elementsTech).toContainText(`${C.nom} du ${coupure} au ${P0.au}`);
    await expect(elementsTech.getByText('(remplacement)', { exact: true })).toBeVisible();
    await expect(elementsTech.locator('span.rounded-full')).toHaveCount(0);
    await bandeauTech.getByRole('link', { name: 'Voir mes astreintes', exact: true }).click();
    await expect(pageTech).toHaveURL(/\/planning\/astreintes$/);
    await expect(pageTech.getByRole('heading', { level: 1, name: 'Mes astreintes', exact: true })).toBeVisible();
    await expect(message(pageTech, 'Vos astreintes publiées par l’encadrement du planning.')).toBeVisible();
    await verifierLignes(pageTech, [{ du: coupure, au: P0.au, nom: C.nom, remplacement: true, etat: 'Publiée' }]);
    await expect(tableau(pageTech).locator('thead th')).toHaveText(['Du', 'Au', 'Technicien', 'État']);
    await expect(pageTech.getByText('Modifier', { exact: true })).toHaveCount(0);
    await expect(pageTech.getByRole('region', { name: 'Proposer et publier' })).toHaveCount(0);
    await expect(pageTech.getByRole('region', { name: 'Liste du roulement' })).toHaveCount(0);
    await expect(pageTech.getByRole('button', { name: 'Proposer le roulement' })).toHaveCount(0);
    // La liste du roulement n'est pas lue pour lui (le serveur la lui refuse).
    expect(requetesTech.filter((chemin) => chemin === '/api/astreintes/roulement')).toEqual([]);

    // --- 7. Partage public du planning, sur téléphone (E6, critère 7). ---
    const partage = await envoyer<{ token: string }>('post', '/planning/share');
    const contextePublic = await browser.newContext({ viewport: { width: 375, height: 812 } });
    contextes.push(contextePublic);
    const pagePublique = await contextePublic.newPage();
    await pagePublique.goto(`/planning/public/${partage.token}`, { waitUntil: 'networkidle' });
    const astreintesPubliques = pagePublique.getByRole('region', { name: 'Astreintes de la semaine' });
    await expect(astreintesPubliques.getByRole('heading', { name: 'Astreintes', exact: true })).toBeVisible();
    await expect(astreintesPubliques.locator('li')).toHaveText(bandeauAttendu.map((a) => `${a.nom} ${a.periode}`));
    let semainesAvancees = 0;
    if (!coupureDansLaSemaine) {
      // J0 un dimanche : la semaine de J1 montre les deux parts de l'astreinte coupée (celle d'Alice finit ce lundi-là) et celle
      // de Bruno, qui commence à J3.
      await pagePublique.getByTitle('Semaine suivante').click();
      semainesAvancees = 1;
      await expect(pagePublique.getByText(`${fr(lundiJ1)} – ${fr(decaler(lundiJ1, 6))}`, { exact: true })).toBeVisible();
      await expect(astreintesPubliques.locator('li')).toHaveText([`${A.nom} du ${P0.du} au ${coupure}`, `${C.nom} du ${coupure} au ${P0.au}`, `${B.nom} du ${P1.du} au ${P1.au}`]);
    }
    // Semaine de J10 : l'astreinte publiée de Bruno, qui y finit, et non celle de Chloé, seulement proposée.
    // Lecture écartée : le partage montre toutes les astreintes de la semaine, proposées comprises.
    const lundiJ10 = lundiDe(J(10));
    const semainesPlusTard = Math.round((Date.parse(lundiJ10) - Date.parse(lundiDe(J0))) / (7 * 86_400_000));
    for (let i = semainesAvancees; i < semainesPlusTard; i++) await pagePublique.getByTitle('Semaine suivante').click();
    await expect(pagePublique.getByText(`${fr(lundiJ10)} – ${fr(decaler(lundiJ10, 6))}`, { exact: true })).toBeVisible();
    await expect(astreintesPubliques.locator('li')).toHaveText([`${B.nom} du ${P1.du} au ${P1.au}`]);
    await expect(astreintesPubliques).not.toContainText(C.nom);

    // --- 8. Journal d'administration : le remplacement, en français (E7, critère 1). ---
    await pageSA.getByRole('button', { name: 'Journal', exact: true }).click();
    const journal = pageSA.getByRole('table', { name: 'Entrées du journal' });
    const entree = journal.locator('tbody tr').filter({ hasText: 'Remplacement en cours de période' }).first();
    await expect(entree.locator('td').nth(1)).toHaveText(assistante.name);
    await expect(entree.locator('td').nth(2)).toHaveText('Astreintes');
    await expect(entree.locator('td').nth(3)).toHaveText('Remplacement en cours de période');
    await expect(entree.locator('td').nth(4)).toHaveText(`Astreinte du ${P0.du} au ${P0.au}Remplacement à partir du ${coupure} : ${A.nom} d’astreinte du ${P0.du} au ${coupure}, ${C.nom} du ${coupure} au ${P0.au}.`);

    // --- 9. Module désactivé : rien n'est supprimé ; le technicien ne voit plus ni le bandeau ni la page (E4). ---
    await pageSA.getByRole('button', { name: 'Modules', exact: true }).click();
    const desactiver = pageSA.getByRole('button', { name: 'Désactiver les astreintes', exact: true });
    const desactivation = pageSA.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/modules');
    await desactiver.click();
    expect((await desactivation).status()).toBe(200);
    expect((await desactivation).request().postDataJSON()).toEqual({ astreintesActives: false });
    const blocModuleApres = pageSA.locator('div.card', { has: desactiver }).last();
    await expect(message(blocModuleApres, 'Module Astreintes désactivé : rien n’est supprimé.')).toHaveAttribute('role', 'status');
    await expect(blocModuleApres).toContainText('État actuel : Désactivé (visible du super administrateur uniquement)');
    expect((await envoyer<{ astreintesActivesGlobal: boolean }>('get', '/modules')).astreintesActivesGlobal).toBe(false);
    expect(await lireTableau()).toEqual(enBase);
    await pageTech.goto('/planning', { waitUntil: 'networkidle' });
    // Page rendue (en-tête de la semaine) avant de constater l'absence du bandeau.
    await expect(pageTech.getByText(`Semaine du ${fr(lundiDe(J0))} au ${fr(decaler(lundiDe(J0), 6))}`, { exact: true })).toBeVisible();
    await expect(pageTech.getByRole('region', { name: 'Astreintes de la semaine' })).toHaveCount(0);
    await pageTech.goto('/planning/astreintes', { waitUntil: 'networkidle' });
    await expect(pageTech).toHaveURL(/\/planning$/);
    await expect(pageTech.getByRole('heading', { name: 'Mes astreintes' })).toHaveCount(0);
  } finally {
    for (const contexte of contextes) await contexte.close();
    await viderTableau();
    const retablir = async (path: string, data: object, methode: 'put' | 'patch' = 'put') => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      expect(reponse.ok(), `${path} rétabli : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    };
    await retablir('/astreintes/roulement', { intervenantIds: origine.roulement.intervenants.map((f) => f.id) });
    const { releveAstreinteJour, releveAstreinteHeure } = origine.parametres;
    await retablir('/parametres', { releveAstreinte: releveAstreinteJour && releveAstreinteHeure ? { jour: releveAstreinteJour, heure: releveAstreinteHeure } : null });
    await retablir('/modules', { astreintesActives: origine.modules.astreintesActivesGlobal });
    if (origine.partage.published && !origine.partage.active) await retablir('/planning/share', { active: false }, 'patch');
  }
});
