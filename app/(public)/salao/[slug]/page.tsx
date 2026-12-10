import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MapPin, CalendarPlus } from 'lucide-react';
import { dbService } from '@/lib/supabase/db';
import { normalizeSlug } from '@/lib/site/slug';
import { accessBlockFor } from '@/lib/subscription/access-rules';
import type { Professional, Salon } from '@/types/database';

/**
 * /salao/<slug> — a página do salão: a equipe toda, e a cliente escolhe com
 * quem quer agendar. Cada pessoa continua com a própria agenda (/agendar/<slug>).
 */

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ slug: string }>;
}

async function load(rawSlug: string): Promise<{ salon: Salon; team: Professional[] } | null> {
  const slug = normalizeSlug(decodeURIComponent(rawSlug || ''));
  if (!slug) return null;
  const salon = await dbService.getSalonBySlug(slug).catch(() => null);
  if (!salon) return null;
  const team = (await dbService.getProfessionalsBySalon(salon.id).catch(() => []))
    // Conta pausada, vencida ou sem cadastro completo não aparece para a cliente.
    .filter(p => p.status === 'active' && accessBlockFor(p) === null && !!p.slug);
  return { salon, team };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) return { title: 'Salão não encontrado | Lume' };
  return {
    title: `${data.salon.name} · Agende com a equipe`,
    description: `Escolha a profissional e agende o seu horário no ${data.salon.name}${data.salon.city ? `, em ${data.salon.city}` : ''}.`,
  };
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('');

export default async function SalonPublicPage({ params }: PageProps) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  const { salon, team } = data;

  return (
    <div className="min-h-dvh bg-bg">
      <header className="surface-wine text-white">
        <div className="max-w-3xl mx-auto px-5 pt-12 pb-10 text-center">
          <p className="text-caption font-semibold uppercase tracking-[0.2em] text-white/60">Agende com a equipe</p>
          <h1 className="mt-2 text-h1 font-semibold tracking-tight">{salon.name}</h1>
          {salon.city && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-body-sm text-white/80"><MapPin className="h-4 w-4" aria-hidden /> {salon.city}</p>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-5 -mt-5 pb-16">
        {team.length === 0 ? (
          <p className="card p-8 text-center text-body-sm text-n-600">A agenda do salão abre em breve.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {team.map(p => {
              const photo = p.profile_image_url || p.logo_url;
              const bio = (p.public_bio || p.description || '').trim();
              return (
                <li key={p.id} className="card p-4 sm:p-5 flex flex-col">
                  <div className="flex items-center gap-3">
                    {photo
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={photo} alt="" className="h-14 w-14 rounded-full object-cover shrink-0" />
                      : <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-wine-50 text-wine-700 text-body font-bold" aria-hidden>{initials(p.name)}</span>}
                    <div className="min-w-0">
                      <p className="text-body font-bold text-heading truncate">{p.name}</p>
                      {p.brand_name && p.brand_name !== p.name && <p className="text-caption text-n-600 truncate">{p.brand_name}</p>}
                    </div>
                  </div>
                  {bio && <p className="mt-3 text-caption text-n-600 line-clamp-3">{bio}</p>}
                  <div className="mt-auto pt-4 flex items-center gap-2">
                    <Link href={`/agendar/${p.slug}`} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full surface-wine px-4 py-2.5 text-caption font-semibold text-white">
                      <CalendarPlus className="h-4 w-4" aria-hidden /> Agendar com {p.name.split(' ')[0]}
                    </Link>
                    <Link href={`/${p.slug}`} className="inline-flex items-center justify-center rounded-full px-3.5 py-2.5 text-caption font-semibold text-wine-700 hover:bg-wine-50">
                      Ver página
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-10 text-center text-micro text-n-500">Agenda online pela Lume</p>
      </main>
    </div>
  );
}
