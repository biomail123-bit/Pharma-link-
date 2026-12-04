"use client";
import { useEffect, useRef, useState } from "react";

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats: string[] }) => Detector;
  }
}

export function barcodeSupported() {
  return typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;
}

/** Camera barcode scanner using the browser BarcodeDetector API (Chrome/Android, Safari 17+ partial). */
export function BarcodeScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    (async () => {
      try {
        if (!window.BarcodeDetector) throw new Error("unsupported");
        const det = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const codes = await det.detect(video.current);
            if (codes[0]?.rawValue) {
              stopped = true;
              onCode(codes[0].rawValue);
              return;
            }
          } catch {}
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        setError((e as Error).message === "unsupported" ? "المتصفح لا يدعم مسح الباركود بالكاميرا. اكتب رقم الباركود في خانة البحث." : "لم نتمكن من فتح الكاميرا. تأكد من السماح بالوصول للكاميرا.");
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);
  return (
    <div role="dialog" aria-modal="true" aria-label="مسح الباركود" className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center justify-between p-4">
        <span className="font-semibold">وجّه الكاميرا إلى الباركود</span>
        <button onClick={onClose} className="rounded-lg bg-white/15 px-3 py-1.5 text-sm">إغلاق</button>
      </div>
      {error ? <p className="p-6 text-center">{error}</p> : <video ref={video} playsInline muted className="flex-1 object-cover" />}
    </div>
  );
}
