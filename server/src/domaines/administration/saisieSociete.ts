// Refus de saisie de la société, rendu en 400 avec son message par PUT /api/company ; toute autre erreur y répond 500.
// Module sans dépendance : couleursInterface.ts le lève, et le test unitaire du client (client/tests/couleursInterface.test.ts)
// importe ce module du serveur tel quel, sans les dépendances du serveur (@prisma/client, absent du travail « Frontend — build
// et lint » de la CI). identiteFiscale.ts le réexporte pour les modules qui l'importent de ce fichier.
export class SaisieSocieteInvalide extends Error {}
