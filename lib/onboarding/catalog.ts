/**
 * ============================================================================
 * LUME · Serviços sugeridos por área
 * ============================================================================
 * A parte que mais trava a profissional que acabou de entrar é a tela em
 * branco de "Novo serviço": nome, duração, preço, um de cada vez. Aqui ela
 * escolhe a área, marca o que faz e só digita o PREÇO — que é a única coisa
 * que só ela sabe. A duração já vem com o tempo de mercado e pode ser trocada.
 *
 * Os nomes são os que as clientes procuram (sem jargão de curso), porque é
 * exatamente esta lista que aparece na página de agendamento.
 *
 * Arquivo PURO (sem React / sem servidor).
 */

import type { NicheId } from '@/lib/site/presets';

export type AreaId =
  | 'unhas' | 'cilios' | 'sobrancelhas' | 'cabelo' | 'maquiagem' | 'estetica'
  | 'corpo' | 'depilacao' | 'barba' | 'micro' | 'podologia' | 'outro';

export interface Area {
  id: AreaId;
  label: string;
  /** Modelo de textos da Minha Página que combina com a área
   *  (lib/site/presets). O ícone mora em components/ui/BeautyIcons. */
  niche: NicheId;
  suggestions: Suggestion[];
}

export interface Suggestion {
  name: string;
  duration: number;
}

export const AREAS: Area[] = [
  {
    id: 'unhas', label: 'Unhas', niche: 'nails',
    suggestions: [
      { name: 'Manicure', duration: 45 },
      { name: 'Pedicure', duration: 50 },
      { name: 'Pé e mão', duration: 90 },
      { name: 'Esmaltação em gel', duration: 60 },
      { name: 'Alongamento em gel', duration: 120 },
      { name: 'Alongamento em fibra de vidro', duration: 150 },
      { name: 'Manutenção de alongamento', duration: 90 },
      { name: 'Blindagem', duration: 60 },
      { name: 'Spa dos pés', duration: 45 },
    ],
  },
  {
    id: 'cilios', label: 'Cílios', niche: 'lashes_brows',
    suggestions: [
      { name: 'Extensão de cílios fio a fio', duration: 120 },
      { name: 'Volume brasileiro', duration: 120 },
      { name: 'Volume russo', duration: 150 },
      { name: 'Manutenção de cílios', duration: 90 },
      { name: 'Lash lifting', duration: 60 },
      { name: 'Remoção de extensão', duration: 30 },
    ],
  },
  {
    id: 'sobrancelhas', label: 'Sobrancelhas', niche: 'lashes_brows',
    suggestions: [
      { name: 'Design de sobrancelha', duration: 30 },
      { name: 'Design com henna', duration: 45 },
      { name: 'Design com tintura', duration: 45 },
      { name: 'Brow lamination', duration: 60 },
    ],
  },
  {
    id: 'cabelo', label: 'Cabelo', niche: 'hair',
    suggestions: [
      { name: 'Corte feminino', duration: 60 },
      { name: 'Escova', duration: 45 },
      { name: 'Hidratação', duration: 60 },
      { name: 'Coloração', duration: 120 },
      { name: 'Mechas', duration: 180 },
      { name: 'Progressiva', duration: 180 },
      { name: 'Botox capilar', duration: 120 },
      { name: 'Penteado', duration: 60 },
    ],
  },
  {
    id: 'maquiagem', label: 'Maquiagem', niche: 'esthetics',
    suggestions: [
      { name: 'Maquiagem social', duration: 60 },
      { name: 'Maquiagem de noiva', duration: 120 },
      { name: 'Aula de automaquiagem', duration: 120 },
    ],
  },
  {
    id: 'estetica', label: 'Estética facial', niche: 'esthetics',
    suggestions: [
      { name: 'Limpeza de pele', duration: 90 },
      { name: 'Peeling', duration: 60 },
      { name: 'Microagulhamento', duration: 90 },
      { name: 'Hidratação facial', duration: 60 },
    ],
  },
  {
    id: 'corpo', label: 'Massagem e corpo', niche: 'massage_spa',
    suggestions: [
      { name: 'Massagem relaxante', duration: 60 },
      { name: 'Drenagem linfática', duration: 60 },
      { name: 'Massagem modeladora', duration: 60 },
      { name: 'Pedras quentes', duration: 75 },
    ],
  },
  {
    id: 'depilacao', label: 'Depilação', niche: 'esthetics',
    suggestions: [
      { name: 'Depilação de buço', duration: 15 },
      { name: 'Depilação de axilas', duration: 15 },
      { name: 'Depilação de virilha', duration: 30 },
      { name: 'Depilação de meia perna', duration: 30 },
      { name: 'Depilação de perna inteira', duration: 45 },
    ],
  },
  {
    id: 'barba', label: 'Barbearia', niche: 'barber',
    suggestions: [
      { name: 'Corte masculino', duration: 40 },
      { name: 'Barba', duration: 30 },
      { name: 'Corte e barba', duration: 60 },
    ],
  },
  {
    id: 'micro', label: 'Micro\u00ADpigmentação', niche: 'lashes_brows',
    suggestions: [
      { name: 'Micropigmentação de sobrancelha', duration: 120 },
      { name: 'Micropigmentação labial', duration: 150 },
      { name: 'Retoque de micropigmentação', duration: 60 },
    ],
  },
  {
    id: 'podologia', label: 'Podologia', niche: 'general',
    suggestions: [
      { name: 'Podologia completa', duration: 60 },
      { name: 'Tratamento de unha encravada', duration: 45 },
    ],
  },
  {
    id: 'outro', label: 'Outra coisa', niche: 'general',
    suggestions: [],
  },
];

export const AREA_BY_ID = Object.fromEntries(AREAS.map((a) => [a.id, a])) as Record<AreaId, Area>;

/** Durações oferecidas no seletor — cobrem do buço à progressiva. */
export const DURATION_OPTIONS = [15, 20, 30, 40, 45, 50, 60, 75, 90, 120, 150, 180, 210, 240, 300];

/** 45 → "45 min" · 60 → "1h" · 90 → "1h30". */
/** Nicho da Minha Página para as áreas escolhidas: o da primeira que tem um próprio. */
export function nicheForAreas(areas: AreaId[]): NicheId {
  return areas.map((a) => AREA_BY_ID[a]?.niche).find((n) => n && n !== 'general') ?? 'general';
}

export function formatDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** Comparação de nomes sem acento/caixa — evita cadastrar "Manicure" duas vezes. */
export function sameServiceName(a: string, b: string): boolean {
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  return norm(a) === norm(b);
}
