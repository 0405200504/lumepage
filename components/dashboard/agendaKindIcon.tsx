import {
  Hourglass, Check, UserCheck, DoorOpen, CheckCheck, Ban, X, NotebookPen, Coffee, Lock, CalendarPlus,
  type LucideIcon,
} from 'lucide-react';
import type { AgendaKind } from '@/lib/appointments/agenda-kinds';

/**
 * O desenho de cada tipo de coisa na agenda. Anda SEMPRE junto com a cor
 * (tokens `--agenda-*`): quem não distingue as cores, ou está com a tela no
 * sol, lê o ícone e a palavra.
 */
export const KIND_ICON: Record<AgendaKind, LucideIcon> = {
  pending: Hourglass,
  confirmed: Check,
  client_confirmed: UserCheck,
  arrived: DoorOpen,
  completed: CheckCheck,
  no_show: Ban,
  cancelled: X,
  task: NotebookPen,
  break: Coffee,
  block: Lock,
  extra: CalendarPlus,
};
