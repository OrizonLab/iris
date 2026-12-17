import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

// Lot « Archive datée du catalogue » (QC5 A, réponse de Nelson du 06-12-2026 ; E6 (1), réponse « E6: ok » du 13-12-2026 :
// archive à la clôture de l'exercice, instantané pris à la fin du jour de clôture, aucune archive tant que la date n'est pas
// renseignée, avec un avertissement). Cadrage, point 8 et C5 :
//  - page Société, bloc « Exercice comptable » : sans date, la phrase « Tant que cette date n'est pas renseignée, Iris n'archive
//    pas le catalogue à la clôture. » ; avec une date, un sous-bloc « Archives du catalogue à la clôture » (aide, choix de la
//    clôture, bouton « Télécharger l'archive (CSV) », ou « Aucune archive à ce jour : le catalogue sera archivé à la fin du jour de
//    la clôture du JJ-MM-AAAA. ») ;
//  - page Catalogue (administration) : bandeau d'avertissement quand la date n'est pas renseignée, rien sinon.
// Tests prévus par le cadrage : « page Société (avertissement sans date ; sous-bloc « Aucune archive à ce jour… » avec un exercice
// saisi) ; bandeau de la page Catalogue ». Le contenu du fichier est couvert par server/tests/archive-catalogue.test.mjs : une
// clôture passée ne peut se créer par l'API (exercice en cours seulement) et figerait les dates de la base partagée.
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; plusieurs fichiers partagent une même base. Ce
// fichier ne dépend d'aucune donnée d'un autre : il efface les dates de l'exercice avant et après chaque parcours (aucune clôture
// n'y devient passée : l'exercice saisi contient aujourd'hui et se clôt après lui), comme exercice-comptable.spec.ts.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const entete = (token: string) => ({ Authorization: `Bearer ${token}` });

// --- Jours civils AAAA-MM-JJ ---
const JOUR_MS = 86_400_000;
const ajouterJours = (jour: string, n: number) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + n * JOUR_MS).toISOString().slice(0, 10);
const ajouterMois = (jour: string, n: number) => {
  const [a, m, j] = jour.split('-').map(Number);
  const premier = new Date(Date.UTC(a, m - 1 + n, 1));
  const dernier = new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth(), Math.min(j, dernier))).toISOString().slice(0, 10);
};
const fr = (jour: string) => `${jour.slice(8, 10)}-${jour.slice(5, 7)}-${jour.slice(0, 4)}`;
// Exercice de douze mois qui contient `jour` : même choix que exercice-comptable.spec.ts (début de quantième 13 à 28 au plus
// 90 jours avant, clôture hors de février : aucune règle de février à choisir).
function exerciceAutourDe(jour: string) {
  for (let recul = 0; recul <= 90; recul += 1) {
    const debut = ajouterJours(jour, -recul);
    const cloture = ajouterJours(ajouterMois(debut, 12), -1);
    const quantieme = Number(debut.slice(8, 10));
    if (quantieme >= 13 && quantieme <= 28 && Number(cloture.slice(5, 7)) !== 2) return { debut, cloture };
  }
  throw new Error(`aucun exercice de douze mois autour du ${jour}`);
}

// --- Appels ---
async function effacerExercices(request: APIRequestContext, token: string) {
  const reponse = await request.delete(`${api}/company/exercices`, { headers: entete(token) });
  // 409 : une clôture est passée dans une base conservée d'un autre jour (rien, dans ce fichier, ne laisse d'exercice clos).
  expect(reponse.status(), `effacement des dates de l’exercice : ${await reponse.text()}`).toBe(200);
}
async function aujourdhuiSociete(request: APIRequestContext, token: string) {
  const societe = await (await request.get(`${api}/company`, { headers: entete(token) })).json() as { fuseauHoraire?: string | null };
  const parties = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: societe.fuseauHoraire || 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  return `${parties.year}-${parties.month}-${parties.day}`;
}
async function creerAdministrateur(request: APIRequestContext, token: string) {
  const suffixe = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const reponse = await request.post(`${api}/users`, { headers: entete(token), data: { email: `archives.catalogue.${suffixe}@iris.test`, name: `Administrateur archives ${suffixe}`, role: 'ADMIN' } });
  expect(reponse.status(), await reponse.text()).toBe(201);
  return reponse.json() as Promise<{ id: string }>;
}
// Parcours sans exercice au départ, et sans exercice laissé à la fin, même en cas d'échec.
async function sansExercice(request: APIRequestContext, token: string, parcours: () => Promise<void>) {
  await effacerExercices(request, token);
  try {
    await parcours();
  } finally {
    await effacerExercices(request, token);
  }
}

const AVERTISSEMENT_SOCIETE = 'Tant que cette date n’est pas renseignée, Iris n’archive pas le catalogue à la clôture.';
const TITRE_SOUS_BLOC = 'Archives du catalogue à la clôture';
const BOUTON = 'Télécharger l’archive (CSV)';
const bloc = (page: Page) => page.getByTestId('exercice-comptable');
const sousBloc = (page: Page) => page.getByTestId('archives-catalogue');
const bandeau = (page: Page) => page.getByTestId('avertissement-archive-catalogue');
// Page Catalogue, une fois lue la réponse de GET /api/company/exercices qui décide du bandeau (un bandeau absent ne se constate
// qu'après elle).
async function ouvrirCatalogue(page: Page) {
  const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/company/exercices' && r.request().method() === 'GET');
  await page.goto('/catalogue', { waitUntil: 'networkidle' });
  const reponse = await lecture;
  expect(reponse.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Catalogue', exact: true })).toBeVisible();
  return (await reponse.json()) as { renseigne: boolean };
}

test.describe('Archives du catalogue à la clôture (pages Société et Catalogue)', () => {
  // Critère observable « Sans exercice saisi : aucune archive, avertissement sur les deux pages ». Lectures écartées : un
  // avertissement tu au compte en lecture seule ; un sous-bloc d'archives affiché sans date ; un bandeau absent.
  test('sans date de clôture : la page Société avertit que le catalogue n’est pas archivé, sans sous-bloc d’archives ; la page Catalogue affiche le bandeau ; pour le super administrateur et pour un administrateur', async ({ connexion, request, session }) => {
    const administrateur = await creerAdministrateur(request, session.token);
    await sansExercice(request, session.token, async () => {
      for (const compte of ['SA', administrateur] as const) {
        const quoi = compte === 'SA' ? 'super administrateur' : 'administrateur';
        const page = await connexion(compte);
        await page.goto('/societe', { waitUntil: 'networkidle' });
        const exercice = bloc(page);
        await expect(exercice.getByText('Date de clôture de l’exercice : non renseignée', { exact: true }), quoi).toBeVisible();
        await expect(exercice.getByText(AVERTISSEMENT_SOCIETE, { exact: true }), quoi).toBeVisible();
        await expect(sousBloc(page), quoi).toHaveCount(0);
        await expect(page.getByText(TITRE_SOUS_BLOC), quoi).toHaveCount(0);

        const etat = await ouvrirCatalogue(page);
        expect(etat.renseigne, quoi).toBe(false);
        await expect(bandeau(page), quoi).toBeVisible();
        await expect(bandeau(page), quoi).toHaveAttribute('role', 'status');
        await expect(bandeau(page), quoi).toContainText('Le catalogue n’est pas archivé à la clôture de l’exercice');
        await expect(bandeau(page), quoi).toContainText('page Société, bloc « Exercice comptable »');
      }
    });
  });

  // Cadrage, point 8 : avec une date, sous-bloc « Archives du catalogue à la clôture » ; sans archive, « Aucune archive à ce jour :
  // le catalogue sera archivé à la fin du jour de la clôture du JJ-MM-AAAA. » (clôture de l'exercice en cours). Lectures écartées :
  // la date en AAAA-MM-JJ ou relue au fuseau du poste (veille), un bouton de téléchargement sans archive, l'avertissement ou le
  // bandeau gardés une fois la date saisie, un sous-bloc réservé au super administrateur.
  test('avec un exercice en cours saisi : sous-bloc « Archives du catalogue à la clôture », aide, « Aucune archive à ce jour » avec la clôture en JJ-MM-AAAA, sans bouton ; ni avertissement ni bandeau ; même affichage pour un administrateur', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const administrateur = await creerAdministrateur(request, session.token);
    await sansExercice(request, session.token, async () => {
      const T = await aujourdhuiSociete(request, session.token);
      const { debut, cloture } = exerciceAutourDe(T);
      const saisie = await request.put(`${api}/company/exercice-en-cours`, { headers: entete(session.token), data: { debut: fr(debut), cloture: fr(cloture) } });
      expect(saisie.status(), await saisie.text()).toBe(200);
      // Aucune clôture passée : la liste des archives est vide.
      const liste = await request.get(`${api}/company/exercices/archives-catalogue`, { headers: entete(session.token) });
      expect(liste.status()).toBe(200);
      expect(await liste.json()).toEqual({ archives: [] });

      for (const compte of ['SA', administrateur] as const) {
        const quoi = compte === 'SA' ? 'super administrateur' : 'administrateur';
        const page = await connexion(compte);
        await page.goto('/societe', { waitUntil: 'networkidle' });
        const archives = sousBloc(page);
        await expect(bloc(page).getByTestId('archives-catalogue'), quoi).toBeVisible();
        await expect(archives.getByRole('heading', { name: TITRE_SOUS_BLOC }), quoi).toBeVisible();
        for (const fragment of ['À chaque clôture d’exercice, Iris archive l’état du catalogue à la fin du jour de clôture', 'actifs ou non', 'conservée au moins dix ans']) {
          await expect(archives.getByText(fragment), `${quoi} : aide « ${fragment} »`).toBeVisible();
        }
        await expect(archives.getByText(`Aucune archive à ce jour : le catalogue sera archivé à la fin du jour de la clôture du ${fr(cloture)}.`, { exact: true }), quoi).toBeVisible();
        await expect(archives.getByRole('button', { name: BOUTON }), quoi).toHaveCount(0);
        await expect(archives.getByRole('alert'), quoi).toHaveCount(0);
        await expect(archives, quoi).not.toContainText(/\d{4}-\d{2}-\d{2}/);
        await expect(bloc(page).getByText(AVERTISSEMENT_SOCIETE), quoi).toHaveCount(0);

        const etat = await ouvrirCatalogue(page);
        expect(etat.renseigne, quoi).toBe(true);
        await expect(bandeau(page), quoi).toHaveCount(0);
        await expect(page.getByText('Le catalogue n’est pas archivé à la clôture de l’exercice'), quoi).toHaveCount(0);
      }
    });
  });
});
