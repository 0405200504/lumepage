import React from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { ProductsPanel } from '@/components/dashboard/ProductsPanel';

export const metadata = {
  title: 'Produtos | Lume',
  description: 'Cadastre os produtos que você vende e registre cada venda no seu faturamento.',
};

// ?vender=1 abre já na janela de venda (atalho "Vender produto" da Agenda).
export default async function DashboardProductsPage({ searchParams }: { searchParams: Promise<{ vender?: string }> }) {
  const { vender } = await searchParams;
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  const [products, sales, clients] = await Promise.all([
    dbService.getProductsByProfessional(professionalId),
    dbService.getProductSalesByProfessional(professionalId),
    dbService.getClientsByProfessional(professionalId).catch(() => []),
  ]);

  return (
    <ProductsPanel
      professionalId={professionalId}
      initialProducts={products}
      sales={sales}
      clients={clients}
      openSale={vender === '1'}
    />
  );
}
