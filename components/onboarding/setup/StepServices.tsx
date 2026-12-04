'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { AREA_BY_ID, DURATION_OPTIONS, formatDuration, sameServiceName, type AreaId } from '@/lib/onboarding/catalog';
import { parsePrice } from '@/lib/onboarding/money';
import { AreaIcon } from '@/components/ui/BeautyIcons';
import { SelectPill, StepTitle } from './parts';

export interface PickedService {
  /** Chave local da linha (o `id` do banco só existe depois de gravar). */
  key: string;
  id?: string;
  name: string;
  /** Do jeito que ela digitou ("45", "45,50"). */
  price: string;
  duration: number;
}

const DURATION_SELECT = DURATION_OPTIONS.map((m) => ({ value: String(m), label: formatDuration(m) }));

let seq = 0;
export const newKey = () => `s${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Marcar e pôr o preço. Cada área escolhida vira um bloco com os serviços
 * mais comuns; ao marcar um, a linha abre o campo de preço já com o cursor
 * lá dentro — marcar, digitar, marcar o próximo. A duração já vem preenchida.
 *
 * O que não está na lista ela escreve no fim ("Outro serviço").
 */
export function StepServices({
  areas,
  picked,
  onChange,
  showErrors,
  lockedIds,
}: {
  areas: AreaId[];
  picked: PickedService[];
  onChange: (next: PickedService[]) => void;
  /** Ela tentou avançar: agora as linhas sem preço ficam vermelhas. */
  showErrors: boolean;
  /** Serviços que já existiam antes da configuração: dá para mudar preço e
   *  duração, não para apagar (podem ter atendimentos ligados a eles). */
  lockedIds: Set<string>;
}) {
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');

  const findPicked = (name: string) => picked.find((p) => sameServiceName(p.name, name));

  const isLocked = (item?: PickedService) => !!item?.id && lockedIds.has(item.id);

  const toggleSuggestion = (name: string, duration: number) => {
    const found = findPicked(name);
    if (found) {
      if (isLocked(found)) return;
      onChange(picked.filter((p) => p.key !== found.key));
      return;
    }
    const key = newKey();
    onChange([...picked, { key, name, price: '', duration }]);
    setFocusKey(key);
  };

  const update = (key: string, patch: Partial<PickedService>) =>
    onChange(picked.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const remove = (key: string) => onChange(picked.filter((p) => p.key !== key || isLocked(p)));

  const addCustom = () => {
    const name = customName.trim();
    if (!name) return;
    const existing = findPicked(name);
    if (existing) { setFocusKey(existing.key); setCustomName(''); return; }
    const key = newKey();
    onChange([...picked, { key, name, price: '', duration: 60 }]);
    setFocusKey(key);
    setCustomName('');
  };

  // Serviços marcados que não estão em nenhuma das áreas escolhidas: os que
  // ela escreveu à mão e os que já existiam na conta.
  const suggestedNames = areas.flatMap((a) => AREA_BY_ID[a].suggestions.map((s) => s.name));
  const others = picked.filter((p) => !suggestedNames.some((n) => sameServiceName(n, p.name)));
  const areasWithSuggestions = areas.filter((a) => AREA_BY_ID[a].suggestions.length > 0);

  return (
    <div>
      <StepTitle eyebrow="Seus serviços" title="Marque o que você faz e coloque o preço">
        A duração já vem preenchida com o tempo mais comum — se o seu for diferente, é só trocar.
      </StepTitle>

      <div className="space-y-8">
        {areasWithSuggestions.map((areaId) => {
          const area = AREA_BY_ID[areaId];
          return (
            <section key={areaId} aria-label={area.label}>
              <h2 className="flex items-center gap-2 text-label text-n-500 mb-3">
                <AreaIcon area={areaId} className="h-[18px] w-[18px] text-wine-700" /> {area.label}
              </h2>
              <div className="space-y-2">
                {area.suggestions.map((s) => {
                  const item = findPicked(s.name);
                  return (
                    <ServiceRow
                      key={s.name}
                      name={s.name}
                      hintDuration={s.duration}
                      item={item}
                      onToggle={() => toggleSuggestion(s.name, s.duration)}
                      onChange={(patch) => item && update(item.key, patch)}
                      autoFocus={!!item && focusKey === item.key}
                      showErrors={showErrors}
                      locked={isLocked(item)}
                    />
                  );
                })}
              </div>
            </section>
          );
        })}

        <section aria-label="Outros serviços">
          <h2 className="text-label text-n-500 mb-3">
            {areasWithSuggestions.length ? 'Faz mais alguma coisa que não está aí?' : 'Escreva os serviços que você faz'}
          </h2>

          {others.length > 0 && (
            <div className="space-y-2 mb-3">
              {others.map((item) => (
                <ServiceRow
                  key={item.key}
                  name={item.name}
                  hintDuration={item.duration}
                  item={item}
                  onToggle={() => remove(item.key)}
                  removable={!isLocked(item)}
                  locked={isLocked(item)}
                  onChange={(patch) => update(item.key, patch)}
                  autoFocus={focusKey === item.key}
                  showErrors={showErrors}
                />
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => { e.preventDefault(); addCustom(); }}
            className="flex gap-2"
          >
            <input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Nome do serviço"
              aria-label="Nome de outro serviço"
              maxLength={80}
              className="min-w-0 flex-1 h-12 rounded-full bg-surface px-5 text-body text-heading ring-1 ring-inset ring-line-strong/80 placeholder:text-n-400 transition-ui hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            />
            <button
              type="submit"
              className="tap shrink-0 inline-flex h-12 items-center gap-1.5 rounded-full bg-ink-surface px-5 text-body-sm font-semibold text-white transition-ui hover:bg-ink-surface-hover disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              disabled={!customName.trim()}
            >
              <Plus className="h-4 w-4" aria-hidden /> Adicionar
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

function ServiceRow({
  name, hintDuration, item, onToggle, onChange, autoFocus, showErrors, removable = false, locked = false,
}: {
  name: string;
  hintDuration: number;
  item?: PickedService;
  onToggle: () => void;
  onChange: (patch: Partial<PickedService>) => void;
  autoFocus: boolean;
  showErrors: boolean;
  removable?: boolean;
  locked?: boolean;
}) {
  const checked = !!item;
  const priceRef = useRef<HTMLInputElement>(null);
  const missingPrice = checked && parsePrice(item.price) <= 0;
  const flagged = showErrors && missingPrice;

  useEffect(() => {
    if (autoFocus) priceRef.current?.focus({ preventScroll: false });
  }, [autoFocus]);

  return (
    <div
      data-missing-price={flagged || undefined}
      className={`rounded-surface bg-surface transition-ui ${
        flagged
          ? 'ring-2 ring-inset ring-danger'
          : checked
            ? 'ring-2 ring-inset ring-wine-700/70 shadow-[var(--shadow-sm)]'
            : 'ring-1 ring-inset ring-line shadow-[var(--shadow-xs)] hover:ring-line-strong'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={checked}
        aria-disabled={locked || undefined}
        aria-label={removable ? `Tirar ${name}` : undefined}
        className="tap w-full flex items-center gap-3.5 px-4 py-3.5 text-left rounded-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
      >
        {removable ? (
          <span className="shrink-0 inline-flex h-6 w-6 items-center justify-center rounded-full bg-n-100 text-n-500" aria-hidden>
            <X className="h-3.5 w-3.5" />
          </span>
        ) : (
          <span
            className={`shrink-0 inline-flex h-6 w-6 items-center justify-center rounded-full transition-ui ${
              checked ? 'bg-wine-700 text-white' : 'ring-2 ring-inset ring-n-300 bg-surface'
            }`}
            aria-hidden
          >
            {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold text-heading leading-snug">{name}</span>
          {!checked && <span className="block text-caption text-n-500">{formatDuration(hintDuration)}</span>}
          {locked && <span className="block text-caption text-n-500">Já cadastrado · para tirar, use a aba Serviços</span>}
        </span>
      </button>

      {checked && (
        <div className="px-4 pb-4 pl-[3.375rem] -mt-1">
          <div className="flex gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-body-sm font-semibold text-n-500">R$</span>
              <input
                ref={priceRef}
                inputMode="decimal"
                enterKeyHint="done"
                value={item.price}
                onChange={(e) => onChange({ price: e.target.value.replace(/[^\d.,]/g, '').slice(0, 10) })}
                placeholder="0,00"
                aria-label={`Preço de ${name}`}
                aria-invalid={flagged || undefined}
                className="w-full h-11 rounded-full bg-n-25 pl-11 pr-3 text-body font-semibold text-heading tabular-nums ring-1 ring-inset ring-line-strong/80 placeholder:text-n-300 placeholder:font-normal transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              />
            </label>
            <SelectPill
              label={`Duração de ${name}`}
              value={String(item.duration)}
              onChange={(v) => onChange({ duration: Number(v) })}
              options={DURATION_SELECT.some((o) => o.value === String(item.duration))
                ? DURATION_SELECT
                : [{ value: String(item.duration), label: formatDuration(item.duration) }, ...DURATION_SELECT]}
              className="w-[118px] shrink-0"
            />
          </div>
          {flagged && <p className="mt-2 text-caption font-semibold text-danger">Falta o preço deste serviço.</p>}
        </div>
      )}
    </div>
  );
}
