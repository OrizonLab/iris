-- Couleurs paramétrables de l'interface (réponse de Nelson du 13-12-2026, « possibilité de parametrer les couleurs de maniere
-- basique » ; lot choisi par Nelson le 18-12-2026). Trois réglages facultatifs, sans valeur par défaut : NULL = couleur d'Iris
-- pour ce jeton (règle permanente 1, comportement d'avant le lot). Forme gardée par la base (#rrggbb, minuscules) ; le
-- contraste minimal avec le blanc (et, pour la couleur foncée, avec le fond gris des boutons secondaires) est contrôlé par
-- PUT /api/company (src/domaines/administration/couleursInterface.ts). Ces couleurs ne servent qu'à l'écran : ni les PDF ni
-- les identités figées ne les lisent.
ALTER TABLE "CompanySettings"
  ADD COLUMN "couleurInterfaceFoncee" TEXT,
  ADD COLUMN "couleurInterfacePrincipale" TEXT,
  ADD COLUMN "couleurInterfaceAccent" TEXT;

ALTER TABLE "CompanySettings"
  ADD CONSTRAINT "CompanySettings_couleurInterfaceFoncee_check" CHECK ("couleurInterfaceFoncee" ~ '^#[0-9a-f]{6}$'),
  ADD CONSTRAINT "CompanySettings_couleurInterfacePrincipale_check" CHECK ("couleurInterfacePrincipale" ~ '^#[0-9a-f]{6}$'),
  ADD CONSTRAINT "CompanySettings_couleurInterfaceAccent_check" CHECK ("couleurInterfaceAccent" ~ '^#[0-9a-f]{6}$');
