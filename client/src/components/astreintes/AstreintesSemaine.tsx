import { Link } from 'react-router-dom';
import { PhoneCall } from 'lucide-react';
import { type Astreinte, etatAstreinte, periodeAstreinte } from '../../lib/astreintes';

/**
 * Bandeau « Astreintes de la semaine » du planning (lot J-2b) : astreintes qui chevauchent la semaine affichée. L'encadrement du
 * planning voit les proposées et les publiées, et gère le tableau ; le technicien ne voit que ses astreintes publiées (filtre du
 * serveur) et consulte les siennes.
 */
export function AstreintesSemaine({ astreintes, lues, lectureSeule, fuseau }: {
  astreintes: Astreinte[]; lues: boolean; lectureSeule: boolean; fuseau: string;
}) {
  return (
    <section aria-label="Astreintes de la semaine" className="mb-4 bg-white rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h2 className="font-bold flex items-center gap-2"><PhoneCall size={16} /> {lectureSeule ? 'Vos astreintes de la semaine' : 'Astreintes de la semaine'}</h2>
        <Link to="/planning/astreintes" className="btn btn-secondary">{lectureSeule ? 'Voir mes astreintes' : 'Gérer les astreintes'}</Link>
      </div>
      {!lues ? <p className="text-sm text-muted">Chargement des astreintes…</p>
        : astreintes.length === 0 ? <p className="text-sm text-muted">{lectureSeule ? 'Aucune astreinte publiée pour vous cette semaine.' : 'Aucune astreinte cette semaine.'}</p>
        : <ul className="text-sm space-y-1">
          {astreintes.map((a) => (
            <li key={a.id}>
              <strong>{a.intervenant.nom}</strong> {periodeAstreinte(a, fuseau)}
              {a.remplacement && <span className="ml-2 text-xs text-gray-600">(remplacement)</span>}
              {!lectureSeule && <span className="ml-2 inline-block rounded-full bg-gray-100 px-2 text-xs text-gray-700">{etatAstreinte(a)}</span>}
            </li>
          ))}
        </ul>}
    </section>
  );
}
