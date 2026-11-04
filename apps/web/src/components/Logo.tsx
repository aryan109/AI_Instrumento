/** the KeySutra mark (docs/brand/keysutra-logo.png, scaled for headers) */
export default function Logo({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- a fixed small image; the static export has no image optimiser
  return <img className="logo" src="/brand/keysutra-mark.png" alt="" aria-hidden height={size} width={Math.round(size * 1.36)} />;
}
