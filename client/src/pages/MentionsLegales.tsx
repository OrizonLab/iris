import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Send } from 'lucide-react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { formatCompanyDate } from '../lib/dateFormatting';

// Lot FE-2c-1 (Q10 A de Nelson du 06-12-2026) : toute version nouvelle exige les cinq textes, dont les conditions d'escompte
// (K-1b Q8 A, étendue à toute version) et l'indemnité forfaitaire pour frais de recouvrement ; les versions existantes ne
// changent pas (« — » pour un texte absent). Depuis FE-2c-1b (« QF-1: A » de Nelson du 13-12-2026), l'indemnité est imprimée
// sur les factures et les avoirs, sauf ceux d'un client particulier : l'aide sous le champ le dit, demande de ne pas la
// répéter dans « Pénalités » et ne réserve « Sans objet » qu'à une société qui ne facture que des particuliers (MC-22, choix
// d'affichage par défaut, à confirmer ; texte proposé par l'avis de l'expert-comptable du 13-12-2026 sur FE-2c-1b, réserve
// RB-2 ; aide d'origine : note N-11 de son avis sur #868). Aucun texte n'est proposé par défaut : la société écrit les siens.
type Version = {
  id: string; version: number; mentions: string; cgv: string; penalites: string; escompte?: string | null; indemniteForfaitaire?: string | null;
  actif: boolean; publieeLe?: string | null;
};
const CHAMPS = ['mentions', 'cgv', 'penalites', 'escompte', 'indemniteForfaitaire'] as const;
const texteOuTiret = (texte?: string | null) => texte?.trim() || '—';

export default function MentionsLegales() {
  const companyTimezone = useCompanyTimezone();
  const [versions, setVersions] = useState<Version[]>([]), [erreur, setErreur] = useState(''), [succes, setSucces] = useState(''), [ouvert, setOuvert] = useState(false);
  // Corps lu après le test du statut (lot 6, R1 du contrôle) : un refus non JSON garde le message de l'écran, une réponse
  // réussie illisible lève le message d'apiFetch.
  const charger = async () => {
    try {
      const res = await apiFetch('/mentions-legales');
      if (!res.ok) return setErreur(await messageRefus(res, 'Chargement impossible.'));
      setVersions(await res.json());
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Chargement impossible.');
    }
  };
  useEffect(() => { void charger(); }, []);
  const creer = async (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); setErreur(''); setSucces(''); const form = new FormData(event.currentTarget); try {
      const res = await apiFetch('/mentions-legales', { method: 'POST', body: JSON.stringify(Object.fromEntries(CHAMPS.map((champ) => [champ, form.get(champ)]))) });
      if (!res.ok) return setErreur(await messageRefus(res, 'Création impossible.'));
      const data = await res.json();
      setOuvert(false);
      setSucces(`Version ${data.version} créée en brouillon.`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Création impossible.');
    }
    await charger();
  };
  const publier = async (version: number) => { setErreur(''); setSucces(''); try {
      const res = await apiFetch(`/mentions-legales/${version}/publier`, { method: 'POST' });
      if (!res.ok) return setErreur(await messageRefus(res, 'Publication impossible.'));
      setSucces(`Version ${version} publiée et activée.`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Publication impossible.');
    }
    await charger();
  };
  const formulaire = <form className="rounded-xl border bg-white p-5 space-y-3" onSubmit={creer}>
    <h2 className="font-semibold">Version brouillon</h2>
    <label className="block text-sm font-medium" htmlFor="mentions-mentions">Mentions légales</label>
    <textarea required id="mentions-mentions" name="mentions" className="form-input min-h-24"/>
    <label className="block text-sm font-medium" htmlFor="mentions-cgv">Conditions générales de vente</label>
    <textarea required id="mentions-cgv" name="cgv" className="form-input min-h-24"/>
    <label className="block text-sm font-medium" htmlFor="mentions-penalites">Pénalités de retard</label>
    <textarea required id="mentions-penalites" name="penalites" className="form-input min-h-20"/>
    <label className="block text-sm font-medium" htmlFor="mentions-escompte">Conditions d’escompte</label>
    <input required id="mentions-escompte" name="escompte" className="form-input" aria-describedby="aide-escompte"/>
    <p id="aide-escompte" className="text-xs text-gray-500">Obligatoire pour toute nouvelle version, et exigé pour émettre une facture d’échéance d’un contrat récurrent.</p>
    <label className="block text-sm font-medium" htmlFor="mentions-indemnite">Indemnité forfaitaire pour frais de recouvrement</label>
    <textarea required id="mentions-indemnite" name="indemniteForfaitaire" className="form-input min-h-16" aria-describedby="aide-indemnite"/>
    <p id="aide-indemnite" className="text-xs text-gray-500">Ce texte est imprimé sur les factures et les avoirs de tout client qui n’est pas un particulier (professionnel, entité publique, association) : ne le répétez pas dans « Pénalités ». N’écrivez « Sans objet » que si vous ne facturez que des particuliers, et publiez une nouvelle version avant de facturer un autre client.</p>
    <div className="flex gap-2"><button className="btn btn-primary" type="submit">Créer</button><button className="btn btn-secondary" type="button" onClick={() => setOuvert(false)}>Annuler</button></div>
  </form>;
  const contenu = (v: Version) => <div className="mt-3 space-y-3 whitespace-pre-wrap">
    <p><strong>Mentions</strong><br/>{v.mentions}</p>
    <p><strong>CGV</strong><br/>{v.cgv}</p>
    <p><strong>Pénalités</strong><br/>{v.penalites}</p>
    <p><strong>Conditions d’escompte</strong><br/>{texteOuTiret(v.escompte)}</p>
    <p><strong>Indemnité forfaitaire pour frais de recouvrement</strong><br/>{texteOuTiret(v.indemniteForfaitaire)}</p>
  </div>;
  return <div className="max-w-5xl mx-auto space-y-6"><div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between"><div><h1 className="text-2xl font-bold">Mentions légales et CGV</h1><p className="text-gray-500">Aucun texte n’est imposé : faites valider chaque version avant publication.</p></div><div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end"><button className="btn btn-secondary" onClick={() => void charger()}><RefreshCw size={16}/> Actualiser</button><button className="btn btn-primary" onClick={() => setOuvert(true)}><Plus size={16}/> Nouvelle version</button></div></div>{erreur && <p className="text-red-600">{erreur}</p>}{succes && <p className="text-emerald-700">{succes}</p>}{ouvert && formulaire}<div className="space-y-3">{versions.map(v => <article key={v.id} className="rounded-xl border bg-white p-5"><div className="flex justify-between gap-3"><div><h2 className="font-semibold">Version {v.version} {v.actif && <span className="ml-2 text-emerald-700">Active</span>}</h2><p className="text-sm text-gray-500">{v.publieeLe ? `Publiée le ${formatCompanyDate(v.publieeLe, companyTimezone)}` : 'Brouillon non publié'}</p></div>{!v.actif && <button className="btn btn-primary" onClick={() => void publier(v.version)}><Send size={15}/> Publier et activer</button>}</div><details className="mt-3 text-sm"><summary className="cursor-pointer text-gray-600">Consulter le contenu</summary>{contenu(v)}</details></article>)}{!versions.length && <p className="rounded-xl border border-dashed p-6 text-center text-gray-500">Aucune version. Créez puis faites valider votre première version.</p>}</div></div>;
}
