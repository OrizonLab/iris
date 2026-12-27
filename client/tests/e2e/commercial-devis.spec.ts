import type { APIRequestContext, Locator, Page, Response } from '@playwright/test';
import { test, expect, choisirClient } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

// Lot (i), sous-lot I-1c : commercial du devis (issue #1080). Réponses de Nelson du 27-12-2026 : I-1c, « Oui, obligatoire pour
// signer » ; Q-I-13, « Le commercial, lui-même seulement » (« Proposé d'office à sa création ; assistantes, direction, comptable
// et administration choisissent tout commercial actif, jusqu'à la signature. »). Lecture retenue par Claude Code (#1080) et
// choix par défaut, à confirmer : un commercial ne retire ni ne remplace le commercial qu'un autre compte a choisi (l'écran le
// montre en lecture seule). Consigne de Claude Code au rédacteur des tests : « un court parcours E2E (choix et affichage du
// commercial, verrou pour un commercial, entrée du journal), sans activer le réglage ». La préparation commune (fixtures.ts)
// désactive le réglage « commercial obligatoire pour signer un devis » ; ce parcours ne signe rien et ne l'active jamais : ses
// refus sont prouvés par server/tests/commercial-devis.test.mjs, sur sa propre base. Le parcours ne dépend d'aucune donnée d'un
// autre fichier : ses commerciaux, son client et ses devis sont créés ici.

// Textes de l'écran (client/src/lib/commercialDevis.ts), recopiés : un texte changé doit faire échouer le parcours.
const AIDE = 'Le commercial de l’affaire est repris au chantier à la conversion. Un commercial ne choisit que lui-même.';
const MENTION_VERROU = 'Choisi par un autre compte : seuls l’administration, la direction, le comptable et les assistantes le changent.';
const SANS_COMMERCIAL = 'Aucun commercial';
const CASE_REGLAGE = 'Commercial obligatoire pour signer un devis';
const AIDE_REGLAGE = 'Un devis sans commercial ne se signe pas, dès qu’un commercial actif existe.';

type Compte = { id: string; name: string };
type DevisLu = { id: string; numero: string; version: number; objet: string; commercialId: string | null; commercial: Compte | null };
type EntreeJournal = { action: string; auteurNom: string; avant: unknown; apres: unknown; createdAt: string };

async function appel<T>(request: APIRequestContext, token: string, methode: 'get' | 'post' | 'patch', chemin: string, data?: unknown): Promise<T> {
  const reponse = await request[methode](`${api}${chemin}`, { headers: auth(token), ...(data === undefined ? {} : { data }) });
  expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
  return await reponse.json() as T;
}
// Date et heure au fuseau de la société, comme l'écran : JJ-MM-AAAA HH:MM (même procédé que historique-statuts-devis.spec.ts).
function dateHeure(instant: string, fuseau: string) {
  const parties = new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(instant));
  const partie = (type: string) => parties.find((p) => p.type === type)!.value;
  return `${partie('day')}-${partie('month')}-${partie('year')} ${partie('hour')}:${partie('minute')}`;
}
// Nouveau devis saisi à l'écran : client, objet, une ligne (même procédé que acompte-devis.spec.ts).
async function remplirDevis(page: Page, client: { id: string; raisonSociale: string }, objet: string) {
  await choisirClient(page, client);
  await page.getByRole('textbox', { name: 'Objet' }).fill(objet);
  await page.getByRole('textbox', { name: /Désignation/ }).first().fill('Mise en service');
  await page.getByRole('textbox', { name: 'Qté' }).first().fill('1');
  await page.getByRole('textbox', { name: 'PU HT' }).first().fill('90');
}
const reponseDevis = (page: Page, methode: 'POST' | 'PATCH') => page.waitForResponse((r) => r.request().method() === methode && /^\/api\/devis(\/[0-9a-f-]+)?$/.test(new URL(r.url()).pathname));
async function enregistrer(page: Page, bouton: 'Créer le brouillon' | 'Enregistrer le brouillon', attendu: number) {
  const reponse = reponseDevis(page, bouton === 'Créer le brouillon' ? 'POST' : 'PATCH');
  await page.getByRole('button', { name: bouton }).click();
  const res: Response = await reponse;
  expect(res.status(), await res.text()).toBe(attendu);
  return { envoye: res.request().postDataJSON() as Record<string, unknown>, recu: await res.json() as DevisLu };
}
// Ligne de l'historique des devis, désignée par son numéro et sa version.
const ligneDevis = (page: Page, devis: { numero: string; version: number }) => page.getByRole('listitem').filter({ hasText: `${devis.numero} — ` }).filter({ hasText: `v${devis.version} · ` });
const champCommercial = (page: Page): Locator => page.locator('#commercialId-devis');

test('commercial du devis : l’administration choisit tout commercial actif (jamais un désactivé), la liste l’affiche, son changement s’écrit à l’historique « Commercial : A → B » (JJ-MM-AAAA HH:MM, auteur) ; un commercial n’est proposé que lui-même, d’office, et voit en lecture seule celui qu’un autre compte a choisi, sans l’effacer en enregistrant', async ({ request, session, creerClient, allerSurPageAdmin, connexion }) => {
  test.slow();
  const s = `${Date.now()}`;
  const creer = (cle: string, nom: string) => appel<Compte>(request, session.token, 'post', '/users', { email: `e2e.commercial.devis.${cle}.${s}@iris.test`, name: `${nom} ${s}`, role: 'COMMERCIAL' });
  const commercialA = await creer('a', 'E2E Commerciale Aubin');
  const commercialB = await creer('b', 'E2E Commercial Bastide');
  const inactif = await creer('c', 'E2E Commercial désactivé');
  await appel(request, session.token, 'patch', `/users/${inactif.id}/actif`, { actif: false });
  const client = await creerClient('commercial du devis');
  const { fuseauHoraire } = await appel<{ fuseauHoraire: string | null }>(request, session.token, 'get', '/company');
  const fuseau = fuseauHoraire || 'Europe/Paris';
  const auteur = (session.user as { name: string }).name;
  const journal = (id: string) => appel<EntreeJournal[]>(request, session.token, 'get', `/devis/${id}/journal-saisies`);

  // 1. Administration (accès de secours, super administrateur) : aucun commercial proposé d'office (il n'est pas de type
  // commercial) ; les commerciaux actifs sont proposés, pas le désactivé ; « Aucun commercial » en premier.
  const page = await allerSurPageAdmin('/devis');
  const champ = champCommercial(page);
  await expect(champ).toHaveValue('');
  await expect(champ.locator('option').first()).toHaveText(SANS_COMMERCIAL);
  await expect(champ.locator(`option[value="${commercialA.id}"]`)).toHaveText(commercialA.name);
  await expect(champ.locator(`option[value="${commercialB.id}"]`)).toHaveText(commercialB.name);
  await expect(champ.locator(`option[value="${inactif.id}"]`), 'un commercial désactivé n’est pas proposé').toHaveCount(0);
  await expect(page.getByText(AIDE, { exact: true })).toBeVisible();

  // 2. Création avec la commerciale A : envoyée, enregistrée, affichée dans la liste ; la création ne s'écrit pas au journal.
  await remplirDevis(page, client, `E2E Commercial du devis ${s}`);
  await champ.selectOption(commercialA.id);
  const cree = await enregistrer(page, 'Créer le brouillon', 201);
  expect(cree.envoye.commercialId).toBe(commercialA.id);
  expect([cree.recu.commercialId, cree.recu.commercial]).toEqual([commercialA.id, { id: commercialA.id, name: commercialA.name }]);
  const devis = cree.recu;
  const ligne = ligneDevis(page, devis);
  await expect(ligne.getByTestId('commercial-devis')).toHaveText(`Commercial : ${commercialA.name}`);
  await expect(champ, 'formulaire neuf après l’enregistrement : aucun commercial').toHaveValue('');
  expect(await journal(devis.id), 'la création ne s’écrit pas au journal').toEqual([]);

  // 3. Modification : la commerciale A est reprise, remplacée par le commercial B ; une entrée au journal, lue à l'écran.
  await ligne.getByRole('button', { name: 'Modifier' }).click();
  await expect(page.getByRole('button', { name: 'Enregistrer le brouillon' })).toBeVisible();
  await expect(champ).toHaveValue(commercialA.id);
  await champ.selectOption(commercialB.id);
  const modifie = await enregistrer(page, 'Enregistrer le brouillon', 200);
  expect(modifie.envoye.commercialId).toBe(commercialB.id);
  expect(modifie.recu.commercial).toEqual({ id: commercialB.id, name: commercialB.name });
  await expect(ligne.getByTestId('commercial-devis')).toHaveText(`Commercial : ${commercialB.name}`);
  const entrees = await journal(devis.id);
  expect(entrees.map((e) => [e.action, e.avant, e.apres, e.auteurNom])).toEqual([[
    'CHANGEMENT_COMMERCIAL', { commercialId: commercialA.id, commercialNom: commercialA.name }, { commercialId: commercialB.id, commercialNom: commercialB.name }, auteur,
  ]]);
  const nomHistorique = `Historique des statuts du devis ${devis.numero} version 1`;
  await ligne.getByRole('button', { name: nomHistorique, exact: true }).click();
  const historique = page.getByRole('region', { name: nomHistorique, exact: true });
  const ligneJournal = `Commercial : ${commercialA.name} → ${commercialB.name} · ${dateHeure(entrees[0].createdAt, fuseau)} · ${auteur}`;
  expect(ligneJournal).toMatch(/ · \d{2}-\d{2}-\d{4} \d{2}:\d{2} · /);
  await expect(historique.getByRole('listitem')).toHaveText([ligneJournal]);
  await historique.getByRole('button', { name: 'Fermer', exact: true }).click();

  // 4. La commerciale A, connectée : proposée d'office sur un nouveau devis, seule avec « Aucun commercial ».
  const vue = await connexion(commercialA);
  await vue.goto('/devis', { waitUntil: 'networkidle' });
  const champA = champCommercial(vue);
  await expect(champA, 'proposée d’office').toHaveValue(commercialA.id);
  await expect(champA.locator('option')).toHaveText([SANS_COMMERCIAL, commercialA.name]);

  // 5. Le devis du commercial B : en lecture seule pour elle, avec la mention ; enregistrer une autre modification ne l'efface
  // pas (le commercial lu est renvoyé tel quel) et n'écrit rien au journal.
  const ligneVue = ligneDevis(vue, devis);
  await expect(ligneVue.getByTestId('commercial-devis')).toHaveText(`Commercial : ${commercialB.name}`);
  await ligneVue.getByRole('button', { name: 'Modifier' }).click();
  await expect(vue.getByRole('button', { name: 'Enregistrer le brouillon' })).toBeVisible();
  const verrou = vue.getByTestId('commercial-devis-verrouille');
  await expect(verrou).toContainText(`Commercial : ${commercialB.name}`);
  await expect(verrou.getByText(MENTION_VERROU, { exact: true })).toBeVisible();
  await expect(champA, 'aucun sélecteur sur le devis d’un autre commercial').toHaveCount(0);
  await vue.getByRole('textbox', { name: 'Objet' }).fill(`E2E Commercial du devis modifié ${s}`);
  const parElle = await enregistrer(vue, 'Enregistrer le brouillon', 200);
  expect(parElle.envoye.commercialId).toBe(commercialB.id);
  expect(parElle.recu.commercial).toEqual({ id: commercialB.id, name: commercialB.name });
  await expect(ligneVue.getByTestId('commercial-devis')).toHaveText(`Commercial : ${commercialB.name}`);
  expect(await journal(devis.id), 'aucune nouvelle entrée : le commercial n’a pas changé').toHaveLength(1);

  // 6. Après l'enregistrement, le formulaire neuf la repropose d'office ; son devis porte son nom.
  await expect(champA).toHaveValue(commercialA.id);
  await remplirDevis(vue, client, `E2E Devis de la commerciale ${s}`);
  const sien = await enregistrer(vue, 'Créer le brouillon', 201);
  expect(sien.envoye.commercialId).toBe(commercialA.id);
  expect(sien.recu.commercial).toEqual({ id: commercialA.id, name: commercialA.name });
  await expect(ligneDevis(vue, sien.recu).getByTestId('commercial-devis')).toHaveText(`Commercial : ${commercialA.name}`);
});

// Case du réglage dans les réglages des commissions (Administration › Plans commerciaux) : modifiable par le super
// administrateur seul (PUT /api/plans-commerciaux/reglages, réservé au super administrateur), en lecture seule pour un
// administrateur. Le parcours lit la case sans l'enregistrer : décochée, puisque la préparation commune désactive le réglage.
test('réglages des commissions : la case « Commercial obligatoire pour signer un devis » se lit décochée (réglage désactivé pour les parcours), modifiable par le super administrateur, en lecture seule pour un administrateur', async ({ request, session, allerSurPageAdmin, connexion }) => {
  const s = `${Date.now()}`;
  const { reglages } = await appel<{ reglages: { commercialObligatoireDevis: boolean } }>(request, session.token, 'get', '/plans-commerciaux');
  expect(reglages.commercialObligatoireDevis, 'préparation commune des parcours (fixtures.ts)').toBe(false);
  const ouvrirOnglet = async (page: Page) => {
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Plans commerciaux', exact: true }).click();
    const formulaire = page.getByRole('form', { name: 'Réglages des commissions' });
    await expect(formulaire).toBeVisible();
    return formulaire;
  };
  const caseReglage = (formulaire: Locator) => formulaire.getByRole('checkbox', { name: new RegExp(`^${CASE_REGLAGE}`) });

  const formulaireSa = await ouvrirOnglet(await allerSurPageAdmin('/'));
  await expect(caseReglage(formulaireSa)).not.toBeChecked();
  await expect(caseReglage(formulaireSa)).toBeEnabled();
  await expect(formulaireSa.getByText(AIDE_REGLAGE, { exact: true })).toBeVisible();
  // Cocher la case l'envoie au serveur (PUT /api/plans-commerciaux/reglages). La requête est interceptée et sa réponse simulée :
  // le parcours ne réactive pas le réglage sur la base partagée (préparation commune, fixtures.ts), et rien n'y est écrit.
  const pageSa = formulaireSa.page();
  await pageSa.route('**/api/plans-commerciaux/reglages', (route) => (route.request().method() === 'PUT'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
    : route.fallback()));
  await caseReglage(formulaireSa).check();
  const envoi = pageSa.waitForRequest((r) => new URL(r.url()).pathname === '/api/plans-commerciaux/reglages' && r.method() === 'PUT');
  await formulaireSa.getByRole('button', { name: 'Enregistrer les réglages' }).click();
  expect((await envoi).postDataJSON(), 'la case cochée est envoyée').toMatchObject({ commercialObligatoireDevis: true });
  await pageSa.unroute('**/api/plans-commerciaux/reglages');
  const relu = await appel<{ reglages: { commercialObligatoireDevis: boolean } }>(request, session.token, 'get', '/plans-commerciaux');
  expect(relu.reglages.commercialObligatoireDevis, 'réponse simulée : le réglage des parcours reste désactivé').toBe(false);

  const administrateur = await appel<Compte>(request, session.token, 'post', '/users', { email: `e2e.commercial.devis.admin.${s}@iris.test`, name: `E2E Administrateur réglages ${s}`, role: 'ADMIN' });
  const formulaireAd = await ouvrirOnglet(await connexion(administrateur));
  await expect(caseReglage(formulaireAd)).not.toBeChecked();
  await expect(caseReglage(formulaireAd)).toBeDisabled();
});
