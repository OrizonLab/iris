// Libellés des catégories de TVA d'un cas de TVA à 0 % (lot FE-2b-2 ; cadrage, § 2.5). Copie exacte de
// LIBELLES_CATEGORIES_CAS du serveur (server/src/domaines/tvaZeroUnites/metier.ts), comparée à lui par un test, comme les
// pays : l'assistante technique, qui ne lit pas /api/listes-officielles, en a besoin pour le panneau « Lignes et TVA ».
// Une catégorie s'affiche toujours « libellé (code) », jamais par son code seul.
export const LIBELLES_CATEGORIES_CAS: Readonly<Record<string, string>> = {
  E: 'Exonération',
  AE: 'Autoliquidation',
  K: 'Livraison intracommunautaire',
  G: 'Export',
  O: 'Hors champ',
  Z: 'Taux zéro',
};

export const libelleCategorie = (code: string) => `${LIBELLES_CATEGORIES_CAS[code] ?? code} (${code})`;
