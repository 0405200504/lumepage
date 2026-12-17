import type { AvailabilityRule, ExtraDay, ProfessionalLocation } from '@/types/database';
import { ruleForDate } from '@/lib/appointments/day-rule';

/**
 * ============================================================================
 * Vários locais de atendimento — as regras puras (migração v53)
 * ============================================================================
 *
 * A profissional cadastra os locais e diz, na Disponibilidade, em qual deles
 * atende cada dia da semana (e cada dia extra). Um dia = um local.
 *
 * Três regras valem em todo o app e moram só aqui:
 *   1. Conta sem local cadastrado (ou com um só) = um lugar só, como sempre foi.
 *      Nenhuma tela muda: a cliente não escolhe nada.
 *   2. Dia sem local escolhido (location_id NULL, ou apontando para um local
 *      que foi apagado) é do local PRINCIPAL — o primeiro da lista.
 *   3. O agendamento guarda o local do dia em que foi marcado.
 *
 * Arquivo sem dependência de servidor de propósito: agendamento público, painel,
 * bot e Minha Página precisam decidir igual.
 */

/** O que a cliente vê de um local (página pública, agendamento, mensagens). */
export interface PublicPlace {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  note: string | null;
  /** Dias da semana em que atende ali (0 = domingo), na ordem segunda → domingo. */
  weekdays: number[];
  /** "segunda, terça e quarta" — pronto para mostrar. Vazio se nenhum dia fixo. */
  daysLabel: string;
  /** Endereço numa linha: "Rua X, 123 · Cerquilho - SP". */
  line: string;
  /** Link do Google Maps, ou null sem endereço nem cidade. */
  mapsUrl: string | null;
}

const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Segunda primeiro, domingo por último — a ordem em que as telas mostram. */
const mondayFirst = (a: number, b: number) => ((a + 6) % 7) - ((b + 6) % 7);

/** Locais em uso, na ordem (o primeiro é o principal). */
export function activeLocations(locations: ProfessionalLocation[] | null | undefined): ProfessionalLocation[] {
  return (locations || [])
    .filter(l => l.is_active !== false)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.created_at.localeCompare(b.created_at));
}

/** Atende em mais de um lugar? Só aí a cliente escolhe e as telas mostram o local. */
export function isMultiPlace(locations: ProfessionalLocation[] | null | undefined): boolean {
  return activeLocations(locations).length >= 2;
}

/** O local de um id (NULL ou id de local apagado = o principal). */
export function resolveLocation(
  locationId: string | null | undefined,
  locations: ProfessionalLocation[] | null | undefined,
): ProfessionalLocation | null {
  const list = activeLocations(locations);
  if (list.length === 0) return null;
  return list.find(l => l.id === locationId) ?? list[0];
}

/** Id do local em que ela atende numa DATA (null = não atende nela, ou conta de um lugar só). */
export function locationIdForDate(
  dateStr: string,
  rules: AvailabilityRule[],
  extraDays: ExtraDay[],
  locations: ProfessionalLocation[] | null | undefined,
): string | null {
  if (!isMultiPlace(locations)) return null;
  const rule = ruleForDate(dateStr, rules, extraDays);
  if (!rule) return null;
  return resolveLocation(rule.location_id, locations)?.id ?? null;
}

/**
 * O local que um atendimento marcado numa DATA recebe: o do dia; em dia sem
 * regra (encaixe feito pelo painel), o principal. Conta de um lugar só: null.
 * É o que o servidor grava no agendamento (lib/locations/server.ts) e o que o
 * painel usa para mostrar o preço daquele dia antes de salvar.
 */
export function bookingLocationId(
  dateStr: string,
  rules: AvailabilityRule[],
  extraDays: ExtraDay[],
  locations: ProfessionalLocation[] | null | undefined,
): string | null {
  if (!isMultiPlace(locations)) return null;
  return locationIdForDate(dateStr, rules, extraDays, locations) ?? activeLocations(locations)[0]?.id ?? null;
}

/**
 * O local de um agendamento: o que ficou gravado nele; se não ficou (marcado
 * antes de ela ter vários locais), o do dia. Conta de um lugar só: null.
 */
export function placeOfAppointment(
  appt: { date: string; location_id?: string | null },
  rules: AvailabilityRule[],
  extraDays: ExtraDay[],
  locations: ProfessionalLocation[] | null | undefined,
): ProfessionalLocation | null {
  if (!isMultiPlace(locations)) return null;
  const id = appt.location_id ?? locationIdForDate(appt.date, rules, extraDays, locations);
  return resolveLocation(id, locations);
}

/** "Rua X, 123 · Cerquilho - SP" */
export function placeLine(p: { address?: string | null; city?: string | null; state?: string | null }): string {
  const cityState = [p.city, p.state].filter(Boolean).join(' - ');
  return [p.address, cityState].filter(Boolean).join(' · ');
}

export function placeMapsUrl(p: { address?: string | null; city?: string | null; state?: string | null }): string | null {
  const q = [p.address, p.city, p.state].filter(Boolean).join(', ');
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

/** "segunda", "segunda e quarta", "segunda, terça e quarta". */
export function weekdaysLabel(weekdays: number[], short = false): string {
  const names = [...new Set(weekdays)].sort(mondayFirst).map(d => (short ? WEEKDAY_SHORT : WEEKDAY_NAMES)[d]);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/** Dias fixos da semana em que ela atende num local. */
export function weekdaysAt(
  locationId: string,
  rules: AvailabilityRule[],
  locations: ProfessionalLocation[],
): number[] {
  return rules
    .filter(r => r.is_active && resolveLocation(r.location_id, locations)?.id === locationId)
    .map(r => r.weekday)
    .sort(mondayFirst);
}

/**
 * Os locais como a cliente vê, com os dias de cada um. Vazio para quem atende
 * num lugar só — quem chama cai no endereço do cadastro, como sempre.
 */
export function publicPlaces(
  locations: ProfessionalLocation[] | null | undefined,
  rules: AvailabilityRule[],
): PublicPlace[] {
  if (!isMultiPlace(locations)) return [];
  const list = activeLocations(locations);
  return list.map(l => {
    const weekdays = weekdaysAt(l.id, rules, list);
    return {
      id: l.id,
      name: l.name,
      address: l.address,
      city: l.city,
      state: l.state,
      note: l.note,
      weekdays,
      daysLabel: weekdaysLabel(weekdays),
      line: placeLine(l),
      mapsUrl: placeMapsUrl(l),
    };
  });
}

/**
 * Texto do local para as mensagens do WhatsApp ({local}): "Cerquilho — Rua X,
 * 123 · Cerquilho - SP". Conta de um lugar só: o endereço do cadastro.
 */
export function placeForMessage(
  place: { name?: string | null; address?: string | null; city?: string | null; state?: string | null } | null,
  fallback?: { address?: string | null; city?: string | null; state?: string | null } | null,
): string {
  if (place) {
    const line = placeLine(place);
    if (place.name && line && !line.toLowerCase().includes(place.name.toLowerCase())) return `${place.name} — ${line}`;
    return line || place.name || '';
  }
  return fallback ? placeLine(fallback) : '';
}

/**
 * Cidade de um atendimento, para a notificação ("em Cerquilho"). Só existe
 * para quem atende em mais de um lugar: é a do local do agendamento (ou o nome
 * dele, se a cidade ficou em branco). Quem atende num lugar só não precisa que
 * a notificação diga onde: sem local, devolve vazio.
 */
export function cityForNotice(place: { name?: string | null; city?: string | null } | null): string {
  if (!place) return '';
  return (place.city || '').trim() || (place.name || '').trim();
}
