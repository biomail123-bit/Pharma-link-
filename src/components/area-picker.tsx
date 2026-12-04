"use client";
import { useState } from "react";
import { areaStore, useArea, useAreas } from "@/lib/area";
import { Loading, cx } from "./ui";

export function AreaPicker({ compact }: { compact?: boolean }) {
  const area = useArea();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={cx("flex items-center gap-1.5 rounded-full text-sm", compact ? "" : "bg-white/15 px-3 py-1.5")}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
        <span>{area ? `${area.name}، ${area.city}` : "اختر منطقتك"}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && <AreaSheet onClose={() => setOpen(false)} />}
    </>
  );
}

export function AreaSheet({ onClose }: { onClose: () => void }) {
  const { areas, error } = useAreas();
  const current = useArea();
  return (
    <div role="dialog" aria-modal="true" aria-label="اختيار المنطقة" className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div className="max-h-[75vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 text-ink" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">اختر منطقتك</h2>
          <button onClick={onClose} className="text-sm text-muted">إغلاق</button>
        </div>
        <p className="mb-3 text-sm text-muted">نعرض لك الصيدليات التي توصل لمنطقتك أو القريبة منها.</p>
        {error && <p className="text-sm text-danger">تعذر تحميل المناطق</p>}
        {!areas && !error && <Loading />}
        {areas && areas.length === 0 && <p className="text-sm text-muted">لا توجد مناطق مفعّلة بعد.</p>}
        <ul className="flex flex-col gap-1">
          {areas?.map((a) => (
            <li key={a.id}>
              <button
                onClick={() => {
                  areaStore.set(a);
                  onClose();
                }}
                className={cx("flex w-full items-center justify-between rounded-xl px-3 py-3 text-right", current?.id === a.id ? "bg-brand-soft text-brand font-semibold" : "hover:bg-ground")}
              >
                <span>{a.name}</span>
                <span className="text-xs text-muted">{a.city}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
