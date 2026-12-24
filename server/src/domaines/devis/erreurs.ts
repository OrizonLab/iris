import type express from 'express';
import { IdentiteEmetteurIncompleteError } from '../documents/identite';
import { IdentiteClientIncompleteError } from '../documents/identiteClient';
import { SaisieEnvoiInvalideError } from '../documents/envois';
import { SaisieContratRecurrentInvalide } from '../contratsRecurrents/metier';
import { DevisConflitError, DevisDroitError, DevisIntrouvableError, DevisSaisieError } from './metier';
import { TempsPasseConflitError, TempsPasseSaisieError } from './tempsPasse';
import { ForfaitSaisieError } from './forfaitMainOeuvre';

// Réponse d'erreur commune aux routes des devis (./routes.ts) et à leur conversion (./conversion.ts).
export function devisErreur(res: express.Response, error: unknown) {
  if (error instanceof DevisIntrouvableError) return res.status(404).json({ error: error.message });
  // SaisieContratRecurrentInvalide : conditions et lignes de l'abonnement du devis, lues comme celles d'un contrat (./abonnement.ts).
  if (error instanceof DevisSaisieError || error instanceof TempsPasseSaisieError || error instanceof ForfaitSaisieError || error instanceof SaisieContratRecurrentInvalide) return res.status(400).json({ error: error.message });
  if (error instanceof DevisConflitError || error instanceof TempsPasseConflitError) return res.status(409).json({ error: error.message });
  if (error instanceof DevisDroitError) return res.status(403).json({ error: error.message });
  if (error instanceof IdentiteEmetteurIncompleteError || error instanceof IdentiteClientIncompleteError) return res.status(409).json({ error: error.message });
  if (error instanceof SaisieEnvoiInvalideError) return res.status(400).json({ error: error.message });
  if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ error: 'Une révision concurrente vient d’être créée, réessayez.' });
  console.error('Devis:', error); return res.status(500).json({ error: 'Opération devis impossible.' });
}
