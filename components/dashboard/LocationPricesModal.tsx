'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ProfessionalLocation, Service } from '@/types/database';
import { saveLocationPricesAction } from '@/app/actions/location-prices';
import { adjustedPrice, ownPriceAt } from '@/lib/locations/prices';
import type { LocationPriceChange } from '@/lib/locations/price-ops';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { PillGroup } from '../ui/PillGroup';

interface LocationPricesModalProps {
  onClose: () => void;
  professionalId: string;
  services: Service[];
  /** Locais em uso, na ordem (o primeiro é o principal). Dois ou mais. */
  places: ProfessionalLocation[];
}

const brl = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
const toMoney = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const fromMoney = (v: string) => parseInt(v.replace(/\D/g, ''), 10) || 0;
/** Campo de preço próprio: vazio = segue o padrão. */
const typed = (v: string) => { const n = fromMoney(v); return n > 0 ? toMoney(n) : ''; };

type Draft = Record<string, Record<string, string>>;

/**
 * PREÇOS POR LOCAL — a tabela de cada lugar.
 *
 * Quem atende em mais de um lugar pensa em "a minha tabela de Tietê": por isso
 * a janela é por LOCAL, com todos os serviços em lista, e não serviço a
 * serviço. O preço padrão de cada serviço fica à vista e é o que vale onde ela
 * não escrever nada; o campo só guarda o que muda.
 *
 * O ajuste em porcentagem monta uma tabela inteira de uma vez (região mais
 * cara, sala com aluguel maior), e depois ela acerta um ou outro valor na mão.
 *
 * Quem usa dá uma `key` nova a cada abertura: a janela nasce com o que está salvo.
 */
export const LocationPricesModal: React.FC<LocationPricesModalProps> = ({ onClose, professionalId, services, places }) => {
  const router = useRouter();
  const { success, error } = useToast();

  // Ativos primeiro, na ordem do catálogo: é o que ela cobra hoje.
  const rows = useMemo(
    () => [...services].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name)),
    [services],
  );
  const saved = useMemo<Draft>(() => Object.fromEntries(places.map(p => [
    p.id,
    Object.fromEntries(services.map(s => { const own = ownPriceAt(s, p.id); return [s.id, own !== null ? toMoney(own) : '']; })),
  ])), [places, services]);

  const [placeId, setPlaceId] = useState(places[1]?.id ?? places[0]?.id ?? '');
  const [draft, setDraft] = useState<Draft>(saved);
  const [pct, setPct] = useState('');
  const [saving, setSaving] = useState(false);

  /** Só o que mudou em relação ao que está salvo. */
  const changes = useMemo<LocationPriceChange[]>(() => {
    const out: LocationPriceChange[] = [];
    for (const s of services) {
      const prices: Record<string, number | null> = {};
      for (const p of places) {
        const now = draft[p.id]?.[s.id] ?? '';
        if (now === (saved[p.id]?.[s.id] ?? '')) continue;
        prices[p.id] = now ? fromMoney(now) : null;
      }
      if (Object.keys(prices).length) out.push({ serviceId: s.id, prices });
    }
    return out;
  }, [draft, saved, services, places]);

  const place = places.find(p => p.id === placeId) ?? places[0];
  if (!place) return null;
  const current = draft[place.id] || {};
  const ownCount = (id: string) => Object.values(draft[id] || {}).filter(Boolean).length;

  const setPrice = (serviceId: string, value: string) =>
    setDraft(d => ({ ...d, [place.id]: { ...d[place.id], [serviceId]: typed(value) } }));

  const percent = Number(pct.replace(',', '.'));
  const canApply = pct.trim() !== '' && Number.isFinite(percent) && percent > -100 && percent <= 500;
  const applyPercent = () => {
    if (!canApply) return;
    setDraft(d => ({
      ...d,
      [place.id]: Object.fromEntries(rows.map(s => [s.id, s.price_cents > 0 ? toMoney(adjustedPrice(s.price_cents, percent)) : ''])),
    }));
  };
  const clearPlace = () => setDraft(d => ({ ...d, [place.id]: Object.fromEntries(rows.map(s => [s.id, ''])) }));

  const save = async () => {
    if (changes.length === 0) { onClose(); return; }
    setSaving(true);
    try {
      const res = await saveLocationPricesAction(professionalId, changes);
      if (!res.success) { error('Não foi possível salvar', res.error || 'Tente novamente.'); return; }
      success('Preços salvos', 'O agendamento e o painel já usam o valor de cada local.');
      onClose();
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível salvar os preços.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={saving}
      trail={['Catálogo']}
      title="Preços por local"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={save} loading={saving}>
            {changes.length ? 'Salvar preços' : 'Fechar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-body-sm text-n-600">
          O preço padrão de cada serviço vale em todos os locais. Escreva aqui só o que muda em cada um: o que ficar em branco continua no padrão.
        </p>

        <PillGroup
          ariaLabel="Local"
          value={place.id}
          onChange={setPlaceId}
          items={places.map(p => ({ key: p.id, label: ownCount(p.id) ? `${p.name} (${ownCount(p.id)})` : p.name }))}
        />

        <div className="rounded-2xl bg-surface-2/70 p-4">
          <p className="text-caption font-semibold text-n-600">Montar a tabela de {place.name} de uma vez</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-2 text-body-sm text-ink">
              <span>Padrão</span>
              <input
                aria-label={`Ajuste em porcentagem sobre o preço padrão, para ${place.name}`}
                className="field-input num font-semibold w-24 text-right"
                inputMode="decimal"
                placeholder="+10"
                value={pct}
                onChange={(e) => setPct(e.target.value.replace(/[^\d+\-.,]/g, '').slice(0, 6))}
              />
              <span>%</span>
            </label>
            <Button variant="secondary" size="sm" onClick={applyPercent} disabled={!canApply}>Aplicar em todos</Button>
            {ownCount(place.id) > 0 && (
              <Button variant="ghost" size="sm" onClick={clearPlace}>Voltar tudo ao padrão</Button>
            )}
          </div>
          <p className="mt-2 text-caption text-n-500">
            Use +10 para cobrar 10% a mais ou -10 para 10% a menos. O valor é arredondado para o real cheio e você pode acertar cada um depois.
          </p>
        </div>

        <ul className="divide-y divide-line" aria-label={`Preços em ${place.name}`}>
          {rows.map(s => {
            const value = current[s.id] ?? '';
            const diff = value ? fromMoney(value) - s.price_cents : 0;
            return (
              <li key={s.id} className="py-2.5 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className={`text-body-sm truncate ${s.is_active ? 'text-ink' : 'text-n-500'}`}>{s.name}</p>
                  <p className="text-caption text-n-500">
                    Padrão <span className="num">{brl(s.price_cents)}</span>
                    {!s.is_active ? ' · inativo' : ''}
                    {value && diff !== 0 ? (
                      <span className={diff > 0 ? 'text-success' : 'text-warning'}> · {diff > 0 ? '+' : '−'}{brl(Math.abs(diff))} aqui</span>
                    ) : null}
                  </p>
                </div>
                <input
                  aria-label={`Preço de ${s.name} em ${place.name} (R$)`}
                  className="field-input num font-semibold w-28 text-right"
                  inputMode="numeric"
                  placeholder={toMoney(s.price_cents)}
                  value={value}
                  onChange={(e) => setPrice(s.id, e.target.value)}
                />
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
};

export default LocationPricesModal;
