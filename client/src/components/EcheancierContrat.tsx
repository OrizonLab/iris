import { fmtMontantDocument } from '../lib/formats';
import { jourDe, periodeLisible, tvaLisible, type Echeancier } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Échéancier de facturation prévisionnel de la fiche d'un contrat récurrent (lot (k), sous-lot K-1a-4) : une ligne par
// période, avec sa date de facturation prévue, le montant HT de chaque ligne du contrat et le total HT. Le serveur
// calcule tout (server/src/domaines/contratsRecurrents/echeancier.ts) ; l'écran n'additionne rien. Rien n'est facturé :
// la facture d'une échéance viendra avec K-1b. « Échéancier de facturation » et « date de facturation prévue » plutôt
// que « échéance », qui désigne déjà les visites d'un contrat de maintenance et l'échéance de paiement d'une facture.
// Correctif des montants (05-12-2026) : la période qui porte l'écart d'arrondi d'une année entière à prix annuel est
// signalée « régularisation de fin d'année » (mots de QK-01 A ; maintenance) ; pour un abonnement remisable, la base et
// la remise de chaque ligne de la période sont montrées, telles que les rend le serveur.
// ---------------------------------------------------------------------------
export function EcheancierContrat({ echeancier, erreur, contratAnnule, remisable = false }: {
  echeancier: Echeancier | null; erreur: string; contratAnnule: boolean; remisable?: boolean;
}) {
  return <section className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0" aria-labelledby="titre-echeancier">
    <h2 id="titre-echeancier" className="text-lg font-semibold m-0">Échéancier de facturation (prévisionnel)</h2>
    {erreur ? <p role="alert" className="text-red-700 m-0">{erreur}</p> : !echeancier ? null : <>
      <div className="text-sm text-gray-600 space-y-1">
        <p className="m-0">Montants hors taxes, calculés depuis les options et les lignes du contrat. Rien n’est encore facturé.</p>
        {echeancier.finFacturation && <p className="m-0">Facturation jusqu’au {jourDe(echeancier.finFacturation)} inclus : fin de l’engagement, sans reconduction tacite.</p>}
        {echeancier.finEngagement && !echeancier.finFacturation && <p className="m-0">Engagement jusqu’au {jourDe(echeancier.finEngagement)} inclus, puis reconduction tacite.</p>}
        {echeancier.sansFinConnue && echeancier.calculeJusquAu && <p className="m-0">Une ligne court sans date de fin : l’échéancier est calculé jusqu’au {jourDe(echeancier.calculeJusquAu)}.</p>}
      </div>
      {echeancier.periodes.length === 0
        ? <p className="text-gray-600 m-0">{contratAnnule ? 'Contrat annulé : aucune facturation prévue.' : 'Aucune période à facturer.'}</p>
        : <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-500 border-b">
              <th className="py-2 pr-3">Période</th><th className="py-2 pr-3">Date de facturation prévue</th>
              <th className="py-2 pr-3">Détail par ligne (HT)</th><th className="py-2 text-right">Total HT</th>
            </tr></thead>
            <tbody>{echeancier.periodes.map((p) => (
              <tr key={p.debut} className="border-b last:border-0 align-top">
                <td className="py-2 pr-3 whitespace-nowrap">{periodeLisible(p.debut, p.fin)}</td>
                <td className="py-2 pr-3 whitespace-nowrap">{jourDe(p.dateFacturationPrevue)}</td>
                <td className="py-2 pr-3"><ul className="m-0 p-0 list-none space-y-0.5">{p.lignes.map((l) => (
                  <li key={l.ligneId}>
                    {l.designation} : <span className="whitespace-nowrap">{fmtMontantDocument(l.montantHt)}</span>
                    <span className="text-gray-500"> (TVA {tvaLisible(l.tauxTva)}{l.debut !== p.debut || l.fin !== p.fin ? `, ${periodeLisible(l.debut, l.fin)}` : ''}{l.regularisation ? ', régularisation de fin d’année' : ''}{remisable ? `, base ${fmtMontantDocument(l.montantBaseHt)}, remise ${fmtMontantDocument(l.remiseHt)}` : ''})</span>
                  </li>))}</ul></td>
                <td className="py-2 text-right whitespace-nowrap font-medium">{fmtMontantDocument(p.totalHt)}</td>
              </tr>))}</tbody>
          </table>
        </div>}
    </>}
  </section>;
}
