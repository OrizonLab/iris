import { formatCompanyDateTime } from '../../lib/dateFormatting';
import { LIBELLES_FAIT_GENERATEUR } from '../../lib/plansCommerciaux';
import { LIBELLES_STATUT_MOIS, bornesLisibles, libelleMois, texteTransition, type EnteteMois } from '../../lib/commissions';

// Bandeau d'état d'un mois de commission (lot (i), sous-lot I-3a ; cadrage d'I-3, version 2, § 3, choix 3), commun à la page
// « Commissions » de l'administration et à « Mes commissions » du commercial (I-3c-1) : statut et bornes du mois ; au mois arrêté,
// intitulé de la règle 9 et données de l'arrêté ; ailleurs, mention rendue par le serveur ; réglages, mois de transition et
// avertissements du serveur.

export function BandeauMois({ donnees, fuseau }: { donnees: EnteteMois; fuseau: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 mb-4 text-sm space-y-1">
      <div className="font-bold text-gray-800">
        {LIBELLES_STATUT_MOIS[donnees.statut]} : mois de commission {libelleMois(donnees.mois)}
        {donnees.premierJour && donnees.dernierJour && <span className="font-normal text-gray-600"> ({bornesLisibles(donnees.premierJour, donnees.dernierJour)})</span>}
      </div>
      {donnees.statut === 'ARRETE' ? (
        <>
          {donnees.intitule && <div className="font-semibold text-gray-800">{donnees.intitule}</div>}
          {donnees.arrete && (
            <div className="text-gray-600">
              Arrêté par {donnees.arrete.auteur} le {formatCompanyDateTime(donnees.arrete.creeLe, fuseau)} ; méthode de répartition : {donnees.arrete.methode}.
            </div>
          )}
        </>
      ) : donnees.mention && <div className="text-gray-600">{donnees.mention}</div>}
      {donnees.reglages && (
        <div className="text-gray-600">
          Fait générateur : {donnees.reglages.faitGenerateur ? LIBELLES_FAIT_GENERATEUR[donnees.reglages.faitGenerateur] ?? donnees.reglages.faitGenerateur : 'non réglé'} ;
          jour de coupure : {donnees.reglages.jourCoupure ?? 'aucun (mois civil)'}.
        </div>
      )}
      {donnees.transition && donnees.premierJour && donnees.dernierJour && (
        <div role="note" className="text-amber-800">{texteTransition(donnees.premierJour, donnees.dernierJour)}</div>
      )}
      {donnees.avertissements.map((a) => <div key={a} role="note" className="text-amber-800">{a}</div>)}
    </div>
  );
}
