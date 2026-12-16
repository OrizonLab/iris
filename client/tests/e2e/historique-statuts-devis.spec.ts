import type { APIRequestContext } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

// Lot « Journal du cycle de vie d'un devis » (réponse de Nelson du 13-12-2026, « ok pour toutes tes recommandations » ;
// recommandation retenue : « on journalise le cycle de vie d'un devis » ; lecture retenue : les changements de statut,
// « y compris « Marquer envoyé », « Repasser en brouillon » »). Cadrage, critère 1 : « Un commercial marque envoyé un
// brouillon : une entrée « Brouillon → Envoyé », à son nom, horodatée par la base ; « Repasser en brouillon » en écrit une
// seconde » ; critère 6 : le journal se lit « à l'écran par « Historique » » avec devis:read ; « Écran » : « « 16-12-2026
// 05:12 · Nelson · Brouillon → Envoyé » », « Aucun changement de statut » sinon. Contrôle de cohérence avant le code : N4
// (bouton « Historique des statuts », aria-label « Historique des statuts du devis {numéro} version {version} ») et B2
// (libellés des statuts communs à la liste et à l'historique). Le parcours ne dépend d'aucune donnée d'un autre fichier :
// son client, son devis et son compte lecteur sont créés ici.

type EntreeJournal = { id: string; auteurNom: string; avant: { statut: string }; apres: { statut: string }; motif: string | null; createdAt: string };

async function creerDevis(request: APIRequestContext, token: string, clientId: string, objet: string) {
  const cree = await request.post(`${api}/devis`, { headers: auth(token), data: { clientId, objet: `${objet} ${Date.now()}`, lignes: [{ designation: 'Diagnostic', quantite: 1, prixUnitaireHt: 80, tauxTva: 20 }] } });
  expect(cree.status(), await cree.text()).toBe(201);
  return await cree.json() as { id: string; numero: string; version: number; objet: string; statut: string };
}
// Journal relu par l'API, et non à l'écran : il donne l'instant exact que l'écran met en forme.
async function journal(request: APIRequestContext, token: string, id: string) {
  const lu = await request.get(`${api}/devis/${id}/journal-saisies`, { headers: auth(token) });
  expect(lu.status(), await lu.text()).toBe(200);
  return await lu.json() as EntreeJournal[];
}
// Date et heure au fuseau de la société, comme l'écran : JJ-MM-AAAA HH:MM.
function dateHeure(instant: string, fuseau: string) {
  const parties = new Intl.DateTimeFormat('fr-FR', { timeZone: fuseau, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(instant));
  const partie = (type: string) => parties.find((p) => p.type === type)!.value;
  return `${partie('day')}-${partie('month')}-${partie('year')} ${partie('hour')}:${partie('minute')}`;
}

test('« Historique des statuts » : « Marquer envoyé » puis « Repasser en brouillon » depuis l’écran Devis s’y lisent, le plus récent d’abord, statuts en clair, date et heure JJ-MM-AAAA HH:MM au fuseau de la société et auteur ; un compte qui ne fait que lire les devis lit le même historique', async ({ allerSurPageAdmin, connexion, creerClient, request, session }) => {
  const headers = auth(session.token);
  const client = await creerClient('historique statuts devis');
  const devis = await creerDevis(request, session.token, client.id, 'E2E Historique des statuts');
  const { fuseauHoraire } = await (await request.get(`${api}/company`, { headers })).json() as { fuseauHoraire: string | null };
  const fuseau = fuseauHoraire || 'Europe/Paris';
  const auteur = (session.user as { name: string }).name;
  const nomHistorique = `Historique des statuts du devis ${devis.numero} version 1`;

  // 1. Brouillon sans changement : libellé du statut dans la liste, et historique vide.
  const page = await allerSurPageAdmin('/devis');
  const ligne = page.locator('li', { hasText: devis.objet });
  await expect(ligne).toContainText('v1 · Brouillon');
  const boutonHistorique = ligne.getByRole('button', { name: nomHistorique, exact: true });
  await expect(boutonHistorique).toHaveText('Historique des statuts');
  await boutonHistorique.click();
  const historique = page.getByRole('region', { name: nomHistorique, exact: true });
  await expect(historique.getByRole('heading', { name: nomHistorique, exact: true })).toBeVisible();
  await expect(historique.getByText('Aucun changement de statut.', { exact: true })).toBeVisible();
  const entrees = historique.getByRole('listitem');
  await expect(entrees).toHaveCount(0);

  // 2. « Marquer envoyé » : une entrée « Brouillon → Envoyé » au nom du compte, l'historique ouvert relu.
  const envoi = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/devis/${devis.id}/statut`));
  await ligne.getByRole('button', { name: 'Marquer envoyé', exact: true }).click();
  expect((await envoi).status()).toBe(200);
  await expect(ligne).toContainText('v1 · Envoyé');
  await expect(entrees).toHaveCount(1);
  const apresEnvoi = await journal(request, session.token, devis.id);
  expect(apresEnvoi.map((e) => [e.avant.statut, e.apres.statut, e.auteurNom, e.motif])).toEqual([['BROUILLON', 'ENVOYE', auteur, null]]);
  await expect(entrees.nth(0)).toHaveText(`Brouillon → Envoyé · ${dateHeure(apresEnvoi[0].createdAt, fuseau)} · ${auteur}`);
  await expect(historique.getByText('Aucun changement de statut.', { exact: true })).toHaveCount(0);

  // 3. « Repasser en brouillon » : une seconde entrée, lue en premier.
  const retour = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/devis/${devis.id}/statut`));
  await ligne.getByRole('button', { name: 'Repasser en brouillon', exact: true }).click();
  expect((await retour).status()).toBe(200);
  await expect(ligne).toContainText('v1 · Brouillon');
  await expect(entrees).toHaveCount(2);
  const apresRetour = await journal(request, session.token, devis.id);
  expect(apresRetour.map((e) => [e.avant.statut, e.apres.statut, e.auteurNom])).toEqual([['ENVOYE', 'BROUILLON', auteur], ['BROUILLON', 'ENVOYE', auteur]]);
  const lignesAttendues = [
    `Envoyé → Brouillon · ${dateHeure(apresRetour[0].createdAt, fuseau)} · ${auteur}`,
    `Brouillon → Envoyé · ${dateHeure(apresRetour[1].createdAt, fuseau)} · ${auteur}`,
  ];
  for (const texte of lignesAttendues) expect(texte).toMatch(/^[A-Z][a-zé]+ → [A-Z][a-zé]+ · \d{2}-\d{2}-\d{4} \d{2}:\d{2} · /);
  await expect(entrees).toHaveText(lignesAttendues);
  await expect(historique).not.toContainText('BROUILLON');
  await expect(historique).not.toContainText('ENVOYE');

  // 4. « Fermer » retire l'historique.
  await historique.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(historique).toHaveCount(0);

  // 5. Un conducteur de travaux à qui seul le droit de lire les devis est donné : même historique, mêmes lignes.
  const suffixe = Date.now();
  const creation = await request.post(`${api}/users`, { headers, data: { email: `historique.lecteur.${suffixe}@iris.test`, name: `Lecteur des devis ${suffixe}`, role: 'CONDUCTEUR_TRAVAUX' } });
  expect(creation.status(), await creation.text()).toBe(201);
  const lecteur = await creation.json() as { id: string };
  const droits = await request.put(`${api}/users/${lecteur.id}/permissions`, { headers, data: { permissions: ['devis:read'] } });
  expect(droits.ok(), await droits.text()).toBeTruthy();
  const vue = await connexion(lecteur);
  await vue.goto('/devis', { waitUntil: 'networkidle' });
  const ligneLecteur = vue.locator('li', { hasText: devis.objet });
  await expect(ligneLecteur).toContainText('v1 · Brouillon');
  await ligneLecteur.getByRole('button', { name: nomHistorique, exact: true }).click();
  const historiqueLecteur = vue.getByRole('region', { name: nomHistorique, exact: true });
  await expect(historiqueLecteur.getByRole('listitem')).toHaveText(lignesAttendues);
  await expect(historiqueLecteur.getByRole('alert')).toHaveCount(0);
});
