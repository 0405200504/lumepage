"use client";

import { useId, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { spring } from "@/lib/lp/motion";
import Reveal from "./Reveal";
import Sparkle from "./Sparkle";
import Button from "./Button";
import { PLANO, checkoutLink, type CheckoutIdentity } from "@/lib/lp/site";

/**
 * Toggle mensal/anual + o cartão do plano único.
 *
 * A Lume tem UM plano, com tudo liberado: a pessoa escolhe só como paga. O
 * anual é a oferta principal (já nasce selecionado) e o mensal existe para
 * ancorar: custa mais por mês, e o cartão mostra quanto se economiza no anual.
 *
 * Vive aqui, e não dentro da seção da LP, porque o MESMO cartão aparece em dois
 * lugares: na página de vendas (components/lp/Pricing.tsx) e no paywall de
 * teste vencido (components/subscription/PlanosOverlay.tsx). Um componente só
 * garante que preço e texto nunca divirjam entre a venda e a cobrança. Os
 * valores moram em `PLANO` (lib/lp/site.ts), junto dos links da Hubla.
 *
 * Depende dos tokens da LP (bordo, offwhite, grafite, rose) e das classes
 * `.grain`/`.accent`/`font-sora` — quem renderiza precisa estar dentro de uma
 * casca `.lp-page` com as variáveis de fonte da LP.
 *
 * `identity` só chega do painel (paywall): carimba o checkout com quem está
 * comprando, pro webhook da Hubla achar a conta na hora de liberar o acesso.
 *
 * `animate` liga a entrada ao rolar (o comportamento da página de vendas).
 * O paywall passa `false`: lá o cartão é a tela inteira e já nasce visível —
 * cartão que começa em opacity 0 esperando JS é cartão que pode não aparecer.
 */

/** Tudo o que a assinatura entrega. Só o que existe no painel hoje. */
const RECURSOS = [
  "Minha Página: seu site e link da bio, com modelos prontos",
  "Agendamento online 24h, só nos horários que você tem livres",
  "Serviços ilimitados e mais de um local de atendimento",
  "Agenda, lista de espera, bloqueios e folgas",
  "WhatsApp conectado: confirmação, lembretes e mensagem para quem sumiu, tudo automático",
  "As conversas do seu WhatsApp dentro do painel",
  "Contatos, aniversários e fichas de anamnese",
  "Financeiro completo, vendas, produtos e taxas da maquininha",
  "Ana, sua assistente: pergunte por texto ou voz como vai o seu negócio",
  "Aviso no celular a cada novo agendamento e resumo do dia",
];

function Check({ light = false }: { light?: boolean }) {
  return (
    <span
      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
        light ? "bg-offwhite/15 text-offwhite" : "bg-bordo text-offwhite"
      }`}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M5 12.5l4.5 4.5L19 7"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/**
 * Reveal na LP; passagem direta no paywall.
 * Fica fora do componente de propósito: declarado dentro, cada troca do toggle
 * remontaria os cartões e a animação de entrada rodaria de novo.
 */
function Entra({
  animate,
  delay,
  children,
}: {
  animate: boolean;
  delay?: number;
  children: ReactNode;
}) {
  if (!animate) return <>{children}</>;
  return <Reveal delay={delay}>{children}</Reveal>;
}

/**
 * Um botão do seletor de periodicidade.
 *
 * O fundo bordô é UM elemento que desliza de um lado pro outro com mola — o
 * mesmo recurso da pílula do menu. Dois fundos acendendo e apagando leem como
 * duas coisas; um fundo que se move lê como o mesmo objeto mudando de lugar,
 * que é o que de fato está acontecendo com a escolha.
 */
function Periodo({
  ativo,
  onClick,
  pilula,
  calmo,
  children,
}: {
  ativo: boolean;
  onClick: () => void;
  pilula: string;
  calmo: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={`btn-press relative rounded-full px-5 py-2.5 text-sm font-semibold transition-colors duration-300 ${
        ativo ? "text-offwhite" : "text-grafite/60 hover:text-bordo"
      }`}
    >
      {ativo && (
        <motion.span
          layoutId={calmo ? undefined : pilula}
          className="absolute inset-0 rounded-full bg-bordo shadow-lp-soft"
          transition={spring.ui}
        />
      )}
      <span className="relative">{children}</span>
    </button>
  );
}

export default function PricingPlans({
  animate = true,
  identity,
}: {
  animate?: boolean;
  identity?: CheckoutIdentity | null;
}) {
  const [anual, setAnual] = useState(true);
  const calmo = useReducedMotion();
  // O cartão aparece na venda E no paywall; id próprio evita que duas pílulas
  // com o mesmo nome tentem virar a mesma.
  const pilula = `lp-periodo-${useId()}`;
  const preco = anual ? PLANO.anualPorMes : PLANO.mensal;

  return (
    <>
      {/* toggle mensal / anual */}
      <Entra animate={animate} delay={0.05}>
        <div className="mt-10 flex justify-center">
          <div
            role="group"
            aria-label="Escolha como pagar"
            className="inline-flex items-center gap-1 rounded-full border border-rose/60 bg-lp-cream p-1"
          >
            <Periodo
              ativo={!anual}
              onClick={() => setAnual(false)}
              pilula={pilula}
              calmo={!!calmo}
            >
              Mensal
            </Periodo>
            <Periodo
              ativo={anual}
              onClick={() => setAnual(true)}
              pilula={pilula}
              calmo={!!calmo}
            >
              Anual
              <span className={anual ? "text-rose" : "text-bordo"}>
                {" "}
                — economize R$ {PLANO.economiaAno}
              </span>
            </Periodo>
          </div>
        </div>
      </Entra>

      {/* o cartão do plano */}
      <Entra animate={animate} delay={0.1}>
        <div className="grain relative mx-auto mt-10 grid max-w-5xl overflow-hidden rounded-[2rem] bg-gradient-to-br from-bordo to-bordo-deep text-offwhite shadow-lp-glow lg:grid-cols-[0.9fr_1.1fr]">
          {/* preço e botão */}
          <div className="flex flex-col p-7 sm:p-10">
            <p className="inline-flex items-center gap-2 font-sora text-xs font-semibold uppercase tracking-[0.25em] text-rose">
              <Sparkle size={12} />
              Plano {PLANO.nome}
            </p>

            <p className="mt-4 font-sora text-lg font-medium leading-snug text-offwhite">
              Tudo o que a Lume tem, liberado.{" "}
              <span className="text-offwhite/70">Um plano só, sem versão mais cara escondida.</span>
            </p>

            <div className="mt-7 flex items-end gap-1.5">
              <span className="pb-2 font-sora text-lg font-medium text-offwhite/80">R$</span>
              <span className="font-sora text-[3.5rem] font-semibold leading-none tracking-tight text-offwhite">
                {preco}
              </span>
              <span className="pb-2 text-sm text-offwhite/70">/mês</span>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-offwhite/70">
              {anual ? (
                <>
                  no plano anual, em 12x · R$ {PLANO.anualTotal} por ano
                </>
              ) : (
                <>
                  no plano mensal · no anual sai R$ {PLANO.anualPorMes} por mês
                </>
              )}
            </p>

            <p className="mt-5 self-start rounded-2xl bg-offwhite/12 px-4 py-2 text-[0.8125rem] font-semibold leading-snug text-rose">
              {anual ? (
                <>Você economiza R$ {PLANO.economiaAno} por ano</>
              ) : (
                <>
                  No anual você economiza R$ {PLANO.economiaAno} por ano.{" "}
                  <button
                    type="button"
                    onClick={() => setAnual(true)}
                    className="inline underline underline-offset-4 hover:text-offwhite"
                  >
                    Ver o anual
                  </button>
                </>
              )}
            </p>

            <div className="mt-8 lg:mt-auto lg:pt-10">
              <Button
                href={checkoutLink(anual, identity)}
                className="w-full bg-offwhite !text-bordo hover:bg-lp-cream"
              >
                Assinar a Lume
              </Button>
              <p className="mt-3 text-center text-xs text-offwhite/60">
                {anual
                  ? "Pagamento anual, em até 12x no cartão"
                  : "Cobrança mensal · Cancela quando quiser"}
              </p>
              {anual && (
                <p className="mt-2 text-center text-xs font-medium text-rose">
                  Menos de R$ 2,70 por dia. Um café.
                </p>
              )}
            </div>
          </div>

          {/* o que vem junto */}
          <div className="border-t border-offwhite/15 p-7 sm:p-10 lg:border-l lg:border-t-0">
            <p className="text-[0.8125rem] font-semibold uppercase tracking-[0.12em] text-rose">
              O que vem junto
            </p>
            <ul className="mt-5 space-y-3.5">
              {RECURSOS.map((r) => (
                <li key={r} className="flex items-start gap-2.5">
                  <Check light />
                  <span className="text-[0.9375rem] leading-relaxed text-offwhite/90">{r}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Entra>
    </>
  );
}
