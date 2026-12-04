'use client';

import React from 'react';
import { MessageCircle, Plus, Star, Trash2 } from 'lucide-react';
import type { SiteFaqItem, SiteTestimonialItem } from '@/types/site';
import { newItemId } from '@/components/site/editor/fields';
import { LIMITS } from '@/lib/site/config';
import { StepTitle } from './parts';
import { inputClass } from './StepProfile';

const textareaClass =
  'block w-full rounded-control bg-n-25 px-4 py-3 text-body text-heading leading-relaxed ring-1 ring-inset ring-line-strong/80 placeholder:text-n-400 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700';

const addButton =
  'tap mt-3 inline-flex h-12 items-center gap-2 rounded-full bg-surface px-5 text-body-sm font-semibold text-heading ring-1 ring-inset ring-line-strong/70 transition-ui hover:bg-n-25';

/**
 * Depoimentos REAIS. Começa com um cartão em branco (não com os de exemplo
 * do nicho): página de profissional de verdade não pode ter cliente inventada.
 */
export function StepPageReviews({
  items,
  onChange,
}: {
  items: SiteTestimonialItem[];
  onChange: (items: SiteTestimonialItem[]) => void;
}) {
  const list = items.length ? items : [blankReview()];
  const update = (id: string, patch: Partial<SiteTestimonialItem>) =>
    onChange(list.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="O que suas clientes dizem">
        Um elogio de cliente é o que mais tira a insegurança de quem nunca foi atendida por você.
      </StepTitle>

      <div className="mb-5 flex gap-3 rounded-surface bg-wine-50/70 p-4">
        <MessageCircle className="h-5 w-5 shrink-0 text-wine-700 mt-0.5" aria-hidden />
        <p className="text-body-sm text-n-700 leading-relaxed">
          <span className="font-semibold text-heading">Tem elogio no WhatsApp?</span> Abra a conversa, segure a mensagem, toque em copiar e cole aqui.
        </p>
      </div>

      <div className="space-y-3">
        {list.map((t, i) => (
          <div key={t.id} className="rounded-surface bg-surface p-4 ring-1 ring-inset ring-line shadow-[var(--shadow-xs)]">
            <textarea className={textareaClass} rows={4} value={t.text} maxLength={LIMITS.testimonial}
              placeholder="Cole aqui o que a cliente escreveu" aria-label={`Depoimento ${i + 1}`}
              onChange={(e) => update(t.id, { text: e.target.value })} />
            <div className="mt-2.5 flex gap-2">
              <input className={`${inputClass} h-12`} value={t.name} maxLength={LIMITS.name}
                placeholder="Nome da cliente" aria-label={`Nome da cliente ${i + 1}`}
                onChange={(e) => update(t.id, { name: e.target.value })} />
              <button type="button" onClick={() => onChange(list.filter((x) => x.id !== t.id))}
                aria-label="Tirar este depoimento" className="icon-chip h-12 w-12 shrink-0">
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="mt-2.5 flex items-center gap-1" role="radiogroup" aria-label="Estrelas">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={t.rating === n} aria-label={`${n} estrela${n > 1 ? 's' : ''}`}
                  onClick={() => update(t.id, { rating: n })}
                  className="tap inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-n-50">
                  <Star className={`h-6 w-6 ${n <= t.rating ? 'fill-amber-400 text-amber-400' : 'text-n-300'}`} aria-hidden />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <button type="button" onClick={() => onChange([...list, blankReview()])} className={addButton}>
        <Plus className="h-4 w-4" aria-hidden /> Adicionar outro depoimento
      </button>
      <p className="mt-4 text-caption text-n-500">Sem depoimentos, essa parte simplesmente não aparece na página.</p>
    </div>
  );
}

function blankReview(): SiteTestimonialItem {
  return { id: newItemId('dep'), name: '', photoUrl: '', text: '', rating: 5 };
}

/**
 * Perguntas frequentes: vêm as da área dela, para ela conferir. As respostas
 * do nicho são genéricas ("dura de 25 a 30 dias") — a tela pede para revisar.
 */
export function StepPageFaq({
  items,
  onChange,
}: {
  items: SiteFaqItem[];
  onChange: (items: SiteFaqItem[]) => void;
}) {
  const update = (id: string, patch: Partial<SiteFaqItem>) =>
    onChange(items.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Perguntas que as clientes sempre fazem">
        Respondendo aqui, você para de repetir a mesma coisa no WhatsApp. Já sugerimos as da sua área: confira as respostas e apague o que não tiver a ver com você.
      </StepTitle>

      <div className="space-y-3">
        {items.map((f, i) => (
          <div key={f.id} className="rounded-surface bg-surface p-4 ring-1 ring-inset ring-line shadow-[var(--shadow-xs)]">
            <div className="flex gap-2">
              <input className={`${inputClass} h-12 font-semibold`} value={f.question} maxLength={LIMITS.short}
                placeholder="A pergunta" aria-label={`Pergunta ${i + 1}`}
                onChange={(e) => update(f.id, { question: e.target.value })} />
              <button type="button" onClick={() => onChange(items.filter((x) => x.id !== f.id))}
                aria-label="Tirar esta pergunta" className="icon-chip h-12 w-12 shrink-0">
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <textarea className={`${textareaClass} mt-2.5`} rows={3} value={f.answer} maxLength={LIMITS.answer}
              placeholder="A sua resposta" aria-label={`Resposta ${i + 1}`}
              onChange={(e) => update(f.id, { answer: e.target.value })} />
          </div>
        ))}
      </div>

      <button type="button" onClick={() => onChange([...items, { id: newItemId('faq'), question: '', answer: '' }])} className={addButton}>
        <Plus className="h-4 w-4" aria-hidden /> Adicionar pergunta
      </button>
    </div>
  );
}
