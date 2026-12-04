'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Eye, Loader2, X } from 'lucide-react';
import type { AvailabilityRule, Service } from '@/types/database';
import { LumeLogo } from '@/components/ui/LumeLogo';
import { useToast } from '@/components/ui/Toast';
import { completeOnboardingAction, updateAvailabilityAction, updateProfessionalAction } from '@/app/actions/professional';
import { concluirConfiguracaoAction, salvarServicosIniciaisAction } from '@/app/actions/onboarding';
import { publishSiteAction, saveSiteDraftAction } from '@/app/actions/site';
import { AREAS, nicheForAreas, sameServiceName, type AreaId } from '@/lib/onboarding/catalog';
import type { SiteLinks, SitePageMode, SiteSectionId, SiteStatus } from '@/types/site';
import type { ChecklistTab } from '@/lib/site/checklist';
import type { PublicService } from '@/components/site/types';
import type { EssentialsValue } from '@/components/site/editor/EssentialsForm';
import { NICHE_PRESETS } from '@/lib/site/presets';
import { getLook, resolveLook, resolvedLooks, type ResolvedLook } from '@/lib/site/looks';
import { applyPageEdits, buildQuickSite, emptyPageEdits, type PageEdits } from '@/lib/site/quick-build';
import { rulesFromWeek, summarizeWeek, weekFromRules, weekProblem, type WeekHours } from '@/lib/onboarding/hours';
import { parsePrice, priceInput } from '@/lib/onboarding/money';
import { setupStorageKey, whatsappOkKey } from '@/lib/onboarding/storage';
import { BookingPreview } from './BookingPreview';
import { StepWelcome } from './StepWelcome';
import { StepProfile, maskPhone, type ProfileDraft } from './StepProfile';
import { StepAreas } from './StepAreas';
import { StepServices, newKey, type PickedService } from './StepServices';
import { StepHours } from './StepHours';
import { StepWhatsApp } from './StepWhatsApp';
import { StepPage } from './StepPage';
import { StepPageProfile } from './StepPageProfile';
import { SitePreview } from './SitePreview';
import { SECTION_ANCHOR } from '@/components/site/shared';
import { StepPagePhotos } from './StepPagePhotos';
import { StepPageTexts } from './StepPageTexts';
import { StepPageFaq, StepPageReviews } from './StepPageReviews';
import { StepPageLinks } from './StepPageLinks';
import { StepPageStyle } from './StepPageStyle';
import { StepPageReview } from './StepPageReview';
import { StepDone } from './StepDone';
import { AnaLive } from '../ana/AnaLive';
import { hasAnaProgress, type AnaEngineInput } from '../ana/engine';

export type StepId =
  | 'inicio' | 'dados' | 'area' | 'servicos' | 'horarios'
  | 'pagina' | 'perfil' | 'fotos' | 'sobre' | 'depoimentos' | 'perguntas' | 'botoes' | 'cores' | 'revisar'
  | 'whatsapp' | 'pronto';

/** A página por completo, uma parte por tela. "Só links" não tem galeria nem textos longos. */
const PAGE_STEPS: Record<SitePageMode, StepId[]> = {
  site: ['pagina', 'perfil', 'fotos', 'sobre', 'depoimentos', 'perguntas', 'cores', 'revisar'],
  links: ['pagina', 'perfil', 'botoes', 'cores', 'revisar'],
};
const PAGE_STEP_SET = new Set<StepId>([...PAGE_STEPS.site, ...PAGE_STEPS.links]);

function buildFlow(o: {
  single: SingleEntry | null | undefined;
  needsProfile: boolean;
  whatsapp: boolean;
  includePage: boolean;
  pageMode: SitePageMode;
}): StepId[] {
  if (o.single === 'servicos') return ['area', 'servicos'];
  if (o.single === 'horarios') return ['horarios'];
  if (o.single === 'pagina') return PAGE_STEPS[o.pageMode];
  if (o.single === 'whatsapp') return ['whatsapp'];
  return [
    'inicio',
    ...(o.needsProfile ? (['dados'] as StepId[]) : []),
    'area', 'servicos', 'horarios',
    ...(o.includePage ? PAGE_STEPS[o.pageMode] : []),
    ...(o.whatsapp ? (['whatsapp'] as StepId[]) : []),
    'pronto',
  ];
}
/** Atalhos vindos da lista de Primeiros passos: abre só aquele pedaço. */
export type SingleEntry = 'servicos' | 'horarios' | 'pagina' | 'whatsapp';

export interface SetupWizardProps {
  professionalId: string;
  name: string;
  brandName: string;
  whatsapp: string;
  slug: string;
  primaryColor: string;
  baseUrl: string;
  /** Conta do Google sem negócio/WhatsApp: a etapa "dados" é obrigatória. */
  needsProfile: boolean;
  services: Service[];
  rules: AvailabilityRule[];
  /** `null` = sem mensagens automáticas no plano (ou servidor não configurado). */
  whatsappConnected: boolean | null;
  isDemo: boolean;
  /** Situação da Minha Página que já existe (`null` = nenhuma). Publicada: a
   *  configuração não monta outra por cima — quem mexe nela é o editor.
   *  Rascunho: só continua se foi esta configuração que começou (aparelho). */
  existingSiteStatus: SiteStatus | null;
  /** O que a conta já tem e a página aproveita. */
  seed: { photoUrl: string; instagram: string; city: string; address: string; email: string; logoUrl: string };
  /** Veio de um atalho (`/comecar?passo=…`): só aquele pedaço, depois volta ao painel. */
  single?: SingleEntry | null;
  /**
   * "Montar com a Ana". Presente = a boas-vindas oferece a escolha entre a
   * conversa e as telas; quem desenha a conversa é quem passou a função
   * (components/onboarding/ana). Ausente = só o caminho das telas.
   */
  renderAna?: (host: AnaHost) => React.ReactNode;
  /**
   * Liga o "Montar com a Ana" de verdade (IA + as ações de gravar de sempre).
   * Quem decide é o servidor: precisa da chave da IA e de conta que grava.
   */
  ana?: boolean;
}

/** O que a conversa com a Ana recebe da configuração guiada. */
export interface AnaHost {
  /** Volta para a escolha (o "voltar" do topo e o do celular). */
  onExit: () => void;
  /** "Fazer depois": vai para o painel sem terminar. */
  onSkip: () => void;
  /** Terminou: marca a configuração como concluída e vai para o painel. */
  onFinish: () => void;
  /**
   * A conversa chegou ao fim (cartão "Tudo pronto"): marca a configuração
   * como concluída mesmo que a pessoa feche o app sem tocar em "Ir para o
   * painel" — igual à última tela do caminho por telas.
   */
  onDone?: () => void;
}


interface SavedPage { mode: SitePageMode; lookId: string | null; essentials: EssentialsValue; edits: PageEdits }
interface Saved { step?: StepId; areas?: AreaId[]; done?: boolean; page?: SavedPage }

function readSaved(key: string): Saved {
  try { return JSON.parse(localStorage.getItem(key) || '{}') as Saved; } catch { return {}; }
}
function writeSaved(key: string, patch: Saved) {
  try { localStorage.setItem(key, JSON.stringify({ ...readSaved(key), ...patch })); } catch { /* modo privativo */ }
}

/** Grupos da barra de progresso — o que ela entende como "etapa". */
const GROUP_OF: Partial<Record<StepId, string>> = {
  dados: 'Seus dados',
  area: 'Serviços',
  servicos: 'Serviços',
  horarios: 'Horários',
  pagina: 'Sua página',
  perfil: 'Sua página',
  fotos: 'Sua página',
  sobre: 'Sua página',
  depoimentos: 'Sua página',
  perguntas: 'Sua página',
  botoes: 'Sua página',
  cores: 'Sua página',
  revisar: 'Sua página',
  whatsapp: 'WhatsApp',
};

/** Onde a conversa com a Ana é desenhada (quem desenha é `render`). */
function AnaSlot({ render, onExit, onSkip, onFinish, onDone }: AnaHost & { render: (host: AnaHost) => React.ReactNode }) {
  return <>{render({ onExit, onSkip, onFinish, onDone })}</>;
}

export function SetupWizard(props: SetupWizardProps) {
  const {
    professionalId, baseUrl, needsProfile, rules, whatsappConnected, isDemo, single, primaryColor, existingSiteStatus, seed,
  } = props;
  const anaOn = !!props.renderAna || !!props.ana;
  const router = useRouter();
  const { success } = useToast();
  const storageKey = setupStorageKey(professionalId);

  // ── Fluxo ────────────────────────────────────────────────────────────────
  const [pageMode, setPageMode] = useState<SitePageMode>('site');
  /** Este aparelho tem uma página começada nesta configuração (para retomar). */
  const [hasSavedPage, setHasSavedPage] = useState(false);
  const includePage = !existingSiteStatus || (existingSiteStatus === 'draft' && hasSavedPage);
  const flow: StepId[] = useMemo(
    () => buildFlow({ single, needsProfile, whatsapp: whatsappConnected !== null, includePage, pageMode }),
    [single, needsProfile, whatsappConnected, includePage, pageMode],
  );

  const [step, setStep] = useState<StepId>(flow[0]);
  const index = flow.indexOf(step);
  const groups = useMemo(() => Array.from(new Set(flow.map((s) => GROUP_OF[s]).filter(Boolean))) as string[], [flow]);
  const groupIndex = GROUP_OF[step] ? groups.indexOf(GROUP_OF[step]!) : -1;

  // ── Dados ────────────────────────────────────────────────────────────────
  const [profile, setProfile] = useState<ProfileDraft>({
    name: props.name,
    brandName: props.brandName,
    whatsapp: maskPhone(props.whatsapp),
  });
  const [profileSaved, setProfileSaved] = useState(!needsProfile);
  /** Até ler o aparelho, não desenha nada: evita piscar a tela de boas-vindas
   *  para quem está voltando no meio da configuração. */
  const [ready, setReady] = useState(false);
  /** Quantas etapas foram empilhadas no histórico — decide se o "voltar"
   *  do topo usa o histórico (igual ao botão do Android) ou troca a etapa. */
  const depth = useRef(0);
  const [slug, setSlug] = useState(props.slug);
  const [areas, setAreas] = useState<AreaId[]>([]);
  const lockedIds = useMemo(() => new Set(props.services.map((s) => s.id)), [props.services]);
  const [picked, setPicked] = useState<PickedService[]>(() =>
    props.services
      .filter((s) => s.is_active !== false)
      .map((s) => ({ key: newKey(), id: s.id, name: s.name, price: priceInput(s.price_cents), duration: s.duration_minutes })),
  );
  /** Ids que ESTA configuração criou — os únicos que ela pode apagar desmarcando. */
  const createdIds = useRef<Set<string>>(new Set());
  const [week, setWeek] = useState<WeekHours>(() => weekFromRules(rules));
  const [waConnected, setWaConnected] = useState(!!whatsappConnected);

  // ── Minha Página ─────────────────────────────────────────────────────────
  /** `null` = ainda não tocou em nenhum: vale o indicado para a área dela. */
  const [pickedLook, setPickedLook] = useState<ResolvedLook | null>(null);
  const [essentials, setEssentials] = useState<EssentialsValue>(() => ({
    photoUrl: seed.photoUrl,
    professionalName: props.name,
    studioName: props.brandName,
    role: '',
    whatsapp: props.whatsapp.replace(/\D/g, ''),
    instagram: seed.instagram,
    city: seed.city,
    address: seed.address,
    hours: '',
  }));
  const [sitePublished, setSitePublished] = useState(false);
  const [edits, setEdits] = useState<PageEdits>(emptyPageEdits);
  const patchEdits = useCallback((p: Partial<PageEdits> | ((cur: PageEdits) => Partial<PageEdits>)) => {
    setEdits((cur) => ({ ...cur, ...(typeof p === 'function' ? p(cur) : p) }));
  }, []);

  /** Escolheu montar conversando com a Ana (ver `renderAna`). */
  const [withAna, setWithAna] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // ── Retomar de onde parou + botão "voltar" do celular ──────────────────────
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) return;
    mounted.current = true;
    const saved = readSaved(storageKey);
    // O aparelho só é lido depois de montar (o servidor não tem localStorage).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved.areas?.length) setAreas(saved.areas.filter((a) => AREAS.some((x) => x.id === a)));
    // Página começada aqui: volta com tudo o que ela já tinha feito.
    const savedPage = saved.page && !saved.done ? saved.page : null;
    if (savedPage) {
      setHasSavedPage(true);
      setPageMode(savedPage.mode);
      const l = savedPage.lookId ? getLook(savedPage.lookId) : undefined;
      if (l) setPickedLook(resolveLook(l));
      setEssentials(savedPage.essentials);
      setEdits({ ...emptyPageEdits(), ...savedPage.edits });
    }
    const resumeFlow = buildFlow({
      single, needsProfile, whatsapp: whatsappConnected !== null,
      includePage: !existingSiteStatus || (existingSiteStatus === 'draft' && !!savedPage),
      pageMode: savedPage?.mode ?? 'site',
    });
    if (!single && saved.step && resumeFlow.includes(saved.step) && saved.step !== 'pronto' && saved.step !== 'inicio') {
      // Etapa de dados obrigatória ainda não gravada: começa por ela.
      const resumeAt = needsProfile && flow.indexOf(saved.step) > flow.indexOf('dados') ? 'dados' : saved.step;
      setStep(resumeAt);
      history.replaceState({ setupStep: resumeAt }, '');
    } else {
      history.replaceState({ setupStep: flow[0] }, '');
    }
    // Conversa com a Ana começada neste aparelho: reabre direto nela.
    if (anaOn && !props.renderAna && !single && !needsProfile && hasAnaProgress(professionalId)) {
      history.pushState({ setupStep: 'inicio', setupAna: true }, '');
      setWithAna(true);
    }
    setReady(true);
  }, [flow, needsProfile, single, storageKey, whatsappConnected, existingSiteStatus, anaOn, props.renderAna, professionalId]);

  // Tudo o que ela fez na página fica no aparelho até publicar: fechar o app
  // no meio não perde foto nem texto.
  useEffect(() => {
    if (!ready || single === 'servicos' || single === 'horarios' || single === 'whatsapp') return;
    if (!PAGE_STEP_SET.has(step) && !hasSavedPage) return;
    writeSaved(storageKey, { page: { mode: pageMode, lookId: pickedLook?.look.id ?? null, essentials, edits } });
  }, [ready, single, step, hasSavedPage, storageKey, pageMode, pickedLook, essentials, edits]);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      // O "voltar" do celular dentro da conversa com a Ana volta para a escolha.
      setWithAna(!!e.state?.setupAna);
      const s = (e.state?.setupStep ?? null) as StepId | null;
      if (s && flow.includes(s) && s !== 'pronto') {
        depth.current = Math.max(0, depth.current - 1);
        setStep(s);
        setStepError(null);
        setShowErrors(false);
        window.scrollTo({ top: 0 });
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [flow]);

  const goTo = useCallback((next: StepId, opts: { replace?: boolean } = {}) => {
    setStep(next);
    setStepError(null);
    setShowErrors(false);
    setPreviewOpen(false);
    if (!single) writeSaved(storageKey, { step: next });
    if (opts.replace) history.replaceState({ setupStep: next }, '');
    else { history.pushState({ setupStep: next }, ''); depth.current += 1; }
    window.scrollTo({ top: 0 });
  }, [single, storageKey]);

  // ── Encerramento ──────────────────────────────────────────────────────────
  const concluded = useRef(false);
  const conclude = useCallback(() => {
    if (concluded.current) return;
    concluded.current = true;
    writeSaved(storageKey, { done: true, step: 'pronto' });
    void concluirConfiguracaoAction();
  }, [storageKey]);

  const toPanel = useCallback(() => {
    router.replace('/dashboard');
    router.refresh();
  }, [router]);

  const skipAll = () => { conclude(); toPanel(); };

  useEffect(() => { if (step === 'pronto') conclude(); }, [step, conclude]);

  // ── Prévia ────────────────────────────────────────────────────────────────
  const previewServices = picked.map((p) => ({ name: p.name, duration: p.duration, priceCents: parsePrice(p.price) }));
  const hoursSummary = summarizeWeek(week);
  const brandForPreview = profile.brandName.trim() || props.brandName;

  // A página é montada com TUDO o que ela respondeu: área → textos, serviços
  // marcados, horários, nome do negócio. Muda na hora a cada resposta.
  const niche = nicheForAreas(areas);
  const preset = NICHE_PRESETS[niche] ?? NICHE_PRESETS.general;
  const look = useMemo(() => {
    if (pickedLook) return pickedLook;
    const suggested = getLook(preset.recommendedLookId);
    return suggested ? resolveLook(suggested) : resolvedLooks()[0];
  }, [pickedLook, preset.recommendedLookId]);
  const baseSite = useMemo(() => buildQuickSite({
    niche,
    templateId: look.template.id,
    look,
    mode: pageMode,
    essentials: {
      ...essentials,
      professionalName: profile.name.trim() || essentials.professionalName,
      studioName: profile.brandName.trim() || essentials.studioName,
      hours: hoursSummary,
    },
    email: seed.email,
    logoUrl: seed.logoUrl,
  }), [niche, look, pageMode, essentials, profile.name, profile.brandName, hoursSummary, seed.email, seed.logoUrl]);
  const site = useMemo(
    () => ({ config: applyPageEdits(baseSite.config, edits), templateId: baseSite.templateId }),
    [baseSite, edits],
  );
  const siteServices: PublicService[] = useMemo(() => picked.map((p) => ({
    id: p.id || p.key, name: p.name, description: null,
    priceCents: parsePrice(p.price), durationMinutes: p.duration, imageUrl: null,
  })), [picked]);
  const afterPage = flow[flow.indexOf('revisar') + 1] ?? 'pronto';

  /** Rascunho no banco a cada parte: se ela trocar de aparelho, a página
   *  começada aparece na Minha Página. Não segura a navegação. */
  const saveDraft = () => {
    if (isDemo) return;
    void saveSiteDraftAction(professionalId, { config: site.config, templateId: site.templateId }).catch(() => null);
  };

  const stepForTab = (tab: ChecklistTab): StepId | null => {
    const map: Partial<Record<ChecklistTab, StepId>> = {
      identity: 'perfil', content: 'sobre', gallery: 'fotos', beforeAfter: 'fotos',
      testimonials: 'depoimentos', extras: 'perguntas', links: 'botoes', services: 'servicos',
    };
    const target = map[tab];
    return target && flow.includes(target) ? target : null;
  };

  // ── Avançar (grava a etapa antes de sair dela) ─────────────────────────────
  const next = async () => {
    setStepError(null);
    const after = flow[index + 1];

    if (step === 'dados') {
      setBusy(true);
      const res = await completeOnboardingAction({ name: profile.name, brandName: profile.brandName, whatsapp: profile.whatsapp }).catch(() => null);
      setBusy(false);
      if (!res || !res.success) { setStepError(res?.error || 'Não foi possível salvar. Tente de novo.'); return; }
      if (res.slug) setSlug(res.slug);
      setProfileSaved(true);
      // Daqui não se volta mais para "dados" pelo botão voltar: já está gravado.
      goTo(after);
      return;
    }

    if (step === 'area') {
      if (!areas.length) { setStepError('Toque em pelo menos uma área — ou em “Outra coisa”.'); return; }
      writeSaved(storageKey, { areas });
      goTo(after);
      return;
    }

    if (step === 'servicos') {
      if (!picked.length) { setStepError('Marque pelo menos um serviço para as clientes poderem agendar.'); setShowErrors(true); return; }
      const semPreco = picked.filter((p) => parsePrice(p.price) <= 0);
      if (semPreco.length) {
        setShowErrors(true);
        setStepError(semPreco.length === 1 ? 'Falta o preço de 1 serviço.' : `Falta o preço de ${semPreco.length} serviços.`);
        requestAnimationFrame(() => {
          const el = document.querySelector('[data-missing-price] input');
          if (el instanceof HTMLInputElement) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true }); }
        });
        return;
      }
      setBusy(true);
      const pickedIds = new Set(picked.map((p) => p.id).filter(Boolean) as string[]);
      const remove = [...createdIds.current].filter((id) => !pickedIds.has(id));
      const res = await salvarServicosIniciaisAction({
        upsert: picked.map((p) => ({ id: p.id, name: p.name, price_cents: parsePrice(p.price), duration_minutes: p.duration })),
        remove,
      }).catch(() => null);
      setBusy(false);
      if (!res || !res.success) { setStepError(res && !res.success ? res.error : 'Não foi possível salvar. Tente de novo.'); return; }
      // Amarra cada linha ao id que o banco deu, para a próxima passada atualizar em vez de duplicar.
      remove.forEach((id) => createdIds.current.delete(id));
      setPicked((cur) => cur.map((p) => {
        if (p.id) return p;
        const saved = res.services.find((s) => sameServiceName(s.name, p.name));
        if (saved) { createdIds.current.add(saved.id); return { ...p, id: saved.id }; }
        return p;
      }));
      if (single) { success('Serviços salvos', 'Eles já aparecem para as clientes.'); toPanel(); return; }
      goTo(after);
      return;
    }

    if (step === 'horarios') {
      const problem = weekProblem(week);
      if (problem) { setStepError(problem); return; }
      setBusy(true);
      const res = await updateAvailabilityAction(professionalId, rulesFromWeek(professionalId, week)).catch(() => null);
      setBusy(false);
      if (!res || !res.success) { setStepError('Não foi possível salvar os horários. Tente de novo.'); return; }
      if (single) { success('Horários salvos', 'Sua agenda já segue os novos horários.'); toPanel(); return; }
      goTo(after);
      return;
    }

    if (step === 'pagina') {
      // A profissão já vem marcada com a mais comum da área.
      if (!essentials.role) setEssentials((e) => ({ ...e, role: preset.sampleRoles[0] ?? '' }));
      setHasSavedPage(true);
      saveDraft();
      goTo(after);
      return;
    }

    if (step === 'perfil' || step === 'fotos' || step === 'sobre' || step === 'depoimentos'
      || step === 'perguntas' || step === 'botoes' || step === 'cores') {
      saveDraft();
      goTo(after);
      return;
    }

    if (step === 'revisar') {
      setBusy(true);
      if (isDemo) {
        setBusy(false);
        if (single) { toPanel(); return; }
        goTo(after);
        return;
      }
      const res = await publishSiteAction(professionalId, { config: site.config, templateId: site.templateId }).catch(() => null);
      if (!res || !res.success) {
        setBusy(false);
        setStepError(res && !res.success ? res.error || 'Não foi possível publicar a página.' : 'Não foi possível publicar a página. Tente de novo.');
        return;
      }
      // Foto, Instagram e endereço também valem para a conta (avatar do
      // painel, página de agendamento) — só onde ainda estava vazio.
      const contaVazia: Record<string, string> = {};
      if (essentials.photoUrl && !seed.photoUrl) contaVazia.profile_image_url = essentials.photoUrl;
      if (essentials.instagram && !seed.instagram) contaVazia.instagram = essentials.instagram;
      if (essentials.city && !seed.city) contaVazia.city = essentials.city;
      if (essentials.address && !seed.address) contaVazia.address = essentials.address;
      if (Object.keys(contaVazia).length) await updateProfessionalAction(professionalId, contaVazia).catch(() => null);
      setBusy(false);
      setSitePublished(true);
      if (single) { success('Sua página está no ar!', 'Copie o link e coloque na bio do Instagram.'); toPanel(); return; }
      goTo(after);
      return;
    }

    if (step === 'whatsapp') {
      if (single) { toPanel(); return; }
      goTo(after);
    }
  };

  const back = () => {
    if (index <= 0) { if (single) toPanel(); return; }
    if (depth.current > 0) { history.back(); return; }
    goTo(flow[index - 1], { replace: true });
  };

  // ── Montar com a Ana: o que a conversa recebe da conta ─────────────────────
  const anaInput: AnaEngineInput = useMemo(() => ({
    professionalId,
    name: props.name,
    brandName: props.brandName,
    whatsapp: props.whatsapp,
    slug,
    baseUrl,
    services: props.services,
    rules,
    existingSiteStatus,
    whatsappConnected,
    seed,
  }), [professionalId, props.name, props.brandName, props.whatsapp, slug, baseUrl, props.services, rules, existingSiteStatus, whatsappConnected, seed]);
  const renderAna = props.renderAna
    ?? (props.ana ? (host: AnaHost) => <AnaLive input={anaInput} host={host} primaryColor={primaryColor} /> : undefined);

  if (!ready) return <div className="min-h-dvh bg-bg" />;

  // ── Montar com a Ana ──────────────────────────────────────────────────────
  if (withAna && renderAna) {
    return (
      <AnaSlot
        render={renderAna}
        onExit={() => history.back()}
        onSkip={skipAll}
        onFinish={() => { conclude(); toPanel(); }}
        onDone={conclude}
      />
    );
  }

  // ── Telas cheias ──────────────────────────────────────────────────────────
  if (step === 'inicio') {
    const items = [
      ...(needsProfile ? [{ title: 'Seus dados', hint: 'Seu nome, o do negócio e o WhatsApp' }] : []),
      { title: 'O que você faz', hint: 'Marque seus serviços e coloque o preço' },
      { title: 'Quando você atende', hint: 'Seus dias e horários' },
      !includePage
        ? { title: 'Seu link no ar', hint: 'Para as clientes agendarem sozinhas' }
        : { title: 'Sua página na internet', hint: 'Link na bio com fotos, serviços e o agendamento' },
    ];
    return (
      <StepWelcome
        firstName={(props.name || '').split(' ')[0]}
        items={items}
        onStart={() => goTo(flow[1])}
        // Conta do Google sem os dados básicos começa pelas telas: o
        // cadastro do nome e do WhatsApp não é conversa.
        onStartAna={renderAna && !needsProfile ? () => {
          history.pushState({ setupStep: 'inicio', setupAna: true }, '');
          setWithAna(true);
          window.scrollTo({ top: 0 });
        } : null}
        onSkip={needsProfile ? null : skipAll}
      />
    );
  }

  if (step === 'pronto') {
    return (
      <StepDone
        professionalId={professionalId}
        brandName={brandForPreview}
        baseUrl={baseUrl}
        slug={slug}
        onSlugChange={setSlug}
        onFinish={toPanel}
        isDemo={isDemo}
        sitePublished={sitePublished}
      />
    );
  }

  // ── Etapas com barra de cima e botão embaixo ───────────────────────────────
  const pageStep = PAGE_STEP_SET.has(step);
  /** Que parte da página a prévia mostra em cada tela. */
  const previewAnchor = step === 'fotos' ? (edits.gallery.length || !edits.beforeAfter.length ? SECTION_ANCHOR.gallery : SECTION_ANCHOR.beforeAfter)
    : step === 'sobre' ? SECTION_ANCHOR.about
    : step === 'depoimentos' ? SECTION_ANCHOR.testimonials
    : step === 'perguntas' ? SECTION_ANCHOR.faq
    : SECTION_ANCHOR.hero;
  const pageIndex = PAGE_STEPS[pageMode].indexOf(step);
  const withPreview = step === 'dados' || step === 'area' || step === 'servicos' || step === 'horarios' || pageStep;
  const canSkipStep = step === 'whatsapp' && !waConnected;
  const primaryLabel = step === 'whatsapp'
    ? (waConnected ? 'Continuar' : single ? 'Voltar ao painel' : 'Deixar para depois')
    : step === 'revisar' ? (isDemo ? 'Continuar' : 'Publicar minha página')
    : single && (step === 'servicos' || step === 'horarios') ? 'Salvar' : 'Continuar';
  const canLeave = !needsProfile || profileSaved;

  const primaryButton = (extra: string) => (
    <button
      type="button"
      onClick={() => void next()}
      disabled={busy}
      className={`tap ${extra} h-14 inline-flex items-center justify-center gap-2 rounded-full text-body font-bold transition-ui disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
        canSkipStep
          ? 'bg-surface text-heading ring-1 ring-inset ring-line-strong/70 hover:bg-n-25'
          : 'bg-wine-700 text-white shadow-[var(--shadow-wine)] hover:bg-wine-800'
      }`}
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
      {busy ? 'Salvando…' : primaryLabel}
      {!busy && !canSkipStep && <ArrowRight className="h-5 w-5" aria-hidden />}
    </button>
  );
  const pickedCount = step === 'servicos' && picked.length > 0
    ? `${picked.length} ${picked.length === 1 ? 'serviço marcado' : 'serviços marcados'}`
    : null;

  return (
    <div className="min-h-dvh bg-bg flex flex-col">
      <header className="sticky top-0 z-30 bg-bg/90 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 grid grid-cols-[1fr_auto_1fr] items-center">
          <div>
            {(index > 0 || single) && (
              <button
                type="button"
                onClick={back}
                aria-label={single && index === 0 ? 'Voltar ao painel' : 'Voltar'}
                className="icon-chip h-10 w-10"
              >
                {single && index === 0 ? <X className="h-[18px] w-[18px]" aria-hidden /> : <ArrowLeft className="h-[18px] w-[18px]" aria-hidden />}
              </button>
            )}
          </div>
          <LumeLogo variant="wine" className="h-5" />
          <div className="justify-self-end">
            {!single && canLeave && (
              <button
                type="button"
                onClick={skipAll}
                className="h-10 px-3 rounded-full text-body-sm font-semibold text-n-500 hover:text-heading hover:bg-n-100 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              >
                Fazer depois
              </button>
            )}
          </div>
        </div>

        {!single && groups.length > 1 && (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-3">
            <div className="flex gap-1.5" aria-hidden>
              {groups.map((g, i) => (
                <span key={g} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i <= groupIndex ? 'bg-wine-700' : 'bg-n-200'}`} />
              ))}
            </div>
            <p className="mt-2 text-caption text-n-500" aria-live="polite">
              Etapa {groupIndex + 1} de {groups.length} · <span className="font-semibold text-heading">{GROUP_OF[step]}</span>
              {pageStep && pageIndex >= 0 && <span className="tabular-nums"> · parte {pageIndex + 1} de {PAGE_STEPS[pageMode].length}</span>}
            </p>
          </div>
        )}
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 sm:pt-8 pb-40 lg:pb-16 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16">
        <div key={step} className="animate-fade-up max-w-xl w-full">
          {step === 'dados' && <StepProfile value={profile} onChange={setProfile} />}
          {step === 'area' && (
            <StepAreas
              selected={areas}
              onToggle={(id) => { setStepError(null); setAreas((cur) => (cur.includes(id) ? cur.filter((a) => a !== id) : [...cur, id])); }}
              error={stepError}
            />
          )}
          {step === 'servicos' && (
            <StepServices areas={areas} picked={picked} onChange={setPicked} showErrors={showErrors} lockedIds={lockedIds} />
          )}
          {step === 'horarios' && <StepHours week={week} onChange={(w) => { setStepError(null); setWeek(w); }} error={stepError} />}
          {step === 'pagina' && (
            <>
              <StepPage
                niche={niche}
                mode={pageMode}
                onMode={setPageMode}
                templateId={look.template.id}
                theme={look.theme}
                onLook={setPickedLook}
              />
              {!single && (
                <button
                  type="button"
                  onClick={() => goTo(afterPage)}
                  className="mt-6 w-full h-12 rounded-full text-body-sm font-semibold text-n-500 hover:text-heading hover:bg-n-100 transition-ui"
                >
                  Prefiro montar minha página depois
                </button>
              )}
            </>
          )}
          {step === 'perfil' && (
            <StepPageProfile
              professionalId={professionalId}
              value={essentials}
              onChange={setEssentials}
              roleSuggestions={preset.sampleRoles}
              onError={(msg) => setStepError(msg)}
            />
          )}
          {step === 'fotos' && (
            <StepPagePhotos
              professionalId={professionalId}
              edits={edits}
              onEdits={patchEdits}
              profilePhotoUrl={essentials.photoUrl}
              onError={(msg) => setStepError(msg)}
            />
          )}
          {step === 'sobre' && (
            <StepPageTexts base={baseSite.config} edits={edits} onEdits={patchEdits} exampleStats={preset.content.stats.items} />
          )}
          {step === 'depoimentos' && (
            <StepPageReviews items={edits.testimonials} onChange={(testimonials) => patchEdits({ testimonials })} />
          )}
          {step === 'perguntas' && (
            <StepPageFaq items={edits.faq ?? baseSite.config.content.faq.items} onChange={(faq) => patchEdits({ faq })} />
          )}
          {step === 'botoes' && (
            <StepPageLinks
              links={site.config.links}
              onChange={(p: Partial<SiteLinks>) => patchEdits((cur) => ({ links: { ...cur.links, ...p } }))}
              hasInstagram={!!essentials.instagram}
              hasAddress={!!essentials.address}
            />
          )}
          {step === 'cores' && <StepPageStyle theme={site.config.theme} onEdits={patchEdits} />}
          {step === 'revisar' && (
            <StepPageReview
              config={site.config}
              templateId={site.templateId}
              serviceCount={picked.length}
              stepForTab={stepForTab}
              stepAvailable={(target) => flow.includes(target as StepId)}
              onGo={(target) => goTo(target as StepId)}
              onToggleSection={(id: SiteSectionId, on: boolean) => patchEdits((cur) => (
                id === 'stats'
                  ? { stats: { ...cur.stats, on } }
                  : { sections: { ...cur.sections, [id]: on } }
              ))}
            />
          )}

          {(step === 'fotos' || step === 'sobre' || step === 'depoimentos' || step === 'perguntas' || step === 'botoes' || step === 'cores') && (
            <button
              type="button"
              onClick={() => goTo(flow[index + 1])}
              className="mt-8 w-full h-12 rounded-full text-body-sm font-semibold text-n-500 hover:text-heading hover:bg-n-100 transition-ui"
            >
              Pular esta parte
            </button>
          )}
          {step === 'whatsapp' && (
            <StepWhatsApp
              initialPhone={profile.whatsapp}
              connected={waConnected}
              onConnected={() => {
                setWaConnected(true);
                try { localStorage.setItem(whatsappOkKey(professionalId), '1'); } catch { /* ignore */ }
              }}
              brandName={brandForPreview}
            />
          )}

          {stepError && (step === 'dados' || step === 'servicos' || pageStep) && (
            <p role="alert" className="mt-5 text-body-sm font-semibold text-danger">{stepError}</p>
          )}
          {/* Não publicou (internet, servidor): nada se perde — o rascunho já
              está salvo e a página fica na Minha Página para publicar depois. */}
          {stepError && step === 'revisar' && !single && (
            <button
              type="button"
              onClick={() => goTo(afterPage)}
              className="mt-3 w-full h-12 rounded-full text-body-sm font-semibold text-n-600 ring-1 ring-inset ring-line-strong/70 hover:bg-n-25 transition-ui"
            >
              Continuar e publicar depois
            </button>
          )}

          {!withPreview && <div className="hidden lg:block mt-8">{primaryButton('min-w-[260px] px-8')}</div>}
        </div>

        {withPreview && (
          <aside className="hidden lg:block">
            <div className="sticky top-32">
              {pageStep ? (
                <SitePreview config={site.config} templateId={site.templateId} services={siteServices} focusAnchor={previewAnchor} />
              ) : (
                <BookingPreview
                  brandName={brandForPreview}
                  primaryColor={primaryColor}
                  services={step === 'dados' || step === 'area' ? [] : previewServices}
                  hoursSummary={step === 'horarios' ? hoursSummary : undefined}
                />
              )}
              {/* No computador o botão mora aqui, ao lado da prévia, e
                  acompanha a rolagem de uma lista comprida de serviços. */}
              <div className="mt-6 w-[300px] mx-auto">
                {primaryButton('w-full')}
                {pickedCount && <p className="mt-2 text-center text-caption text-n-500 tabular-nums">{pickedCount}</p>}
              </div>
            </div>
          </aside>
        )}
      </main>

      {/* Botão de avançar sempre no mesmo lugar, ao alcance do polegar. */}
      <footer className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur-md shadow-[0_-1px_0_var(--color-line),0_-12px_32px_-20px_rgba(16,14,15,0.25)] pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-3">
          {(step === 'servicos' || step === 'horarios' || pageStep) && (
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              aria-label={pageStep ? 'Ver a sua página' : 'Ver como a cliente vê'}
              className="lg:hidden tap shrink-0 inline-flex h-14 items-center gap-1.5 rounded-full px-4 text-body-sm font-semibold text-n-600 ring-1 ring-inset ring-line-strong/70 hover:bg-n-25 transition-ui"
            >
              <Eye className="h-4 w-4" aria-hidden /> Ver
            </button>
          )}
          {primaryButton('flex-1')}
          {pickedCount && <span className="hidden sm:inline text-body-sm text-n-500 tabular-nums">{pickedCount}</span>}
        </div>
      </footer>

      {/* Prévia no celular: folha que sobe de baixo. */}
      {previewOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="Como a cliente vê">
          <button type="button" aria-label="Fechar" className="absolute inset-0 bg-ink/50 animate-fade-in" onClick={() => setPreviewOpen(false)} />
          <div className="relative rounded-t-hero bg-bg px-4 pt-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-fade-up max-h-[92dvh] overflow-y-auto">
            {pageStep ? (
              <SitePreview config={site.config} templateId={site.templateId} services={siteServices} className="w-[min(300px,100%)]" focusAnchor={previewAnchor} />
            ) : (
              <BookingPreview
                compact
                brandName={brandForPreview}
                primaryColor={primaryColor}
                services={previewServices}
                hoursSummary={hoursSummary}
              />
            )}
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="tap mt-5 w-full h-12 rounded-full bg-ink-surface text-white text-body-sm font-bold"
            >
              Voltar a preencher
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

export default SetupWizard;
