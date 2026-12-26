import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot J-1 : horaires et calendrier de la société au planning (cadrage : #1065 et son commentaire de réponses). Réponses de Nelson
// du 26-12-2026 : Q-J-4 « Faut-il distinguer les heures de nuit, de week-end et fériées ? » : « Non » (« Les horaires servent au
// planning : heures proposées, jours non ouvrés et fériés grisés. ») ; Q-986-1 « Confirmez-vous les jours ouvrés livrés : lundi au
// vendredi, hors fériés légaux ? » : « Oui, tel quel » (« … réglable dans Iris. Le planning les grisera. »).
// Cadrage de Claude Code : le planning lit GET /api/planning/calendrier ; il grise les jours non ouvrés de la société (repli sur le
// samedi et le dimanche si le calendrier n'est pas lu) et affiche « Férié : <libellé> » sous l'en-tête du jour ; la modale
// d'affectation libelle « Matin (08:00 à 12:00) » quand les horaires sont réglés et propose la plage du matin pour des heures
// précises (sinon 08:00 à 12:00) ; le placement d'une intervention propose le début du matin (sinon 09:00).
//
// Parcours critique du planning (droits de lecture, jours affichés), dans Chromium. Il ne dépend ni du jour où il tourne ni d'un
// autre fichier : l'horloge du navigateur est fixée au mardi 30-03-2027 (semaine du lundi de Pâques, 29-03-2027 ; Pâques 2027 le
// 28-03), et le calendrier comme les horaires de la société sont réglés par l'API au départ, puis rétablis à la fin.
// Calendrier du parcours : jeudi non ouvré, samedi ouvré (lundi, mardi, mercredi, vendredi, samedi), jours fériés légaux retenus.
// Valeurs des horaires hors des heures d'avant le lot (07:30 à 12:15, 13:45 à 17:20) : une heure d'avant le lot se voit.
// Étapes :
//  1. sans horaires : l'administration voit le lundi de Pâques nommé « Férié : lundi de Pâques » et grisé, le jeudi grisé, le
//     samedi non grisé, le dimanche grisé ; la modale libelle « Matin » et « Après-midi » seuls et propose 08:00 à 12:00 pour des
//     heures précises ; le placement propose 09:00 ;
//  2. horaires réglés : « Matin (07:30 à 12:15) », « Après-midi (13:45 à 17:20) », heures précises 07:30 à 12:15, enregistrées
//     telles quelles ; placement à 07:30 ;
//  3. calendrier illisible (réponse 500 simulée) : repli sur le samedi et le dimanche grisés, aucun jour nommé, heures d'avant le lot ;
//  4. sur téléphone (375 px), le technicien relié à sa fiche voit le même calendrier dans sa ligne.

type Parametres = {
  joursOuvres: number[]; joursFeries: string[];
  horaireMatinDebut: string | null; horaireMatinFin: string | null; horaireApresMidiDebut: string | null; horaireApresMidiFin: string | null;
};
const FERIES_LEGAUX = ['JOUR_DE_L_AN', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'ASCENSION', 'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL'];
// Mardi 30-03-2027 à 10:00 à Paris (heure d'été depuis le 28-03).
const MAINTENANT = new Date('2027-03-30T08:00:00Z');
const SEMAINE = ['29-03-2027', '30-03-2027', '31-03-2027', '01-04-2027', '02-04-2027', '03-04-2027', '04-04-2027'];
// Cellule grisée : classe du jour non ouvré de la grille (Planning.tsx). Le jour de la société (mardi) est surligné en bleu.
const GRISE = /(^|\s)bg-gray-50\/50(\s|$)/;

const enTete = (page: Page, jour: string) => page.locator('thead th', { hasText: jour });
const cellules = (ligne: Locator) => ligne.locator('td');
// Grisé attendu de lundi à dimanche ; null pour le jour de la société, surligné.
async function verifierGrise(ligne: Locator, attendu: (boolean | null)[]) {
  for (const [i, grise] of attendu.entries()) {
    const cellule = cellules(ligne).nth(i);
    if (grise === null) await expect(cellule, `${SEMAINE[i]} : jour de la société`).toHaveClass(/(^|\s)bg-blue-50(\s|$)/);
    else if (grise) await expect(cellule, `${SEMAINE[i]} : grisé`).toHaveClass(GRISE);
    else await expect(cellule, `${SEMAINE[i]} : non grisé`).not.toHaveClass(GRISE);
  }
}

test('planning : jours non ouvrés de la société grisés, jour férié nommé sous l’en-tête, heures proposées selon les horaires de la société dans la modale d’affectation et au placement ; repli sur le samedi et le dimanche si le calendrier n’est pas lu ; même calendrier pour le technicien sur téléphone', async ({ connexion, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(methode: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, data?: object, statut?: number) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    if (statut) expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
    else expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const origine = await envoyer<Parametres>('get', '/parametres');
  expect(Array.isArray(origine.joursOuvres) && 'horaireMatinDebut' in origine, 'GET /api/parametres rend le calendrier et les horaires').toBe(true);
  const plageOrigine = (debut: string | null, fin: string | null) => (debut && fin ? { debut, fin } : null);
  let interventionId = '';
  const affectations: string[] = [];
  try {
    await envoyer('put', '/parametres', { joursOuvres: [1, 2, 3, 5, 6], joursFeries: FERIES_LEGAUX, horaires: { matin: null, apresMidi: null } });
    const fiche = await envoyer<{ id: string; nom: string }>('post', '/intervenants', { nom: `Technicien J1 ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
    // Une visite de contrat à placer (même préparation que file-contrats.spec.ts).
    const client = await envoyer<{ id: string }>('post', '/clients', { raisonSociale: `E2E Client J1 ${suffixe}` }, 201);
    const contrat = await envoyer<{ id: string }>('post', '/contrats-maintenance', { clientId: client.id, titre: `Visite J1 ${suffixe}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2099' }, 201);
    const visite = await envoyer<{ id: string; reference: string }>('post', `/contrats-maintenance/${contrat.id}/generer-intervention`, undefined, 201);
    interventionId = visite.id;

    // --- 1. Sans horaires ---
    const page = await connexion('SA');
    await page.clock.install({ time: MAINTENANT });
    const lectures: string[] = [];
    page.on('request', (r) => { const url = new URL(r.url()); if (url.pathname === '/api/planning/calendrier') lectures.push(url.search); });
    await page.goto('/planning', { waitUntil: 'networkidle' });
    await expect(page.getByText('Semaine du 29-03-2027 au 04-04-2027', { exact: true })).toBeVisible();
    // Le calendrier est lu pour la semaine affichée, du lundi au dimanche.
    expect(lectures).toContain('?start=2027-03-29&end=2027-04-04');
    const ligne = page.locator('tbody tr').filter({ has: page.getByText(fiche.nom, { exact: true }) });
    await expect(ligne).toHaveCount(1);
    // En-têtes : le lundi de Pâques nommé par son libellé (et non par son code), aucun autre jour.
    await expect(enTete(page, '29-03-2027')).toContainText('Férié : lundi de Pâques');
    await expect(page.locator('thead th', { hasText: 'Férié' })).toHaveCount(1);
    await expect(page.locator('thead').filter({ hasText: 'Technicien' })).not.toContainText('LUNDI_DE_PAQUES');
    // Lectures écartées : le samedi et le dimanche seuls grisés (calendrier non lu, avant le lot) ; le jour férié non grisé.
    await verifierGrise(ligne, [true, null, false, true, false, false, true]);

    // Modale d'affectation (mercredi) : libellés seuls, heures d'avant le lot.
    await cellules(ligne).nth(2).click();
    let dialogue = page.getByRole('dialog', { name: 'Nouvelle affectation' });
    await expect(dialogue.getByRole('button', { name: 'Matin', exact: true })).toBeVisible();
    await expect(dialogue.getByRole('button', { name: 'Après-midi', exact: true })).toBeVisible();
    await dialogue.getByRole('button', { name: 'Heures précises', exact: true }).click();
    await expect(dialogue.locator('input[name="heureDebut"]')).toHaveValue('08:00');
    await expect(dialogue.locator('input[name="heureFin"]')).toHaveValue('12:00');
    await dialogue.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(dialogue).toHaveCount(0);
    // Placement de la visite : 09:00.
    const rangVisite = page.getByRole('row', { name: new RegExp(visite.reference) });
    await rangVisite.getByRole('button', { name: 'Placer' }).click();
    let placement = page.getByRole('dialog', { name: `Planifier ${visite.reference}` });
    await expect(placement.getByLabel('Heure de début')).toHaveValue('09:00');
    await placement.getByRole('button', { name: 'Annuler' }).click();
    await expect(placement).toHaveCount(0);

    // --- 2. Horaires réglés ---
    await envoyer('put', '/parametres', { horaires: { matin: { debut: '07:30', fin: '12:15' }, apresMidi: { debut: '13:45', fin: '17:20' } } });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('Semaine du 29-03-2027 au 04-04-2027', { exact: true })).toBeVisible();
    await verifierGrise(ligne, [true, null, false, true, false, false, true]);
    await cellules(ligne).nth(2).click();
    dialogue = page.getByRole('dialog', { name: 'Nouvelle affectation' });
    await expect(dialogue.getByRole('button', { name: 'Matin (07:30 à 12:15)', exact: true })).toBeVisible();
    await expect(dialogue.getByRole('button', { name: 'Après-midi (13:45 à 17:20)', exact: true })).toBeVisible();
    await expect(dialogue.getByRole('button', { name: 'Journée', exact: true })).toBeVisible();
    await expect(dialogue.getByRole('button', { name: 'Heures précises', exact: true })).toBeVisible();
    await dialogue.getByRole('button', { name: 'Hors suivi (SAV…)', exact: true }).click();
    await dialogue.locator('input[name="titre"]').fill(`Affectation J1 ${suffixe}`);
    await expect(dialogue.locator('input[name="dateDebut"]')).toHaveValue('31-03-2027');
    await dialogue.getByRole('button', { name: 'Heures précises', exact: true }).click();
    await expect(dialogue.locator('input[name="heureDebut"]')).toHaveValue('07:30');
    await expect(dialogue.locator('input[name="heureFin"]')).toHaveValue('12:15');
    const creation = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/planning/events');
    await dialogue.getByRole('button', { name: 'Ajouter au planning', exact: true }).click();
    const reponse = await creation;
    expect(reponse.status(), await reponse.text()).toBe(201);
    const creee = await reponse.json() as { id: string; creneau: string; heureDebut: string; heureFin: string; dateDebut: string };
    affectations.push(creee.id);
    // Les heures proposées sont enregistrées telles quelles (lecture écartée : 08:00 à 12:00 envoyé malgré l'affichage).
    expect([creee.creneau, creee.heureDebut, creee.heureFin, creee.dateDebut.slice(0, 10)]).toEqual(['HEURES', '07:30', '12:15', '2027-03-31']);
    await expect(dialogue).toHaveCount(0);
    await expect(cellules(ligne).nth(2)).toContainText(`Affectation J1 ${suffixe}`);
    // Placement de la visite : début du matin de la société.
    await rangVisite.getByRole('button', { name: 'Placer' }).click();
    placement = page.getByRole('dialog', { name: `Planifier ${visite.reference}` });
    await expect(placement.getByLabel('Heure de début')).toHaveValue('07:30');
    await placement.getByRole('button', { name: 'Annuler' }).click();

    // --- 3. Calendrier illisible : repli sur le samedi et le dimanche, aucun jour nommé, heures d'avant le lot ---
    await page.route('**/api/planning/calendrier?**', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Lecture du calendrier de la société impossible.' }) }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('Semaine du 29-03-2027 au 04-04-2027', { exact: true })).toBeVisible();
    await expect(ligne).toHaveCount(1);
    await verifierGrise(ligne, [false, null, false, false, false, true, true]);
    await expect(page.locator('thead th', { hasText: 'Férié' })).toHaveCount(0);
    // Vendredi : la cellule du mercredi porte l'affectation de l'étape 2, qui ouvrirait sa modification.
    await cellules(ligne).nth(4).click();
    dialogue = page.getByRole('dialog', { name: 'Nouvelle affectation' });
    await expect(dialogue.getByRole('button', { name: 'Matin', exact: true })).toBeVisible();
    await dialogue.getByRole('button', { name: 'Heures précises', exact: true }).click();
    await expect(dialogue.locator('input[name="heureDebut"]')).toHaveValue('08:00');
    await expect(dialogue.locator('input[name="heureFin"]')).toHaveValue('12:00');
    await dialogue.getByRole('button', { name: 'Annuler', exact: true }).click();
    await page.unroute('**/api/planning/calendrier?**');

    // --- 4. Technicien relié à sa fiche, sur téléphone : même calendrier dans sa ligne (lecture ouverte au technicien) ---
    const technicien = await envoyer<{ id: string }>('post', '/users', { email: `j1.technicien.${suffixe}@iris.test`, name: `Technicien J1 compte ${suffixe}`, role: 'TECHNICIEN' });
    await envoyer('put', `/intervenants/${fiche.id}/compte`, { userId: technicien.id });
    const lu = await request.get(`${api}/planning/calendrier?start=29-03-2027&end=04-04-2027`, { headers: { Authorization: `Bearer ${jetonPour(technicien.id)}` } });
    expect(lu.status(), await lu.text()).toBe(200);
    const telephone = await connexion(technicien, { viewport: { width: 375, height: 812 } });
    await telephone.clock.install({ time: MAINTENANT });
    await telephone.goto('/planning', { waitUntil: 'networkidle' });
    await expect(telephone.getByText('Semaine du 29-03-2027 au 04-04-2027', { exact: true })).toBeVisible();
    const ligneTechnicien = telephone.locator('tbody tr').filter({ has: telephone.getByText(fiche.nom, { exact: true }) });
    await expect(ligneTechnicien).toHaveCount(1);
    const ferie = enTete(telephone, '29-03-2027');
    await ferie.scrollIntoViewIfNeeded();
    await expect(ferie.getByText('Férié : lundi de Pâques', { exact: true })).toBeVisible();
    await verifierGrise(ligneTechnicien, [true, null, false, true, false, false, true]);
    // Le technicien consulte sans modifier : aucune modale à l'appui sur une cellule.
    await cellules(ligneTechnicien).nth(2).click();
    await expect(telephone.getByRole('dialog')).toHaveCount(0);
  } finally {
    // État partagé rétabli : calendrier et horaires d'origine ; affectation et visite du parcours retirées.
    for (const id of affectations) await request.delete(`${api}/planning/events/${id}`, { headers });
    if (interventionId) await request.patch(`${api}/interventions/${interventionId}/statut`, { headers, data: { statut: 'ANNULEE', motif: 'Fin du parcours E2E du lot J-1' } });
    const retabli = await request.put(`${api}/parametres`, {
      headers,
      data: {
        joursOuvres: origine.joursOuvres, joursFeries: origine.joursFeries,
        horaires: { matin: plageOrigine(origine.horaireMatinDebut, origine.horaireMatinFin), apresMidi: plageOrigine(origine.horaireApresMidiDebut, origine.horaireApresMidiFin) },
      },
    });
    expect(retabli.ok(), await retabli.text()).toBeTruthy();
  }
});
