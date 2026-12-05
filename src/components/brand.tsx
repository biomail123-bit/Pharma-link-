/* eslint-disable @next/next/no-img-element */
/** The Pharma Link logo (cross + leaf). `full` = mark + name + tagline, for login screens. */
export function BrandMark({ size = 32, tile }: { size?: number; tile?: boolean }) {
  const img = <img src="/brand/mark.png" alt="" width={size} height={size} style={{ width: size, height: size }} className="object-contain" />;
  return tile ? <span className="grid place-items-center rounded-xl bg-white p-1 shadow-sm">{img}</span> : img;
}
export function BrandLogo({ width = 170 }: { width?: number }) {
  return <img src="/brand/logo-full.png" alt="Pharma Link – صيدليتك .. أقرب إليك" width={width} style={{ width, height: "auto" }} className="mx-auto" />;
}
