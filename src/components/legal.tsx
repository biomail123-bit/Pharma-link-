import type { ReactNode } from "react";

export function Legal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="p-5">
      <h1 className="mb-4 text-xl font-bold">{title}</h1>
      <div className="flex flex-col gap-3 text-[15px] leading-7 [&_h2]:mt-2 [&_h2]:font-bold [&_ul]:list-disc [&_ul]:pr-5">{children}</div>
      <p className="mt-6 rounded-xl bg-warn-soft p-3 text-xs text-warn">نص مبدئي للإطلاق التجريبي، يجب مراجعته مع مستشار قانوني قبل الإطلاق العام.</p>
    </main>
  );
}
