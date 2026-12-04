import { BottomNav, CartFab } from "@/components/bottom-nav";
import { DemoBanner } from "@/components/ui";

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto min-h-screen max-w-lg bg-ground pb-24">
      <DemoBanner />
      {children}
      <CartFab />
      <BottomNav />
    </div>
  );
}
