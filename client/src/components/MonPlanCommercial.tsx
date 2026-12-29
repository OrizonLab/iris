import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { jourFrancais } from '../lib/dateFormatting';
import { ContenuVersion } from './PlansCommerciauxListe';
import { ReglesCalculCommissions } from './ReglesCalculCommissions';
import { versionsAVenirUtiles, type MonPlan } from '../lib/plansCommerciaux';

// « Mon plan » du commercial (lot (i), I-1b ; GET /api/plans-commerciaux/mon-plan d'I-1a) : plan en vigueur et sa version,
// puis les changements déjà prévus. Une version à venir n'est montrée que si elle vaudra pour lui : celles de son plan en
// vigueur jusqu'à son prochain changement de plan, et celles du plan d'une attribution à venir qui vaudront pendant cette
// attribution (la version déjà en vigueur à sa date comprise, si elle est encore à venir aujourd'hui). Pour une
// attribution à venir dont la version est déjà en vigueur, l'API ne rend pas le contenu : seuls le nom et la date sont
// montrés (#1082, N7). En fin de carte, les règles du calcul communes à tous les commerciaux (sous-lot I-3d).
export function MonPlanCommercial() {
  const [donnees, setDonnees] = useState<MonPlan | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    let actuel = true;
    apiFetch('/plans-commerciaux/mon-plan')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('refus'))))
      .then((d) => { if (actuel) setDonnees(d); })
      .catch(() => { if (actuel) setErreur(true); });
    return () => { actuel = false; };
  }, []);

  if (erreur) return <div className="card mb-4 text-sm text-red-600" role="alert">Lecture de votre plan commercial impossible.</div>;
  if (!donnees) return null;
  const nomDe = (planId?: string) => [donnees.attribution, ...donnees.attributionsAVenir].find((a) => a?.plan?.id === planId)?.plan?.nom ?? '';
  const versions = versionsAVenirUtiles(donnees);
  return (
    <section className="card mb-4" aria-label="Mon plan commercial">
      <h3 className="text-primary-dark mb-2">Mon plan commercial</h3>
      {donnees.attribution?.plan ? (
        <>
          <p className="text-sm mb-2"><strong>{donnees.attribution.plan.nom}</strong>, attribué à partir du {jourFrancais(donnees.attribution.dateEffet)}
            {donnees.version && <> ; version en vigueur depuis le {jourFrancais(donnees.version.dateEffet)}</>}.</p>
          {donnees.version && <ContenuVersion version={donnees.version} />}
        </>
      ) : (
        <p className="text-sm text-muted">Aucun plan commercial ne vous est attribué aujourd’hui.</p>
      )}
      {(donnees.attributionsAVenir.length > 0 || versions.length > 0) && (
        <div className="mt-4">
          <h4 className="font-semibold text-sm mb-2">Changements à venir</h4>
          <ul className="space-y-3 text-sm">
            {donnees.attributionsAVenir.map((a) => (
              <li key={`a-${a.dateEffet}`}>À partir du {jourFrancais(a.dateEffet)} : {a.plan ? <>plan <strong>{a.plan.nom}</strong></> : 'sans plan'}.</li>
            ))}
            {versions.map((v) => (
              <li key={v.id}>
                <p className="mb-1">Nouvelle version du plan <strong>{nomDe(v.planId)}</strong> à partir du {jourFrancais(v.dateEffet)} :</p>
                <ContenuVersion version={v} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {donnees.reglages && (
        <ReglesCalculCommissions faitGenerateur={donnees.reglages.faitGenerateur} jourCoupure={donnees.reglages.jourCoupure} titre="Règles du calcul"
          introduction="Réglages de la société, communs à tous les commerciaux." />
      )}
    </section>
  );
}
