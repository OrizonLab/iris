import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { useCompanyTimezone, useFuseauSocieteConnu } from '../companyTimezoneContext';
import { companyDateInputValue } from '../lib/dateFormatting';
import { AIDE_REGIME_ASSOCIATION, AIDE_REGIME_PARTICULIER, LIBELLE_REGIME, jourDe, regimePropose } from '../lib/contratsRecurrents';
import { AIDE_LOCATION_MATERIEL, LIBELLE_LOCATION_MATERIEL } from '../lib/locationMateriel';

export type CibleConversionDevis = 'INTERVENTION' | 'CONTRAT' | 'ABONNEMENT';
type ClientDetail = {
  id: string; raisonSociale: string; typeClient?: string | null;
  sites: { id: string; nom: string; ville: string }[];
  contacts: { id: string; prenom?: string | null; nom: string }[];
};
type Props = {
  devis: { id: string; numero: string; version: number; objet: string; client: { id: string; raisonSociale: string }; abonnement?: { dateDebutPrevue: string | null } | null; conversions?: { cibleType: string }[] };
  cible: CibleConversionDevis;
  onFermer: () => void;
  onConverti: () => void;
};

// Lot pilote 4 (décision A7) : un devis signé crée son intervention SAV ou son contrat de
// maintenance, sans ressaisie du client ni de l'objet. Le formulaire ne demande que ce que le
// devis ne porte pas : site et contact, priorité et date souhaitée pour l'intervention ;
// périodicité, durée, date de début et couverture pour le contrat.
// Abonnement (lot K-5b ; serveur : lot K-5a-2, server/src/domaines/devis/conversionAbonnement.ts) : les conditions et les lignes
// sont celles du devis signé et ne se saisissent pas ; seuls se saisissent le libellé, la date de début quand le devis n'en
// annonce pas (au plus tôt le jour de la signature), et le régime du client, imposé pour un particulier (non envoyé : le serveur
// l'impose), proposé pour une association, d'après le type du client lu à l'ouverture. Une date annoncée est reprise telle
// quelle, avec un avertissement (choix par défaut, à confirmer, d'après N-1040-8 de l'avis de l'expert-comptable sur #1040) :
// les échéances courent depuis elle ; un devis sans conversion se révise, un devis déjà converti non (serveur, creerRevision),
// et le texte dit alors la correction par avoir des périodes facturées non servies (N-1045-1 de son avis sur #1045).
export default function ConversionDevis({ devis, cible, onFermer, onConverti }: Props) {
  const fuseau = useCompanyTimezone();
  const fuseauConnu = useFuseauSocieteConnu();
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [erreurClient, setErreurClient] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const enCours = useRef(false);
  const intervention = cible === 'INTERVENTION';
  const abonnement = cible === 'ABONNEMENT';
  const debutAnnonce = abonnement && devis.abonnement?.dateDebutPrevue ? jourDe(devis.abonnement.dateDebutPrevue) : '';
  const dejaConverti = (devis.conversions?.length ?? 0) > 0;
  const [regime, setRegime] = useState<'OUI' | 'NON' | ''>('');
  // Location de matériel en propre (lot K-6c) : cochée à la conversion, avant toute facture d'échéance qui la figerait.
  const [locationMateriel, setLocationMateriel] = useState(false);

  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const reponse = await apiFetch(`/clients/${devis.client.id}`);
        const donnees = await reponse.json();
        if (!reponse.ok) throw new Error(donnees?.error || 'Chargement du client impossible.');
        if (actif) { setClient(donnees); setRegime(regimePropose(typeof donnees?.typeClient === 'string' ? donnees.typeClient : null)); }
      } catch (e) {
        if (actif) setErreurClient(e instanceof Error ? e.message : 'Chargement du client impossible.');
      }
    })();
    return () => { actif = false; };
  }, [devis.client.id]);

  const envoyer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (enCours.current) return;
    enCours.current = true; setEnvoi(true); setErreur('');
    const champs = Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string, string>;
    const corps: Record<string, unknown> = { cible, titre: champs.titre, siteId: champs.siteId || undefined };
    if (intervention) Object.assign(corps, { contactId: champs.contactId || undefined, priorite: champs.priorite, dateSouhaitee: champs.dateSouhaitee || undefined });
    else if (abonnement) {
      delete corps.siteId;
      if (!debutAnnonce) corps.dateDebut = champs.dateDebut;
      if (regime && client?.typeClient !== 'PARTICULIER') corps.regimeConsommateur = regime === 'OUI';
      if (locationMateriel) corps.locationMateriel = true;
    } else Object.assign(corps, {
      dateDebut: champs.dateDebut, periodiciteMois: Number(champs.periodiciteMois), dureePrevisionnelleMinutes: Number(champs.dureePrevisionnelleMinutes),
      politiqueMainOeuvre: champs.politiqueMainOeuvre, politiqueMateriel: champs.politiqueMateriel,
    });
    try {
      const reponse = await apiFetch(`/devis/${devis.id}/convertir`, { method: 'POST', body: JSON.stringify(corps) });
      const donnees = await reponse.json();
      if (!reponse.ok) throw new Error(donnees?.error || 'Conversion impossible.');
      onConverti();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Conversion impossible.');
    } finally {
      enCours.current = false; setEnvoi(false);
    }
  };

  const titre = intervention ? 'Créer l’intervention du devis' : abonnement ? 'Créer l’abonnement du devis' : 'Créer le contrat du devis';
  const particulier = client?.typeClient === 'PARTICULIER';
  return <form role="dialog" aria-label={titre} onSubmit={envoyer} className="bg-blue-50 border border-blue-200 rounded-xl p-5 space-y-3">
    <div>
      <h2 className="font-semibold">{titre}</h2>
      <p className="text-sm text-gray-600 break-words">{devis.numero} v{devis.version} · {devis.client.raisonSociale}. {intervention ? 'L’intervention sera à planifier.' : abonnement ? 'L’abonnement reprend les conditions et les lignes signées du devis.' : 'Le contrat sera actif, première échéance à sa date de début.'}</p>
    </div>
    {erreurClient && <p role="alert" className="text-red-600">{erreurClient}</p>}
    <label className="text-sm font-medium block">{abonnement ? 'Libellé' : 'Titre'}<input required name="titre" defaultValue={devis.objet} maxLength={intervention ? undefined : 200} className="mt-1 w-full border rounded px-3 py-2"/></label>
    {abonnement ? <>
      {debutAnnonce ? <div className="space-y-1">
        <p className="text-sm">Début de l’abonnement : le {debutAnnonce}, date signée sur le devis.</p>
        <p className="text-sm text-amber-800">{dejaConverti
          ? 'Les échéances courent depuis cette date. Le devis, déjà converti, ne peut plus être révisé : si le service commence plus tard, les périodes facturées sans avoir été servies se corrigent par un avoir.'
          : 'Les échéances courent depuis cette date : si le service commence plus tard, faites signer une nouvelle version du devis avant de créer l’abonnement.'}</p>
      </div> : <label className="text-sm font-medium block">Date de début (JJ-MM-AAAA)<input required name="dateDebut" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" className="mt-1 w-full border rounded px-3 py-2"/><span className="block text-xs font-normal text-gray-500 mt-1">Au plus tôt le jour de la signature du devis.</span></label>}
      <label className="text-sm font-medium block">{LIBELLE_REGIME}<select required disabled={particulier} value={particulier ? 'OUI' : regime} onChange={e => setRegime(e.target.value as 'OUI' | 'NON' | '')} className="mt-1 w-full border rounded px-3 py-2"><option value="">Choisir…</option><option value="OUI">Oui</option><option value="NON" disabled={particulier}>Non</option></select>
        {particulier && <span className="block text-xs font-normal text-gray-500 mt-1">{AIDE_REGIME_PARTICULIER}</span>}
        {client?.typeClient === 'ASSOCIATION' && <span className="block text-xs font-normal text-gray-500 mt-1">{AIDE_REGIME_ASSOCIATION}</span>}
      </label>
      <label className="text-sm font-medium flex items-start gap-2"><input type="checkbox" className="mt-1" checked={locationMateriel} onChange={e => setLocationMateriel(e.target.checked)}/>
        <span>{LIBELLE_LOCATION_MATERIEL}<span className="block text-xs font-normal text-gray-500 mt-1">{AIDE_LOCATION_MATERIEL}</span></span>
      </label>
    </> : client && <label className="text-sm font-medium block">Site<select name="siteId" defaultValue="" className="mt-1 w-full border rounded px-3 py-2"><option value="">{intervention ? 'Site (facultatif)' : 'Tous sites / site non précisé'}</option>{client.sites.map(site => <option key={site.id} value={site.id}>{site.nom} — {site.ville}</option>)}</select></label>}
    {intervention ? <div className="grid gap-3 sm:grid-cols-3">
      {client && <label className="text-sm font-medium block">Contact<select name="contactId" defaultValue="" className="mt-1 w-full border rounded px-3 py-2"><option value="">Contact (facultatif)</option>{client.contacts.map(contact => <option key={contact.id} value={contact.id}>{[contact.prenom, contact.nom].filter(Boolean).join(' ')}</option>)}</select></label>}
      <label className="text-sm font-medium block">Priorité<select name="priorite" defaultValue="NORMALE" className="mt-1 w-full border rounded px-3 py-2"><option value="BASSE">Basse</option><option value="NORMALE">Normale</option><option value="HAUTE">Haute</option><option value="URGENTE">Urgente</option></select></label>
      <label className="text-sm font-medium block">Date souhaitée<input name="dateSouhaitee" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA (facultatif)" className="mt-1 w-full border rounded px-3 py-2"/></label>
    </div> : !abonnement && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium block">Date de début<input required name="dateDebut" defaultValue={fuseauConnu ? companyDateInputValue(fuseau) : ''} inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" className="mt-1 w-full border rounded px-3 py-2"/></label>
        <label className="text-sm font-medium block">Périodicité (mois)<input required name="periodiciteMois" type="number" min="1" max="60" defaultValue="12" className="mt-1 w-full border rounded px-3 py-2"/></label>
        <label className="text-sm font-medium block">Durée prévue (minutes)<input required name="dureePrevisionnelleMinutes" type="number" min="15" max="1440" defaultValue="60" className="mt-1 w-full border rounded px-3 py-2"/></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium block">Main-d’œuvre<select required name="politiqueMainOeuvre" defaultValue="HORS_FORFAIT" className="mt-1 w-full border rounded px-3 py-2"><option value="INCLUSE">Incluse</option><option value="HORS_FORFAIT">Hors forfait</option></select></label>
        <label className="text-sm font-medium block">Matériel<select required name="politiqueMateriel" defaultValue="HORS_FORFAIT" className="mt-1 w-full border rounded px-3 py-2"><option value="INCLUS">Inclus</option><option value="HORS_FORFAIT">Hors forfait</option></select></label>
      </div>
    </>}
    {erreur && <p role="alert" className="text-red-600">{erreur}</p>}
    <div className="flex gap-2 flex-wrap">
      <button type="button" className="btn border" onClick={onFermer}>Annuler</button>
      <button disabled={envoi || !client} className="btn bg-blue-700 text-white">{envoi ? 'Création…' : intervention ? 'Créer l’intervention' : abonnement ? 'Créer l’abonnement' : 'Créer le contrat'}</button>
    </div>
  </form>;
}
