import { Palette } from 'lucide-react';
import {
  CHAMPS_COULEURS_INTERFACE, COULEURS_IRIS, LIBELLES_COULEURS_INTERFACE, normaliserCouleurInterface, refusCouleurInterface,
  type ChampCouleurInterface, type CouleursInterface,
} from '../lib/couleursInterface';

// Bloc « Couleurs de l'interface » de la page Société (lot « couleurs paramétrables », 18-12-2026). Trois sélecteurs : vide, le
// réglage montre la couleur d'Iris ; « Revenir aux couleurs d’Iris » vide les trois, l'effet venant à l'enregistrement de la fiche
// (option la plus simple, choix par défaut, à confirmer). Une couleur trop claire affiche sous son sélecteur le message même du
// serveur ; la page n'envoie pas la fiche tant qu'il en reste une (refusCouleursInterface, lib/couleursInterface.ts).

const DESCRIPTIONS: Record<ChampCouleurInterface, string> = {
  couleurInterfaceFoncee: 'Couleur foncée : haut du menu, titres',
  couleurInterfacePrincipale: 'Couleur principale : bas du menu, cadres',
  couleurInterfaceAccent: 'Couleur d’accent : boutons, liens, élément actif du menu',
};

const CouleursInterfaceSociete = ({ couleurs, modifiable, onChange }: {
  couleurs: Partial<CouleursInterface>;
  modifiable: boolean;
  onChange: (champ: ChampCouleurInterface, valeur: string | null) => void;
}) => (
  <div data-testid="couleurs-interface">
    <h2 className="font-semibold flex items-center gap-2 text-gray-800 mb-1"><Palette size={18} /> Couleurs de l’interface</h2>
    <p className="text-sm text-gray-500 mb-3">
      Vide : couleur d’Iris. En mode sombre, titres et liens gardent des teintes claires fixes : la couleur réglée se voit sur le menu et les boutons.
    </p>
    <div className="flex flex-col gap-3">
      {CHAMPS_COULEURS_INTERFACE.map((champ) => {
        const couleur = normaliserCouleurInterface(couleurs[champ] ?? null);
        const refus = couleur ? refusCouleurInterface(champ, couleur) : null;
        return (
          <div key={champ}>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="color"
                aria-label={LIBELLES_COULEURS_INTERFACE[champ]}
                value={couleur || COULEURS_IRIS[champ]}
                disabled={!modifiable}
                onChange={(e) => onChange(champ, e.target.value)}
                style={{ width: 44, height: 32, padding: 0, border: 'none', background: 'none' }}
              />
              {DESCRIPTIONS[champ]}
              {!couleur && <span className="text-gray-500">(couleur d’Iris)</span>}
            </label>
            {refus && <p data-testid={`refus-${champ}`} className="text-sm text-red-600 mt-1">{refus}</p>}
          </div>
        );
      })}
    </div>
    {modifiable && (
      <button
        type="button"
        className="btn btn-secondary mt-3"
        onClick={() => { for (const champ of CHAMPS_COULEURS_INTERFACE) onChange(champ, null); }}
      >
        Revenir aux couleurs d’Iris
      </button>
    )}
  </div>
);

export default CouleursInterfaceSociete;
