import { useEffect, useId, useRef, useState } from 'react';
import { apiFetch } from '../api';
import {
  CHAMPS_MENTIONS, champsModifies, controleMentions, LIBELLES_MENTIONS, mentionsDeLaFacture, periodeDuAu, periodeEcheancierDeTrace,
  joursFacturesDeTrace, periodeSEcarte, RAPPEL_PERIODE_PLUS_COURTE, type ChampMention, type EcheanceTracee, type SaisieMentions,
} from '../lib/factureEcheance';
import { avertissementEcheancePaiement, lireReglagesPaiement } from '../lib/echeancePaiement';

// ---------------------------------------------------------------------------
// Mentions du brouillon d'une facture d'échéance d'un contrat récurrent (lot (k), K-1b-3), sous la liste de Factures :
// période couverte, date de la prestation, date de la facture et échéance de paiement (PATCH /api/factures/:id/brouillon,
// libellés du journal du serveur). Saisie en JJ-MM-AAAA ; seuls les champs modifiés partent. Quatre contrôles avant l'envoi,
// avec le message exact du serveur (format et dates inexistantes par planningDayToIso, période inversée, période hors de
// l'échéancier quand elle est connue (QN-1 A, lot CR-S1), prestation hors période) ; le serveur reste juge du reste, dont la
// borne des jours facturés de chaque ligne (QN-1 A). La période de l'échéancier, lue dans la traçabilité de la facture,
// sert de rappel ; tant que la période saisie en est plus courte (seul écart admis), un rappel permanent le dit (choix C10,
// réponse d'écran à RC-1). Les avertissements du serveur sont affichés tels quels après l'enregistrement. Depuis le lot
// « paramètres de facturation » (QN-4), un avertissement non bloquant quand l'échéance de paiement saisie dépasse le seuil
// réglé par la société (sans réglage lisible, rien ne s'affiche) ; l'échéance n'y est jamais recalculée.
// ---------------------------------------------------------------------------
export type BrouillonEcheance = { id: string } & Partial<Record<ChampMention, string | null>>;

export default function MentionsBrouillonEcheance({ facture, onFermer, onEnregistre }: {
  facture: BrouillonEcheance; onFermer: () => void; onEnregistre: () => void;
}) {
  const id = useId();
  const initiales = mentionsDeLaFacture(facture);
  const cleInitiales = CHAMPS_MENTIONS.map((champ) => initiales[champ]).join('|');
  const [saisie, setSaisie] = useState<SaisieMentions>(initiales);
  const [echeancier, setEcheancier] = useState<{ debut: string; fin: string } | null>(null);
  // Jours facturés des lignes (traçabilité, lot CR-S3, C3) : pas de rappel quand la période couverte est exactement la leur.
  const [joursFactures, setJoursFactures] = useState<{ debut: string; fin: string } | null>(null);
  const [seuilEcheance, setSeuilEcheance] = useState<number | null>(null);
  const envoiEnCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [enregistre, setEnregistre] = useState<string[] | null>(null);

  // Brouillon relu (après un enregistrement, « Actualiser ») : la saisie repart de ses valeurs.
  useEffect(() => {
    setSaisie(mentionsDeLaFacture(facture));
    // cleInitiales résume les cinq valeurs du brouillon.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleInitiales]);

  // Période de l'échéancier : rappel seulement ; sans elle (lecture en échec), rien ne s'affiche.
  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const res = await apiFetch(`/factures/${encodeURIComponent(facture.id)}/tracabilite`);
        if (!res.ok) return;
        const data = await res.json().catch(() => null) as { facture?: { echeancesFacturees?: EcheanceTracee[]; joursFactures?: { debut: string; fin: string } | null } } | null;
        if (actif) { setEcheancier(periodeEcheancierDeTrace(data?.facture)); setJoursFactures(joursFacturesDeTrace(data?.facture)); }
      } catch {
        // Rappel facultatif.
      }
    })();
    return () => { actif = false; };
  }, [facture.id]);

  // Seuil d'avertissement de l'échéance de paiement : avertissement facultatif, rien en cas d'échec.
  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const res = await apiFetch('/factures/reglages-paiement');
        if (!res.ok) return;
        const lus = lireReglagesPaiement(await res.json().catch(() => null));
        if (actif && lus) setSeuilEcheance(lus.seuilEcheancePaiementJours);
      } catch {
        // Avertissement facultatif.
      }
    })();
    return () => { actif = false; };
  }, []);
  const avertissementEcheance = avertissementEcheancePaiement(saisie.dateEmission, saisie.dateEcheance, seuilEcheance);

  const modifications = champsModifies(initiales, saisie);
  const rienAEnvoyer = Object.keys(modifications).length === 0;

  const enregistrer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (envoiEnCours.current || rienAEnvoyer) return;
    setErreur('');
    setEnregistre(null);
    const refus = controleMentions(saisie, echeancier);
    if (refus) return setErreur(refus);
    envoiEnCours.current = true;
    setEnvoi(true);
    try {
      const res = await apiFetch(`/factures/${encodeURIComponent(facture.id)}/brouillon`, { method: 'PATCH', body: JSON.stringify(modifications) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setErreur(data.error || 'Enregistrement des mentions impossible.');
      const avertissements = Array.isArray(data.avertissements) ? (data.avertissements as { message?: unknown }[]).map((a) => String(a?.message ?? '')).filter(Boolean) : [];
      setEnregistre(avertissements);
      onEnregistre();
    } catch (e) {
      setErreur(e instanceof Error && e.message ? e.message : 'Enregistrement des mentions impossible.');
    } finally {
      envoiEnCours.current = false;
      setEnvoi(false);
    }
  };

  return (
    <section id="mentions-echeance" role="region" aria-label="Mentions de l’échéance" className="rounded-xl border bg-white p-5 space-y-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold m-0">Mentions de l’échéance</h2>
        <button type="button" className="btn btn-secondary" onClick={onFermer}>Fermer</button>
      </div>
      {echeancier && <p className="text-sm m-0">Période de l’échéancier : {periodeDuAu(echeancier.debut, echeancier.fin)}</p>}
      {echeancier && periodeSEcarte(saisie, echeancier, joursFactures) && <p className="text-sm text-amber-800 m-0">{RAPPEL_PERIODE_PLUS_COURTE}</p>}
      {avertissementEcheance && <p role="status" aria-label="Avertissement sur l’échéance de paiement" className="text-sm text-amber-800 m-0">{avertissementEcheance}</p>}
      <form onSubmit={enregistrer} className="space-y-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CHAMPS_MENTIONS.map((champ) => (
            <div key={champ} className="space-y-1 min-w-0">
              <label htmlFor={`${id}-${champ}`} className="block text-sm font-medium">{LIBELLES_MENTIONS[champ]}</label>
              <input id={`${id}-${champ}`} inputMode="numeric" placeholder="JJ-MM-AAAA" className="form-input w-full" value={saisie[champ]}
                onChange={(e) => setSaisie((actuelle) => ({ ...actuelle, [champ]: e.target.value }))} />
            </div>
          ))}
        </div>
        <button type="submit" className="btn btn-primary" disabled={envoi || rienAEnvoyer}>Enregistrer les mentions</button>
      </form>
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      {enregistre && <div role="status" className="text-sm text-emerald-700 space-y-0.5">
        <p className="m-0">Mentions enregistrées.</p>
        {enregistre.map((message) => <p key={message} className="m-0 text-amber-800">{message}</p>)}
      </div>}
    </section>
  );
}
