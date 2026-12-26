import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarRange, FilePlus2 } from 'lucide-react';
import { apiFetch } from '../api';
import { FormulaireContratRecurrent } from '../components/FormulaireContratRecurrent';
import { FormulaireLocation } from '../components/FormulaireLocation';
import { Financeurs } from '../components/Financeurs';
import { ligneListeLocation } from '../lib/financeurs';
import { LIBELLE_LOCATION_MATERIEL } from '../lib/locationMateriel';
import { FacturationAutomatique } from '../components/FacturationAutomatique';
import { ResiliationsAConfirmer } from '../components/ResiliationsAConfirmer';
import { gereLesFactures } from '../lib/droits';
import { jourCivilEntrepriseIso } from '../lib/dateFormatting';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { FILTRE_RESILIES_A_CLOTURER, ligneResiliationListe, resilieACloturer } from '../lib/resiliationContrat';
import { isAdminRole, useCurrentRole } from '../roles';
import {
  jourDe, libelleEngagement, libellePeriodicite, LIBELLES_STATUT, LIBELLES_TYPE, type ContratRecurrent, type StatutContratRecurrent, type TypeContratRecurrent,
} from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Registre des contrats récurrents (lot (k), écran K-1a-3) : liste dans l'ordre du serveur (les plus récents
// d'abord), filtre facultatif par statut, réglé au départ sur « Tous les statuts » (choix par défaut, à confirmer),
// et création. Ouvert à l'administration et à l'assistante technique (route et menu, ROLES_CONTRATS_RECURRENTS).
// La liste ne porte aucun prix : les lignes se lisent sur la fiche. Depuis K-4b, un lien mène à la liste des augmentations
// annuelles à venir des abonnements. Depuis K-2b, la section « Facturation automatique » (réglage, passages, factures à
// transmettre, périodes dues sans facture) suit la liste, pour les comptes qui gèrent aussi les factures. Depuis K-3b-1 : la date
// d'effet d'une résiliation notée s'affiche sous le contrat, et le filtre propose « Résiliés à clôturer » (contrat actif, date
// d'effet au plus tard aujourd'hui, jour civil de l'entreprise ; carte du choix 5, réponse « À la main »). Depuis K-3b-2 : un lien
// mène aux reconductions à informer (L215-1). Depuis K-3b-3 : les résiliations à confirmer d'un client consommateur ou
// non-professionnel (L215-1-1) s'affichent en tête du registre. Depuis K-6b : « Nouvelle location financée » (FormulaireLocation),
// la location dans la liste (financeur, dossier, début et fin, sans facturation), un filtre par type, réglé au départ
// sur « Tous les types » (choix par défaut, à confirmer), et la section des financeurs.
// ---------------------------------------------------------------------------
export default function ContratsRecurrents() {
  const navigate = useNavigate();
  const role = useCurrentRole();
  const [contrats, setContrats] = useState<ContratRecurrent[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');
  const [filtre, setFiltre] = useState<StatutContratRecurrent | typeof FILTRE_RESILIES_A_CLOTURER | ''>('');
  const fuseau = useCompanyTimezone();
  const [filtreType, setFiltreType] = useState<TypeContratRecurrent | ''>('');
  const [formulaireOuvert, setFormulaireOuvert] = useState<'CONTRAT' | 'LOCATION' | null>(null);

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const reponse = await apiFetch('/contrats-recurrents');
      const data = await reponse.json().catch(() => null);
      if (!reponse.ok) throw new Error(data?.error || 'Lecture des contrats récurrents impossible.');
      setContrats(data as ContratRecurrent[]);
      setErreur('');
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Lecture des contrats récurrents impossible.');
    } finally {
      setChargement(false);
    }
  }, []);
  useEffect(() => { void charger(); }, [charger]);

  const aujourdhui = jourCivilEntrepriseIso(fuseau);
  const parStatut = filtre === FILTRE_RESILIES_A_CLOTURER ? contrats.filter((c) => resilieACloturer(c, aujourdhui))
    : filtre ? contrats.filter((c) => c.statut === filtre) : contrats;
  const visibles = filtreType ? parStatut.filter((c) => c.type === filtreType) : parStatut;

  return <div className="space-y-6 min-w-0">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div><h1 className="text-2xl font-bold text-gray-900">Contrats récurrents</h1>
        <p className="text-gray-600">Abonnements et maintenances au forfait : options, lignes de prix et contrat de maintenance (visites) rattaché ; locations financées par un financeur.</p></div>
      <div className="flex flex-wrap gap-2">
        <Link to="/contrats-recurrents/augmentations" className="btn btn-secondary">Augmentations à venir</Link>
        <Link to="/contrats-recurrents/reconductions" className="btn btn-secondary">Reconductions à informer</Link>
        <button className="btn btn-secondary" onClick={() => setFormulaireOuvert('LOCATION')}>Nouvelle location financée</button>
        <button className="btn btn-primary flex items-center gap-2" onClick={() => setFormulaireOuvert('CONTRAT')}><FilePlus2 size={18} /> Nouveau contrat récurrent</button>
      </div>
    </div>
    <ResiliationsAConfirmer />
    {formulaireOuvert === 'CONTRAT' && <FormulaireContratRecurrent onAnnuler={() => setFormulaireOuvert(null)} onFait={(c) => navigate(`/contrats-recurrents/${encodeURIComponent(c.id)}`)} />}
    {formulaireOuvert === 'LOCATION' && <FormulaireLocation onAnnuler={() => setFormulaireOuvert(null)} onFait={(c) => navigate(`/contrats-recurrents/${encodeURIComponent(c.id)}`)} />}
    <div className="flex flex-wrap gap-4">
      <label className="text-sm text-gray-700 flex items-center gap-2">Statut
        <select className="form-input w-auto" value={filtre} onChange={(e) => setFiltre(e.target.value as StatutContratRecurrent | typeof FILTRE_RESILIES_A_CLOTURER | '')}>
          <option value="">Tous les statuts</option>
          {Object.entries(LIBELLES_STATUT).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
          <option value={FILTRE_RESILIES_A_CLOTURER}>Résiliés à clôturer</option>
        </select>
      </label>
      <label className="text-sm text-gray-700 flex items-center gap-2">Type
        <select className="form-input w-auto" value={filtreType} onChange={(e) => setFiltreType(e.target.value as TypeContratRecurrent | '')}>
          <option value="">Tous les types</option>
          {Object.entries(LIBELLES_TYPE).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
        </select>
      </label>
    </div>
    {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
    {chargement ? <p className="text-gray-500">Chargement…</p> : visibles.length === 0
      ? <div className="rounded-xl border border-dashed p-10 text-center text-gray-500"><CalendarRange className="mx-auto mb-3" />Aucun contrat récurrent.</div>
      : <div className="grid grid-cols-1 gap-3">{visibles.map((c) => (
        <article key={c.id} className="rounded-xl border bg-white p-5 shadow-sm break-words">
          <div className="flex flex-col justify-between gap-3 sm:flex-row">
            <div className="min-w-0">
              <h2 className="font-semibold text-gray-900 m-0"><Link to={`/contrats-recurrents/${encodeURIComponent(c.id)}`} className="hover:underline">{c.libelle}</Link></h2>
              <p className="mt-1 text-sm text-gray-600">{c.client.raisonSociale} · {LIBELLES_TYPE[c.type]}{c.locationMateriel ? ` · ${LIBELLE_LOCATION_MATERIEL}` : ''}</p>
              {c.type === 'LOCATION'
                ? <p className="mt-1 text-sm text-gray-500">{ligneListeLocation(c)}</p>
                : <p className="mt-1 text-sm text-gray-500">Début : {jourDe(c.dateDebut)} · Facturation {libellePeriodicite(c.periodiciteFacturationMois).toLowerCase()} · {libelleEngagement(c)}</p>}
              {c.contratMaintenance && <p className="mt-1 text-sm text-gray-500">Contrat de maintenance rattaché : {c.contratMaintenance.titre}</p>}
              {ligneResiliationListe(c) && <p className="mt-1 text-sm text-amber-800">{ligneResiliationListe(c)}</p>}
            </div>
            <span className={`self-start rounded-full px-3 py-1 text-sm font-medium ${c.statut === 'ACTIF' ? 'bg-emerald-50 text-emerald-700' : c.statut === 'ANNULE' ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-700'}`}>{LIBELLES_STATUT[c.statut]}</span>
          </div>
        </article>))}</div>}
    <Financeurs />
    {gereLesFactures(role) && <FacturationAutomatique regleActivation={isAdminRole(role)} lancePassage />}
  </div>;
}
