'use client';

import React from 'react';
import { Eye } from 'lucide-react';
import type { SiteConfig } from '@/types/site';
import type { PublicService } from '@/components/site/types';
import { PreviewFrame } from '@/components/site/editor/PreviewFrame';
import { SiteRenderer } from '@/components/site/SiteRenderer';
import { getFontPair } from '@/lib/site/fonts';

/**
 * A Minha Página DE VERDADE (o mesmo renderizador da página pública), em
 * miniatura, montada com o que ela respondeu até aqui. Trocar o modelo ou pôr
 * a foto muda a prévia na hora.
 */
export function SitePreview({
  config,
  templateId,
  services,
  className = 'w-[280px]',
  focusAnchor,
}: {
  config: SiteConfig;
  templateId: string;
  services: PublicService[];
  className?: string;
  /** Parte da página para mostrar (id da seção, ver SECTION_ANCHOR). */
  focusAnchor?: string;
}) {
  return (
    <figure className="select-none" aria-label="Prévia da sua página">
      <figcaption className="flex items-center justify-center gap-1.5 text-caption font-semibold text-n-500 mb-3">
        <Eye className="h-3.5 w-3.5" aria-hidden /> Sua página
      </figcaption>
      <div className={`mx-auto ${className}`}>
        <PreviewFrame device="mobile" fontsHref={getFontPair(config.theme.fontPair).href} canvaMode={false} focusAnchor={focusAnchor}>
          <SiteRenderer slug="" templateId={templateId} config={config} services={services} preview />
        </PreviewFrame>
      </div>
    </figure>
  );
}
