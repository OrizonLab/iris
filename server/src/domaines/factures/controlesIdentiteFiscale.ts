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
