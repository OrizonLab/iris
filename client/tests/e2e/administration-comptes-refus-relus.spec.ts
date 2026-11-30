import type { Dialog, Page, Request } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Comptes et droits : refus, décompte des données tracées, journal » (suivis #239, #256, #286, #426, #505, #595 ;
// cadrage du 30-11-2026). #239, point 3 (périmètre 2 et amendement C3) : l'ajout et la révocation d'un compte relisent la
// liste après un refus, comme le type de compte et la case « Commercial » depuis #234 ; l'activation aussi, depuis le même
// lot. #239, point 5 (périmètre 1) : un compte devenu super administrateur depuis le chargement de la liste répond à un
// administrateur comme un compte absent, « Utilisateur introuvable. ». Chaque refus vient d'une liste chargée avant une
// modification faite ailleurs (par l'API) : sans relecture, la page garderait une ligne fausse.

const armee = <T,>(attente: Promise<T>) => {
  attente.catch(() => undefined);
  return attente;
};

// Note les boîtes de dialogue (type et message), toutes acceptées : la confirmation de la révocation, puis l'alerte du refus.
const noterDialogues = (page: Page) => {
  const dialogues: string[] = [];
  const noter = (dialogue: Dialog) => { dialogues.push(`${dialogue.type()} : ${dialogue.message()}`); void dialogue.accept(); };
  page.on('dialog', noter);
  return { dialogues, arreter: () => page.off('dialog', noter) };
};

// Réponse d'une route de la page ; attente armée avant l'action.
const reponseDe = (page: Page, methode: string, fin: string) =>
  armee(page.waitForResponse((r) => r.request().method() === methode && r.url().endsWith(fin), { timeout: 15_000 }));
// Relecture de la liste des comptes demandée APRÈS la requête de l'action (les requêtes de la page sont vues dans leur ordre
// d'émission) : un chargement antérieur, celui de l'onglet par exemple, n'est pas compté. Suivi armé avant l'action.
const relectureApres = (page: Page, methode: string, fin: string) => {
  let actionEnvoyee = false;
  const relectures: Request[] = [];
  const suivre = (requete: Request) => {
    if (requete.method() === methode && requete.url().endsWith(fin)) actionEnvoyee = true;
    else if (actionEnvoyee && requete.method() === 'GET' && requete.url().endsWith('/api/users')) relectures.push(requete);
  };
  page.on('request', suivre);
  return async () => {
    try {
      await expect.poll(() => relectures.length, { timeout: 15_000, message: `liste des comptes relue après ${methode} ${fin}` }).toBeGreaterThan(0);
      return await relectures[0].response();
    } finally {
      page.off('request', suivre);
    }
  };
};

test('Administration > Utilisateurs : la révocation d’un compte supprimé ailleurs et l’ajout d’une adresse déjà autorisée ailleurs affichent le refus et relisent la liste', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  type Compte = { id: string; name: string; email: string };
  const creerCompte = async (cle: string) => {
    const reponse = await request.post(`${api}/users`, { headers, data: { email: `refus-relus.${cle}.${suffixe}@iris.test`, name: `Compte refus relus ${cle} ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' } });
    expect(reponse.status(), await reponse.text()).toBe(201);
    return reponse.json() as Promise<Compte>;
  };
  const supprime = await creerCompte('supprime-ailleurs');
  const page = await allerSurPageAdmin('/admin');
  await page.getByRole('button', { name: 'Utilisateurs', exact: true }).click();
  const ligneSupprime = page.locator('tr').filter({ hasText: supprime.email });
  await expect(ligneSupprime).toHaveCount(1);

  // Révocation d'un compte supprimé ailleurs depuis le chargement : confirmation, refus 404 affiché, liste relue sans lui.
  const retrait = await request.delete(`${api}/users/${supprime.id}`, { headers });
  expect(retrait.ok(), await retrait.text()).toBeTruthy();
  const suivi = noterDialogues(page);
  const revocation = reponseDe(page, 'DELETE', `/api/users/${supprime.id}`);
  const relecture = relectureApres(page, 'DELETE', `/api/users/${supprime.id}`);
  await ligneSupprime.getByRole('button', { name: 'Révoquer' }).click();
  expect((await revocation).status()).toBe(404);
  expect((await relecture())?.status()).toBe(200);
  await expect(ligneSupprime).toHaveCount(0);
  await expect.poll(() => suivi.dialogues).toEqual([
    `confirm : Révoquer l'accès de ${supprime.name} ? Ce compte ne pourra plus se connecter.`,
    'alert : Utilisateur introuvable.',
  ]);
  suivi.arreter();

  // Ajout d'une adresse autorisée ailleurs depuis le chargement : refus 409 affiché, liste relue avec le compte créé ailleurs,
  // saisie conservée pour être corrigée.
  const adresse = `refus-relus.deja-autorise.${suffixe}@iris.test`;
  const ligneAutorise = page.locator('tr').filter({ hasText: adresse });
  await expect(ligneAutorise).toHaveCount(0);
  const ailleurs = await request.post(`${api}/users`, { headers, data: { email: adresse, name: `Compte autorisé ailleurs ${suffixe}`, role: 'COMMERCIAL' } });
  expect(ailleurs.status(), await ailleurs.text()).toBe(201);
  const formulaire = page.locator('form').filter({ has: page.locator('input[name="email"]') });
  await formulaire.locator('input[name="email"]').fill(adresse);
  await formulaire.locator('input[name="name"]').fill(`Doublon ${suffixe}`);
  const suiviAjout = noterDialogues(page);
  const ajout = reponseDe(page, 'POST', '/api/users');
  const relectureAjout = relectureApres(page, 'POST', '/api/users');
  await formulaire.getByRole('button', { name: 'Autoriser' }).click();
  expect((await ajout).status()).toBe(409);
  expect((await relectureAjout())?.status()).toBe(200);
  await expect.poll(() => suiviAjout.dialogues).toEqual(['alert : Un compte existe déjà pour cet email.']);
  suiviAjout.arreter();
  await expect(ligneAutorise).toHaveCount(1);
  await expect(ligneAutorise).toContainText(`Compte autorisé ailleurs ${suffixe}`);
  await expect(formulaire.locator('input[name="email"]')).toHaveValue(adresse);
  await request.delete(`${api}/users/${(await ailleurs.json()).id}`, { headers });
});

test('Administration > Utilisateurs, vue d’un administrateur : un compte devenu super administrateur depuis le chargement répond « Utilisateur introuvable. » à sa désactivation comme à sa révocation, et disparaît de la liste relue ; il reste intact', async ({ connexion, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  type Compte = { id: string; name: string; email: string };
  const creerCompte = async (cle: string, role: string) => {
    const reponse = await request.post(`${api}/users`, { headers, data: { email: `refus-relus.${cle}.${suffixe}@iris.test`, name: `Compte refus relus ${cle} ${suffixe}`, role } });
    expect(reponse.status(), await reponse.text()).toBe(201);
    return reponse.json() as Promise<Compte>;
  };
  const lire = async (id: string) => ((await (await request.get(`${api}/users`, { headers })).json()) as { id: string; role: string; actif: boolean }[]).find((c) => c.id === id);
  const administrateur = await creerCompte('administrateur', 'ADMIN');
  const desactive = await creerCompte('promu-desactive', 'CONDUCTEUR_TRAVAUX');
  const revoque = await creerCompte('promu-revoque', 'CONDUCTEUR_TRAVAUX');
  try {
    const vue = await connexion(administrateur);
    await vue.goto('/admin', { waitUntil: 'networkidle' });
    await vue.getByRole('button', { name: 'Utilisateurs', exact: true }).click();
    const ligneDesactive = vue.locator('tr').filter({ hasText: desactive.email });
    const ligneRevoque = vue.locator('tr').filter({ hasText: revoque.email });
    const caseActif = ligneDesactive.locator('input[type="checkbox"]:not([aria-label])');
    await expect(caseActif).toBeEnabled();
    await expect(ligneRevoque.getByRole('button', { name: 'Révoquer' })).toBeEnabled();

    // Chaque compte devient super administrateur ailleurs, après le dernier chargement de la liste : le premier avant sa
    // désactivation, le second avant sa révocation (la relecture qui suit le premier refus le montre encore).
    const promouvoir = async (compte: Compte) => {
      const promotion = await request.patch(`${api}/users/${compte.id}/role`, { headers, data: { role: 'SUPERADMIN' } });
      expect(promotion.ok(), await promotion.text()).toBeTruthy();
    };
    await promouvoir(desactive);

    // Désactivation : confirmation acceptée, refus 404 « Utilisateur introuvable. », liste relue sans le compte.
    const suivi = noterDialogues(vue);
    const bascule = reponseDe(vue, 'PATCH', `/api/users/${desactive.id}/actif`);
    const relecture = relectureApres(vue, 'PATCH', `/api/users/${desactive.id}/actif`);
    await caseActif.click();
    const refusBascule = await bascule;
    expect(refusBascule.status()).toBe(404);
    expect(await refusBascule.json()).toEqual({ error: 'Utilisateur introuvable.' });
    expect((await relecture())?.status()).toBe(200);
    await expect(ligneDesactive).toHaveCount(0);
    await expect.poll(() => suivi.dialogues.at(-1)).toBe('alert : Utilisateur introuvable.');
    expect(suivi.dialogues[0]).toMatch(/^confirm : Désactiver le compte de /);

    // Révocation : confirmation acceptée, refus 404, liste relue sans le compte.
    await expect(ligneRevoque.getByRole('button', { name: 'Révoquer' })).toBeEnabled();
    await promouvoir(revoque);
    const revocation = reponseDe(vue, 'DELETE', `/api/users/${revoque.id}`);
    const relectureRevocation = relectureApres(vue, 'DELETE', `/api/users/${revoque.id}`);
    await ligneRevoque.getByRole('button', { name: 'Révoquer' }).click();
    const refusRevocation = await revocation;
    expect(refusRevocation.status()).toBe(404);
    expect(await refusRevocation.json()).toEqual({ error: 'Utilisateur introuvable.' });
    expect((await relectureRevocation())?.status()).toBe(200);
    await expect(ligneRevoque).toHaveCount(0);
    await expect.poll(() => suivi.dialogues.slice(2)).toEqual([
      `confirm : Révoquer l'accès de ${revoque.name} ? Ce compte ne pourra plus se connecter.`,
      'alert : Utilisateur introuvable.',
    ]);
    suivi.arreter();

    // Les comptes promus restent intacts : super administrateurs, actifs, présents.
    expect(await lire(desactive.id)).toMatchObject({ role: 'SUPERADMIN', actif: true });
    expect(await lire(revoque.id)).toMatchObject({ role: 'SUPERADMIN', actif: true });
  } finally {
    // La base E2E est conservée : les comptes du parcours n'y restent pas (le super administrateur les retire).
    for (const compte of [desactive, revoque, administrateur]) {
      const retrait = await request.delete(`${api}/users/${compte.id}`, { headers });
      expect.soft(retrait.ok(), `retrait de ${compte.email} : ${await retrait.text()}`).toBeTruthy();
    }
  }
});

// Même lot, #239 point 3 : l'accès financier et les droits individuels, réservés au super administrateur, relisent aussi la
// liste après un refus (le diff retire le `return` qui l'empêchait). Refus provoqué par un compte passé technicien ailleurs
// depuis le chargement : le serveur refuse l'accès financier et le droit devis à un technicien (400), la liste relue montre
// le nouveau type et les deux cases désactivées.
test('Administration > Utilisateurs : l’accès financier et le droit devis demandés pour un compte passé technicien ailleurs affichent le refus et relisent la liste, qui montre le technicien et ses cases désactivées', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const suffixe = Date.now();
  type Compte = { id: string; name: string; email: string };
  const creerCompte = async (cle: string) => {
    const reponse = await request.post(`${api}/users`, { headers, data: { email: `refus-relus.${cle}.${suffixe}@iris.test`, name: `Compte refus relus ${cle} ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' } });
    expect(reponse.status(), await reponse.text()).toBe(201);
    return reponse.json() as Promise<Compte>;
  };
  const lire = async (id: string) => ((await (await request.get(`${api}/users`, { headers })).json()) as { id: string; role: string; accesFinance: boolean; permissionsIndividuelles: string[] }[]).find((c) => c.id === id);
  const finance = await creerCompte('finance-technicien');
  const devis = await creerCompte('devis-technicien');
  try {
    const page = await allerSurPageAdmin('/admin');
    await page.getByRole('button', { name: 'Utilisateurs', exact: true }).click();
    const caseFinance = page.getByRole('checkbox', { name: `Accès financier — ${finance.name}` });
    const caseDevis = page.getByRole('checkbox', { name: `Droit devis — ${devis.name}` });
    // Chaque compte passe technicien ailleurs juste avant son étape, après la dernière relecture de la liste (la relecture
    // qui suit le premier refus montrerait déjà le second en technicien, case désactivée).
    for (const [quoi, compte, caseACocher, methode, fin, message] of [
      ['accès financier', finance, caseFinance, 'PATCH', `/api/users/${finance.id}/acces-finance`, 'L’accès financier ne s’accorde pas à un compte technicien.'],
      ['droit devis', devis, caseDevis, 'PUT', `/api/users/${devis.id}/permissions`, 'Ces droits ne s’accordent pas à un compte technicien : devis:read, devis:write.'],
    ] as const) {
      await expect(caseACocher, quoi).toBeEnabled();
      const passage = await request.patch(`${api}/users/${compte.id}/role`, { headers, data: { role: 'TECHNICIEN' } });
      expect(passage.ok(), await passage.text()).toBeTruthy();
      const suivi = noterDialogues(page);
      const refus = reponseDe(page, methode, fin);
      const relecture = relectureApres(page, methode, fin);
      await caseACocher.click();
      expect((await refus).status(), quoi).toBe(400);
      expect((await relecture())?.status(), quoi).toBe(200);
      await expect.poll(() => suivi.dialogues, { message: quoi }).toEqual([`alert : ${message}`]);
      suivi.arreter();
      const ligne = page.locator('tr').filter({ hasText: compte.email });
      await expect(ligne.locator('select').first(), quoi).toHaveValue('TECHNICIEN');
      await expect(caseACocher, quoi).toBeDisabled();
      await expect(caseACocher, quoi).not.toBeChecked();
    }
    expect(await lire(finance.id)).toMatchObject({ role: 'TECHNICIEN', accesFinance: false });
    expect((await lire(devis.id))?.permissionsIndividuelles).toEqual([]);
  } finally {
    for (const compte of [finance, devis]) {
      const retrait = await request.delete(`${api}/users/${compte.id}`, { headers });
      expect.soft(retrait.ok(), `retrait de ${compte.email} : ${await retrait.text()}`).toBeTruthy();
    }
  }
});
