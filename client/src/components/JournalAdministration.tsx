import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { telechargerFichier } from '../lib/telechargement';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { companyDateInputValue, formatCompanyDateTime } from '../lib/dateFormatting';
import { ACTIONS_JOURNAL, CHAMPS_JOURNAL, lisible } from '../lib/journalAdministration';
import GelsConservation from './GelsConservation';
import {
  AIDE_CONSERVATION_COMPTES_RENDUS, AIDE_CONSERVATION_SANS_LIEN, AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, AVERTISSEMENT_REDUCTION_SANS_LIEN,
  CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX, CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN, CONSERVATION_SANS_LIEN_ANS_MAX, CONSERVATION_SANS_LIEN_ANS_MIN,
  LIBELLE_CONSERVATION_COMPTES_RENDUS, LIBELLE_CONSERVATION_SANS_LIEN, LIBELLE_CONSERVATION_JOURNAL_JOURS, LIBELLES_TYPES_JOURNAL, TYPES_JOURNAL_RESERVES_SUPER_ADMIN, texteConservationJournal,
  texteDureeComptesRendusEnregistree, texteDureeSansLienEnregistree, texteReductionConservation,
} from '../lib/conservationJournal';

// Journal des paramètres et des droits (lot (a), décision de Nelson du 13-10-2026) : qui a changé
// quoi, avant et après, filtrable par date, type et auteur, avec export CSV. Le serveur ne renvoie
// à un simple administrateur ni les entrées qui concernent un compte super administrateur, ni
// l'historique des clés d'intégration.

type Entree = {
  id: string;
  createdAt: string;
  domaine: 'DROITS' | 'REGLAGES';
  type: string;
  action: string;
  cibleLibelle: string | null;
  avant: Record<string, unknown> | null;
  apres: Record<string, unknown> | null;
  detail: string | null;
  auteurNom: string;
};

type Reponse = {
  entrees: Entree[];
  total: number;
  page: number;
  parPage: number;
  auteurs: { id: string; nom: string }[];
  conservationJours: number;
  conservationReferentielsAns: number;
  typesReferentielsFacturation: string[];
  typesRemuneration?: string[];
  conservationSansLienComptableAns: number;
  conservationComptesRendusSupplementAns: number;
};

type Filtres = { du: string; au: string; type: string; auteur: string };

const FILTRES_VIDES: Filtres = { du: '', au: '', type: '', auteur: '' };

// Libellés des actions, des champs journalisés et des valeurs (ACTIONS_JOURNAL, CHAMPS_JOURNAL, lisible) :
// lib/journalAdministration.ts. Libellés des types et textes de la conservation (LIBELLES_TYPES_JOURNAL,
// texteConservationJournal, texteReductionConservation) : lib/conservationJournal.ts.

function Valeurs({ valeurs }: { valeurs: Record<string, unknown> | null }) {
  const fuseau = useCompanyTimezone();
  if (!valeurs || !Object.keys(valeurs).length) return <span className="text-gray-400">—</span>;
  return (
    <ul className="space-y-0.5">
      {Object.entries(valeurs).map(([champ, valeur]) => (
        <li key={champ}><span className="text-gray-500" title={champ}>{CHAMPS_JOURNAL[champ] ?? champ} :</span> <span className="break-all">{lisible(valeur, champ, fuseau)}</span></li>
      ))}
    </ul>
  );
}

function parametresRequete(filtres: Filtres, page?: number): string {
  const parametres = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(filtres)) if (valeur.trim()) parametres.set(cle, valeur.trim());
  if (page && page > 1) parametres.set('page', String(page));
  const texte = parametres.toString();
  return texte ? `?${texte}` : '';
}

export default function JournalAdministration({ isSuper }: { isSuper: boolean }) {
  const fuseau = useCompanyTimezone();
  const [brouillon, setBrouillon] = useState<Filtres>(FILTRES_VIDES);
  const [filtres, setFiltres] = useState<Filtres>(FILTRES_VIDES);
  const [page, setPage] = useState(1);
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [conservation, setConservation] = useState('');
  const [sansLien, setSansLien] = useState('');
  const [supplementComptesRendus, setSupplementComptesRendus] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const derniereRequete = useRef(0);

  const charger = useCallback(async () => {
    const requete = ++derniereRequete.current;
    try {
      const res = await apiFetch(`/journal-administration${parametresRequete(filtres, page)}`);
      const data = await res.json();
      if (requete !== derniereRequete.current) return;
      if (!res.ok) {
        setErreur(data.error || 'Le journal n’a pas pu être chargé.');
        return;
      }
      setErreur(null);
      setDonnees(data);
      setConservation((actuelle) => actuelle || String(data.conservationJours));
      setSansLien((actuelle) => actuelle || String(data.conservationSansLienComptableAns));
      setSupplementComptesRendus((actuelle) => actuelle || String(data.conservationComptesRendusSupplementAns));
    } catch {
      if (requete === derniereRequete.current) setErreur('Impossible de joindre le serveur.');
    }
  }, [filtres, page]);

  useEffect(() => { charger(); }, [charger]);

  const appliquer = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setFiltres({ ...brouillon });
  };

  const exporter = async () => {
    setErreur(null);
    try {
      const res = await apiFetch(`/journal-administration/export.csv${parametresRequete(filtres)}`);
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Export impossible.'));
        return;
      }
      const nom = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'journal-parametres-droits.csv';
      // URL révoquée après un délai (#307) ; un fichier coupé en cours de transfert lève le message d'apiFetch.
      telechargerFichier(await res.blob(), nom);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Impossible de joindre le serveur.');
    }
  };

  const enregistrerConservation = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    // Corps lu après le test du statut, échec réseau capturé (#239, point 1 ; R1 du contrôle du lot 6) : une réponse
    // réussie illisible lève le message d'apiFetch, et jamais « undefined jours ».
    try {
      const res = await apiFetch('/journal-administration/conservation', { method: 'PUT', body: JSON.stringify({ jours: conservation }) });
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Enregistrement impossible.'));
        return;
      }
      const data = await res.json();
      setErreur(null);
      setMessage(`Durée de conservation : ${data.conservationJours} jours.`);
      setConservation(String(data.conservationJours));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Impossible de joindre le serveur.');
      return;
    }
    await charger();
  };

  // Durée des entrées sans lien comptable (lot B des durées de conservation) : même traitement que la durée du journal.
  const enregistrerSansLien = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    try {
      const res = await apiFetch('/journal-administration/conservation-sans-lien', { method: 'PUT', body: JSON.stringify({ ans: sansLien }) });
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Enregistrement impossible.'));
        return;
      }
      const data = await res.json();
      setErreur(null);
      setMessage(texteDureeSansLienEnregistree(data.conservationSansLienComptableAns));
      setSansLien(String(data.conservationSansLienComptableAns));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Impossible de joindre le serveur.');
      return;
    }
    await charger();
  };

  // Durée supplémentaire des comptes rendus signés (lot C-a des durées de conservation) : même traitement.
  const enregistrerSupplementComptesRendus = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    try {
      const res = await apiFetch('/journal-administration/conservation-comptes-rendus', { method: 'PUT', body: JSON.stringify({ ans: supplementComptesRendus }) });
      if (!res.ok) {
        setErreur(await messageRefus(res, 'Enregistrement impossible.'));
        return;
      }
      const data = await res.json();
      setErreur(null);
      setMessage(texteDureeComptesRendusEnregistree(data.conservationComptesRendusSupplementAns));
      setSupplementComptesRendus(String(data.conservationComptesRendusSupplementAns));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Impossible de joindre le serveur.');
      return;
    }
    await charger();
  };

  const pages = donnees ? Math.max(1, Math.ceil(donnees.total / donnees.parPage)) : 1;

  return (
    <>
    <section className="card space-y-4" aria-labelledby="journal-administration">
      <div>
        <h2 id="journal-administration" className="text-lg font-bold">Journal des paramètres et des droits</h2>
        <p className="text-sm text-gray-500">
          Qui a changé quoi, avant et après : réglages de l’instance et droits des comptes.
          {donnees && <> {texteConservationJournal(donnees.conservationJours, donnees.typesReferentielsFacturation ?? [], donnees.conservationReferentielsAns, donnees.conservationSansLienComptableAns, donnees.typesRemuneration ?? [])}</>}
        </p>
      </div>

      <form onSubmit={appliquer} className="grid gap-3 md:grid-cols-5 items-end" aria-label="Filtres du journal">
        <label className="text-sm">Du
          <input className="form-input" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" value={brouillon.du} onChange={(e) => setBrouillon({ ...brouillon, du: e.target.value })} />
        </label>
        <label className="text-sm">Au
          <input className="form-input" inputMode="numeric" pattern="\d{2}-\d{2}-\d{4}" placeholder="JJ-MM-AAAA" value={brouillon.au} onChange={(e) => setBrouillon({ ...brouillon, au: e.target.value })} />
        </label>
        <label className="text-sm">Type
          <select className="form-input" value={brouillon.type} onChange={(e) => setBrouillon({ ...brouillon, type: e.target.value })}>
            <option value="">Tous</option>
            {Object.entries(LIBELLES_TYPES_JOURNAL)
              .filter(([type]) => isSuper || !TYPES_JOURNAL_RESERVES_SUPER_ADMIN.includes(type))
              .map(([type, libelle]) => <option key={type} value={type}>{libelle}</option>)}
          </select>
        </label>
        <label className="text-sm">Auteur
          <select className="form-input" value={brouillon.auteur} onChange={(e) => setBrouillon({ ...brouillon, auteur: e.target.value })}>
            <option value="">Tous</option>
            {(donnees?.auteurs ?? []).map((auteur) => <option key={`${auteur.id}-${auteur.nom}`} value={auteur.id}>{auteur.nom}</option>)}
          </select>
        </label>
        <div className="flex gap-2">
          <button className="btn btn-primary" type="submit">Filtrer</button>
          <button className="btn bg-white" type="button" onClick={exporter}>Exporter en CSV</button>
        </div>
      </form>

      {erreur && <p role="alert" className="p-3 bg-red-50 text-red-800 rounded text-sm">{erreur}</p>}
      {message && <p role="status" className="p-3 bg-green-50 text-green-800 rounded text-sm">{message}</p>}

      {!donnees ? (
        <p className="text-sm text-gray-400 italic">Chargement…</p>
      ) : donnees.entrees.length === 0 ? (
        <p className="text-sm text-gray-500">Aucune entrée pour ces filtres.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Entrées du journal">
            <thead>
              <tr className="text-left text-gray-500 border-b">
                <th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Auteur</th><th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Action</th><th className="py-2 pr-3">Cible</th><th className="py-2 pr-3">Avant</th><th className="py-2 pr-3">Après</th>
              </tr>
            </thead>
            <tbody>
              {donnees.entrees.map((entree) => (
                <tr key={entree.id} className="border-b align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {companyDateInputValue(fuseau, new Date(entree.createdAt))} {formatCompanyDateTime(entree.createdAt, fuseau, { hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="py-2 pr-3">{entree.auteurNom}</td>
                  <td className="py-2 pr-3">{LIBELLES_TYPES_JOURNAL[entree.type] ?? entree.type}</td>
                  <td className="py-2 pr-3">{ACTIONS_JOURNAL[entree.action] ?? entree.action}</td>
                  <td className="py-2 pr-3">{entree.cibleLibelle ?? '—'}{entree.detail && <div className="text-xs text-gray-500">{entree.detail}</div>}</td>
                  <td className="py-2 pr-3"><Valeurs valeurs={entree.avant} /></td>
                  <td className="py-2 pr-3"><Valeurs valeurs={entree.apres} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between mt-3 text-sm">
            <span>{donnees.total} entrée{donnees.total > 1 ? 's' : ''}</span>
            <div className="flex items-center gap-2">
              <button className="btn bg-white" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédente</button>
              <span>Page {page} sur {pages}</span>
              <button className="btn bg-white" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Suivante</button>
            </div>
          </div>
        </div>
      )}

      {isSuper && (
        <form onSubmit={enregistrerConservation} className="flex flex-wrap items-end gap-2 border-t pt-4" aria-label="Conservation du journal">
          <label className="text-sm">{LIBELLE_CONSERVATION_JOURNAL_JOURS}
            <input className="form-input w-32" type="number" min={1} max={90} required value={conservation} onChange={(e) => setConservation(e.target.value)} />
          </label>
          <button className="btn bg-white" type="submit">Enregistrer la durée</button>
          <p className="text-xs text-gray-500 w-full">
            {donnees && texteReductionConservation(donnees.conservationReferentielsAns, donnees.conservationSansLienComptableAns, donnees.typesRemuneration ?? [])}
          </p>
        </form>
      )}
      {isSuper && (
        <form onSubmit={enregistrerSansLien} className="flex flex-wrap items-end gap-2 border-t pt-4" aria-label="Conservation des entrées sans lien comptable">
          <label className="text-sm">{LIBELLE_CONSERVATION_SANS_LIEN}
            <input className="form-input w-32" type="number" min={CONSERVATION_SANS_LIEN_ANS_MIN} max={CONSERVATION_SANS_LIEN_ANS_MAX} required value={sansLien} onChange={(e) => setSansLien(e.target.value)} />
          </label>
          <button className="btn bg-white" type="submit">Enregistrer la durée</button>
          <p className="text-xs text-gray-500 w-full">{AIDE_CONSERVATION_SANS_LIEN}</p>
          <p className="text-xs text-gray-500 w-full">{AVERTISSEMENT_REDUCTION_SANS_LIEN}</p>
        </form>
      )}
      {isSuper && (
        <form onSubmit={enregistrerSupplementComptesRendus} className="flex flex-wrap items-end gap-2 border-t pt-4" aria-label="Conservation des comptes rendus">
          <label className="text-sm">{LIBELLE_CONSERVATION_COMPTES_RENDUS}
            <input className="form-input w-32" type="number" min={CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN} max={CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX} required value={supplementComptesRendus} onChange={(e) => setSupplementComptesRendus(e.target.value)} />
          </label>
          <button className="btn bg-white" type="submit">Enregistrer la durée</button>
          <p className="text-xs text-gray-500 w-full">{AIDE_CONSERVATION_COMPTES_RENDUS}</p>
          <p className="text-xs text-gray-500 w-full">{AVERTISSEMENT_REDUCTION_COMPTES_RENDUS}</p>
        </form>
      )}
    </section>
    {/* Bloc à part, hors de la section du journal : ses messages et ceux du sélecteur de clients ne s'y mêlent pas. */}
    {isSuper && <GelsConservation />}
    </>
  );
}
