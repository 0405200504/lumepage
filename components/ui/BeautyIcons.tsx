import React from 'react';
import { Feather, Footprints, PenTool, Plus, ScanFace, Scissors, Store, type LucideIcon } from 'lucide-react';
import type { AreaId } from '@/lib/onboarding/catalog';
import type { NicheId } from '@/lib/site/presets';

/**
 * ============================================================================
 * Ícones das áreas de beleza
 * ============================================================================
 * O lucide (a biblioteca de ícones do painel) não tem esmalte, cílios, batom
 * nem poste de barbearia. Estes são desenhados na MESMA gramática dele — grade de 24,
 * traço de 1,75 (vem do `svg.lucide` do globals.css), pontas arredondadas, sem
 * preenchimento — para conviver com os outros ícones sem parecer remendo.
 *
 * Substituem os emojis: emoji muda de desenho em cada celular e não segue a
 * cor da marca.
 */

type IconProps = React.SVGProps<SVGSVGElement> & { className?: string };

function base(props: IconProps, children: React.ReactNode) {
  const { className = 'h-6 w-6', ...rest } = props;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`lucide ${className}`}
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Vidro de esmalte. */
export const NailPolishIcon = (p: IconProps) => base(p, <>
  <rect x="9" y="2.5" width="6" height="6.5" rx="1.2" />
  <path d="M6.5 14a3.5 3.5 0 0 1 3.5-3.5h4a3.5 3.5 0 0 1 3.5 3.5v4.5a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3z" />
  <path d="M9.75 14.5v3.5" />
</>);

/** Olho fechado com cílios. */
export const LashesIcon = (p: IconProps) => base(p, <>
  <path d="M3 9.5c2.4 3.6 5.5 5.4 9 5.4s6.6-1.8 9-5.4" />
  <path d="M5.6 12.2 4 14.6" />
  <path d="M8.8 14 8 16.9" />
  <path d="M12 14.9v3" />
  <path d="m15.2 14 .8 2.9" />
  <path d="m18.4 12.2 1.6 2.4" />
</>);

/** Sobrancelha sobre o olho. */
export const BrowIcon = (p: IconProps) => base(p, <>
  <path d="M3.5 8.5C6 5.6 9 4.5 12.5 4.5c2.8 0 5.4.9 8 3" />
  <path d="M4 15c2.2-2.6 4.9-3.9 8-3.9s5.8 1.3 8 3.9c-2.2 2.6-4.9 3.9-8 3.9S6.2 17.6 4 15z" />
  <circle cx="12" cy="15" r="1.75" />
</>);

/** Batom. */
export const LipstickIcon = (p: IconProps) => base(p, <>
  <rect x="7.5" y="13" width="9" height="8.5" rx="1.5" />
  <path d="M9 13v-3h6v3" />
  <path d="M10 10V6.2c0-.5.3-1 .8-1.2L14 3.5V10" />
</>);

/** Poste de barbearia — a placa da porta de toda barbearia. */
export const BarberPoleIcon = (p: IconProps) => base(p, <>
  <path d="M8 3h8" />
  <path d="M8 21h8" />
  <rect x="9" y="5" width="6" height="14" rx="1.5" />
  <path d="m9 10 6-3.5" />
  <path d="m9 14.5 6-3.5" />
  <path d="m9 19 6-3.5" />
</>);

/** Pedras quentes empilhadas — massagem e spa. */
export const StonesIcon = (p: IconProps) => base(p, <>
  <ellipse cx="12" cy="18.2" rx="7.5" ry="2.8" />
  <ellipse cx="12" cy="12.6" rx="5.5" ry="2.3" />
  <ellipse cx="12" cy="8.3" rx="3.6" ry="1.9" />
</>);

type AnyIcon = LucideIcon | ((p: IconProps) => React.ReactElement);

const AREA_ICON: Record<AreaId, AnyIcon> = {
  unhas: NailPolishIcon,
  cilios: LashesIcon,
  sobrancelhas: BrowIcon,
  cabelo: Scissors,
  maquiagem: LipstickIcon,
  estetica: ScanFace,
  corpo: StonesIcon,
  depilacao: Feather,
  barba: BarberPoleIcon,
  micro: PenTool,
  podologia: Footprints,
  outro: Plus,
};

const NICHE_ICON: Record<NicheId, AnyIcon> = {
  nails: NailPolishIcon,
  lashes_brows: LashesIcon,
  esthetics: ScanFace,
  hair: Scissors,
  barber: BarberPoleIcon,
  massage_spa: StonesIcon,
  general: Store,
};

export function AreaIcon({ area, className }: { area: AreaId; className?: string }) {
  const Icon = AREA_ICON[area] ?? Plus;
  return <Icon className={className} aria-hidden="true" />;
}

export function NicheIcon({ niche, className }: { niche: NicheId; className?: string }) {
  const Icon = NICHE_ICON[niche] ?? Store;
  return <Icon className={className} aria-hidden="true" />;
}
