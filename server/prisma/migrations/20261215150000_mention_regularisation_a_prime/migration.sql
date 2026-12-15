-- Lot « contrats récurrents, suites », CR-S1 : valeur par défaut de la mention de régularisation de fin d'année au texte
-- (a') de l'avis de l'expert-comptable sur #821, retenu par Nelson le 13-12-2026 (K-1b Q2, « Q2: a' »). Valeur par défaut
-- seulement : aucune ligne existante n'est réécrite (règle 4 de la méthode, aucune donnée réelle) ; le texte reste un
-- paramètre modifiable (PUT /api/parametres), copié sur la facture à son émission.
ALTER TABLE "Parametres" ALTER COLUMN "mentionRegularisation" SET DEFAULT 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de {prix annuel} HT et les autres échéances de l’année.';
