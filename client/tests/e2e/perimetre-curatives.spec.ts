import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Périmètre des curatives » (#167). Question posée par Claude Code le 30-11-2026 à 10:07:58 UTC : un responsable
// voit-il, et peut-il placer au planning, une curative sans chantier créée par un conducteur de sa branche ? (A, il la voit
// et la place ; B, règle actuelle.) Réponse de Nelson du 04-12-2026 (05:33:43 UTC) : « #167 : oui » (lecture retenue :
// option A, passation, section 3, point 5). Critère du cadrage : « un parcours responsable qui voit la curative d'un
// conducteur de sa branche dans la file et la place ». Témoins : un responsable voisin ne la voit pas dans sa file ; une
// curative de l'administration, hors de toute branche, n'est pas dans la file du responsable.

type Compte = { id: string; name: string };
type Intervention = { id: string; reference: string; titre: string };

async function preparer(request: APIRequestContext, token: string, creerClient: (libelle: string) => Promise<{ id: string; raisonSociale: string }>) {
  const envoyer = async <T>(methode: 'get' | 'post' | 'patch', path: string, data?: object, jeton = token, attendu?: number): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers: { Authorization: `Bearer ${jeton}` }, ...(data ? { data } : {}) });
    if (attendu) expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(attendu);
    else expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  // Responsable R, chef de la branche du conducteur C ; responsable voisin R2, sans branche.
  const responsable = await envoyer<Compte>('post', '/users', { email: `curatives-resp.${suffixe}@iris.test`, name: `Responsable curatives ${suffixe}`, role: 'RESPONSABLE' });
  const voisin = await envoyer<Compte>('post', '/users', { email: `curatives-voisin.${suffixe}@iris.test`, name: `Responsable voisin ${suffixe}`, role: 'RESPONSABLE' });
  const conducteur = await envoyer<Compte>('post', '/users', { email: `curatives-ct.${suffixe}@iris.test`, name: `Conducteur curatives ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' });
  await envoyer('patch', `/users/${conducteur.id}/responsable-hierarchique`, { responsableHierarchiqueId: responsable.id });
  const fiche = await envoyer<{ id: string; nom: string }>('post', '/intervenants', { nom: `Technicien curatives ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
  const client = await creerClient(`curatives-${suffixe}`);
  const aujourdhui = dateDuJour();
  // La curative, créée par le conducteur lui-même (sa session), sans chantier ni contrat, souhaitée pour aujourd'hui.
  const curative = await envoyer<Intervention>('post', '/interventions', { clientId: client.id, titre: `Dépannage du conducteur ${suffixe}`, dateSouhaitee: aujourdhui }, jetonPour(conducteur.id), 201);
  // Témoin : une curative de l'administration, hors de toute branche.
  const temoin = await envoyer<Intervention>('post', '/interventions', { clientId: client.id, titre: `Dépannage de l’administration ${suffixe}`, dateSouhaitee: aujourdhui }, token, 201);
  return { envoyer, responsable, voisin, conducteur, fiche, client, curative, temoin, aujourdhui };
}

const fileDe = (page: Page) => page.getByRole('region', { name: 'Interventions à planifier' });
const ligneDe = (page: Page, nomFiche: string) => page.locator('table tbody tr').filter({ has: page.getByText(nomFiche, { exact: true }) });

test('le responsable voit dans sa file « à planifier » la curative sans chantier d’un conducteur de sa branche et la place au planning ; le responsable voisin ne la voit pas', async ({ session, request, creerClient, connexion }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const p = await preparer(request, session.token, creerClient);

  // Responsable voisin : ni la curative du conducteur, ni celle de l'administration dans sa file.
  const pageVoisin = await connexion(p.voisin);
  await pageVoisin.goto('/planning', { waitUntil: 'networkidle' });
  await expect(fileDe(pageVoisin).getByRole('heading', { name: 'Interventions à planifier' })).toBeVisible();
  await expect(fileDe(pageVoisin).getByRole('row', { name: new RegExp(p.curative.reference) })).toHaveCount(0);
  await expect(fileDe(pageVoisin).getByRole('row', { name: new RegExp(p.temoin.reference) })).toHaveCount(0);
  const ficheVoisin = await request.get(`${api}/interventions/${p.curative.id}`, { headers: { Authorization: `Bearer ${jetonPour(p.voisin.id)}` } });
  expect(ficheVoisin.status()).toBe(404);

  // Responsable de la branche : la curative du conducteur est dans sa file, avec sa date due au format JJ-MM-AAAA et son
  // origine « SAV hors contrat » ; celle de l'administration n'y est pas.
  const page = await connexion(p.responsable);
  await page.goto('/planning', { waitUntil: 'networkidle' });
  const file = fileDe(page);
  const ligne = file.getByRole('row', { name: new RegExp(p.curative.reference) });
  await expect(ligne).toBeVisible();
  await expect(ligne).toContainText(p.aujourdhui);
  await expect(ligne).toContainText(p.client.raisonSociale);
  await expect(ligne).toContainText('SAV hors contrat');
  await expect(file.getByRole('row', { name: new RegExp(p.temoin.reference) })).toHaveCount(0);

  // Il la place : technicien, jour proposé (la date souhaitée, JJ-MM-AAAA), confirmation.
  await ligne.getByRole('button', { name: 'Placer' }).click();
  const placement = page.getByRole('dialog', { name: `Planifier ${p.curative.reference}` });
  await expect(placement).toBeVisible();
  await expect(placement).toContainText(p.curative.titre);
  await expect(placement.getByLabel('Jour', { exact: true })).toHaveValue(p.aujourdhui);
  await placement.getByLabel('Technicien').selectOption(p.fiche.id);
  const reponse = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/interventions/${p.curative.id}/planning`));
  await placement.getByRole('button', { name: 'Confirmer le placement' }).click();
  expect((await reponse).status()).toBe(200);
  await expect(placement).toHaveCount(0);
  await expect(ligne).toHaveCount(0);
  // Placée : elle quitte la file et paraît au planning de la semaine, sur la ligne du technicien.
  await expect(ligneDe(page, p.fiche.nom).getByText(p.curative.titre, { exact: true })).toBeVisible();

  // Côté serveur : planifiée au jour choisi, affectée au technicien ; le placement est écrit au journal SAV au nom du responsable.
  const relue = await p.envoyer<{ statut: string; planningEvent: { dateDebut: string } | null; affectations: Array<{ intervenantId: string }> }>('get', `/interventions/${p.curative.id}`, undefined, jetonPour(p.responsable.id));
  expect(relue.statut).toBe('PLANIFIEE');
  expect(relue.planningEvent?.dateDebut.slice(0, 10)).toBe(p.aujourdhui.split('-').reverse().join('-'));
  expect(relue.affectations.map((a) => a.intervenantId)).toEqual([p.fiche.id]);
  const journal = await p.envoyer<Array<{ action: string; auteurId: string; avant: { statut: string }; apres: { statut: string } }>>('get', `/interventions/${p.curative.id}/journal-saisies`);
  expect(journal[0]).toMatchObject({ action: 'CHANGEMENT_STATUT', auteurId: p.responsable.id, avant: { statut: 'A_PLANIFIER' }, apres: { statut: 'PLANIFIEE' } });
  // Le témoin de l'administration est resté à planifier, intact.
  const temoin = await p.envoyer<{ statut: string; planningEvent: unknown }>('get', `/interventions/${p.temoin.id}`);
  expect([temoin.statut, temoin.planningEvent]).toEqual(['A_PLANIFIER', null]);
});
