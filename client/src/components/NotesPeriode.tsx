import {
  TEXTE_CA_MARGE_LECTURE, TEXTE_COMMISSION_PERIODE, TEXTE_MOIS_REPUTE_ARRETE, TEXTE_PERIODE_INDICATIVE, comptePeriodeReputee,
  type PeriodeCommerciale,
} from '../lib/statistiquesCommerciales';

// Notes des statistiques des commerciaux (lot (i), sous-lot I-3c-2) : ce que comptent le CA, la marge et la commission de la
// période, si elle est indicative (un mois non arrêté), si un mois réputé arrêté compte pour 0,00 €, et les avertissements du
// serveur (fait générateur non réglé).
export function NotesPeriode({ stats }: { stats: PeriodeCommerciale }) {
  return (
    <div className="mb-6 space-y-1">
      {stats.avertissements.map((a) => <p key={a} role="alert" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-3">{a}</p>)}
      <p role="note" className="text-xs text-gray-500">{TEXTE_CA_MARGE_LECTURE}</p>
      <p role="note" className="text-xs text-gray-500">{TEXTE_COMMISSION_PERIODE}</p>
      {stats.indicatif && <p role="note" className="text-xs text-gray-500">{TEXTE_PERIODE_INDICATIVE}</p>}
      {comptePeriodeReputee(stats.moisDeCommission) && <p role="note" className="text-xs text-gray-500">{TEXTE_MOIS_REPUTE_ARRETE}</p>}
    </div>
  );
}
