import {
  BadgeCheck,
  Bell,
  Ban,
  LifeBuoy,
  Briefcase,
  CalendarCheck,
  CalendarClock,
  ClipboardList,
  FileWarning,
  Heart,
  House,
  IdCard,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  MessageCircle,
  ScrollText,
  Search,
  ShieldCheck,
  Star,
  Stethoscope,
  Store,
  UserPlus,
  UserRound,
  Users,
  Wrench,
} from "lucide-react";

/**
 * Icons by name, so server components can describe navigation (plain strings
 * cross the server/client boundary; component functions cannot).
 */
const ICONS = {
  home: House,
  overview: LayoutDashboard,
  search: Search,
  bookings: CalendarCheck,
  availability: CalendarClock,
  jobs: Briefcase,
  messages: MessageCircle,
  favourites: Heart,
  reviews: Star,
  reports: FileWarning,
  profile: UserRound,
  identity: IdCard,
  police: ShieldCheck,
  credentials: Stethoscope,
  services: Wrench,
  listings: Store,
  users: Users,
  audit: ScrollText,
  queue: ListChecks,
  verified: BadgeCheck,
  login: LogIn,
  signup: UserPlus,
  logout: LogOut,
  list: ClipboardList,
  notifications: Bell,
  safety: LifeBuoy,
  blocked: Ban,
} as const;

export type NavIconName = keyof typeof ICONS;

export function NavIcon({ name, className }: { name: NavIconName; className?: string }) {
  const Icon = ICONS[name];
  return <Icon aria-hidden className={className ?? "size-5"} />;
}
