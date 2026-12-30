import { useState } from 'react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { jourFrancais } from '../lib/dateFormatting';
import { FormulaireVersionPlan, type CorpsVersion } from './FormulaireVersionPlan';
import {
  CHAMPS_MONTANTS_VERSION, LIBELLE_RETRACTATION, LIBELLES_ETAT_VERSION, MENTION_VERSION, TYPES_RECURRENTS, baremeLisible, etatVersion, montantLisible,
  reglageRecurrentLisible, retractationLisible,
  versionDeReference,
  type PlanCommercial, type VersionPlan,
} from '../lib/plansCommerciaux';

// Plans commerciaux et leurs versions datées (lot (i), I-1b ; API d'I-1a, #1081). Lecture par l'administration ; création,
// copie (faite à l'écran : nouveau plan prérempli, aucune route propre), nouvelle version, suppression d'une version à venir
// (jamais la première), renommage, désactivation et réactivation par le super administrateur seul, comme l'API.
type Saisie = { type: 'creation' } | { type: 'copie'; plan: PlanCommercial } | { type: 'version'; plan: PlanCommercial } | null;

export function ContenuVersion({ version, libelleBaremeReduit }: { version: VersionPlan; libelleBaremeReduit?: string }) {
  return (
    <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-sm">
      <dt className="text-muted">Barème standard</dt><dd>{baremeLisible(version.baremeStandard)}</dd>
      <dt className="text-muted">{libelleBaremeReduit || 'Barème réduit'}</dt><dd>{baremeLisible(version.baremeReduit)}</dd>
      {CHAMPS_MONTANTS_VERSION.map(([cle, libelle]) => (
        <div key={cle} className="contents"><dt className="text-muted">{libelle}</dt><dd>{montantLisible(version[cle])}</dd></div>
      ))}
      {/* Commissions sur contrats (sous-lot I-4a), lues aussi dans « Mon plan commercial » (M10 du contrôle de cohérence). */}
      {TYPES_RECURRENTS.map(([type, libelle]) => (
        <div key={type} className="contents"><dt className="text-muted">Commissions sur contrats : {libelle.charAt(0).toLowerCase() + libelle.slice(1)}</dt>
          <dd>{reglageRecurrentLisible(version[`${type}Mode`], version[`${type}Valeur`])}</dd></div>
      ))}
      {/* Case de la rétractation (sous-lot I-4b-1, carte C-5). */}
      <dt className="text-muted">{LIBELLE_RETRACTATION}</dt><dd>{retractationLisible(version.retractationAnnuleCommission)}</dd>
    </dl>
  );
}

export function PlansCommerciauxListe({ plans, jour, isSuper, libelleBaremeReduit, recharger }: {
  plans: PlanCommercial[];
  jour: string;
  isSuper: boolean;
  libelleBaremeReduit?: string;
  recharger: () => Promise<void>;
}) {
  const [saisie, setSaisie] = useState<Saisie>(null);
  const [renommage, setRenommage] = useState<{ id: string; nom: string } | null>(null);
  const [erreur, setErreur] = useState('');

  const appeler = async (chemin: string, options: RequestInit, defaut: string): Promise<string | null> => {
    try {
      const res = await apiFetch(chemin, options);
      if (!res.ok) return messageRefus(res, defaut);
      await recharger();
      return null;
    } catch {
      return defaut;
    }
  };
  const action = async (chemin: string, options: RequestInit, defaut: string) => {
    setErreur('');
    const refus = await appeler(chemin, options, defaut);
    if (refus) setErreur(refus);
    return refus;
  };

  const envoyerSaisie = async (corps: CorpsVersion, nom: string): Promise<string | null> => {
    if (!saisie) return null;
    const refus = saisie.type === 'version'
      ? await appeler(`/plans-commerciaux/${saisie.plan.id}/versions`, { method: 'POST', body: JSON.stringify(corps) }, 'Création de la version impossible.')
      : await appeler('/plans-commerciaux', { method: 'POST', body: JSON.stringify({ nom, version: corps }) }, 'Création du plan impossible.');
    if (!refus) setSaisie(null);
    return refus;
  };

  return (
    <div className="card mb-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-primary-dark">Plans</h3>
        {isSuper && !saisie && <button className="btn btn-primary" onClick={() => setSaisie({ type: 'creation' })}>Nouveau plan</button>}
      </div>
      {erreur && <p role="alert" className="text-sm text-red-600 mb-3">{erreur}</p>}
      {saisie && (
        <div className="mb-4">
          <FormulaireVersionPlan
            key={saisie.type + (saisie.type === 'creation' ? '' : saisie.plan.id)}
            titre={saisie.type === 'creation' ? 'Nouveau plan' : saisie.type === 'copie' ? `Copie du plan « ${saisie.plan.nom} »` : `Nouvelle version du plan « ${saisie.plan.nom} »`}
            avecNom={saisie.type !== 'version'}
            nomInitial={saisie.type === 'copie' ? `${saisie.plan.nom} (copie)` : ''}
            reference={saisie.type === 'creation' ? null : versionDeReference(saisie.plan.versions, jour)}
            jour={jour}
            mention={saisie.type === 'version' ? MENTION_VERSION : undefined}
            libelleBaremeReduit={libelleBaremeReduit}
            envoyer={envoyerSaisie}
            annuler={() => setSaisie(null)}
          />
        </div>
      )}
      {plans.length === 0 ? (
        <p className="text-sm text-gray-400 italic">Aucun plan commercial.</p>
      ) : (
        <div className="space-y-4">
          {plans.map((plan) => (
            <section key={plan.id} className="border rounded-lg p-4" aria-label={`Plan ${plan.nom}`}>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                {renommage?.id === plan.id ? (
                  <form className="flex gap-2" onSubmit={async (e) => {
                    e.preventDefault();
                    const refus = await action(`/plans-commerciaux/${plan.id}`, { method: 'PATCH', body: JSON.stringify({ nom: renommage.nom }) }, 'Renommage impossible.');
                    if (!refus) setRenommage(null);
                  }}>
                    <input aria-label="Nouveau nom du plan" className="form-input" required maxLength={80} value={renommage.nom}
                      onChange={(e) => setRenommage({ id: plan.id, nom: e.target.value })} />
                    <button className="btn btn-primary">Renommer</button>
                    <button type="button" className="btn bg-white" onClick={() => setRenommage(null)}>Annuler</button>
                  </form>
                ) : (
                  <h4 className="font-semibold">{plan.nom}</h4>
                )}
                <span className={`text-xs px-2 py-0.5 rounded ${plan.actif ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{plan.actif ? 'Actif' : 'Désactivé'}</span>
                {isSuper && !saisie && !renommage && (
                  <span className="ml-auto flex flex-wrap gap-2">
                    {plan.actif && <button className="btn bg-white text-sm" onClick={() => setSaisie({ type: 'version', plan })}>Nouvelle version</button>}
                    <button className="btn bg-white text-sm" onClick={() => setSaisie({ type: 'copie', plan })}>Copier</button>
                    <button className="btn bg-white text-sm" onClick={() => setRenommage({ id: plan.id, nom: plan.nom })}>Renommer</button>
                    <button className="btn bg-white text-sm" onClick={() => action(`/plans-commerciaux/${plan.id}`, { method: 'PATCH', body: JSON.stringify({ actif: !plan.actif }) }, plan.actif ? 'Désactivation impossible.' : 'Réactivation impossible.')}>
                      {plan.actif ? 'Désactiver' : 'Réactiver'}
                    </button>
                  </span>
                )}
              </div>
              <ul className="space-y-3">
                {[...plan.versions].sort((a, b) => b.dateEffet.localeCompare(a.dateEffet)).map((version) => {
                  const etat = etatVersion(plan.versions, version, jour);
                  const premiere = plan.versions.every((v) => v.dateEffet >= version.dateEffet);
                  return (
                    <li key={version.id} className="border-t pt-3">
                      <div className="flex flex-wrap items-center gap-2 mb-2 text-sm">
                        <span className="font-medium">À partir du {jourFrancais(version.dateEffet)}</span>
                        <span className={`text-xs px-2 py-0.5 rounded ${etat === 'EN_VIGUEUR' ? 'bg-blue-50 text-blue-700' : etat === 'A_VENIR' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-500'}`}>{LIBELLES_ETAT_VERSION[etat]}</span>
                        {isSuper && etat === 'A_VENIR' && !premiere && (
                          <button className="btn bg-white text-sm ml-auto"
                            onClick={() => window.confirm(`Supprimer la version du ${jourFrancais(version.dateEffet)} ?`) && action(`/plans-commerciaux/${plan.id}/versions/${version.id}`, { method: 'DELETE' }, 'Suppression de la version impossible.')}>
                            Supprimer cette version
                          </button>
                        )}
                      </div>
                      <ContenuVersion version={version} libelleBaremeReduit={libelleBaremeReduit} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
