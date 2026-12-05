import { BottomNav, CartFab } from "@/components/bottom-nav";
import { DemoBanner } from "@/components/ui";
import { LiveNotices } from "@/components/live-notices";

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-bg mx-auto min-h-screen max-w-lg pb-nav">
      <DemoBanner />
      {children}
      <LiveNotices />
      <CartFab />
      <BottomNav />
    </div>
  );
}
