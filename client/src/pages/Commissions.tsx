import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Wallet } from 'lucide-react';
import { apiFetch } from '../api';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { ReleveCommissions } from '../components/commissions/ReleveCommissions';
import { messageRefus } from '../lib/appelServeur';
import { formatCompanyDateTime, jourFrancais } from '../lib/dateFormatting';
import { isSuperAdminRole } from '../lib/droits';
import { fmtEuroCentime } from '../lib/formats';
import { LIBELLES_FAIT_GENERATEUR } from '../lib/plansCommerciaux';
import {
  LIBELLES_STATUT_MOIS, TEXTE_PREMIER_ARRETE, bornesLisibles, dernierMoisNavigable, libelleMois, moisDecale, texteConfirmationArrete,
  texteTransition, type MoisCommissions, type ProchainArrete, type ReleveCommercial,
} from '../lib/commissions';
import { useModules } from '../modules';
import { getCurrentUser } from '../roles';

// Page « Commissions » de l'administration (lot (i), sous-lot I-3a ; cadrage d'I-3, version 2, #1080, commentaire 8157037985).
// Ouverte au super administrateur, à l'administrateur et au directeur, comme GET /api/commissions (règle 10 du cadrage du lot) :
// relevés du mois de commission (règle 12), prime de suivi au mois ouvert, arrêté du mois par le super administrateur seul.
// Les refus du serveur s'affichent tels quels ; aucun montant n'est calculé ici.

function CaseSuivi({ releve, mois, recharger }: { releve: ReleveCommercial; mois: string; recharger: () => Promise<void> }) {
  const [erreur, setErreur] = useState('');
  const [enCours, setEnCours] = useState(false);
  const basculer = async (suiviAdministratif: boolean) => {
    setErreur(''); setEnCours(true);
    try {
      const res = await apiFetch(`/commerciaux/${releve.commercial.id}/prime-mensuelle`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ periode: mois, suiviAdministratif }),
      });
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Modification de la prime de suivi impossible.'));
        return;
      }
      // Écriture faite : une relecture impossible ne se lit pas comme un échec de la prime (N4 de l'audit des droits de #1110).
      try {
        await recharger();
      } catch {
        setErreur('Prime de suivi enregistrée. La relecture du relevé a échoué : rechargez la page.');
      }
    } catch {
      setErreur('Modification de la prime de suivi impossible.');
    } finally {
      setEnCours(false);
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <label className="inline-flex items-center gap-1 text-xs font-semibold text-gray-700">
        <input type="checkbox" checked={releve.objectifs.suiviAdministratif} disabled={enCours} onChange={(e) => basculer(e.target.checked)} />
        Marquer le suivi administratif de {libelleMois(mois)}
      </label>
      {erreur && <span role="alert" className="text-xs text-red-600">{erreur}</span>}
    </span>
  );
}

const Commissions = () => {
  const fuseau = useCompanyTimezone();
  const { libelleBaremeReduit } = useModules();
  const isSuper = isSuperAdminRole(getCurrentUser()?.role);
  const [prochain, setProchain] = useState<ProchainArrete | null>(null);
  const [mois, setMois] = useState<string | null>(null);
  const [donnees, setDonnees] = useState<MoisCommissions | null>(null);
  const [erreur, setErreur] = useState('');
  const [message, setMessage] = useState('');
  const [arretEnCours, setArretEnCours] = useState(false);
  const [aides, setAides] = useState<string[] | null>(null);

  // Aides de la saisie des régularisations (I-3b), rendues par le serveur (AIDES_REGULARISATION) : lues pour le super administrateur.
  useEffect(() => {
    if (!isSuper) return;
    apiFetch('/commissions/regularisations')
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { aides?: string[] } | null) => setAides(d?.aides ?? null))
      .catch(() => setAides(null));
  }, [isSuper]);

  const chargerProchain = useCallback(async () => {
    const res = await apiFetch('/commissions/prochain-arrete');
    if (!res.ok) throw new Error(await messageRefus(res, 'Lecture du prochain mois à arrêter impossible.'));
    const p = (await res.json()) as ProchainArrete;
    setProchain(p);
    return p;
  }, []);

  useEffect(() => {
    chargerProchain().then((p) => setMois(p.mois)).catch((e: Error) => setErreur(e.message));
  }, [chargerProchain]);

  const chargerMois = useCallback(async (cle: string) => {
    const res = await apiFetch(`/commissions?mois=${cle}`);
    if (!res.ok) throw new Error(await messageRefus(res, 'Lecture des commissions impossible.'));
    return (await res.json()) as MoisCommissions;
  }, []);

  // Seule la dernière demande s'affiche : une réponse dépassée (mois changé entre-temps) est ignorée.
  useEffect(() => {
    if (!mois) return;
    let actuelle = true;
    setDonnees(null);
    chargerMois(mois)
      .then((d) => { if (actuelle) { setDonnees(d); setErreur(''); } })
      .catch((e: Error) => { if (actuelle) setErreur(e.message); });
    return () => { actuelle = false; };
  }, [mois, chargerMois]);

  // Après une écriture : le mois affiché et le prochain mois à arrêter, qu'une prime de suivi d'un mois ancien peut déplacer
  // avant le premier arrêté (N2 du contrôle de cohérence de #1110).
  const recharger = useCallback(async () => {
    if (!mois) return;
    const [d] = await Promise.all([chargerMois(mois), chargerProchain()]);
    setDonnees(d);
  }, [mois, chargerMois, chargerProchain]);

  const arreter = async () => {
    if (!mois || !window.confirm(texteConfirmationArrete(mois))) return;
    setErreur(''); setMessage(''); setArretEnCours(true);
    try {
      const res = await apiFetch('/commissions/arretes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mois }) });
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Arrêté des commissions impossible.'));
        return;
      }
      setMessage(`Commissions de ${libelleMois(mois)} arrêtées.`);
      try {
        await recharger();
      } catch {
        setErreur('La relecture du relevé a échoué : rechargez la page.');
      }
    } catch {
      setErreur('Arrêté des commissions impossible.');
    } finally {
      setArretEnCours(false);
    }
  };

  const dernier = prochain ? dernierMoisNavigable(prochain) : null;
  const surProchain = !!prochain && mois === prochain.mois && donnees?.statut === 'OUVERT';
  // Régularisations : au mois ouvert qui suit le dernier arrêté seulement (aucune avant le premier arrêté), par le super administrateur.
  const edition = isSuper && surProchain && prochain && !prochain.premier && aides ? { aides, recharger } : undefined;

  return (
    <div>
      <div className="mb-4">
        <h1 className="text-primary font-bold m-0 flex items-center gap-2"><Wallet size={24} /> Commissions</h1>
        <p className="text-sm text-muted mt-1">Relevés des commissions par mois de commission, calculés selon les plans commerciaux.</p>
      </div>
      <div className="card">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-lg p-1.5">
            <button type="button" disabled={!mois} onClick={() => mois && setMois(moisDecale(mois, -1))} title="Mois précédent"
              className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500"><ChevronLeft size={16} /></button>
            <span className="text-sm font-semibold text-gray-700 px-2 min-w-[7rem] text-center">{mois ? libelleMois(mois) : '…'}</span>
            <button type="button" disabled={!mois || !dernier || mois >= dernier} onClick={() => mois && setMois(moisDecale(mois, 1))} title="Mois suivant"
              className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-500 disabled:opacity-30"><ChevronRight size={16} /></button>
          </div>
          {prochain && mois !== prochain.mois && (
            <button type="button" onClick={() => setMois(prochain.mois)} className="text-xs font-semibold px-2 py-1.5 rounded-md hover:bg-gray-100 text-accent">
              Prochain mois à arrêter ({libelleMois(prochain.mois)})
            </button>
          )}
        </div>

        {erreur && <p role="alert" className="text-sm text-red-600 mb-3">{erreur}</p>}
        {message && <p role="status" className="text-sm text-emerald-700 mb-3">{message}</p>}

        {!donnees ? (
          !erreur && <div className="text-center py-10 text-gray-400 italic">Chargement...</div>
        ) : (
          <>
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

            {isSuper && surProchain && prochain && (
              <div className="mb-4 space-y-2">
                {prochain.premier && <p role="note" className="text-xs text-gray-600">{TEXTE_PREMIER_ARRETE}</p>}
                {prochain.termine ? (
                  <button type="button" className="btn btn-primary" disabled={arretEnCours} onClick={arreter}>Arrêter le mois {libelleMois(prochain.mois)}</button>
                ) : !prochain.premier && donnees.reglages?.faitGenerateur ? (
                  <p className="text-xs text-gray-600">Ce mois se termine le {jourFrancais(prochain.dernierJour)} : il pourra être arrêté le lendemain.</p>
                ) : (
                  // Avant le premier arrêté ou sans fait générateur, le lendemain n'est pas promis (N3 du contrôle de cohérence de #1110).
                  <p className="text-xs text-gray-600">Ce mois se termine le {jourFrancais(prochain.dernierJour)}.</p>
                )}
              </div>
            )}

            {donnees.statut !== 'REPUTE_ARRETE' && !donnees.commerciaux.length && (
              <p className="text-gray-400 italic">Aucun commercial à afficher pour ce mois.</p>
            )}
            <div className="space-y-2">
              {donnees.commerciaux.map((r) => (
                <details key={r.commercial.id} className="rounded-lg border border-gray-200 p-3">
                  <summary className="cursor-pointer flex flex-wrap justify-between gap-2">
                    <span className="font-semibold text-gray-800">
                      {r.commercial.name}{!r.commercial.actif && <span className="text-xs text-gray-400"> (inactif)</span>}
                    </span>
                    <span className="font-bold text-purple-700 whitespace-nowrap">Montant dû : {fmtEuroCentime(r.montantDu)}</span>
                  </summary>
                  <div className="mt-3">
                    <ReleveCommissions
                      releve={r} statut={donnees.statut} fuseau={fuseau} libelleBaremeReduit={libelleBaremeReduit}
                      noteRegularisationNegative={donnees.noteRegularisationNegative}
                      actionSuivi={donnees.statut === 'OUVERT' ? <CaseSuivi releve={r} mois={donnees.mois} recharger={recharger} /> : undefined}
                      edition={edition}
                    />
                  </div>
                </details>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default Commissions;
