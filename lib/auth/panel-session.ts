import 'server-only';
import { authService } from './auth';
import { withActing } from '@/lib/salon/access';

/**
 * A sessão do painel da profissional para rotas de API e actions que leem
 * `session.professional_id` direto (WhatsApp, Ana, voz, Google Agenda...).
 *
 * Igual a `authService.getCurrentUser('pro')`, mais uma coisa: se a dona do
 * salão está com o painel de alguém da equipe aberto, a profissional é essa.
 * Sem isso, essas telas quebravam no "modo gerência" (a gerente sem agenda tem
 * professional_id nulo) ou, pior, agiam na conta da própria dona.
 */
export async function getPanelSession() {
  const session = await authService.getCurrentUser('pro');
  if (!session) return null;
  return withActing(session);
}
