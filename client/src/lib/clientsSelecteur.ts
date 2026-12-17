// Réponse allégée de GET /api/clients (`vue=selecteur` : identifiant et raison sociale seuls) pour les
// sélecteurs de client, qui n'emploient rien d'autre. `q` reste en tête de la requête de recherche.
export const cheminClientsSelecteur = (q?: string) => (q ? `/clients?q=${encodeURIComponent(q)}&vue=selecteur` : '/clients?vue=selecteur');
