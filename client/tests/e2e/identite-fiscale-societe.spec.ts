import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './fixtures';

// Lot FE-1a, identité fiscale de la société, écran Société (cadrage FE-1, version 2 du 05-12-2026, « FE-1a », « Écrans » et
// « Tests » : « Playwright sur l'écran Société : saisie, rechargement, refus affiché, lecture seule pour un ADMIN »). Critère 1 :
// « Le SUPERADMIN enregistre chaque champ, qui est relu à l'identique après rechargement (date en JJ-MM-AAAA) » ; critère 2 :
// refus nommant le champ ; critère 4 et choix par défaut 2, à confirmer : l'IBAN et le BIC sont lus par l'administration. Écran :
// « Section « Identité fiscale » [...] en lecture seule hors SUPERADMIN. Listes avec « Non renseigné » pour la catégorie
// (« Grande entreprise », « Entreprise de taille intermédiaire (ETI) », « PME », « Micro-entreprise »), [...] l'option pour les
// débits et le moyen de paiement. Date en JJ-MM-AAAA, libellée « Date d'obligation d'émission électronique ». » Préremplissage
// depuis le registre : « il copie aussi le SIREN ». Textes conservés : l'aide « Raison sociale, SIRET, adresse, code postal et
// ville sont exigés pour émettre une facture » et la région « Logo des documents » (documents-emetteur.spec.ts:52-56).
//
// La base E2E est partagée par tous les parcours, qui posent un SIRET sans SIREN (fixtures.ts) : chaque parcours rend à la
// société son SIRET et vide les champs nouveaux, même en cas d'échec, pour qu'aucun SIREN laissé ne fasse refuser leur SIRET.
const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const SIRET = '84584584500017';
const SIREN = '845845845';
// Refus de l'IBAN de la société (lot FE-2d-2, cadrage v2, § 2.3 : REFUS_IBAN_SOCIETE).
const REFUS_IBAN = 'L’IBAN de la société est mal formé ou sa clé est fausse : 2 lettres de pays, 2 chiffres de clé, puis le numéro de compte (15 à 34 caractères en tout).';
// Aides de l'IBAN et du BIC (cadrage v2, § 2.3 : « IBAN et BIC « contrôlés (format et clé de l'IBAN) » »), textes de
// IdentiteFiscaleSociete.tsx.
const AIDE_IBAN = 'Contrôlé par sa clé. Lu ici par l’administration seule. Copié sur chaque facture émise quand le moyen attendu est le virement, il se lit avec la facture.';
const AIDE_BIC = '8 ou 11 caractères. Lu ici par l’administration seule. Copié sur chaque facture émise quand le moyen attendu est le virement, il se lit avec la facture.';
// Aides de l'option pour les débits (lot CR-S1 : K-1b Q5 C et QN-3 de Nelson du 13-12-2026), textes de IdentiteFiscaleSociete.tsx.
const AIDE_DEBITS = 'À renseigner pour émettre une facture d’échéance d’un contrat récurrent ; avec « Oui », écrivez dans les mentions légales la mention « Option pour le paiement de la taxe d’après les débits » ; avec « Non », retirez-la.';
const AIDE_DATE_EFFET_DEBITS = 'L’option s’applique aux opérations réalisées à compter du premier jour du mois qui suit celui où elle a été exercée (BOI-TVA-BASE-20-50-10 § 50).';
const VIDES = {
  siren: '', categorieEntreprise: null, dateObligation: null, optionDebits: null, adresseReceptionStatuts: '', adresseReceptionFactures: '',
  iban: '', bic: '', moyenPaiementAttendu: null,
};

type Societe = Record<string, unknown> & { siret: string | null };

async function lireSociete(request: APIRequestContext, token: string) {
  const reponse = await request.get(`${api}/company`, { headers: { Authorization: `Bearer ${token}` } });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json() as Promise<Societe>;
}

async function ecrireSociete(request: APIRequestContext, token: string, data: Record<string, unknown>) {
  const reponse = await request.put(`${api}/company`, { headers: { Authorization: `Bearer ${token}` }, data });
  expect(reponse.ok(), await reponse.text()).toBeTruthy();
  return reponse.json() as Promise<Societe>;
}

// Société de départ : SIRET connu, champs nouveaux vides ; rendue à la fin avec son SIRET d'avant.
async function avecSociete(request: APIRequestContext, token: string, parcours: () => Promise<void>) {
  const avant = await lireSociete(request, token);
  try {
    await ecrireSociete(request, token, { ...VIDES, siret: SIRET });
    await parcours();
  } finally {
    await ecrireSociete(request, token, { ...VIDES, siret: avant.siret ?? '' });
  }
}

const section = (page: Page) => page.getByRole('region', { name: 'Identité fiscale' });

test.describe('Identité fiscale de la société (FE-1a)', () => {
  test('le super administrateur saisit l’identité fiscale, la relit à l’identique après rechargement, date en JJ-MM-AAAA', async ({ allerSurPageAdmin, request, session }) => {
    await avecSociete(request, session.token, async () => {
      const page = await allerSurPageAdmin('/societe');
      const fiscal = section(page);
      await expect(fiscal.getByRole('heading', { name: 'Identité fiscale' })).toBeVisible();
      // Textes conservés de l'écran (documents-emetteur.spec.ts:52-56).
      await expect(page.getByText(/Raison sociale, SIRET, adresse, code postal et ville sont exigés pour émettre une facture/)).toBeVisible();
      await expect(page.getByRole('region', { name: 'Logo des documents' })).toBeVisible();
      // Listes avec « Non renseigné », libellés français, sans code brut.
      const categorie = fiscal.getByLabel('Catégorie d’entreprise');
      await expect(categorie.locator('option')).toHaveText(['Non renseigné', 'Grande entreprise', 'Entreprise de taille intermédiaire (ETI)', 'PME', 'Micro-entreprise']);
      const debits = fiscal.getByLabel('Option pour les débits');
      await expect(debits.locator('option')).toHaveText(['Non renseigné', 'Oui', 'Non']);
      // Aides du réglage, lues comme description du champ (aria-describedby) : K-1b Q5, réponse C de Nelson du 13-12-2026 (avec
      // « Oui », la mention de l'option s'écrit dans les mentions légales, l'émission n'est plus refusée), et QN-3, réponse
      // « recommandée » de Nelson du 13-12-2026 (date d'effet, qui ne dit que sa source) ; lot CR-S1. L'ancienne aide (« leur
      // émission attend le choix du texte de la mention ») a disparu.
      await expect(debits).toHaveAccessibleDescription(`${AIDE_DEBITS} ${AIDE_DATE_EFFET_DEBITS}`);
      await expect(fiscal.getByText(AIDE_DEBITS, { exact: true })).toBeVisible();
      await expect(fiscal.getByText(AIDE_DATE_EFFET_DEBITS, { exact: true })).toBeVisible();
      await expect(fiscal.getByText(/attend le choix du texte de la mention/)).toHaveCount(0);
      const moyen = fiscal.getByLabel('Moyen de paiement attendu');
      await expect(moyen.locator('option')).toHaveText(['Non renseigné', 'Virement', 'Chèque', 'Carte', 'Prélèvement', 'Espèces']);
      for (const liste of [categorie, debits, moyen]) await expect(liste).toHaveValue('');
      const date = fiscal.getByLabel('Date d’obligation d’émission électronique');
      await expect(date).toHaveAttribute('placeholder', 'JJ-MM-AAAA');
      // Le régime de TVA attend sa liste de valeurs (Q2) : aucun champ.
      await expect(fiscal.getByText(/régime de TVA/i)).toHaveCount(0);

      // Saisie mise en forme (espaces, minuscules) : le serveur la normalise. Option à « Non », distincte de « Non renseigné ».
      await fiscal.getByLabel('SIREN').fill('845 845 845');
      await categorie.selectOption({ label: 'Micro-entreprise' });
      await date.fill('05-09-2027');
      await debits.selectOption({ label: 'Non' });
      await fiscal.getByLabel('Adresse de réception des statuts (BT-34)').fill('845845845_STATUTS');
      await fiscal.getByLabel('Adresse de réception des factures').fill('845845845_FACTURES');
      await fiscal.getByLabel('IBAN').fill('fr76 3000 6000 0112 3456 7890 189');
      await fiscal.getByLabel('BIC').fill('agri frpp 882');
      await moyen.selectOption({ label: 'Prélèvement' });
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText('Identité de la société enregistrée.')).toBeVisible();

      await page.reload({ waitUntil: 'networkidle' });
      const relu = section(page);
      await expect(relu.getByLabel('SIREN')).toHaveValue(SIREN);
      await expect(relu.getByLabel('Catégorie d’entreprise').locator('option:checked')).toHaveText('Micro-entreprise');
      // Lectures écartées : 04-09-2027 (date relue dans un fuseau) et 09-05-2027 (jour et mois inversés).
      await expect(relu.getByLabel('Date d’obligation d’émission électronique')).toHaveValue('05-09-2027');
      await expect(relu.getByLabel('Option pour les débits').locator('option:checked')).toHaveText('Non');
      await expect(relu.getByLabel('Adresse de réception des statuts (BT-34)')).toHaveValue('845845845_STATUTS');
      await expect(relu.getByLabel('Adresse de réception des factures')).toHaveValue('845845845_FACTURES');
      await expect(relu.getByLabel('IBAN')).toHaveValue('FR7630006000011234567890189');
      await expect(relu.getByLabel('BIC')).toHaveValue('AGRIFRPP882');
      await expect(relu.getByLabel('Moyen de paiement attendu').locator('option:checked')).toHaveText('Prélèvement');

      const societe = await lireSociete(request, session.token);
      expect([societe.siren, societe.categorieEntreprise, String(societe.dateObligation).slice(0, 10), societe.optionDebits, societe.iban, societe.bic, societe.moyenPaiementAttendu])
        .toEqual([SIREN, 'MICRO', '2027-09-05', false, 'FR7630006000011234567890189', 'AGRIFRPP882', 'PRELEVEMENT']);

      // Une liste remise sur « Non renseigné » efface la valeur.
      await relu.getByLabel('Option pour les débits').selectOption({ label: 'Non renseigné' });
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText('Identité de la société enregistrée.')).toBeVisible();
      expect((await lireSociete(request, session.token)).optionDebits).toBeNull();
    });
  });

  test('un SIREN mal formé ou qui contredit le SIRET est refusé : l’écran affiche le refus du serveur et rien n’est enregistré', async ({ allerSurPageAdmin, request, session }) => {
    await avecSociete(request, session.token, async () => {
      const page = await allerSurPageAdmin('/societe');
      const fiscal = section(page);
      await fiscal.getByLabel('SIREN').fill('84584584');
      await fiscal.getByLabel('IBAN').fill('FR7630006000011234567890189');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText('Le SIREN de la société doit contenir 9 chiffres.')).toBeVisible();
      await expect(page.getByText('Identité de la société enregistrée.')).toHaveCount(0);
      // SIREN de 9 chiffres, mais le SIRET enregistré commence par un autre (BR-FR-09).
      await fiscal.getByLabel('SIREN').fill('912912912');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText('Le SIRET de la société doit commencer par son SIREN (ses 9 premiers chiffres) : corrigez le SIRET ou le SIREN.')).toBeVisible();
      const societe = await lireSociete(request, session.token);
      expect([societe.siren, societe.iban, societe.siret]).toEqual([null, null, SIRET]);
      // La saisie reste à l'écran pour être corrigée.
      await expect(fiscal.getByLabel('SIREN')).toHaveValue('912912912');
    });
  });

  // Lot FE-2d-2 (Q4 A (1), cadrage v2, § 2.3 et critère 4 : « IBAN à clé fausse, trop court, à caractère interdit : 400 ») :
  // l'écran affiche le refus du serveur tel quel (message cité par le cadrage), rien n'est enregistré et la saisie reste à
  // corriger ; corrigé, l'IBAN est enregistré normalisé. Les cas de forme et de longueur sont prouvés par
  // identite-fiscale-societe.test.mjs.
  test('un IBAN à clé fausse est refusé : les aides disent que l’IBAN et le BIC sont contrôlés, l’écran affiche le refus du serveur, rien n’est enregistré, et l’IBAN corrigé est enregistré', async ({ allerSurPageAdmin, request, session }) => {
    await avecSociete(request, session.token, async () => {
      const page = await allerSurPageAdmin('/societe');
      const fiscal = section(page);
      await expect(fiscal.getByLabel('IBAN')).toHaveAccessibleDescription(AIDE_IBAN);
      await expect(fiscal.getByLabel('BIC')).toHaveAccessibleDescription(AIDE_BIC);
      await fiscal.getByLabel('IBAN').fill('fr76 3000 6000 0112 3456 7890 188');
      const reponse = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/company');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      expect((await reponse).status()).toBe(400);
      await expect(page.getByText(REFUS_IBAN, { exact: true })).toBeVisible();
      await expect(page.getByText('Identité de la société enregistrée.')).toHaveCount(0);
      expect((await lireSociete(request, session.token)).iban).toBeNull();
      await expect(fiscal.getByLabel('IBAN')).toHaveValue('fr76 3000 6000 0112 3456 7890 188');
      await fiscal.getByLabel('IBAN').fill('fr76 3000 6000 0112 3456 7890 189');
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await expect(page.getByText('Identité de la société enregistrée.')).toBeVisible();
      expect((await lireSociete(request, session.token)).iban).toBe('FR7630006000011234567890189');
    });
  });

  test('un administrateur voit l’identité fiscale en lecture seule, IBAN et BIC compris, sans pouvoir l’enregistrer', async ({ connexion, request, session }) => {
    const suffixe = Date.now();
    const creation = await request.post(`${api}/users`, { headers: { Authorization: `Bearer ${session.token}` }, data: { email: `fe1a.admin.${suffixe}@iris.test`, name: `Administrateur FE-1a ${suffixe}`, role: 'ADMIN' } });
    expect(creation.ok(), await creation.text()).toBeTruthy();
    const administrateur = await creation.json() as { id: string };
    await avecSociete(request, session.token, async () => {
      await ecrireSociete(request, session.token, {
        siren: SIREN, categorieEntreprise: 'ETI', dateObligation: '01-10-2027', optionDebits: true, adresseReceptionStatuts: '845845845_STATUTS',
        adresseReceptionFactures: '845845845_FACTURES', iban: 'FR1420041010050500013M02606', bic: 'BNPAFRPPXXX', moyenPaiementAttendu: 'CHEQUE',
      });
      const page = await connexion(administrateur);
      await page.goto('/societe', { waitUntil: 'networkidle' });
      const fiscal = section(page);
      await expect(fiscal.getByRole('heading', { name: 'Identité fiscale' })).toBeVisible();
      const attendus: Array<[string, string]> = [
        ['SIREN', SIREN], ['Date d’obligation d’émission électronique', '01-10-2027'], ['Adresse de réception des statuts (BT-34)', '845845845_STATUTS'],
        ['Adresse de réception des factures', '845845845_FACTURES'], ['IBAN', 'FR1420041010050500013M02606'], ['BIC', 'BNPAFRPPXXX'],
      ];
      for (const [libelle, valeur] of attendus) {
        await expect(fiscal.getByLabel(libelle)).toHaveValue(valeur);
        await expect(fiscal.getByLabel(libelle)).toBeDisabled();
      }
      for (const [libelle, texte] of [['Catégorie d’entreprise', 'Entreprise de taille intermédiaire (ETI)'], ['Option pour les débits', 'Oui'], ['Moyen de paiement attendu', 'Chèque']]) {
        await expect(fiscal.getByLabel(libelle).locator('option:checked')).toHaveText(texte);
        await expect(fiscal.getByLabel(libelle)).toBeDisabled();
      }
      await expect(page.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0);
      await expect(page.getByText('Seul un super administrateur peut modifier ces informations.')).toBeVisible();
    });
  });

  test('le préremplissage depuis le registre des entreprises copie aussi le SIREN, sans rien enregistrer', async ({ allerSurPageAdmin, request, session }) => {
    await avecSociete(request, session.token, async () => {
      const page = await allerSurPageAdmin('/societe');
      // Registre simulé dans le navigateur : aucune requête vers l'API publique des entreprises.
      await page.route('**/api/registry/companies?**', (route) => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ companies: [{ siren: '912912912', siret: '91291291200028', raisonSociale: 'Registre FE-1a', nomCommercial: null, adresse: '1 rue du Registre', codePostal: '14000', ville: 'Caen', etatAdministratif: 'A' }] }),
      }));
      await page.getByPlaceholder('Nom de la société ou SIREN').fill('912912912');
      await page.getByRole('button', { name: 'Rechercher' }).click();
      await page.getByRole('listitem').filter({ hasText: 'Registre FE-1a' }).getByRole('button', { name: 'Utiliser' }).click();
      await expect(page.getByText('Fiche préremplie depuis le registre. Vérifiez puis enregistrez.')).toBeVisible();
      await expect(section(page).getByLabel('SIREN')).toHaveValue('912912912');
      expect((await lireSociete(request, session.token)).siren).toBeNull();
    });
  });
});
