import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api';
import { fmtMontantDocument } from '../lib/formats';
import { jourDe, tvaLisible } from '../lib/contratsRecurrents';
import {
  colonnesLigneApercu, enTetePrixUnitaireApercu, groupesAlertes, periodeCouverteLisible, periodeDuAu, TITRE_ALERTES_CREATION, TITRE_ALERTES_EMISSION, TITRE_RAPPELS,
  type ApercuFactureEcheance,
} from '../lib/factureEcheance';
import { avertissementEcheancePaiement, echeancePreremplie, lireReglagesPaiement, type ReglagesPaiement } from '../lib/echeancePaiement';

// ---------------------------------------------------------------------------
// Préparation de la facture d'une échéance (lot (k), K-1b-3), sous l'échéancier de la fiche d'un contrat récurrent :
// aperçu rendu par le serveur (GET …/echeances/:periodeDebut/apercu-facture), puis création du brouillon (POST
// …/echeances/:periodeDebut/facture, avec le total HT de l'aperçu lu : un changement entre les deux est refusé). Les colonnes,
// la sous-ligne, la mention de régularisation et les libellés des totaux sont ceux du PDF (choix C7) ; l'écran n'additionne
// rien et ne recompose aucun texte de montant. Alertes en trois groupes (C8 ; rappels sans refus, CR-S1), messages du
// serveur tels quels. Dates
// préremplies au jour de la société rendu par l'aperçu (choix 7 de la v3) ; depuis le lot « paramètres de facturation »
// (RC-17, QN-4), l'échéance de paiement à ce jour plus le délai de paiement par défaut, qu'elle suit tant qu'elle n'est pas
// modifiée à la main ; sans réglages lisibles, elle n'est pas préremplie (saisie à la main, jamais de repli sur la date de
// la facture), et un avertissement non bloquant s'affiche au-delà du seuil réglé. Avertissement avant la création (C9) : un
// brouillon d'échéance fige le contrat tant qu'il n'est pas abandonné (QN-5 A, lot CR-S2 ; B5 du contrôle du cadrage).
// Le serveur reste juge de tout refus.
// ---------------------------------------------------------------------------
const ECHEC_REGLAGES_PAIEMENT = 'Le délai de paiement par défaut n’a pas pu être lu : saisissez l’échéance de paiement.';
type Props = { contratId: string; periode: { debut: string; fin: string }; onFermer: () => void; onModifie: () => void };

export default function PreparationFactureEcheance({ contratId, periode, onFermer, onModifie }: Props) {
  const id = useId();
  const [apercu, setApercu] = useState<ApercuFactureEcheance | null>(null);
  const [erreurLecture, setErreurLecture] = useState('');
  const [chargement, setChargement] = useState(true);
  const [relecture, setRelecture] = useState(0);
  const [dates, setDates] = useState({ dateEmission: '', dateEcheance: '' });
  const [reglages, setReglages] = useState<ReglagesPaiement | null>(null);
  const [erreurReglages, setErreurReglages] = useState('');
  const [echeanceModifiee, setEcheanceModifiee] = useState(false);
  // Verrou synchrone : un double clic n'envoie qu'une demande, avant même que l'état n'ait désactivé le bouton.
  const envoiEnCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [cree, setCree] = useState(false);
  const chemin = `/contrats-recurrents/${encodeURIComponent(contratId)}/echeances/${encodeURIComponent(periode.debut)}`;

  useEffect(() => {
    let actif = true;
    setChargement(true);
    setErreurLecture('');
    (async () => {
      try {
        const res = await apiFetch(`${chemin}/apercu-facture`);
        const data = await res.json().catch(() => ({}));
        if (!actif) return;
        if (!res.ok) { setApercu(null); setErreurLecture(data.error || 'Aperçu de la facture de l’échéance impossible.'); return; }
        const lu = data as ApercuFactureEcheance;
        setApercu(lu);
        // Jour de la société (AAAA-MM-JJ), et non du navigateur ; une saisie déjà faite est gardée à la relecture.
        setDates((actuelles) => ({ ...actuelles, dateEmission: actuelles.dateEmission || jourDe(lu.aujourdhui) }));
      } catch (e) {
        if (actif) { setApercu(null); setErreurLecture(e instanceof Error && e.message ? e.message : 'Aperçu de la facture de l’échéance impossible.'); }
      } finally {
        if (actif) setChargement(false);
      }
    })();
    return () => { actif = false; };
  }, [chemin, relecture]);

  // Réglages de l'échéance de paiement, lus une fois : un échec laisse l'échéance à saisir, et le dit.
  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const res = await apiFetch('/factures/reglages-paiement');
        const lus = res.ok ? lireReglagesPaiement(await res.json().catch(() => null)) : null;
        if (!actif) return;
        if (lus) setReglages(lus);
        else setErreurReglages(ECHEC_REGLAGES_PAIEMENT);
      } catch {
        if (actif) setErreurReglages(ECHEC_REGLAGES_PAIEMENT);
      }
    })();
    return () => { actif = false; };
  }, []);
  useEffect(() => {
    if (!reglages || echeanceModifiee) return;
    setDates((d) => (d.dateEmission && !d.dateEcheance ? { ...d, dateEcheance: echeancePreremplie(d.dateEmission, reglages.delaiPaiementJours) } : d));
  }, [reglages, apercu, echeanceModifiee]);
  const changerDateFacture = (valeur: string) => setDates((d) => {
    const suivie = reglages && !echeanceModifiee ? echeancePreremplie(valeur, reglages.delaiPaiementJours) : '';
    return { dateEmission: valeur, dateEcheance: suivie || d.dateEcheance };
  });
  const avertissementEcheance = avertissementEcheancePaiement(dates.dateEmission, dates.dateEcheance, reglages?.seuilEcheancePaiementJours);

  // Bouton désactivé dès la demande de relecture, dans le même rendu que la fin de l'envoi (T1 de l'audit des montants).
  const relire = () => { setChargement(true); setRelecture((n) => n + 1); onModifie(); };

  const creer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!apercu || envoiEnCours.current) return;
    envoiEnCours.current = true;
    setEnvoi(true);
    setErreur('');
    try {
      const corps = { dateEmission: dates.dateEmission.trim(), dateEcheance: dates.dateEcheance.trim(), totalHtAttendu: apercu.totalHt };
      const res = await apiFetch(`${chemin}/facture`, { method: 'POST', body: JSON.stringify(corps) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { setCree(true); onModifie(); return; }
      if (res.status < 500 && data.error) {
        setErreur(data.error);
        // L'échéance, sa facture ou le contrat ont changé depuis l'aperçu : aperçu et échéancier relus.
        if (res.status === 409) relire();
        return;
      }
      setErreur(data.error || 'La création du brouillon n’a pas pu être confirmée : relisez l’échéancier avant de réessayer.');
      relire();
    } catch {
      setErreur('La création du brouillon n’a pas pu être confirmée : relisez l’échéancier avant de réessayer.');
      relire();
    } finally {
      envoiEnCours.current = false;
      setEnvoi(false);
    }
  };

  const alertes = groupesAlertes(apercu?.alertes ?? []);
  return (
    <section id="preparation-facture-echeance" role="region" aria-label="Préparation de la facture de l’échéance" className="rounded-xl border bg-white p-5 shadow-sm space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold m-0">{apercu?.complementaire ? 'Facture complémentaire de l’échéance' : 'Facture de l’échéance'} {periodeDuAu(periode.debut, periode.fin)}</h3>
        <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
      {chargement && <p role="status" className="text-sm m-0">Chargement de l’aperçu…</p>}
      {erreurLecture && <p role="alert" className="text-sm text-red-700 m-0">{erreurLecture}</p>}
      {apercu && <>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm" aria-label="Lignes de la facture de l’échéance">
            <thead className="bg-gray-50 text-left text-gray-500">
              <tr><th className="p-2">Désignation</th><th className="p-2">Qté</th><th className="p-2">{enTetePrixUnitaireApercu(apercu.lignes)}</th><th className="p-2">TVA</th><th className="p-2">Total HT</th></tr>
            </thead>
            <tbody>{apercu.lignes.map((ligne) => {
              const colonnes = colonnesLigneApercu(ligne);
              return <tr key={ligne.ligneId} className="border-t align-top">
                <td className="p-2 min-w-48">{ligne.designation}
                  {ligne.sousLigne && <span className="block text-xs text-gray-600">{ligne.sousLigne}</span>}
                  {ligne.mentionRegularisation && <span className="block text-xs text-gray-600">{ligne.mentionRegularisation}</span>}
                </td>
                <td className="p-2">{colonnes.quantite}</td>
                <td className="p-2 whitespace-nowrap">{colonnes.prixUnitaireHt}</td>
                <td className="p-2 whitespace-nowrap">{colonnes.tva}</td>
                <td className="p-2 whitespace-nowrap">{colonnes.totalHt}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <div aria-label="Totaux de la facture de l’échéance" className="text-sm text-right space-y-0.5">
          <p className="m-0">Total HT : {fmtMontantDocument(apercu.totalHt)}</p>
          {apercu.ventilationTva.map((v) => <p key={v.tauxTva} className="m-0">TVA {tvaLisible(v.tauxTva)} sur {fmtMontantDocument(v.totalHt)} : {fmtMontantDocument(v.totalTva)}</p>)}
          <p className="m-0">TVA totale : {fmtMontantDocument(apercu.totalTva)}</p>
          <p className="m-0 font-semibold">Total TTC : {fmtMontantDocument(apercu.totalTtc)}</p>
        </div>
        <div className="text-sm space-y-0.5">
          <p className="m-0">{periodeCouverteLisible(apercu.mentions.periodeDebut, apercu.mentions.periodeFin)}</p>
          <p className="m-0">Date de la prestation : {jourDe(apercu.mentions.datePrestation)}</p>
          <p className="m-0 text-gray-600">Elles se modifient sur le brouillon, depuis Factures.</p>
          <p className="m-0 text-gray-600">Aperçu des lignes et des totaux : les mentions légales et les conditions d’escompte s’y ajouteront, et le texte de régularisation imprimé sera celui en vigueur à l’émission.</p>
        </div>
        {alertes.creation.length > 0 && <div role="alert" aria-label="Refus de la création" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          <p className="m-0 font-medium">{TITRE_ALERTES_CREATION}</p>
          <ul className="m-0 list-disc pl-5">{alertes.creation.map((a) => <li key={a.code}>{a.message}</li>)}</ul>
        </div>}
        {alertes.emission.length > 0 && <div role="status" aria-label="Refus de l’émission" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          <p className="m-0 font-medium">{TITRE_ALERTES_EMISSION}</p>
          <ul className="m-0 list-disc pl-5">{alertes.emission.map((a) => <li key={a.code}>{a.message}</li>)}</ul>
        </div>}
        {alertes.rappels.length > 0 && <div role="status" aria-label="Rappels avant l’émission" className="rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">
          <p className="m-0 font-medium">{TITRE_RAPPELS}</p>
          <ul className="m-0 list-disc pl-5">{alertes.rappels.map((a) => <li key={a.code}>{a.message}</li>)}</ul>
        </div>}
      </>}
      {cree ? <p role="status" className="text-sm text-emerald-700 m-0">
        Brouillon créé : il ne porte aucun numéro tant qu’il n’est pas émis. Ses mentions se modifient et il s’émet depuis Factures.{' '}
        <Link to="/factures" className="underline">Ouvrir Factures</Link>
      </p> : apercu && <form onSubmit={creer} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 min-w-0">
            <label htmlFor={`${id}-emission`} className="block text-sm font-medium">Date de la facture</label>
            <input id={`${id}-emission`} required pattern="\d{2}-\d{2}-\d{4}" inputMode="numeric" placeholder="JJ-MM-AAAA" className="form-input w-full"
              value={dates.dateEmission} onChange={(e) => changerDateFacture(e.target.value)} />
          </div>
          <div className="space-y-1 min-w-0">
            <label htmlFor={`${id}-echeance`} className="block text-sm font-medium">Échéance de paiement</label>
            <input id={`${id}-echeance`} required pattern="\d{2}-\d{2}-\d{4}" inputMode="numeric" placeholder="JJ-MM-AAAA" className="form-input w-full"
              value={dates.dateEcheance} onChange={(e) => { setEcheanceModifiee(true); setDates((d) => ({ ...d, dateEcheance: e.target.value })); }} />
            {erreurReglages && <p role="alert" className="text-sm text-red-700 m-0">{erreurReglages}</p>}
            {avertissementEcheance && <p role="status" aria-label="Avertissement sur l’échéance de paiement" className="text-sm text-amber-700 m-0">{avertissementEcheance}</p>}
          </div>
        </div>
        <p className="text-sm text-amber-800 m-0">Une fois créé, le brouillon fige le contrat, qui ne se modifie plus ; un brouillon créé par erreur s’abandonne depuis l’écran Factures, avec un motif.</p>
        <button type="submit" className="btn btn-primary" disabled={envoi || chargement || alertes.creation.length > 0 || (!reglages && !erreurReglages)}>Créer le brouillon</button>
      </form>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
    </section>
  );
}
