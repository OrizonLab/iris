import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { TEXTE_SANS_CALCUL } from '../lib/plansCommerciaux';

// Décision de Nelson du 17-10-2026 : un commercial sans plan commercial ne touche aucune
// commission ni prime, jusqu'à ce qu'un plan lui soit attribué à date. Les plans s'attribuent
// depuis le lot (i) (I-1b), mais le calcul selon les plans n'existe pas encore (I-2) : le serveur
// renvoie des commissions nulles et `sansPlanCommercial` pour tous ; le texte le dit sans
// prétendre qu'aucun plan n'est attribué (cadrage I-1b, version 2, sur #1080).
export const MESSAGE_SANS_PLAN_COMMERCIAL = TEXTE_SANS_CALCUL;

export function AvisSansPlanCommercial({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return (
    <div role="note" className={`flex items-start gap-2 p-4 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-800 ${className}`}>
      <Info size={18} className="shrink-0 mt-0.5" />
      <div><strong>{MESSAGE_SANS_PLAN_COMMERCIAL}</strong>{children && <> {children}</>}</div>
    </div>
  );
}
