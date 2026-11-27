import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X, AlertCircle, ScanBarcode } from 'lucide-react';
import type { Product } from '../types';

interface CameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  sampleProducts: Product[];
}

export function CameraScannerModal({
  isOpen,
  onClose,
  onDetected,
  sampleProducts,
}: CameraScannerModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastCodeTimeRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const regionId = 'pos-camera-barcode-reader';

    const startScanner = async () => {
      setError(null);
      setCameraReady(false);
      try {
        const html5Qr = new Html5Qrcode(regionId);
        scannerRef.current = html5Qr;

        await html5Qr.start(
          { facingMode: 'environment' },
          {
            fps: 12,
            qrbox: { width: 280, height: 140 },
          },
          (decodedText) => {
            if (cancelled) return;
            const now = Date.now();
            // Debounce duplicate consecutive reads within 1.4 seconds
            if (
              lastCodeTimeRef.current.code === decodedText &&
              now - lastCodeTimeRef.current.time < 1400
            ) {
              return;
            }
            lastCodeTimeRef.current = { code: decodedText, time: now };
            setLastScanned(decodedText);
            onDetected(decodedText);
          },
          () => {
            // Ignore per-frame decode misses
          }
        );
        if (!cancelled) {
          setCameraReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          setError(
            msg.includes('Permission') || msg.includes('NotAllowed')
              ? 'تم رفض إذن الوصول إلى الكاميرا. يرجى السماح بالكاميرا من إعدادات المتصفح أو استخدام قارئ الباركود.'
              : 'تعذر تشغيل الكاميرا على هذا الجهاز. يمكنك استخدام قارئ الباركود USB أو التجربة السريعة أدناه.'
          );
        }
      }
    };

    const timer = setTimeout(() => {
      void startScanner();
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      const active = scannerRef.current;
      scannerRef.current = null;
      if (active) {
        try {
          if (active.isScanning) {
            void active.stop().then(() => active.clear()).catch(() => {});
          } else {
            active.clear();
          }
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, [isOpen, onDetected]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-scanner-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <Camera className="w-5 h-5 text-emerald-600" />
            <h2 id="camera-scanner-title" className="text-base font-bold text-slate-900">
              مسح الباركود بالكاميرا
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative rounded-lg bg-slate-950 overflow-hidden min-h-[240px] flex items-center justify-center border border-slate-800">
            <div id="pos-camera-barcode-reader" className="w-full" />
            {!cameraReady && !error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 gap-2 p-4 text-center">
                <ScanBarcode className="w-8 h-8 text-emerald-400" />
                <p className="text-sm">جاري تشغيل الكاميرا وتهيئة قارئ الباركود...</p>
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}

          {lastScanned && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
              <span>تمت قراءة الباركود بنجاح:</span>
              <span className="font-mono-num font-semibold">{lastScanned}</span>
            </div>
          )}

          {sampleProducts.length > 0 && (
            <div className="pt-2 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500 mb-2">
                تجربة مسح فوري (محاكاة قارئ الباركود لمنتجات السوبر ماركت):
              </p>
              <div className="grid grid-cols-2 gap-2">
                {sampleProducts.slice(0, 4).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setLastScanned(p.barcode);
                      onDetected(p.barcode);
                    }}
                    className="text-right px-3 py-2 rounded-lg border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/50 transition-colors"
                  >
                    <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                    <div className="font-mono-num text-[11px] text-slate-500 mt-0.5">{p.barcode}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
