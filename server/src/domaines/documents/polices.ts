import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Polices incorporées au PDF/A-3 du Factur-X (lot FE-3b ; server/polices/LISEZMOI.md). PDF/A exige des polices incorporées,
// alors que les PDF d'Iris emploient les polices standard de PDFKit, non incorporées. Liberation Sans et Liberation Mono
// (SIL OFL 1.1) ont les métriques d'Helvetica et de Courier : enregistrées sous ces noms, elles gardent la mise en page du PDF
// de la facture sans toucher à son code de rendu.
export const POLICES_INCORPOREES = {
  Helvetica: 'LiberationSans-Regular.ttf',
  'Helvetica-Bold': 'LiberationSans-Bold.ttf',
  Courier: 'LiberationMono-Regular.ttf',
} as const;

// Le dossier server/polices/, lu depuis le code source (src/domaines/documents) ou compilé (dist/src/domaines/documents).
const CANDIDATS = [resolve(__dirname, '../../../polices'), resolve(__dirname, '../../../../polices')];

export function cheminPolice(nom: keyof typeof POLICES_INCORPOREES): string {
  const dossier = CANDIDATS.find((candidat) => existsSync(join(candidat, POLICES_INCORPOREES.Helvetica)));
  if (!dossier) throw new Error('Polices du Factur-X introuvables : le dossier server/polices/ manque.');
  return join(dossier, POLICES_INCORPOREES[nom]);
}
