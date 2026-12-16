import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, horsDuPassageDeMinuit } from './fixtures';

// Lot « Date de clôture de l'exercice », écran Société (décision de Nelson du 12-12-2026, en réponse à K-1b Q9 : « un paramètre
// de la société, modifiable dans les paramètres de la société » ; « tant qu'il n'est pas renseigné, Iris ne suppose aucune
// date »). Cadrage v3 : § 4, bloc « Exercice comptable » de /societe (non renseigné, renseigné, règle de fin février, lecture
// seule de l'administrateur et du directeur) ; § 10, « Première saisie », « Confirmation », « Écran », « À l'installation » ; § 11,
// « E2E : saisie par le super administrateur ; confirmation d'une durée autre que douze mois ; lecture seule pour un
// administrateur et pour un directeur ». Libellés exacts de l'écran : précision de Claude Code du 12-12-2026 (apostrophe
// typographique).
//
// Dates (cadrage § 10) : calculées à partir du jour civil de la société, jamais fixes ; une première saisie contient aujourd'hui
// et dure 24 mois au plus. Chaque parcours se tient hors du passage de minuit (#366).
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; plusieurs fichiers partagent une même base.
// Ce fichier ne dépend d'aucune donnée d'un autre : il efface les dates de l'exercice avant et après chaque parcours (aucune
// clôture n'y devient passée : chaque exercice saisi se clôt après aujourd'hui).
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

type ExerciceLu = { debut: string; cloture: string; finFevrier: boolean | null; saisi: boolean; statut: string };
type EtatExercices = { renseigne: boolean; exerciceEnCours: ExerciceLu | null; exercices: ExerciceLu[] };

// --- Jours civils AAAA-MM-JJ ---
const JOUR_MS = 86_400_000;
const ajouterJours = (jour: string, n: number) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + n * JOUR_MS).toISOString().slice(0, 10);
const ajouterMois = (jour: string, n: number) => {
  const [a, m, j] = jour.split('-').map(Number);
  const premier = new Date(Date.UTC(a, m - 1 + n, 1));
  const dernier = new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth(), Math.min(j, dernier))).toISOString().slice(0, 10);
};
const annee = (jour: string) => Number(jour.slice(0, 4));
const bissextile = (a: number) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const fr = (jour: string) => `${jour.slice(8, 10)}-${jour.slice(5, 7)}-${jour.slice(0, 4)}`;
const enIso = (jour: string) => `${jour}T00:00:00.000Z`;
// Exercice de `dureeMois` mois qui contient `jour` : début au plus 90 jours avant, de quantième 13 à 28 (ni lisible comme un mois,
// ni ramené à une fin de mois), clôture hors de février (aucune règle de février à choisir). Même choix que le témoin de
// server/tests/exercice-comptable.test.mjs, vérifié pour chaque jour de 2026 à 2045.
function exerciceAutourDe(jour: string, dureeMois: number) {
  for (let recul = 0; recul <= 90; recul += 1) {
    const debut = ajouterJours(jour, -recul);
    const cloture = ajouterJours(ajouterMois(debut, dureeMois), -1);
    const quantieme = Number(debut.slice(8, 10));
    if (quantieme >= 13 && quantieme <= 28 && Number(cloture.slice(5, 7)) !== 2) return { debut, cloture };
  }
  throw new Error(`aucun exercice de ${dureeMois} mois autour du ${jour}`);
}
// Premier 28-02 d'une année non bissextile après `jour` : 24 mois au plus après lui (même témoin).
function prochain28FevrierNonBissextile(jour: string) {
  for (let a = annee(jour); ; a += 1) if (!bissextile(a) && `${a}-02-28` > jour) return `${a}-02-28`;
}

// --- Appels ---
const entete = (token: string) => ({ Authorization: `Bearer ${token}` });
async function lireExercices(request: APIRequestContext, token: string) {
  const reponse = await request.get(`${api}/company/exercices`, { headers: entete(token) });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json() as Promise<EtatExercices>;
}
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
// Parcours sans exercice au départ, et sans exercice laissé à la fin, même en cas d'échec.
async function sansExercice(request: APIRequestContext, token: string, parcours: () => Promise<void>) {
  await effacerExercices(request, token);
  try {
    await parcours();
  } finally {
    await effacerExercices(request, token);
  }
}

const bloc = (page: Page) => page.getByTestId('exercice-comptable');
const champDebut = (portee: Locator) => portee.getByLabel('Début de l’exercice en cours');
const champCloture = (portee: Locator) => portee.getByLabel('Clôture de l’exercice en cours');
const enregistrerExercice = (portee: Locator) => portee.getByRole('button', { name: 'Enregistrer l’exercice', exact: true });
const regleFevrier = (portee: Locator) => portee.getByRole('group', { name: 'Règle de fin février des exercices suivants' });

test.describe('Exercice comptable de la société', () => {
  // Cadrage § 4 et § 10 : à l'installation, « Date de clôture de l'exercice : non renseignée », aide, champs en JJ-MM-AAAA sans
  // rien de prérempli ; « Première saisie. Le super administrateur saisit l'exercice en cours [...] Iris affiche l'exercice en
  // cours, puis l'exercice suivant. Le journal montre « Début de l'exercice » et « Clôture de l'exercice » en JJ-MM-AAAA, sous le
  // type « Société (identité et exercice comptable) ». » ; « Effacer les dates de l'exercice », tant qu'aucune clôture n'est passée.
  // Lectures écartées : une date prérempli (31-12), une date relue au fuseau du poste (veille), une lecture MM-JJ, un statut en code.
  test('le super administrateur saisit l’exercice en cours, le relit avec l’exercice suivant après rechargement, le retrouve au journal, puis l’efface', async ({ allerSurPageAdmin, request, session }) => {
    await horsDuPassageDeMinuit();
    await sansExercice(request, session.token, async () => {
      const T = await aujourdhuiSociete(request, session.token);
      const { debut, cloture } = exerciceAutourDe(T, 12);
      const suivant = { debut: ajouterJours(cloture, 1), cloture: `${annee(cloture) + 1}${cloture.slice(4)}` };
      const page = await allerSurPageAdmin('/societe');
      const exercice = bloc(page);
      await expect(exercice.getByRole('heading', { name: 'Exercice comptable' })).toBeVisible();
      await expect(exercice.getByText('Date de clôture de l’exercice : non renseignée', { exact: true })).toBeVisible();
      await expect(exercice.getByText('Saisissez les dates de l’exercice en cours, selon vos statuts ou votre cabinet. Tant qu’elles ne sont pas renseignées, Iris ne suppose aucune date.', { exact: true })).toBeVisible();
      for (const champ of [champDebut(exercice), champCloture(exercice)]) {
        await expect(champ).toHaveValue('');
        await expect(champ).toHaveAttribute('placeholder', 'JJ-MM-AAAA');
      }
      await expect(regleFevrier(exercice)).toHaveCount(0);
      await expect(exercice.getByRole('button', { name: 'Effacer les dates de l’exercice' })).toHaveCount(0);

      await champDebut(exercice).fill(fr(debut));
      await champCloture(exercice).fill(fr(cloture));
      await expect(regleFevrier(exercice)).toHaveCount(0);
      await enregistrerExercice(exercice).click();
      await expect(exercice.getByText('Exercice comptable enregistré.', { exact: true })).toBeVisible();
      const verifierRenseigne = async (portee: Locator) => {
        await expect(portee.getByText(`Exercice en cours : du ${fr(debut)} au ${fr(cloture)}`, { exact: true })).toBeVisible();
        await expect(portee.getByText(`Exercice suivant : du ${fr(suivant.debut)} au ${fr(suivant.cloture)}`, { exact: true })).toBeVisible();
        await expect(portee.getByText('Exercices clos')).toHaveCount(0);
        await expect(portee.getByText('non renseignée')).toHaveCount(0);
        await expect(portee).not.toContainText(/EN_COURS|A_VENIR|CLOS\b|T00:00/);
        // Renseigné : le formulaire se ferme ; changer et effacer sont proposés.
        await expect(champCloture(portee)).toHaveCount(0);
        await expect(portee.getByRole('button', { name: 'Changer la date de clôture de l’exercice en cours' })).toBeVisible();
        await expect(portee.getByRole('button', { name: 'Effacer les dates de l’exercice' })).toBeVisible();
      };
      await verifierRenseigne(exercice);
      await page.reload({ waitUntil: 'networkidle' });
      await verifierRenseigne(bloc(page));
      const lu = await lireExercices(request, session.token);
      expect(lu.exercices.map((e) => [e.debut, e.cloture, e.statut])).toEqual([[enIso(debut), enIso(cloture), 'EN_COURS'], [enIso(suivant.debut), enIso(suivant.cloture), 'A_VENIR']]);

      // Journal des paramètres et des droits : l'entrée de création, sous le type de la société, dates en JJ-MM-AAAA.
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      const tableau = page.getByRole('table', { name: 'Entrées du journal' });
      const ligne = tableau.locator('tbody tr').filter({ hasText: `Exercice du ${fr(debut)} au ${fr(cloture)}` }).filter({ hasText: 'Création' }).first();
      await expect(ligne).toContainText('Société (identité et exercice comptable)');
      await expect(ligne).toContainText(`Début de l’exercice : ${fr(debut)}`);
      await expect(ligne).toContainText(`Clôture de l’exercice : ${fr(cloture)}`);
      await expect(ligne).not.toContainText(/exerciceDebut|exerciceCloture|T00:00/);

      // Effacement, sans confirmation : la date redevient « non renseignée ».
      const societe = await allerSurPageAdmin('/societe');
      await bloc(societe).getByRole('button', { name: 'Effacer les dates de l’exercice' }).click();
      await expect(bloc(societe).getByText('Dates de l’exercice effacées.', { exact: true })).toBeVisible();
      await expect(bloc(societe).getByText('Date de clôture de l’exercice : non renseignée', { exact: true })).toBeVisible();
      expect(await lireExercices(request, session.token)).toEqual({ renseigne: false, exerciceEnCours: null, exercices: [] });
    });
  });

  // Cadrage § 3 et § 10, « Confirmation. 18 mois sans confirmation répond 409 confirmationDuree. La même saisie avec confirmation est
  // acceptée. » ; § 4 : « « Changer la date de clôture de l'exercice en cours », avec une confirmation si la durée n'est pas de
  // douze mois » ; contrat : « La confirmation d'une durée autre que douze mois passe par window.confirm, avec le message du
  // 409 ». Lectures écartées : un exercice enregistré quand la confirmation est refusée, une confirmation demandée pour douze mois.
  test('une durée autre que douze mois se confirme : refusée, rien n’est enregistré ; acceptée, l’exercice est enregistré, puis sa clôture se change', async ({ allerSurPageAdmin, request, session }) => {
    await horsDuPassageDeMinuit();
    await sansExercice(request, session.token, async () => {
      const T = await aujourdhuiSociete(request, session.token);
      const { debut, cloture } = exerciceAutourDe(T, 18);
      const page = await allerSurPageAdmin('/societe');
      const exercice = bloc(page);
      const questions: string[] = [];
      await champDebut(exercice).fill(fr(debut));
      await champCloture(exercice).fill(fr(cloture));
      page.once('dialog', async (dialogue) => { questions.push(dialogue.message()); await dialogue.dismiss(); });
      await enregistrerExercice(exercice).click();
      const nonEnregistre = exercice.getByText('Exercice non enregistré : sa durée n’a pas été confirmée.', { exact: true });
      await expect(nonEnregistre).toBeVisible();
      // Rien n'est enregistré : le message s'affiche dans la boîte rouge d'un refus, et non dans la verte d'un succès (correctif
      // de la PR #846, après son audit). Lecture écartée : un refus présenté comme une réussite.
      await expect(nonEnregistre).toHaveClass(/(?:^|\s)bg-red-100(?:\s|$)/);
      await expect(nonEnregistre).not.toHaveClass(/(?:^|\s)bg-emerald-\d+(?:\s|$)/);
      expect(questions).toEqual([`L’exercice du ${fr(debut)} au ${fr(cloture)} ne dure pas douze mois : confirmez cette durée.`]);
      expect((await lireExercices(request, session.token)).renseigne).toBe(false);
      // La saisie reste à l'écran.
      await expect(champCloture(exercice)).toHaveValue(fr(cloture));

      page.once('dialog', async (dialogue) => { questions.push(dialogue.message()); await dialogue.accept(); });
      await enregistrerExercice(exercice).click();
      const enregistre = exercice.getByText('Exercice comptable enregistré.', { exact: true });
      await expect(enregistre).toBeVisible();
      await expect(enregistre).toHaveClass(/(?:^|\s)bg-emerald-50(?:\s|$)/);
      // Le refus précédent ne reste pas affiché à côté de la réussite.
      await expect(exercice.getByText('Exercice non enregistré : sa durée n’a pas été confirmée.', { exact: true })).toHaveCount(0);
      await expect(exercice.getByText(`Exercice en cours : du ${fr(debut)} au ${fr(cloture)}`, { exact: true })).toBeVisible();
      expect(questions).toHaveLength(2);
      expect((await lireExercices(request, session.token)).exercices[0]).toMatchObject({ debut: enIso(debut), cloture: enIso(cloture), saisi: true, statut: 'EN_COURS' });

      // Changer la clôture : le formulaire s'ouvre prérempli ; une clôture de douze mois s'enregistre sans question.
      const douze = ajouterJours(ajouterMois(debut, 12), -1);
      await exercice.getByRole('button', { name: 'Changer la date de clôture de l’exercice en cours' }).click();
      await expect(champDebut(exercice)).toHaveValue(fr(debut));
      await expect(champCloture(exercice)).toHaveValue(fr(cloture));
      await champCloture(exercice).fill(fr(douze));
      page.once('dialog', async (dialogue) => { questions.push(dialogue.message()); await dialogue.dismiss(); });
      await enregistrerExercice(exercice).click();
      await expect(exercice.getByText(`Exercice en cours : du ${fr(debut)} au ${fr(douze)}`, { exact: true })).toBeVisible();
      expect(questions, 'aucune question pour douze mois').toHaveLength(2);
      page.removeAllListeners('dialog');
    });
  });

  // Cadrage § 4 : « règle de février : le choix « Dernier jour de février » ou « 28 février » n'est proposé que pour une clôture
  // au 28-02 d'une année non bissextile. Au 29-02, la règle est « dernier jour », sans choix ; au 28-02 d'une année bissextile,
  // « 28 février », sans choix. » ; § 10 : « Même clôture avec « 28 février » : il se clôt le 28-02 » l'année suivante.
  // Précision du 12-12-2026 : rien de coché d'office ; sans choix, le serveur demande la règle. Lectures écartées : un choix
  // proposé pour une autre date, un choix coché d'office, une règle ignorée par l'exercice suivant.
  test('la règle de fin février n’est proposée qu’au 28-02 d’une année non bissextile, sans rien de coché, et l’exercice suivant la suit', async ({ allerSurPageAdmin, request, session }) => {
    await horsDuPassageDeMinuit();
    await sansExercice(request, session.token, async () => {
      const T = await aujourdhuiSociete(request, session.token);
      const fevrier = prochain28FevrierNonBissextile(T);
      const page = await allerSurPageAdmin('/societe');
      const exercice = bloc(page);
      await champDebut(exercice).fill(fr(T));
      // Règle imposée, sans choix : 29-02 et 28-02 d'une année bissextile (affichage seul, rien n'est envoyé).
      await champCloture(exercice).fill('29-02-2028');
      await expect(exercice.getByText('Clôture au 29-02 : les exercices suivants se clôturent le dernier jour de février.', { exact: true })).toBeVisible();
      await expect(regleFevrier(exercice)).toHaveCount(0);
      await champCloture(exercice).fill('28-02-2032');
      await expect(exercice.getByText('Clôture au 28-02 d’une année bissextile : les exercices suivants se clôturent le 28 février.', { exact: true })).toBeVisible();
      await expect(regleFevrier(exercice)).toHaveCount(0);
      await champCloture(exercice).fill(`31-03-${annee(fevrier)}`);
      await expect(regleFevrier(exercice)).toHaveCount(0);
      // Choix au 28-02 d'une année non bissextile, rien de coché d'office.
      await champCloture(exercice).fill(fr(fevrier));
      const groupe = regleFevrier(exercice);
      await expect(groupe).toBeVisible();
      await expect(groupe.getByRole('radio')).toHaveCount(2);
      for (const nom of ['Dernier jour de février', '28 février']) await expect(groupe.getByRole('radio', { name: nom, exact: true })).not.toBeChecked();
      page.on('dialog', (dialogue) => void dialogue.accept());
      await enregistrerExercice(exercice).click();
      await expect(exercice.getByText('Pour une clôture au 28-02, précisez la règle de fin février : dernier jour de février ou 28 février.', { exact: true })).toBeVisible();
      expect((await lireExercices(request, session.token)).renseigne).toBe(false);
      await groupe.getByRole('radio', { name: '28 février', exact: true }).check();
      await enregistrerExercice(exercice).click();
      await expect(exercice.getByText('Exercice comptable enregistré.', { exact: true })).toBeVisible();
      await expect(exercice.getByText(`Exercice en cours : du ${fr(T)} au ${fr(fevrier)} (clôture en fin février : 28 février)`, { exact: true })).toBeVisible();
      await expect(exercice.getByText(`Exercice suivant : du ${fr(ajouterJours(fevrier, 1))} au 28-02-${annee(fevrier) + 1} (clôture en fin février : 28 février)`, { exact: true })).toBeVisible();
      page.removeAllListeners('dialog');
      expect((await lireExercices(request, session.token)).exercices.map((e) => [e.cloture, e.finFevrier])).toEqual([[enIso(fevrier), false], [enIso(`${annee(fevrier) + 1}-02-28`), false]]);
    });
  });

  // Cadrage § 4 : « Lecture seule. L'écran /societe est réservé à l'administration [...] L'administrateur et le directeur y voient
  // le bloc en lecture seule (modifiable faux, comme le reste de la page). » ; § 10 : « Écran. L'administrateur et le directeur voient
  // le bloc en lecture seule. » ; T1 du contrôle (C1). Précision du 12-12-2026 : aucun champ ni bouton, et « Seul un super
  // administrateur peut saisir ou modifier l’exercice comptable. » Lectures écartées : un formulaire ouvert à l'administration, un
  // bouton d'effacement ou de changement visible, un bloc masqué au directeur.
  test('un administrateur et un directeur voient l’exercice comptable en lecture seule, renseigné ou non, sans champ ni bouton', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const suffixe = Date.now();
    const comptes: Array<{ id: string }> = [];
    for (const [role, nom] of [['ADMIN', 'Administrateur'], ['DIRECTEUR', 'Directeur']]) {
      const creation = await request.post(`${api}/users`, { headers: entete(session.token), data: { email: `exercice.${role.toLowerCase()}.${suffixe}@iris.test`, name: `${nom} exercice ${suffixe}`, role } });
      expect(creation.ok(), await creation.text()).toBeTruthy();
      comptes.push(await creation.json() as { id: string });
    }
    await sansExercice(request, session.token, async () => {
      const verifierLectureSeule = async (exercice: Locator, renseigne: boolean) => {
        await expect(exercice.getByText('Seul un super administrateur peut saisir ou modifier l’exercice comptable.', { exact: true })).toBeVisible();
        await expect(exercice.getByRole('textbox')).toHaveCount(0);
        await expect(exercice.getByRole('radio')).toHaveCount(0);
        // Lot 6, « État des périodes à cheval sur la clôture » (E5 A, cadrage point 8) : une fois l'exercice renseigné, le bloc porte
        // le sous-bloc de l'état, dont la liste des clôtures et le bouton de téléchargement ne modifient rien. Ce sont alors le seul
        // bouton et la seule liste du bloc ; sans exercice, ni sous-bloc, ni bouton, ni liste.
        const etat = exercice.getByTestId('etat-periodes-a-cheval');
        await expect(etat).toHaveCount(renseigne ? 1 : 0);
        await expect(exercice.getByRole('button')).toHaveCount(renseigne ? 1 : 0);
        await expect(etat.getByRole('button', { name: 'Télécharger l’état (CSV)', exact: true })).toHaveCount(renseigne ? 1 : 0);
        await expect(exercice.getByRole('combobox')).toHaveCount(renseigne ? 1 : 0);
        await expect(etat.getByRole('combobox', { name: 'Clôture', exact: true })).toHaveCount(renseigne ? 1 : 0);
      };
      for (const compte of comptes) {
        const page = await connexion(compte);
        await page.goto('/societe', { waitUntil: 'networkidle' });
        const exercice = bloc(page);
        await expect(exercice.getByText('Date de clôture de l’exercice : non renseignée', { exact: true })).toBeVisible();
        await expect(exercice.getByText('Tant que les dates de l’exercice ne sont pas renseignées, Iris ne suppose aucune date.', { exact: true })).toBeVisible();
        await verifierLectureSeule(exercice, false);
      }
      const T = await aujourdhuiSociete(request, session.token);
      const { debut, cloture } = exerciceAutourDe(T, 12);
      const ecriture = await request.put(`${api}/company/exercice-en-cours`, { headers: entete(session.token), data: { debut: fr(debut), cloture: fr(cloture) } });
      expect(ecriture.ok(), await ecriture.text()).toBeTruthy();
      for (const compte of comptes) {
        const page = await connexion(compte);
        await page.goto('/societe', { waitUntil: 'networkidle' });
        const exercice = bloc(page);
        await expect(exercice.getByText(`Exercice en cours : du ${fr(debut)} au ${fr(cloture)}`, { exact: true })).toBeVisible();
        await expect(exercice.getByText(`Exercice suivant : du ${fr(ajouterJours(cloture, 1))} au ${fr(`${annee(cloture) + 1}${cloture.slice(4)}`)}`, { exact: true })).toBeVisible();
        await verifierLectureSeule(exercice, true);
      }
    });
  });
});
