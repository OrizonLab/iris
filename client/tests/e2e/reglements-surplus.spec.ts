import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Règlements : surplus annoncé » (#156, point 1 ; cadrage, amendements C3, N4, N5 et C5 du contrôle de cohérence de mode 1,
// 30-11-2026). L'écran Règlements reprend la règle du serveur telle qu'elle est aujourd'hui (choix par défaut de #155, jamais
// confirmé, question 2 du 30-11-2026 sans réponse : ce parcours ne la présume pas) : un surplus ne va sur une facture que si les
// autres factures du règlement sont couvertes. Avant le lot, l'écran annonçait « Trop-perçu … : elle sera réglée, avec un reste dû
// négatif. » et laissait envoyer un règlement que le serveur refusait (409).
//
// Parcours dans Chromium, par l'administration, libellés français, dates JJ-MM-AAAA, montants au format français :
//  1. un client a deux factures émises : F1 (1 × 100,00 € HT à 20 %, 120,00 € TTC, échéance du jour) puis F2 (1 × 1 000,00 € HT,
//     1 200,00 € TTC, échéance à 30 jours), dans cet ordre au tableau ;
//  2. 1 150,00 € reçus, 150,00 € sur F1 (surplus de 30,00 €), 1 000,00 € sur F2 (200,00 € encore dus) : le règlement est affecté en
//     entier, et pourtant le formulaire annonce, sans alerte, « Le surplus ne peut aller sur la facture F1 tant que la facture F2 de
//     ce règlement reste due. », n'annonce aucun trop-perçu, et refuse l'envoi (bouton désactivé, rien n'est envoyé, même par la
//     touche Entrée) ;
//  3. le même corps envoyé à l'API répond 409 au message affiché, caractère pour caractère, sans rien écrire ;
//  4. F2 vidée : le surplus redevient admis (la part nulle n'est pas envoyée), le trop-perçu est annoncé ;
//  5. F2 couverte exactement (1 200,00 €, 1 350,00 € reçus) : « Trop-perçu de 30,00 € sur la facture F1 : elle sera réglée, avec un
//     reste dû négatif. », envoi admis (201) ; F1 réglée avec un reste dû de −30,00 €, F2 réglée à 0,00 €.
// Les espaces des montants affichés (U+202F des milliers, U+00A0 avant « € ») sont nommés dans les expressions : avec une chaîne,
// Playwright ramènerait toute espace à l'espace ordinaire.

type Facture = { id: string; numero: string; totalTtc: number };
type ARegler = { factures: { id: string; resteDu: number; montantRegle: number }[] };
type FactureListee = { id: string; statut: string; resteDu: number | null; montantRegle: number | null };

// Jour civil JJ-MM-AAAA décalé de `jours` jours du calendrier.
const plusJours = (jour: string, jours: number) => {
  const [j, m, a] = jour.split('-').map(Number);
  const date = new Date(Date.UTC(a, m - 1, j + jours));
  const deux = (n: number) => String(n).padStart(2, '0');
  return `${deux(date.getUTCDate())}-${deux(date.getUTCMonth() + 1)}-${date.getUTCFullYear()}`;
};
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test.describe('Règlements — surplus annoncé avant l’envoi (#156, point 1)', () => {
  test('surplus sur une facture pendant qu’une autre reste due : message du serveur, aucun trop-perçu annoncé, envoi refusé ; même corps à l’API : 409 au même message ; seconde facture couverte : trop-perçu annoncé et règlement enregistré', async ({ allerSurPageAdmin, creerClient, apiAdmin, request, session }) => {
    await horsDuPassageDeMinuit();
    const headers = { Authorization: `Bearer ${session.token}` };
    const client = await creerClient('règlement surplus');
    const jour = dateDuJour();
    const emettre = async (libelle: string, prixUnitaireHt: number, dateEcheance: string) => {
      const brouillon = await request.post(`${api}/factures`, { headers, data: { clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `Surplus annoncé, ${libelle}`, dateEmission: jour, dateEcheance, lignes: [{ designation: `Contrôle ${libelle}`, quantite: 1, prixUnitaireHt, tauxTva: 20 }] } });
      expect(brouillon.ok(), await brouillon.text()).toBeTruthy();
      const emission = await request.post(`${api}/factures/${(await brouillon.json()).id}/emettre`, { headers });
      expect(emission.ok(), await emission.text()).toBeTruthy();
      return emission.json() as Promise<Facture>;
    };
    const f1 = await emettre('première facture', 100, jour);
    const f2 = await emettre('seconde facture', 1000, plusJours(jour, 30));
    expect([f1.totalTtc, f2.totalTtc]).toEqual([120, 1200]);
    const soldesARegler = async () => {
      const { factures } = await (await apiAdmin.get('/factures/a-regler')).json() as ARegler;
      return [f1, f2].map((f) => factures.filter((x) => x.id === f.id).map((x) => [x.resteDu, x.montantRegle]));
    };
    const reglementsDuClient = async () => (await (await apiAdmin.get(`/reglements?clientId=${client.id}`)).json() as { total: number }).total;
    expect(await soldesARegler()).toEqual([[[120, 0]], [[1200, 0]]]);

    const page = await allerSurPageAdmin(`/reglements?facture=${f1.id}`);
    const formulaire = page.getByRole('form', { name: 'Nouveau règlement' });
    const montant = formulaire.getByLabel('Montant reçu');
    const part1 = formulaire.getByRole('textbox', { name: `Montant affecté à la facture ${f1.numero}` });
    const part2 = formulaire.getByRole('textbox', { name: `Montant affecté à la facture ${f2.numero}` });
    const resume = formulaire.getByRole('status', { name: 'Affectation du règlement' });
    const refus = formulaire.getByTestId('surplus-refuse');
    const tropPercus = formulaire.getByText(/^Trop-perçu de/);
    const envoyer = formulaire.getByRole('button', { name: 'Enregistrer le règlement' });
    await expect(formulaire.getByLabel('Client du règlement')).toHaveValue(client.id);
    // Ordre du tableau (échéance la plus ancienne d'abord) : F1 puis F2, l'ordre de l'envoi que la règle suit.
    const lignes = formulaire.locator('tbody tr');
    await expect(lignes).toHaveCount(2);
    await expect(lignes.nth(0)).toContainText(f1.numero);
    await expect(lignes.nth(1)).toContainText(f2.numero);
    await expect(montant).toHaveValue('120,00');
    await expect(part1).toHaveValue('120,00');
    const dateSaisie = await formulaire.getByLabel('Date du règlement').inputValue();
    expect(dateSaisie).toMatch(/^\d{2}-\d{2}-\d{4}$/);

    // 2. Surplus sur F1, F2 encore due. Le règlement est affecté en entier (1 150,00 € sur 1 150,00 €) : seule la règle du surplus
    // bloque l'envoi. Lecture écartée (avant le lot) : « Trop-perçu de 30,00 € sur la facture F1 : elle sera réglée… », envoi possible.
    await montant.fill('1150');
    await part1.fill('150');
    await part2.fill('1000');
    await expect(resume).toHaveText(/^Affecté : 1 150,00 € sur 1 150,00 €$/);
    const message = `Le surplus ne peut aller sur la facture ${f1.numero} tant que la facture ${f2.numero} de ce règlement reste due.`;
    await expect(refus).toHaveText(message);
    // N4 : un paragraphe sans rôle d'alerte, et aucune alerte sur la page (lecture écartée : second role="alert").
    expect(await refus.getAttribute('role')).toBeNull();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(tropPercus).toHaveCount(0);
    await expect(formulaire.getByText(/elle sera réglée/)).toHaveCount(0);
    await expect(envoyer).toBeDisabled();
    // Rien n'est envoyé, même en validant le formulaire au clavier.
    const envois: string[] = [];
    page.on('request', (requete) => { if (requete.method() === 'POST' && new URL(requete.url()).pathname === '/api/reglements') envois.push(requete.url()); });
    await part2.press('Enter');
    await page.waitForTimeout(500);
    expect(envois).toEqual([]);

    // 3. Le corps que l'écran aurait envoyé (parts non nulles, deux décimales), envoyé à l'API : 409 au message affiché, au caractère
    // près, rien d'écrit.
    const texteEcran = await refus.textContent();
    expect(texteEcran).toBe(message);
    const corps = { clientId: client.id, dateReglement: dateSaisie, montant: '1150.00', moyen: 'VIREMENT', reference: '', affectations: [{ factureId: f1.id, montant: '150.00' }, { factureId: f2.id, montant: '1000.00' }] };
    const refusApi = await request.post(`${api}/reglements`, { headers, data: corps });
    expect(refusApi.status(), await refusApi.text()).toBe(409);
    expect((await refusApi.json()).error).toBe(texteEcran);
    expect(await soldesARegler()).toEqual([[[120, 0]], [[1200, 0]]]);
    expect(await reglementsDuClient()).toBe(0);
    await expect(refus).toHaveText(message);

    // 4. F2 vidée : la part nulle n'est pas envoyée et ne compte pas ; le surplus redevient admis, le trop-perçu est annoncé.
    await part2.fill('');
    await expect(refus).toHaveCount(0);
    await expect(tropPercus).toHaveText(new RegExp(`^Trop-perçu de 30,00 € sur la facture ${echapper(f1.numero)} : elle sera réglée, avec un reste dû négatif\\.$`));

    // 5. F2 couverte exactement : ni surplus ni due ; le surplus de F1 est admis, annoncé seul, et le règlement s'enregistre (201).
    await part2.fill('1200');
    await montant.fill('1350');
    await expect(resume).toHaveText(/^Affecté : 1 350,00 € sur 1 350,00 €$/);
    await expect(refus).toHaveCount(0);
    await expect(tropPercus).toHaveCount(1);
    await expect(tropPercus).toHaveText(new RegExp(`^Trop-perçu de 30,00 € sur la facture ${echapper(f1.numero)} : elle sera réglée, avec un reste dû négatif\\.$`));
    await expect(envoyer).toBeEnabled();
    const reference = `VIR surplus ${Date.now()}`;
    await formulaire.getByLabel('Référence du règlement').fill(reference);
    const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/reglements');
    await envoyer.click();
    expect((await reponse).status()).toBe(201);
    await expect(page.getByRole('status').filter({ hasText: /^Règlement de 1 350,00 € enregistré pour / })).toHaveText(`Règlement de 1 350,00 € enregistré pour ${client.raisonSociale}.`);
    const ligne = page.getByRole('table', { name: 'Règlements enregistrés' }).locator('tr', { hasText: reference });
    await expect(ligne).toContainText(new RegExp(`${echapper(f1.numero)} : 150,00 €`));
    await expect(ligne).toContainText(new RegExp(`${echapper(f2.numero)} : 1 200,00 €`));
    // En base : les deux factures sortent de la liste « à régler » ; F1 réglée avec un trop-perçu de 30,00 € (reste dû −30,00 €), F2
    // réglée à 0,00 €. Lecture écartée : surplus réparti sur F2 (F1 à 0,00 €, F2 à −30,00 €).
    expect(await soldesARegler()).toEqual([[], []]);
    const liste = await (await apiAdmin.get('/factures')).json() as FactureListee[];
    expect([f1, f2].map((f) => liste.filter((x) => x.id === f.id).map((x) => [x.statut, x.resteDu, x.montantRegle]))).toEqual([[['REGLEE', -30, 150]], [['REGLEE', 0, 1200]]]);
    expect(await reglementsDuClient()).toBe(1);
  });
});
