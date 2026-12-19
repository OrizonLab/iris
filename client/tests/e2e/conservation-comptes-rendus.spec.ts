import type { Page } from '@playwright/test';
import { test, expect, jetonPour } from './fixtures';

// Lot C-a des durées de conservation : durée supplémentaire des comptes rendus signés, réglée dans l'onglet « Journal » de
// l'Administration. Sources : réponse de Nelson du 18-12-2026 (« Oui, toutes les recommandations » : QN-C3 A, durée
// supplémentaire réglable, aucune à l'installation) ; lot choisi par Nelson le 19-12-2026 (« Lot C de la conservation ») ; cadrage
// du lot C-a :
//  - section 4 : PUT /api/journal-administration/conservation-comptes-rendus (super administrateur), entier de 0 à 10, 400 sinon,
//    journalisé (REGLAGES, CONSERVATION_JOURNAL, MODIFICATION), purge ensuite ; GET /api/journal-administration rend la valeur ;
//    onglet « Journal » : champ du super administrateur seulement, comme le réglage voisin, libellé du journal pour le champ ;
//    onglet « Conservation » : valeur actuelle de la durée supplémentaire ;
//  - choix C7 : de 0 à 10 ans (borne haute : garantie décennale).
// Aide, avertissement et message d'enregistrement : textes du code (client/src/lib/conservationJournal.ts), prouvés aussi par
// tests/conservationJournal.test.ts. Le libellé exact du champ diffère entre le cadrage (« Durée supplémentaire des comptes rendus
// signés (années) ») et le code (« … de conservation des comptes rendus signés (années) ») : le champ est retrouvé ici par la fin
// commune, l'écart est éprouvé par le test unitaire et signalé.
//
// Base : en CI, les fichiers sont répartis en parts, chacune sur sa base neuve ; ce fichier ne dépend d'aucune donnée d'un autre
// et rend la durée d'avant à la fin, même en cas d'échec.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const FORMULAIRE = 'Conservation des comptes rendus signés';
const AIDE = 'Ajoutée aux dix ans de la règle légale, qu’elle ne réduit jamais : un compte rendu signé, sa signature et leurs entrées du journal sont supprimés ensemble à son échéance. Utile, par exemple, pour des travaux couverts par une garantie (à voir avec le juriste et l’assureur de la société). Aucune à l’installation.';
const AVERTISSEMENT = 'Réduire la durée supprime aussitôt les comptes rendus signés dont la nouvelle échéance est passée.';
const REFUS = 'La durée supplémentaire de conservation des comptes rendus signés est un nombre entier d’années, de 0 à 10.';
const SUPER_ADMIN = 'Accès réservé au super administrateur';
const EN_LETTRES = ['aucune', 'un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans', 'six ans', 'sept ans', 'huit ans', 'neuf ans', 'dix ans'];
const enregistree = (ans: number) => `Durée supplémentaire de conservation des comptes rendus signés : ${EN_LETTRES[ans]}.`;
// Durée de la ligne du compte rendu signé, onglet « Conservation » (lib/conservationDonnees.ts).
const dureeCompteRenduSigne = (ans: number) => (ans === 0 ? 'Dix ans (règle des dix ans) ; aucune durée supplémentaire réglée' : `Dix ans (règle des dix ans), plus ${EN_LETTRES[ans]} de durée supplémentaire réglée`);

const chemin = (url: string) => new URL(url).pathname;
async function ouvrirJournal(page: Page) {
  const lecture = page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration' && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Journal', exact: true }).click();
  await lecture;
}
// Première ligne du tableau de l'onglet « Conservation » (compte rendu signé) : [donnée, durée, …].
async function ligneCompteRenduSigne(page: Page) {
  const lecture = page.waitForResponse((r) => chemin(r.url()) === '/api/journal-administration' && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Conservation', exact: true }).click();
  await lecture;
  const tableau = page.getByRole('table', { name: 'Durées de conservation des données' });
  await expect(tableau.getByRole('rowheader')).toHaveCount(13);
  return tableau.locator('tbody tr').first().evaluate((tr) => [...tr.querySelectorAll('th, td')].map((cellule) => (cellule.textContent ?? '').trim()));
}

test.describe('Administration, onglet « Journal » : durée supplémentaire des comptes rendus signés (lot C-a)', () => {
  // Cadrage, section 4, et C7. Le parcours prouve : formulaire du seul super administrateur, bornes du champ (0 et 10), aide et
  // avertissement affichés, enregistrement, message en lettres (« aucune » pour 0), valeur relue après rechargement, entrée du
  // journal (avant et après, date JJ-MM-AAAA), valeur actuelle dans l'onglet « Conservation », refus du serveur affiché, rien
  // d'enregistré sur un refus ; l'administrateur lit le journal sans le réglage, et l'API le lui refuse (droits API avant UI).
  // Lectures écartées : un réglage offert à l'administrateur ; un champ de 1 à 10 (0, valeur d'installation, ne se rétablirait
  // pas) ; une valeur affichée mais non enregistrée (perdue au rechargement) ; un refus 400 silencieux ; une valeur hors bornes
  // envoyée sans contrôle du navigateur ; l'onglet « Conservation » qui garderait « aucune durée supplémentaire » après le réglage.
  test('le super administrateur règle la durée supplémentaire des comptes rendus signés, de 0 à 10 ans, sous son aide et son avertissement : enregistrée, annoncée en lettres, relue après rechargement, journalisée et affichée dans l’onglet « Conservation » ; 11 et -1 retenus par le navigateur, 11 refusé par le serveur et le refus affiché ; un administrateur ne voit pas le réglage et l’API le lui refuse', async ({ allerSurPageAdmin, connexion, request, session }) => {
    const headers = { Authorization: `Bearer ${session.token}` };
    const suffixe = Date.now();
    const lire = async () => (await (await request.get(`${api}/journal-administration`, { headers })).json() as { conservationComptesRendusSupplementAns: number }).conservationComptesRendusSupplementAns;
    const avant = await lire();
    const cible = avant === 3 ? 4 : 3;
    const creation = await request.post(`${api}/users`, { headers, data: { email: `journal.comptes-rendus.e2e.${suffixe}@iris.test`, name: `Admin comptes rendus ${suffixe}`, role: 'ADMIN' } });
    expect(creation.ok(), await creation.text()).toBeTruthy();
    const admin = await creation.json() as { id: string };
    try {
      const page = await allerSurPageAdmin('/admin');
      await ouvrirJournal(page);
      const formulaire = page.getByRole('form', { name: FORMULAIRE });
      await expect(formulaire).toBeVisible();
      const champ = formulaire.getByLabel(/comptes rendus signés \(années\)$/);
      await expect(champ).toHaveAttribute('type', 'number');
      await expect(champ).toHaveValue(String(avant));
      await expect(champ).toHaveAttribute('min', '0');
      await expect(champ).toHaveAttribute('max', '10');
      await expect(formulaire.getByText(AIDE, { exact: true })).toBeVisible();
      await expect(formulaire.getByText(AVERTISSEMENT, { exact: true })).toBeVisible();
      const enregistrer = formulaire.getByRole('button', { name: 'Enregistrer la durée' });

      // Le navigateur retient 11 ans et -1 : aucune requête envoyée.
      const envois: string[] = [];
      page.on('request', (requete) => { if (requete.method() === 'PUT' && requete.url().endsWith('/api/journal-administration/conservation-comptes-rendus')) envois.push(requete.postData() ?? ''); });
      await champ.fill('11');
      await enregistrer.click();
      expect(await champ.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);
      await champ.fill('-1');
      await enregistrer.click();
      expect(await champ.evaluate((el: HTMLInputElement) => el.validity.rangeUnderflow)).toBe(true);
      expect(envois).toEqual([]);

      // Le serveur refuse ce que le navigateur aurait laissé passer : refus affiché, durée inchangée.
      await champ.fill('11');
      await formulaire.evaluate((form: HTMLFormElement) => { form.noValidate = true; });
      await enregistrer.click();
      await expect(page.getByRole('alert')).toHaveText(REFUS);
      await expect(page.getByRole('status')).toHaveCount(0);
      expect(envois).toEqual([JSON.stringify({ ans: '11' })]);
      expect(await lire()).toBe(avant);

      // Durée valide : enregistrée, annoncée en lettres, refus effacé, entrée au journal (avant et après, date JJ-MM-AAAA).
      await champ.fill(String(cible));
      await enregistrer.click();
      await expect(page.getByRole('status')).toHaveText(enregistree(cible));
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(await lire()).toBe(cible);
      const ligne = page.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: 'Conservation du journal' })
        .filter({ hasText: new RegExp(`comptes rendus signés \\(années\\) : ${avant}`) })
        .filter({ hasText: new RegExp(`comptes rendus signés \\(années\\) : ${cible}`) }).first();
      await expect(ligne).toBeVisible();
      await expect(ligne.locator('td').first()).toHaveText(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/);

      // Après rechargement, le champ relit la durée enregistrée ; l'onglet « Conservation » montre la valeur actuelle.
      await page.reload({ waitUntil: 'networkidle' });
      await ouvrirJournal(page);
      await expect(page.getByRole('form', { name: FORMULAIRE }).getByRole('spinbutton')).toHaveValue(String(cible));
      expect((await ligneCompteRenduSigne(page))[1]).toBe(dureeCompteRenduSigne(cible));

      // Retour à 0 (valeur d'installation, borne basse) : « aucune », et l'onglet « Conservation » le dit.
      await ouvrirJournal(page);
      const champRelu = page.getByRole('form', { name: FORMULAIRE }).getByRole('spinbutton');
      await expect(champRelu).toHaveValue(String(cible));
      await champRelu.fill('0');
      await page.getByRole('form', { name: FORMULAIRE }).getByRole('button', { name: 'Enregistrer la durée' }).click();
      await expect(page.getByRole('status')).toHaveText(enregistree(0));
      expect(await lire()).toBe(0);
      expect((await ligneCompteRenduSigne(page))[1]).toBe(dureeCompteRenduSigne(0));

      // Borne haute : 10 ans, admise.
      await ouvrirJournal(page);
      const champHaut = page.getByRole('form', { name: FORMULAIRE }).getByRole('spinbutton');
      await expect(champHaut).toHaveValue('0');
      await champHaut.fill('10');
      await page.getByRole('form', { name: FORMULAIRE }).getByRole('button', { name: 'Enregistrer la durée' }).click();
      await expect(page.getByRole('status')).toHaveText(enregistree(10));
      expect(await lire()).toBe(10);

      // Un administrateur lit le journal, sans le réglage ; l'API lui refuse le réglage (403), sans rien changer.
      const vueAdmin = await connexion(admin);
      await vueAdmin.goto('/admin', { waitUntil: 'networkidle' });
      await ouvrirJournal(vueAdmin);
      await expect(vueAdmin.getByRole('table', { name: 'Entrées du journal' })).toBeVisible();
      await expect(vueAdmin.getByRole('form', { name: FORMULAIRE })).toHaveCount(0);
      await expect(vueAdmin.getByRole('spinbutton')).toHaveCount(0);
      const refus = await request.put(`${api}/journal-administration/conservation-comptes-rendus`, { headers: { Authorization: `Bearer ${jetonPour(admin.id)}` }, data: { ans: 2 } });
      expect(refus.status()).toBe(403);
      expect((await refus.json() as { error: string }).error).toBe(SUPER_ADMIN);
      expect(await lire()).toBe(10);
    } finally {
      await request.put(`${api}/journal-administration/conservation-comptes-rendus`, { headers, data: { ans: avant } });
    }
  });
});
