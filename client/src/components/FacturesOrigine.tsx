import { Link } from 'react-router-dom';
import { libelleOrigineFacture } from '../lib/libellesFacture';
import { periodeDuAu } from '../lib/factureEcheance';
import { designationContrat, type Trace } from '../lib/ecranFactures';

export function FacturesOrigine({ fermerTrace, traceCharge, traceErreur, chargerTrace, factureTraceId, trace, echeanceTracee }: {
  fermerTrace: () => void;
  traceCharge: boolean;
  traceErreur: string;
  chargerTrace: (id: string) => Promise<void>;
  factureTraceId: string;
  trace: Trace | null;
  echeanceTracee: { debut: string; fin: string } | null;
}) {
  return (
        <section id="origine-facture" role="region" aria-label="Origine de la facture" className="rounded-xl border bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Origine de la facture</h2>
            <button type="button" className="btn btn-secondary" onClick={fermerTrace}>Fermer</button>
          </div>
          {traceCharge && <p role="status">Chargement de l’origine…</p>}
          {traceErreur && <div role="alert"><p>{traceErreur}</p><button type="button" className="btn btn-secondary" onClick={() => void chargerTrace(factureTraceId)}>Réessayer</button></div>}
          {trace && (
            <div className="space-y-2 text-sm">
              <p><strong>Origine :</strong> {libelleOrigineFacture(trace.facture.origine)}</p>
              <p><strong>Client :</strong> {trace.facture.client.raisonSociale}</p>
              {trace.facture.origine === 'HORS_AFFAIRE' && <p><strong>Motif :</strong> {trace.facture.motifHorsAffaire || 'Motif non renseigné'}</p>}
              {trace.facture.intervention && <p><strong>Intervention d’origine :</strong> {trace.facture.intervention.reference} — {trace.facture.intervention.titre}</p>}
              {trace.facture.contratMaintenance && <p><strong>Contrat :</strong> {designationContrat(trace.facture.contratMaintenance)}</p>}
              {trace.facture.contratRecurrent && <p><strong>Contrat récurrent :</strong> <Link className="text-emerald-700 underline" to={`/contrats-recurrents/${trace.facture.contratRecurrent.id}`}>{trace.facture.contratRecurrent.libelle}</Link>
                {echeanceTracee && ` — échéance ${periodeDuAu(echeanceTracee.debut, echeanceTracee.fin)}`}</p>}
              {/* Lot K-6d-2 : location financée dont la facture vend le matériel au financeur (rendue au seul compte qui gère le registre). */}
              {trace.facture.locationFinancee && <p><strong>Location financée :</strong> <Link className="text-emerald-700 underline" to={`/contrats-recurrents/${trace.facture.locationFinancee.id}`}>{trace.facture.locationFinancee.libelle}</Link>
                {` — dossier n° ${trace.facture.locationFinancee.numeroDossier ?? '—'} — locataire ${trace.facture.locationFinancee.client.raisonSociale}`}</p>}
              {trace.facture.chantier ? <p><strong>Affaire :</strong> {trace.facture.chantier.nom}{trace.facture.chantier.numeroDevis && ` — ${trace.facture.chantier.numeroDevis}`} <Link className="text-emerald-700 underline" to={`/chantiers/${trace.facture.chantier.id}`}>Voir l’affaire</Link></p>
                : <p>Aucune affaire liée.</p>}
              {trace.devisAmbigu ? <p role="alert"><strong>Devis :</strong> Plusieurs devis correspondent à cette origine ; aucun lien de devis fiable ne peut être affiché.</p>
                : <p><strong>Devis :</strong> {trace.devis ? `${trace.devis.numero} — ${trace.devis.objet}` : 'Aucun devis lié.'}</p>}
              {trace.facture.chantier && <div><strong>Interventions liées à l’affaire :</strong> {trace.interventionsLiees.length ? (
                <ul className="list-disc pl-5">{trace.interventionsLiees.map((item) => <li key={item.id}>{item.reference} — {item.titre}</li>)}</ul>
              ) : <span> Aucune intervention liée.</span>}</div>}
            </div>
          )}
        </section>
  );
}
