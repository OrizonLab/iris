-- Retrait des anciennes règles générales de rémunération commerciale (lot (i) ; M8 du cadrage d'I-2, version 2, sur #1080 ;
-- annoncé à l'écran par le sous-lot I-3d, #1118). Barèmes, objectifs et primes se règlent par plan commercial (VersionPlanCommercial)
-- depuis I-1a ; ces colonnes n'ont plus d'effet sur un montant depuis la décision du 17-10-2026 (#159 : l'ancien calcul appliquait
-- des règles neutres, remunerationNeutre) ; seules GET et PUT /api/parametres/remuneration les lisaient encore. Restent : le libellé du barème réduit, le
-- fait générateur, le jour de coupure et le commercial obligatoire pour signer. Aucune donnée réelle (règle 4 de la méthode) :
-- les valeurs retirées ne sont pas reprises. Les entrées du journal REMUNERATION qui les citent gardent leurs instantanés.
ALTER TABLE "ParametresRemuneration"
  DROP COLUMN "baremeStandard",
  DROP COLUMN "baremeReduit",
  DROP COLUMN "objectifCaMensuel",
  DROP COLUMN "primeObjectifCa",
  DROP COLUMN "objectifMargeMensuel",
  DROP COLUMN "primeObjectifMarge",
  DROP COLUMN "primeSuiviAdministratif";
