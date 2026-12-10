import React from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { loadRepasseContext } from '@/lib/repasse-context';
import { FinancePanel } from '@/components/dashboard/FinancePanel';

export const metadata = {
  title: 'Contas | Lume',
  description: 'Controle financeiro 360: entradas, saídas, lucro e saldo do seu negócio.'
};

export default async function FinancePage() {
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  const [transactions, appointments, fixedExpenses, services, productSales, settings, repasse] = await Promise.all([
    dbService.getTransactionsByProfessional(professionalId),
    dbService.getAppointmentsByProfessional(professionalId),
    dbService.getFixedExpensesByProfessional(professionalId),
    dbService.getServicesByProfessional(professionalId),
    dbService.getProductSalesByProfessional(professionalId).catch(() => []),
    dbService.getSettingsByProfessional(professionalId).catch(() => null),
    loadRepasseContext(professionalId),
  ]);

  return (
    <div className="space-y-6">
      <FinancePanel
        professionalId={professionalId}
        transactions={transactions}
        appointments={appointments}
        fixedExpenses={fixedExpenses}
        services={services}
        productSales={productSales}
        paymentFees={settings?.payment_fees ?? null}
        repasse={repasse}
      />
    </div>
  );
}
