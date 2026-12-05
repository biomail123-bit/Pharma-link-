"use client";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { toggleFavorite, useFavoriteIds } from "@/lib/favorites";
import { cx } from "./ui";

/** ❤️ / 🤍 toggle for a pharmacy. Guests are sent to login and come back here. */
export function FavoriteButton({ pharmacyId, name, className, withLabel }: { pharmacyId: string; name: string; className?: string; withLabel?: boolean }) {
  const { user, loading } = useAuth();
  const fav = useFavoriteIds(user?.id);
  const router = useRouter();
  const path = usePathname();
  const on = fav.ids.has(pharmacyId);
  const click = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (loading) return;
    if (!user) return router.push(`/login?next=${encodeURIComponent(path)}`);
    await toggleFavorite(user.id, pharmacyId);
  };
  return (
    <button
      onClick={click}
      aria-pressed={on}
      aria-label={on ? `شيل ${name} من المفضلة` : `أضف ${name} للمفضلة`}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-full text-lg transition active:scale-90",
        withLabel ? "border border-line bg-white px-3 py-1.5 text-sm font-semibold" : "h-10 w-10 bg-white/90 shadow-sm",
        className,
      )}
    >
      <span aria-hidden>{on ? "❤️" : "🤍"}</span>
      {withLabel && <span>{on ? "في المفضلة" : "أضف للمفضلة"}</span>}
    </button>
  );
}
