/**
 * ============================================================================
 * LUME · Primeiros passos
 * ============================================================================
 * A lista que fica no topo da Início enquanto a conta não está completa. Ela
 * responde a pergunta que a profissional nova faz e não sabe a quem fazer:
 * **"e agora, o que eu faço?"**.
 *
 * Cada item é verificado nos DADOS da conta (tem serviço? a página está no
 * ar? já entrou agendamento?), não num "cliquei em concluir": se ela cadastrar
 * os serviços pela aba Serviços, o item se marca sozinho do mesmo jeito.
 *
 * Arquivo PURO (sem React / sem servidor).
 */

export type FirstStepId = 'services' | 'hours' | 'whatsapp' | 'share' | 'site' | 'first-booking';

export interface FirstStepsInput {
  servicesCount: number;
  /** Ela já confirmou os horários (na configuração guiada ou na Disponibilidade). */
  hoursSet: boolean;
  /** `null` = o plano dela não tem mensagens automáticas (ou o servidor do
   *  WhatsApp não está configurado): o item nem aparece. */
  whatsappConnected: boolean | null;
  linkShared: boolean;
  sitePublished: boolean;
  /** Já começou uma página (rascunho): o atalho vai para o editor, não para
   *  a configuração guiada, que montaria outra por cima. */
  siteExists: boolean;
  appointmentsCount: number;
}

export interface FirstStep {
  id: FirstStepId;
  title: string;
  /** Por que isso importa, em uma frase — é o que convence a fazer. */
  why: string;
  /** Texto do botão quando é o próximo passo. */
  cta: string;
  /** Destino do botão. `share` e `first-booking` são tratados no componente. */
  href: string;
  done: boolean;
}

export function buildFirstSteps(input: FirstStepsInput): FirstStep[] {
  const steps: FirstStep[] = [
    {
      id: 'services',
      title: 'Cadastrar seus serviços',
      why: 'É a lista que a cliente escolhe na hora de agendar.',
      cta: 'Cadastrar serviços',
      href: '/comecar?passo=servicos',
      done: input.servicesCount > 0,
    },
    {
      id: 'hours',
      title: 'Dizer quando você atende',
      why: 'Assim ninguém marca no seu dia de folga.',
      cta: 'Definir horários',
      href: '/comecar?passo=horarios',
      done: input.hoursSet,
    },
  ];

  if (input.whatsappConnected !== null) {
    steps.push({
      id: 'whatsapp',
      title: 'Conectar seu WhatsApp',
      why: 'O Lume confirma e lembra a cliente sozinho, pelo seu número.',
      cta: 'Conectar WhatsApp',
      href: '/comecar?passo=whatsapp',
      done: input.whatsappConnected,
    });
  }

  steps.push(
    {
      id: 'share',
      title: 'Divulgar seu link',
      why: 'Coloque na bio do Instagram e mande no WhatsApp das clientes.',
      cta: 'Copiar meu link',
      href: '',
      done: input.linkShared || input.appointmentsCount > 0,
    },
    {
      id: 'site',
      title: 'Criar sua Minha Página',
      why: 'Um link na bio bonito, com sua foto, seus serviços e o agendamento dentro.',
      cta: 'Criar minha página',
      href: input.siteExists ? '/dashboard/site' : '/comecar?passo=pagina',
      done: input.sitePublished,
    },
    {
      id: 'first-booking',
      title: 'Receber o primeiro agendamento',
      why: 'Quer ver como funciona? Agende você mesma pelo link, como se fosse cliente.',
      cta: 'Fazer um agendamento de teste',
      href: '',
      done: input.appointmentsCount > 0,
    },
  );

  return steps;
}

/** Conta criada há menos de `days` dias. */
export function isNewAccount(createdAt: string | null | undefined, days = 30, now: number = Date.now()): boolean {
  const t = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(t) && now - t < days * 24 * 60 * 60 * 1000;
}

export function firstStepsProgress(steps: FirstStep[]) {
  const done = steps.filter((s) => s.done).length;
  return {
    done,
    total: steps.length,
    complete: done === steps.length,
    next: steps.find((s) => !s.done) ?? null,
  };
}
