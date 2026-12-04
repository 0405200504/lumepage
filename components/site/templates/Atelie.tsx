'use client';

/**
 * ============================================================================
 * TEMPLATE · Coleção Ateliê (4 desenhos sobre a mesma base)
 * ============================================================================
 * Origem: uma página de cliente feita à mão, que virou a régua de acabamento.
 * O que veio de lá é o ACABAMENTO, que é o que faz uma página parecer cara:
 *  - corpo em peso fino (300) com entrelinha larga;
 *  - "kicker" em caixa alta bem espaçada, com um fio antes;
 *  - título em serifa em dois tons;
 *  - sombras macias tingidas pela cor da marca, nunca cinza chapado;
 *  - faixas alternando dois tons do mesmo fundo, separadas por fio;
 *  - monograma no topo e no rodapé;
 *  - botão em caixa alta com sombra da cor do botão.
 *
 * Os quatro desenhos mudam a COMPOSIÇÃO, não o acabamento:
 *  - retrato  → foto em cartão com selo flutuante (o da página de origem);
 *  - capa     → foto de fora a fora, texto por cima, serviços em "cardápio";
 *  - arco     → foto em arco com moldura de fio, tudo centralizado;
 *  - revista  → título enorme, foto deslocada, seções numeradas.
 *
 * Template é função pura: nada de cliente no código; tudo chega por `config`.
 */

import React, { useEffect, useRef, useState } from 'react';
import type { TemplateComponent, TemplateProps, PublicService } from '../types';
import type { SiteSectionId, SiteTheme } from '@/types/site';
import { alpha, contrast, darken, lighten, luminance, mix, readableOn, safeHex, themeToCssVars } from '@/lib/site/theme';
import { getFontPair } from '@/lib/site/fonts';
import { Reveal, REVEAL_CSS } from '../Reveal';
import {
  SiteImage, ImageFallback, Paragraphs, Stars, initials,
  formatPrice, formatDuration, buildNav, SECTION_ANCHOR,
  whatsappHref, instagramHref, mapsHref,
  IconWhatsApp, IconInstagram, IconMapPin, IconClock, IconArrow, IconClose,
} from '../shared';

export type AtelieVariant = 'retrato' | 'capa' | 'arco' | 'revista';

// ============================================================================
// Tokens derivados (além dos --lume-*): os tons que dão o acabamento
// ============================================================================

function atelieVars(theme: SiteTheme): React.CSSProperties {
  const bg = safeHex(theme.background, '#f7f2e9');
  const fg = safeHex(theme.foreground, '#2c2a29');
  const primary = safeHex(theme.primary, '#875f46');
  const secondary = safeHex(theme.secondary, '#d3ba9c');
  const dark = luminance(bg) < 0.35;

  // Fio/ícone: o tom claro da marca, desde que apareça sobre o fundo.
  const accent2 = contrast(secondary, bg) >= 1.6 ? secondary : mix(secondary, fg, 0.4);
  // Destaque sobre foto escura: o mais claro dos dois tons da marca.
  const lighter = luminance(primary) > luminance(secondary) ? primary : secondary;
  const onPhoto = luminance(lighter) >= 0.42 ? lighter : lighten(lighter, 0.4);

  // Texto em cima da cor principal. O claro do tema (creme no botão colorido)
  // é o que dá o ar de página cara; só vai para o escuro quando o claro não lê.
  const paper = dark ? fg : bg;
  const inkOnDark = dark ? bg : fg;
  const onAccent = luminance(primary) < 0.3 && contrast(primary, paper) >= 3.8
    ? paper
    : readableOn(primary, paper, inkOnDark);
  // Fundo do bloco escuro da capa: o próprio fundo nas paletas escuras.
  const heroDeep = dark ? bg : mix(fg, '#000000', 0.35);

  // Pesos do título: o grande é o da dupla (quem a combinou já escolheu); os
  // pequenos sobem um degrau para não sumirem, mas só até onde a folha da fonte
  // vai. Pedir um peso que não existe faz o navegador engrossar na marra, que é
  // o que dá cara de rascunho.
  const font = getFontPair(theme.fontPair);
  const spec = (font.href.split('family=')[1] || '').split('&')[0];
  const [, axes = '', tuples = ''] = spec.match(/^[^:]*:([^@]*)@(.*)$/) || [];
  const wIdx = axes.split(',').indexOf('wght');
  const weights = wIdx < 0 ? [] : tuples.split(';').map((t) => t.split(',')[wIdx] || '');
  const has = (w: number) => weights.some((x) => {
    const [lo, hi] = x.split('..').map(Number);
    return hi ? w >= lo && w <= hi : lo === w;
  });
  const wBig = font.titleWeight;
  const wSmall = [Math.max(500, wBig + 100), Math.max(500, wBig)].find(has) ?? wBig;
  // Destaque do título: itálico da própria família, ou outra família (serifa
  // itálica dentro de um título sem serifa). Sem itálico na folha, só a cor muda.
  const hasItalic = /(^|,)ital(,|$)/.test(axes);
  const accent = font.accentStack;
  const ts = font.titleScale ?? 1;

  const radius = {
    sharp: { btn: '2px', card: '3px', img: '2px' },
    soft: { btn: '6px', card: '12px', img: '10px' },
    round: { btn: '999px', card: '22px', img: '18px' },
  }[theme.radius] || { btn: '6px', card: '12px', img: '10px' };

  return {
    '--at-bg': bg,
    '--at-bg2': dark ? mix(bg, '#ffffff', 0.05) : mix(bg, secondary, 0.22),
    '--at-hero-top': dark ? mix(bg, secondary, 0.12) : mix(bg, secondary, 0.3),
    '--at-card': dark ? mix(bg, '#ffffff', 0.075) : '#ffffff',
    '--at-ink': fg,
    '--at-body': mix(mix(fg, bg, dark ? 0.26 : 0.34), primary, dark ? 0 : 0.1),
    '--at-muted': mix(fg, bg, 0.55),
    '--at-accent-2': accent2,
    '--at-line': alpha(accent2, dark ? 0.32 : 0.5),
    '--at-line-soft': dark ? alpha('#ffffff', 0.08) : alpha('#000000', 0.07),
    '--at-chip': alpha(accent2, dark ? 0.14 : 0.16),
    '--at-shadow': dark ? 'rgba(0,0,0,.5)' : alpha(primary, 0.18),
    '--at-shadow-btn': alpha(primary, dark ? 0.22 : 0.32),
    '--at-shadow-soft': dark ? 'rgba(0,0,0,.28)' : 'rgba(0,0,0,.045)',
    '--at-shadow-lift': dark ? 'rgba(0,0,0,.45)' : 'rgba(0,0,0,.085)',
    '--at-grad': `linear-gradient(135deg, ${darken(primary, 0.2)}, ${primary} 55%, ${lighten(primary, 0.16)})`,
    '--at-on-photo': onPhoto,
    '--at-veil': alpha(heroDeep, 0.94),
    '--at-hero-deep': heroDeep,
    '--at-deep-btn': contrast(primary, heroDeep) >= 3 ? primary : paper,
    '--at-deep-btn-ink': contrast(primary, heroDeep) >= 3 ? onAccent : inkOnDark,
    '--at-on-light-btn': contrast(primary, onAccent) >= 4.5 ? primary : darken(primary, 0.28),
    '--at-hero-deep-0': alpha(heroDeep, 0),
    '--lume-on-primary': onAccent,
    '--lume-on-primary-soft': alpha(onAccent, 0.85),
    '--lume-on-primary-faint': alpha(onAccent, 0.65),
    '--lume-on-primary-line': alpha(onAccent, 0.5),
    '--lume-on-primary-veil': alpha(onAccent, 0.13),
    '--at-deep': dark ? mix(bg, '#000000', 0.3) : mix(fg, '#000000', 0.12),
    '--at-deep-ink': dark ? fg : bg,
    '--at-w-big': String(wBig),
    '--at-w-small': String(wSmall),
    '--at-ts': String(ts),
    '--at-title-case': font.titleUppercase ? 'uppercase' : 'none',
    '--at-em-font': accent ?? 'inherit',
    '--at-em-style': accent || hasItalic ? 'italic' : 'normal',
    '--at-em-style-plain': accent ? 'italic' : 'normal',
    '--at-em-size': accent ? `${font.accentScale ?? 1.1}em` : '1em',
    '--at-em-weight': accent ? String(font.accentWeight ?? 400) : 'inherit',
    '--at-em-tracking': accent ? '0' : 'inherit',
    '--at-em-case': accent ? 'none' : 'inherit',
    '--at-sign-font': accent ?? font.titleStack,
    '--at-sign-scale': String(accent ? (font.accentScale ?? 1.1) : ts),
    '--at-r-btn': radius.btn,
    '--at-r-card': radius.card,
    '--at-r-img': radius.img,
  } as React.CSSProperties;
}

// ============================================================================
// Ícones de serviço em traço fino (o toque "feito à mão" dos cartões)
// ============================================================================

const stroke = {
  fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
  strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
  viewBox: '0 0 24 24', 'aria-hidden': true,
};
const SVC_ICONS: [RegExp, React.ReactElement][] = [
  [/barba|bigode|navalha/, <svg key="b" {...stroke}><path d="M5 8.5c0 6.2 3 10.5 7 10.5s7-4.300 7-10.500" /><path d="M8.800 11.500c1 1 2 1.500 3.200 1.500s2.200-.5 3.200-1.500" /></svg>],
  [/corte|cabelo|degrade|tesoura|escova|mecha|luzes|colora|progressiva|hidrata/, <svg key="c" {...stroke}><circle cx="6" cy="6.500" r="2.600" /><circle cx="6" cy="17.500" r="2.600" /><path d="M8.200 8 20 17M8.200 16 20 7" /></svg>],
  [/cilio|lash|volume|fio a fio/, <svg key="l" {...stroke}><path d="M3 10.500c2.500 3 5.500 4.500 9 4.500s6.500-1.500 9-4.500" /><path d="M6.500 13.700 5 16.200M10 14.800l-.6 2.700M14 14.800l.6 2.700M17.500 13.700l1.500 2.500" /></svg>],
  [/sobrancelha|brow|henna|nanofio|micro/, <svg key="s" {...stroke}><path d="M3 14.500c3-4.600 7-6.600 12-6 2.400.300 4.400 1.200 6 2.600" /><path d="M7 11.600 6 9.800M10.400 9.700l-.5-2M14 8.800v-2M17.400 9.400l.8-1.800" /></svg>],
  [/unha|manicure|pedicure|esmalt|gel|alongamento|fibra|pe e mao|pezinho/, <svg key="u" {...stroke}><path d="M10 3h4v5h-4z" /><path d="M8 11a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z" /></svg>],
  [/massag|spa|relax|drenag|terapia/, <svg key="m" {...stroke}><path d="M5 19c0-8 5-13 14-14 0 9-5 14-14 14z" /><path d="M5 19l8-8" /></svg>],
  [/pele|limpeza|facial|peeling|hidra|botox|labio/, <svg key="p" {...stroke}><path d="M12 3.500c3 3.600 5.500 6.600 5.500 10a5.500 5.500 0 0 1-11 0c0-3.400 2.500-6.400 5.500-10z" /></svg>],
];
const ICON_DEFAULT = <svg {...stroke}><path d="M12 3.500 13.800 9l5.700 1.800-5.700 1.800L12 18.300l-1.800-5.700L4.500 10.800 10.200 9 12 3.500z" /></svg>;
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const serviceIcon = (name: string) => SVC_ICONS.find(([re]) => re.test(fold(name)))?.[1] ?? ICON_DEFAULT;

/** "Barbearia do Diego" → "BD"; "Camila Nails" → "CN". */
function monogram(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !/^(de|do|da|dos|das|e|&|by|the)$/i.test(w));
  if (!words.length) return '';
  return (words[0][0] + (words[1]?.[0] ?? '')).toUpperCase();
}

// ============================================================================
// CSS
// ============================================================================

const CSS = `
.t-at { background: var(--at-bg); color: var(--at-ink); font-family: var(--lume-font-body); font-size: 16px; line-height: 1.7; font-weight: 300; -webkit-font-smoothing: antialiased; overflow-x: clip; }
.t-at *, .t-at *::before, .t-at *::after { box-sizing: border-box; }
.t-at img { display: block; max-width: 100%; }
.t-at a { color: inherit; text-decoration: none; }
.t-at button { font-family: inherit; }
.t-at h1, .t-at h2, .t-at h3 { font-family: var(--lume-font-title); font-weight: var(--at-w-big); letter-spacing: var(--lume-font-title-tracking); line-height: 1.14; margin: 0; text-wrap: balance; }
.t-at h1, .t-at h2, .t-at h3 { text-transform: var(--at-title-case); }
.t-at h3 { font-weight: var(--at-w-small); }
.t-at h1 em, .t-at h2 em { font-family: var(--at-em-font); font-size: var(--at-em-size); font-weight: var(--at-em-weight); letter-spacing: var(--at-em-tracking); text-transform: var(--at-em-case); }
.t-at p { margin: 0; }
.t-at section[id] { scroll-margin-top: 76px; }
.t-at [data-lume-placeholder] { width: 100%; height: 100%; background: var(--at-bg2); display: grid; place-items: center; color: var(--at-muted); font-size: 11px; font-weight: 500; letter-spacing: .1em; text-transform: uppercase; }

.t-at .wrap { width: 100%; max-width: 1140px; margin: 0 auto; padding: 0 24px; }
@media (min-width: 768px) { .t-at .wrap { padding: 0 40px; } }
.t-at .sec { --sec-bg: var(--at-bg); background: var(--sec-bg); padding: 78px 0; }
.t-at .sec.alt { --sec-bg: var(--at-bg2); }
@media (min-width: 900px) { .t-at .sec { padding: 116px 0; } }

/* ── Tipografia de apoio ── */
.t-at .kicker { display: inline-flex; align-items: center; gap: 12px; font-size: 11px; font-weight: 500; letter-spacing: .28em; text-transform: uppercase; color: var(--lume-primary-text); margin: 0 0 18px; line-height: 1.6; }
.t-at .kicker::before { content: ''; flex: 0 0 26px; height: 1px; background: var(--at-accent-2); opacity: .75; }
.t-at .h2 { font-size: calc(clamp(30px, 4.6vw, 46px) * var(--at-ts)); }
.t-at .h2 em { font-style: var(--at-em-style); color: var(--lume-primary-text); }
.t-at .head { text-align: center; max-width: 620px; margin: 0 auto 46px; }
.t-at .head .kicker::before { display: none; }
.t-at .head .rule { display: block; width: 54px; height: 2px; margin: 18px auto 0; background: var(--at-grad); border: 0; }
.t-at .head .sub { margin-top: 18px; color: var(--at-body); font-size: 15.500px; }
.t-at .head-no { display: none; }
/* retrato: o título vem na cor da marca e o destaque em tinta (como na referência) */
.t-at.v-retrato .h2, .t-at.v-retrato .hero h1 { color: var(--lume-primary-text); }
.t-at.v-retrato .h2 em, .t-at.v-retrato .hero h1 em { font-style: var(--at-em-style-plain); color: var(--at-ink); }
/* capa e revista: cabeçalho de seção à esquerda, numerado */
.t-at.v-capa .head, .t-at.v-revista .head { text-align: left; margin-left: 0; max-width: 760px; }
.t-at.v-capa .head .kicker, .t-at.v-revista .head .kicker { display: none; }
.t-at.v-capa .head .rule, .t-at.v-revista .head .rule { display: none; }
.t-at.v-capa .head-no, .t-at.v-revista .head-no { display: flex; align-items: center; gap: 14px; margin-bottom: 22px; font-size: 11px; font-weight: 500; letter-spacing: .28em; text-transform: uppercase; color: var(--at-muted); }
.t-at .head-no b { font-family: var(--lume-font-title); font-size: calc(17px * var(--at-ts)); font-weight: var(--at-w-big); letter-spacing: .04em; color: var(--lume-primary-text); font-style: var(--at-em-style); }
.t-at .head-no i { flex: 0 0 44px; height: 1px; background: var(--at-line); }
.t-at.v-capa .h2, .t-at.v-revista .h2 { font-size: calc(clamp(34px, 5.600vw, 60px) * var(--at-ts)); line-height: 1.06; }

/* ── Botões ── */
.t-at .btn { position: relative; overflow: hidden; display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 52px; padding: 15px 32px; font-size: 12.500px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; border-radius: var(--at-r-btn); border: 1.500px solid transparent; cursor: pointer; transition: transform .4s cubic-bezier(.25,.46,.45,.94), box-shadow .4s, background .4s, border-color .4s; }
.t-at .btn svg { width: 16px; height: 16px; }
.t-at .btn-primary { background: var(--lume-primary); color: var(--lume-on-primary); box-shadow: 0 6px 24px var(--at-shadow-btn); }
.t-at .btn-primary::before { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, rgba(255,255,255,.25), transparent); transform: translateX(-100%); transition: transform .6s; }
.t-at .btn-primary:hover { transform: translateY(-2px); background: var(--lume-primary-hover); box-shadow: 0 10px 32px var(--at-shadow-btn); }
.t-at .btn-primary:hover::before { transform: translateX(100%); }
.t-at .btn-ghost { border-color: var(--at-line); color: var(--lume-primary-text); background: transparent; }
.t-at .btn-ghost:hover { background: var(--at-chip); transform: translateY(-2px); }
.t-at .link { display: inline-flex; align-items: center; gap: 8px; padding: 6px 0; background: none; border: 0; cursor: pointer; font-size: 11.500px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: var(--lume-primary-text); transition: gap .3s; }
.t-at .link svg { width: 16px; height: 16px; }
.t-at .link:hover { gap: 13px; }

/* ── Topo ── */
.t-at .nav { position: sticky; top: 0; z-index: 40; margin-bottom: -72px; transition: background .4s, box-shadow .4s; }
.t-at .nav-in { display: flex; align-items: center; justify-content: space-between; gap: 16px; height: 72px; transition: height .4s; }
.t-at .nav.is-scrolled { background: var(--lume-bg-blur); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); box-shadow: 0 2px 24px rgba(0,0,0,.06); }
.t-at .nav.is-scrolled .nav-in { height: 60px; }
.t-at .brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.t-at .brand img { height: 36px; width: auto; object-fit: contain; }
.t-at .mono { font-family: var(--lume-font-title); font-size: 25px; font-weight: var(--at-w-small); letter-spacing: .08em; line-height: 1; color: var(--lume-primary-text); flex-shrink: 0; }
.t-at .brand-name { font-size: 10.500px; font-weight: 500; letter-spacing: .26em; text-transform: uppercase; color: var(--at-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.t-at .nav-links { display: none; align-items: center; gap: 32px; }
.t-at .nav-links a { position: relative; font-size: 13px; font-weight: 400; letter-spacing: .03em; color: var(--at-ink); transition: color .3s; }
.t-at .nav-links a::after { content: ''; position: absolute; left: 0; bottom: -5px; width: 0; height: 1.500px; background: var(--at-accent-2); transition: width .3s; }
.t-at .nav-links a:hover { color: var(--lume-primary-text); }
.t-at .nav-links a:hover::after { width: 100%; }
.t-at .nav-cta { display: none; min-height: 0; padding: 11px 24px; font-size: 11.500px; box-shadow: none; }
.t-at .burger { position: relative; width: 30px; height: 24px; flex-shrink: 0; background: none; border: 0; cursor: pointer; color: var(--at-ink); }
.t-at .burger span { position: absolute; left: 0; width: 100%; height: 1.500px; background: currentColor; border-radius: 2px; }
.t-at .burger span:nth-child(1) { top: 4px; } .t-at .burger span:nth-child(2) { top: 11px; } .t-at .burger span:nth-child(3) { top: 18px; }
@media (min-width: 1024px) {
  .t-at .nav-links { display: flex; } .t-at .nav-cta { display: inline-flex; } .t-at .burger { display: none; }
}
/* capa: o topo fica por cima da foto até rolar */
.t-at.v-capa .nav:not(.is-scrolled) .mono, .t-at.v-capa .nav:not(.is-scrolled) .brand-name, .t-at.v-capa .nav:not(.is-scrolled) .nav-links a, .t-at.v-capa .nav:not(.is-scrolled) .burger { color: #fff; }

.t-at .sheet { position: fixed; inset: 0; z-index: 60; background: var(--at-bg); display: flex; flex-direction: column; padding: 0 24px 32px; animation: t-at-fade .3s ease; }
@keyframes t-at-fade { from { opacity: 0; } to { opacity: 1; } }
.t-at .sheet-top { display: flex; align-items: center; justify-content: space-between; height: 72px; }
.t-at .sheet-close { width: 44px; height: 44px; margin-right: -10px; display: grid; place-items: center; background: none; border: 0; color: var(--at-ink); cursor: pointer; }
.t-at .sheet-close svg { width: 24px; height: 24px; }
.t-at .sheet nav { flex: 1; display: flex; flex-direction: column; justify-content: center; text-align: center; gap: 4px; }
.t-at .sheet nav a { font-family: var(--lume-font-title); font-size: calc(30px * var(--at-ts)); padding: 10px 0; color: var(--at-ink); }
.t-at .sheet .btn { width: 100%; }

/* ── Capa ── */
.t-at .hero { position: relative; overflow: hidden; padding: 112px 0 64px; background: linear-gradient(180deg, var(--at-hero-top) 0%, var(--at-bg) 62%); }
.t-at .hero::after { content: ''; position: absolute; left: 50%; bottom: -90px; width: 520px; height: 520px; transform: translateX(-50%); background: radial-gradient(circle, var(--at-chip) 0%, transparent 70%); pointer-events: none; }
.t-at .hero-grid { position: relative; z-index: 1; display: grid; gap: 44px; align-items: center; }
.t-at .hero-copy { order: 2; text-align: center; }
.t-at .hero-copy .kicker { flex-direction: column; gap: 14px; justify-content: center; text-align: center; }
.t-at .hero-copy .kicker::before { flex: 0 0 1px; width: 30px; }
.t-at .hero h1 { font-size: calc(clamp(36px, 9.800vw, 60px) * var(--at-ts)); line-height: 1.12; }
.t-at .hero h1 em { font-style: var(--at-em-style); color: var(--lume-primary-text); }
.t-at .hero .lead { margin: 20px auto 0; max-width: 470px; color: var(--at-body); font-size: 16.500px; line-height: 1.85; }
.t-at .hero-actions { margin-top: 30px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.t-at .hero-actions .btn { width: min(100%, 320px); }
.t-at .hero-art { order: 1; position: relative; width: min(100%, 330px); margin: 0 auto; }
.t-at .hero-photo { aspect-ratio: 3 / 4; border-radius: var(--at-r-img); overflow: hidden; background: var(--at-bg2); box-shadow: 0 24px 60px var(--at-shadow); }
.t-at .hero-photo img { width: 100%; height: 100%; object-fit: cover; object-position: center top; }
.t-at .hero-badge { position: absolute; left: -14px; bottom: 24px; z-index: 2; max-width: 86%; display: flex; flex-direction: column; gap: 5px; padding: 12px 17px; border-radius: 12px; background: var(--at-card); box-shadow: 0 10px 30px rgba(0,0,0,.12); text-align: left; }
.t-at .hero-badge .stars { display: inline-flex; gap: 2px; color: var(--lume-primary-text); }
.t-at .hero-badge .stars svg { width: 13px; height: 13px; }
.t-at .hero-badge span { font-size: 11.500px; font-weight: 400; line-height: 1.35; color: var(--at-body); }
.t-at .hero-badge b { font-weight: 600; color: var(--at-ink); }
.t-at .hero-foot { display: none; }
@media (min-width: 900px) {
  .t-at .hero { display: flex; align-items: center; min-height: min(100vh, 860px); padding: 150px 0 110px; }
  .t-at .hero-grid { grid-template-columns: 1.050fr .950fr; gap: 60px; }
  .t-at .hero-copy { order: 1; text-align: left; }
  .t-at .hero-copy .kicker { flex-direction: row; gap: 12px; justify-content: flex-start; text-align: left; }
  .t-at .hero-copy .kicker::before { flex: 0 0 26px; width: auto; }
  .t-at .hero .lead { margin-left: 0; }
  .t-at .hero-actions { flex-direction: row; flex-wrap: wrap; align-items: stretch; }
  .t-at .hero-actions .btn { width: auto; }
  .t-at .hero-art { order: 2; width: min(100%, 410px); }
  .t-at .hero-badge { left: -26px; }
}

/* capa: foto de fora a fora */
.t-at.v-capa .hero { display: block; min-height: 0; padding: 0; background: var(--at-hero-deep); }
.t-at.v-capa .hero::after { display: none; }
.t-at.v-capa .hero-bg { position: absolute; inset: 0 0 auto 0; height: min(76vh, 620px); }
.t-at.v-capa .hero-bg img { width: 100%; height: 100%; object-fit: cover; object-position: center 18%; }
.t-at.v-capa .hero-bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,.4) 0%, rgba(0,0,0,0) 24%, var(--at-hero-deep-0) 48%, var(--at-hero-deep) 97%); }
.t-at.v-capa .hero-grid { display: block; padding-top: calc(min(76vh, 620px) - 168px); padding-bottom: 44px; }
.t-at.v-capa .hero-copy { text-align: left; max-width: 620px; }
.t-at.v-capa .hero-copy .kicker { flex-direction: row; gap: 12px; justify-content: flex-start; text-align: left; color: rgba(255,255,255,.86); }
.t-at.v-capa .hero-copy .kicker::before { flex: 0 0 26px; width: auto; background: rgba(255,255,255,.7); }
.t-at.v-capa .hero h1 { color: #fff; font-size: calc(clamp(42px, 11.600vw, 84px) * var(--at-ts)); line-height: 1.03; }
.t-at.v-capa .hero h1 em { color: var(--at-on-photo); }
.t-at.v-capa .hero .lead { margin-left: 0; color: rgba(255,255,255,.8); }
.t-at.v-capa .hero-actions { align-items: stretch; }
.t-at.v-capa .hero-actions .btn { width: 100%; }
.t-at.v-capa .hero .btn-primary, .t-at.v-capa .nav:not(.is-scrolled) .nav-cta, .t-at .cta-band .btn-primary { background: var(--at-deep-btn); color: var(--at-deep-btn-ink); box-shadow: 0 6px 24px rgba(0,0,0,.28); }
.t-at.v-capa .hero .btn-ghost { color: #fff; border-color: rgba(255,255,255,.4); }
.t-at.v-capa .hero .btn-ghost:hover { background: rgba(255,255,255,.1); }
.t-at.v-capa .hero-foot { display: flex; flex-wrap: wrap; gap: 8px 28px; margin-top: 38px; padding-top: 18px; border-top: 1px solid rgba(255,255,255,.2); font-size: 10.500px; font-weight: 500; letter-spacing: .24em; text-transform: uppercase; color: rgba(255,255,255,.7); }
@media (min-width: 700px) { .t-at.v-capa .hero-actions { flex-direction: row; } .t-at.v-capa .hero-actions .btn { width: auto; } }
/* capa ainda sem foto: vira capa só de texto, sem o vão onde a foto entraria */
.t-at.v-capa .hero.bare .hero-grid { padding-top: 138px; }
@media (min-width: 960px) {
  /* no computador a foto ocupa a metade direita e some no fundo: retrato de celular não precisa ser cortado em paisagem */
  .t-at.v-capa .hero { display: flex; align-items: center; min-height: min(100vh, 820px); }
  .t-at.v-capa .hero-bg { inset: 0 0 0 auto; width: 58%; height: auto; }
  /* a foto some para a esquerda por máscara (sem emenda visível na borda) */
  .t-at.v-capa .hero-bg img { object-position: center 22%; -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 48%); mask-image: linear-gradient(90deg, transparent 0%, #000 48%); }
  .t-at.v-capa .hero-bg::after { background: linear-gradient(180deg, rgba(0,0,0,.36) 0%, rgba(0,0,0,0) 22%, var(--at-hero-deep-0) 72%, var(--at-hero-deep) 100%); }
  .t-at.v-capa .hero-grid { width: 100%; padding-top: 150px; padding-bottom: 84px; }
  .t-at.v-capa .hero-copy { max-width: 560px; }
  .t-at.v-capa .hero.bare { min-height: 0; }
  .t-at.v-capa .hero.bare .hero-grid { padding-top: 190px; padding-bottom: 110px; }
  .t-at.v-capa .hero.bare .hero-copy { max-width: 760px; }
}

/* arco: foto em arco com moldura de fio */
.t-at.v-arco .hero-copy { order: 1; }
.t-at.v-arco .hero-art { order: 2; width: min(76%, 290px); margin-top: 6px; }
.t-at.v-arco .hero-art::before { content: ''; position: absolute; inset: -10px; border: 1.500px solid var(--at-line); border-radius: 999px 999px calc(var(--at-r-img) + 8px) calc(var(--at-r-img) + 8px); pointer-events: none; }
.t-at.v-arco .hero-photo { aspect-ratio: 4 / 5.200; border-radius: 999px 999px var(--at-r-img) var(--at-r-img); }
.t-at.v-arco .hero-badge { left: 50%; bottom: -20px; transform: translateX(-50%); flex-direction: row; align-items: center; gap: 9px; max-width: none; white-space: nowrap; border-radius: 999px; padding: 10px 18px; }
@media (min-width: 900px) {
  .t-at.v-arco .hero-grid { grid-template-columns: 1.100fr .900fr; }
  .t-at.v-arco .hero-art { width: min(100%, 380px); }
}

/* revista: título enorme, foto deslocada */
.t-at.v-revista .hero { background: var(--at-bg); padding: 116px 0 60px; }
.t-at.v-revista .hero::after { display: none; }
.t-at.v-revista .hero-grid { gap: 34px; }
.t-at.v-revista .hero-copy { order: 1; text-align: left; }
.t-at.v-revista .hero-copy .kicker { flex-direction: row; gap: 12px; justify-content: flex-start; text-align: left; }
.t-at.v-revista .hero-copy .kicker::before { flex: 0 0 26px; width: auto; }
.t-at.v-revista .hero .btn-ghost { min-height: 0; padding: 6px 0; border: 0; border-bottom: 1px solid currentColor; border-radius: 0; color: var(--at-ink); letter-spacing: .16em; }
.t-at.v-revista .hero .btn-ghost::after { content: '→'; font-size: 15px; letter-spacing: 0; transition: transform .3s; }
.t-at.v-revista .hero .btn-ghost:hover { background: none; transform: none; }
.t-at.v-revista .hero .btn-ghost:hover::after { transform: translateX(4px); }
.t-at.v-revista .hero h1 { font-size: calc(clamp(46px, 13.600vw, 108px) * var(--at-ts)); line-height: .98; letter-spacing: -.012em; }
.t-at.v-revista .hero .lead { margin-left: 0; max-width: 420px; }
.t-at.v-revista .hero-actions { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 14px 22px; }
.t-at.v-revista .hero-actions .btn { width: auto; }
.t-at.v-revista .hero-art { order: 2; width: auto; margin: 0 -24px 0 0; padding-left: 17%; }
.t-at .hero-label { display: none; }
.t-at.v-revista .hero-label { display: block; position: absolute; left: 0; top: 2px; writing-mode: vertical-rl; transform: rotate(180deg); font-size: 10px; font-weight: 500; letter-spacing: .32em; text-transform: uppercase; color: var(--at-muted); white-space: nowrap; max-height: 100%; overflow: hidden; text-overflow: ellipsis; }
.t-at.v-revista .hero-photo { aspect-ratio: 4 / 5; border-radius: var(--at-r-img) 0 0 var(--at-r-img); box-shadow: none; }
.t-at.v-revista .hero-badge { left: calc(17% - 16px); bottom: 26px; }
@media (min-width: 900px) {
  .t-at.v-revista .hero { padding: 170px 0 96px; min-height: 0; display: block; }
  .t-at.v-revista .hero .wrap { max-width: 1320px; }
  .t-at.v-revista .hero-grid { grid-template-columns: 1.080fr .920fr; gap: 48px; align-items: end; }
  .t-at.v-revista .hero-art { width: 100%; margin: 0; padding-left: 44px; }
  .t-at.v-revista .hero-photo { border-radius: var(--at-r-img); box-shadow: 0 24px 60px var(--at-shadow); }
  .t-at.v-revista .hero-badge { left: 22px; }
}

/* ── Números ── */
.t-at .stats { background: var(--at-bg2); padding: 46px 0; border-top: 1px solid var(--at-line-soft); border-bottom: 1px solid var(--at-line-soft); }
.t-at .stats-grid { display: grid; gap: 26px; margin: 0; text-align: center; }
.t-at .stats dt { font-family: var(--lume-font-title); font-weight: var(--at-w-small); font-size: calc(clamp(32px, 3.800vw, 46px) * var(--at-ts)); line-height: 1.2; color: var(--lume-primary-text); }
.t-at .stats dd { margin: 4px 0 0; font-size: 13.500px; letter-spacing: .03em; color: var(--at-body); }
@media (min-width: 620px) { .t-at .stats-grid { grid-template-columns: repeat(3, 1fr); gap: 20px; } }
.t-at.v-capa .stats-grid, .t-at.v-revista .stats-grid { text-align: left; }
@media (min-width: 620px) { .t-at.v-capa .stats-grid > div + div, .t-at.v-revista .stats-grid > div + div { padding-left: 28px; border-left: 1px solid var(--at-line); } }

/* ── Serviços: cartões ── */
.t-at .svc-grid { display: grid; gap: 14px; }
@media (min-width: 700px) { .t-at .svc-grid { grid-template-columns: repeat(2, 1fr); gap: 22px; } }
@media (min-width: 1024px) { .t-at .svc-grid.n3 { grid-template-columns: repeat(3, 1fr); } }
.t-at .svc { height: 100%; display: flex; flex-direction: column; padding: 28px 26px 22px; background: var(--at-card); border: 1px solid var(--at-line-soft); border-radius: var(--at-r-card); box-shadow: 0 2px 16px var(--at-shadow-soft); transition: transform .45s cubic-bezier(.25,.46,.45,.94), box-shadow .45s, border-color .45s; }
.t-at .svc:hover { transform: translateY(-6px); border-color: var(--at-line); box-shadow: 0 16px 48px var(--at-shadow-lift); }
.t-at .svc-head { display: grid; grid-template-columns: auto 1fr; grid-template-areas: "ico pill" "name name"; align-items: center; row-gap: 20px; }
.t-at .svc.has-img .svc-head { grid-template-columns: 1fr auto; grid-template-areas: "name pill"; column-gap: 14px; }
.t-at .svc-ico { grid-area: ico; width: 54px; height: 54px; border-radius: 50%; background: var(--at-chip); color: var(--at-accent-2); display: grid; place-items: center; }
.t-at .svc-ico svg { width: 26px; height: 26px; }
.t-at .svc-pill { grid-area: pill; justify-self: end; padding: 6px 13px; border-radius: 999px; background: var(--at-chip); color: var(--lume-primary-text); font-size: 13px; font-weight: 600; white-space: nowrap; }
.t-at .svc h3 { grid-area: name; font-size: calc(22px * var(--at-ts)); }
.t-at .svc .plus { display: none; }
.t-at .svc-img { margin: -28px -26px 22px; aspect-ratio: 4 / 3; overflow: hidden; border-radius: var(--at-r-card) var(--at-r-card) 0 0; }
.t-at .svc-img img { width: 100%; height: 100%; object-fit: cover; }
.t-at .svc-body { flex: 1; display: grid; grid-template-rows: 1fr; }
.t-at .svc-body-in { min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
.t-at .svc-desc { flex: 1; margin-top: 10px; color: var(--at-body); font-size: 14.500px; line-height: 1.75; }
.t-at .svc-foot { margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--at-line-soft); display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.t-at .dur { font-size: 10.500px; font-weight: 500; letter-spacing: .18em; text-transform: uppercase; color: var(--at-muted); }
/* Muitos serviços no celular: cada cartão vira uma linha que abre ao toque. */
@media (max-width: 699px) {
  .t-at .svc.acc { padding: 0; }
  .t-at .svc.acc:hover { transform: none; }
  .t-at .svc.acc .svc-img { display: none; }
  .t-at .svc.acc .svc-head { grid-template-columns: auto 1fr auto; grid-template-areas: "ico name plus" "ico pill plus"; column-gap: 16px; row-gap: 1px; padding: 18px 20px; cursor: pointer; }
  .t-at .svc.acc.has-img .svc-head { grid-template-columns: 1fr auto; grid-template-areas: "name plus" "pill plus"; }
  .t-at .svc.acc .svc-ico { width: 48px; height: 48px; }
  .t-at .svc.acc .svc-ico svg { width: 23px; height: 23px; }
  .t-at .svc.acc h3 { font-size: calc(19px * var(--at-ts)); line-height: 1.25; }
  .t-at .svc.acc .svc-pill { justify-self: start; padding: 0; background: none; font-size: 13px; }
  .t-at .svc.acc .plus { display: block; grid-area: plus; }
  .t-at .svc.acc .svc-body { grid-template-rows: 0fr; transition: grid-template-rows .45s cubic-bezier(.25,.46,.45,.94); }
  .t-at .svc.acc.is-open .svc-body { grid-template-rows: 1fr; }
  .t-at .svc.acc .svc-body-in { padding: 0 20px; }
  .t-at .svc.acc .svc-desc { margin-top: 0; }
  .t-at .svc.acc .svc-foot { margin: 18px 0 18px; }
  .t-at .svc.acc.is-open { border-color: var(--at-line); box-shadow: 0 12px 34px var(--at-shadow-lift); }
  .t-at .svc.acc.is-open .plus::after { transform: scaleY(0); }
}

/* ── Serviços: cardápio (capa e revista) ── */
.t-at .menu { border-top: 1px solid var(--at-line); }
.t-at .menu-row { width: 100%; display: grid; grid-template-columns: 1fr auto; gap: 8px 20px; align-items: baseline; padding: 26px 0; background: none; border: 0; border-bottom: 1px solid var(--at-line); color: inherit; text-align: left; cursor: pointer; }
.t-at .menu-row h3 { font-size: calc(24px * var(--at-ts)); font-weight: var(--at-w-big); transition: color .3s; }
.t-at .menu-row:hover h3 { color: var(--lume-primary-text); }
.t-at .menu-price { font-family: var(--lume-font-title); font-size: calc(22px * var(--at-ts)); font-weight: var(--at-w-big); color: var(--lume-primary-text); white-space: nowrap; }
.t-at .menu-desc { grid-column: 1 / -1; max-width: 58ch; color: var(--at-body); font-size: 14.500px; line-height: 1.75; }
.t-at .menu-meta { grid-column: 1 / -1; margin-top: 4px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
@media (min-width: 900px) { .t-at.v-revista .menu { display: grid; grid-template-columns: 1fr 1fr; column-gap: 72px; } }
/* capa no computador: título parado à esquerda, lista à direita */
@media (min-width: 1000px) {
  .t-at.v-capa .split { display: grid; grid-template-columns: minmax(0, .800fr) minmax(0, 1.450fr); gap: 80px; align-items: start; }
  .t-at.v-capa .split .head { position: sticky; top: 108px; margin-bottom: 0; }
}

/* ── Galeria: mosaico ── */
.t-at .mosaic { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
.t-at .mosaic figure { position: relative; margin: 0; overflow: hidden; aspect-ratio: 1 / 1; border-radius: var(--at-r-img); background: var(--at-bg2); }
.t-at .mosaic figure.feature { grid-column: span 2; aspect-ratio: 4 / 4.600; }
.t-at .mosaic figure.wide { grid-column: span 2; aspect-ratio: 2 / 1; }
.t-at .mosaic img, .t-at .strip img { width: 100%; height: 100%; object-fit: cover; transition: transform .8s cubic-bezier(.25,.46,.45,.94); }
.t-at .mosaic figure:hover img, .t-at .strip figure:hover img { transform: scale(1.045); }
.t-at figcaption { position: absolute; inset: auto 0 0 0; padding: 26px 14px 12px; font-size: 12px; font-weight: 400; color: #fff; background: linear-gradient(to top, rgba(0,0,0,.55), transparent); }
@media (min-width: 900px) {
  .t-at .mosaic { grid-template-columns: repeat(4, 1fr); gap: 18px; }
  .t-at .mosaic figure.feature { grid-row: span 2; aspect-ratio: auto; }
  .t-at .mosaic figure.wide { grid-column: span 1; aspect-ratio: 1 / 1; }
}
/* ── Galeria: tira que desliza (capa e revista) ── */
.t-at .strip { display: flex; gap: 14px; margin: 0 -24px; padding: 0 24px 6px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
.t-at .strip::-webkit-scrollbar { display: none; }
.t-at .strip figure { position: relative; flex: 0 0 72%; margin: 0; aspect-ratio: 3 / 4; overflow: hidden; border-radius: var(--at-r-img); background: var(--at-bg2); scroll-snap-align: center; }
@media (min-width: 900px) {
  .t-at .strip { display: grid; grid-template-columns: repeat(var(--cols, 3), 1fr); gap: 22px; margin: 0; padding: 0 0 52px; overflow: visible; }
  .t-at .strip figure { flex: none; }
  .t-at .strip figure:nth-child(even) { transform: translateY(52px); }
  .t-at .strip.few { max-width: 760px; }
  /* quatro ou cinco por linha: a tira passa da largura do texto */
  .t-at .strip.wide { margin-inline: min(0px, calc((1140px - 100vw) / 2 + 40px)); gap: 18px; }
}

/* ── Antes e depois ── */
.t-at .ba-row { display: flex; gap: 16px; margin: 0 -24px; padding: 4px 24px 14px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
.t-at .ba-row::-webkit-scrollbar { display: none; }
.t-at .ba { flex: 0 0 86%; scroll-snap-align: center; overflow: hidden; background: var(--at-card); border: 1px solid var(--at-line-soft); border-radius: var(--at-r-card); box-shadow: 0 2px 16px var(--at-shadow-soft); }
.t-at .ba:only-child { flex-basis: 100%; }
.t-at .ba-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; }
.t-at .ba-pair > div { position: relative; aspect-ratio: 4 / 5; }
.t-at .ba-pair img { width: 100%; height: 100%; object-fit: cover; }
.t-at .ba-pair span { position: absolute; left: 10px; top: 10px; padding: 5px 11px; border-radius: 999px; background: rgba(255,255,255,.92); color: #2c2a29; font-size: 9.500px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; }
.t-at .ba-body { padding: 18px 22px 22px; }
.t-at .ba-body h3 { font-size: calc(20px * var(--at-ts)); }
.t-at .ba-body p { margin-top: 6px; color: var(--at-body); font-size: 14px; }
@media (min-width: 900px) { .t-at .ba-row { display: grid; grid-template-columns: repeat(2, 1fr); gap: 26px; margin: 0; padding: 0; overflow: visible; } }

/* ── Depoimentos: cartões ── */
.t-at .testi-row { display: flex; gap: 16px; margin: 0 -24px; padding: 4px 24px 16px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
.t-at .testi-row::-webkit-scrollbar { display: none; }
.t-at .testi { flex: 0 0 84%; scroll-snap-align: center; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 34px 26px 30px; background: var(--at-card); border: 1px solid var(--at-line-soft); border-radius: var(--at-r-card); box-shadow: 0 2px 16px var(--at-shadow-soft); }
.t-at .testi:only-child { flex-basis: 100%; }
.t-at .testi .q { height: 24px; font-family: var(--lume-font-title); font-size: 60px; line-height: .78; color: var(--at-accent-2); }
.t-at .testi p { flex: 1; margin-top: 16px; color: var(--at-ink); font-family: var(--at-sign-font); font-style: var(--at-em-style); font-weight: 400; font-size: calc(17.500px * var(--at-sign-scale)); line-height: 1.55; }
.t-at .testi .stars { margin-top: 16px; display: inline-flex; gap: 3px; color: var(--lume-primary-text); }
.t-at .testi .stars svg { width: 15px; height: 15px; }
.t-at .who { margin-top: 18px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.t-at .who img, .t-at .avatar { width: 52px; height: 52px; border-radius: 50%; object-fit: cover; }
.t-at .avatar { display: grid; place-items: center; background: var(--at-grad); color: var(--lume-on-primary); font-family: var(--lume-font-title); font-size: 19px; font-weight: var(--at-w-small); }
.t-at .who b { font-family: var(--lume-font-title); font-size: calc(17.500px * var(--at-ts)); font-weight: var(--at-w-small); }
@media (min-width: 900px) { .t-at .testi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 26px; max-width: 1040px; margin: 0 auto; padding: 0; overflow: visible; } .t-at .testi-row.n1 { max-width: 560px; } .t-at .testi-row.n2 { max-width: 760px; } }
/* ── Depoimentos: frases grandes (capa e revista) ── */
.t-at .quotes { border-top: 1px solid var(--at-line); }
.t-at .quote { margin: 0; padding: 34px 0; border-bottom: 1px solid var(--at-line); display: grid; gap: 18px; }
.t-at .quote p { font-family: var(--lume-font-title); font-weight: var(--lume-font-title-weight); font-size: calc(clamp(22px, 3.200vw, 34px) * var(--at-ts)); line-height: 1.32; color: var(--at-ink); }
.t-at .quote footer { display: flex; align-items: center; gap: 14px; font-size: 10.500px; font-weight: 500; letter-spacing: .24em; text-transform: uppercase; color: var(--at-muted); }
.t-at .quote .stars { display: inline-flex; gap: 2px; color: var(--lume-primary-text); }
.t-at .quote .stars svg { width: 12px; height: 12px; }
@media (min-width: 900px) { .t-at .quote { grid-template-columns: 1fr 220px; align-items: end; gap: 48px; padding: 44px 0; } .t-at .quote footer { justify-content: flex-end; } }

/* ── Sobre ── */
.t-at .about-grid { display: grid; gap: 60px; align-items: center; }
@media (min-width: 900px) { .t-at .about-grid { grid-template-columns: 1fr 1fr; gap: 76px; } }
.t-at .about-grid.solo { grid-template-columns: 1fr; max-width: 760px; }
.t-at .hero-grid.solo { grid-template-columns: 1fr !important; }
.t-at.v-retrato .hero-grid.solo .hero-copy, .t-at.v-arco .hero-grid.solo .hero-copy { text-align: center; max-width: 720px; margin: 0 auto; }
.t-at.v-retrato .hero-grid.solo .kicker, .t-at.v-arco .hero-grid.solo .kicker { flex-direction: column; gap: 14px; justify-content: center; text-align: center; }
.t-at.v-retrato .hero-grid.solo .kicker::before, .t-at.v-arco .hero-grid.solo .kicker::before { flex: 0 0 1px; width: 30px; }
.t-at.v-retrato .hero-grid.solo .lead, .t-at.v-arco .hero-grid.solo .lead { margin-left: auto; margin-right: auto; }
.t-at.v-retrato .hero-grid.solo .hero-actions, .t-at.v-arco .hero-grid.solo .hero-actions { justify-content: center; }
.t-at .collage { position: relative; width: min(100%, 400px); margin: 0 auto; }
.t-at .collage.has-sub { padding-bottom: 30px; }
.t-at .collage-main { position: relative; width: 78%; }
.t-at .collage:not(.has-sub) .collage-main { margin: 0 auto; }
.t-at .collage-main::before { content: ''; position: absolute; inset: -10px; z-index: 2; border: 1.500px solid var(--at-line); border-radius: 999px 999px 24px 24px; pointer-events: none; }
.t-at .collage-main > div { aspect-ratio: 4 / 5; overflow: hidden; border-radius: 999px 999px 16px 16px; background: var(--at-bg); }
.t-at .collage-sub { position: absolute; right: 0; bottom: 0; z-index: 3; width: 46%; aspect-ratio: 3 / 4; overflow: hidden; border-radius: 14px; border: 5px solid var(--sec-bg); box-shadow: 0 16px 40px rgba(0,0,0,.14); }
.t-at .collage img, .t-at .about-photo img { width: 100%; height: 100%; object-fit: cover; }
.t-at .about-photo { position: relative; aspect-ratio: 4 / 5; overflow: hidden; border-radius: var(--at-r-img); background: var(--at-bg2); box-shadow: 0 24px 60px var(--at-shadow); }
.t-at .about-cap { margin-top: 14px; font-size: 10.500px; font-weight: 500; letter-spacing: .24em; text-transform: uppercase; color: var(--at-muted); }
.t-at .about-text .h2 { font-size: calc(clamp(30px, 4vw, 44px) * var(--at-ts)); line-height: 1.2; }
.t-at .about-text .prose { margin-top: 22px; }
.t-at .about-text .prose p { margin-bottom: 18px; color: var(--at-body); font-size: 15.500px; line-height: 1.9; }
.t-at .sign { margin: 6px 0 28px; font-family: var(--at-sign-font); font-style: var(--at-em-style); font-weight: 400; font-size: calc(25px * var(--at-sign-scale)); line-height: 1.2; color: var(--lume-primary-text); }

/* ── Dúvidas ── */
.t-at .faq { max-width: 780px; margin: 0 auto; }
.t-at .faq details { margin-bottom: 12px; background: var(--at-card); border: 1px solid var(--at-line-soft); border-radius: 14px; box-shadow: 0 2px 14px var(--at-shadow-soft); transition: border-color .4s, box-shadow .4s; }
.t-at .faq details[open] { border-color: var(--at-line); box-shadow: 0 12px 34px var(--at-shadow-lift); }
.t-at .faq summary { list-style: none; display: flex; align-items: center; gap: 16px; padding: 22px 24px; cursor: pointer; font-family: var(--lume-font-title); font-size: calc(18.500px * var(--at-ts)); font-weight: var(--at-w-small); line-height: 1.3; color: var(--at-ink); }
.t-at .faq summary::-webkit-details-marker { display: none; }
.t-at .plus { position: relative; flex: 0 0 20px; width: 20px; height: 20px; margin-left: auto; }
.t-at .plus::before, .t-at .plus::after { content: ''; position: absolute; background: var(--at-accent-2); border-radius: 2px; }
.t-at .plus::before { top: 9px; left: 1px; right: 1px; height: 1.500px; }
.t-at .plus::after { left: 9px; top: 1px; bottom: 1px; width: 1.500px; transition: transform .4s; }
.t-at .faq details[open] .plus::after { transform: scaleY(0); }
.t-at .faq .answer { padding: 0 24px 24px; color: var(--at-body); font-size: 15px; line-height: 1.85; }
.t-at.v-capa .faq, .t-at.v-revista .faq { margin: 0; max-width: none; border-top: 1px solid var(--at-line); }
@media (min-width: 900px) { .t-at.v-revista .faq { display: grid; grid-template-columns: 1fr 1fr; column-gap: 72px; align-items: start; border-top: 0; } .t-at.v-revista .faq details { border-top: 1px solid var(--at-line); border-bottom: 0; } }
.t-at.v-capa .faq details, .t-at.v-revista .faq details { margin: 0; background: none; border: 0; border-bottom: 1px solid var(--at-line); border-radius: 0; box-shadow: none; }
.t-at.v-capa .faq summary, .t-at.v-revista .faq summary { padding: 26px 0; font-size: calc(22px * var(--at-ts)); font-weight: var(--at-w-big); }
.t-at.v-capa .faq .answer, .t-at.v-revista .faq .answer { padding: 0 0 26px; max-width: 60ch; }

/* ── Onde estou ── */
.t-at .loc-grid { display: grid; gap: 40px; }
@media (min-width: 900px) { .t-at .loc-grid { grid-template-columns: 1fr 1fr; gap: 72px; align-items: center; } }
.t-at .rows { margin: 28px 0 0; display: grid; gap: 18px; }
.t-at .row { display: flex; align-items: flex-start; gap: 14px; color: var(--at-body); font-size: 15.500px; line-height: 1.6; }
.t-at .row svg { flex: 0 0 19px; height: 19px; margin-top: 3px; color: var(--lume-primary-text); }
.t-at .loc-card { padding: 38px 28px; text-align: center; background: var(--at-card); border: 1px solid var(--at-line-soft); border-radius: var(--at-r-card); box-shadow: 0 4px 24px var(--at-shadow-soft); }
.t-at .loc-card h3 { font-size: calc(25px * var(--at-ts)); }
.t-at .loc-card p { margin: 8px auto 26px; max-width: 320px; color: var(--at-body); font-size: 14.500px; }
.t-at .loc-card .btn { width: 100%; }
.t-at .loc-card .btn + .btn { margin-top: 12px; }

/* ── Contato: cartão na cor da marca ── */
.t-at .cta-card { position: relative; overflow: hidden; padding: 68px 28px; text-align: center; border-radius: calc(var(--at-r-card) + 8px); background: var(--at-grad); color: var(--lume-on-primary); }
.t-at .cta-card::before { content: ''; position: absolute; top: -42%; right: -14%; width: 380px; height: 380px; border-radius: 50%; background: var(--lume-on-primary-veil); }
.t-at .cta-card > * { position: relative; }
.t-at .cta-card .kicker { color: var(--lume-on-primary-soft); }
.t-at .cta-card .kicker::before { display: none; }
.t-at .cta-card .h2, .t-at.v-retrato .cta-card .h2 { font-size: calc(clamp(30px, 4.400vw, 44px) * var(--at-ts)); color: inherit; }
.t-at .cta-card .h2 em, .t-at.v-retrato .cta-card .h2 em { color: inherit; font-style: var(--at-em-style); }
.t-at .cta-card p { margin: 14px auto 0; max-width: 460px; color: var(--lume-on-primary-soft); }
.t-at .btn-light { margin-top: 30px; border-radius: 999px; background: var(--lume-on-primary); color: var(--at-on-light-btn); letter-spacing: .08em; box-shadow: 0 8px 28px rgba(0,0,0,.14); }
.t-at .btn-light:hover { transform: translateY(-3px); box-shadow: 0 14px 36px rgba(0,0,0,.2); }
/* ── Contato: faixa escura com título enorme (capa e revista) ── */
.t-at .cta-band { padding: 92px 0; background: var(--at-deep); color: var(--at-deep-ink); }
.t-at .cta-band .kicker { color: var(--at-on-photo); }
.t-at .cta-band .kicker::before { background: var(--at-on-photo); }
.t-at .cta-band .h2, .t-at.v-capa .cta-band .h2, .t-at.v-revista .cta-band .h2 { font-size: calc(clamp(42px, 10vw, 100px) * var(--at-ts)); line-height: 1; color: inherit; }
.t-at .cta-band .h2 em { font-style: var(--at-em-style); color: var(--at-on-photo); }
.t-at .cta-band-foot { margin-top: 38px; padding-top: 26px; border-top: 1px solid rgba(255,255,255,.16); display: grid; gap: 24px; }
.t-at .cta-band p { max-width: 440px; opacity: .78; }
@media (min-width: 900px) { .t-at .cta-band { padding: 128px 0; } .t-at .cta-band-foot { grid-template-columns: 1fr auto; align-items: center; } }

/* ── Rodapé ── */
.t-at .foot { padding: 58px 0 28px; text-align: center; background: var(--at-bg2); border-top: 1px solid var(--at-line-soft); }
.t-at .foot .mono { font-size: 32px; letter-spacing: .12em; }
.t-at .foot-brand { margin-top: 12px; font-size: 12px; letter-spacing: .18em; text-transform: uppercase; color: var(--at-body); }
.t-at .foot-social { margin-top: 22px; display: flex; flex-wrap: wrap; justify-content: center; gap: 10px 22px; }
.t-at .foot-social a { display: inline-flex; align-items: center; gap: 8px; font-size: 13.500px; font-weight: 400; color: var(--at-body); transition: color .3s; }
.t-at .foot-social a:hover { color: var(--lume-primary-text); }
.t-at .foot-social svg { width: 18px; height: 18px; }
.t-at .foot-city { margin-top: 16px; font-size: 12.500px; color: var(--at-body); }
.t-at .foot-copy { margin-top: 18px; font-size: 11px; color: var(--at-muted); }

/* ── Botão flutuante ── */
.t-at .fab { position: fixed; right: 18px; bottom: 18px; z-index: 45; display: inline-flex; align-items: center; gap: 9px; padding: 15px 22px; border: 0; border-radius: 999px; background: var(--lume-primary); color: var(--lume-on-primary); font-size: 11.500px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; cursor: pointer; box-shadow: 0 10px 30px var(--at-shadow-btn); }
.t-at .fab svg { width: 17px; height: 17px; }
`;

// ============================================================================
// Componente
// ============================================================================

function Atelie({ variant, config, services, sections, onBook, preview }: TemplateProps & { variant: AtelieVariant }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { identity, content } = config;
  const nav = buildNav(sections);
  const wa = whatsappHref(config);
  const ig = instagramHref(config);
  const maps = mapsHref(config);
  const brandName = identity.studioName || identity.professionalName || 'Meu estúdio';
  const mono = monogram(brandName);
  const heroImage = content.hero.imageUrl || identity.photoUrl;
  // Sem foto própria no "sobre", usa uma da galeria (a segunda, para não
  // repetir a que abre a galeria) em vez de deixar um quadro vazio no ar.
  const galleryUrls = content.gallery.items.map((g) => g.url).filter(Boolean);
  const aboutImage = content.about.imageUrl || identity.photoUrl || galleryUrls[1] || galleryUrls[0] || '';
  const flat = variant === 'capa' || variant === 'revista';

  // O topo fica transparente sobre a capa e ganha fundo ao rolar. Dentro do
  // editor a página mora num iframe, então a janela é a do documento da raiz.
  useEffect(() => {
    const win = rootRef.current?.ownerDocument.defaultView;
    if (!win) return;
    const on = () => setScrolled(win.scrollY > 24);
    on();
    win.addEventListener('scroll', on, { passive: true });
    return () => win.removeEventListener('scroll', on);
  }, []);

  // Selo da capa: o primeiro número da página (ex.: "5.0 · na avaliação").
  // Se houver uma nota ("5.0"), é ela que vai no selo, com as estrelas.
  const isRating = (v: string) => /^[45][.,]\d$/.test(v.trim());
  // Só vale quando a seção de números está ligada: desligada, os itens ainda
  // são os de exemplo do nicho, e nota inventada não vai para a página de ninguém.
  const withText = sections.includes('stats') ? content.stats.items.filter((s) => s.value && s.label) : [];
  const badge = withText.find((s) => isRating(s.value)) ?? withText[0];
  const badgeIsRating = !!badge && isRating(badge.value);

  // Numeração das seções (capa e revista) e alternância dos dois tons de fundo.
  const titled: SiteSectionId[] = ['services', 'gallery', 'beforeAfter', 'testimonials', 'about', 'faq', 'location'];
  const numbered = sections.filter((id) => titled.includes(id));
  const no = (id: SiteSectionId) => String(numbered.indexOf(id) + 1).padStart(2, '0');
  const tone: Partial<Record<SiteSectionId, boolean>> = {};
  let prev = false;
  sections.forEach((id) => {
    if (id === 'hero' || id === 'contact') return;
    if (id === 'stats') { prev = true; return; }
    tone[id] = !prev;
    prev = !prev;
  });
  const sec = (id: SiteSectionId) => `sec${tone[id] ? ' alt' : ''}`;

  const Title = ({ text, highlight, as: Tag = 'h2' }: { text: string; highlight: string; as?: 'h2' | 'h1' }) => (
    <Tag className={Tag === 'h2' ? 'h2' : undefined}>
      {text}{highlight ? <> <em>{highlight}</em></> : null}
    </Tag>
  );

  const Head = ({ id, eyebrow, title, highlight, sub }: { id: SiteSectionId; eyebrow: string; title: string; highlight: string; sub?: string }) => (
    <Reveal className="head">
      <div className="head-no"><b>{no(id)}</b><i />{eyebrow && <span>{eyebrow}</span>}</div>
      {eyebrow && <p className="kicker">{eyebrow}</p>}
      <Title text={title} highlight={highlight} />
      <span className="rule" aria-hidden="true" />
      {sub && <p className="sub">{sub}</p>}
    </Reveal>
  );

  // Com muitos serviços, no celular cada cartão vira uma linha que abre ao toque.
  const acc = services.length > 4;
  const [openSvc, setOpenSvc] = useState<string | null>(null);
  useEffect(() => { setOpenSvc(services[0]?.id ?? null); }, [services[0]?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const price = (s: PublicService) => (content.services.showPrices ? formatPrice(s.priceCents) : null);
  const duration = (s: PublicService) => (content.services.showDuration ? formatDuration(s.durationMinutes) : null);

  const section = (id: SiteSectionId) => {
    switch (id) {
      case 'hero': {
        // Rótulo em pé ao lado da foto: se "função — cidade" não couber, fica só a função.
        const full = [identity.role, identity.city].filter(Boolean).join(' — ');
        const label = full.length > 34 ? identity.role || identity.city : full;
        return (
          <section id={SECTION_ANCHOR.hero} className={`hero${variant === 'capa' && !heroImage ? ' bare' : ''}`}>
            {variant === 'capa' && (
              <div className="hero-bg">{heroImage && <SiteImage src={heroImage} alt="" priority />}</div>
            )}
            <div className={`wrap hero-grid${!heroImage && !preview ? ' solo' : ''}`}>
              <Reveal className="hero-copy">
                {(content.hero.eyebrow || identity.role) && (
                  <p className="kicker">{[identity.role, content.hero.eyebrow].filter(Boolean).join(' · ')}</p>
                )}
                <Title as="h1" text={content.hero.headline} highlight={content.hero.highlight} />
                {content.hero.subheadline && <p className="lead">{content.hero.subheadline}</p>}
                <div className="hero-actions">
                  <button type="button" className="btn btn-primary" onClick={() => onBook()}>{content.hero.ctaPrimary}</button>
                  {content.hero.ctaSecondary && sections.includes('gallery') && (
                    <a className="btn btn-ghost" href={`#${SECTION_ANCHOR.gallery}`}>{content.hero.ctaSecondary}</a>
                  )}
                </div>
                {(identity.city || content.location.hours) && (
                  <div className="hero-foot">
                    {identity.city && <span>{identity.city}</span>}
                    {content.location.hours && <span>{content.location.hours}</span>}
                  </div>
                )}
              </Reveal>
              {variant !== 'capa' && (heroImage || preview) && (
                <Reveal className="hero-art" delay={120}>
                  {label && <span className="hero-label" aria-hidden="true">{label}</span>}
                  <div className="hero-photo">
                    {heroImage
                      ? <SiteImage src={heroImage} alt={`Retrato de ${identity.professionalName || brandName}`} priority />
                      : <ImageFallback label="sua foto aqui" />}
                  </div>
                  {badge && (
                    <div className="hero-badge">
                      {badgeIsRating && <Stars rating={5} className="stars" />}
                      <span><b>{badge.value}</b> · {badge.label}</span>
                    </div>
                  )}
                </Reveal>
              )}
            </div>
          </section>
        );
      }

      case 'stats':
        return (
          <section id={SECTION_ANCHOR.stats} className="stats">
            <Reveal className="wrap">
              <dl className="stats-grid">
                {content.stats.items.map((s) => (
                  <div key={s.id}><dt>{s.value}</dt><dd>{s.label}</dd></div>
                ))}
              </dl>
            </Reveal>
          </section>
        );

      case 'services':
        return (
          <section id={SECTION_ANCHOR.services} className={sec(id)}>
            <div className="wrap split">
              <Head id={id} eyebrow={content.services.eyebrow} title={content.services.title} highlight={content.services.highlight} sub={content.services.subtitle} />
              {flat ? (
                <Reveal className="menu">
                  {services.map((s) => (
                    <button type="button" key={s.id} className="menu-row" onClick={() => onBook(s.id)}>
                      <h3>{s.name}</h3>
                      {price(s) && <span className="menu-price">{price(s)}</span>}
                      {s.description && <p className="menu-desc">{s.description}</p>}
                      <span className="menu-meta">
                        <span className="dur">{duration(s)}</span>
                        <span className="link">Agendar <IconArrow /></span>
                      </span>
                    </button>
                  ))}
                </Reveal>
              ) : (
                <div className={`svc-grid${services.length % 3 === 0 || services.length > 4 ? ' n3' : ''}`}>
                  {services.map((s, i) => (
                    <Reveal key={s.id} delay={(i % 3) * 90}>
                      <article className={`svc${s.imageUrl ? ' has-img' : ''}${acc ? ' acc' : ''}${openSvc === s.id ? ' is-open' : ''}`}>
                        {s.imageUrl && <div className="svc-img"><SiteImage src={s.imageUrl} alt={s.name} /></div>}
                        <div
                          className="svc-head"
                          {...(acc ? {
                            role: 'button', tabIndex: 0, 'aria-expanded': openSvc === s.id,
                            onClick: () => setOpenSvc(openSvc === s.id ? null : s.id),
                            onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenSvc(openSvc === s.id ? null : s.id); } },
                          } : {})}
                        >
                          {!s.imageUrl && <span className="svc-ico">{serviceIcon(s.name)}</span>}
                          <h3>{s.name}</h3>
                          {price(s) && <span className="svc-pill">{price(s)}</span>}
                          <span className="plus" aria-hidden="true" />
                        </div>
                        <div className="svc-body">
                          <div className="svc-body-in">
                            {s.description && <p className="svc-desc">{s.description}</p>}
                            <div className="svc-foot">
                              <span className="dur">{duration(s)}</span>
                              <button type="button" className="link" onClick={() => onBook(s.id)}>Agendar <IconArrow /></button>
                            </div>
                          </div>
                        </div>
                      </article>
                    </Reveal>
                  ))}
                </div>
              )}
            </div>
          </section>
        );

      case 'gallery': {
        const items = content.gallery.items;
        // Colunas da tira no computador: até 5 fotos, uma linha só; depois,
        // a conta que não deixa buraco no fim.
        const n = items.length;
        const stripCols = n <= 5 ? Math.max(n, 1) : n % 5 === 0 ? 5 : n % 4 === 0 ? 4 : n % 3 === 0 ? 3 : 4;
        return (
          <section id={SECTION_ANCHOR.gallery} className={sec(id)}>
            <div className="wrap">
              <Head id={id} eyebrow={content.gallery.eyebrow} title={content.gallery.title} highlight={content.gallery.highlight} />
              <div
                className={flat ? `strip${stripCols >= 4 ? ' wide' : ''}${items.length <= 2 ? ' few' : ''}` : 'mosaic'}
                style={flat ? ({ '--cols': stripCols } as React.CSSProperties) : undefined}
              >
                {items.map((item, i) => {
                  const cls = flat ? undefined
                    : i === 0 ? 'feature'
                    : i === items.length - 1 && (items.length - 1) % 2 === 1 ? 'wide' : undefined;
                  return (
                    <figure key={item.id} className={cls}>
                      <SiteImage src={item.url} alt={item.caption || `Trabalho de ${brandName}`} />
                      {item.caption && <figcaption>{item.caption}</figcaption>}
                    </figure>
                  );
                })}
              </div>
            </div>
          </section>
        );
      }

      case 'beforeAfter':
        return (
          <section id={SECTION_ANCHOR.beforeAfter} className={sec(id)}>
            <div className="wrap">
              <Head id={id} eyebrow={content.beforeAfter.eyebrow} title={content.beforeAfter.title} highlight={content.beforeAfter.highlight} />
              <div className="ba-row">
                {content.beforeAfter.items.map((item) => (
                  <article key={item.id} className="ba">
                    <div className="ba-pair">
                      <div><SiteImage src={item.beforeUrl} alt={`Antes — ${item.title || brandName}`} /><span>Antes</span></div>
                      <div><SiteImage src={item.afterUrl} alt={`Depois — ${item.title || brandName}`} /><span>Depois</span></div>
                    </div>
                    {(item.title || item.description) && (
                      <div className="ba-body">
                        {item.title && <h3>{item.title}</h3>}
                        {item.description && <p>{item.description}</p>}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          </section>
        );

      case 'testimonials': {
        const items = content.testimonials.items;
        return (
          <section id={SECTION_ANCHOR.testimonials} className={sec(id)}>
            <div className="wrap">
              <Head id={id} eyebrow={content.testimonials.eyebrow} title={content.testimonials.title} highlight={content.testimonials.highlight} />
              {flat ? (
                <div className="quotes">
                  {items.map((t) => (
                    <Reveal as="figure" key={t.id} className="quote">
                      <p>&ldquo;{t.text}&rdquo;</p>
                      <footer><Stars rating={t.rating} className="stars" />{t.name && <span>{t.name}</span>}</footer>
                    </Reveal>
                  ))}
                </div>
              ) : (
                <div className={`testi-row n${Math.min(items.length, 3)}`}>
                  {items.map((t) => (
                    <article key={t.id} className="testi">
                      <span className="q" aria-hidden="true">&ldquo;</span>
                      <p>{t.text}</p>
                      <Stars rating={t.rating} className="stars" />
                      {t.name && (
                        <div className="who">
                          {t.photoUrl ? <SiteImage src={t.photoUrl} alt={t.name} /> : <span className="avatar">{initials(t.name)}</span>}
                          <b>{t.name}</b>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'about': {
        // Segunda foto da colagem: a última da galeria (a primeira já é destaque lá).
        const sub = flat ? '' : [...galleryUrls].reverse().find((u) => u !== aboutImage && u !== heroImage) || '';
        // Página no ar sem nenhuma foto: o "sobre" vira só texto, sem quadro vazio.
        const noPhoto = !aboutImage && !preview;
        return (
          <section id={SECTION_ANCHOR.about} className={sec(id)}>
            <div className={`wrap about-grid${noPhoto ? ' solo' : ''}`}>
              {!noPhoto && <Reveal>
                {flat ? (
                  <>
                    <div className="about-photo">
                      {aboutImage ? <SiteImage src={aboutImage} alt={identity.professionalName || brandName} /> : <ImageFallback label="sua foto aqui" />}
                    </div>
                    <p className="about-cap">{[identity.professionalName, identity.role].filter(Boolean).join(' — ')}</p>
                  </>
                ) : (
                  <div className={`collage${sub ? ' has-sub' : ''}`}>
                    <div className="collage-main">
                      <div>{aboutImage ? <SiteImage src={aboutImage} alt={identity.professionalName || brandName} /> : <ImageFallback label="sua foto aqui" />}</div>
                    </div>
                    {sub && <div className="collage-sub"><SiteImage src={sub} alt="" /></div>}
                  </div>
                )}
              </Reveal>}
              <Reveal delay={110} className="about-text">
                <div className="head-no"><b>{no(id)}</b><i />{content.about.eyebrow && <span>{content.about.eyebrow}</span>}</div>
                {content.about.eyebrow && !flat && <p className="kicker">{content.about.eyebrow}</p>}
                <Title text={content.about.title} highlight={content.about.highlight} />
                <div className="prose"><Paragraphs text={content.about.text} /></div>
                {identity.professionalName && <p className="sign">{identity.professionalName}</p>}
                {content.about.cta && (
                  <button type="button" className="btn btn-primary" onClick={() => onBook()}>{content.about.cta}</button>
                )}
              </Reveal>
            </div>
          </section>
        );
      }

      case 'faq':
        return (
          <section id={SECTION_ANCHOR.faq} className={sec(id)}>
            <div className="wrap split">
              <Head id={id} eyebrow={content.faq.eyebrow} title={content.faq.title} highlight={content.faq.highlight} />
              <div className="faq">
                {content.faq.items.map((item) => (
                  <details key={item.id}>
                    <summary>{item.question}<span className="plus" aria-hidden="true" /></summary>
                    <div className="answer"><Paragraphs text={item.answer} /></div>
                  </details>
                ))}
              </div>
            </div>
          </section>
        );

      case 'location': {
        const where = [identity.address, identity.city].filter(Boolean).join(' — ');
        return (
          <section id={SECTION_ANCHOR.location} className={sec(id)}>
            <div className="wrap loc-grid">
              <Reveal>
                <div className="head-no"><b>{no(id)}</b><i />{content.location.eyebrow && <span>{content.location.eyebrow}</span>}</div>
                {content.location.eyebrow && !flat && <p className="kicker">{content.location.eyebrow}</p>}
                <Title text={content.location.title} highlight={content.location.highlight} />
                <div className="rows">
                  {where && (
                    <div className="row"><IconMapPin />
                      {maps ? <a href={maps} target="_blank" rel="noopener noreferrer">{where}</a> : <span>{where}</span>}
                    </div>
                  )}
                  {content.location.hours && <div className="row"><IconClock /><span>{content.location.hours}</span></div>}
                  {content.location.note && <div className="row"><span style={{ flex: '0 0 19px' }} /><span>{content.location.note}</span></div>}
                </div>
              </Reveal>
              <Reveal delay={110}>
                <div className="loc-card">
                  <h3>Escolha seu horário</h3>
                  <p>Veja os dias e as horas livres e marque em poucos toques.</p>
                  <button type="button" className="btn btn-primary" onClick={() => onBook()}>{content.contact.cta || content.hero.ctaPrimary}</button>
                  {wa && <a className="btn btn-ghost" href={wa} target="_blank" rel="noopener noreferrer"><IconWhatsApp /> Falar no WhatsApp</a>}
                </div>
              </Reveal>
            </div>
          </section>
        );
      }

      case 'contact':
        return flat ? (
          <section id={SECTION_ANCHOR.contact} className="cta-band">
            <Reveal className="wrap">
              {content.contact.eyebrow && <p className="kicker">{content.contact.eyebrow}</p>}
              <Title text={content.contact.title} highlight={content.contact.highlight} />
              <div className="cta-band-foot">
                {content.contact.text ? <p>{content.contact.text}</p> : <span />}
                <button type="button" className="btn btn-primary" onClick={() => onBook()}>{content.contact.cta}</button>
              </div>
            </Reveal>
          </section>
        ) : (
          <section id={SECTION_ANCHOR.contact} className="sec">
            <Reveal className="wrap">
              <div className="cta-card">
                {content.contact.eyebrow && <p className="kicker">{content.contact.eyebrow}</p>}
                <Title text={content.contact.title} highlight={content.contact.highlight} />
                {content.contact.text && <p>{content.contact.text}</p>}
                <button type="button" className="btn btn-light" onClick={() => onBook()}>{content.contact.cta}</button>
              </div>
            </Reveal>
          </section>
        );

      default:
        return null;
    }
  };

  const Brand = () => (
    <a className="brand" href={`#${SECTION_ANCHOR.hero}`}>
      {identity.logoUrl
        ? <SiteImage src={identity.logoUrl} alt={brandName} priority />
        : <>{mono && <span className="mono">{mono}</span>}<span className="brand-name">{brandName}</span></>}
    </a>
  );

  return (
    <div ref={rootRef} className={`t-at v-${variant}`} style={{ ...themeToCssVars(config.theme), ...atelieVars(config.theme) }}>
      <style dangerouslySetInnerHTML={{ __html: CSS + REVEAL_CSS }} />

      <header className={`nav${scrolled ? ' is-scrolled' : ''}`}>
        <div className="wrap nav-in">
          <Brand />
          <nav className="nav-links" aria-label="Navegação principal">
            {nav.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
          </nav>
          <button type="button" className="btn btn-primary nav-cta" onClick={() => onBook()}>Agendar</button>
          <button type="button" className="burger" aria-label="Abrir menu" onClick={() => setMenu(true)}>
            <span /><span /><span />
          </button>
        </div>
      </header>

      {menu && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="sheet-top">
            <Brand />
            <button type="button" className="sheet-close" aria-label="Fechar menu" onClick={() => setMenu(false)}><IconClose /></button>
          </div>
          <nav>{nav.map((l) => <a key={l.href} href={l.href} onClick={() => setMenu(false)}>{l.label}</a>)}</nav>
          <button type="button" className="btn btn-primary" onClick={() => { setMenu(false); onBook(); }}>{content.hero.ctaPrimary}</button>
        </div>
      )}

      <main>{sections.map((id) => <React.Fragment key={id}>{section(id)}</React.Fragment>)}</main>

      <footer className="foot">
        <div className="wrap">
          {mono && !identity.logoUrl && <div className="mono">{mono}</div>}
          <p className="foot-brand">{[brandName, identity.role].filter(Boolean).join(' — ')}</p>
          <div className="foot-social">
            {ig && <a href={ig} target="_blank" rel="noopener noreferrer"><IconInstagram /> @{identity.instagram.replace(/^@/, '')}</a>}
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer"><IconWhatsApp /> WhatsApp</a>}
          </div>
          {identity.city && <p className="foot-city">{identity.city}</p>}
          <p className="foot-copy">{content.footer.note || `© ${new Date().getFullYear()} ${brandName}. Todos os direitos reservados.`}</p>
        </div>
      </footer>

      {!preview && (
        <button type="button" className="fab" onClick={() => onBook()}><svg {...stroke}><rect x="3.500" y="5" width="17" height="15" rx="2" /><path d="M3.500 10h17M8 3v4M16 3v4" /></svg> Agendar</button>
      )}
    </div>
  );
}

export const AtelieRetrato: TemplateComponent = (p) => <Atelie variant="retrato" {...p} />;
export const AtelieCapa: TemplateComponent = (p) => <Atelie variant="capa" {...p} />;
export const AtelieArco: TemplateComponent = (p) => <Atelie variant="arco" {...p} />;
export const AtelieRevista: TemplateComponent = (p) => <Atelie variant="revista" {...p} />;
