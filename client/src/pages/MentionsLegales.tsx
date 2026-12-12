import { useEffect, useState } from 'react';
import { Plus, RefreshCw, Send } from 'lucide-react';
import { apiFetch } from '../api';
import { messageRefus } from '../lib/appelServeur';
import { useCompanyTimezone } from '../companyTimezoneContext';
import { formatCompanyDate } from '../lib/dateFormatting';

// Aide sous « Escompte éventuel » (K-1b-3, choix 22 de la v4.1) : K-1b Q8 est sans réponse, mais son option A est codée
// (l'émission d'une facture d'échéance est refusée sans conditions d'escompte dans la version en vigueur).
type Version = { id: string; version: number; mentions: string; cgv: string; penalites: string; escompte?: string | null; actif: boolean; publieeLe?: string | null };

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
      const res = await apiFetch('/mentions-legales', { method: 'POST', body: JSON.stringify({ mentions: form.get('mentions'), cgv: form.get('cgv'), penalites: form.get('penalites'), escompte: form.get('escompte') }) });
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
  return <div className="max-w-5xl mx-auto space-y-6"><div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between"><div><h1 className="text-2xl font-bold">Mentions légales et CGV</h1><p className="text-gray-500">Aucun texte n’est imposé : faites valider chaque version avant publication.</p></div><div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end"><button className="btn btn-secondary" onClick={() => void charger()}><RefreshCw size={16}/> Actualiser</button><button className="btn btn-primary" onClick={() => setOuvert(true)}><Plus size={16}/> Nouvelle version</button></div></div>{erreur && <p className="text-red-600">{erreur}</p>}{succes && <p className="text-emerald-700">{succes}</p>}{ouvert && <form className="rounded-xl border bg-white p-5 space-y-3" onSubmit={creer}><h2 className="font-semibold">Version brouillon</h2><textarea required name="mentions" className="form-input min-h-24" placeholder="Mentions légales"/><textarea required name="cgv" className="form-input min-h-24" placeholder="Conditions générales de vente"/><textarea required name="penalites" className="form-input min-h-20" placeholder="Pénalités de retard"/><input name="escompte" className="form-input" placeholder="Escompte éventuel" aria-describedby="aide-escompte"/><p id="aide-escompte" className="text-xs text-gray-500">Exigé pour émettre une facture d’échéance d’un contrat récurrent.</p><div className="flex gap-2"><button className="btn btn-primary" type="submit">Créer</button><button className="btn btn-secondary" type="button" onClick={() => setOuvert(false)}>Annuler</button></div></form>}<div className="space-y-3">{versions.map(v => <article key={v.id} className="rounded-xl border bg-white p-5"><div className="flex justify-between gap-3"><div><h2 className="font-semibold">Version {v.version} {v.actif && <span className="ml-2 text-emerald-700">Active</span>}</h2><p className="text-sm text-gray-500">{v.publieeLe ? `Publiée le ${formatCompanyDate(v.publieeLe, companyTimezone)}` : 'Brouillon non publié'}</p></div>{!v.actif && <button className="btn btn-primary" onClick={() => void publier(v.version)}><Send size={15}/> Publier et activer</button>}</div><details className="mt-3 text-sm"><summary className="cursor-pointer text-gray-600">Consulter le contenu</summary><div className="mt-3 space-y-3 whitespace-pre-wrap"><p><strong>Mentions</strong><br/>{v.mentions}</p><p><strong>CGV</strong><br/>{v.cgv}</p><p><strong>Pénalités</strong><br/>{v.penalites}</p>{v.escompte && <p><strong>Escompte</strong><br/>{v.escompte}</p>}</div></details></article>)}{!versions.length && <p className="rounded-xl border border-dashed p-6 text-center text-gray-500">Aucune version. Créez puis faites valider votre première version.</p>}</div></div>;
}
