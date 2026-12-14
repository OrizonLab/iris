import { useEffect, useId, useState } from 'react';
import { apiFetch } from '../api';
import {
  TYPES_CLIENT, changerTypeClient, corpsIdentiteClient, estParticulier, libelleNomClient, saisieIdentiteClient, sirenExige,
  type IdentiteClientLue, type IdentiteClientSaisie,
} from '../lib/identiteClient';

// Identité d'une fiche client (lot 6a-2 bis, lot FE-1c, puis lot FE-2d-2). Signer un devis ou émettre une facture exige un nom
// (raison sociale, ou nom complet d'un particulier) et une adresse de facturation, plus un SIREN pour un client « B2B France »
// ou « Entité publique » (réponse Q1 A de Nelson du 13-12-2026). Une liste « Type de client » remplace la case « pas de
// SIRET » : choisir « Particulier » vide le SIREN, le SIRET, la TVA et l'adresse électronique de facturation, et retire leurs
// champs (le serveur les refuse à un particulier). Le SIRET, la TVA et l'adresse électronique de facturation sont facultatifs ;
// « Prêt à facturer » signale ce qui manque pour la facturation électronique.
export type { IdentiteClientSaisie } from '../lib/identiteClient';

export function ChampsIdentiteClient({ valeurs, onChange, autoFocus = false }: {
  valeurs: IdentiteClientSaisie;
  onChange: (valeurs: IdentiteClientSaisie) => void;
  autoFocus?: boolean;
}) {
  const id = useId();
  const particulier = estParticulier(valeurs.typeClient);
  const sirenObligatoire = sirenExige(valeurs.typeClient);
  const texte = (cle: 'siren' | 'siret' | 'tvaIntra' | 'adresseFacturationElectronique', libelle: string, aide: string, numerique = false) => (
    <div className="min-w-0" key={cle}>
      <label htmlFor={`${id}-${cle}`} className="text-sm font-medium">{libelle}</label>
      <input id={`${id}-${cle}`} inputMode={numerique ? 'numeric' : undefined} autoComplete="off" value={valeurs[cle]} aria-describedby={`${id}-${cle}-aide`}
        onChange={e => onChange({ ...valeurs, [cle]: e.target.value })} className="mt-1 w-full border rounded px-3 py-2" />
      <p id={`${id}-${cle}-aide`} className="mt-1 text-xs text-gray-500">{aide}</p>
    </div>
  );
  return <>
    <div className="min-w-0">
      <label htmlFor={`${id}-type`} className="text-sm font-medium">Type de client</label>
      <select id={`${id}-type`} value={valeurs.typeClient} aria-describedby={`${id}-type-aide`} onChange={e => onChange(changerTypeClient(valeurs, e.target.value))} className="mt-1 w-full border rounded px-3 py-2 bg-white">
        {TYPES_CLIENT.map(type => <option key={type.valeur} value={type.valeur}>{type.libelle}</option>)}
      </select>
      <p id={`${id}-type-aide`} className="mt-1 text-xs text-gray-500">{particulier ? 'Un particulier n’a ni SIREN, ni SIRET, ni TVA intracommunautaire, ni adresse électronique de facturation.' : sirenObligatoire ? 'Le SIREN est exigé pour signer un devis ou émettre une facture.' : 'Le SIREN est facultatif pour ce type de client.'}</p>
    </div>
    <div className="min-w-0">
      <label htmlFor={`${id}-nom`} className="text-sm font-medium">{libelleNomClient(valeurs.typeClient)}</label>
      <input id={`${id}-nom`} autoFocus={autoFocus} required value={valeurs.raisonSociale} onChange={e => onChange({ ...valeurs, raisonSociale: e.target.value })} className="mt-1 w-full border rounded px-3 py-2" />
    </div>
    {!particulier && texte('siren', 'SIREN', sirenObligatoire ? '9 chiffres, exigé pour signer un devis ou émettre une facture.' : 'Facultatif : 9 chiffres.', true)}
    {!particulier && texte('siret', 'SIRET', 'Facultatif : 14 chiffres, qui commencent par le SIREN.', true)}
    {!particulier && texte('tvaIntra', 'TVA intracommunautaire', 'Facultatif : code d’un État membre de l’Union européenne suivi du numéro ; une TVA française (FR) finit par le SIREN.')}
    {!particulier && texte('adresseFacturationElectronique', 'Adresse électronique de facturation', 'Facultatif : identifiant d’adressage de la facturation électronique, et non une adresse e-mail. Il commence par le SIREN : le SIREN seul, ou le SIREN suivi d’un tiret bas et d’un complément.')}
  </>;
}

// Formulaire de la fiche client, pour qui gère les clients (administration et assistante technique, cf.
// gereLesClients) : l'identité enregistrée est relue par la page après succès (`onEnregistre`).
export function FormulaireIdentiteClient({ client, onEnregistre }: {
  client: IdentiteClientLue & { id: string };
  onEnregistre: () => Promise<void> | void;
}) {
  const { id, raisonSociale, typeClient, siren, siret, tvaIntra, adresseFacturationElectronique } = client;
  const [valeurs, setValeurs] = useState<IdentiteClientSaisie>(() => saisieIdentiteClient(client));
  const [erreur, setErreur] = useState('');
  const [succes, setSucces] = useState('');
  const [enCours, setEnCours] = useState(false);
  // Une fiche relue (après un enregistrement, ou une autre fiche) remplace la saisie.
  useEffect(() => {
    setValeurs(saisieIdentiteClient({ raisonSociale, typeClient, siren, siret, tvaIntra, adresseFacturationElectronique }));
  }, [id, raisonSociale, typeClient, siren, siret, tvaIntra, adresseFacturationElectronique]);
  const enregistrer = async (event: React.FormEvent) => {
    event.preventDefault(); setErreur(''); setSucces(''); setEnCours(true);
    try {
      const res = await apiFetch(`/clients/${id}`, { method: 'PUT', body: JSON.stringify(corpsIdentiteClient(valeurs)) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Enregistrement impossible.');
      await onEnregistre();
      setSucces('Identité du client enregistrée.');
    } catch (e) { setErreur(e instanceof Error ? e.message : 'Enregistrement impossible.'); } finally { setEnCours(false); }
  };
  return <form onSubmit={enregistrer} aria-label="Identité du client" className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
    <ChampsIdentiteClient valeurs={valeurs} onChange={v => { setValeurs(v); setSucces(''); }} />
    <div className="md:col-span-3 flex flex-wrap items-center gap-3">
      <button className="btn btn-primary w-fit" type="submit" disabled={enCours}>Enregistrer l’identité</button>
      {succes && <p role="status" className="text-sm text-emerald-700">{succes}</p>}
    </div>
    {erreur && <p role="alert" className="md:col-span-3 text-sm text-red-600">{erreur}</p>}
  </form>;
}
