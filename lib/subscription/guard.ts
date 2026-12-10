import 'server-only';
import { dbService } from '@/lib/supabase/db';
import type { CheckoutIdentity } from '@/lib/lp/site';

/**
 * Identidade pro checkout da Hubla (id, e-mail, nome e telefone da conta).
 *
 * O `sck` que vai junto do link é o que devolve o pagamento pra ESTA conta no
 * webhook — sem ele, o vínculo depende do e-mail digitado no checkout bater com
 * o do cadastro. Fail-open: sem os dados, o link continua valendo, só sem carimbo.
 */
export async function checkoutIdentityFor(professionalId: string): Promise<CheckoutIdentity | null> {
  try {
    const prof = await dbService.getProfessionalById(professionalId);
    if (!prof) return null;
    return {
      professionalId: prof.id,
      email: prof.email,
      name: prof.name || prof.brand_name,
      phone: prof.whatsapp,
    };
  } catch {
    return null;
  }
}
