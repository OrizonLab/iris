import { useEffect, useId, useState } from 'react';
import { apiFetch } from '../api';

// ---------------------------------------------------------------------------
// Dialogue « Renseigner le site » (lot QL-2, réponse de Nelson du 14-12-2026 à la carte QL-2, option « Lot pour renseigner
// le site après ») : choisit le site d'une intervention ou d'un contrat de maintenance qui n'en a pas, parmi les sites de
// son client (GET /api/clients/:id). Le site se renseigne une fois et ne se change plus ensuite (lecture retenue, à
// corriger par Nelson si besoin). Ouvert depuis la liste des interventions (encadrement du SAV) et celle des contrats de
// maintenance (gestion des contrats). Un refus du serveur s'affiche dans le dialogue, qui reste ouvert.
// ---------------------------------------------------------------------------
type Site = { id: string; nom: string; ville: string };

export type SiteARenseigner =
  | { type: 'intervention'; id: string; reference: string; clientId: string }
  | { type: 'contrat'; id: string; titre: string; clientId: string };

export const AIDE_SITE_INTERVENTION = 'Le site se renseigne une fois : il ne se change plus ensuite. Pour un client particulier, la facture émise ensuite depuis cette intervention portera ce site comme lieu des travaux. Une facture déjà émise ne change pas.';
export const AIDE_SITE_CONTRAT = 'Le site se renseigne une fois : il ne se change plus ensuite. Les visites générées ensuite porteront ce site ; les visites déjà créées gardent leur site, ou son absence (renseignez-le depuis la liste des interventions). Pour un client particulier, la facture émise ensuite depuis ce contrat, ou pour l’échéance du contrat récurrent auquel il est rattaché, portera ce site comme lieu des travaux. Une facture déjà émise ne change pas.';

export const RenseignerSite = ({ cible, onClose, onRenseigne }: { cible: SiteARenseigner; onClose: () => void; onRenseigne: () => void }) => {
  const titreId = useId();
  const aideId = useId();
  const [sites, setSites] = useState<Site[] | null>(null);
  const [siteId, setSiteId] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let actif = true;
    void (async () => {
      try {
        const res = await apiFetch(`/clients/${cible.clientId}`);
        const data = await res.json().catch(() => ({}));
        if (!actif) return;
        if (!res.ok) {
          setSites([]);
          setErreur(res.status === 403 ? 'Vous n’avez pas accès aux sites de ce client.' : (data.error || 'Sites du client indisponibles.'));
          return;
        }
        setSites(Array.isArray(data.sites) ? data.sites.map((site: Site) => ({ id: site.id, nom: site.nom, ville: site.ville })) : []);
      } catch {
        if (actif) { setSites([]); setErreur('Impossible de joindre le serveur.'); }
      }
    })();
    return () => { actif = false; };
  }, [cible.clientId]);

  const fermer = () => { if (!envoi) onClose(); };
  const route = cible.type === 'intervention' ? `/interventions/${cible.id}/site` : `/contrats-maintenance/${cible.id}/site`;
  const titre = cible.type === 'intervention' ? `Renseigner le site de ${cible.reference}` : `Renseigner le site du contrat ${cible.titre}`;

  const confirmer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteId) return setErreur('Choisissez un site.');
    setEnvoi(true);
    setErreur('');
    try {
      const res = await apiFetch(route, { method: 'POST', body: JSON.stringify({ siteId }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErreur(data.error || 'Saisie du site impossible.');
        return;
      }
      onRenseigne();
    } catch {
      setErreur('Impossible de joindre le serveur.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={fermer} onKeyDown={(e) => { if (e.key === 'Escape') fermer(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titreId} aria-describedby={aideId} className="bg-white rounded-xl shadow-lg w-full max-w-md max-h-[90vh] overflow-y-auto p-6 break-words" onClick={(e) => e.stopPropagation()}>
        <h2 id={titreId} className="text-lg font-bold text-primary-dark m-0 mb-2">{titre}</h2>
        <p id={aideId} className="text-sm text-muted mb-4">{cible.type === 'intervention' ? AIDE_SITE_INTERVENTION : AIDE_SITE_CONTRAT}</p>
        <form onSubmit={confirmer} noValidate className="flex flex-col gap-3">
          {sites === null ? <p className="text-sm text-gray-500 m-0">Chargement des sites…</p> : sites.length === 0 && !erreur
            ? <p className="text-sm text-gray-700 m-0">Ce client n’a aucun site : ajoutez-le d’abord sur la fiche du client.</p>
            : sites.length > 0 && <label className="form-label mb-0">Site
              <select autoFocus required className="form-input mt-1" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">Choisir un site</option>
                {sites.map((site) => <option key={site.id} value={site.id}>{site.nom} — {site.ville}</option>)}
              </select>
            </label>}
          {erreur && <p role="alert" className="text-sm text-red-700 m-0">{erreur}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={envoi || !sites || sites.length === 0} className="btn btn-primary">{envoi ? 'Enregistrement…' : 'Enregistrer le site'}</button>
            <button type="button" disabled={envoi} onClick={onClose} className="btn bg-white border">Annuler</button>
          </div>
        </form>
      </div>
    </div>
  );
};
