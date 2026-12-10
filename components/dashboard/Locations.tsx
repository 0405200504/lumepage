'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MapPin, Plus, Pencil, Trash2 } from 'lucide-react';
import { MAX_REPASSE_PERCENT, sanitizeRepasse } from '@/lib/repasse';
import { formatPercent } from '@/lib/payment';
import type { AvailabilityRule, ProfessionalLocation } from '@/types/database';
import { activeLocations, placeLine, weekdaysAt, weekdaysLabel } from '@/lib/locations/places';
import { saveLocationAction, deleteLocationAction, updateAccountRepasseAction, type LocationInput } from '@/app/actions/locations';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Field } from '../ui/Field';
import { IconChip } from '../ui/IconChip';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface LocationsProps {
  professionalId: string;
  initialLocations: ProfessionalLocation[];
  rules: AvailabilityRule[];
  /** Endereço do cadastro: é o "onde" de quem atende num lugar só. */
  profileAddress: { address: string | null; city: string | null; state: string | null };
  /** Repasse de quem atende num lugar só (settings.repasse_percent). */
  accountRepasse?: number | null;
  /** Equipe de um salão com comissão definida pela dona: ela vale e não se edita aqui. */
  salonShare?: { name: string; percent: number } | null;
}

const EMPTY: LocationInput = { name: '', address: '', city: '', state: '', note: '', repassePercent: '' };
const pctText = (v: number | null | undefined) => { const p = sanitizeRepasse(v); return p > 0 ? formatPercent(p) : ''; };
const onlyPercent = (v: string) => v.replace(/[^\d.,]/g, '').slice(0, 5);

/**
 * ONDE VOCÊ ATENDE — vários locais.
 *
 * Quem atende num lugar só vê o endereço do cadastro e um convite discreto.
 * Ao cadastrar o segundo local, o endereço de hoje vira o principal e a semana
 * logo abaixo ganha, em cada dia, a escolha de onde ela está. A cliente passa
 * a escolher a cidade antes do dia, e a página mostra os dois endereços.
 */
export const Locations: React.FC<LocationsProps> = ({ professionalId, initialLocations, rules, profileAddress, accountRepasse = 0, salonShare = null }) => {
  const router = useRouter();
  const { success, error } = useToast();

  const [locations, setLocations] = useState<ProfessionalLocation[]>(initialLocations);
  const [synced, setSynced] = useState(initialLocations);
  if (synced !== initialLocations) {
    setSynced(initialLocations);
    setLocations(initialLocations);
  }
  const list = activeLocations(locations);
  const multi = list.length >= 2;

  const [form, setForm] = useState<LocationInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<ProfessionalLocation | null>(null);

  const openEdit = (l: ProfessionalLocation) => setForm({
    id: l.id, name: l.name, address: l.address ?? '', city: l.city ?? '', state: l.state ?? '', note: l.note ?? '',
    repassePercent: pctText(l.repasse_percent),
  });

  // Lugar único: o repasse é da conta.
  const [single, setSingle] = useState(() => sanitizeRepasse(accountRepasse));
  const [singleDraft, setSingleDraft] = useState<string | null>(null);
  const saveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (singleDraft === null) return;
    setSaving(true);
    try {
      const res = await updateAccountRepasseAction(professionalId, singleDraft);
      if (!res.success) { error('Não foi possível salvar', res.error || 'Tente novamente.'); return; }
      setSingle(res.percent);
      setSingleDraft(null);
      success('Repasse salvo', res.percent > 0 ? `Em Contas, ${formatPercent(res.percent)}% de cada atendimento já aparece como repasse ao espaço.` : 'O financeiro não desconta mais repasse.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível salvar o repasse.');
    } finally {
      setSaving(false);
    }
  };

  const set = (k: keyof LocationInput) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(f => (f ? { ...f, [k]: e.target.value } : f));

  const profileLine = placeLine(profileAddress);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const res = await saveLocationAction(professionalId, form);
      if (!res.success) { error('Não foi possível salvar', res.error || 'Tente novamente.'); return; }
      if (res.locations) setLocations(res.locations);
      success(
        form.id ? 'Local salvo' : 'Local adicionado',
        form.id ? 'As clientes já veem o endereço novo.' : 'Agora diga, na semana abaixo, em qual local você atende cada dia.',
      );
      setForm(null);
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível salvar o local.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setSaving(true);
    try {
      const res = await deleteLocationAction(professionalId, toDelete.id);
      if (!res.success) { error('Não foi possível remover', res.error || 'Tente novamente.'); return; }
      if (res.locations) setLocations(res.locations);
      success('Local removido', 'Os dias dele passaram para o local principal.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível remover o local.');
    } finally {
      setSaving(false);
      setToDelete(null);
    }
  };

  const remaining = toDelete ? list.filter(l => l.id !== toDelete.id) : [];

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="locais-titulo">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <IconChip accent><MapPin className="h-5 w-5" /></IconChip>
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="locais-titulo" className="text-h3 text-heading">Onde você atende</h2>
          <p className="text-body-sm text-n-600 mt-0.5">
            {multi
              ? 'Cada dia da semana fica num local. A cliente escolhe onde quer ser atendida antes de escolher o dia.'
              : 'Atende em mais de um lugar, como outra cidade ou outra clínica? Cadastre aqui e diga em qual dia você está em cada um.'}
          </p>
        </div>
        <Button
          size="md"
          variant={multi ? 'secondary' : 'primary'}
          onClick={() => setForm({ ...EMPTY })}
          leadingIcon={<Plus className="h-[18px] w-[18px]" />}
          className="max-sm:w-full"
        >
          {multi ? 'Adicionar local' : 'Adicionar outro local'}
        </Button>
      </div>

      {multi ? (
        <ul className="mt-5 border-t border-line divide-y divide-line">
          {list.map((l, i) => {
            const days = weekdaysLabel(weekdaysAt(l.id, rules, list));
            return (
              <li key={l.id} className="flex items-center gap-3 py-3 last:pb-0">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-chip bg-wine-50 text-wine-700 text-body-sm font-bold num">
                  {i + 1}
                </span>
                <button
                  type="button"
                  onClick={() => openEdit(l)}
                  className="min-w-0 flex-1 text-left rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                  aria-label={`Editar o local ${l.name}`}
                >
                  <span className="flex items-center gap-2 text-body-sm font-semibold text-heading">
                    <span className="truncate">{l.name}</span>
                    {i === 0 && <span className="shrink-0 rounded-full bg-n-100 px-2 py-0.5 text-micro font-semibold text-n-600">Principal</span>}
                  </span>
                  <span className="block text-caption text-n-600 truncate">{placeLine(l) || 'Sem endereço'}</span>
                  <span className={`block text-caption ${days ? 'text-n-500' : 'text-warning'}`}>
                    {days ? `Atende ${days}` : 'Nenhum dia da semana neste local ainda'}
                  </span>
                  {sanitizeRepasse(l.repasse_percent) > 0 && (
                    <span className="block text-caption text-n-500">Repasse de {formatPercent(sanitizeRepasse(l.repasse_percent))}% ao espaço</span>
                  )}
                </button>
                <Button
                  variant="ghost" size="sm" iconOnly className="max-sm:hidden"
                  aria-label={`Editar o local ${l.name}`}
                  onClick={() => openEdit(l)}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost" size="sm" iconOnly
                  aria-label={`Remover o local ${l.name}`}
                  onClick={() => setToDelete(l)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 border-t border-line pt-4 text-caption text-n-600">
          {profileLine
            ? <>Hoje: <span className="text-ink">{profileLine}</span> <span className="text-n-500">(endereço do seu cadastro)</span></>
            : 'Você ainda não colocou endereço no cadastro.'}
        </p>
      )}

      {salonShare && (
        <p className="mt-4 border-t border-line pt-4 text-caption text-n-600">
          <span className="block text-body-sm font-semibold text-heading">Comissão do salão</span>
          {salonShare.percent > 0
            ? `${formatPercent(salonShare.percent)}% de cada atendimento fica com o ${salonShare.name}, como a dona do salão definiu.`
            : `Você fica com 100% dos atendimentos no ${salonShare.name}.`}
        </p>
      )}

      {!multi && !salonShare && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-4">
          <p className="min-w-0 flex-1 basis-56 text-caption text-n-600">
            <span className="block text-body-sm font-semibold text-heading">Repasse ao espaço</span>
            {single > 0
              ? `${formatPercent(single)}% de cada atendimento fica com o espaço onde você atende. O financeiro já desconta.`
              : 'Atende no espaço de outra pessoa e deixa uma porcentagem? Informe quanto, e o financeiro separa a sua parte.'}
          </p>
          <Button variant="secondary" size="sm" onClick={() => setSingleDraft(pctText(single))}>
            {single > 0 ? 'Alterar repasse' : 'Informar repasse'}
          </Button>
        </div>
      )}

      <Modal
        open={singleDraft !== null}
        onClose={() => setSingleDraft(null)}
        busy={saving}
        title="Repasse ao espaço"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSingleDraft(null)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="repasse-form" loading={saving}>Salvar</Button>
          </>
        }
      >
        {singleDraft !== null && (
          <form id="repasse-form" onSubmit={saveSingle} className="space-y-5">
            <Field label="Quanto do atendimento fica com o espaço (%)" hint={`Ex.: 30 se o espaço fica com 30% e você com 70%. Deixe em branco se não repassa nada. Máximo de ${MAX_REPASSE_PERCENT}%.`}>
              <input inputMode="decimal" value={singleDraft} onChange={e => setSingleDraft(onlyPercent(e.target.value))} placeholder="0" className="field-input num" autoFocus />
            </Field>
            <p className="rounded-card bg-n-25 px-4 py-3 text-caption text-n-600">
              O repasse sai do valor dos serviços, antes da taxa da maquininha, e aparece em Contas como saída. Produto vendido não entra. Se você paga aluguel fixo, cadastre em Contas fixas.
            </p>
          </form>
        )}
      </Modal>

      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        busy={saving}
        title={form?.id ? 'Editar local' : multi ? 'Adicionar local' : 'Adicionar outro local'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="local-form" loading={saving}>{form?.id ? 'Salvar' : 'Adicionar'}</Button>
          </>
        }
      >
        {form && (
          <form id="local-form" onSubmit={save} className="space-y-5">
            {!multi && !form.id && (
              <p className="rounded-card bg-n-25 px-4 py-3 text-caption text-n-600">
                {profileLine
                  ? <>O endereço que você já usa (<span className="text-ink">{profileLine}</span>) vira o seu local principal. Aqui você cadastra o outro.</>
                  : 'Aqui você cadastra o outro lugar onde atende. Depois, coloque o seu endereço principal no cadastro.'}
              </p>
            )}
            <Field label="Nome do local" required hint="Como a cliente reconhece: o nome da cidade ou da clínica.">
              <input
                required maxLength={60} value={form.name} onChange={set('name')}
                placeholder="Ex.: Cerquilho ou Clínica Bem Viver"
                className="field-input"
              />
            </Field>
            <Field label="Endereço" hint="Rua, número e bairro.">
              <input maxLength={160} value={form.address ?? ''} onChange={set('address')} placeholder="Ex.: Rua XV de Novembro, 120 - Centro" className="field-input" />
            </Field>
            <div className="grid grid-cols-[1fr_5.5rem] gap-3">
              <Field label="Cidade" required>
                <input required maxLength={80} value={form.city ?? ''} onChange={set('city')} placeholder="Ex.: Cerquilho" className="field-input" />
              </Field>
              <Field label="UF">
                <input maxLength={2} value={form.state ?? ''} onChange={set('state')} placeholder="SP" className="field-input uppercase" />
              </Field>
            </div>
            <Field label="Observação" hint="Opcional. Aparece para a cliente junto do endereço.">
              <input maxLength={160} value={form.note ?? ''} onChange={set('note')} placeholder="Ex.: Sala 3, 2º andar" className="field-input" />
            </Field>
            <Field label="Repasse a este espaço (%)" hint={`Só se você deixa uma porcentagem do atendimento neste lugar. Ex.: 30 se o espaço fica com 30%. Em branco = nada. Máximo de ${MAX_REPASSE_PERCENT}%.`}>
              <input
                inputMode="decimal"
                value={String(form.repassePercent ?? '')}
                onChange={e => setForm(f => (f ? { ...f, repassePercent: onlyPercent(e.target.value) } : f))}
                placeholder="0"
                className="field-input num"
              />
            </Field>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={!!toDelete}
        title={`Remover ${toDelete?.name ?? 'este local'}?`}
        description={
          remaining.length === 1
            ? `Você volta a atender num lugar só: ${remaining[0].name}. Os dias de ${toDelete?.name} passam para lá, e quem já agendou continua na sua agenda.`
            : `Os dias de ${toDelete?.name} passam para o local principal, e quem já agendou continua na sua agenda.`
        }
        confirmText="Remover"
        cancelText="Voltar"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
        isLoading={saving}
      />
    </section>
  );
};

export default Locations;
