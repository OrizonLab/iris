import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { getCurrentUser } from '../roles';
import { PlansCommerciauxListe } from './PlansCommerciauxListe';
import { PlansCommerciauxAttributions } from './PlansCommerciauxAttributions';
import { ReglesCalculCommissions } from './ReglesCalculCommissions';
import {
  LIBELLES_FAIT_GENERATEUR, alertesReglages, type AttributionPlan, type DernierArrete, type PlanCommercial, type ReglagesCommissions,
} from '../lib/plansCommerciaux';

// Onglet « Plans commerciaux » d'Administration (lot (i), sous-lot I-1b ; cadrage sur #1080, version 2). Ouvert à
// l'administration (super administrateur, administrateur, directeur : lecture de GET /api/plans-commerciaux) ; toutes les
// actions sont réservées au super administrateur, comme l'API (I-1a, #1081). Les commissions se calculent selon ces plans depuis I-2
// (page « Commissions »).
type Donnees = {
  jour: string; reglages: ReglagesCommissions; dernierArrete?: DernierArrete; plans: PlanCommercial[]; attributions: AttributionPlan[];
  commerciaux: { id: string; name: string; actif: boolean }[];
};

function Reglages({ reglages, dernierArrete, isSuper, recharger }: {
  reglages: ReglagesCommissions; dernierArrete: DernierArrete; isSuper: boolean; recharger: () => Promise<void>;
}) {
  const [faitGenerateur, setFaitGenerateur] = useState(reglages.faitGenerateur ?? '');
  const [jourCoupure, setJourCoupure] = useState(reglages.jourCoupure ? String(reglages.jourCoupure) : '');
  const [commercialObligatoireDevis, setCommercialObligatoireDevis] = useState(reglages.commercialObligatoireDevis);
  const [erreur, setErreur] = useState('');
  const [message, setMessage] = useState('');
  // Alertes d'un changement non encore enregistré : fait générateur (règle 2), jour de coupure (Q-I-19), mention d'accord (I-3d).
  const alertes = alertesReglages(reglages, faitGenerateur || null, jourCoupure, dernierArrete);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErreur(''); setMessage('');
    try {
      const res = await apiFetch('/plans-commerciaux/reglages', {
        method: 'PUT', body: JSON.stringify({ faitGenerateur: faitGenerateur || null, jourCoupure: jourCoupure.trim() || null, commercialObligatoireDevis }),
      });
      if (!res.ok) { setErreur(await messageRefus(res, 'Enregistrement des réglages impossible.')); return; }
      await recharger();
      setMessage('Réglages enregistrés.');
    } catch {
      setErreur('Enregistrement des réglages impossible.');
    }
  };

  return (
    <form onSubmit={enregistrer} className="card mb-4 space-y-3" aria-label="Réglages des commissions">
      <h3 className="text-primary-dark">Réglages des commissions</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="form-group">
          <label className="form-label" htmlFor="reglage-fait-generateur">Fait générateur</label>
          <select id="reglage-fait-generateur" className="form-input" disabled={!isSuper} value={faitGenerateur} onChange={(e) => setFaitGenerateur(e.target.value)}>
            <option value="">Non réglé</option>
            {Object.entries(LIBELLES_FAIT_GENERATEUR).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="reglage-jour-coupure">Jour de coupure (1 à 28 ; vide : mois civil)</label>
          <input id="reglage-jour-coupure" className="form-input" disabled={!isSuper} type="text" inputMode="numeric" pattern="\d{1,2}"
            value={jourCoupure} onChange={(e) => setJourCoupure(e.target.value)} />
          <p className="text-xs text-muted mt-1">Jusqu’à ce jour inclus, le fait générateur compte dans le mois ; après, dans le mois suivant.</p>
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" disabled={!isSuper} checked={commercialObligatoireDevis} onChange={(e) => setCommercialObligatoireDevis(e.target.checked)} />
        <span>Commercial obligatoire pour signer un devis
          <span className="block text-xs text-muted">Un devis sans commercial ne se signe pas, dès qu’un commercial actif existe.</span></span>
      </label>
      {alertes.map((a) => <p key={a} role="note" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded p-3">{a}</p>)}
      {erreur && <p role="alert" className="text-sm text-red-600">{erreur}</p>}
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      {isSuper ? <button className="btn btn-primary">Enregistrer les réglages</button> : <p className="text-xs text-muted">Seul un super administrateur modifie les plans et leurs réglages.</p>}
      <ReglesCalculCommissions faitGenerateur={reglages.faitGenerateur} jourCoupure={reglages.jourCoupure} titre="À reprendre dans le plan écrit"
        introduction="Règles communes à tous les plans, selon les réglages enregistrés : à reprendre dans le plan écrit remis à chaque commercial." />
    </form>
  );
}

export function PlansCommerciaux({ isSuper }: { isSuper: boolean }) {
  const [donnees, setDonnees] = useState<Donnees | null>(null);
  // Libellé du barème réduit, réglage général encore modifiable dans Marges & Commissions (cadrage I-1b, M6).
  const [libelleBaremeReduit, setLibelleBaremeReduit] = useState<string | undefined>();
  const [erreur, setErreur] = useState('');
  const moiId = getCurrentUser()?.id;

  const recharger = useCallback(async () => {
    try {
      const res = await apiFetch('/plans-commerciaux');
      if (!res.ok) { setErreur(await messageRefus(res, 'Lecture des plans commerciaux impossible.')); return; }
      setDonnees(await res.json());
      setErreur('');
    } catch {
      setErreur('Lecture des plans commerciaux impossible.');
    }
  }, []);
  useEffect(() => { void recharger(); }, [recharger]);
  useEffect(() => {
    apiFetch('/parametres/remuneration').then((res) => (res.ok ? res.json() : null))
      .then((r) => setLibelleBaremeReduit(typeof r?.libelleBaremeReduit === 'string' && r.libelleBaremeReduit ? r.libelleBaremeReduit : undefined))
      .catch(() => undefined);
  }, []);

  if (erreur && !donnees) return <p role="alert" className="text-sm text-red-600">{erreur}</p>;
  if (!donnees) return <p className="text-sm text-gray-400">Chargement…</p>;
  return (
    <div>
      {/* Calcul des commissions disponible depuis I-3a (page « Commissions ») : le texte transitoire d'I-1b n'est plus affiché ici. */}
      {erreur && <p role="alert" className="text-sm text-red-600 mb-3">{erreur}</p>}
      <Reglages reglages={donnees.reglages} dernierArrete={donnees.dernierArrete ?? null} isSuper={isSuper} recharger={recharger} />
      <PlansCommerciauxListe plans={donnees.plans} jour={donnees.jour} isSuper={isSuper} libelleBaremeReduit={libelleBaremeReduit} recharger={recharger} />
      <PlansCommerciauxAttributions attributions={donnees.attributions} commerciaux={donnees.commerciaux} plans={donnees.plans}
        jour={donnees.jour} isSuper={isSuper} moiId={moiId} recharger={recharger} />
    </div>
  );
}
