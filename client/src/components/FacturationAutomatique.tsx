import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReceiptText } from 'lucide-react';
import { apiFetch } from '../api';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { formatCompanyDateTime } from '../lib/dateFormatting';
import { jourDe, periodeLisible } from '../lib/contratsRecurrents';
import { libelleStatutFacturation } from '../lib/factureEcheance';
import { fmtMontantDocument } from '../lib/formats';
import {
  MESSAGE_LECTURE_IMPOSSIBLE, NOTE_TRANSMISSION, TEXTE_ACTIVATION, bilanFacturation, etatActivation, libelleDeclenchement,
  montantPeriode, noteJourNonOuvre, periodeDe, refuseeAuDernierPassage, suitePeriode, titrePeriodesRefusees,
  type EtatFacturationAutomatique, type ExecutionFacturation,
} from '../lib/facturationAutomatique';
import { CalendrierSociete } from './CalendrierSociete';
import TransmissionsFacture from './TransmissionsFacture';

// ---------------------------------------------------------------------------
// Facturation automatique des contrats récurrents (lot K-2b, écrans de K-2a, #981) : réglage, dernier passage, factures
// émises par Iris à transmettre, périodes dues sans facture, alerte et passage lancé à la main. Sur le modèle de la génération
// des visites (GenerationVisites.tsx). Ouverte aux comptes qui gèrent les contrats récurrents et les factures (administration
// et assistante technique, gardes de GET /api/contrats-recurrents/facturation-automatique) ; le réglage reste à
// l'administration (PUT /api/parametres), comme le serveur, ainsi que le calendrier de la société (lot K-2c : jours ouvrés).
// ---------------------------------------------------------------------------
async function lireEtat(): Promise<EtatFacturationAutomatique> {
  const res = await apiFetch('/contrats-recurrents/facturation-automatique');
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || MESSAGE_LECTURE_IMPOSSIBLE);
  return data as EtatFacturationAutomatique;
}

function Alerte({ texte, lien }: { texte: string; lien?: boolean }) {
  return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">
    {texte}{lien && <> <Link to="/contrats-recurrents" className="font-medium underline">Contrats récurrents</Link></>}
  </div>;
}

// Alerte seule, en tête de l'écran des factures (choix par défaut, à confirmer) : rien sans alerte ni si l'état ne se lit pas.
export function AlerteFacturationAutomatique() {
  const [alerte, setAlerte] = useState<string | null>(null);
  useEffect(() => {
    let annule = false;
    lireEtat().then((etat) => { if (!annule) setAlerte(etat.alerte); }).catch(() => undefined);
    return () => { annule = true; };
  }, []);
  return alerte ? <Alerte texte={alerte} lien /> : null;
}

function DernierPassage({ execution, active }: { execution: ExecutionFacturation; active: boolean }) {
  const fuseau = useCompanyTimezone();
  return <div className="text-sm text-gray-700 space-y-2">
    <p>
      Dernier passage : {formatCompanyDateTime(execution.debut, fuseau)} ({libelleDeclenchement(execution)}, périodes prévues jusqu’au {jourDe(execution.jour)})
      {execution.statut === 'EN_COURS' ? ' : en cours.' : ` : ${bilanFacturation(execution)}${execution.statut === 'ECHEC' ? ', en échec' : ''}.`}
    </p>
    {execution.periodesRefusees.length > 0 && <div><p className="font-medium">{titrePeriodesRefusees(active)}</p>
      <ul className="list-disc pl-5">{execution.periodesRefusees.map((p, index) => <li key={`${p.contratId}-${p.periodeDebut ?? index}`}>
        {p.libelle} ({p.client}{p.periodeDebut ? `, ${periodeDe(p.periodeDebut)}` : ''}) : {p.motif}
      </li>)}</ul></div>}
    {execution.erreurs.length > 0 && <div className="text-red-700"><p className="font-medium">Erreurs</p>
      <ul className="list-disc pl-5">{execution.erreurs.map((e, index) => <li key={`${e.contratId ?? 'erreur'}-${e.periodeDebut ?? index}`}>
        {e.libelle ? `${e.libelle}${e.periodeDebut ? `, ${periodeDe(e.periodeDebut)}` : ''} : ` : ''}{e.message}
      </li>)}</ul></div>}
  </div>;
}

// `regleActivation` : activation, désactivation et jours ouvrés (administration) ; `lancePassage` : « Lancer la facturation
// maintenant », refusé un jour non ouvré.
export function FacturationAutomatique({ regleActivation, lancePassage }: { regleActivation: boolean; lancePassage: boolean }) {
  const [etat, setEtat] = useState<EtatFacturationAutomatique | null>(null);
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  // Facture dont le panneau « Transmissions » est ouvert (lot K-2d) ; il reste ouvert quand la facture sort de la liste.
  const [aTransmettre, setATransmettre] = useState<{ id: string; libelle: string } | null>(null);
  // Un second clic avant la fin du premier envoi ne relance rien.
  const envoi = useRef(false);

  const charger = useCallback(async () => {
    try {
      setEtat(await lireEtat());
    } catch (err) {
      setErreur(err instanceof Error ? err.message : MESSAGE_LECTURE_IMPOSSIBLE);
    }
  }, []);
  useEffect(() => { void charger(); }, [charger]);

  const agir = async (action: () => Promise<void>) => {
    if (envoi.current) return;
    envoi.current = true;
    setEnCours(true); setErreur(''); setSucces('');
    try {
      await action();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Action impossible.');
    } finally {
      envoi.current = false;
      setEnCours(false);
    }
  };

  const regler = (active: boolean) => void agir(async () => {
    const res = await apiFetch('/parametres', { method: 'PUT', body: JSON.stringify({ facturationAutomatique: active }) });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setErreur(data?.error || 'Enregistrement du réglage impossible.');
    setConfirmation(false);
    setSucces(active ? `Facturation automatique activée depuis le ${jourDe(data.facturationAutomatiqueDepuis)}.` : 'Facturation automatique désactivée.');
    await charger();
  });

  const lancer = () => void agir(async () => {
    const res = await apiFetch('/contrats-recurrents/facturation-automatique/passages', { method: 'POST' });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setErreur(data?.error || 'Facturation automatique impossible.');
    setEtat(data.etat as EtatFacturationAutomatique);
    const execution = data.execution as ExecutionFacturation;
    if (execution.statut === 'REUSSIE') setSucces(`Facturation terminée : ${bilanFacturation(execution)}.`);
  });

  const depuis = etat?.facturationAutomatiqueDepuis ?? null;
  return <section aria-labelledby="titre-facturation-automatique" className="rounded-xl border bg-white p-5 shadow-sm space-y-4 break-words">
    <h2 id="titre-facturation-automatique" className="flex items-center gap-2 font-semibold text-gray-900"><ReceiptText size={18} /> Facturation automatique</h2>
    <p className="text-sm text-gray-600">Une fois activée, Iris crée et émet chaque jour ouvré la facture de chaque période dont la date prévue est arrivée, depuis le jour d’activation ; une période prévue un jour non ouvré est facturée le jour ouvré suivant. Iris n’envoie rien : chaque facture émise se transmet au client le jour même, par le canal exigé pour ce client.</p>
    {etat?.alerte && <Alerte texte={etat.alerte} />}
    {erreur && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">{erreur}</div>}
    {succes && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-700">{succes}</div>}
    {etat && <>
      {(depuis || confirmation) && !etat.minuteurActif && <p className="text-sm text-amber-700">La facturation automatique est arrêtée sur ce serveur : seules les facturations lancées ici s’exécutent.</p>}
      {(depuis || confirmation) && !etat.jourOuvre && <p className="text-sm text-amber-700">{noteJourNonOuvre(etat.prochainJourOuvre)}</p>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <p className="text-sm text-gray-700">{etatActivation(depuis)}{!regleActivation && ' Réglée par l’administration.'}</p>
        {regleActivation && !depuis && !confirmation && <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => setConfirmation(true)}>Activer…</button>}
        {regleActivation && depuis && <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => regler(false)}>Désactiver</button>}
        {lancePassage && <button type="button" className="btn btn-primary" disabled={enCours || !depuis || !etat.jourOuvre} onClick={lancer}>{enCours ? 'Facturation…' : 'Lancer la facturation maintenant'}</button>}
      </div>
      {confirmation && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 space-y-2">
        <p>{TEXTE_ACTIVATION}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={enCours} onClick={() => regler(true)}>Confirmer l’activation</button>
          <button type="button" className="btn btn-secondary" disabled={enCours} onClick={() => setConfirmation(false)}>Annuler</button>
        </div>
      </div>}
      {/* Calendrier en lecture : il se règle dans Administration → Calendrier (lot J-1). */}
      <CalendrierSociete calendrier={etat.calendrier} modifiable={false} onEnregistre={async (message) => { setSucces(message); await charger(); }} />
      {etat.derniereExecution && <DernierPassage execution={etat.derniereExecution} active={!!depuis} />}

      <div className="space-y-2">
        <h3 className="font-medium text-gray-900">Factures émises par Iris à transmettre au client</h3>
        {etat.facturesAEnvoyer.length === 0 ? <p className="text-sm text-gray-500">Aucune facture émise par Iris à transmettre.</p> : <>
          <ul className="divide-y rounded-lg border text-sm">{etat.facturesAEnvoyer.map((f) => <li key={f.id} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <span><span className="font-medium">{f.numero ?? 'Sans numéro'}</span> du {jourDe(f.dateEmission)} · {f.client.raisonSociale}{f.contrat ? ` · ${f.contrat.libelle}` : ''}</span>
            <span className="flex flex-wrap items-center gap-2">{fmtMontantDocument(f.totalTtc)} TTC{f.enRetard && <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">Non transmise le jour de son émission</span>}
              <button type="button" className="btn btn-secondary" aria-label={`Noter la transmission de la facture ${f.numero ?? ''}`.trim()} aria-expanded={aTransmettre?.id === f.id} aria-controls="transmissions-facture"
                onClick={() => setATransmettre(aTransmettre?.id === f.id ? null : { id: f.id, libelle: `la facture ${f.numero ?? ''}`.trim() })}>Noter la transmission</button></span>
          </li>)}</ul>
          <p className="text-sm text-gray-600">{NOTE_TRANSMISSION} <Link to="/factures" className="underline">Factures</Link></p>
        </>}
        {aTransmettre && <TransmissionsFacture key={aTransmettre.id} factureId={aTransmettre.id} libellePiece={aTransmettre.libelle}
          onFermer={() => setATransmettre(null)} onModifiee={() => void charger()} />}
      </div>

      <div className="space-y-2">
        <h3 className="font-medium text-gray-900">Périodes dues sans facture</h3>
        {etat.periodesSansFacture.length === 0 ? <p className="text-sm text-gray-500">Aucune période due sans facture.</p>
          : <ul className="divide-y rounded-lg border text-sm">{etat.periodesSansFacture.map((p) => <li key={`${p.contrat.id}-${p.periodeDebut}`} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <span><Link to={`/contrats-recurrents/${encodeURIComponent(p.contrat.id)}`} className="font-medium underline">{p.contrat.libelle}</Link> · {p.client.raisonSociale} · {periodeLisible(p.periodeDebut, p.periodeFin)}, prévue le {jourDe(p.dateFacturationPrevue)} · {libelleStatutFacturation(p.statutFacturation)}</span>
            <span className="flex flex-col sm:items-end"><span>{montantPeriode(p)}</span><span className={p.repriseAutomatique && !refuseeAuDernierPassage(p, etat.derniereExecution) ? 'text-gray-500' : 'text-amber-700'}>{suitePeriode(p, refuseeAuDernierPassage(p, etat.derniereExecution))}</span></span>
          </li>)}</ul>}
      </div>
    </>}
  </section>;
}
