import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { SelecteurClient } from './SelecteurClient';
import { MOTIF_ENTIER_POSITIF, TITRE_ENTIER_POSITIF } from '../lib/saisiesDecimales';
import { motifInterventionValide, MOTIF_INTERVENTION_MAX, MOTIF_INTERVENTION_MIN } from '../lib/motifIntervention';
import { LIBELLES_PERIODICITE, LIBELLES_TERME, type ContratRecurrent, type TermeContrat } from '../lib/contratsRecurrents';
import {
  AIDE_LOCATION, AIDE_LOYER, corpsCreationLocation, corpsModificationLocation, LIBELLE_DUREE_LOCATION, LIBELLE_FINANCEUR, LIBELLE_LOYER,
  LIBELLE_NUMERO_DOSSIER, saisieLocationDe, saisieLocationVide, type Financeur, type SaisieLocation,
} from '../lib/financeurs';

// ---------------------------------------------------------------------------
// Création d'une location financée, ou modification de ses champs (lot K-6b ; serveur de K-6a). À la création, rien n'est
// prérempli (« pas de valeurs par defaut ») : client, financeur actif (liste de GET /api/financeurs), libellé, numéro de dossier,
// date de début, durée, périodicité et terme des loyers, loyer indicatif facultatif, date de signature facultative. En
// modification, le client, le financeur et la date de début sont figés ; seuls les champs changés partent, avec un motif et la
// version lue. Les bornes de la durée sont les paramètres d'engagement de la société : le serveur les rappelle dans son refus.
// ---------------------------------------------------------------------------
export function FormulaireLocation({ contrat, onFait, onAnnuler }: {
  contrat?: ContratRecurrent; onFait: (contrat: ContratRecurrent) => void; onAnnuler: () => void;
}) {
  const modification = !!contrat;
  const [initiale] = useState<SaisieLocation>(() => (contrat ? saisieLocationDe(contrat) : saisieLocationVide()));
  const [versionLue] = useState(contrat?.updatedAt);
  const [saisie, setSaisie] = useState<SaisieLocation>(initiale);
  const [clientId, setClientId] = useState('');
  const [financeurId, setFinanceurId] = useState('');
  const [dateDebut, setDateDebut] = useState('');
  const [motif, setMotif] = useState('');
  const [financeurs, setFinanceurs] = useState<Financeur[] | null>(null);
  const [erreurFinanceurs, setErreurFinanceurs] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const champ = <K extends keyof SaisieLocation>(cle: K, valeur: SaisieLocation[K]) => setSaisie((s) => ({ ...s, [cle]: valeur }));

  useEffect(() => {
    if (modification) return undefined;
    let actif = true;
    (async () => {
      try {
        const reponse = await apiFetch('/financeurs');
        const data = await reponse.json().catch(() => null);
        if (!actif) return;
        if (!reponse.ok) { setErreurFinanceurs(data?.error || 'Lecture des financeurs impossible.'); return; }
        setFinanceurs((data as Financeur[]).filter((f) => f.actif && f.client.actif));
      } catch {
        if (actif) setErreurFinanceurs('Lecture des financeurs impossible.');
      }
    })();
    return () => { actif = false; };
  }, [modification]);

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErreur('');
    let chemin = '/contrats-recurrents';
    let methode = 'POST';
    let corps: Record<string, unknown>;
    if (contrat) {
      corps = corpsModificationLocation(initiale, saisie);
      if (Object.keys(corps).length === 0) { setErreur('Aucune modification à enregistrer.'); return; }
      const motifValide = motifInterventionValide(motif);
      if (!motifValide) { setErreur(`Le motif doit compter de ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères, sans retour à la ligne ni caractère de contrôle.`); return; }
      corps = { ...corps, motif: motifValide, expectedUpdatedAt: versionLue };
      chemin = `/contrats-recurrents/${encodeURIComponent(contrat.id)}`;
      methode = 'PATCH';
    } else {
      corps = corpsCreationLocation({ clientId, financeurId, dateDebut }, saisie);
    }
    setEnvoi(true);
    try {
      const reponse = await apiFetch(chemin, { method: methode, body: JSON.stringify(corps) });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) { setErreur(data?.error || 'Enregistrement de la location financée impossible.'); return; }
      onFait(data as ContratRecurrent);
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form onSubmit={enregistrer} className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3 min-w-0">
      <h2 className="font-semibold">{modification ? 'Modifier la location financée' : 'Nouvelle location financée'}</h2>
      {!modification && <p className="text-sm text-gray-600 m-0">{AIDE_LOCATION}</p>}
      {!modification && <>
        <SelecteurClient id="client-location" name="clientId" label="Client locataire" required valeur={clientId} onChange={(c) => setClientId(c?.id ?? '')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-700">{LIBELLE_FINANCEUR}
            <select required className="form-input mt-1" value={financeurId} onChange={(e) => setFinanceurId(e.target.value)}>
              <option value="">Choisir…</option>
              {(financeurs ?? []).map((f) => <option key={f.id} value={f.id}>{f.client.raisonSociale}</option>)}
            </select>
            {erreurFinanceurs && <span role="alert" className="block text-xs text-red-700 mt-1">{erreurFinanceurs}</span>}
            {financeurs !== null && financeurs.length === 0 && <span className="block text-xs text-amber-800 mt-1">Aucun financeur actif : ajoutez-en un dans la section « Financeurs des locations financées ».</span>}
          </label>
          <label className="text-sm text-gray-700">Date de début (JJ-MM-AAAA)
            <input required inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
          </label>
        </div>
      </>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-gray-700 sm:col-span-2">Libellé
          <input required minLength={3} maxLength={200} className="form-input mt-1" value={saisie.libelle} onChange={(e) => champ('libelle', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">{LIBELLE_NUMERO_DOSSIER} chez le financeur
          <input required maxLength={50} className="form-input mt-1" value={saisie.numeroDossier} onChange={(e) => champ('numeroDossier', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Date de signature (facultative, JJ-MM-AAAA)
          <input inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" className="form-input mt-1" value={saisie.dateSignature} onChange={(e) => champ('dateSignature', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">{LIBELLE_DUREE_LOCATION} (mois)
          <input required inputMode="numeric" pattern={MOTIF_ENTIER_POSITIF} title={TITRE_ENTIER_POSITIF} className="form-input mt-1" value={saisie.dureeEngagementMois} onChange={(e) => champ('dureeEngagementMois', e.target.value)} />
        </label>
        <label className="text-sm text-gray-700">Périodicité des loyers
          <select required className="form-input mt-1" value={saisie.periodiciteFacturationMois} onChange={(e) => champ('periodiciteFacturationMois', e.target.value)}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_PERIODICITE).map(([mois, libelle]) => <option key={mois} value={mois}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">Terme des loyers
          <select required className="form-input mt-1" value={saisie.terme} onChange={(e) => champ('terme', e.target.value as TermeContrat | '')}>
            <option value="">Choisir…</option>
            {Object.entries(LIBELLES_TERME).map(([code, libelle]) => <option key={code} value={code}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700">{LIBELLE_LOYER} (facultatif, €)
          <input inputMode="decimal" className="form-input mt-1" value={saisie.loyerHt} onChange={(e) => champ('loyerHt', e.target.value)} />
          <span className="block text-xs text-gray-500 mt-1">{AIDE_LOYER}</span>
        </label>
      </div>
      {modification && <label className="text-sm text-gray-700 block">Motif (obligatoire)
        <input className="form-input mt-1" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder={`De ${MOTIF_INTERVENTION_MIN} à ${MOTIF_INTERVENTION_MAX} caractères`} />
      </label>}
      {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={envoi} className="btn btn-primary">{envoi ? 'Enregistrement…' : modification ? 'Enregistrer les modifications' : 'Créer la location'}</button>
        <button type="button" disabled={envoi} className="btn btn-secondary" onClick={onAnnuler}>Fermer</button>
      </div>
    </form>
  );
}
