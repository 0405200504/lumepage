import React from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { ProductsPanel, type Aba } from '@/components/dashboard/ProductsPanel';

export const metadata = {
  title: 'Produtos | Lume',
  description: 'Cadastre os produtos que você vende, registre cada venda no seu faturamento e controle o estoque.',
};

const ABAS: Aba[] = ['catalogo', 'vendas', 'estoque'];

// ?vender=1 abre já na janela de venda (atalho "Vender produto" da Agenda).
// ?aba=estoque abre na aba do estoque.
export default async function DashboardProductsPage({ searchParams }: { searchParams: Promise<{ vender?: string; aba?: string }> }) {
  const { vender, aba } = await searchParams;
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  // O estoque é extra: se a leitura dele falhar, catálogo e vendas abrem do mesmo jeito.
  const [products, sales, clients, moves, suppliers, services, appointments] = await Promise.all([
    dbService.getProductsByProfessional(professionalId),
    dbService.getProductSalesByProfessional(professionalId),
    dbService.getClientsByProfessional(professionalId).catch(() => []),
    dbService.getStockMovesByProfessional(professionalId).catch(() => []),
    dbService.getSuppliersByProfessional(professionalId).catch(() => []),
    dbService.getServicesByProfessional(professionalId).catch(() => []),
    dbService.getAppointmentsByProfessional(professionalId).catch(() => []),
  ]);

  return (
    <ProductsPanel
      professionalId={professionalId}
      initialProducts={products}
      sales={sales}
      clients={clients}
      moves={moves}
      suppliers={suppliers}
      services={services}
      appointments={appointments}
      openSale={vender === '1'}
      initialTab={ABAS.find(a => a === aba)}
    />
  );
}
