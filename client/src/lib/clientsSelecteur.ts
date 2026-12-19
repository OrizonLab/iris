// Réponse allégée de GET /api/clients (`vue=selecteur` : identifiant et raison sociale seuls) pour les
// sélecteurs de client, qui n'emploient rien d'autre. `q` reste en tête de la requête de recherche.
// `desactives` (gel en cas de litige, lot C-b de la conservation) : la route rend alors les seuls clients désactivés.
export const cheminClientsSelecteur = (q?: string, desactives = false) => {
  const chemin = q ? `/clients?q=${encodeURIComponent(q)}&vue=selecteur` : '/clients?vue=selecteur';
  return desactives ? `${chemin}&actif=false` : chemin;
};
