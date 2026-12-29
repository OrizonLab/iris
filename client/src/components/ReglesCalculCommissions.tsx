import {
  LIBELLES_FAIT_GENERATEUR, TEXTE_BASE_FIGEE, TEXTE_COMMISSION_DU_MOIS, baseDesBaremes, moisDeCommissionLisible,
} from '../lib/plansCommerciaux';

// Règles du calcul des commissions communes à tous les plans (sous-lot I-3d) : réglages de la société (fait générateur, jour de
// coupure ; recommandation de l'avis de l'expert-comptable sur I-1a et I-1b de les montrer dans « Mon plan »), nature de la base
// et donc des plafonds des barèmes (Q-I-5), objectif de marge sans effet à la commande (calcul.ts ; N1 du contrôle de cohérence
// de #1118), primes brutes, et phrases que le plan écrit doit porter (R-1106-2 (d) de l'avis sur
// #1106 ; base figée à l'arrêté, avis sur #1102, § 4.1). Montré dans « Mon plan » et dans l'onglet « Plans commerciaux ».
export function ReglesCalculCommissions({ faitGenerateur, jourCoupure, titre, introduction }: {
  faitGenerateur: string | null;
  jourCoupure: number | null;
  titre: string;
  introduction?: string;
}) {
  return (
    <section className="mt-4 text-sm" aria-label={titre}>
      <h4 className="font-semibold mb-2">{titre}</h4>
      {introduction && <p className="text-muted mb-2">{introduction}</p>}
      <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 mb-2">
        <dt className="text-muted">Fait générateur</dt>
        <dd>{faitGenerateur ? LIBELLES_FAIT_GENERATEUR[faitGenerateur] ?? faitGenerateur : 'non réglé : aucune commission n’est calculée'}</dd>
        <dt className="text-muted">Mois de commission</dt>
        <dd>{moisDeCommissionLisible(jourCoupure)}</dd>
        <dt className="text-muted">Base et plafonds des barèmes</dt>
        <dd>{baseDesBaremes(faitGenerateur)}</dd>
        {faitGenerateur === 'COMMANDE' && (
          <><dt className="text-muted">Objectif de marge</dt><dd>sans effet, aucune prime : le fait générateur est la commande</dd></>
        )}
        <dt className="text-muted">Commissions et primes</dt>
        <dd>montants bruts</dd>
      </dl>
      <ul className="list-disc pl-5 space-y-1">
        <li>{TEXTE_COMMISSION_DU_MOIS}</li>
        <li>{TEXTE_BASE_FIGEE}</li>
      </ul>
    </section>
  );
}
