import type { PrismaClient } from '@prisma/client';
import { TYPES_CLIENT_SIREN_EXIGE } from '../clients/metier';

// --- Identité fiscale de la société dans « Prêt à facturer » (lot FE-1a) ---
// Données de la société que la fiche FE-1 (docs/FACTURATION-ELECTRONIQUE-CIBLE.md, « Paramètres ») veut saisies, sans
// valeur par défaut, avant l'activation du connecteur de facturation électronique (FE-4). Jusque-là, Iris se comporte
// comme aujourd'hui (section 13, choix par défaut 3) : le contrôle est non bloquant, et l'émission d'une facture ne les
// exige pas. Le régime de TVA, que la fiche nomme aussi, s'ajoutera à la liste avec son champ, quand sa liste de valeurs
// sera décidée (question Q2) : neuf champs sur les dix de la fiche sont contrôlés aujourd'hui.

type IdentiteFiscaleLue = {
  siren?: string | null; categorieEntreprise?: string | null; dateObligation?: Date | string | null; optionDebits?: boolean | null;
  adresseReceptionStatuts?: string | null; adresseReceptionFactures?: string | null; iban?: string | null; bic?: string | null;
  moyenPaiementAttendu?: string | null;
};

// Champs et libellés, dans l'ordre de la fiche.
export const CHAMPS_IDENTITE_FISCALE = [
  ['siren', 'SIREN'],
  ['optionDebits', 'option pour les débits'],
  ['categorieEntreprise', 'catégorie d’entreprise'],
  ['dateObligation', 'date d’obligation d’émission électronique'],
  ['adresseReceptionStatuts', 'adresse de réception des statuts (BT-34)'],
  ['adresseReceptionFactures', 'adresse de réception des factures'],
  ['iban', 'IBAN'],
  ['bic', 'BIC'],
  ['moyenPaiementAttendu', 'moyen de paiement attendu'],
] as const;

// Un champ est renseigné quand il porte une valeur : un texte non vide, une date, ou l'option pour les débits à oui comme
// à non (seul `null` vaut « non renseignée »).
function renseigne(valeur: unknown): boolean {
  if (typeof valeur === 'string') return valeur.trim() !== '';
  if (typeof valeur === 'boolean') return true;
  return valeur instanceof Date;
}

export function champsIdentiteFiscaleManquants(societe: IdentiteFiscaleLue | null | undefined): string[] {
  return CHAMPS_IDENTITE_FISCALE.filter(([cle]) => !renseigne(societe?.[cle])).map(([, libelle]) => libelle);
}

// Contrôle que l'activation du connecteur (FE-4) reprendra : la société est prête quand chaque champ de la fiche est
// renseigné. Critère de la fiche, « une société sans SIREN ne peut pas activer le connecteur » : partiel dans FE-1, qui ne
// livre que ce contrôle ; FE-4 y ajoutera le régime de TVA avec son champ (question Q2).
export function societePretePourConnecteur(societe: IdentiteFiscaleLue | null | undefined): { pret: boolean; manquants: string[] } {
  const manquants = champsIdentiteFiscaleManquants(societe);
  return { pret: manquants.length === 0, manquants };
}

// Contrôle de « Prêt à facturer » (GET /api/facturation/prete-a-facturer), toujours non bloquant : `pret` du diagnostic
// n'en tient pas compte.
export function controleIdentiteFiscale(societe: IdentiteFiscaleLue | null | undefined) {
  const { pret, manquants } = societePretePourConnecteur(societe);
  return {
    cle: 'IDENTITE_FISCALE',
    bloquant: false,
    pret,
    libelle: 'Identité fiscale (facturation électronique)',
    detail: pret
      ? 'SIREN, option pour les débits, catégorie, date d’obligation, adresses de réception, IBAN, BIC et moyen de paiement sont renseignés. Le régime de TVA, dont la liste de valeurs reste à décider, n’est pas encore demandé.'
      : `À renseigner avant l’activation de la facturation électronique, sans bloquer l’émission : ${manquants.join(', ')}. Le régime de TVA, dont la liste de valeurs reste à décider, n’est pas encore demandé.`,
    route: '/societe',
  };
}

// --- Identité des clients dans « Prêt à facturer » (lot FE-1c) ---
// Contrôle `IDENTITE_CLIENTS`, toujours non bloquant (section 13, choix par défaut 3 ; choix par défaut 17 du cadrage, à
// confirmer) : il compte les clients actifs auxquels manque une donnée de la fiche FE-1, sans rien exiger à l'émission.
//   - sans SIREN, selon la règle d'émission en vigueur (réponse Q1 A de Nelson du 13-12-2026, lot FE-2d-2 : clients « B2B
//     France » et « Entité publique ») ; leur facture est d'ailleurs refusée à l'émission (documents/identiteClient.ts) ;
//   - de type « B2B France » sans adresse électronique de facturation (EX-14, BR-FR-12).
// Aucune autre donnée n'est attendue par type (points 5 et 6 de la question Q4, non retenus par la réponse A) : ni la TVA d'un
// client B2B UE, ni l'adresse d'une entité publique.
export type ComptesIdentiteClients = { sansSiren: number; b2bFranceSansAdresseFacturation: number };

export function controleIdentiteClientsDepuisComptes({ sansSiren, b2bFranceSansAdresseFacturation }: ComptesIdentiteClients) {
  const pret = sansSiren === 0 && b2bFranceSansAdresseFacturation === 0;
  const manques = [
    sansSiren ? `${sansSiren} client(s) actif(s) « B2B France » ou « Entité publique » sans SIREN (l’émission de leurs factures est refusée tant que le SIREN manque)` : null,
    b2bFranceSansAdresseFacturation ? `${b2bFranceSansAdresseFacturation} client(s) actif(s) « B2B France » sans adresse électronique de facturation` : null,
  ].filter(Boolean);
  return {
    cle: 'IDENTITE_CLIENTS',
    bloquant: false,
    pret,
    libelle: 'Identité des clients (facturation électronique)',
    detail: pret
      ? 'Les clients actifs « B2B France » et « Entité publique » portent un SIREN, et les clients « B2B France » une adresse électronique de facturation.'
      : `À compléter sur la fiche client avant l’activation de la facturation électronique : ${manques.join(' ; ')}.`,
    route: '/clients',
  };
}

export async function controleIdentiteClients(db: Pick<PrismaClient, 'client'>) {
  const [sansSiren, b2bFranceSansAdresseFacturation] = await Promise.all([
    db.client.count({ where: { actif: true, typeClient: { in: [...TYPES_CLIENT_SIREN_EXIGE] }, OR: [{ siren: null }, { siren: '' }] } }),
    db.client.count({ where: { actif: true, typeClient: 'B2B_FRANCE', OR: [{ adresseFacturationElectronique: null }, { adresseFacturationElectronique: '' }] } }),
  ]);
  return controleIdentiteClientsDepuisComptes({ sansSiren, b2bFranceSansAdresseFacturation });
}
