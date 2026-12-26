-- Horaires de la société (lot J-1 ; réponse de Nelson du 26-12-2026 à la carte Q-J-4, « Faut-il distinguer les heures de nuit,
-- de week-end et fériées ? » : « Non », « Les horaires servent au planning : heures proposées, jours non ouvrés et fériés
-- grisés. »). Matin et après-midi, début et fin au format HH:MM ; chaque plage entière ou vide ; vides à l'installation
-- (comportement d'avant le lot, règle permanente 1). Ils ne servent qu'à proposer des heures au planning (src/commun/horaires.ts).
ALTER TABLE "Parametres"
  ADD COLUMN "horaireMatinDebut" TEXT,
  ADD COLUMN "horaireMatinFin" TEXT,
  ADD COLUMN "horaireApresMidiDebut" TEXT,
  ADD COLUMN "horaireApresMidiFin" TEXT;

ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_horaires_check" CHECK (
  ("horaireMatinDebut" IS NULL OR "horaireMatinDebut" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("horaireMatinFin" IS NULL OR "horaireMatinFin" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("horaireApresMidiDebut" IS NULL OR "horaireApresMidiDebut" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("horaireApresMidiFin" IS NULL OR "horaireApresMidiFin" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND (("horaireMatinDebut" IS NULL) = ("horaireMatinFin" IS NULL))
  AND (("horaireApresMidiDebut" IS NULL) = ("horaireApresMidiFin" IS NULL))
  AND ("horaireMatinDebut" IS NULL OR "horaireMatinDebut" < "horaireMatinFin")
  AND ("horaireApresMidiDebut" IS NULL OR "horaireApresMidiDebut" < "horaireApresMidiFin")
  AND ("horaireMatinFin" IS NULL OR "horaireApresMidiDebut" IS NULL OR "horaireMatinFin" <= "horaireApresMidiDebut")
);
