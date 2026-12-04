import { authService } from '@/lib/auth/auth';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { accessBlockForProfessional } from '@/lib/subscription/access';
import { isDemo } from '@/lib/demo';
import { rateLimit } from '@/lib/rate-limit';
import { BudgetUnavailable, addSetupCost, chatCostMicros, setupRemainingMicros } from '@/lib/assistant/budget';
import { SETUP_MODEL, interpretAnaTurn } from '@/lib/onboarding/ana/interpret';
import { ANA_STAGES, type AnaStage, type AnaTurnError, type AnaTurnRequest } from '@/lib/onboarding/ana/protocol';

export const maxDuration = 30;

/**
 * "Montar com a Ana" — uma mensagem da conversa de /comecar.
 *
 * Esta rota só LÊ a mensagem e devolve o que a Ana entendeu. Não grava nada:
 * quem grava é a tela, com as ações de sempre, depois do "Pode salvar".
 *
 * Fica fora do teto de IA do mês (quem paga a montagem é a Lume), com um
 * limite próprio por conta — ver `setupRemainingMicros`.
 */

const fail = (error: AnaTurnError, status: number) => Response.json({ error }, { status });

/** Print de elogio: imagem pequena, já reduzida no aparelho. */
const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 2_800_000; // ~2 MB

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export async function POST(req: Request) {
  try {
    if (!process.env.OPENAI_API_KEY) return fail('indisponivel', 503);

    const session = await authService.getCurrentUser('pro');
    const professionalId = session?.professional_id;
    if (!professionalId || !await authorizeProfessional(professionalId)) return fail('sessao', 401);
    if (isDemo(professionalId)) return fail('indisponivel', 403);

    // Conta vencida ou pausada não gasta IA — mesma regra do painel.
    if (await accessBlockForProfessional(professionalId)) return fail('bloqueada', 402);

    // Conversa de gente não passa disso; script passa.
    const rl = await rateLimit(`ana-montagem:${professionalId}`, 40, 5 * 60 * 1000);
    if (!rl.ok) return fail('calma', 429);

    // Limite próprio da montagem. Sem a tabela do teto (migração v43), segue
    // sem contar: a trava de frequência acima continua valendo.
    let metered = true;
    try {
      if ((await setupRemainingMicros(professionalId)) <= 0) return fail('limite', 402);
    } catch (e) {
      if (!(e instanceof BudgetUnavailable)) throw e;
      metered = false;
    }

    const body = (await req.json().catch(() => null)) as Partial<AnaTurnRequest> | null;
    const stage = body?.stage as AnaStage;
    if (!body || !ANA_STAGES.includes(stage) || typeof body.state !== 'object' || !body.state) return fail('erro', 400);

    const image = typeof body.image === 'string' ? body.image : '';
    if (image && (image.length > MAX_IMAGE_CHARS || !IMAGE_RE.test(image))) return fail('erro', 400);
    const isTestimonial = stage === 'testimonials' || stage === 'testimonials-check';

    const turn: AnaTurnRequest = {
      stage,
      text: str(body.text, 2000),
      image: image && isTestimonial ? image : undefined,
      history: Array.isArray(body.history)
        ? body.history.slice(-8).map((h) => ({ from: h?.from === 'ana' ? 'ana' as const : 'me' as const, text: str(h?.text, 500) }))
        : [],
      state: {
        ...body.state,
        firstName: str(body.state.firstName, 60),
        brandName: str(body.state.brandName, 80),
        services: Array.isArray(body.state.services) ? body.state.services.slice(0, 40) : [],
        looks: Array.isArray(body.state.looks) ? body.state.looks.slice(0, 24) : [],
        palettes: Array.isArray(body.state.palettes) ? body.state.palettes.slice(0, 24) : [],
        fonts: Array.isArray(body.state.fonts) ? body.state.fonts.slice(0, 24) : [],
        testimonials: Array.isArray(body.state.testimonials) ? body.state.testimonials.slice(0, 12) : [],
        faq: Array.isArray(body.state.faq) ? body.state.faq.slice(0, 10) : [],
      },
    };
    if (!turn.text.trim() && !turn.image && stage !== 'svc-texts') return fail('erro', 400);

    const { result, usage } = await interpretAnaTurn(turn);
    if (metered) await addSetupCost(professionalId, chatCostMicros(SETUP_MODEL, usage)).catch(() => {});

    return Response.json(result);
  } catch (error) {
    console.error('Erro na montagem com a Ana:', error);
    return fail('erro', 500);
  }
}
