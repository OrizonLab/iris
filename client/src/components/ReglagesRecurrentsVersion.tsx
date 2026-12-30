import { affichageSaisie } from '../lib/saisiesDecimales';
import {
  AIDE_RETRACTATION, LIBELLE_RETRACTATION, LIBELLES_MODE_RECURRENT, MODES_RECURRENTS, TEXTE_RECURRENT_COMMUN, TEXTE_RECURRENT_DEVELOPPE, TEXTE_RECURRENT_PRISE_COMMANDE, TYPES_RECURRENTS,
  type ModeRecurrent, type TypeRecurrent,
} from '../lib/plansCommerciaux';

// Commissions sur contrats récurrents d'une version de plan (lot (i), sous-lot I-4a ; Q-I-7, « Dans le plan, hors maintenance ») :
// pour l'abonnement et pour la location financée, un mode (« Aucune » par défaut) et sa valeur, avec les textes T16 à T18 de l'avis
// de l'expert-comptable. Le serveur contrôle les bornes (en développé : plus de 0 et au plus 100 ; à la prise de commande : plus
// de 0) ; aucune commission n'est calculée à l'écran. Depuis I-4b-1 : la case de la rétractation (carte C-5), décochée par défaut.
export type SaisieRecurrente = Record<TypeRecurrent, { mode: ModeRecurrent; valeur: string | number }>;

export function ReglagesRecurrentsVersion({ saisie, onChange, retractation, onRetractation }: {
  saisie: SaisieRecurrente; onChange: (saisie: SaisieRecurrente) => void; retractation: boolean; onRetractation: (coche: boolean) => void;
}) {
  return (
    <fieldset className="space-y-3 border rounded p-3">
      <legend className="text-sm font-semibold text-primary-dark px-1">Commissions sur contrats</legend>
      <p className="text-xs text-muted">{TEXTE_RECURRENT_COMMUN}</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {TYPES_RECURRENTS.map(([type, libelle]) => {
          const { mode, valeur } = saisie[type];
          return (
            <div key={type} className="space-y-2">
              <div className="form-group">
                <label className="form-label" htmlFor={`plan-${type}-mode`}>{libelle}</label>
                <select id={`plan-${type}-mode`} className="form-input" value={mode}
                  onChange={(e) => onChange({ ...saisie, [type]: { mode: e.target.value as ModeRecurrent, valeur: e.target.value === 'AUCUNE' ? '' : valeur } })}>
                  {MODES_RECURRENTS.map((m) => <option key={m} value={m}>{LIBELLES_MODE_RECURRENT[m]}</option>)}
                </select>
              </div>
              {mode !== 'AUCUNE' && (
                <div className="form-group">
                  <label className="form-label" htmlFor={`plan-${type}-valeur`}>
                    {mode === 'DEVELOPPE' ? 'Taux des paiements prévus (%)' : 'Pourcentage du montant mensuel (%)'}
                  </label>
                  <input id={`plan-${type}-valeur`} type="text" inputMode="decimal" required pattern="\d{1,5}([.,]\d{1,2})?"
                    title="Un nombre à deux décimales au plus" className="form-input" value={affichageSaisie(valeur)}
                    onChange={(e) => onChange({ ...saisie, [type]: { mode, valeur: e.target.value } })} />
                  <p className="text-xs text-muted mt-1">{mode === 'DEVELOPPE' ? TEXTE_RECURRENT_DEVELOPPE : TEXTE_RECURRENT_PRISE_COMMANDE}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div>
        <label className="flex items-center gap-2 text-sm" htmlFor="plan-retractation">
          <input id="plan-retractation" type="checkbox" checked={retractation} onChange={(e) => onRetractation(e.target.checked)} />
          {LIBELLE_RETRACTATION}
        </label>
        <p className="text-xs text-muted mt-1">{AIDE_RETRACTATION}</p>
      </div>
    </fieldset>
  );
}
