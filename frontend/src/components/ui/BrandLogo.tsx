interface BrandLogoProps {
  /**
   * - `full`: Day/Night full stacked logo ("DigiDoost" + tagline). Automatically switches via CSS `dark:` with zero flicker.
   * - `icon`: Icon-only Web App mark (WebP with PNG fallback, no text).
   * - `app-badge`: Icon-only Web App mark inside a crisp white rounded app tile.
   */
  variant?: 'full' | 'icon' | 'app-badge';
  alt?: string;
  className?: string;
}

export function BrandLogo({ variant = 'full', alt = 'DigiDoost', className = '' }: BrandLogoProps) {
  if (variant === 'icon') {
    return (
      <picture className="inline-flex shrink-0">
        <source srcSet="/icons/app-icon.webp" type="image/webp" />
        <img
          src="/icons/app-icon.png"
          alt={alt}
          width={64}
          height={64}
          decoding="async"
          draggable={false}
          className={`select-none object-contain ${className}`}
        />
      </picture>
    );
  }

  if (variant === 'app-badge') {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200/80 dark:ring-white/15 ${className}`}
      >
        <picture className="h-full w-full">
          <source srcSet="/icons/app-icon.webp" type="image/webp" />
          <img
            src="/icons/app-icon.png"
            alt={alt}
            width={64}
            height={64}
            decoding="async"
            draggable={false}
            className="h-full w-full select-none object-contain"
          />
        </picture>
      </span>
    );
  }

  return (
    <>
      <picture className="block dark:hidden">
        <source srcSet="/icons/logo-light.webp" type="image/webp" />
        <img
          src="/icons/logo-light.png"
          alt={alt}
          width={180}
          height={193}
          decoding="async"
          draggable={false}
          className={`block select-none object-contain ${className}`}
        />
      </picture>
      <picture className="hidden dark:block">
        <source srcSet="/icons/logo-dark.webp" type="image/webp" />
        <img
          src="/icons/logo-dark.png"
          alt={alt}
          width={180}
          height={193}
          decoding="async"
          draggable={false}
          className={`block select-none object-contain ${className}`}
        />
      </picture>
    </>
  );
}
