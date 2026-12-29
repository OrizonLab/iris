import { useState } from 'react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { jourFrancais } from '../lib/dateFormatting';
import { toDateFrancaise } from '../lib/formats';
import { AIDE_DATE_EFFET_ATTRIBUTION, MENTION_ATTRIBUTION, enVigueur, lendemain, type AttributionPlan, type PlanCommercial } from '../lib/plansCommerciaux';

// Attributions datées des plans aux commerciaux (lot (i), I-1b ; API d'I-1a, #1081) : plan en vigueur et changements à venir
// de chaque commercial ; attribution d'un plan, ou « Sans plan », à partir d'une date (au plus tôt le lendemain, Q-I-15), et
// suppression d'une attribution à venir, par le super administrateur seul. Le serveur refuse ce qui touche à sa propre
// rémunération (choix 8 de #1081) : l'écran ne le propose pas et affiche tout refus tel quel.
const libellePlan = (a: AttributionPlan | null) => (a?.plan ? a.plan.nom : 'Sans plan');
// « Sans plan » se choisit explicitement : un retrait déjà en vigueur ne se supprime plus (audit de cohérence de #1083, N2).
const SANS_PLAN = 'SANS_PLAN';

export function PlansCommerciauxAttributions({ attributions, commerciaux, plans, jour, isSuper, moiId, recharger }: {
  attributions: AttributionPlan[];
  commerciaux: { id: string; name: string; actif: boolean }[];
  plans: PlanCommercial[];
  jour: string;
  isSuper: boolean;
  moiId?: string;
  recharger: () => Promise<void>;
}) {
  const [commercialId, setCommercialId] = useState('');
  const [planId, setPlanId] = useState('');
  const [dateEffet, setDateEffet] = useState(toDateFrancaise(lendemain(jour)));
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);

  const appeler = async (chemin: string, options: RequestInit, defaut: string): Promise<boolean> => {
    setEnCours(true); setErreur('');
    try {
      const res = await apiFetch(chemin, options);
      if (!res.ok) { setErreur(await messageRefus(res, defaut)); return false; }
      await recharger();
      return true;
    } catch {
      setErreur(defaut);
      return false;
    } finally {
      setEnCours(false);
    }
  };

  const attribuer = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await appeler('/plans-commerciaux/attributions', { method: 'POST', body: JSON.stringify({ commercialId, planId: planId === SANS_PLAN ? null : planId, dateEffet }) }, 'Attribution impossible.');
    if (ok) { setCommercialId(''); setPlanId(''); }
  };

  const proposables = commerciaux.filter((c) => c.actif && c.id !== moiId);
  const plansActifs = plans.filter((p) => p.actif);

  return (
    <div className="card mb-4">
      <h3 className="text-primary-dark mb-3">Attributions</h3>
      {erreur && <p role="alert" className="text-sm text-red-600 mb-3">{erreur}</p>}
      {commerciaux.length === 0 ? (
        <p className="text-sm text-gray-400 italic">Aucun commercial.</p>
      ) : (
        <table className="w-full text-sm mb-4">
          <thead>
            <tr className="text-left text-muted border-b">
              <th className="py-2">Commercial</th><th>Plan en vigueur</th><th>Changements à venir</th>
            </tr>
          </thead>
          <tbody>
            {commerciaux.map((c) => {
              const siennes = attributions.filter((a) => a.commercial.id === c.id);
              const enCoursPlan = enVigueur(siennes, jour);
              const aVenir = siennes.filter((a) => a.dateEffet > jour).sort((a, b) => a.dateEffet.localeCompare(b.dateEffet));
              return (
                <tr key={c.id} className="border-b align-top">
                  <td className="py-2">{c.name}{c.id === moiId && <span className="text-muted"> (vous)</span>}{!c.actif && <span className="text-muted"> (désactivé)</span>}</td>
                  <td className="py-2">{libellePlan(enCoursPlan)}{enCoursPlan && <span className="text-muted"> depuis le {jourFrancais(enCoursPlan.dateEffet)}</span>}</td>
                  <td className="py-2">
                    {aVenir.length === 0 ? <span className="text-muted">Aucun</span> : (
                      <ul className="space-y-1">
                        {aVenir.map((a) => (
                          <li key={a.id} className="flex flex-wrap items-center gap-2">
                            <span>{libellePlan(a)} à partir du {jourFrancais(a.dateEffet)}</span>
                            {isSuper && c.id !== moiId && (
                              <button className="text-red-600 text-xs underline" disabled={enCours}
                                onClick={() => window.confirm(`Supprimer l’attribution du ${jourFrancais(a.dateEffet)} ?`) && appeler(`/plans-commerciaux/attributions/${a.id}`, { method: 'DELETE' }, 'Suppression de l’attribution impossible.')}>
                                Supprimer
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {isSuper && (
        <form onSubmit={attribuer} className="space-y-3 p-4 border rounded-lg" aria-label="Attribuer un plan">
          <h4 className="font-semibold">Attribuer un plan</h4>
          <p role="note" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-3">{MENTION_ATTRIBUTION}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="form-group">
              <label className="form-label" htmlFor="attribution-commercial">Commercial</label>
              <select id="attribution-commercial" className="form-input" required value={commercialId} onChange={(e) => setCommercialId(e.target.value)}>
                <option value="">Choisir…</option>
                {proposables.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="attribution-plan">Plan</label>
              <select id="attribution-plan" className="form-input" required value={planId} onChange={(e) => setPlanId(e.target.value)}>
                <option value="">Choisir…</option>
                <option value={SANS_PLAN}>Sans plan</option>
                {plansActifs.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="attribution-date">À partir du (JJ-MM-AAAA)</label>
              <input id="attribution-date" className="form-input" required type="text" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}"
                placeholder="JJ-MM-AAAA" value={dateEffet} onChange={(e) => setDateEffet(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted">{AIDE_DATE_EFFET_ATTRIBUTION}</p>
          {moiId && commerciaux.some((c) => c.id === moiId) && (
            <p className="text-xs text-muted">Votre propre plan s’attribue ou se change par un autre super administrateur.</p>
          )}
          <button className="btn btn-primary" disabled={enCours}>Attribuer</button>
        </form>
      )}
    </div>
  );
}
