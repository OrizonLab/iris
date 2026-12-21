import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api';
import { fmtEuroCentime, fmtPourcentage, fmtQuantite } from '../lib/formats';
import { libelleTypeClient } from '../lib/identiteClient';
import { jourDe, LIBELLES_ETAT_AUGMENTATION, type LigneAugmentation } from '../lib/contratsRecurrents';

// ---------------------------------------------------------------------------
// Augmentations annuelles à venir des abonnements (lot (k), K-4b ; cadrage de K-4, point 7) : pour chaque ligne en cours d'un
// abonnement actif à taux non nul, l'augmentation de l'année qui n'est pas posée (due, ou exclue par un choix, avec la raison
// du serveur) et la prochaine augmentation prévue, au taux et au prix en cours (le prix réel est calculé à la pose). Pour que
// la société informe ses clients : aucun envoi automatique. Le type de client est montré (un particulier doit avoir accepté la
// clause d'augmentation dans l'écrit signé). Mêmes droits que le registre ; le serveur calcule tout.
// ---------------------------------------------------------------------------
export default function AugmentationsAbonnements() {
  const [lignes, setLignes] = useState<LigneAugmentation[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    let actif = true;
    (async () => {
      try {
        const reponse = await apiFetch('/contrats-recurrents/augmentations');
        const data = await reponse.json().catch(() => null);
        if (!actif) return;
        if (!reponse.ok) throw new Error(data?.error || 'Lecture des augmentations à venir impossible.');
        setLignes((data?.lignes ?? []) as LigneAugmentation[]);
      } catch (e) {
        if (actif) setErreur(e instanceof Error ? e.message : 'Lecture des augmentations à venir impossible.');
      } finally {
        if (actif) setChargement(false);
      }
    })();
    return () => { actif = false; };
  }, []);

  const prix = (avant: number | null | undefined, apres: number | null | undefined) =>
    (typeof avant === 'number' && typeof apres === 'number' ? `${fmtEuroCentime(avant)} → ${fmtEuroCentime(apres)}` : '—');

  return <div className="space-y-6 min-w-0">
    <div className="space-y-1">
      <Link to="/contrats-recurrents" className="text-sm underline">Contrats récurrents</Link>
      <h1 className="text-2xl font-bold text-gray-900">Augmentations annuelles à venir</h1>
      <p className="text-gray-600 m-0">
        Abonnements actifs dont le taux d’augmentation n’est pas nul. Le 1er janvier, chaque ligne sans date de fin commencée douze
        mois au moins avant cette date est augmentée du taux de son contrat (prix unitaire hors taxes en cours plus le taux, au centime le plus
        proche), sauf exclusion indiquée. Les prix prévus sont calculés au taux d’aujourd’hui, à partir du prix en cours ou, si
        l’augmentation de cette année n’est pas encore enregistrée, du prix qu’elle donnera ; le prix réel est calculé le jour où
        elle est enregistrée. Informez vos clients selon les conditions de leur contrat.
      </p>
    </div>
    {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
    {chargement ? <p className="text-gray-500">Chargement…</p> : lignes.length === 0
      ? <p className="rounded-xl border border-dashed p-10 text-center text-gray-500">Aucune augmentation à venir.</p>
      : <div className="overflow-x-auto rounded-xl border bg-white p-3 shadow-sm">
        <table className="w-full text-sm" aria-label="Augmentations annuelles à venir">
          <thead><tr className="text-left text-gray-500 border-b">
            <th className="py-2 pr-3">Client</th><th className="py-2 pr-3">Contrat</th><th className="py-2 pr-3">Ligne</th>
            <th className="py-2 pr-3">Date d’effet</th><th className="py-2 pr-3">Taux</th>
            <th className="py-2 pr-3">Prix unitaire HT par mois</th><th className="py-2 pr-3">Prix de la période HT saisi, par unité</th><th className="py-2">État</th>
          </tr></thead>
          <tbody>{lignes.map((l) => (
            <tr key={`${l.ligne.id}-${l.dateEffet}-${l.etat}`} className="border-b last:border-0 align-top">
              <td className="py-2 pr-3">{l.client.raisonSociale}<span className="block text-xs text-gray-500">{libelleTypeClient(l.client.typeClient)}</span></td>
              <td className="py-2 pr-3"><Link to={`/contrats-recurrents/${encodeURIComponent(l.contrat.id)}`} className="underline">{l.contrat.libelle}</Link></td>
              <td className="py-2 pr-3">{l.ligne.designation}<span className="block text-xs text-gray-500">Quantité {fmtQuantite(l.ligne.quantite)}</span></td>
              <td className="py-2 pr-3 whitespace-nowrap">{jourDe(l.dateEffet)}</td>
              <td className="py-2 pr-3 whitespace-nowrap">{fmtPourcentage(l.tauxAugmentation ?? l.contrat.tauxAugmentation, 2)}</td>
              <td className="py-2 pr-3 whitespace-nowrap">{prix(l.prixUnitaireHt, l.nouveauPrixUnitaireHt)}</td>
              <td className="py-2 pr-3 whitespace-nowrap">{prix(l.prixPeriodeHt, l.nouveauPrixPeriodeHt)}</td>
              <td className="py-2">{LIBELLES_ETAT_AUGMENTATION[l.etat]}{l.message && <span className="block text-xs text-gray-600">{l.message}</span>}</td>
            </tr>))}</tbody>
        </table>
      </div>}
  </div>;
}
