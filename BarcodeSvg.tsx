import { useMemo } from 'react';
import { encodeBarcodePattern } from '../utils/barcode';

interface BarcodeSvgProps {
  code: string;
  height?: number;
  barWidth?: number;
  showText?: boolean;
}

export function BarcodeSvg({
  code,
  height = 54,
  barWidth = 1.8,
  showText = true,
}: BarcodeSvgProps) {
  const pattern = useMemo(() => encodeBarcodePattern(code), [code]);
  const totalWidth = pattern.length * barWidth + 16;

  return (
    <div className="inline-flex flex-col items-center bg-white px-2 py-1.5 rounded border border-slate-200">
      <svg
        width={totalWidth}
        height={height}
        viewBox={`0 0 ${totalWidth} ${height}`}
        aria-label={`باركود ${code}`}
        className="block"
      >
        <rect x={0} y={0} width={totalWidth} height={height} fill="#ffffff" />
        {pattern.split('').map((bit, index) =>
          bit === '1' ? (
            <rect
              key={index}
              x={8 + index * barWidth}
              y={4}
              width={barWidth}
              height={height - 8}
              fill="#0f172a"
            />
          ) : null
        )}
      </svg>
      {showText && (
        <span className="font-mono-num text-[11px] tracking-[0.2em] text-slate-800 mt-1 select-all">
          {code}
        </span>
      )}
    </div>
  );
}
