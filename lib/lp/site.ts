/**
 * Configuração central da página de vendas (LP oficial).
 * Troque os links aqui — todos os CTAs usam estes valores.
 */

/**
 * Destino de TODO CTA de teste ("Testar 30 dias grátis").
 * O cadastro é self-service: a pessoa cria a conta e cai no painel.
 */
export const SIGNUP_LINK = "/register";

/** Alias histórico — os componentes usam este nome. */
export const CTA_LINK = SIGNUP_LINK;

/** Microcopy padrão abaixo de todo botão de teste. */
export const CTA_MICROCOPY = "30 dias grátis · Sem cartão · Sem fidelidade";

/** Texto da faixa fixa no topo da página. */
export const TRIAL_BANNER = "30 dias grátis · sem cartão";

/** Plano gravado na conta. Hoje só existe um à venda; os outros dois são de quem assinou antes. */
export type PlanoId = "start" | "pro" | "premium";

/**
 * O plano à venda: um só, com tudo liberado. A pessoa escolhe só como paga.
 *
 * Os valores precisam bater com o que a Hubla cobra nos dois links de
 * `CHECKOUT` (conferido no checkout público em 10/12/2026: anual em 12x de
 * R$ 79,90 = R$ 958,80; mensal R$ 99,90). Mudou o preço lá, muda aqui.
 */
export const PLANO = {
  nome: "Lume",
  /** Id gravado na conta de quem compra hoje. */
  id: "pro" as PlanoId,
  anualPorMes: "79,90",
  anualTotal: "958,80",
  mensal: "99,90",
  /** 12 × 99,90 − 958,80 */
  economiaAno: "240",
} as const;

/**
 * Checkout da Hubla do plano único, por periodicidade.
 *
 * São os links que antes eram do "Pro": já cobravam esses valores, então quem
 * já assinava o Pro continua no mesmo produto da Hubla.
 *
 * A seção de preço NÃO é teste grátis: é compra direta, e o botão manda pro
 * checkout sem passar pelo cadastro. O paywall do painel usa os mesmos links.
 */
export const CHECKOUT: { mensal: string; anual: string } = {
  mensal: "https://pay.hub.la/Ijgtp0VTZ3QXmyCvAPKe",
  anual: "https://pay.hub.la/kp8OZWVfP7tLSWpMx5ok",
};

/**
 * Checkouts dos planos antigos (Start e Premium), fora de venda.
 *
 * Ficam só para o webhook: quem assinou antes continua sendo cobrado por eles,
 * e cada renovação precisa ser reconhecida (lib/subscription/hubla.ts). Hoje
 * qualquer plano pago libera tudo.
 */
export const CHECKOUT_ANTIGOS: Record<"start" | "premium", { mensal: string; anual: string }> = {
  start: {
    mensal: "https://pay.hub.la/W0OcCJoqELUskNPEhbdL",
    anual: "https://pay.hub.la/AgzZbpcOki2gtS9voVrq",
  },
  premium: {
    mensal: "https://pay.hub.la/G1EIrESSFgnth0kXxCPC",
    anual: "https://pay.hub.la/rqw8NXaLwSvl111uEMRH",
  },
};

/**
 * Quem está comprando. Só existe dentro do painel (paywall), onde a
 * profissional já está logada — na página de vendas ninguém se identificou ainda.
 */
export type CheckoutIdentity = {
  professionalId?: string | null;
  email?: string | null;
  name?: string | null;
  phone?: string | null;
};

/**
 * Link de compra do plano.
 *
 * Com identidade, o checkout vai pré-preenchido e — o que importa de verdade —
 * carimbado com `sck`, que a Hubla devolve no webhook. É esse carimbo que faz o
 * pagamento cair na conta certa mesmo quando a pessoa paga com outro e-mail.
 * Ver app/api/webhooks/hubla/route.ts.
 */
export function checkoutLink(anual: boolean, identity?: CheckoutIdentity | null): string {
  const base = CHECKOUT[anual ? "anual" : "mensal"];
  if (!identity) return base;

  const q = new URLSearchParams();
  if (identity.professionalId) q.set("sck", identity.professionalId);
  if (identity.email) q.set("email", identity.email);
  if (identity.name) q.set("name", identity.name);
  if (identity.phone) q.set("phone", identity.phone);

  const query = q.toString();
  return query ? `${base}?${query}` : base;
}

// Contato — o WhatsApp deixou de ser CTA de conversão e ficou só no rodapé.
const WHATSAPP_MESSAGE = "Oii! Tenho uma dúvida sobre a Lume.";
export const WHATSAPP_NUMBER = "5515997507988";
export const WHATSAPP_LINK = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
  WHATSAPP_MESSAGE
)}`;

export const SITE = {
  brand: "Lume",
  tagline: "sua agenda vendendo sozinha, direto da bio",
  instagram: "https://instagram.com/",
  whatsapp: WHATSAPP_LINK,
  /** Páginas legais do próprio app (exigidas na verificação do Google). */
  privacy: "/privacidade",
  terms: "/termos",
  /** Entrada de quem já é cliente. */
  login: "/login",
  signup: SIGNUP_LINK,
};
