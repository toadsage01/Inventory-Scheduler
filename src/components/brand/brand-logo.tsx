/* eslint-disable @next/next/no-img-element */

/**
 * The Praper Studio logo: the real praper symbol and red wordmark, with
 * "Studio" on the same line, sitting on the wordmark's baseline in the
 * wordmark's own kind of geometric bold (Montserrat).
 *
 * `size` is the height of the praper logo image. In that image the
 * letters' baseline sits 57% of the way down and their x-height is 32% of
 * the height; "Studio" is sized and lowered to match both.
 * (A final logo file can replace public/brand/praper-logo.png later.)
 */
export function BrandLogo({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-block whitespace-nowrap font-word font-bold leading-none tracking-[-0.015em] text-foreground ${className}`}
      style={{ fontSize: Math.round(size * 0.6) }}
      aria-label="Praper Studio"
      role="img"
    >
      <img
        src="/brand/praper-logo.png"
        alt=""
        className="inline-block"
        style={{ height: size, width: "auto", verticalAlign: `${-(size * 0.43).toFixed(1)}px` }}
      />
      <span style={{ marginLeft: Math.round(size * 0.14) }}>Studio</span>
    </span>
  );
}
