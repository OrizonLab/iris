import { jourFrancais } from '../lib/dateFormatting';
import { fmtEuroCentime } from '../lib/formats';
import { LIBELLES_FAIT_GENERATEUR } from '../lib/plansCommerciaux';
import { TEXTE_AUCUNE_AFFAIRE, type AffairePeriode } from '../lib/statistiquesCommerciales';

// « Affaires de la période » (lot (i), sous-lot I-3c-2 ; Q3, M4 et M6 du cadrage, version 2) : jour et nature du fait
// générateur, chantier, CA et marge (si la société l'affiche), triées par CA décroissant (serveur). Les parts sont dans le
// relevé (écran « Commissions », ou « Mes commissions » pour le commercial) : pas de doublon ici. Montants au centime (M2).
export function AffairesPeriode({ affaires, margeVisible, libelleBaremeReduit, renvoi }: {
  affaires: AffairePeriode[];
  margeVisible: boolean;
  libelleBaremeReduit?: string;
  renvoi: string;
}) {
  return (
    <section aria-label="Affaires de la période">
      <h3 className="mb-2 text-primary-dark">Affaires de la période</h3>
      {affaires.length === 0 ? (
        <p className="text-sm text-gray-500 italic">{TEXTE_AUCUNE_AFFAIRE}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm" style={{ minWidth: '560px' }}>
            <thead>
              <tr className="text-[11px] uppercase text-gray-500 border-b border-gray-100">
                <th className="py-2 pr-3 font-semibold">Fait générateur</th>
                <th className="py-2 pr-3 font-semibold">Chantier</th>
                <th className="py-2 pr-3 font-semibold text-right">CA</th>
                {margeVisible && <th className="py-2 pr-3 font-semibold text-right">Marge</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {affaires.map((a) => (
                <tr key={a.chantierId}>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {jourFrancais(a.jourFaitGenerateur)}
                    <div className="text-xs text-gray-400">{LIBELLES_FAIT_GENERATEUR[a.faitGenerateur] ?? a.faitGenerateur}</div>
                  </td>
                  <td className="py-2 pr-3">
                    <strong className="text-gray-800">{a.chantier}</strong>
                    <span className="text-gray-400"> ({a.client})</span>
                    {a.baremeReduit && libelleBaremeReduit && (
                      <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded-full">{libelleBaremeReduit}</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right font-bold text-gray-800">{fmtEuroCentime(a.chiffreAffaires)}</td>
                  {margeVisible && (
                    <td className={`py-2 pr-3 text-right font-bold ${(a.marge ?? 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      {a.marge != null ? fmtEuroCentime(a.marge) : '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-gray-500 mt-2">{renvoi}</p>
    </section>
  );
}
