import { Appointment } from '@/types/database';
// Formatação de data vive em lib/format.ts — um lugar só (ver o bug de data do admin).
import { formatDateBR } from './format';
import { withPresenceLink } from './appointments/presence';

// Reexporte: várias telas já importam `formatDateBR` deste módulo.
export { formatDateBR };

/** Normaliza um número para o formato wa.me (apenas dígitos, com DDI 55). */
export function normalizeWhatsapp(raw: string): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  // Remove zeros à esquerda
  digits = digits.replace(/^0+/, '');
  // Adiciona DDI do Brasil se faltar
  if (!digits.startsWith('55')) digits = '55' + digits;
  return digits;
}

/** Formata centavos para R$ com locale brasileiro. */
export function formatPriceBRL(cents?: number | null): string {
  if (!cents && cents !== 0) return '';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

/** Preenche os placeholders da mensagem. Suporta variáveis fixas e personalizadas. */
export function fillTemplate(
  template: string,
  vars: {
    nome?: string;
    servico?: string;
    data?: string;
    horario?: string;
    motivo?: string;
    profissional?: string;
    preco?: string;
    forma_pagamento?: string;
    /** Onde vai ser o atendimento (lib/locations/places → placeForMessage). */
    local?: string;
  },
  customVars?: Record<string, string> | null
): string {
  let result = (template || '')
    .replace(/\{nome\}/g, vars.nome ?? '')
    .replace(/\{servico\}/g, vars.servico ?? '')
    .replace(/\{data\}/g, vars.data ?? '')
    .replace(/\{horario\}/g, vars.horario ?? '')
    .replace(/\{motivo\}/g, vars.motivo ?? '')
    .replace(/\{profissional\}/g, vars.profissional ?? '')
    .replace(/\{preco\}/g, vars.preco ?? '')
    .replace(/\{forma_pagamento\}/g, vars.forma_pagamento ?? '')
    // Onde vai ser o atendimento: o local do dia (quem atende em vários lugares)
    // ou o endereço do cadastro. Sem endereço, fica para uma variável própria
    // dela chamada {local}, se existir (criada antes de a variável nascer).
    .replace(/\{local\}/g, (m) => vars.local || (customVars?.local ? m : ''));

  if (customVars) {
    for (const [key, val] of Object.entries(customVars)) {
      result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), val);
    }
  }
  return result;
}

const DEFAULT_REMINDER =
  'Oi, {nome}! 💛 Passando para lembrar do seu horário de {servico} no dia {data} às {horario}. ' +
  'Posso confirmar a sua presença? Qualquer imprevisto, me avise com antecedência. Até lá!';

/** Monta a URL wa.me com a mensagem de lembrete pronta para o agendamento. */
export function buildReminderLink(
  appointment: Appointment,
  template?: string,
  /** {local}: onde vai ser o atendimento (lib/locations/places → placeForMessage). */
  local?: string,
  /** Recepção ligada: o link em que o cliente confirma a presença vai no fim da mensagem. */
  presenceUrl?: string | null,
): string {
  const phone = normalizeWhatsapp(appointment.client_whatsapp);
  const msg = withPresenceLink(fillTemplate(template || DEFAULT_REMINDER, {
    nome: appointment.client_name?.split(' ')[0] || appointment.client_name,
    servico: appointment.service?.name || 'seu procedimento',
    data: formatDateBR(appointment.date),
    horario: appointment.start_time?.substring(0, 5),
    local,
  }), presenceUrl);
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

/** Monta a URL wa.me com uma mensagem livre. */
export function buildWhatsappLink(rawPhone: string, message: string): string {
  const phone = normalizeWhatsapp(rawPhone);
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
