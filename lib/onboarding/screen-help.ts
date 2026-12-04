/**
 * ============================================================================
 * LUME · "Como funciona esta tela?"
 * ============================================================================
 * Substitui o tour que passava pelas 17 abas logo no primeiro login. Ninguém
 * guarda dezessete explicações de uma vez — e quem tem dificuldade com
 * sistema guarda menos ainda. Aqui a explicação aparece QUANDO ela abre a
 * tela pela primeira vez, e o "?" do topo traz de volta a qualquer hora.
 *
 * Cada tela tem: para que serve (uma frase) e como usar (até 3 passos, cada
 * um começando pelo gesto: "Toque…", "Escolha…"). Sem jargão — "link" em vez
 * de "slug", "horário" em vez de "slot".
 *
 * Arquivo PURO (sem React / sem servidor).
 */

export interface ScreenHelp {
  title: string;
  what: string;
  how: string[];
}

const HELP: Record<string, ScreenHelp> = {
  '/dashboard': {
    title: 'Início',
    what: 'O resumo do seu negócio: quanto entrou, quem vem hoje e como estão os próximos dias.',
    how: [
      'Troque entre Hoje, Semana, Mês e Ano para ver o faturamento de cada período.',
      'Toque num atendimento de hoje para ver os detalhes.',
      'O botão “+” marca um horário para uma cliente em qualquer tela.',
    ],
  },
  '/dashboard/agenda': {
    title: 'Agenda',
    what: 'Seus horários como numa agenda de papel: por dia, semana ou mês.',
    how: [
      'Toque num horário livre para encaixar uma cliente.',
      'Toque num dia para ver tudo o que está marcado nele.',
      'No computador, dá para arrastar o agendamento para outro horário.',
    ],
  },
  '/dashboard/appointments': {
    title: 'Agendamentos',
    what: 'A lista de tudo o que foi marcado — inclusive o que as clientes agendaram pelo seu link.',
    how: [
      'Os pendentes esperam você confirmar: toque em Confirmar.',
      'Depois do atendimento, toque em Finalizar. O valor entra no Financeiro sozinho.',
      'A cliente não veio? Marque Falta para ter o histórico dela.',
    ],
  },
  '/dashboard/waitlist': {
    title: 'Lista de espera',
    what: 'Para quando a agenda está cheia: a cliente entra na fila e você chama quando abrir um horário.',
    how: [
      'Toque em Adicionar e escreva o nome, o WhatsApp e o serviço que ela quer.',
      'Abriu um horário? Chame a primeira da fila e marque como agendada.',
    ],
  },
  '/dashboard/tasks': {
    title: 'Tarefas e notas',
    what: 'Um bloco de notas para o que você não pode esquecer: comprar material, ligar para alguém…',
    how: [
      'Escreva a tarefa e toque em Adicionar tarefa.',
      'Com data e hora, ela aparece também na sua Agenda.',
    ],
  },
  '/dashboard/clients': {
    title: 'Contatos',
    what: 'A ficha de cada cliente: quanto já gastou, quantas vezes veio e há quanto tempo sumiu.',
    how: [
      'Toda cliente que agenda entra aqui sozinha — você não precisa cadastrar.',
      'Toque no nome para ver o histórico e escrever observações.',
      'Já tem uma lista de clientes? Use Importar para trazer todas de uma vez.',
    ],
  },
  '/dashboard/anamnese': {
    title: 'Fichas de anamnese',
    what: 'Monte a ficha de saúde da cliente uma vez e mande o link: ela responde pelo celular.',
    how: [
      'Comece por um modelo pronto ou do zero.',
      'Mande o link pelo WhatsApp. A resposta volta para você em PDF.',
    ],
  },
  '/dashboard/whatsapp/conversas': {
    title: 'WhatsApp',
    what: 'Suas conversas do WhatsApp aqui dentro, sem precisar trocar de aplicativo.',
    how: [
      'Primeiro conecte seu número em Mensagens automáticas.',
      'Toque numa conversa para ler e responder.',
    ],
  },
  '/dashboard/whatsapp': {
    title: 'Mensagens automáticas',
    what: 'O Lume manda confirmação, lembrete e mensagem de retorno pelo seu WhatsApp, sozinho.',
    how: [
      'Conecte seu número lendo o QR Code com o celular.',
      'Escolha quais mensagens quer mandar e ajuste o texto, se quiser.',
    ],
  },
  '/dashboard/pending': {
    title: 'Atendimento IA',
    what: 'As conversas que a assistente não conseguiu resolver sozinha esperam por você aqui.',
    how: [
      'Toque na conversa, responda a cliente e devolva para a assistente.',
    ],
  },
  '/dashboard/finance': {
    title: 'Financeiro',
    what: 'O que entrou, o que saiu e quanto sobrou — no dia, na semana ou no mês.',
    how: [
      'Atendimento finalizado entra sozinho como dinheiro recebido.',
      'Toque em Adicionar para lançar um gasto, como material ou aluguel.',
      'Contas que se repetem todo mês ficam em Contas fixas.',
    ],
  },
  '/dashboard/sales': {
    title: 'Vendas',
    what: 'Quais serviços mais vendem e quais clientes mais gastam com você.',
    how: [
      'Escolha o período lá em cima para comparar meses.',
    ],
  },
  '/dashboard/site': {
    title: 'Minha Página',
    what: 'Um site seu — que também serve de link na bio — com o agendamento já dentro.',
    how: [
      'Escolha um modelo, coloque sua foto e seus textos.',
      'Toque em Publicar e cole o link na bio do Instagram.',
    ],
  },
  '/dashboard/services': {
    title: 'Serviços',
    what: 'O que você faz, com preço e duração. É esta lista que a cliente vê ao agendar.',
    how: [
      'Toque em Novo serviço para cadastrar mais um.',
      'Toque num serviço para mudar o preço ou a duração.',
      'Desligue “Mostrar para a cliente” para usar um serviço só aqui dentro.',
    ],
  },
  '/dashboard/availability': {
    title: 'Disponibilidade',
    what: 'Os dias e as horas em que você atende. Fora disso, ninguém consegue agendar.',
    how: [
      'Ligue os dias em que você trabalha e ajuste a entrada e a saída.',
      'Coloque a pausa do almoço para ela não ser ocupada.',
    ],
  },
  '/dashboard/blocks': {
    title: 'Bloqueios',
    what: 'Para fechar um dia ou algumas horas: folga, médico, viagem.',
    how: [
      'Toque em Bloquear horário, escolha o dia e se é o dia inteiro ou só um pedaço.',
    ],
  },
  '/dashboard/settings': {
    title: 'Configurações',
    what: 'Seus dados, sua foto, as regras de agendamento e as cores da sua marca.',
    how: [
      'Em Perfil Comercial, troque sua foto, endereço e Instagram.',
      'Em Regras de Agenda, escolha com quanta antecedência a cliente pode marcar.',
    ],
  },
};

/** Ajuda da rota atual. Rotas filhas sem ajuda própria herdam da mãe. */
export function helpForPath(pathname: string): { key: string; help: ScreenHelp } | null {
  const clean = pathname.replace(/\/+$/, '') || '/dashboard';
  if (HELP[clean]) return { key: clean, help: HELP[clean] };
  const parent = Object.keys(HELP)
    .filter((k) => k !== '/dashboard' && clean.startsWith(`${k}/`))
    .sort((a, b) => b.length - a.length)[0];
  return parent ? { key: parent, help: HELP[parent] } : null;
}
